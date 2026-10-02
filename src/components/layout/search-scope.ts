export type SearchScope = "release" | "editorial" | "case" | "organization";

export type SearchScopeConfig = {
  scope: SearchScope;
  archivePath: string;
  triggerLabel: string;
  /** "Ver todos os resultados de X" — section-appropriate wording per the
   * product requirement. */
  allResultsLabel: string;
};

/**
 * Search exists only within these four archive sections (and their own
 * detail pages — "the search scope follows the current section", not just
 * the bare archive index route) — never as a global site search, and
 * never shown on any other public page. Shared by both the desktop Header
 * popover (HeaderSearch.tsx) and the mobile drawer field
 * (MobileSearchField.tsx) so scope detection and navigation targets are
 * identical in both places — "do not maintain a separate mobile search
 * implementation with different semantics".
 */
export const SEARCH_SCOPES: SearchScopeConfig[] = [
  {
    scope: "release",
    archivePath: "/releases",
    triggerLabel: "Buscar em Releases",
    allResultsLabel: "Ver todos os resultados de Releases",
  },
  {
    scope: "editorial",
    archivePath: "/blog",
    triggerLabel: "Buscar no Blog",
    allResultsLabel: "Ver todos os resultados do Blog",
  },
  {
    scope: "case",
    archivePath: "/cases",
    triggerLabel: "Buscar em Cases",
    allResultsLabel: "Ver todos os resultados de Cases",
  },
  {
    scope: "organization",
    archivePath: "/clientes",
    triggerLabel: "Buscar em Clientes",
    allResultsLabel: "Ver todos os resultados de Clientes",
  },
];

export function searchScopeForPathname(pathname: string): SearchScopeConfig | null {
  return (
    SEARCH_SCOPES.find(
      (s) => pathname === s.archivePath || pathname.startsWith(`${s.archivePath}/`),
    ) ?? null
  );
}
