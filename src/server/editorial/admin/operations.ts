import { z } from "zod";
import type {
  AdminResult,
  ContentItem,
  DraftView,
  EditorialSituation,
  SaveOutcome,
} from "../../../admin/contracts.ts";
import { canonicalContentJson, contentFingerprint } from "../../../content/fingerprint.ts";
import { opaqueIdSchema } from "../../../content/validation/revision.ts";
import { requireEditorialContext, EditorialAuthorizationError } from "../auth/index.ts";
import { EditorialAuthenticationError } from "../auth/access-jwt.ts";
import { EditorialAuthConfigurationError } from "../auth/config.ts";
import type { EditorialServices } from "../runtime/services.ts";
import { articleDraftMetadataSchema, type ArticleDraftRow } from "../validation/draft.ts";

const title = z
  .string()
  .trim()
  .min(1, "Informe um título.")
  .max(500, "Use até 500 caracteres no título.");
const createInput = z.object({ kind: z.enum(["release", "editorial"]), title }).strict();
const openInput = z.object({ id: opaqueIdSchema }).strict();
const saveInput = z
  .object({
    id: opaqueIdSchema,
    expectedVersion: z.number().int().positive().safe(),
    title,
    summary: z.string().trim().max(5000, "Use até 5.000 caracteres no resumo."),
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
    const article = revision.article as unknown as Record<string, unknown>;
    const publishedMetadata = articleDraftMetadataSchema.parse(
      Object.fromEntries(
        Object.keys(articleDraftMetadataSchema.shape).map((key) => [key, article[key]]),
      ),
    );
    const same =
      draft.kind === revision.article.kind &&
      canonicalContentJson(draft.metadata) === canonicalContentJson(publishedMetadata) &&
      (await contentFingerprint(draft.document)) === revision.binding.bodyFingerprint;
    situation = same ? "published" : "changes";
    if (Date.parse(pointer.publishedAt) > Date.parse(lastActivity))
      lastActivity = pointer.publishedAt;
  } else {
    const events = await services.publication.listEvents(draft.contentId);
    situation = events.some((event) => event.operation === "publish") ? "withdrawn" : "draft";
    for (const event of events)
      if (Date.parse(event.occurredAt) > Date.parse(lastActivity)) lastActivity = event.occurredAt;
  }
  return {
    id: draft.contentId,
    kind: draft.kind,
    title: draft.metadata.title,
    summary: draft.metadata.summary ?? "",
    situation,
    lastActivity,
    version: draft.version,
    savedAt: draft.updatedAt,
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
            message: "Confira o título e os dados informados e tente novamente.",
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
  return {
    session: () => run(async ({ actor }) => ({ email: actor.email })),
    list: (input: unknown) =>
      run(async ({ services }) => {
        const filters = listInput.parse(input);
        const drafts = await services.drafts.list();
        const candidates = drafts.filter((draft) => {
          const query = filters.q.toLocaleLowerCase("pt-BR");
          return (
            (filters.kind === "all" || draft.kind === filters.kind) &&
            (!query ||
              `${draft.metadata.title}\n${draft.metadata.summary ?? ""}`
                .toLocaleLowerCase("pt-BR")
                .includes(query))
          );
        });
        const views = await Promise.all(candidates.map((draft) => presentDraft(draft, services)));
        const items: ContentItem[] = views
          .filter((view) => filters.situation === "all" || view.situation === filters.situation)
          .map(({ version: _version, savedAt: _savedAt, ...item }) => item);
        items.sort(
          (a, b) =>
            (filters.sort === "title"
              ? a.title.localeCompare(b.title, "pt-BR")
              : Date.parse(b.lastActivity) - Date.parse(a.lastActivity)) ||
            a.id.localeCompare(b.id),
        );
        return { items, total: drafts.length };
      }),
    open: (input: unknown) =>
      run(async ({ services }) => {
        const { id } = openInput.parse(input);
        const draft = await services.drafts.get(id);
        if (!draft) throw new DraftNotFoundError();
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
        // Re-read protected metadata and body on the server. Never round-trip them
        // through this limited editor, and never accept kind/actor from its payload.
        const { summary: _summary, ...preserved } = current.metadata;
        const metadata = {
          ...preserved,
          title: values.title,
          ...(values.summary ? { summary: values.summary } : {}),
        };
        const result = await services.drafts.save({
          contentId: current.contentId,
          expectedVersion: values.expectedVersion,
          metadata,
          document: current.document,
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
