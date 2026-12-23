import { describe, expect, it } from "vitest";
import flow from "./google-reviews.json" with { type: "json" };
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

const requests = (run: ReturnType<typeof runner>) => run("Write the request", run("Choose who to ask", run("Finished jobs (demo CRM)")));

describe("n8n flow", () => {
  it("connects nodes that exist, and none is left alone", () => {
    const reached = Object.values(flow.connections).flatMap((outputs) => Object.values(outputs).flat(2).map((link) => link.node));
    const connected = [...Object.keys(flow.connections), ...reached];
    expect(connected.filter((name) => !names.includes(name))).toEqual([]);
    const working = flow.nodes.filter((node) => !node.type.endsWith(".stickyNote")).map((node) => node.name);
    expect(working.filter((name) => !connected.includes(name))).toEqual([]);
    expect(new Set(names).size).toBe(names.length);
  });

  it("asks each customer once, with the link, never who opted out", () => {
    const run = runner();
    const first = requests(run);
    expect(first.map((item) => item.json.id)).toEqual(["j1", "j2"]);
    expect(first[1]?.json.body).toContain("https://reviews.acme-roofing.test/write");
    expect(first[1]?.json.body).toContain("BAJA");
    expect(requests(run)).toEqual([]);
  });
});
