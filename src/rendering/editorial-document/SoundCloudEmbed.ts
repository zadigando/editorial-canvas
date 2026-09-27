import { createElement as h, type ReactElement } from "react";
import type { EditorialBlock } from "../../content/domain/document.ts";

type Embed = Extract<EditorialBlock, { type: "embed" }>;
/**
 * Delivery is constructed exclusively from the allowlisted provider/track ID,
 * exactly like `YouTubeEmbed`: `originalUrl` is provenance only and is never
 * used as (or copied into) the iframe `src`. Presentation parameters are a
 * small fixed, hardcoded set matching the archived player's configuration —
 * never read from `originalUrl`'s query string — and autoplay is never
 * permitted.
 */
export function SoundCloudEmbed({ embed }: { embed: Embed }): ReactElement {
  if (embed.provider !== "soundcloud" || !/^[1-9][0-9]*$/.test(embed.resourceId))
    throw new Error("Invalid editorial embed reference");
  const trackUrl = `https://api.soundcloud.com/tracks/${embed.resourceId}`;
  const playerUrl =
    `https://w.soundcloud.com/player/?url=${encodeURIComponent(trackUrl)}` +
    "&auto_play=false&hide_related=false&show_comments=true&show_user=true" +
    "&show_reposts=false&show_teaser=true&visual=true";
  return h(
    "div",
    { className: "mm-document-embed mm-document-embed--soundcloud" },
    h("iframe", {
      src: playerUrl,
      title: `Áudio do SoundCloud (${embed.resourceId})`,
      loading: "lazy",
      frameBorder: "0",
      scrolling: "no",
      referrerPolicy: "strict-origin-when-cross-origin",
    }),
  );
}
