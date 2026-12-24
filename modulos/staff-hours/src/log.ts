/**
 * The time log, kept as notes on the project's deal: every CRM has notes, and the team sees the hours
 * next to the job. Nothing is edited: confirming or removing adds another note.
 */
import type { CrmAdapter, Deal } from "../../../src/core/index.ts";

export interface TimeEntry {
  id: string;
  employeeId: string;
  /** YYYY-MM-DD where the business is. */
  date: string;
  hours: number;
  dealId: string;
  project: string;
  source: "message" | "form";
  /** Pending entries wait for the person to say yes, and are not paid. */
  status: "pending" | "confirmed";
  createdAt: string;
}

type Change =
  | (Omit<TimeEntry, "dealId" | "project" | "createdAt"> & { kind: "entry" })
  | { kind: "confirm" | "void"; id: string };

/** A note is part of the log only when it starts like this: customer text quoted in other notes never does. */
const PREFIX = "⏱ Time · ";
const DATA = "\ndata: ";

type Logged = Change & { createdAt: string };

/** Notes are read again after this time, in case somebody deleted one by hand. */
const FRESH_MS = 6 * 60 * 60_000;

/**
 * Reading the log costs one request per job. The notes of a job are kept in memory, so a message of a worker is
 * answered at once also with hundreds of jobs. Only this process writes in the log.
 */
export class TimeLog {
  readonly #crm: CrmAdapter;
  readonly #now: () => Date;
  readonly #jobs = new Map<string, { at: number; changes: Logged[] }>();

  constructor(crm: CrmAdapter, now: () => Date) {
    this.#crm = crm;
    this.#now = now;
  }

  /** `fresh` reads every note again: for the pay. */
  async read({ fresh = false }: { fresh?: boolean } = {}): Promise<TimeEntry[]> {
    const entries = new Map<string, TimeEntry>();
    const changes: Extract<Change, { kind: "confirm" | "void" }>[] = [];
    for (const deal of await this.#crm.listDeals()) {
      for (const change of await this.#changesOf(deal.id, fresh)) {
        if (change.kind !== "entry") changes.push(change);
        else {
          const { id, employeeId, date, hours, source, status, createdAt } = change;
          entries.set(id, { id, employeeId, date, hours, source, status, dealId: deal.id, project: deal.title, createdAt });
        }
      }
    }
    for (const { kind, id } of changes) {
      const entry = entries.get(id);
      if (!entry) continue;
      if (kind === "void") entries.delete(id);
      else entry.status = "confirmed";
    }
    return [...entries.values()].sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt));
  }

  async #changesOf(dealId: string, fresh: boolean): Promise<Logged[]> {
    const time = this.#now().getTime();
    const known = this.#jobs.get(dealId);
    if (known && !fresh && time - known.at < FRESH_MS) return known.changes;
    const changes = (await this.#crm.listNotes({ type: "deal", id: dealId })).flatMap((note): Logged[] => {
      if (!note.body.startsWith(PREFIX)) return [];
      const change = parse(note.body.slice(note.body.lastIndexOf(DATA) + DATA.length));
      return change ? [{ ...change, createdAt: note.createdAt }] : [];
    });
    this.#jobs.set(dealId, { at: time, changes });
    return changes;
  }

  async write(deal: Deal | string, change: Change, summary: string): Promise<void> {
    const id = typeof deal === "string" ? deal : deal.id;
    const note = await this.#crm.createNote({ target: { type: "deal", id }, body: `${PREFIX}${summary}${DATA}${JSON.stringify(change)}` });
    this.#jobs.get(id)?.changes.push({ ...change, createdAt: note.createdAt });
  }
}

function parse(json: string): Change | undefined {
  try {
    return JSON.parse(json) as Change;
  } catch {
    return undefined;
  }
}
