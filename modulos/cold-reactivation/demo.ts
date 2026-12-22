import { readFile } from "node:fs/promises";
import { color, print, quote, row, section, title } from "../../scripts/lib/terminal.ts";
import { Alerts, createAi, createCrm, createLogger, MockAlertChannel, MockChannel, type LeadScore } from "../../src/core/index.ts";
import { ColdReactivation } from "./src/index.ts";

// A demo never touches a real account, whatever the environment says.
const env = { CRM_PROVIDER: "mock", AI_PROVIDER: "mock" };
const DAY = 86_400_000;
const TODAY = Date.parse("2026-01-12T16:00:00Z"); // A Monday, 10:00 in Austin.
let time = TODAY;
const now = () => new Date(time);

const quiet = createLogger({ level: "error", sink: () => undefined });
const crm = createCrm({ env, mock: { now, logger: quiet } });
const ai = createAi({ env });
const email = new MockChannel("email");
const whatsapp = new MockChannel("whatsapp");
const alerts = new MockAlertChannel();
const config = JSON.parse(await readFile(new URL("./config.example.json", import.meta.url), "utf8")) as unknown;
const reactivation = new ColdReactivation({ crm, ai, channels: [email, whatsapp], alerts: new Alerts({ channels: [alerts] }), config, logger: quiet, now });

const names = new Map<string, string>();
async function lead(name: string, days: number, service: string, options: { note?: string; score?: LeadScore; language?: "en" | "es"; doNotContact?: boolean; message?: string } = {}) {
  time = TODAY - days * DAY;
  const contact = await crm.createContact({
    firstName: name,
    email: `${name.toLowerCase()}@example.test`,
    language: options.language ?? "en",
    ...(options.doNotContact && { doNotContact: true }),
  });
  const created = await crm.createLead({ contactId: contact.id, service, ownerId: "user_ana", score: options.score ?? "warm", ...(options.message !== undefined && { message: options.message }) });
  if (options.note !== undefined) await crm.createNote({ target: { type: "lead", id: created.id }, body: options.note, authorId: "user_ana" });
  names.set(created.id, name);
  time = TODAY;
  return created.id;
}

const laura = await lead("Laura", 120, "a roof replacement", { note: "Loved the visit but said it was too expensive for now.", score: "hot" });
await lead("Carlos", 95, "la reparación de goteras", { language: "es", message: "Tengo una gotera. Prefiero hacerlo más adelante." });
await lead("Emma", 150, "new gutters", { note: "She went with another company." });
await lead("David", 80, "a roof inspection");
await lead("Olivia", 200, "solar panels", { doNotContact: true });
await lead("Peter", 20, "a skylight");

const label = (id: string): string => names.get(id) ?? id;

title("Cold reactivation demo", "Old leads get one personal message · mock CRM · mock AI · no accounts, no keys");

section("1 · Who has gone cold (60 days without activity)");
const selection = await reactivation.select();
for (const item of selection.candidates) row(label(item.lead.id), `${color.green("● cold")} ${item.idleDays} days · ${item.lead.service ?? ""}`);
for (const item of selection.excluded) row(label(item.leadId), color.dim(`○ left out: ${item.reason.replaceAll("_", " ")}`));

section("2 · First batch: 3 messages, each answering what stopped them");
const report = await reactivation.tick();
for (const sent of report.sent) {
  const doubt = sent.objection === "none" ? "no past doubt found" : `past doubt: ${sent.objection}`;
  row(label(sent.leadId), `${color.green("✔ sent")} by ${sent.channel} · ${color.magenta("✦ AI")} ${doubt}`);
  quote(sent.message.body);
  print();
}
row("Waiting", `${report.waiting} for the next run (limit: 3 per batch, 5 per day)`);

section("3 · Two days later, Laura answers");
time = TODAY + 2 * DAY;
await reactivation.tick();
print(`  ${color.cyan("▌")} Yes! Can you send me the options?`);
await reactivation.recordReply(laura, { channel: "email", text: "Yes! Can you send me the options?" });
row("CRM", `${label(laura)} is back to ${color.green(`"${(await crm.getLead(laura)).status}"`)}`);
row("Task", (await crm.listTasks({ status: "open" })).map((task) => `${task.title} (${task.priority}, Ana)`).join(" · "));
row("Alert", `${alerts.sent.length} sent to the salesperson`);

section("4 · Response rate");
const metrics = await reactivation.metrics();
row("Sent", String(metrics.sent));
row("Replied", `${metrics.replied} ${color.dim(`(${Math.round(metrics.responseRate * 100)}%)`)}`);
for (const [doubt, numbers] of Object.entries(metrics.byObjection)) row(`· ${doubt}`, `${numbers.replied} of ${numbers.sent} answered`);
const usage = ai.usage();
row("AI usage", `${usage.calls} calls · ${usage.inputTokens + usage.outputTokens} tokens (estimated) · $0.00 (mock)`);
print();
