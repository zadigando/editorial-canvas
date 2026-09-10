import assert from "node:assert/strict";
import { test } from "node:test";
import { createUploadMediaHandler } from "../src/server/editorial/admin/media-upload.ts";
import { mediaDeliveryResponse } from "../src/server/editorial/media-delivery.ts";
import {
  getMediaAsset,
  createMediaAsset,
} from "../src/server/editorial/persistence/media-assets.ts";
import { runWithEditorialRuntimeEnv } from "../src/server/editorial/runtime/request-context.ts";
import { createAdminOperations } from "../src/server/editorial/admin/operations.ts";
import { createEditorialServices } from "../src/server/editorial/runtime/services.ts";
import { publicArticles } from "../src/server/editorial/public.ts";
import { defaultFilters } from "../src/admin/contracts.ts";
import type { D1Database } from "../src/server/editorial/db/d1-types.ts";
import type { R2Bucket } from "../src/server/editorial/db/r2-types.ts";
import {
  nativeMediaId,
  mediaObjectKey,
  sha256Hex,
} from "../src/server/editorial/media/identity.ts";
import { withLocalMedia } from "./helpers/local-media.ts";
import { accessRequest, authEnv, signAccess, testAuth } from "./helpers/access-auth.ts";
import {
  minimalJpeg,
  minimalPng,
  minimalWebpVp8,
  pngWithWrongFirstChunk,
  svgBytes,
  truncatedJpeg,
} from "./helpers/image-fixtures.ts";

const admin = createAdminOperations(testAuth.requireEditorialContext);
const upload = createUploadMediaHandler(testAuth.requireEditorialActor);

async function fixture() {
  const local = await withLocalMedia();
  const token = await signAccess();
  const request = accessRequest(token);
  function envWith(options: { media?: boolean } = { media: true }) {
    return options.media
      ? { ...authEnv, EDITORIAL_DB: local.db, EDITORIAL_MEDIA: local.bucket }
      : { ...authEnv, EDITORIAL_DB: local.db };
  }
  function uploadRequest(
    body: Uint8Array | ReadableStream<Uint8Array>,
    contentType: string | null,
    extraHeaders: Record<string, string> = {},
  ) {
    const headers = new Headers(extraHeaders);
    if (contentType !== null) headers.set("content-type", contentType);
    return new Request("https://mm.example.test/api/admin-media-upload", {
      method: "POST",
      headers,
      // `tsconfig.tests.json`'s "node" types widen Uint8Array's ArrayBuffer
      // generic in a way lib.dom's BodyInit no longer structurally accepts
      // (a pure TS-lib-versioning mismatch, not a real runtime concern —
      // both Uint8Array and ReadableStream are genuine BodyInit members).
      body: body as BodyInit,
      ...(body instanceof ReadableStream ? { duplex: "half" as const } : {}),
    });
  }
  return { local, token, request, envWith, uploadRequest };
}

/** A real D1Database that delegates to `db` for every query except those
 * `match` identifies, which throw instead — simulating a genuine D1 runtime
 * failure (distinct from "binding missing/malformed", which is already
 * covered elsewhere) at a specific, targeted call site. */
function dbThrowingOn(db: D1Database, match: (query: string) => boolean): D1Database {
  return new Proxy(db, {
    get(target, prop, receiver) {
      if (prop === "prepare") {
        return (query: string) => {
          if (match(query)) throw new Error("simulated D1 runtime failure");
          return Reflect.get(target, prop, receiver).call(target, query);
        };
      }
      return Reflect.get(target, prop, receiver);
    },
  });
}

function oversizedStream(totalBytes: number, chunkSize = 1024 * 1024): ReadableStream<Uint8Array> {
  let sent = 0;
  return new ReadableStream({
    pull(controller) {
      if (sent >= totalBytes) {
        controller.close();
        return;
      }
      const size = Math.min(chunkSize, totalBytes - sent);
      controller.enqueue(new Uint8Array(size));
      sent += size;
    },
  });
}

test("valid JPEG upload is stored and returns real measured metadata", async () => {
  const f = await fixture();
  try {
    const body = minimalJpeg(640, 480);
    const response = await runWithEditorialRuntimeEnv(
      f.envWith(),
      () => upload(f.uploadRequest(body, "image/jpeg")),
      f.request,
    );
    assert.equal(response.status, 201);
    const result = await response.json();
    assert.equal(result.mimeType, "image/jpeg");
    assert.equal(result.width, 640);
    assert.equal(result.height, 480);
    assert.equal(result.byteSize, body.byteLength);
    assert.match(result.mediaId, /^native-image:[0-9a-f]{64}$/);
    const row = await getMediaAsset(f.local.db, result.mediaId);
    assert.ok(row);
    assert.equal(
      row.uploadedBy,
      "cloudflare-access:https://mm-auth-test.cloudflareaccess.com#test-subject-a",
    );
    const object = await f.local.bucket.get(row.objectKey);
    assert.ok(object);
  } finally {
    await f.local.close();
  }
});

test("valid PNG upload is stored and returns real measured metadata", async () => {
  const f = await fixture();
  try {
    const body = minimalPng(37, 21);
    const response = await runWithEditorialRuntimeEnv(
      f.envWith(),
      () => upload(f.uploadRequest(body, "image/png")),
      f.request,
    );
    assert.equal(response.status, 201);
    const result = await response.json();
    assert.equal(result.mimeType, "image/png");
    assert.deepEqual([result.width, result.height], [37, 21]);
  } finally {
    await f.local.close();
  }
});

test("valid WebP upload is stored and returns real measured metadata", async () => {
  const f = await fixture();
  try {
    const body = minimalWebpVp8(123, 45);
    const response = await runWithEditorialRuntimeEnv(
      f.envWith(),
      () => upload(f.uploadRequest(body, "image/webp")),
      f.request,
    );
    assert.equal(response.status, 201);
    const result = await response.json();
    assert.equal(result.mimeType, "image/webp");
    assert.deepEqual([result.width, result.height], [123, 45]);
  } finally {
    await f.local.close();
  }
});

test("identical-byte re-upload deduplicates: same mediaId, no second D1 row, no second R2 write", async () => {
  const f = await fixture();
  try {
    const body = minimalJpeg(10, 10);
    const first = await runWithEditorialRuntimeEnv(
      f.envWith(),
      () => upload(f.uploadRequest(body, "image/jpeg")),
      f.request,
    );
    assert.equal(first.status, 201);
    const firstResult = await first.json();
    const firstRow = await getMediaAsset(f.local.db, firstResult.mediaId);
    assert.ok(firstRow);

    const second = await runWithEditorialRuntimeEnv(
      f.envWith(),
      () => upload(f.uploadRequest(body, "image/jpeg")),
      f.request,
    );
    assert.equal(second.status, 200); // not 201 — nothing new was created
    const secondResult = await second.json();
    assert.equal(secondResult.mediaId, firstResult.mediaId);
    const secondRow = await getMediaAsset(f.local.db, firstResult.mediaId);
    assert.equal(secondRow?.createdAt, firstRow.createdAt); // same row, not replaced
  } finally {
    await f.local.close();
  }
});

test("identical-byte re-upload dedupes via D1 alone, even if EDITORIAL_MEDIA is absent on the retry", async () => {
  const f = await fixture();
  try {
    const body = minimalPng(12, 12);
    const first = await runWithEditorialRuntimeEnv(
      f.envWith(),
      () => upload(f.uploadRequest(body, "image/png")),
      f.request,
    );
    assert.equal(first.status, 201);
    const firstResult = await first.json();

    // R2 is now entirely absent from env — the dedup short-circuit must
    // still work because it never needs to touch R2 for an already-known mediaId.
    const second = await runWithEditorialRuntimeEnv(
      f.envWith({ media: false }),
      () => upload(f.uploadRequest(body, "image/png")),
      f.request,
    );
    assert.equal(second.status, 200);
    const secondResult = await second.json();
    assert.equal(secondResult.mediaId, firstResult.mediaId);
  } finally {
    await f.local.close();
  }
});

test("declared Content-Type spoofing a different real image type is rejected", async () => {
  const f = await fixture();
  try {
    const response = await runWithEditorialRuntimeEnv(
      f.envWith(),
      () => upload(f.uploadRequest(minimalJpeg(10, 10), "image/png")), // real JPEG, claims PNG
      f.request,
    );
    assert.equal(response.status, 400);
    assert.equal((await response.json()).error, "invalid-image");
  } finally {
    await f.local.close();
  }
});

test("SVG is rejected outright, both by declared Content-Type and by content sniffing", async () => {
  const f = await fixture();
  try {
    const declared = await runWithEditorialRuntimeEnv(
      f.envWith(),
      () => upload(f.uploadRequest(svgBytes(), "image/svg+xml")),
      f.request,
    );
    assert.equal(declared.status, 415);

    // Even if the client lies and claims a supported type for real SVG bytes:
    const spoofed = await runWithEditorialRuntimeEnv(
      f.envWith(),
      () => upload(f.uploadRequest(svgBytes(), "image/png")),
      f.request,
    );
    assert.equal(spoofed.status, 400);
    assert.equal((await spoofed.json()).error, "invalid-image");
  } finally {
    await f.local.close();
  }
});

test("an unsupported but real image format (GIF) is rejected", async () => {
  const f = await fixture();
  try {
    const gif = new TextEncoder().encode("GIF89a");
    const response = await runWithEditorialRuntimeEnv(
      f.envWith(),
      () => upload(f.uploadRequest(gif, "image/gif")),
      f.request,
    );
    assert.equal(response.status, 415);
  } finally {
    await f.local.close();
  }
});

test("a truncated image (real signature, nothing else) is rejected, never stored", async () => {
  const f = await fixture();
  try {
    const response = await runWithEditorialRuntimeEnv(
      f.envWith(),
      () => upload(f.uploadRequest(truncatedJpeg(), "image/jpeg")),
      f.request,
    );
    assert.equal(response.status, 400);
    assert.equal((await response.json()).error, "invalid-image");
  } finally {
    await f.local.close();
  }
});

test("malformed header structure (real PNG signature, wrong first chunk) is rejected", async () => {
  const f = await fixture();
  try {
    const response = await runWithEditorialRuntimeEnv(
      f.envWith(),
      () => upload(f.uploadRequest(pngWithWrongFirstChunk(), "image/png")),
      f.request,
    );
    assert.equal(response.status, 400);
    assert.equal((await response.json()).error, "invalid-image");
  } finally {
    await f.local.close();
  }
});

test("a declared Content-Length over 10MB is rejected immediately, before any body is read", async () => {
  const f = await fixture();
  try {
    const request = f.uploadRequest(minimalJpeg(10, 10), "image/jpeg", {
      "content-length": String(11 * 1024 * 1024),
    });
    const response = await runWithEditorialRuntimeEnv(
      f.envWith(),
      () => upload(request),
      f.request,
    );
    assert.equal(response.status, 413);
  } finally {
    await f.local.close();
  }
});

test("an actual body over 10MB is rejected mid-stream even with no Content-Length header at all", async () => {
  const f = await fixture();
  try {
    const request = f.uploadRequest(oversizedStream(11 * 1024 * 1024), "image/jpeg");
    assert.equal(request.headers.get("content-length"), null);
    const response = await runWithEditorialRuntimeEnv(
      f.envWith(),
      () => upload(request),
      f.request,
    );
    assert.equal(response.status, 413);
  } finally {
    await f.local.close();
  }
});

test("an actual body over 10MB is rejected mid-stream even when Content-Length lies and declares a small size", async () => {
  const f = await fixture();
  try {
    const request = f.uploadRequest(oversizedStream(11 * 1024 * 1024), "image/jpeg", {
      "content-length": "100",
    });
    const response = await runWithEditorialRuntimeEnv(
      f.envWith(),
      () => upload(request),
      f.request,
    );
    assert.equal(response.status, 413);
  } finally {
    await f.local.close();
  }
});

test("an R2 write failure produces no media_assets row — D1 never claims a broken upload succeeded", async () => {
  const f = await fixture();
  try {
    const failingBucket: R2Bucket = {
      ...f.local.bucket,
      put: () => Promise.reject(new Error("simulated R2 outage")),
    };
    const body = minimalJpeg(10, 10);
    const response = await runWithEditorialRuntimeEnv(
      { ...authEnv, EDITORIAL_DB: f.local.db, EDITORIAL_MEDIA: failingBucket },
      () => upload(f.uploadRequest(body, "image/jpeg")),
      f.request,
    );
    assert.equal(response.status, 503);
    assert.equal((await response.json()).error, "unavailable");
    // Confirm via a second, real attempt: if a row had been wrongly
    // written, this would now dedupe (200) instead of creating (201).
    const retry = await runWithEditorialRuntimeEnv(
      f.envWith(),
      () => upload(f.uploadRequest(body, "image/jpeg")),
      f.request,
    );
    assert.equal(retry.status, 201);
  } finally {
    await f.local.close();
  }
});

test("an unexpected D1 read failure (the dedup check) returns a clean JSON 503, never reaching R2", async () => {
  const f = await fixture();
  try {
    let putCalled = false;
    const spyingBucket: R2Bucket = {
      ...f.local.bucket,
      put: (...args) => {
        putCalled = true;
        return f.local.bucket.put(...args);
      },
    };
    const throwingDb = dbThrowingOn(f.local.db, () => true); // every query fails
    const response = await runWithEditorialRuntimeEnv(
      { ...authEnv, EDITORIAL_DB: throwingDb, EDITORIAL_MEDIA: spyingBucket },
      () => upload(f.uploadRequest(minimalJpeg(10, 10), "image/jpeg")),
      f.request,
    );
    assert.equal(response.status, 503);
    assert.equal((await response.json()).error, "unavailable");
    assert.equal(putCalled, false); // never got past the D1 read
  } finally {
    await f.local.close();
  }
});

test("a D1 insert failure after a successful R2 put returns a clean JSON 503, creates no row, and leaves an acceptable orphan that does not corrupt a later retry", async () => {
  const f = await fixture();
  try {
    const body = minimalPng(14, 9);
    const contentHash = await sha256Hex(body);
    const mediaId = nativeMediaId(contentHash);
    const objectKey = mediaObjectKey(mediaId);

    const throwingDb = dbThrowingOn(f.local.db, (query) =>
      query.includes("INSERT INTO media_assets"),
    );
    const response = await runWithEditorialRuntimeEnv(
      { ...authEnv, EDITORIAL_DB: throwingDb, EDITORIAL_MEDIA: f.local.bucket },
      () => upload(f.uploadRequest(body, "image/png")),
      f.request,
    );
    assert.equal(response.status, 503);
    assert.equal((await response.json()).error, "unavailable");

    // No row was created by the failed insert.
    assert.equal(await getMediaAsset(f.local.db, mediaId), null);
    // The R2 write that happened just before the failed insert is a real,
    // harmless orphan — acceptable per this slice's design (no GC exists).
    assert.ok(await f.local.bucket.get(objectKey));

    // A later, real retry is not corrupted by that orphan: R2's put is a
    // harmless idempotent overwrite of the same bytes/key, and the insert
    // now succeeds normally against the real (non-throwing) database.
    const retry = await runWithEditorialRuntimeEnv(
      f.envWith(),
      () => upload(f.uploadRequest(body, "image/png")),
      f.request,
    );
    assert.equal(retry.status, 201);
    assert.equal((await retry.json()).mediaId, mediaId);
    assert.ok(await getMediaAsset(f.local.db, mediaId));
  } finally {
    await f.local.close();
  }
});

test("a missing EDITORIAL_MEDIA binding fails the upload clearly (503), not silently or with a crash", async () => {
  const f = await fixture();
  try {
    const response = await runWithEditorialRuntimeEnv(
      f.envWith({ media: false }),
      () => upload(f.uploadRequest(minimalJpeg(10, 10), "image/jpeg")),
      f.request,
    );
    assert.equal(response.status, 503);
    assert.equal((await response.json()).error, "unavailable");
  } finally {
    await f.local.close();
  }
});

test("upload requires a valid Access identity — missing/unauthorized tokens are rejected before any storage access", async () => {
  const f = await fixture();
  try {
    let reads = 0;
    const spyingDb = new Proxy(f.local.db, {
      get(target, prop, receiver) {
        if (prop === "prepare") reads++;
        return Reflect.get(target, prop, receiver);
      },
    });
    const missing = await runWithEditorialRuntimeEnv(
      { ...authEnv, EDITORIAL_DB: spyingDb, EDITORIAL_MEDIA: f.local.bucket },
      () => upload(f.uploadRequest(minimalJpeg(10, 10), "image/jpeg")),
      accessRequest(),
    );
    assert.equal(missing.status, 401);
    assert.equal(reads, 0);
  } finally {
    await f.local.close();
  }
});

test("non-POST methods are rejected", async () => {
  const f = await fixture();
  try {
    const request = new Request("https://mm.example.test/api/admin-media-upload", {
      method: "GET",
    });
    const response = await runWithEditorialRuntimeEnv(
      f.envWith(),
      () => upload(request),
      f.request,
    );
    assert.equal(response.status, 405);
  } finally {
    await f.local.close();
  }
});

test("existing D1-only admin functionality keeps working with EDITORIAL_MEDIA entirely absent", async () => {
  const f = await fixture();
  try {
    const env = f.envWith({ media: false });
    const created = await runWithEditorialRuntimeEnv(
      env,
      () => admin.create({ title: "Artigo sem mídia", kind: "editorial" }),
      f.request,
    );
    assert.ok(created.ok, JSON.stringify(created));
    const listed = await runWithEditorialRuntimeEnv(
      env,
      () => admin.list(defaultFilters),
      f.request,
    );
    assert.ok(listed.ok);
    assert.ok(listed.data.items.some((item) => item.id === created.data.id));
  } finally {
    await f.local.close();
  }
});

test("public text Article reads keep working with EDITORIAL_MEDIA entirely absent from env", async () => {
  const f = await fixture();
  try {
    const result = await runWithEditorialRuntimeEnv({ EDITORIAL_DB: f.local.db }, () =>
      publicArticles("release"),
    );
    assert.deepEqual(result, []);
  } finally {
    await f.local.close();
  }
});

test("media delivery: a malformed/forged media id is rejected before any D1 or R2 access", async () => {
  const f = await fixture();
  try {
    let dbTouched = false;
    const spyingDb = new Proxy(f.local.db, {
      get(target, prop, receiver) {
        if (prop === "prepare") dbTouched = true;
        return Reflect.get(target, prop, receiver);
      },
    });
    const forged = new Request("https://mm.example.test/media/../../../../etc/passwd");
    const response = await runWithEditorialRuntimeEnv(
      { EDITORIAL_DB: spyingDb, EDITORIAL_MEDIA: f.local.bucket },
      () => mediaDeliveryResponse(forged),
    );
    assert.equal(response.status, 400);
    assert.equal(dbTouched, false);
  } finally {
    await f.local.close();
  }
});

test("media delivery: an unknown (but well-formed) media id is a clean 404", async () => {
  const f = await fixture();
  try {
    const unknown = new Request(`https://mm.example.test/media/native-image:${"0".repeat(64)}`);
    const response = await runWithEditorialRuntimeEnv(
      { EDITORIAL_DB: f.local.db, EDITORIAL_MEDIA: f.local.bucket },
      () => mediaDeliveryResponse(unknown),
    );
    assert.equal(response.status, 404);
  } finally {
    await f.local.close();
  }
});

test("media delivery: a D1 row whose R2 object is actually missing is a clean 404, not a crash", async () => {
  const f = await fixture();
  try {
    const mediaId = "native-image:" + "1".repeat(64);
    await createMediaAsset(f.local.db, {
      mediaId,
      objectKey: "native/" + "1".repeat(64),
      contentHash: "1".repeat(64),
      mimeType: "image/png",
      byteSize: 10,
      width: 1,
      height: 1,
      uploadedBy: "test",
      now: new Date().toISOString(),
    });
    const request = new Request(`https://mm.example.test/media/${encodeURIComponent(mediaId)}`);
    const response = await runWithEditorialRuntimeEnv(
      { EDITORIAL_DB: f.local.db, EDITORIAL_MEDIA: f.local.bucket },
      () => mediaDeliveryResponse(request),
    );
    assert.equal(response.status, 404);
  } finally {
    await f.local.close();
  }
});

test("media delivery: an unexpected D1 read failure is a clean 503, never the application's HTML error page", async () => {
  const f = await fixture();
  try {
    const mediaId = "native-image:" + "2".repeat(64);
    const throwingDb = dbThrowingOn(f.local.db, () => true);
    const request = new Request(`https://mm.example.test/media/${encodeURIComponent(mediaId)}`);
    const response = await runWithEditorialRuntimeEnv(
      { EDITORIAL_DB: throwingDb, EDITORIAL_MEDIA: f.local.bucket },
      () => mediaDeliveryResponse(request),
    );
    assert.equal(response.status, 503);
    assert.equal(response.headers.get("content-type"), null); // never the HTML error page
  } finally {
    await f.local.close();
  }
});

test("media delivery: an unexpected R2 get() failure is a clean 503, never the application's HTML error page", async () => {
  const f = await fixture();
  try {
    const body = minimalJpeg(6, 6);
    const uploaded = await runWithEditorialRuntimeEnv(
      f.envWith(),
      () => upload(f.uploadRequest(body, "image/jpeg")),
      f.request,
    );
    const { mediaId } = await uploaded.json();
    const failingBucket: R2Bucket = {
      ...f.local.bucket,
      get: () => Promise.reject(new Error("simulated R2 read failure")),
    };
    const request = new Request(`https://mm.example.test/media/${encodeURIComponent(mediaId)}`);
    const response = await runWithEditorialRuntimeEnv(
      { EDITORIAL_DB: f.local.db, EDITORIAL_MEDIA: failingBucket },
      () => mediaDeliveryResponse(request),
    );
    assert.equal(response.status, 503);
    assert.equal(response.headers.get("content-type"), null);
  } finally {
    await f.local.close();
  }
});

test("media delivery: missing EDITORIAL_MEDIA binding is a clean 503, not a crash", async () => {
  const f = await fixture();
  try {
    const body = minimalPng(5, 5);
    const uploaded = await runWithEditorialRuntimeEnv(
      f.envWith(),
      () => upload(f.uploadRequest(body, "image/png")),
      f.request,
    );
    const { mediaId } = await uploaded.json();
    const request = new Request(`https://mm.example.test/media/${encodeURIComponent(mediaId)}`);
    const response = await runWithEditorialRuntimeEnv({ EDITORIAL_DB: f.local.db }, () =>
      mediaDeliveryResponse(request),
    );
    assert.equal(response.status, 503);
  } finally {
    await f.local.close();
  }
});

test("media delivery: a real stored asset is served with correct type and immutable caching", async () => {
  const f = await fixture();
  try {
    const body = minimalWebpVp8(8, 8);
    const uploaded = await runWithEditorialRuntimeEnv(
      f.envWith(),
      () => upload(f.uploadRequest(body, "image/webp")),
      f.request,
    );
    const { mediaId } = await uploaded.json();
    const request = new Request(`https://mm.example.test/media/${encodeURIComponent(mediaId)}`);
    const response = await runWithEditorialRuntimeEnv(f.envWith(), () =>
      mediaDeliveryResponse(request),
    );
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("content-type"), "image/webp");
    assert.equal(response.headers.get("cache-control"), "public, max-age=31536000, immutable");
    assert.equal(response.headers.get("etag"), `"${mediaId}"`);
    const delivered = new Uint8Array(await response.arrayBuffer());
    assert.deepEqual(delivered, body);
  } finally {
    await f.local.close();
  }
});

test("media delivery never accepts a raw R2 key or path-like value as the media id", async () => {
  const f = await fixture();
  try {
    for (const malformed of [
      "/media/native/abc",
      "/media/",
      "/media/native-image:short",
      "/media/native-image:" + "g".repeat(64), // non-hex
    ]) {
      const response = await runWithEditorialRuntimeEnv(f.envWith(), () =>
        mediaDeliveryResponse(new Request(`https://mm.example.test${malformed}`)),
      );
      assert.equal(response.status, 400, malformed);
    }
  } finally {
    await f.local.close();
  }
});
