import { z } from "zod";
import { publicationHistory } from "./history.ts";
import type {
  AdminResult,
  DraftView,
  EditorialSituation,
  SaveOutcome,
} from "../../../admin/contracts.ts";
import { canonicalContentJson } from "../../../content/fingerprint.ts";
import { opaqueIdSchema } from "../../../content/validation/revision.ts";
import { editorialDocumentSchema } from "../../../content/validation/document.ts";
import type { EditorialDocument } from "../../../content/domain/document.ts";
import type { ArticleCoverImage } from "../../../content/domain/archive.ts";
import { requireEditorialContext, EditorialAuthorizationError } from "../auth/index.ts";
import { EditorialAuthenticationError } from "../auth/access-jwt.ts";
import { EditorialAuthConfigurationError } from "../auth/config.ts";
import type { EditorialServices } from "../runtime/services.ts";
import { articleDraftMetadataSchema, type ArticleDraftRow } from "../validation/draft.ts";
import { mediaAssetMatchesUsage, mediaReviewFingerprints } from "../media-review.ts";
import { articleNativeMediaUsages } from "../../../content/article-media.ts";
import { getRequestServingOrigin } from "../runtime/request-context.ts";
import type { WriteMediaReviewConfirmation } from "../persistence/media-review-confirmations.ts";
import type { MediaReviewConfirmationRow } from "../persistence/media-review-confirmations.ts";

import { matchesDraft, proposedArticlePath } from "../persistence/lifecycle.ts";

const lifecycleInput = z
  .object({ id: opaqueIdSchema, expectedVersion: z.number().int().positive().safe() })
  .strict();

const title = z
  .string()
  .trim()
  .min(1, "Informe um título.")
  .max(500, "Use até 500 caracteres no título.");
const createInput = z.object({ kind: z.enum(["release", "editorial"]), title }).strict();
const openInput = z.object({ id: opaqueIdSchema }).strict();
const previewInput = openInput.extend({ version: z.number().int().positive().safe() }).strict();
const saveInput = z
  .object({
    id: opaqueIdSchema,
    expectedVersion: z.number().int().positive().safe(),
    title,
    summary: z.string().trim().max(5000, "Use até 5.000 caracteres no resumo."),
    document: editorialDocumentSchema.optional(),
    byline: articleDraftMetadataSchema.shape.byline.nullable(),
    cover: articleDraftMetadataSchema.shape.cover.nullable().optional(),
    editorialDate: articleDraftMetadataSchema.shape.editorialDate.nullable(),
    caseIds: z
      .array(opaqueIdSchema)
      .max(20)
      .refine((items) => new Set(items).size === items.length, "Cases relacionados repetidos.")
      .optional(),
    eventIds: z
      .array(opaqueIdSchema)
      .max(20)
      .refine((items) => new Set(items).size === items.length, "Eventos relacionados repetidos.")
      .optional(),
    mediaReview: z
      .array(
        z
          .object({
            target: z.string().min(1),
            mediaId: z.string().min(1),
            rightsConfirmed: z.boolean(),
            accessibilityConfirmed: z.boolean(),
          })
          .strict(),
      )
      .optional(),
  })
  .strict();
const listInput = z
  .object({
    q: z.string().trim().max(200),
    kind: z.enum(["all", "release", "editorial"]),
    situation: z.enum(["all", "draft", "published", "changes", "withdrawn"]),
    sort: z.enum(["activity", "title"]),
  })
  .strict();

class DraftNotFoundError extends Error {}
class PreviewExpiredError extends Error {}
class MediaReferenceError extends Error {}

// Existing provenance stays immutable. A genuinely new native identity enters
// only after server-owned media_assets persistence proves the upload exists.
async function preserveMediaReferences(
  current: EditorialDocument,
  next: EditorialDocument,
  currentCover: ArticleCoverImage | undefined,
  nextCover: ArticleCoverImage | undefined,
  services: EditorialServices,
) {
  if (current.version !== next.version) throw new MediaReferenceError();
  const references = (document: EditorialDocument) =>
    document.blocks.flatMap((block) => {
      if (block.type !== "image") return [];
      const { alt: _alt, caption: _caption, ...identity } = block.media;
      return [canonicalContentJson(identity)];
    });
  const available = new Set(references(current));
  for (const block of next.blocks) {
    if (block.type !== "image") continue;
    const { alt: _alt, caption: _caption, ...identity } = block.media;
    if (available.has(canonicalContentJson(identity))) continue;
    if (!("mediaId" in block.media)) throw new MediaReferenceError();
    const asset = await services.mediaAssets.get(block.media.mediaId);
    if (
      !mediaAssetMatchesUsage(asset ?? undefined, {
        target: "new-body-media",
        mediaId: block.media.mediaId,
        alt: block.media.alt,
        sourceDimensions: block.media.sourceDimensions,
      })
    )
      throw new MediaReferenceError();
  }
  if (
    nextCover &&
    canonicalContentJson({
      mediaId: nextCover.mediaId,
      sourceDimensions: nextCover.sourceDimensions,
    }) !==
      canonicalContentJson(
        currentCover
          ? { mediaId: currentCover.mediaId, sourceDimensions: currentCover.sourceDimensions }
          : null,
      )
  ) {
    const asset = await services.mediaAssets.get(nextCover.mediaId);
    if (
      !mediaAssetMatchesUsage(asset ?? undefined, {
        target: "article.cover",
        mediaId: nextCover.mediaId,
        alt: nextCover.alt,
        sourceDimensions: nextCover.sourceDimensions,
      })
    )
      throw new MediaReferenceError();
  }
}

async function presentMediaReview(draft: ArticleDraftRow, services: EditorialServices) {
  const confirmations = new Map(
    (await services.mediaReviews.list(draft.contentId)).map((item) => [item.target, item]),
  );
  return Promise.all(
    articleNativeMediaUsages({ cover: draft.metadata.cover, document: draft.document }).map(
      async (usage) => {
        const fingerprints = await mediaReviewFingerprints(usage);
        const confirmation = confirmations.get(usage.target);
        return {
          target: usage.target,
          mediaId: usage.mediaId,
          alt: usage.alt,
          rightsConfirmed:
            confirmation?.mediaId === usage.mediaId &&
            confirmation.rightsFingerprint === fingerprints.rights,
          accessibilityConfirmed:
            confirmation?.mediaId === usage.mediaId &&
            confirmation.accessibilityFingerprint === fingerprints.accessibility,
        };
      },
    ),
  );
}

async function confirmationWrites(
  draft: ArticleDraftRow,
  requested: NonNullable<z.infer<typeof saveInput>["mediaReview"]>,
  existing: readonly MediaReviewConfirmationRow[],
  actor: string,
  now: string,
): Promise<WriteMediaReviewConfirmation[]> {
  const usages = articleNativeMediaUsages({
    cover: draft.metadata.cover,
    document: draft.document,
  });
  const byTarget = new Map(requested.map((item) => [item.target, item]));
  const existingByTarget = new Map(existing.map((item) => [item.target, item]));
  if (
    byTarget.size !== requested.length ||
    requested.some(
      (item) =>
        !usages.some((usage) => usage.target === item.target && usage.mediaId === item.mediaId),
    )
  )
    throw new MediaReferenceError();
  return Promise.all(
    usages.map(async (usage) => {
      const requestedItem = byTarget.get(usage.target);
      const fingerprints = await mediaReviewFingerprints(usage);
      const previous = existingByTarget.get(usage.target);
      const keepRights =
        requestedItem?.rightsConfirmed &&
        previous?.mediaId === usage.mediaId &&
        previous.rightsFingerprint === fingerprints.rights &&
        !!previous.rightsConfirmedBy &&
        !!previous.rightsConfirmedAt;
      const keepAccessibility =
        requestedItem?.accessibilityConfirmed &&
        previous?.mediaId === usage.mediaId &&
        previous.accessibilityFingerprint === fingerprints.accessibility &&
        !!previous.accessibilityConfirmedBy &&
        !!previous.accessibilityConfirmedAt;
      return {
        target: usage.target,
        mediaId: usage.mediaId,
        rightsFingerprint: requestedItem?.rightsConfirmed ? fingerprints.rights : null,
        rightsConfirmedBy: requestedItem?.rightsConfirmed
          ? keepRights
            ? previous.rightsConfirmedBy
            : actor
          : null,
        rightsConfirmedAt: requestedItem?.rightsConfirmed
          ? keepRights
            ? previous.rightsConfirmedAt
            : now
          : null,
        accessibilityFingerprint: requestedItem?.accessibilityConfirmed
          ? fingerprints.accessibility
          : null,
        accessibilityConfirmedBy: requestedItem?.accessibilityConfirmed
          ? keepAccessibility
            ? previous.accessibilityConfirmedBy
            : actor
          : null,
        accessibilityConfirmedAt: requestedItem?.accessibilityConfirmed
          ? keepAccessibility
            ? previous.accessibilityConfirmedAt
            : now
          : null,
      };
    }),
  );
}

/** Display projection only: no persisted status, revision or publication mutation. */
async function presentDraft(
  draft: ArticleDraftRow,
  services: EditorialServices,
): Promise<DraftView> {
  const listedCaseOptions = await services.cases.articleRelations.listOptions();
  const listedCaseIds = new Set(listedCaseOptions.map((item) => item.id));
  const missingSelectedIds = draft.metadata.caseIds.filter((id) => !listedCaseIds.has(id));
  const selectedFallback = missingSelectedIds.length
    ? await services.cases.articleRelations.getOptions(missingSelectedIds)
    : [];
  const caseOptions = [...listedCaseOptions, ...selectedFallback];
  const listedEventOptions = await services.events.options.list();
  const listedEventIds = new Set(listedEventOptions.map((item) => item.id));
  const missingSelectedEventIds = draft.metadata.eventIds.filter((id) => !listedEventIds.has(id));
  const eventOptions = missingSelectedEventIds.length
    ? [...listedEventOptions, ...(await services.events.options.get(missingSelectedEventIds))]
    : listedEventOptions;
  const pointer = await services.publication.getPublished(draft.contentId);
  let situation: EditorialSituation;
  let lastActivity = draft.updatedAt;
  if (pointer) {
    const revision = await services.revisions.get(pointer.revisionId);
    if (!revision || revision.article.revision.identity.contentId !== draft.contentId)
      throw new Error("Invalid published revision");
    const same = await matchesDraft(draft, revision);
    situation = same ? "published" : "changes";
    if (Date.parse(pointer.publishedAt) > Date.parse(lastActivity))
      lastActivity = pointer.publishedAt;
  } else {
    const events = await services.publication.listEvents(draft.contentId);
    situation = events.some((event) => event.operation === "publish") ? "withdrawn" : "draft";
    for (const event of events)
      if (Date.parse(event.occurredAt) > Date.parse(lastActivity)) lastActivity = event.occurredAt;
  }
  const events = await services.publication.listEvents(draft.contentId);
  return {
    publicPath:
      (await services.urls.get(draft.contentId)) ??
      proposedArticlePath(draft.kind, draft.metadata.title),
    history: publicationHistory(events, pointer),
    id: draft.contentId,
    kind: draft.kind,
    title: draft.metadata.title,
    summary: draft.metadata.summary ?? "",
    situation,
    lastActivity,
    version: draft.version,
    savedAt: draft.updatedAt,
    document: draft.document,
    byline: draft.metadata.byline ?? null,
    cover: draft.metadata.cover ?? null,
    editorialDate: draft.metadata.editorialDate ?? null,
    caseIds: draft.metadata.caseIds,
    caseOptions,
    eventIds: draft.metadata.eventIds,
    eventOptions,
    mediaReview: await presentMediaReview(draft, services),
    servingOrigin: getRequestServingOrigin() ?? null,
  };
}

/** Same safe composition seam as auth: tests inject its signed local-JWKS context.
 * Browser inputs cannot choose a context, actor, database, clock or content identity.
 */
export function createAdminOperations(
  context: typeof requireEditorialContext = requireEditorialContext,
) {
  async function run<T>(
    operation: (ctx: Awaited<ReturnType<typeof context>>) => Promise<T>,
  ): Promise<AdminResult<T>> {
    try {
      // Authentication precedes input validation AND every infrastructure operation.
      return { ok: true, data: await operation(await context()) };
    } catch (error) {
      if (error instanceof PreviewExpiredError)
        return {
          ok: false,
          error: {
            code: "preview-expired",
            message:
              "Este rascunho foi salvo novamente. Abra uma nova prévia pelo editor para ver a versão salva mais recente.",
          },
        };
      if (error instanceof MediaReferenceError)
        return {
          ok: false,
          error: {
            code: "invalid",
            message:
              "Não foi possível validar as imagens deste conteúdo. Use apenas arquivos enviados pelo CMS e tente novamente.",
          },
        };
      if (error instanceof EditorialAuthenticationError)
        return {
          ok: false,
          error: {
            code: "authentication",
            message:
              "Sua sessão não está disponível. Acesse novamente pelo endereço protegido da MM Editorial.",
          },
        };
      if (error instanceof EditorialAuthorizationError)
        return {
          ok: false,
          error: {
            code: "authorization",
            message:
              "Esta conta não tem acesso aos conteúdos da MM Editorial. Entre em contato com o responsável pelo acesso.",
          },
        };
      if (error instanceof z.ZodError)
        return {
          ok: false,
          error: {
            code: "invalid",
            message: "Confira o título, a assinatura e o conteúdo informado e tente novamente.",
          },
        };
      if (error instanceof DraftNotFoundError)
        return {
          ok: false,
          error: {
            code: "not-found",
            message: "Este conteúdo não foi encontrado. Volte à lista e tente abri-lo novamente.",
          },
        };
      // Never serialize config, SQL, JWT or infrastructure diagnostics into the browser.
      return {
        ok: false,
        error: {
          code: "unavailable",
          message:
            error instanceof EditorialAuthConfigurationError
              ? "O acesso editorial ainda não está disponível. Entre em contato com o responsável pelo site."
              : "Não foi possível carregar os conteúdos. Tente novamente em instantes.",
        },
      };
    }
  }
  async function lifecycle(input: unknown, operation: "publish" | "withdraw") {
    const result = await run(async ({ services, actor }) => {
      const { id, expectedVersion } = lifecycleInput.parse(input);
      return services.lifecycle[operation](id, expectedVersion, actor.id, new Date().toISOString());
    });
    if (!result.ok && result.error.code === "unavailable")
      return {
        ...result,
        error: {
          ...result.error,
          message:
            "Não foi possível confirmar a operação. Recarregue para conferir a situação antes de tentar novamente; seu texto continua nesta tela.",
        },
      };
    return result;
  }
  return {
    publish: (input: unknown) => lifecycle(input, "publish"),
    withdraw: (input: unknown) => lifecycle(input, "withdraw"),
    session: () => run(async ({ actor }) => ({ email: actor.email })),
    list: (input: unknown) =>
      run(async ({ services }) => {
        const filters = listInput.parse(input);
        const page = await services.adminList();
        const items = page.items.filter((item) => {
          const query = filters.q.toLocaleLowerCase("pt-BR");
          return (
            (filters.kind === "all" || item.kind === filters.kind) &&
            (filters.situation === "all" || item.situation === filters.situation) &&
            (!query || `${item.title}\n${item.summary}`.toLocaleLowerCase("pt-BR").includes(query))
          );
        });
        items.sort(
          (a, b) =>
            (filters.sort === "title"
              ? a.title.localeCompare(b.title, "pt-BR")
              : Date.parse(b.lastActivity) - Date.parse(a.lastActivity)) ||
            a.id.localeCompare(b.id),
        );
        return { ...page, items };
      }),
    open: (input: unknown) =>
      run(async ({ services }) => {
        const { id } = openInput.parse(input);
        const draft = await services.drafts.get(id);
        if (!draft || draft.trashedAt !== null) throw new DraftNotFoundError();
        return presentDraft(draft, services);
      }),
    // Read-only, explicitly versioned saved draft. A stale URL fails instead of
    // silently showing newer content. No revision, URL or publication writes.
    preview: (input: unknown) =>
      run(async ({ services }) => {
        const { id, version } = previewInput.parse(input);
        const draft = await services.drafts.get(id);
        if (!draft || draft.trashedAt !== null) throw new DraftNotFoundError();
        if (draft.version !== version) throw new PreviewExpiredError();
        return presentDraft(draft, services);
      }),
    create: (input: unknown) =>
      run(async ({ services }) => {
        const values = createInput.parse(input);
        const draft = await services.drafts.create({
          contentId: crypto.randomUUID(),
          kind: values.kind,
          metadata: {
            title: values.title,
            organizationRefs: [],
            caseIds: [],
            eventIds: [],
            taxonomyRefs: [],
          },
          document: { version: 2, blocks: [] },
          now: new Date().toISOString(),
        });
        return presentDraft(draft, services);
      }),
    save: (input: unknown): Promise<AdminResult<SaveOutcome>> =>
      run(async ({ services, actor }) => {
        const values = saveInput.parse(input);
        const current = await services.drafts.get(values.id);
        if (!current || current.trashedAt !== null) throw new DraftNotFoundError();
        if (current.version !== values.expectedVersion) return { saved: false, conflict: true };
        // A single full-draft optimistic write; metadata outside this editor is
        // always preserved from the current server row. No kind/actor input.
        const { summary: _summary, ...preserved } = current.metadata;
        const nextCaseIds = values.caseIds ?? current.metadata.caseIds;
        const nextEventIds = values.eventIds ?? current.metadata.eventIds;
        const metadata = {
          ...preserved,
          title: values.title,
          caseIds: nextCaseIds,
          eventIds: nextEventIds,
          ...(values.summary ? { summary: values.summary } : {}),
        };
        const newlySelected = nextCaseIds.filter((id) => !current.metadata.caseIds.includes(id));
        let requiredPublishedCases: { contentId: string; revisionId: string }[] = [];
        if (newlySelected.length) {
          const choices = await services.cases.articleRelations.getOptions(newlySelected);
          const available = new Set(
            choices.filter((item) => item.available).map((item) => item.id),
          );
          if (newlySelected.some((id) => !available.has(id)))
            throw new z.ZodError([
              {
                code: "custom",
                path: ["caseIds"],
                message: "Selecione apenas Cases publicados e disponíveis.",
              },
            ]);
          const snapshot = await services.cases.articleRelations.snapshot(newlySelected);
          if (!snapshot) throw new z.ZodError([]);
          requiredPublishedCases = snapshot.cases.map((item) => ({
            contentId: item.revision.identity.contentId,
            revisionId: item.revision.identity.revisionId,
          }));
        }
        const newlySelectedEventIds = nextEventIds.filter(
          (id) => !current.metadata.eventIds.includes(id),
        );
        if (newlySelectedEventIds.length) {
          const eventChoices = await services.events.options.get(newlySelectedEventIds);
          const availableEvents = new Set(
            eventChoices.filter((item) => item.available).map((item) => item.id),
          );
          if (newlySelectedEventIds.some((id) => !availableEvents.has(id)))
            throw new z.ZodError([
              {
                code: "custom",
                path: ["eventIds"],
                message: "Selecione apenas eventos disponíveis.",
              },
            ]);
        }
        if (values.byline === null) delete metadata.byline;
        else if (values.byline !== undefined) metadata.byline = values.byline;
        if (values.cover === null) delete metadata.cover;
        else if (values.cover !== undefined) metadata.cover = values.cover;
        if (values.editorialDate === null) delete metadata.editorialDate;
        else if (values.editorialDate !== undefined) metadata.editorialDate = values.editorialDate;
        const nextDocument = values.document ?? current.document;
        await preserveMediaReferences(
          current.document,
          nextDocument,
          current.metadata.cover,
          metadata.cover,
          services,
        );
        const now = new Date().toISOString();
        const saveValues = {
          contentId: current.contentId,
          expectedVersion: values.expectedVersion,
          metadata,
          document: nextDocument,
          now,
          requiredPublishedCases,
        };
        const result = values.mediaReview
          ? await services.drafts.saveWithMediaReview({
              ...saveValues,
              confirmations: await confirmationWrites(
                { ...current, metadata, document: nextDocument },
                values.mediaReview,
                await services.mediaReviews.list(current.contentId),
                actor.id,
                now,
              ),
            })
          : await services.drafts.save(saveValues);
        if (!result.ok) {
          if (result.reason === "not-found") throw new DraftNotFoundError();
          return { saved: false, conflict: true };
        }
        return { saved: true, draft: await presentDraft(result.draft, services) };
      }),
  };
}
export const adminOperations = createAdminOperations();
