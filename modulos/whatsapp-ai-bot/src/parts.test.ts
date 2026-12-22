import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { MockCrm } from "../../../src/core/index.ts";
import example from "../config.example.json" with { type: "json" };
import { parseConfig } from "./config.ts";
import { choiceIn, freeSlots, matchesWish, spread, wishIn } from "./slots.ts";
import { asksForPerson, decisionIn, isGreeting, mentions, optionIn } from "./understand.ts";
import { readWhatsAppWebhook, verifyWhatsAppSignature, whatsAppPhone } from "./webhook.ts";

const ZONE = "America/Chicago";
/** Tuesday. */
const NOW = new Date("2026-01-13T15:00:00Z");

describe("config", () => {
  it("works empty and with the example", () => {
    expect(parseConfig({}).faq).toEqual([]);
    expect(parseConfig(example).questions).toHaveLength(3);
  });

  it.each([
    [{ fak: [] }, "fak"],
    [{ faq: [{ id: "a", examples: ["x y"], answer: {} }] }, "at least one language"],
    [{ faq: [1, 2].map(() => ({ id: "a", examples: ["x y"], answer: { en: "A" } })) }, "same id"],
    [{ texts: { en: { greeting: "Hi {{nmae}}" } } }, "does not know"],
    [{ appointment: { everyMinutes: 20 } }, "everyMinutes"],
  ])("explains what is wrong: %j", (config, message) => {
    expect(() => parseConfig(config)).toThrow(message);
  });
});

describe("free times", () => {
  const free = async (crm: MockCrm, options: { appointment?: object; ownerId?: string; now?: Date } = {}) =>
    (await freeSlots({ crm, config: parseConfig({ appointment: { daysAhead: 1, ...options.appointment } }), now: options.now ?? NOW, contactId: "me", ...(options.ownerId && { ownerId: options.ownerId }) }))
      .map((slot) => new Date(slot.startsAt).toLocaleString("en-GB", { timeZone: ZONE, day: "numeric", hour: "2-digit", minute: "2-digit" }));

  it("are inside business hours, with notice, and fit whole", async () => {
    const crm = new MockCrm({ now: () => NOW });
    expect((await free(crm, { appointment: { durationMinutes: 120 } })).join(" ")).toBe("13, 12:00 13, 13:00 13, 14:00 13, 15:00 13, 16:00");
  });

  it("skip what is taken by the same salesperson or by nobody in particular", async () => {
    const crm = new MockCrm({ now: () => NOW });
    const { id: contactId } = await crm.createContact({ firstName: "Ann" });
    const add = (hour: number, extra: object) => crm.createAppointment({ contactId, title: "x", startsAt: `2026-01-13T${hour}:30:00Z`, endsAt: `2026-01-13T${hour + 1}:00:00Z`, ...extra });
    await add(18, { ownerId: "user_ana" }); // 12:30
    await add(19, { ownerId: "user_ben" }); // 13:30
    await add(20, {}); // 14:30
    await add(21, { ownerId: "user_ana", status: "cancelled" }); // 15:30
    expect(await free(crm, { ownerId: "user_ana" })).toEqual(["13, 13:00", "13, 15:00", "13, 16:00", "13, 17:00"]);
    expect(await free(crm)).toEqual(["13, 15:00", "13, 16:00", "13, 17:00"]);
  });

  it("follow the clock change", async () => {
    // March 8, 2026: 9:00 is one hour earlier in UTC than on Friday.
    const slots = await freeSlots({ crm: new MockCrm(), config: parseConfig({ appointment: { daysAhead: 5 } }), now: new Date("2026-03-06T23:00:00Z"), contactId: "me" });
    expect(slots[0]?.startsAt).toBe("2026-03-09T14:00:00.000Z");
  });

  it("offers different halves of the day first", async () => {
    const slots = await freeSlots({ crm: new MockCrm(), config: parseConfig({}), now: NOW, contactId: "me" });
    expect(spread(slots, 3, ZONE).map((slot) => slot.startsAt)).toEqual(["2026-01-13T18:00:00.000Z", "2026-01-14T15:00:00.000Z", "2026-01-14T18:00:00.000Z"]);
    expect(spread(slots.slice(0, 2), 3, ZONE)).toHaveLength(2);
  });
});

describe("what they say about the time", () => {
  /** Which of these it matches, in local time. */
  const match = (text: string): string => {
    const wish = wishIn(text, NOW, ZONE, 14);
    if (!wish || wish.other) return wish ? "other" : "nothing";
    const options = [13, 14, 15, 16, 19, 20].flatMap((day) => [9, 10, 15].map((hour) => ({ name: `${day}/${hour}`, startsAt: new Date(Date.UTC(2026, 0, day, hour + 6)).toISOString(), endsAt: "" })));
    return options.filter((slot) => matchesWish(slot, wish, ZONE)).map((slot) => slot.name).join(" ");
  };

  it.each([
    ["Friday at 3", "16/15"],
    ["viernes a las 3 de la tarde", "16/15"],
    ["tomorrow morning", "14/9 14/10"],
    ["mañana por la mañana", "14/9 14/10"],
    ["mañana", "14/9 14/10 14/15"],
    ["por la mañana el jueves", "15/9 15/10"],
    ["15 de enero a las 10", "15/10"],
    ["January 15 works at 10 am", "15/10"],
    ["the 16th after 2pm", "16/15"],
    ["el 16 antes de las 10", "16/9"],
    ["next week in the afternoon", "19/15 20/15"],
    ["la próxima semana, a las 9", "19/9 20/9"],
    ["I can't on Wednesday, Thursday at 9 is fine", "15/9"],
    ["el miércoles no puedo, mejor el jueves a las 9", "15/9"],
    ["15:00 hoy", "13/15"],
    ["10", "13/10 14/10 15/10 16/10 19/10 20/10"],
    ["Saturday", ""],
    ["February 20", ""],
    ["none of those", "other"],
    ["otro horario", "other"],
    ["Good morning", "nothing"],
    ["my address is 123 Main St", "nothing"],
    ["we are 3 people", "nothing"],
  ])("%s → %s", (text, expected) => {
    expect(match(text)).toBe(expected);
  });

  it.each([
    ["2", 2], ["option 2", 2], ["#3", 3], ["the first one, please", 1], ["la segunda", 2], ["the 2nd at 3", undefined], ["5", undefined], ["12", undefined], ["2 or 3", undefined],
  ])("choice in %s: %s", (text, expected) => {
    expect(choiceIn(text, 3)).toBe(expected);
  });
});

describe("fixed phrases", () => {
  it.each([
    ["yes", "yes"], ["Sí, agéndala", "yes"], ["👍", "yes"], ["ok perfect, book it", "yes"], ["no", "no"], ["yes but at 4", undefined],
    ["yes, is it free?", undefined], ["no idea", undefined], ["Sicily", undefined],
  ])("decision in %s: %s", (text, expected) => {
    expect(decisionIn(text)).toBe(expected);
  });

  it("tells a greeting from a greeting with something else", () => {
    expect(["Hi!", "Hola, ¿cómo están?", "good morning"].map(isGreeting)).toEqual([true, true, true]);
    expect(["Hi, my roof leaks", "", "What?"].map(isGreeting)).toEqual([false, false, false]);
  });

  it("knows when they want a person", () => {
    expect(["PERSON", "Persona.", "can you call me?", "quiero hablar con alguien"].map(asksForPerson)).toEqual([true, true, true, true]);
    expect(asksForPerson("a visit for one person")).toBe(false);
    expect(mentions("It is an Insurance Claim", ["insurance claim"])).toBe(true);
  });

  it("does not choose between two options", () => {
    const options = [{ value: "Roof", examples: [], fits: true }, { value: "Wall", examples: [], fits: true }];
    expect(optionIn("the wall", options)?.value).toBe("Wall");
    expect(optionIn("roof and wall", options)).toBeUndefined();
  });
});

describe("WhatsApp webhook", () => {
  const body = (messages: unknown[]) => ({
    object: "whatsapp_business_account",
    entry: [{ id: "1", changes: [{ field: "messages", value: { messaging_product: "whatsapp", contacts: [{ profile: { name: "Laura" }, wa_id: "15125550101" }], messages } }] }],
  });
  const base = { from: "15125550101", id: "wamid.A", timestamp: "1749416383" };

  it("reads texts and keeps audios without text", () => {
    const at = new Date(1749416383000);
    expect(readWhatsAppWebhook(body([{ ...base, type: "text", text: { body: "Hi" } }, { ...base, id: "wamid.B", type: "audio", audio: { id: "9" } }]))).toEqual([
      { id: "wamid.A", from: "15125550101", name: "Laura", text: "Hi", at },
      { id: "wamid.B", from: "15125550101", name: "Laura", at },
    ]);
  });

  it("ignores statuses, reactions and anything else", () => {
    expect(readWhatsAppWebhook(body([{ ...base, type: "reaction" }, { nope: 1 }]))).toEqual([]);
    expect(readWhatsAppWebhook({ entry: [{ changes: [{ value: { statuses: [{ id: "x" }] } }] }] })).toEqual([]);
    expect([null, "x", {}, { entry: 3 }].flatMap(readWhatsAppWebhook)).toEqual([]);
  });

  it("checks the signature", () => {
    const signature = `sha256=${createHmac("sha256", "secret").update("{}").digest("hex")}`;
    expect(verifyWhatsAppSignature("{}", signature, "secret")).toBe(true);
    expect(verifyWhatsAppSignature("{ }", signature, "secret")).toBe(false);
    expect(verifyWhatsAppSignature("{}", undefined, "secret")).toBe(false);
    expect(verifyWhatsAppSignature("{}", signature, "")).toBe(false);
  });

  it("reads phones as they are in a CRM", () => {
    expect(["15125550101", "+1 512 555 0101", "5215512345678", "525512345678", "123"].map(whatsAppPhone)).toEqual(["+15125550101", "+15125550101", "+525512345678", "+525512345678", undefined]);
  });
});
