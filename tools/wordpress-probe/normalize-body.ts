import { parseFragment, type DefaultTreeAdapterTypes } from "parse5";
import { z } from "zod";
import type {
  EditorialBlock,
  EditorialDocument,
  EditorialInline,
  EditorialMediaReference,
  EditorialTableRow,
} from "../../src/content/domain/document.ts";
import {
  isDocumentLinkUrl,
  isDocumentWebUrl,
  soundcloudResource,
  youtubeResource,
} from "../../src/content/domain/document-urls.ts";
import { editorialDocumentSchema } from "../../src/content/validation/document.ts";
import { mediaSchema, type LegacyMedia } from "./contracts.ts";
import { fingerprint } from "./staging.ts";

const YOUTUBE_EMBED_HOSTNAMES = [
  "youtube.com",
  "www.youtube.com",
  "youtube-nocookie.com",
  "www.youtube-nocookie.com",
];
/**
 * Legacy WordPress embeds often serialize iframe `src` as protocol-relative
 * (`//www.youtube.com/embed/<id>`), which `isDocumentWebUrl`/`youtubeResource`
 * correctly reject as not-absolute. This narrowly upgrades ONLY a safe
 * protocol-relative YouTube host to an absolute `https://` URL so the
 * existing, unmodified `youtubeResource()` policy can evaluate it — it never
 * accepts protocol-relative URLs in general, never changes generic document-
 * link policy, and duplicates none of `youtubeResource()`'s own path/resource
 * parsing: that function remains the sole authority for the resulting URL.
 */
function canonicalizeProtocolRelativeYoutubeEmbedSrc(src: string): string | null {
  if (!src.startsWith("//")) return null;
  if (src.includes("\\") || [...src].some((c) => c.charCodeAt(0) <= 32 || c.charCodeAt(0) === 127))
    return null;
  let url: URL;
  try {
    url = new URL(`https:${src}`);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username || url.password || url.port) return null;
  if (!YOUTUBE_EMBED_HOSTNAMES.includes(url.hostname)) return null;
  return url.href;
}

/**
 * Bumped from "mm-body-v1": the algorithm now has materially different
 * semantics for the same source HTML — a `<table>` that was previously
 * always withheld (UNSUPPORTED_STRUCTURE) can now produce a structured
 * `table` block. Every consumer of this constant was audited before this
 * bump:
 * - tools/wordpress-probe/assemble.ts compares a freshly-computed body's own
 *   trace against this constant as a same-run consistency check (never
 *   against a persisted historical value), so it's unaffected by the bump.
 * - src/content/assemble-article-revision.ts's `defaultAssemblyPolicy`
 *   allowlists normalization versions by exact string; "mm-body-v2" was
 *   added there alongside the existing "mm-body-v1"/"editorial-document-v1"
 *   entries so this bump does not reject newly-assembled content.
 * - src/presentation/article-review/{foton-fixture,zf-fixtures}.ts hardcode
 *   "mm-body-v1" as literal historical example data — deliberately left
 *   untouched (not regenerated): "mm-body-v1" remains a supported version,
 *   so these frozen fixtures keep validating exactly as before.
 */
export const BODY_NORMALIZATION_VERSION = "mm-body-v2";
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
    | "PRE_NORMALIZED"
    | "REVIEWED_WRAPPER_UNWRAPPED"
    | "EMPTY_IMAGE_PLACEHOLDER_IGNORED"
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
  /**
   * A narrowly-defined legacy `<img>` wrapper accident (proven production
   * shape: `<img alt="">`) that carries no editorial content and no
   * recoverable resource: no `src`/`srcset`, no lazy-load/alternate resource
   * attribute this normalizer would otherwise honor, empty/absent alt, and
   * no associated caption. This does NOT broaden lazy-load support — it only
   * recognizes when literally nothing is being discarded. Any image with
   * meaningful evidence (non-empty alt, srcset, a resource-shaped `data-*`
   * attribute, or a caption) is excluded and falls through to the ordinary
   * `safeUrl()` fail-closed path unchanged.
   */
  function isEmptyLegacyImagePlaceholder(node: Element): boolean {
    const a = attrs(node);
    if (a["src"] !== undefined || a["srcset"] !== undefined) return false;
    if ((a["alt"] ?? "").trim()) return false;
    if (captionFor.get(node)) return false;
    if (Object.keys(a).some((key) => /src|lazy|original/i.test(key))) return false;
    return true;
  }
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
          if (isEmptyLegacyImagePlaceholder(node)) {
            say(
              "EMPTY_IMAGE_PLACEHOLDER_IGNORED",
              node,
              "Empty legacy image placeholder with no src, alt or caption ignored",
              "info",
              "normalized",
            );
          } else {
            const block = image(node, wrappers);
            if (block) emit(block, node);
          }
        } else if (tag === "hr") emit({ type: "horizontal-rule" }, node);
        else {
          const a = attrs(node);
          const url = a["src"];
          const isFrame = tag === "iframe" && !("srcdoc" in a) && !!url;
          const canonicalUrl = isFrame ? canonicalizeProtocolRelativeYoutubeEmbedSrc(url) : null;
          const effectiveUrl = canonicalUrl ?? url;
          const youtubeId = isFrame && effectiveUrl ? youtubeResource(effectiveUrl) : null;
          // SoundCloud is a separate, additive provider: it is only attempted once the
          // (locked, unmodified) YouTube path has already failed, and never for
          // protocol-relative sources — no protocol-relative SoundCloud support exists.
          const soundcloudId = !youtubeId && isFrame && url ? soundcloudResource(url) : null;
          if (youtubeId)
            emit(
              {
                type: "embed",
                provider: "youtube",
                resourceId: youtubeId,
                originalUrl: effectiveUrl!,
              },
              node,
            );
          else if (soundcloudId)
            emit(
              {
                type: "embed",
                provider: "soundcloud",
                resourceId: soundcloudId,
                originalUrl: url!,
              },
              node,
            );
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
      } else if (tag === "ol") {
        const a = attrs(node);
        const start = a["start"] === undefined ? 1 : Number(a["start"]);
        if (
          "reversed" in a ||
          !Number.isSafeInteger(start) ||
          children(node).some((child) => isElement(child) && attrs(child)["value"] !== undefined)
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
            // Nested <ul>/<ol> content inside an ordered-list item is
            // rejected by inlineOnly's own unsupported-tag list, exactly as
            // before this slice — ordered-list nesting is deliberately out
            // of scope (see this file's <ul> nested-list support below).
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
        if (items.length) emit({ type: "ordered-list", start, items }, node);
      } else if (tag === "ul") {
        const list = parseUnorderedList(node);
        if (list) emit(list, node);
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
      } else if (tag === "table") {
        const rows = parseTable(node);
        if (rows) emit({ type: "table", rows }, node);
      } else if (tag === "pre") {
        if (isProseLikePre(node)) {
          const content = pack(inlineOnly(children(node)));
          if (content.length) {
            emit({ type: "paragraph", content }, node);
            say(
              "PRE_NORMALIZED",
              node,
              "Non-preformatted <pre> content normalized as ordinary prose",
              "info",
              "normalized",
            );
          }
        } else
          say(
            "UNSUPPORTED_STRUCTURE",
            node,
            "Preformatted content cannot be represented safely without meaningful layout loss",
            "error",
            "withheld",
          );
      } else if (["svg", "math", "video", "audio", "form", "input", "canvas"].includes(tag)) {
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
  /** Only these carry no fixed-width/preformatting meaning of their own and
   * are already handled safely by `inlineOnly` — the exact same set ordinary
   * prose already trusts, never widened for `<pre>` specifically. */
  const SAFE_PRE_INLINE_TAGS = ["span", "strong", "b", "em", "i", "a", "br"];
  /**
   * True only for a raw (NOT whitespace-collapsed) text node value that
   * shows real evidence of meaningful fixed-width LAYOUT — never merely for
   * containing a line break. A bare `\n` (including a blank line, i.e.
   * `\n\n`) is ordinary prose wrapping and is safe to collapse; real
   * wp-post:11484 archived text nodes genuinely contain interior line
   * breaks with plain single-space content on each side (e.g.
   * "INFORMAÇÕES PARA IMPRENSA\nMM Editorial"), and rejecting those was a
   * real bug in an earlier version of this check.
   *
   * The actual signal for "this is preformatted, not prose" is a literal
   * tab, or two-or-more consecutive plain spaces anywhere in the TRIMMED
   * text — that single rule covers a line starting with multi-space
   * indentation, mid-line column/alignment spacing, and any run of spaces
   * wide enough to matter, without needing a separate line-break-aware
   * rule at all. Trimming first (only the node's own outer edges) means
   * incidental HTML-authoring indentation sitting entirely in a text
   * node's leading/trailing whitespace, or in its own whitespace-only text
   * node between tags, never trips this — but a genuine multi-space
   * indent on an INTERIOR line survives the outer trim and still matches.
   */
  function hasMeaningfulPreformatting(raw: string): boolean {
    const trimmed = raw.trim();
    if (!trimmed) return false;
    if (trimmed.includes("\t")) return true;
    if (/ {2,}/.test(trimmed)) return true;
    return false;
  }
  /**
   * Conservative, deterministic acceptance test for a `<pre>` subtree:
   * every descendant element must be one of `SAFE_PRE_INLINE_TAGS` (so no
   * image/media/list/table/embed/script/etc — those tags simply aren't in
   * the allowlist), and every text node's raw value must show no evidence
   * of meaningful preformatting. Never inspects post ID; never guesses at
   * "looks like code" beyond these explicit, narrow signals — anything
   * ambiguous fails closed (returns false).
   */
  function isProseLikePre(node: Element): boolean {
    for (const el of descendants(node))
      if (!SAFE_PRE_INLINE_TAGS.includes(el.tagName)) return false;
    const queue: Node[] = [...children(node)];
    while (queue.length) {
      const current = queue.pop()!;
      if (current.nodeName === "#text" && "value" in current) {
        if (hasMeaningfulPreformatting(current.value)) return false;
      } else if (isElement(current)) {
        queue.push(...children(current));
      }
    }
    return true;
  }
  type OuterListItemClassification =
    | { kind: "empty" }
    | { kind: "flat"; content: EditorialInline[] }
    | { kind: "nested"; content: EditorialInline[]; children: EditorialInline[][] }
    | { kind: "invalid" };
  const isIgnorableListNode = (n: Node): boolean =>
    n.nodeName === "#text" && "value" in n && !n.value.trim();
  /**
   * Classifies exactly ONE outer `<li>` for the one-level `<ul>`-inside-
   * `<li>` nesting rule. Never guesses: any shape this can't represent
   * exactly (a nested `<ol>`, more than one nested `<ul>`, meaningful
   * content after the nested `<ul>`, a nested `<li>` that itself contains
   * another list, or non-`<li>` content inside the nested `<ul>`) reports
   * `"invalid"`, which fails the WHOLE outer list closed — never a partial/
   * best-effort result for that one item.
   */
  function classifyOuterListItem(li: Element): OuterListItemClassification {
    const kids = children(li);
    if (kids.some((k) => isElement(k) && k.tagName === "ol")) return { kind: "invalid" };
    const nestedULs = kids.filter((k) => isElement(k) && k.tagName === "ul") as Element[];
    if (nestedULs.length > 1) return { kind: "invalid" };
    if (nestedULs.length === 0) {
      const content = pack(inlineOnly(kids));
      return content.length ? { kind: "flat", content } : { kind: "empty" };
    }
    const nestedUL = nestedULs[0]!;
    const index = kids.indexOf(nestedUL);
    const before = kids.slice(0, index);
    const after = kids.slice(index + 1);
    // Meaningful prose after the nested <ul> cannot be represented by this
    // shape (parent content is a single flat run, always rendered before
    // the nested <ul>) — fail closed rather than reorder or drop it.
    if (after.some((n) => !isIgnorableListNode(n))) return { kind: "invalid" };
    const content = pack(inlineOnly(before));
    if (!content.length) return { kind: "invalid" };
    const childItems: EditorialInline[][] = [];
    for (const child of children(nestedUL)) {
      if (isIgnorableListNode(child)) continue;
      if (!isElement(child) || child.tagName !== "li") return { kind: "invalid" };
      // A second nesting level (or an ordered list) inside a nested child
      // is exactly the "arbitrary recursive nesting" this slice refuses.
      if (
        children(child).some((gc) => isElement(gc) && (gc.tagName === "ul" || gc.tagName === "ol"))
      )
        return { kind: "invalid" };
      const childContent = pack(inlineOnly(children(child)));
      if (childContent.length) childItems.push(childContent);
    }
    if (!childItems.length) return { kind: "invalid" };
    return { kind: "nested", content, children: childItems };
  }
  /**
   * A top-level `<ul>` with no nested list anywhere still produces the
   * plain, unchanged `unordered-list` block (byte/semantic-identical to
   * before this slice). Only once at least one outer item genuinely has a
   * supported one-level nested `<ul>` does this produce the additive
   * `nested-unordered-list` block instead — and then EVERY outer item
   * (nested or not) is represented in it, ordinary siblings with an empty
   * `children` array, preserving outer order exactly.
   */
  function parseUnorderedList(node: Element): EditorialBlock | null {
    const classifications: OuterListItemClassification[] = [];
    for (const child of children(node)) {
      if (isElement(child) && child.tagName === "li") {
        inspect(child);
        classifications.push(classifyOuterListItem(child));
      } else if (isIgnorableListNode(child)) continue;
      else say("LIST_STRUCTURE", node, "Non-item list content withheld", "error", "withheld");
    }
    if (classifications.some((c) => c.kind === "invalid")) {
      say(
        "UNSUPPORTED_STRUCTURE",
        node,
        "Nested list structure exceeds what can be represented safely (one nested <ul> level, ul-only, content only before it)",
        "error",
        "withheld",
      );
      return null;
    }
    const hasNested = classifications.some((c) => c.kind === "nested");
    if (!hasNested) {
      const items = classifications
        .filter(
          (c): c is Extract<OuterListItemClassification, { kind: "flat" }> => c.kind === "flat",
        )
        .map((c) => c.content);
      return items.length ? { type: "unordered-list", items } : null;
    }
    const items = classifications
      .filter(
        (c): c is Extract<OuterListItemClassification, { kind: "flat" | "nested" }> =>
          c.kind === "flat" || c.kind === "nested",
      )
      .map((c) => ({ content: c.content, children: c.kind === "nested" ? c.children : [] }));
    return items.length ? { type: "nested-unordered-list", items } : null;
  }
  /** Positive-safe-integer span, defaulting to 1; anything else (missing
   * digits, zero, negative, non-numeric) is reported to the caller as
   * malformed so the whole table can fail closed — never guessed or
   * silently coerced to 1. */
  function tableSpan(raw: string | undefined): number | null {
    if (raw === undefined) return 1;
    const trimmed = raw.trim();
    if (!/^[0-9]+$/.test(trimmed)) return null;
    const value = Number(trimmed);
    return Number.isSafeInteger(value) && value > 0 ? value : null;
  }
  /** A node that carries no structural meaning at the table/section/row
   * level: whitespace-only text, comments, or any other non-element node —
   * the same class of node every other part of this file already ignores
   * silently (see `flow`'s own `if (!isElement(node)) continue`). Never
   * ignores an element, even an empty one. */
  function isIgnorableTableNode(n: Node): boolean {
    if (isElement(n)) return false;
    return !(n.nodeName === "#text" && "value" in n && n.value.trim());
  }
  /**
   * Returns exactly `parent`'s element children, in source order, IF every
   * one of them is in `allowedTags` — ignoring only whitespace/comments.
   * Any other child (an unexpected element like <caption>/<colgroup>, or
   * meaningful text sitting directly inside <table>/<tr>) fails the whole
   * table closed with one diagnostic instead of being silently dropped by
   * a `.filter()` that would otherwise just lose that evidence.
   */
  function onlyAllowedChildren(
    parent: Element,
    allowedTags: readonly string[],
    contextLabel: string,
  ): Element[] | null {
    const result: Element[] = [];
    for (const child of children(parent)) {
      if (isIgnorableTableNode(child)) continue;
      if (!isElement(child) || !allowedTags.includes(child.tagName)) {
        say(
          "UNSUPPORTED_STRUCTURE",
          isElement(child) ? child : parent,
          `Unexpected content ${contextLabel}`,
          "error",
          "withheld",
        );
        return null;
      }
      result.push(child);
    }
    return result;
  }
  /**
   * Conservative table parser: preserves row/cell order, the real
   * <td>/<th> distinction, rowspan/colspan, and cell prose (including
   * multiple <p>s, <br>, safe inline formatting/links) via the same `flow`
   * used for every other block context — never a bespoke, weaker parser.
   * Fails the WHOLE table (returns null, one precise diagnostic) rather
   * than dropping a problematic row/cell and reporting the document as
   * complete: nested tables, non-row/non-cell structure (including an
   * unexpected element like <caption>/<colgroup> anywhere in the table/
   * section/row structure — never silently unwrapped or dropped),
   * malformed spans, and any non-paragraph content inside a cell (a
   * nested list, heading, image, blockquote, or table) are all rejected
   * this way.
   */
  function parseTable(node: Element): EditorialTableRow[] | null {
    if (descendants(node).some((d) => d.tagName === "table")) {
      say("UNSUPPORTED_STRUCTURE", node, "Nested tables are not supported", "error", "withheld");
      return null;
    }
    const topLevel = onlyAllowedChildren(node, ["thead", "tbody", "tfoot", "tr"], "inside <table>");
    if (topLevel === null) return null;
    const hasSections = topLevel.some((c) => c.tagName !== "tr");
    const hasBareRows = topLevel.some((c) => c.tagName === "tr");
    if (hasSections && hasBareRows) {
      say(
        "UNSUPPORTED_STRUCTURE",
        node,
        "Mixed row-section and bare-row table structure is not supported",
        "error",
        "withheld",
      );
      return null;
    }
    let rowSources: Element[];
    if (hasBareRows) {
      rowSources = topLevel;
    } else {
      rowSources = [];
      for (const section of topLevel) {
        const rows = onlyAllowedChildren(section, ["tr"], "inside a table section");
        if (rows === null) return null;
        rowSources.push(...rows);
      }
    }
    if (!rowSources.length) {
      say("UNSUPPORTED_STRUCTURE", node, "Table has no rows", "error", "withheld");
      return null;
    }
    const rows: EditorialTableRow[] = [];
    for (const tr of rowSources) {
      inspect(tr);
      const cellSources = onlyAllowedChildren(tr, ["td", "th"], "inside a table row");
      if (cellSources === null) return null;
      if (!cellSources.length) {
        say("UNSUPPORTED_STRUCTURE", tr, "Table row has no cells", "error", "withheld");
        return null;
      }
      const cells: EditorialTableRow["cells"] = [];
      for (const cellNode of cellSources) {
        inspect(cellNode);
        const a = attrs(cellNode);
        const rowSpan = tableSpan(a["rowspan"]);
        const colSpan = tableSpan(a["colspan"]);
        if (rowSpan === null || colSpan === null) {
          say("UNSUPPORTED_STRUCTURE", cellNode, "Malformed rowspan/colspan", "error", "withheld");
          return null;
        }
        const parts = flow(children(cellNode));
        const paragraphs: EditorialInline[][] = [];
        for (const part of parts) {
          if (part.type === "paragraph") paragraphs.push(part.content);
          else {
            say(
              "UNSUPPORTED_STRUCTURE",
              cellNode,
              "Only prose paragraphs are supported inside table cells",
              "error",
              "withheld",
            );
            return null;
          }
        }
        cells.push({
          kind: cellNode.tagName === "th" ? "header" : "data",
          rowSpan,
          colSpan,
          paragraphs,
        });
      }
      rows.push({ cells });
    }
    return rows;
  }
  /**
   * A single, explicitly reviewed WordPress source (wp-post:15374) whose
   * ENTIRE archived body is wrapped in one legacy `<blockquote>` — confirmed
   * by direct inspection to be a wrapper accident (64 `<p>` + 2 `<ul>`
   * direct children, no descendant blockquote, no real quotation
   * semantics), not a genuine whole-document quote. Identity is the EXACT
   * real archived hydration source identity actually present in
   * `wordpress_archive_documents` for this post — postId, source key, AND
   * source URL, all three required — never the visible text/title, and
   * never a suffix/postId-only match or an old/alternate staging-key
   * convention. A matching identity alone is NOT sufficient either: every
   * structural assumption below is re-verified on every call, so if the
   * archived shape ever changed, this exception would silently stop
   * applying and the ordinary (fail-closed) blockquote path — unchanged for
   * every other document — would take over instead.
   */
  const REVIEWED_WHOLE_DOCUMENT_BLOCKQUOTE_WRAPPER_IDENTITY = {
    postId: 15374,
    key: "wordpress:post:15374",
    url: "https://mmeditorial.com.br/zf-chega-aos-65-anos-de-atuacao-no-brasil-preparada-para-o-futuro/",
  } as const;
  function reviewedWholeDocumentBlockquoteWrapper(rootNode: Node): Element | null {
    if (
      source.postId !== REVIEWED_WHOLE_DOCUMENT_BLOCKQUOTE_WRAPPER_IDENTITY.postId ||
      source.key !== REVIEWED_WHOLE_DOCUMENT_BLOCKQUOTE_WRAPPER_IDENTITY.key ||
      source.url !== REVIEWED_WHOLE_DOCUMENT_BLOCKQUOTE_WRAPPER_IDENTITY.url
    )
      return null;
    const topElements = children(rootNode).filter((n) => isElement(n));
    if (topElements.length !== 1) return null;
    const only = topElements[0]!;
    if (!isElement(only) || only.tagName !== "blockquote" || only.attrs.length !== 0) return null;
    if (descendants(only).some((d) => d.tagName === "blockquote")) return null;
    return only;
  }
  const reviewedWrapper = reviewedWholeDocumentBlockquoteWrapper(root);
  if (reviewedWrapper)
    say(
      "REVIEWED_WRAPPER_UNWRAPPED",
      reviewedWrapper,
      "Reviewed legacy whole-document <blockquote> wrapper removed; children normalized as ordinary body content",
      "info",
      "normalized",
    );
  const blocks = flow(children(reviewedWrapper ?? root));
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
