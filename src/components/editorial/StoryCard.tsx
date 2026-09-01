import { Link } from "@tanstack/react-router";
import { entryKindLabel, type StreamItem } from "@/cms/types";
import { formatDate } from "@/lib/format";
import { SampleTag } from "./SampleNotice";
import { cn } from "@/lib/utils";

/**
 * STORY CARD — item do fluxo editorial.
 * A metadata (tipo, cliente, data) é parte da composição, não decoração.
 */
export function StoryCard({
  item,
  emphasis = false,
  className,
}: {
  item: StreamItem;
  emphasis?: boolean;
  className?: string;
}) {
  return (
    <article className={cn("thread-hover group border-t border-rule pt-4", className)}>
      <div className="flex items-baseline justify-between gap-4">
        <span className="meta text-foreground">{entryKindLabel[item.kind]}</span>
        {item.date ? <span className="meta">{formatDate(item.date)}</span> : null}
      </div>

      {item.cover ? (
        <img
          src={item.cover.src}
          alt={item.cover.alt}
          loading="lazy"
          className={cn(
            "mt-5 w-full object-cover",
            emphasis ? "aspect-[16/9]" : "aspect-[4/3]",
          )}
        />
      ) : null}

      <h3 className={cn("mt-5", emphasis ? "display-md" : "lede font-normal")}>
        <Link to={item.href} className="underline-offset-8 group-hover:underline">
          {item.title}
        </Link>
      </h3>

      {item.summary ? (
        <p className="body-text mt-3 max-w-prose text-muted-foreground">{item.summary}</p>
      ) : null}

      <div className="mt-5 flex flex-wrap items-center gap-3">
        {item.clientName ? <span className="meta">{item.clientName}</span> : null}
        <SampleTag show={item.isSampleContent} />
      </div>
    </article>
  );
}
