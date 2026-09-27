import { z } from "zod";
import type { EditorialDocument, EditorialInline } from "../domain/document.ts";
import {
  isDocumentLinkUrl,
  isDocumentWebUrl,
  soundcloudResource,
  youtubeResource,
} from "../domain/document-urls.ts";

const webUrl = z.string().refine(isDocumentWebUrl, "Expected credential-free HTTP(S) URL");
const inlineSchema: z.ZodType<EditorialInline> = z.lazy(() =>
  z.discriminatedUnion("type", [
    z.object({ type: z.literal("text"), text: z.string().min(1) }).strict(),
    z.object({ type: z.literal("line-break") }).strict(),
    z.object({ type: z.literal("strong"), children: z.array(inlineSchema).min(1) }).strict(),
    z.object({ type: z.literal("emphasis"), children: z.array(inlineSchema).min(1) }).strict(),
    z
      .object({
        type: z.literal("link"),
        href: z.string().refine(isDocumentLinkUrl, "Unsafe link URL"),
        children: z.array(inlineSchema).min(1),
      })
      .strict(),
  ]),
);
const content = z.array(inlineSchema).min(1);
const dimension = z.number().int().positive().safe();
const media = z
  .object({
    role: z.literal("body"),
    logicalId: z.string().min(1).nullable(),
    originalUrl: webUrl,
    link: z.string().refine(isDocumentLinkUrl).optional(),
    alt: z.string().nullable(),
    caption: z.array(inlineSchema),
    sourceDimensions: z.object({ width: dimension, height: dimension }).strict().nullable(),
    legacy: z
      .object({
        wordpressId: dimension.nullable(),
        stagedMediaKey: z.string().min(1).nullable(),
        htmlDimensions: z
          .object({
            width: z.number().int().nonnegative().safe().nullable(),
            height: z.number().int().nonnegative().safe().nullable(),
          })
          .strict(),
        variants: z.array(
          z
            .object({ url: webUrl, width: dimension.optional(), height: dimension.optional() })
            .strict(),
        ),
      })
      .strict(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (
      (value.logicalId === null) !== (value.legacy.stagedMediaKey === null) ||
      (value.logicalId !== null && value.legacy.wordpressId === null)
    )
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Logical media identity requires an explicit staged source match",
      });
  });
const tableCell = z
  .object({
    kind: z.union([z.literal("data"), z.literal("header")]),
    rowSpan: z.number().int().positive().safe(),
    colSpan: z.number().int().positive().safe(),
    paragraphs: z.array(content),
  })
  .strict();
const tableRow = z.object({ cells: z.array(tableCell).min(1) }).strict();
const table = z.object({ type: z.literal("table"), rows: z.array(tableRow).min(1) }).strict();
const nestedUnorderedListItem = z.object({ content, children: z.array(content) }).strict();
const nestedUnorderedList = z
  .object({
    type: z.literal("nested-unordered-list"),
    items: z.array(nestedUnorderedListItem).min(1),
  })
  .strict();
/** Every non-image block, shared verbatim between document versions 1 and 2. */
const nonImageBlocks = [
  z.object({ type: z.literal("paragraph"), content }).strict(),
  z
    .object({
      type: z.literal("heading"),
      level: z.union([z.literal(2), z.literal(3), z.literal(4), z.literal(5), z.literal(6)]),
      content,
    })
    .strict(),
  z.object({ type: z.literal("unordered-list"), items: z.array(content).min(1) }).strict(),
  z
    .object({
      type: z.literal("ordered-list"),
      start: z.number().int().safe(),
      items: z.array(content).min(1),
    })
    .strict(),
  z.object({ type: z.literal("blockquote"), paragraphs: z.array(content).min(1) }).strict(),
  /**
   * `provider` stays a plain (non-nested-discriminated) union so this whole
   * object remains a single `ZodObject` the OUTER `z.discriminatedUnion`
   * (keyed on `type`) can introspect. Exact per-provider resourceId shape is
   * enforced below, in the document-level `superRefine`, by requiring
   * `resourceId` to equal what the provider's own resource parser
   * (`youtubeResource`/`soundcloudResource`) independently extracts from
   * `originalUrl` — a malformed/mismatched/wrong-provider resourceId can
   * never merely "look right" here and slip through.
   */
  z
    .object({
      type: z.literal("embed"),
      provider: z.union([z.literal("youtube"), z.literal("soundcloud")]),
      resourceId: z.string().min(1),
      originalUrl: webUrl,
    })
    .strict(),
  z.object({ type: z.literal("horizontal-rule") }).strict(),
  table,
  nestedUnorderedList,
] as const;
const block = z.discriminatedUnion("type", [
  ...nonImageBlocks,
  z.object({ type: z.literal("image"), media }).strict(),
]);
/**
 * NATIVE/MANAGED MEDIA (document version 2 only) — mirrors legacy `media`'s
 * contextual fields (alt/caption/link/sourceDimensions) exactly; only the
 * identity/provenance half differs. No `legacy` bundle: native media never
 * fabricates WordPress fields it doesn't have. `mediaId` is required (never
 * null) — native identity is always known at authoring time, unlike legacy's
 * `logicalId`, which can still be pending migration/staging.
 */
const nativeMedia = z
  .object({
    role: z.literal("body"),
    source: z.literal("native"),
    mediaId: z.string().min(1),
    link: z.string().refine(isDocumentLinkUrl).optional(),
    alt: z.string().nullable(),
    caption: z.array(inlineSchema),
    sourceDimensions: z.object({ width: dimension, height: dimension }).strict().nullable(),
  })
  .strict();
const blockV2 = z.discriminatedUnion("type", [
  ...nonImageBlocks,
  z.object({ type: z.literal("image"), media: nativeMedia }).strict(),
]);
/** Budget untrusted data before recursive Zod parsing, including cyclic JS inputs. */
const budget = z.unknown().superRefine((input, ctx) => {
  const pending = [{ value: input, depth: 0 }];
  let count = 0;
  while (pending.length) {
    const item = pending.pop()!;
    if (++count > 20000 || item.depth > 64) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Document exceeds structural validation budget",
        fatal: true,
      });
      return z.NEVER;
    }
    if (item.value && typeof item.value === "object")
      for (const value of Object.values(item.value)) pending.push({ value, depth: item.depth + 1 });
  }
});
/**
 * `version` is a literal discriminant, dispatched by `z.discriminatedUnion`
 * before any other check runs — a document shaped for one version can never
 * be accepted by mistake under the other (e.g. a native `image.media` inside
 * a v1 document, or a legacy one inside v2, is rejected as an unrecognized
 * shape for that version, not silently coerced). The v1 branch below is
 * character-for-character the same object schema as before this change —
 * nothing about legacy parsing, validation or fingerprint-relevant shape is
 * touched. The shared `superRefine` below is also unchanged code, now simply
 * type-checked against the wider (v1 | v2) union.
 */
const v1Document = z.object({ version: z.literal(1), blocks: z.array(block) }).strict();
const v2Document = z.object({ version: z.literal(2), blocks: z.array(blockV2) }).strict();
export const editorialDocumentSchema = budget
  .pipe(z.discriminatedUnion("version", [v1Document, v2Document]))
  .superRefine((document, ctx) => {
    function check(nodes: EditorialInline[], insideLink = false) {
      for (const node of nodes)
        if ("children" in node) {
          if (insideLink && node.type === "link")
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              message: "Nested links are not supported",
            });
          check(node.children, insideLink || node.type === "link");
        }
    }
    document.blocks.forEach((item, index) => {
      if ("content" in item) check(item.content);
      if ("items" in item && item.type !== "nested-unordered-list")
        item.items.forEach((nodes) => check(nodes));
      if (item.type === "blockquote") item.paragraphs.forEach((nodes) => check(nodes));
      if (item.type === "table")
        item.rows.forEach((row) =>
          row.cells.forEach((cell) => cell.paragraphs.forEach((nodes) => check(nodes))),
        );
      if (item.type === "nested-unordered-list")
        item.items.forEach((listItem) => {
          check(listItem.content);
          listItem.children.forEach((nodes) => check(nodes));
        });
      if (item.type === "image") check(item.media.caption);
      if (
        item.type === "embed" &&
        (item.provider === "youtube" ? youtubeResource : soundcloudResource)(item.originalUrl) !==
          item.resourceId
      )
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["blocks", index],
          message: "Embed URL/provider/resource mismatch",
        });
    });
  }) satisfies z.ZodType<EditorialDocument, z.ZodTypeDef, unknown>;
