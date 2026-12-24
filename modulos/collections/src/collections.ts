import {
  addressFor,
  createLogger,
  daysBetween,
  deliver,
  detectLanguage,
  formatMoney,
  hasWhatsAppOptIn,
  isOptOut,
  isWithinBusinessHours,
  localDate,
  MemoryQueue,
  safeName,
  safeValue,
  whatsAppWindowOpen,
  type AiAdapter,
  type Alerts,
  type ChannelName,
  type Contact,
  type CrmAdapter,
  type Deal,
  type Language,
  type Lead,
  type Logger,
  type MessageChannel,
  type OutgoingMessage,
  type RetryOptions,
  type TaskPriority,
  unconfirmedNote,
} from "../../../src/core/index.ts";
import { parseConfig, type CollectionsConfig } from "./config.ts";
import { agingReport, COLLECTION_FIELDS as FIELDS, textField, toInvoiceRow, type AgingReport, type InvoiceRow } from "./invoices.ts";
import { writeReminder, type Reminder, type ReminderFacts } from "./writing.ts";

type Step = CollectionsConfig["reminders"][number];

export type SkipReason =
  | "receipt_in_review"
  | "on_hold"
  | "too_late"
  | "outside_hours"
  | "another_message_today"
  | "do_not_contact"
  | "no_channel"
  | "changed";

interface Item {
  dealId: string;
  number: string;
}

export interface TickReport {
  sent: (Item & { reminder: string; channel: ChannelName; writtenBy: Reminder["writtenBy"]; message: OutgoingMessage; aiProblem?: string })[];
  /** Left as a task for a person to send. */
  held: (Item & { reminder: string; taskId: string; message: Omit<OutgoingMessage, "to"> })[];
  skipped: (Item & { reason: SkipReason })[];
  /** Paid since the last run. */
  settled: Item[];
  escalated: (Item & { taskId: string })[];
  failed: (Item & { error: unknown })[];
}

export interface CollectionsOptions {
  crm: CrmAdapter;
  ai: AiAdapter;
  channels: readonly MessageChannel[];
  alerts?: Alerts;
  /** Raw or parsed config. Validated here. */
  config?: unknown;
  logger?: Logger;
  now?: () => Date;
  retry?: RetryOptions;
}

const HOUR = 3_600_000;

interface Context {
  deal: Deal;
  row: InvoiceRow;
  contact: Contact;
  item: Item;
  now: Date;
  report: TickReport;
}

const doneKeys = (deal: Deal): string[] => textField(deal, FIELDS.done)?.split("\n") ?? [];

export class Collections {
  readonly #crm: CrmAdapter;
  readonly #ai: AiAdapter;
  readonly #channels: readonly MessageChannel[];
  readonly #alerts: Alerts | undefined;
  readonly #config: CollectionsConfig;
  readonly #logger: Logger;
  readonly #now: () => Date;
  readonly #retry: RetryOptions;
  /** One run at a time: two overlapping crons must not send the same reminder. */
  readonly #queue = new MemoryQueue({ concurrency: 1 });

  constructor(options: CollectionsOptions) {
    this.#crm = options.crm;
    this.#ai = options.ai;
    this.#alerts = options.alerts;
    this.#config = parseConfig(options.config);
    this.#logger = options.logger ?? createLogger({ scope: "collections" });
    this.#now = options.now ?? (() => new Date());
    this.#retry = options.retry ?? {};
    this.#channels = this.#config.channels.flatMap((name) => options.channels.filter((channel) => channel.name === name));
    if (this.#channels.length === 0) throw new Error(`No channel given for: ${this.#config.channels.join(", ")}`);
  }

  /** Every invoice that is not cancelled, paid ones included. */
  async listInvoices(): Promise<InvoiceRow[]> {
    const outcomes = await this.#outcomes();
    const rows: InvoiceRow[] = [];
    for (const deal of await this.#crm.listDeals()) {
      const row = await toInvoiceRow(this.#crm, deal, outcomes, this.#config.businessHours.timezone, this.#now());
      if (row) rows.push(row);
    }
    return rows;
  }

  /** What is owed, by how long it has been overdue. */
  async aging(): Promise<AgingReport> {
    return agingReport(await this.listInvoices(), this.#config.agingDays, localDate(this.#now(), this.#config.businessHours.timezone));
  }

  /** One run of the scheduler. Call it every hour. */
  tick(): Promise<TickReport> {
    return this.#queue.add(async () => {
      const report: TickReport = { sent: [], held: [], skipped: [], settled: [], escalated: [], failed: [] };
      const rows = await this.listInvoices();
      // The most overdue first, so it is the one that gets today's message.
      for (const row of rows.sort((a, b) => b.daysOverdue - a.daysOverdue)) {
        // One broken invoice never stops the others.
        try {
          await this.#process(row, report);
        } catch (error) {
          this.#logger.error("Collection failed for an invoice", { number: row.number, error });
          report.failed.push({ dealId: row.dealId, number: row.number, error });
        }
      }
      return report;
    });
  }

  /** The customer answered about an invoice: reminders stop until a person looks. */
  async recordReply(dealId: string, reply: { text: string }): Promise<void> {
    const deal = await this.#crm.getDeal(dealId);
    const optOut = isOptOut(reply.text);
    if (optOut) await this.#crm.updateContact(deal.contactId, { doNotContact: true });
    await this.#crm.updateDeal(dealId, { customFields: { [FIELDS.paused]: optOut ? "the customer asked for no more messages" : "the customer answered" } });
    await this.#crm.createNote({ target: { type: "deal", id: dealId }, body: `Customer answered about the invoice: ${reply.text.slice(0, 1000)}` });
    await this.#task(deal, "Answer the customer about the invoice", reply.text.slice(0, 1000), "high");
  }

  pause(dealId: string, by: string, why: string): Promise<void> {
    return this.#byPerson(dealId, by, why.trim() || "paused", `Reminders paused: ${why}`);
  }

  resume(dealId: string, by: string): Promise<void> {
    return this.#byPerson(dealId, by, null, "Reminders resumed");
  }

  async #byPerson(dealId: string, by: string, paused: string | null, note: string): Promise<void> {
    const user = await this.#crm.getUser(by);
    if (!user.active) throw new Error(`${user.name} is not an active user`);
    await this.#crm.updateDeal(dealId, { customFields: { [FIELDS.paused]: paused === null ? null : paused.slice(0, 200) } });
    await this.#crm.createNote({ target: { type: "deal", id: dealId }, body: `${note.slice(0, 500)} (${user.name})`, authorId: user.id });
  }

  async #outcomes() {
    return new Map((await this.#crm.listStages()).map((stage) => [stage.id, stage.outcome]));
  }

  async #save(dealId: string, fields: Record<string, string | number | null>): Promise<Deal> {
    return this.#crm.updateDeal(dealId, { customFields: fields });
  }

  async #markDone(deal: Deal, keys: readonly string[]): Promise<Deal> {
    return this.#save(deal.id, { [FIELDS.done]: [...new Set([...doneKeys(deal), ...keys])].join("\n") });
  }

  /** Creates a task and remembers it on the deal, so a payment can close it. */
  async #task(deal: Deal, title: string, description: string, priority: TaskPriority): Promise<string> {
    const task = await this.#crm.createTask({
      title,
      description,
      priority,
      target: { type: "deal", id: deal.id },
      dueAt: new Date(this.#now().getTime() + 24 * HOUR).toISOString(),
      ...(deal.ownerId !== undefined && { assigneeId: deal.ownerId }),
    });
    const earlier = textField(await this.#crm.getDeal(deal.id), FIELDS.tasks);
    await this.#save(deal.id, { [FIELDS.tasks]: [earlier, task.id].filter(Boolean).join("\n") });
    return task.id;
  }

  /** The reminder that is due today, if any: the newest one, so several are never sent in a row. */
  #due(deal: Deal, row: InvoiceRow): { step: Step; keys: string[] } | undefined {
    const done = new Set(doneKeys(deal));
    const due = this.#config.reminders.filter((step) => {
      if (done.has(step.key) || row.daysOverdue < step.daysFromDue) return false;
      // No "due soon" the same day the invoice goes out.
      return !(step.daysFromDue < 0 && row.issuedOn !== undefined && daysBetween(row.issuedOn, row.dueOn) + step.daysFromDue <= 0);
    });
    const step = due.at(-1);
    return step && { step, keys: due.map((item) => item.key) };
  }

  async #process(row: InvoiceRow, report: TickReport): Promise<void> {
    const now = this.#now();
    let deal = await this.#crm.getDeal(row.dealId);
    const item: Item = { dealId: row.dealId, number: row.number };

    if (row.state === "paid") {
      // Once: close what was still asking for this money.
      const open = textField(deal, FIELDS.tasks)?.split("\n") ?? [];
      for (const task of open) await this.#crm.updateTask(task, { status: "done" }).catch(() => undefined);
      if (open.length > 0) await this.#save(deal.id, { [FIELDS.tasks]: null });
      if (doneKeys(deal).length > 0 && !doneKeys(deal).includes("paid")) {
        await this.#markDone(deal, ["paid"]);
        report.settled.push(item);
      }
      return;
    }

    // A new due date, or the invoice made again, starts the reminders over.
    const schedule = `${row.number} ${row.dueOn}`;
    const known = textField(deal, FIELDS.schedule);
    if (known !== schedule) {
      const restart: Record<string, null> = known === undefined ? {} : { [FIELDS.done]: null, [FIELDS.escalated]: null, [FIELDS.failures]: null };
      deal = await this.#save(deal.id, { [FIELDS.schedule]: schedule, ...restart });
    }

    const next = this.#due(deal, row);
    const escalate = row.daysOverdue >= this.#config.escalateAfterDays && textField(deal, FIELDS.escalated) === undefined;
    if (!next && !escalate) return;
    if (row.state === "checking") return void report.skipped.push({ ...item, reason: "receipt_in_review" });
    if (row.onHold !== undefined) return void report.skipped.push({ ...item, reason: "on_hold" });

    const contact = await this.#crm.getContact(deal.contactId);
    const context: Context = { deal, row, contact, item, now, report };
    if (next) await this.#remind(context, next.step, next.keys);
    if (escalate) {
      deal = await this.#crm.getDeal(row.dealId);
      await this.#escalate({ ...context, deal });
    }
  }

  async #escalate({ deal, row, item, report }: Context): Promise<void> {
    const amount = formatMoney(row.balance, row.currency);
    const taskId = await this.#task(
      deal,
      `Call ${row.customer} about ${row.number}`,
      `${amount} is ${row.daysOverdue} days overdue. Reminders are not getting it paid.`,
      "urgent",
    );
    await this.#save(deal.id, { [FIELDS.escalated]: this.#now().toISOString() });
    report.escalated.push({ ...item, taskId });
    await this.#alerts?.send({
      level: "warning",
      title: `${row.number} is ${row.daysOverdue} days overdue`,
      message: `${row.customer} owes ${amount}.`,
      ...(deal.ownerId !== undefined && { recipients: [deal.ownerId] }),
      context: { dealId: deal.id },
    });
  }

  async #remind(context: Context, step: Step, keys: string[]): Promise<void> {
    const { deal, row, contact, item, now, report } = context;
    const skip = (reason: SkipReason) => void report.skipped.push({ ...item, reason });
    const { businessHours, maxDelayDays, minHoursBetween } = this.#config;

    if (row.daysOverdue - step.daysFromDue > maxDelayDays) {
      await this.#markDone(deal, keys);
      return skip("too_late");
    }
    if (contact.doNotContact) {
      await this.#markDone(deal, keys);
      if (textField(deal, FIELDS.tasks) === undefined) {
        await this.#task(deal, `Collect ${row.number} by phone or in person`, "The contact asked for no automatic messages.", "high");
      }
      return skip("do_not_contact");
    }
    if (!isWithinBusinessHours(now, businessHours)) return skip("outside_hours");

    const theirs = (await this.#crm.listDeals({ contactId: contact.id })).flatMap((other) => textField(other, FIELDS.lastSentAt) ?? []);
    if (theirs.some((sentAt) => now.getTime() - Date.parse(sentAt) < minHoursBetween * HOUR)) return skip("another_message_today");

    const lead = await this.#lead(deal);
    const channels = this.#channels.filter(
      (channel) =>
        addressFor(channel.name, contact) !== undefined &&
        (channel.name !== "whatsapp" || hasWhatsAppOptIn(contact, lead, this.#config.whatsapp)),
    );
    if (channels.length === 0) {
      if (textField(deal, FIELDS.tasks) === undefined) {
        await this.#task(deal, `Add an email or phone to collect ${row.number}`, "There is no way to send the reminder.", "high");
      }
      return skip("no_channel");
    }

    const language = this.#language(contact, deal);
    const firstName = safeName(contact.firstName);
    const facts: ReminderFacts = {
      ...(firstName !== undefined && { firstName }),
      company: this.#config.company,
      number: safeValue(row.number, 40) ?? row.number,
      balance: formatMoney(row.balance, row.currency, language),
      dueDate: new Intl.DateTimeFormat(language === "es" ? "es-MX" : "en-US", { timeZone: "UTC", year: "numeric", month: "long", day: "numeric" }).format(
        new Date(`${row.dueOn}T12:00:00Z`),
      ),
    };
    const compose = (channel: ChannelName) =>
      writeReminder({
        ai: this.#ai,
        config: this.#config,
        channel,
        tone: step.tone,
        language,
        facts,
        overdue: row.daysOverdue > 0,
        whatsAppOpen: whatsAppWindowOpen(lead, now),
      });

    if (this.#config.send === "review" || this.#config.reviewTones.includes(step.tone)) {
      const first = channels[0]!;
      const { message } = await compose(first.name);
      const taskId = await this.#task(
        deal,
        `Review and send the ${step.tone} reminder of ${row.number}`,
        [`Send by ${first.name} to ${addressFor(first.name, contact) ?? ""}`, "", ...(message.subject ? [`Subject: ${message.subject}`, ""] : []), message.body].join("\n"),
        "high",
      );
      await this.#markDone(deal, keys);
      report.held.push({ ...item, reminder: step.key, taskId, message });
      return;
    }

    // Marked before sending: if something breaks halfway, the reminder is missed rather than repeated.
    const marked = await this.#save(deal.id, {
      [FIELDS.done]: [...new Set([...doneKeys(deal), ...keys])].join("\n"),
      [FIELDS.lastSentAt]: now.toISOString(),
    });

    const written = new Map<ChannelName, Reminder>();
    let changed = false;
    const { delivered, errors } = await deliver({
      channels,
      contact,
      retry: this.#retry,
      compose: async (channel) => {
        const reminder = await compose(channel);
        // Drafting takes seconds: this is the last moment to hold it back.
        changed ||= await this.#changed(marked);
        if (changed) throw new Error("Not sent: the invoice changed");
        written.set(channel, reminder);
        return { ...reminder.message, idempotencyKey: `collections:${deal.id}:${step.key}` };
      },
    });

    const restore = { [FIELDS.done]: textField(deal, FIELDS.done) ?? null, [FIELDS.lastSentAt]: textField(deal, FIELDS.lastSentAt) ?? null };
    if (!delivered && changed) {
      await this.#save(deal.id, restore);
      return skip("changed");
    }
    if (!delivered) {
      report.failed.push({ ...item, error: errors[0]?.error });
      const failures = Number(deal.customFields[FIELDS.failures] ?? 0) + 1;
      // Tried again on the next run, a few times.
      if (failures < this.#config.maxAttempts) return void (await this.#save(deal.id, { ...restore, [FIELDS.failures]: failures }));
      const reason = errors.map(({ channel, error }) => `${channel}: ${String(error)}`).join("; ");
      await this.#task(deal, `The reminder of ${row.number} could not be sent`, `Check the email or phone. ${reason}`, "high");
      await this.#save(deal.id, { [FIELDS.failures]: null });
      return;
    }

    const reminder = written.get(delivered.channel)!;
    await this.#save(deal.id, { [FIELDS.failures]: null });
    await this.#crm.createNote({
      target: { type: "deal", id: deal.id },
      body: [
        `Payment reminder "${step.key}" sent by ${delivered.channel} · ${row.number} · ${facts.balance}`,
        ...(reminder.aiProblem ? [`Template used: ${reminder.aiProblem}`] : []),
        unconfirmedNote(delivered),
        delivered.message.body,
      ].join("\n"),
    });
    report.sent.push({
      ...item,
      reminder: step.key,
      channel: delivered.channel,
      writtenBy: reminder.writtenBy,
      message: delivered.message,
      ...(reminder.aiProblem !== undefined && { aiProblem: reminder.aiProblem }),
    });
  }

  /** Paid, under review, paused or opted out since the run read it. */
  async #changed(before: Deal): Promise<boolean> {
    const fresh = await this.#crm.getDeal(before.id);
    const row = await toInvoiceRow(this.#crm, fresh, await this.#outcomes(), this.#config.businessHours.timezone, this.#now());
    if (!row || row.state !== "open" || row.onHold !== undefined) return true;
    return (await this.#crm.getContact(fresh.contactId)).doNotContact;
  }

  async #lead(deal: Deal): Promise<Lead | undefined> {
    return deal.leadId === undefined ? undefined : this.#crm.getLead(deal.leadId).catch(() => undefined);
  }

  #language(contact: Contact, deal: Deal): Language {
    const known = contact.language?.slice(0, 2).toLowerCase();
    if (known === "en" || known === "es") return known;
    return detectLanguage(deal.title, this.#config.defaultLanguage);
  }
}
