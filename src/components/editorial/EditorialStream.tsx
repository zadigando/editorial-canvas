import { streamItemKey } from "@/cms/home-stream";
import type { StreamItem } from "@/cms/types";
import { formatDate } from "@/lib/format";
import { Reveal } from "./Reveal";

/**
 * EDITORIAL STREAM — o que está em circulação agora.
 *
 * Diferente da Prova Automotiva (capítulo 05: arquivo acumulado,
 * emoldurado, evidência histórica), este fluxo é o presente contínuo da
 * redação — uma matéria em destaque e duas em apoio, nunca três
 * retângulos do mesmo peso. A hierarquia vem da curadoria
 * (`homeOrder`, definido no CMS): o primeiro item sempre recebe o
 * tratamento dominante; os dois seguintes recebem tratamentos
 * diferentes entre si, para não virarem cópias em miniatura um do
 * outro.
 *
 * Nenhum item aqui tem link — a experiência de página de matéria ainda
 * não existe nesta publicação. São tratados como objetos editoriais
 * (recorte de capa, manchete, deque, metadado de cliente/categoria e
 * data), nunca como cartões desabilitados.
 */
export function EditorialStream({ items }: { items: StreamItem[] }) {
  if (items.length === 0) {
    return (
      <div className="border-t border-rule pt-6">
        <p className="lede max-w-xl text-muted-foreground">
          O fluxo editorial é montado a partir do conteúdo publicado e aprovado.
          Nenhum destaque está no ar neste momento.
        </p>
      </div>
    );
  }

  const [lead, ...rest] = items;
  const secondaries = rest.slice(0, 2);

  return (
    <div className="editorial-grid">
      {lead ? (
        <Reveal className="col-span-4 md:col-span-6 lg:col-span-7">
          <LeadStory item={lead} />
        </Reveal>
      ) : null}

      {secondaries.length > 0 ? (
        <div className="col-span-4 flex flex-col gap-12 md:col-span-6 lg:col-span-5 lg:col-start-8 lg:gap-16">
          {secondaries.map((item, index) => (
            <Reveal key={streamItemKey(item)} delay={(index + 1) * 80}>
              {index === 0 ? <SecondaryPortrait item={item} /> : <SecondaryLede item={item} />}
            </Reveal>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function StoryMeta({ item }: { item: StreamItem }) {
  const label = item.category ?? item.clientName;
  return (
    <div className="flex items-baseline justify-between gap-4">
      {label ? <span className="meta text-brand-accent">{label}</span> : null}
      {item.date ? <span className="meta">{formatDate(item.date)}</span> : null}
    </div>
  );
}

/** Matéria dominante: imagem em largura total, manchete com presença real. */
function LeadStory({ item }: { item: StreamItem }) {
  return (
    <article className="border-t border-foreground pt-3">
      <StoryMeta item={item} />

      {item.cover ? (
        <div className="mt-6 aspect-[3/2] w-full overflow-hidden lg:aspect-[16/9]">
          <img
            src={item.cover.src}
            alt={item.cover.alt}
            width={item.cover.width}
            height={item.cover.height}
            loading="lazy"
            className="h-full w-full object-cover transition-transform duration-500 hover:scale-[1.03]"
          />
        </div>
      ) : null}

      <h3 className="display-lg mt-7">{item.title}</h3>

      {item.summary ? (
        <p className="body-text mt-5 max-w-xl text-muted-foreground">{item.summary}</p>
      ) : null}
    </article>
  );
}

/** Apoio A — retrato inserido, não em largura total: acompanha a manchete, não a introduz. */
function SecondaryPortrait({ item }: { item: StreamItem }) {
  return (
    <article className="border-t border-rule pt-4">
      <span aria-hidden className="mb-4 block h-1 w-8 bg-brand" />
      <StoryMeta item={item} />

      {item.cover ? (
        <div className="mt-5 aspect-[4/5] w-full max-w-64 overflow-hidden">
          <img
            src={item.cover.src}
            alt={item.cover.alt}
            width={item.cover.width}
            height={item.cover.height}
            loading="lazy"
            className="h-full w-full object-cover transition-transform duration-500 hover:scale-[1.03]"
          />
        </div>
      ) : null}

      <h3 className="display-md mt-5">{item.title}</h3>

      {item.summary ? (
        <p className="body-text mt-3 max-w-sm text-muted-foreground">{item.summary}</p>
      ) : null}
    </article>
  );
}

/** Apoio B — manchete primeiro, imagem larga e curta depois: texto conduz. */
function SecondaryLede({ item }: { item: StreamItem }) {
  return (
    <article className="border-t border-rule pt-4">
      <StoryMeta item={item} />

      <h3 className="display-md mt-5">{item.title}</h3>

      {item.summary ? (
        <p className="body-text mt-3 max-w-sm text-muted-foreground">{item.summary}</p>
      ) : null}

      {item.cover ? (
        <div className="mt-5 aspect-[16/9] w-full overflow-hidden">
          <img
            src={item.cover.src}
            alt={item.cover.alt}
            width={item.cover.width}
            height={item.cover.height}
            loading="lazy"
            className="h-full w-full object-cover transition-transform duration-500 hover:scale-[1.03]"
          />
        </div>
      ) : null}

      <span aria-hidden className="mt-5 block h-px w-16 bg-brand" />
    </article>
  );
}
