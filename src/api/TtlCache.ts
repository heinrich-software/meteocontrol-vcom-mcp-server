interface Entry {
  expiresAt: number;
  value: unknown;
}

const DEFAULT_MAX_ENTRIES = 500;

/** In-memory cache with a per-call TTL and single-flight loading per key. */
export class TtlCache {
  private readonly entries = new Map<string, Entry>();
  private readonly inflight = new Map<string, Promise<unknown>>();

  constructor(
    private readonly now: () => number = Date.now,
    private readonly maxEntries = DEFAULT_MAX_ENTRIES
  ) {
    if (!Number.isInteger(maxEntries) || maxEntries < 1) {
      throw new RangeError("maxEntries must be a positive integer.");
    }
  }

  /**
   * The cached value is returned as is (not cloned): callers must treat it as read-only.
   * Rejected loads are never stored.
   */
  async getOrLoad<T>(key: string, ttlMs: number, load: () => Promise<T>): Promise<T> {
    const entry = this.entries.get(key);
    if (entry && entry.expiresAt > this.now()) return entry.value as T;

    const pending = this.inflight.get(key);
    if (pending) return pending as Promise<T>;

    const promise = load()
      .then((value) => {
        this.removeExpiredEntries();
        this.entries.set(key, { value, expiresAt: this.now() + ttlMs });
        while (this.entries.size > this.maxEntries) {
          const oldestKey = this.entries.keys().next().value;
          if (oldestKey === undefined) break;
          this.entries.delete(oldestKey);
        }
        return value;
      })
      .finally(() => {
        this.inflight.delete(key);
      });
    this.inflight.set(key, promise);
    return promise;
  }

  clear(): void {
    this.entries.clear();
  }

  private removeExpiredEntries(): void {
    const now = this.now();
    for (const [key, entry] of this.entries) {
      if (entry.expiresAt <= now) this.entries.delete(key);
    }
  }
}
