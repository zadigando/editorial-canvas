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
import { requireEditorialContext, EditorialAuthorizationError } from "../auth/index.ts";
import { EditorialAuthenticationError } from "../auth/access-jwt.ts";
import { EditorialAuthConfigurationError } from "../auth/config.ts";
import type { EditorialServices } from "../runtime/services.ts";
import { articleDraftMetadataSchema, type ArticleDraftRow } from "../validation/draft.ts";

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

// No upload/registry exists yet. Editing per-use alt/caption must never fabricate
// native identities or rewrite imported provenance, even with a crafted request.
function preserveMediaReferences(current: EditorialDocument, next: EditorialDocument) {
  if (current.version !== next.version) throw new MediaReferenceError();
  const references = (document: EditorialDocument) =>
    document.blocks.flatMap((block) => {
      if (block.type !== "image") return [];
      const { alt: _alt, caption: _caption, ...identity } = block.media;
      return [canonicalContentJson(identity)];
    });
  const available = new Set(references(current));
  if (references(next).some((reference) => !available.has(reference)))
    throw new MediaReferenceError();
}

/** Display projection only: no persisted status, revision or publication mutation. */
async function presentDraft(
  draft: ArticleDraftRow,
  services: EditorialServices,
): Promise<DraftView> {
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
              "Não foi possível salvar as referências de imagem. Preserve as imagens existentes e tente novamente; novos uploads ainda não estão disponíveis.",
          },
        };
      if (error instanceof EditorialAuthenticationError)
        return {
          ok: false,
          error: {
            code: "authentication",
            message:
              "Sua sessão não está disponível. Acesse novamente pelo endereço protegido da MM.",
          },
        };
      if (error instanceof EditorialAuthorizationError)
        return {
          ok: false,
          error: {
            code: "authorization",
            message:
              "Esta conta não tem acesso aos conteúdos da MM. Entre em contato com o responsável pelo acesso.",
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
        if (!draft) throw new DraftNotFoundError();
        return presentDraft(draft, services);
      }),
    // Read-only, explicitly versioned saved draft. A stale URL fails instead of
    // silently showing newer content. No revision, URL or publication writes.
    preview: (input: unknown) =>
      run(async ({ services }) => {
        const { id, version } = previewInput.parse(input);
        const draft = await services.drafts.get(id);
        if (!draft) throw new DraftNotFoundError();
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
      run(async ({ services }) => {
        const values = saveInput.parse(input);
        const current = await services.drafts.get(values.id);
        if (!current) throw new DraftNotFoundError();
        if (current.version !== values.expectedVersion) return { saved: false, conflict: true };
        // A single full-draft optimistic write; metadata outside this editor is
        // always preserved from the current server row. No kind/actor input.
        const { summary: _summary, ...preserved } = current.metadata;
        const metadata = {
          ...preserved,
          title: values.title,
          ...(values.summary ? { summary: values.summary } : {}),
        };
        if (values.byline === null) delete metadata.byline;
        else if (values.byline !== undefined) metadata.byline = values.byline;
        if (values.document) preserveMediaReferences(current.document, values.document);
        const result = await services.drafts.save({
          contentId: current.contentId,
          expectedVersion: values.expectedVersion,
          metadata,
          document: values.document ?? current.document,
          now: new Date().toISOString(),
        });
        if (!result.ok) {
          if (result.reason === "not-found") throw new DraftNotFoundError();
          return { saved: false, conflict: true };
        }
        return { saved: true, draft: await presentDraft(result.draft, services) };
      }),
  };
}
export const adminOperations = createAdminOperations();
