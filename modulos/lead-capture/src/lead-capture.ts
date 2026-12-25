import {
  compatibleNames,
  createLogger,
  KeyedQueue,
  mergedInto,
  nameParts,
  normalizeEmail,
  normalizePhone,
  REPLIED_AT_FIELD,
  withTimeout,
  type AiAdapter,
  type Classification,
  type Contact,
  type CrmAdapter,
  type Lead,
  type LeadScore,
  type Logger,
  type RecordRef,
  type UpdateContact,
} from "../../../src/core/index.ts";
import { parseConfig, type LeadCaptureConfig } from "./config.ts";
import { MemoryAssignmentStore, RoundRobin, type AssignmentStore } from "./round-robin.ts";
import { normalizeFacebookLead, normalizeWebForm, readFacebookWebhook, type IncomingLead } from "./sources.ts";

export interface CapturedLead {
  /**
   * - `created`: new contact and lead
   * - `updated`: we already knew this person
   * - `repeated`: the source sent the same entry again; nothing was written
   */
  status: "created" | "updated" | "repeated";
  contactId: string;
  leadId: string;
  ownerId?: string;
  /** Score of this message. Missing when AI is off, failed, or there was no message. */
  score?: Classification<LeadScore>;
  /** Urgent task created for a hot lead. */
  taskId?: string;
}

export interface RejectedLead {
  status: "rejected";
  reason: "spam" | "no_contact_data";
}

export type CaptureResult = CapturedLead | RejectedLead;

export interface FacebookResult {
  leadgenId: string;
  result?: CaptureResult;
  /** This one failed. Answer the webhook with an error so Meta sends it again: the ones already saved are skipped. */
  error?: unknown;
}

export interface LeadCaptureOptions {
  crm: CrmAdapter;
  ai: AiAdapter;
  /** Raw or parsed config. Validated here. */
  config?: unknown;
  /** Defaults to memory, which starts over on restart. */
  store?: AssignmentStore;
  /** Reads a lead from the Graph API: GET /{leadgen_id}. Needed only for Facebook. */
  fetchFacebookLead?: (leadgenId: string) => Promise<unknown>;
  logger?: Logger;
  now?: () => Date;
}

const HEAT: Record<LeadScore, number> = { cold: 1, warm: 2, hot: 3 };
const LABELS = ["hot", "warm", "cold"] as const satisfies readonly LeadScore[];
/** Custom field of the lead with the entries already processed. */
const ENTRIES_FIELD = "lead_capture_entries";
const MIN_PHONE_DIGITS = 7;

const isOpen = (lead: Lead): boolean => lead.status !== "converted" && lead.status !== "unqualified";

/** Contact details after cleaning, plus what could not be used. */
interface CleanLead extends IncomingLead {
  warnings: string[];
}

export class LeadCapture {
  readonly #crm: CrmAdapter;
  readonly #ai: AiAdapter;
  readonly #config: LeadCaptureConfig;
  readonly #roundRobin: RoundRobin;
  readonly #fetchFacebookLead: LeadCaptureOptions["fetchFacebookLead"];
  readonly #logger: Logger;
  readonly #now: () => Date;
  /** Several people at once, and one entry of each person at a time: two together must not create two contacts. */
  readonly #queue: KeyedQueue;

  constructor(options: LeadCaptureOptions) {
    this.#crm = options.crm;
    this.#ai = options.ai;
    this.#config = parseConfig(options.config);
    this.#queue = new KeyedQueue({ concurrency: this.#config.concurrency });
    this.#logger = options.logger ?? createLogger({ scope: "lead-capture" });
    this.#fetchFacebookLead = options.fetchFacebookLead;
    this.#now = options.now ?? (() => new Date());
    this.#roundRobin = new RoundRobin(
      this.#crm,
      options.store ?? new MemoryAssignmentStore(),
      this.#config.assignment,
      this.#logger,
    );
  }

  /** Body of a website form webhook. */
  async captureWebForm(payload: unknown, source?: string): Promise<CaptureResult> {
    return this.capture(normalizeWebForm(payload, this.#config.form, source));
  }

  /** Body of a Facebook Lead Ads webhook. It can bring several leads; one failing does not stop the rest. */
  async captureFacebook(payload: unknown): Promise<FacebookResult[]> {
    const fetchLead = this.#fetchFacebookLead;
    if (!fetchLead) throw new Error("Facebook leads need the fetchFacebookLead option");
    return Promise.all(
      readFacebookWebhook(payload).map(async (leadgenId): Promise<FacebookResult> => {
        try {
          const lead = normalizeFacebookLead(await fetchLead(leadgenId), this.#config.form);
          return { leadgenId, result: await this.capture(lead) };
        } catch (error) {
          this.#logger.error("Facebook lead failed", { leadgenId, error });
          return { leadgenId, error };
        }
      }),
    );
  }

  /** Entry point for any other source, once converted to `IncomingLead`. */
  async capture(incoming: IncomingLead): Promise<CaptureResult> {
    if (incoming.spam) return this.#reject(incoming, "spam");
    const entry = this.#clean(incoming);
    const person = [entry.email, entry.phone].filter((key) => key !== undefined);
    if (person.length === 0) return this.#reject(incoming, "no_contact_data");
    return this.#queue.add(person, () => this.#process(entry));
  }

  async #process(entry: CleanLead): Promise<CaptureResult> {

    const { contact: found, other } = await this.#findContact(entry);
    const known = found && (await this.#keptOne(found));
    // The leads of a merged duplicate stay with it until a person moves them.
    const ids = [...new Set([found?.id, known?.id])].filter((id) => id !== undefined);
    const leads = (await Promise.all(ids.map((contactId) => this.#crm.listLeads({ contactId })))).flat();

    const entryKey = entry.externalId === undefined ? undefined : `${entry.source}:${entry.externalId}`;
    const processed = entryKey === undefined ? undefined : leads.find((lead) => this.#entries(lead).includes(entryKey));
    if (known && processed) {
      return {
        status: "repeated",
        contactId: known.id,
        leadId: processed.id,
        ...(processed.ownerId !== undefined && { ownerId: processed.ownerId }),
      };
    }

    // Saved before calling the AI: a slow or broken model must never cost a lead.
    const openLead = leads.findLast(isOpen);
    const ownerId = await this.#chooseOwner(openLead?.ownerId ?? known?.ownerId);
    const contact = known ? await this.#completeContact(known, entry, ownerId) : await this.#createContact(entry, ownerId);
    const lead = openLead ?? (await this.#createLead(contact, entry, ownerId));

    const { score, problem } = await this.#score(entry);
    if (other) entry.warnings.push(`Possible duplicate: ${other.id} has the same phone.`);
    if (contact.doNotContact) entry.warnings.push("This contact asked not to be contacted. Check before replying.");
    if (ownerId === undefined) entry.warnings.push("Nobody was available to take this lead.");

    const target: RecordRef = { type: "lead", id: lead.id };
    await this.#crm.createNote({ target, body: this.#noteBody(entry, known !== undefined, score, problem) });
    const taskId = score?.label === "hot" ? await this.#createUrgentTask(target, contact, entry, ownerId) : undefined;

    // Last on purpose: if a step above fails, the source can send the entry again and it will be completed.
    const hotter = score && HEAT[score.label] > (lead.score ? HEAT[lead.score] : 0);
    const customFields = {
      ...(entryKey !== undefined && { [ENTRIES_FIELD]: [...this.#entries(lead), entryKey].join(" ") }),
      // Writing again while the lead is open is an answer: follow-ups stop and somebody owes them a reply.
      ...(openLead && { [REPLIED_AT_FIELD]: this.#now().toISOString() }),
    };
    await this.#crm.updateLead(lead.id, {
      ...(ownerId !== undefined && { ownerId }),
      ...(hotter && { score: score.label }),
      ...(Object.keys(customFields).length > 0 && { customFields }),
    });

    const status = known ? "updated" : "created";
    this.#logger.info("Lead captured", { status, leadId: lead.id, source: entry.source, score: score?.label });
    return {
      status,
      contactId: contact.id,
      leadId: lead.id,
      ...(ownerId !== undefined && { ownerId }),
      ...(score && { score }),
      ...(taskId !== undefined && { taskId }),
    };
  }

  #reject(incoming: IncomingLead, reason: RejectedLead["reason"]): RejectedLead {
    this.#logger.warn("Lead rejected", { reason, source: incoming.source, externalId: incoming.externalId });
    return { status: "rejected", reason };
  }

  #entries(lead: Lead): string[] {
    const value = lead.customFields[ENTRIES_FIELD];
    return typeof value === "string" ? value.split(" ").filter(Boolean) : [];
  }

  /** Normalizes email and phone. What cannot be used goes to the note, so nothing typed is lost. */
  #clean(incoming: IncomingLead): CleanLead {
    const { email: rawEmail, phone: rawPhone, externalId, ...rest } = incoming;
    const warnings: string[] = [];

    const email = normalizeEmail(rawEmail);
    if (rawEmail?.trim() && email === undefined) warnings.push(`Email looks wrong: "${rawEmail.trim()}".`);

    let phone = normalizePhone(rawPhone, this.#config.phone);
    if (rawPhone?.trim() && phone === undefined) {
      warnings.push(`Phone could not be verified: "${rawPhone.trim()}".`);
      // Someone can still read it and dial it.
      if (rawPhone.replace(/\D/g, "").length >= MIN_PHONE_DIGITS) phone = rawPhone.trim();
    }

    return {
      ...rest,
      ...(externalId !== undefined && { externalId: externalId.replace(/\s+/g, "_") }),
      ...(email !== undefined && { email }),
      ...(phone !== undefined && { phone }),
      warnings,
    };
  }

  /** Email first, because families and offices share phones. `other` is a second contact with the same phone. */
  async #findContact(entry: CleanLead): Promise<{ contact?: Contact; other?: Contact }> {
    const { email, phone } = entry;
    const [byEmail] = email === undefined ? [] : await this.#crm.listContacts({ email });
    const samePhone = phone === undefined ? [] : await this.#crm.listContacts({ phone });
    const contact = byEmail ?? samePhone.find((one) => this.#isSamePerson(one, entry));
    const other = samePhone.find(({ id }) => id !== contact?.id);
    return { ...(contact && { contact }), ...(other && { other }) };
  }

  /** Only the phone matches. With another email and another name it is another person, and the answer must reach them. */
  #isSamePerson(contact: Contact, entry: CleanLead): boolean {
    return entry.email === undefined || contact.email === undefined || compatibleNames(nameParts(contact), this.#nameOf(entry));
  }

  #nameOf = ({ firstName = "", lastName }: CleanLead) => nameParts({ firstName, ...(lastName !== undefined && { lastName }) });

  /** A duplicate that was merged leads to the contact that was kept. */
  async #keptOne(contact: Contact): Promise<Contact> {
    const id = mergedInto(contact);
    if (id === undefined) return contact;
    return this.#crm.getContact(id).catch(() => contact);
  }

  async #isActiveUser(id: string | undefined): Promise<boolean> {
    if (id === undefined) return false;
    return (await this.#crm.listUsers({ active: true })).some((user) => user.id === id);
  }

  /** A returning person stays with their salesperson, unless that user is no longer active. */
  async #chooseOwner(currentId: string | undefined): Promise<string | undefined> {
    if (await this.#isActiveUser(currentId)) return currentId;
    const user = await this.#roundRobin.next();
    if (!user) this.#logger.warn("No active user can take the lead", { ...this.#config.assignment });
    return user?.id;
  }

  #createContact(entry: CleanLead, ownerId: string | undefined): Promise<Contact> {
    return this.#crm.createContact({
      firstName: entry.firstName?.trim() || "Unknown",
      lastName: entry.lastName,
      email: entry.email,
      phone: entry.phone,
      company: entry.company,
      source: entry.source,
      ownerId,
    });
  }

  /** Fills empty fields only. Different values are not overwritten: they go to the note for a person to decide. */
  async #completeContact(contact: Contact, entry: CleanLead, ownerId: string | undefined): Promise<Contact> {
    const changes: UpdateContact = {};
    for (const field of ["lastName", "email", "phone", "company"] as const) {
      const value = entry[field];
      if (value === undefined) continue;
      const current = contact[field];
      if (current === undefined) changes[field] = value;
      else if (this.#differs(field, current, value)) {
        entry.warnings.push(`New ${field}: "${value}" (the contact has "${current}").`);
      }
    }
    if (contact.firstName === "Unknown" && entry.firstName) changes.firstName = entry.firstName;
    else if (entry.firstName && !compatibleNames(nameParts(contact), this.#nameOf(entry))) {
      entry.warnings.push(`They wrote as "${[entry.firstName, entry.lastName].filter(Boolean).join(" ")}" (the contact is "${[contact.firstName, contact.lastName].filter(Boolean).join(" ")}").`);
    }
    // Someone may have reassigned the contact by hand: an active salesperson is never replaced.
    if (ownerId !== undefined && !(await this.#isActiveUser(contact.ownerId))) changes.ownerId = ownerId;
    return this.#crm.updateContact(contact.id, changes);
  }

  #differs(field: "lastName" | "email" | "phone" | "company", current: string, value: string): boolean {
    const clean = (text: string): string =>
      (field === "phone" ? normalizePhone(text, this.#config.phone) : undefined) ?? text.trim().toLowerCase();
    return clean(current) !== clean(value);
  }

  #createLead(contact: Contact, entry: CleanLead, ownerId: string | undefined): Promise<Lead> {
    return this.#crm.createLead({
      contactId: contact.id,
      source: entry.source,
      service: entry.service,
      message: entry.message,
      ownerId,
    });
  }

  async #score(entry: CleanLead): Promise<{ score?: Classification<LeadScore>; problem?: string }> {
    const { enabled, instructions, timeoutMs } = this.#config.ai;
    if (!enabled || entry.message === undefined) return {};
    try {
      const request = { text: entry.message, labels: LABELS, instructions, fallback: "warm" } as const;
      return { score: await withTimeout(this.#ai.classify(request), timeoutMs) };
    } catch (error) {
      this.#logger.warn("AI scoring failed, the lead was saved without a score", { error });
      return { problem: "AI score not available. Please review this lead." };
    }
  }

  #noteBody(entry: CleanLead, known: boolean, score?: Classification<LeadScore>, problem?: string): string {
    const lines = [known ? `New request from ${entry.source}` : `New lead from ${entry.source}`];
    if (entry.service !== undefined) lines.push(`Service: ${entry.service}`);
    if (entry.message !== undefined) lines.push(`Message: ${entry.message}`);
    lines.push(...Object.entries(entry.extra).map(([name, value]) => `${name}: ${value}`));
    if (score) {
      const percent = Math.round(score.confidence * 100);
      const check = score.confidence < this.#config.ai.minConfidence ? " Low confidence, please check." : "";
      lines.push(`AI score: ${score.label} (${percent}%). ${score.reason}.${check}`);
    }
    if (problem !== undefined) lines.push(problem);
    lines.push(...entry.warnings.map((warning) => `⚠ ${warning}`));
    return lines.join("\n");
  }

  /** One open urgent task per lead is enough, even if the person writes three times. */
  async #createUrgentTask(
    target: RecordRef,
    contact: Contact,
    entry: CleanLead,
    ownerId: string | undefined,
  ): Promise<string | undefined> {
    const { createTask, dueInMinutes } = this.#config.hotLead;
    if (!createTask) return undefined;
    const open = await this.#crm.listTasks({ target, status: "open" });
    if (open.some((task) => task.priority === "urgent")) return undefined;

    const task = await this.#crm.createTask({
      title: `Contact hot lead: ${[contact.firstName, contact.lastName].filter(Boolean).join(" ")}`,
      description: [
        entry.message,
        `Phone: ${contact.phone ?? "-"} · Email: ${contact.email ?? "-"}`,
        ...(contact.doNotContact ? ["⚠ This contact asked not to be contacted. Check before replying."] : []),
      ].join("\n"),
      target,
      priority: "urgent",
      dueAt: new Date(this.#now().getTime() + dueInMinutes * 60_000).toISOString(),
      assigneeId: ownerId,
    });
    return task.id;
  }
}
