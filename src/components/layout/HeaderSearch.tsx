import * as PopoverPrimitive from "@radix-ui/react-popover";
import { useRouterState } from "@tanstack/react-router";
import { Search, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { createNativeMediaResolver } from "../../rendering/editorial-document/resolve-native-media";
import { type SearchScope, searchScopeForPathname } from "./search-scope";

type SearchResultItem = {
  path: string;
  title?: string;
  name?: string;
  year?: string | null;
  publishedAt?: string;
  editorialDate?: string | null;
  servingOrigin?: string;
  cover?: {
    mediaId: string;
    alt: string;
    sourceDimensions: { width: number; height: number };
  } | null;
  logo?: {
    mediaId: string;
    alt: string;
    sourceDimensions: { width: number; height: number };
  } | null;
  organizations?: { displayName: string; role: string }[];
};

function resultThumbnail(item: SearchResultItem) {
  const media = item.cover ?? item.logo;
  if (!media || !item.servingOrigin) return null;
  return (
    createNativeMediaResolver(item.servingOrigin)({
      role: "body",
      source: "native",
      mediaId: media.mediaId,
      alt: media.alt,
      caption: [],
      sourceDimensions: media.sourceDimensions,
    })?.src ?? null
  );
}

function resultSecondaryLabel(scope: SearchScope, item: SearchResultItem) {
  if (scope === "release" || scope === "editorial") {
    const date = item.editorialDate ?? item.publishedAt;
    if (!date) return null;
    return new Date(date).toLocaleDateString("pt-BR", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    });
  }
  if (scope === "case") {
    const organization = item.organizations?.find((o) => o.role === "operation-client");
    return [organization?.displayName, item.year].filter(Boolean).join(" · ") || null;
  }
  return null;
}

/** Simple token-equality debounce: the previous pending timeout is cleared
 * whenever the query changes, so only the last keystroke in a typing burst
 * ever fires a request. */
const DEBOUNCE_MS = 300;
/** Avoids querying on a single stray keystroke — "require a sensible
 * minimum input length if useful to avoid waste". */
const MIN_QUERY_LENGTH = 2;

/** Desktop only — the trigger itself is hidden below `lg` (same breakpoint
 * Header already uses for its own desktop/mobile split) so the compact
 * mobile Header never gets a standalone search icon beside the logo; the
 * mobile drawer's own MobileSearchField covers the same need there. */
export function HeaderSearch() {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const config = searchScopeForPathname(pathname);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResultItem[]>([]);
  const [status, setStatus] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const inputRef = useRef<HTMLInputElement>(null);
  const listboxId = useId();

  useEffect(() => {
    if (!config || !open) return;
    const trimmed = query.trim();
    if (trimmed.length < MIN_QUERY_LENGTH) {
      setResults([]);
      setStatus("idle");
      return;
    }
    setStatus("loading");
    const controller = new AbortController();
    const timeout = setTimeout(() => {
      fetch(`/api/public-search?scope=${config.scope}&q=${encodeURIComponent(trimmed)}`, {
        signal: controller.signal,
        cache: "no-store",
      })
        .then((response) => {
          if (!response.ok) throw new Error("search unavailable");
          return response.json() as Promise<{ items: SearchResultItem[] }>;
        })
        .then((body) => {
          setResults(body.items);
          setStatus("ready");
        })
        .catch((error: unknown) => {
          if (error instanceof DOMException && error.name === "AbortError") return;
          setResults([]);
          setStatus("error");
        });
    }, DEBOUNCE_MS);
    return () => {
      clearTimeout(timeout);
      controller.abort();
    };
  }, [config, open, query]);

  if (!config) return null;

  const fullResultsHref = `${config.archivePath}?q=${encodeURIComponent(query.trim())}`;

  function submit() {
    if (!query.trim()) return;
    window.location.href = fullResultsHref;
  }

  return (
    <PopoverPrimitive.Root
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) {
          setQuery("");
          setResults([]);
          setStatus("idle");
        }
      }}
    >
      <PopoverPrimitive.Trigger
        className="hidden shrink-0 items-center text-foreground transition-colors hover:text-brand-accent lg:inline-flex"
        aria-label={config.triggerLabel}
      >
        <Search aria-hidden className="size-5" />
      </PopoverPrimitive.Trigger>
      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Content
          align="end"
          sideOffset={12}
          collisionPadding={16}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            inputRef.current?.focus();
          }}
          className="z-50 w-[min(26rem,calc(100vw-2rem))] border border-rule bg-background shadow-none outline-none data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0"
        >
          <div className="border-b border-rule p-4">
            <label htmlFor={`${listboxId}-input`} className="sr-only">
              {config.triggerLabel}
            </label>
            <div className="flex items-center gap-3">
              <Search aria-hidden className="size-4 shrink-0 text-muted-foreground" />
              <input
                ref={inputRef}
                id={`${listboxId}-input`}
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") submit();
                }}
                placeholder={config.triggerLabel}
                role="combobox"
                aria-expanded={results.length > 0}
                aria-controls={listboxId}
                aria-autocomplete="list"
                className="w-full border-0 bg-transparent font-sans text-base text-foreground outline-none placeholder:text-muted-foreground"
              />
              {query ? (
                <button
                  type="button"
                  onClick={() => {
                    setQuery("");
                    inputRef.current?.focus();
                  }}
                  aria-label="Limpar busca"
                  className="shrink-0 text-muted-foreground transition-colors hover:text-brand-accent"
                >
                  <X aria-hidden className="size-4" />
                </button>
              ) : null}
            </div>
          </div>
          <div
            id={listboxId}
            role="listbox"
            aria-label="Resultados da busca"
            className="min-h-[3.5rem]"
          >
            {status === "loading" ? (
              <p className="px-4 py-5 text-sm text-muted-foreground" aria-live="polite">
                Buscando…
              </p>
            ) : status === "error" ? (
              <p className="px-4 py-5 text-sm text-muted-foreground" aria-live="polite">
                Não foi possível concluir a busca agora.
              </p>
            ) : query.trim().length >= MIN_QUERY_LENGTH &&
              results.length === 0 &&
              status === "ready" ? (
              <p className="px-4 py-5 text-sm text-muted-foreground" aria-live="polite">
                Nenhum resultado encontrado.
              </p>
            ) : results.length ? (
              <ul aria-live="polite">
                {results.map((item) => {
                  const thumbnail = resultThumbnail(item);
                  const secondary = resultSecondaryLabel(config.scope, item);
                  return (
                    <li key={item.path} role="option" aria-selected={false}>
                      <a
                        href={item.path}
                        className="flex items-center gap-4 border-b border-rule px-4 py-3 transition-colors last:border-b-0 hover:bg-surface"
                      >
                        <div className="h-12 w-16 shrink-0 overflow-hidden border border-rule bg-surface">
                          {thumbnail ? (
                            <img
                              src={thumbnail}
                              alt=""
                              loading="lazy"
                              decoding="async"
                              className="h-full w-full object-cover"
                            />
                          ) : null}
                        </div>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold leading-snug text-foreground">
                            {item.title ?? item.name}
                          </p>
                          {secondary ? (
                            <p className="meta mt-1 text-muted-foreground">{secondary}</p>
                          ) : null}
                        </div>
                      </a>
                    </li>
                  );
                })}
              </ul>
            ) : null}
          </div>
          {query.trim() ? (
            <a
              href={fullResultsHref}
              className="thread-hover-row block border-t border-rule px-4 py-3 text-sm font-semibold"
            >
              {config.allResultsLabel} <span aria-hidden>→</span>
            </a>
          ) : null}
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  );
}
