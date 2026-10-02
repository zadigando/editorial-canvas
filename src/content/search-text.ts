import { documentPlainText } from "./article-excerpt.ts";
import type { EditorialDocument } from "./domain/document.ts";

/**
 * Diacritic-stripped, case-folded, whitespace-collapsed form — used both to
 * populate `*_search_index.normalized_title`/`normalized_name` at publish
 * time and to normalize an incoming search query at read time, so an
 * unaccented query matches accented stored titles/names via a plain
 * COLLATE NOCASE index (see migration 0015's own comment on why that index
 * needs values that are already case-folded the same way).
 *
 * Same NFD-strip idiom already used 5x in this codebase for slug generation
 * (e.g. OrganizationPage.tsx's normalizeOrganizationName,
 * persistence/lifecycle.ts's proposedArticlePath) — applied here for search
 * matching instead. Unlike a slug, this keeps internal whitespace
 * (collapsed to single spaces, not stripped) since the result is matched as
 * running text, never turned into a URL segment.
 */
export function normalizeSearchText(input: string): string {
  return input
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .trim()
    .toLocaleLowerCase("pt-BR")
    .replace(/\s+/g, " ");
}

/**
 * Escapes SQLite LIKE metacharacters (`%`, `_`, and the escape character
 * itself) so a raw, untrusted search term used inside a LIKE pattern is
 * matched literally. Always pair with `ESCAPE '\'` on the LIKE clause.
 */
export function escapeLikeWildcards(input: string): string {
  return input.replace(/[\\%_]/g, (char) => `\\${char}`);
}

/**
 * Generous bound for FTS5 body-text indexing — long enough to cover real
 * editorial body content for matching purposes, short enough to keep each
 * row bounded rather than storing an arbitrarily large document verbatim.
 * Deliberately distinct from article-excerpt.ts's MAX_EXCERPT_LENGTH, which
 * is sized for an SEO meta description (160 chars) and would cut body
 * search coverage down to an article's opening sentence.
 */
const MAX_SEARCH_BODY_LENGTH = 4000;

/** Plain body text extracted from an EditorialDocument, bounded for search
 * indexing. Reuses article-excerpt.ts's documentPlainText walker — no
 * second block/inline-tree traversal implementation. */
export function searchBodyText(document: EditorialDocument): string {
  const text = documentPlainText(document);
  return text.length > MAX_SEARCH_BODY_LENGTH ? text.slice(0, MAX_SEARCH_BODY_LENGTH) : text;
}
