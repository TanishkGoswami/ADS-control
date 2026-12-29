import React, { useState, useMemo } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Building2,
  Plus,
  TrendingUp,
  DollarSign,
  AlertTriangle,
  UserPlus,
  Download,
  RefreshCw,
  Search,
  CheckCircle2,
  Receipt,
  ArrowDownLeft,
  ArrowUpRight,
  Info
} from 'lucide-react';
import {
  fetchVendors,
  createVendorApi,
  recordVendorFundingBatchApi,
  recordVendorRepaymentApi
} from '../../lib/api';
import { formatINR, VendorDto } from '@ads-control/shared';
import { HelpGuideButton } from '../../components/HelpGuideButton';
import { exportToCSV } from '../../lib/export';
import { InfoTooltip } from '../../components/InfoTooltip';
import { NotificationModal } from '../../components/ModalDialog';
import { Chip, StatusDot } from '../../components/badges/chip';
import { StatCards } from '../../components/dashboard/stat-cards';
import { Skeleton } from '../../components/skeleton/skeleton';
import { Divider } from '../../components/divider/divider';

export const VendorsPage: React.FC = () => {
  const queryClient = useQueryClient();

  const [selectedVendorId, setSelectedVendorId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState<string>('');

  const [showOnboardModal, setShowOnboardModal] = useState<boolean>(false);
  const [showBatchModal, setShowBatchModal] = useState<boolean>(false);
  const [showRepaymentModal, setShowRepaymentModal] = useState<boolean>(false);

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

  // Onboard Vendor State
  const [newVendorName, setNewVendorName] = useState<string>('');
  const [newVendorRef, setNewVendorRef] = useState<string>('');
  const [newVendorEmail, setNewVendorEmail] = useState<string>('');
  const [newVendorPhone, setNewVendorPhone] = useState<string>('');

  // Batch Form State
  const [batchCode, setBatchCode] = useState<string>('');
  const [batchPrincipal, setBatchPrincipal] = useState<string>('100000');

  // Repayment Form State
  const [repaymentAmount, setRepaymentAmount] = useState<string>('50000');
  const [repaymentRef, setRepaymentRef] = useState<string>('');
  const [formError, setFormError] = useState<string>('');

  // Queries (React Query Cached)
  const {
    data: vendors = [],
    isLoading,
    isFetching,
    refetch: refetchVendors
  } = useQuery({
    queryKey: ['vendors-list'],
    queryFn: () => fetchVendors(),
    staleTime: 1000 * 60 * 3
  });

  // Filtered Vendors
  const filteredVendors = useMemo(() => {
    return vendors.filter((v) => {
      const matchesSearch =
        searchQuery.trim() === '' ||
        v.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        v.vendorReference.toLowerCase().includes(searchQuery.toLowerCase()) ||
        (v.email && v.email.toLowerCase().includes(searchQuery.toLowerCase()));
      return matchesSearch;
    });
  }, [vendors, searchQuery]);

  // Selected Vendor
  const selectedVendor = useMemo(() => {
    if (!vendors.length) return null;
    if (selectedVendorId) {
      return vendors.find((v) => v.id === selectedVendorId) || vendors[0];
    }
    return vendors[0];
  }, [vendors, selectedVendorId]);

  // Mutations
  const onboardMutation = useMutation({
    mutationFn: createVendorApi,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['vendors-list'] });
      setShowOnboardModal(false);
      setNewVendorName('');
      setNewVendorRef('');
      setNewVendorEmail('');
      setNewVendorPhone('');
      setFormError('');
      setNotification({
        isOpen: true,
        title: 'Vendor Created',
        message: 'New vendor successfully registered in the system.',
        type: 'success'
      });
    },
    onError: (err: any) => {
      setFormError(err?.response?.data?.message || err.message || 'Vendor could not be created.');
    }
  });

  const batchMutation = useMutation({
    mutationFn: recordVendorFundingBatchApi,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['vendors-list'] });
      queryClient.invalidateQueries({ queryKey: ['ledger-transactions'] });
      setShowBatchModal(false);
      setBatchCode('');
      setBatchPrincipal('100000');
      setFormError('');
      setNotification({
        isOpen: true,
        title: 'Funding Batch Recorded',
        message: 'Vendor funding batch recorded and credited to company bank.',
        type: 'success'
      });
    },
    onError: (err: any) => {
      setFormError(err?.response?.data?.message || err.message || 'Funding batch could not be created.');
    }
  });

  const repaymentMutation = useMutation({
    mutationFn: recordVendorRepaymentApi,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['vendors-list'] });
      queryClient.invalidateQueries({ queryKey: ['ledger-transactions'] });
      setShowRepaymentModal(false);
      setRepaymentRef('');
      setFormError('');
      setNotification({
        isOpen: true,
        title: 'Repayment Recorded',
        message: 'Vendor repayment recorded successfully and liability reduced.',
        type: 'success'
      });
    },
    onError: (err: any) => {
      setFormError(err?.response?.data?.message || err.message || 'Repayment could not be recorded.');
    }
  });

  const handleExportVendors = () => {
    exportToCSV(
      filteredVendors.map((v) => ({
        VendorRef: v.vendorReference,
        Name: v.name,
        Email: v.email || '',
        Phone: v.phone || '',
        TotalPrincipal: Number(v.totalPrincipalFundedMinor || 0) / 100,
        TotalRepaid: Number(v.totalRepaidMinor || 0) / 100,
        BalanceDue: Number(v.currentBalanceDueMinor || 0) / 100
      })),
      'vendor_credit_report'
    );
  };

  return (
    <div className="space-y-4 pb-8 font-sans">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-[#e4e7eb] bg-white p-4 shadow-xs">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-b from-emerald-500 to-emerald-600 text-white shadow-sm shadow-emerald-500/20">
            <Building2 className="h-5 w-5" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-[15px] font-bold tracking-tight text-[#0f172a]">
                Vendor Credit &amp; Overpayment Control
              </h1>
              <HelpGuideButton guideId="vendors" />
              <Chip variant="subtle" color="lime">
                {vendors.length} vendors
              </Chip>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            onClick={() => refetchVendors()}
            disabled={isFetching}
            className="px-3 py-1.5 bg-white hover:bg-[#f1f5f9] border border-[#e4e7eb] rounded-xl text-xs font-medium text-[#0f172a] transition-colors flex items-center gap-1.5 shadow-2xs"
            title="Refresh vendors"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-[#64748b] ${isFetching ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>

          <button
            onClick={handleExportVendors}
            disabled={filteredVendors.length === 0}
            className="px-3 py-1.5 bg-white hover:bg-[#f1f5f9] border border-[#e4e7eb] rounded-xl text-xs font-medium text-[#0f172a] transition-colors flex items-center gap-1.5 shadow-2xs disabled:opacity-50"
            title="Export vendor report to CSV"
          >
            <Download className="w-3.5 h-3.5 text-[#64748b]" />
            <span>Export CSV</span>
          </button>

          <button
            onClick={() => {
              setFormError('');
              setShowOnboardModal(true);
            }}
            className="px-3 py-1.5 bg-white hover:bg-[#f1f5f9] border border-[#e4e7eb] rounded-xl text-xs font-semibold text-[#0f172a] transition-colors flex items-center gap-1.5 shadow-2xs"
          >
            <UserPlus className="w-3.5 h-3.5 text-[#0064e0]" />
            <span>Onboard Vendor</span>
          </button>

          <button
            onClick={() => {
              setFormError('');
              setShowBatchModal(true);
            }}
            className="px-3.5 py-1.5 bg-[#0064e0] hover:bg-[#0052b8] text-white text-xs font-semibold rounded-xl shadow-xs transition-colors flex items-center gap-1.5"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Record Batch</span>
          </button>
        </div>
      </div>

      {/* Main Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Left 1 Col: Active Vendors List */}
        <div className="bg-white rounded-2xl border border-[#e4e7eb] shadow-xs flex flex-col overflow-hidden">
          {/* Search bar */}
          <div className="p-3 border-b border-[#e4e7eb] bg-[#fafbfc]">
            <div className="relative">
              <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[#94a3b8]" />
              <input
                type="text"
                placeholder="Search vendor name or ref..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-8 pr-3 py-1.5 bg-white border border-[#e4e7eb] rounded-xl text-xs text-[#0f172a] placeholder-[#94a3b8] focus:outline-none focus:border-[#0064e0] focus:ring-2 focus:ring-[#0064e0]/15 transition-colors"
              />
            </div>
          </div>

          <div className="p-3 flex-1 overflow-y-auto max-h-[520px] space-y-2.5">
            <Divider variant="single" align="start">
              Active Vendors ({filteredVendors.length})
            </Divider>

            {isLoading ? (
              <div aria-busy className="space-y-2.5">
                {Array.from({ length: 3 }).map((_, i) => (
                  <div key={i} className="rounded-xl border border-[#f1f5f9] p-3 space-y-2">
                    <Skeleton shape="text" className="h-3.5 w-3/4" />
                    <Skeleton shape="text" className="h-3 w-1/2" />
                    <Skeleton shape="text" className="h-4 w-full" />
                  </div>
                ))}
              </div>
            ) : filteredVendors.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[#d9e0e8] bg-[#fafbfc] p-8 text-center text-xs text-[#64748b]">
                No vendors found. Click &ldquo;Onboard Vendor&rdquo; to register a vendor.
              </div>
            ) : (
              filteredVendors.map((v) => {
                const isSelected = selectedVendor?.id === v.id;
                const balanceDue = BigInt(v.currentBalanceDueMinor || 0);

                return (
                  <div
                    key={v.id}
                    onClick={() => setSelectedVendorId(v.id)}
                    className={`p-3 rounded-xl border transition-all cursor-pointer space-y-1.5 ${
                      isSelected
                        ? 'bg-[#eff6ff]/70 border-[#0064e0] shadow-xs'
                        : 'bg-white border-[#e4e7eb] hover:border-[#cbd5e1] hover:bg-[#fafbfc]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <Chip variant="caption" color="blue" className="font-mono">
                          {v.vendorReference}
                        </Chip>
                        <span className="font-semibold text-xs text-[#0f172a] truncate">
                          {v.name}
                        </span>
                      </div>
                      <Chip variant="caption" color={balanceDue > 0n ? 'yellow' : 'lime'}>
                        <StatusDot color={balanceDue > 0n ? 'yellow' : 'lime'} />
                        {balanceDue > 0n ? 'PAYABLE' : 'CLEARED'}
                      </Chip>
                    </div>

                    <div className="text-[11px] text-[#64748b] truncate">
                      {v.email || v.phone || 'No contact specified'}
                    </div>

                    <div className="flex items-center justify-between text-xs pt-1.5 border-t border-[#f1f5f9] font-mono">
                      <span className="text-[#64748b] text-[11px] font-sans">To Repay:</span>
                      <span className="font-bold text-[#0f172a] tabular-nums">
                        {formatINR(v.currentBalanceDueMinor || 0)}
                      </span>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Right 2 Cols: Vendor Overview, Stats & Batches Ledger */}
        <div className="lg:col-span-2 space-y-4">
          {selectedVendor ? (
            <>
              {/* Top Banner Card */}
              <div className="bg-white rounded-2xl border border-[#e4e7eb] shadow-xs p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <Chip variant="subtle" color="blue" className="font-mono">
                      {selectedVendor.vendorReference}
                    </Chip>
                    <h2 className="text-base font-bold text-[#0f172a]">{selectedVendor.name}</h2>
                  </div>
                  <p className="text-xs text-[#64748b] mt-1">
                    {selectedVendor.email || 'No email'} • {selectedVendor.phone || 'No phone'}
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    onClick={() => {
                      setFormError('');
                      setShowRepaymentModal(true);
                    }}
                    className="px-3.5 py-2 bg-[#0064e0] hover:bg-[#0052b8] text-white text-xs font-semibold rounded-xl shadow-xs transition-colors flex items-center gap-1.5"
                  >
                    <ArrowDownLeft className="w-3.5 h-3.5" />
                    <span>Record Repayment</span>
                  </button>
                </div>
              </div>

              {/* 3 Metric Cards */}
              <StatCards
                variant="footer"
                className="grid-cols-1 sm:grid-cols-3 lg:grid-cols-3"
                stats={[
                  {
                    icon: TrendingUp,
                    label: 'Total Principal',
                    value: formatINR(selectedVendor.totalPrincipalFundedMinor || 0),
                    caption: 'Cumulative batches',
                    delta: 'Funded',
                    deltaColor: 'neutral',
                    tone: 'blue'
                  },
                  {
                    icon: CheckCircle2,
                    label: 'Total Repaid',
                    value: formatINR(selectedVendor.totalRepaidMinor || 0),
                    caption: 'Settled to date',
                    delta: 'Paid',
                    deltaColor: 'lime',
                    tone: 'emerald'
                  },
                  {
                    icon: AlertTriangle,
                    label: 'Balance Due',
                    value: formatINR(selectedVendor.currentBalanceDueMinor || 0),
                    caption: 'Remaining liability',
                    delta: BigInt(selectedVendor.currentBalanceDueMinor || 0) > 0n ? 'Payable' : 'Cleared',
                    deltaColor: BigInt(selectedVendor.currentBalanceDueMinor || 0) > 0n ? 'rose' : 'lime',
                    tone: 'orange'
                  }
                ]}
              />

              {/* Funding Batches Table Card */}
              <div className="bg-white rounded-2xl border border-[#e4e7eb] shadow-xs overflow-hidden">
                <div className="p-3 border-b border-[#e4e7eb] bg-[#fafbfc]">
                  <Divider variant="fill" align="start" contentClassName="flex w-full items-center justify-between gap-2 normal-case tracking-normal">
                    <span className="flex items-center gap-1.5 text-xs font-bold text-[#0f172a] uppercase tracking-wider">
                      <Receipt className="w-4 h-4 text-[#0064e0]" />
                      Vendor Funding Batches &amp; Repayments
                    </span>
                    <Chip variant="caption" color="gray" className="font-mono">
                      {selectedVendor.fundingBatches?.length || 0} Batches
                    </Chip>
                  </Divider>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#f8fafc] text-[#64748b] font-semibold text-[11px] uppercase tracking-wider border-b border-[#e4e7eb]">
                      <tr>
                        <th className="px-4 py-3">Batch Code</th>
                        <th className="px-4 py-3 text-right">Principal</th>
                        <th className="px-4 py-3 text-right">Repaid</th>
                        <th className="px-4 py-3 text-right">Outstanding</th>
                        <th className="px-4 py-3 text-center">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#f1f5f9] font-mono text-xs">
                      {!selectedVendor.fundingBatches || selectedVendor.fundingBatches.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="py-10 text-center text-xs text-[#64748b] font-sans">
                            No funding batches recorded for this vendor yet. Click &ldquo;Record Batch&rdquo; to fund.
                          </td>
                        </tr>
                      ) : (
                        selectedVendor.fundingBatches.map((b: any) => {
                          const outstanding = BigInt(b.principalAmountMinor) - BigInt(b.repaidAmountMinor || 0);
                          const isCleared = outstanding <= 0n;

                          return (
                            <tr key={b.id} className="hover:bg-[#f8fafc] transition-colors">
                              <td className="px-4 py-3 font-semibold text-[#0f172a]">
                                <div>{b.batchCode}</div>
                                <div className="text-[10px] text-[#64748b] font-normal font-sans">
                                  {new Date(b.createdAt).toLocaleDateString()}
                                </div>
                              </td>
                              <td className="px-4 py-3 text-right font-bold text-[#0f172a] tabular-nums">
                                {formatINR(b.principalAmountMinor)}
                              </td>
                              <td className="px-4 py-3 text-right text-emerald-700 font-bold tabular-nums">
                                {formatINR(b.repaidAmountMinor || 0)}
                              </td>
                              <td className="px-4 py-3 text-right text-amber-700 font-bold tabular-nums">
                                {formatINR(outstanding)}
                              </td>
                              <td className="px-4 py-3 text-center font-sans">
                                <Chip variant="bold" color={isCleared ? 'lime' : 'yellow'}>
                                  <StatusDot color={isCleared ? 'lime' : 'yellow'} />
                                  {isCleared ? 'CLEARED' : 'ACTIVE'}
                                </Chip>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          ) : (
            <div className="bg-white rounded-2xl border border-[#e4e7eb] shadow-xs p-12 text-center text-xs text-[#64748b]">
              Select a vendor from the list to view balances, funding batches, and record repayments.
            </div>
          )}
        </div>
      </div>

      {/* Modal: Onboard Vendor */}
      {showOnboardModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white rounded-xl border border-[#e4e6eb] shadow-xl w-full max-w-md overflow-hidden animate-in zoom-in-95 duration-150">
            <div className="p-4 border-b border-[#e4e6eb] bg-[#fafbfc] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <UserPlus className="w-4 h-4 text-[#0064e0]" />
                <h3 className="text-sm font-semibold text-[#0a1317]">Onboard New Vendor</h3>
              </div>
              <InfoTooltip
                title="Vendor Onboarding"
                text="Register a funding partner / vendor from whom the agency receives credit lines."
                hinglishHelp="Naya vendor add karein jisse agency funding aur cards receive karti hai."
                side="bottom"
              />
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                onboardMutation.mutate({
                  name: newVendorName,
                  vendorReference: newVendorRef || `VEN-${Date.now().toString().slice(-4)}`,
                  email: newVendorEmail,
                  phone: newVendorPhone
                });
              }}
              className="p-4 space-y-3"
            >
              {formError && (
                <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-700">
                  {formError}
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-[#0a1317] mb-1">
                  Vendor Name *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Apex Global Funding"
                  value={newVendorName}
                  onChange={(e) => setNewVendorName(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs bg-white border border-[#d1d5db] rounded-lg text-[#0a1317] focus:border-[#0064e0] focus:ring-1 focus:ring-[#0064e0] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#0a1317] mb-1">
                  Vendor Reference Code
                </label>
                <input
                  type="text"
                  placeholder="e.g. VEN-01 (Auto-generated if empty)"
                  value={newVendorRef}
                  onChange={(e) => setNewVendorRef(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs bg-white border border-[#d1d5db] rounded-lg text-[#0a1317] font-mono focus:border-[#0064e0] focus:ring-1 focus:ring-[#0064e0] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#0a1317] mb-1">
                  Contact Email
                </label>
                <input
                  type="email"
                  placeholder="vendor@partners.com"
                  value={newVendorEmail}
                  onChange={(e) => setNewVendorEmail(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs bg-white border border-[#d1d5db] rounded-lg text-[#0a1317] focus:border-[#0064e0] focus:ring-1 focus:ring-[#0064e0] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#0a1317] mb-1">
                  Contact Phone
                </label>
                <input
                  type="text"
                  placeholder="+91 9876543210"
                  value={newVendorPhone}
                  onChange={(e) => setNewVendorPhone(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs bg-white border border-[#d1d5db] rounded-lg text-[#0a1317] focus:border-[#0064e0] focus:ring-1 focus:ring-[#0064e0] focus:outline-none"
                />
              </div>

              <div className="pt-3 flex items-center justify-end gap-2 border-t border-[#e4e6eb]">
                <button
                  type="button"
                  onClick={() => setShowOnboardModal(false)}
                  className="px-3.5 py-1.5 bg-white border border-[#e4e6eb] text-xs font-medium text-[#657383] hover:text-[#0a1317] hover:bg-[#f0f2f5] rounded-lg transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={onboardMutation.isPending}
                  className="px-4 py-1.5 bg-[#0064e0] hover:bg-[#0052b8] text-white text-xs font-semibold rounded-lg shadow-sm disabled:opacity-50 transition-colors"
                >
                  {onboardMutation.isPending ? 'Onboarding...' : 'Onboard Vendor'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Record Funding Batch */}
      {showBatchModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white rounded-xl border border-[#e4e6eb] shadow-xl w-full max-w-md overflow-hidden animate-in zoom-in-95 duration-150">
            <div className="p-4 border-b border-[#e4e6eb] bg-[#fafbfc] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Plus className="w-4 h-4 text-[#0064e0]" />
                <h3 className="text-sm font-semibold text-[#0a1317]">Record Vendor Funding Batch</h3>
              </div>
              <InfoTooltip
                title="Vendor Funding Batch"
                text="Records receipt of credit funds into the company bank ledger from the vendor."
                hinglishHelp="Vendor se receive hua fund record karein jisse bank balance aur vendor payable badhta hai."
                side="bottom"
                align="end"
              />
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!selectedVendor) return;
                batchMutation.mutate({
                  vendorId: selectedVendor.id,
                  batchCode: batchCode || `BATCH-${Date.now().toString().slice(-4)}`,
                  principalAmountRupees: parseFloat(batchPrincipal) || 0
                });
              }}
              className="p-4 space-y-3"
            >
              {formError && (
                <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-700">
                  {formError}
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-[#0a1317] mb-1">
                  Selected Vendor
                </label>
                <div className="p-2 bg-[#f8fafc] border border-[#e4e6eb] rounded-lg text-xs font-semibold text-[#0a1317]">
                  {selectedVendor?.name} ({selectedVendor?.vendorReference})
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#0a1317] mb-1">
                  Batch Code / UTR
                </label>
                <input
                  type="text"
                  placeholder="e.g. BATCH-5805"
                  value={batchCode}
                  onChange={(e) => setBatchCode(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs bg-white border border-[#d1d5db] rounded-lg text-[#0a1317] font-mono focus:border-[#0064e0] focus:ring-1 focus:ring-[#0064e0] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#0a1317] mb-1">
                  Principal Amount (₹ INR) *
                </label>
                <input
                  type="number"
                  required
                  min="1"
                  step="0.01"
                  value={batchPrincipal}
                  onChange={(e) => setBatchPrincipal(e.target.value)}
                  placeholder="e.g. 100000"
                  className="w-full px-3 py-1.5 text-xs bg-white border border-[#d1d5db] rounded-lg text-[#0a1317] font-mono focus:border-[#0064e0] focus:ring-1 focus:ring-[#0064e0] focus:outline-none"
                />
              </div>

              <div className="pt-3 flex items-center justify-end gap-2 border-t border-[#e4e6eb]">
                <button
                  type="button"
                  onClick={() => setShowBatchModal(false)}
                  className="px-3.5 py-1.5 bg-white border border-[#e4e6eb] text-xs font-medium text-[#657383] hover:text-[#0a1317] hover:bg-[#f0f2f5] rounded-lg transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={batchMutation.isPending}
                  className="px-4 py-1.5 bg-[#0064e0] hover:bg-[#0052b8] text-white text-xs font-semibold rounded-lg shadow-sm disabled:opacity-50 transition-colors"
                >
                  {batchMutation.isPending ? 'Recording...' : 'Record Funding Batch'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Record Repayment */}
      {showRepaymentModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white rounded-xl border border-[#e4e6eb] shadow-xl w-full max-w-md overflow-hidden animate-in zoom-in-95 duration-150">
            <div className="p-4 border-b border-[#e4e6eb] bg-[#fafbfc] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ArrowDownLeft className="w-4 h-4 text-[#0064e0]" />
                <h3 className="text-sm font-semibold text-[#0a1317]">Record Vendor Repayment</h3>
              </div>
              <InfoTooltip
                title="Vendor Repayment"
                text="Pay back the vendor reducing the current outstanding balance."
                hinglishHelp="Vendor ko repayment karein taaki unka Balance Due kam ho sake."
                side="bottom"
                align="end"
              />
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!selectedVendor) return;
                repaymentMutation.mutate({
                  vendorId: selectedVendor.id,
                  amountRupees: parseFloat(repaymentAmount) || 0,
                  paymentReference: repaymentRef || `REP-${Date.now().toString().slice(-4)}`
                });
              }}
              className="p-4 space-y-3"
            >
              {formError && (
                <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-700">
                  {formError}
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-[#0a1317] mb-1">
                  Vendor
                </label>
                <div className="p-2 bg-[#f8fafc] border border-[#e4e6eb] rounded-lg text-xs font-semibold text-[#0a1317]">
                  {selectedVendor?.name} (Outstanding: {formatINR(selectedVendor?.currentBalanceDueMinor || 0)})
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#0a1317] mb-1">
                  Repayment Amount (₹ INR) *
                </label>
                <input
                  type="number"
                  required
                  min="1"
                  step="0.01"
                  value={repaymentAmount}
                  onChange={(e) => setRepaymentAmount(e.target.value)}
                  placeholder="e.g. 50000"
                  className="w-full px-3 py-1.5 text-xs bg-white border border-[#d1d5db] rounded-lg text-[#0a1317] font-mono focus:border-[#0064e0] focus:ring-1 focus:ring-[#0064e0] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#0a1317] mb-1">
                  Payment Reference / Bank UTR
                </label>
                <input
                  type="text"
                  placeholder="e.g. UTR-AXIS-982736"
                  value={repaymentRef}
                  onChange={(e) => setRepaymentRef(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs bg-white border border-[#d1d5db] rounded-lg text-[#0a1317] font-mono focus:border-[#0064e0] focus:ring-1 focus:ring-[#0064e0] focus:outline-none"
                />
              </div>

              <div className="pt-3 flex items-center justify-end gap-2 border-t border-[#e4e6eb]">
                <button
                  type="button"
                  onClick={() => setShowRepaymentModal(false)}
                  className="px-3.5 py-1.5 bg-white border border-[#e4e6eb] text-xs font-medium text-[#657383] hover:text-[#0a1317] hover:bg-[#f0f2f5] rounded-lg transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={repaymentMutation.isPending}
                  className="px-4 py-1.5 bg-[#0064e0] hover:bg-[#0052b8] text-white text-xs font-semibold rounded-lg shadow-sm disabled:opacity-50 transition-colors"
                >
                  {repaymentMutation.isPending ? 'Recording...' : 'Record Repayment'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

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
