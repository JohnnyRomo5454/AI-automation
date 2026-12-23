import { describe, expect, it } from "vitest";
import flow from "./cold-reactivation.json" with { type: "json" };
import { before } from "../../../tests/helpers/n8n.ts";

type Item = { json: Record<string, unknown> };

const names = flow.nodes.map((node) => node.name);

/** Runs the Code nodes with the few n8n variables they use. */
function runner() {
  const staticData = {};
  return (name: string, items: Item[] = []): Item[] => {
    const code = flow.nodes.find((node) => node.name === name)?.parameters.jsCode;
    if (code === undefined) throw new Error(`No Code node called ${name}`);
    // eslint-disable-next-line @typescript-eslint/no-implied-eval
    const execute = new Function("$", "$input", "$getWorkflowStaticData", code) as (...args: unknown[]) => Item[];
    return execute(before(items), { all: () => items }, () => staticData);
  };
}

const messages = (run: ReturnType<typeof runner>) =>
  ["Choose cold leads", "Write the message (demo AI)", "Check the draft"].reduce((items, node) => run(node, items), run("Leads (demo CRM)"));

describe("n8n flow", () => {
  it("connects nodes that exist, and none is left alone", () => {
    const reached = Object.values(flow.connections).flatMap((outputs) => Object.values(outputs).flat(2).map((link) => link.node));
    const connected = [...Object.keys(flow.connections), ...reached];
    expect(connected.filter((name) => !names.includes(name))).toEqual([]);
    const working = flow.nodes.filter((node) => !node.type.endsWith(".stickyNote")).map((node) => node.name);
    expect(working.filter((name) => !connected.includes(name))).toEqual([]);
    expect(new Set(names).size).toBe(names.length);
  });

  it("writes once to the cold ones, never to who opted out", () => {
    const run = runner();
    const first = messages(run);
    expect(first.map((item) => item.json.id)).toEqual(["l1", "l2"]);
    expect(first[0]?.json.body).toContain("go over options");
    expect(first[0]?.json.body).toContain("Reply STOP");
    expect(messages(run)).toEqual([]);
  });

  it("replaces a draft that offers a discount", () => {
    const [item] = runner()("Check the draft", [{ json: { language: "en", service: "gutters", body: "20% discount today" } }]);
    expect(item?.json.body).toContain("Hi, are you still interested in gutters?");
  });
});
