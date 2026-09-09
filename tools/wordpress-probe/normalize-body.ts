import { parseFragment, type DefaultTreeAdapterTypes } from "parse5";
import { z } from "zod";
import type {
  EditorialBlock,
  EditorialDocument,
  EditorialInline,
  EditorialMediaReference,
} from "../../src/content/domain/document.ts";
import {
  isDocumentLinkUrl,
  isDocumentWebUrl,
  youtubeResource,
} from "../../src/content/domain/document-urls.ts";
import { editorialDocumentSchema } from "../../src/content/validation/document.ts";
import { mediaSchema, type LegacyMedia } from "./contracts.ts";
import { fingerprint } from "./staging.ts";

export const BODY_NORMALIZATION_VERSION = "mm-body-v1";
export type BodyDiagnostic = {
  code:
    | "INPUT_INVALID"
    | "PARSE_REPAIR"
    | "RESOURCE_LIMIT"
    | "ACTIVE_ATTRIBUTE"
    | "UNSAFE_URL"
    | "UNSUPPORTED_STRUCTURE"
    | "INLINE_UNWRAPPED"
    | "HEADING_LEVEL"
    | "LIST_STRUCTURE"
    | "MEDIA_UNRESOLVED"
    | "MEDIA_ALT_MISSING"
    | "MEDIA_HTTP"
    | "LEGACY_DIMENSIONS"
    | "CAPTION_AMBIGUOUS"
    | "EMBED_WITHHELD"
    | "PAGE_ARTIFACT"
    | "SHORTCODE_REVIEW"
    | "DOCUMENT_INVALID";
  postId: number | null;
  sourceKey: string | null;
  path: string;
  tag: string;
  severity: "info" | "warning" | "error";
  decision: "retained" | "unwrapped" | "withheld" | "normalized";
  message: string;
};
export type BodyNormalizationResult = {
  // Always version 1 — this pipeline only ever normalizes WordPress-derived
  // HTML into legacy media references, never native/managed media.
  document?: Extract<EditorialDocument, { version: 1 }>;
  status: "complete" | "review-required" | "blocked";
  trace: {
    sourceKey: string | null;
    sourceRevision: string | null;
    normalizationVersion: string;
    inputFingerprint: string | null;
    blockPaths: string[];
  };
  diagnostics: BodyDiagnostic[];
};
const inputSchema = z
  .object({
    source: z
      .object({
        key: z.string().min(1),
        postId: z.number().int().positive().safe(),
        url: z.string().refine(isDocumentWebUrl),
        revision: z.string().min(1),
      })
      .strict(),
    html: z.string().max(2 * 1024 * 1024),
    media: z.array(z.unknown()).max(100),
    featuredMediaId: z.number().int().nonnegative().safe().optional(),
  })
  .strict();
type Node = DefaultTreeAdapterTypes.Node;
type Element = DefaultTreeAdapterTypes.Element;
type Wrapper = { type: "strong" | "emphasis" } | { type: "link"; href: string };
const children = (node: Node): Node[] => ("childNodes" in node ? node.childNodes : []);
const isElement = (node: Node): node is Element => "tagName" in node;
const attrs = (node: Element) => Object.fromEntries(node.attrs.map((a) => [a.name, a.value]));
const prose = (value: string) => value.normalize("NFC").replace(/[\s\u00a0]+/gu, " ");
const numeric = (value: string | undefined): number | null =>
  value !== undefined && /^\d+$/.test(value) && Number.isSafeInteger(Number(value))
    ? Number(value)
    : null;

/** Keep spaces across emphasis boundaries; trim only the outer prose boundaries. */
function pack(nodes: EditorialInline[], trim = true): EditorialInline[] {
  const result: EditorialInline[] = [];
  for (const node of nodes) {
    const item =
      "children" in node ? { ...node, children: pack(node.children, false) } : { ...node };
    if (("children" in item && !item.children.length) || (item.type === "text" && !item.text))
      continue;
    const last = result.at(-1);
    if (last?.type === "text" && item.type === "text") last.text += item.text;
    else result.push(item);
  }
  function edge(list: EditorialInline[], end: boolean): void {
    while (list.length) {
      const item = (end ? list.at(-1) : list[0])!;
      if (item.type === "line-break") return;
      if (item.type === "text") item.text = end ? item.text.trimEnd() : item.text.trimStart();
      else edge(item.children, end);
      if (item.type === "text" ? item.text.length : item.children.length) return;
      if (end) list.pop();
      else list.shift();
    }
  }
  if (trim) {
    edge(result, false);
    edge(result, true);
  }
  return result;
}

/** Inert parsing only. No clock, network, renderer, publication or Article-kind input. */
export function normalizeLegacyBody(input: unknown): BodyNormalizationResult {
  try {
    return normalizeBody(input);
  } catch {
    // A dirty body must never discard its staged source or abort the batch.
    const parsed = inputSchema.safeParse(input);
    const source = parsed.success ? parsed.data.source : null;
    return {
      status: "blocked",
      trace: {
        sourceKey: source?.key ?? null,
        sourceRevision: source?.revision ?? null,
        normalizationVersion: BODY_NORMALIZATION_VERSION,
        inputFingerprint: null,
        blockPaths: [],
      },
      diagnostics: [
        {
          code: "DOCUMENT_INVALID",
          postId: source?.postId ?? null,
          sourceKey: source?.key ?? null,
          path: "fragment",
          tag: "document",
          severity: "error",
          decision: "withheld",
          message: "Normalization could not safely complete; staged source is unchanged",
        },
      ],
    };
  }
}
function normalizeBody(input: unknown): BodyNormalizationResult {
  const parsed = inputSchema.safeParse(input);
  if (!parsed.success)
    return {
      status: "blocked",
      trace: {
        sourceKey: null,
        sourceRevision: null,
        normalizationVersion: BODY_NORMALIZATION_VERSION,
        inputFingerprint: null,
        blockPaths: [],
      },
      diagnostics: parsed.error.issues.map((issue) => ({
        code: "INPUT_INVALID",
        postId: null,
        sourceKey: null,
        path: issue.path.join("."),
        tag: "input",
        severity: "error",
        decision: "withheld",
        message: issue.message,
      })),
    };
  const { source, html } = parsed.data;
  const diagnostics: BodyDiagnostic[] = [];
  const trace: BodyNormalizationResult["trace"] = {
    sourceKey: source.key,
    sourceRevision: source.revision,
    normalizationVersion: BODY_NORMALIZATION_VERSION,
    inputFingerprint: fingerprint({
      html,
      media: parsed.data.media,
      version: BODY_NORMALIZATION_VERSION,
    }),
    blockPaths: [],
  };
  const paths = new WeakMap<Node, string>();
  const blockPaths = new WeakMap<EditorialBlock, string>();
  const say = (
    code: BodyDiagnostic["code"],
    node: Node | null,
    message: string,
    severity: BodyDiagnostic["severity"] = "warning",
    decision: BodyDiagnostic["decision"] = "retained",
    explicitPath?: string,
  ) =>
    diagnostics.push({
      code,
      postId: source.postId,
      sourceKey: source.key,
      path: explicitPath ?? (node ? (paths.get(node) ?? "fragment") : "fragment"),
      tag: node && isElement(node) ? node.tagName : "source",
      severity,
      decision,
      message,
    });
  const root = parseFragment(html, {
    sourceCodeLocationInfo: true,
    onParseError: (error) =>
      say(
        "PARSE_REPAIR",
        null,
        `HTML parser repair: ${error.code}`,
        "warning",
        "normalized",
        `source:${error.startLine}:${error.startCol}`,
      ),
  });
  const elements: Element[] = [];
  const queue = [{ node: root as Node, path: "fragment", depth: 0 }];
  let nodeCount = 0;
  while (queue.length) {
    const item = queue.pop()!;
    paths.set(item.node, item.path);
    if (++nodeCount > 12000 || item.depth > 24) {
      say(
        "RESOURCE_LIMIT",
        item.node,
        "Source tree exceeds normalization depth/node budget",
        "error",
        "withheld",
      );
      return { status: "blocked", trace, diagnostics };
    }
    if (isElement(item.node)) elements.push(item.node);
    const counts = new Map<string, number>();
    for (const child of children(item.node)) {
      const ordinal = (counts.get(child.nodeName) ?? 0) + 1;
      counts.set(child.nodeName, ordinal);
      queue.push({
        node: child,
        path: `${item.path}/${child.nodeName}[${ordinal}]`,
        depth: item.depth + 1,
      });
    }
  }
  const metadata: LegacyMedia[] = [];
  for (const item of parsed.data.media) {
    const result = mediaSchema.safeParse(item);
    if (result.success) metadata.push(result.data);
    else
      say(
        "MEDIA_UNRESOLVED",
        null,
        "Invalid supplied attachment metadata; ignored as identity evidence",
        "warning",
        "withheld",
      );
  }
  const inspected = new WeakSet<Element>();
  function inspect(node: Element) {
    if (inspected.has(node)) return;
    inspected.add(node);
    if (node.attrs.some((a) => /^on/i.test(a.name) || a.name === "srcdoc"))
      say(
        "ACTIVE_ATTRIBUTE",
        node,
        "Event/srcdoc attributes cannot enter document data",
        "warning",
        "withheld",
      );
  }
  function safeUrl(raw: string | undefined, node: Element, link = false): string | null {
    if (raw === undefined || !raw.trim()) {
      say("UNSAFE_URL", node, "Missing URL", link ? "warning" : "error", "withheld");
      return null;
    }
    try {
      const value = raw.trim();
      if (
        [...value].some((c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127) ||
        value.includes("\\")
      )
        throw Error();
      const url = new URL(value, source.url).href;
      if (!(link ? isDocumentLinkUrl(url) : isDocumentWebUrl(url))) throw Error();
      return url;
    } catch {
      say(
        "UNSAFE_URL",
        node,
        "Disallowed/malformed URL; readable text is preserved when present",
        link ? "warning" : "error",
        "withheld",
      );
      return null;
    }
  }
  function artifacts(text: string, node: Node) {
    if (/\bPage\s+\d+\s*\/\s*\d+/i.test(text))
      say(
        "PAGE_ARTIFACT",
        node,
        "Possible page-layout marker retained, including any adjacent date/text",
      );
    if (/\[(?:\/?(?:caption|gallery|embed|vc_[a-z_]+))\b[^\]]*\]/i.test(text))
      say(
        "SHORTCODE_REVIEW",
        node,
        "Recognized shortcode-like text retained for review; not executed",
      );
  }
  function wrap(content: EditorialInline[], wrappers: Wrapper[]): EditorialInline[] {
    return wrappers.reduceRight<EditorialInline[]>(
      (items, wrapper) => [{ ...wrapper, children: items }],
      content,
    );
  }
  function inlineOnly(nodes: Node[], insideLink = false): EditorialInline[] {
    const result: EditorialInline[] = [];
    for (const node of nodes) {
      if (node.nodeName === "#text" && "value" in node) {
        artifacts(node.value, node);
        result.push({ type: "text", text: prose(node.value) });
        continue;
      }
      if (!isElement(node)) continue;
      inspect(node);
      const tag = node.tagName;
      if (tag === "br") {
        result.push({ type: "line-break" });
        continue;
      }
      if (["script", "style", "template", "noscript"].includes(tag)) {
        say(
          "UNSUPPORTED_STRUCTURE",
          node,
          "Active/fallback code content withheld",
          "warning",
          "withheld",
        );
        continue;
      }
      if (
        [
          "img",
          "iframe",
          "object",
          "embed",
          "svg",
          "math",
          "table",
          "pre",
          "ul",
          "ol",
          "video",
          "audio",
          "form",
          "input",
        ].includes(tag)
      ) {
        say(
          "UNSUPPORTED_STRUCTURE",
          node,
          "Structure cannot be represented in a flat inline context",
          "error",
          "withheld",
        );
        continue;
      }
      const nested = inlineOnly(children(node), insideLink || tag === "a");
      if (["strong", "b", "em", "i"].includes(tag)) {
        result.push({
          type: tag === "strong" || tag === "b" ? "strong" : "emphasis",
          children: nested,
        });
      } else if (tag === "a") {
        const href = safeUrl(attrs(node)["href"], node, true);
        if (href && !insideLink) result.push({ type: "link", href, children: nested });
        else result.push(...nested);
      } else {
        if (!["span", "div", "p"].includes(tag))
          say(
            "INLINE_UNWRAPPED",
            node,
            "Unsupported inline semantics unwrapped; safe children retained",
            "warning",
            "unwrapped",
          );
        if ((tag === "div" || tag === "p") && result.length) result.push({ type: "line-break" });
        result.push(...nested);
      }
    }
    return pack(result, false);
  }
  const captionFor = new WeakMap<Element, Element>();
  const consumedCaptions = new WeakSet<Element>();
  function descendants(node: Node): Element[] {
    return children(node).flatMap((child) =>
      isElement(child) ? [child, ...descendants(child)] : [],
    );
  }
  for (const node of elements) {
    if (node.tagName !== "figure" && !/(?:^|\s)wp-caption(?:\s|$)/.test(attrs(node)["class"] ?? ""))
      continue;
    const all = descendants(node);
    const images = all.filter((n) => n.tagName === "img");
    const captions = all.filter(
      (n) =>
        n.tagName === "figcaption" ||
        /(?:^|\s)wp-caption-text(?:\s|$)/.test(attrs(n)["class"] ?? ""),
    );
    if (images.length === 1 && captions.length === 1) {
      captionFor.set(images[0]!, captions[0]!);
      // Associate captions regardless of source order, but retain prose if image is withheld.
      const raw = attrs(images[0]!)["src"];
      if (
        raw &&
        !raw.includes("\\") &&
        ![...raw].some((c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127)
      ) {
        try {
          if (isDocumentWebUrl(new URL(raw.trim(), source.url).href))
            consumedCaptions.add(captions[0]!);
        } catch {
          /* Invalid image URL is diagnosed when visiting the image. */
        }
      }
    } else if (captions.length)
      say(
        "CAPTION_AMBIGUOUS",
        node,
        "Caption association ambiguous; retain caption separately as prose",
      );
  }
  const sameMediaUrl = (a: string, b: string) => {
    if (!isDocumentWebUrl(a) || !isDocumentWebUrl(b)) return false;
    const x = new URL(a),
      y = new URL(b);
    return x.host === y.host && x.pathname === y.pathname && x.search === y.search;
  };
  const mediaUrls = (m: LegacyMedia) => [
    m.source_url,
    ...Object.values(m.media_details.sizes ?? {}).map((s) => s.source_url ?? ""),
  ];
  function image(node: Element, wrappers: Wrapper[]): EditorialBlock | null {
    const a = attrs(node);
    const url = safeUrl(a["src"], node);
    if (!url) return null;
    const idText = /(?:^|\s)wp-image-(\d+)(?:\s|$)/.exec(a["class"] ?? "")?.[1];
    const id = numeric(idText);
    const sourceId = id && id > 0 ? id : null;
    const matches = metadata.filter(
      (m) =>
        (sourceId === null || m.id === sourceId) && mediaUrls(m).some((u) => sameMediaUrl(u, url)),
    );
    const match = matches.length === 1 ? matches[0]! : null;
    if (!match)
      say(
        "MEDIA_UNRESOLVED",
        node,
        "No unique staged attachment match; logical identity remains null",
      );
    const width = numeric(a["width"]),
      height = numeric(a["height"]);
    if (
      (width !== null && width <= 1) ||
      (height !== null && height <= 1) ||
      a["style"] ||
      (a["width"] !== undefined && width === null) ||
      (a["height"] !== undefined && height === null)
    )
      say(
        "LEGACY_DIMENSIONS",
        node,
        "Legacy sizing retained only as evidence; no layout instruction emitted",
      );
    if (!(a["alt"] ?? "").trim())
      say(
        "MEDIA_ALT_MISSING",
        node,
        "Missing/empty source alt retained; no caption/filename substitution",
      );
    if (url.startsWith("http:"))
      say("MEDIA_HTTP", node, "HTTP source URL retained, not silently rewritten");
    const variants: EditorialMediaReference["legacy"]["variants"] = [];
    for (const size of Object.values(match?.media_details.sizes ?? {})) {
      if (size.source_url && isDocumentWebUrl(size.source_url))
        variants.push({
          url: size.source_url,
          ...(Number.isSafeInteger(size.width) && size.width! > 0 ? { width: size.width! } : {}),
          ...(Number.isSafeInteger(size.height) && size.height! > 0
            ? { height: size.height! }
            : {}),
        });
      else if (size.source_url)
        say("MEDIA_UNRESOLVED", node, "Unsafe staged variant URL withheld", "warning", "withheld");
    }
    if (a["srcset"])
      for (const candidate of a["srcset"].split(",")) {
        const tokens = candidate.trim().split(/\s+/);
        const src = tokens[0];
        if (!src || tokens.length > 2 || (tokens[1] && !/^\d+(?:\.\d+)?[wx]$/.test(tokens[1]))) {
          say("MEDIA_UNRESOLVED", node, "Unsupported srcset syntax retained only in raw staging");
          continue;
        }
        const variant = safeUrl(src, node);
        if (variant)
          variants.push({
            url: variant,
            ...(tokens[1]?.endsWith("w") &&
            /^\d+w$/.test(tokens[1]) &&
            Number(tokens[1].slice(0, -1)) > 0
              ? { width: Number(tokens[1].slice(0, -1)) }
              : {}),
          });
      }
    const uniqueVariants = [...new Map(variants.map((v) => [v.url, v])).values()].sort((a, b) =>
      a.url < b.url ? -1 : a.url > b.url ? 1 : 0,
    );
    const captionNode = captionFor.get(node);
    const caption = captionNode ? pack(inlineOnly(children(captionNode))) : [];
    if (captionNode) consumedCaptions.add(captionNode);
    const logicalId = match
      ? `wp:${fingerprint(new URL(source.url).origin + "/")}:media:${match.id}`
      : null;
    const link = [...wrappers]
      .reverse()
      .find((w): w is Extract<Wrapper, { type: "link" }> => w.type === "link")?.href;
    const dims = match?.media_details;
    return {
      type: "image",
      media: {
        role: "body",
        logicalId,
        originalUrl: url,
        ...(link ? { link } : {}),
        alt: a["alt"] === undefined ? null : prose(a["alt"]),
        caption,
        sourceDimensions:
          dims &&
          Number.isSafeInteger(dims.width) &&
          dims.width! > 0 &&
          Number.isSafeInteger(dims.height) &&
          dims.height! > 0
            ? { width: dims.width!, height: dims.height! }
            : null,
        legacy: {
          wordpressId: match?.id ?? sourceId,
          stagedMediaKey: match ? `${new URL(source.url).origin}/|media|${match.id}` : null,
          htmlDimensions: { width, height },
          variants: uniqueVariants,
        },
      },
    };
  }
  function flow(
    nodes: Node[],
    paragraph: { type: "paragraph" } | { type: "heading"; level: 2 | 3 | 4 | 5 | 6 } = {
      type: "paragraph",
    },
    wrappers: Wrapper[] = [],
    trimRuns = true,
  ): EditorialBlock[] {
    const blocks: EditorialBlock[] = [];
    let pending: EditorialInline[] = [];
    let pendingNode: Node | null = null;
    const emit = (block: EditorialBlock, node: Node) => {
      blocks.push(block);
      blockPaths.set(block, paths.get(node) ?? "fragment");
    };
    const flush = () => {
      const content = pack(pending, trimRuns);
      if (content.length) emit({ ...paragraph, content }, pendingNode ?? root);
      pending = [];
      pendingNode = null;
    };
    for (const node of nodes) {
      if (node.nodeName === "#text" && "value" in node) {
        artifacts(node.value, node);
        pendingNode ??= node;
        pending.push(...wrap([{ type: "text", text: prose(node.value) }], wrappers));
        continue;
      }
      if (!isElement(node)) continue;
      inspect(node);
      const tag = node.tagName;
      if (consumedCaptions.has(node)) continue;
      if (tag === "br") {
        pendingNode ??= node;
        pending.push(...wrap([{ type: "line-break" }], wrappers));
        continue;
      }
      if (
        [
          "strong",
          "b",
          "em",
          "i",
          "a",
          "span",
          "u",
          "s",
          "sub",
          "sup",
          "code",
          "mark",
          "small",
          "font",
        ].includes(tag)
      ) {
        const w: Wrapper[] = [...wrappers];
        if (tag === "a") {
          const href = safeUrl(attrs(node)["href"], node, true);
          if (href) w.push({ type: "link", href });
        } else if (["strong", "b", "em", "i"].includes(tag))
          w.push({ type: tag === "strong" || tag === "b" ? "strong" : "emphasis" });
        else if (tag !== "span")
          say(
            "INLINE_UNWRAPPED",
            node,
            "Unsupported inline semantics unwrapped; safe children retained",
            "warning",
            "unwrapped",
          );
        // Inline runs may surround a block media occurrence; split without losing order.
        const parts = flow(children(node), paragraph, w, false);
        for (const part of parts) {
          if (part.type === paragraph.type && "content" in part) {
            pendingNode ??= node;
            pending.push(...part.content);
          } else {
            flush();
            blocks.push(part);
          }
        }
        continue;
      }
      if (["script", "style", "template", "noscript"].includes(tag)) {
        say(
          "UNSUPPORTED_STRUCTURE",
          node,
          "Code/fallback subtree withheld; raw evidence retained",
          "warning",
          "withheld",
        );
        continue;
      }
      if (["img", "iframe", "embed", "object", "hr"].includes(tag)) {
        flush();
        if (tag === "img") {
          const block = image(node, wrappers);
          if (block) emit(block, node);
        } else if (tag === "hr") emit({ type: "horizontal-rule" }, node);
        else {
          const a = attrs(node);
          const url = a["src"];
          const resourceId =
            tag === "iframe" && !("srcdoc" in a) && url ? youtubeResource(url) : null;
          if (resourceId)
            emit({ type: "embed", provider: "youtube", resourceId, originalUrl: url! }, node);
          else
            say(
              "EMBED_WITHHELD",
              node,
              "Unrecognized/active embed withheld; no executable fallback",
              "error",
              "withheld",
            );
        }
        continue;
      }
      flush();
      if (tag === "p" || /^h[1-6]$/.test(tag)) {
        const level = tag === "p" ? null : (Math.max(2, Number(tag[1])) as 2 | 3 | 4 | 5 | 6);
        if (tag === "h1")
          say("HEADING_LEVEL", node, "Body H1 normalized to H2", "info", "normalized");
        blocks.push(
          ...flow(
            children(node),
            level ? { type: "heading", level } : { type: "paragraph" },
            wrappers,
          ),
        );
      } else if (tag === "ul" || tag === "ol") {
        const a = attrs(node);
        const start = a["start"] === undefined ? 1 : Number(a["start"]);
        if (
          tag === "ol" &&
          ("reversed" in a ||
            !Number.isSafeInteger(start) ||
            children(node).some((child) => isElement(child) && attrs(child)["value"] !== undefined))
        ) {
          say(
            "LIST_STRUCTURE",
            node,
            "Unsupported ordered-list numbering; list withheld rather than renumbered",
            "error",
            "withheld",
          );
          continue;
        }
        const items: EditorialInline[][] = [];
        for (const child of children(node)) {
          if (isElement(child) && child.tagName === "li") {
            inspect(child);
            const item = pack(inlineOnly(children(child)));
            if (item.length) items.push(item);
            if (attrs(child)["value"] !== undefined)
              say(
                "LIST_STRUCTURE",
                child,
                "Explicit item numbering cannot be represented",
                "error",
                "withheld",
              );
          } else if (child.nodeName === "#text" && "value" in child && !child.value.trim())
            continue;
          else say("LIST_STRUCTURE", child, "Non-item list content withheld", "error", "withheld");
        }
        if (items.length)
          emit(
            tag === "ul"
              ? { type: "unordered-list", items }
              : { type: "ordered-list", start, items },
            node,
          );
      } else if (tag === "blockquote") {
        const parts = flow(children(node));
        const paragraphs: EditorialInline[][] = [];
        for (const part of parts)
          if (part.type === "paragraph") paragraphs.push(part.content);
          else
            say(
              "UNSUPPORTED_STRUCTURE",
              node,
              "Only prose paragraphs are supported inside blockquote",
              "error",
              "withheld",
            );
        if (paragraphs.length) emit({ type: "blockquote", paragraphs }, node);
      } else if (
        ["table", "pre", "svg", "math", "video", "audio", "form", "input", "canvas"].includes(tag)
      ) {
        say(
          "UNSUPPORTED_STRUCTURE",
          node,
          "Meaningful unsupported subtree withheld; document remains partial",
          "error",
          "withheld",
        );
      } else {
        if (!["div", "section", "article", "figure", "figcaption"].includes(tag))
          say(
            "INLINE_UNWRAPPED",
            node,
            "Unknown wrapper unwrapped; child content retained",
            "warning",
            "unwrapped",
          );
        blocks.push(...flow(children(node), { type: "paragraph" }, wrappers));
      }
    }
    flush();
    return blocks;
  }
  const blocks = flow(children(root));
  const document: Extract<EditorialDocument, { version: 1 }> = { version: 1, blocks };
  trace.blockPaths = blocks.map((block) => blockPaths.get(block) ?? "fragment");
  const validated = editorialDocumentSchema.safeParse(document);
  if (!validated.success) {
    for (const issue of validated.error.issues)
      say("DOCUMENT_INVALID", null, issue.message, "error", "withheld", issue.path.join("."));
    return { status: "blocked", trace, diagnostics };
  }
  return {
    // `document`, not `validated.data`: both are equivalent once validation
    // succeeds, but only the former keeps TypeScript's v1-only narrowing —
    // `editorialDocumentSchema`'s inferred success type is now version 1 | 2.
    document,
    status: diagnostics.some((d) => d.severity === "error")
      ? "blocked"
      : diagnostics.some((d) => d.severity === "warning")
        ? "review-required"
        : "complete",
    trace,
    diagnostics,
  };
}
