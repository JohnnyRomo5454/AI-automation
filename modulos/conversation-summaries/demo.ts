import { readFile } from "node:fs/promises";
import { color, print, quote, row, section, title } from "../../scripts/lib/terminal.ts";
import { Alerts, createAi, createCrm, createLogger, MockAlertChannel } from "../../src/core/index.ts";
import { ConversationSummaries, type Summary } from "./src/index.ts";

// A demo never touches a real account, whatever the environment says.
const env = { CRM_PROVIDER: "mock", AI_PROVIDER: "mock" };
const now = () => new Date("2026-01-12T16:00:00Z"); // A Monday, 10:00 in Austin.

const quiet = createLogger({ level: "error", sink: () => undefined });
const crm = createCrm({ env, mock: { now, logger: quiet } });
const ai = createAi({ env });
const alerts = new MockAlertChannel();
const config = JSON.parse(await readFile(new URL("./config.example.json", import.meta.url), "utf8")) as unknown;
const service = new ConversationSummaries({ crm, ai, alerts: new Alerts({ channels: [alerts] }), config, logger: quiet, now });

async function lead(firstName: string, ownerId: string) {
  const contact = await crm.createContact({ firstName });
  return (await crm.createLead({ contactId: contact.id, ownerId })).id;
}
const names = new Map((await crm.listUsers()).map((user) => [user.id, user.name]));

function show(result: Summary): void {
  quote(result.summary);
  for (const step of result.nextSteps) row("task", `${step.text} ${color.dim(`· ${step.date ?? "no date"} · ${names.get(step.assigneeId ?? "") ?? "unassigned"}`)}`);
  for (const objection of result.objections) row("objection", color.yellow(objection));
  row("committed", result.committedDate ?? color.dim("no date"));
  row("feeling", result.sentiment === "upset" ? color.red("▲ upset: alert sent, urgent task") : color.green(result.sentiment));
}

title("Conversation summaries demo", "Calls and emails become notes and tasks · mock CRM · mock AI · no accounts, no keys");

section("1 · A sales call ends: transcript in, note and tasks out");
const laura = await lead("Laura", "user_ben");
const call = [
  "Ana: Hi Laura, thanks for your time today.",
  "Laura: The visit was great, but the price is too expensive for me.",
  "Ana: I understand. I will send you a new quote by Friday.",
  "Laura: Perfect, thank you. I will talk to my husband tomorrow.",
].join("\n");
quote(call);
print();
show(await service.process({ id: "call_88", type: "call", target: { type: "lead", id: laura }, text: call }));

section("2 · An email thread from an unhappy customer");
const carlos = await lead("Carlos", "user_carla");
const messages = [
  { from: "Carlos", text: "Llevo dos semanas esperando y nadie contesta. Es inaceptable.\nLlámame mañana por favor." },
  { from: "Carla Ruiz", text: "Hola Carlos, te llamo mañana a primera hora.\n\nEl lun, Carlos escribió:\n> Llevo dos semanas esperando" },
];
for (const message of messages) print(`  ${color.cyan("▌")} ${message.from}: ${message.text.split("\n\n")[0]?.replaceAll("\n", " ")}`);
print();
show(await service.process({ id: "thread_12", type: "email", target: { type: "lead", id: carlos }, messages }));

section("3 · The same call delivered twice");
row("Result", color.dim((await service.process({ id: "call_88", type: "call", target: { type: "lead", id: laura }, text: call })).status));

section("Summary");
row("CRM", `${(await crm.listTasks({ status: "open" })).length} tasks · ${alerts.sent.length} alert to ${alerts.sent[0]?.recipients?.map((id) => names.get(id)).join(" and ") ?? ""}`);
const usage = ai.usage();
row("AI usage", `${usage.calls} calls · ${usage.inputTokens + usage.outputTokens} tokens (estimated) · $0.00 (mock)`);
print();
