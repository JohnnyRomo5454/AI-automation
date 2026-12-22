/** What a transfer receipt says. Reading it is the AI step; judging it is not. */
import { createHash } from "node:crypto";
import {
  parseAmount,
  parseDate,
  withTimeout,
  type AiAdapter,
  type FieldSpec,
  type ImageInput,
} from "../../../src/core/index.ts";

export interface Receipt {
  /** Text of the receipt, or what the person wrote with the picture. */
  text?: string;
  image?: ImageInput;
}

export interface ReceiptData {
  amount: number | null;
  /** YYYY-MM-DD. */
  date: string | null;
  bank: string | null;
  reference: string | null;
  /** Who sent the money. */
  holder: string | null;
  /** Who received it. */
  beneficiary: string | null;
  currency: string | null;
}

export const EMPTY_DATA: ReceiptData = {
  amount: null,
  date: null,
  bank: null,
  reference: null,
  holder: null,
  beneficiary: null,
  currency: null,
};

const FIELDS = {
  amount: { type: "amount", description: "Amount transferred", aliases: ["monto", "importe", "total", "cantidad"] },
  date: { type: "date", description: "Date of the transfer", aliases: ["fecha", "fecha de operacion", "transfer date"] },
  bank: { type: "text", description: "Bank that sent the money", aliases: ["banco", "banco emisor"] },
  reference: {
    type: "text",
    description: "Reference, confirmation or tracking number of the transfer",
    aliases: ["referencia", "folio", "confirmation", "confirmation number", "clave de rastreo", "tracking number"],
  },
  holder: { type: "text", description: "Name of the person or company that sent the money", aliases: ["titular", "ordenante", "sender"] },
  beneficiary: { type: "text", description: "Name of who received the money", aliases: ["beneficiario", "recipient", "destinatario"] },
  currency: { type: "text", description: "Currency code, if the receipt shows it", aliases: ["moneda"] },
} satisfies Record<string, FieldSpec>;

const clean = (value: unknown): string | null =>
  typeof value === "string" && value.trim() !== "" ? value.replace(/\s+/g, " ").trim().slice(0, 120) : null;

/** Whatever a model answers, only well-formed values get through. */
export function sanitize(raw: Partial<Record<keyof ReceiptData, unknown>>): ReceiptData {
  const amount = typeof raw.amount === "number" ? raw.amount : typeof raw.amount === "string" ? parseAmount(raw.amount) : null;
  const date = clean(raw.date);
  const currency = /\b[A-Z]{3}\b/.exec(clean(raw.currency)?.toUpperCase() ?? "")?.[0] ?? null;
  return {
    amount: amount !== null && Number.isFinite(amount) && amount > 0 ? Math.round(amount * 100) / 100 : null,
    date: date === null ? null : parseDate(date),
    bank: clean(raw.bank),
    reference: clean(raw.reference),
    holder: clean(raw.holder),
    beneficiary: clean(raw.beneficiary),
    currency,
  };
}

export async function readReceipt(ai: AiAdapter, receipt: Receipt, timeoutMs: number): Promise<ReceiptData> {
  const found = await withTimeout(
    ai.extract({ text: receipt.text?.slice(0, 5000) ?? "", fields: FIELDS, ...(receipt.image && { image: receipt.image }) }),
    timeoutMs,
  );
  return sanitize(found);
}

/** The same file or the same text gives the same fingerprint. */
export function fingerprint(receipt: Receipt): string | undefined {
  const content = receipt.image
    ? Buffer.from(receipt.image.base64, "base64")
    : receipt.text?.toLowerCase().replace(/\s+/g, " ").trim();
  return content && content.length > 0 ? createHash("sha256").update(content).digest("hex").slice(0, 32) : undefined;
}

/** "ref 00-12 A" and "REF0012A" are the same transfer. */
export const normalizeReference = (value: string): string => value.toUpperCase().replace(/[^\p{L}\p{N}]/gu, "");
