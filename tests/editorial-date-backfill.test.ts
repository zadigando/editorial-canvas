// MM Editorial — Editorial Date Backfill (Slice D3A) tooling tests.
// Local/ephemeral D1 only — never production. Mirrors
// tests/article-editorial-date.test.ts's fixture conventions.
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync, writeFileSync } from "node:fs";
import { withEphemeralLocalD1 } from "./helpers/local-d1.ts";
import {
  createArticleDraft,
  saveArticleDraft,
} from "../src/server/editorial/persistence/article-drafts.ts";
import {
  publishSavedDraft,
  matchesDraft,
  matchesDraftMetadata,
} from "../src/server/editorial/persistence/lifecycle.ts";
import { getPublishedArticle } from "../src/server/editorial/persistence/publication.ts";
import { getArticleRevision } from "../src/server/editorial/persistence/article-revisions.ts";
import { createEditorialServices } from "../src/server/editorial/runtime/services.ts";
import type { ArticleDraftMetadata } from "../src/server/editorial/validation/draft.ts";
import type { EditorialDocument } from "../src/content/domain/document.ts";
import type { D1Database } from "../src/server/editorial/db/d1-types.ts";
import {
  backfillPlanSchema,
  loadBackfillPlan,
  validateBackfillPlanIdentity,
  backfillPlanSha256,
  BACKFILL_BATCH_SIZE,
  type BackfillPlan,
  type BackfillPlanItem,
} from "../tools/release-import/editorial-date-backfill-contracts.ts";
import type { BatchIdentityEntry } from "../tools/release-import/batch-identity.ts";
import {
  assessItem,
  runGlobalPreflight,
  applyOneItem,
  runBackfillApply,
  runFinalPostflight,
  type BackfillDependencies,
  type BackfillServices,
} from "../tools/release-import/editorial-date-backfill-core.ts";

const now = "2026-09-09T12:00:00Z";
const later = "2027-01-01T00:00:00.000Z";
let seq = 0;
const freshId = (prefix: string) => `${prefix}-${(seq++).toString(36)}`;

function metadata(overrides: Partial<ArticleDraftMetadata> = {}): ArticleDraftMetadata {
  return {
    title: "MM inicia parceria com fornecedora nacional",
    summary: "Resumo suficiente para SEO e revisão.",
    organizationRefs: [],
    caseIds: [],
    eventIds: [],
    taxonomyRefs: [],
    ...overrides,
  };
}
function document(text = "Corpo do artigo nativo."): EditorialDocument {
  return { version: 2, blocks: [{ type: "paragraph", content: [{ type: "text", text }] }] };
}

async function deps(db: D1Database): Promise<BackfillDependencies> {
  const services: BackfillServices = createEditorialServices(db);
  return { services, matchesDraft, matchesDraftMetadata };
}

/** Creates a draft with no editorialDate anywhere and publishes it once —
 * the PRISTINE starting state every READY_TO_SAVE scenario needs. */
async function publishPristine(
  db: D1Database,
  contentId: string,
  metadataOverrides: Partial<ArticleDraftMetadata> = {},
) {
  await createArticleDraft(db, {
    contentId,
    kind: "release",
    metadata: metadata(metadataOverrides),
    document: document(),
    now,
  });
  const outcome = await publishSavedDraft(db, contentId, 1, "actor-1", now);
  assert.equal(outcome.ok, true, "fixture publish must succeed");
  return outcome;
}

function planItem(
  overrides: Partial<BackfillPlanItem> & {
    sequence: number;
    contentId: string;
    editorialDate: string;
  },
): BackfillPlanItem {
  return { source: "SOURCE_DATELINE", ...overrides };
}

function build23BatchAndPlan(): { batchIdentity: BatchIdentityEntry[]; plan: BackfillPlan } {
  const batchIdentity: BatchIdentityEntry[] = Array.from(
    { length: BACKFILL_BATCH_SIZE },
    (_, i) => ({
      sequence: i + 1,
      contentId: freshId(`batch-${i + 1}`),
    }),
  );
  const plan: BackfillPlan = {
    schemaVersion: 1,
    items: batchIdentity.map((entry) =>
      planItem({
        sequence: entry.sequence,
        contentId: entry.contentId,
        editorialDate: "2026-09-01",
      }),
    ),
  };
  return { batchIdentity, plan };
}

// =========================== PLAN CONTRACTS ===========================

test("1. a valid 23-item plan is accepted (schema + identity)", () => {
  const { batchIdentity, plan } = build23BatchAndPlan();
  assert.equal(backfillPlanSchema.safeParse(plan).success, true);
  assert.equal(validateBackfillPlanIdentity(plan, batchIdentity), null);
});

test("2. a plan missing a sequence (wrong sequence set) is rejected", () => {
  const { batchIdentity, plan } = build23BatchAndPlan();
  // Replace sequence 23 with a duplicate-looking but out-of-range sequence
  // 24 — count stays 23, but the {1..23} set is violated.
  plan.items[plan.items.length - 1]!.sequence = 24;
  const reason = validateBackfillPlanIdentity(plan, batchIdentity);
  assert.ok(reason?.includes("sequence set must be exactly"));
});

test("3. a plan with a duplicate sequence number is rejected", () => {
  const { batchIdentity, plan } = build23BatchAndPlan();
  plan.items[1]!.sequence = plan.items[0]!.sequence;
  const reason = validateBackfillPlanIdentity(plan, batchIdentity);
  assert.ok(reason?.includes("duplicate sequence"));
});

test("4. a plan with a duplicate or wrong contentId is rejected", () => {
  const { batchIdentity, plan } = build23BatchAndPlan();
  // (a) duplicate contentId across two sequences
  const dup = structuredClone(plan) as BackfillPlan;
  dup.items[1]!.contentId = dup.items[0]!.contentId;
  assert.ok(validateBackfillPlanIdentity(dup, batchIdentity)?.includes("duplicate contentId"));

  // (b) a contentId that does not match the reviewed batch identity
  const wrong = structuredClone(plan) as BackfillPlan;
  wrong.items[0]!.contentId = "totally-unreviewed-content-id";
  assert.ok(
    validateBackfillPlanIdentity(wrong, batchIdentity)?.includes(
      "does not match the reviewed batch identity",
    ),
  );
});

test("5. an invalid calendar date is rejected at the schema level", () => {
  const { plan } = build23BatchAndPlan();
  const bad = structuredClone(plan) as BackfillPlan;
  (bad.items[0] as unknown as { editorialDate: string }).editorialDate = "15/09/2026";
  assert.equal(backfillPlanSchema.safeParse(bad).success, false);

  const badYear = structuredClone(plan) as BackfillPlan;
  (badYear.items[0] as unknown as { editorialDate: string }).editorialDate = "2026-13-40";
  assert.equal(backfillPlanSchema.safeParse(badYear).success, false);
});

test("6. plan SHA-256 confirmation detects a stale/tampered plan", () => {
  const { plan } = build23BatchAndPlan();
  const sha = backfillPlanSha256(plan);
  assert.notEqual(sha, "0000000000000000000000000000000000000000000000000000000000000");

  const mutated = structuredClone(plan) as BackfillPlan;
  mutated.items[0]!.editorialDate = "2026-09-02";
  const mutatedSha = backfillPlanSha256(mutated);
  assert.notEqual(
    mutatedSha,
    sha,
    "editing a single date must change the plan's own recomputed SHA — this is the mechanism --confirm relies on",
  );
  // Same content, re-serialized — same hash (canonicalContentJson stability).
  assert.equal(backfillPlanSha256(JSON.parse(JSON.stringify(plan))), sha);
});

test("loadBackfillPlan reads and schema-validates a real file from disk", () => {
  const { plan } = build23BatchAndPlan();
  const path = `/tmp/backfill-plan-test-${freshId("file")}.json`;
  writeFileSync(path, JSON.stringify(plan));
  const loaded = loadBackfillPlan(path);
  assert.equal(loaded.items.length, BACKFILL_BATCH_SIZE);
  assert.throws(() => loadBackfillPlan("/tmp/does-not-exist-backfill-plan.json"));
});

// =========================== STATE MACHINE ===========================

test("7. a pristine published item classifies as READY_TO_SAVE", async () => {
  const ctx = await withEphemeralLocalD1();
  try {
    const contentId = freshId("pristine");
    await publishPristine(ctx.db, contentId);
    const d = await deps(ctx.db);
    const assessment = await assessItem(
      d,
      planItem({ sequence: 1, contentId, editorialDate: "2026-09-15" }),
    );
    assert.equal(assessment.state, "READY_TO_SAVE");
    assert.equal(assessment.draftVersion, 1);
  } finally {
    await ctx.close();
  }
});

test("8. an unrelated pending draft edit causes CONFLICT, not READY_TO_SAVE", async () => {
  const ctx = await withEphemeralLocalD1();
  try {
    const contentId = freshId("unrelated-edit");
    await publishPristine(ctx.db, contentId);
    const saveResult = await saveArticleDraft(ctx.db, {
      contentId,
      expectedVersion: 1,
      metadata: metadata({ title: "Título alterado sem publicar" }),
      document: document(),
      now,
    });
    assert.equal(saveResult.ok, true);
    const d = await deps(ctx.db);
    const assessment = await assessItem(
      d,
      planItem({ sequence: 1, contentId, editorialDate: "2026-09-15" }),
    );
    assert.equal(assessment.state, "CONFLICT");
    assert.ok(assessment.reason?.includes("unrelated unpublished changes"));
  } finally {
    await ctx.close();
  }
});

test("9. an existing DIFFERENT draft editorialDate causes CONFLICT", async () => {
  const ctx = await withEphemeralLocalD1();
  try {
    const contentId = freshId("wrong-draft-date");
    await createArticleDraft(ctx.db, {
      contentId,
      kind: "release",
      metadata: metadata({ editorialDate: "2020-01-01" }),
      document: document(),
      now,
    });
    const outcome = await publishSavedDraft(ctx.db, contentId, 1, "actor-1", now);
    assert.equal(outcome.ok, true);
    const d = await deps(ctx.db);
    const assessment = await assessItem(
      d,
      planItem({ sequence: 1, contentId, editorialDate: "2026-09-15" }),
    );
    assert.equal(assessment.state, "CONFLICT");
  } finally {
    await ctx.close();
  }
});

test("10. an existing DIFFERENT publication-head editorialDate causes CONFLICT", async () => {
  const ctx = await withEphemeralLocalD1();
  try {
    const contentId = freshId("wrong-head-date");
    // Publishing with editorialDate already set makes head, revision AND
    // draft all carry "2020-01-01" — a genuinely different existing date,
    // not merely a pristine-null state.
    await createArticleDraft(ctx.db, {
      contentId,
      kind: "release",
      metadata: metadata({ editorialDate: "2020-01-01" }),
      document: document(),
      now,
    });
    await publishSavedDraft(ctx.db, contentId, 1, "actor-1", now);
    const published = await getPublishedArticle(ctx.db, contentId);
    assert.equal(published?.editorialDate, "2020-01-01");

    const d = await deps(ctx.db);
    const assessment = await assessItem(
      d,
      planItem({ sequence: 1, contentId, editorialDate: "2026-09-15" }),
    );
    assert.equal(assessment.state, "CONFLICT");
  } finally {
    await ctx.close();
  }
});

// =========================== APPLY ===========================

test("11. READY_TO_SAVE apply changes ONLY editorialDate on the draft", async () => {
  const ctx = await withEphemeralLocalD1();
  try {
    const contentId = freshId("save-only-date");
    await publishPristine(ctx.db, contentId, { summary: "Resumo original intacto." });
    const d = await deps(ctx.db);
    const outcome = await applyOneItem(
      d,
      planItem({ sequence: 1, contentId, editorialDate: "2026-09-15" }),
      "editorial-date-backfill:test",
      () => later,
    );
    assert.equal(outcome.status, "applied");
    const draft = await d.services.drafts.get(contentId);
    assert.equal(draft?.metadata.editorialDate, "2026-09-15");
    assert.equal(draft?.metadata.title, "MM inicia parceria com fornecedora nacional");
    assert.equal(draft?.metadata.summary, "Resumo original intacto.");
    assert.equal(draft?.version, 2, "exactly one save increments version by exactly 1");
  } finally {
    await ctx.close();
  }
});

test("12. a normal apply creates a NEW immutable revision", async () => {
  const ctx = await withEphemeralLocalD1();
  try {
    const contentId = freshId("new-revision");
    await publishPristine(ctx.db, contentId);
    const before = await getPublishedArticle(ctx.db, contentId);
    const d = await deps(ctx.db);
    const outcome = await applyOneItem(
      d,
      planItem({ sequence: 1, contentId, editorialDate: "2026-09-15" }),
      "editorial-date-backfill:test",
      () => later,
    );
    assert.equal(outcome.status, "applied");
    const after = await getPublishedArticle(ctx.db, contentId);
    assert.notEqual(after?.revisionId, before?.revisionId);
    assert.ok(await getArticleRevision(ctx.db, after!.revisionId));
  } finally {
    await ctx.close();
  }
});

test("13. a normal apply updates the publication-head projection", async () => {
  const ctx = await withEphemeralLocalD1();
  try {
    const contentId = freshId("head-projection");
    await publishPristine(ctx.db, contentId);
    const d = await deps(ctx.db);
    await applyOneItem(
      d,
      planItem({ sequence: 1, contentId, editorialDate: "2026-09-15" }),
      "editorial-date-backfill:test",
      () => later,
    );
    const published = await getPublishedArticle(ctx.db, contentId);
    assert.equal(published?.editorialDate, "2026-09-15");
    const revision = await getArticleRevision(ctx.db, published!.revisionId);
    assert.equal(revision?.article.editorialDate, "2026-09-15");
  } finally {
    await ctx.close();
  }
});

test("14. the operational publish timestamp is the real current now, never the historical date", async () => {
  const ctx = await withEphemeralLocalD1();
  try {
    const contentId = freshId("real-now");
    await publishPristine(ctx.db, contentId);
    const d = await deps(ctx.db);
    await applyOneItem(
      d,
      planItem({ sequence: 1, contentId, editorialDate: "2026-09-15" }),
      "editorial-date-backfill:test",
      () => later,
    );
    const published = await getPublishedArticle(ctx.db, contentId);
    assert.equal(published?.publishedAt, later);
    assert.notEqual(published?.publishedAt, "2026-09-15");
    const events = await d.services.publication.listEvents(contentId);
    assert.equal(events.at(-1)?.occurredAt, later);
  } finally {
    await ctx.close();
  }
});

test("15. the OLD immutable revision remains completely unchanged", async () => {
  const ctx = await withEphemeralLocalD1();
  try {
    const contentId = freshId("old-revision-untouched");
    await publishPristine(ctx.db, contentId);
    const before = await getPublishedArticle(ctx.db, contentId);
    const oldRevisionBefore = await getArticleRevision(ctx.db, before!.revisionId);
    const d = await deps(ctx.db);
    await applyOneItem(
      d,
      planItem({ sequence: 1, contentId, editorialDate: "2026-09-15" }),
      "editorial-date-backfill:test",
      () => later,
    );
    const oldRevisionAfter = await getArticleRevision(ctx.db, before!.revisionId);
    assert.equal(oldRevisionAfter?.article.editorialDate, undefined);
    assert.deepEqual(oldRevisionAfter?.article, oldRevisionBefore?.article);
  } finally {
    await ctx.close();
  }
});

test("16. existing publication events are preserved and exactly one publish event is appended", async () => {
  const ctx = await withEphemeralLocalD1();
  try {
    const contentId = freshId("events-appended");
    await publishPristine(ctx.db, contentId);
    const d = await deps(ctx.db);
    const eventsBefore = await d.services.publication.listEvents(contentId);
    assert.equal(eventsBefore.length, 1);

    await applyOneItem(
      d,
      planItem({ sequence: 1, contentId, editorialDate: "2026-09-15" }),
      "editorial-date-backfill:test",
      () => later,
    );
    const eventsAfter = await d.services.publication.listEvents(contentId);
    assert.equal(eventsAfter.length, 2);
    assert.deepEqual(eventsAfter[0], eventsBefore[0]);
    assert.equal(eventsAfter[1]?.operation, "publish");
    assert.equal(eventsAfter[1]?.occurredAt, later);
  } finally {
    await ctx.close();
  }
});

// =========================== RESUMABILITY ===========================

test("17. a run that stopped right after the draft save classifies as READY_TO_PUBLISH on rerun", async () => {
  const ctx = await withEphemeralLocalD1();
  try {
    const contentId = freshId("recovery-save-only");
    await publishPristine(ctx.db, contentId);
    // Simulate a prior run that saved but crashed before publishing.
    const saveResult = await saveArticleDraft(ctx.db, {
      contentId,
      expectedVersion: 1,
      metadata: metadata({ editorialDate: "2026-09-15" }),
      document: document(),
      now,
    });
    assert.equal(saveResult.ok, true);
    const d = await deps(ctx.db);
    const assessment = await assessItem(
      d,
      planItem({ sequence: 1, contentId, editorialDate: "2026-09-15" }),
    );
    assert.equal(assessment.state, "READY_TO_PUBLISH");
  } finally {
    await ctx.close();
  }
});

test("18. READY_TO_PUBLISH republishes WITHOUT a second draft save", async () => {
  const ctx = await withEphemeralLocalD1();
  try {
    const contentId = freshId("recovery-republish");
    await publishPristine(ctx.db, contentId);
    await saveArticleDraft(ctx.db, {
      contentId,
      expectedVersion: 1,
      metadata: metadata({ editorialDate: "2026-09-15" }),
      document: document(),
      now,
    });
    const d = await deps(ctx.db);
    const versionBefore = (await d.services.drafts.get(contentId))!.version;
    const outcome = await applyOneItem(
      d,
      planItem({ sequence: 1, contentId, editorialDate: "2026-09-15" }),
      "editorial-date-backfill:test",
      () => later,
    );
    assert.equal(outcome.status, "applied");
    const draftAfter = await d.services.drafts.get(contentId);
    assert.equal(
      draftAfter?.version,
      versionBefore,
      "no second save — draft version must not change",
    );
    const published = await getPublishedArticle(ctx.db, contentId);
    assert.equal(published?.editorialDate, "2026-09-15");
  } finally {
    await ctx.close();
  }
});

test("19. a fully corrected item classifies as ALREADY_APPLIED", async () => {
  const ctx = await withEphemeralLocalD1();
  try {
    const contentId = freshId("already-applied");
    await publishPristine(ctx.db, contentId);
    const d = await deps(ctx.db);
    const item = planItem({ sequence: 1, contentId, editorialDate: "2026-09-15" });
    await applyOneItem(d, item, "editorial-date-backfill:test", () => later);
    const assessment = await assessItem(d, item);
    assert.equal(assessment.state, "ALREADY_APPLIED");
  } finally {
    await ctx.close();
  }
});

test("20. a full rerun after completion is idempotent — zero further mutation", async () => {
  const ctx = await withEphemeralLocalD1();
  try {
    const contentId = freshId("idempotent-rerun");
    await publishPristine(ctx.db, contentId);
    const d = await deps(ctx.db);
    const plan: BackfillPlan = {
      schemaVersion: 1,
      items: [planItem({ sequence: 1, contentId, editorialDate: "2026-09-15" })],
    };
    const first = await runBackfillApply(d, plan, "editorial-date-backfill:test", () => later);
    assert.deepEqual(first.appliedSequences, [1]);

    const publishedAfterFirst = await getPublishedArticle(ctx.db, contentId);
    const versionAfterFirst = (await d.services.drafts.get(contentId))!.version;

    const second = await runBackfillApply(
      d,
      plan,
      "editorial-date-backfill:test",
      () => "2028-01-01T00:00:00.000Z",
    );
    assert.deepEqual(second.appliedSequences, []);
    assert.deepEqual(second.skippedSequences, [1]);

    const publishedAfterSecond = await getPublishedArticle(ctx.db, contentId);
    const versionAfterSecond = (await d.services.drafts.get(contentId))!.version;
    assert.equal(publishedAfterSecond?.revisionId, publishedAfterFirst?.revisionId);
    assert.equal(versionAfterSecond, versionAfterFirst);
  } finally {
    await ctx.close();
  }
});

// =========================== GLOBAL SAFETY ===========================

test("21. one target CONFLICT in global preflight means ZERO mutation for the whole plan", async () => {
  const ctx = await withEphemeralLocalD1();
  try {
    const goodContentId = freshId("global-preflight-good");
    await publishPristine(ctx.db, goodContentId);
    const missingContentId = freshId("global-preflight-missing");
    const d = await deps(ctx.db);
    const plan: BackfillPlan = {
      schemaVersion: 1,
      items: [
        planItem({ sequence: 1, contentId: goodContentId, editorialDate: "2026-09-15" }),
        planItem({ sequence: 2, contentId: missingContentId, editorialDate: "2026-09-14" }),
      ],
    };
    const result = await runBackfillApply(d, plan, "editorial-date-backfill:test", () => later);
    assert.deepEqual(result.appliedSequences, []);
    assert.deepEqual(result.skippedSequences, []);
    assert.equal(result.globalPreflight.ok, false);

    const goodDraft = await d.services.drafts.get(goodContentId);
    assert.equal(goodDraft?.version, 1, "the otherwise-valid item must not be touched either");
    const goodPublished = await getPublishedArticle(ctx.db, goodContentId);
    assert.equal(goodPublished?.editorialDate, null);
  } finally {
    await ctx.close();
  }
});

test("22. a stale draft version between preflight and the actual save stops safely", async () => {
  const ctx = await withEphemeralLocalD1();
  try {
    const contentId = freshId("stale-version-race");
    await publishPristine(ctx.db, contentId);
    const real = createEditorialServices(ctx.db);
    let getCallCount = 0;
    const racingDrafts: BackfillServices["drafts"] = {
      get: async (id: string) => {
        getCallCount += 1;
        const draftSnapshot = await real.drafts.get(id);
        // The SECOND get() inside applyOneItem's READY_TO_SAVE branch is the
        // one whose returned version becomes the save's expectedVersion —
        // inject a genuine concurrent bump right after it reads, before it
        // can save, simulating another process racing this apply.
        if (getCallCount === 2 && draftSnapshot) {
          await saveArticleDraft(ctx.db, {
            contentId: id,
            expectedVersion: draftSnapshot.version,
            metadata: draftSnapshot.metadata,
            document: draftSnapshot.document,
            now: later,
          });
        }
        return draftSnapshot;
      },
      save: real.drafts.save,
    };
    const racingDeps: BackfillDependencies = {
      services: { ...real, drafts: racingDrafts },
      matchesDraft,
      matchesDraftMetadata,
    };
    const outcome = await applyOneItem(
      racingDeps,
      planItem({ sequence: 1, contentId, editorialDate: "2026-09-15" }),
      "editorial-date-backfill:test",
      () => later,
    );
    assert.equal(outcome.status, "stop");
    assert.ok((outcome as { reason: string }).reason.includes("stale version conflict"));
    // No corruption: the concurrent bump landed, but no editorialDate was written.
    const draft = await real.drafts.get(contentId);
    assert.equal(draft?.version, 2);
    assert.equal(draft?.metadata.editorialDate, undefined);
  } finally {
    await ctx.close();
  }
});

test("23. the canonical path is preserved by a normal apply", async () => {
  const ctx = await withEphemeralLocalD1();
  try {
    const contentId = freshId("canonical-path-preserved");
    await publishPristine(ctx.db, contentId);
    const d = await deps(ctx.db);
    const pathBefore = await d.services.urls.get(contentId);
    await applyOneItem(
      d,
      planItem({ sequence: 1, contentId, editorialDate: "2026-09-15" }),
      "editorial-date-backfill:test",
      () => later,
    );
    const pathAfter = await d.services.urls.get(contentId);
    assert.equal(pathAfter, pathBefore);
  } finally {
    await ctx.close();
  }
});

test("24. final postflight verifies every selected revision/projection and reports ok", async () => {
  const ctx = await withEphemeralLocalD1();
  try {
    const contentIdA = freshId("postflight-a");
    const contentIdB = freshId("postflight-b");
    await publishPristine(ctx.db, contentIdA, { title: "Primeiro título do lote" });
    await publishPristine(ctx.db, contentIdB, { title: "Segundo título do lote" });
    const d = await deps(ctx.db);
    const plan: BackfillPlan = {
      schemaVersion: 1,
      items: [
        planItem({ sequence: 1, contentId: contentIdA, editorialDate: "2026-09-15" }),
        planItem({ sequence: 2, contentId: contentIdB, editorialDate: "2026-09-10" }),
      ],
    };
    const applyResult = await runBackfillApply(
      d,
      plan,
      "editorial-date-backfill:test",
      () => later,
    );
    assert.equal(applyResult.stoppedAtSequence, null);
    assert.deepEqual(applyResult.appliedSequences.sort(), [1, 2]);

    const postflight = await runFinalPostflight(d, plan, 10);
    assert.equal(postflight.ok, true);
    assert.ok(postflight.items.every((item) => item.ok));
    assert.equal(postflight.archiveCheck.ok, true);
  } finally {
    await ctx.close();
  }
});

test("25. the public archive orders items by the corrected editorial dates (non-increasing)", async () => {
  const ctx = await withEphemeralLocalD1();
  try {
    const older = freshId("archive-older");
    const newer = freshId("archive-newer");
    await publishPristine(ctx.db, older, { title: "Release mais antigo do lote" });
    await publishPristine(ctx.db, newer, { title: "Release mais recente do lote" });
    const d = await deps(ctx.db);
    const plan: BackfillPlan = {
      schemaVersion: 1,
      items: [
        planItem({ sequence: 1, contentId: older, editorialDate: "2026-07-01" }),
        planItem({ sequence: 2, contentId: newer, editorialDate: "2026-09-15" }),
      ],
    };
    await runBackfillApply(d, plan, "editorial-date-backfill:test", () => later);

    const page = await d.services.publicArticles.listPage("release", 1, 20);
    const newerIndex = page.items.findIndex(
      (item) => item.title === "Release mais recente do lote",
    );
    const olderIndex = page.items.findIndex((item) => item.title === "Release mais antigo do lote");
    assert.ok(newerIndex !== -1 && olderIndex !== -1);
    assert.ok(newerIndex < olderIndex, "the newer editorialDate must sort before the older one");

    const postflight = await runFinalPostflight(d, plan, 20);
    assert.equal(postflight.archiveCheck.ok, true, postflight.archiveCheck.reason ?? "");
  } finally {
    await ctx.close();
  }
});

// =========================== IMPORT-SAFETY ===========================

test("core module never imports src/server/editorial/** as a value — only as a type", () => {
  const source = readFileSync(
    new URL("../tools/release-import/editorial-date-backfill-core.ts", import.meta.url),
    "utf8",
  );
  const importLines = source
    .split("\n")
    .filter((line) => /^\s*import\b/.test(line) && line.includes("src/server/editorial"));
  for (const line of importLines)
    assert.ok(
      /^\s*import type\b/.test(line),
      `editorial-date-backfill-core.ts must only type-import from src/server/editorial/**, found: ${line}`,
    );
});

test("editorial-date-backfill-live-cli.ts's server/editorial value-imports are limited to the exact reviewed set, and it never imports wrangler directly", () => {
  const content = readFileSync(
    new URL("../tools/release-import/editorial-date-backfill-live-cli.ts", import.meta.url),
    "utf8",
  );
  assert.doesNotMatch(content, /from\s+["']wrangler["']/);
  const importLine = /^import[^\n]*from\s+["'][^"']+["'];?$/gm;
  const allowed = [
    "src/server/editorial/runtime/services.ts",
    "src/server/editorial/persistence/lifecycle.ts",
    "src/server/editorial/db/d1-types.ts",
    "src/server/editorial/auth/index.ts",
  ];
  const valueImports = (content.match(importLine) ?? []).filter(
    (line: string) => !/^import\s+type\b/.test(line) && /server\/editorial\//.test(line),
  );
  for (const line of valueImports) {
    assert.ok(
      allowed.some((mod) => line.includes(mod)),
      `Unexpected server/editorial value-import in editorial-date-backfill-live-cli.ts: ${line}`,
    );
  }
});
