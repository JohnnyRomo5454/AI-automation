import {
  createLogger,
  INVOICE_FIELDS,
  MemoryQueue,
  PAYMENT_FIELDS,
  safeValue,
  type AiAdapter,
  type Alerts,
  type CrmAdapter,
  type Deal,
  type Logger,
  type RecordRef,
} from "../../../src/core/index.ts";
import { parseConfig, type PaymentConfig } from "./config.ts";
import { EMPTY_DATA, fingerprint, normalizeReference, readReceipt, sanitize, type Receipt, type ReceiptData } from "./receipt.ts";
import { decide, type Decision, type Invoice, type Reason, type Seen } from "./rules.ts";

export interface VerifyRequest {
  receipt: Receipt;
  /** The invoice it pays. Without it, the contact's pending invoices or the invoice number in the text are used. */
  dealId?: string;
  contactId?: string;
  /** Data typed by a person, used instead of the AI reading. */
  typed?: Partial<ReceiptData>;
}

export interface Verification {
  decision: Decision;
  /** Signs of fraud or of an AI misreading: the team is alerted. */
  suspicious: boolean;
  reasons: Reason[];
  data: ReceiptData;
  readBy: "ai" | "person" | "nobody";
  dealId?: string;
  invoiceNumber?: string;
  expected?: { amount: number; currency: string };
  taskId?: string;
}

export interface PaymentVerificationOptions {
  crm: CrmAdapter;
  ai: AiAdapter;
  /** Where suspicious receipts are reported. */
  alerts?: Alerts;
  /** Raw or parsed config. Validated here. */
  config?: unknown;
  logger?: Logger;
  now?: () => Date;
}

/** Custom fields of the deal while a receipt waits for a person. */
const PENDING = "payment_pending";
const PENDING_TASK = "payment_review_task";

const HOUR = 3_600_000;

const field = (deal: Deal, name: string): string | undefined => {
  const value = deal.customFields[name];
  return typeof value === "string" && value !== "" ? value : undefined;
};

const lines = (deal: Deal, name: string): string[] => field(deal, name)?.split("\n") ?? [];

interface Pending {
  data: ReceiptData;
  file?: string;
}

function pendingOf(deal: Deal): Pending | undefined {
  try {
    const value = JSON.parse(field(deal, PENDING) ?? "") as Pending;
    return { ...value, data: { ...EMPTY_DATA, ...value.data } };
  } catch {
    return undefined;
  }
}

/** "BANK|REFERENCE", both normalized. */
const referenceKey = (data: ReceiptData): string | undefined =>
  data.reference === null ? undefined : `${normalizeReference(data.bank ?? "")}|${normalizeReference(data.reference)}`;

export class PaymentVerification {
  readonly #crm: CrmAdapter;
  readonly #ai: AiAdapter;
  readonly #alerts: Alerts | undefined;
  readonly #config: PaymentConfig;
  readonly #logger: Logger;
  readonly #now: () => Date;
  /** One receipt at a time: two copies sent together must not both pass. */
  readonly #queue = new MemoryQueue({ concurrency: 1 });

  constructor(options: PaymentVerificationOptions) {
    this.#crm = options.crm;
    this.#ai = options.ai;
    this.#alerts = options.alerts;
    this.#config = parseConfig(options.config);
    this.#logger = options.logger ?? createLogger({ scope: "payment-verification" });
    this.#now = options.now ?? (() => new Date());
  }

  verify(request: VerifyRequest): Promise<Verification> {
    return this.#queue.add(() => this.#verify(request));
  }

  async #read(request: VerifyRequest): Promise<{ data: ReceiptData; readBy: Verification["readBy"] }> {
    if (request.typed) return { data: sanitize(request.typed), readBy: "person" };
    if (!this.#config.ai.enabled) return { data: EMPTY_DATA, readBy: "nobody" };
    try {
      return { data: await readReceipt(this.#ai, request.receipt, this.#config.ai.timeoutMs), readBy: "ai" };
    } catch (error) {
      this.#logger.warn("The AI could not read the receipt", { error });
      return { data: EMPTY_DATA, readBy: "nobody" };
    }
  }

  async #toInvoice(deal: Deal): Promise<Invoice> {
    const contact = await this.#crm.getContact(deal.contactId);
    const total = deal.customFields[INVOICE_FIELDS.total];
    const number = field(deal, INVOICE_FIELDS.number);
    const issuedAt = field(deal, INVOICE_FIELDS.issuedAt);
    return {
      dealId: deal.id,
      total: typeof total === "number" ? total : deal.amount,
      currency: deal.currency,
      customer: [contact.firstName, contact.lastName].filter(Boolean).join(" "),
      paid: field(deal, PAYMENT_FIELDS.status) === "paid",
      ...(contact.company !== undefined && { company: contact.company }),
      ...(number !== undefined && { number }),
      ...(issuedAt !== undefined && { issuedAt }),
    };
  }

  /** The invoice this receipt is for, only when there is no doubt. */
  async #match(request: VerifyRequest, data: ReceiptData, deals: readonly Deal[]): Promise<Deal | undefined> {
    if (request.dealId !== undefined) return this.#crm.getDeal(request.dealId);
    const stages = await this.#crm.listStages();
    // Invoiced or won, not lost and not yet paid.
    const pending = deals.filter((deal) => {
      const outcome = stages.find((stage) => stage.id === deal.stageId)?.outcome;
      return (
        outcome !== "lost" &&
        (outcome === "won" || field(deal, INVOICE_FIELDS.number) !== undefined) &&
        field(deal, PAYMENT_FIELDS.status) !== "paid"
      );
    });
    const written = normalizeReference(request.receipt.text ?? "");
    const named = pending.filter((deal) => {
      const number = field(deal, INVOICE_FIELDS.number);
      return number !== undefined && written.includes(normalizeReference(number));
    });
    if (named.length === 1) return named[0];
    if (request.contactId === undefined) return undefined;

    const theirs = pending.filter((deal) => deal.contactId === request.contactId);
    if (theirs.length === 1) return theirs[0];
    const sameAmount: Deal[] = [];
    for (const deal of theirs) {
      const { total } = await this.#toInvoice(deal);
      if (data.amount !== null && Math.abs(total - data.amount) <= this.#config.amountTolerance) sameAmount.push(deal);
    }
    return sameAmount.length === 1 ? sameAmount[0] : undefined;
  }

  #seen(deals: readonly Deal[], dealId: string | undefined, data: ReceiptData, file: string | undefined): Seen {
    const seen: Seen = { reference: "new", file: "new" };
    const key = referenceKey(data);
    const number = key?.split("|")[1];
    for (const deal of deals) {
      const accepted = lines(deal, PAYMENT_FIELDS.references);
      if (key !== undefined && accepted.some((item) => item.split("|")[1] === number)) {
        if (deal.id === dealId && accepted.includes(key)) seen.reference = "this_invoice";
        else if (accepted.includes(key)) seen.reference = "other_invoice";
        else if (seen.reference === "new") seen.reference = "other_bank";
      }
      if (file !== undefined && lines(deal, PAYMENT_FIELDS.receipts).includes(file)) {
        seen.file = deal.id === dealId ? "this_invoice" : "other_invoice";
      }
      // Waiting for a person. The same receipt again for the same invoice just updates that review.
      const waiting = pendingOf(deal);
      if (seen.reference === "new" && deal.id !== dealId && waiting && referenceKey(waiting.data)?.split("|")[1] === number && number) {
        seen.reference = "in_review";
      }
    }
    return seen;
  }

  async #verify(request: VerifyRequest): Promise<Verification> {
    const { data, readBy } = await this.#read(request);
    const deals = await this.#crm.listDeals();
    const deal = await this.#match(request, data, deals);
    const invoice = deal && (await this.#toInvoice(deal));
    const file = fingerprint(request.receipt);

    const { decision, reasons } = decide({
      data,
      seen: this.#seen(deals, deal?.id, data, file),
      now: this.#now(),
      config: this.#config,
      ...(invoice && { invoice }),
      ...(readBy === "ai" && !request.receipt.image && request.receipt.text !== undefined && { sourceText: request.receipt.text }),
    });

    const result: Verification = {
      decision,
      reasons,
      suspicious: reasons.some((reason) => reason.suspicious),
      data,
      readBy,
      ...(invoice && {
        dealId: invoice.dealId,
        expected: { amount: invoice.total, currency: invoice.currency },
        ...(invoice.number !== undefined && { invoiceNumber: invoice.number }),
      }),
    };

    if (deal && decision === "approved") await this.#markPaid(deal, { data, ...(file && { file }) });
    if (decision === "review") await this.#askPerson(result, deal, request.contactId, file);

    const target: RecordRef | undefined = deal
      ? { type: "deal", id: deal.id }
      : request.contactId !== undefined
        ? { type: "contact", id: request.contactId }
        : undefined;
    if (target) await this.#crm.createNote({ target, body: this.#describe(result) });
    if (result.suspicious) await this.#alert(result, deal);
    return result;
  }

  async #markPaid(deal: Deal, { data, file }: Pending): Promise<void> {
    const current = await this.#crm.getDeal(deal.id);
    const key = referenceKey(data);
    await this.#crm.updateDeal(deal.id, {
      customFields: {
        [PAYMENT_FIELDS.status]: "paid",
        [PAYMENT_FIELDS.paidAt]: this.#now().toISOString(),
        [PAYMENT_FIELDS.amount]: data.amount,
        [PAYMENT_FIELDS.bank]: data.bank,
        [PAYMENT_FIELDS.references]: [...new Set([...lines(current, PAYMENT_FIELDS.references), ...(key ? [key] : [])])].join("\n"),
        [PAYMENT_FIELDS.receipts]: [...new Set([...lines(current, PAYMENT_FIELDS.receipts), ...(file ? [file] : [])])].join("\n"),
        [PENDING]: null,
        [PENDING_TASK]: null,
      },
    });
  }

  async #askPerson(result: Verification, deal: Deal | undefined, contactId: string | undefined, file: string | undefined): Promise<void> {
    const label = result.invoiceNumber ?? deal?.title ?? "unknown invoice";
    const target: RecordRef | undefined = deal
      ? { type: "deal", id: deal.id }
      : contactId !== undefined
        ? { type: "contact", id: contactId }
        : undefined;
    const open = deal && field(deal, PENDING_TASK);
    const task = open
      ? await this.#crm.updateTask(open, { description: result.reasons.map((reason) => `- ${reason.message}`).join("\n") })
      : await this.#crm.createTask({
          title: `Check the payment of ${label}`,
          description: result.reasons.map((reason) => `- ${reason.message}`).join("\n"),
          priority: result.suspicious ? "urgent" : "high",
          dueAt: new Date(this.#now().getTime() + this.#config.taskDueInHours * HOUR).toISOString(),
          ...(target && { target }),
          ...(deal?.ownerId !== undefined && { assigneeId: deal.ownerId }),
        });
    result.taskId = task.id;
    if (!deal) return;
    const paid = field(deal, PAYMENT_FIELDS.status) === "paid";
    await this.#crm.updateDeal(deal.id, {
      customFields: {
        [PENDING]: JSON.stringify({ data: result.data, ...(file && { file }) } satisfies Pending),
        [PENDING_TASK]: task.id,
        ...(!paid && { [PAYMENT_FIELDS.status]: "review" }),
      },
    });
  }

  /** A person checked the bank account and accepts the receipt that was waiting. */
  approve(dealId: string, by: string): Promise<void> {
    return this.#resolve(dealId, by, "approved");
  }

  /** A person refuses the receipt that was waiting. */
  reject(dealId: string, by: string, why?: string): Promise<void> {
    return this.#resolve(dealId, by, "rejected", why);
  }

  #resolve(dealId: string, by: string, decision: "approved" | "rejected", why?: string): Promise<void> {
    return this.#queue.add(async () => {
      const user = await this.#crm.getUser(by);
      if (!user.active) throw new Error(`${user.name} is not an active user`);
      const deal = await this.#crm.getDeal(dealId);
      const pending = pendingOf(deal);
      if (!pending) throw new Error(`No receipt is waiting for review on deal ${dealId}`);
      const task = field(deal, PENDING_TASK);

      if (decision === "approved") {
        // What the AI could not read, the person confirmed against the invoice.
        const { total } = await this.#toInvoice(deal);
        await this.#markPaid(deal, { ...pending, data: { ...pending.data, amount: pending.data.amount ?? total } });
      } else {
        const wasPaid = field(deal, PAYMENT_FIELDS.status) === "paid";
        await this.#crm.updateDeal(dealId, {
          customFields: { [PENDING]: null, [PENDING_TASK]: null, ...(!wasPaid && { [PAYMENT_FIELDS.status]: null }) },
        });
      }
      if (task !== undefined) await this.#crm.updateTask(task, { status: "done" });
      const reason = why ? `: ${why.slice(0, 300)}` : "";
      await this.#crm.createNote({
        target: { type: "deal", id: dealId },
        body: `Payment receipt ${decision} by ${user.name}${reason}`,
        authorId: user.id,
      });
    });
  }

  #describe({ decision, data, reasons, readBy, invoiceNumber }: Verification): string {
    const show = (value: string | number | null) => (value === null ? "-" : typeof value === "number" ? String(value) : (safeValue(value, 80) ?? "-"));
    return [
      `Payment receipt ${decision.toUpperCase()}${invoiceNumber ? ` · ${invoiceNumber}` : ""}`,
      `Amount: ${show(data.amount)} ${data.currency ?? ""}`.trim(),
      `Date: ${show(data.date)} · Bank: ${show(data.bank)} · Reference: ${show(data.reference)}`,
      `From: ${show(data.holder)} · To: ${show(data.beneficiary)}`,
      `Read by: ${readBy}`,
      ...reasons.map((reason) => `- ${reason.message}`),
    ].join("\n");
  }

  async #alert(result: Verification, deal: Deal | undefined): Promise<void> {
    const managers = (await this.#crm.listUsers({ active: true })).filter((user) => user.role === "manager").map((user) => user.id);
    await this.#alerts?.send({
      level: "critical",
      title: `Suspicious payment receipt${result.invoiceNumber ? ` for ${result.invoiceNumber}` : ""}`,
      message: result.reasons
        .filter((reason) => reason.suspicious)
        .map((reason) => reason.message)
        .join(". "),
      recipients: [...new Set([...(deal?.ownerId ? [deal.ownerId] : []), ...managers])],
      context: { decision: result.decision, ...(deal && { dealId: deal.id }) },
    });
  }
}
