import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import {
  articleSchema,
  caseSchema,
  eventSchema,
  organizationSchema,
  publicUrlSchema,
} from "../src/content/validation/archive.ts";
import { provenanceSchema, revisionCandidateSchema } from "../src/content/validation/revision.ts";
import { evaluatePublication } from "../src/content/domain/evaluate-publication.ts";
import { auditContentSnapshot } from "../src/content/validation/snapshot.ts";
import { article, caseEntry, event, organization, snapshot } from "./fixtures/archive.ts";

test("Organization profile can be absent, unclassified, current or historical explicitly", () => {
  assert.equal(organizationSchema.safeParse(organization()).success, true);
  for (const status of ["current", "historical"] as const)
    assert.equal(
      organizationSchema.safeParse({
        ...organization(),
        mmRelationship: { status, source: { system: "native" } },
      }).success,
      true,
    );
  assert.equal(
    organizationSchema.safeParse({ ...organization(), mmRelationship: { status: "unclassified" } })
      .success,
    true,
  );
  assert.equal(
    organizationSchema.safeParse({ ...organization(), isCurrent: false }).success,
    false,
  );
});
test("confirmed classification requires a source; unclassified cannot imply a relationship period", () => {
  assert.equal(
    organizationSchema.safeParse({ ...organization(), mmRelationship: { status: "historical" } })
      .success,
    false,
  );
  assert.equal(
    organizationSchema.safeParse({
      ...organization(),
      mmRelationship: { status: "unclassified", period: { start: "2015" } },
    }).success,
    false,
  );
});
test("relationship periods preserve supplied year/month/day precision without fabricating dates", () => {
  for (const start of ["2015", "2015-03", "2015-03-04"]) {
    const parsed = organizationSchema.parse({
      ...organization(),
      mmRelationship: { status: "historical", source: { system: "native" }, period: { start } },
    });
    assert.equal(
      parsed.mmRelationship?.status === "historical" && parsed.mmRelationship.period?.start,
      start,
    );
  }
});
test("relationship periods reject invalid dates, empty/reversed ranges and ended current classification", () => {
  for (const period of [
    {},
    { start: "2015-13" },
    { start: "2015-02-30" },
    { start: "2020", end: "2019-12-31" },
  ]) {
    assert.equal(
      organizationSchema.safeParse({
        ...organization(),
        mmRelationship: { status: "historical", source: { system: "native" }, period },
      }).success,
      false,
    );
  }
  assert.equal(
    organizationSchema.safeParse({
      ...organization(),
      mmRelationship: { status: "current", source: { system: "native" }, period: { end: "2020" } },
    }).success,
    false,
  );
  assert.equal(
    organizationSchema.safeParse({
      ...organization(),
      mmRelationship: {
        status: "historical",
        source: { system: "native" },
        period: { start: "2020-12", end: "2020" },
      },
    }).success,
    true,
  );
});
test("Article release/editorial share the same contract and support all undecided byline choices", () => {
  for (const kind of ["release", "editorial"] as const)
    for (const byline of [
      undefined,
      { kind: "none" },
      { kind: "person", name: "Test author" },
      { kind: "institution", name: "Test institution" },
    ]) {
      assert.equal(articleSchema.safeParse({ ...article(), kind, byline }).success, true);
    }
  assert.equal(articleSchema.safeParse({ ...article(), kind: "blog" }).success, false);
  assert.equal(
    articleSchema.safeParse({ ...article(), byline: { kind: "none", name: "Unexpected name" } })
      .success,
    false,
  );
});
test("Case accepts documentary evidence references without a challenge/solution/results form", () => {
  assert.equal(
    caseSchema.safeParse({ ...caseEntry(), evidenceIds: ["evidence-a"], mediaIds: ["asset-a"] })
      .success,
    true,
  );
  assert.equal(
    caseSchema.safeParse({ ...caseEntry(), challenge: "Premature body model" }).success,
    false,
  );
});
test("rich article body is deferred instead of introducing a second RichContent model", () => {
  assert.equal(
    articleSchema.safeParse({ ...article(), body: "<p>not an imported body</p>" }).success,
    false,
  );
});
test("Event requires an actual occurrence, not a category label", () => {
  const { occurrence, ...incomplete } = event();
  assert.equal(eventSchema.safeParse(incomplete).success, false);
  assert.equal(eventSchema.safeParse({ ...incomplete, category: "Eventos" }).success, false);
});
test("Event year, month and day precision are each valid independently of publication time", () => {
  const item = event();
  item.revision.authorization = {
    ...item.revision.identity,
    approvedAt: "2026-01-01T00:00:00Z",
    publishAt: "2026-02-01T00:00:00Z",
  };
  assert.equal(eventSchema.safeParse(item).success, true);
  assert.equal(
    eventSchema.safeParse({
      ...item,
      occurrence: { precision: "year", start: "2020", end: "2021" },
    }).success,
    true,
  );
  assert.equal(
    eventSchema.safeParse({ ...item, occurrence: { precision: "month", start: "2020-05" } })
      .success,
    true,
  );
});
// A prior "instant" + mandatory timezone EventOccurrence variant existed in
// this domain but had no product justification for MM's portfolio/archive
// use case (no scheduling, no registration) and risked manufacturing false
// precision on historical events whose exact date is not actually known —
// removed rather than kept dormant (see content/validation/archive.ts).
// v1 precision is year, month or day only; no exact time-of-day/timezone.
test("Event rejects malformed/reversed dates, mismatched precision widths, and the removed instant variant", () => {
  for (const occurrence of [
    { precision: "day", start: "2020-02-30" },
    { precision: "day", start: "2020-05-02", end: "2020-05-01" },
    { precision: "year", start: "2020", end: "2019" },
    { precision: "month", start: "2020-13" },
    { precision: "year", start: "2020-05" },
    { precision: "instant", start: "2020-05-01T12:00:00Z" },
    {
      precision: "instant",
      start: "2020-05-01T09:00:00-03:00",
      end: "2020-05-01T11:00:00Z",
      timezone: "America/Sao_Paulo",
    },
  ])
    assert.equal(eventSchema.safeParse({ ...event(), occurrence }).success, false);
});
test("public URL preserves root-level canonical paths independently from IDs and slugs", () => {
  const item = article();
  item.publicUrl = {
    canonicalPath: "/historical-wordpress-story/",
    slug: "a-different-editorial-slug",
    legacyPaths: ["/an-older-path/"],
  };
  assert.equal(articleSchema.parse(item).revision.identity.contentId, "article-a");
  item.publicUrl.canonicalPath = "/releases/new-path/";
  assert.equal(articleSchema.parse(item).revision.identity.contentId, "article-a");
});
test("URL boundary rejects absolute, protocol-relative, traversal, query and malformed encoded paths", () => {
  for (const canonicalPath of [
    "https://example.invalid/story",
    "//example.invalid/story",
    "story",
    "/../secret",
    "/%2e%2e/secret",
    "/a%2Fb/",
    "/a\\b/",
    "/story?q=1",
    "/story#part",
    "/bad%escape/",
    "/with space/",
  ]) {
    assert.equal(publicUrlSchema.safeParse({ canonicalPath }).success, false, canonicalPath);
  }
  assert.equal(publicUrlSchema.safeParse({ canonicalPath: "/mat%C3%A9ria/" }).success, true);
});
test("all entities compose the existing Slice 01 revision/provenance without another WordPress shape", () => {
  const provenance = {
    system: "wordpress" as const,
    sourceSite: "https://archive.example",
    sourceType: "post",
    sourceId: 42,
    originalUrl: "https://archive.example/story/",
    extractedAt: "2026-01-01T00:00:00Z",
  };
  assert.equal(provenanceSchema.safeParse(provenance).success, true);
  const entries = [organization(), article(), caseEntry(), event()];
  for (const item of entries) {
    item.revision.provenance = provenance;
    assert.equal(revisionCandidateSchema.safeParse(item.revision).success, true);
    assert.deepEqual(
      evaluatePublication({
        revision: item.revision,
        exposure: "standard",
        channel: "public",
        now: "2026-09-03T12:00:00Z",
      }),
      { outcome: "denied", reason: "unauthorized" },
    );
  }
});
test("entity boundary rejects approval borrowed from another revision", () => {
  const item = article();
  item.revision.authorization = {
    contentId: "article-a",
    revisionId: "older-revision",
    approvedAt: "2026-01-01T00:00:00Z",
    publishAt: "2026-01-02T00:00:00Z",
  };
  assert.equal(articleSchema.safeParse(item).success, false);
});
test("entities reject environment/presentation flags and duplicated inverse relationships", () => {
  for (const field of [
    "isSampleContent",
    "isPresentationContent",
    "channel",
    "exposure",
    "articleIds",
    "caseIds",
    "eventIds",
  ]) {
    assert.equal(organizationSchema.safeParse({ ...organization(), [field]: true }).success, false);
  }
  assert.equal(eventSchema.safeParse({ ...event(), articleIds: [] }).success, false);
  assert.equal(caseSchema.safeParse({ ...caseEntry(), articleIds: [] }).success, false);
});
test("historical Organization participates in explicit presentation without current-client or public approval", () => {
  const data = snapshot();
  const org = data.organizations[0]!;
  org.mmRelationship = {
    status: "historical",
    source: { system: "native" },
    period: { start: "2015" },
  };
  assert.equal(auditContentSnapshot(data).valid, true);
  for (const revision of [org.revision, data.cases[0]!.revision]) {
    const request = {
      revision,
      exposure: "presentation",
      channel: "presentation",
      now: "2026-09-03T12:00:00Z",
    };
    assert.equal(evaluatePublication(request).outcome, "allowed");
    assert.equal(evaluatePublication({ ...request, channel: "public" }).outcome, "denied");
    assert.equal(
      evaluatePublication({ ...request, exposure: "standard", channel: "public" }).outcome,
      "denied",
    );
  }
  assert.equal(org.mmRelationship.status, "historical");
  assert.equal(org.revision.authorization, undefined);
});
test("new content modules have no environment, framework, CMS or network dependencies", () => {
  const root = new URL("../src/content/", import.meta.url);
  for (const entry of readdirSync(root, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith(".ts")) continue;
    const source = readFileSync(resolve(entry.parentPath, entry.name), "utf8");
    assert.doesNotMatch(source, /import\.meta|process\.env|Date\.now\(|new Date\(\)|\bfetch\(/);
    for (const match of source.matchAll(/from\s+["']([^"']+)["']/g)) {
      assert.ok(match[1]!.startsWith(".") || match[1] === "zod");
      assert.doesNotMatch(match[1]!, /\/cms\/|react|vite|cloudflare|routes/);
    }
  }
});
