import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { parseFragment } from "parse5";
import { fotonReviewFixture } from "../src/presentation/article-review/foton-fixture.ts";
import {
  composeArticleReview,
  type ArticleReviewFixture,
} from "../src/presentation/article-review/compose.ts";
import { ArticleReviewPage } from "../src/presentation/article-review/ArticleReviewPage.ts";
import { evaluatePublication } from "../src/content/domain/evaluate-publication.ts";
import { contentFingerprint } from "../src/content/fingerprint.ts";

const context = { development: true, now: "2026-09-04T12:00:00Z" };
const headline = "Foton amplia rede em quase 130% e chega a 77 concessionárias no Brasil";
const routePath = "src/routes/releases_.$slug.tsx";
const source = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const fixture = (): ArticleReviewFixture => structuredClone(fotonReviewFixture);
async function view() {
  const result = await composeArticleReview(fixture(), context);
  assert.equal(result.ok, true);
  return result.value;
}
async function markup() {
  return renderToStaticMarkup(createElement(ArticleReviewPage, { article: await view() }));
}

test("review view model comes from exact approved assembly, not a standalone body", async () => {
  const value = await view();
  assert.equal(value.review.assemblyId, fotonReviewFixture.review.assemblyId);
  assert.equal(value.review.status, "review-required");
  assert.equal(
    await contentFingerprint(value.document),
    fotonReviewFixture.binding.bodyFingerprint,
  );
  assert.equal("revision" in value, false);
  assert.equal("authorization" in value, false);
});
test("mismatched body revision refuses composition", async () => {
  const value = fixture();
  value.body.identity.revisionId = "different-revision";
  const result = await composeArticleReview(value, context);
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.reason, "invalid-assembly");
});
test("changed body cannot inherit the fixed fixture binding", async () => {
  const value = fixture();
  value.body.document.blocks.push({ type: "horizontal-rule" });
  assert.equal((await composeArticleReview(value, context)).ok, false);
});
test("review fixture has no publication authorization", () => {
  assert.equal("authorization" in fotonReviewFixture.article.revision, false);
  assert.equal(fotonReviewFixture.purpose, "development-review");
});
test("both standard and presentation exposure remain denied publicly", () => {
  for (const exposure of ["standard", "presentation"] as const) {
    assert.equal(
      evaluatePublication({
        revision: fotonReviewFixture.article.revision,
        exposure,
        channel: "public",
        now: context.now,
      }).outcome,
      "denied",
    );
  }
});
test("non-development composition fails closed before assembly", async () => {
  const value = fixture();
  value.body.identity.revisionId = "invalid";
  assert.deepEqual(await composeArticleReview(value, { ...context, development: false }), {
    ok: false,
    reason: "review-unavailable",
    diagnostics: [],
  });
});
test("withdrawn revision cannot be delivered even for review", async () => {
  const value = fixture();
  value.article.revision.availability = "withdrawn";
  assert.equal((await composeArticleReview(value, context)).ok, false);
});
test("blocked review evidence cannot be waived by review delivery", async () => {
  const value = fixture();
  value.review.checks[0]!.state = "blocked";
  assert.equal((await composeArticleReview(value, context)).ok, false);
});
test("exactly one H1 is page-owned; body never emits H1", async () => {
  const html = await markup();
  assert.equal((html.match(/<h1\b/g) ?? []).length, 1);
  assert.match(html, /<h1 id="article-title">/);
  const body = html.slice(html.indexOf('class="mm-document"'));
  assert.doesNotMatch(body, /<h1\b/);
});
test("real Foton headline is preserved exactly", async () => {
  assert.equal((await view()).title, headline);
  assert.ok((await markup()).includes(headline));
});
test("original publication date is retained without display timezone drift", async () => {
  assert.deepEqual((await view()).date, {
    iso: "2026-09-01T19:04:00Z",
    label: "1 de setembro de 2026",
  });
  assert.match(
    await markup(),
    /<time dateTime="2026-09-01T19:04:00Z">1 de setembro de 2026<\/time>/,
  );
});
test("no fabricated author or current-client classification", async () => {
  const value = await view();
  assert.equal("byline" in value, false);
  assert.deepEqual(fotonReviewFixture.article.organizationRefs, []);
  assert.equal(value.organizationLabel, "Foton");
  assert.doesNotMatch(await markup(), /Cliente Foton|cliente atual|rel="author"/i);
});
test("local cover and existing presentation alt are used, not a WordPress hotlink", async () => {
  const html = await markup();
  assert.match(html, /src="\/Caminhoes-Foton-Aumark-S-315-800x600.jpeg"/);
  assert.match(html, /alt="Fila de caminhões Foton Aumark em pátio de concessionária"/);
  assert.doesNotMatch(html, /<img[^>]+src="https?:/);
  const existing = source("src/cms/mock/presentation-posts.ts");
  assert.ok(existing.includes(fotonReviewFixture.display.cover.src));
  assert.ok(existing.includes(fotonReviewFixture.display.cover.alt));
});
test("cover stays outside the unchanged normalized body", async () => {
  const value = await view();
  assert.equal(value.document.blocks.length, 12);
  assert.equal(value.document.blocks.filter((block) => block.type === "image").length, 0);
  assert.equal((await markup()).match(/<img\b/g)?.length, 1);
});
test("page uses approved renderer; source list and emphasis remain semantic", async () => {
  assert.match(
    source("src/presentation/article-review/ArticleReviewPage.ts"),
    /h\(EditorialDocumentRenderer/,
  );
  const html = await markup();
  assert.equal((html.match(/<ul>/g) ?? []).length, 1);
  assert.equal((html.match(/<li>/g) ?? []).length, 3);
  assert.equal((html.match(/<strong>/g) ?? []).length, 4);
});
test("no raw HTML escape hatch or tooling import in review presentation", () => {
  for (const path of ["compose.ts", "ArticleReviewPage.ts", "foton-fixture.ts"]) {
    const code = source(`src/presentation/article-review/${path}`);
    assert.doesNotMatch(
      code,
      /dangerouslySetInnerHTML|tools\/wordpress-probe|<iframe|<script|rawHtml|rawTitle|title\.rendered/,
    );
    assert.doesNotMatch(code, /\bfetch\s*\(/);
  }
});
test("route performs no WordPress request; fixture import follows DEV gate", () => {
  const code = source(routePath);
  assert.doesNotMatch(code, /\bfetch\s*\(|wordpress-probe|mmeditorial\.com\.br/);
  assert.equal(code.match(/if \(!import\.meta\.env\.DEV\) throw notFound\(\)/g)?.length, 1);
  assert.ok(
    code.indexOf("if (!import.meta.env.DEV)") <
      code.indexOf('import("../presentation/article-review/registry")'),
  );
  assert.doesNotMatch(code, /searchParams|localStorage/);
});
test("review URL is noindex and does not emit a competing canonical", () => {
  const code = source(routePath);
  assert.match(code, /noindex, nofollow, noarchive/);
  assert.doesNotMatch(code, /rel:\s*"canonical"/);
});
test("legacy source path remains independent of the review route", async () => {
  const value = await view();
  assert.equal(
    value.legacyPath,
    "/foton-amplia-rede-em-quase-130-e-chega-a-77-concessionarias-no-brasil/",
  );
  assert.equal(value.legacySourceUrl, `https://mmeditorial.com.br${value.legacyPath}`);
  assert.match(await markup(), /Voltar aos releases/);
});
test("mobile-safe native landmark structure, no additional header/footer shell", async () => {
  const html = await markup();
  const errors: string[] = [];
  parseFragment(html, { onParseError: (error) => errors.push(error.code) });
  assert.deepEqual(errors, []);
  assert.equal(html.match(/<main\b/g)?.length, 1);
  assert.equal(html.match(/<article\b/g)?.length, 1);
  assert.doesNotMatch(html, /<table|style=|<iframe/);
  const css = source("src/presentation/article-review/article-review.css");
  assert.match(css, /max-width: 767px/);
  assert.match(css, /height: auto/);
});
test("root owns unchanged Header/Footer; canonical archive remains separate from DEV review", () => {
  const root = source("src/routes/__root.tsx");
  assert.match(root, /<Header \/>/);
  assert.match(root, /<Footer \/>/);
  const archive = source("src/routes/releases.tsx");
  assert.match(archive, /PublicArticleList/);
  assert.doesNotMatch(archive, /ChapterInProgress/);
  assert.doesNotMatch(archive, /Outlet/);
  assert.match(archive, /if \(!import\.meta\.env\.DEV\) return \{ published, review: null \}/);
  assert.match(archive, /import\.meta\.env\.DEV && releases\.review/);
  for (const path of [
    "src/routes/index.tsx",
    "src/components/layout/Header.tsx",
    "src/components/layout/Footer.tsx",
    "src/config/site.ts",
  ]) {
    assert.doesNotMatch(source(path), /article-review|foton-fixture|releases\/foton-amplia/);
  }
});
test("document CSS is opt-in at review route, not imported by Home", () => {
  assert.match(source(routePath), /editorial-document\.css\?url/);
  assert.doesNotMatch(source("src/routes/index.tsx"), /editorial-document\.css/);
});
test("SSR output is deterministic and requires no browser or network", async () => {
  assert.equal(await markup(), await markup());
  const code = source("src/presentation/article-review/ArticleReviewPage.ts");
  assert.doesNotMatch(code, /window\.|document\.|useEffect|fetch\(/);
});
