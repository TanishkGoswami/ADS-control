import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import type { AuthPrincipal, CreateDeveloperApiKeyInput, CreateDeveloperWebhookInput } from '@ads-control/shared';
import { PrismaService } from '../../common/prisma.service';
import { CacheService } from '../../common/cache/cache.service';

const hash = (value: string) => createHash('sha256').update(value).digest('hex');

@Injectable()
export class DeveloperService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(CacheService) private readonly cache: CacheService
  ) {}

  async listApiKeys(actor: AuthPrincipal) {
    const keys = await this.prisma.developerApiKey.findMany({
      where: { organizationId: actor.organizationId },
      orderBy: { createdAt: 'desc' }
    });
    return keys.map((k) => ({
      id: k.id, name: k.name, keyPrefix: k.keyPrefix, scopes: k.scopes, status: k.status,
      lastUsedAt: k.lastUsedAt, expiresAt: k.expiresAt, createdAt: k.createdAt
    }));
  }

  async createApiKey(actor: AuthPrincipal, input: CreateDeveloperApiKeyInput) {
    if (!input.name?.trim()) throw new BadRequestException('Name is required');
    if (!input.scopes?.length) throw new BadRequestException('At least one scope is required');
    const raw = `ads_${randomBytes(24).toString('base64url')}`;
    const keyHash = hash(raw);
    const keyPrefix = raw.slice(0, 12);
    const created = await this.prisma.developerApiKey.create({
      data: { organizationId: actor.organizationId, createdByUserId: actor.userId, name: input.name.trim(), keyPrefix, keyHash, scopes: input.scopes, expiresAt: input.expiresAt ? new Date(input.expiresAt) : null, status: 'ACTIVE' }
    });
    await this.prisma.auditLog.create({ data: { organizationId: actor.organizationId, actorUserId: actor.userId, action: 'DEVELOPER_API_KEY_CREATED', entityType: 'DEVELOPER_API_KEY', entityId: created.id, newState: { name: created.name, scopes: created.scopes, keyPrefix } } });
    await this.cache.delPattern('auth:*');
    return { apiKey: { id: created.id, name: created.name, keyPrefix: created.keyPrefix, scopes: created.scopes, status: created.status, lastUsedAt: created.lastUsedAt, expiresAt: created.expiresAt, createdAt: created.createdAt }, secret: raw, warning: 'Copy this key now. It will not be shown again.' };
  }

  async revokeApiKey(actor: AuthPrincipal, id: string) {
    const key = await this.prisma.developerApiKey.findFirst({ where: { id, organizationId: actor.organizationId } });
    if (!key) throw new NotFoundException('API key not found');
    const updated = await this.prisma.developerApiKey.update({ where: { id: key.id }, data: { status: 'REVOKED', revokedAt: new Date() } });
    await this.prisma.auditLog.create({ data: { organizationId: actor.organizationId, actorUserId: actor.userId, action: 'DEVELOPER_API_KEY_REVOKED', entityType: 'DEVELOPER_API_KEY', entityId: key.id, previousState: { status: key.status }, newState: { status: updated.status } } });
    await this.cache.delPattern('auth:*');
    return { ok: true };
  }

  async listWebhooks(actor: AuthPrincipal) {
    return this.prisma.developerWebhook.findMany({ where: { organizationId: actor.organizationId }, orderBy: { createdAt: 'desc' }, select: { id: true, name: true, url: true, events: true, status: true, lastDeliveredAt: true, lastFailureAt: true, createdAt: true, apiKeyId: true } });
  }

  async createWebhook(actor: AuthPrincipal, input: CreateDeveloperWebhookInput) {
    const secret = `whsec_${randomBytes(24).toString('base64url')}`;
    const created = await this.prisma.developerWebhook.create({ data: { organizationId: actor.organizationId, apiKeyId: input.apiKeyId || null, name: input.name.trim(), url: input.url.trim(), secretHash: hash(secret), events: input.events, status: 'ACTIVE' }, select: { id: true, name: true, url: true, events: true, status: true, createdAt: true, apiKeyId: true } });
    await this.prisma.auditLog.create({ data: { organizationId: actor.organizationId, actorUserId: actor.userId, action: 'DEVELOPER_WEBHOOK_CREATED', entityType: 'DEVELOPER_WEBHOOK', entityId: created.id, newState: { name: created.name, url: created.url, events: created.events } } });
    return { webhook: created, signingSecret: secret, warning: 'Copy this signing secret now. It will not be shown again.' };
  }

  async deleteWebhook(actor: AuthPrincipal, id: string) {
    const row = await this.prisma.developerWebhook.findFirst({ where: { id, organizationId: actor.organizationId } });
    if (!row) throw new NotFoundException('Webhook not found');
    await this.prisma.developerWebhook.delete({ where: { id: row.id } });
    await this.prisma.auditLog.create({ data: { organizationId: actor.organizationId, actorUserId: actor.userId, action: 'DEVELOPER_WEBHOOK_DELETED', entityType: 'DEVELOPER_WEBHOOK', entityId: row.id, previousState: { name: row.name, url: row.url } } });
    return { ok: true };
  }
}
