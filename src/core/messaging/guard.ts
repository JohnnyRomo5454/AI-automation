/**
 * Rules for automatic messages. Forms are public: anyone can type a victim's email and put an advert
 * in the "name" box, so what people type is cleaned before it goes back out in your company's name.
 */
import { parseDate } from "../ai/parse.ts";
import { fold } from "../ai/text.ts";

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
