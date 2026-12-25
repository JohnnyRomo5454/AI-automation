/** The runner of a client: settings, webhooks, schedule, real channels with simulated answers, and its own code. */
import { createHmac } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import example from "../clients/example/client.json" with { type: "json" };
import extensions from "../clients/example/extensions.ts";
import {
  assembleClient,
  createClientFolder,
  EmailAlerts,
  isDue,
  leftFromExample,
  MemoryJobStore,
  MODULE_NAMES,
  ok,
  readClientFolder,
  ResendEmail,
  Scheduler,
  starterConfig,
  TestModeChannel,
  WhatsAppCloud,
  type AssembleOptions,
  type ClientApp,
  type ModuleName,
} from "../src/client/index.ts";
import { createLogger, deliver, HttpError, MockAi, MockAlertChannel, MockChannel, MockCrm } from "../src/core/index.ts";

const logger = createLogger({ sink: () => undefined });
const TOKEN = "a-long-random-token-for-tests";
const APP_SECRET = "app-secret-for-tests";
/** Monday, 10:00 in Chicago. */
const MONDAY = "2026-01-12T16:00:00Z";
const HOURS = { timezone: "America/Chicago" };

const open: ClientApp[] = [];
const folders: string[] = [];
const temporary = (): string => {
  const path = mkdtempSync(join(tmpdir(), "client-"));
  folders.push(path);
  return path;
};
afterEach(async () => {
  await Promise.all(open.splice(0).map((app) => app.stop()));
  for (const path of folders.splice(0)) rmSync(path, { recursive: true, force: true });
});

function setup(modules: Partial<Record<ModuleName, object>>, more: Record<string, unknown> = {}, options: Partial<AssembleOptions> = {}) {
  let time = Date.parse(MONDAY);
  const now = () => new Date(time);
  const crm = new MockCrm({ now, logger });
  const [email, whatsapp, alerts] = [new MockChannel("email"), new MockChannel("whatsapp"), new MockAlertChannel()];
  const app = assembleClient({
    config: { company: "Acme Roofing", businessHours: HOURS, channels: ["email", "whatsapp"], modules, ...more },
    env: { HOOK_TOKEN: TOKEN, WHATSAPP_APP_SECRET: APP_SECRET, WHATSAPP_VERIFY_TOKEN: "verify-me" },
    logger,
    now,
    retry: { sleep: () => Promise.resolve() },
    ...options,
    extensions: { ...options.extensions, adapters: () => ({ crm, ai: new MockAi(), email, whatsapp, alerts: [alerts] }) },
  });
  open.push(app);
  const start = async () => {
    const { port } = await app.start(0);
    const url = `http://127.0.0.1:${port}`;
    const post = (path: string, body: unknown, headers: Record<string, string> = { "x-hook-token": TOKEN }) =>
      fetch(url + path, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: typeof body === "string" ? body : JSON.stringify(body) });
    /** A WhatsApp message, signed as Meta does. */
    const write = (text: string, from = "15125550101", id = `wamid.${Math.random()}`) => {
      const body = JSON.stringify({ entry: [{ changes: [{ value: { contacts: [{ wa_id: from, profile: { name: "Laura" } }], messages: [{ id, from, type: "text", text: { body: text } }] } }] }] });
      return post("/hooks/whatsapp", body, { "x-hub-signature-256": `sha256=${createHmac("sha256", APP_SECRET).update(body).digest("hex")}` });
    };
    return { url, post, write };
  };
  return { app, crm, email, whatsapp, alerts, start, goTo: (iso: string) => void (time = Date.parse(iso)) };
}

describe("the settings of a client", () => {
  it("turn on the 15 modules at once with the examples", () => {
    const modules = Object.fromEntries(MODULE_NAMES.map((name) => [name, { config: starterConfig(name) }])) as Record<ModuleName, { config: Record<string, unknown> }>;
    modules["instant-reply"].config.rules = { sources: ["web_form"] };
    const { app } = setup(modules, { startDate: "2026-01-01" });
    expect(Object.keys(app.modules)).toHaveLength(15);
    expect(app.jobs.map(({ name }) => name)).toContain("collections");
  });

  it("reach every module, and the option of a module wins", async () => {
    const t = setup({ "instant-reply": {}, "lead-capture": {}, appointments: { config: { company: "Acme Visits" } } }, { language: "es", company: "Techos Acme" });
    const contact = await t.crm.createContact({ firstName: "Ana", email: "ana@example.test" });
    await t.crm.createLead({ contactId: contact.id, source: "web_form", message: "x" });
    await t.app.modules.instantReply?.onIdle();
    expect(t.email.sent[0]?.body).toContain("Techos Acme");
    expect(t.email.sent[0]?.body).toMatch(/Hola|Gracias/);
  });

  it("tell every problem at once, by its name", () => {
    const wrong = () =>
      assembleClient({
        config: { company: "Acme", businessHours: HOURS, channels: ["email", "whatsapp"], modules: { "deal-to-invoice": {}, "whatsapp-ai-bot": {}, "follow-up": { config: { sequences: 3 } } } },
        env: { CRM_PROVIDER: "hubspot" },
        logger,
      });
    // Without a CRM nothing else can be checked.
    expect(wrong).toThrow("HUBSPOT_ACCESS_TOKEN");
    const rest = () => assembleClient({ config: { company: "Acme", businessHours: HOURS, channels: ["email", "whatsapp"], modules: { "deal-to-invoice": {}, "whatsapp-ai-bot": {}, "follow-up": { config: { sequences: 3 } } } }, env: {}, logger });
    for (const text of ["RESEND_API_KEY", "WHATSAPP_ACCESS_TOKEN", "HOOK_TOKEN", "startDate", "whatsapp-ai-bot: it needs lead-capture", "Invalid follow-up config"]) expect(rest).toThrow(text);
  });

  it.each([
    [{ modules: {} }, "at least one module"],
    [{ modules: { nothing: {} } }, "client.json is not valid"],
    [{ company: "" }, "company"],
    [{ businessHours: { timezone: "Mars/Olympus" } }, "Unknown time zone"],
    [{ extra: 1 }, "extra"],
  ])("refuse %o", (more, text) => {
    expect(() => setup({ "lead-capture": {} }, more)).toThrow(text);
  });

  it("do not let two modules answer the same WhatsApp lead", () => {
    expect(() => setup({ "lead-capture": {}, appointments: {}, "whatsapp-ai-bot": {}, "instant-reply": {} })).toThrow("rules.sources");
  });
});

describe("the webhooks", () => {
  it("save a form and answer the person, once", async () => {
    const t = setup({ "lead-capture": {}, "instant-reply": {} });
    const { post } = await t.start();
    const form = { name: "Laura Smith", email: "laura@example.test", message: "My roof is leaking", submission_id: "f1" };
    expect(await (await post("/hooks/forms", form)).json()).toMatchObject({ status: "created" });
    expect(await (await post("/hooks/forms", form)).json()).toMatchObject({ status: "repeated" });
    await t.app.modules.instantReply?.onIdle();
    expect(t.email.sent).toHaveLength(1);
  });

  it("refuse who does not prove to be who they say", async () => {
    const { url, post, write } = await setup({ "lead-capture": {} }).start();
    expect((await post("/hooks/forms", {}, {})).status).toBe(401);
    expect((await post("/hooks/forms", {}, { authorization: "Bearer wrong" })).status).toBe(401);
    expect((await post("/hooks/whatsapp", "{}", { "x-hub-signature-256": "sha256=00" })).status).toBe(401);
    expect((await post("/hooks/whatsapp", "{}")).status).toBe(401);
    expect((await fetch(`${url}/status`)).status).toBe(401);
    expect((await fetch(`${url}/hooks/whatsapp?hub.mode=subscribe&hub.verify_token=no&hub.challenge=1`)).status).toBe(401);
    expect(await (await fetch(`${url}/hooks/whatsapp?hub.mode=subscribe&hub.verify_token=verify-me&hub.challenge=1234`)).text()).toBe("1234");
    expect((await write("Hello")).status).toBe(200);
  });

  it("explain a wrong request, and never what failed inside", async () => {
    const t = setup({ "payment-verification": {}, "deal-to-invoice": {} }, { startDate: "2026-01-01" });
    const { url, post } = await t.start();
    expect((await post("/hooks/payments", "not json")).status).toBe(400);
    expect(await (await post("/hooks/payments/decision", { dealId: "x" })).json()).toMatchObject({ fields: ["by", "approved"] });
    expect((await post("/hooks/crm", { event: "deal.won", id: "nope" })).status).toBe(404);
    expect((await fetch(`${url}/hooks/payments`, { headers: { "x-hook-token": TOKEN } })).status).toBe(405);
    expect((await post("/other", {})).status).toBe(404);
    t.crm.getDeal = () => Promise.reject(new Error("secret detail"));
    const failed = await post("/hooks/crm", { event: "deal.won", id: "deal_1" });
    expect(failed.status).toBe(500);
    expect(await failed.text()).not.toContain("secret");
  });

  it("refuse a body that is too large", async () => {
    const { post } = await setup({ "lead-capture": {} }).start();
    const answer = await post("/hooks/forms", JSON.stringify({ message: "x".repeat(13 * 1024 * 1024) })).catch(() => undefined);
    // The connection may close before the answer is read.
    expect(answer?.status ?? 413).toBe(413);
  });

  it("read little from who has not proved anything yet", async () => {
    const { post } = await setup({ "lead-capture": {} }).start();
    const big = JSON.stringify({ message: "x".repeat(2 * 1024 * 1024) });
    const answer = await post("/hooks/whatsapp", big, { "x-hub-signature-256": "sha256=00" }).catch(() => undefined);
    expect(answer?.status ?? 413).toBe(413);
    // With the token, the picture of a receipt fits.
    expect((await post("/hooks/forms", big)).status).toBe(200);
  });
});

describe("what people write back", () => {
  it("goes to the lead, and stops the follow-ups", async () => {
    const t = setup({ "follow-up": {} });
    const { post, write } = await t.start();
    const contact = await t.crm.createContact({ firstName: "Laura", email: "laura@example.test", phone: "+15125550101" });
    const lead = await t.crm.createLead({ contactId: contact.id, source: "web_form" });
    expect(await (await post("/hooks/replies", { channel: "email", email: "laura@example.test", text: "Yes, call me", id: "m1" })).json()).toEqual({ handledBy: "lead" });
    expect(await (await post("/hooks/replies", { channel: "email", email: "laura@example.test", text: "Yes, call me", id: "m1" })).json()).toEqual({ handledBy: "repeated" });
    expect(await (await write("STOP")).json()).toEqual({ handled: ["lead"] });
    expect(await t.crm.listNotes({ type: "lead", id: lead.id })).toHaveLength(2);
    expect((await t.crm.getContact(contact.id)).doNotContact).toBe(true);
  });

  it("goes to the review request when that is what they answer", async () => {
    const t = setup({ "google-reviews": { config: { reviewLink: "https://reviews.example.test/x" } }, "lead-capture": {}, appointments: {}, "whatsapp-ai-bot": {} });
    const { write } = await t.start();
    await t.crm.createContact({ firstName: "Laura", phone: "+15125550101", customFields: { review_stage: "asked" } });
    expect(await (await write("5")).json()).toEqual({ handled: ["google-reviews"] });
    expect(await (await write("Do you fix gutters?")).json()).toEqual({ handled: ["whatsapp-ai-bot"] });
  });

  it("is the hours of the day when a worker writes, and they get the question", async () => {
    const t = setup({ "staff-hours": { config: { employees: [{ id: "diego", name: "Diego", rate: 18, phone: "+15125550141" }] } }, "lead-capture": {} });
    const { write } = await t.start();
    expect(await (await write("8 hours", "15125550141")).json()).toEqual({ handled: ["staff-hours"] });
    expect(t.whatsapp.sent).toMatchObject([{ to: "+15125550141" }]);
    expect(await (await write("Hi, how much is a repair?", "15125550199")).json()).toEqual({ handled: ["lead-capture"] });
  });

  it("is tried again when the CRM fails, and not lost", async () => {
    const t = setup({ "follow-up": {} });
    const { write } = await t.start();
    const contact = await t.crm.createContact({ firstName: "Laura", phone: "+15125550101" });
    await t.crm.createLead({ contactId: contact.id, source: "web_form" });
    const list = t.crm.listContacts.bind(t.crm);
    t.crm.listContacts = () => Promise.reject(new Error("down"));
    expect((await write("Hello", "15125550101", "wamid.same")).status).toBe(500);
    t.crm.listContacts = list;
    expect(await (await write("Hello", "15125550101", "wamid.same")).json()).toEqual({ handled: ["lead"] });
  });

  it("is not lost when it arrives again while the first one is running, and that one fails", async () => {
    const t = setup({ "follow-up": {} });
    const { write } = await t.start();
    const contact = await t.crm.createContact({ firstName: "Laura", phone: "+15125550101" });
    const lead = await t.crm.createLead({ contactId: contact.id, source: "web_form" });
    const list = t.crm.listContacts.bind(t.crm);
    let calls = 0;
    let fail = (): void => undefined;
    t.crm.listContacts = () => new Promise((_, reject) => (calls++, (fail = () => reject(new Error("down")))));
    const first = write("Hello", "15125550101", "wamid.slow");
    await vi.waitFor(() => expect(calls).toBe(1));
    // Meta did not wait for the answer. A 200 here would be the end of the message.
    const again = write("Hello", "15125550101", "wamid.slow");
    await new Promise((resolve) => setTimeout(resolve, 30));
    fail();
    expect((await first).status).toBe(500);
    expect((await again).status).toBe(500);
    expect(calls).toBe(1);
    t.crm.listContacts = list;
    expect(await (await write("Hello", "15125550101", "wamid.slow")).json()).toEqual({ handled: ["lead"] });
    expect(await t.crm.listNotes({ type: "lead", id: lead.id })).toHaveLength(1);
  });
});

describe("the schedule", () => {
  const at = (iso: string) => new Date(iso);
  it.each([
    [{ everyMinutes: 30 }, undefined, MONDAY, true],
    [{ everyMinutes: 30 }, "2026-01-12T15:45:00Z", MONDAY, false],
    [{ everyMinutes: 30 }, "2026-01-12T15:30:00Z", MONDAY, true],
    [{ at: "08:00", days: [1] }, undefined, "2026-01-12T13:59:00Z", false], // 07:59 in Chicago.
    [{ at: "08:00", days: [1] }, undefined, "2026-01-12T14:00:00Z", true],
    [{ at: "08:00", days: [1] }, "2026-01-12T14:00:00Z", MONDAY, false],
    [{ at: "08:00", days: [1] }, "2026-01-05T14:00:00Z", "2026-01-12T20:00:00Z", true], // It was down in the morning.
    [{ at: "08:00", days: [1] }, undefined, "2026-01-13T14:00:00Z", false],
    [{ at: "00:00" }, "2026-01-12T05:59:00Z", "2026-01-12T06:00:00Z", true], // Midnight in Chicago.
  ])("%o, last %s, at %s: %s", (schedule, last, now, due) => {
    expect(isDue(schedule, last === undefined ? undefined : at(last), at(now), "America/Chicago")).toBe(due);
  });

  it("never runs a job twice at the same time, and survives a restart", async () => {
    let time = Date.parse(MONDAY);
    let runs = 0;
    let finish = (): void => undefined;
    const store = new MemoryJobStore();
    const make = () =>
      new Scheduler({ timezone: "America/Chicago", store, logger, now: () => new Date(time), jobs: [{ name: "slow", schedule: { everyMinutes: 1 }, run: () => new Promise<void>((resolve) => { runs++; finish = resolve; }) }] });
    const first = make();
    await first.runDue();
    time += 5 * 60_000;
    await first.runDue();
    expect(runs).toBe(1);
    finish();
    await first.onIdle();
    await first.runDue();
    expect(runs).toBe(2);
    finish();
    await make().runDue();
    expect(runs).toBe(2);
  });

  it("tells once that a job fails, and keeps the others running", async () => {
    let time = Date.parse(MONDAY);
    let good = 0;
    const told: string[] = [];
    const scheduler = new Scheduler({
      timezone: "America/Chicago", logger, now: () => new Date(time), onFailure: (name) => void told.push(name),
      jobs: [
        { name: "bad", schedule: { everyMinutes: 1 }, run: () => Promise.reject(new Error("no")) },
        { name: "good", schedule: { everyMinutes: 1 }, run: async () => void good++ },
      ],
    });
    for (let minute = 0; minute < 3; minute++) {
      await scheduler.runDue();
      await scheduler.onIdle();
      time += 60_000;
    }
    expect(told).toEqual(["bad"]);
    expect(good).toBe(3);
    expect(scheduler.status()).toMatchObject([{ name: "bad", failed: true }, { name: "good", failed: false }]);
  });

  it("finds a sale that was won by hand in the CRM", async () => {
    const t = setup({ "deal-to-invoice": {} }, { startDate: "2026-01-01" }, { dataDir: temporary() });
    const contact = await t.crm.createContact({ firstName: "Laura", email: "laura@example.test" });
    const deal = await t.crm.createDeal({ title: "Roof", contactId: contact.id, amount: 100, currency: "USD", stageId: "stage_won" });
    await t.app.scheduler.runDue();
    await t.app.scheduler.onIdle();
    expect((await t.crm.getDeal(deal.id)).customFields.invoice_number).toBe("INV-1001");
  });
});

describe("the channels", () => {
  const recorder = (status: number, answer: unknown) => {
    const calls: { url: string; headers: Record<string, string>; body: Record<string, unknown> }[] = [];
    const send = (async (url: string, init: RequestInit) => {
      calls.push({ url, headers: init.headers as Record<string, string>, body: JSON.parse(init.body as string) as Record<string, unknown> });
      return new Response(JSON.stringify(answer), { status });
    }) as typeof fetch;
    return { calls, send };
  };

  it("send an email with its document and its key", async () => {
    const { calls, send } = recorder(200, { id: "e1" });
    const email = new ResendEmail({ apiKey: "k", from: "hello@acme.test", company: 'Acme "Roofing" <x>', replyTo: "team@acme.test", fetch: send });
    await expect(email.send({ to: "laura@example.test", subject: "Hi", body: "Text", idempotencyKey: "a:1", attachments: [{ filename: "a.pdf", contentType: "application/pdf", content: Buffer.from("pdf") }] })).resolves.toEqual({ id: "e1" });
    expect(calls[0]).toMatchObject({
      url: "https://api.resend.com/emails",
      headers: { authorization: "Bearer k", "idempotency-key": "a:1" },
      body: { from: "Acme Roofing x <hello@acme.test>", to: ["laura@example.test"], reply_to: "team@acme.test", attachments: [{ filename: "a.pdf", content: "cGRm" }] },
    });
  });

  it("send a WhatsApp text, and a template with its variables", async () => {
    const { calls, send } = recorder(200, { messages: [{ id: "w1" }] });
    const whatsapp = new WhatsAppCloud({ accessToken: "t", phoneNumberId: "99", fetch: send });
    await whatsapp.send({ to: "+15125550101", body: "Hi" });
    await whatsapp.send({ to: "+15125550101", body: "Hi Laura", template: { name: "hello", language: "en", variables: ["Laura"] } });
    expect(calls[0]).toMatchObject({ url: "https://graph.facebook.com/v27.0/99/messages", body: { type: "text", text: { body: "Hi" } } });
    expect(calls[1]?.body).toMatchObject({ type: "template", template: { name: "hello", language: { code: "en" }, components: [{ type: "body", parameters: [{ type: "text", text: "Laura" }] }] } });
  });

  it("wait when WhatsApp asks to go slower, and never repeat what the provider said", async () => {
    const { send } = recorder(400, { error: { code: 130429, message: "about +15125550101" } });
    const error = await new WhatsAppCloud({ accessToken: "t", phoneNumberId: "9", fetch: send }).send({ to: "+15125550101", body: "x" }).catch((reason: unknown) => reason);
    expect(error).toBeInstanceOf(HttpError);
    expect(error).toMatchObject({ status: 429 });
    expect(String(error)).not.toContain("555");
  });

  it("do not send again when the provider does not answer", async () => {
    let calls = 0;
    const send = (async () => {
      calls++;
      throw new DOMException("The operation timed out", "TimeoutError");
    }) as unknown as typeof fetch;
    const crm = new MockCrm({ logger });
    const contact = await crm.createContact({ firstName: "Laura", email: "laura@example.test" });
    const { delivered } = await deliver({ channels: [new ResendEmail({ apiKey: "k", from: "a@acme.test", company: "Acme", fetch: send })], contact, compose: () => Promise.resolve({ body: "x" }), retry: { sleep: () => Promise.resolve() } });
    expect(delivered?.unconfirmed).toBe(true);
    expect(calls).toBe(1);
  });

  it("in test mode reach only the team", async () => {
    const inner = new MockChannel("email");
    await new TestModeChannel(inner, "me@acme.test").send({ to: "laura@example.test", subject: "Hi", body: "Text" });
    expect(inner.sent).toMatchObject([{ to: "me@acme.test", subject: "[TEST] Hi", body: "[TEST, for laura@example.test]\n\nText" }]);
    await expect(new TestModeChannel(new MockChannel("whatsapp"), undefined).send({ to: "+15125550101", body: "x" })).rejects.toThrow("testMode has no whatsapp");
    const t = setup({ "lead-capture": {}, "instant-reply": {} }, { testMode: { email: "me@acme.test" }, channels: ["email"] });
    const { post } = await t.start();
    await post("/hooks/forms", { name: "Laura", email: "laura@example.test", message: "Hi" });
    await t.app.modules.instantReply?.onIdle();
    expect(t.email.sent.map(({ to }) => to)).toEqual(["me@acme.test"]);
  });

  it("tell each person of an alert by their email in the CRM", async () => {
    const [email, crm] = [new MockChannel("email"), new MockCrm({ logger })];
    const alerts = new EmailAlerts(email, crm, ["owner@acme.test"]);
    const base = { level: "warning" as const, title: "T", message: "M", at: MONDAY };
    await alerts.send({ ...base, recipients: ["user_ana"] });
    await alerts.send(base);
    expect(email.sent.map(({ to }) => to)).toEqual([(await crm.getUser("user_ana")).email, "owner@acme.test"]);
  });
});

describe("the code of one client", () => {
  it("adds its rule, its webhook and its job without touching a module", async () => {
    const t = setup({ "lead-capture": {} }, {}, { extensions });
    const { post } = await t.start();
    await post("/hooks/forms", { name: "Laura", email: "laura@example.test", message: "Hail broke my roof" });
    expect(t.crm.snapshot().tasks.map(({ title }) => title)).toContain("Storm damage: call within the hour");
    const contact = await t.crm.createContact({ firstName: "Mike" });
    const deal = await t.crm.createDeal({ title: "Roof", contactId: contact.id, amount: 1, currency: "USD" });
    expect((await post("/hooks/acme/materials", { dealId: deal.id, items: ["Shingles"] })).status).toBe(200);
    expect((await t.crm.listNotes({ type: "deal", id: deal.id }))[0]?.body).toBe("Materials arrived: Shingles");
    expect(t.app.jobs.map(({ name }) => name)).toContain("acme:visits-without-phone");
  });

  it("cannot take the address of a module by mistake", () => {
    const hook = { method: "POST" as const, path: "/hooks/forms", about: "", auth: "token" as const, run: () => Promise.resolve(ok()) };
    expect(() => setup({ "lead-capture": {} }, {}, { extensions: { extend: () => ({ hooks: [hook] }) } })).toThrow("Two webhooks");
  });
});

describe("a new client", () => {
  it("is created from the examples, starts, and says what is still invented", async () => {
    const clients = temporary();
    const path = createClientFolder("blue-sky", ["lead-capture", "deal-to-invoice"], clients);
    expect(() => createClientFolder("blue-sky", ["lead-capture"], clients)).toThrow("already exists");
    expect(readFileSync(join(path, ".env"), "utf8")).toContain("HOOK_TOKEN=");
    rmSync(join(path, "extensions.ts")); // It imports the runner by its place in the repository.
    const { config } = await readClientFolder("blue-sky", clients);
    expect(leftFromExample(config)).toEqual(expect.arrayContaining(["company", "alertEmails.0", "testMode.email"]));
    const { modules, startDate } = config as { modules: Partial<Record<ModuleName, object>>; startDate: string };
    expect(Object.keys(setup(modules, { startDate }).app.modules)).toEqual(["leadCapture", "invoices"]);
  });

  it.each(["../x", "A b", "", "x/y"])("cannot be called %o", (name) => {
    const clients = temporary();
    expect(() => createClientFolder(name, ["lead-capture"], clients)).toThrow("cannot be the name");
    expect(existsSync(join(clients, "x"))).toBe(false);
  });

  it("refuses a module that does not exist", () => {
    expect(() => createClientFolder("blue", ["leads"], temporary())).toThrow('There is no module "leads"');
  });

  it("has an example whose settings are valid", () => {
    const { modules, ...shared } = example;
    expect(Object.keys(setup(modules, shared, { extensions }).app.modules)).toHaveLength(6);
  });
});

describe("with many leads", () => {
  /** Counts what the modules ask the CRM. */
  const counted = (crm: MockCrm) => {
    const calls = { total: 0, notes: 0 };
    const spy = new Proxy(crm, {
      get(target, name) {
        const value: unknown = Reflect.get(target, name);
        if (typeof value !== "function") return value;
        return (...args: unknown[]): unknown => {
          calls.total++;
          if (name === "listNotes") calls.notes++;
          return (value as (...given: unknown[]) => unknown).apply(target, args);
        };
      },
    });
    return { spy, calls };
  };

  it("asks the CRM for lists, and not lead by lead", async () => {
    let time = Date.parse(MONDAY);
    const now = () => new Date(time);
    const crm = new MockCrm({ now, logger });
    for (let index = 0; index < 300; index++) {
      const contact = await crm.createContact({ firstName: `P${index}`, email: `p${index}@example.test` });
      await crm.createLead({ contactId: contact.id, source: "web_form", ownerId: "user_ana" });
    }
    const { spy, calls } = counted(crm);
    const app = assembleClient({
      config: { company: "Acme", businessHours: HOURS, modules: { "follow-up": {}, "cold-reactivation": {}, "weekly-report": {} } },
      env: { HOOK_TOKEN: TOKEN }, logger, now,
      extensions: { adapters: () => ({ crm: spy, ai: new MockAi(), email: new MockChannel("email"), alerts: [new MockAlertChannel()] }) },
    });
    open.push(app);
    // The first run writes the state of each lead.
    await app.modules.followUp?.tick();
    for (const run of [() => app.modules.followUp?.tick(), () => app.modules.coldReactivation?.tick(), () => app.modules.weeklyReport?.build()]) {
      calls.total = 0;
      time += 30 * 60_000;
      await run();
      expect(calls.total).toBeLessThan(15);
    }
    // Past the hours that make a lead forgotten, their notes are read. In the next run, they are not read again.
    time += 5 * 60 * 60_000;
    await app.modules.followUp?.tick();
    expect(calls.notes).toBeGreaterThan(300);
    calls.notes = 0;
    time += 30 * 60_000;
    await app.modules.followUp?.tick();
    expect(calls.notes).toBe(0);
  });

  it("answers a worker without reading the notes of every job again", async () => {
    const crm = new MockCrm({ now: () => new Date(MONDAY), logger });
    const contact = await crm.createContact({ firstName: "Laura" });
    for (let index = 0; index < 60; index++) await crm.createDeal({ title: index === 0 ? "Main St" : `Job ${index} Oak`, contactId: contact.id, amount: 1, currency: "USD", stageId: "stage_won" });
    const { spy, calls } = counted(crm);
    const { app } = setup({ "lead-capture": {} });
    await app.stop();
    const { StaffHours } = await import("../modulos/staff-hours/src/index.ts");
    const hours = new StaffHours({ crm: spy, ai: new MockAi(), now: () => new Date(MONDAY), logger, config: { employees: [{ id: "d", name: "Diego", rate: 18, phone: "+15125550141" }] } });
    expect(await hours.handleMessage({ from: "+15125550141", text: "8h Main St" })).toMatchObject({ status: "confirm" });
    calls.notes = 0;
    expect(await hours.handleMessage({ from: "+15125550141", text: "yes" })).toMatchObject({ status: "saved" });
    expect(calls.notes).toBe(0);
    expect(await hours.entries()).toMatchObject([{ hours: 8, status: "confirmed" }]);
  });
});
