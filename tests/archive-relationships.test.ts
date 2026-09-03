import assert from "node:assert/strict";
import { test } from "node:test";
import { buildRelationshipIndex } from "../src/content/relationships.ts";
import {
  auditContentSnapshot,
  type IntegrityDiagnostic,
} from "../src/content/validation/snapshot.ts";
import { organizationReferenceSchema } from "../src/content/validation/archive.ts";
import { snapshot } from "./fixtures/archive.ts";

function index(data: unknown = snapshot()) {
  const result = buildRelationshipIndex(data);
  assert.equal(result.valid, true, JSON.stringify(result.diagnostics));
  if (!result.valid) throw new Error("Invalid test snapshot");
  return result.index;
}
const ids = (items: { revision: { identity: { contentId: string } } }[] | null) =>
  items?.map((item) => item.revision.identity.contentId);
function diagnostic(input: unknown, code: IntegrityDiagnostic["code"]) {
  const result = auditContentSnapshot(input);
  assert.equal(result.valid, false);
  assert.ok(
    result.diagnostics.some((item) => item.code === code),
    JSON.stringify(result.diagnostics),
  );
  return result.diagnostics;
}

test("A one Article references multiple Organizations", () => {
  const queries = index();
  assert.deepEqual(ids(queries.articlesForOrganization("org-a")), ["article-a", "article-b"]);
  assert.deepEqual(ids(queries.articlesForOrganization("org-b")), ["article-a"]);
});
test("B multiple Articles reference one Organization in input order", () => {
  const data = snapshot();
  data.articles.reverse();
  assert.deepEqual(ids(index(data).articlesForOrganization("org-a")), ["article-b", "article-a"]);
});
test("C one Case references multiple Organizations", () => {
  const queries = index();
  assert.deepEqual(ids(queries.casesForOrganization("org-a")), ["case-a"]);
  assert.deepEqual(ids(queries.casesForOrganization("org-b")), ["case-a"]);
});
test("D Article to Case derives articlesForCase", () => {
  assert.deepEqual(ids(index().articlesForCase("case-a")), ["article-a"]);
});
test("E Article to Event derives articlesForEvent", () => {
  assert.deepEqual(ids(index().articlesForEvent("event-a")), ["article-a"]);
});
test("F Case to Event derives casesForEvent", () => {
  assert.deepEqual(ids(index().casesForEvent("event-a")), ["case-a"]);
});
test("G inverse organization navigation is derived without inverse fields", () => {
  const data = snapshot();
  const queries = index(data);
  assert.deepEqual(ids(queries.eventsForOrganization("org-a")), ["event-a"]);
  assert.deepEqual(Object.keys(data.organizations[0]!).sort(), ["name", "revision", "type"]);
  const related = queries.relatedContentForOrganization("org-a")!;
  assert.deepEqual(ids(related.articles), ["article-a", "article-b"]);
  assert.deepEqual(ids(related.cases), ["case-a"]);
  assert.deepEqual(ids(related.events), ["event-a"]);
});
test("H missing Organization produces a diagnostic with source path", () => {
  const data = snapshot();
  data.articles[0]!.organizationRefs[0]!.organizationId = "missing-org";
  const errors = diagnostic(data, "missing-organization");
  assert.deepEqual(errors.find((item) => item.code === "missing-organization")!.path, [
    "articles",
    0,
    "organizationRefs",
    0,
  ]);
});
test("I missing Case produces a diagnostic", () => {
  const data = snapshot();
  data.articles[0]!.caseIds = ["missing-case"];
  diagnostic(data, "missing-case");
});
test("J missing Event produces diagnostics on Article and Case independently", () => {
  const data = snapshot();
  data.articles[0]!.eventIds = ["missing-event"];
  data.cases[0]!.eventIds = ["another-missing-event"];
  assert.equal(
    diagnostic(data, "missing-event").filter((item) => item.code === "missing-event").length,
    2,
  );
});
test("K duplicate relation is reported, not silently deduplicated", () => {
  const data = snapshot();
  data.articles[0]!.caseIds.push("case-a");
  const before = structuredClone(data);
  diagnostic(data, "duplicate-reference");
  const result = buildRelationshipIndex(data);
  assert.equal(result.valid, false);
  assert.equal("index" in result, false);
  assert.deepEqual(data, before);
});
test("L unknown organization role fails validation", () => {
  assert.equal(
    organizationReferenceSchema.safeParse({ organizationId: "org-a", role: "customer" }).success,
    false,
  );
  const data = snapshot();
  const malformed = {
    ...data,
    articles: [
      { ...data.articles[0], organizationRefs: [{ organizationId: "org-a", role: "customer" }] },
    ],
  };
  diagnostic(malformed, "invalid-entity");
});
test("M historical classification never becomes current through relationships or queries", () => {
  const data = snapshot();
  data.organizations[0]!.mmRelationship = { status: "historical", source: { system: "native" } };
  index(data).relatedContentForOrganization("org-a");
  assert.equal(data.organizations[0]!.mmRelationship.status, "historical");
});
test("N mentioned organization does not acquire an MM relationship profile", () => {
  const data = snapshot();
  const result = auditContentSnapshot(data);
  assert.ok(result.valid);
  assert.equal(result.snapshot.organizations[1]!.mmRelationship, undefined);
  assert.equal(
    index(data).articlesForOrganization("org-b")![0]!.organizationRefs[1]!.role,
    "mentioned",
  );
});
test("O duplicate legacy category labels do not create/merge Organizations or Events", () => {
  const data = snapshot();
  data.terms = [
    { id: "legacy-category-1", kind: "tag", label: "ZF" },
    { id: "legacy-category-2", kind: "tag", label: "ZF" },
    { id: "legacy-category-3", kind: "topic", label: "Eventos" },
  ];
  data.articles[0]!.taxonomyRefs = data.terms.map((term) => ({ termId: term.id, kind: term.kind }));
  const result = auditContentSnapshot(data);
  assert.ok(result.valid);
  assert.equal(result.snapshot.organizations.length, 3);
  assert.equal(result.snapshot.events.length, 1);
  assert.deepEqual(result.snapshot.organizations, data.organizations);
  assert.equal(index(data).articlesForOrganization("ZF"), null);
});
test("all three roles are explicit and independent of organization classification", () => {
  for (const role of ["operation-client", "mentioned", "partner"])
    assert.equal(
      organizationReferenceSchema.safeParse({ organizationId: "org-a", role }).success,
      true,
    );
});
test("duplicate organization-role pair and conflicting roles are distinct diagnostics", () => {
  const data = snapshot();
  data.articles[0]!.organizationRefs.push({ organizationId: "org-a", role: "operation-client" });
  diagnostic(data, "duplicate-reference");
  data.articles[0]!.organizationRefs[2]!.role = "mentioned";
  diagnostic(data, "conflicting-organization-role");
});
test("duplicate content ID within a collection is rejected", () => {
  const data = snapshot();
  data.articles.push(structuredClone(data.articles[0]!));
  diagnostic(data, "duplicate-entity-id");
});
test("content IDs are unique across entity types and selected revisions", () => {
  const data = snapshot();
  data.articles[0]!.revision.identity.contentId = "case-a";
  diagnostic(data, "duplicate-entity-id");
  const revisionCopy = snapshot();
  const next = structuredClone(revisionCopy.articles[0]!);
  next.revision.identity.revisionId = "r2";
  revisionCopy.articles.push(next);
  diagnostic(revisionCopy, "duplicate-entity-id");
});
test("self-references are diagnosed even when the requested target type differs", () => {
  const data = snapshot();
  data.articles[0]!.caseIds = ["article-a"];
  diagnostic(data, "self-reference");
  data.events[0]!.organizationRefs = [{ organizationId: "event-a", role: "partner" }];
  assert.equal(
    diagnostic(data, "self-reference").filter((item) => item.code === "self-reference").length,
    2,
  );
});
test("existing ID of the wrong entity type is not accepted as a relation", () => {
  const data = snapshot();
  data.articles[0]!.caseIds = ["event-a"];
  diagnostic(data, "wrong-reference-type");
});
test("Article malformed relation IDs produce validation diagnostics", () => {
  const data = snapshot();
  const errors = diagnostic(
    {
      ...data,
      articles: [{ ...data.articles[0], caseIds: ["", 42, "https://example.invalid/case"] }],
    },
    "invalid-entity",
  );
  assert.equal(errors.filter((item) => item.code === "invalid-entity").length, 3);
});
test("audit accumulates independent failures without returning a repaired snapshot", () => {
  const data = snapshot();
  data.articles[0]!.caseIds = ["missing-case"];
  data.articles[0]!.eventIds = ["missing-event"];
  data.cases[0]!.organizationRefs = [{ organizationId: "missing-org", role: "partner" }];
  const result = auditContentSnapshot(data);
  assert.equal(result.valid, false);
  assert.deepEqual(result.diagnostics.map((item) => item.code).sort(), [
    "missing-case",
    "missing-event",
    "missing-organization",
  ]);
  assert.equal("snapshot" in result, false);
});
test("malformed rows do not prevent auditing other rows", () => {
  const data = snapshot();
  data.cases[0]!.eventIds = ["missing-event"];
  const result = auditContentSnapshot({ ...data, articles: [null] });
  assert.equal(result.valid, false);
  assert.deepEqual(result.diagnostics.map((item) => item.code).sort(), [
    "invalid-entity",
    "missing-event",
  ]);
});
test("invalid snapshot containers and unknown collections are reported", () => {
  for (const input of [
    null,
    {},
    { ...snapshot(), events: "wrong" },
    { ...snapshot(), unknown: [] },
  ])
    diagnostic(input, "invalid-snapshot");
});
test("taxonomy identities, kinds and uniqueness are audited separately from organizations", () => {
  const data = snapshot();
  data.articles[0]!.taxonomyRefs = [
    { termId: "sector-a", kind: "tag" },
    { termId: "missing-term", kind: "topic" },
  ];
  diagnostic(data, "wrong-taxonomy-kind");
  diagnostic(data, "missing-term");
  data.terms.push(structuredClone(data.terms[0]!));
  diagnostic(data, "duplicate-term-id");
});
test("duplicate taxonomy, event, evidence and media references are reported", () => {
  const data = snapshot();
  data.articles[0]!.taxonomyRefs = [
    { termId: "sector-a", kind: "sector" },
    { termId: "sector-a", kind: "sector" },
  ];
  data.cases[0]!.eventIds.push("event-a");
  data.cases[0]!.evidenceIds = ["evidence-a", "evidence-a"];
  data.events[0]!.mediaIds = ["media-a", "media-a"];
  assert.equal(
    diagnostic(data, "duplicate-reference").filter((item) => item.code === "duplicate-reference")
      .length,
    4,
  );
});
test("canonical and legacy path collisions are reported without implementing redirects", () => {
  const data = snapshot();
  data.articles[0]!.publicUrl = { canonicalPath: "/legacy/", legacyPaths: ["/other/"] };
  data.cases[0]!.publicUrl = { canonicalPath: "/other/" };
  diagnostic(data, "duplicate-public-path");
  data.cases[0]!.publicUrl = { canonicalPath: "/case/", legacyPaths: ["/case/"] };
  diagnostic(data, "duplicate-public-path");
});
test("unknown query anchor returns null, existing unrelated anchor returns an empty collection", () => {
  const queries = index();
  for (const method of [
    queries.articlesForOrganization,
    queries.casesForOrganization,
    queries.eventsForOrganization,
    queries.articlesForCase,
    queries.articlesForEvent,
    queries.casesForEvent,
    queries.relatedContentForOrganization,
  ])
    assert.equal(method("missing"), null);
  assert.deepEqual(queries.articlesForOrganization("org-unrelated"), []);
  assert.deepEqual(queries.relatedContentForOrganization("org-unrelated"), {
    articles: [],
    cases: [],
    events: [],
  });
});
test("index is detached from caller mutations and returns independent query results", () => {
  const data = snapshot();
  const queries = index(data);
  data.articles[0]!.title = "Changed outside index";
  data.articles[0]!.organizationRefs.splice(0);
  const result = queries.articlesForOrganization("org-a")!;
  result[0]!.title = "Changed query result";
  result.splice(1);
  assert.equal(queries.articlesForOrganization("org-a")!.length, 2);
  assert.equal(queries.articlesForOrganization("org-a")![0]!.title, "Test article");
});
test("structural query does not grant publication or hide draft data implicitly", () => {
  const data = snapshot();
  data.articles[0]!.revision.availability = "withdrawn";
  assert.equal(index(data).articlesForOrganization("org-a")!.length, 2);
  assert.equal(data.articles[0]!.revision.authorization, undefined);
});
