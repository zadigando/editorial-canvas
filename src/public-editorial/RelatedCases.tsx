import { createNativeMediaResolver } from "../rendering/editorial-document/resolve-native-media";
import type { ArticleRelatedCase } from "./contracts";

function primaryOrganization(item: ArticleRelatedCase) {
  return (
    item.organizations.find((organization) => organization.role === "operation-client") ?? null
  );
}

function coverUrl(item: ArticleRelatedCase) {
  if (!item.available || !item.cover || !item.servingOrigin) return null;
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

export function RelatedCases({
  items,
  showUnavailable = false,
}: {
  items: ArticleRelatedCase[];
  showUnavailable?: boolean;
}) {
  const visible = showUnavailable ? items : items.filter((item) => item.available);
  if (!visible.length) return null;
  return (
    <section
      className="mt-16 border-t border-foreground pt-7 md:mt-24 md:pt-10"
      aria-labelledby="related-cases-title"
    >
      <div className="editorial-grid">
        <div className="col-span-4 md:col-span-2">
          <p className="chapter-marker text-brand-accent">Repertório conectado</p>
          <h2
            id="related-cases-title"
            className="mt-3 font-display text-3xl font-medium tracking-tight"
          >
            Cases relacionados
          </h2>
        </div>
        <ol className="col-span-4 mt-8 border-t border-rule md:col-span-6 md:mt-0 lg:col-span-8">
          {visible.map((item, index) => {
            const organization = primaryOrganization(item);
            const cover = coverUrl(item);
            return (
              <li key={item.id} className="border-b border-rule py-6 md:py-8">
                <article className="grid gap-5 sm:grid-cols-[3rem_minmax(0,1fr)] lg:grid-cols-[3rem_minmax(0,1fr)_12rem]">
                  <span className="chapter-number text-brand-accent">
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  <div>
                    <p className="meta text-muted-foreground">
                      {[organization?.displayName, item.year].filter(Boolean).join(" · ") || "Case"}
                    </p>
                    <h3 className="mt-2 font-display text-[clamp(1.5rem,2.8vw,2.5rem)] font-medium leading-tight tracking-[-0.025em]">
                      {item.available && item.path ? (
                        <a href={item.path} className="transition-colors hover:text-brand-accent">
                          {item.title}
                        </a>
                      ) : (
                        item.title
                      )}
                    </h3>
                    {item.summary ? (
                      <p className="mt-3 max-w-2xl text-sm leading-relaxed text-muted-foreground">
                        {item.summary}
                      </p>
                    ) : null}
                    {!item.available ? (
                      <p className="mt-3 text-sm font-medium text-muted-foreground">
                        Este Case não está disponível no site.
                      </p>
                    ) : null}
                  </div>
                  {cover && item.cover ? (
                    <img
                      src={cover}
                      alt={item.cover.alt}
                      width={item.cover.sourceDimensions.width}
                      height={item.cover.sourceDimensions.height}
                      loading="lazy"
                      decoding="async"
                      className="aspect-[8/5] h-auto w-full object-cover sm:col-start-2 lg:col-start-3 lg:row-start-1"
                    />
                  ) : null}
                </article>
              </li>
            );
          })}
        </ol>
      </div>
    </section>
  );
}
