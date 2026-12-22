export interface RetryOptions {
  /** Total attempts, including the first one. Default 4. */
  attempts?: number;
  /** Default 500 ms. Doubles on every retry. */
  baseDelayMs?: number;
  /** Cap for the backoff. Default 30 s. */
  maxDelayMs?: number;
  /** Default: `isRetryableHttpError`. */
  shouldRetry?: (error: unknown) => boolean;
  onRetry?: (info: { error: unknown; attempt: number; delayMs: number }) => void;
  /** Injectable for tests. */
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
}

export class HttpError extends Error {
  override name = "HttpError";
  constructor(
    readonly status: number,
    message = `HTTP ${status}`,
    /** From the Retry-After header, already in milliseconds. */
    readonly retryAfterMs?: number,
  ) {
    super(message);
  }
}

const NETWORK_CODES = new Set([
  "ECONNRESET", "ECONNREFUSED", "ETIMEDOUT", "EPIPE", "ENOTFOUND", "EAI_AGAIN", "ENETUNREACH", "EHOSTUNREACH",
  "UND_ERR_CONNECT_TIMEOUT", "UND_ERR_HEADERS_TIMEOUT", "UND_ERR_BODY_TIMEOUT", "UND_ERR_SOCKET",
]);

/** True for 429, 5xx and network failures. Other 4xx will fail again, so they are not retried. */
export function isRetryableHttpError(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  const { status, code, name, cause } = error as { status?: unknown; code?: unknown; name?: unknown; cause?: unknown };
  if (typeof status === "number") return status === 429 || (status >= 500 && status <= 599);
  if (typeof code === "string" && NETWORK_CODES.has(code)) return true;
  if (name === "TimeoutError") return true;
  // Node's fetch throws TypeError("fetch failed") with the real network error as its cause.
  return cause !== undefined && isRetryableHttpError(cause);
}

/** Runs `operation` with exponential backoff and full jitter. Rethrows the last error. */
export async function retry<T>(operation: (attempt: number) => Promise<T>, options: RetryOptions = {}): Promise<T> {
  const {
    attempts = 4,
    baseDelayMs = 500,
    maxDelayMs = 30_000,
    shouldRetry = isRetryableHttpError,
    onRetry,
    sleep = (ms) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
    random = Math.random,
  } = options;

  for (let attempt = 1; ; attempt += 1) {
    try {
      return await operation(attempt);
    } catch (error) {
      if (attempt >= attempts || !shouldRetry(error)) throw error;
      const backoff = Math.min(maxDelayMs, baseDelayMs * 2 ** (attempt - 1)) * random();
      // The server knows best: never come back earlier than it asked.
      const delayMs = Math.round(Math.max(backoff, retryAfter(error)));
      onRetry?.({ error, attempt, delayMs });
      await sleep(delayMs);
    }
  }
}

function retryAfter(error: unknown): number {
  return error instanceof HttpError ? (error.retryAfterMs ?? 0) : 0;
}
