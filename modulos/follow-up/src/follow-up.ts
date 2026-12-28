import {
  addressFor,
  createLogger,
  deliver,
  detectLanguage,
  draftProblem,
  fillTemplate,
  hasWhatsAppOptIn,
  isWithinBusinessHours,
  lastReplyAt,
  CrmRun,
  knownTeamActivity,
  lastTeamActivity,
  MemoryQueue,
  recordReply,
  repliesIn,
  safeName,
  safeValue,
  whatsAppTemplate,
  whatsAppWindowOpen,
  withTimeout,
  type AiAdapter,
  type Alerts,
  type ChannelName,
  type Contact,
  type CrmAdapter,
  type Language,
  type Lead,
  type Logger,
  type MessageChannel,
  type OutgoingMessage,
  type RecordedReply,
  type Reply,
  type RetryOptions,
  type TemplateValues,
  type User,
  unconfirmedNote,
} from "../../../src/core/index.ts";
import { parseConfig, type FollowUpConfig } from "./config.ts";
import { readState, stateFields, type SequenceState, type StopReason } from "./state.ts";

export type WrittenBy = "ai" | "template" | "whatsapp_template";

export interface SentFollowUp {
  leadId: string;
  /** 1-based, out of `steps`. */
  step: number;
  steps: number;
  channel: ChannelName;
  writtenBy: WrittenBy;
  message: OutgoingMessage;
  /** Why the AI draft was not used, when AI is on. */
  aiProblem?: string;
}

export interface StoppedSequence {
  leadId: string;
  reason: StopReason | "status_changed";
}

export interface SkippedStep {
  leadId: string;
  /** - `too_late`: overdue. - `no_channel`: cannot be reached. - `appointment`: already has one booked. */
  reason: "too_late" | "no_channel" | "appointment";
}

export interface ForgottenAlert {
  leadId: string;
  idleHours: number;
  /** The lead wrote last: somebody owes them an answer. */
  awaitingAnswer: boolean;
  recipients: string[];
}

export interface TickReport {
  sent: SentFollowUp[];
  stopped: StoppedSequence[];
  skipped: SkippedStep[];
  alerts: ForgottenAlert[];
  failed: { leadId: string; error: unknown }[];
}

export interface FollowUpOptions {
  crm: CrmAdapter;
  ai: AiAdapter;
  channels: readonly MessageChannel[];
  /** Required unless `forgotten.enabled` is false. */
  alerts?: Alerts;
  /** Raw or parsed config. Validated here. */
  config?: unknown;
  logger?: Logger;
  /** Injectable clock. */
  now?: () => Date;
  retry?: RetryOptions;
  hold?: (lead: Lead) => boolean;
}

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const RECAP_LENGTH = 160;

const latest = (...dates: (string | undefined)[]): string =>
  dates.reduce<string>((max, date) => (date !== undefined && date > max ? date : max), "");

type Overtaken = "replied" | "do_not_contact" | "status_changed";

/** Everything about one lead that a run needs. */
interface Context {
  lead: Lead;
  contact: Contact;
  state: SequenceState;
  now: Date;
  report: TickReport;
  run: CrmRun;
}

export class FollowUp {
  readonly #crm: CrmAdapter;
  readonly #ai: AiAdapter;
  readonly #channels: readonly MessageChannel[];
  readonly #alerts: Alerts | undefined;
  readonly #config: FollowUpConfig;
  readonly #logger: Logger;
  readonly #now: () => Date;
  readonly #retry: RetryOptions;
  readonly #hold: FollowUpOptions["hold"];
  /** Until when each lead surely needs no alert, so its notes are not read in every run. */
  readonly #quietUntil = new Map<string, number>();
  /** One run at a time: two overlapping crons must not send the same message. */
  readonly #queue = new MemoryQueue({ concurrency: 1 });

  constructor(options: FollowUpOptions) {
    this.#crm = options.crm;
    this.#ai = options.ai;
    this.#config = parseConfig(options.config);
    this.#alerts = options.alerts;
    this.#logger = options.logger ?? createLogger({ scope: "follow-up" });
    this.#now = options.now ?? (() => new Date());
    this.#retry = options.retry ?? {};
    this.#hold = options.hold;
    this.#channels = this.#config.channels.flatMap((name) => options.channels.filter((channel) => channel.name === name));
    if (this.#channels.length === 0) throw new Error(`No channel given for: ${this.#config.channels.join(", ")}`);
    if (this.#config.forgotten.enabled && !this.#alerts) {
      throw new Error("Forgotten-lead alerts need the alerts option, or set forgotten.enabled to false");
    }
  }

  /**
   * Call it from the inbound email or WhatsApp webhook. It stops the sequence of that lead.
   * It does not wait for a run in progress: the run checks again before each message.
   */
  recordReply(leadId: string, reply: Reply): Promise<RecordedReply> {
    return recordReply(this.#crm, leadId, reply, this.#now());
  }

  /** One run of the scheduler. Call it every 15 to 60 minutes. */
  tick(): Promise<TickReport> {
    return this.#queue.add(async () => {
      const report: TickReport = { sent: [], stopped: [], skipped: [], alerts: [], failed: [] };
      // Everything is read once for all the leads.
      const run = new CrmRun(this.#crm);
      const leads = await this.#crm.listLeads();
      const present = new Set(leads.map((lead) => lead.id));
      for (const id of this.#quietUntil.keys()) if (!present.has(id)) this.#quietUntil.delete(id);
      for (const found of leads) {
        const { id } = found;
        // One broken lead never stops the others.
        try {
          await this.#process(found, run, report);
        } catch (error) {
          this.#logger.error("Follow-up failed for a lead", { leadId: id, error });
          report.failed.push({ leadId: id, error });
        }
      }
      return report;
    });
  }

  async #process(found: Lead, run: CrmRun, report: TickReport): Promise<void> {
    if (this.#hold?.(found)) return;
    const now = this.#now();
    let lead = found;
    const leadId = lead.id;
    const { sequences, forgotten } = this.#config;
    let state = readState(lead);
    const followed = sequences[lead.status] !== undefined || forgotten.statuses.includes(lead.status);

    if (state.status !== lead.status) {
      if (state.status === undefined && !followed) return;
      // A sequence that had messages left ends here.
      const previous = state.status && sequences[state.status];
      if (previous && !state.stopped && state.step < previous.length) {
        report.stopped.push({ leadId, reason: "status_changed" });
      }
      const since = state.status === undefined && lead.status === "new" ? lead.createdAt : lead.updatedAt;
      lead = await this.#save(leadId, {
        status: lead.status,
        since,
        step: 0,
        failures: 0,
        stopped: undefined,
        lastSentAt: state.lastSentAt,
      });
      state = readState(lead);
    }
    if (!followed) return;

    const contact = (await run.contact(lead.contactId)) ?? (await this.#crm.getContact(lead.contactId));
    const context: Context = { lead, contact, state, now, report, run };
    const booked = (await run.listAppointments({ contactId: contact.id, from: now.toISOString() })).some(
      (appointment) => appointment.status === "scheduled" || appointment.status === "confirmed",
    );
    await this.#sequence(context, booked);
    if (!booked) await this.#checkForgotten(context);
  }

  async #save(leadId: string, changes: Partial<SequenceState>): Promise<Lead> {
    return this.#crm.updateLead(leadId, { customFields: stateFields(changes) });
  }

  async #stop({ lead, report }: Context, reason: StopReason): Promise<void> {
    await this.#save(lead.id, { stopped: reason });
    report.stopped.push({ leadId: lead.id, reason });
  }

  /** Sends the step that is due, if any. */
  async #sequence(context: Context, booked: boolean): Promise<void> {
    const { lead, contact, state, now, report } = context;
    const days = this.#config.sequences[lead.status];
    if (!days || state.stopped) return;

    const since = state.since ?? lead.createdAt;
    if (contact.doNotContact) return this.#stop(context, "do_not_contact");
    const replied = lastReplyAt(lead);
    if (replied !== undefined && replied >= since) return this.#stop(context, "replied");
    if (state.step >= days.length) return this.#stop(context, "finished");

    const dueAt = (index: number): number => Date.parse(since) + (days[index] ?? 0) * DAY;
    // The newest step already due: older ones are not sent one after another.
    let index = -1;
    for (let next = state.step; next < days.length && dueAt(next) <= now.getTime(); next++) index = next;
    if (index < 0) return;

    const { onlyInBusinessHours, maxDelayHours, minHoursBetween } = this.#config.sending;
    if (now.getTime() - dueAt(index) > maxDelayHours * HOUR) {
      await this.#save(lead.id, { step: index + 1 });
      report.skipped.push({ leadId: lead.id, reason: "too_late" });
      return;
    }
    if (booked) {
      report.skipped.push({ leadId: lead.id, reason: "appointment" });
      return;
    }
    if (onlyInBusinessHours && !isWithinBusinessHours(now, this.#config.businessHours)) return;
    if (state.lastSentAt && now.getTime() - Date.parse(state.lastSentAt) < minHoursBetween * HOUR) return;

    const channels = this.#channels.filter(
      (channel) =>
        addressFor(channel.name, contact) !== undefined &&
        (channel.name !== "whatsapp" || hasWhatsAppOptIn(contact, lead, this.#config.whatsapp)),
    );
    if (channels.length === 0) {
      report.skipped.push({ leadId: lead.id, reason: "no_channel" });
      return;
    }

    await this.#send(context, channels, index, days.length);
  }

  async #send(context: Context, channels: readonly MessageChannel[], index: number, steps: number): Promise<void> {
    const { lead, contact, state, now, report } = context;
    const language = await this.#language(lead, contact);
    const values = await this.#values(lead, contact);
    const last = index === steps - 1;

    // Marked before sending: if something breaks halfway, the message is missed rather than repeated.
    await this.#save(lead.id, { step: index + 1, lastSentAt: now.toISOString() });

    const written = new Map<ChannelName, { writtenBy: WrittenBy; aiProblem?: string }>();
    let overtaken: Overtaken | undefined;
    const { delivered, errors } = await deliver({
      channels,
      contact,
      retry: this.#retry,
      compose: async (channel) => {
        const { message, ...how } = await this.#compose(channel, lead, language, index, last, values);
        // Drafting takes seconds: this is the last moment to hold the message back.
        overtaken ??= await this.#overtaken(lead, state.since ?? lead.createdAt);
        if (overtaken) throw new Error(`Not sent: ${overtaken}`);
        written.set(channel, how);
        return { ...message, idempotencyKey: `follow-up:${lead.id}:${state.since}:${index + 1}` };
      },
    });

    if (!delivered && overtaken) {
      await this.#save(lead.id, { step: state.step, lastSentAt: state.lastSentAt });
      // A change of status is handled by the next run, which starts the right sequence.
      if (overtaken !== "status_changed") await this.#stop(context, overtaken);
      return;
    }
    if (!delivered) {
      await this.#failed(context, index, errors.map(({ channel, error }) => `${channel}: ${String(error)}`).join("; "));
      report.failed.push({ leadId: lead.id, error: errors[0]?.error });
      return;
    }

    const how = written.get(delivered.channel) ?? { writtenBy: "template" as const };
    await this.#save(lead.id, { failures: 0 });
    await this.#note(lead, [this.#noteBody(index, steps, delivered.channel, delivered.message, how), unconfirmedNote(delivered)].filter(Boolean).join("\n\n"));
    report.sent.push({
      leadId: lead.id,
      step: index + 1,
      steps,
      channel: delivered.channel,
      writtenBy: how.writtenBy,
      message: delivered.message,
      ...(how.aiProblem !== undefined && { aiProblem: how.aiProblem }),
    });
  }

  /** What happened to the lead since the run read it. */
  async #overtaken(lead: Lead, since: string): Promise<Overtaken | undefined> {
    const fresh = await this.#crm.getLead(lead.id);
    if ((await this.#crm.getContact(fresh.contactId)).doNotContact) return "do_not_contact";
    if ((lastReplyAt(fresh) ?? "") >= since) return "replied";
    return fresh.status === lead.status ? undefined : "status_changed";
  }

  /** Puts the step back to try it on the next run, up to `maxAttempts`. */
  async #failed({ lead, state }: Context, index: number, reason: string): Promise<void> {
    const failures = state.failures + 1;
    const giveUp = failures >= this.#config.sending.maxAttempts;
    await this.#save(lead.id, {
      step: giveUp ? index + 1 : state.step,
      failures: giveUp ? 0 : failures,
      lastSentAt: state.lastSentAt,
    });
    this.#logger.warn("Follow-up could not be sent", { leadId: lead.id, failures, giveUp, reason });
    if (!giveUp) return;
    await this.#note(lead, `⚠ Follow-up could not be sent after ${failures} tries. ${reason}`);
    await this.#alerts?.send({
      level: "warning",
      title: "Follow-up could not be sent",
      message: `Check the email or phone of this lead. ${reason}`,
      ...(lead.ownerId !== undefined && { recipients: [lead.ownerId] }),
      context: { leadId: lead.id },
    });
  }

  async #language(lead: Lead, contact: Contact): Promise<Language> {
    const known = contact.language?.slice(0, 2).toLowerCase();
    if (known === "en" || known === "es") return known;
    const notes = await this.#crm.listNotes({ type: "lead", id: lead.id });
    const text = [lead.message, lead.service, ...repliesIn(notes)].filter(Boolean).join(" ");
    return detectLanguage(text, this.#config.defaultLanguage);
  }

  /**
   * Facts a message may use. From the conversation, only what the person said themselves:
   * the team's internal notes never reach a customer message.
   */
  async #values(lead: Lead, contact: Contact): Promise<TemplateValues> {
    const owner = lead.ownerId === undefined ? undefined : await this.#crm.getUser(lead.ownerId).catch(() => undefined);
    return {
      firstName: safeName(contact.firstName),
      service: safeValue(lead.service),
      company: this.#config.company,
      agent: owner?.active ? owner.name.split(" ")[0] : undefined,
    };
  }

  /** A short line of the last thing the person told us, to make the draft personal. */
  async #recap(lead: Lead, language: Language): Promise<string | undefined> {
    const notes = await this.#crm.listNotes({ type: "lead", id: lead.id });
    const said = repliesIn(notes).at(-1) ?? lead.message;
    if (!said) return undefined;
    const summary = await this.#ai.summarize({ text: said, maxSentences: 1, language });
    return safeValue(summary, RECAP_LENGTH);
  }

  async #compose(
    channel: ChannelName,
    lead: Lead,
    language: Language,
    index: number,
    last: boolean,
    values: TemplateValues,
  ): Promise<{ message: Omit<OutgoingMessage, "to">; writtenBy: WrittenBy; aiProblem?: string }> {
    const templates = this.#config.templates[language];

    // Outside the 24-hour window WhatsApp only accepts approved templates.
    if (channel === "whatsapp" && !whatsAppWindowOpen(lead, this.#now())) {
      const template = last ? templates.whatsappLast : templates.whatsappFollowUp;
      return {
        message: whatsAppTemplate(template, values, language),
        writtenBy: "whatsapp_template",
      };
    }

    const fixed = last ? templates.last : templates.followUp;
    const finish = (body: string, subject: string): Omit<OutgoingMessage, "to"> => ({
      body: `${body}\n\n${templates.optOut}`,
      ...(channel === "email" && { subject }),
    });
    let aiProblem: string | undefined;

    if (this.#config.ai.enabled) {
      try {
        const draft = await withTimeout(
          (async () =>
            this.#ai.draft({
              purpose: last ? "follow_up_last" : index === 0 ? "follow_up" : "follow_up_middle",
              language,
              channel,
              tone: this.#config.ai.tone,
              context: { ...values, recap: await this.#recap(lead, language) },
            }))(),
          this.#config.ai.timeoutMs,
        );
        aiProblem = draftProblem([draft.subject, draft.body].filter(Boolean).join("\n"), [this.#config.company]);
        if (aiProblem === undefined) {
          return { message: finish(draft.body, draft.subject || fillTemplate(fixed.subject, values)), writtenBy: "ai" };
        }
        aiProblem = `the draft ${aiProblem}`;
      } catch (error) {
        aiProblem = "the AI did not answer";
        this.#logger.warn("AI draft failed, using the template", { leadId: lead.id, error });
      }
    }

    return {
      message: finish(fillTemplate(fixed.body, values), fillTemplate(fixed.subject, values)),
      writtenBy: "template",
      ...(aiProblem !== undefined && { aiProblem }),
    };
  }

  #noteBody(
    index: number,
    steps: number,
    channel: ChannelName,
    message: OutgoingMessage,
    how: { writtenBy: WrittenBy; aiProblem?: string },
  ): string {
    const source = {
      ai: "AI draft",
      template: "fixed template",
      whatsapp_template: `WhatsApp template ${message.template?.name ?? ""}`,
    }[how.writtenBy];
    const lines = [`Follow-up ${index + 1}/${steps} sent by ${channel} to ${message.to} (${source})`];
    if (how.aiProblem !== undefined) lines.push(`AI not used: ${how.aiProblem}.`);
    if (message.subject !== undefined) lines.push(`Subject: ${message.subject}`);
    return [...lines, "", message.body].join("\n");
  }

  async #note(lead: Lead, body: string): Promise<void> {
    await this.#crm.createNote({ target: { type: "lead", id: lead.id }, body });
  }

  async #checkForgotten({ lead: found, contact, state, now, report, run }: Context): Promise<void> {
    const { enabled, statuses, idleHours, escalateToRoles, onlyInBusinessHours, maxIdleDays } = this.#config.forgotten;
    if (!enabled || !statuses.includes(found.status) || contact.doNotContact) return;
    if (onlyInBusinessHours && !isWithinBusinessHours(now, this.#config.businessHours)) return;
    if (now.getTime() < (this.#quietUntil.get(found.id) ?? 0)) return;

    // Moving the lead to another status is also something a person did.
    const moved = found.status === "new" ? undefined : state.since;
    const idleSince = (start: string): number => now.getTime() - Date.parse(start);
    // Notes cost a request each: they are read only when nothing else shows that somebody is on it.
    if (idleSince(latest(found.createdAt, await knownTeamActivity(run, found), moved, lastReplyAt(found))) < idleHours * HOUR) return;

    // Read again: sending takes a while, and the person may have written meanwhile.
    const lead = await this.#crm.getLead(found.id);
    if (lead.status !== found.status) return;
    const replied = lastReplyAt(lead);
    const start = latest(lead.createdAt, await lastTeamActivity(run, lead), moved, replied);
    const idle = idleSince(start);
    // Whatever happens from now on, this lead cannot be forgotten before that time.
    const quiet = (since: number): void => void this.#quietUntil.set(lead.id, since + idleHours * HOUR);
    if (idle < idleHours * HOUR) return quiet(Date.parse(start));
    if (idle > maxIdleDays * DAY || state.alerted === start) return quiet(now.getTime());

    const users = await this.#crm.listUsers({ active: true });
    const recipients = users.filter((user) => this.#mustKnow(user, lead, escalateToRoles)).map((user) => user.id);
    const awaitingAnswer = replied !== undefined && replied === start;
    const hours = Math.floor(idle / HOUR);
    const name = [contact.firstName, contact.lastName].filter(Boolean).join(" ");
    const owner = users.find((user) => user.id === lead.ownerId)?.name ?? "nobody";

    const result = await this.#alerts?.send({
      level: lead.score === "hot" || awaitingAnswer ? "critical" : "warning",
      title: `Forgotten lead: ${name}`,
      message: awaitingAnswer
        ? `${name} answered ${hours} h ago and nobody has replied. Salesperson: ${owner}.`
        : `No activity on ${name} for ${hours} h. Salesperson: ${owner}.`,
      recipients,
      context: { leadId: lead.id, status: lead.status, score: lead.score },
    });
    // If no channel took it, try again on the next run.
    if (!result || (result.delivered.length === 0 && result.failed.length > 0)) return;

    await this.#save(lead.id, { alerted: start });
    quiet(now.getTime());
    report.alerts.push({ leadId: lead.id, idleHours: hours, awaitingAnswer, recipients });
  }

  #mustKnow(user: User, lead: Lead, roles: readonly User["role"][]): boolean {
    return user.id === lead.ownerId || roles.includes(user.role);
  }
}
