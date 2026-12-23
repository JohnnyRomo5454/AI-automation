import { describe, expect, it } from "vitest";
import flow from "./instant-reply.json" with { type: "json" };
import { before } from "../../../tests/helpers/n8n.ts";

type Item = { json: Record<string, unknown> };

const names = flow.nodes.map((node) => node.name);

/** Runs the Code nodes in order, with the few n8n variables they use and a fixed clock. */
function runner(now: string) {
  const staticData = {};
  class FixedDate extends Date {
    constructor(value: string | number = now) {
      super(value);
    }
  }
  const run = (name: string, items: Item[]): Item[] => {
    const code = flow.nodes.find((node) => node.name === name)?.parameters.jsCode;
    if (code === undefined) throw new Error(`No Code node called ${name}`);
    // eslint-disable-next-line @typescript-eslint/no-implied-eval
    const execute = new Function("$", "$input", "$getWorkflowStaticData", "Date", code) as (...args: unknown[]) => Item[];
    return execute(before(items), { all: () => items }, () => staticData, FixedDate);
  };
  return (body: unknown): Record<string, unknown> => {
    let items = run("Check rules (demo CRM)", [{ json: { body } }]);
    if (!items[0]?.json.send) return items[0]?.json ?? {};
    items = run("Write the reply (demo AI)", items);
    items = run(items[0]?.json.channel === "whatsapp" ? "Send WhatsApp (demo)" : "Send email (demo)", items);
    return run("Log note (demo CRM)", items)[0]?.json ?? {};
  };
}

const MONDAY = "2026-01-05T16:00:00Z";
const laura = { leadId: "lead_1", source: "web_form", firstName: "Laura", email: "laura@example.test", service: "Roof repair" };

describe("n8n flow", () => {
  it("connects nodes that exist, and none is left alone", () => {
    const reached = Object.values(flow.connections).flatMap((outputs) => Object.values(outputs).flat(2).map((link) => link.node));
    const connected = [...Object.keys(flow.connections), ...reached];
    expect(connected.filter((name) => !names.includes(name))).toEqual([]);
    const working = flow.nodes.filter((node) => !node.type.endsWith(".stickyNote")).map((node) => node.name);
    expect(working.filter((name) => !connected.includes(name))).toEqual([]);
    expect(new Set(names).size).toBe(names.length);
  });

  it("answers once, by email, with the AI step", () => {
    const send = runner(MONDAY);
    expect(send(laura)).toMatchObject({ send: true, channel: "email", writtenBy: "ai", afterHours: false, seconds: 0 });
    expect(send(laura)).toMatchObject({ send: false, reason: "already_replied" });
  });

  it("starts WhatsApp with a template, in Spanish and out of hours", () => {
    const send = runner("2026-01-10T16:00:00Z");
    const result = send({ source: "web_form", phone: "+525555550102", message: "Hola, quiero un techo" });
    expect(result).toMatchObject({
      channel: "whatsapp",
      writtenBy: "whatsapp_template",
      templateName: "lead_reply_after_hours_es",
    });
  });

  it("does not repeat links and respects do-not-contact and opt-in", () => {
    const send = runner(MONDAY);
    expect(send({ ...laura, firstName: "www.evil.test", service: "go to http://x.test" }).body).not.toMatch(/evil|http/);
    expect(send({ ...laura, leadId: "2", doNotContact: true })).toMatchObject({ reason: "do_not_contact" });
    expect(send({ leadId: "3", phone: "+15125550101", source: "import" })).toMatchObject({ reason: "no_channel" });
  });
});
