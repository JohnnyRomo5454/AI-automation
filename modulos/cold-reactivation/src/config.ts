import { z } from "zod";
import { businessHoursSchema } from "../../../src/core/index.ts";

export const OBJECTIONS = ["price", "timing", "competitor", "trust", "none"] as const;
export type Objection = (typeof OBJECTIONS)[number];

/** One sentence that answers each past doubt. It must not promise discounts or results: such a draft is discarded. */
const angles = (defaults: Record<Exclude<Objection, "none">, string>) =>
  z
    .strictObject({
      price: z.string().default(defaults.price),
      timing: z.string().default(defaults.timing),
      competitor: z.string().default(defaults.competitor),
      trust: z.string().default(defaults.trust),
    })
    .prefault({});

const templates = (defaults: { subject: string; body: string; optOut: string; whatsapp: { name: string; body: string }; angles: Record<Exclude<Objection, "none">, string> }) =>
  z
    .strictObject({
      subject: z.string().min(1).default(defaults.subject),
      body: z.string().min(1).default(defaults.body),
      optOut: z.string().min(1).default(defaults.optOut),
      /** Must match, word for word, the marketing template approved by Meta. */
      whatsapp: z.strictObject({ name: z.string().min(1).default(defaults.whatsapp.name), body: z.string().min(1).default(defaults.whatsapp.body) }).prefault({}),
      angles: angles(defaults.angles),
    })
    .prefault({});

const english = templates({
  subject: "Still thinking about {{service|your project}}?",
  body: "Hi {{firstName|there}},\n\nA while ago you asked us about {{service|your project}}.{{#angle}} {{angle}}{{/angle}} If it is still on your list, just reply.\n\n{{agent|The team}} at {{company}}",
  optOut: "Reply STOP if you prefer not to get these messages.",
  whatsapp: { name: "reactivation_en", body: "Hi {{firstName|there}}, this is {{company}}. Are you still interested in {{service|your project}}? Reply STOP to stop these messages." },
  angles: {
    price: "If the cost was the question, we can go over options with you.",
    timing: "If it was not the right moment, we can plan it for when it suits you.",
    competitor: "If you went another way and something is still pending, we are happy to take a look.",
    trust: "If you still had doubts, we can show you how we work and answer any question.",
  },
});

const spanish = templates({
  subject: "¿Sigues pensando en {{service|tu proyecto}}?",
  body: "Hola {{firstName|de nuevo}},\n\nHace un tiempo nos preguntaste por {{service|tu proyecto}}.{{#angle}} {{angle}}{{/angle}} Si sigue pendiente, solo responde.\n\n{{agent|El equipo}} de {{company}}",
  optOut: "Responde BAJA si prefieres no recibir estos mensajes.",
  whatsapp: { name: "reactivation_es", body: "Hola {{firstName|de nuevo}}, somos {{company}}. ¿Sigues interesado en {{service|tu proyecto}}? Responde BAJA para no recibir estos mensajes." },
  angles: {
    price: "Si la duda era el costo, podemos revisar contigo las opciones.",
    timing: "Si no era el momento, podemos planearlo para cuando te convenga.",
    competitor: "Si elegiste otra opción y algo quedó pendiente, con gusto lo revisamos.",
    trust: "Si te quedaron dudas, podemos mostrarte cómo trabajamos y responderlas.",
  },
});

/** Every option has a default, so `{}` is a valid config. Unknown options are rejected: they are usually typos. */
const configSchema = z
  .strictObject({
    company: z.string().min(1).default("our team"),
    defaultLanguage: z.enum(["en", "es"]).default("en"),
    /** Days without anything happening on the lead. */
    inactiveDays: z.int().min(1).default(60),
    /** Older than this, their permission to be written to is too stale. */
    maxInactiveDays: z.int().min(1).default(730),
    statuses: z.array(z.enum(["new", "contacted", "qualified", "unqualified"])).min(1).default(["new", "contacted", "qualified"]),
    /** Contacts with one of these tags are never written to. */
    excludeTags: z.array(z.string()).default(["do_not_contact", "duplicate"]),
    channels: z.array(z.enum(["email", "whatsapp"])).min(1).default(["email"]),
    whatsapp: z.strictObject({ optInSources: z.array(z.string()).default([]), optInTag: z.string().default("whatsapp_opt_in") }).prefault({}),
    businessHours: businessHoursSchema.prefault({}),
    sending: z
      .strictObject({
        /** Messages of one run. */
        batchSize: z.int().min(1).default(10),
        /** Messages of one day, all runs together. */
        dailyLimit: z.int().min(1).default(30),
        /** After this many failed tries the lead is left alone and the salesperson is told. */
        maxAttempts: z.int().min(1).default(3),
      })
      .prefault({}),
    /** A reply later than this does not count in the response rate. It is still passed to the salesperson. */
    replyWindowDays: z.int().min(1).default(30),
    /** Hours the salesperson has to answer. */
    taskDueInHours: z.number().positive().default(4),
    ai: z
      .strictObject({
        enabled: z.boolean().default(true),
        tone: z.string().default("friendly and short"),
        minConfidence: z.number().min(0).max(1).default(0.6),
        timeoutMs: z.int().positive().default(10_000),
      })
      .prefault({}),
    templates: z.strictObject({ en: english, es: spanish }).prefault({}),
  })
  .refine((config) => config.inactiveDays < config.maxInactiveDays, "maxInactiveDays must be larger than inactiveDays");

export type ReactivationConfig = z.output<typeof configSchema>;

/** Validates the JSON and fills in the defaults. Throws a readable error. */
export function parseConfig(input: unknown = {}): ReactivationConfig {
  const result = configSchema.safeParse(input);
  if (!result.success) throw new Error(`Invalid cold-reactivation config:\n${z.prettifyError(result.error)}`);
  return result.data;
}
