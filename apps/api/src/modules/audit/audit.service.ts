import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../common/prisma.service';

@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  async getLogs(organizationId?: string, limit = 100) {
    const orgId = organizationId || (await this.prisma.resolveOrgId());
    const logs = await this.prisma.auditLog.findMany({
      where: { organizationId: orgId },
      orderBy: { createdAt: 'desc' },
      take: limit
    });

    const actorIds = Array.from(
      new Set(logs.map((l) => l.actorUserId).filter((id): id is string => Boolean(id)))
    );

    if (actorIds.length === 0) {
      return logs.map((l) => ({ ...l, actor: null }));
    }

    const users = await this.prisma.userProfile.findMany({
      where: { id: { in: actorIds } },
      select: { id: true, name: true, email: true, role: true }
    });
    const actorMap = new Map(users.map((u) => [u.id, u]));

    return logs.map((l) => ({
      ...l,
      actor: l.actorUserId ? actorMap.get(l.actorUserId) || null : null
    }));
  }
}
