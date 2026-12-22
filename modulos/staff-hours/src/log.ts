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

export async function readEntries(crm: CrmAdapter): Promise<TimeEntry[]> {
  const entries = new Map<string, TimeEntry>();
  const changes: Extract<Change, { kind: "confirm" | "void" }>[] = [];
  for (const deal of await crm.listDeals()) {
    for (const note of await crm.listNotes({ type: "deal", id: deal.id })) {
      if (!note.body.startsWith(PREFIX)) continue;
      const change = parse(note.body.slice(note.body.lastIndexOf(DATA) + DATA.length));
      if (!change) continue;
      if (change.kind !== "entry") changes.push(change);
      else {
        const { id, employeeId, date, hours, source, status } = change;
        entries.set(id, { id, employeeId, date, hours, source, status, dealId: deal.id, project: deal.title, createdAt: note.createdAt });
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

function parse(json: string): Change | undefined {
  try {
    return JSON.parse(json) as Change;
  } catch {
    return undefined;
  }
}

export async function writeChange(crm: CrmAdapter, deal: Deal | string, change: Change, summary: string): Promise<void> {
  const id = typeof deal === "string" ? deal : deal.id;
  await crm.createNote({ target: { type: "deal", id }, body: `${PREFIX}${summary}${DATA}${JSON.stringify(change)}` });
}
