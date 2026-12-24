import { describe, expect, it } from "vitest";
import {
  Alerts,
  createLogger,
  INSTANT_REPLY_AT_FIELD,
  MockAi,
  MockAlertChannel,
  MockChannel,
  MockCrm,
  REPLIED_AT_FIELD,
  type AiAdapter,
  type CreateLead,
} from "../../../src/core/index.ts";
import {
  checkLines,
  computeMetrics,
  parseConfig,
  periodFor,
  WeeklyReport,
  type WeeklyReportOptions,
} from "./index.ts";

const quiet = createLogger({ level: "error", sink: () => undefined });
const NOW = Date.parse("2026-01-12T14:00:00Z"); // Monday 8:00 in Chicago
const at = (day: number, hour = 16) => Date.UTC(2026, 0, day, hour);

function setup() {
  let time = NOW;
  const crm = new MockCrm({ now: () => new Date(time), logger: quiet });
  const set = (value: number) => (time = value);

  async function lead(day: number, firstName: string, extra: Partial<CreateLead> & { doNotContact?: boolean } = {}) {
    const { doNotContact = false, ...input } = extra;
    set(at(day));
    const contact = await crm.createContact({ firstName, doNotContact, ownerId: input.ownerId });
    const created = await crm.createLead({ contactId: contact.id, source: "website", ...input });
    set(NOW);
    return created;
  }

  async function deal(day: number, amount: number, stageId: string, leadId?: string, currency = "USD", ownerId = "user_ana") {
    set(at(day));
    const contactId = leadId ? (await crm.getLead(leadId)).contactId : (await crm.createContact({ firstName: "Buyer" })).id;
    const created = await crm.createDeal({ title: "Roof", contactId, leadId, amount, currency, ownerId, stageId });
    set(NOW);
    return created;
  }

  const note = async (day: number, leadId: string, authorId?: string) => {
    set(at(day, 17));
    await crm.createNote({ target: { type: "lead", id: leadId }, body: "Called", authorId });
    set(NOW);
  };

  return { crm, set, lead, deal, note };
}

async function week() {
  const context = setup();
  const { crm, lead, deal, note } = context;
  // The week before (Dec 29 – Jan 4)
  await lead(1, "Old", { ownerId: "user_ben", source: "facebook", status: "unqualified" });
  // Last week (Jan 5 – 11)
  const laura = await lead(5, "Laura", {
    ownerId: "user_ana",
    status: "converted",
    customFields: { [INSTANT_REPLY_AT_FIELD]: new Date(at(5) + 2 * 60_000).toISOString() },
  });
  await note(5, laura.id, "user_ana"); // one hour later
  const carlos = await lead(6, "Carlos", { ownerId: "user_ben", source: "facebook", status: "contacted" });
  await note(9, carlos.id, "user_ben");
  await lead(10, "Emma", { ownerId: "user_ben", source: "facebook" });
  await deal(6, 5000, "stage_won", laura.id);
  await deal(7, 30_000, "stage_won", undefined, "MXN", "user_ben");
  await deal(8, 1000, "stage_lost");
  await deal(8, 2500, "stage_proposal");
  await deal(1, 700, "stage_won"); // the week before
  // Forgotten: nothing for days
  await lead(2, "Ava", { ownerId: "user_ben" });
  // Wrote back and nobody answered
  const noah = await lead(3, "Noah", { ownerId: "user_ana", status: "contacted" });
  await note(4, noah.id, "user_ana");
  await crm.updateLead(noah.id, { customFields: { [REPLIED_AT_FIELD]: new Date(at(10)).toISOString() } });
  // Never listed: asked not to be contacted, or has a meeting coming
  await lead(2, "Stop", { ownerId: "user_ana", doNotContact: true });
  const booked = await lead(2, "Booked", { ownerId: "user_ana" });
  await crm.createAppointment({
    contactId: booked.contactId,
    title: "Visit",
    startsAt: new Date(at(14)).toISOString(),
    endsAt: new Date(at(14, 17)).toISOString(),
  });
  return context;
}

const config = { company: "Acme Roofing" };

describe("period", () => {
  it("is the last full days in the business time zone", () => {
    const { from, to, previousFrom } = periodFor(new Date(NOW), { periodDays: 7, timezone: "America/Chicago" });
    expect([previousFrom, from, to].map((date) => date.toISOString())).toEqual([
      "2025-12-29T06:00:00.000Z",
      "2026-01-05T06:00:00.000Z",
      "2026-01-12T06:00:00.000Z",
    ]);
  });

  it("keeps the right days across a daylight saving change", () => {
    // Clocks move forward on Sunday, March 8, 2026.
    const { from, to } = periodFor(new Date("2026-03-09T13:00:00Z"), { periodDays: 7, timezone: "America/Chicago" });
    expect([from.toISOString(), to.toISOString()]).toEqual(["2026-03-02T06:00:00.000Z", "2026-03-09T05:00:00.000Z"]);
  });
});

describe("metrics", () => {
  it("counts leads by source against the week before", async () => {
    const { crm } = await week();
    const { leads } = await computeMetrics(crm, parseConfig(config), new Date(NOW));
    expect(leads).toEqual({
      total: 3,
      previous: 5,
      bySource: [
        { source: "facebook", count: 2, previous: 1 },
        { source: "website", count: 1, previous: 4 },
      ],
    });
  });

  it("measures the first answer, automatic or by a person", async () => {
    const { crm } = await week();
    const { response } = await computeMetrics(crm, parseConfig(config), new Date(NOW));
    // Laura: 2 min automatic, 1 h by a person. Carlos: 3 days and 1 h. Emma: nobody.
    expect(response).toEqual({ answered: 2, unanswered: 1, medianMinutes: (2 + 73 * 60) / 2, personMedianMinutes: (60 + 73 * 60) / 2 });
  });

  it("never adds different currencies together", async () => {
    const { crm } = await week();
    const { won, lost, pipeline } = await computeMetrics(crm, parseConfig(config), new Date(NOW));
    expect(won).toEqual({
      count: 2,
      previous: 1,
      amounts: [
        { currency: "MXN", amount: 30_000 },
        { currency: "USD", amount: 5000 },
      ],
      previousAmounts: [{ currency: "USD", amount: 700 }],
    });
    expect(lost).toMatchObject({ count: 1, amounts: [{ currency: "USD", amount: 1000 }] });
    expect(pipeline).toContainEqual({ stage: "Proposal", count: 1, amounts: [{ currency: "USD", amount: 2500 }] });
  });

  it("follows the leads of the last 30 days through each stage", async () => {
    const { crm } = await week();
    const { funnel } = await computeMetrics(crm, parseConfig(config), new Date(NOW));
    expect(funnel.steps.map((step) => [step.step, step.count, step.fromPrevious])).toEqual([
      ["new", 8, null],
      ["contacted", 4, 50],
      ["qualified", 1, 25],
      ["deal", 1, 100],
      ["won", 1, 100],
    ]);
  });

  it("gives each salesperson their own numbers", async () => {
    const { crm } = await week();
    const { team } = await computeMetrics(crm, parseConfig(config), new Date(NOW));
    expect(team.find((row) => row.userId === "user_ben")).toMatchObject({ name: "Ben Carter", newLeads: 2, won: 1, forgotten: 1 });
    expect(team.find((row) => row.userId === "user_carla")).toMatchObject({ newLeads: 0, won: 0 });
    // Inactive users and managers with nothing are left out.
    expect(team.map((row) => row.userId)).not.toContain("user_maria");
  });

  it("lists who is forgotten, those waiting for an answer first", async () => {
    const { crm } = await week();
    const { forgotten } = await computeMetrics(crm, parseConfig(config), new Date(NOW));
    expect(forgotten).toMatchObject({ total: 2, waiting: 1 });
    expect(forgotten.leads.map((lead) => [lead.name, lead.waiting])).toEqual([
      ["Noah", true],
      ["Ava", false],
    ]);
  });

  it("does not chase a lead whose deals are all closed", async () => {
    const { crm, lead, deal } = setup();
    const done = await lead(1, "Done", { status: "qualified" });
    await deal(2, 100, "stage_lost", done.id);
    const { forgotten } = await computeMetrics(crm, parseConfig(config), new Date(NOW));
    expect(forgotten.total).toBe(0);
  });
});

function report(crm: MockCrm, options: Partial<WeeklyReportOptions> = {}) {
  return new WeeklyReport({ crm, ai: new MockAi(), config, logger: quiet, now: () => new Date(NOW), ...options });
}

/** An AI that answers every draft with the same text. */
function aiSaying(body: string | Error): AiAdapter {
  const ai = new MockAi();
  ai.draft = () => (body instanceof Error ? Promise.reject(body) : Promise.resolve({ body }));
  return ai;
}

describe("report", () => {
  it("has five summary lines and three recommendations", async () => {
    const { crm } = await week();
    const built = await report(crm).build();
    expect(built.summary).toMatchObject({ writtenBy: "ai" });
    expect(built.summary.lines).toHaveLength(5);
    expect(built.recommendations.lines).toHaveLength(3);
    expect(built.recommendations.lines[0]).toContain("wrote back");
    expect(built.subject).toBe("Acme Roofing · Weekly sales report · Jan 5 – Jan 11");
    expect(built.text).toContain("*Do this week*");
  });

  it("works on an empty CRM", async () => {
    const built = await report(new MockCrm({ logger: quiet })).build();
    expect(built.summary.lines[0]).toBe("No new leads this week (0 the week before).");
    expect(built.recommendations.lines).toHaveLength(3);
    expect(built.html).not.toMatch(/NaN|undefined|Infinity/);
    expect(built.text).not.toMatch(/NaN|undefined|Infinity/);
  });

  it("speaks Spanish", async () => {
    const { crm } = await week();
    const built = await report(crm, { config: { language: "es" } }).build();
    expect(built.summary.lines[0]).toContain("3 clientes nuevos (40% menos que la semana anterior)");
    expect(built.html).toContain("Reporte de ventas de la semana");
  });

  it("escapes what comes from the CRM", async () => {
    const { crm, lead } = setup();
    await lead(5, '<img src=x onerror="alert(1)">', { source: "<script>steal()</script>" });
    const { html } = await report(crm, { config: { forgotten: { idleDays: 1 } } }).build();
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;script&gt;");
  });

  it("does not call the AI when it is off", async () => {
    const { crm } = await week();
    const ai = new MockAi();
    const built = await report(crm, { ai, config: { ai: { enabled: false } } }).build();
    expect(ai.usage().calls).toBe(0);
    expect(built.summary.writtenBy).toBe("rules");
    expect(built.html).not.toContain("worded by AI");
  });

  it.each([
    ["changes a number", "a 99\nb\nc\nd\ne", "line 1 changes the numbers"],
    ["adds a line", "a\nb\nc\nd\ne\nf", "expected 5 lines, got 6"],
    ["adds a link", "a\nb\nc\nd\nsee https://evil.test", "it has a link"],
  ])("uses the fixed lines when the AI %s", async (_name, body, reason) => {
    const { crm } = await week();
    const built = await report(crm, { ai: aiSaying(body) }).build();
    expect(built.summary).toMatchObject({ writtenBy: "rules", reason });
    expect(built.summary.lines[0]).toContain("new leads");
  });

  it("uses the fixed lines when the AI fails", async () => {
    const { crm } = await week();
    const built = await report(crm, { ai: aiSaying(new Error("overloaded")) }).build();
    expect(built.recommendations).toMatchObject({ writtenBy: "rules", reason: "overloaded" });
  });

  it("accepts a reworded list with bullets", () => {
    expect(checkLines("- One thing: 2 leads\n2) Another\n• Third", ["2 leads", "Else", "More"])).toEqual([
      "One thing: 2 leads",
      "Another",
      "Third",
    ]);
  });

  it.each([
    ["swapped", "Won 2 deals for $6,400; lost 4 for $33,700."],
    ["without its sign", "Won 4 deals for $33,700 (56%); lost 2 for $6,400."],
    ["dropped", "Won several deals; lost 2 for $6,400."],
  ])("rejects numbers that are %s", (_name, body) => {
    const original = body.includes("56") ? "Won 4 deals for $33,700 (+56%); lost 2 for $6,400." : "Won 4 deals for $33,700; lost 2 for $6,400.";
    expect(checkLines(body, [original])).toBe("line 1 changes the numbers");
  });

  it("does not leave a gap when nobody on the team has acted", async () => {
    const { crm, lead } = setup();
    await lead(6, "Auto", { customFields: { [INSTANT_REPLY_AT_FIELD]: new Date(at(6) + 120_000).toISOString() } });
    const built = await report(crm).build();
    expect(built.summary.lines[1]).toBe("First answer in 2 min (median); nobody on the team has acted yet. Unanswered: 0.");
  });
});

describe("sending", () => {
  const sending = { ...config, emailTo: ["owner@acme-demo.test"] };

  it("emails the web page and posts the short text", async () => {
    const { crm } = await week();
    const email = new MockChannel("email");
    const slack = new MockAlertChannel();
    const delivery = await report(crm, { email, alerts: new Alerts({ channels: [slack] }), config: sending }).send();
    expect(delivery).toEqual({ emailed: ["owner@acme-demo.test"], chat: true, failed: [] });
    expect(email.sent[0]).toMatchObject({
      to: "owner@acme-demo.test",
      idempotencyKey: "weekly-report:2026-01-12T06:00:00.000Z:owner@acme-demo.test",
    });
    expect(email.sent[0]?.html).toContain("<!doctype html>");
    expect(email.sent[0]?.body).not.toContain("*");
    expect(slack.sent[0]?.message).toContain("*Acme Roofing");
  });

  it("still posts to the chat when the email fails", async () => {
    const { crm } = await week();
    const email = new MockChannel("email");
    email.send = () => Promise.reject(new Error("mailbox full"));
    const slack = new MockAlertChannel();
    const delivery = await report(crm, {
      email,
      alerts: new Alerts({ channels: [slack] }),
      config: sending,
      retry: { attempts: 1 },
    }).send();
    expect(delivery).toMatchObject({ emailed: [], chat: true, failed: [{ to: "owner@acme-demo.test" }] });
  });

  it("sends nothing to the chat when it is off", async () => {
    const slack = new MockAlertChannel();
    const weekly = report(new MockCrm({ logger: quiet }), { alerts: new Alerts({ channels: [slack] }), config: { chat: false } });
    expect(await weekly.send()).toEqual({ emailed: [], chat: false, failed: [] });
    expect(slack.sent).toEqual([]);
  });

  it("refuses a config it cannot fulfil", () => {
    const crm = new MockCrm({ logger: quiet });
    expect(() => report(crm, { config: sending })).toThrow("email channel");
    expect(() => report(crm, { config: { emailTo: ["not-an-address"] } })).toThrow("Invalid weekly-report config");
    expect(() => report(crm, { config: { perodDays: 7 } })).toThrow("perodDays");
  });
});
