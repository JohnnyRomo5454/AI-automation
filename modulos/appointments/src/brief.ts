/** What the salesperson reads before the meeting. It is internal: team notes may appear here. */
import {
  formatDateTime,
  withTimeout,
  type AiAdapter,
  type Appointment,
  type Contact,
  type CrmAdapter,
  type Lead,
  type Note,
} from "../../../src/core/index.ts";

/** Notes that only record what the automation sent say nothing about the person. */
const AUTOMATED =
  /^(?:Instant reply|Follow-up|Reminder sent|Reschedule message|Pre-appointment brief|Appointment |Payment reminder|⏱ Time · |(?:Invoice|Service contract|Factura|Contrato de servicios) \S+ (?:created|made again))/;
const MAX_INPUT = 4000;
const MAX_NOTES = 3;

export interface BriefOptions {
  crm: CrmAdapter;
  ai: AiAdapter;
  appointment: Appointment;
  contact: Contact;
  timeZone: string;
  useAi: boolean;
  timeoutMs: number;
}

export interface Brief {
  text: string;
  /** False when the summary is the latest notes as they are. */
  summarized: boolean;
}

async function history(crm: CrmAdapter, contact: Contact, leads: readonly Lead[]): Promise<Note[]> {
  const notes = [...(await crm.listNotes({ type: "contact", id: contact.id }))];
  for (const lead of leads) notes.push(...(await crm.listNotes({ type: "lead", id: lead.id })));
  for (const deal of await crm.listDeals({ contactId: contact.id })) {
    notes.push(...(await crm.listNotes({ type: "deal", id: deal.id })));
  }
  return notes
    // A person of the team may start a note with the same words: theirs are always read.
    .filter((note) => note.authorId !== undefined || !AUTOMATED.test(note.body))
    .sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1));
}

export async function buildBrief(options: BriefOptions): Promise<Brief> {
  const { crm, ai, appointment, contact, timeZone, useAi, timeoutMs } = options;
  const leads = await crm.listLeads({ contactId: contact.id });
  const lead = leads.at(-1);
  const notes = await history(crm, contact, leads);
  const missed = (await crm.listAppointments({ contactId: contact.id, status: "no_show" })).length;
  const name = [contact.firstName, contact.lastName].filter(Boolean).join(" ");

  const facts = [
    `${name} · ${formatDateTime(new Date(appointment.startsAt), timeZone, "en")}`,
    `Meeting: ${appointment.title}${appointment.location ? ` · ${appointment.location}` : ""}`,
    `Phone: ${contact.phone ?? "-"} · Email: ${contact.email ?? "-"}`,
  ];
  if (lead?.service) facts.push(`Asked for: ${lead.service}${lead.score ? ` · score ${lead.score}` : ""}`);
  if (missed > 0) facts.push(`⚠ Missed ${missed} appointment${missed > 1 ? "s" : ""} before`);
  if (contact.doNotContact) facts.push("⚠ Asked not to be contacted by automatic messages");

  const said = [lead?.message, ...notes.map((note) => note.body)].filter(Boolean);
  if (said.length === 0) return { text: [...facts, "", "No notes yet."].join("\n"), summarized: false };

  if (useAi) {
    try {
      const request = { text: said.join("\n").slice(-MAX_INPUT), maxSentences: 3, language: "en" } as const;
      const summary = await withTimeout(ai.summarize(request), timeoutMs);
      if (summary.trim() !== "") return { text: [...facts, "", "Summary:", summary].join("\n"), summarized: true };
    } catch {
      // The notes below are less tidy, but the salesperson still gets them.
    }
  }
  const latest = notes.slice(-MAX_NOTES).map((note) => `- ${note.body.replaceAll("\n", " ").slice(0, 200)}`);
  const asked = lead?.message ? [`- ${lead.message.slice(0, 200)}`] : [];
  return { text: [...facts, "", "Latest notes:", ...asked, ...latest].join("\n"), summarized: false };
}
