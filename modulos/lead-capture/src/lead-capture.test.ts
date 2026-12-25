import { describe, expect, it, vi } from "vitest";
import { createLogger, MERGED_INTO_FIELD, MockAi, MockCrm, type AiAdapter, type CrmSnapshot } from "../../../src/core/index.ts";
import facebookLead from "../fixtures/facebook-lead.json" with { type: "json" };
import facebookWebhook from "../fixtures/facebook-webhook.json" with { type: "json" };
import { LeadCapture, type CapturedLead, type CaptureResult, type LeadCaptureOptions } from "./index.ts";

const now = () => new Date("2026-01-05T10:00:00Z");
const silent = createLogger({ sink: () => undefined });

function setup(options: Partial<LeadCaptureOptions> & { seed?: Partial<CrmSnapshot> } = {}) {
  const { seed, ...rest } = options;
  const crm = new MockCrm({ now, logger: silent, ...(seed && { seed }) });
  const ai = new MockAi();
  const capture = new LeadCapture({ crm, ai, now, logger: silent, ...rest });
  const notes = () => crm.snapshot().notes.map((note) => note.body);
  return { crm, ai, capture, notes };
}

function captured(result: CaptureResult | undefined): CapturedLead {
  if (!result || result.status === "rejected") throw new Error(`Expected a captured lead, got ${JSON.stringify(result)}`);
  return result;
}

const laura = { name: "Laura Smith", email: "laura@example.test", phone: "(512) 555-0101" };

describe("a new lead", () => {
  it("creates contact, lead with owner, score and note", async () => {
    const { crm, capture, notes } = setup();
    const result = await capture.captureWebForm({ ...laura, service: "Roof", message: "How much is it?", zip: "78701" });
    expect(result).toMatchObject({ status: "created", ownerId: "user_ana", score: { label: "warm" } });
    const { contacts, leads, tasks } = crm.snapshot();
    expect(contacts).toMatchObject([
      { firstName: "Laura", lastName: "Smith", phone: "+15125550101", source: "web_form", ownerId: "user_ana" },
    ]);
    expect(leads).toMatchObject([{ status: "new", score: "warm", service: "Roof", ownerId: "user_ana" }]);
    expect(tasks).toEqual([]);
    expect(notes()).toHaveLength(1);
    expect(notes()[0]).toMatch(/Service: Roof[^]*zip: 78701[^]*AI score: warm \(\d+%\)\. Mentions "how much"/);
  });

  it("assigns in turns", async () => {
    const { capture } = setup();
    const owners: (string | undefined)[] = [];
    for (const n of [1, 2, 3, 4]) {
      owners.push(captured(await capture.captureWebForm({ email: `p${n}@example.test` })).ownerId);
    }
    expect(owners).toEqual(["user_ana", "user_ben", "user_carla", "user_ana"]);
  });

  it("a hot lead creates an urgent task for its owner", async () => {
    const { crm, capture } = setup();
    const result = captured(await capture.captureWebForm({ ...laura, message: "Urgent, call me" }));
    await expect(crm.getTask(result.taskId ?? "")).resolves.toMatchObject({
      title: "Contact hot lead: Laura Smith",
      priority: "urgent",
      assigneeId: result.ownerId,
      dueAt: "2026-01-05T10:15:00.000Z",
      target: { type: "lead", id: result.leadId },
    });
  });

  it("the hot lead rule can be turned off", async () => {
    const { crm, capture } = setup({ config: { hotLead: { createTask: false } } });
    await expect(capture.captureWebForm({ ...laura, message: "Urgent" })).resolves.not.toHaveProperty("taskId");
    expect(crm.snapshot().tasks).toEqual([]);
  });

  it("is saved even if nobody can take it", async () => {
    const { crm, capture, notes } = setup({ seed: { users: [] } });
    await expect(capture.captureWebForm({ ...laura, message: "Urgent" })).resolves.not.toHaveProperty("ownerId");
    expect(crm.snapshot().tasks).toHaveLength(1);
    expect(notes()[0]).toContain("Nobody was available");
  });
});

describe("a known person", () => {
  it.each([
    ["the same email in another style", { email: "LAURA@Example.test" }],
    ["the same phone in another format", { phone: "+1 512.555.0101" }],
  ])("is found by %s", async (_, entry) => {
    const { crm, capture } = setup();
    const first = captured(await capture.captureWebForm(laura));
    const second = captured(await capture.captureWebForm(entry));
    expect(second).toMatchObject({ status: "updated", contactId: first.contactId, leadId: first.leadId });
    expect(second.ownerId).toBe(first.ownerId);
    expect(crm.snapshot()).toMatchObject({ contacts: { length: 1 }, leads: { length: 1 }, notes: { length: 2 } });
  });

  it("gets the empty fields filled, and differences go to the note", async () => {
    const { crm, capture, notes } = setup();
    await capture.captureWebForm({ name: "Laura", phone: laura.phone, company: "Old Co" });
    await capture.captureWebForm({ ...laura, company: "New Co" });
    expect(crm.snapshot().contacts).toMatchObject([
      { firstName: "Laura", lastName: "Smith", email: "laura@example.test", company: "Old Co" },
    ]);
    expect(notes()[1]).toContain('New company: "New Co" (the contact has "Old Co")');
    expect(notes()[1]).not.toContain("New phone");
  });

  it("only goes up in score, and has a single open urgent task", async () => {
    const { crm, capture } = setup();
    const scores: unknown[] = [];
    for (const message of ["What is the price?", "Urgent!", "Still urgent!", "No rush"]) {
      await capture.captureWebForm({ ...laura, message });
      scores.push(crm.snapshot().leads[0]?.score);
    }
    expect(scores).toEqual(["warm", "hot", "hot", "hot"]);
    expect(crm.snapshot().tasks).toHaveLength(1);
  });

  it("gets a new lead when the previous one is closed", async () => {
    const { crm, capture } = setup();
    const first = captured(await capture.captureWebForm(laura));
    await crm.updateLead(first.leadId, { status: "converted" });
    const second = captured(await capture.captureWebForm(laura));
    expect(second).toMatchObject({ status: "updated", contactId: first.contactId, ownerId: first.ownerId });
    expect(second.leadId).not.toBe(first.leadId);
  });

  it("moves to another salesperson if theirs is not active anymore", async () => {
    const { crm, capture } = setup();
    const contact = await crm.createContact({ firstName: "Laura", email: laura.email, ownerId: "user_dan" });
    const result = captured(await capture.captureWebForm(laura));
    expect(result.ownerId).toBe("user_ana");
    await expect(crm.getContact(contact.id)).resolves.toMatchObject({ ownerId: "user_ana" });
  });

  it("warns when email and phone belong to two contacts", async () => {
    const { crm, capture, notes } = setup();
    const byEmail = await crm.createContact({ firstName: "Laura", email: laura.email });
    const byPhone = await crm.createContact({ firstName: "Tom", phone: laura.phone });
    await expect(capture.captureWebForm(laura)).resolves.toMatchObject({ contactId: byEmail.id });
    expect(notes()[0]).toContain(`Possible duplicate: ${byPhone.id}`);
  });

  it("does not take somebody else for the owner of a shared phone", async () => {
    const { crm, capture, notes } = setup();
    const known = await crm.createContact({ firstName: "Laura", lastName: "Smith", email: laura.email, phone: laura.phone });
    // The office phone. The answer must reach Marco and not Laura.
    const marco = captured(await capture.captureWebForm({ name: "Marco Ruiz", email: "marco@example.test", phone: laura.phone }));
    expect(marco.status).toBe("created");
    await expect(crm.getContact(marco.contactId)).resolves.toMatchObject({ firstName: "Marco", email: "marco@example.test" });
    expect(notes()[0]).toContain(`Possible duplicate: ${known.id}`);
    // The same person with a second address is still the same person.
    await expect(capture.captureWebForm({ name: "Laura Smith", email: "laura.smith@example.test", phone: laura.phone })).resolves.toMatchObject({ contactId: known.id });
    // With nothing but the phone there is one contact to answer to, and the note says who signed.
    await expect(capture.captureWebForm({ name: "Pedro Gil", phone: laura.phone, message: "Hi" })).resolves.toMatchObject({ contactId: known.id });
    expect(notes().at(-1)).toContain('They wrote as "Pedro Gil" (the contact is "Laura Smith")');
  });

  it("goes to the contact that was kept when it matches a merged duplicate", async () => {
    const { crm, capture } = setup();
    const kept = await crm.createContact({ firstName: "Laura", lastName: "Smith", email: "laura.smith@example.test" });
    const duplicate = await crm.createContact({ firstName: "Laura", email: laura.email, customFields: { [MERGED_INTO_FIELD]: kept.id } });
    const open = await crm.createLead({ contactId: duplicate.id, message: "Before" });
    await expect(capture.captureWebForm({ ...laura, phone: undefined })).resolves.toMatchObject({ status: "updated", contactId: kept.id, leadId: open.id });
    // Somebody deleted the one that was kept: the lead is not lost.
    const orphan = await crm.createContact({ firstName: "Tom", email: "tom@example.test", customFields: { [MERGED_INTO_FIELD]: "gone" } });
    await expect(capture.captureWebForm({ name: "Tom", email: "tom@example.test" })).resolves.toMatchObject({ contactId: orphan.id });
  });

  it("warns the team when the person asked not to be contacted", async () => {
    const { crm, capture, notes } = setup();
    await crm.createContact({ firstName: "Laura", email: laura.email, doNotContact: true });
    await capture.captureWebForm({ ...laura, message: "Urgent" });
    expect(notes()[0]).toContain("asked not to be contacted");
    expect(crm.snapshot().tasks[0]?.description).toContain("asked not to be contacted");
  });

  it("is not duplicated by two entries at the same time", async () => {
    const { crm, capture } = setup();
    const results = await Promise.all([capture.captureWebForm(laura), capture.captureWebForm(laura)]);
    expect(results.map((result) => result.status)).toEqual(["created", "updated"]);
    expect(crm.snapshot().contacts).toHaveLength(1);
  });

  it("is saved together with many others after an advert, with fair turns", async () => {
    const { crm, capture } = setup();
    let running = 0;
    let most = 0;
    const createContact = crm.createContact.bind(crm);
    crm.createContact = async (input) => {
      most = Math.max(most, ++running);
      await new Promise((resolve) => setTimeout(resolve, 2));
      running--;
      return createContact(input);
    };
    // Two of the twelve fill in the form twice, once with the email and once with the same phone.
    const people = Array.from({ length: 12 }, (_, i) => ({ name: `Person ${i}`, email: `person${i}@example.test`, phone: `512-555-01${10 + i}`, message: "How much is a repair?" }));
    const again = people.slice(0, 2).map(({ name, phone, message }) => ({ name, phone, message }));
    const results = await Promise.all([...people, ...again].map((form) => capture.captureWebForm(form)));
    expect(crm.snapshot().contacts).toHaveLength(12);
    expect(crm.snapshot().leads).toHaveLength(12);
    expect(results.slice(12).map(({ status }) => status)).toEqual(["updated", "updated"]);
    expect(most).toBe(5);
    const turns = new Map<string | undefined, number>();
    for (const { ownerId } of crm.snapshot().leads) turns.set(ownerId, (turns.get(ownerId) ?? 0) + 1);
    expect(Math.max(...turns.values()) - Math.min(...turns.values())).toBeLessThanOrEqual(1);
  });
});

describe("bad data", () => {
  it("rejects entries nobody could answer, and spam, without writing", async () => {
    const { crm, capture } = setup({ config: { form: { honeypot: "url" } } });
    const before = crm.snapshot();
    const none = { status: "rejected", reason: "no_contact_data" };
    await expect(capture.captureWebForm({ name: "Laura", message: "Hi" })).resolves.toEqual(none);
    await expect(capture.captureWebForm({ email: "nope", phone: "123" })).resolves.toEqual(none);
    await expect(capture.captureWebForm({ ...laura, url: "x" })).resolves.toEqual({ status: "rejected", reason: "spam" });
    expect(crm.snapshot()).toEqual(before);
  });

  it("keeps a doubtful phone and reports a wrong email", async () => {
    const { crm, capture, notes } = setup();
    await capture.captureWebForm({ email: "laura@gmail", phone: "555-0101" });
    expect(crm.snapshot().contacts).toMatchObject([{ firstName: "Unknown", phone: "555-0101" }]);
    expect(crm.snapshot().contacts[0]).not.toHaveProperty("email");
    expect(notes()[0]).toContain('Email looks wrong: "laura@gmail"');
    expect(notes()[0]).toContain('Phone could not be verified: "555-0101"');
  });
});

describe("AI step", () => {
  it("is not called when it is off or there is no message", async () => {
    const off = setup({ config: { ai: { enabled: false } } });
    await expect(off.capture.captureWebForm({ ...laura, message: "Urgent" })).resolves.not.toHaveProperty("score");
    expect(off.ai.usage().calls).toBe(0);
    expect(off.crm.snapshot().leads).toHaveLength(1);

    const empty = setup();
    await empty.capture.captureWebForm(laura);
    expect(empty.ai.usage().calls).toBe(0);
  });

  it.each<[string, AiAdapter["classify"]]>([
    ["fails", () => Promise.reject(new Error("overloaded"))],
    ["never answers", () => new Promise(() => undefined)],
  ])("the lead is saved when the AI %s", async (_, classify) => {
    const ai: AiAdapter = Object.assign(new MockAi(), { classify });
    const { crm, capture, notes } = setup({ ai, config: { ai: { timeoutMs: 20 } } });
    await expect(capture.captureWebForm({ ...laura, message: "Hi" })).resolves.toMatchObject({ status: "created" });
    expect(crm.snapshot().leads[0]).not.toHaveProperty("score");
    expect(notes()[0]).toContain("AI score not available");
  });

  it("asks a person to check a doubtful score", async () => {
    const { capture, notes } = setup();
    await capture.captureWebForm({ ...laura, message: "Hello" });
    expect(notes()[0]).toContain("Low confidence, please check");
  });
});

describe("Facebook", () => {
  it("saves the lead once, even if the webhook is repeated", async () => {
    const fetchFacebookLead = vi.fn(() => Promise.resolve(facebookLead));
    const { crm, capture } = setup({ fetchFacebookLead });
    const [first] = await capture.captureFacebook(facebookWebhook);
    expect(first?.result).toMatchObject({ status: "created", score: { label: "warm" } });
    expect(fetchFacebookLead).toHaveBeenCalledWith("200000000000001");

    const after = crm.snapshot();
    const [second] = await capture.captureFacebook(facebookWebhook);
    expect(second?.result).toEqual({
      status: "repeated",
      contactId: "contact_1",
      leadId: "lead_1",
      ownerId: "user_ana",
    });
    expect(crm.snapshot()).toEqual(after);
  });

  it("remembers every entry of the same person", async () => {
    const { capture } = setup();
    const send = (id: string) => capture.captureWebForm({ ...laura, submission_id: id });
    const statuses: string[] = [];
    for (const id of ["1", "2", "1", "2"]) statuses.push((await send(id)).status);
    expect(statuses).toEqual(["created", "updated", "repeated", "repeated"]);
  });

  it("one lead that fails does not stop the others", async () => {
    const webhook = {
      object: "page",
      entry: [{ changes: ["1", "2"].map((leadgen_id) => ({ field: "leadgen", value: { leadgen_id } })) }],
    };
    const fetchFacebookLead = (id: string) =>
      id === "1" ? Promise.reject(new Error("timeout")) : Promise.resolve({ ...facebookLead, id });
    const { capture } = setup({ fetchFacebookLead });
    const [bad, good] = await capture.captureFacebook(webhook);
    expect(bad).toMatchObject({ leadgenId: "1", error: { message: "timeout" } });
    expect(good?.result?.status).toBe("created");
  });

  it("says what is missing when it is not configured", async () => {
    await expect(setup().capture.captureFacebook(facebookWebhook)).rejects.toThrow("fetchFacebookLead");
  });
});

it("a CRM error reaches the caller, and sending the entry again completes it", async () => {
  const { crm, capture } = setup();
  const createNote = vi.spyOn(crm, "createNote").mockRejectedValueOnce(new Error("CRM down"));
  const entry = { ...laura, submission_id: "77", message: "Urgent" };
  await expect(capture.captureWebForm(entry)).rejects.toThrow("CRM down");
  createNote.mockRestore();
  await expect(capture.captureWebForm(entry)).resolves.toMatchObject({ status: "updated" });
  expect(crm.snapshot()).toMatchObject({
    contacts: { length: 1 },
    leads: [{ score: "hot" }],
    notes: { length: 1 },
    tasks: { length: 1 },
  });
});

describe("a contact reassigned by hand", () => {
  it("keeps the salesperson a person chose", async () => {
    const { crm, capture } = setup();
    const first = captured(await capture.captureWebForm(laura));
    await crm.updateContact(first.contactId, { ownerId: "user_maria" });
    await capture.captureWebForm(laura);
    await expect(crm.getContact(first.contactId)).resolves.toMatchObject({ ownerId: "user_maria" });
  });

  it("replaces an owner who is no longer active", async () => {
    const { crm, capture } = setup();
    const first = captured(await capture.captureWebForm(laura));
    await crm.updateContact(first.contactId, { ownerId: "user_dan" });
    const second = captured(await capture.captureWebForm(laura));
    await expect(crm.getContact(first.contactId)).resolves.toMatchObject({ ownerId: second.ownerId });
  });
});

describe("a person who writes again", () => {
  it("counts as a reply on the open lead, not on a new one", async () => {
    const { crm, capture } = setup();
    const first = captured(await capture.captureWebForm(laura));
    await expect(crm.getLead(first.leadId)).resolves.not.toHaveProperty("customFields.lead_replied_at");
    await capture.captureWebForm({ ...laura, message: "Still waiting" });
    await expect(crm.getLead(first.leadId)).resolves.toMatchObject({
      customFields: { lead_replied_at: now().toISOString() },
    });
  });
});
