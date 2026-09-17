import assert from "node:assert/strict";
import { test } from "node:test";
import { withEphemeralLocalD1 } from "./helpers/local-d1.ts";
import { createEditorialServices } from "../src/server/editorial/runtime/services.ts";
import { runContactTelRepair } from "../tools/release-import/repair-tel-links-core.ts";
import type { EditorialDocument } from "../src/content/domain/document.ts";

const now = "2026-09-17T12:00:00Z";
const metadata = (title: string) => ({
  title,
  organizationRefs: [],
  caseIds: [],
  eventIds: [],
  taxonomyRefs: [],
});
const contactDocument = (phoneLine: string): EditorialDocument => ({
  version: 2,
  blocks: [
    { type: "paragraph", content: [{ type: "text", text: "Contatos de imprensa:" }] },
    { type: "paragraph", content: [{ type: "text", text: phoneLine }] },
  ],
});

test("dry-run reports missing content IDs without touching D1", async () => {
  const local = await withEphemeralLocalD1();
  try {
    const services = createEditorialServices(local.db);
    const result = await runContactTelRepair({
      services,
      targets: [{ sequence: 2, contentId: "release-import:does-not-exist" }],
      now,
      mode: "dry-run",
    });
    assert.deepEqual(result.items, [
      { sequence: 2, contentId: "release-import:does-not-exist", status: "missing" },
    ]);
  } finally {
    await local.close();
  }
});

test("dry-run reports would-change with the normalized href and never mutates the draft", async () => {
  const local = await withEphemeralLocalD1();
  try {
    const services = createEditorialServices(local.db);
    await services.drafts.create({
      contentId: "release-import:seq2",
      kind: "release",
      now,
      document: contactDocument("Tel: +55 11 90000-0000"),
      metadata: metadata("seq2"),
    });
    const before = await services.drafts.get("release-import:seq2");
    const result = await runContactTelRepair({
      services,
      targets: [{ sequence: 2, contentId: "release-import:seq2" }],
      now,
      mode: "dry-run",
    });
    assert.equal(result.items.length, 1);
    const item = result.items[0]!;
    assert.equal(item.status, "would-change");
    if (item.status !== "would-change") throw new Error("unreachable");
    assert.deepEqual(item.newHrefs, ["tel:+5511900000000"]);
    assert.equal(item.changedTelLines, 1);
    assert.equal(item.byteStructurallyEquivalentOtherwise, true);
    const after = await services.drafts.get("release-import:seq2");
    assert.deepEqual(after, before);
  } finally {
    await local.close();
  }
});

test("apply saves a new draft revision through optimistic concurrency; dry-run afterward sees no-change", async () => {
  const local = await withEphemeralLocalD1();
  try {
    const services = createEditorialServices(local.db);
    await services.drafts.create({
      contentId: "release-import:seq3",
      kind: "release",
      now,
      document: contactDocument("Tel: +55 21 90000-1111"),
      metadata: metadata("seq3"),
    });
    const applied = await runContactTelRepair({
      services,
      targets: [{ sequence: 3, contentId: "release-import:seq3" }],
      now,
      mode: "apply",
    });
    const item = applied.items[0]!;
    assert.equal(item.status, "changed");
    if (item.status !== "changed") throw new Error("unreachable");
    assert.deepEqual(item.newHrefs, ["tel:+5521900001111"]);
    const draft = await services.drafts.get("release-import:seq3");
    assert.equal(draft?.version, 2);
    const block = draft?.document.blocks[1];
    assert.ok(block && block.type === "paragraph");
    assert.deepEqual(block.content, [
      { type: "text", text: "Tel: " },
      {
        type: "link",
        href: "tel:+5521900001111",
        children: [{ type: "text", text: "+55 21 90000-1111" }],
      },
    ]);
    // Idempotent: a second pass (dry-run or apply) is now a no-op.
    const second = await runContactTelRepair({
      services,
      targets: [{ sequence: 3, contentId: "release-import:seq3" }],
      now,
      mode: "apply",
    });
    assert.equal(second.items[0]!.status, "no-change");
    const unchanged = await services.drafts.get("release-import:seq3");
    assert.equal(unchanged?.version, 2);
  } finally {
    await local.close();
  }
});

test("save-failed on a stale draft version does not stop the rest of the batch (items are independent)", async () => {
  const local = await withEphemeralLocalD1();
  try {
    const services = createEditorialServices(local.db);
    await services.drafts.create({
      contentId: "release-import:stale",
      kind: "release",
      now,
      document: contactDocument("Tel: +55 11 90000-0000"),
      metadata: metadata("stale"),
    });
    await services.drafts.create({
      contentId: "release-import:healthy",
      kind: "release",
      now,
      document: contactDocument("Tel: +55 31 90000-2222"),
      metadata: metadata("healthy"),
    });
    // A synthetic RepairServices.drafts.get simulates a concurrency race by
    // handing runContactTelRepair a version number one behind the real,
    // current draft — the real save() call underneath then genuinely
    // rejects the stale expectedVersion, proving the fail-closed contract
    // without depending on real wall-clock concurrency.
    const racyServices = {
      drafts: {
        get: async (contentId: string) => {
          const real = await services.drafts.get(contentId);
          return real && contentId === "release-import:stale"
            ? { ...real, version: real.version - 1 }
            : real;
        },
        save: services.drafts.save,
      },
    };
    const result = await runContactTelRepair({
      services: racyServices,
      targets: [
        { sequence: 1, contentId: "release-import:stale" },
        { sequence: 2, contentId: "release-import:healthy" },
      ],
      now,
      mode: "apply",
    });
    assert.equal(result.items[0]!.status, "save-failed");
    assert.equal(result.items[1]!.status, "changed");
    const healthy = await services.drafts.get("release-import:healthy");
    assert.equal(healthy?.version, 2);
  } finally {
    await local.close();
  }
});

test("ambiguous/invalid Tel lines are surfaced in the report without changing the document", async () => {
  const local = await withEphemeralLocalD1();
  try {
    const services = createEditorialServices(local.db);
    await services.drafts.create({
      contentId: "release-import:ambiguous",
      kind: "release",
      now,
      document: contactDocument("Tel: (11) 90000-0000"),
      metadata: metadata("ambiguous"),
    });
    const result = await runContactTelRepair({
      services,
      targets: [{ sequence: 4, contentId: "release-import:ambiguous" }],
      now,
      mode: "dry-run",
    });
    const item = result.items[0]!;
    assert.equal(item.status, "no-change");
    if (item.status !== "no-change") throw new Error("unreachable");
    assert.equal(item.invalidTelLines.length, 1);
    assert.match(item.invalidTelLines[0]!.reason, /does not match/);
  } finally {
    await local.close();
  }
});
