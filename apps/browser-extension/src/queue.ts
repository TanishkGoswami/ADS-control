export interface QueueStore { get(key: string): Promise<Record<string, unknown>>; set(value: Record<string, unknown>): Promise<void>; }
export interface QueueEnvelope { id: string; sessionId: string; idempotencyKey: string; payload: Record<string, unknown>; createdAt: number; attempts: number; nextAttemptAt: number; }

const KEY = 'topupEventQueue';
const MAX_ITEMS = 100;
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export class DurableEventQueue {
  private draining = false;
  private writeTail: Promise<void> = Promise.resolve();
  private readonly store: QueueStore;
  private readonly now: () => number;
  private readonly random: () => number;
  constructor(store: QueueStore, now = () => Date.now(), random = Math.random) { this.store = store; this.now = now; this.random = random; }
  async list(): Promise<QueueEnvelope[]> { const value = await this.store.get(KEY); return Array.isArray(value[KEY]) ? value[KEY] as QueueEnvelope[] : []; }
  private update(transform: (items: QueueEnvelope[]) => QueueEnvelope[]): Promise<void> {
    const write = this.writeTail.then(async () => {
      await this.store.set({ [KEY]: transform(await this.list()) });
    });
    this.writeTail = write.catch(() => undefined);
    return write;
  }

  async enqueue(input: Omit<QueueEnvelope, 'createdAt' | 'attempts' | 'nextAttemptAt'>): Promise<void> {
    await this.update((items) => {
      const now = this.now();
      const retained = items.filter((item) => now - item.createdAt < MAX_AGE_MS);
      if (retained.some((item) => item.id === input.id)) return retained;
      return [...retained, { ...input, createdAt: now, attempts: 0, nextAttemptAt: now }].slice(-MAX_ITEMS);
    });
  }

  clear(): Promise<void> {
    return this.update(() => []);
  }

  async drain(send: (item: QueueEnvelope) => Promise<void>): Promise<{ sent: number; paused: boolean }> {
    if (this.draining) return { sent: 0, paused: false };
    this.draining = true;
    let sent = 0; let paused = false;
    try {
      await this.writeTail;
      const now = this.now();
      const source = (await this.list()).filter(item => now - item.createdAt < MAX_AGE_MS);
      const updates = new Map<string, QueueEnvelope | null>();
      for (let index = 0; index < source.length; index += 1) {
        const item = source[index];
        if (item.nextAttemptAt > now) continue;
        try { await send(item); sent += 1; updates.set(item.id, null); }
        catch (error: any) {
          if (error?.status === 401 || error?.status === 403) { paused = true; break; }
          const attempts = item.attempts + 1;
          updates.set(item.id, { ...item, attempts, nextAttemptAt: now + Math.min(15 * 60_000, 2 ** attempts * 5_000) + Math.floor(this.random() * 1_000) });
        }
      }
      await this.update((items) => items.flatMap((item) => {
        if (now - item.createdAt >= MAX_AGE_MS) return [];
        const update = updates.get(item.id);
        return update === null ? [] : [update ?? item];
      }));
      return { sent, paused };
    } finally { this.draining = false; }
  }
}
