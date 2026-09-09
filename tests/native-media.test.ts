import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { article } from "./fixtures/archive.ts";
import type { EditorialDocument } from "../src/content/domain/document.ts";
import { editorialDocumentSchema } from "../src/content/validation/document.ts";
import {
  EditorialDocumentRenderer,
  type UnavailableMediaContext,
} from "../src/rendering/editorial-document/EditorialDocumentRenderer.ts";
import {
  resolveBodyImage,
  type EditorialMediaResolver,
} from "../src/rendering/editorial-document/media.ts";
import { assessArticleReadiness } from "../src/content/article-readiness.ts";
import { contentFingerprint } from "../src/content/fingerprint.ts";
import type {
  ArticleRevisionContent,
  DocumentRevisionArtifact,
  DocumentRevisionBinding,
} from "../src/content/domain/article-revision.ts";

const noopUnavailable = (_context: UnavailableMediaContext) => null;

/** A real (unimported) legacy image document — the exact shape every existing revision uses. */
function legacyImageDocument(): EditorialDocument {
  return {
    version: 1,
    blocks: [
      {
        type: "image",
        media: {
          role: "body",
          logicalId: "wp-media-legacy:12345",
          originalUrl: "https://mmeditorial.com.br/wp-content/uploads/2020/01/foto.jpg",
          alt: "Descricao real",
          caption: [],
          sourceDimensions: { width: 1200, height: 800 },
          legacy: {
            wordpressId: 12345,
            stagedMediaKey: "https://mmeditorial.com.br/|media|12345",
            htmlDimensions: { width: 1, height: 1 },
            variants: [
              {
                url: "https://mmeditorial.com.br/wp-content/uploads/2020/01/foto-300x200.jpg",
                width: 300,
                height: 200,
              },
            ],
          },
        },
      },
    ],
  };
}
function nativeImageDocument(
  overrides: Partial<{ mediaId: string; alt: string | null }> = {},
): EditorialDocument {
  return {
    version: 2,
    blocks: [
      {
        type: "image",
        media: {
          role: "body",
          source: "native",
          mediaId: overrides.mediaId ?? "media-native-1",
          alt: overrides.alt ?? "Foto tirada pela equipe MM",
          caption: [],
          sourceDimensions: { width: 1600, height: 900 },
        },
      },
    ],
  };
}

// 1. Existing legacy WordPress image document still validates. -------------
test("1. existing legacy WordPress image document still validates", () => {
  const result = editorialDocumentSchema.safeParse(legacyImageDocument());
  assert.equal(result.success, true);
});

// 2. Existing legacy document retains expected fingerprint identity. -------
test("2. existing legacy document retains its exact fingerprint identity", async () => {
  // Golden hash captured against the unmodified codebase before this native-media
  // change existed. A change to canonicalContentJson/contentFingerprint, or any
  // accidental reshaping of legacy media's validated/normalized output, would
  // move this hash — that's precisely what this test exists to catch.
  const GOLDEN = "02723e2154ed23859abcf55320ceaff90c2f880a487dc72124ee0fb504b7e318";
  assert.equal(await contentFingerprint(legacyImageDocument()), GOLDEN);
});

// 3. Native managed-media image representable without WordPress fields. ---
test("3. a native managed-media image can be represented without WordPress fields", () => {
  const doc = nativeImageDocument();
  const result = editorialDocumentSchema.safeParse(doc);
  assert.equal(result.success, true);
  const block = doc.blocks[0];
  assert.ok(block && block.type === "image");
  if (!block || block.type !== "image") return;
  assert.equal("originalUrl" in block.media, false);
  assert.equal("legacy" in block.media, false);
  assert.equal("wordpressId" in block.media, false);
  assert.equal("stagedMediaKey" in block.media, false);
});

// 4. Native media resolves through a trusted supplied media map/resolver. -
test("4. native media resolves through a trusted supplied media map/resolver", () => {
  const mediaMap = new Map([
    [
      "media-native-1",
      {
        src: "https://media.mmeditorial.com.br/assets/media-native-1.jpg",
        width: 1600,
        height: 900,
      },
    ],
  ]);
  const trustedResolver: EditorialMediaResolver = (reference) => {
    if (!("mediaId" in reference)) return null;
    const asset = mediaMap.get(reference.mediaId);
    return asset
      ? { src: asset.src, intrinsicDimensions: { width: asset.width, height: asset.height } }
      : null;
  };
  const doc = nativeImageDocument();
  const block = doc.blocks[0];
  assert.ok(block && block.type === "image");
  if (!block || block.type !== "image") return;
  const resolution = resolveBodyImage(block.media, trustedResolver, "blocks.0.media");
  assert.equal(resolution.media?.src, "https://media.mmeditorial.com.br/assets/media-native-1.jpg");
  assert.deepEqual(resolution.media?.intrinsicDimensions, { width: 1600, height: 900 });
  assert.equal(resolution.diagnostics.length, 0);
});

// 5. Native media renders through the existing renderer. -------------------
test("5. native media renders through the existing EditorialDocumentRenderer", () => {
  const trustedResolver: EditorialMediaResolver = (reference) =>
    "mediaId" in reference && reference.mediaId === "media-native-1"
      ? {
          src: "https://media.mmeditorial.com.br/assets/media-native-1.jpg",
          intrinsicDimensions: { width: 1600, height: 900 },
        }
      : null;
  const html = renderToStaticMarkup(
    h(EditorialDocumentRenderer, {
      document: nativeImageDocument(),
      mediaResolver: trustedResolver,
      renderUnavailableMedia: noopUnavailable,
    }),
  );
  assert.match(
    html,
    /<img[^>]*src="https:\/\/media\.mmeditorial\.com\.br\/assets\/media-native-1\.jpg"/,
  );
  assert.match(html, /alt="Foto tirada pela equipe MM"/);
});

// 6. Missing native media is withheld/rejected appropriately. --------------
test("6. missing native media is withheld, never a broken <img>", () => {
  const neverResolves: EditorialMediaResolver = () => null;
  const html = renderToStaticMarkup(
    h(EditorialDocumentRenderer, {
      document: nativeImageDocument(),
      mediaResolver: neverResolves,
      renderUnavailableMedia: () => h("span", { className: "unavailable" }, "Indisponível"),
    }),
  );
  assert.doesNotMatch(html, /<img\b/);
  assert.match(html, /unavailable/);

  const block = nativeImageDocument().blocks[0];
  assert.ok(block && block.type === "image");
  if (!block || block.type !== "image") return;
  const resolution = resolveBodyImage(block.media, neverResolves, "blocks.0.media");
  assert.equal(resolution.media, null);
  assert.equal(resolution.diagnostics[0]?.code, "MEDIA_UNAVAILABLE");
});

// 7. Unauthorized native media does not become production-ready. ----------
test("7. native media is never automatically authorized/ready, and readiness never guarantees servability", () => {
  const value = readinessValue(nativeImageDocument());

  // (a) Structural legitimacy: a validly-shaped native image never raises
  // UNRESOLVED_CRITICAL_MEDIA (mediaId is always present once validated) —
  // this is the one diagnostic this slice changes the behavior of.
  const withoutEvidence = assessArticleReadiness(value);
  assert.equal(
    withoutEvidence.diagnostics.some((d) => d.code === "UNRESOLVED_CRITICAL_MEDIA"),
    false,
  );
  // But native media is not thereby automatically "ready"/authorized: with no
  // review evidence at all, readiness still correctly demands human review
  // (source/accessibility/rights/delivery), exactly as it would for a legacy
  // image — native provenance grants no shortcut past that gate.
  assert.equal(withoutEvidence.state, "review-required");
  assert.ok(withoutEvidence.diagnostics.some((d) => d.code === "MEDIA_REVIEW_REQUIRED"));

  // (b) Only with explicit, matching, trusted review evidence does the same
  // document become "ready" — still never touching publication/authorization.
  const withEvidence = assessArticleReadiness(value, {
    assemblyId: value.assemblyId,
    media: [
      {
        target: "body.blocks.0.media",
        source: "ready",
        accessibility: "ready",
        rights: "ready",
        delivery: "ready",
      },
    ],
    checks: [],
  });
  assert.equal(withEvidence.state, "ready");
  assert.equal(value.article.revision.authorization, undefined);

  // (c) Readiness and resolvability are independent gates: the exact same
  // "ready" document still renders correctly with an authorizing resolver,
  // and still safely withholds the image with one that refuses it — passing
  // readiness never guarantees the asset is actually deliverable.
  const authorizedHtml = renderToStaticMarkup(
    h(EditorialDocumentRenderer, {
      document: value.body.document,
      mediaResolver: () => ({
        src: "https://media.mmeditorial.com.br/assets/media-native-1.jpg",
        intrinsicDimensions: null,
      }),
      renderUnavailableMedia: noopUnavailable,
    }),
  );
  assert.match(authorizedHtml, /<img\b/);

  const unauthorizedHtml = renderToStaticMarkup(
    h(EditorialDocumentRenderer, {
      document: value.body.document,
      mediaResolver: () => null,
      renderUnavailableMedia: noopUnavailable,
    }),
  );
  assert.doesNotMatch(unauthorizedHtml, /<img\b/);
});

// 8. Malformed mixed native/WordPress reference is rejected. ---------------
test("8. malformed hybrid/mismatched native+legacy references are rejected", () => {
  // (a) both mediaId and originalUrl/legacy present, inside a v2 document.
  const hybrid = {
    version: 2,
    blocks: [
      {
        type: "image",
        media: {
          role: "body",
          source: "native",
          mediaId: "media-native-1",
          originalUrl: "https://mmeditorial.com.br/wp-content/uploads/x.jpg",
          alt: "x",
          caption: [],
          sourceDimensions: null,
          legacy: {
            wordpressId: null,
            stagedMediaKey: null,
            htmlDimensions: { width: null, height: null },
            variants: [],
          },
        },
      },
    ],
  };
  assert.equal(editorialDocumentSchema.safeParse(hybrid).success, false);

  // (b) a legacy-shaped image (no mediaId) inside a v2 document.
  const legacyInV2 = { version: 2, blocks: [legacyImageDocument().blocks[0]] };
  assert.equal(editorialDocumentSchema.safeParse(legacyInV2).success, false);

  // (c) a native-shaped image (no originalUrl/legacy) inside a v1 document.
  const nativeInV1 = { version: 1, blocks: [nativeImageDocument().blocks[0]] };
  assert.equal(editorialDocumentSchema.safeParse(nativeInV1).success, false);

  // (d) missing mediaId entirely on an otherwise-native-shaped reference.
  const incomplete = {
    version: 2,
    blocks: [
      {
        type: "image",
        media: { role: "body", source: "native", alt: "x", caption: [], sourceDimensions: null },
      },
    ],
  };
  assert.equal(editorialDocumentSchema.safeParse(incomplete).success, false);
});

// 9/10. Existing revision/publication fixtures gain/lose nothing. ---------
test("9. an existing legacy-provenance revision/publication fixture is unaffected", () => {
  // article()/revision() fixtures predate this change; asserting their
  // readiness/publication behavior is byte-for-byte the same before and after
  // (still "review-required" without evidence, exactly like native media in
  // test 7 — this gate was never native-media-specific) is exactly "no
  // existing content becomes newly public" for the one domain this slice
  // touches (media/documents), and mirrors the broader (untouched, still
  // green) coverage in tests/canonical-body-adoption.test.ts and
  // tests/presentation-integrity.test.ts.
  const value = readinessValue(legacyImageDocument());
  const readiness = assessArticleReadiness(value);
  assert.equal(readiness.state, "review-required");
  assert.equal(
    readiness.diagnostics.some((d) => d.code === "UNRESOLVED_CRITICAL_MEDIA"),
    false,
  );
  assert.equal(value.article.revision.authorization, undefined);
});

/** Minimal but real ArticleRevisionContent, built the same way article-assembly.test.ts does. */
function readinessValue(document: EditorialDocument): ArticleRevisionContent {
  const a = article("native-media-test-article");
  const body: DocumentRevisionArtifact = {
    identity: { ...a.revision.identity },
    document,
    trace: {
      sourceKey: "test-source",
      sourceRevision: "source-r1",
      normalizationVersion: "editorial-document-v1",
      inputFingerprint: "test-source-fingerprint",
    },
    normalizationStatus: "complete",
  };
  const binding: DocumentRevisionBinding = {
    version: 1,
    identity: { ...a.revision.identity },
    metadataFingerprint: "unused-in-readiness",
    bodyFingerprint: "unused-in-readiness",
    traceFingerprint: "unused-in-readiness",
    normalizationStatus: body.normalizationStatus,
  };
  return { article: a, body, binding, assemblyId: "test-assembly" };
}
