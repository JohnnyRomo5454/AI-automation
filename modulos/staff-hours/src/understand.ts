/**
 * "Hoy trabajé 8h en la obra de Main St" into hours, day and project. The AI reads the message;
 * the worker confirms what was understood before it counts.
 */
import {
  fold,
  daysBetween,
  parseDate,
  parseHours,
  slashDates,
  withTimeout,
  type AiAdapter,
  type Deal,
} from "../../../src/core/index.ts";
import { addDays, weekday } from "./pay.ts";

export interface Understood {
  hours: number | null;
  date: string;
  /** The words of this part of the message, to find the project in. */
  text: string;
  /** It has more hours than the ones understood: ask, never save half of it. */
  unclear: boolean;
  /** A day like "3/2" that can be two days. `options` are both, or none when it is not a day. */
  whichDay?: { text: string; options: string[] };
}

const UNIT = String.raw`(?:hours?|horas?|hrs?|hs?)`;

/** "8 horas y media" and "8h y 30 min" into "8.5h" and "8h30". */
function joinMinutes(text: string): string {
  return text
    .replace(new RegExp(String.raw`(?<![\d.,/])(\d{1,2})\s*(?:½|\s1/2)\s*(?=${UNIT}(?!\p{L}))`, "giu"), "$1.5 ")
    .replace(new RegExp(String.raw`(?<![\d.,])(\d{1,2})\s*${UNIT}\s*(?:(?:y|and|con)\s*)?([0-5]?\d)\s*min(?:ute|uto)?s?(?!\p{L})`, "giu"), (_, hours: string, minutes: string) => `${hours}h${minutes.padStart(2, "0")}`)
    .replace(new RegExp(String.raw`(?<![\d.,])(\d{1,2})\s*(?:${UNIT}\s*)?(?:y|and)\s+(?:a\s+)?(?:media|half)(?:\s*${UNIT})?(?!\p{L})`, "giu"), "$1.5h");
}

const DAY_WORD = String.raw`(?:(?:el|on|this|este)\s+)?(?:sunday|monday|tuesday|wednesday|thursday|friday|saturday|domingo|lunes|martes|mi[eé]rcoles|jueves|viernes|s[aá]bado|yesterday|today|ayer|antier|anteayer|hoy)(?!\p{L})`;
const SPLIT = new RegExp(
  String.raw`[\n;]+|,?\s+(?:y|and|plus|m[aá]s)\s+(?=\d|${DAY_WORD})|,\s*(?=\d{1,2}(?:[.,]\d+)?\s*h|\d{1,2}/\d{1,2}|${DAY_WORD})`,
  "iu",
);

/** "6h Main St y 2h Oak Ave" is two records, and so is "lunes 8h y martes 9h". */
export function splitMessage(text: string): string[] {
  return joinMinutes(text)
    .split(SPLIT)
    .map((part) => part.trim())
    .filter(Boolean);
}

const WEEKDAYS: readonly (readonly string[])[] = [
  ["sunday", "domingo"],
  ["monday", "lunes"],
  ["tuesday", "martes"],
  ["wednesday", "miercoles"],
  ["thursday", "jueves"],
  ["friday", "viernes"],
  ["saturday", "sabado"],
];

/** "9 de enero", "Jan 9": the closest one, so in January "December 30" is last year's. */
function dateWithoutYear(text: string, today: string): string | undefined {
  const year = Number(today.slice(0, 4));
  for (const pattern of [/\b\d{1,2} (?:de )?\p{L}{3,}/gu, /\b\p{L}{3,}\.? \d{1,2}(?:st|nd|rd|th)?(?![\p{L}\p{N}.,:])/gu]) {
    for (const [found] of text.matchAll(pattern)) {
      const date = parseDate(`${found} ${year}`);
      if (date !== null) return daysBetween(today, date) > 180 ? (parseDate(`${found} ${year - 1}`) ?? undefined) : date;
    }
  }
  return undefined;
}

/** "yesterday", "el viernes", "2026-01-09". Undefined when the message does not say. */
export function dayIn(text: string, today: string): string | undefined {
  const folded = fold(text);
  const has = (words: string) => new RegExp(`(?<![\\p{L}])(?:${words})(?![\\p{L}])`, "u").test(folded);
  const written = parseDate(text);
  if (written !== null) return written;
  const noYear = dateWithoutYear(folded, today);
  if (noYear !== undefined) return noYear;
  if (has("day before yesterday|anteayer|antier")) return addDays(today, -2);
  if (has("yesterday|ayer")) return addDays(today, -1);
  if (has("today|hoy")) return today;
  // "En la mañana" is the morning.
  if (has("tomorrow|(?<!(?:la|esta) )manana")) return addDays(today, 1);
  const day = WEEKDAYS.findIndex((names) => has(names.join("|")));
  // "Friday" said on a Monday is the one that just passed.
  return day === -1 ? undefined : addDays(today, -((weekday(today) - day + 7) % 7));
}

/**
 * "12/31" is December 31 everywhere. "1/9" is January 9 or September 1: it is taken when only one of
 * them is a day that can still be reported, and asked otherwise.
 */
function slashDay(text: string, today: string, maxBackdateDays: number): { date?: string; whichDay?: Understood["whichDay"] } {
  const year = Number(today.slice(0, 4));
  const found = slashDates(text, year);
  if (!found) return {};
  // Without a year, in January "12/31" is last year's.
  const closest = (date: string): string => (daysBetween(today, date) > 180 ? (slashDates(date.slice(5).replace("-", "/"), year - 1)?.dates.find((other) => other.slice(5) === date.slice(5)) ?? date) : date);
  const dates = found.dates.map((date) => (/\/.*\//.test(found.text) ? date : closest(date)));
  const possible = dates.filter((date) => date <= today && daysBetween(date, today) <= maxBackdateDays);
  if (possible.length === 1) return { date: possible[0]! };
  // One reading only: the usual checks say if it is in the future or too old.
  if (dates.length === 1) return { date: dates[0]! };
  return { whichDay: { text: found.text, options: possible.length > 0 ? possible : dates } };
}

const HOURS_SAID = new RegExp(String.raw`\d\s*(?:${UNIT}(?!\p{L})|h\d)`, "giu");
/** The "2 on Oak Avenue" of "6h on Main St and 2 on Oak Avenue". */
const LOOSE_NUMBER = /^\d{1,2}(?:[.,]\d+)?\s*(?:$|(?:on|at|in|en|for|more|m[aá]s|min\p{L}*)(?!\p{L}))/iu;

export async function understand(options: {
  ai: AiAdapter;
  message: string;
  today: string;
  useAi: boolean;
  timeoutMs: number;
  maxBackdateDays: number;
}): Promise<Understood[]> {
  const { ai, message, today, useAi, timeoutMs, maxBackdateDays } = options;
  const wholeDay = dayIn(message, today);
  const wholeSlash = slashDay(message, today, maxBackdateDays);
  const parts = splitMessage(message.slice(0, 500)).slice(0, 6);
  return Promise.all(
    parts.map(async (text) => {
      let hours: number | null = null;
      let date: string | null = null;
      if (useAi) {
        try {
          const found = await withTimeout(
            ai.extract({
              text,
              fields: {
                hours: { type: "hours", description: "Hours worked", aliases: ["horas"] },
                date: { type: "date", description: `Day of the work. Today is ${today}.`, aliases: ["fecha", "day"] },
              },
            }),
            timeoutMs,
          );
          hours = typeof found.hours === "number" ? found.hours : null;
          date = typeof found.date === "string" ? parseDate(found.date) : null;
        } catch {
          // The simple reading below still works for "8h".
        }
      }
      hours ??= parseHours(text);
      const unclear = (text.match(HOURS_SAID)?.length ?? 0) > 1 || (hours === null && LOOSE_NUMBER.test(text));
      const own = dayIn(text, today);
      const slash = slashDay(text, today, maxBackdateDays);
      // Doubts about the day are for the worker, not for the AI to guess.
      const whichDay = own === undefined && slash.date === undefined ? (slash.whichDay ?? (date === null && wholeDay === undefined ? wholeSlash.whichDay : undefined)) : undefined;
      return {
        text,
        hours,
        unclear,
        date: own ?? slash.date ?? date ?? wholeDay ?? wholeSlash.date ?? today,
        ...(whichDay ? { whichDay } : {}),
      };
    }),
  );
}

/** Words that name no particular job. */
const COMMON = new Set(
  "the a an at on in of for and job site project work worked today yesterday hours hour obra proyecto trabajo trabaje hoy ayer horas hora en la el de del los las y con st street ave avenue rd road dr drive calle avenida".split(" "),
);

/** Without "12/31", whose numbers could be taken for a house number. */
const words = (value: string): string[] => fold(value).replace(/(?<!\d)\d{1,2}\/\d{1,2}(?:\/\d{2,4})?(?!\d)/g, " ").split(/[^\p{L}\p{N}]+/u).filter((word) => word.length > 1 && !COMMON.has(word));

const DAY_NAMES = new Set(WEEKDAYS.flat());

/** "Monday 8h" does not name a job; "2h on Elm St" does, even if it is not one of ours. */
export const namesNoJob = (text: string): boolean => words(text).every((word) => /^\d/.test(word) || DAY_NAMES.has(word));

/** The project the words point to, only when one is clearly ahead of the others. */
export function matchProject(text: string, projects: readonly Deal[]): Deal | undefined {
  const said = new Set(words(text));
  const titles = projects.map((project) => new Set(words(project.title)));
  const scores = titles.map((title) =>
    // A word that only one project has says more than one that all of them share.
    [...title].filter((word) => said.has(word)).reduce((sum, word) => sum + 1 / titles.filter((other) => other.has(word)).length, 0),
  );
  const best = Math.max(0, ...scores);
  const winners = projects.filter((_, index) => scores[index] === best);
  return best > 0 && winners.length === 1 ? winners[0] : undefined;
}
