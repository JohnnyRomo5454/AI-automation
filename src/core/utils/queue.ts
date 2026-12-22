/**
 * In-memory FIFO queue with a concurrency limit. Jobs are lost if the process
 * stops: for jobs that must survive a restart, use the queue of the host (n8n,
 * SQS, BullMQ...).
 */
export class TaskQueue {
  private readonly waiting: (() => void)[] = [];
  private readonly idleWaiters: (() => void)[] = [];
  private running = 0;

  constructor(private readonly concurrency = 1) {
    if (!Number.isInteger(concurrency) || concurrency < 1) {
      throw new RangeError(`Queue concurrency must be a positive integer, got ${concurrency}`);
    }
  }

  /** Jobs running plus jobs waiting. */
  get size(): number {
    return this.running + this.waiting.length;
  }

  /** Resolves or rejects with the job's own result. A failed job does not stop the queue. */
  add<T>(job: () => Promise<T> | T): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      this.waiting.push(() => {
        this.running += 1;
        void Promise.resolve()
          .then(job)
          .then(resolve, reject)
          .finally(() => {
            this.running -= 1;
            this.next();
          });
      });
      this.next();
    });
  }

  /** Resolves when nothing is running or waiting. */
  idle(): Promise<void> {
    return this.size === 0 ? Promise.resolve() : new Promise((resolve) => this.idleWaiters.push(resolve));
  }

  private next(): void {
    while (this.running < this.concurrency) {
      const start = this.waiting.shift();
      if (!start) break;
      start();
    }
    if (this.size === 0) for (const done of this.idleWaiters.splice(0)) done();
  }
}
