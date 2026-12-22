import { readFile } from "node:fs/promises";
import { color, print, quote, row, section, title } from "../../scripts/lib/terminal.ts";
import {
  createAi,
  createCrm,
  createLogger,
  formatMoney,
  INVOICE_FIELDS,
  MockChannel,
  PAYMENT_FIELDS,
} from "../../src/core/index.ts";
import { Collections, renderAging, type TickReport } from "./src/index.ts";

// A demo never touches a real account, whatever the environment says.
const env = { CRM_PROVIDER: "mock", AI_PROVIDER: "mock" };
const DAY = 86_400_000;
let time = Date.parse("2026-01-12T16:00:00Z"); // A Monday, 10:00 in Austin.
const now = () => new Date(time);

const quiet = createLogger({ level: "error", sink: () => undefined });
const crm = createCrm({ env, mock: { now, logger: quiet } });
const ai = createAi({ env });
const email = new MockChannel("email");
const whatsapp = new MockChannel("whatsapp");
const config = JSON.parse(await readFile(new URL("./config.example.json", import.meta.url), "utf8")) as unknown;
const collections = new Collections({ crm, ai, channels: [email, whatsapp], config, logger: quiet, now });

const won = (await crm.listStages()).find((stage) => stage.outcome === "won")?.id ?? "";
const day = (offset: number) => new Date(time + offset * DAY).toISOString();

async function invoice(input: {
  number: string;
  name: [string, string];
  language: "en" | "es";
  total: number;
  currency: string;
  issued: number;
  due: number;
}) {
  const [firstName, lastName] = input.name;
  const contact = await crm.createContact({ firstName, lastName, language: input.language, email: `${firstName.toLowerCase()}@example.test` });
  const deal = await crm.createDeal({
    title: `Roof work ${input.number}`,
    contactId: contact.id,
    amount: input.total,
    currency: input.currency,
    ownerId: "user_ana",
    stageId: won,
    customFields: {
      [INVOICE_FIELDS.number]: input.number,
      [INVOICE_FIELDS.total]: input.total,
      [INVOICE_FIELDS.issuedAt]: day(input.issued),
      [INVOICE_FIELDS.dueAt]: day(input.due),
    },
  });
  return deal.id;
}

const laura = await invoice({ number: "INV-1001", name: ["Laura", "Smith"], language: "en", total: 9309.5, currency: "USD", issued: -12, due: 3 });
await invoice({ number: "INV-1002", name: ["Carlos", "Méndez"], language: "es", total: 52_200, currency: "MXN", issued: -15, due: 0 });
await invoice({ number: "INV-1003", name: ["Emma", "Davis"], language: "en", total: 980, currency: "USD", issued: -22, due: -7 });
await invoice({ number: "INV-1004", name: ["David", "Lee"], language: "en", total: 640, currency: "USD", issued: -30, due: -15 });
await invoice({ number: "INV-0987", name: ["Olivia", "Brown"], language: "en", total: 4200, currency: "USD", issued: -90, due: -75 });

function show(report: TickReport, messages = false): void {
  for (const item of report.sent) {
    row(item.number, `${color.green("✔ sent")} "${item.reminder}" by ${item.channel} ${color.dim(`· ${item.message.subject ?? ""}`)}`);
    if (messages) quote(item.message.body);
  }
  for (const item of report.held) row(item.number, `${color.yellow("● waits for a person")} "${item.reminder}" reminder is written, in a task`);
  for (const item of report.escalated) row(item.number, color.red("▲ task: call this customer"));
  for (const item of report.settled) row(item.number, color.green("✔ paid: reminders stopped"));
  for (const item of report.skipped) row(item.number, color.dim(item.reason === "too_late" ? "no message: too old to start chasing by itself" : `not sent: ${item.reason.replaceAll("_", " ")}`));
}

title("Collections demo", "Overdue invoices followed up · mock CRM · mock AI · no accounts, no keys");

section("1 · Monday: each invoice gets the reminder its age calls for");
const first = await collections.tick();
show({ ...first, sent: first.sent.filter((item) => item.number !== "INV-1002") });
for (const item of first.sent.filter((entry) => entry.number === "INV-1002")) {
  row(item.number, `${color.green("✔ sent")} in Spanish, written by ${color.magenta("✦ AI")}`);
  quote(item.message.body);
}

section("2 · Laura pays. A week later, the others get the next step");
await crm.updateDeal(laura, {
  customFields: { [PAYMENT_FIELDS.status]: "paid", [PAYMENT_FIELDS.amount]: 9309.5, [PAYMENT_FIELDS.paidAt]: day(0) },
});
time += 8 * DAY;
show(await collections.tick());

section("3 · Accounts receivable by age");
const aging = await collections.aging();
print();
for (const line of renderAging(aging).split("\n")) print(`  ${line}`);

section("Summary");
const tasks = await crm.listTasks({ status: "open" });
row("Sent", `${color.green(`${email.sent.length} emails`)} · stops by itself when a payment is recorded`);
row("For people", `${tasks.length} tasks (the last reminder and the calls)`);
row("Oldest", `${aging.invoices[0]?.number ?? ""} · ${formatMoney(aging.invoices[0]?.balance ?? 0, "USD")} · ${aging.invoices[0]?.daysOverdue ?? 0} days`);
const usage = ai.usage();
row("AI usage", `${usage.calls} calls · ${usage.inputTokens + usage.outputTokens} tokens (estimated) · $0.00 (mock)`);
print();
