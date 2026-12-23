import { describe, expect, it } from "vitest";
import flow from "./collections.json" with { type: "json" };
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
  const remind = (items: Item[]) =>
    run("Check the draft", run("Write the reminder (demo AI)", run("Choose the reminder", items))).map((item) => item.json);
  return { run, remind };
}

const invoice = (changes: Record<string, unknown> = {}): Item => ({
  json: { number: "INV-1", name: "Laura", language: "en", balance: 100, currency: "USD", dueDate: "2026-01-12", ...changes },
});

describe("n8n flow", () => {
  it("connects nodes that exist, and none is left alone", () => {
    const reached = Object.values(flow.connections).flatMap((outputs) => Object.values(outputs).flat(2).map((link) => link.node));
    const connected = [...Object.keys(flow.connections), ...reached];
    expect(connected.filter((name) => !names.includes(name))).toEqual([]);
    const working = flow.nodes.filter((node) => !node.type.endsWith(".stickyNote")).map((node) => node.name);
    expect(working.filter((name) => !connected.includes(name))).toEqual([]);
    expect(new Set(names).size).toBe(names.length);
  });

  it("picks the reminder by age, holds the final one and skips paid invoices", () => {
    const t = runner();
    const results = t.remind(t.run("Open invoices (demo CRM)"));
    expect(results.map((item) => [item.number, item.reminder, item.action])).toEqual([
      ["INV-1001", "before", "send"],
      ["INV-1002", "week", "send"],
      ["INV-1003", "final", "review"],
    ]);
    expect(results[0]?.body).toContain("9,309.50 USD");
  });

  it("sends each step once, and nothing for very old invoices", () => {
    const t = runner();
    expect(t.remind([invoice()])).toMatchObject([{ reminder: "due" }]);
    expect(t.remind([invoice()])).toEqual([]);
    expect(t.remind([invoice({ number: "INV-2", dueDate: "2025-10-01" })])).toEqual([]);
  });

  it("replaces a draft that threatens or changes the amount", () => {
    const t = runner();
    for (const body of ["Invoice INV-1: 100.00 USD or our lawyer calls.", "Invoice INV-1: 90.00 USD."]) {
      const [item] = t.run("Check the draft", [invoice({ amount: "100.00 USD", body, reminder: "due" })]);
      expect(item?.json.body).toContain("Invoice INV-1: 100.00 USD, 2026-01-12.");
    }
  });
});
