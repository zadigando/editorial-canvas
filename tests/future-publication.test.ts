import assert from "node:assert/strict";
import { test } from "node:test";
import type { PublicationInput, Provenance } from "../src/content/domain/publication.ts";
import { evaluatePublication } from "../src/content/domain/evaluate-publication.ts";
import { publicationInputSchema } from "../src/content/validation/publication.ts";

const now = "2026-09-03T12:00:00Z";
const wordpress: Provenance = {
  system: "wordpress",
  sourceSite: "https://archive.example",
  sourceType: "post",
  sourceId: 123,
  originalUrl: "https://archive.example/historical-story/",
  originalPublishedAt: "2015-05-13T12:00:00Z",
  originalModifiedAt: "2016-04-07T12:00:00Z",
  extractedAt: "2026-09-02T12:00:00Z",
};
function input(authorized = true): PublicationInput {
  return {
    revision: {
      identity: { contentId: "content-1", revisionId: "revision-1" },
      provenance: { system: "native" },
      availability: "active",
      ...(authorized
        ? {
            authorization: {
              contentId: "content-1",
              revisionId: "revision-1",
              approvedAt: "2026-09-01T12:00:00Z",
              publishAt: "2026-09-02T12:00:00Z",
            },
          }
        : {}),
    },
    exposure: "standard",
    channel: "public",
    now,
  };
}
function outcome(request: unknown, expected: string) {
  assert.equal(evaluatePublication(request).outcome, expected);
}

test("01 approved and explicitly authorized public revision is allowed", () => {
  assert.deepEqual(evaluatePublication(input()), { outcome: "allowed", basis: "authorized" });
});
test("02 unapproved native revision is not public", () => {
  assert.deepEqual(evaluatePublication(input(false)), {
    outcome: "denied",
    reason: "unauthorized",
  });
});
test("03 legacy WordPress publication is not new-site approval", () => {
  const request = input(false);
  request.revision.provenance = wordpress;
  outcome(request, "denied");
});
test("04 WordPress origin with explicit new-site authorization can be public", () => {
  const request = input();
  request.revision.provenance = wordpress;
  outcome(request, "allowed");
});
test("05 explicit presentation channel shows selected real content without approval", () => {
  const request = input(false);
  request.channel = "presentation";
  request.exposure = "presentation";
  assert.deepEqual(evaluatePublication(request), { outcome: "allowed", basis: "presentation" });
  assert.equal(request.revision.authorization, undefined);
});
test("06 presentation selection does not grant public visibility, even if approved", () => {
  for (const approved of [false, true]) {
    const request = input(approved);
    request.exposure = "presentation";
    assert.deepEqual(evaluatePublication(request), {
      outcome: "denied",
      reason: "presentation-only",
    });
  }
});
test("07 fixtures require explicit development opt-in", () => {
  const request = input(false);
  request.exposure = "fixture";
  request.channel = "development";
  outcome(request, "denied");
  request.includeFixtures = false;
  outcome(request, "denied");
  request.includeFixtures = true;
  assert.deepEqual(evaluatePublication(request), { outcome: "allowed", basis: "fixture" });
});
test("08 fixtures stay denied in presentation even with opt-in", () => {
  const request = input(false);
  request.exposure = "fixture";
  request.channel = "presentation";
  request.includeFixtures = true;
  outcome(request, "denied");
});
test("09 fixtures stay denied in public even with opt-in", () => {
  const request = input(false);
  request.exposure = "fixture";
  request.includeFixtures = true;
  outcome(request, "denied");
});
test("10 publication is denied before, allowed exactly at and after injected time", () => {
  const request = input();
  request.revision.authorization!.publishAt = "2026-09-04T12:00:00Z";
  assert.deepEqual(evaluatePublication(request), { outcome: "denied", reason: "scheduled" });
  request.now = "2026-09-04T12:00:00Z";
  outcome(request, "allowed");
  request.now = "2026-09-04T12:00:01Z";
  outcome(request, "allowed");
});
test("11 withdrawal hides content in every channel including presentation", () => {
  for (const channel of ["development", "presentation", "public"] as const) {
    for (const exposure of ["standard", "presentation", "fixture"] as const) {
      const request = input(exposure !== "fixture");
      request.channel = channel;
      request.exposure = exposure;
      request.includeFixtures = true;
      request.revision.availability = "withdrawn";
      assert.deepEqual(evaluatePublication(request), { outcome: "denied", reason: "withdrawn" });
    }
  }
});
test("12 old historical and explicitly archived material can remain authorized/public", () => {
  const request = input();
  request.revision.provenance = wordpress;
  outcome(request, "allowed");
  request.revision.availability = "archived";
  outcome(request, "allowed");
  delete request.revision.authorization;
  outcome(request, "denied");
});
test("13 contradictory fixture/presentation and legacy flags are validation errors, never precedence", () => {
  outcome({ ...input(false), exposure: ["fixture", "presentation"] }, "invalid");
  outcome(
    { ...input(false), exposure: "fixture", isSampleContent: true, isPresentationContent: true },
    "invalid",
  );
  outcome({ ...input(false), exposure: "presentation", isSampleContent: true }, "invalid");
});
test("14 a new revision cannot inherit approval; the prior approved revision stays public", () => {
  const previous = input();
  const next = structuredClone(previous);
  next.revision.identity.revisionId = "revision-2";
  outcome(next, "invalid");
  delete next.revision.authorization;
  outcome(next, "denied");
  outcome(previous, "allowed");
  next.revision.authorization = { ...previous.revision.authorization!, revisionId: "revision-2" };
  outcome(next, "allowed");
});
test("authorization cannot be borrowed from a different content identity", () => {
  const request = input();
  request.revision.authorization!.contentId = "content-2";
  outcome(request, "invalid");
});
test("fixture plus public authorization is an impossible state", () => {
  outcome(
    { ...input(), exposure: "fixture", channel: "development", includeFixtures: true },
    "invalid",
  );
});
test("unknown channels, exposure values and editorial availability fail closed", () => {
  outcome({ ...input(), channel: "prod" }, "invalid");
  outcome({ ...input(), exposure: "anything" }, "invalid");
  const request = input();
  outcome({ ...request, revision: { ...request.revision, availability: "deleted" } }, "invalid");
});
test("native provenance cannot smuggle legacy fields or approvals", () => {
  const request = input(false);
  outcome(
    {
      ...request,
      revision: { ...request.revision, provenance: { system: "native", sourceId: 1 } },
    },
    "invalid",
  );
});
test("other external origins do not grant approval", () => {
  const request = input(false);
  request.revision.provenance = {
    system: "external",
    sourceSystem: "future-cms",
    sourceId: "external-id",
    extractedAt: "2026-09-02T12:00:00Z",
  };
  outcome(request, "denied");
});
test("content identity has no slug or URL dependency", () => {
  const request = input();
  assert.equal(publicationInputSchema.safeParse(request).success, true);
  request.revision.identity.contentId = "https://archive.example/a-slug";
  outcome(request, "invalid");
});
test("equivalent timezone offsets compare as instants, not strings", () => {
  const request = input();
  request.revision.authorization!.publishAt = "2026-09-03T09:00:00-03:00";
  outcome(request, "allowed");
  request.now = "2026-09-03T11:59:59Z";
  outcome(request, "denied");
});
test("approval in the future and publication before approval are rejected", () => {
  const request = input();
  request.revision.authorization!.approvedAt = "2026-09-04T12:00:00Z";
  request.revision.authorization!.publishAt = "2026-09-05T12:00:00Z";
  outcome(request, "invalid");
  request.revision.authorization!.approvedAt = "2026-09-03T12:00:00Z";
  request.revision.authorization!.publishAt = "2026-09-02T12:00:00Z";
  outcome(request, "invalid");
});
test("invalid clock values are rejected rather than falling back to system time", () => {
  for (const value of [
    undefined,
    "not-a-date",
    "2026-02-30T12:00:00Z",
    "2026-09-03",
    "2026-09-03T12:00:00",
  ]) {
    outcome({ ...input(), now: value }, "invalid");
  }
});
test("invalid publication and approval dates are rejected", () => {
  for (const field of ["approvedAt", "publishAt"] as const) {
    const request = input();
    request.revision.authorization![field] = "not-a-date";
    outcome(request, "invalid");
  }
});
test("malformed provenance identities, URLs and dates fail without throwing", () => {
  const patches = [
    { sourceId: 0 },
    { sourceId: -1 },
    { sourceId: 1.5 },
    { sourceId: "123" },
    { sourceType: "" },
    { originalUrl: "javascript:alert(1)" },
    { originalUrl: "broken" },
    { originalUrl: "https://different.example/story" },
    { sourceSite: "broken" },
    { extractedAt: "invalid" },
    { extractedAt: "2026-09-04T12:00:00Z" },
    { originalModifiedAt: "2026-09-03T12:00:00Z" },
    { originalPublishedAt: "2026-09-03T12:00:00Z" },
  ];
  for (const patch of patches) {
    const request = input(false);
    outcome(
      { ...request, revision: { ...request.revision, provenance: { ...wordpress, ...patch } } },
      "invalid",
    );
  }
});
test("malformed request is an explicit invalid decision", () => {
  for (const request of [null, undefined, {}, [], { ...input(), unexpected: true }])
    outcome(request, "invalid");
});
test("policy does not mutate inputs and is deterministic for the injected clock", () => {
  const request = input();
  const before = structuredClone(request);
  assert.deepEqual(evaluatePublication(request), evaluatePublication(request));
  assert.deepEqual(request, before);
});
test("development/presentation channels alone do not expose unapproved standard content", () => {
  for (const channel of ["development", "presentation"] as const)
    outcome({ ...input(false), channel }, "denied");
});
