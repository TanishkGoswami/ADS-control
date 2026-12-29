import React, { useState, useMemo } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Scale,
  AlertTriangle,
  CheckCircle2,
  RefreshCw,
  Download,
  Search,
  Filter,
  ShieldCheck,
  Layers,
  ArrowRight,
  Info
} from 'lucide-react';
import { fetchReconciliationSnapshots, runReconciliationApi } from '../../lib/api';
import { formatINR } from '@ads-control/shared';
import { exportToCSV } from '../../lib/export';
import { InfoTooltip } from '../../components/InfoTooltip';
import { HelpGuideButton } from '../../components/HelpGuideButton';
import { NotificationModal } from '../../components/ModalDialog';
import { Chip, StatusDot } from '../../components/badges/chip';
import { StatCards } from '../../components/dashboard/stat-cards';
import { Skeleton } from '../../components/skeleton/skeleton';
import { Pagination } from '../../components/pagination/pagination';

export const ReconciliationPage: React.FC = () => {
  const queryClient = useQueryClient();

  const [searchQuery, setSearchQuery] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'DISCREPANCY' | 'MATCHED'>('ALL');
  const [page, setPage] = useState(1);
  const pageSize = 15;

  const [notification, setNotification] = useState<{
    isOpen: boolean;
    title: string;
    message: string;
    type: 'success' | 'error' | 'info';
  }>({
    isOpen: false,
    title: '',
    message: '',
    type: 'info'
  });

  // Queries (React Query Cached)
  const {
    data: snapshots = [],
    isLoading,
    isFetching,
    refetch
  } = useQuery({
    queryKey: ['reconciliation-snapshots'],
    queryFn: () => fetchReconciliationSnapshots(),
    staleTime: 1000 * 60 * 3
  });

  // Mutations
  const reconcileMutation = useMutation({
    mutationFn: runReconciliationApi,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['reconciliation-snapshots'] });
      queryClient.invalidateQueries({ queryKey: ['meta-accounts'] });
      queryClient.invalidateQueries({ queryKey: ['meta-accounts-all'] });
      setNotification({
        isOpen: true,
        title: 'Reconciliation Completed',
        message: 'Three-way truth audit completed across all active Meta ad accounts.',
        type: 'success'
      });
    },
    onError: (err: any) => {
      setNotification({
        isOpen: true,
        title: 'Reconciliation Failed',
        message: err?.response?.data?.message || err.message || 'Error running 3-way reconciliation audit',
        type: 'error'
      });
    }
  });

  // Filtered Snapshots
  const filteredSnapshots = useMemo(() => {
    return snapshots.filter((s: any) => {
      const accountName = (s.adAccount?.name || s.adAccountId || '').toLowerCase();
      const metaId = (s.adAccount?.metaAdAccountId || '').toLowerCase();
      const matchesSearch =
        searchQuery.trim() === '' ||
        accountName.includes(searchQuery.toLowerCase()) ||
        metaId.includes(searchQuery.toLowerCase());

      const matchesStatus = statusFilter === 'ALL' || s.status === statusFilter;
      return matchesSearch && matchesStatus;
    });
  }, [snapshots, searchQuery, statusFilter]);

  // Statistics
  const totalPages = Math.max(1, Math.ceil(filteredSnapshots.length / pageSize));
  const paginatedSnapshots = useMemo(() => {
    const start = (page - 1) * pageSize;
    return filteredSnapshots.slice(start, start + pageSize);
  }, [filteredSnapshots, page]);

  const matchedCount = snapshots.filter((s: any) => s.status === 'MATCHED').length;
  const discrepancyCount = snapshots.filter((s: any) => s.status === 'DISCREPANCY').length;
  const totalVarianceMinor = snapshots.reduce(
    (acc: bigint, s: any) => acc + (BigInt(s.varianceMinor || 0) < 0n ? -BigInt(s.varianceMinor || 0) : BigInt(s.varianceMinor || 0)),
    0n
  );

  const handleExportReconciliation = () => {
    exportToCSV(
      filteredSnapshots.map((s: any) => ({
        AccountName: s.adAccount?.name || s.adAccountId,
        MetaAdAccountId: s.adAccount?.metaAdAccountId || '',
        MetaReported: Number(s.metaReportedBalanceMinor || 0) / 100,
        LedgerBalance: Number(s.ledgerBalanceMinor || 0) / 100,
        LotsAllocated: Number(s.allocatedLotsSumMinor || 0) / 100,
        Variance: Number(s.varianceMinor || 0) / 100,
        Status: s.status
      })),
      'three_way_reconciliation_report'
    );
  };

  return (
    <div className="space-y-4 pb-8 font-sans">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-[#e4e7eb] bg-white p-4 shadow-xs">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-b from-purple-500 to-purple-600 text-white shadow-sm shadow-purple-500/20">
            <Scale className="h-5 w-5" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-[15px] font-bold tracking-tight text-[#0f172a]">
                Three-Way Truth Reconciliation
              </h1>
              <HelpGuideButton guideId="reconciliation" />
              <Chip variant="subtle" color={discrepancyCount > 0 ? 'yellow' : 'lime'}>
                <StatusDot color={discrepancyCount > 0 ? 'yellow' : 'lime'} />
                {snapshots.length === 0 ? 'Not run yet' : discrepancyCount > 0 ? `${discrepancyCount} Discrepancies` : 'All Matched'}
              </Chip>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            onClick={handleExportReconciliation}
            disabled={filteredSnapshots.length === 0}
            className="px-3 py-1.5 bg-white hover:bg-[#f1f5f9] border border-[#e4e7eb] rounded-xl text-xs font-medium text-[#0f172a] transition-colors flex items-center gap-1.5 shadow-2xs disabled:opacity-50"
            title="Export reconciliation report to CSV"
          >
            <Download className="w-3.5 h-3.5 text-[#64748b]" />
            <span>Export CSV</span>
          </button>

          <button
            onClick={() => reconcileMutation.mutate()}
            disabled={reconcileMutation.isPending}
            className="px-3.5 py-1.5 bg-[#0064e0] hover:bg-[#0052b8] text-white text-xs font-semibold rounded-xl shadow-xs transition-colors flex items-center gap-1.5 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${reconcileMutation.isPending ? 'animate-spin' : ''}`} />
            <span>{reconcileMutation.isPending ? 'Reconciling...' : 'Run Reconciliation'}</span>
          </button>
        </div>
      </div>

      {/* 3 Truth Explanation Pillars */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
        <div className="bg-white p-4 rounded-2xl border border-[#e4e7eb] shadow-xs space-y-1.5">
          <div className="flex items-center justify-between">
            <Chip variant="caption" color="blue">Truth Pillar 1</Chip>
            <InfoTooltip
              title="Meta API Truth"
              text="Live balance pulled straight from Meta Marketing Graph API."
              hinglishHelp="Meta ke servers par abhi live kitna balance dikh raha hai."
              side="left"
            />
          </div>
          <h4 className="font-bold text-xs text-[#0f172a]">Meta API Truth</h4>
          <p className="text-[11.5px] text-[#64748b] leading-relaxed">
            Live balance reported directly from Facebook / Meta Marketing Graph.
          </p>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-[#e4e7eb] shadow-xs space-y-1.5">
          <div className="flex items-center justify-between">
            <Chip variant="caption" color="purple">Truth Pillar 2</Chip>
            <InfoTooltip
              title="Ledger Truth"
              text="The balance recorded in Account 1100-META-PREPAYMENT via double-entry journal postings."
              hinglishHelp="Humare internal accounting ledger me is account ka posted balance kitna hai."
              side="left"
            />
          </div>
          <h4 className="font-bold text-xs text-[#0f172a]">Ledger Truth (1100)</h4>
          <p className="text-[11.5px] text-[#64748b] leading-relaxed">
            Double-entry posted journal balance in Prepayment accounts.
          </p>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-[#e4e7eb] shadow-xs space-y-1.5">
          <div className="flex items-center justify-between">
            <Chip variant="caption" color="lime">Truth Pillar 3</Chip>
            <InfoTooltip
              title="Lot Allocation Truth"
              text="Beneficial ownership breakdown of money assigned to this ad account from client wallets."
              hinglishHelp="Clients ke wallet se is ad account par kitna active budget allocate hua hai."
              side="left"
            />
          </div>
          <h4 className="font-bold text-xs text-[#0f172a]">Lot Allocation Truth</h4>
          <p className="text-[11.5px] text-[#64748b] leading-relaxed">
            Active beneficial fund lot ownership assigned for Clients &amp; Vendors.
          </p>
        </div>
      </div>

      {/* Stats Summary Bar */}
      <StatCards
        variant="footer"
        stats={[
          {
            icon: Layers,
            label: 'Accounts Audited',
            value: String(snapshots.length),
            caption: 'Total snapshots',
            delta: 'Audited',
            deltaColor: 'neutral',
            tone: 'blue',
            loading: isLoading
          },
          {
            icon: CheckCircle2,
            label: '100% Matched',
            value: String(matchedCount),
            caption: 'Zero variance',
            delta: 'Verified',
            deltaColor: 'lime',
            tone: 'emerald',
            loading: isLoading
          },
          {
            icon: AlertTriangle,
            label: 'Discrepancies',
            value: String(discrepancyCount),
            caption: 'Needs review',
            delta: discrepancyCount > 0 ? 'Action' : 'Clear',
            deltaColor: discrepancyCount > 0 ? 'rose' : 'lime',
            tone: 'orange',
            loading: isLoading
          },
          {
            icon: Scale,
            label: 'Total Variance',
            value: formatINR(totalVarianceMinor),
            caption: 'Absolute difference',
            delta: totalVarianceMinor === 0n ? 'Balanced' : 'Drift',
            deltaColor: totalVarianceMinor === 0n ? 'lime' : 'rose',
            tone: 'purple',
            loading: isLoading
          }
        ]}
      />

      {/* Main Table Card */}
      <div className="bg-white rounded-2xl border border-[#e4e7eb] shadow-xs overflow-hidden">
        {/* Toolbar */}
        <div className="p-3.5 border-b border-[#e4e7eb] bg-[#fafbfc] flex flex-col sm:flex-row items-center justify-between gap-3">
          <div className="relative w-full sm:w-80">
            <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[#94a3b8]" />
            <input
              type="text"
              placeholder="Search ad account name or Meta ID..."
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setPage(1);
              }}
              className="w-full pl-8 pr-3 py-1.5 bg-white border border-[#e4e7eb] rounded-xl text-xs text-[#0f172a] placeholder-[#94a3b8] focus:outline-none focus:border-[#0064e0] focus:ring-2 focus:ring-[#0064e0]/15 transition-colors"
            />
          </div>

          <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
            <div className="flex items-center gap-1 bg-[#f1f5f9] border border-[#e4e7eb] rounded-xl p-1 text-xs font-medium">
              {(['ALL', 'DISCREPANCY', 'MATCHED'] as const).map((status) => (
                <button
                  key={status}
                  onClick={() => {
                    setStatusFilter(status);
                    setPage(1);
                  }}
                  className={`px-2.5 py-1 rounded-lg transition-colors ${
                    statusFilter === status
                      ? 'bg-white text-[#0f172a] font-semibold shadow-xs'
                      : 'text-[#64748b] hover:text-[#0f172a]'
                  }`}
                >
                  {status === 'ALL'
                    ? 'All Accounts'
                    : status === 'DISCREPANCY'
                    ? 'Discrepancies'
                    : 'Matched'}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Table Content */}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#f8fafc] text-[#64748b] font-semibold text-[11px] uppercase tracking-wider border-b border-[#e4e7eb]">
              <tr>
                <th className="px-4 py-3">Ad Account</th>
                <th className="px-4 py-3 text-right">
                  <span className="inline-flex items-center gap-1">
                    Meta API Truth
                    <InfoTooltip
                      title="Meta Reported Balance"
                      text="Live balance from Meta Graph API."
                      hinglishHelp="Meta par abhi kitna balance hai."
                      side="top"
                    />
                  </span>
                </th>
                <th className="px-4 py-3 text-right">
                  <span className="inline-flex items-center gap-1">
                    Ledger (1100)
                    <InfoTooltip
                      title="Ledger 1100 Prepayment"
                      text="Amount recorded in accounting ledger."
                      hinglishHelp="Ledger me kitna record hai."
                      side="top"
                    />
                  </span>
                </th>
                <th className="px-4 py-3 text-right">
                  <span className="inline-flex items-center gap-1">
                    Lots Sum
                    <InfoTooltip
                      title="Active Lots Sum"
                      text="Total amount allocated from client wallets to this account."
                      hinglishHelp="Client wallet se allocate hua total amount."
                      side="top"
                    />
                  </span>
                </th>
                <th className="px-4 py-3 text-right">
                  <span className="inline-flex items-center gap-1">
                    Variance
                    <InfoTooltip
                      title="Calculated Variance"
                      text="Difference between Meta Balance and Allocated Lots."
                      hinglishHelp="Difference: Meta Balance minus Allocated Lots."
                      side="top"
                    />
                  </span>
                </th>
                <th className="px-4 py-3 text-center">Audit Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#f1f5f9] text-xs">
              {isLoading ? (
                Array.from({ length: 4 }).map((_, i) => (
                  <tr key={i}>
                    <td className="px-4 py-3"><Skeleton shape="text" className="h-4 w-44" /></td>
                    <td className="px-4 py-3"><Skeleton shape="text" className="h-4 w-20 ml-auto" /></td>
                    <td className="px-4 py-3"><Skeleton shape="text" className="h-4 w-20 ml-auto" /></td>
                    <td className="px-4 py-3"><Skeleton shape="text" className="h-4 w-20 ml-auto" /></td>
                    <td className="px-4 py-3"><Skeleton shape="text" className="h-4 w-16 ml-auto" /></td>
                    <td className="px-4 py-3"><Skeleton shape="rect" className="h-6 w-20 mx-auto" /></td>
                  </tr>
                ))
              ) : filteredSnapshots.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-xs text-[#64748b]">
                    No reconciliation records found. Click &ldquo;Run Reconciliation&rdquo; to audit all accounts.
                  </td>
                </tr>
              ) : (
                paginatedSnapshots.map((s: any) => {
                  const isMatched = s.status === 'MATCHED';
                  return (
                    <tr key={s.id} className="hover:bg-[#f8fafc] transition-colors">
                      <td className="px-4 py-3">
                        <div className="font-semibold text-[#0f172a]">
                          {s.adAccount?.name || 'Managed Ad Account'}
                        </div>
                        <div className="text-[11px] text-[#64748b] font-mono">
                          {s.adAccount?.metaAdAccountId || s.adAccountId}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-semibold text-[#0f172a] tabular-nums">
                        {formatINR(s.metaReportedBalanceMinor)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-semibold text-[#0f172a] tabular-nums">
                        {formatINR(s.ledgerBalanceMinor)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-semibold text-[#0f172a] tabular-nums">
                        {formatINR(s.allocatedLotsSumMinor)}
                      </td>
                      <td
                        className={`px-4 py-3 text-right font-mono font-bold tabular-nums ${
                          isMatched ? 'text-emerald-700' : 'text-amber-700'
                        }`}
                      >
                        {formatINR(s.varianceMinor)}
                      </td>
                      <td className="px-4 py-3 text-center">
                        <Chip variant="bold" color={isMatched ? 'lime' : 'yellow'}>
                          <StatusDot color={isMatched ? 'lime' : 'yellow'} />
                          {s.status}
                        </Chip>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {totalPages > 1 && (
          <div className="p-3 border-t border-[#e4e7eb] bg-[#fafbfc]">
            <Pagination page={page} totalPages={totalPages} onChange={setPage} />
          </div>
        )}
      </div>

      {/* Notification Modal */}
      <NotificationModal
        isOpen={notification.isOpen}
        title={notification.title}
        message={notification.message}
        type={notification.type}
        onClose={() => setNotification((prev) => ({ ...prev, isOpen: false }))}
      />
    </div>
  );
};
