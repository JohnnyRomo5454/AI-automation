/**
 * The decision. Plain code, no AI: what was read is compared with the invoice and with every earlier
 * payment. One problem is enough to keep a receipt from being approved.
 */
import { fold, parseAmount } from "../../../src/core/index.ts";
import type { PaymentConfig } from "./config.ts";
import { normalizeReference, type ReceiptData } from "./receipt.ts";

export type Decision = "approved" | "review" | "rejected";

export interface Reason {
  code:
    | "unreadable"
    | "no_invoice"
    | "already_paid"
    | "amount_short"
    | "amount_over"
    | "currency"
    | "date_future"
    | "date_old"
    | "date_before_invoice"
    | "beneficiary_unknown"
    | "beneficiary_partial"
    | "beneficiary_wrong"
    | "beneficiary_not_configured"
    | "holder_mismatch"
    | "reference_short"
    | "reference_resent"
    | "reference_reused"
    | "reference_other_bank"
    | "reference_in_review"
    | "file_reused"
    | "not_in_text"
    | "over_limit"
    | "manual_only";
  message: string;
  effect: "review" | "reject";
  suspicious: boolean;
}

export interface Invoice {
  dealId: string;
  number?: string;
  total: number;
  /** What is still owed: less than the total after partial payments. */
  balance: number;
  currency: string;
  issuedAt?: string;
  /** Who is expected to pay. */
  customer: string;
  company?: string;
  paid: boolean;
}

/** Where else a reference or a file was already seen. */
export interface Seen {
  reference: "new" | "this_invoice" | "other_invoice" | "other_bank" | "in_review";
  file: "new" | "this_invoice" | "other_invoice";
}

export interface Facts {
  data: ReceiptData;
  invoice?: Invoice;
  seen: Seen;
  /** The text the AI read, when the receipt came as text: its values must be there. */
  sourceText?: string;
  now: Date;
  config: PaymentConfig;
}

const DAY = 86_400_000;

const tokens = (value: string): string[] => fold(value).split(/[^\p{L}\p{N}]+/u).filter((word) => word.length > 1);

/** At least two words of the name (or all of them, when there is only one). */
function samePerson(written: string, expected: string): boolean {
  const theirs = new Set(tokens(written));
  const wanted = tokens(expected);
  return wanted.length > 0 && wanted.filter((word) => theirs.has(word)).length >= Math.min(2, wanted.length);
}

function beneficiaryMatch(written: string, names: readonly string[]): "full" | "partial" | "none" {
  const theirs = new Set(tokens(written));
  const results = names.map((name) => {
    const wanted = tokens(name);
    const shared = wanted.filter((word) => theirs.has(word)).length;
    return shared === wanted.length && wanted.length > 0 ? "full" : shared > 0 ? "partial" : "none";
  });
  return results.includes("full") ? "full" : results.includes("partial") ? "partial" : "none";
}

/** Today's date where the business is. */
const localDate = (now: Date, timezone: string): string =>
  new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);

const daysBetween = (from: string, to: string): number => Math.round((Date.parse(to) - Date.parse(from)) / DAY);

/** An AI can misread or make things up. For a text receipt that can be checked. */
function missingFromText(data: ReceiptData, text: string): string[] {
  const missing: string[] = [];
  const amounts = (text.match(/\d(?:[\d.,]*\d)?/g) ?? []).map((value) => parseAmount(value));
  if (data.amount !== null && !amounts.includes(data.amount)) missing.push("amount");
  if (data.reference !== null && !normalizeReference(text).includes(normalizeReference(data.reference))) missing.push("reference");
  if (data.beneficiary !== null && !fold(text).replace(/\s+/g, " ").includes(fold(data.beneficiary))) missing.push("recipient");
  return missing;
}

export function decide(facts: Facts): { decision: Decision; reasons: Reason[] } {
  const { data, invoice, seen, sourceText, now, config } = facts;
  const reasons: Reason[] = [];
  const review = (code: Reason["code"], message: string, suspicious = false) =>
    reasons.push({ code, message, effect: "review", suspicious });
  const reject = (code: Reason["code"], message: string, suspicious = true) =>
    reasons.push({ code, message, effect: "reject", suspicious });

  const unreadable = [
    ...(data.amount === null ? ["amount"] : []),
    ...(data.date === null ? ["date"] : []),
    ...(data.reference === null ? ["reference"] : []),
  ];
  if (unreadable.length > 0) review("unreadable", `Could not read: ${unreadable.join(", ")}`);

  if (sourceText !== undefined) {
    const missing = missingFromText(data, sourceText);
    if (missing.length > 0) review("not_in_text", `The ${missing.join(" and ")} read by the AI is not in the receipt`, true);
  }

  // Duplicates first: they matter even when no invoice is found.
  if (seen.reference === "this_invoice" || seen.file === "this_invoice") {
    reject("reference_resent", "This receipt was already registered for this invoice", false);
  } else {
    if (seen.reference === "other_invoice") reject("reference_reused", "This reference already paid another invoice");
    if (seen.file === "other_invoice") reject("file_reused", "This same receipt was already used for another invoice");
    if (seen.reference === "other_bank") review("reference_other_bank", "Another payment has this reference, from another bank", true);
    if (seen.reference === "in_review") review("reference_in_review", "A receipt with this reference is already waiting for review", true);
  }
  if (data.reference !== null && normalizeReference(data.reference).length < 4) {
    review("reference_short", "The reference is too short to detect duplicates");
  }

  const today = localDate(now, config.timezone);
  if (data.date !== null) {
    const ahead = daysBetween(today, data.date);
    // One day ahead can be a time zone; more cannot.
    if (ahead > 1) reject("date_future", `The transfer is dated in the future (${data.date})`);
    else if (ahead === 1) review("date_future", `The transfer is dated tomorrow (${data.date})`);
    if (-ahead > config.maxAgeDays) review("date_old", `The transfer is ${-ahead} days old`);
  }

  if (config.beneficiaryNames.length === 0) {
    review("beneficiary_not_configured", "No account name configured: the recipient cannot be checked");
  } else if (data.beneficiary === null) {
    review("beneficiary_unknown", "The receipt does not show who received the money");
  } else {
    const match = beneficiaryMatch(data.beneficiary, config.beneficiaryNames);
    if (match === "none") reject("beneficiary_wrong", `The money went to "${data.beneficiary}", not to us`);
    if (match === "partial") review("beneficiary_partial", `The recipient "${data.beneficiary}" only partly matches our name`);
  }

  if (!invoice) {
    review("no_invoice", "No pending invoice could be matched: say which one it pays");
  } else {
    if (invoice.paid) review("already_paid", "The invoice is already paid: possible double payment");
    if (data.currency !== null && data.currency !== invoice.currency) {
      review("currency", `The receipt is in ${data.currency} and the invoice in ${invoice.currency}`);
    }
    if (data.amount !== null) {
      const owed = invoice.paid ? invoice.total : invoice.balance;
      const difference = Math.round((data.amount - owed) * 100) / 100;
      if (difference < -config.amountTolerance) {
        const message = `Paid ${data.amount}, ${-difference} short of ${owed} ${invoice.currency}`;
        if (config.onUnderpayment === "reject") reject("amount_short", message, false);
        else review("amount_short", message);
      }
      if (difference > config.amountTolerance) {
        review("amount_over", `Paid ${data.amount}, ${difference} more than ${owed} ${invoice.currency}`);
      }
    }
    if (data.date !== null && invoice.issuedAt !== undefined) {
      const issued = localDate(new Date(invoice.issuedAt), config.timezone);
      if (daysBetween(data.date, issued) > config.allowDaysBeforeInvoice) {
        review("date_before_invoice", `The transfer (${data.date}) is older than the invoice (${issued})`);
      }
    }
    if (config.holderMustMatch) {
      const matches =
        data.holder !== null &&
        (samePerson(data.holder, invoice.customer) || (invoice.company !== undefined && samePerson(data.holder, invoice.company)));
      if (!matches) {
        review("holder_mismatch", data.holder === null ? "The receipt does not show who paid" : `Paid by "${data.holder}", invoice is for ${invoice.customer}`);
      }
    }
    const limit = config.autoApproveUpTo[invoice.currency];
    if (limit === undefined) review("over_limit", `No automatic approval is configured for ${invoice.currency}`);
    else if (invoice.total > limit) review("over_limit", `${invoice.total} ${invoice.currency} is above the ${limit} limit for automatic approval`);
  }

  if (!config.autoApprove) review("manual_only", "Automatic approval is off");

  const decision = reasons.some((reason) => reason.effect === "reject") ? "rejected" : reasons.length > 0 ? "review" : "approved";
  return { decision, reasons };
}
