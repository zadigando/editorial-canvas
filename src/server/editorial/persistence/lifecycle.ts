import type { D1Database } from "../db/d1-types.ts";
import { getArticleDraft } from "./article-drafts.ts";
import { buildRevisionContent, getArticleRevision } from "./article-revisions.ts";
import { getCanonicalPath, reserveDraftCanonicalPath } from "./canonical-urls.ts";
import { getPublishedArticle } from "./publication.ts";
import { assessArticleProduction } from "../../../application/article-production.ts";
import { canonicalContentJson, contentFingerprint } from "../../../content/fingerprint.ts";
import { articleDraftMetadataSchema, type ArticleDraftRow } from "../validation/draft.ts";
import type { ArticleRevisionContent } from "../../../content/domain/article-revision.ts";
import { assembleNativeMediaReviewEvidence } from "../media-review.ts";
import { nativeUsagesForRevision } from "../../../content/article-media.ts";
import { getMediaAssets } from "./media-assets.ts";
import { listMediaReviewConfirmations } from "./media-review-confirmations.ts";
import { resolveArticleCaseSnapshot } from "./cases.ts";
import {
  articleSearchIndexDeleteStatements,
  articleSearchIndexUpsertStatements,
} from "./search-index.ts";

export type LifecycleOutcome =
  | { ok: true; changed: boolean }
  | { ok: false; reason: "conflict" | "not-found" | "url-conflict" | "blocked"; message: string };

export async function matchesDraft(draft: ArticleDraftRow, revision: ArticleRevisionContent) {
  return (
    matchesDraftMetadata(draft.kind, draft.metadata, revision.article) &&
    (await contentFingerprint(draft.document)) === revision.binding.bodyFingerprint
  );
}

/** Shared canonical metadata equality for detail and compact list projections. */
export function matchesDraftMetadata(
  kind: ArticleDraftRow["kind"],
  metadata: ArticleDraftRow["metadata"],
  published: ArticleRevisionContent["article"],
) {
  const article = published as unknown as Record<string, unknown>;
  const savedMetadata = articleDraftMetadataSchema.parse(
    Object.fromEntries(
      Object.keys(articleDraftMetadataSchema.shape).map((key) => [key, article[key]]),
    ),
  );
  return (
    kind === published.kind &&
    canonicalContentJson(metadata) === canonicalContentJson(savedMetadata)
  );
}

const conflict = (): LifecycleOutcome => ({
  ok: false,
  reason: "conflict",
  message:
    "Este conteúdo foi alterado em outro lugar. Recarregue a versão mais recente antes de continuar. Suas alterações continuam nesta tela.",
});

/** Server-selected path. Once reserved it never follows later title edits. */
export function proposedArticlePath(kind: "release" | "editorial", title: string) {
  const slug = title
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 120)
    .replace(/-$/, "");
  return slug ? `/${kind === "release" ? "releases" : "blog"}/${slug}` : null;
}

/** Admission reuses the canonical assembly/production boundary. The final D1
 * batch checks BOTH draft version and the observed publication head. Conditional
 * revision insertion gates the head and event writes, so a concurrent save or
 * lifecycle operation cannot leave a stale revision/event/publication behind.
 * URL reservation remains its existing independent, durable phase by design.
 */
export async function publishSavedDraft(
  db: D1Database,
  id: string,
  version: number,
  actor: string,
  now: string,
): Promise<LifecycleOutcome> {
  const draft = await getArticleDraft(db, id);
  if (!draft) return { ok: false, reason: "not-found", message: "Conteúdo não encontrado." };
  if (draft.trashedAt !== null)
    return { ok: false, reason: "not-found", message: "Conteúdo não encontrado." };
  if (draft.version !== version) return conflict();
  const head = await getPublishedArticle(db, id);
  if (head) {
    const current = await getArticleRevision(db, head.revisionId);
    if (!current) throw new Error("Published revision missing");
    if (await matchesDraft(draft, current)) return { ok: true, changed: false };
  }
  if (!draft.document.blocks.length)
    return {
      ok: false,
      reason: "blocked",
      message: "Preencha o corpo, salve e tente publicar novamente.",
    };
  const reserved = await getCanonicalPath(db, id);
  const path = reserved ?? proposedArticlePath(draft.kind, draft.metadata.title);
  if (
    !path ||
    !new RegExp(`^/${draft.kind === "release" ? "releases" : "blog"}/[a-z0-9-]+/?$`).test(path)
  )
    return {
      ok: false,
      reason: "blocked",
      message:
        "O endereço deste conteúdo precisa ser revisado pelo responsável pelo site antes da publicação.",
    };
  const revisionId = crypto.randomUUID();
  const caseSnapshot = await resolveArticleCaseSnapshot(db, draft.metadata.caseIds);
  if (!caseSnapshot)
    return {
      ok: false,
      reason: "blocked",
      message:
        "Um case relacionado não está publicado ou não possui todas as referências necessárias. Revise os cases relacionados antes de publicar.",
    };
  const snapshot = { ...caseSnapshot, events: [], terms: [] };
  const content = await buildRevisionContent({ ...draft, revisionId, now }, snapshot);
  const usages = nativeUsagesForRevision(content);
  const review = await assembleNativeMediaReviewEvidence(
    content,
    await getMediaAssets(
      db,
      usages.map((usage) => usage.mediaId),
    ),
    await listMediaReviewConfirmations(db, id),
  );
  const article = {
    ...content.article,
    revision: {
      ...content.article.revision,
      authorization: { ...content.article.revision.identity, approvedAt: now, publishAt: now },
    },
  };
  const result = await assessArticleProduction(
    {
      article,
      body: content.body,
      binding: content.binding,
      snapshot: { articles: [article], ...snapshot },
    },
    {
      now,
      review,
      publicUrl: {
        state: "resolved",
        assemblyId: content.assemblyId,
        canonicalPath: path,
        disposition: reserved ? "preserve-existing" : "new-path",
      },
      seoEvidence: { assemblyId: content.assemblyId, datePublished: now },
    },
  );
  if (result.state !== "READY")
    return {
      ok: false,
      reason: "blocked",
      message:
        "Este conteúdo ainda precisa de revisão para publicação. Imagens exigem verificação de origem, direitos, descrição e disponibilidade; preserve-as e solicite essa revisão ao responsável pelo site.",
    };
  const reservation = await reserveDraftCanonicalPath(db, id, path, version, now);
  if (
    (!reservation.ok && reservation.reason === "stale") ||
    (reservation.ok && reservation.canonicalPath !== path)
  )
    return conflict();
  if (!reservation.ok)
    return {
      ok: false,
      reason: "url-conflict",
      message:
        "Este endereço já pertence a outro conteúdo. Ajuste o título antes da primeira publicação e tente novamente.",
    };
  const relatedCaseGuard = caseSnapshot.cases.length
    ? caseSnapshot.cases
        .map(
          () => `EXISTS (
        SELECT 1 FROM case_publication_head case_head
        WHERE case_head.content_id = ? AND case_head.revision_id = ?
        AND EXISTS (
          SELECT 1 FROM case_publication_events case_event
          WHERE case_event.content_id = case_head.content_id
          AND case_event.revision_id = case_head.revision_id
          AND case_event.operation = 'publish'
          AND case_event.occurred_at = case_head.published_at
        )
      )`,
        )
        .join(" AND ")
    : "1 = 1";
  const relatedCaseBindings = caseSnapshot.cases.flatMap((item) => [
    item.revision.identity.contentId,
    item.revision.identity.revisionId,
  ]);
  const batch = await db.batch([
    db
      .prepare(
        `INSERT INTO article_revisions
      (revision_id, content_id, article_json, document_json, trace_json, binding_json,
       normalization_status, metadata_fingerprint, body_fingerprint, created_at)
      SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
      WHERE EXISTS (
        SELECT 1 FROM article_drafts
        WHERE content_id = ? AND version = ? AND trashed_at IS NULL
      )
      AND COALESCE((SELECT revision_id FROM article_publication_head WHERE content_id = ?), '') = ?
      AND ${relatedCaseGuard}`,
      )
      .bind(
        revisionId,
        id,
        JSON.stringify(content.article),
        JSON.stringify(content.body.document),
        JSON.stringify(content.body.trace),
        JSON.stringify(content.binding),
        content.body.normalizationStatus,
        content.binding.metadataFingerprint,
        content.binding.bodyFingerprint,
        now,
        id,
        version,
        id,
        head?.revisionId ?? "",
        ...relatedCaseBindings,
      ),
    db
      .prepare(
        `INSERT INTO article_publication_head
        (content_id, revision_id, assembly_id, published_at, editorial_date)
      SELECT ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM article_revisions WHERE revision_id = ?)
      ON CONFLICT(content_id) DO UPDATE SET revision_id = excluded.revision_id,
      assembly_id = excluded.assembly_id, published_at = excluded.published_at,
      editorial_date = excluded.editorial_date`,
      )
      .bind(
        id,
        revisionId,
        content.assemblyId,
        now,
        content.article.editorialDate ?? null,
        revisionId,
      ),
    db
      .prepare(
        `INSERT INTO publication_events (content_id, revision_id, operation, actor, occurred_at)
      SELECT ?, ?, 'publish', ?, ? WHERE EXISTS (SELECT 1 FROM article_revisions WHERE revision_id = ?)`,
      )
      .bind(id, revisionId, actor, now, revisionId),
    ...articleSearchIndexUpsertStatements(
      db,
      {
        contentId: id,
        kind: draft.kind,
        title: content.article.title,
        summary: content.article.summary,
        document: content.body.document,
        updatedAt: now,
      },
      revisionId,
    ),
  ]);
  return Number(batch[0]?.meta["changes"]) === 1 ? { ok: true, changed: true } : conflict();
}

export async function withdrawSavedDraft(
  db: D1Database,
  id: string,
  version: number,
  actor: string,
  now: string,
): Promise<LifecycleOutcome> {
  const draft = await getArticleDraft(db, id);
  if (!draft) return { ok: false, reason: "not-found", message: "Conteúdo não encontrado." };
  if (draft.trashedAt !== null)
    return { ok: false, reason: "not-found", message: "Conteúdo não encontrado." };
  if (draft.version !== version) return conflict();
  const head = await getPublishedArticle(db, id);
  if (!head) return { ok: true, changed: false };
  const guard = `content_id = ? AND revision_id = ? AND EXISTS
    (SELECT 1 FROM article_drafts
     WHERE content_id = ? AND version = ? AND trashed_at IS NULL)`;
  const result = await db.batch([
    db
      .prepare(
        `INSERT INTO publication_events (content_id, revision_id, operation, actor, occurred_at)
      SELECT content_id, revision_id, 'withdraw', ?, ? FROM article_publication_head WHERE ${guard}`,
      )
      .bind(actor, now, id, head.revisionId, id, version),
    ...articleSearchIndexDeleteStatements(db, id, guard, [id, head.revisionId, id, version]),
    db
      .prepare(`DELETE FROM article_publication_head WHERE ${guard}`)
      .bind(id, head.revisionId, id, version),
  ]);
  return Number(result[0]?.meta["changes"]) === 1 ? { ok: true, changed: true } : conflict();
}
