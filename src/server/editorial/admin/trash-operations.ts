import { z } from "zod";
import type { AdminResult } from "../../../admin/contracts.ts";
import { opaqueIdSchema } from "../../../content/validation/revision.ts";
import { EditorialAuthenticationError } from "../auth/access-jwt.ts";
import { EditorialAuthConfigurationError } from "../auth/config.ts";
import { EditorialAuthorizationError, requireEditorialContext } from "../auth/index.ts";

const idInput = z.object({ id: opaqueIdSchema }).strict();
const lifecycleInput = idInput
  .extend({ expectedVersion: z.number().int().positive().safe() })
  .strict();

/** Authenticated orchestration for the cross-entity Trash lifecycle. It owns
 * actor/time derivation; persistence owns eligibility, atomicity and outcome
 * diagnosis. No browser input can provide trusted audit evidence. */
export function createTrashAdminOperations(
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
      if (error instanceof z.ZodError)
        return {
          ok: false,
          error: { code: "invalid", message: "A operação de lixeira é inválida." },
        };
      return {
        ok: false,
        error: {
          code: "unavailable",
          message:
            error instanceof EditorialAuthConfigurationError
              ? "O acesso editorial ainda não está disponível."
              : "Não foi possível concluir a operação de lixeira. Tente novamente.",
        },
      };
    }
  }

  const trustedInput = (input: unknown) => {
    const parsed = lifecycleInput.parse(input);
    return (actor: string) => ({
      contentId: parsed.id,
      expectedVersion: parsed.expectedVersion,
      actor,
      now: new Date().toISOString(),
    });
  };

  const trustedPermanentDeleteInput = (input: unknown) => {
    const parsed = lifecycleInput.parse(input);
    return (actor: string) => ({
      contentId: parsed.id,
      expectedVersion: parsed.expectedVersion,
      actor,
      now: new Date().toISOString(),
      attemptId: crypto.randomUUID(),
    });
  };

  return {
    list: () =>
      run(async ({ services }) => {
        const [articles, cases, organizations, events] = await Promise.all([
          services.trash.articles.list(),
          services.trash.cases.list(),
          services.trash.organizations.list(),
          services.trash.events.list(),
        ]);
        return { articles, cases, organizations, events };
      }),
    caseDependencies: (input: unknown) =>
      run(async ({ services }) => {
        const { id } = idInput.parse(input);
        return services.trash.cases.dependencies(id);
      }),
    organizationDependencies: (input: unknown) =>
      run(async ({ services }) => {
        const { id } = idInput.parse(input);
        return services.trash.organizations.dependencies(id);
      }),
    casePermanentDeleteDependencies: (input: unknown) =>
      run(async ({ services }) => {
        const { id } = idInput.parse(input);
        return services.trash.cases.permanentDeleteDependencies(id);
      }),
    organizationPermanentDeleteDependencies: (input: unknown) =>
      run(async ({ services }) => {
        const { id } = idInput.parse(input);
        return services.trash.organizations.permanentDeleteDependencies(id);
      }),
    eventPermanentDeleteDependencies: (input: unknown) =>
      run(async ({ services }) => {
        const { id } = idInput.parse(input);
        return services.trash.events.permanentDeleteDependencies(id);
      }),
    trashArticle: (input: unknown) =>
      run(async ({ services, actor }) =>
        services.trash.articles.trash(trustedInput(input)(actor.id)),
      ),
    restoreArticle: (input: unknown) =>
      run(async ({ services, actor }) =>
        services.trash.articles.restore(trustedInput(input)(actor.id)),
      ),
    trashCase: (input: unknown) =>
      run(async ({ services, actor }) => services.trash.cases.trash(trustedInput(input)(actor.id))),
    restoreCase: (input: unknown) =>
      run(async ({ services, actor }) =>
        services.trash.cases.restore(trustedInput(input)(actor.id)),
      ),
    trashOrganization: (input: unknown) =>
      run(async ({ services, actor }) =>
        services.trash.organizations.trash(trustedInput(input)(actor.id)),
      ),
    restoreOrganization: (input: unknown) =>
      run(async ({ services, actor }) =>
        services.trash.organizations.restore(trustedInput(input)(actor.id)),
      ),
    trashEvent: (input: unknown) =>
      run(async ({ services, actor }) =>
        services.trash.events.trash(trustedInput(input)(actor.id)),
      ),
    restoreEvent: (input: unknown) =>
      run(async ({ services, actor }) =>
        services.trash.events.restore(trustedInput(input)(actor.id)),
      ),
    permanentDeleteArticle: (input: unknown) =>
      run(async ({ services, actor }) =>
        services.trash.articles.permanentDelete(trustedPermanentDeleteInput(input)(actor.id)),
      ),
    permanentDeleteCase: (input: unknown) =>
      run(async ({ services, actor }) =>
        services.trash.cases.permanentDelete(trustedPermanentDeleteInput(input)(actor.id)),
      ),
    permanentDeleteOrganization: (input: unknown) =>
      run(async ({ services, actor }) =>
        services.trash.organizations.permanentDelete(trustedPermanentDeleteInput(input)(actor.id)),
      ),
    permanentDeleteEvent: (input: unknown) =>
      run(async ({ services, actor }) =>
        services.trash.events.permanentDelete(trustedPermanentDeleteInput(input)(actor.id)),
      ),
  };
}

export const trashAdminOperations = createTrashAdminOperations();
