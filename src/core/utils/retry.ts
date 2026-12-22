/** Error for a non-2xx HTTP response. Adapters throw it so `retry` can decide what to do. */
export class HttpError extends Error {
  readonly status: number;
  /** Wait requested by the server through the Retry-After header. */
  readonly retryAfterMs: number | undefined;

  constructor(status: number, message = `HTTP ${status}`, options: { retryAfterMs?: number; cause?: unknown } = {}) {
    super(message, { cause: options.cause });
    this.name = "HttpError";
    this.status = status;
    this.retryAfterMs = options.retryAfterMs;
  }
}

/** Reads a Retry-After header, which is either seconds or an HTTP date. */
export function parseRetryAfter(header: string | null | undefined, now: Date = new Date()): number | undefined {
  const value = header?.trim();
  if (!value) return undefined;
  if (/^\d+$/.test(value)) return Number(value) * 1000;
  const date = Date.parse(value);
  return Number.isNaN(date) ? undefined : Math.max(0, date - now.getTime());
}

const NETWORK_CODES = new Set([
  "ECONNRESET",
  "ECONNREFUSED",
  "ECONNABORTED",
  "ETIMEDOUT",
  "ENOTFOUND",
  "EAI_AGAIN",
  "EPIPE",
  "ENETUNREACH",
  "EHOSTUNREACH",
  "UND_ERR_CONNECT_TIMEOUT",
  "UND_ERR_HEADERS_TIMEOUT",
  "UND_ERR_BODY_TIMEOUT",
  "UND_ERR_SOCKET",
]);

/** True for 429, 5xx and network errors, including the ones `fetch` hides inside `cause`. */
export function isRetryableHttpError(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  const { status, statusCode, code, name, message, cause } = error as Record<string, unknown>;

  const httpStatus = status ?? statusCode;
  if (typeof httpStatus === "number") return httpStatus === 429 || (httpStatus >= 500 && httpStatus <= 599);
  if (name === "AbortError") return false;
  if (name === "TimeoutError") return true;
  if (typeof code === "string" && NETWORK_CODES.has(code)) return true;
  if (cause !== undefined && cause !== error && isRetryableHttpError(cause)) return true;
  return name === "TypeError" && message === "fetch failed" && cause === undefined;
}

export interface RetryOptions {
  /** Total tries, including the first one. Default 4. */
  attempts?: number;
  /** Default 500. */
  baseDelayMs?: number;
  /** Cap for the computed backoff. Default 30000. */
  maxDelayMs?: number;
  /** If the server asks to wait longer than this, give up instead of blocking. Default 120000. */
  maxRetryAfterMs?: number;
  /** Default `isRetryableHttpError`. */
  shouldRetry?: (error: unknown) => boolean;
  onRetry?: (info: { error: unknown; attempt: number; delayMs: number }) => void;
  /** Injectable for tests. */
  random?: () => number;
  /** Injectable for tests. */
  sleep?: (ms: number) => Promise<void>;
}

/**
 * Runs `fn` until it succeeds, with exponential backoff.
 * Each wait is between 50% and 100% of the step, so parallel clients do not retry in lockstep.
 * A Retry-After from the server wins over the computed wait.
 */
export async function retry<T>(fn: (attempt: number) => Promise<T>, options: RetryOptions = {}): Promise<T> {
  const {
    attempts = 4,
    baseDelayMs = 500,
    maxDelayMs = 30_000,
    maxRetryAfterMs = 120_000,
    shouldRetry = isRetryableHttpError,
    onRetry,
    random = Math.random,
    sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  } = options;
  if (!Number.isInteger(attempts) || attempts < 1) throw new RangeError("retry: attempts must be an integer >= 1");

  for (let attempt = 1; ; attempt++) {
    try {
      return await fn(attempt);
    } catch (error) {
      if (attempt >= attempts || !shouldRetry(error)) throw error;

      const retryAfterMs = error instanceof HttpError ? error.retryAfterMs : undefined;
      if (retryAfterMs !== undefined && retryAfterMs > maxRetryAfterMs) throw error;

      const step = Math.min(maxDelayMs, baseDelayMs * 2 ** (attempt - 1));
      const delayMs = retryAfterMs ?? Math.round(step * (0.5 + random() * 0.5));
      onRetry?.({ error, attempt, delayMs });
      await sleep(delayMs);
    }
  }
}
