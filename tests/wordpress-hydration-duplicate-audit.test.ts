import assert from "node:assert/strict";
import { test } from "node:test";
import { findDuplicateGroups, type DuplicateAuditDocument } from "../tools/wordpress-hydration/duplicate-audit.ts";

function doc(overrides: Partial<DuplicateAuditDocument>): DuplicateAuditDocument {
  return { contentId: "wp-post:1", wordpressPostId: 1, title: "Título", date: "2020-01-01", renderedHtml: "<p>Texto</p>", ...overrides };
}

test("exact byte-identical rendered_html is reported as EXACT_HTML, the strongest category", () => {
  const groups = findDuplicateGroups([
    doc({ contentId: "wp-post:1", wordpressPostId: 1, renderedHtml: "<p>Mesmo conteúdo.</p>" }),
    doc({ contentId: "wp-post:2", wordpressPostId: 2, date: "2020-01-02", renderedHtml: "<p>Mesmo conteúdo.</p>" }),
  ]);
  assert.equal(groups.length, 1);
  assert.equal(groups[0]!.kind, "EXACT_HTML");
  assert.deepEqual(groups[0]!.members.map((m) => m.contentId).sort(), ["wp-post:1", "wp-post:2"]);
});

test("same title+date but different HTML is reported as the weaker TITLE_AND_DATE category, never conflated with EXACT_HTML", () => {
  const groups = findDuplicateGroups([
    doc({ contentId: "wp-post:11323", wordpressPostId: 11323, title: "ZF conclui a aquisição da TRW Automotive", date: "2015-05-15", renderedHtml: "<p>Versão A com bullets quebrados.</p>" }),
    doc({ contentId: "wp-post:11332", wordpressPostId: 11332, title: "ZF conclui a aquisição da TRW Automotive", date: "2015-05-15", renderedHtml: "<p>Versão B com formatação correta.</p>" }),
  ]);
  assert.equal(groups.length, 1);
  assert.equal(groups[0]!.kind, "TITLE_AND_DATE");
});

test("no duplicate groups reported when title, date, or content genuinely differ", () => {
  const groups = findDuplicateGroups([
    doc({ contentId: "wp-post:1", title: "Título A", date: "2020-01-01", renderedHtml: "<p>A</p>" }),
    doc({ contentId: "wp-post:2", title: "Título B", date: "2020-01-02", renderedHtml: "<p>B</p>" }),
  ]);
  assert.equal(groups.length, 0);
});

test("does not use fuzzy title similarity: near-identical but non-exact titles are never grouped", () => {
  const groups = findDuplicateGroups([
    doc({ contentId: "wp-post:1", title: "ZF conclui a aquisição da TRW Automotive", date: "2015-05-15", renderedHtml: "<p>A</p>" }),
    doc({ contentId: "wp-post:2", title: "ZF conclui aquisição da TRW Automotive", date: "2015-05-15", renderedHtml: "<p>B</p>" }),
  ]);
  assert.equal(groups.length, 0, "one word missing is a different exact string — not grouped without fuzzy matching");
});

test("a group already proven EXACT_HTML is never also reported as TITLE_AND_DATE (no double-reporting of the same pair)", () => {
  const groups = findDuplicateGroups([
    doc({ contentId: "wp-post:1", title: "Mesmo Título", date: "2020-01-01", renderedHtml: "<p>Idêntico</p>" }),
    doc({ contentId: "wp-post:2", title: "Mesmo Título", date: "2020-01-01", renderedHtml: "<p>Idêntico</p>" }),
  ]);
  assert.equal(groups.length, 1);
  assert.equal(groups[0]!.kind, "EXACT_HTML");
});

test("this is a review-only audit: it returns data, it never merges/deletes/mutates anything", () => {
  const documents = [
    doc({ contentId: "wp-post:1", renderedHtml: "<p>x</p>" }),
    doc({ contentId: "wp-post:2", renderedHtml: "<p>x</p>" }),
  ];
  const frozen = JSON.parse(JSON.stringify(documents));
  findDuplicateGroups(documents);
  assert.deepEqual(documents, frozen, "input documents are never mutated by the audit");
});
