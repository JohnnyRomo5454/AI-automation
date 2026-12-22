import { describe, expect, it } from "vitest";
import { normalizeEmail, normalizePhone } from "../../../src/core/index.ts";

describe("normalizeEmail", () => {
  it.each([
    ["  Laura.Smith@Example.TEST ", "laura.smith@example.test"],
    ["a+b@mail.demo.test", "a+b@mail.demo.test"],
    ["mailto:a@b.test", "a@b.test"],
    ["no-at.test", undefined],
    ["a@b", undefined],
    ["a@b..test", undefined],
    ["a b@c.test", undefined],
    ["a@b.test, c@d.test", undefined],
    ["", undefined],
    [null, undefined],
  ])("%s", (raw, expected) => {
    expect(normalizeEmail(raw)).toBe(expected);
  });
});

describe("normalizePhone", () => {
  it.each([
    ["(512) 555-0101", "+15125550101"],
    ["512.555.0101", "+15125550101"],
    ["1-512-555-0101", "+15125550101"],
    ["+1 512 555 0101", "+15125550101"],
    ["512-555-0101 ext. 12", "+15125550101"],
    ["512-555-0101 x12", "+15125550101"],
    ["tel:+15125550101", "+15125550101"],
    ["+52 55 5555 0102", "+525555550102"],
    ["0052 55 5555 0102", "+525555550102"],
    ["+44 (0)20 7946 0000", "+442079460000"],
    ["+1 (512) 555-0101 (cell)", "+15125550101"],
    ["5125550101 / 5125550102", undefined],
    ["+1-512-555-01", undefined],
    ["555-0101", undefined],
    ["+123", undefined],
    ["+1234567890123456", undefined],
    ["not a phone", undefined],
    ["", undefined],
    [undefined, undefined],
  ])("%s", (raw, expected) => {
    expect(normalizePhone(raw)).toBe(expected);
  });

  it("uses another country when asked", () => {
    const spain = { countryCode: "34", nationalLength: 9 };
    expect(normalizePhone("612 345 678", spain)).toBe("+34612345678");
    expect(normalizePhone("34 612 345 678", spain)).toBe("+34612345678");
  });
});
