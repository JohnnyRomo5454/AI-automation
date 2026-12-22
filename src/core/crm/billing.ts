/**
 * Invoice and payment data kept on the deal, so every module (and the team) reads the same.
 * Custom fields work on every CRM; a client with an accounting system maps them in the adapter.
 */
import type { Deal } from "./types.ts";

export const INVOICE_FIELDS = {
  number: "invoice_number",
  /** Total with taxes, in the deal currency. */
  total: "invoice_total",
  /** ISO 8601. */
  issuedAt: "invoice_issued_at",
  dueAt: "invoice_due_at",
} as const;

export const PAYMENT_FIELDS = {
  /** "review" while a person checks a receipt, "paid" once accepted. Missing means pending. */
  status: "payment_status",
  paidAt: "paid_at",
  /** Everything accepted so far: several partial payments add up. */
  amount: "paid_amount",
  bank: "payment_bank",
  /** Transfer references and receipt fingerprints already counted, one per line. */
  references: "payment_references",
  receipts: "payment_receipts",
} as const;

/** What the customer owes in all: the invoice total, or the deal amount when there is no invoice. */
export function invoiceTotal(deal: Deal): number {
  const total = deal.customFields[INVOICE_FIELDS.total];
  return typeof total === "number" ? total : deal.amount;
}

/** What is still owed after the accepted payments. Zero once it is marked paid. */
export function balanceOf(deal: Deal): number {
  if (deal.customFields[PAYMENT_FIELDS.status] === "paid") return 0;
  const paid = deal.customFields[PAYMENT_FIELDS.amount];
  return Math.max(0, Math.round((invoiceTotal(deal) - (typeof paid === "number" ? paid : 0)) * 100) / 100);
}
