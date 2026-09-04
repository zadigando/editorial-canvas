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

/**
 * Joins the configured origin with a path, guaranteeing exactly one
 * slash between them and no trailing double slash for the root path.
 */
export function absoluteUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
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
