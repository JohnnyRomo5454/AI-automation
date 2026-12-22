import { z } from "zod";
import { isTimeZone } from "../../../src/core/index.ts";

/**
 * Every option has a default, and the defaults are cautious: until you say whose account the money
 * must reach and up to how much may be approved alone, every receipt goes to a person.
 */
const configSchema = z.strictObject({
  /** Names your account appears under on a transfer receipt. */
  beneficiaryNames: z.array(z.string().min(2)).default([]),
  /** Highest invoice total approved without a person, per currency. A currency not listed is never approved alone. */
  autoApproveUpTo: z.record(z.string().regex(/^[A-Z]{3}$/, "Use a currency code like USD"), z.number().positive()).default({}),
  /** False sends everything to a person, with the checks already done. */
  autoApprove: z.boolean().default(true),
  /** Difference accepted between the receipt and the invoice, in the invoice currency (bank fees, cents). */
  amountTolerance: z.number().min(0).default(0),
  /** A short payment is often a real partial one: a person decides unless you say otherwise. */
  onUnderpayment: z.enum(["review", "reject"]).default("review"),
  /** Older receipts go to a person. */
  maxAgeDays: z.int().positive().default(15),
  /** How many days before the invoice a transfer may be dated (advance payments). */
  allowDaysBeforeInvoice: z.int().min(0).default(0),
  /** The sender must be the customer (or their company). */
  holderMustMatch: z.boolean().default(true),
  /** Dates on receipts are read in this time zone. */
  timezone: z.string().refine(isTimeZone, "Unknown time zone").default("America/Chicago"),
  taskDueInHours: z.number().positive().default(24),
  ai: z
    .strictObject({
      enabled: z.boolean().default(true),
      timeoutMs: z.int().positive().default(20_000),
    })
    .prefault({}),
});

export type PaymentConfig = z.output<typeof configSchema>;

/** Validates the JSON and fills in the defaults. Throws a readable error. */
export function parseConfig(input: unknown = {}): PaymentConfig {
  const result = configSchema.safeParse(input);
  if (!result.success) throw new Error(`Invalid payment-verification config:\n${z.prettifyError(result.error)}`);
  return result.data;
}
