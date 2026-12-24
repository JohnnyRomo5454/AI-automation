/** Who may be written to. Fixed rules only: AI has no say here. */
import {
  addressFor,
  CrmRun,
  hasWhatsAppOptIn,
  knownTeamActivity,
  lastReplyAt,
  lastTeamActivity,
  normalizeEmail,
  normalizePhone,
  type ActivityReader,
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
  /** Possible ones that were not looked at because `limit` was reached. */
  unchecked: number;
}

const DAY = 86_400_000;
const SCORE = { hot: 0, warm: 1, cold: 2 };

/** Email and phone: the same person can be in the CRM twice. */
const addresses = (contact: Contact): string[] => [normalizeEmail(contact.email), normalizePhone(contact.phone)].filter((value) => value !== undefined);

/** What is known without reading notes, which cost one request each. */
async function knownActivityOf(crm: ActivityReader, lead: Lead): Promise<string> {
  const appointments = await crm.listAppointments({ contactId: lead.contactId });
  return [lead.createdAt, lastReplyAt(lead), await knownTeamActivity(crm, lead), ...appointments.map((item) => item.startsAt)].filter((date) => date !== undefined).sort().at(-1)!;
}

async function lastActivityOf(crm: ActivityReader, lead: Lead): Promise<string> {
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

export interface SelectOptions {
  /** Stops looking after this many, best first. The rest are counted in `unchecked`. */
  limit?: number;
  /** Last activity that earlier runs found, by lead: what is known to be recent is not read again. */
  memory?: Map<string, string>;
}

/** Still without checking the notes of what they and the team wrote. */
interface Possible {
  lead: Lead;
  contact: Contact;
  theirs: Lead[];
  known: string[];
  since: string;
}

export async function selectColdLeads(crm: CrmAdapter, config: ReactivationConfig, now: Date, { limit = Infinity, memory = new Map() }: SelectOptions = {}): Promise<Selection> {
  const run = new CrmRun(crm);
  const contacts = new Map((await crm.listContacts()).map((contact) => [contact.id, contact]));
  const leads = await crm.listLeads();
  const stages = new Map((await crm.listStages()).map((stage) => [stage.id, stage.outcome]));
  const busy = new Set((await run.listDeals()).filter((deal) => stages.get(deal.stageId) !== "lost").map((deal) => deal.contactId));
  const coming = new Set(
    (await run.listAppointments({ from: now.toISOString() })).filter((item) => item.status === "scheduled" || item.status === "confirmed").map((item) => item.contactId),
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

  const selection: Selection = { candidates: [], excluded: [], unchecked: 0 };
  const possible: Possible[] = [];
  const idleDaysSince = (date: string): number => Math.floor((now.getTime() - Date.parse(date)) / DAY);
  /** The contacts that share an address are the same person. */
  const byAddress = new Map<string, Set<string>>();
  for (const contact of contacts.values()) {
    for (const value of addresses(contact)) byAddress.set(value, (byAddress.get(value) ?? new Set()).add(contact.id));
  }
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
    const copies = [...new Set([contactId, ...known.flatMap((value) => [...(byAddress.get(value) ?? [])])])];
    const theirs = copies.flatMap((id) => byContact.get(id) ?? []);

    if (contact.doNotContact || known.some((value) => blocked.has(value))) exclude("do_not_contact");
    else if (contact.tags.some((tag) => config.excludeTags.includes(tag))) exclude("excluded_tag");
    else if (copies.some((id) => busy.has(id)) || theirs.some((item) => item.status === "converted")) exclude("customer_or_open_deal");
    else if (copies.some((id) => coming.has(id))) exclude("appointment");
    else if (known.some((value) => tried.has(value)) || own.some((item) => readState(item).failures >= config.sending.maxAttempts)) exclude("already_tried");
    else {
      const since = [...(await Promise.all(theirs.map((item) => knownActivityOf(run, item)))), ...theirs.flatMap((item) => memory.get(item.id) ?? [])].sort().at(-1)!;
      if (idleDaysSince(since) < config.inactiveDays) exclude("recent_activity");
      else possible.push({ lead, contact, theirs, known, since });
    }
  }
  // Best first: a hot lead that cooled down recently is worth the most.
  const best = (a: { lead: Lead; at: string }, b: { lead: Lead; at: string }): number => SCORE[a.lead.score ?? "cold"] - SCORE[b.lead.score ?? "cold"] || b.at.localeCompare(a.at);
  possible.sort((a, b) => best({ lead: a.lead, at: a.since }, { lead: b.lead, at: b.since }));

  for (const [index, { lead, contact, theirs, known }] of possible.entries()) {
    if (selection.candidates.length >= limit) {
      selection.unchecked = possible.length - index;
      break;
    }
    const exclude = (reason: ExcludedBecause): void => void selection.excluded.push({ leadId: lead.id, reason });
    if (known.some((value) => tried.has(value))) {
      exclude("already_tried");
      continue;
    }
    const lastActivity = (await Promise.all(theirs.map((item) => lastActivityOf(run, item)))).sort().at(-1)!;
    memory.set(lead.id, lastActivity);
    const idleDays = idleDaysSince(lastActivity);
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
  selection.candidates.sort((a, b) => best({ lead: a.lead, at: a.lastActivity }, { lead: b.lead, at: b.lastActivity }));
  return selection;
}
