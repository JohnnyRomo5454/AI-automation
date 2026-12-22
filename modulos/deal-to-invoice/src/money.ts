/** Taxes are computed in whole cents (or the smallest unit of the currency), so the lines always add up. */
import type { Language } from "../../../src/core/index.ts";
import type { InvoiceConfig } from "./config.ts";

export interface Totals {
  subtotal: number;
  taxes: { name: string; rate: number; amount: number }[];
  total: number;
}

export function currencyDigits(currency: string): number {
  return new Intl.NumberFormat("en-US", { style: "currency", currency }).resolvedOptions().maximumFractionDigits ?? 2;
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

export function formatMoney(amount: number, currency: string, language: Language): string {
  const digits = currencyDigits(currency);
  const text = new Intl.NumberFormat(language === "es" ? "es-MX" : "en-US", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(amount);
  // The code is always written: "$" alone means different money in different countries.
  return `${text} ${currency}`;
}
