import { z } from "zod";
import type { ArchiveEntity, ContentSnapshot } from "../domain/archive.ts";
import {
  articleSchema,
  caseSchema,
  eventSchema,
  organizationSchema,
  taxonomyTermSchema,
} from "./archive.ts";

export type IntegrityDiagnostic = {
  code:
    | "invalid-snapshot"
    | "invalid-entity"
    | "duplicate-entity-id"
    | "duplicate-term-id"
    | "missing-organization"
    | "missing-case"
    | "missing-event"
    | "wrong-reference-type"
    | "duplicate-reference"
    | "conflicting-organization-role"
    | "self-reference"
    | "missing-term"
    | "wrong-taxonomy-kind"
    | "duplicate-public-path";
  path: (string | number)[];
  message: string;
};
export type SnapshotAudit =
  | { valid: true; snapshot: ContentSnapshot; diagnostics: [] }
  | { valid: false; diagnostics: IntegrityDiagnostic[] };

const snapshotEnvelope = z
  .object({
    organizations: z.array(z.unknown()),
    articles: z.array(z.unknown()),
    cases: z.array(z.unknown()),
    events: z.array(z.unknown()),
    terms: z.array(z.unknown()),
  })
  .strict();

/** Audit all parseable rows; never return a cleaned/partially repaired snapshot. */
export function auditContentSnapshot(input: unknown): SnapshotAudit {
  const diagnostics: IntegrityDiagnostic[] = [];
  const report = (code: IntegrityDiagnostic["code"], path: (string | number)[], message: string) =>
    diagnostics.push({ code, path, message });
  const parsed = snapshotEnvelope.safeParse(input);
  if (!parsed.success)
    return {
      valid: false,
      diagnostics: parsed.error.issues.map((issue) => ({
        code: "invalid-snapshot",
        path: issue.path,
        message: issue.message,
      })),
    };
  const raw = parsed.data;

  const rows: { entity: ArchiveEntity; path: (string | number)[] }[] = [];
  function parseRows<T>(key: keyof ContentSnapshot, schema: z.ZodType<T>): T[] {
    const result: T[] = [];
    raw[key].forEach((value, index) => {
      const item = schema.safeParse(value);
      if (!item.success)
        item.error.issues.forEach((issue) =>
          report("invalid-entity", [key, index, ...issue.path], issue.message),
        );
      else {
        result.push(item.data);
        if (key !== "terms") rows.push({ entity: item.data as ArchiveEntity, path: [key, index] });
      }
    });
    return result;
  }
  const snapshot: ContentSnapshot = {
    organizations: parseRows("organizations", organizationSchema),
    articles: parseRows("articles", articleSchema),
    cases: parseRows("cases", caseSchema),
    events: parseRows("events", eventSchema),
    terms: parseRows("terms", taxonomyTermSchema),
  };
  const entities = new Map<string, ArchiveEntity>();
  for (const row of rows) {
    const id = row.entity.revision.identity.contentId;
    if (entities.has(id))
      report(
        "duplicate-entity-id",
        [...row.path, "revision", "identity", "contentId"],
        `Duplicate content identity: ${id}`,
      );
    else entities.set(id, row.entity);
  }
  const terms = new Map<string, ContentSnapshot["terms"][number]>();
  snapshot.terms.forEach((term) => {
    if (terms.has(term.id))
      report("duplicate-term-id", ["terms"], `Duplicate taxonomy identity: ${term.id}`);
    else terms.set(term.id, term);
  });
  const publicPaths = new Map<string, string>();
  for (const { entity, path } of rows) {
    const id = entity.revision.identity.contentId;
    const checkReference = (
      targetId: string,
      kind: "organization" | "case" | "event",
      at: (string | number)[],
    ) => {
      if (targetId === id) {
        report("self-reference", at, `Self-reference is not a ${kind} relationship`);
        return;
      }
      const target = entities.get(targetId);
      if (!target) report(`missing-${kind}`, at, `No valid ${kind} with ID ${targetId}`);
      else if (target.type !== kind)
        report("wrong-reference-type", at, `${targetId} is ${target.type}, not ${kind}`);
    };
    const checkIds = (ids: string[], field: string, kind?: "case" | "event") => {
      const seen = new Set<string>();
      ids.forEach((target, index) => {
        const at = [...path, field, index];
        if (seen.has(target)) report("duplicate-reference", at, `Repeated reference: ${target}`);
        seen.add(target);
        if (kind) checkReference(target, kind, at);
      });
    };
    if (entity.type !== "organization") {
      const seen = new Map<string, string>();
      entity.organizationRefs.forEach((ref, index) => {
        const at = [...path, "organizationRefs", index];
        const role = seen.get(ref.organizationId);
        if (role)
          report(
            role === ref.role ? "duplicate-reference" : "conflicting-organization-role",
            at,
            `Repeated organization ${ref.organizationId}: choose one contextual role explicitly`,
          );
        else seen.set(ref.organizationId, ref.role);
        checkReference(ref.organizationId, "organization", at);
      });
    }
    if (entity.type === "article") {
      checkIds(entity.caseIds, "caseIds", "case");
      const seen = new Set<string>();
      entity.taxonomyRefs.forEach((ref, index) => {
        const at = [...path, "taxonomyRefs", index];
        if (seen.has(ref.termId))
          report("duplicate-reference", at, `Repeated taxonomy reference: ${ref.termId}`);
        seen.add(ref.termId);
        const term = terms.get(ref.termId);
        if (!term) report("missing-term", at, `Unknown taxonomy ID: ${ref.termId}`);
        else if (term.kind !== ref.kind)
          report("wrong-taxonomy-kind", at, `${ref.termId} is ${term.kind}, not ${ref.kind}`);
      });
    }
    if (entity.type === "article" || entity.type === "case")
      checkIds(entity.eventIds, "eventIds", "event");
    if (entity.type === "case") checkIds(entity.evidenceIds ?? [], "evidenceIds");
    checkIds(entity.mediaIds ?? [], "mediaIds");
    if (entity.publicUrl) {
      const entries = [
        { value: entity.publicUrl.canonicalPath, at: [...path, "publicUrl", "canonicalPath"] },
        ...(entity.publicUrl.legacyPaths ?? []).map((value, index) => ({
          value,
          at: [...path, "publicUrl", "legacyPaths", index],
        })),
      ];
      for (const entry of entries) {
        const owner = publicPaths.get(entry.value);
        if (owner)
          report(
            "duplicate-public-path",
            entry.at,
            `Path already claimed by ${owner}: ${entry.value}`,
          );
        else publicPaths.set(entry.value, id);
      }
    }
  }
  return diagnostics.length
    ? { valid: false, diagnostics }
    : { valid: true, snapshot, diagnostics: [] };
}
