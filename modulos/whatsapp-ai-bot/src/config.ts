import { z } from "zod";
import { businessHoursSchema, fillTemplate, type Language } from "../../../src/core/index.ts";
import { TEXT_NAMES } from "./texts.ts";

const id = z.string().regex(/^[\w-]{1,40}$/, "Use letters, numbers, - or _");

/** The same text in each language. One is enough: it is used for both. */
const localized = z
  .strictObject({ en: z.string().min(1).max(900).optional(), es: z.string().min(1).max(900).optional() })
  .refine((text) => text.en !== undefined || text.es !== undefined, "Write it in at least one language");

export type Localized = z.output<typeof localized>;

export const say = (text: Localized, language: Language): string => text[language] ?? text.en ?? text.es ?? "";

const KNOWN_VALUES = Object.fromEntries(["firstName", "company", "list", "title", "when", "location", "opensAt"].map((name) => [name, "x"]));

const fills = (text: string): boolean => {
  try {
    fillTemplate(text, KNOWN_VALUES);
    return true;
  } catch {
    return false;
  }
};

const texts = z
  .partialRecord(z.enum(TEXT_NAMES), z.string().min(1).max(900).refine(fills, "It has a {{placeholder}} the bot does not know"))
  .default({});

const option = z.strictObject({
  /** How it is saved in the CRM. */
  value: z.string().min(1).max(80),
  /** How the customer reads it. Defaults to `value`. */
  label: localized.optional(),
  /** Words that mean this option. */
  examples: z.array(z.string().min(2)).default([]),
  /** False sends the conversation to a person instead of offering times. Nobody is rejected. */
  fits: z.boolean().default(true),
});

const question = z.strictObject({
  id,
  ask: localized,
  /** Closed question. Without options, any answer is saved as written. */
  options: z.array(option).min(2).max(9).optional(),
  /** Save the answer as the service of the lead. */
  isService: z.boolean().default(false),
});

const unique = (items: readonly { id: string }[]): boolean => new Set(items.map((item) => item.id)).size === items.length;

/** Every option has a default, so `{}` is a valid config. Unknown options are rejected: they are usually typos. */
const configSchema = z.strictObject({
  company: z.string().min(1).default("our team"),
  defaultLanguage: z.enum(["en", "es"]).default("en"),
  businessHours: businessHoursSchema.prefault({}),
  /** The only source of answers. They are sent word for word. */
  faq: z
    .array(
      z.strictObject({
        id,
        /** How customers ask it. Teaches the AI, and is what matches when the AI is off. */
        examples: z.array(z.string().min(2)).min(1),
        answer: localized,
      }),
    )
    .max(60)
    .refine(unique, "Two answers have the same id")
    .default([]),
  questions: z.array(question).max(8).refine(unique, "Two questions have the same id").default([]),
  appointment: z
    .strictObject({
      title: localized.default({ en: "Visit", es: "Visita" }),
      location: z.string().max(200).optional(),
      durationMinutes: z.int().min(15).max(480).default(60),
      /** A visit can start every this many minutes, from opening time. */
      everyMinutes: z.int().min(15).max(480).multipleOf(15).default(60),
      minNoticeHours: z.number().min(0).default(3),
      daysAhead: z.int().min(1).max(60).default(14),
      offer: z.int().min(1).max(5).default(3),
      /** Write the time zone after the hour, for customers who live elsewhere. */
      showTimeZone: z.boolean().default(false),
    })
    .prefault({}),
  handover: z
    .strictObject({
      /** Messages with these words go straight to a person: "emergency", "insurance claim"... */
      always: z.array(z.string().min(2)).default([]),
      /** Messages in a row the bot may fail to understand before a person takes over. */
      maxMisses: z.int().min(1).max(5).default(2),
      /** Counted in business hours: outside them, from the next opening. */
      taskDueInMinutes: z.int().positive().default(30),
    })
    .prefault({}),
  /** A customer who stops answering halfway gets a task for the team. */
  quietAfterHours: z.number().positive().max(23).default(3),
  /** More replies than this in 24 h means a loop, usually with another bot. */
  maxRepliesPerDay: z.int().positive().default(40),
  ai: z
    .strictObject({
      enabled: z.boolean().default(true),
      /** Below this, the bot asks again instead of acting. */
      minConfidence: z.number().min(0).max(1).default(0.5),
      timeoutMs: z.int().positive().default(10_000),
    })
    .prefault({}),
  texts: z.strictObject({ en: texts, es: texts }).prefault({}),
});

export type WhatsAppBotConfig = z.output<typeof configSchema>;
export type Question = WhatsAppBotConfig["questions"][number];
export type QuestionOption = z.output<typeof option>;

/** Validates the JSON and fills in the defaults. Throws a readable error. */
export function parseConfig(input: unknown = {}): WhatsAppBotConfig {
  const result = configSchema.safeParse(input);
  if (!result.success) throw new Error(`Invalid whatsapp-ai-bot config:\n${z.prettifyError(result.error)}`);
  return result.data;
}
