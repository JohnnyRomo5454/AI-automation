/** The list of invoices, read from the deals, and the accounts receivable report by age. */
import {
  balanceOf,
  CrmNotFoundError,
  daysBetween,
  formatMoney,
  INVOICE_FIELDS,
  invoiceTotal,
  localDate,
  PAYMENT_FIELDS,
  roundMoney,
  toCsv,
  type CrmAdapter,
  type Deal,
  type Language,
} from "../../../src/core/index.ts";

/** Custom fields of this module on the deal. */
export const COLLECTION_FIELDS = {
  /** Reminder keys already handled, one per line. */
  done: "collection_done",
  lastSentAt: "collection_last_sent_at",
  /** Why reminders are stopped for this invoice. */
  paused: "collection_paused",
  escalated: "collection_escalated",
  failures: "collection_failures",
  /** Tasks asking a person to step in, one id per line. */
  tasks: "collection_tasks",
  /** Invoice number and due date the fields above belong to. */
  schedule: "collection_schedule",
} as const;

export interface InvoiceRow {
  dealId: string;
  number: string;
  contactId: string;
  customer: string;
  currency: string;
  total: number;
  balance: number;
  /** YYYY-MM-DD where the business is. */
  issuedOn?: string;
  dueOn: string;
  /** Negative: days left. */
  daysOverdue: number;
  /** `checking`: a payment receipt is waiting for a person. */
  state: "paid" | "checking" | "open";
  /** Why no reminders go out, when the invoice is open. */
  onHold?: string;
}

export const textField = (deal: Deal, name: string): string | undefined => {
  const value = deal.customFields[name];
  return typeof value === "string" && value !== "" ? value : undefined;
};

/** Undefined for deals without an invoice, and for invoices of lost deals, which are cancelled. */
export async function toInvoiceRow(
  crm: CrmAdapter,
  deal: Deal,
  outcomes: ReadonlyMap<string, "open" | "won" | "lost">,
  timezone: string,
  now: Date,
): Promise<InvoiceRow | undefined> {
  const number = textField(deal, INVOICE_FIELDS.number);
  const dueAt = textField(deal, INVOICE_FIELDS.dueAt);
  if (number === undefined || dueAt === undefined || Number.isNaN(Date.parse(dueAt))) return undefined;
  const outcome = outcomes.get(deal.stageId);
  if (outcome === "lost") return undefined;

  // A deleted contact does not erase the debt, nor hide the other invoices.
  const contact = await crm.getContact(deal.contactId).catch((error: unknown) => {
    if (error instanceof CrmNotFoundError) return undefined;
    throw error;
  });
  const status = textField(deal, PAYMENT_FIELDS.status);
  const issuedAt = textField(deal, INVOICE_FIELDS.issuedAt);
  const dueOn = localDate(new Date(dueAt), timezone);
  const balance = balanceOf(deal);
  const paused = textField(deal, COLLECTION_FIELDS.paused);
  const onHold = paused ?? (outcome === "won" ? undefined : "the deal is no longer won");
  return {
    dealId: deal.id,
    number,
    contactId: deal.contactId,
    customer: contact ? [contact.firstName, contact.lastName].filter(Boolean).join(" ") : "Unknown customer",
    currency: deal.currency,
    total: invoiceTotal(deal),
    balance,
    dueOn,
    daysOverdue: daysBetween(dueOn, localDate(now, timezone)),
    state: balance <= 0 ? "paid" : status === "review" ? "checking" : "open",
    ...(issuedAt !== undefined && { issuedOn: localDate(new Date(issuedAt), timezone) }),
    ...(onHold !== undefined && { onHold }),
  };
}

export interface AgingReport {
  asOf: string;
  /** "Not due", "1-30", ... "90+". */
  buckets: string[];
  currencies: {
    currency: string;
    /** Same order as `buckets`. */
    amounts: number[];
    total: number;
    overdue: number;
  }[];
  /** Unpaid invoices, the most overdue first. */
  invoices: (InvoiceRow & { bucket: string })[];
}

export function agingReport(rows: readonly InvoiceRow[], agingDays: readonly number[], asOf: string): AgingReport {
  const buckets = [
    "Not due",
    ...agingDays.map((day, index) => `${(agingDays[index - 1] ?? 0) + 1}-${day}`),
    `${agingDays.at(-1)}+`,
  ];
  const bucketOf = (days: number) => {
    if (days <= 0) return 0;
    const index = agingDays.findIndex((edge) => days <= edge);
    return index === -1 ? buckets.length - 1 : index + 1;
  };
  const invoices = rows
    .filter((row) => row.state !== "paid")
    .sort((a, b) => b.daysOverdue - a.daysOverdue || a.number.localeCompare(b.number))
    .map((row) => ({ ...row, bucket: buckets[bucketOf(row.daysOverdue)] ?? "" }));
  const currencies = [...new Set(invoices.map((row) => row.currency))].sort().map((currency) => {
    const own = invoices.filter((row) => row.currency === currency);
    const sum = (list: typeof own) => roundMoney(list.reduce((total, row) => total + row.balance, 0), currency);
    return {
      currency,
      amounts: buckets.map((bucket) => sum(own.filter((row) => row.bucket === bucket))),
      total: sum(own),
      overdue: sum(own.filter((row) => row.daysOverdue > 0)),
    };
  });
  return { asOf, buckets, currencies, invoices };
}

const WORDS = {
  en: { title: "Accounts receivable", asOf: "as of", total: "Total", overdue: "overdue", notDue: "Not due", days: "days", checking: "receipt being checked", hold: "on hold", none: "Nothing to collect." },
  es: { title: "Cuentas por cobrar", asOf: "al", total: "Total", overdue: "vencido", notDue: "Por vencer", days: "días", checking: "comprobante en revisión", hold: "en pausa", none: "No hay nada por cobrar." },
} as const;

/** Plain text, for email, Slack or the terminal. */
export function renderAging(report: AgingReport, language: Language = "en"): string {
  const words = WORDS[language];
  const lines = [`${words.title} ${words.asOf} ${report.asOf}`];
  if (report.invoices.length === 0) return [...lines, words.none].join("\n");
  const label = (bucket: string) => (bucket === "Not due" ? words.notDue : `${bucket} ${words.days}`);
  for (const { currency, amounts, total, overdue } of report.currencies) {
    lines.push("", `${words.total}: ${formatMoney(total, currency, language)} (${words.overdue}: ${formatMoney(overdue, currency, language)})`);
    for (const [index, bucket] of report.buckets.entries()) {
      lines.push(`  ${label(bucket).padEnd(14)} ${formatMoney(amounts[index] ?? 0, currency, language)}`);
    }
  }
  lines.push("");
  for (const row of report.invoices) {
    const notes = [row.state === "checking" ? words.checking : undefined, row.onHold !== undefined ? words.hold : undefined].filter(Boolean);
    const age = row.daysOverdue > 0 ? `${row.daysOverdue} ${words.days}` : words.notDue.toLowerCase();
    lines.push(`${row.number}  ${row.customer}  ${formatMoney(row.balance, row.currency, language)}  ${age}${notes.length > 0 ? `  (${notes.join(", ")})` : ""}`);
  }
  return lines.join("\n");
}

export function agingCsv(report: AgingReport): string {
  return toCsv([
    ["invoice", "customer", "currency", "total", "balance", "due_date", "days_overdue", "bucket", "state", "on_hold"],
    ...report.invoices.map((row) => [row.number, row.customer, row.currency, row.total, row.balance, row.dueOn, Math.max(0, row.daysOverdue), row.bucket, row.state, row.onHold]),
  ]);
}
