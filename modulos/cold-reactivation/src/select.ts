/** Who may be written to. Fixed rules only: AI has no say here. */
import {
  addressFor,
  hasWhatsAppOptIn,
  lastReplyAt,
  lastTeamActivity,
  normalizeEmail,
  normalizePhone,
  type ChannelName,
  type Contact,
  type CrmAdapter,
  type Lead,
} from "../../../src/core/index.ts";
import type { ReactivationConfig } from "./config.ts";
import { readState } from "./state.ts";

export type ExcludedBecause =
  | "do_not_contact"
  | "excluded_tag"
  | "customer_or_open_deal"
  | "appointment"
  | "already_tried"
  | "recent_activity"
  | "too_old"
  | "no_channel";

export interface Candidate {
  lead: Lead;
  contact: Contact;
  lastActivity: string;
  idleDays: number;
  channels: ChannelName[];
}

export interface Selection {
  candidates: Candidate[];
  /** Contacts with a lead in the right status that were left out, and why. */
  excluded: { leadId: string; reason: ExcludedBecause }[];
}

const DAY = 86_400_000;
const SCORE = { hot: 0, warm: 1, cold: 2 };

/** Email and phone: the same person can be in the CRM twice. */
const addresses = (contact: Contact): string[] => [normalizeEmail(contact.email), normalizePhone(contact.phone)].filter((value) => value !== undefined);

async function lastActivityOf(crm: CrmAdapter, lead: Lead): Promise<string> {
  const notes = await crm.listNotes({ type: "lead", id: lead.id });
  const appointments = await crm.listAppointments({ contactId: lead.contactId });
  const dates = [
    lead.createdAt,
    lastReplyAt(lead),
    await lastTeamActivity(crm, lead),
    ...notes.map((note) => note.createdAt),
    ...appointments.map((item) => item.startsAt),
  ].filter((date) => date !== undefined);
  return dates.sort().at(-1)!;
}

export async function selectColdLeads(crm: CrmAdapter, config: ReactivationConfig, now: Date): Promise<Selection> {
  const contacts = new Map((await crm.listContacts()).map((contact) => [contact.id, contact]));
  const leads = await crm.listLeads();
  const stages = new Map((await crm.listStages()).map((stage) => [stage.id, stage.outcome]));
  const busy = new Set((await crm.listDeals()).filter((deal) => stages.get(deal.stageId) !== "lost").map((deal) => deal.contactId));
  const coming = new Set(
    (await crm.listAppointments({ from: now.toISOString() })).filter((item) => item.status === "scheduled" || item.status === "confirmed").map((item) => item.contactId),
  );

  // Anything said by one copy of a person counts for all of them.
  const blocked = new Set<string>();
  const tried = new Set<string>();
  for (const contact of contacts.values()) {
    if (contact.doNotContact) addresses(contact).forEach((value) => blocked.add(value));
  }
  for (const lead of leads) {
    const contact = contacts.get(lead.contactId);
    if (contact && readState(lead).sentAt !== undefined) [contact.id, ...addresses(contact)].forEach((value) => tried.add(value));
  }

  const selection: Selection = { candidates: [], excluded: [] };
  const byContact = new Map<string, Lead[]>();
  for (const lead of leads) byContact.set(lead.contactId, [...(byContact.get(lead.contactId) ?? []), lead]);

  for (const [contactId, own] of byContact) {
    const contact = contacts.get(contactId);
    const open = own.filter((lead) => (config.statuses as readonly string[]).includes(lead.status));
    // The newest request is the one to talk about.
    const lead = open.at(-1);
    if (!contact || !lead) continue;
    const exclude = (reason: ExcludedBecause): void => void selection.excluded.push({ leadId: lead.id, reason });
    const known = [contact.id, ...addresses(contact)];
    // A sale, a visit or a talk with another copy of this person is one with them too.
    const copies = [...contacts.values()].filter((other) => other.id === contactId || addresses(other).some((value) => known.includes(value))).map((other) => other.id);
    const theirs = copies.flatMap((id) => byContact.get(id) ?? []);

    if (contact.doNotContact || known.some((value) => blocked.has(value))) exclude("do_not_contact");
    else if (contact.tags.some((tag) => config.excludeTags.includes(tag))) exclude("excluded_tag");
    else if (copies.some((id) => busy.has(id)) || theirs.some((item) => item.status === "converted")) exclude("customer_or_open_deal");
    else if (copies.some((id) => coming.has(id))) exclude("appointment");
    else if (known.some((value) => tried.has(value)) || own.some((item) => readState(item).failures >= config.sending.maxAttempts)) exclude("already_tried");
    else {
      const lastActivity = (await Promise.all(theirs.map((item) => lastActivityOf(crm, item)))).sort().at(-1)!;
      const idleDays = Math.floor((now.getTime() - Date.parse(lastActivity)) / DAY);
      const channels = config.channels.filter(
        (channel) => addressFor(channel, contact) !== undefined && (channel !== "whatsapp" || hasWhatsAppOptIn(contact, lead, config.whatsapp)),
      );
      if (idleDays < config.inactiveDays) exclude("recent_activity");
      else if (idleDays > config.maxInactiveDays) exclude("too_old");
      else if (channels.length === 0) exclude("no_channel");
      else {
        // One message per address, however many contacts carry it.
        known.forEach((value) => tried.add(value));
        selection.candidates.push({ lead, contact, lastActivity, idleDays, channels });
      }
    }
  }
  // Best first: a hot lead that cooled down recently is worth the most.
  selection.candidates.sort((a, b) => SCORE[a.lead.score ?? "cold"] - SCORE[b.lead.score ?? "cold"] || b.lastActivity.localeCompare(a.lastActivity));
  return selection;
}
