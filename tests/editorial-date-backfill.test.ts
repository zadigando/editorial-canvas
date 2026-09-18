// MM Editorial — Editorial Date Backfill (Slice D3A/D3A.1) tooling tests.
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
import { runWithHeartbeat } from "../tools/release-import/editorial-date-backfill-live-cli.ts";
import {
  assessItem,
  runGlobalPreflight,
  applyOneItem,
  runBackfillApply,
  runFinalPostflight,
  captureReleaseCountBaseline,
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

/** The common-case baseline for applyOneItem's 5th argument: the item's
 * OWN current canonical path — i.e. "no drift since preflight." Gap-3
 * drift-simulation tests deliberately pass something else instead. */
async function currentPath(d: BackfillDependencies, contentId: string): Promise<string> {
  const path = await d.services.urls.get(contentId);
  assert.ok(path, `expected a canonical path for ${contentId}`);
  return path;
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
  const dup = structuredClone(plan) as BackfillPlan;
  dup.items[1]!.contentId = dup.items[0]!.contentId;
  assert.ok(validateBackfillPlanIdentity(dup, batchIdentity)?.includes("duplicate contentId"));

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
    assert.ok(assessment.canonicalPath);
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
    const baseline = await currentPath(d, contentId);
    const outcome = await applyOneItem(
      d,
      planItem({ sequence: 1, contentId, editorialDate: "2026-09-15" }),
      "editorial-date-backfill:test",
      () => later,
      baseline,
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
    const baseline = await currentPath(d, contentId);
    const outcome = await applyOneItem(
      d,
      planItem({ sequence: 1, contentId, editorialDate: "2026-09-15" }),
      "editorial-date-backfill:test",
      () => later,
      baseline,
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
    const baseline = await currentPath(d, contentId);
    await applyOneItem(
      d,
      planItem({ sequence: 1, contentId, editorialDate: "2026-09-15" }),
      "editorial-date-backfill:test",
      () => later,
      baseline,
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
    const baseline = await currentPath(d, contentId);
    await applyOneItem(
      d,
      planItem({ sequence: 1, contentId, editorialDate: "2026-09-15" }),
      "editorial-date-backfill:test",
      () => later,
      baseline,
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
    const baseline = await currentPath(d, contentId);
    await applyOneItem(
      d,
      planItem({ sequence: 1, contentId, editorialDate: "2026-09-15" }),
      "editorial-date-backfill:test",
      () => later,
      baseline,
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

    const baseline = await currentPath(d, contentId);
    await applyOneItem(
      d,
      planItem({ sequence: 1, contentId, editorialDate: "2026-09-15" }),
      "editorial-date-backfill:test",
      () => later,
      baseline,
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
    const baseline = await currentPath(d, contentId);
    const outcome = await applyOneItem(
      d,
      planItem({ sequence: 1, contentId, editorialDate: "2026-09-15" }),
      "editorial-date-backfill:test",
      () => later,
      baseline,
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
    const baseline = await currentPath(d, contentId);
    await applyOneItem(d, item, "editorial-date-backfill:test", () => later, baseline);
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
    assert.equal(
      result.releaseCountBaseline,
      null,
      "no baseline should be captured when preflight itself fails",
    );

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
    const baseline = await currentPath(racingDeps, contentId);
    const outcome = await applyOneItem(
      racingDeps,
      planItem({ sequence: 1, contentId, editorialDate: "2026-09-15" }),
      "editorial-date-backfill:test",
      () => later,
      baseline,
    );
    assert.equal(outcome.status, "stop");
    assert.ok((outcome as { reason: string }).reason.includes("stale version conflict"));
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
      pathBefore!,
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

// =========================== GAP 2 — RELEASE COUNT BASELINE ===========================

test("26. runBackfillApply captures the pre-apply Release-count baseline, and postflight fails on a count drift", async () => {
  const ctx = await withEphemeralLocalD1();
  try {
    const contentIdA = freshId("count-baseline-a");
    const contentIdB = freshId("count-baseline-b");
    await publishPristine(ctx.db, contentIdA, { title: "Release baseline A" });
    await publishPristine(ctx.db, contentIdB, { title: "Release baseline B" });
    const d = await deps(ctx.db);

    const baselineBeforeApply = await captureReleaseCountBaseline(d.services);
    assert.equal(baselineBeforeApply, 2);

    const plan: BackfillPlan = {
      schemaVersion: 1,
      items: [planItem({ sequence: 1, contentId: contentIdA, editorialDate: "2026-09-15" })],
    };
    const result = await runBackfillApply(d, plan, "editorial-date-backfill:test", () => later);
    assert.equal(
      result.releaseCountBaseline,
      2,
      "runBackfillApply must capture the same total itself",
    );

    // A correct run: postflight receiving the true baseline (N=2) passes.
    const goodPostflight = await runFinalPostflight(d, plan, 10, { expectedTotal: 2 });
    assert.equal(goodPostflight.ok, true, goodPostflight.archiveCheck.reason ?? "");

    // An unrelated extra Release appears mid-run (simulating drift) — the
    // SAME plan/postflight call must now fail against the stale baseline.
    await publishPristine(ctx.db, freshId("count-baseline-extra"), {
      title: "Unexpected extra Release",
    });
    const driftedPostflight = await runFinalPostflight(d, plan, 10, { expectedTotal: 2 });
    assert.equal(driftedPostflight.ok, false);
    assert.match(driftedPostflight.archiveCheck.reason ?? "", /total changed/i);
  } finally {
    await ctx.close();
  }
});

// =========================== GAP 3 — CANONICAL PATH BASELINE ===========================

test("27. an unchanged canonical path passes applyOneItem's baseline check", async () => {
  const ctx = await withEphemeralLocalD1();
  try {
    const contentId = freshId("path-unchanged");
    await publishPristine(ctx.db, contentId);
    const d = await deps(ctx.db);
    const baseline = await currentPath(d, contentId);
    const outcome = await applyOneItem(
      d,
      planItem({ sequence: 1, contentId, editorialDate: "2026-09-15" }),
      "editorial-date-backfill:test",
      () => later,
      baseline,
    );
    assert.equal(outcome.status, "applied");
  } finally {
    await ctx.close();
  }
});

test("28. a canonical path that changed since global preflight stops BEFORE any mutation", async () => {
  const ctx = await withEphemeralLocalD1();
  try {
    const contentId = freshId("path-drifted");
    await publishPristine(ctx.db, contentId);
    const d = await deps(ctx.db);
    const realPath = await currentPath(d, contentId);
    const staleBaseline = "/releases/a-path-that-was-reserved-earlier-and-no-longer-matches";

    const draftBefore = await d.services.drafts.get(contentId);
    const outcome = await applyOneItem(
      d,
      planItem({ sequence: 1, contentId, editorialDate: "2026-09-15" }),
      "editorial-date-backfill:test",
      () => later,
      staleBaseline,
    );
    assert.equal(outcome.status, "stop");
    assert.match((outcome as { reason: string }).reason, /[Cc]anonical path changed/);

    // Zero mutation: draft version and publication head are untouched.
    const draftAfter = await d.services.drafts.get(contentId);
    assert.equal(draftAfter?.version, draftBefore?.version);
    assert.equal(draftAfter?.metadata.editorialDate, undefined);
    const published = await getPublishedArticle(ctx.db, contentId);
    assert.equal(published?.editorialDate, null);
    // The real path itself is of course unaffected by the refusal.
    assert.equal(await d.services.urls.get(contentId), realPath);
  } finally {
    await ctx.close();
  }
});

test("29. runBackfillApply threads each item's own global-preflight canonical path as its mutation baseline", async () => {
  const ctx = await withEphemeralLocalD1();
  try {
    const contentId = freshId("path-baseline-threaded");
    await publishPristine(ctx.db, contentId);
    const d = await deps(ctx.db);
    const plan: BackfillPlan = {
      schemaVersion: 1,
      items: [planItem({ sequence: 1, contentId, editorialDate: "2026-09-15" })],
    };
    const result = await runBackfillApply(d, plan, "editorial-date-backfill:test", () => later);
    assert.deepEqual(result.appliedSequences, [1]);
    assert.equal(
      result.globalPreflight.assessments[0]?.canonicalPath,
      await d.services.urls.get(contentId),
    );
  } finally {
    await ctx.close();
  }
});

test("30. final postflight fails when a canonical path no longer matches the pre-apply baseline", async () => {
  const ctx = await withEphemeralLocalD1();
  try {
    const contentId = freshId("path-mismatch-postflight");
    await publishPristine(ctx.db, contentId);
    const d = await deps(ctx.db);
    const item = planItem({ sequence: 1, contentId, editorialDate: "2026-09-15" });
    const plan: BackfillPlan = { schemaVersion: 1, items: [item] };
    const baseline = await currentPath(d, contentId);
    await applyOneItem(d, item, "editorial-date-backfill:test", () => later, baseline);

    const realPath = await d.services.urls.get(contentId);
    const wrongBaselineMap = new Map([[1, "/releases/not-the-real-path"]]);
    const postflight = await runFinalPostflight(d, plan, 10, { canonicalPaths: wrongBaselineMap });
    assert.equal(postflight.ok, false);
    assert.match(postflight.items[0]?.reason ?? "", /[Cc]anonical path drifted/);

    const correctBaselineMap = new Map([[1, realPath]]);
    const correctPostflight = await runFinalPostflight(d, plan, 10, {
      canonicalPaths: correctBaselineMap,
    });
    assert.equal(correctPostflight.ok, true, correctPostflight.archiveCheck.reason ?? "");
  } finally {
    await ctx.close();
  }
});

// =========================== GAP 4 — EVENT PREFIX INTEGRITY ===========================

test("31. every pre-existing publication event remains structurally identical after apply", async () => {
  const ctx = await withEphemeralLocalD1();
  try {
    const contentId = freshId("event-prefix-identical");
    await publishPristine(ctx.db, contentId);
    const d = await deps(ctx.db);
    const eventsBefore = await d.services.publication.listEvents(contentId);
    const baseline = await currentPath(d, contentId);
    await applyOneItem(
      d,
      planItem({ sequence: 1, contentId, editorialDate: "2026-09-15" }),
      "editorial-date-backfill:test",
      () => later,
      baseline,
    );
    const eventsAfter = await d.services.publication.listEvents(contentId);
    assert.deepEqual(eventsAfter.slice(0, eventsBefore.length), eventsBefore);
  } finally {
    await ctx.close();
  }
});

test("32. exactly one new publish event is appended, never more, never fewer", async () => {
  const ctx = await withEphemeralLocalD1();
  try {
    const contentId = freshId("event-prefix-exactly-one");
    await publishPristine(ctx.db, contentId);
    const d = await deps(ctx.db);
    const eventsBefore = await d.services.publication.listEvents(contentId);
    const baseline = await currentPath(d, contentId);
    await applyOneItem(
      d,
      planItem({ sequence: 1, contentId, editorialDate: "2026-09-15" }),
      "editorial-date-backfill:test",
      () => later,
      baseline,
    );
    const eventsAfter = await d.services.publication.listEvents(contentId);
    assert.equal(eventsAfter.length, eventsBefore.length + 1);
    const appended = eventsAfter.at(-1)!;
    assert.equal(appended.operation, "publish");
    assert.equal(
      appended.occurredAt,
      later,
      "the appended event's timestamp must equal the exact operationNow used for this publish",
    );
  } finally {
    await ctx.close();
  }
});

test("33. a modified/replaced prior publication event causes post-publish verification to fail", async () => {
  const ctx = await withEphemeralLocalD1();
  try {
    const contentId = freshId("event-prefix-tampered");
    await publishPristine(ctx.db, contentId);
    const real = createEditorialServices(ctx.db);
    let callCount = 0;
    const tamperedPublication: BackfillServices["publication"] = {
      getPublished: real.publication.getPublished,
      listEvents: async (id: string) => {
        callCount += 1;
        const rows = await real.publication.listEvents(id);
        // The SECOND call inside applyOneItem's READY_TO_SAVE branch is the
        // "eventsBefore" snapshot captured right before publish — tamper
        // with the row it returns so verifyAppliedItem's later re-read
        // structurally disagrees with what was "observed before mutation."
        if (callCount === 1) return rows.map((row) => ({ ...row, actor: "tampered-actor" }));
        return rows;
      },
    };
    const tamperedDeps: BackfillDependencies = {
      services: { ...real, publication: tamperedPublication },
      matchesDraft,
      matchesDraftMetadata,
    };
    const baseline = await currentPath(tamperedDeps, contentId);
    const outcome = await applyOneItem(
      tamperedDeps,
      planItem({ sequence: 1, contentId, editorialDate: "2026-09-15" }),
      "editorial-date-backfill:test",
      () => later,
      baseline,
    );
    assert.equal(outcome.status, "stop");
    assert.match(
      (outcome as { reason: string }).reason,
      /historical events must never be rewritten/,
    );
  } finally {
    await ctx.close();
  }
});

test("34. READY_TO_PUBLISH recovery applies the same event-prefix integrity rule", async () => {
  const ctx = await withEphemeralLocalD1();
  try {
    const contentId = freshId("event-prefix-recovery");
    await publishPristine(ctx.db, contentId);
    await saveArticleDraft(ctx.db, {
      contentId,
      expectedVersion: 1,
      metadata: metadata({ editorialDate: "2026-09-15" }),
      document: document(),
      now,
    });
    const d = await deps(ctx.db);
    const eventsBefore = await d.services.publication.listEvents(contentId);
    const baseline = await currentPath(d, contentId);
    await applyOneItem(
      d,
      planItem({ sequence: 1, contentId, editorialDate: "2026-09-15" }),
      "editorial-date-backfill:test",
      () => later,
      baseline,
    );
    const eventsAfter = await d.services.publication.listEvents(contentId);
    assert.equal(eventsAfter.length, eventsBefore.length + 1);
    assert.deepEqual(eventsAfter.slice(0, eventsBefore.length), eventsBefore);
    assert.equal(eventsAfter.at(-1)?.occurredAt, later);
  } finally {
    await ctx.close();
  }
});

// =========================== IMPORT-SAFETY / LIVE-CLI STRUCTURE ===========================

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

test("editorial-date-backfill-live-cli.ts's server/editorial value-imports are limited to the exact reviewed set, no longer imports wrangler's getPlatformProxy or Miniflare, and never imports migrate.ts or R2 modules", () => {
  const content = readFileSync(
    new URL("../tools/release-import/editorial-date-backfill-live-cli.ts", import.meta.url),
    "utf8",
  );
  // getPlatformProxy is gone from this backfill CLI — replaced by the
  // read-only Wrangler CLI JSON transport (wrangler-d1-readonly.ts). No
  // import from/call into it remains (prose may still reference it by name
  // to explain the change, so this checks the import/call forms only).
  assert.doesNotMatch(content, /await\s+getPlatformProxy/);
  assert.doesNotMatch(content, /import\s*\{[^}]*getPlatformProxy/);
  assert.doesNotMatch(content, /from\s+["']wrangler["']/);
  assert.doesNotMatch(content, /\bnew Miniflare\b/);
  assert.doesNotMatch(content, /from\s+["']miniflare["']/);
  // No R2 anywhere — this tool performs no media writes.
  assert.doesNotMatch(content, /r2-types|R2Bucket|EDITORIAL_MEDIA|r2_buckets/);
  // Never runs migrations (or any raw SQL) against production D1 — the
  // production schema is expected to already be current.
  assert.doesNotMatch(content, /server\/editorial\/db\/migrate\.ts/);
  assert.doesNotMatch(content, /\.prepare\(|\.exec\(|db\.batch\(/);

  const importLine = /^import[^\n]*from\s+["'][^"']+["'];?$/gm;
  const allowed = [
    "src/server/editorial/runtime/services.ts",
    "src/server/editorial/persistence/lifecycle.ts",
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

test("editorial-date-backfill-live-cli.ts refuses any account id other than the approved production account, before ever constructing the read-only D1 adapter", () => {
  const content = readFileSync(
    new URL("../tools/release-import/editorial-date-backfill-live-cli.ts", import.meta.url),
    "utf8",
  );
  const accountCheckIndex = content.indexOf("accountId !== PRODUCTION_ACCOUNT_ID");
  const transportCallIndex = content.indexOf("await createProductionReadOnlyD1");
  assert.ok(accountCheckIndex >= 0, "expected an explicit account-id equality check");
  assert.ok(transportCallIndex >= 0, "expected a createProductionReadOnlyD1 call");
  assert.ok(
    accountCheckIndex < transportCallIndex,
    "account-id validation must happen before the read-only D1 adapter is ever constructed",
  );
});

test("editorial-date-backfill-live-cli.ts's --apply path refuses before the read-only D1 adapter is constructed, and runBackfillApply is not reachable", () => {
  const content = readFileSync(
    new URL("../tools/release-import/editorial-date-backfill-live-cli.ts", import.meta.url),
    "utf8",
  );
  assert.match(content, /runGlobalPreflight/);
  assert.doesNotMatch(
    content,
    /runBackfillApply|runFinalPostflight/,
    "runBackfillApply/runFinalPostflight must not be imported or called from this CLI in this slice",
  );
  const applyRefusalIndex = content.indexOf("if (apply) {");
  assert.ok(applyRefusalIndex >= 0, "expected an `if (apply)` refusal branch");
  const refusalMessageIndex = content.indexOf(
    "Production apply transport is intentionally disabled pending D3C review.",
    applyRefusalIndex,
  );
  assert.ok(refusalMessageIndex >= 0, "expected the exact D3C refusal message");
  const transportCallIndex = content.indexOf("await createProductionReadOnlyD1");
  assert.ok(
    refusalMessageIndex < transportCallIndex,
    "the --apply refusal must happen before the read-only D1 adapter is ever constructed",
  );
});

test("editorial-date-backfill-live-cli.ts's loadBatchIdentity candidate list includes apply-ledger.json first, matching the reviewed release-importer precedence", () => {
  const content = readFileSync(
    new URL("../tools/release-import/editorial-date-backfill-live-cli.ts", import.meta.url),
    "utf8",
  );
  const callStart = content.indexOf("loadBatchIdentity([");
  assert.ok(callStart >= 0, "expected a loadBatchIdentity([...]) call");
  const callEnd = content.indexOf("]);", callStart);
  assert.ok(callEnd >= 0, "expected the loadBatchIdentity call to close with ]);");
  const callSource = content.slice(callStart, callEnd);

  const expectedOrder = [
    ".content-release-import/apply-ledger.json",
    ".content-release-import/final-phase1-report.json",
    ".content-release-import/gold-validation-report.json",
    ".content-release-import/report.json",
  ];
  const foundIndices = expectedOrder.map((candidate) => callSource.indexOf(candidate));
  for (const [index, candidate] of expectedOrder.entries())
    assert.ok(
      foundIndices[index]! >= 0,
      `loadBatchIdentity's candidate list is missing "${candidate}"`,
    );
  for (let i = 1; i < foundIndices.length; i++)
    assert.ok(
      foundIndices[i]! > foundIndices[i - 1]!,
      `loadBatchIdentity's candidate list order is wrong: expected ${expectedOrder.join(" -> ")}`,
    );
});

// D3A.5: dry-run preflight heartbeat — a minimal operator signal, never
// content IDs/titles/SQL/item counts, that stops the instant work settles.
test("runWithHeartbeat fires on the configured interval and stops immediately when the work resolves", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
  const beats: number[] = [];
  let resolveWork: (() => void) | undefined;
  const work = () => new Promise<string>((resolve) => (resolveWork = () => resolve("done")));

  const resultPromise = runWithHeartbeat(work, (elapsedMs) => beats.push(elapsedMs), 15_000);

  t.mock.timers.tick(15_000);
  t.mock.timers.tick(15_000);
  assert.deepEqual(beats, [15_000, 30_000]);

  resolveWork?.();
  const result = await resultPromise;
  assert.equal(result, "done");

  // The heartbeat must be cleared the instant `work` settles — further
  // ticks must not fire any more beats.
  t.mock.timers.tick(60_000);
  assert.deepEqual(beats, [15_000, 30_000]);
});

test("runWithHeartbeat stops the heartbeat immediately when the work throws", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
  const beats: number[] = [];
  const work = () => Promise.reject(new Error("boom"));

  await assert.rejects(
    runWithHeartbeat(work, (elapsedMs) => beats.push(elapsedMs), 15_000),
    /boom/,
  );

  t.mock.timers.tick(60_000);
  assert.deepEqual(beats, []);
});
