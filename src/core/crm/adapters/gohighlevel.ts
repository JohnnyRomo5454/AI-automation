/**
 * GoHighLevel (HighLevel API v2), with a sub-account private integration token.
 * Mapping, setup and what is not confirmed yet: docs/adapters/gohighlevel.md.
 *
 * Contacts, opportunities (deals), pipelines, notes, tasks, calendar appointments and users. Leads are
 * kept on their contact. Built from the public API specification and tested with simulated responses,
 * not against a real account yet [VERIFICAR].
 */
import { isDeepStrictEqual } from "node:util";
import { HttpError } from "../../utils/retry.ts";
import { normalizeEmail, normalizePhone } from "../normalize.ts";
import { compact } from "../rules.ts";
import {
  CrmNotFoundError,
  CrmValidationError,
  NotSupportedError,
  type Appointment,
  type AppointmentFilter,
  type AppointmentStatus,
  type Contact,
  type ContactFilter,
  type CrmEntity,
  type CustomFieldValue,
  type Deal,
  type DealFilter,
  type Lead,
  type Note,
  type RecordRef,
  type Stage,
  type Task,
  type TaskFilter,
  type TaskPriority,
  type User,
} from "../types.ts";
import { asStored, readCustomFields, readLeadList, readMarks, toJson, withMarks, LOST_STAGE, WON_STAGE } from "./fields.ts";
import { ContactLeadsCrm, type HostedCrmOptions, type New } from "./hosted.ts";
import { CrmHttp, type HttpOptions } from "./http.ts";

export interface GoHighLevelOptions extends HostedCrmOptions, HttpOptions {
  accessToken: string;
  /** The sub-account (location) id. */
  locationId: string;
  /** Needed when the location has more than one pipeline. */
  pipelineId?: string;
  /** Needed for appointments. */
  calendarId?: string;
  /** GoHighLevel tasks hang from a contact: tasks about nobody go to this one. */
  inboxContactId?: string;
  /** Opportunities have no currency: this is the one of the account. Default "USD". */
  currency?: string;
}

/** Won and lost are a status of the opportunity, not a pipeline stage: they appear as two more stages. */
export const GHL_WON_STAGE = WON_STAGE;
export const GHL_LOST_STAGE = LOST_STAGE;

/** Custom fields the location needs, by their field key. */
export const GHL_FIELDS = [
  "contact.aa_language",
  "contact.aa_custom_fields",
  "contact.aa_leads",
  "contact.aa_appointments",
  "opportunity.aa_lead_id",
  "opportunity.aa_custom_fields",
] as const;
type FieldKey = (typeof GHL_FIELDS)[number];

interface CustomValue {
  id: string;
  value?: unknown;
  fieldValue?: unknown;
  fieldValueString?: unknown;
}

interface GhlContact {
  id: string;
  firstName?: string | null;
  lastName?: string | null;
  email?: string | null;
  phone?: string | null;
  companyName?: string | null;
  source?: string | null;
  assignedTo?: string | null;
  dnd?: boolean;
  dndSettings?: Record<string, { status?: string } | undefined>;
  tags?: string[];
  customFields?: CustomValue[];
  dateAdded?: string;
  dateUpdated?: string;
}

interface Opportunity {
  id: string;
  name?: string;
  monetaryValue?: number;
  pipelineId?: string;
  pipelineStageId?: string;
  status?: string;
  contactId?: string;
  contact?: { id?: string };
  assignedTo?: string | null;
  customFields?: CustomValue[];
  createdAt?: string;
  updatedAt?: string;
  lastStatusChangeAt?: string;
}

interface GhlNote {
  id: string;
  body?: string;
  userId?: string;
  dateAdded?: string;
}

interface GhlTask {
  id?: string;
  _id?: string;
  title?: string;
  body?: string;
  assignedTo?: string | null;
  dueDate?: string;
  completed?: boolean;
  contactId?: string;
  dateAdded?: string;
  dateUpdated?: string;
}

interface GhlEvent {
  id: string;
  calendarId?: string;
  contactId?: string;
  title?: string;
  startTime?: string;
  endTime?: string;
  appointmentStatus?: string;
  assignedUserId?: string;
  address?: string;
  dateAdded?: string;
  dateUpdated?: string;
}

const STATUS: Record<AppointmentStatus, string> = {
  scheduled: "new",
  confirmed: "confirmed",
  completed: "showed",
  no_show: "noshow",
  cancelled: "cancelled",
};

const READ_STATUS: Record<string, AppointmentStatus> = {
  confirmed: "confirmed",
  showed: "completed",
  completed: "completed",
  noshow: "no_show",
  cancelled: "cancelled",
  invalid: "cancelled",
};

/** The calendar endpoints use an older version of the API. */
const CALENDAR = { Version: "2021-04-15" };
const PAGE = 100;

export class GoHighLevelCrm extends ContactLeadsCrm {
  readonly provider = "gohighlevel";

  readonly #http: CrmHttp;
  readonly #location: string;
  readonly #pipeline: string | undefined;
  readonly #calendar: string | undefined;
  readonly #inbox: string | undefined;
  readonly #currency: string;
  #fieldIds: Promise<Map<FieldKey, string>> | undefined;

  constructor(options: GoHighLevelOptions) {
    super("gohighlevel", options);
    if (!options.accessToken.trim()) throw new CrmValidationError("GoHighLevel needs a private integration token");
    if (!options.locationId.trim()) throw new CrmValidationError("GoHighLevel needs the location id");
    this.#location = options.locationId;
    this.#pipeline = options.pipelineId;
    this.#calendar = options.calendarId;
    this.#inbox = options.inboxContactId;
    this.#currency = options.currency ?? "USD";
    this.#http = new CrmHttp({
      ...options,
      provider: "gohighlevel",
      baseUrl: "https://services.leadconnectorhq.com",
      headers: { Authorization: `Bearer ${options.accessToken}`, Version: "2021-07-28" },
      limit: { max: 100, windowMs: 10_000 },
    });
  }

  // --- Contacts

  protected async fetchContact(id: string): Promise<Contact> {
    return this.#contact(await this.#rawContact(id), await this.#fields());
  }

  protected async insertContact(data: New<Contact>): Promise<Contact> {
    const body = this.#contactBody(data, await this.#fields());
    const { contact } = await this.#http.post<{ contact: GhlContact }>("/contacts/", { body: { locationId: this.#location, ...filled(body) } });
    return this.fetchContact(contact.id);
  }

  protected async saveContact(next: Contact, previous: Contact): Promise<Contact> {
    const fields = await this.#fields();
    const body = changes(this.#contactBody(next, fields), this.#contactBody(previous, fields));
    if (Object.keys(body).length > 0) await this.#http.put(`/contacts/${next.id}`, { body });
    return this.fetchContact(next.id);
  }

  protected async queryContacts({ email, phone }: ContactFilter): Promise<Contact[]> {
    if (email === undefined && phone === undefined) {
      const fields = await this.#fields();
      return (await this.#allContacts()).map((item) => this.#contact(item, fields));
    }
    const { contact } = await this.#http.get<{ contact?: { id: string } | null }>("/contacts/search/duplicate", {
      query: { locationId: this.#location, ...(email !== undefined ? { email } : { number: phone }) },
    });
    return contact ? [await this.fetchContact(contact.id)] : [];
  }

  async #rawContact(id: string): Promise<GhlContact> {
    const { contact } = await this.#read<{ contact?: GhlContact }>("contact", id, `/contacts/${safeId("contact", id)}`);
    if (!contact) throw new CrmNotFoundError("contact", id);
    return contact;
  }

  async #allContacts(): Promise<GhlContact[]> {
    const found: GhlContact[] = [];
    let cursor: { startAfter?: number; startAfterId?: string } = {};
    for (;;) {
      const { contacts, meta } = await this.#http.get<{ contacts: GhlContact[]; meta?: { startAfter?: number; startAfterId?: string } }>("/contacts/", {
        query: { locationId: this.#location, limit: PAGE, ...cursor },
      });
      found.push(...contacts);
      if (contacts.length < PAGE || !meta?.startAfterId || meta.startAfterId === cursor.startAfterId) return found;
      cursor = { startAfterId: meta.startAfterId, ...(meta.startAfter !== undefined && { startAfter: meta.startAfter }) };
    }
  }

  #contact(item: GhlContact, fields: Map<FieldKey, string>): Contact {
    const value = (key: FieldKey) => customValue(item.customFields, fields.get(key)!);
    const at = iso(item.dateAdded) ?? this.now().toISOString();
    const email = item.email ? (normalizeEmail(item.email) ?? item.email.toLowerCase()) : undefined;
    const phone = item.phone ? (normalizePhone(item.phone, this.phoneOptions) ?? item.phone) : undefined;
    return compact<Contact>({
      id: item.id,
      createdAt: at,
      updatedAt: iso(item.dateUpdated) ?? at,
      firstName: item.firstName ?? "",
      lastName: item.lastName || undefined,
      email,
      phone,
      asStored: asStored({ ...(item.email && { email: item.email }), ...(item.phone && { phone: item.phone }) }, { email, phone }),
      company: item.companyName || undefined,
      language: value("contact.aa_language") || undefined,
      source: item.source || undefined,
      ownerId: item.assignedTo || undefined,
      // Do-not-disturb on any channel counts: better silent than unwanted.
      doNotContact: item.dnd === true || Object.values(item.dndSettings ?? {}).some((channel) => channel?.status === "active"),
      tags: item.tags ?? [],
      customFields: readCustomFields(value("contact.aa_custom_fields"), `aa_custom_fields of GoHighLevel contact ${item.id}`),
    });
  }

  #contactBody(contact: New<Contact>, fields: Map<FieldKey, string>): Record<string, unknown> {
    return {
      firstName: contact.firstName,
      lastName: contact.lastName ?? "",
      email: contact.asStored?.email ?? contact.email ?? "",
      phone: contact.asStored?.phone ?? contact.phone ?? "",
      companyName: contact.company ?? "",
      source: contact.source ?? "",
      assignedTo: contact.ownerId ?? null,
      dnd: contact.doNotContact,
      tags: contact.tags,
      customFields: [
        { id: fields.get("contact.aa_language")!, field_value: contact.language ?? "" },
        { id: fields.get("contact.aa_custom_fields")!, field_value: json(contact.customFields) },
      ],
    };
  }

  /** Field ids differ in every location: they are found by their key, once. */
  #fields(): Promise<Map<FieldKey, string>> {
    this.#fieldIds ??= (async () => {
      const { customFields } = await this.#http.get<{ customFields: { id: string; fieldKey: string }[] }>(`/locations/${this.#location}/customFields`, {
        query: { model: "all" },
      });
      const found = new Map<FieldKey, string>();
      for (const key of GHL_FIELDS) {
        const field = customFields.find((item) => item.fieldKey === key);
        if (field) found.set(key, field.id);
      }
      const missing = GHL_FIELDS.filter((key) => !found.has(key));
      if (missing.length > 0) {
        throw new CrmValidationError(`Create these custom fields in GoHighLevel: ${missing.join(", ")} (see docs/adapters/gohighlevel.md)`);
      }
      return found;
    })().catch((error: unknown) => {
      this.#fieldIds = undefined;
      throw error;
    });
    return this.#fieldIds;
  }

  // --- Leads

  protected async readLeads(contactId: string): Promise<Lead[]> {
    const value = await this.#contactField(contactId, "contact.aa_leads");
    return readLeadList(value, `aa_leads of GoHighLevel contact ${contactId}`);
  }

  protected async writeLeads(contactId: string, leads: Lead[]): Promise<void> {
    await this.#writeContactField(contactId, "contact.aa_leads", toJson(leads, "The lead history of this contact"));
  }

  protected async readAllLeads(): Promise<Lead[]> {
    const id = (await this.#fields()).get("contact.aa_leads")!;
    return (await this.#allContacts()).flatMap((item) => readLeadList(customValue(item.customFields, id), `aa_leads of GoHighLevel contact ${item.id}`));
  }

  async #contactField(contactId: string, key: FieldKey): Promise<string> {
    const fields = await this.#fields();
    return customValue((await this.#rawContact(contactId)).customFields, fields.get(key)!);
  }

  async #writeContactField(contactId: string, key: FieldKey, value: string): Promise<void> {
    const fields = await this.#fields();
    await this.#http.put(`/contacts/${safeId("contact", contactId)}`, { body: { customFields: [{ id: fields.get(key)!, field_value: value }] } });
  }

  // --- Stages and opportunities

  protected async fetchStages(): Promise<Stage[]> {
    const pipeline = await this.#pipelineStages();
    const open: Stage[] = pipeline.stages.map((stage, index) => ({ id: stage.id, name: stage.name, order: stage.position ?? index, outcome: "open" }));
    const after = Math.max(0, ...open.map((stage) => stage.order));
    return [...open, { id: GHL_WON_STAGE, name: "Won", order: after + 1, outcome: "won" }, { id: GHL_LOST_STAGE, name: "Lost", order: after + 2, outcome: "lost" }];
  }

  async #pipelineStages(): Promise<{ id: string; name: string; stages: { id: string; name: string; position?: number }[] }> {
    const { pipelines } = await this.#http.get<{ pipelines: { id: string; name: string; stages: { id: string; name: string; position?: number }[] }[] }>(
      "/opportunities/pipelines",
      { query: { locationId: this.#location } },
    );
    const pipeline = this.#pipeline === undefined && pipelines.length === 1 ? pipelines[0] : pipelines.find((item) => item.id === this.#pipeline);
    if (!pipeline) {
      const known = pipelines.map((item) => `${item.id} (${item.name})`).join(", ");
      throw new CrmValidationError(`Set GOHIGHLEVEL_PIPELINE_ID to one of: ${known || "none, create a pipeline first"}`);
    }
    return pipeline;
  }

  async #pipelineId(): Promise<string> {
    return this.#pipeline ?? (await this.#pipelineStages()).id;
  }

  protected async fetchDeal(id: string): Promise<Deal> {
    const { opportunity } = await this.#read<{ opportunity?: Opportunity }>("deal", id, `/opportunities/${safeId("deal", id)}`);
    if (!opportunity || opportunity.pipelineId !== (await this.#pipelineId())) throw new CrmNotFoundError("deal", id);
    const contactId = opportunity.contactId ?? opportunity.contact?.id;
    if (!contactId) throw new CrmValidationError(`GoHighLevel opportunity ${id} has no contact`);
    return this.#deal(opportunity, contactId, await this.#fields());
  }

  protected async insertDeal(data: New<Deal>): Promise<Deal> {
    const body = await this.#dealBody(data);
    // A new opportunity needs a pipeline stage even when it is born won or lost.
    const stage = body.pipelineStageId ?? (await this.listStages())[0]!.id;
    const { opportunity } = await this.#http.post<{ opportunity: Opportunity }>("/opportunities/", {
      body: { locationId: this.#location, pipelineId: await this.#pipelineId(), contactId: data.contactId, ...filled(body), pipelineStageId: stage },
    });
    return this.fetchDeal(opportunity.id);
  }

  protected async saveDeal(next: Deal, previous: Deal): Promise<Deal> {
    const body = changes(await this.#dealBody(next), await this.#dealBody(previous));
    if (Object.keys(body).length > 0) {
      await this.#http.put(`/opportunities/${next.id}`, { body: { pipelineId: await this.#pipelineId(), ...body } });
    }
    return this.fetchDeal(next.id);
  }

  protected async queryDeals({ contactId }: DealFilter): Promise<Deal[]> {
    const fields = await this.#fields();
    const pipelineId = await this.#pipelineId();
    const found: Deal[] = [];
    for (let page = 1; ; page += 1) {
      const { opportunities, meta } = await this.#http.get<{ opportunities: Opportunity[]; meta?: { nextPage?: number | null } }>("/opportunities/search", {
        query: { location_id: this.#location, pipeline_id: pipelineId, contact_id: contactId, limit: PAGE, page },
      });
      for (const item of opportunities) {
        const owner = item.contactId ?? item.contact?.id;
        if (owner) found.push(this.#deal(item, owner, fields));
      }
      if (!meta?.nextPage || opportunities.length === 0) return found;
    }
  }

  #deal(item: Opportunity, contactId: string, fields: Map<FieldKey, string>): Deal {
    const status = item.status ?? "open";
    const open = status === "open";
    const at = iso(item.createdAt) ?? this.now().toISOString();
    return compact<Deal>({
      id: item.id,
      createdAt: at,
      updatedAt: iso(item.updatedAt) ?? at,
      title: item.name ?? "",
      contactId,
      leadId: customValue(item.customFields, fields.get("opportunity.aa_lead_id")!) || undefined,
      // "abandoned" counts as lost.
      stageId: open ? (item.pipelineStageId ?? "") : status === "won" ? GHL_WON_STAGE : GHL_LOST_STAGE,
      amount: Number(item.monetaryValue ?? 0),
      currency: this.#currency,
      ownerId: item.assignedTo || undefined,
      closedAt: open ? undefined : (iso(item.lastStatusChangeAt) ?? iso(item.updatedAt) ?? at),
      customFields: readCustomFields(
        customValue(item.customFields, fields.get("opportunity.aa_custom_fields")!),
        `aa_custom_fields of GoHighLevel opportunity ${item.id}`,
      ),
    });
  }

  async #dealBody(deal: New<Deal>): Promise<Record<string, unknown>> {
    if (deal.currency !== this.#currency) {
      throw new NotSupportedError(this.provider, `opportunities have no currency. Amounts are in ${this.#currency}, not ${deal.currency}`);
    }
    const fields = await this.#fields();
    const virtual = deal.stageId === GHL_WON_STAGE ? "won" : deal.stageId === GHL_LOST_STAGE ? "lost" : undefined;
    return {
      name: deal.title,
      monetaryValue: deal.amount,
      status: virtual ?? "open",
      // Won or lost keeps the pipeline stage the opportunity was in.
      pipelineStageId: virtual === undefined ? deal.stageId : undefined,
      assignedTo: deal.ownerId ?? null,
      customFields: [
        { id: fields.get("opportunity.aa_lead_id")!, field_value: deal.leadId ?? "" },
        { id: fields.get("opportunity.aa_custom_fields")!, field_value: json(deal.customFields) },
      ],
    };
  }

  // --- Notes

  protected async insertNote(data: New<Note>): Promise<Note> {
    const { contactId, marks } = await this.#anchor(data.target);
    // GoHighLevel may sign a note with the token's user: the mark keeps it an automation note.
    if (data.authorId === undefined) marks.auto = true;
    const { note } = await this.#http.post<{ note: GhlNote }>(`/contacts/${contactId}/notes`, {
      body: { body: withMarks(data.body, marks), ...(data.authorId !== undefined && { userId: data.authorId }) },
    });
    const at = iso(note.dateAdded) ?? this.now().toISOString();
    return { ...data, id: note.id, createdAt: at, updatedAt: at };
  }

  protected async queryNotes(target: RecordRef): Promise<Note[]> {
    const { contactId } = await this.#anchor(target);
    const { notes } = await this.#http.get<{ notes: GhlNote[] }>(`/contacts/${contactId}/notes`);
    return notes.flatMap((note) => {
      const { body, marks } = readMarks(plain(note.body));
      if (!belongs(target, marks)) return [];
      const at = iso(note.dateAdded) ?? this.now().toISOString();
      return [compact<Note>({ id: note.id, createdAt: at, updatedAt: at, target: { ...target }, body, authorId: marks.auto ? undefined : note.userId || undefined })];
    });
  }

  /** Notes and tasks live in a contact: leads and deals are told apart with a mark. */
  async #anchor(target: RecordRef): Promise<{ contactId: string; marks: Record<string, string | boolean> }> {
    if (target.type === "contact") return { contactId: safeId("contact", target.id), marks: {} };
    if (target.type === "lead") return { contactId: this.contactOfLead(target.id), marks: { lead: target.id } };
    return { contactId: (await this.fetchDeal(target.id)).contactId, marks: { deal: target.id } };
  }

  // --- Tasks

  protected async fetchTask(id: string): Promise<Task> {
    const { contactId, taskId } = taskKey(id);
    const { task } = await this.#read<{ task?: GhlTask }>("task", id, `/contacts/${contactId}/tasks/${taskId}`);
    if (!task) throw new CrmNotFoundError("task", id);
    return this.#task(task, contactId);
  }

  protected async insertTask(data: New<Task>): Promise<Task> {
    let anchor: { contactId: string; marks: Record<string, string | boolean> };
    if (data.target) anchor = await this.#anchor(data.target);
    else if (this.#inbox !== undefined) anchor = { contactId: safeId("contact", this.#inbox), marks: { inbox: true } };
    else {
      throw new NotSupportedError(this.provider, "tasks belong to a contact. Set GOHIGHLEVEL_INBOX_CONTACT_ID to the contact that holds tasks about nobody");
    }
    const at = this.now().toISOString();
    const { task } = await this.#http.post<{ task: GhlTask }>(`/contacts/${anchor.contactId}/tasks`, {
      body: filled(taskBody({ ...data, createdAt: at }, anchor.marks)),
    });
    return this.fetchTask(`${anchor.contactId}.${task.id ?? task._id}`);
  }

  protected async saveTask(next: Task, previous: Task): Promise<Task> {
    const { contactId, taskId } = taskKey(next.id);
    const anchor = next.target ? (await this.#anchor(next.target)).marks : { inbox: true };
    const body = changes(taskBody(next, anchor), taskBody(previous, anchor));
    if (Object.keys(body).length > 0) await this.#http.put(`/contacts/${contactId}/tasks/${taskId}`, { body });
    return this.fetchTask(next.id);
  }

  protected async queryTasks({ target, status }: TaskFilter): Promise<Task[]> {
    if (target) {
      const { contactId } = await this.#anchor(target);
      const { tasks } = await this.#http.get<{ tasks: GhlTask[] }>(`/contacts/${contactId}/tasks`);
      return tasks.flatMap((task) => (belongs(target, readMarks(plain(task.body)).marks) ? [this.#task(task, contactId)] : []));
    }
    const found: Task[] = [];
    for (let skip = 0; ; skip += PAGE) {
      const { tasks } = await this.#http.post<{ tasks: GhlTask[] }>(`/locations/${this.#location}/tasks/search`, {
        readOnly: true,
        body: { limit: PAGE, skip, ...(status !== undefined && { completed: status === "done" }) },
      });
      found.push(...tasks.flatMap((task) => (task.contactId ? [this.#task(task, task.contactId)] : [])));
      if (tasks.length < PAGE) return found;
    }
  }

  #task(task: GhlTask, contactId: string): Task {
    const { body, marks } = readMarks(plain(task.body));
    const now = this.now().toISOString();
    const due = iso(task.dueDate);
    // The API gives no creation or completion time: the mark keeps both.
    const createdAt = (typeof marks.created === "string" ? marks.created : undefined) ?? iso(task.dateAdded) ?? (due !== undefined && due < now ? due : now);
    const completedAt = (typeof marks.done === "string" ? marks.done : undefined) ?? iso(task.dateUpdated) ?? createdAt;
    const target: RecordRef | undefined =
      typeof marks.lead === "string"
        ? { type: "lead", id: marks.lead }
        : typeof marks.deal === "string"
          ? { type: "deal", id: marks.deal }
          : marks.inbox
            ? undefined
            : { type: "contact", id: contactId };
    return compact<Task>({
      id: `${contactId}.${task.id ?? task._id}`,
      createdAt,
      updatedAt: iso(task.dateUpdated) ?? createdAt,
      title: task.title ?? "",
      description: body || undefined,
      target,
      assigneeId: task.assignedTo || undefined,
      priority: (marks.priority as TaskPriority | undefined) ?? "normal",
      status: task.completed ? "done" : "open",
      dueAt: marks.nodue ? undefined : due,
      completedAt: task.completed ? completedAt : undefined,
    });
  }

  // --- Appointments

  protected async fetchAppointment(id: string): Promise<Appointment> {
    const item = await this.#event(id);
    if (!item.contactId) throw new CrmValidationError(`GoHighLevel appointment ${id} has no contact`);
    return this.#appointment(item, item.contactId, await this.#appointmentFields(item.contactId));
  }

  protected async insertAppointment(data: New<Appointment>): Promise<Appointment> {
    const calendarId = this.#requireCalendar();
    // Times were already chosen with the customer, and the automation sends its own messages.
    const response = await this.#http.post<Wrapped>("/calendars/events/appointments", {
      headers: CALENDAR,
      body: { locationId: this.#location, calendarId, contactId: data.contactId, ...filled(eventBody(data)), toNotify: false, ignoreFreeSlotValidation: true, ignoreDateRange: true },
    });
    const { id } = unwrap(response);
    if (Object.keys(data.customFields).length > 0) await this.#saveAppointmentFields(data.contactId, id, data.customFields);
    return this.fetchAppointment(id);
  }

  protected async saveAppointment(next: Appointment, previous: Appointment): Promise<Appointment> {
    const body = changes(eventBody(next), eventBody(previous));
    if (Object.keys(body).length > 0) {
      await this.#http.put(`/calendars/events/appointments/${next.id}`, {
        headers: CALENDAR,
        body: { ...body, toNotify: false, ignoreFreeSlotValidation: true, ignoreDateRange: true },
      });
    }
    if (!isDeepStrictEqual(next.customFields, previous.customFields)) await this.#saveAppointmentFields(next.contactId, next.id, next.customFields);
    return this.fetchAppointment(next.id);
  }

  protected async queryAppointments({ contactId, from, to }: AppointmentFilter): Promise<Appointment[]> {
    let events: GhlEvent[];
    if (contactId !== undefined) {
      events = (await this.#http.get<{ events: GhlEvent[] }>(`/contacts/${safeId("contact", contactId)}/appointments`)).events;
    } else {
      const calendarId = this.#requireCalendar();
      const year = 365 * 86_400_000;
      const now = this.now().getTime();
      events = (
        await this.#http.get<{ events: GhlEvent[] }>("/calendars/events", {
          headers: CALENDAR,
          // The API wants a range: a year back and a year ahead when none is asked.
          query: { locationId: this.#location, calendarId, startTime: from ? Date.parse(from) : now - year, endTime: to ? Date.parse(to) : now + year },
        })
      ).events;
    }
    const stored = new Map<string, Record<string, Record<string, CustomFieldValue>>>();
    const found: Appointment[] = [];
    for (const item of events) {
      const owner = item.contactId ?? contactId;
      if (!owner) continue;
      const fields = stored.get(owner) ?? (await this.#appointmentFields(owner));
      stored.set(owner, fields);
      found.push(this.#appointment(item, owner, fields));
    }
    return found;
  }

  async #event(id: string): Promise<GhlEvent> {
    const response = await this.#read<Wrapped>("appointment", id, `/calendars/events/appointments/${safeId("appointment", id)}`, CALENDAR);
    const item = unwrap(response);
    if (!item.id) throw new CrmNotFoundError("appointment", id);
    return item;
  }

  #appointment(item: GhlEvent, contactId: string, stored: Record<string, Record<string, CustomFieldValue>>): Appointment {
    const at = iso(item.dateAdded) ?? this.now().toISOString();
    return compact<Appointment>({
      id: item.id,
      createdAt: at,
      updatedAt: iso(item.dateUpdated) ?? at,
      contactId,
      ownerId: item.assignedUserId || undefined,
      title: item.title ?? "",
      startsAt: iso(item.startTime)!,
      endsAt: iso(item.endTime)!,
      status: READ_STATUS[item.appointmentStatus ?? ""] ?? "scheduled",
      location: item.address || undefined,
      customFields: stored[item.id] ?? {},
    });
  }

  /** Appointments have no custom fields: they are kept on the contact, by appointment id. */
  async #appointmentFields(contactId: string): Promise<Record<string, Record<string, CustomFieldValue>>> {
    const value = await this.#contactField(contactId, "contact.aa_appointments");
    return readCustomFields(value, `aa_appointments of GoHighLevel contact ${contactId}`) as unknown as Record<string, Record<string, CustomFieldValue>>;
  }

  #saveAppointmentFields(contactId: string, appointmentId: string, fields: Record<string, CustomFieldValue>): Promise<void> {
    return this.locked(`appointment-fields:${contactId}`, async () => {
      const all = await this.#appointmentFields(contactId);
      all[appointmentId] = fields;
      await this.#writeContactField(contactId, "contact.aa_appointments", toJson(all, "The appointment data of this contact"));
    });
  }

  #requireCalendar(): string {
    if (this.#calendar === undefined) throw new NotSupportedError(this.provider, "appointments need a calendar. Set GOHIGHLEVEL_CALENDAR_ID");
    return this.#calendar;
  }

  // --- Users

  protected async fetchUsers(): Promise<User[]> {
    interface GhlUser {
      id: string;
      name?: string;
      firstName?: string;
      lastName?: string;
      email: string;
      roles?: { role?: string };
      deleted?: boolean;
    }
    const { users } = await this.#http.get<{ users: GhlUser[] }>("/users/", { query: { locationId: this.#location } });
    return users.map((user) => ({
      id: user.id,
      email: user.email,
      name: user.name || [user.firstName, user.lastName].filter(Boolean).join(" ") || user.email,
      role: this.roleOf(user.email, user.id, user.roles?.role === "admin" ? "admin" : "rep"),
      active: user.deleted !== true,
    }));
  }

  // --- Calls

  async #read<T>(entity: CrmEntity, id: string, path: string, headers?: Record<string, string>): Promise<T> {
    try {
      return await this.#http.get<T>(path, headers && { headers });
    } catch (error) {
      // Some endpoints answer 400 "not found" instead of 404.
      const missing = (error instanceof HttpError && error.status === 404) || (error instanceof CrmValidationError && /not found/i.test(error.message));
      if (missing) throw new CrmNotFoundError(entity, id);
      throw error;
    }
  }
}

type Wrapped = GhlEvent & { appointment?: GhlEvent; event?: GhlEvent };

/** The specification does not say whether an appointment comes wrapped. */
const unwrap = (response: Wrapped): GhlEvent => response.appointment ?? response.event ?? response;

/** Ids go into URLs: anything that is not one does not exist. */
function safeId(entity: CrmEntity, id: string): string {
  if (!/^[A-Za-z0-9_-]+$/.test(id)) throw new CrmNotFoundError(entity, id);
  return id;
}

/** A task id is only unique inside its contact, so ours holds both. */
function taskKey(id: string): { contactId: string; taskId: string } {
  const match = /^([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)$/.exec(id);
  if (!match) throw new CrmNotFoundError("task", id);
  return { contactId: match[1]!, taskId: match[2]! };
}

function belongs(target: RecordRef, marks: Record<string, string | boolean | undefined>): boolean {
  if (target.type === "lead") return marks.lead === target.id;
  if (target.type === "deal") return marks.deal === target.id;
  return marks.lead === undefined && marks.deal === undefined && !marks.inbox;
}

function customValue(values: readonly CustomValue[] | undefined, id: string): string {
  const field = values?.find((item) => item.id === id);
  const value = field?.value ?? field?.fieldValue ?? field?.fieldValueString;
  return typeof value === "string" ? value : "";
}

/** Text typed in the app can come back as HTML. */
function plain(body: string | undefined): string {
  const text = body ?? "";
  if (!/^\s*<(?:p|div)[\s>]/i.test(text)) return text;
  return text
    .replace(/<br\s*\/?>|<\/(?:p|div|li)>/gi, "\n")
    .replace(/<[^>]*>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .replace(/\n+$/, "");
}

const iso = (value: string | undefined): string | undefined => (value ? new Date(value).toISOString() : undefined);

const json = (fields: object): string => (Object.keys(fields).length === 0 ? "" : toJson(fields, "The custom fields"));

/** What a create sends: no empty values. */
function filled(body: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(body).flatMap(([key, value]) => {
      if (value === "" || value === null || value === undefined) return [];
      if (key === "customFields") return [[key, (value as { field_value: string }[]).filter((field) => field.field_value !== "")]];
      return [[key, value]];
    }),
  );
}

/** What an update sends: only what differs, custom fields one by one. */
function changes(after: Record<string, unknown>, before: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(after).flatMap(([key, value]) => {
      if (value === undefined || isDeepStrictEqual(value, before[key])) return [];
      if (key !== "customFields") return [[key, value]];
      const old = before[key] as unknown[];
      return [[key, (value as unknown[]).filter((field, index) => !isDeepStrictEqual(field, old[index]))]];
    }),
  );
}

function taskBody(task: New<Task> & { createdAt: string }, anchor: Record<string, string | boolean>): Record<string, unknown> {
  const marks: Record<string, string | boolean> = {
    ...anchor,
    ...(task.priority !== "normal" && { priority: task.priority }),
    ...(task.dueAt === undefined && { nodue: true }),
    created: task.createdAt,
    ...(task.completedAt !== undefined && { done: task.completedAt }),
  };
  return {
    title: task.title,
    body: withMarks(task.description ?? "", marks),
    // A due date is required: without one it gets the creation time, and the mark says so.
    dueDate: task.dueAt ?? task.createdAt,
    completed: task.status === "done",
    assignedTo: task.assigneeId ?? null,
  };
}

function eventBody(item: New<Appointment>): Record<string, unknown> {
  return {
    title: item.title,
    startTime: item.startsAt,
    endTime: item.endsAt,
    appointmentStatus: STATUS[item.status],
    assignedUserId: item.ownerId ?? null,
    address: item.location ?? "",
  };
}
