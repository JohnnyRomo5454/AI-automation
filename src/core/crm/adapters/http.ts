/** JSON over HTTPS for CRM adapters: rate limit, retries with backoff, timeouts and readable errors. */
import { createLogger, type Logger } from "../../utils/logger.ts";
import { HttpError, isRetryableHttpError, parseRetryAfter, retry, type RetryOptions } from "../../utils/retry.ts";
import { CrmValidationError } from "../types.ts";

export interface Clock {
  now: () => number;
  sleep: (ms: number) => Promise<void>;
}

const realClock: Clock = { now: Date.now, sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)) };

/** At most `max` requests in any `windowMs`. Callers wait their turn in order. */
export class RateLimiter {
  readonly #max: number;
  readonly #windowMs: number;
  readonly #clock: Clock;
  readonly #sent: number[] = [];
  #turn: Promise<void> = Promise.resolve();

  constructor(max: number, windowMs: number, clock: Clock = realClock) {
    this.#max = max;
    this.#windowMs = windowMs;
    this.#clock = clock;
  }

  acquire(): Promise<void> {
    this.#turn = this.#turn.then(async () => {
      for (;;) {
        const now = this.#clock.now();
        while (this.#sent.length > 0 && now - this.#sent[0]! >= this.#windowMs) this.#sent.shift();
        if (this.#sent.length < this.#max) break;
        await this.#clock.sleep(this.#sent[0]! + this.#windowMs - now);
      }
      this.#sent.push(this.#clock.now());
    });
    return this.#turn;
  }
}

export interface HttpOptions {
  /** Injected in tests. Default the global one. */
  fetch?: typeof fetch;
  clock?: Clock;
  retry?: RetryOptions;
  /** Default 20 seconds. */
  timeoutMs?: number;
  logger?: Logger;
}

export interface Request {
  query?: Record<string, string | number | boolean | undefined>;
  body?: unknown;
  headers?: Record<string, string>;
  /** A POST that only reads (search, batch read) can be repeated safely. */
  readOnly?: boolean;
  /** An extra limit for this kind of call. */
  limiter?: RateLimiter;
}

interface CrmHttpOptions extends HttpOptions {
  provider: string;
  /** A function when the sign-in says where the account lives. */
  baseUrl: string | (() => Promise<string>);
  /** Sent with every request. The token lives here and is never logged. */
  headers?: Record<string, string>;
  /** For tokens that expire: the header of the current one, and how to drop it. */
  auth?: { header: () => Promise<Record<string, string>>; expired: () => void };
  /** How long to wait after a 429 that does not say. */
  rateLimitWaitMs?: number;
  limit: { max: number; windowMs: number };
}

export class CrmHttp {
  readonly #options: CrmHttpOptions;
  readonly #limiter: RateLimiter;
  readonly #logger: Logger;

  constructor(options: CrmHttpOptions) {
    this.#options = options;
    this.#limiter = new RateLimiter(options.limit.max, options.limit.windowMs, options.clock);
    this.#logger = options.logger ?? createLogger({ scope: `crm:${options.provider}` });
  }

  get = <T>(path: string, request?: Request): Promise<T> => this.send<T>("GET", path, request);
  post = <T>(path: string, request?: Request): Promise<T> => this.send<T>("POST", path, request);
  patch = <T>(path: string, request?: Request): Promise<T> => this.send<T>("PATCH", path, request);
  put = <T>(path: string, request?: Request): Promise<T> => this.send<T>("PUT", path, request);

  send<T>(method: "GET" | "POST" | "PATCH" | "PUT", path: string, request: Request = {}): Promise<T> {
    // A POST that creates may have worked even when the answer was lost: only a refusal by rate limit is safe.
    const repeatable = method !== "POST" || request.readOnly === true;
    return retry(() => this.#once<T>(method, path, request), {
      baseDelayMs: 2000,
      ...(this.#options.clock && { sleep: this.#options.clock.sleep }),
      ...this.#options.retry,
      shouldRetry: (error) => (repeatable ? isRetryableHttpError(error) : error instanceof HttpError && error.status === 429),
      onRetry: ({ attempt, delayMs }) => this.#logger.warn("CRM request failed, retrying", { method, path: hidden(path), attempt, delayMs }),
    });
  }

  async #once<T>(method: string, path: string, request: Request, renewed = false): Promise<T> {
    await this.#limiter.acquire();
    await request.limiter?.acquire();
    const { baseUrl, auth } = this.#options;
    const url = new URL(`${typeof baseUrl === "string" ? baseUrl : await baseUrl()}${path}`);
    for (const [key, value] of Object.entries(request.query ?? {})) {
      if (value !== undefined) url.searchParams.set(key, String(value));
    }
    const response = await (this.#options.fetch ?? fetch)(url.toString(), {
      method,
      headers: {
        Accept: "application/json",
        ...this.#options.headers,
        ...(auth && (await auth.header())),
        ...(request.body !== undefined && { "Content-Type": "application/json" }),
        ...request.headers,
      },
      ...(request.body !== undefined && { body: JSON.stringify(request.body) }),
      signal: AbortSignal.timeout(this.#options.timeoutMs ?? 20_000),
    });
    const text = await response.text();
    // A token can expire before its time. Nothing was done, so even a create can be sent again.
    if (response.status === 401 && auth && !renewed) {
      auth.expired();
      return this.#once<T>(method, path, request, true);
    }
    if (response.ok) return (text === "" ? {} : JSON.parse(text)) as T;

    const what = `${this.#options.provider} ${method} ${hidden(path)} answered ${response.status}: ${reason(text)}`;
    if (response.status === 400 || response.status === 409 || response.status === 422) throw new CrmValidationError(what);
    const retryAfterMs = parseRetryAfter(response.headers.get("retry-after")) ?? (response.status === 429 ? this.#options.rateLimitWaitMs : undefined);
    // A spent daily quota does not come back in a few seconds: give up at once.
    const daily = response.status === 429 && /DAILY/i.test(text);
    throw new HttpError(response.status, what, {
      ...(daily ? { retryAfterMs: Number.MAX_SAFE_INTEGER } : retryAfterMs !== undefined && { retryAfterMs }),
    });
  }
}

/** Emails can be part of a path: they stay out of logs and errors. */
const hidden = (path: string): string => path.replace(/[^/]*(?:@|%40)[^/]*/g, "[email]");

/** The message of the CRM, short and without emails or international phone numbers. */
function reason(body: string): string {
  let message = body;
  try {
    const parsed = JSON.parse(body) as { message?: string | string[] } | { errorCode?: string; message?: string }[];
    // Salesforce answers a list of errors.
    if (Array.isArray(parsed)) message = parsed.map((item) => `${item.errorCode ?? ""} ${item.message ?? ""}`.trim()).join("; ");
    else if (parsed.message !== undefined) message = Array.isArray(parsed.message) ? parsed.message.join("; ") : parsed.message;
  } catch {
    // Not JSON: keep the text.
  }
  return message.replace(/[^\s"'<>]+@[^\s"'<>]+/g, "[email]").replace(/\+\d{8,15}/g, "[phone]").slice(0, 300) || "no details";
}
