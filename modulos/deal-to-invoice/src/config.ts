import { z } from "zod";
import { isTimeZone } from "../../../src/core/index.ts";

/** Prefixes go into file names, so they are kept to safe characters. */
const prefix = z.string().regex(/^[A-Za-z0-9_-]{1,12}$/, "1 to 12 letters, numbers, - or _");

const byLanguage = <T extends z.ZodType>(value: T) => z.strictObject({ en: value.optional(), es: value.optional() });

/** Every option has a default, so `{}` is a valid config. Unknown options are rejected: they are usually typos. */
const configSchema = z.strictObject({
  company: z
    .strictObject({
      name: z.string().min(1).default("Your company"),
      address: z.string().optional(),
      email: z.email().optional(),
      phone: z.string().optional(),
      taxId: z.string().optional(),
    })
    .prefault({}),
  /** A deal can ask for the other one with the custom field `document_type`. */
  documentType: z.enum(["invoice", "contract"]).default("invoice"),
  numbering: z
    .strictObject({
      invoicePrefix: prefix.default("INV-"),
      contractPrefix: prefix.default("CON-"),
      /** First number of each series. */
      start: z.int().positive().default(1001),
    })
    .prefault({})
    .refine((numbering) => numbering.invoicePrefix !== numbering.contractPrefix, "Invoices and contracts need different prefixes"),
  /** Percentages, each shown on its own line. Ask your accountant which apply. */
  taxes: z.array(z.strictObject({ name: z.string().min(1), rate: z.number().min(0).max(100) })).max(5).default([]),
  /** True when the deal amount already includes the taxes. */
  amountsIncludeTax: z.boolean().default(false),
  paymentTermsDays: z.int().min(0).max(365).default(15),
  /** Bank account or payment link, printed on invoices. */
  paymentInstructions: byLanguage(z.string()).prefault({}),
  /** Clauses of the contract. Have a lawyer write them: the built-in ones are only an example. */
  contractTerms: byLanguage(z.array(z.string().min(1)).max(20)).prefault({}),
  defaultLanguage: z.enum(["en", "es"]).default("en"),
  timezone: z.string().refine(isTimeZone, "Unknown time zone").default("America/Chicago"),
  /** "review": a person checks and sends it. "auto": emailed by itself when nothing needs a look. */
  send: z.enum(["review", "auto"]).default("review"),
  outputDir: z.string().min(1).default("output"),
  ai: z
    .strictObject({
      enabled: z.boolean().default(true),
      timeoutMs: z.int().positive().default(20_000),
    })
    .prefault({}),
});

export type InvoiceConfig = z.output<typeof configSchema>;

/** Validates the JSON and fills in the defaults. Throws a readable error. */
export function parseConfig(input: unknown = {}): InvoiceConfig {
  const result = configSchema.safeParse(input);
  if (!result.success) throw new Error(`Invalid deal-to-invoice config:\n${z.prettifyError(result.error)}`);
  return result.data;
}
