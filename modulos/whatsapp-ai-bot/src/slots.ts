/** Free times and what the customer says about them. All by code: AI never picks a time. */
import {
  fold,
  isWithinBusinessHours,
  localDate,
  phrasePattern,
  startOfDay,
  type Appointment,
  type CrmAdapter,
} from "../../../src/core/index.ts";
import type { WhatsAppBotConfig } from "./config.ts";

export interface Slot {
  startsAt: string;
  endsAt: string;
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const TICK = 15 * MINUTE;

/** An appointment that takes the salesperson's time. */
const isBusy = ({ status }: Appointment): boolean => status === "scheduled" || status === "confirmed";

export interface FreeSlotsOptions {
  crm: CrmAdapter;
  config: WhatsAppBotConfig;
  now: Date;
  /** Whose time it is. Without it, any appointment of the business takes the time. */
  ownerId?: string;
  /** Their own appointment does not get in the way of moving it. */
  contactId: string;
}

/** Inside business hours, with enough notice, and without another appointment of the same salesperson. */
export async function freeSlots({ crm, config, now, ownerId, contactId }: FreeSlotsOptions): Promise<Slot[]> {
  const { durationMinutes, everyMinutes, minNoticeHours, daysAhead } = config.appointment;
  const hours = config.businessHours;
  const earliest = now.getTime() + minNoticeHours * HOUR;
  const limit = now.getTime() + daysAhead * DAY;
  const busy = (await crm.listAppointments({ from: new Date(now.getTime() - DAY).toISOString(), to: new Date(limit + DAY).toISOString() }))
    .filter((item) => isBusy(item) && item.contactId !== contactId)
    // One with nobody assigned may be anyone's.
    .filter((item) => ownerId === undefined || item.ownerId === undefined || item.ownerId === ownerId)
    .map((item) => [Date.parse(item.startsAt), Date.parse(item.endsAt)] as const);

  const slots: Slot[] = [];
  let opening: number | undefined;
  for (let time = startOfDay(now, hours.timezone).getTime(); time < limit; time += TICK) {
    if (!isWithinBusinessHours(new Date(time), hours)) {
      opening = undefined;
      continue;
    }
    opening ??= time;
    const end = time + durationMinutes * MINUTE;
    if (time < earliest || (time - opening) % (everyMinutes * MINUTE) !== 0) continue;
    const fits = isWithinBusinessHours(new Date(end - MINUTE), hours) && localDate(new Date(end - MINUTE), hours.timezone) === localDate(new Date(time), hours.timezone);
    if (fits && !busy.some(([from, to]) => from < end && to > time)) slots.push({ startsAt: new Date(time).toISOString(), endsAt: new Date(end).toISOString() });
  }
  return slots;
}

interface LocalParts {
  date: string;
  hour: number;
  minute: number;
}

function parts(instant: string, timezone: string): LocalParts {
  const date = new Date(instant);
  const [hour = 0, minute = 0] = new Intl.DateTimeFormat("en-GB", { timeZone: timezone, hour: "2-digit", minute: "2-digit" }).format(date).split(":").map(Number);
  return { date: localDate(date, timezone), hour, minute };
}

/** A few that differ: one per morning and afternoon, before two that are close together. */
export function spread(slots: readonly Slot[], count: number, timezone: string): Slot[] {
  const seen = new Set<string>();
  const first: Slot[] = [];
  const rest: Slot[] = [];
  for (const slot of slots) {
    const { date, hour } = parts(slot.startsAt, timezone);
    const half = `${date}${hour < 12 ? "am" : "pm"}`;
    (seen.has(half) ? rest : first).push(slot);
    seen.add(half);
    if (first.length === count) break;
  }
  return [...first, ...rest].slice(0, count).sort((a, b) => a.startsAt.localeCompare(b.startsAt));
}

const ORDINALS = [
  ["first", "primero", "primera"],
  ["second", "segundo", "segunda"],
  ["third", "tercero", "tercera"],
  ["fourth", "cuarto", "cuarta"],
  ["fifth", "quinto", "quinta"],
];
const FILLER = new Set("the option number opcion numero la el one please por favor ok okay yes si i want quiero prefiero is fine esta bien thanks gracias works for me".split(" "));

/** "2", "option 2", "the second one, please". From 1; undefined when there is more to it. */
export function choiceIn(text: string, count: number): number | undefined {
  const words = (fold(text).match(/[\p{L}\p{N}:]+/gu) ?? []).filter((word) => !FILLER.has(word));
  if (words.length !== 1) return undefined;
  const [word = ""] = words;
  const ordinal = ORDINALS.findIndex((names) => names.includes(word)) + 1;
  const choice = /^\d$/.test(word) ? Number(word) : ordinal;
  return choice >= 1 && choice <= count ? choice : undefined;
}

/** "Any time", "the earliest one": the first that was offered. */
export const isAnyTime = (text: string): boolean =>
  !text.includes("?") && /\b(?:any ?time|any of (?:them|those)|whichever|whenever|earliest|soonest|asap|as soon as possible|cualquiera|el mas pronto|lo antes posible|cuanto antes)\b/.test(fold(text));

export interface Wish {
  /** Local days, YYYY-MM-DD. */
  days?: ReadonlySet<string>;
  notDays?: ReadonlySet<string>;
  half?: "morning" | "afternoon";
  /** Hours of the day that match, and the minute. "At 3" can be 3 or 15. */
  at?: { hours: number[]; minute: number };
  after?: number;
  before?: number;
  /** "None of these", "another time". */
  other?: boolean;
}

const GREETINGS = /good (?:morning|afternoon|evening)|buen(?:os|as|o|a)? (?:dias?|tardes?|noches?)/g;
const HALVES = [
  ["morning", /(?:in the|this)? ?\bmornings?\b|\b(?:por|en|de|a) la manana\b|\btemprano\b/g],
  ["afternoon", /(?:in the|this)? ?\b(?:afternoons?|evenings?)\b|\b(?:(?:por|en|de|a) la )?tardes?\b/g],
] as const;
const CLOCK = /(?<![\d:/$.,-])(?:(at|around|after|before|a la|a las|las|tipo|despues de las?|antes de las?) )?(\d{1,2})(?::([0-5]\d))?(?: ?(a\.?m|p\.?m)\b\.?| ?(h|hrs|horas|o'clock)\b)?(?![\d:/]|[.,-]\d|(?:st|nd|rd|th)\b)/g;
const OTHER = /\b(?:none|neither|another|other|others|different|else|later|more|ningun[oa]?|otr[oa]s?|diferente|despues|mas)\b/;
const REFUSED_BEFORE = /\b(?:not|can't|cannot|cant|don't|except|no puedo|no me sirve|menos|excepto)(?: \w+){0,3} $/;
const REFUSED_AFTER = /^(?: \w+)? (?:doesn't|does not|don't|do not|isn't|is not|won't|is bad|no (?:puedo|me|es|va))\b/;

const MONTH = String.raw`(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|ene|abr|ago|dic)\p{L}*\.?`;
/** "January 15", "15 de enero", "the 15th", "el 15": their number is not an hour. */
const DATED = new RegExp(String.raw`\b(?:\d{1,2} (?:de )?${MONTH}|${MONTH} \d{1,2}(?:st|nd|rd|th)?|(?:(?:the|el|dia) )?\d{1,2}(?:st|nd|rd|th)|(?:el|dia) \d{1,2})\b`, "gu");

/** What they said about the day or time. Undefined when they said nothing about it. */
export function wishIn(text: string, now: Date, timezone: string, daysAhead: number): Wish | undefined {
  let rest = ` ${fold(text).replace(GREETINGS, " ")} `;
  const wish: { -readonly [K in keyof Wish]: Wish[K] } = {};

  for (const [half, pattern] of HALVES) {
    if (rest.search(pattern) < 0) continue;
    wish.half = half;
    rest = rest.replace(pattern, " ");
  }
  if (/\b(?:noon|midday|mediodia)\b/.test(rest)) wish.at = { hours: [12], minute: 0 };

  const wanted = new Set<string>();
  const refused = new Set<string>();
  const start = startOfDay(now, timezone).getTime();
  // Days with a date can be further than what is offered: the answer is then "nothing free".
  for (let index = 0; index <= 60; index += 1) {
    const day = new Date(start + index * DAY + DAY / 2);
    const date = localDate(day, timezone);
    for (const name of dayNames(day, timezone, index, daysAhead)) {
      for (const match of rest.matchAll(phrasePattern(name))) {
        const no = REFUSED_BEFORE.test(rest.slice(0, match.index)) || REFUSED_AFTER.test(rest.slice(match.index + name.length));
        (no ? refused : wanted).add(date);
      }
    }
  }
  rest = rest.replace(DATED, " ");
  if (/\b(?:next week|(?:proxima|otra|siguiente) semana|semana que viene)\b/.test(rest) && wanted.size === 0) {
    const weekday = (new Date(`${localDate(now, timezone)}T12:00:00Z`).getUTCDay() + 6) % 7;
    for (let index = 7 - weekday; index < 14 - weekday; index += 1) wanted.add(localDate(new Date(start + index * DAY + DAY / 2), timezone));
  }
  if (wanted.size > 0) wish.days = wanted;
  if (refused.size > 0) wish.notDays = refused;

  for (const [, word = "", digits = "", minutes, meridiem, unit] of rest.matchAll(CLOCK)) {
    const hour = Number(digits);
    if (hour > 23 || (word === "" && minutes === undefined && meridiem === undefined && unit === undefined && rest.trim() !== digits)) continue;
    const afternoon = meridiem?.startsWith("p") ?? wish.half === "afternoon";
    const known = meridiem !== undefined || wish.half !== undefined || hour > 12 || hour === 0;
    const hours = known ? [afternoon && hour < 12 ? hour + 12 : meridiem?.startsWith("a") && hour === 12 ? 0 : hour] : hour === 12 ? [12] : [hour, hour + 12];
    // A bare hour in a business day: 3 is the afternoon, 9 is the morning.
    const likely = hours.length === 1 ? (hours[0] ?? hour) : hour < 7 ? hour + 12 : hour;
    if (/^(?:after|despues)/.test(word)) wish.after = likely + Number(minutes ?? 0) / 60;
    else if (/^(?:before|antes)/.test(word)) wish.before = likely + Number(minutes ?? 0) / 60;
    else wish.at = { hours, minute: Number(minutes ?? 0) };
    break;
  }
  if (Object.keys(wish).length === 0 && OTHER.test(rest)) wish.other = true;
  return Object.keys(wish).length > 0 ? wish : undefined;
}

function dayNames(day: Date, timezone: string, index: number, daysAhead: number): string[] {
  const name = (locale: string, options: Intl.DateTimeFormatOptions): string => fold(new Intl.DateTimeFormat(locale, { timeZone: timezone, ...options }).format(day));
  const number = name("en-US", { day: "numeric" });
  const [month, short, mes] = [name("en-US", { month: "long" }), name("en-US", { month: "short" }), name("es-MX", { month: "long" })];
  const names = [`${month} ${number}`, `${short} ${number}`, `${number} ${month}`, `${number} de ${mes}`, `${number} ${mes}`];
  const ordinal = { 1: "st", 21: "st", 31: "st", 2: "nd", 22: "nd", 3: "rd", 23: "rd" }[Number(number)] ?? "th";
  names.push(`${month} ${number}${ordinal}`, `${short} ${number}${ordinal}`);
  if (index < 28) names.push(`${number}${ordinal}`, `el ${number}`, `dia ${number}`);
  if (index <= Math.max(7, daysAhead)) {
    const [weekday, abbreviation, dia] = [name("en-US", { weekday: "long" }), name("en-US", { weekday: "short" }), name("es-MX", { weekday: "long" })];
    names.push(weekday, `${weekday}s`, dia, `${dia}s`);
    // "sun" is also the thing that damages a roof, and "sat" is a verb.
    if (!["sun", "sat"].includes(abbreviation)) names.push(abbreviation);
  }
  if (index === 0) names.push("today", "hoy");
  if (index === 1) names.push("tomorrow", "manana");
  return names;
}

export function matchesWish(slot: Slot, wish: Wish, timezone: string): boolean {
  const { date, hour, minute } = parts(slot.startsAt, timezone);
  const time = hour + minute / 60;
  return (
    (wish.days?.has(date) ?? true) &&
    !(wish.notDays?.has(date) ?? false) &&
    (wish.half === undefined || (wish.half === "morning" ? hour < 12 : hour >= 12)) &&
    (wish.at === undefined || (wish.at.hours.includes(hour) && wish.at.minute === minute)) &&
    (wish.after === undefined || time >= wish.after) &&
    (wish.before === undefined || time < wish.before)
  );
}
