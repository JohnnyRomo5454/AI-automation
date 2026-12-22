import { describe, expect, it } from "vitest";
import facebookLead from "../fixtures/facebook-lead.json" with { type: "json" };
import facebookWebhook from "../fixtures/facebook-webhook.json" with { type: "json" };
import { InvalidPayloadError, normalizeFacebookLead, normalizeWebForm, parseConfig, readFacebookWebhook } from "./index.ts";

const { form } = parseConfig();

describe("normalizeWebForm", () => {
  it("recognizes field names in any style and language", () => {
    const expected = { firstName: "Ana", lastName: "Ruiz", email: "a@b.test", phone: "1", company: "X", message: "Hi" };
    const english = { "First Name": "Ana", last_name: "Ruiz", "E-mail": "a@b.test", PHONE: 1, company: "X", message: "Hi" };
    const spanish = { nombre: "Ana", apellido: "Ruiz", correo: "a@b.test", Teléfono: "1", empresa: "X", Mensaje: "Hi" };
    expect(normalizeWebForm(english, form)).toMatchObject(expected);
    expect(normalizeWebForm(spanish, form)).toMatchObject(expected);
  });

  it("splits the full name, unless the first name came apart", () => {
    expect(normalizeWebForm({ name: "Ana Ruiz Gil" }, form)).toMatchObject({ firstName: "Ana", lastName: "Ruiz Gil" });
    expect(normalizeWebForm({ name: "Ana" }, form)).not.toHaveProperty("lastName");
    expect(normalizeWebForm({ name: "Other", firstName: "Ana" }, form)).toMatchObject({ firstName: "Ana" });
  });

  it("keeps unknown answers, joins lists and skips empty or nested values", () => {
    const lead = normalizeWebForm({ zip: "78701", days: ["Mon", "Tue"], blank: " ", meta: { a: 1 }, none: null }, form);
    expect(lead.extra).toEqual({ zip: "78701", days: "Mon, Tue" });
  });

  it("uses the names of the config, over the built-in ones", () => {
    const custom = parseConfig({ form: { fieldNames: { service: ["Project type"], message: ["notes_2"], company: ["name"] } } });
    expect(normalizeWebForm({ "project-type": "Roof", notes_2: "Hi", name: "Acme" }, custom.form)).toMatchObject({
      service: "Roof",
      message: "Hi",
      company: "Acme",
    });
  });

  it("takes the submission id and the honeypot out of the answers", () => {
    const { form: trap } = parseConfig({ form: { honeypot: "url" } });
    expect(normalizeWebForm({ submission_id: 7, id: "contact-form", url: "" }, trap)).toEqual({
      source: "web_form",
      externalId: "7",
      extra: { id: "contact-form" },
    });
    expect(normalizeWebForm({ url: "x" }, trap)).toEqual({ source: "web_form", extra: {}, spam: true });
  });

  it("cuts huge texts", () => {
    expect(normalizeWebForm({ message: "x".repeat(100_000) }, form).message).toHaveLength(5000);
  });

  it.each([null, undefined, "text", 3, []])("rejects %j", (payload) => {
    expect(() => normalizeWebForm(payload, form)).toThrow(InvalidPayloadError);
  });
});

describe("readFacebookWebhook", () => {
  const change = (leadgen_id: unknown, field = "leadgen") => ({ field, value: { leadgen_id } });
  const webhook = (...changes: unknown[]) => ({ object: "page", entry: [{ changes }] });

  it("reads the recorded webhook", () => {
    expect(readFacebookWebhook(facebookWebhook)).toEqual(["200000000000001"]);
  });

  it("reads several leads, ignoring repeated ids and other events", () => {
    expect(readFacebookWebhook(webhook(change("1"), change(2), change("1"), change("9", "feed")))).toEqual(["1", "2"]);
    expect(readFacebookWebhook({ object: "page", entry: [] })).toEqual([]);
  });

  it("refuses an id that JavaScript already rounded", () => {
    expect(() => readFacebookWebhook(webhook(change(Number("12345678901234567890"))))).toThrow(/lost digits/);
  });

  it.each([null, {}, { object: "user", entry: [] }, webhook(change("../me")), webhook(change(undefined))])(
    "rejects %j",
    (payload) => {
      expect(() => readFacebookWebhook(payload)).toThrow(InvalidPayloadError);
    },
  );
});

describe("normalizeFacebookLead", () => {
  it("reads the recorded lead", () => {
    expect(normalizeFacebookLead(facebookLead, form)).toEqual({
      source: "facebook_lead_ads",
      externalId: "200000000000001",
      firstName: "Carlos",
      lastName: "Méndez",
      email: "carlos@mendez-demo.test",
      phone: "+525555550102",
      service: "Techo nuevo",
      message: "Hola, ¿cuánto cuesta cambiar el techo de una casa? Me interesa para el próximo mes.",
      extra: { ad_id: "500000000000001", form_id: "300000000000001" },
    });
  });

  it("rejects an error answer of the API", () => {
    expect(() => normalizeFacebookLead({ error: { message: "Expired token" } }, form)).toThrow(InvalidPayloadError);
  });
});

describe("parseConfig", () => {
  it("has defaults for everything", () => {
    expect(parseConfig({})).toMatchObject({ ai: { enabled: true }, hotLead: { dueInMinutes: 15 } });
    expect(parseConfig({ ai: { enabled: false } }).ai).toMatchObject({ enabled: false, minConfidence: 0.5 });
  });

  it("explains typos and bad values", () => {
    expect(() => parseConfig({ ia: {} })).toThrow(/ia/);
    expect(() => parseConfig({ hotLead: { dueInMinutes: 0 } })).toThrow(/dueInMinutes/);
  });
});
