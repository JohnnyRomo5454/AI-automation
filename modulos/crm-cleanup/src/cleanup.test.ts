import { describe, expect, it } from "vitest";
import { createLogger, MERGED_INTO_FIELD, MockAi, MockCrm, oneTypoApart, properName, type AiAdapter, type Contact, type Extraction, type FieldSpec } from "../../../src/core/index.ts";
import example from "../config.example.json" with { type: "json" };
import { CrmCleanup, parseConfig, planCsv, renderPlan } from "./index.ts";

const logger = createLogger({ sink: () => undefined });
const at = (day: number) => `2026-01-${String(day).padStart(2, "0")}T12:00:00.000Z`;

function contact(id: string, firstName: string, extra: Partial<Contact> = {}): Contact {
  return { id, firstName, doNotContact: false, tags: [], customFields: {}, createdAt: at(1), updatedAt: at(1), ...extra };
}

/** Seeded data is loaded as it is, the way a messy CRM has it. */
function setup(contacts: Contact[], options: { config?: unknown; ai?: Partial<AiAdapter> } = {}) {
  const crm = new MockCrm({ seed: { contacts }, logger });
  const mock = new MockAi();
  const ai = Object.assign(mock, options.ai);
  const cleanup = new CrmCleanup({ crm, ai, logger, config: options.config ?? example });
  return { crm, ai, cleanup };
}

const changes = (plan: Awaited<ReturnType<CrmCleanup["plan"]>>) => plan.changes.map((change) => [change.contactId, change.field, change.to, change.kind]);

describe("names", () => {
  it.each([
    ["jOHN", "jOHN"],
    ["  maria   lopez ", "Maria Lopez"],
    ["JUAN DE LA CRUZ", "Juan de la Cruz"],
    ["o'brien", "O'Brien"],
    ["anne-marie", "Anne-Marie"],
    ["mcdonald", "McDonald"],
    ["DeShawn", "DeShawn"],
    ["smith jr.", "Smith Jr."],
    ["JO", "JO"],
  ])("writes %j as %j", (value, expected) => {
    expect(properName(value)).toBe(expected);
  });

  it("allows one typo, not two", () => {
    expect(oneTypoApart("jonhson", "johnson")).toBe(true);
    expect(oneTypoApart("smith", "smyth")).toBe(true);
    expect(oneTypoApart("smith", "smit")).toBe(true);
    expect(oneTypoApart("smith", "smythe")).toBe(false);
  });
});

describe("a large CRM", () => {
  const people = ["Laura", "Marco", "Ana", "Omar", "Priya", "Tom", "Grace", "Victor"];
  const last = (index: number): string => [...String(index)].map((digit) => "bcdfglmnrs"[Number(digit)]! + "aeiou"[Number(digit) % 5]!).join("");

  it("is read in seconds: many people share a name, and they are not compared one by one", async () => {
    const contacts = Array.from({ length: 12_000 }, (_, i) => contact(`c${i}`, people[i % 8]!, { lastName: last(i), email: `p${i}@example.test`, phone: `+1512${String(5_550_000 + i)}`, company: "x", language: "en" }));
    contacts.push(contact("again", "Laura", { lastName: last(8), email: "p8@example.test", company: "x", language: "en" }));
    const { duplicates } = await setup(contacts).cleanup.plan();
    expect(duplicates.filter(({ confidence }) => confidence === "strong")).toMatchObject([{ contactIds: ["c8", "again"], matchedOn: ["email", "name"] }]);
  });

  it("does not spend the AI on everybody: it starts with what changed last, and says what is left", async () => {
    let asked = 0;
    const ai: Partial<AiAdapter> = {
      extract: async () => {
        asked++;
        return { company: null } as never;
      },
    };
    const contacts = Array.from({ length: 30 }, (_, i) => contact(`c${i}`, people[i % 8]!, { lastName: last(i), updatedAt: at(1 + (i % 28)), language: "en" }));
    const t = setup(contacts, { ai, config: { ...example, suggestions: { ...example.suggestions, maxContacts: 5 } } });
    for (const { id } of contacts) await t.crm.createLead({ contactId: id, message: `I work at Company ${id}` });
    const reads: string[] = [];
    const listNotes = t.crm.listNotes.bind(t.crm);
    t.crm.listNotes = (target) => {
      if (target.type === "contact") reads.push(target.id);
      return listNotes(target);
    };
    const plan = await t.cleanup.plan();
    expect(asked).toBe(5);
    expect(reads.sort()).toEqual(["c23", "c24", "c25", "c26", "c27"]);
    expect(plan.unread).toBe(25);
    expect(renderPlan(plan)).toContain("25 contacts without a company or a language were not read this time");
  });
});

describe("format", () => {
  it("fixes phones, emails and capitals, and reports what it cannot fix", async () => {
    const t = setup([
      contact("c1", "LAURA", { lastName: "smith", email: " Laura@Example.TEST ", phone: "(512) 555-0101", company: "x", language: "en" }),
      contact("c2", "Ben", { email: "ben at example", phone: "555-12", company: "x", language: "en" }),
    ]);
    const plan = await t.cleanup.plan();
    expect(changes(plan)).toEqual([
      ["c1", "firstName", "Laura", "format"],
      ["c1", "lastName", "Smith", "format"],
      ["c1", "email", "laura@example.test", "format"],
      ["c1", "phone", "+15125550101", "format"],
    ]);
    expect(plan.issues.map((issue) => [issue.contactId, issue.field])).toEqual([["c2", "email"], ["c2", "phone"]]);
  });

  it("uses the country of the business for numbers without a code", async () => {
    const t = setup([contact("c1", "Ana", { phone: "55 1234 5678" })], { config: { phone: { countryCode: "52" } } });
    expect(changes(await t.cleanup.plan())).toContainEqual(["c1", "phone", "+525512345678", "format"]);
  });
});

describe("duplicates", () => {
  const groups = async (contacts: Contact[]) => (await setup(contacts).cleanup.plan()).duplicates.map((group) => [group.confidence, group.contactIds]);

  it("matches email and phone however they are written", async () => {
    expect(
      await groups([
        contact("c1", "Laura", { lastName: "Smith", email: "laura@example.test" }),
        contact("c2", "laura", { email: "LAURA@example.test", phone: "512-555-0101" }),
        contact("c3", "Laura", { lastName: "Smith", phone: "+1 (512) 555-0101" }),
      ]),
    ).toEqual([["strong", ["c1", "c2", "c3"]]]);
  });

  it("asks a person when a family or a company shares a phone or a mailbox", async () => {
    expect(
      await groups([
        contact("c1", "Laura", { lastName: "Smith", phone: "5125550101" }),
        contact("c2", "Peter", { lastName: "Smith", phone: "5125550101" }),
        contact("c3", "Ana", { lastName: "Ruiz", email: "info@example.test" }),
        contact("c4", "Ana", { lastName: "Ruiz", email: "info@example.test" }),
      ]),
    ).toEqual([["review", ["c1", "c2"]], ["review", ["c3", "c4"]]]);
  });

  it("does not join two people through a contact without a last name", async () => {
    const found = await groups([
      contact("c1", "Laura", { phone: "5125550101" }),
      contact("c2", "Laura", { lastName: "Smith", phone: "5125550101" }),
      contact("c3", "Laura", { lastName: "Jones", phone: "5125550101" }),
    ]);
    expect(found).toContainEqual(["strong", ["c2", "c1"]]);
    expect(found.filter(([confidence]) => confidence === "strong")).toHaveLength(1);
    expect(found).toContainEqual(["review", ["c2", "c3"]]);
  });

  it("asks about similar names, but not when both email and phone are different", async () => {
    expect(await groups([contact("c1", "Michael", { lastName: "Johnson" }), contact("c2", "Michael", { lastName: "Jonhson" })])).toEqual([["review", ["c1", "c2"]]]);
    expect(await groups([contact("c1", "John", { lastName: "Smith", email: "a@x.test", phone: "5125550101" }), contact("c2", "John", { lastName: "Smith", email: "b@x.test", phone: "5125550102" })])).toEqual([]);
    expect(await groups([contact("c1", "John", { lastName: "Smith Jr", phone: "5125550101" }), contact("c2", "John", { lastName: "Smith", phone: "5125550101" })])).toEqual([["review", ["c1", "c2"]]]);
    expect(await groups([contact("c1", "Dan", { lastName: "Lee" }), contact("c2", "Jan", { lastName: "Lee" })])).toEqual([]);
  });

  it("keeps the contact that has the sales", async () => {
    const crm = new MockCrm({ seed: { contacts: [contact("c1", "Emma", { email: "emma@example.test" }), contact("c2", "Emma", { email: "emma@example.test", createdAt: at(5) })] }, logger });
    await crm.createDeal({ title: "Roof", contactId: "c2", amount: 100, currency: "USD", stageId: "stage_won" });
    const plan = await new CrmCleanup({ crm, ai: new MockAi(), logger }).plan();
    expect(plan.duplicates[0]?.contactIds).toEqual(["c2", "c1"]);
  });
});

describe("suggestions", () => {
  it("fills what can be worked out, and marks it as a suggestion", async () => {
    const t = setup([
      contact("c1", "Sofia", { email: "sofia.reyes@blue-peak.test" }),
      contact("c2", "Mark", { lastName: "Hill", email: "mark@freemial.test", company: "x", language: "en" }),
      contact("c3", "Joe", { lastName: "Park", email: "joe@northwind.test", company: "Northwind Supplies", language: "en" }),
      contact("c4", "Kim", { lastName: "Cho", email: "kim@northwind.test", language: "en" }),
      contact("c5", "Lee", { lastName: "Wu", email: "lee@freemail.test", language: "en" }),
    ]);
    expect(changes(await t.cleanup.plan())).toEqual([
      ["c1", "company", "Blue Peak", "suggestion"],
      ["c1", "lastName", "Reyes", "suggestion"],
      ["c2", "email", "mark@freemail.test", "suggestion"],
      ["c4", "company", "Northwind Supplies", "suggestion"],
    ]);
  });

  it("reads the company and the language from their messages with AI", async () => {
    const t = setup([contact("c1", "Carlos", { lastName: "Diaz", email: "carlos@freemail.test" })]);
    await t.crm.createLead({ contactId: "c1", message: "Hola, necesito una cotización para mi techo.\nEmpresa: Ferretería Sol" });
    expect((await t.cleanup.plan()).changes.map((change) => [change.field, change.to, change.source])).toEqual([
      ["company", "Ferretería Sol", "ai"],
      ["language", "es", "messages"],
    ]);
  });

  it("drops a company the model made up, and works with AI off or failing", async () => {
    const contacts = [contact("c1", "Sofia", { email: "sofia@bluepeak.test", language: "en" })];
    const invented = <const F extends Record<string, FieldSpec>>() => Promise.resolve({ company: "Invented Inc" } as unknown as Extraction<F>);
    for (const options of [{ ai: { extract: invented } }, { ai: { extract: () => Promise.reject(new Error("down")) } }, { config: { ai: { enabled: false } } }]) {
      const t = setup(contacts, options);
      await t.crm.createNote({ target: { type: "contact", id: "c1" }, body: "Called about a roof", authorId: "user_ana" });
      expect((await t.cleanup.plan()).changes.map((change) => [change.to, change.source])).toEqual([["Bluepeak", "email_domain"]]);
    }
  });
});

describe("dry run and apply", () => {
  const messy = () => [
    contact("c1", "LAURA", { lastName: "SMITH", email: "Laura@Example.test", language: "en", ownerId: "user_ana", tags: ["vip"] }),
    contact("c2", "Laura", { lastName: "Smith", email: "laura@example.test", phone: "512.555.0101", company: "Smith Homes", doNotContact: true, createdAt: at(3), customFields: { budget: 5000 } }),
  ];

  it("writes nothing without a confirmation", async () => {
    const t = setup(messy());
    const before = t.crm.snapshot();
    const plan = await t.cleanup.plan();
    expect(await t.cleanup.apply(plan)).toMatchObject({ dryRun: true, applied: [], merged: [] });
    expect(t.crm.snapshot()).toEqual(before);
    expect(renderPlan(plan)).toContain("nothing has been changed");
    expect(planCsv(plan).split("\r\n")[0]).toBe("id,type,contact,field,from,to,reason");
  });

  it("cleans, merges and keeps the opt-out on every copy; running it again does nothing", async () => {
    const t = setup(messy());
    const plan = await t.cleanup.plan();
    const [kept] = plan.duplicates[0]!.contactIds;
    const report = await t.cleanup.apply(plan, { confirm: true });
    expect(report.failed).toEqual([]);
    expect(report.merged).toHaveLength(1);
    const primary = await t.crm.getContact(kept!);
    const other = await t.crm.getContact(kept === "c1" ? "c2" : "c1");
    expect(primary).toMatchObject({ firstName: "Laura", lastName: "Smith", phone: "+15125550101", company: "Smith Homes", doNotContact: true, tags: ["vip"], customFields: { budget: 5000 } });
    expect(other).toMatchObject({ doNotContact: true, customFields: { [MERGED_INTO_FIELD]: kept } });
    expect(other.tags).toContain("duplicate");
    expect(await t.crm.listTasks()).toHaveLength(1);

    const again = await t.cleanup.plan();
    expect(again.duplicates).toEqual([]);
    expect((await t.cleanup.apply(plan, { confirm: true })).merged).toEqual([]);
    expect(await t.crm.listTasks()).toHaveLength(1);
  });

  it("does not carry a WhatsApp permission over to another number", async () => {
    const t = setup([
      contact("c1", "Ann", { lastName: "Lee", email: "ann@x.test", phone: "+15125550101" }),
      contact("c2", "Ann", { lastName: "Lee", email: "ann@x.test", phone: "+15125550199", tags: ["whatsapp_opt_in", "vip"], createdAt: at(3) }),
    ]);
    await t.cleanup.apply(await t.cleanup.plan(), { confirm: true });
    expect((await t.crm.getContact("c1")).tags).toEqual(["vip"]);
  });

  it("leaves alone what somebody changed after the report", async () => {
    const t = setup([contact("c1", "laura", { language: "en" }), contact("c2", "Ben", { phone: "5125550101" }), contact("c3", "Ben", { phone: "5125550101" })]);
    const plan = await t.cleanup.plan();
    await t.crm.updateContact("c1", { firstName: "Lau" });
    await t.crm.updateContact("c3", { firstName: "Zed", phone: "5125550199" });
    const report = await t.cleanup.apply(plan, { confirm: true });
    expect(report.stale).toContain("c1:firstName");
    expect(report.stale).toContain("dup-1");
    expect((await t.crm.getContact("c1")).firstName).toBe("Lau");
  });

  it("applies suggestions and doubtful merges only when asked", async () => {
    const t = setup([contact("c1", "Ann", { lastName: "Lee", phone: "5125550101", email: "ann@blue-peak.test" }), contact("c2", "Bo", { lastName: "Lee", phone: "5125550101" })]);
    const plan = await t.cleanup.plan();
    await t.cleanup.apply(plan, { confirm: true });
    expect((await t.crm.getContact("c1")).company).toBeUndefined();
    expect((await t.crm.getContact("c2")).tags).toEqual([]);

    const fresh = await t.cleanup.plan();
    const report = await t.cleanup.apply(fresh, { confirm: true, suggestions: true, merge: ["dup-1"] });
    expect((await t.crm.getContact("c1")).company).toBe("Blue Peak");
    expect(report.merged).toHaveLength(1);
  });
});

describe("config", () => {
  it("accepts the example and rejects typos", () => {
    expect(() => parseConfig(example)).not.toThrow();
    expect(() => parseConfig({ dryrun: true })).toThrow("Invalid crm-cleanup config");
  });
});
