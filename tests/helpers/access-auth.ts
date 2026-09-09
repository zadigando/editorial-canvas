import { createLocalJWKSet, importJWK, SignJWT, type JWTPayload } from "jose";
import { accessTestKey, otherTestKey } from "../fixtures/access-keys.ts";
import { createAccessIdentityVerifier } from "../../src/server/editorial/auth/access-jwt.ts";
import { createEditorialAuth } from "../../src/server/editorial/auth/index.ts";

export const authNow = new Date("2026-09-09T12:00:00Z");
export const authEnv = {
  EDITORIAL_ACCESS_ISSUER: "https://mm-auth-test.cloudflareaccess.com",
  EDITORIAL_ACCESS_AUDIENCE: "mm-editorial-test-audience",
  EDITORIAL_EDITOR_EMAILS: JSON.stringify(["editor-a@example.test", "editor-b@example.test"]),
};
export const publicAccessKey = {
  kty: accessTestKey.kty,
  n: accessTestKey.n,
  e: accessTestKey.e,
  kid: accessTestKey.kid,
  alg: accessTestKey.alg,
  use: accessTestKey.use,
};
export const localKeys = createLocalJWKSet({ keys: [publicAccessKey] });
export const verifyAccess = createAccessIdentityVerifier(
  () => localKeys,
  () => authNow,
);
export const testAuth = createEditorialAuth(verifyAccess);

export function accessClaims(overrides: JWTPayload = {}): JWTPayload {
  const seconds = authNow.getTime() / 1000;
  return {
    iss: authEnv.EDITORIAL_ACCESS_ISSUER,
    aud: [authEnv.EDITORIAL_ACCESS_AUDIENCE],
    sub: "test-subject-a",
    email: "editor-a@example.test",
    type: "app",
    iat: seconds - 60,
    nbf: seconds - 60,
    exp: seconds + 600,
    ...overrides,
  };
}

export async function signAccess(
  payload: JWTPayload = accessClaims(),
  options: { wrongKey?: boolean; algorithm?: string; kid?: string } = {},
): Promise<string> {
  const algorithm = options.algorithm ?? "RS256";
  const fixture = options.wrongKey ? otherTestKey : accessTestKey;
  const key = await importJWK({ ...fixture, alg: algorithm }, algorithm);
  return new SignJWT(payload)
    .setProtectedHeader({ alg: algorithm, kid: options.kid ?? accessTestKey.kid })
    .sign(key);
}

export function accessRequest(token?: string): Request {
  return new Request("https://mm.example.test/", {
    headers: token ? { "Cf-Access-Jwt-Assertion": token } : {},
  });
}
