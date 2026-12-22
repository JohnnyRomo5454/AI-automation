import { z } from "zod";
import { isTimeZone, normalizePhone } from "../../../src/core/index.ts";

const currency = z.string().regex(/^[A-Z]{3}$/, "A currency code: USD, MXN");

const employee = z.strictObject({
  /** Any short id. Use the CRM user id when the person has one. */
  id: z.string().regex(/^[A-Za-z0-9_-]{1,40}$/, "Letters, numbers, - and _"),
  name: z.string().min(1),
  /** Pay per regular hour. */
  rate: z.number().positive(),
  /** Messages from this number are theirs. With country code. */
  phone: z.string().refine((value) => normalizePhone(value) !== undefined, "Use the number with country code").optional(),
  language: z.enum(["en", "es"]).optional(),
  active: z.boolean().default(true),
});

/** Every option has a default, so `{}` is a valid config. Unknown options are rejected: they are usually typos. */
const configSchema = z.strictObject({
  company: z.string().min(1).default("Your company"),
  currency: currency.default("USD"),
  employees: z
    .array(employee)
    .max(500)
    .default([])
    .refine((list) => new Set(list.map((item) => item.id)).size === list.length, "Employee ids must be different")
    .refine((list) => {
      const phones = list.flatMap((item) => (item.phone === undefined ? [] : [normalizePhone(item.phone)]));
      return new Set(phones).size === phones.length;
    }, "Two employees cannot share a phone"),
  timezone: z.string().refine(isTimeZone, "Unknown time zone").default("America/Chicago"),
  overtime: z
    .strictObject({
      /** Hours in a day after which they are overtime. Null: no daily overtime. */
      daily: z.number().positive().max(24).nullable().default(null),
      /** Hours in a week after which they are overtime. Null: no weekly overtime. */
      weekly: z.number().positive().max(168).nullable().default(40),
      multiplier: z.number().min(1).max(3).default(1.5),
    })
    .prefault({}),
  /** 0 = Sunday ... 6 = Saturday. */
  weekStartsOn: z.int().min(0).max(6).default(1),
  /** First day of any 14-day pay period, for `biweekly`. */
  biweeklyAnchor: z.iso.date().default("2026-01-05"),
  /** Days a person is expected to report. */
  workDays: z.array(z.int().min(0).max(6)).default([1, 2, 3, 4, 5]),
  holidays: z.array(z.iso.date()).default([]),
  alerts: z
    .strictObject({
      maxDailyHours: z.number().positive().max(24).default(12),
      maxWeeklyHours: z.number().positive().max(168).default(60),
      missing: z.boolean().default(true),
    })
    .prefault({}),
  /** Older days can only be added with the form. */
  maxBackdateDays: z.int().min(0).max(90).default(14),
  defaultLanguage: z.enum(["en", "es"]).default("en"),
  ai: z
    .strictObject({
      enabled: z.boolean().default(true),
      timeoutMs: z.int().positive().default(20_000),
    })
    .prefault({}),
});

export type StaffHoursConfig = z.output<typeof configSchema>;
export type Employee = StaffHoursConfig["employees"][number];

/** Validates the JSON and fills in the defaults. Throws a readable error. */
export function parseConfig(input: unknown = {}): StaffHoursConfig {
  const result = configSchema.safeParse(input);
  if (!result.success) throw new Error(`Invalid staff-hours config:\n${z.prettifyError(result.error)}`);
  return result.data;
}
