/** The work took too long. It may still have finished on the other side. */
export class NoAnswerError extends Error {
  constructor(ms: number) {
    super(`No answer in ${ms} ms`);
    this.name = "NoAnswerError";
  }
}

/** Rejects if the promise takes longer than `ms`. The work itself is not cancelled. */
export async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new NoAnswerError(ms)), ms);
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    clearTimeout(timer);
  }
}
