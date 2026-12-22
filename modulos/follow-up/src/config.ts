import { z } from "zod";
import { businessHoursSchema } from "../../../src/core/index.ts";

const emailTemplate = (subject: string, body: string) =>
  z.strictObject({ subject: z.string().default(subject), body: z.string().min(1).default(body) }).prefault({});

/** `body` must match, word for word, the template approved by Meta: each placeholder is one of its {{n}}. */
const whatsappTemplate = (name: string, body: string) =>
  z.strictObject({ name: z.string().min(1).default(name), body: z.string().min(1).default(body) }).prefault({});

const english = z
  .strictObject({
    followUp: emailTemplate(
      "Following up on {{service|your request}}",
      "Hi {{firstName|there}},\n\nJust checking in about {{service|your request}}. Would a quick call this week help?\n\n{{agent|The team}} at {{company}}",
    ),
    last: emailTemplate(
      "Should I close your request?",
      "Hi {{firstName|there}},\n\nThis is my last message about {{service|your request}}. If you still want help, just reply.\n\n{{agent|The team}} at {{company}}",
    ),
    whatsappFollowUp: whatsappTemplate(
      "follow_up_en",
      "Hi {{firstName|there}}, this is {{company}}. Are you still interested in {{service|your request}}? Reply STOP to stop these messages.",
    ),
    whatsappLast: whatsappTemplate(
      "follow_up_last_en",
      "Hi {{firstName|there}}, this is {{company}}. Last message about {{service|your request}}: reply if you still want help. Reply STOP to stop these messages.",
    ),
    optOut: z.string().default("Reply STOP if you prefer not to get these messages."),
  })
  .prefault({});

const spanish = z
  .strictObject({
    followUp: emailTemplate(
      "Seguimos pendientes de {{service|tu consulta}}",
      "Hola {{firstName|de nuevo}},\n\nTe escribimos para saber cómo vas con {{service|tu consulta}}. ¿Te ayuda una llamada corta esta semana?\n\n{{agent|El equipo}} de {{company}}",
    ),
    last: emailTemplate(
      "¿Cerramos tu consulta?",
      "Hola {{firstName|de nuevo}},\n\nEste es mi último mensaje sobre {{service|tu consulta}}. Si aún quieres ayuda, solo responde.\n\n{{agent|El equipo}} de {{company}}",
    ),
    whatsappFollowUp: whatsappTemplate(
      "follow_up_es",
      "Hola {{firstName|de nuevo}}, somos {{company}}. ¿Sigues interesado en {{service|tu consulta}}? Responde BAJA para no recibir estos mensajes.",
    ),
    whatsappLast: whatsappTemplate(
      "follow_up_last_es",
      "Hola {{firstName|de nuevo}}, somos {{company}}. Último mensaje sobre {{service|tu consulta}}: responde si aún quieres ayuda. Responde BAJA para no recibir estos mensajes.",
    ),
    optOut: z.string().default("Responde BAJA si prefieres no recibir estos mensajes."),
  })
  .prefault({});

/** Days after the lead entered the status, in order: [1, 3, 7]. */
const sequence = z
  .array(z.int().min(0).max(365))
  .min(1)
  .max(10)
  .refine((days) => days.every((day, index) => index === 0 || day > (days[index - 1] ?? 0)), "Days must go up");

const status = z.enum(["new", "contacted", "qualified", "unqualified", "converted"]);

/** Every option has a default, so `{}` is a valid config. Unknown options are rejected: they are usually typos. */
const configSchema = z.strictObject({
  company: z.string().min(1).default("our team"),
  channels: z.array(z.enum(["email", "whatsapp"])).min(1).default(["email", "whatsapp"]),
  defaultLanguage: z.enum(["en", "es"]).default("en"),
  businessHours: businessHoursSchema.prefault({}),
  whatsapp: z
    .strictObject({
      /** Lead sources whose form says the person agrees to WhatsApp messages. Meta requires that opt-in. */
      optInSources: z.array(z.string()).default([]),
      optInTag: z.string().default("whatsapp_opt_in"),
    })
    .prefault({}),
  /** One sequence per lead status. A status without one gets no messages. */
  sequences: z.partialRecord(status, sequence).default({ new: [1, 3, 7], contacted: [2, 5] }),
  sending: z
    .strictObject({
      onlyInBusinessHours: z.boolean().default(true),
      /** A message later than this is skipped, so installing the module never floods old leads. */
      maxDelayHours: z.int().positive().default(72),
      minHoursBetween: z.int().min(0).default(20),
      /** After this many failed tries the step is given up and the salesperson is alerted. */
      maxAttempts: z.int().min(1).default(3),
    })
    .prefault({}),
  ai: z
    .strictObject({
      enabled: z.boolean().default(true),
      tone: z.string().default("friendly and short"),
      timeoutMs: z.int().positive().default(10_000),
    })
    .prefault({}),
  forgotten: z
    .strictObject({
      enabled: z.boolean().default(true),
      /** Hours without anything done by a person. */
      idleHours: z.number().positive().default(4),
      statuses: z.array(status).default(["new", "contacted", "qualified"]),
      /** Also told, besides the lead's salesperson. */
      escalateToRoles: z.array(z.enum(["rep", "manager", "admin"])).default(["manager"]),
      onlyInBusinessHours: z.boolean().default(true),
      /** Older than this, the lead is for a clean-up campaign, not for an alert. */
      maxIdleDays: z.int().positive().default(30),
    })
    .prefault({}),
  templates: z.strictObject({ en: english, es: spanish }).prefault({}),
});

export type FollowUpConfig = z.output<typeof configSchema>;

/** Validates the JSON and fills in the defaults. Throws a readable error. */
export function parseConfig(input: unknown = {}): FollowUpConfig {
  const result = configSchema.safeParse(input);
  if (!result.success) throw new Error(`Invalid follow-up config:\n${z.prettifyError(result.error)}`);
  return result.data;
}
