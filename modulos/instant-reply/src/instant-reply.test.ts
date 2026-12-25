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
import { InstantReply, parseConfig, type InstantReplyOptions, type ReplyResult, type SentReply } from "./index.ts";

const silent = createLogger({ sink: () => undefined });
/** Monday 10:00 in Chicago. */
const OPEN = "2026-01-05T16:00:00Z";
/** Saturday. */
const CLOSED = "2026-01-10T16:00:00Z";

function setup(options: Partial<InstantReplyOptions> & { at?: string } = {}) {
  const { at = OPEN, ...rest } = options;
  let time = new Date(at).getTime();
  const now = () => new Date(time);
  const crm = new MockCrm({ now, logger: silent });
  const ai = new MockAi();
  const email = new MockChannel("email");
  const whatsapp = new MockChannel("whatsapp");
  const alertLog = new MockAlertChannel();
  const results: ReplyResult[] = [];
  const replies = new InstantReply({
    crm,
    ai,
    channels: [email, whatsapp],
    config: example,
    alerts: new Alerts({ channels: [alertLog], now }),
    logger: silent,
    now,
    retry: { sleep: async () => undefined },
    onResult: (result) => results.push(result),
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
  const notes = () => crm.snapshot().notes.map((note) => note.body);
  return { crm, ai, email, whatsapp, alertLog, replies, results, lead, notes, advance: (ms: number) => (time += ms) };
}

function sent(result: ReplyResult | undefined): SentReply {
  if (result?.status !== "sent") throw new Error(`Expected a sent reply, got ${JSON.stringify(result)}`);
  return result;
}

describe("replying to a new lead", () => {
  it("answers on lead.created, with name, service and a measured time", async () => {
    const t = setup();
    t.replies.start();
    const lead = await t.lead();
    await t.replies.onIdle();

    expect(t.email.sent).toMatchObject([{ to: "laura@example.test", idempotencyKey: `instant-reply:${lead.id}` }]);
    expect(t.email.sent[0]?.body).toContain("Hi Laura");
    expect(t.email.sent[0]?.body).toContain("Roof repair");
    expect(sent(t.results[0])).toMatchObject({ writtenBy: "ai", language: "en", afterHours: false, seconds: 0 });
    expect(t.notes()[0]).toMatch(/^Instant reply sent by email to laura@example.test in 0 s \(AI draft\)/);
    await expect(t.crm.getLead(lead.id)).resolves.toMatchObject({ customFields: { instant_reply: "sent" } });
  });

  it("measures the seconds since the lead was created", async () => {
    const t = setup();
    const lead = await t.lead();
    t.advance(90_000);
    expect(sent(await t.replies.reply(lead.id)).seconds).toBe(90);
    expect(t.notes()[0]).toContain("⚠ Slower than 60 s");
  });

  it("stops listening when asked", async () => {
    const t = setup();
    t.replies.start()();
    await t.lead();
    await t.replies.onIdle();
    expect(t.email.sent).toEqual([]);
  });

  it("writes in Spanish when the person wrote in Spanish, and remembers it", async () => {
    const t = setup();
    const lead = await t.lead({ firstName: "Carlos" }, { message: "Hola, necesito el precio de un techo", service: "Techo" });
    const result = sent(await t.replies.reply(lead.id));
    expect(result.language).toBe("es");
    expect(result.message.body).toContain("Hola Carlos");
    await expect(t.crm.getContact(lead.contactId)).resolves.toMatchObject({ language: "es" });
  });

  it("sends a different message out of hours, saying when the business opens", async () => {
    const t = setup({ at: CLOSED });
    const result = sent(await t.replies.reply((await t.lead()).id));
    expect(result.afterHours).toBe(true);
    expect(result.message.body).toMatch(/closed.*Monday.*9:00/);
    expect(result.message.body.match(/Monday/g)).toHaveLength(1);
  });

  it("the fixed out-of-hours template names the opening time once", async () => {
    const t = setup({ at: CLOSED, config: { ...example, ai: { enabled: false } } });
    const { body } = sent(await t.replies.reply((await t.lead()).id)).message;
    expect(body.match(/Monday/g)).toHaveLength(1);
  });
});

describe("WhatsApp", () => {
  const whatsappOnly = { email: undefined };

  it("starts the conversation with the approved template, never with AI text", async () => {
    const t = setup({ config: { ...example, whatsapp: { optInSources: ["web_form"] } } });
    const result = sent(await t.replies.reply((await t.lead(whatsappOnly)).id));
    expect(result).toMatchObject({ channel: "whatsapp", writtenBy: "whatsapp_template" });
    expect(result.message.template).toEqual({
      name: "lead_reply_en",
      language: "en",
      variables: ["Laura", "Acme Roofing", "Roof repair"],
    });
    expect(t.ai.usage().calls).toBe(0);
  });

  it("uses free AI text when the person wrote on WhatsApp first", async () => {
    const t = setup();
    const result = sent(await t.replies.reply((await t.lead(whatsappOnly, { source: "whatsapp" })).id));
    expect(result.writtenBy).toBe("ai");
    expect(result.message.template).toBeUndefined();
  });

  it("does not write to someone who did not opt in, and tells the salesperson", async () => {
    const t = setup();
    const lead = await t.lead(whatsappOnly);
    await expect(t.replies.reply(lead.id)).resolves.toMatchObject({ status: "skipped", reason: "no_channel" });
    expect(t.whatsapp.sent).toEqual([]);
    expect(t.alertLog.sent).toMatchObject([{ recipients: ["user_ana"] }]);
  });
});

describe("when the AI cannot be used", () => {
  it("uses the fixed template when AI is off", async () => {
    const t = setup({ config: { ...example, ai: { enabled: false } } });
    const result = sent(await t.replies.reply((await t.lead()).id));
    expect(result).toMatchObject({ writtenBy: "template" });
    expect(result.message.body).toContain("Hi Laura");
    expect(t.ai.usage().calls).toBe(0);
  });

  it("uses the template when the AI fails", async () => {
    const ai = new MockAi();
    vi.spyOn(ai, "draft").mockRejectedValue(new Error("model down"));
    const t = setup({ ai });
    const result = sent(await t.replies.reply((await t.lead()).id));
    expect(result).toMatchObject({ writtenBy: "template", aiProblem: "the AI did not answer" });
  });

  it("uses the template when the AI is too slow", async () => {
    const ai = new MockAi();
    vi.spyOn(ai, "draft").mockReturnValue(new Promise(() => undefined));
    const t = setup({ ai, config: { ...example, ai: { enabled: true, timeoutMs: 5 } } });
    expect(sent(await t.replies.reply((await t.lead()).id)).writtenBy).toBe("template");
  });

  it("does not send a draft that promises money", async () => {
    const ai = new MockAi();
    vi.spyOn(ai, "draft").mockResolvedValue({ body: "We give you a 50% discount!" });
    const t = setup({ ai });
    const result = sent(await t.replies.reply((await t.lead()).id));
    expect(result.message.body).not.toContain("50%");
    expect(result.aiProblem).toBe("the draft mentions an amount");
    expect(t.notes()[0]).toContain("AI not used");
  });
});

describe("safety rules", () => {
  it("does not repeat links typed in the form", async () => {
    const t = setup();
    const lead = await t.lead({ firstName: "http://spam.test" }, { service: "Free money at evil.com" });
    const body = sent(await t.replies.reply(lead.id)).message.body;
    expect(body).not.toMatch(/spam|evil/);
    expect(body).toContain("Hi there");
  });

  it("respects do-not-contact", async () => {
    const t = setup();
    const lead = await t.lead({ doNotContact: true });
    await expect(t.replies.reply(lead.id)).resolves.toMatchObject({ reason: "do_not_contact" });
    expect(t.email.sent).toEqual([]);
  });

  it("answers the same lead only once, even if the event arrives twice", async () => {
    const t = setup();
    const lead = await t.lead();
    const results = await Promise.all([t.replies.reply(lead.id), t.replies.reply(lead.id)]);
    expect(results.map((result) => result.status)).toEqual(["sent", "skipped"]);
    expect(t.email.sent).toHaveLength(1);
  });

  it("answers a person once when two of their leads arrive together, and nobody waits for them", async () => {
    const t = setup();
    t.replies.start();
    const [laura, marco] = await Promise.all([t.crm.createContact({ firstName: "Laura", email: "laura@example.test" }), t.crm.createContact({ firstName: "Marco", email: "marco@example.test" })]);
    let release = (): void => undefined;
    const held = new Promise<void>((resolve) => (release = resolve));
    const getContact = t.crm.getContact.bind(t.crm);
    t.crm.getContact = async (id) => {
      if (id === laura.id) await held;
      return getContact(id);
    };
    for (const { id } of [laura, laura, marco]) await t.crm.createLead({ contactId: id, source: "web_form", message: "How much is it?" });
    await vi.waitFor(() => expect(t.email.sent.map(({ to }) => to)).toEqual(["marco@example.test"]));
    release();
    await t.replies.onIdle();
    expect(t.email.sent.map(({ to }) => to)).toEqual(["marco@example.test", "laura@example.test"]);
  });

  it("does not answer the same person twice in a day", async () => {
    const t = setup();
    const first = await t.lead();
    await t.replies.reply(first.id);
    const second = await t.crm.createLead({ contactId: first.contactId, source: "web_form" });
    await expect(t.replies.reply(second.id)).resolves.toMatchObject({ reason: "cooldown" });
    t.advance(25 * 3_600_000);
    const third = await t.crm.createLead({ contactId: first.contactId, source: "web_form" });
    await expect(t.replies.reply(third.id)).resolves.toMatchObject({ status: "sent" });
  });

  it("ignores old, already handled and unwanted leads", async () => {
    const t = setup({ config: { ...example, rules: { sources: ["web_form"] } } });
    const old = await t.lead();
    t.advance(2 * 3_600_000);
    await expect(t.replies.reply(old.id)).resolves.toMatchObject({ reason: "too_old" });
    const handled = await t.lead({}, { status: "contacted" });
    await expect(t.replies.reply(handled.id)).resolves.toMatchObject({ reason: "not_new" });
    const imported = await t.lead({}, { source: "import" });
    await expect(t.replies.reply(imported.id)).resolves.toMatchObject({ reason: "source" });
  });
});

describe("failures", () => {
  it("retries a temporary error", async () => {
    const email = new MockChannel("email", { failures: [new HttpError(503)] });
    const t = setup({ channels: [email] });
    sent(await t.replies.reply((await t.lead()).id));
    expect(email.sent).toHaveLength(1);
  });

  it("alerts when nothing could be sent, and allows another try", async () => {
    const email = new MockChannel("email", { failures: [new HttpError(400, "bad address")] });
    const t = setup({ channels: [email] });
    const lead = await t.lead();
    await expect(t.replies.reply(lead.id)).resolves.toMatchObject({ status: "failed" });
    expect(t.alertLog.sent).toMatchObject([{ title: "Lead waiting for a reply" }]);
    expect(t.notes()[0]).toContain("bad address");
    await expect(t.replies.reply(lead.id)).resolves.toMatchObject({ status: "sent" });
  });

  it("returns a failure instead of throwing", async () => {
    const t = setup();
    await expect(t.replies.reply("lead_404")).resolves.toMatchObject({ status: "failed" });
  });

  it("never sends again when the CRM fails right after sending", async () => {
    const t = setup();
    const lead = await t.lead();
    vi.spyOn(t.crm, "createNote").mockRejectedValueOnce(new Error("CRM down"));
    await expect(t.replies.reply(lead.id)).resolves.toMatchObject({ status: "failed" });
    await expect(t.replies.reply(lead.id)).resolves.toMatchObject({ reason: "already_replied" });
    expect(t.email.sent).toHaveLength(1);
  });

  it("falls back to WhatsApp when email is refused", async () => {
    const email = new MockChannel("email", { failures: [new HttpError(400)] });
    const whatsapp = new MockChannel("whatsapp");
    const t = setup({ channels: [email, whatsapp], config: { ...example, whatsapp: { optInSources: ["web_form"] } } });
    expect(sent(await t.replies.reply((await t.lead()).id)).channel).toBe("whatsapp");
  });
});

describe("config", () => {
  it("accepts the example and an empty object", () => {
    expect(parseConfig(example).company).toBe("Acme Roofing");
    expect(parseConfig().channels).toEqual(["email", "whatsapp"]);
  });

  it("rejects typos", () => {
    expect(() => parseConfig({ compani: "x" })).toThrow("Invalid instant-reply config");
  });

  it("needs a channel for what the config asks", () => {
    expect(() => setup({ channels: [] })).toThrow("No channel given");
  });
});

describe("when the provider never confirms", () => {
  it("does not answer twice, and asks a person to contact the lead", async () => {
    const email = new MockChannel("email", { failures: [Object.assign(new Error("socket hang up"), { code: "ECONNRESET" })] });
    const t = setup({ channels: [email, new MockChannel("whatsapp")] });
    t.replies.start();
    const lead = await t.lead();
    await t.replies.onIdle();
    expect(email.sent).toEqual([]);
    expect(t.results).toMatchObject([{ status: "sent", leadId: lead.id }]);
    expect(t.notes().join()).toContain("email never confirmed it");
    expect(t.alertLog.sent).toHaveLength(1);
  });
});
