import { readFile } from "node:fs/promises";
import { color, print, quote, row, section, title } from "../../scripts/lib/terminal.ts";
import { Alerts, createAi, createCrm, createLogger, MockAlertChannel, MockChannel } from "../../src/core/index.ts";
import { LeadCapture } from "../lead-capture/src/index.ts";
import { InstantReply, type ReplyResult } from "./src/index.ts";

const example = JSON.parse(await readFile(new URL("./config.example.json", import.meta.url), "utf8")) as object;
// A demo never touches a real account, whatever the environment says.
const env = { CRM_PROVIDER: "mock", AI_PROVIDER: "mock" };

// A clock that starts on the day we want and then runs in real time, so reply times are really measured.
let base = 0;
let started = performance.now();
const goTo = (iso: string): void => {
  base = Date.parse(iso);
  started = performance.now();
};
const now = () => new Date(base + performance.now() - started);
goTo("2026-01-05T16:00:00Z"); // Monday, 10:00 in Chicago

const quiet = createLogger({ level: "error", sink: () => undefined });
const crm = createCrm({ env, mock: { now, logger: quiet } });
const ai = createAi({ env });
const email = new MockChannel("email");
const whatsapp = new MockChannel("whatsapp");
const alertLog = new MockAlertChannel();
const results: ReplyResult[] = [];

const capture = new LeadCapture({ crm, ai, logger: quiet, now });
const replies = new InstantReply({
  crm,
  ai,
  channels: [email, whatsapp],
  // This business's web form asks for consent to WhatsApp messages.
  config: { ...example, whatsapp: { optInSources: ["web_form"] } },
  alerts: new Alerts({ channels: [alertLog], now }),
  logger: quiet,
  now,
  onResult: (result) => results.push(result),
});
replies.start();

const WRITTEN = {
  ai: color.magenta("✦ AI draft"),
  template: color.yellow("▤ Fixed template"),
  whatsapp_template: color.cyan("▤ Approved WhatsApp template"),
};
const SKIPPED: Record<string, string> = {
  do_not_contact: "This contact asked not to be contacted",
  cooldown: "Already answered today",
};

async function arrives(heading: string, incoming: string, form: Record<string, string>): Promise<void> {
  section(heading);
  row("Incoming", incoming);
  const before = results.length;
  await capture.captureWebForm(form);
  await replies.onIdle();
  const result = results[before];
  if (!result) throw new Error("The demo expected a reply result");

  if (result.status === "skipped") {
    row("Reply", `${color.red("✖ Not sent")} ${color.dim(SKIPPED[result.reason] ?? result.reason)}`);
    return;
  }
  if (result.status === "failed") throw result.error;
  const speed = result.seconds < 1 ? "in under 1 s" : `in ${result.seconds} s`;
  row("Reply", `${color.green("✔ Sent")} by ${color.bold(result.channel)} to ${result.message.to} ${color.green(speed)}`);
  row("Written by", WRITTEN[result.writtenBy]);
  row("Language", `${result.language === "es" ? "Spanish" : "English"}${result.afterHours ? " · out of hours" : ""}`);
  if (result.aiProblem) row("Guard", color.yellow(`AI not used: ${result.aiProblem}`));
  if (result.message.subject) row("Subject", color.bold(result.message.subject));
  quote(result.message.body);
}

title("Instant reply demo", "Every new lead gets an answer in seconds · mock CRM · mock AI · mock channels");

await arrives("1. Monday 10:00 · a customer writes from your website", "Laura Smith · email", {
  name: "Laura Smith",
  email: "laura@example.test",
  service: "Roof repair",
  message: "My roof is leaking and I need help. Please call me today.",
});

await arrives("2. A customer in Spanish who only left a phone", "Carlos Méndez · WhatsApp", {
  nombre: "Carlos Méndez",
  telefono: "+52 55 5555 0102",
  servicio: "Techo nuevo",
  mensaje: "Hola, quiero el precio de un techo nuevo para mi casa.",
});

goTo("2026-01-10T17:00:00Z"); // Saturday
await arrives("3. Saturday · the office is closed", "Emma Jones · email", {
  name: "Emma Jones",
  email: "emma@example.test",
  service: "Gutter cleaning",
  message: "Can you come next week?",
});

goTo("2026-01-12T16:00:00Z");
await arrives("4. A spammer tries to use your form to send their link", "name: www.win-prizes.test", {
  name: "www.win-prizes.test",
  email: "victim@example.test",
  service: "FREE money at http://evil.test",
});

const blocked = await crm.createContact({ firstName: "Nora", email: "nora@example.test", doNotContact: true });
await arrives("5. Someone who asked not to be contacted writes again", blocked.email ?? "", {
  name: "Nora",
  email: "nora@example.test",
  message: "How much is an inspection?",
});

section("What the salesperson sees in the CRM (lead 1)");
const [first] = await crm.listLeads();
const note = first && (await crm.listNotes({ type: "lead", id: first.id })).find((n) => n.body.startsWith("Instant"));
if (note) quote(note.body.split("\n")[0] ?? "");

section("Summary");
const sent = results.filter((result) => result.status === "sent");
const slowest = Math.max(...sent.map((result) => result.seconds));
row("Leads", `${results.length} received`);
row("Replies", `${color.green(`${sent.length} sent`)} · ${email.sent.length} email · ${whatsapp.sent.length} WhatsApp`);
row("Slowest", `${slowest < 1 ? "under 1" : slowest} s ${color.dim("(mock providers; real ones add their own time)")}`);
const usage = ai.usage();
row("AI usage", `${usage.calls} calls · ${usage.inputTokens + usage.outputTokens} tokens (estimated) · $0.00 (mock)`);
print();
