import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { apiClient } from '../../lib/api';
import { useAuth } from '../auth/AuthContext';
import { DateRangePickerField } from '../../components/date-picker/date-calendar';
import { SimpleComboBox } from '../../components/combobox/combobox';

type Report = {
  clientName: string;
  range?: { from: string; to: string };
  fundsAddedInRangeMinor?: string;
  wallet: { currencyCode: string; balanceMinor: string } | null;
  campaigns: {
    id: string;
    name: string;
    currency: string;
    status: string | null;
    reporting: 'available' | 'empty' | 'unavailable';
    hasDisapprovedAd: boolean;
    checkedAt: string | null;
    dailyBudgetMinor?: string | null;
    lifetimeBudgetMinor?: string | null;
    budgetRemainingMinor?: string | null;
    daily: { date: string; spend: number }[];
    totals: {
      spend: number;
      impressions: number;
      reach: number | null;
      linkClicks: number;
      results: Record<'leads' | 'purchases' | 'conversations', number | null>;
    } | null;
  }[];
};

const integer = new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 });
const resultLabels = { leads: 'Leads', purchases: 'Purchases', conversations: 'Messaging conversations' };

function isoOffset(daysAgo: number): string {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  return d.toISOString().slice(0, 10);
}

export function ClientPortalPage() {
  const { user, logout } = useAuth();
  const [rangeMode, setRangeMode] = useState<'7' | '30' | 'custom'>('7');
  const [customFrom, setCustomFrom] = useState(() => isoOffset(6));
  const [customTo, setCustomTo] = useState(() => isoOffset(0));
  const [selectedCurrency, setSelectedCurrency] = useState('');
  const [selectedCampaignId, setSelectedCampaignId] = useState('ALL');

  const queryParams = rangeMode === 'custom'
    ? { from: customFrom, to: customTo }
    : { days: rangeMode };

  const report = useQuery({
    queryKey: ['client-portal', user?.id, rangeMode, rangeMode === 'custom' ? customFrom : '', rangeMode === 'custom' ? customTo : ''],
    queryFn: async ({ signal }) => (await apiClient.get<Report>('/client-portal/overview', { params: queryParams, signal })).data,
    enabled: rangeMode !== 'custom' || (Boolean(customFrom) && Boolean(customTo) && customFrom <= customTo),
    staleTime: 0,
    gcTime: 0,
    retry: false
  });
  const data = report.data;
  const currencies = [...new Set(data?.campaigns.map((campaign) => campaign.currency))];
  const currency = currencies.includes(selectedCurrency) ? selectedCurrency : currencies[0];
  const currencyCampaigns = data?.campaigns.filter((campaign) => campaign.currency === currency) ?? [];
  const activeCampaignId = currencyCampaigns.some((c) => c.id === selectedCampaignId) ? selectedCampaignId : 'ALL';
  const campaigns = activeCampaignId === 'ALL'
    ? currencyCampaigns
    : currencyCampaigns.filter((campaign) => campaign.id === activeCampaignId);
  const available = campaigns.filter((campaign) => campaign.totals !== null);
  const emptyCount = campaigns.filter((campaign) => campaign.reporting === 'empty').length;
  const unavailableCount = campaigns.filter((campaign) => campaign.reporting === 'unavailable').length;
  const daily = new Map<string, number>();
  for (const campaign of available) {
    for (const point of campaign.daily) daily.set(point.date, (daily.get(point.date) ?? 0) + point.spend);
  }
  const chart = [...daily].sort(([a], [b]) => a.localeCompare(b)).map(([date, spend]) => ({ date, spend }));
  const spend = available.reduce((sum, campaign) => sum + (campaign.totals?.spend ?? 0), 0);
  const totalFund = data?.wallet ? Number(data.wallet.balanceMinor) / 100 : null;
  const remainingFund = totalFund != null ? Math.max(0, totalFund - spend) : null;
  const remainingPct = totalFund != null && totalFund > 0 && remainingFund != null
    ? Math.round((remainingFund / totalFund) * 100)
    : null;
  const configuredDailyBudget = campaigns
    .filter((campaign) => String(campaign.status || '').toUpperCase() === 'ACTIVE' && campaign.dailyBudgetMinor)
    .reduce((sum, campaign) => sum + Number(campaign.dailyBudgetMinor || 0) / 100, 0);
  const activeSpendDays = chart.filter((point) => point.spend > 0).length;
  const avgDailySpend = activeSpendDays > 0 ? spend / activeSpendDays : 0;
  const dailyBurnRate = configuredDailyBudget > 0 ? configuredDailyBudget : avgDailySpend;
  const estimatedDaysLeft =
    remainingFund != null && dailyBurnRate > 0 ? Math.floor(remainingFund / dailyBurnRate) : null;
  const money = (value: number, code = currency || data?.wallet?.currencyCode || 'INR') =>
    new Intl.NumberFormat(undefined, { style: 'currency', currency: code }).format(value);
  const lastChecked = available.flatMap((campaign) => campaign.checkedAt ? [campaign.checkedAt] : []).sort()[0];

  return (
    <div className="min-h-screen bg-[#f5f6f7] text-[#0a1317]">
      <header className="border-b border-[#d9e0e8] bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-5 py-3">
          <span className="text-sm font-bold">ADS Control</span>
          <button type="button" className="meta-btn-secondary" onClick={logout}>Sign out</button>
        </div>
      </header>
      <main className="mx-auto max-w-6xl space-y-5 px-5 py-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold">Ad performance</h1>
            {data && (
              <p className="mt-1 text-sm text-slate-600">
                {data.clientName}
                {data.range && <span className="ml-2 text-xs text-slate-500">({data.range.from} → {data.range.to})</span>}
              </p>
            )}
          </div>
          <div className="flex flex-wrap items-end gap-2">
            {currencies.length > 1 && <label className="text-xs font-semibold">Currency
              <select className="ml-2 rounded border border-slate-300 bg-white px-2 py-1" value={currency}
                onChange={(e) => setSelectedCurrency(e.target.value)}>
                {currencies.map((code) => <option key={code}>{code}</option>)}
              </select>
            </label>}
            {currencyCampaigns.length > 1 && (
              <SimpleComboBox
                value={activeCampaignId}
                onChange={setSelectedCampaignId}
                ariaLabel="Campaign"
                placeholder="All campaigns"
                className="w-[220px]"
                options={[
                  { value: 'ALL', label: `All campaigns (${currencyCampaigns.length})` },
                  ...currencyCampaigns.map((c) => ({ value: c.id, label: c.name })),
                ]}
              />
            )}
            {(['7', '30'] as const).map((range) => <button type="button" key={range} aria-pressed={rangeMode === range}
              className={rangeMode === range ? 'meta-btn-buy' : 'meta-btn-secondary'} onClick={() => setRangeMode(range)}>
              {range} days
            </button>)}
            <button type="button" aria-pressed={rangeMode === 'custom'}
              className={rangeMode === 'custom' ? 'meta-btn-buy' : 'meta-btn-secondary'} onClick={() => setRangeMode('custom')}>
              Custom dates
            </button>
            {rangeMode === 'custom' && (
              <DateRangePickerField
                from={customFrom}
                to={customTo}
                onChange={(nextFrom, nextTo) => {
                  setCustomFrom(nextFrom);
                  setCustomTo(nextTo);
                }}
                ariaLabel="Custom report date range"
                clearable={false}
              />
            )}
          </div>
        </div>

        {report.isPending && <p role="status" className="text-sm text-slate-600">Loading your ad report…</p>}
        {report.isError && <div role="alert" className="border border-red-200 bg-red-50 p-4 text-sm">
          Could not load your report. <button type="button" className="font-semibold underline" onClick={() => report.refetch()}>Try again</button>
        </div>}

        {data && <>
          <div className="grid gap-px border border-[#d9e0e8] bg-[#d9e0e8] sm:grid-cols-2 lg:grid-cols-5">
            <div className="bg-white p-4"><p className="text-xs font-semibold text-slate-600">Meta ad spend</p>
              <p className="mt-1 text-2xl font-bold tabular-nums">{available.length ? money(spend) : '—'}</p></div>
            <div className="bg-white p-4"><p className="text-xs font-semibold text-slate-600">Funds added (period)</p>
              <p className="mt-1 text-2xl font-bold tabular-nums text-emerald-700">
                {data.fundsAddedInRangeMinor != null ? money(Number(data.fundsAddedInRangeMinor) / 100, data.wallet?.currencyCode || currency) : '—'}
              </p></div>
            <div className="bg-white p-4"><p className="text-xs font-semibold text-slate-600">Available wallet balance</p>
              <p className="mt-1 text-2xl font-bold tabular-nums">{data.wallet ? money(Number(data.wallet.balanceMinor) / 100, data.wallet.currencyCode) : '—'}</p></div>
            <div className="bg-white p-4">
              <p className="text-xs font-semibold text-slate-600">Remaining fund</p>
              <p className="mt-1 text-2xl font-bold tabular-nums text-[#0064e0]">
                {remainingFund != null ? money(remainingFund, data.wallet?.currencyCode || currency) : '—'}
              </p>
              {remainingFund != null && (
                <p className="mt-1 text-[11px] text-slate-500">
                  {remainingPct != null ? `${remainingPct}% left` : 'Left to spend'}
                  {estimatedDaysLeft != null && dailyBurnRate > 0 && (
                    <>
                      {' · '}
                      <strong className={estimatedDaysLeft <= 3 ? 'text-rose-600' : 'text-slate-700'}>
                        ~{estimatedDaysLeft} {estimatedDaysLeft === 1 ? 'day' : 'days'} left
                      </strong>
                      {` at ${money(dailyBurnRate, data.wallet?.currencyCode || currency)}/day`}
                    </>
                  )}
                </p>
              )}
            </div>
            <div className="bg-white p-4"><p className="text-xs font-semibold text-slate-600">Link clicks</p>
              <p className="mt-1 text-2xl font-bold tabular-nums">{available.length ? integer.format(available.reduce((sum, row) => sum + (row.totals?.linkClicks ?? 0), 0)) : '—'}</p></div>
          </div>

          {!data.campaigns.length && <p className="border border-[#d9e0e8] bg-white p-4 text-sm">Your account team hasn’t shared any campaigns yet.</p>}
          {emptyCount > 0 && <p role="status" className="border border-[#d9e0e8] bg-white p-3 text-sm">
            {emptyCount === campaigns.length
              ? 'Meta returned no reporting data for this period.'
              : `Meta returned no reporting data for ${emptyCount} of ${campaigns.length} campaigns. Totals include campaigns with data.`}
          </p>}
          {unavailableCount > 0 && <p role="status" className="border border-amber-200 bg-amber-50 p-3 text-sm">
            Meta reporting could not load for {unavailableCount} of {campaigns.length} campaigns.
          </p>}
          {available.length > 0 && <section className="border border-[#d9e0e8] bg-white p-4">
            <div className="flex flex-wrap justify-between gap-2">
              <h2 className="font-semibold">Daily ad spend</h2>
              {lastChecked && <p className="text-xs text-slate-600">Data as of {new Date(lastChecked).toLocaleString()}</p>}
            </div>
            <div className="mt-4 h-60" aria-label="Daily ad spend chart">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={chart} accessibilityLayer>
                  <CartesianGrid vertical={false} stroke="#e4e9ef" />
                  <XAxis dataKey="date" tickFormatter={(value: string) => value.slice(5)} tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip formatter={(value: number) => [money(value), 'Ad spend']} />
                  <Area type="linear" dataKey="spend" stroke="#0064e0" fill="#deebff" isAnimationActive={false} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </section>}
          {campaigns.length > 0 && <section className="overflow-x-auto border border-[#d9e0e8] bg-white">
            <h2 className="px-4 py-3 font-semibold">Campaigns</h2>
            <table className="w-full min-w-[750px] text-left text-sm">
              <thead className="bg-slate-50 text-xs text-slate-700">
                <tr>{['Campaign', 'Status', 'Budget / Remaining', 'Spend', 'Impressions', 'Reach', 'Link clicks', 'Meta-reported results'].map((label) =>
                  <th key={label} scope="col" className="px-4 py-2">{label}</th>)}</tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {campaigns.map(({ id, name, status, hasDisapprovedAd, dailyBudgetMinor, lifetimeBudgetMinor, budgetRemainingMinor, totals }) => <tr key={id}>
                  <th scope="row" className="px-4 py-3 font-semibold">{name}</th>
                  <td className="px-4 py-3">
                    <span className="capitalize">{status?.replace(/_/g, ' ').toLowerCase() || 'Unavailable'}</span>
                    {hasDisapprovedAd && <span className="mt-1 block text-xs font-semibold text-red-700">Contains a disapproved ad</span>}
                  </td>
                  <td className="px-4 py-3 text-xs tabular-nums">
                    <div>
                      {lifetimeBudgetMinor
                        ? money(Number(lifetimeBudgetMinor) / 100)
                        : dailyBudgetMinor
                          ? `${money(Number(dailyBudgetMinor) / 100)}/day`
                          : 'Ad-set level'}
                    </div>
                    {budgetRemainingMinor && (
                      <div className="text-slate-500">Rem: {money(Number(budgetRemainingMinor) / 100)}</div>
                    )}
                  </td>
                  <td className="px-4 py-3 tabular-nums">{totals ? money(totals.spend) : '—'}</td>
                  <td className="px-4 py-3 tabular-nums">{totals ? integer.format(totals.impressions) : '—'}</td>
                  <td className="px-4 py-3 tabular-nums">{totals?.reach != null ? integer.format(totals.reach) : '—'}</td>
                  <td className="px-4 py-3 tabular-nums">{totals ? integer.format(totals.linkClicks) : '—'}</td>
                  <td className="px-4 py-3">{totals && Object.values(totals.results).some((count) => count !== null)
                    ? (Object.entries(resultLabels) as [keyof typeof resultLabels, string][]).map(([key, label]) => {
                      const count = totals.results[key];
                      return count === null ? null : <div key={key}>{integer.format(count)} {label.toLowerCase()}
                        {count > 0 && <span className="block text-xs text-slate-600">{money(totals.spend / count)} per result</span>}
                      </div>;
                    }) : '—'}</td>
                </tr>)}
              </tbody>
            </table>
          </section>}
        </>}
      </main>
    </div>
  );
}
