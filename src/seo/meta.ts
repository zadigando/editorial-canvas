/**
 * Route-level metadata builder. Consumed from a route's `head()` so every
 * page declares { title, description, indexability, ... } once instead of
 * hand-rolling the same meta/link array shape everywhere.
 *
 * The type deliberately makes one invalid combination impossible: a
 * canonical URL can only be supplied when `indexability` is
 * PUBLIC_INDEXABLE. Canonical is never a substitute for noindex (see
 * indexability.ts), and a placeholder/review route must not accidentally
 * assert a deterministic public identity it doesn't have yet.
 */
import { absoluteUrl } from "./site.ts";
import { robotsContent, type Indexability } from "./indexability.ts";

type OgType = "website" | "article";

type PageSeoBase = {
  title: string;
  description: string;
  ogType?: OgType;
  /** See indexability.ts's own doc comment — never read from env here; the caller (a route's head()) decides. */
  staging?: boolean;
};

export type PageSeoInput =
  | (PageSeoBase & { indexability: "PUBLIC_INDEXABLE"; canonicalPath: string })
  | (PageSeoBase & { indexability: Exclude<Indexability, "PUBLIC_INDEXABLE"> });

// Deliberately untyped against @tanstack/react-router's own MetaDescriptor
// export: in this pinned version `head()`'s actual `meta` field type is
// `React.JSX.IntrinsicElements['meta']` (plain DOM meta attrs, which does
// not even list "property"), while route files' *inline* meta arrays
// still accept "property"/"script:ld+json" fine because TanStack infers
// the type from the literal at the call site rather than checking it
// against that closed interface. Once a value is built by a named helper
// instead of written as a literal, that inference leniency is lost and a
// concrete type must line up structurally — MetaDescriptor doesn't, so a
// same-shape local type (matching only what this builder actually emits)
// is used instead; each caller still spreads the array as a fresh
// literal into its own head() return.
type PageMetaTag =
  { title: string } | { name: string; content: string } | { property: string; content: string };
type LinkTag = { rel: string; href: string };

export function buildPageMeta(input: PageSeoInput): { meta: PageMetaTag[]; links: LinkTag[] } {
  const meta: PageMetaTag[] = [
    { title: input.title },
    { name: "description", content: input.description },
    { name: "robots", content: robotsContent(input.indexability, input.staging) },
    { property: "og:title", content: input.title },
    { property: "og:description", content: input.description },
    { property: "og:type", content: input.ogType ?? "website" },
  ];
  const links: LinkTag[] = [];

  if (input.indexability === "PUBLIC_INDEXABLE") {
    const canonical = absoluteUrl(input.canonicalPath);
    links.push({ rel: "canonical", href: canonical });
    meta.push({ property: "og:url", content: canonical });
  }

  return { meta, links };
}
