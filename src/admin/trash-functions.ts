import { createServerFn } from "@tanstack/react-start";

export const listAdminTrash = createServerFn({ method: "GET" }).handler(async () => {
  const { respond } = await import("../server/editorial/admin/http.ts");
  const { trashAdminOperations } = await import("../server/editorial/admin/trash-operations.ts");
  return respond(trashAdminOperations.list());
});

export const trashAdminArticle = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => input)
  .handler(async ({ data }) => {
    const { respond } = await import("../server/editorial/admin/http.ts");
    const { trashAdminOperations } = await import("../server/editorial/admin/trash-operations.ts");
    return respond(trashAdminOperations.trashArticle(data));
  });

export const restoreAdminArticle = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => input)
  .handler(async ({ data }) => {
    const { respond } = await import("../server/editorial/admin/http.ts");
    const { trashAdminOperations } = await import("../server/editorial/admin/trash-operations.ts");
    return respond(trashAdminOperations.restoreArticle(data));
  });

export const permanentDeleteAdminArticle = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => input)
  .handler(async ({ data }) => {
    const { respond } = await import("../server/editorial/admin/http.ts");
    const { trashAdminOperations } = await import("../server/editorial/admin/trash-operations.ts");
    return respond(trashAdminOperations.permanentDeleteArticle(data));
  });

export const trashAdminCase = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => input)
  .handler(async ({ data }) => {
    const { respond } = await import("../server/editorial/admin/http.ts");
    const { trashAdminOperations } = await import("../server/editorial/admin/trash-operations.ts");
    return respond(trashAdminOperations.trashCase(data));
  });

export const restoreAdminCase = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => input)
  .handler(async ({ data }) => {
    const { respond } = await import("../server/editorial/admin/http.ts");
    const { trashAdminOperations } = await import("../server/editorial/admin/trash-operations.ts");
    return respond(trashAdminOperations.restoreCase(data));
  });

export const permanentDeleteAdminCase = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => input)
  .handler(async ({ data }) => {
    const { respond } = await import("../server/editorial/admin/http.ts");
    const { trashAdminOperations } = await import("../server/editorial/admin/trash-operations.ts");
    return respond(trashAdminOperations.permanentDeleteCase(data));
  });

export const trashAdminOrganization = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => input)
  .handler(async ({ data }) => {
    const { respond } = await import("../server/editorial/admin/http.ts");
    const { trashAdminOperations } = await import("../server/editorial/admin/trash-operations.ts");
    return respond(trashAdminOperations.trashOrganization(data));
  });

export const restoreAdminOrganization = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => input)
  .handler(async ({ data }) => {
    const { respond } = await import("../server/editorial/admin/http.ts");
    const { trashAdminOperations } = await import("../server/editorial/admin/trash-operations.ts");
    return respond(trashAdminOperations.restoreOrganization(data));
  });

export const permanentDeleteAdminOrganization = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => input)
  .handler(async ({ data }) => {
    const { respond } = await import("../server/editorial/admin/http.ts");
    const { trashAdminOperations } = await import("../server/editorial/admin/trash-operations.ts");
    return respond(trashAdminOperations.permanentDeleteOrganization(data));
  });

export const trashAdminEvent = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => input)
  .handler(async ({ data }) => {
    const { respond } = await import("../server/editorial/admin/http.ts");
    const { trashAdminOperations } = await import("../server/editorial/admin/trash-operations.ts");
    return respond(trashAdminOperations.trashEvent(data));
  });

export const restoreAdminEvent = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => input)
  .handler(async ({ data }) => {
    const { respond } = await import("../server/editorial/admin/http.ts");
    const { trashAdminOperations } = await import("../server/editorial/admin/trash-operations.ts");
    return respond(trashAdminOperations.restoreEvent(data));
  });

export const permanentDeleteAdminEvent = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => input)
  .handler(async ({ data }) => {
    const { respond } = await import("../server/editorial/admin/http.ts");
    const { trashAdminOperations } = await import("../server/editorial/admin/trash-operations.ts");
    return respond(trashAdminOperations.permanentDeleteEvent(data));
  });

export const getAdminCaseTrashDependencies = createServerFn({ method: "GET" })
  .inputValidator((input: unknown) => input)
  .handler(async ({ data }) => {
    const { respond } = await import("../server/editorial/admin/http.ts");
    const { trashAdminOperations } = await import("../server/editorial/admin/trash-operations.ts");
    return respond(trashAdminOperations.caseDependencies(data));
  });

export const getAdminOrganizationTrashDependencies = createServerFn({ method: "GET" })
  .inputValidator((input: unknown) => input)
  .handler(async ({ data }) => {
    const { respond } = await import("../server/editorial/admin/http.ts");
    const { trashAdminOperations } = await import("../server/editorial/admin/trash-operations.ts");
    return respond(trashAdminOperations.organizationDependencies(data));
  });

export const getAdminCasePermanentDeleteDependencies = createServerFn({ method: "GET" })
  .inputValidator((input: unknown) => input)
  .handler(async ({ data }) => {
    const { respond } = await import("../server/editorial/admin/http.ts");
    const { trashAdminOperations } = await import("../server/editorial/admin/trash-operations.ts");
    return respond(trashAdminOperations.casePermanentDeleteDependencies(data));
  });

export const getAdminOrganizationPermanentDeleteDependencies = createServerFn({ method: "GET" })
  .inputValidator((input: unknown) => input)
  .handler(async ({ data }) => {
    const { respond } = await import("../server/editorial/admin/http.ts");
    const { trashAdminOperations } = await import("../server/editorial/admin/trash-operations.ts");
    return respond(trashAdminOperations.organizationPermanentDeleteDependencies(data));
  });

export const getAdminEventPermanentDeleteDependencies = createServerFn({ method: "GET" })
  .inputValidator((input: unknown) => input)
  .handler(async ({ data }) => {
    const { respond } = await import("../server/editorial/admin/http.ts");
    const { trashAdminOperations } = await import("../server/editorial/admin/trash-operations.ts");
    return respond(trashAdminOperations.eventPermanentDeleteDependencies(data));
  });
