import type { AiPricing } from "./usage.ts";

/**
 * USD per million tokens, standard tier, read from the official price pages on 2026-12-23.
 * [VERIFICAR] prices change often: check them before quoting a client, or set AI_PRICE_INPUT_PER_M
 * and AI_PRICE_OUTPUT_PER_M.
 */
export const MODEL_PRICES: Readonly<Record<string, AiPricing>> = {
  "claude-opus-5-6": { inputPerMillion: 4, outputPerMillion: 20 },
  "claude-opus-4-8": { inputPerMillion: 5, outputPerMillion: 25 },
  "claude-sonnet-5-6": { inputPerMillion: 2, outputPerMillion: 10 },
  "claude-sonnet-5": { inputPerMillion: 2, outputPerMillion: 10 },
  // Prompts over 100K tokens cost 0.50 / 2.50.
  "claude-haiku-5-5": { inputPerMillion: 0.1, outputPerMillion: 0.5 },
  "gpt-6.2-sol": { inputPerMillion: 2, outputPerMillion: 10 },
  "gpt-6.1-terra": { inputPerMillion: 1, outputPerMillion: 5 },
  "gpt-6-luna": { inputPerMillion: 0.1, outputPerMillion: 0.5 },
  "gpt-5.4-mini": { inputPerMillion: 0.75, outputPerMillion: 4.5 },
  // Google's price from 2027-01-01 (half of it until then), so the limit is never optimistic.
  "gemini-3.8-flash": { inputPerMillion: 1.5, outputPerMillion: 7.5 },
  "gemini-3.5-flash-lite": { inputPerMillion: 0.3, outputPerMillion: 2.5 },
  "gemini-3.1-flash-lite": { inputPerMillion: 0.25, outputPerMillion: 1.5 },
};
