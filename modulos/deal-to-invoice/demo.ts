import { readFile, rm } from "node:fs/promises";
import { relative } from "node:path";
import { fileURLToPath } from "node:url";
import { color, print, quote, row, section, title } from "../../scripts/lib/terminal.ts";
import { createAi, createCrm, createLogger, MockChannel } from "../../src/core/index.ts";
import { DealToInvoice, formatMoney, type Result } from "./src/index.ts";

// A demo never touches a real account, whatever the environment says.
const env = { CRM_PROVIDER: "mock", AI_PROVIDER: "mock" };
const now = () => new Date("2026-01-12T16:00:00Z");
const outputDir = fileURLToPath(new URL("./output/demo", import.meta.url));
// The demo starts from the first number every time. Only its own folder is cleared.
await rm(outputDir, { recursive: true, force: true });

const quiet = createLogger({ level: "error", sink: () => undefined });
const crm = createCrm({ env, mock: { now, logger: quiet } });
const ai = createAi({ env });
const email = new MockChannel("email");
const example = JSON.parse(await readFile(new URL("./config.example.json", import.meta.url), "utf8")) as Record<string, unknown>;
const create = (config: Record<string, unknown>) =>
  new DealToInvoice({ crm, ai, email, config: { ...example, outputDir, ...config }, logger: quiet, now });

const stages = await crm.listStages();
const stage = (outcome: "open" | "won") => stages.find((item) => item.outcome === outcome)?.id ?? "";

async function deal(input: {
  name: [string, string];
  language: "en" | "es";
  title: string;
  amount: number;
  currency: string;
  notes: string[];
}) {
  const [firstName, lastName] = input.name;
  const contact = await crm.createContact({ firstName, lastName, language: input.language, email: `${firstName.toLowerCase()}@example.test` });
  const created = await crm.createDeal({
    title: input.title,
    contactId: contact.id,
    amount: input.amount,
    currency: input.currency,
    ownerId: "user_ana",
    stageId: stage("open"),
  });
  for (const body of input.notes) await crm.createNote({ target: { type: "deal", id: created.id }, body, authorId: "user_ana" });
  return created.id;
}

async function show(result: Result): Promise<void> {
  if (result.status !== "created" || !result.totals || !result.currency || !result.file || !result.email) {
    throw new Error(`Unexpected result: ${result.status} ${result.reason ?? ""}`);
  }
  const language = result.document?.meta[0]?.[0] === "Número" ? "es" : "en";
  row("Document", `${color.bold(`${result.document?.title ?? ""} ${result.number ?? ""}`)} · ${formatMoney(result.totals.total, result.currency, language)}`);
  row("Totals", color.dim((result.document?.totals ?? []).map(([label, value]) => `${label} ${value}`).join(" · ")));
  if (result.document?.scope) row("Scope", `${color.magenta("✦ AI")} ${result.document.scope.text}`);
  if (result.suggestedScope) row("Suggested", `${color.magenta("✦ AI")} ${result.suggestedScope} ${color.dim("(in the task, not on the PDF)")}`);
  row("PDF", color.cyan(relative(process.cwd(), result.file)));
  if (result.sent) {
    row("Email", `${color.green("✔ sent")} · ${result.email.subject}`);
    quote(result.email.body);
  } else {
    row("Email", color.yellow("● not sent: a task was created for the salesperson"));
    row("", color.dim(result.held ?? ""));
  }
}

title("Deal to invoice demo", "Deal won → PDF + email · mock CRM · mock AI · no accounts, no keys");

const laura = await deal({
  name: ["Laura", "Smith"],
  language: "en",
  title: "Roof replacement, 742 Demo Street",
  amount: 8600,
  currency: "USD",
  notes: [
    "Scope: Replace the shingle roof with new underlayment. Haul away the old material. Includes a 2-day cleanup.",
    "Internal: they got a cheaper quote elsewhere, do not go below this price.",
  ],
});
const david = await deal({
  name: ["David", "Lee"],
  language: "en",
  title: "Gutter repair",
  amount: 640,
  currency: "USD",
  notes: ["Wants it done before the rains. Pays late sometimes."],
});

const stop = create({}).start((result) => void (last = result));
let last: Result | undefined;

section("1 · Laura's deal moves to Won in the CRM");
await crm.updateDeal(laura, { stageId: stage("won") });
if (last) await show(last);

section("2 · Only internal notes: a person looks before it goes out");
last = undefined;
await crm.updateDeal(david, { stageId: stage("won") });
if (last) await show(last);
stop();

await crm.createNote({
  target: { type: "deal", id: david },
  body: "Scope: Repair and reseal the back gutter, including two new downspout joints.",
  authorId: "user_ana",
});
const manual = create({});
const rebuilt = await manual.rebuild(david);
await manual.send(david, "user_ana");
row("Then", `Ana writes "Scope: …", the same ${rebuilt.number ?? ""} is made again and ${color.green("✔ she sends it")}`);
if (rebuilt.document?.scope) row("Scope", rebuilt.document.scope.text);

section("3 · Same module, settings of a business in Mexico: a contract with IVA");
const mexico = create({ documentType: "contract", taxes: [{ name: "IVA", rate: 16 }], timezone: "America/Mexico_City" });
const carlos = await deal({
  name: ["Carlos", "Méndez"],
  language: "es",
  title: "Impermeabilización de azotea",
  amount: 45_000,
  currency: "MXN",
  notes: ["Alcance: Retirar el impermeabilizante anterior, reparar grietas y aplicar sistema nuevo en la azotea."],
});
await crm.updateDeal(carlos, { stageId: stage("won") });
await show(await mexico.handleDeal(carlos));

section("Summary");
row("Documents", "3 PDFs in modulos/deal-to-invoice/output/demo/ — open them");
row("Emails", `${color.green(`${email.sent.length} sent`)} with the PDF attached`);
row("Tasks", `${(await crm.listTasks({ status: "open" })).length} for a person to check`);
const usage = ai.usage();
row("AI usage", `${usage.calls} calls · ${usage.inputTokens + usage.outputTokens} tokens (estimated) · $0.00 (mock)`);
print();
