import { withTimeout, type AiAdapter, type Language } from "../../../src/core/index.ts";

export interface Written {
  lines: string[];
  writtenBy: "ai" | "rules";
  /** Why the AI text was not used. */
  reason?: string;
}

const MAX_LINE = 240;
/** With its sign: "+56%" and "-56%" are not the same news. */
const NUMBER = /[+-]?\d+(?:[.,]\d+)*/g;

const numbers = (text: string): string => (text.match(NUMBER) ?? []).map((value) => value.replaceAll(",", "")).join(" ");

/**
 * An owner makes decisions with these lines, so the AI may reword them but not touch the figures:
 * each line keeps exactly the numbers of the line it rewords, in the same order, and no links are added.
 */
export function checkLines(body: string, originals: readonly string[]): string[] | string {
  const lines = body
    .split("\n")
    .map((line) => line.replace(/^\s*(?:[-•*]|\d+[.)])\s+/, "").trim())
    .filter(Boolean);
  if (lines.length !== originals.length) return `expected ${originals.length} lines, got ${lines.length}`;
  if (lines.some((line) => line.length > MAX_LINE)) return "a line is too long";
  if (lines.some((line) => /https?:\/\/|www\./i.test(line))) return "it has a link";
  const changed = lines.findIndex((line, index) => numbers(line) !== numbers(originals[index] ?? ""));
  return changed === -1 ? lines : `line ${changed + 1} changes the numbers`;
}

export async function rewrite(options: {
  ai: AiAdapter;
  purpose: "weekly_summary" | "weekly_recommendations";
  /** `line1`… or `rec1`… for the draft. */
  key: "line" | "rec";
  lines: readonly string[];
  language: Language;
  timeoutMs: number;
}): Promise<Written> {
  const { ai, purpose, key, lines, language, timeoutMs } = options;
  const rules = (reason: string): Written => ({ lines: [...lines], writtenBy: "rules", reason });
  const what = key === "line" ? "an executive summary" : "three recommendations";
  try {
    const draft = await withTimeout(
      ai.draft({
        purpose,
        language,
        context: Object.fromEntries(lines.map((line, index) => [`${key}${index + 1}`, line])),
        instructions: `Rewrite these facts as ${what} for a business owner: exactly ${lines.length} lines in the same order, plain words, no greeting, keep the numbers of each line as written, no links.`,
      }),
      timeoutMs,
    );
    const checked = checkLines(draft.body, lines);
    return typeof checked === "string" ? rules(checked) : { lines: checked, writtenBy: "ai" };
  } catch (error) {
    return rules(error instanceof Error ? error.message : "the AI failed");
  }
}
