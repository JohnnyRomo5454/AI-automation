import {
  createLogger,
  mergedInto,
  MERGED_INTO_FIELD,
  normalizeEmail,
  normalizePhone,
  properName,
  type AiAdapter,
  type Contact,
  type CrmAdapter,
  type CustomFieldValue,
  type Logger,
} from "../../../src/core/index.ts";
import { parseConfig, type CleanupConfig } from "./config.ts";
import { findDuplicates, stillAlike, type DuplicateGroup } from "./duplicates.ts";
import { Suggester, type SuggestionSource } from "./suggest.ts";

export type CleanField = "firstName" | "lastName" | "email" | "phone" | "company" | "language";

export interface Change {
  id: string;
  contactId: string;
  name: string;
  field: CleanField;
  from?: string;
  to: string;
  /** `format` keeps the meaning. A `suggestion` adds or replaces information: somebody should read it. */
  kind: "format" | "suggestion";
  source: SuggestionSource | "rule";
  reason: string;
}

export interface Issue {
  contactId: string;
  name: string;
  field: "email" | "phone";
  value: string;
  problem: string;
}

export interface Plan {
  generatedAt: string;
  contacts: number;
  changes: Change[];
  duplicates: DuplicateGroup[];
  /** Things no rule can fix. */
  issues: Issue[];
  /** Name of every contact that appears above. */
  names: Record<string, string>;
  /** Contacts with an empty company or language whose messages were left for another run: see `suggestions.maxContacts`. */
  unread: number;
}

export interface ApplyOptions {
  /** Without it nothing is written. */
  confirm?: boolean;
  /** Also apply the suggestions. */
  suggestions?: boolean;
  /** Ids of `review` duplicate groups that a person accepted. */
  merge?: readonly string[];
  /** Ids of changes and groups to leave out. */
  skip?: readonly string[];
}

export interface ApplyReport {
  dryRun: boolean;
  applied: Change[];
  merged: { groupId: string; keptId: string; duplicateIds: string[] }[];
  /** The contact is no longer as it was when the plan was made. */
  stale: string[];
  failed: { id: string; error: unknown }[];
}

export interface CrmCleanupOptions {
  crm: CrmAdapter;
  ai: AiAdapter;
  /** Raw or parsed config. Validated here. */
  config?: unknown;
  logger?: Logger;
  now?: () => Date;
}

const FILL = ["lastName", "email", "phone", "company", "language", "source", "ownerId"] as const;

export const contactName = ({ firstName, lastName }: Pick<Contact, "firstName" | "lastName">): string => [firstName, lastName].filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
/** The value as the CRM holds it: a real adapter may read a phone already formatted. */
const stored = (contact: Contact, field: CleanField): string | undefined =>
  field === "email" || field === "phone" ? (contact.asStored?.[field] ?? contact[field]) : contact[field];

export class CrmCleanup {
  readonly #crm: CrmAdapter;
  readonly #ai: AiAdapter;
  readonly #config: CleanupConfig;
  readonly #logger: Logger;
  readonly #now: () => Date;

  constructor(options: CrmCleanupOptions) {
    this.#crm = options.crm;
    this.#ai = options.ai;
    this.#config = parseConfig(options.config);
    this.#logger = options.logger ?? createLogger({ scope: "crm-cleanup" });
    this.#now = options.now ?? (() => new Date());
  }

  /** The dry run: reads the CRM and says what would change. Writes nothing. */
  async plan(): Promise<Plan> {
    const contacts = (await this.#crm.listContacts()).filter((contact) => mergedInto(contact) === undefined);
    const [leads, deals, stages] = await Promise.all([this.#crm.listLeads(), this.#crm.listDeals(), this.#crm.listStages()]);
    const changes: Change[] = [];
    const issues: Issue[] = [];
    const suggester = new Suggester({ crm: this.#crm, ai: this.#ai, config: this.#config, logger: this.#logger, contacts, leads });

    for (const contact of contacts) {
      const name = contactName({ firstName: properName(contact.firstName), ...(contact.lastName !== undefined && { lastName: properName(contact.lastName, { isLastName: true }) }) });
      const own = new Map<CleanField, Change>();
      const add = (change: Omit<Change, "id" | "contactId" | "name">): void => {
        // A typo fix and a format fix of the same field: the suggestion says it all.
        own.delete(change.field);
        own.set(change.field, { id: `${contact.id}:${change.field}`, contactId: contact.id, name, ...change });
      };
      this.#format(contact, add);
      this.#check(contact, name, issues);
      for (const { field, to, source, reason } of await suggester.suggest(contact)) {
        const from = stored(contact, field);
        add({ field, ...(from !== undefined && { from }), to, kind: "suggestion", source, reason });
      }
      changes.push(...own.values());
    }

    const duplicates = findDuplicates(contacts, { leads, deals, stages }, this.#config);
    const mentioned = new Set([...changes.map((change) => change.contactId), ...duplicates.flatMap((group) => group.contactIds)]);
    const names = Object.fromEntries(contacts.filter((contact) => mentioned.has(contact.id)).map((contact) => [contact.id, contactName(contact)]));
    return { generatedAt: this.#now().toISOString(), contacts: contacts.length, changes, duplicates, issues, names, unread: suggester.unread };
  }

  /** Writes the plan. Values that changed since the plan was made are left alone. */
  async apply(plan: Plan, options: ApplyOptions = {}): Promise<ApplyReport> {
    const report: ApplyReport = { dryRun: options.confirm !== true, applied: [], merged: [], stale: [], failed: [] };
    if (report.dryRun) return report;
    const skip = new Set(options.skip);
    const wanted = plan.changes.filter((change) => (change.kind === "format" || options.suggestions === true) && !skip.has(change.id));

    for (const contactId of new Set(wanted.map((change) => change.contactId))) {
      try {
        await this.#applyChanges(contactId, wanted.filter((change) => change.contactId === contactId), report);
      } catch (error) {
        this.#logger.error("Contact could not be cleaned", { contactId, error });
        report.failed.push({ id: contactId, error });
      }
    }
    const merge = new Set(options.merge);
    for (const group of plan.duplicates) {
      if (skip.has(group.id) || (group.confidence === "review" && !merge.has(group.id))) continue;
      try {
        await this.#merge(group, report);
      } catch (error) {
        this.#logger.error("Duplicates could not be merged", { groupId: group.id, error });
        report.failed.push({ id: group.id, error });
      }
    }
    return report;
  }

  #format(contact: Contact, add: (change: Omit<Change, "id" | "contactId" | "name">) => void): void {
    const format = (field: CleanField, to: string | undefined, reason: string): void => {
      const from = stored(contact, field);
      if (from !== undefined && to !== undefined && to !== "" && to !== from) add({ field, from, to, kind: "format", source: "rule", reason });
    };
    const fixCase = this.#config.fixNameCase;
    format("firstName", properName(contact.firstName, { fixCase }), "Capitals and spaces");
    format("lastName", contact.lastName === undefined ? undefined : properName(contact.lastName, { fixCase, isLastName: true }), "Capitals and spaces");
    format("email", normalizeEmail(stored(contact, "email")), "Lowercase, no spaces");
    format("phone", normalizePhone(stored(contact, "phone"), this.#config.phone), "International format (E.164)");
  }

  #check(contact: Contact, name: string, issues: Issue[]): void {
    const issue = (field: Issue["field"], value: string, problem: string): void => void issues.push({ contactId: contact.id, name, field, value, problem });
    if (contact.email !== undefined && normalizeEmail(contact.email) === undefined) issue("email", contact.email, "Not a valid email");
    if (contact.phone !== undefined && normalizePhone(contact.phone, this.#config.phone) === undefined) issue("phone", contact.phone, "Not a complete phone number");
  }

  async #applyChanges(contactId: string, changes: readonly Change[], report: ApplyReport): Promise<void> {
    const contact = await this.#crm.getContact(contactId);
    const current = changes.filter((change) => stored(contact, change.field) === change.from && mergedInto(contact) === undefined);
    report.stale.push(...changes.filter((change) => !current.includes(change)).map((change) => change.id));
    if (current.length === 0) return;
    await this.#crm.updateContact(contactId, Object.fromEntries(current.map((change) => [change.field, change.to])));
    report.applied.push(...current);
    // The old values stay written: any change can be undone by hand.
    const lines = current.map((change) => `${change.field}: ${change.from ?? "(empty)"} → ${change.to}${change.kind === "suggestion" ? ` (suggested: ${change.reason})` : ""}`);
    await this.#note(contactId, ["CRM cleanup", ...lines].join("\n"));
  }

  /**
   * The CRM interface cannot delete or move records, so merging means: complete the contact that stays,
   * mark the others and leave one task to delete them in the CRM. Running it again does nothing.
   */
  async #merge(group: DuplicateGroup, report: ApplyReport): Promise<void> {
    const [kept, ...others] = await Promise.all(group.contactIds.map((id) => this.#crm.getContact(id)));
    if (!kept || mergedInto(kept) !== undefined) {
      report.stale.push(group.id);
      return;
    }
    const open = others.filter((other) => mergedInto(other) === undefined);
    const duplicates = open.filter((other) => [kept, ...open].some((one) => one.id !== other.id && stillAlike(one, other, this.#config)));
    if (duplicates.length === 0) {
      report.stale.push(group.id);
      return;
    }

    const { tag, numberConsentTags } = this.#config.duplicates;
    const all = [kept, ...duplicates];
    // One of them asked not to be contacted: that goes to every copy.
    const doNotContact = all.some((contact) => contact.doNotContact);
    const fill = Object.fromEntries(
      FILL.flatMap((field) => {
        const value = kept[field] ? undefined : duplicates.map((other) => other[field]).find(Boolean);
        return value ? [[field, value]] : [];
      }),
    );
    const customFields: Record<string, CustomFieldValue> = {};
    for (const other of duplicates) {
      for (const [key, value] of Object.entries(other.customFields)) if (!(key in kept.customFields)) customFields[key] ??= value;
    }
    const number = (value: string | undefined): string | undefined => normalizePhone(value, this.#config.phone);
    const phone = number(kept.phone ?? fill.phone);
    const carried = duplicates.flatMap((other) => other.tags.filter((item) => !numberConsentTags.includes(item) || (phone !== undefined && number(other.phone) === phone)));
    const tags = [...new Set([...kept.tags, ...carried])].filter((item) => item !== tag);
    await this.#crm.updateContact(kept.id, { ...fill, tags, customFields, ...(doNotContact && { doNotContact }) });

    const lost = duplicates.flatMap((other) => {
      const values = (["email", "phone", "company"] as const).flatMap((field) => (other[field] && other[field] !== (kept[field] ?? fill[field]) ? [`${field} ${other[field]}`] : []));
      return [`${contactName(other)} (${other.id})${values.length > 0 ? `: also had ${values.join(", ")}` : ""}`];
    });
    await this.#note(kept.id, [`CRM cleanup · Merged duplicates (${group.reason})`, ...lost].join("\n"));
    for (const other of duplicates) {
      await this.#crm.updateContact(other.id, {
        tags: [...new Set([...other.tags, tag])],
        customFields: { [MERGED_INTO_FIELD]: kept.id },
        ...(doNotContact && { doNotContact }),
      });
      await this.#note(other.id, `CRM cleanup · Duplicate of ${contactName(kept)} (${kept.id}). Use that one.`);
    }
    await this.#task(kept, duplicates);
    report.merged.push({ groupId: group.id, keptId: kept.id, duplicateIds: duplicates.map((other) => other.id) });
  }

  async #task(kept: Contact, duplicates: readonly Contact[]): Promise<void> {
    const target = { type: "contact", id: kept.id } as const;
    const title = `Delete duplicates of ${contactName(kept)}`;
    if ((await this.#crm.listTasks({ target, status: "open" })).some((task) => task.title === title)) return;
    await this.#crm.createTask({
      title,
      description: `Move their leads and deals to this contact in your CRM, then delete: ${duplicates.map((other) => other.id).join(", ")}.`,
      target,
      priority: "low",
      ...(kept.ownerId !== undefined && { assigneeId: kept.ownerId }),
    });
  }

  async #note(contactId: string, body: string): Promise<void> {
    await this.#crm.createNote({ target: { type: "contact", id: contactId }, body });
  }
}
