import { documentBindingSchema } from "./validation/article-revision.ts";
import { canonicalContentJson } from "./fingerprint.ts";
import type { AssemblyDiagnostic } from "./domain/article-revision.ts";

/** Check append/import proposals against retained manifests; no storage or revision engine. */
export function auditRevisionBindings(records: unknown): {
  valid: boolean;
  diagnostics: AssemblyDiagnostic[];
} {
  const diagnostics: AssemblyDiagnostic[] = [];
  if (!Array.isArray(records))
    return {
      valid: false,
      diagnostics: [
        {
          code: "INVALID_BINDING_REGISTRY",
          path: "bindings",
          severity: "error",
          message: "Expected binding records",
        },
      ],
    };
  const seen = new Map<string, string>();
  records.forEach((raw, index) => {
    const parsed = documentBindingSchema.safeParse(raw);
    if (!parsed.success) {
      parsed.error.issues.forEach((i) =>
        diagnostics.push({
          code: "INVALID_REVISION_BINDING",
          path: `bindings.${index}.${i.path.join(".")}`,
          severity: "error",
          message: i.message,
        }),
      );
      return;
    }
    const binding = parsed.data,
      key = canonicalContentJson(binding.identity),
      value = canonicalContentJson(binding);
    if (seen.has(key) && seen.get(key) !== value)
      diagnostics.push({
        code: "REVISION_REBOUND",
        path: `bindings.${index}`,
        severity: "error",
        message:
          "Same content/revision identity cannot be registered with different content, trace or normalization assessment",
      });
    else seen.set(key, value);
  });
  return { valid: !diagnostics.length, diagnostics };
}
