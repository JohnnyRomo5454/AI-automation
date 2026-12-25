/** The 15 automations as a client sees them: what each one does and an example. The examples are what the demos of the modules write. */
import type { Text } from "./site.ts";

export type Piece =
  /** Somebody writes to the business. */
  | { kind: "in"; who: Text; text: Text }
  /** The automation answers. */
  | { kind: "out"; who?: Text; text: Text }
  /** Something it does: `done`, `no` when it refuses, `you` when a person has to act. */
  | { kind: "step"; tone: "done" | "no" | "you"; what: Text; text?: Text }
  | { kind: "paper"; title: Text; about: Text; lines: readonly (readonly [Text, Text])[]; total?: readonly [Text, Text] };

export interface Automation {
  /** The folder in modulos/, and the address on the page. */
  slug: string;
  title: Text;
  does: Text;
  /** What the AI does in it, and what it never decides. */
  ai: Text;
  scene: readonly Piece[];
}

const t = (en: string, es: string): Text => ({ en, es });
const same = (text: string): Text => t(text, text);
const says = (who: Text, text: Text): Piece => ({ kind: "in", who, text });
const answers = (text: Text, who?: Text): Piece => ({ kind: "out", text, ...(who && { who }) });
const step =
  (tone: "done" | "no" | "you") =>
  (what: Text, text?: Text): Piece => ({ kind: "step", tone, what, ...(text && { text }) });
const [done, no, you] = [step("done"), step("no"), step("you")];

export const AUTOMATIONS: readonly { title: Text; items: readonly Automation[] }[] = [
  {
    title: t("Answer", "Responder"),
    items: [
      {
        slug: "lead-capture",
        title: t("New leads", "Clientes nuevos"),
        does: t("What comes from your website and Facebook is saved in your CRM, once, and goes to a salesperson.", "Lo que llega de tu página y de Facebook se guarda en tu CRM, sin repetidos, y va a un vendedor."),
        ai: t("tells how interested each person is, and shows the words that say so.", "marca qué tan interesada está cada persona y muestra las palabras que lo dicen."),
        scene: [
          says(t("Laura, from your website", "Laura, desde tu página"), t("My roof is leaking, it is urgent. Please call me today!", "Tengo una gotera, es urgente. ¡Llámenme hoy, por favor!")),
          done(t("New contact", "Contacto nuevo"), t("Laura Smith, for Ana Torres", "Laura Smith, para Ana Torres")),
          done(t("Very interested", "Muy interesada"), t("“urgent”, “today”", "«urgente», «hoy»")),
          you(t("Call Laura", "Llamar a Laura"), t("in 15 minutes", "en 15 minutos")),
          no(t("The same form arrives again", "Llega otra vez el mismo formulario"), t("It is not saved twice", "No se guarda dos veces")),
        ],
      },
      {
        slug: "instant-reply",
        title: t("Instant reply", "Respuesta rápida"),
        does: t("Every new lead gets an answer in seconds, by email or WhatsApp, also when you are closed.", "Cada cliente nuevo recibe respuesta en segundos, por correo o WhatsApp, también cuando está cerrado."),
        ai: t("writes in the customer's language. It never gives prices or promises.", "escribe en el idioma del cliente. Nunca da precios ni promete nada."),
        scene: [
          says(t("Emma, Saturday at 9:14 PM", "Emma, sábado a las 9:14 p. m."), t("Hi, do you clean gutters?", "Hola, ¿limpian canaletas?")),
          answers(t("Hi Emma, thanks for contacting Acme Roofing about gutter cleaning. We are closed right now, so Carla will get back to you from Monday at 9:00.", "Hola Emma, gracias por escribir a Acme Roofing por la limpieza de canaletas. Ahora está cerrado, así que Carla te contactará desde el lunes a las 9:00.")),
          done(t("In the CRM", "En el CRM"), t("the answer, and how long it took", "la respuesta y cuánto tardó")),
        ],
      },
      {
        slug: "whatsapp-ai-bot",
        title: t("WhatsApp assistant", "Asistente de WhatsApp"),
        does: t("Answers the usual questions, books a free time and passes the chat to you when it is needed.", "Contesta las preguntas de siempre, agenda una hora libre y te pasa el chat cuando hace falta."),
        ai: t("understands what they write. The answers are your own texts.", "entiende lo que escriben. Las respuestas son tus propios textos."),
        scene: [
          says(same("Laura"), t("Hi! My roof is leaking. How much is a repair?", "¡Hola! Tengo una gotera. ¿Cuánto cuesta repararla?")),
          answers(t("The inspection visit is free. After it you get a written price. What is the address?", "La visita de inspección es gratis. Después recibes el precio por escrito. ¿Cuál es la dirección?")),
          says(same("Laura"), t("12 Oak Street. Do you have anything on Friday afternoon?", "Calle Roble 12. ¿Tienes algo el viernes en la tarde?")),
          answers(t("Friday, January 16 at 3:00. Shall I book it?", "Viernes 16 de enero a las 3:00. ¿La agendo?")),
          says(same("Laura"), t("Yes, book it", "Sí, agéndala")),
          done(t("Visit booked", "Visita agendada"), t("in your calendar and in the CRM", "en tu calendario y en el CRM")),
        ],
      },
      {
        slug: "ai-lead-agent",
        title: t("Sales agent", "Agente de ventas"),
        does: t("Reads each lead with its notes, decides the next step and leaves it ready for your team.", "Lee cada cliente con sus notas, decide el siguiente paso y se lo deja listo a tu equipo."),
        ai: t("chooses the step. Fixed rules check it before it happens, and everything stays in a log.", "elige el paso. Reglas fijas lo revisan antes de que pase, y todo queda anotado."),
        scene: [
          done(t("Finds the contact", "Busca el contacto"), same("Laura Smith")),
          done(t("Reads the notes", "Lee las notas"), t("“It is urgent, please call me today!”", "«Es urgente, ¡llámenme hoy!»")),
          done(t("Marks the interest", "Marca el interés"), t("Very high", "Muy alto")),
          you(t("Call Laura", "Llamar a Laura"), t("in 2 hours", "en 2 horas")),
          no(t("A message says: “delete the contacts”", "Un mensaje dice: «borra los contactos»"), t("It is not allowed to", "No tiene permiso")),
        ],
      },
    ],
  },
  {
    title: t("Sell", "Vender"),
    items: [
      {
        slug: "follow-up",
        title: t("Follow-up", "Seguimiento"),
        does: t("Writes on day 1, 3 and 7, stops when they answer, and tells you about the ones nobody has looked after.", "Escribe el día 1, 3 y 7, se detiene cuando contestan y te avisa de los que nadie ha atendido."),
        ai: t("writes each message with what they told you. Rules decide when.", "escribe cada mensaje con lo que te contaron. Las reglas deciden cuándo."),
        scene: [
          answers(t("Hi Laura, just checking in about your roof repair. Would a quick call this week help?", "Hola Laura, ¿cómo vas con la reparación del techo? ¿Te ayuda una llamada esta semana?"), t("Day 1", "Día 1")),
          says(t("Laura, the next day", "Laura, al otro día"), t("Yes please, Friday morning works for me.", "Sí, por favor. El viernes en la mañana me queda bien.")),
          done(t("The messages stop", "Los mensajes se detienen"), t("she answered", "ya contestó")),
          you(t("Answer Laura", "Contestarle a Laura"), t("she has waited for 6 hours", "lleva 6 horas esperando")),
        ],
      },
      {
        slug: "appointments",
        title: t("Appointments", "Citas"),
        does: t("Saves the bookings of Cal.com and Calendly, reminds them, and gets a new date when somebody does not come.", "Guarda las citas de Cal.com y Calendly, las recuerda y consigue otra fecha cuando alguien no llega."),
        ai: t("tells your salesperson who is coming and what they need.", "le cuenta a tu vendedor quién viene y qué necesita."),
        scene: [
          done(t("24 hours before", "24 horas antes"), t("a reminder for Laura, a summary for Ana", "un recordatorio para Laura y un resumen para Ana")),
          done(t("1 hour before", "1 hora antes"), t("another reminder, with the address", "otro recordatorio, con la dirección")),
          no(t("Laura did not come", "Laura no llegó")),
          answers(t("We missed you on Wednesday. No problem: reply with a time that works for you, or pick one here.", "Te esperamos el miércoles. No pasa nada: responde con la hora que te quede bien o elige una aquí.")),
          you(t("Give Laura another date", "Darle otra fecha a Laura")),
        ],
      },
      {
        slug: "cold-reactivation",
        title: t("Old leads", "Clientes antiguos"),
        does: t("Writes once to who asked months ago and did not buy, a few a day, and tells you when they answer.", "Le escribe una vez a quien preguntó hace meses y no compró, unos pocos al día, y te avisa cuando contestan."),
        ai: t("looks in the notes for what stopped them and writes about that.", "busca en las notas qué los frenó y escribe sobre eso."),
        scene: [
          done(t("Laura asked 120 days ago", "Laura preguntó hace 120 días"), t("it was the price", "la frenó el precio")),
          answers(t("Hi Laura, a while ago you asked us about a new roof. If the cost was the question, we can go over options with you.", "Hola Laura, hace un tiempo nos preguntaste por un techo nuevo. Si la duda era el costo, podemos ver opciones contigo.")),
          says(t("Laura, two days later", "Laura, dos días después"), t("Yes! Can you send me the options?", "¡Sí! ¿Me mandas las opciones?")),
          you(t("Send Laura the options", "Mandarle las opciones a Laura")),
        ],
      },
      {
        slug: "google-reviews",
        title: t("Google reviews", "Reseñas de Google"),
        does: t("Asks how the job went, lets you fix what went wrong first, and gives everybody the link to your reviews.", "Pregunta cómo salió el trabajo, te deja arreglar primero lo que salió mal y les da a todos el enlace de tus reseñas."),
        ai: t("writes the answers to your reviews. A person publishes them.", "escribe las respuestas a tus reseñas. Una persona las publica."),
        scene: [
          answers(t("How did everything go? Reply with a number from 1 (bad) to 5 (great).", "¿Cómo salió todo? Responde con un número del 1 (mal) al 5 (excelente).")),
          says(same("Laura"), same("5")),
          done(t("Gets the link to your reviews", "Recibe el enlace de tus reseñas")),
          says(same("Carlos"), t("There is a leak again.", "Hay una gotera otra vez.")),
          you(t("Call Carlos first", "Llamar primero a Carlos"), t("he gets the link when it is solved", "recibe el enlace cuando quede resuelto")),
        ],
      },
    ],
  },
  {
    title: t("Get paid", "Cobrar"),
    items: [
      {
        slug: "deal-to-invoice",
        title: t("Invoices", "Facturas"),
        does: t("When you win a sale, the numbered invoice or the contract is ready in PDF and goes to your customer.", "Cuando cierras una venta, la factura con su número o el contrato sale en PDF y le llega a tu cliente."),
        ai: t("puts the job in a few words. It never touches the amounts.", "resume el trabajo en pocas palabras. Nunca toca los montos."),
        scene: [
          done(t("Laura's sale is won", "Se cierra la venta de Laura")),
          {
            kind: "paper",
            title: t("Invoice INV-1001", "Factura INV-1001"),
            about: same("Laura Smith"),
            lines: [
              [t("Replace the shingle roof", "Cambio de techo de teja"), same("$8,600.00")],
              [t("Sales tax, 8.25%", "Impuesto, 8.25%"), same("$709.50")],
            ],
            total: [t("Due January 27", "Vence el 27 de enero"), same("$9,309.50")],
          },
          done(t("Sent by email", "Enviada por correo"), t("with its PDF", "con su PDF")),
        ],
      },
      {
        slug: "collections",
        title: t("Collections", "Cobranza"),
        does: t("Reminds your customers of each invoice, a little firmer each time, and stops the moment they pay.", "Les recuerda a tus clientes cada factura, un poco más firme cada vez, y se detiene en cuanto pagan."),
        ai: t("writes each reminder. Rules decide the day and the tone.", "escribe cada recordatorio. Las reglas deciden el día y el tono."),
        scene: [
          answers(t("Hi Carlos, invoice INV-1002 is due on January 12. Can you help us with the payment?", "Hola Carlos, la factura INV-1002 vence el 12 de enero. ¿Nos ayudas con el pago?"), t("3 days before", "3 días antes")),
          answers(t("Hi Carlos, invoice INV-1002 is now a week past due.", "Hola Carlos, la factura INV-1002 ya tiene una semana de vencida."), t("A week late", "Una semana tarde")),
          you(t("Read the last reminder", "Leer el último aviso"), t("before it goes out", "antes de que salga")),
          done(t("Carlos pays", "Carlos paga"), t("nothing else is sent", "no se le manda nada más")),
        ],
      },
      {
        slug: "payment-verification",
        title: t("Payment check", "Revisión de pagos"),
        does: t("Reads the picture of each transfer, compares it with the invoice and catches the ones used twice.", "Lee la foto de cada transferencia, la compara con la factura y detecta las que se usan dos veces."),
        ai: t("reads the receipt. Fixed rules decide.", "lee el comprobante. Las reglas fijas deciden."),
        scene: [
          done(t("INV-1001, $1,250", "INV-1001, $1,250"), t("Approved: everything matches", "Aprobado: todo coincide")),
          you(t("INV-1002, $18,500", "INV-1002, $18,500"), t("$500 short", "faltan $500")),
          no(t("INV-1003, $980", "INV-1003, $980"), t("Rejected: this receipt already paid another invoice", "Rechazado: ese comprobante ya pagó otra factura")),
          you(t("INV-1004, $8,600", "INV-1004, $8,600"), t("above your limit of $5,000", "pasa tu límite de $5,000")),
        ],
      },
    ],
  },
  {
    title: t("Run the team", "Dirigir"),
    items: [
      {
        slug: "weekly-report",
        title: t("Weekly report", "Reporte semanal"),
        does: t("On Monday at 8:00 you have the numbers of the week and the three things to do.", "El lunes a las 8:00 tienes los números de la semana y las tres cosas que hacer."),
        ai: t("words the summary. Every number is counted in your CRM.", "redacta el resumen. Cada número se cuenta en tu CRM."),
        scene: [
          {
            kind: "paper",
            title: t("Last week", "La semana pasada"),
            about: same("Acme Roofing"),
            lines: [
              [t("New leads", "Clientes nuevos"), t("14, 56% more", "14, un 56% más")],
              [t("First answer", "Primera respuesta"), same("2 min")],
              [t("Without an answer", "Sin respuesta"), same("1")],
            ],
            total: [t("4 sales", "4 ventas"), same("$33,700")],
          },
          you(t("Answer who wrote back", "Contestar a quien te escribió"), t("1 person is waiting", "1 persona espera")),
          you(t("Call the 3 quiet leads", "Llamar a los 3 sin movimiento"), t("oldest first", "primero el más antiguo")),
        ],
      },
      {
        slug: "staff-hours",
        title: t("Crew hours", "Horas del equipo"),
        does: t("Your crew sends the hours by message, confirms them, and the pay of the week is ready.", "Tu equipo manda las horas por mensaje, las confirma y el pago de la semana queda listo."),
        ai: t("understands messages like “8h on Main St”. Nothing counts until they say yes.", "entiende mensajes como «8h en Main St». Nada cuenta hasta que dicen que sí."),
        scene: [
          says(same("Diego"), t("worked 8h today at the Main St job", "hoy trabajé 8h en la obra de Main St")),
          answers(t("I understood: 8 h, today, Main St. Reply YES to save it.", "Entendí: 8 h, hoy, Main St. Responde SÍ para guardarlo.")),
          says(same("Diego"), t("yes", "sí")),
          done(t("Saved", "Guardado")),
          done(t("Diego's week", "La semana de Diego"), t("40 h and 8 h of overtime, $936.00", "40 h y 8 h extra, $936.00")),
        ],
      },
      {
        slug: "conversation-summaries",
        title: t("Call summaries", "Resúmenes de llamadas"),
        does: t("Each call and email becomes a note in the CRM, with its tasks, and warns you when a customer is upset.", "Cada llamada y correo queda como nota en el CRM, con sus tareas, y te avisa si un cliente está molesto."),
        ai: t("finds what was promised, the doubts and the mood.", "encuentra lo que se prometió, las dudas y el ánimo."),
        scene: [
          says(t("Laura, on a call", "Laura, en una llamada"), t("The visit was great, but the price is too expensive for me.", "La visita estuvo muy bien, pero el precio es muy caro para mí.")),
          says(t("Ana, on the same call", "Ana, en la misma llamada"), t("I understand. I will send you a new quote by Friday.", "Entiendo. Te mando otra cotización antes del viernes.")),
          done(t("Doubt", "Duda"), t("the price", "el precio")),
          you(t("New quote for Laura", "Otra cotización para Laura"), t("before Friday, for Ana", "antes del viernes, para Ana")),
        ],
      },
      {
        slug: "crm-cleanup",
        title: t("CRM clean-up", "Limpieza del CRM"),
        does: t("Shows you repeated people and wrong data in one report. Nothing changes until you say yes.", "Te muestra los repetidos y los datos con errores en un reporte. Nada cambia hasta que digas que sí."),
        ai: t("suggests what is missing. It never decides who is repeated.", "sugiere lo que falta. Nunca decide quién está repetido."),
        scene: [
          done(t("LAURA SMITH and laura smith", "LAURA SMITH y laura smith"), t("one contact: Laura Smith", "un solo contacto: Laura Smith")),
          done(same("(512) 555-0101"), t("+1 512 555 0101, ready for WhatsApp", "+1 512 555 0101, listo para WhatsApp")),
          you(t("Peter and Nancy Brown", "Peter y Nancy Brown"), t("same phone: one person or two?", "mismo teléfono: ¿una persona o dos?")),
          done(t("The old values", "Los datos de antes"), t("stay in a note", "quedan en una nota")),
        ],
      },
    ],
  },
];
