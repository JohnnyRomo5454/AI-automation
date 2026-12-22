import type {
  Appointment, AppointmentPatch, AppointmentStatus, Contact, ContactPatch, CrmEventHandler, CrmEventType,
  Deal, DealPatch, Lead, LeadPatch, LeadScore, LeadStatus, NewAppointment, NewContact, NewDeal, NewLead,
  NewNote, NewTask, Note, RecordRef, Stage, Task, TaskPatch, User,
} from "./types.js";

export interface LeadFilter {
  contactId?: string;
  ownerId?: string;
  status?: LeadStatus | readonly LeadStatus[];
  score?: LeadScore;
  /** Inclusive. */
  createdFrom?: string;
  /** Exclusive. */
  createdTo?: string;
}

export interface DealFilter {
  contactId?: string;
  ownerId?: string;
  stageId?: string;
}

export interface TaskFilter {
  assigneeId?: string;
  about?: RecordRef;
  completed?: boolean;
}

export interface AppointmentFilter {
  contactId?: string;
  ownerId?: string;
  status?: AppointmentStatus | readonly AppointmentStatus[];
  externalId?: string;
  /** Start time, inclusive. */
  startsFrom?: string;
  /** Start time, exclusive. */
  startsTo?: string;
}

/**
 * The only door between modules and a CRM. Pagination, auth, rate limits and
 * field mapping are the adapter's problem; modules just see the common model.
 *
 * - `get*`, `update*` and any call that points to a missing record reject with `CrmNotFoundError`.
 * - `find*` returns `null` when nothing matches.
 * - In patches, a key set to `undefined` clears an optional field; a missing key leaves it alone.
 */
export interface CrmAdapter {
  readonly name: string;

  /** Looks up by email first, then by phone. Inputs are normalized. */
  findContact(by: { email?: string; phone?: string }): Promise<Contact | null>;
  getContact(id: string): Promise<Contact>;
  listContacts(): Promise<Contact[]>;
  createContact(input: NewContact): Promise<Contact>;
  updateContact(id: string, patch: ContactPatch): Promise<Contact>;
  /** Moves everything from the duplicate to the primary contact and deletes the duplicate. */
  mergeContacts(primaryId: string, duplicateId: string): Promise<Contact>;

  getLead(id: string): Promise<Lead>;
  listLeads(filter?: LeadFilter): Promise<Lead[]>;
  createLead(input: NewLead): Promise<Lead>;
  updateLead(id: string, patch: LeadPatch): Promise<Lead>;

  listStages(): Promise<Stage[]>;
  getDeal(id: string): Promise<Deal>;
  listDeals(filter?: DealFilter): Promise<Deal[]>;
  createDeal(input: NewDeal): Promise<Deal>;
  updateDeal(id: string, patch: DealPatch): Promise<Deal>;

  addNote(input: NewNote): Promise<Note>;
  listNotes(about: RecordRef): Promise<Note[]>;

  listTasks(filter?: TaskFilter): Promise<Task[]>;
  createTask(input: NewTask): Promise<Task>;
  updateTask(id: string, patch: TaskPatch): Promise<Task>;
  completeTask(id: string): Promise<Task>;

  getAppointment(id: string): Promise<Appointment>;
  listAppointments(filter?: AppointmentFilter): Promise<Appointment[]>;
  createAppointment(input: NewAppointment): Promise<Appointment>;
  updateAppointment(id: string, patch: AppointmentPatch): Promise<Appointment>;

  listUsers(): Promise<User[]>;

  /** Subscribes to one event type, or to all with "*". Returns the unsubscribe function. */
  on<T extends CrmEventType>(type: T, handler: CrmEventHandler<T>): () => void;
  on(type: "*", handler: CrmEventHandler): () => void;
}
