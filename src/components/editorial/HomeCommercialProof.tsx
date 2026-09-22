import type { PublicCaseItem } from "../../public-cases/contracts.ts";
import type { PublicOrganizationItem } from "../../public-organizations/contracts.ts";
import { createNativeMediaResolver } from "../../rendering/editorial-document/resolve-native-media.ts";
import { ThreadRule } from "./EditorialThread";
import { Reveal } from "./Reveal";

function primaryOrganization(item: PublicCaseItem) {
  return (
    item.organizations.find((organization) => organization.role === "operation-client") ?? null
  );
}

function caseCover(item: PublicCaseItem) {
  if (!item.cover || !item.servingOrigin) return null;
  return createNativeMediaResolver(item.servingOrigin)({
    role: "body",
    source: "native",
    mediaId: item.cover.mediaId,
    alt: item.cover.alt,
    caption: [],
    sourceDimensions: item.cover.sourceDimensions,
  })?.src;
}

/**
 * `index`/`label` ficam configuráveis desde a rodada de feedback ABAV.
 * Sem `index`, ThreadRule renderiza só o `label` (registro de subseção,
 * `.meta-lg`, não `.chapter-marker`). `label` mantém o texto anterior como
 * default (só por conveniência de quem chamar sem personalizar); `index`
 * não tem default — fica ausente a menos que explicitamente fornecido.
 *
 * FECHAMENTO ABAV (Marcel): esta prova agora é o capítulo numerado "03 — O
 * Que Estamos Fazendo Agora" (ver routes/index.tsx — rodada de feedback do
 * cliente reposicionou este capítulo após Quem Somos/trajetória; ver
 * comentário no próprio routes/index.tsx), com o parágrafo
 * exato fornecido pela cliente como `<h2>`. O CTA "Ver clientes" foi
 * removido por pedido explícito — os clientes relevantes já estão
 * visíveis na própria lista. `item.summary` deixou de ser exibido aqui
 * (densidade reduzida por pedido do cliente); `item.sector` permanece,
 * compacto o bastante para não conflitar com a direção "mais limpa".
 * Cada nome continua linkando para `item.path` real, nunca inventado. */
export function HomeCurrentOrganizations({
  items,
  index,
  label = "O que estamos fazendo agora",
  lead = "Relações em movimento, acompanhadas de perto pela MM Editorial.",
}: {
  items: PublicOrganizationItem[];
  index?: string;
  label?: string;
  lead?: string;
}) {
  if (!items.length) return null;
  return (
    <section
      id="trabalhos-atuais"
      className="shell py-10 md:py-14"
      aria-labelledby="current-work-title"
    >
      <ThreadRule {...(index ? { index } : {})} label={label} />
      <div className="editorial-grid mt-8 md:mt-10">
        <Reveal className="col-span-4 md:col-span-6 lg:col-span-5">
          {/* Client feedback (Marta): this paragraph read as one oversized
              bold headline next to the other Home sections — `display-md`
              is the same heavy serif/tight-leading register `display-lg`/
              `display-hero` use for short headlines, wrong for a full
              running paragraph with no separate headline above it (unlike
              02's `display-lg` + `.body-text` pair, which is genuinely a
              headline+subordinate-paragraph shape 03 doesn't have). 03's
              shape — one continuous lead paragraph, no separate title —
              matches chapter 01 ("30 anos de história") exactly, which
              already uses `.lede` for the same reason. Reusing it here
              instead of inventing a new register: lighter weight, open
              line-height, `text-wrap: pretty` (paragraph-appropriate,
              unlike display's headline-oriented `balance`) — still has
              real presence (larger than `.body-text`), just no longer
              reads as a shouting headline. */}
          <h2 id="current-work-title" className="lede">
            {lead}
          </h2>
        </Reveal>
        <div className="col-span-4 mt-8 border-t border-foreground md:col-span-6 md:mt-0 lg:col-span-6 lg:col-start-7">
          {items.map((item, index) => (
            <Reveal key={item.path} delay={index * 35}>
              <article className="grid grid-cols-[2.5rem_minmax(0,1fr)] gap-4 border-b border-rule py-5 md:grid-cols-[3rem_minmax(0,1fr)_auto] md:items-baseline">
                <span className="meta text-brand-accent">{String(index + 1).padStart(2, "0")}</span>
                <h3 className="font-display text-2xl font-medium leading-tight md:text-3xl">
                  <a href={item.path} className="transition-colors hover:text-brand-accent">
                    {item.name}
                  </a>
                </h3>
                {item.sector ? (
                  <span className="meta col-start-2 text-muted-foreground md:col-start-3">
                    {item.sector}
                  </span>
                ) : null}
              </article>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}

/**
 * Client decision (Marta, review round): "O Que Estamos Fazendo Agora" —
 * the current-client list above — visually emphasized how SMALL the
 * public current-client roster is, which is the opposite of the intended
 * proof point. Home now shows a curated set of THREE Cases instead (this
 * component), selected through the existing Admin Home Case curation
 * feature (see HomeCaseCurationPanel/services.cases.public.homeCurated —
 * never latest/first-N/hardcoded Cases). `headline`/`lead` default to the
 * client-approved copy for this chapter; both stay overridable, same
 * convention as HomeCurrentOrganizations' own `label`/`lead` above.
 *
 * Historical Cases can legitimately have zero Organization relationships
 * (see Case publication-without-Organization work) — the metadata line
 * below only renders when Organization and/or year are actually present,
 * never a generic "Case" filler, so a Case with no Organization still
 * looks intentional rather than incomplete. */
export function HomeCases({
  items,
  index,
  label = "Cases selecionados",
  headline = "Histórias que mostram o trabalho na prática.",
  lead = "Projetos, desafios e experiências que ajudam a contar a trajetória da MM Editorial.",
}: {
  items: PublicCaseItem[];
  index?: string;
  label?: string;
  headline?: string;
  lead?: string;
}) {
  if (!items.length) return null;
  return (
    <section
      id="cases-selecionados"
      className="shell py-10 md:py-14"
      aria-labelledby="home-cases-title"
    >
      <ThreadRule {...(index ? { index } : {})} label={label} />
      <div className="mt-8 editorial-grid md:mt-10">
        <Reveal className="col-span-4 md:col-span-6 lg:col-span-7">
          <h2 id="home-cases-title" className="display-lg">
            {headline}
          </h2>
          <p className="body-text mt-4 max-w-xl text-muted-foreground">{lead}</p>
        </Reveal>
      </div>
      <div className="mt-10 grid gap-x-[var(--grid-gutter)] gap-y-12 md:grid-cols-2 lg:grid-cols-3">
        {items.map((item, index) => {
          const organization = primaryOrganization(item);
          const cover = caseCover(item);
          const meta = [organization?.displayName, item.year].filter(Boolean).join(" · ");
          return (
            <Reveal key={item.path} delay={index * 60}>
              <article className="border-t border-foreground pt-4">
                {cover && item.cover ? (
                  <a href={item.path} tabIndex={-1} aria-hidden className="block overflow-hidden">
                    <img
                      src={cover}
                      alt=""
                      width={item.cover.sourceDimensions.width}
                      height={item.cover.sourceDimensions.height}
                      loading="lazy"
                      decoding="async"
                      className="aspect-[8/5] w-full object-cover transition-transform duration-500 hover:scale-[1.025]"
                    />
                  </a>
                ) : null}
                {meta ? <p className="meta mt-5 text-brand-accent">{meta}</p> : null}
                <h3 className="mt-3 font-display text-[clamp(1.75rem,3vw,2.75rem)] font-medium leading-[1.06] tracking-[-0.03em] text-balance">
                  <a href={item.path} className="transition-colors hover:text-brand-accent">
                    {item.title}
                  </a>
                </h3>
                {item.summary ? (
                  <p className="body-text mt-4 text-muted-foreground">{item.summary}</p>
                ) : null}
                <a
                  href={item.path}
                  className="thread-hover-row mt-6 inline-flex gap-2 pb-1 text-sm font-semibold"
                >
                  Ver case <span aria-hidden>→</span>
                </a>
              </article>
            </Reveal>
          );
        })}
      </div>
      <a
        href="/cases"
        className="thread-hover-row mt-10 inline-flex gap-2 pb-1 text-sm font-semibold"
      >
        Ver todos os cases <span aria-hidden>→</span>
      </a>
    </section>
  );
}
