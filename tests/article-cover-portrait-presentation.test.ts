import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { EditorialDocument } from "../src/content/domain/document.ts";
import { ArticleContent, isStronglyPortraitCover, STRONGLY_PORTRAIT_RATIO } from "../src/rendering/article/ArticleContent.ts";
import { createNativeMediaResolver } from "../src/rendering/editorial-document/resolve-native-media.ts";

const nativeId = (label: string) => `native-image:${createHash("sha256").update(label).digest("hex")}`;
const ORIGIN = "https://mmeditorial.com.br";

const textDocument: EditorialDocument = {
  version: 2,
  blocks: [{ type: "paragraph", content: [{ type: "text", text: "Texto do corpo." }] }],
};

function renderWithCover(sourceDimensions: { width: number; height: number }, mediaId = nativeId("cover")) {
  return renderToStaticMarkup(
    createElement(ArticleContent, {
      title: "Título de teste",
      summary: "",
      byline: null,
      cover: { mediaId, alt: "Capa de teste", sourceDimensions },
      document: textDocument,
      mediaResolver: createNativeMediaResolver(ORIGIN),
      renderUnavailableMedia: () => "Imagem indisponível",
    }),
  );
}

function imgClass(html: string): string {
  return html.match(/<img[^>]*class="([^"]*)"/)?.[1] ?? "";
}

test("STRONGLY_PORTRAIT_RATIO matches the real production example that prompted this fix (2953x3859, ratio 1.307)", () => {
  assert.ok(isStronglyPortraitCover({ width: 2953, height: 3859 }), "wp-post:11636/11600's real cover must be classified as strongly portrait");
  assert.equal(STRONGLY_PORTRAIT_RATIO, 1.3);
});

test("a 2953x3859 portrait cover (real production example) gets the constrained presentation, not full-width", () => {
  const html = renderWithCover({ width: 2953, height: 3859 });
  const cls = imgClass(html);
  assert.match(cls, /max-h-\[70vh\]/);
  assert.ok(!cls.split(" ").includes("w-full"), "must not also carry the standalone full-width class");
});

test("the portrait presentation preserves the full image — no crop: width/height are both auto, never independently fixed, and no object-fit that could crop is applied", () => {
  const html = renderWithCover({ width: 2953, height: 3859 });
  const cls = imgClass(html);
  assert.match(cls, /\bh-auto\b/);
  assert.match(cls, /\bw-auto\b/);
  assert.doesNotMatch(cls, /object-cover/, "object-cover on an unconstrained-ratio box could crop; must not be present here");
  // The real intrinsic dimensions are still the width/height attributes —
  // proof the full source image geometry is preserved, not altered.
  assert.match(html, /width="2953"/);
  assert.match(html, /height="3859"/);
});

test("the portrait cover is horizontally centered within the (wider) figure", () => {
  const html = renderWithCover({ width: 2953, height: 3859 });
  const cls = imgClass(html);
  assert.match(cls, /\bmx-auto\b/);
  assert.match(cls, /\bblock\b/, "mx-auto centering requires block display on an img");
});

test("a 3000x2000 landscape cover remains exactly full-width, unaffected by the portrait fix", () => {
  const html = renderWithCover({ width: 3000, height: 2000 });
  assert.match(imgClass(html), /^h-auto w-full object-cover$/, "byte-for-byte the original class string");
});

test("a 1024x717 landscape cover (real production example) is unchanged", () => {
  const html = renderWithCover({ width: 1024, height: 717 });
  assert.match(imgClass(html), /^h-auto w-full object-cover$/);
});

test("a 661x441 cover (real production example, already visually approved) is unchanged", () => {
  const html = renderWithCover({ width: 661, height: 441 });
  assert.match(imgClass(html), /^h-auto w-full object-cover$/);
});

test("a mildly-taller-than-square cover just below the threshold (ratio 1.29) still gets the ordinary full-width treatment — only STRONGLY portrait covers are affected", () => {
  const html = renderWithCover({ width: 1000, height: 1290 });
  assert.match(imgClass(html), /^h-auto w-full object-cover$/);
});

test("a cover exactly at the 1.3 threshold gets the constrained treatment (boundary is inclusive)", () => {
  const html = renderWithCover({ width: 1000, height: 1300 });
  assert.match(imgClass(html), /max-h-\[70vh\]/);
});

test("existing native portrait covers already in production (6336x9504, ratio 1.5) get the same fix — this is generic presentation logic, not WordPress-specific", () => {
  const html = renderWithCover({ width: 6336, height: 9504 });
  assert.match(imgClass(html), /max-h-\[70vh\]/);
});

test("inline body images are completely unaffected by the cover portrait fix", () => {
  const portraitInlineDocument: EditorialDocument = {
    version: 2,
    blocks: [
      {
        type: "image",
        media: {
          role: "body", source: "native", mediaId: nativeId("inline"), alt: "Foto inline em retrato",
          caption: [], sourceDimensions: { width: 900, height: 1600 },
        },
      },
    ],
  };
  const html = renderToStaticMarkup(
    createElement(ArticleContent, {
      title: "Título",
      summary: "",
      byline: null,
      cover: null,
      document: portraitInlineDocument,
      mediaResolver: createNativeMediaResolver(ORIGIN),
      renderUnavailableMedia: () => "Imagem indisponível",
    }),
  );
  // EditorialDocumentRenderer's own inline-image path (media.ts/
  // EditorialDocumentRenderer.ts) is untouched by this change — it never
  // sets a "class" attribute on the inline <img> at all.
  const inlineImg = html.match(/<figure>(<img[^>]*>)/)?.[1] ?? "";
  assert.ok(inlineImg, "inline image rendered");
  assert.doesNotMatch(inlineImg, /class=/, "inline images carry no className before or after this fix");
});
