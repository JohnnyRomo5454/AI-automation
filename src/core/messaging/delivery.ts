import type { Contact, Lead } from "../crm/types.ts";
import { isRetryableHttpError, retry, type RetryOptions } from "../utils/retry.ts";
import { NoAnswerError, withTimeout } from "../utils/timeout.ts";
import { lastWhatsAppAt } from "./conversation.ts";
import type { ChannelName, MessageChannel, OutgoingMessage, SendReceipt } from "./types.ts";

/**
 * WhatsApp allows free text only during the 24 hours after the customer's last WhatsApp message.
 * Outside that window, only approved templates.
 * https://developers.facebook.com/docs/whatsapp/cloud-api/guides/send-messages
 */
export const WHATSAPP_WINDOW_MS = 24 * 60 * 60_000;

export function whatsAppWindowOpen(lead: Lead | undefined, now: Date): boolean {
  if (!lead) return false;
  const written = lead.source === "whatsapp" ? lead.createdAt : undefined;
  const last = lastWhatsAppAt(lead) ?? written;
  return last !== undefined && now.getTime() - Date.parse(last) < WHATSAPP_WINDOW_MS;
}

/**
 * Meta requires the person's opt-in before a business messages them on WhatsApp.
 * https://developers.facebook.com/documentation/business-messaging/whatsapp/getting-opt-in
 */
export interface WhatsAppConsent {
  /** Lead sources whose form says the person agrees to WhatsApp messages from the business. */
  optInSources: readonly string[];
  /** Contacts with this tag agreed too. */
  optInTag: string;
}

export function hasWhatsAppOptIn(contact: Contact, lead: Lead | undefined, consent: WhatsAppConsent): boolean {
  if (contact.tags.includes(consent.optInTag)) return true;
  if (!lead) return false;
  return (
    // They wrote to us on WhatsApp themselves.
    lastWhatsAppAt(lead) !== undefined ||
    lead.source === "whatsapp" ||
    (lead.source !== undefined && consent.optInSources.includes(lead.source))
  );
}

/** Where this channel would reach the contact. Undefined when it cannot. */
export function addressFor(channel: ChannelName, contact: Contact): string | undefined {
  if (channel === "email") return contact.email?.includes("@") ? contact.email : undefined;
  // Only numbers with a country code: guessing one could message a stranger.
  return contact.phone !== undefined && /^\+\d{8,15}$/.test(contact.phone) ? contact.phone : undefined;
}

export interface Delivered {
  channel: ChannelName;
  message: OutgoingMessage;
  /** Missing when the provider never confirmed. */
  receipt?: SendReceipt;
  /**
   * The provider got the message but its answer never came, so it may or may not have gone out.
   * It counts as sent: sending again, here or on another channel, could write to the customer twice.
   */
  unconfirmed?: true;
}

/** For the note or the task a person reads. Empty when the provider confirmed. */
export function unconfirmedNote(delivered: Delivered): string {
  return delivered.unconfirmed ? `⚠ ${delivered.channel} never confirmed it. Check that it went out: it is not sent again by itself.` : "";
}

/** The connection was open when it broke, so the request may have arrived. */
const LOST_ANSWER = new Set([
  "ECONNRESET",
  "ECONNABORTED",
  "ETIMEDOUT",
  "EPIPE",
  "UND_ERR_HEADERS_TIMEOUT",
  "UND_ERR_BODY_TIMEOUT",
  "UND_ERR_SOCKET",
]);

export function mayHaveBeenSent(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  if (error instanceof NoAnswerError) return true;
  const { name, code, cause } = error as Record<string, unknown>;
  if (name === "TimeoutError" || (typeof code === "string" && LOST_ANSWER.has(code))) return true;
  return cause !== error && mayHaveBeenSent(cause);
}

export interface Delivery {
  /** Missing when no channel could send. */
  delivered?: Delivered;
  errors: { channel: ChannelName; error: unknown }[];
}

export interface DeliverOptions {
  /** In order of preference. The next one is used when the contact has no address or sending fails. */
  channels: readonly MessageChannel[];
  contact: Contact;
  /** Writes the message for a channel, without the recipient. */
  compose: (channel: ChannelName) => Promise<Omit<OutgoingMessage, "to">>;
  timeoutMs?: number;
  retry?: RetryOptions;
}

/** Sends one message through the first channel that works. */
export async function deliver(options: DeliverOptions): Promise<Delivery> {
  const { channels, contact, compose, timeoutMs = 15_000, retry: retryOptions } = options;
  const errors: Delivery["errors"] = [];
  for (const channel of channels) {
    const to = addressFor(channel.name, contact);
    if (to === undefined) continue;
    let message: OutgoingMessage;
    try {
      message = { ...(await compose(channel.name)), to };
    } catch (error) {
      errors.push({ channel: channel.name, error });
      continue;
    }
    try {
      const receipt = await retry(() => withTimeout(channel.send(message), timeoutMs), {
        attempts: 3,
        ...retryOptions,
        shouldRetry: (error) => !mayHaveBeenSent(error) && (retryOptions?.shouldRetry ?? isRetryableHttpError)(error),
      });
      return { delivered: { channel: channel.name, message, receipt }, errors };
    } catch (error) {
      errors.push({ channel: channel.name, error });
      if (mayHaveBeenSent(error)) return { delivered: { channel: channel.name, message, unconfirmed: true }, errors };
    }
  }
  return { errors };
}
