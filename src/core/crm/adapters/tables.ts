/**
 * A light CRM in plain tables: one per kind of record, with column names the client chooses. Airtable and
 * Google Sheets share this mapping; each only reads and writes rows (`TableStore`).
 */
import { z } from "zod";
import { normalizeEmail, normalizePhone } from "../normalize.ts";
import { compact } from "../rules.ts";
import {
  CrmNotFoundError,
  CrmValidationError,
  type Appointment,
  type AppointmentStatus,
  type Contact,
  type CrmEntity,
  type Deal,
  type Lead,
  type LeadScore,
  type LeadStatus,
  type Note,
  type RecordRef,
  type Stage,
  type Task,
  type TaskPriority,
  type User,
} from "../types.ts";
import { asStored, readCustomFields, readTags, toJson } from "./fields.ts";
import { HostedCrm, type HostedCrmOptions, type New } from "./hosted.ts";

/** The default tables and columns. Keys are ours and stay; names can be changed in the config. */
export const CRM_TABLES = {
  contacts: {
    name: "Contacts",
    columns: {
      firstName: "First Name",
      lastName: "Last Name",
      email: "Email",
      phone: "Phone",
      company: "Company",
      language: "Language",
      source: "Source",
      ownerId: "Owner",
      doNotContact: "Do Not Contact",
      tags: "Tags",
      customFields: "Custom Fields",
      createdAt: "Created",
      updatedAt: "Updated",
    },
  },
  leads: {
    name: "Leads",
    columns: {
      contactId: "Contact",
      status: "Status",
      score: "Score",
      message: "Message",
      service: "Service",
      source: "Source",
      ownerId: "Owner",
      customFields: "Custom Fields",
      createdAt: "Created",
      updatedAt: "Updated",
    },
  },
  deals: {
    name: "Deals",
    columns: {
      title: "Title",
      contactId: "Contact",
      leadId: "Lead",
      stageId: "Stage",
      amount: "Amount",
      currency: "Currency",
      ownerId: "Owner",
      closedAt: "Closed At",
      customFields: "Custom Fields",
      createdAt: "Created",
      updatedAt: "Updated",
    },
  },
  stages: { name: "Stages", columns: { name: "Name", order: "Order", outcome: "Outcome" } },
  notes: {
    name: "Notes",
    columns: { targetType: "About", targetId: "Record", body: "Note", authorId: "Author", createdAt: "Created", updatedAt: "Updated" },
  },
  tasks: {
    name: "Tasks",
    columns: {
      title: "Title",
      description: "Description",
      targetType: "About",
      targetId: "Record",
      assigneeId: "Assignee",
      priority: "Priority",
      status: "Status",
      dueAt: "Due",
      completedAt: "Completed",
      createdAt: "Created",
      updatedAt: "Updated",
    },
  },
  appointments: {
    name: "Appointments",
    columns: {
      contactId: "Contact",
      ownerId: "Owner",
      title: "Title",
      startsAt: "Starts",
      endsAt: "Ends",
      status: "Status",
      location: "Location",
      customFields: "Custom Fields",
      createdAt: "Created",
      updatedAt: "Updated",
    },
  },
  users: { name: "Users", columns: { name: "Name", email: "Email", role: "Role", active: "Active" } },
} as const;

export type TableKey = keyof typeof CRM_TABLES;
type Column<K extends TableKey> = keyof (typeof CRM_TABLES)[K]["columns"];
/** What a row holds, by our column keys. Empty cells are "". */
type Values<K extends TableKey> = Record<Column<K>, string>;

/** Renames of tables and columns, for a base or sheet that already has its own. */
export type TablesConfig = { [K in TableKey]?: { name?: string; columns?: Partial<Record<Column<K>, string>> } };

const tablesSchema = z.strictObject(
  Object.fromEntries(
    Object.entries(CRM_TABLES).map(([key, table]) => [
      key,
      z
        .strictObject({
          name: z.string().min(1).optional(),
          columns: z.strictObject(Object.fromEntries(Object.keys(table.columns).map((column) => [column, z.string().min(1).optional()]))).optional(),
        })
        .optional(),
    ]),
  ),
);

/** A table as the client calls it. */
export interface TableRef {
  name: string;
  columns: string[];
}

export interface Row {
  id: string;
  /** By column name. */
  values: Record<string, string>;
  createdAt?: string;
}

export interface TableStore {
  list(table: TableRef): Promise<Row[]>;
  get(table: TableRef, id: string): Promise<Row | undefined>;
  /** Returns the id of the new row. */
  insert(table: TableRef, values: Record<string, string>): Promise<string>;
  /** Writes only the given columns. */
  update(table: TableRef, id: string, values: Record<string, string>): Promise<void>;
}

export interface TableCrmOptions extends HostedCrmOptions {
  tables?: TablesConfig;
  /** Currency of a deal whose cell is empty. Default "USD". */
  currency?: string;
}

interface Table<K extends TableKey> extends TableRef {
  names: Record<Column<K>, string>;
}

type Record_<K extends TableKey> = { id: string; createdAt?: string; values: Values<K> };

/** For cells typed by hand: anything but a clear "no" counts as marked. */
const isMarked = (value: string): boolean => value.trim() !== "" && !/^(false|no|0)$/i.test(value.trim());

const oneOf = <T extends string>(value: string, allowed: readonly T[], fallback: T): T =>
  allowed.find((item) => item === value.trim().toLowerCase().replace(/[ -]/g, "_")) ?? fallback;

const json = (fields: object): string => (Object.keys(fields).length === 0 ? "" : toJson(fields, "The custom fields", 45_000));

const EPOCH = "1970-01-01T00:00:00.000Z";

/** "$1,200.50", "1.200,50 €" and "1200,50" are all 1200.5: people type money in both ways. */
function money(value: string): number {
  const digits = value.replace(/[^\d.,-]/g, "").replace(/^[.,]+|[.,]+$/g, "");
  const decimalComma = /,\d{1,2}$/.test(digits) || /^-?\d{1,3}(\.\d{3}){2,}$/.test(digits);
  return Number(decimalComma ? digits.replace(/\./g, "").replace(",", ".") : digits.replace(/,/g, "")) || 0;
}

/** A date typed by hand that cannot be read is left out. */
function date(value: string): string | undefined {
  const time = Date.parse(value);
  return Number.isNaN(time) ? undefined : new Date(time).toISOString();
}

export abstract class TableCrm extends HostedCrm {
  readonly #store: TableStore;
  readonly #currency: string;
  readonly #tables: { [K in TableKey]: Table<K> };

  constructor(provider: string, options: TableCrmOptions, store: TableStore) {
    super(provider, options);
    this.#store = store;
    this.#currency = options.currency ?? "USD";
    const parsed = tablesSchema.safeParse(options.tables ?? {});
    if (!parsed.success) throw new CrmValidationError(`Check the table names and columns: ${z.prettifyError(parsed.error)}`);
    const config = parsed.data as TablesConfig;
    this.#tables = Object.fromEntries(
      Object.entries(CRM_TABLES).map(([key, table]) => {
        const own = config[key as TableKey];
        const names = { ...table.columns, ...own?.columns } as Record<string, string>;
        return [key, { name: own?.name ?? table.name, names, columns: Object.values(names) }];
      }),
    ) as unknown as { [K in TableKey]: Table<K> };
  }

  // --- Contacts

  protected async fetchContact(id: string): Promise<Contact> {
    return this.#contact(await this.#get("contacts", "contact", id), await this.#owners());
  }

  protected async insertContact(data: New<Contact>): Promise<Contact> {
    return this.fetchContact(await this.#insert("contacts", contactValues(data)));
  }

  protected async saveContact(next: Contact, previous: Contact): Promise<Contact> {
    await this.#save("contacts", next.id, contactValues(next), contactValues(previous));
    return this.fetchContact(next.id);
  }

  protected async queryContacts(): Promise<Contact[]> {
    const owners = await this.#owners();
    return (await this.#list("contacts")).map((row) => this.#contact(row, owners));
  }

  #contact({ id, createdAt, values: v }: Record_<"contacts">, owners: Owners): Contact {
    const rawEmail = v.email || undefined;
    const rawPhone = v.phone || undefined;
    const email = rawEmail === undefined ? undefined : (normalizeEmail(rawEmail) ?? rawEmail.trim().toLowerCase());
    const phone = rawPhone === undefined ? undefined : (normalizePhone(rawPhone, this.phoneOptions) ?? rawPhone);
    return compact<Contact>({
      id,
      ...times(v, createdAt),
      firstName: v.firstName,
      lastName: v.lastName || undefined,
      email,
      phone,
      asStored: asStored(compact({ email: rawEmail, phone: rawPhone }), { email, phone }),
      company: v.company || undefined,
      language: v.language || undefined,
      source: v.source || undefined,
      ownerId: owners(v.ownerId),
      doNotContact: isMarked(v.doNotContact),
      tags: readTags(v.tags),
      customFields: readCustomFields(v.customFields, `Custom fields of contact ${id}`),
    });
  }

  // --- Leads

  protected async insertLead(data: New<Lead>): Promise<Lead> {
    await this.fetchContact(data.contactId);
    return this.fetchLead(await this.#insert("leads", leadValues(data)));
  }

  protected async fetchLead(id: string): Promise<Lead> {
    return this.#lead(await this.#get("leads", "lead", id), await this.#owners());
  }

  protected async saveLead(next: Lead, previous: Lead): Promise<Lead> {
    await this.#save("leads", next.id, leadValues(next), leadValues(previous));
    return this.fetchLead(next.id);
  }

  protected async queryLeads(): Promise<Lead[]> {
    const owners = await this.#owners();
    return (await this.#list("leads")).filter((row) => row.values.contactId !== "").map((row) => this.#lead(row, owners));
  }

  #lead({ id, createdAt, values: v }: Record_<"leads">, owners: Owners): Lead {
    const score = oneOf<LeadScore | "">(v.score, ["hot", "warm", "cold"], "");
    return compact<Lead>({
      id,
      ...times(v, createdAt),
      contactId: v.contactId,
      status: oneOf<LeadStatus>(v.status, ["new", "contacted", "qualified", "unqualified", "converted"], "new"),
      score: score || undefined,
      message: v.message || undefined,
      service: v.service || undefined,
      source: v.source || undefined,
      ownerId: owners(v.ownerId),
      customFields: readCustomFields(v.customFields, `Custom fields of lead ${id}`),
    });
  }

  // --- Stages and deals

  protected async fetchStages(): Promise<Stage[]> {
    const rows = await this.#list("stages");
    const stages = rows
      .filter((row) => row.values.name !== "")
      .map(({ values: v }, index) => ({
        // People write and read the name: it is the id too.
        id: v.name,
        name: v.name,
        order: v.order === "" ? index + 1 : Number(v.order),
        outcome: oneOf<Stage["outcome"]>(v.outcome, ["open", "won", "lost"], "open"),
      }));
    if (stages.length === 0) throw new CrmValidationError(`Add the stages of the pipeline to the "${this.#tables.stages.name}" table`);
    return stages;
  }

  protected async fetchDeal(id: string): Promise<Deal> {
    const row = await this.#get("deals", "deal", id);
    return this.#deal(row, await this.#owners(), await this.listStages());
  }

  protected async insertDeal(data: New<Deal>): Promise<Deal> {
    return this.fetchDeal(await this.#insert("deals", dealValues(data)));
  }

  protected async saveDeal(next: Deal, previous: Deal): Promise<Deal> {
    await this.#save("deals", next.id, dealValues(next), dealValues(previous));
    return this.fetchDeal(next.id);
  }

  protected async queryDeals(): Promise<Deal[]> {
    const [owners, stages] = await Promise.all([this.#owners(), this.listStages()]);
    // A row without a contact is not a deal yet.
    return (await this.#list("deals")).filter((row) => row.values.contactId !== "").map((row) => this.#deal(row, owners, stages));
  }

  #deal({ id, createdAt, values: v }: Record_<"deals">, owners: Owners, stages: readonly Stage[]): Deal {
    const stamps = times(v, createdAt);
    // Typed by hand: "won " is "Won", an empty cell is the first open stage, and a stage nobody listed is still open.
    const typed = v.stageId.trim().toLowerCase();
    const stage = typed === "" ? stages.find((item) => item.outcome === "open") : stages.find((item) => item.id.trim().toLowerCase() === typed);
    const closed = stage !== undefined && stage.outcome !== "open";
    return compact<Deal>({
      id,
      ...stamps,
      title: v.title,
      contactId: v.contactId,
      leadId: v.leadId || undefined,
      stageId: stage?.id ?? v.stageId,
      amount: money(v.amount),
      currency: v.currency.trim().toUpperCase() || this.#currency,
      ownerId: owners(v.ownerId),
      closedAt: closed ? (date(v.closedAt) ?? stamps.updatedAt) : undefined,
      customFields: readCustomFields(v.customFields, `Custom fields of deal ${id}`),
    });
  }

  // --- Notes

  protected async insertNote(data: New<Note>): Promise<Note> {
    const at = this.now().toISOString();
    const id = await this.#insert("notes", {
      targetType: data.target.type,
      targetId: data.target.id,
      body: data.body,
      authorId: data.authorId ?? "",
      createdAt: at,
      updatedAt: at,
    });
    return { ...data, id, createdAt: at, updatedAt: at };
  }

  protected async queryNotes(target: RecordRef): Promise<Note[]> {
    const owners = await this.#owners();
    return (await this.#list("notes"))
      .filter(({ values: v }) => v.targetType === target.type && v.targetId === target.id)
      .map(({ id, createdAt, values: v }) => compact<Note>({ id, ...times(v, createdAt), target: { ...target }, body: v.body, authorId: owners(v.authorId) }));
  }

  // --- Tasks

  protected async fetchTask(id: string): Promise<Task> {
    return this.#task(await this.#get("tasks", "task", id), await this.#owners());
  }

  protected async insertTask(data: New<Task>): Promise<Task> {
    return this.fetchTask(await this.#insert("tasks", taskValues(data)));
  }

  protected async saveTask(next: Task, previous: Task): Promise<Task> {
    await this.#save("tasks", next.id, taskValues(next), taskValues(previous));
    return this.fetchTask(next.id);
  }

  protected async queryTasks(): Promise<Task[]> {
    const owners = await this.#owners();
    return (await this.#list("tasks")).filter((row) => row.values.title !== "").map((row) => this.#task(row, owners));
  }

  #task({ id, createdAt, values: v }: Record_<"tasks">, owners: Owners): Task {
    const stamps = times(v, createdAt);
    const done = /^(done|completed)$/i.test(v.status.trim());
    const type = oneOf<RecordRef["type"] | "">(v.targetType, ["contact", "lead", "deal"], "");
    return compact<Task>({
      id,
      ...stamps,
      title: v.title,
      description: v.description || undefined,
      target: type && v.targetId ? { type, id: v.targetId } : undefined,
      assigneeId: owners(v.assigneeId),
      priority: oneOf<TaskPriority>(v.priority, ["low", "normal", "high", "urgent"], "normal"),
      status: done ? "done" : "open",
      dueAt: date(v.dueAt),
      completedAt: done ? (date(v.completedAt) ?? stamps.updatedAt) : undefined,
    });
  }

  // --- Appointments

  protected async fetchAppointment(id: string): Promise<Appointment> {
    return this.#appointment(await this.#get("appointments", "appointment", id), await this.#owners());
  }

  protected async insertAppointment(data: New<Appointment>): Promise<Appointment> {
    return this.fetchAppointment(await this.#insert("appointments", appointmentValues(data)));
  }

  protected async saveAppointment(next: Appointment, previous: Appointment): Promise<Appointment> {
    await this.#save("appointments", next.id, appointmentValues(next), appointmentValues(previous));
    return this.fetchAppointment(next.id);
  }

  protected async queryAppointments(): Promise<Appointment[]> {
    const owners = await this.#owners();
    return (await this.#list("appointments"))
      .filter((row) => row.values.contactId !== "" && date(row.values.startsAt) !== undefined)
      .map((row) => this.#appointment(row, owners));
  }

  #appointment({ id, createdAt, values: v }: Record_<"appointments">, owners: Owners): Appointment {
    const startsAt = date(v.startsAt) ?? EPOCH;
    return compact<Appointment>({
      id,
      ...times(v, createdAt),
      contactId: v.contactId,
      ownerId: owners(v.ownerId),
      title: v.title,
      startsAt,
      // Typed without an end: half an hour.
      endsAt: date(v.endsAt) ?? new Date(Date.parse(startsAt) + 30 * 60_000).toISOString(),
      status: oneOf<AppointmentStatus>(v.status, ["scheduled", "confirmed", "completed", "no_show", "cancelled"], "scheduled"),
      location: v.location || undefined,
      customFields: readCustomFields(v.customFields, `Custom fields of appointment ${id}`),
    });
  }

  // --- Users

  protected async fetchUsers(): Promise<User[]> {
    return (await this.#list("users"))
      .filter((row) => row.values.email !== "" || row.values.name !== "")
      .map(({ id, values: v }) => ({
        id,
        name: v.name || v.email,
        email: v.email,
        role: this.roleOf(v.email, id, oneOf<User["role"]>(v.role, ["rep", "manager", "admin"], "rep")),
        active: v.active === "" || isMarked(v.active),
      }));
  }

  /** People write an email or a name in the Owner column: it is read as that user. */
  async #owners(): Promise<Owners> {
    const users = await this.listUsers();
    return (value) => {
      const wanted = value.trim().toLowerCase();
      if (wanted === "") return undefined;
      const found = users.find((user) => [user.id, user.email, user.name].some((item) => item.toLowerCase() === wanted));
      return found?.id ?? value;
    };
  }

  // --- Rows

  #list<K extends TableKey>(key: K): Promise<Record_<K>[]> {
    return this.#store.list(this.#tables[key]).then((rows) => rows.map((row) => this.#read(key, row)));
  }

  async #get<K extends TableKey>(key: K, entity: CrmEntity, id: string): Promise<Record_<K>> {
    const row = await this.#store.get(this.#tables[key], id);
    if (!row) throw new CrmNotFoundError(entity, id);
    return this.#read(key, row);
  }

  #read<K extends TableKey>(key: K, row: Row): Record_<K> {
    const values = Object.fromEntries(Object.entries<string>(this.#tables[key].names).map(([ours, theirs]) => [ours, row.values[theirs] ?? ""]));
    return { id: row.id, values: values as Values<K>, ...(row.createdAt !== undefined && { createdAt: row.createdAt }) };
  }

  /** Inserts a row, stamping the dates of records that have them. */
  #insert<K extends TableKey>(key: K, values: Partial<Values<K>>): Promise<string> {
    const table = this.#tables[key];
    const at = this.now().toISOString();
    const stamped: Record<string, string> = { ...("createdAt" in table.names && { createdAt: at, updatedAt: at }), ...(values as Record<string, string>) };
    return this.#store.insert(table, named(table.names, stamped));
  }

  /** Writes the columns that changed, so that what a person typed elsewhere in the row stays. */
  async #save<K extends TableKey>(key: K, id: string, next: Partial<Values<K>>, previous: Partial<Values<K>>): Promise<void> {
    const before = previous as Record<string, string>;
    const diff = Object.fromEntries(Object.entries(next as Record<string, string>).filter(([column, value]) => value !== before[column]));
    if (Object.keys(diff).length === 0) return;
    await this.#store.update(this.#tables[key], id, named(this.#tables[key].names, { ...diff, updatedAt: this.now().toISOString() }));
  }
}

type Owners = (value: string) => string | undefined;

const named = (names: Record<string, string>, values: Record<string, string>): Record<string, string> =>
  Object.fromEntries(Object.entries(values).map(([key, value]) => [names[key]!, value]));

function times(values: { createdAt: string; updatedAt: string }, fallback: string | undefined): { createdAt: string; updatedAt: string } {
  const createdAt = date(values.createdAt) ?? fallback ?? EPOCH;
  return { createdAt, updatedAt: date(values.updatedAt) ?? createdAt };
}

function contactValues(contact: New<Contact>): Partial<Values<"contacts">> {
  return {
    firstName: contact.firstName,
    lastName: contact.lastName ?? "",
    email: contact.asStored?.email ?? contact.email ?? "",
    phone: contact.asStored?.phone ?? contact.phone ?? "",
    company: contact.company ?? "",
    language: contact.language ?? "",
    source: contact.source ?? "",
    ownerId: contact.ownerId ?? "",
    doNotContact: contact.doNotContact ? "yes" : "",
    tags: contact.tags.join(", "),
    customFields: json(contact.customFields),
  };
}

function leadValues(lead: New<Lead>): Partial<Values<"leads">> {
  return {
    contactId: lead.contactId,
    status: lead.status,
    score: lead.score ?? "",
    message: lead.message ?? "",
    service: lead.service ?? "",
    source: lead.source ?? "",
    ownerId: lead.ownerId ?? "",
    customFields: json(lead.customFields),
  };
}

function dealValues(deal: New<Deal>): Partial<Values<"deals">> {
  return {
    title: deal.title,
    contactId: deal.contactId,
    leadId: deal.leadId ?? "",
    stageId: deal.stageId,
    amount: String(deal.amount),
    currency: deal.currency,
    ownerId: deal.ownerId ?? "",
    closedAt: deal.closedAt ?? "",
    customFields: json(deal.customFields),
  };
}

function taskValues(task: New<Task>): Partial<Values<"tasks">> {
  return {
    title: task.title,
    description: task.description ?? "",
    targetType: task.target?.type ?? "",
    targetId: task.target?.id ?? "",
    assigneeId: task.assigneeId ?? "",
    priority: task.priority,
    status: task.status,
    dueAt: task.dueAt ?? "",
    completedAt: task.completedAt ?? "",
  };
}

function appointmentValues(item: New<Appointment>): Partial<Values<"appointments">> {
  return {
    contactId: item.contactId,
    ownerId: item.ownerId ?? "",
    title: item.title,
    startsAt: item.startsAt,
    endsAt: item.endsAt,
    status: item.status,
    location: item.location ?? "",
    customFields: json(item.customFields),
  };
}
