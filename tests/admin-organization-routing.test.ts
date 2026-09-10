import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";

const source = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("Organization list and editor are distinct reachable Admin routes", () => {
  const listRoute = source("src/routes/admin.clientes.tsx");
  const detailRoute = source("src/routes/admin.clientes_.$contentId.tsx");
  const list = source("src/components/admin/OrganizationList.tsx");
  const tree = source("src/routeTree.gen.ts");

  assert.match(listRoute, /createFileRoute\("\/admin\/clientes"\)/);
  assert.match(detailRoute, /createFileRoute\("\/admin\/clientes_\/\$contentId"\)/);
  assert.ok(existsSync(new URL("../src/routes/admin.clientes_.$contentId.tsx", import.meta.url)));
  assert.ok(!existsSync(new URL("../src/routes/admin.clientes.$contentId.tsx", import.meta.url)));

  const detailStart = tree.indexOf("const AdminClientesContentIdRoute =");
  const detailEnd = tree.indexOf("const AdminConteudosContentIdRoute =", detailStart);
  assert.ok(detailStart >= 0 && detailEnd > detailStart);
  const generatedDetail = tree.slice(detailStart, detailEnd);
  assert.match(generatedDetail, /id: '\/clientes_\/\$contentId'/);
  assert.match(generatedDetail, /path: '\/clientes\/\$contentId'/);
  assert.match(generatedDetail, /getParentRoute: \(\) => AdminRoute/);
  assert.doesNotMatch(generatedDetail, /getParentRoute: \(\) => AdminClientesRoute/);
  assert.match(tree, /'\/admin\/clientes': typeof AdminClientesRoute\n/);
  assert.doesNotMatch(tree, /'\/admin\/clientes': typeof AdminClientesRouteWithChildren/);

  assert.equal(list.match(/to="\/admin\/clientes\/\$contentId"/g)?.length, 1);
  assert.equal(list.match(/to: "\/admin\/clientes\/\$contentId"/g)?.length, 1);

  const articleStart = tree.indexOf("const AdminConteudosContentIdRoute =");
  const articleEnd = tree.indexOf("const AdminPreviaClienteContentIdRoute", articleStart);
  assert.ok(articleStart >= 0 && articleEnd > articleStart);
  assert.match(
    tree.slice(articleStart, articleEnd),
    /path: '\/conteudos\/\$contentId'[\s\S]*getParentRoute: \(\) => AdminRoute/,
  );
});

test("Organization create and open server functions return their completed operations", () => {
  const functions = source("src/admin/organization-functions.ts");
  assert.match(
    functions,
    /createAdminOrganization[\s\S]*return respond\(organizationAdminOperations\.create\(data\)\)/,
  );
  assert.match(
    functions,
    /openAdminOrganization[\s\S]*return respond\(organizationAdminOperations\.open\(data\)\)/,
  );
});
