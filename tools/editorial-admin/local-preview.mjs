/** Local QA tooling only. Runs the ACTUAL build in workerd, not a mock renderer.
 * No production imports this file. The app still verifies a real RS256 JWT.
 * JWKS network transport is intercepted here; all other outbound traffic fails.
 * Run: npm run build; node --experimental-strip-types tools/editorial-admin/local-preview.mjs [--check]
 */
import assert from "node:assert/strict";
import { readFile, stat, mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { fileURLToPath } from "node:url";
import { Miniflare, Response as LocalResponse } from "miniflare";
import { createServer } from "vite";
import { applyMigrations, loadMigrationsFromDisk } from "../../src/server/editorial/db/migrate.ts";
import { createEditorialServices } from "../../src/server/editorial/runtime/services.ts";
import { authoringDocument } from "../../tests/helpers/authoring-document.ts";
import {
  accessClaims,
  authEnv,
  publicAccessKey,
  signAccess,
} from "../../tests/helpers/access-auth.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));
const publicDir = path.join(root, ".output/public");
const stateDir = path.join(root, ".wrangler/admin-local-preview");
const mime = {
  ".js": "text/javascript",
  ".css": "text/css",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".ico": "image/x-icon",
  ".txt": "text/plain",
  ".xml": "application/xml",
};

async function assets(request) {
  const pathname = decodeURIComponent(new URL(request.url).pathname);
  const file = path.resolve(publicDir, `.${pathname}`);
  if (!file.startsWith(publicDir + path.sep))
    return new LocalResponse("Not found", { status: 404 });
  try {
    if (!(await stat(file)).isFile()) return new LocalResponse("Not found", { status: 404 });
    return new LocalResponse(await readFile(file), {
      headers: { "Content-Type": mime[path.extname(file)] ?? "application/octet-stream" },
    });
  } catch {
    return new LocalResponse("Not found", { status: 404 });
  }
}
async function worker(authenticated, persistent = false) {
  const mf = new Miniflare({
    modules: true,
    scriptPath: path.join(root, ".output/server/index.mjs"),
    modulesRoot: path.join(root, ".output/server"),
    modulesRules: [{ type: "ESModule", include: ["**/*.mjs", "**/*.js"] }],
    compatibilityDate: "2024-09-19",
    compatibilityFlags: ["nodejs_compat"],
    cf: false,
    serviceBindings: { ASSETS: assets },
    bindings: authenticated ? authEnv : {},
    ...(authenticated ? { d1Databases: { EDITORIAL_DB: "mm-admin-qa-only" } } : {}),
    ...(persistent ? { d1Persist: path.join(stateDir, "d1") } : {}),
    outboundService: async (request) => {
      if (request.url === `${authEnv.EDITORIAL_ACCESS_ISSUER}/cdn-cgi/access/certs`) {
        return LocalResponse.json({ keys: [publicAccessKey] });
      }
      throw new Error("Local admin QA blocks all other outbound traffic");
    },
  });
  if (authenticated) {
    const db = await mf.getD1Database("EDITORIAL_DB");
    await applyMigrations(
      db,
      loadMigrationsFromDisk(path.join(root, "src/server/editorial/db/migrations")),
    );
  }
  return mf;
}
async function credential() {
  const seconds = Math.floor(Date.now() / 1000);
  return signAccess(accessClaims({ iat: seconds - 60, nbf: seconds - 60, exp: seconds + 3600 }));
}

if (process.argv.includes("--check")) {
  const publicWorker = await worker(false);
  try {
    for (const route of ["/", "/cases", "/quem-somos", "/clientes", "/releases", "/blog"]) {
      const res = await publicWorker.dispatchFetch(`https://mm.example.test${route}`);
      const html = await res.text();
      assert.equal(res.status, 200);
      assert.match(html, /<h1[\s>]/);
      assert.match(html, /<!doctype html>/i);
      console.log(`Public Worker ${route}: 200, SSR, no Access config`);
    }
    const denied = await publicWorker.dispatchFetch("https://mm.example.test/admin");
    assert.equal(denied.status, 503);
  } finally {
    await publicWorker.dispose();
  }
  const adminWorker = await worker(true);
  try {
    const unauthorized = await adminWorker.dispatchFetch("https://mm.example.test/admin");
    assert.equal(unauthorized.status, 401);
    const response = await adminWorker.dispatchFetch("https://mm.example.test/admin", {
      headers: { "Cf-Access-Jwt-Assertion": await credential() },
    });
    const html = await response.text();
    assert.equal(response.status, 200);
    assert.match(html, /Seu primeiro conteúdo começa aqui/);
    assert.match(response.headers.get("cache-control"), /no-store/);
    assert.doesNotMatch(html, /EDITORIAL_ACCESS_|cloudflare-access:|publication_events/);
    console.log(
      "Admin Worker: unsigned request denied; RS256/JWKS authenticated empty list SSR passed",
    );
    const db = await adminWorker.getD1Database("EDITORIAL_DB");
    const services = createEditorialServices(db);
    const clientsAdmin = await adminWorker.dispatchFetch("https://mm.example.test/admin/clientes", {
      headers: { "Cf-Access-Jwt-Assertion": await credential() },
    });
    const clientsAdminHtml = await clientsAdmin.text();
    assert.equal(clientsAdmin.status, 200);
    assert.match(clientsAdminHtml, /Cadastre a primeira organização/);
    const organization = await services.organizations.drafts.create({
      contentId: "local-organization-check",
      metadata: {
        name: "Organização local de QA",
        slug: "organizacao-local-de-qa",
        mmRelationship: { status: "unclassified" },
      },
      now: new Date().toISOString(),
    });
    const organizationEditor = await adminWorker.dispatchFetch(
      `https://mm.example.test/admin/clientes/${organization.contentId}`,
      { headers: { "Cf-Access-Jwt-Assertion": await credential() } },
    );
    assert.equal(organizationEditor.status, 200);
    assert.match(await organizationEditor.text(), /Organização local de QA/);
    const organizationPreview = await adminWorker.dispatchFetch(
      `https://mm.example.test/admin/previa-cliente/${organization.contentId}?version=1`,
      { headers: { "Cf-Access-Jwt-Assertion": await credential() } },
    );
    assert.equal(organizationPreview.status, 200);
    assert.match(await organizationPreview.text(), /Prévia privada/);
    assert.equal((await services.organizations.drafts.get(organization.contentId))?.version, 1);
    assert.deepEqual(await services.organizations.publication.events(organization.contentId), []);
    console.log(
      "Organization Admin Worker: authenticated list, draft editor and immutable saved-preview SSR passed",
    );
    const casesAdmin = await adminWorker.dispatchFetch("https://mm.example.test/admin/cases", {
      headers: { "Cf-Access-Jwt-Assertion": await credential() },
    });
    assert.equal(casesAdmin.status, 200);
    assert.match(await casesAdmin.text(), /primeiro case/);
    const caseDraft = await services.cases.drafts.create({
      contentId: "local-case-check",
      metadata: {
        title: "Case local de QA",
        summary: "Persistência e entrega pública verificadas no Worker local.",
        slug: "case-local-de-qa",
        organizationRefs: [{ organizationId: organization.contentId, role: "operation-client" }],
      },
      document: {
        version: 2,
        blocks: [
          {
            type: "paragraph",
            content: [{ type: "text", text: "Narrativa canônica do Case local." }],
          },
        ],
      },
      now: new Date().toISOString(),
    });
    const caseEditor = await adminWorker.dispatchFetch(
      `https://mm.example.test/admin/cases/${caseDraft.contentId}`,
      { headers: { "Cf-Access-Jwt-Assertion": await credential() } },
    );
    assert.equal(caseEditor.status, 200);
    assert.match(await caseEditor.text(), /Case local de QA/);
    const casePreview = await adminWorker.dispatchFetch(
      `https://mm.example.test/admin/previa-case/${caseDraft.contentId}?version=1`,
      { headers: { "Cf-Access-Jwt-Assertion": await credential() } },
    );
    assert.equal(casePreview.status, 200);
    assert.match(await casePreview.text(), /Narrativa canônica do Case local/);
    assert.equal(
      (
        await services.cases.publication.publish(
          caseDraft.contentId,
          caseDraft.version,
          "local-worker-qa",
          new Date().toISOString(),
        )
      ).ok,
      true,
    );
    const publicCase = await adminWorker.dispatchFetch(
      "https://mm.example.test/cases/case-local-de-qa",
    );
    assert.equal(publicCase.status, 200);
    assert.match(await publicCase.text(), /Narrativa canônica do Case local/);
    assert.equal(
      (
        await services.cases.publication.withdraw(
          caseDraft.contentId,
          caseDraft.version,
          "local-worker-qa",
          new Date().toISOString(),
        )
      ).ok,
      true,
    );
    assert.equal(
      (await adminWorker.dispatchFetch("https://mm.example.test/cases/case-local-de-qa")).status,
      404,
    );
    console.log(
      "Case Worker: authenticated list/editor/preview, anonymous immutable detail and withdrawal 404 passed",
    );
    await services.drafts.create({
      contentId: "local-preview-check",
      kind: "editorial",
      metadata: {
        title: "Prévia local salva",
        organizationRefs: [],
        caseIds: [],
        eventIds: [],
        taxonomyRefs: [],
      },
      document: authoringDocument,
      now: new Date().toISOString(),
    });
    const previewUrl = "https://mm.example.test/admin/previa/local-preview-check?version=1";
    const unsignedPreview = await adminWorker.dispatchFetch(previewUrl);
    assert.equal(unsignedPreview.status, 401);
    const preview = await adminWorker.dispatchFetch(previewUrl, {
      headers: { "Cf-Access-Jwt-Assertion": await credential() },
    });
    const previewHtml = await preview.text();
    assert.equal(preview.status, 200);
    assert.match(preview.headers.get("cache-control"), /no-store/);
    assert.match(preview.headers.get("x-robots-tag"), /noindex/);
    assert.match(previewHtml, /<h2>Subtítulo<\/h2>/);
    assert.match(previewHtml, /ainda não foi publicado/);
    assert.equal((await services.drafts.get("local-preview-check")).version, 1);
    assert.deepEqual(await services.publication.listEvents("local-preview-check"), []);
    assert.deepEqual(await services.revisions.list("local-preview-check"), []);
    console.log(
      "Private preview Worker: unsigned denied; saved canonical renderer SSR, no-store/noindex, no revision/publication writes passed",
    );
    const now = new Date().toISOString();
    for (const kind of ["release", "editorial"]) {
      const id = `local-public-${kind}`;
      const document = {
        ...authoringDocument,
        blocks: authoringDocument.blocks.filter((block) => block.type !== "image"),
      };
      await services.drafts.create({
        contentId: id,
        kind,
        now,
        document,
        metadata: {
          title: id,
          summary: "Conteúdo de QA local, nunca enviado ao ambiente remoto.",
          organizationRefs: [],
          caseIds: [],
          eventIds: [],
          taxonomyRefs: [],
        },
      });
      if (kind === "editorial") await services.urls.reserve(id, `/blog/${id}/`, now);
      assert.equal((await services.lifecycle.publish(id, 1, "local-worker-qa", now)).ok, true);
      const canonical = await services.urls.get(id);
      const published = await adminWorker.dispatchFetch(`https://mm.example.test${canonical}`);
      assert.equal(published.status, 200);
      const body = await published.text();
      assert.match(body, /<h2>Subtítulo<\/h2>/);
      assert.match(published.headers.get("cache-control"), /no-store/);
      assert.doesNotMatch(body, /local-worker-qa|cloudflare-access:|article_publication_head/);
      if (process.argv.includes("--staging")) {
        assert.match(published.headers.get("x-robots-tag"), /noindex, nofollow/);
        assert.match(body, /name="robots" content="noindex, nofollow"/);
      }
      const api = await adminWorker.dispatchFetch(
        `https://mm.example.test/api/public-articles?path=${canonical}`,
      );
      assert.equal(api.status, 200);
      assert.deepEqual((await api.json()).document, document);
      const index = await adminWorker.dispatchFetch(
        `https://mm.example.test/${kind === "release" ? "releases" : "blog"}`,
      );
      assert.equal(index.status, 200);
      assert.ok((await index.text()).includes(canonical));
      assert.equal((await services.lifecycle.withdraw(id, 1, "local-worker-qa", now)).ok, true);
      assert.equal(
        (await adminWorker.dispatchFetch(`https://mm.example.test${canonical}`)).status,
        404,
      );
      assert.ok(await services.drafts.get(id));
    }
    console.log(
      "Public Article Worker: Release/Blog SSR + anonymous HTTP reads + listings + renderer + withdrawal 404 passed",
    );
  } finally {
    await adminWorker.dispose();
  }
} else {
  await mkdir(stateDir, { recursive: true });
  const mf = await worker(true, true);
  const portIndex = process.argv.indexOf("--port");
  const hostIndex = process.argv.indexOf("--host");
  const server = await createServer({
    configFile: false,
    root,
    server: {
      host: hostIndex >= 0 ? process.argv[hostIndex + 1] : "127.0.0.1",
      port: portIndex >= 0 ? Number(process.argv[portIndex + 1]) : 4173,
      strictPort: true,
      allowedHosts: ["terminal.local"],
    },
    plugins: [
      {
        name: "local-built-worker-qa",
        configureServer(vite) {
          vite.middlewares.use(async (req, res) => {
            try {
              // Browser tooling has no viewport emulation API. This local-only
              // harness displays the actual Worker page at a 390px layout width.
              if (req.url?.startsWith("/__local_mobile_review.html")) {
                const candidate =
                  new URL(req.url, "http://local.test").searchParams.get("page") ?? "/admin";
                const page =
                  /^(?:\/admin(?:\/clientes(?:\/[a-zA-Z0-9-]+)?|\/previa(?:-cliente)?\/[a-zA-Z0-9-]+\?version=\d+)?|\/(?:releases|blog|clientes)\/[a-z0-9-]+)$/.test(
                    candidate,
                  )
                    ? candidate
                    : "/admin";
                res.setHeader("Content-Type", "text/html; charset=utf-8");
                res.end(
                  `<!doctype html><html lang="pt-BR"><title>Revisão local em 390px</title><style>body{margin:20px;background:#ddd}iframe{width:390px;height:844px;border:1px solid #aaa;background:white}</style><iframe id="mobile-review" title="Admin em 390px" src="${page}"></iframe></html>`,
                );
                return;
              }
              // Fault injection lives only in QA tooling, never in app routes/auth.
              if (req.method === "POST" && existsSync(path.join(stateDir, "fail-save"))) {
                res.statusCode = 503;
                res.end("Local QA simulated connection failure");
                return;
              }
              const headers = new Headers();
              for (const [key, value] of Object.entries(req.headers))
                if (value !== undefined)
                  headers.set(key, Array.isArray(value) ? value.join(", ") : value);
              headers.set("Cf-Access-Jwt-Assertion", await credential());
              const parts = [];
              for await (const part of req) parts.push(part);
              const url = new URL(
                req.url ?? "/",
                `http://${req.headers.host ?? "terminal.local:4173"}`,
              );
              const response = await mf.dispatchFetch(url, {
                method: req.method,
                headers,
                ...(parts.length ? { body: Buffer.concat(parts) } : {}),
              });
              res.statusCode = response.status;
              response.headers.forEach((value, key) => res.setHeader(key, value));
              if (response.body) Readable.fromWeb(response.body).pipe(res);
              else res.end();
            } catch (error) {
              console.error(error);
              res.statusCode = 500;
              res.end("Local Worker QA error");
            }
          });
        },
      },
    ],
  });
  await server.listen();
  server.printUrls();
  async function stop() {
    await server.close();
    await mf.dispose();
    process.exit(0);
  }
  process.once("SIGTERM", stop);
  process.once("SIGINT", stop);
}
