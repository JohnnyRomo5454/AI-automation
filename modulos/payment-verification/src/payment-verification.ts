import {
  balanceOf,
  createLogger,
  INVOICE_FIELDS,
  invoiceTotal,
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

/** Custom fields of the deal while receipts wait for a person. */
const PENDING = "payment_pending";
const PENDING_TASK = "payment_review_task";

const HOUR = 3_600_000;
const MAX_WAITING = 10;

const field = (deal: Deal, name: string): string | undefined => {
  const value = deal.customFields[name];
  return typeof value === "string" && value !== "" ? value : undefined;
};

const lines = (deal: Deal, name: string): string[] => field(deal, name)?.split("\n") ?? [];

interface Pending {
  data: ReceiptData;
  file?: string;
}

/** The receipts waiting on a deal, oldest first. */
function pendingOf(deal: Deal): Pending[] {
  try {
    const value = JSON.parse(field(deal, PENDING) ?? "") as Pending[];
    return value.map((item) => ({ ...item, data: { ...EMPTY_DATA, ...item.data } }));
  } catch {
    return [];
  }
}

/** "BANK|REFERENCE", both normalized. */
const referenceKey = (data: ReceiptData): string | undefined =>
  data.reference === null ? undefined : `${normalizeReference(data.bank ?? "")}|${normalizeReference(data.reference)}`;

const referenceOf = (data: ReceiptData): string => normalizeReference(data.reference ?? "");

/** The same file, or the same transfer. */
const sameReceipt = (a: Pending, b: Pending): boolean =>
  (a.file !== undefined && a.file === b.file) || (referenceKey(a.data) !== undefined && referenceKey(a.data) === referenceKey(b.data));

/** "INV-100" is not inside "INV-1001". */
function mentions(text: string, number: string): boolean {
  const pattern = number
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .join("[\\s#._/-]*");
  return pattern !== "" && new RegExp(`(?<![\\p{L}\\p{N}])${pattern}(?![\\p{L}\\p{N}])`, "iu").test(text);
}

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
    const number = field(deal, INVOICE_FIELDS.number);
    const issuedAt = field(deal, INVOICE_FIELDS.issuedAt);
    return {
      dealId: deal.id,
      total: invoiceTotal(deal),
      balance: balanceOf(deal),
      currency: deal.currency,
      customer: [contact.firstName, contact.lastName].filter(Boolean).join(" "),
      paid: field(deal, PAYMENT_FIELDS.status) === "paid",
      ...(contact.company !== undefined && { company: contact.company }),
      ...(number !== undefined && { number }),
      ...(issuedAt !== undefined && { issuedAt }),
    };
  }

  /** The invoice this receipt is for, only when there is no doubt. */
  async #match(
    request: VerifyRequest,
    data: ReceiptData,
    deals: readonly Deal[],
    file: string | undefined,
  ): Promise<Deal | undefined> {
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
    const named = pending.filter((deal) => mentions(request.receipt.text ?? "", field(deal, INVOICE_FIELDS.number) ?? ""));
    if (named.length === 1) return named[0];
    if (request.contactId === undefined) return undefined;

    // The customer sent again a receipt we already have: it belongs to the same invoice, and is not fraud.
    const known = deals.filter(
      (deal) =>
        deal.contactId === request.contactId &&
        ((file !== undefined && lines(deal, PAYMENT_FIELDS.receipts).includes(file)) ||
          lines(deal, PAYMENT_FIELDS.references).includes(referenceKey(data) ?? "-") ||
          pendingOf(deal).some((item) => sameReceipt(item, { data, ...(file !== undefined && { file }) }))),
    );
    if (known.length === 1) return known[0];

    const theirs = pending.filter((deal) => deal.contactId === request.contactId);
    if (theirs.length === 1) return theirs[0];
    const sameAmount: Deal[] = [];
    for (const deal of theirs) {
      if (data.amount !== null && Math.abs(balanceOf(deal) - data.amount) <= this.#config.amountTolerance) sameAmount.push(deal);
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
      if (seen.reference === "new" && deal.id !== dealId && number && pendingOf(deal).some((item) => referenceOf(item.data) === number)) {
        seen.reference = "in_review";
      }
    }
    return seen;
  }

  async #verify(request: VerifyRequest): Promise<Verification> {
    const { data, readBy } = await this.#read(request);
    const deals = await this.#crm.listDeals();
    const file = fingerprint(request.receipt);
    const deal = await this.#match(request, data, deals, file);
    const invoice = deal && (await this.#toInvoice(deal));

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
        expected: { amount: invoice.paid ? invoice.total : invoice.balance, currency: invoice.currency },
        ...(invoice.number !== undefined && { invoiceNumber: invoice.number }),
      }),
    };

    if (deal && decision === "approved") await this.#approveByRules(deal, { data, ...(file !== undefined && { file }) });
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

  /** Adds an accepted payment to the deal. The invoice is paid once the payments reach its total. */
  async #accept(dealId: string, payment: Pending, amountReceived?: number): Promise<{ received: number; owed: number }> {
    const deal = await this.#crm.getDeal(dealId);
    const before = deal.customFields[PAYMENT_FIELDS.amount];
    const total = invoiceTotal(deal);
    // What the AI could not read, the person confirmed against the invoice.
    const { currency } = payment.data;
    if (amountReceived !== undefined && !(Number.isFinite(amountReceived) && amountReceived > 0)) throw new Error("The amount received has to be more than zero");
    if (amountReceived === undefined && currency !== null && currency !== deal.currency) {
      throw new Error(`The receipt is in ${currency} and the invoice in ${deal.currency}. Say how much reached the account in ${deal.currency}`);
    }
    const amount = amountReceived ?? payment.data.amount ?? balanceOf(deal);
    const received = Math.round(((typeof before === "number" ? before : 0) + amount) * 100) / 100;
    const paid = field(deal, PAYMENT_FIELDS.status) === "paid" || received >= total - this.#config.amountTolerance;
    const key = referenceKey(payment.data);
    const add = (name: string, value: string | undefined) => [...new Set([...lines(deal, name), ...(value ? [value] : [])])].join("\n");
    await this.#crm.updateDeal(dealId, {
      customFields: {
        [PAYMENT_FIELDS.amount]: received,
        [PAYMENT_FIELDS.bank]: payment.data.bank,
        [PAYMENT_FIELDS.references]: add(PAYMENT_FIELDS.references, key),
        [PAYMENT_FIELDS.receipts]: add(PAYMENT_FIELDS.receipts, payment.file),
        ...(paid && { [PAYMENT_FIELDS.status]: "paid", [PAYMENT_FIELDS.paidAt]: this.#now().toISOString() }),
      },
    });
    return { received, owed: paid ? 0 : Math.round((total - received) * 100) / 100 };
  }

  /** Saves the list of waiting receipts and the status that goes with it. */
  async #setWaiting(deal: Deal, waiting: Pending[], taskId: string | undefined): Promise<void> {
    const paid = field(deal, PAYMENT_FIELDS.status) === "paid";
    await this.#crm.updateDeal(deal.id, {
      customFields: {
        [PENDING]: waiting.length > 0 ? JSON.stringify(waiting) : null,
        [PENDING_TASK]: waiting.length > 0 ? (taskId ?? null) : null,
        ...(!paid && { [PAYMENT_FIELDS.status]: waiting.length > 0 ? "review" : null }),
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
    const receipt: Pending = { data: result.data, ...(file !== undefined && { file }) };
    const waiting = deal ? [...pendingOf(deal).filter((item) => !sameReceipt(item, receipt)), receipt].slice(-MAX_WAITING) : [receipt];
    const description = [
      ...(waiting.length > 1
        ? [`${waiting.length} receipts waiting: ${waiting.map((item) => item.data.reference ?? "no reference").join(", ")}`, "Latest:"]
        : []),
      ...result.reasons.map((reason) => `- ${reason.message}`),
    ].join("\n");

    const openId = deal && field(deal, PENDING_TASK);
    // A task someone closed by hand would hide the new receipt.
    const open = openId ? await this.#crm.getTask(openId).catch(() => undefined) : undefined;
    const task =
      open && open.status !== "done"
        ? await this.#crm.updateTask(open.id, { description })
        : await this.#crm.createTask({
            title: `Check the payment of ${label}`,
            description,
            priority: result.suspicious ? "urgent" : "high",
            dueAt: new Date(this.#now().getTime() + this.#config.taskDueInHours * HOUR).toISOString(),
            ...(target && { target }),
            ...(deal?.ownerId !== undefined && { assigneeId: deal.ownerId }),
          });
    result.taskId = task.id;
    if (deal) await this.#setWaiting(deal, waiting, task.id);
  }

  /** An approved receipt stops waiting; others on the same invoice keep their review. */
  async #approveByRules(deal: Deal, receipt: Pending): Promise<void> {
    await this.#accept(deal.id, receipt);
    const current = await this.#crm.getDeal(deal.id);
    const waiting = pendingOf(current).filter((item) => !sameReceipt(item, receipt));
    const task = field(current, PENDING_TASK);
    await this.#setWaiting(current, waiting, task);
    if (waiting.length === 0 && task !== undefined) await this.#crm.updateTask(task, { status: "done" });
  }

  /**
   * A person checked the bank account and accepts a waiting receipt. Name its reference if there are several.
   * `amountReceived` is what reached the account, in the invoice currency. Required when the receipt is in another one.
   */
  approve(dealId: string, by: string, reference?: string, options: { amountReceived?: number } = {}): Promise<void> {
    return this.#resolve(dealId, by, "approved", { ...(reference !== undefined && { reference }), ...options });
  }

  /** A person refuses a waiting receipt. */
  reject(dealId: string, by: string, why?: string, reference?: string): Promise<void> {
    return this.#resolve(dealId, by, "rejected", { ...(reference !== undefined && { reference }), ...(why !== undefined && { why }) });
  }

  #resolve(
    dealId: string,
    by: string,
    decision: "approved" | "rejected",
    { reference, why, amountReceived }: { reference?: string; why?: string; amountReceived?: number },
  ): Promise<void> {
    return this.#queue.add(async () => {
      const user = await this.#crm.getUser(by);
      if (!user.active) throw new Error(`${user.name} is not an active user`);
      const deal = await this.#crm.getDeal(dealId);
      const waiting = pendingOf(deal);
      if (waiting.length === 0) throw new Error(`No receipt is waiting for review on deal ${dealId}`);
      const chosen =
        reference === undefined
          ? waiting.length === 1
            ? waiting[0]
            : undefined
          : waiting.find((item) => referenceOf(item.data) === normalizeReference(reference));
      if (!chosen) {
        const known = waiting.map((item) => item.data.reference ?? "no reference").join(", ");
        throw new Error(`Say which receipt, by its reference. Waiting: ${known}`);
      }

      let balance = "";
      if (decision === "approved") {
        const { received, owed } = await this.#accept(dealId, chosen, amountReceived);
        if (owed > 0) balance = `. Partial payment: ${received} ${deal.currency} received so far, ${owed} still owed`;
      }
      const current = await this.#crm.getDeal(dealId);
      const rest = waiting.filter((item) => item !== chosen);
      const task = field(current, PENDING_TASK);
      await this.#setWaiting(current, rest, task);
      if (rest.length === 0 && task !== undefined) await this.#crm.updateTask(task, { status: "done" });
      const which = chosen.data.reference === null ? "" : ` (${safeValue(chosen.data.reference, 80) ?? "reference hidden"})`;
      const reason = why ? `: ${why.slice(0, 300)}` : "";
      await this.#crm.createNote({
        target: { type: "deal", id: dealId },
        body: `Payment receipt ${decision} by ${user.name}${which}${reason}${balance}`,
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
