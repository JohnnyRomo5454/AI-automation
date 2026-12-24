/**
 * The conversation with a lead, kept in the CRM itself so every module (and every person) sees the same.
 * Notes written by the automation have no author; the ones about messages start with these marks.
 */
import type { CrmAdapter, Lead, Note } from "../crm/types.ts";
import { isOptOut, newText } from "./opt-out.ts";
import type { ChannelName } from "./types.ts";

/** Custom field of the lead: when the person last wrote to us. */
export const REPLIED_AT_FIELD = "lead_replied_at";

/** Custom field of the lead: their last WhatsApp message, which opens the 24-hour window. */
export const WHATSAPP_AT_FIELD = "lead_whatsapp_at";

/** Custom field of the contact and the lead: when the automatic first answer went out. */
export const INSTANT_REPLY_AT_FIELD = "instant_reply_at";

const REPLY_MARK = "Reply from lead";

function field(lead: Lead, name: string): string | undefined {
  const value = lead.customFields[name];
  return typeof value === "string" ? value : undefined;
}

export const lastReplyAt = (lead: Lead): string | undefined => field(lead, REPLIED_AT_FIELD);
export const lastWhatsAppAt = (lead: Lead): string | undefined => field(lead, WHATSAPP_AT_FIELD);

/** The person wrote this, not the automation. */
export const isReplyNote = (note: Note): boolean => note.body.startsWith(REPLY_MARK);

/** Text of the replies recorded in these notes, oldest first. */
export function repliesIn(notes: readonly Note[]): string[] {
  return notes
    .filter(isReplyNote)
    .map((note) => note.body.slice(note.body.indexOf("\n") + 1).trim())
    .filter(Boolean);
}

export interface Reply {
  channel: ChannelName;
  text: string;
}

export interface RecordedReply {
  /** The person asked not to be contacted: their contact is now marked. */
  optOut: boolean;
}

/** Call it from the inbound email or WhatsApp webhook. It stops follow-ups for this lead. */
export async function recordReply(crm: CrmAdapter, leadId: string, reply: Reply, at: Date): Promise<RecordedReply> {
  const lead = await crm.getLead(leadId);
  const optOut = isOptOut(reply.text);
  // Opt-out first: if a later step fails, the person is already protected.
  if (optOut) await crm.updateContact(lead.contactId, { doNotContact: true });
  await crm.updateLead(leadId, {
    customFields: {
      [REPLIED_AT_FIELD]: at.toISOString(),
      ...(reply.channel === "whatsapp" && { [WHATSAPP_AT_FIELD]: at.toISOString() }),
    },
  });
  const warning = optOut ? " · asked not to be contacted" : "";
  await crm.createNote({
    target: { type: "lead", id: leadId },
    body: `${REPLY_MARK} by ${reply.channel}${warning}\n${newText(reply.text) || "(empty message)"}`,
  });
  return { optOut };
}
