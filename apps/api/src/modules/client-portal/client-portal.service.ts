import {
  BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, ServiceUnavailableException
} from '@nestjs/common';
import type { AuthPrincipal } from '@ads-control/shared';
import { Prisma } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { randomUUID } from 'node:crypto';
import { CacheService } from '../../common/cache/cache.service';
import { PrismaService } from '../../common/prisma.service';

const MAX_CAMPAIGNS = 20;
const accountInclude = { businessPortfolio: { include: { metaConnection: true } } } as const;
type Account = Prisma.AdAccountGetPayload<{ include: typeof accountInclude }>;
type GraphPage<T> = { data: T[]; paging?: { next?: string; cursors?: { after?: string } } };
type GraphCampaign = {
  id: string;
  name: string;
  account_id: string;
  effective_status: string;
  daily_budget?: string;
  lifetime_budget?: string;
  budget_remaining?: string;
};
type DailySpend = { date: string; spend: number };
type CampaignTotals = {
  spend: number; impressions: number; linkClicks: number; reach: number | null;
  results: Record<string, number | null>;
};
type CampaignReport = {
  name: string; status: string | null; checkedAt: string | null; daily: DailySpend[]; totals: CampaignTotals | null;
  reporting: 'available' | 'empty' | 'unavailable';
  hasDisapprovedAd: boolean;
  dailyBudgetMinor?: string | null;
  lifetimeBudgetMinor?: string | null;
  budgetRemainingMinor?: string | null;
};
type Insight = {
  date_start: string;
  spend?: string;
  impressions?: string;
  reach?: string;
  inline_link_clicks?: string;
  actions?: { action_type: string; value: string }[];
};

const reportFields = 'spend,impressions,reach,inline_link_clicks,actions';
const resultActions = {
  leads: ['lead', 'onsite_conversion.lead_grouped', 'offsite_conversion.fb_pixel_lead'],
  purchases: ['purchase', 'omni_purchase', 'offsite_conversion.fb_pixel_purchase'],
  conversations: ['onsite_conversion.messaging_conversation_started_7d']
};

@Injectable()
export class ClientPortalService {
  constructor(private readonly prisma: PrismaService, private readonly cache: CacheService) {}

  private accountScope(actor: AuthPrincipal): Prisma.AdAccountWhereInput {
    return {
      organizationId: actor.organizationId,
      ...(actor.role === 'ADS_MANAGER' && {
        OR: [
          { userAccess: { some: { userId: actor.userId } } },
          { businessPortfolio: { metaConnection: { userId: actor.userId } } },
          { businessPortfolio: { userAccess: { some: { userId: actor.userId } } } }
        ]
      })
    };
  }

  private async managedClient(db: Prisma.TransactionClient, actor: AuthPrincipal, id: string) {
    if (actor.sessionKind !== 'WEB' || !['ADMIN', 'ADS_MANAGER'].includes(actor.role)) {
      throw new ForbiddenException('Admin or Ads Manager access required');
    }
    const client = await db.client.findFirst({
      where: { id, organizationId: actor.organizationId },
      include: {
        portalUser: { select: { id: true, email: true, role: true, status: true, organizationId: true } },
        portalCampaigns: {
          orderBy: { name: 'asc' },
          select: { id: true, name: true, metaCampaignId: true, adAccountId: true }
        }
      }
    });
    if (!client) throw new NotFoundException('Client not found');
    if (client.portalUser && (client.portalUser.role !== 'CLIENT' || client.portalUser.organizationId !== actor.organizationId)) {
      throw new ForbiddenException('Client login is unavailable');
    }
    const assignedIds = [...new Set(client.portalCampaigns.map((campaign) => campaign.adAccountId))];
    if (assignedIds.length && await db.adAccount.count({
      where: { ...this.accountScope(actor), id: { in: assignedIds } }
    }) !== assignedIds.length) throw new ForbiddenException('An admin or manager with access to all assigned ad accounts must manage this portal');
    return client;
  }

  async settings(actor: AuthPrincipal, id: string) {
    const client = await this.managedClient(this.prisma, actor, id);
    const accounts = await this.prisma.adAccount.findMany({
      where: { ...this.accountScope(actor), metaAdAccountId: { not: '' } },
      select: { id: true, name: true, metaAdAccountId: true },
      orderBy: { name: 'asc' }
    });
    return {
      login: client.portalUser && { email: client.portalUser.email, status: client.portalUser.status },
      campaigns: client.portalCampaigns,
      accounts
    };
  }

  async saveLogin(actor: AuthPrincipal, id: string, email: string, password: string) {
    if (password !== password.trim() || Buffer.byteLength(password) > 72) {
      throw new BadRequestException('Use a password without leading or trailing spaces and no longer than 72 bytes');
    }
    await this.managedClient(this.prisma, actor, id);
    const passwordHash = await bcrypt.hash(password, 12);
    return this.change(async (tx) => {
      const client = await this.managedClient(tx, actor, id);
      if (client.status !== 'ACTIVE') throw new ConflictException('Activate the client before enabling portal access');
      const normalizedEmail = email.trim().toLowerCase();
      const existing = await tx.userProfile.findFirst({
        where: { organizationId: actor.organizationId, email: { equals: normalizedEmail, mode: 'insensitive' } }
      });
      if (existing && existing.id !== client.portalUser?.id) throw new ConflictException('That email already has a login');
      const data = { name: client.name, email: normalizedEmail, passwordHash, status: 'ACTIVE' };
      const login = client.portalUser
        ? await tx.userProfile.update({ where: { id: client.portalUser.id }, data })
        : await tx.userProfile.create({
          data: { ...data, organizationId: actor.organizationId, authUserId: randomUUID(), clientId: id, role: 'CLIENT' }
        });
      await this.revokeSessions(tx, login.id);
      await this.audit(tx, actor, id, client.portalUser ? 'CLIENT_LOGIN_RESET' : 'CLIENT_LOGIN_CREATED');
      return { email: login.email, status: login.status };
    });
  }

  async disableLogin(actor: AuthPrincipal, id: string) {
    return this.change(async (tx) => {
      const client = await this.managedClient(tx, actor, id);
      if (!client.portalUser) throw new NotFoundException('Client login not found');
      await tx.userProfile.update({ where: { id: client.portalUser.id }, data: { status: 'SUSPENDED' } });
      await this.revokeSessions(tx, client.portalUser.id);
      await this.audit(tx, actor, id, 'CLIENT_LOGIN_DISABLED');
      return { success: true };
    });
  }

  async campaignOptions(actor: AuthPrincipal, clientId: string, accountId: string, after?: string) {
    await this.managedClient(this.prisma, actor, clientId);
    if (after !== undefined && (typeof after !== 'string' || after.length > 2048)) {
      throw new BadRequestException('Invalid campaign page');
    }
    const account = await this.prisma.adAccount.findFirst({
      where: { ...this.accountScope(actor), id: accountId }, include: accountInclude
    });
    if (!account) throw new NotFoundException('Ad account not found');
    const metaAccountId = account.metaAdAccountId.replace(/^act_/, '');
    if (!/^\d+$/.test(metaAccountId)) throw new BadRequestException('Select a connected Meta ad account');
    const page = await this.graph<GraphPage<GraphCampaign>>(account, `act_${metaAccountId}/campaigns`, {
      fields: 'id,name,effective_status', limit: '100', ...(after && { after })
    });
    if (!Array.isArray(page?.data)) throw new ServiceUnavailableException('Meta could not return campaigns for this account');
    return {
      campaigns: page.data.map(({ id, name, effective_status }) => ({ id, name, status: effective_status })),
      next: page.paging?.next ? page.paging.cursors?.after ?? null : null
    };
  }

  async assignCampaign(actor: AuthPrincipal, id: string, adAccountId: string, metaCampaignId: string) {
    await this.managedClient(this.prisma, actor, id);
    const account = await this.prisma.adAccount.findFirst({
      where: { ...this.accountScope(actor), id: adAccountId }, include: accountInclude
    });
    if (!account) throw new NotFoundException('Ad account not found');
    const campaign = await this.campaign(account, metaCampaignId);
    return this.change(async (tx) => {
      const client = await this.managedClient(tx, actor, id);
      if (!await tx.adAccount.count({ where: { ...this.accountScope(actor), id: adAccountId, metaAdAccountId: account.metaAdAccountId } })) {
        throw new NotFoundException('Ad account not found');
      }
      if (client.portalCampaigns.length >= MAX_CAMPAIGNS) throw new ConflictException('A portal supports up to 20 campaigns');
      const assigned = await tx.clientCampaign.create({
        data: { clientId: id, adAccountId, metaCampaignId, name: campaign.name }
      });
      await this.audit(tx, actor, id, 'CLIENT_CAMPAIGN_ASSIGNED', assigned.id);
      return assigned;
    });
  }

  async removeCampaign(actor: AuthPrincipal, id: string, grantId: string) {
    return this.change(async (tx) => {
      await this.managedClient(tx, actor, id);
      const removed = await tx.clientCampaign.deleteMany({ where: { clientId: id, id: grantId } });
      if (!removed.count) throw new NotFoundException('Campaign assignment not found');
      await this.audit(tx, actor, id, 'CLIENT_CAMPAIGN_REMOVED', grantId);
      return { success: true };
    });
  }

  async overview(actor: AuthPrincipal, days = '7', from?: string, to?: string) {
    if (actor.role !== 'CLIENT' || actor.sessionKind !== 'WEB') throw new ForbiddenException('Client login required');
    const customRange = this.parseCustomRange(from, to);
    if (!customRange && !['7', '30'].includes(days)) {
      throw new BadRequestException('Choose a 7-day, 30-day, or valid custom date range');
    }

    const profile = await this.prisma.userProfile.findFirst({
      where: { id: actor.userId, organizationId: actor.organizationId, role: 'CLIENT', status: 'ACTIVE' },
      select: { clientId: true }
    });
    const client = await this.prisma.client.findFirst({
      where: { id: profile?.clientId ?? '', organizationId: actor.organizationId, status: 'ACTIVE' },
      select: {
        id: true,
        name: true,
        wallet: { select: { balanceMinor: true, currencyCode: true } },
        portalCampaigns: {
          where: { adAccount: { organizationId: actor.organizationId } },
          include: { adAccount: { include: accountInclude } },
          orderBy: { name: 'asc' }
        }
      }
    });
    if (!client) throw new NotFoundException('Client portal not found');

    const defaultRange = customRange ?? this.dateRange(client.portalCampaigns[0]?.adAccount.timezoneName || 'Asia/Kolkata', Number(days));
    const paymentsInRange = await this.prisma.clientPayment.aggregate({
      where: {
        organizationId: actor.organizationId,
        clientId: client.id,
        paymentDate: {
          gte: new Date(`${defaultRange.since}T00:00:00.000Z`),
          lte: new Date(`${defaultRange.until}T23:59:59.999Z`)
        }
      },
      _sum: { adsFundMinor: true }
    });

    const campaigns: (CampaignReport & { id: string; currency: string })[] = [];
    for (let i = 0; i < client.portalCampaigns.length; i += 4) {
      const batch = client.portalCampaigns.slice(i, i + 4);
      campaigns.push(...await Promise.all(batch.map(async (grant) => {
        const account = grant.adAccount;
        const identity = { id: grant.id, name: grant.name, currency: account.currencyCode };
        const range = customRange ?? this.dateRange(account.timezoneName, Number(days));
        try {
          const report = await this.cache.wrap(
            `client-portal:report:v3:${grant.id}:${range.since}:${range.until}`,
            () => this.campaignReport(account, grant.metaCampaignId, range),
            300
          );
          return { ...identity, ...report };
        } catch (error) {
          if (!(error instanceof ServiceUnavailableException || error instanceof BadRequestException)) throw error;
          return { ...identity, status: null, checkedAt: null, daily: [], totals: null, reporting: 'unavailable' as const, hasDisapprovedAd: false };
        }
      })));
    }
    return {
      clientName: client.name,
      range: { from: defaultRange.since, to: defaultRange.until },
      fundsAddedInRangeMinor: (paymentsInRange._sum?.adsFundMinor ?? 0n).toString(),
      wallet: client.wallet,
      campaigns
    };
  }

  private parseCustomRange(from?: string, to?: string): { since: string; until: string } | null {
    const since = from?.trim();
    const until = to?.trim();
    if (!since && !until) return null;
    const isoDate = /^\d{4}-\d{2}-\d{2}$/;
    if (!since || !until || !isoDate.test(since) || !isoDate.test(until)) {
      throw new BadRequestException('Both from and to dates must use YYYY-MM-DD format');
    }
    const startMs = Date.parse(`${since}T00:00:00Z`);
    const endMs = Date.parse(`${until}T00:00:00Z`);
    if (Number.isNaN(startMs) || Number.isNaN(endMs) || startMs > endMs) {
      throw new BadRequestException('Start date must be on or before end date');
    }
    const daySpan = Math.floor((endMs - startMs) / (24 * 60 * 60 * 1000)) + 1;
    if (daySpan > 366) {
      throw new BadRequestException('Custom date range cannot exceed 366 days');
    }
    return { since, until };
  }

  private dateRange(timezone: string, days: number) {
    const now = new Date();
    let until = now.toISOString().slice(0, 10);
    try {
      until = new Intl.DateTimeFormat('sv-SE', { timeZone: timezone || 'UTC' }).format(now);
    } catch (error) {
      if (!(error instanceof RangeError)) throw error;
    }
    const previous = new Date(`${until}T00:00:00Z`);
    previous.setUTCDate(previous.getUTCDate() - days + 1);
    return { since: previous.toISOString().slice(0, 10), until };
  }

  private async campaignReport(account: Account, id: string, range: { since: string; until: string }): Promise<CampaignReport> {
    const campaign = await this.campaign(account, id);
    const params = { fields: reportFields, time_range: JSON.stringify(range), limit: '400' };
    const [dailyResult, rangeResult, adsResult] = await Promise.allSettled([
      this.insights(account, id, { ...params, time_increment: '1' }),
      this.insights(account, id, params),
      this.graph<GraphPage<{ effective_status: string }>>(account, `${id}/ads`, {
        fields: 'effective_status', limit: '100'
      })
    ]);
    const identity = {
      name: campaign.name,
      status: campaign.effective_status,
      checkedAt: new Date().toISOString(),
      dailyBudgetMinor: campaign.daily_budget ?? null,
      lifetimeBudgetMinor: campaign.lifetime_budget ?? null,
      budgetRemainingMinor: campaign.budget_remaining ?? null,
      hasDisapprovedAd: adsResult.status === 'fulfilled' && !!adsResult.value?.data?.some((ad) => ad.effective_status === 'DISAPPROVED')
    };
    if (dailyResult.status === 'rejected' || rangeResult.status === 'rejected') {
      return { ...identity, reporting: 'unavailable', daily: [], totals: null };
    }

    const daily = dailyResult.value;
    const total = rangeResult.value[0];
    if (!total) {
      return { ...identity, reporting: daily.length ? 'unavailable' : 'empty', daily: [], totals: null };
    }

    const totals = {
      spend: Number(total?.spend ?? 0),
      impressions: Number(total?.impressions ?? 0),
      linkClicks: Number(total?.inline_link_clicks ?? 0),
      reach: total?.reach === undefined ? null : Number(total.reach),
      results: Object.fromEntries(Object.entries(resultActions).map(([name, aliases]) => {
        // Meta can return overlapping action aliases. Use one value per result type.
        const action = aliases.map((alias) => total?.actions?.find((item) => item.action_type === alias)).find(Boolean);
        return [name, action ? Number(action.value) : null];
      }))
    };
    const spendByDay = new Map(daily.map((row) => [row.date_start, Number(row.spend ?? 0)]));
    const dailySpend: DailySpend[] = [];
    const date = new Date(`${range.since}T00:00:00Z`);
    while (date.toISOString().slice(0, 10) <= range.until) {
      const day = date.toISOString().slice(0, 10);
      dailySpend.push({ date: day, spend: spendByDay.get(day) ?? 0 });
      date.setUTCDate(date.getUTCDate() + 1);
    }
    return {
      ...identity, reporting: 'available', daily: dailySpend, totals
    };
  }

  private async insights(account: Account, id: string, params: Record<string, string>) {
    const report = await this.graph<GraphPage<Insight>>(account, `${id}/insights`, params);
    if (!Array.isArray(report?.data) || report.paging?.next) {
      throw new ServiceUnavailableException('Meta returned an incomplete report');
    }
    return report.data;
  }

  private async campaign(account: Account, id: string) {
    const campaign = await this.graph<GraphCampaign>(account, id, {
      fields: 'id,name,account_id,effective_status,daily_budget,lifetime_budget,budget_remaining'
    });
    if (campaign?.id !== id || String(campaign.account_id) !== account.metaAdAccountId.replace(/^act_/, '')) {
      throw new BadRequestException('Campaign does not belong to the selected ad account');
    }
    return campaign;
  }

  private async graph<T>(account: Account, path: string, params: Record<string, string>): Promise<T> {
    const connection = account.businessPortfolio?.metaConnection;
    const token = connection?.connectionStatus === 'CONNECTED'
      ? connection.tokenSecretReference || process.env.META_ACCESS_TOKEN
      : connection ? undefined : process.env.META_ACCESS_TOKEN;
    if (!token) throw new ServiceUnavailableException('Connect the ad account to Meta first');
    const apiVersion = process.env.META_GRAPH_API_VERSION || 'v22.0';
    const url = new URL(`https://graph.facebook.com/${apiVersion}/${path}`);
    url.search = new URLSearchParams(params).toString();
    try {
      const response = await fetch(url, {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(8000),
        redirect: 'error'
      });
      if (!response.ok) throw new Error('Meta request failed');
      return await response.json() as T;
    } catch {
      throw new ServiceUnavailableException('Meta reporting is unavailable. Check the connection and campaign access.');
    }
  }

  private revokeSessions(tx: Prisma.TransactionClient, userId: string) {
    return tx.webSession.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
  }

  private audit(tx: Prisma.TransactionClient, actor: AuthPrincipal, clientId: string, action: string, assignmentId?: string) {
    return tx.auditLog.create({
      data: {
        organizationId: actor.organizationId, actorUserId: actor.userId,
        action, entityType: 'CLIENT', entityId: clientId,
        ...(assignmentId && { newState: { assignmentId } })
      }
    });
  }

  private async change<T>(operation: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    try {
      return await this.prisma.$transaction(operation, {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
        maxWait: 10000,
        timeout: 15000
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError) {
        if (error.code === 'P2002') throw new ConflictException('That campaign or email is already assigned');
        if (error.code === 'P2034') throw new ConflictException('Settings changed. Reload and try again');
      }
      throw error;
    }
  }
}
