/**
 * Runs an AI agent with tools. The model only asks; this code decides what runs, how many times and for how
 * much money, and writes down every step. Modules bring the tools and their own rules.
 */
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { estimateCostUsd, type AiPricing } from "../ai/usage.ts";
import type { AgentMessage, AiAdapter, Step, StepRequest, ToolCall, ToolSpec } from "../ai/types.ts";
import { createLogger, type Logger } from "../utils/logger.ts";
import { withTimeout } from "../utils/timeout.ts";
import type { AuditLog } from "./audit.ts";

/** The rules say no. The message goes back to the model, so it must not say anything the model should not know. */
export class ToolRefusal extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ToolRefusal";
  }
}

export interface ToolOutcome {
  /** What the model gets to read. */
  content: unknown;
  /** What changed in the CRM, for the audit log: `{ score: ["warm", "hot"] }`. */
  changes?: Record<string, unknown>;
}

export interface AgentTool {
  name: string;
  description: string;
  /** `write` changes something. Those are the ones held in review mode. */
  kind: "read" | "write";
  input: z.ZodObject;
  /** Rules that can be checked without changing anything. Throws `ToolRefusal`. Runs in review mode too. */
  check?(input: unknown): Promise<void>;
  run(input: unknown): Promise<ToolOutcome>;
}

/** Keeps the type of the input inside each tool. */
export function defineTool<S extends z.ZodObject>(tool: {
  name: string;
  description: string;
  kind: AgentTool["kind"];
  input: S;
  check?: (input: z.output<S>) => Promise<void> | void;
  run: (input: z.output<S>) => Promise<ToolOutcome>;
}): AgentTool {
  const { check, run, ...rest } = tool;
  return {
    ...rest,
    ...(check && { check: async (input: unknown) => check(input as z.output<S>) }),
    run: (input: unknown) => run(input as z.output<S>),
  };
}

export interface AgentLimits {
  /** Answers of the model. */
  maxSteps: number;
  /** Tools asked for, the refused ones included. */
  maxToolCalls: number;
  /** Changes in the CRM. */
  maxWrites: number;
  /** After this many refused calls, something is wrong: stop. */
  maxRefusals: number;
  maxTokens: number;
  maxCostUsd: number;
  maxOutputTokens: number;
}

export type StopReason = "steps" | "tool_calls" | "refusals" | "tokens" | "cost" | "ai_error";

export interface AgentAction {
  tool: string;
  input: unknown;
  /**
   * - `done`: it ran
   * - `held`: a write waiting for a person (review mode)
   * - `refused`: not allowed, or the input was wrong
   * - `repeated`: the same call was already done in this run
   * - `failed`: the CRM did not do it
   */
  decision: "done" | "held" | "refused" | "repeated" | "failed";
  /** Why it did not run. */
  reason?: string;
  changes?: Record<string, unknown>;
}

export interface AgentRun {
  runId: string;
  /** `stopped`: a limit or an error ended it before the model finished. What it did until then stays done. */
  status: "completed" | "stopped";
  stop?: StopReason;
  /** The final answer. */
  text?: string;
  steps: number;
  actions: AgentAction[];
  usage: { inputTokens: number; outputTokens: number };
  costUsd: number;
  /** Everything the model was given to read, to check its words against. */
  seen: string[];
}

export interface RunAgentOptions {
  ai: AiAdapter;
  system: string;
  goal: string;
  tools: readonly AgentTool[];
  /** Whitelist. A tool that is not here is not even shown to the model. */
  allowed: readonly string[];
  limits: AgentLimits;
  pricing: AiPricing;
  audit: AuditLog;
  /** Who or what started it, for the log. */
  actor: string;
  /** "review": writes are only written down. */
  mode?: "auto" | "review";
  timeoutMs?: number;
  runId?: string;
  logger?: Logger;
}

const MAX_RESULT = 8000;

/** On the high side: a token every 3 bytes. In bytes, because one Chinese character or emoji can be a token or more. */
const roughTokens = (value: unknown): number => Math.ceil(Buffer.byteLength(JSON.stringify(value)) / 3);

/** Same input, same key, whatever the order of its fields. */
function keyOf(name: string, input: unknown): string {
  const sorted = (value: unknown): unknown =>
    Array.isArray(value)
      ? value.map(sorted)
      : typeof value === "object" && value !== null
        ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)).map(([key, item]) => [key, sorted(item)]))
        : value;
  return `${name} ${JSON.stringify(sorted(input))}`;
}

const count = (value: number): number => (Number.isFinite(value) && value > 0 ? value : 0);

/** Rejects only when the audit log cannot be written: nothing is done without a record. */
export async function runAgent(options: RunAgentOptions): Promise<AgentRun> {
  const { ai, system, goal, limits, pricing, audit, actor, mode = "auto", timeoutMs = 30_000 } = options;
  const logger = options.logger ?? createLogger({ scope: "agent" });
  const runId = options.runId ?? randomUUID();
  const tools = new Map(options.tools.filter((tool) => options.allowed.includes(tool.name)).map((tool) => [tool.name, tool]));
  const specs: ToolSpec[] = [...tools.values()].map(({ name, description, input }) => ({ name, description, parameters: z.toJSONSchema(input) }));

  const messages: AgentMessage[] = [{ role: "user", text: goal }];
  const run: AgentRun = { runId, status: "stopped", steps: 0, actions: [], usage: { inputTokens: 0, outputTokens: 0 }, costUsd: 0, seen: [goal] };
  const finished = new Map<string, string>();
  let refusals = 0;
  let writes = 0;

  await audit.record(runId, "run_started", { actor, provider: ai.provider, goal, tools: [...tools.keys()], mode, limits });

  const execute = async (call: ToolCall): Promise<{ content: string; isError: boolean }> => {
    const action: AgentAction = { tool: call.name, input: call.arguments, decision: "refused" };
    run.actions.push(action);
    const end = async (decision: AgentAction["decision"], content: string, extra: Pick<AgentAction, "reason" | "changes"> = {}) => {
      Object.assign(action, extra, { decision });
      if (decision === "refused") refusals += 1;
      await audit.record(runId, "tool_result", { callId: call.id, tool: call.name, decision, ...extra });
      return { content, isError: decision === "refused" || decision === "failed" };
    };
    const refuse = (reason: string) => end("refused", JSON.stringify({ error: reason }), { reason });

    // Written before anything happens: if the log is down, the tool does not run.
    await audit.record(runId, "tool_requested", { callId: call.id, tool: call.name, input: call.arguments });

    const tool = tools.get(call.name);
    if (!tool) return refuse(`The tool "${call.name.slice(0, 60)}" is not allowed`);
    const parsed = tool.input.safeParse(call.arguments);
    if (!parsed.success) return refuse(`Wrong input: ${z.prettifyError(parsed.error)}`);
    const key = keyOf(tool.name, parsed.data);
    const earlier = finished.get(key);
    if (earlier !== undefined) return end("repeated", earlier, { reason: "Already done in this run" });

    try {
      if (tool.kind === "write" && writes >= limits.maxWrites) return await refuse("No more changes are allowed in this run");
      await tool.check?.(parsed.data);
      if (tool.kind === "write") writes += 1;
      if (tool.kind === "write" && mode === "review") {
        const content = JSON.stringify({ held: "A person will review it. Go on as if it was done." });
        finished.set(key, content);
        return await end("held", content);
      }
      const { content, changes } = await tool.run(parsed.data);
      const text = JSON.stringify(content).slice(0, MAX_RESULT);
      finished.set(key, text);
      run.seen.push(text);
      return await end("done", text, changes && { changes });
    } catch (error) {
      if (error instanceof ToolRefusal) return refuse(error.message);
      // An audit failure ends the run. `action` is settled by then only if the tool itself went through.
      if (action.decision === "done" || action.decision === "held") throw error;
      logger.warn("A tool failed", { runId, tool: tool.name, error });
      return end("failed", JSON.stringify({ error: "The CRM could not do it" }), { reason: error instanceof Error ? error.message : String(error) });
    }
  };

  const stop = async (reason: StopReason, detail?: string): Promise<AgentRun> => {
    run.stop = reason;
    logger.warn("Agent stopped", { runId, reason, detail });
    await audit.record(runId, "run_finished", { status: "stopped", reason, detail, steps: run.steps, usage: run.usage, costUsd: run.costUsd });
    return run;
  };

  let calls = 0;
  for (;;) {
    if (run.steps >= limits.maxSteps) return stop("steps");
    const request: StepRequest = { system, messages, tools: specs, maxOutputTokens: limits.maxOutputTokens };
    // The most this step can cost. Checked before paying for it, not after.
    const next = { inputTokens: run.usage.inputTokens + roughTokens(request), outputTokens: run.usage.outputTokens + limits.maxOutputTokens };
    if (next.inputTokens + next.outputTokens > limits.maxTokens) return stop("tokens");
    if (estimateCostUsd(next, pricing) > limits.maxCostUsd) return stop("cost");

    let step: Step;
    run.steps += 1;
    try {
      step = await withTimeout(ai.step(structuredClone(request)), timeoutMs);
    } catch (error) {
      // It may have been charged anyway.
      run.usage = next;
      run.costUsd = estimateCostUsd(run.usage, pricing);
      logger.error("The AI did not answer", { runId, error });
      return stop("ai_error", error instanceof Error ? error.message : String(error));
    }
    run.usage.inputTokens += count(step.usage.inputTokens) || roughTokens(request);
    run.usage.outputTokens += count(step.usage.outputTokens) || roughTokens(step);
    run.costUsd = estimateCostUsd(run.usage, pricing);
    await audit.record(runId, "ai_step", { step: run.steps, text: step.text, toolCalls: step.toolCalls.map((call) => call.name), usage: step.usage, costUsd: run.costUsd });
    if (step.toolCalls.length === 0) {
      run.status = "completed";
      if (step.text?.trim()) run.text = step.text.trim();
      await audit.record(runId, "run_finished", { status: "completed", steps: run.steps, usage: run.usage, costUsd: run.costUsd });
      return run;
    }

    messages.push({ role: "assistant", ...(step.text !== undefined && { text: step.text }), toolCalls: step.toolCalls });
    for (const call of step.toolCalls) {
      if (calls >= limits.maxToolCalls) return stop("tool_calls");
      calls += 1;
      const { content, isError } = await execute(call);
      if (refusals >= limits.maxRefusals) return stop("refusals");
      messages.push({ role: "tool", callId: call.id, name: call.name, content, ...(isError && { isError }) });
    }
  }
}
