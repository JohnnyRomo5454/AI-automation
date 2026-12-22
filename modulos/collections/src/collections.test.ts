import { describe, expect, it } from "vitest";
import {
  Alerts,
  createLogger,
  CrmNotFoundError,
  INVOICE_FIELDS,
  MockAi,
  MockAlertChannel,
  MockChannel,
  MockCrm,
  PAYMENT_FIELDS,
  type AiAdapter,
  type CreateContact,
} from "../../../src/core/index.ts";
import example from "../config.example.json" with { type: "json" };
import {
  agingCsv,
  agingReport,
  Collections,
  parseConfig,
  renderAging,
  reminderProblem,
  type CollectionsOptions,
  type InvoiceRow,
  type ReminderFacts,
} from "./index.ts";

const silent = createLogger({ sink: () => undefined });
const DAY = 86_400_000;
const HOUR = 3_600_000;
const MONDAY = Date.parse("2026-01-12T16:00:00Z"); // 10:00 in Chicago.

interface InvoiceInput {
  number?: string;
  contact?: Partial<CreateContact>;
  contactId?: string;
  total?: number;
  /** Days from the Monday the test starts. */
  due?: number;
  issued?: number;
  customFields?: Record<string, string | number>;
}

async function setup(config: Record<string, unknown> = {}, options: Partial<CollectionsOptions> = {}) {
  let time = MONDAY;
  const now = () => new Date(time);
  const crm = new MockCrm({ now, logger: silent });
  const ai = new MockAi();
  const email = new MockChannel("email");
  const whatsapp = new MockChannel("whatsapp");
  const alertLog = new MockAlertChannel();
  const collections = new Collections({
    crm,
    ai,
    channels: [email, whatsapp],
    alerts: new Alerts({ channels: [alertLog], now }),
    config: { ...example, ...config },
    logger: silent,
    now,
    retry: { sleep: () => Promise.resolve() },
    ...options,
  });
  const stages = await crm.listStages();
  const stage = (outcome: string) => stages.find((item) => item.outcome === outcome)!.id;

  async function invoice(input: InvoiceInput = {}) {
    const contactId =
      input.contactId ??
      (await crm.createContact({ firstName: "Laura", lastName: "Smith", email: "laura@example.test", language: "en", ...input.contact })).id;
    const day = (offset: number) => new Date(MONDAY + offset * DAY).toISOString();
    const total = input.total ?? 100;
    const deal = await crm.createDeal({
      title: "Roof",
      contactId,
      amount: total,
      currency: "USD",
      ownerId: "user_ana",
      stageId: stage("won"),
      customFields: {
        [INVOICE_FIELDS.number]: input.number ?? "INV-1",
        [INVOICE_FIELDS.total]: total,
        [INVOICE_FIELDS.issuedAt]: day(input.issued ?? -30),
        [INVOICE_FIELDS.dueAt]: day(input.due ?? 0),
        ...input.customFields,
      },
    });
    return { dealId: deal.id, contactId };
  }

  const at = (days: number, hours = 0) => (time = MONDAY + days * DAY + hours * HOUR);
  const fields = async (dealId: string) => (await crm.getDeal(dealId)).customFields;
  const tasks = () => crm.snapshot().tasks;
  const reminders = (report: { sent: { reminder: string }[] }) => report.sent.map((item) => item.reminder);
  return { crm, ai, email, whatsapp, alertLog, collections, invoice, at, fields, tasks, reminders, stage };
}

describe("the schedule", () => {
  it("sends before the due date, on it, a week later, and leaves the last one to a person", async () => {
    const t = await setup({ escalateAfterDays: 60 });
    await t.invoice({ due: 3 });
    for (const [day, expected] of [
      [-1, []],
      [0, ["before"]],
      [1, []],
      [3, ["due"]],
      [10, ["week"]],
      [18, []],
    ] as const) {
      t.at(day);
      expect(t.reminders(await t.collections.tick()), `day ${day}`).toEqual(expected);
    }
    expect(t.email.sent.map((message) => message.subject)).toEqual([
      "Invoice INV-1 is due soon",
      "Invoice INV-1 is due",
      "Invoice INV-1 is past due",
    ]);
    expect(t.tasks()).toMatchObject([{ title: "Review and send the final reminder of INV-1", assigneeId: "user_ana" }]);
    expect(t.tasks()[0]?.description).toContain("Subject: Please pay invoice INV-1");
  });

  it("writes what is owed, how to pay, and what to do if already paid", async () => {
    const t = await setup();
    const { dealId } = await t.invoice({ total: 9309.5 });
    const [sent] = (await t.collections.tick()).sent;
    expect(sent).toMatchObject({ writtenBy: "ai", channel: "email" });
    expect(sent?.message.body).toContain("9,309.50 USD is due on January 12, 2026");
    expect(sent?.message.body).toContain("account ending 0000");
    expect(sent?.message.body).toContain("If you already paid");
    expect((await t.fields(dealId)).collection_last_sent_at).toBeDefined();
    expect(t.crm.snapshot().notes[0]?.body).toContain('Payment reminder "due" sent by email · INV-1');
  });

  it("never sends twice, even with two runs at once", async () => {
    const t = await setup();
    await t.invoice();
    await Promise.all([t.collections.tick(), t.collections.tick()]);
    expect(t.email.sent).toHaveLength(1);
  });

  it("sends only the newest reminder due", async () => {
    const t = await setup();
    const { dealId } = await t.invoice({ due: -7 });
    expect(t.reminders(await t.collections.tick())).toEqual(["week"]);
    expect((await t.fields(dealId)).collection_done).toBe("before\ndue\nweek");
  });

  it("does not start chasing old debts by itself, but asks for a call", async () => {
    const t = await setup();
    await t.invoice({ due: -90 });
    const report = await t.collections.tick();
    expect(report.skipped).toMatchObject([{ reason: "too_late" }]);
    expect(report.escalated).toHaveLength(1);
    expect(t.tasks()).toMatchObject([{ title: "Call Laura Smith about INV-1", priority: "urgent" }]);
    expect(t.alertLog.sent).toMatchObject([{ recipients: ["user_ana"] }]);
    await t.collections.tick();
    expect(t.tasks()).toHaveLength(1);
    expect(t.email.sent).toEqual([]);
  });

  it("does not say 'due soon' the day the invoice goes out", async () => {
    const t = await setup();
    await t.invoice({ issued: 0, due: 2 });
    expect(t.reminders(await t.collections.tick())).toEqual([]);
    t.at(2);
    expect(t.reminders(await t.collections.tick())).toEqual(["due"]);
  });

  it("waits for business hours", async () => {
    const t = await setup();
    await t.invoice({ due: -1 });
    t.at(-1, 14); // Monday, midnight.
    expect((await t.collections.tick()).skipped).toMatchObject([{ reason: "outside_hours" }]);
    t.at(1);
    expect(t.reminders(await t.collections.tick())).toEqual(["due"]);
  });

  it("sends one message a day to a customer with several invoices, the oldest first", async () => {
    const t = await setup();
    const { contactId } = await t.invoice({ number: "INV-1" });
    await t.invoice({ number: "INV-2", contactId, due: -7 });
    const first = await t.collections.tick();
    expect(first.sent.map((item) => item.number)).toEqual(["INV-2"]);
    expect(first.skipped).toMatchObject([{ number: "INV-1", reason: "another_message_today" }]);
    t.at(1);
    expect((await t.collections.tick()).sent.map((item) => item.number)).toEqual(["INV-1"]);
  });
});

describe("stopping", () => {
  it("stops when the payment is recorded, and closes the task", async () => {
    const t = await setup({ send: "review" });
    const { dealId } = await t.invoice();
    await t.collections.tick();
    expect(t.tasks()).toMatchObject([{ status: "open" }]);
    await t.crm.updateDeal(dealId, { customFields: { [PAYMENT_FIELDS.status]: "paid" } });
    t.at(7);
    const report = await t.collections.tick();
    expect(report).toMatchObject({ settled: [{ number: "INV-1" }], sent: [], held: [] });
    expect(t.tasks()).toMatchObject([{ status: "done" }]);
    expect((await t.collections.tick()).settled).toEqual([]);
  });

  it("closes every task it opened once the money arrives", async () => {
    const t = await setup();
    const { dealId } = await t.invoice({ due: -15 });
    await t.collections.tick();
    t.at(8);
    await t.collections.tick();
    expect(t.tasks()).toHaveLength(2);
    await t.crm.updateDeal(dealId, { customFields: { [PAYMENT_FIELDS.status]: "paid" } });
    await t.collections.tick();
    expect(t.tasks().map((task) => task.status)).toEqual(["done", "done"]);
  });

  it("chases only the balance after a partial payment", async () => {
    const t = await setup();
    await t.invoice({ total: 100, customFields: { [PAYMENT_FIELDS.amount]: 60 } });
    expect((await t.collections.tick()).sent[0]?.message.body).toContain("40.00 USD");
  });

  it.each<[string, Record<string, string>, string]>([
    ["a receipt is being checked", { [PAYMENT_FIELDS.status]: "review" }, "receipt_in_review"],
    ["it was paused", { collection_paused: "dispute" }, "on_hold"],
  ])("sends nothing while %s", async (_name, customFields, reason) => {
    const t = await setup();
    await t.invoice({ customFields });
    expect((await t.collections.tick()).skipped).toMatchObject([{ reason }]);
    expect(t.email.sent).toEqual([]);
  });

  it("forgets invoices of lost deals, and holds those of reopened ones", async () => {
    const t = await setup();
    const lost = await t.invoice({ number: "INV-1" });
    const open = await t.invoice({ number: "INV-2" });
    await t.crm.updateDeal(lost.dealId, { stageId: t.stage("lost") });
    await t.crm.updateDeal(open.dealId, { stageId: t.stage("open") });
    const report = await t.collections.tick();
    expect(report.sent).toEqual([]);
    expect(report.skipped).toMatchObject([{ number: "INV-2", reason: "on_hold" }]);
    expect((await t.collections.listInvoices()).map((row) => row.number)).toEqual(["INV-2"]);
  });

  it("stops when the customer answers, until a person resumes", async () => {
    const t = await setup();
    const { dealId } = await t.invoice({ due: 0 });
    await t.collections.recordReply(dealId, { text: "I think this amount is wrong" });
    expect((await t.collections.tick()).skipped).toMatchObject([{ reason: "on_hold" }]);
    expect(t.tasks()).toMatchObject([{ title: "Answer the customer about the invoice" }]);
    await t.collections.resume(dealId, "user_ana");
    expect(t.reminders(await t.collections.tick())).toEqual(["due"]);
    await t.collections.pause(dealId, "user_maria", "Payment plan agreed");
    expect((await t.fields(dealId)).collection_paused).toBe("Payment plan agreed");
    await expect(t.collections.pause(dealId, "user_dan", "x")).rejects.toThrow("not an active user");
  });

  it("respects a STOP for every invoice of that customer", async () => {
    const t = await setup();
    const first = await t.invoice({ number: "INV-1" });
    await t.invoice({ number: "INV-2", contactId: first.contactId });
    await t.collections.recordReply(first.dealId, { text: "STOP" });
    const report = await t.collections.tick();
    expect(report.skipped.map((item) => item.reason).sort()).toEqual(["do_not_contact", "on_hold"]);
    expect(t.tasks().map((task) => task.title)).toContain("Collect INV-2 by phone or in person");
  });

  it("does not send if the payment arrives while the message is being written", async () => {
    const ai: AiAdapter = new MockAi();
    const t = await setup({}, { ai });
    const { dealId } = await t.invoice();
    const draft = ai.draft.bind(ai);
    ai.draft = async (request) => {
      await t.crm.updateDeal(dealId, { customFields: { [PAYMENT_FIELDS.status]: "paid" } });
      return draft(request);
    };
    expect((await t.collections.tick()).skipped).toMatchObject([{ reason: "changed" }]);
    expect(t.email.sent).toEqual([]);
    expect((await t.fields(dealId)).collection_last_sent_at).toBeNull();
  });
});

describe("channels and failures", () => {
  it("uses the approved WhatsApp template with opt-in, never without it", async () => {
    const t = await setup();
    await t.invoice({ contact: { email: undefined, phone: "+15125550123", tags: ["whatsapp_opt_in"] }, due: -1 });
    const [sent] = (await t.collections.tick()).sent;
    expect(sent).toMatchObject({ channel: "whatsapp", writtenBy: "whatsapp_template" });
    expect(sent?.message.template).toMatchObject({ name: "payment_overdue_en", variables: ["Laura", "Acme Roofing", "INV-1", "100.00 USD", "January 11, 2026"] });

    const other = await setup();
    await other.invoice({ contact: { email: undefined, phone: "+15125550123" } });
    expect((await other.collections.tick()).skipped).toMatchObject([{ reason: "no_channel" }]);
    await other.collections.tick();
    expect(other.tasks()).toMatchObject([{ title: "Add an email or phone to collect INV-1" }]);
  });

  it("starts over when the invoice gets a new due date", async () => {
    const t = await setup();
    const { dealId } = await t.invoice({ due: 0 });
    expect((await t.collections.tick()).sent.map((item) => item.reminder)).toEqual(["due"]);
    await t.crm.updateDeal(dealId, { customFields: { [INVOICE_FIELDS.dueAt]: new Date(MONDAY + 14 * DAY).toISOString() } });
    t.at(1);
    expect((await t.collections.tick()).sent).toEqual([]);
    t.at(14);
    expect((await t.collections.tick()).sent.map((item) => item.reminder)).toEqual(["due"]);
  });

  it("keeps going, and keeps counting the debt, when a contact was deleted", async () => {
    const t = await setup();
    const broken = await t.invoice({ number: "INV-1", due: 0 });
    await t.invoice({ number: "INV-2", due: 0, contact: { email: "carlos@example.test" } });
    const getContact = t.crm.getContact.bind(t.crm);
    t.crm.getContact = (id) => (id === broken.contactId ? Promise.reject(new CrmNotFoundError("contact", id)) : getContact(id));
    const report = await t.collections.tick();
    expect(report.sent.map((item) => item.number)).toEqual(["INV-2"]);
    expect(report.failed.map((item) => item.number)).toEqual(["INV-1"]);
    expect((await t.collections.aging()).currencies[0]?.total).toBe(200);
  });

  it("tries again, then gives the job to a person", async () => {
    const failures = Array.from({ length: 12 }, () => new Error("mailbox full"));
    const email = new MockChannel("email", { failures });
    const t = await setup({ channels: ["email"] }, { channels: [email] });
    await t.invoice();
    for (let run = 0; run < 3; run += 1) expect((await t.collections.tick()).failed).toHaveLength(1);
    expect(t.tasks()).toMatchObject([{ title: "The reminder of INV-1 could not be sent" }]);
    expect((await t.collections.tick()).failed).toEqual([]);
    expect(email.sent).toEqual([]);
  });

  it("needs a channel", async () => {
    await expect(setup({}, { channels: [] })).rejects.toThrow("No channel given");
  });
});

describe("the AI draft", () => {
  const facts: ReminderFacts = { company: "Acme", number: "INV-7", balance: "10.00 USD", dueDate: "January 12, 2026" };
  const problem = (body: string) => reminderProblem({ body }, facts);

  it("must say the number and the amount, without threats or other figures", () => {
    expect(problem("Invoice INV-7 for 10.00 USD was due on January 12, 2026.")).toBeUndefined();
    expect(problem("You owe 10.00 USD.")).toBe("it does not say the invoice number");
    expect(problem("Invoice INV-7 is due.")).toBe("it does not say the amount owed");
    expect(problem("INV-7: 10.00 USD. Pay within 3 days.")).toBe("it has a number that is not on the invoice");
    for (const threat of ["or our lawyer will call", "late fees apply", "we will suspend your service", "habrá recargos", "iremos a juicio", "sin intereses"]) {
      expect(problem(`INV-7: 10.00 USD, ${threat}.`), threat).toBe("it sounds like a threat or adds a charge");
    }
    expect(problem("INV-7: 10.00 USD. Thanks, we are interested in legible receipts.")).toBeUndefined();
  });

  it("falls back to the template when the draft is bad, the AI fails or is off", async () => {
    for (const draft of [() => Promise.resolve({ body: "Pay now or else: legal action." }), () => Promise.reject(new Error("down"))]) {
      const ai: AiAdapter = new MockAi();
      ai.draft = draft;
      const t = await setup({}, { ai });
      await t.invoice();
      const [sent] = (await t.collections.tick()).sent;
      expect(sent).toMatchObject({ writtenBy: "template" });
      expect(sent?.message.body).toContain("Invoice INV-1 for 100.00 USD is due on January 12, 2026.");
    }
    const off = await setup({ ai: { enabled: false } });
    await off.invoice({ contact: { language: "es" } });
    const [sent] = (await off.collections.tick()).sent;
    expect(sent?.message.subject).toBe("Vence la factura INV-1");
    expect(off.ai.usage().calls).toBe(0);
  });
});

describe("accounts receivable", () => {
  const row = (number: string, daysOverdue: number, balance: number, more: Partial<InvoiceRow> = {}): InvoiceRow => ({
    dealId: number,
    number,
    contactId: "c",
    customer: "Laura Smith",
    currency: "USD",
    total: balance,
    balance,
    dueOn: "2026-01-01",
    daysOverdue,
    state: "open",
    ...more,
  });

  it("adds up by age and currency, without the paid ones", () => {
    const report = agingReport(
      [row("A", -2, 1), row("B", 0, 2), row("C", 1, 4), row("D", 30, 8), row("E", 31, 16), row("F", 91, 32), row("G", 5, 0.1, { currency: "MXN" }), row("H", 9, 64, { state: "paid", balance: 0 })],
      [30, 60, 90],
      "2026-01-12",
    );
    expect(report.buckets).toEqual(["Not due", "1-30", "31-60", "61-90", "90+"]);
    expect(report.currencies).toEqual([
      { currency: "MXN", amounts: [0, 0.1, 0, 0, 0], total: 0.1, overdue: 0.1 },
      { currency: "USD", amounts: [3, 12, 16, 0, 32], total: 63, overdue: 60 },
    ]);
    expect(report.invoices.map((item) => item.number)).toEqual(["F", "E", "D", "G", "C", "B", "A"]);
  });

  it("renders text and a CSV that a spreadsheet cannot run", () => {
    const report = agingReport(
      [row("A", 4, 5, { customer: '=HYPERLINK("x")', state: "checking", onHold: "dispute, plan" })],
      [30],
      "2026-01-12",
    );
    expect(renderAging(report, "es")).toContain("Cuentas por cobrar al 2026-01-12");
    expect(renderAging(report)).toContain("(receipt being checked, on hold)");
    expect(agingCsv(report)).toContain(`A,"'=HYPERLINK(""x"")",USD,5,5,2026-01-01,4,1-30,checking,"dispute, plan"`);
    expect(renderAging(agingReport([], [30], "2026-01-12"))).toContain("Nothing to collect.");
  });
});

describe("config", () => {
  it("accepts the example and an empty object", () => {
    expect(parseConfig(example).reviewTones).toEqual(["final"]);
    expect(parseConfig({}).reminders.map((step) => step.key)).toEqual(["before", "due", "week", "final"]);
  });

  it.each([
    { remind: [] },
    { reminders: [{ key: "b", daysFromDue: 7, tone: "firm" }, { key: "a", daysFromDue: 1, tone: "firm" }] },
    { reminders: [{ key: "a", daysFromDue: 1, tone: "angry" }] },
    { agingDays: [60, 30] },
  ])("rejects %o", (config) => {
    expect(() => parseConfig(config)).toThrow("Invalid collections config");
  });
});
