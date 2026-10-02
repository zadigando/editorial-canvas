import type { PublicCase, PublicCaseItem } from "./contracts.ts";
import { createIsomorphicFn } from "@tanstack/react-start";

type PublicCasesPage = {
  items: PublicCaseItem[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
};

function searchUrl(q: string, page?: number) {
  const params = new URLSearchParams({ scope: "case", q });
  if (page !== undefined) params.set("page", String(page));
  return `/api/public-search?${params.toString()}`;
}

export const loadPublicCases = createIsomorphicFn()
  .server(async (): Promise<PublicCaseItem[]> => {
    const { publicCases } = await import("../server/editorial/public-cases.ts");
    return publicCases();
  })
  .client(async (): Promise<PublicCaseItem[]> => {
    const response = await fetch("/api/public-cases", { cache: "no-store" });
    if (!response.ok) throw new Error("Cases indisponíveis");
    return response.json();
  });

export const loadPublicCasesSearchPreview = createIsomorphicFn()
  .server(async (q: string): Promise<PublicCaseItem[]> => {
    const { publicSearchPreview } = await import("../server/editorial/public-search.ts");
    return publicSearchPreview("case", q) as Promise<PublicCaseItem[]>;
  })
  .client(async (q: string): Promise<PublicCaseItem[]> => {
    const response = await fetch(searchUrl(q), { cache: "no-store" });
    if (!response.ok) throw new Error("Busca indisponível.");
    const body = (await response.json()) as { items: PublicCaseItem[] };
    return body.items;
  });

export const loadPublicCasesSearchPage = createIsomorphicFn()
  .server(async (q: string, page: number): Promise<PublicCasesPage> => {
    const { publicSearchPage } = await import("../server/editorial/public-search.ts");
    return publicSearchPage("case", q, page) as Promise<PublicCasesPage>;
  })
  .client(async (q: string, page: number): Promise<PublicCasesPage> => {
    const response = await fetch(searchUrl(q, page), { cache: "no-store" });
    if (!response.ok) throw new Error("Busca indisponível.");
    return response.json();
  });

export const loadPublicCase = createIsomorphicFn()
  .server(async (path: string): Promise<PublicCase | null> => {
    const { publicCase } = await import("../server/editorial/public-cases.ts");
    return publicCase(path);
  })
  .client(async (path: string): Promise<PublicCase | null> => {
    const response = await fetch(`/api/public-cases?path=${encodeURIComponent(path)}`, {
      cache: "no-store",
    });
    if (response.status === 404) return null;
    if (!response.ok) throw new Error("Case indisponível");
    return response.json();
  });
