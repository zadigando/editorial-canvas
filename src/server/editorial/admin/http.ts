import { setResponseHeader, setResponseStatus } from "@tanstack/react-start/server";
import type { AdminResult } from "../../../admin/contracts.ts";
export { adminOperations } from "./operations.ts";

export async function respond<T>(operation: Promise<AdminResult<T>>): Promise<AdminResult<T>> {
  setResponseHeader("Cache-Control", "private, no-store");
  setResponseHeader("X-Robots-Tag", "noindex, nofollow");
  const result = await operation;
  if (!result.ok) {
    const statuses = {
      authentication: 401,
      authorization: 403,
      unavailable: 503,
      invalid: 400,
      "not-found": 404,
      "preview-expired": 409,
    };
    setResponseStatus(statuses[result.error.code]);
  }
  return result;
}
