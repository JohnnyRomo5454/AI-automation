/** The day somebody committed to, read with fixed rules. What is not clear gives nothing. */
import { fold, localDate, parseDate } from "../../../src/core/index.ts";

const DAY = 86_400_000;
const WEEKDAYS = [
  ["sunday", "domingo"],
  ["monday", "lunes"],
  ["tuesday", "martes"],
  ["wednesday", "miercoles"],
  ["thursday", "jueves"],
  ["friday", "viernes"],
  ["saturday", "sabado"],
];

const iso = (time: number): string => new Date(time).toISOString().slice(0, 10);

/** "by Friday", "mañana", "2026-02-03". Relative words count from the day of the conversation. */
export function dateIn(text: string, saidAt: Date, timezone: string): string | undefined {
  const written = parseDate(text);
  if (written !== null) return written;
  const clean = fold(text);
  const today = Date.parse(`${localDate(saidAt, timezone)}T00:00:00Z`);
  if (/\b(?:today|hoy)\b/.test(clean)) return iso(today);
  // "por la mañana" is the morning, not tomorrow.
  if (/\btomorrow\b/.test(clean) || /(?<!\b(?:la|esta|cada) )\bmanana\b/.test(clean)) return iso(today + DAY);
  const named = WEEKDAYS.findIndex((names) => names.some((name) => new RegExp(`\\b${name}\\b`).test(clean)));
  if (named < 0) return undefined;
  const ahead = (named - new Date(today).getUTCDay() + 7) % 7 || 7;
  return iso(today + ahead * DAY);
}
