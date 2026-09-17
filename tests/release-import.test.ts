import assert from "node:assert/strict";
import { readFileSync, readdirSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  sourceBundleSchema,
  type SourceBundle,
  type SourceMessage,
} from "../tools/release-import/contracts.ts";
import {
  loadSourceBundle,
  SourceBundleError,
  pressManagerImageUrls,
} from "../tools/release-import/source.ts";
import { parsePressRelease } from "../tools/release-import/parse-pressmanager.ts";
import { buildEditorialDocument, textToInlines } from "../tools/release-import/build-document.ts";
import {
  buildDryRunItems,
  buildDryRunItem,
  unavailableDuplicateLookup,
  type DuplicateLookup,
} from "../tools/release-import/build-plan.ts";
import { computeTotals } from "../tools/release-import/report.ts";
import {
  compareToGoldStandard,
  deriveMappingState,
  evaluateCoverEvidence,
  type GoldStandardActual,
} from "../tools/release-import/compare-gold.ts";
import {
  cmsSnapshotSchema,
  loadCmsSnapshot,
  findGoldStandardInSnapshot,
  snapshotDuplicateLookup,
  toGoldStandardActual,
  CmsSnapshotError,
  type CmsSnapshot,
} from "../tools/release-import/cms-snapshot.ts";
import {
  validateBatchContract,
  MM_EDITORIAL_SEPT_2026_BATCH,
} from "../tools/release-import/batch-contract.ts";
import { editorialDocumentSchema } from "../src/content/validation/document.ts";
import type { EditorialDocument } from "../src/content/domain/document.ts";

const source = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

// ---------------------------------------------------------------------------
// Synthetic fixtures ONLY — never a trimmed real Release/body/CMS row. Every
// subject, company name, contact, quote, image URL and CMS snapshot row
// below is invented for this test file; none of it originates from the real
// supplied bundle or a real client-review CMS export.
// ---------------------------------------------------------------------------

function makeMessage(overrides: Partial<SourceMessage> & { sequence: number }): SourceMessage {
  return {
    gmailMessageId: `synthetic-${overrides.sequence}`,
    receivedAt: "2026-01-01T00:00:00.000Z",
    subject: `Empresa Exemplo anuncia novidade número ${overrides.sequence}`,
    body: "Corpo de teste sintético com uma frase qualquer.",
    ...overrides,
  };
}

function makeBundle(messages: SourceMessage[]): SourceBundle {
  return {
    schemaVersion: 1,
    source: {
      provider: "gmail",
      sender: "exemplo@mmeditorial.com.br",
      ordering: "explicit-sequence",
    },
    messages,
  };
}

const ZF_STYLE_BODY = `PRESSE-INFORMATION

PRESS RELEASE

10/01/2026

Empresa Exemplo anuncia novidade número 1

- Primeiro destaque em formato de marcador

- Segundo destaque em formato de marcador

Cidade Exemplo. A Empresa Exemplo anunciou hoje uma novidade de teste para validar o conversor determinístico deste importador.

Seção de Teste

Um parágrafo dentro de uma seção nomeada, usado apenas para validar que uma linha curta sem pontuação final ainda vira parágrafo.

Contatos de imprensa:

Empresa Exemplo

Fulano de Tal - fulano@example.com

Tel: +55 11 90000-0000

Imagens relacionadas

Foto de teste mostrando o produto em uso real durante o evento

Empresa Exemplo

[baixar em alta resolução](https://imagens.pressmanager.net/download?foto_id=1&release_id=1&did=1&envio_id=1&hash=abc)

Segunda foto de teste mostrando bastidores do lançamento do produto

Empresa Exemplo

[baixar em alta resolução](https://imagens.pressmanager.net/download?foto_id=2&release_id=1&did=1&envio_id=1&hash=abc)

Sobre a Empresa Exemplo

A Empresa Exemplo é uma companhia fictícia criada apenas para fins de teste automatizado deste conversor.

Para mais informações, visite: [www.example.com](http://www.example.com/)

Caso não queira receber mais conteúdos [cancele aqui sua inscrição](https://unsubscribe.pressmanager.net/unsubscribe?did=1&dhash=abc&eid=1&opcao=descadastrar).`;

const IMPRENSA_STYLE_BODY = `IMPRENSA

Empresa Exemplo anuncia novidade número 2

- Um único destaque de teste

Texto corrido de teste iniciando o corpo da liberação de imprensa no estilo IMPRENSA, sem data isolada nem repetição de preâmbulo em inglês. Confira também no Instagram: https://www.instagram.com/empresaexemplo/, sempre atualizado.

Imagens relacionadas

Divulgação

[baixar em alta resolução](https://imagens.pressmanager.net/download?foto_id=3&release_id=2&did=2&envio_id=2&hash=def)`;

// A body with no PressManager images at all, an unrelated web link, and a
// suspicious/decoy image host that must never be treated as a related image.
const NO_IMAGE_BODY = `Empresa Exemplo anuncia novidade número 3

Texto corrido sem nenhuma imagem relacionada da PressManager. Veja também [nosso site](https://www.example.com/institucional) para mais detalhes.

Uma foto no Google Drive não deve virar imagem: [ver imagem](https://drive.google.com/file/d/xyz)`;

function goldDocument(): EditorialDocument {
  return {
    version: 2,
    blocks: [
      { type: "paragraph", content: [{ type: "text", text: "Primeiro parágrafo." }] },
      { type: "heading", level: 2, content: [{ type: "text", text: "Um título de seção" }] },
      { type: "paragraph", content: [{ type: "text", text: "Segundo parágrafo." }] },
    ],
  };
}

function reorderedGoldDocument(): EditorialDocument {
  return {
    version: 2,
    blocks: [
      { type: "heading", level: 2, content: [{ type: "text", text: "Um título de seção" }] },
      { type: "paragraph", content: [{ type: "text", text: "Primeiro parágrafo." }] },
      { type: "paragraph", content: [{ type: "text", text: "Segundo parágrafo." }] },
    ],
  };
}

function baseGoldActual(overrides: Partial<GoldStandardActual> = {}): GoldStandardActual {
  return {
    title: "Empresa Exemplo anuncia novidade número 1",
    summary: "",
    document: goldDocument(),
    byline: null,
    cover: { present: false, alt: null, sourceDimensions: null },
    inlineMediaCount: 0,
    organizationRefCount: 0,
    taxonomyRefCount: 0,
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// Bundle integrity (Phase 1, still in force)
// ---------------------------------------------------------------------------

test("sourceBundleSchema accepts a well-formed synthetic bundle and requires schemaVersion 1", () => {
  const bundle = makeBundle([makeMessage({ sequence: 1, goldStandardExisting: true })]);
  const result = sourceBundleSchema.safeParse(bundle);
  assert.equal(result.success, true);
  const badVersion = { ...bundle, schemaVersion: 2 };
  assert.equal(sourceBundleSchema.safeParse(badVersion).success, false);
});

test("loadSourceBundle accepts exactly N sequential, contiguous sequences (synthetic N=3, not hardcoded to 23)", () => {
  const dir = mkdtempSync(join(tmpdir(), "release-import-test-"));
  const path = join(dir, "bundle.json");
  const bundle = makeBundle([
    makeMessage({ sequence: 1, goldStandardExisting: true }),
    makeMessage({ sequence: 2 }),
    makeMessage({ sequence: 3 }),
  ]);
  writeFileSync(path, JSON.stringify(bundle));
  const { facts } = loadSourceBundle(path);
  assert.equal(facts.messageCount, 3);
  assert.equal(facts.sequencesValid, true);
  rmSync(dir, { recursive: true, force: true });
});

test("loadSourceBundle rejects a duplicate sequence number", () => {
  const dir = mkdtempSync(join(tmpdir(), "release-import-test-"));
  const path = join(dir, "bundle.json");
  const bundle = makeBundle([
    makeMessage({ sequence: 1, goldStandardExisting: true }),
    makeMessage({ sequence: 1, gmailMessageId: "synthetic-1b", subject: "Outro assunto" }),
  ]);
  writeFileSync(path, JSON.stringify(bundle));
  assert.throws(() => loadSourceBundle(path), SourceBundleError);
  rmSync(dir, { recursive: true, force: true });
});

test("loadSourceBundle rejects a duplicate Gmail message ID", () => {
  const dir = mkdtempSync(join(tmpdir(), "release-import-test-"));
  const path = join(dir, "bundle.json");
  const bundle = makeBundle([
    makeMessage({ sequence: 1, goldStandardExisting: true, gmailMessageId: "same-id" }),
    makeMessage({ sequence: 2, gmailMessageId: "same-id" }),
  ]);
  writeFileSync(path, JSON.stringify(bundle));
  assert.throws(() => loadSourceBundle(path), SourceBundleError);
  rmSync(dir, { recursive: true, force: true });
});

test("loadSourceBundle rejects an empty body", () => {
  const dir = mkdtempSync(join(tmpdir(), "release-import-test-"));
  const path = join(dir, "bundle.json");
  const bundle = makeBundle([
    makeMessage({ sequence: 1, goldStandardExisting: true }),
    makeMessage({ sequence: 2, body: "   " }),
  ]);
  writeFileSync(path, JSON.stringify(bundle));
  assert.throws(() => loadSourceBundle(path), SourceBundleError);
  rmSync(dir, { recursive: true, force: true });
});

test("loadSourceBundle requires the gold-standard flag to occur exactly once, at sequence 1", () => {
  const dir = mkdtempSync(join(tmpdir(), "release-import-test-"));
  const path = join(dir, "bundle.json");
  writeFileSync(path, JSON.stringify(makeBundle([makeMessage({ sequence: 1 })])));
  assert.throws(() => loadSourceBundle(path), SourceBundleError);
  writeFileSync(
    path,
    JSON.stringify(
      makeBundle([
        makeMessage({ sequence: 1 }),
        makeMessage({ sequence: 2, goldStandardExisting: true }),
      ]),
    ),
  );
  assert.throws(() => loadSourceBundle(path), SourceBundleError);
  writeFileSync(
    path,
    JSON.stringify(
      makeBundle([
        makeMessage({ sequence: 1, goldStandardExisting: true }),
        makeMessage({ sequence: 2, goldStandardExisting: true }),
      ]),
    ),
  );
  assert.throws(() => loadSourceBundle(path), SourceBundleError);
  rmSync(dir, { recursive: true, force: true });
});

test("sha256 reported by loadSourceBundle matches an independent hash of the exact bytes on disk", () => {
  const dir = mkdtempSync(join(tmpdir(), "release-import-test-"));
  const path = join(dir, "bundle.json");
  writeFileSync(
    path,
    JSON.stringify(makeBundle([makeMessage({ sequence: 1, goldStandardExisting: true })])),
  );
  const { sha256 } = loadSourceBundle(path);
  const independent = createHash("sha256").update(readFileSync(path)).digest("hex");
  assert.equal(sha256, independent);
  rmSync(dir, { recursive: true, force: true });
});

// ---------------------------------------------------------------------------
// Parser
// ---------------------------------------------------------------------------

test("parser detects the ZF-style PRESSE-INFORMATION/PRESS RELEASE preamble and strips it", () => {
  const parsed = parsePressRelease(ZF_STYLE_BODY, "Empresa Exemplo anuncia novidade número 1");
  assert.deepEqual(parsed.preambleTokensFound, ["PRESSE-INFORMATION", "PRESS RELEASE"]);
  assert.equal(parsed.dateLineFound, "10/01/2026");
  assert.equal(parsed.titleEchoRemoved, true);
});

test("parser detects the IMPRENSA-style preamble", () => {
  const parsed = parsePressRelease(
    IMPRENSA_STYLE_BODY,
    "Empresa Exemplo anuncia novidade número 2",
  );
  assert.deepEqual(parsed.preambleTokensFound, ["IMPRENSA"]);
  assert.equal(parsed.dateLineFound, null);
  assert.equal(parsed.titleEchoRemoved, true);
});

test("parser strips the repeated body title exactly once it matches the canonical title, never duplicating it as a body block", () => {
  const parsed = parsePressRelease(ZF_STYLE_BODY, "Empresa Exemplo anuncia novidade número 1");
  const hasTitleAsBlock = parsed.bodyBlocks.some(
    (block) =>
      block.kind !== "bullet-list" && block.text === "Empresa Exemplo anuncia novidade número 1",
  );
  assert.equal(hasTitleAsBlock, false);
});

test("parser identifies introductory/deck bullets as a bullet-list block, in source order", () => {
  const parsed = parsePressRelease(ZF_STYLE_BODY, "Empresa Exemplo anuncia novidade número 1");
  const bulletBlock = parsed.bodyBlocks.find((block) => block.kind === "bullet-list");
  assert.ok(bulletBlock && bulletBlock.kind === "bullet-list");
  assert.deepEqual(bulletBlock.items, [
    "Primeiro destaque em formato de marcador",
    "Segundo destaque em formato de marcador",
  ]);
});

test("heading auto-promotion is disabled — a short, punctuation-free standalone line stays a paragraph, with a warning instead", () => {
  const parsed = parsePressRelease(ZF_STYLE_BODY, "Empresa Exemplo anuncia novidade número 1");
  const headingBlocks = parsed.bodyBlocks.filter((block) => block.kind === "heading");
  assert.equal(headingBlocks.length, 0);
  const sectionParagraph = parsed.bodyBlocks.find(
    (block) => block.kind === "paragraph" && block.text === "Seção de Teste",
  );
  assert.ok(sectionParagraph, "'Seção de Teste' must survive as a paragraph, wording unchanged");
  assert.ok(
    parsed.warnings.some((warning) => warning.includes("Unconfirmed heading candidate")),
    "an unconfirmed heading candidate must still be warned about",
  );
});

test("parser identifies the 'Imagens relacionadas' section and extracts both images with description/credit, preserving source order", () => {
  const parsed = parsePressRelease(ZF_STYLE_BODY, "Empresa Exemplo anuncia novidade número 1");
  assert.equal(parsed.relatedImages.length, 2);
  assert.equal(parsed.relatedImages[0]?.order, 1);
  assert.equal(parsed.relatedImages[1]?.order, 2);
  assert.match(parsed.relatedImages[0]!.url, /foto_id=1/);
  assert.match(parsed.relatedImages[1]!.url, /foto_id=2/);
  assert.equal(
    parsed.relatedImages[0]?.description,
    "Foto de teste mostrando o produto em uso real durante o evento",
  );
  assert.equal(parsed.relatedImages[0]?.credit, "Empresa Exemplo");
});

test("optional image credit is handled: a generic 'Divulgação' credit with no separate description is captured, not fabricated into a fake description", () => {
  const parsed = parsePressRelease(
    IMPRENSA_STYLE_BODY,
    "Empresa Exemplo anuncia novidade número 2",
  );
  assert.equal(parsed.relatedImages.length, 1);
  assert.equal(parsed.relatedImages[0]?.credit, "Divulgação");
});

test("PressManager host is allowlisted — only imagens.pressmanager.net/download URLs are extracted as related images", () => {
  const urls = pressManagerImageUrls(NO_IMAGE_BODY);
  assert.equal(urls.length, 0);
});

test("arbitrary web links (own site, Google Drive) are never treated as related images", () => {
  const parsed = parsePressRelease(NO_IMAGE_BODY, "Empresa Exemplo anuncia novidade número 3");
  assert.equal(parsed.relatedImages.length, 0);
});

// ---------------------------------------------------------------------------
// textToInlines / bare URL handling (Fix 4)
// ---------------------------------------------------------------------------

test("bare HTTPS URL inside retained body content becomes a canonical link inline via isDocumentLinkUrl", () => {
  const warnings: string[] = [];
  const inlines = textToInlines(
    "Confira também no Instagram: https://www.instagram.com/empresaexemplo/, sempre atualizado.",
    (m) => warnings.push(m),
  );
  const link = inlines.find((node) => node.type === "link");
  assert.ok(link && link.type === "link");
  assert.equal(link.href, "https://www.instagram.com/empresaexemplo/");
  assert.equal(warnings.length, 0);
});

test("trailing sentence punctuation after a bare URL is preserved as separate plain text, not swallowed into the href", () => {
  const inlines = textToInlines("Veja: https://www.example.com/pagina, depois volte.", () => {});
  const link = inlines.find((node) => node.type === "link");
  assert.ok(link && link.type === "link");
  assert.equal(link.href, "https://www.example.com/pagina");
  // Text nodes are separate inlines around the link (never swallowed into
  // the href) — flatten them back to plain text to check content, since
  // JSON-stringifying adjacent nodes inserts structural syntax between them.
  const flattenedText = inlines
    .map((node) => (node.type === "text" ? node.text : node.type === "link" ? "" : ""))
    .join("");
  assert.equal(flattenedText, "Veja: , depois volte.");
});

test("a syntactically valid but unsafe bare URL (embedded credentials) remains plain text with a warning, wording preserved exactly", () => {
  const warnings: string[] = [];
  const inlines = textToInlines("Link ruim: https://user:pass@evil.example.com/pagina aqui.", (m) =>
    warnings.push(m),
  );
  assert.equal(warnings.length, 1);
  assert.equal(
    inlines.some((node) => node.type === "link"),
    false,
  );
  assert.ok(JSON.stringify(inlines).includes("https://user:pass@evil.example.com/pagina"));
});

test("a PressManager download URL or unsubscribe URL is never converted into a body link, even if found in ordinary text", () => {
  const warnings: string[] = [];
  const pmInlines = textToInlines(
    "Texto com link de imagem solto https://imagens.pressmanager.net/download?foto_id=9&release_id=1&did=1&envio_id=1&hash=zzz no meio.",
    (m) => warnings.push(m),
  );
  assert.equal(
    pmInlines.some((node) => node.type === "link"),
    false,
  );
  const unsubInlines = textToInlines(
    "Texto com link de descadastro solto https://unsubscribe.pressmanager.net/unsubscribe?did=1&dhash=z&eid=1&opcao=descadastrar no meio.",
    (m) => warnings.push(m),
  );
  assert.equal(
    unsubInlines.some((node) => node.type === "link"),
    false,
  );
});

test("textToInlines still preserves a legitimate markdown link and falls back to plain text (with a warning) for a disallowed markdown href", () => {
  const warnings: string[] = [];
  const good = textToInlines("Veja [nosso site](https://www.example.com/pagina)", (m) =>
    warnings.push(m),
  );
  assert.deepEqual(good, [
    { type: "text", text: "Veja " },
    {
      type: "link",
      href: "https://www.example.com/pagina",
      children: [{ type: "text", text: "nosso site" }],
    },
  ]);
  const jsWarnings: string[] = [];
  const jsAttempt = textToInlines("Veja [ruim](javascript:alert(1))", (m) => jsWarnings.push(m));
  assert.equal(jsWarnings.length, 0);
  assert.deepEqual(jsAttempt, [{ type: "text", text: "Veja [ruim](javascript:alert(1))" }]);
  const badWarnings: string[] = [];
  const bad = textToInlines("Veja [ruim](https://user:pass@evil.example.com/pagina)", (m) =>
    badWarnings.push(m),
  );
  assert.equal(badWarnings.length, 1);
  assert.ok(JSON.stringify(bad).includes("[ruim](https://user:pass@evil.example.com/pagina)"));
});

test("the built EditorialDocument always validates against the canonical editorialDocumentSchema", () => {
  for (const body of [ZF_STYLE_BODY, IMPRENSA_STYLE_BODY, NO_IMAGE_BODY]) {
    const parsed = parsePressRelease(body, "Empresa Exemplo anuncia novidade número X");
    const warnings: string[] = [];
    const document = buildEditorialDocument(parsed.bodyBlocks, warnings);
    assert.equal(document.version, 2);
    assert.equal(editorialDocumentSchema.safeParse(document).success, true);
  }
});

test("PressManager related-image download URLs are never injected into the built body document at all", () => {
  const parsed = parsePressRelease(ZF_STYLE_BODY, "Empresa Exemplo anuncia novidade número 1");
  const warnings: string[] = [];
  const document = buildEditorialDocument(parsed.bodyBlocks, warnings);
  assert.doesNotMatch(JSON.stringify(document), /pressmanager\.net/);
});

test("source wording survives conversion verbatim, including a known joined-word/typo anomaly — never silently corrected", () => {
  const anomalyBody = ZF_STYLE_BODY.replace(
    "Cidade Exemplo. A Empresa Exemplo anunciou",
    "Cidade Exemplo. A Empresaanunciou",
  );
  const parsed = parsePressRelease(anomalyBody, "Empresa Exemplo anuncia novidade número 1");
  const warnings: string[] = [];
  const document = buildEditorialDocument(parsed.bodyBlocks, warnings);
  const text = JSON.stringify(document);
  assert.ok(text.includes("Empresaanunciou"), "the joined-word anomaly must survive verbatim");
});

// ---------------------------------------------------------------------------
// Gold-standard comparison (Fix 1)
// ---------------------------------------------------------------------------

test("compareToGoldStandard reports performed:false with an explicit reason when no CMS snapshot is supplied, never fabricating a pass/fail diff", () => {
  const result = compareToGoldStandard({ title: "x", summary: "", document: null }, null);
  assert.equal(result.performed, false);
  assert.ok(result.reason.length > 0);
  assert.equal(result.diff, undefined);
  assert.equal(deriveMappingState(result), "GOLD_BLOCKED");
});

test("ordered gold block comparison detects a reordered document — same blocks, different order, must differ", () => {
  const predicted = { title: "t", summary: "", document: goldDocument() };
  const cleanActual = baseGoldActual({ title: "t", document: goldDocument() });
  const cleanResult = compareToGoldStandard(predicted, cleanActual);
  assert.deepEqual(cleanResult.diff, []);
  assert.equal(deriveMappingState(cleanResult), "GOLD_CONFIRMED");

  const reorderedActual = baseGoldActual({ title: "t", document: reorderedGoldDocument() });
  const reorderedResult = compareToGoldStandard(predicted, reorderedActual);
  assert.ok(reorderedResult.diff && reorderedResult.diff.length > 0);
  assert.equal(deriveMappingState(reorderedResult), "GOLD_REVIEW_REQUIRED");
});

test("title mismatch is detected", () => {
  const predicted = { title: "Título Predito", summary: "", document: goldDocument() };
  const result = compareToGoldStandard(
    predicted,
    baseGoldActual({ title: "Título Real Diferente" }),
  );
  assert.ok(result.diff?.some((line) => line.startsWith("title:")));
});

test("byline mismatch is detected", () => {
  const predicted = { title: "t", summary: "", document: goldDocument() };
  const result = compareToGoldStandard(
    predicted,
    baseGoldActual({ title: "t", byline: { kind: "person", name: "Fulano" } }),
  );
  assert.ok(result.diff?.some((line) => line.startsWith("byline:")));
});

test("cover presence/alt mismatch is detected", () => {
  const predicted = { title: "t", summary: "", document: goldDocument() };
  const result = compareToGoldStandard(
    predicted,
    baseGoldActual({
      title: "t",
      cover: { present: true, alt: "Foto de capa", sourceDimensions: { width: 100, height: 100 } },
    }),
  );
  assert.ok(
    result.diff?.some((line) => line.startsWith("cover:") && line.includes("Foto de capa")),
  );
});

test("inline media mismatch is detected", () => {
  const predicted = { title: "t", summary: "", document: goldDocument() };
  const result = compareToGoldStandard(
    predicted,
    baseGoldActual({ title: "t", inlineMediaCount: 2 }),
  );
  assert.ok(result.diff?.some((line) => line.startsWith("inline media:") && line.includes("2")));
});

test("organization/taxonomy mismatch is detected", () => {
  const predicted = { title: "t", summary: "", document: goldDocument() };
  const result = compareToGoldStandard(
    predicted,
    baseGoldActual({ title: "t", organizationRefCount: 1, taxonomyRefCount: 3 }),
  );
  assert.ok(result.diff?.some((line) => line.startsWith("organizationRefs:")));
  assert.ok(result.diff?.some((line) => line.startsWith("taxonomyRefs:")));
});

// ---------------------------------------------------------------------------
// Readiness rules (Fix 2)
// ---------------------------------------------------------------------------

test("gold-not-performed prevents READY — a clean duplicate check alone is never enough", async () => {
  const bundle = makeBundle([makeMessage({ sequence: 1, body: NO_IMAGE_BODY })]);
  const cleanLookup: DuplicateLookup = async () => null;
  const item = await buildDryRunItem(bundle.messages[0]!, cleanLookup, "GOLD_BLOCKED", false);
  assert.notEqual(item.status, "READY");
  assert.equal(item.status, "REVIEW_REQUIRED");
});

test("gold-with-diff prevents READY", async () => {
  const bundle = makeBundle([makeMessage({ sequence: 1, body: NO_IMAGE_BODY })]);
  const cleanLookup: DuplicateLookup = async () => null;
  const item = await buildDryRunItem(
    bundle.messages[0]!,
    cleanLookup,
    "GOLD_REVIEW_REQUIRED",
    false,
  );
  assert.notEqual(item.status, "READY");
});

test("clean gold + completed duplicate check + no image review needs allows readiness", async () => {
  const bundle = makeBundle([makeMessage({ sequence: 1, body: NO_IMAGE_BODY })]);
  const cleanLookup: DuplicateLookup = async () => null;
  const item = await buildDryRunItem(bundle.messages[0]!, cleanLookup, "GOLD_CONFIRMED", false);
  assert.equal(item.status, "READY");
});

test("clean gold but an image still needing accessibility review keeps the item REVIEW_REQUIRED, never READY", async () => {
  // IMPRENSA_STYLE_BODY's one image has only a generic "Divulgação" credit
  // and no real description — a genuine accessibility-review case.
  const bundle = makeBundle([makeMessage({ sequence: 1, body: IMPRENSA_STYLE_BODY })]);
  const cleanLookup: DuplicateLookup = async () => null;
  const item = await buildDryRunItem(bundle.messages[0]!, cleanLookup, "GOLD_CONFIRMED", false);
  assert.equal(
    item.images.images.some((image) => image.accessibilityReview === "review-required"),
    true,
  );
  assert.notEqual(item.status, "READY");
});

test("when a working duplicate lookup finds an existing title, the item is marked DUPLICATE, never READY, regardless of mapping state", async () => {
  const bundle = makeBundle([makeMessage({ sequence: 1, body: NO_IMAGE_BODY })]);
  const item = await buildDryRunItem(
    bundle.messages[0]!,
    async () => ({ contentId: "existing-1", title: bundle.messages[0]!.subject }),
    "GOLD_CONFIRMED",
    false,
  );
  assert.equal(item.status, "DUPLICATE");
  assert.deepEqual(item.duplicateFinding.matches, ["existing-1"]);
});

test("when the duplicate lookup itself is unavailable, the item is BLOCKED regardless of mapping state", async () => {
  const bundle = makeBundle([makeMessage({ sequence: 1, body: NO_IMAGE_BODY })]);
  const item = await buildDryRunItem(
    bundle.messages[0]!,
    unavailableDuplicateLookup,
    "GOLD_CONFIRMED",
    false,
  );
  assert.equal(item.status, "BLOCKED");
});

test("item at sequence 1 is the sole GOLD_EXISTING item; sequences 2-N are never gold and never silently promoted to READY under a blocked mapping state", async () => {
  const bundle = makeBundle([
    makeMessage({ sequence: 1, goldStandardExisting: true, body: ZF_STYLE_BODY }),
    makeMessage({ sequence: 2, body: IMPRENSA_STYLE_BODY }),
    makeMessage({ sequence: 3, body: NO_IMAGE_BODY }),
  ]);
  const items = await buildDryRunItems(bundle, unavailableDuplicateLookup, "GOLD_BLOCKED", false);
  const goldItems = items.filter((item) => item.status === "GOLD_EXISTING");
  assert.equal(goldItems.length, 1);
  assert.equal(goldItems[0]?.sequence, 1);
  for (const item of items.slice(1)) {
    assert.notEqual(item.status, "GOLD_EXISTING");
    assert.notEqual(item.status, "READY");
  }
});

// ---------------------------------------------------------------------------
// Accessibility (Fix 3)
// ---------------------------------------------------------------------------

test("title-duplicate image description is per-image review-required, not merely an aggregate warning", async () => {
  // Atacama-style body: every image's description equals the Release title.
  const body = `Empresa Exemplo anuncia novidade número 1

Um único parágrafo de corpo para este teste sintético.

Imagens relacionadas

Empresa Exemplo anuncia novidade número 1

Divulgação

[baixar em alta resolução](https://imagens.pressmanager.net/download?foto_id=5&release_id=1&did=1&envio_id=1&hash=abc)`;
  const bundle = makeBundle([makeMessage({ sequence: 1, body })]);
  const item = await buildDryRunItem(
    bundle.messages[0]!,
    async () => null,
    "GOLD_CONFIRMED",
    false,
  );
  assert.equal(item.images.totalCount, 1);
  assert.equal(item.images.images[0]?.accessibilityReview, "review-required");
  assert.match(item.images.images[0]?.accessibilityReason ?? "", /identical to the Release title/);
  // The per-item status must also reflect this — never READY with an
  // unreviewed image.
  assert.notEqual(item.status, "READY");
});

test("no rights confirmation is ever fabricated in a dry-run item — the contract has no such field at all", async () => {
  const bundle = makeBundle([
    makeMessage({ sequence: 1, goldStandardExisting: true, body: ZF_STYLE_BODY }),
  ]);
  const items = await buildDryRunItems(bundle, unavailableDuplicateLookup, "GOLD_BLOCKED", false);
  assert.doesNotMatch(JSON.stringify(items), /rightsConfirmed/i);
});

test("no accessibility confirmation is ever fabricated — every image only ever gets 'ok' or 'review-required' with a stated reason, never a boolean confirmation flag", async () => {
  const bundle = makeBundle([
    makeMessage({ sequence: 1, goldStandardExisting: true, body: ZF_STYLE_BODY }),
  ]);
  const items = await buildDryRunItems(bundle, unavailableDuplicateLookup, "GOLD_BLOCKED", false);
  for (const image of items[0]?.images.images ?? []) {
    assert.ok(["ok", "review-required"].includes(image.accessibilityReview));
  }
  assert.doesNotMatch(JSON.stringify(items), /accessibilityConfirmed/i);
});

test("external PressManager images never become fake canonical native-image media IDs anywhere in the plan", async () => {
  const bundle = makeBundle([
    makeMessage({ sequence: 1, goldStandardExisting: true, body: ZF_STYLE_BODY }),
  ]);
  const items = await buildDryRunItems(bundle, unavailableDuplicateLookup, "GOLD_BLOCKED", false);
  const serialized = JSON.stringify(items);
  assert.doesNotMatch(serialized, /native-image:/);
  assert.match(serialized, /imagens\.pressmanager\.net/);
});

// ---------------------------------------------------------------------------
// Cover evidence (Fix 7)
// ---------------------------------------------------------------------------

test("evaluateCoverEvidence never confirms 'first image = cover' without a matching gold-standard alt", () => {
  const parsed = parsePressRelease(ZF_STYLE_BODY, "Empresa Exemplo anuncia novidade número 1");
  const noSnapshot = evaluateCoverEvidence(null, parsed.relatedImages);
  assert.equal(noSnapshot.ruleConfirmed, false);

  const noCover = evaluateCoverEvidence(
    baseGoldActual({ cover: { present: false, alt: null, sourceDimensions: null } }),
    parsed.relatedImages,
  );
  assert.equal(noCover.ruleConfirmed, false);

  const nonMatchingAlt = evaluateCoverEvidence(
    baseGoldActual({
      cover: {
        present: true,
        alt: "Texto que não bate com nenhuma descrição",
        sourceDimensions: null,
      },
    }),
    parsed.relatedImages,
  );
  assert.equal(nonMatchingAlt.ruleConfirmed, false);
});

test("evaluateCoverEvidence confirms the rule only when the cover alt matches related image #1's description exactly", () => {
  const parsed = parsePressRelease(ZF_STYLE_BODY, "Empresa Exemplo anuncia novidade número 1");
  const matchingFirst = evaluateCoverEvidence(
    baseGoldActual({
      cover: {
        present: true,
        alt: "Foto de teste mostrando o produto em uso real durante o evento",
        sourceDimensions: null,
      },
    }),
    parsed.relatedImages,
  );
  assert.equal(matchingFirst.ruleConfirmed, true);

  const matchingSecondOnly = evaluateCoverEvidence(
    baseGoldActual({
      cover: {
        present: true,
        alt: "Segunda foto de teste mostrando bastidores do lançamento do produto",
        sourceDimensions: null,
      },
    }),
    parsed.relatedImages,
  );
  assert.equal(matchingSecondOnly.ruleConfirmed, false);
});

test("coverDecisionBasis is only ever 'gold-standard-confirmed' when the caller explicitly confirms the rule, and 'none' when there are no images", async () => {
  const withImages = makeBundle([makeMessage({ sequence: 1, body: ZF_STYLE_BODY })]);
  const confirmedItem = await buildDryRunItem(
    withImages.messages[0]!,
    async () => null,
    "GOLD_CONFIRMED",
    true,
  );
  assert.equal(confirmedItem.images.coverDecisionBasis, "gold-standard-confirmed");
  const unconfirmedItem = await buildDryRunItem(
    withImages.messages[0]!,
    async () => null,
    "GOLD_CONFIRMED",
    false,
  );
  assert.equal(unconfirmedItem.images.coverDecisionBasis, "unconfirmed-heuristic");
  const noImages = makeBundle([makeMessage({ sequence: 1, body: NO_IMAGE_BODY })]);
  const noImagesItem = await buildDryRunItem(
    noImages.messages[0]!,
    async () => null,
    "GOLD_CONFIRMED",
    true,
  );
  assert.equal(noImagesItem.images.coverDecisionBasis, "none");
});

// ---------------------------------------------------------------------------
// Explicit MM Editorial Sept-2026 batch contract (Fix 5)
// ---------------------------------------------------------------------------

test("exact batch SHA mismatch fails closed", () => {
  assert.throws(
    () =>
      validateBatchContract(
        { sha256: "0".repeat(64), facts: MM_EDITORIAL_SEPT_2026_BATCH },
        MM_EDITORIAL_SEPT_2026_BATCH,
      ),
    SourceBundleError,
  );
});

test("23/80/20 batch-fact mismatch fails closed even with the right SHA", () => {
  assert.throws(
    () =>
      validateBatchContract(
        {
          sha256: MM_EDITORIAL_SEPT_2026_BATCH.sha256,
          facts: { ...MM_EDITORIAL_SEPT_2026_BATCH, messageCount: 22 },
        },
        MM_EDITORIAL_SEPT_2026_BATCH,
      ),
    SourceBundleError,
  );
  assert.throws(
    () =>
      validateBatchContract(
        {
          sha256: MM_EDITORIAL_SEPT_2026_BATCH.sha256,
          facts: { ...MM_EDITORIAL_SEPT_2026_BATCH, totalRelatedImages: 79 },
        },
        MM_EDITORIAL_SEPT_2026_BATCH,
      ),
    SourceBundleError,
  );
  assert.throws(
    () =>
      validateBatchContract(
        {
          sha256: MM_EDITORIAL_SEPT_2026_BATCH.sha256,
          facts: { ...MM_EDITORIAL_SEPT_2026_BATCH, multiImageReleaseCount: 21 },
        },
        MM_EDITORIAL_SEPT_2026_BATCH,
      ),
    SourceBundleError,
  );
});

test("validateBatchContract passes silently when sha256 and every fact match exactly", () => {
  assert.doesNotThrow(() =>
    validateBatchContract(
      { sha256: MM_EDITORIAL_SEPT_2026_BATCH.sha256, facts: MM_EDITORIAL_SEPT_2026_BATCH },
      MM_EDITORIAL_SEPT_2026_BATCH,
    ),
  );
});

test("the real batch contract never embeds any private email body/subject — only a hash and aggregate counts", () => {
  const content = source("tools/release-import/batch-contract.ts");
  assert.doesNotMatch(content, /ZF|Foton|Librelato|SVD|Atacama|Truck Innovation/i);
});

// ---------------------------------------------------------------------------
// Offline CMS snapshot (Fix 6)
// ---------------------------------------------------------------------------

function makeSyntheticDocument(): EditorialDocument {
  return {
    version: 2,
    blocks: [{ type: "paragraph", content: [{ type: "text", text: "Corpo sintético de teste." }] }],
  };
}

function makeSnapshot(overrides?: Partial<CmsSnapshot>): CmsSnapshot {
  return {
    schemaVersion: 1,
    releases: [
      {
        contentId: "content-1",
        kind: "release",
        metadata: {
          title: "Release Sintética Já Existente",
          organizationRefs: [],
          caseIds: [],
          eventIds: [],
          taxonomyRefs: [],
        },
        document: makeSyntheticDocument(),
      },
    ],
    ...overrides,
  };
}

test("offline CMS snapshot schema validates a well-formed synthetic snapshot and rejects a malformed one", () => {
  const snapshot = makeSnapshot();
  assert.equal(cmsSnapshotSchema.safeParse(snapshot).success, true);
  const malformed = { ...snapshot, releases: [{ ...snapshot.releases[0], kind: "editorial" }] };
  assert.equal(cmsSnapshotSchema.safeParse(malformed).success, false);
});

test("loadCmsSnapshot reads and validates a snapshot file from an explicit local path", () => {
  const dir = mkdtempSync(join(tmpdir(), "cms-snapshot-test-"));
  const path = join(dir, "snapshot.json");
  writeFileSync(path, JSON.stringify(makeSnapshot()));
  const snapshot = loadCmsSnapshot(path);
  assert.equal(snapshot.releases.length, 1);
  rmSync(dir, { recursive: true, force: true });
});

test("loadCmsSnapshot throws CmsSnapshotError for invalid JSON or a schema violation", () => {
  const dir = mkdtempSync(join(tmpdir(), "cms-snapshot-test-"));
  const badJsonPath = join(dir, "bad.json");
  writeFileSync(badJsonPath, "{not json");
  assert.throws(() => loadCmsSnapshot(badJsonPath), CmsSnapshotError);
  const badSchemaPath = join(dir, "bad-schema.json");
  writeFileSync(
    badSchemaPath,
    JSON.stringify({ schemaVersion: 1, releases: [{ contentId: "x" }] }),
  );
  assert.throws(() => loadCmsSnapshot(badSchemaPath), CmsSnapshotError);
  rmSync(dir, { recursive: true, force: true });
});

test("exactly one gold match is required from the snapshot — zero or multiple matches are both reported, never silently picked", () => {
  const snapshot = makeSnapshot();
  assert.equal(findGoldStandardInSnapshot(snapshot, "Título Que Não Existe"), "none");
  assert.notEqual(findGoldStandardInSnapshot(snapshot, "Release Sintética Já Existente"), "none");
  assert.notEqual(
    findGoldStandardInSnapshot(snapshot, "Release Sintética Já Existente"),
    "multiple",
  );

  const duplicateTitleSnapshot = makeSnapshot({
    releases: [
      ...makeSnapshot().releases,
      {
        contentId: "content-2",
        kind: "release",
        metadata: {
          title: "Release Sintética Já Existente",
          organizationRefs: [],
          caseIds: [],
          eventIds: [],
          taxonomyRefs: [],
        },
        document: makeSyntheticDocument(),
      },
    ],
  });
  assert.equal(
    findGoldStandardInSnapshot(duplicateTitleSnapshot, "Release Sintética Já Existente"),
    "multiple",
  );
});

test("duplicate lookup works from the snapshot — an exact title match is found, an unrelated title is not", async () => {
  const snapshot = makeSnapshot();
  const lookup = snapshotDuplicateLookup(snapshot);
  const found = await lookup("Release Sintética Já Existente");
  assert.deepEqual(found, { contentId: "content-1", title: "Release Sintética Já Existente" });
  const notFound = await lookup("Um Título Totalmente Diferente");
  assert.equal(notFound, null);
});

test("toGoldStandardActual projects a snapshot release into the identity-free comparison shape", () => {
  const snapshot = makeSnapshot();
  const actual = toGoldStandardActual(snapshot.releases[0]!);
  assert.equal(actual.title, "Release Sintética Já Existente");
  assert.equal(actual.summary, "");
  assert.equal(actual.organizationRefCount, 0);
  assert.equal(actual.taxonomyRefCount, 0);
  assert.equal(actual.cover.present, false);
  assert.deepEqual(actual.document, makeSyntheticDocument());
});

// ---------------------------------------------------------------------------
// Isolation / mutation-safety
// ---------------------------------------------------------------------------

test("dry-run tooling cannot invoke any mutation service — no module under tools/release-import IMPORTS server persistence/admin/D1/R2 code", () => {
  const files = readdirSync(new URL("../tools/release-import", import.meta.url)).filter((f) =>
    f.endsWith(".ts"),
  );
  const importLine = /^import[^\n]*from\s+["'][^"']+["'];?$/gm;
  for (const file of files) {
    const content = source(`tools/release-import/${file}`);
    const imports = content.match(importLine) ?? [];
    for (const line of imports)
      assert.doesNotMatch(
        line,
        /server\/editorial\/(persistence|admin|runtime|db)|wrangler|d1-types|r2-types/,
        `${file} must not import any D1/R2/persistence/admin module: ${line}`,
      );
  }
});

test("a synthetic complete-batch report computes totals correctly (source count, gold count, future candidates, image totals, multi-image count)", async () => {
  const bundle = makeBundle([
    makeMessage({ sequence: 1, goldStandardExisting: true, body: ZF_STYLE_BODY }), // 2 images
    makeMessage({ sequence: 2, body: IMPRENSA_STYLE_BODY }), // 1 image
    makeMessage({ sequence: 3, body: NO_IMAGE_BODY }), // 0 images
  ]);
  const items = await buildDryRunItems(bundle, unavailableDuplicateLookup, "GOLD_BLOCKED", false);
  const totals = computeTotals(items);
  assert.equal(totals.sourceCount, 3);
  assert.equal(totals.goldCount, 1);
  assert.equal(totals.futureCandidateCount, 2);
  assert.equal(totals.totalRelatedImages, 3);
  assert.equal(totals.multiImageReleaseCount, 1);
  assert.equal(totals.blockedCount, 2);
  assert.equal(totals.readyCount, 0);
  assert.equal(totals.duplicateCount, 0);
});

test("mm-release-import-source.json, mm-cms-snapshot.json and the .content-release-import/ report directory are protected by .gitignore", () => {
  const gitignore = source(".gitignore");
  assert.match(gitignore, /mm-release-import-source\.json/);
  assert.match(gitignore, /mm-cms-snapshot\.json/);
  assert.match(gitignore, /\.content-release-import\//);
});
