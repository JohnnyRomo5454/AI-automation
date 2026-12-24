import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  addressFor,
  createLogger,
  detectLanguage,
  formatMoney,
  INVOICE_FIELDS,
  MemoryQueue,
  PAYMENT_FIELDS,
  retry,
  safeName,
  safeValue,
  type AiAdapter,
  type CrmAdapter,
  type Contact,
  type Deal,
  type Language,
  type Logger,
  type MessageChannel,
  type RetryOptions,
  isRetryableHttpError,
  mayHaveBeenSent,
} from "../../../src/core/index.ts";
import { parseConfig, type InvoiceConfig } from "./config.ts";
import { buildDocument, formatDay, type DocumentModel, type DocumentType } from "./document.ts";
import { computeTotals, type Totals } from "./money.ts";
import { renderPdf } from "./pdf.ts";
import { writeEmail, writeScope, type Email } from "./writing.ts";

export interface Result {
  /**
   * - `created`: the PDF exists and the deal carries its number
   * - `already`: this deal had its document
   * - `skipped`: not won, or nothing to charge
   */
  status: "created" | "already" | "skipped";
  dealId: string;
  reason?: string;
  type?: DocumentType;
  number?: string;
  totals?: Totals;
  currency?: string;
  /** Path of the PDF. */
  file?: string;
  document?: DocumentModel;
  email?: Email;
  sent?: boolean;
  /** Why it was not sent by itself. */
  held?: string;
  /** Scope the AI proposes from internal notes, not printed on the document. */
  suggestedScope?: string;
  taskId?: string;
}

export interface DealToInvoiceOptions {
  crm: CrmAdapter;
  ai: AiAdapter;
  /** Needed with `send: "auto"`. It must send attachments. */
  email?: MessageChannel;
  /** Raw or parsed config. Validated here. */
  config?: unknown;
  logger?: Logger;
  now?: () => Date;
  retry?: RetryOptions;
}

const DOCUMENT_TYPE = "document_type";
const SENT_AT = "invoice_sent_at";
const CONTRACT_TOTAL = "contract_total";
const REVIEW_TASK = "document_task";
const AMOUNT_TASK = "document_amount_task";
/** Set with the number, cleared once the document was sent or handed to a person. Left behind when the process stops in between. */
const UNFINISHED = "document_unfinished";
const DAY = 86_400_000;

const field = (deal: Deal, name: string): string | undefined => {
  const value = deal.customFields[name];
  return typeof value === "string" && value !== "" ? value : undefined;
};

export class DealToInvoice {
  readonly #crm: CrmAdapter;
  readonly #ai: AiAdapter;
  readonly #email: MessageChannel | undefined;
  readonly #config: InvoiceConfig;
  readonly #logger: Logger;
  readonly #now: () => Date;
  readonly #retry: RetryOptions;
  /** One document at a time, so two deals never get the same number. */
  readonly #queue = new MemoryQueue({ concurrency: 1 });

  constructor(options: DealToInvoiceOptions) {
    this.#crm = options.crm;
    this.#ai = options.ai;
    this.#email = options.email;
    this.#config = parseConfig(options.config);
    this.#logger = options.logger ?? createLogger({ scope: "deal-to-invoice" });
    this.#now = options.now ?? (() => new Date());
    this.#retry = options.retry ?? {};
    if (this.#config.send === "auto" && this.#email?.name !== "email") {
      throw new Error('send is "auto", so an email channel is needed');
    }
  }

  /**
   * Listens to the CRM: a deal that becomes Won gets its document. Returns the function that stops listening.
   * `onResult` is told what happened each time.
   */
  start(onResult?: (result: Result) => void): () => void {
    return this.#crm.on("deal.stage_changed", async ({ record, from, to }) => {
      if (to.outcome === "won") {
        const result = await this.handleDeal(record.id);
        onResult?.(result);
      } else if (from.outcome === "won") {
        await this.#reopened(record.id);
      }
    });
  }

  /** For a CRM webhook, or to do it by hand. Safe to call again. */
  handleDeal(dealId: string): Promise<Result> {
    return this.#queue.add(() => this.#handle(dealId, false));
  }

  /** Makes the PDF again with the same number, after the notes or the data were corrected. Never sends it. Not once it was sent. */
  rebuild(dealId: string): Promise<Result> {
    return this.#queue.add(() => this.#handle(dealId, true));
  }

  /** A person checked the document and sends it. */
  send(dealId: string, by: string): Promise<void> {
    return this.#queue.add(async () => {
      const email = this.#email;
      if (email?.name !== "email") throw new Error("An email channel is needed to send");
      const user = await this.#crm.getUser(by);
      if (!user.active) throw new Error(`${user.name} is not an active user`);
      const deal = await this.#crm.getDeal(dealId);
      const number = field(deal, INVOICE_FIELDS.number);
      if (number === undefined) throw new Error(`Deal ${dealId} has no document yet`);
      if (field(deal, SENT_AT) !== undefined) throw new Error(`${number} was already sent`);
      if (!(await this.#isWon(deal))) throw new Error(`The deal is no longer won: do not send ${number}`);
      const contact = await this.#crm.getContact(deal.contactId);
      const to = addressFor("email", contact);
      if (to === undefined) throw new Error("The contact has no email");

      const pdf = await readFile(this.#path(number));
      const type: DocumentType = field(deal, DOCUMENT_TYPE) === "contract" ? "contract" : "invoice";
      const total = deal.customFields[type === "invoice" ? INVOICE_FIELDS.total : CONTRACT_TOTAL];
      const dueAt = field(deal, INVOICE_FIELDS.dueAt);
      const draft = await this.#writeEmail(
        contact,
        deal,
        type,
        number,
        typeof total === "number" ? total : computeTotals(deal.amount, deal.currency, this.#config).total,
        dueAt === undefined ? undefined : new Date(dueAt),
      );
      await this.#deliver(email, to, draft, number, pdf);
      await this.#crm.updateDeal(dealId, { customFields: { [SENT_AT]: this.#now().toISOString(), [UNFINISHED]: null } });
      const task = field(deal, REVIEW_TASK);
      if (task !== undefined) await this.#crm.updateTask(task, { status: "done" });
      await this.#crm.createNote({
        target: { type: "deal", id: dealId },
        body: `${number} sent to ${to} by ${user.name}`,
        authorId: user.id,
      });
    });
  }

  /**
   * Deals won since that moment and still without a document, in case an event was missed. Call it from cron.
   * The date keeps old sales from being invoiced when you first install this.
   */
  async runPending(since: Date): Promise<Result[]> {
    const won = new Set((await this.#crm.listStages()).filter((stage) => stage.outcome === "won").map((stage) => stage.id));
    const results: Result[] = [];
    for (const deal of await this.#crm.listDeals()) {
      const unfinished = field(deal, UNFINISHED) !== undefined;
      if (!won.has(deal.stageId) || (field(deal, INVOICE_FIELDS.number) !== undefined && !unfinished)) continue;
      if (deal.closedAt === undefined || Date.parse(deal.closedAt) < since.getTime()) continue;
      try {
        results.push(await this.handleDeal(deal.id));
      } catch (error) {
        this.#logger.error("Document not created", { dealId: deal.id, error });
        results.push({ status: "skipped", dealId: deal.id, reason: error instanceof Error ? error.message : "failed" });
      }
    }
    return results;
  }

  /** The next number of the series: one more than the highest in the CRM or in the output folder's counter. */
  async #nextNumber(prefix: string): Promise<number> {
    let highest = this.#config.numbering.start - 1;
    for (const deal of await this.#crm.listDeals()) {
      const number = field(deal, INVOICE_FIELDS.number);
      if (number?.startsWith(prefix)) {
        const value = Number(number.slice(prefix.length));
        if (Number.isInteger(value)) highest = Math.max(highest, value);
      }
    }
    // A deleted deal must not free its number.
    return Math.max(highest, (await this.#counter())[prefix] ?? 0) + 1;
  }

  async #counter(): Promise<Record<string, number>> {
    try {
      return JSON.parse(await readFile(join(this.#config.outputDir, "numbering.json"), "utf8")) as Record<string, number>;
    } catch {
      return {};
    }
  }

  async #isWon(deal: Deal): Promise<boolean> {
    return (await this.#crm.listStages()).some((stage) => stage.id === deal.stageId && stage.outcome === "won");
  }

  #path(number: string): string {
    return join(this.#config.outputDir, `${number}.pdf`);
  }

  async #writeEmail(
    contact: Contact,
    deal: Deal,
    type: DocumentType,
    number: string,
    total: number,
    dueAt: Date | undefined,
  ): Promise<Email> {
    const language = this.#language(contact, deal);
    return writeEmail({
      ai: this.#ai,
      facts: {
        type,
        language,
        firstName: safeName(contact.firstName) ?? "",
        company: this.#config.company.name,
        number,
        total: formatMoney(total, deal.currency, language),
        ...(type === "invoice" && dueAt && { dueDate: formatDay(dueAt, this.#config.timezone, language) }),
      },
      useAi: this.#config.ai.enabled,
      timeoutMs: this.#config.ai.timeoutMs,
    });
  }

  async #deliver(channel: MessageChannel, to: string, email: Email, number: string, pdf: Buffer): Promise<void> {
    await retry(
      () =>
        channel.send({
          to,
          subject: email.subject,
          body: email.body,
          attachments: [{ filename: `${number}.pdf`, contentType: "application/pdf", content: pdf }],
          idempotencyKey: `document:${number}`,
        }),
      { ...this.#retry, shouldRetry: (error) => !mayHaveBeenSent(error) && (this.#retry.shouldRetry ?? isRetryableHttpError)(error) },
    );
  }

  async #handle(dealId: string, rebuild: boolean): Promise<Result> {
    const deal = await this.#crm.getDeal(dealId);
    const existing = field(deal, INVOICE_FIELDS.number);
    if (existing !== undefined && !rebuild) {
      if (field(deal, UNFINISHED) !== undefined) await this.#finish(deal, existing);
      return { status: "already", dealId, number: existing };
    }
    if (rebuild && existing === undefined) throw new Error(`Deal ${dealId} has no document to make again`);
    if (rebuild && field(deal, SENT_AT) !== undefined) throw new Error(`${existing ?? ""} was already sent: correct it with a new document`);
    if (rebuild && deal.customFields[PAYMENT_FIELDS.amount] !== undefined) throw new Error(`${existing ?? ""} already has payments`);
    if (!(await this.#isWon(deal))) return { status: "skipped", dealId, reason: "The deal is not won" };
    const amountTask = field(deal, AMOUNT_TASK);
    if (!(deal.amount > 0)) {
      // Asked once: cron calls this again and again.
      const task = amountTask ?? (await this.#task(deal, "Add the amount to create the invoice", `The won deal "${deal.title}" has no amount.`));
      if (amountTask === undefined) await this.#crm.updateDeal(dealId, { customFields: { [AMOUNT_TASK]: task } });
      return { status: "skipped", dealId, reason: "The deal has no amount", taskId: task };
    }

    const config = this.#config;
    const contact = await this.#crm.getContact(deal.contactId);
    // The kind is saved on the deal with the document, so a rebuilt one keeps it.
    const asked = field(deal, DOCUMENT_TYPE);
    const type: DocumentType = asked === "contract" || asked === "invoice" ? asked : config.documentType;
    const language = this.#language(contact, deal);
    const prefix = type === "invoice" ? config.numbering.invoicePrefix : config.numbering.contractPrefix;
    const sequence = existing === undefined ? await this.#nextNumber(prefix) : Number(existing.slice(prefix.length));
    const number = existing ?? `${prefix}${sequence}`;

    const firstIssued = field(deal, INVOICE_FIELDS.issuedAt);
    const issuedAt = firstIssued === undefined ? this.#now() : new Date(firstIssued);
    const dueAt = new Date(issuedAt.getTime() + config.paymentTermsDays * DAY);
    const totals = computeTotals(deal.amount, deal.currency, config);
    const scope = await writeScope({
      crm: this.#crm,
      ai: this.#ai,
      deal,
      language,
      useAi: config.ai.enabled,
      timeoutMs: config.ai.timeoutMs,
    });
    const name = [contact.firstName, contact.lastName].filter(Boolean).join(" ");
    // A title with a link, an amount or a promise is not printed, and a person is told.
    const title = safeValue(deal.title, 160);
    const concern =
      title === undefined ? `the deal title was not printed: "${deal.title.slice(0, 100)}" has a link, an amount or a promise` : scope.concern;
    const document = buildDocument(
      {
        type,
        number,
        language,
        issuedAt,
        dueAt,
        customer: {
          name,
          ...(contact.company !== undefined && { company: contact.company }),
          ...(contact.email !== undefined && { email: contact.email }),
          ...(contact.phone !== undefined && { phone: contact.phone }),
        },
        title: title ?? (language === "es" ? "Servicios" : "Services"),
        currency: deal.currency,
        totals,
        ...(scope.text !== undefined && { scope: scope.text }),
      },
      config,
    );
    const pdf = await renderPdf(document, issuedAt);
    await mkdir(config.outputDir, { recursive: true });
    const file = this.#path(number);
    await writeFile(file, pdf);

    // The number is taken only now, when the document exists.
    const counter = await this.#counter();
    await writeFile(
      join(config.outputDir, "numbering.json"),
      JSON.stringify({ ...counter, [prefix]: Math.max(sequence, counter[prefix] ?? 0) }),
    );
    await this.#crm.updateDeal(dealId, {
      customFields: {
        [INVOICE_FIELDS.number]: number,
        [UNFINISHED]: "yes",
        [DOCUMENT_TYPE]: type,
        // A contract is not yet money owed: its total and due date are kept apart from invoices.
        ...(type === "invoice" && {
          [INVOICE_FIELDS.total]: totals.total,
          [INVOICE_FIELDS.issuedAt]: issuedAt.toISOString(),
          [INVOICE_FIELDS.dueAt]: dueAt.toISOString(),
        }),
        ...(type === "contract" && { [CONTRACT_TOTAL]: totals.total }),
      },
    });

    const total = formatMoney(totals.total, deal.currency, language);
    const email = await this.#writeEmail(contact, deal, type, number, totals.total, type === "invoice" ? dueAt : undefined);

    if (amountTask !== undefined) await this.#crm.updateTask(amountTask, { status: "done" });

    const result: Result = {
      status: "created",
      dealId,
      type,
      number,
      totals,
      currency: deal.currency,
      file,
      document,
      email,
      ...(scope.suggestion !== undefined && { suggestedScope: scope.suggestion }),
    };
    // Someone is correcting this document, so they see it before it goes out.
    const held =
      existing === undefined
        ? await this.#sendByItself(contact, email, number, pdf, concern)
        : `Made again: check it and send it${concern === undefined ? "" : ` (${concern})`}`;
    const open = field(deal, REVIEW_TASK);
    if (held === undefined) {
      result.sent = true;
      if (open !== undefined) await this.#crm.updateTask(open, { status: "done" });
      await this.#crm.updateDeal(dealId, { customFields: { [SENT_AT]: this.#now().toISOString(), [UNFINISHED]: null } });
    } else {
      result.sent = false;
      result.held = held;
      const description = [
        held,
        // In review mode the reason above is generic: what to look at still has to be said.
        ...(concern !== undefined && !held.includes(concern) ? [`Check: ${concern}`] : []),
        `File: ${file}`,
        ...(scope.suggestion ? [`Suggested scope (internal, not printed): ${scope.suggestion}`] : []),
        "",
        `Subject: ${email.subject}`,
        "",
        email.body,
      ].join("\n");
      result.taskId =
        open === undefined
          ? await this.#task(deal, `Review and send ${number}`, description)
          : (await this.#crm.updateTask(open, { description })).id;
      await this.#crm.updateDeal(dealId, { customFields: { [REVIEW_TASK]: result.taskId, [UNFINISHED]: null } });
    }
    await this.#crm.createNote({
      target: { type: "deal", id: dealId },
      body: [
        `${document.title} ${number} ${existing === undefined ? "created" : "made again"} · ${total}`,
        `File: ${file}`,
        result.sent ? `Sent by email to ${contact.email ?? ""}` : `Not sent: ${held ?? ""}`,
      ].join("\n"),
    });
    return result;
  }

  /**
   * The process stopped after the number was taken. The email may have gone out just before, so it is not sent again:
   * a person checks and decides.
   */
  async #finish(deal: Deal, number: string): Promise<void> {
    const taskId =
      field(deal, REVIEW_TASK) ??
      (await this.#task(
        deal,
        `Review and send ${number}`,
        [`The process stopped before it could confirm the sending of ${number}.`, "Look in the sent mail first. If it is not there, check the file and send it.", `File: ${this.#path(number)}`].join("\n"),
      ));
    await this.#crm.updateDeal(deal.id, { customFields: { [REVIEW_TASK]: taskId, [UNFINISHED]: null } });
    this.#logger.warn("Document left unfinished, handed to a person", { dealId: deal.id, number });
  }

  /** Emails the document when that is allowed and safe. Returns why not, otherwise. */
  async #sendByItself(
    contact: Contact,
    email: Email,
    number: string,
    pdf: Buffer,
    concern: string | undefined,
  ): Promise<string | undefined> {
    if (this.#config.send !== "auto") return "A person checks documents before they go out";
    if (contact.doNotContact) return "The contact asked not to receive automatic messages";
    const to = addressFor("email", contact);
    if (to === undefined) return "The contact has no email";
    if (concern !== undefined) return `Check first: ${concern}`;
    try {
      await this.#deliver(this.#email as MessageChannel, to, email, number, pdf);
      return undefined;
    } catch (error) {
      this.#logger.error("Document not emailed", { number, error });
      return mayHaveBeenSent(error) ? "The email was not confirmed: look in the sent mail before sending it again" : "The email could not be sent";
    }
  }

  async #task(deal: Deal, title: string, description: string): Promise<string> {
    const task = await this.#crm.createTask({
      title,
      description,
      priority: "high",
      target: { type: "deal", id: deal.id },
      dueAt: new Date(this.#now().getTime() + DAY).toISOString(),
      ...(deal.ownerId !== undefined && { assigneeId: deal.ownerId }),
    });
    return task.id;
  }

  /** A won deal was reopened or lost after its document went out: a person decides what to do with it. */
  async #reopened(dealId: string): Promise<void> {
    const deal = await this.#crm.getDeal(dealId);
    const number = field(deal, INVOICE_FIELDS.number);
    if (number === undefined) return;
    await this.#task(deal, `Check ${number}: the deal is no longer won`, "Cancel or correct the document with your accountant.");
  }

  #language(contact: Contact, deal: Deal): Language {
    const known = contact.language?.slice(0, 2).toLowerCase();
    if (known === "en" || known === "es") return known;
    return detectLanguage(deal.title, this.#config.defaultLanguage);
  }
}
