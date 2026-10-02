import { useRouterState } from "@tanstack/react-router";
import { Search } from "lucide-react";
import { useState } from "react";
import { searchScopeForPathname } from "./search-scope";

/**
 * Mobile search — integrated into the existing hamburger/menu drawer
 * (Header.tsx's Sheet), never a standalone icon beside the logo in the
 * compact mobile Header. Submitting goes to the exact same q-backed
 * archive route desktop's HeaderSearch uses (shared searchScopeForPathname
 * — "no separate mobile implementation with different semantics"), just
 * without the live preview (no room for a floating panel inside an
 * already-open drawer) — Enter/submit navigates straight to the full
 * results page, same as desktop's Enter behavior.
 *
 * Renders nothing when the current section doesn't support search — same
 * "absent entirely if not applicable" discipline already used for
 * Instagram/the WhatsApp CTA elsewhere in Header.tsx.
 */
export function MobileSearchField({ onSubmit }: { onSubmit: () => void }) {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const config = searchScopeForPathname(pathname);
  const [value, setValue] = useState("");
  if (!config) return null;
  return (
    <li className="border-b border-rule pb-5">
      <form
        role="search"
        aria-label={config.triggerLabel}
        className="flex items-center gap-3 border border-rule px-4 py-3"
        onSubmit={(event) => {
          event.preventDefault();
          const trimmed = value.trim();
          if (!trimmed) return;
          onSubmit();
          window.location.href = `${config.archivePath}?q=${encodeURIComponent(trimmed)}`;
        }}
      >
        <Search aria-hidden className="size-4 shrink-0 text-muted-foreground" />
        <label htmlFor="mobile-search-input" className="sr-only">
          {config.triggerLabel}
        </label>
        <input
          id="mobile-search-input"
          type="search"
          value={value}
          onChange={(event) => setValue(event.target.value)}
          placeholder={config.triggerLabel}
          className="w-full border-0 bg-transparent text-base text-foreground outline-none placeholder:text-muted-foreground"
        />
      </form>
    </li>
  );
}
