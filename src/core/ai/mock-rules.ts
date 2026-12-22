import type { Draft, Language } from "./types.ts";

/** If the text contains one of the keywords, it is a vote for `label`. Case and accents are ignored. */
export interface KeywordRule {
  label: string;
  keywords: readonly string[];
  /** Default 1. */
  weight?: number;
}

/** Lead temperature, in English and Spanish. */
export const DEFAULT_RULES: readonly KeywordRule[] = [
  {
    label: "hot",
    weight: 2,
    keywords: [
      "urgent", "urgently", "asap", "as soon as possible", "right away", "immediately", "today", "tomorrow",
      "this week", "ready to buy", "ready to start", "ready to sign", "emergency", "book a call", "call me",
      "urgente", "lo antes posible", "cuanto antes", "de inmediato", "hoy", "mañana mismo", "esta semana",
      "listo para empezar", "lista para empezar", "listo para comprar", "lista para comprar", "emergencia",
      "llamenme", "llámame",
    ],
  },
  {
    label: "warm",
    keywords: [
      "price", "prices", "pricing", "quote", "quotes", "estimate", "how much", "cost", "costs", "interested", "more information",
      "more info", "next month", "available", "demo",
      "precio", "precios", "cotización", "presupuesto", "cuánto cuesta", "cuánto cobran", "costo", "me interesa",
      "interesado", "interesada", "más información", "próximo mes", "disponible", "disponibilidad",
    ],
  },
  {
    label: "cold",
    weight: 2,
    keywords: [
      "just looking", "just browsing", "just curious", "no rush", "not urgent", "not interested", "not ready",
      "no budget", "next year", "maybe later", "someday", "unsubscribe",
      "solo estoy mirando", "solo mirando", "solo curiosidad", "por curiosidad", "sin apuro", "sin prisa",
      "no tengo prisa", "no tengo apuro", "no hay prisa",
      "no es urgente", "no me interesa", "no estoy interesado", "no estoy interesada", "sin presupuesto",
      "próximo año", "tal vez después", "más adelante", "algún día",
    ],
  },
];

/** `{{name}}` is required; `{{name|text}}` uses the text when the context does not have it. */
export type DraftTemplate = Record<Language, Draft>;

export const DEFAULT_TEMPLATES: Readonly<Record<string, DraftTemplate>> = {
  lead_reply: {
    en: {
      subject: "Thanks for reaching out, {{firstName|there}}",
      body: "Hi {{firstName|there}},\n\nThanks for contacting {{company}} about {{service|your project}}. {{agent|Our team}} will get back to you shortly. If you want to speed things up, reply with the best time to call you.\n\n{{company}}",
    },
    es: {
      subject: "{{company}}: recibimos tu mensaje",
      body: "Hola {{firstName|y gracias por escribir}},\n\nEn {{company}} recibimos tu mensaje sobre {{service|tu proyecto}}. {{agent|Nuestro equipo}} te responderá en breve. Si quieres avanzar más rápido, responde con el mejor horario para llamarte.\n\n{{company}}",
    },
  },
};
