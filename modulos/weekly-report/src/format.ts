import type { Language } from "../../../src/core/index.ts";
import type { Money } from "./metrics.ts";

const locale = (language: Language): string => (language === "es" ? "es-MX" : "en-US");

export function money(amounts: readonly Money[], language: Language): string {
  if (amounts.length === 0) return "$0";
  return amounts
    .map(({ currency, amount }) => {
      const digits = Number.isInteger(amount) ? 0 : 2;
      try {
        return new Intl.NumberFormat(locale(language), {
          style: "currency",
          currency,
          minimumFractionDigits: digits,
          maximumFractionDigits: digits,
        }).format(amount);
      } catch {
        // Not an ISO 4217 code: shown as it came.
        return `${amount.toLocaleString(locale(language))} ${currency}`;
      }
    })
    .join(" + ");
}

export function duration(minutes: number | null, language: Language): string {
  if (minutes === null) return "-";
  if (minutes < 1) return language === "es" ? "menos de 1 min" : "under 1 min";
  if (minutes < 60) return `${Math.round(minutes)} min`;
  if (minutes < 48 * 60) return `${Math.round(minutes / 6) / 10} h`;
  return `${Math.round(minutes / (24 * 60))} ${language === "es" ? "días" : "days"}`;
}

/** "Dec 29 – Jan 4". `to` is exclusive. */
export function periodLabel(from: string, to: string, timezone: string, language: Language): string {
  const day = new Intl.DateTimeFormat(locale(language), { timeZone: timezone, month: "short", day: "numeric" });
  const first = day.format(new Date(from));
  const last = day.format(new Date(Date.parse(to) - 1));
  return first === last ? first : `${first} – ${last}`;
}

/** Percent change. Undefined when there is nothing to compare with. */
export function change(current: number, previous: number): number | undefined {
  return previous === 0 ? undefined : Math.round(((current - previous) / previous) * 100);
}

export const count = (value: number, one: string, many: string): string => `${value} ${value === 1 ? one : many}`;
