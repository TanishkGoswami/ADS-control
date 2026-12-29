import React, { useState, useMemo } from 'react';
import { NavLink } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowUpRight,
  BarChart3,
  Building2,
  Check,
  CheckCircle2,
  Landmark,
  Lock,
  Search,
  Wallet,
  X
} from 'lucide-react';
import { CampaignSpendModal } from '../meta/CampaignSpendModal';
import { HelpGuideButton } from '../../components/HelpGuideButton';
import { StatCards } from '../../components/dashboard/stat-cards';
import { RevenueChartCard } from '../../components/dashboard/revenue-chart-card';
import {
  fetchDashboardMetrics,
  fetchMetaAdAccounts,
  fetchAlerts,
  acknowledgeAlertApi,
  fetchUsersApi,
  fetchLedgerTransactions,
  fetchFundingActivity
} from '../../lib/api';
import {
  AlertDto,
  formatINR,
  formatCurrency,
  formatDateTime
} from '@ads-control/shared';
import { useAuth } from '../auth/AuthContext';
import { useRealtimeEvent } from '../../lib/realtime';

const LOW_BALANCE_THRESHOLD_MINOR = 50000n; // ₹500.00

function toMinorBigInt(value?: string | number | bigint | null): bigint {
  try {
    if (value === null || value === undefined || value === '') return 0n;
    return BigInt(value);
  } catch {
    return 0n;
  }
}

function getRelativeTime(dateInput?: string | Date | null): string {
  if (!dateInput) return '—';
  const d = new Date(dateInput);
  if (Number.isNaN(d.getTime())) return '—';
  const diffSec = Math.max(0, Math.floor((Date.now() - d.getTime()) / 1000));
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  const days = Math.floor(diffSec / 86400);
  if (days < 14) return `${days}d ago`;
  return formatDateTime(d, { includeTime: false });
}

function summarizeAlert(alert: AlertDto): {
  name: string;
  detail: string;
  critical: boolean;
} {
  const meta = (alert.metadataJson as any) || {};
  if (alert.alertType === 'META_CONNECTION_DISCONNECTED') {
    return {
      name: meta.internalName || alert.title.replace(/^Facebook Profile Disconnected:\s*/i, ''),
      detail: 'Facebook disconnected',
      critical: true
    };
  }
  if (alert.alertType === 'RESTRICTED_ACCOUNT_WITH_FUNDS') {
    return {
      name: alert.title.replace(/^Restricted Account with Stuck Balance:\s*/i, ''),
      detail: meta.balanceINR ? `Restricted · ₹${meta.balanceINR} stuck` : 'Restricted account',
      critical: true
    };
  }
  if (alert.alertType === 'LOW_BALANCE') {
    return {
      name: alert.title
        .replace(/^Low Balance Warning:\s*/i, '')
        .replace(/\s*\([^)]*\)$/, ''),
      detail: meta.balanceINR ? `Low balance · ₹${meta.balanceINR} left` : 'Low balance',
      critical: false
    };
  }
  if (alert.alertType === 'AD_DISAPPROVED') {
    return {
      name: meta.campaignName || alert.title.replace(/^Ad\/Campaign Rejected:\s*/i, ''),
      detail: 'Ad rejected',
      critical: true
    };
  }
  if (alert.alertType === 'PAGE_DISABLED') {
    return {
      name: meta.pageName || alert.title.replace(/^Facebook Page Disabled\/Unpublished:\s*/i, ''),
      detail: 'Page disabled',
      critical: true
    };
  }
  return {
    name: alert.title,
    detail: alert.alertType.toLowerCase().replaceAll('_', ' '),
    critical: alert.severity === 'CRITICAL'
  };
}

function humanizeTransactionType(type?: string | null): string {
  const map: Record<string, string> = {
    CLIENT_PAYMENT: 'Client Payment',
    CLIENT_CAMPAIGN_ALLOCATION: 'Campaign Allocation',
    VENDOR_FUNDING_RECEIPT: 'Vendor Funding',
    VENDOR_REPAYMENT: 'Vendor Repayment',
    AD_SPEND: 'Ad Spend',
    REFUND: 'Refund'
  };
  if (!type) return 'Journal Entry';
  return map[type] || type.toLowerCase().replaceAll('_', ' ');
}

interface CleanMetricCardProps {
  label: string;
  value: string;
  hint: string;
  to?: string;
  valueClassName?: string;
  loading?: boolean;
}

const CleanMetricCard: React.FC<CleanMetricCardProps> = ({
  label,
  value,
  hint,
  to,
  valueClassName = 'text-[#111827]',
  loading = false
}) => {
  const inner = (
    <div className="flex flex-col justify-between h-full">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-[#6b7280]">{label}</span>
        {to && (
          <ArrowUpRight className="w-3.5 h-3.5 text-[#9ca3af] group-hover:text-[#0064e0] transition-colors" />
        )}
      </div>
      {loading ? (
        <div className="h-7 w-28 bg-[#f3f4f6] rounded animate-pulse mt-2" />
      ) : (
        <div className={`text-2xl font-semibold tracking-tight tabular-nums mt-2 ${valueClassName}`}>
          {value}
        </div>
      )}
      <div className="text-xs text-[#6b7280] mt-1">{hint}</div>
    </div>
  );

  if (to) {
    return (
      <NavLink
        to={to}
        className="group bg-white border border-[#e5e7eb] hover:border-[#cbd5e1] rounded-lg p-4 transition-colors block"
      >
        {inner}
      </NavLink>
    );
  }

  return (
    <div className="bg-white border border-[#e5e7eb] rounded-lg p-4">
      {inner}
    </div>
  );
};

export const DashboardPage: React.FC = () => {
  const { user: currentUser } = useAuth();
  const queryClient = useQueryClient();

  const [selectedManagerId, setSelectedManagerId] = useState<string>('ALL');
  const [accountTab, setAccountTab] = useState<'ACTIVE' | 'STUCK'>('ACTIVE');
  const [rightTab, setRightTab] = useState<'ALERTS' | 'ACTIVITY'>('ALERTS');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [dismissingId, setDismissingId] = useState<string | null>(null);
  const [dismissingAll, setDismissingAll] = useState<boolean>(false);
  const [spendModalOpen, setSpendModalOpen] = useState<boolean>(false);
  const [spendModalAccountId, setSpendModalAccountId] = useState<string | undefined>(undefined);

  const isUserAdmin = currentUser?.role === 'ADMIN';
  const isUserFinance = currentUser?.role === 'FINANCE';
  const canAccessFinance = isUserAdmin || isUserFinance;
  const effectiveUserId = isUserAdmin ? selectedManagerId : currentUser?.id;

  const {
    data: metricsData,
    isLoading: isMetricsLoading
  } = useQuery({
    queryKey: ['dashboard-metrics', effectiveUserId],
    queryFn: () => fetchDashboardMetrics(effectiveUserId, false),
    staleTime: 1000 * 60 * 5,
    retry: 2
  });

  const metrics = metricsData ?? {
    totalAdAccounts: 0,
    activeAdAccounts: 0,
    restrictedAdAccounts: 0,
    totalClientFundsMinor: '0',
    totalVendorPayablesMinor: '0',
    totalVendorReceivablesMinor: '0',
    totalLockedFundsMinor: '0',
    agencyFreePoolMinor: '0',
    todaySpendMinor: '0',
    unresolvedDiscrepanciesCount: 0,
    openAlertsCount: 0
  };

  const { data: adAccounts = [] } = useQuery({
    queryKey: ['dashboard-meta-accounts', effectiveUserId],
    queryFn: () => fetchMetaAdAccounts(effectiveUserId, false),
    enabled: !isUserFinance,
    staleTime: 1000 * 60 * 5
  });

  const { data: alerts = [] } = useQuery({
    queryKey: ['dashboard-alerts'],
    queryFn: () => fetchAlerts(),
    staleTime: 1000 * 60 * 3
  });

  const { data: teamMembers = [] } = useQuery({
    queryKey: ['dashboard-team-members'],
    queryFn: () => fetchUsersApi(),
    enabled: isUserAdmin,
    staleTime: 1000 * 60 * 10
  });

  const { data: recentTransactions = [] } = useQuery({
    queryKey: ['ledger-transactions'],
    queryFn: () => fetchLedgerTransactions(),
    enabled: isUserFinance || (canAccessFinance && rightTab === 'ACTIVITY'),
    staleTime: 1000 * 60 * 3
  });

  const { data: recentFunding } = useQuery({
    queryKey: ['dashboard-funding-recent'],
    queryFn: async () => {
      try {
        return await fetchFundingActivity({ page: 1, pageSize: 10 });
      } catch {
        return { items: [], total: 0 };
      }
    },
    enabled: !canAccessFinance && rightTab === 'ACTIVITY',
    staleTime: 1000 * 60 * 2
  });

  useRealtimeEvent(['DASHBOARD_UPDATED', 'META_ASSETS_UPDATED', 'LEDGER_UPDATED'], () => {
    queryClient.invalidateQueries({ queryKey: ['dashboard-metrics'] });
    queryClient.invalidateQueries({ queryKey: ['ledger-transactions'] });
    queryClient.invalidateQueries({ queryKey: ['dashboard-meta-accounts'] });
    queryClient.invalidateQueries({ queryKey: ['dashboard-alerts'] });
    queryClient.invalidateQueries({ queryKey: ['dashboard-funding-recent'] });
  });

  const adsManagers = useMemo(
    () => teamMembers.filter((u) => u.role === 'ADS_MANAGER'),
    [teamMembers]
  );

  const { activeAccounts, stuckAccounts, hiddenZeroRestricted } = useMemo(() => {
    const active: typeof adAccounts = [];
    const stuck: typeof adAccounts = [];
    let hiddenZero = 0;

    for (const acc of adAccounts) {
      const bal = toMinorBigInt(acc.currentTrackedBalanceMinor);
      const alloc = toMinorBigInt(acc.allocatedFundsMinor);
      if (acc.normalizedStatus === 'RESTRICTED') {
        if (bal > 0n || alloc > 0n) {
          stuck.push(acc);
        } else {
          hiddenZero += 1;
        }
      } else {
        active.push(acc);
      }
    }

    // Active: highest balance first so real funded accounts appear immediately
    active.sort((a, b) => {
      const diff = toMinorBigInt(b.currentTrackedBalanceMinor) - toMinorBigInt(a.currentTrackedBalanceMinor);
      if (diff !== 0n) return diff > 0n ? 1 : -1;
      return a.name.localeCompare(b.name);
    });

    // Stuck: highest stuck funds first
    stuck.sort((a, b) => {
      const diff = toMinorBigInt(b.currentTrackedBalanceMinor) - toMinorBigInt(a.currentTrackedBalanceMinor);
      if (diff !== 0n) return diff > 0n ? 1 : -1;
      return a.name.localeCompare(b.name);
    });

    return { activeAccounts: active, stuckAccounts: stuck, hiddenZeroRestricted: hiddenZero };
  }, [adAccounts]);

  const visibleAccounts = useMemo(() => {
    const base = accountTab === 'ACTIVE' ? activeAccounts : stuckAccounts;
    const q = searchQuery.trim().toLowerCase();
    if (!q) return base;
    return base.filter(
      (a) =>
        a.name.toLowerCase().includes(q) ||
        a.metaAdAccountId.toLowerCase().includes(q)
    );
  }, [accountTab, activeAccounts, stuckAccounts, searchQuery]);

  const openAlerts = useMemo(() => {
    return alerts
      .filter((a) => a.status === 'OPEN')
      .map((a) => ({ raw: a, ...summarizeAlert(a) }))
      .sort((a, b) => {
        if (a.critical !== b.critical) return a.critical ? -1 : 1;
        const tA = new Date(a.raw.createdAt || a.raw.updatedAt || 0).getTime();
        const tB = new Date(b.raw.createdAt || b.raw.updatedAt || 0).getTime();
        return tB - tA;
      });
  }, [alerts]);

  const handleDismissAlert = async (id: string) => {
    setDismissingId(id);
    queryClient.setQueryData<AlertDto[]>(['dashboard-alerts'], (old = []) =>
      old.map((item) => (item.id === id ? { ...item, status: 'ACKNOWLEDGED' as any } : item))
    );
    try {
      await acknowledgeAlertApi(id);
      queryClient.invalidateQueries({ queryKey: ['dashboard-alerts'] });
    } catch {
      queryClient.invalidateQueries({ queryKey: ['dashboard-alerts'] });
    } finally {
      setDismissingId(null);
    }
  };

  const handleDismissAllAlerts = async () => {
    if (openAlerts.length === 0) return;
    setDismissingAll(true);
    const ids = openAlerts.map((a) => a.raw.id);
    queryClient.setQueryData<AlertDto[]>(['dashboard-alerts'], (old = []) =>
      old.map((item) => (item.status === 'OPEN' ? { ...item, status: 'ACKNOWLEDGED' as any } : item))
    );
    try {
      await Promise.all(ids.map((id) => acknowledgeAlertApi(id)));
      queryClient.invalidateQueries({ queryKey: ['dashboard-alerts'] });
    } finally {
      setDismissingAll(false);
    }
  };

  const openCampaignSpend = (accountId?: string) => {
    setSpendModalAccountId(accountId);
    setSpendModalOpen(true);
  };

  const totalAccountsCount = metricsData ? metrics.totalAdAccounts : adAccounts.length;
  const activeAccountsCount = metricsData ? metrics.activeAdAccounts : activeAccounts.length;
  const restrictedAccountsCount = metricsData
    ? metrics.restrictedAdAccounts
    : adAccounts.length - activeAccounts.length;
  const lockedMinor = toMinorBigInt(metrics.totalLockedFundsMinor);

  return (
    <div className="space-y-5 pb-8 font-sans">
      {/* Minimal Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <div className="flex items-center gap-1.5">
              <h1 className="text-lg font-semibold text-[#111827] tracking-tight">
                Dashboard
              </h1>
              <HelpGuideButton guideId="dashboard" />
            </div>

            {!isUserFinance && adAccounts.length > 0 && (
              <>
                <span className="h-4 w-px bg-[#e5e7eb] hidden sm:inline-block" aria-hidden="true" />
                <div className="inline-flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => openCampaignSpend(activeAccounts[0]?.id || adAccounts[0]?.id)}
                    className="h-8 px-3 bg-[#0064e0] hover:bg-[#0052b8] text-white rounded-lg text-xs font-medium inline-flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer"
                  >
                    <BarChart3 className="w-3.5 h-3.5" />
                    <span>Campaign Spend</span>
                  </button>
                  <HelpGuideButton guideId="campaign-spend" />
                </div>
              </>
            )}
          </div>
          <p className="text-xs text-[#6b7280] mt-0.5">
            {isUserFinance
              ? 'Treasury balances, ledger activity, and alerts'
              : `${activeAccountsCount} active accounts · ${totalAccountsCount} total synced`}
          </p>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          {isUserAdmin && adsManagers.length > 0 && (
            <select
              value={selectedManagerId}
              onChange={(e) => setSelectedManagerId(e.target.value)}
              className="h-9 px-3 text-xs font-medium text-[#111827] bg-white border border-[#e5e7eb] rounded-lg focus:outline-none focus:border-[#0064e0] cursor-pointer"
              aria-label="Filter by manager"
            >
              <option value="ALL">All Managers</option>
              {adsManagers.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>

      {/* BoardUI Footer Stat Cards */}
      <StatCards
        variant="footer"
        stats={[
          {
            icon: Landmark,
            tone: 'blue',
            label: 'Agency Float',
            value: formatINR(metrics.agencyFreePoolMinor),
            caption: 'Available pool balance',
            delta: 'Pool',
            deltaColor: 'neutral',
            loading: isMetricsLoading && !metricsData,
          },
          {
            icon: Wallet,
            tone: 'emerald',
            label: 'Client Wallets',
            value: formatINR(metrics.totalClientFundsMinor),
            caption: 'Ready to allocate',
            delta: 'Active',
            deltaColor: 'lime',
            to: '/clients',
            loading: isMetricsLoading && !metricsData,
          },
          {
            icon: Building2,
            tone: 'purple',
            label: 'Vendor Payable',
            value: formatINR(metrics.totalVendorPayablesMinor),
            caption: 'Outstanding credit',
            delta: 'Credit',
            deltaColor: 'neutral',
            to: canAccessFinance ? '/vendors' : undefined,
            loading: isMetricsLoading && !metricsData,
          },
          {
            icon: Lock,
            tone: lockedMinor > 0n ? 'pink' : 'orange',
            label: 'Locked in Restricted',
            value: formatINR(metrics.totalLockedFundsMinor),
            caption: !isUserFinance
              ? stuckAccounts.length > 0
                ? `${stuckAccounts.length} account${stuckAccounts.length === 1 ? '' : 's'} with balance`
                : 'No stuck funds'
              : 'On restricted accounts',
            delta: lockedMinor > 0n || stuckAccounts.length > 0 ? `${stuckAccounts.length} flagged` : 'Clear',
            deltaColor: lockedMinor > 0n || stuckAccounts.length > 0 ? 'rose' : 'lime',
            to: !isUserFinance ? '/meta' : '/reconciliation',
            loading: isMetricsLoading && !metricsData,
          },
        ]}
      />

      {/* BoardUI Revenue / Balance Chart Card (live ad accounts data) */}
      {!isUserFinance && activeAccounts.length > 0 && (
        <RevenueChartCard
          title="Ad Account Balance vs Allocated Funds"
          currentLabel="Available Balance"
          previousLabel="Allocated Funds"
          comparisonSuffix="allocated"
          data={activeAccounts.slice(0, 10).map((acc: any) => ({
            label: String(acc.name || acc.metaAdAccountId || 'Account').slice(0, 12),
            current: Math.round(Number(acc.currentTrackedBalanceMinor || 0) / 100),
            previous: Math.round(Number(acc.allocatedFundsMinor || 0) / 100),
          }))}
        />
      )}

      {/* Clean 2-Card Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* LEFT (7 cols): Finance sees Recent Ledger; Admin & Ads Manager see Clean Active Accounts */}
        <div className="lg:col-span-7 bg-white border border-[#e5e7eb] rounded-lg overflow-hidden">
          {isUserFinance ? (
            <>
              <div className="px-4 py-3.5 border-b border-[#f3f4f6] flex items-center justify-between">
                <h2 className="text-sm font-semibold text-[#111827]">Recent Ledger Entries</h2>
                <NavLink to="/finance" className="text-xs font-medium text-[#0064e0] hover:underline">
                  Full ledger →
                </NavLink>
              </div>
              <div className="divide-y divide-[#f3f4f6] max-h-[460px] overflow-y-auto">
                {recentTransactions.length === 0 ? (
                  <div className="py-12 text-center text-xs text-[#6b7280]">
                    No ledger transactions yet.
                  </div>
                ) : (
                  recentTransactions.slice(0, 10).map((tx) => (
                    <div key={tx.id} className="px-4 py-3 flex items-center justify-between gap-4 hover:bg-[#f9fafb]">
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-[#111827] truncate">
                          {tx.description || humanizeTransactionType(tx.transactionType)}
                        </div>
                        <div className="text-xs text-[#6b7280] mt-0.5">
                          {humanizeTransactionType(tx.transactionType)} · {getRelativeTime(tx.postedAt)}
                        </div>
                      </div>
                      <div className="text-sm font-semibold text-[#111827] tabular-nums shrink-0">
                        {formatINR(tx.totalAmountMinor)}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </>
          ) : (
            <>
              {/* Header with clean minimal tabs + subtle search */}
              <div className="px-4 py-3 border-b border-[#f3f4f6] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-4">
                  <button
                    type="button"
                    onClick={() => setAccountTab('ACTIVE')}
                    className={`text-sm font-semibold pb-0.5 border-b-2 transition-colors cursor-pointer ${
                      accountTab === 'ACTIVE'
                        ? 'text-[#111827] border-[#0064e0]'
                        : 'text-[#6b7280] border-transparent hover:text-[#111827]'
                    }`}
                  >
                    Active Accounts
                    <span className="ml-1.5 text-xs font-normal text-[#6b7280]">
                      {activeAccounts.length}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setAccountTab('STUCK')}
                    className={`text-sm font-semibold pb-0.5 border-b-2 transition-colors cursor-pointer ${
                      accountTab === 'STUCK'
                        ? 'text-[#111827] border-rose-500'
                        : 'text-[#6b7280] border-transparent hover:text-[#111827]'
                    }`}
                  >
                    Stuck Funds
                    <span className="ml-1.5 text-xs font-normal text-[#6b7280]">
                      {stuckAccounts.length}
                    </span>
                  </button>
                </div>

                <div className="flex items-center gap-3">
                  <div className="relative w-44">
                    <Search className="w-3.5 h-3.5 text-[#9ca3af] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Filter..."
                      className="h-8 w-full pl-8 pr-7 text-xs bg-[#f9fafb] border border-[#e5e7eb] rounded-md text-[#111827] placeholder-[#9ca3af] focus:bg-white focus:outline-none focus:border-[#0064e0]"
                    />
                    {searchQuery && (
                      <button
                        type="button"
                        onClick={() => setSearchQuery('')}
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-[#9ca3af] hover:text-[#111827] cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    )}
                  </div>

                  <NavLink
                    to="/meta"
                    className="text-xs font-medium text-[#0064e0] hover:underline whitespace-nowrap"
                  >
                    All {totalAccountsCount} →
                  </NavLink>
                </div>
              </div>

              {/* Clean Minimal Table */}
              <div className="divide-y divide-[#f3f4f6] max-h-[460px] overflow-y-auto">
                {visibleAccounts.length === 0 ? (
                  <div className="py-12 px-4 text-center space-y-1">
                    <CheckCircle2 className="w-5 h-5 text-emerald-600 mx-auto" />
                    <div className="text-sm font-medium text-[#111827]">
                      {searchQuery
                        ? 'No matching accounts'
                        : accountTab === 'STUCK'
                        ? 'No funds stuck on restricted accounts'
                        : 'No active ad accounts'}
                    </div>
                    <p className="text-xs text-[#6b7280]">
                      {accountTab === 'STUCK' && hiddenZeroRestricted > 0
                        ? `${hiddenZeroRestricted} restricted accounts with ₹0.00 are hidden.`
                        : 'Open Meta Assets to manage or sync accounts.'}
                    </p>
                  </div>
                ) : (
                  visibleAccounts.map((acc) => {
                    const bal = toMinorBigInt(acc.currentTrackedBalanceMinor);
                    const alloc = toMinorBigInt(acc.allocatedFundsMinor);
                    const isStuck = accountTab === 'STUCK';
                    const isLow = !isStuck && bal < LOW_BALANCE_THRESHOLD_MINOR;

                    return (
                      <div
                        key={acc.id}
                        className="px-4 py-3 hover:bg-[#f9fafb] transition-colors flex items-center justify-between gap-4"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span
                              className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                                isStuck ? 'bg-rose-500' : isLow ? 'bg-amber-400' : 'bg-emerald-500'
                              }`}
                            />
                            <span className="text-sm font-medium text-[#111827] truncate">
                              {acc.name}
                            </span>
                          </div>
                          <div className="text-xs text-[#6b7280] font-mono mt-0.5 pl-3.5 flex items-center gap-2">
                            <span>{acc.metaAdAccountId}</span>
                            {alloc > 0n && (
                              <span className="font-sans text-[#0064e0]">
                                · Allocated {formatCurrency(acc.allocatedFundsMinor, acc.currencyCode)}
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-4 shrink-0">
                          <div className="text-right">
                            <div
                              className={`text-sm font-semibold tabular-nums ${
                                isStuck
                                  ? 'text-rose-600'
                                  : isLow
                                  ? 'text-amber-600'
                                  : 'text-[#111827]'
                              }`}
                            >
                              {formatCurrency(acc.currentTrackedBalanceMinor, acc.currencyCode)}
                            </div>
                            {isLow && (
                              <div className="text-[11px] text-amber-600">Low balance</div>
                            )}
                          </div>

                          {!isStuck ? (
                            <button
                              type="button"
                              onClick={() => openCampaignSpend(acc.id)}
                              className="text-xs font-medium text-[#0064e0] hover:bg-blue-50 px-2.5 py-1 rounded-md transition-colors cursor-pointer"
                            >
                              Spend
                            </button>
                          ) : (
                            <NavLink
                              to="/meta"
                              className="text-xs font-medium text-[#4b5563] hover:text-[#111827] hover:bg-[#f3f4f6] px-2.5 py-1 rounded-md transition-colors"
                            >
                              View
                            </NavLink>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {/* Quiet Footer */}
              <div className="px-4 py-2.5 bg-[#f9fafb] border-t border-[#f3f4f6] flex items-center justify-between text-xs text-[#6b7280]">
                <span>
                  {accountTab === 'STUCK'
                    ? `${hiddenZeroRestricted} restricted accounts with ₹0.00 hidden`
                    : `${activeAccounts.length} active · ${restrictedAccountsCount} restricted`}
                </span>
                <NavLink to="/meta" className="font-medium text-[#0064e0] hover:underline">
                  Meta Assets →
                </NavLink>
              </div>
            </>
          )}
        </div>

        {/* RIGHT (5 cols): Single Calm Tabbed Card (Alerts | Activity) */}
        <div className="lg:col-span-5 bg-white border border-[#e5e7eb] rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-[#f3f4f6] flex items-center justify-between gap-2">
            <div className="flex items-center gap-4">
              <button
                type="button"
                onClick={() => setRightTab('ALERTS')}
                className={`text-sm font-semibold pb-0.5 border-b-2 transition-colors cursor-pointer ${
                  rightTab === 'ALERTS'
                    ? 'text-[#111827] border-[#0064e0]'
                    : 'text-[#6b7280] border-transparent hover:text-[#111827]'
                }`}
              >
                Alerts
                <span className="ml-1.5 text-xs font-normal text-[#6b7280]">
                  {openAlerts.length}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setRightTab('ACTIVITY')}
                className={`text-sm font-semibold pb-0.5 border-b-2 transition-colors cursor-pointer ${
                  rightTab === 'ACTIVITY'
                    ? 'text-[#111827] border-[#0064e0]'
                    : 'text-[#6b7280] border-transparent hover:text-[#111827]'
                }`}
              >
                {canAccessFinance ? 'Recent Ledger' : 'Recent Funding'}
              </button>
            </div>

            {rightTab === 'ALERTS' && openAlerts.length > 0 && (
              <button
                type="button"
                onClick={handleDismissAllAlerts}
                disabled={dismissingAll}
                className="text-xs font-medium text-[#6b7280] hover:text-[#111827] cursor-pointer"
              >
                {dismissingAll ? 'Clearing...' : 'Mark all read'}
              </button>
            )}
          </div>

          {rightTab === 'ALERTS' ? (
            <>
              <div className="divide-y divide-[#f3f4f6] max-h-[460px] overflow-y-auto">
                {openAlerts.length === 0 ? (
                  <div className="py-12 px-4 text-center space-y-1">
                    <CheckCircle2 className="w-5 h-5 text-emerald-600 mx-auto" />
                    <div className="text-sm font-medium text-[#111827]">All clear</div>
                    <p className="text-xs text-[#6b7280]">No open alerts right now.</p>
                  </div>
                ) : (
                  openAlerts.slice(0, 12).map((item) => (
                    <div
                      key={item.raw.id}
                      className="px-4 py-3 hover:bg-[#f9fafb] transition-colors flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0 flex items-start gap-2.5">
                        <span
                          className={`w-2 h-2 rounded-full mt-1.5 shrink-0 ${
                            item.critical ? 'bg-rose-500' : 'bg-amber-400'
                          }`}
                        />
                        <div className="min-w-0">
                          <div className="text-sm font-medium text-[#111827] truncate">
                            {item.name}
                          </div>
                          <div className="text-xs text-[#6b7280] mt-0.5">
                            {item.detail}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-xs text-[#9ca3af] tabular-nums">
                          {getRelativeTime(item.raw.createdAt || item.raw.updatedAt)}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleDismissAlert(item.raw.id)}
                          disabled={dismissingId === item.raw.id}
                          className="p-1.5 text-[#9ca3af] hover:text-emerald-600 hover:bg-emerald-50 rounded-md transition-colors cursor-pointer"
                          title="Mark as read"
                        >
                          <Check className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>

              <div className="px-4 py-2.5 bg-[#f9fafb] border-t border-[#f3f4f6] flex items-center justify-between text-xs text-[#6b7280]">
                <span>
                  {openAlerts.length > 12 ? `Showing 12 of ${openAlerts.length} open alerts` : 'Critical alerts shown first'}
                </span>
                <NavLink to="/alerts" className="font-medium text-[#0064e0] hover:underline">
                  Alert Center →
                </NavLink>
              </div>
            </>
          ) : canAccessFinance ? (
            <>
              <div className="divide-y divide-[#f3f4f6] max-h-[460px] overflow-y-auto">
                {recentTransactions.length === 0 ? (
                  <div className="py-12 px-4 text-center text-xs text-[#6b7280]">
                    No recent ledger entries.
                  </div>
                ) : (
                  recentTransactions.slice(0, 8).map((tx) => (
                    <div
                      key={tx.id}
                      className="px-4 py-3 hover:bg-[#f9fafb] flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-[#111827] truncate">
                          {tx.description || humanizeTransactionType(tx.transactionType)}
                        </div>
                        <div className="text-xs text-[#6b7280] mt-0.5">
                          {humanizeTransactionType(tx.transactionType)} · {getRelativeTime(tx.postedAt)}
                        </div>
                      </div>
                      <div className="text-sm font-semibold text-[#111827] tabular-nums shrink-0">
                        {formatINR(tx.totalAmountMinor)}
                      </div>
                    </div>
                  ))
                )}
              </div>
              <div className="px-4 py-2.5 bg-[#f9fafb] border-t border-[#f3f4f6] flex items-center justify-between text-xs text-[#6b7280]">
                <span>Latest financial postings</span>
                <NavLink to="/finance" className="font-medium text-[#0064e0] hover:underline">
                  Full Ledger →
                </NavLink>
              </div>
            </>
          ) : (
            <>
              <div className="divide-y divide-[#f3f4f6] max-h-[460px] overflow-y-auto">
                {((recentFunding?.items || []) as any[])
                  .filter((s) => s.operationalState !== 'CANCELLED' && s.operationalState !== 'EXPIRED')
                  .slice(0, 8)
                  .map((s) => (
                    <div
                      key={s.id}
                      className="px-4 py-3 hover:bg-[#f9fafb] flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-[#111827] truncate">
                          {s.selectedAdAccount?.name || 'Ad Account'}
                        </div>
                        <div className="text-xs text-[#6b7280] mt-0.5">
                          {getRelativeTime(s.uiObservedAt || s.createdAt)}
                        </div>
                      </div>
                      <div className="text-sm font-semibold text-[#111827] tabular-nums shrink-0">
                        {formatINR(s.selectedAmountMinor || '0')}
                      </div>
                    </div>
                  ))}
                {((recentFunding?.items || []) as any[]).filter(
                  (s) => s.operationalState !== 'CANCELLED' && s.operationalState !== 'EXPIRED'
                ).length === 0 && (
                  <div className="py-12 px-4 text-center text-xs text-[#6b7280]">
                    No active funding captures yet.
                  </div>
                )}
              </div>
              <div className="px-4 py-2.5 bg-[#f9fafb] border-t border-[#f3f4f6] flex items-center justify-between text-xs text-[#6b7280]">
                <span>Active payment captures</span>
                <NavLink to="/meta-funding" className="font-medium text-[#0064e0] hover:underline">
                  Meta Funding →
                </NavLink>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Campaign Spend & Funds Modal */}
      {!isUserFinance && (
        <CampaignSpendModal
          isOpen={spendModalOpen}
          onClose={() => setSpendModalOpen(false)}
          adAccounts={adAccounts}
          initialAccountId={spendModalAccountId}
        />
      )}
    </div>
  );
};
