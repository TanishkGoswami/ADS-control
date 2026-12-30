import React, { useEffect, useMemo, useState } from 'react';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { BarChart3, Calendar, RefreshCw, Target, Wallet, X, AlertCircle } from 'lucide-react';
import { fetchAdAccountCampaignsApi, fetchCampaignSpendReportApi } from '../../lib/api';
import { HelpGuideButton } from '../../components/HelpGuideButton';
import { DateRangePickerField } from '../../components/date-picker/date-calendar';
import { SimpleComboBox } from '../../components/combobox/combobox';

interface AdAccountOption {
  id: string;
  name: string;
  internalAlias?: string;
  metaAdAccountId: string;
  currencyCode?: string;
}

interface CampaignSpendModalProps {
  isOpen: boolean;
  onClose: () => void;
  adAccounts: AdAccountOption[];
  initialAccountId?: string;
}

function isoDateOffset(daysAgo: number): string {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  return d.toISOString().slice(0, 10);
}

function monthStartIso(): string {
  const d = new Date();
  d.setDate(1);
  return d.toISOString().slice(0, 10);
}

const intFmt = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });

export const CampaignSpendModal: React.FC<CampaignSpendModalProps> = ({
  isOpen,
  onClose,
  adAccounts,
  initialAccountId
}) => {
  const [selectedAccountId, setSelectedAccountId] = useState<string>('');
  const [selectedCampaignId, setSelectedCampaignId] = useState<string>('ALL');
  const [fromDate, setFromDate] = useState<string>(() => isoDateOffset(6));
  const [toDate, setToDate] = useState<string>(() => isoDateOffset(0));

  const [campaigns, setCampaigns] = useState<
    Array<{
      id: string;
      name: string;
      status: string;
      objective: string | null;
      dailyBudgetMinor: string | null;
      lifetimeBudgetMinor: string | null;
      budgetRemainingMinor: string | null;
      spendCapMinor: string | null;
    }>
  >([]);
  const [loadingCampaigns, setLoadingCampaigns] = useState(false);
  const [campaignsError, setCampaignsError] = useState('');

  const [report, setReport] = useState<Awaited<ReturnType<typeof fetchCampaignSpendReportApi>> | null>(null);
  const [loadingReport, setLoadingReport] = useState(false);
  const [reportError, setReportError] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    const defaultId = initialAccountId || adAccounts[0]?.id || '';
    setSelectedAccountId(defaultId);
    setSelectedCampaignId('ALL');
  }, [isOpen, initialAccountId, adAccounts]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  useEffect(() => {
    if (!isOpen || !selectedAccountId) return;
    let active = true;
    setLoadingCampaigns(true);
    setCampaignsError('');
    setCampaigns([]);
    setSelectedCampaignId('ALL');

    fetchAdAccountCampaignsApi(selectedAccountId)
      .then((res) => {
        if (!active) return;
        setCampaigns(res.campaigns || []);
      })
      .catch((err: any) => {
        if (!active) return;
        setCampaignsError(err?.response?.data?.message || err?.message || 'Could not load campaigns from Meta.');
      })
      .finally(() => {
        if (active) setLoadingCampaigns(false);
      });

    return () => {
      active = false;
    };
  }, [isOpen, selectedAccountId]);

  const loadReport = async () => {
    if (!selectedAccountId || !fromDate || !toDate) return;
    if (fromDate > toDate) {
      setReportError('Start date must be on or before end date.');
      return;
    }
    setLoadingReport(true);
    setReportError('');
    try {
      const data = await fetchCampaignSpendReportApi(selectedAccountId, {
        campaignId: selectedCampaignId,
        from: fromDate,
        to: toDate
      });
      setReport(data);
    } catch (err: any) {
      const msg = err?.response?.data?.message;
      setReportError(Array.isArray(msg) ? msg.join(', ') : (msg || err?.message || 'Could not load spend report.'));
      setReport(null);
    } finally {
      setLoadingReport(false);
    }
  };

  useEffect(() => {
    if (!isOpen || !selectedAccountId) return;
    void loadReport();
  }, [isOpen, selectedAccountId, selectedCampaignId, fromDate, toDate]);

  const currencyCode = report?.adAccount.currencyCode || adAccounts.find((a) => a.id === selectedAccountId)?.currencyCode || 'INR';
  const formatMajor = (val: number) =>
    new Intl.NumberFormat('en-IN', { style: 'currency', currency: currencyCode, maximumFractionDigits: 2 }).format(val || 0);
  const formatMinor = (minor?: string | null) =>
    minor == null ? '—' : formatMajor(Number(minor) / 100);

  const spendSharePct = useMemo(() => {
    if (!report?.campaign || !report.accountFunds.totalAccountSpendInRange) return null;
    return Math.min(100, Math.round((report.totals.spend / report.accountFunds.totalAccountSpendInRange) * 100));
  }, [report]);

  const applyPreset = (preset: 'today' | 'yesterday' | '7d' | '30d' | 'month') => {
    if (preset === 'today') {
      const d = isoDateOffset(0);
      setFromDate(d);
      setToDate(d);
    } else if (preset === 'yesterday') {
      const d = isoDateOffset(1);
      setFromDate(d);
      setToDate(d);
    } else if (preset === '7d') {
      setFromDate(isoDateOffset(6));
      setToDate(isoDateOffset(0));
    } else if (preset === '30d') {
      setFromDate(isoDateOffset(29));
      setToDate(isoDateOffset(0));
    } else {
      setFromDate(monthStartIso());
      setToDate(isoDateOffset(0));
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-[1px] flex items-center justify-center p-3 sm:p-5">
      <div className="bg-white border border-[#e2e8f0] w-full max-w-5xl max-h-[90vh] rounded-lg shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-[#e2e8f0] flex items-center justify-between gap-3 bg-[#f8fafc]">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-md bg-blue-50 text-[#0064e0] border border-blue-100">
              <BarChart3 className="w-4 h-4" />
            </div>
            <div className="flex items-center gap-1.5">
              <h3 className="text-sm font-bold text-[#0f172a]">Campaign Spend &amp; Account Funds Inspector</h3>
              <HelpGuideButton guideId="campaign-spend" />
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded hover:bg-[#e2e8f0]/60 text-[#475569]"
            aria-label="Close campaign spend inspector"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Filters */}
        <div className="px-5 py-3 border-b border-[#e2e8f0] bg-white space-y-2.5">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-end">
            <div className="md:col-span-4">
              <SimpleComboBox
                label="Ad Account"
                value={selectedAccountId}
                onChange={setSelectedAccountId}
                placeholder="Select ad account"
                options={adAccounts.map((acc) => ({
                  value: acc.id,
                  label: acc.internalAlias || acc.name,
                  description: acc.metaAdAccountId,
                }))}
              />
            </div>

            <div className="md:col-span-4">
              <SimpleComboBox
                label={
                  <>
                    Specific Campaign {loadingCampaigns && <span className="text-[#0064e0] font-normal">(loading...)</span>}
                  </>
                }
                value={selectedCampaignId}
                onChange={setSelectedCampaignId}
                disabled={loadingCampaigns}
                placeholder="All Campaigns"
                options={[
                  { value: 'ALL', label: `All Campaigns (${campaigns.length})` },
                  ...campaigns.map((c) => ({
                    value: c.id,
                    label: c.name,
                    description: c.status,
                  })),
                ]}
              />
            </div>

            <div className="md:col-span-4 space-y-1">
              <label className="block text-[11px] font-semibold text-[#475569]">Date Range</label>
              <DateRangePickerField
                from={fromDate}
                to={toDate}
                onChange={(nextFrom, nextTo) => {
                  setFromDate(nextFrom);
                  setToDate(nextTo);
                }}
                ariaLabel="Campaign spend date range"
                clearable={false}
                className="w-full"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 flex-wrap">
              <Calendar className="w-3.5 h-3.5 text-[#64748b]" />
              <span className="text-[11px] text-[#64748b] mr-1">Quick range:</span>
              {([
                ['today', 'Today'],
                ['yesterday', 'Yesterday'],
                ['7d', 'Last 7 days'],
                ['30d', 'Last 30 days'],
                ['month', 'This month']
              ] as const).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => applyPreset(key)}
                  className="px-2 py-0.5 text-[11px] font-medium rounded border border-[#e2e8f0] bg-[#f8fafc] hover:bg-blue-50 hover:border-blue-200 hover:text-[#0064e0] text-[#334155]"
                >
                  {label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => void loadReport()}
              disabled={loadingReport}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold text-[#0064e0] bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-[5px] disabled:opacity-50"
            >
              <RefreshCw className={`w-3 h-3 ${loadingReport ? 'animate-spin' : ''}`} />
              <span>{loadingReport ? 'Refreshing...' : 'Refresh'}</span>
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-4 flex-1 bg-[#f8fafc]/60">
          {(campaignsError || reportError) && (
            <div className="p-3 rounded-[5px] bg-rose-50 border border-rose-200 text-xs text-rose-700 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{reportError || campaignsError}</span>
            </div>
          )}

          {loadingReport && !report && (
            <div className="py-12 text-center text-xs text-[#64748b]">Loading live Meta campaign report...</div>
          )}

          {report && (
            <>
              {/* KPI Strip */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div
                  className="bg-white border border-[#e2e8f0] rounded-[5px] p-3.5"
                  title="Total amount spent on Meta ads during the selected date range."
                >
                  <div className="flex items-center justify-between text-[11px] text-[#475569] font-semibold uppercase tracking-wide">
                    <span>{report.campaign ? 'Campaign Spend' : 'Total Account Spend'}</span>
                    <Target className="w-3.5 h-3.5 text-[#0064e0] shrink-0" />
                  </div>
                  <div className="mt-1.5 text-xl font-bold text-[#0f172a] tabular-nums">
                    {formatMajor(report.totals.spend)}
                  </div>
                  <div className="mt-1 text-[11px] text-[#64748b] leading-snug">
                    Spent in selected dates ({report.range.from} → {report.range.to})
                    {spendSharePct !== null && (
                      <span className="block text-[#0064e0] font-medium mt-0.5">
                        {spendSharePct}% of total account spend
                      </span>
                    )}
                  </div>
                </div>

                <div
                  className="bg-white border border-[#e2e8f0] rounded-[5px] p-3.5"
                  title="Meta budget limit configured on this campaign. 'Set per ad set' means budget is controlled inside each ad set instead of at campaign level."
                >
                  <div className="flex items-center justify-between text-[11px] text-[#475569] font-semibold uppercase tracking-wide">
                    <span>{report.campaign ? 'Campaign Budget Limit' : 'Active Campaigns'}</span>
                    <BarChart3 className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                  </div>
                  {report.campaign ? (
                    <>
                      <div className="mt-1.5 text-xl font-bold text-[#0f172a] tabular-nums">
                        {report.campaign.lifetimeBudgetMinor
                          ? formatMinor(report.campaign.lifetimeBudgetMinor)
                          : report.campaign.dailyBudgetMinor
                            ? `${formatMinor(report.campaign.dailyBudgetMinor)}/day`
                            : 'Set per ad set'}
                      </div>
                      <div className="mt-1 text-[11px] text-[#64748b] leading-snug">
                        {report.campaign.lifetimeBudgetMinor || report.campaign.dailyBudgetMinor
                          ? (
                            <>
                              Remaining:{' '}
                              <strong className="text-[#0f172a]">
                                {report.campaign.budgetRemainingMinor ? formatMinor(report.campaign.budgetRemainingMinor) : 'N/A'}
                              </strong>
                            </>
                          )
                          : 'Controlled inside ad sets (ABO)'}
                        {' · '}
                        <span className="capitalize font-medium text-[#334155]">
                          {report.campaign.status.toLowerCase().replace(/_/g, ' ')}
                        </span>
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="mt-1.5 text-xl font-bold text-[#0f172a] tabular-nums">
                        {report.campaignBreakdown.length} with spend
                      </div>
                      <div className="mt-1 text-[11px] text-[#64748b] leading-snug">
                        Out of {campaigns.length} total campaigns in this account
                      </div>
                    </>
                  )}
                </div>

                <div
                  className="bg-white border border-[#e2e8f0] rounded-[5px] p-3.5"
                  title="Total money topped up into this Ad Account wallet during the selected date range (not all-time)."
                >
                  <div className="flex items-center justify-between text-[11px] text-[#475569] font-semibold uppercase tracking-wide">
                    <span>Funds Added (Range)</span>
                    <Wallet className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  </div>
                  <div className="mt-1.5 text-xl font-bold text-emerald-700 tabular-nums">
                    {formatMinor(report.accountFunds.fundsAddedInRangeMinor)}
                  </div>
                  <div className="mt-1 text-[11px] text-[#64748b] leading-snug">
                    {report.accountFunds.topupsCountInRange} top-up(s) added between {report.range.from} &amp; {report.range.to}
                  </div>
                </div>

                <div
                  className="bg-white border border-[#e2e8f0] rounded-[5px] p-3.5"
                  title="Live spendable balance currently sitting inside this Meta Ad Account right now."
                >
                  <div className="flex items-center justify-between text-[11px] text-[#475569] font-semibold uppercase tracking-wide">
                    <span>Balance Left Now</span>
                    <Wallet className="w-3.5 h-3.5 text-[#0064e0] shrink-0" />
                  </div>
                  <div className="mt-1.5 text-xl font-bold text-[#0f172a] tabular-nums">
                    {formatMinor(report.accountFunds.availableBalanceMinor)}
                  </div>
                  <div className="mt-1 text-[11px] text-[#64748b] leading-snug">
                    Live Meta balance left to spend
                    <span className="block text-[#94a3b8] mt-0.5">
                      Allocated funds tracked: {formatMinor(report.accountFunds.allocatedLotsMinor)}
                    </span>
                  </div>
                </div>
              </div>

              {/* Performance Strip */}
              <div className="bg-white border border-[#e2e8f0] rounded-md px-4 py-2.5 flex flex-wrap items-center justify-between gap-4 text-xs">
                <div>
                  <span className="text-[#64748b]">Impressions: </span>
                  <strong className="tabular-nums text-[#0f172a]">{intFmt.format(report.totals.impressions)}</strong>
                </div>
                <div>
                  <span className="text-[#64748b]">Reach: </span>
                  <strong className="tabular-nums text-[#0f172a]">
                    {report.totals.reach != null ? intFmt.format(report.totals.reach) : '—'}
                  </strong>
                </div>
                <div>
                  <span className="text-[#64748b]">Link Clicks: </span>
                  <strong className="tabular-nums text-[#0f172a]">{intFmt.format(report.totals.linkClicks)}</strong>
                </div>
                <div>
                  <span className="text-[#64748b]">Leads: </span>
                  <strong className="tabular-nums text-[#0f172a]">
                    {report.totals.results.leads != null ? intFmt.format(report.totals.results.leads) : '—'}
                  </strong>
                </div>
                <div>
                  <span className="text-[#64748b]">Purchases: </span>
                  <strong className="tabular-nums text-[#0f172a]">
                    {report.totals.results.purchases != null ? intFmt.format(report.totals.results.purchases) : '—'}
                  </strong>
                </div>
                <div>
                  <span className="text-[#64748b]">Conversations: </span>
                  <strong className="tabular-nums text-[#0f172a]">
                    {report.totals.results.conversations != null ? intFmt.format(report.totals.results.conversations) : '—'}
                  </strong>
                </div>
              </div>

              {/* Daily Spend Chart */}
              <div className="bg-white border border-[#e2e8f0] rounded-md p-4">
                <div className="flex items-center justify-between mb-3">
                  <h4 className="text-xs font-bold text-[#0f172a]">
                    Daily Spend ({report.campaign ? report.campaign.name : 'All Campaigns'})
                  </h4>
                  <span className="text-[11px] text-[#64748b]">
                    Updated {new Date(report.checkedAt).toLocaleTimeString()}
                  </span>
                </div>
                <div className="h-52">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={report.daily}>
                      <CartesianGrid vertical={false} stroke="#e2e8f0" />
                      <XAxis dataKey="date" tickFormatter={(v: string) => v.slice(5)} tick={{ fontSize: 11 }} />
                      <YAxis tick={{ fontSize: 11 }} />
                      <Tooltip formatter={(val: number) => [formatMajor(val), 'Spend']} />
                      <Area type="monotone" dataKey="spend" stroke="#0064e0" fill="#dbeafe" isAnimationActive={false} />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* Breakdown Table: Either per-campaign (when ALL selected) or day-by-day (when specific campaign selected) */}
              {!report.campaign && report.campaignBreakdown.length > 0 && (
                <div className="bg-white border border-[#e2e8f0] rounded-md overflow-hidden">
                  <div className="px-4 py-2.5 border-b border-[#e2e8f0] flex items-center justify-between">
                    <h4 className="text-xs font-bold text-[#0f172a]">Spend by Campaign (click any campaign to inspect)</h4>
                    <span className="text-[11px] text-[#64748b]">{report.campaignBreakdown.length} campaign(s)</span>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-[#f8fafc] text-[#475569] border-b border-[#e2e8f0]">
                        <tr>
                          <th className="px-4 py-2 font-semibold">Campaign</th>
                          <th className="px-4 py-2 font-semibold text-right">Spend</th>
                          <th className="px-4 py-2 font-semibold text-right">Impressions</th>
                          <th className="px-4 py-2 font-semibold text-right">Link Clicks</th>
                          <th className="px-4 py-2 font-semibold text-right">Leads / Conv.</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#f1f5f9]">
                        {report.campaignBreakdown.map((row) => (
                          <tr
                            key={row.campaignId}
                            onClick={() => setSelectedCampaignId(row.campaignId)}
                            className="hover:bg-blue-50/50 cursor-pointer"
                          >
                            <td className="px-4 py-2.5 font-medium text-[#0064e0] hover:underline">{row.campaignName}</td>
                            <td className="px-4 py-2.5 text-right font-semibold tabular-nums">{formatMajor(row.spend)}</td>
                            <td className="px-4 py-2.5 text-right tabular-nums">{intFmt.format(row.impressions)}</td>
                            <td className="px-4 py-2.5 text-right tabular-nums">{intFmt.format(row.linkClicks)}</td>
                            <td className="px-4 py-2.5 text-right tabular-nums">
                              {row.results.leads ?? row.results.conversations ?? row.results.purchases ?? '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {report.campaign && (
                <div className="bg-white border border-[#e2e8f0] rounded-md overflow-hidden">
                  <div className="px-4 py-2.5 border-b border-[#e2e8f0] flex items-center justify-between">
                    <h4 className="text-xs font-bold text-[#0f172a]">Day-by-Day Spend — {report.campaign.name}</h4>
                    <span className="text-[11px] text-[#64748b]">{report.daily.length} day(s)</span>
                  </div>
                  <div className="max-h-56 overflow-y-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-[#f8fafc] text-[#475569] border-b border-[#e2e8f0] sticky top-0">
                        <tr>
                          <th className="px-4 py-2 font-semibold">Date</th>
                          <th className="px-4 py-2 font-semibold text-right">Spend</th>
                          <th className="px-4 py-2 font-semibold text-right">Impressions</th>
                          <th className="px-4 py-2 font-semibold text-right">Link Clicks</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#f1f5f9]">
                        {report.daily.map((row) => (
                          <tr key={row.date} className="hover:bg-[#f8fafc]">
                            <td className="px-4 py-2 font-mono text-[#334155]">{row.date}</td>
                            <td className="px-4 py-2 text-right font-semibold tabular-nums">{formatMajor(row.spend)}</td>
                            <td className="px-4 py-2 text-right tabular-nums">{intFmt.format(row.impressions)}</td>
                            <td className="px-4 py-2 text-right tabular-nums">{intFmt.format(row.linkClicks)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {report.accountFunds.recentTopups.length > 0 && (
                <div className="bg-white border border-[#e2e8f0] rounded-md overflow-hidden">
                  <div className="px-4 py-2.5 border-b border-[#e2e8f0] flex items-center justify-between">
                    <h4 className="text-xs font-bold text-[#0f172a]">
                      Ad Account Top-Ups Recorded ({report.range.from} → {report.range.to})
                    </h4>
                    <span className="text-[11px] text-emerald-700 font-semibold">
                      Total: {formatMinor(report.accountFunds.fundsAddedInRangeMinor)}
                    </span>
                  </div>
                  <div className="divide-y divide-[#f1f5f9] text-xs">
                    {report.accountFunds.recentTopups.map((t) => (
                      <div key={t.id} className="px-4 py-2 flex items-center justify-between gap-2">
                        <span className="font-semibold text-[#0f172a] tabular-nums">{formatMinor(t.amountMinor)}</span>
                        <span className="text-[#64748b] capitalize">
                          {t.fundingSourceType.toLowerCase().replace(/_/g, ' ')} · {t.operationalState.toLowerCase().replace(/_/g, ' ')} ({t.financialReviewState.toLowerCase()})
                        </span>
                        <span className="text-[11px] text-[#64748b]">{new Date(t.observedAt).toLocaleString()}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
