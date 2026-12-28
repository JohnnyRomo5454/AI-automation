import {
  createLogger,
  CrmNotFoundError,
  deliver,
  detectLanguage,
  fillTemplate,
  formatDateTime,
  formatOpening,
  isOptOut,
  isWithinBusinessHours,
  lastWhatsAppAt,
  localDate,
  MemoryQueue,
  nextOpening,
  recordReply,
  repliesIn,
  safeName,
  whatsAppWindowOpen,
  withoutContactData,
  withTimeout,
  type AiAdapter,
  type Alerts,
  type Appointment,
  type Contact,
  type CrmAdapter,
  type Language,
  type Lead,
  type Logger,
  type MessageChannel,
  type RetryOptions,
  type Task,
  type TemplateValues,
} from "../../../src/core/index.ts";
import { bookingOf, type Appointments } from "../../appointments/src/index.ts";
import type { LeadCapture } from "../../lead-capture/src/index.ts";
import { CHAT_FIELD, newChat, readChat, type Chat } from "./chat.ts";
import { parseConfig, say, type Question, type QuestionOption, type WhatsAppBotConfig } from "./config.ts";
import { choiceIn, freeSlots, isAnyTime, matchesWish, spread, wishIn, type Slot, type Wish } from "./slots.ts";
import { DEFAULT_TEXTS, type TextName } from "./texts.ts";
import { asksForPerson, decisionIn, faqsIn, isGreeting, mentions, optionIn, understand, understandByRules, type Intent } from "./understand.ts";
import { readWhatsAppWebhook, whatsAppPhone, type IncomingMessage } from "./webhook.ts";

/** Why a person takes over. */
export type HandoverReason =
  | "asked"
  /** They used a word of `handover.always`. */
  | "sensitive"
  | "upset"
  /** A question that is not in the FAQ. */
  | "unknown_question"
  | "not_understood"
  | "not_a_fit"
  | "no_free_times"
  /** An appointment the bot did not book. */
  | "other_appointment"
  | "booking_failed"
  | "do_not_contact"
  | "late_message"
  | "not_sent"
  | "too_many_messages";

export interface BotResult {
  /**
   * - `replied`: the bot answered
   * - `handed_over`: a person has a task, and the customer was told when it was possible
   * - `waiting`: a person has the conversation; the message is in the CRM and the bot says nothing
   * - `opted_out`: they asked not to be contacted
   * - `repeated` / `ignored`: nothing was written
   */
  status: "replied" | "handed_over" | "waiting" | "opted_out" | "repeated" | "ignored";
  leadId?: string;
  state?: Chat["state"];
  reply?: string;
  reason?: HandoverReason;
  taskId?: string;
  appointmentId?: string;
}

export interface WebhookResult {
  messageId: string;
  result?: BotResult;
  /** This one failed. Answer the webhook with an error so Meta sends it again: the ones already answered are skipped. */
  error?: unknown;
}

export interface QuietReport {
  quiet: { leadId: string; taskId: string }[];
  failed: { leadId: string; error: unknown }[];
}

export interface WhatsAppBotOptions {
  crm: CrmAdapter;
  ai: AiAdapter;
  /** Saves and scores the lead. Share the instance with your forms: it keeps contacts from being duplicated. */
  leads: LeadCapture;
  /** Books, moves and cancels, and sends the reminders. Share the instance with your booking webhooks. */
  appointments: Appointments;
  whatsapp: MessageChannel;
  /** Return the proposed text for approval without recording a delivery. */
  reviewReplies?: boolean;
  /** Told when a person is needed. */
  alerts?: Alerts;
  /** Raw or parsed config. Validated here. */
  config?: unknown;
  logger?: Logger;
  now?: () => Date;
  retry?: RetryOptions;
}

/** One message being answered. */
interface Turn {
  phone: string;
  text: string;
  messageId: string;
  chat: Chat;
  lead: Lead;
  contact: Contact;
  /** Their next appointment, whoever booked it. */
  appointment?: Appointment;
  parts: string[];
  /** The lead already has this text: it was their first message. */
  captured: boolean;
  missed: boolean;
  handover?: HandoverReason;
  appointmentId?: string;
}

const HOUR = 3_600_000;
const MAX_TEXT = 2000;
const MAX_ANSWER = 300;
const SEEN = 30;
const BOT = "WhatsApp bot";

const REASONS: Record<HandoverReason, string> = {
  asked: "They asked for a person",
  sensitive: "They wrote about something that always goes to a person",
  upset: "They are upset",
  unknown_question: "They asked something that is not in the FAQ",
  not_understood: "The bot did not understand them",
  not_a_fit: "What they need may not be something you do. Check it",
  no_free_times: "There are no free times to offer",
  other_appointment: "They want to change an appointment that the bot did not book",
  booking_failed: "The appointment could not be saved. Book it by hand",
  do_not_contact: "They asked not to be contacted before, and wrote again. The bot did not answer",
  late_message: "Their message arrived late, outside the 24 hours WhatsApp allows. The bot did not answer",
  not_sent: "WhatsApp did not accept the bot's reply",
  too_many_messages: "Too many messages in a day. It may be another bot",
};
const HANDOVER_TEXT: Partial<Record<HandoverReason, TextName>> = { upset: "humanUpset", unknown_question: "humanUnknown", not_a_fit: "humanNotAFit" };
/** No message to the customer. */
const SILENT = new Set<HandoverReason>(["do_not_contact", "late_message", "not_sent", "too_many_messages"]);
const URGENT = new Set<HandoverReason>(["asked", "upset", "booking_failed", "not_sent"]);

const isOpen = (lead: Lead): boolean => lead.status !== "converted" && lead.status !== "unqualified";
const isUpcoming = ({ status }: Appointment): boolean => status === "scheduled" || status === "confirmed";
const fullName = (contact: Contact): string => [contact.firstName, contact.lastName].filter(Boolean).join(" ");
const inProgress = (chat: Chat): boolean => chat.state !== "booked" && chat.state !== "human";

export class WhatsAppBot {
  readonly #crm: CrmAdapter;
  readonly #ai: AiAdapter;
  readonly #leads: LeadCapture;
  readonly #appointments: Appointments;
  readonly #whatsapp: MessageChannel;
  readonly #reviewReplies: boolean;
  readonly #alerts: Alerts | undefined;
  readonly #config: WhatsAppBotConfig;
  readonly #logger: Logger;
  readonly #now: () => Date;
  readonly #retry: RetryOptions;
  /** One message at a time per customer. Others do not wait. */
  readonly #conversations = new Map<string, MemoryQueue>();
  /** One booking at a time: two customers must not get the same hour. */
  readonly #bookings = new MemoryQueue({ concurrency: 1 });

  constructor(options: WhatsAppBotOptions) {
    if (options.whatsapp.name !== "whatsapp") throw new Error("The bot needs a WhatsApp channel");
    this.#crm = options.crm;
    this.#ai = options.ai;
    this.#leads = options.leads;
    this.#appointments = options.appointments;
    this.#whatsapp = options.whatsapp;
    this.#reviewReplies = options.reviewReplies ?? false;
    this.#alerts = options.alerts;
    this.#config = parseConfig(options.config);
    this.#logger = options.logger ?? createLogger({ scope: "whatsapp-ai-bot" });
    this.#now = options.now ?? (() => new Date());
    this.#retry = options.retry ?? {};
  }

  /** Body of a WhatsApp Cloud API webhook. Check its signature first: see `verifyWhatsAppSignature`. */
  async handleWebhook(payload: unknown): Promise<WebhookResult[]> {
    const results: WebhookResult[] = [];
    for (const message of readWhatsAppWebhook(payload)) {
      try {
        results.push({ messageId: message.id, result: await this.handleMessage(message) });
      } catch (error) {
        this.#logger.error("WhatsApp message failed", { messageId: message.id, error });
        results.push({ messageId: message.id, error });
      }
    }
    return results;
  }

  /** Entry point for any other WhatsApp provider, once converted to `IncomingMessage`. */
  async handleMessage(message: IncomingMessage): Promise<BotResult> {
    const phone = whatsAppPhone(message.from);
    if (phone === undefined) {
      this.#logger.warn("Message without a usable phone", { messageId: message.id });
      return { status: "ignored" };
    }
    return this.#inOrder(phone, () => this.#receive(phone, message));
  }

  async #inOrder<T>(phone: string, job: () => Promise<T>): Promise<T> {
    const queue = this.#conversations.get(phone) ?? new MemoryQueue({ concurrency: 1 });
    this.#conversations.set(phone, queue);
    try {
      return await queue.add(job);
    } finally {
      if (queue.running + queue.waiting === 0) this.#conversations.delete(phone);
    }
  }

  async #receive(phone: string, message: IncomingMessage): Promise<BotResult> {
    const text = (message.text ?? "").trim().slice(0, MAX_TEXT);
    const now = this.#now();
    const leads = await this.#leadsOf(phone);
    // Also in closed leads: WhatsApp can deliver again for days.
    const answered = leads.find((item) => readChat(item)?.seen.includes(message.id));
    if (answered) return { status: "repeated", leadId: answered.id };
    let lead = leads.findLast((item) => isOpen(item) && readChat(item)) ?? leads.findLast(isOpen);
    const isNew = readChat(lead) === undefined;
    if (isNew) {
      const captured = await this.#capture(phone, message, isGreeting(text) || isOptOut(text) ? "" : text);
      if (captured === undefined) return { status: "ignored" };
      lead = await this.#crm.getLead(captured);
    }
    if (!lead) return { status: "ignored" };
    const saved = readChat(lead);

    // A late delivery must not look like a message of now: the 24-hour window counts from when it was written.
    const at = message.at && message.at < now ? message.at : now;
    const { optOut } = await recordReply(this.#crm, lead.id, { channel: "whatsapp", text: text || "(not a text message)" }, at);
    lead = await this.#crm.getLead(lead.id);
    const contact = await this.#crm.getContact(lead.contactId);
    const language = saved?.language ?? (contact.language === "es" || contact.language === "en" ? contact.language : this.#config.defaultLanguage);
    const chat = saved ?? newChat(language);
    // The answer to an open question can be a Spanish street name in an English conversation.
    if (chat.state !== "question" && chat.state !== "name") chat.language = detectLanguage(text, chat.language);
    chat.seen = [...chat.seen, message.id].slice(-SEEN);
    if (optOut) {
      await this.#save(lead, chat);
      return { status: "opted_out", leadId: lead.id, state: chat.state };
    }

    if (chat.quietTaskId !== undefined) {
      await this.#closeTask(chat.quietTaskId);
      delete chat.quietTaskId;
    }
    if (chat.state === "human") {
      if (chat.humanTaskId !== undefined && (await this.#isTaskOpen(chat.humanTaskId))) {
        await this.#save(lead, chat);
        return { status: "waiting", leadId: lead.id, state: "human", taskId: chat.humanTaskId };
      }
      // The person finished and closed the task: the bot is back.
      Object.assign(chat, { ...newChat(chat.language), seen: chat.seen, bookings: chat.bookings, replies: chat.replies });
      delete chat.humanTaskId;
      delete chat.moving;
    }

    const appointment = await this.#upcoming(contact.id);
    // With nothing left to move, the next booking is a new one.
    if (!appointment) delete chat.moving;
    if (chat.state === "need" && appointment) chat.state = "booked";
    // It was cancelled, or it is over: start again.
    if ((chat.state === "booked" || chat.state === "cancel") && !appointment) Object.assign(chat, { state: "need", answers: {} });

    const turn: Turn = { phone, text, messageId: message.id, chat, lead, contact, ...(appointment && { appointment }), parts: [], captured: isNew && !isGreeting(text), missed: false };
    if (contact.doNotContact) turn.handover = "do_not_contact";
    else if (!whatsAppWindowOpen(lead, now)) turn.handover = "late_message";
    else if (!this.#countReply(chat, now)) turn.handover = "too_many_messages";
    else {
      await this.#decide(turn);
      chat.misses = turn.missed ? chat.misses + 1 : 0;
      if (turn.missed && chat.misses >= this.#config.handover.maxMisses) turn.handover ??= "not_understood";
      // With a person coming, there is no assistant to introduce.
      if (isNew && !turn.handover) turn.parts.unshift(this.#text(chat, "greeting", { firstName: safeName(turn.contact.firstName) }));
    }
    return this.#finish(turn);
  }

  async #leadsOf(phone: string): Promise<Lead[]> {
    const [contact] = await this.#crm.listContacts({ phone });
    return contact ? this.#crm.listLeads({ contactId: contact.id }) : [];
  }

  /** `lead-capture` finds or creates the contact and the lead, assigns it and scores it. */
  async #capture(phone: string, message: IncomingMessage, text: string): Promise<string | undefined> {
    // Profile names come with emojis and slogans.
    const [firstName, ...rest] = (message.name ?? "").replace(/[^\p{L}\p{M}'’. -]/gu, " ").trim().split(/\s+/).filter(Boolean);
    const result = await this.#leads.capture({
      source: "whatsapp",
      externalId: message.id,
      phone,
      ...(firstName !== undefined && safeName(firstName) !== undefined && { firstName, lastName: rest.join(" ") || undefined }),
      ...(text !== "" && { message: text }),
      extra: {},
    });
    return result.status === "rejected" ? undefined : result.leadId;
  }

  async #upcoming(contactId: string): Promise<Appointment | undefined> {
    const appointments = await this.#crm.listAppointments({ contactId, from: this.#now().toISOString() });
    return appointments.filter(isUpcoming).sort((a, b) => a.startsAt.localeCompare(b.startsAt))[0];
  }

  #countReply(chat: Chat, now: Date): boolean {
    const day = chat.replies && now.getTime() - Date.parse(chat.replies.since) < 24 * HOUR ? chat.replies : { since: now.toISOString(), count: 0 };
    chat.replies = { ...day, count: day.count + 1 };
    return chat.replies.count <= this.#config.maxRepliesPerDay;
  }

  // --- Deciding -----------------------------------------------------------------------------------------------------

  async #decide(turn: Turn): Promise<void> {
    const { chat, text } = turn;
    if (text === "") {
      turn.parts.push(this.#text(chat, "onlyText"));
      return this.#miss(turn);
    }
    // Fixed rules first: these work whatever the AI thinks.
    if (mentions(text, this.#config.handover.always)) turn.handover = "sensitive";
    if (asksForPerson(text)) turn.handover = "asked";
    if (turn.handover) return;
    if (isGreeting(text)) return this.#ask(turn);
    if (await this.#directAnswer(turn)) return;

    const options = chat.state === "need" ? this.#config.questions.flatMap((item) => (item.options ?? []).map(withoutYesNo)) : this.#question(chat)?.options;
    const { intent, confidence } = await understand(
      this.#ai,
      { text, config: this.#config, asked: this.#asked(chat), ...(options && { options }) },
      this.#logger,
    );
    if (intent === "human" || intent === "upset") {
      turn.handover = intent === "human" ? "asked" : "upset";
      return;
    }
    const sure = confidence >= this.#config.ai.minConfidence;
    await this.#act(turn, sure ? intent : "unclear");
  }

  /** What needs no AI: a number, a yes, a day. */
  async #directAnswer(turn: Turn): Promise<boolean> {
    const { chat, text } = turn;
    if (chat.state === "question") {
      const options = this.#question(chat)?.options ?? [];
      const choice = choiceIn(text, options.length);
      const decision = decisionIn(text);
      const option = choice === undefined ? options.find((item) => decision && isYesNo(item, decision)) : options[choice - 1];
      if (option) await this.#answer(turn, option.value);
      return option !== undefined;
    }
    if (chat.state === "cancel") {
      const decision = /^\W*cancel\w*\W*$/i.test(text) ? "yes" : decisionIn(text);
      if (decision === "yes") await this.#cancel(turn);
      if (decision === "no") {
        chat.state = "booked";
        turn.parts.push(this.#text(chat, "kept", this.#appointmentValues(turn)));
      }
      return decision !== undefined;
    }
    if (chat.state === "confirm") {
      const decision = /^\W*cancel/i.test(text) ? undefined : decisionIn(text);
      if (decision === "yes") await this.#book(turn);
      if (decision === "no") {
        chat.slots = chat.slots.filter((slot) => slot.startsAt !== chat.pick?.startsAt);
        if (chat.slots.length === 0) await this.#offer(turn, { other: true });
        else {
          chat.state = "slot";
          delete chat.pick;
          await this.#ask(turn);
        }
      }
      if (decision !== undefined) return true;
    }
    if (chat.state !== "slot" && chat.state !== "confirm") return false;
    const agreed = chat.state === "slot" && decisionIn(text) === "yes";
    // "Yes" to several times says nothing about which one.
    const choice = chat.state !== "slot" ? undefined : (agreed && chat.slots.length === 1) || (isAnyTime(text) && !this.#wish(text)) ? 1 : choiceIn(text, chat.slots.length);
    const pick = choice === undefined ? undefined : chat.slots[choice - 1];
    if (pick) {
      this.#propose(turn, pick);
      return true;
    }
    if (agreed) {
      this.#miss(turn, "pickOne");
      return true;
    }
    const wish = this.#wish(text) ?? (decisionIn(text) === "no" ? { other: true } : undefined);
    // "Are you open on Saturday?" is a question, and "waiting since Monday!" a complaint: those need to be understood.
    const other = understandByRules({ text, config: this.#config, asked: "" }).intent;
    if (!wish || text.includes("?") || !["unclear", "book", "change", "greeting", "thanks"].includes(other)) return false;
    await this.#choose(turn, wish);
    return true;
  }

  #wish(text: string): Wish | undefined {
    return wishIn(text, this.#now(), this.#config.businessHours.timezone, this.#config.appointment.daysAhead);
  }

  async #act(turn: Turn, intent: Intent): Promise<void> {
    const { chat, text, appointment } = turn;
    const faqs = intent.startsWith("faq:") ? [...new Set([intent.slice(4), ...faqsIn(text, this.#config.faq)])] : intent === "unclear" ? faqsIn(text, this.#config.faq) : [];
    if (faqs.length > 0) return this.#answerFaqs(turn, faqs);
    if (intent.startsWith("option:")) return chat.state === "need" ? this.#need(turn) : this.#answer(turn, intent.slice("option:".length));

    switch (intent) {
      case "thanks":
        turn.parts.push(this.#text(chat, "thanks"));
        return chat.state === "booked" ? undefined : this.#ask(turn);
      case "off_topic":
        turn.parts.push(this.#text(chat, "offTopic"));
        return this.#miss(turn);
      case "unknown_question":
        turn.handover = "unknown_question";
        return;
      case "cancel":
      case "change":
        return this.#changeAppointment(turn, intent);
      default:
    }

    switch (chat.state) {
      case "need":
        // "Can you fix my roof?" is a need, not a question about the business.
        if (intent === "book" || intent === "answer" || this.#saidIn(text).length > 0) return this.#need(turn);
        if (text.includes("?")) turn.handover = "unknown_question";
        else if ((text.match(/\p{L}+/gu) ?? []).length >= 2) return this.#need(turn);
        else return this.#miss(turn);
        return;
      case "question": {
        const { options } = this.#question(chat) ?? {};
        if (!options && (intent === "answer" || !text.includes("?"))) return this.#answer(turn, text.slice(0, MAX_ANSWER));
        const option = options && optionIn(text, options);
        if (option) return this.#answer(turn, option.value);
        if (text.includes("?")) turn.handover = "unknown_question";
        else this.#miss(turn, "pickOne");
        return;
      }
      case "name": {
        const words = text.replace(/^(?:(?:hi|hello|hola),? )?(?:my name is|i am|i'm|it's|this is|me llamo|mi nombre es|soy)\s+/i, "").split(/\s+/);
        const firstName = words.length <= 4 ? safeName(words[0]) : undefined;
        if (firstName === undefined) return this.#miss(turn);
        const lastName = words.slice(1).join(" ").replace(/[^\p{L}\p{M}'’. -]/gu, "");
        turn.contact = await this.#crm.updateContact(turn.contact.id, { firstName, ...(lastName && { lastName }) });
        return this.#next(turn);
      }
      case "slot":
      case "confirm": {
        const wish = this.#wish(text);
        if (wish) return this.#choose(turn, wish);
        if (intent === "book") return this.#ask(turn);
        if (text.includes("?")) turn.handover = "unknown_question";
        else this.#miss(turn);
        return;
      }
      default: {
        // "Could it be Monday instead?"
        const wish = this.#wish(text);
        if (intent !== "answer" && (wish?.days ?? wish?.at)) return this.#changeAppointment(turn, "change");
        if (intent === "book" && appointment) {
          turn.parts.push(this.#text(chat, "existing", this.#appointmentValues(turn)));
          return;
        }
        if (text.includes("?")) turn.handover = "unknown_question";
        else if (decisionIn(text) === undefined) this.#miss(turn);
        else turn.parts.push(this.#text(chat, "thanks"));
      }
    }
  }

  /** Word for word from the config. */
  async #answerFaqs(turn: Turn, ids: readonly string[]): Promise<void> {
    const { chat, text } = turn;
    const answers = this.#config.faq.filter((entry) => ids.includes(entry.id)).slice(0, 3);
    turn.parts.push(...answers.map((entry) => say(entry.answer, chat.language)));
    if (chat.state === "booked") return;
    // "My roof leaks, how much is a repair?" also says what they need.
    if (chat.state === "need" && this.#saidIn(text).length === 0) turn.parts.push(this.#text(chat, "offer"));
    else if (chat.state === "need") await this.#need(turn);
    else await this.#ask(turn);
  }

  /** The bot did not understand. It asks again; after a few, a person takes over. */
  #miss(turn: Turn, hint: TextName = "unclear"): void {
    turn.missed = true;
    if (turn.chat.misses + 1 >= this.#config.handover.maxMisses) return;
    if (turn.parts.length === 0) turn.parts.push(this.#text(turn.chat, hint));
    const pending = this.#pending(turn);
    if (pending !== undefined) turn.parts.push(pending);
  }

  // --- Qualifying ---------------------------------------------------------------------------------------------------

  #question(chat: Chat): Question | undefined {
    return chat.state === "question" ? this.#config.questions.find((item) => item.id === chat.question) : undefined;
  }

  /** Answers to closed questions that are already in the text. A "yes" or a "no" alone answers none of them. */
  #saidIn(text: string): { id: string; value: string }[] {
    return this.#config.questions.flatMap(({ id, options = [] }) => {
      const option = optionIn(text, options.map(withoutYesNo));
      return option ? [{ id, value: option.value }] : [];
    });
  }

  async #need(turn: Turn): Promise<void> {
    const { chat, lead, text } = turn;
    // The first message is already in the lead. A need told later is scored now.
    if (!turn.captured) await this.#capture(turn.phone, { id: turn.messageId, from: turn.phone }, text);
    if (lead.message === undefined) turn.lead = await this.#crm.updateLead(lead.id, { message: text });
    // Do not ask what they already said.
    for (const { id, value } of this.#saidIn(text)) chat.answers[id] ??= value;
    await this.#next(turn);
  }

  async #answer(turn: Turn, value: string): Promise<void> {
    const { question } = turn.chat;
    if (question !== undefined) turn.chat.answers[question] = value;
    await this.#next(turn);
  }

  /** The next thing to ask, until there is a time to offer. */
  async #next(turn: Turn): Promise<void> {
    const { chat } = turn;
    const { questions } = this.#config;
    const rejected = questions.some(({ id, options }) => options?.some((option) => option.value === chat.answers[id] && !option.fits));
    if (rejected) {
      turn.handover = "not_a_fit";
      return;
    }
    const question = questions.find(({ id }) => chat.answers[id] === undefined);
    if (question) {
      chat.state = "question";
      chat.question = question.id;
      return this.#ask(turn);
    }
    delete chat.question;
    if (safeName(turn.contact.firstName) === undefined) {
      chat.state = "name";
      return this.#ask(turn);
    }
    await this.#qualified(turn);
    await this.#offer(turn);
  }

  async #qualified(turn: Turn): Promise<void> {
    const { chat, lead } = turn;
    if (lead.status === "qualified") return;
    const service = this.#config.questions.find((item) => item.isService);
    const answer = service && chat.answers[service.id];
    turn.lead = await this.#crm.updateLead(lead.id, { status: "qualified", ...(answer !== undefined && { service: answer }) });
    const lines = this.#answerLines(chat);
    if (lines.length > 0) await this.#crm.createNote({ target: { type: "lead", id: lead.id }, body: [`${BOT} · Answers`, ...lines].join("\n") });
  }

  #answerLines(chat: Chat): string[] {
    return this.#config.questions.flatMap(({ id }) => (chat.answers[id] === undefined ? [] : [`${id}: ${chat.answers[id]}`]));
  }

  // --- Booking ------------------------------------------------------------------------------------------------------

  #free(turn: Turn): Promise<Slot[]> {
    const { contact } = turn;
    return freeSlots({
      crm: this.#crm,
      config: this.#config,
      now: this.#now(),
      contactId: contact.id,
      ...(contact.ownerId !== undefined && { ownerId: contact.ownerId }),
    });
  }

  async #offer(turn: Turn, wish?: Wish): Promise<void> {
    const { chat } = turn;
    const { timezone } = this.#config.businessHours;
    const free = await this.#free(turn);
    const last = chat.slots.at(-1)?.startsAt ?? "";
    const wanted = !wish ? free : wish.other ? free.filter((slot) => slot.startsAt > last) : free.filter((slot) => matchesWish(slot, wish, timezone));
    if (wish && wanted.length === 0) turn.parts.push(this.#text(chat, "notFree"));
    const count = this.#config.appointment.offer;
    const [nearest] = wanted;
    // "Friday" is this Friday, unless it is almost full.
    const thatDay = wish?.days && nearest ? wanted.filter((slot) => localDate(new Date(slot.startsAt), timezone) === localDate(new Date(nearest.startsAt), timezone)) : [];
    const slots = spread(thatDay.length >= count ? thatDay : wanted.length > 0 ? wanted : free, count, timezone);
    if (slots.length === 0) {
      turn.parts.push(this.#text(chat, "noSlots"));
      turn.handover = "no_free_times";
      return;
    }
    chat.slots = slots;
    chat.state = "slot";
    delete chat.pick;
    await this.#ask(turn);
  }

  /** They named a day or an hour. One clear match goes to the yes; otherwise they see what is free then. */
  async #choose(turn: Turn, said: Wish): Promise<void> {
    const { chat } = turn;
    const { timezone } = this.#config.businessHours;
    let wish = said;
    if (said.days) chat.days = [...said.days].slice(0, 14);
    else if (said.other || said.notDays) delete chat.days;
    else if (chat.days) wish = { ...said, days: new Set(chat.days) };
    if (!wish.other) {
      const offered = chat.slots.filter((slot) => matchesWish(slot, wish, timezone));
      const exact = wish.at && wish.days ? (await this.#free(turn)).filter((slot) => matchesWish(slot, wish, timezone)) : [];
      const pick = offered.length === 1 ? offered[0] : exact[0];
      if (pick) {
        this.#propose(turn, pick);
        return;
      }
    }
    await this.#offer(turn, wish);
  }

  #propose(turn: Turn, slot: Slot): void {
    turn.chat.pick = slot;
    turn.chat.state = "confirm";
    turn.parts.push(this.#text(turn.chat, "confirm", this.#slotValues(turn.chat, slot.startsAt)));
  }

  /** After their yes. Checked again here: the hour may be gone since it was offered. */
  async #book(turn: Turn): Promise<void> {
    const { chat, contact, lead } = turn;
    const { pick } = chat;
    if (!pick) return this.#offer(turn);
    await this.#bookings.add(async () => {
      if (turn.appointment && !chat.moving) {
        chat.state = "booked";
        turn.parts.push(this.#text(chat, "existing", this.#appointmentValues(turn)));
        return;
      }
      if (!(await this.#free(turn)).some((slot) => slot.startsAt === pick.startsAt)) {
        turn.parts.push(this.#text(chat, "taken"));
        return this.#offer(turn);
      }
      const { title, location } = this.#config.appointment;
      const previousId = turn.appointment && bookingOf(turn.appointment)?.bookingId;
      const notes = this.#answerLines(chat).join("\n");
      try {
        const result = await this.#appointments.handle({
          action: "booked",
          provider: "whatsapp_bot",
          // The same id if this message is delivered again, so it is never booked twice.
          bookingId: `${lead.id}:${chat.bookings + 1}`,
          ...(previousId !== undefined && { previousId }),
          title: say(title, this.#config.defaultLanguage),
          ...pick,
          ...(location !== undefined && { location }),
          attendee: { name: fullName(contact), phone: turn.phone, language: chat.language, timeZone: this.#config.businessHours.timezone },
          ...(notes && { notes }),
        });
        turn.appointmentId = result.appointmentId;
      } catch (error) {
        this.#logger.error("Booking failed", { leadId: lead.id, error });
        turn.handover = "booking_failed";
        return;
      }
      turn.parts.push(this.#text(chat, chat.moving ? "moved" : "booked", this.#slotValues(chat, pick.startsAt)));
      Object.assign(chat, { state: "booked", bookings: chat.bookings + 1, slots: [] });
      delete chat.pick;
      delete chat.days;
      delete chat.moving;
    });
  }

  async #changeAppointment(turn: Turn, intent: "cancel" | "change"): Promise<void> {
    const { chat, appointment } = turn;
    const wish = this.#wish(turn.text);
    if (!appointment) {
      // Still choosing: "change it to Monday" is about the time they were going to take.
      if (intent === "change" && (chat.state === "slot" || chat.state === "confirm")) return this.#choose(turn, wish ?? { other: true });
      // Nothing booked yet: "cancel" while choosing a time means they do not want one.
      turn.parts.push(this.#text(chat, "noAppointment"));
      if (intent === "change" && chat.state !== "need") return this.#ask(turn);
      Object.assign(chat, { state: "need", slots: [] });
      return;
    }
    if (bookingOf(appointment)?.provider !== "whatsapp_bot") {
      turn.handover = "other_appointment";
      return;
    }
    if (intent === "cancel") {
      chat.state = "cancel";
      return this.#ask(turn);
    }
    chat.moving = true;
    chat.slots = [];
    delete chat.days;
    // "Change it to Friday at 3". The word "another" alone is not a wish.
    return wish && !wish.other ? this.#choose(turn, wish) : this.#offer(turn);
  }

  async #cancel(turn: Turn): Promise<void> {
    const { appointment, chat } = turn;
    const booking = appointment && bookingOf(appointment);
    if (booking) await this.#appointments.handle({ action: "cancelled", provider: "whatsapp_bot", bookingId: booking.bookingId, reason: "by the customer, on WhatsApp" });
    Object.assign(chat, { state: "need", answers: {}, slots: [] });
    turn.parts.push(this.#text(chat, "cancelled"));
  }

  // --- Writing ------------------------------------------------------------------------------------------------------

  #text(chat: Chat, name: TextName, values: TemplateValues = {}): string {
    const template = this.#config.texts[chat.language][name] ?? DEFAULT_TEXTS[chat.language][name];
    // "10:00 a.m." already ends in a dot.
    return fillTemplate(template, { company: this.#config.company, ...values }).replaceAll("m..", "m.");
  }

  #slotValues(chat: Chat, startsAt: string): TemplateValues {
    const { title, location } = this.#config.appointment;
    return { title: say(title, chat.language), location, when: formatDateTime(new Date(startsAt), this.#config.businessHours.timezone, chat.language, { zone: this.#config.appointment.showTimeZone }) };
  }

  /** Whoever booked it, as it is in the CRM. */
  #appointmentValues({ chat, appointment }: Turn): TemplateValues {
    if (!appointment) return {};
    const values = this.#slotValues(chat, appointment.startsAt);
    return bookingOf(appointment)?.provider === "whatsapp_bot" ? values : { ...values, title: appointment.title };
  }

  /** What the bot is waiting for, said again. */
  #pending(turn: Turn): string | undefined {
    const { chat } = turn;
    switch (chat.state) {
      case "need":
        return this.#text(chat, "askNeed");
      case "question": {
        const question = this.#question(chat);
        if (!question) return undefined;
        const options = (question.options ?? []).map((option, index) => `${index + 1}. ${optionLabel(option, chat.language)}`);
        return [say(question.ask, chat.language), ...options].join("\n");
      }
      case "name":
        return this.#text(chat, "askName");
      case "slot":
        return this.#text(chat, "slots", {
          list: chat.slots.map((slot, index) => `${index + 1}. ${formatDateTime(new Date(slot.startsAt), this.#config.businessHours.timezone, chat.language, { zone: this.#config.appointment.showTimeZone })}`).join("\n"),
        });
      case "confirm":
        return chat.pick && this.#text(chat, "confirm", this.#slotValues(chat, chat.pick.startsAt));
      case "cancel":
        return this.#text(chat, "askCancel", this.#appointmentValues(turn));
      case "booked":
        return this.#text(chat, "existing", this.#appointmentValues(turn));
      case "human":
        return undefined;
    }
  }

  async #ask(turn: Turn): Promise<void> {
    // The config changed and that question is gone.
    if (turn.chat.state === "question" && !this.#question(turn.chat)) return this.#next(turn);
    const pending = this.#pending(turn);
    if (pending !== undefined) turn.parts.push(pending);
  }

  /** For the model: what the bot is waiting for. */
  #asked(chat: Chat): string {
    const question = this.#question(chat);
    if (question) return `The bot just asked: "${say(question.ask, "en")}"`;
    if (chat.state === "name") return "The bot just asked for their name.";
    if (chat.state === "slot" || chat.state === "confirm") return "The bot offered times for an appointment and waits for one.";
    if (chat.state === "booked") return "They already have an appointment.";
    return "The bot waits to know what they need.";
  }

  // --- Closing the turn ---------------------------------------------------------------------------------------------

  async #finish(turn: Turn): Promise<BotResult> {
    const { chat } = turn;
    let task: Task | undefined;
    if (turn.handover) task = await this.#handOver(turn, turn.handover);
    // Saved before sending: if this fails nothing was said, and the message can be delivered again.
    turn.lead = await this.#save(turn.lead, chat);

    const body = turn.parts.join("\n\n");
    const silent = body === "" || (turn.handover !== undefined && SILENT.has(turn.handover));
    if (!silent && !this.#reviewReplies) {
      const { delivered, errors } = await deliver({
        channels: [this.#whatsapp],
        // The number they wrote from, however it is written in the CRM.
        contact: { ...turn.contact, phone: turn.phone },
        compose: () => Promise.resolve({ body, idempotencyKey: `whatsapp-bot:${turn.messageId}` }),
        retry: this.#retry,
      });
      if (delivered && !delivered.unconfirmed) await this.#keepReply(turn.lead, body);
      else {
        this.#logger.error("Reply not sent", { leadId: turn.lead.id, error: errors[0]?.error });
        turn.handover = "not_sent";
        task = await this.#handOver(turn, "not_sent", body);
        turn.lead = await this.#save(turn.lead, chat);
      }
    }
    this.#logger.info("WhatsApp message handled", { leadId: turn.lead.id, state: chat.state, handover: turn.handover });
    return {
      status: turn.handover ? "handed_over" : "replied",
      leadId: turn.lead.id,
      state: chat.state,
      ...(!silent && turn.handover !== "not_sent" && { reply: body }),
      ...(turn.handover && { reason: turn.handover }),
      ...(task && { taskId: task.id }),
      ...(turn.appointmentId !== undefined && { appointmentId: turn.appointmentId }),
    };
  }

  /** WhatsApp's API has no inbox: without this, nobody could read what the bot said. */
  async #keepReply(lead: Lead, body: string): Promise<void> {
    try {
      await this.#crm.createNote({ target: { type: "lead", id: lead.id }, body: `${BOT} · Reply\n${body}` });
    } catch (error) {
      // It was sent: failing now would make WhatsApp deliver the message again.
      this.#logger.error("The reply was sent but not saved", { leadId: lead.id, error });
    }
  }

  #save(lead: Lead, chat: Chat): Promise<Lead> {
    return this.#crm.updateLead(lead.id, {
      ...(lead.status === "new" && { status: "contacted" }),
      customFields: { [CHAT_FIELD]: JSON.stringify(chat) },
    });
  }

  /** The bot goes silent until this task is closed. */
  async #handOver(turn: Turn, reason: HandoverReason, unsent?: string): Promise<Task> {
    const { chat, contact, lead } = turn;
    const now = this.#now();
    const open = isWithinBusinessHours(now, this.#config.businessHours);
    const opening = open ? undefined : nextOpening(now, this.#config.businessHours);
    if (!SILENT.has(reason)) {
      turn.parts.push(
        this.#text(chat, HANDOVER_TEXT[reason] ?? "human", { opensAt: opening && formatOpening(opening, this.#config.businessHours, chat.language) }),
      );
    }
    chat.state = "human";
    const description = [
      `${REASONS[reason]}.`,
      ...(unsent === undefined ? [] : [`The reply that was not sent:\n${unsent}`]),
      ...(await this.#story(lead)),
      ...this.#answerLines(chat),
      `Phone: ${turn.phone}`,
      "Answer them on WhatsApp and complete this task: until then the bot stays silent.",
    ].join("\n");
    const task = await this.#createTask(lead, {
      title: `Answer on WhatsApp: ${fullName(contact)}`,
      description,
      priority: URGENT.has(reason) ? "urgent" : "high",
      from: opening ?? now,
    });
    chat.humanTaskId = task.id;
    await this.#alerts?.send({
      level: reason === "upset" ? "critical" : "warning",
      title: task.title,
      message: `${REASONS[reason]}.`,
      ...(lead.ownerId !== undefined && { recipients: [lead.ownerId] }),
      context: { leadId: lead.id, taskId: task.id },
    });
    return task;
  }

  /** What the customer said, for whoever takes over: an AI summary of a long chat, or their latest messages. */
  async #story(lead: Lead): Promise<string[]> {
    const said = repliesIn(await this.#crm.listNotes({ type: "lead", id: lead.id }));
    const latest = said.slice(-3).map((text) => `- ${text.slice(0, 300)}`);
    const lines = ["Their latest messages:", ...latest];
    if (!this.#config.ai.enabled || said.length <= 3) return lines;
    try {
      const text = withoutContactData(said.join("\n").slice(-4000));
      const summary = await withTimeout(this.#ai.summarize({ text, maxSentences: 2, language: this.#config.defaultLanguage }), this.#config.ai.timeoutMs);
      return summary.trim() ? [`AI summary: ${summary.trim().slice(0, 600)}`, ...lines] : lines;
    } catch (error) {
      this.#logger.warn("AI summary failed", { error });
      return lines;
    }
  }

  async #createTask(lead: Lead, task: { title: string; description: string; priority: Task["priority"]; from: Date }): Promise<Task> {
    const { title, description, priority, from } = task;
    const target = { type: "lead", id: lead.id } as const;
    // The same message delivered again must not leave two.
    const open = (await this.#crm.listTasks({ target, status: "open" })).find((item) => item.title === title);
    if (open) return this.#crm.updateTask(open.id, { description, priority });
    return this.#crm.createTask({
      title,
      description,
      target,
      priority,
      dueAt: new Date(from.getTime() + this.#config.handover.taskDueInMinutes * 60_000).toISOString(),
      ...(lead.ownerId !== undefined && { assigneeId: lead.ownerId }),
    });
  }

  async #isTaskOpen(id: string): Promise<boolean> {
    try {
      return (await this.#crm.getTask(id)).status === "open";
    } catch (error) {
      if (error instanceof CrmNotFoundError) return false;
      throw error;
    }
  }

  async #closeTask(id: string): Promise<void> {
    if (await this.#isTaskOpen(id)) await this.#crm.updateTask(id, { status: "done" });
  }

  // --- Quiet conversations ------------------------------------------------------------------------------------------

  /** Finds customers who stopped answering halfway and gives the team a task. Call it every 15 to 30 minutes. */
  async tick(): Promise<QuietReport> {
    const report: QuietReport = { quiet: [], failed: [] };
    for (const { id } of (await this.#crm.listLeads()).filter((lead) => this.#isQuiet(lead))) {
      try {
        const task = await this.#remind(id);
        if (task) report.quiet.push({ leadId: id, taskId: task.id });
      } catch (error) {
        this.#logger.error("Quiet conversation failed", { leadId: id, error });
        report.failed.push({ leadId: id, error });
      }
    }
    return report;
  }

  #isQuiet(lead: Lead): boolean {
    const chat = readChat(lead);
    const last = lastWhatsAppAt(lead);
    if (!chat || last === undefined || !isOpen(lead) || !inProgress(chat) || chat.quietTaskId !== undefined) return false;
    return this.#now().getTime() - Date.parse(last) >= this.#config.quietAfterHours * HOUR;
  }

  async #remind(leadId: string): Promise<Task | undefined> {
    const contact = await this.#crm.getContact((await this.#crm.getLead(leadId)).contactId);
    return this.#inOrder(contact.phone ?? leadId, async () => {
      // They may have written while this waited.
      const lead = await this.#crm.getLead(leadId);
      const chat = readChat(lead);
      if (!chat || !this.#isQuiet(lead) || contact.doNotContact) return undefined;
      const now = this.#now();
      const task = await this.#createTask(lead, {
        title: `Stopped answering on WhatsApp: ${fullName(contact)}`,
        description: [...(await this.#story(lead)), ...this.#answerLines(chat), `Phone: ${contact.phone ?? "-"}`].join("\n"),
        priority: "normal",
        from: isWithinBusinessHours(now, this.#config.businessHours) ? now : (nextOpening(now, this.#config.businessHours) ?? now),
      });
      chat.quietTaskId = task.id;
      await this.#save(lead, chat);
      return task;
    });
  }
}

const optionLabel = (option: QuestionOption, language: Language): string => (option.label ? say(option.label, language) : option.value);

const YES_NO = { yes: ["yes", "sí", "si"], no: ["no"] };

/** The option that is written just "Yes" or "No". */
function isYesNo({ value, label }: QuestionOption, decision: "yes" | "no"): boolean {
  return [value, label?.en, label?.es].some((text) => text !== undefined && YES_NO[decision].includes(text.toLowerCase()));
}

/** "There is no water" must not answer "Are you the owner?". */
function withoutYesNo(option: QuestionOption): QuestionOption {
  if (!isYesNo(option, "yes") && !isYesNo(option, "no")) return option;
  return { value: option.value, examples: option.examples, fits: option.fits };
}
