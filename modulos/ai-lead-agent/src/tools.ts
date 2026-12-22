/**
 * What the agent can do in the CRM, and the rules each tool checks by itself. The model is never trusted:
 * one run works with one person, and every id, quote and number is checked against the CRM.
 */
import { z } from "zod";
import {
  CrmNotFoundError,
  defineTool,
  fold,
  hasUnknownNumber,
  isReplyNote,
  parseDate,
  repliesIn,
  ToolRefusal,
  type AgentTool,
  type Contact,
  type CrmAdapter,
  type Lead,
  type Note,
  type RecordRef,
} from "../../../src/core/index.ts";
import type { AgentConfig } from "./config.ts";

/** Starts every note of the agent, so people and other automations can tell it apart. */
export const AGENT_NOTE = "🤖 AI agent · ";
/** Hours of the staff are kept as notes too, and are nobody's business here. */
const PRIVATE_NOTE = "⏱ Time · ";
const MAX_NOTES = 12;
const MAX_NOTE_LENGTH = 400;

export const isOpen = (lead: Lead): boolean => lead.status !== "converted" && lead.status !== "unqualified";

export const fullName = (contact: Contact): string => [contact.firstName, contact.lastName].filter(Boolean).join(" ");

/** The notes about a person, on the contact, their leads and their deals, oldest first. */
export async function notesAbout(crm: CrmAdapter, contactId: string): Promise<Note[]> {
  const targets: RecordRef[] = [
    { type: "contact", id: contactId },
    ...(await crm.listLeads({ contactId })).map((lead) => ({ type: "lead" as const, id: lead.id })),
    ...(await crm.listDeals({ contactId })).map((deal) => ({ type: "deal" as const, id: deal.id })),
  ];
  const notes = (await Promise.all(targets.map((target) => crm.listNotes(target)))).flat();
  return notes.filter((note) => !note.body.startsWith(PRIVATE_NOTE)).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

/** Emails and phones people type inside a text. The model does not need them to do its job. */
export const withoutContactData = (text: string): string =>
  text
    .replace(/[^\s@,;<>()"']+@[^\s@,;<>()"']+\.\p{L}{2,}/gu, "[email]")
    .replace(/(?<![\p{L}\d])\+?\(?\d[\d\s().-]{7,}\d(?![\p{L}\d])/gu, (found) => (found.replace(/\D/g, "").length < 9 || parseDate(found) !== null ? found : "[phone]"));

export interface Scope {
  /** The only person this run can read or change. Set from the start, or by the first search. */
  contactId?: string;
  /** Everything the agent has read: numbers and links in its notes must come from here. */
  read: string[];
  /** The score of this run and its proof, for the note. */
  scored?: string;
}

export interface CrmToolsOptions {
  crm: CrmAdapter;
  config: AgentConfig;
  scope: Scope;
  runId: string;
  /** "Asked by Ana Torres", for what it writes. */
  origin?: string;
  now: () => Date;
}

const id = z.string().min(1).max(100);

/** Dates are written "05" in the CRM and "5" by people. */
const withoutZeros = (text: string): string => text.replace(/(?<![\d.,])0+(?=\d)/g, "");

const LINKS = /(?:https?:\/\/|www\.)[^\s"'<>)]+/giu;

export function crmTools({ crm, config, scope, runId, origin, now }: CrmToolsOptions): AgentTool[] {
  const signature = `(run ${runId.slice(0, 8)}${origin ? ` · ${origin}` : ""})`;

  const see = <T>(content: T): { content: T } => {
    scope.read.push(JSON.stringify(content));
    return { content };
  };

  const ownContact = async (contactId: string): Promise<Contact> => {
    if (scope.contactId === undefined) throw new ToolRefusal("Find the contact first");
    if (contactId !== scope.contactId) throw new ToolRefusal("This run is about one person. Other contacts are out of reach");
    return crm.getContact(contactId);
  };

  const ownLead = async (leadId: string): Promise<Lead> => {
    if (scope.contactId === undefined) throw new ToolRefusal("Find the contact first");
    const lead = (await crm.listLeads({ contactId: scope.contactId })).find((item) => item.id === leadId);
    // The same answer for a lead of someone else and for one that does not exist.
    if (!lead) throw new ToolRefusal("That lead does not belong to this person");
    if (!isOpen(lead)) throw new ToolRefusal("That lead is closed");
    return lead;
  };

  const invented = (text: string): string | undefined => {
    const facts = scope.read.flatMap((item) => [item, withoutZeros(item)]);
    if (hasUnknownNumber(withoutZeros(text), facts)) return "It has a number that is not in the CRM. Write only what you read";
    if ((text.match(LINKS) ?? []).some((link) => !scope.read.some((item) => item.includes(link)))) return "It has a link that is not in the CRM";
    return undefined;
  };

  const find = defineTool({
    name: "find_contact",
    description: "Finds one person and their leads. Use the contact id, email or phone when you have them; the full name is the last option.",
    kind: "read",
    input: z.strictObject({ contactId: id.optional(), email: z.string().max(200).optional(), phone: z.string().max(40).optional(), name: z.string().max(100).optional() }),
    run: async ({ contactId, email, phone, name }) => {
      let matches: Contact[];
      if (contactId !== undefined) {
        matches = await crm.getContact(contactId).then(
          (contact) => [contact],
          (error: unknown) => {
            if (error instanceof CrmNotFoundError) return [];
            throw error;
          },
        );
      } else if (email !== undefined) matches = await crm.listContacts({ email });
      else if (phone !== undefined) matches = await crm.listContacts({ phone });
      else if (name !== undefined && fold(name) !== "") matches = (await crm.listContacts()).filter((contact) => fold(fullName(contact)) === fold(name));
      else throw new ToolRefusal("Give a contact id, email, phone or full name");

      const [contact] = matches;
      if (scope.contactId !== undefined && (matches.length !== 1 || contact?.id !== scope.contactId)) {
        throw new ToolRefusal("This run is about one person. Other contacts are out of reach");
      }
      if (!contact) return see({ matches: 0 });
      if (matches.length > 1) return see({ matches: matches.length, note: "Several people match. Ask for their email or phone." });

      scope.contactId = contact.id;
      const leads = await crm.listLeads({ contactId: contact.id });
      // No email or phone: the model does not need them to do its job.
      return see({
        contact: { id: contact.id, name: fullName(contact), company: contact.company, language: contact.language, doNotContact: contact.doNotContact },
        leads: leads.slice(-5).map((lead) => ({
          id: lead.id,
          status: lead.status,
          score: lead.score,
          service: lead.service,
          message: lead.message === undefined ? undefined : withoutContactData(lead.message.slice(0, 1000)),
          source: lead.source,
          createdAt: lead.createdAt,
        })),
      });
    },
  });

  const read = defineTool({
    name: "read_notes",
    description: "Reads the latest notes about the person: on the contact, their leads and their deals.",
    kind: "read",
    input: z.strictObject({ contactId: id }),
    run: async ({ contactId }) => {
      await ownContact(contactId);
      const notes = await notesAbout(crm, contactId);
      return see({
        notes: notes.slice(-MAX_NOTES).map((note) => ({
          at: note.createdAt.slice(0, 10),
          by: note.body.startsWith(AGENT_NOTE) ? "ai agent" : note.authorId !== undefined ? "team" : isReplyNote(note) ? "customer" : "automation",
          text: withoutContactData((repliesIn([note])[0] ?? note.body).slice(0, MAX_NOTE_LENGTH)),
        })),
        ...(notes.length > MAX_NOTES && { older: notes.length - MAX_NOTES }),
      });
    },
  });

  const score = defineTool({
    name: "update_lead_score",
    description: "Scores a lead. `evidence` is the sentence that proves it, copied word for word from the lead's message or a note.",
    kind: "write",
    input: z.strictObject({
      leadId: id,
      score: z.enum(["hot", "warm", "cold"]),
      reason: z.string().min(1).max(300),
      evidence: z.string().min(1).max(500),
    }),
    check: async ({ leadId, evidence }) => {
      const lead = await ownLead(leadId);
      // Quotes and the final dot are the model's, not the customer's.
      const quote = fold(evidence).replace(/^["'“«]+|["'”».…!?\s]+$/g, "");
      if (quote.length < 6) throw new ToolRefusal("The evidence is too short. Copy the whole sentence");
      const said = (await notesAbout(crm, lead.contactId)).filter((note) => !note.body.startsWith(AGENT_NOTE)).map((note) => note.body);
      if (![lead.message ?? "", ...said].some((text) => fold(text).includes(quote) || fold(withoutContactData(text)).includes(quote))) {
        throw new ToolRefusal("Nobody wrote that evidence. Copy it word for word from the message or a note");
      }
    },
    run: async ({ leadId, score, evidence }) => {
      const before = (await ownLead(leadId)).score;
      scope.scored = `Score: ${before !== undefined && before !== score ? `${before} → ` : ""}${score} · "${evidence.trim().replace(/\s+/g, " ")}"`;
      if (before === score) return { content: { saved: true, note: "It already had that score" } };
      await crm.updateLead(leadId, { score });
      return { content: { saved: true }, changes: { leadId, score: [before ?? null, score] } };
    },
  });

  const task = defineTool({
    name: "create_task",
    description: "Creates a task for the salesperson who owns the lead. Use it only when someone has to do something.",
    kind: "write",
    input: z.strictObject({
      leadId: id,
      title: z.string().trim().min(3).max(120),
      description: z.string().max(1000).optional(),
      priority: z.enum(["low", "normal", "high", "urgent"]),
      dueInHours: z.int().min(1).max(config.maxTaskHours),
    }),
    check: async ({ leadId, title, description }) => {
      await ownLead(leadId);
      const problem = invented(`${title}\n${description ?? ""}`);
      if (problem !== undefined) throw new ToolRefusal(problem);
    },
    run: async ({ leadId, title, description, priority, dueInHours }) => {
      const lead = await ownLead(leadId);
      const target: RecordRef = { type: "lead", id: leadId };
      const open = await crm.listTasks({ target, status: "open" });
      const same = open.find((item) => fold(item.title) === fold(title) || (priority === "urgent" && item.priority === "urgent"));
      if (same) return { content: { saved: false, note: "There is already an open task for this" }, changes: { existingTaskId: same.id } };

      const contact = await crm.getContact(lead.contactId);
      const owner = lead.ownerId ?? contact.ownerId;
      const active = owner !== undefined && (await crm.listUsers({ active: true })).some((user) => user.id === owner);
      const created = await crm.createTask({
        title: title.replace(/\s+/g, " "),
        description: [
          ...(description?.trim() ? [description.trim()] : []),
          ...(contact.doNotContact ? ["⚠ This person asked not to be contacted. Check before calling or writing."] : []),
          `Created by the AI agent ${signature}`,
        ].join("\n"),
        target,
        priority,
        dueAt: new Date(now().getTime() + dueInHours * 3_600_000).toISOString(),
        ...(active && { assigneeId: owner }),
      });
      return { content: { saved: true }, changes: { taskId: created.id, leadId } };
    },
  });

  const note = defineTool({
    name: "add_note",
    description: "Adds an internal note to the lead: what they want, what matters and the next step. Only facts from the CRM.",
    kind: "write",
    input: z.strictObject({ leadId: id, text: z.string().trim().min(10).max(1500) }),
    check: async ({ leadId, text }) => {
      await ownLead(leadId);
      const problem = invented(text);
      if (problem !== undefined) throw new ToolRefusal(problem);
    },
    run: async ({ leadId, text }) => {
      const created = await crm.createNote({ target: { type: "lead", id: leadId }, body: [`${AGENT_NOTE}${text}`, ...(scope.scored ? [scope.scored] : []), signature].join("\n") });
      return { content: { saved: true }, changes: { noteId: created.id, leadId } };
    },
  });

  return [find, read, score, task, note];
}
