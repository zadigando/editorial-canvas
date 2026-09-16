import assert from "node:assert/strict";
import { test } from "node:test";
import { buildSitemapXml, sitemapUrls, SITE_ROUTES } from "../src/seo/sitemap.ts";

test("Homepage and institutional pages are the only unconditionally sitemap-eligible stable routes", () => {
  // Clientes/Cases/Releases/Blog/Eventos are all data-aware (like Eventos
  // always was) and only appear via the runtime dynamic composer once each
  // has at least one currently-public item — see
  // tests/editorial-sitemap.test.ts for that behavior. /servicos
  // (Communication Services round) is a real static institutional page.
  assert.deepEqual(sitemapUrls(), [
    "https://mmeditorial.com.br/",
    "https://mmeditorial.com.br/quem-somos",
    "https://mmeditorial.com.br/servicos",
  ]);
});

test("DEV review routes are not sitemap candidates at all (never in SITE_ROUTES)", () => {
  const paths = SITE_ROUTES.map((route) => route.path);
  assert.ok(!paths.some((path) => path.includes("$slug") || path.includes("review")));
});

test("no duplicate URLs in the sitemap", () => {
  const urls = sitemapUrls();
  assert.equal(new Set(urls).size, urls.length);
});

test("every sitemap URL is absolute https and on the configured origin", () => {
  for (const url of sitemapUrls()) {
    assert.match(url, /^https:\/\/mmeditorial\.com\.br\//);
  }
});

test("sitemap XML is well-formed: one <urlset>, matching <url>/<loc> counts, valid declaration", () => {
  const xml = buildSitemapXml();
  assert.match(xml, /^<\?xml version="1\.0" encoding="UTF-8"\?>\n/);
  assert.equal((xml.match(/<urlset\b/g) ?? []).length, 1);
  assert.equal((xml.match(/<\/urlset>/g) ?? []).length, 1);
  const urlOpen = (xml.match(/<url>/g) ?? []).length;
  const urlClose = (xml.match(/<\/url>/g) ?? []).length;
  const locCount = (xml.match(/<loc>/g) ?? []).length;
  assert.equal(urlOpen, urlClose);
  assert.equal(urlOpen, locCount);
  assert.equal(urlOpen, sitemapUrls().length);
});

test("sitemap never emits a lastmod value (no fabricated freshness dates)", () => {
  assert.doesNotMatch(buildSitemapXml(), /<lastmod>/);
});

test("buildSitemapXml accepts an explicit URL list, for combining stable and dynamic entries", () => {
  const xml = buildSitemapXml([
    "https://mmeditorial.com.br/",
    "https://mmeditorial.com.br/clientes/acme",
  ]);
  assert.equal((xml.match(/<loc>/g) ?? []).length, 2);
  assert.match(xml, /<loc>https:\/\/mmeditorial\.com\.br\/clientes\/acme<\/loc>/);
});
