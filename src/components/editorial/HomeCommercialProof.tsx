import type { PublicCaseItem } from "../../public-cases/contracts.ts";
import type { PublicOrganization } from "../../public-organizations/contracts.ts";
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
 * `index`/`label` ficam configuráveis (não mais fixos em "04"/"05") desde
 * a rodada de feedback ABAV: estas duas provas passaram a viver como
 * subseções dentro do capítulo "01 — O trabalho da MM" (ver routes/index.tsx),
 * não mais como capítulos numerados próprios — evita numeração conflitante
 * (dois "04"/"05" na mesma página). Sem `index`, ThreadRule renderiza só o
 * `label` (registro de subseção, `.meta-lg`, não `.chapter-marker`) — a
 * mesma distinção visual que o restante do site já usa para diferenciar
 * capítulo de subseção. `label` mantém o texto anterior como default (só
 * por conveniência de quem chamar sem personalizar); `index` não tem
 * default — fica ausente a menos que explicitamente fornecido. */
export function HomeCurrentOrganizations({
  items,
  index,
  label = "O que estamos fazendo agora",
}: {
  items: PublicOrganization[];
  index?: string;
  label?: string;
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
          <h2 id="current-work-title" className="display-md">
            Relações em movimento, acompanhadas de perto pela MM.
          </h2>
        </Reveal>
        <div className="col-span-4 mt-8 border-t border-foreground md:col-span-6 md:mt-0 lg:col-span-6 lg:col-start-7">
          {items.map((item, index) => (
            <Reveal key={item.path} delay={index * 35}>
              <article className="grid grid-cols-[2.5rem_minmax(0,1fr)] gap-4 border-b border-rule py-5 md:grid-cols-[3rem_minmax(0,1fr)_auto] md:items-baseline">
                <span className="meta text-brand-accent">{String(index + 1).padStart(2, "0")}</span>
                <div>
                  <h3 className="font-display text-2xl font-medium leading-tight md:text-3xl">
                    <a href={item.path} className="transition-colors hover:text-brand-accent">
                      {item.name}
                    </a>
                  </h3>
                  {item.summary ? (
                    <p className="mt-2 max-w-xl text-sm leading-relaxed text-muted-foreground">
                      {item.summary}
                    </p>
                  ) : null}
                </div>
                {item.sector ? (
                  <span className="meta col-start-2 text-muted-foreground md:col-start-3">
                    {item.sector}
                  </span>
                ) : null}
              </article>
            </Reveal>
          ))}
          <a
            href="/clientes"
            className="thread-hover-row mt-6 inline-flex gap-2 pb-1 text-sm font-semibold"
          >
            Ver clientes <span aria-hidden>→</span>
          </a>
        </div>
      </div>
    </section>
  );
}

export function HomeCases({
  items,
  index,
  label = "Cases selecionados",
}: {
  items: PublicCaseItem[];
  index?: string;
  label?: string;
}) {
  if (!items.length) return null;
  return (
    <section
      id="cases-selecionados"
      className="shell py-10 md:py-14"
      aria-labelledby="home-cases-title"
    >
      <ThreadRule {...(index ? { index } : {})} label={label} />
      <h2 id="home-cases-title" className="sr-only">
        {label}
      </h2>
      <div className="mt-10 grid gap-x-[var(--grid-gutter)] gap-y-12 md:grid-cols-2 lg:grid-cols-3">
        {items.map((item, index) => {
          const organization = primaryOrganization(item);
          const cover = caseCover(item);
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
                <p className="meta mt-5 text-brand-accent">
                  {[organization?.displayName, item.year].filter(Boolean).join(" · ") || "Case"}
                </p>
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
