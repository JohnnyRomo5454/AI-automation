/**
 * Zoho CRM, with a Self Client and its refresh token. Mapping, setup and what is not confirmed yet:
 * docs/adapters/zoho.md.
 *
 * Contacts, Leads, Deals, Notes, Tasks, Events (appointments) and users. Built from the public
 * documentation (API v8) and tested with simulated responses, not against a real account yet [VERIFICAR].
 */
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
import { CrmHttp, type HttpOptions, type Request } from "./http.ts";
import { AccessToken, requestToken, type Token } from "./oauth.ts";

export interface ZohoOptions extends HostedCrmOptions, HttpOptions {
  clientId: string;
  clientSecret: string;
  refreshToken: string;
  /** The sign-in address of the account's data center. Default "https://accounts.zoho.com" (US). */
  accountsUrl?: string;
  /** Deals layout whose pipeline is used. Default the first one. */
  layoutId?: string;
  /** Name of the pipeline. Default the one Zoho marks as default. */
  pipeline?: string;
  /** Currency of the account. Another one needs multiple currencies turned on in Zoho. Default "USD". */
  currency?: string;
}

/** Custom fields to create in Zoho, by API name. */
export const ZOHO_FIELDS = {
  Contacts: ["AA_Company", "AA_Language", "AA_Source", "AA_Do_Not_Contact", "AA_Tags", "AA_Custom_Fields"],
  Leads: ["AA_Contact_Id", "AA_Lead_Data"],
  Deals: ["AA_Lead_Id", "AA_Custom_Fields", "AA_Closed_At"],
} as const;

/** A large multi-line field of Zoho. */
const MAX_TEXT = 32_000;

type Module = "Contacts" | "Leads" | "Deals" | "Tasks" | "Events";

interface Lookup {
  id: string;
  name?: string;
}

interface ZohoRecord {
  id: string;
  Created_Time: string;
  Modified_Time?: string | null;
  Owner?: Lookup | null;
  [field: string]: unknown;
}

interface Page<T> {
  data?: T[];
  info?: { more_records?: boolean; next_page_token?: string | null };
}

interface Result {
  data?: { code: string; message?: string; details?: { id?: string; api_name?: string } }[];
}

interface ZohoToken extends Token {
  apiDomain: string;
}

type Fields = Record<string, unknown>;

const STAMPS = ["Owner", "Created_Time", "Modified_Time"];
const FIELDS: Record<Module, string[]> = {
  Contacts: ["First_Name", "Last_Name", "Email", "Phone", "Account_Name", "Email_Opt_Out", ...ZOHO_FIELDS.Contacts, ...STAMPS],
  Leads: [...ZOHO_FIELDS.Leads, ...STAMPS],
  Deals: ["Deal_Name", "Stage", "Pipeline", "Amount", "Currency", "Contact_Name", "Closing_Date", ...ZOHO_FIELDS.Deals, ...STAMPS],
  Tasks: ["Subject", "Due_Date", "Status", "Priority", "Description", "Who_Id", "What_Id", "Closed_Time", ...STAMPS],
  Events: ["Event_Title", "Start_DateTime", "End_DateTime", "Venue", "Description", "Who_Id", ...STAMPS],
};

const PRIORITY: Record<TaskPriority, string> = { low: "Low", normal: "Normal", high: "High", urgent: "Highest" };
const STATUSES: readonly AppointmentStatus[] = ["confirmed", "completed", "no_show", "cancelled"];
const DIGITS = /^\d+$/;
/** An open deal needs an expected closing date in Zoho's standard layout. */
const EXPECTED_DAYS = 30;

export class ZohoCrm extends HostedCrm {
  readonly provider = "zoho";

  readonly #http: CrmHttp;
  readonly #currency: string;
  readonly #layoutId: string | undefined;
  readonly #wantedPipeline: string | undefined;
  #pipeline: string | undefined;
  #me: Promise<string> | undefined;

  constructor(options: ZohoOptions) {
    super("zoho", options);
    const { clientId, clientSecret, refreshToken } = options;
    if (![clientId, clientSecret, refreshToken].every((value) => value.trim())) {
      throw new CrmValidationError("Zoho needs a client id, a client secret and a refresh token");
    }
    const accounts = (options.accountsUrl ?? "https://accounts.zoho.com").replace(/\/+$/, "");
    // The secrets are only ever sent to Zoho.
    if (!/^https:\/\/accounts\.(zoho\.(com|eu|in|jp|sa|com\.au|com\.cn)|zohocloud\.ca)$/.test(accounts)) {
      throw new CrmValidationError("ZOHO_ACCOUNTS_URL is the sign-in address of your data center, such as https://accounts.zoho.eu");
    }
    this.#currency = options.currency ?? "USD";
    this.#layoutId = options.layoutId;
    this.#wantedPipeline = options.pipeline;
    const token = new AccessToken<ZohoToken>(async () => {
      const form = { grant_type: "refresh_token", refresh_token: refreshToken, client_id: clientId, client_secret: clientSecret };
      const body = await requestToken("zoho", `${accounts}/oauth/v2/token`, form, "the ZOHO_ values and ZOHO_ACCOUNTS_URL", options);
      const apiDomain = typeof body.api_domain === "string" ? body.api_domain : "";
      if (!/^https:\/\/([a-z]+\.)?(zohoapis\.[a-z.]+|zohocloud\.ca)$/.test(apiDomain)) throw new CrmValidationError("Zoho did not say where the account lives");
      return { value: body.access_token as string, expiresInMs: Number(body.expires_in ?? 3600) * 1000, apiDomain };
    }, options.clock?.now);
    this.#http = new CrmHttp({
      ...options,
      provider: "zoho",
      baseUrl: async () => `${(await token.get()).apiDomain}/crm/v8`,
      auth: { header: async () => ({ Authorization: `Zoho-oauthtoken ${(await token.get()).value}` }), expired: () => token.reset() },
      // Zoho limits calls at the same time (5 to 25 by plan) and daily credits, not calls per second.
      limit: { max: 10, windowMs: 1000 },
    });
  }

  // --- Contacts

  protected async fetchContact(id: string): Promise<Contact> {
    return this.#contact(await this.#get("Contacts", "contact", id));
  }

  protected async insertContact(data: New<Contact>): Promise<Contact> {
    const id = await this.#create("Contacts", withOwner(record(contactProps(data))));
    return this.fetchContact(id);
  }

  protected async saveContact(next: Contact, previous: Contact): Promise<Contact> {
    const diff = changed(contactProps(next), contactProps(previous));
    // First and last name share a rule: they are written together.
    if (diff.First_Name !== undefined || diff.Last_Name !== undefined) {
      Object.assign(diff, { First_Name: contactProps(next).First_Name, Last_Name: contactProps(next).Last_Name });
    }
    await this.#update("Contacts", next.id, withOwner(record(diff, { keepEmpty: true })));
    return this.fetchContact(next.id);
  }

  protected async queryContacts({ email }: ContactFilter): Promise<Contact[]> {
    if (email === undefined) {
      // Phones are typed in too many shapes to search for: read them all and compare.
      return (await this.#all("Contacts")).map((item) => this.#contact(item));
    }
    const found = await this.#pages("/Contacts/search", { email });
    // Search takes a while to index: the newest contacts are also read directly.
    const newest = await this.#http.get<Page<ZohoRecord>>("/Contacts", {
      query: { fields: FIELDS.Contacts.join(","), sort_by: "Created_Time", sort_order: "desc", per_page: 200 },
    });
    const byId = new Map([...(newest.data ?? []), ...found].map((item) => [item.id, item]));
    return [...byId.values()].map((item) => this.#contact(item));
  }

  #contact(item: ZohoRecord): Contact {
    const id = item.id;
    const rawEmail = str(item.Email);
    const rawPhone = str(item.Phone);
    const email = rawEmail === undefined ? undefined : (normalizeEmail(rawEmail) ?? rawEmail.toLowerCase());
    const phone = rawPhone === undefined ? undefined : (normalizePhone(rawPhone, this.phoneOptions) ?? rawPhone);
    const firstName = str(item.First_Name);
    const lastName = str(item.Last_Name);
    return compact<Contact>({
      id,
      ...stamps(item),
      // Zoho requires a last name: a contact with only one name keeps it there.
      firstName: firstName ?? lastName ?? "",
      lastName: firstName === undefined ? undefined : lastName,
      email,
      phone,
      asStored: asStored(compact({ email: rawEmail, phone: rawPhone }), { email, phone }),
      company: str(item.AA_Company) ?? lookup(item.Account_Name)?.name,
      language: str(item.AA_Language),
      source: str(item.AA_Source),
      ownerId: item.Owner?.id,
      // Somebody who opted out in Zoho is not contacted, whatever our field says.
      doNotContact: item.AA_Do_Not_Contact === "true" || item.Email_Opt_Out === true,
      tags: readTags(str(item.AA_Tags)),
      customFields: readCustomFields(str(item.AA_Custom_Fields), `AA_Custom_Fields of Zoho contact ${id}`),
    });
  }

  // --- Leads (the Leads module, linked to the contact by AA_Contact_Id)

  protected async insertLead(data: New<Lead>): Promise<Lead> {
    const contact = await this.fetchContact(data.contactId);
    const lastName = contact.lastName ?? contact.firstName;
    const id = await this.#create("Leads", {
      ...(contact.lastName !== undefined && { First_Name: contact.firstName }),
      Last_Name: lastName,
      // Required by Zoho's standard layout.
      Company: contact.company ?? lastName,
      ...(contact.email !== undefined && { Email: contact.email }),
      ...(contact.phone !== undefined && { Phone: contact.phone }),
      ...(data.ownerId !== undefined && { Owner: { id: data.ownerId } }),
      AA_Contact_Id: data.contactId,
      AA_Lead_Data: leadData(data),
    });
    return this.fetchLead(id);
  }

  protected async fetchLead(id: string): Promise<Lead> {
    const found = await this.#get("Leads", "lead", id);
    const lead = this.#lead(found);
    // A lead typed into Zoho is a person who is not a contact yet: not the automation's.
    if (!lead) throw new CrmNotFoundError("lead", id);
    return lead;
  }

  protected async saveLead(next: Lead): Promise<Lead> {
    await this.#update("Leads", next.id, { ...(next.ownerId !== undefined && { Owner: { id: next.ownerId } }), AA_Lead_Data: leadData(next) });
    return this.fetchLead(next.id);
  }

  protected async queryLeads({ contactId }: LeadFilter): Promise<Lead[]> {
    const found = await this.#all("Leads", { converted: "both" });
    return found.flatMap((item) => {
      const lead = this.#lead(item);
      return lead && (contactId === undefined || lead.contactId === contactId) ? [lead] : [];
    });
  }

  #lead(item: ZohoRecord): Lead | undefined {
    const contactId = str(item.AA_Contact_Id);
    if (contactId === undefined) return undefined;
    const data = readObject<Partial<Lead>>(str(item.AA_Lead_Data), `AA_Lead_Data of Zoho lead ${item.id}`);
    return compact<Lead>({
      id: item.id,
      ...stamps(item),
      contactId,
      status: data.status ?? "new",
      score: data.score,
      message: data.message,
      service: data.service,
      source: data.source,
      ownerId: item.Owner?.id,
      customFields: data.customFields ?? {},
    });
  }

  // --- Stages and deals

  protected async fetchStages(): Promise<Stage[]> {
    interface Pipeline {
      actual_value: string;
      default?: boolean;
      maps: { actual_value: string; display_value: string; sequence_number: number; forecast_type?: string }[];
    }
    let layout = this.#layoutId;
    if (layout === undefined) {
      const { layouts } = await this.#http.get<{ layouts?: { id: string }[] }>("/settings/layouts", { query: { module: "Deals" } });
      layout = layouts?.[0]?.id;
    }
    const answer = await this.#http.get<{ pipeline?: Pipeline[] }>("/settings/pipeline", { query: { layout_id: layout } });
    const all = answer.pipeline ?? [];
    const found =
      this.#wantedPipeline === undefined ? (all.find((item) => item.default) ?? all[0]) : all.find((item) => item.actual_value === this.#wantedPipeline);
    if (!found) {
      const known = all.map((item) => item.actual_value).join(", ");
      throw new CrmValidationError(`Zoho has no pipeline "${this.#wantedPipeline ?? ""}". Set ZOHO_PIPELINE to one of: ${known}`);
    }
    this.#pipeline = found.actual_value;
    return found.maps.map((stage) => ({
      // The value written on a deal is the stage itself.
      id: stage.actual_value,
      name: stage.display_value,
      order: stage.sequence_number,
      outcome: stage.forecast_type === "Closed Won" ? "won" : stage.forecast_type === "Closed Lost" ? "lost" : "open",
    }));
  }

  protected async fetchDeal(id: string): Promise<Deal> {
    const found = await this.#get("Deals", "deal", id);
    const stages = await this.listStages();
    if (!this.#inPipeline(found)) throw new CrmNotFoundError("deal", id);
    const contactId = lookup(found.Contact_Name)?.id;
    if (contactId === undefined) throw new CrmValidationError(`Zoho deal ${id} has no contact. Add one in Zoho`);
    return this.#deal(found, contactId, stages);
  }

  protected async insertDeal(data: New<Deal>): Promise<Deal> {
    await this.listStages();
    const expected = new Date(this.now().getTime() + EXPECTED_DAYS * 86_400_000).toISOString();
    const id = await this.#create("Deals", {
      Deal_Name: data.title,
      Stage: data.stageId,
      Pipeline: this.#pipeline,
      Amount: data.amount,
      Contact_Name: { id: data.contactId },
      Closing_Date: (data.closedAt ?? expected).slice(0, 10),
      ...(data.currency !== this.#currency && { Currency: data.currency }),
      ...(data.ownerId !== undefined && { Owner: { id: data.ownerId } }),
      ...record(dealProps(data)),
    });
    return this.fetchDeal(id);
  }

  protected async saveDeal(next: Deal, previous: Deal): Promise<Deal> {
    await this.#update("Deals", next.id, {
      ...(next.title !== previous.title && { Deal_Name: next.title }),
      ...(next.stageId !== previous.stageId && { Stage: next.stageId }),
      ...(next.amount !== previous.amount && { Amount: next.amount }),
      ...(next.currency !== previous.currency && { Currency: next.currency }),
      ...(next.ownerId !== previous.ownerId && next.ownerId !== undefined && { Owner: { id: next.ownerId } }),
      ...(next.closedAt !== previous.closedAt && next.closedAt !== undefined && { Closing_Date: next.closedAt.slice(0, 10) }),
      ...record(changed(dealProps(next), dealProps(previous)), { keepEmpty: true }),
    });
    return this.fetchDeal(next.id);
  }

  protected async queryDeals({ contactId }: DealFilter): Promise<Deal[]> {
    const stages = await this.listStages();
    return (await this.#all("Deals")).flatMap((item) => {
      const owner = lookup(item.Contact_Name)?.id;
      // Deals of other pipelines, or without a contact, are not the automation's.
      return this.#inPipeline(item) && owner !== undefined && (contactId === undefined || owner === contactId) ? [this.#deal(item, owner, stages)] : [];
    });
  }

  #inPipeline(item: ZohoRecord): boolean {
    const pipeline = str(item.Pipeline);
    return pipeline === undefined || pipeline === this.#pipeline;
  }

  #deal(item: ZohoRecord, contactId: string, stages: readonly Stage[]): Deal {
    const id = item.id;
    const stageId = str(item.Stage) ?? "";
    // A stage that is no longer in the pipeline is not known to be closed.
    const closed = (stages.find((stage) => stage.id === stageId)?.outcome ?? "open") !== "open";
    const date = str(item.Closing_Date);
    return compact<Deal>({
      id,
      ...stamps(item),
      title: str(item.Deal_Name) ?? "",
      contactId,
      leadId: str(item.AA_Lead_Id),
      stageId,
      amount: Number(item.Amount ?? 0),
      currency: str(item.Currency) ?? this.#currency,
      ownerId: item.Owner?.id,
      // Zoho keeps only the day. The exact time is ours; a deal closed by hand has just the day.
      closedAt: closed ? (str(item.AA_Closed_At) ?? (date === undefined ? stamps(item).updatedAt : `${date}T12:00:00.000Z`)) : undefined,
      customFields: readCustomFields(str(item.AA_Custom_Fields), `AA_Custom_Fields of Zoho deal ${id}`),
    });
  }

  // --- Notes

  protected async insertNote(data: New<Note>): Promise<Note> {
    const { module, id: parent } = this.#anchor(data.target);
    const marks: Record<string, boolean> = data.authorId === undefined ? { auto: true } : {};
    const id = await this.#send("post", `/${module}/${parent}/Notes`, {
      Parent_Id: { module: { api_name: module }, id: parent },
      Note_Content: withMarks(data.body, marks),
      ...(data.authorId !== undefined && { Owner: { id: data.authorId } }),
    });
    const at = this.now().toISOString();
    const saved = (await this.queryNotes(data.target)).find((note) => note.id === id);
    return saved ?? { ...data, id, createdAt: at, updatedAt: at };
  }

  protected async queryNotes(target: RecordRef): Promise<Note[]> {
    const { module, id } = this.#anchor(target);
    const found = await this.#pages(`/${module}/${id}/Notes`, { fields: ["Note_Content", ...STAMPS].join(",") });
    return found.map((item) => {
      const { body, marks } = readMarks(str(item.Note_Content) ?? "");
      // Zoho signs every note with a user; ours without an author say so.
      return compact<Note>({ id: item.id, ...stamps(item), target: { ...target }, body, authorId: marks.auto ? undefined : item.Owner?.id });
    });
  }

  #anchor(target: RecordRef): { module: "Contacts" | "Leads" | "Deals"; id: string } {
    const module = target.type === "contact" ? "Contacts" : target.type === "lead" ? "Leads" : "Deals";
    return { module, id: target.id };
  }

  // --- Tasks

  protected async fetchTask(id: string): Promise<Task> {
    return this.#task(await this.#get("Tasks", "task", id), await this.#tokenUser());
  }

  protected async insertTask(data: New<Task>): Promise<Task> {
    const target = data.target;
    const link =
      target === undefined
        ? {}
        : target.type === "contact"
          ? { Who_Id: { id: target.id } }
          : { What_Id: { id: target.id }, $se_module: this.#anchor(target).module };
    const id = await this.#create("Tasks", { ...record(taskProps(data)), ...link, ...(data.assigneeId !== undefined && { Owner: { id: data.assigneeId } }) });
    return this.fetchTask(id);
  }

  protected async saveTask(next: Task, previous: Task): Promise<Task> {
    await this.#update("Tasks", next.id, {
      ...record(changed(taskProps(next), taskProps(previous)), { keepEmpty: true }),
      ...(next.assigneeId !== previous.assigneeId && next.assigneeId !== undefined && { Owner: { id: next.assigneeId } }),
    });
    return this.fetchTask(next.id);
  }

  protected async queryTasks({ target }: TaskFilter): Promise<Task[]> {
    // Read all and compare: search would not show a task made seconds ago.
    const [found, me] = await Promise.all([this.#all("Tasks"), this.#tokenUser()]);
    const tasks = found.map((item) => this.#task(item, me));
    return target ? tasks.filter((task) => task.target?.type === target.type && task.target.id === target.id) : tasks;
  }

  #task(item: ZohoRecord, me: string): Task {
    const { body, marks } = readMarks(str(item.Description) ?? "");
    const what = lookup(item.What_Id)?.id;
    const who = lookup(item.Who_Id)?.id;
    const target: RecordRef | undefined =
      what !== undefined
        ? { type: item.$se_module === "Leads" ? "lead" : "deal", id: what }
        : who !== undefined
          ? { type: "contact", id: who }
          : undefined;
    const priority: TaskPriority = item.Priority === "Highest" ? "urgent" : item.Priority === "High" ? "high" : item.Priority === "Low" || item.Priority === "Lowest" ? "low" : "normal";
    const done = item.Status === "Completed";
    const date = str(item.Due_Date);
    const exact = typeof marks.due === "string" ? marks.due : undefined;
    return compact<Task>({
      id: item.id,
      ...stamps(item),
      title: str(item.Subject) ?? "",
      description: body || undefined,
      target,
      assigneeId: marks.unassigned && item.Owner?.id === me ? undefined : item.Owner?.id,
      priority,
      status: done ? "done" : "open",
      // Zoho keeps only the day. The exact time is ours while nobody moved it.
      dueAt: date === undefined ? undefined : exact?.startsWith(date) ? exact : `${date}T12:00:00.000Z`,
      completedAt: done ? (iso(str(item.Closed_Time)) ?? stamps(item).updatedAt) : undefined,
    });
  }

  /** Zoho gives a record without an owner to the user of the token. */
  #tokenUser(): Promise<string> {
    this.#me ??= this.#http.get<{ users: { id: string }[] }>("/users", { query: { type: "CurrentUser" } }).then(({ users }) => users[0]!.id);
    this.#me.catch(() => (this.#me = undefined));
    return this.#me;
  }

  // --- Appointments (Events, "Meetings" on screen)

  protected async fetchAppointment(id: string): Promise<Appointment> {
    const found = await this.#get("Events", "appointment", id);
    const contactId = lookup(found.Who_Id)?.id;
    if (contactId === undefined) throw new CrmValidationError(`Zoho meeting ${id} has no contact`);
    return this.#appointment(found, contactId);
  }

  protected async insertAppointment(data: New<Appointment>): Promise<Appointment> {
    const id = await this.#create("Events", {
      ...record(appointmentProps(data, "")),
      Who_Id: { id: data.contactId },
      ...(data.ownerId !== undefined && { Owner: { id: data.ownerId } }),
    });
    return this.fetchAppointment(id);
  }

  protected async saveAppointment(next: Appointment, previous: Appointment): Promise<Appointment> {
    // What a person wrote in the description stays: only our last line is replaced.
    const written = readMarks(str((await this.#get("Events", "appointment", next.id)).Description) ?? "").body;
    await this.#update("Events", next.id, {
      ...record(changed(appointmentProps(next, written), appointmentProps(previous, written)), { keepEmpty: true }),
      ...(next.ownerId !== previous.ownerId && next.ownerId !== undefined && { Owner: { id: next.ownerId } }),
    });
    return this.fetchAppointment(next.id);
  }

  protected async queryAppointments({ contactId }: AppointmentFilter): Promise<Appointment[]> {
    return (await this.#all("Events")).flatMap((item) => {
      const owner = lookup(item.Who_Id)?.id;
      return owner !== undefined && (contactId === undefined || owner === contactId) ? [this.#appointment(item, owner)] : [];
    });
  }

  #appointment(item: ZohoRecord, contactId: string): Appointment {
    const { marks } = readMarks(str(item.Description) ?? "");
    const startsAt = iso(str(item.Start_DateTime)) ?? stamps(item).createdAt;
    return compact<Appointment>({
      id: item.id,
      ...stamps(item),
      contactId,
      ownerId: item.Owner?.id,
      title: str(item.Event_Title) ?? "",
      startsAt,
      endsAt: iso(str(item.End_DateTime)) ?? new Date(Date.parse(startsAt) + 30 * 60_000).toISOString(),
      status: STATUSES.find((status) => status === marks.status) ?? "scheduled",
      location: str(item.Venue),
      customFields: readCustomFields(typeof marks.fields === "string" ? marks.fields : "", `Description of Zoho meeting ${item.id}`),
    });
  }

  // --- Users

  protected async fetchUsers(): Promise<User[]> {
    interface ZohoUser {
      id: string;
      email: string;
      full_name?: string;
      status?: string;
      profile?: { name?: string };
    }
    const users: User[] = [];
    for (let page = 1; ; page += 1) {
      const answer = await this.#http.get<{ users?: ZohoUser[]; info?: { more_records?: boolean } }>("/users", { query: { type: "AllUsers", page, per_page: 200 } });
      for (const { id, email, full_name, status, profile } of answer.users ?? []) {
        const role = this.roleOf(email, id, profile?.name === "Administrator" ? "admin" : "rep");
        users.push({ id, email, name: full_name || email, role, active: status === "active" });
      }
      if (!answer.info?.more_records) return users;
    }
  }

  // --- Calls

  /** Zoho ids are numbers: anything else does not exist, and is not put in a URL. */
  async #get(module: Module, entity: CrmEntity, id: string): Promise<ZohoRecord> {
    let found: ZohoRecord | undefined;
    if (DIGITS.test(id)) {
      try {
        // A missing record is an empty answer (204) or a refusal of the id.
        found = (await this.#http.get<Page<ZohoRecord>>(`/${module}/${id}`)).data?.[0];
      } catch (error) {
        if (!(error instanceof CrmValidationError)) throw error;
      }
    }
    if (!found) throw new CrmNotFoundError(entity, id);
    return found;
  }

  #create(module: Module, fields: Fields): Promise<string> {
    return this.#send("post", `/${module}`, fields);
  }

  async #update(module: Module, id: string, fields: Fields): Promise<void> {
    if (Object.keys(fields).length > 0) await this.#send("put", `/${module}/${id}`, fields);
  }

  /** Writes one record and returns its id. Zoho can refuse it inside a successful answer. */
  async #send(method: "post" | "put", path: string, fields: Fields): Promise<string> {
    const answer = await this.#http[method]<Result>(path, { body: { data: [fields] } });
    const result = answer.data?.[0];
    if (result?.code !== "SUCCESS" || result.details?.id === undefined) {
      const field = result?.details?.api_name === undefined ? "" : ` (${result.details.api_name})`;
      throw new CrmValidationError(`Zoho refused the record: ${result?.code ?? "no answer"} ${result?.message ?? ""}${field}`);
    }
    return result.details.id;
  }

  #all(module: Module, query: NonNullable<Request["query"]> = {}): Promise<ZohoRecord[]> {
    return this.#pages(`/${module}`, { ...query, fields: FIELDS[module].join(",") });
  }

  /** Every page of a list. An empty one comes without a body. */
  async #pages(path: string, query: NonNullable<Request["query"]>): Promise<ZohoRecord[]> {
    const found: ZohoRecord[] = [];
    let next: string | undefined;
    let page = 1;
    for (;;) {
      // Search pages by number; lists by token, which also goes past 2,000 records.
      const answer: Page<ZohoRecord> = await this.#http.get<Page<ZohoRecord>>(path, {
        query: { ...query, per_page: 200, ...(next !== undefined ? { page_token: next } : { page }) },
      });
      found.push(...(answer.data ?? []));
      if (!answer.info?.more_records) return found;
      next = answer.info.next_page_token ?? undefined;
      page += 1;
    }
  }
}

const str = (value: unknown): string | undefined => (typeof value === "string" && value !== "" ? value : undefined);

const lookup = (value: unknown): Lookup | undefined => (typeof value === "object" && value !== null ? (value as Lookup) : undefined);

/** Zoho writes times with the offset of the account. */
const iso = (value: string | undefined): string | undefined => (value === undefined ? undefined : new Date(value).toISOString());

const stamps = (item: ZohoRecord): { createdAt: string; updatedAt: string } => ({
  createdAt: iso(item.Created_Time)!,
  updatedAt: iso(item.Modified_Time ?? item.Created_Time)!,
});

/** Text properties as a record: empty ones are left out, or sent as null to clear them. */
function record(props: Record<string, string>, { keepEmpty = false } = {}): Fields {
  return Object.fromEntries(Object.entries(props).flatMap(([name, value]): [string, string | null][] => (value !== "" ? [[name, value]] : keepEmpty ? [[name, null]] : [])));
}

/** A lookup is written as an object. */
const withOwner = (fields: Fields): Fields => (typeof fields.Owner === "string" ? { ...fields, Owner: { id: fields.Owner } } : fields);

const json = (fields: object): string => (Object.keys(fields).length === 0 ? "" : toJson(fields, "The custom fields", MAX_TEXT));

function contactProps(contact: New<Contact>): Record<string, string> {
  return {
    First_Name: contact.lastName === undefined ? "" : contact.firstName,
    Last_Name: contact.lastName ?? contact.firstName,
    Email: contact.asStored?.email ?? contact.email ?? "",
    Phone: contact.asStored?.phone ?? contact.phone ?? "",
    AA_Company: contact.company ?? "",
    AA_Language: contact.language ?? "",
    AA_Source: contact.source ?? "",
    AA_Do_Not_Contact: String(contact.doNotContact),
    AA_Tags: contact.tags.join("\n"),
    AA_Custom_Fields: json(contact.customFields),
    ...(contact.ownerId !== undefined && { Owner: contact.ownerId }),
  };
}

function leadData(lead: New<Lead>): string {
  const { status, score, message, service, source, customFields } = lead;
  return toJson(compact({ status, score, message, service, source, customFields }), "The lead", MAX_TEXT);
}

const dealProps = (deal: New<Deal>): Record<string, string> => ({
  AA_Lead_Id: deal.leadId ?? "",
  AA_Closed_At: deal.closedAt ?? "",
  AA_Custom_Fields: json(deal.customFields),
});

function taskProps(task: New<Task>): Record<string, string> {
  const marks: Record<string, string | boolean> = {
    ...(task.dueAt !== undefined && { due: task.dueAt }),
    ...(task.assigneeId === undefined && { unassigned: true }),
  };
  return {
    Subject: task.title,
    Status: task.status === "done" ? "Completed" : "Not Started",
    Priority: PRIORITY[task.priority],
    Due_Date: task.dueAt?.slice(0, 10) ?? "",
    Description: withMarks(task.description ?? "", marks),
  };
}

/** Zoho takes times with an offset. */
const zohoTime = (at: string): string => at.replace(/\.\d+Z$/, "+00:00").replace(/Z$/, "+00:00");

function appointmentProps(item: New<Appointment>, written: string): Record<string, string> {
  const marks: Record<string, string | boolean> = {
    ...(item.status !== "scheduled" && { status: item.status }),
    ...(Object.keys(item.customFields).length > 0 && { fields: toJson(item.customFields, "The custom fields", MAX_TEXT) }),
  };
  return {
    Event_Title: item.title,
    Start_DateTime: zohoTime(item.startsAt),
    End_DateTime: zohoTime(item.endsAt),
    Venue: item.location ?? "",
    Description: withMarks(written, marks),
  };
}
