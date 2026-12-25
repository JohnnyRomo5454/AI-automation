/** Empty fields that can be worked out from what is already in the CRM. Everything here is a suggestion. */
import {
  detectLanguage,
  fold,
  normalizeEmail,
  properName,
  repliesIn,
  safeValue,
  withoutContactData,
  withTimeout,
  type AiAdapter,
  type Contact,
  type CrmAdapter,
  type Lead,
  type Logger,
} from "../../../src/core/index.ts";
import type { CleanupConfig } from "./config.ts";

export type SuggestionSource = "other_contact" | "ai" | "email_domain" | "email_address" | "messages" | "typo";

export interface Suggestion {
  field: "company" | "lastName" | "language" | "email";
  to: string;
  source: SuggestionSource;
  reason: string;
}

const domainOf = (contact: Contact): string | undefined => normalizeEmail(contact.email)?.split("@")[1];

export interface SuggesterOptions {
  crm: CrmAdapter;
  ai: AiAdapter;
  config: CleanupConfig;
  logger: Logger;
  contacts: readonly Contact[];
  leads: readonly Lead[];
}

/** One run over all the contacts. What they share is worked out once, so the time grows with the contacts and not faster. */
export class Suggester {
  readonly #options: SuggesterOptions;
  readonly #leads = new Map<string, Lead[]>();
  /** The companies written in the contacts of each email domain, without repeating the ones that only change in capitals or accents. */
  readonly #companies = new Map<string, Map<string, string>>();
  /** Whose messages and notes are read. It costs requests and AI, so each run has a limit and starts with what changed last. */
  readonly #read: ReadonlySet<string>;
  /** Contacts with something to look for that did not fit in this run. */
  readonly unread: number;

  constructor(options: SuggesterOptions) {
    this.#options = options;
    const { contacts, leads, config } = options;
    for (const lead of leads) {
      const own = this.#leads.get(lead.contactId);
      if (own) own.push(lead);
      else this.#leads.set(lead.contactId, [lead]);
    }
    for (const contact of contacts) {
      const [domain, company] = [domainOf(contact), contact.company?.trim()];
      if (domain === undefined || !company) continue;
      const names = this.#companies.get(domain) ?? new Map<string, string>();
      if (!names.has(fold(company))) names.set(fold(company), company);
      this.#companies.set(domain, names);
    }
    const wanted = config.suggestions.enabled ? contacts.filter((contact) => !contact.company || !contact.language) : [];
    const newest = [...wanted].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, config.suggestions.maxContacts);
    this.#read = new Set(newest.map((contact) => contact.id));
    this.unread = wanted.length - newest.length;
  }

  async suggest(contact: Contact): Promise<Suggestion[]> {
    const { config } = this.#options;
    if (!config.suggestions.enabled) return [];
    const suggestions: Suggestion[] = [];
    const email = normalizeEmail(contact.email);
    const [local = "", domain] = email?.split("@") ?? [];

    const fixed = domain === undefined ? undefined : config.suggestions.emailTypos[domain];
    if (fixed !== undefined) suggestions.push({ field: "email", to: `${local}@${fixed}`, source: "typo", reason: `"${domain}" looks like a typo of "${fixed}"` });

    const business = domain !== undefined && fixed === undefined && !config.suggestions.freeEmailDomains.includes(domain) ? domain : undefined;
    const { said, all } = this.#read.has(contact.id) ? await this.#evidence(contact) : { said: "", all: "" };

    if (!contact.company) {
      const known = business === undefined ? undefined : this.#companyOfColleagues(business);
      if (known !== undefined) suggestions.push({ field: "company", to: known, source: "other_contact", reason: `Others with @${business} work there` });
      else {
        const written = await this.#companyFromText(all);
        if (written !== undefined) suggestions.push({ field: "company", to: written, source: "ai", reason: "Written in their messages or notes" });
        else if (business !== undefined) {
          const label = business.split(".")[0] ?? "";
          if (label.length > 2) suggestions.push({ field: "company", to: properName(label.replace(/[-_]+/g, " ")), source: "email_domain", reason: `From the email domain ${business}` });
        }
      }
    }

    if (!contact.lastName) {
      const match = /^(\p{L}+)[._](\p{L}{2,})$/u.exec(local);
      if (match && fold(match[1]!) === fold(contact.firstName)) {
        suggestions.push({ field: "lastName", to: properName(match[2]!, { isLastName: true }), source: "email_address", reason: "Their email is first.last" });
      }
    }

    if (!contact.language && said !== "") {
      // Both fallbacks must agree: otherwise the text has no clue.
      const language = detectLanguage(said, "en");
      if (language === detectLanguage(said, "es")) suggestions.push({ field: "language", to: language, source: "messages", reason: "The language they wrote in" });
    }
    return suggestions;
  }

  /** What the person wrote and what the team noted. Notes of the automation are left out: they name your company. */
  async #evidence(contact: Contact): Promise<{ said: string; all: string }> {
    const own = this.#leads.get(contact.id) ?? [];
    const targets = [{ type: "contact" as const, id: contact.id }, ...own.map((lead) => ({ type: "lead" as const, id: lead.id }))];
    const notes = (await Promise.all(targets.map((target) => this.#options.crm.listNotes(target)))).flat();
    const said = [...own.map((lead) => lead.message ?? ""), ...repliesIn(notes)].filter(Boolean).join("\n");
    const team = notes.filter((note) => note.authorId !== undefined).map((note) => note.body);
    return { said, all: [said, ...team].filter(Boolean).join("\n") };
  }

  async #companyFromText(text: string): Promise<string | undefined> {
    const { ai, config, logger } = this.#options;
    if (!config.ai.enabled || text === "") return undefined;
    try {
      const request = {
        text: withoutContactData(text.slice(-3000)),
        fields: { company: { type: "text" as const, description: "The company this customer says they work for or own", aliases: ["empresa", "business", "negocio"] } },
      };
      const { company } = await withTimeout(ai.extract(request), config.ai.timeoutMs);
      const value = safeValue(company ?? undefined);
      // Only what is really written there: a model that guesses a company is worse than an empty field.
      return value !== undefined && fold(text).includes(fold(value)) ? value : undefined;
    } catch (error) {
      logger.warn("AI could not read the notes", { error });
      return undefined;
    }
  }

  /** Only when everybody with that domain has the same one. */
  #companyOfColleagues(domain: string): string | undefined {
    const names = [...(this.#companies.get(domain)?.values() ?? [])];
    return names.length === 1 ? names[0] : undefined;
  }
}
