import { describe, expect, it } from "vitest";
import { fillTemplate } from "../../../src/core/index.ts";

describe("fillTemplate", () => {
  it("fills values, alternatives and optional blocks", () => {
    const text = "Hi {{name|there}}.{{#topic}} About {{topic}}.{{/topic}}";
    expect(fillTemplate(text, { name: "Ana", topic: "roofs" })).toBe("Hi Ana. About roofs.");
    expect(fillTemplate(text, { name: " " })).toBe("Hi there.");
  });

  it("never leaves a placeholder for the customer to read", () => {
    expect(() => fillTemplate("From {{company}}", {})).toThrow('needs "company"');
  });
});
