import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import {
  assertToolchainMatches,
  buildDerivativeOperation,
  computeTargetDimensions,
  currentToolchain,
  DERIVATION_METHOD,
  derivativeAssetKeyFor,
  generateDerivative,
  MAX_LONG_EDGE_PX,
  planBytes,
  readApprovedDerivativePlan,
  refuseIfPlanPathExists,
  sha256,
  type DerivativePlan,
} from "../tools/wordpress-hydration/oversized-cover-derivative-core.ts";
import {
  applyDerivativePlan,
  KNOWN_OVERSIZED_COVER_MEDIA,
  postflightDerivativePlan,
} from "../tools/wordpress-hydration/oversized-cover-derivative-cli.ts";
import { withLocalMedia } from "./helpers/local-media.ts";
import { getArticleDraft } from "../src/server/editorial/persistence/article-drafts.ts";
import { MAX_NATIVE_MEDIA_BYTES } from "../src/server/editorial/media/limits.ts";
import { applyMigrations, loadMigrationsFromDisk, splitSqlStatements } from "../src/server/editorial/db/migrate.ts";
import { execFileSync } from "node:child_process";

const migrationsDir = new URL("../src/server/editorial/db/migrations", import.meta.url).pathname;

function withTempDir<T>(fn: (dir: string) => T, baseDir?: string): T {
  if (baseDir) mkdirSync(baseDir, { recursive: true });
  const dir = mkdtempSync(path.join(baseDir ?? tmpdir(), "oversized-cover-derivative-"));
  try {
    return fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

async function largeOpaqueJpeg(width: number, height: number): Promise<Uint8Array> {
  const buf = await sharp({ create: { width, height, channels: 3, background: { r: 40, g: 90, b: 160 } } })
    .jpeg({ quality: 95 })
    .toBuffer();
  return new Uint8Array(buf);
}

async function largeTransparentPng(width: number, height: number): Promise<Uint8Array> {
  const buf = await sharp({ create: { width, height, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .png()
    .toBuffer();
  return new Uint8Array(buf);
}

test("exactly 7 unique source media map to 8 consumer Releases; wp-media:16662 has 2 consumers", () => {
  assert.equal(KNOWN_OVERSIZED_COVER_MEDIA.size, 7);
  const totalReleases = [...KNOWN_OVERSIZED_COVER_MEDIA.values()].flat().length;
  assert.equal(totalReleases, 8);
  assert.deepEqual(KNOWN_OVERSIZED_COVER_MEDIA.get(16662), ["wp-post:16661", "wp-post:16685"]);
});

test("MAX_DERIVATIVE ceiling matches the app's own native media size limit", () => {
  // oversized-cover-derivative-cli.ts's MAX_DERIVATIVE_BYTES is a private
  // constant asserted equal at definition time; this test guards the
  // shared source of truth doesn't drift silently.
  assert.equal(MAX_NATIVE_MEDIA_BYTES, 10 * 1024 * 1024);
});

test("computeTargetDimensions never upscales", () => {
  assert.deepEqual(computeTargetDimensions(800, 600, MAX_LONG_EDGE_PX), { width: 800, height: 600 });
});

test("computeTargetDimensions downscales preserving aspect ratio, long edge capped exactly", () => {
  const result = computeTargetDimensions(8640, 5760, 2360);
  assert.equal(Math.max(result.width, result.height), 2360);
  const sourceAspect = 8640 / 5760;
  const targetAspect = result.width / result.height;
  assert.ok(Math.abs(sourceAspect - targetAspect) < 0.01, `aspect drifted: ${sourceAspect} vs ${targetAspect}`);
});

test("derivativeAssetKeyFor is deterministic and method-versioned", () => {
  assert.equal(derivativeAssetKeyFor(16662), `wordpress:media-derivative:${DERIVATION_METHOD}:16662`);
  assert.equal(derivativeAssetKeyFor(16662), derivativeAssetKeyFor(16662));
});

test("generateDerivative on an oversized opaque JPEG: no crop, no upscale, aspect preserved, sniffs correctly, below the ceiling", async () => {
  const source = await largeOpaqueJpeg(6000, 4000);
  const derivative = await generateDerivative({ bytes: source });
  assert.equal(derivative.format, "image/jpeg");
  assert.ok(Math.max(derivative.width, derivative.height) <= MAX_LONG_EDGE_PX);
  assert.ok(derivative.width <= 6000 && derivative.height <= 4000, "must never upscale");
  const aspectDrift = Math.abs(6000 / 4000 - derivative.width / derivative.height);
  assert.ok(aspectDrift < 0.01, `aspect drifted: ${aspectDrift}`);
  assert.ok(derivative.bytes.length < MAX_NATIVE_MEDIA_BYTES);
});

test("generateDerivative deterministic: identical source bytes produce identical derivative bytes/hash", async () => {
  const source = await largeOpaqueJpeg(5000, 3000);
  const a = await generateDerivative({ bytes: source });
  const b = await generateDerivative({ bytes: source });
  assert.equal(sha256(a.bytes), sha256(b.bytes));
  assert.deepEqual(a, b);
});

test("a source that is already within the size ceiling is never upscaled by generateDerivative", async () => {
  const source = await largeOpaqueJpeg(1000, 700);
  const derivative = await generateDerivative({ bytes: source });
  assert.equal(derivative.width, 1000);
  assert.equal(derivative.height, 700);
});

test("real alpha (transparent PNG) is preserved as WebP, not silently flattened to JPEG", async () => {
  const source = await largeTransparentPng(3000, 2000);
  const derivative = await generateDerivative({ bytes: source });
  assert.equal(derivative.format, "image/webp");
});

function makeOperation(overrides: Partial<Parameters<typeof buildDerivativeOperation>[0]> = {}) {
  return async () => {
    const source = await largeOpaqueJpeg(6000, 4000);
    const derivative = await generateDerivative({ bytes: source });
    return buildDerivativeOperation({
      wordpressMediaId: 16662,
      originalAssetKey: "wordpress:media:16662",
      originalObjectKey: "wordpress-public-archive/sha256/aaaa",
      originalSha256: "a".repeat(64),
      originalMimeType: "image/png",
      originalWidth: 6000,
      originalHeight: 4000,
      originalByteSize: source.length,
      consumerContentIds: ["wp-post:16661", "wp-post:16685"],
      derivative,
      maxDerivativeBytes: MAX_NATIVE_MEDIA_BYTES,
      ...overrides,
    });
  };
}

test("buildDerivativeOperation refuses a derivative at/over the byte ceiling", async () => {
  const source = await largeOpaqueJpeg(6000, 4000);
  const derivative = await generateDerivative({ bytes: source });
  assert.throws(
    () =>
      buildDerivativeOperation({
        wordpressMediaId: 1,
        originalAssetKey: "k",
        originalObjectKey: "o",
        originalSha256: "a".repeat(64),
        originalMimeType: "image/jpeg",
        originalWidth: 6000,
        originalHeight: 4000,
        originalByteSize: source.length,
        consumerContentIds: ["wp-post:1"],
        derivative,
        maxDerivativeBytes: 1, // impossibly small ceiling
      }),
    /not below the .*-byte ceiling/,
  );
});

test("buildDerivativeOperation dedupes duplicate consumer ids and sorts them deterministically", async () => {
  const op = await makeOperation({ consumerContentIds: ["wp-post:16685", "wp-post:16661", "wp-post:16661"] })();
  assert.deepEqual(op.consumerContentIds, ["wp-post:16661", "wp-post:16685"]);
});

test("existing plan output path refuses overwrite, bytes/sidecar survive", () => {
  withTempDir((dir) => {
    const out = path.join(dir, "plan.json");
    const sidecar = `${out}.sha256`;
    writeFileSync(out, "frozen");
    writeFileSync(sidecar, "some-sha  plan.json\n");
    assert.throws(() => refuseIfPlanPathExists(out), /refusing to overwrite existing plan/);
    assert.equal(readFileSync(out, "utf8"), "frozen");
    assert.equal(readFileSync(sidecar, "utf8"), "some-sha  plan.json\n");
  });
});

test("plan bytes are deterministic across two independently-built plans with the same operation", async () => {
  const op = await makeOperation()();
  const planA: DerivativePlan = { schema: "mm-editorial.wordpress-oversized-cover-derivative-plan.v1", toolchain: currentToolchain(), operations: [op] };
  const planB: DerivativePlan = { schema: "mm-editorial.wordpress-oversized-cover-derivative-plan.v1", toolchain: currentToolchain(), operations: [op] };
  assert.deepEqual(planBytes(planA), planBytes(planB));
});

test("readApprovedDerivativePlan refuses a stale/wrong SHA and refuses a duplicate wordpressMediaId", async () => {
  const op = await makeOperation()();
  const plan: DerivativePlan = { schema: "mm-editorial.wordpress-oversized-cover-derivative-plan.v1", toolchain: currentToolchain(), operations: [op, op] };
  const bytes = planBytes(plan);
  assert.throws(() => readApprovedDerivativePlan(bytes, "a".repeat(64)), /Stale or unapproved/);
  assert.throws(() => readApprovedDerivativePlan(bytes, sha256(bytes)), /Duplicate wordpressMediaId/);
});

async function samplePlan(): Promise<DerivativePlan> {
  const op = await makeOperation()();
  return { schema: "mm-editorial.wordpress-oversized-cover-derivative-plan.v1", toolchain: currentToolchain(), operations: [op] };
}

function fixedRegenerate(expectedSourceBytes: Uint8Array, derivativeBytes: Uint8Array) {
  return async (bytes: Uint8Array) => {
    if (sha256(bytes) !== sha256(expectedSourceBytes)) throw new Error("unexpected source bytes in test double");
    return derivativeBytes;
  };
}

test("apply is idempotent: re-running against an already-applied plan is a no-op", async () => {
  const media = await withLocalMedia();
  try {
    const source = await largeOpaqueJpeg(6000, 4000);
    const plan = await samplePlan();
    const op = plan.operations[0]!;
    // Rebuild plan.operations[0].derivativeSha256 to match a fixed derivative so fixedRegenerate can be deterministic.
    const derivative = await generateDerivative({ bytes: source });
    const consistentOp = buildDerivativeOperation({
      wordpressMediaId: op.wordpressMediaId,
      originalAssetKey: op.originalAssetKey,
      originalObjectKey: op.originalObjectKey,
      originalSha256: sha256(source),
      originalMimeType: op.originalMimeType,
      originalWidth: op.originalWidth,
      originalHeight: op.originalHeight,
      originalByteSize: source.length,
      consumerContentIds: op.consumerContentIds,
      derivative,
      maxDerivativeBytes: MAX_NATIVE_MEDIA_BYTES,
    });
    const consistentPlan: DerivativePlan = { schema: plan.schema, toolchain: plan.toolchain, operations: [consistentOp] };

    const options = {
      maxOperations: 1,
      fetchSourceBytes: async () => source,
      regenerate: fixedRegenerate(source, derivative.bytes),
    };
    const first = await applyDerivativePlan(media.db, media.bucket, consistentPlan, options);
    assert.deepEqual(first.results.map((r) => r.outcome), ["written"]);
    const second = await applyDerivativePlan(media.db, media.bucket, consistentPlan, options);
    assert.deepEqual(second.results.map((r) => r.outcome), ["no-op"]);

    const postflight = await postflightDerivativePlan(media.db, media.bucket, consistentPlan);
    assert.equal(postflight.allMatch, true);
    assert.deepEqual(postflight.checks[0]!.resolvesAsCoverForConsumers, consistentOp.consumerContentIds);

    const draft = await getArticleDraft(media.db, "wp-post:16661");
    assert.equal(draft, null, "Slice B must never touch article_drafts");
  } finally {
    await media.close();
  }
});

test("apply fails closed when regenerated derivative does not match the frozen plan SHA (non-reproducible transform)", async () => {
  const media = await withLocalMedia();
  try {
    const source = await largeOpaqueJpeg(6000, 4000);
    const derivative = await generateDerivative({ bytes: source });
    const op = buildDerivativeOperation({
      wordpressMediaId: 16662,
      originalAssetKey: "wordpress:media:16662",
      originalObjectKey: "wordpress-public-archive/sha256/x",
      originalSha256: sha256(source),
      originalMimeType: "image/png",
      originalWidth: 6000,
      originalHeight: 4000,
      originalByteSize: source.length,
      consumerContentIds: ["wp-post:16661", "wp-post:16685"],
      derivative,
      maxDerivativeBytes: MAX_NATIVE_MEDIA_BYTES,
    });
    const plan: DerivativePlan = { schema: "mm-editorial.wordpress-oversized-cover-derivative-plan.v1", toolchain: currentToolchain(), operations: [op] };
    await assert.rejects(
      applyDerivativePlan(media.db, media.bucket, plan, {
        maxOperations: 1,
        fetchSourceBytes: async () => source,
        regenerate: async () => new TextEncoder().encode("not the real derivative"),
      }),
      /refusing a non-reproducible transform/,
    );
  } finally {
    await media.close();
  }
});

test("apply fails closed when re-fetched source bytes don't match the frozen original SHA", async () => {
  const media = await withLocalMedia();
  try {
    const plan = await samplePlan();
    await assert.rejects(
      applyDerivativePlan(media.db, media.bucket, plan, {
        maxOperations: 1,
        fetchSourceBytes: async () => new TextEncoder().encode("tampered source"),
        regenerate: async (b) => b,
      }),
      /the immutable original must never change/,
    );
  } finally {
    await media.close();
  }
});

test("apply fails closed on a conflicting existing archive row", async () => {
  const media = await withLocalMedia();
  try {
    const source = await largeOpaqueJpeg(6000, 4000);
    const plan = await samplePlan();
    const op = plan.operations[0]!;
    await media.db
      .prepare(
        `INSERT INTO wordpress_archive_assets
           (asset_key, wordpress_media_id, variant_role, source_url, original_filename,
            sha256, object_key, byte_size, mime_type, width, height, disposition, metadata_json, imported_at)
         VALUES (?, ?, 'derived', 'derivative-of:x', 'x.jpg', ?, ?, 1, 'image/jpeg', 1, 1, 'renderable', '{}', ?)`,
      )
      .bind(op.derivativeAssetKey, op.wordpressMediaId, "b".repeat(64), "wordpress-public-archive/sha256/" + "b".repeat(64), new Date().toISOString())
      .run();
    await assert.rejects(
      applyDerivativePlan(media.db, media.bucket, plan, {
        maxOperations: 1,
        fetchSourceBytes: async () => source,
        regenerate: async () => (await generateDerivative({ bytes: source })).bytes,
      }),
      /already exists with conflicting metadata/,
    );
  } finally {
    await media.close();
  }
});

test("postflight reports allMatch=false when the row is missing entirely", async () => {
  const media = await withLocalMedia();
  try {
    const plan = await samplePlan();
    const result = await postflightDerivativePlan(media.db, media.bucket, plan);
    assert.equal(result.allMatch, false);
    assert.equal(result.checks[0]!.exists, false);
  } finally {
    await media.close();
  }
});

test("original wordpress_archive_assets rows are never updated or deleted by this Slice's write path (DB triggers enforced)", async () => {
  const media = await withLocalMedia();
  try {
    const now = new Date().toISOString();
    await media.db
      .prepare(
        `INSERT INTO wordpress_archive_assets
           (asset_key, wordpress_media_id, variant_role, source_url, original_filename,
            sha256, object_key, byte_size, mime_type, width, height, disposition, metadata_json, imported_at)
         VALUES ('wordpress:media:16662', 16662, 'source', 'https://x/y.png', 'y.png', ?, ?, 100, 'image/png', 10, 10, 'download-only', '{}', ?)`,
      )
      .bind("c".repeat(64), "wordpress-public-archive/sha256/" + "c".repeat(64), now)
      .run();
    await assert.rejects(
      media.db.prepare(`UPDATE wordpress_archive_assets SET disposition = 'renderable' WHERE asset_key = 'wordpress:media:16662'`).run(),
      /immutable/,
    );
    await assert.rejects(
      media.db.prepare(`DELETE FROM wordpress_archive_assets WHERE asset_key = 'wordpress:media:16662'`).run(),
      /cannot be deleted/,
    );
  } finally {
    await media.close();
  }
});

test("currentToolchain reports the real installed sharp/libvips versions, both non-empty", () => {
  const toolchain = currentToolchain();
  assert.equal(toolchain.imageProcessor, "sharp");
  assert.match(toolchain.imageProcessorVersion, /^\d+\.\d+\.\d+/);
  assert.match(toolchain.libvipsVersion, /^\d+\.\d+/);
});

test("readApprovedDerivativePlan refuses a plan missing its toolchain block", () => {
  const planWithoutToolchain = { schema: "mm-editorial.wordpress-oversized-cover-derivative-plan.v1", operations: [] };
  const bytes = new TextEncoder().encode(JSON.stringify(planWithoutToolchain));
  assert.throws(() => readApprovedDerivativePlan(bytes, sha256(bytes)), /missing a frozen toolchain block/);
});

test("assertToolchainMatches passes when the plan's frozen toolchain equals the real local one", () => {
  const plan: DerivativePlan = { schema: "mm-editorial.wordpress-oversized-cover-derivative-plan.v1", toolchain: currentToolchain(), operations: [] };
  assert.doesNotThrow(() => assertToolchainMatches(plan));
});

test("assertToolchainMatches fails closed on a sharp version mismatch", () => {
  const real = currentToolchain();
  const plan: DerivativePlan = {
    schema: "mm-editorial.wordpress-oversized-cover-derivative-plan.v1",
    toolchain: { ...real, imageProcessorVersion: "0.0.0-not-the-real-version" },
    operations: [],
  };
  assert.throws(() => assertToolchainMatches(plan), /refusing to re-derive under a different image-processing build/);
});

test("assertToolchainMatches fails closed on a libvips version mismatch even if the sharp version string matches", () => {
  const real = currentToolchain();
  const plan: DerivativePlan = {
    schema: "mm-editorial.wordpress-oversized-cover-derivative-plan.v1",
    toolchain: { ...real, libvipsVersion: "0.0.0-not-the-real-libvips" },
    operations: [],
  };
  assert.throws(() => assertToolchainMatches(plan), /refusing to re-derive under a different image-processing build/);
});

test("migration 0013 preserves every pre-existing row byte-for-byte, all three original variant_role values, indexes, and immutability triggers, and accepts 'derived' afterward", async () => {
  const media = await withLocalMedia({ migrationFilter: (f) => f < "0013" });
  try {
    const now = new Date().toISOString();
    const seedRows: Array<[string, number | null, string, string]> = [
      ["wordpress:media:1", 1, "source", "a".repeat(64)],
      ["wordpress:media:2", 2, "full-size", "b".repeat(64)],
      ["wordpress:media:3", null, "direct", "c".repeat(64)],
    ];
    for (const [assetKey, wpMediaId, variantRole, sha] of seedRows) {
      await media.db
        .prepare(
          `INSERT INTO wordpress_archive_assets
             (asset_key, wordpress_media_id, variant_role, source_url, original_filename,
              sha256, object_key, byte_size, mime_type, width, height, disposition, metadata_json, imported_at)
           VALUES (?, ?, ?, 'https://x/y.jpg', 'y.jpg', ?, ?, 500, 'image/jpeg', 100, 80, 'download-only', '{"k":"v"}', ?)`,
        )
        .bind(assetKey, wpMediaId, variantRole, sha, `wordpress-public-archive/sha256/${sha}`, now)
        .run();
    }

    const before = (await media.db.prepare(`SELECT * FROM wordpress_archive_assets ORDER BY asset_key`).all()).results;
    const beforeIndexes = (
      await media.db.prepare(`SELECT name FROM sqlite_master WHERE type='index' AND tbl_name='wordpress_archive_assets' ORDER BY name`).all()
    ).results;

    const result = await applyMigrations(media.db, loadMigrationsFromDisk(migrationsDir));
    assert.deepEqual(result.applied, ["0013_wordpress_archive_derived_variant.sql"]);
    assert.ok(result.skipped.length > 0);

    const after = (await media.db.prepare(`SELECT * FROM wordpress_archive_assets ORDER BY asset_key`).all()).results;
    assert.equal(after.length, before.length);
    assert.deepEqual(after, before, "every pre-existing row must be preserved field-for-field, unchanged");

    const afterIndexes = (
      await media.db.prepare(`SELECT name FROM sqlite_master WHERE type='index' AND tbl_name='wordpress_archive_assets' ORDER BY name`).all()
    ).results;
    assert.deepEqual(afterIndexes, beforeIndexes);

    await assert.rejects(
      media.db.prepare(`UPDATE wordpress_archive_assets SET disposition = 'renderable' WHERE asset_key = 'wordpress:media:1'`).run(),
      /immutable/,
      "the immutability trigger must survive the rebuild",
    );
    await assert.rejects(
      media.db.prepare(`DELETE FROM wordpress_archive_assets WHERE asset_key = 'wordpress:media:1'`).run(),
      /cannot be deleted/,
      "the no-delete trigger must survive the rebuild",
    );

    // The whole reason for 0013: 'derived' is now accepted where it previously would have violated the CHECK constraint.
    await media.db
      .prepare(
        `INSERT INTO wordpress_archive_assets
           (asset_key, wordpress_media_id, variant_role, source_url, original_filename,
            sha256, object_key, byte_size, mime_type, width, height, disposition, metadata_json, imported_at)
         VALUES ('wordpress:media-derivative:test:1', 1, 'derived', 'derivative-of:x', 'x.jpg', ?, ?, 100, 'image/jpeg', 50, 40, 'renderable', '{}', ?)`,
      )
      .bind("d".repeat(64), "wordpress-public-archive/sha256/" + "d".repeat(64), now)
      .run();
    const derivedRow = await media.db
      .prepare(`SELECT variant_role FROM wordpress_archive_assets WHERE asset_key = 'wordpress:media-derivative:test:1'`)
      .first<{ variant_role: string }>();
    assert.equal(derivedRow?.variant_role, "derived");

    // Re-running the migration runner again is a bookkeeping no-op, not a re-execution.
    const rerun = await applyMigrations(media.db, loadMigrationsFromDisk(migrationsDir));
    assert.deepEqual(rerun.applied, []);
    assert.ok(rerun.skipped.includes("0013_wordpress_archive_derived_variant.sql"));
  } finally {
    await media.close();
  }
});

test("migration 0013 is NOT safely resumable via a naive from-scratch statement retry after a mid-migration interruption (verified limitation, not claimed fixed)", async () => {
  const media = await withLocalMedia({ migrationFilter: (f) => f < "0013" });
  try {
    const migrations = loadMigrationsFromDisk(migrationsDir);
    const m0013 = migrations.find((m) => m.filename.startsWith("0013"))!;
    const statements = splitSqlStatements(m0013.sql);
    assert.ok(statements.length > 2);

    // Simulate a crash after the rename + recreate, before data copy/cleanup —
    // exactly what migrate.ts's per-statement, non-batched execution allows,
    // since it never wraps a migration file in a single atomic transaction.
    await media.db.prepare(statements[0]!).run();
    await media.db.prepare(statements[1]!).run();

    // The migration bookkeeping row was never written (that INSERT is the
    // LAST statement in the loop), so a naive re-run of the SAME migration
    // file from statement 0 is exactly what applyMigrations would attempt.
    // Prove this fails loudly (never silently) rather than corrupting data.
    await assert.rejects(async () => {
      for (const statement of statements) await media.db.prepare(statement).run();
    }, /already another table or index with this name/);
  } finally {
    await media.close();
  }
});

test("apply refuses closed (via the toolchain gate) before touching D1/R2 at all when the toolchain mismatches", async () => {
  const media = await withLocalMedia();
  try {
    const plan = await samplePlan();
    const mismatched: DerivativePlan = { ...plan, toolchain: { ...plan.toolchain, imageProcessorVersion: "9.9.9" } };
    await assert.rejects(
      applyDerivativePlan(media.db, media.bucket, mismatched, {
        maxOperations: 1,
        fetchSourceBytes: async () => {
          throw new Error("must not be called — toolchain gate should refuse first");
        },
        regenerate: async (b) => b,
      }),
      /refusing to re-derive under a different image-processing build/,
    );
  } finally {
    await media.close();
  }
});

/**
 * Cross-PROCESS determinism, not merely in-memory reuse: each call spawns a
 * fresh `node --experimental-strip-types` subprocess that imports the REAL
 * generateDerivative from oversized-cover-derivative-core.ts (never a
 * reimplementation) and builds its own fixture bytes independently.
 */
function runDerivativeInSeparateProcess(kind: "opaque-jpeg" | "opaque-png" | "transparent-png"): {
  hash: string;
  format: string;
  toolchain: { sharp: string; vips: string };
  node: string;
} {
  const script = `
    import sharp from "sharp";
    import { createHash } from "node:crypto";
    import { generateDerivative } from ${JSON.stringify(new URL("../tools/wordpress-hydration/oversized-cover-derivative-core.ts", import.meta.url).pathname)};
    const kind = ${JSON.stringify(kind)};
    let source;
    if (kind === "opaque-jpeg") source = await sharp({ create: { width: 6000, height: 4000, channels: 3, background: { r: 40, g: 90, b: 160 } } }).jpeg({ quality: 95 }).toBuffer();
    else if (kind === "opaque-png") source = await sharp({ create: { width: 6000, height: 4000, channels: 3, background: { r: 10, g: 200, b: 30 } } }).png().toBuffer();
    else source = await sharp({ create: { width: 6000, height: 4000, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).png().toBuffer();
    const derivative = await generateDerivative({ bytes: new Uint8Array(source) });
    const hash = createHash("sha256").update(derivative.bytes).digest("hex");
    process.stdout.write(JSON.stringify({ hash, format: derivative.format, toolchain: { sharp: sharp.versions.sharp, vips: sharp.versions.vips }, node: process.version }));
  `;
  // Written under node_modules (never git-tracked, always present) rather
  // than the OS tmpdir: ESM bare-specifier resolution (`import sharp from
  // "sharp"`) walks UP from the importing file's own directory looking for
  // node_modules, and an OS tmpdir has no path back to this project's.
  return withTempDir((dir) => {
    const scriptPath = path.join(dir, "derive-once.mjs");
    writeFileSync(scriptPath, script);
    const stdout = execFileSync(process.execPath, ["--experimental-strip-types", scriptPath], { encoding: "utf8" });
    return JSON.parse(stdout);
  }, path.join(process.cwd(), "node_modules", ".cache"));
}

test("cross-process determinism: opaque JPEG input produces an identical derivative SHA-256 across two separate node process invocations", () => {
  const a = runDerivativeInSeparateProcess("opaque-jpeg");
  const b = runDerivativeInSeparateProcess("opaque-jpeg");
  assert.equal(a.hash, b.hash);
  assert.equal(a.format, "image/jpeg");
});

test("cross-process determinism: opaque PNG input (re-encoded to JPEG) produces an identical derivative SHA-256 across two separate node process invocations", () => {
  const a = runDerivativeInSeparateProcess("opaque-png");
  const b = runDerivativeInSeparateProcess("opaque-png");
  assert.equal(a.hash, b.hash);
  assert.equal(a.format, "image/jpeg");
});

test("cross-process determinism: transparent PNG input (kept as WebP) produces an identical derivative SHA-256 across two separate node process invocations", () => {
  const a = runDerivativeInSeparateProcess("transparent-png");
  const b = runDerivativeInSeparateProcess("transparent-png");
  assert.equal(a.hash, b.hash);
  assert.equal(a.format, "image/webp");
});

test("cross-process runs report the exact same effective sharp/libvips/node versions (the determinism claim's actual scope)", () => {
  const a = runDerivativeInSeparateProcess("opaque-jpeg");
  const b = runDerivativeInSeparateProcess("opaque-jpeg");
  assert.deepEqual(a.toolchain, b.toolchain);
  assert.equal(a.node, b.node);
  assert.equal(a.node, process.version, "this test suite's own process must be running the identical Node build it just asserted");
});
