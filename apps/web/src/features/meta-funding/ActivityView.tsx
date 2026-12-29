import React, { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, ChevronLeft, ChevronRight, Globe, Monitor, QrCode, CreditCard, Landmark, Search, AlertTriangle } from 'lucide-react';
import { cancelFundingSession, fetchFundingActivity, fetchMetaAdAccounts, reviewFundingSession } from '../../lib/api';
import { DateRangePickerField } from '../../components/date-picker/date-calendar';
import { SimpleComboBox } from '../../components/combobox/combobox';
import { SessionDrawer } from './SessionDrawer';
import { Chip, StatusDot, type ChipColor } from '../../components/badges/chip';
import { Pagination } from '../../components/pagination/pagination';
import { Skeleton } from '../../components/skeleton/skeleton';

const money = (v: any) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(Number(v || 0) / 100);
const label = (v: any) => String(v || 'Unknown').toLowerCase().replaceAll('_', ' ');
const shortId = (v?: string | null) => (v ? `${v.slice(0, 8)}…` : '');
const initials = (name?: string | null) => {
  const parts = String(name || 'U').trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] || '') + (parts[1]?.[0] || parts[0]?.[1] || '')).toUpperCase() || 'U';
};
const paymentMethodLabel = (m: any) =>
  ({ UPI_QR: 'UPI QR', UPI_ID: 'UPI', CREDIT_CARD: 'Credit Card', DEBIT_CARD: 'Debit Card', CARD: 'Card', NET_BANKING: 'Net Banking' }[String(m || '')] ||
    (m ? label(m) : 'UPI / Meta'));
const MethodIcon: React.FC<{ method: any }> = ({ method }) => {
  const m = String(method || '');
  if (m === 'UPI_QR' || m === 'UPI_ID') return <QrCode className="w-3 h-3" />;
  if (m === 'NET_BANKING') return <Landmark className="w-3 h-3" />;
  return <CreditCard className="w-3 h-3" />;
};
const otpBadge = (state: any): { text: string; color: ChipColor } | null =>
  state === 'VERIFIED'
    ? { text: 'OTP verified', color: 'lime' }
    : state === 'AWAITING_OTP'
      ? { text: 'Awaiting OTP', color: 'yellow' }
      : state === 'FAILED'
        ? { text: 'OTP failed', color: 'rose' }
        : null;
const reviewColor = (state: any): ChipColor =>
  state === 'CONFIRMED' ? 'lime' : state === 'REJECTED' ? 'rose' : 'soft';
const operationalColor = (state: any): ChipColor =>
  state === 'UI_OBSERVED' ? 'lime' : state === 'REVIEW_REQUIRED' ? 'rose' : state === 'MAPPED' ? 'blue' : 'neutral';
const msg = (e: any) => e?.response?.data?.message || e?.message || 'Request failed';

export const ActivityView: React.FC<{ reviewOnly?: boolean }> = ({ reviewOnly = false }) => {
  const qc = useQueryClient();
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [debounced, setDebounced] = useState('');
  const [status, setStatus] = useState('');
  const [accountId, setAccountId] = useState('');
  const [source, setSource] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [review, setReview] = useState<{ id: string; decision: 'CONFIRM' | 'REJECT' } | null>(null);
  const [reason, setReason] = useState('');

  useEffect(() => {
    const t = setTimeout(() => setDebounced(search.trim()), 250);
    return () => clearTimeout(t);
  }, [search]);
  useEffect(() => {
    const close = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setReview(null);
        setSelected(null);
      }
    };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, []);
  useEffect(() => setPage(1), [debounced, status, accountId, source, from, to, reviewOnly]);

  const query = {
    page,
    pageSize: 25,
    search: debounced || undefined,
    status: status || undefined,
    accountId: accountId || undefined,
    source: source || undefined,
    from: from || undefined,
    to: to || undefined,
    readyForReview: reviewOnly ? ('true' as const) : undefined
  };
  const data = useQuery({ queryKey: ['funding-activity', query], queryFn: () => fetchFundingActivity(query) });
  const accounts = useQuery({ queryKey: ['meta-accounts'], queryFn: () => fetchMetaAdAccounts() });
  const act = useMutation({
    mutationFn: () => reviewFundingSession(review!.id, review!.decision, reason || undefined),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['funding-activity'] });
      setReview(null);
      setReason('');
    }
  });
  const cancelSession = useMutation({
    mutationFn: (id: string) => cancelFundingSession(id),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['funding-activity'] });
      await qc.invalidateQueries({ queryKey: ['funding-eligibility'] });
    }
  });

  const items = data.data?.items || [];
  const total = data.data?.total || 0;
  const pages = Math.max(1, Math.ceil(total / 25));
  const pageAmountMinor = items.reduce((sum: number, s: any) => sum + Number(s.selectedAmountMinor || 0), 0);
  const mappedCount = items.filter((s: any) => s.operationalState === 'MAPPED').length;
  const unverifiedCount = items.filter((s: any) => s.financialReviewState === 'UNVERIFIED').length;

  return (
    <>
      <div className="funding-panel">
        <div className="funding-toolbar">
          <div className="funding-search-wrap">
            <Search className="funding-search-icon" />
            <input
              className="funding-input funding-input-search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search account, operator, device or session"
            />
          </div>
          <SimpleComboBox
            value={status}
            onChange={setStatus}
            placeholder="All operational states"
            ariaLabel="Filter by operational state"
            searchable={false}
            className="w-[185px]"
            options={[
              { value: '', label: 'All operational states' },
              ...['MAPPED', 'UI_OBSERVED', 'REVIEW_REQUIRED', 'CANCELLED', 'EXPIRED'].map((x) => ({
                value: x,
                label: label(x),
              })),
            ]}
          />
          <SimpleComboBox
            value={accountId}
            onChange={setAccountId}
            placeholder="All accounts"
            ariaLabel="Filter by ad account"
            className="w-[220px]"
            options={[
              { value: '', label: 'All accounts' },
              ...(accounts.data || []).map((a: any) => ({
                value: a.id,
                label: a.name,
                description: a.metaAdAccountId || undefined,
              })),
            ]}
          />
          <SimpleComboBox
            value={source}
            onChange={setSource}
            placeholder="All sources"
            ariaLabel="Filter by funding source"
            searchable={false}
            className="w-[155px]"
            options={[
              { value: '', label: 'All sources' },
              { value: 'FUNDING_REQUEST', label: 'Funding request' },
              { value: 'FUND_LOT', label: 'Direct Fund Lot' },
              { value: 'DIRECT_CAPTURE', label: 'Direct capture' },
            ]}
          />
          <DateRangePickerField
            from={from}
            to={to}
            onChange={(nextFrom, nextTo) => {
              setFrom(nextFrom);
              setTo(nextTo);
            }}
            ariaLabel="Filter by observation date range"
            placeholder="Date range"
          />
        </div>

        {items.length > 0 && (
          <div className="funding-summary-bar">
            <div className="funding-summary-metrics">
              <span className="funding-summary-item">
                Observations <strong>{total}</strong>
              </span>
              <span className="funding-summary-item">
                Page total <strong>{money(pageAmountMinor)}</strong>
              </span>
              <span className="funding-summary-item">
                Mapped <strong>{mappedCount}</strong>
              </span>
              <span className="funding-summary-item">
                Awaiting review <strong>{unverifiedCount}</strong>
              </span>
            </div>
            <span className="funding-muted">Live extension observations</span>
          </div>
        )}

        {(data.error || cancelSession.error) && (
          <div className="p-3 text-xs text-rose-700 bg-rose-50 border-b border-rose-100">{msg(data.error || cancelSession.error)}</div>
        )}

        {data.isFetching && !data.data ? (
          <div aria-busy className="divide-y divide-[#eef1f4] p-4 space-y-3">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="flex items-center gap-4 pt-3 first:pt-0">
                <div className="w-44 space-y-1.5">
                  <Skeleton shape="text" className="h-3.5 w-32" />
                  <Skeleton shape="text" className="h-2.5 w-24" />
                </div>
                <Skeleton shape="text" className="h-4 w-16" />
                <Skeleton shape="rect" className="h-6 w-20" />
                <Skeleton shape="text" className="h-3.5 w-24 flex-1" />
                <div className="flex items-center gap-2">
                  <Skeleton shape="circle" className="h-7 w-7 shrink-0" />
                  <Skeleton shape="text" className="h-3 w-20" />
                </div>
                <Skeleton shape="rect" className="h-7 w-16 shrink-0" />
              </div>
            ))}
          </div>
        ) : !items.length ? (
          <div className="funding-empty">{reviewOnly ? 'No observations need finance review.' : 'No observations match these filters.'}</div>
        ) : (
          <div className="funding-table-wrap">
            <table className="funding-table">
              <thead>
                <tr>
                  <th>Account</th>
                  <th className="num">Amount</th>
                  <th>Method &amp; OTP</th>
                  <th>Source</th>
                  <th>Evidence</th>
                  <th>Operational</th>
                  <th>Financial review</th>
                  <th>Operator &amp; device</th>
                  <th>Observed</th>
                  <th className="num">Actions</th>
                </tr>
              </thead>
              <tbody>
                {items.map((s: any) => {
                  const mismatch = s.detectedAdAccountId && s.selectedAdAccountId && s.detectedAdAccountId !== s.selectedAdAccountId;
                  const pm = s.paymentMeta || {};
                  const otp = otpBadge(pm.otpVerificationState);
                  const actorName = s.actor?.name || s.actor?.email || shortId(s.actorUserId) || 'Unknown operator';
                  const deviceName = s.extensionDevice?.name
                    ? `${s.extensionDevice.name}${s.extensionDevice.version ? ` · v${s.extensionDevice.version}` : ''}`
                    : s.extensionDeviceId
                      ? `Extension ${shortId(s.extensionDeviceId)}`
                      : 'Web session';
                  const observedDate = new Date(s.uiObservedAt || s.createdAt);

                  return (
                    <tr key={s.id}>
                      <td>
                        <div className="font-semibold text-[#0f172a]">{s.selectedAdAccount?.name || 'Unknown account'}</div>
                        <div className="funding-mono mt-0.5">{s.selectedAdAccount?.metaAdAccountId || s.selectedAdAccountId}</div>
                      </td>
                      <td className="num">
                        <div className="funding-amount">{money(s.selectedAmountMinor)}</div>
                      </td>
                      <td>
                        <Chip variant="subtle" color="cyan">
                          <MethodIcon method={pm.paymentMethod} />
                          {paymentMethodLabel(pm.paymentMethod)}
                        </Chip>
                        {(pm.paymentInstrumentLabel || pm.cardLast4) && (
                          <div className="funding-muted mt-1">{pm.paymentInstrumentLabel || `•••• ${pm.cardLast4}`}</div>
                        )}
                        {otp && (
                          <div className="mt-1">
                            <Chip variant="bold" color={otp.color}>
                              <StatusDot color={otp.color} />
                              {otp.text}
                            </Chip>
                          </div>
                        )}
                      </td>
                      <td>
                        <div className="font-medium text-[#1c1e21]">
                          {s.fundingSourceType === 'DIRECT_CAPTURE'
                            ? 'Direct capture'
                            : s.fundingRequestId
                              ? 'Funding request'
                              : 'Direct Fund Lot'}
                        </div>
                        {pm.ownerName && <div className="funding-muted mt-0.5">{pm.ownerName}</div>}
                      </td>
                      <td>
                        <div className="flex items-center gap-1 font-medium capitalize text-[#334155]">
                          {label(s.confidence)} confidence
                        </div>
                        <div className={`mt-1 inline-flex items-center gap-1 text-[11px] font-medium ${mismatch ? 'text-rose-700' : 'text-emerald-700'}`}>
                          {mismatch ? <AlertTriangle className="w-3 h-3" /> : <CheckCircle2 className="w-3 h-3" />}
                          {mismatch ? 'Account mismatch' : 'Account aligned'}
                        </div>
                      </td>
                      <td>
                        <Chip variant="bold" color={operationalColor(s.operationalState)} className="capitalize">
                          <StatusDot color={operationalColor(s.operationalState)} />
                          {label(s.operationalState)}
                        </Chip>
                      </td>
                      <td>
                        <Chip variant="bold" color={reviewColor(s.financialReviewState)} className="capitalize">
                          <StatusDot color={reviewColor(s.financialReviewState)} />
                          {label(s.financialReviewState)}
                        </Chip>
                      </td>
                      <td>
                        <div className="funding-operator" title={`Operator: ${s.actor?.email || s.actorUserId}\nDevice ID: ${s.extensionDeviceId || 'Web'}`}>
                          <span className="funding-avatar">{initials(actorName)}</span>
                          <div className="min-w-0">
                            <div className="font-semibold text-[#1c1e21] truncate">{actorName}</div>
                            <div className="funding-operator-device truncate">
                              {s.extensionDeviceId ? <Monitor className="w-3 h-3 flex-shrink-0" /> : <Globe className="w-3 h-3 flex-shrink-0" />}
                              <span className="truncate">{deviceName}</span>
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="whitespace-nowrap">
                        <div className="font-medium text-[#1c1e21]">{observedDate.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}</div>
                        <div className="funding-muted funding-number">{observedDate.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</div>
                      </td>
                      <td className="num">
                        <div className="funding-actions">
                          <button className="meta-btn-secondary" onClick={() => setSelected(s.id)}>
                            Details
                          </button>
                          {!reviewOnly && s.operationalState === 'MAPPED' && s.financialReviewState !== 'CONFIRMED' && (
                            <button
                              className="meta-btn-ghost text-rose-700"
                              disabled={cancelSession.isPending}
                              onClick={() => cancelSession.mutate(s.id)}
                              title="Cancel stuck session and release reserved funds"
                            >
                              Release
                            </button>
                          )}
                          {reviewOnly && (
                            <>
                              <button className="meta-btn-primary" onClick={() => setReview({ id: s.id, decision: 'CONFIRM' })}>
                                Confirm
                              </button>
                              <button className="meta-btn-ghost text-rose-700" onClick={() => setReview({ id: s.id, decision: 'REJECT' })}>
                                Reject
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <div className="funding-footer">
          <span className="funding-muted mr-auto">
            Showing {items.length ? (page - 1) * 25 + 1 : 0}–{Math.min(page * 25, total)} of {total}
          </span>
          <Pagination page={page} totalPages={pages} onChange={setPage} />
        </div>
      </div>

      {selected && <SessionDrawer id={selected} onClose={() => setSelected(null)} />}

      {review && (
        <div className="funding-overlay">
          <form
            className="funding-dialog"
            onSubmit={(e) => {
              e.preventDefault();
              act.mutate();
            }}
          >
            <div className="p-4 border-b border-[#e4e7eb]">
              <div className="font-semibold">{review.decision === 'CONFIRM' ? 'Confirm observation' : 'Reject observation'}</div>
              <div className="funding-muted mt-1">This updates review and reservation status only. No ledger entry will be posted.</div>
            </div>
            <div className="p-4">
              <label className="text-xs font-semibold">
                Reason {review.decision === 'REJECT' ? '(required)' : '(optional)'}
                <textarea
                  required={review.decision === 'REJECT'}
                  maxLength={240}
                  className="funding-input w-full mt-1 min-h-20 py-2"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                />
              </label>
              {act.error && <div className="text-xs text-rose-700 mt-2">{msg(act.error)}</div>}
            </div>
            <div className="p-3 border-t border-[#e4e7eb] flex justify-end gap-2">
              <button type="button" className="meta-btn-secondary" onClick={() => setReview(null)}>
                Cancel
              </button>
              <button className={review.decision === 'CONFIRM' ? 'meta-btn-primary' : 'meta-btn-secondary text-rose-700'} disabled={act.isPending}>
                {act.isPending ? 'Saving...' : review.decision === 'CONFIRM' ? 'Confirm review' : 'Reject observation'}
              </button>
            </div>
          </form>
        </div>
      )}
    </>
  );
};
