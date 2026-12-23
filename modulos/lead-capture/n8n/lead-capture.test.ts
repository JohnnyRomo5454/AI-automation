import { describe, expect, it } from "vitest";
import facebookLead from "../fixtures/facebook-lead.json" with { type: "json" };
import flow from "./lead-capture.json" with { type: "json" };
import { before } from "../../../tests/helpers/n8n.ts";

type Item = { json: Record<string, unknown> };

const names = flow.nodes.map((node) => node.name);

/** Runs the Code nodes in order, with the few n8n variables they use. */
function runner() {
  const staticData = {};
  const run = (name: string, items: Item[]): Item[] => {
    const code = flow.nodes.find((node) => node.name === name)?.parameters.jsCode;
    if (code === undefined) throw new Error(`No Code node called ${name}`);
    // eslint-disable-next-line @typescript-eslint/no-implied-eval
    const execute = new Function("$", "$input", "$getWorkflowStaticData", code) as (...args: unknown[]) => Item[];
    return execute(before(items), { all: () => items }, () => staticData);
  };
  return (body: unknown): Record<string, unknown> => {
    let items = run("Normalize lead", [{ json: { body } }]);
    if (!items[0]?.json.valid) return { status: "rejected" };
    items = run("Score with AI (demo AI)", run("Save without duplicates (demo CRM)", items));
    if (items[0]?.json.score === "hot") items = run("Create urgent task (demo CRM)", items);
    return items[0]?.json ?? {};
  };
}

describe("n8n flow", () => {
  it("connects nodes that exist, and none is left alone", () => {
    const reached = Object.values(flow.connections).flatMap((outputs) => Object.values(outputs).flat(2).map((link) => link.node));
    const connected = [...Object.keys(flow.connections), ...reached];
    expect(connected.filter((name) => !names.includes(name))).toEqual([]);
    const working = flow.nodes.filter((node) => !node.type.endsWith(".stickyNote")).map((node) => node.name);
    expect(working.filter((name) => !connected.includes(name))).toEqual([]);
    expect(new Set(names).size).toBe(names.length);
  });

  it("behaves like the module", () => {
    const send = runner();
    const hot = send({ name: "Laura Smith", email: "LAURA@example.test", phone: "(512) 555-0101", message: "Urgent!" });
    expect(hot).toMatchObject({
      status: "created",
      score: "hot",
      phone: "+15125550101",
      task: { priority: "urgent", assignee: "Ana Torres" },
    });
    expect(send(facebookLead)).toMatchObject({
      status: "created",
      source: "facebook_lead_ads",
      score: "warm",
      contact: { owner: "Ben Carter" },
    });
    expect(send(facebookLead)).toMatchObject({ status: "repeated" });
    expect(send({ phone: "512.555.0101", message: "No rush" })).toMatchObject({
      status: "updated",
      score: "cold",
      contact: { id: "contact_1", owner: "Ana Torres", score: "hot" },
    });
    expect(send({ name: "Nobody" })).toEqual({ status: "rejected" });
  });
});
