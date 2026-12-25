import { describe, expect, it } from "vitest";
import { Alerts, createLogger, MockAi, MockAlertChannel, MockCrm, type AiAdapter } from "../../../src/core/index.ts";
import example from "../config.example.json" with { type: "json" };
import { ConversationSummaries, dateIn, parseConfig, turnsOf, type Conversation } from "./index.ts";

const logger = createLogger({ sink: () => undefined });
/** Monday, 10:00 in Chicago. */
const NOW = "2026-01-12T16:00:00Z";

async function setup(options: { config?: Record<string, unknown>; ai?: Partial<AiAdapter> } = {}) {
  const crm = new MockCrm({ now: () => new Date(NOW), logger });
  const alerts = new MockAlertChannel();
  const service = new ConversationSummaries({
    crm,
    ai: Object.assign(new MockAi(), options.ai),
    alerts: new Alerts({ channels: [alerts] }),
    config: { ...example, ...options.config },
    logger,
    now: () => new Date(NOW),
  });
  const contact = await crm.createContact({ firstName: "Laura" });
  const lead = await crm.createLead({ contactId: contact.id, ownerId: "user_ben" });
  const run = (conversation: Partial<Conversation>) => service.process({ id: "call_1", type: "call", target: { type: "lead", id: lead.id }, occurredAt: NOW, ...conversation });
  return { crm, alerts, lead, run };
}

const CALL = [
  "Ana: Hi Laura, thanks for your time.",
  "Laura: The roof looks fine but the price is too expensive for me.",
  "Ana: I understand. I will send you a new quote by Friday.",
  "Laura: Great, thank you. I will talk to my husband tomorrow.",
].join("\n");

describe("dates", () => {
  it.each([
    ["by Friday", "2026-01-16"],
    ["el lunes", "2026-01-19"],
    ["tomorrow", "2026-01-13"],
    ["te llamo mañana", "2026-01-13"],
    ["llego por la mañana", undefined],
    ["on 2026-02-03", "2026-02-03"],
    ["soon", undefined],
  ])("%j", (text, expected) => {
    expect(dateIn(text, new Date(NOW), "America/Chicago")).toBe(expected);
  });
});

describe("turns", () => {
  it("joins continuation lines and drops quoted history of emails", () => {
    expect(turnsOf({ id: "1", type: "call", target: { type: "lead", id: "l" }, text: "[00:01] Ana: Hello\nhow are you?\nLaura: Fine" })).toEqual([
      { speaker: "Ana", text: "Hello how are you?" },
      { speaker: "Laura", text: "Fine" },
    ]);
    expect(turnsOf({ id: "1", type: "email", target: { type: "lead", id: "l" }, messages: [{ from: "Laura", text: "Yes please\n\nOn Mon, Ana wrote:\n> I will send it" }] })).toEqual([{ speaker: "Laura", text: "Yes please" }]);
  });
});

describe("process", () => {
  it("saves a note and one task per next step, with owner and date", async () => {
    const t = await setup();
    const result = await t.run({ text: CALL });
    expect(result).toMatchObject({ status: "saved", sentiment: expect.stringMatching(/positive|negative|neutral/) as string, committedDate: "2026-01-16", alerted: false });
    expect(result.nextSteps.map((step) => [step.text, step.date, step.assigneeId])).toEqual([
      ["Ana: I will send you a new quote by Friday.", "2026-01-16", "user_ana"],
      ["Laura: I will talk to my husband tomorrow.", "2026-01-13", "user_ben"],
    ]);
    expect(result.objections).toEqual(["Laura: The roof looks fine but the price is too expensive for me."]);
    expect(await t.crm.listTasks()).toHaveLength(2);
    const [note] = await t.crm.listNotes({ type: "lead", id: t.lead.id });
    expect(note?.body).toContain("Committed date: 2026-01-16");
    expect(note?.authorId).toBeUndefined();
  });

  it("saves the same call once", async () => {
    const t = await setup();
    await t.run({ text: CALL });
    expect((await t.run({ text: CALL })).status).toBe("repeated");
    expect(await t.crm.listTasks()).toHaveLength(2);
    expect((await t.run({ id: "call_2", text: "" })).status).toBe("empty");
  });

  it("does several calls at once, and the same one once", async () => {
    const t = await setup();
    const other = await t.crm.createLead({ contactId: t.lead.contactId, ownerId: "user_ana" });
    const results = await Promise.all([t.run({ text: CALL }), t.run({ text: CALL }), t.run({ id: "call_2", text: CALL, target: { type: "lead", id: other.id } })]);
    expect(results.map(({ status }) => status)).toEqual(["saved", "repeated", "saved"]);
    expect(await t.crm.listNotes({ type: "lead", id: t.lead.id })).toHaveLength(1);
  });

  it("alerts when the customer is upset, not when the team says the word", async () => {
    const calm = await setup();
    expect(await calm.run({ text: "Ana: I know waiting is unacceptable for us.\nLaura: It is fine, thanks." })).toMatchObject({ alerted: false });
    const t = await setup();
    const result = await t.run({ text: "Laura: This is unacceptable, nobody answers. I want a lawyer." });
    expect(result).toMatchObject({ sentiment: "upset", alerted: true });
    expect(t.alerts.sent[0]?.recipients).toEqual(["user_ben", "user_maria"]);
    expect(await t.crm.listTasks()).toMatchObject([{ title: "Call an upset customer", priority: "urgent", assigneeId: "user_ben" }]);
  });

  it("reads an email thread in Spanish", async () => {
    const t = await setup();
    const result = await t.run({ type: "email", messages: [{ from: "Carlos", text: "Se me hace caro. ¿Me mandan otra opción?" }, { from: "Ana Torres", text: "Claro, te envío la opción el jueves." }] });
    expect(result.nextSteps).toMatchObject([{ date: "2026-01-15", assigneeId: "user_ana" }]);
    expect(result.objections).toHaveLength(1);
  });

  it("works with AI off or failing, and still alerts", async () => {
    const down = () => Promise.reject(new Error("down"));
    for (const options of [{ config: { ai: { enabled: false } } }, { ai: { summarize: down, extract: down as AiAdapter["extract"], classify: down as AiAdapter["classify"] } }]) {
      const t = await setup(options);
      const result = await t.run({ text: "Laura: I am furious. Call me tomorrow." });
      expect(result).toMatchObject({ status: "saved", sentiment: "upset", alerted: true });
      expect(result.nextSteps).toHaveLength(1);
    }
  });

  it("can leave tasks off", async () => {
    const t = await setup({ config: { tasks: { enabled: false } } });
    await t.run({ text: CALL });
    expect(await t.crm.listTasks()).toEqual([]);
  });
});

describe("config", () => {
  it("accepts the example and rejects typos", () => {
    expect(() => parseConfig(example)).not.toThrow();
    expect(() => parseConfig({ task: {} })).toThrow("Invalid conversation-summaries config");
  });
});

describe("at the edges", () => {
  it("hears an upset customer who has the first name of somebody in the team", async () => {
    const t = await setup();
    const contact = await t.crm.createContact({ firstName: "Ana", lastName: "Lopez" });
    const lead = await t.crm.createLead({ contactId: contact.id, ownerId: "user_ben" });
    const result = await t.run({ target: { type: "lead", id: lead.id }, text: "Ana: This is unacceptable, nobody answers.\nBen Carter: I will call you tomorrow." });
    expect(result).toMatchObject({ sentiment: "upset", alerted: true });
  });

  it("sets the due date at closing time in the time zone of the business", async () => {
    const t = await setup({ config: { businessHours: { timezone: "Europe/Madrid", end: "18:00" } } });
    const result = await t.run({ text: "Ana: I will send you the quote by Friday." });
    expect((await t.crm.getTask(result.nextSteps[0]!.taskId!)).dueAt).toBe("2026-01-16T17:00:00.000Z");
  });
});
