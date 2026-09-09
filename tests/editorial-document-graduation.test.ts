import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  EditorialDocumentRenderer,
  type UnavailableMediaContext,
} from "../src/rendering/editorial-document/EditorialDocumentRenderer.ts";
import {
  resolveBodyImage,
  type EditorialMediaResolver,
} from "../src/rendering/editorial-document/media.ts";
import type { EditorialDocument } from "../src/content/domain/document.ts";
import {
  listArticleReviewEntries,
  loadArticleReview,
} from "../src/presentation/article-review/registry.ts";
import { ArticleReviewPage } from "../src/presentation/article-review/ArticleReviewPage.ts";

const REVIEW_TEXT = "Imagem não exibida: revisão de mídia ou acessibilidade necessária.";
const RENDERING_DIR = new URL("../src/rendering/editorial-document/", import.meta.url);
const renderingFiles = readdirSync(RENDERING_DIR);
const renderingSource = renderingFiles
  .map((name) => readFileSync(new URL(name, RENDERING_DIR), "utf8"))
  .join("\n");

const context = { development: true, now: "2026-09-04T12:00:00Z" };

function unresolvedImageDocument(): EditorialDocument {
  return {
    version: 1,
    blocks: [
      {
        type: "image",
        media: {
          role: "body",
          logicalId: null,
          originalUrl: "https://mmeditorial.com.br/wp-content/uploads/example.jpg",
          alt: "Descrição de teste",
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
}
const neverResolves: EditorialMediaResolver = () => null;

test("1. review page still renders the exact existing review fallback text", async () => {
  const entry = listArticleReviewEntries()[0]!;
  const result = await loadArticleReview(entry.reviewSlug, context);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  const html = renderToStaticMarkup(h(ArticleReviewPage, { article: result.value }));
  assert.ok(html.includes(REVIEW_TEXT));
  assert.match(html, /class="mm-document-review-note"/);
});

test("2. generic renderer contains no hardcoded review fallback text", () => {
  assert.doesNotMatch(renderingSource, /Imagem não exibida/);
  assert.doesNotMatch(renderingSource, /mm-document-review-note/);
});

test("3. caller A can provide the review fallback", () => {
  const html = renderToStaticMarkup(
    h(EditorialDocumentRenderer, {
      document: unresolvedImageDocument(),
      mediaResolver: neverResolves,
      renderUnavailableMedia: () => h("p", { className: "mm-document-review-note" }, REVIEW_TEXT),
    }),
  );
  assert.ok(html.includes(REVIEW_TEXT));
});

test("4. caller B can provide a different fallback (or null)", () => {
  const htmlWithMessage = renderToStaticMarkup(
    h(EditorialDocumentRenderer, {
      document: unresolvedImageDocument(),
      mediaResolver: neverResolves,
      renderUnavailableMedia: () =>
        h("span", { className: "public-placeholder" }, "Image unavailable"),
    }),
  );
  assert.doesNotMatch(htmlWithMessage, /Imagem não exibida/);
  assert.match(htmlWithMessage, /public-placeholder/);

  const htmlWithNull = renderToStaticMarkup(
    h(EditorialDocumentRenderer, {
      document: unresolvedImageDocument(),
      mediaResolver: neverResolves,
      renderUnavailableMedia: () => null,
    }),
  );
  assert.doesNotMatch(htmlWithNull, /Imagem não exibida/);
});

test("5. unresolved media never produces a broken <img>, regardless of fallback choice", () => {
  for (const renderUnavailableMedia of [
    () => h("p", { className: "mm-document-review-note" }, REVIEW_TEXT),
    () => h("span", null, "Unavailable"),
    () => null,
  ]) {
    const html = renderToStaticMarkup(
      h(EditorialDocumentRenderer, {
        document: unresolvedImageDocument(),
        mediaResolver: neverResolves,
        renderUnavailableMedia,
      }),
    );
    assert.doesNotMatch(html, /<img\b/);
  }
});

test("6. diagnostics from resolveBodyImage remain unchanged after the move", () => {
  const doc = unresolvedImageDocument();
  const block = doc.blocks[0];
  assert.ok(block && block.type === "image");
  if (!block || block.type !== "image") return;
  const resolution = resolveBodyImage(block.media, neverResolves, "blocks.0.media");
  assert.equal(resolution.media, null);
  assert.equal(resolution.diagnostics.length, 1);
  assert.equal(resolution.diagnostics[0]!.code, "MEDIA_UNAVAILABLE");
  assert.equal(resolution.diagnostics[0]!.path, "blocks.0.media");
});

test("7. invalid unknown input is still rejected by validateEditorialRenderInput", async () => {
  const { validateEditorialRenderInput } =
    await import("../src/rendering/editorial-document/validate.ts");
  assert.equal(validateEditorialRenderInput(null).valid, false);
  // Version 2 is now a legitimate document version (native media foundation) —
  // an unsupported future version is the representative "unknown version"
  // rejection case instead. See tests/native-media.test.ts for version-2
  // acceptance/rejection coverage specifically.
  assert.equal(validateEditorialRenderInput({ version: 3, blocks: [] }).valid, false);
});

test("8. trusted valid EditorialDocument renders without extra validation during traversal", () => {
  // The renderer/media/embed implementation never re-parses with the schema —
  // that boundary exists exactly once, in validate.ts.
  for (const name of ["EditorialDocumentRenderer.ts", "media.ts", "YouTubeEmbed.ts"]) {
    const code = readFileSync(new URL(name, RENDERING_DIR), "utf8");
    assert.doesNotMatch(code, /editorialDocumentSchema|safeParse/);
  }
  // validate.ts is the one file that does own the schema boundary.
  const validateSource = readFileSync(new URL("validate.ts", RENDERING_DIR), "utf8");
  assert.match(validateSource, /editorialDocumentSchema/);
});

test("9. review-only originalSourceReviewResolver is no longer inside src/rendering/editorial-document/**", () => {
  assert.doesNotMatch(renderingSource, /originalSourceReviewResolver/);
  const moved = readFileSync(
    new URL(
      "../src/presentation/article-review/original-source-review-resolver.ts",
      import.meta.url,
    ),
    "utf8",
  );
  assert.match(moved, /export const originalSourceReviewResolver/);
});

test("10. generic rendering files contain no imports from src/presentation/article-review/**", () => {
  assert.doesNotMatch(renderingSource, /presentation\/article-review/);
});
