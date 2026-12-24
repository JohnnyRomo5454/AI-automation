/** npm run site — writes the module pages of docs/site and the rules that the live demo shares with src/core. */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { PAGES, SHARED, browserCode, renderPage, type Language } from "./lib/site.ts";

const site = fileURLToPath(new URL("../docs/site", import.meta.url));
for (const language of Object.keys(PAGES) as Language[]) {
  const path = join(site, PAGES[language].file);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, renderPage(language));
  console.log(`✓ docs/site/${PAGES[language].file}`);
}

for (const { from, to } of SHARED) {
  const path = fileURLToPath(new URL(`../${to}`, import.meta.url));
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, browserCode(from));
  console.log(`✓ ${to}`);
}
