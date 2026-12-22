import { describe, expect, it } from "vitest";
import {
  Alerts,
  createLogger,
  MockAi,
  MockAlertChannel,
  MockChannel,
  MockCrm,
  type AiAdapter,
  type Classification,
} from "../../../src/core/index.ts";
import { Appointments } from "../../appointments/src/index.ts";
import { LeadCapture } from "../../lead-capture/src/index.ts";
import example from "../config.example.json" with { type: "json" };
import { WhatsAppBot, type BotResult, type IncomingMessage } from "./index.ts";

const PHONE = "15125550101";
/** Tuesday, 9:00 in Chicago. */
const START = "2026-01-13T15:00:00Z";

function setup(options: { config?: Record<string, unknown>; ai?: Partial<AiAdapter>; failures?: Error[]; start?: string } = {}) {
  let time = Date.parse(options.start ?? START);
  const now = () => new Date(time);
  const crm = new MockCrm({ now });
  const mock = new MockAi();
  const calls: { text: string; instructions?: string }[] = [];
  const ai: AiAdapter = {
    provider: "test",
    classify: (request) => {
      if (request.examples) calls.push(request);
      return (options.ai?.classify ?? mock.classify.bind(mock))(request);
    },
    extract: mock.extract.bind(mock),
    summarize: options.ai?.summarize ?? mock.summarize.bind(mock),
    draft: mock.draft.bind(mock),
    step: mock.step.bind(mock),
    usage: mock.usage.bind(mock),
  };
  const logger = createLogger({ sink: () => undefined });
  const whatsapp = new MockChannel("whatsapp", { failures: options.failures ?? [] });
  const alerts = new MockAlertChannel();
  const leads = new LeadCapture({ crm, ai, now, logger, config: { hotLead: { createTask: false } } });
  const appointments = new Appointments({ crm, ai, channels: [whatsapp], now, logger });
  const bot = new WhatsAppBot({
    crm, ai, leads, appointments, whatsapp, logger, now,
    alerts: new Alerts({ channels: [alerts] }),
    config: { ...example, ...options.config },
    retry: { attempts: 1 },
  });
  let id = 0;
  const send = (text: string | undefined, extra: Partial<IncomingMessage> = {}): Promise<BotResult> => {
    time += 60_000;
    id += 1;
    return bot.handleMessage({ id: `wamid.${id}`, from: PHONE, name: "Laura Smith", ...(text !== undefined && { text }), ...extra });
  };
  /** Several messages; gives back the last result. */
  const talk = async (...texts: string[]): Promise<BotResult> => {
    let result: BotResult = { status: "ignored" };
    for (const text of texts) result = await send(text);
    return result;
  };
  const wait = (hours: number) => void (time += hours * 3_600_000);
  const openTasks = () => crm.listTasks({ status: "open" });
  return { crm, bot, whatsapp, alerts, calls, appointments, send, talk, wait, openTasks, now };
}

/** Up to the offered times. */
const QUALIFIED = ["My roof is leaking", "12 Oak Street", "yes"];

describe("a whole conversation", () => {
  it("greets, understands, qualifies, offers times and books", async () => {
    const t = setup();
    const first = await t.send("Hello!");
    expect(first).toMatchObject({ status: "replied", state: "need" });
    expect(first.reply).toBe(
      "Hi Laura! I am the virtual assistant of Acme Roofing. I can answer questions and book a visit. To talk to a person, write PERSON.\n\nHow can we help you?",
    );
    // The need already says which service: it is not asked again.
    expect((await t.send("My roof is leaking")).reply).toBe("What is the address of the property?");
    expect((await t.send("12 Oak Street")).reply).toBe("Are you the owner?\n1. Yes\n2. No");
    const offer = await t.send("yes");
    expect(offer).toMatchObject({ state: "slot" });
    expect(offer.reply).toContain("1. Tuesday, January 13 at 1:00 PM\n2. Wednesday, January 14 at 9:00 AM");
    expect((await t.send("2")).reply).toBe("📅 Free roof inspection\nWednesday, January 14 at 9:00 AM\nShall I book it? Reply YES or NO.");
    expect(await t.crm.listAppointments()).toEqual([]);
    const booked = await t.send("Yes, please");
    expect(booked).toMatchObject({ status: "replied", state: "booked" });

    const [appointment] = await t.crm.listAppointments();
    expect(appointment).toMatchObject({ id: booked.appointmentId, title: "Free roof inspection", startsAt: "2026-01-14T15:00:00.000Z", endsAt: "2026-01-14T16:00:00.000Z" });
    const [lead] = await t.crm.listLeads();
    expect(lead).toMatchObject({ source: "whatsapp", status: "qualified", service: "Roof repair", message: "My roof is leaking" });
    expect(appointment?.ownerId).toBe(lead?.ownerId);
    const notes = await t.crm.listNotes({ type: "lead", id: lead?.id ?? "" });
    expect(notes.map((note) => note.body)).toContain("WhatsApp bot · Answers\nservice: Roof repair\naddress: 12 Oak Street\nowner: Owner");
    expect(notes.at(-1)?.body).toBe(`WhatsApp bot · Reply\n${booked.reply}`);
    expect(await t.openTasks()).toEqual([]);
    expect(t.whatsapp.sent).toHaveLength(6);
    expect(t.whatsapp.sent[0]).toMatchObject({ to: "+15125550101", idempotencyKey: "whatsapp-bot:wamid.1" });
  });

  it("works in Spanish, asks the name when WhatsApp has none, and a street name does not change the language", async () => {
    const t = setup();
    expect((await t.send("Hola, buenas tardes", { name: "🔥🔥" })).reply).toContain("¡Hola! Soy el asistente virtual de Acme Roofing.");
    await t.send("tengo una gotera", { name: "🔥🔥" });
    expect((await t.send("12 Oak Street in the city", { name: "🔥🔥" })).reply).toContain("¿Eres el dueño");
    expect((await t.send("sí", { name: "🔥🔥" })).reply).toBe("¿Cómo te llamas?");
    expect((await t.send("Me llamo Carlos Méndez")).reply).toContain("Estos horarios están libres:\n1. martes, 13 de enero, 1:00 p.m.");
    expect((await t.crm.listContacts())[0]).toMatchObject({ firstName: "Carlos", lastName: "Méndez" });
    await t.send("mejor el jueves por la mañana");
    expect((await t.send("la segunda")).reply).toContain("jueves, 15 de enero, 10:00 a.m.\n");
    expect((await t.send("sí, agéndala")).state).toBe("booked");
  });

  it("does the same with AI off, and never calls it", async () => {
    const t = setup({ config: { ai: { enabled: false } } });
    expect((await t.talk("Hi, how much is a repair? My roof is leaking", "12 Oak Street", "yes", "thursday at 10", "ok")).state).toBe("booked");
    expect(t.calls).toEqual([]);
  });

  it("uses the open lead of someone who came from the website", async () => {
    const t = setup();
    const contact = await t.crm.createContact({ firstName: "Laura", phone: "+15125550101", ownerId: "user_carla" });
    const lead = await t.crm.createLead({ contactId: contact.id, source: "web", ownerId: "user_carla", message: "New roof please" });
    await t.talk(...QUALIFIED, "1", "yes");
    expect((await t.crm.listLeads()).map((item) => item.id)).toEqual([lead.id]);
    expect((await t.crm.listAppointments())[0]).toMatchObject({ contactId: contact.id, ownerId: "user_carla" });
    expect((await t.crm.getLead(lead.id)).message).toBe("New roof please");
  });
});

describe("answers", () => {
  it("sends the configured answer word for word, and goes back to what it was asking", async () => {
    const t = setup();
    await t.send("My roof is leaking");
    expect((await t.send("Do you give a warranty?")).reply).toBe("Repairs have a 2-year warranty and new roofs 10 years.\n\nWhat is the address of the property?");
  });

  it("answers two questions in one message", async () => {
    const { reply } = await setup().send("How much is it? Do you give a warranty?");
    expect(reply).toContain("The inspection visit is free.");
    expect(reply).toContain("2-year warranty");
    expect(reply).toContain("Would you like to book a visit?");
  });

  it("answers in the only language it has", async () => {
    const t = setup({ config: { faq: [{ id: "parking", examples: ["estacionamiento"], answer: { en: "Yes, behind the shop." } }] } });
    expect((await t.send("Hola, ¿tienen estacionamiento?")).reply).toContain("Yes, behind the shop.");
  });

  it("does not talk about anything else", async () => {
    const t = setup();
    await t.send("Hello");
    expect((await t.send("Tell me a joke")).reply).toBe("I can only help with Acme Roofing.\n\nHow can we help you?");
    expect(await t.send("Write a poem about cats")).toMatchObject({ status: "handed_over", reason: "not_understood" });
  });

  it("never says what the AI writes", async () => {
    const label = "faq:invented" as never;
    const t = setup({ ai: { classify: () => Promise.resolve({ label, confidence: 1, reason: "Everything is 90% off!" }) } });
    const { reply } = await t.send("My roof is leaking");
    expect(reply).toContain("What is the address");
    expect(reply).not.toContain("90%");
  });
});

describe("a person takes over", () => {
  it("when they ask, whatever the AI thinks, and the bot goes silent until the task is closed", async () => {
    const wrong = <L extends string>(request: { labels: readonly L[] }): Promise<Classification<L>> => Promise.resolve({ label: request.labels[0]!, confidence: 1, reason: "" });
    const t = setup({ ai: { classify: wrong } });
    const result = await t.send("PERSON");
    expect(result).toMatchObject({ status: "handed_over", reason: "asked", state: "human", reply: "A person from our team will answer you here." });
    const [task] = await t.openTasks();
    const [lead] = await t.crm.listLeads();
    expect(task).toMatchObject({ id: result.taskId, title: "Answer on WhatsApp: Laura Smith", priority: "urgent", assigneeId: lead?.ownerId });
    expect(task?.description).toContain("Phone: +15125550101");
    expect(t.alerts.sent).toMatchObject([{ level: "warning", recipients: [lead?.ownerId] }]);

    expect(await t.send("Are you there?")).toMatchObject({ status: "waiting", taskId: task?.id });
    expect(t.whatsapp.sent).toHaveLength(1);
    await t.crm.updateTask(task?.id ?? "", { status: "done" });
    expect(await t.send("My gutters are broken")).toMatchObject({ status: "replied", state: "question" });
  });

  it.each([
    ["Can someone call me?", "asked"],
    ["I want a refund", "sensitive"],
    ["This is ridiculous, nobody answers the phone", "upset"],
    ["Do you also paint houses?", "unknown_question"],
    ["Necesito hablar con una persona", "asked"],
    ["Qué pésimo servicio", "upset"],
  ])("%s → %s", async (text, reason) => {
    const t = setup();
    await t.send("hi");
    expect(await t.send(text)).toMatchObject({ status: "handed_over", reason });
  });

  it("when it does not understand twice in a row, not twice in total", async () => {
    const t = setup();
    expect(await t.send("asdf")).toMatchObject({ status: "replied" });
    expect(await t.send("My roof is leaking")).toMatchObject({ state: "question" });
    await t.talk("12 Oak Street");
    expect((await t.send("purple")).reply).toBe("Please reply with one of these.\n\nAre you the owner?\n1. Yes\n2. No");
    expect(await t.send("banana")).toMatchObject({ status: "handed_over", reason: "not_understood" });
  });

  it("when the AI is not sure enough", async () => {
    const t = setup({ ai: { classify: (request) => Promise.resolve({ label: request.labels.find((label) => label === "cancel") ?? request.labels[0]!, confidence: 0.2, reason: "" }) } });
    expect((await t.send("hmm")).reply).toContain("Sorry, I did not get that.");
    expect(await t.send("hmm")).toMatchObject({ reason: "not_understood" });
  });

  it("when what they need may not be a fit: nobody is rejected", async () => {
    const t = setup();
    const result = await t.talk("I want an appointment", "4");
    expect(result).toMatchObject({ status: "handed_over", reason: "not_a_fit" });
    expect((await t.crm.listLeads())[0]?.status).toBe("contacted");
  });

  it("outside business hours says when, and the task is due after opening", async () => {
    const t = setup({ start: "2026-01-17T02:00:00Z" });
    const { reply } = await t.send("I want to talk to a person");
    expect(reply).toContain("when we open (Monday");
    expect((await t.openTasks())[0]?.dueAt).toBe("2026-01-19T15:30:00.000Z");
  });

  it("summarizes a long chat without contact data for the AI, and works if the summary fails", async () => {
    const seen: string[] = [];
    const summarize = (request: { text: string }) => {
      seen.push(request.text);
      return Promise.resolve("Leak on Oak Street, they own the house.");
    };
    const t = setup({ ai: { summarize } });
    await t.talk(...QUALIFIED, "My email is laura@example.test and my cell 512 555 0199", "person");
    expect((await t.openTasks())[0]?.description).toContain("AI summary: Leak on Oak Street");
    expect(seen.join()).toContain("[email]");
    expect(seen.join() + t.calls.map((call) => call.text).join()).not.toMatch(/laura@|555 0199/);

    const broken = setup({ ai: { summarize: () => Promise.reject(new Error("down")) } });
    await broken.talk(...QUALIFIED, "person");
    expect((await broken.openTasks())[0]?.description).toContain("- person");
  });
});

describe("appointments", () => {
  it("takes the first time when any is fine, and asks which one after a bare yes", async () => {
    const t = setup();
    await t.talk(...QUALIFIED);
    expect((await t.send("ok")).reply).toContain("Please reply with one of these.");
    expect((await t.send("Any time works")).reply).toContain("Tuesday, January 13 at 1:00 PM\nShall I book it?");
    expect((await t.send("no")).reply).not.toContain("January 13 at 1:00 PM");
  });

  it("a reply that was sent is not sent again because its note failed", async () => {
    const t = setup();
    const create = t.crm.createNote.bind(t.crm);
    t.crm.createNote = (input) => (input.body.includes("Reply\n") && input.body.startsWith("WhatsApp bot") ? Promise.reject(new Error("CRM down")) : create(input));
    expect(await t.send("hi")).toMatchObject({ status: "replied" });
  });

  it("does not book the same hour twice", async () => {
    const t = setup();
    const ownerless = { ...example, questions: [] };
    const other = { from: "15125550102", name: "Ben Lee" };
    const both = setup({ config: ownerless });
    // Same salesperson for both.
    for (const user of ["user_ben", "user_carla"]) both.crm.listUsers = async () => (await t.crm.listUsers({ active: true })).filter((item) => item.id !== user && item.id === "user_ana");
    await both.send("My roof is leaking");
    await both.send("My roof is leaking", other);
    await both.send("1");
    await both.send("1", other);
    const [first, second] = await Promise.all([both.send("yes"), both.send("yes", other)]);
    expect(first.state).toBe("booked");
    expect(second).toMatchObject({ state: "slot" });
    expect(second.reply).toContain("Sorry, that time was just taken.");
    expect(await both.crm.listAppointments()).toHaveLength(1);
  });

  it("forgets the move when the appointment is cancelled halfway", async () => {
    const t = setup();
    await t.talk(...QUALIFIED, "2", "yes", "change", "cancel", "yes", "My roof is leaking", "12 Oak Street", "yes", "1");
    expect((await t.send("yes")).reply).toContain("✅ Booked");
  });

  it("forgets the move when somebody else cancels the appointment", async () => {
    const t = setup();
    await t.talk(...QUALIFIED, "2", "yes", "change");
    const [appointment] = await t.crm.listAppointments();
    await t.crm.updateAppointment(appointment!.id, { status: "cancelled" });
    await t.talk("1");
    expect((await t.send("yes")).reply).toContain("✅ Booked");
  });

  it("moves and cancels its own appointment, and can book again", async () => {
    const t = setup();
    await t.talk(...QUALIFIED, "1", "yes");
    expect((await t.send("When is my appointment?")).reply).toContain("Tuesday, January 13 at 1:00 PM");
    expect((await t.send("Can I change it to Friday at 3?")).reply).toContain("Friday, January 16 at 3:00 PM");
    expect((await t.send("yes")).reply).toBe("✅ Moved: Free roof inspection\nFriday, January 16 at 3:00 PM");
    expect(await t.crm.listAppointments()).toMatchObject([{ startsAt: "2026-01-16T21:00:00.000Z", status: "scheduled" }]);

    expect((await t.send("Sorry, could it be Thursday at 11 instead?")).reply).toContain("Thursday, January 15 at 11:00 AM");
    expect((await t.send("better leave it on friday at 3")).reply).toContain("Friday, January 16 at 3:00 PM");
    await t.send("yes");

    await t.send("CANCEL");
    expect((await t.send("no")).reply).toContain("nothing changes");
    expect((await t.talk("cancel", "yes")).reply).toContain("Cancelled.");
    expect(await t.crm.listAppointments()).toMatchObject([{ status: "cancelled" }]);

    // The very same hour again.
    await t.talk("I need a new roof", "12 Oak Street", "yes", "friday at 3", "yes");
    expect((await t.crm.listAppointments()).map((item) => item.status)).toEqual(["cancelled", "scheduled"]);
  });

  it("leaves appointments made elsewhere to a person", async () => {
    const t = setup();
    const contact = await t.crm.createContact({ firstName: "Laura", phone: "+15125550101" });
    await t.crm.createAppointment({ contactId: contact.id, title: "Call", startsAt: "2026-01-15T16:00:00Z", endsAt: "2026-01-15T17:00:00Z" });
    expect((await t.send("I want to book a visit")).reply).toContain("You have Call: Thursday, January 15");
    expect(await t.send("cancel my appointment")).toMatchObject({ status: "handed_over", reason: "other_appointment" });
    expect((await t.crm.listAppointments())[0]?.status).toBe("scheduled");
  });

  it("hands over when there is nothing free, or the booking fails", async () => {
    const full = setup({ config: { businessHours: { ...example.businessHours, days: [0], holidays: ["2026-01-18", "2026-01-25"] } } });
    expect(await full.talk(...QUALIFIED)).toMatchObject({ reason: "no_free_times" });

    const t = setup();
    await t.talk(...QUALIFIED, "1");
    t.crm.createAppointment = () => Promise.reject(new Error("CRM down"));
    expect(await t.send("yes")).toMatchObject({ status: "handed_over", reason: "booking_failed" });
    expect((await t.openTasks())[0]?.description).toContain("Book it by hand");
  });

  it("the reminder of the appointments module reaches them on WhatsApp", async () => {
    const t = setup();
    await t.talk(...QUALIFIED, "friday at 10", "yes");
    t.wait(2 * 24 + 1);
    expect((await t.appointments.tick()).reminders).toMatchObject([{ channel: "whatsapp", hoursBefore: 24 }]);
  });
});

describe("bad days", () => {
  it("answers each message once, even when the lead is closed", async () => {
    const t = setup();
    await t.send("hi");
    const again = { id: "wamid.1", from: PHONE, text: "hi" };
    expect(await t.bot.handleMessage(again)).toMatchObject({ status: "repeated" });
    const [lead] = await t.crm.listLeads();
    await t.crm.updateLead(lead?.id ?? "", { status: "converted" });
    expect(await t.bot.handleMessage(again)).toMatchObject({ status: "repeated" });
    expect(t.whatsapp.sent).toHaveLength(1);
    // A new message after that is a new request.
    await t.send("I need gutters");
    expect(await t.crm.listLeads()).toHaveLength(2);
  });

  it("a message that failed halfway can be delivered again without booking twice", async () => {
    const t = setup();
    await t.talk(...QUALIFIED, "1");
    const update = t.crm.updateLead.bind(t.crm);
    t.crm.updateLead = (id, changes) => (JSON.stringify(changes).includes("booked") ? Promise.reject(new Error("CRM down")) : update(id, changes));
    const message = { id: "wamid.yes", from: PHONE, text: "yes" };
    await expect(t.bot.handleMessage(message)).rejects.toThrow("CRM down");
    t.crm.updateLead = update;
    expect((await t.bot.handleMessage(message)).reply).toContain("You have Free roof inspection: Tuesday, January 13 at 1:00 PM");
    expect(await t.crm.listAppointments()).toHaveLength(1);
    // It is still the bot's: it can move it.
    expect((await t.talk("change", "1", "yes")).reply).toContain("✅ Moved");
    expect(await t.crm.listAppointments()).toHaveLength(1);
  });

  it("STOP means silence, also later", async () => {
    const t = setup();
    await t.send("hi");
    expect(await t.send("STOP")).toMatchObject({ status: "opted_out" });
    expect((await t.crm.listContacts())[0]?.doNotContact).toBe(true);
    expect(await t.send("how much is it?")).toMatchObject({ status: "handed_over", reason: "do_not_contact" });
    expect(t.whatsapp.sent).toHaveLength(1);
  });

  it("does not answer outside the 24-hour window", async () => {
    const t = setup();
    expect(await t.send("My roof is leaking", { at: new Date("2026-01-11T10:00:00Z") })).toMatchObject({ status: "handed_over", reason: "late_message" });
    expect(t.whatsapp.sent).toEqual([]);
    expect((await t.openTasks())[0]?.description).toContain("arrived late");
  });

  it("falls back to fixed phrases when the AI fails", async () => {
    const t = setup({ ai: { classify: () => Promise.reject(new Error("down")) } });
    expect((await t.send("How much does it cost?")).reply).toContain("The inspection visit is free.");
    expect((await t.talk("My roof is leaking", "12 Oak Street", "yes", "1", "yes")).state).toBe("booked");
  });

  it("gives the reply to a person when WhatsApp refuses it", async () => {
    const t = setup({ failures: [new Error("blocked")] });
    const result = await t.send("hi");
    expect(result).toMatchObject({ status: "handed_over", reason: "not_sent", state: "human" });
    expect(result.reply).toBeUndefined();
    expect((await t.openTasks())[0]?.description).toContain("The reply that was not sent:\nHi Laura!");
  });

  it("asks for text when it gets an audio", async () => {
    const t = setup();
    await t.send("hi");
    expect((await t.send(undefined)).reply).toBe("I can only read text messages for now.\n\nHow can we help you?");
  });

  it("stops a loop with another bot", async () => {
    const t = setup({ config: { maxRepliesPerDay: 3 } });
    await t.talk("how much is it?", "how much is it?", "how much is it?");
    expect(await t.send("how much is it?")).toMatchObject({ status: "handed_over", reason: "too_many_messages" });
    expect(t.whatsapp.sent).toHaveLength(3);
  });

  it("starts again if someone breaks its field in the CRM", async () => {
    const t = setup();
    await t.send("My roof is leaking");
    const [lead] = await t.crm.listLeads();
    await t.crm.updateLead(lead?.id ?? "", { customFields: { whatsapp_bot: "{oops" } });
    expect(await t.send("My roof is leaking")).toMatchObject({ status: "replied", state: "question" });
  });

  it("ignores a message without a usable phone", async () => {
    const t = setup();
    expect(await t.send("hi", { from: "123" })).toEqual({ status: "ignored" });
    expect(await t.crm.listContacts()).toEqual([]);
  });
});

describe("customers who stop answering", () => {
  it("get one task, which is closed if they come back", async () => {
    const t = setup();
    await t.talk(...QUALIFIED);
    expect(await t.bot.tick()).toEqual({ quiet: [], failed: [] });
    t.wait(3);
    const { quiet } = await t.bot.tick();
    expect(quiet).toHaveLength(1);
    expect((await t.openTasks())[0]).toMatchObject({ title: "Stopped answering on WhatsApp: Laura Smith", priority: "normal" });
    expect((await t.bot.tick()).quiet).toEqual([]);
    expect(t.whatsapp.sent).toHaveLength(3);

    expect((await t.talk("tomorrow at 10", "yes")).state).toBe("booked");
    expect(await t.openTasks()).toEqual([]);
    t.wait(10);
    expect((await t.bot.tick()).quiet).toEqual([]);
  });
});

describe("webhook", () => {
  it("answers each message of a delivery, and one failing does not stop the rest", async () => {
    const t = setup();
    const create = t.crm.createContact.bind(t.crm);
    t.crm.createContact = (input) => (input.phone === "+15125550102" ? Promise.reject(new Error("CRM down")) : create(input));
    const message = (from: string, id: string) => ({ from, id, timestamp: "1768316400", type: "text", text: { body: "hi" } });
    const results = await t.bot.handleWebhook({
      object: "whatsapp_business_account",
      entry: [{ id: "1", changes: [{ field: "messages", value: { messages: [message("15125550102", "a"), message("15125550103", "b")] } }] }],
    });
    expect(results).toMatchObject([{ messageId: "a", error: new Error("CRM down") }, { messageId: "b", result: { status: "replied" } }]);
  });

  it("needs a WhatsApp channel", () => {
    const { crm, appointments } = setup();
    const ai = new MockAi();
    const leads = new LeadCapture({ crm, ai });
    expect(() => new WhatsAppBot({ crm, ai, leads, appointments, whatsapp: new MockChannel("email") })).toThrow("WhatsApp channel");
  });
});
