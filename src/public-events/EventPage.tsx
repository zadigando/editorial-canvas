import { ThreadRule } from "../components/editorial/EditorialThread";
import { createNativeMediaResolver } from "../rendering/editorial-document/resolve-native-media";
import { EditorialDocumentRenderer } from "../rendering/editorial-document/EditorialDocumentRenderer";
import { occurrenceLabel } from "../admin/event-format";
import type { PublicEvent, PublicEventItem } from "./contracts";
import type { EventOrganizationSnapshot } from "../content/domain/event-revision";

const roleLabels: Record<EventOrganizationSnapshot["role"], string> = {
  "operation-client": "Cliente da operação",
  mentioned: "Mencionada",
  partner: "Parceira",
};

function coverUrl(item: PublicEventItem) {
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

function OrganizationList({ organizations }: { organizations: EventOrganizationSnapshot[] }) {
  if (!organizations.length) return null;
  return (
    <ul className="mt-5 flex flex-wrap gap-x-2 gap-y-1 text-sm text-muted-foreground">
      {organizations.map((organization, index) => (
        <li key={`${organization.organizationId}-${organization.role}`}>
          {organization.publicPath ? (
            <a
              href={organization.publicPath}
              className="underline underline-offset-4 hover:text-brand-accent"
            >
              {organization.displayName}
            </a>
          ) : (
            organization.displayName
          )}
          <span className="sr-only"> ({roleLabels[organization.role]})</span>
          {index < organizations.length - 1 ? <span aria-hidden> · </span> : null}
        </li>
      ))}
    </ul>
  );
}

export function PublicEventList({ items }: { items: PublicEventItem[] }) {
  return (
    <main className="shell pb-20 pt-12 md:pb-28 md:pt-20">
      <ThreadRule index="04" label="Agenda" />
      <div className="editorial-grid mt-8 items-end md:mt-12">
        <h1 className="display-xl col-span-4 md:col-span-6 lg:col-span-8">Eventos</h1>
        <p className="lede col-span-4 max-w-xl text-muted-foreground md:col-span-4">
          Eventos acompanhados e produzidos pela MM Editorial ao lado de seus clientes.
        </p>
      </div>
      {!items.length ? (
        <section className="mt-16 border-y border-rule py-14 md:mt-24">
          <h2 className="display-md">A agenda está sendo preparada.</h2>
          <p className="mt-4 max-w-xl text-muted-foreground">
            Eventos aparecem aqui somente depois de revisados e publicados pela MM Editorial.
          </p>
        </section>
      ) : (
        <ol className="mt-16 border-t border-foreground md:mt-24">
          {items.map((item, index) => {
            const cover = coverUrl(item);
            return (
              <li key={item.path} className="border-b border-rule py-8 md:py-12">
                <article className="grid gap-7 md:grid-cols-[5rem_minmax(0,1fr)] lg:grid-cols-[6rem_minmax(0,1fr)_minmax(280px,38%)]">
                  <span className="chapter-number text-brand-accent">
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  <div className={!cover ? "lg:col-span-2 lg:max-w-4xl" : ""}>
                    <p className="meta text-brand-accent">
                      {[occurrenceLabel(item.occurrence), item.location]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                    <h2 className="mt-3 font-display text-[clamp(2rem,4vw,4rem)] font-medium leading-[1.04] tracking-[-0.03em] text-balance">
                      <a href={item.path} className="transition-colors hover:text-brand-accent">
                        {item.title}
                      </a>
                    </h2>
                    {item.summary ? (
                      <p className="body-text mt-5 max-w-3xl text-muted-foreground">
                        {item.summary}
                      </p>
                    ) : null}
                    <OrganizationList organizations={item.organizations} />
                    <a
                      href={item.path}
                      className="thread-hover-row mt-7 inline-flex gap-2 pb-1 text-sm font-semibold"
                    >
                      Ver evento <span aria-hidden>→</span>
                    </a>
                  </div>
                  {cover && item.cover ? (
                    <img
                      src={cover}
                      alt={item.cover.alt}
                      width={item.cover.sourceDimensions.width}
                      height={item.cover.sourceDimensions.height}
                      loading="lazy"
                      decoding="async"
                      className="aspect-[8/5] h-full max-h-[360px] w-full object-cover md:col-start-2 lg:col-start-3 lg:row-start-1"
                    />
                  ) : null}
                </article>
              </li>
            );
          })}
        </ol>
      )}
    </main>
  );
}

export function PublicEventPage({ item }: { item: PublicEvent }) {
  const cover = coverUrl(item);
  const resolver = item.servingOrigin ? createNativeMediaResolver(item.servingOrigin) : () => null;
  return (
    <main className="shell pb-20 pt-10 md:pb-28 md:pt-16">
      <ThreadRule index="04" label="Agenda" />
      <nav aria-label="Navegação de eventos" className="mt-7">
        <a href="/eventos" className="text-sm underline underline-offset-4 hover:text-brand-accent">
          ← Voltar para Eventos
        </a>
      </nav>
      <article className="mt-12 md:mt-16">
        <header className="max-w-[1080px] border-t border-foreground pt-8 md:pt-12">
          <p className="meta text-brand-accent">
            {[occurrenceLabel(item.occurrence), item.location].filter(Boolean).join(" · ")}
          </p>
          <h1 className="mt-5 font-display text-[clamp(3rem,8vw,7rem)] font-medium leading-[0.96] tracking-[-0.04em] text-balance">
            {item.title}
          </h1>
          {item.summary ? (
            <p className="lede mt-8 max-w-3xl text-muted-foreground">{item.summary}</p>
          ) : null}
          <OrganizationList organizations={item.organizations} />
        </header>
        {cover && item.cover ? (
          <figure className="my-10 border-y border-rule py-8 md:my-14 md:py-12">
            <img
              src={cover}
              alt={item.cover.alt}
              width={item.cover.sourceDimensions.width}
              height={item.cover.sourceDimensions.height}
              className="h-auto w-full object-cover"
            />
          </figure>
        ) : null}
        <div className={cover ? "mx-auto max-w-[760px]" : "max-w-[760px] pt-10 md:pt-14"}>
          <EditorialDocumentRenderer
            document={item.document}
            mediaResolver={resolver}
            renderUnavailableMedia={() => (
              <p className="border border-rule p-4 text-sm">Imagem indisponível.</p>
            )}
          />
        </div>
      </article>
    </main>
  );
}
