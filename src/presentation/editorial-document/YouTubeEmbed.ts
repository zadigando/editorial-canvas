import { createElement as h, type ReactElement } from "react";
import type { EditorialBlock } from "../../content/domain/document.ts";

type Embed = Extract<EditorialBlock, { type: "embed" }>;
/** Delivery is constructed from the allowlisted provider/ID; originalUrl remains provenance. */
export function YouTubeEmbed({ embed }: { embed: Embed }): ReactElement {
  if (embed.provider !== "youtube" || !/^[A-Za-z0-9_-]{11}$/.test(embed.resourceId))
    throw new Error("Invalid editorial embed reference");
  return h(
    "div",
    { className: "mm-document-embed" },
    h("iframe", {
      src: `https://www.youtube-nocookie.com/embed/${embed.resourceId}`,
      title: `Vídeo do YouTube (${embed.resourceId})`,
      loading: "lazy",
      allow: "fullscreen",
      allowFullScreen: true,
      referrerPolicy: "strict-origin-when-cross-origin",
    }),
  );
}
