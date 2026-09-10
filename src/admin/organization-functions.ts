import { createServerFn } from "@tanstack/react-start";

async function operations() {
  const { respond } = await import("../server/editorial/admin/http.ts");
  const { organizationAdminOperations } =
    await import("../server/editorial/admin/organization-operations.ts");
  return { respond, organizationAdminOperations };
}

export const listAdminOrganizations = createServerFn({ method: "GET" }).handler(async () => {
  const { respond, organizationAdminOperations } = await operations();
  return respond(organizationAdminOperations.list());
});
export const createAdminOrganization = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => input)
  .handler(async ({ data }) => {
    const { respond, organizationAdminOperations } = await operations();
    return respond(organizationAdminOperations.create(data));
  });
export const openAdminOrganization = createServerFn({ method: "GET" })
  .inputValidator((input: unknown) => input)
  .handler(async ({ data }) => {
    const { respond, organizationAdminOperations } = await operations();
    return respond(organizationAdminOperations.open(data));
  });
export const saveAdminOrganization = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => input)
  .handler(async ({ data }) => {
    const { respond, organizationAdminOperations } = await operations();
    return respond(organizationAdminOperations.save(data));
  });
export const previewAdminOrganization = createServerFn({ method: "GET" })
  .inputValidator((input: unknown) => input)
  .handler(async ({ data }) => {
    const { respond, organizationAdminOperations } = await operations();
    return respond(organizationAdminOperations.preview(data));
  });
export const publishAdminOrganization = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => input)
  .handler(async ({ data }) => {
    const { respond, organizationAdminOperations } = await operations();
    return respond(organizationAdminOperations.publish(data));
  });
export const withdrawAdminOrganization = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => input)
  .handler(async ({ data }) => {
    const { respond, organizationAdminOperations } = await operations();
    return respond(organizationAdminOperations.withdraw(data));
  });
