import { z } from "zod";
import { businessHoursSchema } from "../../../src/core/index.ts";

export const TONES = ["friendly", "neutral", "firm", "final"] as const;
export type Tone = (typeof TONES)[number];

const emailTemplate = (subject: string, body: string) =>
  z.strictObject({ subject: z.string().min(1).default(subject), body: z.string().min(1).default(body) }).prefault({});

/** `body` must match, word for word, the template approved by Meta: each placeholder is one of its {{n}}. */
const whatsappTemplate = (name: string, body: string) =>
  z.strictObject({ name: z.string().min(1).default(name), body: z.string().min(1).default(body) }).prefault({});

const english = z
  .strictObject({
    friendly: emailTemplate("Invoice {{number}} is due soon", "Hi {{firstName|there}},\n\nA quick heads-up: invoice {{number}} for {{balance}} is due on {{dueDate}}.\n\n{{company}}"),
    neutral: emailTemplate("Invoice {{number}} is due", "Hi {{firstName|there}},\n\nInvoice {{number}} for {{balance}} is due on {{dueDate}}.\n\n{{company}}"),
    firm: emailTemplate("Invoice {{number}} is past due", "Hi {{firstName|there}},\n\nInvoice {{number}} for {{balance}} was due on {{dueDate}}. Please send the payment this week.\n\n{{company}}"),
    final: emailTemplate("Please pay invoice {{number}}", "Hi {{firstName|there}},\n\nInvoice {{number}} for {{balance}}, due on {{dueDate}}, is still unpaid. Please pay it or contact us today.\n\n{{company}}"),
    whatsappBeforeDue: whatsappTemplate("payment_due_soon_en", "Hi {{firstName|there}}, this is {{company}}. Invoice {{number}} for {{balance}} is due on {{dueDate}}."),
    whatsappOverdue: whatsappTemplate("payment_overdue_en", "Hi {{firstName|there}}, this is {{company}}. Invoice {{number}} for {{balance}} was due on {{dueDate}}. If you already paid, please send us the receipt."),
    alreadyPaid: z.string().default("If you already paid, just reply with the receipt. Thank you."),
  })
  .prefault({});

const spanish = z
  .strictObject({
    friendly: emailTemplate("La factura {{number}} vence pronto", "Hola {{firstName|de nuevo}},\n\nTe recordamos que la factura {{number}} por {{balance}} vence el {{dueDate}}.\n\n{{company}}"),
    neutral: emailTemplate("Vence la factura {{number}}", "Hola {{firstName|de nuevo}},\n\nLa factura {{number}} por {{balance}} vence el {{dueDate}}.\n\n{{company}}"),
    firm: emailTemplate("La factura {{number}} está vencida", "Hola {{firstName|de nuevo}},\n\nLa factura {{number}} por {{balance}} venció el {{dueDate}}. Te pedimos cubrirla esta semana.\n\n{{company}}"),
    final: emailTemplate("Pendiente de pago: factura {{number}}", "Hola {{firstName|de nuevo}},\n\nLa factura {{number}} por {{balance}}, con vencimiento el {{dueDate}}, sigue sin pagarse. Realiza el pago o escríbenos hoy.\n\n{{company}}"),
    whatsappBeforeDue: whatsappTemplate("payment_due_soon_es", "Hola {{firstName|de nuevo}}, somos {{company}}. La factura {{number}} por {{balance}} vence el {{dueDate}}."),
    whatsappOverdue: whatsappTemplate("payment_overdue_es", "Hola {{firstName|de nuevo}}, somos {{company}}. La factura {{number}} por {{balance}} venció el {{dueDate}}. Si ya pagaste, envíanos el comprobante."),
    alreadyPaid: z.string().default("Si ya pagaste, solo responde con el comprobante. Gracias."),
  })
  .prefault({});

const reminder = z.strictObject({
  /** Name it is remembered by on the deal. */
  key: z.string().regex(/^[a-z0-9_-]{1,20}$/, "Lowercase letters, numbers, - and _"),
  /** Negative: before the due date. */
  daysFromDue: z.int().min(-60).max(365),
  tone: z.enum(TONES),
});

/** Every option has a default, so `{}` is a valid config. Unknown options are rejected: they are usually typos. */
const configSchema = z.strictObject({
  company: z.string().min(1).default("our team"),
  reminders: z
    .array(reminder)
    .min(1)
    .max(10)
    .refine((list) => list.every((item, index) => index === 0 || item.daysFromDue > (list[index - 1]?.daysFromDue ?? 0)), "Days must go up")
    .refine((list) => new Set(list.map((item) => item.key)).size === list.length, "Keys must be different")
    .default([
      { key: "before", daysFromDue: -3, tone: "friendly" },
      { key: "due", daysFromDue: 0, tone: "neutral" },
      { key: "week", daysFromDue: 7, tone: "firm" },
      { key: "final", daysFromDue: 15, tone: "final" },
    ]),
  /** "review": every reminder becomes a task with the message ready, and a person sends it. */
  send: z.enum(["auto", "review"]).default("auto"),
  /** With "auto", these tones still wait for a person. */
  reviewTones: z.array(z.enum(TONES)).default(["final"]),
  channels: z.array(z.enum(["email", "whatsapp"])).min(1).default(["email", "whatsapp"]),
  whatsapp: z
    .strictObject({
      optInSources: z.array(z.string()).default([]),
      optInTag: z.string().default("whatsapp_opt_in"),
    })
    .prefault({}),
  businessHours: businessHoursSchema.prefault({}),
  /** A reminder older than this is not sent: after installing, or after the system was off. */
  maxDelayDays: z.int().min(0).max(30).default(4),
  /** One customer with several invoices gets one message at a time. */
  minHoursBetween: z.int().min(0).max(240).default(20),
  /** Days past due when a person is asked to call. */
  escalateAfterDays: z.int().min(1).max(365).default(22),
  maxAttempts: z.int().min(1).max(10).default(3),
  /** Where the aging report cuts the overdue amounts. */
  agingDays: z
    .array(z.int().positive())
    .min(1)
    .max(6)
    .refine((days) => days.every((day, index) => index === 0 || day > (days[index - 1] ?? 0)), "Days must go up")
    .default([30, 60, 90]),
  /** Bank account or payment link, added under each email. */
  paymentInstructions: z.strictObject({ en: z.string().optional(), es: z.string().optional() }).prefault({}),
  defaultLanguage: z.enum(["en", "es"]).default("en"),
  templates: z.strictObject({ en: english, es: spanish }).prefault({}),
  ai: z
    .strictObject({
      enabled: z.boolean().default(true),
      timeoutMs: z.int().positive().default(20_000),
    })
    .prefault({}),
});

export type CollectionsConfig = z.output<typeof configSchema>;

/** Validates the JSON and fills in the defaults. Throws a readable error. */
export function parseConfig(input: unknown = {}): CollectionsConfig {
  const result = configSchema.safeParse(input);
  if (!result.success) throw new Error(`Invalid collections config:\n${z.prettifyError(result.error)}`);
  return result.data;
}
