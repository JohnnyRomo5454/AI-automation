import { z } from "zod";
import { businessHoursSchema } from "../../../src/core/index.ts";

const emailTemplate = (subject: string, body: string) =>
  z.strictObject({ subject: z.string().default(subject), body: z.string().min(1).default(body) }).prefault({});

/** `body` must match, word for word, the template approved by Meta: each placeholder is one of its {{n}}. */
const whatsappTemplate = (name: string, body: string) =>
  z.strictObject({ name: z.string().min(1).default(name), body: z.string().min(1).default(body) }).prefault({});

const english = z
  .strictObject({
    reply: emailTemplate(
      "Thanks for contacting {{company}}",
      "Hi {{firstName|there}},\n\nWe got your message about {{service|your project}}. {{agent|Our team}} will contact you shortly.\n\n{{company}}",
    ),
    afterHours: emailTemplate(
      "We got your message",
      "Hi {{firstName|there}},\n\nWe got your message about {{service|your project}}. We are closed right now and will contact you{{#opensAt}} from {{opensAt}}{{/opensAt}}.\n\n{{company}}",
    ),
    whatsappReply: whatsappTemplate(
      "lead_reply_en",
      "Hi {{firstName|there}}, this is {{company}}. We got your request about {{service|your project}} and will contact you shortly.",
    ),
    whatsappAfterHours: whatsappTemplate(
      "lead_reply_after_hours_en",
      "Hi {{firstName|there}}, this is {{company}}. We got your request about {{service|your project}}. We are closed now and will contact you as soon as we open.",
    ),
  })
  .prefault({});

const spanish = z
  .strictObject({
    reply: emailTemplate(
      "Gracias por escribir a {{company}}",
      "Hola {{firstName|y gracias por escribir}},\n\nRecibimos tu mensaje sobre {{service|tu proyecto}}. {{agent|Nuestro equipo}} te contactará en breve.\n\n{{company}}",
    ),
    afterHours: emailTemplate(
      "Recibimos tu mensaje",
      "Hola {{firstName|y gracias por escribir}},\n\nRecibimos tu mensaje sobre {{service|tu proyecto}}. Ahora estamos fuera de horario y te contactaremos en cuanto abramos{{#opensAt}} ({{opensAt}}){{/opensAt}}.\n\n{{company}}",
    ),
    whatsappReply: whatsappTemplate(
      "lead_reply_es",
      "Hola {{firstName|y gracias por escribir}}, somos {{company}}. Recibimos tu solicitud sobre {{service|tu proyecto}} y te contactaremos en breve.",
    ),
    whatsappAfterHours: whatsappTemplate(
      "lead_reply_after_hours_es",
      "Hola {{firstName|y gracias por escribir}}, somos {{company}}. Recibimos tu solicitud sobre {{service|tu proyecto}}. Estamos fuera de horario y te contactaremos en cuanto abramos.",
    ),
  })
  .prefault({});

/** Every option has a default, so `{}` is a valid config. Unknown options are rejected: they are usually typos. */
const configSchema = z.strictObject({
  company: z.string().min(1).default("our team"),
  /** Order of preference. The next one is used when the contact has no address there, or sending fails. */
  channels: z.array(z.enum(["email", "whatsapp"])).min(1).default(["email", "whatsapp"]),
  /** Used when the contact has no language and the message gives no clue. */
  defaultLanguage: z.enum(["en", "es"]).default("en"),
  businessHours: businessHoursSchema.prefault({}),
  whatsapp: z
    .strictObject({
      /** Lead sources whose form says the person agrees to WhatsApp messages. Meta requires that opt-in. */
      optInSources: z.array(z.string()).default([]),
      optInTag: z.string().default("whatsapp_opt_in"),
    })
    .prefault({}),
  ai: z
    .strictObject({
      enabled: z.boolean().default(true),
      tone: z.string().default("friendly and short"),
      timeoutMs: z.int().positive().default(10_000),
    })
    .prefault({}),
  templates: z.strictObject({ en: english, es: spanish }).prefault({}),
  rules: z
    .strictObject({
      /** Only reply to leads from these sources. Empty means all of them. */
      sources: z.array(z.string()).default([]),
      /** An older lead is an import or a late retry: a "thanks for your message" now would look broken. */
      maxLeadAgeMinutes: z.int().positive().default(60),
      /** At most one automatic reply to the same person in this time. */
      cooldownHours: z.number().min(0).default(24),
      /** Replies slower than this are flagged in the note. */
      targetSeconds: z.int().positive().default(60),
    })
    .prefault({}),
  /** People at the same time. The leads of one person always go one by one. */
  concurrency: z.int().min(1).max(20).default(5),
});

export type InstantReplyConfig = z.output<typeof configSchema>;

/** Validates the JSON and fills in the defaults. Throws a readable error. */
export function parseConfig(input: unknown = {}): InstantReplyConfig {
  const result = configSchema.safeParse(input);
  if (!result.success) throw new Error(`Invalid instant-reply config:\n${z.prettifyError(result.error)}`);
  return result.data;
}
