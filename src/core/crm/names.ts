/** Name capitalization and comparison. Pure functions, no CRM. */
import { fold } from "../ai/text.ts";
import type { Contact } from "./types.ts";

/** Lowercase inside a name: "Juan de la Cruz", "Anna van Dyke". */
const PARTICLES = new Set(["de", "del", "la", "las", "los", "y", "van", "von", "der", "den", "da", "das", "dos", "di"]);
const SUFFIXES: Record<string, string> = { jr: "Jr", sr: "Sr", ii: "II", iii: "III", iv: "IV" };

const capital = (word: string): string => word.charAt(0).toUpperCase() + word.slice(1);

function properWord(word: string): string {
  const suffix = SUFFIXES[word.replace(/\.$/, "")];
  if (suffix) return word.endsWith(".") ? `${suffix}.` : suffix;
  return word
    .split("-")
    .map((part) => capital(part).replace(/^(O['’]|D['’])(\p{Ll})/u, (_, prefix: string, letter: string) => prefix + letter.toUpperCase()).replace(/^Mc(\p{Ll})/u, (_, letter: string) => `Mc${letter.toUpperCase()}`))
    .join("-");
}

/**
 * Extra spaces go away. Capitals are fixed only when the whole value is in one case:
 * somebody who wrote "McKenzie" or "DeShawn" knew better than a rule.
 */
export function properName(value: string, { fixCase = true, isLastName = false } = {}): string {
  const clean = value.replace(/\s+/g, " ").trim();
  const oneCase = clean === clean.toLowerCase() || (clean === clean.toUpperCase() && clean.replace(/[^\p{L}]/gu, "").length > 2);
  if (!fixCase || !oneCase) return clean;
  return clean
    .toLowerCase()
    .split(" ")
    .map((word, index) => (PARTICLES.has(word) && (index > 0 || isLastName) ? word : properWord(word)))
    .join(" ");
}

export interface NameParts {
  /** Folded words, suffixes apart. */
  first: string[];
  last: string[];
  suffix: string;
}

export function nameParts({ firstName, lastName }: Pick<Contact, "firstName" | "lastName">): NameParts {
  const words = (value = ""): string[] => fold(value).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const first = words(firstName);
  let last = words(lastName);
  // Some forms put the whole name in one box.
  if (last.length === 0 && first.length > 1) last = first.splice(1);
  const suffix = [...first, ...last].filter((word) => word in SUFFIXES).join(" ");
  return { first: first.filter((word) => !(word in SUFFIXES)), last: last.filter((word) => !(word in SUFFIXES)), suffix };
}

/** One letter added, removed, changed or swapped with its neighbour. */
export function oneTypoApart(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let start = 0;
  while (start < a.length && a[start] === b[start]) start += 1;
  const rest = (value: string, skip: number): string => value.slice(start + skip);
  if (a.length === b.length) {
    return rest(a, 1) === rest(b, 1) || (a[start] === b[start + 1] && a[start + 1] === b[start] && rest(a, 2) === rest(b, 2));
  }
  return a.length > b.length ? rest(a, 1) === rest(b, 0) : rest(a, 0) === rest(b, 1);
}

const sameOrInitial = (a: string, b: string): boolean => a === b || ((a.length === 1 || b.length === 1) && a[0] === b[0]);

/** Nothing in the two names says they are different people. A missing last name does not. */
export function compatibleNames(a: NameParts, b: NameParts): boolean {
  if (a.suffix !== b.suffix) return false;
  if (similarNames(a, b)) return true;
  const [firstA = "", firstB = ""] = [a.first[0], b.first[0]];
  if (!sameOrInitial(firstA, firstB) && !(firstA.length >= 4 && oneTypoApart(firstA, firstB))) return false;
  if (a.last.length === 0 || b.last.length === 0) return true;
  return a.last.some((word) => b.last.includes(word));
}

/** Full names that are nearly the same: both need a first and a last name. */
export function similarNames(a: NameParts, b: NameParts): boolean {
  if (a.suffix !== b.suffix || a.first.length === 0 || b.first.length === 0 || a.last.length === 0 || b.last.length === 0) return false;
  const full = (name: NameParts): string => [...name.first, ...name.last].join(" ");
  const sorted = (name: NameParts): string => [...name.first, ...name.last].sort().join(" ");
  if (sorted(a) === sorted(b)) return true;
  const last = a.last.join(" ") === b.last.join(" ");
  if (last && sameOrInitial(a.first[0] ?? "", b.first[0] ?? "")) return true;
  // Short names one letter apart are often two people: "Dan Lee" and "Jan Lee".
  return full(a).length >= 8 && a.first[0]?.[0] === b.first[0]?.[0] && oneTypoApart(full(a), full(b));
}
