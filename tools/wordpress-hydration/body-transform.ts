/**
 * Converts an archived WordPress post's `rendered_html` into this CMS's
 * NATIVE (version 2) document representation — the smallest representation
 * already built into the CMS, with no parallel "legacy content" model and no
 * raw-HTML escape hatch (none exists in `editorialDocumentSchema`; see
 * src/content/validation/document.ts).
 *
 * Reuses `tools/wordpress-probe/normalize-body.ts` — an existing, already
 * safe, parse5-based HTML→blocks normalizer — for the actual HTML parsing
 * and structural safety guarantees (script/style/event-handler/iframe
 * stripping, URL policy, resource limits). That module only ever produces a
 * version-1 document (`EditorialMediaReference` "legacy" images, `logicalId`
 * left null); this file's job is exactly the second step legacy import never
 * did: resolving each legacy image against this archive's OWN preserved
 * assets (`wordpress_archive_assets`) and re-expressing the whole document
 * as version 2 (`NativeEditorialMediaReference` only — v2 disallows the
 * "legacy" shape entirely, so an unresolved image cannot be carried through
 * as a v2 image block at all).
 *
 * `normalizeLegacyBody`'s optional `media` (full WordPress REST attachment
 * objects, used there to cross-validate class="wp-image-NNN" against a
 * known attachment) is always passed as `[]` here: the archive does not
 * preserve that shape, only its OWN simpler, already-verified
 * `wordpress_archive_assets` index (sha256/mime/dimensions per
 * wordpress_media_id). `normalizeLegacyBody` still populates
 * `legacy.wordpressId` straight from the `wp-image-NNN` class attribute
 * without needing that array (see normalize-body.ts's `image()`: `wordpressId:
 * match?.id ?? sourceId`), so resolution here proceeds directly against the
 * archive's index — arguably a more authoritative source than re-trusting a
 * live WordPress media API response would have been anyway.
 *
 * Never fabricates: an image that cannot be resolved to a promotable native
 * asset becomes an explicit, visible text marker (optionally carrying the
 * original alt text, itself real preserved data) — never a broken image, a
 * fabricated substitute, or a silently dropped block.
 */
import type {
  EditorialBlock,
  EditorialBlockV2,
  EditorialDocument,
  EditorialInline,
} from "../../src/content/domain/document.ts";
import { nativeMediaId } from "../../src/server/editorial/media/identity.ts";
import { SUPPORTED_IMAGE_MIME_TYPES, type SupportedImageMimeType } from "../../src/server/editorial/media/sniff.ts";
import { normalizeLegacyBody, type BodyDiagnostic } from "../wordpress-probe/normalize-body.ts";
import type { HydrationDiagnostic, PromotedMediaAsset } from "./core.ts";

export type ArchiveAssetCandidate = {
  wordpressMediaId: number | null;
  /** 'derived' is a locally-generated renderable resize/re-encode of an
   * already-archived 'source' master (see
   * tools/wordpress-hydration/oversized-cover-derivative-cli.ts) — never a
   * WordPress-provided rendition, never something this codebase archived
   * directly from the source site. */
  variantRole: "source" | "full-size" | "direct" | "derived";
  sourceUrl: string;
  sha256: string;
  byteSize: number;
  mimeType: string;
  width: number | null;
  height: number | null;
  disposition: "renderable" | "download-only" | "quarantined";
  /** From `wordpress_archive_assets.metadata_json.alt`, when present and
   * non-empty. Real preserved WordPress data — never fabricated. */
  metadataAlt: string | null;
};

/** All archive-asset rows for one archived document, indexed for resolution. */
export type ArchiveAssetIndex = {
  byWordpressMediaId(id: number): ArchiveAssetCandidate[];
  byExactSourceUrl(url: string): ArchiveAssetCandidate[];
};

export function buildArchiveAssetIndex(rows: readonly ArchiveAssetCandidate[]): ArchiveAssetIndex {
  const byId = new Map<number, ArchiveAssetCandidate[]>();
  const byUrl = new Map<string, ArchiveAssetCandidate[]>();
  for (const row of rows) {
    if (row.wordpressMediaId !== null) {
      const list = byId.get(row.wordpressMediaId) ?? [];
      list.push(row);
      byId.set(row.wordpressMediaId, list);
    }
    const list = byUrl.get(row.sourceUrl) ?? [];
    list.push(row);
    byUrl.set(row.sourceUrl, list);
  }
  const variantRank: Record<ArchiveAssetCandidate["variantRole"], number> = {
    "full-size": 0,
    source: 1,
    derived: 2,
    direct: 3,
  };
  const sorted = (list: ArchiveAssetCandidate[]) =>
    [...list].sort((a, b) => variantRank[a.variantRole] - variantRank[b.variantRole]);
  return {
    byWordpressMediaId: (id) => sorted(byId.get(id) ?? []),
    byExactSourceUrl: (url) => sorted(byUrl.get(url) ?? []),
  };
}

export type ImageResolution =
  | { outcome: "promoted"; asset: PromotedMediaAsset; alt: string | null }
  | { outcome: "unresolved"; reason: "no-match"; alt: string | null }
  | { outcome: "unresolved"; reason: "unsupported-mime"; alt: string | null; mimeType: string };

function isPromotableMime(mime: string): mime is SupportedImageMimeType {
  return (SUPPORTED_IMAGE_MIME_TYPES as readonly string[]).includes(mime);
}

function toPromotedAsset(candidate: ArchiveAssetCandidate): PromotedMediaAsset | null {
  if (
    candidate.disposition !== "renderable" ||
    !isPromotableMime(candidate.mimeType) ||
    candidate.width === null ||
    candidate.height === null ||
    candidate.width <= 0 ||
    candidate.height <= 0
  )
    return null;
  return {
    mediaId: nativeMediaId(candidate.sha256),
    objectKey: `wordpress-public-archive/sha256/${candidate.sha256}`,
    contentHash: candidate.sha256,
    mimeType: candidate.mimeType,
    byteSize: candidate.byteSize,
    width: candidate.width,
    height: candidate.height,
  };
}

/** Resolves one legacy image reference against the archive's own asset
 * index. Never invents an asset: a mime outside the CMS's supported set
 * (jpeg/png/webp — see media/sniff.ts) is reported, not force-fit. */
export function resolveLegacyImage(
  media: Extract<EditorialBlock, { type: "image" }>["media"],
  index: ArchiveAssetIndex,
): ImageResolution {
  const candidates =
    media.legacy.wordpressId !== null
      ? index.byWordpressMediaId(media.legacy.wordpressId)
      : index.byExactSourceUrl(media.originalUrl);
  const renderable = candidates.filter((c) => c.disposition === "renderable");
  if (!renderable.length) return { outcome: "unresolved", reason: "no-match", alt: media.alt };
  const promotable = renderable.map(toPromotedAsset).find((a): a is PromotedMediaAsset => a !== null);
  if (!promotable)
    return {
      outcome: "unresolved",
      reason: "unsupported-mime",
      alt: media.alt,
      mimeType: renderable[0]!.mimeType,
    };
  return { outcome: "promoted", asset: promotable, alt: media.alt };
}

/** A visible, explicit, non-fabricated stand-in for an image that could not
 * be resolved to a promotable native asset. Carries the original alt text
 * (real preserved data) when present — never a broken/placeholder image. */
function unresolvedImageParagraph(resolution: Extract<ImageResolution, { outcome: "unresolved" }>): EditorialBlockV2 {
  const label = resolution.alt?.trim()
    ? `[Imagem do arquivo original não recuperada nesta hidratação: ${resolution.alt.trim()}]`
    : "[Imagem do arquivo original não recuperada nesta hidratação]";
  return { type: "paragraph", content: [{ type: "text", text: label }] };
}

function convertBlockToV2(
  block: EditorialBlock,
  index: ArchiveAssetIndex,
  onResolution: (resolution: ImageResolution) => void,
): EditorialBlockV2 {
  if (block.type !== "image") return block as EditorialBlockV2;
  const resolution = resolveLegacyImage(block.media, index);
  onResolution(resolution);
  if (resolution.outcome === "unresolved") return unresolvedImageParagraph(resolution);
  return {
    type: "image",
    media: {
      role: "body",
      source: "native",
      mediaId: resolution.asset.mediaId,
      ...(block.media.link ? { link: block.media.link } : {}),
      alt: resolution.alt,
      caption: block.media.caption as EditorialInline[],
      sourceDimensions: { width: resolution.asset.width, height: resolution.asset.height },
    },
  };
}

/**
 * Strips a standalone legacy pagination/date-stamp artifact paragraph — e.g.
 * "Page 1/2, 2015-05-13" — a leftover print/PDF-layout marker, not editorial
 * prose. Deliberately narrow and exact, calibrated against real production
 * data: across all 1,255 hydration candidates surveyed, this pattern
 * occurred in exactly ONE document, always as its own paragraph containing
 * NOTHING else, in the exact shape `Page <n>/<m>, <YYYY-MM-DD>`. Only that
 * precise, whole-paragraph shape is matched — a paragraph merely mentioning
 * "Page" as part of real prose ("Veja a página 3 do relatório...") never has
 * this as its ENTIRE, sole text content, so it is never touched. Other
 * variants (no trailing date, Portuguese "Página", different separators)
 * are deliberately NOT matched: no real sample proves them yet, and
 * guessing at unproven shapes is exactly the "invent a global heuristic
 * from one post" this rule exists to avoid.
 */
const PAGE_ARTIFACT_PATTERN = /^Page\s+\d+\s*\/\s*\d+\s*,\s*\d{4}-\d{2}-\d{2}$/i;

function isPageArtifactParagraph(block: EditorialBlockV2): boolean {
  return (
    block.type === "paragraph" &&
    block.content.length === 1 &&
    block.content[0]!.type === "text" &&
    PAGE_ARTIFACT_PATTERN.test(block.content[0]!.text.trim())
  );
}

/**
 * Flattens a paragraph's ENTIRE inline content to plain text — any number of
 * sibling nodes, any nesting of `strong`/`emphasis`, a `line-break` read as a
 * space (both collapsed away by `normalizeWhitespace` at the comparison
 * site). Deliberately structure-TOLERANT, not text-fuzzy: this concatenates
 * every text leaf in encounter order and returns it for an EXACT string
 * comparison elsewhere — it never guesses, drops, or reorders content.
 *
 * This generality is itself calibrated against a real, previously-missed
 * production case: `wp-post:11586`'s title paragraph is `<strong>MA8
 * C</strong><strong>onsulting </strong><strong>participa da Fenatran
 * 2015…</strong>` — three SEPARATE sibling `strong` nodes (evidently split by
 * manual mid-word bold-toggling or a copy-paste artifact in the original
 * WordPress editor), not the single wrapped node the original, narrower
 * version of this function required. Splitting bold formatting into several
 * adjacent tags is visually invisible (three consecutive `<strong>` render
 * identically to one spanning the same text) but broke exact structural
 * matching. `link` nodes are refused (return null) — a link inside a title
 * would be a genuinely different, so-far-unproven shape, not a proven
 * formatting-split variant; if the paragraph contains anything else that
 * doesn't reduce to a text leaf, no match is returned.
 */
function flatParagraphText(block: EditorialBlockV2): string | null {
  if (block.type !== "paragraph") return null;
  const parts: string[] = [];
  const walk = (nodes: EditorialInline[]): boolean =>
    nodes.every((node) => {
      switch (node.type) {
        case "text":
          parts.push(node.text);
          return true;
        case "line-break":
          parts.push(" ");
          return true;
        case "strong":
        case "emphasis":
          return walk(node.children);
        case "link":
          return false;
        default:
          return false;
      }
    });
  if (!walk(block.content)) return null;
  return parts.join("");
}

const normalizeWhitespace = (value: string) => value.trim().replace(/\s+/g, " ");

/**
 * Parses ONLY the date shapes actually proven in real archived leading
 * headers across a full-corpus audit (1,255 candidates, see final report):
 * ISO `YYYY-MM-DD`, and the two-digit day-first forms `DD/MM/YYYY`,
 * `DD-MM-YYYY`, and `DD.MM.YYYY` — all three separators this agency's own
 * legacy press-release template was found using. Returns ISO or null — never
 * guesses at an unproven format (e.g. a bare `DD.MM` with no year, or a
 * month-first reading, are deliberately left unmatched until a real sample
 * proves them).
 */
function parseKnownHeaderDate(text: string): string | null {
  const value = text.trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = /^(\d{2})[./-](\d{2})[./-](\d{4})$/.exec(value);
  if (m) return `${m[3]}-${m[2]}-${m[1]}`;
  return null;
}

/**
 * Strips a leading "letterhead" header — a paragraph that is EXACTLY the
 * Release's own title, immediately followed by a paragraph that is EXACTLY
 * its own historical date — reproducing what the CMS already renders
 * (title + editorial date) as redundant, legacy print-letterhead body text.
 * Calibrated against real production data: this exact two-paragraph shape,
 * with the date matching the Release's OWN frozen editorial date, was found
 * in 8 of 1,254 hydration candidates (see final report), always directly
 * confirmed against the raw archived HTML (a centered bold title + a
 * right-aligned date paragraph — a legacy press-release template).
 *
 * Both conditions are required together and checked independently: a title
 * echo with no matching date paragraph right after it is left untouched (an
 * ordinary title mention elsewhere in the body is never affected), and a
 * date-only paragraph not immediately preceded by an exact title match is
 * left untouched too. Only the recognized date formats above are matched —
 * an unfamiliar date shape is treated as ordinary prose, never guessed at.
 */
export function stripLeadingTitleDateHeader(
  blocks: EditorialBlockV2[],
  expectedTitle: string,
  expectedEditorialDate: string | null,
): { blocks: EditorialBlockV2[]; removed: string | null } {
  if (!expectedEditorialDate || blocks.length < 2) return { blocks, removed: null };
  const titleText = flatParagraphText(blocks[0]!);
  const dateText = flatParagraphText(blocks[1]!);
  if (titleText === null || dateText === null) return { blocks, removed: null };
  if (normalizeWhitespace(titleText) !== normalizeWhitespace(expectedTitle)) return { blocks, removed: null };
  if (parseKnownHeaderDate(dateText) !== expectedEditorialDate) return { blocks, removed: null };
  return { blocks: blocks.slice(2), removed: dateText.trim() };
}

export type BodyTransformResult = {
  status: "complete" | "review-required" | "blocked";
  document: EditorialDocument; // always version 2
  mediaAssetsToPromote: PromotedMediaAsset[];
  diagnostics: HydrationDiagnostic[];
  normalizationDiagnostics: BodyDiagnostic[];
};

export function transformArchivedHtmlToNativeDocument(input: {
  sourceKey: string;
  postId: number;
  sourceUrl: string;
  sourceRevision: string;
  html: string;
  assetIndex: ArchiveAssetIndex;
}): BodyTransformResult {
  const normalized = normalizeLegacyBody({
    source: { key: input.sourceKey, postId: input.postId, url: input.sourceUrl, revision: input.sourceRevision },
    html: input.html,
    media: [],
  });
  if (normalized.status === "blocked" || !normalized.document) {
    return {
      status: "blocked",
      document: { version: 2, blocks: [] },
      mediaAssetsToPromote: [],
      diagnostics: [],
      normalizationDiagnostics: normalized.diagnostics,
    };
  }
  const diagnostics: HydrationDiagnostic[] = [];
  const promoted = new Map<string, PromotedMediaAsset>();
  const blocks = normalized.document.blocks.map((block) =>
    convertBlockToV2(block, input.assetIndex, (resolution) => {
      if (resolution.outcome === "promoted") {
        promoted.set(resolution.asset.mediaId, resolution.asset);
        diagnostics.push({ code: "INLINE_MEDIA_PROMOTED", detail: resolution.asset.mediaId });
      } else if (resolution.reason === "unsupported-mime") {
        diagnostics.push({
          code: "INLINE_MEDIA_UNSUPPORTED_MIME",
          detail: `mime=${resolution.mimeType}`,
        });
      } else {
        diagnostics.push({ code: "INLINE_MEDIA_UNRESOLVED", detail: resolution.alt ?? "(no alt text)" });
      }
    }),
  );
  const filteredBlocks = blocks.filter((block) => {
    if (!isPageArtifactParagraph(block)) return true;
    diagnostics.push({ code: "PAGE_ARTIFACT_REMOVED", detail: (block as { content: { text: string }[] }).content[0]!.text });
    return false;
  });
  return {
    status: normalized.status,
    document: { version: 2, blocks: filteredBlocks },
    mediaAssetsToPromote: [...promoted.values()],
    diagnostics,
    normalizationDiagnostics: normalized.diagnostics,
  };
}
