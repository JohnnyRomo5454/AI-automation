/**
 * What people write back. Each message goes to one place: the hours of a worker, the answer to a review request,
 * the bot, or the conversation of a lead. Without this door, two modules would answer the same message.
 */
import { FIELDS as REVIEW_FIELDS } from "../../modulos/google-reviews/src/index.ts";
import { readWhatsAppWebhook, whatsAppPhone, type IncomingMessage } from "../../modulos/whatsapp-ai-bot/src/index.ts";
import { recordReply, withTimeout, type Alerts, type ChannelName, type Contact, type CrmAdapter, type Logger, type MessageChannel } from "../core/index.ts";
import type { Modules } from "./modules.ts";

export interface IncomingReply {
  channel: ChannelName;
  text: string;
  /** Id of the message. The same one twice is handled once. */
  id?: string;
  leadId?: string;
  email?: string;
  phone?: string;
}

export interface InboxResult {
  handledBy: "staff-hours" | "google-reviews" | "whatsapp-ai-bot" | "lead" | "lead-capture" | "person" | "repeated";
}

interface InboxOptions {
  crm: CrmAdapter;
  alerts: Alerts;
  logger: Logger;
  now: () => Date;
  modules: Modules;
  whatsapp?: MessageChannel;
}

const REMEMBERED = 5000;

export class Inbox {
  readonly #options: InboxOptions;
  /** Providers deliver again what they think that did not arrive. */
  readonly #seen = new Map<string, Promise<InboxResult>>();

  constructor(options: InboxOptions) {
    this.#options = options;
  }

  /** Body of a WhatsApp Cloud API webhook, with its signature already checked. */
  async whatsApp(payload: unknown): Promise<{ handled: InboxResult["handledBy"][] }> {
    const handled: InboxResult["handledBy"][] = [];
    let failed = 0;
    for (const message of readWhatsAppWebhook(payload)) {
      try {
        handled.push((await this.#once(message.id, () => this.#whatsAppMessage(message))).handledBy);
      } catch (error) {
        failed++;
        this.#options.logger.error("A WhatsApp message failed", { messageId: message.id, error });
      }
    }
    // Meta sends the whole webhook again. What was handled is skipped.
    if (failed > 0) throw new Error(`${failed} WhatsApp messages failed`);
    return { handled };
  }

  reply(incoming: IncomingReply): Promise<InboxResult> {
    return this.#once(incoming.id, async () => {
      const { crm } = this.#options;
      if (incoming.leadId !== undefined) {
        const lead = await crm.getLead(incoming.leadId);
        return this.#fromContact(await crm.getContact(lead.contactId), incoming, lead.id);
      }
      const [contact] = await crm.listContacts(incoming.email !== undefined ? { email: incoming.email } : { phone: incoming.phone ?? "" });
      return contact ? this.#fromContact(contact, incoming) : this.#unknown(incoming);
    });
  }

  async #once(id: string | undefined, work: () => Promise<InboxResult>): Promise<InboxResult> {
    if (id === undefined) return work();
    const first = this.#seen.get(id);
    if (first) {
      // The first delivery may still be running. If it fails this one fails too, and the sender tries again.
      await first;
      return { handledBy: "repeated" };
    }
    const running = work();
    this.#seen.set(id, running);
    const [oldest] = this.#seen.keys();
    if (this.#seen.size > REMEMBERED && oldest !== undefined) this.#seen.delete(oldest);
    try {
      return await running;
    } catch (error) {
      this.#seen.delete(id);
      throw error;
    }
  }

  async #whatsAppMessage(message: IncomingMessage): Promise<InboxResult> {
    const { crm, modules, whatsapp } = this.#options;
    const phone = whatsAppPhone(message.from) ?? message.from;
    const text = message.text ?? "";
    if (modules.staffHours) {
      const { status, reply } = await modules.staffHours.handleMessage({ from: phone, text });
      if (status !== "ignored") {
        if (reply !== undefined && whatsapp) await withTimeout(whatsapp.send({ to: phone, body: reply, idempotencyKey: `hours:${message.id}` }), 15_000);
        return { handledBy: "staff-hours" };
      }
    }
    const [contact] = await crm.listContacts({ phone });
    if (contact && modules.reviews && text !== "" && contact.customFields[REVIEW_FIELDS.stage] === "asked") return this.#fromContact(contact, { channel: "whatsapp", text });
    if (modules.whatsAppBot) {
      await modules.whatsAppBot.handleMessage(message);
      return { handledBy: "whatsapp-ai-bot" };
    }
    const incoming: IncomingReply = { channel: "whatsapp", text: text || "(not a text message)", id: message.id, phone };
    return contact ? this.#fromContact(contact, incoming) : this.#unknown(incoming, message.name);
  }

  async #fromContact(contact: Contact, { channel, text }: IncomingReply, leadId?: string): Promise<InboxResult> {
    const { crm, modules, now } = this.#options;
    if (modules.reviews && contact.customFields[REVIEW_FIELDS.stage] === "asked") {
      await modules.reviews.recordAnswer(contact.id, { channel, text });
      return { handledBy: "google-reviews" };
    }
    const lead = leadId ?? (await crm.listLeads({ contactId: contact.id })).at(-1)?.id;
    if (lead === undefined) return this.#tell(contact, text);
    if (modules.coldReactivation) await modules.coldReactivation.recordReply(lead, { channel, text });
    else await recordReply(crm, lead, { channel, text }, now());
    return { handledBy: "lead" };
  }

  async #tell(contact: Contact, text: string): Promise<InboxResult> {
    await this.#options.crm.createTask({
      title: `Answer ${[contact.firstName, contact.lastName].filter(Boolean).join(" ")}`,
      description: text.slice(0, 1000),
      target: { type: "contact", id: contact.id },
      priority: "high",
      ...(contact.ownerId !== undefined && { assigneeId: contact.ownerId }),
    });
    return { handledBy: "person" };
  }

  /** Nobody in the CRM: a new lead, or at least somebody hears about it. */
  async #unknown({ channel, text, email, phone, id }: IncomingReply, name?: string): Promise<InboxResult> {
    const { modules, alerts } = this.#options;
    if (modules.leadCapture) {
      const result = await modules.leadCapture.capture({
        source: channel,
        extra: {},
        message: text,
        ...(id !== undefined && { externalId: id }),
        ...(name !== undefined && { firstName: name }),
        ...(email !== undefined && { email }),
        ...(phone !== undefined && { phone }),
      });
      if (result.status !== "rejected") return { handledBy: "lead-capture" };
    }
    await alerts.send({ level: "warning", title: "Somebody new wrote", message: `By ${channel}, from ${email ?? phone ?? "an unknown address"}: ${text.slice(0, 500)}` });
    return { handledBy: "person" };
  }
}
