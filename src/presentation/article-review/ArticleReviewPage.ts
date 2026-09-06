import { createElement as h } from "react";
import { EditorialDocumentRenderer } from "../../rendering/editorial-document/EditorialDocumentRenderer.ts";
import type { UnavailableMediaContext } from "../../rendering/editorial-document/EditorialDocumentRenderer.ts";
import type { ArticleDetailViewModel } from "./compose.ts";

// Inline media remains unresolved: no alt invention, WordPress passthrough or hotlink fallback.
const unresolvedBodyMedia = () => null;
// Review-specific presentation for an unresolved image — the generic renderer carries
// no built-in copy for this; a public caller would supply an entirely different node.
function renderReviewUnavailableMedia(_context: UnavailableMediaContext) {
  return h(
    "p",
    { className: "mm-document-review-note" },
    "Imagem não exibida: revisão de mídia ou acessibilidade necessária.",
  );
}

/** Header/Footer are supplied by the unchanged root route. */
export function ArticleReviewPage({ article }: { article: ArticleDetailViewModel }) {
  return h(
    "main",
    { className: "mm-article-review", id: "article-content" },
    h(
      "article",
      { "aria-labelledby": "article-title" },
      h(
        "header",
        { className: "mm-article-review-opening" },
        h(
          "div",
          { className: "mm-article-review-context" },
          h("a", { href: "/releases" }, "Releases"),
          h("span", null, article.review.label),
        ),
        h("h1", { id: "article-title" }, article.title),
        h(
          "div",
          { className: "mm-article-review-meta" },
          h("p", null, article.label, " · ", article.organizationLabel),
          h("time", { dateTime: article.date.iso }, article.date.label),
        ),
      ),
      h(
        "figure",
        { className: "mm-article-review-cover" },
        h("img", {
          src: article.cover.src,
          alt: article.cover.alt,
          width: article.cover.width,
          height: article.cover.height,
          decoding: "async",
        }),
      ),
      h(
        "div",
        { className: "mm-article-review-body" },
        h(EditorialDocumentRenderer, {
          document: article.document,
          mediaResolver: unresolvedBodyMedia,
          renderUnavailableMedia: renderReviewUnavailableMedia,
        }),
        h(
          "footer",
          { className: "mm-article-review-return" },
          h(
            "p",
            null,
            "Publicado originalmente em ",
            h("a", { href: article.legacySourceUrl }, "MM Editorial"),
            ".",
          ),
          h("a", { href: "/releases" }, "Voltar aos releases"),
        ),
      ),
    ),
  );
}
