/** Read-only completeness check. Every planned identity receives a result. */
import type { D1Database } from "../../src/server/editorial/db/d1-types.ts";
import { EXECUTABLE_OPERATIONS, HELD_OPERATIONS, sha256, type ArchivePlan } from "./core.ts";

type AppliedLedger={operation_id:string;source_key:string;plan_sha256:string;
  source_fingerprint_sha256:string;result_fingerprint_sha256:string;
  target_id:string|null;revision_id:string|null;result:string};
export type PostflightEntry={sourceKey:string;operationId:string;operation:string;
  result:string;targetId:string|null;revisionId:string|null;
  originalDate:string|null;canonicalPath:string|null;
  sourceFingerprintSha256:string;resultFingerprintSha256:string|null;
  assetDependencies:string[]};

export function reconcilePostflight(plan:ArchivePlan,approvedPlanSha256:string,
  ledger:readonly AppliedLedger[]) {
  const byId=new Map(ledger.map(row=>[row.operation_id,row]));
  const errors:string[]=[];
  if (byId.size!==ledger.length) errors.push("DUPLICATE_LEDGER_IDENTITIES");
  const known=new Set(plan.operations.map(op=>op.operation_id));
  for (const row of ledger) if (!known.has(row.operation_id)) errors.push(`UNPLANNED:${row.operation_id}`);
  const entries:PostflightEntry[]=plan.operations.map(op=>{
    const row=byId.get(op.operation_id);
    const expected=sha256(`${op.operation_id}\n${op.source_fingerprint_sha256}\n${String(op.target_id??"")}`);
    if (row && (row.plan_sha256!==approvedPlanSha256 || row.source_key!==op.source_key ||
        row.source_fingerprint_sha256!==op.source_fingerprint_sha256 ||
        row.result_fingerprint_sha256!==expected))
      errors.push(`LEDGER_DRIFT:${op.source_key}`);
    if (row && row.result!==(
      op.operation==="RECONCILE_EXACT" || op.operation==="RECONCILE_CASE"
        ? "reconciled" : "staged"))
      errors.push(`LEDGER_RESULT_DRIFT:${op.source_key}`);
    const disposition=row?.result??(
      op.operation==="SOURCE_MISSING" || op.operation==="SOURCE_ACCESS_PENDING" ? op.operation :
      HELD_OPERATIONS.has(op.operation) ? "AWAITING_REVIEW" :
      op.operation==="NO_OP" ? "NO_OP" : "PENDING");
    return {sourceKey:op.source_key,operationId:op.operation_id,
      operation:op.operation,result:disposition,targetId:row?.target_id??null,
      revisionId:row?.revision_id??null,
      originalDate:typeof op.original_published_date==="string"?op.original_published_date:null,
      canonicalPath:typeof op.target_path==="string"?op.target_path:null,
      sourceFingerprintSha256:op.source_fingerprint_sha256,
      resultFingerprintSha256:row?.result_fingerprint_sha256??null,
      assetDependencies:Array.isArray(op.referenced_asset_source_keys)
        ? op.referenced_asset_source_keys as string[] : []};
  });
  const totals:Record<string,number>={};
  for(const entry of entries) totals[entry.result]=(totals[entry.result]??0)+1;
  // Complete = every executable operation has its ledger result. Preserved
  // source gaps and NO_OP are terminal by design; held review items are
  // accounted for but reported separately — they are not silently "done".
  return {schema:"mm-editorial.wordpress-postflight.v2",complete:errors.length===0 &&
    entries.every(e=>!EXECUTABLE_OPERATIONS.has(e.operation) ||
      e.result===(
        e.operation==="RECONCILE_EXACT" || e.operation==="RECONCILE_CASE"
          ? "reconciled" : "staged")),
    heldForReview:entries.filter(e=>e.result==="AWAITING_REVIEW").length,
    preservedSourceGaps:entries.filter(e=>e.result==="SOURCE_MISSING"||e.result==="SOURCE_ACCESS_PENDING").length,
    planSha256:approvedPlanSha256,planOperations:plan.operations.length,
    accountedFor:entries.length,ledgerCount:ledger.length,totals,errors,entries};
}

export async function readOnlyPostflight(db:D1Database,plan:ArchivePlan,approvedPlanSha256:string) {
  const ledger=(await db.prepare(`SELECT operation_id,source_key,plan_sha256,
    source_fingerprint_sha256,result_fingerprint_sha256,target_id,revision_id,result
    FROM wordpress_archive_ledger`).all<AppliedLedger>()).results;
  return reconcilePostflight(plan,approvedPlanSha256,ledger);
}
