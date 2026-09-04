import { createElement as h } from "react";
import type { ReleaseIndexItem, ReleasesReviewViewModel } from "./registry.ts";

function cover(item: ReleaseIndexItem) {
  return h("img", {
    src: item.cover.src,
    alt: item.cover.alt,
    width: item.cover.width,
    height: item.cover.height,
    decoding: "async",
  });
}
function metadata(item: ReleaseIndexItem) {
  return h(
    "p",
    { className: "mm-releases-review-meta" },
    h("span", null, item.organizationLabel),
    h("time", { dateTime: item.date.iso }, item.date.label),
  );
}

/** Publication-front composition, independent from the frozen Home stream. */
export function ReleasesReviewPage({ releases }: { releases: ReleasesReviewViewModel }) {
  const { lead, secondary } = releases;
  return h(
    "main",
    { className: "mm-releases-review" },
    h(
      "header",
      { className: "mm-releases-review-opening" },
      h(
        "div",
        { className: "mm-releases-review-context" },
        h("span", null, "Newsroom"),
        h("span", null, "Prévia de revisão"),
      ),
      h("h1", null, "Releases"),
    ),
    h(
      "article",
      { className: "mm-releases-review-lead" },
      h(
        "div",
        { className: "mm-releases-review-lead-copy" },
        metadata(lead),
        h("h2", null, h("a", { href: lead.href }, lead.title)),
        h("p", { className: "mm-releases-review-excerpt" }, lead.excerpt),
      ),
      h("figure", null, cover(lead)),
    ),
    h(
      "div",
      { className: "mm-releases-review-secondary" },
      ...secondary.map((item) =>
        h(
          "article",
          { key: item.contentId },
          h("figure", null, cover(item)),
          h(
            "div",
            null,
            metadata(item),
            h("h2", null, h("a", { href: item.href }, item.title)),
            h("p", { className: "mm-releases-review-excerpt" }, item.excerpt),
          ),
        ),
      ),
    ),
  );
}
