import type { PublicationDecision } from "./publication.ts";
import { publicationInputSchema } from "../validation/publication.ts";

/** Pure decision only: no clock reads, environment access, persistence or side effects. */
export function evaluatePublication(input: unknown): PublicationDecision {
  const parsed = publicationInputSchema.safeParse(input);
  if (!parsed.success) {
    return {
      outcome: "invalid",
      issues: parsed.error.issues.map(({ path, message }) => ({ path: path.join("."), message })),
    };
  }
  const { revision, exposure, channel, now, includeFixtures } = parsed.data;
  if (revision.availability === "withdrawn") return { outcome: "denied", reason: "withdrawn" };
  if (exposure === "fixture") {
    return channel === "development" && includeFixtures === true
      ? { outcome: "allowed", basis: "fixture" }
      : { outcome: "denied", reason: "fixture-restricted" };
  }
  if (exposure === "presentation") {
    return channel !== "public"
      ? { outcome: "allowed", basis: "presentation" }
      : { outcome: "denied", reason: "presentation-only" };
  }
  if (!revision.authorization) return { outcome: "denied", reason: "unauthorized" };
  if (Date.parse(revision.authorization.publishAt) > Date.parse(now)) {
    return { outcome: "denied", reason: "scheduled" };
  }
  return { outcome: "allowed", basis: "authorized" };
}
