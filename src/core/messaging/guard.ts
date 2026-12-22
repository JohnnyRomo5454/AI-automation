/**
 * Rules for automatic messages. Forms are public: anyone can type a victim's email and put an advert
 * in the "name" box, so what people type is cleaned before it goes back out in your company's name.
 */
import { fold, phrasePattern } from "../ai/text.ts";

const LINK = /(https?:|www\.|[\p{L}\p{N}-]\.(?:com|net|org|io|info|biz|xyz|ru|cn|ly|me|co|app|link|top|shop|test)\b|@)/iu;

const PROMISES: readonly [RegExp, string][] = [
  [/[$€£]\s?\d|\d\s?(?:%|usd|mxn|eur|dollars?|pesos|d[oó]lares)(?![\p{L}])/iu, "mentions an amount"],
  [/(?<![\p{L}])(?:discount|descuento|gratis|free of charge|sin costo|refund|reembolso)/iu, "offers money or a discount"],
  [/(?<![\p{L}])(?:guarantee|we promise|garantiza|garantizamos|te prometemos)/iu, "makes a promise"],
  [/https?:|www\./iu, "contains a link"],
  [/\{\{|\}\}|\[[^\]]*(?:name|nombre|company|empresa)[^\]]*\]/iu, "has an unfilled placeholder"],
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

/** Why an AI draft must not be sent without a person reading it. Undefined when it can be sent. */
export function draftProblem(body: string, allowed: readonly string[] = []): string | undefined {
  if (body.trim() === "") return "is empty";
  if (body.length > MAX_MESSAGE_LENGTH) return "is too long";
  // Text you configured yourself, such as your website, does not count.
  const text = allowed.filter(Boolean).reduce((rest, value) => rest.replaceAll(value, " "), body);
  return PROMISES.find(([pattern]) => pattern.test(text))?.[1];
}

const OPT_OUT_WORDS = new Set(["stop", "unsubscribe", "baja", "alto", "cancelar"]);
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

/** A fixed rule, not an AI guess: did the person ask not to be contacted? */
export function isOptOut(text: string): boolean {
  const clean = fold(text);
  if (OPT_OUT_WORDS.has(clean.replace(/[^\p{L}]/gu, ""))) return true;
  return OPT_OUT_PHRASES.some((phrase) => phrasePattern(phrase).test(clean));
}
