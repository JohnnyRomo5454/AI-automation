import { describe, expect, it } from "vitest";
import flow from "./payment-verification.json" with { type: "json" };
import { before } from "../../../tests/helpers/n8n.ts";

type Item = { json: Record<string, unknown> };

const names = flow.nodes.map((node) => node.name);
const NOW = "2026-01-12T16:00:00Z";

/** Runs the Code nodes with the few n8n variables they use, on a fixed day. */
function runner() {
  const staticData = {};
  const run = (name: string, items: Item[] = []): Item[] => {
    const code = flow.nodes.find((node) => node.name === name)?.parameters.jsCode;
    if (code === undefined) throw new Error(`No Code node called ${name}`);
    class FixedDate extends Date {
      constructor(value: string | number = NOW) {
        super(value);
      }
      static override now(): number {
        return Date.parse(NOW);
      }
    }
    // eslint-disable-next-line @typescript-eslint/no-implied-eval
    const execute = new Function("$", "$input", "$getWorkflowStaticData", "Date", code) as (...args: unknown[]) => Item[];
    return execute(before(items), { all: () => items }, () => staticData, FixedDate);
  };
  const check = (items: Item[]) => run("Apply the rules", run("Read the receipt (demo AI)", items)).map((item) => item.json);
  return { run, check };
}

const receipt = (changes: Record<string, string> = {}, invoice = "INV-1001"): Item => {
  const values = { Amount: "$1,250.00", Date: "2026-01-11", Reference: "DNB-558201", Sender: "Laura Smith", Beneficiary: "Acme Roofing LLC", ...changes };
  return { json: { body: { invoice, text: Object.entries(values).map(([name, value]) => `${name}: ${value}`).join("\n") } } };
};

describe("n8n flow", () => {
  it("connects nodes that exist, and none is left alone", () => {
    const reached = Object.values(flow.connections).flatMap((outputs) => Object.values(outputs).flat(2).map((link) => link.node));
    const connected = [...Object.keys(flow.connections), ...reached];
    expect(connected.filter((name) => !names.includes(name))).toEqual([]);
    const working = flow.nodes.filter((node) => !node.type.endsWith(".stickyNote")).map((node) => node.name);
    expect(working.filter((name) => !connected.includes(name))).toEqual([]);
    expect(new Set(names).size).toBe(names.length);
  });

  it("approves, reviews and rejects the sample receipts", () => {
    const t = runner();
    const results = t.check(t.run("Sample receipts (demo)"));
    expect(results.map((item) => [item.invoice, item.decision, item.suspicious])).toEqual([
      ["INV-1001", "approved", false],
      ["INV-1002", "review", false],
      ["INV-1003", "rejected", true],
    ]);
  });

  it.each([
    [{ Beneficiary: "Quick Pay Services" }, "rejected"],
    [{ Date: "2026-02-01" }, "rejected"],
    [{ Amount: "$1,200.00" }, "review"],
    [{ Sender: "John Smith" }, "review"],
    [{ Reference: "" }, "review"],
    [{ Currency: "MXN" }, "review"],
    [{ Amount: "€1,250.00" }, "review"],
    [{ Currency: "USD" }, "approved"],
  ])("decides on a webhook receipt with %o", (changes, decision) => {
    expect(runner().check([receipt(changes)])[0]).toMatchObject({ decision });
  });

  it("does not approve the same receipt twice", () => {
    const t = runner();
    expect(t.check([receipt()])[0]).toMatchObject({ decision: "approved" });
    expect(t.check([receipt()])[0]).toMatchObject({ decision: "rejected", suspicious: false });
  });
});
