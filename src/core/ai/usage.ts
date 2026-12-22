import type { AiOperation, AiUsage, TokenCount } from "./types.js";

const zero = (): TokenCount => ({ calls: 0, inputTokens: 0, outputTokens: 0 });

/** Adds up tokens per operation. Shared by every adapter. */
export class UsageMeter {
  private readonly byOperation: Record<AiOperation, TokenCount> = {
    classify: zero(),
    extract: zero(),
    summarize: zero(),
    draft: zero(),
  };

  constructor(private readonly model: string) {}

  record(operation: AiOperation, inputTokens: number, outputTokens: number): void {
    const count = this.byOperation[operation];
    count.calls += 1;
    count.inputTokens += inputTokens;
    count.outputTokens += outputTokens;
  }

  read(): AiUsage {
    const total = zero();
    for (const count of Object.values(this.byOperation)) {
      total.calls += count.calls;
      total.inputTokens += count.inputTokens;
      total.outputTokens += count.outputTokens;
    }
    return { model: this.model, ...total, byOperation: structuredClone(this.byOperation) };
  }
}

/** Prices per million tokens. They change often, so the client's config sets them. */
export interface TokenPrices {
  inputPerMillion: number;
  outputPerMillion: number;
}

export function estimateCost(usage: TokenCount, prices: TokenPrices): number {
  return (usage.inputTokens * prices.inputPerMillion + usage.outputTokens * prices.outputPerMillion) / 1_000_000;
}

/** Rough count (about 4 characters per token) for adapters without a real tokenizer. */
export const approxTokens = (text: string): number => Math.ceil(text.length / 4);
