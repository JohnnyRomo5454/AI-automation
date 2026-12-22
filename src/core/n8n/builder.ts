/**
 * Writes n8n workflows from TypeScript, so the exported JSON stays readable,
 * reviewed and tested. Run `npm run n8n:build` after changing a workflow.
 */
export interface N8nNode {
  id: string;
  name: string;
  type: string;
  typeVersion: number;
  position: [number, number];
  parameters: Record<string, unknown>;
  webhookId?: string;
}

export interface N8nWorkflow {
  name: string;
  nodes: N8nNode[];
  connections: Record<string, { main: { node: string; type: "main"; index: number }[][] }>;
  settings: { executionOrder: "v1" };
  active: false;
}

export type NodeDef = Omit<N8nNode, "id" | "position">;
/** [from, to] or [from, to, output]. For an IF node, output 0 is true and 1 is false. */
export type Link = readonly [from: string, to: string, output?: number];

export const node = {
  manual: (name = "Try it (demo data)"): NodeDef => ({
    name, type: "n8n-nodes-base.manualTrigger", typeVersion: 1, parameters: {},
  }),
  webhook: (name: string, path: string): NodeDef => ({
    name, type: "n8n-nodes-base.webhook", typeVersion: 2, webhookId: path,
    parameters: { httpMethod: "POST", path, responseMode: "onReceived", options: {} },
  }),
  schedule: (name: string, cron: string): NodeDef => ({
    name, type: "n8n-nodes-base.scheduleTrigger", typeVersion: 1.2,
    parameters: { rule: { interval: [{ field: "cronExpression", expression: cron }] } },
  }),
  code: (name: string, jsCode: string): NodeDef => ({
    name, type: "n8n-nodes-base.code", typeVersion: 2, parameters: { jsCode: dedent(jsCode) },
  }),
  /** Splits items by a boolean field of the item. */
  ifTrue: (name: string, field: string): NodeDef => ({
    name, type: "n8n-nodes-base.if", typeVersion: 2.2,
    parameters: {
      conditions: {
        options: { caseSensitive: true, leftValue: "", typeValidation: "strict", version: 2 },
        conditions: [
          {
            id: `if-${field}`, leftValue: `={{ $json.${field} }}`, rightValue: "",
            operator: { type: "boolean", operation: "true", singleValue: true },
          },
        ],
        combinator: "and",
      },
      options: {},
    },
  }),
};

export function workflow(name: string, notes: string, nodes: readonly NodeDef[], links: readonly Link[]): N8nWorkflow {
  const names = new Set(nodes.map((n) => n.name));
  const connections: N8nWorkflow["connections"] = {};
  const column = new Map(nodes.map((n) => [n.name, 0]));
  for (const [from, to, output = 0] of links) {
    if (!names.has(from) || !names.has(to)) throw new Error(`Link to a missing node: ${from} -> ${to}`);
    const main = (connections[from] ??= { main: [] }).main;
    while (main.length <= output) main.push([]);
    main[output]!.push({ node: to, type: "main", index: 0 });
    column.set(to, Math.max(column.get(to)!, column.get(from)! + 1));
  }

  const used = new Map<number, number>();
  const placed = nodes.map((definition, index): N8nNode => {
    const x = column.get(definition.name)!;
    const y = used.get(x) ?? 0;
    used.set(x, y + 1);
    return { id: `node-${index + 1}`, position: [x * 240, y * 180], ...definition };
  });
  placed.push({
    id: "note-1", name: "Read me", type: "n8n-nodes-base.stickyNote", typeVersion: 1, position: [0, -300],
    parameters: { content: dedent(notes), width: 720, height: 240 },
  });
  return { name, nodes: placed, connections, settings: { executionOrder: "v1" }, active: false };
}

function dedent(text: string): string {
  const lines = text.replace(/^\n/, "").trimEnd().split("\n");
  const indent = Math.min(...lines.filter((l) => l.trim()).map((l) => /^ */.exec(l)![0].length));
  return lines.map((l) => l.slice(indent)).join("\n");
}
