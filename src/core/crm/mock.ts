import type { AppointmentFilter, CrmAdapter, DealFilter, LeadFilter, TaskFilter } from "./adapter.js";
import { CrmNotFoundError, CrmValidationError } from "./errors.js";
import { normalizeEmail, normalizePhone, type PhoneOptions } from "./normalize.js";
import type {
  Appointment, AppointmentPatch, Contact, ContactPatch, CrmEvent, CrmEventHandler, CrmEventMap, CrmEventType,
  Deal, DealPatch, Lead, LeadPatch, NewAppointment, NewContact, NewDeal, NewLead, NewNote, NewTask, Note,
  RecordRef, Stage, Task, TaskPatch, User,
} from "./types.js";

export const DEMO_USERS: readonly User[] = [
  { id: "user_1", name: "Ana Torres", email: "ana@acme-sales.test", phone: "+13055550111", active: true },
  { id: "user_2", name: "Ben Carter", email: "ben@acme-sales.test", phone: "+13055550112", active: true },
  { id: "user_3", name: "Carla Ruiz", email: "carla@acme-sales.test", phone: "+13055550113", active: true },
];

export const DEMO_STAGES: readonly Stage[] = [
  { id: "stage_new", name: "New", order: 1, kind: "open" },
  { id: "stage_qualified", name: "Qualified", order: 2, kind: "open" },
  { id: "stage_proposal", name: "Proposal sent", order: 3, kind: "open" },
  { id: "stage_won", name: "Won", order: 4, kind: "won" },
  { id: "stage_lost", name: "Lost", order: 5, kind: "lost" },
];

export interface MockCrmOptions {
  /** Injectable clock, so tests and demos are reproducible. */
  now?: () => Date;
  users?: readonly User[];
  stages?: readonly Stage[];
  phone?: PhoneOptions;
  /** Called when an event handler throws. The CRM operation itself never fails because of a handler. */
  onHandlerError?: (error: unknown, event: CrmEvent) => void;
}

export interface CrmSnapshot {
  contacts: Contact[];
  leads: Lead[];
  deals: Deal[];
  notes: Note[];
  tasks: Task[];
  appointments: Appointment[];
  users: User[];
  stages: Stage[];
}

/**
 * In-memory CRM behind every test and demo. It behaves like a real one where it
 * matters: ids and timestamps are set by the CRM, callers only get copies, and
 * events are delivered asynchronously like webhooks (use `idle()` to wait for them).
 */
export class MockCrm implements CrmAdapter {
  readonly name = "mock";

  private readonly contacts = new Map<string, Contact>();
  private readonly leads = new Map<string, Lead>();
  private readonly deals = new Map<string, Deal>();
  private readonly notes = new Map<string, Note>();
  private readonly tasks = new Map<string, Task>();
  private readonly appointments = new Map<string, Appointment>();
  private readonly users: Map<string, User>;
  private readonly stages: Map<string, Stage>;

  private readonly handlers = new Map<CrmEventType | "*", Set<CrmEventHandler>>();
  private readonly pending = new Set<Promise<void>>();
  private readonly handlerErrors: unknown[] = [];
  private readonly counters = new Map<string, number>();
  private readonly now: () => Date;

  constructor(private readonly options: MockCrmOptions = {}) {
    this.now = options.now ?? (() => new Date());
    this.users = new Map((options.users ?? DEMO_USERS).map((u) => [u.id, { ...u }]));
    this.stages = new Map((options.stages ?? DEMO_STAGES).map((s) => [s.id, { ...s }]));
  }

  // --- Contacts ---

  async findContact(by: { email?: string; phone?: string }): Promise<Contact | null> {
    const email = normalizeEmail(by.email);
    const phone = normalizePhone(by.phone, this.options.phone);
    const all = [...this.contacts.values()];
    const match =
      (email && all.find((c) => c.email === email)) || (phone && all.find((c) => c.phone === phone)) || null;
    return copy(match);
  }

  async getContact(id: string): Promise<Contact> {
    return copy(need(this.contacts, "Contact", id));
  }

  async listContacts(): Promise<Contact[]> {
    return copy([...this.contacts.values()]);
  }

  async createContact(input: NewContact): Promise<Contact> {
    this.checkUser(input.ownerId);
    return this.insert(this.contacts, "contact", "contact.created", {
      ...this.cleanContact(input),
      tags: input.tags ?? [],
      customFields: input.customFields ?? {},
    });
  }

  async updateContact(id: string, patch: ContactPatch): Promise<Contact> {
    need(this.contacts, "Contact", id);
    this.checkUser(patch.ownerId);
    return this.patch(this.contacts, id, "contact.updated", this.cleanContact(patch));
  }

  async mergeContacts(primaryId: string, duplicateId: string): Promise<Contact> {
    if (primaryId === duplicateId) throw new CrmValidationError("Cannot merge a contact with itself");
    const primary = need(this.contacts, "Contact", primaryId);
    const duplicate = need(this.contacts, "Contact", duplicateId);

    // The primary wins; the duplicate only fills the gaps.
    primary.firstName ||= duplicate.firstName;
    primary.lastName ||= duplicate.lastName;
    primary.email ??= duplicate.email;
    primary.phone ??= duplicate.phone;
    primary.company ??= duplicate.company;
    primary.ownerId ??= duplicate.ownerId;
    primary.tags = [...new Set([...primary.tags, ...duplicate.tags])];
    primary.customFields = { ...duplicate.customFields, ...primary.customFields };
    primary.updatedAt = this.timestamp();

    for (const map of [this.leads, this.deals, this.appointments]) {
      for (const record of map.values()) if (record.contactId === duplicateId) record.contactId = primaryId;
    }
    for (const record of [...this.notes.values(), ...this.tasks.values()]) {
      if (record.about?.type === "contact" && record.about.id === duplicateId) record.about.id = primaryId;
    }
    this.contacts.delete(duplicateId);
    this.emit("contact.merged", { contact: primary, mergedId: duplicateId });
    return copy(primary);
  }

  // --- Leads ---

  async getLead(id: string): Promise<Lead> {
    return copy(need(this.leads, "Lead", id));
  }

  async listLeads(filter: LeadFilter = {}): Promise<Lead[]> {
    return copy(
      [...this.leads.values()].filter(
        (l) =>
          is(filter.contactId, l.contactId) &&
          is(filter.ownerId, l.ownerId) &&
          is(filter.score, l.score) &&
          oneOf(filter.status, l.status) &&
          inRange(l.createdAt, filter.createdFrom, filter.createdTo),
      ),
    );
  }

  async createLead(input: NewLead): Promise<Lead> {
    need(this.contacts, "Contact", input.contactId);
    this.checkUser(input.ownerId);
    return this.insert(this.leads, "lead", "lead.created", {
      ...input,
      status: input.status ?? "new",
      customFields: input.customFields ?? {},
    });
  }

  async updateLead(id: string, patch: LeadPatch): Promise<Lead> {
    need(this.leads, "Lead", id);
    this.checkUser(patch.ownerId);
    return this.patch(this.leads, id, "lead.updated", patch);
  }

  // --- Deals ---

  async listStages(): Promise<Stage[]> {
    return copy([...this.stages.values()].sort((a, b) => a.order - b.order));
  }

  async getDeal(id: string): Promise<Deal> {
    return copy(need(this.deals, "Deal", id));
  }

  async listDeals(filter: DealFilter = {}): Promise<Deal[]> {
    return copy(
      [...this.deals.values()].filter(
        (d) =>
          is(filter.contactId, d.contactId) && is(filter.ownerId, d.ownerId) && is(filter.stageId, d.stageId),
      ),
    );
  }

  async createDeal(input: NewDeal): Promise<Deal> {
    need(this.contacts, "Contact", input.contactId);
    this.checkUser(input.ownerId);
    checkAmount(input.amount);
    const stage = need(this.stages, "Stage", input.stageId);
    const closed = stage.kind === "open" ? {} : { closedAt: this.timestamp() };
    return this.insert(this.deals, "deal", "deal.created", {
      ...input,
      ...closed,
      customFields: input.customFields ?? {},
    });
  }

  async updateDeal(id: string, patch: DealPatch): Promise<Deal> {
    const before = need(this.deals, "Deal", id).stageId;
    this.checkUser(patch.ownerId);
    if (patch.amount !== undefined) checkAmount(patch.amount);
    if (patch.stageId === undefined || patch.stageId === before) {
      return this.patch(this.deals, id, "deal.updated", patch);
    }
    const stage = need(this.stages, "Stage", patch.stageId);
    const closedAt = stage.kind === "open" ? undefined : this.timestamp();
    const deal = this.patch(this.deals, id, "deal.updated", { ...patch, closedAt });
    this.emit("deal.stage_changed", { deal, fromStageId: before, toStageId: stage.id });
    return deal;
  }

  // --- Notes and tasks ---

  async addNote(input: NewNote): Promise<Note> {
    this.checkRef(input.about);
    const note: Note = { ...copy(input), id: this.nextId("note"), createdAt: this.timestamp() };
    this.notes.set(note.id, note);
    this.emit("note.created", note);
    return copy(note);
  }

  async listNotes(about: RecordRef): Promise<Note[]> {
    return copy([...this.notes.values()].filter((n) => sameRef(n.about, about)));
  }

  async listTasks(filter: TaskFilter = {}): Promise<Task[]> {
    return copy(
      [...this.tasks.values()].filter(
        (t) =>
          is(filter.assigneeId, t.assigneeId) &&
          (!filter.about || (t.about !== undefined && sameRef(t.about, filter.about))) &&
          is(filter.completed, t.completedAt !== undefined),
      ),
    );
  }

  async createTask(input: NewTask): Promise<Task> {
    if (input.about) this.checkRef(input.about);
    this.checkUser(input.assigneeId);
    return this.insert(this.tasks, "task", "task.created", input);
  }

  async updateTask(id: string, patch: TaskPatch): Promise<Task> {
    need(this.tasks, "Task", id);
    if (patch.about) this.checkRef(patch.about);
    this.checkUser(patch.assigneeId);
    return this.patch(this.tasks, id, "task.updated", patch);
  }

  async completeTask(id: string): Promise<Task> {
    const task = need(this.tasks, "Task", id);
    if (task.completedAt) return copy(task);
    return this.patch(this.tasks, id, "task.completed", { completedAt: this.timestamp() });
  }

  // --- Appointments ---

  async getAppointment(id: string): Promise<Appointment> {
    return copy(need(this.appointments, "Appointment", id));
  }

  async listAppointments(filter: AppointmentFilter = {}): Promise<Appointment[]> {
    return copy(
      [...this.appointments.values()]
        .filter(
          (a) =>
            is(filter.contactId, a.contactId) &&
            is(filter.ownerId, a.ownerId) &&
            is(filter.externalId, a.externalId) &&
            oneOf(filter.status, a.status) &&
            inRange(a.startsAt, filter.startsFrom, filter.startsTo),
        )
        .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt)),
    );
  }

  async createAppointment(input: NewAppointment): Promise<Appointment> {
    need(this.contacts, "Contact", input.contactId);
    this.checkUser(input.ownerId);
    checkTimes(input.startsAt, input.endsAt);
    return this.insert(this.appointments, "appointment", "appointment.created", {
      ...input,
      status: input.status ?? "scheduled",
    });
  }

  async updateAppointment(id: string, patch: AppointmentPatch): Promise<Appointment> {
    const current = need(this.appointments, "Appointment", id);
    this.checkUser(patch.ownerId);
    checkTimes(patch.startsAt ?? current.startsAt, patch.endsAt ?? current.endsAt);
    return this.patch(this.appointments, id, "appointment.updated", patch);
  }

  async listUsers(): Promise<User[]> {
    return copy([...this.users.values()]);
  }

  // --- Events ---

  on<T extends CrmEventType>(type: T, handler: CrmEventHandler<T>): () => void;
  on(type: "*", handler: CrmEventHandler): () => void;
  on(type: CrmEventType | "*", handler: CrmEventHandler<never>): () => void {
    const set = this.handlers.get(type) ?? new Set<CrmEventHandler>();
    this.handlers.set(type, set);
    set.add(handler as CrmEventHandler);
    return () => void set.delete(handler as CrmEventHandler);
  }

  /**
   * Resolves when every event handler has finished, including the ones triggered
   * by other handlers. Rejects if a handler failed and no `onHandlerError` was given.
   */
  async idle(): Promise<void> {
    while (this.pending.size > 0) await Promise.all(this.pending);
    const errors = this.handlerErrors.splice(0);
    if (errors.length > 0) throw new AggregateError(errors, "CRM event handlers failed");
  }

  /** Copy of everything stored. For assertions and demo summaries. */
  snapshot(): CrmSnapshot {
    return copy({
      contacts: [...this.contacts.values()],
      leads: [...this.leads.values()],
      deals: [...this.deals.values()],
      notes: [...this.notes.values()],
      tasks: [...this.tasks.values()],
      appointments: [...this.appointments.values()],
      users: [...this.users.values()],
      stages: [...this.stages.values()],
    });
  }

  // --- Internals ---

  private insert<K extends CrmEventType, T extends CrmEventMap[K] & { id: string }>(
    map: Map<string, T>,
    prefix: string,
    event: K,
    input: Omit<T, "id" | "createdAt" | "updatedAt">,
  ): T {
    const at = this.timestamp();
    const record = { ...copy(input), id: this.nextId(prefix), createdAt: at, updatedAt: at } as unknown as T;
    map.set(record.id, record);
    this.emit(event, record);
    return copy(record);
  }

  private patch<K extends CrmEventType, T extends CrmEventMap[K]>(
    map: Map<string, T>,
    id: string,
    event: K,
    patch: Partial<T>,
  ): T {
    const changes = Object.fromEntries(
      Object.entries(copy(patch)).filter(([key, value]) => value !== undefined || !REQUIRED_FIELDS.has(key)),
    );
    const record = { ...map.get(id), ...changes, updatedAt: this.timestamp() } as T;
    map.set(id, record);
    this.emit(event, record);
    return copy(record);
  }

  private emit<K extends CrmEventType>(type: K, data: CrmEventMap[K]): void {
    const event = { id: this.nextId("event"), type, occurredAt: this.timestamp(), data } as CrmEvent;
    const targets = [...(this.handlers.get(type) ?? []), ...(this.handlers.get("*") ?? [])];
    for (const handler of targets) {
      const payload = copy(event);
      const run = Promise.resolve()
        .then(() => handler(payload))
        .catch((error: unknown) => {
          if (this.options.onHandlerError) this.options.onHandlerError(error, payload);
          else this.handlerErrors.push(error);
        })
        .finally(() => this.pending.delete(run));
      this.pending.add(run);
    }
  }

  /** Normalizes only the keys that are present, so a patch never clears a field by accident. */
  private cleanContact<T extends ContactPatch>(input: T): T {
    const clean = { ...input };
    if (input.email !== undefined) {
      clean.email = normalizeEmail(input.email);
      if (!clean.email) throw new CrmValidationError("Invalid email");
    }
    if (input.phone !== undefined) {
      clean.phone = normalizePhone(input.phone, this.options.phone);
      if (!clean.phone) throw new CrmValidationError("Invalid phone");
    }
    return clean;
  }

  private checkUser(id: string | undefined): void {
    if (id !== undefined) need(this.users, "User", id);
  }

  private checkRef(ref: RecordRef): void {
    if (ref.type === "contact") need(this.contacts, "Contact", ref.id);
    else if (ref.type === "lead") need(this.leads, "Lead", ref.id);
    else need(this.deals, "Deal", ref.id);
  }

  private nextId(prefix: string): string {
    const next = (this.counters.get(prefix) ?? 0) + 1;
    this.counters.set(prefix, next);
    return `${prefix}_${next}`;
  }

  private timestamp(): string {
    return this.now().toISOString();
  }
}

/** `undefined` clears optional fields only; for these it is ignored. */
const REQUIRED_FIELDS = new Set([
  "firstName", "lastName", "tags", "customFields", "source", "status", "title", "amount", "currency", "stageId",
  "startsAt", "endsAt",
]);

const copy = <T>(value: T): T => structuredClone(value);
const is = <T>(wanted: T | undefined, actual: T | undefined): boolean => wanted === undefined || wanted === actual;
const sameRef = (a: RecordRef, b: RecordRef): boolean => a.type === b.type && a.id === b.id;

function oneOf<T extends string>(wanted: T | readonly T[] | undefined, actual: T): boolean {
  if (wanted === undefined) return true;
  return typeof wanted === "string" ? wanted === actual : wanted.includes(actual);
}

function inRange(at: string, from: string | undefined, to: string | undefined): boolean {
  const time = Date.parse(at);
  return (from === undefined || time >= Date.parse(from)) && (to === undefined || time < Date.parse(to));
}

function need<T>(map: Map<string, T>, entity: string, id: string): T {
  const record = map.get(id);
  if (!record) throw new CrmNotFoundError(entity, id);
  return record;
}

function checkAmount(amount: number): void {
  if (!Number.isFinite(amount) || amount < 0) throw new CrmValidationError(`Invalid deal amount: ${amount}`);
}

function checkTimes(startsAt: string, endsAt: string): void {
  const start = Date.parse(startsAt);
  const end = Date.parse(endsAt);
  if (Number.isNaN(start) || Number.isNaN(end) || end <= start) {
    throw new CrmValidationError(`Invalid appointment time: ${startsAt} - ${endsAt}`);
  }
}
