/** Money as every module writes it: rounded to the currency's smallest unit, with the currency code. */

export function currencyDigits(currency: string): number {
  return new Intl.NumberFormat("en-US", { style: "currency", currency }).resolvedOptions().maximumFractionDigits ?? 2;
}

export function roundMoney(amount: number, currency: string): number {
  const unit = 10 ** currencyDigits(currency);
  return Math.round(amount * unit + Number.EPSILON) / unit;
}

export function formatMoney(amount: number, currency: string, language: "en" | "es" = "en"): string {
  const digits = currencyDigits(currency);
  const text = new Intl.NumberFormat(language === "es" ? "es-MX" : "en-US", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(amount);
  // The code is always written: "$" alone means different money in different countries.
  return `${text} ${currency}`;
}
