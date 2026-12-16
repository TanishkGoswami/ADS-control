import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Subject, Observable } from 'rxjs';
import { filter } from 'rxjs/operators';
import { CacheService } from '../../common/cache/cache.service';

export interface RealtimeEvent {
  type: string;
  payload?: any;
  timestamp: number;
}

const REALTIME_CHANNEL = 'realtime:events';

@Injectable()
export class RealtimeService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RealtimeService.name);
  private readonly instanceId = randomUUID().slice(0, 8);
  private readonly eventStream$ = new Subject<RealtimeEvent>();
  private unsubscribeRedis: (() => void) | null = null;

  constructor(@Optional() @Inject(CacheService) private readonly cache?: CacheService) {}

  onModuleInit() {
    if (typeof this.cache?.subscribe === 'function') {
      this.unsubscribeRedis = this.cache.subscribe(REALTIME_CHANNEL, (raw) => {
        try {
          const envelope = JSON.parse(raw) as { origin?: string; event?: RealtimeEvent };
          if (!envelope?.event || envelope.origin === this.instanceId) return;
          this.eventStream$.next(envelope.event);
        } catch {
          // Ignore malformed pubsub payload
        }
      });
    }
  }

  onModuleDestroy() {
    if (this.unsubscribeRedis) {
      this.unsubscribeRedis();
      this.unsubscribeRedis = null;
    }
  }

  /**
   * Broadcast an event to all connected SSE clients on this instance and across sibling instances via Redis Pub/Sub.
   */
  broadcast(type: string, payload: any = {}) {
    const event: RealtimeEvent = {
      type,
      payload,
      timestamp: Date.now()
    };
    this.logger.log(`📢 Realtime broadcast: ${type}`);
    this.eventStream$.next(event);

    if (typeof this.cache?.publish === 'function') {
      void this.cache.publish(REALTIME_CHANNEL, JSON.stringify({ origin: this.instanceId, event })).catch(() => {});
    }
  }

  /**
   * Returns the observable event stream
   */
  getStream(): Observable<RealtimeEvent> {
    return this.eventStream$.asObservable();
  }

  /**
   * Filter stream by specific event types
   */
  getFilteredStream(types: string[]): Observable<RealtimeEvent> {
    return this.eventStream$.pipe(
      filter((e) => types.includes(e.type))
    );
  }
}
