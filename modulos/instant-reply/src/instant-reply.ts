import {
  createLogger,
  deliver,
  detectLanguage,
  draftProblem,
  fillTemplate,
  formatOpening,
  hasWhatsAppOptIn,
  hasUnknownNumber,
  isWithinBusinessHours,
  KeyedQueue,
  nextOpening,
  safeName,
  safeValue,
  whatsAppTemplate,
  whatsAppWindowOpen,
  withTimeout,
  addressFor,
  type AiAdapter,
  type Alerts,
  type ChannelName,
  type Contact,
  type CrmAdapter,
  type CustomFieldValue,
  type Language,
  type Lead,
  type Logger,
  type MessageChannel,
  type OutgoingMessage,
  type RetryOptions,
  type TemplateValues,
  INSTANT_REPLY_AT_FIELD,
  unconfirmedNote,
} from "../../../src/core/index.ts";
import { parseConfig, type InstantReplyConfig } from "./config.ts";

/** - `ai`: drafted by AI. - `template`: fixed text. - `whatsapp_template`: approved WhatsApp template. */
export type WrittenBy = "ai" | "template" | "whatsapp_template";

export interface SentReply {
  status: "sent";
  leadId: string;
  channel: ChannelName;
  writtenBy: WrittenBy;
  language: Language;
  afterHours: boolean;
  /** From the moment the lead was created until the provider accepted the message. */
  seconds: number;
  message: OutgoingMessage;
  /** Why the AI draft was not used, when AI is on. */
  aiProblem?: string;
}

export type SkipReason =
  | "not_new"
  | "source"
  | "too_old"
  | "already_replied"
  | "do_not_contact"
  | "cooldown"
  | "no_channel";

export interface SkippedReply {
  status: "skipped";
  leadId: string;
  reason: SkipReason;
}

export interface FailedReply {
  status: "failed";
  leadId: string;
  error: unknown;
}

export type ReplyResult = SentReply | SkippedReply | FailedReply;

export interface InstantReplyOptions {
  crm: CrmAdapter;
  ai: AiAdapter;
  channels: readonly MessageChannel[];
  /** Raw or parsed config. Validated here. */
  config?: unknown;
  /** Tells the salesperson when a lead got no reply. */
  alerts?: Alerts;
  logger?: Logger;
  now?: () => Date;
  retry?: RetryOptions;
  /** Called after each lead, also the ones that arrive by event. */
  onResult?: (result: ReplyResult) => void;
}

/** Fields written on the lead and the contact. */
const STATE_FIELD = "instant_reply";
const SECONDS_FIELD = "instant_reply_seconds";

const HOUR = 3_600_000;

export class InstantReply {
  readonly #crm: CrmAdapter;
  readonly #ai: AiAdapter;
  readonly #channels: readonly MessageChannel[];
  readonly #config: InstantReplyConfig;
  readonly #alerts: Alerts | undefined;
  readonly #logger: Logger;
  readonly #now: () => Date;
  readonly #retry: RetryOptions;
  readonly #onResult: ((result: ReplyResult) => void) | undefined;
  /** Several people at once, and one lead of each person at a time: the same one delivered twice is answered once. */
  readonly #queue: KeyedQueue;

  constructor(options: InstantReplyOptions) {
    this.#crm = options.crm;
    this.#ai = options.ai;
    this.#config = parseConfig(options.config);
    this.#queue = new KeyedQueue({ concurrency: this.#config.concurrency });
    this.#alerts = options.alerts;
    this.#logger = options.logger ?? createLogger({ scope: "instant-reply" });
    this.#now = options.now ?? (() => new Date());
    this.#retry = options.retry ?? {};
    this.#onResult = options.onResult;
    this.#channels = this.#config.channels.flatMap((name) => options.channels.filter((channel) => channel.name === name));
    if (this.#channels.length === 0) throw new Error(`No channel given for: ${this.#config.channels.join(", ")}`);
  }

  /**
   * Replies to every `lead.created`. It only queues the work, so it never delays whoever created the lead.
   * Returns the function that stops listening.
   */
  start(): () => void {
    return this.#crm.on("lead.created", (event) => {
      // `reply` does not throw; this covers an `onResult` of yours that does.
      this.#replyTo(event.record.contactId, event.record.id).catch((error: unknown) => this.#logger.error("Instant reply handler failed", { error }));
    });
  }

  /** Replies to one lead. Safe to call twice. It never throws: failures come back as a result. */
  async reply(leadId: string): Promise<ReplyResult> {
    // When the lead cannot be read, the reply itself says why.
    const person = await this.#crm.getLead(leadId).then(({ contactId }) => contactId, () => leadId);
    return this.#replyTo(person, leadId);
  }

  #replyTo(contactId: string, leadId: string): Promise<ReplyResult> {
    return this.#queue.add([contactId], async () => {
      let result: ReplyResult;
      try {
        result = await this.#process(leadId);
      } catch (error) {
        this.#logger.error("Instant reply failed", { leadId, error });
        await this.#alert(leadId, undefined, "The reply could not be completed. Check this lead and contact them if nothing was sent.");
        result = { status: "failed", leadId, error };
      }
      this.#onResult?.(result);
      return result;
    });
  }

  /** Resolves when every queued lead has been handled. */
  onIdle(): Promise<void> {
    return this.#queue.onIdle();
  }

  /** Compose for human review without reserving or delivering a message. */
  async proposeEmail(lead: Lead, contact: Contact, message: string) {
    if (contact.doNotContact || !contact.email) return undefined;
    const now = this.#now();
    const language = await this.#language({ ...lead, message }, contact);
    const closed = !isWithinBusinessHours(now, this.#config.businessHours);
    const values = await this.#values(lead, contact, language, closed, now);
    const proposal = await this.#compose("email", lead, language, closed, values, message);
    if (proposal.writtenBy === "ai" && hasUnknownNumber(proposal.message.body, [values.opensAt])) return undefined;
    return proposal;
  }

  async #process(leadId: string): Promise<ReplyResult> {
    const lead = await this.#crm.getLead(leadId);
    const contact = await this.#crm.getContact(lead.contactId);
    const skip = (reason: SkipReason): SkippedReply => {
      this.#logger.info("No instant reply", { leadId, reason });
      return { status: "skipped", leadId, reason };
    };

    const state = lead.customFields[STATE_FIELD];
    if (state === "sending" || state === "sent") return skip("already_replied");
    if (lead.status !== "new") return skip("not_new");
    const { sources, maxLeadAgeMinutes, cooldownHours } = this.#config.rules;
    if (sources.length > 0 && !sources.includes(lead.source ?? "")) return skip("source");
    const now = this.#now();
    if (now.getTime() - Date.parse(lead.createdAt) > maxLeadAgeMinutes * 60_000) return skip("too_old");
    if (contact.doNotContact) {
      await this.#note(lead, "No automatic reply: this contact asked not to be contacted.");
      return skip("do_not_contact");
    }
    const previous = contact.customFields[INSTANT_REPLY_AT_FIELD];
    if (typeof previous === "string" && now.getTime() - Date.parse(previous) < cooldownHours * HOUR) {
      return skip("cooldown");
    }

    const channels = this.#channels.filter(
      (channel) =>
        addressFor(channel.name, contact) !== undefined &&
        (channel.name !== "whatsapp" || hasWhatsAppOptIn(contact, lead, this.#config.whatsapp)),
    );
    if (channels.length === 0) {
      await this.#note(lead, "No automatic reply: no email, and no WhatsApp number with opt-in.");
      await this.#alert(leadId, lead.ownerId, "No channel to reply automatically. Please call this lead.");
      return skip("no_channel");
    }

    const language = await this.#language(lead, contact);
    const afterHours = !isWithinBusinessHours(now, this.#config.businessHours);
    const values = await this.#values(lead, contact, language, afterHours, now);

    // Marked before sending: if something breaks halfway, a lead is never answered twice.
    await this.#crm.updateLead(leadId, { customFields: { [STATE_FIELD]: "sending" } });
    await this.#crm.updateContact(contact.id, { customFields: { [INSTANT_REPLY_AT_FIELD]: now.toISOString() } });

    const written = new Map<ChannelName, { writtenBy: WrittenBy; aiProblem?: string }>();
    const { delivered, errors } = await deliver({
      channels,
      contact,
      retry: this.#retry,
      compose: async (channel) => {
        const { message, ...how } = await this.#compose(channel, lead, language, afterHours, values);
        written.set(channel, how);
        return { ...message, idempotencyKey: `instant-reply:${leadId}` };
      },
    });

    if (!delivered) {
      await this.#release(lead, contact, previous ?? null);
      const reason = errors.map(({ channel, error }) => `${channel}: ${String(error)}`).join("; ");
      await this.#note(lead, `⚠ Automatic reply failed. ${reason}`);
      await this.#alert(leadId, lead.ownerId, "The automatic reply failed. Please contact this lead.");
      return { status: "failed", leadId, error: errors[0]?.error };
    }

    const sentAt = this.#now();
    const seconds = Math.max(0, Math.round((sentAt.getTime() - Date.parse(lead.createdAt)) / 100) / 10);
    const how = written.get(delivered.channel) ?? { writtenBy: "template" as const };
    await this.#crm.updateLead(leadId, {
      customFields: { [STATE_FIELD]: "sent", [INSTANT_REPLY_AT_FIELD]: sentAt.toISOString(), [SECONDS_FIELD]: seconds },
    });
    await this.#note(lead, [this.#noteBody(delivered.channel, delivered.message, how, seconds), unconfirmedNote(delivered)].filter(Boolean).join("\n\n"));
    // Nobody knows if the lead got an answer, and a new lead cannot wait.
    if (delivered.unconfirmed) await this.#alert(leadId, lead.ownerId, "The automatic reply was not confirmed. Please contact this lead.");
    this.#logger.info("Instant reply sent", { leadId, channel: delivered.channel, seconds });

    return {
      status: "sent",
      leadId,
      channel: delivered.channel,
      writtenBy: how.writtenBy,
      language,
      afterHours,
      seconds,
      message: delivered.message,
      ...(how.aiProblem !== undefined && { aiProblem: how.aiProblem }),
    };
  }

  /** The contact's language, or the one they wrote in. It is saved so follow-ups use it too. */
  async #language(lead: Lead, contact: Contact): Promise<Language> {
    const known = contact.language?.slice(0, 2).toLowerCase();
    if (known === "en" || known === "es") return known;
    const text = [lead.message, lead.service].filter(Boolean).join(" ");
    const language = detectLanguage(text, this.#config.defaultLanguage);
    if (text !== "" && contact.language === undefined) await this.#crm.updateContact(contact.id, { language });
    return language;
  }

  /** Facts a message may use. What the person typed is cleaned first. */
  async #values(
    lead: Lead,
    contact: Contact,
    language: Language,
    afterHours: boolean,
    now: Date,
  ): Promise<TemplateValues> {
    const owner = lead.ownerId === undefined ? undefined : await this.#crm.getUser(lead.ownerId).catch(() => undefined);
    const hours = this.#config.businessHours;
    const opening = afterHours ? nextOpening(now, hours) : undefined;
    return {
      firstName: safeName(contact.firstName),
      service: safeValue(lead.service),
      company: this.#config.company,
      agent: owner?.active ? owner.name.split(" ")[0] : undefined,
      opensAt: opening && formatOpening(opening, hours, language),
    };
  }

  async #compose(
    channel: ChannelName,
    lead: Lead,
    language: Language,
    afterHours: boolean,
    values: TemplateValues,
    inbound?: string,
  ): Promise<{ message: Omit<OutgoingMessage, "to">; writtenBy: WrittenBy; aiProblem?: string }> {
    const templates = this.#config.templates[language];

    // Starting a WhatsApp conversation takes an approved template: free text would be rejected.
    if (channel === "whatsapp" && !whatsAppWindowOpen(lead, this.#now())) {
      const template = afterHours ? templates.whatsappAfterHours : templates.whatsappReply;
      return {
        message: whatsAppTemplate(template, values, language),
        writtenBy: "whatsapp_template",
      };
    }

    const fixed = afterHours ? templates.afterHours : templates.reply;
    const subject = (): string => fillTemplate(fixed.subject, values);
    let aiProblem: string | undefined;

    if (this.#config.ai.enabled) {
      try {
        const draft = await withTimeout(
          this.#ai.draft({
            purpose: afterHours ? "lead_reply_after_hours" : "lead_reply",
            language,
            channel,
            tone: this.#config.ai.tone,
            context: { ...values, ...(inbound && { message: inbound }) },
          }),
          this.#config.ai.timeoutMs,
        );
        aiProblem = draftProblem([draft.subject, draft.body].filter(Boolean).join("\n"), [this.#config.company]);
        if (aiProblem === undefined) {
          return {
            message: { body: draft.body, ...(channel === "email" && { subject: draft.subject || subject() }) },
            writtenBy: "ai",
          };
        }
        aiProblem = `the draft ${aiProblem}`;
      } catch (error) {
        aiProblem = "the AI did not answer";
        this.#logger.warn("AI draft failed, using the template", { leadId: lead.id, error });
      }
    }

    return {
      message: { body: fillTemplate(fixed.body, values), ...(channel === "email" && { subject: subject() }) },
      writtenBy: "template",
      ...(aiProblem !== undefined && { aiProblem }),
    };
  }

  /** Nothing was sent: the lead can be tried again. */
  async #release(lead: Lead, contact: Contact, previous: CustomFieldValue): Promise<void> {
    await this.#crm.updateLead(lead.id, { customFields: { [STATE_FIELD]: "failed" } });
    await this.#crm.updateContact(contact.id, { customFields: { [INSTANT_REPLY_AT_FIELD]: previous } });
  }

  #noteBody(
    channel: ChannelName,
    message: OutgoingMessage,
    how: { writtenBy: WrittenBy; aiProblem?: string },
    seconds: number,
  ): string {
    const source = {
      ai: "AI draft",
      template: "fixed template",
      whatsapp_template: `WhatsApp template ${message.template?.name ?? ""}`,
    }[how.writtenBy];
    const lines = [`Instant reply sent by ${channel} to ${message.to} in ${seconds} s (${source})`];
    if (seconds > this.#config.rules.targetSeconds) lines.push(`⚠ Slower than ${this.#config.rules.targetSeconds} s`);
    if (how.aiProblem !== undefined) lines.push(`AI not used: ${how.aiProblem}.`);
    if (message.subject !== undefined) lines.push(`Subject: ${message.subject}`);
    return [...lines, "", message.body].join("\n");
  }

  async #note(lead: Lead, body: string): Promise<void> {
    await this.#crm.createNote({ target: { type: "lead", id: lead.id }, body });
  }

  async #alert(leadId: string, ownerId: string | undefined, message: string): Promise<void> {
    await this.#alerts?.send({
      level: "warning",
      title: "Lead waiting for a reply",
      message,
      ...(ownerId !== undefined && { recipients: [ownerId] }),
      context: { leadId },
    });
  }
}
