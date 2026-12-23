import { describe, expect, it } from "vitest";
import flow from "./crm-cleanup.json" with { type: "json" };
import { before } from "../../../tests/helpers/n8n.ts";

type Item = { json: Record<string, unknown> };

const names = flow.nodes.map((node) => node.name);

function run(name: string, items: Item[] = []): Item[] {
  const code = flow.nodes.find((node) => node.name === name)?.parameters.jsCode;
  if (code === undefined) throw new Error(`No Code node called ${name}`);
  // eslint-disable-next-line @typescript-eslint/no-implied-eval
  return (new Function("$", "$input", code) as (before: unknown, input: unknown) => Item[])(before(items), { all: () => items });
}

const report = () => ["Normalize", "Find duplicates", "Suggest (demo AI)", "Dry run report"].reduce((items, node) => run(node, items), run("Contacts (demo CRM)"));

describe("n8n flow", () => {
  it("connects nodes that exist, and none is left alone", () => {
    const reached = Object.values(flow.connections).flatMap((outputs) => Object.values(outputs).flat(2).map((link) => link.node));
    const connected = [...Object.keys(flow.connections), ...reached];
    expect(connected.filter((name) => !names.includes(name))).toEqual([]);
    const working = flow.nodes.filter((node) => !node.type.endsWith(".stickyNote")).map((node) => node.name);
    expect(working.filter((name) => !connected.includes(name))).toEqual([]);
    expect(new Set(names).size).toBe(names.length);
  });

  it("reports fixes, a duplicate and a suggestion, and is not approved by default", () => {
    const rows = report().map((item) => item.json);
    expect(rows.every((row) => row.approved === "no")).toBe(true);
    expect(rows.find((row) => row.id === "c1")?.report).toContain("phone: (512) 555-0101 → +15125550101");
    expect(rows.find((row) => row.id === "c2")?.report).toContain("duplicate of c1");
    expect(rows.find((row) => row.id === "c3")?.report).toContain("company: Blue Peak");
    expect(run("Report only", report()).every((item) => item.json.saved === false)).toBe(true);
  });
});
