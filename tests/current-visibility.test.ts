import assert from "node:assert/strict";
import { test } from "node:test";
import type { BaseEntry, Client, HomeProofModule } from "../src/cms/types.ts";
import type { CmsProvider } from "../src/cms/providers/types.ts";
import { loadCurrentCms, type CurrentChannel } from "./helpers/current-cms.ts";

// Case still has RichContent body while Release/Event/Post already migrated
// to EditorialDocument, so the four entity types are no longer structurally
// homogeneous enough for TS to infer one precise union across this list/detail
// pair array — erase to the common shape this test actually needs (a slug).
type ListFn = (this: CmsProvider) => Promise<{ slug: string }[]>;
type DetailFn = (this: CmsProvider, slug: string) => Promise<{ slug: string } | null>;

const channels: CurrentChannel[] = ["development", "presentation", "public"];
const base: BaseEntry = {
  id: "test-entry",
  slug: "test-entry",
  title: "Test fixture",
  status: "published",
  publicationApproved: true,
};
const scenarios: { name: string; patch: Partial<BaseEntry>; allowed: boolean[] }[] = [
  { name: "ordinary published + approved", patch: {}, allowed: [true, true, true] },
  {
    name: "ordinary unapproved",
    patch: { publicationApproved: false },
    allowed: [false, false, false],
  },
  {
    name: "ordinary draft stays denied even in development",
    patch: { status: "draft" },
    allowed: [false, false, false],
  },
  {
    name: "ordinary archived stays denied",
    patch: { status: "archived" },
    allowed: [false, false, false],
  },
  {
    name: "sample bypasses draft and approval in development",
    patch: { isSampleContent: true, status: "draft", publicationApproved: false },
    allowed: [true, false, false],
  },
  {
    name: "UNDESIRABLE: sample bypasses archived status in development",
    patch: { isSampleContent: true, status: "archived" },
    allowed: [true, false, false],
  },
  {
    name: "presentation bypasses approval",
    patch: { isPresentationContent: true, publicationApproved: false },
    allowed: [true, true, false],
  },
  {
    name: "UNDESIRABLE: presentation bypasses draft status",
    patch: { isPresentationContent: true, status: "draft", publicationApproved: false },
    allowed: [true, true, false],
  },
  {
    name: "UNDESIRABLE: presentation bypasses archived status",
    patch: { isPresentationContent: true, status: "archived", publicationApproved: false },
    allowed: [true, true, false],
  },
  {
    name: "UNDESIRABLE: future publishedAt does not embargo publication",
    patch: { publishedAt: "2999-01-01T00:00:00Z" },
    allowed: [true, true, true],
  },
  {
    name: "UNDESIRABLE: contradictory sample + presentation exposes sample in presentation",
    patch: { isSampleContent: true, isPresentationContent: true, publicationApproved: false },
    allowed: [true, true, false],
  },
  {
    name: "UNDESIRABLE: approved presentation remains denied in final production",
    patch: { isPresentationContent: true },
    allowed: [true, true, false],
  },
];

for (const [index, channel] of channels.entries()) {
  for (const scenario of scenarios) {
    test(`CURRENT ${channel}: ${scenario.name} across all BaseEntry collections`, async () => {
      const { mocks, provider } = loadCurrentCms(channel);
      const item = { ...base, ...scenario.patch };
      // Case still uses the transitional RichContent body; Release/Event/Post
      // already migrated to EditorialDocument — this test only exercises
      // BaseEntry-level visibility fields, so an empty valid body of each
      // respective shape is sufficient and content-neutral either way.
      const document = { version: 1 as const, blocks: [] };
      mocks.mockCases.splice(0, Infinity, { ...item, body: [] });
      mocks.mockReleases.splice(0, Infinity, { ...item, body: document });
      mocks.mockEvents.splice(0, Infinity, { ...item, body: document });
      mocks.mockPosts.splice(0, Infinity, { ...item, body: document });
      mocks.presentationPosts.splice(0);
      for (const [list, detail] of [
        [provider.getCases, provider.getCaseBySlug],
        [provider.getReleases, provider.getReleaseBySlug],
        [provider.getEvents, provider.getEventBySlug],
        [provider.getPosts, provider.getPostBySlug],
      ] as (readonly [ListFn, DetailFn])[]) {
        assert.equal((await list.call(provider)).length, scenario.allowed[index] ? 1 : 0);
        assert.equal((await detail.call(provider, item.slug)) !== null, scenario.allowed[index]);
      }
    });
  }

  test(`CURRENT ${channel}: real dataset and Home projections remain characterized`, async () => {
    const { provider, cms } = loadCurrentCms(channel);
    assert.equal((await provider.getClients()).length, channel === "development" ? 5 : 0);
    assert.equal(
      (await provider.getPosts()).length,
      channel === "development" ? 4 : channel === "presentation" ? 3 : 0,
    );
    assert.equal((await provider.getHomeProofModules()).length, channel === "public" ? 0 : 1);
    // Marta de Souza, Mauro Cassane, Marcel Vincenti, Gabriela Cassane,
    // Mirela Luiz, Sérgio Dias and Marco Antônio Soares are real, enabled,
    // publication-approved Person records (never isSampleContent/
    // isPresentationContent) — visible across every channel, same as any
    // other approved real content. Marta/Gabriela follow-up: 5 -> 7.
    assert.equal((await provider.getPeople()).length, 7);
    const stream = await cms.buildHomeStream();
    assert.equal(stream.length, channel === "public" ? 0 : 3);
    assert.ok(stream.every((item) => !item.isSampleContent));
    assert.deepEqual(
      Array.from(stream, (item) => item.category),
      channel === "public" ? [] : ["ZF", "ZF", "Foton"],
    );
  });
}

const client: Client = {
  id: "test-client",
  slug: "test-client",
  name: "Test fixture",
  publicationApproved: true,
};
const proof: HomeProofModule = {
  id: "test-proof",
  status: "published",
  publicationApproved: true,
  label: "Test",
  title: "Test",
  introduction: "Test",
  primary: { id: "test-evidence", kind: "operation", label: "Test", title: "Test" },
  fragments: [],
  relationshipClientIds: [client.id],
};

for (const channel of channels) {
  test(`CURRENT ${channel}: proof visibility is independent from optional Client enrichment`, async () => {
    const { mocks, provider } = loadCurrentCms(channel);
    mocks.mockClients.splice(0, Infinity, client);
    mocks.mockHomeProofModules.splice(0, Infinity, { ...proof });
    assert.equal((await provider.getHomeProofModules()).length, 1);
    mocks.mockHomeProofModules[0]!.relationshipClientIds = [client.id, "missing-client"];
    assert.equal((await provider.getHomeProofModules()).length, 1);
    mocks.mockHomeProofModules[0]!.relationshipClientIds = [];
    assert.equal((await provider.getHomeProofModules()).length, 1);
    mocks.mockHomeProofModules[0]!.relationshipClientIds = [client.id];
    mocks.mockClients[0] = { ...client, publicationApproved: false };
    assert.equal((await provider.getHomeProofModules()).length, 1);
    assert.equal((await provider.getClients()).length, 0);
  });
}

test("presentation HomeProof remains visible while sample-only relationship Clients stay hidden", async () => {
  const { mocks, provider } = loadCurrentCms("presentation");
  assert.equal(mocks.mockHomeProofModules[0]!.isPresentationContent, true);
  assert.ok(mocks.mockClients.every((item) => item.isSampleContent));
  assert.equal((await provider.getHomeProofModules()).length, 1);
  assert.equal((await provider.getClients()).length, 0);
});

test("CURRENT: ordinary content references do not receive HomeProof's dependency gate", async () => {
  const { mocks, provider } = loadCurrentCms("public");
  mocks.mockCases.splice(0, Infinity, { ...base, body: [], clientId: "missing-client" });
  assert.equal((await provider.getCases()).length, 1);
});

test("CURRENT: resolveRelated applies provider visibility, ignores clientIds and skips missing refs", async () => {
  const { cms } = loadCurrentCms("presentation");
  assert.equal(
    (
      await cms.resolveRelated({
        clientIds: ["cli-zf"],
        caseIds: ["case-exemplo-1", "missing"],
        releaseIds: ["release-exemplo-1"],
      })
    ).length,
    0,
  );
  const dev = loadCurrentCms("development").cms;
  assert.equal(
    (await dev.resolveRelated({ caseIds: ["case-exemplo-1", "case-exemplo-1"] })).length,
    2,
  );
});

test("CURRENT: fixture mutation is isolated between test module caches", async () => {
  const first = loadCurrentCms("development");
  first.mocks.mockClients.splice(0);
  assert.equal((await first.provider.getClients()).length, 0);
  assert.equal((await loadCurrentCms("development").provider.getClients()).length, 5);
});

// Marcas na trajetória — restaurado como isPresentationContent (ver
// cms/mock/historical-brands.ts), não isSampleContent: deve sobreviver ao
// mesmo critério de SHOW_PRESENTATION_CONTENT que o resto do conteúdo de
// apresentação (development OU presentation), nunca aparecendo por
// padrão em produção final.
for (const channel of channels) {
  test(`CURRENT ${channel}: historical/trajectory brand marquee follows isPresentationContent, not isSampleContent`, async () => {
    const { provider } = loadCurrentCms(channel);
    const brands = await provider.getHistoricalBrands();
    // ABAV Home closure round: Iveco was reintroduced (see
    // historical-brands.ts's own audit-trail comment) — 9 -> 10. Toyota,
    // Grupo Malabar and UOL landed later once their real assets arrived
    // in the repo ("NEW LOGOS" commit) — 9 -> 12 (Iveco + 8 pre-existing
    // + 3 new). Grupo ZF and ACAV landed after that (Marcel-supplied
    // assets) — 12 -> 14. Client decision (Mauro): 25 brands from the
    // "Galeria de clientes atendidos" presentation slide were added to
    // communicate the real volume of companies MM Editorial has worked
    // with — 14 -> 39. Hotel Don Raúl and Horizonte Turismo (real
    // client-provided assets) landed after that — 39 -> 41.
    assert.equal(brands.length, channel === "public" ? 0 : 41);
    assert.ok(brands.every((brand) => brand.isPresentationContent === true));
    assert.ok(brands.every((brand) => !brand.isSampleContent));
  });
}

test("CURRENT: unrelated sample-only content stays development-only even though trajectory brands are now presentation-visible", async () => {
  // Same real dataset the suite above already exercises (mockClients is
  // isSampleContent, never isPresentationContent) — proves this change did
  // not loosen the unrelated isSampleContent gate for anything else in the
  // CMS.
  const presentation = loadCurrentCms("presentation").provider;
  assert.equal((await presentation.getClients()).length, 0);
  const development = loadCurrentCms("development").provider;
  assert.equal((await development.getClients()).length, 5);
});
