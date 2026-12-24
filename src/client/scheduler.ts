/** Runs the jobs of a client at their time. One process, one scheduler. */
import { readFile, rename, writeFile } from "node:fs/promises";
import { createLogger, type Logger } from "../core/index.ts";
import type { Schedule } from "./config.ts";

export interface Job {
  name: string;
  schedule: Schedule;
  run: () => Promise<unknown>;
}

/** When each job last started, so a restart neither repeats a report nor forgets it. */
export interface JobStore {
  load(): Promise<Record<string, string>>;
  save(state: Record<string, string>): Promise<void>;
}

export class MemoryJobStore implements JobStore {
  #state: Record<string, string> = {};
  load(): Promise<Record<string, string>> {
    return Promise.resolve({ ...this.#state });
  }
  save(state: Record<string, string>): Promise<void> {
    this.#state = { ...state };
    return Promise.resolve();
  }
}

export class FileJobStore implements JobStore {
  readonly #path: string;
  constructor(path: string) {
    this.#path = path;
  }
  async load(): Promise<Record<string, string>> {
    try {
      return JSON.parse(await readFile(this.#path, "utf8")) as Record<string, string>;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return {};
      throw error;
    }
  }
  async save(state: Record<string, string>): Promise<void> {
    // Write and rename, so a crash never leaves half a file.
    await writeFile(`${this.#path}.tmp`, `${JSON.stringify(state, null, 2)}\n`);
    await rename(`${this.#path}.tmp`, this.#path);
  }
}

export interface JobStatus {
  name: string;
  lastRun?: string;
  /** Of the last run. The details are in the log. */
  failed: boolean;
  running: boolean;
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function wallClock(date: Date, timezone: string): { date: string; time: string; day: number } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone, weekday: "short", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(date);
  const part = (type: string): string => parts.find((item) => item.type === type)?.value ?? "";
  return { date: `${part("year")}-${part("month")}-${part("day")}`, time: `${part("hour")}:${part("minute")}`, day: WEEKDAYS.indexOf(part("weekday")) };
}

/** A daily or weekly job runs once on its day, also when the process was down at its exact time. */
export function isDue(schedule: Schedule, last: Date | undefined, now: Date, timezone: string): boolean {
  if ("everyMinutes" in schedule) return last === undefined || now.getTime() - last.getTime() >= schedule.everyMinutes * 60_000;
  const { date, time, day } = wallClock(now, timezone);
  if (schedule.days && !schedule.days.includes(day)) return false;
  if (time < schedule.at) return false;
  return last === undefined || wallClock(last, timezone).date !== date;
}

export interface SchedulerOptions {
  jobs: readonly Job[];
  timezone: string;
  store?: JobStore;
  logger?: Logger;
  now?: () => Date;
  /** Told when a job fails, and not again until it works. */
  onFailure?: (job: string, error: unknown) => Promise<void> | void;
}

export class Scheduler {
  readonly #jobs: readonly Job[];
  readonly #timezone: string;
  readonly #store: JobStore;
  readonly #logger: Logger;
  readonly #now: () => Date;
  readonly #onFailure: SchedulerOptions["onFailure"];
  readonly #running = new Map<string, Promise<void>>();
  readonly #failed = new Set<string>();
  #last: Record<string, string> | undefined;
  #saving: Promise<void> = Promise.resolve();
  #timer: NodeJS.Timeout | undefined;

  constructor(options: SchedulerOptions) {
    this.#jobs = options.jobs;
    this.#timezone = options.timezone;
    this.#store = options.store ?? new MemoryJobStore();
    this.#logger = options.logger ?? createLogger({ scope: "scheduler" });
    this.#now = options.now ?? (() => new Date());
    this.#onFailure = options.onFailure;
  }

  start(everyMs = 30_000): void {
    if (this.#timer) return;
    const look = (): void => void this.runDue().catch((error: unknown) => this.#logger.error("The schedule could not be read", { error }));
    look();
    this.#timer = setInterval(look, everyMs);
  }

  /** No new jobs, and waits for the ones that are running. */
  async stop(): Promise<void> {
    clearInterval(this.#timer);
    this.#timer = undefined;
    await Promise.all(this.#running.values());
    await this.#saving;
  }

  /** Starts what is due. A job never overlaps with itself, and a slow one does not hold the others. */
  async runDue(): Promise<void> {
    this.#last ??= await this.#store.load();
    const now = this.#now();
    for (const job of this.#jobs) {
      const saved = this.#last[job.name];
      if (this.#running.has(job.name) || !isDue(job.schedule, saved === undefined ? undefined : new Date(saved), now, this.#timezone)) continue;
      this.#last[job.name] = now.toISOString();
      const work = this.#run(job).finally(() => this.#running.delete(job.name));
      this.#running.set(job.name, work);
      await this.#save();
    }
  }

  /** Waits for what `runDue` started. */
  async onIdle(): Promise<void> {
    await Promise.all(this.#running.values());
  }

  status(): JobStatus[] {
    return this.#jobs.map(({ name }) => {
      const lastRun = this.#last?.[name];
      return { name, ...(lastRun !== undefined && { lastRun }), failed: this.#failed.has(name), running: this.#running.has(name) };
    });
  }

  async #run(job: Job): Promise<void> {
    try {
      await job.run();
      this.#failed.delete(job.name);
    } catch (error) {
      this.#logger.error("Job failed", { job: job.name, error });
      const isNew = !this.#failed.has(job.name);
      this.#failed.add(job.name);
      if (isNew) await this.#onFailure?.(job.name, error);
    }
  }

  #save(): Promise<void> {
    const state = { ...this.#last };
    this.#saving = this.#saving.then(() => this.#store.save(state)).catch((error: unknown) => this.#logger.error("The schedule could not be saved", { error }));
    return this.#saving;
  }
}
