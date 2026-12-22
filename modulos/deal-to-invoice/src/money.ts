/** Taxes are computed in whole cents (or the smallest unit of the currency), so the lines always add up. */
import { currencyDigits } from "../../../src/core/index.ts";
import type { InvoiceConfig } from "./config.ts";

export interface Totals {
  subtotal: number;
  taxes: { name: string; rate: number; amount: number }[];
  total: number;
}

export function computeTotals(amount: number, currency: string, config: Pick<InvoiceConfig, "taxes" | "amountsIncludeTax">): Totals {
  const unit = 10 ** currencyDigits(currency);
  const round = (value: number) => Math.round(value + Number.EPSILON);
  const given = round(amount * unit);
  const rates = config.taxes.reduce((sum, tax) => sum + tax.rate, 0);
  const subtotal = config.amountsIncludeTax ? round(given / (1 + rates / 100)) : given;
  const taxes = config.taxes.map((tax) => ({ ...tax, amount: round((subtotal * tax.rate) / 100) }));
  const sum = subtotal + taxes.reduce((total, tax) => total + tax.amount, 0);
  // With taxes included the total is what was agreed: a rounding cent goes to the last tax.
  const last = taxes.at(-1);
  if (config.amountsIncludeTax && last) last.amount += given - sum;
  const total = config.amountsIncludeTax && last ? given : sum;
  return {
    subtotal: subtotal / unit,
    taxes: taxes.map((tax) => ({ ...tax, amount: tax.amount / unit })),
    total: total / unit,
  };
}
