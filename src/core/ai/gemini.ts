/**
 * Google Gemini, through the Interactions API (POST /v1beta/interactions) with plain fetch.
 * Google lists the older `generateContent` as legacy and asks new integrations to use this one.
 * - JSON answers use `response_format` with a schema.
 * - `store: false`: nothing is kept on Google's side; the agent loop sends each model step back exactly as it came,
 *   thought signatures included.
 */
import { HttpError } from "../utils/retry.ts";
import { postJson, type AiHttpOptions } from "./http.ts";
import { LlmAdapter, type JsonCall, type LlmOptions, type ModelReply, type ModelStepReply } from "./llm.ts";
import { AiProviderError, type AgentMessage, type ImageInput, type StepRequest, type ToolCall } from "./types.ts";

export const GEMINI_DEFAULT_MODEL = "gemini-3.8-flash";

export interface GeminiOptions extends LlmOptions, AiHttpOptions {
  apiKey: string;
  /** How hard the model thinks on single questions. Agent steps use "medium". Default "low". */
  effort?: "low" | "medium" | "high";
  baseUrl?: string;
}

interface ApiStep {
  type: string;
  content?: { type: string; text?: string }[];
  id?: string;
  name?: string;
  arguments?: unknown;
}

interface Interaction {
  status?: string;
  steps?: ApiStep[];
  usage?: {
    total_input_tokens?: number;
    total_tool_use_tokens?: number;
    total_output_tokens?: number;
    total_thought_tokens?: number;
  };
}

/** Error codes of a request blocked by the safety filters. */
const BLOCKED = /^(?:safety|jailbreak|prohibited_content|blocklist)\b/;

export class GeminiAi extends LlmAdapter {
  readonly provider = "gemini";

  readonly #options: GeminiOptions;

  constructor(options: GeminiOptions) {
    super(GEMINI_DEFAULT_MODEL, options);
    this.#options = options;
  }

  protected async ask(call: JsonCall): Promise<ModelReply> {
    const content = [...(call.image ? [fileContent(call.image)] : []), { type: "text", text: call.user }];
    const interaction = await this.#create(
      {
        system_instruction: call.system,
        input: [{ type: "user_input", content }],
        response_format: { type: "text", mime_type: "application/json", schema: call.schema },
      },
      { max_output_tokens: call.maxOutputTokens, thinking_level: this.#options.effort ?? "low" },
    );
    return read(interaction);
  }

  protected async turn(request: StepRequest, previous: (callId: string) => unknown): Promise<ModelStepReply> {
    const interaction = await this.#create(
      {
        system_instruction: request.system,
        input: toSteps(request.messages, previous),
        ...(request.tools.length > 0 && { tools: request.tools.map((tool) => ({ type: "function", ...tool })) }),
      },
      { max_output_tokens: request.maxOutputTokens, thinking_level: "medium" },
    );
    const reply = read(interaction);
    const toolCalls: ToolCall[] = reply.problem
      ? []
      : (interaction.steps ?? []).flatMap((step) =>
          step.type === "function_call" ? [{ id: step.id ?? "", name: step.name ?? "", arguments: step.arguments ?? {} }] : [],
        );
    return { ...reply, toolCalls, raw: interaction.steps ?? [] };
  }

  async #create(body: Record<string, unknown>, generation: Record<string, unknown>): Promise<Interaction> {
    const base = this.#options.baseUrl ?? "https://generativelanguage.googleapis.com/v1beta";
    try {
      return (await postJson(
        this.provider,
        `${base}/interactions`,
        // The key goes in a header, never in the URL: URLs end up in logs.
        { "x-goog-api-key": this.#options.apiKey, "api-revision": "2026-05-20" },
        { model: this.model, store: false, ...body, generation_config: generation },
        {
          timeoutMs: this.timeoutMs,
          ...(this.#options.fetch && { fetch: this.#options.fetch }),
          ...(this.#options.retry && { retry: this.#options.retry }),
        },
      )) as Interaction;
    } catch (error) {
      // A blocked request comes back as an HTTP 400, not as an answer.
      if (error instanceof AiProviderError && error.cause instanceof HttpError && BLOCKED.test(error.cause.message)) {
        return { status: "blocked" };
      }
      throw error;
    }
  }
}

function read(interaction: Interaction): ModelReply {
  const status = interaction.status ?? "";
  let problem: ModelReply["problem"];
  if (status === "blocked") problem = "refusal";
  else if (status === "incomplete") problem = "truncated";
  else if (status !== "completed" && status !== "requires_action") problem = "invalid_output";
  const usage = interaction.usage;
  return {
    text: (interaction.steps ?? [])
      .filter((step) => step.type === "model_output")
      .flatMap((step) => step.content ?? [])
      .map((part) => (part.type === "text" ? (part.text ?? "") : ""))
      .join(""),
    inputTokens: (usage?.total_input_tokens ?? 0) + (usage?.total_tool_use_tokens ?? 0),
    // Thinking is billed as output.
    outputTokens: (usage?.total_output_tokens ?? 0) + (usage?.total_thought_tokens ?? 0),
    ...(problem && { problem }),
  };
}

function fileContent(image: ImageInput): Record<string, string> {
  return { type: image.mediaType === "application/pdf" ? "document" : "image", data: image.base64, mime_type: image.mediaType };
}

/** The whole conversation as steps: nothing is stored on the other side. */
function toSteps(messages: readonly AgentMessage[], previous: (callId: string) => unknown): unknown[] {
  return messages.flatMap((message): unknown[] => {
    if (message.role === "user") return [{ type: "user_input", content: [{ type: "text", text: message.text }] }];
    if (message.role === "tool") {
      return [
        {
          type: "function_result",
          call_id: message.callId,
          name: message.name,
          result: [{ type: "text", text: message.content }],
          ...(message.isError && { is_error: true }),
        },
      ];
    }
    const first = message.toolCalls[0];
    const raw = first && previous(first.id);
    if (raw) return raw as unknown[];
    return [
      ...(message.text ? [{ type: "model_output", content: [{ type: "text", text: message.text }] }] : []),
      ...message.toolCalls.map((call) => ({ type: "function_call", id: call.id, name: call.name, arguments: call.arguments })),
    ];
  });
}
