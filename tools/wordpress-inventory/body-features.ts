import { parseFragment, type DefaultTreeAdapterTypes } from "parse5";
import { INVENTORY_SOURCE_SITE, type BodyFeatureRow } from "./contracts.ts";

type HtmlNode = DefaultTreeAdapterTypes.Node;

const standardTags = new Set([
  "a",
  "abbr",
  "b",
  "blockquote",
  "br",
  "cite",
  "code",
  "del",
  "div",
  "em",
  "figcaption",
  "figure",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "hr",
  "i",
  "img",
  "li",
  "mark",
  "ol",
  "p",
  "pre",
  "s",
  "small",
  "span",
  "strong",
  "sub",
  "sup",
  "u",
  "ul",
]);
const activeTags = new Set(["script", "object", "embed"]);
const embedTags = new Set(["iframe", "embed", "object", "video", "audio"]);
const sourceHostname = new URL(INVENTORY_SOURCE_SITE).hostname;

function countMatches(value: string, expression: RegExp): number {
  return [...value.matchAll(expression)].length;
}

function classifyLink(value: string): "internal" | "external" | null {
  try {
    const url = new URL(value, INVENTORY_SOURCE_SITE);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    return url.hostname === sourceHostname || url.hostname === `www.${sourceHostname}`
      ? "internal"
      : "external";
  } catch {
    return null;
  }
}

/** Derives structural facts in memory. The returned row contains no raw source HTML. */
export function analyzeInventoryBody(postId: number, html: string): BodyFeatureRow {
  const row: BodyFeatureRow = {
    postId,
    elements: 0,
    paragraphs: 0,
    headings: 0,
    lists: 0,
    blockquotes: 0,
    tables: 0,
    images: 0,
    iframes: 0,
    embeds: 0,
    youtubeEmbeds: 0,
    vimeoEmbeds: 0,
    recognizedShortcodes: 0,
    bracketConstructs: 0,
    inlineStyles: 0,
    activeMarkup: 0,
    internalLinks: 0,
    externalLinks: 0,
    pageMarkers: 0,
    gutenbergComments: 0,
    unusualTags: [],
    parserErrors: [],
    simpleStructure: false,
  };
  const textParts: string[] = [];
  const unusual = new Set<string>();
  const errors = new Set<string>();
  const root = parseFragment(html, { onParseError: (error) => errors.add(error.code) });

  function visit(node: HtmlNode): void {
    if (node.nodeName === "#text" && "value" in node) textParts.push(node.value);
    if (node.nodeName === "#comment" && "data" in node && /^\s*\/?wp:/i.test(node.data))
      row.gutenbergComments++;
    if ("tagName" in node) {
      row.elements++;
      const tag = node.tagName;
      const attrs = Object.fromEntries(
        node.attrs.map((attribute) => [attribute.name, attribute.value]),
      );
      if (!standardTags.has(tag) && !embedTags.has(tag) && tag !== "table") unusual.add(tag);
      if (tag === "p") row.paragraphs++;
      if (/^h[1-6]$/.test(tag)) row.headings++;
      if (tag === "ul" || tag === "ol") row.lists++;
      if (tag === "blockquote") row.blockquotes++;
      if (tag === "table") row.tables++;
      if (tag === "img") row.images++;
      if (tag === "iframe") row.iframes++;
      if (embedTags.has(tag)) row.embeds++;
      if (attrs["style"] !== undefined) row.inlineStyles++;
      if (activeTags.has(tag)) row.activeMarkup++;
      for (const [name, value] of Object.entries(attrs))
        if (
          /^on/i.test(name) ||
          name === "srcdoc" ||
          /^(?:javascript|data|vbscript):/i.test(value.trim())
        )
          row.activeMarkup++;
      if (tag === "a" && attrs["href"] !== undefined) {
        const kind = classifyLink(attrs["href"]);
        if (kind === "internal") row.internalLinks++;
        if (kind === "external") row.externalLinks++;
      }
      if (embedTags.has(tag)) {
        const source = attrs["src"] ?? attrs["data"];
        if (source) {
          try {
            const url = new URL(source, INVENTORY_SOURCE_SITE);
            if (/(?:^|\.)youtube(?:-nocookie)?\.com$|(?:^|\.)youtu\.be$/i.test(url.hostname))
              row.youtubeEmbeds++;
            if (/(?:^|\.)vimeo\.com$/i.test(url.hostname)) row.vimeoEmbeds++;
          } catch {
            // The structural embed count remains valid even when its source is malformed.
          }
        }
      }
      if ("content" in node && tag === "template") visit(node.content as HtmlNode);
    }
    if ("childNodes" in node) node.childNodes.forEach(visit);
  }
  visit(root);

  const text = textParts.join(" ").normalize("NFC");
  row.recognizedShortcodes = countMatches(
    text,
    /\[(?:\/?(?:caption|gallery|embed|audio|video|playlist|vc_[a-z_]+))\b[^\]]*\]/giu,
  );
  row.bracketConstructs = countMatches(text, /\[[^\]\r\n]{1,240}\]/gu);
  row.pageMarkers = countMatches(text, /\bPage\s+\d+\s*\/\s*\d+\b/giu);
  row.unusualTags = [...unusual].sort((a, b) => a.localeCompare(b, "en"));
  row.parserErrors = [...errors].sort((a, b) => a.localeCompare(b, "en"));
  row.simpleStructure =
    row.images === 0 &&
    row.embeds === 0 &&
    row.tables === 0 &&
    row.recognizedShortcodes === 0 &&
    row.inlineStyles === 0 &&
    row.activeMarkup === 0 &&
    row.gutenbergComments === 0 &&
    row.unusualTags.length === 0;
  return row;
}
