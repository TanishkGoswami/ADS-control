import React, { useState } from 'react';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { apiClient } from '../../lib/api';

type Settings = {
  login: { email: string; status: string } | null;
  campaigns: { id: string; name: string; metaCampaignId: string }[];
  accounts: { id: string; name: string }[];
};
type CampaignPage = { campaigns: { id: string; name: string; status: string }[]; next: string | null };

const field = 'mt-1 w-full rounded border border-slate-300 bg-white px-3 py-2 text-sm';
const errorText = (error: any, fallback: string) => {
  const message = error?.response?.data?.message;
  return error?.response?.status < 500 && typeof message === 'string' ? message : fallback;
};

export function ClientPortalSettings({ clientId, clientEmail }: { clientId: string; clientEmail: string }) {
  const endpoint = `/client-portal/clients/${clientId}`;
  const settings = useQuery({
    queryKey: ['client-portal-settings', clientId],
    queryFn: async ({ signal }) => (await apiClient.get<Settings>(endpoint, { signal })).data,
    retry: false, staleTime: 0, gcTime: 0
  });
  const login = settings.data?.login;
  const [editLogin, setEditLogin] = useState(false);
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
    queryFn: async ({ signal, pageParam }) => (await apiClient.get<CampaignPage>(
      `${endpoint}/campaign-options/${accountId}`, { params: { after: pageParam || undefined }, signal }
    )).data,
    getNextPageParam: (page, _pages, _param, params) => page.next && !params.includes(page.next) ? page.next : undefined,
    enabled: !!accountId, retry: false, gcTime: 0
  });
  const shared = settings.data?.campaigns ?? [];
  const choices = [...new Map(options.data?.pages.flatMap((page) => page.campaigns).map((campaign) => [campaign.id, campaign])).values()]
    .filter((campaign) => !shared.some((entry) => entry.metaCampaignId === campaign.id));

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

  if (settings.isPending) return <p role="status" className="px-2 py-5 text-sm text-slate-600">Loading client portal…</p>;
  if (settings.isError) return <p role="alert" className="px-2 py-5 text-sm text-red-700">
    {errorText(settings.error, 'Could not load the portal. Try again.')} <button type="button" className="underline" onClick={() => settings.refetch()}>Retry</button>
  </p>;

  return (
    <div className="px-2 py-2">
      {feedback && <p role={feedback.error ? 'alert' : 'status'} className={`mb-4 text-sm ${feedback.error ? 'text-red-700' : 'text-emerald-700'}`}>{feedback.message}</p>}
      <section className="pb-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold">Client login</h3>
            <p className="mt-1 text-sm text-slate-600">{login ? `${login.email} · ${login.status === 'ACTIVE' ? 'Active' : 'Disabled'}` : 'Create a login so your client can see their ads.'}</p>
          </div>
          {!editLogin && <button type="button" className={login ? 'meta-btn-secondary' : 'meta-btn-buy'} onClick={() => {
            setEmail(login?.email ?? clientEmail);
            setPassword('');
            setShowPassword(false);
            setSavedLogin(false);
            setEditLogin(true);
          }}>{login ? 'Manage login' : 'Create login'}</button>}
        </div>
        {editLogin && <form className="mt-4 max-w-md space-y-3" onSubmit={(event) => {
          event.preventDefault();
          void update(async () => {
            await apiClient.post(`${endpoint}/login`, { email, password });
            setSavedLogin(true);
          }, 'Login saved. Share the app link, email and password with your client.', 'Could not save the login. Try again.');
        }}>
          <label className="block text-sm font-medium">Login email
            <input type="email" autoComplete="off" required className={field} value={email}
              onChange={(e) => { setEmail(e.target.value); setSavedLogin(false); }} />
          </label>
          <label className="block text-sm font-medium">{login && !savedLogin ? 'New password' : 'Password'}
            <input type={showPassword ? 'text' : 'password'} autoComplete="new-password" minLength={12} maxLength={72}
              required className={field} value={password} onChange={(e) => { setPassword(e.target.value); setSavedLogin(false); }} />
          </label>
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <button type="button" className="text-[#0058c4] hover:underline" disabled={busy} onClick={() => {
              setShowPassword(true);
              setSavedLogin(false);
              setPassword(Array.from(crypto.getRandomValues(new Uint8Array(12)), (byte) => byte.toString(16).padStart(2, '0')).join(''));
            }}>Generate password</button>
            <button type="button" className="text-slate-700 hover:underline" disabled={!password} onClick={() => setShowPassword(!showPassword)}>
              {showPassword ? 'Hide password' : 'Show password'}
            </button>
          </div>
          <div className="flex flex-wrap gap-2">
            {!savedLogin && <button type="submit" disabled={busy} className="meta-btn-buy">{login ? 'Save new password' : 'Create login'}</button>}
            <button type="button" className="meta-btn-secondary" disabled={busy} onClick={() => {
              setEditLogin(false);
              setPassword('');
              setShowPassword(false);
            }}>{savedLogin ? 'Done' : 'Cancel'}</button>
            {!savedLogin && login?.status === 'ACTIVE' && <button type="button" disabled={busy} className="meta-btn-secondary" onClick={() => {
              if (window.confirm('Disable this login and sign the client out?')) {
                void update(async () => {
                  await apiClient.delete(`${endpoint}/login`);
                  setPassword('');
                  setEditLogin(false);
                }, 'Client login disabled.', 'Could not disable the login. Try again.');
              }
            }}>Disable login</button>}
          </div>
        </form>}
      </section>

      <section className="border-t border-[#d9e0e8] pt-5 pb-2">
        <h3 className="text-base font-semibold">Campaigns the client can see</h3>
        {shared.length ? <ul className="mt-2 max-w-2xl divide-y divide-slate-200">
          {shared.map((campaign) => <li key={campaign.id} className="flex items-center justify-between gap-3 py-2 text-sm">
            <span>{campaign.name}</span>
            <button type="button" disabled={busy} className="meta-btn-secondary" aria-label={`Remove ${campaign.name}`} onClick={() => {
              void update(() => apiClient.delete(`${endpoint}/campaigns/${campaign.id}`), 'Campaign removed.', 'Could not remove this campaign. Try again.');
            }}>Remove</button>
          </li>)}
        </ul> : <p className="mt-1 text-sm text-slate-600">No campaigns shared yet.</p>}

        {settings.data?.accounts.length ? <form className="mt-4 max-w-md space-y-3" onSubmit={(event) => {
          event.preventDefault();
          void update(async () => {
            await apiClient.post(`${endpoint}/campaigns`, { adAccountId: accountId, metaCampaignId: campaignId });
            setCampaignId('');
          }, 'Campaign shared with the client.', 'Could not share this campaign. Check the Meta connection and try again.');
        }}>
          <label className="block text-sm font-medium">Ad account
            <select required className={field} value={accountId} onChange={(e) => {
              setAccountId(e.target.value);
              setCampaignId('');
              setFeedback(undefined);
            }}>
              <option value="">Select an ad account</option>
              {settings.data.accounts.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}
            </select>
          </label>
          {accountId && <>
            <label className="block text-sm font-medium">Campaign
              <select required className={field} value={campaignId} disabled={!choices.length} onChange={(e) => setCampaignId(e.target.value)}>
                <option value="">{options.isPending ? 'Loading campaigns…' : options.isError && !choices.length ? 'Campaigns unavailable' : choices.length ? 'Select a campaign' : 'No campaigns to share on this page'}</option>
                {choices.map((campaign) => <option key={campaign.id} value={campaign.id}>
                  {campaign.name} ({campaign.status?.replace(/_/g, ' ').toLowerCase() || 'status unavailable'})
                </option>)}
              </select>
            </label>
            {options.isError && <p role="alert" className="text-sm text-red-700">
              Could not load campaigns from Meta. Check the ad account connection, then{' '}
              <button type="button" className="underline" onClick={() => options.isFetchNextPageError ? options.fetchNextPage() : options.refetch()}>try again</button>.
            </p>}
            <div className="flex flex-wrap gap-2">
              <button type="submit" disabled={busy || !campaignId} className="meta-btn-buy">Share campaign</button>
              {options.hasNextPage && <button type="button" disabled={options.isFetchingNextPage} className="meta-btn-secondary" onClick={() => options.fetchNextPage()}>
                {options.isFetchingNextPage ? 'Loading…' : 'Load more campaigns'}
              </button>}
            </div>
          </>}
        </form> : <p className="mt-3 text-sm text-slate-600">Connect a Meta ad account to share campaigns.</p>}
      </section>
    </div>
  );
}
