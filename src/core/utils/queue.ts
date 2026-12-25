/** In-memory FIFO queue. Runs at most `concurrency` jobs at a time; pending jobs are lost on restart. */
export class MemoryQueue {
  readonly #concurrency: number;
  readonly #waiting: (() => void)[] = [];
  #idleWaiters: (() => void)[] = [];
  #running = 0;

  constructor(options: { concurrency?: number } = {}) {
    const { concurrency = 1 } = options;
    if (!Number.isInteger(concurrency) || concurrency < 1) {
      throw new RangeError("MemoryQueue: concurrency must be an integer >= 1");
    }
    this.#concurrency = concurrency;
  }

  /** Jobs running now. */
  get running(): number {
    return this.#running;
  }

  /** Jobs waiting for a free slot. */
  get waiting(): number {
    return this.#waiting.length;
  }

  /** Resolves or rejects with the job's own result. A failed job never stops the queue. */
  add<T>(job: () => Promise<T> | T): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      this.#waiting.push(() => {
        void (async () => {
          try {
            resolve(await job());
          } catch (error) {
            // Forward the job's own rejection reason untouched.
            // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors
            reject(error);
          } finally {
            this.#running--;
            this.#next();
          }
        })();
      });
      this.#next();
    });
  }

  /** Resolves when nothing is running or waiting. */
  onIdle(): Promise<void> {
    if (this.#running === 0 && this.#waiting.length === 0) return Promise.resolve();
    return new Promise((resolve) => this.#idleWaiters.push(resolve));
  }

  #next(): void {
    while (this.#running < this.#concurrency) {
      const start = this.#waiting.shift();
      if (!start) break;
      this.#running++;
      start();
    }
    if (this.#running === 0 && this.#waiting.length === 0) {
      const waiters = this.#idleWaiters;
      this.#idleWaiters = [];
      for (const wake of waiters) wake();
    }
  }
}

/** Several jobs at once, but never two that share a key: what belongs to one person stays in order. */
export class KeyedQueue {
  readonly #slots: MemoryQueue;
  /** The newest job of each key, as a promise that never rejects. */
  readonly #newest = new Map<string, Promise<void>>();
  readonly #pending = new Set<Promise<void>>();

  constructor(options: { concurrency?: number } = {}) {
    this.#slots = new MemoryQueue(options);
  }

  /** Resolves or rejects with the job's own result. A job that waits for another one does not take a slot. */
  add<T>(keys: readonly string[], job: () => Promise<T> | T): Promise<T> {
    const before = keys.flatMap((key) => this.#newest.get(key) ?? []);
    const result = before.length === 0 ? this.#slots.add(job) : Promise.all(before).then(() => this.#slots.add(job));
    const done: Promise<void> = result.then(
      () => this.#forget(keys, done),
      () => this.#forget(keys, done),
    );
    for (const key of keys) this.#newest.set(key, done);
    this.#pending.add(done);
    return result;
  }

  /** Resolves when nothing is running or waiting. */
  async onIdle(): Promise<void> {
    while (this.#pending.size > 0) await Promise.all(this.#pending);
  }

  #forget(keys: readonly string[], done: Promise<void>): void {
    this.#pending.delete(done);
    for (const key of keys) if (this.#newest.get(key) === done) this.#newest.delete(key);
  }
}
