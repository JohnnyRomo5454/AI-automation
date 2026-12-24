import {
  addressFor,
  createLogger,
  deliver,
  detectLanguage,
  fillTemplate,
  formatDateTime,
  hasWhatsAppOptIn,
  isTimeZone,
  isWithinBusinessHours,
  MemoryQueue,
  normalizeEmail,
  normalizePhone,
  safeName,
  safeValue,
  whatsAppTemplate,
  whatsAppWindowOpen,
  type AiAdapter,
  type Alerts,
  type Appointment,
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
  type User,
  unconfirmedNote,
} from "../../../src/core/index.ts";
import { buildBrief } from "./brief.ts";
import { parseConfig, type AppointmentsConfig } from "./config.ts";
import type { Booked, BookingEvent, Cancelled } from "./events.ts";
import { safeLink } from "./links.ts";
import { normalizeCalcom, normalizeCalendly } from "./sources.ts";

export interface HandleResult {
  /**
   * - `booked` / `rescheduled` / `cancelled` / `no_show` / `attended`: written to the CRM
   * - `unchanged`: the same delivery again, or nothing new
   * - `unknown`: we have no appointment with that booking id
   * - `ignored`: an event this module does not use
   */
  status: "booked" | "rescheduled" | "cancelled" | "no_show" | "attended" | "unchanged" | "unknown" | "ignored";
  appointmentId?: string;
  contactId?: string;
}

export interface SentReminder {
  appointmentId: string;
  hoursBefore: number;
  channel: ChannelName;
  message: OutgoingMessage;
}

export interface HandledNoShow {
  appointmentId: string;
  taskId?: string;
  /** The message to book again, when one was sent. */
  message?: OutgoingMessage;
  channel?: ChannelName;
}

export interface SentBrief {
  appointmentId: string;
  ownerId?: string;
  text: string;
  summarized: boolean;
}

export interface TickReport {
  reminders: SentReminder[];
  noShows: HandledNoShow[];
  briefs: SentBrief[];
  /** Appointments the salesperson was asked about: did they come? */
  asked: string[];
  failed: { appointmentId: string; error: unknown }[];
}

export interface AppointmentsOptions {
  crm: CrmAdapter;
  ai: AiAdapter;
  channels: readonly MessageChannel[];
  /** Where the pre-appointment brief and the problems go. Without it the brief is only a note. */
  alerts?: Alerts;
  /** Raw or parsed config. Validated here. */
  config?: unknown;
  logger?: Logger;
  now?: () => Date;
  retry?: RetryOptions;
}

/** Custom fields of the appointment. */
const F = {
  booking: "booking_id",
  /** Ids this appointment had before it was moved, one per line. */
  previous: "booking_previous_ids",
  provider: "booking_provider",
  /** When the current time was agreed. */
  bookedAt: "booked_at",
  timeZone: "attendee_time_zone",
  language: "attendee_language",
  rescheduleUrl: "reschedule_url",
  reminders: "reminders_done",
  failures: "reminder_failures",
  brief: "brief_sent",
  asked: "attendance_asked",
  noShowTask: "no_show_task",
  noShowMessage: "no_show_message",
} as const;

const HOUR = 3_600_000;
const MINUTE = 60_000;
const OPEN_STATUSES: readonly Appointment["status"][] = ["scheduled", "confirmed"];

const text = (appointment: Appointment, field: string): string | undefined => {
  const value = appointment.customFields[field];
  return typeof value === "string" && value !== "" ? value : undefined;
};

/** Which booking this appointment comes from. Undefined when a person created it in the CRM. */
export function bookingOf(appointment: Appointment): { provider: string; bookingId: string } | undefined {
  const [provider, bookingId] = [text(appointment, F.provider), text(appointment, F.booking)];
  return provider === undefined || bookingId === undefined ? undefined : { provider, bookingId };
}

export class Appointments {
  readonly #crm: CrmAdapter;
  readonly #ai: AiAdapter;
  readonly #channels: readonly MessageChannel[];
  readonly #alerts: Alerts | undefined;
  readonly #config: AppointmentsConfig;
  readonly #logger: Logger;
  readonly #now: () => Date;
  readonly #retry: RetryOptions;
  readonly #hosts: readonly string[];
  /** Webhooks one at a time, so one booking is never written twice. They do not wait for a run. */
  readonly #webhooks = new MemoryQueue({ concurrency: 1 });
  /** One run at a time: two overlapping crons must not send the same reminder. */
  readonly #runs = new MemoryQueue({ concurrency: 1 });

  constructor(options: AppointmentsOptions) {
    this.#crm = options.crm;
    this.#ai = options.ai;
    this.#config = parseConfig(options.config);
    this.#alerts = options.alerts;
    this.#logger = options.logger ?? createLogger({ scope: "appointments" });
    this.#now = options.now ?? (() => new Date());
    this.#retry = options.retry ?? {};
    this.#channels = this.#config.channels.flatMap((name) => options.channels.filter((channel) => channel.name === name));
    if (this.#channels.length === 0) throw new Error(`No channel given for: ${this.#config.channels.join(", ")}`);
    const { bookingUrl, linkHosts } = this.#config;
    this.#hosts = bookingUrl ? [...linkHosts, new URL(bookingUrl).hostname] : linkHosts;
  }

  /** Body of a Cal.com webhook. Check its signature first: see `verifyCalcomSignature`. */
  async handleCalcom(payload: unknown): Promise<HandleResult[]> {
    return this.#handleAll(normalizeCalcom(payload));
  }

  /** Body of a Calendly webhook. Check its signature first: see `verifyCalendlySignature`. */
  async handleCalendly(payload: unknown): Promise<HandleResult[]> {
    return this.#handleAll(normalizeCalendly(payload));
  }

  async #handleAll(events: BookingEvent[]): Promise<HandleResult[]> {
    if (events.length === 0) return [{ status: "ignored" }];
    const results: HandleResult[] = [];
    for (const event of events) results.push(await this.handle(event));
    return results;
  }

  /** Entry point for any other booking tool, once converted to `BookingEvent`. */
  handle(event: BookingEvent): Promise<HandleResult> {
    return this.#webhooks.add(async () => {
      if (event.action === "booked") return this.#book(event);
      const appointment = await this.#find(event.provider, event.bookingId);
      if (!appointment) {
        this.#logger.warn("No appointment for this booking", { action: event.action, bookingId: event.bookingId });
        return { status: "unknown" };
      }
      if (event.action === "cancelled") return this.#cancel(appointment, event);
      return event.action === "no_show" ? this.#noShow(appointment) : this.#attended(appointment);
    });
  }

  async #find(provider: string, bookingId: string): Promise<Appointment | undefined> {
    return (await this.#crm.listAppointments()).find(
      (item) => text(item, F.booking) === bookingId && text(item, F.provider) === provider,
    );
  }

  async #book(event: Booked): Promise<HandleResult> {
    // A late copy of the booking as it was before it moved: it must not bring the old time back.
    const moved = (await this.#crm.listAppointments()).find(
      (item) =>
        text(item, F.provider) === event.provider && (text(item, F.previous)?.split("\n").includes(event.bookingId) ?? false),
    );
    if (moved) return { status: "unchanged", appointmentId: moved.id, contactId: moved.contactId };

    const existing =
      (await this.#find(event.provider, event.bookingId)) ??
      (event.previousId === undefined ? undefined : await this.#find(event.provider, event.previousId));
    const startsAt = new Date(event.startsAt).toISOString();
    const endsAt = new Date(event.endsAt).toISOString();
    const newTime = existing && (existing.startsAt !== startsAt || existing.endsAt !== endsAt);
    // A late copy of the original booking must not bring back a cancelled one.
    if (existing && text(existing, F.booking) === event.bookingId && !newTime) {
      return { status: "unchanged", appointmentId: existing.id, contactId: existing.contactId };
    }

    const contact = existing ? await this.#crm.getContact(existing.contactId) : await this.#findOrCreate(event);
    const owner = await this.#owner(event.hostEmail, contact);
    const url = safeLink(event.rescheduleUrl, this.#hosts);
    const formerId = existing && text(existing, F.booking);
    const customFields: Record<string, CustomFieldValue> = {
      ...(formerId !== undefined &&
        formerId !== event.bookingId && {
          [F.previous]: [...(text(existing as Appointment, F.previous)?.split("\n") ?? []), formerId].slice(-10).join("\n"),
        }),
      [F.booking]: event.bookingId,
      [F.provider]: event.provider,
      [F.bookedAt]: this.#now().toISOString(),
      [F.rescheduleUrl]: url ?? null,
      // A new time starts over.
      [F.reminders]: null,
      [F.failures]: null,
      [F.brief]: null,
      [F.asked]: null,
      [F.noShowTask]: null,
      [F.noShowMessage]: null,
      ...(event.attendee.timeZone && isTimeZone(event.attendee.timeZone) && { [F.timeZone]: event.attendee.timeZone }),
      ...(event.attendee.language && { [F.language]: event.attendee.language.slice(0, 2).toLowerCase() }),
    };
    const data = {
      title: safeValue(event.title, 120) ?? "Appointment",
      startsAt,
      endsAt,
      ...(event.location !== undefined && { location: event.location.slice(0, 500) }),
      ...(owner !== undefined && { ownerId: owner.id }),
    };
    const appointment = existing
      ? await this.#crm.updateAppointment(existing.id, { ...data, status: "scheduled", customFields })
      : await this.#crm.createAppointment({ contactId: contact.id, ...data, customFields });

    const when = formatDateTime(new Date(startsAt), this.#config.businessHours.timezone, "en");
    const lines = [`Appointment ${existing ? "moved to" : "booked for"} ${when} (${event.provider})`];
    if (event.notes) lines.push(`They wrote: ${event.notes.slice(0, 1000)}`);
    await this.#note(contact.id, lines.join("\n"));
    // What they wrote is also something the brief should read, apart from the automatic line.
    if (event.notes && !existing) await this.#note(contact.id, `Booking form: ${event.notes.slice(0, 1000)}`);
    return { status: existing ? "rescheduled" : "booked", appointmentId: appointment.id, contactId: contact.id };
  }

  /** Known people keep their record. No lead is created: a booking must not trigger a "thanks for writing". */
  async #findOrCreate({ attendee, provider, hostEmail }: Booked): Promise<Contact> {
    const email = normalizeEmail(attendee.email);
    const phone = normalizePhone(attendee.phone, this.#config.phone);
    let [contact] = email === undefined ? [] : await this.#crm.listContacts({ email });
    if (!contact && phone !== undefined) [contact] = await this.#crm.listContacts({ phone });
    if (contact) {
      // Empty fields only.
      return this.#crm.updateContact(contact.id, {
        ...(contact.email === undefined && email !== undefined && { email }),
        ...(contact.phone === undefined && phone !== undefined && { phone }),
      });
    }
    const [firstName = "Unknown", ...rest] = (attendee.name?.trim() ?? "").split(/\s+/).filter(Boolean);
    const owner = await this.#owner(hostEmail);
    return this.#crm.createContact({
      firstName,
      lastName: rest.join(" ") || undefined,
      email,
      phone,
      language: attendee.language?.slice(0, 2).toLowerCase(),
      source: provider,
      ownerId: owner?.id,
    });
  }

  /** The host of the meeting, or the contact's salesperson. Only active users. */
  async #owner(hostEmail: string | undefined, contact?: Contact): Promise<User | undefined> {
    const users = await this.#crm.listUsers({ active: true });
    const host = normalizeEmail(hostEmail);
    return (
      users.find((user) => host !== undefined && normalizeEmail(user.email) === host) ??
      users.find((user) => user.id === contact?.ownerId)
    );
  }

  async #cancel(appointment: Appointment, event: Cancelled): Promise<HandleResult> {
    const result = { appointmentId: appointment.id, contactId: appointment.contactId };
    if (appointment.status === "cancelled") return { status: "unchanged", ...result };
    await this.#crm.updateAppointment(appointment.id, { status: "cancelled" });
    const reason = event.reason ? `: ${event.reason.slice(0, 500)}` : "";
    await this.#note(appointment.contactId, `Appointment cancelled${reason}`);
    return { status: "cancelled", ...result };
  }

  /** The provider says they did not come. */
  async #noShow(appointment: Appointment): Promise<HandleResult> {
    const result = { appointmentId: appointment.id, contactId: appointment.contactId };
    if (appointment.status === "no_show" || appointment.status === "cancelled") return { status: "unchanged", ...result };
    await this.#crm.updateAppointment(appointment.id, { status: "no_show" });
    return { status: "no_show", ...result };
  }

  async #attended(appointment: Appointment): Promise<HandleResult> {
    const result = { appointmentId: appointment.id, contactId: appointment.contactId };
    if (appointment.status !== "no_show") return { status: "unchanged", ...result };
    await this.#crm.updateAppointment(appointment.id, { status: "completed" });
    return { status: "attended", ...result };
  }

  /** One run of the scheduler. Call it every 5 to 15 minutes. */
  tick(): Promise<TickReport> {
    return this.#runs.add(async () => {
      const report: TickReport = { reminders: [], noShows: [], briefs: [], asked: [], failed: [] };
      const now = this.#now();
      // Older appointments are history: nothing is sent about them.
      const from = new Date(now.getTime() - (this.#config.noShow.maxDelayHours + 24) * HOUR).toISOString();
      for (const { id } of await this.#crm.listAppointments({ from })) {
        // One broken appointment never stops the others.
        try {
          await this.#process(id, now, report);
        } catch (error) {
          this.#logger.error("Appointment failed", { appointmentId: id, error });
          report.failed.push({ appointmentId: id, error });
        }
      }
      return report;
    });
  }

  async #process(id: string, now: Date, report: TickReport): Promise<void> {
    let appointment = await this.#crm.getAppointment(id);
    const { assumeAfterMinutes, askAfterMinutes } = this.#config.noShow;

    if (OPEN_STATUSES.includes(appointment.status)) {
      if (Date.parse(appointment.startsAt) > now.getTime()) {
        await this.#brief(appointment, now, report);
        await this.#remind(appointment, now, report);
        return;
      }
      const since = now.getTime() - Date.parse(appointment.endsAt);
      if (assumeAfterMinutes !== null && since >= assumeAfterMinutes * MINUTE) {
        appointment = await this.#crm.updateAppointment(id, { status: "no_show" });
      } else if (askAfterMinutes !== null && since >= askAfterMinutes * MINUTE && !text(appointment, F.asked)) {
        await this.#askAttendance(appointment, now, report);
      }
    }
    // Set by the provider, by this run or by a person in the CRM: handled the same way.
    if (appointment.status === "no_show") await this.#handleNoShow(appointment, now, report);
  }

  async #set(id: string, customFields: Record<string, CustomFieldValue>): Promise<Appointment> {
    return this.#crm.updateAppointment(id, { customFields });
  }

  async #note(contactId: string, body: string): Promise<void> {
    await this.#crm.createNote({ target: { type: "contact", id: contactId }, body });
  }

  async #alert(appointment: Appointment, title: string, message: string): Promise<void> {
    await this.#alerts?.send({
      level: "warning",
      title,
      message,
      ...(appointment.ownerId !== undefined && { recipients: [appointment.ownerId] }),
      context: { appointmentId: appointment.id },
    });
  }

  async #brief(appointment: Appointment, now: Date, report: TickReport): Promise<void> {
    const { enabled, hoursBefore } = this.#config.brief;
    if (!enabled || text(appointment, F.brief)) return;
    if (Date.parse(appointment.startsAt) - now.getTime() > hoursBefore * HOUR) return;

    const contact = await this.#crm.getContact(appointment.contactId);
    const brief = await buildBrief({
      crm: this.#crm,
      ai: this.#ai,
      appointment,
      contact,
      timeZone: this.#config.businessHours.timezone,
      useAi: this.#config.ai.enabled,
      timeoutMs: this.#config.ai.timeoutMs,
    });
    const result = await this.#alerts?.send({
      level: "info",
      title: `Before your meeting with ${contact.firstName}`,
      message: brief.text,
      ...(appointment.ownerId !== undefined && { recipients: [appointment.ownerId] }),
      context: { appointmentId: appointment.id },
    });
    // If no channel took it, try again on the next run.
    if (result && result.delivered.length === 0 && result.failed.length > 0) return;

    await this.#set(appointment.id, { [F.brief]: now.toISOString() });
    await this.#note(contact.id, `Pre-appointment brief\n${brief.text}`);
    report.briefs.push({
      appointmentId: appointment.id,
      ...(appointment.ownerId !== undefined && { ownerId: appointment.ownerId }),
      ...brief,
    });
  }

  /** Sends the closest reminder that is due. Older ones are dropped, never sent one after another. */
  async #remind(appointment: Appointment, now: Date, report: TickReport): Promise<void> {
    const start = Date.parse(appointment.startsAt);
    const done = (text(appointment, F.reminders) ?? "").split(",").filter(Boolean);
    const bookedAt = Date.parse(text(appointment, F.bookedAt) ?? appointment.createdAt);
    const due = this.#config.reminders.hoursBefore.filter(
      // Booked later than the reminder time: that reminder makes no sense.
      (hours) => !done.includes(String(hours)) && now.getTime() >= start - hours * HOUR && bookedAt <= start - hours * HOUR,
    );
    if (due.length === 0) return;
    const hoursBefore = Math.min(...due);
    const marked = [...done, ...due.map(String)].join(",");

    const contact = await this.#crm.getContact(appointment.contactId);
    if (contact.doNotContact) {
      await this.#set(appointment.id, { [F.reminders]: marked });
      await this.#note(contact.id, "No reminder: this contact asked not to be contacted.");
      await this.#alert(appointment, "Appointment without reminder", `Call ${contact.firstName} to confirm.`);
      return;
    }

    // Marked before sending: if something breaks halfway, it is missed rather than repeated.
    await this.#set(appointment.id, { [F.reminders]: marked });
    const sent = await this.#send(appointment, contact, "reminder", `reminder:${hoursBefore}`);
    if (sent === "no_channel") {
      await this.#note(contact.id, "No reminder: no email, and no WhatsApp number with opt-in.");
      await this.#alert(appointment, "Appointment without reminder", `Call ${contact.firstName} to confirm.`);
      return;
    }
    if (sent === "cancelled") return;
    if ("error" in sent) {
      const failures = Number(appointment.customFields[F.failures] ?? 0) + 1;
      const giveUp = failures >= this.#config.reminders.maxAttempts;
      await this.#set(appointment.id, {
        [F.failures]: failures,
        ...(!giveUp && { [F.reminders]: done.join(",") }),
      });
      if (giveUp) {
        await this.#note(contact.id, `⚠ Reminder could not be sent. ${String(sent.error)}`);
        await this.#alert(appointment, "Reminder could not be sent", `Call ${contact.firstName} to confirm.`);
      }
      report.failed.push({ appointmentId: appointment.id, error: sent.error });
      return;
    }
    await this.#set(appointment.id, { [F.failures]: null });
    await this.#note(contact.id, `Reminder sent by ${sent.channel} (${hoursBefore} h before)\n\n${sent.message.body}`);
    report.reminders.push({ appointmentId: appointment.id, hoursBefore, ...sent });
  }

  async #askAttendance(appointment: Appointment, now: Date, report: TickReport): Promise<void> {
    const contact = await this.#crm.getContact(appointment.contactId);
    await this.#set(appointment.id, { [F.asked]: now.toISOString() });
    await this.#crm.createTask({
      title: `Did ${contact.firstName} come? Mark the appointment`,
      description: "Mark it as completed or as a no-show. A no-show gets a message to book again.",
      target: { type: "contact", id: contact.id },
      dueAt: now.toISOString(),
      assigneeId: appointment.ownerId,
    });
    report.asked.push(appointment.id);
  }

  async #handleNoShow(appointment: Appointment, now: Date, report: TickReport): Promise<void> {
    const { sendMessage, maxDelayHours, taskDueInHours } = this.#config.noShow;
    const needsTask = !text(appointment, F.noShowTask);
    const needsMessage = sendMessage && !text(appointment, F.noShowMessage);
    if (!needsTask && !needsMessage) return;
    if (now.getTime() - Date.parse(appointment.endsAt) > maxDelayHours * HOUR) return;

    const contact = await this.#crm.getContact(appointment.contactId);
    const handled: HandledNoShow = { appointmentId: appointment.id };

    if (needsTask) {
      const task = await this.#crm.createTask({
        title: `Reschedule: ${contact.firstName} missed the appointment`,
        description: `Phone: ${contact.phone ?? "-"} · Email: ${contact.email ?? "-"}`,
        target: { type: "contact", id: contact.id },
        priority: "high",
        dueAt: new Date(now.getTime() + taskDueInHours * HOUR).toISOString(),
        assigneeId: appointment.ownerId,
      });
      await this.#set(appointment.id, { [F.noShowTask]: task.id });
      handled.taskId = task.id;
    }

    if (needsMessage) {
      const rebooked = (await this.#crm.listAppointments({ contactId: contact.id, from: now.toISOString() })).some(
        (item) => OPEN_STATUSES.includes(item.status),
      );
      if (rebooked || contact.doNotContact) {
        await this.#set(appointment.id, { [F.noShowMessage]: "not_needed" });
      } else if (isWithinBusinessHours(now, this.#config.businessHours)) {
        // Outside business hours it waits for a later run.
        await this.#set(appointment.id, { [F.noShowMessage]: now.toISOString() });
        const sent = await this.#send(appointment, contact, "noShow", "no-show");
        if (typeof sent === "object" && !("error" in sent)) {
          await this.#note(contact.id, `Reschedule message sent by ${sent.channel}\n\n${sent.message.body}`);
          Object.assign(handled, sent);
        } else if (sent !== "cancelled") {
          await this.#alert(appointment, "No-show without message", `Please call ${contact.firstName} to book again.`);
        }
      }
    }

    if (handled.taskId !== undefined || handled.message !== undefined) report.noShows.push(handled);
  }

  /** `cancelled`: the appointment changed while the message was being prepared. */
  async #send(
    appointment: Appointment,
    contact: Contact,
    kind: "reminder" | "noShow",
    key: string,
  ): Promise<{ channel: ChannelName; message: OutgoingMessage } | { error: unknown } | "no_channel" | "cancelled"> {
    const lead = (await this.#crm.listLeads({ contactId: contact.id })).at(-1);
    const provider = text(appointment, F.provider);
    const consent = this.#config.whatsapp;
    const agreed =
      hasWhatsAppOptIn(contact, lead, consent) || (provider !== undefined && consent.optInSources.includes(provider));
    const channels = this.#channels.filter(
      (channel) => addressFor(channel.name, contact) !== undefined && (channel.name !== "whatsapp" || agreed),
    );
    if (channels.length === 0) return "no_channel";

    const language = this.#language(appointment, contact, lead);
    const values = this.#values(appointment, contact, language);
    const fresh = await this.#crm.getAppointment(appointment.id);
    if (fresh.status !== appointment.status || fresh.startsAt !== appointment.startsAt) return "cancelled";

    const { delivered, errors } = await deliver({
      channels,
      contact,
      retry: this.#retry,
      compose: async (channel) => ({
        ...this.#compose(channel, kind, language, lead, values),
        idempotencyKey: `appointment:${appointment.id}:${appointment.startsAt}:${key}`,
      }),
    });
    if (!delivered) return { error: errors[0]?.error };
    if (delivered.unconfirmed) await this.#crm.createNote({ target: { type: "contact", id: contact.id }, body: unconfirmedNote(delivered) });
    return { channel: delivered.channel, message: delivered.message };
  }

  #language(appointment: Appointment, contact: Contact, lead: Lead | undefined): Language {
    for (const value of [contact.language, text(appointment, F.language)]) {
      const known = value?.slice(0, 2).toLowerCase();
      if (known === "en" || known === "es") return known;
    }
    return detectLanguage([lead?.message, appointment.title].filter(Boolean).join(" "), this.#config.defaultLanguage);
  }

  #values(appointment: Appointment, contact: Contact, language: Language): TemplateValues {
    const location = appointment.location;
    const isLink = location !== undefined && /^https?:/i.test(location);
    const url = safeLink(text(appointment, F.rescheduleUrl), this.#hosts) ?? this.#config.bookingUrl;
    return {
      firstName: safeName(contact.firstName),
      company: this.#config.company,
      when: formatDateTime(
        new Date(appointment.startsAt),
        text(appointment, F.timeZone) ?? this.#config.businessHours.timezone,
        language,
      ),
      location: isLink ? safeLink(location, this.#hosts) : safeValue(location, 160),
      rescheduleUrl: url,
    };
  }

  #compose(
    channel: ChannelName,
    kind: "reminder" | "noShow",
    language: Language,
    lead: Lead | undefined,
    values: TemplateValues,
  ): Omit<OutgoingMessage, "to"> {
    const templates = this.#config.templates[language];
    // Outside the 24-hour window WhatsApp only accepts approved templates.
    if (channel === "whatsapp" && !whatsAppWindowOpen(lead, this.#now())) {
      const template = kind === "reminder" ? templates.whatsappReminder : templates.whatsappNoShow;
      return whatsAppTemplate(template, values, language);
    }
    const fixed = templates[kind];
    return {
      body: fillTemplate(fixed.body, values),
      ...(channel === "email" && { subject: fillTemplate(fixed.subject, values) }),
    };
  }
}
