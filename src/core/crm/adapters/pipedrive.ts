/**
 * Pipedrive, with a personal API token. Mapping, setup and what is not confirmed yet: docs/adapters/pipedrive.md.
 *
 * Persons (contacts), leads, deals, stages, notes, activities (tasks, and meetings as appointments) and
 * users. Built from the public documentation and tested with simulated responses, not against a real
 * account yet [VERIFICAR].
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
  type LeadFilter,
  type Note,
  type RecordRef,
  type Stage,
  type Task,
  type TaskFilter,
  type TaskPriority,
  type User,
} from "../types.ts";
import { asStored, changed, fromHtml, LOST_STAGE, readCustomFields, readMarks, readObject, readTags, toHtml, toJson, withMarks, WON_STAGE } from "./fields.ts";
import { HostedCrm, type HostedCrmOptions, type New } from "./hosted.ts";
import { CrmHttp, RateLimiter, type HttpOptions, type Request } from "./http.ts";

export interface PipedriveOptions extends HostedCrmOptions, HttpOptions {
  apiToken: string;
  /** The "acme" of acme.pipedrive.com. */
  companyDomain: string;
  /** Deal pipeline the automation works on. Default: the first one. */
  pipelineId?: string;
  /** Requests per 2 seconds, by plan: 20 (Lite), 40 (Growth), 100 (Premium), 120 (Ultimate). */
  requestsPer2Seconds?: number;
}

/** Custom fields to create in Pipedrive, all of type "Large text". */
export const PIPEDRIVE_PERSON_FIELDS = ["aa_company", "aa_language", "aa_source", "aa_do_not_contact", "aa_tags", "aa_custom_fields"] as const;
/** Leads use the deal fields too. */
export const PIPEDRIVE_DEAL_FIELDS = ["aa_lead_id", "aa_custom_fields", "aa_lead_data"] as const;

type Kind = "person" | "deal";
type CustomValues = Record<string, string | null | undefined>;

interface Stamped {
  add_time: string;
  update_time?: string | null;
  is_deleted?: boolean;
}

interface Channel {
  value: string;
  primary?: boolean;
  label?: string;
}

interface PdPerson extends Stamped {
  id: number;
  name?: string | null;
  first_name?: string | null;
  last_name?: string | null;
  owner_id?: number | null;
  emails?: Channel[] | null;
  phones?: Channel[] | null;
  custom_fields?: CustomValues;
}

interface PdDeal extends Stamped {
  id: number;
  title: string;
  person_id?: number | null;
  stage_id: number;
  pipeline_id: number;
  value?: number | null;
  currency: string;
  status: "open" | "won" | "lost";
  owner_id?: number | null;
  won_time?: string | null;
  lost_time?: string | null;
  close_time?: string | null;
  custom_fields?: CustomValues;
}

/** API v1: custom fields are keys of the record itself. */
interface PdLead extends Stamped {
  id: string;
  title: string;
  person_id?: number | null;
  owner_id?: number | null;
  [field: string]: unknown;
}

interface PdNote extends Stamped {
  id: number;
  content?: string | null;
  person_id?: number | null;
  deal_id?: number | null;
  lead_id?: string | null;
  user_id?: number | null;
}

interface PdActivity extends Stamped {
  id: number;
  subject?: string | null;
  type: string;
  owner_id?: number | null;
  person_id?: number | null;
  deal_id?: number | null;
  lead_id?: string | null;
  due_date?: string | null;
  due_time?: string | null;
  duration?: string | null;
  done?: boolean;
  marked_as_done_time?: string | null;
  note?: string | null;
  location?: { value?: string | null } | null;
}

/** What a common lead holds beyond what a Pipedrive lead has. */
type LeadData = Partial<Pick<Lead, "status" | "score" | "message" | "service" | "source" | "customFields">>;

interface Envelope<T> {
  data?: T | null;
  additional_data?: {
    next_cursor?: string | null;
    pagination?: { more_items_in_collection?: boolean; next_start?: number };
  };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DIGITS = /^\d+$/;
const MEETING = "meeting";
const HALF_HOUR = 30 * 60_000;

export class PipedriveCrm extends HostedCrm {
  readonly provider = "pipedrive";

  readonly #http: CrmHttp;
  /** Search has its own, lower limit. */
  readonly #search: RateLimiter;
  readonly #wantedPipeline: string | undefined;
  #pipeline: Promise<number> | undefined;
  readonly #codes = new Map<Kind, Promise<Record<string, string>>>();
  #me: Promise<number> | undefined;

  constructor(options: PipedriveOptions) {
    super("pipedrive", options);
    if (!options.apiToken.trim()) throw new CrmValidationError("Pipedrive needs an API token");
    const domain = options.companyDomain.trim().replace(/^https?:\/\//, "").replace(/\.pipedrive\.com.*$/i, "");
    // The token is only ever sent to Pipedrive.
    if (!/^[a-z0-9-]+$/i.test(domain)) throw new CrmValidationError('The Pipedrive company domain is the "acme" of acme.pipedrive.com');
    this.#wantedPipeline = options.pipelineId;
    this.#search = new RateLimiter(10, 2000, options.clock);
    this.#http = new CrmHttp({
      ...options,
      provider: "pipedrive",
      baseUrl: `https://${domain}.pipedrive.com`,
      headers: { "x-api-token": options.apiToken },
      limit: { max: options.requestsPer2Seconds ?? 20, windowMs: 2000 },
    });
  }

  // --- Contacts (persons)

  protected async fetchContact(id: string): Promise<Contact> {
    const person = await this.#person(id);
    return this.#contact(person, await this.#fields("person"));
  }

  protected async insertContact(data: New<Contact>): Promise<Contact> {
    const codes = await this.#fields("person");
    const props = personProps(data);
    const body = {
      // Pipedrive takes first and last name together, or the full name.
      ...(props.lastName ? { first_name: props.firstName, last_name: props.lastName } : { name: props.firstName }),
      ...(props.ownerId && { owner_id: Number(props.ownerId) }),
      ...(props.email && { emails: [{ value: props.email, primary: true }] }),
      ...(props.phone && { phones: [{ value: props.phone, primary: true }] }),
      custom_fields: customValues(filled(props), codes),
    };
    const person = await this.#send<PdPerson>("post", "/api/v2/persons", body);
    return this.fetchContact(String(person.id));
  }

  protected async saveContact(next: Contact, previous: Contact): Promise<Contact> {
    const codes = await this.#fields("person");
    const diff = changed(personProps(next), personProps(previous));
    const body: Record<string, unknown> = {};
    if (diff.firstName !== undefined || diff.lastName !== undefined) {
      Object.assign(body, next.lastName ? { first_name: next.firstName, last_name: next.lastName } : { name: next.firstName });
    }
    if (diff.ownerId) body.owner_id = Number(diff.ownerId);
    if (diff.email !== undefined || diff.phone !== undefined) {
      // Other addresses and numbers of the person stay: only the main one is replaced.
      const current = await this.#person(next.id);
      if (diff.email !== undefined) body.emails = replaceMain(current.emails, diff.email);
      if (diff.phone !== undefined) body.phones = replaceMain(current.phones, diff.phone);
    }
    const custom = customValues(diff, codes);
    if (Object.keys(custom).length > 0) body.custom_fields = custom;
    if (Object.keys(body).length > 0) await this.#send("patch", `/api/v2/persons/${next.id}`, body);
    return this.fetchContact(next.id);
  }

  protected async queryContacts({ email, ownerId }: ContactFilter): Promise<Contact[]> {
    if (ownerId !== undefined && !DIGITS.test(ownerId)) return [];
    const codes = await this.#fields("person");
    let persons: PdPerson[];
    if (email !== undefined) {
      const ids = await this.#searchEmail(email);
      persons = ids.length === 0 ? [] : await this.#cursor<PdPerson>("/api/v2/persons", { ids: ids.join(",") });
    } else {
      // Phones are typed in too many shapes to search for: read them all and compare.
      persons = await this.#cursor<PdPerson>("/api/v2/persons", { owner_id: ownerId });
    }
    return persons.filter((person) => !person.is_deleted).map((person) => this.#contact(person, codes));
  }

  async #searchEmail(email: string): Promise<number[]> {
    if (email.length < 2) return [];
    const { data } = await this.#http.get<Envelope<{ items?: { item: { id: number } }[] }>>("/api/v2/persons/search", {
      query: { term: email.slice(0, 100), fields: "email", exact_match: true, limit: 100 },
      limiter: this.#search,
    });
    return (data?.items ?? []).map(({ item }) => item.id);
  }

  async #person(id: string): Promise<PdPerson> {
    const person = DIGITS.test(id) ? await this.#one<PdPerson>(`/api/v2/persons/${id}`) : undefined;
    if (!person || person.is_deleted) throw new CrmNotFoundError("contact", id);
    return person;
  }

  #contact(person: PdPerson, codes: Record<string, string>): Contact {
    const id = String(person.id);
    const own = (name: (typeof PIPEDRIVE_PERSON_FIELDS)[number]): string | undefined => person.custom_fields?.[codes[name]!] || undefined;
    const rawEmail = main(person.emails);
    const rawPhone = main(person.phones);
    const email = rawEmail === undefined ? undefined : (normalizeEmail(rawEmail) ?? rawEmail.toLowerCase());
    const phone = rawPhone === undefined ? undefined : (normalizePhone(rawPhone, this.phoneOptions) ?? rawPhone);
    return compact<Contact>({
      id,
      createdAt: iso(person.add_time)!,
      updatedAt: iso(person.update_time ?? person.add_time)!,
      firstName: person.first_name || person.name || "",
      lastName: person.first_name ? person.last_name || undefined : undefined,
      email,
      phone,
      asStored: asStored(compact({ email: rawEmail, phone: rawPhone }), { email, phone }),
      company: own("aa_company"),
      language: own("aa_language"),
      source: own("aa_source"),
      ownerId: text(person.owner_id),
      doNotContact: own("aa_do_not_contact") === "true",
      tags: readTags(own("aa_tags")),
      customFields: readCustomFields(own("aa_custom_fields"), `aa_custom_fields of Pipedrive person ${id}`),
    });
  }

  // --- Leads

  protected async insertLead(data: New<Lead>): Promise<Lead> {
    const contact = await this.fetchContact(data.contactId);
    const codes = await this.#fields("deal");
    const name = [contact.firstName, contact.lastName].filter(Boolean).join(" ");
    const created = await this.#send<PdLead>("post", "/api/v1/leads", {
      title: `${name} - ${data.service || "New lead"}`.slice(0, 250),
      person_id: Number(data.contactId),
      ...(data.ownerId !== undefined && { owner_id: Number(data.ownerId) }),
      [codes.aa_lead_data!]: leadData(data),
    });
    return this.fetchLead(created.id);
  }

  protected async fetchLead(id: string): Promise<Lead> {
    const found = UUID.test(id) ? await this.#one<PdLead>(`/api/v1/leads/${id}`) : undefined;
    if (!found) throw new CrmNotFoundError("lead", id);
    if (found.person_id === undefined || found.person_id === null) throw new CrmValidationError(`Pipedrive lead ${id} has no person. Link one in Pipedrive`);
    return this.#lead(found, found.person_id, await this.#fields("deal"));
  }

  protected async saveLead(next: Lead): Promise<Lead> {
    const codes = await this.#fields("deal");
    await this.#send("patch", `/api/v1/leads/${next.id}`, {
      ...(next.ownerId !== undefined && { owner_id: Number(next.ownerId) }),
      [codes.aa_lead_data!]: leadData(next),
    });
    return this.fetchLead(next.id);
  }

  protected async queryLeads({ contactId, ownerId }: LeadFilter): Promise<Lead[]> {
    if ((contactId !== undefined && !DIGITS.test(contactId)) || (ownerId !== undefined && !DIGITS.test(ownerId))) return [];
    const codes = await this.#fields("deal");
    const query = { person_id: contactId, owner_id: ownerId };
    // Converted and archived leads are listed apart.
    const found = new Map<string, PdLead>();
    for (const [path, extra] of [["/api/v1/leads", {}], ["/api/v1/leads", { converted: true }], ["/api/v1/leads/archived", {}]] as const) {
      for (const lead of await this.#offset<PdLead>(path, { ...query, ...extra })) found.set(lead.id, lead);
    }
    // A lead of a company without a person is not the automation's.
    return [...found.values()].flatMap((lead) => (lead.person_id === undefined || lead.person_id === null ? [] : [this.#lead(lead, lead.person_id, codes)]));
  }

  #lead(lead: PdLead, person: number, codes: Record<string, string>): Lead {
    const data = readObject<LeadData>(lead[codes.aa_lead_data!] as string | undefined, `aa_lead_data of Pipedrive lead ${lead.id}`);
    return compact<Lead>({
      id: lead.id,
      createdAt: iso(lead.add_time)!,
      updatedAt: iso(lead.update_time ?? lead.add_time)!,
      contactId: String(person),
      // A lead added by hand in Pipedrive has no data: it is a new one.
      status: data.status ?? "new",
      score: data.score,
      message: data.message,
      service: data.service,
      source: data.source,
      ownerId: text(lead.owner_id),
      customFields: data.customFields ?? {},
    });
  }

  // --- Stages and deals

  #pipelineId(): Promise<number> {
    this.#pipeline ??= this.#cursor<{ id: number; name: string; order_nr?: number; is_deleted?: boolean }>("/api/v2/pipelines", {}).then((all) => {
      const open = all.filter((item) => !item.is_deleted).sort((a, b) => (a.order_nr ?? 0) - (b.order_nr ?? 0));
      const found = this.#wantedPipeline === undefined ? open[0] : open.find((item) => String(item.id) === this.#wantedPipeline);
      if (!found) {
        const known = open.map((item) => `${item.id} (${item.name})`).join(", ");
        throw new CrmValidationError(`Pipedrive has no pipeline "${this.#wantedPipeline ?? ""}". Set PIPEDRIVE_PIPELINE_ID to one of: ${known}`);
      }
      return found.id;
    });
    this.#pipeline.catch(() => (this.#pipeline = undefined));
    return this.#pipeline;
  }

  protected async fetchStages(): Promise<Stage[]> {
    const pipeline = await this.#pipelineId();
    const found = await this.#cursor<{ id: number; name: string; order_nr: number; is_deleted?: boolean }>("/api/v2/stages", { pipeline_id: pipeline });
    const stages: Stage[] = found.filter((item) => !item.is_deleted).map((item) => ({ id: String(item.id), name: item.name, order: item.order_nr, outcome: "open" }));
    const last = Math.max(0, ...stages.map((stage) => stage.order));
    // In Pipedrive won and lost are a status of the deal, not a stage.
    return [...stages, { id: WON_STAGE, name: "Won", order: last + 1, outcome: "won" }, { id: LOST_STAGE, name: "Lost", order: last + 2, outcome: "lost" }];
  }

  protected async fetchDeal(id: string): Promise<Deal> {
    const deal = DIGITS.test(id) ? await this.#one<PdDeal>(`/api/v2/deals/${id}`) : undefined;
    if (!deal || deal.is_deleted || deal.pipeline_id !== (await this.#pipelineId())) throw new CrmNotFoundError("deal", id);
    if (!deal.person_id) throw new CrmValidationError(`Pipedrive deal ${id} has no person. Link one in Pipedrive`);
    return this.#deal(deal, deal.person_id, await this.#fields("deal"));
  }

  protected async insertDeal(data: New<Deal>): Promise<Deal> {
    const codes = await this.#fields("deal");
    const props = dealProps(data);
    const stageId = data.stageId === WON_STAGE || data.stageId === LOST_STAGE ? (await this.listStages())[0]!.id : data.stageId;
    const deal = await this.#send<PdDeal>("post", "/api/v2/deals", {
      title: data.title,
      person_id: Number(data.contactId),
      pipeline_id: await this.#pipelineId(),
      stage_id: Number(stageId),
      value: data.amount,
      currency: data.currency,
      status: statusOf(data.stageId),
      ...(data.ownerId !== undefined && { owner_id: Number(data.ownerId) }),
      custom_fields: customValues(filled(props), codes),
    });
    return this.fetchDeal(String(deal.id));
  }

  protected async saveDeal(next: Deal, previous: Deal): Promise<Deal> {
    const codes = await this.#fields("deal");
    const custom = customValues(changed(dealProps(next), dealProps(previous)), codes);
    const body = {
      ...(next.title !== previous.title && { title: next.title }),
      ...(next.amount !== previous.amount && { value: next.amount }),
      ...(next.currency !== previous.currency && { currency: next.currency }),
      ...(next.ownerId !== previous.ownerId && next.ownerId !== undefined && { owner_id: Number(next.ownerId) }),
      // A won or lost deal keeps the stage it was in.
      ...(next.stageId !== previous.stageId && { status: statusOf(next.stageId), ...(statusOf(next.stageId) === "open" && { stage_id: Number(next.stageId) }) }),
      ...(Object.keys(custom).length > 0 && { custom_fields: custom }),
    };
    if (Object.keys(body).length > 0) await this.#send("patch", `/api/v2/deals/${next.id}`, body);
    return this.fetchDeal(next.id);
  }

  protected async queryDeals({ contactId, ownerId }: DealFilter): Promise<Deal[]> {
    if ((contactId !== undefined && !DIGITS.test(contactId)) || (ownerId !== undefined && !DIGITS.test(ownerId))) return [];
    const codes = await this.#fields("deal");
    const found = await this.#cursor<PdDeal>("/api/v2/deals", { pipeline_id: await this.#pipelineId(), person_id: contactId, owner_id: ownerId });
    // Deals without a person are not the automation's.
    return found.flatMap((deal) => (deal.is_deleted || !deal.person_id ? [] : [this.#deal(deal, deal.person_id, codes)]));
  }

  #deal(deal: PdDeal, person: number, codes: Record<string, string>): Deal {
    const id = String(deal.id);
    const own = (name: (typeof PIPEDRIVE_DEAL_FIELDS)[number]): string | undefined => deal.custom_fields?.[codes[name]!] || undefined;
    const closed = deal.status === "won" ? deal.won_time : deal.status === "lost" ? deal.lost_time : undefined;
    return compact<Deal>({
      id,
      createdAt: iso(deal.add_time)!,
      updatedAt: iso(deal.update_time ?? deal.add_time)!,
      title: deal.title,
      contactId: String(person),
      leadId: own("aa_lead_id"),
      stageId: deal.status === "won" ? WON_STAGE : deal.status === "lost" ? LOST_STAGE : String(deal.stage_id),
      amount: Number(deal.value ?? 0),
      currency: deal.currency,
      ownerId: text(deal.owner_id),
      closedAt: deal.status === "open" ? undefined : iso(closed || deal.close_time || deal.update_time),
      customFields: readCustomFields(own("aa_custom_fields"), `aa_custom_fields of Pipedrive deal ${id}`),
    });
  }

  // --- Notes

  protected async insertNote(data: New<Note>): Promise<Note> {
    const marks: Record<string, boolean> = data.authorId === undefined ? { auto: true } : {};
    const note = await this.#send<PdNote>("post", "/api/v1/notes", {
      content: toHtml(withMarks(data.body, marks)),
      ...this.#anchor(data.target),
      ...(data.authorId !== undefined && { user_id: Number(data.authorId) }),
    });
    return { ...data, id: String(note.id), createdAt: iso(note.add_time)!, updatedAt: iso(note.update_time ?? note.add_time)! };
  }

  protected async queryNotes(target: RecordRef): Promise<Note[]> {
    const found = await this.#offset<PdNote>("/api/v1/notes", this.#anchor(target));
    return found.flatMap((note) => {
      // The notes of a person include those of their deals and leads.
      if (note.is_deleted || (target.type === "contact" && (note.deal_id || note.lead_id))) return [];
      const { body, marks } = readMarks(fromHtml(note.content));
      return [
        compact<Note>({
          id: String(note.id),
          createdAt: iso(note.add_time)!,
          updatedAt: iso(note.update_time ?? note.add_time)!,
          target: { ...target },
          body,
          // Pipedrive signs every note with a user; ours without an author say so.
          authorId: marks.auto ? undefined : text(note.user_id),
        }),
      ];
    });
  }

  /** The field that links a note or activity to its record. */
  #anchor(target: RecordRef): { person_id?: number; deal_id?: number; lead_id?: string } {
    if (target.type === "lead") return { lead_id: target.id };
    return target.type === "deal" ? { deal_id: Number(target.id) } : { person_id: Number(target.id) };
  }

  // --- Tasks (activities that are not meetings)

  protected async fetchTask(id: string): Promise<Task> {
    return this.#task(await this.#activity("task", id, false), await this.#tokenUser());
  }

  protected async insertTask(data: New<Task>): Promise<Task> {
    const { person_id, ...anchor }: { person_id?: number; deal_id?: number; lead_id?: string } = data.target ? this.#anchor(data.target) : {};
    const created = await this.#send<PdActivity>("post", "/api/v2/activities", {
      type: "task",
      ...taskBody(data),
      ...anchor,
      ...(person_id !== undefined && { participants: [{ person_id, primary: true }] }),
    });
    return this.fetchTask(String(created.id));
  }

  protected async saveTask(next: Task, previous: Task): Promise<Task> {
    const body = difference(taskBody(next), taskBody(previous));
    if (Object.keys(body).length > 0) await this.#send("patch", `/api/v2/activities/${next.id}`, body);
    return this.fetchTask(next.id);
  }

  protected async queryTasks({ target, assigneeId, status }: TaskFilter): Promise<Task[]> {
    if (assigneeId !== undefined && !DIGITS.test(assigneeId)) return [];
    const found = await this.#cursor<PdActivity>("/api/v2/activities", {
      ...(target && this.#anchor(target)),
      owner_id: assigneeId,
      done: status === undefined ? undefined : status === "done",
    });
    const own = found.flatMap((item) => {
      // A contact does not list what belongs to one of its leads or deals.
      const other = item.is_deleted || item.type === MEETING || (target?.type === "contact" && (item.deal_id || item.lead_id));
      return other ? [] : [item];
    });
    const me = await this.#tokenUser();
    return own.map((item) => this.#task(item, me));
  }

  /** Pipedrive gives a task without an owner to the user of the token. */
  #tokenUser(): Promise<number> {
    this.#me ??= this.#http.get<Envelope<{ id: number }>>("/api/v1/users/me").then(({ data }) => data!.id);
    this.#me.catch(() => (this.#me = undefined));
    return this.#me;
  }

  #task(item: PdActivity, me: number): Task {
    const { body, marks } = readMarks(fromHtml(item.note));
    const target: RecordRef | undefined = item.lead_id
      ? { type: "lead", id: item.lead_id }
      : item.deal_id
        ? { type: "deal", id: String(item.deal_id) }
        : item.person_id
          ? { type: "contact", id: String(item.person_id) }
          : undefined;
    const priority = marks.priority === "urgent" || marks.priority === "high" || marks.priority === "low" ? (marks.priority satisfies TaskPriority) : "normal";
    return compact<Task>({
      id: String(item.id),
      createdAt: iso(item.add_time)!,
      updatedAt: iso(item.update_time ?? item.add_time)!,
      title: item.subject ?? "",
      description: body || undefined,
      target,
      assigneeId: marks.unassigned && item.owner_id === me ? undefined : text(item.owner_id),
      priority,
      status: item.done ? "done" : "open",
      dueAt: marks.nodue ? undefined : dueOf(item, marks.due),
      completedAt: item.done ? iso(item.marked_as_done_time || item.update_time || item.add_time) : undefined,
    });
  }

  async #activity(entity: CrmEntity, id: string, meeting: boolean): Promise<PdActivity> {
    const item = DIGITS.test(id) ? await this.#one<PdActivity>(`/api/v2/activities/${id}`) : undefined;
    if (!item || item.is_deleted || (item.type === MEETING) !== meeting) throw new CrmNotFoundError(entity, id);
    return item;
  }

  // --- Appointments (activities of type meeting)

  protected async fetchAppointment(id: string): Promise<Appointment> {
    const item = await this.#activity("appointment", id, true);
    if (!item.person_id) throw new CrmValidationError(`Pipedrive meeting ${id} has no person`);
    return this.#appointment(item, item.person_id);
  }

  protected async insertAppointment(data: New<Appointment>): Promise<Appointment> {
    const created = await this.#send<PdActivity>("post", "/api/v2/activities", {
      type: MEETING,
      ...appointmentBody(data, ""),
      participants: [{ person_id: Number(data.contactId), primary: true }],
    });
    return this.fetchAppointment(String(created.id));
  }

  protected async saveAppointment(next: Appointment, previous: Appointment): Promise<Appointment> {
    // What a person wrote in the note stays: only our last line is replaced.
    const written = readMarks(fromHtml((await this.#activity("appointment", next.id, true)).note)).body;
    const body = difference(appointmentBody(next, written), appointmentBody(previous, written));
    if (Object.keys(body).length > 0) await this.#send("patch", `/api/v2/activities/${next.id}`, body);
    return this.fetchAppointment(next.id);
  }

  protected async queryAppointments({ contactId, ownerId }: AppointmentFilter): Promise<Appointment[]> {
    if ((contactId !== undefined && !DIGITS.test(contactId)) || (ownerId !== undefined && !DIGITS.test(ownerId))) return [];
    const found = await this.#cursor<PdActivity>("/api/v2/activities", { person_id: contactId, owner_id: ownerId });
    return found.flatMap((item) => (item.is_deleted || item.type !== MEETING || !item.person_id ? [] : [this.#appointment(item, item.person_id)]));
  }

  #appointment(item: PdActivity, person: number): Appointment {
    const { marks } = readMarks(fromHtml(item.note));
    const id = String(item.id);
    const startsAt = dueOf(item) ?? iso(item.add_time)!;
    const minutes = /^(\d+):(\d{2})$/.exec(item.duration ?? "");
    const length = minutes ? (Number(minutes[1]) * 60 + Number(minutes[2])) * 60_000 : 0;
    const closed = marks.status === "no_show" || marks.status === "cancelled";
    // Pipedrive only knows done or not: the rest is in the note. Reopening an activity reopens the meeting.
    const status: AppointmentStatus = item.done ? (closed ? (marks.status as AppointmentStatus) : "completed") : marks.status === "confirmed" ? "confirmed" : "scheduled";
    return compact<Appointment>({
      id,
      createdAt: iso(item.add_time)!,
      updatedAt: iso(item.update_time ?? item.add_time)!,
      contactId: String(person),
      ownerId: text(item.owner_id),
      title: item.subject ?? "",
      startsAt,
      // A meeting logged without a duration counts as half an hour.
      endsAt: new Date(Date.parse(startsAt) + (length || HALF_HOUR)).toISOString(),
      status,
      location: item.location?.value || undefined,
      customFields: readCustomFields(typeof marks.fields === "string" ? marks.fields : "", `Note of Pipedrive meeting ${id}`),
    });
  }

  // --- Users

  protected async fetchUsers(): Promise<User[]> {
    const found = await this.#offset<{ id: number; name: string; email: string; active_flag?: boolean; is_admin?: boolean | number }>("/api/v1/users", {});
    return found.map(({ id, name, email, active_flag, is_admin }) => ({
      id: String(id),
      name: name || email,
      email,
      role: this.roleOf(email, String(id), is_admin ? "admin" : "rep"),
      active: active_flag !== false,
    }));
  }

  // --- Calls

  /** The custom fields of the account have random keys: find ours by name, once. */
  #fields(kind: Kind): Promise<Record<string, string>> {
    let codes = this.#codes.get(kind);
    if (!codes) {
      const wanted: readonly string[] = kind === "person" ? PIPEDRIVE_PERSON_FIELDS : PIPEDRIVE_DEAL_FIELDS;
      codes = this.#cursor<{ field_code: string; field_name: string }>(`/api/v2/${kind}Fields`, {}).then((fields) => {
        const byName = new Map(fields.map((field) => [field.field_name, field.field_code]));
        const missing = wanted.filter((name) => !byName.has(name));
        if (missing.length > 0) {
          throw new CrmValidationError(`Create these ${kind} fields in Pipedrive as "Large text": ${missing.join(", ")}. See docs/adapters/pipedrive.md`);
        }
        return Object.fromEntries(wanted.map((name) => [name, byName.get(name)!]));
      });
      this.#codes.set(kind, codes);
      codes.catch(() => this.#codes.delete(kind));
    }
    return codes;
  }

  async #one<T>(path: string): Promise<T | undefined> {
    try {
      return (await this.#http.get<Envelope<T>>(path)).data ?? undefined;
    } catch (error) {
      if (error instanceof HttpError && error.status === 404) return undefined;
      throw error;
    }
  }

  async #send<T>(method: "post" | "patch", path: string, body: unknown): Promise<T> {
    const { data } = await this.#http[method]<Envelope<T>>(path, { body });
    return data as T;
  }

  /** API v2 lists: a cursor. */
  async #cursor<T>(path: string, query: NonNullable<Request["query"]>): Promise<T[]> {
    const found: T[] = [];
    let cursor: string | undefined;
    do {
      const page = await this.#http.get<Envelope<T[]>>(path, { query: { ...query, limit: 500, cursor } });
      found.push(...(page.data ?? []));
      cursor = page.additional_data?.next_cursor ?? undefined;
    } while (cursor !== undefined);
    return found;
  }

  /** API v1 lists: start and limit. */
  async #offset<T>(path: string, query: NonNullable<Request["query"]>): Promise<T[]> {
    const found: T[] = [];
    let start: number | undefined = 0;
    while (start !== undefined) {
      const page: Envelope<T[]> = await this.#http.get<Envelope<T[]>>(path, { query: { ...query, start, limit: 100 } });
      found.push(...(page.data ?? []));
      const more = page.additional_data?.pagination;
      start = more?.more_items_in_collection ? more.next_start : undefined;
    }
    return found;
  }
}

const text = (value: number | null | undefined): string | undefined => (value === undefined || value === null ? undefined : String(value));

/** API v1 writes "2026-01-05 10:00:00", in UTC. */
function iso(value: string | null | undefined): string | undefined {
  if (!value) return undefined;
  return new Date(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(value) ? `${value.replace(" ", "T")}Z` : value).toISOString();
}

/** Due date and time of an activity, in UTC. `exact` keeps the seconds Pipedrive drops, while nobody moved it. */
function dueOf(item: PdActivity, exact?: string | boolean): string | undefined {
  if (!item.due_date) return undefined;
  const at = new Date(`${item.due_date}T${(item.due_time || "00:00").padStart(5, "0").slice(0, 5)}:00Z`).toISOString();
  return typeof exact === "string" && exact.slice(0, 16) === at.slice(0, 16) ? exact : at;
}

const main = (channels: Channel[] | null | undefined): string | undefined => (channels?.find((item) => item.primary && item.value) ?? channels?.find((item) => item.value))?.value;

function replaceMain(channels: Channel[] | null | undefined, value: string): Channel[] {
  const old = main(channels);
  const others = (channels ?? []).filter((item) => item.value && item.value !== old && item.value !== value).map((item) => ({ ...item, primary: false }));
  if (value === "") return others.map((item, index) => ({ ...item, primary: index === 0 }));
  return [{ value, primary: true }, ...others];
}

const filled = (props: Record<string, string>): Record<string, string> => Object.fromEntries(Object.entries(props).filter(([, value]) => value !== ""));

/** The custom fields among the properties, by their key in this account. An empty one is cleared. */
function customValues(props: Record<string, string>, codes: Record<string, string>): Record<string, string | null> {
  return Object.fromEntries(Object.entries(props).flatMap(([name, value]) => (codes[name] === undefined ? [] : [[codes[name], value || null]])));
}

const json = (fields: object): string => (Object.keys(fields).length === 0 ? "" : toJson(fields, "The custom fields"));

function personProps(contact: New<Contact>): Record<string, string> {
  return {
    firstName: contact.firstName,
    lastName: contact.lastName ?? "",
    email: contact.asStored?.email ?? contact.email ?? "",
    phone: contact.asStored?.phone ?? contact.phone ?? "",
    ownerId: contact.ownerId ?? "",
    aa_company: contact.company ?? "",
    aa_language: contact.language ?? "",
    aa_source: contact.source ?? "",
    aa_do_not_contact: String(contact.doNotContact),
    aa_tags: contact.tags.join("\n"),
    aa_custom_fields: json(contact.customFields),
  };
}

const dealProps = (deal: New<Deal>): Record<string, string> => ({ aa_lead_id: deal.leadId ?? "", aa_custom_fields: json(deal.customFields) });

const statusOf = (stageId: string): "open" | "won" | "lost" => (stageId === WON_STAGE ? "won" : stageId === LOST_STAGE ? "lost" : "open");

function leadData(lead: New<Lead>): string {
  const { status, score, message, service, source, customFields } = lead;
  return toJson(compact({ status, score, message, service, source, customFields }), "The lead");
}

/** `YYYY-MM-DD` and `HH:MM` in UTC. */
const due = (at: string): { due_date: string; due_time: string } => ({ due_date: at.slice(0, 10), due_time: at.slice(11, 16) });

function taskBody(task: New<Task>): Record<string, unknown> {
  const marks: Record<string, string | boolean> = {
    ...(task.priority !== "normal" && { priority: task.priority }),
    ...(task.dueAt === undefined ? { nodue: true } : { due: task.dueAt }),
    ...(task.assigneeId === undefined && { unassigned: true }),
  };
  return {
    subject: task.title,
    done: task.status === "done",
    ...(task.assigneeId !== undefined && { owner_id: Number(task.assigneeId) }),
    ...(task.dueAt !== undefined && due(task.dueAt)),
    note: toHtml(withMarks(task.description ?? "", marks)),
  };
}

function appointmentBody(item: New<Appointment>, written: string): Record<string, unknown> {
  const length = Math.round((Date.parse(item.endsAt) - Date.parse(item.startsAt)) / 60_000);
  const marks: Record<string, string | boolean> = {
    ...(item.status !== "scheduled" && item.status !== "completed" && { status: item.status }),
    ...(Object.keys(item.customFields).length > 0 && { fields: toJson(item.customFields, "The custom fields") }),
  };
  return {
    subject: item.title,
    ...(item.ownerId !== undefined && { owner_id: Number(item.ownerId) }),
    ...due(item.startsAt),
    duration: `${String(Math.floor(length / 60)).padStart(2, "0")}:${String(length % 60).padStart(2, "0")}`,
    location: item.location === undefined ? null : { value: item.location },
    done: item.status === "completed" || item.status === "no_show" || item.status === "cancelled",
    note: toHtml(withMarks(written, marks)),
  };
}

/** The keys of a request body whose value is not the same as before. */
function difference(after: Record<string, unknown>, before: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(after).filter(([key, value]) => JSON.stringify(value) !== JSON.stringify(before[key])));
}
