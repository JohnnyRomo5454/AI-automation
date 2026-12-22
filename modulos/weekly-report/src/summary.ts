import { withTimeout, type AiAdapter, type Language } from "../../../src/core/index.ts";

export interface Written {
  lines: string[];
  writtenBy: "ai" | "rules";
  /** Why the AI text was not used. */
  reason?: string;
}

const MAX_LINE = 240;
const NUMBER = /\d+(?:[.,]\d+)*/g;

const numbers = (text: string): string[] => (text.match(NUMBER) ?? []).map((value) => value.replaceAll(",", ""));

/**
 * An owner makes decisions with these lines, so the AI may reword them but not add to them:
 * same number of lines, no number that is not in the facts, no links.
 */
export function checkLines(body: string, expected: number, facts: readonly string[]): string[] | string {
  const lines = body
    .split("\n")
    .map((line) => line.replace(/^\s*(?:[-•*]|\d+[.)])\s+/, "").trim())
    .filter(Boolean);
  if (lines.length !== expected) return `expected ${expected} lines, got ${lines.length}`;
  if (lines.some((line) => line.length > MAX_LINE)) return "a line is too long";
  if (lines.some((line) => /https?:\/\/|www\./i.test(line))) return "it has a link";
  const known = new Set(facts.flatMap(numbers));
  const invented = lines.flatMap(numbers).find((value) => !known.has(value));
  return invented === undefined ? lines : `the number ${invented} is not in the data`;
}

export async function rewrite(options: {
  ai: AiAdapter;
  purpose: "weekly_summary" | "weekly_recommendations";
  /** `line1`… or `rec1`… for the draft. */
  key: "line" | "rec";
  lines: readonly string[];
  facts: readonly string[];
  language: Language;
  timeoutMs: number;
}): Promise<Written> {
  const { ai, purpose, key, lines, facts, language, timeoutMs } = options;
  const rules = (reason: string): Written => ({ lines: [...lines], writtenBy: "rules", reason });
  const what = key === "line" ? "an executive summary" : "three recommendations";
  try {
    const draft = await withTimeout(
      ai.draft({
        purpose,
        language,
        context: Object.fromEntries(lines.map((line, index) => [`${key}${index + 1}`, line])),
        instructions: `Rewrite these facts as ${what} for a business owner: exactly ${lines.length} lines, plain words, no greeting, no new numbers, no links.`,
      }),
      timeoutMs,
    );
    const checked = checkLines(draft.body, lines.length, facts);
    return typeof checked === "string" ? rules(checked) : { lines: checked, writtenBy: "ai" };
  } catch (error) {
    return rules(error instanceof Error ? error.message : "the AI failed");
  }
}
