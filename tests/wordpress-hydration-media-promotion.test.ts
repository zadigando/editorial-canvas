import assert from "node:assert/strict";
import { test } from "node:test";
import { resolveCover } from "../tools/wordpress-hydration/media-promotion.ts";
import { sha256 } from "../tools/wordpress-hydration/core.ts";
import type { ArchiveAssetCandidate } from "../tools/wordpress-hydration/body-transform.ts";

const SOURCE_SHA = sha256("source-master");
const FULLSIZE_SHA = sha256("full-size-rendition");

function candidate(overrides: Partial<ArchiveAssetCandidate>): ArchiveAssetCandidate {
  return {
    wordpressMediaId: 500, variantRole: "source", sourceUrl: "https://mmeditorial.com.br/wp-content/uploads/cover.jpg",
    sha256: SOURCE_SHA, byteSize: 999, mimeType: "image/jpeg", width: 1600, height: 900,
    disposition: "renderable", metadataAlt: null, ...overrides,
  };
}

test("no featured_media in the WordPress source -> no cover, never fabricated", () => {
  const decision = resolveCover({ featuredMediaId: 0, titleFallback: "Título", candidates: [] });
  assert.equal(decision.decision, "no-cover");
  assert.equal((decision as { reason: string }).reason, "no-featured-media-in-source");
});

test("featured_media set but nothing archived under that id -> no cover, never fabricated", () => {
  const decision = resolveCover({ featuredMediaId: 500, titleFallback: "Título", candidates: [] });
  assert.equal(decision.decision, "no-cover");
  assert.equal((decision as { reason: string }).reason, "unresolved");
});

test("preservation-master preference: source variant wins over full-size when both exist", () => {
  const decision = resolveCover({
    featuredMediaId: 500, titleFallback: "Título",
    candidates: [
      candidate({ variantRole: "full-size", sha256: FULLSIZE_SHA }),
      candidate({ variantRole: "source", sha256: SOURCE_SHA }),
    ],
  });
  assert.equal(decision.decision, "cover");
  assert.equal((decision as { asset: { contentHash: string } }).asset.contentHash, SOURCE_SHA);
});

test("unsupported cover mime (e.g. GIF) is never force-promoted", () => {
  const decision = resolveCover({
    featuredMediaId: 500, titleFallback: "Título",
    candidates: [candidate({ mimeType: "image/gif" })],
  });
  assert.equal(decision.decision, "no-cover");
  assert.equal((decision as { reason: string }).reason, "unsupported-mime");
});

test("cover alt prefers real archived metadata alt text over the title fallback", () => {
  const decision = resolveCover({
    featuredMediaId: 500, titleFallback: "Título do Release",
    candidates: [candidate({ metadataAlt: "Foto da fábrica" })],
  });
  assert.equal(decision.decision, "cover");
  assert.equal((decision as { alt: string }).alt, "Foto da fábrica");
});

test("cover alt falls back to the Release's real (already-frozen) title, never an empty string", () => {
  const decision = resolveCover({
    featuredMediaId: 500, titleFallback: "Título do Release",
    candidates: [candidate({ metadataAlt: "   " })],
  });
  assert.equal(decision.decision, "cover");
  assert.equal((decision as { alt: string }).alt, "Título do Release");
});

test("mediaId is deterministic from content hash: native-image:<sha256>", () => {
  const decision = resolveCover({ featuredMediaId: 500, titleFallback: "T", candidates: [candidate({})] });
  assert.equal(decision.decision, "cover");
  assert.equal((decision as { asset: { mediaId: string } }).asset.mediaId, `native-image:${SOURCE_SHA}`);
});

test("cover object key is the existing archive R2 key — zero-copy, no re-upload implied", () => {
  const decision = resolveCover({ featuredMediaId: 500, titleFallback: "T", candidates: [candidate({})] });
  assert.equal(decision.decision, "cover");
  assert.equal((decision as { asset: { objectKey: string } }).asset.objectKey, `wordpress-public-archive/sha256/${SOURCE_SHA}`);
});

test("a real production example (200x150 client logo, reused across dozens of Releases) is never promoted as cover — the exact reported stop-ship bug", () => {
  const decision = resolveCover({
    featuredMediaId: 500, titleFallback: "T",
    candidates: [candidate({ width: 200, height: 150 })],
  });
  assert.equal(decision.decision, "no-cover");
  assert.equal((decision as { reason: string }).reason, "too-small-for-cover-presentation");
});

test("width or height alone below the threshold is enough to exclude a cover (a wide, short banner)", () => {
  const decision = resolveCover({
    featuredMediaId: 500, titleFallback: "T",
    candidates: [candidate({ width: 904, height: 261 })],
  });
  assert.equal(decision.decision, "no-cover");
  assert.equal((decision as { reason: string }).reason, "too-small-for-cover-presentation");
});

test("native-content safety boundary: the smallest cover ever observed on a real NATIVE (non-imported) Release, 748x499, is still promoted, not excluded", () => {
  const decision = resolveCover({
    featuredMediaId: 500, titleFallback: "T",
    candidates: [candidate({ width: 748, height: 499 })],
  });
  assert.equal(decision.decision, "cover", "the threshold must sit strictly below every real native cover ever seen — this proves it does");
});

test("a modestly small but plausible real photo (661x441, seen reused across several Releases) is NOT excluded — only the clearly-too-small cluster is", () => {
  const decision = resolveCover({
    featuredMediaId: 500, titleFallback: "T",
    candidates: [candidate({ width: 661, height: 441 })],
  });
  assert.equal(decision.decision, "cover", "a modest ~1.3x stretch is ordinary responsive-image behavior, not the absurd upscaling this rule targets");
});

test("cover ranking: derived beats direct, but loses to source or full-size when either is renderable", () => {
  const DERIVED_SHA = sha256("derived-rendition");
  const DIRECT_SHA = sha256("direct-link");
  const decisionVsDirect = resolveCover({
    featuredMediaId: 500, titleFallback: "T",
    candidates: [
      candidate({ variantRole: "direct", sha256: DIRECT_SHA }),
      candidate({ variantRole: "derived", sha256: DERIVED_SHA }),
    ],
  });
  assert.equal((decisionVsDirect as { asset: { contentHash: string } }).asset.contentHash, DERIVED_SHA);

  const decisionVsFullSize = resolveCover({
    featuredMediaId: 500, titleFallback: "T",
    candidates: [
      candidate({ variantRole: "derived", sha256: DERIVED_SHA }),
      candidate({ variantRole: "full-size", sha256: FULLSIZE_SHA }),
    ],
  });
  assert.equal((decisionVsFullSize as { asset: { contentHash: string } }).asset.contentHash, FULLSIZE_SHA, "a genuinely renderable WordPress full-size rendition beats our own mechanical derivative");

  const decisionVsSource = resolveCover({
    featuredMediaId: 500, titleFallback: "T",
    candidates: [
      candidate({ variantRole: "derived", sha256: DERIVED_SHA }),
      candidate({ variantRole: "source", sha256: SOURCE_SHA }),
    ],
  });
  assert.equal((decisionVsSource as { asset: { contentHash: string } }).asset.contentHash, SOURCE_SHA, "the true preservation master always wins when it happens to also be renderable");
});

test("cover ranking for the real oversized-cover scenario: source is download-only (never renderable), so derived is the ONLY candidate and is correctly selected — proven, not assumed", () => {
  const DERIVED_SHA = sha256("derived-rendition-real-case");
  const decision = resolveCover({
    featuredMediaId: 16662, titleFallback: "T",
    candidates: [
      // The true 19.5MB master: present, but disposition=download-only, so
      // resolveCover's own renderable-only filter excludes it BEFORE ranking
      // ever runs — this is what actually makes 'derived' win, not a rank
      // trick.
      candidate({ variantRole: "source", sha256: SOURCE_SHA, disposition: "download-only", width: 4032, height: 3024 }),
      candidate({ variantRole: "derived", sha256: DERIVED_SHA, disposition: "renderable", width: 2360, height: 1770 }),
    ],
  });
  assert.equal(decision.decision, "cover");
  assert.equal((decision as { asset: { contentHash: string } }).asset.contentHash, DERIVED_SHA);
});

test("adding 'derived' to the rank map cannot change cover selection for unrelated existing media where a renderable source already exists", () => {
  const decision = resolveCover({
    featuredMediaId: 500, titleFallback: "T",
    candidates: [candidate({ variantRole: "source", sha256: SOURCE_SHA, disposition: "renderable" })],
  });
  assert.equal(decision.decision, "cover");
  assert.equal((decision as { asset: { contentHash: string } }).asset.contentHash, SOURCE_SHA, "an ordinary already-renderable source Release must resolve exactly as it always did — no 'derived' candidate is even present here");
});
