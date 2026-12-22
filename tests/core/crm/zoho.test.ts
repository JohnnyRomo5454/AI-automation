/** What is particular to Zoho: the sign-in, the mapping and the calls. */
import { describe, expect, it } from "vitest";
import { createLogger, CrmNotFoundError, CrmValidationError, ZohoCrm, type ZohoOptions } from "../../../src/core/index.ts";
import byHand from "../../fixtures/zoho/contact-typed-by-hand.json" with { type: "json" };
import duplicate from "../../fixtures/zoho/error-duplicate.json" with { type: "json" };
import tokenError from "../../fixtures/zoho/token-error.json" with { type: "json" };
import { fakeClock } from "./fake-server.ts";
import { FakeZoho } from "./fake-zoho.ts";

const at = () => new Date("2026-01-05T10:00:00Z");

function setup(options: Partial<ZohoOptions> = {}) {
  const server = new FakeZoho(at);
  const lines: string[] = [];
  const clock = fakeClock();
  const crm = new ZohoCrm({
    clientId: "test-id",
    clientSecret: "secret-client",
    refreshToken: "secret-refresh",
    fetch: server.fetch,
    clock,
    now: at,
    retry: { random: () => 1 },
    logger: createLogger({ sink: (line) => void lines.push(String(line)) }),
    ...options,
  });
  const human = () => server.add("Contacts", byHand, byHand.id);
  return { crm, server, clock, lines, human };
}

describe("Zoho: sign-in", () => {
  it("asks for one token, keeps it for its hour and then asks again", async () => {
    const t = setup();
    await Promise.all([t.crm.listContacts(), t.crm.listUsers(), t.crm.listDeals()]);
    expect(t.server.signIns).toHaveLength(1);
    expect(t.server.signIns[0]?.get("grant_type")).toBe("refresh_token");
    expect(t.server.requests[0]?.headers.Authorization).toBe("Zoho-oauthtoken 1000.fake-access-token");
    await t.clock.sleep(3_600_000);
    await t.crm.listContacts();
    expect(t.server.signIns).toHaveLength(2);
  });

  it("signs in again when a token is refused early, even for a create", async () => {
    const t = setup();
    await t.crm.listUsers();
    t.server.failures.push({ status: 401, body: { code: "INVALID_TOKEN", message: "invalid oauth token" } });
    await t.crm.createContact({ firstName: "Nora" });
    expect(t.server.signIns).toHaveLength(2);
    expect(t.server.records.Contacts.size).toBe(1);
  });

  it("says what to check when the sign-in is refused, without showing secrets", async () => {
    const t = setup({ fetch: async () => new Response(JSON.stringify(tokenError), { status: 200 }) });
    const error = await t.crm.listContacts().then(() => "", (e: Error) => e.message);
    expect(error).toContain("invalid_code");
    expect(error).toContain("ZOHO_");
    expect(`${error}${t.lines.join()}`).not.toMatch(/secret-client|secret-refresh/);
  });

  it("sends the secrets only to Zoho", () => {
    expect(() => setup({ accountsUrl: "https://accounts.zoho.eu/" })).not.toThrow();
    expect(() => setup({ accountsUrl: "https://accounts.zoho.com.evil.test" })).toThrow(CrmValidationError);
    expect(() => setup({ refreshToken: " " })).toThrow("refresh token");
  });
});

describe("Zoho: what people typed", () => {
  it("reads a contact entered by hand: one name, a linked company and the opt-out", async () => {
    const t = setup();
    t.human();
    const contact = await t.crm.getContact("501");
    expect(contact).toMatchObject({
      firstName: "Diaz",
      email: "nora.diaz@example.test",
      phone: "+15125550142",
      company: "Diaz Homes",
      ownerId: "802",
      doNotContact: true,
      createdAt: "2026-01-02T09:00:00.000Z",
    });
    expect(contact).not.toHaveProperty("lastName");
    expect(await t.crm.listContacts({ phone: "512 555 0142" })).toHaveLength(1);
    await t.crm.updateContact("501", { tags: ["vip"] });
    expect(t.server.records.Contacts.get("501")).toMatchObject({ Email: "Nora.Diaz@example.test", Phone: "(512) 555-0142", AA_Tags: "vip" });
  });

  it("finds a contact made a moment ago, before search has indexed it", async () => {
    const t = setup();
    await t.crm.createContact({ firstName: "Nora", email: "nora@example.test" });
    t.server.failures.push({ status: 204 });
    expect(await t.crm.listContacts({ email: "nora@example.test" })).toHaveLength(1);
  });

  it("leaves alone the leads typed into Zoho, which are not contacts yet", async () => {
    const t = setup();
    const row = t.server.add("Leads", { Last_Name: "Walk-in", Company: "Walk-in" });
    expect(await t.crm.listLeads()).toEqual([]);
    await expect(t.crm.getLead(row.id)).rejects.toThrow(CrmNotFoundError);
  });

  it("writes a captured lead into the Leads module with the person on it", async () => {
    const t = setup();
    t.human();
    await t.crm.createLead({ contactId: "501", message: "Leak" });
    expect([...t.server.records.Leads.values()][0]).toMatchObject({ Last_Name: "Diaz", Company: "Diaz Homes", Email: "nora.diaz@example.test", AA_Contact_Id: "501" });
  });

  it("takes the stages from the pipeline and closes a deal", async () => {
    const t = setup();
    t.human();
    expect((await t.crm.listStages()).map((stage) => stage.outcome)).toEqual(["open", "open", "won", "lost"]);
    const deal = await t.crm.createDeal({ title: "Roof", contactId: "501", amount: 900, currency: "USD" });
    const row = t.server.records.Deals.get(deal.id)!;
    expect(row).toMatchObject({ Stage: "Qualification", Pipeline: "Standard (Standard)", Closing_Date: "2026-02-04", Contact_Name: { id: "501" } });
    expect(row).not.toHaveProperty("Currency");
    await t.crm.updateDeal(deal.id, { stageId: "Closed Won" });
    expect(row).toMatchObject({ Closing_Date: "2026-01-05" });
    // Closed by a person in Zoho: only the day is known.
    row.AA_Closed_At = null;
    expect((await t.crm.getDeal(deal.id)).closedAt).toBe("2026-01-05T12:00:00.000Z");
  });

  it("names the pipelines when the configured one does not exist", async () => {
    await expect(setup({ pipeline: "Nope" }).crm.listStages()).rejects.toThrow("Standard (Standard)");
  });
});

describe("Zoho: refusals", () => {
  it("explains a record refused inside a successful answer", async () => {
    const t = setup();
    await t.crm.listUsers();
    t.server.failures.push({ status: 207, body: duplicate });
    await expect(t.crm.createContact({ firstName: "Nora" })).rejects.toThrow("DUPLICATE_DATA duplicate data (Email)");
  });

  it("never repeats a create that may have worked", async () => {
    const t = setup();
    await t.crm.listUsers();
    t.server.failures.push({ status: 502 });
    await expect(t.crm.createTask({ title: "Call" })).rejects.toThrow("502");
    expect(t.server.requests.filter((request) => request.method === "POST")).toHaveLength(1);
  });
});
