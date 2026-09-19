/**
 * JSON-LD builders. Each function returns a plain, JSON-serializable
 * object — never a hand-built string — and is meant to be embedded via
 * TanStack Router's native `{ "script:ld+json": <object> }` meta entry,
 * which JSON.stringifies and HTML-escapes it before writing the
 * `<script type="application/ld+json">` tag. That native path is the only
 * place JSON-LD should be serialized; nothing here touches
 * dangerouslySetInnerHTML.
 *
 * Every field below is either a verified project fact (siteConfig) or a
 * verified asset (checked file dimensions). No address, telephone,
 * email, sameAs, founder, employee, geo or openingHours — none of that
 * is verified yet, and an empty/absent field is preferred over a
 * fabricated one (see PENDING_CONTENT.md).
 */
import { siteConfig } from "../config/site.ts";
import { absoluteUrl, GLOBAL_OG_IMAGE } from "./site.ts";

const LOGO_ASSET = { path: "/logo-mm.png", width: 1397, height: 226 } as const;

// Structurally mirrors router-core's internal (unexported) LdJsonObject
// so this type is assignable to a `{ "script:ld+json": ... }` meta entry.
type JsonLdPrimitive = string | number | boolean | null;
type JsonLdValue = JsonLdPrimitive | JsonLdNode | JsonLdValue[];
export type JsonLdNode = { [key: string]: JsonLdValue };

export function websiteJsonLd(): JsonLdNode {
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: siteConfig.name,
    url: absoluteUrl("/"),
  };
}

/** Shared by the top-level Organization node and Article `publisher`. */
export function organizationRef(): JsonLdNode {
  return {
    "@type": "Organization",
    name: siteConfig.name,
    url: absoluteUrl("/"),
    logo: {
      "@type": "ImageObject",
      url: absoluteUrl(LOGO_ASSET.path),
      width: LOGO_ASSET.width,
      height: LOGO_ASSET.height,
    },
  };
}

export function organizationJsonLd(): JsonLdNode {
  return {
    "@context": "https://schema.org",
    ...organizationRef(),
    legalName: siteConfig.legalCompany.name,
    description: siteConfig.description,
    // schema.org/taxID: "The Tax / Fiscal ID of the organization" — the
    // correct, standards-based property for a CNPJ. Never a CPF.
    taxID: siteConfig.legalCompany.cnpj,
  };
}

/** Global fallback OG image as an ImageObject, reused wherever a page has no page-specific cover. */
export function globalOgImageRef(): JsonLdNode {
  return {
    "@type": "ImageObject",
    url: absoluteUrl(GLOBAL_OG_IMAGE.path),
    width: GLOBAL_OG_IMAGE.width,
    height: GLOBAL_OG_IMAGE.height,
  };
}

export type BreadcrumbItem = { name: string; path: string };

/**
 * Generic BreadcrumbList builder — the same real, stable "MM Editorial ->
 * Section -> current page" hierarchy `articleBreadcrumbJsonLd()`
 * (src/seo/article-seo.ts) already encodes for Article pages, factored out
 * here so any other genuinely public detail page (Organization, Case, ...)
 * can reuse the identical schema shape instead of a bespoke one. The
 * Article-specific builder is untouched — this is additive, not a
 * refactor of it. `items` is caller-supplied and must always be truthful
 * (real section/page names and paths); nothing here invents a hierarchy.
 */
export function breadcrumbJsonLd(items: readonly BreadcrumbItem[]): JsonLdNode {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: item.name,
      item: absoluteUrl(item.path),
    })),
  };
}
