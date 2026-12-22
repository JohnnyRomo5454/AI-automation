import { describe, expect, it } from "vitest";
import { AiRequestError, DEMO_IMAGE_KEYWORD, estimateCostUsd, MockAi } from "../../../src/core/index.ts";

const labels = ["hot", "warm", "cold"] as const;

describe("classify", () => {
  it("learns labels from their examples", async () => {
    const request = {
      labels: ["prices", "hours", "other"],
      examples: { prices: ["how much", "cuánto cuesta"], hours: ["are you open"] },
    } as const;
    const ai = new MockAi();
    await expect(ai.classify({ ...request, text: "How much is it?" })).resolves.toMatchObject({ label: "prices" });
    await expect(ai.classify({ ...request, text: "¿Cuanto cuesta?" })).resolves.toMatchObject({ label: "prices" });
    // Two at once is not clear.
    expect((await ai.classify({ ...request, text: "How much, and are you open?" })).confidence).toBeLessThan(0.5);
    await expect(ai.classify({ ...request, text: "Hi" })).resolves.toMatchObject({ label: "other", confidence: 0.3 });
  });

  it.each([
    ["My roof is leaking, it's URGENT", "hot"],
    ["Necesito ayuda lo antes posible", "hot"],
    ["llamenme hoy", "hot"],
    ["How much is a new roof?", "warm"],
    ["¿Cuánto cuesta? Me interesa", "warm"],
    ["Just browsing, thanks", "cold"],
    ["It is not urgent", "cold"],
    ["I'm not interested", "cold"],
    ["No es urgente, sin apuro", "cold"],
    ["No me interesa", "cold"],
    ["Quotes and costs, please", "warm"],
    ["No water at home, please come today", "hot"],
  ])("%s -> %s", async (text, label) => {
    await expect(new MockAi().classify({ text, labels })).resolves.toMatchObject({ label });
  });

  it("explains the answer and is more certain with more signals", async () => {
    const ai = new MockAi();
    const one = await ai.classify({ text: "What is the price?", labels });
    const many = await ai.classify({ text: "Urgent, call me today", labels });
    expect(one.reason).toBe('Mentions "price"');
    expect(many.reason).toContain('"urgent"');
    expect(many.confidence).toBeGreaterThan(one.confidence);
    expect(many.confidence).toBeLessThanOrEqual(1);
  });

  it("falls back with low confidence when there are no signals", async () => {
    const ai = new MockAi();
    await expect(ai.classify({ text: "", labels })).resolves.toMatchObject({ label: "cold", confidence: 0.3 });
    await expect(ai.classify({ text: "ok", labels, fallback: "warm" })).resolves.toMatchObject({ label: "warm" });
  });

  it.each(["I don't need it today", "We are not ready to start until 2027", "No necesito que vengan hoy"])(
    "a negated signal does not count: %s",
    async (text) => {
      const result = await new MockAi().classify({ text, labels, fallback: "warm" });
      expect(result).toMatchObject({ label: "warm", confidence: 0.3 });
    },
  );

  it("only matches whole words", async () => {
    // "cost" is inside "Costa", "hoy" inside "hoyo".
    const result = await new MockAi().classify({ text: "Costa hoyo", labels });
    expect(result.confidence).toBe(0.3);
  });

  it("only answers with the labels it was given", async () => {
    const result = await new MockAi().classify({ text: "urgent", labels: ["warm", "cold"] });
    expect(result).toMatchObject({ label: "cold", confidence: 0.3 });
  });

  it("accepts custom rules, on top of the defaults or instead of them", async () => {
    const rules = [{ label: "angry", keywords: ["terrible", "pésimo"] }];
    const text = "Pesimo servicio, es urgente";
    const added = await new MockAi({ rules }).classify({ text, labels: ["angry", "hot"] });
    expect(added.label).toBe("hot");
    const replaced = await new MockAi({ rules, replaceRules: true }).classify({ text, labels: ["angry", "hot"] });
    expect(replaced.label).toBe("angry");
  });

  it("rejects impossible requests", async () => {
    const ai = new MockAi();
    await expect(ai.classify({ text: "x", labels: [] })).rejects.toThrow(AiRequestError);
    await expect(ai.classify<string>({ text: "x", labels: ["a"], fallback: "b" })).rejects.toThrow(AiRequestError);
  });
});

describe("extract", () => {
  it("reads a labeled receipt", async () => {
    const text = "Banco: Demo Bank\nMonto: $1,250.50 USD\nFecha: 5 de enero de 2026\nReferencia: ABC-123";
    const fields = {
      bank: { type: "text", aliases: ["banco"] },
      amount: { type: "amount", aliases: ["monto"] },
      paidOn: { type: "date", aliases: ["fecha"] },
      reference: { type: "text", aliases: ["referencia", "ref"] },
      holder: { type: "text", aliases: ["titular"] },
    } as const;
    await expect(new MockAi().extract({ text, fields })).resolves.toEqual({
      bank: "Demo Bank",
      amount: 1250.5,
      paidOn: "2026-01-05",
      reference: "ABC-123",
      holder: null,
    });
  });

  it("reads free text by the shape of the data", async () => {
    const text = "I'm Laura, write to Laura@Example.test. or call (512) 555-0101. I paid $300 on 2026-01-05 for 2 windows";
    const fields = {
      email: { type: "email" },
      phone: { type: "phone" },
      total: { type: "amount" },
      day: { type: "date" },
      windows: { type: "number" },
    } as const;
    await expect(new MockAi().extract({ text, fields })).resolves.toEqual({
      email: "laura@example.test",
      phone: "+15125550101",
      total: 300,
      day: "2026-01-05",
      windows: null,
    });
  });

  it("reads amounts grouped with spaces, and stops at the next number", async () => {
    const fields = { total: { type: "amount" } } as const;
    const ai = new MockAi();
    await expect(ai.extract({ text: "Paid 1 250,00 EUR", fields })).resolves.toEqual({ total: 1250 });
    await expect(ai.extract({ text: "Paid $300 2026 season", fields })).resolves.toEqual({ total: 300 });
  });

  it("does not take a date for a phone, and returns null instead of guessing", async () => {
    const fields = { phone: { type: "phone" }, total: { type: "amount" }, day: { type: "date" } } as const;
    await expect(new MockAi().extract({ text: "Order 4512 on 2026-01-05", fields })).resolves.toEqual({
      phone: null,
      total: null,
      day: "2026-01-05",
    });
  });
});

describe("summarize", () => {
  const text = "Hi there. The weather is nice. I need a quote for 3 windows. Bye now. It is urgent!";

  it("keeps the informative sentences, in order", async () => {
    await expect(new MockAi().summarize({ text })).resolves.toBe("I need a quote for 3 windows. It is urgent!");
  });

  it("handles short and empty texts, and a bad limit", async () => {
    const ai = new MockAi();
    await expect(ai.summarize({ text: "One line" })).resolves.toBe("One line");
    await expect(ai.summarize({ text: "  " })).resolves.toBe("");
    await expect(ai.summarize({ text, maxSentences: 0 })).rejects.toThrow(AiRequestError);
  });
});

describe("draft", () => {
  const context = { firstName: "Laura", company: "Acme" };

  it("writes in English and Spanish", async () => {
    const ai = new MockAi();
    const en = await ai.draft({ purpose: "lead_reply", language: "en", context });
    const es = await ai.draft({ purpose: "lead_reply", language: "es", context });
    expect(en.subject).toContain("Laura");
    expect(en.body).toMatch(/^Hi Laura,/);
    expect(es.body).toMatch(/^Hola Laura,/);
  });

  it("only email has a subject", async () => {
    const draft = await new MockAi().draft({ purpose: "lead_reply", language: "en", channel: "whatsapp", context });
    expect(draft).not.toHaveProperty("subject");
  });

  it("uses the alternatives, and never shows a placeholder", async () => {
    const ai = new MockAi();
    for (const language of ["en", "es"] as const) {
      const draft = await ai.draft({ purpose: "lead_reply", language, context: { company: "Acme", firstName: " " } });
      expect(`${draft.subject} ${draft.body}`).not.toMatch(/[{}]|undefined/);
    }
    await expect(ai.draft({ purpose: "lead_reply", language: "en", context: {} })).rejects.toThrow(/company/);
  });

  it("accepts custom templates and rejects unknown purposes", async () => {
    const templates = { bye: { en: { body: "Bye {{name}}" }, es: { body: "Adiós {{name}}" } } };
    const ai = new MockAi({ templates });
    const request = { purpose: "bye", language: "es", context: { name: "$& Ana" } } as const;
    await expect(ai.draft(request)).resolves.toEqual({ body: "Adiós $& Ana" });
    await expect(ai.draft({ ...request, purpose: "nope" })).rejects.toThrow(AiRequestError);
  });
});

describe("usage", () => {
  it("starts at zero, adds up by operation and returns copies", async () => {
    const ai = new MockAi();
    expect(ai.usage()).toMatchObject({ calls: 0, inputTokens: 0, outputTokens: 0 });
    await ai.classify({ text: "urgent", labels });
    await ai.classify({ text: "urgent", labels });
    await ai.summarize({ text: "Hello." });
    const usage = ai.usage();
    expect(usage.calls).toBe(3);
    expect(usage.byOperation.classify.calls).toBe(2);
    expect(usage.inputTokens).toBe(usage.byOperation.classify.inputTokens + usage.byOperation.summarize.inputTokens);
    usage.byOperation.classify.calls = 99;
    expect(ai.usage().byOperation.classify.calls).toBe(2);
  });

  it("is deterministic", async () => {
    const run = async () => {
      const ai = new MockAi();
      return [await ai.classify({ text: "price today", labels }), ai.usage()];
    };
    expect(await run()).toEqual(await run());
  });

  it("estimates the cost from the prices given", () => {
    const usage = { inputTokens: 2_000_000, outputTokens: 500_000 };
    expect(estimateCostUsd(usage, { inputPerMillion: 1, outputPerMillion: 4 })).toBe(4);
  });
});

describe("pictures", () => {
  const fields = { amount: { type: "amount" } } as const;
  const chunk = (keyword: string, value: string) => {
    const data = Buffer.from(`${keyword}\0${Buffer.from(value).toString("base64")}`, "latin1");
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    return Buffer.concat([Buffer.alloc(8), length, Buffer.from("tEXt"), data, Buffer.alloc(4)]).toString("base64");
  };

  it("reads only the words a demo picture carries", async () => {
    const image = { mediaType: "image/png", base64: chunk(DEMO_IMAGE_KEYWORD, "Amount: $20") } as const;
    await expect(new MockAi().extract({ text: "", fields, image })).resolves.toEqual({ amount: 20 });
  });

  it("finds nothing in other pictures", async () => {
    const ai = new MockAi();
    for (const image of [
      { mediaType: "image/png", base64: chunk("Comment", "Amount: $20") },
      { mediaType: "image/png", base64: "" },
      { mediaType: "image/jpeg", base64: "aGVsbG8=" },
    ] as const) {
      await expect(ai.extract({ text: "", fields, image })).resolves.toEqual({ amount: null });
    }
  });
});

describe("hours", () => {
  it.each([
    ["8h", 8],
    ["worked 7.5 hours", 7.5],
    ["6h30 en la obra", 6.5],
    ["1 hora", 1],
    ["Hours: 8", 8],
    ["unit 8, house 12", null],
    ["at 8:30h", null],
  ])("reads %s", async (text, hours) => {
    await expect(new MockAi().extract({ text, fields: { hours: { type: "hours" } } })).resolves.toEqual({ hours });
  });
});
