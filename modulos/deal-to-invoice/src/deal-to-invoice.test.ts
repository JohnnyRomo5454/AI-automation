import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createLogger, formatMoney, MockAi, MockChannel, MockCrm, type AiAdapter, type CreateContact } from "../../../src/core/index.ts";
import example from "../config.example.json" with { type: "json" };
import {
  buildDocument,
  computeTotals,
  DealToInvoice,
  emailProblem,
  parseConfig,
  renderPdf,
  type DealToInvoiceOptions,
  type EmailFacts,
} from "./index.ts";

const silent = createLogger({ sink: () => undefined });
const NOW = new Date("2026-01-12T16:00:00Z");
const SCOPE = "Scope: Replace the shingle roof with new underlayment.";

let outputDir = "";
beforeEach(async () => {
  outputDir = await mkdtemp(join(tmpdir(), "deal-to-invoice-"));
});
afterEach(async () => {
  await rm(outputDir, { recursive: true, force: true });
});

interface DealInput {
  contact?: Partial<CreateContact>;
  title?: string;
  amount?: number;
  currency?: string;
  notes?: string[];
  customFields?: Record<string, string>;
}

async function setup(config: Record<string, unknown> = {}, options: Partial<DealToInvoiceOptions> = {}) {
  const crm = new MockCrm({ now: () => NOW, logger: silent });
  const ai = new MockAi();
  const email = new MockChannel("email");
  const create = (changes: Record<string, unknown> = {}, more: Partial<DealToInvoiceOptions> = {}) =>
    new DealToInvoice({
      crm,
      ai,
      email,
      config: { ...example, outputDir, ...config, ...changes },
      logger: silent,
      now: () => NOW,
      retry: { sleep: () => Promise.resolve() },
      ...options,
      ...more,
    });
  const stages = await crm.listStages();
  const won = stages.find((stage) => stage.outcome === "won")!.id;
  const open = stages.find((stage) => stage.outcome === "open")!.id;
  const lost = stages.find((stage) => stage.outcome === "lost")!.id;

  async function deal(input: DealInput = {}, stageId = open) {
    const contact = await crm.createContact({ firstName: "Laura", lastName: "Smith", email: "laura@example.test", language: "en", ...input.contact });
    const created = await crm.createDeal({
      title: input.title ?? "Roof replacement",
      contactId: contact.id,
      amount: input.amount ?? 8600,
      currency: input.currency ?? "USD",
      ownerId: "user_ana",
      stageId,
      customFields: input.customFields ?? {},
    });
    for (const body of input.notes ?? [SCOPE]) await crm.createNote({ target: { type: "deal", id: created.id }, body, authorId: "user_ana" });
    return created.id;
  }

  const win = (dealId: string) => crm.updateDeal(dealId, { stageId: won });
  const fields = async (dealId: string) => (await crm.getDeal(dealId)).customFields;
  const tasks = () => crm.snapshot().tasks;
  const notes = () => crm.snapshot().notes.filter((note) => note.authorId === undefined).map((note) => note.body);
  return { crm, ai, email, create, deal, win, fields, tasks, notes, stages: { won, open, lost } };
}

describe("taxes and money", () => {
  it("adds taxes on top, line by line", () => {
    const totals = computeTotals(8600, "USD", parseConfig({ taxes: [{ name: "Sales tax", rate: 8.25 }] }));
    expect(totals).toEqual({ subtotal: 8600, taxes: [{ name: "Sales tax", rate: 8.25, amount: 709.5 }], total: 9309.5 });
  });

  it("takes taxes out of an amount that includes them, without losing a cent", () => {
    const config = parseConfig({ taxes: [{ name: "A", rate: 7 }, { name: "B", rate: 3.5 }], amountsIncludeTax: true });
    for (const amount of [100, 0.05, 999.99, 1234.57]) {
      const { subtotal, taxes, total } = computeTotals(amount, "USD", config);
      expect(total).toBe(amount);
      expect(Math.round((subtotal + taxes.reduce((sum, tax) => sum + tax.amount, 0)) * 100)).toBe(Math.round(amount * 100));
    }
  });

  it("respects currencies without cents and no taxes at all", () => {
    expect(computeTotals(1000.6, "JPY", parseConfig({ taxes: [{ name: "Tax", rate: 10 }] })).total).toBe(1101);
    expect(computeTotals(50, "USD", parseConfig({}))).toEqual({ subtotal: 50, taxes: [], total: 50 });
    expect(formatMoney(1234.5, "MXN", "es")).toBe("1,234.50 MXN");
    expect(formatMoney(1000, "JPY", "en")).toBe("1,000 JPY");
  });
});

describe("a won deal", () => {
  it("gets a PDF, a number, the invoice fields, a note and an email", async () => {
    const t = await setup();
    const module = t.create();
    module.start();
    const id = await t.deal();
    await t.win(id);

    const file = join(outputDir, "INV-1001.pdf");
    expect((await readFile(file)).subarray(0, 5).toString()).toBe("%PDF-");
    expect(await t.fields(id)).toEqual({
      invoice_number: "INV-1001",
      document_type: "invoice",
      invoice_total: 9309.5,
      invoice_issued_at: NOW.toISOString(),
      invoice_due_at: "2026-01-27T16:00:00.000Z",
      invoice_sent_at: NOW.toISOString(),
      document_unfinished: null,
    });
    expect(t.email.sent).toHaveLength(1);
    expect(t.email.sent[0]).toMatchObject({
      to: "laura@example.test",
      subject: "Invoice INV-1001 from Acme Roofing LLC",
      idempotencyKey: "document:INV-1001",
      attachments: [{ filename: "INV-1001.pdf", contentType: "application/pdf" }],
    });
    expect(t.notes()).toEqual([`Invoice INV-1001 created · 9,309.50 USD\nFile: ${file}\nSent by email to laura@example.test`]);
    expect(t.tasks()).toEqual([]);
  });

  it("is not invoiced twice", async () => {
    const t = await setup();
    const module = t.create();
    const id = await t.deal({}, t.stages.won);
    await module.handleDeal(id);
    await expect(module.handleDeal(id)).resolves.toMatchObject({ status: "already", number: "INV-1001" });
    expect(t.email.sent).toHaveLength(1);
  });

  it("numbers one after another, also when two close at once", async () => {
    const t = await setup();
    const module = t.create();
    const ids = [await t.deal({}, t.stages.won), await t.deal({}, t.stages.won)];
    const results = await Promise.all(ids.map((id) => module.handleDeal(id)));
    expect(results.map((result) => result.number)).toEqual(["INV-1001", "INV-1002"]);
  });

  it("keeps counting after the CRM loses a deal", async () => {
    const first = await setup();
    await first.create().handleDeal(await first.deal({}, first.stages.won));
    const second = await setup();
    await expect(second.create().handleDeal(await second.deal({}, second.stages.won))).resolves.toMatchObject({ number: "INV-1002" });
  });

  it("continues from the numbers already in the CRM", async () => {
    const t = await setup();
    await t.deal({ customFields: { invoice_number: "INV-2040" } });
    await expect(t.create().handleDeal(await t.deal({}, t.stages.won))).resolves.toMatchObject({ number: "INV-2041" });
  });

  it("can be a contract, with its own series and no amount owed yet", async () => {
    const t = await setup();
    const id = await t.deal(
      { contact: { firstName: "Carlos", language: "es" }, currency: "MXN", customFields: { document_type: "contract" }, notes: ["Alcance: Impermeabilizar la azotea."] },
      t.stages.won,
    );
    const result = await t.create().handleDeal(id);
    expect(result).toMatchObject({ type: "contract", number: "CON-1001", email: { subject: "Contrato CON-1001 de Acme Roofing LLC" } });
    expect(result.document).toMatchObject({ title: "Contrato de servicios", signatures: ["Prestador: Acme Roofing LLC", "Cliente: Carlos Smith"] });
    expect(result.document?.terms?.clauses).toHaveLength(4);
    expect(result.document?.payment).toBeUndefined();
    expect(await t.fields(id)).not.toHaveProperty("invoice_total");
  });

  it("waits for the amount, asking only once", async () => {
    const t = await setup();
    const module = t.create();
    const id = await t.deal({ amount: 0 }, t.stages.won);
    await expect(module.handleDeal(id)).resolves.toMatchObject({ status: "skipped", reason: "The deal has no amount" });
    await module.handleDeal(id);
    expect(t.tasks()).toMatchObject([{ title: "Add the amount to create the invoice", assigneeId: "user_ana" }]);
    await t.crm.updateDeal(id, { amount: 100 });
    await module.handleDeal(id);
    expect(t.tasks()[0]?.status).toBe("done");
  });

  it("is ignored until it is won", async () => {
    const t = await setup();
    await expect(t.create().handleDeal(await t.deal())).resolves.toMatchObject({ status: "skipped" });
    await expect(t.create().handleDeal("deal_404")).rejects.toThrow("not found");
  });

  it("is found later if the event was missed", async () => {
    const t = await setup();
    await t.win(await t.deal());
    await t.deal();
    const results = await t.create().runPending(new Date(NOW.getTime() - 3_600_000));
    expect(results.map((result) => result.status)).toEqual(["created"]);
  });

  it("does not invoice sales from before the date given", async () => {
    const t = await setup();
    await t.win(await t.deal());
    await expect(t.create().runPending(new Date(NOW.getTime() + 1))).resolves.toEqual([]);
    expect(t.email.sent).toEqual([]);
  });

  it("sends a contract later with the total printed on it", async () => {
    const t = await setup({ send: "review", documentType: "contract" });
    const id = await t.deal({}, t.stages.won);
    await t.create().handleDeal(id);
    await t.crm.updateDeal(id, { amount: 1 });
    await t.create({ documentType: "invoice" }).send(id, "user_ana");
    expect(t.email.sent[0]).toMatchObject({ subject: "Contract CON-1001 from Acme Roofing LLC" });
    expect(t.email.sent[0]?.body).toContain("9,309.50 USD");
  });

  it("asks a person when it stops being won", async () => {
    const t = await setup();
    const stop = t.create().start();
    const id = await t.deal();
    await t.win(id);
    await t.crm.updateDeal(id, { stageId: t.stages.lost });
    expect(t.tasks()).toMatchObject([{ title: "Check INV-1001: the deal is no longer won" }]);
    stop();
    await t.win(await t.deal());
    expect(t.email.sent).toHaveLength(1);
  });
});

describe("what reaches the customer", () => {
  async function handled(input: DealInput, config: Record<string, unknown> = {}, options: Partial<DealToInvoiceOptions> = {}) {
    const t = await setup(config, options);
    const id = await t.deal(input, t.stages.won);
    const result = await t.create().handleDeal(id);
    return { ...t, id, result };
  }

  it("prints only the notes written for the customer", async () => {
    const t = await handled({ notes: ["Internal: do not go below this price.", SCOPE] });
    expect(t.result.document?.scope?.text).toBe("Replace the shingle roof with new underlayment.");
  });

  it("never prints internal notes: they are only suggested to the salesperson", async () => {
    const t = await handled({ notes: ["They pay late."] });
    expect(t.result.document?.scope).toBeUndefined();
    expect(t.result).toMatchObject({ sent: false, suggestedScope: "They pay late." });
    expect(t.tasks()[0]?.description).toContain("Suggested scope (internal, not printed): They pay late.");
    expect(t.email.sent).toEqual([]);
  });

  it("does not print a title with a link, and says so", async () => {
    const t = await handled({ title: "Fix acme.com" });
    expect(t.result.document?.item.title).toBe("Services");
    expect(t.result.held).toContain("the deal title was not printed");
    expect(t.email.sent).toEqual([]);
  });

  it("holds a scope that promises something", async () => {
    const t = await handled({ notes: ["Scope: New roof. We guarantee it for life."] });
    expect(t.result.held).toMatch(/^Check first: the scope/);
    expect(t.email.sent).toEqual([]);
  });

  it("sends without a scope when there are no notes", async () => {
    const t = await handled({ notes: [] });
    expect(t.result).toMatchObject({ sent: true });
    expect(t.result.document?.scope).toBeUndefined();
  });

  it.each<[string, DealInput, string]>([
    ["do not contact", { contact: { doNotContact: true } }, "The contact asked not to receive automatic messages"],
    ["no email", { contact: { email: undefined, phone: "+15125550111" } }, "The contact has no email"],
  ])("leaves it to a person: %s", async (_name, input, held) => {
    const t = await handled(input);
    expect(t.result).toMatchObject({ status: "created", sent: false, held });
    expect(t.tasks()).toMatchObject([{ title: "Review and send INV-1001" }]);
    expect(t.email.sent).toEqual([]);
  });

  it("says what to check also when a person sends everything", async () => {
    const t = await handled({ title: "Fix acme.com" }, { send: "review" });
    expect(t.tasks()[0]?.description).toContain("Check: the deal title was not printed");
  });

  it("leaves it to a person by default", async () => {
    const t = await handled({}, { send: "review" });
    expect(t.result.held).toBe("A person checks documents before they go out");
  });

  it("creates a task when the email fails", async () => {
    const failing = new MockChannel("email", { failures: [new Error("bad address")] });
    const t = await handled({}, {}, { email: failing });
    expect(t.result).toMatchObject({ sent: false, held: "The email could not be sent" });
    expect(await t.fields(t.id)).not.toHaveProperty("invoice_sent_at");
  });

  it("needs an email channel to send by itself", async () => {
    const t = await setup();
    expect(() => t.create({}, { email: undefined })).toThrow("email channel");
    expect(() => t.create({}, { email: new MockChannel("whatsapp") })).toThrow("email channel");
    expect(() => t.create({ send: "review" }, { email: undefined })).not.toThrow();
  });

  it("works with the AI off", async () => {
    const t = await handled({}, { ai: { enabled: false } });
    expect(t.ai.usage().calls).toBe(0);
    expect(t.result.document?.scope?.text).toBe("Replace the shingle roof with new underlayment.");
    expect(t.result.email?.writtenBy).toBe("template");
    expect(t.result.sent).toBe(true);
  });

  it("uses the template when the AI fails or writes another amount", async () => {
    for (const body of [undefined, "Hi Laura, invoice INV-1001 is 9,309.50 USD, or pay 5,000 today."]) {
      const ai: AiAdapter = new MockAi();
      ai.draft = () => (body === undefined ? Promise.reject(new Error("down")) : Promise.resolve({ subject: "INV-1001", body }));
      const t = await handled({}, {}, { ai });
      expect(t.result.email?.writtenBy).toBe("template");
      await rm(outputDir, { recursive: true, force: true });
    }
  });

  it("checks the number and the total in the email", () => {
    const facts: EmailFacts = { type: "invoice", language: "en", firstName: "Laura", company: "Acme", number: "INV-7", total: "10.00 USD" };
    const problem = (body: string) => emailProblem({ subject: "Invoice", body }, facts);
    expect(problem("Invoice INV-7 for 10.00 USD.")).toBeUndefined();
    expect(problem("Your invoice for 10.00 USD.")).toBe("it does not say the document number");
    expect(problem("Invoice INV-7.")).toBe("it does not say the total");
    expect(problem("INV-7: 10.00 USD, due in 3 days.")).toBe("it has a number that is not in the document");
    expect(problem("INV-7: 10.00 USD. We guarantee it.")).toBeDefined();
  });
});

describe("correcting and sending by hand", () => {
  async function held() {
    const t = await setup({ send: "review" });
    const module = t.create();
    const id = await t.deal({ notes: ["They pay late."] }, t.stages.won);
    await module.handleDeal(id);
    return { ...t, module, id };
  }

  it("makes the same number again, without sending it", async () => {
    const t = await held();
    const before = await stat(join(outputDir, "INV-1001.pdf"));
    await t.crm.createNote({ target: { type: "deal", id: t.id }, body: SCOPE, authorId: "user_ana" });
    const result = await t.create({ send: "auto" }).rebuild(t.id);
    expect(result).toMatchObject({ number: "INV-1001", sent: false, held: "Made again: check it and send it" });
    expect((await stat(join(outputDir, "INV-1001.pdf"))).size).toBeGreaterThan(before.size);
    expect(t.tasks()).toHaveLength(1);
    expect(t.email.sent).toEqual([]);
  });

  it("sends once, by an active user, and closes the task", async () => {
    const t = await held();
    await expect(t.module.send(t.id, "user_dan")).rejects.toThrow("not an active user");
    await t.module.send(t.id, "user_ana");
    expect(t.email.sent).toHaveLength(1);
    expect(t.tasks()).toMatchObject([{ status: "done" }]);
    expect(t.crm.snapshot().notes.at(-1)).toMatchObject({ body: "INV-1001 sent to laura@example.test by Ana Torres", authorId: "user_ana" });
    await expect(t.module.send(t.id, "user_ana")).rejects.toThrow("already sent");
    await expect(t.module.rebuild(t.id)).rejects.toThrow("already sent");
  });

  it("does not send the invoice of a lost deal, nor rebuild one with payments", async () => {
    const t = await held();
    await t.crm.updateDeal(t.id, { customFields: { paid_amount: 10 } });
    await expect(t.module.rebuild(t.id)).rejects.toThrow("already has payments");
    await t.crm.updateDeal(t.id, { stageId: t.stages.lost });
    await expect(t.module.send(t.id, "user_ana")).rejects.toThrow("no longer won");
    expect(t.email.sent).toEqual([]);
  });

  it("has nothing to send or rebuild before the document exists", async () => {
    const t = await setup({ send: "review" });
    const id = await t.deal();
    await expect(t.create().send(id, "user_ana")).rejects.toThrow("no document");
    await expect(t.create().rebuild(id)).rejects.toThrow("no document");
  });
});

describe("the PDF", () => {
  it("goes to more pages when the terms are long, with accents", async () => {
    const config = parseConfig({ contractTerms: { es: Array.from({ length: 20 }, () => "Cláusula única: señal y garantía. ".repeat(10)) } });
    const model = buildDocument(
      {
        type: "contract",
        number: "CON-1",
        language: "es",
        issuedAt: NOW,
        dueAt: NOW,
        customer: { name: "María Peña" },
        title: "Obra",
        currency: "MXN",
        totals: computeTotals(10, "MXN", config),
      },
      config,
    );
    const pdf = await renderPdf(model, NOW);
    expect(pdf.toString("latin1").match(/\/Type \/Page\b/g)?.length).toBeGreaterThan(1);
  });
});

describe("config", () => {
  it("accepts the example and an empty object", () => {
    expect(parseConfig(example).send).toBe("auto");
    expect(parseConfig({})).toMatchObject({ send: "review", documentType: "invoice", taxes: [] });
  });

  it.each([
    { taxs: [] },
    { taxes: [{ name: "IVA", rate: 160 }] },
    { numbering: { invoicePrefix: "../" } },
    { numbering: { contractPrefix: "" } },
    { numbering: { invoicePrefix: "A", contractPrefix: "A" } },
    { timezone: "Mars/Base" },
  ])("rejects %o", (config) => {
    expect(() => parseConfig(config)).toThrow("Invalid deal-to-invoice config");
  });
});

describe("when the process stops halfway", () => {
  it("hands the document to a person instead of leaving it forgotten", async () => {
    const t = await setup({ send: "auto" });
    const dealId = await t.deal();
    await t.win(dealId);
    const update = t.crm.updateDeal.bind(t.crm);
    const send = t.email.send.bind(t.email);
    t.email.send = async (message) => {
      await send(message);
      // The process dies right after the email left.
      t.crm.updateDeal = () => Promise.reject(new Error("stopped"));
      return { id: "1" };
    };
    await expect(t.create().handleDeal(dealId)).rejects.toThrow("stopped");
    t.crm.updateDeal = update;

    const again = t.create();
    await again.runPending(new Date(NOW.getTime() - 86_400_000));
    await again.runPending(new Date(NOW.getTime() - 86_400_000));
    const tasks = t.crm.snapshot().tasks;
    expect(tasks).toHaveLength(1);
    expect(tasks[0]?.description).toContain("Look in the sent mail first");
    expect(t.email.sent).toHaveLength(1);
  });
});
