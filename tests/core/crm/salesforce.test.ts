/** What is particular to Salesforce: the sign-in, SOQL, the mapping and the calls. */
import { describe, expect, it } from "vitest";
import { createLogger, CrmNotFoundError, CrmValidationError, NotSupportedError, SalesforceCrm, type SalesforceOptions } from "../../../src/core/index.ts";
import byHand from "../../fixtures/salesforce/contact-typed-by-hand.json" with { type: "json" };
import duplicate from "../../fixtures/salesforce/error-duplicate.json" with { type: "json" };
import tokenError from "../../fixtures/salesforce/error-token.json" with { type: "json" };
import { FakeSalesforce } from "./fake-salesforce.ts";
import { fakeClock } from "./fake-server.ts";

const at = () => new Date("2026-01-05T10:00:00Z");

function setup(options: Partial<SalesforceOptions> = {}, org: { multiCurrency?: boolean } = {}) {
  const server = new FakeSalesforce(at, org);
  const lines: string[] = [];
  const clock = fakeClock();
  const crm = new SalesforceCrm({
    instanceUrl: "https://acme.my.salesforce.com",
    clientId: "test-id",
    clientSecret: "secret-client",
    fetch: server.fetch,
    clock,
    now: at,
    retry: { random: () => 1 },
    logger: createLogger({ sink: (line) => void lines.push(String(line)) }),
    ...options,
  });
  const human = () => server.add("Contact", byHand, byHand.Id);
  return { crm, server, clock, lines, human };
}

const contactId = byHand.Id;

describe("Salesforce: sign-in", () => {
  it("uses client credentials, keeps the token and renews it when it is refused", async () => {
    const t = setup();
    await Promise.all([t.crm.listContacts(), t.crm.listUsers()]);
    expect(t.server.signIns).toHaveLength(1);
    expect(t.server.signIns[0]?.get("grant_type")).toBe("client_credentials");
    t.server.failures.push({ status: 401, body: [{ errorCode: "INVALID_SESSION_ID", message: "Session expired" }] });
    await t.crm.listContacts();
    expect(t.server.signIns).toHaveLength(2);
  });

  it("says what to check when it is refused, and sends the secret only to Salesforce", async () => {
    const t = setup({ fetch: async () => new Response(JSON.stringify(tokenError), { status: 400 }) });
    const error = await t.crm.listContacts().then(() => "", (e: Error) => e.message);
    expect(error).toContain("invalid_client");
    expect(`${error}${t.lines.join()}`).not.toContain("secret-client");
    expect(() => setup({ instanceUrl: "https://acme--test.sandbox.my.salesforce.com/" })).not.toThrow();
    for (const instanceUrl of ["http://acme.my.salesforce.com", "https://salesforce.com.evil.test", "https://evil.test/.salesforce.com"]) {
      expect(() => setup({ instanceUrl })).toThrow(CrmValidationError);
    }
  });
});

describe("Salesforce: what people typed", () => {
  it("reads a contact entered by hand, with its account and opt-out", async () => {
    const t = setup();
    t.human();
    expect(await t.crm.getContact(contactId)).toMatchObject({
      firstName: "Nora",
      email: "nora.diaz@example.test",
      phone: "+15125550142",
      asStored: { email: "Nora.Diaz@example.test", phone: "(512) 555-0142" },
      company: "Diaz Homes",
      doNotContact: true,
    });
    expect(await t.crm.listContacts({ email: "nora.diaz@example.test" })).toHaveLength(1);
  });

  it("cannot be tricked by quotes in a value", async () => {
    const t = setup();
    t.human();
    expect(await t.crm.listContacts({ email: "a' OR Email != 'x@example.test" })).toEqual([]);
    expect(t.server.queries.at(-1)).toContain("Email = 'a\\' or email != \\'x@example.test'");
    await expect(t.crm.getContact("003' OR Id != 'x")).rejects.toThrow(CrmNotFoundError);
  });

  it("links an opportunity to the contact and its account, and reads one made by hand", async () => {
    const t = setup();
    t.human();
    const deal = await t.crm.createDeal({ title: "Roof", contactId, amount: 900, currency: "USD" });
    expect(t.server.objects.get("Opportunity")?.get(deal.id)).toMatchObject({ AccountId: byHand.AccountId, CloseDate: "2026-02-04", StageName: "Prospecting" });
    expect([...t.server.objects.get("OpportunityContactRole")!.values()]).toMatchObject([{ OpportunityId: deal.id, ContactId: contactId, IsPrimary: true }]);
    const typed = t.server.add("Opportunity", { Name: "Fence", StageName: "Closed Won", Amount: 100, CloseDate: "2026-01-03" });
    t.server.add("OpportunityContactRole", { OpportunityId: typed.Id, ContactId: contactId, IsPrimary: true });
    expect(await t.crm.getDeal(typed.Id)).toMatchObject({ contactId, stageId: "Closed Won", closedAt: "2026-01-03T12:00:00.000Z" });
  });

  it("writes a captured lead into the Lead object and leaves hand-typed leads alone", async () => {
    const t = setup();
    t.human();
    const typed = t.server.add("Lead", { LastName: "Walk-in", Company: "Walk-in" });
    await t.crm.createLead({ contactId, message: "Leak" });
    expect([...t.server.objects.get("Lead")!.values()][1]).toMatchObject({ LastName: "Diaz", Company: "Diaz Homes", AA_Contact_Id__c: contactId });
    expect(await t.crm.listLeads()).toHaveLength(1);
    await expect(t.crm.getLead(typed.Id)).rejects.toThrow(CrmNotFoundError);
  });

  it("asks for multiple currencies before writing another one", async () => {
    const t = setup();
    t.human();
    await expect(t.crm.createDeal({ title: "Techo", contactId, amount: 900, currency: "MXN" })).rejects.toThrow(NotSupportedError);
    expect(t.server.objects.get("Opportunity")).toBeUndefined();
    const many = setup({ multiCurrency: true }, { multiCurrency: true });
    many.human();
    expect(await many.crm.createDeal({ title: "Techo", contactId, amount: 900, currency: "MXN" })).toMatchObject({ currency: "MXN" });
  });
});

describe("Salesforce: records that changed inside the org", () => {
  it("moves a deal out of a stage that is no longer active, and does not call it closed", async () => {
    const t = setup();
    t.human();
    const typed = t.server.add("Opportunity", { Name: "Old", StageName: "Retired stage", Amount: 5, CloseDate: "2026-02-01", AA_Contact_Id__c: contactId, IsClosed: false });
    expect(await t.crm.getDeal(typed.Id)).not.toHaveProperty("closedAt");
    expect(await t.crm.updateDeal(typed.Id, { stageId: "Prospecting" })).toMatchObject({ stageId: "Prospecting" });
    const lost = t.server.add("Opportunity", { Name: "Gone", StageName: "Retired stage", CloseDate: "2026-01-02", AA_Contact_Id__c: contactId, IsClosed: true });
    expect(await t.crm.getDeal(lost.Id)).toHaveProperty("closedAt");
  });

  it("reads a lead that was converted as converted", async () => {
    const t = setup();
    t.human();
    const lead = await t.crm.createLead({ contactId });
    t.server.objects.get("Lead")!.get(lead.id)!.IsConverted = true;
    expect(await t.crm.getLead(lead.id)).toMatchObject({ status: "converted" });
  });

  it("keeps the opportunity when the contact role is refused, so it is not created twice", async () => {
    const t = setup();
    t.human();
    const fetch = t.server.fetch;
    const refusing: typeof fetch = (input, init) =>
      new Request(input, init).url.endsWith("/OpportunityContactRole") ? Promise.resolve(new Response("[]", { status: 403 })) : fetch(input, init);
    const crm = setup({ fetch: refusing }).crm;
    const deal = await crm.createDeal({ title: "Roof", contactId, amount: 900, currency: "USD" });
    expect(deal).toMatchObject({ contactId, title: "Roof" });
    expect(t.server.objects.get("Opportunity")!.size).toBe(1);
  });
});

describe("Salesforce: refusals", () => {
  it("shows the error of the org and never repeats a create that may have worked", async () => {
    const t = setup();
    await t.crm.listUsers();
    t.server.failures.push({ status: 400, body: duplicate });
    await expect(t.crm.createContact({ firstName: "Nora" })).rejects.toThrow("DUPLICATES_DETECTED");
    t.server.failures.push({ status: 503 });
    await expect(t.crm.createContact({ firstName: "Nora" })).rejects.toThrow("503");
    expect(t.server.objects.get("Contact")).toBeUndefined();
  });
});
