import { readFile } from "node:fs/promises";
import { color, print, row, section, title } from "../../scripts/lib/terminal.ts";
import {
  Alerts,
  createAi,
  createCrm,
  createLogger,
  INVOICE_FIELDS,
  MockAlertChannel,
  PAYMENT_FIELDS,
} from "../../src/core/index.ts";
import { PaymentVerification, type Receipt, type Verification } from "./src/index.ts";

const fixture = (name: string) => readFile(new URL(`./fixtures/${name}`, import.meta.url));
const picture = async (name: string): Promise<Receipt> => ({
  image: { mediaType: "image/png", base64: (await fixture(name)).toString("base64") },
});

// A demo never touches a real account, whatever the environment says.
const env = { CRM_PROVIDER: "mock", AI_PROVIDER: "mock" };
const now = () => new Date("2026-01-12T16:00:00Z");

const quiet = createLogger({ level: "error", sink: () => undefined });
const crm = createCrm({ env, mock: { now, logger: quiet } });
const ai = createAi({ env });
const alertLog = new MockAlertChannel();
const payments = new PaymentVerification({
  crm,
  ai,
  alerts: new Alerts({ channels: [alertLog], now }),
  config: JSON.parse((await readFile(new URL("./config.example.json", import.meta.url))).toString()) as unknown,
  logger: quiet,
  now,
});

const won = (await crm.listStages()).find((stage) => stage.outcome === "won");

async function invoice(number: string, firstName: string, lastName: string, total: number, currency: string) {
  const contact = await crm.createContact({ firstName, lastName, email: `${firstName.toLowerCase()}@example.test` });
  const deal = await crm.createDeal({
    title: `Roof for ${firstName} ${lastName}`,
    contactId: contact.id,
    amount: total,
    currency,
    ownerId: "user_ana",
    stageId: won?.id,
    customFields: { [INVOICE_FIELDS.number]: number, [INVOICE_FIELDS.total]: total, [INVOICE_FIELDS.issuedAt]: "2026-01-06T15:00:00.000Z" },
  });
  return { dealId: deal.id, contactId: contact.id, label: `${number} · ${firstName} ${lastName} · ${total.toLocaleString("en-US")} ${currency}` };
}

const laura = await invoice("INV-1001", "Laura", "Smith", 1250, "USD");
const carlos = await invoice("INV-1002", "Carlos", "Méndez", 18_500, "MXN");
const emma = await invoice("INV-1003", "Emma", "Davis", 980, "USD");
const daniel = await invoice("INV-1004", "Daniel", "Vega", 8600, "USD");

const BADGE = {
  approved: color.green("✔ APPROVED"),
  review: color.yellow("● HUMAN REVIEW"),
  rejected: color.red("✖ REJECTED"),
};

async function check(heading: string, target: typeof laura, how: string, receipt: Receipt): Promise<Verification> {
  section(heading);
  row("Invoice", target.label);
  row("Receipt", color.dim(how));
  const result = await payments.verify({ receipt, dealId: target.dealId });
  const { data } = result;
  row("AI read", `${color.magenta("✦")} ${data.amount ?? "?"} ${data.currency ?? ""} · ${data.date ?? "?"} · ${data.reference ?? "?"}`);
  row("", `${data.holder ?? "?"} → ${data.beneficiary ?? "?"}`);
  row("Rules", `${BADGE[result.decision]}${result.suspicious ? color.red("  ⚠ team alerted") : ""}`);
  for (const reason of result.reasons) row("", `- ${reason.message}`);
  return result;
}

title("Payment verification demo", "The AI reads, fixed rules decide · mock CRM · mock AI · no keys");

await check("1 · A picture that matches", laura, "fixtures/receipt-laura.png", await picture("receipt-laura.png"));
await check("2 · Pasted text, paid short", carlos, "fixtures/receipt-carlos.txt", {
  text: (await fixture("receipt-carlos.txt")).toString(),
});
await check("3 · The first receipt again, for another invoice", emma, "fixtures/receipt-laura.png", await picture("receipt-laura.png"));
await check("4 · Money sent to someone else", emma, "fixtures/receipt-wrong-account.png", await picture("receipt-wrong-account.png"));
await check("5 · All correct, but a large amount", daniel, "fixtures/receipt-daniel.png", await picture("receipt-daniel.png"));

section("Later · the manager sees the money in the bank and approves number 5");
await payments.approve(daniel.dealId, "user_maria");
row("INV-1004", color.green("✔ paid, approved by Maria Gomez"));

section("Summary");
for (const target of [laura, carlos, emma, daniel]) {
  const status = (await crm.getDeal(target.dealId)).customFields[PAYMENT_FIELDS.status];
  const shown = status === "paid" ? color.green("paid") : status === "review" ? color.yellow("in review") : color.dim("still pending");
  row(target.label.split(" · ")[0] ?? "", shown);
}
row("Alerts", `${alertLog.sent.length} sent to the salesperson and the manager`);
row("Tasks", `${(await crm.listTasks({ status: "open" })).length} open for a person to check`);
const usage = ai.usage();
row("AI usage", `${usage.calls} calls · ${usage.inputTokens + usage.outputTokens} tokens (estimated) · $0.00 (mock)`);
print();
