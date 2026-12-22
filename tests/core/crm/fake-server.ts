/** A `fetch` that answers from routes. No network, no accounts: what a CRM would say, in memory. */
export interface FakeRequest {
  method: string;
  path: string;
  query: URLSearchParams;
  body: FakeBody;
  headers: Record<string, string>;
}

/** The fields the adapters send, loosely typed: each route reads the ones of its endpoint. */
export interface FakeBody {
  properties: Record<string, string>;
  associations?: { to: { id: string }; types: { associationTypeId: number }[] }[];
  filterGroups: { filters: { propertyName: string; value: string }[] }[];
  inputs: { id: string }[];
  after?: string;
  [field: string]: unknown;
}

export interface FakeAnswer {
  status?: number;
  body?: unknown;
  headers?: Record<string, string>;
}

type Route = [method: string, path: RegExp, handle: (request: FakeRequest, match: RegExpExecArray) => FakeAnswer];

export class FakeServer {
  readonly requests: FakeRequest[] = [];
  /** Answered before the routes, one per request: rate limits, outages... `undefined` lets that request through. */
  readonly failures: (FakeAnswer | undefined)[] = [];
  readonly #routes: Route[] = [];
  readonly #origin: string;

  constructor(origin: string) {
    this.#origin = origin;
  }

  on(method: string, path: RegExp, handle: Route[2]): void {
    this.#routes.push([method, path, handle]);
  }

  readonly fetch: typeof fetch = (input, init) => this.serve(input, init);

  /** A fake with a second host, such as a sign-in server, overrides this. */
  protected async serve(input: Parameters<typeof fetch>[0], init: RequestInit = {}): Promise<Response> {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    if (url.origin !== this.#origin) throw new Error(`Unexpected host: ${url.origin}`);
    const request: FakeRequest = {
      method: init.method ?? "GET",
      path: url.pathname,
      query: url.searchParams,
      body: (typeof init.body === "string" ? JSON.parse(init.body) : {}) as FakeBody,
      headers: init.headers as Record<string, string>,
    };
    this.requests.push(request);
    const answer = this.failures.shift() ?? this.#answer(request);
    const status = answer.status ?? 200;
    return new Response(status === 204 ? null : JSON.stringify(answer.body ?? {}), { status, headers: answer.headers ?? {} });
  }

  #answer(request: FakeRequest): FakeAnswer {
    for (const [method, path, handle] of this.#routes) {
      const match = method === request.method ? path.exec(request.path) : null;
      if (match) return handle(request, match);
    }
    throw new Error(`No route for ${request.method} ${request.path}`);
  }
}

/** Time that only moves when somebody sleeps, so rate limits and backoff run at once. */
export function fakeClock(start = 0): { now: () => number; sleep: (ms: number) => Promise<void>; waited: number[] } {
  let time = start;
  const waited: number[] = [];
  return { now: () => time, sleep: async (ms) => void (waited.push(ms), (time += ms)), waited };
}
