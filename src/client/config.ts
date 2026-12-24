/** `client.json`: everything about one business that is not a key. Shared values are written once and reach every module. */
import { z } from "zod";
import { businessHoursSchema } from "../core/index.ts";
import { MODULE_NAMES, type ModuleName } from "./names.ts";

const TIME = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

const scheduleSchema = z.union([
  z.strictObject({ everyMinutes: z.int().min(1).max(1440) }),
  z.strictObject({
    /** Time of the business, HH:MM. */
    at: z.string().regex(TIME, "Use HH:MM"),
    /** 0 = Sunday ... 6 = Saturday. Every day when it is missing. */
    days: z.array(z.int().min(0).max(6)).min(1).optional(),
  }),
]);
export type Schedule = z.output<typeof scheduleSchema>;

const moduleSchema = z.strictObject({
  enabled: z.boolean().default(true),
  /** The options of the module, as in its README. They win over the shared values. */
  config: z.record(z.string(), z.unknown()).default({}),
  /** When it runs, if the usual time does not fit. */
  schedule: scheduleSchema.optional(),
});

const clientSchema = z.strictObject({
  company: z.string().min(1),
  language: z.enum(["en", "es"]).default("en"),
  /** Its time zone is used by every module. */
  businessHours: businessHoursSchema,
  /** In order of preference. */
  channels: z.array(z.enum(["email", "whatsapp"])).min(1).default(["email"]),
  /** Who agreed to receive WhatsApp messages. */
  whatsapp: z.strictObject({ optInSources: z.array(z.string()).optional(), optInTag: z.string().optional() }).optional(),
  /** For phones written without a country code. */
  phone: z.strictObject({ countryCode: z.string().regex(/^\d{1,3}$/), nationalLength: z.int().min(6).max(12) }).default({ countryCode: "1", nationalLength: 10 }),
  /** The CRM does not say who is a manager: email (or user id) and role. */
  roles: z.record(z.string(), z.enum(["admin", "manager", "rep"])).default({}),
  /** Who hears about problems that belong to nobody. */
  alertEmails: z.array(z.email()).default([]),
  /** Sales closed before this day are not invoiced. */
  startDate: z.iso.date().optional(),
  /** While it is here, every message to a customer goes to these addresses instead. Remove it to go live. */
  testMode: z.strictObject({ email: z.email().optional(), whatsapp: z.string().regex(/^\+\d{8,15}$/, "Use the number with + and country code").optional() }).optional(),
  modules: z
    .partialRecord(z.enum(MODULE_NAMES), moduleSchema)
    .refine((modules) => Object.values(modules).some((item) => item?.enabled), "Turn on at least one module"),
});
export type ClientConfig = z.output<typeof clientSchema>;

export function parseClient(input: unknown): ClientConfig {
  const result = clientSchema.safeParse(input);
  if (!result.success) throw new Error(`client.json is not valid:\n${z.prettifyError(result.error)}`);
  return result.data;
}

/** Which shared values each module understands. A module refuses an option that it does not know. */
const SHARED: Record<ModuleName, readonly (keyof ReturnType<typeof sharedValues>)[]> = {
  "lead-capture": ["phone"],
  "instant-reply": ["company", "channels", "defaultLanguage", "businessHours", "whatsapp"],
  "follow-up": ["company", "channels", "defaultLanguage", "businessHours", "whatsapp"],
  appointments: ["company", "channels", "defaultLanguage", "businessHours", "whatsapp", "phone"],
  "weekly-report": ["company", "language", "timezone"],
  "payment-verification": ["timezone"],
  "deal-to-invoice": ["defaultLanguage", "timezone"],
  collections: ["company", "channels", "defaultLanguage", "businessHours", "whatsapp"],
  "staff-hours": ["company", "defaultLanguage", "timezone"],
  "ai-lead-agent": ["company", "language"],
  "whatsapp-ai-bot": ["company", "defaultLanguage", "businessHours"],
  "crm-cleanup": ["phone"],
  "cold-reactivation": ["company", "channels", "defaultLanguage", "businessHours", "whatsapp"],
  "google-reviews": ["company", "channels", "defaultLanguage", "businessHours", "whatsapp"],
  "conversation-summaries": ["businessHours", "defaultLanguage"],
};

function sharedValues(client: ClientConfig) {
  return {
    company: client.company,
    language: client.language,
    defaultLanguage: client.language,
    timezone: client.businessHours.timezone,
    businessHours: client.businessHours,
    channels: client.channels,
    whatsapp: client.whatsapp,
    phone: client.phone,
  };
}

/** The config that the module receives: the shared values that it knows, then its own. */
export function moduleConfig(client: ClientConfig, name: ModuleName): Record<string, unknown> {
  const shared = sharedValues(client);
  const values = Object.fromEntries(SHARED[name].flatMap((key) => (shared[key] === undefined ? [] : [[key, shared[key]]])));
  const own = client.modules[name]?.config ?? {};
  // An invoice needs more than the name of the company.
  if (name === "deal-to-invoice") return { ...values, ...own, company: { name: client.company, ...(own.company as object | undefined) } };
  return { ...values, ...own };
}

/** The options of a module that only repeat the shared values: `client new` leaves them out. */
export const sharedKeys = (name: ModuleName): readonly string[] => (name === "deal-to-invoice" ? SHARED[name] : [...SHARED[name]]);
