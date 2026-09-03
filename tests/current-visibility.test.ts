import assert from "node:assert/strict";
import { test } from "node:test";
import type { BaseEntry, Client, HomeProofModule } from "../src/cms/types.ts";
import { loadCurrentCms, type CurrentChannel } from "./helpers/current-cms.ts";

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
      const item = { ...base, ...scenario.patch, body: [] };
      mocks.mockCases.splice(0, Infinity, item);
      mocks.mockReleases.splice(0, Infinity, item);
      mocks.mockEvents.splice(0, Infinity, item);
      mocks.mockPosts.splice(0, Infinity, item);
      mocks.presentationPosts.splice(0);
      for (const [list, detail] of [
        [provider.getCases, provider.getCaseBySlug],
        [provider.getReleases, provider.getReleaseBySlug],
        [provider.getEvents, provider.getEventBySlug],
        [provider.getPosts, provider.getPostBySlug],
      ] as const) {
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
    assert.equal((await provider.getHomeProofModules()).length, channel === "development" ? 1 : 0);
    assert.equal((await provider.getPeople()).length, 0);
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
  test(`CURRENT ${channel}: proof dependencies require ALL clients to be allowed`, async () => {
    const { mocks, provider } = loadCurrentCms(channel);
    mocks.mockClients.splice(0, Infinity, client);
    mocks.mockHomeProofModules.splice(0, Infinity, { ...proof });
    assert.equal((await provider.getHomeProofModules()).length, 1);
    mocks.mockHomeProofModules[0]!.relationshipClientIds = [client.id, "missing-client"];
    assert.equal((await provider.getHomeProofModules()).length, 0);
    mocks.mockHomeProofModules[0]!.relationshipClientIds = [];
    assert.equal((await provider.getHomeProofModules()).length, 1);
    mocks.mockHomeProofModules[0]!.relationshipClientIds = [client.id];
    mocks.mockClients[0] = { ...client, publicationApproved: false };
    assert.equal((await provider.getHomeProofModules()).length, 0);
  });
}

test("UNDESIRABLE: presentation HomeProof is blocked by sample-only Clients; presentation never globally exposes them", async () => {
  const { mocks, provider } = loadCurrentCms("presentation");
  assert.equal(mocks.mockHomeProofModules[0]!.isPresentationContent, true);
  assert.ok(mocks.mockClients.every((item) => item.isSampleContent));
  assert.equal((await provider.getHomeProofModules()).length, 0);
  assert.equal((await provider.getClients()).length, 0);
  // Counterfactual in isolated fixtures: prove dependency filtering, not the module gate, causes exclusion.
  mocks.mockHomeProofModules[0]!.relationshipClientIds = [];
  assert.equal((await provider.getHomeProofModules()).length, 1);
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
