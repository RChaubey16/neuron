export class TimeoutError extends Error {
  override readonly name = 'TimeoutError';
}

/**
 * Waits for a promise, but no longer than `ms`. The original promise keeps
 * running; this only stops the caller waiting for it.
 *
 * @param promise - The work to wait for (Promise<T>).
 * @param ms - How long to wait, in milliseconds (number).
 * @param what - What is being waited for, used in the error message (string).
 * @returns Promise<T> - The promise's result, if it settles in time.
 * @throws TimeoutError - When the promise hasn't settled within `ms`.
 */
export async function withTimeout<T>(promise: Promise<T>, ms: number, what: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new TimeoutError(`${what} timed out after ${ms}ms`)), ms);
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    clearTimeout(timer);
  }
}
