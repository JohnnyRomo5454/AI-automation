import { mkdir, readFile, writeFile } from "node:fs/promises";
import { relative } from "node:path";
import { fileURLToPath } from "node:url";
import { color, print, quote, row, section, title } from "../../scripts/lib/terminal.ts";
import { Alerts, createAi, createCrm, createLogger, formatMoney, MockAlertChannel } from "../../src/core/index.ts";
import { entriesCsv, parseConfig, StaffHours, summaryCsv, summaryPdf } from "./src/index.ts";

// A demo never touches a real account, whatever the environment says.
const env = { CRM_PROVIDER: "mock", AI_PROVIDER: "mock" };
const DAY = 86_400_000;
let time = Date.parse("2026-01-12T23:00:00Z"); // A Monday, 5:00 PM in Austin.
const now = () => new Date(time);

const quiet = createLogger({ level: "error", sink: () => undefined });
const crm = createCrm({ env, mock: { now, logger: quiet } });
const ai = createAi({ env });
const alertLog = new MockAlertChannel();
const config = JSON.parse(await readFile(new URL("./config.example.json", import.meta.url), "utf8")) as unknown;
const staff = new StaffHours({ crm, ai, alerts: new Alerts({ channels: [alertLog], now }), config, logger: quiet, now });

const won = (await crm.listStages()).find((stage) => stage.outcome === "won")?.id ?? "";
for (const jobTitle of ["Roof replacement, Main St", "Gutter repair, Oak Avenue"]) {
  const contact = await crm.createContact({ firstName: "Demo", lastName: "Customer" });
  await crm.createDeal({ title: jobTitle, contactId: contact.id, amount: 1000, currency: "USD", stageId: won });
}

async function message(name: string, from: string, text: string): Promise<void> {
  const result = await staff.handleMessage({ from, text });
  row(name, color.bold(`“${text}”`));
  quote(result.reply ?? "");
}

const DIEGO = "+15125550141";
const MIKE = "+15125550142";
const SOFIA = "+15125550143";

title("Staff hours demo", "Messages to hours to pay · mock CRM · mock AI · no accounts, no keys");

section("1 · Workers just write. Nothing counts until they say yes");
await message("Diego", DIEGO, "hoy trabajé 8h en la obra de Main St");
await message("Diego", DIEGO, "sí");
await message("Mike", MIKE, "6h on Main St and 2.5 hours on Oak Avenue");
await message("Mike", MIKE, "yes");
await message("Sofía", SOFIA, "8 horas hoy");

section("2 · The rest of the week");
const quietly = async (from: string, text: string) => {
  await staff.handleMessage({ from, text });
  await staff.handleMessage({ from, text: "yes" });
};
for (let day = 1; day <= 4; day += 1) {
  time += DAY;
  await quietly(DIEGO, "10h Main St");
  await quietly(MIKE, "8h Oak Avenue");
  if (day !== 3) await quietly(SOFIA, "8h Main St");
}
row("Tue-Fri", color.dim("Diego 10 h a day, Mike 8 h a day, Sofía misses Thursday"));

section("3 · Saturday: what needs a look");
time += DAY;
for (const alert of await staff.check("2026-01-15")) row("Alert", color.yellow(alert.message));
await staff.log({ employeeId: "sofia", hours: 8, project: "Main St", date: "2026-01-15" });
row("Fixed", `the manager adds Sofía's Thursday with the form ${color.green("✔")}`);

section("4 · Pay of the week");
const summary = await staff.summary("weekly", "2026-01-16");
for (const item of summary.employees) {
  const extra = item.overtime > 0 ? color.yellow(` + ${item.overtime} h overtime`) : "";
  const pending = item.pending > 0 ? color.dim(` (${item.pending} h not confirmed, not paid)`) : "";
  row(item.name, `${item.regular} h${extra} → ${color.bold(formatMoney(item.pay, summary.currency))}${pending}`);
}
row("Total", color.bold(formatMoney(summary.totals.pay, summary.currency)));

const outputDir = fileURLToPath(new URL("./output", import.meta.url));
await mkdir(outputDir, { recursive: true });
const names = new Map(parseConfig(config).employees.map((item) => [item.id, item.name]));
const files: [string, string | Buffer][] = [
  ["hours-summary.csv", summaryCsv(summary)],
  ["hours-detail.csv", entriesCsv(await staff.entries(summary.period.from, summary.period.to), names)],
  ["hours-summary.pdf", await summaryPdf(summary, "Acme Roofing LLC", now())],
];
for (const [name, content] of files) {
  await writeFile(`${outputDir}/${name}`, content);
  row("File", color.cyan(relative(process.cwd(), `${outputDir}/${name}`)));
}
const usage = ai.usage();
row("AI usage", `${usage.calls} calls · ${usage.inputTokens + usage.outputTokens} tokens (estimated) · $0.00 (mock)`);
print();
