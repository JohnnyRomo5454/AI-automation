import { describe, expect, it } from "vitest";
import flow from "./deal-to-invoice.json" with { type: "json" };
import { before } from "../../../tests/helpers/n8n.ts";

type Item = { json: Record<string, unknown>; binary?: { data: { data: string; fileName: string } } };

const names = flow.nodes.map((node) => node.name);

/** Runs the Code nodes with the few n8n variables they use. */
function runner() {
  const staticData = {};
  const run = (name: string, items: Item[] = []): Item[] => {
    const code = flow.nodes.find((node) => node.name === name)?.parameters.jsCode;
    if (code === undefined) throw new Error(`No Code node called ${name}`);
    // eslint-disable-next-line @typescript-eslint/no-implied-eval
    const execute = new Function("$", "$input", "$getWorkflowStaticData", code) as (...args: unknown[]) => Item[];
    return execute(before(items), { all: () => items }, () => staticData);
  };
  const invoice = (items: Item[]) =>
    run("Make the PDF", run("Write the email (demo AI)", run("Number and totals (demo CRM)", items)));
  return { run, invoice };
}

const deal = (changes: Record<string, unknown> = {}): Item => ({
  json: { dealId: "d1", stage: "won", title: "Roof", amount: 8600, currency: "USD", firstName: "Laura", lastName: "Smith", scope: "New roof.", ...changes },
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

  it("numbers the sample deals and adds the tax", () => {
    const t = runner();
    const results = t.invoice(t.run("Sample deals (demo)"));
    expect(results.map((item) => [item.json.number, item.json.total])).toEqual([
      ["INV-1001", "9,309.50 USD"],
      ["INV-1002", "692.80 USD"],
    ]);
    expect(results[0]?.json.body).toContain("invoice INV-1001 for 9,309.50 USD");
  });

  it("writes a well formed PDF", () => {
    const [item] = runner().invoice([deal({ title: "Azotea (señal) \\ 中" })]);
    const pdf = Buffer.from(item?.binary?.data.data ?? "", "base64").toString("latin1");
    expect(item?.binary?.data.fileName).toBe("INV-1001.pdf");
    expect(pdf).toMatch(/^%PDF-1\.4\n[\s\S]*%%EOF\n$/);
    expect(pdf).toContain("(Azotea \\(señal\\) \\\\  ) Tj");
    // Every offset of the table points at its object.
    const offsets = [...pdf.matchAll(/^(\d{10}) 00000 n $/gm)].map((match) => Number(match[1]));
    expect(offsets.map((at) => pdf.slice(at, at + 7))).toEqual(["1 0 obj", "2 0 obj", "3 0 obj", "4 0 obj", "5 0 obj"]);
    expect(pdf.slice(Number(pdf.match(/startxref\n(\d+)/)?.[1]))).toMatch(/^xref/);
  });

  it("makes one invoice per deal, and none without an amount", () => {
    const t = runner();
    expect(t.invoice([deal(), deal()])).toHaveLength(1);
    expect(t.invoice([deal(), deal({ dealId: "d2", amount: 0 })])).toEqual([]);
    expect(t.invoice([deal({ dealId: "d3" })])[0]?.json.number).toBe("INV-1002");
  });
});
