/* The simulated assistant. It only follows the rules on the Rules page. It never makes up a price. */
import { TODAY } from "./businesses.js";
import { detectLanguage } from "./core/ai/text.js";
import { isOptOut } from "./core/messaging/opt-out.js";

export const norm = (s) =>
  [...String(s).normalize("NFC")]
    .map((c) => (c.length > 1 ? c : c.normalize("NFD")[0].toLowerCase()))
    .join("")
    .replace(/[’‘]/g, "'");
export const clockT = (m) => {
  const h = Math.floor(m / 60);
  return `${((h + 11) % 12) + 1}:${String(m % 60).padStart(2, "0")}`;
};
export const slotL = ([d, m]) => [
  `${d < 2 ? TODAY[d][0].toLowerCase() : TODAY[d][0]} at ${clockT(m)}`,
  `${d < 2 ? TODAY[d][1].toLowerCase() : "el " + TODAY[d][1].toLowerCase()} a la${Math.floor((m / 60 + 11) % 12) + 1 === 1 ? "" : "s"} ${clockT(m)}`,
];
export const cap = (s) => s[0].toUpperCase() + s.slice(1);
export const both = (f, ...a) => [0, 1].map((i) => f[i](...a.map((x) => (Array.isArray(x) ? x[i] : x))));
export const join = (...p) =>
  [0, 1].map((i) =>
    p
      .filter(Boolean)
      .map((x) => x[i])
      .join(" "),
  );
/** What customers say, on text without capitals or accents. */
const X = {
  robot:
    /\b(are you|is this|am i (talking|speaking|writing) (to|with)) (a |an )?(real |actual )?(person|human|robot|bot|machine|ai|computer)\b|\b(eres|es usted|hablo con|esto es|estoy hablando con|me contesta) (un |una )?(persona|humano|robot|bot|maquina|ia|computadora)\b/,
  person:
    /\b(a human|real person|human being|live agent)\b|(talk|speak|chat) (to|with) (a |an |some|the |your )?(real |live )?(person|one|human|agent|body|owner|manager|boss|someone)|(hablar|comunicar\w*|pasame|paseme) con (una |un |el |la |su |tu )?(persona|alguien|humano|duen[oa]|encargad[oa]|gerente|jefe|jefa)|persona real/,
  cancel: /\bcancel(ar|arla|arlo|ing|ed|o|en|e)?\b|\banular(la|lo)?\b/,
  no: /\b(not|no longer) interested\b|\bno,? thank(s| you)\b|\b(do not|don't|dont) (need|want) (it|this|one|you|your help)\b|\bno longer (need|want)\b|\bchanged my mind\b|\b(found|hired|went with|going with) (someone|somebody|another|a different)\b|\balready (fixed|solved|hired|found) (it|someone|somebody|one|another)\b|\bno (me|nos) interesa\b|\bno,? gracias\b|\bya no (lo |la |me |nos )?(necesit\w+|interesa|quier\w+)\b|\bcambi(e|amos) de (opinion|idea)\b|\b(encontr|contrat)\w+ a (otr[ao]|alguien|una persona)\b|\bya (lo |la )?(resolv|arregl|solucion|repar|contrat|consegu)\w+\b/,
  later:
    /\b(not (ready|yet)|(isn't|not) (a|the) (good|right) time|maybe (later|next)|just (looking|browsing|curious)|(need|have) to think|think(ing)? about it|get back to you|todavia no|aun no|mas adelante|por ahora no|solo (estoy|estaba) (viendo|mirando|preguntando)|(lo|la) (voy a|tengo que) pensar|pensarlo)\b/,
  /* On a phone, few people write the question mark. */
  asks: /^\W*(?:(?:hey|hi|hello|so|and|ok|also|hola|oye|disculpa|perdon|una pregunta|quick question|y|e)[ ,]+)*(?:do|does|did|are|is|am|was|were|can|could|would|will|should|have|has|where|when|who|whose|what|what's|whats|which|how|why|send me|show me|tienen|tienes|tiene|dan|hacen|donde|cuando|quien|quienes|cual|cuales|que|como|por que|puedo|pueden|podria|podrian|se puede|aceptan|hay|estan|son|cubren|incluye|mandame|mandeme|enviame|envieme|muestrame)\b/,
  hours:
    /\b(what|which) (are )?(your )?(hours|opening times|days)\b|\bwhen (do|are) you (open|close|work)\b|\bare you open\b|\bwhat time do you (open|close)\b|\b(business|opening|working) hours\b|\b(que|cual|cuales)( es| son)? (tu |su |el |los |sus )?(horarios?|dias)\b|\ba que hora (abren|cierran|atienden|trabajan)\b|\bcuando (abren|atienden|trabajan)\b|\bestan abiertos\b/,
  long: /\bhow (long|many (days|weeks|hours))\b|\bcuanto (tiempo|tarda\w*|dura\w*|demora\w*|se (tarda|demora)\w*)\b|\bcuantos dias\b/,
  does: /\bdo you (guys |also )*(do|make|install|fix|repair|clean|replace|work|offer|handle|build|design|treat)\b|\b(hacen|instalan|ponen|colocan|arreglan|reparan|trabajan|limpian|cambian|ofrecen|disenan|manejan)\b/,
  tongue: /\b(in|speak|hablan?|atienden) (en )?(spanish|english|espanol|ingles)\b/,
  paper: /\b(invoice|receipt|payment|pay by|credit card|factura|recibo|comprobante|tarjeta|transferencia)\b/,
  upset:
    /\b(angry|furious|unacceptable|ridiculous|disappointed|complain\w*|scam|refund|lawyer|worst|awful|rude|overcharged)\b|terrible (service|company|experience)|(nobody|no one) (answers?|answered|called|came)|\b(charged|billed) (me |us )?(twice|again|wrong|extra|too much)\b|\b(enojad\w|molest\w|furios\w|inaceptable|pesimo|estafa|reembolso|abogado|queja\w*|reclamo|groser\w|maleducad\w)\b|mal servicio|nadie (me )?(contesta|contesto|llamo|vino)|\bcobraron (dos veces|doble|de mas|mal|otra vez)\b/,
  med: /\b(can|should|could|must|may) i (still )?(take|eat|drink|stop|use)\b|what should i (take|do)\b|is (it|this) (normal|safe|dangerous|serious|infected)|\b(pills?|medicine|medication|dose|dosage|antibiotics?|ibuprofen|painkillers?)\b|(puedo|debo|tengo que) (seguir )?(tomar|comer|beber|dejar)|que (tomo|hago|me tomo)|es (normal|peligroso|grave|seguro)|\b(pastillas?|medicina|medicamentos?|dosis|antibioticos?|ibuprofeno)\b/,
  price:
    /\b(how much|prices?|pricing|costs?|quote|estimates?|ballpark|rough (idea|number)|rates?|fees?|charge|discounts?|cheaper)\b|\d ?% off\b|\b(descuentos?|rebaja|mas barato)\b|\bcuanto(?! antes| tiempo| tarda| dura| demora| se (tarda|demora))\b|\bprecios?\b|\bcotiza\w*|\bcostos?\b|\btarifas?\b|(un|dame|dar\w*|hacer\w*) presupuesto/,
  book: /\b(earliest|soonest|next (opening|available)|lo mas pronto|cuando (hay|tienen) (espacio|cupo|cita)|come|visit|appointment|book|schedule|available|availability|meet|see me|look at|call me|talk on)\b|\b(venir|vengan|visita|cita|agendar|agenda|disponib\w*|horario|atender|llamar|llamame|hablar el)\b/,
  move: /\b(move|reschedule|change|switch|postpone)\b.*\b(visit|appointment|call|it|time|day)\b|(mover|cambiar|reagendar|reprogramar|posponer)/,
  weekend: /\b(saturdays?|sundays?|weekends?|sabados?|domingos?|fin(es)? de semana)\b/,
  far: /next (week|month|year|monday|tuesday|wednesday|thursday|friday)|(proximo|siguiente|otro) (lunes|martes|miercoles|jueves|viernes)|(lunes|martes|miercoles|jueves|viernes) que viene|(proxim[ao]|otra|siguiente) (semana|mes)|(semana|mes) (que viene|proxim[ao])|\b\d{1,2}[/-]\d{1,2}\b|\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.? \d{1,2}\b|\b\d{1,2} de (ene|feb|mar|abr|may|jun|jul|ago|sep|oct|nov|dic)/,
  yes: /^\W*(yes|yeah|yep|sure|ok|okay|perfect|great|sounds good|works|go ahead|let'?s do it|deal|si|claro|dale|perfecto|vale|de acuerdo|adelante|acepto|listo)\b/,
  thanks: /\b(thanks|thank you|gracias)\b/,
  bye: /^\W*(ok(ay)?[ ,.!]*)?(thanks|thank you|gracias|that'?s all|nothing else|eso (es|era|seria) todo|nada mas)\b(?!.*\b(but|pero|need|necesito|want|quiero|can|puede)\b)/,
  hi: /^\W*(hi|hello|hey|good (morning|afternoon|evening)|hola|buen[oa]s( dias| tardes| noches)?)\b\W*(there|team|everyone)?\W*(how are you( doing| today)?|how is it going|how's it going|como (estas?|estan|les? va)|que tal|todo bien)?\W*$/,
  hint: /^.{0,24}\b(a |quick |one )?(question|una pregunta|una consulta|una duda)\W*$/,
  morning: /\bmorning\b|\b(por|en) la manana\b|\btemprano\b/,
  afternoon: /\bafternoon\b|\bevening\b|\btonight\b|\bafter (work|lunch)\b|\b(por|en|a) la (tarde|noche)\b|\besta (tarde|noche)\b|\bdespues (del|de) (trabajo|trabajar|almuerzo|comer)\b/,
  none: /\b(neither|none|another (time|day)|other (time|day)s?|can'?t (make|do)|ninguna?|otr[ao] (hora|dia|horario)|no puedo)\b/,
};
const DAYS = [
  /\b(today|tonight|hoy|esta (tarde|noche)|monday|lunes)\b/,
  /\b(tomorrow|tuesday|martes|manana)\b/,
  /\b(wednesday|miercoles)\b/,
  /\b(thursday|jueves)\b/,
  /\b(friday|viernes)\b/,
];
/* "Mañana" is tomorrow, and "por la mañana" is a part of any day. */
const dayOf = (text) => {
  const s = text.replace(/\b(por|en|de) la manana\b/g, " ");
  const i = DAYS.findIndex((r) => r.test(s));
  return i < 0 ? null : i;
};
function timeOf(s, loose) {
  const m =
    s.match(/\b(\d{1,2}):(\d\d)\b/) ||
    s.match(/\b(?:at|a las?) (\d{1,2})(?!\d)/) ||
    s.match(/\b(\d{1,2}) ?(?:am|pm|a\.m|p\.m)\b/) ||
    (loose && s.match(/(?:^|[^$\w,.])(\d{1,2})\b(?![\d,.]*\d)/));
  return m ? { h: +m[1] % 12, m: m[2] === undefined ? null : +m[2] } : null;
}
const sameT = (sl, t) => Math.floor(sl[1] / 60) % 12 === t.h && (t.m === null ? true : sl[1] % 60 === t.m);
export function amount(raw) {
  let best = null;
  for (const m of norm(raw).matchAll(/\$ ?(\d[\d,.]*) ?(k|mil)?\b|\b(\d[\d,.]*) ?(k|mil|usd|dollars|dolares)\b/g)) {
    let n = parseFloat((m[1] || m[3]).replace(/[,.](?=\d{3}(\D|$))/g, "").replace(/[,.]$/, ""));
    const u = m[2] || m[4];
    if (u === "k" || u === "mil") n *= 1000;
    if (!best || n > best.n) best = { n, q: raw.substr(m.index, m[0].length).trim() };
  }
  return best;
}
/** The language of a message: 0 is English and 1 Spanish. Undefined when it is too short to tell. */
export const tongue = (raw) => {
  const seen = detectLanguage(raw, "en");
  return seen === detectLanguage(raw, "es") ? (seen === "es" ? 1 : 0) : undefined;
};
export const freeSlots = (B, clock) => {
  const o = [];
  for (let d = 0; d < 5; d++) for (const m of B.times) if (!(d === 0 && m <= clock + 30) && !B.book[d + "-" + m]) o.push([d, m]);
  return o;
};
function urgentOf(B, raw) {
  const s = norm(raw),
    o = [];
  for (const r of B.rules.urgent) {
    if (r.min) {
      const a = amount(raw);
      if (a && a.n > r.min) o.push({ l: r.l, q: a.q });
      continue;
    }
    /* What only looks urgent is covered with spaces, so the rest keeps its place. */
    const text = r.not ? s.replace(r.not, (x) => " ".repeat(x.length)) : s;
    const m = r.rx ? text.match(r.rx) : null,
      i = r.rx ? (m ? m.index : -1) : s.indexOf(norm(r.word)),
      n = r.rx ? (m ? m[0].length : 0) : r.word.length;
    if (i >= 0) o.push({ l: r.l, q: raw.normalize("NFC").substr(i, n).trim() });
  }
  return o;
}
/* Reads one customer message and decides what to do. Changes nothing. */
export function plan(B, lead, raw, clock) {
  const s = norm(raw),
    C = B.rules.can,
    P = B.rules.pass,
    first = !lead || !lead.msgs.some((m) => m.f !== "c"),
    n = (lead?.name || "").split(" ")[0];
  const out = { urgent: urgentOf(B, raw), pass: null, reply: null, offer: null, book: null, stop: false, price: false };
  const hi = first
    ? [`Hi${n ? " " + n : ""}, I'm the AI assistant at ${B.co}.`, `Hola${n ? " " + n : ""}, soy el asistente de IA de ${B.co}.`]
    : null;
  const say = (...p) => {
    out.reply = join(hi, ...p);
    return out;
  };
  const give = (id, ...p) => {
    out.pass = id;
    return say(...p);
  };
  /* "Good morning" and "buenas tardes" say hello, not when. */
  const when = s.replace(/good (morning|afternoon|evening)|buen[oa]s (dias|tardes|noches)/g, ""),
    inPart = X.morning.test(when) ? ([, m]) => m < 720 : X.afternoon.test(when) ? ([, m]) => m >= 720 : null;
  const er = B.med
    ? ["If it is an emergency, call your local emergency number.", "Si es una emergencia, llama al número de emergencias de tu zona."]
    : null;
  if (isOptOut(raw)) {
    out.stop = true;
    out.urgent = [];
    out.reply = ["Understood. We will not write to you again.", "Entendido. No te volveremos a escribir."];
    return out;
  }
  if (first && !C.first) {
    out.pass = "nofirst";
    return out;
  }
  if (X.robot.test(s))
    return give("person", [
      "I'm an AI assistant, not a person. Somebody from the team will answer you here.",
      "Soy un asistente de IA, no una persona. Alguien del equipo te contestará aquí.",
    ]);
  if (X.person.test(s)) return give("person", ["Of course. A person will answer you here.", "Claro. Una persona te contestará aquí."]);
  if (B.med && X.med.test(s))
    return give(
      "medical",
      [
        "I can't give medical advice. A person from the clinic will answer you.",
        "No puedo dar consejos médicos. Una persona de la clínica te contestará.",
      ],
      er,
    );
  if (P.includes("upset") && X.upset.test(s))
    return give("upset", ["I'm sorry about this. A person will answer you here.", "Lamento lo que pasó. Una persona te va a escribir aquí."]);
  const open = freeSlots(B, clock),
    /* The part of the day they asked for goes first. */
    free = inPart ? [...open.filter(inPart), ...open.filter((f) => !inPart(f))] : open,
    price = X.price.test(s),
    bookIt = (sl) => {
      out.book = sl;
      return say(both(B.bookT, slotL(sl)));
    };
  const offer = (list, ...pre) => {
    const a = [...list, ...free.filter((f) => !list.includes(f))].slice(0, 2);
    if (!C.book) return give("nobook", ...pre, ["A person will give you a time.", "Una persona te confirmará la hora."]);
    if (a.length < 2) {
      if (!a.length)
        return give("date", ...pre, [
          "This week is full. A person will answer you with a time.",
          "Esta semana ya no hay espacio. Una persona te escribirá para darte una hora.",
        ]);
      out.offer = a;
      return say(...pre, [`We have ${slotL(a[0])[0]}. Does it work for you?`, `Tenemos ${slotL(a[0])[1]}. ¿Te queda bien?`]);
    }
    out.offer = a;
    return say(...pre, both(B.offerT, slotL(a[0]), slotL(a[1])));
  };
  const day = dayOf(s),
    time = timeOf(s, !!lead?.offer);
  if (X.cancel.test(s))
    return give("cancel", [
      `I'll tell the team, and a person will confirm it here.`,
      "Le aviso al equipo y una persona te lo confirma aquí.",
    ]);
  if (X.no.test(s) && day === null && !time && !out.urgent.length) {
    out.no = true;
    return say([
      "Understood, thank you for telling us. If you need us one day, write here.",
      "Entendido, gracias por avisar. Si algún día nos necesitas, escribe aquí.",
    ]);
  }
  if (X.later.test(s) && !out.urgent.length)
    return say(["No problem. When you are ready, write here.", "Sin problema. Cuando estés listo, escribe aquí."]);
  if (lead?.offer && !price && !X.weekend.test(s) && !X.far.test(s)) {
    const O = lead.offer.filter((o) => free.some((f) => f[0] === o[0] && f[1] === o[1]));
    let c = O;
    if (X.none.test(s)) {
      const rest = free.filter((f) => !lead.offer.some((o) => o[0] === f[0] && o[1] === f[1]));
      return offer(rest.length ? rest : free);
    }
    if (/\b(first|primer[ao]?)\b/.test(s)) c = O.slice(0, 1);
    else if (/\b(second|segund[ao])\b/.test(s)) c = O.slice(1, 2);
    else {
      if (day !== null) c = c.filter((o) => o[0] === day);
      if (time) c = c.filter((o) => sameT(o, time));
    }
    if (
      c.length === 1 &&
      (day !== null || time || O.length === 1 || c.length < O.length) &&
      (day !== null || time || /first|second|primer|segund/.test(s) || X.yes.test(s))
    )
      return bookIt(c[0]);
    if (c.length && (day !== null || time || X.yes.test(s))) return offer(c);
  }
  if (price) {
    out.price = true;
    const more = X.book.test(s) || out.urgent.length;
    if (C.price)
      return C.book && more
        ? offer(
            free.filter((f) => day === null || f[0] === day),
            B.priceT,
          )
        : say(B.priceT);
    if (P.includes("price")) {
      const pre = ["A person will send you the price.", "Una persona te enviará el precio."];
      if (C.book && more && !lead?.slot) {
        offer(
          free.filter((f) => day === null || f[0] === day),
          pre,
        );
        out.pass = out.pass || "price";
        return out;
      }
      return give("price", pre);
    }
    return offer(free, [`We give the price after a ${B.visit[0]}.`, `Damos el precio después de una ${B.visit[1]}.`]);
  }
  const wants = day !== null || time || X.book.test(s) || X.move.test(s),
    ours = B.service.test(s) || (!!B.verbs?.test(s) && !B.notOurs.test(s)),
    unsure = (...x) => (P.includes("unsure") ? give("unsure", ...x) : null);
  if (X.weekend.test(s))
    return give("closed", [
      "We don't open on weekends. I'll ask the team and a person will answer you.",
      "No abrimos los fines de semana. Le pregunto al equipo y una persona te escribe.",
    ]);
  if (X.far.test(s))
    return give("date", [
      "I can only see the calendar for this week. A person will answer you with a time.",
      "Solo veo la agenda de esta semana. Una persona te escribirá para darte una hora.",
    ]);
  if (X.hours.test(s))
    return offer(
      free.filter((f) => day === null || f[0] === day),
      ["We open Monday to Friday.", "Abrimos de lunes a viernes."],
    );
  if (X.long.test(s) && !X.book.test(s)) {
    const x = unsure([
      "It depends on the job, and I don't want to guess. A person will answer you here.",
      "Depende del trabajo y no quiero adivinar. Una persona te contestará aquí.",
    ]);
    if (x) return x;
  }
  if (lead && lead.stage === B.quoteStage && X.yes.test(s))
    return give("yes", [
      "Great. A person will write to you with the next step.",
      "Genial. Una persona te escribirá con el siguiente paso.",
    ]);
  if (wants) {
    if (!C.book) return offer([]);
    if (day !== null && time) {
      const hit = free.find((f) => f[0] === day && sameT(f, time));
      if (hit) return bookIt(hit);
      return offer(
        free.filter((f) => f[0] === day),
        ["That time is not free.", "A esa hora ya no hay espacio."],
      );
    }
    if (time) return offer(free.filter((f) => sameT(f, time)));
    if (day !== null) {
      const l = free.filter((f) => f[0] === day);
      return l.length
        ? offer(l, B.med && out.urgent.some((u) => u.l[0] !== "Today or tomorrow") ? er : null)
        : offer([], ["That day is full.", "Ese día ya no hay espacio."]);
    }
    return offer(free);
  }
  if (X.bye.test(s) || (!first && (X.thanks.test(s) || X.yes.test(s))))
    return say(["You're welcome. Write here if you need anything else.", "De nada. Escribe aquí si necesitas algo más."]);
  if (X.hi.test(s) || !/\p{L}/u.test(s)) return say(["How can I help you?", "¿En qué te puedo ayudar?"]);
  if (X.tongue.test(s)) return say(["Yes, in English or Spanish. What do you need?", "Sí, en español o en inglés. ¿Qué necesitas?"]);
  if (X.hint.test(s)) return say(["Sure, tell me.", "Claro, dime."]);
  if ((ours || out.urgent.length) && !lead?.slot && !X.paper.test(s))
    return offer(free, X.does.test(s) && !out.urgent.length ? B.doT : B.med && out.urgent.length ? er : null);
  if (first && !raw.includes("?") && !X.asks.test(s) && !X.paper.test(s) && !B.notOurs?.test(s))
    return say(["Can you tell me more about what you need?", "¿Me cuentas un poco más de lo que necesitas?"]);
  if (P.includes("unsure"))
    return give("unsure", [
      "I'm not sure about that. A person will answer you here.",
      "No estoy seguro de eso. Una persona te contestará aquí.",
    ]);
  return say([
    `I don't have that information. I can help you book a ${B.visit[0]}.`,
    `No tengo esa información. Te puedo ayudar a agendar una ${B.visit[1]}.`,
  ]);
}
