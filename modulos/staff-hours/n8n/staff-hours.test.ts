import { describe, expect, it } from "vitest";
import flow from "./staff-hours.json" with { type: "json" };
import { before } from "../../../tests/helpers/n8n.ts";

type Item = { json: Record<string, unknown> };

const names = flow.nodes.map((node) => node.name);
const NOW = "2026-01-16T23:00:00Z";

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
  const receive = (items: Item[]) => run("Save or confirm (demo CRM)", run("Read the message (demo AI)", items)).map((item) => item.json);
  const say = (text: string, from = "+15125550141") => receive([{ json: { body: { from, text } } }]);
  return { run, receive, say };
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

  it("asks, saves on yes and pays only what was confirmed", () => {
    const t = runner();
    const replies = t.receive(t.run("Sample messages (demo)"));
    expect(replies.map((item) => item.reply)).toEqual([
      "Entendí: 8 h · 2026-01-16 · Main St. Responde SÍ para guardarlo, o NO.",
      "Guardado. Gracias.",
      "I understood: 10 h · 2026-01-16 · Oak Avenue. Reply YES to save it, or NO.",
      "Saved. Thank you.",
      "Which project? Send it again naming it.",
    ]);
    t.say("5h Main St");
    expect(t.run("Pay of the week").map((item) => item.json)).toEqual([
      { employee: "Diego", hours: 8, overtime: 0, pay: 144 },
      { employee: "Mike", hours: 10, overtime: 0, pay: 220 },
    ]);
  });

  it("adds overtime after 40 hours", () => {
    const t = runner();
    for (let day = 0; day < 5; day += 1) {
      t.say("9h Main St");
      t.say("yes");
    }
    expect(t.run("Pay of the week")[0]?.json).toEqual({ employee: "Diego", hours: 45, overtime: 5, pay: 855 });
  });

  it("ignores strangers and discards on no", () => {
    const t = runner();
    expect(t.say("8h Main St", "+19995550000")).toEqual([]);
    t.say("8h Main St");
    expect(t.say("no")[0]?.reply).toBe("Descartado.");
    expect(t.say("sí")[0]?.reply).toBe("No hay nada esperando tu confirmación.");
  });
});
