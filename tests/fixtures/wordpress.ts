import type { SampleEntry } from "../../tools/wordpress-probe/contracts.ts";

/** Small synthetic values in the exact public shapes observed on MM posts 16905/11323/12365.
 * Not a copied archive, and never application content. */
export const wpPost = (id = 16905) => ({
  id,
  type: "post",
  status: "publish",
  link: `https://mmeditorial.com.br/story-${id}/`,
  slug: `story-${id}`,
  date: "2026-09-01T16:04:00",
  date_gmt: "2026-09-01T19:04:00",
  modified: "2026-09-01T16:04:02",
  modified_gmt: "2026-09-01T19:04:02",
  title: { rendered: "<strong>Product [pro] &amp; partners</strong> " },
  excerpt: { rendered: "<p>A short &amp; factual excerpt.</p>" },
  content: {
    rendered:
      '<p>Source text.</p><p><img class="wp-image-11326" src="http://mmeditorial.com.br/wp-content/uploads/image.jpg" alt="" width="1" height="1"></p>',
  },
  author: 2,
  categories: [127, 1],
  tags: [7],
  featured_media: 0,
  _embedded: { "wp:term": [[{ id: 127, name: "Foton", slug: "foton", taxonomy: "category" }]] },
});
export const wpMedia = () => ({
  id: 11326,
  source_url: "http://mmeditorial.com.br/wp-content/uploads/image.jpg",
  mime_type: "image/jpeg",
  alt_text: "",
  caption: { rendered: "<p>Source credit</p>" },
  description: { rendered: "" },
  media_details: {
    file: "2016/04/image.jpg",
    width: 1200,
    height: 900,
    sizes: {
      thumbnail: {
        file: "image-150x150.jpg",
        width: 150,
        height: 150,
        mime_type: "image/jpeg",
        source_url: "http://mmeditorial.com.br/wp-content/uploads/image-150x150.jpg",
      },
      medium: {
        file: "image-300x225.jpg",
        width: 300,
        height: 225,
        mime_type: "image/jpeg",
        source_url: "http://mmeditorial.com.br/wp-content/uploads/image-300x225.jpg",
      },
    },
  },
});
export const wpTerms = [
  { id: 127, name: "Foton", slug: "foton", taxonomy: "category" as const },
  { id: 1, name: "Sem categoria", slug: "sem-categoria", taxonomy: "category" as const },
  { id: 7, name: "ZF", slug: "zf", taxonomy: "post_tag" as const },
];
export const sampleEntry = (id = 16905): SampleEntry => ({
  id,
  url: `https://mmeditorial.com.br/story-${id}/`,
  reason: "Deterministic offline test",
  classification: {
    status: "confirmed",
    kind: "release",
    basis: "Explicit synthetic test mapping, not approval",
  },
});
export const extractionTime = "2026-09-03T23:59:59Z";
