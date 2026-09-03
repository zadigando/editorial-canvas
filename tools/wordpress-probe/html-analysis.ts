import { parseFragment, type DefaultTreeAdapterTypes } from "parse5";
import type { BodyAnalysis } from "./contracts.ts";

type HtmlNode = DefaultTreeAdapterTypes.Node;
const blockTags = new Set([
  "p",
  "div",
  "br",
  "li",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "blockquote",
]);
const unsafeText = new Set(["script", "style", "iframe", "object", "template"]);
function textOf(node: HtmlNode): string {
  if ("tagName" in node && unsafeText.has(node.tagName)) return "";
  if (node.nodeName === "#text" && "value" in node) return node.value;
  const children = "childNodes" in node ? node.childNodes.map(textOf).join("") : "";
  return "tagName" in node && blockTags.has(node.tagName) ? ` ${children} ` : children;
}
/** Parser decodes character references once. This is plain text, never safe HTML. */
export function normalizeText(raw: string): string {
  return textOf(parseFragment(raw))
    .normalize("NFC")
    .replace(/[\s\u00a0]+/gu, " ")
    .trim();
}
export function analyzeBody(html: string): BodyAnalysis {
  const result: BodyAnalysis = {
    tags: Object.create(null) as Record<string, number>,
    paragraphs: 0,
    headings: 0,
    emphasis: 0,
    lists: 0,
    captions: 0,
    links: [],
    images: [],
    embeds: [],
    unsupportedTags: [],
    parserErrors: [],
    activeAttributes: [],
    artifactPatterns: [],
  };
  const known = new Set([
    "p",
    "br",
    "div",
    "span",
    "a",
    "strong",
    "b",
    "em",
    "i",
    "u",
    "s",
    "sub",
    "sup",
    "h1",
    "h2",
    "h3",
    "h4",
    "h5",
    "h6",
    "ul",
    "ol",
    "li",
    "img",
    "figure",
    "figcaption",
    "blockquote",
    "hr",
  ]);
  const root = parseFragment(html, {
    onParseError: (error) => result.parserErrors.push(error.code),
  });
  function visit(node: HtmlNode) {
    if ("tagName" in node) {
      const tag = node.tagName;
      result.tags[tag] = (result.tags[tag] ?? 0) + 1;
      const attrs = Object.fromEntries(node.attrs.map((attr) => [attr.name, attr.value]));
      if (!known.has(tag)) result.unsupportedTags.push(tag);
      for (const [name, value] of Object.entries(attrs))
        if (
          /^on/i.test(name) ||
          name === "srcdoc" ||
          /^(?:javascript|data|vbscript):/i.test(value.trim())
        )
          result.activeAttributes.push(`${tag}.${name}`);
      if (tag === "p") result.paragraphs++;
      if (/^h[1-6]$/.test(tag)) result.headings++;
      if (["strong", "b", "em", "i"].includes(tag)) result.emphasis++;
      if (["ul", "ol"].includes(tag)) result.lists++;
      if (tag === "figcaption" || /(?:^|\s)wp-caption-text(?:\s|$)/.test(attrs["class"] ?? ""))
        result.captions++;
      if (tag === "a" && attrs["href"] !== undefined)
        result.links.push({
          href: attrs["href"],
          download:
            "download" in attrs || /\.(?:pdf|docx?|xlsx?|pptx?|zip)(?:[?#]|$)/i.test(attrs["href"]),
        });
      if (tag === "img") {
        const match = /(?:^|\s)wp-image-(\d+)(?:\s|$)/.exec(attrs["class"] ?? "");
        result.images.push({
          src: attrs["src"] ?? "",
          alt: attrs["alt"] ?? null,
          width: attrs["width"] ?? null,
          height: attrs["height"] ?? null,
          mediaId: match ? Number(match[1]) : null,
          srcset: attrs["srcset"] ?? null,
        });
      }
      if (["iframe", "embed", "object", "video", "audio"].includes(tag))
        result.embeds.push({ tag, src: attrs["src"] ?? attrs["data"] ?? null });
      if ("content" in node && tag === "template") visit(node.content as HtmlNode);
    }
    if ("childNodes" in node) node.childNodes.forEach(visit);
  }
  visit(root);
  const plain = textOf(root);
  if (/\bPage\s+\d+\s*\/\s*\d+/i.test(plain)) result.artifactPatterns.push("page-marker");
  if (/\[(?:\/?(?:caption|gallery|embed|vc_[a-z_]+))\b[^\]]*\]/i.test(plain))
    result.artifactPatterns.push("known-shortcode-like");
  if (/\[[a-z_]+\s+[a-z_]+=/i.test(plain)) result.artifactPatterns.push("attribute-shortcode-like");
  if (/\uFFFD|Ã[\u0080-\u00bf]|Â[\u0080-\u00bf]/u.test(plain))
    result.artifactPatterns.push("possible-encoding-artifact");
  result.unsupportedTags = [...new Set(result.unsupportedTags)].sort();
  result.parserErrors = [...new Set(result.parserErrors)].sort();
  result.activeAttributes = [...new Set(result.activeAttributes)].sort();
  return result;
}
