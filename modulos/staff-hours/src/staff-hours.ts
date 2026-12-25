import { randomUUID } from "node:crypto";
import {
  createLogger,
  daysBetween,
  detectLanguage,
  localDate,
  KeyedQueue,
  MemoryQueue,
  normalizePhone,
  yesOrNo,
  type AiAdapter,
  type Alerts,
  type CrmAdapter,
  type Deal,
  type Language,
  type Logger,
} from "../../../src/core/index.ts";
import { parseConfig, type Employee, type StaffHoursConfig } from "./config.ts";
import { TimeLog, type TimeEntry } from "./log.ts";
import { addDays, periodOf, summarize, weekday, weekStart, type PayrollSummary, type PeriodKind } from "./pay.ts";
import { matchProject, namesNoJob, understand } from "./understand.ts";

export interface MessageResult {
  /**
   * - `confirm`: understood, waiting for "yes"
   * - `saved` / `discarded`: the answer to that question
   * - `question`: something is missing
   * - `ignored`: not from an employee
   */
  status: "confirm" | "saved" | "discarded" | "question" | "ignored";
  /** What to answer the worker. */
  reply?: string;
  employeeId?: string;
  entries: TimeEntry[];
}

export interface HoursAlert {
  type: "missing" | "long_day" | "long_week" | "day_off" | "unconfirmed";
  employeeId: string;
  date: string;
  message: string;
}

export interface StaffHoursOptions {
  crm: CrmAdapter;
  ai: AiAdapter;
  /** Where the daily check reports. */
  alerts?: Alerts;
  /** Raw or parsed config. Validated here. */
  config?: unknown;
  logger?: Logger;
  now?: () => Date;
}

/** A yes days later may be about something else. */
const PENDING_HOURS = 48;

const TEXT = {
  en: {
    confirm: (lines: string) => `I understood:\n${lines}\nReply YES to save it, or NO.`,
    saved: (lines: string) => `Saved:\n${lines}\nThank you.`,
    discarded: "Discarded. Send it again when you like.",
    nothing: "There is nothing waiting for your yes.",
    noHours: 'How many hours? For example: "8h at Main St today".',
    unclear: 'I did not get all the hours. Send one line per day and job, like "Monday 8h Main St".',
    whichDay: (text: string, day: string) => `I am not sure which day "${text}" is. Send it again with the month in letters, like "${day}".`,
    tooMany: "A day cannot have more than 24 hours. Please send it again.",
    future: "That day has not arrived yet. Please send it again.",
    old: "That day is too far back. Ask your manager to add it.",
    project: (names: string) => `Which project? Send it again naming one:\n${names}`,
    already: (hours: number) => ` (you already had ${hours} h that day on it)`,
  },
  es: {
    confirm: (lines: string) => `Entendí:\n${lines}\nResponde SÍ para guardarlo, o NO.`,
    saved: (lines: string) => `Guardado:\n${lines}\nGracias.`,
    discarded: "Descartado. Mándalo de nuevo cuando quieras.",
    nothing: "No hay nada esperando tu confirmación.",
    noHours: '¿Cuántas horas? Por ejemplo: "hoy 8h en Main St".',
    unclear: 'No entendí todas las horas. Manda una línea por día y obra, como "lunes 8h Main St".',
    whichDay: (text: string, day: string) => `No sé qué día es "${text}". Mándalo de nuevo con el mes en letras, como "${day}".`,
    tooMany: "Un día no puede tener más de 24 horas. Mándalo de nuevo.",
    future: "Ese día todavía no llega. Mándalo de nuevo.",
    old: "Ese día es muy antiguo. Pide a tu encargado que lo agregue.",
    project: (names: string) => `¿De qué obra? Mándalo de nuevo con el nombre:\n${names}`,
    already: (hours: number) => ` (ya tenías ${hours} h ese día en esa obra)`,
  },
} as const;

/** "Mar 2" or "2 de marzo": a day nobody can read two ways. */
const dayInWords = (date: string, language: Language): string =>
  new Intl.DateTimeFormat(language === "es" ? "es" : "en-US", { day: "numeric", month: language === "es" ? "long" : "short", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`));

export class StaffHours {
  readonly #crm: CrmAdapter;
  readonly #ai: AiAdapter;
  readonly #alerts: Alerts | undefined;
  readonly #config: StaffHoursConfig;
  readonly #logger: Logger;
  readonly #now: () => Date;
  readonly #log: TimeLog;
  /** One change at a time: a "yes" sent twice must not count twice. */
  readonly #queue = new MemoryQueue({ concurrency: 1 });
  /** A crew writes at the end of the day, all together. Reading a message takes seconds, so several are read at once. */
  readonly #people = new KeyedQueue({ concurrency: 5 });

  constructor(options: StaffHoursOptions) {
    this.#crm = options.crm;
    this.#ai = options.ai;
    this.#alerts = options.alerts;
    this.#config = parseConfig(options.config);
    this.#logger = options.logger ?? createLogger({ scope: "staff-hours" });
    this.#now = options.now ?? (() => new Date());
    this.#log = new TimeLog(this.#crm, this.#now);
  }

  #today(): string {
    return localDate(this.#now(), this.#config.timezone);
  }

  /** Jobs hours can go to: deals that are won. */
  async projects(): Promise<Deal[]> {
    const won = new Set((await this.#crm.listStages()).filter((stage) => stage.outcome === "won").map((stage) => stage.id));
    return (await this.#crm.listDeals()).filter((deal) => won.has(deal.stageId));
  }

  /** Call it from the WhatsApp or SMS webhook, and send back the reply. */
  async handleMessage(message: { from: string; text: string }): Promise<MessageResult> {
    const phone = normalizePhone(message.from);
    const employee = this.#config.employees.find((item) => item.active && item.phone !== undefined && normalizePhone(item.phone) === phone);
    // Customers write to the same number: they do not wait for the crew.
    if (!phone || !employee) {
      this.#logger.warn("Message from a number that is not an employee");
      return { status: "ignored", entries: [] };
    }
    const language: Language = employee.language ?? detectLanguage(message.text, this.#config.defaultLanguage);
    return this.#people.add([employee.id], async () => {
      const answer = yesOrNo(message.text);
      if (answer !== undefined) return this.#queue.add(() => this.#answer(employee, language, answer === "yes"));
      const found = await this.#read(message.text);
      return this.#queue.add(() => this.#record(employee, language, message.text, found));
    });
  }

  #read(message: string): ReturnType<typeof understand> {
    return understand({
      ai: this.#ai,
      message,
      today: this.#today(),
      useAi: this.#config.ai.enabled,
      timeoutMs: this.#config.ai.timeoutMs,
      maxBackdateDays: this.#config.maxBackdateDays,
    });
  }

  async #waiting(employeeId: string): Promise<TimeEntry[]> {
    const since = this.#now().getTime() - PENDING_HOURS * 3_600_000;
    return (await this.#log.read()).filter(
      (entry) => entry.employeeId === employeeId && entry.status === "pending" && Date.parse(entry.createdAt) >= since,
    );
  }

  async #answer(employee: Employee, language: Language, yes: boolean): Promise<MessageResult> {
    const words = TEXT[language];
    const waiting = await this.#waiting(employee.id);
    if (waiting.length === 0) return { status: "question", reply: words.nothing, employeeId: employee.id, entries: [] };
    // The manager may have added hours to that day in the meantime.
    if (yes) {
      const counted = (await this.#log.read()).filter((entry) => entry.employeeId === employee.id && entry.status === "confirmed");
      const over = waiting.some(({ date }) => [...counted, ...waiting].filter((entry) => entry.date === date).reduce((sum, entry) => sum + entry.hours, 0) > 24);
      if (over) return { status: "question", reply: words.tooMany, employeeId: employee.id, entries: [] };
    }
    for (const entry of waiting) {
      await this.#log.write(entry.dealId, { kind: yes ? "confirm" : "void", id: entry.id }, `${yes ? "confirmed by" : "discarded by"} ${employee.name}: ${this.#line(entry)}`);
      if (yes) entry.status = "confirmed";
    }
    return {
      status: yes ? "saved" : "discarded",
      reply: yes ? words.saved(waiting.map((entry) => this.#line(entry)).join("\n")) : words.discarded,
      employeeId: employee.id,
      entries: waiting,
    };
  }

  #line(entry: Pick<TimeEntry, "hours" | "date" | "project">): string {
    return `• ${entry.hours} h · ${entry.date} · ${entry.project}`;
  }

  async #record(employee: Employee, language: Language, message: string, found: Awaited<ReturnType<typeof understand>>): Promise<MessageResult> {
    const words = TEXT[language];
    const today = this.#today();
    const question = (reply: string): MessageResult => ({ status: "question", reply, employeeId: employee.id, entries: [] });

    if (found.some((item) => item.unclear)) return question(words.unclear);
    const records = found.filter((item) => item.hours !== null);
    if (records.length === 0) return question(words.noHours);
    const doubt = records.find((item) => item.whichDay)?.whichDay;
    if (doubt) return question(words.whichDay(doubt.text, dayInWords(doubt.options[0] ?? today, language)));
    const projects = await this.projects();
    const counted = (await this.#log.read()).filter((entry) => entry.employeeId === employee.id && entry.status === "confirmed");
    const ready: { hours: number; date: string; deal: Deal }[] = [];
    // All or nothing: a half understood message is asked again.
    for (const item of records) {
      const hours = item.hours!;
      const day = [...counted.filter((entry) => entry.date === item.date), ...records.filter((other) => other.date === item.date)];
      if (hours <= 0 || day.reduce((sum, other) => sum + other.hours!, 0) > 24) return question(words.tooMany);
      if (item.date > today) return question(words.future);
      if (daysBetween(item.date, today) > this.#config.maxBackdateDays) return question(words.old);
      // With one part, or in "Monday 8h, Tuesday 9h Main St", the whole message names the project.
      const deal = matchProject(records.length === 1 || namesNoJob(item.text) ? message : item.text, projects);
      if (!deal) return question(words.project(projects.map((project) => `• ${project.title}`).join("\n")));
      ready.push({ hours, date: item.date, deal });
    }

    // A new message replaces what was still waiting for a yes.
    for (const old of await this.#waiting(employee.id)) {
      await this.#log.write(old.dealId, { kind: "void", id: old.id }, `replaced by a newer message: ${this.#line(old)}`);
    }
    const before = await this.#log.read();
    const entries: TimeEntry[] = [];
    const lines: string[] = [];
    for (const { hours, date, deal } of ready) {
      const entry = await this.#save(employee, { hours, date, deal, source: "message", status: "pending" });
      entries.push(entry);
      const already = before
        .filter((other) => other.employeeId === employee.id && other.date === date && other.dealId === deal.id && other.status === "confirmed")
        .reduce((sum, other) => sum + other.hours, 0);
      lines.push(this.#line(entry) + (already > 0 ? words.already(already) : ""));
    }
    return { status: "confirm", reply: words.confirm(lines.join("\n")), employeeId: employee.id, entries };
  }

  async #save(
    employee: Employee,
    record: { hours: number; date: string; deal: Deal; source: TimeEntry["source"]; status: TimeEntry["status"] },
  ): Promise<TimeEntry> {
    const { deal, ...data } = record;
    const entry = { id: randomUUID(), employeeId: employee.id, ...data };
    const state = entry.status === "pending" ? " (waiting for confirmation)" : "";
    await this.#log.write(deal, { kind: "entry", ...entry }, `${employee.name}: ${entry.hours} h on ${entry.date}${state}`);
    return { ...entry, dealId: deal.id, project: deal.title, createdAt: this.#now().toISOString() };
  }

  #employee(id: string): Employee {
    const employee = this.#config.employees.find((item) => item.id === id);
    if (!employee) throw new Error(`Unknown employee: ${id}`);
    return employee;
  }

  /** From a form or by a manager: it counts right away. `project` is a deal id or part of its title. */
  log(input: { employeeId: string; hours: number; project: string; date?: string }): Promise<TimeEntry> {
    return this.#queue.add(async () => {
      const employee = this.#employee(input.employeeId);
      const date = input.date ?? this.#today();
      if (!(input.hours > 0 && input.hours <= 24)) throw new Error("Hours must be between 0 and 24");
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date)) || date > this.#today()) {
        throw new Error(`Not a day that has happened: ${date}`);
      }
      const projects = await this.projects();
      const deal = projects.find((item) => item.id === input.project) ?? matchProject(input.project, projects);
      if (!deal) throw new Error(`No single project matches "${input.project}"`);
      const already = (await this.#log.read())
        .filter((entry) => entry.employeeId === employee.id && entry.date === date && entry.status === "confirmed")
        .reduce((sum, entry) => sum + entry.hours, 0);
      if (already + input.hours > 24) throw new Error(`That would be more than 24 hours on ${date}`);
      return this.#save(employee, { hours: Math.round(input.hours * 100) / 100, date, deal, source: "form", status: "confirmed" });
    });
  }

  /** Takes a record out. The note that explains why stays on the job. */
  remove(entryId: string, by: string): Promise<void> {
    return this.#queue.add(async () => {
      const user = await this.#crm.getUser(by);
      if (!user.active) throw new Error(`${user.name} is not an active user`);
      const entry = (await this.#log.read()).find((item) => item.id === entryId);
      if (!entry) throw new Error(`No time record ${entryId}`);
      await this.#log.write(entry.dealId, { kind: "void", id: entry.id }, `removed by ${user.name}: ${this.#line(entry)}`);
    });
  }

  async entries(from?: string, to?: string): Promise<TimeEntry[]> {
    return (await this.#log.read({ fresh: true })).filter((entry) => (!from || entry.date >= from) && (!to || entry.date <= to));
  }

  /** Hours and pay of the period that contains `date` (today by default). */
  async summary(kind: PeriodKind = "weekly", date: string = this.#today()): Promise<PayrollSummary> {
    return summarize(await this.#log.read({ fresh: true }), this.#config.employees, periodOf(kind, date, this.#config), this.#config);
  }

  /** Run it every morning: looks at yesterday and tells the managers what is off. */
  async check(date: string = addDays(this.#today(), -1)): Promise<HoursAlert[]> {
    const all = await this.#log.read();
    const { alerts, workDays, holidays, weekStartsOn } = this.#config;
    const found: HoursAlert[] = [];
    const workDay = workDays.includes(weekday(date)) && !holidays.includes(date);
    for (const employee of this.#config.employees.filter((item) => item.active)) {
      const own = all.filter((entry) => entry.employeeId === employee.id);
      const add = (type: HoursAlert["type"], text: string) => found.push({ type, employeeId: employee.id, date, message: `${employee.name}: ${text}` });
      const total = (list: TimeEntry[]) => Math.round(list.reduce((sum, entry) => sum + entry.hours, 0) * 100) / 100;
      const day = own.filter((entry) => entry.date === date);
      const confirmed = day.filter((entry) => entry.status === "confirmed");
      const pending = day.filter((entry) => entry.status === "pending");

      if (alerts.missing && workDay && day.length === 0) add("missing", `no hours reported for ${date}`);
      if (pending.length > 0) add("unconfirmed", `${total(pending)} h of ${date} still wait for their yes`);
      if (total(day) > alerts.maxDailyHours) add("long_day", `${total(day)} h on ${date}`);
      if (!workDay && confirmed.length > 0) add("day_off", `${total(confirmed)} h on ${date}, a day off`);
      const week = weekStart(date, weekStartsOn);
      const weekHours = total(own.filter((entry) => entry.date >= week && entry.date <= date));
      if (weekHours > alerts.maxWeeklyHours) add("long_week", `${weekHours} h so far this week`);
    }
    if (found.length > 0) {
      const managers = (await this.#crm.listUsers({ active: true })).filter((user) => user.role === "manager").map((user) => user.id);
      await this.#alerts?.send({
        level: "warning",
        title: `Hours to check for ${date}`,
        message: found.map((alert) => alert.message).join("\n"),
        recipients: managers,
      });
    }
    return found;
  }
}
