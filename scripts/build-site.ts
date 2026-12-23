/** npm run site — writes the portfolio pages of docs/site from scripts/lib/site.ts. */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { GROUPS, PAGES, UPWORK_LINK, VIDEOS, renderPage, type Language } from "./lib/site.ts";

const site = fileURLToPath(new URL("../docs/site", import.meta.url));
for (const language of Object.keys(PAGES) as Language[]) {
  const path = join(site, PAGES[language].file);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, renderPage(language));
  console.log(`✓ docs/site/${PAGES[language].file}`);
}

const modules = GROUPS.flatMap((group) => group.modules);
const missing = modules.filter((module) => !VIDEOS[module.slug]);
if (UPWORK_LINK === "[UPWORK_LINK]") console.log("! UPWORK_LINK is not set: the Upwork buttons lead nowhere yet (scripts/lib/site.ts)");
if (missing.length > 0) console.log(`! ${missing.length} of ${modules.length} videos are not set`);
