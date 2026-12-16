import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { CacheService, safeJsonParse, safeJsonStringify } from '../src/common/cache/cache.service';

describe('CacheService (L1 + L2 Redis production patterns)', () => {
  it('round-trips BigInt minor units cleanly via safeJsonStringify/safeJsonParse', () => {
    const payload = { balanceMinor: 12500050n, nested: { amount: 0n, name: 'INR' } };
    const decoded = safeJsonParse<typeof payload>(safeJsonStringify(payload));
    assert.equal(decoded.balanceMinor, 12500050n);
    assert.equal(decoded.nested.amount, 0n);
    assert.equal(decoded.nested.name, 'INR');
  });

  it('coalesces concurrent wrap() calls onto a single DB fetch (cache stampede protection)', async () => {
    const cache = new CacheService();
    let dbCalls = 0;
    const fetch = async () => {
      dbCalls += 1;
      await new Promise((r) => setTimeout(r, 15));
      return { totalMinor: 50000n };
    };

    const results = await Promise.all([
      cache.wrap('reports:kpi', fetch, 60),
      cache.wrap('reports:kpi', fetch, 60),
      cache.wrap('reports:kpi', fetch, 60),
      cache.wrap('reports:kpi', fetch, 60)
    ]);

    assert.equal(dbCalls, 1);
    for (const item of results) assert.equal(item.totalMinor, 50000n);
    const hit = await cache.wrap('reports:kpi', fetch, 60);
    assert.equal(dbCalls, 1);
    assert.equal(hit.totalMinor, 50000n);
    assert.equal(cache.getStatus().l1Hits >= 1, true);
  });

  it('enforces distributed lock mutual exclusion and owner-token verification', async () => {
    const cache = new CacheService();
    const tokenA = await cache.acquireLock('lock:meta-sync:org-1', 30_000);
    assert.ok(tokenA);
    const tokenB = await cache.acquireLock('lock:meta-sync:org-1', 30_000);
    assert.equal(tokenB, null);

    // Wrong owner token cannot release Worker A's lock
    assert.equal(await cache.releaseLock('lock:meta-sync:org-1', 'wrong-token'), false);
    assert.equal(await cache.acquireLock('lock:meta-sync:org-1', 30_000), null);

    // Correct owner token releases lock so next worker can acquire it
    assert.equal(await cache.releaseLock('lock:meta-sync:org-1', tokenA!), true);
    const tokenC = await cache.acquireLock('lock:meta-sync:org-1', 30_000);
    assert.ok(tokenC);
  });

  it('rate limits after configured attempts and returns retryAfterSeconds', async () => {
    const cache = new CacheService();
    const first = await cache.consumeRateLimit('rl:login:test@example.com', 2, 60);
    assert.equal(first.allowed, true);
    assert.equal(first.remaining, 1);

    const second = await cache.consumeRateLimit('rl:login:test@example.com', 2, 60);
    assert.equal(second.allowed, true);
    assert.equal(second.remaining, 0);

    const third = await cache.consumeRateLimit('rl:login:test@example.com', 2, 60);
    assert.equal(third.allowed, false);
    assert.equal(third.remaining, 0);
    assert.ok(third.retryAfterSeconds >= 1);
  });

  it('uses non-blocking SCAN + UNLINK (never KEYS) and atomic SET NX PX / Lua on Redis client', async () => {
    const cache = new CacheService();
    const commands: string[] = [];
    const store = new Map<string, string>();

    const mockRedis: any = {
      keys: () => { throw new Error('Blocking KEYS command must never be called in production'); },
      get: async (k: string) => { commands.push(`GET ${k}`); return store.get(k) ?? null; },
      pttl: async () => 30_000,
      set: async (k: string, v: string, ...args: any[]) => {
        commands.push(`SET ${k} ${args.join(' ')}`);
        if (args.includes('NX') && store.has(k)) return null;
        store.set(k, v);
        return 'OK';
      },
      scan: async (_cursor: string, _m: string, pattern: string) => {
        commands.push(`SCAN ${pattern}`);
        const prefix = pattern.replace(/\*$/, '');
        return ['0', [...store.keys()].filter((k) => k.startsWith(prefix))];
      },
      unlink: async (...keys: string[]) => {
        commands.push(`UNLINK ${keys.join(',')}`);
        for (const k of keys) store.delete(k);
        return keys.length;
      },
      publish: async (ch: string) => { commands.push(`PUBLISH ${ch}`); return 1; },
      eval: async (script: string, _numKeys: number, key: string, arg1: string) => {
        if (script.includes('DEL')) {
          commands.push(`EVAL_UNLOCK ${key}`);
          if (store.get(key) === arg1) {
            store.delete(key);
            return 1;
          }
          return 0;
        }
        commands.push(`EVAL_RATELIMIT ${key}`);
        const next = Number(store.get(key) || '0') + 1;
        store.set(key, String(next));
        return [next, Number(arg1)];
      }
    };

    cache.attachRedisClientForTest(mockRedis, true);
    assert.equal(cache.getStatus().mode, 'L1+L2 Redis');

    await cache.set('meta:accounts:1', { count: 10n }, 60);
    await cache.delPattern('meta:*');
    assert.ok(commands.some((c) => c.startsWith('SCAN adscontrol:meta:*')));
    assert.ok(commands.some((c) => c.startsWith('UNLINK adscontrol:meta:accounts:1')));

    const lock = await cache.acquireLock('lock:sync:1', 5000);
    assert.ok(lock);
    assert.ok(commands.some((c) => c.includes('SET adscontrol:lock:sync:1 PX 5000 NX')));
    assert.equal(await cache.releaseLock('lock:sync:1', 'wrong'), false);
    assert.equal(await cache.releaseLock('lock:sync:1', lock!), true);

    const rl = await cache.consumeRateLimit('rl:login:a', 1, 60);
    assert.equal(rl.allowed, true);
    const rl2 = await cache.consumeRateLimit('rl:login:a', 1, 60);
    assert.equal(rl2.allowed, false);
  });
});
