// Core has NO raw D1 SQL and constructs NO real services — every D1-backed
// capability arrives already-composed through BackfillDependencies. The only
// imports below from src/server/editorial/** are `import type` (zero runtime
// capability, exactly like tools/release-import/apply-core.ts's identical
// `import type { EditorialServices }` discipline). The two pure lifecycle
// comparators (matchesDraft/matchesDraftMetadata) are injected rather than
// imported as values for the same reason — editorial-date-backfill-live-cli.ts
// is the one composition boundary allowed to import src/server/editorial/**
// as values and construct the real services/comparators.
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
 * desired date/state), plus a `reason` populated only for CONFLICT. */
export type ItemAssessment = {
  sequence: number;
  contentId: string;
  desiredDate: string;
  state: ItemState;
  draftVersion: number | null;
  publishedRevisionId: string | null;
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
  extra: Partial<Pick<ItemAssessment, "draftVersion" | "publishedRevisionId">> = {},
): ItemAssessment {
  return {
    sequence: item.sequence,
    contentId: item.contentId,
    desiredDate: item.editorialDate,
    state: "CONFLICT",
    draftVersion: extra.draftVersion ?? null,
    publishedRevisionId: extra.publishedRevisionId ?? null,
    reason,
  };
}

/**
 * Read-only per-item classifier — the ONE place the pristine/recovery/
 * already-applied/conflict decision is made, reused verbatim by global
 * preflight, the immediately-before-mutation re-check, and final postflight,
 * so none of those three can ever drift apart from each other.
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
    return conflict(item, "No active publication head exists.", { draftVersion: draft.version });

  const revision = await services.revisions.get(published.revisionId);
  if (!revision)
    return conflict(
      item,
      "The published revisionId does not resolve to a real immutable revision.",
      { draftVersion: draft.version, publishedRevisionId: published.revisionId },
    );
  if (revision.article.revision.identity.contentId !== item.contentId)
    return conflict(
      item,
      "The selected revision's own identity.contentId does not match this plan item's contentId.",
      { draftVersion: draft.version, publishedRevisionId: published.revisionId },
    );

  const withIds = { draftVersion: draft.version, publishedRevisionId: published.revisionId };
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
 * Any CONFLICT means the caller must perform ZERO mutation. */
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

export type ApplyOneOutcome =
  | { status: "skip"; sequence: number }
  | { status: "stop"; sequence: number; reason: string }
  | { status: "applied"; sequence: number; draftVersion: number; revisionId: string };

async function verifyAppliedItem(
  deps: BackfillDependencies,
  item: BackfillPlanItem,
  expectedDraftVersion: number,
): Promise<ApplyOneOutcome> {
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
  const events = await services.publication.listEvents(item.contentId);
  const latest = events.at(-1);
  if (!latest || latest.operation !== "publish" || latest.revisionId !== published.revisionId)
    return {
      status: "stop",
      sequence: item.sequence,
      reason:
        "Post-publish: the latest publication event is not the expected real publish of the new revision.",
    };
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
 * apply is caught here, not assumed away.
 */
export async function applyOneItem(
  deps: BackfillDependencies,
  item: BackfillPlanItem,
  actorId: string,
  now: () => string,
): Promise<ApplyOneOutcome> {
  const assessment = await assessItem(deps, item);
  if (assessment.state === "CONFLICT")
    return {
      status: "stop",
      sequence: item.sequence,
      reason: assessment.reason ?? "Unknown conflict.",
    };
  if (assessment.state === "ALREADY_APPLIED") return { status: "skip", sequence: item.sequence };

  const { services } = deps;

  if (assessment.state === "READY_TO_SAVE") {
    const currentDraft = await services.drafts.get(item.contentId);
    if (!currentDraft)
      return {
        status: "stop",
        sequence: item.sequence,
        reason: "Draft disappeared between preflight and apply.",
      };

    const saveResult = await services.drafts.save({
      contentId: item.contentId,
      expectedVersion: currentDraft.version,
      metadata: { ...currentDraft.metadata, editorialDate: item.editorialDate },
      document: currentDraft.document,
      now: now(),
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

    const publishOutcome = await services.lifecycle.publish(
      item.contentId,
      savedDraft.version,
      actorId,
      now(),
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
    return verifyAppliedItem(deps, item, savedDraft.version);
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
  const publishOutcome = await services.lifecycle.publish(
    item.contentId,
    currentDraft.version,
    actorId,
    now(),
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
  return verifyAppliedItem(deps, item, currentDraft.version);
}

export type BackfillApplyResult = {
  appliedSequences: number[];
  skippedSequences: number[];
  stoppedAtSequence: number | null;
  stopReason: string | null;
  globalPreflight: GlobalPreflightResult;
};

/**
 * Sequential, resumable apply. Global preflight runs first for ALL items —
 * a single conflict anywhere means zero writes, full stop, before this
 * function's loop ever begins. Otherwise processes sequences in ascending
 * order, stopping at the first failure; everything applied before that
 * point remains valid, already-committed state (no rollback of earlier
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
    };

  const items = [...plan.items].sort((a, b) => a.sequence - b.sequence);
  const appliedSequences: number[] = [];
  const skippedSequences: number[] = [];

  for (const item of items) {
    const outcome = await applyOneItem(deps, item, actorId, now);
    if (outcome.status === "stop")
      return {
        appliedSequences,
        skippedSequences,
        stoppedAtSequence: item.sequence,
        stopReason: outcome.reason,
        globalPreflight,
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

/**
 * Re-verifies all 23 items after a completed apply — every item must
 * classify as ALREADY_APPLIED (never re-derived by any weaker check), plus
 * the public archive check above. Performs zero mutation.
 */
export async function runFinalPostflight(
  deps: BackfillDependencies,
  plan: BackfillPlan,
  pageSize: number,
  expectedTotal?: number,
): Promise<PostflightResult> {
  const items: PostflightItemResult[] = [];
  for (const item of [...plan.items].sort((a, b) => a.sequence - b.sequence)) {
    const assessment = await assessItem(deps, item);
    items.push({
      sequence: item.sequence,
      ok: assessment.state === "ALREADY_APPLIED",
      reason:
        assessment.state === "ALREADY_APPLIED"
          ? null
          : (assessment.reason ?? `Unexpected state ${assessment.state}.`),
    });
  }
  const archiveCheck = await verifyPublicArchive(deps, plan, pageSize, expectedTotal);
  return { items, archiveCheck, ok: items.every((item) => item.ok) && archiveCheck.ok };
}
