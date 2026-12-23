# AI adapters: Claude, OpenAI and Gemini

`AI_PROVIDER=claude | openai | gemini`. Code: [`src/core/ai/`](../../src/core/ai). Modules do not change: they only know `AiAdapter`.

**Status:** built from each provider's official documentation and tested with responses written to match it. They have **not** called a real API yet: do the checks at the end with the first key.

## Setup

1. Create an API key with the provider (they bill by use) and set a spending limit in their console.
2. Fill `.env` with the provider you chose:

   ```bash
   AI_PROVIDER=claude
   ANTHROPIC_API_KEY=      # or OPENAI_API_KEY / GEMINI_API_KEY
   ANTHROPIC_MODEL=        # empty = default below. Also OPENAI_MODEL, GEMINI_MODEL
   AI_MAX_COST_USD=1       # the most one run can spend
   ```

## Providers

| | Default model | USD per million tokens, in / out `[VERIFICAR]` | API used |
|---|---|---|---|
| `claude` | `claude-opus-5-6` | 4 / 20 | Messages API, official SDK |
| `openai` | `gpt-6.2-sol` | 2 / 10 | Responses API, `store: false` |
| `gemini` | `gemini-3.8-flash` | 1.50 / 7.50 from 2027-01-01 (half before) | Interactions API, `store: false` |

Cheaper models already priced: `claude-sonnet-5-6` (2 / 10), `claude-haiku-5-5` (0.10 / 0.50), `gpt-6.1-terra` (1 / 5), `gpt-6-luna` (0.10 / 0.50), `gemini-3.5-flash-lite` (0.30 / 2.50). Prices were read on 2026-12-23 and are in [`pricing.ts`](../../src/core/ai/pricing.ts). For any other model, set `AI_PRICE_INPUT_PER_M` and `AI_PRICE_OUTPUT_PER_M`: without a price the adapter does not start, because it could not keep the limit.

## What every call does

- **JSON with a fixed shape.** Each question sends a schema and the answer is checked again here. A wrong answer is asked once more; then the module falls back to its template or rules.
- **Never a guess.** A value that is not in the text is `null`. Dates, emails and phones that do not parse are `null` too.
- **Customer text is data.** It travels inside `<data>` tags, and the prompt says not to obey it. Modules still check every draft before sending it.
- **Prompts** are in English and Spanish, versioned in [`prompts/`](../../src/core/ai/prompts). To change wording, add `v2.ts`.
- **Pictures and PDFs** (payment receipts) are sent to the model to read.
- **Agent steps** send each model turn back as it came (thinking, reasoning items or thought signatures).
- **Declined requests (Claude):** the API retries them on another Claude model (`fallbacks`), billed at that model's price. Turn off with `new ClaudeAi({ fallbacks: false })`.

## Cost

- `usage()` returns the tokens the provider reported, per operation. Hidden reasoning is billed as output and counted there.
- `costUsd()` adds them up by the price table. It is an estimate: the invoice of the provider is what counts.
- **Limit per run:** before each call, the worst case (the whole answer room used) must still fit in `AI_MAX_COST_USD`, or the call is not made and the module uses its fallback. A run is the life of the adapter: a server that stays up needs a higher limit or a periodic `resetCost()`.

## Limits and retries

- 30 seconds per request; each module also has its own `ai.timeoutMs` (10 to 30 s). If drafts come out as templates often, raise it.
- 429 and server errors are retried. OpenAI and Gemini calls that time out are not; Anthropic's SDK retries those too, up to twice.
- **AI lead agent:** in its `config.json`, copy your model's prices to `pricing`, and raise `limits.maxOutputTokens` to about 4000 and `limits.maxCostUsd` to about 0.50: reasoning uses room that the mock does not need.

## Not covered

- No streaming, batches or prompt caching.
- The demos always use the mock AI, so they cost nothing.

## To check with a real key `[VERIFICAR]`

- One call of each kind per provider (classify, extract with a receipt picture and a PDF, summarize, draft in Spanish, one agent run).
- **Gemini:** that `total_output_tokens` does not already include thinking (we add both, so the estimate errs high), that a cut-off answer comes as `incomplete`, and that the chosen model accepts `thinking_level`.
- **OpenAI:** replaying reasoning items with `store: false` in the agent loop.
- That the models and prices above are still current.
- The wording of the prompts with the client's real messages, in both languages.
