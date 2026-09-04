import { z } from "zod";
import type { EditorialDocument, EditorialInline } from "../domain/document.ts";
import { isDocumentLinkUrl, isDocumentWebUrl, youtubeResource } from "../domain/document-urls.ts";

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
const block = z.discriminatedUnion("type", [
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
  z.object({ type: z.literal("image"), media }).strict(),
  z
    .object({
      type: z.literal("embed"),
      provider: z.literal("youtube"),
      resourceId: z.string().regex(/^[A-Za-z0-9_-]{11}$/),
      originalUrl: webUrl,
    })
    .strict(),
  z.object({ type: z.literal("horizontal-rule") }).strict(),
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
export const editorialDocumentSchema = budget
  .pipe(z.object({ version: z.literal(1), blocks: z.array(block) }).strict())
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
      if ("items" in item) item.items.forEach((nodes) => check(nodes));
      if (item.type === "blockquote") item.paragraphs.forEach((nodes) => check(nodes));
      if (item.type === "image") check(item.media.caption);
      if (item.type === "embed" && youtubeResource(item.originalUrl) !== item.resourceId)
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["blocks", index],
          message: "Embed URL/provider/resource mismatch",
        });
    });
  }) satisfies z.ZodType<EditorialDocument, z.ZodTypeDef, unknown>;
