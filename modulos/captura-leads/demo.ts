import { createHmac } from "node:crypto";
import { MockAi } from "../../src/core/ai/index.js";
import { fullName, MockCrm } from "../../src/core/crm/index.js";
import { MockAlertChannel, parseConfig, readJson } from "../../src/core/utils/index.js";
import { bold, box, cyan, dim, green, heading, red, table, yellow } from "../../src/core/utils/terminal.js";
import { configSchema, createHandler, LeadCapture, MockFacebookLeadSource } from "./src/index.js";

const config = parseConfig(configSchema, readJson(new URL("config.example.json", import.meta.url)));
const crm = new MockCrm();
const ai = new MockAi();
const alerts = new MockAlertChannel();
const facebook = new MockFacebookLeadSource([
  {
    id: "9001", created_time: "2026-01-05T15:00:00+0000", form_id: "form_77",
    field_data: [
      { name: "full_name", values: ["DIEGO PAREDES"] }, { name: "email", values: ["diego@clinicanorte.test"] },
      { name: "phone_number", values: ["+525555550102"] },
      { name: "what_do_you_need", values: ["Busco más información para mi clínica"] },
    ],
  },
]);
const handle = createHandler({
  capture: new LeadCapture({ crm, ai, alerts, config }), config,
  facebook: { source: facebook, appSecret: "demo", verifyToken: "demo" },
});

const web = (form: Record<string, string>) =>
  handle({ method: "POST", path: "/leads/web", rawBody: JSON.stringify(form) });
const ads = (id: string) => {
  const rawBody = JSON.stringify({ object: "page", entry: [{ changes: [{ field: "leadgen", value: { leadgen_id: id } }] }] });
  const signature = `sha256=${createHmac("sha256", "demo").update(rawBody).digest("hex")}`;
  return handle({ method: "POST", path: "/webhooks/facebook", headers: { "x-hub-signature-256": signature }, rawBody });
};

const laura = {
  first_name: "laura", last_name: "gomez", email: "Laura@BlueDoor.test", phone: "(305) 555-0101",
  message: "We need online ordering this week. How much is it?",
};
const scenes: [title: string, run: () => Promise<{ status: number }>][] = [
  ["Web form: Laura asks for a quote", () => web(laura)],
  ["She clicks Send twice", () => web(laura)],
  ["Facebook Lead Ads: Diego", () => ads("9001")],
  ["Facebook sends the same notice again", () => ads("9001")],
  ["Laura writes again, with her phone only", () => web({ name: "Laura", phone: "+1 305.555.0101", message: "Also, do you do delivery?" })],
  ["A bot fills in the hidden field", () => web({ email: "bot@spam.test", website_url: "http://spam.test", message: "Cheap clicks" })],
  ["Someone with a typo in the email", () => web({ name: "Pat", email: "pat@", message: "Hello" })],
  ["Sam, just looking", () => web({ name: "Sam Lee", email: "sam@campus.test", message: "Just browsing, no rush" })],
];

console.log(box([bold("Lead capture · demo"), dim("Mock CRM + mock AI. No accounts, no keys, invented data.")]));
for (const [title, run] of scenes) {
  const before = crm.snapshot();
  const { status } = await run();
  const after = crm.snapshot();
  const lead = after.leads.at(-1);
  console.log(heading(title));
  if (status !== 200) console.log(`  ${yellow("✋ Rejected")} ${dim("(the form shows the person what to fix)")}`);
  else if (after.leads.length > before.leads.length && lead) {
    const contact = after.contacts.find((c) => c.id === lead.contactId)!;
    const owner = after.users.find((u) => u.id === lead.ownerId)!;
    const paint = { hot: red, warm: yellow, cold: cyan }[lead.score ?? "warm"];
    console.log(`  ${green("✔ New lead")}  ${fullName(contact)} · score ${paint(bold(lead.score ?? "none"))} · goes to ${owner.name}`);
  } else if (after.notes.length > before.notes.length) {
    console.log(`  ${green("✔ Same person")} ${dim("added to her open lead, no duplicate")}`);
  } else console.log(`  ${dim("↷ Ignored, nothing new in the CRM")}`);
}

const { contacts, leads, notes, users } = crm.snapshot();
console.log(heading("What the CRM looks like"));
console.log(table(["Contact", "Email", "Phone", "Score", "Owner"], leads.map((lead) => {
  const contact = contacts.find((c) => c.id === lead.contactId)!;
  return [fullName(contact), contact.email ?? "-", contact.phone ?? "-", lead.score ?? "-", users.find((u) => u.id === lead.ownerId)?.name ?? "-"];
})));
for (const alert of alerts.sent) {
  console.log(`\n${box([bold(alert.title), alert.message, dim(`to ${users.find((u) => u.id === alert.recipientId)?.name}`)], red)}`);
}
console.log(`\n  ${scenes.length} submissions → ${bold(`${leads.length} clean leads`)}, ${notes.length} notes, ${alerts.sent.length} alert · AI: ${ai.usage().calls} calls, $0.00 ${dim("(mock)")}\n`);
