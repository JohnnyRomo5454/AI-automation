import { createAi, createCrm, detectLanguage, type LeadScore } from "../src/core/index.ts";
import { color, print, quote, row, section, title } from "./lib/terminal.ts";

// A demo never touches a real account, whatever the environment says.
const env = { CRM_PROVIDER: "mock", AI_PROVIDER: "mock" };
const crm = createCrm({ env });
const ai = createAi({ env });

const COMPANY = "Acme Roofing (demo)";

const INCOMING = [
  {
    firstName: "Laura",
    lastName: "Smith",
    email: " Laura.Smith@Example.TEST ",
    phone: "(512) 555-0101",
    source: "web_form",
    service: "roof repair",
    message: "Hi, my roof is leaking and I need someone this week. It is urgent, please call me!",
  },
  {
    firstName: "Carlos",
    lastName: "Méndez",
    email: "carlos@mendez-demo.test",
    phone: "+52 55 5555 0102",
    source: "facebook_ads",
    service: "un techo nuevo",
    message: "Hola, ¿cuánto cuesta cambiar el techo de una casa? Me interesa para el próximo mes.",
  },
  {
    firstName: "Emma",
    lastName: "Jones",
    email: "emma.jones@example.test",
    phone: "512.555.0103",
    source: "web_form",
    service: "solar panels",
    message: "Just looking for now, no rush. Maybe next year.",
  },
];

const SCORE_LABEL: Record<LeadScore, string> = {
  hot: color.red("● HOT"),
  warm: color.yellow("● WARM"),
  cold: color.blue("● COLD"),
};

title("AI Automation core demo", "3 invented leads · mock CRM · mock AI · no keys");

let eventCount = 0;
crm.on("*", () => void eventCount++);

const reps = (await crm.listUsers({ active: true })).filter((user) => user.role === "rep");
const scores: Record<LeadScore, number> = { hot: 0, warm: 0, cold: 0 };

for (const [index, { message, service, ...person }] of INCOMING.entries()) {
  const rep = reps[index % reps.length];
  if (!rep) throw new Error("The demo CRM has no active sales reps");

  const language = detectLanguage(message);
  const contact = await crm.createContact({ ...person, language, ownerId: rep.id });
  const lead = await crm.createLead({
    contactId: contact.id,
    ownerId: rep.id,
    source: person.source,
    service,
    message,
  });

  const result = await ai.classify({
    text: message,
    labels: ["hot", "warm", "cold"],
    fallback: "warm",
    instructions: "hot = wants to act now, warm = interested, cold = only looking",
  });
  await crm.updateLead(lead.id, { score: result.label });
  scores[result.label]++;

  await crm.createNote({
    target: { type: "lead", id: lead.id },
    body: `AI score: ${result.label} (${Math.round(result.confidence * 100)}%). ${result.reason}`,
  });

  const reply = await ai.draft({
    purpose: "lead_reply",
    language,
    context: { firstName: contact.firstName, company: COMPANY, service, agent: rep.name },
  });

  section(`Lead ${index + 1}: ${contact.firstName} ${contact.lastName ?? ""}`);
  row("Message", `"${message}"`);
  row("Saved", `${contact.email ?? "-"} · ${contact.phone ?? "-"} · from ${contact.source ?? "-"}`);
  row("AI score", `${SCORE_LABEL[result.label]} ${color.dim(`${Math.round(result.confidence * 100)}% · ${result.reason}`)}`);
  row("Assigned", `${color.green(rep.name)} ${color.dim("(round-robin)")}`);
  const [note] = await crm.listNotes({ type: "lead", id: lead.id });
  row("Note", color.dim(note?.body ?? "-"));
  row("Reply", `${color.magenta(reply.subject ?? "")} ${color.dim("(draft, not sent)")}`);
  quote(reply.body);
}

const usage = ai.usage();
const leads = await crm.listLeads();
section("Summary");
row("Leads", `${leads.length} saved · ${scores.hot} hot · ${scores.warm} warm · ${scores.cold} cold`);
row("CRM", `${eventCount} events emitted`);
row("AI usage", `${usage.calls} calls · ${usage.inputTokens} input + ${usage.outputTokens} output tokens (estimated)`);
row("AI cost", `${color.green("$0.00")} ${color.dim("(mock)")}`);
print();
