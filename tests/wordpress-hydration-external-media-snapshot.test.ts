import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { extractExternalInlineImages } from "../tools/wordpress-hydration/external-media-extract.ts";
import {
  buildExternalSnapshotPlan,
  MAX_FETCH_BYTES,
  planBytes,
  readApprovedExternalSnapshotPlan,
  refuseIfPlanPathExists,
  sha256,
} from "../tools/wordpress-hydration/external-media-snapshot-core.ts";
import {
  applyExternalSnapshotPlan,
  postflightExternalSnapshotPlan,
} from "../tools/wordpress-hydration/external-media-snapshot-cli.ts";
import { withLocalMedia } from "./helpers/local-media.ts";
import { minimalJpeg, minimalPng, plainTextBytes } from "./helpers/image-fixtures.ts";
import { MAX_NATIVE_MEDIA_BYTES } from "../src/server/editorial/media/limits.ts";
import { getArticleDraft } from "../src/server/editorial/persistence/article-drafts.ts";

const HOST = "files.pressmanager.net";

function renderedHtmlFixture(): string {
  const url = (name: string) => `https://${HOST}/clientes/e4d6f1b2274a29cd1d44897189bd8d95/imagens/2026/07/22/${name}_medium.jpg`;
  const image = (name: string, caption: string) =>
    `<p style="text-align: center;"><strong><img decoding="async" loading="lazy" src="${url(name)}" alt="" width="300" height="199" /><br />${caption}</strong></p>`;
  return [
    "<p>Some intro text.</p>",
    image("02ededde5c884d9c42eca1ad1263ec85", "Furgão Alumínio Série Evolut 2026 Librelato"),
    "<p>More text between images.</p>",
    image("9a1ceb8235d0ecf462e7e9493042b75f", "Fita de vedação entre as emendas"),
    image("83b76132130570097af57c07cea655d7", "Furgão Lonado Série Evolut 2026 Librelato"),
    image("50ef623ca08a8b96efe4a9b48d6856d0", "Furgão Frigorífico Série Evolut 2026 Librelato"),
    "<p>Closing text.</p>",
  ].join("\n");
}

function withTempDir<T>(fn: (dir: string) => T): T {
  const dir = mkdtempSync(path.join(tmpdir(), "external-media-snapshot-"));
  try {
    return fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("extracts exactly four images in correct order, with captions", () => {
  const refs = extractExternalInlineImages(renderedHtmlFixture(), HOST);
  assert.equal(refs.length, 4);
  assert.deepEqual(refs.map((r) => r.ordinal), [1, 2, 3, 4]);
  assert.match(refs[0]!.url, /02ededde5c884d9c42eca1ad1263ec85/);
  assert.equal(refs[0]!.caption, "Furgão Alumínio Série Evolut 2026 Librelato");
  assert.equal(refs[3]!.caption, "Furgão Frigorífico Série Evolut 2026 Librelato");
  assert.ok(refs.every((r) => r.host === HOST));
});

test("refuses when the caption/wrapper structure is missing (changed source structure)", () => {
  const brokenHtml = `<p><img src="https://${HOST}/x/y_medium.jpg" alt="" /></p>`; // no <strong> wrapper, no caption
  assert.throws(() => extractExternalInlineImages(brokenHtml, HOST), /not wrapped in the expected <strong>/);
});

test("refuses when an image is wrapped in <strong> but has no caption text after it", () => {
  const brokenHtml = `<p><strong><img src="https://${HOST}/x/y_medium.jpg" alt="" /></strong></p>`;
  assert.throws(() => extractExternalInlineImages(brokenHtml, HOST), /no caption text in its expected position/);
});

test("ignores images on a different host entirely", () => {
  const html = `<p><strong><img src="https://not-the-expected-host.example/x.jpg" /><br />caption</strong></p>`;
  assert.deepEqual(extractExternalInlineImages(html, HOST), []);
});

test("plan build rejects non-image response bytes", () => {
  assert.throws(
    () =>
      buildExternalSnapshotPlan({
        contentId: "wp-post:16830",
        sourceArchiveRenderedHtmlHash: sha256("html"),
        images: [{ ordinal: 1, url: "https://x/y.jpg", host: HOST, caption: "c", bytes: plainTextBytes() }],
      }),
    /not a recognized image format/,
  );
});

test("plan build rejects an oversized response", () => {
  const oversized = new Uint8Array(MAX_FETCH_BYTES + 1);
  assert.throws(
    () =>
      buildExternalSnapshotPlan({
        contentId: "wp-post:16830",
        sourceArchiveRenderedHtmlHash: sha256("html"),
        images: [{ ordinal: 1, url: "https://x/y.jpg", host: HOST, caption: "c", bytes: oversized }],
      }),
    /over the .*-byte ceiling/,
  );
});

test("MAX_FETCH_BYTES matches the app's own native media size ceiling", () => {
  assert.equal(MAX_FETCH_BYTES, MAX_NATIVE_MEDIA_BYTES);
});

test("MIME is sniffed from real bytes, never trusted from the URL's .jpg extension", () => {
  // Deliberately a PNG's real bytes behind a "_medium.jpg"-named URL, exactly
  // like every one of wp-post:16830's real external images.
  const plan = buildExternalSnapshotPlan({
    contentId: "wp-post:16830",
    sourceArchiveRenderedHtmlHash: sha256("html"),
    images: [{ ordinal: 1, url: "https://x/y_medium.jpg", host: HOST, caption: "c", bytes: minimalPng(300, 199) }],
  });
  assert.equal(plan.items[0]!.mimeType, "image/png");
});

test("deterministic SHA/object identity: same bytes always produce the same sha256/objectKey/assetKey", () => {
  const bytes = minimalJpeg(300, 199);
  const build = () =>
    buildExternalSnapshotPlan({
      contentId: "wp-post:16830",
      sourceArchiveRenderedHtmlHash: sha256("html"),
      images: [{ ordinal: 2, url: "https://x/y.jpg", host: HOST, caption: "c", bytes }],
    });
  const a = build();
  const b = build();
  assert.equal(a.items[0]!.sha256, b.items[0]!.sha256);
  assert.equal(a.items[0]!.objectKey, `wordpress-public-archive/sha256/${a.items[0]!.sha256}`);
  assert.equal(a.items[0]!.assetKey, "wordpress:external-media:wp-post:16830:2");
  assert.equal(a.items[0]!.assetKey, b.items[0]!.assetKey);
});

test("the same plan produced twice from the same frozen byte inputs is byte-identical", () => {
  const images = [
    { ordinal: 1, url: "https://x/1.jpg", host: HOST, caption: "one", bytes: minimalJpeg(300, 199) },
    { ordinal: 2, url: "https://x/2.jpg", host: HOST, caption: "two", bytes: minimalPng(300, 149) },
  ];
  const planA = buildExternalSnapshotPlan({ contentId: "wp-post:16830", sourceArchiveRenderedHtmlHash: sha256("html"), images });
  const planB = buildExternalSnapshotPlan({ contentId: "wp-post:16830", sourceArchiveRenderedHtmlHash: sha256("html"), images });
  assert.deepEqual(planBytes(planA), planBytes(planB));
  assert.equal(sha256(planBytes(planA)), sha256(planBytes(planB)));
});

test("existing plan output path refuses overwrite, existing bytes/sidecar survive the refusal", () => {
  withTempDir((dir) => {
    const out = path.join(dir, "plan.json");
    const sidecar = `${out}.sha256`;
    writeFileSync(out, "frozen bytes");
    writeFileSync(sidecar, "some-sha  plan.json\n");
    assert.throws(() => refuseIfPlanPathExists(out), /refusing to overwrite existing plan/);
    assert.equal(readFileSync(out, "utf8"), "frozen bytes");
    assert.equal(readFileSync(sidecar, "utf8"), "some-sha  plan.json\n");
  });
});

function samplePlan() {
  const images = [
    { ordinal: 1, url: "https://x/1.jpg", host: HOST, caption: "one", bytes: minimalJpeg(300, 199) },
    { ordinal: 2, url: "https://x/2.jpg", host: HOST, caption: "two", bytes: minimalPng(300, 149) },
  ];
  return buildExternalSnapshotPlan({ contentId: "wp-post:16830", sourceArchiveRenderedHtmlHash: sha256("html"), images });
}
function fetchBytesFor(plan: ReturnType<typeof samplePlan>) {
  const byUrl = new Map(
    plan.items.map((item, i) => [item.sourceUrl, i === 0 ? minimalJpeg(300, 199) : minimalPng(300, 149)]),
  );
  return async (url: string) => {
    const bytes = byUrl.get(url);
    if (!bytes) throw new Error(`unexpected fetch for ${url}`);
    return bytes;
  };
}

test("apply is idempotent: re-running against an already-fully-applied plan is all no-ops", async () => {
  const media = await withLocalMedia();
  try {
    const plan = samplePlan();
    const fetchBytes = fetchBytesFor(plan);
    const first = await applyExternalSnapshotPlan(media.db, media.bucket, plan, { maxOperations: 2, fetchTimeoutMs: 5000, fetchBytes });
    assert.deepEqual(first.results.map((r) => r.outcome), ["written", "written"]);
    const second = await applyExternalSnapshotPlan(media.db, media.bucket, plan, { maxOperations: 2, fetchTimeoutMs: 5000, fetchBytes });
    assert.deepEqual(second.results.map((r) => r.outcome), ["no-op", "no-op"]);
  } finally {
    await media.close();
  }
});

test("apply fails closed when an existing archive row has conflicting metadata", async () => {
  const media = await withLocalMedia();
  try {
    const plan = samplePlan();
    const conflictingBytes = minimalJpeg(999, 999);
    await media.db
      .prepare(
        `INSERT INTO wordpress_archive_assets
           (asset_key, wordpress_media_id, variant_role, source_url, original_filename,
            sha256, object_key, byte_size, mime_type, width, height, disposition, metadata_json, imported_at)
         VALUES (?, NULL, 'direct', ?, 'x.jpg', ?, ?, ?, 'image/jpeg', 999, 999, 'renderable', '{}', ?)`,
      )
      .bind(
        plan.items[0]!.assetKey,
        "https://a-completely-different-url/x.jpg",
        sha256(conflictingBytes),
        `wordpress-public-archive/sha256/${sha256(conflictingBytes)}`,
        conflictingBytes.length,
        new Date().toISOString(),
      )
      .run();
    await assert.rejects(
      applyExternalSnapshotPlan(media.db, media.bucket, plan, {
        maxOperations: 2,
        fetchTimeoutMs: 5000,
        fetchBytes: fetchBytesFor(plan),
      }),
      /conflicting metadata/,
    );
  } finally {
    await media.close();
  }
});

test("partial prior completion (1 of 2 already applied) resumes safely: existing item is verified no-op, missing item is written", async () => {
  const media = await withLocalMedia();
  try {
    const plan = samplePlan();
    const fetchBytes = fetchBytesFor(plan);
    // Apply only item 1 first, directly, simulating an interrupted prior run.
    const partial = await applyExternalSnapshotPlan(
      media.db,
      media.bucket,
      { ...plan, items: [plan.items[0]!] },
      { maxOperations: 1, fetchTimeoutMs: 5000, fetchBytes },
    );
    assert.deepEqual(partial.results.map((r) => r.outcome), ["written"]);

    // Resume against the full plan.
    const resumed = await applyExternalSnapshotPlan(media.db, media.bucket, plan, {
      maxOperations: 2,
      fetchTimeoutMs: 5000,
      fetchBytes,
    });
    assert.deepEqual(
      resumed.results.map((r) => ({ assetKey: r.assetKey, outcome: r.outcome })),
      [
        { assetKey: plan.items[0]!.assetKey, outcome: "no-op" },
        { assetKey: plan.items[1]!.assetKey, outcome: "written" },
      ],
    );

    const postflight = await postflightExternalSnapshotPlan(media.db, media.bucket, plan);
    assert.equal(postflight.allMatch, true);
  } finally {
    await media.close();
  }
});

test("postflight fails allMatch when a row is entirely missing", async () => {
  const media = await withLocalMedia();
  try {
    const plan = samplePlan();
    const result = await postflightExternalSnapshotPlan(media.db, media.bucket, plan);
    assert.equal(result.allMatch, false);
    assert.ok(result.checks.every((c) => !c.exists));
  } finally {
    await media.close();
  }
});

test("Slice A never touches article_drafts", async () => {
  const media = await withLocalMedia();
  try {
    const plan = samplePlan();
    await applyExternalSnapshotPlan(media.db, media.bucket, plan, {
      maxOperations: 2,
      fetchTimeoutMs: 5000,
      fetchBytes: fetchBytesFor(plan),
    });
    const draft = await getArticleDraft(media.db, "wp-post:16830");
    assert.equal(draft, null);
  } finally {
    await media.close();
  }
});

test("readApprovedExternalSnapshotPlan refuses a stale/wrong SHA", () => {
  const plan = samplePlan();
  const bytes = planBytes(plan);
  assert.throws(() => readApprovedExternalSnapshotPlan(bytes, "a".repeat(64)), /Stale or unapproved/);
  assert.doesNotThrow(() => readApprovedExternalSnapshotPlan(bytes, sha256(bytes)));
});
