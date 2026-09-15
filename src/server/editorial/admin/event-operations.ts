import { z } from "zod";
import type { AdminResult, EditorialSituation } from "../../../admin/contracts.ts";
import type {
  EventDraftView,
  EventHistoryItem,
  EventSaveOutcome,
} from "../../../admin/event-contracts.ts";
import type { EventCoverImage } from "../../../content/domain/archive.ts";
import type { EditorialDocument } from "../../../content/domain/document.ts";
import { eventNativeMediaUsages } from "../../../content/event-media.ts";
import { canonicalContentJson, contentFingerprint } from "../../../content/fingerprint.ts";
import {
  eventOccurrenceSchema,
  organizationReferenceSchema,
} from "../../../content/validation/archive.ts";
import { editorialDocumentSchema } from "../../../content/validation/document.ts";
import { opaqueIdSchema } from "../../../content/validation/revision.ts";
import { EditorialAuthenticationError } from "../auth/access-jwt.ts";
import { EditorialAuthConfigurationError } from "../auth/config.ts";
import { EditorialAuthorizationError, requireEditorialContext } from "../auth/index.ts";
import { mediaAssetMatchesUsage, mediaReviewFingerprints } from "../media-review.ts";
import {
  eventReviewWrites,
  proposedEventSlug,
  type EventPublicationEvent,
  type EventPublicationHead,
  type EventReviewConfirmation,
} from "../persistence/events.ts";
import { getRequestServingOrigin } from "../runtime/request-context.ts";
import type { EditorialServices } from "../runtime/services.ts";
import {
  eventCoverSchema,
  eventDraftMetadataSchema,
  type EventDraftRow,
} from "../validation/event.ts";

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
const createInput = z.object({ title, occurrence: eventOccurrenceSchema }).strict();
const saveInput = z
  .object({
    id: opaqueIdSchema,
    expectedVersion: z.number().int().positive().safe(),
    title,
    summary: z.string().trim().max(5000),
    slug: z.string().trim().max(120),
    occurrence: eventOccurrenceSchema,
    location: z.string().trim().max(500),
    organizationRefs: z.array(organizationReferenceSchema).max(20),
    cover: eventCoverSchema.nullable(),
    document: editorialDocumentSchema,
    mediaReview: z.array(reviewInput),
  })
  .strict();

class EventNotFoundError extends Error {}
class EventPreviewExpiredError extends Error {}
class EventMediaError extends Error {}

function history(
  events: EventPublicationEvent[],
  head: EventPublicationHead | null,
): EventHistoryItem[] {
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

async function presentReview(draft: EventDraftRow, confirmations: EventReviewConfirmation[]) {
  const byTarget = new Map(confirmations.map((item) => [item.target, item]));
  return Promise.all(
    eventNativeMediaUsages({ cover: draft.metadata.cover, document: draft.document }).map(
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

async function present(draft: EventDraftRow, services: EditorialServices): Promise<EventDraftView> {
  const [head, events, path, confirmations, listedOptions] = await Promise.all([
    services.events.publication.get(draft.contentId),
    services.events.publication.events(draft.contentId),
    services.events.urls.get(draft.contentId),
    services.events.reviews.list(draft.contentId),
    services.events.organizations.list(),
  ]);
  const selectedIds = [
    ...new Set(draft.metadata.organizationRefs.map((item) => item.organizationId)),
  ];
  const listedIds = new Set(listedOptions.map((item) => item.id));
  const missingSelected = await Promise.all(
    selectedIds
      .filter((id) => !listedIds.has(id))
      .map((id) => services.events.organizations.get(id)),
  );
  const organizationOptions = [
    ...listedOptions,
    ...missingSelected.filter((item): item is NonNullable<typeof item> => !!item),
  ];
  let situation: EditorialSituation;
  if (head) {
    const revision = await services.events.revisions.get(head.revisionId);
    if (!revision || revision.event.revision.identity.contentId !== draft.contentId)
      throw new Error("Invalid Event publication state");
    situation =
      revision.contentFingerprint ===
      (await contentFingerprint({ metadata: draft.metadata, document: draft.document }))
        ? "published"
        : "changes";
  } else situation = events.some((event) => event.operation === "publish") ? "withdrawn" : "draft";
  const lastEvent = events.at(-1)?.occurredAt;
  return {
    id: draft.contentId,
    title: draft.metadata.title,
    summary: draft.metadata.summary ?? "",
    situation,
    lastActivity: lastEvent && lastEvent > draft.updatedAt ? lastEvent : draft.updatedAt,
    version: draft.version,
    savedAt: draft.updatedAt,
    slug: draft.metadata.slug,
    slugLocked: !!path,
    occurrence: draft.metadata.occurrence,
    location: draft.metadata.location ?? null,
    organizationRefs: draft.metadata.organizationRefs,
    organizationOptions,
    cover: draft.metadata.cover ?? null,
    document: draft.document,
    mediaReview: await presentReview(draft, confirmations),
    publicPath: path ?? `/eventos/${draft.metadata.slug}`,
    servingOrigin: getRequestServingOrigin() ?? null,
    history: history(events, head),
  };
}

async function preserveMediaReferences(
  currentDocument: EditorialDocument,
  nextDocument: EditorialDocument,
  currentCover: EventCoverImage | undefined,
  nextCover: EventCoverImage | undefined,
  services: EditorialServices,
) {
  if (currentDocument.version !== nextDocument.version) throw new EventMediaError();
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
    if (!("mediaId" in block.media)) throw new EventMediaError();
    const asset = await services.mediaAssets.get(block.media.mediaId);
    if (
      !mediaAssetMatchesUsage(asset ?? undefined, {
        target: "event.new-body-media",
        mediaId: block.media.mediaId,
        alt: block.media.alt,
        sourceDimensions: block.media.sourceDimensions,
      })
    )
      throw new EventMediaError();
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
        target: "event.cover",
        mediaId: nextCover.mediaId,
        alt: nextCover.alt,
        sourceDimensions: nextCover.sourceDimensions,
      })
    )
      throw new EventMediaError();
  }
}

export function createEventAdminOperations(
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
      if (error instanceof EventNotFoundError)
        return { ok: false, error: { code: "not-found", message: "Evento não encontrado." } };
      if (error instanceof EventPreviewExpiredError)
        return {
          ok: false,
          error: {
            code: "preview-expired",
            message: "Este evento foi salvo novamente. Abra uma nova prévia.",
          },
        };
      if (error instanceof EventMediaError)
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
          error: { code: "invalid", message: "Revise os campos do evento e tente novamente." },
        };
      return {
        ok: false,
        error: {
          code: "unavailable",
          message:
            error instanceof EditorialAuthConfigurationError
              ? "O acesso editorial ainda não está disponível."
              : "Não foi possível carregar os eventos. Tente novamente.",
        },
      };
    }
  }
  const lifecycle = (input: unknown, operation: "publish" | "withdraw") =>
    run(async ({ services, actor }) => {
      const values = lifecycleInput.parse(input);
      return services.events.publication[operation](
        values.id,
        values.expectedVersion,
        actor.id,
        new Date().toISOString(),
      );
    });
  return {
    list: () => run(async ({ services }) => services.events.adminList()),
    create: (input: unknown) =>
      run(async ({ services }) => {
        const values = createInput.parse(input);
        const slug = proposedEventSlug(values.title);
        if (!slug) throw new z.ZodError([]);
        const draft = await services.events.drafts.create({
          contentId: crypto.randomUUID(),
          metadata: {
            title: values.title,
            slug,
            occurrence: values.occurrence,
            organizationRefs: [],
          },
          document: { version: 2, blocks: [] },
          now: new Date().toISOString(),
        });
        return present(draft, services);
      }),
    open: (input: unknown) =>
      run(async ({ services }) => {
        const { id } = idInput.parse(input);
        const draft = await services.events.drafts.get(id);
        if (!draft || draft.trashedAt !== null) throw new EventNotFoundError();
        return present(draft, services);
      }),
    preview: (input: unknown) =>
      run(async ({ services }) => {
        const { id, version } = previewInput.parse(input);
        const draft = await services.events.drafts.get(id);
        if (!draft || draft.trashedAt !== null) throw new EventNotFoundError();
        if (draft.version !== version) throw new EventPreviewExpiredError();
        return present(draft, services);
      }),
    publish: (input: unknown) => lifecycle(input, "publish"),
    withdraw: (input: unknown) => lifecycle(input, "withdraw"),
    save: (input: unknown): Promise<AdminResult<EventSaveOutcome>> =>
      run(async ({ services, actor }) => {
        const values = saveInput.parse(input);
        const current = await services.events.drafts.get(values.id);
        if (!current || current.trashedAt !== null) throw new EventNotFoundError();
        if (current.version !== values.expectedVersion) return { saved: false, conflict: true };
        const reserved = await services.events.urls.get(values.id);
        const metadata = eventDraftMetadataSchema.parse({
          title: values.title,
          ...(values.summary ? { summary: values.summary } : {}),
          slug: reserved ? current.metadata.slug : values.slug,
          occurrence: values.occurrence,
          ...(values.location ? { location: values.location } : {}),
          organizationRefs: values.organizationRefs,
          ...(values.cover ? { cover: values.cover } : {}),
        });
        const currentKeys = new Set(
          current.metadata.organizationRefs.map((item) => `${item.organizationId}:${item.role}`),
        );
        for (const reference of metadata.organizationRefs) {
          const key = `${reference.organizationId}:${reference.role}`;
          if (currentKeys.has(key)) continue;
          const option = await services.events.organizations.getActive(reference.organizationId);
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
        const previous = await services.events.reviews.list(values.id);
        const result = await services.events.drafts.save({
          contentId: values.id,
          expectedVersion: values.expectedVersion,
          metadata,
          document: values.document,
          confirmations: await eventReviewWrites(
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
          if (result.reason === "not-found") throw new EventNotFoundError();
          return { saved: false, conflict: true };
        }
        return { saved: true, draft: await present(result.draft, services) };
      }),
  };
}

export const eventAdminOperations = createEventAdminOperations();
