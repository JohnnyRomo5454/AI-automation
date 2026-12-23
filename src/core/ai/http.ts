/** A JSON POST to an AI provider, with timeout and retries. Used by the adapters that have no SDK here. */
import { HttpError, isRetryableHttpError, parseRetryAfter, retry, type RetryOptions } from "../utils/retry.ts";
import { AiProviderError } from "./types.ts";

export interface AiHttpOptions {
  fetch?: typeof fetch;
  retry?: RetryOptions;
}

export async function postJson(
  provider: string,
  url: string,
  headers: Record<string, string>,
  body: unknown,
  options: AiHttpOptions & { timeoutMs: number },
): Promise<unknown> {
  const send = options.fetch ?? fetch;
  try {
    return await retry(
      async () => {
        const response = await send(url, {
          method: "POST",
          headers: { "content-type": "application/json", ...headers },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(options.timeoutMs),
        });
        const text = await response.text();
        if (!response.ok) {
          const retryAfterMs = parseRetryAfter(response.headers.get("retry-after"));
          throw new HttpError(response.status, safeReason(text), retryAfterMs === undefined ? {} : { retryAfterMs });
        }
        return JSON.parse(text) as unknown;
      },
      {
        attempts: 3,
        ...options.retry,
        // A call that timed out may have been billed: asking again would pay twice.
        shouldRetry: (error) => !(error instanceof Error && error.name === "TimeoutError") && isRetryableHttpError(error),
      },
    );
  } catch (error) {
    if (error instanceof HttpError) {
      throw new AiProviderError(provider, "http", `the API answered ${error.status}: ${error.message}`, { cause: error });
    }
    throw new AiProviderError(provider, "network", "could not get an answer from the API", { cause: error });
  }
}

/** The provider's code and explanation, without the emails or phones it may quote from the request. */
export function safeReason(body: string): string {
  let message = body;
  try {
    const { code, message: said } = (JSON.parse(body) as { error?: { code?: unknown; message?: string } }).error ?? {};
    if (said !== undefined) message = typeof code === "string" ? `${code}: ${said}` : said;
  } catch {
    // Not JSON: keep the text.
  }
  return message.replace(/[^\s"'<>]+@[^\s"'<>]+/g, "[email]").replace(/\+\d{8,15}/g, "[phone]").slice(0, 300) || "no details";
}
