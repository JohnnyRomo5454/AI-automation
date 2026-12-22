import { createHmac } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MockAi } from "../../../src/core/ai/index.js";
import { MockCrm } from "../../../src/core/crm/index.js";
import { WorkflowSimulator, type N8nWorkflow } from "../../../src/core/n8n/index.js";
import { HttpError, MemoryStore, MockAlertChannel, parseConfig, readJson } from "../../../src/core/utils/index.js";
import workflow from "../n8n/workflow.js";
import {
  configSchema, createHandler, GraphLeadSource, isValidSignature, LeadCapture, leadgenIds, MockFacebookLeadSource,
  parseFacebookLead, parseWebForm, type CaptureDeps, type FacebookLead, type InboundLead,
} from "../src/index.js";

const config = parseConfig(configSchema, {});
const laura = {
  first_name: "LAURA", last_name: "gomez", email: "Laura@BlueDoor.test", phone: "(305) 555-0101",
  message: "We need a quote this week",
};
const inbound = (form: Record<string, unknown> = laura): InboundLead => {
  const result = parseWebForm(form, config);
  if (!result.ok) throw new Error(result.detail);
  return result.lead;
};
const fbLead: FacebookLead = {
  id: "9001", created_time: "2026-01-05T15:00:00+0000", form_id: "f1", ad_id: "a1",
  field_data: [
    { name: "full_name", values: ["Diego Paredes Ruiz"] },
    { name: "email", values: ["diego@clinica.test"] },
    { name: "team_size", values: ["10-20"] },
  ],
};

describe("config", () => {
  it("the example file is valid and matches the defaults, plus the demo team", () => {
    const example = parseConfig(configSchema, readJson(new URL("../config.example.json", import.meta.url)));
    expect({ ...example, team: [], ai: { ...example.ai, instructions: "" }, facebook: config.facebook }).toEqual(config);
  });
  it("explains what is wrong", () => {
    expect(() => parseConfig(configSchema, { resendWindowMinutes: -1, tema: [] })).toThrow(/resendWindowMinutes[\s\S]*tema/);
  });
});

describe("cleaning", () => {
  it("normalizes a web form and keeps extra answers", () => {
    expect(inbound({ ...laura, budget: "5000", extra: "" })).toEqual({
      source: "web_form", externalId: undefined, firstName: "Laura", lastName: "Gomez", email: "laura@bluedoor.test",
      phone: "+13055550101", company: undefined, message: "We need a quote this week", answers: { budget: "5000" },
    });
  });
  it("splits a full name and respects the case people chose", () => {
    expect(inbound({ name: "ana maría lópez", email: "a@b.test" })).toMatchObject({ firstName: "Ana", lastName: "María López" });
    expect(inbound({ name: "Ron McDonald", email: "a@b.test" }).lastName).toBe("McDonald");
  });
  it("keeps an unreadable phone if the email works", () => {
    expect(inbound({ email: "a@b.test", phone: "555-01" })).toMatchObject({ phone: undefined, answers: { unreadable_phone: "555-01" } });
  });
  it.each([
    [{ ...laura, website_url: "x" }, "spam"],
    [{ email: "nope", phone: "1" }, "invalid"],
    [{}, "invalid"],
    [null, "invalid"],
    [[], "invalid"],
  ])("rejects %j as %s", (form, reason) => expect(parseWebForm(form, config)).toMatchObject({ ok: false, reason }));
  it("maps a Facebook lead", () => {
    expect(parseFacebookLead(fbLead, config)).toMatchObject({
      ok: true,
      lead: {
        source: "facebook_lead_ads", externalId: "9001", firstName: "Diego", lastName: "Paredes Ruiz",
        answers: { team_size: "10-20", facebook_form_id: "f1", facebook_ad_id: "a1" },
      },
    });
  });
});

describe("LeadCapture", () => {
  let time: number;
  let crm: MockCrm;
  let alerts: MockAlertChannel;
  const setup = (extra: Partial<CaptureDeps> = {}) =>
    new LeadCapture({ crm, alerts, config, ai: new MockAi(), now: () => new Date(time), ...extra });

  beforeEach(() => {
    time = Date.parse("2026-01-05T15:00:00Z");
    crm = new MockCrm({ now: () => new Date(time) });
    alerts = new MockAlertChannel();
  });

  it("creates contact and lead, assigns, scores, notes and alerts", async () => {
    const result = await setup().capture(inbound());
    expect(result).toMatchObject({ outcome: "created", contactIsNew: true, owner: { id: "user_1" }, score: { value: "hot", needsReview: false } });
    const { contacts, leads, notes } = crm.snapshot();
    expect(contacts).toMatchObject([{ email: "laura@bluedoor.test", ownerId: "user_1" }]);
    expect(leads).toMatchObject([{ source: "web_form", score: "hot", ownerId: "user_1", status: "new" }]);
    expect(notes[0]?.body).toContain("AI score: hot");
    expect(alerts.sent).toMatchObject([{ title: "HOT lead: Laura Gomez", recipientId: "user_1" }]);
  });

  it("creates one lead for simultaneous copies", async () => {
    const capture = setup();
    const results = await Promise.all([1, 2, 3].map(() => capture.capture(inbound())));
    expect(results.map((r) => r.outcome)).toEqual(["created", "duplicate", "duplicate"]);
    expect(crm.snapshot()).toMatchObject({ contacts: { length: 1 }, leads: { length: 1 }, notes: { length: 1 } });
  });

  it("treats the same text as new after the window, but an external id never", async () => {
    const capture = setup();
    await capture.capture(inbound());
    await capture.capture({ ...inbound(), externalId: "x1" });
    time += 11 * 60_000;
    expect((await capture.capture(inbound())).outcome).toBe("added_to_open_lead");
    expect((await capture.capture({ ...inbound(), externalId: "x1" })).outcome).toBe("duplicate");
  });

  it("remembers handled ids after a restart if the store persists", async () => {
    const store = new MemoryStore();
    await setup({ store }).capture({ ...inbound(), externalId: "x1" });
    expect((await setup({ store }).capture({ ...inbound(), externalId: "x1" })).outcome).toBe("duplicate");
  });

  it("a known contact keeps its owner and data; only gaps are filled", async () => {
    await crm.createContact({ firstName: "Lau", lastName: "", email: "laura@bluedoor.test", ownerId: "user_3" });
    const result = await setup().capture(inbound());
    expect(result).toMatchObject({ outcome: "created", contactIsNew: false, owner: { id: "user_3" } });
    expect(crm.snapshot().contacts).toMatchObject([{ firstName: "Lau", lastName: "Gomez", phone: "+13055550101", ownerId: "user_3" }]);
  });

  it("writes down a different email instead of losing it", async () => {
    const capture = setup();
    await capture.capture(inbound());
    await capture.capture(inbound({ ...laura, email: "laura.personal@mail.test", message: "Hi again" }));
    const { contacts, notes } = crm.snapshot();
    expect(contacts).toMatchObject([{ email: "laura@bluedoor.test" }]);
    expect(notes[1]?.body).toContain("Gave a different email: laura.personal@mail.test");
  });

  it("a later message can raise the score but not lower it", async () => {
    const capture = setup();
    const say = async (message: string) => {
      await capture.capture(inbound({ ...laura, message }));
      return crm.snapshot().leads[0]?.score;
    };
    expect(await say("Just browsing")).toBe("cold");
    expect(await say("How much is it? We need it this week")).toBe("hot");
    expect(await say("Do you deliver?")).toBe("hot");
  });

  it("opens a new lead when the old one is closed, or when configured", async () => {
    const capture = setup();
    const first = await capture.capture(inbound());
    await crm.updateLead(first.leadId, { status: "converted" });
    expect((await capture.capture(inbound({ ...laura, message: "New project" }))).outcome).toBe("created");
    const always = setup({ config: { ...config, reuseOpenLead: false } });
    expect((await always.capture(inbound({ ...laura, message: "Another" }))).outcome).toBe("created");
  });

  it("takes turns within the team and skips inactive people", async () => {
    crm = new MockCrm({
      users: [1, 2, 3].map((n) => ({ id: `u${n}`, name: `U${n}`, email: `u${n}@x.test`, active: n !== 2 })),
    });
    const capture = setup();
    const owners: (string | undefined)[] = [];
    for (const n of [1, 2, 3]) {
      const result = await capture.capture(inbound({ email: `p${n}@x.test` }));
      if (result.outcome !== "duplicate") owners.push(result.owner?.id);
    }
    expect(owners).toEqual(["u1", "u3", "u1"]);
    const solo = setup({ config: { ...config, team: ["u3"] } });
    expect(await solo.capture(inbound({ email: "z@x.test" }))).toMatchObject({ owner: { id: "u3" } });
    const nobody = setup({ config: { ...config, team: ["u2"] } });
    expect(await nobody.capture(inbound({ email: "y@x.test" }))).toMatchObject({ outcome: "created", owner: null });
  });

  it("never loses a lead because of the AI, the alert or the note", async () => {
    const noAi = await setup({ ai: new MockAi({ failOn: "all" }) }).capture(inbound());
    expect(noAi).toMatchObject({ outcome: "created", score: null });
    const down = { name: "x", send: () => Promise.reject(new Error("down")) };
    vi.spyOn(crm, "addNote").mockRejectedValue(new Error("down"));
    expect(await setup({ alerts: down }).capture(inbound({ ...laura, email: "b@b.test", phone: "" }))).toMatchObject({ outcome: "created", score: { value: "hot" } });
  });

  it("can be retried when the CRM fails halfway", async () => {
    const capture = setup();
    vi.spyOn(crm, "createLead").mockRejectedValueOnce(new HttpError(503));
    await expect(capture.capture(inbound())).rejects.toThrow("503");
    expect((await capture.capture(inbound())).outcome).toBe("created");
    expect(crm.snapshot()).toMatchObject({ contacts: { length: 1 }, leads: { length: 1 } });
  });

  it("works with the AI off, and marks doubtful scores", async () => {
    const ai = new MockAi();
    await setup({ ai, config: { ...config, ai: { ...config.ai, enabled: false } } }).capture(inbound());
    expect(ai.usage().calls).toBe(0);
    const doubtful = await setup().capture(inbound({ email: "q@q.test", message: "Hello" }));
    expect(doubtful).toMatchObject({ score: { value: "warm", needsReview: true } });
    expect(crm.snapshot().notes.at(-1)?.body).toContain("Please check the score");
  });
});

describe("Facebook", () => {
  const payload = {
    object: "page",
    entry: [{ id: "p1", time: 1, changes: [{ field: "leadgen", value: { leadgen_id: 9001 } }, { field: "feed", value: {} }] }],
  };
  it("reads the ids from the webhook", () => {
    expect(leadgenIds(payload)).toEqual(["9001"]);
    for (const bad of [undefined, {}, { object: "user", entry: [] }, "x"]) expect(leadgenIds(bad)).toEqual([]);
  });
  it("checks the signature", () => {
    const good = `sha256=${createHmac("sha256", "s3").update("body").digest("hex")}`;
    expect(isValidSignature("body", good, "s3")).toBe(true);
    expect(isValidSignature("body2", good, "s3")).toBe(false);
    expect(isValidSignature("body", undefined, "s3")).toBe(false);
  });
  it("retries when the Graph API is busy, and keeps the token out of the URL", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(new Response("", { status: 503 }))
      .mockResolvedValueOnce(Response.json(fbLead));
    const source = new GraphLeadSource({ accessToken: "tok", apiVersion: "v1.0", fetch, retry: { sleep: async () => undefined } });
    expect(await source.getLead("9001")).toEqual(fbLead);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetch.mock.calls[0]?.[0]).toBe("https://graph.facebook.com/v1.0/9001");
  });
});

describe("HTTP handler", () => {
  const setup = () => {
    const crm = new MockCrm();
    const source = new MockFacebookLeadSource([fbLead]);
    const handle = createHandler({
      config, capture: new LeadCapture({ crm, config }), facebook: { source, appSecret: "s3", verifyToken: "v" },
    });
    const facebook = (id: string, secret = "s3") => {
      const rawBody = JSON.stringify({ object: "page", entry: [{ changes: [{ field: "leadgen", value: { leadgen_id: id } }] }] });
      const signature = `sha256=${createHmac("sha256", secret).update(rawBody).digest("hex")}`;
      return handle({ method: "POST", path: "/webhooks/facebook", rawBody, headers: { "x-hub-signature-256": signature } });
    };
    const web = (rawBody: string) => handle({ method: "POST", path: "/leads/web", rawBody });
    return { crm, handle, facebook, web };
  };

  it("handles the web form", async () => {
    const { crm, web, handle } = setup();
    expect((await web(JSON.stringify(laura))).status).toBe(200);
    expect((await web("{broken")).status).toBe(422);
    expect(await web(JSON.stringify({ ...laura, website_url: "x" }))).toEqual({ status: 200, body: { ok: true } });
    expect(crm.snapshot().leads).toHaveLength(1);
    expect((await handle({ method: "GET", path: "/" })).status).toBe(404);
  });

  it("handles Facebook: check, signature, lead and resend", async () => {
    const { crm, handle, facebook } = setup();
    const check = (token: string) => handle({
      method: "GET", path: "/webhooks/facebook",
      query: { "hub.mode": "subscribe", "hub.verify_token": token, "hub.challenge": "42" },
    });
    expect(await check("v")).toEqual({ status: 200, body: "42" });
    expect((await check("bad")).status).toBe(403);
    expect((await facebook("9001", "wrong")).status).toBe(403);
    expect((await facebook("9001")).status).toBe(200);
    expect((await facebook("9001")).status).toBe(200);
    expect(crm.snapshot().leads).toHaveLength(1);
  });

  it("answers 500 when it could not save, so Facebook sends it again", async () => {
    expect((await setup().facebook("missing")).status).toBe(500);
  });
});

describe("n8n workflow", () => {
  const exported = readJson(new URL("../n8n/workflow.json", import.meta.url)) as N8nWorkflow;

  it("the JSON is up to date (npm run n8n:build)", () => expect(exported).toEqual(workflow));

  it("cleans, removes duplicates, scores and alerts", async () => {
    const { output } = await new WorkflowSimulator(exported).run("Try it (demo data)");
    expect(output["Is it a real lead?"]?.map((i) => i.problem)).toEqual([null, null, null, "spam", "no valid email or phone"]);
    expect(output["AI score (mock)"]?.map((i) => [i.email, i.score, i.owner])).toEqual([
      ["laura@bluedoor.test", "hot", "Ana Torres"], ["diego@clinicanorte.test", "warm", "Ben Carter"],
    ]);
    expect(output["Alert owner (mock)"]).toHaveLength(1);
  });

  it("accepts a real webhook body and remembers people between runs", async () => {
    const simulator = new WorkflowSimulator(exported);
    const input = [{ body: { email: "new@x.test", message: "hoy" } }];
    expect((await simulator.run("Web form", input)).output["Alert owner (mock)"]).toHaveLength(1);
    expect((await simulator.run("Web form", input)).output["AI score (mock)"]).toBeUndefined();
  });
});
