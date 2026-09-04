/**
 * Central SEO site facts: origin, absolute-URL construction and the
 * global Open Graph fallback image. Everything here is derived from
 * `siteConfig` (src/config/site.ts) or from a verified asset already
 * present in `public/` — nothing here is invented.
 *
 * `siteConfig.url` is the *configured* target origin, not a confirmed
 * final production domain (see DNS_CUTOVER note in config/site.ts and
 * docs/SEO_MIGRATION.md). It is safe to build canonical/OG URLs from it
 * because the application already treats it as the target origin, but
 * this file must never point at a workers.dev / preview host.
 */

import { siteConfig } from "../config/site.ts";

export const SITE_ORIGIN = siteConfig.url.replace(/\/+$/, "");

/** Matches any URL that already carries a scheme (`http://`, `https://`, `ftp://`, ...) or is protocol-relative (`//host/...`). */
const SCHEME_OR_PROTOCOL_RELATIVE = /^([a-zA-Z][a-zA-Z\d+\-.]*:)?\/\//;

/**
 * Builds a canonical/public MM Editorial URL from an APPLICATION PATH only
 * — `absoluteUrl()` never accepts an already-absolute URL. Canonical/OG/
 * structured-data identity must come from exactly one place, `SITE_ORIGIN`
 * (the configured `mmeditorial.com.br` origin); a caller that already has
 * a full URL (a preview deploy, a workers.dev host, an external site) has
 * no legitimate reason to hand it to this function, so it's a thrown
 * error, not a silent passthrough — fail fast beats accidentally
 * publishing a preview/foreign origin as the site's own canonical URL.
 *
 * Accepts: "/", "/clientes", "clientes", "/releases/example".
 * Rejects (throws): "https://example.com/x", "http://mmeditorial.com.br/x"
 * (wrong protocol even for the right host), "https://foo.workers.dev/x",
 * "http://localhost:8080/x", "//foo.com/x".
 */
export function absoluteUrl(path: string): string {
  if (SCHEME_OR_PROTOCOL_RELATIVE.test(path)) {
    throw new Error(
      `absoluteUrl() expects an application path (e.g. "/clientes"), not an absolute URL: "${path}". ` +
        `Public/canonical identity comes only from SITE_ORIGIN (${SITE_ORIGIN}).`,
    );
  }
  const normalizedPath = `/${path.replace(/^\/+/, "")}`;
  if (normalizedPath === "/") return `${SITE_ORIGIN}/`;
  return `${SITE_ORIGIN}${normalizedPath}`;
}

/**
 * Verified fallback social-preview image. Dimensions are the actual
 * shipped `public/og-image.png` pixel size (checked with the file
 * itself, not assumed) — it shares the standard ~1.91:1 OG aspect
 * ratio but is not literally 1200x630, so the real dimensions are
 * reported here rather than the commonly quoted figure.
 */
export const GLOBAL_OG_IMAGE = {
  path: "/og-image.png",
  width: 1731,
  height: 909,
  /** Describes only what is visible on the approved card itself. */
  alt: "MM Editorial — Redação antes de agência.",
} as const;

export const FAVICON_PATH = "/favicon.ico";
