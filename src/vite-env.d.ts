/**
 * Names the custom env vars this project reads through `import.meta.env`
 * as actual `ImportMetaEnv` properties
 * instead of an index-signature lookup.
 *
 * This isn't just a typing nicety: `noPropertyAccessFromIndexSignature`
 * (tsconfig.json) previously forced bracket notation
 * (`import.meta.env["VITE_PRESENTATION_MODE"]`) for this var, but Vite's
 * own `import.meta.env.*` constant-folding only recognizes dot-notation
 * member expressions. Bracket notation silently stayed a real runtime
 * property lookup, which meant `SHOW_PRESENTATION_CONTENT` in local.ts
 * could never be proven statically `false` in a production build — so a
 * dynamic import gated behind it could never be dead-code-eliminated.
 * Naming the property here lets dot notation type-check, which lets Vite
 * fold it to a literal at build time, which is what actually makes the
 * gated dynamic import in local.ts tree-shakeable.
 */
// Vite's own documented escape hatch for this: opting into
// `strictImportMetaEnv` drops ImportMetaEnv's fallback index signature, so
// an explicitly named property below is a real dot-accessible member
// instead of index-signature-only (which `noPropertyAccessFromIndexSignature`
// would otherwise force back into bracket notation).
interface ViteTypeOptions {
  strictImportMetaEnv: unknown;
}

interface ImportMetaEnv {
  readonly VITE_PRESENTATION_MODE?: string;
  readonly VITE_PRESENTATION_ORIGIN?: string;
  readonly VITE_STAGING_MODE?: string;
}
