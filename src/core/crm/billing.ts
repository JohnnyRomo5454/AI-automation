/**
 * Invoice and payment data kept on the deal, so every module (and the team) reads the same.
 * Custom fields work on every CRM; a client with an accounting system maps them in the adapter.
 */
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
  amount: "paid_amount",
  bank: "payment_bank",
  /** Transfer references and receipt fingerprints already counted, one per line. */
  references: "payment_references",
  receipts: "payment_receipts",
} as const;
