import { z } from "zod";
import { businessHoursSchema } from "../../../src/core/index.ts";

export const TOPICS = ["quality", "staff", "speed", "delay", "communication", "price", "cleanliness", "other"] as const;
export type Topic = (typeof TOPICS)[number];

const whatsapp = (name: string, body: string) => z.strictObject({ name: z.string().min(1).default(name), body: z.string().min(1).default(body) }).prefault({});

const templates = (d: {
  subject: string;
  check: string;
  link: string;
  optOut: string;
  thanks: string;
  wa: { check: string; link: string };
  points: Record<"positive" | "negative", Partial<Record<Topic, string>>>;
}) =>
  z
    .strictObject({
      subject: z.string().min(1).default(d.subject),
      /** "How did it go?" */
      check: z.string().min(1).default(d.check),
      /** The request with the link. */
      link: z.string().min(1).default(d.link),
      optOut: z.string().min(1).default(d.optOut),
      /** After a bad answer: somebody will call. */
      thanks: z.string().min(1).default(d.thanks),
      whatsappCheck: whatsapp("review_check", d.wa.check),
      whatsappLink: whatsapp("review_link", d.wa.link),
      /** One sentence per topic for the reply to a review. Positive and negative ones. */
      points: z
        .strictObject({
          positive: z.partialRecord(z.enum(TOPICS), z.string()).default(d.points.positive),
          negative: z.partialRecord(z.enum(TOPICS), z.string()).default(d.points.negative),
        })
        .prefault({}),
    })
    .prefault({});

const english = templates({
  subject: "How did it go?",
  check: "Hi {{firstName|there}},\n\nThank you for choosing {{company}}. How did everything go? Reply with a number from 1 (bad) to 5 (great), or tell us in your own words.",
  link: "Hi {{firstName|there}},\n\nThank you for choosing {{company}}. Would you share your experience in a Google review? It takes a minute:\n{{link}}",
  optOut: "Reply STOP if you prefer not to get these messages.",
  thanks: "Thank you for telling us, {{firstName|we appreciate it}}. Someone from {{company}} will contact you to make it right.",
  wa: {
    check: "Hi {{firstName|there}}, this is {{company}}. How did everything go? Reply 1 (bad) to 5 (great). Reply STOP to stop these messages.",
    link: "Hi {{firstName|there}}, this is {{company}}. Would you leave us a Google review? {{link}} Reply STOP to stop these messages.",
  },
  points: {
    positive: {
      quality: "Doing the job well is what we care about.",
      staff: "We will pass your words to the team.",
      speed: "We are glad it was quick.",
      cleanliness: "Leaving your place clean matters to us.",
    },
    negative: {
      delay: "Waiting longer than planned is frustrating.",
      communication: "You should have heard from us sooner.",
      quality: "The work should have met your expectations.",
      cleanliness: "We should have left everything clean.",
    },
  },
});

const spanish = templates({
  subject: "¿Cómo te fue?",
  check: "Hola {{firstName|de nuevo}},\n\nGracias por elegir a {{company}}. ¿Cómo salió todo? Responde con un número del 1 (mal) al 5 (excelente), o cuéntanos con tus palabras.",
  link: "Hola {{firstName|de nuevo}},\n\nGracias por elegir a {{company}}. ¿Compartirías tu experiencia en una reseña de Google? Toma un minuto:\n{{link}}",
  optOut: "Responde BAJA si prefieres no recibir estos mensajes.",
  thanks: "Gracias por contárnoslo{{#firstName}}, {{firstName}}{{/firstName}}. Alguien de {{company}} te contactará para resolverlo.",
  wa: {
    check: "Hola {{firstName|de nuevo}}, somos {{company}}. ¿Cómo salió todo? Responde del 1 (mal) al 5 (excelente). Responde BAJA para no recibir estos mensajes.",
    link: "Hola {{firstName|de nuevo}}, somos {{company}}. ¿Nos dejas una reseña en Google? {{link}} Responde BAJA para no recibir estos mensajes.",
  },
  points: {
    positive: {
      quality: "Hacer bien el trabajo es lo que más nos importa.",
      staff: "Le pasaremos tus palabras al equipo.",
      speed: "Nos alegra que fuera rápido.",
      cleanliness: "Dejar limpio tu espacio es importante para nosotros.",
    },
    negative: {
      delay: "Esperar más de lo previsto es frustrante.",
      communication: "Debimos avisarte antes.",
      quality: "El trabajo debió cumplir lo que esperabas.",
      cleanliness: "Debimos dejar todo limpio.",
    },
  },
});

/** Every option has a default except the review link. Unknown options are rejected: they are usually typos. */
const configSchema = z.strictObject({
  company: z.string().min(1).default("our team"),
  /** Your "write a review" link from Google Business Profile. */
  reviewLink: z.url({ protocol: /^https$/ }),
  /** Where an unhappy reviewer can reach you: a phone or an email. */
  contact: z.string().min(1).default("our office"),
  defaultLanguage: z.enum(["en", "es"]).default("en"),
  /**
   * - `check_first`: ask how it went; a bad answer goes to your team before the link is sent
   * - `link_to_everyone`: send the link at once
   */
  mode: z.enum(["check_first", "link_to_everyone"]).default("check_first"),
  /** After the team closes the task of an unhappy customer, send them the link too. Google forbids asking only happy ones. */
  linkAfterResolution: z.boolean().default(true),
  /** Without an answer to "how did it go?", the link goes out after these days. */
  noReplyDays: z.int().min(1).default(3),
  /** Failed sends before a person looks at it. */
  maxAttempts: z.int().min(1).max(10).default(3),
  triggers: z.array(z.enum(["deal_won", "appointment_completed"])).min(1).default(["deal_won", "appointment_completed"]),
  /** Wait after the job is done. */
  delayHours: z.int().min(0).default(24),
  /** Older jobs are not asked about. */
  maxAgeDays: z.int().min(1).default(14),
  /** A person is asked at most once in this time. */
  cooldownDays: z.int().min(1).default(180),
  /** A contact with one of these tags goes to your team instead of getting a message. */
  badExperienceTags: z.array(z.string()).default(["bad_experience"]),
  /** Stars from which a review counts as positive. */
  positiveFrom: z.int().min(2).max(5).default(4),
  channels: z.array(z.enum(["email", "whatsapp"])).min(1).default(["email", "whatsapp"]),
  whatsapp: z.strictObject({ optInSources: z.array(z.string()).default([]), optInTag: z.string().default("whatsapp_opt_in") }).prefault({}),
  businessHours: businessHoursSchema.prefault({}),
  ai: z
    .strictObject({
      enabled: z.boolean().default(true),
      minConfidence: z.number().min(0).max(1).default(0.6),
      timeoutMs: z.int().positive().default(10_000),
    })
    .prefault({}),
  templates: z.strictObject({ en: english, es: spanish }).prefault({}),
});

export type ReviewsConfig = z.output<typeof configSchema>;

/** Validates the JSON and fills in the defaults. Throws a readable error. */
export function parseConfig(input: unknown = {}): ReviewsConfig {
  const result = configSchema.safeParse(input);
  if (!result.success) throw new Error(`Invalid google-reviews config:\n${z.prettifyError(result.error)}`);
  return result.data;
}
