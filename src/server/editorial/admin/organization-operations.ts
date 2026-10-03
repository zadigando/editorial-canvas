import { z } from "zod";
import type { AdminResult, EditorialSituation } from "../../../admin/contracts.ts";
import type {
  OrganizationDraftView,
  OrganizationHistoryItem,
  OrganizationSaveOutcome,
} from "../../../admin/organization-contracts.ts";
import type { EditorialDocument } from "../../../content/domain/document.ts";
import { articleNativeMediaUsages } from "../../../content/article-media.ts";
import { canonicalContentJson, contentFingerprint } from "../../../content/fingerprint.ts";
import { organizationBodySchema } from "../../../content/validation/organization-body.ts";
import { opaqueIdSchema } from "../../../content/validation/revision.ts";
import { requireEditorialContext, EditorialAuthorizationError } from "../auth/index.ts";
import { EditorialAuthenticationError } from "../auth/access-jwt.ts";
import { EditorialAuthConfigurationError } from "../auth/config.ts";
import { getRequestServingOrigin } from "../runtime/request-context.ts";
import type { EditorialServices } from "../runtime/services.ts";
import { mediaAssetMatchesUsage, mediaReviewFingerprints } from "../media-review.ts";
import {
  ORGANIZATION_LOGO_TARGET,
  organizationBodyReviewWrites,
  organizationHighlightTarget,
  organizationHighlightUsages,
  organizationHighlightsReviewWrites,
  organizationLogoUsage,
  organizationReviewWrites,
  proposedOrganizationSlug,
  type OrganizationPublicationEvent,
  type OrganizationPublicationHead,
} from "../persistence/organizations.ts";
import {
  organizationDraftMetadataSchema,
  organizationHighlightsSchema,
  organizationLogoSchema,
  type OrganizationDraftRow,
  type OrganizationDraftMetadata,
} from "../validation/organization.ts";

const idInput = z.object({ id: opaqueIdSchema }).strict();
const lifecycleInput = idInput
  .extend({ expectedVersion: z.number().int().positive().safe() })
  .strict();
const previewInput = lifecycleInput;
const name = z.string().trim().min(1, "Informe o nome.").max(500);
const createInput = z.object({ name }).strict();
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
    name,
    summary: z.string().trim().max(5000),
    sector: z.string().trim().max(500),
    slug: z.string().trim().max(120),
    relationshipStatus: z.enum(["unclassified", "current", "historical"]),
    periodStart: z.string().trim().max(10),
    periodEnd: z.string().trim().max(10),
    // Omitted entirely (undefined) => the draft's existing body is
    // preserved untouched, never reset to empty — see saveOrganizationDraft.
    // Always validated by the real Slice 1A schema here at the admin
    // boundary, never trusted from client-only restrictions in the UI.
    body: organizationBodySchema.optional(),
    // Review state for the body's native images — same shape/convention as
    // Case's `mediaReview` (case-operations.ts), keyed by the body-image
    // target (body.blocks.<index>.media) rather than by position in a
    // parallel array, since blocks can be inserted/removed anywhere.
    bodyReview: z.array(reviewInput).optional().default([]),
    logo: organizationLogoSchema.nullable(),
    logoReview: z
      .object({
        mediaId: z.string().min(1),
        rightsConfirmed: z.boolean(),
        accessibilityConfirmed: z.boolean(),
      })
      .strict()
      .nullable(),
    highlights: organizationHighlightsSchema,
    // Parallel to `highlights` by position (same convention body-image-block
    // review targets already use — see organizationHighlightTarget). An
    // entry missing for a given highlight simply means "not reviewed this
    // save", never an error — see organizationHighlightsReviewWrites.
    highlightsReview: z
      .array(
        z
          .object({
            mediaId: z.string().min(1),
            rightsConfirmed: z.boolean(),
            accessibilityConfirmed: z.boolean(),
          })
          .strict(),
      )
      .optional()
      .default([]),
  })
  .strict();

class OrganizationNotFoundError extends Error {}
class OrganizationPreviewExpiredError extends Error {}
class OrganizationMediaError extends Error {}

function history(
  events: OrganizationPublicationEvent[],
  head: OrganizationPublicationHead | null,
): OrganizationHistoryItem[] {
  const versions = new Map<string, number>();
  let withdrawn = false;
  let published = false;
  return [...events]
    .sort((a, b) => a.sequence - b.sequence)
    .map((event) => {
      if (event.operation === "publish" && event.revisionId && !versions.has(event.revisionId))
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
        version: event.revisionId ? (versions.get(event.revisionId) ?? null) : null,
        current:
          event.operation === "publish" &&
          !!head &&
          head.revisionId === event.revisionId &&
          !events.some(
            (later) =>
              later.sequence > event.sequence &&
              later.operation === "publish" &&
              later.revisionId === event.revisionId,
          ),
      };
    });
}

async function presentBodyReview(
  document: EditorialDocument,
  confirmations: Awaited<ReturnType<EditorialServices["organizations"]["reviews"]["list"]>>,
): Promise<OrganizationDraftView["bodyReview"]> {
  const byTarget = new Map(confirmations.map((item) => [item.target, item]));
  return Promise.all(
    articleNativeMediaUsages({ document }).map(async (usage) => {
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
    }),
  );
}

async function present(draft: OrganizationDraftRow, services: EditorialServices) {
  const head = await services.organizations.publication.get(draft.contentId);
  const events = await services.organizations.publication.events(draft.contentId);
  let situation: EditorialSituation;
  if (head) {
    const revision = await services.organizations.revisions.get(head.revisionId);
    if (!revision || revision.organization.revision.identity.contentId !== draft.contentId)
      throw new Error("Invalid Organization publication state");
    situation =
      revision.contentFingerprint === (await contentFingerprint(draft.metadata)) &&
      revision.bodyFingerprint === (await contentFingerprint(draft.body))
        ? "published"
        : "changes";
  } else {
    situation = events.some((event) => event.operation === "publish") ? "withdrawn" : "draft";
  }
  const path =
    (await services.organizations.urls.get(draft.contentId)) ?? `/clientes/${draft.metadata.slug}`;
  const confirmations = await services.organizations.reviews.list(draft.contentId);
  const usage = organizationLogoUsage(draft.metadata);
  let logoReview: OrganizationDraftView["logoReview"] = null;
  if (usage) {
    const fingerprints = await mediaReviewFingerprints(usage);
    const current = confirmations.find((item) => item.target === ORGANIZATION_LOGO_TARGET);
    logoReview = {
      mediaId: usage.mediaId,
      rightsConfirmed:
        current?.mediaId === usage.mediaId &&
        current.rightsFingerprint === fingerprints.rights &&
        !!current.rightsConfirmedBy &&
        !!current.rightsConfirmedAt,
      accessibilityConfirmed:
        current?.mediaId === usage.mediaId &&
        current.accessibilityFingerprint === fingerprints.accessibility &&
        !!current.accessibilityConfirmedBy &&
        !!current.accessibilityConfirmedAt,
    };
  }
  const highlightsReview: OrganizationDraftView["highlightsReview"] = await Promise.all(
    organizationHighlightUsages(draft.metadata).map(async (usage) => {
      const fingerprints = await mediaReviewFingerprints(usage);
      const current = confirmations.find((item) => item.target === usage.target);
      return {
        mediaId: usage.mediaId,
        rightsConfirmed:
          current?.mediaId === usage.mediaId &&
          current.rightsFingerprint === fingerprints.rights &&
          !!current.rightsConfirmedBy &&
          !!current.rightsConfirmedAt,
        accessibilityConfirmed:
          current?.mediaId === usage.mediaId &&
          current.accessibilityFingerprint === fingerprints.accessibility &&
          !!current.accessibilityConfirmedBy &&
          !!current.accessibilityConfirmedAt,
      };
    }),
  );
  const bodyReview = await presentBodyReview(draft.body, confirmations);
  const lastEvent = events.at(-1)?.occurredAt;
  return {
    id: draft.contentId,
    name: draft.metadata.name,
    summary: draft.metadata.summary ?? "",
    sector: draft.metadata.sector ?? "",
    slug: draft.metadata.slug,
    slugLocked: !!(await services.organizations.urls.get(draft.contentId)),
    mmRelationship: draft.metadata.mmRelationship,
    body: draft.body,
    bodyReview,
    logo: draft.metadata.logo ?? null,
    logoReview,
    highlights: draft.metadata.highlights ?? [],
    highlightsReview,
    situation,
    lastActivity:
      lastEvent && Date.parse(lastEvent) > Date.parse(draft.updatedAt)
        ? lastEvent
        : draft.updatedAt,
    version: draft.version,
    savedAt: draft.updatedAt,
    publicPath: path,
    servingOrigin: getRequestServingOrigin() ?? null,
    history: history(events, head),
  } satisfies OrganizationDraftView;
}

function relationship(
  values: z.infer<typeof saveInput>,
): OrganizationDraftMetadata["mmRelationship"] {
  if (values.relationshipStatus === "unclassified") return { status: "unclassified" };
  const period = {
    ...(values.periodStart ? { start: values.periodStart } : {}),
    ...(values.periodEnd ? { end: values.periodEnd } : {}),
  };
  return {
    status: values.relationshipStatus,
    source: { system: "native" },
    ...(Object.keys(period).length ? { period } : {}),
  };
}

/** Save-time genuine-asset check for Organization body native images — same
 * contract as case-operations.ts's preserveMediaReferences: an image whose
 * identity (mediaId + sourceDimensions, ignoring alt/caption) already
 * existed in the current body is trusted as-is (it was already validated
 * when first inserted); a genuinely NEW identity must reference a real
 * media_assets row, or the save is rejected rather than silently accepted. */
async function preserveBodyMediaReferences(
  currentBody: EditorialDocument,
  nextBody: EditorialDocument,
  services: EditorialServices,
) {
  if (currentBody.version !== nextBody.version) throw new OrganizationMediaError();
  const identities = (document: EditorialDocument) =>
    new Set(
      document.blocks.flatMap((block) => {
        if (block.type !== "image") return [];
        const { alt: _alt, caption: _caption, ...identity } = block.media;
        return [canonicalContentJson(identity)];
      }),
    );
  const current = identities(currentBody);
  for (const block of nextBody.blocks) {
    if (block.type !== "image") continue;
    const { alt: _alt, caption: _caption, ...identity } = block.media;
    if (current.has(canonicalContentJson(identity))) continue;
    if (!("mediaId" in block.media)) throw new OrganizationMediaError();
    const asset = await services.mediaAssets.get(block.media.mediaId);
    if (
      !mediaAssetMatchesUsage(asset ?? undefined, {
        target: "organization.new-body-media",
        mediaId: block.media.mediaId,
        alt: block.media.alt,
        sourceDimensions: block.media.sourceDimensions,
      })
    )
      throw new OrganizationMediaError();
  }
}

export function createOrganizationAdminOperations(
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
      if (error instanceof OrganizationNotFoundError)
        return { ok: false, error: { code: "not-found", message: "Organização não encontrada." } };
      if (error instanceof OrganizationPreviewExpiredError)
        return {
          ok: false,
          error: {
            code: "preview-expired",
            message: "Esta organização foi salva novamente. Abra uma nova prévia.",
          },
        };
      if (error instanceof OrganizationMediaError)
        return {
          ok: false,
          error: { code: "invalid", message: "Use somente um logotipo enviado pelo CMS." },
        };
      if (error instanceof z.ZodError)
        return {
          ok: false,
          error: { code: "invalid", message: "Revise os campos da organização e tente novamente." },
        };
      return {
        ok: false,
        error: {
          code: "unavailable",
          message:
            error instanceof EditorialAuthConfigurationError
              ? "O acesso editorial ainda não está disponível."
              : "Não foi possível carregar as organizações. Tente novamente.",
        },
      };
    }
  }
  const lifecycle = (input: unknown, operation: "publish" | "withdraw") =>
    run(async ({ services, actor }) => {
      const values = lifecycleInput.parse(input);
      return services.organizations.publication[operation](
        values.id,
        values.expectedVersion,
        actor.id,
        new Date().toISOString(),
      );
    });
  return {
    list: () => run(async ({ services }) => services.organizations.adminList()),
    create: (input: unknown) =>
      run(async ({ services }) => {
        const values = createInput.parse(input);
        const slug = proposedOrganizationSlug(values.name);
        if (!slug) throw new z.ZodError([]);
        const draft = await services.organizations.drafts.create({
          contentId: crypto.randomUUID(),
          metadata: { name: values.name, slug, mmRelationship: { status: "unclassified" } },
          now: new Date().toISOString(),
        });
        return present(draft, services);
      }),
    open: (input: unknown) =>
      run(async ({ services }) => {
        const { id } = idInput.parse(input);
        const draft = await services.organizations.drafts.get(id);
        if (!draft || draft.trashedAt !== null) throw new OrganizationNotFoundError();
        return present(draft, services);
      }),
    preview: (input: unknown) =>
      run(async ({ services }) => {
        const { id, expectedVersion } = previewInput.parse(input);
        const draft = await services.organizations.drafts.get(id);
        if (!draft || draft.trashedAt !== null) throw new OrganizationNotFoundError();
        if (draft.version !== expectedVersion) throw new OrganizationPreviewExpiredError();
        return present(draft, services);
      }),
    publish: (input: unknown) => lifecycle(input, "publish"),
    withdraw: (input: unknown) => lifecycle(input, "withdraw"),
    save: (input: unknown): Promise<AdminResult<OrganizationSaveOutcome>> =>
      run(async ({ services, actor }) => {
        const values = saveInput.parse(input);
        const current = await services.organizations.drafts.get(values.id);
        if (!current || current.trashedAt !== null) throw new OrganizationNotFoundError();
        if (current.version !== values.expectedVersion) return { saved: false, conflict: true };
        const reserved = await services.organizations.urls.get(values.id);
        // Highlights have no separate author-facing accessibility-description
        // field: the visible card title is the link's accessible name (see
        // OrganizationHighlightsEditor.tsx and the public card's alt=""), so
        // the internal thumbnail.alt the native-image contract still requires
        // is always derived here from the trimmed title — never trusted from
        // the client, which no longer even offers a way to set it separately.
        const normalizedHighlights = values.highlights.map((item) => ({
          ...item,
          thumbnail: { ...item.thumbnail, alt: item.title.trim() },
        }));
        const metadata = organizationDraftMetadataSchema.parse({
          name: values.name,
          ...(values.summary ? { summary: values.summary } : {}),
          ...(values.sector ? { sector: values.sector } : {}),
          slug: reserved ? current.metadata.slug : values.slug,
          mmRelationship: relationship(values),
          ...(values.logo ? { logo: values.logo } : {}),
          ...(normalizedHighlights.length ? { highlights: normalizedHighlights } : {}),
        });
        const usage = organizationLogoUsage(metadata);
        if (usage) {
          const asset = await services.mediaAssets.get(usage.mediaId);
          if (!mediaAssetMatchesUsage(asset ?? undefined, usage))
            throw new OrganizationMediaError();
          if (values.logoReview?.mediaId !== usage.mediaId) throw new OrganizationMediaError();
        } else if (values.logoReview) throw new OrganizationMediaError();
        // Highlight thumbnails always get the same genuine-asset check the
        // logo gets (structural validity: the referenced upload is real and
        // matches the declared dimensions). The rights/accessibility review
        // gate itself stays optional per highlight — `highlightsReview[index]`
        // is how the image-replace flow (OrganizationHighlightsEditor) asks
        // for a specific highlight's new image to be reviewed; omitting it
        // simply leaves that highlight unconfirmed, never an error — see
        // organizationHighlightsReviewWrites. A *present* entry whose
        // mediaId disagrees with the current highlight is a client bug
        // (stale review tied to an image that's no longer there), rejected
        // the same way a stale logoReview is above.
        for (const [index, highlight] of metadata.highlights?.entries() ?? []) {
          const asset = await services.mediaAssets.get(highlight.thumbnail.mediaId);
          const thumbnailUsage = {
            target: organizationHighlightTarget(index),
            mediaId: highlight.thumbnail.mediaId,
            alt: highlight.thumbnail.alt,
            sourceDimensions: highlight.thumbnail.sourceDimensions,
          };
          if (!mediaAssetMatchesUsage(asset ?? undefined, thumbnailUsage))
            throw new OrganizationMediaError();
          const review = values.highlightsReview[index];
          if (review && review.mediaId !== highlight.thumbnail.mediaId)
            throw new OrganizationMediaError();
        }
        // Body native images get the same save-time genuine-asset check as
        // the logo/highlights above — only a NEW image identity (not already
        // present in the current body) is checked, matching Case/Event's
        // established preserveMediaReferences contract.
        if (values.body !== undefined)
          await preserveBodyMediaReferences(current.body, values.body, services);
        const now = new Date().toISOString();
        const previousConfirmations = await services.organizations.reviews.list(values.id);
        const result = await services.organizations.drafts.save({
          contentId: values.id,
          expectedVersion: values.expectedVersion,
          metadata,
          ...(values.body !== undefined ? { body: values.body } : {}),
          confirmations: [
            ...(await organizationReviewWrites(
              metadata,
              values.logoReview,
              previousConfirmations,
              actor.id,
              now,
            )),
            ...(await organizationHighlightsReviewWrites(
              metadata,
              // Any mismatched entry already threw in the loop above — by
              // construction, every surviving entry here is for the current
              // highlight at that same position; a stale extra entry past
              // the current highlight count is simply dropped.
              values.highlightsReview.flatMap((review, index) =>
                metadata.highlights?.[index]
                  ? [{ target: organizationHighlightTarget(index), ...review }]
                  : [],
              ),
              previousConfirmations,
              actor.id,
              now,
            )),
            ...(await organizationBodyReviewWrites(
              values.body ?? current.body,
              values.bodyReview,
              previousConfirmations,
              actor.id,
              now,
            )),
          ],
          now,
        });
        if (!result.ok)
          return result.reason === "stale-version"
            ? { saved: false, conflict: true }
            : (() => {
                throw new OrganizationNotFoundError();
              })();
        return { saved: true, draft: await present(result.draft, services) };
      }),
  };
}

export const organizationAdminOperations = createOrganizationAdminOperations();
