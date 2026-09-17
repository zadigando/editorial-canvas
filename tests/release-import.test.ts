import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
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
  deriveTemplateMappingStates,
  evaluateCoverEvidence,
  type GoldStandardActual,
  type TemplateMappingStates,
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

// FIX 6: readiness is per-template — these fixed states are the only shapes
// callers ever pass: "imprensa-wire"/"bare" NEVER become GOLD_CONFIRMED in
// this batch, no matter what zf-wire's own state is.
const ZF_CONFIRMED_STATES: TemplateMappingStates = {
  "zf-wire": "GOLD_CONFIRMED",
  "imprensa-wire": "UNVALIDATED_TEMPLATE",
  bare: "UNVALIDATED_TEMPLATE",
};
const ZF_REVIEW_REQUIRED_STATES: TemplateMappingStates = {
  "zf-wire": "GOLD_REVIEW_REQUIRED",
  "imprensa-wire": "UNVALIDATED_TEMPLATE",
  bare: "UNVALIDATED_TEMPLATE",
};
const ZF_BLOCKED_STATES: TemplateMappingStates = {
  "zf-wire": "GOLD_BLOCKED",
  "imprensa-wire": "UNVALIDATED_TEMPLATE",
  bare: "UNVALIDATED_TEMPLATE",
};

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

// FIX 2: a zf-wire body whose contact section is single-newline-compact
// (marker + every fact on its own line within ONE blank-line-separated
// block) rather than each fact being its own block — mirrors the real
// batch's sequence 17 shape.
const ZF_STYLE_BODY_COMPACT_CONTACTS = `PRESSE-INFORMATION

PRESS RELEASE

10/01/2026

Empresa Exemplo anuncia novidade número 4

Texto corrido de teste para validar o formato compacto da seção de contatos.

Contatos com a imprensa:
Empresa Exemplo
Fulano de Tal - fulano@example.com
+55 11 90000-0000

Imagens relacionadas

Foto de teste mostrando o produto em uso real durante o evento

Empresa Exemplo

[baixar em alta resolução](https://imagens.pressmanager.net/download?foto_id=7&release_id=4&did=1&envio_id=1&hash=abc)`;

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

// ---------------------------------------------------------------------------
// FIX 3(A)(B)(C): zf-wire-only strong formatting for deck bullets, the lede
// paragraph, and confirmed heading-shaped lines — never generalized to an
// unvalidated template.
// ---------------------------------------------------------------------------

test("FIX 3(A): for the zf-wire template, deck-bullet list items are marked strong (block stays unordered-list)", () => {
  const parsed = parsePressRelease(ZF_STYLE_BODY, "Empresa Exemplo anuncia novidade número 1");
  const bulletBlock = parsed.bodyBlocks.find((block) => block.kind === "bullet-list");
  assert.ok(bulletBlock && bulletBlock.kind === "bullet-list");
  assert.equal(bulletBlock.strong, true);
});

test("FIX 3(B): for the zf-wire template, the first (lede) body paragraph is marked strong; later ordinary paragraphs are not", () => {
  const parsed = parsePressRelease(ZF_STYLE_BODY, "Empresa Exemplo anuncia novidade número 1");
  const paragraphs = parsed.bodyBlocks.filter((block) => block.kind === "paragraph");
  const lede = paragraphs[0];
  assert.ok(lede && lede.kind === "paragraph");
  assert.match(lede.text, /^Cidade Exemplo\./);
  assert.equal(lede.strong, true);
});

test("FIX 3(C): a confirmed zf-wire heading-candidate line stays a paragraph block, marked strong, with no 'unconfirmed' warning", () => {
  const parsed = parsePressRelease(ZF_STYLE_BODY, "Empresa Exemplo anuncia novidade número 1");
  const headingBlocks = parsed.bodyBlocks.filter((block) => block.kind === "heading");
  assert.equal(headingBlocks.length, 0);
  const sectionParagraph = parsed.bodyBlocks.find(
    (block) => block.kind === "paragraph" && block.text === "Seção de Teste",
  );
  assert.ok(sectionParagraph, "'Seção de Teste' must survive as a paragraph, wording unchanged");
  assert.ok(sectionParagraph && sectionParagraph.kind === "paragraph");
  assert.equal((sectionParagraph as { strong?: boolean }).strong, true);
  assert.ok(
    !parsed.warnings.some((warning) => warning.includes("Unconfirmed heading candidate")),
    "the zf-wire heading-candidate pattern is now gold-confirmed/deterministic — no 'unconfirmed' warning expected",
  );
});

test("FIX 3(C): outside the zf-wire template, a heading-candidate line stays a paragraph, is NOT strong, and still gets an 'unconfirmed' warning — never auto-applied to unvalidated templates", () => {
  const body = `IMPRENSA

Empresa Exemplo anuncia novidade número 2

Seção de Teste

Um parágrafo de corpo qualquer para validar que o sinal de heading não é aplicado fora do template zf-wire.`;
  const parsed = parsePressRelease(body, "Empresa Exemplo anuncia novidade número 2");
  assert.equal(parsed.template, "imprensa-wire");
  const sectionParagraph = parsed.bodyBlocks.find(
    (block) => block.kind === "paragraph" && block.text === "Seção de Teste",
  );
  assert.ok(sectionParagraph && sectionParagraph.kind === "paragraph");
  assert.notEqual(sectionParagraph.strong, true);
  assert.ok(parsed.warnings.some((warning) => warning.includes("Unconfirmed heading candidate")));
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

test("2-line image metadata (single line + link, no separate credit) puts that line in description, never credit — per-image grouping, not a flat running index", () => {
  const parsed = parsePressRelease(
    IMPRENSA_STYLE_BODY,
    "Empresa Exemplo anuncia novidade número 2",
  );
  assert.equal(parsed.relatedImages.length, 1);
  assert.equal(parsed.relatedImages[0]?.description, "Divulgação");
  assert.equal(parsed.relatedImages[0]?.credit, null);
});

test("an explicit 3-line group (description, credit, link) parses correctly on its own", () => {
  const body = `IMPRENSA

Empresa Exemplo anuncia novidade número 9

Um parágrafo de corpo qualquer.

Imagens relacionadas

Descrição completa e genuína da foto de teste

Crédito da Empresa

[baixar em alta resolução](https://imagens.pressmanager.net/download?foto_id=9&release_id=1&did=1&envio_id=1&hash=abc)`;
  const parsed = parsePressRelease(body, "Empresa Exemplo anuncia novidade número 9");
  assert.equal(parsed.relatedImages.length, 1);
  assert.equal(
    parsed.relatedImages[0]?.description,
    "Descrição completa e genuína da foto de teste",
  );
  assert.equal(parsed.relatedImages[0]?.credit, "Crédito da Empresa");
});

test("mixed image shapes within the SAME message (3-line, then 2-line, then 3-line again) are each grouped correctly — a 2-line image never misaligns a sibling image's description/credit", () => {
  const body = `IMPRENSA

Empresa Exemplo anuncia novidade número 9

Um parágrafo de corpo qualquer.

Imagens relacionadas

Primeira descrição genuína

Primeiro crédito

[baixar em alta resolução](https://imagens.pressmanager.net/download?foto_id=1&release_id=1&did=1&envio_id=1&hash=abc)

Segunda descrição genuína sem crédito separado

[baixar em alta resolução](https://imagens.pressmanager.net/download?foto_id=2&release_id=1&did=1&envio_id=1&hash=abc)

Terceira descrição genuína

Terceiro crédito

[baixar em alta resolução](https://imagens.pressmanager.net/download?foto_id=3&release_id=1&did=1&envio_id=1&hash=abc)`;
  const parsed = parsePressRelease(body, "Empresa Exemplo anuncia novidade número 9");
  assert.equal(parsed.relatedImages.length, 3);
  assert.equal(parsed.relatedImages[0]?.description, "Primeira descrição genuína");
  assert.equal(parsed.relatedImages[0]?.credit, "Primeiro crédito");
  assert.equal(
    parsed.relatedImages[1]?.description,
    "Segunda descrição genuína sem crédito separado",
  );
  assert.equal(parsed.relatedImages[1]?.credit, null);
  // The critical regression check: the third (3-line) image must still be
  // grouped correctly even though the second image only had 2 lines — a
  // flat running index would misalign this one by one position.
  assert.equal(parsed.relatedImages[2]?.description, "Terceira descrição genuína");
  assert.equal(parsed.relatedImages[2]?.credit, "Terceiro crédito");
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
// FIX 5: explicit, machine-readable template classification
// ---------------------------------------------------------------------------

test("FIX 5: template classification distinguishes zf-wire, imprensa-wire and bare from the recognized preamble alone", () => {
  const zf = parsePressRelease(ZF_STYLE_BODY, "Empresa Exemplo anuncia novidade número 1");
  assert.equal(zf.template, "zf-wire");
  const imprensa = parsePressRelease(
    IMPRENSA_STYLE_BODY,
    "Empresa Exemplo anuncia novidade número 2",
  );
  assert.equal(imprensa.template, "imprensa-wire");
  const bare = parsePressRelease(NO_IMAGE_BODY, "Empresa Exemplo anuncia novidade número 3");
  assert.equal(bare.template, "bare");
});

// ---------------------------------------------------------------------------
// FIX 1 + FIX 2 + FIX 4: press-contact section is retained body content,
// never excluded — marker/company rows bold, person rows plain with a
// mailto: link on the bare email, phone rows plain and unlinked. Both the
// double-newline (most ZF messages) and single-newline-compact (sequence
// 17) source shapes must parse identically.
// ---------------------------------------------------------------------------

test("FIX 1: 'Contatos de imprensa:' section is retained in the body, never excluded", () => {
  const parsed = parsePressRelease(ZF_STYLE_BODY, "Empresa Exemplo anuncia novidade número 1");
  assert.equal(parsed.pressContactRows.length, 4);
  assert.deepEqual(
    parsed.pressContactRows.map((row) => row.kind),
    ["marker", "company", "person", "phone"],
  );
});

test("FIX 1: marker and company-label contact rows become bold paragraphs in the built body", () => {
  const parsed = parsePressRelease(ZF_STYLE_BODY, "Empresa Exemplo anuncia novidade número 1");
  const markerBlock = parsed.bodyBlocks.find(
    (block) => block.kind === "paragraph" && block.text === "Contatos de imprensa:",
  );
  assert.ok(markerBlock && markerBlock.kind === "paragraph");
  assert.equal(markerBlock.strong, true);
  const companyBlock = parsed.bodyBlocks.find(
    (block) => block.kind === "paragraph" && block.text === "Empresa Exemplo",
  );
  assert.ok(companyBlock && companyBlock.kind === "paragraph");
  assert.equal(companyBlock.strong, true);
});

test("FIX 1 + FIX 4: a person/email contact row stays a plain (non-strong) paragraph, with the exact surrounding wording preserved, and the bare email becomes a mailto: link", () => {
  const parsed = parsePressRelease(ZF_STYLE_BODY, "Empresa Exemplo anuncia novidade número 1");
  const personBlock = parsed.bodyBlocks.find(
    (block) => block.kind === "paragraph" && block.text.includes("fulano@example.com"),
  );
  assert.ok(personBlock && personBlock.kind === "paragraph");
  assert.notEqual(personBlock.strong, true);
  assert.equal(personBlock.text, "Fulano de Tal - fulano@example.com");
  const warnings: string[] = [];
  const inlines = textToInlines(personBlock.text, (m) => warnings.push(m));
  const link = inlines.find((node) => node.type === "link");
  assert.ok(link && link.type === "link");
  assert.equal(link.href, "mailto:fulano@example.com");
  assert.equal((link.children[0] as { text: string }).text, "fulano@example.com");
  const flattened = inlines
    .map((node) =>
      node.type === "text" ? node.text : node.type === "link" ? "fulano@example.com" : "",
    )
    .join("");
  assert.equal(flattened, "Fulano de Tal - fulano@example.com");
});

test("FIX 1: a phone contact row stays a plain, unlinked paragraph — never fabricated into a link, never bold", () => {
  const parsed = parsePressRelease(ZF_STYLE_BODY, "Empresa Exemplo anuncia novidade número 1");
  const phoneBlock = parsed.bodyBlocks.find(
    (block) => block.kind === "paragraph" && block.text === "Tel: +55 11 90000-0000",
  );
  assert.ok(phoneBlock && phoneBlock.kind === "paragraph");
  assert.notEqual(phoneBlock.strong, true);
  const warnings: string[] = [];
  const inlines = textToInlines(phoneBlock.text, (m) => warnings.push(m));
  assert.equal(
    inlines.some((node) => node.type === "link"),
    false,
  );
});

test("FIX 1: contact-section parsing stops correctly at 'Imagens relacionadas' — image content never leaks into pressContactRows", () => {
  const parsed = parsePressRelease(ZF_STYLE_BODY, "Empresa Exemplo anuncia novidade número 1");
  const serializedContacts = JSON.stringify(parsed.pressContactRows);
  assert.doesNotMatch(serializedContacts, /pressmanager\.net/);
  assert.doesNotMatch(serializedContacts, /Foto de teste/);
  assert.equal(parsed.relatedImages.length, 2);
});

test("FIX 1: 'Sobre ...' boilerplate stays excluded from the body even though contacts are now retained", () => {
  const parsed = parsePressRelease(ZF_STYLE_BODY, "Empresa Exemplo anuncia novidade número 1");
  assert.equal(parsed.companyBoilerplate.length, 1);
  assert.equal(parsed.companyBoilerplate[0]?.heading, "Sobre a Empresa Exemplo");
  const serializedBody = JSON.stringify(parsed.bodyBlocks);
  assert.doesNotMatch(serializedBody, /companhia fictícia criada apenas para fins de teste/);
});

test("FIX 2: singular contact-marker variants ('Contato de imprensa:' / 'Contato com a imprensa:') are recognized", () => {
  for (const marker of ["Contato de imprensa:", "Contato com a imprensa:"]) {
    const body = `Empresa Exemplo anuncia novidade número 5

Um parágrafo de corpo qualquer.

${marker}

Empresa Exemplo

Fulano de Tal - fulano@example.com`;
    const parsed = parsePressRelease(body, "Empresa Exemplo anuncia novidade número 5");
    const markerBlock = parsed.pressContactRows.find((row) => row.kind === "marker");
    assert.ok(markerBlock, `marker variant "${marker}" must be recognized`);
    assert.equal(markerBlock!.text, marker);
  }
});

test("FIX 2: 'Contatos com a imprensa:' (plural, 'com a' variant) is recognized identically to 'Contatos de imprensa:'", () => {
  const parsed = parsePressRelease(
    ZF_STYLE_BODY_COMPACT_CONTACTS,
    "Empresa Exemplo anuncia novidade número 4",
  );
  assert.equal(parsed.pressContactRows[0]?.kind, "marker");
  assert.equal(parsed.pressContactRows[0]?.text, "Contatos com a imprensa:");
});

test("FIX 2: a single-newline-compact contact section (marker + every fact on its own line, no blank lines) parses identically to the double-newline shape", () => {
  const parsed = parsePressRelease(
    ZF_STYLE_BODY_COMPACT_CONTACTS,
    "Empresa Exemplo anuncia novidade número 4",
  );
  assert.deepEqual(
    parsed.pressContactRows.map((row) => ({ kind: row.kind, text: row.text })),
    [
      { kind: "marker", text: "Contatos com a imprensa:" },
      { kind: "company", text: "Empresa Exemplo" },
      { kind: "person", text: "Fulano de Tal - fulano@example.com" },
      { kind: "phone", text: "+55 11 90000-0000" },
    ],
  );
  // Parsing must still stop correctly at "Imagens relacionadas" even though
  // the compact contact block has no blank line before the marker.
  assert.equal(parsed.relatedImages.length, 1);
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

test("a synthetic ZF-equivalent gold comparison achieves zero semantic diff once the predicted document is built with the new strong/mailto/contact formatting", () => {
  const title = "Empresa Exemplo anuncia novidade número 1";
  const parsed = parsePressRelease(ZF_STYLE_BODY, title);
  const warnings: string[] = [];
  const predictedDocument = buildEditorialDocument(parsed.bodyBlocks, warnings);
  // A hand-authored "gold" document mirroring exactly what a manually
  // entered Release for this synthetic ZF-shaped body should look like:
  // deck bullets strong, lede strong, the heading-shaped line strong,
  // contacts retained with marker/company bold and the email linked.
  const strong = (text: string) => ({
    type: "paragraph" as const,
    content: [{ type: "strong" as const, children: [{ type: "text" as const, text }] }],
  });
  const plain = (text: string) => ({
    type: "paragraph" as const,
    content: [{ type: "text" as const, text }],
  });
  const goldActual = baseGoldActual({
    title,
    document: {
      version: 2,
      blocks: [
        {
          type: "unordered-list",
          items: [
            [
              {
                type: "strong",
                children: [{ type: "text", text: "Primeiro destaque em formato de marcador" }],
              },
            ],
            [
              {
                type: "strong",
                children: [{ type: "text", text: "Segundo destaque em formato de marcador" }],
              },
            ],
          ],
        },
        strong(
          "Cidade Exemplo. A Empresa Exemplo anunciou hoje uma novidade de teste para validar o conversor determinístico deste importador.",
        ),
        strong("Seção de Teste"),
        plain(
          "Um parágrafo dentro de uma seção nomeada, usado apenas para validar que uma linha curta sem pontuação final ainda vira parágrafo.",
        ),
        strong("Contatos de imprensa:"),
        strong("Empresa Exemplo"),
        {
          type: "paragraph",
          content: [
            { type: "text", text: "Fulano de Tal - " },
            {
              type: "link",
              href: "mailto:fulano@example.com",
              children: [{ type: "text", text: "fulano@example.com" }],
            },
          ],
        },
        plain("Tel: +55 11 90000-0000"),
      ],
    },
  });
  const result = compareToGoldStandard(
    { title, summary: "", document: predictedDocument },
    goldActual,
  );
  assert.deepEqual(result.diff, []);
  assert.equal(deriveMappingState(result), "GOLD_CONFIRMED");
});

// ---------------------------------------------------------------------------
// FIX 6: template-aware mapping readiness — a confirmed zf-wire gold
// comparison never confirms imprensa-wire or bare.
// ---------------------------------------------------------------------------

test("FIX 6: a confirmed zf-wire gold comparison does NOT confirm imprensa-wire or bare — both stay UNVALIDATED_TEMPLATE", () => {
  const cleanComparison = { performed: true, reason: "ok", diff: [] as string[] };
  const states = deriveTemplateMappingStates(cleanComparison);
  assert.equal(states["zf-wire"], "GOLD_CONFIRMED");
  assert.equal(states["imprensa-wire"], "UNVALIDATED_TEMPLATE");
  assert.equal(states["bare"], "UNVALIDATED_TEMPLATE");
});

test("FIX 6: imprensa-wire/bare candidates stay REVIEW_REQUIRED even when zf-wire's gold mapping is GOLD_CONFIRMED", async () => {
  const imprensaBundle = makeBundle([makeMessage({ sequence: 1, body: IMPRENSA_STYLE_BODY })]);
  const imprensaItem = await buildDryRunItem(
    imprensaBundle.messages[0]!,
    async () => null,
    ZF_CONFIRMED_STATES,
    false,
  );
  assert.equal(imprensaItem.template, "imprensa-wire");
  assert.equal(imprensaItem.templateMappingState, "UNVALIDATED_TEMPLATE");
  assert.notEqual(imprensaItem.status, "READY");

  const bareBundle = makeBundle([makeMessage({ sequence: 1, body: NO_IMAGE_BODY })]);
  const bareItem = await buildDryRunItem(
    bareBundle.messages[0]!,
    async () => null,
    ZF_CONFIRMED_STATES,
    false,
  );
  assert.equal(bareItem.template, "bare");
  assert.equal(bareItem.templateMappingState, "UNVALIDATED_TEMPLATE");
  assert.notEqual(bareItem.status, "READY");
});

// ---------------------------------------------------------------------------
// Readiness rules (Fix 2)
// ---------------------------------------------------------------------------

test("gold-not-performed prevents READY — a clean duplicate check alone is never enough", async () => {
  const bundle = makeBundle([makeMessage({ sequence: 1, body: ZF_STYLE_BODY })]);
  const cleanLookup: DuplicateLookup = async () => null;
  const item = await buildDryRunItem(bundle.messages[0]!, cleanLookup, ZF_BLOCKED_STATES, false);
  assert.notEqual(item.status, "READY");
  assert.equal(item.status, "REVIEW_REQUIRED");
});

test("gold-with-diff prevents READY", async () => {
  const bundle = makeBundle([makeMessage({ sequence: 1, body: ZF_STYLE_BODY })]);
  const cleanLookup: DuplicateLookup = async () => null;
  const item = await buildDryRunItem(
    bundle.messages[0]!,
    cleanLookup,
    ZF_REVIEW_REQUIRED_STATES,
    false,
  );
  assert.notEqual(item.status, "READY");
});

test("clean gold + completed duplicate check + no image review needs allows readiness (zf-wire candidate, zf-wire template confirmed)", async () => {
  const bundle = makeBundle([makeMessage({ sequence: 1, body: ZF_STYLE_BODY })]);
  const cleanLookup: DuplicateLookup = async () => null;
  const item = await buildDryRunItem(bundle.messages[0]!, cleanLookup, ZF_CONFIRMED_STATES, false);
  assert.equal(item.template, "zf-wire");
  assert.equal(item.status, "READY");
});

test("clean confirmed zf-wire gold but an image still needing accessibility review keeps the item REVIEW_REQUIRED, never READY", async () => {
  const body = `PRESSE-INFORMATION

PRESS RELEASE

10/01/2026

Empresa Exemplo anuncia novidade número 1

Um único parágrafo de corpo para este teste sintético.

Imagens relacionadas

Divulgação

[baixar em alta resolução](https://imagens.pressmanager.net/download?foto_id=9&release_id=1&did=1&envio_id=1&hash=zzz)`;
  const bundle = makeBundle([makeMessage({ sequence: 1, body })]);
  const cleanLookup: DuplicateLookup = async () => null;
  const item = await buildDryRunItem(bundle.messages[0]!, cleanLookup, ZF_CONFIRMED_STATES, false);
  assert.equal(item.template, "zf-wire");
  assert.equal(
    item.images.images.some((image) => image.accessibilityReview === "review-required"),
    true,
  );
  assert.notEqual(item.status, "READY");
});

test("when a working duplicate lookup finds an existing title, the item is marked DUPLICATE, never READY, regardless of mapping state", async () => {
  const bundle = makeBundle([makeMessage({ sequence: 1, body: ZF_STYLE_BODY })]);
  const item = await buildDryRunItem(
    bundle.messages[0]!,
    async () => ({ contentId: "existing-1", title: bundle.messages[0]!.subject }),
    ZF_CONFIRMED_STATES,
    false,
  );
  assert.equal(item.status, "DUPLICATE");
  assert.deepEqual(item.duplicateFinding.matches, ["existing-1"]);
});

test("when the duplicate lookup itself is unavailable, the item is BLOCKED regardless of mapping state", async () => {
  const bundle = makeBundle([makeMessage({ sequence: 1, body: ZF_STYLE_BODY })]);
  const item = await buildDryRunItem(
    bundle.messages[0]!,
    unavailableDuplicateLookup,
    ZF_CONFIRMED_STATES,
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
  const items = await buildDryRunItems(
    bundle,
    unavailableDuplicateLookup,
    ZF_BLOCKED_STATES,
    false,
  );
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
    ZF_CONFIRMED_STATES,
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
  const items = await buildDryRunItems(
    bundle,
    unavailableDuplicateLookup,
    ZF_BLOCKED_STATES,
    false,
  );
  assert.doesNotMatch(JSON.stringify(items), /rightsConfirmed/i);
});

test("no accessibility confirmation is ever fabricated — every image only ever gets 'ok' or 'review-required' with a stated reason, never a boolean confirmation flag", async () => {
  const bundle = makeBundle([
    makeMessage({ sequence: 1, goldStandardExisting: true, body: ZF_STYLE_BODY }),
  ]);
  const items = await buildDryRunItems(
    bundle,
    unavailableDuplicateLookup,
    ZF_BLOCKED_STATES,
    false,
  );
  for (const image of items[0]?.images.images ?? []) {
    assert.ok(["ok", "review-required"].includes(image.accessibilityReview));
  }
  assert.doesNotMatch(JSON.stringify(items), /accessibilityConfirmed/i);
});

test("external PressManager images never become fake canonical native-image media IDs anywhere in the plan", async () => {
  const bundle = makeBundle([
    makeMessage({ sequence: 1, goldStandardExisting: true, body: ZF_STYLE_BODY }),
  ]);
  const items = await buildDryRunItems(
    bundle,
    unavailableDuplicateLookup,
    ZF_BLOCKED_STATES,
    false,
  );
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
    ZF_CONFIRMED_STATES,
    true,
  );
  assert.equal(confirmedItem.images.coverDecisionBasis, "gold-standard-confirmed");
  const unconfirmedItem = await buildDryRunItem(
    withImages.messages[0]!,
    async () => null,
    ZF_CONFIRMED_STATES,
    false,
  );
  assert.equal(unconfirmedItem.images.coverDecisionBasis, "unconfirmed-heuristic");
  const noImages = makeBundle([makeMessage({ sequence: 1, body: NO_IMAGE_BODY })]);
  const noImagesItem = await buildDryRunItem(
    noImages.messages[0]!,
    async () => null,
    ZF_CONFIRMED_STATES,
    true,
  );
  assert.equal(noImagesItem.images.coverDecisionBasis, "none");
});

test("FIX 7: when cover selection is unconfirmed, NO concrete cover candidate is ever set, even though images are present", async () => {
  const withImages = makeBundle([makeMessage({ sequence: 1, body: ZF_STYLE_BODY })]);
  const unconfirmedItem = await buildDryRunItem(
    withImages.messages[0]!,
    async () => null,
    ZF_CONFIRMED_STATES,
    false,
  );
  assert.equal(unconfirmedItem.images.totalCount > 0, true);
  assert.equal(unconfirmedItem.images.coverCandidateOrder, null);

  const confirmedItem = await buildDryRunItem(
    withImages.messages[0]!,
    async () => null,
    ZF_CONFIRMED_STATES,
    true,
  );
  assert.equal(confirmedItem.images.coverCandidateOrder, 1);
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

// The blanket "no module under tools/release-import imports server
// persistence/admin/D1/R2 code" check that used to live here was Phase 1's
// dry-run-only invariant. Phase 2 deliberately introduces exactly one
// mutation-capable module (apply-cli.ts, wiring the real
// createEditorialServices/createUploadMediaHandler for LOCAL D1/R2 execution
// — see tools/release-import/apply-cli.ts's own doc comment) and one
// orchestration module that stays mutation-incapable by construction
// (apply-core.ts, which only ever TYPE-imports those same modules). The two
// precise, updated versions of this safety net now live in
// tests/release-import-apply.test.ts: one confirms every file except
// apply-cli.ts has zero VALUE-imports of server/editorial persistence/
// admin/runtime/db/wrangler code; the other confirms apply-cli.ts's own
// value-imports are limited to the exact reviewed set.

test("a synthetic complete-batch report computes totals correctly (source count, gold count, future candidates, image totals, multi-image count)", async () => {
  const bundle = makeBundle([
    makeMessage({ sequence: 1, goldStandardExisting: true, body: ZF_STYLE_BODY }), // 2 images
    makeMessage({ sequence: 2, body: IMPRENSA_STYLE_BODY }), // 1 image
    makeMessage({ sequence: 3, body: NO_IMAGE_BODY }), // 0 images
  ]);
  const items = await buildDryRunItems(
    bundle,
    unavailableDuplicateLookup,
    ZF_BLOCKED_STATES,
    false,
  );
  const totals = computeTotals(items);
  assert.equal(totals.sourceCount, 3);
  assert.equal(totals.goldCount, 1);
  assert.equal(totals.futureCandidateCount, 2);
  assert.equal(totals.totalRelatedImages, 3);
  assert.equal(totals.multiImageReleaseCount, 1);
  assert.equal(totals.blockedCount, 2);
  assert.equal(totals.readyCount, 0);
  assert.equal(totals.duplicateCount, 0);
  assert.deepEqual(totals.byTemplate, { "zf-wire": 1, "imprensa-wire": 1, bare: 1 });
});

test("mm-release-import-source.json, mm-cms-snapshot.json and the .content-release-import/ report directory are protected by .gitignore", () => {
  const gitignore = source(".gitignore");
  assert.match(gitignore, /mm-release-import-source\.json/);
  assert.match(gitignore, /mm-cms-snapshot\.json/);
  assert.match(gitignore, /\.content-release-import\//);
});
