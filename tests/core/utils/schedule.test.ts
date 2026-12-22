import { describe, expect, it } from "vitest";
import { businessHoursSchema, formatOpening, isWithinBusinessHours, nextOpening } from "../../../src/core/index.ts";

const chicago = businessHoursSchema.parse({ holidays: ["2026-01-19"] });
const at = (iso: string) => new Date(iso);

describe("business hours", () => {
  it("reads the clock of the business, not of the server", () => {
    // Monday 2026-01-05: Chicago is UTC-6.
    expect(isWithinBusinessHours(at("2026-01-05T14:59:00Z"), chicago)).toBe(false);
    expect(isWithinBusinessHours(at("2026-01-05T15:00:00Z"), chicago)).toBe(true);
    expect(isWithinBusinessHours(at("2026-01-05T23:59:00Z"), chicago)).toBe(true);
    expect(isWithinBusinessHours(at("2026-01-06T00:00:00Z"), chicago)).toBe(false);
  });

  it("follows daylight saving time", () => {
    expect(isWithinBusinessHours(at("2026-07-06T14:00:00Z"), chicago)).toBe(true);
    expect(isWithinBusinessHours(at("2026-01-05T14:00:00Z"), chicago)).toBe(false);
  });

  it("is closed on weekends and holidays, and finds the next opening", () => {
    expect(isWithinBusinessHours(at("2026-01-10T18:00:00Z"), chicago)).toBe(false);
    expect(isWithinBusinessHours(at("2026-01-19T18:00:00Z"), chicago)).toBe(false);
    // Friday evening before a Monday holiday: opens on Tuesday.
    expect(nextOpening(at("2026-01-17T01:07:00Z"), chicago)?.toISOString()).toBe("2026-01-20T15:00:00.000Z");
  });

  it("writes the opening time in the customer's language", () => {
    const opening = at("2026-01-12T15:00:00Z");
    expect(formatOpening(opening, chicago, "en")).toMatch(/Monday.*9:00\sAM/);
    expect(formatOpening(opening, chicago, "es")).toMatch(/lunes.*9:00/);
  });

  it("rejects a wrong time zone or hours that end before they start", () => {
    expect(businessHoursSchema.safeParse({ timezone: "Mars/Olympus" }).success).toBe(false);
    expect(businessHoursSchema.safeParse({ start: "18:00", end: "09:00" }).success).toBe(false);
  });
});
