import {
  INVENTORY_MAX_REQUESTS,
  INVENTORY_MAX_RESPONSE_BYTES,
  INVENTORY_SOURCE_SITE,
  type InventoryRequest,
  type InventoryResponse,
} from "./contracts.ts";

export type InventoryClient = {
  readonly sourceSite: typeof INVENTORY_SOURCE_SITE;
  readonly requests: InventoryRequest[];
  postsPage(page: number, perPage: number): Promise<InventoryResponse>;
  terms(kind: "categories" | "tags", ids: readonly number[]): Promise<InventoryResponse>;
  media(ids: readonly number[]): Promise<InventoryResponse>;
  mediaLibraryTotal(): Promise<InventoryResponse>;
};

export function assertInventorySource(value: string): typeof INVENTORY_SOURCE_SITE {
  const parsed = new URL(value);
  if (
    parsed.href !== INVENTORY_SOURCE_SITE ||
    parsed.protocol !== "https:" ||
    parsed.username ||
    parsed.password ||
    parsed.search ||
    parsed.hash
  )
    throw new Error(`Inventory source must be exactly ${INVENTORY_SOURCE_SITE}`);
  return INVENTORY_SOURCE_SITE;
}

function integer(value: string | null): number | null {
  return value !== null && /^\d+$/.test(value) ? Number(value) : null;
}

function validateIds(ids: readonly number[]): number[] {
  if (
    ids.length === 0 ||
    ids.length > 100 ||
    new Set(ids).size !== ids.length ||
    ids.some((id) => !Number.isSafeInteger(id) || id <= 0)
  )
    throw new Error("Inventory metadata requests require 1–100 distinct positive IDs");
  return [...ids];
}

type Endpoint = InventoryRequest["endpoint"];

export function createInventoryClient(
  options: {
    sourceSite?: string;
    fetchImpl?: typeof fetch;
    timeoutMs?: number;
    retries?: number;
    maxResponseBytes?: number;
    maxRequests?: number;
    sleep?: (ms: number) => Promise<void>;
  } = {},
): InventoryClient {
  const sourceSite = assertInventorySource(options.sourceSite ?? INVENTORY_SOURCE_SITE);
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? 30_000;
  const retries = options.retries ?? 2;
  const maxResponseBytes = options.maxResponseBytes ?? INVENTORY_MAX_RESPONSE_BYTES;
  const maxRequests = options.maxRequests ?? INVENTORY_MAX_REQUESTS;
  const sleep =
    options.sleep ?? ((ms: number) => new Promise((resolve) => setTimeout(resolve, ms)));
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 30_000)
    throw new Error("Inventory timeout must be between 1 and 30000 milliseconds");
  if (!Number.isInteger(retries) || retries < 0 || retries > 2)
    throw new Error("Inventory permits at most two retries");
  if (!Number.isInteger(maxResponseBytes) || maxResponseBytes < 1)
    throw new Error("Inventory response-size cap must be a positive integer");
  if (!Number.isInteger(maxRequests) || maxRequests < 1 || maxRequests > INVENTORY_MAX_REQUESTS)
    throw new Error(`Inventory request cap cannot exceed ${INVENTORY_MAX_REQUESTS}`);

  const requests: InventoryRequest[] = [];
  let requestAttempts = 0;

  function urlFor(endpoint: Endpoint, params: Record<string, string>): URL {
    const resource =
      endpoint === "posts"
        ? "posts"
        : endpoint === "categories"
          ? "categories"
          : endpoint === "tags"
            ? "tags"
            : endpoint === "media" || endpoint === "media-total"
              ? "media"
              : null;
    if (!resource) throw new Error("Unsupported WordPress inventory endpoint");
    const url = new URL(`wp-json/wp/v2/${resource}`, sourceSite);
    url.search = new URLSearchParams({ context: "view", ...params }).toString();
    if (url.origin !== new URL(sourceSite).origin) throw new Error("Foreign inventory endpoint");
    return url;
  }

  async function get(
    endpoint: Endpoint,
    params: Record<string, string>,
  ): Promise<InventoryResponse> {
    const url = urlFor(endpoint, params);
    for (let attempt = 0; attempt <= retries; attempt++) {
      if (requestAttempts >= maxRequests)
        throw new Error("Inventory hard HTTP request-attempt cap reached");
      requestAttempts += 1;
      let status: number | null = null;
      let retryable = true;
      try {
        const response = await fetchImpl(url, {
          method: "GET",
          credentials: "omit",
          redirect: "error",
          headers: { Accept: "application/json" },
          signal: AbortSignal.timeout(timeoutMs),
        });
        status = response.status;
        retryable = status === 408 || status === 429 || status >= 500;
        if (response.redirected) {
          await response.body?.cancel();
          throw new Error("Redirected response refused");
        }
        if (!response.ok) {
          await response.body?.cancel();
          throw new Error(`HTTP ${status}`);
        }
        retryable = false;
        const declared = integer(response.headers.get("content-length"));
        if (declared !== null && declared > maxResponseBytes) {
          await response.body?.cancel();
          throw new Error(`Response exceeds ${maxResponseBytes} byte inventory limit`);
        }
        const reader = response.body?.getReader();
        if (!reader) throw new Error("Empty response body");
        const chunks: Uint8Array[] = [];
        let bytes = 0;
        while (true) {
          const chunk = await reader.read();
          if (chunk.done) break;
          bytes += chunk.value.length;
          if (bytes > maxResponseBytes) {
            await reader.cancel();
            throw new Error(`Response exceeds ${maxResponseBytes} byte inventory limit`);
          }
          chunks.push(chunk.value);
        }
        const data: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        requests.push({
          endpoint,
          url: url.href,
          attempt: attempt + 1,
          status,
          bytes,
          error: null,
        });
        return {
          data,
          total: integer(response.headers.get("x-wp-total")),
          totalPages: integer(response.headers.get("x-wp-totalpages")),
          url: url.href,
        };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        requests.push({
          endpoint,
          url: url.href,
          attempt: attempt + 1,
          status,
          bytes: null,
          error: message,
        });
        if (!retryable || attempt === retries) throw new Error(`${url.href}: ${message}`);
        await sleep(300 * 2 ** attempt);
      }
    }
    throw new Error("Unreachable inventory retry state");
  }

  const collection = (endpoint: "categories" | "tags" | "media", ids: readonly number[]) => {
    const valid = validateIds(ids);
    return get(endpoint, {
      include: valid.join(","),
      per_page: String(valid.length),
      page: "1",
      orderby: "id",
      order: "asc",
      _fields:
        endpoint === "media"
          ? "id,mime_type,source_url,alt_text,caption,media_details"
          : "id,name,slug,taxonomy",
    });
  };

  return {
    sourceSite,
    requests,
    postsPage(page, perPage) {
      if (!Number.isInteger(page) || page < 1) throw new Error("Invalid post page");
      if (!Number.isInteger(perPage) || perPage < 1 || perPage > 100)
        throw new Error("Post page size must be 1–100");
      return get("posts", {
        page: String(page),
        per_page: String(perPage),
        orderby: "id",
        order: "asc",
        status: "publish",
        _fields:
          "id,date,date_gmt,modified,modified_gmt,slug,link,status,author,categories,tags,featured_media,title,content",
      });
    },
    terms: collection,
    media: (ids) => collection("media", ids),
    mediaLibraryTotal: () =>
      get("media-total", { page: "1", per_page: "1", _fields: "id", orderby: "id" }),
  };
}
