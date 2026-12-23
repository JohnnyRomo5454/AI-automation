/**
 * Everything the real adapters share: prompts, output schemas and their validation, one more try when the
 * answer is not usable, usage, and the cost limit of a run. Each provider only says how to talk to its API.
 */
import { z } from "zod";
import { normalizeEmail, normalizePhone } from "../crm/normalize.ts";
import type { Logger } from "../utils/logger.ts";
import { MODEL_PRICES } from "./pricing.ts";
import { PROMPTS, type PromptSet } from "./prompts/index.ts";
import { parseDate } from "./parse.ts";
import { detectLanguage } from "./text.ts";
import {
  AiBudgetError,
  AiProviderError,
  AiRequestError,
  type AiAdapter,
  type AiOperation,
  type AiUsage,
  type Classification,
  type ClassifyRequest,
  type Draft,
  type DraftRequest,
  type ExtractRequest,
  type Extraction,
  type FieldSpec,
  type ImageInput,
  type Language,
  type Step,
  type StepRequest,
  type SummarizeRequest,
  type ToolCall,
} from "./types.ts";
import { estimateCostUsd, UsageMeter, type AiPricing } from "./usage.ts";

export type JsonSchema = Record<string, unknown>;

/** One question that must be answered with JSON. */
export interface JsonCall {
  system: string;
  user: string;
  image?: ImageInput;
  schema: JsonSchema;
  schemaName: string;
  maxOutputTokens: number;
}

/** What a provider answered. Tokens are billed even when the answer is useless, so they always come. */
export interface ModelReply {
  text: string;
  inputTokens: number;
  outputTokens: number;
  /** When the provider served it with another model, with another price. */
  costUsd?: number;
  /** Why the answer cannot be used. */
  problem?: "refusal" | "truncated" | "invalid_output";
}

export interface ModelStepReply extends ModelReply {
  toolCalls: ToolCall[];
  /** The model turn exactly as the provider sent it, to send it back on the next step. */
  raw: unknown;
}

export interface LlmOptions {
  model?: string;
  /** USD per million tokens. Needed for a model that is not in the price table. */
  pricing?: AiPricing;
  /** The adapter stops calling before a run costs more than this. Default 1. */
  maxCostUsd?: number;
  /** Times a question is asked before giving up on an unusable answer. Default 2. */
  attempts?: number;
  /** Room for each answer, hidden reasoning included. Agent steps use the value of the request. Default 4000. */
  maxOutputTokens?: number;
  /** Per request. Default 30000. */
  timeoutMs?: number;
  logger?: Logger;
}

/** About 3 characters per token: an estimate that errs towards too many, used only to guard the cost limit. */
const CHARS_PER_TOKEN = 3;
/** Rough cost of one picture, and of the smallest PDF. */
const IMAGE_TOKENS = 2000;
const PDF_MIN_TOKENS = 5000;
const REPLAY_LIMIT = 200;

/** Limits that structured outputs reject (Claude) or ignore (Gemini). The answer is checked against them here. */
const UNSUPPORTED = new Set(["$schema", "minLength", "maxLength", "pattern", "minimum", "maximum", "exclusiveMinimum", "exclusiveMaximum", "multipleOf", "minItems", "maxItems"]);

/** The JSON schema of a zod object, with only what every provider accepts. */
export function jsonSchema(schema: z.ZodType): JsonSchema {
  const keep = (value: unknown, names = false): unknown => {
    if (Array.isArray(value)) return value.map((item) => keep(item));
    if (typeof value !== "object" || value === null) return value;
    // Under "properties" the keys are field names, not keywords: a field may be called "pattern".
    const entries = Object.entries(value).filter(([key]) => names || !UNSUPPORTED.has(key));
    return Object.fromEntries(entries.map(([key, item]) => [key, keep(item, !names && key === "properties")]));
  };
  return keep(z.toJSONSchema(schema)) as JsonSchema;
}

/** Ends of a sentence: a full stop followed by the start of another one. */
const SENTENCE_END = /(?<=[.!?…])\s+(?=[\p{Lu}\p{N}¿¡"“])|\n+/u;
/** A full stop that does not end a sentence. */
const ABBREVIATION = /(?:^|[^\p{L}])(?:mrs?|ms|dra?|sra?|srta|st|av|ave|blvd|col|núm|num|no|approx|aprox|vs|inc|ltd|jr|ing|lic|arq|[a-z])\.$/iu;

/** The first sentences of a text. When in doubt it keeps more: half a sentence can say the opposite. */
function firstSentences(text: string, count: number): string {
  const sentences: string[] = [];
  for (const piece of text.trim().split(SENTENCE_END)) {
    const last = sentences.at(-1);
    if (last !== undefined && ABBREVIATION.test(last)) sentences[sentences.length - 1] = `${last} ${piece}`;
    else sentences.push(piece);
  }
  return sentences.slice(0, count).join(" ");
}

const tag = (name: string, body: string): string => `<${name}>\n${body}\n</${name}>`;
/** Keeps what a customer wrote from closing the tag and passing as part of the prompt. */
const data = (body: string): string => tag("data", body.replace(/<(?=\s*\/?\s*data)/gi, "‹"));

/** Reads the first JSON object of an answer, also when it comes wrapped in a code fence. */
function parseJson(text: string): unknown {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end < start) throw new SyntaxError("no JSON object");
  return JSON.parse(text.slice(start, end + 1));
}

export abstract class LlmAdapter implements AiAdapter {
  abstract readonly provider: string;
  readonly model: string;

  protected readonly pricing: AiPricing;
  readonly #maxCostUsd: number;
  readonly #attempts: number;
  readonly #maxOutputTokens: number;
  protected readonly timeoutMs: number;
  protected readonly logger: Logger | undefined;

  readonly #meter = new UsageMeter();
  #spentUsd = 0;
  /** Worst case of the calls still waiting for an answer. */
  #reservedUsd = 0;
  /** Model turns of the agent, by conversation and first tool call. */
  readonly #turns = new Map<string, unknown>();

  protected constructor(defaultModel: string, options: LlmOptions) {
    this.model = options.model ?? defaultModel;
    const pricing = options.pricing ?? MODEL_PRICES[this.model];
    if (!pricing) {
      throw new AiRequestError(`No price for model "${this.model}": set AI_PRICE_INPUT_PER_M and AI_PRICE_OUTPUT_PER_M`);
    }
    this.pricing = pricing;
    this.#maxCostUsd = options.maxCostUsd ?? 1;
    this.#attempts = Math.max(1, options.attempts ?? 2);
    this.#maxOutputTokens = options.maxOutputTokens ?? 4000;
    this.timeoutMs = options.timeoutMs ?? 30_000;
    this.logger = options.logger;
  }

  /** Asks a question whose answer is JSON that follows `call.schema`. */
  protected abstract ask(call: JsonCall): Promise<ModelReply>;
  /** One step of an agent. `previous` gives back the raw turn that made a tool call. */
  protected abstract turn(request: StepRequest, previous: (first: ToolCall) => unknown): Promise<ModelStepReply>;

  usage(): AiUsage {
    return this.#meter.totals();
  }

  /** USD spent by this adapter since it was created, by the price table. */
  costUsd(): number {
    return this.#spentUsd;
  }

  /** Starts a new run for the cost limit. */
  resetCost(): void {
    this.#spentUsd = 0;
  }

  async classify<const L extends string>(request: ClassifyRequest<L>): Promise<Classification<L>> {
    const fallback = request.fallback ?? request.labels.at(-1);
    if (fallback === undefined) throw new AiRequestError("classify needs at least one label");
    if (!request.labels.includes(fallback)) throw new AiRequestError(`Fallback "${fallback}" is not one of the labels`);
    if (request.text.trim() === "") return { label: fallback, confidence: 0, reason: "Empty text" };

    const language = detectLanguage(request.text);
    const prompts = PROMPTS[language];
    const examples = Object.entries<readonly string[] | undefined>(request.examples ?? {}).map(
      ([label, phrases]) => `${label}: ${(phrases ?? []).join("; ")}`,
    );
    const user = [
      `Labels: ${request.labels.join(", ")}`,
      `Fallback label: ${fallback}`,
      request.instructions && `Task: ${request.instructions}`,
      examples.length > 0 && `Typical phrases:\n${examples.join("\n")}`,
      data(request.text),
    ];
    const answer = await this.#json(
      "classify",
      z.strictObject({ label: z.enum(request.labels as readonly [L, ...L[]]), confidence: z.number(), reason: z.string() }),
      { language, system: `${prompts.classify}\n${prompts.dataRule}`, user: user.filter(Boolean).join("\n\n") },
    );
    return {
      label: answer.label,
      confidence: Math.min(1, Math.max(0, answer.confidence)),
      reason: answer.reason.slice(0, 200),
    };
  }

  async extract<const F extends Record<string, FieldSpec>>(request: ExtractRequest<F>): Promise<Extraction<F>> {
    const names = Object.keys(request.fields);
    if (names.length === 0 || (request.text.trim() === "" && !request.image)) {
      return Object.fromEntries(names.map((name) => [name, null])) as Extraction<F>;
    }
    const language = detectLanguage(request.text);
    const prompts = PROMPTS[language];
    const shape = Object.fromEntries(
      names.map((name) => {
        const spec = request.fields[name]!;
        const value = spec.type === "list" ? z.array(z.string()) : ["number", "amount", "hours"].includes(spec.type) ? z.number() : z.string();
        return [name, value.nullable().describe(describeField(spec, prompts))];
      }),
    );
    const answer = await this.#json("extract", z.strictObject(shape), {
      language,
      system: `${prompts.extract}\n${prompts.dataRule}`,
      user: data(request.text),
      ...(request.image && { image: request.image }),
    });
    return Object.fromEntries(names.map((name) => [name, clean(answer[name], request.fields[name]!)])) as Extraction<F>;
  }

  async summarize(request: SummarizeRequest): Promise<string> {
    const { text, maxSentences = 2 } = request;
    if (!Number.isInteger(maxSentences) || maxSentences < 1) throw new AiRequestError("maxSentences must be an integer >= 1");
    if (text.trim() === "") return "";

    const language = request.language ?? detectLanguage(text);
    const prompts = PROMPTS[language];
    const { summary } = await this.#json("summarize", z.strictObject({ summary: z.string() }), {
      language,
      system: `${prompts.summarize(maxSentences)}\n${languageRule(language)}\n${prompts.dataRule}`,
      user: data(text),
    });
    return firstSentences(summary, maxSentences);
  }

  async draft(request: DraftRequest): Promise<Draft> {
    const { language, channel = "email" } = request;
    const prompts = PROMPTS[language];
    const purpose = prompts.purposes[request.purpose];
    if (purpose === undefined && !request.instructions) {
      throw new AiRequestError(`Unknown draft purpose "${request.purpose}": pass instructions that say what to write`);
    }
    const facts = Object.entries(request.context).filter(([, value]) => value !== undefined && value !== "");
    if (facts.length === 0) throw new AiRequestError(`The "${request.purpose}" draft needs facts in the context`);

    const system = [prompts.draft, prompts.channels[channel], languageRule(language), prompts.dataRule];
    const user = [
      purpose && `Purpose: ${purpose}`,
      request.tone && `Tone: ${request.tone}`,
      request.instructions && `Task: ${request.instructions}`,
      `Context:\n${data(facts.map(([name, value]) => `${name}: ${value}`).join("\n"))}`,
    ];
    const call = { language, system: system.join("\n"), user: user.filter(Boolean).join("\n\n") };
    const body = z.string().trim().min(1);
    const answer = await this.#json(
      "draft",
      channel === "email" ? z.strictObject({ subject: z.string().trim(), body }) : z.strictObject({ body }),
      call,
    );
    return {
      body: answer.body,
      ...("subject" in answer && typeof answer.subject === "string" && answer.subject !== "" && { subject: answer.subject }),
    };
  }

  async step(original: StepRequest): Promise<Step> {
    // Some providers reject the `$schema` header that schema libraries add.
    const tools = original.tools.map((tool) => {
      const { $schema, ...parameters } = tool.parameters;
      void $schema;
      return { ...tool, parameters };
    });
    const request = { ...original, tools };
    const size = JSON.stringify([request.system, request.messages, request.tools]).length;
    // The goal is part of the key: the turn of one conversation must never reach another, whatever the ids are.
    const key = (call: ToolCall): string => JSON.stringify([request.messages[0], call.id, call.name, call.arguments]);
    const reply = await this.#spend("step", Math.ceil(size / CHARS_PER_TOKEN), request.maxOutputTokens, () =>
      this.turn(request, (call) => this.#turns.get(key(call))),
    );
    if (reply.problem) throw this.#unusable(reply.problem);

    const first = reply.toolCalls[0];
    if (first) {
      this.#turns.set(key(first), reply.raw);
      if (this.#turns.size > REPLAY_LIMIT) this.#turns.delete(this.#turns.keys().next().value!);
    }
    return {
      ...(reply.text !== "" && { text: reply.text }),
      toolCalls: reply.toolCalls,
      usage: { inputTokens: reply.inputTokens, outputTokens: reply.outputTokens },
    };
  }

  /** Makes one call inside the cost limit and records what it used. */
  async #spend<R extends ModelReply>(operation: AiOperation, inputEstimate: number, maxOutputTokens: number, call: () => Promise<R>): Promise<R> {
    const worst = estimateCostUsd({ inputTokens: inputEstimate, outputTokens: maxOutputTokens }, this.pricing);
    if (this.#spentUsd + this.#reservedUsd + worst > this.#maxCostUsd) {
      throw new AiBudgetError(
        `The cost limit of $${this.#maxCostUsd} does not fit one more call (spent $${this.#spentUsd.toFixed(4)}, this one could cost $${worst.toFixed(4)})`,
      );
    }
    this.#reservedUsd += worst;
    try {
      const reply = await call();
      this.#meter.record(operation, reply.inputTokens, reply.outputTokens);
      this.#spentUsd += reply.costUsd ?? estimateCostUsd(reply, this.pricing);
      return reply;
    } catch (error) {
      // With no answer we cannot know if it was billed: count the worst case.
      if (error instanceof AiProviderError && error.kind === "network") this.#spentUsd += worst;
      throw error;
    } finally {
      this.#reservedUsd -= worst;
    }
  }

  /** Asks until the answer is JSON with the right shape. */
  async #json<S extends z.ZodType>(
    operation: AiOperation,
    schema: S,
    { language, ...call }: { language: Language; system: string; user: string; image?: ImageInput },
  ): Promise<z.output<S>> {
    const full: JsonCall = {
      ...call,
      schema: jsonSchema(schema),
      schemaName: operation,
      maxOutputTokens: this.#maxOutputTokens,
    };
    let problem = "";
    for (let attempt = 1; attempt <= this.#attempts; attempt++) {
      const asked = problem === "" ? full : { ...full, user: `${full.user}\n\n${PROMPTS[language].invalid(problem)}` };
      const size = asked.system.length + asked.user.length + JSON.stringify(asked.schema).length;
      const pictures = !asked.image ? 0 : asked.image.mediaType === "application/pdf" ? Math.max(PDF_MIN_TOKENS, Math.ceil(asked.image.base64.length / 100)) : IMAGE_TOKENS;
      const reply = await this.#spend(operation, Math.ceil(size / CHARS_PER_TOKEN) + pictures, asked.maxOutputTokens, () => this.ask(asked));
      if (reply.problem === "refusal" || reply.problem === "truncated") throw this.#unusable(reply.problem);
      if (reply.problem === undefined) {
        try {
          const parsed = schema.safeParse(parseJson(reply.text));
          if (parsed.success) return parsed.data;
          // Only the fields: the values may be personal data.
          problem = `wrong fields: ${[...new Set(parsed.error.issues.map((issue) => issue.path.join(".") || issue.code))].join(", ")}`;
        } catch {
          problem = "it was not valid JSON";
        }
      } else {
        problem = "it did not follow the schema";
      }
      this.logger?.warn("The AI answer could not be used", { provider: this.provider, operation, attempt, problem });
    }
    throw new AiProviderError(this.provider, "invalid_output", `no usable answer after ${this.#attempts} tries (${problem})`);
  }

  #unusable(problem: NonNullable<ModelReply["problem"]>): AiProviderError {
    const why = {
      refusal: "the model refused to answer",
      truncated: "the answer was cut off: raise maxOutputTokens",
      invalid_output: "the answer did not follow the schema",
    }[problem];
    return new AiProviderError(this.provider, problem, why);
  }
}

function languageRule(language: Language): string {
  return language === "es" ? "Escribe en español." : "Write in English.";
}

function describeField(spec: FieldSpec, prompts: PromptSet): string {
  return [
    prompts.fieldTypes[spec.type],
    spec.description,
    spec.aliases?.length && `Also written as: ${spec.aliases.join(", ")}`,
    spec.examples?.length && `Typical phrases: ${spec.examples.join("; ")}`,
  ]
    .filter(Boolean)
    .join(". ");
}

/** Puts a value in the same shape the mock gives. What does not fit becomes null: never a guess. */
function clean(value: unknown, spec: FieldSpec): string | number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (Array.isArray(value)) {
    const items = value.map((item) => String(item).trim()).filter(Boolean);
    return items.length > 0 ? items.join("\n") : null;
  }
  const text = typeof value === "string" ? value.trim() : "";
  if (text === "" || /^(?:null|n\/a|none|unknown)$/i.test(text)) return null;
  if (spec.type === "date") return parseDate(text);
  if (spec.type === "email") return normalizeEmail(text) ?? null;
  if (spec.type === "phone") return normalizePhone(text) ?? null;
  return text;
}
