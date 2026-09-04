import { resolve } from "node:path";
import { runArchiveInventory } from "./inventory.ts";
import { writeInventoryArtifacts } from "./output.ts";
import { createInventoryClient } from "./read-client.ts";

if (process.argv.length > 2)
  throw new Error(
    "The inventory has no URL/endpoint overrides; its public source and limits are fixed",
  );

const client = createInventoryClient();
const snapshot = await runArchiveInventory(client);
const output = await writeInventoryArtifacts(
  snapshot,
  resolve(import.meta.dirname, "../../.content-inventory"),
);
console.log(
  JSON.stringify(
    {
      source: snapshot.summary.sourceSite,
      completedAt: snapshot.summary.completedAt,
      snapshotId: snapshot.summary.snapshotId,
      reportedPosts: snapshot.summary.reportedPostTotal,
      fetchedPosts: snapshot.summary.fetchedPostTotal,
      requests: snapshot.summary.requestCount,
      retries: snapshot.summary.retryCount,
      categories: snapshot.summary.uniqueCategories,
      tags: snapshot.summary.uniqueTags,
      featuredMedia: snapshot.summary.uniqueFeaturedMedia,
      unresolvedFeaturedMedia: snapshot.summary.unresolvedFeaturedMedia,
      pilotIdsFound: snapshot.summary.knownPilotIdsFound,
      localArtifacts: output,
    },
    null,
    2,
  ),
);
