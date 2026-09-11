import { createServerFn } from "@tanstack/react-start";

async function operations() {
  const { respond } = await import("../server/editorial/admin/http.ts");
  const { caseAdminOperations } = await import("../server/editorial/admin/case-operations.ts");
  return { respond, caseAdminOperations };
}

export const listAdminCases = createServerFn({ method: "GET" }).handler(async () => {
  const { respond, caseAdminOperations } = await operations();
  return respond(caseAdminOperations.list());
});
export const createAdminCase = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => input)
  .handler(async ({ data }) => {
    const { respond, caseAdminOperations } = await operations();
    return respond(caseAdminOperations.create(data));
  });
export const openAdminCase = createServerFn({ method: "GET" })
  .inputValidator((input: unknown) => input)
  .handler(async ({ data }) => {
    const { respond, caseAdminOperations } = await operations();
    return respond(caseAdminOperations.open(data));
  });
export const saveAdminCase = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => input)
  .handler(async ({ data }) => {
    const { respond, caseAdminOperations } = await operations();
    return respond(caseAdminOperations.save(data));
  });
export const previewAdminCase = createServerFn({ method: "GET" })
  .inputValidator((input: unknown) => input)
  .handler(async ({ data }) => {
    const { respond, caseAdminOperations } = await operations();
    return respond(caseAdminOperations.preview(data));
  });
export const publishAdminCase = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => input)
  .handler(async ({ data }) => {
    const { respond, caseAdminOperations } = await operations();
    return respond(caseAdminOperations.publish(data));
  });
export const withdrawAdminCase = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => input)
  .handler(async ({ data }) => {
    const { respond, caseAdminOperations } = await operations();
    return respond(caseAdminOperations.withdraw(data));
  });
export const getAdminHomeCaseCuration = createServerFn({ method: "GET" }).handler(async () => {
  const { respond, caseAdminOperations } = await operations();
  return respond(caseAdminOperations.homeCuration());
});
export const saveAdminHomeCaseCuration = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => input)
  .handler(async ({ data }) => {
    const { respond, caseAdminOperations } = await operations();
    return respond(caseAdminOperations.saveHomeCuration(data));
  });
