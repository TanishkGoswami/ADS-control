import React, { useState } from 'react';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { Check, CheckCircle2, Copy, KeyRound, Megaphone, Plus, Share2, ShieldCheck, Trash2, XCircle } from 'lucide-react';
import { apiClient } from '../../lib/api';
import { Chip, StatusDot } from '../../components/badges/chip';
import { SimpleComboBox } from '../../components/combobox/combobox';
import { Divider } from '../../components/divider/divider';
import { LinkButton } from '../../components/buttons/link-button';
import { Skeleton, SkeletonText } from '../../components/skeleton/skeleton';

type Settings = {
  login: { email: string; status: string } | null;
  campaigns: { id: string; name: string; metaCampaignId: string }[];
  accounts: { id: string; name: string }[];
};
type CampaignPage = { campaigns: { id: string; name: string; status: string }[]; next: string | null };

const field =
  'mt-1 h-9 w-full rounded-lg border border-[#cfd6de] bg-white px-3 text-xs text-[#0f172a] outline-none transition-colors focus:border-[#0064e0] focus:ring-2 focus:ring-[#0064e0]/15 disabled:bg-[#f8fafc] disabled:text-[#94a3b8]';
const errorText = (error: any, fallback: string) => {
  const message = error?.response?.data?.message;
  return error?.response?.status < 500 && typeof message === 'string' ? message : fallback;
};

export function ClientPortalSettings({ clientId, clientEmail }: { clientId: string; clientEmail: string }) {
  const endpoint = `/client-portal/clients/${clientId}`;
  const settings = useQuery({
    queryKey: ['client-portal-settings', clientId],
    queryFn: async ({ signal }) => (await apiClient.get<Settings>(endpoint, { signal })).data,
    retry: false,
    staleTime: 0,
    gcTime: 0
  });
  const login = settings.data?.login;
  const [editLogin, setEditLogin] = useState(false);
  const [showShareBox, setShowShareBox] = useState(false);
  const [copiedMsg, setCopiedMsg] = useState(false);
  const [shareUrl, setShareUrl] = useState(() =>
    typeof window !== 'undefined' && !window.location.hostname.includes('localhost')
      ? window.location.origin
      : 'https://adscontrol.metabulluniverse.si'
  );
  const [sharePassword, setSharePassword] = useState('');

  const buildShareMessage = (targetEmail: string, targetPassword: string) => {
    const campaignNames = (settings.data?.campaigns || []).map((c) => `• ${c.name}`).join('\n');
    const lines = [
      'Hello! Your Meta Ads Live Dashboard is ready.',
      '',
      `Login URL: ${shareUrl.trim() || 'https://adscontrol.metabulluniverse.si'}`,
      `Email / ID: ${targetEmail || '—'}`,
      `Password: ${targetPassword || '(enter your password)'}`,
    ];
    if (campaignNames) {
      lines.push('', 'Shared Campaigns:', campaignNames);
    }
    lines.push('', 'Please keep these credentials secure.');
    return lines.join('\n');
  };

  const copyShareMessage = async (targetEmail: string, targetPassword: string) => {
    const text = buildShareMessage(targetEmail, targetPassword);
    try {
      await navigator.clipboard.writeText(text);
      setCopiedMsg(true);
      window.setTimeout(() => setCopiedMsg(false), 2000);
    } catch {
      window.prompt('Copy this message:', text);
    }
  };
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [accountId, setAccountId] = useState('');
  const [campaignId, setCampaignId] = useState('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ message: string; error: boolean }>();
  const [savedLogin, setSavedLogin] = useState(false);
  const options = useInfiniteQuery({
    queryKey: ['client-portal-campaigns', clientId, accountId],
    initialPageParam: '',
    queryFn: async ({ signal, pageParam }) =>
      (await apiClient.get<CampaignPage>(`${endpoint}/campaign-options/${accountId}`, { params: { after: pageParam || undefined }, signal })).data,
    getNextPageParam: (page, _pages, _param, params) => (page.next && !params.includes(page.next) ? page.next : undefined),
    enabled: !!accountId,
    retry: false,
    gcTime: 0
  });
  const shared = settings.data?.campaigns ?? [];
  const choices = [
    ...new Map(options.data?.pages.flatMap((page) => page.campaigns).map((campaign) => [campaign.id, campaign])).values()
  ].filter((campaign) => !shared.some((entry) => entry.metaCampaignId === campaign.id));

  async function update(action: () => Promise<unknown>, message: string, fallback: string) {
    setBusy(true);
    setFeedback(undefined);
    try {
      await action();
      await settings.refetch();
      setFeedback({ message, error: false });
    } catch (error) {
      setFeedback({ message: errorText(error, fallback), error: true });
    } finally {
      setBusy(false);
    }
  }

  if (settings.isPending) {
    return (
      <div aria-busy className="space-y-4">
        <div className="rounded-xl border border-[#e4e7eb] bg-[#fafbfc] p-4 flex items-center gap-3">
          <Skeleton shape="rect" className="h-9 w-9 shrink-0" />
          <div className="flex-1 space-y-2">
            <Skeleton shape="text" className="h-3.5 w-32" />
            <Skeleton shape="text" className="h-3 w-48" />
          </div>
          <Skeleton shape="rect" className="h-8 w-24 shrink-0" />
        </div>
        <div className="rounded-xl border border-[#e4e7eb] bg-[#fafbfc] p-4 space-y-3">
          <Skeleton shape="text" className="h-4 w-48" />
          <SkeletonText lines={2} />
          <Skeleton className="h-12 w-full" />
        </div>
      </div>
    );
  }
  if (settings.isError) {
    return (
      <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700">
        {errorText(settings.error, 'Could not load the portal. Try again.')}{' '}
        <button type="button" className="font-semibold underline" onClick={() => settings.refetch()}>Retry</button>
      </p>
    );
  }

  const loginActive = login?.status === 'ACTIVE';

  return (
    <div className="space-y-4">
      {feedback && (
        <div
          role={feedback.error ? 'alert' : 'status'}
          className={`flex items-center gap-2 rounded-lg border px-3.5 py-2.5 text-xs font-medium ${
            feedback.error
              ? 'border-rose-200 bg-rose-50 text-rose-700'
              : 'border-emerald-200 bg-emerald-50 text-emerald-700'
          }`}
        >
          {feedback.error ? <XCircle className="h-4 w-4 shrink-0" /> : <CheckCircle2 className="h-4 w-4 shrink-0" />}
          <span>{feedback.message}</span>
        </div>
      )}

      {/* Client Login Card */}
      <section className="rounded-xl border border-[#e4e7eb] bg-[#fafbfc] p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <span className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border ${
              loginActive
                ? 'border-emerald-200 bg-emerald-50 text-emerald-600'
                : 'border-[#e2e8f0] bg-white text-[#64748b]'
            }`}>
              <KeyRound className="h-4 w-4" />
            </span>
            <div>
              <div className="flex items-center flex-wrap gap-2">
                <h3 className="text-sm font-semibold text-[#0f172a]">Client login</h3>
                {login ? (
                  <Chip variant="bold" color={loginActive ? 'lime' : 'neutral'}>
                    <StatusDot color={loginActive ? 'lime' : 'neutral'} />
                    {loginActive ? 'Active' : 'Disabled'}
                  </Chip>
                ) : (
                  <Chip variant="bold" color="yellow">
                    Not configured
                  </Chip>
                )}
              </div>
              <p className="mt-1 text-xs text-[#64748b]">
                {login ? login.email : 'Create a login so your client can view their shared ad campaigns.'}
              </p>
            </div>
          </div>

          {!editLogin && (
            <div className="flex flex-wrap items-center gap-2">
              {login && (
                <button
                  type="button"
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#d9e0e8] bg-white px-3 text-xs font-medium text-[#334155] transition-colors hover:border-[#0064e0] hover:text-[#0064e0]"
                  onClick={() => {
                    setShowShareBox((prev) => !prev);
                    setCopiedMsg(false);
                  }}
                >
                  <Share2 className="h-3.5 w-3.5" />
                  Share
                </button>
              )}
              <button
                type="button"
                className={
                  login
                    ? 'inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#d9e0e8] bg-white px-3 text-xs font-medium text-[#334155] transition-colors hover:border-[#0064e0] hover:text-[#0064e0]'
                    : 'inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#0064e0] px-3 text-xs font-semibold text-white transition-colors hover:bg-[#0052b8]'
                }
                onClick={() => {
                  setEmail(login?.email ?? clientEmail);
                  setPassword('');
                  setShowPassword(false);
                  setSavedLogin(false);
                  setShowShareBox(false);
                  setEditLogin(true);
                }}
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                {login ? 'Manage login' : 'Create login'}
              </button>
            </div>
          )}
        </div>

        {editLogin && (
          <form
            className="mt-4 max-w-md rounded-lg border border-[#e4e7eb] bg-white p-4 space-y-3"
            onSubmit={(event) => {
              event.preventDefault();
              void update(async () => {
                await apiClient.post(`${endpoint}/login`, { email, password });
                setSharePassword(password);
                setSavedLogin(true);
              }, 'Login saved. Share the app link, email and password with your client.', 'Could not save the login. Try again.');
            }}
          >
            <label className="block text-xs font-semibold text-[#334155]">
              Login email
              <input
                type="email"
                autoComplete="off"
                required
                className={field}
                value={email}
                onChange={(e) => { setEmail(e.target.value); setSavedLogin(false); }}
              />
            </label>
            <label className="block text-xs font-semibold text-[#334155]">
              {login && !savedLogin ? 'New password' : 'Password'}
              <input
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                minLength={12}
                maxLength={72}
                required
                className={field}
                value={password}
                onChange={(e) => { setPassword(e.target.value); setSavedLogin(false); }}
              />
            </label>
            <div className="flex flex-wrap items-center gap-3 text-xs">
              <LinkButton
                size="small"
                disabled={busy}
                onClick={() => {
                  setShowPassword(true);
                  setSavedLogin(false);
                  setPassword(Array.from(crypto.getRandomValues(new Uint8Array(12)), (byte) => byte.toString(16).padStart(2, '0')).join(''));
                }}
              >
                Generate password
              </LinkButton>
              <LinkButton
                variant="secondary"
                size="small"
                disabled={!password}
                onClick={() => setShowPassword(!showPassword)}
              >
                {showPassword ? 'Hide password' : 'Show password'}
              </LinkButton>
            </div>
            <div className="flex flex-wrap gap-2 pt-1">
              {!savedLogin && (
                <button
                  type="submit"
                  disabled={busy}
                  className="inline-flex h-8 items-center rounded-lg bg-[#0064e0] px-3.5 text-xs font-semibold text-white hover:bg-[#0052b8] disabled:opacity-50"
                >
                  {login ? 'Save new password' : 'Create login'}
                </button>
              )}
              {(password || savedLogin) && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void copyShareMessage(email || login?.email || '', password)}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 text-xs font-semibold text-emerald-700 hover:bg-emerald-100"
                >
                  {copiedMsg ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  {copiedMsg ? 'Copied!' : 'Copy share message'}
                </button>
              )}
              <button
                type="button"
                className="inline-flex h-8 items-center rounded-lg border border-[#d9e0e8] bg-white px-3 text-xs font-medium text-[#334155] hover:bg-[#f8fafc]"
                disabled={busy}
                onClick={() => {
                  setEditLogin(false);
                  setPassword('');
                  setShowPassword(false);
                }}
              >
                {savedLogin ? 'Done' : 'Cancel'}
              </button>
              {!savedLogin && loginActive && (
                <button
                  type="button"
                  disabled={busy}
                  className="inline-flex h-8 items-center rounded-lg border border-rose-200 bg-rose-50 px-3 text-xs font-medium text-rose-700 hover:bg-rose-100"
                  onClick={() => {
                    if (window.confirm('Disable this login and sign the client out?')) {
                      void update(async () => {
                        await apiClient.delete(`${endpoint}/login`);
                        setPassword('');
                        setEditLogin(false);
                      }, 'Client login disabled.', 'Could not disable the login. Try again.');
                    }
                  }}
                >
                  Disable login
                </button>
              )}
            </div>
          </form>
        )}

        {showShareBox && !editLogin && login && (
          <div className="mt-4 max-w-lg rounded-lg border border-[#e4e7eb] bg-white p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#0f172a]">Share Client Login Credentials</span>
              <button
                type="button"
                className="text-[11px] text-[#64748b] hover:text-[#0f172a]"
                onClick={() => setShowShareBox(false)}
              >
                Close
              </button>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-[11px] font-semibold text-[#334155]">
                Portal URL
                <input
                  type="url"
                  className={field}
                  value={shareUrl}
                  onChange={(e) => setShareUrl(e.target.value)}
                />
              </label>
              <label className="block text-[11px] font-semibold text-[#334155]">
                Password to include
                <input
                  type="text"
                  placeholder="Paste or type password"
                  className={field}
                  value={sharePassword}
                  onChange={(e) => setSharePassword(e.target.value)}
                />
              </label>
            </div>
            <pre className="whitespace-pre-wrap rounded-lg border border-[#e2e8f0] bg-[#f8fafc] p-3 font-mono text-[11px] leading-relaxed text-[#1e293b]">
              {buildShareMessage(login.email, sharePassword)}
            </pre>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void copyShareMessage(login.email, sharePassword)}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#0064e0] px-3.5 text-xs font-semibold text-white hover:bg-[#0052b8]"
              >
                {copiedMsg ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                {copiedMsg ? 'Copied!' : 'Copy message'}
              </button>
              <a
                href={`https://wa.me/?text=${encodeURIComponent(buildShareMessage(login.email, sharePassword))}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 text-xs font-semibold text-emerald-700 hover:bg-emerald-100"
              >
                Send on WhatsApp
              </a>
            </div>
          </div>
        )}
      </section>

      {/* Shared Campaigns Card */}
      <Divider variant="fill" align="start">Campaign access</Divider>
      <section className="rounded-xl border border-[#e4e7eb] bg-[#fafbfc] p-4 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#bfdbfe] bg-[#eff6ff] text-[#0064e0]">
              <Megaphone className="h-4 w-4" />
            </span>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-semibold text-[#0f172a]">Campaigns the client can see</h3>
                <Chip variant="caption" color="gray" className="tabular-nums">
                  {shared.length} shared
                </Chip>
              </div>
              <p className="mt-1 text-xs text-[#64748b]">
                Only campaigns listed here will appear inside the client&apos;s portal dashboard.
              </p>
            </div>
          </div>
        </div>

        {shared.length ? (
          <ul className="divide-y divide-[#eef1f4] rounded-lg border border-[#e4e7eb] bg-white overflow-hidden">
            {shared.map((campaign) => (
              <li key={campaign.id} className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs hover:bg-[#f8fafc]">
                <div className="min-w-0">
                  <div className="font-semibold text-[#0f172a] truncate">{campaign.name}</div>
                  <div className="font-mono text-[10px] text-[#64748b]">{campaign.metaCampaignId}</div>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  className="inline-flex h-7 items-center gap-1 rounded-md border border-[#e2e8f0] bg-white px-2.5 text-[11px] font-medium text-rose-600 transition-colors hover:border-rose-200 hover:bg-rose-50"
                  aria-label={`Remove ${campaign.name}`}
                  onClick={() => {
                    void update(() => apiClient.delete(`${endpoint}/campaigns/${campaign.id}`), 'Campaign removed.', 'Could not remove this campaign. Try again.');
                  }}
                >
                  <Trash2 className="h-3 w-3" />
                  Remove
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <div className="rounded-lg border border-dashed border-[#cbd5e1] bg-white px-4 py-6 text-center">
            <div className="text-xs font-medium text-[#334155]">No campaigns shared yet</div>
            <p className="mt-0.5 text-[11px] text-[#64748b]">Pick an ad account below to share a Meta campaign with this client.</p>
          </div>
        )}

        {settings.data?.accounts.length ? (
          <form
            className="rounded-lg border border-[#e4e7eb] bg-white p-4"
            onSubmit={(event) => {
              event.preventDefault();
              void update(async () => {
                await apiClient.post(`${endpoint}/campaigns`, { adAccountId: accountId, metaCampaignId: campaignId });
                setCampaignId('');
              }, 'Campaign shared with the client.', 'Could not share this campaign. Check the Meta connection and try again.');
            }}
          >
            <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
              <div className="md:col-span-5">
                <SimpleComboBox
                  label="Ad account"
                  value={accountId}
                  onChange={(next) => {
                    setAccountId(next);
                    setCampaignId('');
                    setFeedback(undefined);
                  }}
                  placeholder="Select an ad account"
                  options={settings.data.accounts.map((account) => ({
                    value: account.id,
                    label: account.name,
                  }))}
                />
              </div>

              <div className="md:col-span-5">
                <SimpleComboBox
                  label="Campaign"
                  value={campaignId}
                  onChange={setCampaignId}
                  disabled={!accountId || !choices.length}
                  placeholder={
                    !accountId
                      ? 'Select an ad account first'
                      : options.isPending
                        ? 'Loading campaigns…'
                        : options.isError && !choices.length
                          ? 'Campaigns unavailable'
                          : choices.length
                            ? 'Select a campaign'
                            : 'No campaigns to share on this page'
                  }
                  options={choices.map((campaign) => ({
                    value: campaign.id,
                    label: campaign.name,
                    description: campaign.status?.replace(/_/g, ' ').toLowerCase() || 'status unavailable',
                  }))}
                />
              </div>

              <div className="md:col-span-2 flex gap-2">
                <button
                  type="submit"
                  disabled={busy || !campaignId}
                  className="inline-flex h-9 w-full items-center justify-center gap-1 rounded-lg bg-[#0064e0] px-3 text-xs font-semibold text-white transition-colors hover:bg-[#0052b8] disabled:cursor-not-allowed disabled:bg-[#cbd5e1]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Share
                </button>
              </div>
            </div>

            {options.isError && (
              <p role="alert" className="mt-2.5 text-xs text-rose-700">
                Could not load campaigns from Meta. Check the ad account connection, then{' '}
                <button type="button" className="font-semibold underline" onClick={() => (options.isFetchNextPageError ? options.fetchNextPage() : options.refetch())}>
                  try again
                </button>.
              </p>
            )}
            {options.hasNextPage && (
              <button
                type="button"
                disabled={options.isFetchingNextPage}
                className="mt-3 inline-flex h-8 items-center rounded-lg border border-[#d9e0e8] bg-white px-3 text-xs font-medium text-[#334155] hover:bg-[#f8fafc]"
                onClick={() => options.fetchNextPage()}
              >
                {options.isFetchingNextPage ? 'Loading…' : 'Load more campaigns'}
              </button>
            )}
          </form>
        ) : (
          <p className="text-xs text-[#64748b]">Connect a Meta ad account to share campaigns.</p>
        )}
      </section>
    </div>
  );
}
