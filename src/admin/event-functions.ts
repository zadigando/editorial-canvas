import { createServerFn } from "@tanstack/react-start";

async function operations() {
  const { respond } = await import("../server/editorial/admin/http.ts");
  const { eventAdminOperations } = await import("../server/editorial/admin/event-operations.ts");
  return { respond, eventAdminOperations };
}

export const listAdminEvents = createServerFn({ method: "GET" }).handler(async () => {
  const { respond, eventAdminOperations } = await operations();
  return respond(eventAdminOperations.list());
});
export const createAdminEvent = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => input)
  .handler(async ({ data }) => {
    const { respond, eventAdminOperations } = await operations();
    return respond(eventAdminOperations.create(data));
  });
export const openAdminEvent = createServerFn({ method: "GET" })
  .inputValidator((input: unknown) => input)
  .handler(async ({ data }) => {
    const { respond, eventAdminOperations } = await operations();
    return respond(eventAdminOperations.open(data));
  });
export const saveAdminEvent = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => input)
  .handler(async ({ data }) => {
    const { respond, eventAdminOperations } = await operations();
    return respond(eventAdminOperations.save(data));
  });
export const previewAdminEvent = createServerFn({ method: "GET" })
  .inputValidator((input: unknown) => input)
  .handler(async ({ data }) => {
    const { respond, eventAdminOperations } = await operations();
    return respond(eventAdminOperations.preview(data));
  });
export const publishAdminEvent = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => input)
  .handler(async ({ data }) => {
    const { respond, eventAdminOperations } = await operations();
    return respond(eventAdminOperations.publish(data));
  });
export const withdrawAdminEvent = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => input)
  .handler(async ({ data }) => {
    const { respond, eventAdminOperations } = await operations();
    return respond(eventAdminOperations.withdraw(data));
  });
