/** Empty fields that can be worked out from what is already in the CRM. Everything here is a suggestion. */
import {
  detectLanguage,
  fold,
  normalizeEmail,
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
import { properName } from "./names.ts";

export type SuggestionSource = "other_contact" | "ai" | "email_domain" | "email_address" | "messages" | "typo";

export interface Suggestion {
  field: "company" | "lastName" | "language" | "email";
  to: string;
  source: SuggestionSource;
  reason: string;
}

const TYPOS: Record<string, string> = {
  "gmial.com": "gmail.com", "gmai.com": "gmail.com", "gmail.con": "gmail.com", "gmail.co": "gmail.com", "gamil.com": "gmail.com",
  "hotmial.com": "hotmail.com", "hotmail.con": "hotmail.com", "yaho.com": "yahoo.com", "yahoo.con": "yahoo.com", "outlok.com": "outlook.com",
};

const domainOf = (contact: Contact): string | undefined => normalizeEmail(contact.email)?.split("@")[1];

export interface SuggestContext {
  crm: CrmAdapter;
  ai: AiAdapter;
  config: CleanupConfig;
  logger: Logger;
  contacts: readonly Contact[];
  leads: readonly Lead[];
}

/** What the person wrote and what the team noted. Notes of the automation are left out: they name your company. */
async function evidence({ crm, leads }: SuggestContext, contact: Contact): Promise<{ said: string; all: string }> {
  const own = leads.filter((lead) => lead.contactId === contact.id);
  const targets = [{ type: "contact" as const, id: contact.id }, ...own.map((lead) => ({ type: "lead" as const, id: lead.id }))];
  const notes = (await Promise.all(targets.map((target) => crm.listNotes(target)))).flat();
  const said = [...own.map((lead) => lead.message ?? ""), ...repliesIn(notes)].filter(Boolean).join("\n");
  const team = notes.filter((note) => note.authorId !== undefined).map((note) => note.body);
  return { said, all: [said, ...team].filter(Boolean).join("\n") };
}

async function companyFromText(context: SuggestContext, text: string): Promise<string | undefined> {
  const { ai, config, logger } = context;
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

function companyOfColleagues({ contacts }: SuggestContext, contact: Contact, domain: string): string | undefined {
  const names = contacts.filter((other) => other.id !== contact.id && domainOf(other) === domain).map((other) => other.company?.trim()).filter((name) => name !== undefined && name !== "");
  return new Set(names.map((name) => fold(name!))).size === 1 ? names[0] : undefined;
}

export async function suggestFor(context: SuggestContext, contact: Contact): Promise<Suggestion[]> {
  const { config } = context;
  if (!config.suggestions.enabled) return [];
  const suggestions: Suggestion[] = [];
  const email = normalizeEmail(contact.email);
  const [local = "", domain] = email?.split("@") ?? [];

  const fixed = domain === undefined ? undefined : TYPOS[domain];
  if (fixed !== undefined) suggestions.push({ field: "email", to: `${local}@${fixed}`, source: "typo", reason: `"${domain}" looks like a typo of "${fixed}"` });

  const business = domain !== undefined && fixed === undefined && !config.suggestions.freeEmailDomains.includes(domain) ? domain : undefined;
  const { said, all } = contact.company && contact.language ? { said: "", all: "" } : await evidence(context, contact);

  if (!contact.company) {
    const known = business === undefined ? undefined : companyOfColleagues(context, contact, business);
    if (known !== undefined) suggestions.push({ field: "company", to: known, source: "other_contact", reason: `Others with @${business} work there` });
    else {
      const written = await companyFromText(context, all);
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
