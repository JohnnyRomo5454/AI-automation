/**
 * HubSpot CRM, with a private app token. Mapping, setup and what is not confirmed yet: docs/adapters/hubspot.md.
 *
 * Contacts, deals, tasks, notes, meetings (appointments) and owners (users). Leads are kept on their
 * contact, so they work on every HubSpot plan. Built from the public documentation and tested with
 * simulated responses, not against a real account yet [VERIFICAR].
 */
import { HttpError } from "../../utils/retry.ts";
import { normalizeEmail, normalizePhone } from "../normalize.ts";
import { compact } from "../rules.ts";
import {
  CrmNotFoundError,
  CrmValidationError,
  type Appointment,
  type AppointmentFilter,
  type AppointmentStatus,
  type Contact,
  type ContactFilter,
  type CrmEntity,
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
import { asStored, changed, readCustomFields, readLeadList, readMarks, readTags, toJson, withMarks } from "./fields.ts";
import { HostedCrm, type HostedCrmOptions, type New } from "./hosted.ts";
import { CrmHttp, RateLimiter, type HttpOptions, type Request } from "./http.ts";

export interface HubSpotOptions extends HostedCrmOptions, HttpOptions {
  accessToken: string;
  /** Deal pipeline the automation works on. Default "default". */
  pipelineId?: string;
  /** Currency of the account. Another one needs multiple currencies turned on in HubSpot. Default "USD". */
  currency?: string;
  /** Requests per 10 seconds: 100 on Free and Starter, 190 on Professional and Enterprise. */
  requestsPer10Seconds?: number;
}

interface HsObject {
  id: string;
  properties: Record<string, string | null | undefined>;
  createdAt: string;
  updatedAt: string;
  associations?: Record<string, { results: { id: string }[] } | undefined>;
}

interface Page<T> {
  results: T[];
  paging?: { next?: { after: string } };
}

type ObjectType = "contacts" | "deals" | "notes" | "tasks" | "meetings";
type Properties = Record<string, string>;

const CONTACT = ["firstname", "lastname", "email", "phone", "company", "hubspot_owner_id", "hs_email_optout", "aa_source", "aa_language", "aa_do_not_contact", "aa_tags", "aa_custom_fields"];
const DEAL = ["dealname", "dealstage", "pipeline", "amount", "closedate", "hubspot_owner_id", "deal_currency_code", "aa_lead_id", "aa_custom_fields"];
const NOTE = ["hs_note_body", "hs_timestamp", "hubspot_owner_id"];
const TASK = ["hs_task_subject", "hs_task_body", "hs_task_status", "hs_task_priority", "hs_timestamp", "hs_task_completion_date", "hubspot_owner_id"];
const MEETING = ["hs_meeting_title", "hs_meeting_start_time", "hs_meeting_end_time", "hs_meeting_location", "hs_meeting_outcome", "hs_internal_meeting_notes", "hs_timestamp", "hubspot_owner_id"];

/** HUBSPOT_DEFINED association type ids, from the associations guide. */
const LINK = {
  dealToContact: 3,
  noteToContact: 202,
  noteToDeal: 214,
  taskToContact: 204,
  taskToDeal: 216,
  meetingToContact: 200,
} as const;

const PRIORITY: Record<TaskPriority, string> = { low: "LOW", normal: "MEDIUM", high: "HIGH", urgent: "HIGH" };

const OUTCOME: Record<AppointmentStatus, string> = {
  scheduled: "SCHEDULED",
  confirmed: "SCHEDULED",
  completed: "COMPLETED",
  no_show: "NO_SHOW",
  cancelled: "CANCELED",
};

export class HubSpotCrm extends HostedCrm {
  readonly provider = "hubspot";

  readonly #http: CrmHttp;
  /** Search has its own, lower limit: five requests a second. */
  readonly #search: RateLimiter;
  readonly #pipelineId: string;
  readonly #currency: string;

  constructor(options: HubSpotOptions) {
    super("hubspot", options);
    if (!options.accessToken.trim()) throw new CrmValidationError("HubSpot needs a private app access token");
    this.#pipelineId = options.pipelineId ?? "default";
    this.#currency = options.currency ?? "USD";
    this.#search = new RateLimiter(5, 1000, options.clock);
    this.#http = new CrmHttp({
      ...options,
      provider: "hubspot",
      baseUrl: "https://api.hubapi.com",
      headers: { Authorization: `Bearer ${options.accessToken}` },
      limit: { max: options.requestsPer10Seconds ?? 100, windowMs: 10_000 },
    });
  }

  // --- Contacts

  protected async fetchContact(id: string): Promise<Contact> {
    return this.#contact(await this.#read("contacts", "contact", id, CONTACT));
  }

  protected async insertContact(data: New<Contact>): Promise<Contact> {
    const { id } = await this.#create("contacts", filled(contactProperties(data)));
    return this.fetchContact(id);
  }

  protected async saveContact(next: Contact, previous: Contact): Promise<Contact> {
    await this.#write("contacts", next.id, changed(contactProperties(next), contactProperties(previous)));
    return this.fetchContact(next.id);
  }

  protected async queryContacts({ email, phone }: ContactFilter): Promise<Contact[]> {
    if (email !== undefined) {
      // Reading by email sees a contact at once; search can take a few seconds to index it.
      const found = await orNull(this.#http.get<HsObject>(`/crm/v3/objects/contacts/${encodeURIComponent(email)}`, { query: { idProperty: "email", properties: CONTACT.join(",") } }));
      return found ? [this.#contact(found)] : [];
    }
    const found = phone === undefined ? await this.#all("contacts", CONTACT) : await this.#searchPhone(phone);
    return found.map((item) => this.#contact(item));
  }

  /** Numbers typed by hand come in many shapes: ask for the usual ones and compare them afterwards. */
  async #searchPhone(phone: string): Promise<HsObject[]> {
    const code = this.phoneOptions.countryCode ?? "1";
    const national = phone.startsWith(`+${code}`) ? phone.slice(code.length + 1) : phone;
    const values: [string, string][] = [["phone", phone], ["phone", national], ["hs_searchable_calculated_phone_number", national]];
    const found: HsObject[] = [];
    let after: string | undefined;
    do {
      const page = await this.#http.post<Page<HsObject>>("/crm/v3/objects/contacts/search", {
        readOnly: true,
        limiter: this.#search,
        body: {
          filterGroups: values.map(([propertyName, value]) => ({ filters: [{ propertyName, operator: "EQ", value }] })),
          properties: CONTACT,
          limit: 200,
          ...(after !== undefined && { after }),
        },
      });
      found.push(...page.results);
      after = page.paging?.next?.after;
    } while (after !== undefined);
    return found;
  }

  #contact({ id, properties: p, createdAt, updatedAt }: HsObject): Contact {
    const email = p.email ? (normalizeEmail(p.email) ?? p.email.toLowerCase()) : undefined;
    const phone = p.phone ? (normalizePhone(p.phone, this.phoneOptions) ?? p.phone) : undefined;
    return compact<Contact>({
      id,
      createdAt: iso(createdAt)!,
      updatedAt: iso(updatedAt)!,
      firstName: p.firstname ?? "",
      lastName: p.lastname || undefined,
      email,
      phone,
      asStored: asStored({ ...(p.email && { email: p.email }), ...(p.phone && { phone: p.phone }) }, { email, phone }),
      company: p.company || undefined,
      language: p.aa_language || undefined,
      source: p.aa_source || undefined,
      ownerId: p.hubspot_owner_id || undefined,
      // Somebody who unsubscribed in HubSpot is not contacted, whatever our field says.
      doNotContact: p.aa_do_not_contact === "true" || p.hs_email_optout === "true",
      tags: readTags(p.aa_tags),
      customFields: readCustomFields(p.aa_custom_fields, `aa_custom_fields of HubSpot contact ${id}`),
    });
  }

  // --- Leads

  protected async readLeads(contactId: string): Promise<Lead[]> {
    const contact = await this.#read("contacts", "contact", contactId, ["aa_leads"]);
    return readLeadList(contact.properties.aa_leads, `aa_leads of HubSpot contact ${contactId}`);
  }

  protected async writeLeads(contactId: string, leads: Lead[]): Promise<void> {
    await this.#write("contacts", contactId, { aa_leads: toJson(leads, "The lead history of this contact") });
  }

  protected async readAllLeads(): Promise<Lead[]> {
    const contacts = await this.#all("contacts", ["aa_leads"]);
    return contacts.flatMap((item) => readLeadList(item.properties.aa_leads, `aa_leads of HubSpot contact ${item.id}`));
  }

  // --- Stages and deals

  protected async fetchStages(): Promise<Stage[]> {
    interface Pipeline {
      id: string;
      label: string;
      stages: { id: string; label: string; displayOrder: number; metadata?: { isClosed?: string; probability?: string } }[];
    }
    const { results } = await this.#http.get<{ results: Pipeline[] }>("/crm/v3/pipelines/deals");
    const pipeline = results.find((item) => item.id === this.#pipelineId);
    if (!pipeline) {
      const known = results.map((item) => `${item.id} (${item.label})`).join(", ");
      throw new CrmValidationError(`HubSpot has no deal pipeline "${this.#pipelineId}". Set HUBSPOT_PIPELINE_ID to one of: ${known}`);
    }
    return pipeline.stages.map(({ id, label, displayOrder, metadata }) => {
      const probability = Number(metadata?.probability ?? Number.NaN);
      const closed = metadata?.isClosed;
      const outcome = closed === "false" ? "open" : probability >= 1 ? "won" : closed === "true" || probability === 0 ? "lost" : "open";
      return { id, name: label, order: displayOrder, outcome };
    });
  }

  protected async fetchDeal(id: string): Promise<Deal> {
    const found = await this.#read("deals", "deal", id, DEAL, "contacts");
    if (found.properties.pipeline !== this.#pipelineId) throw new CrmNotFoundError("deal", id);
    const contactId = linked(found, "contacts");
    if (contactId === undefined) throw new CrmValidationError(`HubSpot deal ${id} has no contact. Associate one in HubSpot`);
    return this.#deal(found, contactId, await this.listStages());
  }

  protected async insertDeal(data: New<Deal>): Promise<Deal> {
    const { id } = await this.#create("deals", filled(this.#dealProperties(data)), [[data.contactId, LINK.dealToContact]]);
    return this.fetchDeal(id);
  }

  protected async saveDeal(next: Deal, previous: Deal): Promise<Deal> {
    await this.#write("deals", next.id, changed(this.#dealProperties(next), this.#dealProperties(previous)));
    return this.fetchDeal(next.id);
  }

  protected async queryDeals({ contactId }: DealFilter): Promise<Deal[]> {
    const stages = await this.listStages();
    const found =
      contactId === undefined
        ? await this.#all("deals", DEAL, "contacts")
        : await this.#batch("deals", await this.#linkedIds("contacts", contactId, "deals"), DEAL);
    return found.flatMap((item) => {
      const owner = contactId ?? linked(item, "contacts");
      // Deals of other pipelines, or without a contact, are not the automation's.
      return item.properties.pipeline === this.#pipelineId && owner !== undefined ? [this.#deal(item, owner, stages)] : [];
    });
  }

  #deal({ id, properties: p, createdAt, updatedAt }: HsObject, contactId: string, stages: readonly Stage[]): Deal {
    const stageId = p.dealstage ?? "";
    const closed = stages.find((stage) => stage.id === stageId)?.outcome !== "open";
    return compact<Deal>({
      id,
      createdAt: iso(createdAt)!,
      updatedAt: iso(updatedAt)!,
      title: p.dealname ?? "",
      contactId,
      leadId: p.aa_lead_id || undefined,
      stageId,
      amount: Number(p.amount || 0),
      currency: p.deal_currency_code || this.#currency,
      ownerId: p.hubspot_owner_id || undefined,
      // HubSpot also uses this date as the expected one while the deal is open.
      closedAt: closed ? iso(p.closedate) : undefined,
      customFields: readCustomFields(p.aa_custom_fields, `aa_custom_fields of HubSpot deal ${id}`),
    });
  }

  #dealProperties(deal: New<Deal>): Properties {
    return {
      dealname: deal.title,
      dealstage: deal.stageId,
      pipeline: this.#pipelineId,
      amount: String(deal.amount),
      closedate: deal.closedAt ?? "",
      hubspot_owner_id: deal.ownerId ?? "",
      deal_currency_code: deal.currency === this.#currency ? "" : deal.currency,
      aa_lead_id: deal.leadId ?? "",
      aa_custom_fields: json(deal.customFields),
    };
  }

  // --- Notes

  protected async insertNote(data: New<Note>): Promise<Note> {
    const { id: recordId, type } = this.#anchor(data.target);
    const marks: Record<string, string> = data.target.type === "lead" ? { lead: data.target.id } : {};
    const created = await this.#create(
      "notes",
      filled({ hs_note_body: toHtml(withMarks(data.body, marks)), hs_timestamp: this.now().toISOString(), hubspot_owner_id: data.authorId ?? "" }),
      [[recordId, type === "deals" ? LINK.noteToDeal : LINK.noteToContact]],
    );
    return { ...data, id: created.id, createdAt: iso(created.createdAt)!, updatedAt: iso(created.updatedAt)! };
  }

  protected async queryNotes(target: RecordRef): Promise<Note[]> {
    const { id: recordId, type } = this.#anchor(target);
    const found = await this.#batch("notes", await this.#linkedIds(type, recordId, "notes"), NOTE);
    return found.flatMap(({ id, properties: p, createdAt, updatedAt }) => {
      const { body, marks } = readMarks(fromHtml(p.hs_note_body));
      if (!belongs(target, marks.lead)) return [];
      return [compact<Note>({ id, createdAt: iso(createdAt)!, updatedAt: iso(updatedAt)!, target: { ...target }, body, authorId: p.hubspot_owner_id || undefined })];
    });
  }

  /** The HubSpot record a note or task hangs from: a lead lives in its contact. */
  #anchor(target: RecordRef): { id: string; type: "contacts" | "deals" } {
    if (target.type === "deal") return { id: target.id, type: "deals" };
    return { id: target.type === "lead" ? this.contactOfLead(target.id) : target.id, type: "contacts" };
  }

  // --- Tasks

  protected async fetchTask(id: string): Promise<Task> {
    return this.#task(await this.#read("tasks", "task", id, TASK, "contacts,deals"));
  }

  protected async insertTask(data: New<Task>): Promise<Task> {
    const links: [string, number][] = [];
    if (data.target) {
      const { id, type } = this.#anchor(data.target);
      links.push([id, type === "deals" ? LINK.taskToDeal : LINK.taskToContact]);
    }
    const properties = taskProperties({ ...data, createdAt: this.now().toISOString() });
    const { id } = await this.#create("tasks", filled(properties), links);
    return this.fetchTask(id);
  }

  protected async saveTask(next: Task, previous: Task): Promise<Task> {
    await this.#write("tasks", next.id, changed(taskProperties(next), taskProperties(previous)));
    return this.fetchTask(next.id);
  }

  protected async queryTasks({ target }: TaskFilter): Promise<Task[]> {
    if (!target) return (await this.#all("tasks", TASK, "contacts,deals")).map((item) => this.#task(item));
    const { id, type } = this.#anchor(target);
    const found = await this.#batch("tasks", await this.#linkedIds(type, id, "tasks"), TASK);
    return found.flatMap((item) => (belongs(target, readMarks(fromHtml(item.properties.hs_task_body)).marks.lead) ? [this.#task(item, target)] : []));
  }

  /** `target` is known when the task was found through it. */
  #task(item: HsObject, target?: RecordRef): Task {
    const { id, properties: p, createdAt, updatedAt } = item;
    const { body, marks } = readMarks(fromHtml(p.hs_task_body));
    const done = p.hs_task_status === "COMPLETED";
    const deal = linked(item, "deals");
    const contact = linked(item, "contacts");
    const own: RecordRef | undefined =
      typeof marks.lead === "string"
        ? { type: "lead", id: marks.lead }
        : deal !== undefined
          ? { type: "deal", id: deal }
          : contact !== undefined
            ? { type: "contact", id: contact }
            : undefined;
    const priority: TaskPriority = p.hs_task_priority === "HIGH" ? (marks.priority === "urgent" ? "urgent" : "high") : p.hs_task_priority === "LOW" ? "low" : "normal";
    return compact<Task>({
      id,
      createdAt: iso(createdAt)!,
      updatedAt: iso(updatedAt)!,
      title: p.hs_task_subject ?? "",
      description: body || undefined,
      target: target ? { ...target } : own,
      assigneeId: p.hubspot_owner_id || undefined,
      priority,
      status: done ? "done" : "open",
      dueAt: marks.nodue ? undefined : iso(p.hs_timestamp),
      completedAt: done ? iso(p.hs_task_completion_date || updatedAt) : undefined,
    });
  }

  // --- Appointments (HubSpot meetings)

  protected async fetchAppointment(id: string): Promise<Appointment> {
    const found = await this.#read("meetings", "appointment", id, MEETING, "contacts");
    const contactId = linked(found, "contacts");
    if (contactId === undefined) throw new CrmValidationError(`HubSpot meeting ${id} has no contact`);
    return this.#appointment(found, contactId);
  }

  protected async insertAppointment(data: New<Appointment>): Promise<Appointment> {
    const { id } = await this.#create("meetings", filled(appointmentProperties(data, "")), [[data.contactId, LINK.meetingToContact]]);
    return this.fetchAppointment(id);
  }

  protected async saveAppointment(next: Appointment, previous: Appointment): Promise<Appointment> {
    // What a person wrote in the internal notes stays: only our last line is replaced.
    const current = await this.#read("meetings", "appointment", next.id, MEETING);
    const written = readMarks(fromHtml(current.properties.hs_internal_meeting_notes)).body;
    await this.#write("meetings", next.id, changed(appointmentProperties(next, written), appointmentProperties(previous, written)));
    return this.fetchAppointment(next.id);
  }

  protected async queryAppointments({ contactId }: AppointmentFilter): Promise<Appointment[]> {
    const found =
      contactId === undefined
        ? await this.#all("meetings", MEETING, "contacts")
        : await this.#batch("meetings", await this.#linkedIds("contacts", contactId, "meetings"), MEETING);
    return found.flatMap((item) => {
      const owner = contactId ?? linked(item, "contacts");
      return owner === undefined ? [] : [this.#appointment(item, owner)];
    });
  }

  #appointment({ id, properties: p, createdAt, updatedAt }: HsObject, contactId: string): Appointment {
    const { marks } = readMarks(fromHtml(p.hs_internal_meeting_notes));
    const startsAt = iso(p.hs_meeting_start_time || p.hs_timestamp || createdAt)!;
    const status: AppointmentStatus =
      p.hs_meeting_outcome === "CANCELED"
        ? "cancelled"
        : p.hs_meeting_outcome === "NO_SHOW"
          ? "no_show"
          : p.hs_meeting_outcome === "COMPLETED"
            ? "completed"
            : marks.confirmed
              ? "confirmed"
              : "scheduled";
    return compact<Appointment>({
      id,
      createdAt: iso(createdAt)!,
      updatedAt: iso(updatedAt)!,
      contactId,
      ownerId: p.hubspot_owner_id || undefined,
      title: p.hs_meeting_title ?? "",
      startsAt,
      // A meeting logged without an end counts as half an hour.
      endsAt: iso(p.hs_meeting_end_time) ?? new Date(Date.parse(startsAt) + 30 * 60_000).toISOString(),
      status,
      location: p.hs_meeting_location || undefined,
      customFields: readCustomFields(typeof marks.fields === "string" ? marks.fields : "", `Internal notes of HubSpot meeting ${id}`),
    });
  }

  // --- Users (HubSpot owners)

  protected async fetchUsers(): Promise<User[]> {
    interface Owner {
      id: string;
      email: string;
      firstName?: string;
      lastName?: string;
      archived?: boolean;
    }
    const users: User[] = [];
    for (const archived of [false, true]) {
      let after: string | undefined;
      do {
        const page = await this.#http.get<Page<Owner>>("/crm/v3/owners", { query: { limit: 100, archived, after } });
        for (const { id, email, firstName, lastName } of page.results) {
          users.push({ id, email, name: [firstName, lastName].filter(Boolean).join(" ") || email, role: this.roleOf(email, id), active: !archived });
        }
        after = page.paging?.next?.after;
      } while (after !== undefined);
    }
    return users;
  }

  // --- Calls

  /** HubSpot ids are numbers: anything else does not exist, and is not put in a URL. */
  async #read(type: ObjectType, entity: CrmEntity, id: string, properties: readonly string[], associations?: string): Promise<HsObject> {
    if (!/^\d+$/.test(id)) throw new CrmNotFoundError(entity, id);
    const found = await orNull(
      this.#http.get<HsObject>(`/crm/v3/objects/${type}/${id}`, { query: { properties: properties.join(","), ...(associations !== undefined && { associations }) } }),
    );
    if (!found) throw new CrmNotFoundError(entity, id);
    return found;
  }

  #create(type: ObjectType, properties: Properties, links: [string, number][] = []): Promise<HsObject> {
    const associations = links.map(([id, associationTypeId]) => ({ to: { id }, types: [{ associationCategory: "HUBSPOT_DEFINED", associationTypeId }] }));
    return this.#http.post<HsObject>(`/crm/v3/objects/${type}`, { body: { properties, ...(associations.length > 0 && { associations }) } });
  }

  async #write(type: ObjectType, id: string, properties: Properties): Promise<void> {
    if (Object.keys(properties).length === 0) return;
    await this.#http.patch(`/crm/v3/objects/${type}/${id}`, { body: { properties } });
  }

  /** Every record of a type, page by page. */
  async #all(type: ObjectType, properties: readonly string[], associations?: string): Promise<HsObject[]> {
    const found: HsObject[] = [];
    let after: string | undefined;
    do {
      const request: Request = { query: { limit: 100, properties: properties.join(","), after, ...(associations !== undefined && { associations }) } };
      const page = await this.#http.get<Page<HsObject>>(`/crm/v3/objects/${type}`, request);
      found.push(...page.results);
      after = page.paging?.next?.after;
    } while (after !== undefined);
    return found;
  }

  async #linkedIds(from: "contacts" | "deals", id: string, to: ObjectType): Promise<string[]> {
    if (!/^\d+$/.test(id)) return [];
    const ids: string[] = [];
    let after: string | undefined;
    do {
      const page = await this.#http.get<Page<{ toObjectId: number | string }>>(`/crm/v4/objects/${from}/${id}/associations/${to}`, { query: { limit: 500, after } });
      ids.push(...page.results.map((item) => String(item.toObjectId)));
      after = page.paging?.next?.after;
    } while (after !== undefined);
    return ids;
  }

  async #batch(type: ObjectType, ids: readonly string[], properties: readonly string[]): Promise<HsObject[]> {
    const found: HsObject[] = [];
    for (let start = 0; start < ids.length; start += 100) {
      const { results } = await this.#http.post<Page<HsObject>>(`/crm/v3/objects/${type}/batch/read`, {
        readOnly: true,
        body: { properties, inputs: ids.slice(start, start + 100).map((id) => ({ id })) },
      });
      found.push(...results);
    }
    return found;
  }
}

async function orNull<T>(work: Promise<T>): Promise<T | undefined> {
  try {
    return await work;
  } catch (error) {
    if (error instanceof HttpError && error.status === 404) return undefined;
    throw error;
  }
}

const linked = (item: HsObject, type: string): string | undefined => item.associations?.[type]?.results[0]?.id;

/** A contact does not list what belongs to one of its leads; a lead lists only its own. */
function belongs(target: RecordRef, lead: string | boolean | undefined): boolean {
  return target.type === "deal" || (target.type === "lead" ? lead === target.id : lead === undefined);
}

const iso = (value: string | null | undefined): string | undefined => (value ? new Date(value).toISOString() : undefined);

const filled = (properties: Properties): Properties => Object.fromEntries(Object.entries(properties).filter(([, value]) => value !== ""));

const json = (fields: object): string => (Object.keys(fields).length === 0 ? "" : toJson(fields, "The custom fields"));

function contactProperties(contact: New<Contact>): Properties {
  return {
    firstname: contact.firstName,
    lastname: contact.lastName ?? "",
    email: contact.asStored?.email ?? contact.email ?? "",
    phone: contact.asStored?.phone ?? contact.phone ?? "",
    company: contact.company ?? "",
    hubspot_owner_id: contact.ownerId ?? "",
    aa_source: contact.source ?? "",
    aa_language: contact.language ?? "",
    aa_do_not_contact: String(contact.doNotContact),
    aa_tags: contact.tags.join("\n"),
    aa_custom_fields: json(contact.customFields),
  };
}

function taskProperties(task: New<Task> & { createdAt: string }): Properties {
  const marks: Record<string, string | boolean> = {
    ...(task.target?.type === "lead" && { lead: task.target.id }),
    ...(task.priority === "urgent" && { priority: "urgent" }),
    ...(task.dueAt === undefined && { nodue: true }),
  };
  return {
    hs_task_subject: task.title,
    hs_task_body: toHtml(withMarks(task.description ?? "", marks)),
    hs_task_status: task.status === "done" ? "COMPLETED" : "NOT_STARTED",
    hs_task_priority: PRIORITY[task.priority],
    // HubSpot requires a due date: without one it gets the creation time, and the mark says so.
    hs_timestamp: task.dueAt ?? task.createdAt,
    hubspot_owner_id: task.assigneeId ?? "",
  };
}

function appointmentProperties(item: New<Appointment>, written: string): Properties {
  const marks: Record<string, string | boolean> = {
    ...(item.status === "confirmed" && { confirmed: true }),
    ...(Object.keys(item.customFields).length > 0 && { fields: toJson(item.customFields, "The custom fields") }),
  };
  return {
    hs_timestamp: item.startsAt,
    hs_meeting_title: item.title,
    hs_meeting_start_time: item.startsAt,
    hs_meeting_end_time: item.endsAt,
    hs_meeting_location: item.location ?? "",
    hs_meeting_outcome: OUTCOME[item.status],
    hubspot_owner_id: item.ownerId ?? "",
    hs_internal_meeting_notes: toHtml(withMarks(written, marks)),
  };
}

/** HubSpot keeps note and task bodies as HTML. */
export function toHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\r?\n/g, "<br>");
}

const ENTITIES: Record<string, string> = { lt: "<", gt: ">", quot: '"', "#39": "'", "#x27": "'", nbsp: " ", amp: "&" };

export function fromHtml(html: string | null | undefined): string {
  return (html ?? "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(?:p|div|li)>/gi, "\n")
    .replace(/<[^>]*>/g, "")
    .replace(/&(lt|gt|quot|#39|#x27|nbsp|amp);/g, (_, name: string) => ENTITIES[name]!)
    .replace(/\n+$/, "");
}
