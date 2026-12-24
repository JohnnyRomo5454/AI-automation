/** npm run client -- new|check|start <name>. The guide is docs/client-guide.md. */
import { mkdirSync, readdirSync } from "node:fs";
import { parseArgs } from "node:util";
import { createLogger, MockAi, MockAlertChannel, MockChannel, MockCrm, type OutgoingMessage } from "../src/core/index.ts";
import { assembleClient, CLIENTS_DIR, createClientFolder, enabledModules, leftFromExample, MODULE_NAMES, readClientFolder, type ClientApp } from "../src/client/index.ts";
import { color, print, row, section } from "./lib/terminal.ts";

const HELP = `npm run client -- <command>

  list                                 The clients and the modules
  new <name> --modules a,b,c           Creates clients/<name> from the examples
  check <name> [--connect]             Reads its settings and keys. With --connect, also reads the CRM (writes nothing)
  start <name> [--port 3000]           Starts its webhooks and its schedule
  start <name> --demo                  The same, with invented CRM, AI and messages: no keys`;

/** Every message is shown instead of sent. */
class PrintedChannel extends MockChannel {
  override async send(message: OutgoingMessage) {
    const receipt = await super.send(message);
    print(`\n${color.cyan(`✉ ${this.name} to ${message.to}`)}${message.subject ? ` · ${message.subject}` : ""}\n${message.body}\n`);
    return receipt;
  }
}

async function load(name: string, demo: boolean): Promise<ClientApp> {
  const folder = await readClientFolder(name);
  if (!demo) {
    mkdirSync(folder.dataDir, { recursive: true });
    return assembleClient(folder);
  }
  const logger = createLogger({ scope: "demo", level: "warn" });
  const config = { ...(folder.config as object), testMode: undefined };
  return assembleClient({
    config,
    // No key of the machine is used: a demo never touches a real account.
    env: { HOOK_TOKEN: "demo-token-for-this-computer", WHATSAPP_APP_SECRET: "demo-app-secret", WHATSAPP_VERIFY_TOKEN: "demo-verify-token" },
    logger,
    extensions: {
      ...folder.extensions,
      adapters: () => ({ crm: new MockCrm({ logger }), ai: new MockAi(), email: new PrintedChannel("email"), whatsapp: new PrintedChannel("whatsapp"), alerts: [new MockAlertChannel()] }),
    },
  });
}

function describe(app: ClientApp): void {
  section(app.client.company);
  row("Modules", enabledModules(app.client).join(", "));
  row("CRM and AI", `${app.crm.provider} · ${app.ai.provider}`);
  if (app.client.testMode) row("Test mode", color.yellow("customers get nothing: messages go to your test addresses"));
  section("Webhooks");
  for (const { method, path, about, auth } of app.hooks) row(`${method} ${path}`, `${about} ${color.dim(auth === "token" ? "(token)" : "(signed)")}`);
  section("Schedule");
  for (const { name, schedule } of app.jobs) {
    const days = "days" in schedule && schedule.days ? ` on ${schedule.days.map((day) => ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][day]).join(", ")}` : "";
    row(name, "everyMinutes" in schedule ? `every ${schedule.everyMinutes} min` : `at ${schedule.at}${days}`);
  }
}

async function check(name: string, connect: boolean): Promise<void> {
  const folder = await readClientFolder(name);
  const app = await load(name, false);
  describe(app);
  const left = leftFromExample(folder.config);
  if (left.length > 0) {
    section("Still with the values of the example");
    for (const path of left) row(color.yellow("change"), path);
  }
  if (app.crm.provider === "mock") row(color.yellow("Note"), "CRM_PROVIDER is mock: the records live in memory and are lost when it stops");
  if (app.ai.provider === "mock") row(color.yellow("Note"), "AI_PROVIDER is mock: fixed rules for the demos, not a real model");
  if (connect) {
    section(`Reading ${app.crm.provider}`);
    const [users, stages] = await Promise.all([app.crm.listUsers({ active: true }), app.crm.listStages()]);
    row("People", users.map((user) => `${user.name} (${user.role})`).join(", ") || color.yellow("none"));
    row("Stages", stages.map((stage) => `${stage.name}${stage.outcome === "open" ? "" : ` [${stage.outcome}]`}`).join(" → ") || color.yellow("none"));
    if (!users.some((user) => user.role === "manager" || user.role === "admin")) row(color.yellow("Note"), "Nobody is a manager: add their email to `roles`, or escalations reach nobody");
    if (!stages.some((stage) => stage.outcome === "won")) row(color.yellow("Note"), "No stage counts as won: invoices and reviews need one");
  }
  await app.stop();
  print();
  print(left.length > 0 ? color.yellow("The settings are valid, and some values are still invented.") : color.green("✔ Ready to start."));
}

async function start(name: string, port: number, demo: boolean): Promise<void> {
  const app = await load(name, demo);
  describe(app);
  const listening = await app.start(port);
  print();
  print(color.green(`✔ Listening on http://localhost:${listening.port}`));
  if (demo) {
    print(color.dim("Try a form:"));
    print(`curl -X POST http://localhost:${listening.port}/hooks/forms -H "x-hook-token: demo-token-for-this-computer" -H "content-type: application/json" -d '{"name":"Laura Smith","email":"laura@example.test","message":"My roof is leaking, please call me today"}'`);
  }
  const end = (): void => {
    print("Finishing what is running…");
    void app.stop().then(() => process.exit(0));
  };
  process.once("SIGINT", end);
  process.once("SIGTERM", end);
}

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: { modules: { type: "string" }, port: { type: "string" }, connect: { type: "boolean" }, demo: { type: "boolean" } },
});
const [command, name = ""] = positionals;
try {
  if (command === "list") {
    row("Clients", readdirSync(CLIENTS_DIR, { withFileTypes: true }).filter((item) => item.isDirectory()).map((item) => item.name).join(", "));
    row("Modules", MODULE_NAMES.join(", "));
  } else if (command === "new" && name) {
    const path = createClientFolder(name, (values.modules ?? "").split(",").map((item) => item.trim()).filter(Boolean));
    print(`${color.green("✔")} Created ${path}`);
    print(`Now edit client.json and .env, and run: npm run client -- check ${name}`);
  } else if (command === "check" && name) await check(name, values.connect ?? false);
  else if (command === "start" && name) await start(name, Number(values.port ?? process.env.PORT ?? 3000), values.demo ?? false);
  else {
    print(HELP);
    process.exitCode = command === undefined ? 0 : 1;
  }
} catch (error) {
  print(color.red(error instanceof Error ? error.message : String(error)));
  process.exitCode = 1;
}
