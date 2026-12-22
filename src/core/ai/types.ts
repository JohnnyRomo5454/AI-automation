export type Language = "en" | "es";

export interface ClassifyRequest {
  text: string;
  labels: readonly { name: string; description?: string }[];
  /** Returned when nothing in the text points to a label. Default: the last label. */
  fallback?: string;
  /** Business rules in plain language, for real models. */
  instructions?: string;
}

export interface Classification {
  label: string;
  /** 0 to 1. */
  confidence: number;
  reason: string;
}

export type FieldType = "string" | "number" | "money" | "date" | "email" | "phone";

export interface ExtractField {
  name: string;
  type: FieldType;
  description?: string;
  /** Words that usually come right before the value: "budget", "presupuesto"... */
  hints?: readonly string[];
}

export interface ExtractRequest {
  text: string;
  fields: readonly ExtractField[];
}

/** Fields that are not in the text come back as null. Adapters never guess. */
export type Extraction = Record<string, string | number | null>;

export interface SummarizeRequest {
  text: string;
  /** Default 2. */
  maxSentences?: number;
  language?: Language;
  /** What the reader cares about. */
  focus?: string;
}

export interface DraftRequest {
  /** What the message has to achieve. */
  goal: string;
  language: Language;
  channel: "email" | "whatsapp" | "sms";
  recipientName?: string;
  senderName?: string;
  /** Email subject. Real models may improve it; the mock uses it as is. */
  subject?: string;
  /**
   * The facts the message may use, already in the target language. The draft must
   * not state anything that is not here (prices, dates, promises).
   */
  points: readonly string[];
  tone?: "friendly" | "formal";
}

export interface Draft {
  subject?: string;
  body: string;
}

export type AiOperation = "classify" | "extract" | "summarize" | "draft";

export interface TokenCount {
  calls: number;
  inputTokens: number;
  outputTokens: number;
}

export interface AiUsage extends TokenCount {
  model: string;
  byOperation: Record<AiOperation, TokenCount>;
}

/** The only door between modules and a language model. */
export interface AiAdapter {
  readonly name: string;
  classify(request: ClassifyRequest): Promise<Classification>;
  extract(request: ExtractRequest): Promise<Extraction>;
  summarize(request: SummarizeRequest): Promise<string>;
  draft(request: DraftRequest): Promise<Draft>;
  /** Running totals since the adapter was created. */
  usage(): AiUsage;
}

export class AiError extends Error {
  override name = "AiError";
}
