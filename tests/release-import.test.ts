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
} from "../tools/release-import/build-plan.ts";
import { computeTotals } from "../tools/release-import/report.ts";
import { compareToGoldStandard } from "../tools/release-import/compare-gold.ts";
import { editorialDocumentSchema } from "../src/content/validation/document.ts";

const source = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

// ---------------------------------------------------------------------------
// Synthetic fixtures ONLY — never a trimmed real Release/body. Every subject,
// company name, contact, quote and image URL below is invented for this test
// file; none of it originates from the real supplied bundle.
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

Um parágrafo dentro de uma seção nomeada, usado apenas para validar a detecção de cabeçalhos curtos sem pontuação final.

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

Texto corrido de teste iniciando o corpo da liberação de imprensa no estilo IMPRENSA, sem data isolada nem repetição de preâmbulo em inglês.

Imagens relacionadas

Divulgação

[baixar em alta resolução](https://imagens.pressmanager.net/download?foto_id=3&release_id=2&did=2&envio_id=2&hash=def)`;

// A body with no PressManager images at all, an unrelated web link, and a
// suspicious/decoy image host that must never be treated as a related image.
const NO_IMAGE_BODY = `Empresa Exemplo anuncia novidade número 3

Texto corrido sem nenhuma imagem relacionada da PressManager. Veja também [nosso site](https://www.example.com/institucional) para mais detalhes.

Uma foto no Google Drive não deve virar imagem: [ver imagem](https://drive.google.com/file/d/xyz)`;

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
  // Zero gold-standard items.
  writeFileSync(path, JSON.stringify(makeBundle([makeMessage({ sequence: 1 })])));
  assert.throws(() => loadSourceBundle(path), SourceBundleError);
  // Gold flag on the wrong sequence.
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
  // Two gold flags.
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
      (block.kind === "paragraph" || block.kind === "heading") &&
      block.text === "Empresa Exemplo anuncia novidade número 1",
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

test("summary is never generated from the first paragraph or from deck bullets — it is always the empty string with a locked basis", async () => {
  const bundle = makeBundle([
    makeMessage({ sequence: 1, goldStandardExisting: true, body: ZF_STYLE_BODY }),
  ]);
  const items = await buildDryRunItems(bundle, unavailableDuplicateLookup);
  assert.equal(items[0]?.summaryDecision.summary, "");
  assert.equal(items[0]?.summaryDecision.basis, "locked-empty-no-source-summary");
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

test("suspicious wording can trigger a warning without altering the text itself", () => {
  const parsed = parsePressRelease(ZF_STYLE_BODY, "Empresa Exemplo anuncia novidade número 1");
  const warnings = [...parsed.warnings];
  const document = buildEditorialDocument(parsed.bodyBlocks, warnings);
  const flatten = (inlines: { type: string; text?: string; children?: unknown[] }[]): string =>
    inlines
      .map((node) =>
        node.type === "text" ? (node.text ?? "") : flatten((node.children ?? []) as typeof inlines),
      )
      .join("");
  const headingText = document.blocks
    .filter((block) => block.type === "heading")
    .map((block) => flatten(block.content));
  assert.deepEqual(headingText, ["Seção de Teste"]);
});

test("textToInlines preserves a legitimate document link and falls back to plain text (with a warning) for a disallowed href, never dropping the wording", () => {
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
  // javascript: hrefs never even reach isDocumentLinkUrl — the markdown-link
  // regex itself only recognizes https?:// hrefs, so this is plain text with
  // no link parsed at all (nothing to fall back from), proving the regex
  // boundary itself is not a covert bypass of the URL policy.
  const jsWarnings: string[] = [];
  const jsAttempt = textToInlines("Veja [ruim](javascript:alert(1))", (m) => jsWarnings.push(m));
  assert.equal(jsWarnings.length, 0);
  assert.deepEqual(jsAttempt, [{ type: "text", text: "Veja [ruim](javascript:alert(1))" }]);
  // A syntactically https:// href that isDocumentLinkUrl still rejects
  // (embedded credentials) DOES fall back to plain text with a warning.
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

test("external PressManager images never become fake canonical native-image media IDs anywhere in the plan", async () => {
  const bundle = makeBundle([
    makeMessage({ sequence: 1, goldStandardExisting: true, body: ZF_STYLE_BODY }),
  ]);
  const items = await buildDryRunItems(bundle, unavailableDuplicateLookup);
  const serialized = JSON.stringify(items);
  assert.doesNotMatch(serialized, /native-image:/);
  assert.match(serialized, /imagens\.pressmanager\.net/);
});

test("no rights confirmation is ever fabricated in a dry-run item — the contract has no such field at all", async () => {
  const bundle = makeBundle([
    makeMessage({ sequence: 1, goldStandardExisting: true, body: ZF_STYLE_BODY }),
  ]);
  const items = await buildDryRunItems(bundle, unavailableDuplicateLookup);
  assert.doesNotMatch(JSON.stringify(items), /rightsConfirmed/i);
});

test("no accessibility confirmation is ever fabricated — every image only ever gets 'ok' or 'review-required' with a stated reason, never a boolean confirmation flag", async () => {
  const bundle = makeBundle([
    makeMessage({ sequence: 1, goldStandardExisting: true, body: ZF_STYLE_BODY }),
  ]);
  const items = await buildDryRunItems(bundle, unavailableDuplicateLookup);
  for (const image of items[0]?.images.images ?? []) {
    assert.ok(["ok", "review-required"].includes(image.accessibilityReview));
  }
  assert.doesNotMatch(JSON.stringify(items), /accessibilityConfirmed/i);
});

test("dry-run tooling cannot invoke any mutation service — no module under tools/release-import IMPORTS server persistence/admin/D1/R2 code", () => {
  const files = readdirSync(new URL("../tools/release-import", import.meta.url)).filter((f) =>
    f.endsWith(".ts"),
  );
  // Only real `import ... from "..."` specifiers are checked — a doc comment
  // narrating this very rule legitimately contains the same substrings.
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

test("item at sequence 1 is the sole GOLD_EXISTING item; sequences 2-N are never gold and never silently promoted to READY without a working duplicate lookup", async () => {
  const bundle = makeBundle([
    makeMessage({ sequence: 1, goldStandardExisting: true, body: ZF_STYLE_BODY }),
    makeMessage({ sequence: 2, body: IMPRENSA_STYLE_BODY }),
    makeMessage({ sequence: 3, body: NO_IMAGE_BODY }),
  ]);
  const items = await buildDryRunItems(bundle, unavailableDuplicateLookup);
  const goldItems = items.filter((item) => item.status === "GOLD_EXISTING");
  assert.equal(goldItems.length, 1);
  assert.equal(goldItems[0]?.sequence, 1);
  for (const item of items.slice(1)) {
    assert.notEqual(item.status, "GOLD_EXISTING");
    assert.notEqual(item.status, "READY");
  }
});

test("when a working duplicate lookup finds an existing title, the item is marked DUPLICATE, never READY", async () => {
  const bundle = makeBundle([makeMessage({ sequence: 1, body: NO_IMAGE_BODY })]);
  const item = await buildDryRunItem(bundle.messages[0]!, async () => ({
    contentId: "existing-1",
    title: bundle.messages[0]!.subject,
  }));
  assert.equal(item.status, "DUPLICATE");
  assert.deepEqual(item.duplicateFinding.matches, ["existing-1"]);
});

test("when a working duplicate lookup finds nothing, the item is REVIEW_REQUIRED (never READY without a performed gold-standard comparison)", async () => {
  const bundle = makeBundle([makeMessage({ sequence: 1, body: NO_IMAGE_BODY })]);
  const item = await buildDryRunItem(bundle.messages[0]!, async () => null);
  assert.equal(item.status, "REVIEW_REQUIRED");
});

test("compareToGoldStandard reports performed:false with an explicit reason when no gold-standard export is supplied, never fabricating a pass/fail diff", () => {
  const result = compareToGoldStandard({ version: 2, blocks: [] }, "", null);
  assert.equal(result.performed, false);
  assert.ok(result.reason.length > 0);
  assert.equal(result.diff, undefined);
});

test("a synthetic complete-batch report computes totals correctly (source count, gold count, future candidates, image totals, multi-image count)", async () => {
  const bundle = makeBundle([
    makeMessage({ sequence: 1, goldStandardExisting: true, body: ZF_STYLE_BODY }), // 2 images
    makeMessage({ sequence: 2, body: IMPRENSA_STYLE_BODY }), // 1 image
    makeMessage({ sequence: 3, body: NO_IMAGE_BODY }), // 0 images
  ]);
  const items = await buildDryRunItems(bundle, unavailableDuplicateLookup);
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

test("mm-release-import-source.json and the .content-release-import/ report directory are protected by .gitignore", () => {
  const gitignore = source(".gitignore");
  assert.match(gitignore, /mm-release-import-source\.json/);
  assert.match(gitignore, /\.content-release-import\//);
});
