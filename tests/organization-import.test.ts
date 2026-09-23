import assert from "node:assert/strict";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { withLocalMedia, type LocalMediaContext } from "./helpers/local-media.ts";
import { minimalPng } from "./helpers/image-fixtures.ts";
import { createEditorialServices } from "../src/server/editorial/runtime/services.ts";
import { createMediaAsset } from "../src/server/editorial/persistence/media-assets.ts";
import {
  organizationReviewWrites,
  proposedOrganizationSlug,
} from "../src/server/editorial/persistence/organizations.ts";
import {
  mediaObjectKey,
  nativeMediaId,
  sha256Hex,
} from "../src/server/editorial/media/identity.ts";
import { parseImageDimensions, sniffImageType } from "../src/server/editorial/media/sniff.ts";
import { contentFingerprint } from "../src/content/fingerprint.ts";
import { CANONICAL_EMPTY_ORGANIZATION_BODY } from "../src/content/validation/organization-body.ts";
import type { OrganizationDraftMetadata } from "../src/server/editorial/validation/organization.ts";
import type { D1Database, D1PreparedStatement } from "../src/server/editorial/db/d1-types.ts";
import type { R2Bucket } from "../src/server/editorial/db/r2-types.ts";
import worker, { type Env } from "../tools/organization-import/worker.ts";
import {
  BASELINE_ORGANIZATION_NAMES,
  CREATE_ROWS,
  EXCLUDED_BRAND_NAMES,
  FPT_UPDATE_RULE,
  KEEP_AS_IS_HISTORICAL_NAMES,
  LOCKED_CURRENT_NAMES,
  REVIEW_BRAND_NAMES,
  canonicalManifest,
  computeManifestSha256,
  mediaIdForRow,
  nameKey,
} from "../tools/organization-import/manifest.ts";
import {
  PRODUCTION_D1_DATABASE_ID,
  parseJsonc,
  productionConfigProblems,
  readTrackedWorkerConfig,
  workerUrlProblem,
  type ImportWorkerConfig,
} from "../tools/organization-import/config.ts";
import { checkLocalAssets, REPO_ROOT } from "../tools/organization-import/local-assets.ts";
import {
  MAX_LOGO_BASE64_LENGTH,
  MAX_REQUEST_BYTES,
  baselineFingerprint,
  decodeLogoBase64,
  encodeLogoBase64,
  verifyLogoBytes,
  type ApplyOneResponseBody,
  type PostflightResponseBody,
  type PreflightResponseBody,
  type VerifiedLogo,
} from "../tools/organization-import/protocol.ts";
import {
  IMPORT_ACTOR_ID,
  SNAPSHOT_STATEMENTS,
  expectedCreateMetadata,
  expectedShellMetadata,
  importContentId,
} from "../tools/organization-import/core.ts";
import { runClient, type ClientOptions } from "../tools/organization-import/client-cli.ts";
import { baselinePath, loadLedger } from "../tools/organization-import/ledger.ts";
import { writeFileSync as writeFile } from "node:fs";

// ---------------------------------------------------------------------------
// Synthetic fixtures ONLY — baseline records below mirror the owner-confirmed
// production NAMES so the importer's guards can be exercised; every other
// value (IDs, logos, summaries) is synthetic and never real client content.
// ---------------------------------------------------------------------------

/** Pinned: any manifest edit must be a deliberate, reviewed change here too. */
const FROZEN_MANIFEST_SHA256 = "bef24bc20fd14e8482c6f99b57214cbe892b0dd57a1c0a56e77934b9b13fbcaf";

const TOKEN = "synthetic-organization-import-token";
const WORKER_URL = "https://mm-editorial-organization-import-once.synthetic.workers.dev";
const SEED_ACTOR = "seed-editor";
const SEED_NOW = "2026-01-01T00:00:00.000Z";

type Fixture = Awaited<ReturnType<typeof withFixture>>;

async function putMedia(local: LocalMediaContext, bytes: Uint8Array, uploadedBy = SEED_ACTOR) {
  const contentHash = await sha256Hex(bytes);
  const mediaId = nativeMediaId(contentHash);
  const mimeType = sniffImageType(bytes)!;
  const { width, height } = parseImageDimensions(bytes, mimeType)!;
  await local.bucket.put(mediaObjectKey(mediaId), bytes, {
    httpMetadata: { contentType: mimeType },
  });
  await createMediaAsset(local.db, {
    mediaId,
    objectKey: mediaObjectKey(mediaId),
    contentHash,
    mimeType,
    byteSize: bytes.byteLength,
    width,
    height,
    uploadedBy,
    now: SEED_NOW,
  });
  return mediaId;
}

async function seedOrganization(
  local: LocalMediaContext,
  input: {
    name: string;
    status: "current" | "historical";
    sector?: string;
    logo?: { mediaId: string; width: number; height: number };
    publish?: boolean;
  },
) {
  const services = createEditorialServices(local.db);
  const contentId = `seed-${proposedOrganizationSlug(input.name)}`;
  const metadata: OrganizationDraftMetadata = {
    name: input.name,
    summary: `Resumo sintético de ${input.name}.`,
    ...(input.sector ? { sector: input.sector } : {}),
    slug: proposedOrganizationSlug(input.name),
    mmRelationship: { status: input.status, source: { system: "native" } },
    ...(input.logo
      ? {
          logo: {
            mediaId: input.logo.mediaId,
            alt: `Logotipo sintético ${input.name}`,
            sourceDimensions: { width: input.logo.width, height: input.logo.height },
          },
        }
      : {}),
  };
  await services.organizations.drafts.create({ contentId, metadata, now: SEED_NOW });
  let version = 1;
  if (input.logo) {
    const saved = await services.organizations.drafts.save({
      contentId,
      expectedVersion: 1,
      metadata,
      confirmations: await organizationReviewWrites(
        metadata,
        { rightsConfirmed: true, accessibilityConfirmed: true },
        [],
        SEED_ACTOR,
        SEED_NOW,
      ),
      now: SEED_NOW,
    });
    assert.equal(saved.ok, true);
    version = 2;
  }
  if (input.publish ?? true) {
    const published = await services.organizations.publication.publish(
      contentId,
      version,
      SEED_ACTOR,
      SEED_NOW,
    );
    assert.equal(published.ok, true, `publish ${input.name}`);
  }
  return contentId;
}

/** The owner-confirmed 10-Organization production baseline, synthetic values. */
async function seedBaseline(local: LocalMediaContext, options?: { fptSector?: string }) {
  const fptLogo = await putMedia(local, minimalPng(1200, 476));
  const ids = new Map<string, string>();
  for (const name of BASELINE_ORGANIZATION_NAMES) {
    const isFpt = name === FPT_UPDATE_RULE.name;
    ids.set(
      name,
      await seedOrganization(local, {
        name,
        status: LOCKED_CURRENT_NAMES.includes(name) ? "current" : "historical",
        ...(isFpt && options?.fptSector ? { sector: options.fptSector } : {}),
        ...(isFpt ? { logo: { mediaId: fptLogo, width: 1200, height: 476 } } : {}),
      }),
    );
  }
  return { ids, fptLogo };
}

/** Counts every D1 statement execution (batch = one per statement) and
 * every R2 call the Worker makes, and can inject a one-shot D1 fault for a
 * SQL pattern (the failing statement/batch never executes). Wraps ONLY the
 * Worker's env bindings — the test's own direct `services` are never counted. */
type OperationCounter = { d1: number; r2: number; r2Puts: number; reset(): void };

function countingBindings(db: D1Database, bucket: R2Bucket) {
  const counter: OperationCounter = {
    d1: 0,
    r2: 0,
    r2Puts: 0,
    reset() {
      this.d1 = 0;
      this.r2 = 0;
      this.r2Puts = 0;
    },
  };
  const faults: RegExp[] = [];
  const inner = new WeakMap<object, { statement: D1PreparedStatement; sql: string }>();
  const maybeFault = (sql: string) => {
    const index = faults.findIndex((pattern) => pattern.test(sql));
    if (index >= 0) {
      faults.splice(index, 1);
      throw new Error("synthetic D1 fault");
    }
  };
  const wrap = (statement: D1PreparedStatement, sql: string): D1PreparedStatement => {
    const wrapped: D1PreparedStatement = {
      bind: (...values) => wrap(statement.bind(...values), sql),
      run: async () => (maybeFault(sql), counter.d1++, statement.run()),
      all: async () => (maybeFault(sql), counter.d1++, statement.all()),
      first: async (column?: string) => (maybeFault(sql), counter.d1++, statement.first(column)),
    };
    inner.set(wrapped, { statement, sql });
    return wrapped;
  };
  const countedDb: D1Database = {
    prepare: (query) => wrap(db.prepare(query), query),
    batch: async (statements) => {
      const unwrapped = statements.map((statement) => inner.get(statement)!);
      for (const item of unwrapped) maybeFault(item.sql);
      counter.d1 += statements.length;
      return db.batch(unwrapped.map((item) => item.statement));
    },
    exec: (query) => (counter.d1++, db.exec(query)),
  };
  const countedBucket: R2Bucket = {
    put: (key, value, options) => (counter.r2++, counter.r2Puts++, bucket.put(key, value, options)),
    get: (key) => (counter.r2++, bucket.get(key)),
    head: (key) => (counter.r2++, bucket.head(key)),
  };
  return {
    db: countedDb,
    bucket: countedBucket,
    counter,
    /** The next statement matching `pattern` throws instead of executing. */
    failNext: (pattern: RegExp) => faults.push(pattern),
  };
}

async function withFixture(options?: { fptSector?: string; seed?: boolean }) {
  const local = await withLocalMedia();
  const services = createEditorialServices(local.db);
  const manifestSha = await computeManifestSha256();
  const counted = countingBindings(local.db, local.bucket);
  const env: Env = {
    EDITORIAL_DB: counted.db,
    EDITORIAL_MEDIA: counted.bucket,
    ORGANIZATION_IMPORT_TOKEN: TOKEN,
    ORGANIZATION_IMPORT_MANIFEST_SHA: manifestSha,
  };
  const seeded = options?.seed === false ? null : await seedBaseline(local, options);
  const calls: string[] = [];
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    calls.push(new URL(request.url).pathname);
    return worker.fetch(request, env);
  }) as typeof fetch;
  const call = async <T>(route: string, body: unknown, token = TOKEN) =>
    (await (
      await worker.fetch(
        new Request(`${WORKER_URL}${route}`, {
          method: "POST",
          headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
          body: JSON.stringify(body),
        }),
        env,
      )
    ).json()) as T;
  const ledgerDir = mkdtempSync(path.join(tmpdir(), "organization-import-ledger-"));
  const ledgerPath = path.join(ledgerDir, "ledger.json");
  const logs: string[] = [];
  const clientOptions = (overrides: Partial<ClientOptions> = {}): ClientOptions => ({
    mode: "apply",
    workerUrl: WORKER_URL,
    token: TOKEN,
    confirm: manifestSha,
    confirmLogoRights: manifestSha,
    ledgerPath,
    fetchImpl,
    log: (line) => logs.push(line),
    ...overrides,
  });
  return {
    local,
    services,
    env,
    manifestSha,
    seeded,
    counter: counted.counter,
    failNext: counted.failNext,
    calls,
    fetchImpl,
    call,
    ledgerPath,
    logs,
    clientOptions,
    close: async () => {
      await local.close();
      rmSync(ledgerDir, { recursive: true, force: true });
    },
  };
}

async function logoBytes(sourceBrandId: string) {
  const row = CREATE_ROWS.find((candidate) => candidate.sourceBrandId === sourceBrandId)!;
  return new Uint8Array(readFileSync(path.join(REPO_ROOT, row.logo.sourcePath)));
}

async function preflight(f: Fixture) {
  const result = await f.call<PreflightResponseBody>("/preflight", {
    manifestSha256: f.manifestSha,
  });
  assert.equal(result.ok, true, JSON.stringify(result));
  return result as Extract<PreflightResponseBody, { ok: true }>;
}

async function applyCreate(f: Fixture, sourceBrandId: string, baselineFingerprint: string) {
  return f.call<ApplyOneResponseBody>("/apply-one", {
    manifestSha256: f.manifestSha,
    confirmLogoRightsSha256: f.manifestSha,
    baselineFingerprint,
    operation: {
      kind: "create",
      sourceBrandId,
      logoBase64: encodeLogoBase64(await logoBytes(sourceBrandId)),
    },
  });
}

async function applyFpt(f: Fixture, baselineFingerprint: string) {
  return f.call<ApplyOneResponseBody>("/apply-one", {
    manifestSha256: f.manifestSha,
    confirmLogoRightsSha256: f.manifestSha,
    baselineFingerprint,
    operation: { kind: "update-fpt" },
  });
}

const TABLES = [
  "organizations",
  "organization_drafts",
  "organization_revisions",
  "organization_canonical_urls",
  "organization_publication_head",
  "organization_publication_events",
  "organization_media_review_confirmations",
  "media_assets",
] as const;

async function databaseState(local: LocalMediaContext) {
  const state: Record<string, unknown> = {};
  for (const table of TABLES)
    state[table] = (await local.db
      .prepare(`SELECT COUNT(*) AS n FROM ${table}`)
      .first<{ n: number }>())!.n;
  // Rows only — D1 result `meta` (duration, rows_read) varies per read.
  state["drafts"] = (
    await local.db
      .prepare(
        "SELECT content_id, version, updated_at, metadata_json FROM organization_drafts ORDER BY content_id",
      )
      .all()
  ).results;
  state["r2"] = await Promise.all(
    CREATE_ROWS.map(async (row) => !!(await local.bucket.head(mediaObjectKey(mediaIdForRow(row))))),
  );
  return JSON.stringify(state);
}

async function count(local: LocalMediaContext, table: (typeof TABLES)[number]) {
  return (await local.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first<{ n: number }>())!.n;
}

async function findBySlug(f: Fixture, slug: string) {
  const row = await f.local.db
    .prepare(
      "SELECT content_id FROM organization_drafts WHERE json_extract(metadata_json, '$.slug') = ?",
    )
    .bind(slug)
    .all<{ content_id: string }>();
  return row.results.map((item) => item.content_id);
}

// ===========================================================================
// 1–3. Frozen manifest
// ===========================================================================

test("frozen manifest: exactly 21 CREATE rows + 1 FPT UPDATE_EXISTING rule, all unique", () => {
  assert.equal(CREATE_ROWS.length, 21);
  const operations = canonicalManifest().operations;
  assert.equal(operations.length, 22);
  assert.equal(operations.filter((op) => op.operation === "CREATE").length, 21);
  assert.deepEqual(
    operations.filter((op) => op.operation !== "CREATE"),
    [{ ...FPT_UPDATE_RULE }],
  );
  assert.equal(FPT_UPDATE_RULE.targetSector, "Automotivo");
  for (const key of ["sourceBrandId", "name", "slug"] as const)
    assert.equal(new Set(CREATE_ROWS.map((row) => row[key])).size, 21, `unique ${key}`);
  assert.equal(new Set(CREATE_ROWS.map(mediaIdForRow)).size, 21, "unique media IDs");
  for (const row of CREATE_ROWS) {
    // The canonical Admin create derives the slug from the name — they must agree.
    assert.equal(proposedOrganizationSlug(row.name), row.slug, row.sourceBrandId);
    assert.equal(row.name.trim(), row.name);
    assert.equal(row.summary.trim(), row.summary);
    assert.ok(row.sector && row.summary && row.logo.alt);
  }
  const manifestOps = operations.slice(0, 21) as unknown as {
    relationshipStatus: string;
    periodStart: string;
    periodEnd: string;
    highlights: unknown[];
  }[];
  for (const op of manifestOps) {
    assert.equal(op.relationshipStatus, "historical");
    assert.equal(op.periodStart, "");
    assert.equal(op.periodEnd, "");
    assert.deepEqual(op.highlights, []);
  }
  assert.deepEqual([...LOCKED_CURRENT_NAMES].sort(), [
    "ACAV",
    "FOTON",
    "Grupo SVD",
    "Grupo ZF",
    "Librelato",
  ]);
  assert.equal(BASELINE_ORGANIZATION_NAMES.length, 10);
  assert.deepEqual(
    [...BASELINE_ORGANIZATION_NAMES].sort(),
    [...LOCKED_CURRENT_NAMES, ...KEEP_AS_IS_HISTORICAL_NAMES, FPT_UPDATE_RULE.name].sort(),
  );
});

test("REVIEW and EXCLUDE brands cannot enter the write set", () => {
  assert.equal(REVIEW_BRAND_NAMES.length, 8);
  assert.equal(EXCLUDED_BRAND_NAMES.length, 2);
  const blocked = [...REVIEW_BRAND_NAMES, ...EXCLUDED_BRAND_NAMES];
  const createNames = new Set(CREATE_ROWS.map((row) => nameKey(row.name)));
  const createSlugs = new Set(CREATE_ROWS.map((row) => row.slug));
  for (const name of blocked) {
    assert.equal(createNames.has(nameKey(name)), false, name);
    assert.equal(createSlugs.has(proposedOrganizationSlug(name)), false, name);
    assert.equal(nameKey(FPT_UPDATE_RULE.name) === nameKey(name), false);
  }
  const paths = CREATE_ROWS.map((row) => row.logo.sourcePath.toLowerCase());
  for (const fragment of [
    "trw",
    "wabco",
    "malabar",
    "petra",
    "rodomodal",
    "bmcomm",
    "fretes",
    "caravana",
    "siga-bem",
    "road-expo",
  ])
    assert.equal(
      paths.some((p) => path.basename(p).includes(fragment)),
      false,
      fragment,
    );
  // The FPT update never uploads a logo, least of all the historical fpt.png.
  assert.equal(
    paths.some((p) => p.includes("fpt")),
    false,
  );
});

test("manifest SHA-256 is deterministic, canonical and pinned", async () => {
  const sha = await computeManifestSha256();
  assert.match(sha, /^[0-9a-f]{64}$/);
  assert.equal(await contentFingerprint(canonicalManifest()), sha);
  assert.equal(await contentFingerprint(canonicalManifest()), sha);
  assert.equal(sha, FROZEN_MANIFEST_SHA256);
  const tampered = canonicalManifest();
  (tampered.operations[0] as { summary: string }).summary += " ";
  assert.notEqual(await contentFingerprint(tampered), sha);
});

// ===========================================================================
// 4–7. Local logo preflight
// ===========================================================================

test("every approved logo exists, sniffs from bytes, and matches manifest dimensions/SHA/media ID", async () => {
  const result = await checkLocalAssets(REPO_ROOT);
  assert.equal(result.ok, true, result.ok ? "" : result.problems.join("\n"));
  if (!result.ok) return;
  assert.equal(result.logos.size, 21);
  for (const row of CREATE_ROWS) {
    const logo: VerifiedLogo = result.logos.get(row.sourceBrandId)!;
    assert.equal(logo.mimeType, row.logo.mimeType);
    assert.equal(logo.width, row.logo.width);
    assert.equal(logo.height, row.logo.height);
    assert.equal(logo.mediaId, nativeMediaId(row.logo.sha256));
    assert.equal(sniffImageType(logo.bytes), row.logo.mimeType, "MIME comes from bytes");
  }
  assert.equal(
    CREATE_ROWS.find((row) => row.sourceBrandId === "brand-assobens")!.logo.mimeType,
    "image/jpeg",
  );
});

test("verifyLogoBytes rejects wrong bytes by sniff, dimensions, size and SHA — never trusting the extension", async () => {
  const toyota = CREATE_ROWS.find((row) => row.sourceBrandId === "brand-toyota")!;
  const assobens = CREATE_ROWS.find((row) => row.sourceBrandId === "brand-assobens")!;
  // PNG bytes under a row approved as JPEG.
  assert.equal((await verifyLogoBytes(assobens, await logoBytes("brand-toyota"))).ok, false);
  // Right format, wrong dimensions.
  assert.equal((await verifyLogoBytes(toyota, minimalPng(10, 10))).ok, false);
  // Right format + dimensions, different bytes.
  const forged = minimalPng(toyota.logo.width, toyota.logo.height);
  const forgedResult = await verifyLogoBytes(toyota, forged);
  assert.equal(forgedResult.ok, false);
  assert.equal((await verifyLogoBytes(toyota, new Uint8Array(0))).ok, false);
  assert.equal((await verifyLogoBytes(toyota, new TextEncoder().encode("<svg/>"))).ok, false);
  assert.equal((await verifyLogoBytes(toyota, await logoBytes("brand-toyota"))).ok, true);
});

test("logo transport is strict, canonical and bounded", async () => {
  const bytes = await logoBytes("brand-scania");
  assert.deepEqual(decodeLogoBase64(encodeLogoBase64(bytes)), bytes);
  assert.equal(decodeLogoBase64(""), null);
  assert.equal(decodeLogoBase64("not base64!"), null);
  assert.equal(decodeLogoBase64(123), null);
  assert.equal(decodeLogoBase64("A".repeat(200_000)), null);
  assert.equal(decodeLogoBase64("QUJD\n"), null);
});

test("wrong local asset bytes abort the client before any request reaches production", async () => {
  const repoCopy = mkdtempSync(path.join(tmpdir(), "organization-import-repo-"));
  try {
    for (const row of CREATE_ROWS)
      cpSync(path.join(REPO_ROOT, row.logo.sourcePath), path.join(repoCopy, row.logo.sourcePath));
    writeFileSync(path.join(repoCopy, "public/logos/noma.png"), minimalPng(109, 31));
    const calls: string[] = [];
    const logs: string[] = [];
    const exit = await runClient({
      mode: "preflight",
      workerUrl: WORKER_URL,
      token: TOKEN,
      confirm: null,
      confirmLogoRights: null,
      ledgerPath: path.join(repoCopy, "ledger.json"),
      repoRoot: repoCopy,
      fetchImpl: (async (input: RequestInfo | URL) => {
        calls.push(String(input));
        throw new Error("must not be called");
      }) as typeof fetch,
      log: (line) => logs.push(line),
    });
    assert.equal(exit, 1);
    assert.deepEqual(calls, []);
    assert.ok(logs.some((line) => line.includes("brand-noma")));
  } finally {
    rmSync(repoCopy, { recursive: true, force: true });
  }
});

// ===========================================================================
// 8, 9, 31. Gates: manifest SHA, rights confirmation, production config
// ===========================================================================

test("wrong manifest SHA fails closed at the client and the Worker, with zero writes", async () => {
  const f = await withFixture();
  try {
    const before = await databaseState(f.local);
    const exit = await runClient(f.clientOptions({ confirm: "0".repeat(64) }));
    assert.equal(exit, 1);
    assert.deepEqual(f.calls, []);

    const wrong = await f.call<{ ok: boolean; reason: string }>("/preflight", {
      manifestSha256: "0".repeat(64),
    });
    assert.equal(wrong.ok, false);
    const wrongApply = await f.call<{ ok: boolean }>("/apply-one", {
      manifestSha256: "0".repeat(64),
      confirmLogoRightsSha256: "0".repeat(64),
      baselineFingerprint: "x",
      operation: { kind: "update-fpt" },
    });
    assert.equal(wrongApply.ok, false);

    // A Worker whose pinned secret does not match its compiled manifest refuses everything.
    f.env.ORGANIZATION_IMPORT_MANIFEST_SHA = "f".repeat(64);
    const misconfigured = await f.call<{ ok: boolean }>("/preflight", {
      manifestSha256: "f".repeat(64),
    });
    assert.equal(misconfigured.ok, false);
    delete f.env.ORGANIZATION_IMPORT_MANIFEST_SHA;
    assert.equal(
      (await f.call<{ ok: boolean }>("/preflight", { manifestSha256: f.manifestSha })).ok,
      false,
    );
    f.env.ORGANIZATION_IMPORT_MANIFEST_SHA = f.manifestSha;
    assert.equal(
      (await f.call<{ ok: boolean }>("/preflight", { manifestSha256: f.manifestSha }, "wrong")).ok,
      false,
    );
    delete f.env.ORGANIZATION_IMPORT_TOKEN;
    assert.equal(
      (await f.call<{ ok: boolean }>("/preflight", { manifestSha256: f.manifestSha })).ok,
      false,
    );
    assert.equal(await databaseState(f.local), before);
  } finally {
    await f.close();
  }
});

test("missing or wrong logo rights confirmation blocks apply at the client and the Worker", async () => {
  const f = await withFixture();
  try {
    const before = await databaseState(f.local);
    assert.equal(await runClient(f.clientOptions({ confirmLogoRights: null })), 1);
    assert.equal(await runClient(f.clientOptions({ confirmLogoRights: "a".repeat(64) })), 1);
    assert.deepEqual(f.calls, []);
    const { baselineFingerprint } = await preflight(f);
    const result = await f.call<ApplyOneResponseBody>("/apply-one", {
      manifestSha256: f.manifestSha,
      baselineFingerprint,
      operation: {
        kind: "create",
        sourceBrandId: "brand-toyota",
        logoBase64: encodeLogoBase64(await logoBytes("brand-toyota")),
      },
    });
    assert.equal(result.ok, false);
    assert.equal(await databaseState(f.local), before);
  } finally {
    await f.close();
  }
});

test("production config guard: tracked Worker config is exactly production; any drift fails before contact", async () => {
  const tracked = readTrackedWorkerConfig();
  assert.deepEqual(productionConfigProblems(tracked), []);
  const d1 = tracked.d1_databases![0]!;
  const variants: ImportWorkerConfig[] = [
    { ...tracked, name: "mm-editorial" },
    { ...tracked, d1_databases: [{ ...d1, database_name: "mm-editorial-staging" }] },
    { ...tracked, d1_databases: [{ ...d1, database_id: "00000000-0000-0000-0000-000000000000" }] },
    {
      ...tracked,
      r2_buckets: [{ binding: "EDITORIAL_MEDIA", bucket_name: "mm-editorial-staging-media" }],
    },
    { ...tracked, routes: [{ pattern: "mmeditorial.com.br/*" }] },
    { ...tracked, workers_dev: false },
    { ...tracked, d1_databases: [d1, d1] },
  ];
  for (const variant of variants) assert.notDeepEqual(productionConfigProblems(variant), []);
  assert.equal(d1.database_id, PRODUCTION_D1_DATABASE_ID);
  assert.equal((parseJsonc('{\n  // c\n  "a": [1,],\n}') as { a: number[] }).a[0], 1);

  assert.equal(workerUrlProblem(WORKER_URL), null);
  for (const bad of [
    "http://mm-editorial-organization-import-once.x.workers.dev",
    "https://mm-editorial.x.workers.dev",
    "https://mmeditorial.com.br",
    "https://mm-editorial-organization-import-once.x.workers.dev/preflight",
    "https://user:pw@mm-editorial-organization-import-once.x.workers.dev",
    "not a url",
  ])
    assert.notEqual(workerUrlProblem(bad), null, bad);

  const calls: string[] = [];
  const exit = await runClient({
    mode: "preflight",
    workerUrl: WORKER_URL,
    token: TOKEN,
    confirm: null,
    confirmLogoRights: null,
    ledgerPath: path.join(tmpdir(), "unused-organization-import-ledger.json"),
    readConfig: () => variants[1]!,
    fetchImpl: (async (input: RequestInfo | URL) => {
      calls.push(String(input));
      throw new Error("must not be called");
    }) as typeof fetch,
    log: () => {},
  });
  assert.equal(exit, 1);
  assert.deepEqual(calls, []);
});

// ===========================================================================
// 10–14. Preflight: read-only, baseline, locked clients, duplicates
// ===========================================================================

test("preflight is read-only and plans exactly 21 CREATE + 21 UPLOAD_MEDIA + FPT UPDATE + 9 NO_OP", async () => {
  const f = await withFixture();
  try {
    const before = await databaseState(f.local);
    const result = await preflight(f);
    assert.deepEqual(result.blockers, []);
    const actions = (name: string) => result.plan.filter((line) => line.action === name).length;
    assert.equal(actions("CREATE"), 21);
    assert.equal(actions("UPLOAD_MEDIA"), 21);
    assert.equal(actions("UPDATE_EXISTING"), 1);
    assert.equal(actions("NO_OP_BASELINE"), 9);
    assert.equal(result.plan.length, 52);
    assert.equal(result.baseline.length, 10);
    assert.equal(result.manifestSha256, f.manifestSha);
    // The CLI preflight is equally read-only.
    assert.equal(await runClient(f.clientOptions({ mode: "preflight" })), 0);
    assert.equal(existsSync(f.ledgerPath), false);
    assert.equal(existsSync(baselinePath(f.ledgerPath)), false);
    assert.equal(await databaseState(f.local), before);
  } finally {
    await f.close();
  }
});

test("empty or incomplete production state fails preflight", async () => {
  const f = await withFixture({ seed: false });
  try {
    const result = await preflight(f);
    assert.equal(result.blockers.length >= 10, true);
    assert.ok(result.blockers.some((b) => b.includes('"ACAV" must exist exactly once')));
  } finally {
    await f.close();
  }
});

test("an unknown 11th Organization fails preflight; an exact reconciled manifest draft does not", async () => {
  const f = await withFixture();
  try {
    const { baselineFingerprint } = await preflight(f);
    const created = await applyCreate(f, "brand-becomex", baselineFingerprint);
    assert.equal(created.ok, true, JSON.stringify(created));
    const afterOne = await preflight(f);
    assert.deepEqual(afterOne.blockers, []);
    assert.ok(
      afterOne.plan.some((l) => l.action === "RECONCILED" && l.sourceBrandId === "brand-becomex"),
    );
    assert.ok(
      afterOne.plan.some((l) => l.action === "REUSE_MEDIA" && l.sourceBrandId === "brand-becomex"),
    );

    await seedOrganization(f.local, { name: "TRW", status: "historical", publish: false });
    const withUnknown = await preflight(f);
    assert.ok(withUnknown.blockers.some((b) => b.includes('Unknown Organization "TRW"')));
    const blocked = await applyCreate(f, "brand-toyota", baselineFingerprint);
    assert.equal(blocked.ok, false);
    assert.deepEqual(await findBySlug(f, "toyota"), []);
  } finally {
    await f.close();
  }
});

test("a trashed Organization fails preflight", async () => {
  const f = await withFixture();
  try {
    await seedOrganization(f.local, { name: "Toyota", status: "historical", publish: false });
    await f.local.db
      .prepare("UPDATE organization_drafts SET trashed_at = ?, trashed_by = ? WHERE content_id = ?")
      .bind(SEED_NOW, SEED_ACTOR, "seed-toyota")
      .run();
    const result = await preflight(f);
    assert.ok(result.blockers.some((b) => b.includes("is in Trash")));
  } finally {
    await f.close();
  }
});

test("locked current-client drift fails preflight (draft or published revision)", async () => {
  const f = await withFixture();
  try {
    const services = f.services;
    const id = f.seeded!.ids.get("ACAV")!;
    const draft = (await services.organizations.drafts.get(id))!;
    await services.organizations.drafts.save({
      contentId: id,
      expectedVersion: draft.version,
      metadata: {
        ...draft.metadata,
        mmRelationship: { status: "historical", source: { system: "native" } },
      },
      confirmations: [],
      now: SEED_NOW,
    });
    const result = await preflight(f);
    assert.ok(result.blockers.some((b) => b.includes('Locked client "ACAV" draft is not current')));
  } finally {
    await f.close();
  }
});

test("a duplicated locked client fails preflight", async () => {
  const f = await withFixture();
  try {
    await f.services.organizations.drafts.create({
      contentId: "second-grupo-zf",
      metadata: {
        name: "Grupo ZF",
        slug: "grupo-zf-2",
        mmRelationship: { status: "current", source: { system: "native" } },
      },
      now: SEED_NOW,
    });
    const result = await preflight(f);
    assert.ok(
      result.blockers.some((b) => b.includes('"Grupo ZF" must exist exactly once (found 2)')),
    );
  } finally {
    await f.close();
  }
});

test("duplicate slug and duplicate/ambiguous names fail closed", async () => {
  const slugCollision = await withFixture();
  try {
    const services = slugCollision.services;
    await services.organizations.drafts.create({
      contentId: "dup-slug",
      metadata: {
        name: "Toyota do Brasil",
        slug: "toyota",
        mmRelationship: { status: "unclassified" },
      },
      now: SEED_NOW,
    });
    const result = await preflight(slugCollision);
    assert.notDeepEqual(result.blockers, []);
    const before = await count(slugCollision.local, "organizations");
    const { baselineFingerprint } = result;
    assert.equal((await applyCreate(slugCollision, "brand-toyota", baselineFingerprint)).ok, false);
    assert.equal(await count(slugCollision.local, "organizations"), before);

    await services.organizations.drafts.create({
      contentId: "dup-slug-2",
      metadata: { name: "Outra", slug: "toyota", mmRelationship: { status: "unclassified" } },
      now: SEED_NOW,
    });
    const both = await preflight(slugCollision);
    assert.ok(both.blockers.some((b) => b.includes('Duplicate Organization slug "toyota"')));
  } finally {
    await slugCollision.close();
  }

  const nameDup = await withFixture();
  try {
    for (const [id, name, slug] of [
      ["dup-a", "Scania", "scania"],
      ["dup-b", "SCANIA", "scania-2"],
    ] as const)
      await nameDup.services.organizations.drafts.create({
        contentId: id,
        metadata: { name, slug, mmRelationship: { status: "unclassified" } },
        now: SEED_NOW,
      });
    const result = await preflight(nameDup);
    assert.ok(result.blockers.some((b) => b.includes('Duplicate Organization name "scania"')));
  } finally {
    await nameDup.close();
  }

  const ambiguous = await withFixture();
  try {
    await ambiguous.services.organizations.drafts.create({
      contentId: "ambiguous",
      metadata: { name: "Toyota", slug: "uol", mmRelationship: { status: "unclassified" } },
      now: SEED_NOW,
    });
    const result = await preflight(ambiguous);
    assert.ok(result.blockers.some((b) => b.includes("ambiguously matches")));
  } finally {
    await ambiguous.close();
  }
});

// ===========================================================================
// 15–19, 24–26. CREATE semantics, idempotency, reconciliation, media reuse
// ===========================================================================

test("CREATE makes exactly one draft with the exact approved values, empty body, confirmed review, and no publication", async () => {
  const f = await withFixture();
  try {
    const { baselineFingerprint } = await preflight(f);
    const orgsBefore = await count(f.local, "organizations");
    const publicationBefore = [
      await count(f.local, "organization_publication_head"),
      await count(f.local, "organization_publication_events"),
      await count(f.local, "organization_revisions"),
      await count(f.local, "organization_canonical_urls"),
    ];
    const result = await applyCreate(f, "brand-cbc", baselineFingerprint);
    assert.equal(result.ok, true, JSON.stringify(result));
    if (!result.ok) return;
    assert.equal(result.entry.action, "CREATED");
    assert.equal(await count(f.local, "organizations"), orgsBefore + 1);

    const row = CREATE_ROWS.find((r) => r.sourceBrandId === "brand-cbc")!;
    const draft = (await f.services.organizations.drafts.get(result.entry.contentId))!;
    assert.deepEqual(draft.metadata, expectedCreateMetadata(row));
    assert.equal(draft.metadata.logo!.alt, "CBC — Central Brasileira de Comercialização");
    assert.deepEqual(draft.body, CANONICAL_EMPTY_ORGANIZATION_BODY);
    assert.equal(draft.metadata.highlights, undefined);
    assert.equal(draft.metadata.mmRelationship.status, "historical");
    assert.equal("period" in draft.metadata.mmRelationship, false);
    assert.equal(result.entry.draftVersion, draft.version);
    assert.equal(result.entry.mediaId, mediaIdForRow(row));

    const reviews = await f.services.organizations.reviews.list(draft.contentId);
    assert.equal(reviews.length, 1);
    assert.equal(reviews[0]!.rightsConfirmedBy, IMPORT_ACTOR_ID);
    assert.equal(reviews[0]!.accessibilityConfirmedBy, IMPORT_ACTOR_ID);

    const asset = (await f.services.mediaAssets.get(mediaIdForRow(row)))!;
    assert.equal(asset.uploadedBy, IMPORT_ACTOR_ID);
    assert.equal(asset.mimeType, "image/png");
    assert.deepEqual([asset.width, asset.height], [190, 166]);

    assert.equal(await f.services.organizations.publication.get(draft.contentId), null);
    assert.deepEqual(await f.services.organizations.publication.events(draft.contentId), []);
    assert.equal(await f.services.organizations.urls.get(draft.contentId), null);
    assert.deepEqual(
      [
        await count(f.local, "organization_publication_head"),
        await count(f.local, "organization_publication_events"),
        await count(f.local, "organization_revisions"),
        await count(f.local, "organization_canonical_urls"),
      ],
      publicationBefore,
    );
    assert.equal((await f.services.organizations.public.list()).length, 10);
  } finally {
    await f.close();
  }
});

test("lost response: retrying the same CREATE reconciles and never duplicates", async () => {
  const f = await withFixture();
  try {
    const { baselineFingerprint } = await preflight(f);
    const first = await applyCreate(f, "brand-uol", baselineFingerprint); // response "lost"
    assert.equal(first.ok, true);
    const orgs = await count(f.local, "organizations");
    const media = await count(f.local, "media_assets");
    const retry = await applyCreate(f, "brand-uol", baselineFingerprint);
    assert.equal(retry.ok, true);
    if (!retry.ok || !first.ok) return;
    assert.equal(retry.entry.action, "RECONCILED");
    assert.equal(retry.entry.contentId, first.entry.contentId);
    assert.equal(retry.entry.draftFingerprint, first.entry.draftFingerprint);
    assert.equal(await count(f.local, "organizations"), orgs);
    assert.equal(await count(f.local, "media_assets"), media);
    assert.deepEqual(await findBySlug(f, "uol"), [first.entry.contentId]);
  } finally {
    await f.close();
  }
});

test("a create whose first save never landed is resumed, not duplicated", async () => {
  const f = await withFixture();
  try {
    // Exactly what the importer's canonical create leaves behind.
    const scania = CREATE_ROWS.find((row) => row.sourceBrandId === "brand-scania")!;
    const interruptedId = await importContentId(scania);
    await f.services.organizations.drafts.create({
      contentId: interruptedId,
      metadata: expectedShellMetadata(scania),
      now: SEED_NOW,
    });
    const pre = await preflight(f);
    assert.deepEqual(pre.blockers, []);
    assert.ok(
      pre.plan.some((l) => l.action === "RESUME_CREATED" && l.sourceBrandId === "brand-scania"),
    );
    const before = await count(f.local, "organizations");
    const result = await applyCreate(f, "brand-scania", pre.baselineFingerprint);
    assert.equal(result.ok, true, JSON.stringify(result));
    if (!result.ok) return;
    assert.equal(result.entry.action, "RESUMED");
    assert.equal(result.entry.contentId, interruptedId);
    assert.equal(await count(f.local, "organizations"), before);
  } finally {
    await f.close();
  }
});

test("an existing divergent draft fails closed in preflight and apply", async () => {
  const f = await withFixture();
  try {
    const { baselineFingerprint } = await preflight(f);
    const created = await applyCreate(f, "brand-ibero", baselineFingerprint);
    assert.equal(created.ok, true);
    if (!created.ok) return;
    const draft = (await f.services.organizations.drafts.get(created.entry.contentId))!;
    await f.services.organizations.drafts.save({
      contentId: draft.contentId,
      expectedVersion: draft.version,
      metadata: { ...draft.metadata, summary: "Resumo alterado manualmente." },
      confirmations: (await f.services.organizations.reviews.list(draft.contentId)).map(
        ({ contentId: _c, ...rest }) => rest,
      ),
      now: SEED_NOW,
    });
    const result = await preflight(f);
    assert.ok(result.blockers.some((b) => b.includes("brand-ibero") && b.includes("summary")));
    const versionBefore = (await f.services.organizations.drafts.get(draft.contentId))!.version;
    const retry = await applyCreate(f, "brand-ibero", baselineFingerprint);
    assert.equal(retry.ok, false);
    assert.equal(
      (await f.services.organizations.drafts.get(draft.contentId))!.version,
      versionBefore,
    );
  } finally {
    await f.close();
  }
});

test("identical media bytes already stored are reused — no second upload", async () => {
  const f = await withFixture();
  try {
    const bytes = await logoBytes("brand-toyota");
    const mediaId = await putMedia(f.local, bytes, "earlier-editor");
    const pre = await preflight(f);
    assert.ok(pre.plan.some((l) => l.action === "REUSE_MEDIA" && l.mediaId === mediaId));
    const mediaBefore = await count(f.local, "media_assets");
    const result = await applyCreate(f, "brand-toyota", pre.baselineFingerprint);
    assert.equal(result.ok, true, JSON.stringify(result));
    assert.equal(await count(f.local, "media_assets"), mediaBefore);
    assert.equal((await f.services.mediaAssets.get(mediaId))!.uploadedBy, "earlier-editor");
  } finally {
    await f.close();
  }
});

test("Worker re-verifies transported logo bytes and rejects a mismatch before any mutation", async () => {
  const f = await withFixture();
  try {
    const { baselineFingerprint } = await preflight(f);
    const before = await databaseState(f.local);
    const swapped = await f.call<ApplyOneResponseBody>("/apply-one", {
      manifestSha256: f.manifestSha,
      confirmLogoRightsSha256: f.manifestSha,
      baselineFingerprint,
      operation: {
        kind: "create",
        sourceBrandId: "brand-volkswagen",
        logoBase64: encodeLogoBase64(await logoBytes("brand-noma")),
      },
    });
    assert.equal(swapped.ok, false);
    const unknown = await f.call<ApplyOneResponseBody>("/apply-one", {
      manifestSha256: f.manifestSha,
      confirmLogoRightsSha256: f.manifestSha,
      baselineFingerprint,
      operation: { kind: "create", sourceBrandId: "brand-trw", logoBase64: "QUJD" },
    });
    assert.equal(unknown.ok, false);
    const publishAttempt = await f.call<ApplyOneResponseBody>("/apply-one", {
      manifestSha256: f.manifestSha,
      confirmLogoRightsSha256: f.manifestSha,
      baselineFingerprint,
      operation: { kind: "publish" },
    });
    assert.equal(publishAttempt.ok, false);
    const publishRoute = await f.call<{ ok: boolean }>("/publish", {
      manifestSha256: f.manifestSha,
    });
    assert.equal(publishRoute.ok, false);
    assert.equal(await databaseState(f.local), before);
  } finally {
    await f.close();
  }
});

test("apply-one refuses when baseline Organizations drifted since the run's preflight", async () => {
  const f = await withFixture();
  try {
    const { baselineFingerprint } = await preflight(f);
    const id = f.seeded!.ids.get("Iveco")!;
    const draft = (await f.services.organizations.drafts.get(id))!;
    await f.services.organizations.drafts.save({
      contentId: id,
      expectedVersion: draft.version,
      metadata: { ...draft.metadata, summary: "Outro resumo." },
      confirmations: [],
      now: SEED_NOW,
    });
    const before = await databaseState(f.local);
    assert.equal((await applyCreate(f, "brand-toyota", baselineFingerprint)).ok, false);
    assert.equal((await applyFpt(f, baselineFingerprint)).ok, false);
    assert.equal(await databaseState(f.local), before);
  } finally {
    await f.close();
  }
});

// ===========================================================================
// 20–23. FPT Industrial
// ===========================================================================

test("FPT: blank sector becomes Automotivo; logo, review, summary, relationship and publication are untouched; retry is a no-op", async () => {
  const f = await withFixture();
  try {
    const id = f.seeded!.ids.get("FPT Industrial")!;
    const before = (await f.services.organizations.drafts.get(id))!;
    const reviewsBefore = await f.services.organizations.reviews.list(id);
    const headBefore = await f.services.organizations.publication.get(id);
    const eventsBefore = await f.services.organizations.publication.events(id);
    const pathBefore = await f.services.organizations.urls.get(id);
    assert.equal(before.metadata.sector, undefined);

    const { baselineFingerprint } = await preflight(f);
    const result = await applyFpt(f, baselineFingerprint);
    assert.equal(result.ok, true, JSON.stringify(result));
    if (!result.ok) return;
    assert.equal(result.entry.action, "UPDATED");
    assert.equal(result.entry.contentId, id);
    assert.equal(result.entry.mediaId, null);

    const after = (await f.services.organizations.drafts.get(id))!;
    assert.deepEqual(after.metadata, { ...before.metadata, sector: "Automotivo" });
    assert.deepEqual(after.metadata.logo, before.metadata.logo);
    assert.equal(after.metadata.logo!.mediaId, f.seeded!.fptLogo);
    assert.deepEqual(after.metadata.logo!.sourceDimensions, { width: 1200, height: 476 });
    assert.deepEqual(after.body, before.body);
    assert.equal(after.version, before.version + 1);
    assert.deepEqual(await f.services.organizations.reviews.list(id), reviewsBefore);
    assert.deepEqual(await f.services.organizations.publication.get(id), headBefore);
    assert.deepEqual(await f.services.organizations.publication.events(id), eventsBefore);
    assert.equal(await f.services.organizations.urls.get(id), pathBefore);

    // Baseline fingerprint excludes exactly FPT's sector/version — still stable.
    const again = await preflight(f);
    assert.equal(again.baselineFingerprint, baselineFingerprint);
    assert.ok(again.plan.some((l) => l.action === "ALREADY_APPLIED"));
    const retry = await applyFpt(f, baselineFingerprint);
    assert.equal(retry.ok, true);
    if (retry.ok) assert.equal(retry.entry.action, "ALREADY_APPLIED");
    assert.equal((await f.services.organizations.drafts.get(id))!.version, after.version);
  } finally {
    await f.close();
  }
});

test("FPT with a different non-empty sector fails closed", async () => {
  const f = await withFixture({ fptSector: "Motores" });
  try {
    const result = await preflight(f);
    assert.ok(result.blockers.some((b) => b.includes('different sector ("Motores")')));
    const before = await databaseState(f.local);
    assert.equal((await applyFpt(f, result.baselineFingerprint)).ok, false);
    assert.equal(await databaseState(f.local), before);
  } finally {
    await f.close();
  }
});

test("FPT already Automotivo is an idempotent no-op", async () => {
  const f = await withFixture({ fptSector: "Automotivo" });
  try {
    const result = await preflight(f);
    assert.deepEqual(result.blockers, []);
    assert.equal(result.plan.filter((l) => l.action === "UPDATE_EXISTING").length, 0);
    const before = await databaseState(f.local);
    const applied = await applyFpt(f, result.baselineFingerprint);
    assert.equal(applied.ok, true);
    if (applied.ok) assert.equal(applied.entry.action, "ALREADY_APPLIED");
    assert.equal(await databaseState(f.local), before);
  } finally {
    await f.close();
  }
});

// ===========================================================================
// Full CLI run, stop-on-failure, ledger, postflight, 27–30
// ===========================================================================

test("full apply via the CLI: 21 drafts + FPT, ledger of 22, postflight OK, nothing published, only approved media", async () => {
  const f = await withFixture();
  try {
    const exit = await runClient(f.clientOptions());
    assert.equal(exit, 0, f.logs.join("\n"));
    assert.ok(f.logs.some((line) => line.startsWith("POSTFLIGHT OK")));
    assert.equal(f.calls.filter((c) => c === "/apply-one").length, 22);
    assert.equal(f.calls.includes("/publish"), false);

    const ledger = loadLedger(f.ledgerPath, f.manifestSha);
    assert.equal(ledger.entries.length, 22);
    assert.deepEqual(
      ledger.entries.map((e) => e.sourceBrandId),
      [...CREATE_ROWS.map((r) => r.sourceBrandId), FPT_UPDATE_RULE.sourceBrandId],
    );
    assert.ok(existsSync(baselinePath(f.ledgerPath)));

    assert.equal(await count(f.local, "organizations"), 31);
    assert.equal(await count(f.local, "organization_publication_head"), 10);
    assert.equal(await count(f.local, "organization_publication_events"), 10);
    assert.equal((await f.services.organizations.public.list()).length, 10);

    // Only the 21 approved logos (+ FPT's pre-existing seed logo) exist.
    const media = await f.local.db
      .prepare("SELECT media_id FROM media_assets")
      .all<{ media_id: string }>();
    const approved = new Set([...CREATE_ROWS.map(mediaIdForRow), f.seeded!.fptLogo]);
    assert.equal(media.results.length, 22);
    for (const item of media.results) assert.ok(approved.has(item.media_id), item.media_id);

    // Re-running apply is fully idempotent: everything RECONCILED/ALREADY_APPLIED, no writes.
    const before = await databaseState(f.local);
    assert.equal(await runClient(f.clientOptions()), 0);
    assert.equal(await databaseState(f.local), before);
    assert.equal(loadLedger(f.ledgerPath, f.manifestSha).entries.length, 22);

    // Standalone postflight.
    assert.equal(
      await runClient(f.clientOptions({ mode: "postflight", confirmLogoRights: null })),
      0,
    );
  } finally {
    await f.close();
  }
});

test("postflight catches an unexpectedly published import draft and a missing apply", async () => {
  const f = await withFixture();
  try {
    assert.equal(await runClient(f.clientOptions()), 0, f.logs.join("\n"));
    const [id] = await findBySlug(f, "noma");
    const draft = (await f.services.organizations.drafts.get(id!))!;
    const published = await f.services.organizations.publication.publish(
      id!,
      draft.version,
      SEED_ACTOR,
      SEED_NOW,
    );
    assert.equal(published.ok, true);
    f.logs.length = 0;
    assert.equal(await runClient(f.clientOptions({ mode: "postflight" })), 1);
    assert.ok(f.logs.some((line) => line.includes("publication")));
  } finally {
    await f.close();
  }

  const partial = await withFixture();
  try {
    const { baselineFingerprint } = await preflight(partial);
    assert.equal((await applyCreate(partial, "brand-becomex", baselineFingerprint)).ok, true);
    const result = await partial.call<PostflightResponseBody>("/postflight", {
      manifestSha256: partial.manifestSha,
      baseline: (await preflight(partial)).baseline,
      ledger: [],
    });
    assert.equal(result.ok, false);
  } finally {
    await partial.close();
  }
});

test("postflight detects a KEEP_AS_IS baseline Organization altered after the pre-apply baseline", async () => {
  const f = await withFixture();
  try {
    assert.equal(await runClient(f.clientOptions()), 0, f.logs.join("\n"));
    const id = f.seeded!.ids.get("Hotel Don Raúl")!;
    const draft = (await f.services.organizations.drafts.get(id))!;
    await f.services.organizations.drafts.save({
      contentId: id,
      expectedVersion: draft.version,
      metadata: { ...draft.metadata, summary: "Alterado." },
      confirmations: [],
      now: SEED_NOW,
    });
    f.logs.length = 0;
    assert.equal(await runClient(f.clientOptions({ mode: "postflight" })), 1);
    assert.ok(f.logs.some((line) => line.includes("Hotel Don Raúl")));
  } finally {
    await f.close();
  }
});

test("apply stops at the first failure; the ledger holds only operations the Worker confirmed", async () => {
  const f = await withFixture();
  try {
    let applyCalls = 0;
    const failing = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = new Request(input, init);
      if (new URL(request.url).pathname === "/apply-one" && ++applyCalls === 3)
        return Response.json({ ok: false, reason: "synthetic failure" }, { status: 409 });
      return f.fetchImpl(request);
    }) as typeof fetch;
    const exit = await runClient(f.clientOptions({ fetchImpl: failing }));
    assert.equal(exit, 1);
    assert.equal(applyCalls, 3, "no operation after the failing one was attempted");
    const ledger = loadLedger(f.ledgerPath, f.manifestSha);
    assert.deepEqual(
      ledger.entries.map((e) => e.sourceBrandId),
      CREATE_ROWS.slice(0, 2).map((r) => r.sourceBrandId),
    );
    assert.equal(await count(f.local, "organizations"), 12);
    assert.ok(f.logs.some((line) => line.includes("Stopping at the first failure")));

    // Restart completes the run without duplicating the two drafts.
    assert.equal(await runClient(f.clientOptions()), 0, f.logs.join("\n"));
    assert.equal(await count(f.local, "organizations"), 31);
  } finally {
    await f.close();
  }
});

test("lost response mid-apply: no ledger entry is written, and a restart reconciles without duplicates", async () => {
  const f = await withFixture();
  try {
    let applyCalls = 0;
    const lossy = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = new Request(input, init);
      const response = await f.fetchImpl(request);
      if (new URL(request.url).pathname === "/apply-one" && ++applyCalls === 1)
        throw new Error("synthetic connection reset after the Worker committed");
      return response;
    }) as typeof fetch;
    assert.equal(await runClient(f.clientOptions({ fetchImpl: lossy })), 1);
    assert.equal(loadLedger(f.ledgerPath, f.manifestSha).entries.length, 0);
    assert.equal(await count(f.local, "organizations"), 11);

    // Local ledger loss must not cause duplicates either.
    rmSync(f.ledgerPath, { force: true });
    assert.equal(await runClient(f.clientOptions()), 0, f.logs.join("\n"));
    const ledger = loadLedger(f.ledgerPath, f.manifestSha);
    assert.equal(ledger.entries[0]!.action, "RECONCILED");
    assert.equal(await count(f.local, "organizations"), 31);
    assert.equal((await findBySlug(f, CREATE_ROWS[0]!.slug)).length, 1);
  } finally {
    await f.close();
  }
});

test("there is no publication surface anywhere in the importer", () => {
  const dir = path.join(REPO_ROOT, "tools/organization-import");
  for (const file of ["worker.ts", "core.ts", "client-cli.ts", "protocol.ts"]) {
    const source = readFileSync(path.join(dir, file), "utf8");
    assert.equal(
      /\.publication\.publish\(|publishOrganization|\.publish\(/.test(source),
      false,
      file,
    );
    assert.equal(/["'`]\/publish/.test(source), false, file);
    assert.equal(/\.withdraw\(|withdrawOrganization|lifecycle\./.test(source), false, file);
  }
  for (const file of ["manifest.ts", "config.ts", "ledger.ts", "local-assets.ts"])
    assert.equal(
      /publish\(|\/publish/.test(readFileSync(path.join(dir, file), "utf8")),
      false,
      file,
    );
});

// ===========================================================================
// Per-request D1/R2 operation budget — measured, not estimated.
// ===========================================================================

type Measurement = { label: string; d1: number; r2: number };

async function measureAllRoutes(f: Fixture) {
  const measurements: Measurement[] = [];
  const measure = async <T>(label: string, run: () => Promise<T>): Promise<T> => {
    f.counter.reset();
    const result = await run();
    measurements.push({ label, d1: f.counter.d1, r2: f.counter.r2 });
    return result;
  };
  const initial = await measure("preflight: initial baseline", () => preflight(f));
  for (const [index, row] of CREATE_ROWS.entries()) {
    const result = await measure(`apply-one CREATE #${index + 1} ${row.sourceBrandId}`, () =>
      applyCreate(f, row.sourceBrandId, initial.baselineFingerprint),
    );
    assert.equal(result.ok, true, JSON.stringify(result));
    if (index === 9) await measure("preflight: partial (10/21 applied)", () => preflight(f));
  }
  assert.equal(
    (await measure("apply-one FPT UPDATE", () => applyFpt(f, initial.baselineFingerprint))).ok,
    true,
  );
  await measure("preflight: final (21 drafts + FPT)", () => preflight(f));
  await measure("apply-one CREATE (RECONCILED, final)", () =>
    applyCreate(f, CREATE_ROWS[20]!.sourceBrandId, initial.baselineFingerprint),
  );
  await measure("apply-one FPT (ALREADY_APPLIED)", () => applyFpt(f, initial.baselineFingerprint));
  const post = await measure("postflight: final", () =>
    f.call<PostflightResponseBody>("/postflight", {
      manifestSha256: f.manifestSha,
      baseline: initial.baseline,
      ledger: [],
    }),
  );
  assert.equal(post.ok, true, JSON.stringify(post));
  return measurements;
}

/** The lowest documented per-invocation D1 query limit (Workers Free).
 * Every route must stay under it — D1 and R2 combined — so the importer
 * never depends on the operator's Cloudflare plan. */
const PLAN_INDEPENDENT_OPERATION_LIMIT = 50;

test("per-route D1/R2 operations are measured, bounded, and do not grow with applied drafts", async () => {
  const f = await withFixture();
  try {
    const measurements = await measureAllRoutes(f);
    console.log(`OPERATION_COUNTS ${JSON.stringify(measurements)}`);
    const get = (label: string) => measurements.find((m) => m.label === label)!;
    for (const m of measurements)
      assert.ok(m.d1 + m.r2 < PLAN_INDEPENDENT_OPERATION_LIMIT, `${m.label}: ${m.d1}+${m.r2}`);
    // No N+1: every read is one snapshot batch, independent of draft count.
    const creates = measurements.filter((m) => m.label.startsWith("apply-one CREATE #"));
    assert.equal(new Set(creates.map((m) => m.d1)).size, 1, JSON.stringify(creates));
    assert.equal(new Set(creates.map((m) => m.r2)).size, 1);
    assert.equal(get("preflight: final (21 drafts + FPT)").d1, SNAPSHOT_STATEMENTS);
    assert.equal(get("postflight: final").d1, SNAPSHOT_STATEMENTS);
    assert.equal(get("apply-one CREATE (RECONCILED, final)").d1, SNAPSHOT_STATEMENTS);
    assert.equal(get("apply-one FPT (ALREADY_APPLIED)").d1, SNAPSHOT_STATEMENTS);
    assert.equal(get("apply-one CREATE (RECONCILED, final)").r2, 1);
    assert.equal(get("postflight: final").r2, 21);
    assert.equal(
      get("preflight: initial baseline").d1,
      get("preflight: partial (10/21 applied)").d1,
    );
  } finally {
    await f.close();
  }
});

// ===========================================================================
// Audit hardening: RESUME_CREATED ownership, lost responses (fault-injected),
// baseline integrity, fake ledgers, request bounds, manifest immutability.
// ===========================================================================

const TOYOTA = CREATE_ROWS.find((row) => row.sourceBrandId === "brand-toyota")!;

async function draftVersionOf(f: Fixture, contentId: string) {
  return (await f.services.organizations.drafts.get(contentId))?.version ?? null;
}

test("RESUME_CREATED never adopts a look-alike human draft (random ID, otherwise identical)", async () => {
  const f = await withFixture();
  try {
    const humanId = crypto.randomUUID();
    await f.services.organizations.drafts.create({
      contentId: humanId,
      metadata: expectedShellMetadata(TOYOTA),
      now: SEED_NOW,
    });
    const pre = await preflight(f);
    assert.ok(
      pre.blockers.some((b) => b.includes(humanId) && b.includes("brand-toyota")),
      pre.blockers.join("\n"),
    );
    assert.equal(
      pre.plan.some((l) => l.action === "RESUME_CREATED"),
      false,
    );
    const before = await databaseState(f.local);
    assert.equal((await applyCreate(f, "brand-toyota", pre.baselineFingerprint)).ok, false);
    assert.equal(await databaseState(f.local), before);
    assert.equal(await draftVersionOf(f, humanId), 1);
  } finally {
    await f.close();
  }
});

const SHELL_VARIANTS: {
  label: string;
  mutate: (f: Fixture, id: string) => Promise<unknown>;
}[] = [
  {
    label: "version 2 (saved once, same values)",
    mutate: (f, id) =>
      f.services.organizations.drafts.save({
        contentId: id,
        expectedVersion: 1,
        metadata: expectedShellMetadata(TOYOTA),
        confirmations: [],
        now: SEED_NOW,
      }),
  },
  {
    label: "updated_at differs from created_at",
    mutate: (f, id) =>
      f.local.db
        .prepare("UPDATE organization_drafts SET updated_at = ? WHERE content_id = ?")
        .bind("2026-01-02T00:00:00.000Z", id)
        .run(),
  },
  ...(
    [
      ["summary present", "$.summary", '"Resumo humano."'],
      ["sector present", "$.sector", '"Automotivo"'],
      [
        "relationship classified",
        "$.mmRelationship",
        '{"status":"historical","source":{"system":"native"}}',
      ],
      ["name case differs", "$.name", '"TOYOTA"'],
    ] as const
  ).map(([label, jsonPath, value]) => ({
    label,
    mutate: (f: Fixture, id: string) =>
      f.local.db
        .prepare(
          "UPDATE organization_drafts SET metadata_json = json_set(metadata_json, ?, json(?)) WHERE content_id = ?",
        )
        .bind(jsonPath, value, id)
        .run(),
  })),
  {
    label: "logo present",
    mutate: (f, id) =>
      f.local.db
        .prepare(
          "UPDATE organization_drafts SET metadata_json = json_set(metadata_json, '$.logo', json(?)) WHERE content_id = ?",
        )
        .bind(
          JSON.stringify({
            mediaId: f.seeded!.fptLogo,
            alt: "Toyota",
            sourceDimensions: { width: 1200, height: 476 },
          }),
          id,
        )
        .run(),
  },
  {
    label: "highlights present",
    mutate: (f, id) =>
      f.local.db
        .prepare(
          "UPDATE organization_drafts SET metadata_json = json_set(metadata_json, '$.highlights', json(?)) WHERE content_id = ?",
        )
        .bind(
          JSON.stringify([
            {
              title: "Destaque",
              thumbnail: {
                mediaId: f.seeded!.fptLogo,
                alt: "Destaque",
                sourceDimensions: { width: 1200, height: 476 },
              },
              url: "https://example.com/destaque",
            },
          ]),
          id,
        )
        .run(),
  },
  {
    label: "non-empty body",
    mutate: (f, id) =>
      f.local.db
        .prepare("UPDATE organization_drafts SET body_json = ? WHERE content_id = ?")
        .bind(
          JSON.stringify({
            version: 2,
            blocks: [{ type: "paragraph", content: [{ type: "text", text: "Corpo humano." }] }],
          }),
          id,
        )
        .run(),
  },
  {
    label: "logo review row",
    mutate: (f, id) =>
      f.local.db
        .prepare(
          `INSERT INTO organization_media_review_confirmations (content_id, target, media_id)
           VALUES (?, 'organization.logo', ?)`,
        )
        .bind(id, f.seeded!.fptLogo)
        .run(),
  },
  {
    label: "owns a canonical URL",
    mutate: (f, id) =>
      f.local.db
        .prepare(
          `INSERT INTO organization_canonical_urls (canonical_path, content_id, is_primary, reserved_at)
           VALUES ('/clientes/toyota', ?, 1, ?)`,
        )
        .bind(id, SEED_NOW)
        .run(),
  },
  {
    label: "published (head + events)",
    mutate: async (f, id) =>
      assert.equal(
        (await f.services.organizations.publication.publish(id, 1, SEED_ACTOR, SEED_NOW)).ok,
        true,
      ),
  },
  {
    label: "trashed",
    mutate: (f, id) =>
      f.local.db
        .prepare(
          "UPDATE organization_drafts SET trashed_at = ?, trashed_by = ? WHERE content_id = ?",
        )
        .bind(SEED_NOW, SEED_ACTOR, id)
        .run(),
  },
];

test("RESUME_CREATED fails closed for an importer-ID shell that differs in any single field", async () => {
  for (const variant of SHELL_VARIANTS) {
    const f = await withFixture();
    try {
      const id = await importContentId(TOYOTA);
      await f.services.organizations.drafts.create({
        contentId: id,
        metadata: expectedShellMetadata(TOYOTA),
        now: SEED_NOW,
      });
      // Control: the untouched importer shell IS resumable.
      const control = await preflight(f);
      assert.ok(
        control.plan.some((l) => l.action === "RESUME_CREATED" && l.contentId === id),
        variant.label,
      );
      await variant.mutate(f, id);
      const pre = await preflight(f);
      assert.notDeepEqual(pre.blockers, [], variant.label);
      assert.equal(
        pre.plan.some((l) => l.action === "RESUME_CREATED"),
        false,
        variant.label,
      );
      const before = await databaseState(f.local);
      const result = await applyCreate(f, "brand-toyota", control.baselineFingerprint);
      assert.equal(result.ok, false, variant.label);
      assert.equal(await databaseState(f.local), before, variant.label);
    } finally {
      await f.close();
    }
  }
});

test("lost response after media upload: the stored asset is reused on retry, never re-uploaded", async () => {
  const f = await withFixture();
  try {
    const { baselineFingerprint } = await preflight(f);
    f.failNext(/INSERT INTO organizations /);
    const failed = await applyCreate(f, "brand-toyota", baselineFingerprint);
    assert.equal(failed.ok, false);
    if (!failed.ok) assert.match(failed.reason, /Unexpected server error \(Error\)/);
    assert.equal(await count(f.local, "organizations"), 10, "no Organization was created");
    assert.ok(await f.services.mediaAssets.get(mediaIdForRow(TOYOTA)), "media was stored first");
    const mediaAfterFailure = await count(f.local, "media_assets");

    const pre = await preflight(f);
    assert.ok(
      pre.plan.some((l) => l.action === "REUSE_MEDIA" && l.sourceBrandId === "brand-toyota"),
    );
    f.counter.reset();
    const retry = await applyCreate(f, "brand-toyota", baselineFingerprint);
    assert.equal(retry.ok, true, JSON.stringify(retry));
    if (retry.ok) assert.equal(retry.entry.action, "CREATED");
    assert.equal(f.counter.r2Puts, 0, "no second upload");
    assert.equal(await count(f.local, "media_assets"), mediaAfterFailure);
    assert.equal(await count(f.local, "organizations"), 11);
  } finally {
    await f.close();
  }
});

test("lost response after create: the importer's own shell is resumed exactly once", async () => {
  const f = await withFixture();
  try {
    const { baselineFingerprint } = await preflight(f);
    f.failNext(/UPDATE organization_drafts SET version = version \+ 1/);
    const failed = await applyCreate(f, "brand-toyota", baselineFingerprint);
    assert.equal(failed.ok, false);
    const id = await importContentId(TOYOTA);
    assert.equal(await draftVersionOf(f, id), 1, "the shell exists, unsaved");
    assert.equal(await count(f.local, "organizations"), 11);

    const pre = await preflight(f);
    assert.ok(pre.plan.some((l) => l.action === "RESUME_CREATED" && l.contentId === id));
    const retry = await applyCreate(f, "brand-toyota", baselineFingerprint);
    assert.equal(retry.ok, true, JSON.stringify(retry));
    if (retry.ok) {
      assert.equal(retry.entry.action, "RESUMED");
      assert.equal(retry.entry.contentId, id);
    }
    assert.equal(await count(f.local, "organizations"), 11);
    const again = await applyCreate(f, "brand-toyota", baselineFingerprint);
    assert.equal(again.ok && again.entry.action, "RECONCILED");
    assert.equal(await count(f.local, "organizations"), 11);
  } finally {
    await f.close();
  }
});

test("postflight can never bless drift; a fake ledger can never override live state", async () => {
  const f = await withFixture();
  try {
    assert.equal(await runClient(f.clientOptions()), 0, f.logs.join("\n"));
    const settled = await databaseState(f.local);
    const baselineFile = baselinePath(f.ledgerPath);
    const originalBaseline = readFileSync(baselineFile, "utf8");
    const originalLedger = readFileSync(f.ledgerPath, "utf8");
    const postflight = () =>
      runClient(f.clientOptions({ mode: "postflight", confirmLogoRights: null }));
    assert.equal(await postflight(), 0);

    // 1. Tampered baseline file (integrity check fails).
    const parsed = JSON.parse(originalBaseline);
    parsed.baseline[0].publishedAt = "2030-01-01T00:00:00.000Z";
    writeFile(baselineFile, JSON.stringify(parsed));
    assert.equal(await postflight(), 1);
    // 2. Tampered AND re-fingerprinted: the Worker still compares against live.
    parsed.baselineFingerprint = await baselineFingerprint(parsed.baseline);
    writeFile(baselineFile, JSON.stringify(parsed));
    assert.equal(await postflight(), 1);
    // 3. Missing baseline: postflight refuses; apply refuses to re-capture
    //    from an already-touched live state (and sends no apply-one).
    rmSync(baselineFile);
    assert.equal(await postflight(), 1);
    f.calls.length = 0;
    assert.equal(await runClient(f.clientOptions()), 1);
    assert.equal(f.calls.includes("/apply-one"), false);
    assert.equal(existsSync(baselineFile), false);
    writeFile(baselineFile, originalBaseline);

    // 4. Fake ledger: swapped content IDs, then a forged fingerprint.
    const ledger = JSON.parse(originalLedger);
    [ledger.entries[0].contentId, ledger.entries[1].contentId] = [
      ledger.entries[1].contentId,
      ledger.entries[0].contentId,
    ];
    writeFile(f.ledgerPath, JSON.stringify(ledger));
    assert.equal(await postflight(), 1);
    // apply ignores the ledger for decisions: no write happens, and its
    // automatic postflight still rejects the fake ledger.
    assert.equal(await runClient(f.clientOptions()), 1);
    const forged = JSON.parse(originalLedger);
    forged.entries[2].draftFingerprint = "0".repeat(64);
    writeFile(f.ledgerPath, JSON.stringify(forged));
    assert.equal(await postflight(), 1);

    writeFile(f.ledgerPath, originalLedger);
    assert.equal(await postflight(), 0);
    assert.equal(await databaseState(f.local), settled, "no recovery path wrote anything");
  } finally {
    await f.close();
  }
});

test("every approved logo individually fits the transport bounds; oversized input fails before mutation", async () => {
  let largest = { sourceBrandId: "", bytes: 0, requestBytes: 0 };
  for (const row of CREATE_ROWS) {
    const bytes = await logoBytes(row.sourceBrandId);
    const encoded = encodeLogoBase64(bytes);
    assert.ok(encoded.length <= MAX_LOGO_BASE64_LENGTH, row.sourceBrandId);
    const requestBytes = Buffer.byteLength(
      JSON.stringify({
        manifestSha256: "f".repeat(64),
        confirmLogoRightsSha256: "f".repeat(64),
        baselineFingerprint: "f".repeat(64),
        operation: { kind: "create", sourceBrandId: row.sourceBrandId, logoBase64: encoded },
      }),
    );
    assert.ok(requestBytes <= MAX_REQUEST_BYTES, row.sourceBrandId);
    if (bytes.byteLength > largest.bytes)
      largest = { sourceBrandId: row.sourceBrandId, bytes: bytes.byteLength, requestBytes };
  }
  assert.equal(largest.sourceBrandId, "brand-sociedade-brasileira-dermatologia");
  console.log(
    `LARGEST_LOGO ${JSON.stringify({ ...largest, MAX_LOGO_BASE64_LENGTH, MAX_REQUEST_BYTES })}`,
  );

  const f = await withFixture();
  try {
    const { baselineFingerprint } = await preflight(f);
    const before = await databaseState(f.local);
    const oversizedLogo = await f.call<ApplyOneResponseBody>("/apply-one", {
      manifestSha256: f.manifestSha,
      confirmLogoRightsSha256: f.manifestSha,
      baselineFingerprint,
      operation: {
        kind: "create",
        sourceBrandId: "brand-toyota",
        logoBase64: "A".repeat(MAX_LOGO_BASE64_LENGTH + 4),
      },
    });
    assert.equal(oversizedLogo.ok, false);
    const oversizedBody = await f.call<ApplyOneResponseBody>("/apply-one", {
      manifestSha256: f.manifestSha,
      padding: "x".repeat(MAX_REQUEST_BYTES),
    });
    assert.equal(oversizedBody.ok, false);
    const malformed = await f.call<ApplyOneResponseBody>("/apply-one", {
      manifestSha256: f.manifestSha,
      confirmLogoRightsSha256: f.manifestSha,
      baselineFingerprint,
      operation: { kind: "create", sourceBrandId: "brand-toyota", logoBase64: "@@@@" },
    });
    assert.equal(malformed.ok, false);
    assert.equal(await databaseState(f.local), before);
  } finally {
    await f.close();
  }
});

test("the manifest is deeply immutable at runtime", () => {
  assert.ok(Object.isFrozen(CREATE_ROWS));
  assert.ok(Object.isFrozen(FPT_UPDATE_RULE));
  for (const row of CREATE_ROWS) {
    assert.ok(Object.isFrozen(row) && Object.isFrozen(row.logo), row.sourceBrandId);
    assert.throws(() => {
      (row.logo as { alt: string }).alt = "mutated";
    }, TypeError);
  }
  for (const list of [
    BASELINE_ORGANIZATION_NAMES,
    LOCKED_CURRENT_NAMES,
    KEEP_AS_IS_HISTORICAL_NAMES,
    REVIEW_BRAND_NAMES,
    EXCLUDED_BRAND_NAMES,
  ])
    assert.ok(Object.isFrozen(list));
});
