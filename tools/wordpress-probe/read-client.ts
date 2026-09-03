export type FetchResult = {
  data: unknown;
  url: string;
  total: number | null;
  totalPages: number | null;
};
export type RequestAttempt = {
  url: string;
  attempt: number;
  status: number | null;
  error: string | null;
};
export type ReadClient = {
  sourceSite: string;
  attempts: RequestAttempt[];
  post(id: number): Promise<FetchResult>;
  media(ids: number[]): Promise<FetchResult>;
  terms(kind: "categories" | "tags", ids: number[]): Promise<FetchResult>;
};
export function normalizeSourceSite(value: string): string {
  const url = new URL(value);
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash)
    throw new Error("Source must be an explicit HTTPS site, without credentials/query/fragment");
  return url.href.replace(/\/+$/, "") + "/";
}
/** Public endpoint allowlist only: no method, headers, arbitrary URL or auth parameters. */
export function createReadClient(options: {
  baseUrl: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  retries?: number;
  sleep?: (ms: number) => Promise<void>;
}): ReadClient {
  const sourceSite = normalizeSourceSite(options.baseUrl);
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeout = options.timeoutMs ?? 20000;
  const retries = options.retries ?? 2;
  if (
    !Number.isInteger(retries) ||
    retries < 0 ||
    retries > 2 ||
    !Number.isInteger(timeout) ||
    timeout < 1 ||
    timeout > 30000
  )
    throw new Error("Probe permits at most two retries and a 30s timeout");
  const sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  const attempts: RequestAttempt[] = [];
  const validIds = (ids: number[]) => {
    if (
      !ids.length ||
      ids.length > 20 ||
      new Set(ids).size !== ids.length ||
      ids.some((id) => !Number.isSafeInteger(id) || id <= 0)
    )
      throw new Error("Expected 1–20 distinct positive IDs");
    return ids;
  };
  async function get(resource: string, params: Record<string, string>): Promise<FetchResult> {
    const url = new URL(`wp-json/wp/v2/${resource}`, sourceSite);
    url.search = new URLSearchParams({ context: "view", ...params }).toString();
    for (let attempt = 0; attempt <= retries; attempt++) {
      let retryable = true;
      let status: number | null = null;
      try {
        const response = await fetchImpl(url, {
          method: "GET",
          credentials: "omit",
          redirect: "error",
          headers: { Accept: "application/json" },
          signal: AbortSignal.timeout(timeout),
        });
        status = response.status;
        retryable = status === 408 || status === 429 || status >= 500;
        if (!response.ok) {
          await response.body?.cancel();
          throw new Error(`HTTP ${status}`);
        }
        retryable = false;
        const maxBytes = 4 * 1024 * 1024;
        if (Number(response.headers.get("content-length")) > maxBytes) {
          await response.body?.cancel();
          throw new Error("Response exceeds 4 MiB staging limit");
        }
        const reader = response.body?.getReader();
        if (!reader) throw new Error("Empty response body");
        const chunks: Uint8Array[] = [];
        let bytes = 0;
        while (true) {
          const chunk = await reader.read();
          if (chunk.done) break;
          bytes += chunk.value.length;
          if (bytes > maxBytes) {
            await reader.cancel();
            throw new Error("Response exceeds 4 MiB staging limit");
          }
          chunks.push(chunk.value);
        }
        const data: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        const count = (name: string) => {
          const value = response.headers.get(name);
          return value !== null && /^\d+$/.test(value) ? Number(value) : null;
        };
        attempts.push({ url: url.href, attempt: attempt + 1, status, error: null });
        return {
          data,
          url: url.href,
          total: count("x-wp-total"),
          totalPages: count("x-wp-totalpages"),
        };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        attempts.push({ url: url.href, attempt: attempt + 1, status, error: message });
        if (!retryable || attempt === retries) throw new Error(`${url.href}: ${message}`);
        // Bounded backoff; no automatic pagination or redirect following.
        await sleep(250 * 2 ** attempt);
      }
    }
    throw new Error("Unreachable retry state");
  }
  const collection = (resource: "media" | "categories" | "tags", ids: number[]) =>
    get(resource, { include: validIds(ids).join(","), per_page: String(ids.length), page: "1" });
  return {
    sourceSite,
    attempts,
    post: (id) => get(`posts/${validIds([id])[0]}`, { _embed: "wp:featuredmedia,wp:term" }),
    media: (ids) => collection("media", ids),
    terms: (kind, ids) => {
      if (kind !== "categories" && kind !== "tags")
        throw new Error("Unsupported public taxonomy endpoint");
      return collection(kind, ids);
    },
  };
}
