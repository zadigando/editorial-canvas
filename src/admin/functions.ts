import { createServerFn } from "@tanstack/react-start";

// Dynamic imports are inside the server handlers so the Start compiler emits
// browser RPC stubs only. Existing request CSRF middleware remains in force.
export const loadAdminSession = createServerFn({ method: "GET" }).handler(async () => {
  const { respond, adminOperations } = await import("../server/editorial/admin/http.ts");
  return respond(adminOperations.session());
});
export const listAdminContent = createServerFn({ method: "GET" })
  .inputValidator((input: unknown) => input)
  .handler(async ({ data }) => {
    const { respond, adminOperations } = await import("../server/editorial/admin/http.ts");
    return respond(adminOperations.list(data));
  });
export const openAdminDraft = createServerFn({ method: "GET" })
  .inputValidator((input: unknown) => input)
  .handler(async ({ data }) => {
    const { respond, adminOperations } = await import("../server/editorial/admin/http.ts");
    return respond(adminOperations.open(data));
  });
export const createAdminDraft = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => input)
  .handler(async ({ data }) => {
    const { respond, adminOperations } = await import("../server/editorial/admin/http.ts");
    return respond(adminOperations.create(data));
  });
export const saveAdminDraft = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => input)
  .handler(async ({ data }) => {
    const { respond, adminOperations } = await import("../server/editorial/admin/http.ts");
    return respond(adminOperations.save(data));
  });
export const loadAdminPreview = createServerFn({ method: "GET" })
  .inputValidator((input: unknown) => input)
  .handler(async ({ data }) => {
    const { respond, adminOperations } = await import("../server/editorial/admin/http.ts");
    return respond(adminOperations.preview(data));
  });

export const publishAdminDraft = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => input)
  .handler(async ({ data }) => {
    const { respond, adminOperations } = await import("../server/editorial/admin/http.ts");
    return respond(adminOperations.publish(data));
  });

export const withdrawAdminDraft = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => input)
  .handler(async ({ data }) => {
    const { respond, adminOperations } = await import("../server/editorial/admin/http.ts");
    return respond(adminOperations.withdraw(data));
  });
