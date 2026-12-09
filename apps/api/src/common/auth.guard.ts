import { CanActivate, ExecutionContext, Inject, Injectable, UnauthorizedException, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { AuthPrincipal } from '@ads-control/shared';
import { createHash } from 'node:crypto';
import { PrismaService } from './prisma.service';
import { CacheService } from './cache/cache.service';
import { IS_PUBLIC_KEY } from './public.decorator';

export const hashBearerToken = (token: string) => createHash('sha256').update(token).digest('hex');

// In-memory debounce map to prevent writing to DB on every 10ms HTTP request
const lastSeenDebounce = new Map<string, number>();
const DEBOUNCE_INTERVAL_MS = 5 * 60 * 1000; // 5 minutes
const SESSION_CACHE_TTL_SECONDS = 300; // 5 minutes (invalidated on logout/revoke/user update)

@Injectable()
export class AuthGuard implements CanActivate {
  private readonly inFlightLookups = new Map<string, Promise<AuthPrincipal>>();

  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(CacheService) private readonly cache: CacheService
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [context.getHandler(), context.getClass()])) return true;

    const request = context.switchToHttp().getRequest<any>();
    const path = String(request.path || request.url || '');
    if (path === '/api/docs' || path.startsWith('/api/docs/') || path === '/api/docs-json' || path === '/api/docs-yaml') return true;

    const header = request.headers?.authorization;
    if (typeof header !== 'string' || !header.startsWith('Bearer ')) throw new UnauthorizedException('Valid bearer token required');
    const token = header.slice(7).trim();
    if (!token) throw new UnauthorizedException('Valid bearer token required');

    const tokenHash = hashBearerToken(token);
    const sessionCacheKey = `auth:session:${tokenHash}`;

    // 1. Check ultra-fast L1/L2 cache first (<0.5ms)
    const cachedActor = await this.cache.get<AuthPrincipal>(sessionCacheKey);
    if (cachedActor && cachedActor.role !== 'CLIENT') return this.authorize(context, cachedActor);

    // 2. Single-flight DB lookup so parallel page-load requests share 1 DB query (no cache stampede)
    let lookup = this.inFlightLookups.get(tokenHash);
    if (!lookup) {
      lookup = this.resolveActorFromDb(tokenHash, sessionCacheKey).finally(() => {
        this.inFlightLookups.delete(tokenHash);
      });
      this.inFlightLookups.set(tokenHash, lookup);
    }

    const actor = await lookup;
    return this.authorize(context, actor);
  }

  private async resolveActorFromDb(tokenHash: string, sessionCacheKey: string): Promise<AuthPrincipal> {
    const now = new Date();
    const webSession = await this.prisma.webSession.findUnique({
      where: { tokenHash },
      include: { user: { include: { client: true } }, organization: true }
    });

    let actor: AuthPrincipal | undefined;
    if (webSession && !webSession.revokedAt && webSession.expiresAt > now && webSession.user.status === 'ACTIVE' && webSession.organization.status === 'ACTIVE') {
      if (webSession.user.role === 'CLIENT' &&
          (webSession.user.client?.status !== 'ACTIVE' || webSession.user.client.organizationId !== webSession.organizationId)) {
        throw new UnauthorizedException('Client account is inactive');
      }
      actor = { userId: webSession.userId, organizationId: webSession.organizationId, role: webSession.user.role, sessionKind: 'WEB' };

      // Debounce DB write for lastSeenAt asynchronously
      const lastUpdated = lastSeenDebounce.get(webSession.id) || 0;
      if (Date.now() - lastUpdated > DEBOUNCE_INTERVAL_MS) {
        lastSeenDebounce.set(webSession.id, Date.now());
        this.prisma.webSession.update({ where: { id: webSession.id }, data: { lastSeenAt: now } }).catch(() => {});
      }
    } else {
      const device = await this.prisma.extensionDevice.findUnique({
        where: { tokenHash },
        include: { user: true, organization: true }
      });
      if (device && device.user.role !== 'CLIENT' && !device.revokedAt && device.expiresAt > now && device.user.status === 'ACTIVE' && device.organization.status === 'ACTIVE') {
        actor = { userId: device.userId, organizationId: device.organizationId, role: device.user.role, sessionKind: 'EXTENSION', deviceId: device.id };
      }
    }

    if (!actor) throw new UnauthorizedException('Session is expired, revoked, or inactive');

    // 3. Cache valid non-client session in L1+L2 Redis
    if (actor.role !== 'CLIENT') await this.cache.set(sessionCacheKey, actor, SESSION_CACHE_TTL_SECONDS);
    return actor;
  }

  private authorize(context: ExecutionContext, actor: AuthPrincipal): boolean {
    const targets = [context.getHandler(), context.getClass()];
    if ((actor.role === 'CLIENT' && !this.reflector.getAllAndOverride('auth:client-allowed', targets)) ||
        (this.reflector.getAllAndOverride('auth:admin-only', targets) && (actor.role !== 'ADMIN' || actor.sessionKind !== 'WEB'))) {
      throw new ForbiddenException('Access denied');
    }
    context.switchToHttp().getRequest().actor = actor;
    return true;
  }
}

