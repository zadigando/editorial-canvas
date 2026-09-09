import { z } from "zod";

/** Runtime Worker bindings only. No VITE_ variables, process.env or production defaults. */
export type EditorialAuthEnv = {
  EDITORIAL_ACCESS_ISSUER: string;
  EDITORIAL_ACCESS_AUDIENCE: string;
  /** JSON array of exact, individually authorized Access email claims. No domain wildcards. */
  EDITORIAL_EDITOR_EMAILS: string;
};

export type EditorialAuthConfig = Readonly<{
  issuer: string;
  audience: string;
  editorEmails: readonly string[];
}>;

export class EditorialAuthConfigurationError extends Error {
  constructor() {
    super("Editorial authentication is not configured correctly");
    this.name = "EditorialAuthConfigurationError";
  }
}

// Restrict the key-discovery origin to an actual Access team domain. Never
// derive it from the incoming token's iss/jku/x5u or a browser-supplied URL.
const issuerSchema = z
  .string()
  .regex(/^https:\/\/[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.cloudflareaccess\.com$/);
const audienceSchema = z
  .string()
  .min(1)
  .max(256)
  .regex(/^[A-Za-z0-9_-]+$/);
// Normalize only surrounding whitespace and casing, never aliases or domains.
export const editorialEmailSchema = z.string().trim().toLowerCase().email().max(254);
const emailsSchema = z.array(editorialEmailSchema).min(1);

/** Lazy validation: merely importing this module never requires configuration. */
export function readEditorialAuthConfig(env: unknown): EditorialAuthConfig {
  if (!env || typeof env !== "object") throw new EditorialAuthConfigurationError();
  const values = env as Record<string, unknown>;
  const issuer = issuerSchema.safeParse(values["EDITORIAL_ACCESS_ISSUER"]);
  const audience = audienceSchema.safeParse(values["EDITORIAL_ACCESS_AUDIENCE"]);
  let emails: unknown;
  try {
    const raw = values["EDITORIAL_EDITOR_EMAILS"];
    if (typeof raw !== "string") throw new EditorialAuthConfigurationError();
    emails = JSON.parse(raw);
  } catch {
    throw new EditorialAuthConfigurationError();
  }
  const parsedEmails = emailsSchema.safeParse(emails);
  if (!issuer.success || !audience.success || !parsedEmails.success)
    throw new EditorialAuthConfigurationError();
  return Object.freeze({
    issuer: issuer.data,
    audience: audience.data,
    editorEmails: Object.freeze([...new Set(parsedEmails.data)]),
  });
}
