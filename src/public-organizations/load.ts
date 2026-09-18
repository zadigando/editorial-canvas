import { createIsomorphicFn } from "@tanstack/react-start";
import type { PublicOrganization, PublicOrganizationItem } from "./contracts.ts";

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
