import { readFile } from "node:fs/promises";
import { color, print, quote, row, section, title } from "../../scripts/lib/terminal.ts";
import { Alerts, createAi, createCrm, createLogger, MockAlertChannel, MockChannel } from "../../src/core/index.ts";
import { Appointments, type TickReport } from "./src/index.ts";

const readJson = async (path: string): Promise<unknown> =>
  JSON.parse(await readFile(new URL(path, import.meta.url), "utf8"));

// A demo never touches a real account, whatever the environment says.
const env = { CRM_PROVIDER: "mock", AI_PROVIDER: "mock" };

// The demo moves this clock by hand to live three days in a second.
let time = Date.parse("2026-01-05T15:00:00Z"); // Monday, 9:00 in Chicago
const now = () => new Date(time);

const quiet = createLogger({ level: "error", sink: () => undefined });
const crm = createCrm({ env, mock: { now, logger: quiet } });
const ai = createAi({ env });
const email = new MockChannel("email");
const alertLog = new MockAlertChannel();
const appointments = new Appointments({
  crm,
  ai,
  channels: [email],
  alerts: new Alerts({ channels: [alertLog], now }),
  config: await readJson("./config.example.json"),
  logger: quiet,
  now,
});

const contactName = async (appointmentId: string): Promise<string> =>
  (await crm.getContact((await crm.getAppointment(appointmentId)).contactId)).firstName;

async function booking(provider: "Cal.com" | "Calendly", fixture: string): Promise<void> {
  const payload = await readJson(`./fixtures/${fixture}.json`);
  const [result] =
    provider === "Cal.com" ? await appointments.handleCalcom(payload) : await appointments.handleCalendly(payload);
  const label = { booked: color.green("✔ Booked"), no_show: color.red("✖ No-show") }[result?.status as "booked"];
  if (!result?.appointmentId || !label) throw new Error(`Unexpected result: ${result?.status}`);
  const appointment = await crm.getAppointment(result.appointmentId);
  const owner = appointment.ownerId ? (await crm.getUser(appointment.ownerId)).name : "-";
  row(provider, `${label} · ${await contactName(appointment.id)} · ${appointment.title} · ${color.dim(owner)}`);
}

async function run(iso: string, heading: string): Promise<TickReport> {
  time = Date.parse(iso);
  const report = await appointments.tick();
  section(heading);
  for (const brief of report.briefs) {
    const owner = brief.ownerId ? (await crm.getUser(brief.ownerId)).name : "-";
    row("Brief", `${color.magenta("✦ AI")} for ${color.bold(owner)}`);
    quote(brief.text);
  }
  for (const reminder of report.reminders) {
    row(
      "Reminder",
      `${color.green("✔")} ${await contactName(reminder.appointmentId)} · ${reminder.hoursBefore} h before · ${reminder.channel}`,
    );
    if (reminder.hoursBefore === 1) quote(reminder.message.body);
  }
  for (const id of report.asked) row("Task", `${color.yellow("?")} "Did ${await contactName(id)} come?" for the salesperson`);
  for (const noShow of report.noShows) {
    const name = await contactName(noShow.appointmentId);
    if (noShow.taskId) row("Task", `${color.red("URGENT")} ${(await crm.getTask(noShow.taskId)).title}`);
    if (noShow.message) {
      row("Message", `${color.green("✔")} ${name} is invited to book again`);
      quote(noShow.message.body);
    }
  }
  if (report.failed.length > 0) throw new Error("The demo does not expect failures");
  return report;
}

title("Appointments demo", "Cal.com + Calendly · reminders · no-shows · mock CRM · mock AI · no keys");

section("Monday 9:00 · two bookings arrive by webhook");
await booking("Cal.com", "calcom-booking-created");
await booking("Calendly", "calendly-invitee-created");

await run("2026-01-06T16:00:00Z", "Tuesday 10:00 · 24 hours before Laura's visit");
await run("2026-01-06T18:00:00Z", "Tuesday 12:00 · 24 hours before Carlos's visit");
await run("2026-01-07T15:00:00Z", "Wednesday 9:00 · one hour before Laura's visit");

time = Date.parse("2026-01-07T17:15:00Z");
section("Wednesday 11:15 · Laura did not come, the salesperson marks it in Cal.com");
await booking("Cal.com", "calcom-no-show");
await run("2026-01-07T17:20:00Z", "Wednesday 11:20 · the next run");

await run("2026-01-07T20:30:00Z", "Wednesday 14:30 · Carlos's visit ended and nobody marked it");

section("Summary");
const all = await crm.listAppointments();
row("Appointments", `${all.length} · ${all.filter((item) => item.status === "no_show").length} no-show`);
row("Messages", `${color.green(`${email.sent.length} sent`)} by email, none written by a person`);
row("Tasks", `${(await crm.listTasks()).length} created`);
const usage = ai.usage();
row("AI usage", `${usage.calls} calls · ${usage.inputTokens + usage.outputTokens} tokens (estimated) · $0.00 (mock)`);
print();
