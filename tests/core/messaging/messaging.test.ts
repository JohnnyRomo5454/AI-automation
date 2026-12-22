import { describe, expect, it } from "vitest";
import {
  addressFor,
  deliver,
  draftProblem,
  hasWhatsAppOptIn,
  HttpError,
  isOptOut,
  lastReplyAt,
  MockChannel,
  MockCrm,
  newText,
  recordReply,
  repliesIn,
  safeName,
  safeValue,
  whatsAppWindowOpen,
  withoutContactData,
  yesOrNo,
} from "../../../src/core/index.ts";

const now = new Date("2026-01-05T16:00:00Z");

async function setup() {
  const crm = new MockCrm({ now: () => now });
  const contact = await crm.createContact({ firstName: "Ana", email: "ana@example.test", phone: "+1 512 555 0101" });
  const lead = await crm.createLead({ contactId: contact.id, source: "web_form" });
  return { crm, contact, lead };
}

const noWait = { sleep: async () => undefined };
const compose = async () => ({ body: "Hello" });

describe("delivery", () => {
  it("retries temporary errors on the same channel", async () => {
    const { contact } = await setup();
    const email = new MockChannel("email", { failures: [new HttpError(503)] });
    const result = await deliver({ channels: [email], contact, compose, retry: noWait });
    expect(result.delivered).toMatchObject({ channel: "email", message: { to: "ana@example.test" } });
    expect(email.sent).toHaveLength(1);
  });

  it("uses the next channel when one refuses the message", async () => {
    const { contact } = await setup();
    const channels = [new MockChannel("email", { failures: [new HttpError(400)] }), new MockChannel("whatsapp")];
    const result = await deliver({ channels, contact, compose, retry: noWait });
    expect(result.delivered?.channel).toBe("whatsapp");
    expect(result.errors).toHaveLength(1);
  });

  it("does not guess a country code for a phone", async () => {
    const { contact } = await setup();
    expect(addressFor("whatsapp", { ...contact, phone: "555-0101" })).toBeUndefined();
    expect(addressFor("email", { ...contact, email: undefined })).toBeUndefined();
  });
});

describe("guard", () => {
  it("cleans what people typed before repeating it", () => {
    expect(safeName("laura smith")).toBe("laura");
    expect(safeName("http://spam.test")).toBeUndefined();
    expect(safeName("Unknown")).toBeUndefined();
    expect(safeValue("Roof repair")).toBe("Roof repair");
    expect(safeValue("Win money at evil.com")).toBeUndefined();
    expect(safeValue("50% discount")).toBeUndefined();
    expect(safeValue("x".repeat(61))).toBeUndefined();
  });

  it("stops drafts that talk about money, promise things or look unfinished", () => {
    expect(draftProblem("Thanks, we will call you today.")).toBeUndefined();
    expect(draftProblem("It costs $500")).toBe("mentions an amount");
    expect(draftProblem("Te damos un descuento")).toBe("offers money or a discount");
    expect(draftProblem("We guarantee it")).toBe("makes a promise");
    expect(draftProblem("See www.spam.test")).toBe("contains a link");
    expect(draftProblem("Hi {{firstName}}")).toBe("has an unfilled placeholder");
    expect(draftProblem("  ")).toBe("is empty");
    expect(draftProblem("Visit https://acme.test", ["https://acme.test"])).toBeUndefined();
  });

  it("recognizes opt-outs, and does not confuse them with normal sentences", () => {
    for (const text of ["STOP", "Unsubscribe please", "Por favor no me escriban más", "baja"]) {
      expect(isOptOut(text), text).toBe(true);
    }
    for (const text of ["Can you stop by tomorrow?", "Cancelar", "Sí, me interesa", "The roof will not stop leaking"]) {
      expect(isOptOut(text), text).toBe(false);
    }
  });
});

describe("email replies", () => {
  it("reads only what the person typed now", () => {
    const quoted = "Yes please!\n\nOn Tue, Jan 6, 2026, Acme <hi@acme.test>\nwrote:\n> Click unsubscribe to leave";
    expect(newText(quoted)).toBe("Yes please!");
    expect(newText("Sí\r\n> Hola\r\nEl mar, 6 ene, Acme escribió:\r\n> baja")).toBe("Sí");
    expect(isOptOut(quoted)).toBe(false);
  });

  it("finds a STOP on top of the history or of a phone signature", () => {
    for (const text of [
      "STOP\n\nOn Tue, Jan 6, Acme wrote:\n> Hi Laura",
      "Stop\n\nSent from my iPhone",
      "baja\n-----Original Message-----\nHola",
      "Please stop.",
    ]) {
      expect(isOptOut(text), text).toBe(true);
    }
  });
});

describe("conversation and WhatsApp rules", () => {
  it("records a reply and protects who opts out", async () => {
    const { crm, contact, lead } = await setup();
    await recordReply(crm, lead.id, { channel: "email", text: "Yes, call me" }, now);
    expect(repliesIn(await crm.listNotes({ type: "lead", id: lead.id }))).toEqual(["Yes, call me"]);
    expect(lastReplyAt(await crm.getLead(lead.id))).toBe(now.toISOString());
    expect((await crm.getContact(contact.id)).doNotContact).toBe(false);

    await expect(recordReply(crm, lead.id, { channel: "email", text: "STOP" }, now)).resolves.toEqual({ optOut: true });
    expect((await crm.getContact(contact.id)).doNotContact).toBe(true);
  });

  it("opens the WhatsApp window only after a WhatsApp message", async () => {
    const { crm, lead } = await setup();
    await recordReply(crm, lead.id, { channel: "email", text: "ok" }, now);
    expect(whatsAppWindowOpen(await crm.getLead(lead.id), now)).toBe(false);
    await recordReply(crm, lead.id, { channel: "whatsapp", text: "ok" }, now);
    const updated = await crm.getLead(lead.id);
    expect(whatsAppWindowOpen(updated, new Date(now.getTime() + 3_600_000))).toBe(true);
    expect(whatsAppWindowOpen(updated, new Date(now.getTime() + 25 * 3_600_000))).toBe(false);
  });

  it("needs opt-in: a tag, an approved source or their own WhatsApp message", async () => {
    const { contact, lead } = await setup();
    const consent = { optInSources: [], optInTag: "whatsapp_opt_in" };
    expect(hasWhatsAppOptIn(contact, lead, consent)).toBe(false);
    expect(hasWhatsAppOptIn({ ...contact, tags: ["whatsapp_opt_in"] }, lead, consent)).toBe(true);
    expect(hasWhatsAppOptIn(contact, lead, { ...consent, optInSources: ["web_form"] })).toBe(true);
    expect(hasWhatsAppOptIn(contact, { ...lead, source: "whatsapp" }, consent)).toBe(true);
  });
});

describe("what people write", () => {
  it("hides emails and phones, and leaves other numbers", () => {
    expect(withoutContactData("Write to me@example.test or (512) 555-0199. Budget 12,000 on 2026-01-15, 1200 Oak St")).toBe(
      "Write to [email] or [phone]. Budget 12,000 on 2026-01-15, 1200 Oak St",
    );
  });

  it("reads a yes or a no, and nothing else", () => {
    expect(["Sí, gracias", "👍", "no", "yes but later", ""].map(yesOrNo)).toEqual(["yes", "yes", "no", undefined, undefined]);
  });
});
