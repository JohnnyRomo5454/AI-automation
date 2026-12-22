import { readFile } from "node:fs/promises";
import { color, print, quote, row, section, title } from "../../scripts/lib/terminal.ts";
import { Alerts, createAi, createCrm, createLogger, MockAlertChannel, MockChannel } from "../../src/core/index.ts";
import { FollowUp, type TickReport } from "./src/index.ts";

const config = JSON.parse(await readFile(new URL("./config.example.json", import.meta.url), "utf8")) as object;
// A demo never touches a real account, whatever the environment says.
const env = { CRM_PROVIDER: "mock", AI_PROVIDER: "mock" };

// The demo moves this clock by hand to live two weeks in a second.
let time = Date.parse("2026-01-05T15:00:00Z"); // Monday, 9:00 in Chicago
const now = () => new Date(time);

const quiet = createLogger({ level: "error", sink: () => undefined });
const crm = createCrm({ env, mock: { now, logger: quiet } });
const ai = createAi({ env });
const email = new MockChannel("email");
const alertLog = new MockAlertChannel();
const followUp = new FollowUp({
  crm,
  ai,
  channels: [email],
  alerts: new Alerts({ channels: [alertLog], now }),
  config,
  logger: quiet,
  now,
});

const users = await crm.listUsers();
const userName = (id: string): string => users.find((user) => user.id === id)?.name ?? id;

async function newLead(firstName: string, lastName: string, message: string, service: string, ownerId: string) {
  const address = `${firstName.toLowerCase()}@example.test`;
  const contact = await crm.createContact({ firstName, lastName, email: address });
  return crm.createLead({ contactId: contact.id, source: "web_form", service, message, ownerId });
}

const nameOf = async (leadId: string): Promise<string> =>
  (await crm.getContact((await crm.getLead(leadId)).contactId)).firstName;

let shownAlerts = 0;

/** Runs the scheduler at a given moment and shows what happened. */
async function run(iso: string, label: string, show: string[] = []): Promise<TickReport> {
  time = Date.parse(iso);
  const report = await followUp.tick();
  section(label);
  for (const stopped of report.stopped) {
    const reason = {
      replied: "they replied",
      status_changed: "the status changed",
      do_not_contact: "asked not to be contacted",
      finished: "sequence finished",
    }[stopped.reason];
    row("Stopped", `${color.yellow("■")} ${await nameOf(stopped.leadId)}: ${reason}`);
  }
  for (const sent of report.sent) {
    const who = await nameOf(sent.leadId);
    const by = sent.writtenBy === "ai" ? color.magenta("✦ AI") : color.cyan("▤ template");
    row("Sent", `${color.green("✔")} ${who} · message ${sent.step} of ${sent.steps} · ${by}`);
    if (show.includes(who)) {
      if (sent.message.subject) row("Subject", color.bold(sent.message.subject));
      quote(sent.message.body);
    }
  }
  for (const alert of alertLog.sent.slice(shownAlerts)) {
    const mark = alert.level === "critical" ? color.red("🚨 URGENT") : color.yellow("⚠ Alert");
    row("Alert", `${mark} ${alert.message}`);
    row("", color.dim(`to ${(alert.recipients ?? []).map(userName).join(" and ")}`));
  }
  shownAlerts = alertLog.sent.length;
  if (report.failed.length > 0) throw new Error("The demo does not expect failures");
  return report;
}

title("Follow-up demo", "Day 1, 3 and 7 messages + forgotten-lead alerts · mock CRM · mock AI · no keys");

const laura = await newLead("Laura", "Smith", "My roof leaks over the kitchen when it rains.", "Roof repair", "user_ana");
await newLead("Emma", "Jones", "How much is a gutter cleaning?", "Gutter cleaning", "user_ben");
const mark = await newLead("Mark", "Davis", "I want to replace my siding this spring.", "Siding", "user_carla");
section("Monday 9:00 · three leads arrive");
for (const lead of await crm.listLeads()) row("New lead", `${await nameOf(lead.id)} · ${lead.service}`);

// Mark's salesperson calls him right away. The others wait.
time = Date.parse("2026-01-05T16:00:00Z");
await crm.createNote({ target: { type: "lead", id: mark.id }, body: "Called, he wants a visit.", authorId: "user_carla" });

await run("2026-01-05T19:00:00Z", "Monday 13:00 · nobody has touched two leads for 4 hours");
time = Date.parse("2026-01-05T20:00:00Z");
await crm.updateLead(mark.id, { status: "qualified" });
await run("2026-01-06T15:00:00Z", "Tuesday · day 1 (Mark is now 'qualified': no more automatic messages)", ["Laura"]);

time = Date.parse("2026-01-06T17:00:00Z");
await followUp.recordReply(laura.id, { channel: "email", text: "Yes please, Friday morning works for me." });
section("Tuesday 11:00 · Laura answers");
row("Inbound", '"Yes please, Friday morning works for me."');

await run("2026-01-06T23:00:00Z", "Tuesday 17:00 · six hours later, nobody has answered her");

await run("2026-01-08T15:00:00Z", "Thursday · day 3", ["Emma"]);

time = Date.parse("2026-01-09T15:00:00Z");
await crm.updateLead(laura.id, { status: "contacted" });
section("Friday · Ana calls Laura and moves her to 'contacted'");
row("Status", "Laura: new → contacted");
await run("2026-01-12T15:00:00Z", "Next Monday · day 7 for Emma; Laura starts the 'contacted' sequence");
await run("2026-01-14T15:00:00Z", "Wednesday · two days later, Laura has been quiet", ["Laura"]);

section("Summary");
row("Messages", `${color.green(`${email.sent.length} sent`)}, none written by a person`);
row("Alerts", `${alertLog.sent.length} sent to the team`);
const usage = ai.usage();
row("AI usage", `${usage.calls} calls · ${usage.inputTokens + usage.outputTokens} tokens (estimated) · $0.00 (mock)`);
print();
