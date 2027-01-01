/**
 * Things that take a while to make and are kept ready, the ones used longest ago leaving first. What is
 * missing is made again at the next try, and `clear` also gets what is still on its way.
 */
export class Shelf<K, T extends { dispose: () => void }> {
  private readonly requests = new Map<K, Promise<T | null>>();
  private readonly ready = new Map<K, T>();
  private cleared = false;

  /** `inUse`: what is seen now is never dropped. */
  constructor(private limit: number, private readonly inUse: (item: T) => boolean) {}

  get(key: K, make: () => Promise<T | null>): Promise<T | null> {
    if (this.cleared) return Promise.resolve(null);
    const known = this.requests.get(key);
    const request = known ?? this.make(key, make);
    this.requests.delete(key);
    this.requests.set(key, request);
    return request;
  }

  /** All that are there. */
  items(): T[] {
    return [...this.ready.values()];
  }

  private async make(key: K, make: () => Promise<T | null>): Promise<T | null> {
    let item: T | null = null;
    try {
      item = await make();
    } catch (error) {
      console.warn(`[Menu] Could not make ${String(key)} ready`, error);
    }
    if (item && this.cleared) {
      item.dispose();
      return null;
    }
    if (item) this.ready.set(key, item);
    else this.requests.delete(key);
    this.tidy(key);
    return item;
  }

  /** Keeps so many from now on; what is too much goes at once. */
  keep(limit: number) {
    this.limit = limit;
    this.tidy();
  }

  /** Resolves when what is on its way now is there. It came after the last tidying, and nobody may want it any more. */
  async settled(): Promise<void> {
    await Promise.all(this.requests.values());
  }

  private tidy(newest?: K) {
    for (const key of [...this.requests.keys()]) {
      if (this.ready.size <= this.limit) return;
      const item = this.ready.get(key);
      if (!item || key === newest || this.inUse(item)) continue;
      this.ready.delete(key);
      this.requests.delete(key);
      item.dispose();
    }
  }

  /** Disposes of everything, and resolves once nothing is on its way any more. */
  async clear(): Promise<void> {
    this.cleared = true;
    const waiting = [...this.requests.values()];
    for (const item of this.ready.values()) item.dispose();
    this.ready.clear();
    this.requests.clear();
    await Promise.all(waiting);
  }
}
