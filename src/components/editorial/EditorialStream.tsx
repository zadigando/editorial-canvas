import type { HomeVariant, StreamItem } from "@/cms/types";
import { Reveal } from "./Reveal";
import { StoryCard } from "./StoryCard";
import { EmptyModule } from "./SampleNotice";

/**
 * EDITORIAL STREAM — fluxo curado da Home.
 * Grid editorial de tamanhos variados (não uniforme, não masonry):
 * o tamanho vem da curadoria feita no CMS (`homeVariant`).
 */
const span: Record<HomeVariant, string> = {
  wide: "col-span-4 md:col-span-6 lg:col-span-8",
  tall: "col-span-4 md:col-span-3 lg:col-span-4",
  media: "col-span-4 md:col-span-6 lg:col-span-7",
  text: "col-span-4 md:col-span-3 lg:col-span-5",
  standard: "col-span-4 md:col-span-3 lg:col-span-4",
};

export function EditorialStream({ items }: { items: StreamItem[] }) {
  if (items.length === 0) {
    return (
      <div className="border-t border-rule pt-6">
        <p className="lede max-w-xl text-muted-foreground">
          O fluxo editorial é montado a partir do conteúdo publicado e aprovado.
          Nenhum destaque está no ar neste momento.
        </p>
        <EmptyModule note="EditorialStream vazio — marcar conteúdo com featuredOnHome no CMS." />
      </div>
    );
  }

  return (
    <div className="editorial-grid">
      {items.map((item, i) => (
        <Reveal
          key={item.id}
          className={span[item.variant]}
          delay={Math.min(i, 4) * 60}
        >
          <StoryCard item={item} emphasis={item.variant === "wide" || item.variant === "media"} />
        </Reveal>
      ))}
    </div>
  );
}
