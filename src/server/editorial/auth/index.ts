import { getEditorialServices } from "../runtime/index.ts";
import { getRequestAccessToken, getRequestCloudflareEnv } from "../runtime/request-context.ts";
import { readEditorialAuthConfig } from "./config.ts";
import { createAccessIdentityVerifier, type AccessIdentityVerifier } from "./access-jwt.ts";

declare const trustedEditorialActor: unique symbol;

/** Authentication identity, never a CMS Person, byline or editorial authorship. */
export type EditorialActor = Readonly<{
  /** Stable audit string scoped to the Access issuer + subject. */
  id: string;
  issuer: string;
  subject: string;
  email: string;
  [trustedEditorialActor]: true;
}>;

export class EditorialAuthorizationError extends Error {
  constructor() {
    super("This Access identity is not an authorized MM editor");
    this.name = "EditorialAuthorizationError";
  }
}

/**
 * Server composition seam, not request configuration. Production exports below
 * always use the real verifier. Tests create independent compositions rather
 * than replacing a global verifier or adding development authentication modes.
 */
export function createEditorialAuth(
  verify: AccessIdentityVerifier = createAccessIdentityVerifier(),
) {
  async function requireEditorialActor(): Promise<EditorialActor> {
    const config = readEditorialAuthConfig(getRequestCloudflareEnv());
    const identity = await verify(getRequestAccessToken(), config);
    // Exact signed email identity, not suffix matching or a browser's email header.
    if (!config.editorEmails.includes(identity.email)) throw new EditorialAuthorizationError();
    return Object.freeze({
      id: `cloudflare-access:${identity.issuer}#${encodeURIComponent(identity.subject)}`,
      issuer: identity.issuer,
      subject: identity.subject,
      email: identity.email,
    }) as EditorialActor;
  }

  async function requireEditorialContext() {
    const actor = await requireEditorialActor();
    // Authenticate/authorize BEFORE accessing any editorial infrastructure.
    return { actor, services: getEditorialServices() };
  }

  return { requireEditorialActor, requireEditorialContext };
}

export const { requireEditorialActor, requireEditorialContext } = createEditorialAuth();
