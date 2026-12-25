import { z } from "zod";

const FREE_EMAIL = [
  "gmail.com", "googlemail.com", "hotmail.com", "outlook.com", "live.com", "msn.com", "yahoo.com", "yahoo.com.mx",
  "icloud.com", "me.com", "aol.com", "proton.me", "protonmail.com", "gmx.com", "prodigy.net.mx",
];
/** Common slips when typing a free email provider. */
const EMAIL_TYPOS = {
  "gmial.com": "gmail.com", "gmai.com": "gmail.com", "gmail.con": "gmail.com", "gmail.co": "gmail.com", "gamil.com": "gmail.com",
  "hotmial.com": "hotmail.com", "hotmail.con": "hotmail.com", "yaho.com": "yahoo.com", "yahoo.con": "yahoo.com", "outlok.com": "outlook.com",
};
/** Addresses a whole team shares: two people with one of these are not one person. */
const ROLE_NAMES = ["info", "office", "sales", "contact", "admin", "hello", "support", "billing", "ventas", "contacto", "hola", "facturas"];

/** Every option has a default, so `{}` is a valid config. Unknown options are rejected: they are usually typos. */
const configSchema = z.strictObject({
  /** How to read numbers written without a country code. */
  phone: z.strictObject({ countryCode: z.string().regex(/^\d{1,3}$/).default("1"), nationalLength: z.int().min(6).max(12).default(10) }).prefault({}),
  /** Fix "jOHN SMITH" and "maria lopez". Names with mixed case are never touched. */
  fixNameCase: z.boolean().default(true),
  duplicates: z
    .strictObject({
      enabled: z.boolean().default(true),
      /** Also report contacts whose names are nearly the same. A person decides about those. */
      similarNames: z.boolean().default(true),
      roleEmailNames: z.array(z.string()).default(ROLE_NAMES),
      /** Permissions given for one phone number: never carried over to a different one. */
      numberConsentTags: z.array(z.string()).default(["whatsapp_opt_in"]),
      /** Tag put on the contacts that are not kept. */
      tag: z.string().min(1).default("duplicate"),
    })
    .prefault({}),
  suggestions: z
    .strictObject({
      enabled: z.boolean().default(true),
      /** Their domain says nothing about the company. */
      freeEmailDomains: z.array(z.string()).default(FREE_EMAIL),
      /** Mistyped domain and the right one. */
      emailTypos: z.record(z.string(), z.string()).default(EMAIL_TYPOS),
      /**
       * Contacts whose messages and notes are read in one run to find a company or a language, starting with what
       * changed last. Each one costs some requests to the CRM and may cost one of AI.
       */
      maxContacts: z.int().min(0).default(500),
    })
    .prefault({}),
  ai: z
    .strictObject({
      enabled: z.boolean().default(true),
      timeoutMs: z.int().positive().default(10_000),
    })
    .prefault({}),
});

export type CleanupConfig = z.output<typeof configSchema>;

/** Validates the JSON and fills in the defaults. Throws a readable error. */
export function parseConfig(input: unknown = {}): CleanupConfig {
  const result = configSchema.safeParse(input);
  if (!result.success) throw new Error(`Invalid crm-cleanup config:\n${z.prettifyError(result.error)}`);
  return result.data;
}
