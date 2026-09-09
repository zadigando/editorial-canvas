import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from "jose";
import { editorialEmailSchema, type EditorialAuthConfig } from "./config.ts";

export type VerifiedAccessIdentity = Readonly<{
  issuer: string;
  subject: string;
  email: string;
}>;

export class EditorialAuthenticationError extends Error {
  constructor() {
    // Intentionally omit the credential, claims and library/network error details.
    super("A valid Cloudflare Access identity is required");
    this.name = "EditorialAuthenticationError";
  }
}

// Only public signing-key resolvers are shared. No request, token, identity,
// authorization decision or D1 service is ever cached across requests.
const keyResolvers = new Map<string, JWTVerifyGetKey>();
function accessKeys(issuer: string): JWTVerifyGetKey {
  const cached = keyResolvers.get(issuer);
  if (cached) return cached;
  const resolver = createRemoteJWKSet(new URL(`${issuer}/cdn-cgi/access/certs`), {
    timeoutDuration: 5_000,
    cooldownDuration: 30_000,
    cacheMaxAge: 600_000,
  });
  // Bounded even if server configuration changes repeatedly in one isolate.
  if (keyResolvers.size >= 8) keyResolvers.delete(keyResolvers.keys().next().value!);
  keyResolvers.set(issuer, resolver);
  return resolver;
}

export type AccessIdentityVerifier = (
  token: string | undefined,
  config: EditorialAuthConfig,
) => Promise<VerifiedAccessIdentity>;

/**
 * The seam replaces KEY RESOLUTION/clock, never signature or claim validation.
 * Tests supply a local JWKS and fixed clock; production uses Access JWKS and
 * real time. No env flag or HTTP header can select a test resolver.
 */
export function createAccessIdentityVerifier(
  keys: (issuer: string) => JWTVerifyGetKey = accessKeys,
  clock: () => Date = () => new Date(),
): AccessIdentityVerifier {
  return async (token, config) => {
    if (!token || token.length > 16_384) throw new EditorialAuthenticationError();
    try {
      const now = clock();
      const { payload } = await jwtVerify(token, keys(config.issuer), {
        algorithms: ["RS256"],
        issuer: config.issuer,
        audience: config.audience,
        requiredClaims: ["iss", "aud", "exp", "iat", "sub", "email", "type"],
        currentDate: now,
        clockTolerance: 0,
      });
      // Only human application identities. Global Access session tokens and
      // service-token identities are not MM editors, even with a valid signature.
      const email = editorialEmailSchema.safeParse(payload["email"]);
      if (
        payload["type"] !== "app" ||
        payload["common_name"] !== undefined ||
        typeof payload.sub !== "string" ||
        !payload.sub.trim() ||
        payload.sub !== payload.sub.trim() ||
        payload.sub.length > 256 ||
        [...payload.sub].some((character) => {
          const code = character.charCodeAt(0);
          return code < 32 || code === 127;
        }) ||
        !email.success ||
        typeof payload.iat !== "number" ||
        !Number.isSafeInteger(payload.iat) ||
        payload.iat > Math.floor(now.getTime() / 1000) ||
        typeof payload.exp !== "number" ||
        !Number.isSafeInteger(payload.exp) ||
        payload.exp <= payload.iat
      ) {
        throw new EditorialAuthenticationError();
      }
      return Object.freeze({
        issuer: config.issuer,
        subject: payload.sub,
        email: email.data,
      });
    } catch {
      // Includes unavailable JWKS, unknown keys, malformed JWTs and all jose
      // signature/claim failures. Failure never falls back to decoded claims.
      throw new EditorialAuthenticationError();
    }
  };
}
