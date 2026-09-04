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
export function isDocumentLinkUrl(value: string): boolean {
  if (isDocumentWebUrl(value)) return true;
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
