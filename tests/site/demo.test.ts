/** The simulated assistant of the live demo (docs/site/app), without a browser. */
import { describe, expect, it } from "vitest";
import * as assistant from "../../docs/site/app/assistant.js";
import * as businesses from "../../docs/site/app/businesses.js";
import * as conversations from "../../docs/site/app/conversations.js";

type Pair = [string, string];
type Slot = [number, number];
interface Plan {
  urgent: { l: Pair; q: string }[];
  pass: string | null;
  reply: Pair | null;
  offer: Slot[] | null;
  book: Slot | null;
  stop: boolean;
  no?: boolean;
}
interface Business {
  co: string;
  times: number[];
  urgent: unknown[];
  tryT: Pair;
  samples: { n: string; m: Pair; pick?: number }[];
  leads: [string, Pair, number, number, { slot?: Slot; v?: number }][];
  chats: Record<string, unknown>;
  book: Record<string, true>;
  rules: { urgent: unknown[]; can: Record<string, boolean>; pass: string[] };
}
interface Lead {
  name: string;
  stage: number;
  msgs: { f: string }[];
  offer?: Slot[];
}

const BIZ = businesses.BIZ as unknown as Record<"roofing" | "clinic" | "agency", Omit<Business, "book" | "rules">>;
const plan = assistant.plan as unknown as (business: Business, lead: Lead, text: string, clock: number) => Plan;
const CHAT = conversations.CHAT as Record<string, unknown>;
const NAMES = ["roofing", "clinic", "agency"] as const;
/** 2:14 PM, when the demo starts. */
const CLOCK = 854;

function business(name: (typeof NAMES)[number], can: Record<string, boolean> = {}, pass = businesses.passDefault()): Business {
  const base = BIZ[name];
  const book = Object.fromEntries(base.leads.flatMap(([, , , , { slot }]) => (slot ? [[slot.join("-"), true as const]] : [])));
  return { ...base, book, rules: { urgent: base.urgent, can: { ...businesses.canDefault(), ...can }, pass } };
}
const lead = (extra: Partial<Lead> = {}): Lead => ({ name: "Dana Whitfield", stage: 0, msgs: [], ...extra });
const answered = (extra: Partial<Lead> = {}): Lead => lead({ msgs: [{ f: "c" }, { f: "a" }], ...extra });
const offered = answered({ offer: [[0, 960], [1, 540]] });
const ask = (text: string, from: Lead = lead(), at: Business = business("roofing")): Plan => plan(at, from, text, CLOCK);

describe("sample data", () => {
  it.each(NAMES)("%s: no time is booked twice and every customer has a conversation", (name) => {
    const { leads, times, chats } = BIZ[name];
    const slots = leads.flatMap(([, , , , { slot }]) => (slot ? [slot] : []));
    expect(new Set(slots.map((slot) => slot.join("-"))).size).toBe(slots.length);
    for (const [, time] of slots) expect(times).toContain(time);
    for (const [customer] of leads) expect(chats[customer] ?? CHAT[customer], customer).toBeDefined();
  });

  it.each(NAMES)("%s: the test messages do the same in English and Spanish", (name) => {
    for (const { n, m, pick } of BIZ[name].samples) {
      const [en, es] = m.map((text) => ask(text, lead({ name: n }), business(name))) as [Plan, Plan];
      expect({ ...en, urgent: en.urgent.length }).toEqual({ ...es, urgent: es.urgent.length });
      expect(en.offer !== null, n).toBe(pick !== undefined);
      expect(en.reply?.[0]).toContain("AI assistant");
    }
  });
});

describe("the simulated assistant", () => {
  it.each([
    ["Today at 4 please!", [0, 960]],
    ["the second one", [1, 540]],
    ["mañana por favor", [1, 540]],
    ["Hoy a las 4 está bien", [0, 960]],
    ["Wednesday at 11", [2, 660]],
  ])("books %j", (text, slot) => {
    expect(ask(text, offered).book).toEqual(slot);
  });

  it("asks which time when the answer is not clear", () => {
    expect(ask("yes", offered)).toMatchObject({ book: null, offer: [[0, 960], [1, 540]] });
    expect(ask("neither", offered)).toMatchObject({ book: null, offer: [[1, 660], [1, 780]] });
  });

  it.each([
    ["How much will it cost?", "price"],
    ["¿Cuánto cuesta?", "price"],
    ["Quiero hablar con una persona", "person"],
    ["your company is the worst", "upset"],
    ["can you come 12/31?", "date"],
    ["can you do Saturday?", "closed"],
    ["Do you have insurance?", "unsure"],
    ["Quiero cancelar mi visita", "cancel"],
    ["let me talk to the owner", "person"],
    ["¿Trabajan los domingos?", "closed"],
    ["can someone come next Monday?", "date"],
    ["ballpark for a 20x30 roof?", "price"],
    ["¿Cuánto tiempo tardan en cambiar un techo?", "unsure"],
    ["how long does a new roof take?", "unsure"],
    ["¿Arreglan carros?", "unsure"],
    ["I need the invoice", "unsure"],
  ])("passes %j to a person", (text, reason) => {
    expect(ask(text)).toMatchObject({ pass: reason, offer: null });
  });

  it("says what it is when they ask", () => {
    for (const text of ["Are you a person?", "¿Eres un robot?", "am I talking to a real person"]) {
      expect(ask(text)).toMatchObject({ pass: "person", reply: [expect.stringContaining("not a person") as string, expect.stringContaining("no una persona") as string] });
    }
  });

  it("offers the part of the day they ask for", () => {
    expect(ask("Can you come tomorrow afternoon?").offer).toEqual([[1, 780], [1, 960]]);
    expect(ask("¿Pueden venir mañana por la mañana?").offer).toEqual([[1, 540], [1, 660]]);
    // "Good afternoon" says hello.
    expect(ask("Good afternoon, can you come tomorrow?").offer).toEqual([[1, 540], [1, 660]]);
  });

  it("answers what it knows: the days they open, what they do and the languages", () => {
    expect(ask("What are your hours?")).toMatchObject({ pass: null, reply: [expect.stringContaining("Monday to Friday") as string, expect.anything() as string] });
    expect(ask("¿Hacen techos de metal?").reply?.[1]).toContain("Sí, hacemos techos");
    expect(ask("¿Me atienden en español?")).toMatchObject({ pass: null, offer: null });
  });

  it("knows a question without its mark, and passes what it does not know", () => {
    for (const text of ["are you licensed and insured", "do you have parking", "where are you located", "is it ok if I'm not home", "dan garantia", "donde quedan"]) {
      expect(ask(text), text).toMatchObject({ pass: "unsure", offer: null });
    }
    expect(ask("I have a house by the lake")).toMatchObject({ pass: null, reply: [expect.stringContaining("tell me more") as string, expect.anything() as string] });
  });

  it("passes a complaint, and lets go of who is not ready", () => {
    for (const text of ["I was charged twice", "your guy was rude to me", "me cobraron de más"]) expect(ask(text), text).toMatchObject({ pass: "upset", offer: null });
    for (const text of ["I'm not ready yet, maybe next year", "lo voy a pensar, gracias"]) expect(ask(text), text).toMatchObject({ pass: null, offer: null });
  });

  it("answers a greeting, a goodbye and an emoji like a person would", () => {
    for (const text of ["hola como estas", "Hi, how are you?", "👍"]) expect(ask(text).reply?.[0], text).toContain("How can I help you?");
    expect(ask("gracias, eso era todo").reply?.[1]).toContain("De nada");
    // But not when they thank and ask.
    expect(ask("thanks, can you come tomorrow?").offer).toHaveLength(2);
  });

  it("lets go of who is not interested, and not of who changes the day", () => {
    for (const text of ["Not interested, thanks", "No me interesa, gracias", "ya contraté a otra persona", "we already hired someone"]) {
      expect(ask(text, answered()), text).toMatchObject({ no: true, offer: null, pass: null });
    }
    expect(ask("no thanks, Thursday works better", offered)).toMatchObject({ offer: [[3, 540], [3, 780]] });
    expect(ask("ya lo arreglaron pero volvió a gotear").urgent).toHaveLength(1);
  });

  it("knows the language of what they typed", () => {
    expect(assistant.tongue("Can you come and see my roof?")).toBe(0);
    expect(assistant.tongue("¿Pueden venir a ver mi techo?")).toBe(1);
    expect(assistant.tongue("ok 4:00")).toBeUndefined();
  });

  it("never gives medical advice, even with every rule off", () => {
    const clinic = business("clinic", {}, []);
    for (const text of ["Can I take my pills before I go?", "¿Es normal que me sangre la encía?"]) {
      expect(ask(text, lead(), clinic)).toMatchObject({ pass: "medical", offer: null });
    }
  });

  it("gives a price only from the list, and only when the rule is on", () => {
    expect(ask("how much?").reply?.join(" ")).not.toMatch(/\$/);
    expect(ask("how much?", lead(), business("roofing", { price: true }))).toMatchObject({ pass: null, reply: [expect.stringContaining("price list") as string, expect.stringContaining("lista de precios") as string] });
  });

  it("does what the rules say", () => {
    expect(ask("hi", lead(), business("roofing", { first: false }))).toMatchObject({ pass: "nofirst", reply: null });
    expect(ask("can you come today?", lead(), business("roofing", { book: false }))).toMatchObject({ pass: "nobook", offer: null });
    expect(ask("your company is the worst", lead(), business("roofing", {}, [])).pass).toBeNull();
    // Asking for a person always works.
    expect(ask("can I talk to a person", lead(), business("roofing", {}, [])).pass).toBe("person");
  });

  it("marks as urgent what is on the list", () => {
    expect(ask("my roof won't stop leaking").urgent.map(({ q }) => q)).toEqual(["leaking"]);
    expect(ask("I have $25,000 for a new roof").urgent).toHaveLength(1);
    expect(ask("I have $9,000 for a new roof").urgent).toHaveLength(0);
    expect(ask("it is not urgent, gutters need cleaning").urgent).toHaveLength(0);
    expect(ask("¿Pueden limpiar mis canaletas el jueves por la mañana?")).toMatchObject({ urgent: [], offer: [[3, 540], expect.anything() as number[]] });
    expect(ask("¿Pueden venir mañana?").urgent.map(({ q }) => q)).toEqual(["mañana"]);
    for (const text of ["Water comes in every time it rains", "Se me mete el agua cada vez que llueve", "me gotea el techo"]) expect(ask(text).urgent, text).toHaveLength(1);
  });

  it("knows what cannot wait in each business", () => {
    for (const text of ["my site got hacked", "mi página está caída"]) expect(ask(text, lead(), business("agency")).urgent, text).toHaveLength(1);
    for (const text of ["I chipped my front tooth", "mi hijo se rompió un diente"]) expect(ask(text, lead(), business("clinic")).urgent, text).toHaveLength(1);
  });

  it("stops writing when asked, with the same rule as the modules", () => {
    for (const text of ["please don't text me again", "stop sending me messages", "Ya no me manden mensajes", "STOP"]) expect(ask(text, answered()).stop, text).toBe(true);
    for (const text of ["no me mandaron la cotización", "can you stop the leak today?"]) expect(ask(text, answered()).stop, text).toBe(false);
  });
});
