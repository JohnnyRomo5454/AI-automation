/**
 * Salesforce, with the OAuth client credentials flow. Mapping, setup and what is not confirmed yet:
 * docs/adapters/salesforce.md.
 *
 * Contact, Lead, Opportunity, Task, Event (appointments), Note and User. Written for the standard REST
 * API and tested with simulated responses; its reference pages could not be read while building it, so
 * nothing here is confirmed against them or against a real org yet [VERIFICAR].
 */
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
  type Deal,
  type DealFilter,
  type Lead,
  type LeadFilter,
  type Note,
  type RecordRef,
  type Stage,
  type Task,
  type TaskFilter,
  type TaskPriority,
  type User,
} from "../types.ts";
import { asStored, changed, readCustomFields, readMarks, readObject, readTags, toJson, withMarks } from "./fields.ts";
import { HostedCrm, type HostedCrmOptions, type New } from "./hosted.ts";
import { CrmHttp, type HttpOptions } from "./http.ts";
import { AccessToken, requestToken, type Token } from "./oauth.ts";

export interface SalesforceOptions extends HostedCrmOptions, HttpOptions {
  /** The My Domain address, such as https://acme.my.salesforce.com. */
  instanceUrl: string;
  clientId: string;
  clientSecret: string;
  /** Default "62.0". */
  apiVersion?: string;
  /** Currency of the org. Default "USD". */
  currency?: string;
  /** The org has multiple currencies turned on. */
  multiCurrency?: boolean;
}

/** Custom fields to create in Salesforce. */
export const SALESFORCE_FIELDS = {
  Contact: ["AA_Company__c", "AA_Language__c", "AA_Source__c", "AA_Do_Not_Contact__c", "AA_Tags__c", "AA_Custom_Fields__c"],
  Lead: ["AA_Contact_Id__c", "AA_Lead_Data__c"],
  Opportunity: ["AA_Contact_Id__c", "AA_Lead_Id__c", "AA_Closed_At__c", "AA_Custom_Fields__c"],
} as const;

interface SfRecord {
  Id: string;
  CreatedDate: string;
  LastModifiedDate?: string | null;
  [field: string]: unknown;
}

interface QueryResult {
  records: SfRecord[];
  done: boolean;
  nextRecordsUrl?: string;
}

type SObject = "Contact" | "Lead" | "Opportunity" | "Task" | "Event" | "Note";
type Fields = Record<string, unknown>;

interface SfToken extends Token {
  userId: string;
}

const STAMPS = "Id, CreatedDate, LastModifiedDate";
const SELECT = {
  Contact: `${STAMPS}, FirstName, LastName, Email, Phone, OwnerId, HasOptedOutOfEmail, Account.Name, ${SALESFORCE_FIELDS.Contact.join(", ")}`,
  Lead: `${STAMPS}, OwnerId, IsConverted, ${SALESFORCE_FIELDS.Lead.join(", ")}`,
  Opportunity: `${STAMPS}, Name, StageName, IsClosed, Amount, CloseDate, OwnerId, ${SALESFORCE_FIELDS.Opportunity.join(", ")}, (SELECT ContactId FROM OpportunityContactRoles WHERE IsPrimary = true LIMIT 1)`,
  Task: `${STAMPS}, Subject, Description, Status, Priority, ActivityDate, WhoId, WhatId, OwnerId, CompletedDateTime`,
  Event: `${STAMPS}, Subject, Description, StartDateTime, EndDateTime, Location, WhoId, OwnerId`,
  Note: `${STAMPS}, Body, OwnerId, ParentId`,
} as const;

/** The first three characters of an id say what it is. */
const PREFIX = { contact: "003", lead: "00Q", deal: "006" } as const;
const PRIORITY: Record<TaskPriority, string> = { low: "Low", normal: "Normal", high: "High", urgent: "High" };
const STATUSES: readonly AppointmentStatus[] = ["confirmed", "completed", "no_show", "cancelled"];
/** Also keeps anything else out of a query or an address. */
const ID = /^[A-Za-z0-9]{15}(?:[A-Za-z0-9]{3})?$/;
const EXPECTED_DAYS = 30;
/** Salesforce does not say how long a token lasts: ask again after a while, or when it is refused. */
const TOKEN_MS = 30 * 60_000;

export class SalesforceCrm extends HostedCrm {
  readonly provider = "salesforce";

  readonly #http: CrmHttp;
  readonly #token: AccessToken<SfToken>;
  readonly #version: string;
  readonly #currency: string;
  readonly #multiCurrency: boolean;

  constructor(options: SalesforceOptions) {
    super("salesforce", options);
    const { clientId, clientSecret } = options;
    if (![clientId, clientSecret].every((value) => value.trim())) throw new CrmValidationError("Salesforce needs a consumer key and secret");
    const instance = options.instanceUrl.trim().replace(/\/+$/, "");
    // The secrets are only ever sent to Salesforce.
    if (!/^https:\/\/[a-z0-9-]+(\.[a-z0-9-]+)*\.salesforce\.com$/i.test(instance)) {
      throw new CrmValidationError("SALESFORCE_INSTANCE_URL is your My Domain address, such as https://acme.my.salesforce.com");
    }
    this.#version = options.apiVersion ?? "62.0";
    this.#currency = options.currency ?? "USD";
    this.#multiCurrency = options.multiCurrency ?? false;
    const token = new AccessToken<SfToken>(async () => {
      const form = { grant_type: "client_credentials", client_id: clientId, client_secret: clientSecret };
      const body = await requestToken("salesforce", `${instance}/services/oauth2/token`, form, "the SALESFORCE_ values and the run-as user of the app", options);
      // "id" is an address that ends with the user the app runs as.
      const userId = typeof body.id === "string" ? body.id.slice(body.id.lastIndexOf("/") + 1) : "";
      return { value: body.access_token as string, expiresInMs: TOKEN_MS, userId };
    }, options.clock?.now);
    this.#token = token;
    this.#http = new CrmHttp({
      ...options,
      provider: "salesforce",
      baseUrl: instance,
      auth: { header: async () => ({ Authorization: `Bearer ${(await token.get()).value}` }), expired: () => token.reset() },
      // Salesforce counts requests per day, not per second.
      limit: { max: 25, windowMs: 1000 },
    });
  }

  // --- Contacts

  protected async fetchContact(id: string): Promise<Contact> {
    return this.#contact(await this.#get("Contact", "contact", id));
  }

  protected async insertContact(data: New<Contact>): Promise<Contact> {
    return this.fetchContact(await this.#create("Contact", record(contactProps(data))));
  }

  protected async saveContact(next: Contact, previous: Contact): Promise<Contact> {
    const after = contactProps(next);
    const diff = changed(after, contactProps(previous));
    // First and last name share a rule: they are written together.
    if (diff.FirstName !== undefined || diff.LastName !== undefined) Object.assign(diff, { FirstName: after.FirstName, LastName: after.LastName });
    await this.#update("Contact", next.id, record(diff, { keepEmpty: true }));
    return this.fetchContact(next.id);
  }

  protected async queryContacts({ email, ownerId }: ContactFilter): Promise<Contact[]> {
    if (ownerId !== undefined && !ID.test(ownerId)) return [];
    // Phones are typed in too many shapes to search for: read them all and compare.
    const where = [email !== undefined && `Email = ${quoted(email)}`, ownerId !== undefined && `OwnerId = ${quoted(ownerId)}`];
    return (await this.#select("Contact", where)).map((item) => this.#contact(item));
  }

  #contact(item: SfRecord): Contact {
    const id = item.Id;
    const rawEmail = str(item.Email);
    const rawPhone = str(item.Phone);
    const email = rawEmail === undefined ? undefined : (normalizeEmail(rawEmail) ?? rawEmail.toLowerCase());
    const phone = rawPhone === undefined ? undefined : (normalizePhone(rawPhone, this.phoneOptions) ?? rawPhone);
    const firstName = str(item.FirstName);
    const lastName = str(item.LastName);
    return compact<Contact>({
      id,
      ...stamps(item),
      // Salesforce requires a last name: a contact with only one name keeps it there.
      firstName: firstName ?? lastName ?? "",
      lastName: firstName === undefined ? undefined : lastName,
      email,
      phone,
      asStored: asStored(compact({ email: rawEmail, phone: rawPhone }), { email, phone }),
      company: str(item.AA_Company__c) ?? str((item.Account as { Name?: string } | null | undefined)?.Name),
      language: str(item.AA_Language__c),
      source: str(item.AA_Source__c),
      ownerId: str(item.OwnerId),
      // Somebody who opted out in Salesforce is not contacted, whatever our field says.
      doNotContact: item.AA_Do_Not_Contact__c === "true" || item.HasOptedOutOfEmail === true,
      tags: readTags(str(item.AA_Tags__c)),
      customFields: readCustomFields(str(item.AA_Custom_Fields__c), `AA_Custom_Fields__c of Salesforce contact ${id}`),
    });
  }

  // --- Leads (the Lead object, linked to the contact by AA_Contact_Id__c)

  protected async insertLead(data: New<Lead>): Promise<Lead> {
    const contact = await this.fetchContact(data.contactId);
    const lastName = contact.lastName ?? contact.firstName;
    const id = await this.#create("Lead", {
      ...(contact.lastName !== undefined && { FirstName: contact.firstName }),
      LastName: lastName,
      // Required on a Lead.
      Company: contact.company ?? lastName,
      ...(contact.email !== undefined && { Email: contact.email }),
      ...(contact.phone !== undefined && { Phone: contact.phone }),
      ...(data.ownerId !== undefined && { OwnerId: data.ownerId }),
      AA_Contact_Id__c: data.contactId,
      AA_Lead_Data__c: leadData(data),
    });
    return this.fetchLead(id);
  }

  protected async fetchLead(id: string): Promise<Lead> {
    const lead = this.#lead(await this.#get("Lead", "lead", id));
    // A lead typed into Salesforce is a person who is not a contact yet: not the automation's.
    if (!lead) throw new CrmNotFoundError("lead", id);
    return lead;
  }

  protected async saveLead(next: Lead): Promise<Lead> {
    await this.#update("Lead", next.id, { ...(next.ownerId !== undefined && { OwnerId: next.ownerId }), AA_Lead_Data__c: leadData(next) });
    return this.fetchLead(next.id);
  }

  protected async queryLeads({ contactId }: LeadFilter): Promise<Lead[]> {
    if (contactId !== undefined && !ID.test(contactId)) return [];
    const where = contactId === undefined ? "AA_Contact_Id__c != null" : `AA_Contact_Id__c = ${quoted(contactId)}`;
    return (await this.#select("Lead", [where])).flatMap((item) => this.#lead(item) ?? []);
  }

  #lead(item: SfRecord): Lead | undefined {
    const contactId = str(item.AA_Contact_Id__c);
    if (contactId === undefined) return undefined;
    const data = readObject<Partial<Lead>>(str(item.AA_Lead_Data__c), `AA_Lead_Data__c of Salesforce lead ${item.Id}`);
    return compact<Lead>({
      id: item.Id,
      ...stamps(item),
      contactId,
      status: item.IsConverted === true ? "converted" : (data.status ?? "new"),
      score: data.score,
      message: data.message,
      service: data.service,
      source: data.source,
      ownerId: str(item.OwnerId),
      customFields: data.customFields ?? {},
    });
  }

  // --- Stages and deals (Opportunity)

  protected async fetchStages(): Promise<Stage[]> {
    const found = await this.#query("SELECT Id, MasterLabel, SortOrder, IsClosed, IsWon FROM OpportunityStage WHERE IsActive = true ORDER BY SortOrder");
    return found.map((item) => ({
      // StageName on an opportunity is this label.
      id: str(item.MasterLabel) ?? "",
      name: str(item.MasterLabel) ?? "",
      order: Number(item.SortOrder),
      outcome: item.IsWon === true ? "won" : item.IsClosed === true ? "lost" : "open",
    }));
  }

  protected async fetchDeal(id: string): Promise<Deal> {
    const found = await this.#get("Opportunity", "deal", id);
    const contactId = contactOf(found);
    if (contactId === undefined) throw new CrmValidationError(`Salesforce opportunity ${id} has no primary contact. Add a contact role in Salesforce`);
    return this.#deal(found, contactId, await this.listStages());
  }

  protected async insertDeal(data: New<Deal>): Promise<Deal> {
    const account = (await this.#get("Contact", "contact", data.contactId, "Id, AccountId")).AccountId;
    const expected = new Date(this.now().getTime() + EXPECTED_DAYS * 86_400_000).toISOString();
    const id = await this.#create("Opportunity", {
      Name: data.title,
      StageName: data.stageId,
      Amount: data.amount,
      CloseDate: (data.closedAt ?? expected).slice(0, 10),
      ...(typeof account === "string" && { AccountId: account }),
      ...this.#currencyField(data.currency),
      ...(data.ownerId !== undefined && { OwnerId: data.ownerId }),
      AA_Contact_Id__c: data.contactId,
      ...record(dealProps(data)),
    });
    // So that the contact shows on the opportunity in Salesforce. The deal exists by now and knows its contact:
    // failing here would make the caller create it a second time.
    try {
      await this.#http.post(this.#path("/sobjects/OpportunityContactRole"), { body: { OpportunityId: id, ContactId: data.contactId, IsPrimary: true } });
    } catch (error) {
      this.logger.warn("Salesforce did not add the contact role to the opportunity", { opportunityId: id, error: error instanceof Error ? error.message : String(error) });
    }
    return this.fetchDeal(id);
  }

  protected async saveDeal(next: Deal, previous: Deal): Promise<Deal> {
    await this.#update("Opportunity", next.id, {
      ...(next.title !== previous.title && { Name: next.title }),
      ...(next.stageId !== previous.stageId && { StageName: next.stageId }),
      ...(next.amount !== previous.amount && { Amount: next.amount }),
      ...(next.currency !== previous.currency && this.#currencyField(next.currency)),
      ...(next.ownerId !== previous.ownerId && next.ownerId !== undefined && { OwnerId: next.ownerId }),
      ...(next.closedAt !== previous.closedAt && next.closedAt !== undefined && { CloseDate: next.closedAt.slice(0, 10) }),
      ...record(changed(dealProps(next), dealProps(previous)), { keepEmpty: true }),
    });
    return this.fetchDeal(next.id);
  }

  /** Orgs with one currency have no currency field at all. */
  #currencyField(currency: string): { CurrencyIsoCode?: string } {
    if (this.#multiCurrency) return { CurrencyIsoCode: currency };
    if (currency === this.#currency) return {};
    throw new NotSupportedError("salesforce", `the org uses one currency (${this.#currency}). Turn on multiple currencies and set SALESFORCE_MULTI_CURRENCY=true, or convert the amount first`);
  }

  protected async queryDeals({ contactId }: DealFilter): Promise<Deal[]> {
    if (contactId !== undefined && !ID.test(contactId)) return [];
    const stages = await this.listStages();
    return (await this.#select("Opportunity", [])).flatMap((item) => {
      const owner = contactOf(item);
      // Opportunities without a contact are not the automation's.
      return owner !== undefined && (contactId === undefined || owner === contactId) ? [this.#deal(item, owner, stages)] : [];
    });
  }

  #deal(item: SfRecord, contactId: string, stages: readonly Stage[]): Deal {
    const id = item.Id;
    const stageId = str(item.StageName) ?? "";
    // A stage that is no longer active is not in the list: Salesforce still says whether the deal is closed.
    const closed = (stages.find((stage) => stage.id === stageId)?.outcome ?? "open") !== "open" || item.IsClosed === true;
    const day = str(item.CloseDate);
    return compact<Deal>({
      id,
      ...stamps(item),
      title: str(item.Name) ?? "",
      contactId,
      leadId: str(item.AA_Lead_Id__c),
      stageId,
      amount: Number(item.Amount ?? 0),
      currency: str(item.CurrencyIsoCode) ?? this.#currency,
      ownerId: str(item.OwnerId),
      // Salesforce keeps only the day. The exact time is ours; a deal closed by hand has just the day.
      closedAt: closed ? (str(item.AA_Closed_At__c) ?? (day === undefined ? stamps(item).updatedAt : `${day}T12:00:00.000Z`)) : undefined,
      customFields: readCustomFields(str(item.AA_Custom_Fields__c), `AA_Custom_Fields__c of Salesforce opportunity ${id}`),
    });
  }

  // --- Notes

  protected async insertNote(data: New<Note>): Promise<Note> {
    const marks: Record<string, boolean> = data.authorId === undefined ? { auto: true } : {};
    const id = await this.#create("Note", {
      ParentId: data.target.id,
      Title: data.body.split("\n")[0]!.slice(0, 80) || "Note",
      Body: withMarks(data.body, marks),
      ...(data.authorId !== undefined && { OwnerId: data.authorId }),
    });
    return this.#note(await this.#get("Note", "contact", id), data.target);
  }

  protected async queryNotes(target: RecordRef): Promise<Note[]> {
    if (!ID.test(target.id)) return [];
    return (await this.#select("Note", [`ParentId = ${quoted(target.id)}`])).map((item) => this.#note(item, target));
  }

  #note(item: SfRecord, target: RecordRef): Note {
    const { body, marks } = readMarks(lines(item.Body));
    // Salesforce gives every note an owner; ours without an author say so.
    return compact<Note>({ id: item.Id, ...stamps(item), target: { ...target }, body, authorId: marks.auto ? undefined : str(item.OwnerId) });
  }

  // --- Tasks

  protected async fetchTask(id: string): Promise<Task> {
    return this.#task(await this.#get("Task", "task", id), await this.#tokenUser());
  }

  protected async insertTask(data: New<Task>): Promise<Task> {
    const target = data.target;
    const link = target === undefined ? {} : target.type === "deal" ? { WhatId: target.id } : { WhoId: target.id };
    const id = await this.#create("Task", { ...record(taskProps(data)), ...link, ...(data.assigneeId !== undefined && { OwnerId: data.assigneeId }) });
    return this.fetchTask(id);
  }

  protected async saveTask(next: Task, previous: Task): Promise<Task> {
    await this.#update("Task", next.id, {
      ...record(changed(taskProps(next), taskProps(previous)), { keepEmpty: true }),
      ...(next.assigneeId !== previous.assigneeId && next.assigneeId !== undefined && { OwnerId: next.assigneeId }),
    });
    return this.fetchTask(next.id);
  }

  protected async queryTasks({ target, assigneeId }: TaskFilter): Promise<Task[]> {
    if ((target && !ID.test(target.id)) || (assigneeId !== undefined && !ID.test(assigneeId))) return [];
    const where = target ? [`${target.type === "deal" ? "WhatId" : "WhoId"} = ${quoted(target.id)}`] : [];
    const found = await this.#select("Task", where);
    const me = await this.#tokenUser();
    const tasks = found.map((item) => this.#task(item, me));
    // A contact does not list what belongs to one of its deals.
    return target ? tasks.filter((task) => task.target?.type === target.type && task.target.id === target.id) : tasks;
  }

  #task(item: SfRecord, me: string): Task {
    const { body, marks } = readMarks(lines(item.Description));
    const who = str(item.WhoId);
    const what = str(item.WhatId);
    const target: RecordRef | undefined = what?.startsWith(PREFIX.deal)
      ? { type: "deal", id: what }
      : who !== undefined
        ? { type: who.startsWith(PREFIX.lead) ? "lead" : "contact", id: who }
        : undefined;
    const priority: TaskPriority = item.Priority === "High" ? (marks.priority === "urgent" ? "urgent" : "high") : item.Priority === "Low" ? "low" : "normal";
    const done = item.Status === "Completed";
    const day = str(item.ActivityDate);
    const exact = typeof marks.due === "string" ? marks.due : undefined;
    return compact<Task>({
      id: item.Id,
      ...stamps(item),
      title: str(item.Subject) ?? "",
      description: body || undefined,
      target,
      assigneeId: marks.unassigned && item.OwnerId === me ? undefined : str(item.OwnerId),
      priority,
      status: done ? "done" : "open",
      // Salesforce keeps only the day. The exact time is ours while nobody moved it.
      dueAt: day === undefined ? undefined : exact?.startsWith(day) ? exact : `${day}T12:00:00.000Z`,
      completedAt: done ? (iso(str(item.CompletedDateTime)) ?? stamps(item).updatedAt) : undefined,
    });
  }

  async #tokenUser(): Promise<string> {
    return (await this.#token.get()).userId;
  }

  // --- Appointments (Event)

  protected async fetchAppointment(id: string): Promise<Appointment> {
    const found = await this.#get("Event", "appointment", id);
    const contactId = str(found.WhoId);
    if (contactId === undefined) throw new CrmValidationError(`Salesforce event ${id} has no contact`);
    return this.#appointment(found, contactId);
  }

  protected async insertAppointment(data: New<Appointment>): Promise<Appointment> {
    const id = await this.#create("Event", { ...record(appointmentProps(data, "")), WhoId: data.contactId, ...(data.ownerId !== undefined && { OwnerId: data.ownerId }) });
    return this.fetchAppointment(id);
  }

  protected async saveAppointment(next: Appointment, previous: Appointment): Promise<Appointment> {
    // What a person wrote in the description stays: only our last line is replaced.
    const written = readMarks(lines((await this.#get("Event", "appointment", next.id)).Description)).body;
    await this.#update("Event", next.id, {
      ...record(changed(appointmentProps(next, written), appointmentProps(previous, written)), { keepEmpty: true }),
      ...(next.ownerId !== previous.ownerId && next.ownerId !== undefined && { OwnerId: next.ownerId }),
    });
    return this.fetchAppointment(next.id);
  }

  protected async queryAppointments({ contactId }: AppointmentFilter): Promise<Appointment[]> {
    if (contactId !== undefined && !ID.test(contactId)) return [];
    const where = contactId === undefined ? [] : [`WhoId = ${quoted(contactId)}`];
    return (await this.#select("Event", where)).flatMap((item) => {
      const who = str(item.WhoId);
      // Events of leads, or of nobody, are not appointments.
      return who?.startsWith(PREFIX.contact) ? [this.#appointment(item, who)] : [];
    });
  }

  #appointment(item: SfRecord, contactId: string): Appointment {
    const { marks } = readMarks(lines(item.Description));
    const startsAt = iso(str(item.StartDateTime)) ?? stamps(item).createdAt;
    return compact<Appointment>({
      id: item.Id,
      ...stamps(item),
      contactId,
      ownerId: str(item.OwnerId),
      title: str(item.Subject) ?? "",
      startsAt,
      endsAt: iso(str(item.EndDateTime)) ?? new Date(Date.parse(startsAt) + 30 * 60_000).toISOString(),
      status: STATUSES.find((status) => status === marks.status) ?? "scheduled",
      location: str(item.Location),
      customFields: readCustomFields(typeof marks.fields === "string" ? marks.fields : "", `Description of Salesforce event ${item.Id}`),
    });
  }

  // --- Users

  protected async fetchUsers(): Promise<User[]> {
    const found = await this.#query("SELECT Id, Name, Email, IsActive, Profile.Name FROM User WHERE UserType = 'Standard'");
    return found.map((item) => {
      const email = str(item.Email) ?? "";
      const admin = (item.Profile as { Name?: string } | null | undefined)?.Name === "System Administrator";
      return { id: item.Id, name: str(item.Name) ?? email, email, role: this.roleOf(email, item.Id, admin ? "admin" : "rep"), active: item.IsActive === true };
    });
  }

  // --- Calls

  #path(path: string): string {
    return `/services/data/v${this.#version}${path}`;
  }

  async #query(soql: string): Promise<SfRecord[]> {
    let page = await this.#http.get<QueryResult>(this.#path("/query"), { query: { q: soql } });
    const found = [...page.records];
    while (!page.done && page.nextRecordsUrl !== undefined) {
      page = await this.#http.get<QueryResult>(page.nextRecordsUrl);
      found.push(...page.records);
    }
    return found;
  }

  #select(type: SObject, where: (string | false)[], fields?: string): Promise<SfRecord[]> {
    const select = fields ?? (type === "Opportunity" && this.#multiCurrency ? SELECT[type].replace("Amount,", "Amount, CurrencyIsoCode,") : SELECT[type]);
    const conditions = where.filter(Boolean);
    return this.#query(`SELECT ${select} FROM ${type}${conditions.length > 0 ? ` WHERE ${conditions.join(" AND ")}` : ""} ORDER BY CreatedDate`);
  }

  async #get(type: SObject, entity: CrmEntity, id: string, fields?: string): Promise<SfRecord> {
    const found = ID.test(id) ? (await this.#select(type, [`Id = ${quoted(id)}`], fields))[0] : undefined;
    if (!found) throw new CrmNotFoundError(entity, id);
    return found;
  }

  async #create(type: SObject, fields: Fields): Promise<string> {
    const answer = await this.#http.post<{ id?: string; success?: boolean }>(this.#path(`/sobjects/${type}`), { body: fields });
    if (answer.success !== true || answer.id === undefined) throw new CrmValidationError(`Salesforce did not create the ${type}`);
    return answer.id;
  }

  async #update(type: SObject, id: string, fields: Fields): Promise<void> {
    if (Object.keys(fields).length === 0) return;
    try {
      await this.#http.patch(this.#path(`/sobjects/${type}/${id}`), { body: fields });
    } catch (error) {
      if (error instanceof HttpError && error.status === 404) throw new CrmValidationError(`Salesforce ${type} ${id} no longer exists`);
      throw error;
    }
  }
}

const str = (value: unknown): string | undefined => (typeof value === "string" && value !== "" ? value : undefined);

/** Text areas come back with Windows line breaks. */
const lines = (value: unknown): string => (str(value) ?? "").replace(/\r\n/g, "\n");

/** A SOQL string literal. */
const quoted = (value: string): string => `'${value.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;

const iso = (value: string | undefined): string | undefined => (value === undefined ? undefined : new Date(value).toISOString());

const stamps = (item: SfRecord): { createdAt: string; updatedAt: string } => ({
  createdAt: iso(item.CreatedDate)!,
  updatedAt: iso(item.LastModifiedDate ?? item.CreatedDate)!,
});

function contactOf(item: SfRecord): string | undefined {
  const roles = item.OpportunityContactRoles as { records?: { ContactId?: string }[] } | null | undefined;
  return str(item.AA_Contact_Id__c) ?? str(roles?.records?.[0]?.ContactId);
}

/** Text properties as a record: empty ones are left out, or sent as null to clear them. */
function record(props: Record<string, string>, { keepEmpty = false } = {}): Fields {
  return Object.fromEntries(Object.entries(props).flatMap(([name, value]): [string, string | null][] => (value !== "" ? [[name, value]] : keepEmpty ? [[name, null]] : [])));
}

const json = (fields: object): string => (Object.keys(fields).length === 0 ? "" : toJson(fields, "The custom fields", 32_000));

function contactProps(contact: New<Contact>): Record<string, string> {
  return {
    FirstName: contact.lastName === undefined ? "" : contact.firstName,
    LastName: contact.lastName ?? contact.firstName,
    Email: contact.asStored?.email ?? contact.email ?? "",
    Phone: contact.asStored?.phone ?? contact.phone ?? "",
    ...(contact.ownerId !== undefined && { OwnerId: contact.ownerId }),
    AA_Company__c: contact.company ?? "",
    AA_Language__c: contact.language ?? "",
    AA_Source__c: contact.source ?? "",
    AA_Do_Not_Contact__c: String(contact.doNotContact),
    AA_Tags__c: contact.tags.join("\n"),
    AA_Custom_Fields__c: json(contact.customFields),
  };
}

function leadData(lead: New<Lead>): string {
  const { status, score, message, service, source, customFields } = lead;
  return toJson(compact({ status, score, message, service, source, customFields }), "The lead", 32_000);
}

const dealProps = (deal: New<Deal>): Record<string, string> => ({
  AA_Lead_Id__c: deal.leadId ?? "",
  AA_Closed_At__c: deal.closedAt ?? "",
  AA_Custom_Fields__c: json(deal.customFields),
});

function taskProps(task: New<Task>): Record<string, string> {
  const marks: Record<string, string | boolean> = {
    ...(task.priority === "urgent" && { priority: "urgent" }),
    ...(task.dueAt !== undefined && { due: task.dueAt }),
    ...(task.assigneeId === undefined && { unassigned: true }),
  };
  return {
    Subject: task.title,
    Status: task.status === "done" ? "Completed" : "Not Started",
    Priority: PRIORITY[task.priority],
    ActivityDate: task.dueAt?.slice(0, 10) ?? "",
    Description: withMarks(task.description ?? "", marks),
  };
}

function appointmentProps(item: New<Appointment>, written: string): Record<string, string> {
  const marks: Record<string, string | boolean> = {
    ...(item.status !== "scheduled" && { status: item.status }),
    ...(Object.keys(item.customFields).length > 0 && { fields: toJson(item.customFields, "The custom fields", 30_000) }),
  };
  return {
    Subject: item.title,
    StartDateTime: item.startsAt,
    EndDateTime: item.endsAt,
    Location: item.location ?? "",
    Description: withMarks(written, marks),
  };
}
