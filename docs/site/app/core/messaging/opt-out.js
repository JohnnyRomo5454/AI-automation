// Made from src/core/messaging/opt-out.ts by "npm run site". Change that file, not this one.
/**
 * Did the person ask not to be contacted? The live demo of docs/site runs this same file in the
 * browser (`npm run site` converts it), so it only depends on ../ai/text.ts.
 */
import { fold, phrasePattern } from "../ai/text.js";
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
export function newText(text) {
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
const THINGS = String.raw `(?:(?:any|more|any ?more|your|these|those|mas|sus|tus|estos)\s)*(?:messages?|texts?|emails?|calls?|sms|spam|whatsapps?|mensajes?|correos?|llamadas?|textos?|publicidad|promociones)`;
/** What a request ends with. "Don't call me, text me" says how to write, not to stop. */
const POLITE_END = String.raw `(?:$|[.!;)]|,?\s*(?:please|por favor|thanks|thank you|gracias|again|any ?more|ever|nunca|jamas|from (?:you|us)|de (?:ustedes|su empresa)))`;
const END = String.raw `(?=\s*(?:${POLITE_END}|mas\s*${POLITE_END}))`;
/** Requests to be left alone, on folded text: lowercase and without accents. */
const OPT_OUT_REQUESTS = [
    new RegExp(String.raw `(?<!n't |not |no )\b(?:stop|quit) (?:${CONTACT_EN})ing me${END}`, "u"),
    new RegExp(String.raw `(?<!n't |not |no )\b(?:stop|quit) (?:sending|sending me|giving me)(?: me)? ${THINGS}\b`, "u"),
    // "If you don't text me back" and "why don't you text me" are not requests to stop.
    new RegExp(String.raw `(?<!\b(?:you|they|we|he|she|it|who) )\b(?:don't|dont|do not|never) (?:ever )?(?:text|message|email|contact|write(?: to)?|call|bother|spam) me${END}`, "u"),
    new RegExp(String.raw `(?<!\b(?:you|they|we|he|she|it|who) )\b(?:don't|dont|do not|never) (?:ever )?send me ${THINGS}\b`, "u"),
    new RegExp(String.raw `\b(?:don't|dont|do not|no longer) (?:want|wish)(?: to (?:receive|get))? ${THINGS}${END}`, "u"),
    new RegExp(String.raw `\bno more (?:messages|texts|emails|calls)${END}`, "u"),
    /\bleave (?:me|us) alone\b/u,
    /\b(?:take|remove) (?:me|my number|my email) (?:off|from)\b/u,
    new RegExp(String.raw `\bno me (?:escriban?|escribas|contacten?|contactes|molesten?|molestes|llamen?|llames)${END}`, "u"),
    new RegExp(String.raw `\bno me (?:manden?|mandes|envien?|envies) (?:nada|${THINGS})\b`, "u"),
    /\bya no me (?:manden?|mandes|envien?|envies)(?: (?:nada|mas))*(?=\s*(?:$|[.!]))/u,
    /\bdej(?:en|a|e|ame|enme|eme) de (?:escribir|mandar|enviar|llamar|contactar|molestar)(?:me|nos)?\b/u,
    /\bdej(?:a|e|en)me en paz\b/u,
    new RegExp(String.raw `\bno quiero (?:recibir )?${THINGS}${END}`, "u"),
    new RegExp(String.raw `\bno quiero que me (?:escriban?|contacten?|llamen?|manden ${THINGS}|envien ${THINGS})${END}`, "u"),
    /(?<!\bno )\bquiero que me quiten de (?:su|la|tu|esta) lista\b/u,
    /\b(?:borr|quit|saqu|elimin)(?:enme|eme|ame) de (?:su|la|tu|esta) lista\b/u,
];
/** "Not at night", "not before 9", "write to me here instead": a limit, not a goodbye. */
const LIMITS = /\b(?:before|after|until|at night|tonight|in the (?:morning|evening|afternoon)|instead|por la (?:noche|manana|tarde)|en la (?:noche|manana|tarde)|antes de|despues de|hasta|a esta hora|mejor por|prefiero|i prefer)\b/u;
/** A fixed rule, not an AI guess: did the person ask not to be contacted? */
export function isOptOut(text) {
    // "Don't stop messaging me" asks for the opposite.
    const clean = fold(newText(text)).replace(/\b(?:don't|dont|do not|never) stop\b/gu, "keep");
    const letters = (value) => value.replace(/[^\p{L}]/gu, "");
    // The first line alone counts too: phones add "Sent from my iPhone" under a bare "STOP".
    const [first = ""] = newText(text).split("\n");
    if (OPT_OUT_WORDS.has(letters(clean)) || OPT_OUT_WORDS.has(letters(fold(first))))
        return true;
    if (OPT_OUT_PHRASES.some((phrase) => phrasePattern(phrase).test(clean)))
        return true;
    return !LIMITS.test(clean) && OPT_OUT_REQUESTS.some((pattern) => pattern.test(clean));
}
