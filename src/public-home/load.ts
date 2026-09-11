import { createIsomorphicFn } from "@tanstack/react-start";
import type { PublicHomeProjection } from "./contracts.ts";

export const loadPublicHome = createIsomorphicFn()
  .server(async (): Promise<PublicHomeProjection> => {
    const { publicHome } = await import("../server/editorial/public-home.ts");
    return publicHome();
  })
  .client(async (): Promise<PublicHomeProjection> => {
    const response = await fetch("/api/public-home", { cache: "no-store" });
    if (!response.ok) throw new Error("A prova editorial está temporariamente indisponível.");
    return response.json();
  });
