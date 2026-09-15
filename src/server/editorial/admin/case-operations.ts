import { z } from "zod";
import type { AdminResult, EditorialSituation } from "../../../admin/contracts.ts";
import type {
  CaseDraftView,
  CaseHistoryItem,
  CaseSaveOutcome,
  HomeCaseCurationSaveOutcome,
  HomeCaseCurationView,
} from "../../../admin/case-contracts.ts";
import type { CaseCoverImage } from "../../../content/domain/archive.ts";
import type { EditorialDocument } from "../../../content/domain/document.ts";
import { caseNativeMediaUsages } from "../../../content/case-media.ts";
import { canonicalContentJson, contentFingerprint } from "../../../content/fingerprint.ts";
import { editorialDocumentSchema } from "../../../content/validation/document.ts";
import { opaqueIdSchema } from "../../../content/validation/revision.ts";
import { HOME_CASES_LIMIT } from "../../../public-home/contracts.ts";
import { EditorialAuthenticationError } from "../auth/access-jwt.ts";
import { EditorialAuthConfigurationError } from "../auth/config.ts";
import { EditorialAuthorizationError, requireEditorialContext } from "../auth/index.ts";
import { mediaAssetMatchesUsage, mediaReviewFingerprints } from "../media-review.ts";
import {
  caseReviewWrites,
  proposedCaseSlug,
  type CasePublicationEvent,
  type CasePublicationHead,
  type CaseReviewConfirmation,
} from "../persistence/cases.ts";
import { getRequestServingOrigin } from "../runtime/request-context.ts";
import type { EditorialServices } from "../runtime/services.ts";
import { caseCoverSchema, caseDraftMetadataSchema, type CaseDraftRow } from "../validation/case.ts";

const idInput = z.object({ id: opaqueIdSchema }).strict();
const lifecycleInput = idInput
  .extend({ expectedVersion: z.number().int().positive().safe() })
  .strict();
const previewInput = idInput.extend({ version: z.number().int().positive().safe() }).strict();
const title = z.string().trim().min(1).max(500);
const reviewInput = z
  .object({
    target: z.string().min(1),
    mediaId: z.string().min(1),
    rightsConfirmed: z.boolean(),
    accessibilityConfirmed: z.boolean(),
  })
  .strict();
const saveInput = z
  .object({
    id: opaqueIdSchema,
    expectedVersion: z.number().int().positive().safe(),
    title,
    summary: z.string().trim().max(5000),
    slug: z.string().trim().max(120),
    year: z.string().trim().max(4),
    primaryOrganizationId: opaqueIdSchema.nullable(),
    cover: caseCoverSchema.nullable(),
    document: editorialDocumentSchema,
    mediaReview: z.array(reviewInput),
    eventIds: z
      .array(opaqueIdSchema)
      .max(20)
      .refine((items) => new Set(items).size === items.length, "Eventos relacionados repetidos.")
      .optional(),
  })
  .strict();
const saveHomeCurationInput = z
  .object({
    items: z.array(opaqueIdSchema).max(HOME_CASES_LIMIT),
    expectedVersion: z.number().int().nonnegative().safe(),
  })
  .strict();

class CaseNotFoundError extends Error {}
class CasePreviewExpiredError extends Error {}
class CaseMediaError extends Error {}

function history(
  events: CasePublicationEvent[],
  head: CasePublicationHead | null,
): CaseHistoryItem[] {
  const versions = new Map<string, number>();
  let withdrawn = false;
  let published = false;
  return [...events]
    .sort((a, b) => a.sequence - b.sequence)
    .map((event) => {
      if (event.operation === "publish" && !versions.has(event.revisionId))
        versions.set(event.revisionId, versions.size + 1);
      const action =
        event.operation === "withdraw"
          ? "withdrawn"
          : withdrawn
            ? "republished"
            : published
              ? "updated"
              : "published";
      withdrawn = event.operation === "withdraw";
      if (!withdrawn) published = true;
      return {
        action,
        at: event.occurredAt,
        version: versions.get(event.revisionId) ?? null,
        current:
          event.operation === "publish" &&
          head?.revisionId === event.revisionId &&
          !events.some(
            (later) =>
              later.sequence > event.sequence &&
              later.operation === "publish" &&
              later.revisionId === event.revisionId,
          ),
      };
    });
}

async function presentReview(draft: CaseDraftRow, confirmations: CaseReviewConfirmation[]) {
  const byTarget = new Map(confirmations.map((item) => [item.target, item]));
  return Promise.all(
    caseNativeMediaUsages({ cover: draft.metadata.cover, document: draft.document }).map(
      async (usage) => {
        const fingerprints = await mediaReviewFingerprints(usage);
        const item = byTarget.get(usage.target);
        return {
          target: usage.target,
          mediaId: usage.mediaId,
          alt: usage.alt,
          rightsConfirmed:
            item?.mediaId === usage.mediaId && item.rightsFingerprint === fingerprints.rights,
          accessibilityConfirmed:
            item?.mediaId === usage.mediaId &&
            item.accessibilityFingerprint === fingerprints.accessibility,
        };
      },
    ),
  );
}

async function present(draft: CaseDraftRow, services: EditorialServices): Promise<CaseDraftView> {
  const [head, events, path, confirmations, listedOptions, listedEventOptions] = await Promise.all([
    services.cases.publication.get(draft.contentId),
    services.cases.publication.events(draft.contentId),
    services.cases.urls.get(draft.contentId),
    services.cases.reviews.list(draft.contentId),
    services.cases.organizations.list(),
    services.events.options.list(),
  ]);
  const listedEventIds = new Set(listedEventOptions.map((item) => item.id));
  const missingEventIds = draft.metadata.eventIds.filter((id) => !listedEventIds.has(id));
  const eventOptions = missingEventIds.length
    ? [...listedEventOptions, ...(await services.events.options.get(missingEventIds))]
    : listedEventOptions;
  const primaryId = draft.metadata.organizationRefs.find(
    (item) => item.role === "operation-client",
  )?.organizationId;
  const selectedOption = primaryId
    ? (listedOptions.find((item) => item.id === primaryId) ??
      (await services.cases.organizations.get(primaryId)))
    : null;
  const organizationOptions =
    selectedOption && !listedOptions.some((item) => item.id === selectedOption.id)
      ? [selectedOption, ...listedOptions]
      : listedOptions;
  let situation: EditorialSituation;
  if (head) {
    const revision = await services.cases.revisions.get(head.revisionId);
    if (!revision || revision.case.revision.identity.contentId !== draft.contentId)
      throw new Error("Invalid Case publication state");
    situation =
      revision.contentFingerprint ===
      (await contentFingerprint({ metadata: draft.metadata, document: draft.document }))
        ? "published"
        : "changes";
  } else situation = events.some((event) => event.operation === "publish") ? "withdrawn" : "draft";
  const primaryOrganizationName =
    organizationOptions.find((item) => item.id === primaryId)?.name ?? null;
  const lastEvent = events.at(-1)?.occurredAt;
  return {
    id: draft.contentId,
    title: draft.metadata.title,
    summary: draft.metadata.summary ?? "",
    primaryOrganizationName,
    situation,
    lastActivity: lastEvent && lastEvent > draft.updatedAt ? lastEvent : draft.updatedAt,
    version: draft.version,
    savedAt: draft.updatedAt,
    slug: draft.metadata.slug,
    slugLocked: !!path,
    year: draft.metadata.year ?? "",
    organizationRefs: draft.metadata.organizationRefs,
    organizationOptions,
    eventIds: draft.metadata.eventIds,
    eventOptions,
    cover: draft.metadata.cover ?? null,
    document: draft.document,
    mediaReview: await presentReview(draft, confirmations),
    publicPath: path ?? `/cases/${draft.metadata.slug}`,
    servingOrigin: getRequestServingOrigin() ?? null,
    history: history(events, head),
  };
}

async function preserveMediaReferences(
  currentDocument: EditorialDocument,
  nextDocument: EditorialDocument,
  currentCover: CaseCoverImage | undefined,
  nextCover: CaseCoverImage | undefined,
  services: EditorialServices,
) {
  if (currentDocument.version !== nextDocument.version) throw new CaseMediaError();
  const identities = (document: EditorialDocument) =>
    new Set(
      document.blocks.flatMap((block) => {
        if (block.type !== "image") return [];
        const { alt: _alt, caption: _caption, ...identity } = block.media;
        return [canonicalContentJson(identity)];
      }),
    );
  const current = identities(currentDocument);
  for (const block of nextDocument.blocks) {
    if (block.type !== "image") continue;
    const { alt: _alt, caption: _caption, ...identity } = block.media;
    if (current.has(canonicalContentJson(identity))) continue;
    if (!("mediaId" in block.media)) throw new CaseMediaError();
    const asset = await services.mediaAssets.get(block.media.mediaId);
    if (
      !mediaAssetMatchesUsage(asset ?? undefined, {
        target: "case.new-body-media",
        mediaId: block.media.mediaId,
        alt: block.media.alt,
        sourceDimensions: block.media.sourceDimensions,
      })
    )
      throw new CaseMediaError();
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
        target: "case.cover",
        mediaId: nextCover.mediaId,
        alt: nextCover.alt,
        sourceDimensions: nextCover.sourceDimensions,
      })
    )
      throw new CaseMediaError();
  }
}

async function presentHomeCuration(services: EditorialServices): Promise<HomeCaseCurationView> {
  const [curation, listedOptions] = await Promise.all([
    services.cases.homeCuration.get(),
    services.cases.articleRelations.listOptions(),
  ]);
  const selectedOptions = curation.items.length
    ? await services.cases.articleRelations.getOptions(curation.items)
    : [];
  const byId = new Map(selectedOptions.map((option) => [option.id, option]));
  return {
    version: curation.version,
    max: HOME_CASES_LIMIT,
    selected: curation.items.map((id) => {
      const option = byId.get(id);
      return {
        id,
        title: option?.title ?? id,
        year: option?.year ?? null,
        available: !!option?.available,
      };
    }),
    eligible: listedOptions
      .filter((option) => !curation.items.includes(option.id))
      .map((option) => ({ id: option.id, title: option.title, year: option.year })),
  };
}

export function createCaseAdminOperations(
  context: typeof requireEditorialContext = requireEditorialContext,
) {
  async function run<T>(
    operation: (ctx: Awaited<ReturnType<typeof context>>) => Promise<T>,
  ): Promise<AdminResult<T>> {
    try {
      return { ok: true, data: await operation(await context()) };
    } catch (error) {
      if (error instanceof EditorialAuthenticationError)
        return {
          ok: false,
          error: { code: "authentication", message: "Sua sessão não está disponível." },
        };
      if (error instanceof EditorialAuthorizationError)
        return {
          ok: false,
          error: { code: "authorization", message: "Esta conta não tem acesso ao CMS." },
        };
      if (error instanceof CaseNotFoundError)
        return { ok: false, error: { code: "not-found", message: "Case não encontrado." } };
      if (error instanceof CasePreviewExpiredError)
        return {
          ok: false,
          error: {
            code: "preview-expired",
            message: "Este case foi salvo novamente. Abra uma nova prévia.",
          },
        };
      if (error instanceof CaseMediaError)
        return {
          ok: false,
          error: {
            code: "invalid",
            message: "Use somente imagens enviadas pelo CMS, com dimensões válidas.",
          },
        };
      if (error instanceof z.ZodError)
        return {
          ok: false,
          error: { code: "invalid", message: "Revise os campos do case e tente novamente." },
        };
      return {
        ok: false,
        error: {
          code: "unavailable",
          message:
            error instanceof EditorialAuthConfigurationError
              ? "O acesso editorial ainda não está disponível."
              : "Não foi possível carregar os cases. Tente novamente.",
        },
      };
    }
  }
  const lifecycle = (input: unknown, operation: "publish" | "withdraw") =>
    run(async ({ services, actor }) => {
      const values = lifecycleInput.parse(input);
      return services.cases.publication[operation](
        values.id,
        values.expectedVersion,
        actor.id,
        new Date().toISOString(),
      );
    });
  return {
    list: () => run(async ({ services }) => services.cases.adminList()),
    create: (input: unknown) =>
      run(async ({ services }) => {
        const values = z.object({ title }).strict().parse(input);
        const slug = proposedCaseSlug(values.title);
        if (!slug) throw new z.ZodError([]);
        const draft = await services.cases.drafts.create({
          contentId: crypto.randomUUID(),
          metadata: { title: values.title, slug, organizationRefs: [], eventIds: [] },
          document: { version: 2, blocks: [] },
          now: new Date().toISOString(),
        });
        return present(draft, services);
      }),
    open: (input: unknown) =>
      run(async ({ services }) => {
        const { id } = idInput.parse(input);
        const draft = await services.cases.drafts.get(id);
        if (!draft || draft.trashedAt !== null) throw new CaseNotFoundError();
        return present(draft, services);
      }),
    preview: (input: unknown) =>
      run(async ({ services }) => {
        const { id, version } = previewInput.parse(input);
        const draft = await services.cases.drafts.get(id);
        if (!draft || draft.trashedAt !== null) throw new CaseNotFoundError();
        if (draft.version !== version) throw new CasePreviewExpiredError();
        return present(draft, services);
      }),
    publish: (input: unknown) => lifecycle(input, "publish"),
    withdraw: (input: unknown) => lifecycle(input, "withdraw"),
    save: (input: unknown): Promise<AdminResult<CaseSaveOutcome>> =>
      run(async ({ services, actor }) => {
        const values = saveInput.parse(input);
        const current = await services.cases.drafts.get(values.id);
        if (!current || current.trashedAt !== null) throw new CaseNotFoundError();
        if (current.version !== values.expectedVersion) return { saved: false, conflict: true };
        const reserved = await services.cases.urls.get(values.id);
        const nextEventIds = values.eventIds ?? current.metadata.eventIds;
        const metadata = caseDraftMetadataSchema.parse({
          title: values.title,
          ...(values.summary ? { summary: values.summary } : {}),
          slug: reserved ? current.metadata.slug : values.slug,
          ...(values.year ? { year: values.year } : {}),
          organizationRefs: values.primaryOrganizationId
            ? [{ organizationId: values.primaryOrganizationId, role: "operation-client" }]
            : [],
          ...(values.cover ? { cover: values.cover } : {}),
          eventIds: nextEventIds,
        });
        const newlySelectedEventIds = nextEventIds.filter(
          (id) => !current.metadata.eventIds.includes(id),
        );
        if (newlySelectedEventIds.length) {
          const choices = await services.events.options.get(newlySelectedEventIds);
          const available = new Set(
            choices.filter((item) => item.available).map((item) => item.id),
          );
          if (newlySelectedEventIds.some((id) => !available.has(id)))
            throw new z.ZodError([
              {
                code: "custom",
                path: ["eventIds"],
                message: "Selecione apenas eventos disponíveis.",
              },
            ]);
        }
        if (metadata.organizationRefs.length) {
          const nextOrganizationId = metadata.organizationRefs[0]!.organizationId;
          const currentOrganizationId = current.metadata.organizationRefs.find(
            (item) => item.role === "operation-client",
          )?.organizationId;
          const option =
            nextOrganizationId === currentOrganizationId
              ? await services.cases.organizations.get(nextOrganizationId)
              : await services.cases.organizations.getActive(nextOrganizationId);
          if (!option) throw new z.ZodError([]);
        }
        await preserveMediaReferences(
          current.document,
          values.document,
          current.metadata.cover,
          metadata.cover,
          services,
        );
        const now = new Date().toISOString();
        const previous = await services.cases.reviews.list(values.id);
        const result = await services.cases.drafts.save({
          contentId: values.id,
          expectedVersion: values.expectedVersion,
          metadata,
          document: values.document,
          confirmations: await caseReviewWrites(
            metadata,
            values.document,
            values.mediaReview,
            previous,
            actor.id,
            now,
          ),
          now,
        });
        if (!result.ok) {
          if (result.reason === "not-found") throw new CaseNotFoundError();
          return { saved: false, conflict: true };
        }
        return { saved: true, draft: await present(result.draft, services) };
      }),
    homeCuration: () => run(async ({ services }) => presentHomeCuration(services)),
    saveHomeCuration: (input: unknown): Promise<AdminResult<HomeCaseCurationSaveOutcome>> =>
      run(async ({ services, actor }) => {
        const values = saveHomeCurationInput.parse(input);
        const result = await services.cases.homeCuration.save({
          items: values.items,
          expectedVersion: values.expectedVersion,
          actor: actor.id,
          now: new Date().toISOString(),
        });
        if (!result.ok) {
          if (result.reason === "invalid") throw new z.ZodError([]);
          if (result.reason === "ineligible")
            return { saved: false, reason: "ineligible", invalidIds: result.invalidIds };
          return { saved: false, reason: "conflict", currentVersion: result.currentVersion };
        }
        return { saved: true, curation: await presentHomeCuration(services) };
      }),
  };
}

export const caseAdminOperations = createCaseAdminOperations();
