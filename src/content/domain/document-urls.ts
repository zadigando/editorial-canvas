/** Conservative URL policy, not a claim that any remote resource is safe or alive. */
const clean = (value: string) =>
  value === value.trim() &&
  ![...value].some((c) => c.charCodeAt(0) <= 32 || c.charCodeAt(0) === 127) &&
  !value.includes("\\");
export function isDocumentWebUrl(value: string): boolean {
  if (!clean(value)) return false;
  try {
    const url = new URL(value);
    return ["http:", "https:"].includes(url.protocol) && !url.username && !url.password;
  } catch {
    return false;
  }
}
/**
 * Conservative E.164-shaped `tel:` policy: normalized international form
 * only (`tel:+<digits>`), never arbitrary URI syntax (no query/fragment/
 * params, no percent-encoding, no raw national-format digits). The digit
 * count mirrors E.164's own limit — a leading `+`, first digit 1–9, and at
 * most 15 digits total — so this never doubles as general phone validation.
 */
export function isDocumentTelUrl(value: string): boolean {
  return clean(value) && /^tel:\+[1-9]\d{0,14}$/.test(value);
}
export function isDocumentLinkUrl(value: string): boolean {
  if (isDocumentWebUrl(value)) return true;
  if (isDocumentTelUrl(value)) return true;
  // Contact addresses only. No arbitrary mail headers or body payloads.
  return clean(value) && /^mailto:[^?&#%<>\s]+@[^?&#%<>\s]+$/i.test(value);
}
export function youtubeResource(value: string): string | null {
  if (!isDocumentWebUrl(value)) return null;
  const url = new URL(value);
  if (
    url.protocol !== "https:" ||
    url.port ||
    ![
      "youtube.com",
      "www.youtube.com",
      "youtube-nocookie.com",
      "www.youtube-nocookie.com",
    ].includes(url.hostname)
  )
    return null;
  return /^\/embed\/([A-Za-z0-9_-]{11})\/?$/.exec(url.pathname)?.[1] ?? null;
}
/**
 * Conservative SoundCloud PLAYER-URL resource parser, analogous in
 * responsibility to `youtubeResource()`: it extracts a decimal track ID as
 * an opaque string, never coerced to `Number`, and only from the exact
 * legacy player-embed shape (`https://w.soundcloud.com/player/?url=<encoded
 * https://api.soundcloud.com/tracks/<id>>`). Both the outer player URL and
 * the inner encoded track URL are independently validated — protocol,
 * hostname, absence of credentials/port/fragment, and (for the outer URL)
 * exactly one `url` query parameter — so this never doubles as a general
 * SoundCloud URL acceptor. Presentation query parameters on the outer URL
 * (color, auto_play, etc.) are provenance only and are not inspected here.
 */
export function soundcloudResource(value: string): string | null {
  if (!isDocumentWebUrl(value)) return null;
  const outer = new URL(value);
  if (
    outer.protocol !== "https:" ||
    outer.username ||
    outer.password ||
    outer.port ||
    outer.hostname !== "w.soundcloud.com" ||
    outer.hash ||
    (outer.pathname !== "/player" && outer.pathname !== "/player/")
  )
    return null;
  const urlParams = outer.searchParams.getAll("url");
  if (urlParams.length !== 1) return null;
  let inner: URL;
  try {
    inner = new URL(urlParams[0]!);
  } catch {
    return null;
  }
  if (
    inner.protocol !== "https:" ||
    inner.username ||
    inner.password ||
    inner.port ||
    inner.hostname !== "api.soundcloud.com" ||
    inner.search ||
    inner.hash
  )
    return null;
  const trackId = /^\/tracks\/([1-9][0-9]*)\/?$/.exec(inner.pathname)?.[1];
  return trackId ?? null;
}
