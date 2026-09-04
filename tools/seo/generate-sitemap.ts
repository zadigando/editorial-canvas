import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { buildSitemapXml } from "../../src/seo/sitemap.ts";

// Deterministic projection of src/seo/sitemap.ts onto public/sitemap.xml.
// Re-run this whenever SITE_ROUTES changes; tests/seo-sitemap.test.ts fails
// the suite if the checked-in file and the module ever drift apart.
const output = resolve(import.meta.dirname, "../../public/sitemap.xml");
await writeFile(output, buildSitemapXml());
console.log(`Wrote ${output}`);
