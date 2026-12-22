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
      subject: "Thanks for reaching out{{#firstName}}, {{firstName}}{{/firstName}}",
      body: "Hi {{firstName|there}},\n\nThanks for contacting {{company}} about {{service|your project}}. {{agent|Our team}} will get back to you shortly. If you want to speed things up, reply with the best time to call you.\n\n{{company}}",
    },
    es: {
      subject: "{{company}}: recibimos tu mensaje",
      body: "Hola {{firstName|y gracias por escribir}},\n\nEn {{company}} recibimos tu mensaje sobre {{service|tu proyecto}}. {{agent|Nuestro equipo}} te responderá en breve. Si quieres avanzar más rápido, responde con el mejor horario para llamarte.\n\n{{company}}",
    },
  },
  lead_reply_after_hours: {
    en: {
      subject: "Got your message{{#firstName}}, {{firstName}}{{/firstName}}",
      body: "Hi {{firstName|there}},\n\nThanks for contacting {{company}} about {{service|your project}}. We are closed right now, so {{agent|our team}} will get back to you{{#opensAt}} from {{opensAt}}{{/opensAt}}.\n\n{{company}}",
    },
    es: {
      subject: "{{company}}: recibimos tu mensaje",
      body: "Hola {{firstName|y gracias por escribir}},\n\nRecibimos tu mensaje sobre {{service|tu proyecto}}. Ahora estamos fuera de horario; {{agent|nuestro equipo}} te responderá en cuanto abramos{{#opensAt}} ({{opensAt}}){{/opensAt}}.\n\n{{company}}",
    },
  },
  invoice_email: {
    en: {
      subject: "Invoice {{number}} from {{company}}",
      body: "Hi {{firstName|there}},\n\nThank you for your business. Attached is invoice {{number}} for {{total}}{{#dueDate}}, due on {{dueDate}}{{/dueDate}}.\n\n{{company}}",
    },
    es: {
      subject: "Factura {{number}} de {{company}}",
      body: "Hola {{firstName|de nuevo}},\n\nGracias por tu confianza. Te enviamos la factura {{number}} por {{total}}{{#dueDate}}, con vencimiento el {{dueDate}}{{/dueDate}}.\n\n{{company}}",
    },
  },
  contract_email: {
    en: {
      subject: "Contract {{number}} from {{company}}",
      body: "Hi {{firstName|there}},\n\nGreat to have you on board. Attached is contract {{number}} for {{total}}. Please read it, sign it and send it back to us.\n\n{{company}}",
    },
    es: {
      subject: "Contrato {{number}} de {{company}}",
      body: "Hola {{firstName|de nuevo}},\n\nQué gusto trabajar contigo. Te enviamos el contrato {{number}} por {{total}}. Revísalo, fírmalo y devuélvenoslo.\n\n{{company}}",
    },
  },
  weekly_summary: {
    en: { body: "{{line1}}\n{{line2}}\n{{line3}}\n{{line4}}\n{{line5}}" },
    es: { body: "{{line1}}\n{{line2}}\n{{line3}}\n{{line4}}\n{{line5}}" },
  },
  weekly_recommendations: {
    en: { body: "{{rec1}}\n{{rec2}}\n{{rec3}}" },
    es: { body: "{{rec1}}\n{{rec2}}\n{{rec3}}" },
  },
  follow_up: {
    en: {
      subject: "Following up on {{service|your request}}",
      body: "Hi {{firstName|there}},\n\nJust checking in about {{service|your request}}.{{#recap}} You told us: \"{{recap}}\"{{/recap}} Would a quick call this week help?\n\n{{agent|The team}} at {{company}}",
    },
    es: {
      subject: "Seguimos pendientes de {{service|tu consulta}}",
      body: "Hola {{firstName|de nuevo}},\n\nTe escribimos para saber cómo vas con {{service|tu consulta}}.{{#recap}} Nos contaste: \"{{recap}}\"{{/recap}} ¿Te ayuda una llamada corta esta semana?\n\n{{agent|El equipo}} de {{company}}",
    },
  },
  follow_up_middle: {
    en: {
      subject: "Any questions about {{service|your request}}?",
      body: "Hi {{firstName|there}},\n\nDo you have any questions about {{service|your request}}?{{#recap}} I kept your note: \"{{recap}}\"{{/recap}} Reply with a good time and I will call you.\n\n{{agent|The team}} at {{company}}",
    },
    es: {
      subject: "¿Dudas sobre {{service|tu consulta}}?",
      body: "Hola {{firstName|de nuevo}},\n\n¿Te quedó alguna duda sobre {{service|tu consulta}}?{{#recap}} Tengo presente lo que nos dijiste: \"{{recap}}\"{{/recap}} Responde con un buen horario y te llamo.\n\n{{agent|El equipo}} de {{company}}",
    },
  },
  follow_up_last: {
    en: {
      subject: "Should I close your request?",
      body: "Hi {{firstName|there}},\n\nThis is my last message about {{service|your request}}, so I don't fill your inbox. If you still want help, just reply and we will pick it up right away.\n\n{{agent|The team}} at {{company}}",
    },
    es: {
      subject: "¿Cerramos tu consulta?",
      body: "Hola {{firstName|de nuevo}},\n\nEste es mi último mensaje sobre {{service|tu consulta}}, para no llenarte la bandeja. Si aún quieres ayuda, responde y lo retomamos enseguida.\n\n{{agent|El equipo}} de {{company}}",
    },
  },
};
