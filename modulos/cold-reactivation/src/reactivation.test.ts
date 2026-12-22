import { describe, expect, it } from "vitest";
import {
  Alerts,
  createLogger,
  MockAi,
  MockAlertChannel,
  MockChannel,
  MockCrm,
  type AiAdapter,
  type CreateContact,
  type CreateLead,
} from "../../../src/core/index.ts";
import { FollowUp } from "../../follow-up/src/index.ts";
import example from "../config.example.json" with { type: "json" };
import { ColdReactivation, parseConfig, readState } from "./index.ts";

const logger = createLogger({ sink: () => undefined });
const DAY = 86_400_000;
/** Monday, 10:00 in Chicago. */
const NOW = Date.parse("2026-01-12T16:00:00Z");

function setup(options: { config?: Record<string, unknown>; ai?: Partial<AiAdapter>; failures?: Error[] } = {}) {
  let time = NOW;
  const now = () => new Date(time);
  const crm = new MockCrm({ now, logger });
  const ai = Object.assign(new MockAi(), options.ai);
  const email = new MockChannel("email", { failures: options.failures ?? [] });
  const whatsapp = new MockChannel("whatsapp");
  const alerts = new MockAlertChannel();
  const service = new ColdReactivation({
    crm, ai, now, logger,
    channels: [email, whatsapp],
    alerts: new Alerts({ channels: [alerts] }),
    config: { ...example, ...options.config },
    retry: { attempts: 1 },
  });
  /** A lead created so many days ago. */
  const lead = async (name: string, daysAgo = 100, contact: Partial<CreateContact> = {}, data: Partial<CreateLead> = {}) => {
    time = NOW - daysAgo * DAY;
    const person = await crm.createContact({ firstName: name, email: `${name.toLowerCase()}@example.test`, language: "en", ...contact });
    const created = await crm.createLead({ contactId: person.id, service: "roof repair", ownerId: "user_ana", ...data });
    time = NOW;
    return { contact: person, lead: created };
  };
  const reasons = async () => Object.fromEntries((await service.select()).excluded.map((item) => [item.leadId, item.reason]));
  return { crm, service, email, whatsapp, alerts, lead, reasons, now, set: (value: number) => void (time = value) };
}

describe("who gets a message", () => {
  it("picks idle leads and leaves out everyone who must not get one", async () => {
    const t = setup();
    const cold = await t.lead("Laura");
    const recent = await t.lead("Ben", 10);
    const ancient = await t.lead("Old", 900);
    const optedOut = await t.lead("Nina", 100, { doNotContact: true });
    const copy = await t.lead("Nina2", 100, { email: "nina@example.test" });
    const tagged = await t.lead("Dup", 100, { tags: ["duplicate"] });
    const customer = await t.lead("Cara");
    await t.crm.createDeal({ title: "Job", contactId: customer.contact.id, amount: 1, currency: "USD", stageId: "stage_won" });
    const booked = await t.lead("Omar");
    await t.crm.createAppointment({ contactId: booked.contact.id, title: "Visit", startsAt: "2026-01-20T16:00:00Z", endsAt: "2026-01-20T17:00:00Z" });
    const noted = await t.lead("Pia");
    await t.crm.createNote({ target: { type: "lead", id: noted.lead.id }, body: "Called today", authorId: "user_ana" });
    const nowhere = await t.lead("Quin", 100, { email: undefined });

    expect((await t.service.select()).candidates.map((item) => item.lead.id)).toEqual([cold.lead.id]);
    expect(await t.reasons()).toEqual({
      [recent.lead.id]: "recent_activity",
      [ancient.lead.id]: "too_old",
      [optedOut.lead.id]: "do_not_contact",
      [copy.lead.id]: "do_not_contact",
      [tagged.lead.id]: "excluded_tag",
      [customer.lead.id]: "customer_or_open_deal",
      [booked.lead.id]: "appointment",
      [noted.lead.id]: "recent_activity",
      [nowhere.lead.id]: "no_channel",
    });
  });

  it("counts what another copy of the person did", async () => {
    const t = setup();
    const old = await t.lead("Laura");
    const fresh = await t.lead("Laura", 5);
    const bought = await t.lead("Ben");
    const copy = await t.lead("Ben", 90);
    await t.crm.createDeal({ title: "Job", contactId: copy.contact.id, amount: 1, currency: "USD", stageId: "stage_won" });
    expect((await t.service.select()).candidates).toEqual([]);
    expect(await t.reasons()).toMatchObject({ [old.lead.id]: "recent_activity", [fresh.lead.id]: "recent_activity", [bought.lead.id]: "customer_or_open_deal" });
  });

  it("writes once to a person who is in the CRM twice", async () => {
    const t = setup();
    await t.lead("Laura");
    await t.lead("Laura", 90);
    expect((await t.service.tick()).sent).toHaveLength(1);
    expect((await t.service.tick()).sent).toHaveLength(0);
  });
});

describe("batches", () => {
  it("sends in batches, up to the daily limit, hot leads first", async () => {
    const t = setup({ config: { sending: { batchSize: 2, dailyLimit: 3 } } });
    for (const name of ["Ann", "Bea", "Cal"]) await t.lead(name);
    const hot = await t.lead("Zed", 200, {}, { score: "hot" });
    const first = await t.service.tick();
    expect(first.sent).toHaveLength(2);
    expect(first.sent[0]?.leadId).toBe(hot.lead.id);
    expect(first.waiting).toBe(2);
    const second = await t.service.tick();
    expect(second.sent).toHaveLength(1);
    expect(second.held).toBe("daily_limit");
    expect((await t.service.tick()).sent).toHaveLength(0);
    t.set(NOW + DAY);
    expect((await t.service.tick()).sent).toHaveLength(1);
    expect(t.email.sent).toHaveLength(4);
  });

  it("waits for business hours", async () => {
    const t = setup();
    await t.lead("Laura");
    t.set(Date.parse("2026-01-11T16:00:00Z")); // Sunday
    expect(await t.service.tick()).toMatchObject({ sent: [], held: "outside_business_hours", waiting: 1 });
  });

  it("tries again after a failure and gives up after a few", async () => {
    const t = setup({ config: { sending: { maxAttempts: 2 } }, failures: [new Error("down"), new Error("down")] });
    const { lead } = await t.lead("Laura");
    expect((await t.service.tick()).failed).toHaveLength(1);
    expect(readState(await t.crm.getLead(lead.id)).sentAt).toBeUndefined();
    await t.service.tick();
    expect(t.alerts.sent.map((alert) => alert.title)).toEqual(["Reactivation could not be sent"]);
    expect((await t.service.tick()).sent).toHaveLength(0);
  });
});

describe("the message", () => {
  it("answers the past objection, without quoting the team's notes", async () => {
    const t = setup();
    const { lead } = await t.lead("Laura", 200);
    t.set(NOW - 150 * DAY);
    await t.crm.createNote({ target: { type: "lead", id: lead.id }, body: "Says it is too expensive. Margin on this one is bad.", authorId: "user_ana" });
    t.set(NOW);
    const [sent] = (await t.service.tick()).sent;
    expect(sent).toMatchObject({ objection: "price", writtenBy: "ai" });
    expect(sent?.message.body).toContain("we can go over options");
    expect(sent?.message.body).toContain("roof repair");
    expect(sent?.message.body).toContain("Reply STOP");
    expect(sent?.message.body).not.toContain("Margin");
  });

  it("writes in Spanish, and uses the approved template on WhatsApp", async () => {
    const t = setup({ config: { channels: ["whatsapp", "email"] } });
    await t.lead("Carlos", 100, { language: "es", phone: "+15125550101", tags: ["whatsapp_opt_in"] }, { service: "canaletas" });
    const [sent] = (await t.service.tick()).sent;
    expect(sent).toMatchObject({ channel: "whatsapp", writtenBy: "whatsapp_template" });
    expect(sent?.message.body).toContain("¿Sigues interesado en canaletas?");
    expect(sent?.message.template?.name).toBe("reactivation_es");
  });

  it("uses the template when AI is off, fails or writes something it must not", async () => {
    const bad = () => Promise.resolve({ body: "Hi! 50% discount only today" });
    const down = () => Promise.reject(new Error("down"));
    for (const [options, problem] of [[{ config: { ai: { enabled: false } } }, undefined], [{ ai: { draft: bad } }, "the draft mentions an amount"], [{ ai: { draft: down, classify: down } }, "the AI did not answer"]] as const) {
      const t = setup(options);
      await t.lead("Laura");
      const [sent] = (await t.service.tick()).sent;
      expect(sent).toMatchObject({ writtenBy: "template" });
      expect(sent?.aiProblem).toBe(problem);
      expect(sent?.message.body).not.toContain("50%");
    }
  });

  it("can be read before anything is sent", async () => {
    const t = setup();
    await t.lead("Laura");
    expect(await t.service.preview()).toHaveLength(1);
    expect(t.email.sent).toHaveLength(0);
  });
});

describe("replies and metrics", () => {
  it("puts the lead back to contacted, tells the salesperson and stops the follow-up", async () => {
    const t = setup();
    const { lead } = await t.lead("Laura", 100, {}, { status: "qualified" });
    await t.lead("Ben");
    await t.service.tick();
    t.set(NOW + DAY);
    const result = await t.service.recordReply(lead.id, { channel: "email", text: "Yes, still interested" });
    expect(result).toMatchObject({ reactivated: true, optOut: false });
    expect((await t.crm.getLead(lead.id)).status).toBe("contacted");
    expect(await t.crm.listTasks()).toMatchObject([{ id: result.taskId, title: "Cold lead answered: Laura", assigneeId: "user_ana" }]);
    expect(t.alerts.sent).toHaveLength(1);
    expect((await t.service.recordReply(lead.id, { channel: "email", text: "Hello?" })).reactivated).toBe(false);

    const followUpMail = new MockChannel("email");
    const followUp = new FollowUp({ crm: t.crm, ai: new MockAi(), channels: [followUpMail], config: { forgotten: { enabled: false } }, logger, now: () => new Date(NOW + 4 * DAY) });
    await followUp.tick();
    expect(followUpMail.sent.filter((message) => message.to === "laura@example.test")).toEqual([]);

    expect(await t.service.metrics()).toMatchObject({ sent: 2, replied: 1, optedOut: 0, responseRate: 0.5, byChannel: { email: { sent: 2, replied: 1 } } });
  });

  it("finds the reactivation when the reply arrives on another lead of the same person", async () => {
    const t = setup();
    const { lead, contact } = await t.lead("Laura");
    await t.service.tick();
    const other = await t.crm.createLead({ contactId: contact.id });
    expect((await t.service.recordReply(other.id, { channel: "email", text: "Yes please" })).reactivated).toBe(true);
    expect((await t.crm.getLead(lead.id)).status).toBe("contacted");
    expect(await t.service.metrics()).toMatchObject({ replied: 1 });
  });

  it("honors STOP and never writes to them again", async () => {
    const t = setup();
    const { lead, contact } = await t.lead("Laura");
    await t.service.tick();
    expect(await t.service.recordReply(lead.id, { channel: "email", text: "STOP" })).toEqual({ optOut: true, reactivated: false });
    expect((await t.crm.getContact(contact.id)).doNotContact).toBe(true);
    expect(await t.service.metrics()).toMatchObject({ sent: 1, replied: 0, optedOut: 1, responseRate: 0 });
    expect(await t.crm.listTasks()).toEqual([]);
  });

  it("records replies of leads it never wrote to, and does nothing else", async () => {
    const t = setup();
    const { lead } = await t.lead("Laura", 1);
    expect(await t.service.recordReply(lead.id, { channel: "email", text: "hi" })).toEqual({ optOut: false, reactivated: false });
  });
});

describe("config", () => {
  it("accepts the example and rejects nonsense", () => {
    expect(() => parseConfig(example)).not.toThrow();
    expect(() => parseConfig({ inactiveDays: 900 })).toThrow("Invalid cold-reactivation config");
  });
});
