import { z } from "zod";
import { businessHoursSchema } from "../../../src/core/index.ts";

/** Typical phrases, in English and Spanish. The AI gets them as examples; without AI they are the rules for upset. */
const NEXT_STEPS = [
  "i'll", "i will", "we'll", "we will", "let me", "send me", "can you send", "call me", "i'm going to", "we agreed", "next step",
  "te envio", "te mando", "te llamo", "le envio", "le mando", "le llamo", "voy a", "vamos a", "quedamos", "mandame", "enviame", "llamame",
];
const OBJECTIONS = [
  "expensive", "too much", "not sure", "another company", "other quote", "think about it", "can't afford", "worried",
  "caro", "cara", "no estoy seguro", "no estoy segura", "otra empresa", "otra cotizacion", "lo tengo que pensar", "me preocupa", "no me alcanza",
];
const UPSET = [
  "ridiculous", "unacceptable", "angry", "furious", "fed up", "terrible", "worst", "lawyer", "sue you", "complaint", "cancel everything", "nobody answers", "still waiting", "scam",
  "inaceptable", "molesto", "molesta", "enojado", "enojada", "harto", "harta", "pesimo", "abogado", "queja", "estafa", "nadie contesta", "sigo esperando",
];

/** Every option has a default, so `{}` is a valid config. Unknown options are rejected: they are usually typos. */
const configSchema = z.strictObject({
  /** For due dates and "tomorrow". */
  businessHours: businessHoursSchema.prefault({}),
  defaultLanguage: z.enum(["en", "es"]).default("en"),
  /** Speakers of your side besides the users of the CRM, for example "Agent". */
  teamSpeakers: z.array(z.string()).default(["agent", "asesor"]),
  phrases: z
    .strictObject({
      nextSteps: z.array(z.string()).default(NEXT_STEPS),
      objections: z.array(z.string()).default(OBJECTIONS),
      upset: z.array(z.string()).default(UPSET),
    })
    .prefault({}),
  tasks: z
    .strictObject({
      enabled: z.boolean().default(true),
      max: z.int().min(1).max(20).default(5),
      /** When the step has no date. Business days. */
      defaultDueInDays: z.int().min(0).default(2),
    })
    .prefault({}),
  alerts: z
    .strictObject({
      /** Also told, besides the lead's salesperson. */
      roles: z.array(z.enum(["rep", "manager", "admin"])).default(["manager"]),
    })
    .prefault({}),
  ai: z
    .strictObject({
      enabled: z.boolean().default(true),
      summarySentences: z.int().min(1).max(10).default(3),
      minConfidence: z.number().min(0).max(1).default(0.6),
      timeoutMs: z.int().positive().default(15_000),
    })
    .prefault({}),
});

export type SummariesConfig = z.output<typeof configSchema>;

/** Validates the JSON and fills in the defaults. Throws a readable error. */
export function parseConfig(input: unknown = {}): SummariesConfig {
  const result = configSchema.safeParse(input);
  if (!result.success) throw new Error(`Invalid conversation-summaries config:\n${z.prettifyError(result.error)}`);
  return result.data;
}
