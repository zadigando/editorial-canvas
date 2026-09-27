import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import type {
  D1Database,
  D1PreparedStatement,
} from "../src/server/editorial/db/d1-types.ts";
import type { R2Bucket } from "../src/server/editorial/db/r2-types.ts";
import { withLocalMedia } from "./helpers/local-media.ts";
import {
  installArchiveGate,
  runArchiveApply,
} from "../tools/wordpress-public-archive/apply-driver.ts";
import {
  PLAN_SCHEMA,
  sha256,
  type ArchiveOperation,
  type ArchivePlan,
} from "../tools/wordpress-public-archive/core.ts";
import {
  readDestinationSnapshot,
  destinationSnapshotSha256,
  projectDestinationSnapshotTables,
  verifyLegacyDestinationBaseline,
  DESTINATION_SNAPSHOT_QUERIES,
  type DestinationSnapshot,
} from "../tools/wordpress-public-archive/destination-snapshot.ts";

const NOW = "2026-09-27T18:00:00.000Z";
const EXTRACTED = "2026-09-24T14:29:24.392319+00:00";
const SRC = "d".repeat(64);
const NEW_SRC = "e".repeat(64);
const PREVIOUS_PLAN = "a".repeat(64);

const TARGET =
  "cloudflare-account=7c8a4be2dabda94421a2b5c324182209;" +
  "d1=mm-editorial-production/2b7740a3-4e23-478c-bedb-e59b66ee186e;" +
  "d1-binding=EDITORIAL_DB;" +
  "r2=mm-editorial-production-media;" +
  "r2-binding=EDITORIAL_MEDIA;" +
  "worker=mm-editorial";

const canonical = (value: unknown): string =>
  JSON.stringify(value, (_key, item: unknown) =>
    item && typeof item === "object" && !Array.isArray(item)
      ? Object.fromEntries(
          Object.entries(item as Record<string, unknown>)
            .sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0),
        )
      : item);

const operation = (
  url: string,
  action: string,
  html: string,
  extra: Record<string, unknown>,
): {
  op: ArchiveOperation;
  source: {
    payload: Record<string, unknown>;
    fingerprint: string;
    sourceHtml: string;
    sourceHtmlSha256: string;
  };
} => {
  const slug = new URL(url).pathname.split("/").filter(Boolean).at(-1)!;
  const htmlSha = sha256(new TextEncoder().encode(html));
  const payload = {
    html_path: `source/portfolio-html/${slug}.html`,
    html_sha256: htmlSha,
    legacy_url: url,
    source_type: "sitemap-html",
  };
  const fingerprint = sha256(canonical(payload));
  const sourceKey = `wordpress:portfolio:${url}`;
  const op: ArchiveOperation = {
    operation_id: sha256(`${sourceKey}\n${action}\n${fingerprint}`),
    source_key: sourceKey,
    operation: action,
    source_fingerprint_sha256: fingerprint,
    phase: "PORTFOLIO",
    source_url: url,
    original_html_sha256: htmlSha,
    extracted_at: EXTRACTED,
    ...extra,
  };
  return {
    op,
    source: {
      payload,
      fingerprint,
      sourceHtml: html,
      sourceHtmlSha256: htmlSha,
    },
  };
};

const readOnly = (db: D1Database): D1Database => ({
  prepare: (sql) => db.prepare(sql),
  batch: async () => {
    throw new Error("read-only batch attempted");
  },
  exec: async () => {
    throw new Error("read-only exec attempted");
  },
});

/** A minimal harness for a single RECONCILE_CASE operation: applies every
 * repo migration, installs one existing published Case, and returns
 * everything needed to run (or re-run, after mutating the live Case) a
 * one-operation apply. Isolated from the larger 3-operation test above so a
 * live-guard mutation never has to thread through the CREATE_CASE/
 * HISTORICAL_PAGE_IMPORT fixtures. */
async function setUpReconcileCaseHarness(options: {
  destinationBaselineOverride?: string;
  legacyDestinationBaselineBytes?: Uint8Array;
} = {}) {
  const ctx = await withLocalMedia();
  const db = ctx.db;

  await db.exec("DROP TABLE _migrations");
  await db.exec(
    "CREATE TABLE d1_migrations (" +
    "id INTEGER PRIMARY KEY AUTOINCREMENT, " +
    "name TEXT UNIQUE, applied_at TEXT)",
  );

  const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const migrations = readdirSync(path.join(repo, "src/server/editorial/db/migrations"))
    .filter((name) => name.endsWith(".sql"))
    .sort();
  for (const name of migrations)
    await db.prepare("INSERT INTO d1_migrations (name, applied_at) VALUES (?, ?)")
      .bind(name, NOW).run();

  const existingCase = "case-caravana";
  const existingRevision = "case-revision-caravana";
  const existingPath = "/cases/caravana-siga-bem-divulgacao-regional";
  const existingFingerprint = "f".repeat(64);

  await db.prepare("INSERT INTO cases (content_id, created_at) VALUES (?, ?)")
    .bind(existingCase, NOW).run();
  await db.prepare(`INSERT INTO case_drafts
      (content_id, version, metadata_json, document_json, created_at, updated_at)
      VALUES (?, 4, ?, ?, ?, ?)`)
    .bind(existingCase,
      JSON.stringify({ title: "Caravana Siga Bem", slug: "caravana-siga-bem-divulgacao-regional",
        organizationRefs: [], eventIds: [] }),
      JSON.stringify({ version: 2, blocks: [] }), NOW, NOW).run();
  await db.prepare(`INSERT INTO case_revisions
      (revision_id, content_id, case_json, document_json,
       organization_snapshots_json, content_fingerprint, created_at)
      VALUES (?, ?, '{}', '{}', '[]', ?, ?)`)
    .bind(existingRevision, existingCase, existingFingerprint, NOW).run();
  await db.prepare(`INSERT INTO case_canonical_urls
      (canonical_path, content_id, is_primary, reserved_at)
      VALUES (?, ?, 1, ?)`)
    .bind(existingPath, existingCase, NOW).run();
  await db.prepare(`INSERT INTO case_publication_head
      (content_id, revision_id, published_at)
      VALUES (?, ?, ?)`)
    .bind(existingCase, existingRevision, NOW).run();

  const readDb = readOnly(db);
  const destination = await readDestinationSnapshot(readDb);

  const reconcile = operation(
    "https://mmeditorial.com.br/portfolio_page/caravana-siga-bem/",
    "RECONCILE_CASE",
    "<html><head><title>Caravana – MM Editorial</title></head><body>legacy</body></html>",
    {
      entity: "case",
      portfolio_slug: "caravana-siga-bem",
      target_id: existingCase,
      target_path: existingPath,
      review_status: "APPROVED",
    },
  );

  const plan: ArchivePlan = {
    schema: PLAN_SCHEMA,
    plan_kind: "PORTFOLIO_SUPPLEMENT",
    supersedes_plan_sha256: PREVIOUS_PLAN,
    superseded_phase_counts: { DOCUMENT: 1 },
    reviewed_full_plan_sha256: "b".repeat(64),
    source_snapshot_manifest_sha256: SRC,
    new_source_fingerprint_sha256: NEW_SRC,
    destination_snapshot_sha256: options.destinationBaselineOverride ?? destination.sha256,
    target_identity: TARGET,
    operations: [reconcile.op],
  };
  const planBytes = new TextEncoder().encode(JSON.stringify(plan, null, 2) + "\n");
  const planSha = sha256(planBytes);

  await db.prepare(`INSERT INTO wordpress_archive_gate
      (singleton, target_identity, source_snapshot_sha256,
       approved_plan_sha256, state, installed_at)
      VALUES (1, ?, ?, ?, 'enabled', ?)`)
    .bind(TARGET, SRC, PREVIOUS_PLAN, NOW).run();

  const previousOperationId = "2".repeat(64);
  const previousFingerprint = "3".repeat(64);
  await db.prepare(`INSERT INTO wordpress_archive_ledger
      (operation_id, source_key, plan_sha256,
       source_fingerprint_sha256, target_identity,
       phase, plan_position, result, target_id, revision_id,
       result_fingerprint_sha256, occurred_at)
      VALUES (?, 'previous:document', ?, ?, ?,
        'DOCUMENT', 0, 'staged', NULL, NULL, ?, ?)`)
    .bind(previousOperationId, PREVIOUS_PLAN, previousFingerprint, TARGET, "4".repeat(64), NOW)
    .run();
  await db.prepare(`INSERT INTO wordpress_archive_checkpoint
      (plan_sha256, phase, next_index, version, updated_at)
      VALUES (?, 'DOCUMENT', 1, 2, ?)`)
    .bind(PREVIOUS_PLAN, NOW).run();

  const sourceMap = new Map([[reconcile.op.source_key, reconcile.source]]);
  const writeDb: D1Database = {
    prepare: (sql) => db.prepare(sql),
    exec: (sql) => db.exec(sql),
    batch: async <T,>(statements: D1PreparedStatement[]) => db.batch<T>(statements),
  };
  const baseInputs = {
    planBytes,
    confirmPlanSha256: planSha,
    verifyTargetIdentity: async () => TARGET,
    readDb,
    sourceManifestSha256: SRC,
    newSourceFingerprintSha256: NEW_SRC,
    sourcePayload: (key: string) => sourceMap.get(key),
    expectedMigrations: migrations,
    maxOperations: 10,
  };

  await installArchiveGate({
    ...baseInputs,
    ...(options.legacyDestinationBaselineBytes
      ? { legacyDestinationBaselineBytes: options.legacyDestinationBaselineBytes } : {}),
    writeDb, now: () => NOW,
  });

  const run = (extra: { legacyDestinationBaselineBytes?: Uint8Array } = {}) =>
    runArchiveApply({
      ...baseInputs,
      ...extra,
      writeDb,
      r2: ctx.bucket as R2Bucket,
      assetBytes: () => {
        throw new Error("RECONCILE_CASE must not request media bytes");
      },
      now: () => NOW,
      resumeCommand: "portfolio reconcile-case harness",
    });

  return { ctx, db, readDb, existingCase, existingPath, existingRevision, run };
}

test("Portfolio supplement stages 6/1/12 semantics without publishing or overwriting Cases", async () => {
  const ctx = await withLocalMedia();

  try {
    const db = ctx.db;

    await db.exec("DROP TABLE _migrations");
    await db.exec(
      "CREATE TABLE d1_migrations (" +
      "id INTEGER PRIMARY KEY AUTOINCREMENT, " +
      "name TEXT UNIQUE, applied_at TEXT)",
    );

    const repo = path.resolve(
      path.dirname(fileURLToPath(import.meta.url)),
      "..",
    );
    const migrations = readdirSync(
      path.join(repo, "src/server/editorial/db/migrations"),
    )
      .filter((name) => name.endsWith(".sql"))
      .sort();

    for (const name of migrations)
      await db
        .prepare(
          "INSERT INTO d1_migrations (name, applied_at) VALUES (?, ?)",
        )
        .bind(name, NOW)
        .run();

    const existingCase = "case-existing";
    const existingRevision = "case-revision-existing";
    const existingPath = "/cases/existing-case";
    const existingFingerprint = "f".repeat(64);

    await db
      .prepare("INSERT INTO cases (content_id, created_at) VALUES (?, ?)")
      .bind(existingCase, NOW)
      .run();

    await db
      .prepare(
        `INSERT INTO case_drafts
        (content_id, version, metadata_json, document_json, created_at, updated_at)
        VALUES (?, 4, ?, ?, ?, ?)`,
      )
      .bind(
        existingCase,
        JSON.stringify({
          title: "Existing richer Case",
          slug: "existing-case",
          organizationRefs: [],
          eventIds: [],
        }),
        JSON.stringify({ version: 2, blocks: [] }),
        NOW,
        NOW,
      )
      .run();

    await db
      .prepare(
        `INSERT INTO case_revisions
        (revision_id, content_id, case_json, document_json,
         organization_snapshots_json, content_fingerprint, created_at)
        VALUES (?, ?, '{}', '{}', '[]', ?, ?)`,
      )
      .bind(
        existingRevision,
        existingCase,
        existingFingerprint,
        NOW,
      )
      .run();

    await db
      .prepare(
        `INSERT INTO case_canonical_urls
        (canonical_path, content_id, is_primary, reserved_at)
        VALUES (?, ?, 1, ?)`,
      )
      .bind(existingPath, existingCase, NOW)
      .run();

    await db
      .prepare(
        `INSERT INTO case_publication_head
        (content_id, revision_id, published_at)
        VALUES (?, ?, ?)`,
      )
      .bind(existingCase, existingRevision, NOW)
      .run();

    const existingBefore = {
      draft: await db
        .prepare("SELECT * FROM case_drafts WHERE content_id = ?")
        .bind(existingCase)
        .first(),
      revision: await db
        .prepare("SELECT * FROM case_revisions WHERE content_id = ?")
        .bind(existingCase)
        .first(),
      url: await db
        .prepare("SELECT * FROM case_canonical_urls WHERE content_id = ?")
        .bind(existingCase)
        .first(),
      head: await db
        .prepare("SELECT * FROM case_publication_head WHERE content_id = ?")
        .bind(existingCase)
        .first(),
    };

    const historical = operation(
      "https://mmeditorial.com.br/portfolio_page/hannover/",
      "HISTORICAL_PAGE_IMPORT",
      "<html><head><title>Hannover – MM Editorial</title></head><body>legacy</body></html>",
      {
        entity: "historical-page",
        portfolio_slug: "hannover",
        title: "Hannover",
        target_id: "wp-portfolio:hannover",
        target_path: "/arquivo/wordpress/portfolio/hannover",
        review_status: "APPROVED",
      },
    );

    const create = operation(
      "https://mmeditorial.com.br/portfolio_page/brasil-road-show/",
      "CREATE_CASE",
      "<html><head><title>Brasil Road Expo – MM Editorial</title></head><body>legacy</body></html>",
      {
        entity: "case",
        case_slug: "brasil-road-show",
        title: "Brasil Road Expo",
        target_id: "wp-portfolio-case:brasil-road-show",
        target_path: "/cases/brasil-road-show",
        review_status: "APPROVED",
      },
    );

    const reconcile = operation(
      "https://mmeditorial.com.br/portfolio_page/existing-case/",
      "RECONCILE_CASE",
      "<html><head><title>Existing legacy – MM Editorial</title></head><body>legacy</body></html>",
      {
        entity: "case",
        portfolio_slug: "existing-case",
        target_id: existingCase,
        target_path: existingPath,
        expected_case_head_revision_id: existingRevision,
        expected_case_draft_version: 4,
        expected_case_revision_fingerprint_sha256: sha256(canonical({
          content_fingerprint: existingFingerprint,
          content_id: existingCase,
          draft_version: 4,
          head_revision_id: existingRevision,
          target_path: existingPath,
        })),
        review_status: "APPROVED",
      },
    );

    const readDb = readOnly(db);
    const destination = await readDestinationSnapshot(readDb);

    const plan: ArchivePlan = {
      schema: PLAN_SCHEMA,
      plan_kind: "PORTFOLIO_SUPPLEMENT",
      supersedes_plan_sha256: PREVIOUS_PLAN,
      superseded_phase_counts: { DOCUMENT: 1 },
      reviewed_full_plan_sha256: "b".repeat(64),
      source_snapshot_manifest_sha256: SRC,
      new_source_fingerprint_sha256: NEW_SRC,
      destination_snapshot_sha256: destination.sha256,
      target_identity: TARGET,
      operations: [
        historical.op,
        create.op,
        reconcile.op,
      ],
    };

    const planBytes = new TextEncoder().encode(
      JSON.stringify(plan, null, 2) + "\n",
    );
    const planSha = sha256(planBytes);

    await db
      .prepare(
        `INSERT INTO wordpress_archive_gate
        (singleton, target_identity, source_snapshot_sha256,
         approved_plan_sha256, state, installed_at)
        VALUES (1, ?, ?, ?, 'enabled', ?)`,
      )
      .bind(TARGET, SRC, PREVIOUS_PLAN, NOW)
      .run();

    const previousOperationId = "2".repeat(64);
    const previousFingerprint = "3".repeat(64);

    await db
      .prepare(
        `INSERT INTO wordpress_archive_ledger
        (operation_id, source_key, plan_sha256,
         source_fingerprint_sha256, target_identity,
         phase, plan_position, result, target_id, revision_id,
         result_fingerprint_sha256, occurred_at)
        VALUES (?, 'previous:document', ?, ?, ?,
          'DOCUMENT', 0, 'staged', NULL, NULL, ?, ?)`,
      )
      .bind(
        previousOperationId,
        PREVIOUS_PLAN,
        previousFingerprint,
        TARGET,
        "4".repeat(64),
        NOW,
      )
      .run();

    await db
      .prepare(
        `INSERT INTO wordpress_archive_checkpoint
        (plan_sha256, phase, next_index, version, updated_at)
        VALUES (?, 'DOCUMENT', 1, 2, ?)`,
      )
      .bind(PREVIOUS_PLAN, NOW)
      .run();

    const sourceMap = new Map([
      [historical.op.source_key, historical.source],
      [create.op.source_key, create.source],
      [reconcile.op.source_key, reconcile.source],
    ]);

    let writeBatches = 0;
    const writeDb: D1Database = {
      prepare: (sql) => db.prepare(sql),
      exec: (sql) => db.exec(sql),
      batch: async <T>(statements: D1PreparedStatement[]) => {
        writeBatches += 1;
        return db.batch<T>(statements);
      },
    };

    const baseInputs = {
      planBytes,
      confirmPlanSha256: planSha,
      verifyTargetIdentity: async () => TARGET,
      readDb,
      sourceManifestSha256: SRC,
      newSourceFingerprintSha256: NEW_SRC,
      sourcePayload: (key: string) => sourceMap.get(key),
      expectedMigrations: migrations,
      maxOperations: 10,
    };

    const gate = await installArchiveGate({
      ...baseInputs,
      writeDb,
      now: () => NOW,
    });

    assert.equal(gate.status, "ok");
    assert.deepEqual(gate.phases, ["PORTFOLIO"]);

    const installedGate = await db
      .prepare(
        "SELECT approved_plan_sha256 FROM wordpress_archive_gate WHERE singleton = 1",
      )
      .first<{ approved_plan_sha256: string }>();

    assert.equal(installedGate?.approved_plan_sha256, planSha);

    const result = await runArchiveApply({
      ...baseInputs,
      writeDb,
      r2: ctx.bucket as R2Bucket,
      assetBytes: () => {
        throw new Error("Portfolio supplement must not request media bytes");
      },
      now: () => NOW,
      resumeCommand: "portfolio supplement",
    });
    assert.equal(result.status, "ok");

    if (result.status !== "ok")
      return;

    assert.equal(result.completedThisRun.length, 3);
    assert.equal(result.summary.remainingExecutable, 0);
    assert.equal(result.summary.publicationSideEffects, 0);
    assert.equal(result.summary.fullyComplete, true);
    assert.deepEqual(
      result.summary.finalCounts,
      { ok: true, mismatches: [] },
    );

    const historicalDocument = await db
      .prepare(
        `SELECT source_type, rendered_html, target_kind, target_id
         FROM wordpress_archive_documents WHERE source_key = ?`,
      )
      .bind(historical.op.source_key)
      .first<{
        source_type: string;
        rendered_html: string;
        target_kind: string;
        target_id: string;
      }>();

    assert.equal(historicalDocument?.source_type, "portfolio_page");
    assert.equal(
      historicalDocument?.rendered_html,
      historical.source.sourceHtml,
    );
    assert.equal(historicalDocument?.target_kind, "historical-page");
    assert.equal(
      historicalDocument?.target_id,
      "wp-portfolio:hannover",
    );

    const stagedHistorical = await db
      .prepare(
        `SELECT title, proposed_archive_path, publication_state
         FROM wordpress_historical_pages WHERE source_key = ?`,
      )
      .bind(historical.op.source_key)
      .first<{
        title: string;
        proposed_archive_path: string;
        publication_state: string;
      }>();

    assert.deepEqual(stagedHistorical, {
      title: "Hannover",
      proposed_archive_path: "/arquivo/wordpress/portfolio/hannover",
      publication_state: "staged",
    });

    const createdDraft = await db
      .prepare(
        `SELECT version, metadata_json, document_json
         FROM case_drafts WHERE content_id = ?`,
      )
      .bind("wp-portfolio-case:brasil-road-show")
      .first<{
        version: number;
        metadata_json: string;
        document_json: string;
      }>();

    assert.equal(createdDraft?.version, 1);
    assert.deepEqual(
      JSON.parse(createdDraft!.metadata_json),
      {
        title: "Brasil Road Expo",
        slug: "brasil-road-show",
        organizationRefs: [],
        eventIds: [],
      },
    );
    assert.deepEqual(
      JSON.parse(createdDraft!.document_json),
      { version: 2, blocks: [] },
    );

    const createdRevisionCount = await db
      .prepare(
        `SELECT COUNT(*) AS n FROM case_revisions
         WHERE content_id = 'wp-portfolio-case:brasil-road-show'`,
      )
      .first<{ n: number }>();

    const createdHeadCount = await db
      .prepare(
        `SELECT COUNT(*) AS n FROM case_publication_head
         WHERE content_id = 'wp-portfolio-case:brasil-road-show'`,
      )
      .first<{ n: number }>();

    const createdEventCount = await db
      .prepare(
        `SELECT COUNT(*) AS n FROM case_publication_events
         WHERE content_id = 'wp-portfolio-case:brasil-road-show'`,
      )
      .first<{ n: number }>();

    assert.equal(createdRevisionCount?.n, 0);
    assert.equal(createdHeadCount?.n, 0);
    assert.equal(createdEventCount?.n, 0);

    const existingAfter = {
      draft: await db
        .prepare("SELECT * FROM case_drafts WHERE content_id = ?")
        .bind(existingCase)
        .first(),
      revision: await db
        .prepare("SELECT * FROM case_revisions WHERE content_id = ?")
        .bind(existingCase)
        .first(),
      url: await db
        .prepare("SELECT * FROM case_canonical_urls WHERE content_id = ?")
        .bind(existingCase)
        .first(),
      head: await db
        .prepare("SELECT * FROM case_publication_head WHERE content_id = ?")
        .bind(existingCase)
        .first(),
    };

    assert.deepEqual(existingAfter, existingBefore);

    const reconcileDocument = await db
      .prepare(
        `SELECT target_kind, target_id, rendered_html
         FROM wordpress_archive_documents WHERE source_key = ?`,
      )
      .bind(reconcile.op.source_key)
      .first<{
        target_kind: string;
        target_id: string;
        rendered_html: string;
      }>();

    assert.equal(reconcileDocument?.target_kind, "case");
    assert.equal(reconcileDocument?.target_id, existingCase);
    assert.equal(
      reconcileDocument?.rendered_html,
      reconcile.source.sourceHtml,
    );

    assert.equal(writeBatches, 4);

    const afterSnapshot = await readDestinationSnapshot(readDb);
    assert.equal(afterSnapshot.sha256, destination.sha256);
  } finally {
    await ctx.close();
  }
});

test("8 RECONCILE_CASE succeeds even when the existing Case's content changed after the plan was approved, as long as it is still the same published, non-trashed target Case owning the approved primary path", async () => {
  const h = await setUpReconcileCaseHarness();
  try {
    // A legitimate content edit after the plan was frozen: new draft
    // metadata/document and a brand-new revision/content fingerprint/head —
    // none of this is part of the RECONCILE_CASE identity anymore.
    const newRevision = "case-revision-caravana-edited";
    await h.db.prepare(
      `UPDATE case_drafts SET metadata_json = ?, document_json = ?, updated_at = ? WHERE content_id = ?`,
    ).bind(
      JSON.stringify({ title: "Caravana Siga Bem (edited)",
        slug: "caravana-siga-bem-divulgacao-regional", organizationRefs: [], eventIds: [] }),
      JSON.stringify({ version: 2, blocks: [{ type: "paragraph", content: [{ type: "text", text: "Novo" }] }] }),
      NOW, h.existingCase,
    ).run();
    await h.db.prepare(
      `INSERT INTO case_revisions
        (revision_id, content_id, case_json, document_json,
         organization_snapshots_json, content_fingerprint, created_at)
       VALUES (?, ?, '{}', '{}', '[]', ?, ?)`,
    ).bind(newRevision, h.existingCase, "9".repeat(64), NOW).run();
    await h.db.prepare(`UPDATE case_publication_head SET revision_id = ? WHERE content_id = ?`)
      .bind(newRevision, h.existingCase).run();

    const result = await h.run();
    assert.equal(result.status, "ok");
    if (result.status !== "ok") return;
    assert.equal(result.completedThisRun.length, 1);
    assert.equal(result.summary.publicationSideEffects, 0);

    const ledgerResult = await h.db.prepare(
      `SELECT result FROM wordpress_archive_ledger WHERE source_key = ?`,
    ).bind("wordpress:portfolio:https://mmeditorial.com.br/portfolio_page/caravana-siga-bem/")
      .first<{ result: string }>();
    assert.equal(ledgerResult?.result, "reconciled");

    // The edit itself is never reverted or overwritten by the reconcile.
    const draft = await h.db.prepare("SELECT metadata_json FROM case_drafts WHERE content_id = ?")
      .bind(h.existingCase).first<{ metadata_json: string }>();
    assert.match(draft!.metadata_json, /edited/);
  } finally {
    await h.ctx.close();
  }
});

test("9 RECONCILE_CASE refuses (no write) if the target Case has since been trashed, unpublished, or the approved path is no longer its primary/owned path", async () => {
  const scenarios: [string, (h: Awaited<ReturnType<typeof setUpReconcileCaseHarness>>) => Promise<void>][] = [
    ["trashed", async (h) => {
      await h.db.prepare("UPDATE case_drafts SET trashed_at = ? WHERE content_id = ?")
        .bind(NOW, h.existingCase).run();
    }],
    ["no longer published", async (h) => {
      await h.db.prepare("DELETE FROM case_publication_head WHERE content_id = ?")
        .bind(h.existingCase).run();
    }],
    ["primary path owner changed", async (h) => {
      const other = "case-other-owner";
      await h.db.prepare("INSERT INTO cases (content_id, created_at) VALUES (?, ?)")
        .bind(other, NOW).run();
      await h.db.prepare("UPDATE case_canonical_urls SET content_id = ? WHERE canonical_path = ?")
        .bind(other, h.existingPath).run();
    }],
    ["approved path no longer primary", async (h) => {
      await h.db.prepare("UPDATE case_canonical_urls SET is_primary = 0 WHERE canonical_path = ?")
        .bind(h.existingPath).run();
    }],
  ];
  for (const [label, mutate] of scenarios) {
    const h = await setUpReconcileCaseHarness();
    try {
      await mutate(h);
      const result = await h.run();
      assert.equal(result.status, "stopped", label);
      if (result.status !== "stopped") continue;
      assert.equal(result.completedThisRun.length, 0, label);
      assert.match(result.failure.error, /EXISTING_CASE_CHANGED/, label);
      const ledgerCount = await h.db.prepare(
        `SELECT COUNT(*) AS n FROM wordpress_archive_ledger WHERE source_key = ?`,
      ).bind("wordpress:portfolio:https://mmeditorial.com.br/portfolio_page/caravana-siga-bem/")
        .first<{ n: number }>();
      assert.equal(ledgerCount?.n, 0, label);
    } finally {
      await h.ctx.close();
    }
  }
});

// ==================================================================
// Destination-snapshot backward-compatibility (legacy baseline projection)
// ==================================================================

function buildLegacySnapshot(
  nonCaseTables: DestinationSnapshot["tables"],
  caseTables: DestinationSnapshot["tables"],
): DestinationSnapshot {
  const tables = { ...nonCaseTables, ...caseTables };
  return { schema: "mm-editorial.destination-snapshot.v1", sha256: destinationSnapshotSha256(tables), tables };
}

test("1 an approved plan whose destination_snapshot_sha256 was captured under the OLD (Case-inclusive) snapshot algorithm validates via the verified legacy-baseline projection", () => {
  const nonCase: DestinationSnapshot["tables"] = { articles: [{ content_id: "a", kind: "release", created_at: NOW }] };
  const caseTables: DestinationSnapshot["tables"] = { case_drafts: [{ content_id: "case-1", version: 4 }] };
  const legacy = buildLegacySnapshot(nonCase, caseTables);
  const legacyBytes = new TextEncoder().encode(JSON.stringify(legacy));
  // The live (new-algorithm) snapshot never has Case tables at all.
  const live: DestinationSnapshot = { schema: "mm-editorial.destination-snapshot.v1",
    sha256: destinationSnapshotSha256(nonCase), tables: nonCase };
  const result = verifyLegacyDestinationBaseline({
    frozenSnapshotBytes: legacyBytes, expectedPlanBaselineSha256: legacy.sha256, liveSnapshot: live,
  });
  assert.equal(result.ok, true);
});

test("2 an ordinary Case content edit (different case_drafts/case_revisions content) never affects the legacy-baseline verification", () => {
  const nonCase: DestinationSnapshot["tables"] = { articles: [{ content_id: "a", kind: "release", created_at: NOW }] };
  const legacyBefore = buildLegacySnapshot(nonCase, { case_drafts: [{ content_id: "case-1", version: 4 }] });
  const legacyAfterEdit = buildLegacySnapshot(nonCase, { case_drafts: [{ content_id: "case-1", version: 5, edited: true }] });
  assert.notEqual(legacyBefore.sha256, legacyAfterEdit.sha256, "sanity: the edit does change the RAW snapshot hash");
  const live: DestinationSnapshot = { schema: "mm-editorial.destination-snapshot.v1",
    sha256: destinationSnapshotSha256(nonCase), tables: nonCase };
  // The plan was approved against the BEFORE-edit legacy hash; the artifact we can supply
  // locally is only ever the one whose bytes actually hash to that approved value.
  const result = verifyLegacyDestinationBaseline({
    frozenSnapshotBytes: new TextEncoder().encode(JSON.stringify(legacyBefore)),
    expectedPlanBaselineSha256: legacyBefore.sha256, liveSnapshot: live,
  });
  assert.equal(result.ok, true);
});

test("3 drift OUTSIDE Case scope (an ordinary Article/Organization/Event/media table) still fails the legacy-baseline projection", () => {
  const nonCaseBefore: DestinationSnapshot["tables"] = { articles: [{ content_id: "a", kind: "release", created_at: NOW }] };
  const nonCaseAfter: DestinationSnapshot["tables"] = { articles: [{ content_id: "a", kind: "release", created_at: "2027-01-01T00:00:00.000Z" }] };
  const legacy = buildLegacySnapshot(nonCaseBefore, { case_drafts: [{ content_id: "case-1", version: 4 }] });
  const live: DestinationSnapshot = { schema: "mm-editorial.destination-snapshot.v1",
    sha256: destinationSnapshotSha256(nonCaseAfter), tables: nonCaseAfter };
  const result = verifyLegacyDestinationBaseline({
    frozenSnapshotBytes: new TextEncoder().encode(JSON.stringify(legacy)),
    expectedPlanBaselineSha256: legacy.sha256, liveSnapshot: live,
  });
  assert.equal(result.ok, false);
  assert.match(result.reason, /Non-Case content drift/);
});

test("legacy-baseline verification is cryptographically anchored: a supplied artifact that does not hash to the approved plan's own frozen value is rejected outright", () => {
  const nonCase: DestinationSnapshot["tables"] = { articles: [] };
  const legacy = buildLegacySnapshot(nonCase, {});
  const live: DestinationSnapshot = { schema: "mm-editorial.destination-snapshot.v1",
    sha256: destinationSnapshotSha256(nonCase), tables: nonCase };
  const result = verifyLegacyDestinationBaseline({
    frozenSnapshotBytes: new TextEncoder().encode(JSON.stringify(legacy)),
    expectedPlanBaselineSha256: "0".repeat(64), // NOT what the artifact actually hashes to
    liveSnapshot: live,
  });
  assert.equal(result.ok, false);
  assert.match(result.reason, /does not match the approved plan/);
});

test("legacy-baseline verification rejects a tampered artifact that fails its own self-check", () => {
  const nonCase: DestinationSnapshot["tables"] = { articles: [] };
  const legacy = buildLegacySnapshot(nonCase, {});
  const tampered = { ...legacy, tables: { ...legacy.tables, articles: [{ content_id: "injected" }] } };
  const live: DestinationSnapshot = { schema: "mm-editorial.destination-snapshot.v1",
    sha256: destinationSnapshotSha256(nonCase), tables: nonCase };
  const result = verifyLegacyDestinationBaseline({
    frozenSnapshotBytes: new TextEncoder().encode(JSON.stringify(tampered)),
    expectedPlanBaselineSha256: legacy.sha256, liveSnapshot: live,
  });
  assert.equal(result.ok, false);
  assert.match(result.reason, /fails its own self-check/);
});

test("projectDestinationSnapshotTables drops any table outside the current (non-Case) query set, unchanged otherwise", () => {
  const rich: DestinationSnapshot["tables"] = {
    ...Object.fromEntries(Object.keys(DESTINATION_SNAPSHOT_QUERIES).map((k) => [k, []])),
    case_drafts: [{ content_id: "x" }],
    cases: [{ content_id: "x" }],
  };
  const projected = projectDestinationSnapshotTables(rich);
  assert.deepEqual(Object.keys(projected).sort(), Object.keys(DESTINATION_SNAPSHOT_QUERIES).sort());
  assert.ok(!("case_drafts" in projected));
  assert.ok(!("cases" in projected));
});

test("4/5 end-to-end resume: a plan whose frozen baseline used the OLD Case-inclusive algorithm applies RECONCILE_CASE via the verified legacy baseline after an intervening legitimate Case content edit", async () => {
  // Probe run: capture what the live (new-algorithm) destination snapshot looks like for
  // this exact fixture, so we can build the legacy (Case-inclusive) frozen artifact that a
  // real production plan approved under the OLD algorithm would have declared.
  const probe = await setUpReconcileCaseHarness();
  const liveTables = (await readDestinationSnapshot(probe.readDb)).tables;
  await probe.ctx.close();

  const legacy = buildLegacySnapshot(liveTables, {
    cases: [{ content_id: "case-caravana", created_at: NOW }],
    case_drafts: [{ content_id: "case-caravana", version: 4 }],
  });
  const legacyBytes = new TextEncoder().encode(JSON.stringify(legacy));

  const h = await setUpReconcileCaseHarness({
    destinationBaselineOverride: legacy.sha256,
    legacyDestinationBaselineBytes: legacyBytes,
  });
  try {
    // Without the legacy artifact, this exact same setup must still refuse — proving the
    // fix is a verified compatibility bridge, not a general relaxation.
    const withoutArtifact = await h.run();
    assert.equal(withoutArtifact.status, "refused");

    // A legitimate Case content edit AFTER the plan's baseline was frozen — must not block.
    await h.db.prepare("UPDATE case_drafts SET metadata_json = ? WHERE content_id = ?")
      .bind(JSON.stringify({ title: "Edited after freeze", slug: "x", organizationRefs: [], eventIds: [] }),
        h.existingCase).run();

    const result = await h.run({ legacyDestinationBaselineBytes: legacyBytes });
    assert.equal(result.status, "ok");
    if (result.status !== "ok") return;
    assert.equal(result.completedThisRun.length, 1);
  } finally {
    await h.ctx.close();
  }
});

test("5 CREATE_CASE's atomic path/identity collision guard remains intact under the legacy-baseline compatibility path", async () => {
  // Colliding path: the SAME primary Case path already exists for a DIFFERENT content_id
  // than what a CREATE_CASE operation targets — the atomic ledgerInsert guard (NOT EXISTS
  // over case_canonical_urls) must still refuse, exactly as before this slice.
  const ctx = await withLocalMedia();
  try {
    const db = ctx.db;
    await db.exec("DROP TABLE _migrations");
    await db.exec("CREATE TABLE d1_migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE, applied_at TEXT)");
    const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
    const migrations = readdirSync(path.join(repo, "src/server/editorial/db/migrations"))
      .filter((name) => name.endsWith(".sql")).sort();
    for (const name of migrations)
      await db.prepare("INSERT INTO d1_migrations (name, applied_at) VALUES (?, ?)").bind(name, NOW).run();

    // A pre-existing, unrelated Case already owns the exact target path.
    await db.prepare("INSERT INTO cases (content_id, created_at) VALUES ('case-collider', ?)").bind(NOW).run();
    await db.prepare(`INSERT INTO case_canonical_urls (canonical_path, content_id, is_primary, reserved_at)
      VALUES ('/cases/brasil-road-show', 'case-collider', 1, ?)`).bind(NOW).run();

    const readDb = readOnly(db);
    const destination = await readDestinationSnapshot(readDb);
    const create = operation(
      "https://mmeditorial.com.br/portfolio_page/brasil-road-show/",
      "CREATE_CASE",
      "<html><head><title>Brasil Road Expo – MM Editorial</title></head><body>legacy</body></html>",
      { entity: "case", case_slug: "brasil-road-show", title: "Brasil Road Expo",
        target_id: "wp-portfolio-case:brasil-road-show", target_path: "/cases/brasil-road-show",
        review_status: "APPROVED" },
    );
    const plan: ArchivePlan = {
      schema: PLAN_SCHEMA, plan_kind: "PORTFOLIO_SUPPLEMENT",
      supersedes_plan_sha256: PREVIOUS_PLAN, superseded_phase_counts: { DOCUMENT: 1 },
      reviewed_full_plan_sha256: "b".repeat(64), source_snapshot_manifest_sha256: SRC,
      new_source_fingerprint_sha256: NEW_SRC, destination_snapshot_sha256: destination.sha256,
      target_identity: TARGET, operations: [create.op],
    };
    const planBytes = new TextEncoder().encode(JSON.stringify(plan, null, 2) + "\n");
    const planSha = sha256(planBytes);
    await db.prepare(`INSERT INTO wordpress_archive_gate
        (singleton, target_identity, source_snapshot_sha256, approved_plan_sha256, state, installed_at)
        VALUES (1, ?, ?, ?, 'enabled', ?)`).bind(TARGET, SRC, PREVIOUS_PLAN, NOW).run();
    await db.prepare(`INSERT INTO wordpress_archive_ledger
        (operation_id, source_key, plan_sha256, source_fingerprint_sha256, target_identity,
         phase, plan_position, result, target_id, revision_id, result_fingerprint_sha256, occurred_at)
        VALUES (?, 'previous:document', ?, ?, ?, 'DOCUMENT', 0, 'staged', NULL, NULL, ?, ?)`)
      .bind("2".repeat(64), PREVIOUS_PLAN, "3".repeat(64), TARGET, "4".repeat(64), NOW).run();
    await db.prepare(`INSERT INTO wordpress_archive_checkpoint (plan_sha256, phase, next_index, version, updated_at)
        VALUES (?, 'DOCUMENT', 1, 2, ?)`).bind(PREVIOUS_PLAN, NOW).run();

    const sourceMap = new Map([[create.op.source_key, create.source]]);
    const writeDb: D1Database = {
      prepare: (sql) => db.prepare(sql), exec: (sql) => db.exec(sql),
      batch: async <T,>(statements: D1PreparedStatement[]) => db.batch<T>(statements),
    };
    const baseInputs = { planBytes, confirmPlanSha256: planSha, verifyTargetIdentity: async () => TARGET,
      readDb, sourceManifestSha256: SRC, newSourceFingerprintSha256: NEW_SRC,
      sourcePayload: (key: string) => sourceMap.get(key), expectedMigrations: migrations, maxOperations: 10 };
    await installArchiveGate({ ...baseInputs, writeDb, now: () => NOW });

    const result = await runArchiveApply({ ...baseInputs, writeDb, r2: ctx.bucket as R2Bucket,
      assetBytes: () => { throw new Error("unexpected media request"); },
      now: () => NOW, resumeCommand: "collision test" });
    assert.equal(result.status, "stopped");
    if (result.status !== "stopped") return;
    assert.equal(result.completedThisRun.length, 0);

    const draftCount = await db.prepare(
      "SELECT COUNT(*) AS n FROM case_drafts WHERE content_id = 'wp-portfolio-case:brasil-road-show'",
    ).first<{ n: number }>();
    assert.equal(draftCount?.n, 0);
  } finally {
    await ctx.close();
  }
});
