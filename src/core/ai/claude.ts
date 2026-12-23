/**
 * Claude, through Anthropic's official SDK (Messages API).
 * - JSON answers use structured outputs (`output_config.format`).
 * - The agent loop sends each model turn back exactly as it came, thinking blocks included.
 * - For the models that support it, a request the model declines is retried by the API on a fallback model.
 */
import Anthropic from "@anthropic-ai/sdk";
import { AiProviderError, AiRequestError, type AgentMessage, type ImageInput, type StepRequest } from "./types.ts";
import { LlmAdapter, type JsonCall, type LlmOptions, type ModelReply, type ModelStepReply } from "./llm.ts";
import { MODEL_PRICES } from "./pricing.ts";
import { estimateCostUsd } from "./usage.ts";

export const CLAUDE_DEFAULT_MODEL = "claude-opus-5-6";

/** Models that accept the server-side `fallbacks` parameter. */
const FALLBACK_MODELS = new Set([
  "claude-fable-5-2",
  "claude-fable-5-1",
  "claude-opus-5-6",
  "claude-opus-5-5",
  "claude-opus-5",
  "claude-sonnet-5-6",
  "claude-sonnet-5-5",
]);
/** Models that reject `output_config.effort`. */
const NO_EFFORT = /^claude-(haiku-4|sonnet-4-5)/;

export interface ClaudeOptions extends LlmOptions {
  apiKey: string;
  /** How hard the model thinks on single questions. Agent steps use "medium". Default "low". */
  effort?: "low" | "medium" | "high";
  /** Default true, for the models that support it. */
  fallbacks?: boolean;
  /** Retries of the SDK on 429, 5xx and network errors. Default 2. */
  maxRetries?: number;
  fetch?: typeof fetch;
}

type Message = Anthropic.Beta.BetaMessage;
type Block = Anthropic.Beta.BetaContentBlock;
type Params = Anthropic.Beta.MessageCreateParamsNonStreaming;

export class ClaudeAi extends LlmAdapter {
  readonly provider = "claude";

  readonly #client: Anthropic;
  readonly #effort: "low" | "medium" | "high";
  readonly #fallbacks: boolean;

  constructor(options: ClaudeOptions) {
    super(CLAUDE_DEFAULT_MODEL, options);
    this.#effort = options.effort ?? "low";
    this.#fallbacks = (options.fallbacks ?? true) && FALLBACK_MODELS.has(this.model);
    this.#client = new Anthropic({
      apiKey: options.apiKey,
      maxRetries: options.maxRetries ?? 2,
      timeout: this.timeoutMs,
      // Debug logs of the SDK would print what customers wrote.
      logLevel: "off",
      ...(options.fetch && { fetch: options.fetch }),
    });
  }

  protected async ask(call: JsonCall): Promise<ModelReply> {
    const message = await this.#create(
      {
        model: this.model,
        max_tokens: call.maxOutputTokens,
        system: call.system,
        messages: [{ role: "user", content: [...(call.image ? [fileBlock(call.image)] : []), { type: "text", text: call.user }] }],
      },
      this.#effort,
      call.schema,
    );
    return { text: lastText(served(message.content)), ...this.#accounting(message) };
  }

  protected async turn(request: StepRequest, previous: (callId: string) => unknown): Promise<ModelStepReply> {
    const message = await this.#create(
      {
        model: this.model,
        max_tokens: request.maxOutputTokens,
        system: request.system,
        messages: toMessages(request.messages, previous),
        ...(request.tools.length > 0 && {
          tools: request.tools.map((tool) => ({
            name: tool.name,
            description: tool.description,
            input_schema: tool.parameters as Anthropic.Beta.BetaTool.InputSchema,
          })),
        }),
      },
      "medium",
    );
    const accounting = this.#accounting(message);
    // Calls of a turn that did not end asking for tools must not run.
    const content = served(message.content);
    const toolCalls =
      message.stop_reason === "tool_use"
        ? content.flatMap((block) => (block.type === "tool_use" ? [{ id: block.id, name: block.name, arguments: block.input }] : []))
        : [];
    return { text: lastText(content), toolCalls, raw: echo(message.content), ...accounting };
  }

  async #create(params: Params, effort: "low" | "medium" | "high", schema?: Record<string, unknown>): Promise<Message> {
    const output = {
      ...(!NO_EFFORT.test(this.model) && { effort }),
      ...(schema && { format: { type: "json_schema" as const, schema } }),
    };
    try {
      return await this.#client.beta.messages.create({
        ...params,
        ...(Object.keys(output).length > 0 && { output_config: output }),
        ...(this.#fallbacks && { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const }),
      });
    } catch (error) {
      if (error instanceof Anthropic.APIConnectionError) {
        throw new AiProviderError(this.provider, "network", "could not reach the API", { cause: error });
      }
      if (error instanceof Anthropic.APIError) {
        // The message of the error may quote the request: only the status and type are kept.
        throw new AiProviderError(this.provider, "http", `the API answered ${error.status} ${error.type ?? ""}`.trim(), { cause: error });
      }
      throw error;
    }
  }

  #accounting(message: Message): Omit<ModelReply, "text"> {
    // With a fallback, every model that ran is listed and billed with its own price.
    const runs = message.usage.iterations?.length ? message.usage.iterations : [{ ...message.usage, model: this.model }];
    let inputTokens = 0;
    let outputTokens = 0;
    let costUsd = 0;
    for (const run of runs) {
      const input = run.input_tokens + (run.cache_creation_input_tokens ?? 0) + (run.cache_read_input_tokens ?? 0);
      inputTokens += input;
      outputTokens += run.output_tokens;
      const other = "model" in run && run.model && run.model !== this.model ? MODEL_PRICES[run.model] : undefined;
      costUsd += estimateCostUsd({ inputTokens: input, outputTokens: run.output_tokens }, other ?? this.pricing);
    }
    const problem = PROBLEMS[message.stop_reason ?? ""];
    return { inputTokens, outputTokens, costUsd, ...(problem && { problem }) };
  }
}

const PROBLEMS: Partial<Record<string, ModelReply["problem"]>> = {
  refusal: "refusal",
  max_tokens: "truncated",
  model_context_window_exceeded: "truncated",
  schema_enforcement_failed: "invalid_output",
};

function fileBlock(image: ImageInput): Anthropic.Beta.BetaContentBlockParam {
  if (image.mediaType === "application/pdf") {
    return { type: "document", source: { type: "base64", media_type: "application/pdf", data: image.base64 } };
  }
  return { type: "image", source: { type: "base64", media_type: image.mediaType, data: image.base64 } };
}

/** What the model that finally answered wrote: after a fallback, the blocks before it belong to the declined try. */
function served(content: readonly Block[]): readonly Block[] {
  return content.slice(content.findLastIndex((block) => block.type === "fallback") + 1);
}

/** The turn to send back. Thinking and tool calls of a declined try must be left out. */
function echo(content: readonly Block[]): Block[] {
  const boundary = content.findLastIndex((block) => block.type === "fallback");
  return content.filter((block, index) => index >= boundary || !["thinking", "redacted_thinking", "tool_use"].includes(block.type));
}

function lastText(content: readonly Block[]): string {
  return content.findLast((block) => block.type === "text")?.text ?? "";
}

function toMessages(messages: readonly AgentMessage[], previous: (callId: string) => unknown): Anthropic.Beta.BetaMessageParam[] {
  const out: Anthropic.Beta.BetaMessageParam[] = [];
  let results: Anthropic.Beta.BetaToolResultBlockParam[] | undefined;
  for (const message of messages) {
    if (message.role === "tool") {
      if (!results) out.push({ role: "user", content: (results = []) });
      results.push({
        type: "tool_result",
        tool_use_id: message.callId,
        content: message.content,
        ...(message.isError && { is_error: true }),
      });
      continue;
    }
    results = undefined;
    if (message.role === "user") {
      out.push({ role: "user", content: message.text });
      continue;
    }
    const first = message.toolCalls[0];
    const raw = first && previous(first.id);
    out.push({
      role: "assistant",
      content: raw
        ? (raw as Anthropic.Beta.BetaContentBlockParam[])
        : [
            ...(message.text ? [{ type: "text" as const, text: message.text }] : []),
            ...message.toolCalls.map((call) => ({
              type: "tool_use" as const,
              id: call.id,
              name: call.name,
              input: call.arguments as Record<string, unknown>,
            })),
          ],
    });
  }
  if (out.length === 0) throw new AiRequestError("step needs at least one message");
  return out;
}
