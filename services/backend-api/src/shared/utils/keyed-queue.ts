// Runs operations that share a key one after another, in the order they came.
export class KeyedQueue {
  private readonly tails = new Map<string, Promise<void>>();

  run<T>(keys: string[], operation: () => Promise<T>): Promise<T> {
    // An operation joins the queue of all its keys at once, so two operations
    // can never wait for each other.
    const result = Promise.all(keys.map((key) => this.tails.get(key))).then(
      operation,
    );
    const tail: Promise<void> = result.then(
      () => this.leave(keys, tail),
      () => this.leave(keys, tail),
    );

    for (const key of keys) {
      this.tails.set(key, tail);
    }

    return result;
  }

  private leave(keys: string[], tail: Promise<void>): void {
    for (const key of keys) {
      if (this.tails.get(key) === tail) {
        this.tails.delete(key);
      }
    }
  }
}
