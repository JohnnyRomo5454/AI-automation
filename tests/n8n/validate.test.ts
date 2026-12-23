import { describe, expect, it } from "vitest";
import { validateWorkflow } from "../../scripts/lib/n8n.ts";

interface Flow {
  name: string;
  active: boolean;
  nodes: Record<string, unknown>[];
  connections: Record<string, unknown>;
  pinData?: Record<string, unknown>;
}

const node = (name: string, type: string, typeVersion: number, parameters: Record<string, unknown> = {}) => ({ id: name, name, type, typeVersion, position: [0, 0], parameters });
const link = (to: string) => ({ main: [[{ node: to, type: "main", index: 0 }]] });

const good = (): Flow => ({
  name: "Demo",
  active: false,
  nodes: [node("Start", "n8n-nodes-base.manualTrigger", 1), node("Step", "n8n-nodes-base.code", 2, { jsCode: "return $input.all();" })],
  connections: { Start: link("Step") },
});

const problemsOf = (change: (flow: Flow) => void): string => {
  const flow = good();
  change(flow);
  return validateWorkflow(JSON.stringify(flow)).join("\n");
};

describe("validateWorkflow", () => {
  it("passes a small sound flow", () => {
    expect(validateWorkflow(JSON.stringify(good()))).toEqual([]);
  });

  it("rejects what is not a workflow", () => {
    expect(validateWorkflow("{ nope")[0]).toContain("not valid JSON");
    expect(validateWorkflow("[]")[0]).toContain("not an n8n workflow");
    expect(problemsOf((flow) => void flow.nodes.push({ name: "Half" }))).toContain('"Half" has no id');
  });

  it.each([
    ["a connection to nowhere", (flow: Flow) => void (flow.connections = { Start: link("Ghost") }), 'connects to "Ghost"'],
    ["a node left alone", (flow: Flow) => void flow.nodes.push(node("Alone", "n8n-nodes-base.noOp", 1)), "would never run"],
    ["no trigger", (flow: Flow) => void flow.nodes.shift(), "no trigger"],
    ["two nodes with one name", (flow: Flow) => void flow.nodes.push(node("Step", "n8n-nodes-base.noOp", 1)), "same name"],
    ["code that does not parse", (flow: Flow) => void (flow.nodes[1]!.parameters = { jsCode: "return [" }), "does not parse"],
    ["a reference to a missing node", (flow: Flow) => void (flow.nodes[1]!.parameters = { jsCode: "return $('Gone').all();" }), 'reads "Gone"'],
    ["an unchecked version", (flow: Flow) => void (flow.nodes[1]!.typeVersion = 99), "uses version 99"],
    ["an unknown node type", (flow: Flow) => void (flow.nodes[1]!.type = "n8n-nodes-base.mystery"), "not checked"],
    ["saved credentials", (flow: Flow) => void (flow.nodes[1]!.credentials = { x: { id: "1" } }), "credentials"],
    ["an active flow", (flow: Flow) => void (flow.active = true), '"active" must be false'],
    ["pinned data", (flow: Flow) => void (flow.pinData = { Step: [] as unknown[] }), "pinned data"],
    ["a switched on AI node", (flow: Flow) => void flow.nodes.push(node("Model", "@n8n/n8n-nodes-langchain.lmChatAnthropic", 1.5)), "must be switched off"],
  ])("catches %s", (_, change, expected) => {
    expect(problemsOf(change)).toContain(expected);
  });

  it.each([
    ["sk-ant-" + "a".repeat(24), "Anthropic or OpenAI key"],
    ["AIza" + "b".repeat(35), "Google API key"],
    ["Bearer " + "c".repeat(30), "bearer token"],
    ["owner@real-company.com", "must end in .test"],
  ])("catches a pasted secret or real address", (value, expected) => {
    expect(problemsOf((flow) => void (flow.nodes[1]!.parameters = { jsCode: `return [{ json: { value: '${value}' } }];` }))).toContain(expected);
  });
});
