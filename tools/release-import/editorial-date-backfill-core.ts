// Core has NO raw D1 SQL and constructs NO real services — every D1-backed
// capability arrives already-composed through BackfillDependencies. The only
// imports below from src/server/editorial/** are `import type` (zero runtime
// capability, exactly like tools/release-import/apply-core.ts's identical
// `import type { EditorialServices }` discipline). The two pure lifecycle
// comparators (matchesDraft/matchesDraftMetadata) are injected rather than
// imported as values for the same reason — editorial-date-backfill-live-cli.ts
// is the one composition boundary allowed to import src/server/editorial/**
// (and Wrangler) as values and construct the real services/comparators/D1
// binding.
import { contentFingerprint, canonicalContentJson } from "../../src/content/fingerprint.ts";
import type { ArticleRevisionContent } from "../../src/content/domain/article-revision.ts";
import type { ArticleDraftRow } from "../../src/server/editorial/validation/draft.ts";
import type { EditorialServices } from "../../src/server/editorial/runtime/services.ts";
import type { BackfillPlan, BackfillPlanItem } from "./editorial-date-backfill-contracts.ts";

/** Exactly what this tool needs from the real EditorialServices — a subset
 * type so a test fake only has to implement these calls, while the real
 * `createEditorialServices(db)` object (structurally) satisfies it as-is.
 * Never widened to give the core arbitrary DB execution capability. */
export type BackfillServices = {
  drafts: Pick<EditorialServices["drafts"], "get" | "save">;
  revisions: Pick<EditorialServices["revisions"], "get">;
  publication: Pick<EditorialServices["publication"], "getPublished" | "listEvents">;
  urls: Pick<EditorialServices["urls"], "get">;
  lifecycle: Pick<EditorialServices["lifecycle"], "publish">;
  publicArticles: Pick<EditorialServices["publicArticles"], "get" | "listPage">;
};

/** Derived rather than imported from persistence/publication.ts — keeps this
 * module's import list free of any src/server/editorial value import while
 * still describing the exact row shape services.publication.listEvents
 * returns. */
type PublicationEventRow = Awaited<
  ReturnType<BackfillServices["publication"]["listEvents"]>
>[number];

/** The existing lifecycle.ts pure comparators — matchesDraft/
 * matchesDraftMetadata never touch D1 (no `db` parameter), so injecting them
 * here keeps core.ts's own import list free of any src/server/editorial/**
 * value import while still reusing the EXISTING matching/equality helpers
 * the task requires, rather than re-implementing them. */
export type BackfillComparators = {
  matchesDraft: (draft: ArticleDraftRow, revision: ArticleRevisionContent) => Promise<boolean>;
  matchesDraftMetadata: (
    kind: ArticleDraftRow["kind"],
    metadata: ArticleDraftRow["metadata"],
    published: ArticleRevisionContent["article"],
  ) => boolean;
};

export type BackfillDependencies = BackfillComparators & { services: BackfillServices };

export type ItemState = "READY_TO_SAVE" | "READY_TO_PUBLISH" | "ALREADY_APPLIED" | "CONFLICT";

/** One assessment row per plan item — the exact fields the required dry-run
 * report needs (sequence/contentId/draft version/published revisionId/
 * desired date/state), plus `canonicalPath` (the Gap 3 baseline source) and
 * a `reason` populated only for CONFLICT. */
export type ItemAssessment = {
  sequence: number;
  contentId: string;
  desiredDate: string;
  state: ItemState;
  draftVersion: number | null;
  publishedRevisionId: string | null;
  canonicalPath: string | null;
  reason: string | null;
};

/** `{...value, editorialDate: undefined}` risks an exactOptionalPropertyTypes
 * complaint and, more importantly, is not what canonicalContentJson needs
 * anyway (it already drops undefined-valued keys) — destructuring the key
 * away is the unambiguous "field absent" shape on both sides of a
 * comparison. */
function omitEditorialDate<T extends { editorialDate?: string | undefined }>(
  value: T,
): Omit<T, "editorialDate"> {
  const { editorialDate: _ignored, ...rest } = value;
  return rest;
}

/**
 * Proves a draft equals the currently-published revision in every respect
 * EXCEPT editorialDate — the one check `matchesDraftMetadata` cannot do
 * as-is, since `editorialDate` is itself one of the fields it compares (see
 * lifecycle.ts). Reuses `matchesDraftMetadata` for every OTHER field's
 * correct schema-projected comparison, and the same document-fingerprint
 * comparison `matchesDraft` uses internally — never a hand-rolled deep-equal.
 */
async function onlyEditorialDateDiffers(
  deps: BackfillComparators,
  draft: ArticleDraftRow,
  revision: ArticleRevisionContent,
): Promise<boolean> {
  const metadataMatches = deps.matchesDraftMetadata(
    draft.kind,
    omitEditorialDate(draft.metadata),
    omitEditorialDate(revision.article),
  );
  const documentMatches =
    (await contentFingerprint(draft.document)) === revision.binding.bodyFingerprint;
  return metadataMatches && documentMatches;
}

function conflict(
  item: BackfillPlanItem,
  reason: string,
  extra: Partial<
    Pick<ItemAssessment, "draftVersion" | "publishedRevisionId" | "canonicalPath">
  > = {},
): ItemAssessment {
  return {
    sequence: item.sequence,
    contentId: item.contentId,
    desiredDate: item.editorialDate,
    state: "CONFLICT",
    draftVersion: extra.draftVersion ?? null,
    publishedRevisionId: extra.publishedRevisionId ?? null,
    canonicalPath: extra.canonicalPath ?? null,
    reason,
  };
}

/**
 * Read-only per-item classifier — the ONE place the pristine/recovery/
 * already-applied/conflict decision is made, reused verbatim by global
 * preflight, the immediately-before-mutation re-check, and final postflight,
 * so none of those three can ever drift apart from each other. Also the one
 * place `canonicalPath` is read, so every caller gets it from the exact same
 * source (see applyOneItem/runFinalPostflight's baseline-drift checks).
 */
export async function assessItem(
  deps: BackfillDependencies,
  item: BackfillPlanItem,
): Promise<ItemAssessment> {
  const { services } = deps;
  const desired = item.editorialDate;

  const draft = await services.drafts.get(item.contentId);
  if (!draft) return conflict(item, "No draft exists at this contentId.");
  if (draft.trashedAt !== null)
    return conflict(item, "Draft is trashed.", { draftVersion: draft.version });
  if (draft.kind !== "release")
    return conflict(item, `Draft kind is "${draft.kind}", expected "release".`, {
      draftVersion: draft.version,
    });

  const canonicalPath = await services.urls.get(item.contentId);
  if (!canonicalPath)
    return conflict(item, "No canonical path is registered for this contentId.", {
      draftVersion: draft.version,
    });

  const published = await services.publication.getPublished(item.contentId);
  if (!published)
    return conflict(item, "No active publication head exists.", {
      draftVersion: draft.version,
      canonicalPath,
    });

  const revision = await services.revisions.get(published.revisionId);
  if (!revision)
    return conflict(
      item,
      "The published revisionId does not resolve to a real immutable revision.",
      { draftVersion: draft.version, publishedRevisionId: published.revisionId, canonicalPath },
    );
  if (revision.article.revision.identity.contentId !== item.contentId)
    return conflict(
      item,
      "The selected revision's own identity.contentId does not match this plan item's contentId.",
      { draftVersion: draft.version, publishedRevisionId: published.revisionId, canonicalPath },
    );

  const withIds = {
    draftVersion: draft.version,
    publishedRevisionId: published.revisionId,
    canonicalPath,
  };
  const headDate = published.editorialDate;
  const revisionDate = revision.article.editorialDate ?? null;
  const draftDate = draft.metadata.editorialDate ?? null;

  // --- ALREADY_APPLIED: every layer already carries the desired date ---
  if (headDate === desired && revisionDate === desired && draftDate === desired) {
    if (await deps.matchesDraft(draft, revision))
      return {
        sequence: item.sequence,
        contentId: item.contentId,
        desiredDate: desired,
        state: "ALREADY_APPLIED",
        reason: null,
        ...withIds,
      };
    return conflict(
      item,
      "Draft, revision and publication head all already carry the desired editorialDate, but the draft does not otherwise match the published revision.",
      withIds,
    );
  }

  // --- READY_TO_PUBLISH: a prior run saved the draft but never published ---
  if (draftDate === desired && headDate === null && revisionDate === null) {
    if (await onlyEditorialDateDiffers(deps, draft, revision))
      return {
        sequence: item.sequence,
        contentId: item.contentId,
        desiredDate: desired,
        state: "READY_TO_PUBLISH",
        reason: null,
        ...withIds,
      };
    return conflict(
      item,
      "Draft already carries the desired editorialDate, but it also differs from the published revision in ways unrelated to editorialDate.",
      withIds,
    );
  }

  // --- READY_TO_SAVE: pristine — nothing has editorialDate yet ---
  if (headDate === null && revisionDate === null && draftDate === null) {
    if (await deps.matchesDraft(draft, revision))
      return {
        sequence: item.sequence,
        contentId: item.contentId,
        desiredDate: desired,
        state: "READY_TO_SAVE",
        reason: null,
        ...withIds,
      };
    return conflict(
      item,
      "Draft has unrelated unpublished changes vs. the currently published revision — refusing to add editorialDate as a side effect.",
      withIds,
    );
  }

  return conflict(
    item,
    `Unexpected combination of dates — head=${headDate ?? "null"}, revision=${revisionDate ?? "null"}, draft=${draftDate ?? "null"}, desired=${desired}.`,
    withIds,
  );
}

export type GlobalPreflightResult = {
  assessments: ItemAssessment[];
  conflicts: ItemAssessment[];
  ok: boolean;
};

/** Every check for all 23 targets, before a single write happens anywhere.
 * Any CONFLICT means the caller must perform ZERO mutation. Each
 * assessment's `canonicalPath` becomes the approved Gap-3 baseline for the
 * rest of this run. */
export async function runGlobalPreflight(
  deps: BackfillDependencies,
  plan: BackfillPlan,
): Promise<GlobalPreflightResult> {
  const items = [...plan.items].sort((a, b) => a.sequence - b.sequence);
  const assessments: ItemAssessment[] = [];
  for (const item of items) assessments.push(await assessItem(deps, item));
  const conflicts = assessments.filter((assessment) => assessment.state === "CONFLICT");
  return { assessments, conflicts, ok: conflicts.length === 0 };
}

/** Read-only — the public Release archive's current total, captured once
 * before any write in a run begins. Uses the same server-side pagination
 * primitive the product route and verifyPublicArchive already use; pageSize
 * is irrelevant to `total`, so a minimal page is enough. */
export async function captureReleaseCountBaseline(services: BackfillServices): Promise<number> {
  const page = await services.publicArticles.listPage("release", 1, 1);
  return page.total;
}

export type ApplyOneOutcome =
  | { status: "skip"; sequence: number }
  | { status: "stop"; sequence: number; reason: string }
  | { status: "applied"; sequence: number; draftVersion: number; revisionId: string };

/** Gap 4: exactly one new event appended, every prior event byte-for-byte
 * unchanged, and the appended event is a real, current-timestamped publish
 * of the expected revision — never a rewritten history, never a fabricated
 * historical occurredAt. */
function verifyEventPrefixIntegrity(
  before: readonly PublicationEventRow[],
  after: readonly PublicationEventRow[],
  expectedRevisionId: string,
  expectedOccurredAt: string,
): string | null {
  if (after.length !== before.length + 1)
    return `Publication event count is ${after.length}, expected exactly ${before.length + 1} (the prior history plus one new publish).`;
  for (let index = 0; index < before.length; index++) {
    if (canonicalContentJson(after[index]) !== canonicalContentJson(before[index]))
      return `Publication event #${index} changed — historical events must never be rewritten.`;
  }
  const appended = after[after.length - 1]!;
  if (appended.operation !== "publish")
    return `The appended publication event has operation "${appended.operation}", expected "publish".`;
  if (appended.revisionId !== expectedRevisionId)
    return "The appended publication event's revisionId does not match the newly selected revision.";
  if (appended.occurredAt !== expectedOccurredAt)
    return `The appended publication event's occurredAt ("${appended.occurredAt}") does not equal the exact operational timestamp used for this publish ("${expectedOccurredAt}").`;
  return null;
}

async function verifyAppliedItem(
  deps: BackfillDependencies,
  item: BackfillPlanItem,
  options: {
    expectedDraftVersion: number;
    baselineCanonicalPath: string;
    operationNow: string;
    eventsBefore: readonly PublicationEventRow[];
  },
): Promise<ApplyOneOutcome> {
  const { expectedDraftVersion, baselineCanonicalPath, operationNow, eventsBefore } = options;
  const { services } = deps;
  const draft = await services.drafts.get(item.contentId);
  const published = await services.publication.getPublished(item.contentId);
  const canonicalPath = await services.urls.get(item.contentId);
  if (!draft || !published || !canonicalPath)
    return {
      status: "stop",
      sequence: item.sequence,
      reason:
        "Post-publish verification failed: draft, publication head or canonical path missing.",
    };
  if (canonicalPath !== baselineCanonicalPath)
    return {
      status: "stop",
      sequence: item.sequence,
      reason: `Post-publish: canonical path changed since global preflight (baseline "${baselineCanonicalPath}", now "${canonicalPath}").`,
    };
  if (draft.version !== expectedDraftVersion)
    return {
      status: "stop",
      sequence: item.sequence,
      reason: `Post-publish: draft version is ${draft.version}, expected ${expectedDraftVersion} (publish must never change the draft version).`,
    };
  const revision = await services.revisions.get(published.revisionId);
  if (!revision)
    return {
      status: "stop",
      sequence: item.sequence,
      reason: "Post-publish verification failed: the newly selected revision is not readable.",
    };
  if (published.editorialDate !== item.editorialDate)
    return {
      status: "stop",
      sequence: item.sequence,
      reason: "Post-publish: publication head editorialDate does not equal the desired date.",
    };
  if ((revision.article.editorialDate ?? null) !== item.editorialDate)
    return {
      status: "stop",
      sequence: item.sequence,
      reason: "Post-publish: new revision Article.editorialDate does not equal the desired date.",
    };
  if ((draft.metadata.editorialDate ?? null) !== item.editorialDate)
    return {
      status: "stop",
      sequence: item.sequence,
      reason: "Post-publish: draft editorialDate does not equal the desired date.",
    };
  if (!(await deps.matchesDraft(draft, revision)))
    return {
      status: "stop",
      sequence: item.sequence,
      reason: "Post-publish: draft no longer matches the newly selected published revision.",
    };
  const eventsAfter = await services.publication.listEvents(item.contentId);
  const eventsIssue = verifyEventPrefixIntegrity(
    eventsBefore,
    eventsAfter,
    published.revisionId,
    operationNow,
  );
  if (eventsIssue) return { status: "stop", sequence: item.sequence, reason: eventsIssue };
  return {
    status: "applied",
    sequence: item.sequence,
    draftVersion: draft.version,
    revisionId: published.revisionId,
  };
}

/**
 * Mutates AT MOST one item. Re-reads and re-classifies immediately before
 * writing anything — never trusts an earlier global-preflight snapshot for
 * the actual mutation decision, so a change landing between preflight and
 * apply is caught here, not assumed away. `baselineCanonicalPath` is the
 * Gap-3 approved snapshot (normally the same item's canonicalPath from the
 * run's own global preflight) — a live drift stops before any mutation.
 */
export async function applyOneItem(
  deps: BackfillDependencies,
  item: BackfillPlanItem,
  actorId: string,
  now: () => string,
  baselineCanonicalPath: string,
): Promise<ApplyOneOutcome> {
  const assessment = await assessItem(deps, item);
  if (assessment.state === "CONFLICT")
    return {
      status: "stop",
      sequence: item.sequence,
      reason: assessment.reason ?? "Unknown conflict.",
    };
  if (assessment.state === "ALREADY_APPLIED") return { status: "skip", sequence: item.sequence };

  // Gap 3: the canonical path must still equal the approved global-preflight
  // baseline before this item is mutated at all.
  if (assessment.canonicalPath !== baselineCanonicalPath)
    return {
      status: "stop",
      sequence: item.sequence,
      reason: `Canonical path changed since global preflight (baseline "${baselineCanonicalPath}", now "${assessment.canonicalPath ?? "missing"}") — refusing to mutate.`,
    };

  const { services } = deps;

  if (assessment.state === "READY_TO_SAVE") {
    const currentDraft = await services.drafts.get(item.contentId);
    if (!currentDraft)
      return {
        status: "stop",
        sequence: item.sequence,
        reason: "Draft disappeared between preflight and apply.",
      };

    const saveNow = now();
    const saveResult = await services.drafts.save({
      contentId: item.contentId,
      expectedVersion: currentDraft.version,
      metadata: { ...currentDraft.metadata, editorialDate: item.editorialDate },
      document: currentDraft.document,
      now: saveNow,
    });
    if (!saveResult.ok)
      return {
        status: "stop",
        sequence: item.sequence,
        reason:
          saveResult.reason === "stale-version"
            ? `Draft save hit a stale version conflict (current version is now ${saveResult.currentVersion}) — another change landed concurrently.`
            : "Draft save failed: draft not found.",
      };

    const savedDraft = await services.drafts.get(item.contentId);
    if (!savedDraft)
      return {
        status: "stop",
        sequence: item.sequence,
        reason: "Draft could not be read back after save.",
      };
    if (savedDraft.version !== currentDraft.version + 1)
      return {
        status: "stop",
        sequence: item.sequence,
        reason: "Draft version did not increment exactly as expected after save.",
      };
    if (savedDraft.metadata.editorialDate !== item.editorialDate)
      return {
        status: "stop",
        sequence: item.sequence,
        reason: "Draft editorialDate does not equal the desired date immediately after save.",
      };
    if (
      canonicalContentJson(omitEditorialDate(savedDraft.metadata)) !==
      canonicalContentJson(omitEditorialDate(currentDraft.metadata))
    )
      return {
        status: "stop",
        sequence: item.sequence,
        reason:
          "A metadata field other than editorialDate changed after save — refusing to proceed.",
      };
    if (
      (await contentFingerprint(savedDraft.document)) !==
      (await contentFingerprint(currentDraft.document))
    )
      return {
        status: "stop",
        sequence: item.sequence,
        reason: "The document changed after save — refusing to proceed.",
      };

    // Gap 4: one operational timestamp, captured once, reused for both the
    // publish call and its later verification — never two separate now()
    // calls compared against each other.
    const eventsBefore = await services.publication.listEvents(item.contentId);
    const operationNow = now();
    const publishOutcome = await services.lifecycle.publish(
      item.contentId,
      savedDraft.version,
      actorId,
      operationNow,
    );
    if (!publishOutcome.ok)
      return {
        status: "stop",
        sequence: item.sequence,
        reason: `Publish failed (${publishOutcome.reason}): ${publishOutcome.message}`,
      };
    if (!publishOutcome.changed)
      return {
        status: "stop",
        sequence: item.sequence,
        reason: "Publish reported no change — expected a new revision to be created.",
      };
    return verifyAppliedItem(deps, item, {
      expectedDraftVersion: savedDraft.version,
      baselineCanonicalPath,
      operationNow,
      eventsBefore,
    });
  }

  // READY_TO_PUBLISH — the draft already carries the desired date from a
  // prior interrupted run; skip save and republish it directly.
  const currentDraft = await services.drafts.get(item.contentId);
  if (!currentDraft)
    return {
      status: "stop",
      sequence: item.sequence,
      reason: "Draft disappeared between preflight and apply.",
    };
  const eventsBefore = await services.publication.listEvents(item.contentId);
  const operationNow = now();
  const publishOutcome = await services.lifecycle.publish(
    item.contentId,
    currentDraft.version,
    actorId,
    operationNow,
  );
  if (!publishOutcome.ok)
    return {
      status: "stop",
      sequence: item.sequence,
      reason: `Publish failed (${publishOutcome.reason}): ${publishOutcome.message}`,
    };
  if (!publishOutcome.changed)
    return {
      status: "stop",
      sequence: item.sequence,
      reason: "Publish reported no change — expected a new revision to be created.",
    };
  return verifyAppliedItem(deps, item, {
    expectedDraftVersion: currentDraft.version,
    baselineCanonicalPath,
    operationNow,
    eventsBefore,
  });
}

export type BackfillApplyResult = {
  appliedSequences: number[];
  skippedSequences: number[];
  stoppedAtSequence: number | null;
  stopReason: string | null;
  globalPreflight: GlobalPreflightResult;
  /** Gap 2's pre-apply Release-count baseline — captured right after global
   * preflight passes, before any item is mutated. `null` only when preflight
   * itself failed (zero writes ever happened, so no baseline was needed). */
  releaseCountBaseline: number | null;
};

/**
 * Sequential, resumable apply. Global preflight runs first for ALL items —
 * a single conflict anywhere means zero writes, full stop, before this
 * function's loop ever begins. Otherwise captures the Gap-2 release-count
 * baseline and each item's Gap-3 canonical-path baseline (straight from that
 * same global preflight — never re-derived), then processes sequences in
 * ascending order, stopping at the first failure; everything applied before
 * that point remains valid, already-committed state (no rollback of earlier
 * items — see the task's explicit "never rewrite history" rule).
 */
export async function runBackfillApply(
  deps: BackfillDependencies,
  plan: BackfillPlan,
  actorId: string,
  now: () => string,
): Promise<BackfillApplyResult> {
  const globalPreflight = await runGlobalPreflight(deps, plan);
  if (!globalPreflight.ok)
    return {
      appliedSequences: [],
      skippedSequences: [],
      stoppedAtSequence: null,
      stopReason: `Global preflight found ${globalPreflight.conflicts.length} conflict(s) — zero writes performed: ${globalPreflight.conflicts
        .map((c) => `#${c.sequence} (${c.reason})`)
        .join("; ")}`,
      globalPreflight,
      releaseCountBaseline: null,
    };

  const releaseCountBaseline = await captureReleaseCountBaseline(deps.services);
  const canonicalPathBySequence = new Map(
    globalPreflight.assessments.map((assessment) => [
      assessment.sequence,
      assessment.canonicalPath,
    ]),
  );

  const items = [...plan.items].sort((a, b) => a.sequence - b.sequence);
  const appliedSequences: number[] = [];
  const skippedSequences: number[] = [];

  for (const item of items) {
    const baselineCanonicalPath = canonicalPathBySequence.get(item.sequence);
    if (!baselineCanonicalPath)
      return {
        appliedSequences,
        skippedSequences,
        stoppedAtSequence: item.sequence,
        stopReason: `No canonical-path baseline was captured for sequence ${item.sequence} during global preflight.`,
        globalPreflight,
        releaseCountBaseline,
      };
    const outcome = await applyOneItem(deps, item, actorId, now, baselineCanonicalPath);
    if (outcome.status === "stop")
      return {
        appliedSequences,
        skippedSequences,
        stoppedAtSequence: item.sequence,
        stopReason: outcome.reason,
        globalPreflight,
        releaseCountBaseline,
      };
    if (outcome.status === "skip") {
      skippedSequences.push(item.sequence);
      continue;
    }
    appliedSequences.push(item.sequence);
  }

  return {
    appliedSequences,
    skippedSequences,
    stoppedAtSequence: null,
    stopReason: null,
    globalPreflight,
    releaseCountBaseline,
  };
}

export type PostflightItemResult = { sequence: number; ok: boolean; reason: string | null };
export type ArchivePostflightResult = { ok: boolean; reason: string | null };
export type PostflightResult = {
  items: PostflightItemResult[];
  archiveCheck: ArchivePostflightResult;
  ok: boolean;
};

/**
 * Read-only public-archive verification: every batch Release exposes its
 * plan-approved editorialDate, the whole archive's effective-date ordering
 * is non-increasing (same-day ties may appear in any order — never assumed),
 * and the declared total stays consistent while walking every page via the
 * SAME server-side pagination the real product route uses
 * (services.publicArticles.listPage — see src/server/editorial/public.ts).
 * Matches batch items back to archive rows by canonical path (the archive
 * projection never exposes a raw contentId).
 */
async function verifyPublicArchive(
  deps: BackfillDependencies,
  plan: BackfillPlan,
  pageSize: number,
  expectedTotal?: number,
): Promise<ArchivePostflightResult> {
  const { services } = deps;
  const desiredByPath = new Map<string, string>();
  for (const item of plan.items) {
    const path = await services.urls.get(item.contentId);
    if (!path)
      return {
        ok: false,
        reason: `Sequence ${item.sequence}: no canonical path found during archive verification.`,
      };
    desiredByPath.set(path, item.editorialDate);
  }

  let page = 1;
  let previousEffectiveDate: string | null = null;
  let declaredTotal: number | null = null;
  const foundPaths = new Set<string>();

  for (;;) {
    const pageResult = await services.publicArticles.listPage("release", page, pageSize);
    if (declaredTotal === null) declaredTotal = pageResult.total;
    else if (pageResult.total !== declaredTotal)
      return {
        ok: false,
        reason: `Total Release count changed mid-walk (page 1: ${declaredTotal}, page ${page}: ${pageResult.total}).`,
      };

    for (const publicItem of pageResult.items) {
      const effective = publicItem.editorialDate ?? publicItem.publishedAt.slice(0, 10);
      if (previousEffectiveDate !== null && effective > previousEffectiveDate)
        return {
          ok: false,
          reason: `Archive ordering is not non-increasing by effective date at "${publicItem.path}" (${effective} came after ${previousEffectiveDate}).`,
        };
      previousEffectiveDate = effective;

      const desired = desiredByPath.get(publicItem.path);
      if (desired !== undefined) {
        foundPaths.add(publicItem.path);
        if (publicItem.editorialDate !== desired)
          return {
            ok: false,
            reason: `Public archive item at "${publicItem.path}" exposes editorialDate "${publicItem.editorialDate}", expected "${desired}".`,
          };
      }
    }

    if (page >= pageResult.totalPages || pageResult.items.length === 0) break;
    page += 1;
  }

  if (foundPaths.size !== desiredByPath.size) {
    const missing = [...desiredByPath.keys()].filter((path) => !foundPaths.has(path));
    return {
      ok: false,
      reason: `${missing.length} batch Release(s) were not found in the public archive: ${missing.join(", ")}.`,
    };
  }
  if (expectedTotal !== undefined && declaredTotal !== expectedTotal)
    return {
      ok: false,
      reason: `Public Release archive total changed: expected ${expectedTotal}, found ${declaredTotal}.`,
    };

  return { ok: true, reason: null };
}

export type PostflightBaseline = {
  /** Gap 2 — the Release-archive total captured before this run's apply
   * began (BackfillApplyResult.releaseCountBaseline). */
  expectedTotal?: number | undefined;
  /** Gap 3 — each sequence's canonical path as captured by this run's own
   * global preflight (never re-derived at postflight time). */
  canonicalPaths?: ReadonlyMap<number, string | null> | undefined;
};

/**
 * Re-verifies all 23 items after a completed apply — every item must
 * classify as ALREADY_APPLIED (never re-derived by any weaker check) AND,
 * when a baseline is supplied, still carry the exact pre-apply canonical
 * path and Release-archive total. Performs zero mutation.
 */
export async function runFinalPostflight(
  deps: BackfillDependencies,
  plan: BackfillPlan,
  pageSize: number,
  baseline?: PostflightBaseline,
): Promise<PostflightResult> {
  const items: PostflightItemResult[] = [];
  for (const item of [...plan.items].sort((a, b) => a.sequence - b.sequence)) {
    const assessment = await assessItem(deps, item);
    const expectedPath = baseline?.canonicalPaths?.get(item.sequence);
    const pathOk = expectedPath === undefined || assessment.canonicalPath === expectedPath;
    const ok = assessment.state === "ALREADY_APPLIED" && pathOk;
    items.push({
      sequence: item.sequence,
      ok,
      reason: ok
        ? null
        : !pathOk
          ? `Canonical path drifted from the pre-apply baseline (expected "${expectedPath}", found "${assessment.canonicalPath ?? "missing"}").`
          : (assessment.reason ?? `Unexpected state ${assessment.state}.`),
    });
  }
  const archiveCheck = await verifyPublicArchive(deps, plan, pageSize, baseline?.expectedTotal);
  return { items, archiveCheck, ok: items.every((item) => item.ok) && archiveCheck.ok };
}
