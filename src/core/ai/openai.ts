/**
 * OpenAI, through the Responses API (POST /v1/responses) with plain fetch.
 * - JSON answers use structured outputs in strict mode (`text.format`).
 * - `store: false`: nothing is kept on OpenAI's side; the agent loop sends each turn back, reasoning items included.
 */
import { postJson, type AiHttpOptions } from "./http.ts";
import { LlmAdapter, type JsonCall, type LlmOptions, type ModelReply, type ModelStepReply } from "./llm.ts";
import type { AgentMessage, ImageInput, StepRequest, ToolCall } from "./types.ts";

export const OPENAI_DEFAULT_MODEL = "gpt-6.2-sol";

/** Models with a `reasoning.effort` setting. */
const REASONING = /^(?:gpt-[5-9]|o\d)/;

export interface OpenAiOptions extends LlmOptions, AiHttpOptions {
  apiKey: string;
  /** How hard the model thinks on single questions. Agent steps use "medium". Default "low". */
  effort?: "low" | "medium" | "high";
  baseUrl?: string;
}

interface ApiResponse {
  status?: string;
  incomplete_details?: { reason?: string } | null;
  error?: { message?: string } | null;
  output?: OutputItem[];
  usage?: { input_tokens?: number; output_tokens?: number };
}

interface OutputItem {
  type: string;
  content?: { type: string; text?: string }[];
  call_id?: string;
  name?: string;
  arguments?: string;
}

export class OpenAiAi extends LlmAdapter {
  readonly provider = "openai";

  readonly #options: OpenAiOptions;

  constructor(options: OpenAiOptions) {
    super(OPENAI_DEFAULT_MODEL, options);
    this.#options = options;
  }

  protected async ask(call: JsonCall): Promise<ModelReply> {
    const content = [...(call.image ? [fileContent(call.image)] : []), { type: "input_text", text: call.user }];
    const response = await this.#create(
      {
        instructions: call.system,
        input: [{ role: "user", content }],
        max_output_tokens: call.maxOutputTokens,
        text: { format: { type: "json_schema", name: call.schemaName, strict: true, schema: call.schema } },
      },
      this.#options.effort ?? "low",
    );
    return read(response);
  }

  protected async turn(request: StepRequest, previous: (callId: string) => unknown): Promise<ModelStepReply> {
    const response = await this.#create(
      {
        instructions: request.system,
        input: toInput(request.messages, previous),
        max_output_tokens: request.maxOutputTokens,
        ...(request.tools.length > 0 && {
          // Not strict: strict mode would force every optional argument of the tools.
          tools: request.tools.map((tool) => ({ type: "function", ...tool, strict: false })),
        }),
      },
      "medium",
    );
    const reply = read(response);
    const toolCalls: ToolCall[] = reply.problem
      ? []
      : (response.output ?? []).flatMap((item) =>
          item.type === "function_call" ? [{ id: item.call_id ?? "", name: item.name ?? "", arguments: parse(item.arguments) }] : [],
        );
    return { ...reply, toolCalls, raw: response.output ?? [] };
  }

  #create(body: Record<string, unknown>, effort: string): Promise<ApiResponse> {
    const url = `${this.#options.baseUrl ?? "https://api.openai.com/v1"}/responses`;
    return postJson(
      this.provider,
      url,
      { authorization: `Bearer ${this.#options.apiKey}` },
      { model: this.model, store: false, ...body, ...(REASONING.test(this.model) && { reasoning: { effort } }) },
      {
        timeoutMs: this.timeoutMs,
        ...(this.#options.fetch && { fetch: this.#options.fetch }),
        ...(this.#options.retry && { retry: this.#options.retry }),
      },
    ) as Promise<ApiResponse>;
  }
}

function read(response: ApiResponse): ModelReply {
  const parts = (response.output ?? []).filter((item) => item.type === "message").flatMap((item) => item.content ?? []);
  const refused = parts.some((part) => part.type === "refusal") || response.incomplete_details?.reason === "content_filter";
  let problem: ModelReply["problem"];
  if (refused) problem = "refusal";
  else if (response.status === "incomplete") problem = "truncated";
  else if (response.status === "failed" || response.error) problem = "invalid_output";
  return {
    text: parts
      .filter((part) => part.type === "output_text")
      .map((part) => part.text ?? "")
      .join(""),
    inputTokens: response.usage?.input_tokens ?? 0,
    outputTokens: response.usage?.output_tokens ?? 0,
    ...(problem && { problem }),
  };
}

/** Arguments arrive as a string. Broken JSON stays as text, so the tool's schema rejects it. */
function parse(raw: string | undefined): unknown {
  try {
    return JSON.parse(raw ?? "") as unknown;
  } catch {
    return raw;
  }
}

function fileContent(image: ImageInput): Record<string, string> {
  const url = `data:${image.mediaType};base64,${image.base64}`;
  return image.mediaType === "application/pdf"
    ? { type: "input_file", filename: "document.pdf", file_data: url }
    : { type: "input_image", image_url: url };
}

function toInput(messages: readonly AgentMessage[], previous: (callId: string) => unknown): unknown[] {
  return messages.flatMap((message): unknown[] => {
    if (message.role === "user") return [{ role: "user", content: message.text }];
    if (message.role === "tool") return [{ type: "function_call_output", call_id: message.callId, output: message.content }];
    const first = message.toolCalls[0];
    const raw = first && previous(first.id);
    if (raw) return raw as unknown[];
    return [
      ...(message.text ? [{ role: "assistant", content: message.text }] : []),
      ...message.toolCalls.map((call) => ({
        type: "function_call",
        call_id: call.id,
        name: call.name,
        arguments: JSON.stringify(call.arguments),
      })),
    ];
  });
}
