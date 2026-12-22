import { describe, expect, it, vi } from "vitest";
import {
  createLogger,
  CrmNotFoundError,
  CrmValidationError,
  MockCrm,
  type CrmAdapter,
  type CrmEvent,
  type MockCrmOptions,
} from "../../../src/core/index.ts";

function setup(options: MockCrmOptions = {}) {
  let time = Date.parse("2026-01-05T10:00:00Z");
  const crm = new MockCrm({ now: () => new Date(time), ...options });
  const events: CrmEvent[] = [];
  crm.on("*", (event) => void events.push(event));
  return {
    crm,
    events,
    types: () => events.map((event) => event.type),
    advance: (ms: number) => void (time += ms),
  };
}

const newContact = (crm: CrmAdapter, extra = {}) => crm.createContact({ firstName: "Laura", ...extra });

describe("contacts", () => {
  it("creates with defaults, clock dates and normalized email and phone", async () => {
    const { crm } = setup();
    await expect(newContact(crm, { email: " Laura@Example.TEST ", phone: "(512) 555-0101" })).resolves.toEqual({
      id: "contact_1",
      firstName: "Laura",
      email: "laura@example.test",
      phone: "+15125550101",
      doNotContact: false,
      tags: [],
      customFields: {},
      createdAt: "2026-01-05T10:00:00.000Z",
      updatedAt: "2026-01-05T10:00:00.000Z",
    });
  });

  it("keeps a phone it cannot parse, and drops blank values", async () => {
    const { crm } = setup();
    const contact = await newContact(crm, { phone: " 555-0101 ", email: "  " });
    expect(contact.phone).toBe("555-0101");
    expect(contact).not.toHaveProperty("email");
  });

  it("finds by email or phone in any format, even in untidy seeded data", async () => {
    const { crm } = setup();
    await newContact(crm, { email: "laura@example.test", phone: "+15125550101" });
    await newContact(crm, { firstName: "Emma" });
    await expect(crm.listContacts({ email: "LAURA@example.test" })).resolves.toHaveLength(1);
    await expect(crm.listContacts({ phone: "512 555 0101" })).resolves.toHaveLength(1);
    await expect(crm.listContacts({ phone: "512 555 0101", email: "x@y.test" })).resolves.toEqual([]);
    await expect(crm.listContacts()).resolves.toHaveLength(2);

    const seed = crm.snapshot();
    for (const contact of seed.contacts) contact.phone = "(512) 555-0101";
    const dirty = new MockCrm({ seed });
    await expect(dirty.listContacts({ phone: "+15125550101" })).resolves.toHaveLength(2);
  });

  it("updates only what is given: null clears, custom fields merge, tags replace", async () => {
    const { crm, advance } = setup();
    const created = await newContact(crm, {
      company: "Acme",
      email: "a@b.test",
      tags: ["old"],
      customFields: { city: "Austin", size: 3 },
    });
    advance(1000);
    const updated = await crm.updateContact(created.id, {
      company: null,
      email: undefined,
      phone: "512-555-0101",
      tags: ["new"],
      customFields: { size: 4 },
    });
    expect(updated).not.toHaveProperty("company");
    expect(updated).toMatchObject({
      email: "a@b.test",
      phone: "+15125550101",
      tags: ["new"],
      customFields: { city: "Austin", size: 4 },
      createdAt: "2026-01-05T10:00:00.000Z",
      updatedAt: "2026-01-05T10:00:01.000Z",
    });
  });

  it("never changes id or creation date", async () => {
    const { crm } = setup();
    const { id, createdAt } = await newContact(crm);
    const changes = { id: "other", createdAt: "2000-01-01T00:00:00.000Z", firstName: "Lola" };
    await expect(crm.updateContact(id, changes)).resolves.toMatchObject({ id, createdAt, firstName: "Lola" });
  });

  it("requires a name and an existing owner", async () => {
    const { crm, events } = setup();
    await expect(newContact(crm, { firstName: " " })).rejects.toThrow(CrmValidationError);
    await expect(newContact(crm, { firstName: undefined })).rejects.toThrow(CrmValidationError);
    await expect(newContact(crm, { ownerId: "user_x" })).rejects.toThrow(CrmNotFoundError);
    expect(events).toEqual([]);
    expect(crm.snapshot().contacts).toEqual([]);
  });
});

describe("not found", () => {
  it.each<[string, (crm: CrmAdapter) => Promise<unknown>]>([
    ["contact", (crm) => crm.getContact("nope")],
    ["contact", (crm) => crm.updateContact("nope", {})],
    ["contact", (crm) => crm.createLead({ contactId: "nope" })],
    ["contact", (crm) => crm.createDeal({ contactId: "nope", title: "x", amount: 1, currency: "USD" })],
    ["contact", (crm) => crm.listNotes({ type: "contact", id: "nope" })],
    ["lead", (crm) => crm.getLead("nope")],
    ["lead", (crm) => crm.updateLead("nope", {})],
    ["lead", (crm) => crm.createNote({ target: { type: "lead", id: "nope" }, body: "x" })],
    ["deal", (crm) => crm.getDeal("nope")],
    ["deal", (crm) => crm.createTask({ title: "x", target: { type: "deal", id: "nope" } })],
    ["task", (crm) => crm.getTask("nope")],
    ["appointment", (crm) => crm.getAppointment("nope")],
    ["user", (crm) => crm.getUser("nope")],
  ])("%s: %s", async (entity, call) => {
    await expect(call(setup().crm)).rejects.toMatchObject({ name: "CrmNotFoundError", entity, id: "nope" });
  });
});

describe("leads", () => {
  it("creates, scores and filters", async () => {
    const { crm } = setup();
    const { id: contactId } = await newContact(crm);
    const first = await crm.createLead({ contactId, message: "Need a roof", ownerId: "user_ana" });
    await crm.createLead({ contactId, status: "contacted" });
    expect(first).toMatchObject({ id: "lead_1", status: "new", customFields: {} });

    await crm.updateLead(first.id, { score: "hot" });
    await expect(crm.listLeads({ score: "hot" })).resolves.toMatchObject([{ id: "lead_1" }]);
    await expect(crm.listLeads({ status: "contacted" })).resolves.toMatchObject([{ id: "lead_2" }]);
    await expect(crm.listLeads({ contactId, status: undefined })).resolves.toHaveLength(2);
  });
});

describe("deals", () => {
  const input = { title: "New roof", amount: 5000, currency: "USD" };

  it("starts in the first open stage and moves through the pipeline", async () => {
    const { crm, types, events, advance } = setup();
    const { id: contactId } = await newContact(crm);
    const deal = await crm.createDeal({ ...input, contactId });
    expect(deal.stageId).toBe("stage_new");
    expect(deal).not.toHaveProperty("closedAt");

    advance(1000);
    const won = await crm.updateDeal(deal.id, { stageId: "stage_won" });
    expect(won.closedAt).toBe("2026-01-05T10:00:01.000Z");
    expect(types()).toEqual(["contact.created", "deal.created", "deal.updated", "deal.stage_changed"]);
    expect(events.at(-1)).toMatchObject({
      from: { name: "New" },
      to: { outcome: "won" },
      record: { id: deal.id, stageId: "stage_won" },
      previous: { stageId: "stage_new" },
    });

    await expect(crm.updateDeal(deal.id, { stageId: "stage_proposal" })).resolves.not.toHaveProperty("closedAt");
  });

  it("does not send stage_changed when only the amount changes", async () => {
    const { crm, types } = setup();
    const { id: contactId } = await newContact(crm);
    const deal = await crm.createDeal({ ...input, contactId });
    await crm.updateDeal(deal.id, { amount: 6000 });
    expect(types()).not.toContain("deal.stage_changed");
  });

  it("sets closedAt when created already closed", async () => {
    const { crm } = setup();
    const { id: contactId } = await newContact(crm);
    await expect(crm.createDeal({ ...input, contactId, stageId: "stage_lost" })).resolves.toHaveProperty("closedAt");
  });

  it("rejects bad amounts and unknown stages, and leaves the deal as it was", async () => {
    const { crm } = setup();
    const { id: contactId } = await newContact(crm);
    const deal = await crm.createDeal({ ...input, contactId });
    await expect(crm.updateDeal(deal.id, { amount: -1 })).rejects.toThrow(CrmValidationError);
    await expect(crm.updateDeal(deal.id, { amount: Number.NaN })).rejects.toThrow(CrmValidationError);
    await expect(crm.updateDeal(deal.id, { stageId: "nope" })).rejects.toThrow(CrmNotFoundError);
    await expect(crm.getDeal(deal.id)).resolves.toEqual(deal);
  });

  it("lists stages in pipeline order", async () => {
    const { crm } = setup();
    const stages = await crm.listStages();
    expect(stages.map((stage) => stage.name)).toEqual(["New", "Contacted", "Proposal", "Won", "Lost"]);
  });
});

describe("notes and tasks", () => {
  it("keeps the notes of each record apart, oldest first", async () => {
    const { crm, advance } = setup();
    const { id } = await newContact(crm);
    const lead = await crm.createLead({ contactId: id });
    await crm.createNote({ target: { type: "contact", id }, body: "one" });
    advance(1000);
    await crm.createNote({ target: { type: "contact", id }, body: "two" });
    await crm.createNote({ target: { type: "lead", id: lead.id }, body: "other" });
    const notes = await crm.listNotes({ type: "contact", id });
    expect(notes.map((note) => note.body)).toEqual(["one", "two"]);
    await expect(crm.createNote({ target: { type: "contact", id }, body: " " })).rejects.toThrow(CrmValidationError);
  });

  it("completes and reopens a task", async () => {
    const { crm } = setup();
    const target = { type: "contact", id: (await newContact(crm)).id } as const;
    const task = await crm.createTask({ title: "Call", target, assigneeId: "user_ben", dueAt: "2026-01-05T12:00:00-05:00" });
    expect(task).toMatchObject({ priority: "normal", status: "open", dueAt: "2026-01-05T17:00:00.000Z" });

    await expect(crm.updateTask(task.id, { status: "done" })).resolves.toHaveProperty("completedAt");
    await expect(crm.listTasks({ status: "open" })).resolves.toEqual([]);
    await expect(crm.listTasks({ target, assigneeId: "user_ben" })).resolves.toHaveLength(1);
    await expect(crm.updateTask(task.id, { status: "open" })).resolves.not.toHaveProperty("completedAt");
    await expect(crm.createTask({ title: "x", dueAt: "someday" })).rejects.toThrow(CrmValidationError);
  });
});

describe("appointments", () => {
  it("compares dates across time zones and filters by range", async () => {
    const { crm } = setup();
    const { id: contactId } = await newContact(crm);
    const visit = await crm.createAppointment({
      contactId,
      title: "Visit",
      startsAt: "2026-01-06T09:00:00-05:00",
      endsAt: "2026-01-06T15:00:00Z",
    });
    expect(visit).toMatchObject({ status: "scheduled", startsAt: "2026-01-06T14:00:00.000Z" });
    await expect(crm.listAppointments({ from: "2026-01-06T14:00:00Z" })).resolves.toHaveLength(1);
    await expect(crm.listAppointments({ to: "2026-01-06T14:00:00Z" })).resolves.toHaveLength(0);
    await crm.updateAppointment(visit.id, { status: "no_show" });
    await expect(crm.listAppointments({ status: "no_show" })).resolves.toHaveLength(1);
  });

  it("must end after it starts", async () => {
    const { crm } = setup();
    const { id: contactId } = await newContact(crm);
    const at = "2026-01-06T09:00:00Z";
    await expect(crm.createAppointment({ contactId, title: "x", startsAt: at, endsAt: at })).rejects.toThrow(
      CrmValidationError,
    );
  });
});

describe("users", () => {
  it("filters active users", async () => {
    const { crm } = setup();
    const active = await crm.listUsers({ active: true });
    expect(active.map((user) => user.id)).not.toContain("user_dan");
    await expect(crm.listUsers()).resolves.toHaveLength(active.length + 1);
  });
});

describe("events", () => {
  it("delivers by type, narrows the payload, and stops after unsubscribing", async () => {
    const { crm } = setup();
    const names: string[] = [];
    const off = crm.on("contact.updated", ({ record, previous }) => {
      names.push(`${previous.firstName} -> ${record.firstName}`);
    });
    const { id } = await newContact(crm);
    await crm.updateContact(id, { firstName: "Lola" });
    off();
    await crm.updateContact(id, { firstName: "Lucy" });
    expect(names).toEqual(["Laura -> Lola"]);
  });

  it("does not emit or touch updatedAt when nothing changed", async () => {
    const { crm, types, advance } = setup();
    const contact = await newContact(crm, { phone: "+15125550101" });
    advance(1000);
    await expect(crm.updateContact(contact.id, { phone: "(512) 555-0101" })).resolves.toEqual(contact);
    expect(types()).toEqual(["contact.created"]);
  });

  it("logs a failing handler, runs the rest and keeps the write", async () => {
    const lines: string[] = [];
    const { crm, types } = setup({ logger: createLogger({ level: "debug", sink: (line) => lines.push(line) }) });
    crm.on("contact.created", () => {
      throw new Error("boom");
    });
    await expect(newContact(crm)).resolves.toMatchObject({ id: "contact_1" });
    expect(types()).toEqual(["contact.created"]);
    expect(lines[0]).toContain("boom");
  });

  it("waits for async handlers", async () => {
    const { crm } = setup();
    const done = vi.fn();
    crm.on("contact.created", async () => {
      await new Promise((resolve) => setImmediate(resolve));
      done();
    });
    await newContact(crm);
    expect(done).toHaveBeenCalledOnce();
  });
});

describe("isolation", () => {
  it("returns copies: changing a result, an input or an event does not change the CRM", async () => {
    const { crm } = setup();
    crm.on("contact.created", ({ record }) => void record.tags.push("event"));
    const tags = ["a"];
    const contact = await newContact(crm, { tags });
    tags.push("input");
    contact.tags.push("result");
    (await crm.getContact(contact.id)).tags.push("get");
    (await crm.listContacts())[0]?.tags.push("list");
    crm.snapshot().contacts[0]?.tags.push("snapshot");
    await expect(crm.getContact(contact.id)).resolves.toMatchObject({ tags: ["a"] });
  });

  it("two CRMs share nothing", async () => {
    const [a, b] = [new MockCrm(), new MockCrm()];
    await newContact(a);
    await expect(b.listContacts()).resolves.toEqual([]);
  });

  it("a snapshot can seed another CRM without repeating ids", async () => {
    const { crm } = setup();
    await newContact(crm);
    const copy = new MockCrm({ seed: crm.snapshot() });
    expect(copy.snapshot()).toEqual(crm.snapshot());
    await expect(newContact(copy)).resolves.toMatchObject({ id: "contact_2" });
  });
});
