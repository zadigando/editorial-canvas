import { readFileSync, existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import type { CmsProvider } from "../../src/cms/providers/types.ts";
import type * as MockModule from "../../src/cms/mock/index.ts";
import type * as CmsModule from "../../src/cms/index.ts";

export type CurrentChannel = "development" | "presentation" | "public";
const root = fileURLToPath(new URL("../..", import.meta.url));

/**
 * Execute the actual, unedited CMS modules in a fresh module cache per test.
 * Only import.meta is substituted during TS compilation; no policy is copied,
 * no process.env/Vite globals are changed, and fixtures never escape this cache.
 */
export function loadCurrentCms(channel: CurrentChannel) {
  const cache = new Map<string, { exports: Record<string, unknown> }>();
  function load(filename: string): Record<string, unknown> {
    const hit = cache.get(filename);
    if (hit) return hit.exports;
    const module = { exports: {} as Record<string, unknown> };
    cache.set(filename, module);
    const compiled = ts.transpileModule(readFileSync(filename, "utf8"), {
      fileName: filename,
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
      transformers: {
        before: [
          (context) => {
            const visit: ts.Visitor = (node) => {
              if (ts.isMetaProperty(node) && node.keywordToken === ts.SyntaxKind.ImportKeyword) {
                const f = context.factory;
                return f.createObjectLiteralExpression([
                  f.createPropertyAssignment(
                    "env",
                    f.createObjectLiteralExpression([
                      f.createPropertyAssignment(
                        "DEV",
                        channel === "development" ? f.createTrue() : f.createFalse(),
                      ),
                      f.createPropertyAssignment(
                        "VITE_PRESENTATION_MODE",
                        f.createStringLiteral(channel === "presentation" ? "true" : "false"),
                      ),
                    ]),
                  ),
                ]);
              }
              return ts.visitEachChild(node, visit, context);
            };
            return (source) => ts.visitNode(source, visit) as ts.SourceFile;
          },
        ],
      },
    }).outputText;
    const requireLocal = (specifier: string) => {
      if (!specifier.startsWith(".")) throw new Error(`Unexpected CMS dependency: ${specifier}`);
      const base = resolve(dirname(filename), specifier);
      const target = [`${base}.ts`, resolve(base, "index.ts")].find(existsSync);
      if (!target) throw new Error(`Cannot resolve ${specifier} from ${filename}`);
      return load(target);
    };
    runInNewContext(
      compiled,
      { module, exports: module.exports, require: requireLocal },
      { filename },
    );
    return module.exports;
  }
  const mocks = load(resolve(root, "src/cms/mock/index.ts")) as typeof MockModule;
  const provider = load(resolve(root, "src/cms/providers/local.ts"))[
    "localProvider"
  ] as CmsProvider;
  const cms = load(resolve(root, "src/cms/index.ts")) as typeof CmsModule;
  return { mocks, provider, cms };
}
