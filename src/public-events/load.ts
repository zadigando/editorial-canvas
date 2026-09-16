import type { PublicEvent, PublicEventItem } from "./contracts.ts";
import { createIsomorphicFn } from "@tanstack/react-start";

export const loadPublicEvents = createIsomorphicFn()
  .server(async (): Promise<PublicEventItem[]> => {
    const { publicEvents } = await import("../server/editorial/public-events.ts");
    return publicEvents();
  })
  .client(async (): Promise<PublicEventItem[]> => {
    const response = await fetch("/api/public-events", { cache: "no-store" });
    if (!response.ok) throw new Error("Eventos indisponíveis");
    return response.json();
  });

export const loadPublicEvent = createIsomorphicFn()
  .server(async (path: string): Promise<PublicEvent | null> => {
    const { publicEvent } = await import("../server/editorial/public-events.ts");
    return publicEvent(path);
  })
  .client(async (path: string): Promise<PublicEvent | null> => {
    const response = await fetch(`/api/public-events?path=${encodeURIComponent(path)}`, {
      cache: "no-store",
    });
    if (response.status === 404) return null;
    if (!response.ok) throw new Error("Evento indisponível");
    return response.json();
  });
