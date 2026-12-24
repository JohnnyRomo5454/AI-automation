import type { Appointment, AppointmentFilter, Contact, CrmAdapter, Deal, DealFilter, Note, RecordRef, Task, TaskFilter } from "./types.ts";

/** What is needed to know the activity around a lead. The CRM itself, or one run over it. */
export type ActivityReader = Pick<CrmAdapter, "listDeals" | "listNotes" | "listTasks" | "listAppointments">;

const refKey = ({ type, id }: RecordRef): string => `${type}:${id}`;
const matches = (record: object, filter: object): boolean =>
  Object.entries(filter).every(([key, value]) => value === undefined || (record as Record<string, unknown>)[key] === value);

function groupBy<T>(records: readonly T[], keyOf: (record: T) => string | undefined): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const record of records) {
    const key = keyOf(record);
    if (key === undefined) continue;
    const group = groups.get(key);
    if (group) group.push(record);
    else groups.set(key, [record]);
  }
  return groups;
}

/**
 * The CRM as it was when a run started, for the jobs that look at every lead. Each kind of record is read once, in
 * pages, and only if somebody asks: a thousand leads cost some tens of requests and not thousands. Notes have no
 * list of all, so each target is asked once.
 *
 * It does not see what changes during the run. Before writing to a customer, read that record again from the CRM.
 */
export class CrmRun implements ActivityReader {
  readonly #crm: CrmAdapter;
  #contacts: Promise<Map<string, Contact>> | undefined;
  #deals: Promise<{ all: Deal[]; byContact: Map<string, Deal[]> }> | undefined;
  #tasks: Promise<{ all: Task[]; byTarget: Map<string, Task[]> }> | undefined;
  #appointments: Promise<{ all: Appointment[]; byContact: Map<string, Appointment[]> }> | undefined;
  readonly #notes = new Map<string, Promise<Note[]>>();

  constructor(crm: CrmAdapter) {
    this.#crm = crm;
  }

  /** Undefined when it was deleted, or created after the run started. */
  async contact(id: string): Promise<Contact | undefined> {
    this.#contacts ??= this.#crm.listContacts().then((all) => new Map(all.map((contact) => [contact.id, contact])));
    return (await this.#contacts).get(id);
  }

  async listDeals({ contactId, ...filter }: DealFilter = {}): Promise<Deal[]> {
    this.#deals ??= this.#crm.listDeals().then((all) => ({ all, byContact: groupBy(all, (deal) => deal.contactId) }));
    const { all, byContact } = await this.#deals;
    return (contactId === undefined ? all : (byContact.get(contactId) ?? [])).filter((deal) => matches(deal, filter));
  }

  async listTasks({ target, ...filter }: TaskFilter = {}): Promise<Task[]> {
    this.#tasks ??= this.#crm.listTasks().then((all) => ({ all, byTarget: groupBy(all, (task) => (task.target ? refKey(task.target) : undefined)) }));
    const { all, byTarget } = await this.#tasks;
    return (target === undefined ? all : (byTarget.get(refKey(target)) ?? [])).filter((task) => matches(task, filter));
  }

  async listAppointments({ contactId, from, to, ...filter }: AppointmentFilter = {}): Promise<Appointment[]> {
    this.#appointments ??= this.#crm.listAppointments().then((all) => ({ all, byContact: groupBy(all, (item) => item.contactId) }));
    const { all, byContact } = await this.#appointments;
    const [start, end] = [from, to].map((date) => (date === undefined ? undefined : new Date(date).toISOString()));
    return (contactId === undefined ? all : (byContact.get(contactId) ?? [])).filter(
      (item) => matches(item, filter) && (start === undefined || item.startsAt >= start) && (end === undefined || item.startsAt < end),
    );
  }

  listNotes(target: RecordRef): Promise<Note[]> {
    const key = refKey(target);
    const known = this.#notes.get(key);
    if (known) return known;
    const notes = this.#crm.listNotes(target);
    this.#notes.set(key, notes);
    return notes;
  }
}
