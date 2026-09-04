import { absoluteUrl } from "./site.ts";

export type SocialAssetContext =
  | { presentationMode: false; presentationOrigin?: never }
  | { presentationMode: true; presentationOrigin: string | undefined };

function parsePresentationOrigin(value: string | undefined): string {
  if (!value) {
    throw new Error("VITE_PRESENTATION_ORIGIN is required when VITE_PRESENTATION_MODE=true");
  }

  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error("VITE_PRESENTATION_ORIGIN must be a valid HTTPS origin");
  }

  if (
    url.protocol !== "https:" ||
    url.username !== "" ||
    url.password !== "" ||
    url.pathname !== "/" ||
    url.search !== "" ||
    url.hash !== ""
  ) {
    throw new Error(
      "VITE_PRESENTATION_ORIGIN must be an HTTPS origin without credentials, path, query or fragment",
    );
  }

  return url.origin;
}

/**
 * Resolves a social-card ASSET URL, not public site identity.
 *
 * In final production, assets keep using SITE_ORIGIN through absoluteUrl().
 * In an explicit presentation build, only the delivery host changes so a
 * crawler can fetch the committed image from the temporary preview. The
 * preview origin is never exported as canonical/og:url/JSON-LD identity.
 */
export function socialAssetUrl(path: string, context: SocialAssetContext): string {
  if (!context.presentationMode) return absoluteUrl(path);
  if (!path.startsWith("/") || path.startsWith("//")) {
    throw new Error(`socialAssetUrl() expects a root-relative asset path: "${path}"`);
  }
  return `${parsePresentationOrigin(context.presentationOrigin)}${path}`;
}
