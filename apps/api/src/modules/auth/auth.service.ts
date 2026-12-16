import { ConflictException, HttpException, HttpStatus, Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import type { AuthPrincipal, ExtensionPairingClaimInput } from '@ads-control/shared';
import * as bcrypt from 'bcryptjs';
import { Prisma } from '@prisma/client';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { PrismaService } from '../../common/prisma.service';
import { CacheService } from '../../common/cache/cache.service';
import { hashBearerToken } from '../../common/auth.guard';
import { RealtimeService } from '../realtime/realtime.service';

export interface LoginDto { emailOrUsername: string; password?: string; companySlug?: string; }
const WEB_SESSION_MS = 12 * 60 * 60 * 1000;
const DEVICE_SESSION_MS = 30 * 24 * 60 * 60 * 1000;
const PAIRING_MS = 5 * 60 * 1000;
const opaqueToken = () => randomBytes(32).toString('base64url');

@Injectable()
export class AuthService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(CacheService) private readonly cache: CacheService,
    @Inject(RealtimeService) private readonly realtime: RealtimeService
  ) {}

  async login(dto: LoginDto) {
    const input = typeof dto?.emailOrUsername === 'string' ? dto.emailOrUsername.trim() : '';
    const password = typeof dto?.password === 'string' ? dto.password.trim() : '';
    if (input && typeof this.cache?.consumeRateLimit === 'function') {
      const rl = await this.cache.consumeRateLimit(`rl:login:${input.toLowerCase()}`, 20, 300);
      if (!rl.allowed) {
        throw new HttpException(`Too many login attempts. Try again in ${rl.retryAfterSeconds}s.`, HttpStatus.TOO_MANY_REQUESTS);
      }
    }
    if (!input || input.length > 254 || !password || password === 'demo123' || Buffer.byteLength(password) > 72) {
      throw new UnauthorizedException('Invalid email or password');
    }
    const orgId = await this.prisma.resolveOrgId();
    const org = await this.prisma.organization.findUnique({ where: { id: orgId } });
    if (!org || org.status !== 'ACTIVE') throw new UnauthorizedException('Organization is inactive');
    const exactEmail = await this.prisma.userProfile.findFirst({
      where: { organizationId: orgId, email: { equals: input, mode: 'insensitive' } }
    });
    let user = exactEmail ?? await this.prisma.userProfile.findFirst({
      where: {
        organizationId: orgId,
        role: { not: 'CLIENT' },
        OR: [
          { name: { equals: input, mode: 'insensitive' } },
          { authUserId: { equals: input, mode: 'insensitive' } }
        ]
      }
    });

    const email = process.env.ADS_CONTROL_BOOTSTRAP_ADMIN_EMAIL?.trim().toLowerCase();
    const bootstrapPassword = Buffer.from(process.env.ADS_CONTROL_BOOTSTRAP_ADMIN_PASSWORD ?? '');
    const suppliedPassword = Buffer.from(password);
    const useBootstrap = email && input.toLowerCase() === email && bootstrapPassword.length >= 12 &&
      bootstrapPassword.length === suppliedPassword.length && timingSafeEqual(bootstrapPassword, suppliedPassword);

    if (useBootstrap && (!user?.passwordHash || await bcrypt.compare('demo123', user.passwordHash))) {
      const passwordHash = await bcrypt.hash(password, 12);
      user = await this.prisma.$transaction(async (tx) => {
        const existing = await tx.userProfile.findFirst({
          where: { organizationId: orgId, email: { equals: email, mode: 'insensitive' } }
        });
        const otherAdmins = await tx.userProfile.count({
          where: {
            organizationId: orgId, role: 'ADMIN', passwordHash: { not: null },
            ...(existing && { id: { not: existing.id } })
          }
        });
        if (otherAdmins) throw new UnauthorizedException('Invalid email or password');
        if (existing) {
          if (existing.role !== 'ADMIN' || existing.status !== 'ACTIVE' ||
              (existing.passwordHash && !(await bcrypt.compare('demo123', existing.passwordHash)))) {
            throw new UnauthorizedException('Invalid email or password');
          }
          const admin = await tx.userProfile.update({ where: { id: existing.id }, data: { passwordHash } });
          await tx.webSession.updateMany({ where: { userId: admin.id, revokedAt: null }, data: { revokedAt: new Date() } });
          return admin;
        }
        return tx.userProfile.create({
          data: {
            organizationId: orgId,
            authUserId: `user-${randomBytes(12).toString('hex')}`,
            name: 'Administrator',
            email,
            passwordHash,
            role: 'ADMIN'
          }
        });
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }).catch((error) => {
        if (error instanceof Prisma.PrismaClientKnownRequestError && ['P2002', 'P2034'].includes(error.code)) {
          throw new UnauthorizedException('Sign in again with your credentials');
        }
        throw error;
      });
    }

    if (!user || user.status !== 'ACTIVE' || !user.passwordHash || !(await bcrypt.compare(password, user.passwordHash))) {
      throw new UnauthorizedException('Invalid email or password');
    }
    if (user.role === 'CLIENT' && !await this.prisma.client.findFirst({
      where: { id: user.clientId ?? '', organizationId: orgId, status: 'ACTIVE' }, select: { id: true }
    })) throw new UnauthorizedException('Client account is inactive');

    const token = opaqueToken();
    const tokenHash = hashBearerToken(token);
    const expiresAt = new Date(Date.now() + WEB_SESSION_MS);
    await this.prisma.$transaction(async (tx) => {
      const updated = await tx.userProfile.updateMany({
        where: { id: user.id, passwordHash: user.passwordHash, status: 'ACTIVE' },
        data: { lastLoginAt: new Date() }
      });
      if (!updated.count) throw new UnauthorizedException('Invalid email or password');
      await tx.webSession.create({ data: { organizationId: orgId, userId: user.id, tokenHash, expiresAt } });
      await tx.auditLog.create({ data: { organizationId: orgId, actorUserId: user.id, action: 'USER_LOGIN', entityType: 'WEB_SESSION', entityId: user.id, newState: { expiresAt } } });
    });

    const actor: AuthPrincipal = {
      userId: user.id,
      organizationId: orgId,
      role: user.role as any,
      sessionKind: 'WEB'
    };
    if (actor.role !== 'CLIENT') await this.cache.set(`auth:session:${tokenHash}`, actor, 300);
    await this.cache.set(`auth:user:${user.id}`, this.toUser(user), 300);

    this.realtime.broadcast('USERS_UPDATED', { organizationId: orgId, userId: user.id });

    return { token, expiresAt, user: this.toUser(user), organization: { id: org.id, name: org.name, slug: org.slug, defaultCurrency: org.defaultCurrency } };
  }

  async getCurrentUser(actor: AuthPrincipal) {
    return this.cache.wrap(`auth:user:${actor.userId}`, async () => {
      const user = await this.prisma.userProfile.findFirst({ where: { id: actor.userId, organizationId: actor.organizationId, status: 'ACTIVE' } });
      if (!user) throw new UnauthorizedException('User session not found');
      return this.toUser(user);
    }, 300);
  }

  async createPairing(actor: AuthPrincipal) {
    if (actor.sessionKind !== 'WEB') throw new UnauthorizedException('Web session required');
    const code = randomBytes(9).toString('base64url');
    const expiresAt = new Date(Date.now() + PAIRING_MS);
    await this.prisma.extensionPairingChallenge.create({ data: { organizationId: actor.organizationId, userId: actor.userId, codeHash: hashBearerToken(code), expiresAt } });
    return { code, expiresAt };
  }

  async claimPairing(input: ExtensionPairingClaimInput) {
    if (typeof this.cache?.consumeRateLimit === 'function') {
      const rl = await this.cache.consumeRateLimit(`rl:pairing-claim:${(input.deviceName || 'ext').slice(0, 32).toLowerCase()}`, 20, 300);
      if (!rl.allowed) {
        throw new HttpException(`Too many pairing attempts. Try again in ${rl.retryAfterSeconds}s.`, HttpStatus.TOO_MANY_REQUESTS);
      }
    }
    const now = new Date();
    const codeHash = hashBearerToken(input.code);
    return this.prisma.$transaction(async (tx) => {
      const challenge = await tx.extensionPairingChallenge.findUnique({ where: { codeHash }, include: { user: true, organization: true } });
      if (!challenge || challenge.expiresAt <= now) throw new UnauthorizedException('Pairing code is invalid or expired');
      if (challenge.consumedAt) throw new ConflictException('Pairing code has already been used');
      if (challenge.user.status !== 'ACTIVE' || challenge.organization.status !== 'ACTIVE') throw new UnauthorizedException('Pairing owner is inactive');
      const consumed = await tx.extensionPairingChallenge.updateMany({ where: { id: challenge.id, consumedAt: null }, data: { consumedAt: now } });
      if (consumed.count !== 1) throw new ConflictException('Pairing code has already been used');
      const token = opaqueToken();
      const expiresAt = new Date(Date.now() + DEVICE_SESSION_MS);
      const device = await tx.extensionDevice.create({ data: { organizationId: challenge.organizationId, userId: challenge.userId, tokenHash: hashBearerToken(token), name: input.deviceName, version: input.extensionVersion, expiresAt, lastSeenAt: now } });
      return { token, expiresAt, deviceId: device.id, organizationId: challenge.organizationId };
    }).then(async (paired) => {
      if (typeof this.cache?.delPattern === 'function') {
        await this.cache.delPattern(`meta-funding:${paired.organizationId}:*`);
      }
      return paired;
    });
  }

  async heartbeat(actor: AuthPrincipal, extensionVersion: string) {
    if (actor.sessionKind !== 'EXTENSION' || !actor.deviceId) throw new UnauthorizedException('Extension session required');
    const now = new Date();
    const expiresAt = new Date(now.getTime() + DEVICE_SESSION_MS);
    const device = await this.prisma.extensionDevice.update({ where: { id: actor.deviceId }, data: { lastSeenAt: now, expiresAt, version: extensionVersion } });
    return { deviceId: device.id, status: 'ACTIVE', lastSeenAt: device.lastSeenAt, expiresAt: device.expiresAt };
  }

  async revokeDevice(actor: AuthPrincipal, deviceId: string) {
    const result = await this.prisma.extensionDevice.updateMany({ where: { id: deviceId, organizationId: actor.organizationId, userId: actor.userId, revokedAt: null }, data: { revokedAt: new Date() } });
    if (result.count !== 1) throw new UnauthorizedException('Device not found or already revoked');
    await this.cache.delPattern('auth:*');
    await this.cache.delPattern(`meta-funding:${actor.organizationId}:*`);
    return { revoked: true };
  }

  private toUser(user: { id: string; name: string; email: string; role: string; status: string }) { return { id: user.id, name: user.name, email: user.email, role: user.role, status: user.status }; }
}
