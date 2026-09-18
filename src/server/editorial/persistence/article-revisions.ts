import type { Article } from "../../../content/domain/archive.ts";
import type { ContentSnapshot } from "../../../content/domain/archive.ts";
import type { EditorialDocument } from "../../../content/domain/document.ts";
import type {
  ArticleRevisionContent,
  DocumentRevisionArtifact,
  DocumentRevisionBinding,
} from "../../../content/domain/article-revision.ts";
import { assembleArticleRevision } from "../../../content/assemble-article-revision.ts";
import { articleMetadataFingerprint, contentFingerprint } from "../../../content/fingerprint.ts";
import type { D1Database } from "../db/d1-types.ts";
import type { ArticleDraftMetadata } from "../validation/draft.ts";
import { CorruptPersistedDataError } from "./errors.ts";
import { resolveArticleCaseSnapshot } from "./cases.ts";

export type ArticleSnapshotDependencies = Pick<
  ContentSnapshot,
  "organizations" | "cases" | "events" | "terms"
>;

const emptyDependencies = (): ArticleSnapshotDependencies => ({
  organizations: [],
  cases: [],
  events: [],
  terms: [],
});

/**
 * Builds and validates a new immutable revision snapshot — reusing the
 * EXISTING revision/fingerprint contracts (assembleArticleRevision,
 * articleMetadataFingerprint, contentFingerprint) rather than a second
 * fingerprint system, exactly as required. `normalizationVersion:
 * "editorial-document-v1"` is not a WordPress-specific tag — it names the
 * BODY FORMAT (an EditorialDocument), which is equally true for
 * natively-authored content; see tests/article-production.test.ts's own
 * "synthetic" fixture, which uses the same tag for non-WordPress content.
 * `provenance: { system: "native" }` — never fabricated WordPress fields.
 */
export async function buildRevisionContent(
  input: {
    contentId: string;
    revisionId: string;
    kind: "release" | "editorial";
    metadata: ArticleDraftMetadata;
    document: EditorialDocument;
    now: string;
  },
  dependencies: ArticleSnapshotDependencies = emptyDependencies(),
): Promise<ArticleRevisionContent> {
  const identity = { contentId: input.contentId, revisionId: input.revisionId };
  const article: Article = {
    type: "article",
    kind: input.kind,
    title: input.metadata.title,
    ...(input.metadata.summary !== undefined ? { summary: input.metadata.summary } : {}),
    organizationRefs: input.metadata.organizationRefs,
    caseIds: input.metadata.caseIds,
    eventIds: input.metadata.eventIds,
    taxonomyRefs: input.metadata.taxonomyRefs,
    ...(input.metadata.byline !== undefined ? { byline: input.metadata.byline } : {}),
    ...(input.metadata.cover !== undefined ? { cover: input.metadata.cover } : {}),
    ...(input.metadata.mediaIds !== undefined ? { mediaIds: input.metadata.mediaIds } : {}),
    ...(input.metadata.editorialDate !== undefined
      ? { editorialDate: input.metadata.editorialDate }
      : {}),
    // No publicUrl here: ownership belongs to the canonical URL registry
    // (canonical-urls.ts), never duplicated onto the Article record itself.
    revision: { identity, provenance: { system: "native" }, availability: "active" },
  };
  const bodyFingerprint = await contentFingerprint(input.document);
  const body: DocumentRevisionArtifact = {
    identity,
    document: input.document,
    trace: {
      sourceKey: input.contentId,
      sourceRevision: input.revisionId,
      normalizationVersion: "editorial-document-v1",
      // No separate raw source to fingerprint for native content — the
      // document IS the input; reusing its own fingerprint says exactly that.
      inputFingerprint: bodyFingerprint,
    },
    normalizationStatus: "complete",
  };
  const binding: DocumentRevisionBinding = {
    version: 1,
    identity,
    metadataFingerprint: await articleMetadataFingerprint(article),
    bodyFingerprint,
    traceFingerprint: await contentFingerprint(body.trace),
    normalizationStatus: "complete",
  };
  const assembly = await assembleArticleRevision({
    article,
    body,
    binding,
    snapshot: { articles: [article], ...dependencies },
  });
  if (!assembly.valid)
    throw new Error(
      `Freshly-built revision failed existing assembly validation: ${JSON.stringify(assembly.diagnostics)}`,
    );
  return assembly.value;
}

export type CreateArticleRevisionInput = {
  contentId: string;
  revisionId: string;
  kind: "release" | "editorial";
  metadata: ArticleDraftMetadata;
  document: EditorialDocument;
  now: string;
};

/**
 * Persists a brand-new immutable revision. Never selects it for public
 * delivery (see publication.ts) and never touches article_drafts — creating
 * a revision is explicitly independent from both, per the required lifecycle.
 * `revisionId` must be globally unique: the PRIMARY KEY on article_revisions
 * makes a duplicate/conflicting insert fail naturally, with no extra check
 * needed here. There is deliberately no update/replace function in this
 * module — the only way to correct a revision is to create a new one.
 */
export async function createArticleRevision(
  db: D1Database,
  input: CreateArticleRevisionInput,
): Promise<ArticleRevisionContent> {
  const content = await buildRevisionContent(input);
  await db
    .prepare(
      `INSERT INTO article_revisions
         (revision_id, content_id, article_json, document_json, trace_json, binding_json,
          normalization_status, metadata_fingerprint, body_fingerprint, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      input.revisionId,
      input.contentId,
      JSON.stringify(content.article),
      JSON.stringify(content.body.document),
      JSON.stringify(content.body.trace),
      JSON.stringify(content.binding),
      content.body.normalizationStatus,
      content.binding.metadataFingerprint,
      content.binding.bodyFingerprint,
      input.now,
    )
    .run();
  return content;
}

type RevisionDbRow = {
  revision_id: string;
  content_id: string;
  article_json: string;
  document_json: string;
  trace_json: string;
  binding_json: string;
  normalization_status: string;
};

/**
 * Reconstructs and re-validates a stored revision through the same
 * assembleArticleRevision boundary used at write time — corrupt or
 * tampered persisted JSON is rejected here, never handed deeper into the
 * application (see CorruptPersistedDataError / README "JSON validation").
 */
export async function getArticleRevision(
  db: D1Database,
  revisionId: string,
): Promise<ArticleRevisionContent | null> {
  const row = await db
    .prepare(
      `SELECT revision_id, content_id, article_json, document_json, trace_json, binding_json,
              normalization_status
       FROM article_revisions WHERE revision_id = ?`,
    )
    .bind(revisionId)
    .first<RevisionDbRow>();
  if (!row) return null;
  let article: unknown, document: unknown, trace: unknown, binding: unknown;
  try {
    article = JSON.parse(row.article_json);
    document = JSON.parse(row.document_json);
    trace = JSON.parse(row.trace_json);
    binding = JSON.parse(row.binding_json);
  } catch (cause) {
    throw new CorruptPersistedDataError(`article_revisions.${revisionId}`, cause);
  }
  const body = {
    identity: { contentId: row.content_id, revisionId: row.revision_id },
    document,
    trace,
    normalizationStatus: row.normalization_status,
  };
  const parsedArticle = article as { caseIds?: unknown };
  const caseIds = Array.isArray(parsedArticle.caseIds)
    ? parsedArticle.caseIds.filter((value): value is string => typeof value === "string")
    : [];
  const dependencies = caseIds.length
    ? await resolveArticleCaseSnapshot(db, caseIds, false)
    : emptyDependencies();
  if (!dependencies)
    throw new CorruptPersistedDataError(
      `article_revisions.${revisionId}`,
      new Error("Related Case snapshot members are unavailable"),
    );
  const assembly = await assembleArticleRevision({
    article,
    body,
    binding,
    snapshot: { articles: [article], ...dependencies, events: [], terms: [] },
  });
  if (!assembly.valid)
    throw new CorruptPersistedDataError(`article_revisions.${revisionId}`, assembly.diagnostics);
  return assembly.value;
}

export type ArticleRevisionSummary = { revisionId: string; createdAt: string };

/** Lightweight listing only — callers use getArticleRevision for full content. */
export async function listArticleRevisions(
  db: D1Database,
  contentId: string,
): Promise<ArticleRevisionSummary[]> {
  const rows = await db
    .prepare(
      `SELECT revision_id, created_at FROM article_revisions
       WHERE content_id = ? ORDER BY created_at ASC, revision_id ASC`,
    )
    .bind(contentId)
    .all<{ revision_id: string; created_at: string }>();
  return rows.results.map((row) => ({ revisionId: row.revision_id, createdAt: row.created_at }));
}
