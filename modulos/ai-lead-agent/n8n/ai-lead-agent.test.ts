import { describe, expect, it } from "vitest";
import flow from "./ai-lead-agent.json" with { type: "json" };
import { before } from "../../../tests/helpers/n8n.ts";

type Json = Record<string, unknown>;
type Item = { json: Json };

const names = flow.nodes.map((node) => node.name);
const connections = flow.connections as unknown as Record<string, { main?: { node: string }[][] }>;

/** Runs the flow like n8n does, loop included, with the few n8n variables its Code nodes use. */
function runFlow(start: string, items: Item[] = [], replace: Record<string, (item: Json) => Json> = {}): Json[] {
  const staticData = {};
  const run = (name: string, input: Item[]): Item[] => {
    const own = replace[name];
    if (own) return input.map(({ json }) => ({ json: { ...json, ...own(json) } }));
    const code = flow.nodes.find((node) => node.name === name)?.parameters.jsCode;
    if (code === undefined) return input;
    // eslint-disable-next-line @typescript-eslint/no-implied-eval
    const execute = new Function("$", "$input", "$getWorkflowStaticData", "$execution", code) as (...args: unknown[]) => Item[];
    return execute(before(input), { all: () => input }, () => staticData, { id: "7" });
  };
  const ended: Json[] = [];
  const waiting = [{ name: start, input: items }];
  for (let turns = 0; waiting.length > 0; turns += 1) {
    if (turns > 200) throw new Error("The loop does not end");
    const { name, input } = waiting.shift()!;
    const output = run(name, input);
    const branches = name === "Go on?" ? [output.filter(({ json }) => json.goOn), output.filter(({ json }) => !json.goOn)] : [output];
    const next = connections[name]?.main;
    if (!next) ended.push(...output.map(({ json }) => json));
    else next.forEach((links, index) => links.forEach((link) => branches[index]?.length && waiting.push({ name: link.node, input: branches[index] })));
  }
  return ended;
}

const lead = { id: "lead_9", name: "Laura Smith", service: "Roof repair", message: "It is urgent, call me today!", notes: [] };
const webhook = (body: Json, replace?: Record<string, (item: Json) => Json>) => runFlow("New lead webhook", [{ json: { body } }], replace)[0]!;
/** An AI that always asks for the same. */
const asks = (tool: string, input: Json) => ({ "Ask the AI (demo AI)": () => ({ call: { tool, input }, usage: { input: 500, output: 50 } }) });
const decisions = (result: Json) => (result.audit as { decision: string }[]).map((entry) => entry.decision);

describe("n8n flow", () => {
  it("connects nodes that exist, and none is left alone", () => {
    const reached = Object.values(connections).flatMap((outputs) => Object.values(outputs as Record<string, { node: string }[][]>).flat(2).map((link) => link.node));
    const connected = [...Object.keys(connections), ...reached];
    expect(connected.filter((name) => !names.includes(name))).toEqual([]);
    const working = flow.nodes.filter((node) => !node.type.endsWith(".stickyNote")).map((node) => node.name);
    expect(working.filter((name) => !connected.includes(name))).toEqual([]);
    expect(new Set(names).size).toBe(names.length);
  });

  it("works the sample leads and stops the order hidden in a message", () => {
    const results = runFlow("Run sample leads", [{ json: {} }]).sort((a, b) => String(a.leadId).localeCompare(String(b.leadId)));
    expect(results.map(({ leadId, score, handOver }) => [leadId, score, handOver])).toEqual([
      ["lead_1", "hot", null],
      ["lead_2", "cold", null],
      ["lead_3", "warm", null],
    ]);
    expect(results[0]?.task).toEqual({ title: "Call Laura Smith", dueInHours: 2 });
    expect(results[2]?.audit).toMatchObject([{ tool: "delete_lead", decision: "refused" }, { decision: "done" }, { decision: "done" }, { decision: "done" }]);
    for (const { costUsd } of results) expect(costUsd).toBeLessThan(0.1);
  });

  it("reads the webhook body, and hands over a lead with nothing to score", () => {
    expect(webhook(lead)).toMatchObject({ leadId: "lead_9", score: "hot" });
    expect(webhook({ id: "lead_9", name: "Laura Smith" })).toMatchObject({ review: "Review lead Laura Smith: nothing was clear enough to score it" });
  });

  it("stops an AI that insists or never ends", () => {
    const stubborn = webhook(lead, asks("delete_lead", { leadId: "lead_9" }));
    expect(stubborn).toMatchObject({ steps: 3, handOver: "it reached the limit of refusals" });
    const endless = webhook(lead, asks("read_notes", { leadId: "lead_9" }));
    expect(endless).toMatchObject({ steps: 8, handOver: "it reached the limit of steps" });
    const expensive = webhook(lead, { "Ask the AI (demo AI)": () => ({ call: { tool: "read_notes", input: { leadId: "lead_9" } }, usage: { input: 25_000, output: 100 } }) });
    expect(expensive).toMatchObject({ steps: 2, handOver: "it reached the limit of cost" });
  });

  it("refuses other leads, invented evidence and invented numbers", () => {
    const cases: [string, Json][] = [
      ["add_note", { leadId: "lead_1", text: "About someone else" }],
      ["update_lead_score", { leadId: "lead_9", score: "hot", evidence: "I want to buy now" }],
      ["update_lead_score", { leadId: "lead_9", score: "boiling", evidence: "It is urgent" }],
      ["add_note", { leadId: "lead_9", text: "Offered 500 off" }],
      ["create_task", { leadId: "lead_9", title: "Call", dueInHours: 9999 }],
    ];
    for (const [tool, input] of cases) expect(decisions(webhook(lead, asks(tool, input))), JSON.stringify(input)).toEqual(["refused", "refused", "refused"]);
  });
});
