import type { N8nWorkflow } from "./builder.js";

type Json = Record<string, unknown>;
interface Item { json: Json }

export interface SimulationResult {
  /** Items each executed node returned. Nodes that did not run are missing. */
  output: Record<string, Json[]>;
}

/**
 * Runs a workflow without n8n, so tests can prove that the exported JSON works
 * and not just that it parses. Covers what our workflows use: triggers, Code (all
 * items), IF on a boolean and static data. Each node runs once per incoming link.
 */
export class WorkflowSimulator {
  /** Survives between runs, like static data in an active workflow. */
  readonly staticData: Json = {};

  constructor(private readonly workflow: N8nWorkflow) {}

  async run(trigger: string, input: readonly Json[] = [{}]): Promise<SimulationResult> {
    const output: Record<string, Json[]> = {};
    const start = this.find(trigger);
    if (!/trigger$|webhook$/i.test(start.type)) throw new Error(`"${trigger}" is not a trigger`);
    output[trigger] = structuredClone([...input]);
    const pending = this.targets(trigger, 0).map((name) => ({ name, items: toItems(input) }));

    while (pending.length > 0) {
      const { name, items } = pending.shift()!;
      if (items.length === 0) continue; // n8n does not run a node without input
      const current = this.find(name);
      let branches: Item[][];
      if (current.type === "n8n-nodes-base.code") {
        branches = [await this.runCode(name, current.parameters.jsCode as string, items, output)];
      } else if (current.type === "n8n-nodes-base.if") {
        branches = splitByCondition(current.parameters, items);
      } else {
        throw new Error(`The simulator does not support ${current.type}`);
      }
      output[name] = [...(output[name] ?? []), ...branches.flat().map((i) => i.json)];
      branches.forEach((branch, index) => {
        for (const target of this.targets(name, index)) pending.push({ name: target, items: structuredClone(branch) });
      });
    }
    return { output };
  }

  private async runCode(name: string, code: string, items: Item[], output: Record<string, Json[]>): Promise<Item[]> {
    const access = (list: Item[]) => ({ all: () => list, first: () => list[0], last: () => list.at(-1) });
    const $ = (other: string) => {
      const done = output[other];
      if (!done) throw new Error(`Node "${name}" reads "${other}", which has not run`);
      return access(toItems(done));
    };
    // The code comes from this repo's own workflow files.
    // eslint-disable-next-line @typescript-eslint/no-implied-eval, @typescript-eslint/no-unsafe-call
    const result = (await new Function("$input", "$", "$getWorkflowStaticData", `return (async () => {${code}\n})()`)(
      access(items), $, () => this.staticData,
    )) as unknown;
    if (!Array.isArray(result) || !result.every((i) => typeof (i as Item | null)?.json === "object")) {
      throw new Error(`Node "${name}" must return a list of { json } items`);
    }
    return result as Item[];
  }

  private targets(name: string, output: number): string[] {
    return (this.workflow.connections[name]?.main[output] ?? []).map((link) => link.node);
  }

  private find(name: string) {
    const found = this.workflow.nodes.find((n) => n.name === name);
    if (!found) throw new Error(`No node called "${name}"`);
    return found;
  }
}

const toItems = (list: readonly Json[]): Item[] => structuredClone(list.map((json) => ({ json })));

function splitByCondition(parameters: Json, items: Item[]): Item[][] {
  const { conditions } = parameters.conditions as { conditions: { leftValue: string }[] };
  const field = /^=\{\{ \$json\.(\w+) \}\}$/.exec(conditions[0]?.leftValue ?? "")?.[1];
  if (!field) throw new Error("The simulator only supports IF on a boolean field");
  const value = (item: Item) => {
    const read = item.json[field];
    if (typeof read !== "boolean") throw new Error(`IF expects a boolean in "${field}"`);
    return read;
  };
  return [items.filter(value), items.filter((item) => !value(item))];
}
