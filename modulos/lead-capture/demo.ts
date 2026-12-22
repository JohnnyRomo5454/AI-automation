import { readFile } from "node:fs/promises";
import { color, print, quote, row, section, title } from "../../scripts/lib/terminal.ts";
import { createAi, createCrm, createLogger, type LeadScore } from "../../src/core/index.ts";
import { LeadCapture, type CaptureResult } from "./src/index.ts";

const readJson = async (path: string): Promise<unknown> =>
  JSON.parse(await readFile(new URL(path, import.meta.url), "utf8"));

// A demo never touches a real account, whatever the environment says.
const env = { CRM_PROVIDER: "mock", AI_PROVIDER: "mock" };
const START = new Date("2026-01-05T10:00:00Z");
const crm = createCrm({ env, mock: { now: () => START } });
const ai = createAi({ env });
const capture = new LeadCapture({
  crm,
  ai,
  config: await readJson("./config.example.json"),
  // Stands in for GET /{leadgen_id} of the Graph API.
  fetchFacebookLead: () => readJson("./fixtures/facebook-lead.json"),
  logger: createLogger({ level: "error" }),
  now: () => START,
});

const SCORE: Record<LeadScore, string> = {
  hot: color.red("● HOT"),
  warm: color.yellow("● WARM"),
  cold: color.blue("● COLD"),
};
const STATUS = {
  created: color.green("✔ New contact and lead"),
  updated: color.cyan("↻ Known contact: updated, no duplicate"),
  repeated: color.dim("= Same delivery again: nothing written"),
};

async function show(heading: string, incoming: string, result: CaptureResult | undefined): Promise<void> {
  section(heading);
  row("Incoming", incoming);
  if (!result) throw new Error("The demo expected a result");
  if (result.status === "rejected") {
    row("Result", `${color.red("✖ Rejected")} ${color.dim(result.reason)}`);
    return;
  }
  row("Result", STATUS[result.status]);
  if (result.status === "repeated") return;

  const contact = await crm.getContact(result.contactId);
  row("Contact", `${contact.firstName} ${contact.lastName ?? ""} · ${contact.email ?? "-"} · ${contact.phone ?? "-"}`);
  if (result.ownerId) row("Owner", color.green((await crm.getUser(result.ownerId)).name));
  if (result.score) {
    row("AI score", `${SCORE[result.score.label]} ${color.dim(`${Math.round(result.score.confidence * 100)}%`)}`);
  }
  if (result.taskId) {
    const task = await crm.getTask(result.taskId);
    row("Task", `${color.red("URGENT")} ${task.title} ${color.dim(`(due ${task.dueAt?.slice(11, 16)} UTC, 15 min)`)}`);
  }
  const note = (await crm.listNotes({ type: "lead", id: result.leadId })).at(-1);
  if (note) quote(note.body);
}

title("Lead capture demo", "Web form + Facebook Lead Ads · mock CRM · mock AI · no keys");

await show(
  "1. Website form: a customer in a hurry",
  "Laura Smith · Laura.Smith@Example.TEST · (512) 555-0101",
  await capture.captureWebForm({
    "Full name": "Laura Smith",
    "E-mail": " Laura.Smith@Example.TEST ",
    Phone: "(512) 555-0101",
    "Project type": "Roof repair",
    "How can we help": "My roof is leaking, it is urgent. Please call me today!",
    "ZIP code": "78701",
  }),
);

const webhook = await readJson("./fixtures/facebook-webhook.json");
await show(
  "2. Facebook Lead Ads: a customer in Spanish",
  "leadgen webhook, id 200000000000001",
  (await capture.captureFacebook(webhook))[0]?.result,
);
await show(
  "3. Facebook sends the same webhook twice",
  "leadgen webhook, id 200000000000001",
  (await capture.captureFacebook(webhook))[0]?.result,
);

await show(
  "4. Website form: only looking",
  "Emma Jones · emma@example.test",
  await capture.captureWebForm({ name: "Emma Jones", email: "emma@example.test", message: "Just looking, no rush." }),
);

await show(
  "5. Carlos comes back through the website, now in a hurry",
  "Carlos · another email · the same phone, written differently",
  await capture.captureWebForm({
    nombre: "Carlos",
    correo: "cmendez@work-demo.test",
    telefono: "+52 (55) 5555-0102",
    empresa: "Méndez Demo SA",
    mensaje: "Necesito el techo lo antes posible, es urgente.",
  }),
);

await show(
  "6. A bot fills the hidden field",
  "Best SEO offers",
  await capture.captureWebForm({ name: "Bot", email: "bot@spam.test", website_url: "http://spam.test" }),
);

section("Summary");
const [contacts, leads, tasks, users] = await Promise.all([
  crm.listContacts(),
  crm.listLeads(),
  crm.listTasks(),
  crm.listUsers(),
]);
row("Entries", "6 received");
const duplicates = contacts.length - new Set(contacts.map((contact) => contact.phone ?? contact.email)).size;
row("CRM", `${contacts.length} contacts · ${leads.length} leads · ${color.green(`${duplicates} duplicates`)}`);
row("Tasks", `${tasks.length} urgent`);
row(
  "Owners",
  users
    .map((user) => ({ user, count: leads.filter((lead) => lead.ownerId === user.id).length }))
    .filter(({ count }) => count > 0)
    .map(({ user, count }) => `${user.name} ${count}`)
    .join(" · "),
);
const usage = ai.usage();
row("AI usage", `${usage.calls} calls · ${usage.inputTokens + usage.outputTokens} tokens (estimated) · $0.00 (mock)`);
print();
