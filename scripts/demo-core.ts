import { detectLanguage, MockAi } from "../src/core/ai/index.js";
import { fullName, MockCrm, type LeadScore } from "../src/core/crm/index.js";
import { RoundRobin } from "../src/core/utils/index.js";
import { bold, box, cyan, dim, green, heading, red, step, table, yellow } from "../src/core/utils/terminal.js";

const INCOMING = [
  {
    firstName: "Laura", lastName: "Gomez", email: "laura@bluedoorbakery.test", phone: "(305) 555-0101",
    source: "web_form", message: "Hi! We need online ordering for our bakery this week. How much would it be?",
  },
  {
    firstName: "Diego", lastName: "Paredes", email: "diego@clinicanorte.test", phone: "+52 55 5555 0102",
    source: "facebook_lead_ads", message: "Hola, busco más información sobre los planes para mi clínica.",
  },
  {
    firstName: "Sam", lastName: "Lee", email: "sam@campus.test", phone: "305.555.0103",
    source: "web_form", message: "Just browsing for a school project, no rush.",
  },
];

const PAINT: Record<LeadScore, (text: string) => string> = {
  hot: (t) => red(bold(t)), warm: (t) => yellow(t), cold: (t) => cyan(t),
};
const NEXT_STEP = {
  en: { hot: "I can call you today. What time works for you?", warm: "I can send you the options that fit you best.", cold: "Here if you need us. Take your time." },
  es: { hot: "Te puedo llamar hoy. ¿A qué hora te queda bien?", warm: "Te puedo enviar las opciones que mejor te quedan.", cold: "Aquí estamos cuando nos necesites." },
};

const crm = new MockCrm();
const ai = new MockAi();
const turns = new RoundRobin();
const users = (await crm.listUsers()).filter((user) => user.active);
const rows: string[][] = [];

console.log(box([bold("AI Automation for CRM · core demo"), dim("Mock CRM + mock AI. No accounts, no keys, invented data.")]));

for (const { source, message, ...person } of INCOMING) {
  console.log(heading(`New lead: ${fullName(person)} ${dim(`(${source})`)}`));
  console.log(dim(`  "${message}"`));

  const contact = await crm.createContact(person);
  const lead = await crm.createLead({ contactId: contact.id, source, message });
  console.log(step("Saved", `${contact.email} · ${contact.phone}`));

  const result = await ai.classify({
    text: message,
    labels: [
      { name: "hot", description: "Wants to buy now" },
      { name: "warm", description: "Interested, no date yet" },
      { name: "cold", description: "No buying intent" },
    ],
    fallback: "warm",
  });
  const score = result.label as LeadScore;
  console.log(step("AI score", `${PAINT[score](score.toUpperCase())} ${dim(`${Math.round(result.confidence * 100)}% · ${result.reason}`)}`));

  const ownerId = await turns.next(users.map((user) => user.id));
  const owner = users.find((user) => user.id === ownerId)!;
  await crm.updateLead(lead.id, { score, ownerId: owner.id });
  console.log(step("Assigned", `${owner.name} ${dim("(round-robin)")}`));

  await crm.addNote({
    about: { type: "lead", id: lead.id },
    body: `AI score: ${score} (${Math.round(result.confidence * 100)}%). ${result.reason}.`,
  });
  console.log(step("Note", "score and reason saved in the CRM"));

  const language = detectLanguage(message);
  const draft = await ai.draft({
    goal: "Acknowledge the inquiry and propose the next step", language, channel: "whatsapp",
    recipientName: contact.firstName, senderName: owner.name,
    points: [language === "es" ? "Gracias por escribirnos." : "Thanks for reaching out.", NEXT_STEP[language][score]],
  });
  console.log(step("Draft", `${dim(`[${language}, waiting for approval]`)}`));
  console.log(box([draft.body], green, 70).replace(/^/gm, "    "));

  rows.push([fullName(contact), PAINT[score](score), owner.name, language]);
}

const usage = ai.usage();
const saved = crm.snapshot();
console.log(heading("Summary"));
console.log(table(["Lead", "Score", "Owner", "Language"], rows));
console.log(`\n  CRM       ${saved.contacts.length} contacts · ${saved.leads.length} leads · ${saved.notes.length} notes`);
console.log(`  AI usage  ${usage.calls} calls · ~${usage.inputTokens} tokens in · ~${usage.outputTokens} tokens out · ${green("$0.00")} ${dim("(mock)")}\n`);
