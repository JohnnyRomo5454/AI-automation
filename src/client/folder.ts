/** A client is a folder: `client.json`, `.env`, and `extensions.ts` when it needs code of its own. */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseEnv } from "node:util";
import type { ClientExtensions } from "./assemble.ts";
import { sharedKeys } from "./config.ts";
import type { Env } from "./modules.ts";
import { MODULE_NAMES, type ModuleName } from "./names.ts";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
export const CLIENTS_DIR = join(ROOT, "clients");

export interface ClientFolder {
  path: string;
  config: unknown;
  /** The variables of the machine, then the ones of `.env`. */
  env: Env;
  extensions?: ClientExtensions;
  dataDir: string;
}

export function clientPath(name: string, clientsDir = CLIENTS_DIR): string {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name)) throw new Error(`"${name}" cannot be the name of a client: use lowercase words joined by hyphens`);
  return join(clientsDir, name);
}

export async function readClientFolder(name: string, clientsDir = CLIENTS_DIR): Promise<ClientFolder> {
  const path = clientPath(name, clientsDir);
  const file = join(path, "client.json");
  if (!existsSync(file)) throw new Error(`There is no client "${name}". Create it with: npm run client -- new ${name} --modules lead-capture,follow-up`);
  let config: unknown;
  try {
    config = JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    throw new Error(`${file} is not valid JSON: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
  }
  const envFile = join(path, ".env");
  const own = existsSync(envFile) ? parseEnv(readFileSync(envFile, "utf8")) : {};
  const code = join(path, "extensions.ts");
  const extensions = existsSync(code) ? ((await import(pathToFileURL(code).href)) as { default?: ClientExtensions }).default : undefined;
  // In a container the folder of the client can be read-only.
  const dataDir = process.env.DATA_DIR?.trim() || join(path, "data");
  return { path, config, env: { ...process.env, ...own }, ...(extensions && { extensions }), dataDir };
}

const example = (name: ModuleName): Record<string, unknown> =>
  JSON.parse(readFileSync(join(ROOT, "modulos", name, "config.example.json"), "utf8")) as Record<string, unknown>;

/** The options of the invented business, without the ones that are written once for all the modules. */
export function starterConfig(name: ModuleName): Record<string, unknown> {
  const left = new Set<string>([...sharedKeys(name), "outputDir"]);
  return Object.fromEntries(Object.entries(example(name)).filter(([key]) => !left.has(key)));
}

const EXTENSIONS = `import { defineClient } from "../../src/client/index.ts";

/** What only this client needs. docs/client-guide.md has examples. Delete this file if it stays empty. */
export default defineClient({
  extend: () => ({ hooks: [], jobs: [] }),
});
`;

/** Creates the folder of a client from the examples of its modules. Never writes over one that exists. */
export function createClientFolder(name: string, modules: readonly string[], clientsDir = CLIENTS_DIR): string {
  const path = clientPath(name, clientsDir);
  if (existsSync(path)) throw new Error(`"${name}" already exists`);
  const chosen = modules.map((item) => {
    const known = MODULE_NAMES.find((module) => module === item);
    if (known === undefined) throw new Error(`There is no module "${item}". Choose from: ${MODULE_NAMES.join(", ")}`);
    return known;
  });
  if (chosen.length === 0) throw new Error("Choose at least one module");
  const client = {
    company: "Company name",
    language: "en",
    businessHours: { timezone: "America/Chicago", days: [1, 2, 3, 4, 5], start: "09:00", end: "18:00", holidays: [] },
    channels: ["email"],
    phone: { countryCode: "1", nationalLength: 10 },
    roles: { "manager@company.test": "manager" },
    alertEmails: ["owner@company.test"],
    ...(chosen.includes("deal-to-invoice") && { startDate: new Date().toISOString().slice(0, 10) }),
    testMode: { email: "you@company.test" },
    modules: Object.fromEntries(chosen.map((module) => [module, { config: starterConfig(module) }])),
  };
  mkdirSync(path, { recursive: true });
  writeFileSync(join(path, "client.json"), `${JSON.stringify(client, null, 2)}\n`);
  writeFileSync(join(path, ".env"), readFileSync(join(ROOT, ".env.example"), "utf8"));
  writeFileSync(join(path, "extensions.ts"), EXTENSIONS);
  return path;
}

/** Values of the invented business that nobody changed yet, by where they are. */
export function leftFromExample(value: unknown, path: string[] = []): string[] {
  if (typeof value === "string") return /\bacme\b|\.test\b|\bdemo\b|^Company name$|555-?01\d\d\b/i.test(value) ? [path.join(".")] : [];
  if (Array.isArray(value)) return value.flatMap((item, index) => leftFromExample(item, [...path, String(index)]));
  if (typeof value === "object" && value !== null) return Object.entries(value).flatMap(([key, item]) => [...leftFromExample(key, [...path, key]), ...leftFromExample(item, [...path, key])]);
  return [];
}
