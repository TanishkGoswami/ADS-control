import React, { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Copy, KeyRound, Plus, Trash2, Shield, Globe, Activity, Lock } from 'lucide-react';
import { apiClient } from '../../lib/api';
import { useAuth } from '../auth/AuthContext';
import { Chip, StatusDot } from '../../components/badges/chip';
import { Divider } from '../../components/divider/divider';
import { Skeleton } from '../../components/skeleton/skeleton';
import { StatCards } from '../../components/dashboard/stat-cards';
import { LinkButton } from '../../components/buttons/link-button';

type ApiKeyRow = {
  id: string;
  name: string;
  keyPrefix: string;
  scopes: string[];
  status: string;
  lastUsedAt?: string | null;
  expiresAt?: string | null;
  createdAt: string;
};

const SCOPES = [
  'clients:read',
  'clients:write',
  'vendors:read',
  'vendors:write',
  'ledger:read',
  'meta:read',
  'alerts:read',
  'reconciliation:read',
  'webhooks:write',
];

const fetchKeys = async (): Promise<ApiKeyRow[]> => (await apiClient.get('/developer/api-keys')).data;

export const DeveloperApiPage: React.FC = () => {
  const { user } = useAuth();
  const qc = useQueryClient();
  const [name, setName] = useState('');
  const [scopes, setScopes] = useState<string[]>(['clients:read', 'meta:read']);
  const [createdSecret, setCreatedSecret] = useState<string>('');
  const [copied, setCopied] = useState(false);

  const keysQ = useQuery({ queryKey: ['dev-api-keys'], queryFn: fetchKeys });
  const keys = keysQ.data || [];
  const activeCount = keys.filter((k) => k.status === 'ACTIVE').length;

  const createKey = useMutation({
    mutationFn: async () => (await apiClient.post('/developer/api-keys', { name, scopes })).data,
    onSuccess: (data) => {
      setCreatedSecret(data.secret || '');
      setName('');
      qc.invalidateQueries({ queryKey: ['dev-api-keys'] });
    },
  });

  const revokeKey = useMutation({
    mutationFn: async (id: string) => (await apiClient.delete(`/developer/api-keys/${id}`)).data,
    onSuccess: () => qc.invalidateQueries({ queryKey: ['dev-api-keys'] }),
  });

  const baseUrl = useMemo(() => {
    const env = (import.meta as any).env?.VITE_API_URL as string | undefined;
    const root = env ? env.replace(/\/+$/, '') : window.location.origin;
    return `${root}/api/v1/developer/public`;
  }, []);

  if (user?.role !== 'ADMIN') {
    return (
      <div className="rounded-2xl border border-[#e4e7eb] bg-white p-8 text-center text-sm text-[#64748b]">
        Admin access required.
      </div>
    );
  }

  const toggleScope = (s: string) =>
    setScopes((prev) => (prev.includes(s) ? prev.filter((x) => x !== s) : [...prev, s]));

  const copySecret = async () => {
    await navigator.clipboard.writeText(createdSecret);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="space-y-5 pb-8">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold text-[#0f172a] tracking-tight flex items-center gap-2.5">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-purple-50 text-purple-600 ring-1 ring-purple-200/70">
              <KeyRound className="h-4 w-4" />
            </span>
            <span>Developer API</span>
            <Chip variant="caption" color="purple">Admin</Chip>
          </h1>
        </div>
      </div>

      {/* BoardUI Stat Cards */}
      <StatCards
        variant="plain"
        stats={[
          { icon: KeyRound, label: 'Total API keys', value: String(keys.length), delta: 'Issued', deltaColor: 'neutral', loading: keysQ.isLoading },
          { icon: Activity, label: 'Active keys', value: String(activeCount), delta: activeCount > 0 ? 'Live' : 'None', deltaColor: activeCount > 0 ? 'lime' : 'neutral', loading: keysQ.isLoading },
          { icon: Lock, label: 'Available scopes', value: String(SCOPES.length), delta: 'Read-only', deltaColor: 'neutral' },
          { icon: Globe, label: 'API version', value: 'v1', delta: 'REST', deltaColor: 'lime' },
        ]}
      />

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        {/* Create API key card */}
        <section className="rounded-2xl border border-[#e4e7eb] bg-white p-5 shadow-[0_1px_2px_rgba(16,24,40,0.04)] space-y-4">
          <div className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-[#0064e0]" />
            <h2 className="text-sm font-semibold text-[#0f172a]">Create API key</h2>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-[#334155]">Key name</label>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. ERP Sync Production"
              className="h-9 w-full rounded-lg border border-[#cfd6de] bg-white px-3 text-xs text-[#0f172a] placeholder:text-[#94a3b8] outline-none transition-colors focus:border-[#0064e0] focus:ring-2 focus:ring-[#0064e0]/15"
            />
          </div>

          <Divider variant="single" align="start">Permissions &amp; scopes</Divider>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {SCOPES.map((s) => {
              const checked = scopes.includes(s);
              return (
                <label
                  key={s}
                  className={`flex cursor-pointer items-center gap-2.5 rounded-lg border px-3 py-2 text-xs transition-colors ${
                    checked
                      ? 'border-[#bfdbfe] bg-[#eff6ff] text-[#0052b8]'
                      : 'border-[#e4e7eb] bg-[#fafbfc] text-[#475569] hover:bg-[#f1f5f9]'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleScope(s)}
                    className="h-3.5 w-3.5 accent-[#0064e0]"
                  />
                  <span className="font-mono font-medium">{s}</span>
                </label>
              );
            })}
          </div>

          <button
            disabled={!name.trim() || scopes.length === 0 || createKey.isPending}
            onClick={() => createKey.mutate()}
            className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-gradient-to-b from-[#1a7ff5] to-[#0064e0] px-4 text-xs font-semibold text-white shadow-[0_2px_6px_rgba(0,100,224,0.22)] transition-all hover:from-[#1272e6] hover:to-[#0055c2] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Plus className="h-3.5 w-3.5" />
            {createKey.isPending ? 'Generating…' : 'Generate API key'}
          </button>

          {createKey.isError && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {(createKey.error as any)?.response?.data?.message || 'Failed to create key'}
            </div>
          )}

          {createdSecret && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 space-y-2">
              <div className="text-[11px] font-bold text-amber-800">
                COPY NOW — this secret is shown only once.
              </div>
              <div className="flex items-center gap-2 rounded-lg border border-amber-200 bg-white px-2.5 py-2">
                <code className="flex-1 break-all text-[11px] text-[#0f172a]">{createdSecret}</code>
                <button
                  type="button"
                  onClick={copySecret}
                  className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md border border-[#d9e0e8] bg-white px-2.5 text-[11px] font-medium text-[#334155] hover:bg-[#f8fafc]"
                >
                  {copied ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                  {copied ? 'Copied' : 'Copy'}
                </button>
              </div>
            </div>
          )}
        </section>

        {/* Quick Start card */}
        <section className="rounded-2xl border border-[#e4e7eb] bg-white p-5 shadow-[0_1px_2px_rgba(16,24,40,0.04)] space-y-4">
          <div className="flex items-center gap-2">
            <Globe className="h-4 w-4 text-[#0064e0]" />
            <h2 className="text-sm font-semibold text-[#0f172a]">Integration quick start</h2>
          </div>

          <p className="text-xs text-[#64748b]">
            Pass your API key as a <code className="rounded bg-[#f1f5f9] px-1 py-0.5 text-[#0f172a]">Bearer</code> token from your server.
          </p>

          <div className="rounded-xl bg-[#0f172a] p-4 font-mono text-[11px] text-[#e2e8f0] overflow-x-auto leading-relaxed">
            <div>curl &quot;{baseUrl}/me&quot; \</div>
            <div>&nbsp;&nbsp;-H &quot;Authorization: Bearer YOUR_API_KEY&quot;</div>
          </div>

          <Divider variant="fill" align="start">Available read endpoints (v1)</Divider>

          <ul className="grid grid-cols-1 gap-1.5 font-mono text-[11px] text-[#334155]">
            {[
              ['GET /developer/public/me', null],
              ['GET /developer/public/clients', 'clients:read'],
              ['GET /developer/public/vendors', 'vendors:read'],
              ['GET /developer/public/ledger/accounts', 'ledger:read'],
              ['GET /developer/public/ledger/transactions?limit=50', 'ledger:read'],
              ['GET /developer/public/meta/connections', 'meta:read'],
              ['GET /developer/public/meta/accounts', 'meta:read'],
              ['GET /developer/public/alerts', 'alerts:read'],
              ['GET /developer/public/reconciliation', 'reconciliation:read'],
            ].map(([ep, scope]) => (
              <li key={ep as string} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#eef1f4] bg-[#fafbfc] px-2.5 py-1.5">
                <span className="truncate">{ep}</span>
                {scope && <Chip variant="caption" color="blue">{scope}</Chip>}
              </li>
            ))}
          </ul>

          <div className="text-[11px] text-[#64748b]">
            Base URL: <span className="font-mono break-all text-[#0f172a]">{baseUrl}</span>
          </div>
        </section>
      </div>

      {/* API Keys Table */}
      <section className="rounded-2xl border border-[#e4e7eb] bg-white shadow-[0_1px_2px_rgba(16,24,40,0.04)] overflow-hidden">
        <div className="flex items-center justify-between border-b border-[#e4e7eb] bg-[#fafbfc] px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Shield className="h-4 w-4 text-[#475569]" />
            <h2 className="text-sm font-semibold text-[#0f172a]">API keys</h2>
            <Chip variant="caption" color="gray" className="tabular-nums">{keys.length}</Chip>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-[#f5f6f7] text-[#64748b] border-b border-[#e4e7eb]">
              <tr>
                <th className="text-left px-4 py-2.5 font-semibold">Name</th>
                <th className="text-left px-4 py-2.5 font-semibold">Prefix</th>
                <th className="text-left px-4 py-2.5 font-semibold">Scopes</th>
                <th className="text-left px-4 py-2.5 font-semibold">Status</th>
                <th className="text-left px-4 py-2.5 font-semibold">Last used</th>
                <th className="text-right px-4 py-2.5 font-semibold">Action</th>
              </tr>
            </thead>
            <tbody>
              {keysQ.isLoading ? (
                [0, 1, 2].map((i) => (
                  <tr key={i} className="border-t border-[#eef1f4]">
                    <td colSpan={6} className="px-4 py-3">
                      <Skeleton shape="text" className="h-4 w-full" />
                    </td>
                  </tr>
                ))
              ) : keys.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center">
                    <div className="text-xs font-medium text-[#334155]">No API keys yet</div>
                    <p className="mt-1 text-[11px] text-[#64748b]">Create your first scoped key above to connect external tools.</p>
                  </td>
                </tr>
              ) : (
                keys.map((k) => (
                  <tr key={k.id} className="border-t border-[#eef1f4] hover:bg-[#f8fafc]">
                    <td className="px-4 py-3 font-semibold text-[#0f172a]">{k.name}</td>
                    <td className="px-4 py-3 font-mono text-[11px] text-[#475569]">{k.keyPrefix}…</td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1">
                        {k.scopes.map((s) => (
                          <Chip key={s} variant="caption" color="cyan" className="font-mono">{s}</Chip>
                        ))}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <Chip variant="bold" color={k.status === 'ACTIVE' ? 'lime' : 'neutral'}>
                        <StatusDot color={k.status === 'ACTIVE' ? 'lime' : 'neutral'} />
                        {k.status}
                      </Chip>
                    </td>
                    <td className="px-4 py-3 text-[#64748b] tabular-nums">
                      {k.lastUsedAt ? new Date(k.lastUsedAt).toLocaleString('en-IN') : 'Never'}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {k.status === 'ACTIVE' && (
                        <LinkButton
                          size="xs"
                          leadingIcon={Trash2}
                          onClick={() => revokeKey.mutate(k.id)}
                          className="text-rose-600 active:text-rose-800"
                        >
                          Revoke
                        </LinkButton>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
