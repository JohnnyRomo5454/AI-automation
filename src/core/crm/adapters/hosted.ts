/**
 * Everything a real CRM adapter does the same way: validation, events, stage and user rules.
 * An adapter only reads and writes the records of its CRM.
 */
import { isDeepStrictEqual } from "node:util";
import { createLogger, type Logger } from "../../utils/logger.ts";
import { CrmEvents } from "../events.ts";
import { normalizeEmail, normalizePhone, type PhoneOptions } from "../normalize.ts";
import { appointmentTimes, compact, mergeRecord, oldestFirst, requireAmount, requireText, toIso } from "../rules.ts";
import {
  CrmNotFoundError,
  CrmValidationError,
  type Appointment,
  type AppointmentFilter,
  type Contact,
  type ContactFilter,
  type CreateAppointment,
  type CreateContact,
  type CreateDeal,
  type CreateLead,
  type CreateNote,
  type CreateTask,
  type CrmAdapter,
  type CrmEntity,
  type CrmEventHandler,
  type CrmEventMap,
  type CrmEventType,
  type Deal,
  type DealFilter,
  type Lead,
  type LeadFilter,
  type Note,
  type RecordRef,
  type Stage,
  type Task,
  type TaskFilter,
  type UpdateAppointment,
  type UpdateContact,
  type UpdateDeal,
  type UpdateLead,
  type UpdateTask,
  type User,
} from "../types.ts";

export type New<T> = Omit<T, "id" | "createdAt" | "updatedAt">;

export interface HostedCrmOptions {
  now?: () => Date;
  logger?: Logger;
  /** For numbers written without a country code. */
  phone?: PhoneOptions;
  /** The CRM does not say who is a manager: map emails (or user ids) to a role. Default "rep". */
  roles?: Record<string, User["role"]>;
}

/** Users and stages rarely change and every write checks them. */
const CACHE_MS = 5 * 60_000;

export abstract class HostedCrm implements CrmAdapter {
  abstract readonly provider: string;

  protected readonly now: () => Date;
  protected readonly logger: Logger;
  protected readonly phoneOptions: PhoneOptions;
  protected readonly roles: Record<string, User["role"]>;
  readonly #events: CrmEvents;
  readonly #locks = new Map<string, Promise<unknown>>();
  #users: { at: number; value: Promise<User[]> } | undefined;
  #stages: { at: number; value: Promise<Stage[]> } | undefined;

  constructor(provider: string, options: HostedCrmOptions) {
    this.now = options.now ?? (() => new Date());
    this.logger = options.logger ?? createLogger({ scope: `crm:${provider}` });
    this.phoneOptions = options.phone ?? {};
    this.roles = options.roles ?? {};
    this.#events = new CrmEvents(this.logger);
  }

  // --- What each adapter implements. `fetch*` throw `CrmNotFoundError`; `query*` may return more than asked.

  protected abstract fetchContact(id: string): Promise<Contact>;
  protected abstract insertContact(data: New<Contact>): Promise<Contact>;
  /** Writes what differs between both. */
  protected abstract saveContact(next: Contact, previous: Contact): Promise<Contact>;
  protected abstract queryContacts(filter: ContactFilter): Promise<Contact[]>;
  protected abstract insertLead(data: New<Lead>): Promise<Lead>;
  protected abstract fetchLead(id: string): Promise<Lead>;
  protected abstract saveLead(next: Lead, previous: Lead): Promise<Lead>;
  protected abstract queryLeads(filter: LeadFilter): Promise<Lead[]>;
  protected abstract fetchStages(): Promise<Stage[]>;
  protected abstract fetchDeal(id: string): Promise<Deal>;
  protected abstract insertDeal(data: New<Deal>): Promise<Deal>;
  protected abstract saveDeal(next: Deal, previous: Deal): Promise<Deal>;
  protected abstract queryDeals(filter: DealFilter): Promise<Deal[]>;
  protected abstract insertNote(data: New<Note>): Promise<Note>;
  protected abstract queryNotes(target: RecordRef): Promise<Note[]>;
  protected abstract fetchTask(id: string): Promise<Task>;
  protected abstract insertTask(data: New<Task>): Promise<Task>;
  protected abstract saveTask(next: Task, previous: Task): Promise<Task>;
  protected abstract queryTasks(filter: TaskFilter): Promise<Task[]>;
  protected abstract fetchAppointment(id: string): Promise<Appointment>;
  protected abstract insertAppointment(data: New<Appointment>): Promise<Appointment>;
  protected abstract saveAppointment(next: Appointment, previous: Appointment): Promise<Appointment>;
  protected abstract queryAppointments(filter: AppointmentFilter): Promise<Appointment[]>;
  protected abstract fetchUsers(): Promise<User[]>;

  // --- Contacts

  async createContact(input: CreateContact): Promise<Contact> {
    const data: New<Contact> = { doNotContact: false, tags: [], customFields: {}, ...compact(input) };
    requireText(data.firstName, "Contact firstName");
    await this.#checkUser(data.ownerId);
    const record = await this.insertContact(this.#normalized(data));
    await this.#emit("contact.created", { record });
    return record;
  }

  getContact(id: string): Promise<Contact> {
    return this.fetchContact(id);
  }

  async updateContact(id: string, changes: UpdateContact): Promise<Contact> {
    if (changes.firstName !== undefined) requireText(changes.firstName, "Contact firstName");
    await this.#checkUser(changes.ownerId);
    // Only what was given is normalized: what a person typed in the CRM is not rewritten.
    const given: UpdateContact = {
      ...changes,
      ...(typeof changes.email === "string" && { email: this.#emailKey(changes.email) || null }),
      ...(typeof changes.phone === "string" && { phone: this.#phoneKey(changes.phone) || null }),
    };
    const change = (previous: Contact): Contact => {
      const next = mergeRecord(previous, given);
      // A given email or phone replaces what is stored, even when it means the same.
      if (next.asStored) {
        const kept = Object.entries(next.asStored).filter(([field]) => given[field as "email" | "phone"] === undefined);
        if (kept.length > 0) next.asStored = Object.fromEntries(kept);
        else delete next.asStored;
      }
      return next;
    };
    return this.#update("contact", id, "contact.updated", () => this.fetchContact(id), change, (next, previous) => this.saveContact(next, previous));
  }

  async listContacts(filter: ContactFilter = {}): Promise<Contact[]> {
    const email = filter.email === undefined ? undefined : this.#emailKey(filter.email);
    const phone = filter.phone === undefined ? undefined : this.#phoneKey(filter.phone);
    const found = await this.queryContacts({ ...filter, ...(email !== undefined && { email }), ...(phone !== undefined && { phone }) });
    return oldestFirst(
      found.filter(
        (contact) =>
          (filter.ownerId === undefined || contact.ownerId === filter.ownerId) &&
          (email === undefined || (contact.email !== undefined && this.#emailKey(contact.email) === email)) &&
          (phone === undefined || (contact.phone !== undefined && this.#phoneKey(contact.phone) === phone)),
      ),
    );
  }

  // --- Leads

  async createLead(input: CreateLead): Promise<Lead> {
    await this.#checkUser(input.ownerId);
    const record = await this.insertLead({ status: "new", customFields: {}, ...compact(input) });
    await this.#emit("lead.created", { record });
    return record;
  }

  getLead(id: string): Promise<Lead> {
    return this.fetchLead(id);
  }

  async updateLead(id: string, changes: UpdateLead): Promise<Lead> {
    await this.#checkUser(changes.ownerId);
    return this.#update("lead", id, "lead.updated", () => this.fetchLead(id), (previous) => mergeRecord(previous, changes), (next, previous) => this.saveLead(next, previous));
  }

  async listLeads(filter: LeadFilter = {}): Promise<Lead[]> {
    return oldestFirst((await this.queryLeads(filter)).filter((lead) => sameAs(lead, filter)));
  }

  // --- Stages and deals

  async listStages(): Promise<Stage[]> {
    const time = this.now().getTime();
    if (!this.#stages || time - this.#stages.at >= CACHE_MS) {
      const value = this.fetchStages().then((stages) => stages.sort((a, b) => a.order - b.order));
      this.#stages = { at: time, value };
      // A failure is not kept.
      value.catch(() => (this.#stages = undefined));
    }
    return structuredClone(await this.#stages.value);
  }

  async createDeal(input: CreateDeal): Promise<Deal> {
    await this.fetchContact(input.contactId);
    if (input.leadId !== undefined) await this.getLead(input.leadId);
    const stages = await this.listStages();
    const stageId = input.stageId ?? stages.find((stage) => stage.outcome === "open")?.id;
    if (stageId === undefined) throw new CrmValidationError("The pipeline has no open stage");
    const stage = this.#stage(stages, stageId);
    requireText(input.title, "Deal title");
    requireAmount(input.amount);
    await this.#checkUser(input.ownerId);
    const record = await this.insertDeal({
      customFields: {},
      ...compact(input),
      stageId,
      ...(stage.outcome !== "open" && { closedAt: this.now().toISOString() }),
    });
    await this.#emit("deal.created", { record });
    return record;
  }

  getDeal(id: string): Promise<Deal> {
    return this.fetchDeal(id);
  }

  async updateDeal(id: string, changes: UpdateDeal): Promise<Deal> {
    await this.#checkUser(changes.ownerId);
    if (typeof changes.leadId === "string") await this.getLead(changes.leadId);
    const stages = await this.listStages();
    let moved: { previous: Deal; from: Stage; to: Stage } | undefined;
    const record = await this.#update(
      "deal",
      id,
      "deal.updated",
      () => this.fetchDeal(id),
      (previous) => {
        const next = mergeRecord(previous, changes);
        requireText(next.title, "Deal title");
        requireAmount(next.amount);
        if (next.stageId !== previous.stageId) {
          // A deal can sit in a stage that is no longer listed (retired, or typed by hand): it can still be moved out.
          const from = stages.find((stage) => stage.id === previous.stageId) ?? { id: previous.stageId, name: previous.stageId, order: 0, outcome: "open" as const };
          const to = this.#stage(stages, next.stageId);
          if (to.outcome === "open") delete next.closedAt;
          else next.closedAt = this.now().toISOString();
          moved = { previous, from, to };
        }
        return next;
      },
      (next, previous) => this.saveDeal(next, previous),
    );
    if (moved) await this.#emit("deal.stage_changed", { record, ...moved });
    return record;
  }

  async listDeals(filter: DealFilter = {}): Promise<Deal[]> {
    return oldestFirst((await this.queryDeals(filter)).filter((deal) => sameAs(deal, filter)));
  }

  #stage(stages: readonly Stage[], id: string): Stage {
    const stage = stages.find((item) => item.id === id);
    if (!stage) throw new CrmNotFoundError("stage", id);
    return stage;
  }

  // --- Notes

  async createNote(input: CreateNote): Promise<Note> {
    requireText(input.body, "Note body");
    await this.checkTarget(input.target);
    await this.#checkUser(input.authorId);
    const record = await this.insertNote(compact(input));
    await this.#emit("note.created", { record });
    return record;
  }

  async listNotes(target: RecordRef): Promise<Note[]> {
    await this.checkTarget(target);
    return oldestFirst(await this.queryNotes(target));
  }

  protected async checkTarget(target: RecordRef): Promise<void> {
    if (target.type === "contact") await this.fetchContact(target.id);
    else if (target.type === "lead") await this.getLead(target.id);
    else await this.fetchDeal(target.id);
  }

  // --- Tasks

  async createTask(input: CreateTask): Promise<Task> {
    if (input.target) await this.checkTarget(input.target);
    requireText(input.title, "Task title");
    await this.#checkUser(input.assigneeId);
    const record = await this.insertTask({
      priority: "normal",
      ...compact(input),
      status: "open",
      ...(input.dueAt !== undefined && { dueAt: toIso(input.dueAt, "Task dueAt") }),
    });
    await this.#emit("task.created", { record });
    return record;
  }

  getTask(id: string): Promise<Task> {
    return this.fetchTask(id);
  }

  async updateTask(id: string, changes: UpdateTask): Promise<Task> {
    await this.#checkUser(changes.assigneeId);
    return this.#update(
      "task",
      id,
      "task.updated",
      () => this.fetchTask(id),
      (previous) => {
        const next = mergeRecord(previous, changes);
        requireText(next.title, "Task title");
        if (next.dueAt !== undefined) next.dueAt = toIso(next.dueAt, "Task dueAt");
        if (next.status === "open") delete next.completedAt;
        else next.completedAt ??= this.now().toISOString();
        return next;
      },
      (next, previous) => this.saveTask(next, previous),
    );
  }

  async listTasks(filter: TaskFilter = {}): Promise<Task[]> {
    return oldestFirst((await this.queryTasks(filter)).filter((task) => sameAs(task, filter)));
  }

  // --- Appointments

  async createAppointment(input: CreateAppointment): Promise<Appointment> {
    await this.fetchContact(input.contactId);
    await this.#checkUser(input.ownerId);
    const record = await this.insertAppointment({ status: "scheduled", customFields: {}, ...compact(input), ...appointmentTimes(input) });
    await this.#emit("appointment.created", { record });
    return record;
  }

  getAppointment(id: string): Promise<Appointment> {
    return this.fetchAppointment(id);
  }

  async updateAppointment(id: string, changes: UpdateAppointment): Promise<Appointment> {
    await this.#checkUser(changes.ownerId);
    return this.#update(
      "appointment",
      id,
      "appointment.updated",
      () => this.fetchAppointment(id),
      (previous) => {
        const next = mergeRecord(previous, changes);
        return { ...next, ...appointmentTimes(next) };
      },
      (next, previous) => this.saveAppointment(next, previous),
    );
  }

  async listAppointments(filter: AppointmentFilter = {}): Promise<Appointment[]> {
    const { from, to, ...rest } = filter;
    const fromIso = from === undefined ? undefined : toIso(from, "from");
    const toLimit = to === undefined ? undefined : toIso(to, "to");
    const found = await this.queryAppointments({ ...rest, ...(fromIso !== undefined && { from: fromIso }), ...(toLimit !== undefined && { to: toLimit }) });
    return oldestFirst(
      found.filter((item) => sameAs(item, rest) && (fromIso === undefined || item.startsAt >= fromIso) && (toLimit === undefined || item.startsAt < toLimit)),
    );
  }

  // --- Users

  async getUser(id: string): Promise<User> {
    const user = (await this.listUsers()).find((item) => item.id === id);
    if (!user) throw new CrmNotFoundError("user", id);
    return user;
  }

  async listUsers(filter: { active?: boolean } = {}): Promise<User[]> {
    const time = this.now().getTime();
    if (!this.#users || time - this.#users.at >= CACHE_MS) {
      const value = this.fetchUsers();
      this.#users = { at: time, value };
      value.catch(() => (this.#users = undefined));
    }
    return structuredClone(await this.#users.value).filter((user) => sameAs(user, filter));
  }

  protected roleOf(email: string, id: string, fallback: User["role"] = "rep"): User["role"] {
    return this.roles[email] ?? this.roles[id] ?? fallback;
  }

  async #checkUser(id: string | null | undefined): Promise<void> {
    if (id !== undefined && id !== null) await this.getUser(id);
  }

  // --- Events

  on<T extends CrmEventType>(type: T, handler: CrmEventHandler<T>): () => void;
  on(type: "*", handler: CrmEventHandler): () => void;
  on(type: CrmEventType | "*", handler: CrmEventHandler<never>): () => void {
    return this.#events.on(type, handler);
  }

  #emit<E extends CrmEventType>(type: E, payload: CrmEventMap[E]): Promise<void> {
    return this.#events.emit(type, payload, this.now());
  }

  // --- Internals

  /**
   * Read, change, write. One at a time per record; no write and no event when nothing changes.
   * Events go out after the lock, so a handler can update the same record.
   */
  async #update<T extends Contact | Lead | Deal | Task | Appointment, E extends "contact.updated" | "lead.updated" | "deal.updated" | "task.updated" | "appointment.updated">(
    kind: CrmEntity,
    id: string,
    event: E,
    read: () => Promise<T>,
    change: (previous: T) => T,
    write: (next: T, previous: T) => Promise<T>,
  ): Promise<T> {
    const result = await this.locked(`${kind}:${id}`, async () => {
      const previous = await read();
      const next = change(previous);
      return isDeepStrictEqual(previous, next) ? { previous } : { previous, record: await write(next, previous) };
    });
    if (!result.record) return result.previous;
    await this.#emit(event, { record: result.record, previous: result.previous } as unknown as CrmEventMap[E]);
    return result.record;
  }

  /** One at a time per key, for read-change-write of a shared field. */
  protected locked<T>(key: string, work: () => Promise<T>): Promise<T> {
    const run = (this.#locks.get(key) ?? Promise.resolve()).then(work, work);
    const settled = run.catch(() => undefined);
    this.#locks.set(key, settled);
    void settled.then(() => {
      if (this.#locks.get(key) === settled) this.#locks.delete(key);
    });
    return run;
  }

  #emailKey(email: string): string {
    return normalizeEmail(email) ?? email.trim().toLowerCase();
  }

  #phoneKey(phone: string): string {
    return normalizePhone(phone, this.phoneOptions) ?? phone.trim();
  }

  #normalized(contact: New<Contact>): New<Contact> {
    const email = contact.email === undefined ? "" : this.#emailKey(contact.email);
    const phone = contact.phone === undefined ? "" : this.#phoneKey(contact.phone);
    return compact({ ...contact, email: email || undefined, phone: phone || undefined });
  }
}

/** Every given field of the filter equals the one of the record. */
function sameAs(record: object, filter: object): boolean {
  return Object.entries(filter).every(([key, value]) => value === undefined || isDeepStrictEqual((record as Record<string, unknown>)[key], value));
}

const LEAD_ID = /^lead_(.+)_(\d+)$/;

/** For CRMs without a free lead record: the leads of a contact are kept in one of its fields. */
export abstract class ContactLeadsCrm extends HostedCrm {
  protected abstract readLeads(contactId: string): Promise<Lead[]>;
  protected abstract writeLeads(contactId: string, leads: Lead[]): Promise<void>;
  protected abstract readAllLeads(): Promise<Lead[]>;

  protected insertLead(data: New<Lead>): Promise<Lead> {
    return this.locked(`leads:${data.contactId}`, async () => {
      const leads = await this.readLeads(data.contactId);
      const number = Math.max(0, ...leads.map((lead) => Number(LEAD_ID.exec(lead.id)?.[2] ?? 0))) + 1;
      const at = this.now().toISOString();
      const lead: Lead = { ...data, id: `lead_${data.contactId}_${number}`, createdAt: at, updatedAt: at };
      await this.writeLeads(data.contactId, [...leads, lead]);
      return lead;
    });
  }

  protected async fetchLead(id: string): Promise<Lead> {
    const contactId = this.contactOfLead(id);
    const lead = (await orMissing("lead", id, this.readLeads(contactId))).find((item) => item.id === id);
    if (!lead) throw new CrmNotFoundError("lead", id);
    return lead;
  }

  protected saveLead(next: Lead): Promise<Lead> {
    return this.locked(`leads:${next.contactId}`, async () => {
      const leads = await orMissing("lead", next.id, this.readLeads(next.contactId));
      const record = { ...next, updatedAt: this.now().toISOString() };
      await this.writeLeads(
        next.contactId,
        leads.map((item) => (item.id === next.id ? record : item)),
      );
      return record;
    });
  }

  protected async queryLeads({ contactId }: LeadFilter): Promise<Lead[]> {
    if (contactId === undefined) return this.readAllLeads();
    try {
      return await this.readLeads(contactId);
    } catch (error) {
      if (error instanceof CrmNotFoundError) return [];
      throw error;
    }
  }

  protected contactOfLead(id: string): string {
    const contactId = LEAD_ID.exec(id)?.[1];
    if (contactId === undefined) throw new CrmNotFoundError("lead", id);
    return contactId;
  }
}

/** A missing contact means the thing that lives in it is missing. */
async function orMissing<T>(entity: CrmEntity, id: string, work: Promise<T>): Promise<T> {
  try {
    return await work;
  } catch (error) {
    if (error instanceof CrmNotFoundError && error.entity === "contact") throw new CrmNotFoundError(entity, id);
    throw error;
  }
}
