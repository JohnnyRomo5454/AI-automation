import { z } from "zod";

const TIME = /^(?:[01]\d|2[0-3]):[0-5]\d$|^24:00$/;

function isTimeZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

/** Opening hours of the business, in its own time zone. Use inside a module config. */
export const businessHoursSchema = z
  .strictObject({
    /** IANA name: "America/Chicago", "America/Mexico_City"... */
    timezone: z.string().refine(isTimeZone, "Unknown time zone").default("America/Chicago"),
    /** 0 = Sunday ... 6 = Saturday. */
    days: z.array(z.int().min(0).max(6)).min(1).default([1, 2, 3, 4, 5]),
    start: z.string().regex(TIME, "Use HH:MM").default("09:00"),
    end: z.string().regex(TIME, "Use HH:MM").default("18:00"),
    /** Closed dates, YYYY-MM-DD. */
    holidays: z.array(z.iso.date()).default([]),
  })
  .refine((hours) => hours.start < hours.end, "Business hours must end after they start");

export type BusinessHours = z.output<typeof businessHoursSchema>;

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** Creating one is slow, and looking for free times needs thousands of readings. */
const clocks = new Map<string, Intl.DateTimeFormat>();

function clock(timezone: string): Intl.DateTimeFormat {
  let format = clocks.get(timezone);
  if (!format) {
    format = new Intl.DateTimeFormat("en-US", {
      timeZone: timezone,
      weekday: "short",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });
    clocks.set(timezone, format);
  }
  return format;
}

/** Wall clock of the business at this instant. */
function localTime(date: Date, timezone: string): { day: number; date: string; time: string } {
  const parts = Object.fromEntries(
    clock(timezone)
      .formatToParts(date)
      .map((part) => [part.type, part.value]),
  );
  return {
    day: WEEKDAYS.indexOf(parts.weekday ?? ""),
    date: `${parts.year}-${parts.month}-${parts.day}`,
    time: `${parts.hour}:${parts.minute}`,
  };
}

/** The calendar day there: "2026-01-12". */
export const localDate = (date: Date, timezone: string): string => localTime(date, timezone).date;

/** Whole days from one "YYYY-MM-DD" to another. */
export const daysBetween = (from: string, to: string): number => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);

export function isWithinBusinessHours(date: Date, hours: BusinessHours): boolean {
  const local = localTime(date, hours.timezone);
  return (
    hours.days.includes(local.day) &&
    !hours.holidays.includes(local.date) &&
    local.time >= hours.start &&
    local.time < hours.end
  );
}

/** The instant this calendar day starts in that time zone. */
export function startOfDay(date: Date, timezone: string): Date {
  const day = localTime(date, timezone).date;
  const wanted = Date.parse(`${day}T00:00:00Z`);
  let time = wanted;
  // Two passes: the offset at midnight can differ from the one at the first guess (daylight saving).
  for (let pass = 0; pass < 2; pass += 1) {
    const local = localTime(new Date(time), timezone);
    time += wanted - Date.parse(`${local.date}T${local.time}:00Z`);
  }
  return new Date(time);
}

const STEP_MS = 15 * 60_000;
const MAX_DAYS = 31;

/** When the business opens next, to the quarter hour. Undefined if it stays closed for a month. */
export function nextOpening(date: Date, hours: BusinessHours): Date | undefined {
  let time = Math.floor(date.getTime() / STEP_MS) * STEP_MS;
  const limit = time + MAX_DAYS * 24 * 60 * 60_000;
  while (time < limit) {
    time += STEP_MS;
    const candidate = new Date(time);
    if (isWithinBusinessHours(candidate, hours)) return candidate;
  }
  return undefined;
}

/** "Monday, 9:00 AM" / "lunes, 9:00", as the customer reads it. */
export function formatOpening(date: Date, hours: BusinessHours, language: "en" | "es"): string {
  return new Intl.DateTimeFormat(language === "es" ? "es-MX" : "en-US", {
    timeZone: hours.timezone,
    weekday: "long",
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}

/** "Tuesday, January 6, 10:00 AM CST", as the customer reads it in their own time zone. */
export function formatDateTime(date: Date, timezone: string, language: "en" | "es", options: { zone?: boolean } = {}): string {
  return new Intl.DateTimeFormat(language === "es" ? "es-MX" : "en-US", {
    timeZone: timezone,
    weekday: "long",
    month: "long",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    ...((options.zone ?? true) && { timeZoneName: "short" }),
  }).format(date);
}

export { isTimeZone };
