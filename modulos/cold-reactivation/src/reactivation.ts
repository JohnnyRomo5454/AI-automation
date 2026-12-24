import {
  createLogger,
  daysBetween,
  deliver,
  isWithinBusinessHours,
  localDate,
  MemoryQueue,
  recordReply,
  type AiAdapter,
  type Alerts,
  type ChannelName,
  type CrmAdapter,
  type Lead,
  type Logger,
  type MessageChannel,
  type OutgoingMessage,
  type Reply,
  type RetryOptions,
  unconfirmedNote,
} from "../../../src/core/index.ts";
// A lead that answered must not get the follow-up sequence on top.
import { stateFields as followUpFields } from "../../follow-up/src/index.ts";
import { parseConfig, type Objection, type ReactivationConfig } from "./config.ts";
import { selectColdLeads, type Candidate, type Selection } from "./select.ts";
import { readState, stateFields } from "./state.ts";
import { compose, readHistory, type Written, type Writer } from "./writing.ts";

export interface Reactivated {
  leadId: string;
  channel: ChannelName;
  objection: Objection;
  writtenBy: Written["writtenBy"];
  message: OutgoingMessage;
  aiProblem?: string;
}

export interface TickReport {
  sent: Reactivated[];
  /** Cold leads left for another run or day. */
  waiting: number;
  /** Why nothing, or not everything, went out. */
  held?: "outside_business_hours" | "daily_limit";
  failed: { leadId: string; error: unknown }[];
}

export interface ReplyResult {
  optOut: boolean;
  /** The lead was one of this module's: it is back to "contacted" and the salesperson knows. */
  reactivated: boolean;
  taskId?: string;
}

export interface Metrics {
  sent: number;
  replied: number;
  optedOut: number;
  /** Replies over messages sent, 0 to 1. Opt-outs are not replies. */
  responseRate: number;
  byChannel: Record<string, { sent: number; replied: number }>;
  byObjection: Record<string, { sent: number; replied: number }>;
}

export interface ColdReactivationOptions {
  crm: CrmAdapter;
  ai: AiAdapter;
  channels: readonly MessageChannel[];
  /** Told when a cold lead answers. */
  alerts?: Alerts;
  /** Raw or parsed config. Validated here. */
  config?: unknown;
  logger?: Logger;
  now?: () => Date;
  retry?: RetryOptions;
}

export class ColdReactivation {
  readonly #crm: CrmAdapter;
  readonly #channels: readonly MessageChannel[];
  readonly #alerts: Alerts | undefined;
  readonly #config: ReactivationConfig;
  readonly #logger: Logger;
  readonly #now: () => Date;
  readonly #retry: RetryOptions;
  /** Last activity found for each lead. */
  readonly #activity = new Map<string, string>();
  readonly #writer: Writer;
  /** One run at a time: two overlapping crons must not pass the daily limit. */
  readonly #queue = new MemoryQueue({ concurrency: 1 });

  constructor(options: ColdReactivationOptions) {
    this.#crm = options.crm;
    this.#config = parseConfig(options.config);
    this.#alerts = options.alerts;
    this.#logger = options.logger ?? createLogger({ scope: "cold-reactivation" });
    this.#now = options.now ?? (() => new Date());
    this.#retry = options.retry ?? {};
    // In the order of the config: the first one that can reach the person is used.
    this.#channels = this.#config.channels.flatMap((name) => options.channels.filter((channel) => channel.name === name));
    if (this.#channels.length === 0) throw new Error(`No channel given for: ${this.#config.channels.join(", ")}`);
    this.#writer = { crm: options.crm, ai: options.ai, config: this.#config, logger: this.#logger };
  }

  /** Who would be written to now, best first, and who was left out. Writes nothing. */
  select(): Promise<Selection> {
    return selectColdLeads(this.#crm, this.#config, this.#now());
  }

  /** The messages of the next batch, to read before turning it on. Sends and saves nothing. */
  async preview(): Promise<{ leadId: string; channel: ChannelName; objection: Objection; message: Omit<OutgoingMessage, "to"> }[]> {
    const { candidates } = await this.select();
    const previews = [];
    for (const candidate of candidates.slice(0, this.#config.sending.batchSize)) {
      const history = await readHistory(this.#writer, candidate);
      const channel = candidate.channels.find((name) => this.#channels.some((item) => item.name === name));
      if (!channel) continue;
      const { message } = await compose(this.#writer, channel, history);
      previews.push({ leadId: candidate.lead.id, channel, objection: history.objection, message });
    }
    return previews;
  }

  /** One batch. Call it from cron, a few times a day. */
  tick(): Promise<TickReport> {
    return this.#queue.add(async () => {
      const now = this.#now();
      const report: TickReport = { sent: [], waiting: 0, failed: [] };
      const { batchSize, dailyLimit } = this.#config.sending;
      const left = dailyLimit - (await this.#sentOn(now));
      const isOpen = isWithinBusinessHours(now, this.#config.businessHours);
      // Only the ones that can go out now are looked at in detail. A few more, for the ones that fail.
      const limit = isOpen && left > 0 ? Math.min(batchSize, left) * 2 : 0;
      const { candidates, unchecked } = await selectColdLeads(this.#crm, this.#config, now, { limit, memory: this.#activity });
      report.waiting = candidates.length + unchecked;
      if (!isOpen) {
        report.held = "outside_business_hours";
        return report;
      }
      for (const candidate of candidates) {
        if (report.sent.length >= Math.min(batchSize, left)) break;
        report.waiting -= 1;
        // One broken lead never stops the others.
        try {
          await this.#send(candidate, report);
        } catch (error) {
          this.#logger.error("Reactivation failed for a lead", { leadId: candidate.lead.id, error });
          report.failed.push({ leadId: candidate.lead.id, error });
        }
      }
      if (report.sent.length >= left && report.waiting > 0) report.held = "daily_limit";
      return report;
    });
  }

  /** Call it from the inbound email or WhatsApp webhook. */
  async recordReply(leadId: string, reply: Reply): Promise<ReplyResult> {
    const at = this.#now();
    const { optOut } = await recordReply(this.#crm, leadId, reply, at);
    const lead = await this.#reactivatedLead(await this.#crm.getLead(leadId));
    if (!lead) return { optOut, reactivated: false };
    const state = readState(lead);
    if (optOut) {
      await this.#crm.updateLead(lead.id, { customFields: stateFields({ optedOutAt: state.optedOutAt ?? at.toISOString() }) });
      return { optOut, reactivated: false };
    }
    // Only the first answer changes the lead: later messages are a normal conversation.
    if (state.repliedAt !== undefined || lead.status === "converted") return { optOut, reactivated: false };
    await this.#crm.updateLead(lead.id, {
      status: "contacted",
      customFields: { ...stateFields({ repliedAt: at.toISOString() }), ...followUpFields({ status: "contacted", since: at.toISOString(), step: 0, stopped: "replied" }) },
    });
    const task = await this.#notify(lead, reply);
    return { optOut, reactivated: true, taskId: task };
  }

  async metrics(): Promise<Metrics> {
    const metrics: Metrics = { sent: 0, replied: 0, optedOut: 0, responseRate: 0, byChannel: {}, byObjection: {} };
    for (const lead of await this.#crm.listLeads()) {
      const state = readState(lead);
      if (state.sentAt === undefined) continue;
      const { timezone } = this.#config.businessHours;
      const replied =
        state.repliedAt !== undefined && daysBetween(localDate(new Date(state.sentAt), timezone), localDate(new Date(state.repliedAt), timezone)) <= this.#config.replyWindowDays;
      metrics.sent += 1;
      if (replied) metrics.replied += 1;
      if (state.optedOutAt !== undefined) metrics.optedOut += 1;
      for (const [table, key] of [[metrics.byChannel, state.channel ?? "email"], [metrics.byObjection, state.objection ?? "none"]] as const) {
        const row = (table[key] ??= { sent: 0, replied: 0 });
        row.sent += 1;
        if (replied) row.replied += 1;
      }
    }
    metrics.responseRate = metrics.sent === 0 ? 0 : metrics.replied / metrics.sent;
    return metrics;
  }

  /** The webhook may resolve another lead of the same person than the one we wrote about. */
  async #reactivatedLead(lead: Lead): Promise<Lead | undefined> {
    if (readState(lead).sentAt !== undefined) return lead;
    return (await this.#crm.listLeads({ contactId: lead.contactId })).find((item) => readState(item).sentAt !== undefined);
  }

  async #sentOn(now: Date): Promise<number> {
    const { timezone } = this.#config.businessHours;
    const today = localDate(now, timezone);
    return (await this.#crm.listLeads()).filter((lead) => {
      const { sentAt } = readState(lead);
      return sentAt !== undefined && localDate(new Date(sentAt), timezone) === today;
    }).length;
  }

  async #send(candidate: Candidate, report: TickReport): Promise<void> {
    const { lead, contact } = candidate;
    const history = await readHistory(this.#writer, candidate);
    const channels = this.#channels.filter((channel) => candidate.channels.includes(channel.name));
    const before = readState(lead);
    // Marked before sending: if something breaks halfway, the message is missed rather than repeated.
    await this.#crm.updateLead(lead.id, { customFields: stateFields({ sentAt: this.#now().toISOString(), objection: history.objection }) });

    const written = new Map<ChannelName, Written>();
    let optedOut = false;
    const { delivered, errors } = await deliver({
      channels,
      contact,
      retry: this.#retry,
      compose: async (channel) => {
        const result = await compose(this.#writer, channel, history);
        // Drafting takes seconds: this is the last moment to hold the message back.
        optedOut ||= (await this.#crm.getContact(contact.id)).doNotContact;
        if (optedOut) throw new Error("Not sent: they asked not to be contacted");
        written.set(channel, result);
        return { ...result.message, idempotencyKey: `reactivation:${lead.id}` };
      },
    });

    if (!delivered) {
      const failures = optedOut ? before.failures : before.failures + 1;
      await this.#crm.updateLead(lead.id, { customFields: stateFields({ sentAt: undefined, objection: undefined, failures }) });
      if (optedOut) return;
      report.failed.push({ leadId: lead.id, error: errors[0]?.error });
      if (failures >= this.#config.sending.maxAttempts) await this.#giveUp(lead, errors[0]?.error);
      return;
    }

    const how = written.get(delivered.channel)!;
    await this.#crm.updateLead(lead.id, { customFields: stateFields({ channel: delivered.channel, failures: 0 }) });
    await this.#note(lead, `Reactivation sent by ${delivered.channel} to ${delivered.message.to} (${how.writtenBy}${history.objection === "none" ? "" : `, past doubt: ${history.objection}`})\n${unconfirmedNote(delivered)}\n${delivered.message.body}`);
    report.sent.push({
      leadId: lead.id,
      channel: delivered.channel,
      objection: history.objection,
      writtenBy: how.writtenBy,
      message: delivered.message,
      ...(how.aiProblem !== undefined && { aiProblem: how.aiProblem }),
    });
  }

  async #notify(lead: Lead, reply: Reply): Promise<string> {
    const contact = await this.#crm.getContact(lead.contactId);
    const name = [contact.firstName, contact.lastName].filter(Boolean).join(" ");
    const task = await this.#crm.createTask({
      title: `Cold lead answered: ${name}`,
      description: `They wrote by ${reply.channel}:\n${reply.text.slice(0, 500)}`,
      target: { type: "lead", id: lead.id },
      priority: "urgent",
      dueAt: new Date(this.#now().getTime() + this.#config.taskDueInHours * 3_600_000).toISOString(),
      ...(lead.ownerId !== undefined && { assigneeId: lead.ownerId }),
    });
    await this.#alerts?.send({
      level: "warning",
      title: task.title,
      message: "A lead you had lost answered. Reply while they are interested.",
      ...(lead.ownerId !== undefined && { recipients: [lead.ownerId] }),
      context: { leadId: lead.id, taskId: task.id },
    });
    return task.id;
  }

  async #giveUp(lead: Lead, error: unknown): Promise<void> {
    await this.#note(lead, `⚠ Reactivation could not be sent after ${this.#config.sending.maxAttempts} tries. ${String(error)}`);
    await this.#alerts?.send({
      level: "warning",
      title: "Reactivation could not be sent",
      message: "Check the email or phone of this lead.",
      ...(lead.ownerId !== undefined && { recipients: [lead.ownerId] }),
      context: { leadId: lead.id },
    });
  }

  async #note(lead: Lead, body: string): Promise<void> {
    await this.#crm.createNote({ target: { type: "lead", id: lead.id }, body });
  }
}
