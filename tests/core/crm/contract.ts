/** What every CRM adapter does the same way. The mock sets the standard. */
import { describe, expect, it } from "vitest";
import { CrmNotFoundError, CrmValidationError, type CrmAdapter, type CrmEvent } from "../../../src/core/index.ts";

export interface Subject {
  crm: CrmAdapter;
  /** Moves the clock, so "oldest first" is testable. */
  advance: (ms: number) => void;
  /** An id no record has. */
  missing: string;
}

export function crmContract(name: string, make: () => Subject): void {
  const setup = async () => {
    const subject = make();
    const { crm, advance } = subject;
    const events: CrmEvent[] = [];
    crm.on("*", (event) => void events.push(event));
    const [ana, ben] = await crm.listUsers({ active: true });
    const stages = await crm.listStages();
    const stage = (outcome: "open" | "won" | "lost") => stages.find((item) => item.outcome === outcome)!.id;
    const laura = await crm.createContact({ firstName: "Laura", email: " Laura@Example.TEST ", phone: "(512) 555-0101", ownerId: ana!.id });
    advance(1000);
    return { ...subject, events, types: () => events.map((event) => event.type), ana: ana!.id, ben: ben!.id, stages, stage, laura };
  };

  describe(`${name}: contacts`, () => {
    it("creates with normalized email and phone, and finds them in any format", async () => {
      const { crm, laura, ana, missing } = await setup();
      expect(laura).toMatchObject({ firstName: "Laura", email: "laura@example.test", phone: "+15125550101", doNotContact: false, tags: [], customFields: {}, ownerId: ana });
      expect(await crm.getContact(laura.id)).toEqual(laura);
      expect(await crm.listContacts({ email: "LAURA@example.test" })).toHaveLength(1);
      expect(await crm.listContacts({ phone: "512 555 0101" })).toHaveLength(1);
      expect(await crm.listContacts({ email: "nobody@example.test" })).toEqual([]);
      await expect(crm.getContact(missing)).rejects.toThrow(CrmNotFoundError);
      await expect(crm.createContact({ firstName: " " })).rejects.toThrow(CrmValidationError);
      await expect(crm.createContact({ firstName: "Eve", ownerId: "nobody" })).rejects.toThrow(CrmNotFoundError);
    });

    it("lists all of them, oldest first", async () => {
      const { crm, advance, ben } = await setup();
      for (const firstName of ["Carlos", "Emma", "Nora", "Sam"]) {
        await crm.createContact({ firstName, ownerId: ben });
        advance(1000);
      }
      expect((await crm.listContacts()).map((item) => item.firstName)).toEqual(["Laura", "Carlos", "Emma", "Nora", "Sam"]);
      expect(await crm.listContacts({ ownerId: ben })).toHaveLength(4);
    });

    it("merges custom fields, replaces tags, clears with null and only reports real changes", async () => {
      const { crm, laura, types, events } = await setup();
      await crm.updateContact(laura.id, { customFields: { a: "1", n: 2 }, tags: ["vip", "old"], company: "Acme", language: "es", source: "web" });
      const next = await crm.updateContact(laura.id, { customFields: { b: true, a: null }, tags: ["new"], company: null, doNotContact: true });
      expect(next).toMatchObject({ customFields: { a: null, n: 2, b: true }, tags: ["new"], doNotContact: true, language: "es", source: "web" });
      expect(next).not.toHaveProperty("company");
      expect(await crm.getContact(laura.id)).toEqual(next);
      const before = events.length;
      await crm.updateContact(laura.id, { tags: ["new"] });
      expect(events).toHaveLength(before);
      expect(types()).toEqual(["contact.created", "contact.updated", "contact.updated"]);
    });
  });

  describe(`${name}: leads`, () => {
    it("keeps several per contact, filters and updates them", async () => {
      const { crm, laura, ben, advance, types, missing } = await setup();
      const first = await crm.createLead({ contactId: laura.id, message: "Leak in the roof", source: "web" });
      advance(1000);
      const second = await crm.createLead({ contactId: laura.id, ownerId: ben });
      expect(first).toMatchObject({ status: "new", message: "Leak in the roof", customFields: {} });
      expect(second.id).not.toBe(first.id);
      expect(await crm.getLead(first.id)).toEqual(first);
      expect((await crm.listLeads()).map((lead) => lead.id)).toEqual([first.id, second.id]);
      expect(await crm.listLeads({ contactId: laura.id, ownerId: ben })).toHaveLength(1);
      const updated = await crm.updateLead(first.id, { status: "qualified", score: "hot", customFields: { step: 1 } });
      expect(await crm.getLead(first.id)).toEqual(updated);
      expect(await crm.listLeads({ status: "qualified", score: "hot" })).toHaveLength(1);
      await expect(crm.getLead(missing)).rejects.toThrow(CrmNotFoundError);
      await expect(crm.createLead({ contactId: missing })).rejects.toThrow(CrmNotFoundError);
      expect(await crm.listLeads({ contactId: missing })).toEqual([]);
      expect(types().filter((type) => type.startsWith("lead."))).toEqual(["lead.created", "lead.created", "lead.updated"]);
    });

    it("does not lose a lead when two arrive at once", async () => {
      const { crm, laura } = await setup();
      await Promise.all([1, 2, 3].map(() => crm.createLead({ contactId: laura.id })));
      expect(new Set((await crm.listLeads()).map((lead) => lead.id)).size).toBe(3);
    });
  });

  describe(`${name}: deals`, () => {
    it("starts open, closes when won and reopens", async () => {
      const { crm, laura, stage, events, types } = await setup();
      const lead = await crm.createLead({ contactId: laura.id });
      const deal = await crm.createDeal({ title: "Roof", contactId: laura.id, leadId: lead.id, amount: 1200.5, currency: "USD" });
      expect(deal).toMatchObject({ stageId: stage("open"), leadId: lead.id, amount: 1200.5, currency: "USD", customFields: {} });
      expect(deal).not.toHaveProperty("closedAt");
      expect(await crm.getDeal(deal.id)).toEqual(deal);
      const won = await crm.updateDeal(deal.id, { stageId: stage("won"), customFields: { invoice_number: "A-1", invoice_total: 1300 } });
      expect(won.closedAt).toBeDefined();
      expect(await crm.getDeal(deal.id)).toEqual(won);
      expect(events.find((event) => event.type === "deal.stage_changed")).toMatchObject({ to: { outcome: "won" } });
      expect(await crm.updateDeal(deal.id, { stageId: stage("open") })).not.toHaveProperty("closedAt");
      expect(await crm.listDeals({ contactId: laura.id })).toHaveLength(1);
      expect(await crm.listDeals()).toHaveLength(1);
      expect(await crm.listDeals({ stageId: stage("won") })).toEqual([]);
      expect(types().filter((type) => type === "deal.stage_changed")).toHaveLength(2);
    });

    it("rejects what makes no sense", async () => {
      const { crm, laura, missing } = await setup();
      const base = { title: "Roof", contactId: laura.id, amount: 10, currency: "USD" };
      await expect(crm.createDeal({ ...base, amount: -1 })).rejects.toThrow(CrmValidationError);
      await expect(crm.createDeal({ ...base, stageId: "nope" })).rejects.toThrow(CrmNotFoundError);
      await expect(crm.createDeal({ ...base, contactId: missing })).rejects.toThrow(CrmNotFoundError);
      await expect(crm.getDeal(missing)).rejects.toThrow(CrmNotFoundError);
    });
  });

  describe(`${name}: notes and tasks`, () => {
    it("keeps the notes of a contact, its lead and its deal apart", async () => {
      const { crm, laura, ana, advance } = await setup();
      const lead = await crm.createLead({ contactId: laura.id });
      const deal = await crm.createDeal({ title: "Roof", contactId: laura.id, amount: 10, currency: "USD" });
      const body = 'Said "< $900" & left\nCall back';
      const note = await crm.createNote({ target: { type: "lead", id: lead.id }, body, authorId: ana });
      advance(1000);
      await crm.createNote({ target: { type: "contact", id: laura.id }, body: "About the person\n[aa:{\"lead\":\"x\"}]" });
      await crm.createNote({ target: { type: "deal", id: deal.id }, body: "About the deal" });
      expect(await crm.listNotes({ type: "lead", id: lead.id })).toEqual([note]);
      expect((await crm.listNotes({ type: "contact", id: laura.id })).map((item) => item.body)).toEqual(["About the person\n[aa:{\"lead\":\"x\"}]"]);
      expect((await crm.listNotes({ type: "deal", id: deal.id })).map((item) => item.body)).toEqual(["About the deal"]);
      await expect(crm.createNote({ target: { type: "lead", id: lead.id }, body: " " })).rejects.toThrow(CrmValidationError);
    });

    it("creates tasks with priority, date and owner, and completes them", async () => {
      const { crm, laura, ana, ben, advance, missing } = await setup();
      const lead = await crm.createLead({ contactId: laura.id });
      const target = { type: "lead" as const, id: lead.id };
      const task = await crm.createTask({ title: "Call now", description: "Hot lead", target, priority: "urgent", assigneeId: ana, dueAt: "2026-01-06T10:00:00-06:00" });
      expect(task).toMatchObject({ status: "open", priority: "urgent", dueAt: "2026-01-06T16:00:00.000Z", target, description: "Hot lead" });
      advance(1000);
      const loose = await crm.createTask({ title: "Order shingles", target: { type: "contact", id: laura.id } });
      expect(loose).toMatchObject({ priority: "normal" });
      expect(loose).not.toHaveProperty("dueAt");
      expect(loose).not.toHaveProperty("description");
      expect(await crm.getTask(task.id)).toEqual(task);
      expect(await crm.listTasks({ target })).toEqual([task]);
      expect(await crm.listTasks({ target: { type: "contact", id: laura.id } })).toEqual([loose]);
      expect(await crm.listTasks({ assigneeId: ana, status: "open" })).toEqual([task]);
      expect((await crm.listTasks()).map((item) => item.title)).toEqual(["Call now", "Order shingles"]);
      const done = await crm.updateTask(task.id, { status: "done", assigneeId: ben });
      expect(done).toMatchObject({ status: "done", assigneeId: ben, priority: "urgent" });
      expect(done.completedAt).toBeDefined();
      expect(await crm.updateTask(task.id, { status: "open" })).not.toHaveProperty("completedAt");
      await expect(crm.getTask(missing)).rejects.toThrow(CrmNotFoundError);
    });
  });

  describe(`${name}: appointments`, () => {
    it("books, confirms, filters and cancels", async () => {
      const { crm, laura, ana, types, missing } = await setup();
      const visit = await crm.createAppointment({ contactId: laura.id, ownerId: ana, title: "Roof check", startsAt: "2026-02-01T15:00:00Z", endsAt: "2026-02-01T16:00:00Z", location: "12 Oak St" });
      expect(visit).toMatchObject({ status: "scheduled", location: "12 Oak St", customFields: {} });
      expect(await crm.getAppointment(visit.id)).toEqual(visit);
      const confirmed = await crm.updateAppointment(visit.id, { status: "confirmed", customFields: { reminder: "sent" } });
      expect(confirmed).toMatchObject({ status: "confirmed", customFields: { reminder: "sent" } });
      expect(await crm.getAppointment(visit.id)).toEqual(confirmed);
      expect(await crm.listAppointments({ from: "2026-02-01T00:00:00Z", to: "2026-02-02T00:00:00Z" })).toHaveLength(1);
      expect(await crm.listAppointments({ from: "2026-02-02T00:00:00Z" })).toEqual([]);
      expect(await crm.listAppointments({ contactId: laura.id, status: "cancelled" })).toEqual([]);
      for (const status of ["completed", "no_show", "cancelled", "scheduled"] as const) {
        expect((await crm.updateAppointment(visit.id, { status })).status).toBe(status);
      }
      await expect(crm.updateAppointment(visit.id, { endsAt: "2026-01-01T00:00:00Z" })).rejects.toThrow(CrmValidationError);
      await expect(crm.getAppointment(missing)).rejects.toThrow(CrmNotFoundError);
      expect(types()).toContain("appointment.updated");
    });
  });

  describe(`${name}: users`, () => {
    it("lists them and says when one does not exist", async () => {
      const { crm, ana } = await setup();
      expect(await crm.getUser(ana)).toMatchObject({ id: ana, active: true });
      expect((await crm.listUsers()).length).toBeGreaterThan((await crm.listUsers({ active: true })).length - 1);
      await expect(crm.getUser("nobody")).rejects.toThrow(CrmNotFoundError);
    });
  });
}
