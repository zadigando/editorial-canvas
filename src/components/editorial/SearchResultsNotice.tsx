import { cn } from "../../lib/utils";

/**
 * Shared "you're looking at search results" chrome for the four scoped
 * public-search archives (Releases/Blog/Cases/Clientes) — reuses each
 * archive's own existing card/list visual language below it; this is only
 * the thin header strip + empty state + pagination, never a redesign of
 * the archive itself.
 */
export function SearchResultsNotice({
  query,
  total,
  clearHref,
}: {
  query: string;
  total: number;
  clearHref: string;
}) {
  return (
    <div className="mt-10 flex flex-wrap items-center justify-between gap-4 border-y border-rule py-4 md:mt-14">
      <p className="meta text-foreground">
        Resultados para "{query}" — {total} {total === 1 ? "resultado" : "resultados"}
      </p>
      <a href={clearHref} className="thread-hover-row text-sm font-semibold">
        Limpar busca <span aria-hidden>×</span>
      </a>
    </div>
  );
}

export function SearchEmptyState({ query }: { query: string }) {
  return (
    <div className="mt-16 border-y border-rule py-12 md:mt-24 md:py-16">
      <p className="chapter-marker text-brand-accent">Busca</p>
      <h2 className="display-md mt-3">Nenhum resultado encontrado</h2>
      <p className="mt-4 max-w-xl text-muted-foreground">
        Não encontramos conteúdo correspondente a "{query}". Tente outro termo.
      </p>
    </div>
  );
}

/** Builds a `?q=...&page=N` href against `basePath`, page 1 and an absent
 * query both omitted — the same canonical-URL discipline the Releases
 * archive already established for `page` alone (stripSearchParams({page:1,
 * q:""}) on the route side matches this exactly, so links generated here
 * are already the URL the route would normalize to). */
function searchHref(basePath: string, query: string, page: number) {
  const params = new URLSearchParams();
  if (query) params.set("q", query);
  if (page > 1) params.set("page", String(page));
  const qs = params.toString();
  return qs ? `${basePath}?${qs}` : basePath;
}

/** Generalized form of the Releases archive's own pagination component —
 * same restrained editorial treatment (real hrefs, orange-underline current
 * page, compact ellipsis-collapsed range), reused for any archive's search
 * results (and reusable for a future non-search paginated Blog/Cases/
 * Clientes, should that ever happen) instead of a second, Releases-only
 * implementation. */
export function ArchivePagination({
  basePath,
  query,
  page,
  totalPages,
  paginationRange,
  label,
}: {
  basePath: string;
  query: string;
  page: number;
  totalPages: number;
  paginationRange: (
    page: number,
    totalPages: number,
    siblingCount: number,
  ) => (number | "ellipsis")[];
  label: string;
}) {
  if (totalPages <= 1) return null;
  const href = (n: number) => searchHref(basePath, query, n);
  const List = ({ siblingCount, className }: { siblingCount: number; className: string }) => {
    const items = paginationRange(page, totalPages, siblingCount);
    return (
      <ol className={className}>
        {items.map((item, i) =>
          item === "ellipsis" ? (
            <li
              key={`ellipsis-${i}`}
              aria-hidden
              className="meta inline-flex h-8 min-w-8 items-end justify-center px-1 text-muted-foreground"
            >
              …
            </li>
          ) : (
            <li key={item}>
              <a
                href={href(item)}
                aria-current={item === page ? "page" : undefined}
                className={cn(
                  "meta inline-flex h-8 min-w-8 items-center justify-center border-b-2 border-transparent px-2 transition-colors",
                  item === page
                    ? "text-foreground"
                    : "text-muted-foreground hover:text-brand-accent",
                )}
                style={item === page ? { borderBottomColor: "var(--brand-accent)" } : undefined}
              >
                {item}
              </a>
            </li>
          ),
        )}
      </ol>
    );
  };
  return (
    <nav
      aria-label={label}
      className="mt-16 flex flex-wrap items-center justify-between gap-4 border-t border-foreground pt-8 md:mt-24 md:gap-6"
    >
      {page > 1 ? (
        <a href={href(page - 1)} className="thread-hover-row shrink-0 text-sm font-semibold">
          ← Anterior
        </a>
      ) : (
        <span aria-hidden className="shrink-0 text-sm font-semibold text-muted-foreground/40">
          ← Anterior
        </span>
      )}
      <List siblingCount={0} className="flex items-center gap-0.5 sm:hidden" />
      <List siblingCount={1} className="hidden flex-wrap items-center gap-1 sm:flex" />
      {page < totalPages ? (
        <a href={href(page + 1)} className="thread-hover-row shrink-0 text-sm font-semibold">
          Próxima →
        </a>
      ) : (
        <span aria-hidden className="shrink-0 text-sm font-semibold text-muted-foreground/40">
          Próxima →
        </span>
      )}
    </nav>
  );
}
