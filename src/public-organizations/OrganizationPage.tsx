import { ThreadRule } from "../components/editorial/EditorialThread";
import { formatPartialDate } from "../lib/format";
import { createNativeMediaResolver } from "../rendering/editorial-document/resolve-native-media";
import { EditorialDocumentRenderer } from "../rendering/editorial-document/EditorialDocumentRenderer";
import type { OrganizationHighlight } from "../content/domain/archive";
import type { PublicOrganization, PublicOrganizationItem } from "./contracts";
import {
  ArchivePagination,
  SearchEmptyState,
  SearchResultsNotice,
} from "../components/editorial/SearchResultsNotice";
import { paginationRange } from "../public-editorial/pagination-range";

function logoUrl(item: PublicOrganizationItem) {
  if (!item.logo || !item.servingOrigin) return null;
  return createNativeMediaResolver(item.servingOrigin)({
    role: "body",
    source: "native",
    mediaId: item.logo.mediaId,
    alt: item.logo.alt,
    caption: [],
    sourceDimensions: item.logo.sourceDimensions,
  })?.src;
}

function highlightThumbnailUrl(
  servingOrigin: string | undefined,
  highlight: OrganizationHighlight,
) {
  if (!servingOrigin) return null;
  return createNativeMediaResolver(servingOrigin)({
    role: "body",
    source: "native",
    mediaId: highlight.thumbnail.mediaId,
    alt: highlight.thumbnail.alt,
    caption: [],
    sourceDimensions: highlight.thumbnail.sourceDimensions,
  })?.src;
}

function relationshipLabel(item: PublicOrganizationItem) {
  if (item.mmRelationship?.status === "current") return "Cliente atual";
  if (item.mmRelationship?.status === "historical") return "Relação histórica";
  return null;
}

/**
 * `period.start`/`period.end` are partial-precision strings ("YYYY",
 * "YYYY-MM" or "YYYY-MM-DD" — see OrganizationEditor.tsx's authoring field
 * and content/validation/archive.ts's `partialDate` schema), never a
 * finished public-facing string. formatPartialDate() preserves exactly the
 * precision actually known and returns undefined for anything it cannot
 * safely render — same posture as ArticlePage.tsx's PublicationDate: omit
 * that value rather than show a raw ISO string or invent a fallback.
 */
function periodLabel(item: PublicOrganizationItem) {
  const period =
    item.mmRelationship?.status !== "unclassified" ? item.mmRelationship?.period : null;
  if (!period) return null;
  const start = period.start ? formatPartialDate(period.start) : undefined;
  const end = period.end ? formatPartialDate(period.end) : undefined;
  if (start && end) return `${start} — ${end}`;
  if (start) return `Desde ${start}`;
  return end ? `Até ${end}` : null;
}

function OrganizationCard({ item }: { item: PublicOrganizationItem }) {
  const logo = logoUrl(item);
  const relationship = relationshipLabel(item);
  return (
    <article className="grid min-h-full grid-rows-[auto_1fr] border-t border-foreground pt-5">
      <div className="flex min-h-28 items-center justify-center border-b border-rule bg-surface p-6">
        {logo && item.logo ? (
          <img
            src={logo}
            alt={item.logo.alt}
            width={item.logo.sourceDimensions.width}
            height={item.logo.sourceDimensions.height}
            loading="lazy"
            decoding="async"
            className="max-h-20 w-auto max-w-[80%] object-contain"
          />
        ) : (
          <span aria-hidden className="font-display text-5xl text-brand-accent">
            {item.name.slice(0, 1)}
          </span>
        )}
      </div>
      <div className="pt-6">
        <div className="flex flex-wrap gap-x-4 gap-y-2 text-xs uppercase tracking-[0.16em] text-muted-foreground">
          {relationship ? <span>{relationship}</span> : null}
          {item.sector ? <span>{item.sector}</span> : null}
        </div>
        <h2 className="mt-3 font-display text-3xl font-medium leading-tight">
          <a href={item.path} className="transition-colors hover:text-brand-accent">
            {item.name}
          </a>
        </h2>
        {item.summary ? (
          <p className="mt-4 leading-relaxed text-muted-foreground">{item.summary}</p>
        ) : null}
        <a
          href={item.path}
          className="thread-hover-row mt-6 inline-flex gap-2 pb-1 text-sm font-semibold"
        >
          Ver relação <span aria-hidden>→</span>
        </a>
      </div>
    </article>
  );
}

function Group({ title, items }: { title: string; items: PublicOrganizationItem[] }) {
  if (!items.length) return null;
  return (
    <section className="mt-16 md:mt-24" aria-labelledby={`group-${title}`}>
      <div className="flex items-baseline justify-between border-b border-rule pb-4">
        <h2 id={`group-${title}`} className="chapter-marker text-brand-accent">
          {title}
        </h2>
        <span className="meta">{String(items.length).padStart(2, "0")}</span>
      </div>
      <div className="mt-8 grid gap-x-[var(--grid-gutter)] gap-y-14 sm:grid-cols-2 lg:grid-cols-3">
        {items.map((item) => (
          <OrganizationCard key={item.path} item={item} />
        ))}
      </div>
    </section>
  );
}

/**
 * Client decision (Mauro/Marta, review round): the archive previously split
 * the same client list into three relationship-based groups ("Relações
 * atuais" / "Trajetória" / "Arquivo"), which felt fragmented and visually
 * emphasized current clients over historical ones. All published
 * Organizations now render together in ONE unified collection — the
 * relationship STATUS itself is untouched and still factual on each card
 * (see `relationshipLabel`/`OrganizationCard` above) and on the detail page;
 * only the GROUPING is removed. `listPublicOrganizations`
 * (server/editorial/persistence/organizations.ts) still orders by
 * relationship status first for its own reasons unrelated to this UI, so
 * items are re-sorted here. This never touches the server query, the
 * public API contract, or Organization data itself.
 *
 * Follow-up client decision (Marta): current clients now lead the archive,
 * in this exact client-provided order — eight explicit names, never
 * inferred from `relationshipStatus` or any other field (that would risk
 * silently promoting/demoting an organization the client never named).
 * Everything else — including any OTHER current client not on this list —
 * keeps the prior neutral alphabetical order, after the eight. Matched by
 * normalized name (trimmed, case/diacritic-insensitive) against the real
 * published names confirmed live via /api/public-organizations — several
 * differ from a naive guess ("Grupo ZF" not "ZF", "Ecolodge Jardim da
 * Bocaina" with no accent) — never a relationship-status or substring
 * match, to avoid accidentally catching an unintended organization.
 */
const CURRENT_CLIENTS_PRIORITY = [
  "Grupo ZF",
  "Librelato",
  "ACAV",
  "Foton",
  "Ecolodge Jardim da Bocaina",
  "Grupo SVD",
  "Horizonte Turismo",
  "Hotel Don Raúl",
] as const;

function normalizeOrganizationName(name: string) {
  return name.normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toLocaleLowerCase("pt-BR");
}

const CURRENT_CLIENTS_RANK = new Map(
  CURRENT_CLIENTS_PRIORITY.map((name, index) => [normalizeOrganizationName(name), index]),
);

function unifiedOrder(items: PublicOrganizationItem[]) {
  return [...items].sort((a, b) => {
    const rankA = CURRENT_CLIENTS_RANK.get(normalizeOrganizationName(a.name));
    const rankB = CURRENT_CLIENTS_RANK.get(normalizeOrganizationName(b.name));
    if (rankA !== undefined && rankB !== undefined) return rankA - rankB;
    if (rankA !== undefined) return -1;
    if (rankB !== undefined) return 1;
    return a.name.localeCompare(b.name, "pt-BR", { sensitivity: "base" });
  });
}

export function PublicOrganizationList({
  items,
  query,
  total,
  pagination,
}: {
  items: PublicOrganizationItem[];
  /** Scoped-search follow-up: present and non-empty exactly when this
   * render is a search result, never when browsing the plain archive. */
  query?: string;
  /** Total match count across all pages — only meaningful alongside
   * `query`; defaults to `items.length` by every caller when omitted. */
  total?: number | undefined;
  pagination?: { page: number; totalPages: number; startIndex: number } | undefined;
}) {
  return (
    <main className="shell pb-20 pt-12 md:pb-28 md:pt-20">
      <ThreadRule index="01" label="Realizações" />
      <div className="editorial-grid mt-8 items-end md:mt-12">
        <h1 className="display-xl col-span-4 md:col-span-6 lg:col-span-8">Clientes</h1>
        <p className="lede col-span-4 max-w-xl text-muted-foreground md:col-span-4">
          Relações construídas pela MM Editorial ao longo de sua trajetória.
        </p>
      </div>
      {query ? (
        <SearchResultsNotice query={query} total={total ?? items.length} clearHref="/clientes" />
      ) : null}
      {!items.length ? (
        query ? (
          <SearchEmptyState query={query} />
        ) : (
          <section className="mt-16 border-y border-rule py-14 md:mt-24">
            <h2 className="display-md">O arquivo de clientes está sendo preparado.</h2>
            <p className="mt-4 max-w-xl text-muted-foreground">
              Organizações aparecem aqui somente depois de revisadas e publicadas pela MM Editorial.
            </p>
          </section>
        )
      ) : (
        <>
          {/* During an active search, relevance (the server's own ranked
              order) takes precedence over the normal archive order —
              current-clients-first is a browsing convenience, not a
              relevance signal, and must not re-sort already-ranked search
              results. Outside search, unifiedOrder's client-priority
              ordering is unchanged. */}
          <Group title="Relações construídas" items={query ? items : unifiedOrder(items)} />
          {pagination ? (
            <ArchivePagination
              basePath="/clientes"
              query={query ?? ""}
              page={pagination.page}
              totalPages={pagination.totalPages}
              paginationRange={paginationRange}
              label="Paginação dos resultados de busca em clientes"
            />
          ) : null}
        </>
      )}
    </main>
  );
}

/** Thumbnail-first cards linking OUT to each destination — never an
 * embed/iframe/player. Renders nothing at all (no heading, no placeholder)
 * when there are zero highlights, so an Organization without any keeps its
 * page visually identical to today. Card order matches
 * Organization.highlights order exactly — no client-side re-sorting. */
function OrganizationHighlights({
  highlights,
  servingOrigin,
}: {
  highlights: OrganizationHighlight[];
  servingOrigin: string | undefined;
}) {
  if (!highlights.length) return null;
  return (
    <section
      className="mx-auto mt-12 max-w-[920px] md:mt-16"
      aria-labelledby="organization-highlights-heading"
    >
      <h2 id="organization-highlights-heading" className="chapter-marker text-brand-accent">
        Destaques do trabalho
      </h2>
      <div className="mt-6 grid gap-x-[var(--grid-gutter)] gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
        {highlights.map((highlight, index) => {
          const src = highlightThumbnailUrl(servingOrigin, highlight);
          return (
            <a
              key={`${highlight.thumbnail.mediaId}:${index}`}
              href={highlight.url}
              target="_blank"
              rel="noopener noreferrer"
              className="thread-hover-row block"
            >
              <div className="aspect-[4/3] w-full overflow-hidden border border-rule bg-surface">
                {src ? (
                  <img
                    src={src}
                    alt=""
                    loading="lazy"
                    decoding="async"
                    className="h-full w-full object-cover"
                  />
                ) : null}
              </div>
              <p className="mt-3 text-sm font-semibold leading-snug">{highlight.title}</p>
            </a>
          );
        })}
      </div>
    </section>
  );
}

export function PublicOrganizationPage({ organization }: { organization: PublicOrganization }) {
  const logo = logoUrl(organization);
  const relationship = relationshipLabel(organization);
  const period = periodLabel(organization);
  // Same resolver-selection convention as Case/Event (CasePage.tsx/
  // EventPage.tsx): body native images resolve through the real
  // servingOrigin-bound resolver, same as the logo/highlights above —
  // never a stubbed always-null resolver now that Organization bodies can
  // genuinely contain native images (see content/validation/organization-body.ts).
  const bodyMediaResolver = organization.servingOrigin
    ? createNativeMediaResolver(organization.servingOrigin)
    : () => null;
  return (
    <main className="shell pb-20 pt-10 md:pb-28 md:pt-16">
      <ThreadRule index="01" label="Realizações" />
      <nav aria-label="Navegação da organização" className="mt-7">
        <a
          href="/clientes"
          className="text-sm underline underline-offset-4 hover:text-brand-accent"
        >
          ← Voltar para Clientes
        </a>
      </nav>
      <article className="editorial-grid mt-12 border-t border-foreground pt-8 md:mt-16 md:pt-12">
        <div className="col-span-4 md:col-span-6 lg:col-span-8">
          <div className="flex flex-wrap gap-x-5 gap-y-2 text-xs uppercase tracking-[0.16em] text-muted-foreground">
            {relationship ? <span>{relationship}</span> : null}
            {period ? <span>{period}</span> : null}
            {organization.sector ? <span>{organization.sector}</span> : null}
          </div>
          <h1 className="mt-5 font-display text-[clamp(3rem,8vw,7.5rem)] font-medium leading-[0.95] tracking-[-0.04em] text-balance">
            {organization.name}
          </h1>
          {organization.summary ? (
            <p className="lede mt-8 max-w-3xl text-muted-foreground">{organization.summary}</p>
          ) : null}
        </div>
        {/* Client feedback (Marcel/FOTON): the archive card keeps its
            bg-surface/border panel below — useful as a consistent frame
            for logos of varying proportions there — but the detail page
            drops it so the logo reads directly against the page
            background, standalone next to the client copy. */}
        <div className="col-span-4 mt-10 flex min-h-56 items-center justify-center p-8 md:col-span-4 md:mt-0">
          {logo && organization.logo ? (
            <img
              src={logo}
              alt={organization.logo.alt}
              width={organization.logo.sourceDimensions.width}
              height={organization.logo.sourceDimensions.height}
              className="max-h-40 w-auto max-w-full object-contain"
            />
          ) : (
            <span aria-hidden className="font-display text-8xl text-brand-accent">
              {organization.name.slice(0, 1)}
            </span>
          )}
        </div>
      </article>
      {organization.body.blocks.length ? (
        <div className="mx-auto mt-12 max-w-[760px] md:mt-16">
          <EditorialDocumentRenderer
            document={organization.body}
            mediaResolver={bodyMediaResolver}
            renderUnavailableMedia={() => (
              <p className="border border-rule p-4 text-sm">Imagem indisponível.</p>
            )}
          />
        </div>
      ) : null}
      <OrganizationHighlights
        highlights={organization.highlights ?? []}
        servingOrigin={organization.servingOrigin}
      />
    </main>
  );
}
