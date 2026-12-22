/**
 * Common CRM model. Every adapter (mock, HubSpot, Pipedrive...) maps its own
 * objects to these types, so modules never see provider-specific fields.
 * Dates are ISO 8601 strings in UTC; money is a decimal amount plus an ISO 4217 code.
 */

export type LeadStatus = "new" | "contacted" | "qualified" | "unqualified" | "converted";
export type LeadScore = "hot" | "warm" | "cold";
export type AppointmentStatus = "scheduled" | "confirmed" | "completed" | "cancelled" | "no_show";
export type StageKind = "open" | "won" | "lost";

export interface Entity {
  readonly id: string;
  readonly createdAt: string;
  updatedAt: string;
}

export interface User {
  readonly id: string;
  name: string;
  email: string;
  phone?: string;
  active: boolean;
}

export interface Contact extends Entity {
  firstName: string;
  lastName: string;
  email?: string;
  /** E.164, e.g. +13055550101 */
  phone?: string;
  company?: string;
  ownerId?: string;
  tags: string[];
  customFields: Record<string, string>;
}

export interface Lead extends Entity {
  contactId: string;
  /** Where it came from: "web_form", "facebook_lead_ads"... */
  source: string;
  message?: string;
  status: LeadStatus;
  score?: LeadScore;
  ownerId?: string;
  lastContactedAt?: string;
  customFields: Record<string, string>;
}

export interface Stage {
  readonly id: string;
  name: string;
  order: number;
  kind: StageKind;
}

export interface Deal extends Entity {
  contactId: string;
  title: string;
  amount: number;
  currency: string;
  stageId: string;
  ownerId?: string;
  /** Set when the deal enters a won or lost stage. */
  closedAt?: string;
  customFields: Record<string, string>;
}

export interface RecordRef {
  type: "contact" | "lead" | "deal";
  id: string;
}

export interface Note {
  readonly id: string;
  readonly createdAt: string;
  about: RecordRef;
  body: string;
  authorId?: string;
}

export interface Task extends Entity {
  title: string;
  description?: string;
  about?: RecordRef;
  assigneeId?: string;
  dueAt?: string;
  completedAt?: string;
}

export interface Appointment extends Entity {
  contactId: string;
  title: string;
  startsAt: string;
  endsAt: string;
  status: AppointmentStatus;
  ownerId?: string;
  location?: string;
  /** Id in the calendar system (Cal.com, Calendly...). */
  externalId?: string;
}

/** Fields the CRM sets by itself are left out of the "new record" types. */
type Auto = "id" | "createdAt" | "updatedAt";

export type NewContact = Omit<Contact, Auto | "tags" | "customFields"> &
  Partial<Pick<Contact, "tags" | "customFields">>;
export type NewLead = Omit<Lead, Auto | "status" | "customFields"> &
  Partial<Pick<Lead, "status" | "customFields">>;
export type NewDeal = Omit<Deal, Auto | "closedAt" | "customFields"> &
  Partial<Pick<Deal, "customFields">>;
export type NewNote = Omit<Note, "id" | "createdAt">;
export type NewTask = Omit<Task, Auto | "completedAt">;
export type NewAppointment = Omit<Appointment, Auto | "status"> &
  Partial<Pick<Appointment, "status">>;

export type ContactPatch = Partial<Omit<Contact, Auto>>;
export type LeadPatch = Partial<Omit<Lead, Auto | "contactId">>;
export type DealPatch = Partial<Omit<Deal, Auto | "contactId" | "closedAt">>;
export type TaskPatch = Partial<Omit<Task, Auto>>;
export type AppointmentPatch = Partial<Omit<Appointment, Auto | "contactId">>;

/** Every event carries the full record as it was right after the change. */
export interface CrmEventMap {
  "contact.created": Contact;
  "contact.updated": Contact;
  "contact.merged": { contact: Contact; mergedId: string };
  "lead.created": Lead;
  "lead.updated": Lead;
  "deal.created": Deal;
  "deal.updated": Deal;
  "deal.stage_changed": { deal: Deal; fromStageId: string; toStageId: string };
  "note.created": Note;
  "task.created": Task;
  "task.updated": Task;
  "task.completed": Task;
  "appointment.created": Appointment;
  "appointment.updated": Appointment;
}

export type CrmEventType = keyof CrmEventMap;

export type CrmEvent<T extends CrmEventType = CrmEventType> = {
  [K in T]: { readonly id: string; readonly type: K; readonly occurredAt: string; readonly data: CrmEventMap[K] };
}[T];

export type CrmEventHandler<T extends CrmEventType = CrmEventType> = (event: CrmEvent<T>) => void | Promise<void>;
