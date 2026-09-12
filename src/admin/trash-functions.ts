import { createServerFn } from "@tanstack/react-start";

async function operations() {
  const { respond } = await import("../server/editorial/admin/http.ts");
  const { trashAdminOperations } = await import("../server/editorial/admin/trash-operations.ts");
  return { respond, trashAdminOperations };
}

export const listAdminTrash = createServerFn({ method: "GET" }).handler(async () => {
  const { respond, trashAdminOperations } = await operations();
  return respond(trashAdminOperations.list());
});

function inputOperation(
  method:
    | "trashArticle"
    | "restoreArticle"
    | "trashCase"
    | "restoreCase"
    | "trashOrganization"
    | "restoreOrganization",
) {
  return createServerFn({ method: "POST" })
    .inputValidator((input: unknown) => input)
    .handler(async ({ data }) => {
      const { respond, trashAdminOperations } = await operations();
      return respond(trashAdminOperations[method](data));
    });
}

export const trashAdminArticle = inputOperation("trashArticle");
export const restoreAdminArticle = inputOperation("restoreArticle");
export const trashAdminCase = inputOperation("trashCase");
export const restoreAdminCase = inputOperation("restoreCase");
export const trashAdminOrganization = inputOperation("trashOrganization");
export const restoreAdminOrganization = inputOperation("restoreOrganization");

export const getAdminCaseTrashDependencies = createServerFn({ method: "GET" })
  .inputValidator((input: unknown) => input)
  .handler(async ({ data }) => {
    const { respond, trashAdminOperations } = await operations();
    return respond(trashAdminOperations.caseDependencies(data));
  });

export const getAdminOrganizationTrashDependencies = createServerFn({ method: "GET" })
  .inputValidator((input: unknown) => input)
  .handler(async ({ data }) => {
    const { respond, trashAdminOperations } = await operations();
    return respond(trashAdminOperations.organizationDependencies(data));
  });
