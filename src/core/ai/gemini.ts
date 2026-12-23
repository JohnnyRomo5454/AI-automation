/**
 * Google Gemini, through `generateContent` with plain fetch.
 * - JSON answers use `responseJsonSchema`.
 * - The agent loop sends each model turn back exactly as it came, thought signatures included.
 */
import { postJson, type AiHttpOptions } from "./http.ts";
import { LlmAdapter, type JsonCall, type LlmOptions, type ModelReply, type ModelStepReply } from "./llm.ts";
import type { AgentMessage, StepRequest, ToolCall } from "./types.ts";

export const GEMINI_DEFAULT_MODEL = "gemini-3.8-flash";

export interface GeminiOptions extends LlmOptions, AiHttpOptions {
  apiKey: string;
  baseUrl?: string;
}

interface Part {
  text?: string;
  thought?: boolean;
  functionCall?: { id?: string; name?: string; args?: unknown };
  inlineData?: { mimeType: string; data: string };
  functionResponse?: { id?: string; name: string; response: Record<string, unknown> };
}

interface Content {
  role: "user" | "model";
  parts: Part[];
}

interface ApiResponse {
  candidates?: { content?: { parts?: Part[] }; finishReason?: string }[];
  promptFeedback?: { blockReason?: string };
  usageMetadata?: {
    promptTokenCount?: number;
    toolUsePromptTokenCount?: number;
    candidatesTokenCount?: number;
    thoughtsTokenCount?: number;
  };
}

/** Finish reasons that mean the answer was blocked. */
const BLOCKED = new Set(["SAFETY", "RECITATION", "BLOCKLIST", "PROHIBITED_CONTENT", "SPII", "IMAGE_SAFETY"]);
/** Ids made up here for the calls that came without one. */
const LOCAL_ID = "gemini-call-";

export class GeminiAi extends LlmAdapter {
  readonly provider = "gemini";

  readonly #options: GeminiOptions;
  #calls = 0;

  constructor(options: GeminiOptions) {
    super(GEMINI_DEFAULT_MODEL, options);
    this.#options = options;
  }

  protected async ask(call: JsonCall): Promise<ModelReply> {
    const file: Part[] = call.image ? [{ inlineData: { mimeType: call.image.mediaType, data: call.image.base64 } }] : [];
    const response = await this.#create({
      systemInstruction: { parts: [{ text: call.system }] },
      contents: [{ role: "user", parts: [...file, { text: call.user }] }],
      generationConfig: {
        maxOutputTokens: call.maxOutputTokens,
        responseMimeType: "application/json",
        responseJsonSchema: call.schema,
      },
    });
    return read(response);
  }

  protected async turn(request: StepRequest, previous: (callId: string) => unknown): Promise<ModelStepReply> {
    const response = await this.#create({
      systemInstruction: { parts: [{ text: request.system }] },
      contents: toContents(request.messages, previous),
      ...(request.tools.length > 0 && {
        tools: [
          {
            functionDeclarations: request.tools.map((tool) => ({
              name: tool.name,
              description: tool.description,
              parametersJsonSchema: tool.parameters,
            })),
          },
        ],
      }),
      generationConfig: { maxOutputTokens: request.maxOutputTokens },
    });
    const reply = read(response);
    const parts = response.candidates?.[0]?.content?.parts ?? [];
    const toolCalls: ToolCall[] = reply.problem
      ? []
      : parts.flatMap((part) =>
          part.functionCall
            ? [
                {
                  id: part.functionCall.id ?? `${LOCAL_ID}${++this.#calls}`,
                  name: part.functionCall.name ?? "",
                  arguments: part.functionCall.args ?? {},
                },
              ]
            : [],
        );
    return { ...reply, toolCalls, raw: parts };
  }

  #create(body: Record<string, unknown>): Promise<ApiResponse> {
    const base = this.#options.baseUrl ?? "https://generativelanguage.googleapis.com/v1beta";
    return postJson(
      this.provider,
      `${base}/models/${encodeURIComponent(this.model)}:generateContent`,
      // In a header, never in the URL: URLs end up in logs.
      { "x-goog-api-key": this.#options.apiKey },
      body,
      {
        timeoutMs: this.timeoutMs,
        ...(this.#options.fetch && { fetch: this.#options.fetch }),
        ...(this.#options.retry && { retry: this.#options.retry }),
      },
    ) as Promise<ApiResponse>;
  }
}

function read(response: ApiResponse): ModelReply {
  const candidate = response.candidates?.[0];
  const finish = candidate?.finishReason ?? "";
  let problem: ModelReply["problem"];
  if (response.promptFeedback?.blockReason || BLOCKED.has(finish)) problem = "refusal";
  else if (finish === "MAX_TOKENS") problem = "truncated";
  else if (finish !== "STOP") problem = "invalid_output";
  const usage = response.usageMetadata;
  return {
    text: (candidate?.content?.parts ?? [])
      .filter((part) => !part.thought)
      .map((part) => part.text ?? "")
      .join(""),
    inputTokens: (usage?.promptTokenCount ?? 0) + (usage?.toolUsePromptTokenCount ?? 0),
    // Thinking is billed as output.
    outputTokens: (usage?.candidatesTokenCount ?? 0) + (usage?.thoughtsTokenCount ?? 0),
    ...(problem && { problem }),
  };
}

function toContents(messages: readonly AgentMessage[], previous: (callId: string) => unknown): Content[] {
  const out: Content[] = [];
  let results: Part[] | undefined;
  for (const message of messages) {
    if (message.role === "tool") {
      if (!results) out.push({ role: "user", parts: (results = []) });
      results.push({
        functionResponse: {
          ...(!message.callId.startsWith(LOCAL_ID) && { id: message.callId }),
          name: message.name,
          response: message.isError ? { error: message.content } : { result: message.content },
        },
      });
      continue;
    }
    results = undefined;
    if (message.role === "user") {
      out.push({ role: "user", parts: [{ text: message.text }] });
      continue;
    }
    const first = message.toolCalls[0];
    const raw = first && previous(first.id);
    out.push({
      role: "model",
      parts: raw
        ? (raw as Part[])
        : [
            ...(message.text ? [{ text: message.text }] : []),
            ...message.toolCalls.map((call) => ({ functionCall: { name: call.name, args: call.arguments } })),
          ],
    });
  }
  return out;
}
