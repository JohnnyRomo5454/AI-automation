/**
 * Rules for automatic messages. Forms are public: anyone can type a victim's email and put an advert
 * in the "name" box, so what people type is cleaned before it goes back out in your company's name.
 */
import { parseDate } from "../ai/parse.ts";
import { fold, phrasePattern } from "../ai/text.ts";

const LINK = /(https?:|www\.|[\p{L}\p{N}-]\.(?:com|net|org|io|info|biz|xyz|ru|cn|ly|me|co|app|link|top|shop|test)\b|@)/iu;

const PROMISES: readonly [RegExp, string][] = [
  [/[$€£]\s?\d|\d\s?(?:%|usd|mxn|eur|dollars?|pesos|d[oó]lares)(?![\p{L}])/iu, "mentions an amount"],
  [/(?<![\p{L}])(?:discount|descuento|gratis|free of charge|sin costo|refund|reembolso)/iu, "offers money or a discount"],
  [/(?<![\p{L}])(?:guarantee|we promise|garantiza|garantizamos|te prometemos)/iu, "makes a promise"],
  [/https?:|www\./iu, "contains a link"],
  [/\{\{|\}\}|\[[^\]]*(?:name|nombre|company|empresa)[^\]]*\]/iu, "has an unfilled placeholder"],
];

/** Only for what AI writes. A service of yours can be called "Free roof inspection". */
const INVENTED: readonly [RegExp, string][] = [
  // "USD 50", and amounts in words: "fifty dollars", "veinte por ciento".
  [/(?<![\p{L}\d])(?:(?:usd|mxn|eur|cad|gbp|cop)\s?\d|\p{L}+\s(?:dollars|bucks|euros|d[oó]lares|percent|por ciento)(?![\p{L}])|\d+\s(?:percent|por ciento|off)(?![\p{L}]))/iu, "mentions an amount"],
  [
    /(?<![\p{L}\d])(?:half (?:the )?(?:price|off)|mitad de(?:l)? precio|sin (?:cargo|cobro|ning[uú]n costo)|gratuit[oa]s?|(?:no|without) (?:charge|cost)|won't charge|no te cobra(?:mos|remos)|costs? nothing|cuesta nada|te (?:lo |la )?regal(?:amos|o)|(?:special|better) price|(?:precio|descuento) especial|won't pay|no pagas|waive|on us(?=[.!]|$)|complimentary|on the house|cortes[ií]a de la casa|special offer|oferta especial|coupon|cup[oó]n|buy (?:one|1),? get|(?:two|2) for (?:one|1)|dos por uno|2\s?x\s?1)(?![\p{L}\d])/iu,
    "offers money or a discount",
  ],
  // "It's free" is an offer. "Ana is free on Tuesday" and "feel free" are not.
  [
    /(?<![\p{L}])(?:(?:it['’]s|is|are|be|totally|completely|100%|for) free(?=\s*(?:$|[.!,;)]|for you))|free (?:estimate|quote|inspection|consultation|visit|delivery|shipping|repair|trial|month|gift|service|installation|roof|call)s?(?![\p{L}]))/iu,
    "offers money or a discount",
  ],
];

/** A typed value that is safe to repeat in a message, or undefined. */
export function safeValue(value: string | undefined, maxLength = 60): string | undefined {
  const text = value?.replace(/[\p{Cc}\p{Cf}]+/gu, " ").replace(/\s+/g, " ").trim();
  if (!text || LINK.test(text) || /[<>{}]/.test(text) || text.length > maxLength) return undefined;
  return PROMISES.some(([pattern]) => pattern.test(text)) ? undefined : text;
}

/** Only letters, spaces, apostrophes, dots and hyphens: the first word of a name. */
export function safeName(value: string | undefined): string | undefined {
  const [first] = (safeValue(value, 80) ?? "").split(" ");
  if (!first || first.length > 30 || first === "Unknown") return undefined;
  return /^\p{L}[\p{L}\p{M}'’.-]*$/u.test(first) ? first : undefined;
}

export const MAX_MESSAGE_LENGTH = 1200;

const numbersIn = (value: string): string[] => (value.match(/\d+(?:[.,]\d+)*/g) ?? []).map((item) => item.replaceAll(",", ""));

/** True when the text has a number that none of the facts has: a made-up amount, date or deadline. */
export function hasUnknownNumber(text: string, facts: readonly (string | number | undefined)[]): boolean {
  const known = new Set(facts.flatMap((value) => numbersIn(String(value ?? ""))));
  return numbersIn(text).some((value) => !known.has(value));
}

/** Why an AI draft must not be sent without a person reading it. Undefined when it can be sent. */
export function draftProblem(body: string, allowed: readonly string[] = []): string | undefined {
  if (body.trim() === "") return "is empty";
  if (body.length > MAX_MESSAGE_LENGTH) return "is too long";
  // Text you configured yourself, such as your website, does not count.
  const text = allowed.filter(Boolean).reduce((rest, value) => rest.replaceAll(value, " "), body);
  return [...PROMISES, ...INVENTED].find(([pattern]) => pattern.test(text))?.[1];
}

const OPT_OUT_WORDS = new Set(["stop", "stopplease", "pleasestop", "unsubscribe", "baja", "alto"]);
const OPT_OUT_PHRASES = [
  "unsubscribe",
  "stop messaging",
  "stop emailing",
  "stop texting",
  "stop contacting",
  "do not contact me",
  "don't contact me",
  "remove me from",
  "no me escriban",
  "no me escribas",
  "no me contacten",
  "no me contactes",
  "dar de baja",
  "darme de baja",
  "dejen de escribir",
];

/** Where an email program starts copying the earlier messages, or the signature. */
const HISTORY = [
  /^\s*On\b[^\n]*(?:\n[^\n]*)?\bwrote:\s*$/im,
  /^\s*El\b[^\n]*(?:\n[^\n]*)?\bescribi[oó]:\s*$/im,
  /^\s*-{2,}\s*(?:original message|mensaje original)\s*-{2,}/im,
  /^\s*(?:from|de):[^\n]*@/im,
  /^-- ?$/m,
];

/** Only what the person typed now: without the quoted history that email replies carry. */
export function newText(text: string): string {
  const unix = text.replace(/\r\n?/g, "\n");
  const end = Math.min(unix.length, ...HISTORY.map((pattern) => unix.search(pattern)).filter((at) => at >= 0));
  return unix
    .slice(0, end)
    .split("\n")
    .filter((line) => !line.trimStart().startsWith(">"))
    .join("\n")
    .trim();
}

const CONTACT_EN = "text|messag|email|e-mail|mail|contact|writ|call|phon|bother|spam";
const THINGS = String.raw`(?:(?:any|more|any ?more|your|these|those|mas|sus|tus|estos)\s)*(?:messages?|texts?|emails?|calls?|sms|spam|whatsapps?|mensajes?|correos?|llamadas?|textos?|publicidad|promociones)`;
/** What a request ends with. "Don't call me, text me" says how to write, not to stop. */
const POLITE_END = String.raw`(?:$|[.!;)]|,?\s*(?:please|por favor|thanks|thank you|gracias|again|any ?more|ever|nunca|jamas|from (?:you|us)|de (?:ustedes|su empresa)))`;
const END = String.raw`(?=\s*(?:${POLITE_END}|mas\s*${POLITE_END}))`;

/** Requests to be left alone, on folded text: lowercase and without accents. */
const OPT_OUT_REQUESTS: readonly RegExp[] = [
  new RegExp(String.raw`(?<!n't |not |no )\b(?:stop|quit) (?:${CONTACT_EN})ing me${END}`, "u"),
  new RegExp(String.raw`(?<!n't |not |no )\b(?:stop|quit) (?:sending|sending me|giving me)(?: me)? ${THINGS}\b`, "u"),
  // "If you don't text me back" and "why don't you text me" are not requests to stop.
  new RegExp(String.raw`(?<!\b(?:you|they|we|he|she|it|who) )\b(?:don't|dont|do not|never) (?:ever )?(?:text|message|email|contact|write(?: to)?|call|bother|spam) me${END}`, "u"),
  new RegExp(String.raw`(?<!\b(?:you|they|we|he|she|it|who) )\b(?:don't|dont|do not|never) (?:ever )?send me ${THINGS}\b`, "u"),
  new RegExp(String.raw`\b(?:don't|dont|do not|no longer) (?:want|wish)(?: to (?:receive|get))? ${THINGS}${END}`, "u"),
  new RegExp(String.raw`\bno more (?:messages|texts|emails|calls)${END}`, "u"),
  /\bleave (?:me|us) alone\b/u,
  /\b(?:take|remove) (?:me|my number|my email) (?:off|from)\b/u,
  new RegExp(String.raw`\bno me (?:escriban?|escribas|contacten?|contactes|molesten?|molestes|llamen?|llames)${END}`, "u"),
  new RegExp(String.raw`\bno me (?:manden?|mandes|envien?|envies) (?:nada|${THINGS})\b`, "u"),
  /\bya no me (?:manden?|mandes|envien?|envies)(?: (?:nada|mas))*(?=\s*(?:$|[.!]))/u,
  /\bdej(?:en|a|e|ame|enme|eme) de (?:escribir|mandar|enviar|llamar|contactar|molestar)(?:me|nos)?\b/u,
  /\bdej(?:a|e|en)me en paz\b/u,
  new RegExp(String.raw`\bno quiero (?:recibir )?${THINGS}${END}`, "u"),
  new RegExp(String.raw`\bno quiero que me (?:escriban?|contacten?|llamen?|manden ${THINGS}|envien ${THINGS})${END}`, "u"),
  /\b(?:borr|quit|saqu|elimin)(?:enme|eme|ame) de (?:su|la|tu|esta) lista\b/u,
];

/** "Not at night", "not before 9", "write to me here instead": a limit, not a goodbye. */
const LIMITS = /\b(?:before|after|until|at night|tonight|in the (?:morning|evening|afternoon)|instead|por la (?:noche|manana|tarde)|en la (?:noche|manana|tarde)|antes de|despues de|hasta|a esta hora|mejor por|prefiero|i prefer)\b/u;

/** A fixed rule, not an AI guess: did the person ask not to be contacted? */
export function isOptOut(text: string): boolean {
  // "Don't stop messaging me" asks for the opposite.
  const clean = fold(newText(text)).replace(/\b(?:don't|dont|do not|never) stop\b/gu, "keep");
  const letters = (value: string): string => value.replace(/[^\p{L}]/gu, "");
  // The first line alone counts too: phones add "Sent from my iPhone" under a bare "STOP".
  const [first = ""] = newText(text).split("\n");
  if (OPT_OUT_WORDS.has(letters(clean)) || OPT_OUT_WORDS.has(letters(fold(first)))) return true;
  if (OPT_OUT_PHRASES.some((phrase) => phrasePattern(phrase).test(clean))) return true;
  return !LIMITS.test(clean) && OPT_OUT_REQUESTS.some((pattern) => pattern.test(clean));
}

/** Emails and phones people type inside a text. The model does not need them to do its job. */
export const withoutContactData = (text: string): string =>
  text
    .replace(/[^\s@,;<>()"']+@[^\s@,;<>()"']+\.\p{L}{2,}/gu, "[email]")
    .replace(/(?<![\p{L}\d])\+?\(?\d[\d\s().-]{7,}\d(?![\p{L}\d])/gu, (found) => (found.replace(/\D/g, "").length < 9 || parseDate(found) !== null ? found : "[phone]"));

const YES = new Set(["yes", "y", "yep", "ok", "okay", "confirm", "si", "claro", "correcto", "confirmo", "va"]);
const NO = new Set(["no", "n", "nope", "cancel", "cancelar", "mal", "incorrecto"]);

/** What people add to a yes or a no. */
const POLITE = new Set("gracias thanks thank you please por favor esta bien correct right perfecto perfect sir boss jefe".split(" "));

/** "Sí, gracias" and 👍 are a yes. Anything with more to say is a new message. */
export function yesOrNo(text: string): "yes" | "no" | undefined {
  const said = fold(text.replace(/[👍✅]/gu, " yes ").replace(/[👎❌]/gu, " no "))
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word !== "" && !POLITE.has(word));
  if (said.length === 0) return undefined;
  if (said.every((word) => YES.has(word))) return "yes";
  return said.every((word) => NO.has(word)) ? "no" : undefined;
}
