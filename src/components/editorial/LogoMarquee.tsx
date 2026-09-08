import type { MediaAsset } from "@/cms/types";
import { cn } from "@/lib/utils";

/**
 * Item genérico do trilho — qualquer lista de "nome + logo" pode
 * alimentar este componente (veículos de imprensa, marcas históricas
 * etc.), sem acoplar o mecanismo de marquee a um domínio específico.
 */
export type LogoMarqueeItem = {
  id: string;
  name: string;
  logo: MediaAsset;
};

type LogoMarqueeProps = {
  label: string;
  items: LogoMarqueeItem[];
};

/**
 * TRILHO DE LOGOS — mecanismo genérico de "nome + logos em movimento
 * contínuo", reaproveitado por qualquer lista que precise dele (hoje:
 * veículos de imprensa em MediaMentionMarquee, marcas históricas em
 * HistoricalBrandMarquee — ver index.tsx). Nada específico de domínio
 * mora aqui; cada chamador resolve seus próprios dados para
 * `LogoMarqueeItem[]` e decide seu próprio texto/framing.
 *
 * Ausente por completo enquanto `items` estiver vazio — nenhum item
 * fabricado, nenhum mural de logos placeholder.
 *
 * Movimento lento e contínuo, pausa no hover/foco — nunca decorativo ao
 * ponto de distrair. O loop sem salto visível depende de duplicar o
 * trilho (a cópia extra é `aria-hidden`, puramente visual). Sob
 * `prefers-reduced-motion`, tudo isso vira uma fileira estática de uma
 * única cópia real — resolvido inteiramente em CSS (.marquee-track,
 * styles.css), sem depender de JavaScript para detectar a preferência.
 */
export function LogoMarquee({ label, items }: LogoMarqueeProps) {
  if (items.length === 0) return null;

  return (
    <div className="shell py-8 md:py-10">
      <p className="meta mb-6 text-muted-foreground">{label}</p>
      <div className="marquee-viewport group overflow-hidden">
        <ul className="marquee-track flex w-max items-center gap-12 group-hover:[animation-play-state:paused] group-focus-within:[animation-play-state:paused] md:gap-16">
          {items.map((item) => (
            <LogoItem key={item.id} item={item} />
          ))}
          {items.map((item) => (
            <LogoItem key={`${item.id}-dup`} item={item} decorativeDuplicate />
          ))}
        </ul>
      </div>
    </div>
  );
}

function LogoItem({
  item,
  decorativeDuplicate = false,
}: {
  item: LogoMarqueeItem;
  decorativeDuplicate?: boolean;
}) {
  return (
    <li
      aria-hidden={decorativeDuplicate}
      className="shrink-0 grayscale transition-[filter] duration-300 hover:grayscale-0 focus-within:grayscale-0"
    >
      <img
        src={item.logo.src}
        alt={decorativeDuplicate ? "" : item.name}
        width={item.logo.width}
        height={item.logo.height}
        loading="lazy"
        className={cn("h-8 w-auto object-contain md:h-10")}
      />
    </li>
  );
}
