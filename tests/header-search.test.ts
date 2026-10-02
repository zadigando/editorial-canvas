import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { searchScopeForPathname, SEARCH_SCOPES } from "../src/components/layout/search-scope.ts";

const source = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

// ---------------------------------------------------------------------------
// ROUTING/STATE — scope resolution is plain TS, real unit tests (not
// source-string assertions) — this is the one piece of the scoped public
// search UI that isn't JSX, so it's directly importable/testable.
// ---------------------------------------------------------------------------

test("search scope resolves to exactly the four approved sections — never a global/fifth scope", () => {
  assert.equal(SEARCH_SCOPES.length, 4);
  assert.deepEqual(
    SEARCH_SCOPES.map((s) => s.scope).sort(),
    ["case", "editorial", "organization", "release"].sort(),
  );
});

test("search scope is present on each archive's own index path and its detail pages (same section), absent everywhere else (Home, Quem Somos, Serviços, admin, etc.)", () => {
  assert.equal(searchScopeForPathname("/releases")?.scope, "release");
  assert.equal(searchScopeForPathname("/releases/algum-slug")?.scope, "release");
  assert.equal(searchScopeForPathname("/blog")?.scope, "editorial");
  assert.equal(searchScopeForPathname("/blog/algum-slug")?.scope, "editorial");
  assert.equal(searchScopeForPathname("/cases")?.scope, "case");
  assert.equal(searchScopeForPathname("/cases/algum-slug")?.scope, "case");
  assert.equal(searchScopeForPathname("/clientes")?.scope, "organization");
  assert.equal(searchScopeForPathname("/clientes/algum-slug")?.scope, "organization");

  assert.equal(searchScopeForPathname("/"), null);
  assert.equal(searchScopeForPathname("/quem-somos"), null);
  assert.equal(searchScopeForPathname("/servicos"), null);
  assert.equal(searchScopeForPathname("/eventos"), null);
  assert.equal(searchScopeForPathname("/admin"), null);
  // Never a prefix false-positive: "/releasesxyz" is not "/releases".
  assert.equal(searchScopeForPathname("/releasesxyz"), null);
  assert.equal(searchScopeForPathname("/blogpost"), null);
});

test("each scope carries section-appropriate 'Ver todos os resultados de X' wording — never one generic label reused across sections", () => {
  const labels = SEARCH_SCOPES.map((s) => s.allResultsLabel);
  assert.equal(new Set(labels).size, 4);
  assert.ok(labels.some((l) => /Releases/.test(l)));
  assert.ok(labels.some((l) => /Blog/.test(l)));
  assert.ok(labels.some((l) => /Cases/.test(l)));
  assert.ok(labels.some((l) => /Clientes/.test(l)));
});

// ---------------------------------------------------------------------------
// UI — HeaderSearch.tsx is real JSX (node:test cannot import/transform it —
// same established convention as ArticlePage.tsx/OrganizationPage.tsx's own
// tests): source-string assertions against the reachable component body.
// ---------------------------------------------------------------------------

test("HeaderSearch: Escape-close and focus-return are Radix Popover's own built-in behavior — no hand-rolled keydown/focus-trap code duplicating it", () => {
  const file = source("src/components/layout/HeaderSearch.tsx");
  assert.match(file, /from "@radix-ui\/react-popover"/);
  assert.match(file, /PopoverPrimitive\.Root/);
  // No custom Escape handler and no manual focus-restore call — both are
  // Radix Popover defaults (same discipline already established for
  // Sheet/Radix Dialog elsewhere in this codebase).
  assert.doesNotMatch(file, /key === "Escape"/);
  assert.doesNotMatch(file, /triggerRef\.current\?\.focus\(\)/);
});

test("HeaderSearch: desktop-only trigger (hidden below lg), real accessible name beyond the icon alone, aria-expanded/aria-controls/combobox semantics on the input", () => {
  const file = source("src/components/layout/HeaderSearch.tsx");
  const trigger = file.slice(
    file.indexOf("<PopoverPrimitive.Trigger"),
    file.indexOf("</PopoverPrimitive.Trigger>"),
  );
  assert.match(trigger, /hidden\b/);
  assert.match(trigger, /lg:inline-flex/);
  assert.match(trigger, /aria-label=\{config\.triggerLabel\}/);
  assert.match(file, /role="combobox"/);
  assert.match(file, /aria-controls=\{listboxId\}/);
  assert.match(file, /aria-autocomplete="list"/);
});

test("HeaderSearch: debounced, minimum-length-gated, never queries for an empty string, cancels stale in-flight requests via AbortController", () => {
  const file = source("src/components/layout/HeaderSearch.tsx");
  assert.match(file, /const DEBOUNCE_MS = 300;/);
  assert.match(file, /const MIN_QUERY_LENGTH = 2;/);
  assert.match(file, /trimmed\.length < MIN_QUERY_LENGTH/);
  assert.match(file, /new AbortController\(\)/);
  assert.match(file, /controller\.abort\(\)/);
  assert.match(file, /error\.name === "AbortError"/);
  // The effect's cleanup clears BOTH the pending debounce timer and the
  // abort — so a changed query never lets a stale timeout still fire.
  const effect = file.slice(
    file.indexOf("useEffect(() => {"),
    file.indexOf("if (!config) return null;"),
  );
  assert.match(effect, /clearTimeout\(timeout\);/);
});

test("HeaderSearch: loading/empty/error states are each distinct, mutually exclusive, and never a layout-jumping panel (reserved min-height on the results region)", () => {
  const file = source("src/components/layout/HeaderSearch.tsx");
  assert.match(file, />\s*Buscando…\s*</);
  assert.match(file, /Nenhum resultado encontrado\./);
  assert.match(file, /Não foi possível concluir a busca agora\./);
  assert.match(file, /min-h-\[3\.5rem\]/);
});

test("HeaderSearch: Enter navigates to the full q-backed archive results page; clear button appears only when text exists and refocuses the input", () => {
  const file = source("src/components/layout/HeaderSearch.tsx");
  assert.match(file, /event\.key === "Enter"/);
  assert.match(file, /function submit\(\)/);
  assert.match(file, /window\.location\.href = fullResultsHref;/);
  const clear = file.slice(file.indexOf("{query ? ("), file.indexOf("</button>"));
  assert.match(clear, /setQuery\(""\);/);
  assert.match(clear, /inputRef\.current\?\.focus\(\);/);
  assert.match(clear, /aria-label="Limpar busca"/);
});

test("HeaderSearch: 'Ver todos' footer action links to the scoped full-results page, only rendered while there's a non-blank query", () => {
  const file = source("src/components/layout/HeaderSearch.tsx");
  assert.match(file, /\{config\.allResultsLabel\}/);
  assert.match(file, /href=\{fullResultsHref\}/);
  const footer = file.slice(file.lastIndexOf("{query.trim() ? ("));
  assert.match(footer, /allResultsLabel/);
});

test("HeaderSearch: reuses the shared createNativeMediaResolver for thumbnails — never a second/invented media-URL scheme; never renders a placeholder image when no cover/logo exists", () => {
  const file = source("src/components/layout/HeaderSearch.tsx");
  assert.match(file, /from "\.\.\/\.\.\/rendering\/editorial-document\/resolve-native-media"/);
  assert.match(file, /createNativeMediaResolver\(item\.servingOrigin\)/);
  const thumb = file.slice(
    file.indexOf("function resultThumbnail"),
    file.indexOf("function resultSecondaryLabel"),
  );
  assert.match(thumb, /if \(!media \|\| !item\.servingOrigin\) return null;/);
});

test("Header.tsx: desktop actions cluster (HeaderSearch, Instagram, CTA) is lg:-only and in that order — never loose on mobile", () => {
  const file = source("src/components/layout/Header.tsx");

  const clusterStart = file.lastIndexOf("<div", file.indexOf("<HeaderSearch />"));
  const clusterOpenTag = file.slice(clusterStart, file.indexOf(">", clusterStart) + 1);
  // Hidden by default, revealed only at the lg breakpoint — the earlier bug
  // was this same cluster rendering unconditionally (visible on mobile too).
  assert.match(clusterOpenTag, /\bhidden\b/);
  assert.match(clusterOpenTag, /\blg:flex\b/);

  const cluster = file.slice(clusterStart, file.indexOf("<Sheet open={open}"));
  const searchIdx = cluster.indexOf("<HeaderSearch />");
  const instagramIdx = cluster.indexOf("<Instagram");
  const ctaIdx = cluster.indexOf("headerConversionCta.label");
  assert.ok(searchIdx >= 0 && instagramIdx > searchIdx && ctaIdx > instagramIdx);

  // No Instagram markup reachable before the lg:-gated cluster opens.
  assert.equal(file.indexOf("<Instagram"), instagramIdx + clusterStart);
});

test("Header.tsx: the mobile drawer includes MobileSearchField and Instagram — neither appears loose in the mobile header bar", () => {
  const file = source("src/components/layout/Header.tsx");
  assert.match(file, /<MobileSearchField onSubmit=\{\(\) => setOpen\(false\)\} \/>/);

  const sheetContent = file.slice(file.indexOf("<SheetContent"), file.indexOf("</Sheet>"));
  assert.match(sheetContent, /<Instagram\b/);

  // Only two Instagram icons in the whole header: the desktop cluster and
  // this mobile drawer entry — never a third, loose occurrence.
  const instagramOccurrences = file.split("<Instagram").length - 1;
  assert.equal(instagramOccurrences, 2);
});

test("MobileSearchField: renders nothing outside the four approved sections; submits via the same scope/archivePath resolution HeaderSearch uses (shared search-scope module, not a duplicated scope list)", () => {
  const file = source("src/components/layout/MobileSearchField.tsx");
  assert.match(file, /from "\.\/search-scope"/);
  assert.match(file, /if \(!config\) return null;/);
  assert.match(
    file,
    /window\.location\.href = `\$\{config\.archivePath\}\?q=\$\{encodeURIComponent\(trimmed\)\}`;/,
  );
  assert.doesNotMatch(file, /const SEARCH_SCOPES|const SCOPES =/);
});

test("MobileSearchField: never queries/navigates on a blank submission, and closes the drawer only on a genuine (non-blank) submit", () => {
  const file = source("src/components/layout/MobileSearchField.tsx");
  const handler = file.slice(file.indexOf("onSubmit={(event)"), file.indexOf("</form>"));
  assert.match(handler, /if \(!trimmed\) return;/);
  assert.match(handler, /onSubmit\(\);/);
});
