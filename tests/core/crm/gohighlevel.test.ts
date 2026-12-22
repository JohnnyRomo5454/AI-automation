/** What is particular to GoHighLevel: the mapping and what it cannot do. */
import { describe, expect, it } from "vitest";
import { createLogger, CrmNotFoundError, GHL_LOST_STAGE, GHL_WON_STAGE, GoHighLevelCrm, NotSupportedError, type GoHighLevelOptions } from "../../../src/core/index.ts";
import byHand from "../../fixtures/gohighlevel/contact-typed-by-hand.json" with { type: "json" };
import { FakeGoHighLevel } from "./fake-gohighlevel.ts";
import { fakeClock } from "./fake-server.ts";

function setup(options: Partial<GoHighLevelOptions> = {}) {
  const server = new FakeGoHighLevel(() => new Date("2026-01-05T10:00:00Z"));
  const lines: string[] = [];
  const crm = new GoHighLevelCrm({
    accessToken: "secret-token",
    locationId: "loc1",
    fetch: server.fetch,
    clock: fakeClock(),
    now: () => new Date("2026-01-05T10:00:00Z"),
    logger: createLogger({ sink: (line) => void lines.push(String(line)) }),
    ...options,
  });
  server.addContact(byHand);
  return { crm, server, lines };
}

const nora = byHand.id;

describe("GoHighLevel: mapping", () => {
  it("reads a contact typed by hand: do-not-disturb on one channel is enough", async () => {
    expect(await setup().crm.getContact(nora)).toMatchObject({ firstName: "Nora", tags: ["vip"], doNotContact: true, customFields: {} });
  });

  it("writes won and lost as a status and keeps the pipeline stage", async () => {
    const t = setup();
    const deal = await t.crm.createDeal({ title: "Roof", contactId: nora, amount: 10, currency: "USD" });
    await t.crm.updateDeal(deal.id, { stageId: GHL_WON_STAGE });
    const put = t.server.requests.filter((request) => request.method === "PUT").at(-1);
    expect(put?.body).toEqual({ pipelineId: "pipeSales01", status: "won" });
    expect(t.server.opportunities.get(deal.id)?.pipelineStageId).toBe("stageNew01");
    expect((await t.crm.updateDeal(deal.id, { stageId: GHL_LOST_STAGE })).stageId).toBe(GHL_LOST_STAGE);
    const born = await t.crm.createDeal({ title: "Gutter", contactId: nora, amount: 5, currency: "USD", stageId: GHL_WON_STAGE });
    expect(born).toMatchObject({ stageId: GHL_WON_STAGE });
    expect(born.closedAt).toBeDefined();
  });

  it("sends the calendar version and no automatic messages for appointments", async () => {
    const t = setup({ calendarId: "cal1" });
    await t.crm.createAppointment({ contactId: nora, title: "Visit", startsAt: "2026-02-01T15:00:00Z", endsAt: "2026-02-01T16:00:00Z" });
    const create = t.server.requests.find((request) => request.path === "/calendars/events/appointments");
    expect(create?.headers.Version).toBe("2021-04-15");
    expect(create?.body).toMatchObject({ toNotify: false, calendarId: "cal1", appointmentStatus: "new" });
  });

  it("keeps the data of two appointments changed at once", async () => {
    const t = setup({ calendarId: "cal1" });
    const book = (title: string) => t.crm.createAppointment({ contactId: nora, title, startsAt: "2026-02-01T15:00:00Z", endsAt: "2026-02-01T16:00:00Z" });
    const [first, second] = [await book("a"), await book("b")];
    await Promise.all([first, second].map((item) => t.crm.updateAppointment(item.id, { customFields: { reminded: item.title } })));
    expect((await t.crm.listAppointments({ contactId: nora })).map((item) => item.customFields.reminded)).toEqual(["a", "b"]);
  });

  it("does not take a note of the automation for one of the team", async () => {
    const t = setup();
    await t.crm.createNote({ target: { type: "contact", id: nora }, body: "Automatic" });
    await t.crm.createNote({ target: { type: "contact", id: nora }, body: "By Ana", authorId: "usrAna01" });
    expect((await t.crm.listNotes({ type: "contact", id: nora })).map((note) => note.authorId)).toEqual([undefined, "usrAna01"]);
  });

  it("maps roles and inactive users", async () => {
    expect(await setup().crm.listUsers()).toMatchObject([{ role: "rep", active: true }, { name: "Ben Carter", role: "admin" }, { active: false }]);
  });

  it("reads every page of contacts", async () => {
    const t = setup();
    for (let n = 0; n < 230; n += 1) t.server.addContact({ firstName: `Person ${n}` });
    expect(await t.crm.listContacts()).toHaveLength(231);
    expect(t.server.requests.filter((request) => request.path === "/contacts/")).toHaveLength(3);
  });
});

describe("GoHighLevel: what it cannot do, said clearly", () => {
  it("needs a calendar for appointments and an inbox for tasks about nobody", async () => {
    const t = setup();
    await expect(t.crm.createAppointment({ contactId: nora, title: "x", startsAt: "2026-02-01T15:00:00Z", endsAt: "2026-02-01T16:00:00Z" })).rejects.toThrow(/GOHIGHLEVEL_CALENDAR_ID/);
    await expect(t.crm.listAppointments()).rejects.toThrow(NotSupportedError);
    await expect(t.crm.createTask({ title: "Approve a reply" })).rejects.toThrow(/GOHIGHLEVEL_INBOX_CONTACT_ID/);
  });

  it("keeps tasks about nobody on the inbox contact", async () => {
    const t = setup({ inboxContactId: nora });
    const task = await t.crm.createTask({ title: "Approve a reply" });
    expect(task).not.toHaveProperty("target");
    expect(await t.crm.listTasks()).toEqual([task]);
    expect(await t.crm.listTasks({ target: { type: "contact", id: nora } })).toEqual([]);
  });

  it("has one currency", async () => {
    const t = setup();
    await expect(t.crm.createDeal({ title: "Roof", contactId: nora, amount: 10, currency: "MXN" })).rejects.toThrow(NotSupportedError);
    expect((await setup({ currency: "MXN" }).crm.createDeal({ title: "Roof", contactId: nora, amount: 10, currency: "MXN" })).currency).toBe("MXN");
  });

  it("says which custom fields and pipeline are missing", async () => {
    const t = setup();
    t.server.failures.push(undefined, { body: { customFields: [] } });
    await expect(t.crm.getContact(nora)).rejects.toThrow(/contact\.aa_leads, contact\.aa_appointments/);
    // Fixed in the account: the next call looks again.
    await expect(t.crm.getContact(nora)).resolves.toBeDefined();
    await expect(setup({ pipelineId: "other" }).crm.listStages()).rejects.toThrow(/pipeSales01 \(Sales\)/);
  });

  it("never puts a strange id in a URL, nor the token in the log", async () => {
    const t = setup();
    for (const id of ["../users", "a/b", ""]) await expect(t.crm.getContact(id)).rejects.toThrow(CrmNotFoundError);
    await expect(t.crm.getTask("no-dot")).rejects.toThrow(CrmNotFoundError);
    t.server.failures.push({ status: 503 });
    await t.crm.listStages();
    expect(t.lines.join()).not.toContain("secret-token");
    expect(t.server.requests.at(-1)?.headers).toMatchObject({ Authorization: "Bearer secret-token", Version: "2021-07-28" });
  });

  it("needs its keys", () => {
    expect(() => new GoHighLevelCrm({ accessToken: "x", locationId: " " })).toThrow("location id");
  });
});
