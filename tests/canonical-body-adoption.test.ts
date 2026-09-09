import assert from "node:assert/strict";
import { test } from "node:test";
import { editorialDocumentSchema } from "../src/content/validation/document.ts";
import { loadCurrentCms } from "./helpers/current-cms.ts";

/**
 * Canonical Body Adoption — Phase 1 (Release/Post/Event only).
 *
 * Confirms the active local provider's Release/Post/Event bodies already
 * conform to the one canonical `editorialDocumentSchema` boundary, and that
 * this migration changed nothing observable: Home stream order, visibility
 * semantics, and Case's still-transitional RichContent body/sections.
 */

const { mocks } = loadCurrentCms("development");

test("every mock Release body validates against the canonical EditorialDocument schema", () => {
  for (const release of mocks.mockReleases)
    assert.equal(editorialDocumentSchema.safeParse(release.body).success, true);
});

test("every mock Post body validates against the canonical EditorialDocument schema", () => {
  for (const post of mocks.mockPosts)
    assert.equal(editorialDocumentSchema.safeParse(post.body).success, true);
});

test("every mock Event body validates against the canonical EditorialDocument schema", () => {
  for (const event of mocks.mockEvents)
    assert.equal(editorialDocumentSchema.safeParse(event.body).success, true);
});

test("every presentation-post body validates against the canonical EditorialDocument schema", () => {
  assert.equal(mocks.presentationPosts.length, 3);
  for (const post of mocks.presentationPosts)
    assert.equal(editorialDocumentSchema.safeParse(post.body).success, true);
});

// Exhaustive malformed-input rejection is already covered by
// tests/editorial-body.test.ts and the schema's own tests — this is a
// single representative smoke check confirming this file uses that exact
// same schema instance, not a reimplementation of that coverage.
test("a representative malformed EditorialDocument is rejected by the existing schema", () => {
  // Version 2 is now a legitimate document version (native media foundation),
  // so an unsupported future version replaces it as the "unknown version"
  // rejection example. See tests/native-media.test.ts for version-2 coverage.
  assert.equal(editorialDocumentSchema.safeParse({ version: 3, blocks: [] }).success, false);
  assert.equal(
    editorialDocumentSchema.safeParse({ version: 1, blocks: [{ type: "table" }] }).success,
    false,
  );
});

test("presentation Home stream remains exactly the same three entries, same order", async () => {
  const { cms } = loadCurrentCms("presentation");
  const stream = await cms.buildHomeStream();
  assert.deepEqual(
    Array.from(stream, (item) => item.id),
    [
      "post-presentation-zf-sdcv",
      "post-presentation-zf-premio-ab-2026",
      "post-presentation-foton-rede",
    ],
  );
});

test("presentation/public/sample visibility semantics are unchanged by the body migration", async () => {
  assert.equal((await loadCurrentCms("development").cms.getPosts()).length, 4);
  assert.equal((await loadCurrentCms("presentation").cms.getPosts()).length, 3);
  assert.equal((await loadCurrentCms("public").cms.getPosts()).length, 0);
});

test("CaseStudy retains its existing transitional RichContent body/sections in this phase", () => {
  assert.ok(mocks.mockCases.length > 0);
  for (const item of mocks.mockCases) {
    assert.ok(Array.isArray(item.body));
    if (item.results !== undefined) assert.ok(Array.isArray(item.results));
  }
});
