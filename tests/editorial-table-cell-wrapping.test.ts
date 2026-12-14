import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";

const css = readFileSync(new URL("../src/rendering/editorial-document/editorial-document.css", import.meta.url), "utf8");
const block = (selector: string) => {
  const start = css.indexOf(`${selector} {`);
  assert.ok(start >= 0, `missing rule ${selector}`);
  return css.slice(start, css.indexOf("}", start));
};

test("table cells opt out of .mm-document's overflow-wrap:anywhere so words are never split mid-word", () => {
  const cells = block(".mm-document .mm-table-scroll :is(td, th)");
  assert.match(cells, /overflow-wrap:\s*normal;/);
  assert.match(cells, /word-break:\s*normal;/);
});

test("the override is scoped to table cells: body text keeps overflow-wrap:anywhere and tables still scroll horizontally", () => {
  assert.match(block(".mm-document"), /overflow-wrap:\s*anywhere;/);
  assert.match(block(".mm-document .mm-table-scroll"), /overflow-x:\s*auto;/);
});
