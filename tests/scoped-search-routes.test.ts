import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const source = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

// ---------------------------------------------------------------------------
// ROUTING/STATE — all four archive routes are real JSX/TanStack route
// files; node:test cannot import/transform them, so these are
// source-string assertions against each route file's own body (same
// established convention as releases-pagination.test.ts).
// ---------------------------------------------------------------------------

const ROUTE_FILES = {
  release: "src/routes/releases.tsx",
  editorial: "src/routes/blog.tsx",
  case: "src/routes/cases.tsx",
  organization: "src/routes/clientes.tsx",
} as const;

test("q is hard-capped (200 chars) and defaults to '' for non-string/absent input, identically on all four archive routes", () => {
  for (const [kind, path] of Object.entries(ROUTE_FILES)) {
    const route = source(path);
    assert.match(
      route,
      /q: normalizeQueryParam\(search\["q"\]\)/,
      `${kind}: route must normalize q`,
    );
    assert.match(
      route,
      /function normalizeQueryParam\(raw: unknown\): string \{\s*return typeof raw === "string" \? raw\.slice\(0, 200\) : "";\s*\}/,
      `${kind}: normalizeQueryParam must clamp to 200 and default to ""`,
    );
  }
});

test("All four archive routes (Releases/Blog/Cases/Clientes) share the identical out-of-range redirect shape for their paginated path, which is also what makes a stale page + a brand-new (shorter) q self-correct to page 1 without extra special-casing", () => {
  for (const path of Object.values(ROUTE_FILES)) {
    const route = source(path);
    assert.match(route, /totalPages > 0 && .*page > .*totalPages/);
    assert.match(route, /throw redirect\(/);
  }
});

test("All four archive routes canonicalize search state the same way: stripSearchParams clears both a page-1 and a blank q from the URL — no duplicate state competing between the Header trigger and the archive page itself", () => {
  for (const path of Object.values(ROUTE_FILES)) {
    const route = source(path);
    assert.match(route, /stripSearchParams\(\{ page: 1, q: "" \}\)/);
    assert.doesNotMatch(route, /useState\(/);
  }
});

test("Blog's plain (unsearched) archive stays a single unpaginated list, byte-for-byte unchanged — but its search-results path now gets real page-by-page pagination, the exact same shape Cases/Clientes already use (searchPage: null when there's no query, a real loadPublicArticlesSearchPage call + out-of-range redirect when there is)", () => {
  const route = source(ROUTE_FILES.editorial);
  assert.match(route, /page: normalizePage\(search\["page"\]\)/);
  assert.match(
    route,
    /if \(!query\) \{\s*const items = await loadPublicArticles\("editorial"\);\s*return \{ items, query, total: items\.length, searchPage: null \};\s*\}/,
  );
  assert.match(route, /loadPublicArticlesSearchPage\("editorial", query, deps\.page\)/);
});

test("Cases and Clientes routes call their own scoped search-page loader only when q is non-blank, and the plain (unpaginated/unsearched) loader otherwise — preserving existing archive behavior byte-for-byte when no q is present", () => {
  const casesRoute = source(ROUTE_FILES.case);
  assert.match(
    casesRoute,
    /if \(!query\) return \{ items: await loadPublicCases\(\), query, searchPage: null \};/,
  );
  assert.match(casesRoute, /loadPublicCasesSearchPage\(query, deps\.page\)/);

  const clientesRoute = source(ROUTE_FILES.organization);
  assert.match(
    clientesRoute,
    /if \(!query\) return \{ items: await loadPublicOrganizations\(\), query, searchPage: null \};/,
  );
  assert.match(clientesRoute, /loadPublicOrganizationsSearchPage\(query, deps\.page\)/);
});

test("All four archive heads pass hasQuery through to their SEO helper — a search-result URL is noindex regardless of which archive it's on", () => {
  for (const [kind, path] of Object.entries(ROUTE_FILES)) {
    const route = source(path);
    assert.match(route, /Boolean\(loaderData\?\.query\)/, `${kind}: head() must pass hasQuery`);
  }
});

// ---------------------------------------------------------------------------
// PERFORMANCE — the Header preview must never fall back to an unbounded
// full-list fetch; it always goes through the scoped, bounded
// /api/public-search endpoint with an explicit q.
// ---------------------------------------------------------------------------

test("HeaderSearch never calls the unbounded /api/public-articles, /api/public-cases or /api/public-organizations list endpoints — only the bounded, ranked /api/public-search", () => {
  const file = source("src/components/layout/HeaderSearch.tsx");
  assert.match(file, /\/api\/public-search\?scope=/);
  assert.doesNotMatch(
    file,
    /\/api\/public-articles|\/api\/public-cases|\/api\/public-organizations/,
  );
});
