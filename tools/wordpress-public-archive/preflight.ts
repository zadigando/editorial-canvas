/** Read-only D1 preflight. Import execution is never started here. */
import type { D1Database } from "../../src/server/editorial/db/d1-types.ts";
import { preflightPlan, type ArchiveFinding, type ArchiveOperation, type ArchivePlan } from "./core.ts";
import { readDestinationSnapshot, snapshotRows, type DraftRow, type HeadRow } from "./destination-snapshot.ts";
import { PAYLOAD_OPERATIONS } from "./source-payloads.ts";

export const ARCHIVE_MIGRATION = "0012_wordpress_public_archive.sql";
export const RECOVERED_SOURCE_COUNTS = { posts:1299, pages:9, portfolio:19, mediaIdentities:1938, terms:150 };

export type ArchivePreflightReport = {
  schema:"mm-editorial.wordpress-preflight.v2";
  ok:boolean;
  planSha256:string;
  newSourceFingerprintSha256:string;
  /** Live, read-only fingerprint of pre-existing destination content. */
  destinationSnapshotSha256:string|null;
  operationCount:number;
  operationCounts:Record<string,number>;
  inspectedProductionMutations:0;
  schemaState:"unverified"|"pre-0012"|"0012-applied";
  /** Steps that must happen, under separate authorization, before apply. */
  applyPrerequisites:string[];
  blockers:ArchiveFinding[];
  holds:ArchiveFinding[];
  findings:ArchiveFinding[];
};

type UrlReservation = { canonical_path:string; content_id:string; entity:string };
const getArray = (op: ArchiveOperation, key:string):string[] =>
  Array.isArray(op[key]) ? (op[key] as string[]) : [];

export async function runArchivePreflight(input:{
  plan:ArchivePlan; rawPlan:Uint8Array; approvedPlanSha256:string;
  sourceSnapshotSha256:string; newSourceFingerprintSha256:string;
  /** Identity established read-only from Cloudflare (account, D1 UUID,
   * bindings, R2 bucket, Worker) — never copied from the plan itself. */
  verifiedTargetIdentity?:string;
  recoveredAssetKeys:ReadonlySet<string>;
  /** Migration filenames present in the repository, in order. */
  expectedMigrations:readonly string[];
  /** Read-only D1 binding; when absent, report the operator-only check. */
  db?:D1Database;
  /** Frozen source totals; defaults to the recovered 2026-09-24 checkpoint. */
  expectedSourceCounts?:typeof RECOVERED_SOURCE_COUNTS;
  /** Source keys whose checkpoint payload was verified (source-payloads.ts).
   * Absent = the checkpoint is unavailable: fail closed. */
  verifiedSourceKeys?:ReadonlySet<string>;
}):Promise<ArchivePreflightReport> {
  const early:ArchiveFinding[]=[];
  let snapshot:Awaited<ReturnType<typeof readDestinationSnapshot>>|null=null;
  if (input.db) {
    try { snapshot=await readDestinationSnapshot(input.db); }
    catch (error) { early.push({code:"D1_READ_ONLY_ERROR",detail:String(error)}); }
  }
  const base=preflightPlan({plan:input.plan,rawPlan:input.rawPlan,
    approvedSha256:input.approvedPlanSha256,
    sourceSnapshotSha256:input.sourceSnapshotSha256,
    ...(snapshot?{currentDestinationSnapshotSha256:snapshot.sha256}:{}),
    targetIdentity:input.verifiedTargetIdentity ?? "(unverified)",
    assets:input.recoveredAssetKeys});
  const blockers:ArchiveFinding[]=[...early,...base.blockers];
  const holds:ArchiveFinding[]=[...base.holds];
  const findings:ArchiveFinding[]=[...base.findings];
  const applyPrerequisites:string[]=[];
  const fail=(code:string,detail:string,sourceKey?:string)=>
    blockers.push({code,detail,...(sourceKey?{sourceKey}:{})});
  const note=(code:string,detail:string,sourceKey?:string)=>
    findings.push({code,detail,...(sourceKey?{sourceKey}:{})});
  if (input.plan.new_source_fingerprint_sha256!==input.newSourceFingerprintSha256)
    fail("NEW_SOURCE_DRIFT","Recovered binary/source fingerprint differs");
  if (!input.verifiedTargetIdentity)
    fail("TARGET_UNVERIFIED","Cloudflare account, D1 and R2 binding identity must be verified read-only");
  const docs=input.plan.operations.filter(op=>op.source_key.startsWith("wordpress:post:"));
  const pages=input.plan.operations.filter(op=>op.source_key.startsWith("wordpress:page:"));
  const portfolio=input.plan.operations.filter(op=>op.source_key.startsWith("wordpress:portfolio:"));
  const assets=input.plan.operations.filter(op=>op.phase==="MEDIA");
  const terms=input.plan.operations.filter(op=>op.entity==="taxonomy");
  // The plan claims these payloads will be imported: absence is fail-closed,
  // exactly like a media binary the plan claims it will upload.
  const needsPayload=input.plan.operations.filter(op=>PAYLOAD_OPERATIONS.has(op.operation));
  if (!input.verifiedSourceKeys)
    fail("SOURCE_CHECKPOINT_UNAVAILABLE",`${needsPayload.length} operations need verified WordPress source payloads; no checkpoint was supplied`);
  else for (const op of needsPayload)
    if (!input.verifiedSourceKeys.has(op.source_key))
      fail("SOURCE_PAYLOAD_MISSING","Source payload absent or fingerprint differs from plan",op.source_key);
  const expected=input.expectedSourceCounts??RECOVERED_SOURCE_COUNTS;
  if (docs.length!==expected.posts || pages.length!==expected.pages || portfolio.length!==expected.portfolio ||
      assets.length!==expected.mediaIdentities || terms.length!==expected.terms)
    fail("SOURCE_COUNT_DRIFT","Frozen source and plan operation totals disagree");
  // Documents citing unavailable media still import; the dependency stays
  // explicit in media_relationships_json. Recorded, never a global blocker.
  for (const op of [...docs,...pages]) {
    for (const key of getArray(op,"failed_asset_source_keys"))
      note("SOURCE_DEPENDENCY_MISSING",`Referenced asset ${key} returned 404`,op.source_key);
    if (op.source_access_pending_featured_media_id)
      note("HIDDEN_FEATURED_MEDIA",`WordPress ID ${String(op.source_access_pending_featured_media_id)} is not public`,op.source_key);
    for (const url of getArray(op,"unresolved_media_urls"))
      note("UNRESOLVED_INLINE_MEDIA",`Unmatched preserved inline URL: ${url}`,op.source_key);
  }
  let schemaState:ArchivePreflightReport["schemaState"]="unverified";
  if (!input.db) fail("D1_READ_ONLY_UNAVAILABLE","No read-only production D1 view of schema, draft versions or reserved paths");
  else if (snapshot) try {
    const applied=(await input.db.prepare("SELECT name FROM d1_migrations ORDER BY id")
      .all<{name:string}>()).results.map(x=>x.name);
    const pre=input.expectedMigrations.filter(x=>x!==ARCHIVE_MIGRATION);
    const same=(a:readonly string[],b:readonly string[])=>a.length===b.length&&a.every((x,i)=>x===b[i]);
    if (same(applied,input.expectedMigrations)) schemaState="0012-applied";
    else if (same(applied,pre)) {
      schemaState="pre-0012";
      const partial=(await input.db.prepare(`SELECT name FROM sqlite_master
        WHERE substr(name, 1, 10) = 'wordpress_'`).all<{name:string}>()).results;
      if (partial.length) fail("SCHEMA_DRIFT",`Archive objects exist without migration row: ${partial.map(x=>x.name).join(",")}`);
      applyPrerequisites.push(`Apply ${ARCHIVE_MIGRATION} to production (separately authorized; not done by preflight)`);
    } else fail("SCHEMA_DRIFT",`Destination migrations [${applied.join(",")}] match neither repository level`);
    applyPrerequisites.push("Install wordpress_archive_gate for this exact plan SHA and verified target (separately authorized)");
    const rows=(await input.db.prepare(`
      SELECT canonical_path,content_id,'article' AS entity FROM canonical_urls
      UNION ALL SELECT canonical_path,content_id,'case' FROM case_canonical_urls
      UNION ALL SELECT canonical_path,content_id,'organization' FROM organization_canonical_urls
      UNION ALL SELECT canonical_path,content_id,'event' FROM event_canonical_urls
    `).all<UrlReservation>()).results;
    const byPath=new Map<string,UrlReservation[]>();
    for (const row of rows) byPath.set(row.canonical_path,[...(byPath.get(row.canonical_path)??[]),row]);
    const heads=new Map(snapshotRows<HeadRow>(snapshot,"article_publication_head").map(r=>[r.content_id,r]));
    const drafts=new Map(snapshotRows<DraftRow>(snapshot,"article_drafts").map(r=>[r.content_id,r]));
    for (const op of [...docs,...pages]) {
      const path=String(op.target_path);
      const matches=byPath.get(path)??[];
      if (op.operation==="RECONCILE_EXACT") {
        if (matches.length!==1 || matches[0]?.entity!=="article" || matches[0]?.content_id!==op.target_id)
          fail("EXACT_OWNER_MISMATCH","Approved CMS article path has no unique article owner",op.source_key);
        const head=heads.get(String(op.target_id)),draft=drafts.get(String(op.target_id));
        if (head?.revision_id!==op.expected_head_revision_id || draft?.version!==op.expected_draft_version ||
            draft?.trashed_at!==null)
          fail("EXACT_MATCH_DRIFT","Current head revision/draft version differs from the approved plan",op.source_key);
      } else if (op.operation==="CREATE" || op.operation==="HISTORICAL_PAGE_IMPORT") {
        if (matches.length) fail("SLUG_COLLISION",`Destination path ${path} is already reserved`,op.source_key);
      }
    }
    const imported=(await input.db.prepare(`SELECT content_id FROM articles
      WHERE content_id LIKE 'wp-post:%'`).all<{content_id:string}>()).results;
    if (schemaState==="0012-applied") {
      const staged=(await input.db.prepare("SELECT operation_id FROM wordpress_archive_ledger").all<{operation_id:string}>()).results;
      if (staged.length || imported.length)
        fail("DESTINATION_ALREADY_STAGED",`${staged.length} ledger rows / ${imported.length} wp-post articles require checkpoint reconciliation`);
    } else if (imported.length) fail("DESTINATION_ALREADY_STAGED",`${imported.length} wp-post articles exist without archive schema`);
  } catch (error) {
    fail("D1_READ_ONLY_ERROR",String(error));
  }
  return {schema:"mm-editorial.wordpress-preflight.v2",ok:blockers.length===0,
    planSha256:input.approvedPlanSha256,
    newSourceFingerprintSha256:input.newSourceFingerprintSha256,
    destinationSnapshotSha256:snapshot?.sha256??null,
    operationCount:input.plan.operations.length,operationCounts:base.operationCounts,
    inspectedProductionMutations:0,schemaState,applyPrerequisites,blockers,holds,findings};
}
