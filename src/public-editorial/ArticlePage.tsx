import { ArticleContent } from "../rendering/article/ArticleContent";
import type { PublicArticle, PublicArticleItem } from "./contracts";
import { ThreadRule } from "../components/editorial/EditorialThread";
import { createNativeMediaResolver } from "../rendering/editorial-document/resolve-native-media";
import { formatDate, publicArticleDate } from "../lib/format";
import { cn } from "../lib/utils";
import { RelatedCases } from "./RelatedCases";
import { paginationRange } from "./pagination-range";
import {
  ArchivePagination,
  SearchResultsNotice,
} from "../components/editorial/SearchResultsNotice";

const archiveCopy = {
  release: {
    index: "03",
    label: "Newsroom",
    title: "Releases",
    intro:
      "Notícias, comunicados e pautas produzidas com rigor jornalístico para conquistar espaço e relevância na imprensa.",
    empty: "Ainda não há releases publicados.",
  },
  editorial: {
    index: "05",
    label: "Pensamento",
    title: "Blog",
    intro:
      "Perspectivas sobre comunicação, reputação, imprensa e as transformações que impactam marcas e negócios.",
    empty: "Ainda não há artigos publicados no blog.",
  },
} as const;

function resolvedCover(item: PublicArticleItem) {
  if (!item.cover || !item.servingOrigin) return null;
  return (
    createNativeMediaResolver(item.servingOrigin)({
      role: "body",
      source: "native",
      mediaId: item.cover.mediaId,
      alt: item.cover.alt,
      caption: [],
      sourceDimensions: item.cover.sourceDimensions,
    })?.src ?? null
  );
}

function PublicationDate({ value }: { value: string }) {
  const label = formatDate(value);
  return label ? <time dateTime={value}>{label}</time> : null;
}

export function PublicArticlePage({ article }: { article: PublicArticle }) {
  const copy = archiveCopy[article.kind];
  const mediaResolver = article.servingOrigin
    ? createNativeMediaResolver(article.servingOrigin)
    : () => null;
  return (
    <main className="shell pb-20 pt-10 md:pb-28 md:pt-16">
      <div className="mx-auto max-w-[1180px]">
        <ThreadRule index={copy.index} label={copy.label} />
        <nav aria-label="Navegação do artigo" className="mt-6 md:mt-8">
          <a
            href={article.kind === "release" ? "/releases" : "/blog"}
            className="group inline-flex items-center gap-2 text-sm font-medium underline decoration-rule underline-offset-4 transition-colors hover:text-brand-accent"
          >
            <span aria-hidden className="transition-transform group-hover:-translate-x-1">
              ←
            </span>
            Voltar para {copy.title}
          </a>
        </nav>
        <ArticleContent
          title={article.title}
          summary={article.summary}
          byline={article.byline}
          publishedAt={article.publishedAt}
          editorialDate={article.editorialDate}
          cover={article.cover ?? null}
          document={article.document}
          mediaResolver={mediaResolver}
          renderUnavailableMedia={() => (
            <p className="border border-rule p-4 text-sm">Imagem indisponível.</p>
          )}
        />
        <RelatedCases items={article.relatedCases} />
      </div>
    </main>
  );
}

function ArchiveHeader({ kind }: { kind: "release" | "editorial" }) {
  const copy = archiveCopy[kind];
  return (
    <header>
      <ThreadRule index={copy.index} label={copy.label} />
      <div className="editorial-grid mt-8 items-end md:mt-12">
        <h1 className="display-xl col-span-4 md:col-span-6 lg:col-span-8">{copy.title}</h1>
        <p className="lede col-span-4 max-w-xl text-muted-foreground md:col-span-4 lg:col-span-4">
          {copy.intro}
        </p>
      </div>
    </header>
  );
}

function EmptyArchive({
  kind,
  query,
}: {
  kind: "release" | "editorial";
  query?: string | undefined;
}) {
  const copy = archiveCopy[kind];
  // A search with zero matches gets its own, distinct copy — never the
  // "arquivo sendo preparado" message, which would misleadingly suggest
  // the whole archive is empty rather than just this search term.
  const heading = query ? "Nenhum resultado encontrado" : copy.empty;
  const body = query
    ? `Não encontramos conteúdo correspondente a "${query}". Tente outro termo.`
    : "Novos conteúdos aparecem aqui depois de publicados pela equipe da MM Editorial.";
  return (
    <div className="editorial-grid mt-16 border-y border-rule py-12 md:mt-24 md:py-16">
      <p className="chapter-marker col-span-4 text-brand-accent md:col-span-2">Arquivo editorial</p>
      <div className="col-span-4 md:col-span-4 lg:col-span-6">
        <h2 className="display-md">{heading}</h2>
        <p className="body-text mt-4 max-w-xl text-muted-foreground">{body}</p>
      </div>
    </div>
  );
}

function ReleaseArchive({ items, startIndex }: { items: PublicArticleItem[]; startIndex: number }) {
  return (
    <ol className="mt-16 border-t border-foreground md:mt-24">
      {items.map((item, index) => {
        const cover = resolvedCover(item);
        return (
          <li key={item.path} className="border-b border-rule py-8 md:py-10">
            <article className="grid gap-x-8 gap-y-6 md:grid-cols-[5rem_minmax(0,1fr)] lg:grid-cols-[6rem_minmax(0,1fr)_minmax(260px,30vw)]">
              <div className="flex items-baseline justify-between gap-4 md:block">
                <span className="chapter-number text-brand-accent">
                  {String(startIndex + index + 1).padStart(2, "0")}
                </span>
                <p className="meta mt-3 md:mt-5">
                  <PublicationDate value={publicArticleDate(item)} />
                </p>
              </div>
              <div className={cn("min-w-0", !cover && "lg:col-span-2 lg:max-w-4xl")}>
                <p className="meta text-brand-accent">Release</p>
                <h2 className="mt-3 font-display text-[clamp(1.75rem,3vw,3.25rem)] font-medium leading-[1.06] tracking-[-0.03em] text-balance">
                  <a
                    href={item.path}
                    className="underline decoration-transparent underline-offset-8 transition-colors hover:text-brand-accent hover:decoration-current"
                  >
                    {item.title}
                  </a>
                </h2>
                {item.summary ? (
                  <p className="body-text mt-5 max-w-3xl text-muted-foreground">{item.summary}</p>
                ) : null}
                <a
                  href={item.path}
                  className="thread-hover-row mt-7 inline-flex items-baseline gap-2 pb-1 text-sm font-semibold"
                  aria-label={`Ler release: ${item.title}`}
                >
                  Ler release <span aria-hidden>→</span>
                </a>
              </div>
              {cover && item.cover ? (
                <figure className="overflow-hidden md:col-start-2 lg:col-start-3 lg:row-start-1">
                  <img
                    src={cover}
                    alt={item.cover.alt}
                    width={item.cover.sourceDimensions.width}
                    height={item.cover.sourceDimensions.height}
                    loading="lazy"
                    decoding="async"
                    className="aspect-[8/5] h-full max-h-[320px] w-full object-cover transition-transform duration-500 hover:scale-[1.025]"
                  />
                </figure>
              ) : null}
            </article>
          </li>
        );
      })}
    </ol>
  );
}

/** Restrained editorial pagination — real hrefs (SSR/keyboard/back-forward
 * all work natively, same as every other link in this file), current page
 * distinguished the same way the header's active nav item already is (an
 * orange underline, not a filled/rounded SaaS pill — see Header.tsx's own
 * activeProps comment). Page 1 always links to the clean `/releases`, never
 * `/releases?page=1`. Absent entirely when there is only one page.
 *
 * Compact by construction: paginationRange() collapses everything beyond a
 * small window around the current page (plus page 1 and the last page)
 * into non-interactive ellipses, so this never renders one <li> per page —
 * with ~1281 Releases that would otherwise be dozens of buttons wide enough
 * to break layout. Two ranges are computed — a wider one for desktop, a
 * tighter one (no siblings, just first/current/last) for narrow viewports —
 * and CSS visibility switches between them at the `sm` breakpoint; both are
 * still real server-rendered links either way, never a client-side reflow. */
function ReleasesPaginationList({
  page,
  totalPages,
  href,
  siblingCount,
  className,
}: {
  page: number;
  totalPages: number;
  href: (n: number) => string;
  siblingCount: number;
  className: string;
}) {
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
                item === page ? "text-foreground" : "text-muted-foreground hover:text-brand-accent",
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
}

function ReleasesPagination({ page, totalPages }: { page: number; totalPages: number }) {
  if (totalPages <= 1) return null;
  const href = (n: number) => (n === 1 ? "/releases" : `/releases?page=${n}`);
  return (
    <nav
      aria-label="Paginação do arquivo de releases"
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
      <ReleasesPaginationList
        page={page}
        totalPages={totalPages}
        href={href}
        siblingCount={0}
        className="flex items-center gap-0.5 sm:hidden"
      />
      <ReleasesPaginationList
        page={page}
        totalPages={totalPages}
        href={href}
        siblingCount={1}
        className="hidden flex-wrap items-center gap-1 sm:flex"
      />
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

function BlogStory({ item, lead = false }: { item: PublicArticleItem; lead?: boolean }) {
  const cover = resolvedCover(item);
  return (
    <article
      className={cn(
        "border-t border-foreground pt-4",
        lead && "md:grid md:grid-cols-2 md:gap-x-[var(--grid-gutter)] lg:grid-cols-12",
      )}
    >
      {cover && item.cover ? (
        <figure className={cn("block overflow-hidden", lead && "md:col-span-1 lg:col-span-7")}>
          <img
            src={cover}
            alt={item.cover.alt}
            width={item.cover.sourceDimensions.width}
            height={item.cover.sourceDimensions.height}
            loading="lazy"
            decoding="async"
            className={cn(
              "h-auto w-full object-cover transition-transform duration-500 hover:scale-[1.025]",
              lead ? "aspect-[8/5]" : "aspect-[4/3]",
            )}
          />
        </figure>
      ) : null}
      <div
        className={cn(
          cover ? "mt-6" : "mt-2",
          lead && cover
            ? "md:col-span-1 md:mt-0 lg:col-span-5 lg:flex lg:flex-col lg:justify-end"
            : lead && "md:col-span-2 lg:col-span-9 lg:max-w-5xl",
        )}
      >
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <span className="meta text-brand-accent">Artigo</span>
          <span className="meta">
            <PublicationDate value={publicArticleDate(item)} />
          </span>
        </div>
        <h2
          className={`mt-4 font-display font-medium tracking-[-0.03em] text-balance ${
            lead
              ? "text-[clamp(2rem,4vw,4.5rem)]/[0.92]"
              : "text-[clamp(1.6rem,2.7vw,2.5rem)]/[0.92]"
          }`}
        >
          <a href={item.path} className="transition-colors hover:text-brand-accent">
            {item.title}
          </a>
        </h2>
        {item.summary ? (
          <p className="body-text mt-5 text-muted-foreground">{item.summary}</p>
        ) : null}
        <a
          href={item.path}
          className="thread-hover-row mt-7 inline-flex w-fit items-baseline gap-2 pb-1 text-sm font-semibold"
          aria-label={`Ler artigo: ${item.title}`}
        >
          Continuar lendo <span aria-hidden>→</span>
        </a>
      </div>
    </article>
  );
}

function BlogArchive({ items }: { items: PublicArticleItem[] }) {
  const [lead, ...remaining] = items;
  return (
    <div className="mt-16 md:mt-24">
      {lead ? <BlogStory item={lead} lead /> : null}
      {remaining.length ? (
        <div className="mt-16 grid gap-x-[var(--grid-gutter)] gap-y-14 md:mt-24 md:grid-cols-2">
          {remaining.map((item) => (
            <BlogStory key={item.path} item={item} />
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function PublicArticleList({
  items,
  kind,
  pagination,
  query,
  total,
}: {
  items: PublicArticleItem[];
  kind: "release" | "editorial";
  /** Server-side pagination info. Always present for the Releases archive
   * (browsing or searching, via the query-aware branch below). For Blog,
   * present only while a search is active — Blog's normal (unsearched)
   * browsing stays a single unpaginated list, unchanged — see
   * routes/blog.tsx. */
  pagination?: { page: number; totalPages: number; startIndex: number } | undefined;
  /** Scoped-search follow-up: present and non-empty exactly when this
   * render is a search result, never when browsing the plain archive. */
  query?: string;
  /** Total match count across all pages — only meaningful alongside
   * `query`; defaults to `items.length` by every caller when omitted. */
  total?: number;
}) {
  return (
    <main className="shell pb-20 pt-12 md:pb-28 md:pt-20">
      <ArchiveHeader kind={kind} />
      {query ? (
        <SearchResultsNotice
          query={query}
          total={total ?? items.length}
          clearHref={kind === "release" ? "/releases" : "/blog"}
        />
      ) : null}
      {!items.length ? (
        <EmptyArchive kind={kind} query={query} />
      ) : kind === "release" ? (
        <>
          <ReleaseArchive items={items} startIndex={pagination?.startIndex ?? 0} />
          {pagination ? (
            query ? (
              <ArchivePagination
                basePath="/releases"
                query={query}
                page={pagination.page}
                totalPages={pagination.totalPages}
                paginationRange={paginationRange}
                label="Paginação dos resultados de busca em releases"
              />
            ) : (
              <ReleasesPagination page={pagination.page} totalPages={pagination.totalPages} />
            )
          ) : null}
        </>
      ) : (
        <>
          <BlogArchive items={items} />
          {pagination ? (
            <ArchivePagination
              basePath="/blog"
              query={query ?? ""}
              page={pagination.page}
              totalPages={pagination.totalPages}
              paginationRange={paginationRange}
              label="Paginação dos resultados de busca no blog"
            />
          ) : null}
        </>
      )}
    </main>
  );
}
