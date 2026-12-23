/** npm run validate:n8n — checks the n8n workflow of every module. Exits with 1 on any problem. */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { validateWorkflow } from "./lib/n8n.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
const modules = readdirSync(join(root, "modulos"), { withFileTypes: true }).filter((entry) => entry.isDirectory());

let failed = 0;
let checked = 0;
for (const { name } of modules) {
  const folder = join(root, "modulos", name, "n8n");
  const files = existsSync(folder) ? readdirSync(folder).filter((file) => file.endsWith(".json")) : [];
  if (files.length === 0) {
    console.log(`✗ ${name}: no n8n workflow`);
    failed += 1;
  }
  for (const file of files) {
    const path = join(folder, file);
    const problems = validateWorkflow(readFileSync(path, "utf8"));
    checked += 1;
    if (problems.length > 0) failed += 1;
    console.log(`${problems.length === 0 ? "✓" : "✗"} ${relative(root, path)}`);
    for (const problem of problems) console.log(`    - ${problem}`);
  }
}

console.log(failed === 0 ? `\n${checked} workflows are valid.` : `\n${failed} with problems.`);
process.exitCode = failed === 0 ? 0 : 1;
