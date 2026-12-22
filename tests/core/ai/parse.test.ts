import { describe, expect, it } from "vitest";
import { detectLanguage, parseAmount, parseDate } from "../../../src/core/index.ts";

describe("parseAmount", () => {
  it.each([
    ["1250", 1250],
    ["$1,250.50", 1250.5],
    ["1.250,50 EUR", 1250.5],
    ["1.250", 1250],
    ["1,250,000", 1_250_000],
    ["99.9", 99.9],
    ["$300.", 300],
    ["-$45.00", -45],
    ["12,34,567", null],
    ["1,250,50", null],
    ["1.2.3", null],
    ["1 250,00 EUR", 1250],
    ["$1 250", 1250],
    ["1\u00a0250\u00a0000", 1_250_000],
    ["12 5", null],
    ["none", null],
  ])("%s", (raw, expected) => {
    expect(parseAmount(raw)).toBe(expected);
  });
});

describe("parseDate", () => {
  it.each([
    ["2026-01-05", "2026-01-05"],
    ["2026-01-05T10:00:00Z", "2026-01-05"],
    ["January 5, 2026", "2026-01-05"],
    ["Jan. 5th 2026", "2026-01-05"],
    ["5 January 2026", "2026-01-05"],
    ["5 de enero de 2026", "2026-01-05"],
    ["5 de Enero del 2026", "2026-01-05"],
    ["25/12/2026", "2026-12-25"],
    ["12/25/2026", "2026-12-25"],
    ["05/05/2026", "2026-05-05"],
    ["03/04/2026", null],
    ["2026-02-30", null],
    ["soon", null],
  ])("%s", (raw, expected) => {
    expect(parseDate(raw)).toBe(expected);
  });
});

describe("detectLanguage", () => {
  it.each([
    ["Hi, I need a new roof for my house", "en"],
    ["Hola, necesito un techo para mi casa", "es"],
    ["¿Precio?", "es"],
    ["12345", "en"],
  ])("%s", (text, expected) => {
    expect(detectLanguage(text)).toBe(expected);
  });

  it("uses the fallback when there are no clues", () => {
    expect(detectLanguage("ok", "es")).toBe("es");
    expect([detectLanguage("Tell me"), detectLanguage("Call me", "en")]).toEqual(["en", "en"]);
  });
});
