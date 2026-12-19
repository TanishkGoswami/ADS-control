interface SWREntry<T> {
  data: T;
  timestamp: number;
}

const memoryCache = new Map<string, SWREntry<any>>();
const inFlightRequests = new Map<string, Promise<any>>();

export class SWRCache {
  private static TTL_DEFAULT_MS = 30 * 1000; // 30s in-memory fresh TTL

  static get<T>(key: string): T | null {
    const mem = memoryCache.get(key);
    return mem ? (mem.data as T) : null;
  }

  static set<T>(key: string, data: T) {
    memoryCache.set(key, {
      data,
      timestamp: Date.now()
    });
  }

  static invalidate(keyPrefix: string) {
    for (const k of memoryCache.keys()) {
      if (k.startsWith(keyPrefix)) {
        memoryCache.delete(k);
      }
    }
    for (const k of inFlightRequests.keys()) {
      if (k.startsWith(keyPrefix)) {
        inFlightRequests.delete(k);
      }
    }
    // Clean up any legacy localStorage swr:* snapshots from older builds
    try {
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const k = localStorage.key(i);
        if (k && k.startsWith(`swr:${keyPrefix}`)) {
          localStorage.removeItem(k);
        }
      }
    } catch {
      // Ignore storage access errors
    }
  }

  /**
   * Fresh-first in-memory cache with in-flight request coalescing.
   * Never serves stale localStorage snapshots ahead of live DB responses.
   */
  static async fetch<T>(
    key: string,
    fetcher: () => Promise<T>,
    options: {
      ttl?: number;
      forceRefresh?: boolean;
      onRevalidated?: (data: T) => void;
    } = {}
  ): Promise<T> {
    const { ttl = this.TTL_DEFAULT_MS, forceRefresh = false, onRevalidated } = options;
    const cachedEntry = memoryCache.get(key);
    const now = Date.now();

    if (!forceRefresh && cachedEntry && now - cachedEntry.timestamp < ttl) {
      return cachedEntry.data as T;
    }

    if (!forceRefresh && inFlightRequests.has(key)) {
      return inFlightRequests.get(key) as Promise<T>;
    }

    const requestPromise: Promise<T> = (async () => {
      try {
        const fresh = await fetcher();
        this.set(key, fresh);
        if (onRevalidated && cachedEntry) {
          onRevalidated(fresh);
        }
        return fresh;
      } catch (err) {
        if (cachedEntry) {
          return cachedEntry.data as T;
        }
        throw err;
      }
    })();

    inFlightRequests.set(key, requestPromise);
    requestPromise.finally(() => {
      if (inFlightRequests.get(key) === requestPromise) {
        inFlightRequests.delete(key);
      }
    });
    return requestPromise;
  }
}
