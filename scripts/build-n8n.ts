import { readdirSync, existsSync, writeFileSync } from "node:fs";
import type { N8nWorkflow } from "../src/core/n8n/index.js";

/** Writes modulos/<name>/n8n/workflow.json from modulos/<name>/n8n/workflow.ts. */
const root = new URL("../modulos/", import.meta.url);
for (const name of readdirSync(root).sort()) {
  const source = new URL(`${name}/n8n/workflow.ts`, root);
  if (!existsSync(source)) continue;
  const module = (await import(source.href)) as { default: N8nWorkflow };
  writeFileSync(new URL(`${name}/n8n/workflow.json`, root), `${JSON.stringify(module.default, null, 2)}\n`);
  console.log(`✔ ${name}`);
}
