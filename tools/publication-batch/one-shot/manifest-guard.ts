/**
 * MANIFEST-LOCKING for the disposable publication-batch Worker.
 *
 * ACTIVE (v2, current): manifest.json is now the EXECUTABLE publication set
 * — exactly the 1269 still-unpublished, currently-READY migration Release
 * candidates, copied verbatim from the independently postflight-verified
 * $HOME/Downloads/mm-editorial-backup/phase-5-publication-2026-09-27/
 * v2-current-2026-09-28/PUBLICATION_MANIFEST.json — raw file SHA-256
 * aca78eb261fb940436a765f0032605bdd08f3b5d1706e5446a3eb167a55779a7. This
 * v2 manifest deliberately contains ZERO Case candidates and excludes the
 * 12 already-published Releases and Brasil Road Expo — see
 * PUBLICATION_INVENTORY.json in that same directory for the full 1281-item
 * audit universe this executable set was derived from.
 *
 * HISTORICAL (v1, superseded, audit-only): the original 1281-Release+1-Case
 * manifest this Worker was first deployed against is preserved verbatim at
 * ./manifest-historical-v1-1281.json (raw file SHA-256
 * f67d0670ffc8429ce0c0a7066a6de0112c0d82276d91b5258f2470eedd52e168) — never
 * imported by any runtime code, kept only for audit/provenance. Its
 * canonical re-serialization SHA
 * (750816da36839f6cec271e532563de35f474136352727f3afcff77cb70109df4) is
 * likewise historical and MUST NOT be reused as PUBLISH_MANIFEST_SHA256
 * going forward — it will not match this v2 manifest and is intentionally
 * left as-is wherever it appears as a historical/audit reference (e.g. in
 * test names or backup artifacts describing the v1 phase).
 *
 * Every request is resolved by contentId ONLY against the embedded v2
 * copy — the caller never supplies the guarded fields (version/path/kind)
 * themselves, so a compromised or buggy client cannot smuggle in an
 * unlisted contentId or a spoofed expectation.
 *
 * TWO DISTINCT HASHES, by design:
 *  - The approved file hash (4e9a7f4285...) is verified manually, once, by
 *    running `shasum -a 256 manifest.json` in this directory and comparing
 *    it to the approved value before every deploy — proving this exact
 *    on-disk copy is byte-identical to the reviewed v2 artifact.
 *  - PUBLISH_MANIFEST_SHA256 (in wrangler.jsonc) is a SEPARATE, derived
 *    hash: SHA-256 of `JSON.stringify(candidates-as-parsed)`, i.e. the
 *    canonical re-serialization, NOT the original file's bytes (JSON
 *    re-serialization never byte-matches hand-formatted JSON). This is the
 *    Worker's own runtime tamper check — it proves the bundled JS module's
 *    parsed content hasn't drifted from what was computed right after the
 *    file-hash check above, independent of whitespace/formatting.
 */
import manifestJson from "./manifest.json" with { type: "json" };

export type ManifestCandidate = {
  contentKind: "article" | "case";
  contentId: string;
  title: string;
  canonicalPath: string;
  sourceKey: string;
  wordpressId: string | number | null;
  migrationPlanSha256: string;
  ledgerOperationId: string;
  currentDraftVersion: number;
  revisionId: string | null;
  currentPublicationState: string;
  eligibilityResult: string;
  eligibilityReasoning: string;
};

type Manifest = {
  manifestVersion: number;
  totalCandidates: number;
  releaseCandidateCount: number;
  caseCandidateCount: number;
  candidates: ManifestCandidate[];
};

const manifest = manifestJson as unknown as Manifest;

/** The Case is explicitly out of scope for this phase — hard-excluded here,
 * in addition to being filtered out by contentKind everywhere below, so a
 * bug in one layer cannot alone make it eligible. */
const RELEASE_PHASE_EXCLUDED_CONTENT_ID = "wp-portfolio-case:brasil-road-show";

/**
 * The canonical re-serialization SHA-256 of manifest.json (SHA-256 of
 * `JSON.stringify(manifestJson)`), computed and verified OUT OF BAND — by
 * `tests/manifest-integrity-build-guard.test.ts`, which recomputes this
 * exact hash from the on-disk manifest.json using the SAME historical
 * algorithm and asserts it equals both this constant and the approved
 * value 4e9a7f42...ed8868b0b's canonical counterpart. That test is the
 * cryptographic proof; this constant is its result, pinned as a literal.
 *
 * CRITICAL: runtime NEVER recomputes this. Hashing ~1.2MB of JSON on every
 * request (including a cold isolate's FIRST request) was the confirmed
 * cause of Cloudflare 1102 resource-limit errors — ~6.4ms of CPU against a
 * 10ms/request budget on the Free plan, even after per-isolate memoization
 * (the first request of every isolate still paid the full cost). Runtime
 * integrity verification is now a single O(1) string comparison against
 * this literal — no stringify, no digest, no loop over candidates, ever,
 * on the request path. If manifest.json changes, this constant MUST be
 * updated by hand; the build guard test fails otherwise, before any deploy.
 *
 * v2 (current, active): this is the 1269-executable-Release manifest's
 * canonical hash. The historical v1 (1281-Release+1-Case) manifest's
 * canonical hash was
 * 750816da36839f6cec271e532563de35f474136352727f3afcff77cb70109df4 —
 * superseded, never reused as this constant again.
 */
export const EMBEDDED_MANIFEST_SHA256 =
  "84673201e80a84e164cdee53c2adaa1bad718f87ba9c88a2b41b9459cf146057";

const SHA256_HEX_PATTERN = /^[a-f0-9]{64}$/;

/** Pure O(1) comparison — no crypto, no serialization, no candidate loop.
 * Fails closed on a missing, malformed, or mismatched expected value. */
export function verifyManifestIntegrity(expectedSha256: string | undefined): string | null {
  if (!expectedSha256)
    return "PUBLISH_MANIFEST_SHA256 is missing from the Worker's configuration — refusing to serve any request.";
  if (!SHA256_HEX_PATTERN.test(expectedSha256))
    return `PUBLISH_MANIFEST_SHA256 is not a well-formed 64-hex-char SHA-256 (got "${expectedSha256}") — refusing to serve any request.`;
  if (expectedSha256 !== EMBEDDED_MANIFEST_SHA256)
    return `PUBLISH_MANIFEST_SHA256 (${expectedSha256}) does not match the build-time-verified EMBEDDED_MANIFEST_SHA256 (${EMBEDDED_MANIFEST_SHA256}) — refusing to serve any request.`;
  return null;
}

export function releaseCandidates(source: ManifestCandidate[] = manifest.candidates): ManifestCandidate[] {
  return source.filter(
    (c) => c.contentKind === "article" && c.contentId !== RELEASE_PHASE_EXCLUDED_CONTENT_ID,
  );
}

/** O(1)-lookup index over the real bundled manifest's eligible Release
 * candidates, built ONCE per isolate (the module-level filter+Map
 * construction below runs a single time, at module initialization — never
 * per request). Every real request (source === undefined) resolves through
 * this Map instead of re-filtering the whole 1281-candidate array. */
const releaseCandidateById: ReadonlyMap<string, ManifestCandidate> = new Map(
  releaseCandidates(manifest.candidates).map((c) => [c.contentId, c]),
);
const releasePhaseEligibleCount = releaseCandidateById.size;

/** Looks up a contentId strictly among this phase's eligible Release
 * candidates. Never returns the Case, never returns anything not in the
 * embedded manifest, regardless of what the caller claims about it.
 *
 * `source` defaults to the real bundled manifest (O(1) Map lookup, see
 * releaseCandidateById above); tests may pass a synthetic candidate list
 * to exercise the guard logic without depending on live production content
 * identities — that path still does the straightforward filter+find, since
 * it only ever runs against small, per-test arrays. */
export function findEligibleReleaseCandidate(
  contentId: string,
  source?: ManifestCandidate[],
): ManifestCandidate | null {
  if (contentId === RELEASE_PHASE_EXCLUDED_CONTENT_ID) return null;
  if (source === undefined) return releaseCandidateById.get(contentId) ?? null;
  return releaseCandidates(source).find((c) => c.contentId === contentId) ?? null;
}

export function manifestSummary() {
  return {
    totalCandidates: manifest.totalCandidates,
    releaseCandidateCount: manifest.releaseCandidateCount,
    caseCandidateCount: manifest.caseCandidateCount,
    releasePhaseEligibleCount,
  };
}
