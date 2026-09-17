import assert from "node:assert/strict";
import { test } from "node:test";
import { applyContactTelLinks } from "../tools/release-import/contact-tel-links.ts";
import type { EditorialBlock, EditorialDocument } from "../src/content/domain/document.ts";

function textPara(text: string): EditorialBlock {
  return { type: "paragraph", content: [{ type: "text", text }] };
}
function doc(...blocks: EditorialBlock[]): EditorialDocument {
  return { version: 1, blocks };
}

test("06 converts 'Tel: <phone>' into unchanged visible text plus a tel: link on only the number", () => {
  const input = doc(textPara("Contatos de imprensa:"), textPara("Tel: +55 11 90000-0000"));
  const result = applyContactTelLinks(input);
  assert.equal(result.changed, true);
  const block = result.document.blocks[1];
  assert.ok(block && block.type === "paragraph");
  assert.deepEqual(block.content, [
    { type: "text", text: "Tel: " },
    {
      type: "link",
      href: "tel:+5511900000000",
      children: [{ type: "text", text: "+55 11 90000-0000" }],
    },
  ]);
  // Unrelated paragraph is untouched.
  assert.deepEqual(result.document.blocks[0], input.blocks[0]);
  // Visible text is byte-identical to the original.
  function visibleText(inline: EditorialDocument["blocks"][number]): string {
    if (inline.type !== "paragraph") return "";
    const flatten = (inlines: (typeof inline.content)[number][]): string =>
      inlines
        .map((i) =>
          i.type === "text" ? i.text : i.type === "line-break" ? "\n" : flatten(i.children),
        )
        .join("");
    return flatten(inline.content);
  }
  assert.equal(visibleText(result.document.blocks[1]!), "Tel: +55 11 90000-0000");
});

test("07 multiple representative Brazilian numbers normalize correctly", () => {
  const cases: [string, string][] = [
    ["Tel: +55 11 90000-0000", "tel:+5511900000000"],
    ["Tel: +55 21 90000-1111", "tel:+5521900001111"],
    ["Tel: +55 31 90000-2222", "tel:+5531900002222"],
  ];
  for (const [line, expectedHref] of cases) {
    const result = applyContactTelLinks(doc(textPara(line)));
    const block = result.document.blocks[0];
    assert.ok(block && block.type === "paragraph");
    const link = block.content.find((i) => i.type === "link");
    assert.ok(link && link.type === "link", line);
    assert.equal(link.href, expectedHref, line);
  }
});

test("08 unrelated numbers in ordinary article prose remain plain text", () => {
  const input = doc(
    textPara(
      "Em 2027, a empresa vendeu +5.000 unidades, um crescimento de +15% frente ao ano anterior.",
    ),
    textPara("A meta para o próximo ano é de 5.511.900.000.000 unidades produzidas."),
  );
  const result = applyContactTelLinks(input);
  assert.equal(result.changed, false);
  assert.deepEqual(result.document, input);
  assert.equal(result.report.length, 0);
});

test("09 mailto links remain unchanged by the transform", () => {
  const input = doc({
    type: "paragraph",
    content: [
      { type: "text", text: "Fulano de Tal - " },
      {
        type: "link",
        href: "mailto:fulano@example.com",
        children: [{ type: "text", text: "fulano@example.com" }],
      },
    ],
  });
  const result = applyContactTelLinks(input);
  assert.equal(result.changed, false);
  assert.deepEqual(result.document, input);
  assert.equal(result.report.length, 0);
});

test("10 already-linked tel lines are left unchanged and not re-reported as a change", () => {
  const input = doc({
    type: "paragraph",
    content: [
      { type: "text", text: "Tel: " },
      {
        type: "link",
        href: "tel:+5511900000000",
        children: [{ type: "text", text: "+55 11 90000-0000" }],
      },
    ],
  });
  const result = applyContactTelLinks(input);
  assert.equal(result.changed, false);
  assert.deepEqual(result.document, input);
  assert.equal(result.report.length, 1);
  assert.deepEqual(result.report[0]!.outcome, { status: "already-linked" });
});

test("11 invalid/ambiguous Tel lines remain unchanged and are reported", () => {
  const cases = [
    "Tel: +55 11 90000-0000 e +55 21 90000-1111", // two numbers
    "Tel: (11) 90000-0000", // national format only, no leading +
    "Tel:", // nothing after the prefix
    "Tel: +000000", // fails the E.164 policy after stripping separators
  ];
  for (const line of cases) {
    const input = doc(textPara(line));
    const result = applyContactTelLinks(input);
    assert.equal(result.changed, false, line);
    assert.deepEqual(result.document, input, line);
  }
  // Every "Tel:"-prefixed line is reported with an "invalid" outcome and a
  // reason when it fails to cleanly parse — including a line with no "+" at
  // all, so a human reviewing the dry-run report never has to guess which
  // contact lines still need manual attention.
  const reported = applyContactTelLinks(
    doc(textPara(cases[0]!), textPara(cases[1]!), textPara(cases[2]!), textPara(cases[3]!)),
  );
  assert.equal(reported.report.length, 4);
  assert.ok(reported.report.every((r) => r.outcome.status === "invalid"));
  // A paragraph that doesn't start with "Tel:" at all is never a candidate.
  const unrelated = applyContactTelLinks(doc(textPara("Contatos de imprensa:")));
  assert.equal(unrelated.report.length, 0);
});

test("12 the transform is idempotent: running it twice yields the same document", () => {
  const input = doc(
    textPara("Contatos de imprensa:"),
    textPara("Tel: +55 11 90000-0000"),
    textPara("Tel: +55 21 90000-1111"),
  );
  const once = applyContactTelLinks(input);
  const twice = applyContactTelLinks(once.document);
  assert.deepEqual(twice.document, once.document);
  assert.equal(twice.changed, false);
  assert.ok(twice.report.every((r) => r.outcome.status === "already-linked"));
});

test("13 non-target fields (title/summary/byline/cover/references) are never part of the transform's surface", () => {
  const input = doc(textPara("Tel: +55 11 90000-0000"));
  const result = applyContactTelLinks(input);
  // The transform's own contract operates on EditorialDocument alone — it
  // has no parameter and no output field for title/summary/byline/cover/
  // organizationRefs/caseIds/eventIds/taxonomyRefs, so there is no surface
  // through which any of those could be touched.
  assert.deepEqual(Object.keys(result).sort(), ["changed", "document", "report"]);
  assert.equal(result.document.version, input.version);
});
