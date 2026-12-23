/**
 * Checks of an exported n8n workflow, without running n8n:
 * structure, connections, node versions, code syntax, and nothing secret or real inside.
 */
import { Script } from "node:vm";

/** Node types the flows may use, with the typeVersions checked against n8n 2.50. */
export const NODE_VERSIONS: Readonly<Record<string, readonly number[]>> = {
  "n8n-nodes-base.code": [2],
  "n8n-nodes-base.if": [2.2],
  "n8n-nodes-base.manualTrigger": [1],
  "n8n-nodes-base.noOp": [1],
  "n8n-nodes-base.respondToWebhook": [1.1],
  "n8n-nodes-base.scheduleTrigger": [1.2],
  "n8n-nodes-base.stickyNote": [1],
  "n8n-nodes-base.webhook": [2],
  "@n8n/n8n-nodes-langchain.chainLlm": [1.7],
  "@n8n/n8n-nodes-langchain.lmChatAnthropic": [1.5],
};

const TRIGGERS = new Set(["n8n-nodes-base.webhook", "n8n-nodes-base.manualTrigger", "n8n-nodes-base.scheduleTrigger"]);
const STICKY = "n8n-nodes-base.stickyNote";

/** Shapes of real keys and tokens. A flow must never carry one. */
const SECRETS: readonly (readonly [string, RegExp])[] = [
  ["an Anthropic or OpenAI key", /\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{16,}/],
  ["a Google API key", /\bAIza[0-9A-Za-z_-]{30,}/],
  ["a GitHub token", /\bgh[pousr]_[A-Za-z0-9]{30,}/],
  ["a Slack token or webhook", /\bxox[abprs]-[A-Za-z0-9-]{10,}|hooks\.slack\.com\/services\/[A-Z0-9]/],
  ["a Meta token", /\bEAA[A-Za-z0-9]{40,}/],
  ["a HubSpot or GoHighLevel token", /\bpat-[a-z]{2}\d-[0-9a-f-]{20,}|\bpit-[0-9a-f-]{30,}/],
  ["a bearer token", /\bBearer\s+[A-Za-z0-9._-]{20,}/],
  ["a JSON web token", /\beyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}\./],
  ["a private key", /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
];

interface FlowNode {
  id: string;
  name: string;
  type: string;
  typeVersion: number;
  position: number[];
  parameters: Record<string, unknown>;
  disabled?: boolean;
  credentials?: unknown;
}

interface Link {
  node: string;
  type: string;
  index: number;
}

type Connections = Record<string, Record<string, (Link[] | null)[]>>;

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

function nodeProblem(node: unknown): string | undefined {
  if (!isObject(node)) return "a node is not an object";
  const name = typeof node.name === "string" && node.name ? node.name : undefined;
  if (!name) return "a node has no name";
  if (typeof node.id !== "string" || !node.id) return `"${name}" has no id`;
  if (typeof node.type !== "string") return `"${name}" has no type`;
  if (typeof node.typeVersion !== "number") return `"${name}" has no typeVersion`;
  if (!Array.isArray(node.position) || node.position.length !== 2 || !node.position.every(Number.isFinite)) return `"${name}" has no position`;
  if (!isObject(node.parameters)) return `"${name}" has no parameters`;
  return undefined;
}

/** Every string inside a value, however deep. */
function strings(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.flatMap(strings);
  return isObject(value) ? Object.values(value).flatMap(strings) : [];
}

/** The problems of one workflow, from the text of its file. An empty list means it passes. */
export function validateWorkflow(text: string): string[] {
  let flow: unknown;
  try {
    flow = JSON.parse(text);
  } catch (error) {
    return [`not valid JSON: ${error instanceof Error ? error.message : String(error)}`];
  }
  if (!isObject(flow) || !Array.isArray(flow.nodes) || !isObject(flow.connections)) return ["not an n8n workflow: it needs nodes and connections"];

  const broken = flow.nodes.flatMap((node) => nodeProblem(node) ?? []);
  if (broken.length > 0) return broken;
  const nodes = flow.nodes as FlowNode[];
  const connections = flow.connections as Connections;
  const problems: string[] = [];

  if (typeof flow.name !== "string" || !flow.name) problems.push("the workflow has no name");
  if (flow.active !== false) problems.push('"active" must be false: it is switched on by the person who imports it');
  if (isObject(flow.pinData) && Object.keys(flow.pinData).length > 0) problems.push("pinned data must be empty");

  const byName = new Map(nodes.map((node) => [node.name, node]));
  if (byName.size !== nodes.length) problems.push("two nodes have the same name");
  if (new Set(nodes.map((node) => node.id)).size !== nodes.length) problems.push("two nodes have the same id");

  for (const node of nodes) {
    const versions = NODE_VERSIONS[node.type];
    if (!versions) problems.push(`"${node.name}" uses a node type that was not checked: ${node.type}`);
    else if (!versions.includes(node.typeVersion)) problems.push(`"${node.name}" uses version ${node.typeVersion} of ${node.type}; checked: ${versions.join(", ")}`);
    if (node.credentials !== undefined) problems.push(`"${node.name}" carries credentials of someone's n8n`);
    // The flows must run as imported, with no account: real AI is there to be switched on.
    if (node.type.startsWith("@n8n/n8n-nodes-langchain.") && !node.disabled) problems.push(`"${node.name}" is a real AI node and must be switched off`);
    if (node.type === "n8n-nodes-base.code") {
      const code = node.parameters.jsCode;
      if (typeof code !== "string" || !code.trim()) problems.push(`"${node.name}" has no code`);
      else {
        try {
          // Compiles without running it.
          new Script(`(async function () {\n${code}\n})`);
        } catch (error) {
          problems.push(`"${node.name}" has code that does not parse: ${error instanceof Error ? error.message : String(error)}`);
        }
      }
    }
    for (const value of strings(node.parameters)) {
      for (const [, referenced] of value.matchAll(/\$\(\s*['"]([^'"]+)['"]\s*\)/g)) {
        if (!byName.has(referenced!)) problems.push(`"${node.name}" reads "${referenced!}", which is not a node`);
      }
    }
  }

  const incoming = new Set<string>();
  /** Sub-nodes, such as a chat model, hang from another node instead of receiving items. */
  const subNodes = new Set<string>();
  for (const [from, outputs] of Object.entries(connections)) {
    const source = byName.get(from);
    if (!source) problems.push(`a connection starts at "${from}", which is not a node`);
    for (const [kind, branches] of Object.entries(outputs)) {
      if (kind !== "main" && !kind.startsWith("ai_")) problems.push(`"${from}" has an unknown connection type: ${kind}`);
      if (kind === "main" && source?.type === "n8n-nodes-base.if" && branches.length > 2) problems.push(`"${from}" has more than a true and a false output`);
      if (kind !== "main") subNodes.add(from);
      for (const link of branches.flatMap((branch) => branch ?? [])) {
        if (!byName.has(link.node)) problems.push(`"${from}" connects to "${link.node}", which is not a node`);
        if (link.type !== kind) problems.push(`"${from}" connects a ${kind} output to a ${link.type} input`);
        if (kind === "main") incoming.add(link.node);
      }
    }
  }
  if (!nodes.some((node) => TRIGGERS.has(node.type))) problems.push("there is no trigger");
  for (const node of nodes) {
    // A switched off node may be left unconnected, ready to be wired in.
    if (node.type === STICKY || TRIGGERS.has(node.type) || node.disabled || subNodes.has(node.name)) continue;
    if (!incoming.has(node.name)) problems.push(`"${node.name}" is not connected: it would never run`);
  }

  for (const [what, pattern] of SECRETS) if (pattern.test(text)) problems.push(`it seems to contain ${what}`);
  const real = strings(flow).flatMap((value) => value.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g) ?? []).filter((email) => !/\.(?:test|example|invalid)$/i.test(email));
  if (real.length > 0) problems.push(`sample emails must end in .test: ${[...new Set(real)].join(", ")}`);
  return [...new Set(problems)];
}
