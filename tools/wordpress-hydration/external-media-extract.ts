/**
 * Extracts externally-hosted (non-WordPress-attachment) inline <img>
 * references from an immutable archived rendered_html document — the
 * "direct" wordpress_archive_assets.variant_role case body-transform.ts's
 * resolveLegacyImage already resolves by exact source URL (see
 * ArchiveAssetIndex.byExactSourceUrl in body-transform.ts) once a matching
 * archive row exists. Pure and read-only: no fetch, no I/O, no mutation —
 * the caller decides what to do with the result.
 *
 * `url` here is captured verbatim from the `src` attribute, never
 * normalized/trimmed, because it must byte-for-byte match what
 * normalize-body.ts's own legacy-image extraction later hands to
 * byExactSourceUrl — any difference (even a trailing-slash or query-string
 * change) would make the archived asset row silently unresolvable.
 */
import { parseFragment, type DefaultTreeAdapterTypes } from "parse5";

export type ExternalInlineImageRef = {
  /** 1-based, document order. */
  ordinal: number;
  url: string;
  host: string;
  caption: string;
};

type Node = DefaultTreeAdapterTypes.Node;
type Element = DefaultTreeAdapterTypes.Element;

const children = (node: Node): Node[] => ("childNodes" in node ? node.childNodes : []);
const isElement = (node: Node): node is Element => "tagName" in node;
const attrOf = (el: Element, name: string): string | null =>
  el.attrs.find((a) => a.name === name)?.value ?? null;
const textOf = (node: Node): string => (node.nodeName === "#text" && "value" in node ? node.value : "");

/**
 * Finds every <img> whose src resolves to exactly `expectedHost`, in
 * document order, together with the caption text this agency's
 * press-release template always places immediately after it inside the
 * same <strong> wrapper (`<img/><br/>CAPTION</strong>`). Fails closed
 * (throws) rather than guessing: a host-matching <img> whose surrounding
 * structure doesn't match that exact wrapper shape is reported as an
 * error, never silently skipped or given a fabricated/empty caption — the
 * caller must treat that as "the archived structure changed since this was
 * last reviewed," not as "no caption available."
 */
export function extractExternalInlineImages(
  renderedHtml: string,
  expectedHost: string,
): ExternalInlineImageRef[] {
  const fragment = parseFragment(renderedHtml);
  const refs: ExternalInlineImageRef[] = [];
  let ordinal = 0;

  const visit = (node: Node, parent: Node | null): void => {
    if (isElement(node) && node.tagName === "img") {
      const src = attrOf(node, "src");
      if (src !== null) {
        let host: string;
        try {
          host = new URL(src).host;
        } catch {
          throw new Error(`external image src is not an absolute URL: ${src}`);
        }
        if (host === expectedHost) {
          ordinal += 1;
          if (!parent || !isElement(parent) || parent.tagName !== "strong")
            throw new Error(
              `external image #${ordinal} (${src}) is not wrapped in the expected <strong> caption block`,
            );
          const siblings = children(parent);
          const imgIndex = siblings.indexOf(node);
          let next = imgIndex + 1;
          const maybeBr = next < siblings.length ? siblings[next]! : null;
          if (maybeBr && isElement(maybeBr) && maybeBr.tagName === "br") next += 1;
          let caption = "";
          for (; next < siblings.length; next++) {
            const sibling = siblings[next]!;
            if (isElement(sibling)) break;
            caption += textOf(sibling);
          }
          caption = caption.trim();
          if (!caption)
            throw new Error(`external image #${ordinal} (${src}) has no caption text in its expected position`);
          refs.push({ ordinal, url: src, host, caption });
        }
      }
    }
    for (const child of children(node)) visit(child, node);
  };
  visit(fragment, null);

  return refs;
}
