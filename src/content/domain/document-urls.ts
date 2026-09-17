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
