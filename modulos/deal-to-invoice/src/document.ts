/** Everything written on the invoice or contract, as plain strings: the PDF only places them. */
import { formatMoney, type Language } from "../../../src/core/index.ts";
import type { InvoiceConfig } from "./config.ts";
import type { Totals } from "./money.ts";

export type DocumentType = "invoice" | "contract";

export interface DocumentInput {
  type: DocumentType;
  number: string;
  language: Language;
  issuedAt: Date;
  dueAt: Date;
  customer: { name: string; company?: string; email?: string; phone?: string };
  /** What was sold. */
  title: string;
  scope?: string;
  currency: string;
  totals: Totals;
}

export interface DocumentModel {
  type: DocumentType;
  title: string;
  number: string;
  company: string[];
  meta: [label: string, value: string][];
  customerLabel: string;
  customer: string[];
  itemHeader: [string, string];
  item: { title: string; amount: string };
  scope?: { label: string; text: string };
  totals: [label: string, value: string, strong: boolean][];
  payment?: { label: string; text: string };
  terms?: { label: string; clauses: string[] };
  signatures?: [string, string];
  footer: string;
}

const LABELS = {
  en: {
    invoice: "Invoice",
    contract: "Service contract",
    number: "Number",
    issued: "Date",
    due: "Due date",
    payBy: "Payment due",
    billTo: "Bill to",
    client: "Client",
    description: "Description",
    amount: "Amount",
    scope: "Scope of work",
    subtotal: "Subtotal",
    total: "Total",
    payment: "Payment",
    terms: "Terms",
    provider: "Provider",
    footer: "Thank you for your business.",
    reference: (number: string) => `Please write ${number} in the payment reference.`,
  },
  es: {
    invoice: "Factura",
    contract: "Contrato de servicios",
    number: "Número",
    issued: "Fecha",
    due: "Vencimiento",
    payBy: "Fecha de pago",
    billTo: "Facturar a",
    client: "Cliente",
    description: "Concepto",
    amount: "Importe",
    scope: "Alcance del trabajo",
    subtotal: "Subtotal",
    total: "Total",
    payment: "Forma de pago",
    terms: "Cláusulas",
    provider: "Prestador",
    footer: "Gracias por su preferencia.",
    reference: (number: string) => `Escriba ${number} como referencia del pago.`,
  },
} as const;

/** An example only, to be replaced with `contractTerms` written by a lawyer. */
export const SAMPLE_TERMS: Record<Language, string[]> = {
  en: [
    "The provider will carry out the work described above with reasonable care.",
    "The client will pay the total within the payment period stated in this document.",
    "Changes to the scope are agreed in writing, with their price, before they are done.",
    "Either party may end the contract in writing; work already done is paid.",
  ],
  es: [
    "El prestador realizará el trabajo descrito con la diligencia debida.",
    "El cliente pagará el total dentro del plazo indicado en este documento.",
    "Los cambios al alcance se acuerdan por escrito, con su precio, antes de hacerse.",
    "Cualquiera de las partes puede dar por terminado el contrato por escrito; el trabajo ya hecho se paga.",
  ],
};

export function formatDay(date: Date, timezone: string, language: Language): string {
  return new Intl.DateTimeFormat(language === "es" ? "es-MX" : "en-US", {
    timeZone: timezone,
    year: "numeric",
    month: "long",
    day: "numeric",
  }).format(date);
}

export function buildDocument(input: DocumentInput, config: InvoiceConfig): DocumentModel {
  const { type, language, totals, currency, customer } = input;
  const L = LABELS[language];
  const money = (amount: number) => formatMoney(amount, currency, language);
  const day = (date: Date) => formatDay(date, config.timezone, language);
  const { company } = config;
  const instructions = config.paymentInstructions[language];
  const present = (values: (string | undefined)[]) => values.filter((value): value is string => Boolean(value));

  return {
    type,
    title: L[type],
    number: input.number,
    company: present([company.name, company.address, company.email, company.phone, company.taxId]),
    meta: [
      [L.number, input.number],
      [L.issued, day(input.issuedAt)],
      // On a contract "due date" reads as the day the contract ends.
      [type === "invoice" ? L.due : L.payBy, day(input.dueAt)],
    ],
    customerLabel: type === "invoice" ? L.billTo : L.client,
    customer: present([customer.name, customer.company, customer.email, customer.phone]),
    itemHeader: [L.description, L.amount],
    item: { title: input.title, amount: money(totals.subtotal) },
    ...(input.scope && { scope: { label: L.scope, text: input.scope } }),
    totals: [
      [L.subtotal, money(totals.subtotal), false],
      ...totals.taxes.map((tax): [string, string, boolean] => [`${tax.name} (${tax.rate}%)`, money(tax.amount), false]),
      [L.total, money(totals.total), true],
    ],
    ...(type === "invoice" && {
      payment: { label: L.payment, text: [instructions, L.reference(input.number)].filter(Boolean).join("\n") },
    }),
    ...(type === "contract" && {
      terms: { label: L.terms, clauses: config.contractTerms[language] ?? SAMPLE_TERMS[language] },
      signatures: [`${L.provider}: ${company.name}`, `${L.client}: ${customer.name}`] as [string, string],
    }),
    footer: L.footer,
  };
}
