import { BadRequestException, Body, Controller, Get, NotFoundException, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { AuthPrincipal } from '@ads-control/shared';
import { CurrentActor } from '../../common/current-actor.decorator';
import { AllowApiKey, ApiScopes } from '../../common/api-key.decorators';
import { PrismaService } from '../../common/prisma.service';
import { CacheService } from '../../common/cache/cache.service';
import { ClientsService } from '../clients/clients.service';
import { VendorsService } from '../vendors/vendors.service';
import { LedgerService } from '../ledger/ledger.service';
import { MetaService } from '../meta/meta.service';
import { AlertsService } from '../alerts/alerts.service';
import { ReconciliationService } from '../reconciliation/reconciliation.service';

@ApiTags('Developer Public API')
@Controller('api/v1/developer/public')
@AllowApiKey()
export class DeveloperPublicController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cache: CacheService,
    private readonly clients: ClientsService,
    private readonly vendors: VendorsService,
    private readonly ledger: LedgerService,
    private readonly meta: MetaService,
    private readonly alerts: AlertsService,
    private readonly reconciliation: ReconciliationService
  ) {}

  @Get('me')
  @ApiOperation({ summary: 'Get current API key context' })
  me(@CurrentActor() actor: AuthPrincipal) {
    return { organizationId: actor.organizationId, apiKeyId: actor.apiKeyId, scopes: actor.scopes || [], sessionKind: actor.sessionKind };
  }

  @Get('clients')
  @ApiScopes('clients:read')
  @ApiOperation({ summary: 'List clients' })
  listClients(@CurrentActor() actor: AuthPrincipal) {
    return this.clients.getClients(actor.organizationId, undefined, 'ADMIN');
  }

  @Post('clients')
  @ApiScopes('clients:write')
  @ApiOperation({ summary: 'Idempotently create or update a client (+ optional budget job & payment) by clientReference (for CRM sync)' })
  async upsertClient(
    @CurrentActor() actor: AuthPrincipal,
    @Body()
    body: {
      clientReference?: string;
      name?: string;
      companyName?: string | null;
      email?: string | null;
      phone?: string | null;
      plannedBudgetRupees?: number;
      jobTitle?: string | null;
      paymentReference?: string | null;
      paymentAmountRupees?: number;
      serviceFeeRupees?: number;
      paymentNotes?: string | null;
    }
  ) {
    const clientReference = String(body?.clientReference || '').trim();
    const name = String(body?.name || '').trim();
    if (!clientReference || !name) {
      throw new BadRequestException('clientReference and name are required');
    }

    const orgId = await this.prisma.resolveOrgId(actor.organizationId);
    const existing = await this.prisma.client.findFirst({
      where: { organizationId: orgId, clientReference },
      include: { wallet: true }
    });

    let action: 'created' | 'updated' = 'created';
    let client: any;
    if (existing) {
      client = await this.clients.updateClient(orgId, existing.id, {
        name,
        companyName: body.companyName ?? undefined,
        email: body.email ?? undefined,
        phone: body.phone ?? undefined
      });
      action = 'updated';
    } else {
      client = await this.clients.createClient(orgId, {
        clientReference,
        name,
        companyName: body.companyName || undefined,
        email: body.email || undefined,
        phone: body.phone || undefined
      });
    }

    // 1. Idempotently upsert planned budget as a ClientJob so it shows in Payments & budgets tab
    let job: { id: string; jobCode: string; title: string; plannedBudgetMinor: string } | null = null;
    const plannedBudgetRupees = Number(body?.plannedBudgetRupees);
    if (Number.isFinite(plannedBudgetRupees) && plannedBudgetRupees > 0) {
      const jobCode = `JOB-${clientReference}`.slice(0, 64);
      const plannedBudgetMinor = BigInt(Math.round(plannedBudgetRupees * 100));
      const title = String(body?.jobTitle || `${name} Ads Campaign`).trim().slice(0, 160);
      const upsertedJob = await this.prisma.clientJob.upsert({
        where: { organizationId_jobCode: { organizationId: orgId, jobCode } },
        update: { title, plannedBudgetMinor, status: 'ACTIVE' },
        create: {
          organizationId: orgId,
          clientId: client.id,
          jobCode,
          title,
          plannedBudgetMinor,
          status: 'ACTIVE'
        }
      });
      job = {
        id: upsertedJob.id,
        jobCode: upsertedJob.jobCode,
        title: upsertedJob.title,
        plannedBudgetMinor: upsertedJob.plannedBudgetMinor.toString()
      };
    }

    // 2. Optionally record confirmed payment idempotently into wallet + double-entry ledger
    let paymentAction: 'recorded' | 'already_recorded' | null = null;
    const paymentRef = String(body?.paymentReference || '').trim();
    const paymentAmountRupees = Number(body?.paymentAmountRupees);
    const serviceFeeRupees = body?.serviceFeeRupees !== undefined ? Number(body.serviceFeeRupees) : 0;
    if (paymentRef && Number.isFinite(paymentAmountRupees) && paymentAmountRupees > 0) {
      const existingPayment = await this.prisma.clientPayment.findFirst({
        where: { organizationId: orgId, paymentReference: paymentRef }
      });
      if (existingPayment) {
        paymentAction = 'already_recorded';
      } else {
        const safeFee =
          Number.isFinite(serviceFeeRupees) && serviceFeeRupees >= 0 && serviceFeeRupees <= paymentAmountRupees
            ? serviceFeeRupees
            : 0;
        await this.clients.recordPayment(orgId, {
          clientId: client.id,
          paymentReference: paymentRef,
          amountRupees: paymentAmountRupees,
          serviceFeeRupees: safeFee,
          notes: body?.paymentNotes?.trim() || `Synced from Management-CRM (${paymentRef})`
        });
        paymentAction = 'recorded';
      }
    }

    await this.cache.delPattern('clients:*');
    await this.cache.delPattern('meta-funding:*');
    await this.cache.delPattern('reports:*');

    return { action, client, job, paymentAction };
  }

  @Post('clients/assign-access')
  @ApiScopes('clients:write')
  @ApiOperation({ summary: 'Grant an ADS Control user (by email) access to a Meta Ad Account (additive)' })
  async assignManagerAccess(
    @CurrentActor() actor: AuthPrincipal,
    @Body()
    body: {
      managerEmail?: string;
      metaAdAccountId?: string;
      accessRole?: string;
    }
  ) {
    const email = String(body?.managerEmail || '').trim().toLowerCase();
    const rawAccountId = String(body?.metaAdAccountId || '').trim().replace(/^act_/, '');
    if (!email || !rawAccountId) {
      throw new BadRequestException('managerEmail and metaAdAccountId are required');
    }

    const orgId = await this.prisma.resolveOrgId(actor.organizationId);
    const user = await this.prisma.userProfile.findFirst({
      where: { organizationId: orgId, email }
    });
    if (!user) {
      throw new NotFoundException(`No ADS Control user found with email ${email}`);
    }

    const adAccount = await this.prisma.adAccount.findFirst({
      where: {
        organizationId: orgId,
        OR: [{ metaAdAccountId: rawAccountId }, { metaAdAccountId: `act_${rawAccountId}` }]
      }
    });
    if (!adAccount) {
      throw new NotFoundException(`No Ad Account found for Meta ID ${rawAccountId}`);
    }

    const accessRole = body.accessRole?.trim() || 'OWNER';
    const access = await this.prisma.userAdAccountAccess.upsert({
      where: { userId_adAccountId: { userId: user.id, adAccountId: adAccount.id } },
      update: { accessRole },
      create: {
        organizationId: orgId,
        userId: user.id,
        adAccountId: adAccount.id,
        accessRole
      }
    });

    await this.cache.delPattern('users:*');
    await this.cache.delPattern('meta:*');
    await this.cache.delPattern('clients:*');

    return {
      assigned: true,
      accessId: access.id,
      userId: user.id,
      userEmail: user.email,
      adAccountId: adAccount.id,
      metaAdAccountId: adAccount.metaAdAccountId
    };
  }

  @Post('clients/payments')
  @ApiScopes('clients:write')
  @ApiOperation({ summary: 'Idempotently record a confirmed CRM client payment into wallet & double-entry ledger' })
  async recordClientPayment(
    @CurrentActor() actor: AuthPrincipal,
    @Body()
    body: {
      clientReference?: string;
      paymentReference?: string;
      amountRupees?: number;
      serviceFeeRupees?: number;
      notes?: string;
    }
  ) {
    const clientReference = String(body?.clientReference || '').trim();
    const paymentReference = String(body?.paymentReference || '').trim();
    const amountRupees = Number(body?.amountRupees);
    const serviceFeeRupees = body?.serviceFeeRupees !== undefined ? Number(body.serviceFeeRupees) : 0;

    if (!clientReference || !paymentReference) {
      throw new BadRequestException('clientReference and paymentReference are required');
    }
    if (!Number.isFinite(amountRupees) || amountRupees <= 0) {
      throw new BadRequestException('amountRupees must be a positive number');
    }
    if (!Number.isFinite(serviceFeeRupees) || serviceFeeRupees < 0 || serviceFeeRupees > amountRupees) {
      throw new BadRequestException('serviceFeeRupees must be between 0 and amountRupees');
    }

    const orgId = await this.prisma.resolveOrgId(actor.organizationId);
    const existingPayment = await this.prisma.clientPayment.findFirst({
      where: { organizationId: orgId, paymentReference }
    });
    if (existingPayment) {
      return {
        action: 'already_recorded',
        payment: {
          id: existingPayment.id,
          clientId: existingPayment.clientId,
          paymentReference: existingPayment.paymentReference,
          totalAmountMinor: existingPayment.totalAmountMinor.toString(),
          adsFundMinor: existingPayment.adsFundMinor.toString(),
          serviceFeeMinor: existingPayment.serviceFeeMinor.toString()
        }
      };
    }

    const client = await this.prisma.client.findFirst({
      where: { organizationId: orgId, clientReference }
    });
    if (!client) {
      throw new NotFoundException(`No ADS Control client found for reference ${clientReference}`);
    }

    const payment = await this.clients.recordPayment(orgId, {
      clientId: client.id,
      paymentReference,
      amountRupees,
      serviceFeeRupees,
      notes: body.notes?.trim() || `Synced from Management-CRM (${paymentReference})`
    });

    return {
      action: 'recorded',
      payment: {
        id: payment.id,
        clientId: payment.clientId,
        paymentReference: payment.paymentReference,
        totalAmountMinor: payment.totalAmountMinor.toString(),
        adsFundMinor: payment.adsFundMinor.toString(),
        serviceFeeMinor: payment.serviceFeeMinor.toString()
      }
    };
  }

  @Get('spend-summary')
  @ApiScopes('meta:read')
  @ApiOperation({ summary: 'Aggregated client wallet & Meta ad account spend summary (for CRM Sales/Ads dashboards)' })
  async spendSummary(@CurrentActor() actor: AuthPrincipal, @Query('days') daysParam?: string) {
    const orgId = await this.prisma.resolveOrgId(actor.organizationId);
    const days = Math.min(Math.max(Number(daysParam) || 30, 1), 365);
    const since = new Date();
    since.setDate(since.getDate() - days);

    const [clients, accounts, spendGrouped] = await Promise.all([
      this.clients.getClients(orgId, undefined, 'ADMIN'),
      this.prisma.adAccount.findMany({
        where: { organizationId: orgId },
        select: {
          id: true,
          metaAdAccountId: true,
          name: true,
          internalAlias: true,
          currencyCode: true,
          normalizedStatus: true,
          canRunAds: true,
          currentTrackedBalanceMinor: true,
          lastSpendSyncAt: true,
          lastStatusSyncAt: true
        },
        orderBy: { name: 'asc' }
      }),
      this.prisma.spendFact.groupBy({
        by: ['adAccountId'],
        where: { organizationId: orgId, spendDate: { gte: since } },
        _sum: { amountMinor: true }
      })
    ]);

    const spendByAccount = new Map<string, bigint>();
    for (const row of spendGrouped) {
      spendByAccount.set(row.adAccountId, row._sum.amountMinor ?? 0n);
    }

    const accountSummaries = accounts.map((acc) => {
      const spendMinor = spendByAccount.get(acc.id) ?? 0n;
      return {
        id: acc.id,
        metaAdAccountId: acc.metaAdAccountId,
        name: acc.name,
        internalAlias: acc.internalAlias,
        currencyCode: acc.currencyCode,
        status: acc.normalizedStatus,
        canRunAds: acc.canRunAds,
        trackedBalanceMinor: acc.currentTrackedBalanceMinor.toString(),
        trackedBalanceInr: Number(acc.currentTrackedBalanceMinor) / 100,
        periodSpendMinor: spendMinor.toString(),
        periodSpendInr: Number(spendMinor) / 100,
        lastSpendSyncAt: acc.lastSpendSyncAt,
        lastStatusSyncAt: acc.lastStatusSyncAt
      };
    });

    const accountById = new Map(accountSummaries.map((a) => [a.id, a]));

    const clientSummaries = clients.map((client: any) => {
      const linkedAccountIds = new Set<string>();
      for (const job of client.jobs || []) {
        for (const alloc of job.allocations || []) {
          if (alloc.adAccount?.id) linkedAccountIds.add(alloc.adAccount.id);
        }
      }
      for (const mc of client.mappedCampaigns || []) {
        if (mc.adAccountId) linkedAccountIds.add(mc.adAccountId);
      }
      const linkedAccounts = Array.from(linkedAccountIds)
        .map((id) => accountById.get(id))
        .filter(Boolean);
      const accountSpendInr = linkedAccounts.reduce((sum, a: any) => sum + (a?.periodSpendInr || 0), 0);
      const campaignSpendInr = Number(client.trackedCampaignSpendMinor || 0) / 100;
      const periodSpendInr = campaignSpendInr > 0 ? campaignSpendInr : accountSpendInr;
      const plannedBudgetInr = Number(client.plannedBudgetMinor || 0) / 100;
      const remainingBudgetInr = Math.max(0, plannedBudgetInr - periodSpendInr);

      return {
        id: client.id,
        clientReference: client.clientReference,
        name: client.name,
        companyName: client.companyName,
        email: client.email,
        status: client.status,
        walletBalanceInr: Number(client.walletBalanceMinor || 0) / 100,
        allocatedBalanceInr: Number(client.allocatedBalanceMinor || 0) / 100,
        lockedBalanceInr: Number(client.lockedBalanceMinor || 0) / 100,
        plannedBudgetInr,
        remainingBudgetInr,
        periodSpendInr,
        mappedCampaigns: (client.mappedCampaigns || []).map((mc: any) => ({
          id: mc.id,
          name: mc.name,
          metaCampaignId: mc.metaCampaignId,
          adAccountName: mc.adAccountName,
          accountStatus: mc.accountStatus,
          campaignStatus: mc.campaignStatus,
          spendInr: Number(mc.spendMinor || 0) / 100
        })),
        linkedAccounts
      };
    });

    return {
      periodDays: days,
      since: since.toISOString(),
      fetchedAt: new Date().toISOString(),
      clients: clientSummaries,
      accounts: accountSummaries
    };
  }

  @Get('vendors')
  @ApiScopes('vendors:read')
  @ApiOperation({ summary: 'List vendors' })
  listVendors(@CurrentActor() actor: AuthPrincipal) {
    return this.vendors.getVendors(actor.organizationId);
  }

  @Get('ledger/accounts')
  @ApiScopes('ledger:read')
  @ApiOperation({ summary: 'List ledger accounts' })
  ledgerAccounts(@CurrentActor() actor: AuthPrincipal) {
    return this.ledger.getAccounts(actor.organizationId);
  }

  @Get('ledger/transactions')
  @ApiScopes('ledger:read')
  @ApiOperation({ summary: 'List ledger transactions' })
  ledgerTransactions(@CurrentActor() actor: AuthPrincipal, @Query('limit') limit?: string) {
    return this.ledger.getTransactions(actor.organizationId, limit ? Number(limit) : 50);
  }

  @Get('meta/connections')
  @ApiScopes('meta:read')
  @ApiOperation({ summary: 'List Meta connections' })
  metaConnections(@CurrentActor() actor: AuthPrincipal) {
    return this.meta.getConnections(actor.organizationId);
  }

  @Get('meta/accounts')
  @ApiScopes('meta:read')
  @ApiOperation({ summary: 'List Meta ad accounts' })
  metaAccounts(@CurrentActor() actor: AuthPrincipal) {
    return this.meta.getAdAccounts(actor.organizationId);
  }

  @Get('alerts')
  @ApiScopes('alerts:read')
  @ApiOperation({ summary: 'List alerts' })
  alertsList(@CurrentActor() actor: AuthPrincipal) {
    return this.alerts.getAlerts(actor.organizationId);
  }

  @Get('reconciliation')
  @ApiScopes('reconciliation:read')
  @ApiOperation({ summary: 'List reconciliation snapshots' })
  reconciliationList(@CurrentActor() actor: AuthPrincipal) {
    return this.reconciliation.getLatestSnapshots(actor.organizationId);
  }
}
