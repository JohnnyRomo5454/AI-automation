/** What is particular to Pipedrive: the mapping, the account's custom fields and the calls. */
import { describe, expect, it } from "vitest";
import { createLogger, CrmValidationError, PipedriveCrm, type PipedriveOptions, WON_STAGE } from "../../../src/core/index.ts";
import validation from "../../fixtures/pipedrive/error-validation.json" with { type: "json" };
import byHand from "../../fixtures/pipedrive/person-typed-by-hand.json" with { type: "json" };
import { FakePipedrive } from "./fake-pipedrive.ts";
import { fakeClock } from "./fake-server.ts";

const at = () => new Date("2026-01-05T10:00:00Z");

function setup(options: Partial<PipedriveOptions> = {}) {
  const server = new FakePipedrive(at);
  const lines: string[] = [];
  const clock = fakeClock();
  const crm = new PipedriveCrm({
    apiToken: "secret-token",
    companyDomain: "acme",
    fetch: server.fetch,
    clock,
    now: at,
    retry: { random: () => 1 },
    logger: createLogger({ sink: (line) => void lines.push(String(line)) }),
    ...options,
  });
  const human = () => server.addPerson(byHand, byHand.id);
  return { crm, server, clock, lines, human };
}

const calls = (server: FakePipedrive) => server.requests.map((request) => `${request.method} ${request.path}`);

describe("Pipedrive: what people typed", () => {
  it("reads a person entered by hand", async () => {
    const t = setup();
    t.human();
    expect(await t.crm.getContact("501")).toMatchObject({
      firstName: "Nora",
      lastName: "Diaz",
      email: "nora.diaz@example.test",
      phone: "+15125550142",
      asStored: { email: "Nora.Diaz@example.test", phone: "(512) 555-0142" },
      ownerId: "902",
      doNotContact: false,
    });
    expect(await t.crm.listContacts({ phone: "512-555-0142" })).toHaveLength(1);
    expect(await t.crm.listContacts({ email: "nora.diaz@example.test" })).toHaveLength(1);
  });

  it("writes only what changed and keeps the other emails of the person", async () => {
    const t = setup();
    t.human();
    await t.crm.updateContact("501", { company: "Diaz Homes" });
    expect(t.server.persons.get("501")).toMatchObject({ phones: byHand.phones, emails: byHand.emails });
    await t.crm.updateContact("501", { email: "nora@new.test" });
    expect(t.server.persons.get("501")?.emails).toEqual([
      { value: "nora@new.test", primary: true },
      { value: "nora.home@example.test", primary: false, label: "home" },
    ]);
    await t.crm.updateContact("501", { email: null });
    expect(t.server.persons.get("501")?.emails).toEqual([{ value: "nora.home@example.test", primary: true, label: "home" }]);
  });

  it("sees the leads added in Pipedrive, also archived ones", async () => {
    const t = setup();
    t.human();
    t.server.addLead({ title: "Fence", person_id: 501 });
    t.server.addLead({ title: "Old roof", person_id: 501, is_archived: true });
    t.server.addLead({ title: "Company only", organization_id: 3 });
    const leads = await t.crm.listLeads();
    expect(leads).toHaveLength(2);
    expect(leads[0]).toMatchObject({ contactId: "501", status: "new", customFields: {} });
  });

  it("shows a captured lead in the leads inbox with a readable title", async () => {
    const t = setup();
    t.human();
    await t.crm.createLead({ contactId: "501", service: "Roof repair" });
    expect([...t.server.leads.values()][0]).toMatchObject({ title: "Nora Diaz - Roof repair", person_id: 501 });
  });

  it("marks a deal won as a status and keeps its stage", async () => {
    const t = setup();
    t.human();
    const deal = await t.crm.createDeal({ title: "Roof", contactId: "501", amount: 900, currency: "MXN" });
    expect(await t.crm.updateDeal(deal.id, { stageId: WON_STAGE })).toMatchObject({ stageId: WON_STAGE, currency: "MXN", closedAt: "2026-01-05T10:00:00.000Z" });
    expect(t.server.deals.get(deal.id)).toMatchObject({ status: "won", stage_id: 11 });
    expect(t.server.requests.filter((request) => request.method === "PATCH").at(-1)?.body).toEqual({ status: "won" });
  });

  it("books a meeting that shows in the calendar, and keeps what a person wrote on it", async () => {
    const t = setup();
    t.human();
    const visit = await t.crm.createAppointment({ contactId: "501", title: "Visit", startsAt: "2026-02-01T15:00:00Z", endsAt: "2026-02-01T16:30:00Z" });
    const row = t.server.activities.get(visit.id)!;
    expect(row).toMatchObject({ type: "meeting", due_date: "2026-02-01", due_time: "15:00", duration: "01:30" });
    row.note = "Bring the ladder";
    await t.crm.updateAppointment(visit.id, { status: "confirmed" });
    expect(row.note).toBe('Bring the ladder<br>[aa:{"status":"confirmed"}]');
    expect(await t.crm.listTasks()).toEqual([]);
  });
});

describe("Pipedrive: setup, calls and limits", () => {
  it("says which custom fields are missing, and works once they exist", async () => {
    const t = setup();
    t.server.failures.push({ body: { success: true, data: [] } });
    await expect(t.crm.listContacts()).rejects.toThrow("aa_company, aa_language");
    await expect(t.crm.listContacts()).resolves.toEqual([]);
  });

  it("sends the token only to Pipedrive and never writes it or an email to a log or an error", async () => {
    const t = setup();
    t.server.failures.push({ status: 500, body: { message: "boom for laura@example.test" } });
    await t.crm.listUsers();
    expect(t.server.requests[0]?.headers["x-api-token"]).toBe("secret-token");
    t.server.failures.push({ status: 400, body: { ...validation, message: "laura@example.test is not valid" } });
    const error = await t.crm.listStages().then(() => "", (e: Error) => e.message);
    expect(`${error}${t.lines.join()}`).not.toMatch(/secret-token|laura@example/);
    // A full address is accepted; anything else could send the token elsewhere.
    expect(() => setup({ companyDomain: "https://acme.pipedrive.com/" })).not.toThrow();
    expect(() => setup({ companyDomain: "evil.test/" })).toThrow(CrmValidationError);
    expect(() => setup({ apiToken: " " })).toThrow("API token");
  });

  it("never repeats a create that may have worked, except when it was rate limited", async () => {
    const t = setup();
    t.server.failures.push({ status: 502 });
    await expect(t.crm.createTask({ title: "Call" })).rejects.toThrow("502");
    expect(calls(t.server).filter((call) => call === "POST /api/v2/activities")).toHaveLength(1);
    const again = setup();
    again.server.failures.push({ status: 429 });
    await again.crm.createTask({ title: "Call" });
    expect(calls(again.server).filter((call) => call === "POST /api/v2/activities")).toHaveLength(2);
  });

  it("holds requests back to stay under the limit", async () => {
    const t = setup({ requestsPer2Seconds: 2 });
    await t.crm.listContacts();
    await t.crm.listContacts();
    await t.crm.listContacts();
    expect(t.clock.waited).toContain(2000);
  });

  it("names the pipelines when the configured one does not exist", async () => {
    const t = setup({ pipelineId: "9" });
    await expect(t.crm.listStages()).rejects.toThrow("1 (Sales), 2 (Old jobs)");
  });
});
