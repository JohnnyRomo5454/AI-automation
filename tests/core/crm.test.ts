import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  createCrm, CrmNotFoundError, CrmValidationError, MockCrm, normalizeEmail, normalizePhone, type CrmEvent,
} from "../../src/core/crm/index.js";

describe("normalize", () => {
  it.each([
    [" Laura@Example.TEST ", "laura@example.test"],
    ["not-an-email", undefined],
    ["a@b", undefined],
    ["a@b.test, c@d.test", undefined],
    ["", undefined],
    [undefined, undefined],
  ])("email %s -> %s", (raw, expected) => expect(normalizeEmail(raw)).toBe(expected));

  it.each([
    ["(305) 555-0101", "+13055550101"],
    ["1 305 555 0101", "+13055550101"],
    ["+52 55 5555 0101", "+525555550101"],
    ["+52 1 55 5555 0101", "+525555550101"],
    ["0052 55 5555 0101", "+525555550101"],
    ["305-555-0101 ext. 22", "+13055550101"],
    ["12345", undefined],
    ["call me", undefined],
    ["", undefined],
  ])("phone %s -> %s", (raw, expected) => expect(normalizePhone(raw)).toBe(expected));

  it("uses the configured country", () => {
    const mexico = { defaultCountryCode: "52" };
    expect(normalizePhone("55 5555 0101", mexico)).toBe("+525555550101");
    expect(normalizePhone("912 345 678", { defaultCountryCode: "51", nationalLength: 9 })).toBe("+51912345678");
  });
});

describe("MockCrm", () => {
  let time: Date;
  let crm: MockCrm;
  const laura = { firstName: "Laura", lastName: "Gomez", email: "Laura@Example.test", phone: "(305) 555-0101" };

  beforeEach(() => {
    time = new Date("2026-01-05T15:00:00Z");
    crm = new MockCrm({ now: () => time });
  });

  it("stores contacts normalized, with id and timestamps", async () => {
    const contact = await crm.createContact(laura);
    expect(contact).toMatchObject({
      id: "contact_1", email: "laura@example.test", phone: "+13055550101", tags: [], customFields: {},
      createdAt: "2026-01-05T15:00:00.000Z",
    });
  });

  it("finds contacts by email or phone, whatever the format", async () => {
    const { id } = await crm.createContact(laura);
    expect((await crm.findContact({ email: "LAURA@example.test" }))?.id).toBe(id);
    expect((await crm.findContact({ phone: "+1 305.555.0101" }))?.id).toBe(id);
    expect((await crm.findContact({ email: "new@example.test", phone: "3055550101" }))?.id).toBe(id);
    expect(await crm.findContact({ email: "other@example.test" })).toBeNull();
    expect(await crm.findContact({})).toBeNull();
  });

  it("does not match contacts that have neither email nor phone", async () => {
    await crm.createContact({ firstName: "No", lastName: "Data" });
    expect(await crm.findContact({ email: "bad", phone: "bad" })).toBeNull();
  });

  it("patches only the given fields; undefined clears", async () => {
    const { id } = await crm.createContact({ ...laura, company: "Blue Door" });
    time = new Date("2026-01-05T16:00:00Z");
    const updated = await crm.updateContact(id, { firstName: "Lau", company: undefined, tags: undefined });
    expect(updated).toMatchObject({ firstName: "Lau", email: "laura@example.test", updatedAt: time.toISOString() });
    expect(updated.company).toBeUndefined();
    expect(updated.tags).toEqual([]);
    expect(updated.createdAt).not.toBe(updated.updatedAt);
  });

  it("rejects bad data", async () => {
    await expect(crm.createContact({ ...laura, email: "nope" })).rejects.toThrow(CrmValidationError);
    await expect(crm.createContact({ ...laura, phone: "12" })).rejects.toThrow(CrmValidationError);
    const { id: contactId } = await crm.createContact(laura);
    await expect(
      crm.createDeal({ contactId, title: "x", amount: -1, currency: "USD", stageId: "stage_new" }),
    ).rejects.toThrow(CrmValidationError);
    await expect(
      crm.createAppointment({ contactId, title: "x", startsAt: "2026-01-06T10:00:00Z", endsAt: "2026-01-06T10:00:00Z" }),
    ).rejects.toThrow(CrmValidationError);
  });

  it("rejects references to missing records", async () => {
    await expect(crm.getContact("nope")).rejects.toThrow(new CrmNotFoundError("Contact", "nope"));
    await expect(crm.createLead({ contactId: "nope", source: "web" })).rejects.toThrow(CrmNotFoundError);
    await expect(crm.addNote({ about: { type: "deal", id: "nope" }, body: "x" })).rejects.toThrow(CrmNotFoundError);
    await expect(crm.createContact({ ...laura, ownerId: "nope" })).rejects.toThrow(CrmNotFoundError);
    await expect(crm.completeTask("nope")).rejects.toThrow(CrmNotFoundError);
  });

  it("returns copies, so callers cannot change stored data", async () => {
    const contact = await crm.createContact(laura);
    contact.tags.push("hacked");
    crm.snapshot().contacts[0]!.firstName = "Hacked";
    const users = await crm.listUsers();
    users[0]!.name = "Hacked";
    expect(await crm.getContact(contact.id)).toMatchObject({ firstName: "Laura", tags: [] });
    expect((await crm.listUsers())[0]?.name).toBe("Ana Torres");
  });

  it("filters leads by status, score, owner and dates", async () => {
    const { id: contactId } = await crm.createContact(laura);
    const first = await crm.createLead({ contactId, source: "web", ownerId: "user_1" });
    time = new Date("2026-01-06T15:00:00Z");
    const second = await crm.createLead({ contactId, source: "web", score: "hot" });
    await crm.updateLead(second.id, { status: "contacted" });
    const ids = async (filter: Parameters<MockCrm["listLeads"]>[0]) => (await crm.listLeads(filter)).map((l) => l.id);
    expect(await ids({})).toEqual([first.id, second.id]);
    expect(await ids({ status: "new" })).toEqual([first.id]);
    expect(await ids({ status: ["new", "contacted"] })).toHaveLength(2);
    expect(await ids({ score: "hot" })).toEqual([second.id]);
    expect(await ids({ ownerId: "user_1" })).toEqual([first.id]);
    expect(await ids({ createdFrom: "2026-01-06T15:00:00Z" })).toEqual([second.id]);
    expect(await ids({ createdTo: "2026-01-06T15:00:00Z" })).toEqual([first.id]);
  });

  it("closes a deal when it is won and reopens it", async () => {
    const { id: contactId } = await crm.createContact(laura);
    const moves: string[] = [];
    crm.on("deal.stage_changed", (e) => void moves.push(`${e.data.fromStageId}>${e.data.toStageId}`));
    const deal = await crm.createDeal({ contactId, title: "Site", amount: 900, currency: "USD", stageId: "stage_new" });
    expect(deal.closedAt).toBeUndefined();
    expect((await crm.updateDeal(deal.id, { stageId: "stage_won" })).closedAt).toBe(time.toISOString());
    expect((await crm.updateDeal(deal.id, { amount: 950 })).closedAt).toBe(time.toISOString());
    expect((await crm.updateDeal(deal.id, { stageId: "stage_proposal" })).closedAt).toBeUndefined();
    await crm.idle();
    expect(moves).toEqual(["stage_new>stage_won", "stage_won>stage_proposal"]);
  });

  it("handles notes, tasks and appointments", async () => {
    const { id: contactId } = await crm.createContact(laura);
    const about = { type: "contact", id: contactId } as const;
    await crm.addNote({ about, body: "Called" });
    expect(await crm.listNotes(about)).toMatchObject([{ body: "Called" }]);
    expect(await crm.listNotes({ type: "lead", id: contactId })).toEqual([]);

    const task = await crm.createTask({ title: "Call back", about, assigneeId: "user_1" });
    expect(await crm.listTasks({ completed: false, about })).toHaveLength(1);
    const done = await crm.completeTask(task.id);
    time = new Date("2026-01-09T00:00:00Z");
    expect((await crm.completeTask(task.id)).completedAt).toBe(done.completedAt);
    expect(await crm.listTasks({ completed: false })).toEqual([]);

    await crm.createAppointment({ contactId, title: "Late", startsAt: "2026-01-08T10:00:00Z", endsAt: "2026-01-08T10:30:00Z" });
    const early = await crm.createAppointment({ contactId, title: "Early", startsAt: "2026-01-07T10:00:00Z", endsAt: "2026-01-07T10:30:00Z" });
    expect(early.status).toBe("scheduled");
    expect((await crm.listAppointments()).map((a) => a.title)).toEqual(["Early", "Late"]);
    await crm.updateAppointment(early.id, { status: "no_show" });
    expect(await crm.listAppointments({ status: "no_show", startsTo: "2026-01-08T00:00:00Z" })).toHaveLength(1);
  });

  it("merges duplicates: primary wins, gaps are filled, history moves", async () => {
    const primary = await crm.createContact({ firstName: "Laura", lastName: "", email: "l@example.test", tags: ["vip"] });
    const duplicate = await crm.createContact({ ...laura, company: "Blue Door", tags: ["vip", "web"] });
    const lead = await crm.createLead({ contactId: duplicate.id, source: "web" });
    await crm.addNote({ about: { type: "contact", id: duplicate.id }, body: "History" });
    const merged = await crm.mergeContacts(primary.id, duplicate.id);
    expect(merged).toMatchObject({
      email: "l@example.test", lastName: "Gomez", phone: "+13055550101", company: "Blue Door", tags: ["vip", "web"],
    });
    expect((await crm.getLead(lead.id)).contactId).toBe(primary.id);
    expect(await crm.listNotes({ type: "contact", id: primary.id })).toHaveLength(1);
    await expect(crm.getContact(duplicate.id)).rejects.toThrow(CrmNotFoundError);
    await expect(crm.mergeContacts(primary.id, primary.id)).rejects.toThrow(CrmValidationError);
  });

  describe("events", () => {
    it("delivers by type and to '*', until unsubscribed", async () => {
      const typed = vi.fn();
      const all: CrmEvent[] = [];
      const stop = crm.on("contact.created", typed);
      crm.on("*", (event) => void all.push(event));
      const { id } = await crm.createContact(laura);
      await crm.updateContact(id, { firstName: "Lau" });
      await crm.idle();
      stop();
      await crm.createContact({ firstName: "Other", lastName: "" });
      await crm.idle();
      expect(typed).toHaveBeenCalledTimes(1);
      expect(all.map((e) => e.type)).toEqual(["contact.created", "contact.updated", "contact.created"]);
      expect(all[0]).toMatchObject({ occurredAt: time.toISOString(), data: { firstName: "Laura" } });
    });

    it("idle waits for chained handlers", async () => {
      crm.on("contact.created", async (e) => void (await crm.createLead({ contactId: e.data.id, source: "auto" })));
      crm.on("lead.created", async (e) => void (await crm.addNote({ about: { type: "lead", id: e.data.id }, body: "hi" })));
      await crm.createContact(laura);
      await crm.idle();
      expect(crm.snapshot().notes).toHaveLength(1);
    });

    it("a broken handler never breaks the operation, but is not hidden", async () => {
      crm.on("contact.created", () => { throw new Error("boom"); });
      await expect(crm.createContact(laura)).resolves.toBeDefined();
      await expect(crm.idle()).rejects.toThrow("CRM event handlers failed");
      await expect(crm.idle()).resolves.toBeUndefined();

      const onHandlerError = vi.fn();
      const other = new MockCrm({ onHandlerError });
      other.on("*", () => { throw new Error("boom"); });
      await other.createContact(laura);
      await other.idle();
      expect(onHandlerError).toHaveBeenCalledOnce();
    });
  });
});

describe("createCrm", () => {
  it("defaults to the mock and rejects unknown providers", () => {
    expect(createCrm({}).name).toBe("mock");
    expect(() => createCrm({ CRM_PROVIDER: "fax" })).toThrow(/fax/);
  });
});
