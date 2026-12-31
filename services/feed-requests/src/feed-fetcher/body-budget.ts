export interface BodyBudget {
  /** Resolves, in order, once `bytes` are free. Call the result to give them back. */
  reserve(bytes: number): Promise<() => void>;
}

/** One request's share of the budget, given back when its body is let go. */
export interface BodyLease {
  reserve(bytes: number): Promise<void>;
  release(): void;
}

export function createBodyLease(budget: BodyBudget): BodyLease {
  let released = false;
  let giveBack: (() => void) | undefined;

  return {
    async reserve(bytes) {
      giveBack = await budget.reserve(bytes);

      // The request failed while it waited, so nobody else gives this back.
      if (released) {
        giveBack();
      }
    },
    release() {
      released = true;
      giveBack?.();
    },
  };
}

/**
 * One limit on the bytes that all large response bodies may hold at the same
 * time. A body that doesn't fit waits. One larger than the whole budget gets
 * all of it, so it can still be read, on its own.
 */
export function createBodyBudget(totalBytes: number): BodyBudget {
  let free = totalBytes;
  const waiting: Array<{ bytes: number; start: () => void }> = [];

  const startWaiting = () => {
    while (waiting.length && waiting[0].bytes <= free) {
      const next = waiting.shift()!;
      free -= next.bytes;
      next.start();
    }
  };

  return {
    async reserve(requestedBytes) {
      const bytes = Math.min(requestedBytes, totalBytes);

      await new Promise<void>((start) => {
        waiting.push({ bytes, start });
        startWaiting();
      });

      let released = false;

      return () => {
        if (!released) {
          released = true;
          free += bytes;
          startWaiting();
        }
      };
    },
  };
}
