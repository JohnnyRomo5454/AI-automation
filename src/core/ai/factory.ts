import { MockAi } from "./mock.js";
import type { AiAdapter } from "./types.js";

/** Picks the model provider from `AI_PROVIDER`. Real adapters are added here in Phase 4. */
export function createAi(env: Record<string, string | undefined> = process.env): AiAdapter {
  const provider = env.AI_PROVIDER?.trim() || "mock";
  if (provider === "mock") return new MockAi();
  throw new Error(`AI_PROVIDER "${provider}" is not available yet. Use "mock".`);
}
