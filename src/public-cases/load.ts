import type { PublicCase, PublicCaseItem } from "./contracts.ts";
import { createIsomorphicFn } from "@tanstack/react-start";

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
