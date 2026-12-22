/**
 * "Hoy trabajé 8h en la obra de Main St" into hours, day and project. The AI reads the message;
 * the worker confirms what was understood before it counts.
 */
import {
  fold,
  parseDate,
  parseHours,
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
}

/** "6h Main St y 2h Oak Ave" is two records. */
export function splitMessage(text: string): string[] {
  return text
    .split(/[\n;]+|,?\s+(?:y|and|plus|m[aá]s)\s+(?=\d)|,\s+(?=\d{1,2}(?:[.,]\d+)?\s*h)/i)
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

/** "yesterday", "el viernes", "2026-01-09". Undefined when the message does not say. */
export function dayIn(text: string, today: string): string | undefined {
  const folded = fold(text);
  const has = (words: string) => new RegExp(`(?<![\\p{L}])(?:${words})(?![\\p{L}])`, "u").test(folded);
  const written = parseDate(text);
  if (written !== null) return written;
  if (has("day before yesterday|anteayer|antier")) return addDays(today, -2);
  if (has("yesterday|ayer")) return addDays(today, -1);
  if (has("today|hoy")) return today;
  const day = WEEKDAYS.findIndex((names) => has(names.join("|")));
  // "Friday" said on a Monday is the one that just passed.
  return day === -1 ? undefined : addDays(today, -((weekday(today) - day + 7) % 7));
}

export async function understand(options: {
  ai: AiAdapter;
  message: string;
  today: string;
  useAi: boolean;
  timeoutMs: number;
}): Promise<Understood[]> {
  const { ai, message, today, useAi, timeoutMs } = options;
  const wholeDay = dayIn(message, today);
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
      return { text, hours: hours ?? parseHours(text), date: dayIn(text, today) ?? date ?? wholeDay ?? today };
    }),
  );
}

/** Words that name no particular job. */
const COMMON = new Set(
  "the a an at on in of for and job site project work worked today yesterday hours hour obra proyecto trabajo trabaje hoy ayer horas hora en la el de del los las y con".split(" "),
);

const words = (value: string): string[] => fold(value).split(/[^\p{L}\p{N}]+/u).filter((word) => word.length > 1 && !COMMON.has(word));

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
