import React, { useState, useMemo } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  BookOpenCheck,
  ShieldCheck,
  Filter,
  Plus,
  RotateCcw,
  Download,
  RefreshCw,
  Search,
  CheckCircle2,
  AlertCircle,
  FileSpreadsheet,
  ArrowUpRight,
  ArrowDownLeft,
  Info
} from 'lucide-react';
import {
  fetchLedgerTransactions,
  fetchLedgerAccounts,
  postManualJournalTransactionApi,
  reverseTransactionApi
} from '../../lib/api';
import { HelpGuideButton } from '../../components/HelpGuideButton';
import {
  formatINR,
  formatDateTime,
  FinancialLedgerTransactionDto,
  toPaise,
  TransactionType,
  EntryType
} from '@ads-control/shared';
import { exportToCSV } from '../../lib/export';
import { InfoTooltip } from '../../components/InfoTooltip';
import { ConfirmDialog, NotificationModal } from '../../components/ModalDialog';
import { Chip, StatusDot } from '../../components/badges/chip';
import { SimpleComboBox } from '../../components/combobox/combobox';
import { Skeleton } from '../../components/skeleton/skeleton';
import { Divider } from '../../components/divider/divider';

export const LedgerPage: React.FC = () => {
  const queryClient = useQueryClient();

  const [selectedTxId, setSelectedTxId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [typeFilter, setTypeFilter] = useState<string>('ALL');

  const [showPostModal, setShowPostModal] = useState<boolean>(false);
  const [reverseModalState, setReverseModalState] = useState<{
    isOpen: boolean;
    tx: FinancialLedgerTransactionDto | null;
    reason: string;
  }>({
    isOpen: false,
    tx: null,
    reason: ''
  });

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

  // Manual Transaction Form State
  const [debitAccount, setDebitAccount] = useState<string>('1000-BANK');
  const [creditAccount, setCreditAccount] = useState<string>('2000-CLIENT-WALLETS');
  const [amountRupees, setAmountRupees] = useState<string>('10000');
  const [description, setDescription] = useState<string>('');
  const [postError, setPostError] = useState<string>('');

  // Queries (Cached with React Query for instant tab switching)
  const {
    data: transactions = [],
    isLoading: isTxLoading,
    isFetching: isTxFetching,
    refetch: refetchTransactions
  } = useQuery({
    queryKey: ['ledger-transactions'],
    queryFn: () => fetchLedgerTransactions(),
    staleTime: 1000 * 60 * 3
  });

  const { data: accounts = [] } = useQuery({
    queryKey: ['ledger-accounts'],
    queryFn: () => fetchLedgerAccounts(),
    staleTime: 1000 * 60 * 10
  });

  // Filtered transactions
  const filteredTransactions = useMemo(() => {
    return transactions.filter((tx) => {
      const matchesSearch =
        searchQuery.trim() === '' ||
        tx.transactionCode.toLowerCase().includes(searchQuery.toLowerCase()) ||
        tx.description.toLowerCase().includes(searchQuery.toLowerCase()) ||
        tx.transactionType.toLowerCase().includes(searchQuery.toLowerCase());

      const matchesType = typeFilter === 'ALL' || tx.transactionType === typeFilter;
      return matchesSearch && matchesType;
    });
  }, [transactions, searchQuery, typeFilter]);

  // Selected Transaction
  const selectedTx = useMemo(() => {
    if (!transactions.length) return null;
    if (selectedTxId) {
      return transactions.find((t) => t.id === selectedTxId) || transactions[0];
    }
    return transactions[0];
  }, [transactions, selectedTxId]);

  // Mutations
  const postMutation = useMutation({
    mutationFn: postManualJournalTransactionApi,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['ledger-transactions'] });
      queryClient.invalidateQueries({ queryKey: ['ledger-accounts'] });
      setShowPostModal(false);
      setDescription('');
      setPostError('');
      setNotification({
        isOpen: true,
        title: 'Entry Posted',
        message: 'Double-entry journal entry successfully recorded into the immutable ledger.',
        type: 'success'
      });
    },
    onError: (err: any) => {
      setPostError(err?.response?.data?.message || err.message || 'Error posting journal entry');
    }
  });

  const reverseMutation = useMutation({
    mutationFn: ({ txId, reason }: { txId: string; reason: string }) =>
      reverseTransactionApi(txId, reason),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['ledger-transactions'] });
      queryClient.invalidateQueries({ queryKey: ['ledger-accounts'] });
      setReverseModalState({ isOpen: false, tx: null, reason: '' });
      setNotification({
        isOpen: true,
        title: 'Transaction Reversed',
        message: 'Mirror correction entries have been posted to the ledger.',
        type: 'success'
      });
    },
    onError: (err: any) => {
      setNotification({
        isOpen: true,
        title: 'Reversal Failed',
        message: err?.response?.data?.message || err.message || 'Could not reverse transaction',
        type: 'error'
      });
    }
  });

  const handlePostSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (debitAccount === creditAccount) {
      setPostError('Debit and Credit accounts must be distinct.');
      return;
    }
    const amt = parseFloat(amountRupees);
    if (!amt || amt <= 0) {
      setPostError('Please enter a valid positive amount.');
      return;
    }
    const amountMinor = toPaise(amt).toString();
    postMutation.mutate({
      transactionType: TransactionType.CORRECTION_REVERSAL,
      description: description || 'Manual journal adjustment entry',
      entries: [
        { accountCode: debitAccount, entryType: EntryType.DEBIT, amountMinor },
        { accountCode: creditAccount, entryType: EntryType.CREDIT, amountMinor }
      ]
    });
  };

  const handleExportLedger = () => {
    exportToCSV(
      filteredTransactions.map((tx) => ({
        TxCode: tx.transactionCode,
        Type: tx.transactionType,
        Description: tx.description,
        Amount: Number(tx.totalAmountMinor) / 100,
        Currency: tx.currencyCode,
        PostedAt: tx.postedAt
      })),
      'ledger_journal_entries'
    );
  };

  const uniqueTypes = useMemo(() => {
    const set = new Set(transactions.map((t) => t.transactionType));
    return ['ALL', ...Array.from(set)];
  }, [transactions]);

  return (
    <div className="space-y-4 pb-8 font-sans">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-[#e4e7eb] bg-white p-4 shadow-xs">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-b from-blue-500 to-blue-600 text-white shadow-sm shadow-blue-500/20">
            <BookOpenCheck className="h-5 w-5" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-[15px] font-bold tracking-tight text-[#0f172a]">
                Immutable Financial Ledger
              </h1>
              <HelpGuideButton guideId="finance" />
              <Chip variant="subtle" color="lime">
                <ShieldCheck className="w-3 h-3" />
                <span>Σ Debit == Σ Credit</span>
                <InfoTooltip
                  title="Balance Invariant"
                  text="Every single journal entry has equal Debit and Credit values. Unbalanced transactions are rejected automatically by the database."
                  hinglishHelp="Koi bhi transaction tabhi post hota hai jab total Debit aur Credit bilkul barabar ho."
                  side="bottom"
                />
              </Chip>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            onClick={() => refetchTransactions()}
            disabled={isTxFetching}
            className="px-3 py-1.5 bg-white hover:bg-[#f1f5f9] border border-[#e4e7eb] rounded-xl text-xs font-medium text-[#0f172a] transition-colors flex items-center gap-1.5 shadow-2xs"
            title="Refresh ledger"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-[#64748b] ${isTxFetching ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>

          <button
            onClick={handleExportLedger}
            disabled={filteredTransactions.length === 0}
            className="px-3 py-1.5 bg-white hover:bg-[#f1f5f9] border border-[#e4e7eb] rounded-xl text-xs font-medium text-[#0f172a] transition-colors flex items-center gap-1.5 shadow-2xs disabled:opacity-50"
            title="Export ledger entries to CSV"
          >
            <Download className="w-3.5 h-3.5 text-[#64748b]" />
            <span>Export CSV</span>
          </button>

          <button
            onClick={() => {
              setPostError('');
              setShowPostModal(true);
            }}
            className="px-3.5 py-1.5 bg-[#0064e0] hover:bg-[#0052b8] text-white text-xs font-semibold rounded-xl shadow-xs transition-colors flex items-center gap-1.5"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Post Entry</span>
          </button>
        </div>
      </div>

      {/* Main Container */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Left 2 Cols: Search, Filters & Transaction Stream */}
        <div className="lg:col-span-2 bg-white rounded-2xl border border-[#e4e7eb] shadow-xs flex flex-col overflow-hidden">
          {/* Filter Toolbar */}
          <div className="p-3.5 border-b border-[#e4e7eb] bg-[#fafbfc] flex flex-col sm:flex-row items-center justify-between gap-2.5">
            <div className="relative w-full sm:w-72">
              <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[#94a3b8]" />
              <input
                type="text"
                placeholder="Search Tx code or description..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-8 pr-3 py-1.5 bg-white border border-[#e4e7eb] rounded-xl text-xs text-[#0f172a] placeholder-[#94a3b8] focus:outline-none focus:border-[#0064e0] focus:ring-2 focus:ring-[#0064e0]/15 transition-colors"
              />
            </div>

            <div className="w-full sm:w-56">
              <SimpleComboBox
                ariaLabel="Filter transaction type"
                value={typeFilter}
                onChange={(val) => setTypeFilter(val || 'ALL')}
                options={uniqueTypes.map((type) => ({
                  value: type,
                  label:
                    type === 'ALL'
                      ? 'All Types'
                      : type === 'CLIENT_PAYMENT'
                      ? 'Client Payments'
                      : type === 'CLIENT_CAMPAIGN_ALLOCATION'
                      ? 'Allocations'
                      : type === 'VENDOR_FUNDING_RECEIPT'
                      ? 'Vendor Funding'
                      : type,
                }))}
              />
            </div>
          </div>

          {/* Transaction Stream Body */}
          <div className="p-3 flex-1 overflow-y-auto max-h-[560px] space-y-2.5">
            {isTxLoading ? (
              <div aria-busy className="space-y-2.5">
                {Array.from({ length: 4 }).map((_, i) => (
                  <div key={i} className="rounded-xl border border-[#f1f5f9] p-3.5 space-y-2">
                    <div className="flex items-center justify-between gap-3">
                      <Skeleton shape="text" className="h-4 w-40" />
                      <Skeleton shape="text" className="h-4 w-24" />
                    </div>
                    <Skeleton shape="text" className="h-3.5 w-3/4" />
                    <Skeleton shape="text" className="h-3 w-1/3" />
                  </div>
                ))}
              </div>
            ) : filteredTransactions.length === 0 ? (
              <div className="p-12 text-center text-xs text-[#64748b]">
                No journal transactions matched your filter.
              </div>
            ) : (
              filteredTransactions.map((tx) => {
                const isSelected = selectedTx?.id === tx.id;
                const isReversal = tx.transactionType === TransactionType.CORRECTION_REVERSAL;

                return (
                  <div
                    key={tx.id}
                    onClick={() => setSelectedTxId(tx.id)}
                    className={`p-3.5 rounded-xl border transition-all cursor-pointer space-y-2 ${
                      isSelected
                        ? 'bg-[#eff6ff]/70 border-[#0064e0] shadow-xs'
                        : 'bg-white border-[#e4e7eb] hover:border-[#cbd5e1] hover:bg-[#fafbfc]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0 flex-wrap">
                        <span className="text-xs font-mono font-bold text-[#0064e0] truncate">
                          {tx.transactionCode}
                        </span>
                        <Chip
                          variant="caption"
                          color={
                            isReversal
                              ? 'yellow'
                              : tx.transactionType === 'CLIENT_PAYMENT'
                              ? 'lime'
                              : tx.transactionType === 'CLIENT_CAMPAIGN_ALLOCATION'
                              ? 'blue'
                              : 'gray'
                          }
                          className="font-mono"
                        >
                          <StatusDot
                            color={
                              isReversal
                                ? 'yellow'
                                : tx.transactionType === 'CLIENT_PAYMENT'
                                ? 'lime'
                                : tx.transactionType === 'CLIENT_CAMPAIGN_ALLOCATION'
                                ? 'blue'
                                : 'neutral'
                            }
                          />
                          {tx.transactionType}
                        </Chip>
                      </div>
                      <span className="text-xs font-bold font-mono text-[#0f172a] tabular-nums shrink-0">
                        {formatINR(tx.totalAmountMinor)}
                      </span>
                    </div>

                    <p className="text-xs text-[#475569] leading-snug line-clamp-2">
                      {tx.description}
                    </p>

                    <div className="flex items-center justify-between text-[11px] text-[#64748b] font-mono pt-1.5 border-t border-[#f1f5f9]">
                      <span>Posted: {formatDateTime(tx.postedAt)}</span>
                      <Chip variant="caption" color="blue">
                        {tx.entries?.length || 0} Account Entries
                      </Chip>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Right 1 Col: Transaction Inspection & Verification Drawer */}
        <div className="bg-white rounded-2xl border border-[#e4e7eb] shadow-xs p-4 space-y-4">
          {selectedTx ? (
            <>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-1.5">
                    <span className="text-[10px] font-mono uppercase text-[#0064e0] font-bold tracking-wider">
                      Audit Inspection
                    </span>
                    <InfoTooltip
                      title="Inspection Details"
                      text="Breakdown of the debits and credits posted for this specific transaction."
                      hinglishHelp="Is box me aap is transaction ke debit aur credit accounts ka exact split dekh sakte hain."
                      side="left"
                    />
                  </div>
                  <h2 className="text-xs font-bold font-mono text-[#0f172a] mt-0.5">
                    {selectedTx.transactionCode}
                  </h2>
                  <p className="text-xs text-[#64748b] mt-0.5 leading-snug">
                    {selectedTx.description}
                  </p>
                </div>

                <button
                  onClick={() =>
                    setReverseModalState({
                      isOpen: true,
                      tx: selectedTx,
                      reason: ''
                    })
                  }
                  className="px-2.5 py-1.5 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 rounded-xl text-xs font-semibold flex items-center gap-1 shrink-0 transition-colors shadow-2xs"
                  title="Reverse transaction creating mirror entries"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Reverse</span>
                </button>
              </div>

              <Divider variant="single" />

              {/* Meta Info Box */}
              <div className="p-3 rounded-xl bg-[#f8fafc] border border-[#e4e7eb] space-y-1.5 text-xs font-mono">
                <div className="flex justify-between text-[#64748b]">
                  <span>Type:</span>
                  <span className="text-[#0f172a] font-bold">{selectedTx.transactionType}</span>
                </div>
                <div className="flex justify-between text-[#64748b]">
                  <span>Currency:</span>
                  <span className="text-[#0f172a] font-semibold">{selectedTx.currencyCode}</span>
                </div>
                <div className="flex justify-between text-[#64748b]">
                  <span>Timestamp:</span>
                  <span className="text-[#0f172a]">{formatDateTime(selectedTx.postedAt)}</span>
                </div>
              </div>

              {/* Accounts Split Table */}
              <div className="space-y-2.5">
                <Divider variant="fill" align="start" contentClassName="flex w-full items-center justify-between normal-case tracking-normal">
                  <span className="text-xs font-bold text-[#0f172a]">Accounts Split</span>
                  <Chip variant="caption" color="lime">
                    <CheckCircle2 className="w-3 h-3" />
                    Verified
                  </Chip>
                </Divider>

                <div className="overflow-hidden border border-[#e4e7eb] rounded-xl">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-[#f8fafc] text-[#64748b] text-[10px] uppercase font-semibold border-b border-[#e4e7eb]">
                      <tr>
                        <th className="px-2.5 py-2">Account</th>
                        <th className="px-2.5 py-2 text-right">Debit (Dr)</th>
                        <th className="px-2.5 py-2 text-right">Credit (Cr)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#f1f5f9] font-mono text-xs">
                      {selectedTx.entries?.map((entry: any) => {
                        const matchedAccount = entry.account || accounts.find((a: any) => a.id === entry.accountId);
                        const accountCode = matchedAccount?.accountCode || entry.accountName || entry.accountId;
                        const accountTitle = matchedAccount?.name;

                        return (
                          <tr key={entry.id} className="hover:bg-[#fafbfc]">
                            <td className="px-2.5 py-2 font-semibold text-[#0f172a]">
                              <div className="truncate max-w-[160px]">{accountCode}</div>
                              {accountTitle ? (
                                <div className="text-[10px] text-[#64748b] font-normal font-sans">
                                  {accountTitle}
                                </div>
                              ) : null}
                            </td>
                            <td className="px-2.5 py-2 text-right text-emerald-700 font-bold tabular-nums">
                              {entry.entryType === 'DEBIT' ? formatINR(entry.amountMinor) : '—'}
                            </td>
                            <td className="px-2.5 py-2 text-right text-blue-700 font-bold tabular-nums">
                              {entry.entryType === 'CREDIT' ? formatINR(entry.amountMinor) : '—'}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          ) : (
            <div className="p-8 text-center text-xs text-[#64748b]">
              Select a journal entry from the left list to inspect its double-entry postings.
            </div>
          )}
        </div>
      </div>

      {/* Modal: Post Manual Entry */}
      {showPostModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white rounded-xl border border-[#e4e6eb] shadow-xl w-full max-w-md overflow-hidden animate-in zoom-in-95 duration-150">
            <div className="p-4 border-b border-[#e4e6eb] bg-[#fafbfc] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Plus className="w-4 h-4 text-[#0064e0]" />
                <h3 className="text-sm font-semibold text-[#0a1317]">Post Manual Journal Entry</h3>
              </div>
              <InfoTooltip
                title="Manual Journal Entry"
                text="Post a manual correction or adjustment between two financial accounts."
                hinglishHelp="Agar koi account correction ya bank adjustment manual record karna ho toh yahan se entry post karein."
                side="bottom"
              />
            </div>

            <form onSubmit={handlePostSubmit} className="p-4 space-y-3">
              {postError && (
                <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-700 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{postError}</span>
                </div>
              )}

              <SimpleComboBox
                label="Debit Account (Dr)"
                value={debitAccount}
                onChange={(val) => setDebitAccount(val || '1000-BANK')}
                searchable={false}
                options={[
                  { value: '1000-BANK', label: '1000 - BANK', description: 'Company Main Account' },
                  { value: '1100-META-PREPAYMENT', label: '1100 - META-PREPAYMENT', description: 'Ad Account Balance' },
                  { value: '2000-CLIENT-WALLETS', label: '2000 - CLIENT-WALLETS', description: 'Client Deposits' },
                  { value: '2100-VENDOR-PAYABLE', label: '2100 - VENDOR-PAYABLE', description: 'Vendor Credit Liability' },
                  { value: '4000-REVENUE', label: '4000 - REVENUE', description: 'Agency Fee & Margin' },
                ]}
              />

              <SimpleComboBox
                label="Credit Account (Cr)"
                value={creditAccount}
                onChange={(val) => setCreditAccount(val || '2000-CLIENT-WALLETS')}
                searchable={false}
                options={[
                  { value: '2000-CLIENT-WALLETS', label: '2000 - CLIENT-WALLETS', description: 'Client Deposits' },
                  { value: '1000-BANK', label: '1000 - BANK', description: 'Company Main Account' },
                  { value: '1100-META-PREPAYMENT', label: '1100 - META-PREPAYMENT', description: 'Ad Account Balance' },
                  { value: '2100-VENDOR-PAYABLE', label: '2100 - VENDOR-PAYABLE', description: 'Vendor Credit Liability' },
                  { value: '4000-REVENUE', label: '4000 - REVENUE', description: 'Agency Fee & Margin' },
                ]}
              />

              <div>
                <label className="block text-xs font-medium text-[#0a1317] mb-1">
                  Amount (₹ INR)
                </label>
                <input
                  type="number"
                  required
                  min="1"
                  step="0.01"
                  value={amountRupees}
                  onChange={(e) => setAmountRupees(e.target.value)}
                  placeholder="e.g. 50000"
                  className="w-full px-3 py-1.5 text-xs bg-white border border-[#d1d5db] rounded-lg text-[#0a1317] font-mono focus:border-[#0064e0] focus:ring-1 focus:ring-[#0064e0] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#0a1317] mb-1">
                  Description / Narration
                </label>
                <input
                  type="text"
                  required
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="e.g. Bank reconciliation discrepancy adjustment"
                  className="w-full px-3 py-1.5 text-xs bg-white border border-[#d1d5db] rounded-lg text-[#0a1317] focus:border-[#0064e0] focus:ring-1 focus:ring-[#0064e0] focus:outline-none"
                />
              </div>

              <div className="pt-3 flex items-center justify-end gap-2 border-t border-[#e4e6eb]">
                <button
                  type="button"
                  onClick={() => setShowPostModal(false)}
                  className="px-3.5 py-1.5 bg-white border border-[#e4e6eb] text-xs font-medium text-[#657383] hover:text-[#0a1317] hover:bg-[#f0f2f5] rounded-lg transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={postMutation.isPending}
                  className="px-4 py-1.5 bg-[#0064e0] hover:bg-[#0052b8] text-white text-xs font-semibold rounded-lg shadow-sm disabled:opacity-50 transition-colors"
                >
                  {postMutation.isPending ? 'Posting...' : 'Post Entry'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Reverse Confirmation */}
      {reverseModalState.isOpen && reverseModalState.tx && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white rounded-xl border border-[#e4e6eb] shadow-xl w-full max-w-md overflow-hidden animate-in zoom-in-95 duration-150">
            <div className="p-4 border-b border-[#e4e6eb] bg-[#fafbfc] flex items-center justify-between">
              <div className="flex items-center gap-2 text-amber-700">
                <RotateCcw className="w-4 h-4" />
                <h3 className="text-sm font-semibold text-[#0a1317]">
                  Reverse Transaction {reverseModalState.tx.transactionCode}
                </h3>
              </div>
            </div>

            <div className="p-4 space-y-3">
              <p className="text-xs text-[#475569]">
                This will post mirror reverse entries into the ledger. Please enter the reason for this reversal:
              </p>

              <textarea
                required
                rows={3}
                value={reverseModalState.reason}
                onChange={(e) =>
                  setReverseModalState((prev) => ({ ...prev, reason: e.target.value }))
                }
                placeholder="e.g. Duplicate payment entry recorded in error"
                className="w-full px-3 py-1.5 text-xs bg-white border border-[#d1d5db] rounded-lg text-[#0a1317] focus:border-[#0064e0] focus:ring-1 focus:ring-[#0064e0] focus:outline-none"
              />

              <div className="pt-3 flex items-center justify-end gap-2 border-t border-[#e4e6eb]">
                <button
                  type="button"
                  onClick={() => setReverseModalState({ isOpen: false, tx: null, reason: '' })}
                  className="px-3.5 py-1.5 bg-white border border-[#e4e6eb] text-xs font-medium text-[#657383] hover:text-[#0a1317] hover:bg-[#f0f2f5] rounded-lg transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={!reverseModalState.reason.trim() || reverseMutation.isPending}
                  onClick={() => {
                    if (reverseModalState.tx) {
                      reverseMutation.mutate({
                        txId: reverseModalState.tx.id,
                        reason: reverseModalState.reason
                      });
                    }
                  }}
                  className="px-4 py-1.5 bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold rounded-lg shadow-sm disabled:opacity-50 transition-colors"
                >
                  {reverseMutation.isPending ? 'Reversing...' : 'Confirm Reversal'}
                </button>
              </div>
            </div>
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
