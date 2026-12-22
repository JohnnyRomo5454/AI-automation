import { z } from "zod";

export const TOOL_NAMES = ["find_contact", "read_notes", "update_lead_score", "create_task", "add_note"] as const;
export type ToolName = (typeof TOOL_NAMES)[number];

/** Every option has a default, so `{}` is a valid config. Unknown options are rejected: they are usually typos. */
const configSchema = z.strictObject({
  company: z.string().min(1).default("our company"),
  /** Language of the notes and tasks it writes. */
  language: z.enum(["en", "es"]).default("en"),
  /** What each score means for this business. */
  scoring: z.string().min(1).default("hot = wants to act now, warm = interested but not in a hurry, cold = only looking, or not possible for now"),
  /** Whitelist. Take a tool out and the agent does not even know it exists. */
  tools: z
    .array(z.enum(TOOL_NAMES))
    .min(1)
    .refine((list) => new Set(list).size === list.length, "Each tool once")
    .default([...TOOL_NAMES]),
  /** "review": it reads and proposes, and a person makes the changes. Good for the first weeks. */
  mode: z.enum(["auto", "review"]).default("auto"),
  /** For one run. Whatever comes first stops it. */
  limits: z
    .strictObject({
      maxSteps: z.int().min(1).max(30).default(8),
      maxToolCalls: z.int().min(1).max(50).default(12),
      maxWrites: z.int().min(0).max(10).default(4),
      maxRefusals: z.int().min(1).max(10).default(3),
      maxTokens: z.int().positive().default(40_000),
      maxCostUsd: z.number().positive().default(0.1),
      /** Longest answer in one step. */
      maxOutputTokens: z.int().min(100).max(8000).default(1000),
    })
    .prefault({}),
  /** USD per million tokens. Example values: copy the ones of your model from the provider's price list. */
  pricing: z
    .strictObject({
      inputPerMillion: z.number().nonnegative().default(3),
      outputPerMillion: z.number().nonnegative().default(15),
    })
    .prefault({}),
  /** Latest due date the agent can give a task. */
  maxTaskHours: z.int().min(1).max(2160).default(336),
  /** Runs at the same time. The same lead never runs twice at once. */
  concurrency: z.int().min(1).max(10).default(2),
  ai: z
    .strictObject({
      enabled: z.boolean().default(true),
      /** For each step. */
      timeoutMs: z.int().positive().default(30_000),
    })
    .prefault({}),
});

export type AgentConfig = z.output<typeof configSchema>;

/** Validates the JSON and fills in the defaults. Throws a readable error. */
export function parseConfig(input: unknown = {}): AgentConfig {
  const result = configSchema.safeParse(input);
  if (!result.success) throw new Error(`Invalid ai-lead-agent config:\n${z.prettifyError(result.error)}`);
  return result.data;
}
