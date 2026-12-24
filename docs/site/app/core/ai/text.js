// Made from src/core/ai/text.ts by "npm run site". Change that file, not this one.
/** Lowercase, no accents, straight apostrophes and single spaces: "¿Cuánto   cuesta?" -> "¿cuanto cuesta?" */
export function fold(text) {
    return text
        .normalize("NFD")
        .replace(/\p{Mn}/gu, "")
        .replace(/[’‘]/g, "'")
        .toLowerCase()
        .replace(/\s+/g, " ")
        .trim();
}
export function escapeRegExp(text) {
    return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
/** Matches whole words or phrases only, so "ya" is not found inside "playa". Use on folded text. */
export function phrasePattern(phrase) {
    return new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(fold(phrase))}(?![\\p{L}\\p{N}])`, "gu");
}
export function splitSentences(text) {
    return text
        .split(/(?<=[.!?])\s+|\n+/)
        .map((sentence) => sentence.trim())
        .filter((sentence) => /[\p{L}\p{N}]/u.test(sentence));
}
const COMMON_WORDS = {
    en: new Set("the and is are you your we our i my need want for with to of in this that please hi hello how what can would have looking it do just me".split(" ")),
    es: new Set("el la los las un una y es son usted su nosotros mi necesito quiero para con de en este esta que por favor hola como puede quisiera tengo busco cuanto gracias me se del al lo".split(" ")),
};
/** Counts common words of each language. Ties and texts without clues give `fallback`. */
export function detectLanguage(text, fallback = "en") {
    const words = fold(text).match(/\p{L}+/gu) ?? [];
    const count = (language) => words.filter((word) => COMMON_WORDS[language].has(word)).length;
    const spanish = count("es") + (/[¿¡ñ]/i.test(text) ? 2 : 0);
    const english = count("en");
    if (spanish === english)
        return fallback;
    return spanish > english ? "es" : "en";
}
