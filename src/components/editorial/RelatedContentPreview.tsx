import type { ReactNode } from "react";
import { streamItemKey } from "@/cms/home-stream";
import { entryKindLabel, type StreamItem } from "@/cms/types";
import { formatDate } from "@/lib/format";
import { HoverCard, HoverCardContent, HoverCardTrigger } from "@/components/ui/hover-card";
import { cn } from "@/lib/utils";

/**
 * PRÉVIA DE CONTEÚDO RELACIONADO.
 * Revela cases/releases/eventos ligados a um item ao passar o mouse —
 * sempre com dado local já resolvido via `resolveRelated`, nunca busca
 * externa, nunca segue o cursor. Se não há relação, o gatilho nem existe:
 * o texto renderiza como texto comum.
 */
export function RelatedContentPreview({
  items,
  children,
  className,
}: {
  items: StreamItem[];
  children: ReactNode;
  className?: string;
}) {
  if (items.length === 0) {
    return <>{children}</>;
  }

  const preview = items.slice(0, 3);

  return (
    <HoverCard openDelay={150}>
      <HoverCardTrigger asChild>
        <button
          type="button"
          className={cn("border-b border-dotted border-rule text-left", className)}
        >
          {children}
        </button>
      </HoverCardTrigger>
      <HoverCardContent align="start" className="thread-hover-card">
        <div className="divide-y divide-rule">
          {preview.map((item) => (
            <div key={streamItemKey(item)} className="py-3 first:pt-0 last:pb-0">
              <div className="flex items-baseline justify-between gap-4">
                <span className="meta text-foreground">{entryKindLabel[item.kind]}</span>
                {item.date ? <span className="meta">{formatDate(item.date)}</span> : null}
              </div>
              <p className="body-text mt-1">{item.title}</p>
            </div>
          ))}
        </div>
      </HoverCardContent>
    </HoverCard>
  );
}
