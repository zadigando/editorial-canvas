import assert from "node:assert/strict";
import { test } from "node:test";
import {
  getEditorialServices,
  MissingEditorialBindingError,
  runWithEditorialRuntimeEnv,
} from "../src/server/editorial/runtime/index.ts";
import { getRequestAccessToken } from "../src/server/editorial/runtime/request-context.ts";
import { withEphemeralLocalD1 } from "./helpers/local-d1.ts";
import {
  accessClaims,
  accessRequest,
  authEnv,
  signAccess,
  testAuth,
} from "./helpers/access-auth.ts";

test("concurrent authenticated contexts return each request's actor AND working D1-backed services", async () => {
  const a = await withEphemeralLocalD1();
  const b = await withEphemeralLocalD1();
  try {
    let release!: () => void;
    const ready = new Promise<void>((resolve) => {
      release = resolve;
    });
    let arrivals = 0;
    async function request(db: typeof a.db, subject: string, email: string, title: string) {
      const token = await signAccess(accessClaims({ sub: subject, email }));
      return runWithEditorialRuntimeEnv(
        { ...authEnv, EDITORIAL_DB: db },
        async () => {
          const { actor, services } = await testAuth.requireEditorialContext();
          assert.equal(actor.subject, subject);
          assert.equal(actor.email, email);
          assert.ok(services.revisions && services.urls && services.publication);
          await services.drafts.create({
            contentId: "same-id-in-two-isolated-databases",
            kind: "editorial",
            metadata: {
              title,
              summary: "Resumo",
              organizationRefs: [],
              caseIds: [],
              eventIds: [],
              taxonomyRefs: [],
            },
            document: {
              version: 2,
              blocks: [{ type: "paragraph", content: [{ type: "text", text: title }] }],
            },
            now: "2026-09-09T12:00:00Z",
          });
          if (++arrivals === 2) release();
          await ready;
          const again = await testAuth.requireEditorialContext();
          assert.deepEqual(again.actor, actor);
          assert.equal(getRequestAccessToken(), token);
          assert.equal(
            (await again.services.drafts.get("same-id-in-two-isolated-databases"))?.metadata.title,
            title,
          );
          return actor.id;
        },
        accessRequest(token),
      );
    }
    const [actorA, actorB] = await Promise.all([
      request(a.db, "subject-a", "editor-a@example.test", "Conteúdo A"),
      request(b.db, "subject-b", "editor-b@example.test", "Conteúdo B"),
    ]);
    assert.notEqual(actorA, actorB);
    assert.equal(getRequestAccessToken(), undefined);
    // Existing infrastructure is still usable independently of authentication.
    const services = runWithEditorialRuntimeEnv({ EDITORIAL_DB: a.db }, getEditorialServices);
    assert.equal(
      (await services.drafts.get("same-id-in-two-isolated-databases"))?.metadata.title,
      "Conteúdo A",
    );
  } finally {
    await Promise.all([a.close(), b.close()]);
  }
});

test("valid auth never substitutes a mock when the editorial D1 binding is missing", async () => {
  const token = await signAccess();
  await assert.rejects(
    runWithEditorialRuntimeEnv(authEnv, testAuth.requireEditorialContext, accessRequest(token)),
    MissingEditorialBindingError,
  );
});
