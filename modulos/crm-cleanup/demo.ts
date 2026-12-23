import { readFile } from "node:fs/promises";
import { color, print, row, section, title } from "../../scripts/lib/terminal.ts";
import { createAi, createCrm, createLogger, type Contact } from "../../src/core/index.ts";
import { CrmCleanup } from "./src/index.ts";

// A demo never touches a real account, whatever the environment says.
const env = { CRM_PROVIDER: "mock", AI_PROVIDER: "mock" };
const quiet = createLogger({ level: "error", sink: () => undefined });
const at = (day: number) => `2025-11-${String(day).padStart(2, "0")}T15:00:00.000Z`;

/** Seeded as it is: this is how a CRM looks after two years of forms, imports and typing in a hurry. */
let next = 0;
const contact = (firstName: string, extra: Partial<Contact> = {}): Contact => {
  next += 1;
  return { id: `contact_${next}`, firstName, doNotContact: false, tags: [], customFields: {}, createdAt: at(next), updatedAt: at(next), ...extra };
};
const contacts = [
  contact("LAURA", { lastName: "SMITH", email: " Laura.Smith@Example.test ", phone: "(512) 555-0101", ownerId: "user_ana", language: "en" }),
  contact("laura", { lastName: "smith", email: "laura.smith@example.test", company: "Smith Family Homes" }),
  contact("Michael", { lastName: "Johnson", phone: "512-555-0120", language: "en" }),
  contact("Michael", { lastName: "Jonhson", email: "mjohnson@example.test", language: "en" }),
  contact("Sofia", { email: "sofia.reyes@blue-peak.test" }),
  contact("carlos", { lastName: "méndez", phone: "512 555 0133", email: "carlos@freemail.test", ownerId: "user_ben" }),
  contact("Peter", { lastName: "Brown", phone: "+1 512 555 0144", language: "en" }),
  contact("Nancy", { lastName: "Brown", phone: "5125550144", language: "en", doNotContact: true }),
  contact("Kevin", { lastName: "Park", email: "kevin@freemial.test", phone: "555-19", language: "en" }),
];

const crm = createCrm({ env, mock: { seed: { contacts }, logger: quiet } });
const ai = createAi({ env });
await crm.createLead({ contactId: "contact_6", source: "web_form", message: "Hola, necesito una cotización para mi techo.\nEmpresa: Ferretería Méndez" });
const won = (await crm.listStages()).find((stage) => stage.outcome === "won")?.id ?? "";
await crm.createDeal({ title: "Roof repair", contactId: "contact_1", amount: 4200, currency: "USD", stageId: won });

const config = JSON.parse(await readFile(new URL("./config.example.json", import.meta.url), "utf8")) as unknown;
const cleanup = new CrmCleanup({ crm, ai, config, logger: quiet });

title("CRM cleanup demo", "Duplicates, phones and missing fields · mock CRM · mock AI · no accounts, no keys");

section("1 · Dry run: what would change. Nothing is written");
const plan = await cleanup.plan();
for (const change of plan.changes.filter((item) => item.kind === "format")) {
  row("format", `${change.name} · ${change.field} ${color.dim(`"${change.from ?? ""}"`)} → ${color.green(change.to)}`);
}
print();
for (const change of plan.changes.filter((item) => item.kind === "suggestion")) {
  const mark = change.source === "ai" ? color.magenta("✦ AI") : color.cyan("rule");
  row("suggestion", `${change.name} · ${change.field} → ${color.yellow(change.to)} ${mark} ${color.dim(`· ${change.reason}`)}`);
}
print();
for (const group of plan.duplicates) {
  const people = group.contactIds.map((id) => plan.names[id] ?? id).join(color.dim(" + "));
  row(group.id, `${group.confidence === "strong" ? color.green("● merge") : color.yellow("● ask  ")} ${people} ${color.dim(`· ${group.reason}`)}`);
}
print();
for (const issue of plan.issues) row("by hand", color.red(`${issue.name} · ${issue.field} "${issue.value}": ${issue.problem}`));
const untouched = await crm.getContact("contact_1");
row("CRM now", color.dim(`still "${untouched.firstName} ${untouched.lastName ?? ""}" · ${untouched.phone ?? ""}`));

section("2 · The owner reads it and confirms: format, suggestions and one doubtful pair");
const michael = plan.duplicates.find((group) => group.matchedOn.includes("name") && group.confidence === "review");
const report = await cleanup.apply(plan, { confirm: true, suggestions: true, merge: michael ? [michael.id] : [] });
row("Changed", `${color.green(`${report.applied.length} fields`)} · each old value is kept in a note`);
row("Merged", `${color.green(`${report.merged.length} duplicates`)} · opt-outs go to every copy`);
const laura = await crm.getContact("contact_1");
row("Laura", `${laura.firstName} ${laura.lastName ?? ""} · ${laura.phone ?? ""} · ${laura.email ?? ""} · ${laura.company ?? ""}`);
row("Not asked", color.dim("Peter and Nancy Brown share a phone: left as two people"));
row("Tasks", (await crm.listTasks({ status: "open" })).map((task) => task.title).join(" · "));

section("3 · Running it again");
const again = await cleanup.plan();
row("Result", `${again.changes.length} changes · ${again.duplicates.filter((group) => group.confidence === "strong").length} duplicates to merge`);
const usage = ai.usage();
row("AI usage", `${usage.calls} calls · ${usage.inputTokens + usage.outputTokens} tokens (estimated) · $0.00 (mock)`);
print();
