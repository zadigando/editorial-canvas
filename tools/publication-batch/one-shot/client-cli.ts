/**
 * Local operator CLI for the disposable mm-editorial-publish-once Worker.
 * Never touches D1/R2 directly — every write and every read goes through
 * the deployed Worker's manifest-locked routes.
 *
 * Usage:
 *   PUBLISH_TOKEN=... PUBLISH_WORKER_URL=https://mm-editorial-publish-once.<sub>.workers.dev \
 *     node --experimental-strip-types client-cli.ts <command> [args]
 *
 * Commands:
 *   summary
 *   dry-run --start N --count M
 *   publish --start N --count M   (dry-run's each item again, then publishes, then verifies)
 *   verify --start N --count M
 *   inspect-media-review --ids id1,id2,...   (read-only)
 *   confirm-media-review --ids id1,id2,...   (write; ABORTS on the first non-200)
 *   inspect-media-normalization --ids id1,id2,...   (read-only)
 *   prepare-media-review --ids id1,id2,...          (write; recovers safely
 *     from transient 502/503/504/network errors via the SAME idempotent
 *     endpoint — see prepare-retry.ts; ABORTS on the first semantic
 *     non-200 (400/401/403/404/409/...) or after 3 exhausted transient
 *     retries)
 *   prepare-media-review --start N --count M        (same, sliced from the manifest)
 */
import manifestJson from "./manifest.json" with { type: "json" };
import { runPrepareUntilReady } from "./prepare-retry.ts";

type Candidate = { contentKind: string; contentId: string; canonicalPath: string };
const RELEASES: Candidate[] = (manifestJson as { candidates: Candidate[] }).candidates.filter(
  (c) => c.contentKind === "article",
);

const WORKER_URL = process.env["PUBLISH_WORKER_URL"];
const TOKEN = process.env["PUBLISH_TOKEN"];
if (!WORKER_URL || !TOKEN) {
  console.error("PUBLISH_WORKER_URL and PUBLISH_TOKEN must be set in the environment.");
  process.exit(1);
}

/** status: 0 means the request never reached/returned from the Worker at all
 * (network error/timeout) — distinct from any real HTTP status the Worker
 * itself returned, including a non-JSON 5xx. Callers that need to treat "no
 * response" as ambiguous (never as a clean failure or clean success) check
 * for status === 0 explicitly. */
export async function call(path: string, body: unknown): Promise<{ status: number; json: unknown }> {
  try {
    const response = await fetch(`${WORKER_URL}${path}`, {
      method: "POST",
      headers: { authorization: `Bearer ${TOKEN}`, "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    return { status: response.status, json: await response.json().catch(() => null) };
  } catch (error) {
    return { status: 0, json: { networkError: error instanceof Error ? error.message : String(error) } };
  }
}

function parseArgs(argv: string[]) {
  const start = Number(argv[argv.indexOf("--start") + 1] ?? 0);
  const count = Number(argv[argv.indexOf("--count") + 1] ?? RELEASES.length);
  return { start, count };
}

function resolveIds(argv: string[]): string[] {
  const idsIndex = argv.indexOf("--ids");
  if (idsIndex !== -1) {
    const raw = argv[idsIndex + 1] ?? "";
    const ids = raw.split(",").map((id) => id.trim()).filter(Boolean);
    const known = new Set(RELEASES.map((c) => c.contentId));
    const unknown = ids.filter((id) => !known.has(id));
    if (unknown.length) {
      console.error(`Refusing: not eligible Release candidates in this manifest: ${unknown.join(", ")}`);
      process.exit(1);
    }
    return ids;
  }
  const { start, count } = parseArgs(argv);
  return RELEASES.slice(start, start + count).map((c) => c.contentId);
}

/** Runs `route` over `ids` one at a time, printing each result as it
 * arrives and ABORTING immediately (non-zero exit) on the first non-200 —
 * never continues past an unexpected response. */
async function runAbortOnFirstError(route: string, ids: string[]) {
  for (const contentId of ids) {
    const result = await call(`/${route}`, { contentId });
    console.log(JSON.stringify({ contentId, status: result.status, ...(result.json as object) }, null, 2));
    if (result.status !== 200) {
      console.error(`ABORTING at ${contentId}: ${route} returned ${result.status}.`);
      process.exit(1);
    }
  }
}

/** prepare-media-review only: drives each contentId through the bounded/
 * checkpointed protocol automatically (repeating on `state:
 * "MEDIA_PREPARATION_IN_PROGRESS"` until `state: "READY"`, capped by a
 * per-item defensive checkpoint limit), recovers from transient
 * 502/503/504/network errors at each individual call (see prepare-retry.ts),
 * and still aborts immediately on the first semantic non-200 or on
 * exhausted transient/checkpoint budgets. */
async function runPrepareMediaReviewBatch(ids: string[]) {
  const callWithoutLeadingSlash = (path: string, body: unknown) => call(`/${path}`, body);
  for (const contentId of ids) {
    const outcome = await runPrepareUntilReady(callWithoutLeadingSlash, contentId);
    console.log(JSON.stringify(outcome, null, 2));
    if (outcome.outcome !== "success") {
      console.error(`ABORTING at ${contentId}: ${outcome.outcome}.`);
      process.exit(1);
    }
  }
}

async function runBatch(
  route: "dry-run" | "verify",
  start: number,
  count: number,
): Promise<{ ok: string[]; fail: { contentId: string; reason: unknown }[] }> {
  const slice = RELEASES.slice(start, start + count);
  const ok: string[] = [];
  const fail: { contentId: string; reason: unknown }[] = [];
  for (const candidate of slice) {
    const result = await call(`/${route}`, { contentId: candidate.contentId });
    if (result.status === 200) ok.push(candidate.contentId);
    else fail.push({ contentId: candidate.contentId, reason: result.json });
  }
  return { ok, fail };
}

export type PublishCandidateOutcome =
  | { outcome: "alreadyDone"; contentId: string; recovered: boolean }
  | { outcome: "published"; contentId: string; recoveredVerify: boolean }
  | { outcome: "failed"; contentId: string; reason: unknown };

/** Resolves EXACTLY ONE candidate to a terminal outcome using at most one
 * write request (/publish, called at most once). Every other request this
 * makes (/verify, /dry-run) is read-only. On any ambiguous outcome (a
 * network error, a non-2xx/non-JSON response, or a write whose own
 * postVerify didn't confirm cleanly) this NEVER retries the write itself —
 * it only ever asks the read-only /verify route whether the manifest-locked
 * candidate's publication head actually exists and matches, and reports
 * exactly what that proves. See worker.ts's handleVerify: it checks the
 * draft isn't trashed, a head exists, the head's revision exists, and the
 * live canonical path still matches the manifest candidate — the same
 * fields this function's callers rely on as "exact recovery proof". */
export async function publishOneCandidateWithRecovery(contentId: string): Promise<PublishCandidateOutcome> {
  // Read-only pre-check: if a correct head already exists (e.g. a prior run
  // completed this candidate, or it was one of the already-published
  // Releases outside this phase's remaining scope), recognize it WITHOUT
  // ever attempting a write.
  const preVerify = await call("/verify", { contentId });
  if (preVerify.status === 200) return { outcome: "alreadyDone", contentId, recovered: false };

  const dryRun = await call("/dry-run", { contentId });
  if (dryRun.status !== 200)
    return { outcome: "failed", contentId, reason: dryRun.json ?? { httpStatus: dryRun.status } };

  // The one and only write for this candidate. Never retried below.
  const publish = await call("/publish", { contentId });
  if (publish.status === 0 || (publish.status !== 200 && publish.json === null)) {
    // Ambiguous: we genuinely don't know whether this write landed (network
    // drop, or a non-JSON 5xx/rate-limit page). Read-only recovery is the
    // ONLY way to resolve this — never re-POST /publish.
    const recovery = await call("/verify", { contentId });
    if (recovery.status === 200) return { outcome: "alreadyDone", contentId, recovered: true };
    return {
      outcome: "failed",
      contentId,
      reason: {
        ambiguousPublish: true,
        publishHttpStatus: publish.status,
        publishBody: publish.json,
        recoveryVerifyHttpStatus: recovery.status,
        recoveryVerifyBody: recovery.json,
        note: "publish response was ambiguous (network error or non-JSON status) and read-only recovery found no matching publication head — aborting rather than retrying the write.",
      },
    };
  }
  if (publish.status !== 200)
    return { outcome: "failed", contentId, reason: publish.json };

  const status = (publish.json as { status?: string } | null)?.status;
  if (status === "already-matched-published-head")
    return { outcome: "alreadyDone", contentId, recovered: false };

  // Post-write verification, candidate-scoped and read-only. A failure here
  // does NOT mean the write failed — publish already returned 200 — so this
  // is recovery-proof, not a retry of the write.
  const verify = await call("/verify", { contentId });
  if (verify.status === 200) return { outcome: "published", contentId, recoveredVerify: false };
  const retryVerify = await call("/verify", { contentId });
  if (retryVerify.status === 200) return { outcome: "published", contentId, recoveredVerify: true };
  return {
    outcome: "failed",
    contentId,
    reason: {
      postVerify: verify.json,
      note: "publish reported success (status 200) but read-only verification could not confirm the resulting publication head — this candidate's true state must be checked manually before rerunning.",
    },
  };
}

/** Orchestrates N independent, candidate-scoped requests sequentially — one
 * write (at most) per candidate, never a server-side loop over many writes
 * in a single Worker request. Stops immediately on the first candidate that
 * cannot be definitively resolved (published, recognized-already-done, or
 * cleanly failed-closed by a guard) rather than continuing into an unknown
 * state; every remaining candidate is then reported as notAttempted, never
 * as a failure with a fabricated reason. No contentId is ever present in
 * more than one of the four result buckets. */
export async function runPublishBatch(start: number, count: number) {
  const slice = RELEASES.slice(start, start + count);
  const published: string[] = [];
  const alreadyDone: string[] = [];
  const failed: { contentId: string; reason: unknown }[] = [];
  const notAttempted: string[] = [];

  for (let i = 0; i < slice.length; i++) {
    const contentId = slice[i]!.contentId;
    const outcome = await publishOneCandidateWithRecovery(contentId);
    if (outcome.outcome === "alreadyDone") alreadyDone.push(contentId);
    else if (outcome.outcome === "published") published.push(contentId);
    else {
      failed.push({ contentId, reason: outcome.reason });
      notAttempted.push(...slice.slice(i + 1).map((c) => c.contentId));
      break;
    }
  }
  return { published, alreadyDone, failed, notAttempted };
}

async function main() {
  const [command, ...rest] = process.argv.slice(2);
  if (command === "summary") {
    console.log(await call("/summary", {}));
    return;
  }
  const { start, count } = parseArgs(rest);
  if (command === "dry-run") {
    console.log(JSON.stringify(await runBatch("dry-run", start, count), null, 2));
    return;
  }
  if (command === "verify") {
    console.log(JSON.stringify(await runBatch("verify", start, count), null, 2));
    return;
  }
  if (command === "publish") {
    console.log(JSON.stringify(await runPublishBatch(start, count), null, 2));
    return;
  }
  if (command === "prepare-media-review") {
    await runPrepareMediaReviewBatch(resolveIds(rest));
    return;
  }
  if (
    command === "inspect-media-review" ||
    command === "confirm-media-review" ||
    command === "inspect-media-normalization"
  ) {
    await runAbortOnFirstError(command, resolveIds(rest));
    return;
  }
  console.error(
    "Unknown command. Use: summary | dry-run | publish | verify | inspect-media-review | confirm-media-review | inspect-media-normalization | prepare-media-review",
  );
  process.exit(1);
}

// Guarded so importing this module (e.g. from tests) never triggers a CLI
// run against process.argv — main() only executes when this file is the
// actual process entry point.
if (process.argv[1] && import.meta.url === `file://${process.argv[1]}`) {
  main();
}
