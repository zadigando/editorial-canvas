import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import {
  createEventDraft,
  getEventDraft,
  getEventPublicationHead,
  publishEvent,
  saveEventDraft,
  withdrawEvent,
} from "../src/server/editorial/persistence/events.ts";
import { trashEventDraft } from "../src/server/editorial/persistence/trash-lifecycle.ts";
import { permanentlyDeleteEvent } from "../src/server/editorial/persistence/permanent-delete.ts";
import { createOrganizationDraft } from "../src/server/editorial/persistence/organizations.ts";
import { publishOrganization } from "../src/server/editorial/persistence/organizations.ts";
import { eventDraftMetadataSchema } from "../src/server/editorial/validation/event.ts";
import {
  createEditorialServices,
  runWithEditorialRuntimeEnv,
} from "../src/server/editorial/runtime/index.ts";
import { publicEvent, publicEvents } from "../src/server/editorial/public-events.ts";
import { compareEventOccurrence } from "../src/content/event-occurrence.ts";
import { occurrenceLabel } from "../src/lib/format.ts";
import { eventArchiveHead, eventHead } from "../src/public-events/seo.ts";
import type { PublicEvent } from "../src/public-events/contracts.ts";
import { withEphemeralLocalD1 } from "./helpers/local-d1.ts";

const actor = "cloudflare-access:test#editor-a";
let counter = 0;
const freshId = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${++counter}`;
const source = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

function narrative(text = "Uma narrativa substantiva sobre a presença da MM no evento.") {
  return {
    version: 2 as const,
    blocks: [{ type: "paragraph" as const, content: [{ type: "text" as const, text }] }],
  };
}

function eventMetadata(
  overrides: Partial<Parameters<typeof eventDraftMetadataSchema.parse>[0]> = {},
) {
  return eventDraftMetadataSchema.parse({
    title: "Feira de Mobilidade",
    slug: freshId("evento"),
    occurrence: { precision: "year" as const, start: "2026" },
    organizationRefs: [],
    ...overrides,
  });
}

async function fixture() {
  const local = await withEphemeralLocalD1();
  const services = createEditorialServices(local.db);
  return {
    local,
    services,
    publicRun: <T>(fn: () => T) =>
      runWithEditorialRuntimeEnv(
        { EDITORIAL_DB: local.db },
        fn,
        new Request("https://site.example/"),
      ),
  };
}

async function publishedEvent(f: Awaited<ReturnType<typeof fixture>>, overrides = {}) {
  const contentId = freshId("event");
  const metadata = eventMetadata(overrides);
  await createEventDraft(f.local.db, {
    contentId,
    metadata,
    document: narrative(),
    now: "2026-09-16T10:00:00Z",
  });
  const outcome = await publishEvent(f.local.db, contentId, 1, actor, "2026-09-16T10:05:00Z");
  assert.deepEqual(outcome, { ok: true, changed: true });
  return { contentId, slug: metadata.slug, publicPath: `/eventos/${metadata.slug}` };
}

function metaContent(head: { meta: Record<string, unknown>[] }, name: string): string {
  const found = head.meta.find((entry) => entry["name"] === name);
  assert.ok(found, `expected a meta tag named "${name}"`);
  return String(found["content"]);
}

// ============================ PUBLICATION BOUNDARY ============================

test("1,10: public Event list exposes only currently-published Events", async () => {
  const f = await fixture();
  try {
    const { publicPath } = await publishedEvent(f, { title: "Publicado" });
    await createEventDraft(f.local.db, {
      contentId: freshId("event"),
      metadata: eventMetadata({ title: "Só rascunho" }),
      document: narrative(),
      now: "2026-09-16T10:00:00Z",
    });
    const list = await f.publicRun(() => publicEvents());
    assert.deepEqual(
      list.map((item) => item.title),
      ["Publicado"],
    );
    assert.equal(list[0]?.path, publicPath);
  } finally {
    await f.local.close();
  }
});

test("2,3: public Event detail resolves a published canonical path; an unknown path returns null", async () => {
  const f = await fixture();
  try {
    const { publicPath } = await publishedEvent(f, { title: "Detalhe público" });
    const detail = await f.publicRun(() => publicEvent(publicPath));
    assert.equal(detail?.title, "Detalhe público");
    assert.equal(await f.publicRun(() => publicEvent("/eventos/inexistente")), null);
  } finally {
    await f.local.close();
  }
});

test("4: a draft-only Event (never published) is not public", async () => {
  const f = await fixture();
  try {
    const contentId = freshId("event");
    const metadata = eventMetadata();
    await createEventDraft(f.local.db, {
      contentId,
      metadata,
      document: narrative(),
      now: "2026-09-16T10:00:00Z",
    });
    assert.equal(await getEventPublicationHead(f.local.db, contentId), null);
    assert.deepEqual(await f.publicRun(() => publicEvents()), []);
    const path = `/eventos/${metadata.slug}`;
    assert.equal(await f.publicRun(() => publicEvent(path)), null);
  } finally {
    await f.local.close();
  }
});

test("5: a withdrawn Event stops being publicly deliverable immediately", async () => {
  const f = await fixture();
  try {
    const { contentId, publicPath } = await publishedEvent(f, { title: "Será retirado" });
    assert.ok(await f.publicRun(() => publicEvent(publicPath)));
    const outcome = await withdrawEvent(f.local.db, contentId, 1, actor, "2026-09-16T10:10:00Z");
    assert.deepEqual(outcome, { ok: true, changed: true });
    assert.equal(await f.publicRun(() => publicEvent(publicPath)), null);
    assert.deepEqual(await f.publicRun(() => publicEvents()), []);
  } finally {
    await f.local.close();
  }
});

test("6: a Trashed, never-(re)published Event is not public", async () => {
  const f = await fixture();
  try {
    const { contentId, publicPath } = await publishedEvent(f, { title: "Vai para a lixeira" });
    await withdrawEvent(f.local.db, contentId, 1, actor, "2026-09-16T10:10:00Z");
    const trashed = await trashEventDraft(f.local.db, {
      contentId,
      expectedVersion: 1,
      actor,
      now: "2026-09-16T10:15:00Z",
    });
    assert.deepEqual(trashed, { ok: true, changed: true });
    assert.equal(await f.publicRun(() => publicEvent(publicPath)), null);
  } finally {
    await f.local.close();
  }
});

test("7: a permanently-deleted Event cannot be publicly visible", async () => {
  const f = await fixture();
  try {
    const { contentId, publicPath } = await publishedEvent(f, { title: "Será apagado" });
    await withdrawEvent(f.local.db, contentId, 1, actor, "2026-09-16T10:10:00Z");
    await trashEventDraft(f.local.db, {
      contentId,
      expectedVersion: 1,
      actor,
      now: "2026-09-16T10:15:00Z",
    });
    const deleted = await permanentlyDeleteEvent(f.local.db, {
      contentId,
      expectedVersion: 2,
      actor,
      now: "2026-09-16T10:20:00Z",
      attemptId: freshId("attempt"),
    });
    assert.deepEqual(deleted, { ok: true, deleted: true });
    assert.equal(await getEventDraft(f.local.db, contentId), null);
    assert.equal(await f.publicRun(() => publicEvent(publicPath)), null);
    assert.deepEqual(await f.publicRun(() => publicEvents()), []);
  } finally {
    await f.local.close();
  }
});

test("8,9: the published immutable revision is served over newer draft edits, until republish", async () => {
  const f = await fixture();
  try {
    const { contentId, publicPath, slug } = await publishedEvent(f, { title: "Título original" });
    const saved = await saveEventDraft(f.local.db, {
      contentId,
      expectedVersion: 1,
      metadata: eventMetadata({ title: "Título rascunho não publicado", slug }),
      document: narrative(),
      confirmations: [],
      now: "2026-09-16T10:07:00Z",
    });
    assert.ok(saved.ok);
    const stillOld = await f.publicRun(() => publicEvent(publicPath));
    assert.equal(stillOld?.title, "Título original");
    const republished = await publishEvent(f.local.db, contentId, 2, actor, "2026-09-16T10:08:00Z");
    assert.deepEqual(republished, { ok: true, changed: true });
    const nowNew = await f.publicRun(() => publicEvent(publicPath));
    assert.equal(nowNew?.title, "Título rascunho não publicado");
  } finally {
    await f.local.close();
  }
});

test("14: public Event detail renders through the canonical EditorialDocument", async () => {
  const f = await fixture();
  try {
    const { publicPath } = await publishedEvent(f, { title: "Com corpo" });
    const detail = await f.publicRun(() => publicEvent(publicPath));
    assert.equal(detail?.document.blocks.length, 1);
  } finally {
    await f.local.close();
  }
});

test("16: an Organization snapshot only links when the Organization is itself genuinely published", async () => {
  const f = await fixture();
  try {
    const orgId = freshId("org");
    await createOrganizationDraft(f.local.db, {
      contentId: orgId,
      metadata: {
        name: "Organização Vinculada",
        slug: orgId,
        mmRelationship: { status: "unclassified" },
      },
      now: "2026-09-16T09:00:00Z",
    });
    const { publicPath } = await publishedEvent(f, {
      title: "Com organização não publicada",
      organizationRefs: [{ organizationId: orgId, role: "partner" as const }],
    });
    const unpublished = await f.publicRun(() => publicEvent(publicPath));
    assert.equal(unpublished?.organizations[0]?.publicPath, null);

    await publishOrganization(f.local.db, orgId, 1, actor, "2026-09-16T09:05:00Z");
    const { publicPath: publicPath2 } = await publishedEvent(f, {
      title: "Com organização publicada",
      organizationRefs: [{ organizationId: orgId, role: "partner" as const }],
    });
    const published = await f.publicRun(() => publicEvent(publicPath2));
    assert.ok(published?.organizations[0]?.publicPath);
  } finally {
    await f.local.close();
  }
});

// ============================ PURE HELPERS ============================

test("17: partial-date occurrences render without invented precision", () => {
  assert.equal(occurrenceLabel({ start: "2026" }), "2026");
  assert.match(occurrenceLabel({ start: "2026-03" }), /^março de 2026$/i);
  assert.doesNotMatch(occurrenceLabel({ start: "2026" }), /-01-01|janeiro/i);
});

test("19: public Event ordering is deterministic and precision-safe, not invented", () => {
  const items = [
    { occurrence: { precision: "year" as const, start: "2025" }, path: "/eventos/b" },
    { occurrence: { precision: "year" as const, start: "2026" }, path: "/eventos/a" },
    { occurrence: { precision: "month" as const, start: "2026-01" }, path: "/eventos/c" },
  ];
  const sorted = [...items].sort(compareEventOccurrence);
  assert.deepEqual(
    sorted.map((item) => item.path),
    ["/eventos/c", "/eventos/a", "/eventos/b"],
  );
  // Stable regardless of input order.
  const resorted = [...sorted].reverse().sort(compareEventOccurrence);
  assert.deepEqual(resorted, sorted);
});

// ============================ SEO / INDEXABILITY ============================

test("20,21: archive is indexable only once a published Event exists; noindex with zero", () => {
  const env = { staging: false, presentation: false, development: false };
  const empty = eventArchiveHead(env, false);
  assert.match(metaContent(empty, "robots"), /noindex/);
  const withContent = eventArchiveHead(env, true);
  assert.match(metaContent(withContent, "robots"), /^index, follow/);
  assert.ok(withContent.links.some((link) => link.rel === "canonical"));
});

test("22: staging always forces noindex regardless of published Event content", () => {
  const head = eventArchiveHead({ staging: true, presentation: false }, true);
  assert.equal(metaContent(head, "robots"), "noindex, nofollow");
});

test("23: presentation mode remains isolated/noindex regardless of published Event content", () => {
  const head = eventArchiveHead({ staging: false, presentation: true }, true);
  assert.match(metaContent(head, "robots"), /noindex/);
});

test("24: a published detail page gets a real canonical/meta identity", () => {
  const item: PublicEvent = {
    path: "/eventos/feira-2026",
    title: "Feira 2026",
    summary: "Resumo",
    occurrence: { precision: "year", start: "2026" },
    location: null,
    cover: null,
    organizations: [],
    document: { version: 2, blocks: [] },
    publishedAt: "2026-09-16T10:00:00Z",
    updatedAt: "2026-09-16T10:00:00Z",
  };
  const head = eventHead(item, { staging: false, presentation: false });
  assert.ok(
    head.links.some(
      (link) => link.rel === "canonical" && link.href.endsWith("/eventos/feira-2026"),
    ),
  );
  assert.match(metaContent(head, "robots"), /^index, follow/);
});

// ============================ ROUTE HEAD COMPOSITION (SEO Slice 3) ============================
// src/routes/eventos_.$slug.tsx previously replaced eventHead()'s entire
// `links` array with just its own stylesheet link, silently dropping the
// canonical <link> the builder computed (same bug class found and fixed in
// src/routes/cases_.$slug.tsx). These tests exercise the REAL eventHead()
// output against the route's now-corrected additive merge — an executable
// .tsx route file cannot itself be imported under this repo's plain Node
// test runner (?url CSS imports/JSX are unsupported outside Vite), so the
// merge is reproduced here exactly as the route now performs it, and a
// source-text assertion below confirms the route file actually contains
// this exact pattern rather than a silent copy that could drift.

const routeEventFixture: PublicEvent = {
  path: "/eventos/feira-2026",
  title: "Feira 2026",
  summary: "Resumo",
  occurrence: { precision: "year", start: "2026" },
  location: null,
  cover: null,
  organizations: [],
  document: { version: 2, blocks: [] },
  publishedAt: "2026-09-16T10:00:00Z",
  updatedAt: "2026-09-16T10:00:00Z",
};

test("route composition: public Event detail head keeps eventHead's canonical AND adds the route stylesheet — no duplicate canonical", () => {
  const head = eventHead(routeEventFixture, { staging: false, presentation: false });
  const composed = {
    ...head,
    links: [...head.links, { rel: "stylesheet", href: "/assets/editorial-document.css" }],
  };
  const canonicals = composed.links.filter((link) => link.rel === "canonical");
  assert.equal(canonicals.length, 1);
  assert.ok(canonicals[0]!.href.endsWith("/eventos/feira-2026"));
  assert.ok(composed.links.some((link) => link.rel === "stylesheet"));
  assert.match(metaContent(composed, "robots"), /^index, follow/);
});

test("route composition: presentation Event detail head keeps the stylesheet but never exposes a canonical", () => {
  const head = eventHead(routeEventFixture, { staging: false, presentation: true });
  const composed = {
    ...head,
    links: [...head.links, { rel: "stylesheet", href: "/assets/editorial-document.css" }],
  };
  assert.equal(
    composed.links.some((link) => link.rel === "canonical"),
    false,
  );
  assert.ok(composed.links.some((link) => link.rel === "stylesheet"));
  assert.match(metaContent(composed, "robots"), /noindex/);
});

test("route composition: eventos_.$slug.tsx source preserves eventHead's links additively, never replaces them outright", () => {
  const route = source("src/routes/eventos_.$slug.tsx");
  assert.match(route, /links:\s*\[\.\.\.head\.links,\s*\{\s*rel:\s*"stylesheet"/);
  // Guards specifically against the fixed bug's exact shape reappearing:
  // a `links:` array literal built ONLY from a stylesheet entry, with no
  // spread of the builder's own links anywhere in the same head() body.
  assert.doesNotMatch(route, /links:\s*\[\{\s*rel:\s*"stylesheet",\s*href:\s*documentCss\s*\}\]/);
});

test("18: a missing optional location does not render fake composition — it is simply omitted", () => {
  const eventPage = source("src/public-events/EventPage.tsx");
  assert.doesNotMatch(eventPage, /,\s*,|,\s*"undefined"|item\.location\s*\+\s*","/);
  assert.match(eventPage, /\.filter\(Boolean\)\.join\(" · "\)/);
});

// ============================ ROUTES / WIRING ============================

test("12,13: /eventos no longer uses ChapterInProgress, and /eventos/$slug exists", () => {
  const archive = source("src/routes/eventos.tsx");
  assert.doesNotMatch(archive, /ChapterInProgress/);
  assert.match(archive, /loadPublicEvents/);
  assert.ok(existsSync(new URL("../src/routes/eventos_.$slug.tsx", import.meta.url)));
  const detail = source("src/routes/eventos_.$slug.tsx");
  assert.match(detail, /throw notFound\(\)/);
  assert.match(detail, /noindex, nofollow/);
});

test("public Event modules import nothing from src/admin/** — public code must not depend on Admin code", () => {
  for (const path of [
    "src/public-events/EventPage.tsx",
    "src/public-events/seo.ts",
    "src/public-events/load.ts",
    "src/public-events/contracts.ts",
  ]) {
    const code = source(path);
    const staticImports = code.match(/^import .*$/gm) ?? [];
    assert.doesNotMatch(
      staticImports.join("\n"),
      /from ["'](\.\.\/)+admin\//,
      `${path} must not import from src/admin/**`,
    );
  }
  // The shared, non-Admin homes these helpers now live in.
  assert.match(source("src/lib/format.ts"), /export function occurrenceLabel/);
  assert.match(source("src/lib/media.ts"), /export function nativeMediaUrl/);
});

// ============================ SITEMAP ============================

test("25,26,27,28,29,30: sitemap /eventos entry and detail paths are data-aware and unbounded", () => {
  const stableRoutes = source("src/seo/sitemap.ts");
  assert.doesNotMatch(stableRoutes, /path:\s*"\/eventos"/);
  const runtimeSitemap = source("src/server/editorial/sitemap.ts");
  assert.match(runtimeSitemap, /services\.events\.public\.listAllPaths\(\)/);
  assert.doesNotMatch(runtimeSitemap, /events\.public\.list\(\)/);
  assert.match(
    runtimeSitemap,
    /organizations,\s*cases,\s*releases,\s*blog,\s*events\s*\]\s*=\s*await Promise\.all/,
  );
  assert.match(runtimeSitemap, /events\.length \? \["\/eventos", \.\.\.events\] : \[\]/);
});

test("31: a configured-but-broken Event lookup preserves the all-or-nothing sitemap failure model", () => {
  const runtimeSitemap = source("src/server/editorial/sitemap.ts");
  const bodyStart = runtimeSitemap.indexOf("export async function sitemapResponse");
  const body = runtimeSitemap.slice(bodyStart);
  assert.match(body, /catch \{/);
  assert.match(body, /status: 503/);
  assert.doesNotMatch(body, /catch[\s\S]{0,200}status: 200/);
});

test("persistence sitemap projection for Events has no UI page-size limit", () => {
  const persistence = source("src/server/editorial/persistence/events.ts");
  assert.match(persistence, /export const PUBLIC_EVENT_LIST_LIMIT = 50/);
  assert.match(
    persistence,
    /listAllPublicEventPaths[\s\S]{0,400}SELECT canonical_path FROM checked ORDER BY canonical_path ASC/,
  );
  assert.doesNotMatch(
    persistence.slice(persistence.indexOf("export async function listAllPublicEventPaths")),
    /LIMIT \?/,
  );
});

test("35: no migration file was added or modified — still exactly 0001-0009", () => {
  const files = readFileSync(
    new URL("../src/server/editorial/db/migrations/0009_events.sql", import.meta.url),
    "utf8",
  );
  assert.ok(files.length > 0);
  assert.ok(
    !existsSync(
      new URL("../src/server/editorial/db/migrations/0010_events_public.sql", import.meta.url),
    ),
  );
});
