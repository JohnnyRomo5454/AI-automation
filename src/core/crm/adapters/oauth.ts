/** Short-lived access tokens: asked for when needed, kept until they expire, never logged. */
import { HttpError, isRetryableHttpError, parseRetryAfter, retry } from "../../utils/retry.ts";
import { CrmValidationError } from "../types.ts";
import type { HttpOptions } from "./http.ts";

export interface Token {
  value: string;
  /** How long it lasts from now. */
  expiresInMs: number;
}

export class AccessToken<T extends Token = Token> {
  readonly #ask: () => Promise<T>;
  readonly #now: () => number;
  #current: Promise<{ token: T; until: number }> | undefined;

  constructor(ask: () => Promise<T>, now: () => number = Date.now) {
    this.#ask = ask;
    this.#now = now;
  }

  /** Calls made at the same time share one request: CRMs limit how many tokens can be asked for. */
  async get(): Promise<T> {
    if (this.#current) {
      const { token, until } = await this.#current;
      if (this.#now() < until) return token;
      this.#current = undefined;
      return this.get();
    }
    const asked = this.#ask().then((token) => ({ token, until: this.#now() + token.expiresInMs - 60_000 }));
    this.#current = asked;
    // A failure is not kept.
    asked.catch(() => (this.#current = undefined));
    return (await asked).token;
  }

  /** The CRM no longer accepts it. */
  reset(): void {
    this.#current = undefined;
  }
}

/** An OAuth token request: a form, answered with JSON. `hint` says which settings to check. */
export function requestToken(
  provider: string,
  url: string,
  form: Record<string, string>,
  hint: string,
  options: HttpOptions,
): Promise<Record<string, unknown>> {
  const ask = async (): Promise<Record<string, unknown>> => {
    const response = await (options.fetch ?? fetch)(url, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
      body: new URLSearchParams(form).toString(),
      signal: AbortSignal.timeout(options.timeoutMs ?? 20_000),
    });
    let body: Record<string, unknown> = {};
    try {
      body = JSON.parse(await response.text()) as Record<string, unknown>;
    } catch {
      // Not JSON: the status says enough.
    }
    if (response.status === 429 || response.status >= 500) {
      const retryAfterMs = parseRetryAfter(response.headers.get("retry-after"));
      throw new HttpError(response.status, `${provider} sign-in answered ${response.status}`, { ...(retryAfterMs !== undefined && { retryAfterMs }) });
    }
    // Only the error code is shown: the answer can echo what was sent.
    if (!response.ok || typeof body.access_token !== "string") {
      const code = typeof body.error === "string" ? body.error : `status ${response.status}`;
      throw new CrmValidationError(`${provider} refused the sign-in (${code}). Check ${hint}`);
    }
    return body;
  };
  return retry(ask, { baseDelayMs: 2000, ...(options.clock && { sleep: options.clock.sleep }), ...options.retry, shouldRetry: isRetryableHttpError });
}
