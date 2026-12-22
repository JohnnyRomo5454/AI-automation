import { fold } from "./language.js";
import {
  AiError,
  type AiAdapter, type AiOperation, type AiUsage, type Classification, type ClassifyRequest, type Draft,
  type DraftRequest, type ExtractField, type Extraction, type ExtractRequest, type SummarizeRequest,
} from "./types.js";
import { approxTokens, UsageMeter } from "./usage.js";

export interface KeywordRule {
  label: string;
  /** Whole words or phrases, in any language. Case and accents are ignored. */
  keywords: readonly string[];
  /** Points added per keyword found. Default 1. */
  weight?: number;
}

export const DEFAULT_RULES: readonly KeywordRule[] = [
  {
    label: "hot",
    weight: 2,
    keywords: [
      "urgent", "asap", "right away", "immediately", "today", "tomorrow", "this week", "ready to start",
      "ready to buy", "sign up", "budget approved", "how much", "quote", "call me", "need it now", "right now",
      "urgente", "lo antes posible", "de inmediato", "hoy", "manana", "esta semana", "listo para empezar",
      "listos para empezar", "queremos contratar", "quiero contratar", "presupuesto aprobado", "cuanto cuesta",
      "cotizacion", "llamenme", "ya mismo",
    ],
  },
  {
    label: "warm",
    keywords: [
      "interested", "looking for", "more information", "more info", "comparing", "options", "next month",
      "demo", "considering", "price", "pricing",
      "interesado", "interesada", "interesados", "busco", "buscamos", "mas informacion", "comparando",
      "opciones", "proximo mes", "considerando", "precio", "precios",
    ],
  },
  {
    label: "cold",
    weight: 2,
    keywords: [
      "just browsing", "just looking", "no rush", "no hurry", "next year", "someday", "maybe later",
      "student", "school project", "unsubscribe", "not interested",
      "solo mirando", "solo estoy viendo", "sin prisa", "no hay prisa", "proximo ano", "algun dia",
      "tal vez despues", "estudiante", "tarea escolar", "no tengo prisa", "no me interesa", "no estoy interesado", "no estoy interesada",
    ],
  },
];

export interface MockAiOptions {
  /** Checked together with the default rules. */
  rules?: readonly KeywordRule[];
  /** Drop the default rules and use only `rules`. */
  replaceDefaultRules?: boolean;
  /** Makes these operations fail, to test how a module behaves without AI. */
  failOn?: readonly AiOperation[] | "all";
}

/**
 * Deterministic stand-in for a language model: same input, same output, no
 * network. It reads keywords, so it is good for tests and demos, not for judging
 * how well a real model would do.
 */
export class MockAi implements AiAdapter {
  readonly name = "mock";
  private readonly rules: readonly KeywordRule[];
  private readonly meter = new UsageMeter("mock-keywords");

  constructor(private readonly options: MockAiOptions = {}) {
    this.rules = [...(options.replaceDefaultRules ? [] : DEFAULT_RULES), ...(options.rules ?? [])];
  }

  async classify(request: ClassifyRequest): Promise<Classification> {
    const labels = request.labels.map((l) => l.name);
    const fallback = request.fallback ?? labels.at(-1);
    if (fallback === undefined) throw new AiError("classify needs at least one label");
    this.failIfAsked("classify");

    const text = fold(request.text);
    const scores = labels.map((label) => {
      let points = 0;
      const found: string[] = [];
      for (const rule of this.rules.filter((r) => r.label === label)) {
        for (const keyword of rule.keywords) {
          if (!mentions(text, fold(keyword))) continue;
          points += rule.weight ?? 1;
          found.push(keyword);
        }
      }
      return { label, points, found };
    });
    // Array.sort is stable, so on a tie the label listed first wins.
    const best = [...scores].sort((a, b) => b.points - a.points)[0];
    const total = scores.reduce((sum, s) => sum + s.points, 0);

    const result: Classification =
      best && best.points > 0
        ? {
            label: best.label,
            confidence: round(0.5 + 0.45 * (best.points / total) * Math.min(1, best.points / 2)),
            reason: `Mentions ${best.found.map((k) => `"${k}"`).join(", ")}`,
          }
        : { label: fallback, confidence: 0.3, reason: "No clear signals in the text" };
    this.count("classify", request, result);
    return result;
  }

  async extract(request: ExtractRequest): Promise<Extraction> {
    this.failIfAsked("extract");
    const result = Object.fromEntries(request.fields.map((f) => [f.name, extractField(request.text, f)]));
    this.count("extract", request, result);
    return result;
  }

  async summarize(request: SummarizeRequest): Promise<string> {
    this.failIfAsked("summarize");
    const sentences = splitSentences(request.text);
    const focus = new Set(fold(request.focus ?? "").match(/[a-z]{4,}/g) ?? []);
    const ranked = sentences.map((sentence, index) => {
      const words: string[] = fold(sentence).match(/[a-z]+/g) ?? [];
      const signals = this.rules.flatMap((r) => r.keywords).filter((k) => mentions(fold(sentence), fold(k))).length;
      const numbers = /\d/.test(sentence) ? 2 : 0;
      const onFocus = words.filter((w) => focus.has(w)).length * 2;
      return { sentence, index, points: signals * 2 + numbers + onFocus + Math.min(words.length, 12) / 12 };
    });
    const summary = ranked
      .sort((a, b) => b.points - a.points || a.index - b.index)
      .slice(0, request.maxSentences ?? 2)
      .sort((a, b) => a.index - b.index)
      .map((r) => r.sentence)
      .join(" ");
    this.count("summarize", request, summary);
    return summary;
  }

  async draft(request: DraftRequest): Promise<Draft> {
    this.failIfAsked("draft");
    const es = request.language === "es";
    const formal = request.tone === "formal";
    const greeting = formal ? (es ? "Buen día" : "Good day") : es ? "Hola" : "Hi";
    const hello = `${greeting}${request.recipientName ? ` ${request.recipientName}` : ""}`;

    let draft: Draft;
    if (request.channel === "email") {
      const closing = formal ? (es ? "Atentamente," : "Kind regards,") : es ? "Saludos," : "Best,";
      const signature = request.senderName ? `\n\n${closing}\n${request.senderName}` : "";
      draft = {
        subject: request.subject ?? request.goal,
        body: `${hello},\n\n${request.points.join("\n\n")}${signature}`,
      };
    } else {
      const signature = request.senderName ? ` - ${request.senderName}` : "";
      draft = { body: `${es ? "¡" : ""}${hello}! ${request.points.join(" ")}${signature}` };
    }
    this.count("draft", request, draft);
    return draft;
  }

  usage(): AiUsage {
    return this.meter.read();
  }

  private failIfAsked(operation: AiOperation): void {
    const { failOn } = this.options;
    if (failOn === "all" || failOn?.includes(operation)) throw new AiError(`Simulated AI failure on ${operation}`);
  }

  private count(operation: AiOperation, input: unknown, output: unknown): void {
    this.meter.record(operation, approxTokens(JSON.stringify(input)), approxTokens(JSON.stringify(output)));
  }
}

const round = (n: number): number => Math.round(n * 100) / 100;
const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** A negation up to three words before, in the same clause: "don't need it today", but not "no, call me today". */
const NEGATED = /\b(?:not|no|never|nunca|tampoco|\w+n['’]t)(?:\s+(?!but\b|pero\b)[\w'’]+){0,3}\s+$/;

/** Whole-phrase match on folded text. Ignores negated mentions: "not urgent", "no es urgente". */
function mentions(text: string, phrase: string): boolean {
  const pattern = new RegExp(`(?<![a-z0-9])${escapeRegExp(phrase)}(?![a-z0-9])`, "g");
  for (const match of text.matchAll(pattern)) {
    if (!NEGATED.test(text.slice(0, match.index))) {
      return true;
    }
  }
  return false;
}

const splitSentences = (text: string): string[] =>
  text
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.trim())
    .filter(Boolean);

const VALUE_PATTERNS: Record<Exclude<FieldKind, "string">, string> = {
  email: String.raw`[^\s@,;<>()]+@[^\s@,;<>()]+\.[a-z]{2,}`,
  phone: String.raw`(?<![\d-])(?!\d{4}-\d{2}-\d{2})\+?\(?\d[\d\s().-]{7,}\d`,
  date: String.raw`\d{4}-\d{2}-\d{2}`,
  money: String.raw`(?:[$€£]|USD|MXN|EUR)\s*\d[\d.,]*\s*k?\b|\d[\d.,]*\s*k?\s*(?:USD|MXN|EUR|dollars|dolares|dólares|pesos|euros)\b`,
  number: String.raw`\d[\d.,]*`,
};
type FieldKind = ExtractField["type"];

function extractField(text: string, field: ExtractField): string | number | null {
  const hints = [...(field.hints ?? []), field.name].map(escapeRegExp).join("|");
  if (field.type === "string") {
    // "Company: Blue Door" or "Company is Blue Door", up to the end of the line or sentence.
    const match = new RegExp(`(?<!\\p{L})(?:${hints})(?:\\s*[:=]\\s*|\\s+(?:is|es)\\s+)([^\\n,;.!?]+)`, "iu").exec(text);
    return match?.[1]?.trim() || null;
  }

  const value = VALUE_PATTERNS[field.type];
  // A value next to a hint beats the first value of that type in the text.
  // Next to its hint, an amount does not need a currency: "my budget is 5000".
  const nearValue = field.type === "money" ? `${value}|${VALUE_PATTERNS.number}\\s*k?` : value;
  const near =
    new RegExp(`(?<!\\p{L})(?:${hints})(?!\\p{L})[^\\n\\d$€£]{0,25}?(${nearValue})`, "iu").exec(text)?.[1] ??
    (field.type === "number" ? new RegExp(`(${value})\\s+(?:${hints})(?!\\p{L})`, "iu").exec(text)?.[1] : undefined);
  // A bare number without its hint could be anything, so it is not a match.
  const found = near ?? (field.type === "number" ? undefined : new RegExp(value, "iu").exec(text)?.[0]);
  if (found === undefined) return null;
  return field.type === "money" || field.type === "number" ? parseAmount(found) : found.trim();
}

/** Reads 1,234.50 and 1.234,50 alike, plus the "k" suffix. */
export function parseAmount(raw: string): number | null {
  const thousands = /\dk\b/i.test(raw.replace(/\s/g, ""));
  let digits = raw.replace(/[^\d.,]/g, "").replace(/[.,]+$/, "");
  const lastSeparator = Math.max(digits.lastIndexOf("."), digits.lastIndexOf(","));
  if (lastSeparator >= 0) {
    const decimals = digits.length - lastSeparator - 1;
    const whole = digits.slice(0, lastSeparator).replace(/[.,]/g, "");
    digits = decimals === 3 ? whole + digits.slice(lastSeparator + 1) : `${whole}.${digits.slice(lastSeparator + 1)}`;
  }
  const amount = Number(digits);
  if (digits === "" || Number.isNaN(amount)) return null;
  return thousands ? amount * 1000 : amount;
}

