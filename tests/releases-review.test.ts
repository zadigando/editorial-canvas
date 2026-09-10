import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  listArticleReviewEntries,
  loadArticleReview,
  loadReleasesReview,
} from "../src/presentation/article-review/registry.ts";
import { ArticleReviewPage } from "../src/presentation/article-review/ArticleReviewPage.ts";
import { ReleasesReviewPage } from "../src/presentation/article-review/ReleasesReviewPage.ts";
import { assembleArticleRevision } from "../src/content/assemble-article-revision.ts";
import { assessArticleReadiness } from "../src/content/article-readiness.ts";
import { evaluatePublication } from "../src/content/domain/evaluate-publication.ts";
import { inspectEditorialRendering } from "../src/rendering/editorial-document/media.ts";

const context = { development: true, now: "2026-09-04T12:00:00Z" };
const source = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const expected = [
  {
    id: 16912,
    title:
      "ZF demonstra como veículos comerciais definidos por software já geram valor para os clientes",
    date: "2026-09-02T17:49:55Z",
    organization: "ZF",
    cover: "/2026-09-02_1_Imagem-principal-Veiculo-Comercial-Definido-por-Software-SdCV.jpg",
    images: 2,
    blocks: 19,
    findings: 13,
  },
  {
    id: 16908,
    title: "ZF é finalista do Prêmio Automotive Business 2026",
    date: "2026-09-02T17:38:41Z",
    organization: "ZF",
    cover: "/DIVULGACAO-800x600.jpg",
    images: 1,
    blocks: 11,
    findings: 8,
  },
  {
    id: 16905,
    title: "Foton amplia rede em quase 130% e chega a 77 concessionárias no Brasil",
    date: "2026-09-01T19:04:00Z",
    organization: "Foton",
    cover: "/Caminhoes-Foton-Aumark-S-315-800x600.jpeg",
    images: 0,
    blocks: 12,
    findings: 2,
  },
];

test("review registry has exactly the three requested source IDs in curated order", () => {
  const entries = listArticleReviewEntries();
  assert.equal(entries.length, 3);
  assert.deepEqual(
    entries.map((e) => {
      assert.equal(e.fixture.article.revision.provenance.system, "wordpress");
      return e.fixture.article.revision.provenance.sourceId;
    }),
    expected.map((e) => e.id),
  );
  assert.equal(new Set(entries.map((e) => e.reviewSlug)).size, 3);
  assert.equal(new Set(entries.map((e) => e.fixture.article.revision.identity.contentId)).size, 3);
});

for (const [i, exp] of expected.entries()) {
  test(`${exp.id}: real metadata, neutral context, local cover and verified excerpt`, async () => {
    const entry = listArticleReviewEntries()[i]!;
    const result = await loadArticleReview(entry.reviewSlug, context);
    assert.equal(result.ok, true);
    assert.equal(result.value.title, exp.title);
    assert.equal(result.value.date.iso, exp.date);
    assert.equal(result.value.organizationLabel, exp.organization);
    assert.equal(result.value.cover.src, exp.cover);
    assert.equal("byline" in result.value, false);
    assert.deepEqual(entry.fixture.article.organizationRefs, []);
    assert.equal(entry.fixture.article.kind, "release");
    const presentation = source("src/cms/mock/presentation-posts.ts");
    assert.ok(presentation.includes(entry.excerpt));
    assert.ok(presentation.includes(result.value.cover.alt));
    assert.equal(result.value.legacyPath, `/${entry.reviewSlug}/`);
    assert.equal(result.value.legacySourceUrl, `https://mmeditorial.com.br/${entry.reviewSlug}/`);
  });
  test(`${exp.id}: exact fixed binding assembles; readiness does not authorize publication`, async () => {
    const f = listArticleReviewEntries()[i]!.fixture;
    const assembly = await assembleArticleRevision({
      article: f.article,
      body: f.body,
      binding: f.binding,
      snapshot: { articles: [f.article], organizations: [], cases: [], events: [], terms: [] },
    });
    assert.equal(assembly.valid, true);
    assert.equal(assembly.value.assemblyId, f.review.assemblyId);
    const readiness = assessArticleReadiness(assembly.value, f.review);
    assert.equal(readiness.state, "review-required");
    assert.equal(readiness.diagnostics.length, exp.findings);
    assert.equal("authorization" in f.article.revision, false);
    for (const exposure of ["standard", "presentation"] as const)
      assert.equal(
        evaluatePublication({
          revision: f.article.revision,
          channel: "public",
          exposure,
          now: context.now,
        }).outcome,
        "denied",
      );
  });
  test(`${exp.id}: shared detail renders one H1, real body, local cover and safe review notes`, async () => {
    const entry = listArticleReviewEntries()[i]!;
    const result = await loadArticleReview(entry.reviewSlug, context);
    assert.equal(result.ok, true);
    const html = renderToStaticMarkup(h(ArticleReviewPage, { article: result.value }));
    assert.equal((html.match(/<h1\b/g) ?? []).length, 1);
    assert.ok(html.includes(exp.title));
    assert.equal(result.value.document.blocks.length, exp.blocks);
    assert.equal((html.match(/class="mm-document-review-note"/g) ?? []).length, exp.images);
    assert.equal((html.match(/<img\b/g) ?? []).length, 1);
    assert.doesNotMatch(
      html,
      /<img[^>]+src="https?:|srcSet=|<iframe|<script|rel="author"|cliente atual|Cliente ZF|Cliente Foton/,
    );
    assert.match(html, /href="\/releases">Voltar aos releases/);
    const diagnostics = inspectEditorialRendering(result.value.document, () => null);
    assert.equal(diagnostics.filter((d) => d.code === "IMAGE_ALT_EMPTY").length, exp.images);
    assert.equal(diagnostics.filter((d) => d.code === "MEDIA_UNAVAILABLE").length, exp.images);
    for (const block of result.value.document.blocks) {
      if (block.type !== "image") continue;
      assert.equal(block.media.alt, "");
      assert.ok(block.media.caption.length > 0);
    }
    assert.equal((html.match(/<figcaption>/g) ?? []).length, exp.images);
  });
}
test("reads return detached fixtures; mutation cannot change the retained binding or document", async () => {
  const entries = listArticleReviewEntries();
  const original = structuredClone(entries[0]!);
  entries[0]!.fixture.body.document.blocks.length = 0;
  entries[0]!.fixture.binding.bodyFingerprint = "0".repeat(64);
  assert.deepEqual(listArticleReviewEntries()[0], original);
  assert.equal((await loadArticleReview(original.reviewSlug, context)).ok, true);
});
test("unknown and prototype-like review slugs are not found", async () => {
  for (const slug of ["unknown", "__proto__", "constructor", "11340", ""]) {
    const result = await loadArticleReview(slug, context);
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.reason, "not-found");
  }
});
test("production context cannot load known details or index, including extra presentation flag", async () => {
  const denied = { ...context, development: false, VITE_PRESENTATION_MODE: true };
  for (const entry of listArticleReviewEntries())
    assert.equal((await loadArticleReview(entry.reviewSlug, denied)).ok, false);
  assert.equal((await loadReleasesReview(denied)).ok, false);
});
test("index composes three validated lightweight items, lead 16912, no bodies or full Articles", async () => {
  const result = await loadReleasesReview(context);
  assert.equal(result.ok, true);
  const items = [result.value.lead, ...result.value.secondary];
  assert.deepEqual(
    items.map((x) => x.title),
    expected.map((x) => x.title),
  );
  for (const item of items) {
    assert.equal("document" in item, false);
    assert.equal("article" in item, false);
    assert.equal("authorization" in item, false);
    assert.equal(item.review.status, "review-required");
    assert.equal(item.href, `/releases/${item.slug}`);
  }
});
test("index native outline and three substantial linked stories; no invented archive controls", async () => {
  const result = await loadReleasesReview(context);
  assert.equal(result.ok, true);
  const html = renderToStaticMarkup(h(ReleasesReviewPage, { releases: result.value }));
  assert.equal((html.match(/<h1>/g) ?? []).length, 1);
  assert.equal((html.match(/<h2>/g) ?? []).length, 3);
  assert.equal((html.match(/<article\b/g) ?? []).length, 3);
  assert.equal((html.match(/<img\b/g) ?? []).length, 3);
  assert.equal((html.match(/<a href="\/releases\//g) ?? []).length, 3);
  assert.equal((html.match(/Prévia de revisão/g) ?? []).length, 1);
  for (const e of expected) assert.ok(html.includes(e.title));
  assert.doesNotMatch(
    html,
    /<img[^>]+src="https?:|srcSet=|<input|<button|<form|<iframe|<script|cliente atual/i,
  );
  assert.equal(html, renderToStaticMarkup(h(ReleasesReviewPage, { releases: result.value })));
});
test("Foton detail remains byte-equivalent static markup to approved Slice 07", async () => {
  const result = await loadArticleReview(listArticleReviewEntries()[2]!.reviewSlug, context);
  assert.equal(result.ok, true);
  const html = renderToStaticMarkup(h(ArticleReviewPage, { article: result.value }));
  assert.equal(
    createHash("sha256").update(html).digest("hex"),
    "f8173958da663937ff837a40fa7ab772445a731c3cd6653b045d3049f7ff7647",
  );
});
// The CSS file itself is no longer whole-file hash-locked: the renderer
// graduation slice deliberately moved the review-only .mm-document-review-note
// rule into this stylesheet (from the generic editorial-document.css), which
// legitimately changes its bytes. What must stay true is narrower and still
// verified directly: that specific rule's selector/declaration, verbatim.
test("article-review.css still carries the exact review-note rule the page depends on", () => {
  const css = source("src/presentation/article-review/article-review.css");
  assert.ok(
    css.includes(
      ".mm-document .mm-document-review-note {\n  padding-block: 0.75em;\n  border-block: 1px solid currentColor;\n}",
    ),
  );
});
test("runtime review modules import no WordPress tooling/raw HTML or network client", () => {
  for (const path of [
    "registry.ts",
    "compose.ts",
    "ArticleReviewPage.ts",
    "ReleasesReviewPage.ts",
    "zf-fixtures.ts",
  ]) {
    const code = source(`src/presentation/article-review/${path}`);
    assert.doesNotMatch(
      code,
      /dangerouslySetInnerHTML|tools\/wordpress-probe|\bfetch\s*\(|rawHtml|<iframe|srcdoc/,
    );
  }
});
test("generic root-child route gates before import and translates unknown slug to notFound", () => {
  const code = source("src/routes/releases_.$slug.tsx");
  assert.match(code, /createFileRoute\("\/releases_\/\$slug"\)/);
  assert.equal(code.match(/if \(!import\.meta\.env\.DEV\) throw notFound\(\)/g)?.length, 1);
  assert.match(code, /result.reason === "not-found"/);
  assert.match(code, /noindex, nofollow, noarchive/);
  assert.doesNotMatch(code, /searchParams|rel:\s*"canonical"|fetch\(/);
});
test("index keeps canonical public archive and isolates DEV-only review import and stylesheet", () => {
  const code = source("src/routes/releases.tsx");
  assert.ok(
    code.indexOf("if (!import.meta.env.DEV) return { published, review: null }") <
      code.indexOf('import("../presentation/article-review/registry")'),
  );
  assert.match(code, /import.meta.env.DEV && releases/);
  assert.match(code, /<PublicArticleList items=\{releases\.published\} kind="release"/);
  assert.doesNotMatch(code, /ChapterInProgress/);
  assert.match(code, /links: import.meta.env.DEV \?/);
  assert.match(code, /VITE_PRESENTATION_MODE/);
  assert.doesNotMatch(code, /searchParams|fetch\(/);
});
