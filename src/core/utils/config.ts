import { readFileSync } from "node:fs";
import type { z } from "zod";

/** Validates a module's config and fills in the defaults. Errors name the exact field. */
export function parseConfig<T extends z.ZodType>(schema: T, raw: unknown, name = "config"): z.output<T> {
  const result = schema.safeParse(raw);
  if (result.success) return result.data;
  const problems = result.error.issues.map((issue) => `  - ${issue.path.join(".") || "(root)"}: ${issue.message}`);
  throw new Error(`Invalid ${name}:\n${problems.join("\n")}`);
}

export const readJson = (path: string | URL): unknown => JSON.parse(readFileSync(path, "utf8")) as unknown;
