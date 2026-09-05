import {
  INVENTORY_SOURCE_SITE,
  inventoryPostSchema,
  type InventoryPostSource,
} from "../wordpress-inventory/contracts.ts";
import { assertInventorySource } from "../wordpress-inventory/read-client.ts";
import {
  FEASIBILITY_MAX_REQUESTS,
  FEASIBILITY_MAX_RESPONSE_BYTES,
  type FeasibilityRequestLogEntry,
} from "./contracts.ts";

export type FeasibilityClient = {
  readonly sourceSite: typeof INVENTORY_SOURCE_SITE;
  readonly requests: FeasibilityRequestLogEntry[];
  postsByIds(ids: readonly number[]): Promise<InventoryPostSource[]>;
};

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
    throw new Error("Feasibility post fetch requires 1–100 distinct positive IDs");
  return [...ids];
}

/**
 * Narrow client scoped to exactly one endpoint (a single batched `posts`
 * collection lookup by ID) with its own independent, small request budget —
 * never shared with wordpress-inventory's client. Replicates the exact
 * Slice-12 request-budget fix: the cap is checked, and only then incremented,
 * immediately before each physical fetch attempt (including retries), so a
 * blocked attempt is never issued and never recorded as successful.
 */
export function createFeasibilityClient(
  options: {
    sourceSite?: string;
    fetchImpl?: typeof fetch;
    timeoutMs?: number;
    retries?: number;
    maxResponseBytes?: number;
    maxRequests?: number;
    sleep?: (ms: number) => Promise<void>;
  } = {},
): FeasibilityClient {
  const sourceSite = assertInventorySource(options.sourceSite ?? INVENTORY_SOURCE_SITE);
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? 30_000;
  const retries = options.retries ?? 2;
  const maxResponseBytes = options.maxResponseBytes ?? FEASIBILITY_MAX_RESPONSE_BYTES;
  const maxRequests = options.maxRequests ?? FEASIBILITY_MAX_REQUESTS;
  const sleep =
    options.sleep ?? ((ms: number) => new Promise((resolve) => setTimeout(resolve, ms)));
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 30_000)
    throw new Error("Feasibility timeout must be between 1 and 30000 milliseconds");
  if (!Number.isInteger(retries) || retries < 0 || retries > 2)
    throw new Error("Feasibility permits at most two retries");
  if (!Number.isInteger(maxResponseBytes) || maxResponseBytes < 1)
    throw new Error("Feasibility response-size cap must be a positive integer");
  if (!Number.isInteger(maxRequests) || maxRequests < 1 || maxRequests > FEASIBILITY_MAX_REQUESTS)
    throw new Error(`Feasibility request cap cannot exceed ${FEASIBILITY_MAX_REQUESTS}`);

  const requests: FeasibilityRequestLogEntry[] = [];
  let requestAttempts = 0;

  function urlFor(ids: readonly number[]): URL {
    const valid = validateIds(ids);
    const url = new URL("wp-json/wp/v2/posts", sourceSite);
    url.search = new URLSearchParams({
      context: "view",
      include: valid.join(","),
      per_page: String(valid.length),
      orderby: "include",
      status: "publish",
      _fields:
        "id,date,date_gmt,modified,modified_gmt,slug,link,status,author,categories,tags,featured_media,title,content",
    }).toString();
    if (url.origin !== new URL(sourceSite).origin) throw new Error("Foreign feasibility endpoint");
    return url;
  }

  async function get(url: URL): Promise<unknown> {
    for (let attempt = 0; attempt <= retries; attempt++) {
      if (requestAttempts >= maxRequests)
        throw new Error("Feasibility hard HTTP request-attempt cap reached");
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
          throw new Error(`Response exceeds ${maxResponseBytes} byte feasibility limit`);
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
            throw new Error(`Response exceeds ${maxResponseBytes} byte feasibility limit`);
          }
          chunks.push(chunk.value);
        }
        const data: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        requests.push({
          endpoint: "posts",
          url: url.href,
          attempt: attempt + 1,
          status,
          bytes,
          error: null,
        });
        return data;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        requests.push({
          endpoint: "posts",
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
    throw new Error("Unreachable feasibility retry state");
  }

  return {
    sourceSite,
    requests,
    async postsByIds(ids) {
      const url = urlFor(ids);
      const data = await get(url);
      if (!Array.isArray(data)) throw new Error("Feasibility posts response is not an array");
      return data.map((value) => {
        const parsed = inventoryPostSchema.safeParse(value);
        if (!parsed.success) throw new Error("Feasibility posts response contains invalid data");
        return parsed.data;
      });
    },
  };
}
