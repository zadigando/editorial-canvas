import { Schema, type Node as ProseNode, type Mark, type NodeSpec } from "prosemirror-model";
import type {
  AnyEditorialBlock,
  EditorialDocument,
  EditorialInline,
} from "../../content/domain/document.ts";
import { isDocumentLinkUrl } from "../../content/domain/document-urls.ts";

const original = { original: { default: null }, shape: { default: null } };
const paragraph: NodeSpec = {
  content: "inline*",
  group: "block",
  attrs: original,
  parseDOM: [{ tag: "p" }],
  toDOM: () => ["p", 0],
};
/** Intentionally narrow: no layout, styling, nested lists or HTML escape hatch. */
export const bodySchema = new Schema({
  nodes: {
    doc: { content: "block+" },
    paragraph,
    heading: {
      content: "inline*",
      group: "block",
      defining: true,
      attrs: { ...original, level: { default: 2 } },
      parseDOM: [2, 3, 4, 5, 6].map((level) => ({ tag: `h${level}`, attrs: { level } })),
      toDOM: (node) => [`h${node.attrs["level"]}`, 0],
    },
    bullet_list: {
      content: "list_item+",
      group: "block",
      attrs: original,
      parseDOM: [{ tag: "ul" }],
      toDOM: () => ["ul", 0],
    },
    ordered_list: {
      content: "list_item+",
      group: "block",
      attrs: { ...original, start: { default: 1 } },
      parseDOM: [
        { tag: "ol", getAttrs: (dom) => ({ start: Number(dom.getAttribute("start") ?? 1) }) },
      ],
      toDOM: (node) => ["ol", { start: node.attrs["start"] }, 0],
    },
    list_item: {
      content: "paragraph",
      defining: true,
      parseDOM: [{ tag: "li" }],
      toDOM: () => ["li", 0],
    },
    blockquote: {
      content: "paragraph+",
      group: "block",
      defining: true,
      attrs: original,
      parseDOM: [{ tag: "blockquote" }],
      toDOM: () => ["blockquote", 0],
    },
    horizontal_rule: {
      group: "block",
      attrs: original,
      parseDOM: [{ tag: "hr" }],
      toDOM: () => ["hr"],
    },
    // Media references only enter from a validated existing document, never DOM paste.
    image: {
      content: "inline*",
      group: "block",
      defining: true,
      isolating: true,
      attrs: { ...original, media: {} },
      toDOM: () => [
        "figure",
        ["div", { contenteditable: "false" }, "Imagem existente — arquivo indisponível"],
        ["figcaption", 0],
      ],
    },
    youtube: {
      group: "block",
      atom: true,
      attrs: { ...original, resourceId: {}, originalUrl: {} },
      toDOM: () => ["div", { class: "body-video", contenteditable: "false" }, "Vídeo do YouTube"],
    },
    text: { group: "inline" },
    hard_break: {
      inline: true,
      group: "inline",
      selectable: false,
      parseDOM: [{ tag: "br" }],
      toDOM: () => ["br"],
    },
  },
  marks: {
    strong: {
      parseDOM: [
        { tag: "strong" },
        { tag: "b" },
        {
          style: "font-weight",
          getAttrs: (value) => (/^(bold(er)?|[6-9]00)$/.test(value) ? null : false),
        },
      ],
      toDOM: () => ["strong", 0],
    },
    em: {
      parseDOM: [{ tag: "em" }, { tag: "i" }, { style: "font-style=italic" }],
      toDOM: () => ["em", 0],
    },
    link: {
      attrs: { href: {} },
      inclusive: false,
      parseDOM: [
        {
          tag: "a[href]",
          getAttrs: (dom) => {
            const href = dom.getAttribute("href") ?? "";
            return isDocumentLinkUrl(href) ? { href } : false;
          },
        },
      ],
      toDOM: (mark) => ["a", { href: mark.attrs["href"] }, 0],
    },
  },
});

function inlinesToNodes(inlines: EditorialInline[], marks: readonly Mark[] = []): ProseNode[] {
  return inlines.flatMap((inline): ProseNode[] => {
    if (inline.type === "text") return [bodySchema.text(inline.text, marks)];
    if (inline.type === "line-break")
      return [bodySchema.node("hard_break", null, undefined, marks)];
    const mark = bodySchema.mark(
      inline.type === "emphasis" ? "em" : inline.type,
      inline.type === "link" ? { href: inline.href } : null,
    );
    return inlinesToNodes(inline.children, mark.addToSet(marks));
  });
}

function shape(node: ProseNode): string {
  const { original: _original, shape: _shape, ...attrs } = node.attrs;
  return JSON.stringify([
    node.type.name,
    attrs,
    node.text,
    node.marks.map((mark) => mark.toJSON()),
    children(node).map(shape),
  ]);
}
const children = (node: ProseNode): ProseNode[] => {
  const result: ProseNode[] = [];
  node.forEach((child) => result.push(child));
  return result;
};

function blockToNode(block: AnyEditorialBlock): ProseNode {
  const p = (content: EditorialInline[]) =>
    bodySchema.node("paragraph", null, inlinesToNodes(content));
  let node: ProseNode;
  switch (block.type) {
    case "paragraph":
      node = p(block.content);
      break;
    case "heading":
      node = bodySchema.node("heading", { level: block.level }, inlinesToNodes(block.content));
      break;
    case "unordered-list":
    case "ordered-list":
      node = bodySchema.node(
        block.type === "ordered-list" ? "ordered_list" : "bullet_list",
        block.type === "ordered-list" ? { start: block.start } : null,
        block.items.map((item) => bodySchema.node("list_item", null, p(item))),
      );
      break;
    case "blockquote":
      node = bodySchema.node("blockquote", null, block.paragraphs.map(p));
      break;
    case "horizontal-rule":
      node = bodySchema.node("horizontal_rule");
      break;
    case "embed":
      node = bodySchema.node("youtube", {
        resourceId: block.resourceId,
        originalUrl: block.originalUrl,
      });
      break;
    case "image":
      node = bodySchema.node("image", { media: block.media }, inlinesToNodes(block.media.caption));
      break;
    default:
      throw new Error("Este conteúdo tem um bloco que este editor não reconhece.");
  }
  // Preserve exact imported inline structure/provenance when a block is untouched.
  // These attributes are editor memory only; they are never canonical persistence.
  return node.type.create({ ...node.attrs, original: block, shape: shape(node) }, node.content);
}

export function toEditorDocument(document: EditorialDocument): ProseNode {
  return bodySchema.node(
    "doc",
    null,
    document.blocks.length ? document.blocks.map(blockToNode) : bodySchema.node("paragraph"),
  );
}

function nodesToInlines(node: ProseNode, required = true): EditorialInline[] {
  const content: EditorialInline[] = children(node).map((child) => {
    let value: EditorialInline = child.isText
      ? { type: "text", text: child.text! }
      : { type: "line-break" };
    for (const mark of [...child.marks].reverse()) {
      value =
        mark.type.name === "link"
          ? { type: "link", href: mark.attrs["href"] as string, children: [value] }
          : { type: mark.type.name === "strong" ? "strong" : "emphasis", children: [value] };
    }
    return value;
  });
  return content.length || !required ? content : [{ type: "line-break" }];
}

function nodeToBlock(node: ProseNode): AnyEditorialBlock {
  if (node.attrs["original"] && node.attrs["shape"] === shape(node))
    return node.attrs["original"] as AnyEditorialBlock;
  switch (node.type.name) {
    case "paragraph":
      return { type: "paragraph", content: nodesToInlines(node) };
    case "heading":
      return {
        type: "heading",
        level: node.attrs["level"] as 2 | 3 | 4 | 5 | 6,
        content: nodesToInlines(node),
      };
    case "bullet_list":
      return {
        type: "unordered-list",
        items: children(node).map((item) => nodesToInlines(item.firstChild!)),
      };
    case "ordered_list":
      return {
        type: "ordered-list",
        start: node.attrs["start"] as number,
        items: children(node).map((item) => nodesToInlines(item.firstChild!)),
      };
    case "blockquote":
      return { type: "blockquote", paragraphs: children(node).map((p) => nodesToInlines(p)) };
    case "horizontal_rule":
      return { type: "horizontal-rule" };
    case "youtube":
      return {
        type: "embed",
        provider: "youtube",
        resourceId: node.attrs["resourceId"] as string,
        originalUrl: node.attrs["originalUrl"] as string,
      };
    case "image": {
      const original = node.attrs["media"] as Extract<
        AnyEditorialBlock,
        { type: "image" }
      >["media"];
      return {
        type: "image",
        media: { ...original, caption: nodesToInlines(node, false) },
      } as AnyEditorialBlock;
    }
    default:
      throw new Error("Este conteúdo tem um bloco que este editor não reconhece.");
  }
}

export function fromEditorDocument(
  doc: ProseNode,
  version: EditorialDocument["version"],
): EditorialDocument {
  // A pristine empty writing surface is an empty document, not a fake paragraph.
  const empty =
    doc.childCount === 1 &&
    doc.firstChild!.type.name === "paragraph" &&
    !doc.firstChild!.content.size;
  return { version, blocks: empty ? [] : children(doc).map(nodeToBlock) } as EditorialDocument;
}

export function documentText(document: EditorialDocument): string {
  return document.blocks
    .map((block) => {
      if (block.type === "embed") return `[YouTube: ${block.originalUrl}]`;
      const node = blockToNode(block);
      const text = node.textBetween(0, node.content.size, "\n", "\n");
      return block.type === "image"
        ? `[Imagem: ${block.media.alt ?? "descrição não definida"}]\n${text}`
        : text;
    })
    .join("\n\n");
}

/** User-friendly watch/share URLs become the canonical supported embed URL. */
export function youtubeInput(value: string): { resourceId: string; originalUrl: string } | null {
  try {
    const url = new URL(value.trim());
    if (url.protocol !== "https:" || url.username || url.password || url.port) return null;
    const id =
      url.hostname === "youtu.be"
        ? url.pathname.slice(1)
        : [
              "youtube.com",
              "www.youtube.com",
              "youtube-nocookie.com",
              "www.youtube-nocookie.com",
            ].includes(url.hostname)
          ? url.pathname === "/watch"
            ? url.searchParams.get("v")
            : /^\/(?:embed|shorts|live)\/([^/]+)\/?$/.exec(url.pathname)?.[1]
          : null;
    return id && /^[A-Za-z0-9_-]{11}$/.test(id)
      ? { resourceId: id, originalUrl: `https://www.youtube.com/embed/${id}` }
      : null;
  } catch {
    return null;
  }
}
