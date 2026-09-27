import { createElement as h, type ReactElement, type ReactNode } from "react";
import type {
  AnyEditorialBlock,
  EditorialDocument,
  EditorialInline,
} from "../../content/domain/document.ts";
import { isDocumentLinkUrl } from "../../content/domain/document-urls.ts";
import { resolveBodyImage, type EditorialMediaResolver, type RendererDiagnostic } from "./media.ts";
import { YouTubeEmbed } from "./YouTubeEmbed.ts";
import { SoundCloudEmbed } from "./SoundCloudEmbed.ts";

/** Only what's already legitimately available at render time — no raw source internals. */
export type UnavailableMediaContext = {
  path: string;
  diagnostics: RendererDiagnostic[];
};

export type EditorialDocumentRendererProps = {
  /** Trusted document; untrusted callers must first use validateEditorialRenderInput. */
  document: EditorialDocument;
  mediaResolver: EditorialMediaResolver;
  /** Caller-supplied presentation for an image that could not be resolved/is unsafe to
   * show — the generic renderer carries no built-in copy for this (review vs. public
   * callers render entirely different things here; see ArticleReviewPage for review's). */
  renderUnavailableMedia: (context: UnavailableMediaContext) => ReactNode;
};

function unreachable(value: never): never {
  throw new Error("Unsupported editorial document node");
}
function safeAnchor(href: string, content: ReactNode, key: string | number): ReactElement {
  if (!isDocumentLinkUrl(href)) throw new Error("Invalid editorial link");
  // Native same-context navigation for internal/external/mailto. No implicit new tabs.
  return h("a", { href, key }, content);
}
function renderInlines(nodes: EditorialInline[]): ReactNode[] {
  return nodes.map((node, index) => {
    switch (node.type) {
      case "text":
        return node.text;
      case "strong":
        return h("strong", { key: index }, renderInlines(node.children));
      case "emphasis":
        return h("em", { key: index }, renderInlines(node.children));
      case "link":
        return safeAnchor(node.href, renderInlines(node.children), index);
      case "line-break":
        return h("br", { key: index });
      default:
        return unreachable(node);
    }
  });
}
function renderBlock(
  block: AnyEditorialBlock,
  index: number,
  mediaResolver: EditorialMediaResolver,
  renderUnavailableMedia: EditorialDocumentRendererProps["renderUnavailableMedia"],
  isFirstHeading: boolean,
): ReactElement {
  switch (block.type) {
    case "paragraph":
      return h("p", { key: index }, renderInlines(block.content));
    case "heading": {
      const tag = ({ 2: "h2", 3: "h3", 4: "h4", 5: "h5", 6: "h6" } as const)[block.level];
      if (!tag) throw new Error("Invalid editorial body heading");
      return h(
        tag,
        { key: index, className: isFirstHeading ? "mm-first-heading" : undefined },
        renderInlines(block.content),
      );
    }
    case "unordered-list":
      return h(
        "ul",
        { key: index },
        block.items.map((item, i) => h("li", { key: i }, renderInlines(item))),
      );
    case "nested-unordered-list":
      return h(
        "ul",
        { key: index },
        block.items.map((item, i) =>
          h(
            "li",
            { key: i },
            renderInlines(item.content),
            item.children.length
              ? h(
                  "ul",
                  null,
                  item.children.map((child, ci) => h("li", { key: ci }, renderInlines(child))),
                )
              : null,
          ),
        ),
      );
    case "ordered-list":
      return h(
        "ol",
        { key: index, start: block.start },
        block.items.map((item, i) => h("li", { key: i }, renderInlines(item))),
      );
    case "blockquote":
      return h(
        "blockquote",
        { key: index },
        block.paragraphs.map((p, i) => h("p", { key: i }, renderInlines(p))),
      );
    case "horizontal-rule":
      return h("hr", { key: index });
    case "table":
      return h(
        "div",
        { key: index, className: "mm-table-scroll" },
        h(
          "table",
          null,
          h(
            "tbody",
            null,
            block.rows.map((row, rowIndex) =>
              h(
                "tr",
                { key: rowIndex },
                row.cells.map((cell, cellIndex) =>
                  h(
                    cell.kind === "header" ? "th" : "td",
                    {
                      key: cellIndex,
                      ...(cell.rowSpan > 1 ? { rowSpan: cell.rowSpan } : {}),
                      ...(cell.colSpan > 1 ? { colSpan: cell.colSpan } : {}),
                    },
                    cell.paragraphs.map((paragraph, pIndex) =>
                      h("p", { key: pIndex }, renderInlines(paragraph)),
                    ),
                  ),
                ),
              ),
            ),
          ),
        ),
      );
    case "embed":
      switch (block.provider) {
        case "youtube":
          return h(YouTubeEmbed, { key: index, embed: block });
        case "soundcloud":
          return h(SoundCloudEmbed, { key: index, embed: block });
        default:
          return unreachable(block);
      }
    case "image": {
      const resolved = resolveBodyImage(block.media, mediaResolver, `blocks.${index}.media`);
      let image: ReactNode;
      if (resolved.media) {
        image = h("img", {
          src: resolved.media.src,
          alt: block.media.alt!,
          width: resolved.media.intrinsicDimensions?.width,
          height: resolved.media.intrinsicDimensions?.height,
          loading: "lazy",
          decoding: "async",
        });
        if (block.media.link) image = safeAnchor(block.media.link, image, "image-link");
      } else
        image = renderUnavailableMedia({
          path: `blocks.${index}.media`,
          diagnostics: resolved.diagnostics,
        });
      return h(
        "figure",
        { key: index },
        image,
        block.media.caption.length
          ? h("figcaption", null, renderInlines(block.media.caption))
          : null,
      );
    }
    default:
      return unreachable(block);
  }
}

/** Generic rendering only. No entity, publication, migration, route or environment logic. */
export function EditorialDocumentRenderer({
  document,
  mediaResolver,
  renderUnavailableMedia,
}: EditorialDocumentRendererProps): ReactElement {
  // Every currently-defined document version renders through the exact same
  // block/image logic below — native media (v2) needs no separate rendering
  // path, only a resolver that understands its identity. A version this
  // renderer doesn't recognize at all still fails closed, exactly as before.
  if (document.version !== 1 && document.version !== 2)
    throw new Error("Unsupported editorial document version");
  // The first semantic heading — wherever it actually falls among paragraphs/
  // images/lists — reads with a smaller top gap than later ones; never
  // assumed to be the first rendered block.
  const firstHeadingIndex = document.blocks.findIndex((block) => block.type === "heading");
  return h(
    "div",
    { className: "mm-document" },
    document.blocks.map((block, index) =>
      renderBlock(block, index, mediaResolver, renderUnavailableMedia, index === firstHeadingIndex),
    ),
  );
}
