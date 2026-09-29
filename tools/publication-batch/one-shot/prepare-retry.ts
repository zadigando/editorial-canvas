/**
 * Local-operator-only transient-error recovery for `/prepare-media-review`.
 *
 * This is CLIENT-SIDE resilience — it never changes what the Worker does or
 * how it decides anything. It only decides, when a 502/503/504/network
 * error interrupts a request whose write may or may not have actually
 * landed (a common Cloudflare Workers behavior: the request can succeed
 * server-side while the response never makes it back), whether the SAME
 * contentId can be proven — via the Worker's own read-only routes — to
 * already be fully prepared, so the batch can safely move on instead of
 * either double-writing or wrongly aborting.
 *
 * A 400/401/403/404/409 (or any other non-2xx) is a SEMANTIC answer from
 * the Worker's real guards — never retried, never treated as recoverable.
 * Only 502/503/504 and a thrown/rejected fetch (network failure) are
 * treated as transport-transient.
 */

export type TransportResult = { status: number; json: unknown };

/** Matches client-cli.ts's `call()` shape: resolves with {status, json} for
 * any HTTP response, or throws/rejects for a network-level failure. */
export type CallFn = (path: string, body: unknown) => Promise<TransportResult>;

export const TRANSIENT_STATUSES: ReadonlySet<number> = new Set([502, 503, 504]);

export type PrepareRecoveryOutcome =
  | { outcome: "success"; contentId: string; recoveredAfterTransientError: boolean; attempts: number; result: unknown }
  | { outcome: "semantic-failure"; contentId: string; status: number; json: unknown }
  | { outcome: "aborted-after-retries"; contentId: string; attempts: number; lastError: unknown };

type NormalizationInspectionLike = { ok: boolean; media?: { status: string; matchesUsage: boolean }[] };
type ReadinessInspectionLike = {
  ok: boolean;
  state?: string;
  media?: { source: string; delivery: string; rights: string; accessibility: string }[];
};

/** True only if BOTH read-only checks prove this contentId is fully,
 * currently prepared: every media target already at its native key with a
 * matching asset, and the real assessArticleProduction pipeline reports
 * READY with every media gate ready. A no-media candidate (empty `media`
 * arrays on both) also counts as complete. */
function isFullyPrepared(normalization: TransportResult, readiness: TransportResult): boolean {
  if (normalization.status !== 200 || readiness.status !== 200) return false;
  const n = normalization.json as NormalizationInspectionLike;
  const r = readiness.json as ReadinessInspectionLike;
  if (!n.ok || !r.ok || r.state !== "READY") return false;
  const normalizationComplete = (n.media ?? []).every((m) => m.status === "already-native" && m.matchesUsage);
  const readinessComplete = (r.media ?? []).every(
    (m) => m.source === "ready" && m.delivery === "ready" && m.rights === "ready" && m.accessibility === "ready",
  );
  return normalizationComplete && readinessComplete;
}

/** Runs the read-only recovery check: inspect-media-normalization THEN
 * inspect-media-review, both for the same contentId. Never writes. Returns
 * the readiness inspection body (a useful, real result) on success, or
 * `null` if the state does not yet prove completion — in which case the
 * caller should retry the write. */
async function checkAlreadyComplete(call: CallFn, contentId: string): Promise<unknown | null> {
  let normalization: TransportResult;
  let readiness: TransportResult;
  try {
    normalization = await call("inspect-media-normalization", { contentId });
    readiness = await call("inspect-media-review", { contentId });
  } catch {
    return null;
  }
  return isFullyPrepared(normalization, readiness) ? readiness.json : null;
}

/**
 * Calls `/prepare-media-review` for one contentId, recovering safely from
 * transport-transient failures (502/503/504/network error) by proving
 * completion through read-only routes before ever retrying the write —
 * and by retrying the SAME manifest-locked, idempotent endpoint when
 * completion cannot be proven. A semantic response (anything else non-200)
 * is returned immediately, never retried.
 */
export async function runPrepareWithRecovery(
  call: CallFn,
  contentId: string,
  options?: { sleep?: (ms: number) => Promise<void>; maxAttempts?: number },
): Promise<PrepareRecoveryOutcome> {
  const sleep = options?.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const maxAttempts = options?.maxAttempts ?? 3;
  const backoffMs = [2000, 4000, 8000];

  let lastError: unknown = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    let response: TransportResult | null = null;
    let networkError: unknown = null;
    try {
      response = await call("prepare-media-review", { contentId });
    } catch (error) {
      networkError = error;
    }

    if (!networkError && response) {
      if (response.status === 200)
        return { outcome: "success", contentId, recoveredAfterTransientError: false, attempts: attempt, result: response.json };
      if (!TRANSIENT_STATUSES.has(response.status))
        // 400/401/403/404/409/etc. — a real semantic answer. Never retried.
        return { outcome: "semantic-failure", contentId, status: response.status, json: response.json };
    }

    lastError = networkError ?? response;

    // Fixed 2s pause, then prove (or fail to prove) completion read-only.
    await sleep(2000);
    const recovered = await checkAlreadyComplete(call, contentId);
    if (recovered !== null)
      return { outcome: "success", contentId, recoveredAfterTransientError: true, attempts: attempt, result: recovered };

    if (attempt < maxAttempts) await sleep(backoffMs[attempt - 1]!);
  }
  return { outcome: "aborted-after-retries", contentId, attempts: maxAttempts, lastError };
}

export type PrepareUntilReadyOutcome =
  | { outcome: "success"; contentId: string; checkpoints: number; result: unknown }
  | { outcome: "semantic-failure"; contentId: string; status: number; json: unknown }
  | { outcome: "aborted-after-retries"; contentId: string; attempts: number; lastError: unknown }
  | { outcome: "aborted-checkpoint-limit"; contentId: string; checkpoints: number; limit: number };

/**
 * Drives `/prepare-media-review` to completion for ONE contentId across the
 * bounded/checkpointed protocol (see media-normalize.ts): a single call may
 * only copy one legacy media asset to R2 and report
 * `state: "MEDIA_PREPARATION_IN_PROGRESS"` — never an error, never
 * retried as one. This calls again automatically until `state: "READY"`.
 *
 * Each individual call already goes through `runPrepareWithRecovery` for
 * transport-transient (502/503/504/network) resilience; a semantic failure
 * (400/401/403/404/409/...) or exhausted transient retries abort the whole
 * item immediately, exactly as before.
 *
 * The checkpoint limit defaults to this item's own distinct legacy-media
 * count (from a cheap `inspect-media-normalization` read) plus a small
 * fixed margin — a real per-item bound, not a fixed guess, so a Release
 * with many images doesn't get an artificially tight limit and a Release
 * with one or zero doesn't loop indefinitely on a stuck server.
 */
export async function runPrepareUntilReady(
  call: CallFn,
  contentId: string,
  options?: { sleep?: (ms: number) => Promise<void>; maxAttempts?: number; checkpointLimit?: number },
): Promise<PrepareUntilReadyOutcome> {
  let limit = options?.checkpointLimit;
  if (limit === undefined) {
    let legacyTargetCount = 0;
    try {
      const inspect = await call("inspect-media-normalization", { contentId });
      if (inspect.status === 200) {
        const media = (inspect.json as { media?: { status: string }[] } | null)?.media ?? [];
        legacyTargetCount = media.filter((m) => m.status === "legacy-needs-copy").length;
      }
    } catch {
      // Fall through to the small default margin below — a defensive bound
      // is still better than none, even without knowing the real count.
    }
    // legacyTargetCount is a per-TARGET count (an upper bound on the
    // per-mediaId copy count, since deduping only ever reduces it) — using
    // it directly keeps the limit safely generous. +1 for the final
    // confirmation-only request, +2 margin for a harmless extra checkpoint.
    limit = legacyTargetCount + 3;
  }

  let checkpoints = 0;
  while (true) {
    checkpoints++;
    if (checkpoints > limit)
      return { outcome: "aborted-checkpoint-limit", contentId, checkpoints: checkpoints - 1, limit };

    const outcome = await runPrepareWithRecovery(call, contentId, options);
    if (outcome.outcome !== "success") return outcome;

    const state = (outcome.result as { state?: string } | null)?.state;
    if (state === "READY") return { outcome: "success", contentId, checkpoints, result: outcome.result };
    // state === "MEDIA_PREPARATION_IN_PROGRESS" is legitimate progress, not
    // an error or a transient failure — loop for the next checkpoint.
  }
}
