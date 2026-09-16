import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { EditorialDocument } from "../src/content/domain/document.ts";
import { ArticleContent } from "../src/rendering/article/ArticleContent.ts";
import { createNativeMediaResolver } from "../src/rendering/editorial-document/resolve-native-media.ts";
import type { PublicArticle, PublicArticleItem } from "../src/public-editorial/contracts.ts";
import { publicArchiveHead } from "../src/public-editorial/seo.ts";
import { publicArticle, publicArticles } from "../src/server/editorial/public.ts";
import {
  createEditorialServices,
  runWithEditorialRuntimeEnv,
} from "../src/server/editorial/runtime/index.ts";
import { withEphemeralLocalD1 } from "./helpers/local-d1.ts";

const source = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

const textDocument: EditorialDocument = {
  version: 2,
  blocks: [{ type: "paragraph", content: [{ type: "text", text: "Texto publicado." }] }],
};

const metadata = (title: string) => ({
  title,
  summary: `Resumo de ${title}`,
  organizationRefs: [],
  caseIds: [],
  eventIds: [],
  taxonomyRefs: [],
});

test("canonical public archives separate Release and Blog, order publication causally and hide draft/withdrawn content", async () => {
  const local = await withEphemeralLocalD1();
  try {
    const services = createEditorialServices(local.db);
    const create = (id: string, kind: "release" | "editorial") =>
      services.drafts.create({
        contentId: id,
        kind,
        metadata: metadata(id),
        document: textDocument,
        now: "2026-09-01T12:00:00Z",
      });
    await create("release-antigo", "release");
    await create("release-recente", "release");
    await create("release-retirado", "release");
    await create("release-rascunho", "release");
    await create("artigo-blog", "editorial");
    await services.lifecycle.publish("release-antigo", 1, "qa", "2026-09-02T12:00:00Z");
    await services.lifecycle.publish("release-recente", 1, "qa", "2026-09-03T12:00:00Z");
    await services.lifecycle.publish("release-retirado", 1, "qa", "2026-09-04T12:00:00Z");
    await services.lifecycle.withdraw("release-retirado", 1, "qa", "2026-09-05T12:00:00Z");
    await services.lifecycle.publish("artigo-blog", 1, "qa", "2026-09-06T12:00:00Z");

    const run = <T>(fn: () => T) =>
      runWithEditorialRuntimeEnv(
        { EDITORIAL_DB: local.db },
        fn,
        new Request("https://site-atual.example/"),
      );
    assert.deepEqual(
      (await run(() => publicArticles("release"))).map((item) => item.path),
      ["/releases/release-recente", "/releases/release-antigo"],
    );
    assert.deepEqual(
      (await run(() => publicArticles("editorial"))).map((item) => item.path),
      ["/blog/artigo-blog"],
    );
    assert.equal(await run(() => publicArticle("/releases/release-rascunho")), null);
    assert.equal(await run(() => publicArticle("/releases/release-retirado")), null);
    assert.equal(await run(() => publicArticle("/releases/artigo-blog")), null);
    assert.equal((await run(() => publicArticle("/blog/artigo-blog")))?.title, "artigo-blog");
  } finally {
    await local.close();
  }
});

const nativeId = `native-image:${"a".repeat(64)}`;
const cover = {
  mediaId: nativeId,
  alt: "Equipe da MM durante uma entrevista",
  sourceDimensions: { width: 1200, height: 800 },
};
const item = (overrides: Partial<PublicArticleItem> = {}): PublicArticleItem => ({
  path: "/releases/comunicacao-em-movimento",
  kind: "release",
  title: "Comunicação em movimento",
  summary: "Uma pauta construída com contexto e clareza.",
  cover,
  servingOrigin: "https://site-atual.example",
  publishedAt: "2026-09-10T12:00:00Z",
  updatedAt: "2026-09-10T12:00:00Z",
  ...overrides,
});

test("Release archive implements dated cover and no-cover rows without a parallel data source", () => {
  const code = source("src/public-editorial/ArticlePage.tsx");
  assert.match(code, /function ReleaseArchive/);
  assert.match(code, /PublicationDate value=\{item\.publishedAt\}/);
  assert.match(code, /alt=\{item\.cover\.alt\}/);
  assert.match(code, /!cover && "lg:col-span-2/);
  assert.match(code, /href=\{item\.path\}/);
  assert.doesNotMatch(code, /article_drafts|publication_head|fetch\(/);
});

test("Blog archive has an editorial lead, preserves no-cover stories and has a real empty state", () => {
  const code = source("src/public-editorial/ArticlePage.tsx");
  assert.match(code, /function BlogStory/);
  assert.match(code, /function BlogArchive/);
  assert.match(code, /lead \? <BlogStory item=\{lead\} lead/);
  assert.match(code, /Continuar lendo/);
  assert.match(code, /Ainda não há releases publicados/);
  assert.match(code, /Ainda não há artigos publicados no blog/);
  assert.doesNotMatch(code, /ChapterInProgress|Em construção/);
});

test("shared Article detail renders publication context, cover and canonical long-form blocks", () => {
  const article: PublicArticle = {
    ...item(),
    relatedCases: [],
    byline: { kind: "person", name: "Redação MM" },
    document: {
      version: 2,
      blocks: [
        { type: "heading", level: 2, content: [{ type: "text", text: "Contexto" }] },
        {
          type: "paragraph",
          content: [
            { type: "strong", children: [{ type: "text", text: "Informação" }] },
            { type: "text", text: " com " },
            {
              type: "link",
              href: "https://example.com/prova",
              children: [{ type: "text", text: "fonte" }],
            },
          ],
        },
        { type: "blockquote", paragraphs: [[{ type: "text", text: "Uma citação editorial." }]] },
        {
          type: "image",
          media: {
            role: "body",
            source: "native",
            mediaId: nativeId,
            alt: "Bastidor da produção",
            caption: [{ type: "text", text: "Registro da equipe em ação." }],
            sourceDimensions: { width: 1200, height: 800 },
          },
        },
      ],
    },
  };
  const html = renderToStaticMarkup(
    createElement(ArticleContent, {
      title: article.title,
      summary: article.summary,
      byline: article.byline,
      publishedAt: article.publishedAt,
      cover: article.cover ?? null,
      document: article.document,
      mediaResolver: createNativeMediaResolver(article.servingOrigin!),
      renderUnavailableMedia: () => "Imagem indisponível",
    }),
  );
  assert.equal(html.match(/<h1/g)?.length, 1);
  assert.match(html, /<time dateTime="2026-09-10T12:00:00Z"[^>]*>10 de setembro de 2026<\/time>/);
  assert.match(html, /Por Redação MM/);
  assert.match(html, /alt="Equipe da MM durante uma entrevista"/);
  assert.match(html, /alt="Bastidor da produção"/);
  assert.match(html, /<figcaption>Registro da equipe em ação.<\/figcaption>/);
  assert.match(html, /<h2>Contexto<\/h2>/);
  assert.match(html, /<blockquote>/);
  assert.match(html, /href="https:\/\/example.com\/prova"/);
  assert.match(source("src/public-editorial/ArticlePage.tsx"), /Voltar para \{copy\.title\}/);
});

// ---------------------------------------------------------------------------
// Client feedback (Marcel): Blog article detail titles read smaller than
// Release detail titles — a scoped ArticleContent prop, never a global
// typography change (see ArticleContent.ts/ArticlePage.tsx).
// ---------------------------------------------------------------------------

test("ArticleContent: Blog (editorial) detail renders the smaller compact H1 scale; Release keeps the original scale", () => {
  const renderTitle = (kind: "release" | "editorial") => {
    const article: PublicArticle = { ...item({ kind }), relatedCases: [], byline: null };
    return renderToStaticMarkup(
      createElement(ArticleContent, {
        title: article.title,
        summary: article.summary,
        byline: article.byline,
        publishedAt: article.publishedAt,
        cover: null,
        compactTitle: article.kind === "editorial",
        document: textDocument,
        mediaResolver: () => null,
        renderUnavailableMedia: () => "Imagem indisponível",
      }),
    );
  };
  const releaseHtml = renderTitle("release");
  const blogHtml = renderTitle("editorial");
  assert.match(releaseHtml, /<h1[^>]*class="[^"]*clamp\(2\.5rem,7vw,6\.5rem\)[^"]*"/);
  assert.doesNotMatch(releaseHtml, /clamp\(2\.25rem,5vw,4\.75rem\)/);
  assert.match(blogHtml, /<h1[^>]*class="[^"]*clamp\(2\.25rem,5vw,4\.75rem\)[^"]*"/);
  assert.doesNotMatch(blogHtml, /clamp\(2\.5rem,7vw,6\.5rem\)/);
});

test("ArticlePage/admin preview wire compactTitle from the article's real kind, never a hardcoded value", () => {
  assert.match(
    source("src/public-editorial/ArticlePage.tsx"),
    /compactTitle=\{article\.kind === "editorial"\}/,
  );
  assert.match(
    source("src/routes/admin.previa.$contentId.tsx"),
    /compactTitle=\{result\.data\.kind === "editorial"\}/,
  );
});

// ---------------------------------------------------------------------------
// Blog visual microfix: smaller detail cover (Blog only), tighter archive
// card title line-height (Blog only) — see ArticleContent.ts/ArticlePage.tsx.
// ---------------------------------------------------------------------------

test("ArticleContent: Blog detail cover is constrained to max-w-[880px] and centered; Release cover keeps its current full-width treatment", () => {
  const renderCover = (kind: "release" | "editorial") => {
    const article: PublicArticle = {
      ...item({ kind }),
      relatedCases: [],
      byline: null,
      cover,
    };
    return renderToStaticMarkup(
      createElement(ArticleContent, {
        title: article.title,
        summary: article.summary,
        byline: article.byline,
        publishedAt: article.publishedAt,
        cover: article.cover ?? null,
        compactTitle: article.kind === "editorial",
        document: textDocument,
        mediaResolver: createNativeMediaResolver(article.servingOrigin!),
        renderUnavailableMedia: () => "Imagem indisponível",
      }),
    );
  };
  const releaseHtml = renderCover("release");
  const blogHtml = renderCover("editorial");
  const figureClass = (html: string) => html.match(/<figure class="([^"]*)"/)?.[1] ?? "";
  assert.doesNotMatch(figureClass(releaseHtml), /max-w-\[880px\]/);
  assert.match(figureClass(blogHtml), /mx-auto/);
  assert.match(figureClass(blogHtml), /max-w-\[880px\]/);
  // Both still render the same img markup — no aspect-ratio/height change.
  assert.match(blogHtml, /<img[^>]*class="h-auto w-full object-cover"/);
  assert.match(releaseHtml, /<img[^>]*class="h-auto w-full object-cover"/);
});

test("ArticleContent: Blog H1 scale/leading are unchanged by the cover-width microfix", () => {
  const html = renderToStaticMarkup(
    createElement(ArticleContent, {
      title: "Título de teste",
      summary: "",
      byline: null,
      cover: null,
      compactTitle: true,
      document: textDocument,
      mediaResolver: () => null,
      renderUnavailableMedia: () => "Imagem indisponível",
    }),
  );
  assert.match(
    html,
    /<h1[^>]*class="[^"]*font-display font-medium leading-\[0\.98\] tracking-\[-0\.04em\] text-balance text-\[clamp\(2\.25rem,5vw,4\.75rem\)\][^"]*"/,
  );
});

test("Blog archive card titles use the tighter leading-[0.92]; Release archive titles keep leading-[1.06]", () => {
  const code = source("src/public-editorial/ArticlePage.tsx");
  const blogH2 = code.slice(
    code.indexOf("function BlogStory"),
    code.indexOf("function BlogArchive"),
  );
  assert.match(blogH2, /text-\[clamp\(2rem,4vw,4\.5rem\)\]\/\[0\.92\]/);
  assert.match(blogH2, /text-\[clamp\(1\.6rem,2\.7vw,2\.5rem\)\]\/\[0\.92\]/);
  assert.doesNotMatch(blogH2, /leading-\[1\.08\]/);
  const releaseH2 = code.slice(
    code.indexOf("function ReleaseArchive"),
    code.indexOf("function BlogStory"),
  );
  assert.match(releaseH2, /leading-\[1\.06\]/);
});

test("archive SEO is canonical in production and preserves presentation/staging review gates", () => {
  const release = publicArchiveHead(
    "release",
    { staging: false, presentation: false, development: false },
    true,
  );
  assert.ok(
    release.links.some((link) => link.rel === "canonical" && link.href.endsWith("/releases")),
  );
  assert.ok(
    release.meta.some(
      (meta) => "name" in meta && meta.name === "robots" && meta.content.startsWith("index"),
    ),
  );
  const staging = publicArchiveHead(
    "editorial",
    { staging: true, presentation: false, development: false },
    true,
  );
  assert.ok(
    staging.meta.some(
      (meta) => "name" in meta && meta.name === "robots" && meta.content === "noindex, nofollow",
    ),
  );
  assert.ok(staging.links.some((link) => link.rel === "canonical" && link.href.endsWith("/blog")));
  for (const gated of [
    publicArchiveHead("release", { staging: false, presentation: true, development: false }, true),
    publicArchiveHead("release", { staging: false, presentation: false, development: true }, true),
  ])
    assert.equal(
      gated.links.some((link) => link.rel === "canonical"),
      false,
    );
});

test("Releases/Blog archive SEO is honestly noindex in real production when the archive has zero currently-public items, mirroring Eventos", () => {
  for (const kind of ["release", "editorial"] as const) {
    const empty = publicArchiveHead(
      kind,
      { staging: false, presentation: false, development: false },
      false,
    );
    assert.equal(
      empty.links.some((link) => link.rel === "canonical"),
      false,
      "an empty archive must not publish a canonical URL",
    );
    assert.ok(
      empty.meta.some(
        (meta) => "name" in meta && meta.name === "robots" && meta.content === "noindex, follow",
      ),
      "an empty archive must be PUBLIC_NOINDEX in real production",
    );
    const populated = publicArchiveHead(
      kind,
      { staging: false, presentation: false, development: false },
      true,
    );
    assert.ok(
      populated.links.some((link) => link.rel === "canonical"),
      "a populated archive keeps its canonical URL in real production",
    );
    // Staging isolation still forces noindex regardless of content.
    const staging = publicArchiveHead(
      kind,
      { staging: true, presentation: false, development: false },
      true,
    );
    assert.ok(
      staging.meta.some(
        (meta) => "name" in meta && meta.name === "robots" && meta.content === "noindex, nofollow",
      ),
    );
    // Presentation review gating still forces noindex regardless of content.
    const presentation = publicArchiveHead(
      kind,
      { staging: false, presentation: true, development: false },
      true,
    );
    assert.equal(
      presentation.links.some((link) => link.rel === "canonical"),
      false,
    );
  }
});
