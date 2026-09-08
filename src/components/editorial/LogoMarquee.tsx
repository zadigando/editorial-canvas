import type { MediaMention } from "@/cms/types";
import { cn } from "@/lib/utils";

type LogoMarqueeProps = {
  label: string;
  items: MediaMention[];
};

/**
 * TRILHO DE LOGOS — "histórias da MM circulam por aqui" (veículos de
 * imprensa onde matérias da MM/clientes saíram). Mecanismo genérico:
 * pode ser reaproveitado para qualquer outra lista futura de logos em
 * movimento contínuo. Ausente por completo enquanto `items` estiver
 * vazio — nenhum veículo fabricado, nenhum mural de logos placeholder.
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
  item: MediaMention;
  decorativeDuplicate?: boolean;
}) {
  return (
    <li
      aria-hidden={decorativeDuplicate}
      className="shrink-0 grayscale transition-[filter] duration-300 hover:grayscale-0 focus-within:grayscale-0"
    >
      <img
        src={item.outletLogo.src}
        alt={decorativeDuplicate ? "" : item.outletName}
        width={item.outletLogo.width}
        height={item.outletLogo.height}
        loading="lazy"
        className={cn("h-8 w-auto object-contain md:h-10")}
      />
    </li>
  );
}
