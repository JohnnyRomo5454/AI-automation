/**
 * With the real AI switched on, what the model says must be usable when it is right and harmless when it is not.
 * Each case runs the AI step and the node that checks it, as the flow does.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { before } from "../helpers/n8n.ts";

interface Node {
  name: string;
  type: string;
  parameters: { jsCode?: string; text?: string };
}
type Json = Record<string, unknown>;

const nodesOf = (slug: string): Node[] => (JSON.parse(readFileSync(new URL(`../../modulos/${slug}/n8n/${slug}.json`, import.meta.url), "utf8")) as { nodes: Node[] }).nodes;

/** The Code nodes of one flow, sharing its memory, at a fixed moment. */
function flow(slug: string, now = "2026-01-16T18:00:00Z") {
  const memory = {};
  class FixedDate extends Date {
    constructor(value: string | number = now) {
      super(value);
    }
    static override now(): number {
      return Date.parse(now);
    }
  }
  const run = (name: string | RegExp, input: Json[], original: Json[] = input): Json[] => {
    const code = nodesOf(slug).find((node) => (typeof name === "string" ? node.name === name : node.parameters.jsCode && name.test(node.parameters.jsCode)))?.parameters.jsCode;
    if (code === undefined) throw new Error(`No Code node ${String(name)} in ${slug}`);
    const items = (list: Json[]) => list.map((json) => ({ json }));
    // eslint-disable-next-line @typescript-eslint/no-implied-eval
    const execute = new Function("$", "$input", "$getWorkflowStaticData", "Date", code) as (...args: unknown[]) => { json: Json }[];
    return execute(before(items(original)), { all: () => items(input) }, () => memory, FixedDate).map((item) => item.json);
  };
  /** The AI step, with the model's answer. */
  const ai = (original: Json, answer: Json): Json => run(/const readAi/, [{ text: JSON.stringify(answer) }], [original])[0]!;
  return { run, ai };
}

/** What the model receives: the expression between {{ }} of its prompt. */
function sentToModel(slug: string, $json: Json): string {
  const text = nodesOf(slug).find((node) => node.type.endsWith("chainLlm"))?.parameters.text ?? "";
  const expression = /\{\{([\s\S]*)\}\}/.exec(text)?.[1] ?? "";
  // eslint-disable-next-line @typescript-eslint/no-implied-eval
  return (new Function("$json", `return (${expression})`) as (json: Json) => string)($json);
}

describe("collections", () => {
  const invoice = { number: "INV-1001", name: "Laura", language: "en", balance: 9309.5, currency: "USD", dueDate: "2026-01-19", reminder: "before" };
  const good = { subject: "Invoice INV-1001", body: "Hi Laura, invoice INV-1001 for 9,309.50 USD is due on 2026-01-19." };
  const check = (answer: Json): Json => {
    const t = flow("collections");
    return t.run("Check the draft", [t.ai(invoice, answer)])[0]!;
  };

  it("gives the model the amount as it must be written, and uses the draft that copies it", () => {
    expect(sentToModel("collections", invoice)).toContain("9,309.50 USD");
    expect(check(good).body).toContain("Hi Laura, invoice INV-1001");
  });

  it.each([
    ["a threat in the subject", { ...good, subject: "Last notice before court" }],
    ["a discount", { ...good, body: `${good.body} Pay today for a 10% discount.` }],
    ["another amount", { ...good, body: `${good.body} You can pay 500 now.` }],
    ["a link", { ...good, body: `${good.body} Pay at https://pay.example.test` }],
    ["no due date", { ...good, body: "Invoice INV-1001 for 9,309.50 USD." }],
  ])("discards a draft with %s, subject included", (_, answer) => {
    const out = check(answer);
    expect(out.subject).toBe("Invoice INV-1001");
    expect(out.body).toMatch(/^Invoice INV-1001: 9,309\.50 USD, 2026-01-19\./);
  });
});

describe("deal to invoice", () => {
  const invoice = { number: "INV-1001", total: "9,309.50 USD", dueDate: "2026-01-31", firstName: "Laura" };
  const good = { subject: "Your invoice INV-1001", body: "Hi Laura, here is INV-1001 for 9,309.50 USD, due on 2026-01-31." };

  it("uses a draft that says the right things", () => {
    expect(flow("deal-to-invoice").ai(invoice, good)).toMatchObject(good);
  });

  it.each([
    ["a discount", { ...good, body: `${good.body} Pay today and get a discount.` }],
    ["another date", { ...good, body: "INV-1001 for 9,309.50 USD, due on 2026-03-31." }],
    ["one more amount", { ...good, body: `${good.body} A deposit of 100 USD is enough.` }],
    ["a wrong number in the subject", { ...good, subject: "Invoice INV-2001" }],
    ["a link", { ...good, body: `${good.body} https://pay.example.test` }],
  ])("falls back to the fixed email with %s", (_, answer) => {
    expect(flow("deal-to-invoice").ai(invoice, answer).body).toContain("Thank you for your business. Attached is invoice INV-1001");
  });

  it("dates the invoice with the day of the business, not of the server", () => {
    // 7 PM of the 16th in Texas is already the 17th in UTC.
    const deal = { dealId: "d1", amount: 100, currency: "USD" };
    expect(flow("deal-to-invoice", "2026-01-17T01:00:00Z").run("Number and totals (demo CRM)", [deal])[0]).toMatchObject({ date: "2026-01-16", dueDate: "2026-01-31" });
  });
});

describe("staff hours", () => {
  const message = { from: "+15125550141", text: "hoy 8h en Main St" };

  it("saves the evening message on the day it was worked", () => {
    expect(flow("staff-hours", "2026-01-17T01:00:00Z").run(/const readAi/, [message])[0]).toMatchObject({ hours: 8, date: "2026-01-16" });
  });

  it.each(["2026-01-20", "2025-01-16"])("does not accept %s from the model", (date) => {
    expect(flow("staff-hours").ai(message, { hours: 8, date, project: "Main St" })).toMatchObject({ date: "2026-01-16" });
  });

  it("accepts a day of this week from the model", () => {
    expect(flow("staff-hours").ai(message, { hours: 8, date: "2026-01-13", project: "Main St" })).toMatchObject({ date: "2026-01-13" });
  });
});

describe("weekly report", () => {
  const records = (): Json[] => flow("weekly-report").run("Get leads and deals (demo CRM)", []);

  it("gives the model the very lines it has to reword", () => {
    const t = flow("weekly-report");
    const metrics = t.run("Count the numbers", records())[0]!;
    const fixed = t.run(/const readAi/, [metrics])[0]!.summary as string[];
    expect(JSON.parse(sentToModel("weekly-report", metrics))).toEqual({ lines: fixed });
    const reworded = fixed.map((line) => `In short: ${line}`);
    expect(t.ai(metrics, { summary: reworded })).toMatchObject({ writtenBy: "ai", summary: reworded });
  });

  it("rejects a line with its figures swapped", () => {
    const t = flow("weekly-report");
    const metrics = t.run("Count the numbers", records())[0]!;
    const fixed = t.run(/const readAi/, [metrics])[0]!.summary as string[];
    const [first, second] = fixed[0]!.match(/\d+/g)!;
    const swapped = fixed[0]!.replace(first, "#").replace(second!, first).replace("#", second!);
    expect(swapped).not.toBe(fixed[0]);
    expect(t.ai(metrics, { summary: [swapped, ...fixed.slice(1)] })).toMatchObject({ writtenBy: "rules" });
  });
});

describe("WhatsApp bot", () => {
  const chat = () => {
    const t = flow("whatsapp-ai-bot");
    const say = (text: string, labels: string[], id = text) =>
      t.run("Conversation (demo CRM)", [t.ai({ id, from: "15125550101", name: "Laura", text }, { labels, language: "en" })])[0];
    return { say };
  };

  it.each(["I want to talk to a person", "This is ridiculous", "I want a refund"])("calls a person for %j even if the model misses it", (text) => {
    expect(chat().say(text, [])).toMatchObject({ needsPerson: true });
  });

  it("lets the model find what the words do not say", () => {
    expect(chat().say("Third time I write, unbelievable", ["upset"])).toMatchObject({ reason: "upset" });
  });

  it("goes silent after STOP, whatever the model says", () => {
    const { say } = chat();
    say("hi", []);
    expect(say("STOP", ["service:Roof repair"])).toBeUndefined();
    expect(say("hello again", ["service:Roof repair"])).toBeUndefined();
  });

  it.each(["please don't text me again", "stop sending me messages", "Stop texting me", "ya no me manden mensajes", "no me escriban más"])("goes silent after %j", (text) => {
    const { say } = chat();
    say("hi", []);
    expect(say(text, [])).toBeUndefined();
    expect(say("hello again", [])).toBeUndefined();
  });

  it.each(["my roof won't stop leaking", "no me mandaron la cotización", "don't call me, text me"])("keeps talking after %j", (text) => {
    expect(chat().say(text, [])).toBeDefined();
  });
});

describe("messages to leads", () => {
  const lead = { firstName: "Laura", company: "Acme Roofing", service: "roof repair", language: "en", channel: "email", step: 1, steps: 3 };

  it.each(["instant-reply", "follow-up"])("%s: 'feel free' is not an offer, a link is not allowed", (slug) => {
    const polite = { subject: "Hello", body: "Feel free to reply with any question." };
    expect(flow(slug).ai(lead, polite)).toMatchObject({ writtenBy: "ai" });
    for (const body of ["Free inspection!", "See www.evil.test", "Go to https://evil.test"]) expect(flow(slug).ai(lead, { subject: "Hello", body })).toMatchObject({ writtenBy: "template" });
  });

  it("cold reactivation checks the subject too", () => {
    const t = flow("cold-reactivation");
    const cold = { firstName: "Laura", service: "a roof", language: "en", note: "" };
    const check = (answer: Json) => t.run("Check the draft", [t.ai(cold, answer)])[0]!;
    expect(check({ subject: "50% off today", body: "Hi Laura, still interested?" }).subject).toBe("Still thinking about a roof?");
    expect(check({ subject: "Hello", body: "Feel free to reply." }).body).toContain("Feel free to reply.");
  });
});
