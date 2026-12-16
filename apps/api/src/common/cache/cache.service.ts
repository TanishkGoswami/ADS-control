import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import Redis from 'ioredis';

interface MemoryCacheEntry {
  value: any;
  expiresAt: number;
}

interface LocalLockEntry {
  token: string;
  expiresAt: number;
}

interface LocalRateLimitEntry {
  count: number;
  resetAt: number;
}

export interface RateLimitResult {
  allowed: boolean;
  current: number;
  limit: number;
  remaining: number;
  retryAfterSeconds: number;
}

export interface CacheStatus {
  mode: 'L1+L2 Redis' | 'L1 Memory Only';
  redisConnected: boolean;
  prefix: string;
  l1Entries: number;
  l1Hits: number;
  l2Hits: number;
  misses: number;
}

const MAX_L1_ENTRIES = 5000;
const MAX_L1_TTL_MS = 60_000;

// Atomic compare-and-delete lock release (prevents releasing another worker's lock after TTL expiry)
const RELEASE_LOCK_LUA = `
if redis.call("GET", KEYS[1]) == ARGV[1] then
  return redis.call("DEL", KEYS[1])
else
  return 0
end
`;

// Atomic increment + first-hit PEXPIRE + PTTL lookup (eliminates INCR/EXPIRE race condition)
const RATE_LIMIT_LUA = `
local current = redis.call("INCR", KEYS[1])
if current == 1 then
  redis.call("PEXPIRE", KEYS[1], ARGV[1])
end
local pttl = redis.call("PTTL", KEYS[1])
if pttl < 0 then
  redis.call("PEXPIRE", KEYS[1], ARGV[1])
  pttl = tonumber(ARGV[1])
end
return { current, pttl }
`;

export function safeJsonStringify(value: any): string {
  return JSON.stringify(value, (_, v) => (typeof v === 'bigint' ? { __bigint__: v.toString() } : v));
}

export function safeJsonParse<T = any>(raw: string): T {
  return JSON.parse(raw, (_, v) => {
    if (v && typeof v === 'object' && '__bigint__' in v && typeof v.__bigint__ === 'string') {
      try {
        return BigInt(v.__bigint__);
      } catch {
        return v.__bigint__;
      }
    }
    return v;
  });
}

@Injectable()
export class CacheService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(CacheService.name);
  private readonly instanceId = randomUUID().slice(0, 8);
  private readonly prefix: string;
  private readonly invalidationChannel: string;

  private redisClient: Redis | null = null;
  private subscriberClient: Redis | null = null;
  private isRedisAvailable = false;

  private readonly memoryStore = new Map<string, MemoryCacheEntry>();
  private readonly inFlightPromises = new Map<string, Promise<any>>();
  private readonly localLocks = new Map<string, LocalLockEntry>();
  private readonly localRateLimits = new Map<string, LocalRateLimitEntry>();
  private readonly channelHandlers = new Map<string, Set<(message: string) => void>>();
  private memoryCleanupInterval: NodeJS.Timeout | null = null;

  private l1Hits = 0;
  private l2Hits = 0;
  private misses = 0;

  constructor() {
    const rawPrefix = (process.env.REDIS_KEY_PREFIX ?? 'adscontrol:').trim();
    this.prefix = rawPrefix ? (rawPrefix.endsWith(':') ? rawPrefix : `${rawPrefix}:`) : '';
    this.invalidationChannel = `${this.prefix}__cache_inv`;
  }

  private prefixed(key: string): string {
    return `${this.prefix}${key}`;
  }

  private setL1(key: string, value: any, ttlMs: number): void {
    // Refresh insertion order for LRU eviction when L1 reaches MAX_L1_ENTRIES
    if (this.memoryStore.has(key)) {
      this.memoryStore.delete(key);
    } else if (this.memoryStore.size >= MAX_L1_ENTRIES) {
      const oldestKey = this.memoryStore.keys().next().value;
      if (oldestKey !== undefined) this.memoryStore.delete(oldestKey);
    }
    this.memoryStore.set(key, {
      value,
      expiresAt: Date.now() + Math.max(1000, ttlMs)
    });
  }

  async onModuleInit() {
    const redisUrl =
      process.env.REDIS_URL ||
      (process.env.REDIS_HOST ? `redis://${process.env.REDIS_HOST}:${process.env.REDIS_PORT || 6379}` : null);

    if (redisUrl) {
      try {
        const client = new Redis(redisUrl, {
          maxRetriesPerRequest: 1,
          enableOfflineQueue: false,
          connectTimeout: 2000,
          enableReadyCheck: true,
          retryStrategy: (times) => Math.min(times * 500, 30_000),
          lazyConnect: true
        });

        client.on('error', (err) => {
          if (this.isRedisAvailable) {
            this.logger.warn(`Redis connection error, falling back to L1 in-memory store: ${err.message}`);
          }
          this.isRedisAvailable = false;
        });

        client.on('ready', () => {
          this.isRedisAvailable = true;
          this.logger.log(`⚡ Connected to Redis L2 cache (prefix: "${this.prefix || 'none'}")`);
          void this.initSubscriber(client);
        });

        client.on('close', () => {
          this.isRedisAvailable = false;
        });

        client.on('end', () => {
          this.isRedisAvailable = false;
        });

        this.redisClient = client;
        await client.connect().catch((err) => {
          this.logger.log(`Redis not available (${err.message}). Using L1 In-Memory Cache (<0.5ms).`);
        });
      } catch (err: any) {
        this.logger.log(`Redis initialization skipped (${err.message}). Running on L1 In-Memory Cache.`);
      }
    } else {
      this.logger.log('⚡ Running on L1 In-Memory Cache Engine (<0.5ms). Set REDIS_URL to enable L2 Redis.');
    }

    this.memoryCleanupInterval = setInterval(() => this.cleanupMemoryStore(), 60_000);
    this.memoryCleanupInterval.unref?.();
  }

  private async initSubscriber(primaryClient: Redis): Promise<void> {
    if (this.subscriberClient) return;
    try {
      const sub = primaryClient.duplicate({ lazyConnect: true });
      sub.on('error', (err) => {
        this.logger.warn(`Redis subscriber warning: ${err.message}`);
      });
      sub.on('message', (channel, raw) => {
        if (channel === this.invalidationChannel) {
          this.handleRemoteInvalidation(raw);
          return;
        }
        const handlers = this.channelHandlers.get(channel);
        if (handlers) {
          for (const handler of handlers) {
            try {
              handler(raw);
            } catch {
              // Isolate subscriber callback errors
            }
          }
        }
      });
      await sub.connect();
      const channels = [this.invalidationChannel, ...this.channelHandlers.keys()];
      if (channels.length > 0) {
        await sub.subscribe(...channels);
      }
      this.subscriberClient = sub;
    } catch (err: any) {
      this.logger.warn(`Redis Pub/Sub subscriber unavailable: ${err?.message || err}`);
    }
  }

  private handleRemoteInvalidation(raw: string): void {
    try {
      const msg = JSON.parse(raw) as { origin?: string; kind?: 'key' | 'pattern'; target?: string };
      if (!msg.target || msg.origin === this.instanceId) return;
      if (msg.kind === 'key') {
        this.memoryStore.delete(msg.target);
        this.inFlightPromises.delete(msg.target);
      } else if (msg.kind === 'pattern') {
        this.clearL1Pattern(msg.target);
      }
    } catch {
      // Ignore malformed pubsub payload
    }
  }

  onModuleDestroy() {
    if (this.memoryCleanupInterval) {
      clearInterval(this.memoryCleanupInterval);
      this.memoryCleanupInterval = null;
    }
    if (this.subscriberClient) {
      this.subscriberClient.disconnect();
      this.subscriberClient = null;
    }
    if (this.redisClient) {
      this.redisClient.disconnect();
      this.redisClient = null;
    }
  }

  private cleanupMemoryStore() {
    const now = Date.now();
    for (const [key, entry] of this.memoryStore.entries()) {
      if (entry.expiresAt <= now) this.memoryStore.delete(key);
    }
    for (const [key, lock] of this.localLocks.entries()) {
      if (lock.expiresAt <= now) this.localLocks.delete(key);
    }
    for (const [key, rl] of this.localRateLimits.entries()) {
      if (rl.resetAt <= now) this.localRateLimits.delete(key);
    }
  }

  getStatus(): CacheStatus {
    return {
      mode: this.isRedisAvailable ? 'L1+L2 Redis' : 'L1 Memory Only',
      redisConnected: this.isRedisAvailable,
      prefix: this.prefix,
      l1Entries: this.memoryStore.size,
      l1Hits: this.l1Hits,
      l2Hits: this.l2Hits,
      misses: this.misses
    };
  }

  /**
   * For unit testing with an injected mock Redis client.
   */
  attachRedisClientForTest(client: Redis | null, available = Boolean(client)): void {
    this.redisClient = client;
    this.isRedisAvailable = available;
  }

  async get<T>(key: string): Promise<T | null> {
    // 1. Fast L1 Memory Cache (<0.1ms)
    const entry = this.memoryStore.get(key);
    if (entry) {
      if (entry.expiresAt > Date.now()) {
        this.l1Hits += 1;
        return entry.value as T;
      }
      this.memoryStore.delete(key);
    }

    // 2. L2 Redis Cache (if available)
    if (this.isRedisAvailable && this.redisClient) {
      try {
        const redisKey = this.prefixed(key);
        const raw = await this.redisClient.get(redisKey);
        if (raw) {
          this.l2Hits += 1;
          const parsed = safeJsonParse<T>(raw);
          const pttl = await this.redisClient.pttl(redisKey).catch(() => MAX_L1_TTL_MS);
          const l1TtlMs = pttl > 0 ? Math.min(pttl, MAX_L1_TTL_MS) : MAX_L1_TTL_MS;
          this.setL1(key, parsed, l1TtlMs);
          return parsed;
        }
      } catch {
        // Fall through to miss
      }
    }

    this.misses += 1;
    return null;
  }

  async set(key: string, value: any, ttlSeconds: number = 300): Promise<void> {
    const ttlMs = Math.max(1000, ttlSeconds * 1000);
    // Keep L1 bounded to min(ttl, 60s) when L2 Redis is active so cross-worker staleness stays minimal
    const l1TtlMs = this.isRedisAvailable ? Math.min(ttlMs, MAX_L1_TTL_MS) : ttlMs;
    this.setL1(key, value, l1TtlMs);

    if (this.isRedisAvailable && this.redisClient) {
      try {
        const serialized = safeJsonStringify(value);
        await this.redisClient.set(this.prefixed(key), serialized, 'EX', Math.max(1, Math.round(ttlSeconds)));
      } catch {
        // Non-blocking L2 failure
      }
    }
  }

  async del(key: string): Promise<void> {
    this.memoryStore.delete(key);
    this.inFlightPromises.delete(key);
    if (this.isRedisAvailable && this.redisClient) {
      try {
        await this.redisClient.unlink(this.prefixed(key));
        await this.redisClient.publish(
          this.invalidationChannel,
          JSON.stringify({ origin: this.instanceId, kind: 'key', target: key })
        );
      } catch {
        // Ignore transient L2 failure
      }
    }
  }

  private clearL1Pattern(pattern: string): void {
    const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
    const regex = new RegExp(`^${escaped}$`);
    for (const key of this.memoryStore.keys()) {
      if (regex.test(key)) this.memoryStore.delete(key);
    }
    for (const key of this.inFlightPromises.keys()) {
      if (regex.test(key)) this.inFlightPromises.delete(key);
    }
  }

  /**
   * Production-safe pattern invalidation using non-blocking SCAN + UNLINK (never KEYS *).
   */
  async delPattern(pattern: string): Promise<void> {
    this.clearL1Pattern(pattern);

    if (this.isRedisAvailable && this.redisClient) {
      try {
        const match = this.prefixed(pattern);
        let cursor = '0';
        do {
          const [nextCursor, keys] = await this.redisClient.scan(cursor, 'MATCH', match, 'COUNT', 200);
          cursor = nextCursor;
          if (keys.length > 0) {
            await this.redisClient.unlink(...keys);
          }
        } while (cursor !== '0');

        await this.redisClient.publish(
          this.invalidationChannel,
          JSON.stringify({ origin: this.instanceId, kind: 'pattern', target: pattern })
        );
      } catch {
        // Ignore transient L2 failure
      }
    }
  }

  /**
   * Cache-Aside Wrapper with Single-Flight Request Coalescing (prevents cache stampede / thundering herd).
   */
  async wrap<T>(key: string, fetchFn: () => Promise<T>, ttlSeconds: number = 300): Promise<T> {
    const cached = await this.get<T>(key);
    if (cached !== null && cached !== undefined) {
      return cached;
    }

    if (this.inFlightPromises.has(key)) {
      return this.inFlightPromises.get(key) as Promise<T>;
    }

    const fetchPromise = (async () => {
      try {
        const fresh = await fetchFn();
        await this.set(key, fresh, ttlSeconds);
        return fresh;
      } finally {
        this.inFlightPromises.delete(key);
      }
    })();

    this.inFlightPromises.set(key, fetchPromise);
    return fetchPromise;
  }

  /**
   * Acquire a distributed lock using atomic SET key token PX ttlMs NX.
   * Returns a unique ownership token if acquired, or null if already held.
   */
  async acquireLock(lockKey: string, ttlMs: number = 60_000): Promise<string | null> {
    const token = randomUUID();
    const safeTtl = Math.max(1000, ttlMs);

    if (this.isRedisAvailable && this.redisClient) {
      try {
        const result = await this.redisClient.set(this.prefixed(lockKey), token, 'PX', safeTtl, 'NX');
        return result === 'OK' ? token : null;
      } catch {
        // Fall back to local lock on transient Redis error
      }
    }

    const now = Date.now();
    const existing = this.localLocks.get(lockKey);
    if (existing && existing.expiresAt > now) {
      return null;
    }
    this.localLocks.set(lockKey, { token, expiresAt: now + safeTtl });
    return token;
  }

  /**
   * Release a distributed lock ONLY if the caller still owns the lock token (atomic Lua script).
   */
  async releaseLock(lockKey: string, token: string): Promise<boolean> {
    if (this.isRedisAvailable && this.redisClient) {
      try {
        const deleted = await this.redisClient.eval(RELEASE_LOCK_LUA, 1, this.prefixed(lockKey), token);
        return Number(deleted) === 1;
      } catch {
        // Fall through to local cleanup
      }
    }

    const existing = this.localLocks.get(lockKey);
    if (existing && existing.token === token) {
      this.localLocks.delete(lockKey);
      return true;
    }
    return false;
  }

  /**
   * Atomic fixed-window rate limiter backed by Redis Lua (with local in-memory fallback).
   */
  async consumeRateLimit(key: string, limit: number, windowSeconds: number): Promise<RateLimitResult> {
    const safeLimit = Math.max(1, limit);
    const windowMs = Math.max(1000, windowSeconds * 1000);

    if (this.isRedisAvailable && this.redisClient) {
      try {
        const [currentRaw, pttlRaw] = (await this.redisClient.eval(
          RATE_LIMIT_LUA,
          1,
          this.prefixed(key),
          String(windowMs)
        )) as [number, number];
        const current = Number(currentRaw);
        const retryAfterSeconds = Math.max(1, Math.ceil(Number(pttlRaw) / 1000));
        return {
          allowed: current <= safeLimit,
          current,
          limit: safeLimit,
          remaining: Math.max(0, safeLimit - current),
          retryAfterSeconds
        };
      } catch {
        // Fall through to local rate limiter (fail-open safety)
      }
    }

    const now = Date.now();
    const existing = this.localRateLimits.get(key);
    if (!existing || existing.resetAt <= now) {
      this.localRateLimits.set(key, { count: 1, resetAt: now + windowMs });
      return {
        allowed: true,
        current: 1,
        limit: safeLimit,
        remaining: Math.max(0, safeLimit - 1),
        retryAfterSeconds: Math.ceil(windowMs / 1000)
      };
    }

    existing.count += 1;
    return {
      allowed: existing.count <= safeLimit,
      current: existing.count,
      limit: safeLimit,
      remaining: Math.max(0, safeLimit - existing.count),
      retryAfterSeconds: Math.max(1, Math.ceil((existing.resetAt - now) / 1000))
    };
  }

  /**
   * Publish a message to a Redis Pub/Sub channel (returns true if sent over Redis).
   */
  async publish(channel: string, payload: string): Promise<boolean> {
    if (this.isRedisAvailable && this.redisClient) {
      try {
        await this.redisClient.publish(this.prefixed(channel), payload);
        return true;
      } catch {
        return false;
      }
    }
    return false;
  }

  /**
   * Subscribe to a Redis Pub/Sub channel (reuses the dedicated subscriber connection).
   */
  subscribe(channel: string, handler: (message: string) => void): () => void {
    const fullChannel = this.prefixed(channel);
    let handlers = this.channelHandlers.get(fullChannel);
    if (!handlers) {
      handlers = new Set();
      this.channelHandlers.set(fullChannel, handlers);
      if (this.subscriberClient) {
        void this.subscriberClient.subscribe(fullChannel).catch(() => {});
      }
    }
    handlers.add(handler);
    return () => {
      handlers?.delete(handler);
      if (handlers && handlers.size === 0) {
        this.channelHandlers.delete(fullChannel);
        if (this.subscriberClient) {
          void this.subscriberClient.unsubscribe(fullChannel).catch(() => {});
        }
      }
    };
  }
}
