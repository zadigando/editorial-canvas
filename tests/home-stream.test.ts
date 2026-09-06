import assert from "node:assert/strict";
import { test } from "node:test";
import type { EntryKind, StreamItem } from "../src/cms/types.ts";
import { loadCurrentCms } from "./helpers/current-cms.ts";

// sortStream/streamItemKey are pure and don't read import.meta.env, but
// home-stream.ts's own (extensionless, Vite-resolved) sibling import chain
// can only be executed through the same real-source VM loader every other
// CMS test here uses — a plain native ESM import of this file would fail
// to resolve that chain outside Vite. Channel is irrelevant for these calls.
const { cms } = loadCurrentCms("development");
const { sortStream, streamItemKey } = cms;

function item(overrides: Partial<StreamItem> & Pick<StreamItem, "id" | "kind">): StreamItem {
  return {
    title: overrides.id,
    href: `/${overrides.kind}/${overrides.id}`,
    variant: "standard",
    order: 0,
    ...overrides,
  };
}

test("sortStream: identical input produces identical ordered stream", () => {
  const input = [
    item({ id: "b", kind: "post", order: 2, date: "2026-01-01" }),
    item({ id: "a", kind: "case", order: 1, date: "2026-02-01" }),
    item({ id: "c", kind: "release", order: 1, date: "2026-03-01" }),
  ];
  const first = sortStream([...input]).map((i) => i.id);
  const second = sortStream([...input]).map((i) => i.id);
  assert.deepEqual(first, second);
  assert.deepEqual(first, ["c", "a", "b"]);
});

test("sortStream: input/provider ordering does not affect output when order+date tie", () => {
  const tied = [
    item({ id: "x", kind: "post", order: 5, date: "2026-05-01" }),
    item({ id: "y", kind: "case", order: 5, date: "2026-05-01" }),
    item({ id: "z", kind: "release", order: 5, date: "2026-05-01" }),
  ];
  const forward = sortStream([...tied]).map((i) => i.id);
  const reversed = sortStream([...tied].reverse()).map((i) => i.id);
  const shuffled = sortStream([tied[1]!, tied[2]!, tied[0]!]).map((i) => i.id);
  assert.deepEqual(forward, reversed);
  assert.deepEqual(forward, shuffled);
});

test("sortStream: explicit kind tiebreak order (case, release, event, post) is respected", () => {
  const sameOrderAndDate = (["post", "event", "release", "case"] as EntryKind[]).map((kind) =>
    item({ id: kind, kind, order: 1, date: "2026-01-01" }),
  );
  const result = sortStream(sameOrderAndDate).map((i) => i.kind);
  assert.deepEqual(result, ["case", "release", "event", "post"]);
});

test("sortStream: same kind + same order + same date resolves by id ascending", () => {
  const tied = [
    item({ id: "release-c", kind: "release", order: 3, date: "2026-04-01" }),
    item({ id: "release-a", kind: "release", order: 3, date: "2026-04-01" }),
    item({ id: "release-b", kind: "release", order: 3, date: "2026-04-01" }),
  ];
  const result = sortStream(tied).map((i) => i.id);
  assert.deepEqual(result, ["release-a", "release-b", "release-c"]);
});

test("streamItemKey: same raw id, different kind, produces distinct render keys", () => {
  const a = streamItemKey({ id: "shared-id", kind: "case" });
  const b = streamItemKey({ id: "shared-id", kind: "post" });
  assert.notEqual(a, b);
  assert.equal(a, "case:shared-id");
  assert.equal(b, "post:shared-id");
});

test("streamItemKey: same id and kind produce the same key (stable identity)", () => {
  const a = streamItemKey({ id: "release-exemplo-1", kind: "release" });
  const b = streamItemKey({ id: "release-exemplo-1", kind: "release" });
  assert.equal(a, b);
});

test("CURRENT: presentation Home stream ordering is exactly unchanged", async () => {
  const { cms } = loadCurrentCms("presentation");
  const stream = await cms.buildHomeStream();
  // Array.from (not .map directly) normalizes away the VM sandbox's separate
  // realm/Array constructor — deepEqual on a raw cross-realm array otherwise
  // fails as "same structure but not reference-equal" despite identical content.
  assert.deepEqual(
    Array.from(stream, (i) => i.id),
    [
      "post-presentation-zf-sdcv",
      "post-presentation-zf-premio-ab-2026",
      "post-presentation-foton-rede",
    ],
  );
  assert.deepEqual(
    Array.from(stream, (i) => i.kind),
    ["post", "post", "post"],
  );
});

test("CURRENT: public Home stream visibility is unaffected by the ordering/key change", async () => {
  const { cms } = loadCurrentCms("public");
  assert.equal((await cms.buildHomeStream()).length, 0);
});
