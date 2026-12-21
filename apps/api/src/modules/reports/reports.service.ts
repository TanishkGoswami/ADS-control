import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma.service';
import { CacheService } from '../../common/cache/cache.service';
import { DashboardMetricsDto, MoneyStatus } from '@ads-control/shared';

interface DashboardMetricsRow {
  total_ad_accounts: number;
  active_ad_accounts: number;
  restricted_ad_accounts: number;
  agency_free_pool_minor: bigint | string;
  stuck_restricted_minor: bigint | string;
  total_client_funds_minor: bigint | string;
  total_vendor_payables_minor: bigint | string;
  total_vendor_receivables_minor: bigint | string;
  locked_lots_minor: bigint | string;
  open_alerts_count: number;
  unresolved_discrepancies_count: number;
  today_spend_minor: bigint | string;
}

@Injectable()
export class ReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cache: CacheService
  ) {}

  async getDashboardMetrics(organizationId?: string, userId?: string): Promise<DashboardMetricsDto> {
    const orgId = await this.prisma.resolveOrgId(organizationId);
    const scopedUserId = userId && userId !== 'ALL' ? userId : null;
    const cacheKey = `reports:metrics:${orgId}:${scopedUserId || 'ALL'}`;

    return this.cache.wrap(cacheKey, async () => {
      const todayStart = new Date();
      todayStart.setHours(0, 0, 0, 0);

      const accountScopeSql = scopedUserId
        ? Prisma.sql`AND EXISTS (
            SELECT 1 FROM user_ad_account_access uaa
            WHERE uaa.ad_account_id = a.id AND uaa.user_id = ${scopedUserId}
          )`
        : Prisma.empty;

      const spendScopeSql = scopedUserId
        ? Prisma.sql`AND EXISTS (
            SELECT 1 FROM user_ad_account_access uaa
            WHERE uaa.ad_account_id = sf.ad_account_id AND uaa.user_id = ${scopedUserId}
          )`
        : Prisma.empty;

      // Single-roundtrip PostgreSQL aggregate query (uses 1 DB connection instead of 7 parallel table scans)
      const [row] = await this.prisma.$queryRaw<DashboardMetricsRow[]>(Prisma.sql`
        SELECT
          acct.total_ad_accounts,
          acct.active_ad_accounts,
          acct.restricted_ad_accounts,
          acct.agency_free_pool_minor,
          acct.stuck_restricted_minor,
          cw.total_client_funds_minor,
          vfb.total_vendor_payables_minor,
          vr.total_vendor_receivables_minor,
          fl.locked_lots_minor,
          al.open_alerts_count,
          rs.unresolved_discrepancies_count,
          sf.today_spend_minor
        FROM
          (
            SELECT
              COUNT(*)::int AS total_ad_accounts,
              COUNT(*) FILTER (WHERE a.normalized_status = 'ACTIVE')::int AS active_ad_accounts,
              COUNT(*) FILTER (WHERE a.normalized_status = 'RESTRICTED')::int AS restricted_ad_accounts,
              COALESCE(SUM(a.current_tracked_balance_minor) FILTER (WHERE a.normalized_status = 'ACTIVE'), 0)::bigint AS agency_free_pool_minor,
              COALESCE(SUM(a.current_tracked_balance_minor) FILTER (WHERE a.normalized_status = 'RESTRICTED'), 0)::bigint AS stuck_restricted_minor
            FROM ad_accounts a
            WHERE a.organization_id = ${orgId}
              ${accountScopeSql}
          ) acct,
          (
            SELECT COALESCE(SUM(balance_minor), 0)::bigint AS total_client_funds_minor
            FROM client_wallets
            WHERE organization_id = ${orgId}
          ) cw,
          (
            SELECT COALESCE(SUM(principal_amount_minor - repaid_amount_minor), 0)::bigint AS total_vendor_payables_minor
            FROM vendor_funding_batches
            WHERE organization_id = ${orgId} AND status = 'OPEN'
          ) vfb,
          (
            SELECT COALESCE(SUM(amount_minor), 0)::bigint AS total_vendor_receivables_minor
            FROM vendor_receivables
            WHERE organization_id = ${orgId} AND status = 'OPEN'
          ) vr,
          (
            SELECT COALESCE(SUM(current_amount_minor), 0)::bigint AS locked_lots_minor
            FROM fund_lots
            WHERE organization_id = ${orgId} AND status = ${MoneyStatus.LOCKED}
          ) fl,
          (
            SELECT COUNT(*)::int AS open_alerts_count
            FROM alerts
            WHERE organization_id = ${orgId} AND status = 'OPEN'
          ) al,
          (
            SELECT COUNT(*)::int AS unresolved_discrepancies_count
            FROM reconciliation_snapshots
            WHERE organization_id = ${orgId} AND status = 'DISCREPANCY'
          ) rs,
          (
            SELECT COALESCE(SUM(sf.amount_minor), 0)::bigint AS today_spend_minor
            FROM spend_facts sf
            WHERE sf.organization_id = ${orgId}
              AND sf.spend_date >= ${todayStart}
              ${spendScopeSql}
          ) sf
      `);

      const toBigInt = (v: bigint | string | number | null | undefined): bigint => {
        try {
          if (v === null || v === undefined) return 0n;
          return BigInt(v);
        } catch {
          return 0n;
        }
      };

      const stuckInRestricted = toBigInt(row?.stuck_restricted_minor);
      const lockedLotsMinor = toBigInt(row?.locked_lots_minor);
      const totalLockedFundsMinor = lockedLotsMinor + stuckInRestricted;

      return {
        totalAdAccounts: Number(row?.total_ad_accounts || 0),
        activeAdAccounts: Number(row?.active_ad_accounts || 0),
        restrictedAdAccounts: Number(row?.restricted_ad_accounts || 0),
        totalClientFundsMinor: toBigInt(row?.total_client_funds_minor).toString(),
        totalVendorPayablesMinor: toBigInt(row?.total_vendor_payables_minor).toString(),
        totalVendorReceivablesMinor: toBigInt(row?.total_vendor_receivables_minor).toString(),
        totalLockedFundsMinor: totalLockedFundsMinor.toString(),
        agencyFreePoolMinor: toBigInt(row?.agency_free_pool_minor).toString(),
        todaySpendMinor: toBigInt(row?.today_spend_minor).toString(),
        unresolvedDiscrepanciesCount: Number(row?.unresolved_discrepancies_count || 0),
        openAlertsCount: Number(row?.open_alerts_count || 0)
      };
    }, 300);
  }
}
