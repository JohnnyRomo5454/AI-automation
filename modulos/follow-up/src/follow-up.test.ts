import { describe, expect, it, vi } from "vitest";
import {
  Alerts,
  createLogger,
  HttpError,
  MockAi,
  MockAlertChannel,
  MockChannel,
  MockCrm,
  type CreateContact,
  type CreateLead,
} from "../../../src/core/index.ts";
import example from "../config.example.json" with { type: "json" };
import { FollowUp, parseConfig, type FollowUpOptions } from "./index.ts";

const silent = createLogger({ sink: () => undefined });
const HOUR = 3_600_000;
/** Monday 10:00 in Chicago. */
const MONDAY = "2026-01-05T16:00:00Z";

function setup(options: Partial<FollowUpOptions> & { at?: string } = {}) {
  const { at = MONDAY, ...rest } = options;
  let time = new Date(at).getTime();
  const now = () => new Date(time);
  const crm = new MockCrm({ now, logger: silent });
  const ai = new MockAi();
  const email = new MockChannel("email");
  const whatsapp = new MockChannel("whatsapp");
  const alertLog = new MockAlertChannel();
  const followUp = new FollowUp({
    crm,
    ai,
    channels: [email, whatsapp],
    alerts: new Alerts({ channels: [alertLog], now }),
    config: example,
    logger: silent,
    now,
    retry: { sleep: async () => undefined },
    ...rest,
  });

  async function lead(contact: Partial<CreateContact> = {}, input: Partial<CreateLead> = {}) {
    const person = await crm.createContact({
      firstName: "Laura",
      email: "laura@example.test",
      phone: "+15125550101",
      ...contact,
    });
    return crm.createLead({ contactId: person.id, source: "web_form", service: "Roof repair", ownerId: "user_ana", ...input });
  }
  /** Moves the clock to `hours` after the start. */
  const goTo = (hours: number) => {
    time = new Date(at).getTime() + hours * HOUR;
  };
  /** Moves the clock and runs. */
  async function tickAt(hours: number) {
    goTo(hours);
    return followUp.tick();
  }
  const notes = () => crm.snapshot().notes.map((note) => note.body);
  return { crm, ai, email, whatsapp, alertLog, followUp, lead, goTo, tickAt, notes, now };
}

const noAlerts = { ...example, forgotten: { enabled: false } };

describe("sequences", () => {
  it("sends on day 1, 3 and 7, then finishes", async () => {
    const t = setup({ config: noAlerts });
    const lead = await t.lead();
    expect((await t.tickAt(1)).sent).toEqual([]);
    expect((await t.tickAt(24)).sent).toMatchObject([{ leadId: lead.id, step: 1, steps: 3, writtenBy: "ai" }]);
    expect((await t.tickAt(25)).sent).toEqual([]);
    expect((await t.tickAt(72)).sent).toMatchObject([{ step: 2 }]);
    expect((await t.tickAt(7 * 24)).sent).toMatchObject([{ step: 3 }]);
    expect((await t.tickAt(8 * 24)).stopped).toEqual([{ leadId: lead.id, reason: "finished" }]);
    expect((await t.tickAt(9 * 24)).stopped).toEqual([]);
    expect(t.email.sent).toHaveLength(3);
    expect(t.email.sent.map((message) => message.subject)).toEqual([
      "Following up on Roof repair",
      "Any questions about Roof repair?",
      "Should I close your request?",
    ]);
    expect(t.notes().filter((note) => note.startsWith("Follow-up"))).toHaveLength(3);
  });

  it("personalizes with what the person said, and adds the opt-out line", async () => {
    const t = setup({ config: noAlerts });
    await t.lead({}, { message: "My roof leaks over the kitchen. Thanks." });
    await t.tickAt(24);
    const body = t.email.sent[0]?.body ?? "";
    expect(body).toContain('You told us: "My roof leaks over the kitchen."');
    expect(body).toContain("Reply STOP");
  });

  it("never puts the team's internal notes in a customer message", async () => {
    const ai = new MockAi();
    const draft = vi.spyOn(ai, "draft");
    const t = setup({ ai, config: noAlerts });
    const lead = await t.lead({}, { message: "Need a quote" });
    await t.crm.createNote({ target: { type: "lead", id: lead.id }, body: "Cheap client, slow payer", authorId: "user_ana" });
    await t.tickAt(24);
    expect(JSON.stringify(draft.mock.calls)).not.toContain("Cheap client");
    expect(t.email.sent[0]?.body).not.toContain("Cheap client");
  });

  it("stops when the lead replies", async () => {
    const t = setup({ config: noAlerts });
    const lead = await t.lead();
    await t.tickAt(24);
    await t.followUp.recordReply(lead.id, { channel: "email", text: "Yes, call me" });
    expect((await t.tickAt(72)).stopped).toEqual([{ leadId: lead.id, reason: "replied" }]);
    expect((await t.tickAt(7 * 24)).sent).toEqual([]);
    expect(t.email.sent).toHaveLength(1);
  });

  it("starts the sequence of the new status when the status changes", async () => {
    const t = setup({ config: noAlerts });
    const lead = await t.lead();
    await t.tickAt(24);
    await t.crm.updateLead(lead.id, { status: "contacted" });
    const change = await t.tickAt(25);
    expect(change.stopped).toEqual([{ leadId: lead.id, reason: "status_changed" }]);
    expect(change.sent).toEqual([]);
    expect((await t.tickAt(24 + 49)).sent).toMatchObject([{ step: 1, steps: 2 }]);
  });

  it("quotes the last reply in the next status", async () => {
    const t = setup({ config: noAlerts });
    const lead = await t.lead({}, { message: "Original question" });
    await t.tickAt(1);
    await t.followUp.recordReply(lead.id, { channel: "email", text: "Next week works better for me." });
    t.goTo(1.5);
    await t.crm.updateLead(lead.id, { status: "contacted" });
    await t.tickAt(2);
    await t.tickAt(2 + 48);
    expect(t.email.sent[0]?.body).toContain("Next week works better");
  });

  it("stops for do-not-contact and after an opt-out", async () => {
    const t = setup({ config: noAlerts });
    const lead = await t.lead();
    await t.followUp.recordReply(lead.id, { channel: "email", text: "STOP" });
    await t.crm.updateLead(lead.id, { status: "contacted" });
    expect((await t.tickAt(48)).stopped).toEqual([{ leadId: lead.id, reason: "do_not_contact" }]);
    expect(t.email.sent).toEqual([]);
  });

  it("has no sequence for a converted lead", async () => {
    const t = setup({ config: noAlerts });
    await t.lead({}, { status: "converted" });
    expect((await t.tickAt(72)).sent).toEqual([]);
  });

  it("waits for business hours", async () => {
    // Friday 17:00 in Chicago: day 1 falls on Saturday.
    const t = setup({ at: "2026-01-09T23:00:00Z", config: noAlerts });
    await t.lead();
    await t.tickAt(0);
    expect((await t.tickAt(24)).sent).toEqual([]);
    expect((await t.tickAt(64)).sent).toMatchObject([{ step: 1 }]);
  });

  it("does not flood a lead that was already old when the module was installed", async () => {
    const t = setup({ config: noAlerts });
    await t.lead();
    const late = await t.tickAt(30 * 24);
    expect(late.sent).toEqual([]);
    expect(late.skipped).toMatchObject([{ reason: "too_late" }]);
    expect((await t.tickAt(30 * 24 + 1)).sent).toEqual([]);
    expect(t.email.sent).toEqual([]);
  });

  it("sends only the newest step when two are overdue", async () => {
    const t = setup({ config: noAlerts });
    await t.lead();
    await t.tickAt(0);
    expect((await t.tickAt(72)).sent).toMatchObject([{ step: 2 }]);
    expect(t.email.sent).toHaveLength(1);
  });

  it("pauses while there is an appointment booked", async () => {
    const t = setup({ config: noAlerts });
    const lead = await t.lead();
    await t.crm.createAppointment({
      contactId: lead.contactId,
      title: "Visit",
      startsAt: "2026-01-09T16:00:00Z",
      endsAt: "2026-01-09T17:00:00Z",
    });
    const report = await t.tickAt(24);
    expect(report.sent).toEqual([]);
    expect(report.skipped).toMatchObject([{ reason: "appointment" }]);
  });

  it("uses an approved WhatsApp template when there is opt-in", async () => {
    const t = setup({ config: { ...noAlerts, whatsapp: { optInSources: ["web_form"] } } });
    await t.lead({ email: undefined });
    expect((await t.tickAt(24)).sent).toMatchObject([
      { channel: "whatsapp", writtenBy: "whatsapp_template", message: { template: { name: "follow_up_en" } } },
    ]);
  });

  it("reports a lead that cannot be reached, without using up the step", async () => {
    const t = setup({ config: noAlerts });
    await t.lead({ email: undefined });
    expect((await t.tickAt(24)).skipped).toMatchObject([{ reason: "no_channel" }]);
    expect((await t.tickAt(25)).skipped).toMatchObject([{ reason: "no_channel" }]);
  });

  it("writes in Spanish to a Spanish speaker", async () => {
    const t = setup({ config: noAlerts });
    await t.lead({ firstName: "Carlos", language: "es" });
    await t.tickAt(24);
    expect(t.email.sent[0]?.body).toContain("Hola Carlos");
    expect(t.email.sent[0]?.body).toContain("Responde BAJA");
  });

  it("does not send twice when two runs overlap", async () => {
    const t = setup({ config: noAlerts });
    await t.lead();
    await t.tickAt(24);
    t.email.sent.length = 0;
    await t.tickAt(71);
    await Promise.all([t.tickAt(72), t.followUp.tick()]);
    expect(t.email.sent).toHaveLength(1);
  });
});

describe("a reply in the middle of a run", () => {
  it("is recorded at once and holds the message back", async () => {
    const ai = new MockAi();
    const t = setup({ ai, config: noAlerts });
    await t.lead();
    const second = await t.lead({ email: "ben@example.test", phone: "+15125550102" });
    const draft = ai.draft.bind(ai);
    // While the first message is being written, the second lead answers.
    vi.spyOn(ai, "draft").mockImplementationOnce(async (request) => {
      await t.followUp.recordReply(second.id, { channel: "email", text: "I already booked" });
      return draft(request);
    });
    const report = await t.tickAt(24);
    expect(report.sent).toHaveLength(1);
    expect(report.stopped).toEqual([{ leadId: second.id, reason: "replied" }]);
    expect(t.email.sent.map((message) => message.to)).toEqual(["laura@example.test"]);
  });

  it("holds back the message being written for that same lead", async () => {
    const ai = new MockAi();
    const t = setup({ ai, config: noAlerts });
    const lead = await t.lead();
    const draft = ai.draft.bind(ai);
    vi.spyOn(ai, "draft").mockImplementationOnce(async (request) => {
      await t.followUp.recordReply(lead.id, { channel: "email", text: "STOP" });
      return draft(request);
    });
    const report = await t.tickAt(24);
    expect(report).toMatchObject({ sent: [], failed: [], stopped: [{ reason: "do_not_contact" }] });
    expect(t.email.sent).toEqual([]);
  });
});

describe("AI and failures", () => {
  it("uses the fixed template when AI is off", async () => {
    const t = setup({ config: { ...noAlerts, ai: { enabled: false } } });
    await t.lead();
    expect((await t.tickAt(24)).sent).toMatchObject([{ writtenBy: "template" }]);
    expect(t.ai.usage().calls).toBe(0);
  });

  it("uses the template when the AI fails or breaks a rule", async () => {
    const ai = new MockAi();
    vi.spyOn(ai, "draft")
      .mockRejectedValueOnce(new Error("down"))
      .mockResolvedValueOnce({ body: "Only today: 20% off" });
    const t = setup({ ai, config: noAlerts });
    await t.lead();
    expect((await t.tickAt(24)).sent).toMatchObject([{ writtenBy: "template", aiProblem: "the AI did not answer" }]);
    expect((await t.tickAt(72)).sent).toMatchObject([{ aiProblem: "the draft mentions an amount" }]);
    expect(t.email.sent.map((message) => message.body).join()).not.toContain("20%");
  });

  it("tries a failed step again, and gives up with an alert after three tries", async () => {
    const bad = () => new HttpError(400, "bad address");
    const email = new MockChannel("email", { failures: [bad(), bad(), bad()] });
    const t = setup({ channels: [email], config: { ...example, forgotten: { idleHours: 1000 } } });
    const lead = await t.lead();
    for (const hour of [24, 25, 26]) expect((await t.tickAt(hour)).failed).toHaveLength(1);
    expect(t.alertLog.sent).toMatchObject([{ title: "Follow-up could not be sent", recipients: ["user_ana"] }]);
    expect(t.notes().at(-1)).toContain("after 3 tries");
    expect((await t.tickAt(27)).failed).toEqual([]);
    expect((await t.tickAt(72)).sent).toMatchObject([{ leadId: lead.id, step: 2 }]);
  });

  it("keeps going when one lead fails", async () => {
    const t = setup({ config: noAlerts });
    const broken = await t.lead();
    await t.lead({ email: "ben@example.test", phone: "+15125550102" });
    const getContact = t.crm.getContact.bind(t.crm);
    vi.spyOn(t.crm, "getContact").mockImplementation(async (id) => {
      if (id === broken.contactId) throw new Error("CRM hiccup");
      return getContact(id);
    });
    const report = await t.tickAt(24);
    expect(report.failed).toMatchObject([{ leadId: broken.id }]);
    expect(report.sent).toHaveLength(1);
  });
});

describe("forgotten leads", () => {
  it("alerts the salesperson and the manager, once", async () => {
    const t = setup();
    const lead = await t.lead({ lastName: "Smith" });
    expect((await t.tickAt(3)).alerts).toEqual([]);
    expect((await t.tickAt(4)).alerts).toEqual([
      { leadId: lead.id, idleHours: 4, awaitingAnswer: false, recipients: ["user_ana", "user_maria"] },
    ]);
    expect((await t.tickAt(5)).alerts).toEqual([]);
    expect(t.alertLog.sent).toMatchObject([{ level: "warning", title: "Forgotten lead: Laura Smith" }]);
  });

  it("is quiet when a person did something", async () => {
    const t = setup();
    const lead = await t.lead();
    await t.tickAt(3);
    await t.crm.createNote({ target: { type: "lead", id: lead.id }, body: "Called, left a message", authorId: "user_ana" });
    expect((await t.tickAt(5)).alerts).toEqual([]);
    expect((await t.tickAt(7)).alerts).toHaveLength(1);
  });

  it("does not count its own automatic messages as activity", async () => {
    const t = setup();
    const lead = await t.lead();
    await t.crm.createNote({ target: { type: "lead", id: lead.id }, body: "Instant reply sent" });
    expect((await t.tickAt(4)).alerts).toHaveLength(1);
  });

  it("is urgent when the lead answered and nobody did", async () => {
    const t = setup();
    const lead = await t.lead();
    await t.tickAt(1);
    await t.followUp.recordReply(lead.id, { channel: "email", text: "When can you come?" });
    expect((await t.tickAt(6)).alerts).toMatchObject([{ awaitingAnswer: true, idleHours: 5 }]);
    expect(t.alertLog.sent[0]).toMatchObject({ level: "critical" });
  });

  it("alerts again after a new idle period", async () => {
    const t = setup();
    const lead = await t.lead();
    await t.tickAt(4);
    await t.followUp.recordReply(lead.id, { channel: "email", text: "Hello?" });
    expect((await t.tickAt(28)).alerts).toMatchObject([{ awaitingAnswer: true }]);
  });

  it("waits for business hours and ignores very old leads", async () => {
    // Friday 17:00 in Chicago.
    const t = setup({ at: "2026-01-09T23:00:00Z" });
    await t.lead();
    expect((await t.tickAt(5)).alerts).toEqual([]);
    expect((await t.tickAt(64)).alerts).toHaveLength(1);
    const old = setup();
    await old.lead();
    expect((await old.tickAt(31 * 24)).alerts).toEqual([]);
  });

  it("tries again if the alert could not be delivered", async () => {
    const channel = new MockAlertChannel();
    vi.spyOn(channel, "send").mockRejectedValueOnce(new Error("Slack down"));
    const t = setup({ alerts: new Alerts({ channels: [channel] }) });
    await t.lead();
    expect((await t.tickAt(4)).alerts).toEqual([]);
    expect((await t.tickAt(5)).alerts).toHaveLength(1);
  });
});

describe("config", () => {
  it("accepts the example and an empty object", () => {
    expect(parseConfig(example).sequences.new).toEqual([1, 3, 7]);
    expect(parseConfig().sequences).toEqual({ new: [1, 3, 7], contacted: [2, 5] });
  });

  it("rejects days out of order and typos", () => {
    expect(() => parseConfig({ sequences: { new: [3, 1] } })).toThrow("Days must go up");
    expect(() => parseConfig({ sequence: {} })).toThrow("Invalid follow-up config");
  });

  it("needs somewhere to send alerts", () => {
    expect(() => setup({ alerts: undefined })).toThrow("alerts option");
  });
});

describe("when the provider never confirms", () => {
  const lost = () => Object.assign(new Error("socket hang up"), { code: "ECONNRESET" });

  it("does not write again, here or on the other channel, and leaves it in the notes", async () => {
    const email = new MockChannel("email", { failures: [lost()] });
    const whatsapp = new MockChannel("whatsapp");
    const t = setup({ config: noAlerts, channels: [email, whatsapp] });
    await t.lead({ tags: [example.whatsapp.optInTag] });
    expect((await t.tickAt(24)).sent).toMatchObject([{ step: 1, channel: "email" }]);
    expect((await t.tickAt(25)).sent).toEqual([]);
    expect(email.sent).toEqual([]);
    expect(whatsapp.sent).toEqual([]);
    expect(t.notes().join()).toContain("email never confirmed it");
    expect((await t.tickAt(72)).sent).toMatchObject([{ step: 2 }]);
  });
});
