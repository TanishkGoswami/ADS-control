import React, { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, KeyRound, Plus, Trash2, Shield, Globe } from 'lucide-react';
import { apiClient } from '../../lib/api';
import { useAuth } from '../auth/AuthContext';

type ApiKeyRow = { id: string; name: string; keyPrefix: string; scopes: string[]; status: string; lastUsedAt?: string | null; expiresAt?: string | null; createdAt: string; };

const SCOPES = [
  'clients:read','vendors:read','ledger:read','meta:read','alerts:read','reconciliation:read'
];

const fetchKeys = async (): Promise<ApiKeyRow[]> => (await apiClient.get('/developer/api-keys')).data;

export const DeveloperApiPage: React.FC = () => {
  const { user } = useAuth();
  const qc = useQueryClient();
  const [name, setName] = useState('');
  const [scopes, setScopes] = useState<string[]>(['clients:read', 'meta:read']);
  const [createdSecret, setCreatedSecret] = useState<string>('');

  const keysQ = useQuery({ queryKey: ['dev-api-keys'], queryFn: fetchKeys });

  const createKey = useMutation({
    mutationFn: async () => (await apiClient.post('/developer/api-keys', { name, scopes })).data,
    onSuccess: (data) => { setCreatedSecret(data.secret || ''); setName(''); qc.invalidateQueries({ queryKey: ['dev-api-keys'] }); }
  });
  const revokeKey = useMutation({
    mutationFn: async (id: string) => (await apiClient.delete(`/developer/api-keys/${id}`)).data,
    onSuccess: () => qc.invalidateQueries({ queryKey: ['dev-api-keys'] })
  });

  const baseUrl = useMemo(() => {
    const env = (import.meta as any).env?.VITE_API_URL as string | undefined;
    const root = env ? env.replace(/\/+$/, '') : window.location.origin;
    return `${root}/api/v1/developer/public`;
  }, []);

  if (user?.role !== 'ADMIN') return <div className="p-6 text-sm text-[#64748b]">Admin access required.</div>;

  const toggleScope = (s: string) => setScopes((prev) => prev.includes(s) ? prev.filter(x=>x!==s) : [...prev, s]);

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-[16px] font-bold text-[#0a1317]">Developer API</h1>
        <p className="text-[11px] text-[#657383] mt-0.5">Generate API keys for external integrations and data sync. Keys are scoped and can be revoked anytime.</p>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <div className="bg-white border border-[#e4e7eb] rounded-[5px] p-4">
          <div className="flex items-center gap-2 mb-3"><KeyRound className="w-4 h-4 text-[#0064e0]" /><h2 className="text-[12px] font-bold text-[#0a1317]">Create API key</h2></div>
          <label className="block text-[11px] font-semibold text-[#475569] mb-1">Key name</label>
          <input value={name} onChange={(e)=>setName(e.target.value)} placeholder="e.g. ERP Sync Production" className="w-full h-9 px-3 border border-[#d9e0e8] rounded-[5px] text-[12px] mb-3" />
          <div className="text-[11px] font-semibold text-[#475569] mb-2">Scopes</div>
          <div className="grid grid-cols-2 gap-2 mb-3">
            {SCOPES.map((s) => (
              <label key={s} className="flex items-center gap-2 text-[11px] text-[#334155]">
                <input type="checkbox" checked={scopes.includes(s)} onChange={()=>toggleScope(s)} />
                <span className="font-mono">{s}</span>
              </label>
            ))}
          </div>
          <button disabled={!name.trim() || scopes.length===0 || createKey.isPending} onClick={()=>createKey.mutate()} className="h-9 px-3 bg-[#0064e0] text-white rounded-[5px] text-[12px] font-semibold disabled:opacity-50 inline-flex items-center gap-2"><Plus className="w-3.5 h-3.5" />Generate API key</button>
          {createKey.isError && <div className="mt-2 text-[11px] text-[#be123c]">{(createKey.error as any)?.response?.data?.message || 'Failed to create key'}</div>}
          {createdSecret && (
            <div className="mt-3 p-3 bg-[#f8fafc] border border-[#d9e0e8] rounded-[5px]">
              <div className="text-[10px] font-bold text-[#b45309] mb-1">COPY NOW — this secret is shown only once.</div>
              <div className="flex items-center gap-2">
                <code className="text-[11px] break-all flex-1 text-[#0a1317]">{createdSecret}</code>
                <button onClick={()=>navigator.clipboard.writeText(createdSecret)} className="h-8 px-2 border border-[#d9e0e8] rounded-[5px] text-[11px] inline-flex items-center gap-1"><Copy className="w-3.5 h-3.5"/>Copy</button>
              </div>
            </div>
          )}
        </div>

        <div className="bg-white border border-[#e4e7eb] rounded-[5px] p-4">
          <div className="flex items-center gap-2 mb-3"><Globe className="w-4 h-4 text-[#0064e0]" /><h2 className="text-[12px] font-bold text-[#0a1317]">Integration quick start</h2></div>
          <div className="text-[11px] text-[#475569] space-y-2">
            <p>Use the API key as a Bearer token. Keep it server-side only.</p>
            <div className="bg-[#0f172a] text-[#e2e8f0] rounded-[5px] p-3 font-mono text-[10px] overflow-auto">
              <div>curl "{baseUrl}/me" \</div>
              <div>  -H "Authorization: Bearer YOUR_API_KEY"</div>
            </div>
            <div className="font-semibold text-[#0a1317] mt-2">Available read endpoints (v1)</div>
            <ul className="font-mono text-[10px] text-[#334155] space-y-1">
              <li>GET /developer/public/me</li>
              <li>GET /developer/public/clients (clients:read)</li>
              <li>GET /developer/public/vendors (vendors:read)</li>
              <li>GET /developer/public/ledger/accounts (ledger:read)</li>
              <li>GET /developer/public/ledger/transactions?limit=50 (ledger:read)</li>
              <li>GET /developer/public/meta/connections (meta:read)</li>
              <li>GET /developer/public/meta/accounts (meta:read)</li>
              <li>GET /developer/public/alerts (alerts:read)</li>
              <li>GET /developer/public/reconciliation (reconciliation:read)</li>
            </ul>
            <p className="text-[#64748b]">Base URL: <span className="font-mono break-all">{baseUrl}</span></p>
          </div>
        </div>
      </div>

      <div className="bg-white border border-[#e4e7eb] rounded-[5px] overflow-hidden">
        <div className="px-4 py-3 border-b border-[#e4e7eb] flex items-center gap-2"><Shield className="w-4 h-4 text-[#475569]" /><h2 className="text-[12px] font-bold text-[#0a1317]">API keys</h2></div>
        <div className="overflow-auto">
          <table className="w-full text-[11px]">
            <thead className="bg-[#f8fafc] text-[#64748b]"><tr>
              <th className="text-left px-3 py-2 font-semibold">Name</th><th className="text-left px-3 py-2 font-semibold">Prefix</th><th className="text-left px-3 py-2 font-semibold">Scopes</th><th className="text-left px-3 py-2 font-semibold">Status</th><th className="text-left px-3 py-2 font-semibold">Last used</th><th className="text-right px-3 py-2 font-semibold">Action</th>
            </tr></thead>
            <tbody>
              {(keysQ.data || []).map((k) => (
                <tr key={k.id} className="border-t border-[#eef2f6]">
                  <td className="px-3 py-2 text-[#0a1317] font-medium">{k.name}</td>
                  <td className="px-3 py-2 font-mono text-[#475569]">{k.keyPrefix}...</td>
                  <td className="px-3 py-2 text-[#475569]">{k.scopes.join(', ')}</td>
                  <td className="px-3 py-2"><span className={`px-1.5 py-0.5 rounded-[4px] border ${k.status==='ACTIVE'?'bg-[#ecfdf5] text-[#166534] border-[#bbf7d0]':'bg-[#f8fafc] text-[#64748b] border-[#e2e8f0]'}`}>{k.status}</span></td>
                  <td className="px-3 py-2 text-[#64748b]">{k.lastUsedAt ? new Date(k.lastUsedAt).toLocaleString() : 'Never'}</td>
                  <td className="px-3 py-2 text-right">{k.status==='ACTIVE' && <button onClick={()=>revokeKey.mutate(k.id)} className="text-[#be123c] hover:underline inline-flex items-center gap-1"><Trash2 className="w-3.5 h-3.5"/>Revoke</button>}</td>
                </tr>
              ))}
              {!keysQ.isLoading && !(keysQ.data||[]).length && <tr><td colSpan={6} className="px-3 py-6 text-center text-[#64748b]">No API keys yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
