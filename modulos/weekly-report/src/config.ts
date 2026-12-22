import { z } from "zod";
import { isTimeZone } from "../../../src/core/index.ts";

/** Every option has a default, so `{}` is a valid config. Unknown options are rejected: they are usually typos. */
const configSchema = z.strictObject({
  company: z.string().min(1).default("Your company"),
  language: z.enum(["en", "es"]).default("en"),
  /** Days are counted in this time zone. */
  timezone: z.string().refine(isTimeZone, "Unknown time zone").default("America/Chicago"),
  /** The report covers this many full days, ending yesterday. */
  periodDays: z.int().min(1).max(92).default(7),
  /** Conversion is measured on the leads of the last N days: one week is too few to compare. */
  funnelDays: z.int().min(7).max(365).default(30),
  forgotten: z
    .strictObject({
      /** An open lead with nothing done by a person for this long is forgotten. */
      idleDays: z.number().positive().default(3),
      /** A lead who answered and got nothing back counts sooner. */
      replyHours: z.number().positive().default(4),
      /** How many are listed. The total is always shown. */
      max: z.int().min(0).max(100).default(10),
    })
    .prefault({}),
  responseTargetMinutes: z.int().positive().default(15),
  ai: z
    .strictObject({
      enabled: z.boolean().default(true),
      timeoutMs: z.int().positive().default(20_000),
    })
    .prefault({}),
  /** Who receives the HTML report. */
  emailTo: z.array(z.email()).default([]),
  /** Also send the short text to the alert channels (Slack, Teams...). */
  chat: z.boolean().default(true),
});

export type WeeklyReportConfig = z.output<typeof configSchema>;

/** Validates the JSON and fills in the defaults. Throws a readable error. */
export function parseConfig(input: unknown = {}): WeeklyReportConfig {
  const result = configSchema.safeParse(input);
  if (!result.success) throw new Error(`Invalid weekly-report config:\n${z.prettifyError(result.error)}`);
  return result.data;
}
