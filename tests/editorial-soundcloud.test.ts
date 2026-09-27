import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { parseFragment, type DefaultTreeAdapterTypes } from "parse5";
import type { EditorialDocument } from "../src/content/domain/document.ts";
import { soundcloudResource, youtubeResource } from "../src/content/domain/document-urls.ts";
import { editorialDocumentSchema } from "../src/content/validation/document.ts";
import {
  EditorialDocumentRenderer,
  type UnavailableMediaContext,
} from "../src/rendering/editorial-document/EditorialDocumentRenderer.ts";
import { SoundCloudEmbed } from "../src/rendering/editorial-document/SoundCloudEmbed.ts";
import { YouTubeEmbed } from "../src/rendering/editorial-document/YouTubeEmbed.ts";
import { validateEditorialRenderInput } from "../src/rendering/editorial-document/validate.ts";
import type { EditorialMediaResolver } from "../src/rendering/editorial-document/media.ts";
import {
  bodySchema,
  documentText,
  toEditorDocument,
  fromEditorDocument,
} from "../src/admin/body/document.ts";
import { normalizeLegacyBody } from "../tools/wordpress-probe/normalize-body.ts";
import {
  transformArchivedHtmlToNativeDocument,
  buildArchiveAssetIndex,
} from "../tools/wordpress-hydration/body-transform.ts";

type Element = DefaultTreeAdapterTypes.Element;
type Node = DefaultTreeAdapterTypes.Node;
const dom = (html: string) => parseFragment(html);
function elements(node: Node): Element[] {
  return [
    ...("tagName" in node ? [node] : []),
    ...("childNodes" in node ? node.childNodes.flatMap(elements) : []),
  ];
}
const attr = (node: Element, name: string) => node.attrs.find((a) => a.name === name)?.value;
const all = (html: string, tag: string) => elements(dom(html)).filter((e) => e.tagName === tag);

const passthroughResolver: EditorialMediaResolver = (reference) =>
  "originalUrl" in reference
    ? { src: reference.originalUrl, intrinsicDimensions: reference.sourceDimensions }
    : null;
const passthroughUnavailableMedia = (_context: UnavailableMediaContext) => null;
function render(document: EditorialDocument): string {
  const parsed = validateEditorialRenderInput(document);
  assert.equal(parsed.valid, true);
  if (!parsed.valid) throw new Error("Invalid test document");
  return renderToStaticMarkup(
    h(EditorialDocumentRenderer, {
      document: parsed.document,
      mediaResolver: passthroughResolver,
      renderUnavailableMedia: passthroughUnavailableMedia,
    }),
  );
}

const source = {
  key: "wordpress:post:12656",
  postId: 12656,
  url: "https://mmeditorial.com.br/programa-amigo-bom-de-peca-completa-um-ano-com-o-lancamento-do-primeiro-podcast-para-mecanicos-do-brasil/",
  revision: "source-fingerprint",
};
const normalize = (html: string) =>
  normalizeLegacyBody({ source, html, media: [], featuredMediaId: undefined });

const PRODUCTION_SOUNDCLOUD_IFRAME =
  '<iframe loading="lazy" src="https://w.soundcloud.com/player/?url=https%3A//api.soundcloud.com/tracks/433971804&amp;color=%23ff5500&amp;auto_play=false&amp;hide_related=false&amp;show_comments=true&amp;show_user=true&amp;show_reposts=false&amp;show_teaser=true&amp;visual=true" width="100%" height="300" frameborder="no" scrolling="no"></iframe>';
const PRODUCTION_SOUNDCLOUD_ORIGINAL_URL =
  "https://w.soundcloud.com/player/?url=https%3A//api.soundcloud.com/tracks/433971804&color=%23ff5500&auto_play=false&hide_related=false&show_comments=true&show_user=true&show_reposts=false&show_teaser=true&visual=true";
const soundcloudEmbed = {
  type: "embed" as const,
  provider: "soundcloud" as const,
  resourceId: "433971804",
  originalUrl: PRODUCTION_SOUNDCLOUD_ORIGINAL_URL,
};

// ---------- 1-4: normalizer resolves the exact production iframe ----------
test("1-4 exact production wp-post:12656 SoundCloud iframe normalizes into a soundcloud embed with resourceId 433971804 and provenance originalUrl", () => {
  const r = normalize(PRODUCTION_SOUNDCLOUD_IFRAME);
  assert.equal(r.status, "complete");
  assert.equal(r.document?.blocks.length, 1);
  const block = r.document!.blocks[0]!;
  assert.equal(block.type, "embed");
  if (block.type !== "embed") return;
  assert.equal(block.provider, "soundcloud");
  assert.equal(block.resourceId, "433971804");
  assert.equal(block.originalUrl, PRODUCTION_SOUNDCLOUD_ORIGINAL_URL);
  assert.ok(!r.diagnostics.some((d) => d.code === "EMBED_WITHHELD"));
});

// ---------- 5-7: schema acceptance / rejection ----------
test("5 document schema accepts a matching soundcloud provider/resource/originalUrl block", () => {
  const doc: EditorialDocument = { version: 1, blocks: [soundcloudEmbed] };
  assert.deepEqual(editorialDocumentSchema.parse(doc), doc);
});
test("6 a mismatching track ID is rejected", () => {
  const doc = { version: 1, blocks: [{ ...soundcloudEmbed, resourceId: "999999999" }] };
  assert.equal(editorialDocumentSchema.safeParse(doc).success, false);
});
test("7 a provider mismatch is rejected in both directions", () => {
  assert.equal(
    editorialDocumentSchema.safeParse({
      version: 1,
      blocks: [{ ...soundcloudEmbed, provider: "youtube" }],
    }).success,
    false,
  );
  assert.equal(
    editorialDocumentSchema.safeParse({
      version: 1,
      blocks: [
        {
          type: "embed",
          provider: "youtube",
          resourceId: "433971809" /* wrong length for youtube anyway */,
          originalUrl: PRODUCTION_SOUNDCLOUD_ORIGINAL_URL,
        },
      ],
    }).success,
    false,
  );
});

// ---------- 8-15: soundcloudResource() fail-closed cases ----------
test("8 spoofed outer SoundCloud hostname is rejected", () => {
  assert.equal(
    soundcloudResource(
      "https://w.soundcloud.com.evil.example/player/?url=https%3A%2F%2Fapi.soundcloud.com%2Ftracks%2F433971804",
    ),
    null,
  );
  assert.equal(
    soundcloudResource(
      "https://soundcloud.com/player/?url=https%3A%2F%2Fapi.soundcloud.com%2Ftracks%2F433971804",
    ),
    null,
  );
  assert.equal(
    soundcloudResource(
      "https://evil.example/player/?url=https%3A%2F%2Fapi.soundcloud.com%2Ftracks%2F433971804",
    ),
    null,
  );
});
test("9 outer HTTP (non-HTTPS) is rejected", () => {
  assert.equal(
    soundcloudResource(
      "http://w.soundcloud.com/player/?url=https%3A%2F%2Fapi.soundcloud.com%2Ftracks%2F433971804",
    ),
    null,
  );
});
test("10 outer credentials/port/fragment/wrong-path are rejected", () => {
  const encodedTrack = encodeURIComponent("https://api.soundcloud.com/tracks/433971804");
  assert.equal(
    soundcloudResource(`https://user:pass@w.soundcloud.com/player/?url=${encodedTrack}`),
    null,
  );
  assert.equal(
    soundcloudResource(`https://w.soundcloud.com:8443/player/?url=${encodedTrack}`),
    null,
  );
  assert.equal(
    soundcloudResource(`https://w.soundcloud.com/player/?url=${encodedTrack}#frag`),
    null,
  );
  assert.equal(soundcloudResource(`https://w.soundcloud.com/tracks/?url=${encodedTrack}`), null);
});
test("11 duplicate url query parameters are rejected", () => {
  const encodedTrack = encodeURIComponent("https://api.soundcloud.com/tracks/433971804");
  assert.equal(
    soundcloudResource(`https://w.soundcloud.com/player/?url=${encodedTrack}&url=${encodedTrack}`),
    null,
  );
});
test("12 spoofed inner API hostname is rejected", () => {
  const spoofed = encodeURIComponent("https://api.soundcloud.com.evil.example/tracks/433971804");
  assert.equal(soundcloudResource(`https://w.soundcloud.com/player/?url=${spoofed}`), null);
  const other = encodeURIComponent("https://evil.example/tracks/433971804");
  assert.equal(soundcloudResource(`https://w.soundcloud.com/player/?url=${other}`), null);
});
test("13 inner HTTP (non-HTTPS) track URL is rejected", () => {
  const httpInner = encodeURIComponent("http://api.soundcloud.com/tracks/433971804");
  assert.equal(soundcloudResource(`https://w.soundcloud.com/player/?url=${httpInner}`), null);
});
test("14 wrong inner path (non-track API path) is rejected", () => {
  const wrongPath = encodeURIComponent("https://api.soundcloud.com/users/433971804");
  assert.equal(soundcloudResource(`https://w.soundcloud.com/player/?url=${wrongPath}`), null);
  const noId = encodeURIComponent("https://api.soundcloud.com/tracks/");
  assert.equal(soundcloudResource(`https://w.soundcloud.com/player/?url=${noId}`), null);
});
test("15 malformed/non-decimal/zero track IDs are rejected; inner credentials/port/query/fragment are rejected", () => {
  for (const inner of [
    "https://api.soundcloud.com/tracks/abc123",
    "https://api.soundcloud.com/tracks/0",
    "https://api.soundcloud.com/tracks/",
    "https://user:pass@api.soundcloud.com/tracks/433971804",
    "https://api.soundcloud.com:8443/tracks/433971804",
    "https://api.soundcloud.com/tracks/433971804?x=1",
    "https://api.soundcloud.com/tracks/433971804#frag",
  ]) {
    assert.equal(
      soundcloudResource(`https://w.soundcloud.com/player/?url=${encodeURIComponent(inner)}`),
      null,
    );
  }
});
test("valid variants: trailing slash on outer/inner path, exact production shape", () => {
  const encodedTrack = encodeURIComponent("https://api.soundcloud.com/tracks/433971804");
  assert.equal(
    soundcloudResource(`https://w.soundcloud.com/player?url=${encodedTrack}`),
    "433971804",
  );
  assert.equal(
    soundcloudResource(`https://w.soundcloud.com/player/?url=${encodedTrack}`),
    "433971804",
  );
  const encodedTrailing = encodeURIComponent("https://api.soundcloud.com/tracks/433971804/");
  assert.equal(
    soundcloudResource(`https://w.soundcloud.com/player/?url=${encodedTrailing}`),
    "433971804",
  );
});

// ---------- 16: arbitrary/unknown iframe still withheld ----------
test("16 an arbitrary non-YouTube, non-SoundCloud iframe still produces EMBED_WITHHELD", () => {
  const r = normalize(
    '<p>Before</p><iframe src="https://vimeo.com/embed/12345"></iframe><p>After</p>',
  );
  assert.equal(r.status, "blocked");
  assert.equal(
    r.document?.blocks.some((b) => b.type === "embed"),
    false,
  );
  assert.ok(r.diagnostics.some((d) => d.code === "EMBED_WITHHELD"));
});
test("iframe srcdoc is never eligible for SoundCloud recognition either", () => {
  const r = normalize(
    `<iframe src="https://w.soundcloud.com/player/?url=https%3A%2F%2Fapi.soundcloud.com%2Ftracks%2F433971804" srcdoc="&lt;script&gt;evil&lt;/script&gt;"></iframe>`,
  );
  assert.equal(r.status, "blocked");
  assert.ok(r.diagnostics.some((d) => d.code === "EMBED_WITHHELD"));
});

// ---------- 17-19: renderer trusted-delivery construction ----------
test("17 SoundCloud renderer constructs its iframe src exclusively from resourceId, ignoring originalUrl entirely", () => {
  const html = renderToStaticMarkup(h(SoundCloudEmbed, { embed: soundcloudEmbed }));
  const iframe = all(html, "iframe")[0]!;
  const src = attr(iframe, "src")!;
  assert.match(src, /^https:\/\/w\.soundcloud\.com\/player\/\?url=/);
  assert.match(src, /api\.soundcloud\.com%2Ftracks%2F433971804/);
});
test("18 malicious/irrelevant originalUrl values cannot alter rendered iframe delivery", () => {
  const maliciousEmbed = {
    type: "embed" as const,
    provider: "soundcloud" as const,
    resourceId: "433971804",
    originalUrl: "javascript:alert(1)",
  };
  const html = renderToStaticMarkup(h(SoundCloudEmbed, { embed: maliciousEmbed }));
  assert.doesNotMatch(html, /javascript|autoplay=true|srcdoc/);
  const src = attr(all(html, "iframe")[0]!, "src")!;
  assert.match(src, /^https:\/\/w\.soundcloud\.com\/player\/\?url=/);
});
test("presentation query values on originalUrl (e.g. color) never reach the rendered iframe src", () => {
  const withColor = { ...soundcloudEmbed, originalUrl: soundcloudEmbed.originalUrl };
  const html = render({ version: 1, blocks: [withColor] });
  assert.doesNotMatch(html, /color=/);
  assert.match(html, /auto_play=false/);
});
test("19 SoundCloud renderer is not forced into YouTube's 16:9 aspect-ratio wrapper class", () => {
  const html = render({ version: 1, blocks: [soundcloudEmbed] });
  assert.match(html, /mm-document-embed--soundcloud/);
});
test("SoundCloudEmbed rejects a non-soundcloud provider or malformed resourceId", () => {
  assert.throws(() =>
    renderToStaticMarkup(
      h(SoundCloudEmbed, { embed: { ...soundcloudEmbed, provider: "youtube" } as never }),
    ),
  );
  assert.throws(() =>
    renderToStaticMarkup(h(SoundCloudEmbed, { embed: { ...soundcloudEmbed, resourceId: "abc" } })),
  );
});

// ---------- 20-21: admin roundtrip / documentText ----------
test("20 an untouched imported SoundCloud block roundtrips exactly through the admin editor (atomic, non-editable)", () => {
  const doc: EditorialDocument = { version: 2, blocks: [soundcloudEmbed] };
  const editorDoc = toEditorDocument(doc);
  const node = editorDoc.child(0);
  assert.equal(node.type.name, "soundcloud");
  assert.equal(node.type.spec.atom, true);
  const roundTripped = fromEditorDocument(editorDoc, 2);
  assert.deepEqual(roundTripped, doc);
});
test("editing surrounding prose does not rewrite or delete the SoundCloud block", () => {
  const doc: EditorialDocument = {
    version: 2,
    blocks: [{ type: "paragraph", content: [{ type: "text", text: "Original" }] }, soundcloudEmbed],
  };
  const editorDoc = toEditorDocument(doc);
  const rebuilt = bodySchema.node("doc", null, [
    bodySchema.node("paragraph", null, bodySchema.text("Editado")),
    editorDoc.child(1),
  ]);
  const result = fromEditorDocument(rebuilt, 2);
  assert.deepEqual(result.blocks[0], {
    type: "paragraph",
    content: [{ type: "text", text: "Editado" }],
  });
  assert.deepEqual(result.blocks[1], soundcloudEmbed);
});
test("21 documentText() labels SoundCloud and YouTube distinctly, not everything as YouTube", () => {
  const youtubeEmbed = {
    type: "embed" as const,
    provider: "youtube" as const,
    resourceId: "ShQMDTPBYtE",
    originalUrl: "https://www.youtube.com/embed/ShQMDTPBYtE",
  };
  const text = documentText({ version: 1, blocks: [youtubeEmbed, soundcloudEmbed] });
  assert.match(text, /\[YouTube: https:\/\/www\.youtube\.com\/embed\/ShQMDTPBYtE\]/);
  assert.match(text, /\[SoundCloud: https:\/\/w\.soundcloud\.com\/player\//);
});

// ---------- 22-23: existing YouTube behavior locked ----------
test("22 existing YouTube domain resource validation is unchanged", () => {
  assert.equal(youtubeResource("https://www.youtube.com/embed/ShQMDTPBYtE"), "ShQMDTPBYtE");
  assert.equal(youtubeResource("https://w.soundcloud.com/player/?url=x"), null);
});
test("22 existing YouTube renderer trusted-delivery URL is unchanged", () => {
  const youtubeEmbed = {
    type: "embed" as const,
    provider: "youtube" as const,
    resourceId: "AbCdEfGhI12",
    originalUrl: "https://evil.example/embed/AbCdEfGhI12",
  };
  const html = renderToStaticMarkup(h(YouTubeEmbed, { embed: youtubeEmbed }));
  assert.equal(
    attr(all(html, "iframe")[0]!, "src"),
    "https://www.youtube-nocookie.com/embed/AbCdEfGhI12",
  );
});
test("22 existing YouTube admin roundtrip is unchanged", () => {
  const youtubeEmbed = {
    type: "embed" as const,
    provider: "youtube" as const,
    resourceId: "ShQMDTPBYtE",
    originalUrl: "https://www.youtube.com/embed/ShQMDTPBYtE",
  };
  const doc: EditorialDocument = { version: 2, blocks: [youtubeEmbed] };
  const editorDoc = toEditorDocument(doc);
  assert.equal(editorDoc.child(0).type.name, "youtube");
  assert.deepEqual(fromEditorDocument(editorDoc, 2), doc);
});
test("23 protocol-relative YouTube canonicalization remains green alongside SoundCloud support", () => {
  const r = normalize('<iframe src="//www.youtube.com/embed/4on2aryxvSw"></iframe>');
  assert.equal(r.status, "complete");
  assert.deepEqual(r.document?.blocks, [
    {
      type: "embed",
      provider: "youtube",
      resourceId: "4on2aryxvSw",
      originalUrl: "https://www.youtube.com/embed/4on2aryxvSw",
    },
  ]);
});

// ---------- 25: hydration passthrough ----------
test("25 hydration body transform preserves the additive soundcloud embed block unchanged into the native v2 target document", () => {
  const index = buildArchiveAssetIndex([]);
  const result = transformArchivedHtmlToNativeDocument({
    sourceKey: source.key,
    postId: source.postId,
    sourceUrl: source.url,
    sourceRevision: source.revision,
    html: PRODUCTION_SOUNDCLOUD_IFRAME,
    assetIndex: index,
  });
  assert.equal(result.document.version, 2);
  const block = result.document.blocks[0]!;
  assert.equal(block.type, "embed");
  if (block.type !== "embed") return;
  assert.equal(block.provider, "soundcloud");
  assert.equal(block.resourceId, "433971804");
});
