import type { Language } from "./types.js";

const WORDS: Record<Language, ReadonlySet<string>> = {
  es: new Set(
    "el la los las de que y en un una para por con su necesito necesitamos quiero queremos hola gracias somos es mi me nos cuanto cuesta precio busco buscamos tengo tenemos estoy pero mas como cuando este esta semana hoy".split(" "),
  ),
  en: new Set(
    "the a an of and to in for with is are we i my our need want hello hi thanks looking how much price have has you your this week today can would but when please just".split(" "),
  ),
};

/** Lowercase, without accents. */
export const fold = (text: string): string =>
  text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

/** Picks English or Spanish by common words. Ties go to `fallback`. */
export function detectLanguage(text: string, fallback: Language = "en"): Language {
  const words = fold(text).match(/[a-z]+/g) ?? [];
  let es = /[ñ¿¡]/i.test(text) ? 2 : 0;
  let en = 0;
  for (const word of words) {
    if (WORDS.es.has(word)) es += 1;
    if (WORDS.en.has(word)) en += 1;
  }
  return es === en ? fallback : es > en ? "es" : "en";
}
