import { streamItemKey } from "@/cms/home-stream";
import type { StreamItem } from "@/cms/types";
import { formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Reveal } from "./Reveal";

/**
 * Fluxo atual — a ordem vem da curadoria (na Home, o próprio Article mais
 * recente publicado primeiro; ver public-home/contracts.ts's
 * HOME_ARTICLES_LIMIT), sem presumir que o primeiro item merece uma
 * manchete dominante. No máximo três histórias — o antigo modo de quatro
 * histórias em par duplo não existe mais: a Home nunca envia mais de
 * três Articles a este componente, e este componente também não confia
 * apenas nisso, cortando a lista aqui de propósito. Três histórias
 * ocupam três colunas editoriais no desktop; duas formam um par
 * equilibrado; uma única história fica contida (não vira um cartaz),
 * com largura restrita em vez de ocupar toda a grade. Régua, metadados,
 * fotografia e tipografia fazem a composição, sem caixas de cards nem
 * links para páginas ainda indisponíveis.
 */
export function EditorialStream({ items }: { items: StreamItem[] }) {
  if (items.length === 0) {
    return (
      <div className="border-t border-rule pt-6">
        <p className="lede max-w-xl text-muted-foreground">
          O fluxo editorial é montado a partir do conteúdo publicado e aprovado. Nenhum destaque
          está no ar neste momento.
        </p>
      </div>
    );
  }

  const stories = items.slice(0, 3);
  const isTrio = stories.length === 3;
  const isSingle = stories.length === 1;

  return (
    <div
      data-story-count={stories.length}
      className={cn(
        "grid gap-x-[var(--grid-gutter)] gap-y-12",
        isTrio ? "lg:grid-cols-3" : stories.length === 2 && "md:grid-cols-2",
      )}
    >
      {stories.map((item, index) => (
        <Reveal
          key={streamItemKey(item)}
          delay={index * 60}
          className={isSingle ? "max-w-2xl" : ""}
        >
          <Story item={item} isTrio={isTrio} />
        </Reveal>
      ))}
    </div>
  );
}

function StoryMeta({ item }: { item: StreamItem }) {
  const label = item.category ?? item.clientName;
  return (
    <div className="flex items-baseline justify-between gap-4 md:col-span-2">
      {label ? <span className="meta text-brand-accent">{label}</span> : null}
      {item.date ? <span className="meta">{formatDate(item.date)}</span> : null}
    </div>
  );
}

function Story({ item, isTrio }: { item: StreamItem; isTrio: boolean }) {
  const title = item.linkable ? (
    <a href={item.href} className="transition-colors hover:text-brand-accent">
      {item.title}
    </a>
  ) : (
    item.title
  );
  return (
    <article
      className={cn(
        "border-t border-foreground pt-3",
        isTrio &&
          "md:grid md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] md:gap-x-[var(--grid-gutter)] lg:block",
      )}
    >
      <StoryMeta item={item} />

      {item.cover ? (
        <div className="mt-6 aspect-[8/5] w-full overflow-hidden">
          <img
            src={item.cover.src}
            alt={item.cover.alt}
            width={item.cover.width}
            height={item.cover.height}
            loading="lazy"
            className="h-full w-full object-cover object-top transition-transform duration-500 hover:scale-[1.03]"
          />
        </div>
      ) : null}

      <div className={cn("mt-6", !item.cover && "md:col-span-2")}>
        <h3 className="font-display text-[clamp(1.5rem,2.25vw,2rem)] leading-[1.12] font-medium tracking-[-0.025em] text-balance">
          {title}
        </h3>
        {item.summary ? (
          <p className="body-text mt-4 text-muted-foreground">{item.summary}</p>
        ) : null}
        {item.linkable ? (
          <a
            href={item.href}
            className="thread-hover-row mt-6 inline-flex gap-2 pb-1 text-sm font-semibold"
            aria-label={`Abrir: ${item.title}`}
          >
            Ler conteúdo <span aria-hidden>→</span>
          </a>
        ) : null}
      </div>
    </article>
  );
}
