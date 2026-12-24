import { z } from "zod";
import { businessHoursSchema } from "../../../src/core/index.ts";

const emailTemplate = (subject: string, body: string) =>
  z.strictObject({ subject: z.string().default(subject), body: z.string().min(1).default(body) }).prefault({});

/** `body` must match, word for word, the template approved by Meta: each placeholder is one of its {{n}}. */
const whatsappTemplate = (name: string, body: string) =>
  z.strictObject({ name: z.string().min(1).default(name), body: z.string().min(1).default(body) }).prefault({});

const english = z
  .strictObject({
    reminder: emailTemplate(
      "Reminder: {{when}}",
      "Hi {{firstName|there}},\n\nThis is a reminder of your appointment with {{company}} on {{when}}.{{#location}}\nWhere: {{location}}{{/location}}{{#rescheduleUrl}}\n\nNeed another time? {{rescheduleUrl}}{{/rescheduleUrl}}\n\n{{company}}",
    ),
    noShow: emailTemplate(
      "We missed you",
      "Hi {{firstName|there}},\n\nWe missed you on {{when}}. No problem: reply with a time that works for you{{#rescheduleUrl}}, or pick one here: {{rescheduleUrl}}{{/rescheduleUrl}}.\n\n{{company}}",
    ),
    whatsappReminder: whatsappTemplate(
      "appointment_reminder_en",
      "Hi {{firstName|there}}, this is {{company}}. Reminder of your appointment on {{when}}.",
    ),
    whatsappNoShow: whatsappTemplate(
      "appointment_missed_en",
      "Hi {{firstName|there}}, this is {{company}}. We missed you on {{when}}. Reply with a time that works for you.",
    ),
  })
  .prefault({});

const spanish = z
  .strictObject({
    reminder: emailTemplate(
      "Recordatorio: {{when}}",
      "Hola {{firstName|de nuevo}},\n\nTe recordamos tu cita con {{company}} el {{when}}.{{#location}}\nLugar: {{location}}{{/location}}{{#rescheduleUrl}}\n\n¿Necesitas otro horario? {{rescheduleUrl}}{{/rescheduleUrl}}\n\n{{company}}",
    ),
    noShow: emailTemplate(
      "No pudimos verte",
      "Hola {{firstName|de nuevo}},\n\nNo pudimos verte el {{when}}. No hay problema: responde con un horario que te acomode{{#rescheduleUrl}}, o elige uno aquí: {{rescheduleUrl}}{{/rescheduleUrl}}.\n\n{{company}}",
    ),
    whatsappReminder: whatsappTemplate(
      "appointment_reminder_es",
      "Hola {{firstName|de nuevo}}, somos {{company}}. Te recordamos tu cita el {{when}}.",
    ),
    whatsappNoShow: whatsappTemplate(
      "appointment_missed_es",
      "Hola {{firstName|de nuevo}}, somos {{company}}. No pudimos verte el {{when}}. Responde con un horario que te acomode.",
    ),
  })
  .prefault({});

/** Every option has a default, so `{}` is a valid config. Unknown options are rejected: they are usually typos. */
const configSchema = z.strictObject({
  company: z.string().min(1).default("our team"),
  channels: z.array(z.enum(["email", "whatsapp"])).min(1).default(["email", "whatsapp"]),
  defaultLanguage: z.enum(["en", "es"]).default("en"),
  /** For phones written without a country code. */
  phone: z.strictObject({ countryCode: z.string().regex(/^\d{1,3}$/).default("1"), nationalLength: z.int().min(6).max(12).default(10) }).prefault({}),
  /** The time zone of the business is used when the booking does not say the customer's. */
  businessHours: businessHoursSchema.prefault({}),
  /** Page where a new time can be picked, when the provider gives no reschedule link. */
  bookingUrl: z.url().optional(),
  /** Links are only sent to these domains (and their subdomains), and to the one of `bookingUrl`. */
  linkHosts: z.array(z.string()).default(["cal.com", "calendly.com", "zoom.us", "meet.google.com", "teams.microsoft.com"]),
  reminders: z
    .strictObject({
      hoursBefore: z.array(z.number().positive().max(720)).max(5).default([24, 1]),
      maxAttempts: z.int().min(1).default(3),
    })
    .prefault({}),
  noShow: z
    .strictObject({
      /**
       * Off by default: only the provider or your team can say someone did not come. Set minutes only if your
       * team always marks the meetings that happened as completed.
       */
      assumeAfterMinutes: z.int().positive().nullable().default(null),
      /** Minutes after the end to ask the salesperson whether they came. Null never asks. */
      askAfterMinutes: z.int().min(0).nullable().default(60),
      taskDueInHours: z.number().positive().default(24),
      sendMessage: z.boolean().default(true),
      /** Older than this, nothing is sent: installing the module must not message old appointments. */
      maxDelayHours: z.int().positive().default(72),
    })
    .prefault({}),
  brief: z
    .strictObject({
      enabled: z.boolean().default(true),
      hoursBefore: z.number().positive().default(24),
    })
    .prefault({}),
  ai: z
    .strictObject({
      enabled: z.boolean().default(true),
      timeoutMs: z.int().positive().default(10_000),
    })
    .prefault({}),
  whatsapp: z
    .strictObject({
      /** Where the person agreed to WhatsApp messages: "calcom", "calendly" or a lead source. */
      optInSources: z.array(z.string()).default([]),
      optInTag: z.string().default("whatsapp_opt_in"),
    })
    .prefault({}),
  templates: z.strictObject({ en: english, es: spanish }).prefault({}),
});

export type AppointmentsConfig = z.output<typeof configSchema>;

/** Validates the JSON and fills in the defaults. Throws a readable error. */
export function parseConfig(input: unknown = {}): AppointmentsConfig {
  const result = configSchema.safeParse(input);
  if (!result.success) throw new Error(`Invalid appointments config:\n${z.prettifyError(result.error)}`);
  return result.data;
}
