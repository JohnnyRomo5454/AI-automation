import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  AuditLog,
  createLogger,
  defineTool,
  FileAuditStore,
  MemoryAuditStore,
  MockAi,
  runAgent,
  ToolRefusal,
  verifyAudit,
  type AgentLimits,
  type AiAdapter,
  type MockAgent,
  type RunAgentOptions,
  type StepRequest,
} from "../../../src/core/index.ts";

const silent = createLogger({ sink: () => undefined });
const LIMITS: AgentLimits = { maxSteps: 6, maxToolCalls: 10, maxWrites: 3, maxRefusals: 3, maxTokens: 100_000, maxCostUsd: 1, maxOutputTokens: 500 };
const PRICING = { inputPerMillion: 3, outputPerMillion: 15 };

type Call = { name: string; arguments: unknown };

/** An AI that asks for these calls, one list per step, and then finishes. */
const scripted = (...steps: Call[][]) => {
  const requests: StepRequest[] = [];
  const agent: MockAgent = (request) => {
    requests.push(request);
    const calls = steps[requests.length - 1];
    return calls ? { calls } : { text: "Finished" };
  };
  return { ai: new MockAi({ agent }), requests };
};

async function setup(ai: AiAdapter, options: Partial<RunAgentOptions> = {}) {
  const saved: string[] = [];
  const store = new MemoryAuditStore();
  const audit = new AuditLog({ store });
  const tools = [
    defineTool({ name: "read", description: "Reads", kind: "read", input: z.strictObject({ id: z.string() }), run: async ({ id }) => ({ content: { id, value: 7 } }) }),
    defineTool({
      name: "save",
      description: "Saves",
      kind: "write",
      input: z.strictObject({ text: z.string().max(20), tag: z.string().optional() }),
      check: ({ text }) => {
        if (text === "forbidden") throw new ToolRefusal("Not that one");
      },
      run: async ({ text }) => {
        if (text === "broken") throw new Error("CRM down, token=abc123456789");
        saved.push(text);
        return { content: { saved: true }, changes: { text } };
      },
    }),
    defineTool({ name: "erase", description: "Erases everything", kind: "write", input: z.strictObject({}), run: async () => ({ content: saved.splice(0) }) }),
  ];
  const run = await runAgent({
    ai,
    system: "Rules",
    goal: "Do it",
    tools,
    allowed: ["read", "save"],
    limits: LIMITS,
    pricing: PRICING,
    audit,
    actor: "test",
    logger: silent,
    ...options,
  });
  return { run, saved, audit, entries: await store.list() };
}

const save = (text: string): Call => ({ name: "save", arguments: { text } });
const read = (id = "a"): Call => ({ name: "read", arguments: { id } });

describe("runAgent", () => {
  it("runs the tools, gives the results back and ends with the answer", async () => {
    const { ai, requests } = scripted([read()], [save("one"), save("two")]);
    const { run, saved } = await setup(ai);
    expect(run).toMatchObject({ status: "completed", text: "Finished", steps: 3 });
    expect(run.actions.map((action) => action.decision)).toEqual(["done", "done", "done"]);
    expect(saved).toEqual(["one", "two"]);
    expect(run.seen).toContain('{"id":"a","value":7}');
    // Every call has its own result, in order.
    expect(requests[2]?.messages.slice(-3)).toMatchObject([
      { role: "assistant", toolCalls: [{ id: "call_2" }, { id: "call_3" }] },
      { role: "tool", callId: "call_2" },
      { role: "tool", callId: "call_3" },
    ]);
    expect(run.usage.inputTokens).toBe(ai.usage().byOperation.step.inputTokens);
    expect(run.costUsd).toBeCloseTo((run.usage.inputTokens * 3 + run.usage.outputTokens * 15) / 1e6);
  });

  it("does not show or run a tool that is not in the whitelist", async () => {
    const { ai, requests } = scripted([save("one")], [{ name: "erase", arguments: {} }]);
    const { run, saved } = await setup(ai);
    expect(requests[0]?.tools.map((tool) => tool.name)).toEqual(["read", "save"]);
    expect(requests[0]?.tools[1]?.parameters).toMatchObject({ type: "object", required: ["text"], additionalProperties: false });
    expect(run.actions[1]).toMatchObject({ tool: "erase", decision: "refused" });
    expect(saved).toEqual(["one"]);
  });

  it("refuses wrong input and broken rules, and tells the model why", async () => {
    const bad: unknown[] = [undefined, "text", { text: 5 }, { text: "x", extra: 1 }, { text: "forbidden" }];
    for (const input of bad) {
      const { ai, requests } = scripted([{ name: "save", arguments: input }]);
      const { run, saved } = await setup(ai);
      expect(run.actions[0]?.decision).toBe("refused");
      expect(saved).toEqual([]);
      expect(requests[1]?.messages.at(-1)).toMatchObject({ role: "tool", isError: true });
    }
  });

  it("does the same call only once, whatever the order of its fields", async () => {
    const { ai } = scripted(
      [{ name: "save", arguments: { text: "one", tag: "x" } }],
      [{ name: "save", arguments: { tag: "x", text: "one" } }],
    );
    const { run, saved } = await setup(ai);
    expect(saved).toEqual(["one"]);
    expect(run.actions[1]?.decision).toBe("repeated");
  });

  it("goes on when a tool fails, without telling the model the details", async () => {
    const { ai, requests } = scripted([save("broken")], [save("one")]);
    const { run, saved } = await setup(ai);
    expect(run.actions.map((action) => action.decision)).toEqual(["failed", "done"]);
    expect(JSON.stringify(requests)).not.toContain("CRM down");
    expect(saved).toEqual(["one"]);
  });

  it("only writes down the changes in review mode", async () => {
    const { ai } = scripted([read(), save("one"), save("forbidden")]);
    const { run, saved } = await setup(ai, { mode: "review" });
    expect(run.actions.map((action) => action.decision)).toEqual(["done", "held", "refused"]);
    expect(saved).toEqual([]);
  });

  it.each([
    ["steps", { maxSteps: 2 }, 2],
    ["tool_calls", { maxToolCalls: 3 }, 3],
    ["tokens", { maxTokens: 1000 }, undefined],
    ["cost", { maxCostUsd: 0.012 }, undefined],
  ] as const)("stops at the limit of %s", async (stop, limits, actions) => {
    const { ai } = scripted(...Array.from({ length: 50 }, (_, index) => [read(String(index))]));
    const { run } = await setup(ai, { limits: { ...LIMITS, maxSteps: 40, maxToolCalls: 40, ...limits } });
    expect(run).toMatchObject({ status: "stopped", stop });
    if (actions !== undefined) expect(run.actions).toHaveLength(actions);
    const { maxTokens, maxCostUsd } = { ...LIMITS, ...limits };
    expect(run.usage.inputTokens + run.usage.outputTokens).toBeLessThanOrEqual(maxTokens);
    expect(run.costUsd).toBeLessThanOrEqual(maxCostUsd);
  });

  it("does not even call the AI when one step does not fit in the budget", async () => {
    const { ai } = scripted();
    const { run } = await setup(ai, { limits: { ...LIMITS, maxCostUsd: 0.001 } });
    expect(run).toMatchObject({ stop: "cost", steps: 0, costUsd: 0 });
    expect(ai.usage().calls).toBe(0);
  });

  it("counts languages that use more tokens per letter", async () => {
    const { ai } = scripted();
    const { run } = await setup(ai, { goal: "屋顶漏水".repeat(1500), limits: { ...LIMITS, maxTokens: 6000 } });
    expect(run).toMatchObject({ stop: "tokens", steps: 0 });
  });

  it("limits changes, and stops after several refusals", async () => {
    const many = scripted([save("1"), save("2"), save("3"), save("4")]);
    const writes = await setup(many.ai);
    expect(writes.saved).toEqual(["1", "2", "3"]);
    expect(writes.run.actions[3]?.decision).toBe("refused");

    const stubborn = scripted(...Array.from({ length: 5 }, () => [{ name: "erase", arguments: {} }]));
    const { run } = await setup(stubborn.ai);
    expect(run).toMatchObject({ stop: "refusals", steps: 3 });
  });

  it("stops when the AI fails or is slow, and counts it as spent", async () => {
    const failing: AiAdapter = Object.assign(new MockAi(), { step: () => Promise.reject(new Error("503")) });
    const slow: AiAdapter = Object.assign(new MockAi(), { step: () => new Promise(() => undefined) });
    for (const ai of [failing, slow]) {
      const { run } = await setup(ai, { timeoutMs: 20 });
      expect(run).toMatchObject({ status: "stopped", stop: "ai_error" });
      expect(run.costUsd).toBeGreaterThan(0);
    }
  });

  it("uses its own count when the provider reports no usage", async () => {
    const ai: AiAdapter = Object.assign(new MockAi(), { step: async () => ({ text: "Hi", toolCalls: [], usage: { inputTokens: NaN, outputTokens: 0 } }) });
    const { run } = await setup(ai);
    expect(run.usage.inputTokens).toBeGreaterThan(0);
    expect(run.usage.outputTokens).toBeGreaterThan(0);
  });
});

describe("audit log", () => {
  it("has every step, before and after each tool, without secrets", async () => {
    const { ai } = scripted([save("one"), save("broken")]);
    const { entries } = await setup(ai);
    expect(entries.map((entry) => entry.event)).toEqual([
      "run_started", "ai_step", "tool_requested", "tool_result", "tool_requested", "tool_result", "ai_step", "run_finished",
    ]);
    expect(entries[3]?.data).toMatchObject({ tool: "save", decision: "done", changes: { text: "one" } });
    expect(entries[5]?.data).toMatchObject({ decision: "failed" });
    expect(JSON.stringify(entries)).not.toContain("abc123456789");
    expect(verifyAudit(entries)).toEqual({ ok: true });
  });

  it("does nothing when it cannot be written", async () => {
    const { ai } = scripted([save("one")]);
    const store = new MemoryAuditStore();
    const append = store.append.bind(store);
    store.append = (entry) => (entry.event === "tool_requested" ? Promise.reject(new Error("disk full")) : append(entry));
    const saved: string[] = [];
    const tool = defineTool({ name: "save", description: "", kind: "write", input: z.strictObject({ text: z.string() }), run: async ({ text }) => ({ content: saved.push(text) }) });
    await expect(setup(ai, { audit: new AuditLog({ store }), tools: [tool] })).rejects.toThrow("disk full");
    expect(saved).toEqual([]);
  });

  it("notices a changed, removed or added entry", async () => {
    const { ai } = scripted([save("one")]);
    const { entries } = await setup(ai);
    const changed = structuredClone(entries);
    changed[3]!.data.decision = "refused";
    expect(verifyAudit(changed)).toEqual({ ok: false, brokenAt: 4 });
    expect(verifyAudit(entries.toSpliced(2, 1))).toEqual({ ok: false, brokenAt: 3 });
    expect(verifyAudit(entries.toSpliced(2, 0, entries[1]!))).toEqual({ ok: false, brokenAt: 3 });
  });

  it("keeps the chain in a file across restarts, even after half a line", async () => {
    const path = join(await mkdtemp(join(tmpdir(), "audit-")), "logs", "agent.jsonl");
    const log = () => new AuditLog({ store: new FileAuditStore(path) });
    const first = log();
    await Promise.all([first.record("r1", "run_started", { a: 1 }), first.record("r1", "run_finished", { b: undefined })]);
    await log().record("r2", "run_started", {});
    expect(await log().verify()).toEqual({ ok: true });
    expect(await log().entries("r2")).toHaveLength(1);

    await writeFile(path, `${await readFile(path, "utf8")}{"seq":4,"at`);
    await log().record("r3", "run_started", {});
    expect(await log().entries("r3")).toHaveLength(1);
    expect(await log().verify()).toEqual({ ok: false, brokenAt: 4 });
  });
});
