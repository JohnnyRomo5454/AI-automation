/** What is particular to HubSpot: the mapping, the calls and its limits. */
import { describe, expect, it } from "vitest";
import { createLogger, CrmValidationError, HubSpotCrm, type HubSpotOptions } from "../../../src/core/index.ts";
import byHand from "../../fixtures/hubspot/contact-typed-by-hand.json" with { type: "json" };
import dailyLimit from "../../fixtures/hubspot/error-daily-limit.json" with { type: "json" };
import duplicate from "../../fixtures/hubspot/error-duplicate.json" with { type: "json" };
import { FakeHubSpot } from "./fake-hubspot.ts";
import { fakeClock } from "./fake-server.ts";

function setup(options: Partial<HubSpotOptions> = {}) {
  const server = new FakeHubSpot(() => new Date("2026-01-05T10:00:00Z"));
  const lines: string[] = [];
  const clock = fakeClock();
  const crm = new HubSpotCrm({
    accessToken: "secret-token",
    fetch: server.fetch,
    clock,
    retry: { random: () => 1 },
    logger: createLogger({ sink: (line) => void lines.push(String(line)) }),
    ...options,
  });
  const human = () => server.add("contacts", byHand.properties as unknown as Record<string, string>, byHand.id);
  return { crm, server, clock, lines, human };
}

const calls = (server: FakeHubSpot) => server.requests.map((request) => `${request.method} ${request.path}`);

describe("HubSpot: what people typed", () => {
  it("reads a contact entered by hand and respects the HubSpot unsubscribe", async () => {
    const t = setup();
    t.human();
    expect(await t.crm.getContact("501")).toMatchObject({
      firstName: "Nora",
      email: "nora.diaz@example.test",
      phone: "+15125550142",
      ownerId: "42",
      doNotContact: true,
      tags: ["vip", "bad_experience"],
      customFields: {},
    });
  });

  it("writes only what changed: the typed email and phone stay as they were", async () => {
    const t = setup();
    t.human();
    await t.crm.updateContact("501", { company: "Diaz & Co", doNotContact: false });
    const patch = t.server.requests.find((request) => request.method === "PATCH");
    expect(patch?.body.properties).toEqual({ company: "Diaz & Co", aa_do_not_contact: "false" });
    // HubSpot still says unsubscribed, and that wins.
    expect((await t.crm.getContact("501")).doNotContact).toBe(true);
  });

  it("finds a number written another way", async () => {
    const t = setup();
    t.server.add("contacts", { firstName: "x", firstname: "Sam", phone: "5125550199" });
    expect(await t.crm.listContacts({ phone: "+1 (512) 555-0199" })).toMatchObject([{ firstName: "Sam" }]);
    expect(t.server.requests.at(-1)?.body.filterGroups).toHaveLength(3);
  });

  it("reads HTML notes, and keeps the internal notes of a meeting", async () => {
    const t = setup();
    t.human();
    const note = t.server.add("notes", { hs_note_body: "<div><p>Called &amp; agreed</p><p>Visit on Friday</p></div>", hubspot_owner_id: "41" });
    t.server.link("notes", note.id, "contacts", "501");
    expect((await t.crm.listNotes({ type: "contact", id: "501" }))[0]).toMatchObject({ body: "Called & agreed\nVisit on Friday", authorId: "41" });

    const meeting = t.server.add("meetings", { hs_meeting_title: "Visit", hs_meeting_start_time: "2026-02-01T15:00:00Z", hs_internal_meeting_notes: "Bring the ladder" });
    t.server.link("meetings", meeting.id, "contacts", "501");
    const visit = await t.crm.getAppointment(meeting.id);
    expect(visit).toMatchObject({ status: "scheduled", endsAt: "2026-02-01T15:30:00.000Z" });
    await t.crm.updateAppointment(meeting.id, { status: "confirmed" });
    expect(t.server.records.meetings?.get(meeting.id)?.properties.hs_internal_meeting_notes).toBe('Bring the ladder<br>[aa:{"confirmed":true}]');
  });

  it("stops instead of overwriting a field it cannot read", async () => {
    const t = setup();
    t.server.add("contacts", { firstname: "Eve", aa_leads: "not json" }, "7");
    await expect(t.crm.createLead({ contactId: "7" })).rejects.toThrow(/aa_leads of HubSpot contact 7/);
    expect(t.server.records.contacts?.get("7")?.properties.aa_leads).toBe("not json");
  });

  it("maps a custom pipeline, currency and roles", async () => {
    const t = setup({ roles: { "ben@acme-roofing.test": "manager" } });
    expect((await t.crm.listStages()).map((stage) => stage.outcome)).toEqual(["open", "open", "won", "lost"]);
    expect(await t.crm.listUsers()).toMatchObject([{ name: "Ana Torres", role: "rep" }, { role: "manager" }, { id: "43" }, { id: "44", active: false }]);
    t.human();
    const deal = await t.crm.createDeal({ title: "Roof", contactId: "501", amount: 5, currency: "MXN" });
    expect(t.server.records.deals?.get(deal.id)?.properties).toMatchObject({ pipeline: "default", dealstage: "appointmentscheduled", deal_currency_code: "MXN" });
    await expect(setup({ pipelineId: "other" }).crm.listStages()).rejects.toThrow(/default \(Sales Pipeline\)/);
  });
});

describe("HubSpot: calls and limits", () => {
  it("sends the token, and never writes it or an email to the log or an error", async () => {
    const t = setup();
    t.server.failures.push({ status: 500, body: { message: "boom for laura@example.test" } });
    await t.crm.listContacts({ email: "laura@example.test" });
    expect(t.server.requests[0]?.headers.Authorization).toBe("Bearer secret-token");
    t.server.failures.push({ status: 401, body: { message: "Bad token for laura@example.test +15125550142" } });
    const error = await t.crm.listContacts({ email: "laura@example.test" }).then(() => "", (e: Error) => e.message);
    expect(error).toContain("answered 401");
    expect(`${error}${t.lines.join()}`).not.toMatch(/secret-token|laura@example|laura%40|5125550142/);
  });

  it("waits what a 429 asks, and gives up at once on the daily limit", async () => {
    const t = setup();
    t.server.failures.push({ status: 429, headers: { "retry-after": "3" } });
    await t.crm.listStages();
    expect(t.clock.waited).toEqual([3000]);
    const spent = setup();
    spent.server.failures.push({ status: 429, body: dailyLimit });
    await expect(spent.crm.listStages()).rejects.toThrow("429");
    expect(spent.server.requests).toHaveLength(1);
  });

  it("never repeats a create that may have worked, except when it was rate limited", async () => {
    const t = setup();
    t.human();
    t.server.failures.push(undefined, { status: 502 });
    await expect(t.crm.createTask({ title: "Call", target: { type: "contact", id: "501" } })).rejects.toThrow("502");
    expect(calls(t.server).filter((call) => call === "POST /crm/v3/objects/tasks")).toHaveLength(1);
    t.server.failures.push({ status: 429 });
    await t.crm.createTask({ title: "Call" });
    expect(calls(t.server).filter((call) => call === "POST /crm/v3/objects/tasks")).toHaveLength(3);
  });

  it("holds requests back to stay under the limit", async () => {
    const t = setup({ requestsPer10Seconds: 2 });
    for (let count = 0; count < 5; count += 1) await t.crm.listNotes({ type: "contact", id: "1" }).catch(() => undefined);
    expect(t.clock.waited).toEqual([10_000, 10_000]);
  });

  it("explains a duplicate contact", async () => {
    const t = setup();
    t.server.failures.push({ status: 409, body: duplicate });
    await expect(t.crm.createContact({ firstName: "Nora", email: "nora@example.test" })).rejects.toThrow(CrmValidationError);
  });

  it("needs a token", () => {
    expect(() => new HubSpotCrm({ accessToken: " " })).toThrow("access token");
  });
});
