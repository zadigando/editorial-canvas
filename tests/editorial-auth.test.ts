import assert from "node:assert/strict";
import { test } from "node:test";
import { createRemoteJWKSet, customFetch } from "jose";
import {
  createAccessIdentityVerifier,
  EditorialAuthenticationError,
} from "../src/server/editorial/auth/access-jwt.ts";
import {
  EditorialAuthConfigurationError,
  readEditorialAuthConfig,
} from "../src/server/editorial/auth/config.ts";
import {
  EditorialAuthorizationError,
  requireEditorialActor,
} from "../src/server/editorial/auth/index.ts";
import {
  getRequestAccessToken,
  runWithEditorialRuntimeEnv,
} from "../src/server/editorial/runtime/request-context.ts";
import {
  accessClaims,
  accessRequest,
  authEnv,
  authNow,
  publicAccessKey,
  signAccess,
  testAuth,
  verifyAccess,
} from "./helpers/access-auth.ts";

const config = readEditorialAuthConfig(authEnv);

test("signed authorized human Access identity becomes an immutable, stable audit actor", async () => {
  const token = await signAccess();
  const actor = await runWithEditorialRuntimeEnv(
    authEnv,
    testAuth.requireEditorialActor,
    accessRequest(token),
  );
  assert.deepEqual(actor, {
    id: `cloudflare-access:${config.issuer}#test-subject-a`,
    issuer: config.issuer,
    subject: "test-subject-a",
    email: "editor-a@example.test",
  });
  assert.ok(Object.isFrozen(actor));
  // Display email may change without rewriting the historical audit identity.
  const changedEmail = await signAccess(accessClaims({ email: "editor-b@example.test" }));
  const updated = await runWithEditorialRuntimeEnv(
    authEnv,
    testAuth.requireEditorialActor,
    accessRequest(changedEmail),
  );
  assert.equal(updated.id, actor.id);
});

test("missing or malformed credentials fail closed, without revealing credential details", async () => {
  for (const token of [undefined, "", "not-a-jwt", "a.b.c", "x".repeat(16_385)]) {
    await assert.rejects(verifyAccess(token, config), (error: unknown) => {
      assert.ok(error instanceof EditorialAuthenticationError);
      assert.equal(error.message, "A valid Cloudflare Access identity is required");
      assert.equal(error.cause, undefined);
      return true;
    });
  }
});

test("signature, expiry, issuer, audience and required human identity claims are enforced", async (t) => {
  const seconds = authNow.getTime() / 1000;
  const cases = [
    { name: "invalid signature", payload: accessClaims(), options: { wrongKey: true } },
    { name: "unrecognized signing key", payload: accessClaims(), options: { kid: "unknown" } },
    { name: "non-Access algorithm", payload: accessClaims(), options: { algorithm: "RS512" } },
    { name: "expired at the exact boundary", payload: accessClaims({ exp: seconds }) },
    { name: "wrong issuer", payload: accessClaims({ iss: "https://other.cloudflareaccess.com" }) },
    { name: "wrong audience", payload: accessClaims({ aud: "other-app" }) },
    { name: "future validity", payload: accessClaims({ nbf: seconds + 1 }) },
    { name: "future issuance", payload: accessClaims({ iat: seconds + 1 }) },
    { name: "global session token", payload: accessClaims({ type: "org" }) },
    { name: "service identity", payload: accessClaims({ common_name: "service.access" }) },
    { name: "empty subject", payload: accessClaims({ sub: "" }) },
    { name: "whitespace subject", payload: accessClaims({ sub: " subject " }) },
    { name: "invalid email", payload: accessClaims({ email: "not-an-email" }) },
    { name: "non-string email", payload: accessClaims({ email: ["editor-a@example.test"] }) },
  ];
  for (const scenario of cases) {
    await t.test(scenario.name, async () => {
      const token = await signAccess(scenario.payload, scenario.options);
      await assert.rejects(verifyAccess(token, config), EditorialAuthenticationError);
    });
  }
  for (const claim of ["iss", "aud", "exp", "iat", "sub", "email", "type"]) {
    await t.test(`missing ${claim}`, async () => {
      const payload = accessClaims();
      delete payload[claim];
      await assert.rejects(
        verifyAccess(await signAccess(payload), config),
        EditorialAuthenticationError,
      );
    });
  }
});

test("configured and verified emails normalize whitespace and casing before exact authorization", async () => {
  for (const [configured, verified] of [
    ["  EDITOR-A@EXAMPLE.TEST  ", "editor-a@example.test"],
    ["editor-a@example.test", "  EDITOR-A@EXAMPLE.TEST  "],
    ["  Editor-A@Example.Test  ", "  editor-A@EXAMPLE.test  "],
  ]) {
    const env = { ...authEnv, EDITORIAL_EDITOR_EMAILS: JSON.stringify([configured]) };
    assert.deepEqual(readEditorialAuthConfig(env).editorEmails, ["editor-a@example.test"]);
    const token = await signAccess(accessClaims({ email: verified }));
    const actor = await runWithEditorialRuntimeEnv(
      env,
      testAuth.requireEditorialActor,
      accessRequest(token),
    );
    assert.equal(actor.email, "editor-a@example.test");
    assert.equal(actor.id, `cloudflare-access:${config.issuer}#test-subject-a`);
  }
});

test("valid but unauthorized email is denied; normalization never permits wildcard or alias matching", async () => {
  for (const email of [
    "outsider@example.test",
    "editor-a@example.test.attacker.test",
    " EDITOR-A+alias@EXAMPLE.TEST ",
    "editor.a@example.test",
  ]) {
    const token = await signAccess(accessClaims({ email }));
    await assert.rejects(
      runWithEditorialRuntimeEnv(authEnv, testAuth.requireEditorialActor, accessRequest(token)),
      EditorialAuthorizationError,
    );
  }
});

test("untrusted identity headers and Access cookies cannot substitute for a signed assertion", async () => {
  const request = new Request("https://localhost/", {
    headers: {
      "Cf-Access-Authenticated-User-Email": "editor-a@example.test",
      "X-Editorial-Actor": "editor-a@example.test",
      Cookie: `CF_Authorization=${await signAccess()}`,
    },
  });
  // Use the production composition: rejection must happen before any network request.
  await assert.rejects(
    runWithEditorialRuntimeEnv(authEnv, requireEditorialActor, request),
    EditorialAuthenticationError,
  );
});

test("missing and invalid configuration fail closed only at the editorial boundary", async () => {
  for (const env of [
    undefined,
    {},
    { ...authEnv, EDITORIAL_ACCESS_ISSUER: undefined },
    { ...authEnv, EDITORIAL_ACCESS_ISSUER: "http://mm-auth-test.cloudflareaccess.com" },
    { ...authEnv, EDITORIAL_ACCESS_ISSUER: "https://attacker.test" },
    { ...authEnv, EDITORIAL_ACCESS_ISSUER: `${config.issuer}/extra` },
    {
      ...authEnv,
      EDITORIAL_ACCESS_ISSUER: "https://mm-auth-test.cloudflareaccess.com@attacker.test",
    },
    { ...authEnv, EDITORIAL_ACCESS_AUDIENCE: "" },
    { ...authEnv, EDITORIAL_EDITOR_EMAILS: "not-json" },
    { ...authEnv, EDITORIAL_EDITOR_EMAILS: "[]" },
    { ...authEnv, EDITORIAL_EDITOR_EMAILS: '["*@example.test"]' },
    { ...authEnv, EDITORIAL_EDITOR_EMAILS: '["editor-a@example.test",null]' },
  ]) {
    const publicResponse = runWithEditorialRuntimeEnv(env, () => new Response("Public SSR"));
    assert.equal(await publicResponse.text(), "Public SSR");
    await assert.rejects(
      runWithEditorialRuntimeEnv(env, requireEditorialActor),
      EditorialAuthConfigurationError,
    );
  }
  await assert.rejects(requireEditorialActor(), EditorialAuthConfigurationError);
});

test("JWKS uses established remote resolver verification and caching, with offline transport", async () => {
  let fetches = 0;
  const url = new URL(`${config.issuer}/cdn-cgi/access/certs`);
  const keys = createRemoteJWKSet(url, {
    [customFetch]: async (input) => {
      assert.equal(String(input), url.href);
      fetches++;
      return Response.json({ keys: [publicAccessKey] });
    },
  });
  const verify = createAccessIdentityVerifier(
    (issuer) => {
      assert.equal(issuer, config.issuer);
      return keys;
    },
    () => authNow,
  );
  const token = await signAccess();
  assert.equal((await verify(token, config)).email, "editor-a@example.test");
  await verify(token, config);
  assert.equal(fetches, 1);
  const unavailable = createAccessIdentityVerifier(
    () => async () => {
      throw new Error("private network diagnostics");
    },
    () => authNow,
  );
  await assert.rejects(unavailable(token, config), EditorialAuthenticationError);
});

test("nested request scopes restore credentials and never leave an actor outside the request", async () => {
  const token = await signAccess();
  await runWithEditorialRuntimeEnv(
    authEnv,
    async () => {
      assert.equal((await testAuth.requireEditorialActor()).subject, "test-subject-a");
      await runWithEditorialRuntimeEnv(authEnv, async () => {
        assert.equal(getRequestAccessToken(), undefined);
        await assert.rejects(testAuth.requireEditorialActor(), EditorialAuthenticationError);
      });
      assert.equal(getRequestAccessToken(), token);
      assert.equal((await testAuth.requireEditorialActor()).subject, "test-subject-a");
    },
    accessRequest(token),
  );
  assert.equal(getRequestAccessToken(), undefined);
  await assert.rejects(testAuth.requireEditorialActor(), EditorialAuthConfigurationError);
});

test("authorization is checked before D1 infrastructure is accessed", async () => {
  let dbReads = 0;
  const env = {
    ...authEnv,
    get EDITORIAL_DB() {
      dbReads++;
      throw new Error("must not reach infrastructure");
    },
  };
  await assert.rejects(
    runWithEditorialRuntimeEnv(env, testAuth.requireEditorialContext, accessRequest()),
    EditorialAuthenticationError,
  );
  const token = await signAccess(accessClaims({ email: "outsider@example.test" }));
  await assert.rejects(
    runWithEditorialRuntimeEnv(env, testAuth.requireEditorialContext, accessRequest(token)),
    EditorialAuthorizationError,
  );
  assert.equal(dbReads, 0);
});
