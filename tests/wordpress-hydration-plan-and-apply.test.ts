import assert from "node:assert/strict";
import { test } from "node:test";
import type { D1Database } from "../src/server/editorial/db/d1-types.ts";
import { withEphemeralLocalD1 } from "./helpers/local-d1.ts";
import { deriveHydrationPlan } from "../tools/wordpress-hydration/derive-plan.ts";
import { hydrateOne } from "../tools/wordpress-hydration/hydrate-one.ts";
import { PLACEHOLDER_DOCUMENT, hashOf, readApprovedHydrationPlan, sha256 } from "../tools/wordpress-hydration/core.ts";
import { appendLocalLedger, loadLocalLedger } from "../tools/wordpress-hydration/local-ledger.ts";
import { saveArticleDraft, getArticleDraft } from "../src/server/editorial/persistence/article-drafts.ts";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const NOW = "2026-09-25T10:00:00.000Z";
const PLAN_SHA = "a".repeat(64);
const TARGET_IDENTITY = "cloudflare-account=test;d1=test/test;d1-binding=EDITORIAL_DB;r2=test;r2-binding=EDITORIAL_MEDIA;worker=test";
const FP = (label: string) => sha256(`fingerprint:${label}`);

async function run(db: D1Database, sql: string, ...values: unknown[]) {
  const result = await db.prepare(sql).bind(...values).run();
  if (!result.success) throw new Error(`fixture insert failed: ${sql}`);
}

function placeholderMetadata(title: string, editorialDate: string) {
  return {
    title, editorialDate, organizationRefs: [], caseIds: [], eventIds: [], taxonomyRefs: [],
  };
}

async function seedArticle(
  db: D1Database,
  args: {
    contentId: string; title: string; editorialDate: string; canonicalPath: string; document?: unknown;
    version?: number; metadata?: unknown;
  },
) {
  await run(db, "INSERT INTO articles (content_id, kind, created_at) VALUES (?, 'release', ?)", args.contentId, NOW);
  await run(
    db,
    "INSERT INTO canonical_urls (canonical_path, content_id, is_primary, reserved_at) VALUES (?, ?, 1, ?)",
    args.canonicalPath, args.contentId, NOW,
  );
  await run(
    db,
    `INSERT INTO article_drafts (content_id, version, kind, metadata_json, document_json, created_at, updated_at)
     VALUES (?, ?, 'release', ?, ?, ?, ?)`,
    args.contentId, args.version ?? 1,
    JSON.stringify(args.metadata ?? placeholderMetadata(args.title, args.editorialDate)),
    JSON.stringify(args.document ?? PLACEHOLDER_DOCUMENT),
    NOW, NOW,
  );
}

async function seedArchiveDocument(
  db: D1Database,
  args: { sourceKey: string; wordpressId: number; contentId: string; html: string; featuredMediaId: number },
) {
  await run(
    db,
    `INSERT INTO wordpress_archive_documents
       (source_key, source_type, wordpress_id, source_url, original_slug, original_published_at, original_modified_at,
        extracted_at, source_fingerprint_sha256, snapshot_fingerprint_sha256, raw_rest_json, rendered_html,
        media_relationships_json, target_kind, target_id, imported_at)
     VALUES (?, 'post', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '{}', 'article', ?, ?)`,
    args.sourceKey, args.wordpressId, `https://mmeditorial.com.br/${args.wordpressId}/`, `post-${args.wordpressId}`,
    "2016-01-01T00:00:00Z", "2016-01-02T00:00:00Z", NOW, FP(`src:${args.sourceKey}`), FP(`snap:${args.sourceKey}`),
    JSON.stringify({ featured_media: args.featuredMediaId }), args.html, args.contentId, NOW,
  );
}

async function seedAsset(
  db: D1Database,
  args: {
    assetKey: string; wordpressMediaId: number; variantRole: "source" | "full-size" | "direct"; sha: string; mime: string;
    alt?: string; width?: number; height?: number;
  },
) {
  await run(
    db,
    `INSERT INTO wordpress_archive_assets
       (asset_key, wordpress_media_id, variant_role, source_url, original_filename, sha256, object_key, byte_size,
        mime_type, width, height, disposition, metadata_json, imported_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'renderable', ?, ?)`,
    args.assetKey, args.wordpressMediaId, args.variantRole,
    `https://mmeditorial.com.br/wp-content/uploads/${args.assetKey}`, `${args.assetKey}.bin`, args.sha,
    `wordpress-public-archive/sha256/${args.sha}`, 12345, args.mime, args.width ?? 800, args.height ?? 600,
    JSON.stringify({ alt: args.alt ?? "" }), NOW,
  );
}

async function seedLedger(
  db: D1Database,
  args: { sourceKey: string; targetId: string; phase: string; result: "staged" | "reconciled"; position: number },
) {
  await run(
    db,
    `INSERT INTO wordpress_archive_ledger
       (operation_id, source_key, plan_sha256, source_fingerprint_sha256, target_identity, phase, plan_position,
        result, target_id, revision_id, result_fingerprint_sha256, occurred_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)`,
    FP(`op:${args.sourceKey}`), args.sourceKey, PLAN_SHA, FP(`src:${args.sourceKey}`), TARGET_IDENTITY,
    args.phase, args.position, args.result, args.targetId, FP(`result:${args.sourceKey}`), NOW,
  );
}

const COVER_SHA = sha256("cover-bytes");
const INLINE_SHA = sha256("inline-bytes");

async function seedFixtures(db: D1Database) {
  // Item 1: plain text placeholder, no media at all.
  await seedArticle(db, { contentId: "wp-post:1", title: "Release Um", editorialDate: "2020-01-01", canonicalPath: "/releases/um" });
  await seedArchiveDocument(db, { sourceKey: "wordpress:post:1", wordpressId: 1, contentId: "wp-post:1",
    html: "<p>Conteúdo real do primeiro release.</p>", featuredMediaId: 0 });
  await seedLedger(db, { sourceKey: "wordpress:post:1", targetId: "wp-post:1", phase: "DOCUMENT", result: "staged", position: 0 });

  // Item 2: has an inline image and a featured image, both resolvable.
  await seedArticle(db, { contentId: "wp-post:2", title: "Release Dois", editorialDate: "2020-02-02", canonicalPath: "/releases/dois" });
  await seedArchiveDocument(db, { sourceKey: "wordpress:post:2", wordpressId: 2, contentId: "wp-post:2",
    html: '<p>Com imagem <img src="https://mmeditorial.com.br/wp-content/uploads/inline-2.png" class="wp-image-501" alt="Foto"/></p>',
    featuredMediaId: 500 });
  await seedAsset(db, { assetKey: "cover-500", wordpressMediaId: 500, variantRole: "source", sha: COVER_SHA, mime: "image/jpeg", alt: "Capa oficial" });
  await seedAsset(db, { assetKey: "inline-501", wordpressMediaId: 501, variantRole: "full-size", sha: INLINE_SHA, mime: "image/png" });
  await seedLedger(db, { sourceKey: "wordpress:post:2", targetId: "wp-post:2", phase: "DOCUMENT", result: "staged", position: 1 });

  // Item 3: RECONCILE_EXACT to a pre-existing native Release with real content — must never be touched.
  await seedArticle(db, { contentId: "release-import:existing", title: "Release Nativo", editorialDate: "2019-01-01",
    canonicalPath: "/releases/nativo", document: { version: 2, blocks: [{ type: "paragraph", content: [{ type: "text", text: "Conteúdo nativo real." }] }] } });
  await run(db, "UPDATE article_drafts SET version = 5 WHERE content_id = 'release-import:existing'");
  await seedLedger(db, { sourceKey: "wordpress:post:3", targetId: "release-import:existing", phase: "DOCUMENT", result: "reconciled", position: 2 });

  // Item 4: already hydrated by a previous run — must be excluded, not re-processed.
  await seedArticle(db, { contentId: "wp-post:4", title: "Release Quatro", editorialDate: "2020-04-04", canonicalPath: "/releases/quatro",
    document: { version: 2, blocks: [{ type: "paragraph", content: [{ type: "text", text: "Já hidratado manualmente." }] }] } });
  await seedLedger(db, { sourceKey: "wordpress:post:4", targetId: "wp-post:4", phase: "DOCUMENT", result: "staged", position: 3 });
}

test("plan derivation is exact: only ledger-verified staged/DOCUMENT items are eligible", async () => {
  const ctx = await withEphemeralLocalD1();
  try {
    await seedFixtures(ctx.db);
    const result = await deriveHydrationPlan({ db: ctx.db, targetIdentity: TARGET_IDENTITY, sourceArchivePlanSha256: PLAN_SHA });
    const contentIds = result.plan.items.map((i) => i.contentId).sort();
    assert.deepEqual(contentIds, ["wp-post:1", "wp-post:2"]);
    assert.ok(!contentIds.includes("release-import:existing"), "RECONCILE_EXACT never eligible");
    assert.ok(!contentIds.includes("wp-post:4"), "already-hydrated draft excluded");
    assert.ok(result.skipped.some((s) => s.contentId === "wp-post:4" && /already hydrated|edited/.test(s.reason)));
  } finally {
    await ctx.close();
  }
});

test("plan generation is deterministic: identical inputs produce an identical plan SHA-256", async () => {
  const ctx = await withEphemeralLocalD1();
  try {
    await seedFixtures(ctx.db);
    const a = await deriveHydrationPlan({ db: ctx.db, targetIdentity: TARGET_IDENTITY, sourceArchivePlanSha256: PLAN_SHA });
    const b = await deriveHydrationPlan({ db: ctx.db, targetIdentity: TARGET_IDENTITY, sourceArchivePlanSha256: PLAN_SHA });
    assert.equal(a.sha256, b.sha256, "no volatile field (e.g. a generation timestamp) may leak into the hashed plan bytes");
    assert.equal(Buffer.compare(a.bytes, b.bytes), 0, "plan bytes must be byte-for-byte identical, not just equal-hashing");
    assert.deepEqual(a.plan.items.map((i) => i.contentId), b.plan.items.map((i) => i.contentId), "identical item ordering");
    assert.deepEqual(a.skipped, b.skipped, "identical skipped ordering and reasons");
    assert.ok(!("generatedAt" in a.plan), "HydrationPlan must not carry a generation timestamp at all");
  } finally {
    await ctx.close();
  }
});

test("readApprovedHydrationPlan refuses a stale/wrong SHA and refuses tampered bytes", async () => {
  const ctx = await withEphemeralLocalD1();
  try {
    await seedFixtures(ctx.db);
    const { bytes, sha256: correctSha } = await deriveHydrationPlan({ db: ctx.db, targetIdentity: TARGET_IDENTITY, sourceArchivePlanSha256: PLAN_SHA });
    assert.doesNotThrow(() => readApprovedHydrationPlan(bytes, correctSha));
    assert.throws(() => readApprovedHydrationPlan(bytes, "b".repeat(64)));
    const tampered = Buffer.from(bytes.toString().replace("Release Um", "Tampered Title"));
    assert.throws(() => readApprovedHydrationPlan(tampered, correctSha));
  } finally {
    await ctx.close();
  }
});

test("apply hydrates real content while title/date/canonical/publication stay unchanged, and never touches RECONCILE_EXACT", async () => {
  const ctx = await withEphemeralLocalD1();
  try {
    await seedFixtures(ctx.db);
    const { plan } = await deriveHydrationPlan({ db: ctx.db, targetIdentity: TARGET_IDENTITY, sourceArchivePlanSha256: PLAN_SHA });
    const item1 = plan.items.find((i) => i.contentId === "wp-post:1")!;

    const before = await getArticleDraft(ctx.db, "wp-post:1");
    assert.equal(hashOf(before!.document), hashOf(PLACEHOLDER_DOCUMENT));

    const result = await hydrateOne(ctx.db, item1, NOW);
    assert.equal(result.status, "applied");

    const after = await getArticleDraft(ctx.db, "wp-post:1");
    assert.notEqual(hashOf(after!.document), hashOf(PLACEHOLDER_DOCUMENT), "placeholder replaced with real content");
    assert.equal(after!.metadata.title, "Release Um", "title unchanged");
    assert.equal(after!.metadata.editorialDate, "2020-01-01", "editorial date unchanged");
    const canonical = await ctx.db.prepare("SELECT canonical_path FROM canonical_urls WHERE content_id = ?").bind("wp-post:1").first<{ canonical_path: string }>();
    assert.equal(canonical!.canonical_path, "/releases/um", "canonical path unchanged");
    const published = await ctx.db.prepare("SELECT 1 FROM article_publication_head WHERE content_id = ?").bind("wp-post:1").first();
    assert.equal(published, null, "zero publication side effects");

    // The RECONCILE_EXACT Release must be byte-for-byte untouched.
    const untouched = await getArticleDraft(ctx.db, "release-import:existing");
    assert.equal(untouched!.version, 5);
    assert.equal(untouched!.metadata.title, "Release Nativo");
  } finally {
    await ctx.close();
  }
});

test("apply promotes both cover and inline media via zero-copy media_assets rows", async () => {
  const ctx = await withEphemeralLocalD1();
  try {
    await seedFixtures(ctx.db);
    const { plan } = await deriveHydrationPlan({ db: ctx.db, targetIdentity: TARGET_IDENTITY, sourceArchivePlanSha256: PLAN_SHA });
    const item2 = plan.items.find((i) => i.contentId === "wp-post:2")!;
    const result = await hydrateOne(ctx.db, item2, NOW);
    assert.equal(result.status, "applied");

    const cover = await ctx.db.prepare("SELECT object_key, mime_type FROM media_assets WHERE media_id = ?")
      .bind(`native-image:${COVER_SHA}`).first<{ object_key: string; mime_type: string }>();
    assert.ok(cover, "cover promoted");
    assert.equal(cover!.object_key, `wordpress-public-archive/sha256/${COVER_SHA}`, "zero-copy: existing archive key reused verbatim");

    const inline = await ctx.db.prepare("SELECT object_key FROM media_assets WHERE media_id = ?")
      .bind(`native-image:${INLINE_SHA}`).first<{ object_key: string }>();
    assert.ok(inline, "inline image promoted");

    const after = await getArticleDraft(ctx.db, "wp-post:2");
    assert.equal(after!.metadata.cover?.mediaId, `native-image:${COVER_SHA}`);
  } finally {
    await ctx.close();
  }
});

test("idempotent rerun: applying an already-hydrated item is a safe no-op", async () => {
  const ctx = await withEphemeralLocalD1();
  try {
    await seedFixtures(ctx.db);
    const { plan } = await deriveHydrationPlan({ db: ctx.db, targetIdentity: TARGET_IDENTITY, sourceArchivePlanSha256: PLAN_SHA });
    const item1 = plan.items.find((i) => i.contentId === "wp-post:1")!;
    const first = await hydrateOne(ctx.db, item1, NOW);
    assert.equal(first.status, "applied");
    const second = await hydrateOne(ctx.db, item1, NOW);
    assert.equal(second.status, "already-applied");
    const draft = await getArticleDraft(ctx.db, "wp-post:1");
    assert.equal(draft!.version, 2, "second call did not write again");
  } finally {
    await ctx.close();
  }
});

test("drift refusal: a draft edited since plan generation is never overwritten", async () => {
  const ctx = await withEphemeralLocalD1();
  try {
    await seedFixtures(ctx.db);
    const { plan } = await deriveHydrationPlan({ db: ctx.db, targetIdentity: TARGET_IDENTITY, sourceArchivePlanSha256: PLAN_SHA });
    const item1 = plan.items.find((i) => i.contentId === "wp-post:1")!;

    // Someone edits the draft after the plan was generated.
    const draft = await getArticleDraft(ctx.db, "wp-post:1");
    const editResult = await saveArticleDraft(ctx.db, {
      contentId: "wp-post:1", expectedVersion: draft!.version, metadata: draft!.metadata,
      document: { version: 2, blocks: [{ type: "paragraph", content: [{ type: "text", text: "Edição manual concorrente." }] }] },
      now: NOW,
    });
    assert.equal(editResult.ok, true);

    const result = await hydrateOne(ctx.db, item1, NOW);
    assert.equal(result.status, "drifted");

    const after = await getArticleDraft(ctx.db, "wp-post:1");
    assert.equal(after!.version, 2, "hydrateOne must not have written on top of the drift");
    assert.match((after!.document.blocks[0] as { content: { text: string }[] }).content[0]!.text, /Edição manual concorrente/);
  } finally {
    await ctx.close();
  }
});

test("partial failure/resume: max-operations semantics leave remaining items pending, and a second pass completes them", async () => {
  const ctx = await withEphemeralLocalD1();
  try {
    await seedFixtures(ctx.db);
    const { plan } = await deriveHydrationPlan({ db: ctx.db, targetIdentity: TARGET_IDENTITY, sourceArchivePlanSha256: PLAN_SHA });
    const [first, second] = plan.items;
    const r1 = await hydrateOne(ctx.db, first!, NOW);
    assert.equal(r1.status, "applied");
    // Second item deliberately not yet applied — simulates max-operations=1 stopping here.
    const stillPlaceholder = await getArticleDraft(ctx.db, second!.contentId);
    assert.equal(hashOf(stillPlaceholder!.document), hashOf(PLACEHOLDER_DOCUMENT));
    const r2 = await hydrateOne(ctx.db, second!, NOW);
    assert.equal(r2.status, "applied");
  } finally {
    await ctx.close();
  }
});

test("decorative-duplicate policy: a featured image that is ALSO the first body block is suppressed from both roles (canary regression: wp-post:11319)", async () => {
  const ctx = await withEphemeralLocalD1();
  try {
    await seedArticle(ctx.db, { contentId: "wp-post:9", title: "ZF anuncia parceria", editorialDate: "2020-09-09", canonicalPath: "/releases/nove" });
    await seedArchiveDocument(ctx.db, { sourceKey: "wordpress:post:9", wordpressId: 9, contentId: "wp-post:9",
      html: '<p><img src="https://mmeditorial.com.br/wp-content/uploads/zf.png" class="wp-image-600" alt="zf" width="200" height="150"/></p>'
        + '<p>Conteúdo real do release sobre a parceria.</p>',
      featuredMediaId: 600 });
    const LOGO_SHA = sha256("zf-logo-bytes");
    await seedAsset(ctx.db, { assetKey: "zf-logo-600", wordpressMediaId: 600, variantRole: "full-size", sha: LOGO_SHA, mime: "image/png" });
    await seedLedger(ctx.db, { sourceKey: "wordpress:post:9", targetId: "wp-post:9", phase: "DOCUMENT", result: "staged", position: 9 });

    const { plan } = await deriveHydrationPlan({ db: ctx.db, targetIdentity: TARGET_IDENTITY, sourceArchivePlanSha256: PLAN_SHA });
    const item = plan.items.find((i) => i.contentId === "wp-post:9")!;
    assert.equal(item.targetMetadata.cover, undefined, "no cover — the featured logo is suppressed, never shown as a hero");
    assert.ok(!item.targetDocument.blocks.some((b) => b.type === "image"), "the decorative inline occurrence is removed, not just deduplicated");
    assert.equal(item.mediaAssetsToPromote.length, 0, "the suppressed logo is never promoted to media_assets at all");
    assert.equal((item.targetDocument.blocks[0] as { content: { text: string }[] }).content[0]!.text, "Conteúdo real do release sobre a parceria.");
    assert.ok(item.diagnostics.some((d) => d.code === "FEATURED_MEDIA_SUPPRESSED_DECORATIVE_DUPLICATE"));
    assert.ok(item.diagnostics.some((d) => d.code === "INLINE_MEDIA_SUPPRESSED_DECORATIVE_DUPLICATE"));

    const result = await hydrateOne(ctx.db, item, NOW);
    assert.equal(result.status, "applied");
    const count = await ctx.db.prepare("SELECT COUNT(*) AS n FROM media_assets WHERE media_id = ?").bind(`native-image:${LOGO_SHA}`).first<{ n: number }>();
    assert.equal(count!.n, 0, "no media_assets row was ever created for the suppressed logo");
  } finally {
    await ctx.close();
  }
});

test("real production regression: a too-small (200x150) cover candidate that is ALSO the first inline block is fully suppressed from both roles, not just the cover (wp-post:11347 stop-ship bug)", async () => {
  const ctx = await withEphemeralLocalD1();
  try {
    await seedArticle(ctx.db, { contentId: "wp-post:14", title: "ZF América do Sul conquista prêmio", editorialDate: "2015-05-26", canonicalPath: "/releases/quatorze" });
    await seedArchiveDocument(ctx.db, { sourceKey: "wordpress:post:14", wordpressId: 14, contentId: "wp-post:14",
      html: '<p><img src="https://mmeditorial.com.br/wp-content/uploads/zf.png" class="wp-image-900" alt="zf" width="200" height="150"/></p>'
        + '<ul><li>Conteúdo real do prêmio.</li></ul>',
      featuredMediaId: 900 });
    const LOGO_SHA = sha256("zf-logo-200x150-real-size");
    // The real asset dimensions come from the archive's OWN verified metadata
    // (200x150), not from the (untrusted) HTML width/height attributes —
    // this is what makes resolveCover reject it as too-small BEFORE the
    // decorative-duplicate mediaId-equality check ever runs.
    await seedAsset(ctx.db, { assetKey: "zf-logo-900", wordpressMediaId: 900, variantRole: "full-size", sha: LOGO_SHA, mime: "image/png", width: 200, height: 150 });
    await seedLedger(ctx.db, { sourceKey: "wordpress:post:14", targetId: "wp-post:14", phase: "DOCUMENT", result: "staged", position: 14 });

    const { plan } = await deriveHydrationPlan({ db: ctx.db, targetIdentity: TARGET_IDENTITY, sourceArchivePlanSha256: PLAN_SHA });
    const item = plan.items.find((i) => i.contentId === "wp-post:14")!;
    assert.equal(item.targetMetadata.cover, undefined, "no cover — rejected as too small");
    assert.ok(!item.targetDocument.blocks.some((b) => b.type === "image"), "REGRESSION GUARD: the too-small cover path must still remove the same image from the inline body, not just withhold the cover");
    assert.equal(item.mediaAssetsToPromote.length, 0);
    assert.ok(item.diagnostics.some((d) => d.code === "FEATURED_MEDIA_SUPPRESSED_TOO_SMALL"));
    assert.ok(item.diagnostics.some((d) => d.code === "INLINE_MEDIA_SUPPRESSED_DECORATIVE_DUPLICATE"));
  } finally {
    await ctx.close();
  }
});

test("real production regression: a small UNRELATED leading logo must not drag down a perfectly good, separately-resolved large cover (wp-post:11340: 251x51 'ma8' logo opens the body, 1457x918 cover is a different, valid photo)", async () => {
  const ctx = await withEphemeralLocalD1();
  try {
    await seedArticle(ctx.db, { contentId: "wp-post:15", title: "Novo estudo da MA8 sobre o mercado", editorialDate: "2015-05-18", canonicalPath: "/releases/quinze" });
    await seedArchiveDocument(ctx.db, { sourceKey: "wordpress:post:15", wordpressId: 15, contentId: "wp-post:15",
      html: '<p><img src="https://mmeditorial.com.br/wp-content/uploads/ma8-logo.png" class="wp-image-1001" alt="ma8" width="251" height="51"/></p>'
        + '<p><strong>Novo estudo da MA8 sobre o mercado</strong></p>'
        + '<p>18/05/2015</p>'
        + '<p>Conteúdo real do estudo.</p>',
      featuredMediaId: 1002 });
    const LOGO_SHA = sha256("ma8-tiny-logo-bytes");
    const PHOTO_SHA = sha256("real-large-cover-photo-bytes");
    await seedAsset(ctx.db, { assetKey: "ma8-logo-1001", wordpressMediaId: 1001, variantRole: "full-size", sha: LOGO_SHA, mime: "image/png", width: 251, height: 51 });
    await seedAsset(ctx.db, { assetKey: "cover-photo-1002", wordpressMediaId: 1002, variantRole: "source", sha: PHOTO_SHA, mime: "image/jpeg", width: 1457, height: 918 });
    await seedLedger(ctx.db, { sourceKey: "wordpress:post:15", targetId: "wp-post:15", phase: "DOCUMENT", result: "staged", position: 15 });

    const { plan } = await deriveHydrationPlan({ db: ctx.db, targetIdentity: TARGET_IDENTITY, sourceArchivePlanSha256: PLAN_SHA });
    const item = plan.items.find((i) => i.contentId === "wp-post:15")!;
    assert.equal(item.targetMetadata.cover?.mediaId, `native-image:${PHOTO_SHA}`, "REGRESSION GUARD: the unrelated, valid, appropriately-sized cover must survive — it must never be withdrawn just because a DIFFERENT small image opens the body");
    assert.ok(!item.targetDocument.blocks.some((b) => b.type === "image"), "the small unrelated leading logo is still removed from the body");
    assert.ok(item.mediaAssetsToPromote.some((a) => a.mediaId === `native-image:${PHOTO_SHA}`), "the real cover photo is still promoted");
    assert.ok(!item.mediaAssetsToPromote.some((a) => a.mediaId === `native-image:${LOGO_SHA}`), "the suppressed logo is never promoted");
    assert.ok(item.diagnostics.some((d) => d.code === "FEATURED_MEDIA_PROMOTED"), "cover diagnostic must say promoted, not suppressed");
    assert.ok(item.diagnostics.some((d) => d.code === "INLINE_MEDIA_SUPPRESSED_DECORATIVE_DUPLICATE"));
    assert.ok(item.diagnostics.some((d) => d.code === "TITLE_DATE_HEADER_REMOVED"), "letterhead header, revealed once the logo is gone, is also removed");
  } finally {
    await ctx.close();
  }
});

test("a legitimate editorial photo used as BOTH cover and a later (non-first) inline image is preserved in both roles, deduplicated to one promotion", async () => {
  const ctx = await withEphemeralLocalD1();
  try {
    await seedArticle(ctx.db, { contentId: "wp-post:10", title: "Fábrica inaugura nova linha", editorialDate: "2020-10-10", canonicalPath: "/releases/dez" });
    await seedArchiveDocument(ctx.db, { sourceKey: "wordpress:post:10", wordpressId: 10, contentId: "wp-post:10",
      html: '<p>Texto de abertura sobre a nova linha de produção.</p>'
        + '<p><img src="https://mmeditorial.com.br/wp-content/uploads/fabrica.jpg" class="wp-image-700" alt="Vista da fábrica"/></p>',
      featuredMediaId: 700 });
    const PHOTO_SHA = sha256("real-factory-photo-bytes");
    await seedAsset(ctx.db, { assetKey: "fabrica-700", wordpressMediaId: 700, variantRole: "full-size", sha: PHOTO_SHA, mime: "image/jpeg" });
    await seedLedger(ctx.db, { sourceKey: "wordpress:post:10", targetId: "wp-post:10", phase: "DOCUMENT", result: "staged", position: 10 });

    const { plan } = await deriveHydrationPlan({ db: ctx.db, targetIdentity: TARGET_IDENTITY, sourceArchivePlanSha256: PLAN_SHA });
    const item = plan.items.find((i) => i.contentId === "wp-post:10")!;
    assert.equal(item.targetMetadata.cover?.mediaId, `native-image:${PHOTO_SHA}`, "cover preserved — this is not a first-block duplicate");
    assert.ok(item.targetDocument.blocks.some((b) => b.type === "image"), "inline occurrence preserved, never blindly removed just because it equals the cover");
    assert.equal(item.mediaAssetsToPromote.length, 1, "same asset for cover + inline is promoted once, not twice");

    const result = await hydrateOne(ctx.db, item, NOW);
    assert.equal(result.status, "applied");
    const count = await ctx.db.prepare("SELECT COUNT(*) AS n FROM media_assets WHERE media_id = ?").bind(`native-image:${PHOTO_SHA}`).first<{ n: number }>();
    assert.equal(count!.n, 1, "exactly one media_assets row, no duplicate-insert error");
  } finally {
    await ctx.close();
  }
});

test("Page N/M + date artifact paragraph is removed; ordinary prose containing the word Page is preserved", async () => {
  const ctx = await withEphemeralLocalD1();
  try {
    await seedArticle(ctx.db, { contentId: "wp-post:11", title: "Release Onze", editorialDate: "2020-11-11", canonicalPath: "/releases/onze" });
    await seedArchiveDocument(ctx.db, { sourceKey: "wordpress:post:11", wordpressId: 11, contentId: "wp-post:11",
      html: "<p>Page 1/2, 2015-05-13</p><p>Veja a página seguinte para mais detalhes sobre a Page da campanha.</p>",
      featuredMediaId: 0 });
    await seedLedger(ctx.db, { sourceKey: "wordpress:post:11", targetId: "wp-post:11", phase: "DOCUMENT", result: "staged", position: 11 });

    const { plan } = await deriveHydrationPlan({ db: ctx.db, targetIdentity: TARGET_IDENTITY, sourceArchivePlanSha256: PLAN_SHA });
    const item = plan.items.find((i) => i.contentId === "wp-post:11")!;
    const texts = item.targetDocument.blocks.map((b) => (b as { content: { text: string }[] }).content?.[0]?.text);
    assert.ok(!texts.some((t) => t === "Page 1/2, 2015-05-13"), "the exact pagination+date artifact is removed");
    assert.ok(texts.some((t) => t?.includes("Page da campanha")), "ordinary prose that merely contains the word Page is never touched");
    assert.ok(item.diagnostics.some((d) => d.code === "PAGE_ARTIFACT_REMOVED"));
  } finally {
    await ctx.close();
  }
});

test("re-hydration escape hatch: an already-hydrated (buggy) draft is excluded by default, and only replanned when explicitly named", async () => {
  const ctx = await withEphemeralLocalD1();
  try {
    const LOGO_SHA = sha256("stale-zf-logo-bytes");
    const staleCover = { mediaId: `native-image:${LOGO_SHA}`, alt: "ZF release", sourceDimensions: { width: 200, height: 150 } };
    const buggyDocument = {
      version: 2,
      blocks: [
        { type: "image", media: { role: "body", source: "native", mediaId: `native-image:${LOGO_SHA}`, alt: "zf", caption: [], sourceDimensions: { width: 200, height: 150 } } },
        { type: "paragraph", content: [{ type: "text", text: "Page 1/2, 2015-05-13" }] },
        { type: "paragraph", content: [{ type: "text", text: "Conteúdo real do release." }] },
      ],
    };
    await seedArticle(ctx.db, {
      contentId: "wp-post:12", title: "ZF release já hidratado com bug", editorialDate: "2015-05-13", canonicalPath: "/releases/doze",
      version: 2, metadata: { title: "ZF release já hidratado com bug", editorialDate: "2015-05-13", organizationRefs: [], caseIds: [], eventIds: [], taxonomyRefs: [], cover: staleCover },
      document: buggyDocument,
    });
    await seedArchiveDocument(ctx.db, { sourceKey: "wordpress:post:12", wordpressId: 12, contentId: "wp-post:12",
      html: '<p><img src="https://mmeditorial.com.br/wp-content/uploads/zf.png" class="wp-image-600" alt="zf" width="200" height="150"/></p>'
        + '<p>Page 1/2, 2015-05-13</p><p>Conteúdo real do release.</p>',
      featuredMediaId: 600 });
    await seedAsset(ctx.db, { assetKey: "zf-logo-600", wordpressMediaId: 600, variantRole: "full-size", sha: LOGO_SHA, mime: "image/png" });
    await seedLedger(ctx.db, { sourceKey: "wordpress:post:12", targetId: "wp-post:12", phase: "DOCUMENT", result: "staged", position: 12 });

    const normalPlan = await deriveHydrationPlan({ db: ctx.db, targetIdentity: TARGET_IDENTITY, sourceArchivePlanSha256: PLAN_SHA });
    assert.ok(!normalPlan.plan.items.some((i) => i.contentId === "wp-post:12"), "already-hydrated draft never appears in the normal plan");
    assert.ok(normalPlan.skipped.some((s) => s.contentId === "wp-post:12" && /already hydrated/.test(s.reason)));

    const rehydrationPlan = await deriveHydrationPlan({
      db: ctx.db, targetIdentity: TARGET_IDENTITY, sourceArchivePlanSha256: PLAN_SHA, allowAlreadyHydrated: ["wp-post:12"],
    });
    const item = rehydrationPlan.plan.items.find((i) => i.contentId === "wp-post:12")!;
    assert.ok(item, "explicitly named content id is planned even though it is not the placeholder");
    assert.equal(item.currentDraftVersion, 2, "baseline is the CURRENT (already-hydrated) version, not the original placeholder version");
    assert.equal(item.targetMetadata.cover, undefined, "the stale cover from the buggy prior run is NOT carried forward just because coverDecision came out no-cover");
    assert.ok(!item.targetDocument.blocks.some((b) => b.type === "image"), "the decorative logo is suppressed again on re-hydration");
    assert.ok(!JSON.stringify(item.targetDocument).includes("Page 1/2, 2015-05-13"), "the page artifact is removed on re-hydration too");

    const result = await hydrateOne(ctx.db, item, NOW);
    assert.equal(result.status, "applied");
    const after = await getArticleDraft(ctx.db, "wp-post:12");
    assert.equal(after!.version, 3);
    assert.equal(after!.metadata.cover, undefined);
  } finally {
    await ctx.close();
  }
});

test("real-world regression: wp-post:11354-style already-hydrated item with logo+title+date header is correctly re-hydrated, idempotent, and fails closed on drift", async () => {
  const ctx = await withEphemeralLocalD1();
  try {
    const TITLE = "FPT Industrial equipa máquinas de construção presentes na M&T Expo 2015";
    const LOGO_SHA = sha256("cl_ftp_01-logo-bytes");
    const buggyDocument = {
      version: 2,
      blocks: [
        { type: "image", media: { role: "body", source: "native", mediaId: `native-image:${LOGO_SHA}`, alt: "cl_ftp_01", caption: [], sourceDimensions: { width: 200, height: 150 } } },
        { type: "paragraph", content: [{ type: "strong", children: [{ type: "text", text: TITLE }] }] },
        { type: "paragraph", content: [{ type: "text", text: "09-06-2015" }] },
        { type: "unordered-list", items: [[{ type: "text", text: "Conteúdo real da FPT." }]] },
      ],
    };
    await seedArticle(ctx.db, {
      contentId: "wp-post:13", title: TITLE, editorialDate: "2015-06-09", canonicalPath: "/releases/treze",
      version: 2,
      metadata: { title: TITLE, editorialDate: "2015-06-09", organizationRefs: [], caseIds: [], eventIds: [], taxonomyRefs: [],
        cover: { mediaId: `native-image:${LOGO_SHA}`, alt: "cl_ftp_01", sourceDimensions: { width: 200, height: 150 } } },
      document: buggyDocument,
    });
    await seedArchiveDocument(ctx.db, { sourceKey: "wordpress:post:13", wordpressId: 13, contentId: "wp-post:13",
      html: '<p><img src="https://mmeditorial.com.br/wp-content/uploads/cl_ftp_01.jpg" class="wp-image-800" alt="cl_ftp_01" width="200" height="150"/></p>'
        + `<p style="text-align: center;"><strong>${TITLE}</strong></p>`
        + '<p style="text-align: right;">09-06-2015</p>'
        + '<ul><li>Conteúdo real da FPT.</li></ul>',
      featuredMediaId: 800 });
    await seedAsset(ctx.db, { assetKey: "cl_ftp_01-800", wordpressMediaId: 800, variantRole: "full-size", sha: LOGO_SHA, mime: "image/jpeg" });
    await seedLedger(ctx.db, { sourceKey: "wordpress:post:13", targetId: "wp-post:13", phase: "DOCUMENT", result: "staged", position: 13 });

    const rehydrationPlan = await deriveHydrationPlan({
      db: ctx.db, targetIdentity: TARGET_IDENTITY, sourceArchivePlanSha256: PLAN_SHA, allowAlreadyHydrated: ["wp-post:13"],
    });
    const item = rehydrationPlan.plan.items.find((i) => i.contentId === "wp-post:13")!;
    assert.equal(item.targetMetadata.cover, undefined, "decorative logo suppressed from cover");
    assert.deepEqual(item.targetDocument.blocks, [{ type: "unordered-list", items: [[{ type: "text", text: "Conteúdo real da FPT." }]] }],
      "logo image AND the title+date letterhead header are both removed, leaving only real content");

    const applied = await hydrateOne(ctx.db, item, NOW);
    assert.equal(applied.status, "applied");
    const idempotent = await hydrateOne(ctx.db, item, NOW);
    assert.equal(idempotent.status, "already-applied", "idempotent re-hydration");

    const after = await getArticleDraft(ctx.db, "wp-post:13");
    assert.equal(after!.metadata.title, TITLE, "title unchanged");
    assert.equal(after!.metadata.editorialDate, "2015-06-09", "editorial date unchanged");
    const canonical = await ctx.db.prepare("SELECT canonical_path FROM canonical_urls WHERE content_id = ?").bind("wp-post:13").first<{ canonical_path: string }>();
    assert.equal(canonical!.canonical_path, "/releases/treze", "canonical path unchanged");
    const published = await ctx.db.prepare("SELECT 1 FROM article_publication_head WHERE content_id = ?").bind("wp-post:13").first();
    assert.equal(published, null, "zero publication side effects");

    // Drift refusal: re-plan against a state that has since moved.
    const draft = await getArticleDraft(ctx.db, "wp-post:13");
    await saveArticleDraft(ctx.db, {
      contentId: "wp-post:13", expectedVersion: draft!.version, metadata: draft!.metadata,
      document: { version: 2, blocks: [{ type: "paragraph", content: [{ type: "text", text: "Edição manual após a re-hidratação." }] }] },
      now: NOW,
    });
    const staleResult = await hydrateOne(ctx.db, item, NOW);
    assert.equal(staleResult.status, "drifted", "re-applying the same (now stale) plan item fails closed rather than overwriting the manual edit");
  } finally {
    await ctx.close();
  }
});

test("correctionOnly: a correction plan contains ONLY the named already-hydrated ids, never unioned with the ordinary pending set (real production incident: apply --max-operations N against an additive plan happened to be safe only because of ledger ordering — this makes it safe by construction instead)", async () => {
  const ctx = await withEphemeralLocalD1();
  try {
    await seedFixtures(ctx.db); // wp-post:1 and wp-post:2 are ordinary pending placeholders
    // wp-post:12 is a distinct, already-hydrated-with-bug item (reuses the fixture from the re-hydration escape-hatch test).
    const LOGO_SHA = sha256("correction-only-test-logo");
    const buggyDocument = { version: 2, blocks: [
      { type: "image", media: { role: "body", source: "native", mediaId: `native-image:${LOGO_SHA}`, alt: "x", caption: [], sourceDimensions: { width: 200, height: 150 } } },
      { type: "paragraph", content: [{ type: "text", text: "Conteúdo real." }] },
    ] };
    await seedArticle(ctx.db, { contentId: "wp-post:20", title: "Já hidratado com bug", editorialDate: "2020-01-01", canonicalPath: "/releases/vinte", version: 2, metadata: { title: "Já hidratado com bug", editorialDate: "2020-01-01", organizationRefs: [], caseIds: [], eventIds: [], taxonomyRefs: [] }, document: buggyDocument });
    await seedArchiveDocument(ctx.db, { sourceKey: "wordpress:post:20", wordpressId: 20, contentId: "wp-post:20",
      html: '<p><img src="https://mmeditorial.com.br/wp-content/uploads/x.png" class="wp-image-999" alt="x" width="200" height="150"/></p><p>Conteúdo real.</p>', featuredMediaId: 999 });
    await seedAsset(ctx.db, { assetKey: "x-999", wordpressMediaId: 999, variantRole: "full-size", sha: LOGO_SHA, mime: "image/png", width: 200, height: 150 });
    await seedLedger(ctx.db, { sourceKey: "wordpress:post:20", targetId: "wp-post:20", phase: "DOCUMENT", result: "staged", position: 20 });

    const additive = await deriveHydrationPlan({ db: ctx.db, targetIdentity: TARGET_IDENTITY, sourceArchivePlanSha256: PLAN_SHA, allowAlreadyHydrated: ["wp-post:20"] });
    assert.ok(additive.plan.items.some((i) => i.contentId === "wp-post:1"), "sanity: the default additive mode DOES union in ordinary pending items (existing, relied-upon behavior)");
    assert.equal(additive.plan.items.length, 3, "2 ordinary pending + 1 named correction item");

    const correctionOnly = await deriveHydrationPlan({ db: ctx.db, targetIdentity: TARGET_IDENTITY, sourceArchivePlanSha256: PLAN_SHA, allowAlreadyHydrated: ["wp-post:20"], correctionOnly: true });
    assert.deepEqual(correctionOnly.plan.items.map((i) => i.contentId), ["wp-post:20"], "REGRESSION GUARD: correctionOnly must contain ONLY the named id, never the ordinary pending set");
    assert.ok(!correctionOnly.plan.items.some((i) => i.contentId === "wp-post:1"));
    assert.ok(!correctionOnly.plan.items.some((i) => i.contentId === "wp-post:2"));
  } finally {
    await ctx.close();
  }
});

test("correctionOnly refuses an id that isn't part of the CREATE ledger, and refuses when the allow-list is empty (nothing to plan)", async () => {
  const ctx = await withEphemeralLocalD1();
  try {
    await seedFixtures(ctx.db);
    await assert.rejects(
      deriveHydrationPlan({ db: ctx.db, targetIdentity: TARGET_IDENTITY, sourceArchivePlanSha256: PLAN_SHA, allowAlreadyHydrated: ["wp-post:99999"], correctionOnly: true }),
      /not part of the CREATE ledger/,
    );
    await assert.rejects(
      deriveHydrationPlan({ db: ctx.db, targetIdentity: TARGET_IDENTITY, sourceArchivePlanSha256: PLAN_SHA, correctionOnly: true }),
      /requires at least one id/,
    );
  } finally {
    await ctx.close();
  }
});

test("the ORDINARY main plan (no allowAlreadyHydrated at all) never silently includes an already-hydrated correction-only item — unaffected by the correctionOnly change", async () => {
  const ctx = await withEphemeralLocalD1();
  try {
    await seedFixtures(ctx.db); // includes wp-post:4, already hydrated
    const main = await deriveHydrationPlan({ db: ctx.db, targetIdentity: TARGET_IDENTITY, sourceArchivePlanSha256: PLAN_SHA });
    assert.ok(!main.plan.items.some((i) => i.contentId === "wp-post:4"), "already-hydrated items never leak into a plain main-plan call");
  } finally {
    await ctx.close();
  }
});

test("--max-operations never substitutes for correct plan membership: a correctionOnly plan has nothing else for it to select regardless of the limit", async () => {
  const ctx = await withEphemeralLocalD1();
  try {
    await seedFixtures(ctx.db);
    const LOGO_SHA = sha256("max-ops-test-logo");
    const buggyDocument = { version: 2, blocks: [{ type: "paragraph", content: [{ type: "text", text: "Conteúdo já corrigido parcialmente." }] }] };
    await seedArticle(ctx.db, { contentId: "wp-post:21", title: "Item de correção único", editorialDate: "2020-02-02", canonicalPath: "/releases/vinte-um", version: 2, metadata: { title: "Item de correção único", editorialDate: "2020-02-02", organizationRefs: [], caseIds: [], eventIds: [], taxonomyRefs: [] }, document: buggyDocument });
    await seedArchiveDocument(ctx.db, { sourceKey: "wordpress:post:21", wordpressId: 21, contentId: "wp-post:21", html: "<p>Conteúdo já corrigido parcialmente.</p>", featuredMediaId: 0 });
    await seedLedger(ctx.db, { sourceKey: "wordpress:post:21", targetId: "wp-post:21", phase: "DOCUMENT", result: "staged", position: 21 });

    const { plan } = await deriveHydrationPlan({ db: ctx.db, targetIdentity: TARGET_IDENTITY, sourceArchivePlanSha256: PLAN_SHA, allowAlreadyHydrated: ["wp-post:21"], correctionOnly: true });
    // Even with a generous max-operations, applying this plan can only ever
    // touch the one item it actually contains — wp-post:1/2 (ordinary
    // pending) are structurally absent, not merely deprioritized by order.
    assert.equal(plan.items.length, 1);
    assert.equal(plan.items[0]!.contentId, "wp-post:21");
  } finally {
    await ctx.close();
  }
});

test("correctionOnly plan generation is deterministic across two independent generations", async () => {
  const ctx = await withEphemeralLocalD1();
  try {
    await seedFixtures(ctx.db);
    const LOGO_SHA = sha256("determinism-test-logo");
    const buggyDocument = { version: 2, blocks: [{ type: "paragraph", content: [{ type: "text", text: "X." }] }] };
    await seedArticle(ctx.db, { contentId: "wp-post:22", title: "Determinismo", editorialDate: "2020-03-03", canonicalPath: "/releases/vinte-dois", version: 2, metadata: { title: "Determinismo", editorialDate: "2020-03-03", organizationRefs: [], caseIds: [], eventIds: [], taxonomyRefs: [] }, document: buggyDocument });
    await seedArchiveDocument(ctx.db, { sourceKey: "wordpress:post:22", wordpressId: 22, contentId: "wp-post:22", html: "<p>X.</p>", featuredMediaId: 0 });
    await seedLedger(ctx.db, { sourceKey: "wordpress:post:22", targetId: "wp-post:22", phase: "DOCUMENT", result: "staged", position: 22 });

    const a = await deriveHydrationPlan({ db: ctx.db, targetIdentity: TARGET_IDENTITY, sourceArchivePlanSha256: PLAN_SHA, allowAlreadyHydrated: ["wp-post:22"], correctionOnly: true });
    const b = await deriveHydrationPlan({ db: ctx.db, targetIdentity: TARGET_IDENTITY, sourceArchivePlanSha256: PLAN_SHA, allowAlreadyHydrated: ["wp-post:22"], correctionOnly: true });
    assert.equal(a.sha256, b.sha256);
    assert.equal(Buffer.compare(a.bytes, b.bytes), 0);
  } finally {
    await ctx.close();
  }
});

test("local ledger: refuses to mix runs from a different plan SHA", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "mm-hydration-ledger-"));
  const file = path.join(dir, "apply-ledger.json");
  try {
    let ledger = loadLocalLedger(file, PLAN_SHA);
    ledger = appendLocalLedger(file, ledger, { contentId: "wp-post:1", sourceKey: "wordpress:post:1", status: "applied", detail: null, occurredAt: NOW });
    assert.equal(ledger.entries.length, 1);
    assert.throws(() => loadLocalLedger(file, "b".repeat(64)));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
