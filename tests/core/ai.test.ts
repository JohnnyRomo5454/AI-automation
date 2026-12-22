import { describe, expect, it } from "vitest";
import { AiError, createAi, detectLanguage, estimateCost, MockAi, parseAmount } from "../../src/core/ai/index.js";

const labels = [{ name: "hot" }, { name: "warm" }, { name: "cold" }];

describe("MockAi.classify", () => {
  const ai = new MockAi();
  it.each([
    ["We need this ASAP, budget approved", "hot"],
    ["Necesitamos una cotización para esta semana", "hot"],
    ["I'm interested and comparing options", "warm"],
    ["Busco más información", "warm"],
    ["Just browsing, no rush", "cold"],
    ["Solo estoy viendo, sin prisa", "cold"],
    ["We don't need it today, just browsing", "cold"],
    ["I am not interested", "cold"],
    ["No, call me today", "hot"],
    ["This is not urgent, just browsing", "cold"],
    ["No es urgente, solo estoy viendo", "cold"],
  ])("%s -> %s", async (text, label) => {
    const result = await ai.classify({ text, labels });
    expect(result.label).toBe(label);
    expect(result.confidence).toBeGreaterThan(0.5);
    expect(result.confidence).toBeLessThanOrEqual(1);
    expect(result.reason).toMatch(/^Mentions "/);
  });

  it("matches whole words only", async () => {
    expect((await ai.classify({ text: "The Todayshow studio", labels })).confidence).toBe(0.3);
  });

  it("uses the fallback with low confidence when there are no signals", async () => {
    expect(await ai.classify({ text: "Hello", labels, fallback: "warm" })).toMatchObject({ label: "warm", confidence: 0.3 });
    expect((await ai.classify({ text: "Hello", labels })).label).toBe("cold");
    await expect(ai.classify({ text: "Hello", labels: [] })).rejects.toThrow(AiError);
  });

  it("only returns labels that were asked for, and accepts custom rules", async () => {
    const custom = new MockAi({ rules: [{ label: "spam", keywords: ["SEO services"], weight: 5 }] });
    const text = "Urgent: SEO services today";
    expect((await custom.classify({ text, labels: [...labels, { name: "spam" }] })).label).toBe("spam");
    expect((await custom.classify({ text, labels })).label).toBe("hot");
    const only = new MockAi({ rules: [{ label: "hot", keywords: ["piano"] }], replaceDefaultRules: true });
    expect((await only.classify({ text: "urgent", labels, fallback: "warm" })).label).toBe("warm");
  });
});

describe("MockAi.extract", () => {
  const ai = new MockAi();
  it("pulls typed fields and returns null for what is missing", async () => {
    const text = "Company: Blue Door Bakery\nWe are 12 people, budget around $4,500. Start 2026-02-01. Call (305) 555-0101 or laura@bluedoor.test.";
    expect(
      await ai.extract({
        text,
        fields: [
          { name: "company", type: "string" },
          { name: "budget", type: "money", hints: ["budget"] },
          { name: "start", type: "date" },
          { name: "email", type: "email" },
          { name: "phone", type: "phone" },
          { name: "city", type: "string" },
          { name: "employees", type: "number" },
        ],
      }),
    ).toEqual({
      company: "Blue Door Bakery", budget: 4500, start: "2026-02-01", email: "laura@bluedoor.test",
      phone: "(305) 555-0101", city: null, employees: null,
    });
  });

  it("prefers the amount next to the hint", async () => {
    const text = "Anticipo $200. Presupuesto: $3.500,50 en total";
    const fields = [{ name: "budget", type: "money", hints: ["presupuesto"] }] as const;
    expect(await ai.extract({ text, fields })).toEqual({ budget: 3500.5 });
  });

  it("reads amounts without currency and numbers before their hint", async () => {
    const fields = [{ name: "budget", type: "money" }, { name: "employees", type: "number" }] as const;
    expect(await ai.extract({ text: "My budget is 5000 and we are 12 employees", fields })).toEqual({ budget: 5000, employees: 12 });
  });

  it.each([["1,234.50", 1234.5], ["1.234,50", 1234.5], ["$5k", 5000], ["2,500", 2500], ["99.9", 99.9], ["$", null]])(
    "amount %s -> %s", (raw, expected) => expect(parseAmount(raw)).toBe(expected),
  );
});

describe("MockAi.summarize and draft", () => {
  const ai = new MockAi();
  it("keeps the most informative sentences in order", async () => {
    const text = "Hello there. We need a quote this week. The weather is nice. Our budget is $5,000.";
    expect(await ai.summarize({ text })).toBe("We need a quote this week. Our budget is $5,000.");
    expect(await ai.summarize({ text: "" })).toBe("");
  });

  it("writes in both languages, using only the given points", async () => {
    const base = { goal: "Reply", recipientName: "Laura", senderName: "Ana" } as const;
    expect(await ai.draft({ ...base, language: "es", channel: "email", subject: "Tu consulta", points: ["Recibimos tu mensaje."] })).toEqual({
      subject: "Tu consulta",
      body: "Hola Laura,\n\nRecibimos tu mensaje.\n\nSaludos,\nAna",
    });
    expect((await ai.draft({ ...base, language: "es", channel: "sms", points: ["Listo."] })).body).toBe("¡Hola Laura! Listo. - Ana");
    expect(await ai.draft({ ...base, language: "en", channel: "whatsapp", points: ["Got it.", "Talk soon."] })).toEqual({
      body: "Hi Laura! Got it. Talk soon. - Ana",
    });
  });
});

describe("usage and failures", () => {
  it("counts tokens per operation and estimates the cost", async () => {
    const ai = new MockAi();
    expect(ai.usage()).toMatchObject({ calls: 0, inputTokens: 0 });
    await ai.classify({ text: "urgent", labels });
    await ai.summarize({ text: "Hi." });
    const usage = ai.usage();
    expect(usage.calls).toBe(2);
    expect(usage.byOperation.classify.calls).toBe(1);
    expect(usage.inputTokens).toBe(usage.byOperation.classify.inputTokens + usage.byOperation.summarize.inputTokens);
    expect(estimateCost({ calls: 1, inputTokens: 1_000_000, outputTokens: 500_000 }, { inputPerMillion: 2, outputPerMillion: 10 })).toBe(7);
  });

  it("can simulate an outage", async () => {
    const ai = new MockAi({ failOn: ["draft"] });
    await expect(ai.draft({ goal: "x", language: "en", channel: "sms", points: [] })).rejects.toThrow(AiError);
    await expect(ai.summarize({ text: "Hi." })).resolves.toBe("Hi.");
  });

  it("factory defaults to the mock", () => {
    expect(createAi({}).name).toBe("mock");
    expect(() => createAi({ AI_PROVIDER: "oracle" })).toThrow(/oracle/);
  });
});

describe("detectLanguage", () => {
  it.each([
    ["Hola, necesito una cotización", "es"],
    ["Hi, we need a quote", "en"],
    ["12345", "en"],
  ])("%s -> %s", (text, language) => expect(detectLanguage(text)).toBe(language));
  it("uses the given fallback on a tie", () => expect(detectLanguage("ok", "es")).toBe("es"));
});
