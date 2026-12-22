import type { Language } from "../../../src/core/index.ts";

/** Everything the bot can say, besides your FAQ and questions. AI never writes to the customer. */
const en = {
  greeting: "Hi {{firstName|there}}! I am the virtual assistant of {{company}}. I can answer questions and book a visit. To talk to a person, write PERSON.",
  askNeed: "How can we help you?",
  offer: "Would you like to book a visit? Tell me what you need.",
  askName: "What is your name?",
  slots: "These times are free:\n{{list}}\nReply with a number, or tell me another day or time.",
  notFree: "I have nothing free then.",
  noSlots: "I have no free times right now.",
  confirm: "📅 {{title}}\n{{when}}\nShall I book it? Reply YES or NO.",
  taken: "Sorry, that time was just taken.",
  booked: "✅ Booked: {{title}}\n{{when}}{{#location}}\nWhere: {{location}}{{/location}}\nTo move it write CHANGE, to cancel it write CANCEL.",
  moved: "✅ Moved: {{title}}\n{{when}}",
  existing: "You have {{title}}: {{when}}. To move it write CHANGE, to cancel it write CANCEL.",
  noAppointment: "I do not see an upcoming appointment.",
  askCancel: "Cancel {{title}}, {{when}}? Reply YES or NO.",
  cancelled: "Cancelled. If you need another time, write to us here.",
  kept: "Good, nothing changes. We will see you {{when}}.",
  pickOne: "Please reply with one of these.",
  unclear: "Sorry, I did not get that.",
  offTopic: "I can only help with {{company}}.",
  onlyText: "I can only read text messages for now.",
  thanks: "You are welcome!",
  human: "A person from our team will answer you here{{#opensAt}} when we open ({{opensAt}}){{/opensAt}}.",
  humanUpset: "I am sorry about this. A person from our team will answer you here{{#opensAt}} when we open ({{opensAt}}){{/opensAt}}.",
  humanUnknown: "I do not want to guess, so a person from our team will answer you here{{#opensAt}} when we open ({{opensAt}}){{/opensAt}}.",
  humanNotAFit: "Thanks. That may be outside what we do, so a person from our team will check it and answer you here.",
};

export type TextName = keyof typeof en;

const es: Record<TextName, string> = {
  greeting: "¡Hola{{#firstName}}, {{firstName}}{{/firstName}}! Soy el asistente virtual de {{company}}. Puedo resolver dudas y agendar una visita. Para hablar con una persona, escribe PERSONA.",
  askNeed: "¿En qué te podemos ayudar?",
  offer: "¿Te gustaría agendar una visita? Cuéntame qué necesitas.",
  askName: "¿Cómo te llamas?",
  slots: "Estos horarios están libres:\n{{list}}\nResponde con un número, o dime otro día u hora.",
  notFree: "No tengo nada libre en ese momento.",
  noSlots: "Por ahora no tengo horarios libres.",
  confirm: "📅 {{title}}\n{{when}}\n¿La agendo? Responde SÍ o NO.",
  taken: "Lo siento, ese horario se acaba de ocupar.",
  booked: "✅ Agendada: {{title}}\n{{when}}{{#location}}\nLugar: {{location}}{{/location}}\nPara moverla escribe CAMBIAR, para cancelarla escribe CANCELAR.",
  moved: "✅ Cambiada: {{title}}\n{{when}}",
  existing: "Tienes {{title}}: {{when}}. Para moverla escribe CAMBIAR, para cancelarla escribe CANCELAR.",
  noAppointment: "No veo ninguna cita próxima.",
  askCancel: "¿Cancelo {{title}}, {{when}}? Responde SÍ o NO.",
  cancelled: "Cancelada. Si necesitas otro horario, escríbenos por aquí.",
  kept: "Perfecto, no cambia nada. Nos vemos el {{when}}.",
  pickOne: "Responde con una de estas opciones, por favor.",
  unclear: "Perdón, no te entendí.",
  offTopic: "Solo puedo ayudarte con temas de {{company}}.",
  onlyText: "Por ahora solo puedo leer mensajes de texto.",
  thanks: "¡Con gusto!",
  human: "Una persona de nuestro equipo te responderá por aquí{{#opensAt}} cuando abramos ({{opensAt}}){{/opensAt}}.",
  humanUpset: "Lamento lo ocurrido. Una persona de nuestro equipo te responderá por aquí{{#opensAt}} cuando abramos ({{opensAt}}){{/opensAt}}.",
  humanUnknown: "No quiero adivinar, así que una persona de nuestro equipo te responderá por aquí{{#opensAt}} cuando abramos ({{opensAt}}){{/opensAt}}.",
  humanNotAFit: "Gracias. Puede que eso no sea lo que hacemos, así que una persona de nuestro equipo lo revisará y te responderá por aquí.",
};

export const DEFAULT_TEXTS: Readonly<Record<Language, Readonly<Record<TextName, string>>>> = { en, es };
export const TEXT_NAMES = Object.keys(en) as [TextName, ...TextName[]];
