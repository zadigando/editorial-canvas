import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { buildRevisionContent } from "../src/server/editorial/persistence/article-revisions.ts";
import type { D1Database } from "../src/server/editorial/db/d1-types.ts";
import { historicalSrcDoc } from "../src/content/legacy-html.ts";
import { withLocalMedia } from "./helpers/local-media.ts";
import { assertReadOnlySql } from "../tools/release-import/wrangler-d1-readonly.ts";
import { applyOne } from "../tools/wordpress-public-archive/apply-one.ts";
import { runArchivePreflight } from "../tools/wordpress-public-archive/preflight.ts";
import { readOnlyPostflight } from "../tools/wordpress-public-archive/postflight.ts";
import { readDestinationSnapshot } from "../tools/wordpress-public-archive/destination-snapshot.ts";
import { derivePlan } from "../tools/wordpress-public-archive/derive-plan.ts";
import { hashTarMembers } from "../tools/wordpress-public-archive/verify-media-archives.ts";
import { verifySourcePayloads } from "../tools/wordpress-public-archive/source-payloads.ts";
import { buildWordpressArticleRevision, PLAN_SCHEMA, readApprovedPlan, safeLegacyAssetHeaders,
  sha256, type ArchiveOperation, type ArchivePlan, type WordPressPost,
} from "../tools/wordpress-public-archive/core.ts";

const S="a".repeat(64);
const D="b".repeat(64);
const TARGET="local-test:DB:MEDIA";
const NOW="2026-09-24T21:00:00.000Z";
const post:WordPressPost={id:31,type:"post",slug:"legacy-release",
  link:"https://mmeditorial.com.br/legacy-release/",
  date:"2015-05-13T08:00:00",date_gmt:"2015-05-13T11:00:00",
  modified_gmt:"2016-03-17T11:00:00",title:{rendered:"Exemplo histórico"},
  excerpt:{rendered:"<p>Resumo antigo</p>"},
  content:{rendered:"<table><tr><td>Original</td></tr></table><script>evil()</script>"},
  categories:[76],tags:[5],author:2,featured_media:500};
const page={id:41,type:"page",slug:"historia",
  link:"https://mmeditorial.com.br/historia/",
  date_gmt:"2017-03-01T12:00:00",modified_gmt:"2020-02-01T12:00:00",
  content:{rendered:"<form action='/old'><table><tr><td>Arquivo</td></tr></table></form>"}};
const category={id:76,name:"Cliente",slug:"cliente",link:"https://mmeditorial.com.br/category/cliente/",count:1};
const tag={id:5,name:"Antiga",slug:"antiga",link:"https://mmeditorial.com.br/tag/antiga/",count:1};
const PNG=new Uint8Array(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScL4/gAAAABJRU5ErkJggg==","base64"));
const PRE_0012=(f:string)=>f<"0012_wordpress_public_archive.sql";

function canonical(value:unknown):string {
  return JSON.stringify(value,(_k,v:unknown)=>v && typeof v==="object" && !Array.isArray(v)
    ? Object.fromEntries(Object.entries(v as Record<string,unknown>)
      .sort(([a],[b])=>a<b?-1:a>b?1:0)) : v);
}
function op(key:string,action:string,payload:unknown,other:Record<string,unknown>={}):ArchiveOperation {
  const fp=sha256(canonical(payload));
  return {operation_id:sha256(`${key}\n${action}\n${fp}`),source_key:key,
    operation:action,source_fingerprint_sha256:fp,...other};
}
function testPlan(operations:ArchiveOperation[],destination=D,schema=PLAN_SCHEMA){
  const plan:ArchivePlan={schema,
    source_snapshot_manifest_sha256:S,new_source_fingerprint_sha256:S,
    destination_snapshot_sha256:destination,target_identity:TARGET,operations};
  const raw=Buffer.from(JSON.stringify(plan)+"\n");
  return {plan,raw,approved:sha256(raw)};
}
function sampleOperations(){
  const media=(key:string,role:string)=>op(key,"MEDIA_UPLOAD",
    {identity:key,url:"https://mmeditorial.com.br/wp-content/uploads/x.png",sha256:sha256(PNG),
      byte_size:PNG.length,status:"DOWNLOADED"},
    {phase:"MEDIA",wordpress_attachment_id:500,variant_role:role,
      url:"https://mmeditorial.com.br/wp-content/uploads/x.png",filename:"x.png",
      sha256:sha256(PNG),byte_size:PNG.length,width:1,height:1,mime_type:"image/png"});
  const cat=op("wordpress:category:76","CREATE",category,
    {phase:"TAXONOMY",entity:"taxonomy",taxonomy:"category"});
  const term=op("wordpress:tag:5","CREATE",tag,
    {phase:"TAXONOMY",entity:"taxonomy",taxonomy:"post_tag"});
  const doc=op("wordpress:post:31","CREATE",post,
    {phase:"DOCUMENT",entity:"release",target_id:"wp-post:31",revision_id:"wp-revision:31:abc",
      target_path:"/releases/legacy-release",plain_title:"Exemplo histórico",extracted_at:NOW,
      referenced_media_urls:["https://mmeditorial.com.br/wp-content/uploads/x.png"],
      referenced_asset_source_keys:["wordpress:media:500"],failed_asset_source_keys:[],
      unresolved_media_urls:[],source_access_pending_featured_media_id:null});
  const p=op("wordpress:page:41","HISTORICAL_PAGE_IMPORT",page,
    {phase:"HISTORICAL",target_id:"wp-page:41",title:"História",
      target_path:"/arquivo/wordpress/pagina/41",extracted_at:NOW});
  return {media1:media("wordpress:media:500","source"),
    media2:media("wordpress:media-original:500","full-size"),cat,term,doc,p};
}
async function installGate(db:D1Database,approved:string,phases:string[]){
  await db.prepare(`INSERT INTO wordpress_archive_gate
    (singleton,target_identity,source_snapshot_sha256,approved_plan_sha256,state,installed_at)
    VALUES (1,?,?,?,'enabled',?)`).bind(TARGET,S,approved,NOW).run();
  for(const phase of phases)
    await db.prepare(`INSERT INTO wordpress_archive_checkpoint
      (plan_sha256,phase,next_index,version,updated_at) VALUES (?,?,0,1,?)`)
      .bind(approved,phase,NOW).run();
}
/** An existing, approved, published CMS Release (local fixture only). */
async function seedPublishedRelease(db:D1Database,id:string,pathName:string,revision:string,version:number){
  await db.prepare("INSERT INTO articles (content_id,kind,created_at) VALUES (?,'release',?)").bind(id,NOW).run();
  await db.prepare(`INSERT INTO article_drafts (content_id,version,kind,metadata_json,document_json,created_at,updated_at)
    VALUES (?,?,'release','{}','{}',?,?)`).bind(id,version,NOW,NOW).run();
  await db.prepare(`INSERT INTO article_revisions (revision_id,content_id,article_json,document_json,trace_json,
    binding_json,normalization_status,metadata_fingerprint,body_fingerprint,created_at)
    VALUES (?,?,'{}','{}','{}','{}','complete',?,?,?)`).bind(revision,id,S,D,NOW).run();
  await db.prepare("INSERT INTO canonical_urls (canonical_path,content_id,is_primary,reserved_at) VALUES (?,?,1,?)")
    .bind(pathName,id,NOW).run();
  await db.prepare(`INSERT INTO article_publication_head (content_id,revision_id,assembly_id,published_at,editorial_date)
    VALUES (?,?,'assembly',?,'2015-05-13')`).bind(id,revision,NOW).run();
}
/** Production-shaped view: Wrangler records migrations in d1_migrations(name),
 * and every statement must pass the production transport's SELECT guard. */
async function productionShapedReadOnly(db:D1Database,migrations:string[]){
  // Production has no local-harness `_migrations` table (verified live DDL).
  await db.exec("DROP TABLE _migrations");
  await db.exec("CREATE TABLE IF NOT EXISTS d1_migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE, applied_at TEXT)");
  for(const name of migrations)
    await db.prepare("INSERT INTO d1_migrations (name,applied_at) VALUES (?,?)").bind(name,NOW).run();
  const issued:string[]=[];
  const view={prepare:(sql:string)=>{assertReadOnlySql(sql);issued.push(sql);return db.prepare(sql);},
    batch:async()=>{throw new Error("batch attempted");},
    exec:async()=>{throw new Error("exec attempted");}} as unknown as D1Database;
  return {view,issued};
}
const MIGRATIONS=["0001_init.sql","0002_media_foundation.sql","0003_media_review_confirmations.sql",
  "0004_organizations.sql","0005_cases.sql","0006_home_case_curation.sql","0007_trash_lifecycle.sql",
  "0008_permanent_delete.sql","0009_events.sql","0010_organization_body.sql",
  "0011_article_editorial_date.sql","0012_wordpress_public_archive.sql"];
const SMALL_COUNTS={posts:1,pages:1,portfolio:0,mediaIdentities:2,terms:2};

test("plan identities, byte SHA, drift checks and superseded v1 schema fail closed",()=>{
  const ops=sampleOperations(), {plan,raw,approved}=testPlan(Object.values(ops));
  assert.equal(readApprovedPlan(raw,approved).operations.length,6);
  assert.throws(()=>readApprovedPlan(Buffer.concat([raw,Buffer.from(" ")]),approved),/Stale/);
  assert.throws(()=>readApprovedPlan(raw,"0".repeat(64)),/Stale/);
  const corrupt=structuredClone(plan);corrupt.operations[0]!.operation_id="1".repeat(64);
  const bytes=Buffer.from(JSON.stringify(corrupt));
  assert.throws(()=>readApprovedPlan(bytes,sha256(bytes)),/Invalid source operation identity/);
  // A v1 plan (the stale Work plan's schema) is refused even with a matching SHA.
  const v1=testPlan(Object.values(ops),D,"mm-editorial.wordpress-applicable-plan.v1");
  assert.throws(()=>readApprovedPlan(v1.raw,v1.approved),/superseded/);
});

test("trusted source provenance retains dates while ordinary content remains native",async()=>{
  const built=await buildWordpressArticleRevision({post,plainTitle:"Exemplo histórico",
    sourceFingerprint:sha256(canonical(post)),snapshotFingerprint:S,
    extractedAt:NOW,contentId:"wp-post:31",revisionId:"wp-revision:31:abc"});
  assert.equal(built.article.kind,"release");
  assert.equal(built.article.editorialDate,"2015-05-13");
  assert.equal(built.article.revision.provenance.system,"wordpress");
  assert.equal(built.body.normalizationStatus,"review-required");
  assert.equal(JSON.stringify(built.body.document).includes("<table>"),false);
  const native=await buildRevisionContent({contentId:"native:1",revisionId:"native-rev:1",
    kind:"release",metadata:{title:"Nativo",editorialDate:"2026-09-24",
      organizationRefs:[],caseIds:[],eventIds:[],taxonomyRefs:[]},
    document:{version:2,blocks:[{type:"paragraph",content:[{type:"text",text:"Corpo nativo"}]}]},now:NOW});
  assert.deepEqual(native.article.revision.provenance,{system:"native"});
});

test("HTML is preserved as source and rendered in opaque CSP sandbox; scripts are inert",()=>{
  const result=historicalSrcDoc(post.content.rendered);
  assert.ok(result.includes(post.content.rendered));
  assert.match(result,/script-src 'none'/);
  assert.match(result,/form-action 'none'/);
  assert.match(result,/frame-src 'none'/);
  assert.equal(safeLegacyAssetHeaders("application/javascript","legacy.js",true)["Content-Type"],
    "application/octet-stream");
  assert.match(safeLegacyAssetHeaders("application/pdf","old.pdf",false)["Content-Disposition"],/attachment/);
});

test("zero-write preflight on production-shaped D1: gaps are findings, reviews are holds, drift fails closed",async()=>{
  const ctx=await withLocalMedia({migrationFilter:PRE_0012});
  try {
    await seedPublishedRelease(ctx.db,"release-import:existing","/releases/existing","rev-1",3);
    const {view,issued}=await productionShapedReadOnly(ctx.db,MIGRATIONS.slice(0,11));
    const destination=(await readDestinationSnapshot(view)).sha256;
    const operations=sampleOperations();
    const citing={...operations.doc,failed_asset_source_keys:["wordpress:media:13091"],
      source_access_pending_featured_media_id:12722};
    const likely=op("wordpress:post:91","REVIEW_LIKELY",{id:91},{phase:"DOCUMENT"});
    const missing=op("wordpress:media:13091","SOURCE_MISSING",{id:13091},{phase:"MEDIA"});
    const pending=op("wordpress:media:nonpublic-declared-gap","SOURCE_ACCESS_PENDING",{count:153},{phase:"ACCESS"});
    const build=(ops:ArchiveOperation[],dest=destination)=>testPlan(ops,dest);
    const run=(p:ReturnType<typeof build>,extra:Partial<Parameters<typeof runArchivePreflight>[0]>={})=>
      runArchivePreflight({plan:p.plan,rawPlan:p.raw,approvedPlanSha256:p.approved,
        sourceSnapshotSha256:S,newSourceFingerprintSha256:S,verifiedTargetIdentity:TARGET,
        recoveredAssetKeys:new Set([operations.media1.source_key,operations.media2.source_key]),
        verifiedSourceKeys:new Set([operations.cat,operations.term,citing,operations.p].map(x=>x.source_key)),
        expectedMigrations:MIGRATIONS,expectedSourceCounts:{...SMALL_COUNTS,posts:2,mediaIdentities:3},
        db:view,...extra});
    const all=[operations.media1,operations.media2,missing,operations.cat,operations.term,
      citing,likely,operations.p,pending];
    const report=await run(build(all));
    assert.deepEqual(report.blockers,[]);
    assert.equal(report.ok,true);
    assert.equal(report.schemaState,"pre-0012");
    assert.equal(report.destinationSnapshotSha256,destination);
    assert.ok(report.applyPrerequisites.some(x=>x.includes("0012_wordpress_public_archive.sql")));
    assert.deepEqual(report.holds.map(x=>x.sourceKey),["wordpress:post:91"]);
    assert.deepEqual(report.findings.map(x=>x.code).sort(),
      ["HIDDEN_FEATURED_MEDIA","SOURCE_ACCESS_PENDING","SOURCE_DEPENDENCY_MISSING","SOURCE_MISSING"]);
    assert.equal(report.inspectedProductionMutations,0);
    assert.ok(issued.length>20 && issued.every(x=>/^\s*SELECT/i.test(x)));

    const codes=async(p:ReturnType<typeof build>,extra={})=>(await run(p,extra)).blockers.map(x=>x.code);
    assert.ok((await codes(build(all),{recoveredAssetKeys:new Set([operations.media1.source_key])})).includes("ASSET_MISSING"));
    assert.ok((await codes(build(all),{verifiedTargetIdentity:undefined})).includes("TARGET_UNVERIFIED"));
    // Payloads the plan will import must be present and verified — like media bytes.
    assert.ok((await codes(build(all),{verifiedSourceKeys:undefined})).includes("SOURCE_CHECKPOINT_UNAVAILABLE"));
    assert.ok((await codes(build(all),{verifiedSourceKeys:new Set([operations.cat.source_key])})).includes("SOURCE_PAYLOAD_MISSING"));
    assert.ok((await codes(build(all),{expectedMigrations:[...MIGRATIONS,"0013_unknown.sql"]})).includes("SCHEMA_DRIFT"));
    const colliding={...citing,target_path:"/releases/existing"};
    assert.ok((await codes(build(all.map(x=>x===citing?colliding:x)))).includes("SLUG_COLLISION"));
    // Any edit to pre-existing content after the snapshot is production drift.
    await ctx.db.prepare("UPDATE article_drafts SET version = 4 WHERE content_id = 'release-import:existing'").run();
    assert.ok((await codes(build(all))).includes("DESTINATION_DRIFT"));
  } finally {await ctx.close();}
});

test("local D1/R2 bounded apply proves variants, revisions, URL conflict and resumable checkpoint",async()=>{
  const ctx=await withLocalMedia();
  try {
    const ops=sampleOperations();
    const {plan,raw,approved}=testPlan(Object.values(ops));
    await installGate(ctx.db,approved,["MEDIA","TAXONOMY","DOCUMENT","HISTORICAL"]);
    const apply=(operation:ArchiveOperation,index:number,payload?:unknown,bytes?:Uint8Array,version=index+1)=>
      applyOne({db:ctx.db,r2:ctx.bucket,plan,rawPlan:raw,approvedPlanSha256:approved,
      sourceSnapshotSha256:S,currentDestinationSnapshotSha256:D,targetIdentity:TARGET,
      operation,expectedCheckpointIndex:index,expectedCheckpointVersion:version,now:NOW,
        ...(payload!==undefined?{sourcePayload:payload as never}:{}),
        ...(bytes!==undefined?{assetBytes:bytes}:{})});
    await assert.rejects(()=>apply(ops.doc,77,post),/Stale or missing optimistic checkpoint/);
    // The checkpoint is a plan position: media2 cannot jump ahead of media1.
    await assert.rejects(()=>apply(ops.media2,0,undefined,PNG,1),/Stale or missing optimistic checkpoint/);
    await apply(ops.media1,0,undefined,PNG);
    await apply(ops.media2,1,undefined,PNG);
    const variants=(await ctx.db.prepare(`SELECT asset_key,sha256,object_key
      FROM wordpress_archive_assets ORDER BY asset_key`).all()).results as
      {asset_key:string;sha256:string;object_key:string}[];
    assert.equal(variants.length,2);
    assert.equal(variants[0]!.sha256,variants[1]!.sha256);
    assert.equal(variants[0]!.object_key,variants[1]!.object_key);
    await apply(ops.cat,0,category);await apply(ops.term,1,tag);
    assert.equal((await apply(ops.doc,0,post)).status,"applied");
    assert.equal((await apply(ops.doc,0,post)).status,"already-applied");
    await apply(ops.p,0,page);
    const saved=await ctx.db.prepare(`SELECT rendered_html,media_relationships_json,
      original_published_at,original_modified_at FROM wordpress_archive_documents
      WHERE source_key='wordpress:post:31'`).first<{rendered_html:string;
      media_relationships_json:string;original_published_at:string;original_modified_at:string}>();
    assert.equal(saved?.rendered_html,post.content.rendered);
    assert.equal(saved?.original_published_at,post.date_gmt);
    assert.equal(saved?.original_modified_at,post.modified_gmt);
    assert.deepEqual(JSON.parse(saved!.media_relationships_json).assetKeys,["wordpress:media:500"]);
    assert.equal((await ctx.db.prepare(`SELECT COUNT(*) AS n FROM article_publication_head`)
      .first<{n:number}>())?.n,0);
    assert.equal((await ctx.db.prepare(`SELECT COUNT(*) AS n FROM wordpress_archive_document_terms`)
      .first<{n:number}>())?.n,2);
    assert.equal((await ctx.db.prepare(`SELECT COUNT(*) AS n FROM wordpress_historical_pages`)
      .first<{n:number}>())?.n,1);
    const outcome=await readOnlyPostflight(ctx.db,plan,approved);
    assert.equal(outcome.accountedFor,6);
    assert.equal(outcome.complete,true);
    await assert.rejects(()=>applyOne({db:ctx.db,r2:ctx.bucket,plan,
      rawPlan:Buffer.from(JSON.stringify(plan)),approvedPlanSha256:approved,
      sourceSnapshotSha256:S,currentDestinationSnapshotSha256:D,targetIdentity:TARGET,
      operation:ops.doc,expectedCheckpointIndex:0,expectedCheckpointVersion:2,now:NOW,
      sourcePayload:post}),/Preflight failed/);
    // Immutable archive and ledger prohibit silent edits or deletion.
    await assert.rejects(()=>ctx.db.prepare(`UPDATE wordpress_archive_documents
      SET rendered_html = '' WHERE source_key='wordpress:post:31'`).run(),/immutable/);
    await assert.rejects(()=>ctx.db.prepare("DELETE FROM wordpress_archive_ledger").run(),/append-only/);
  } finally {await ctx.close();}
});

test("local path collision rolls back a unit; PDF downloads and JS stays quarantined",async()=>{
  const ctx=await withLocalMedia();
  try {
    const pdf=Buffer.from("%PDF-1.4\nendobj\n"),js=Buffer.from("alert('historical');");
    const asset=(key:string,filename:string,mime:string,bytes:Buffer)=>
      op(key,"ASSET_ARCHIVE",{identity:key,url:"https://mmeditorial.com.br/wp-content/uploads/"+filename,
        sha256:sha256(bytes),byte_size:bytes.length,status:"DOWNLOADED"},
      {phase:"MEDIA",wordpress_attachment_id:123,variant_role:"source",
        url:"https://mmeditorial.com.br/wp-content/uploads/"+filename,
        filename,sha256:sha256(bytes),byte_size:bytes.length,mime_type:mime});
    const pdfOp=asset("wordpress:media:123","old.pdf","application/pdf",pdf);
    const jsOp=asset("wordpress:media:124","old.js","application/javascript",js);
    const first={...post,id:55,slug:"collision",link:"https://mmeditorial.com.br/collision/",
      categories:[],tags:[],featured_media:0};
    const second={...first,id:56,link:"https://mmeditorial.com.br/collision/?historical=56"};
    const doc=(id:number,payload:WordPressPost)=>op(`wordpress:post:${id}`,"CREATE",payload,
      {phase:"DOCUMENT",entity:"release",target_id:`wp-post:${id}`,
        revision_id:`wp-revision:${id}:abc`,target_path:"/releases/collision",
        plain_title:"Exemplo histórico",extracted_at:NOW});
    const firstOp=doc(55,first),secondOp=doc(56,second);
    const {plan,raw,approved}=testPlan([pdfOp,jsOp,firstOp,secondOp]);
    await installGate(ctx.db,approved,["MEDIA","DOCUMENT"]);
    const apply=(operation:ArchiveOperation,index:number,source?:WordPressPost,bytes?:Buffer)=>
      applyOne({db:ctx.db,r2:ctx.bucket,plan,rawPlan:raw,
        approvedPlanSha256:approved,sourceSnapshotSha256:S,
        currentDestinationSnapshotSha256:D,targetIdentity:TARGET,
        operation,expectedCheckpointIndex:index,expectedCheckpointVersion:index+1,
        now:NOW,...(source?{sourcePayload:source}:{}),...(bytes?{assetBytes:bytes}:{})});
    await apply(pdfOp,0,undefined,pdf);
    await apply(jsOp,1,undefined,js);
    await apply(firstOp,0,first);
    await assert.rejects(()=>apply(secondOp,1,second),/UNIQUE|constraint|conflict|batch/i);
    const state=await ctx.db.prepare(`SELECT version,next_index
      FROM wordpress_archive_checkpoint WHERE phase='DOCUMENT'`)
      .first<{version:number;next_index:number}>();
    assert.deepEqual(state,{version:2,next_index:1});
    assert.equal((await ctx.db.prepare(`SELECT COUNT(*) AS n FROM wordpress_archive_ledger`)
      .first<{n:number}>())?.n,3);
    const disposition=(await ctx.db.prepare(`SELECT mime_type,disposition FROM wordpress_archive_assets
      ORDER BY asset_key`).all<{mime_type:string;disposition:string}>()).results;
    assert.deepEqual(disposition,[{mime_type:"application/pdf",disposition:"download-only"},
      {mime_type:"application/octet-stream",disposition:"quarantined"}]);
    const pending=await readOnlyPostflight(ctx.db,plan,approved);
    assert.equal(pending.accountedFor,4);
    assert.equal(pending.complete,false);
    assert.equal(pending.totals["PENDING"],1);
  } finally {await ctx.close();}
});

test("exact match attaches provenance only, rejects a moved revision, never duplicates",async()=>{
  const ctx=await withLocalMedia();
  try {
    const existing="release-import:current";
    await seedPublishedRelease(ctx.db,existing,"/releases/legacy-release","rev-current",3);
    const ops=sampleOperations();
    const exact=op("wordpress:post:31","RECONCILE_EXACT",post,
      {phase:"DOCUMENT",entity:"release",target_id:existing,target_path:"/releases/legacy-release",
        expected_head_revision_id:"rev-current",expected_draft_version:3,
        source_url:post.link,slug:post.slug,extracted_at:NOW,
        referenced_asset_source_keys:[],failed_asset_source_keys:[],unresolved_media_urls:[]});
    const {plan,raw,approved}=testPlan([ops.cat,ops.term,exact]);
    await installGate(ctx.db,approved,["TAXONOMY","DOCUMENT"]);
    const apply=(operation:ArchiveOperation,index:number,payload:unknown)=>
      applyOne({db:ctx.db,r2:ctx.bucket,plan,rawPlan:raw,approvedPlanSha256:approved,
        sourceSnapshotSha256:S,currentDestinationSnapshotSha256:D,targetIdentity:TARGET,
        operation,expectedCheckpointIndex:index,expectedCheckpointVersion:index+1,now:NOW,
        sourcePayload:payload as never});
    await apply(ops.cat,0,category);await apply(ops.term,1,tag);
    const count=async(table:string)=>(await ctx.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first<{n:number}>())?.n;
    // An editor saved the CMS Release after the plan froze it: fail closed, write nothing.
    await ctx.db.prepare(`UPDATE article_drafts SET version = 4 WHERE content_id = ?`).bind(existing).run();
    await assert.rejects(()=>apply(exact,0,post),/Optimistic gate rejected mutation/);
    assert.equal(await count("wordpress_archive_documents"),0);
    assert.equal(await count("wordpress_archive_ledger"),2);
    await ctx.db.prepare(`UPDATE article_drafts SET version = 3 WHERE content_id = ?`).bind(existing).run();
    assert.equal((await apply(exact,0,post)).status,"applied");
    assert.equal((await apply(exact,0,post)).status,"already-applied");
    assert.equal(await count("articles"),1);
    assert.equal(await count("article_revisions"),1);
    assert.equal(await count("canonical_urls"),1);
    const head=await ctx.db.prepare("SELECT revision_id FROM article_publication_head WHERE content_id = ?")
      .bind(existing).first<{revision_id:string}>();
    assert.equal(head?.revision_id,"rev-current");
    const archived=await ctx.db.prepare(`SELECT target_kind,target_id,rendered_html FROM wordpress_archive_documents`)
      .first<{target_kind:string;target_id:string;rendered_html:string}>();
    assert.deepEqual(archived,{target_kind:"article",target_id:existing,rendered_html:post.content.rendered});
    assert.equal((await ctx.db.prepare("SELECT target_id FROM wordpress_archive_url_sources WHERE legacy_url = ?")
      .bind(post.link).first<{target_id:string}>())?.target_id,existing);
    const outcome=await readOnlyPostflight(ctx.db,plan,approved);
    assert.equal(outcome.complete,true);
    assert.equal(outcome.totals["reconciled"],1);
  } finally {await ctx.close();}
});

test("known source gaps never block unrelated imports; citing documents keep explicit dependencies",async()=>{
  const ctx=await withLocalMedia();
  try {
    const citing={...post,id:13090,slug:"cita-anexo-ausente",link:"https://mmeditorial.com.br/cita-anexo-ausente/",
      categories:[],tags:[],featured_media:12722};
    const missing=op("wordpress:media:13091","SOURCE_MISSING",{id:13091},{phase:"MEDIA"});
    const pending=op("wordpress:media:nonpublic-declared-gap","SOURCE_ACCESS_PENDING",{count:153},{phase:"ACCESS"});
    const likely=op("wordpress:post:16886","REVIEW_LIKELY",{id:16886},{phase:"DOCUMENT",
      review_recommendation:"SAME_CONTENT",review_status:"RECOMMENDED_PENDING_OPERATOR_APPROVAL"});
    const doc=op("wordpress:post:13090","CREATE",citing,{phase:"DOCUMENT",entity:"release",
      target_id:"wp-post:13090",revision_id:"wp-revision:13090:abc",target_path:"/releases/cita-anexo-ausente",
      plain_title:"Cita anexo ausente",extracted_at:NOW,referenced_media_urls:[],
      referenced_asset_source_keys:["wordpress:media:13091"],failed_asset_source_keys:["wordpress:media:13091"],
      unresolved_media_urls:[],source_access_pending_featured_media_id:12722});
    const {plan,raw,approved}=testPlan([missing,doc,likely,pending]);
    await installGate(ctx.db,approved,["DOCUMENT"]);
    const input=(operation:ArchiveOperation)=>({db:ctx.db,r2:ctx.bucket,plan,rawPlan:raw,approvedPlanSha256:approved,
      sourceSnapshotSha256:S,currentDestinationSnapshotSha256:D,targetIdentity:TARGET,
      operation,expectedCheckpointIndex:0,expectedCheckpointVersion:1,now:NOW,sourcePayload:citing});
    await assert.rejects(()=>applyOne(input(missing)),/human review or separate phase/);
    await assert.rejects(()=>applyOne(input(likely)),/Preflight failed|human review/);
    assert.equal((await applyOne(input(doc))).status,"applied");
    const saved=await ctx.db.prepare(`SELECT media_relationships_json FROM wordpress_archive_documents`)
      .first<{media_relationships_json:string}>();
    const rel=JSON.parse(saved!.media_relationships_json);
    assert.deepEqual(rel.failedAssetKeys,["wordpress:media:13091"]);
    assert.equal(rel.pendingFeaturedMediaId,12722);
    assert.equal((await ctx.db.prepare("SELECT COUNT(*) AS n FROM wordpress_archive_assets").first<{n:number}>())?.n,0);
    const outcome=await readOnlyPostflight(ctx.db,plan,approved);
    assert.equal(outcome.complete,true);
    assert.equal(outcome.heldForReview,1);
    assert.equal(outcome.preservedSourceGaps,2);
    assert.equal(outcome.accountedFor,4);
  } finally {await ctx.close();}
});

test("derived v2 plan freezes current D1 state, encodes reviews, and is deterministic",async()=>{
  const ctx=await withLocalMedia({migrationFilter:PRE_0012});
  try {
    await seedPublishedRelease(ctx.db,"release-import:exact","/releases/exact","rev-exact",3);
    await seedPublishedRelease(ctx.db,"release-import:likely","/releases/likely-cms","rev-likely",5);
    await ctx.db.prepare("INSERT INTO cases (content_id,created_at) VALUES ('case-1',?)").bind(NOW).run();
    await ctx.db.prepare(`INSERT INTO case_drafts (content_id,version,metadata_json,document_json,created_at,updated_at)
      VALUES ('case-1',1,'{}','{}',?,?)`).bind(NOW,NOW).run();
    const destination=await readDestinationSnapshot(ctx.db);
    const exact=op("wordpress:post:1","RECONCILE_EXACT",{id:1},{phase:"DOCUMENT",target_path:"/releases/exact",
      target_id:null,original_published_date:"2015-05-13",extracted_at:NOW});
    const likely=op("wordpress:post:2","REVIEW_LIKELY",{id:2},{phase:"DOCUMENT",target_path:"/releases/likely-wp",
      extracted_at:NOW});
    const folio=op("wordpress:portfolio:https://mmeditorial.com.br/portfolio_page/kart/","REVIEW_AMBIGUOUS",
      {u:1},{phase:"PORTFOLIO",source_url:"https://mmeditorial.com.br/portfolio_page/kart/"});
    const v1=testPlan([exact,likely,folio],D,"mm-editorial.wordpress-applicable-plan.v1");
    const decisions=(approved:boolean,target="case-1")=>Buffer.from(JSON.stringify({
      schema:"mm-editorial.wordpress-review-decisions.v1",
      likely_release:{source_key:"wordpress:post:2",candidate_content_id:"release-import:likely",
        candidate_path:"/releases/likely-cms",recommendation:"SAME_CONTENT",evidence:["body 0.999"],approved},
      portfolio:[{source_url:"https://mmeditorial.com.br/portfolio_page/kart/",proposed_disposition:"RECONCILE_EXISTING_CASE",
        proposed_target_id:target,confidence:"HIGH",evidence:"media",approved:false}]}));
    const derive=(bytes:Buffer,sha=v1.approved)=>derivePlan({recoveredPlanBytes:v1.raw,recoveredPlanSha256:sha,
      destination,decisionsBytes:bytes,targetIdentity:TARGET,repositoryHead:"head"});
    const first=derive(decisions(false)), second=derive(decisions(false));
    assert.equal(first.sha256,second.sha256);
    assert.notEqual(first.sha256,v1.approved);
    const plan=readApprovedPlan(first.bytes,first.sha256);
    assert.equal(plan.destination_snapshot_sha256,destination.sha256);
    const [e,l,f]=plan.operations;
    assert.equal(e!.target_id,"release-import:exact");
    assert.equal(e!.expected_head_revision_id,"rev-exact");
    assert.equal(e!.expected_draft_version,3);
    assert.equal(e!.operation_id,exact.operation_id);
    assert.equal(l!.operation,"REVIEW_LIKELY");
    assert.equal(l!["review_recommendation"],"SAME_CONTENT");
    assert.equal(l!["review_candidate_target_id"],"release-import:likely");
    assert.equal(f!["proposed_target_id"],"case-1");
    assert.equal(f!["review_status"],"PROPOSED_PENDING_OPERATOR_APPROVAL");
    // Operator approval turns the likely match into a provenance-only reconcile with a new identity.
    const approvedPlan=readApprovedPlan(derive(decisions(true)).bytes,derive(decisions(true)).sha256);
    const reconciled=approvedPlan.operations.find(o=>o.source_key==="wordpress:post:2")!;
    assert.equal(reconciled.operation,"RECONCILE_EXACT");
    assert.equal(reconciled.target_id,"release-import:likely");
    assert.equal(reconciled.expected_draft_version,5);
    assert.notEqual(reconciled.operation_id,likely.operation_id);
    assert.throws(()=>derive(decisions(false),"0".repeat(64)),/pinned input SHA-256/);
    const heldMissing=derive(decisions(false,"case-missing"));
    const heldMissingPlan=readApprovedPlan(heldMissing.bytes,heldMissing.sha256);
    const heldPortfolio=heldMissingPlan.operations.find(o=>o.phase==="PORTFOLIO")!;
    assert.equal(heldPortfolio["proposed_target_id"],"case-missing");
    assert.equal(heldPortfolio["review_status"],"PROPOSED_PENDING_OPERATOR_APPROVAL");
  } finally {await ctx.close();}
});

test("media archive verifier hashes members in place and reports truncation",()=>{
  const dir=mkdtempSync(path.join(tmpdir(),"mm-tar-"));
  try {
    const header=(name:string,size:number)=>{
      const h=Buffer.alloc(512);h.write(name,0);h.write("0000644\0",100);h.write("0000000\0",108);h.write("0000000\0",116);
      h.write(size.toString(8).padStart(11,"0")+"\0",124);h.write("00000000000\0",136);h.write("0",156);
      h.write("ustar\0",257);h.write("00",263);h.fill(" ",148,156);
      let sum=0;for(const b of h) sum+=b;h.write(sum.toString(8).padStart(6,"0")+"\0 ",148);return h;};
    const body=(b:Buffer)=>Buffer.concat([b,Buffer.alloc((512-b.length%512)%512)]);
    const a=Buffer.from("first-binary"),b=Buffer.alloc(2000,7);
    const tar=Buffer.concat([header("migration/a.bin",a.length),body(a),header("migration/b.bin",b.length),body(b),Buffer.alloc(1024)]);
    writeFileSync(path.join(dir,"ok.tar"),tar);
    writeFileSync(path.join(dir,"cut.tar"),tar.subarray(0,1024+600));
    const ok=hashTarMembers(path.join(dir,"ok.tar"));
    assert.equal(ok.complete,true);
    assert.deepEqual(Object.keys(ok.members),["migration/a.bin","migration/b.bin"]);
    assert.equal(ok.members["migration/b.bin"]!.sha256,sha256(b));
    const cut=hashTarMembers(path.join(dir,"cut.tar"));
    assert.equal(cut.complete,false);
    assert.deepEqual(Object.keys(cut.members),["migration/a.bin"]);
  } finally {rmSync(dir,{recursive:true,force:true});}
});

test("source checkpoint verification: manifest file hashes and per-operation payload fingerprints",()=>{
  const root=mkdtempSync(path.join(tmpdir(),"mm-checkpoint-"));
  try {
    const src=path.join(root,"migration","source");

    mkdirSync(src,{recursive:true});
    const posts=[post,{...post,id:32,slug:"outra"}];
    const write=(rel:string,value:unknown)=>{const bytes=Buffer.from(JSON.stringify(value));
      writeFileSync(path.join(root,rel),bytes);return {path:rel,sha256:sha256(bytes)};};
    const files=[write("migration/source/wordpress-posts.json",posts),
      write("migration/source/wordpress-categories.json",[category]),
      write("migration/source/wordpress-tags.json",[tag]),
      write("migration/source/wordpress-pages.json",[page])];
    writeFileSync(path.join(root,"migration","SOURCE_SNAPSHOT_MANIFEST.json"),JSON.stringify({source_files:files}));
    const ops=sampleOperations();
    const absent=op("wordpress:post:99","CREATE",{id:99},{phase:"DOCUMENT",entity:"release"});
    const {plan}=testPlan([ops.cat,ops.term,ops.doc,ops.p,absent,ops.media1]);
    const good=verifySourcePayloads(root,plan);
    assert.deepEqual(good.fileErrors,[]);
    assert.deepEqual(good.verifiedSourceKeys.sort(),["wordpress:category:76","wordpress:page:41","wordpress:post:31","wordpress:tag:5"]);
    assert.deepEqual(good.unverified,["wordpress:post:99"]);
    writeFileSync(path.join(src,"wordpress-tags.json"),JSON.stringify([{...tag,name:"Adulterada"}]));
    const tampered=verifySourcePayloads(root,plan);
    assert.deepEqual(tampered.fileErrors,["SHA_MISMATCH:migration/source/wordpress-tags.json"]);
    assert.equal(tampered.verifiedSourceKeys.length,0);
  } finally {rmSync(root,{recursive:true,force:true});}
});
