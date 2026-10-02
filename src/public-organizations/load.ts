import { createIsomorphicFn } from "@tanstack/react-start";
import type { PublicOrganization, PublicOrganizationItem } from "./contracts.ts";

type PublicOrganizationsPage = {
  items: PublicOrganizationItem[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
};

function searchUrl(q: string, page?: number) {
  const params = new URLSearchParams({ scope: "organization", q });
  if (page !== undefined) params.set("page", String(page));
  return `/api/public-search?${params.toString()}`;
}

export const loadPublicOrganizations = createIsomorphicFn()
  .server(async (): Promise<PublicOrganizationItem[]> => {
    const { publicOrganizations } = await import("../server/editorial/public-organizations.ts");
    return publicOrganizations();
  })
  .client(async (): Promise<PublicOrganizationItem[]> => {
    const response = await fetch("/api/public-organizations", { cache: "no-store" });
    if (!response.ok) throw new Error("Não foi possível carregar os clientes.");
    return response.json();
  });

export const loadPublicOrganizationsSearchPreview = createIsomorphicFn()
  .server(async (q: string): Promise<PublicOrganizationItem[]> => {
    const { publicSearchPreview } = await import("../server/editorial/public-search.ts");
    return publicSearchPreview("organization", q) as Promise<PublicOrganizationItem[]>;
  })
  .client(async (q: string): Promise<PublicOrganizationItem[]> => {
    const response = await fetch(searchUrl(q), { cache: "no-store" });
    if (!response.ok) throw new Error("Busca indisponível.");
    const body = (await response.json()) as { items: PublicOrganizationItem[] };
    return body.items;
  });

export const loadPublicOrganizationsSearchPage = createIsomorphicFn()
  .server(async (q: string, page: number): Promise<PublicOrganizationsPage> => {
    const { publicSearchPage } = await import("../server/editorial/public-search.ts");
    return publicSearchPage("organization", q, page) as Promise<PublicOrganizationsPage>;
  })
  .client(async (q: string, page: number): Promise<PublicOrganizationsPage> => {
    const response = await fetch(searchUrl(q, page), { cache: "no-store" });
    if (!response.ok) throw new Error("Busca indisponível.");
    return response.json();
  });

export const loadPublicOrganization = createIsomorphicFn()
  .server(async (path: string): Promise<PublicOrganization | null> => {
    const { publicOrganization } = await import("../server/editorial/public-organizations.ts");
    return publicOrganization(path);
  })
  .client(async (path: string): Promise<PublicOrganization | null> => {
    const response = await fetch(`/api/public-organizations?path=${encodeURIComponent(path)}`, {
      cache: "no-store",
    });
    if (response.status === 404) return null;
    if (!response.ok) throw new Error("Não foi possível carregar o cliente.");
    return response.json();
  });
