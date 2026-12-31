// The longest an answer may take to be stored while it holds a place.
export const STORAGE_TIMEOUT_MS = 10_000;

/** Stops waiting for `promise` after `ms`. It doesn't cancel what was started. */
export async function withTimeout<T>(
  promise: Promise<T>,
  what: string,
  ms = STORAGE_TIMEOUT_MS,
): Promise<T> {
  let timer: NodeJS.Timeout | undefined;

  try {
    return await Promise.race([
      promise,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(
          () => reject(new Error(`${what} took longer than ${ms}ms`)),
          ms,
        );
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}
