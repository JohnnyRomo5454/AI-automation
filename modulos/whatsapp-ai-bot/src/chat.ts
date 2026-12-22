/** State of one conversation, kept in a custom field of the lead: a restart loses nothing. */
import { z } from "zod";
import type { Lead } from "../../../src/core/index.ts";

export const CHAT_FIELD = "whatsapp_bot";

const slot = z.object({ startsAt: z.string(), endsAt: z.string() });

const chatSchema = z.object({
  /**
   * - `need`: waiting to know what they want
   * - `question`: waiting for the answer to `question`
   * - `name` / `slot` / `confirm`: waiting for their name, a time, or a yes
   * - `cancel`: waiting for a yes to cancel
   * - `booked`: they have an appointment
   * - `human`: a person has the conversation and the bot is silent
   */
  state: z.enum(["need", "question", "name", "slot", "confirm", "cancel", "booked", "human"]),
  language: z.enum(["en", "es"]),
  question: z.string().optional(),
  answers: z.record(z.string(), z.string()),
  /** Times offered, in order. */
  slots: z.array(slot),
  pick: slot.optional(),
  /** Days they asked about, so "at 3" afterwards means that day. */
  days: z.array(z.string()).optional(),
  /** Choosing a new time for the appointment they have. */
  moving: z.boolean().optional(),
  misses: z.number(),
  /** Latest message ids: WhatsApp can deliver one twice. */
  seen: z.array(z.string()),
  /** Bookings made. Makes the id of the next one. */
  bookings: z.number(),
  /** While this task is open, a person has the conversation. */
  humanTaskId: z.string().optional(),
  /** "They stopped answering". Closed if they come back. */
  quietTaskId: z.string().optional(),
  replies: z.object({ since: z.string(), count: z.number() }).optional(),
});

export type Chat = z.output<typeof chatSchema>;

export const newChat = (language: Chat["language"]): Chat => ({ state: "need", language, answers: {}, slots: [], misses: 0, seen: [], bookings: 0 });

/** Undefined when the lead has none, or someone edited the field by hand. */
export function readChat(lead: Lead | undefined): Chat | undefined {
  const value = lead?.customFields[CHAT_FIELD];
  if (typeof value !== "string") return undefined;
  try {
    return chatSchema.safeParse(JSON.parse(value)).data;
  } catch {
    return undefined;
  }
}
