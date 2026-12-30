import React, { useState, useEffect } from 'react';
import { Users, Plus, CreditCard, UserPlus, Download, RefreshCw, Info, Layers, Receipt, Sliders, Edit3, Trash2, AlertTriangle, Search, Mail, Phone, Wallet, ShieldCheck } from 'lucide-react';
import {
  fetchClients,
  createClientApi,
  updateClientApi,
  deleteClientApi,
  recordClientPaymentApi,
  allocateClientFundBatchApi,
  adjustAllocationApi,
  fetchMetaAdAccounts
} from '../../lib/api';
import { formatINR, ClientDto, AdAccountDto } from '@ads-control/shared';
import { exportToCSV } from '../../lib/export';
import { AccountMultiSelect } from './AccountMultiSelect';
import { ClientPortalSettings } from '../client-portal/ClientPortalSettings';
import { HelpGuideButton } from '../../components/HelpGuideButton';
import { useAuth } from '../auth/AuthContext';
import { InfoTooltip } from '../../components/InfoTooltip';
import { Chip, StatusDot } from '../../components/badges/chip';
import { Divider } from '../../components/divider/divider';
import { Meter } from '../../components/meter/meter';
import { Skeleton, SkeletonText } from '../../components/skeleton/skeleton';

export const ClientsPage: React.FC = () => {
  const { user } = useAuth();
  const canManagePortal = user?.role === 'ADMIN' || user?.role === 'ADS_MANAGER';
  const [view, setView] = useState<'portal' | 'funding'>('portal');
  const showPortal = canManagePortal && view === 'portal';
  const [clients, setClients] = useState<ClientDto[]>([]);
  const [selectedClient, setSelectedClient] = useState<ClientDto | null>(null);
  const [adAccounts, setAdAccounts] = useState<AdAccountDto[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [clientSearch, setClientSearch] = useState('');
  const [showOnboardModal, setShowOnboardModal] = useState(false);
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [showAllocateModal, setShowAllocateModal] = useState(false);
  const [showLeftoverModal, setShowLeftoverModal] = useState(false);
  const [showAdjustModal, setShowAdjustModal] = useState(false);
  const [selectedAllocation, setSelectedAllocation] = useState<any | null>(null);
  const [adjustAction, setAdjustAction] = useState<'TOP_UP' | 'REFUND'>('TOP_UP');
  const [adjustAmountRupees, setAdjustAmountRupees] = useState<string>('');
  const [resolutionAction, setResolutionAction] = useState<string>('RETURN_TO_WALLET');

  // Add client Form State
  const [newClientName, setNewClientName] = useState<string>('');
  const [newCompanyName, setNewCompanyName] = useState<string>('');
  const [newClientEmail, setNewClientEmail] = useState<string>('');
  const [newClientPhone, setNewClientPhone] = useState<string>('');
  const [newClientRef, setNewClientRef] = useState<string>('');

  // Edit Client Form State
  const [showEditModal, setShowEditModal] = useState(false);
  const [clientToEdit, setClientToEdit] = useState<ClientDto | null>(null);
  const [editClientName, setEditClientName] = useState<string>('');
  const [editCompanyName, setEditCompanyName] = useState<string>('');
  const [editClientEmail, setEditClientEmail] = useState<string>('');
  const [editClientPhone, setEditClientPhone] = useState<string>('');
  const [editClientRef, setEditClientRef] = useState<string>('');
  const [editClientStatus, setEditClientStatus] = useState<string>('ACTIVE');

  // Delete Client State
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [clientToDelete, setClientToDelete] = useState<ClientDto | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // Payment Form State
  const [paymentAmount, setPaymentAmount] = useState<string>('50000');
  const [serviceFee, setServiceFee] = useState<string>('5000');
  const [paymentRef, setPaymentRef] = useState<string>('');

  // Allocation Form State
  const [selectedAccountIds, setSelectedAccountIds] = useState<string[]>([]);
  const [allocationAmounts, setAllocationAmounts] = useState<Record<string, string>>({});
  const [jobCode, setJobCode] = useState<string>('');
  const [jobTitle, setJobTitle] = useState<string>('');
  const [formError, setFormError] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

  const effectiveUserId = user?.role === 'ADS_MANAGER' ? user?.id : undefined;

  const loadData = async (silent = false) => {
    if (!silent && clients.length === 0) {
      setIsLoading(true);
    }
    try {
      const [clientData, accountData] = await Promise.all([
        fetchClients(true),
        adAccounts.length === 0 ? fetchMetaAdAccounts(effectiveUserId) : Promise.resolve(adAccounts)
      ]);
      setClients(clientData);
      if (clientData && clientData.length > 0) {
        setSelectedClient((prev: ClientDto | null) => (prev ? clientData.find((c) => c.id === prev.id) || clientData[0] : clientData[0]));
      } else {
        setSelectedClient(null);
      }
      if (accountData && accountData.length > 0) {
        setAdAccounts(accountData);
      }
    } catch (err) {
      console.warn('Failed to load clients data:', err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [effectiveUserId]);

  const openAdjust = (alloc: any, action: 'TOP_UP' | 'REFUND') => {
    setSelectedAllocation(alloc);
    setAdjustAction(action);
    setAdjustAmountRupees('');
    setFormError('');
    setShowAdjustModal(true);
  };

  const handleAdjustAllocation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedAllocation) return;
    const amount = parseFloat(adjustAmountRupees);
    if (!amount || amount <= 0) return setFormError('Enter a valid amount');
    setFormError('');
    setIsSubmitting(true);
    try {
      await adjustAllocationApi(selectedAllocation.id, adjustAction, amount);
      setShowAdjustModal(false);
      setAdjustAmountRupees('');
      await loadData(true);
    } catch (err: any) {
      setFormError(err?.response?.data?.message || err.message || 'Failed to adjust allocation');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedClient || isSubmitting) return;
    setFormError('');
    setIsSubmitting(true);

    try {
      await recordClientPaymentApi({
        clientId: selectedClient.id,
        amountRupees: Number(paymentAmount),
        serviceFeeRupees: Number(serviceFee),
        paymentReference: paymentRef.trim() || `PAY-${Date.now()}`
      });

      setShowPaymentModal(false);
      setPaymentAmount('');
      setServiceFee('');
      setPaymentRef('');
      await loadData(true);
    } catch (err: any) {
      const message = err?.response?.status < 500 ? err.response.data?.message : null;
      setFormError(message || 'Could not save the payment. Check the receipt list before trying again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleAllocate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedClient) return;
    setFormError('');
    const allocations = selectedAccountIds.map((adAccountId) => ({ adAccountId, amountRupees: Number(allocationAmounts[adAccountId] || 0) }));
    const total = allocations.reduce((sum, item) => sum + item.amountRupees, 0);
    if (!jobCode.trim()) return setFormError('Add a campaign or job code so this allocation can be tracked later.');
    if (!allocations.length) return setFormError('Select at least one active ad account.');
    if (allocations.some((item) => item.amountRupees <= 0)) return setFormError('Enter an amount greater than zero for every selected account.');
    if (total * 100 > Number(selectedClient.walletBalanceMinor)) return setFormError('Total allocation is higher than the available wallet balance.');
    setIsSubmitting(true);

    const allocatedPaise = BigInt(Math.round(total * 100));

    try {
      // Optimistic instant update
      setSelectedClient((prev: ClientDto | null) => {
        if (!prev) return prev;
        const newBal = (BigInt(prev.walletBalanceMinor || 0) - allocatedPaise).toString();
        return { ...prev, walletBalanceMinor: newBal };
      });
      setClients((prev: ClientDto[]) =>
        prev.map((c) =>
          c.id === selectedClient.id
            ? { ...c, walletBalanceMinor: (BigInt(c.walletBalanceMinor || 0) - allocatedPaise).toString() }
            : c
        )
      );
      setShowAllocateModal(false);
      setSelectedAccountIds([]);
      setAllocationAmounts({});
      setJobCode('');
      setJobTitle('');

      await allocateClientFundBatchApi({
        clientId: selectedClient.id,
        jobCode: jobCode.trim(),
        jobTitle: jobTitle.trim() || jobCode.trim(),
        allocations
      });

      loadData(true);
    } catch (err: any) {
      setFormError(err?.response?.data?.message || err.message || 'Allocation could not be completed.');
      loadData(true);
    } finally {
      setIsSubmitting(false);
    }
  };

  const openAllocation = () => {
    setFormError('');
    setJobCode(`JOB-${new Date().toISOString().slice(0, 10).replaceAll('-', '')}`);
    setShowAllocateModal(true);
  };

  const handleOnboardClient = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newClientName.trim()) return;
    setFormError('');
    setIsSubmitting(true);
    try {
      const created = await createClientApi({
        name: newClientName,
        companyName: newCompanyName,
        email: newClientEmail,
        phone: newClientPhone,
        clientReference: newClientRef || `CLI-${Date.now().toString().slice(-4)}`
      });
      setShowOnboardModal(false);
      setNewClientName('');
      setNewCompanyName('');
      setNewClientEmail('');
      setNewClientPhone('');
      setNewClientRef('');
      await loadData(true);
      if (created?.id) {
        setSelectedClient(created);
      }
    } catch (err: any) {
      setFormError(err?.response?.data?.message || err.message || 'Client could not be created.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const openEditClient = (client: ClientDto) => {
    setClientToEdit(client);
    setEditClientName(client.name);
    setEditCompanyName(client.companyName || '');
    setEditClientEmail(client.email || '');
    setEditClientPhone(client.phone || '');
    setEditClientRef(client.clientReference);
    setEditClientStatus(client.status || 'ACTIVE');
    setFormError('');
    setShowEditModal(true);
  };

  const handleUpdateClient = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!clientToEdit || !editClientName.trim()) return;
    setFormError('');
    setIsSubmitting(true);
    try {
      await updateClientApi(clientToEdit.id, {
        name: editClientName.trim(),
        companyName: editCompanyName.trim() || undefined,
        email: editClientEmail.trim() || undefined,
        phone: editClientPhone.trim() || undefined,
        clientReference: editClientRef.trim() || clientToEdit.clientReference,
        status: editClientStatus as any
      });

      setShowEditModal(false);
      const updatedClientData = {
        name: editClientName.trim(),
        companyName: editCompanyName.trim(),
        email: editClientEmail.trim(),
        phone: editClientPhone.trim(),
        clientReference: editClientRef.trim() || clientToEdit.clientReference,
        status: editClientStatus
      };

      setClients((prev) =>
        prev.map((c) => (c.id === clientToEdit.id ? { ...c, ...updatedClientData } : c))
      );

      if (selectedClient?.id === clientToEdit.id) {
        setSelectedClient((prev) => (prev ? { ...prev, ...updatedClientData } : null));
      }

      setClientToEdit(null);
      await loadData(true);
    } catch (err: any) {
      setFormError(err?.response?.data?.message || err.message || 'Client could not be updated.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const openDeleteClient = (client: ClientDto) => {
    setClientToDelete(client);
    setFormError('');
    setShowDeleteModal(true);
  };

  const handleDeleteClient = async () => {
    if (!clientToDelete) return;
    setFormError('');
    setIsDeleting(true);
    try {
      await deleteClientApi(clientToDelete.id);
      setShowDeleteModal(false);
      const remaining = clients.filter((c) => c.id !== clientToDelete.id);
      setClients(remaining);
      if (selectedClient?.id === clientToDelete.id) {
        setSelectedClient(remaining.length > 0 ? remaining[0] : null);
      }
      setClientToDelete(null);
      await loadData(true);
    } catch (err: any) {
      setFormError(err?.response?.data?.message || err.message || 'Client could not be deleted.');
    } finally {
      setIsDeleting(false);
    }
  };

  const handleExportClients = () => {
    exportToCSV(
      clients.map((c) => ({
        ClientRef: c.clientReference,
        Name: c.name,
        Company: c.companyName,
        Email: c.email,
        Phone: c.phone,
        WalletBalance: Number(c.walletBalanceMinor) / 100,
        Status: c.status,
        Created: c.createdAt
      })),
      'clients_roster'
    );
  };

  const filteredClients = clients.filter((client) => {
    const q = clientSearch.trim().toLowerCase();
    if (!q) return true;
    return [client.name, client.companyName, client.clientReference, client.email]
      .some((val) => String(val || '').toLowerCase().includes(q));
  });
  const activeClientsCount = clients.filter((c) => c.status === 'ACTIVE').length;
  const totalWalletMinor = clients.reduce((sum, c) => sum + Number(c.walletBalanceMinor || 0), 0);
  const totalAllocatedMinor = clients.reduce((sum, c) => sum + Number(c.totalAllocatedMinor || 0), 0);
  const getInitials = (name?: string) => {
    const parts = String(name || 'C').trim().split(/\s+/).filter(Boolean);
    return ((parts[0]?.[0] || '') + (parts[1]?.[0] || parts[0]?.[1] || '')).toUpperCase() || 'C';
  };

  return (
    <div className="space-y-4 pb-8">
      {formError && !showAllocateModal && !showPaymentModal && <div role="alert" className="fixed right-4 top-16 z-[70] max-w-sm rounded-lg border border-rose-200 bg-white px-3.5 py-2.5 text-xs text-rose-700 shadow-lg"><div className="flex items-start justify-between gap-3"><span>{formError}</span><button type="button" onClick={() => setFormError('')} aria-label="Dismiss error">×</button></div></div>}
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold text-[#0f172a] tracking-tight flex items-center gap-2">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[#e8f1fd] text-[#0064e0]">
              <Users className="w-4 h-4" />
            </span>
            <span>Clients &amp; Wallets</span>
            <HelpGuideButton guideId="clients" />
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => loadData(false)}
            disabled={isLoading}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#d9e0e8] bg-white px-3 text-xs font-medium text-[#334155] transition-colors hover:bg-[#f8fafc] hover:border-[#cbd5e1] disabled:opacity-50"
            title="Refresh clients list"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>

          <button
            onClick={handleExportClients}
            disabled={clients.length === 0}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#d9e0e8] bg-white px-3 text-xs font-medium text-[#334155] transition-colors hover:bg-[#f8fafc] hover:border-[#cbd5e1] disabled:opacity-50"
            title="Export clients data to CSV"
          >
            <Download className="w-3.5 h-3.5 text-[#64748b]" />
            <span>Export CSV</span>
          </button>

          <button
            onClick={() => setShowOnboardModal(true)}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#0064e0] px-3.5 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-[#0052b8]"
          >
            <UserPlus className="w-3.5 h-3.5" />
            <span>Add client</span>
          </button>
        </div>
      </div>

      {/* Compact KPI Strip */}
      {!isLoading && clients.length > 0 && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="rounded-xl border border-[#e4e7eb] bg-white px-4 py-3 shadow-[0_1px_2px_rgba(16,24,40,0.03)]">
            <div className="text-[11px] font-medium text-[#64748b]">Total clients</div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-lg font-bold text-[#0f172a] tabular-nums">{clients.length}</span>
              <span className="text-[11px] font-medium text-emerald-700">{activeClientsCount} active</span>
            </div>
          </div>
          <div className="rounded-xl border border-[#e4e7eb] bg-white px-4 py-3 shadow-[0_1px_2px_rgba(16,24,40,0.03)]">
            <div className="text-[11px] font-medium text-[#64748b]">Total wallet balance</div>
            <div className="mt-1 text-lg font-bold text-[#0f172a] tabular-nums">{formatINR(BigInt(totalWalletMinor))}</div>
          </div>
          <div className="rounded-xl border border-[#e4e7eb] bg-white px-4 py-3 shadow-[0_1px_2px_rgba(16,24,40,0.03)]">
            <div className="text-[11px] font-medium text-[#64748b]">Allocated ad budgets</div>
            <div className="mt-1 text-lg font-bold text-[#0f172a] tabular-nums">{formatINR(BigInt(totalAllocatedMinor))}</div>
          </div>
          <div className="rounded-xl border border-[#e4e7eb] bg-white px-4 py-3 shadow-[0_1px_2px_rgba(16,24,40,0.03)]">
            <Meter
              variant="bar"
              size="sm"
              tone="accent"
              label="Budget deployment"
              value={totalWalletMinor + totalAllocatedMinor > 0 ? Math.round((totalAllocatedMinor / (totalWalletMinor + totalAllocatedMinor)) * 100) : 0}
              maxValue={100}
              valueLabel={`${totalWalletMinor + totalAllocatedMinor > 0 ? Math.round((totalAllocatedMinor / (totalWalletMinor + totalAllocatedMinor)) * 100) : 0}%`}
              description={`${adAccounts.length} connected ad accounts`}
            />
          </div>
        </div>
      )}

      {/* Main Grid: Client List & Detail View */}
      {!isLoading && clients.length > 0 && <Divider variant="single" align="start">Client workspace</Divider>}
      {isLoading ? (
        <div aria-busy className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="rounded-xl border border-[#e4e7eb] bg-white p-4 space-y-2">
                <Skeleton shape="text" className="h-3 w-24" />
                <Skeleton shape="text" className="h-6 w-28" />
              </div>
            ))}
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-4 xl:col-span-3 rounded-xl border border-[#e4e7eb] bg-white p-3 space-y-3">
              <Skeleton shape="text" className="h-8 w-full" />
              {[0, 1, 2].map((i) => (
                <div key={i} className="flex items-center gap-2.5 p-2">
                  <Skeleton shape="circle" className="h-8 w-8 shrink-0" />
                  <div className="flex-1 space-y-1.5">
                    <Skeleton shape="text" className="h-3 w-28" />
                    <Skeleton shape="text" className="h-2.5 w-16" />
                  </div>
                </div>
              ))}
            </div>
            <div className="lg:col-span-8 xl:col-span-9 rounded-xl border border-[#e4e7eb] bg-white p-5 space-y-5">
              <div className="flex items-center gap-3">
                <Skeleton shape="rect" className="h-11 w-11 shrink-0" />
                <div className="flex-1 space-y-2">
                  <Skeleton shape="text" className="h-4 w-44" />
                  <Skeleton shape="text" className="h-3 w-28" />
                </div>
              </div>
              <SkeletonText lines={3} />
              <Skeleton className="h-32 w-full" />
            </div>
          </div>
        </div>
      ) : clients.length === 0 ? (
        <div className="p-12 text-center bg-white border border-[#e4e7eb] rounded-xl space-y-3 shadow-[0_1px_2px_rgba(16,24,40,0.03)]">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-[#e8f1fd] text-[#0064e0]">
            <Users className="h-5 w-5" />
          </div>
          <div className="text-sm font-semibold text-[#0f172a]">No clients onboarded yet</div>
          <p className="text-xs text-[#64748b] max-w-sm mx-auto">
            Add your first client to manage portal logins, shared campaigns, and ad budgets.
          </p>
          <button
            onClick={() => setShowOnboardModal(true)}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#0064e0] px-4 text-xs font-semibold text-white hover:bg-[#0052b8]"
          >
            <UserPlus className="w-3.5 h-3.5" />
            Add client
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Left Column: Client Directory */}
          <div className="lg:col-span-4 xl:col-span-3 rounded-xl bg-white border border-[#e4e7eb] shadow-[0_1px_2px_rgba(16,24,40,0.04)] overflow-hidden">
            <div className="border-b border-[#eef1f4] bg-[#fafbfc] p-3 space-y-2.5">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-[#64748b]">Clients</h2>
                <Chip variant="bold" color="blue" className="tabular-nums">
                  {filteredClients.length}
                </Chip>
              </div>
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#94a3b8]" />
                <input
                  type="text"
                  value={clientSearch}
                  onChange={(e) => setClientSearch(e.target.value)}
                  placeholder="Search clients..."
                  className="h-8 w-full rounded-lg border border-[#d9e0e8] bg-white pl-8 pr-2.5 text-xs text-[#0f172a] placeholder:text-[#94a3b8] outline-none transition-colors focus:border-[#0064e0] focus:ring-2 focus:ring-[#0064e0]/15"
                />
              </div>
            </div>

            {filteredClients.length === 0 ? (
              <div className="p-6 text-center text-xs text-[#64748b]">No matching clients found.</div>
            ) : (
              <ul className="divide-y divide-[#f1f5f9] p-1.5 space-y-0.5">
                {filteredClients.map((client) => {
                  const isSelected = selectedClient?.id === client.id;
                  const statusDot =
                    client.status === 'ACTIVE'
                      ? 'bg-emerald-500'
                      : client.status === 'SUSPENDED'
                        ? 'bg-rose-500'
                        : 'bg-amber-500';
                  return (
                    <li key={client.id}>
                      <button
                        type="button"
                        aria-pressed={isSelected}
                        onClick={() => setSelectedClient(client)}
                        className={`w-full rounded-lg px-2.5 py-2.5 text-left transition-all ${
                          isSelected
                            ? 'bg-[#eff6ff] ring-1 ring-inset ring-[#bfdbfe]'
                            : 'hover:bg-[#f8fafc]'
                        }`}
                      >
                        <div className="flex items-start gap-2.5">
                          <span
                            className={`mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${
                              isSelected ? 'bg-[#0064e0] text-white' : 'bg-[#f1f5f9] text-[#475569]'
                            }`}
                          >
                            {getInitials(client.name)}
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-1.5">
                              <span className={`truncate text-xs font-semibold ${isSelected ? 'text-[#0052b8]' : 'text-[#0f172a]'}`}>
                                {client.name}
                              </span>
                              <span className={`h-2 w-2 shrink-0 rounded-full ${statusDot}`} title={client.status} />
                            </div>
                            <div className="truncate text-[11px] text-[#64748b]">
                              {client.companyName || client.clientReference}
                            </div>
                            <div className="mt-1.5 flex items-center justify-between text-[10px]">
                              <span className="font-mono text-[#64748b]">{client.clientReference}</span>
                              <span className="font-semibold text-[#0f172a] tabular-nums">
                                {formatINR(BigInt(Number(client.walletBalanceMinor || 0)))}
                              </span>
                            </div>
                          </div>
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          {/* Right Column: Selected Client Deep Dive */}
          {selectedClient && (
            <div className="lg:col-span-8 xl:col-span-9 rounded-xl bg-white border border-[#e4e7eb] shadow-[0_1px_2px_rgba(16,24,40,0.04)] overflow-hidden">
              {/* Client Hero Header */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#e4e7eb] bg-gradient-to-r from-[#f8fafc] to-white px-5 py-4">
                <div className="flex items-start gap-3.5 min-w-0">
                  <span className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#0064e0] text-sm font-bold text-white shadow-sm">
                    {getInitials(selectedClient.name)}
                  </span>
                  <div className="min-w-0">
                    <div className="flex items-center flex-wrap gap-2">
                      <h2 className="text-base font-bold text-[#0f172a] truncate">{selectedClient.name}</h2>
                      <Chip variant="caption" color="blue" className="font-mono font-semibold">
                        {selectedClient.clientReference}
                      </Chip>
                      <Chip
                        variant="bold"
                        color={
                          selectedClient.status === 'ACTIVE'
                            ? 'lime'
                            : selectedClient.status === 'SUSPENDED'
                              ? 'rose'
                              : 'yellow'
                        }
                      >
                        <StatusDot
                          color={
                            selectedClient.status === 'ACTIVE'
                              ? 'lime'
                              : selectedClient.status === 'SUSPENDED'
                                ? 'rose'
                                : 'yellow'
                          }
                        />
                        {selectedClient.status}
                      </Chip>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#64748b]">
                      {selectedClient.companyName && <span>{selectedClient.companyName}</span>}
                      {selectedClient.email && (
                        <span className="inline-flex items-center gap-1">
                          <Mail className="h-3 w-3" />
                          {selectedClient.email}
                        </span>
                      )}
                      {selectedClient.phone && (
                        <span className="inline-flex items-center gap-1">
                          <Phone className="h-3 w-3" />
                          {selectedClient.phone}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex items-center flex-wrap gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => openEditClient(selectedClient)}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#d9e0e8] bg-white px-3 text-xs font-medium text-[#334155] transition-colors hover:border-[#0064e0] hover:text-[#0064e0]"
                    title="Edit client info"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>Edit</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openDeleteClient(selectedClient)}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#d9e0e8] bg-white px-3 text-xs font-medium text-rose-600 transition-colors hover:border-rose-300 hover:bg-rose-50"
                    title="Delete client"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete</span>
                  </button>
                </div>
              </div>

              {canManagePortal && (
                <nav aria-label="Client details" className="flex gap-1 border-b border-[#e4e7eb] bg-[#fafbfc] px-4 pt-2">
                  <button
                    type="button"
                    aria-pressed={showPortal}
                    onClick={() => setView('portal')}
                    className={`inline-flex items-center gap-1.5 rounded-t-lg border-b-2 px-3.5 py-2 text-xs font-semibold transition-colors ${
                      showPortal
                        ? 'border-[#0064e0] bg-white text-[#0064e0]'
                        : 'border-transparent text-[#64748b] hover:text-[#0f172a]'
                    }`}
                  >
                    <ShieldCheck className="h-3.5 w-3.5" />
                    Client portal
                  </button>
                  <button
                    type="button"
                    aria-pressed={!showPortal}
                    onClick={() => setView('funding')}
                    className={`inline-flex items-center gap-1.5 rounded-t-lg border-b-2 px-3.5 py-2 text-xs font-semibold transition-colors ${
                      !showPortal
                        ? 'border-[#0064e0] bg-white text-[#0064e0]'
                        : 'border-transparent text-[#64748b] hover:text-[#0f172a]'
                    }`}
                  >
                    <Wallet className="h-3.5 w-3.5" />
                    Payments &amp; budgets
                  </button>
                </nav>
              )}

              <div className="p-4 space-y-4">
              {showPortal ? (
                <ClientPortalSettings key={selectedClient.id} clientId={selectedClient.id} clientEmail={selectedClient.email ?? ''} />
              ) : <>
                <div className="flex flex-wrap items-center gap-2">
                  <button type="button" onClick={() => { setFormError(''); setShowPaymentModal(true); }} className="meta-btn-buy flex items-center gap-1.5">
                    <CreditCard className="w-3.5 h-3.5" /> Record payment
                  </button>
                  <button type="button" onClick={openAllocation} disabled={Number(selectedClient.walletBalanceMinor) <= 0} className="meta-btn-secondary">
                    Allocate budget
                  </button>
                  <button type="button" onClick={() => setShowLeftoverModal(true)} className="meta-btn-secondary">
                    Sweep leftovers
                  </button>
                </div>

              {/* Financial Breakdown Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <div className="p-2.5 rounded-none bg-white border border-[#d9e0e8]">
                  <div className="text-[11px] font-semibold text-[#64748b] flex items-center justify-between">
                    <span>Available wallet</span>
                    <InfoTooltip
                      title="Available Wallet Balance"
                      text="Client money available for new ad account allocations. Agency service fees are excluded."
                      hinglishHelp="Client ka usable balance jisse naye campaigns aur ad accounts fund kiye ja sakte hain."
                      side="top"
                    />
                  </div>
                  <div className="text-base font-bold font-mono text-emerald-700 mt-1">
                    {formatINR(selectedClient.walletBalanceMinor)}
                  </div>
                </div>

                <div className="p-2.5 rounded-none bg-white border border-[#d9e0e8]">
                  <div className="text-[11px] font-semibold text-[#64748b] flex items-center justify-between">
                    <span>Lifetime received</span>
                    <InfoTooltip
                      title="Lifetime Received"
                      text="Total advertising funds received from this client to date."
                      hinglishHelp="Is client se ab tak aaya hua total ad budget amount."
                      side="top"
                    />
                  </div>
                  <div className="text-base font-bold font-mono text-[#0a1317] mt-1">
                    {formatINR(selectedClient.totalPaidMinor)}
                  </div>
                </div>

                <div className="p-2.5 rounded-none bg-white border border-[#d9e0e8]">
                  <div className="text-[11px] font-semibold text-[#64748b] flex items-center justify-between">
                    <span>Locked funds</span>
                    <InfoTooltip
                      title="Locked Funds"
                      text="Funds held on disabled or restricted accounts pending resolution."
                      hinglishHelp="Restricted ya disabled accounts me atka hua amount jo unlock hone tak use nahi ho sakta."
                      side="top"
                    />
                  </div>
                  <div className="text-base font-bold font-mono text-rose-700 mt-1">
                    {formatINR(selectedClient.totalLockedMinor)}
                  </div>
                </div>
              </div>

              {/* Mapped Campaigns & Live Budget Tracking */}
              {(((selectedClient as any).mappedCampaigns?.length || 0) > 0 || Number((selectedClient as any).plannedBudgetMinor || 0) > 0) && (
                <div className="border border-[#d9e0e8] bg-white rounded-[4px] overflow-hidden">
                  <div className="p-3 bg-[#f8fafc] border-b border-[#e2e8f0] flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold text-[#0a1317]">
                        Mapped Campaigns &amp; Live Budget Tracking
                      </span>
                      <span className="text-[10px] bg-blue-50 text-[#0064e0] px-1.5 py-0.5 rounded font-mono font-semibold">
                        {(selectedClient as any).mappedCampaigns?.length || 0} Campaign(s)
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono">
                      <span className="text-[#64748b]">
                        Budget: <strong className="text-[#0a1317]">{formatINR((selectedClient as any).plannedBudgetMinor || 0)}</strong>
                      </span>
                      <span className="text-[#64748b]">
                        Spent: <strong className="text-[#0064e0]">{formatINR((selectedClient as any).trackedCampaignSpendMinor || 0)}</strong>
                      </span>
                      <span className="text-[#64748b]">
                        Remaining: <strong className="text-emerald-700">{formatINR((selectedClient as any).remainingBudgetMinor || 0)}</strong>
                      </span>
                    </div>
                  </div>
                  {(selectedClient as any).mappedCampaigns?.length > 0 ? (
                    <div className="divide-y divide-[#f1f5f9]">
                      {(selectedClient as any).mappedCampaigns.map((mc: any) => {
                        const status = String(mc.campaignStatus || 'ACTIVE').toUpperCase();
                        const isActive = status === 'ACTIVE';
                        return (
                          <div key={mc.id} className="px-3 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                            <div className="min-w-0">
                              <div className="font-semibold text-[#0a1317] truncate">{mc.name}</div>
                              <div className="text-[10px] text-[#64748b] font-mono">
                                {mc.adAccountName} · {mc.metaCampaignId}
                              </div>
                            </div>
                            <div className="flex items-center gap-3">
                              <span
                                className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                                  isActive
                                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                    : 'bg-amber-50 text-amber-700 border border-amber-200'
                                }`}
                              >
                                {status}
                              </span>
                              <span className="font-mono font-bold text-[#0a1317]">
                                {formatINR(mc.spendMinor || 0)}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="p-3 text-[11px] text-[#64748b]">
                      Link a campaign in the <strong>Client portal</strong> tab to track live spend and Active/Paused status automatically.
                    </div>
                  )}
                </div>
              )}

              {/* Active Campaigns & Ad Account Allocations Breakdown */}
              <div className="border border-[#d9e0e8] bg-white rounded-[4px] overflow-hidden">
                <div className="p-3 bg-[#f8fafc] border-b border-[#e2e8f0] flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Layers className="w-4 h-4 text-[#0064e0]" />
                    <span className="text-xs font-bold text-[#0a1317]">
                      Campaign Jobs & Target Ad Accounts
                    </span>
                    <span className="text-[10px] bg-blue-50 text-[#0064e0] px-1.5 py-0.5 rounded font-mono font-semibold">
                      {selectedClient.jobs?.reduce((sum: number, j: any) => sum + (j.allocations?.length || 0), 0) || 0} Allocations
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={openAllocation}
                    disabled={Number(selectedClient.walletBalanceMinor) <= 0}
                    className="meta-btn-buy text-[11px] px-2 py-1"
                  >
                    + New Allocation
                  </button>
                </div>

                {(!selectedClient.jobs || selectedClient.jobs.length === 0) ? (
                  <div className="p-6 text-center text-xs text-[#64748b] space-y-2">
                    <p>No ad account allocations found for this client yet.</p>
                    {Number(selectedClient.walletBalanceMinor) > 0 && (
                      <button
                        type="button"
                        onClick={openAllocation}
                        className="text-[#0064e0] font-semibold hover:underline text-xs"
                      >
                        Click here to allocate funds to target Ad Accounts →
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="divide-y divide-[#e2e8f0]">
                    {selectedClient.jobs.map((job: any) => (
                      <div key={job.id} className="p-3 space-y-2">
                        {/* Job Header */}
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-bold text-[11px] text-[#0064e0] bg-blue-50 px-1.5 py-0.5 rounded border border-blue-200">
                              {job.jobCode}
                            </span>
                            <span className="font-bold text-xs text-[#0a1317]">{job.title}</span>
                          </div>
                          <span className="text-[10px] text-[#64748b]">
                            Budget: <strong className="font-mono text-[#0a1317]">{formatINR(job.plannedBudgetMinor)}</strong>
                          </span>
                        </div>

                        {/* Allocations Table */}
                        {(!job.allocations || job.allocations.length === 0) ? (
                          <div className="border border-dashed border-[#cbd5e1] bg-[#f8fafc] rounded p-3 text-center text-[11px] text-[#64748b]">
                            Synced planned budget: <strong className="font-mono text-[#0a1317]">{formatINR(job.plannedBudgetMinor)}</strong> · No Meta Ad Account allocated yet.
                          </div>
                        ) : (
                        <div className="border border-[#e2e8f0] rounded overflow-hidden">
                          <table className="w-full text-left text-xs border-collapse">
                            <thead>
                              <tr className="bg-[#f8fafc] border-b border-[#e2e8f0] text-[10px] font-bold text-[#64748b] uppercase tracking-wider">
                                <th className="p-2">Target Ad Account</th>
                                <th className="p-2 text-right">Allocated (₹)</th>
                                <th className="p-2 text-right">Spent (₹)</th>
                                <th className="p-2 text-right">Unspent (₹)</th>
                                <th className="p-2 text-center">Status</th>
                                <th className="p-2 text-right">Actions</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-[#f1f5f9]">
                              {job.allocations.map((alloc: any) => {
                                const allocatedMinor = BigInt(alloc.allocatedMinor || 0);
                                const consumedMinor = BigInt(alloc.consumedMinor || 0);
                                const unspentMinor = allocatedMinor - consumedMinor;
                                const account = alloc.adAccount;

                                return (
                                  <tr key={alloc.id} className="hover:bg-[#fcfdfe]">
                                    <td className="p-2">
                                      <div className="font-semibold text-xs text-[#0a1317]">
                                        {account?.internalAlias || account?.name || 'Unknown Account'}
                                      </div>
                                      <div className="text-[10px] text-[#64748b] flex items-center gap-1 font-mono">
                                        <span>ending {account?.metaAdAccountId?.replace(/^act_/, '').slice(-4) || '----'}</span>
                                        {account?.businessPortfolio?.name && (
                                          <span>· {account.businessPortfolio.name}</span>
                                        )}
                                      </div>
                                    </td>
                                    <td className="p-2 text-right font-mono font-bold text-[#0a1317]">
                                      {formatINR(allocatedMinor)}
                                    </td>
                                    <td className="p-2 text-right font-mono text-[#64748b]">
                                      {formatINR(consumedMinor)}
                                    </td>
                                    <td className="p-2 text-right font-mono font-semibold text-emerald-700">
                                      {formatINR(unspentMinor)}
                                    </td>
                                    <td className="p-2 text-center">
                                      <span className="meta-badge-success text-[9px]">
                                        {alloc.status}
                                      </span>
                                    </td>
                                    <td className="p-2 text-right">
                                      <div className="flex items-center justify-end gap-1">
                                        <button
                                          type="button"
                                          onClick={() => openAdjust(alloc, 'TOP_UP')}
                                          disabled={Number(selectedClient.walletBalanceMinor) <= 0}
                                          className="px-2 py-0.5 rounded bg-blue-50 text-[#0064e0] hover:bg-blue-100 text-[10px] font-semibold disabled:opacity-40"
                                          title="Add more funds from wallet to this allocation"
                                        >
                                          + Top-up
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => openAdjust(alloc, 'REFUND')}
                                          disabled={unspentMinor <= 0n}
                                          className="px-2 py-0.5 rounded bg-white border border-[#d9e0e8] hover:bg-[#f1f5f9] text-[10px] text-[#475569] disabled:opacity-40"
                                          title="Reclaim unspent funds back into client wallet"
                                        >
                                          ↩ Refund
                                        </button>
                                      </div>
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Payment Receipts History */}
              <div className="border border-[#d9e0e8] bg-white rounded-[4px] overflow-hidden">
                <div className="p-3 bg-[#f8fafc] border-b border-[#e2e8f0] flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Receipt className="w-4 h-4 text-[#0064e0]" />
                    <span className="text-xs font-bold text-[#0a1317]">
                      Payment Receipts & Revenue Split History
                    </span>
                  </div>
                  <span className="text-[10px] font-mono text-[#64748b]">
                    {selectedClient.payments?.length || 0} Receipts
                  </span>
                </div>

                {(!selectedClient.payments || selectedClient.payments.length === 0) ? (
                  <div className="p-4 text-center text-xs text-[#64748b]">
                    No payment receipts recorded for this client yet.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead>
                        <tr className="bg-[#f8fafc] border-b border-[#e2e8f0] text-[10px] font-bold text-[#64748b] uppercase tracking-wider">
                          <th className="p-2">Bank UTR / Reference</th>
                          <th className="p-2 text-right">Total Gross (₹)</th>
                          <th className="p-2 text-right">Ads Fund Credited (₹)</th>
                          <th className="p-2 text-right">Service Fee (₹)</th>
                          <th className="p-2 text-right">Date</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#f1f5f9]">
                        {selectedClient.payments.map((p: any) => (
                          <tr key={p.id} className="hover:bg-[#fcfdfe]">
                            <td className="p-2 font-mono font-semibold text-[#0a1317]">
                              {p.paymentReference}
                            </td>
                            <td className="p-2 text-right font-mono font-bold text-[#0a1317]">
                              {formatINR(p.totalAmountMinor)}
                            </td>
                            <td className="p-2 text-right font-mono text-emerald-700 font-semibold">
                              {formatINR(p.adsFundMinor)}
                            </td>
                            <td className="p-2 text-right font-mono text-[#64748b]">
                              {formatINR(p.serviceFeeMinor)}
                            </td>
                            <td className="p-2 text-right text-[11px] text-[#64748b]">
                              {new Date(p.paymentDate || p.createdAt).toLocaleDateString('en-IN', {
                                day: '2-digit',
                                month: 'short',
                                year: 'numeric'
                              })}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
              </>}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Allocate to Ad Account Modal */}
      {showAllocateModal && selectedClient && (() => {
        const availableRupees = Number(selectedClient.walletBalanceMinor) / 100;
        const totalAllocated = selectedAccountIds.reduce(
          (sum, id) => sum + (parseFloat(allocationAmounts[id]) || 0),
          0
        );
        const remainingRupees = availableRupees - totalAllocated;
        const isOverAllocated = totalAllocated > availableRupees;

        const handleSplitEvenly = () => {
          if (selectedAccountIds.length === 0 || availableRupees <= 0) return;
          const perAccount = (availableRupees / selectedAccountIds.length).toFixed(2);
          const newAmounts: Record<string, string> = {};
          selectedAccountIds.forEach((id) => {
            newAmounts[id] = perAccount;
          });
          setAllocationAmounts(newAmounts);
        };

        const handleSetAll = (amount: number) => {
          const newAmounts: Record<string, string> = {};
          selectedAccountIds.forEach((id) => {
            newAmounts[id] = amount.toString();
          });
          setAllocationAmounts(newAmounts);
        };

        const handleFillForAccount = (id: string) => {
          const currentForThis = parseFloat(allocationAmounts[id]) || 0;
          const maxPossible = Math.max(0, remainingRupees + currentForThis);
          setAllocationAmounts((prev) => ({
            ...prev,
            [id]: maxPossible.toFixed(2)
          }));
        };

        return (
          <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-3 sm:p-4 backdrop-blur-sm">
            <form
              onSubmit={handleAllocate}
              className="bg-white w-full max-w-3xl max-h-[92vh] flex flex-col rounded-[6px] border border-[#d9e0e8] shadow-2xl overflow-hidden"
            >
              {/* Sticky Header */}
              <div className="flex items-center justify-between px-4 py-3 border-b border-[#d9e0e8] bg-[#f8fafc] shrink-0">
                <div className="flex items-center gap-2">
                  <div className="w-7 h-7 rounded-[4px] bg-blue-50 border border-blue-200 flex items-center justify-center text-[#0064e0]">
                    <Plus className="w-4 h-4 stroke-[2.5]" />
                  </div>
                  <div>
                    <h2 className="text-xs font-bold text-[#0a1317]">Allocate Campaign Budget</h2>
                    <p className="text-[10px] text-[#64748b]">
                      Distribute client unallocated wallet funds into Meta advertising accounts.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowAllocateModal(false)}
                  className="w-7 h-7 rounded-[4px] flex items-center justify-center text-[#94a3b8] hover:text-[#0a1317] hover:bg-[#e2e8f0] transition-colors"
                >
                  ✕
                </button>
              </div>

              {/* Scrollable Content */}
              <div className="p-4 overflow-y-auto space-y-4 flex-1 text-xs">
                {/* 1. Client Wallet Overview Bar */}
                <div className="p-3 bg-[#f8fafc] border border-[#d9e0e8] rounded-[5px] grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <span className="text-[10px] uppercase tracking-wider font-semibold text-[#64748b] block mb-0.5">
                      Client
                    </span>
                    <span className="font-bold text-xs text-[#0a1317] block truncate">
                      {selectedClient.name}
                    </span>
                    <span className="text-[10px] text-[#64748b] font-mono">
                      Ref: {selectedClient.clientReference}
                    </span>
                  </div>

                  <div>
                    <span className="text-[10px] uppercase tracking-wider font-semibold text-[#64748b] block mb-0.5">
                      Available Wallet Balance
                    </span>
                    <span className="font-bold text-sm text-[#0064e0] font-mono block">
                      {formatINR(selectedClient.walletBalanceMinor)}
                    </span>
                    <span className="text-[10px] text-[#64748b]">Unallocated funds</span>
                  </div>

                  <div>
                    <span className="text-[10px] uppercase tracking-wider font-semibold text-[#64748b] block mb-0.5">
                      Remaining After Allocation
                    </span>
                    <span
                      className={`font-bold text-sm font-mono block ${
                        isOverAllocated
                          ? 'text-rose-600'
                          : remainingRupees === 0
                          ? 'text-emerald-600'
                          : 'text-[#0a1317]'
                      }`}
                    >
                      ₹{remainingRupees.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </span>
                    <span className="text-[10px] text-[#64748b]">
                      {isOverAllocated
                        ? 'Exceeds wallet limit'
                        : remainingRupees === 0
                        ? '100% Allocated'
                        : 'Unused client credit'}
                    </span>
                  </div>
                </div>

                {/* Over-allocation Alert */}
                {isOverAllocated && (
                  <div className="p-2.5 bg-rose-50 border border-rose-200 rounded-[4px] text-rose-700 text-xs flex items-center gap-2">
                    <span className="font-bold">⚠️ Warning:</span>
                    <span>
                      Total allocation of ₹{totalAllocated.toLocaleString('en-IN')} exceeds available wallet balance of ₹{availableRupees.toLocaleString('en-IN')}.
                    </span>
                  </div>
                )}

                {/* 2. Campaign / Job Identifiers */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="flex items-center gap-1 font-bold text-[#0a1317] mb-1 text-[11px]">
                      Campaign / Job Code *
                      <InfoTooltip
                        title="Campaign Job Code"
                        text="Unique internal tracking code. Reusing a code appends allocations to that job."
                        hinglishHelp="Is campaign ya job ka unique code. Agar same code daalenge toh naya allocation usi job me add hoga."
                        side="top"
                      />
                    </label>
                    <input
                      type="text"
                      required
                      value={jobCode}
                      onChange={(e) => setJobCode(e.target.value)}
                      className="w-full h-8 px-2.5 border border-[#cbd5e1] rounded-[4px] focus:outline-none focus:border-[#0064e0] focus:ring-1 focus:ring-[#0064e0] font-mono text-xs"
                      placeholder="JOB-2026-099"
                    />
                  </div>

                  <div>
                    <label className="block font-bold text-[#0a1317] mb-1 text-[11px]">
                      Campaign / Job Name
                    </label>
                    <input
                      type="text"
                      value={jobTitle}
                      onChange={(e) => setJobTitle(e.target.value)}
                      className="w-full h-8 px-2.5 border border-[#cbd5e1] rounded-[4px] focus:outline-none focus:border-[#0064e0] focus:ring-1 focus:ring-[#0064e0] text-xs"
                      placeholder="e.g. September Performance Campaign"
                    />
                  </div>
                </div>

                {/* 3. Ad Accounts Filter & Selection */}
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="flex items-center gap-1 font-bold text-[#0a1317] text-[11px]">
                      Select Target Ad Accounts *
                      <InfoTooltip
                        title="Target Ad Accounts"
                        text="Filter and select active accounts to receive funding. Inactive or restricted accounts are excluded."
                        hinglishHelp="Active ad accounts select karein jahan yeh budget send karna hai."
                        side="top"
                      />
                    </label>
                    <span className="text-[10px] text-[#64748b]">
                      {selectedAccountIds.length} of {adAccounts.length} selected
                    </span>
                  </div>

                  <AccountMultiSelect
                    accounts={adAccounts}
                    selectedIds={selectedAccountIds}
                    onChange={(ids) => {
                      setSelectedAccountIds(ids);
                      setAllocationAmounts((current) =>
                        Object.fromEntries(ids.map((id) => [id, current[id] || '']))
                      );
                    }}
                  />
                </div>

                {/* 4. Allocation Distribution Matrix */}
                <div>
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-1.5">
                    <label className="block font-bold text-[#0a1317] text-[11px]">
                      Budget Distribution per Account
                    </label>

                    {/* Fast calculation tools */}
                    {selectedAccountIds.length > 0 && (
                      <div className="flex items-center gap-1.5 flex-wrap text-[11px]">
                        <button
                          type="button"
                          onClick={handleSplitEvenly}
                          className="px-2 py-0.5 bg-blue-50 text-[#0064e0] border border-blue-200 rounded hover:bg-blue-100 transition-colors font-medium"
                          title="Split total available wallet balance equally across selected accounts"
                        >
                          ⚡ Split wallet evenly
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSetAll(10000)}
                          className="px-2 py-0.5 bg-white text-[#475569] border border-[#d9e0e8] rounded hover:bg-[#f1f5f9] transition-colors"
                        >
                          ₹10k each
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSetAll(25000)}
                          className="px-2 py-0.5 bg-white text-[#475569] border border-[#d9e0e8] rounded hover:bg-[#f1f5f9] transition-colors"
                        >
                          ₹25k each
                        </button>
                        <button
                          type="button"
                          onClick={() => setAllocationAmounts({})}
                          className="px-2 py-0.5 text-[#dc2626] hover:bg-red-50 rounded transition-colors"
                        >
                          Clear
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="border border-[#d9e0e8] rounded-[5px] divide-y divide-[#e2e8f0] bg-white overflow-hidden">
                    {selectedAccountIds.length === 0 ? (
                      <div className="py-6 px-4 text-center text-xs text-[#64748b] bg-[#f8fafc]">
                        No accounts selected. Pick one or more ad accounts from the selector above to set allocation amounts.
                      </div>
                    ) : (
                      selectedAccountIds.map((id) => {
                        const account = adAccounts.find((item) => item.id === id);
                        if (!account) return null;
                        const endingDigits = account.metaAdAccountId.replace(/^act_/, '').slice(-4);
                        const currentVal = parseFloat(allocationAmounts[id]) || 0;

                        return (
                          <div
                            key={id}
                            className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-2.5 hover:bg-[#fcfdfe]"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="font-semibold text-xs text-[#0a1317]">
                                  {account.internalAlias || account.name}
                                </span>
                                <span className="text-[10px] font-mono text-[#64748b] bg-[#f1f5f9] px-1 py-0.5 rounded">
                                  ending {endingDigits}
                                </span>
                              </div>
                              <div className="text-[10px] text-[#64748b] flex items-center gap-2 mt-0.5">
                                <span>Tracked balance: {formatINR(account.currentTrackedBalanceMinor)}</span>
                                {account.businessPortfolio?.name && (
                                  <span>· {account.businessPortfolio.name}</span>
                                )}
                              </div>
                            </div>

                            <div className="flex items-center gap-2 self-end sm:self-center">
                              <button
                                type="button"
                                onClick={() => handleFillForAccount(id)}
                                className="text-[10px] text-[#0064e0] hover:underline font-medium"
                                title="Fill with remaining wallet balance"
                              >
                                Max remaining
                              </button>
                              <div className="relative w-36">
                                <span className="absolute left-2.5 top-2 text-[#64748b] font-mono text-xs">
                                  ₹
                                </span>
                                <input
                                  type="number"
                                  min="1"
                                  step="0.01"
                                  value={allocationAmounts[id] || ''}
                                  onChange={(e) =>
                                    setAllocationAmounts((prev) => ({
                                      ...prev,
                                      [id]: e.target.value
                                    }))
                                  }
                                  className="w-full h-8 pl-6 pr-2 border border-[#cbd5e1] rounded-[4px] font-mono text-xs text-right focus:outline-none focus:border-[#0064e0] focus:ring-1 focus:ring-[#0064e0]"
                                  placeholder="0.00"
                                />
                              </div>
                              <button
                                type="button"
                                onClick={() =>
                                  setSelectedAccountIds((items) => items.filter((item) => item !== id))
                                }
                                className="w-6 h-6 rounded flex items-center justify-center text-[#94a3b8] hover:text-rose-600 hover:bg-rose-50 transition-colors"
                                title="Remove account"
                              >
                                ✕
                              </button>
                            </div>
                          </div>
                        );
                      })
                    )}

                    {selectedAccountIds.length > 0 && (
                      <div className="p-3 bg-[#f8fafc] border-t border-[#d9e0e8] flex items-center justify-between font-semibold text-xs">
                        <div className="flex items-center gap-2">
                          <span className="text-[#0a1317]">Total Allocation:</span>
                          <span className="text-[11px] text-[#64748b] font-normal">
                            ({selectedAccountIds.length} account{selectedAccountIds.length === 1 ? '' : 's'})
                          </span>
                        </div>
                        <span
                          className={`font-mono text-sm ${
                            isOverAllocated ? 'text-rose-600' : 'text-[#0a1317]'
                          }`}
                        >
                          ₹{totalAllocated.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </span>
                      </div>
                    )}
                  </div>
                </div>

                {formError && (
                  <div
                    role="alert"
                    className="border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 rounded-[4px]"
                  >
                    {formError}
                  </div>
                )}
              </div>

              {/* Sticky Footer */}
              <div className="flex items-center justify-between px-4 py-3 border-t border-[#d9e0e8] bg-[#f8fafc] shrink-0">
                <div className="text-xs">
                  {selectedAccountIds.length > 0 && (
                    <span className="text-[#64748b]">
                      Allocating{' '}
                      <strong className="text-[#0a1317] font-mono">
                        ₹{totalAllocated.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                      </strong>{' '}
                      to{' '}
                      <strong className="text-[#0a1317]">{selectedAccountIds.length}</strong> account
                      {selectedAccountIds.length === 1 ? '' : 's'}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowAllocateModal(false)}
                    className="meta-btn-secondary"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmitting || selectedAccountIds.length === 0 || isOverAllocated}
                    className="meta-btn-buy"
                  >
                    {isSubmitting
                      ? 'Allocating Funds...'
                      : `Allocate ₹${totalAllocated.toLocaleString('en-IN', { minimumFractionDigits: 2 })}`}
                  </button>
                </div>
              </div>
            </form>
          </div>
        );
      })()}

      {/* Record Client Payment Modal */}
      {showPaymentModal && selectedClient && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-3">
          <form
            onSubmit={handleRecordPayment}
            className="bg-white w-full max-w-sm rounded-none p-4 border border-[#d9e0e8] shadow-xl space-y-3"
          >
            <div className="flex items-center justify-between border-b border-[#d9e0e8] pb-2">
              <div className="flex items-center gap-1.5 text-[#0a1317] font-bold text-xs">
                <CreditCard className="w-4 h-4 text-[#0064e0]" />
                <span>Record Client Payment</span>
              </div>
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => { setFormError(''); setShowPaymentModal(false); }}
                className="text-[#94a3b8] hover:text-[#0a1317] text-xs font-bold"
              >
                ✕
              </button>
            </div>

            <div className="space-y-2.5 text-xs">
              <div>
                <label className="block font-bold text-[#0a1317] mb-0.5 text-[11px]">Client</label>
                <div className="p-2 rounded-none bg-[#f5f6f7] border border-[#d9e0e8] font-semibold text-[#0a1317]">
                  {selectedClient.name} ({selectedClient.clientReference})
                </div>
              </div>

              <div>
                <label className="block font-bold text-[#0a1317] mb-0.5 text-[11px]">Total Received (₹)</label>
                <input
                  type="number"
                  required
                  min="1"
                  value={paymentAmount}
                  onChange={(e) => setPaymentAmount(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-none border border-[#d9e0e8] focus:outline-none focus:border-[#0064e0] font-mono text-xs"
                  placeholder="50000"
                />
              </div>

              <div>
                <label className="block font-bold text-[#0a1317] mb-0.5 text-[11px]">Service Fee (₹) [Agency Revenue]</label>
                <input
                  type="number"
                  min="0"
                  value={serviceFee}
                  onChange={(e) => setServiceFee(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-none border border-[#d9e0e8] focus:outline-none focus:border-[#0064e0] font-mono text-xs"
                  placeholder="5000"
                />
              </div>

              <div>
                <label className="block font-bold text-[#0a1317] mb-0.5 text-[11px]">Bank UTR Reference</label>
                <input
                  type="text"
                  value={paymentRef}
                  onChange={(e) => setPaymentRef(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-none border border-[#d9e0e8] focus:outline-none focus:border-[#0064e0] font-mono text-xs"
                  placeholder="UTR-HDFC-99281726"
                />
              </div>
            </div>

            {formError && <p role="alert" className="rounded border border-rose-200 bg-rose-50 p-2 text-xs text-rose-800">{formError}</p>}

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#d9e0e8]">
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => { setFormError(''); setShowPaymentModal(false); }}
                className="meta-btn-ghost"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSubmitting}
                className="meta-btn-buy"
              >
                {isSubmitting ? 'Posting...' : 'Post to Ledger'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Onboard New Client Modal */}
      {showOnboardModal && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-3">
          <form
            onSubmit={handleOnboardClient}
            className="bg-white w-full max-w-sm rounded-none p-4 border border-[#d9e0e8] shadow-xl space-y-3"
          >
            <div className="flex items-center justify-between border-b border-[#d9e0e8] pb-2">
              <div className="flex items-center gap-1.5 text-[#0a1317] font-bold text-xs">
                <UserPlus className="w-4 h-4 text-[#0064e0]" />
                <span>Onboard New Client</span>
              </div>
              <button
                type="button"
                onClick={() => setShowOnboardModal(false)}
                className="text-[#94a3b8] hover:text-[#0a1317] text-xs font-bold"
              >
                ✕
              </button>
            </div>

            <div className="space-y-2.5 text-xs">
              <div>
                <label className="block font-bold text-[#0a1317] mb-0.5 text-[11px]">Client Name *</label>
                <input
                  type="text"
                  required
                  value={newClientName}
                  onChange={(e) => setNewClientName(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-none border border-[#d9e0e8] focus:outline-none focus:border-[#0064e0] text-xs"
                  placeholder="e.g. Zenith Media Labs"
                />
              </div>

              <div>
                <label className="block font-bold text-[#0a1317] mb-0.5 text-[11px]">Company / Business Name</label>
                <input
                  type="text"
                  value={newCompanyName}
                  onChange={(e) => setNewCompanyName(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-none border border-[#d9e0e8] focus:outline-none focus:border-[#0064e0] text-xs"
                  placeholder="e.g. Zenith Enterprises Pvt Ltd"
                />
              </div>

              <div>
                <label className="block font-bold text-[#0a1317] mb-0.5 text-[11px]">Client Code / Reference</label>
                <input
                  type="text"
                  value={newClientRef}
                  onChange={(e) => setNewClientRef(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-none border border-[#d9e0e8] focus:outline-none focus:border-[#0064e0] font-mono text-xs"
                  placeholder="CLI-003"
                />
              </div>

              <div>
                <label className="block font-bold text-[#0a1317] mb-0.5 text-[11px]">Billing Email</label>
                <input
                  type="email"
                  value={newClientEmail}
                  onChange={(e) => setNewClientEmail(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-none border border-[#d9e0e8] focus:outline-none focus:border-[#0064e0] text-xs"
                  placeholder="accounts@zenithmedia.com"
                />
              </div>

              <div>
                <label className="block font-bold text-[#0a1317] mb-0.5 text-[11px]">Phone</label>
                <input
                  type="text"
                  value={newClientPhone}
                  onChange={(e) => setNewClientPhone(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-none border border-[#d9e0e8] focus:outline-none focus:border-[#0064e0] text-xs"
                  placeholder="+91 98765 00000"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#d9e0e8]">
              <button
                type="button"
                onClick={() => setShowOnboardModal(false)}
                className="meta-btn-ghost"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSubmitting}
                className="meta-btn-buy"
              >
                {isSubmitting ? 'Creating...' : 'Create Client Wallet'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Adjust Allocation Modal (Top-up or Refund) */}
      {showAdjustModal && selectedAllocation && selectedClient && (() => {
        const walletAvailableRupees = Number(selectedClient.walletBalanceMinor) / 100;
        const allocatedRupees = Number(selectedAllocation.allocatedMinor) / 100;
        const consumedRupees = Number(selectedAllocation.consumedMinor) / 100;
        const unspentRupees = allocatedRupees - consumedRupees;
        const isTopUp = adjustAction === 'TOP_UP';

        return (
          <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-3 backdrop-blur-sm">
            <form
              onSubmit={handleAdjustAllocation}
              className="bg-white w-full max-w-sm rounded-[6px] p-4 border border-[#d9e0e8] shadow-2xl space-y-3"
            >
              <div className="flex items-center justify-between border-b border-[#d9e0e8] pb-2">
                <div className="flex items-center gap-1.5 text-[#0a1317] font-bold text-xs">
                  <Sliders className="w-4 h-4 text-[#0064e0]" />
                  <span>{isTopUp ? 'Top-Up Ad Account Budget' : 'Refund Unspent Budget to Wallet'}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setShowAdjustModal(false)}
                  className="text-[#94a3b8] hover:text-[#0a1317] text-xs font-bold"
                >
                  ✕
                </button>
              </div>

              <div className="space-y-2.5 text-xs">
                {/* Account Context */}
                <div className="p-2 bg-[#f8fafc] border border-[#d9e0e8] rounded-[4px] space-y-1">
                  <div className="font-bold text-xs text-[#0a1317]">
                    {selectedAllocation.adAccount?.internalAlias || selectedAllocation.adAccount?.name}
                  </div>
                  <div className="text-[10px] text-[#64748b] flex justify-between">
                    <span>Current allocated: <strong>₹{allocatedRupees.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</strong></span>
                    <span>Unspent: <strong className="text-emerald-700">₹{unspentRupees.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</strong></span>
                  </div>
                  <div className="text-[10px] text-[#64748b]">
                    Client wallet available: <strong className="font-mono text-[#0064e0]">₹{walletAvailableRupees.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</strong>
                  </div>
                </div>

                {/* Action Toggle */}
                <div className="flex border border-[#d9e0e8] rounded p-0.5 bg-[#f1f5f9]">
                  <button
                    type="button"
                    onClick={() => { setAdjustAction('TOP_UP'); setAdjustAmountRupees(''); setFormError(''); }}
                    className={`flex-1 py-1 text-center text-xs font-semibold rounded ${isTopUp ? 'bg-white text-[#0064e0] shadow-sm' : 'text-[#64748b]'}`}
                  >
                    + Top-Up from Wallet
                  </button>
                  <button
                    type="button"
                    onClick={() => { setAdjustAction('REFUND'); setAdjustAmountRupees(''); setFormError(''); }}
                    className={`flex-1 py-1 text-center text-xs font-semibold rounded ${!isTopUp ? 'bg-white text-rose-600 shadow-sm' : 'text-[#64748b]'}`}
                  >
                    ↩ Refund to Wallet
                  </button>
                </div>

                <div>
                  <label className="block font-bold text-[#0a1317] mb-1 text-[11px]">
                    {isTopUp ? 'Amount to Add (₹)' : 'Amount to Refund (₹)'}
                  </label>
                  <div className="relative">
                    <span className="absolute left-2.5 top-2 text-[#64748b] font-mono">₹</span>
                    <input
                      type="number"
                      required
                      min="1"
                      step="0.01"
                      max={isTopUp ? walletAvailableRupees : unspentRupees}
                      value={adjustAmountRupees}
                      onChange={(e) => setAdjustAmountRupees(e.target.value)}
                      className="w-full h-8 pl-6 pr-2 border border-[#cbd5e1] rounded-[4px] font-mono text-xs focus:outline-none focus:border-[#0064e0]"
                      placeholder={isTopUp ? '5000' : `${unspentRupees}`}
                    />
                  </div>
                  <div className="flex justify-end mt-1">
                    <button
                      type="button"
                      onClick={() => setAdjustAmountRupees(isTopUp ? walletAvailableRupees.toString() : unspentRupees.toString())}
                      className="text-[10px] text-[#0064e0] hover:underline"
                    >
                      {isTopUp ? 'Max available in wallet' : 'Max unspent amount'}
                    </button>
                  </div>
                </div>

                {formError && (
                  <div role="alert" className="border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] text-rose-700 rounded">
                    {formError}
                  </div>
                )}
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#d9e0e8]">
                <button
                  type="button"
                  onClick={() => setShowAdjustModal(false)}
                  className="meta-btn-secondary text-xs"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting || !adjustAmountRupees}
                  className="meta-btn-buy text-xs"
                >
                  {isSubmitting
                    ? 'Updating...'
                    : isTopUp
                    ? `Add ₹${parseFloat(adjustAmountRupees) || 0}`
                    : `Refund ₹${parseFloat(adjustAmountRupees) || 0}`}
                </button>
              </div>
            </form>
          </div>
        );
      })()}

      {/* Edit Client Modal */}
      {showEditModal && clientToEdit && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-3 backdrop-blur-sm">
          <form
            onSubmit={handleUpdateClient}
            className="bg-white w-full max-w-sm rounded-[6px] p-4 border border-[#d9e0e8] shadow-2xl space-y-3"
          >
            <div className="flex items-center justify-between border-b border-[#d9e0e8] pb-2">
              <div className="flex items-center gap-1.5 text-[#0a1317] font-bold text-xs">
                <Edit3 className="w-4 h-4 text-[#0064e0]" />
                <span>Edit Client Details</span>
              </div>
              <button
                type="button"
                onClick={() => { setShowEditModal(false); setClientToEdit(null); }}
                className="text-[#94a3b8] hover:text-[#0a1317] text-xs font-bold"
              >
                ✕
              </button>
            </div>

            <div className="space-y-2.5 text-xs">
              <div>
                <label className="block font-bold text-[#0a1317] mb-0.5 text-[11px]">Client Name *</label>
                <input
                  type="text"
                  required
                  value={editClientName}
                  onChange={(e) => setEditClientName(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-[4px] border border-[#d9e0e8] focus:outline-none focus:border-[#0064e0] text-xs"
                  placeholder="e.g. Zenith Media Labs"
                />
              </div>

              <div>
                <label className="block font-bold text-[#0a1317] mb-0.5 text-[11px]">Company / Business Name</label>
                <input
                  type="text"
                  value={editCompanyName}
                  onChange={(e) => setEditCompanyName(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-[4px] border border-[#d9e0e8] focus:outline-none focus:border-[#0064e0] text-xs"
                  placeholder="e.g. Zenith Enterprises Pvt Ltd"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-bold text-[#0a1317] mb-0.5 text-[11px]">Client Code / Ref</label>
                  <input
                    type="text"
                    value={editClientRef}
                    onChange={(e) => setEditClientRef(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-[4px] border border-[#d9e0e8] focus:outline-none focus:border-[#0064e0] font-mono text-xs"
                    placeholder="CLI-001"
                  />
                </div>
                <div>
                  <label className="block font-bold text-[#0a1317] mb-0.5 text-[11px]">Account Status</label>
                  <select
                    value={editClientStatus}
                    onChange={(e) => setEditClientStatus(e.target.value)}
                    className="w-full px-2 py-1.5 rounded-[4px] border border-[#d9e0e8] focus:outline-none focus:border-[#0064e0] text-xs bg-white"
                  >
                    <option value="ACTIVE">ACTIVE</option>
                    <option value="INACTIVE">INACTIVE</option>
                    <option value="SUSPENDED">SUSPENDED</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block font-bold text-[#0a1317] mb-0.5 text-[11px]">Billing Email</label>
                <input
                  type="email"
                  value={editClientEmail}
                  onChange={(e) => setEditClientEmail(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-[4px] border border-[#d9e0e8] focus:outline-none focus:border-[#0064e0] text-xs"
                  placeholder="accounts@zenithmedia.com"
                />
              </div>

              <div>
                <label className="block font-bold text-[#0a1317] mb-0.5 text-[11px]">Phone</label>
                <input
                  type="text"
                  value={editClientPhone}
                  onChange={(e) => setEditClientPhone(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-[4px] border border-[#d9e0e8] focus:outline-none focus:border-[#0064e0] text-xs"
                  placeholder="+91 98765 00000"
                />
              </div>

              {formError && (
                <div role="alert" className="border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] text-rose-700 rounded">
                  {formError}
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#d9e0e8]">
              <button
                type="button"
                onClick={() => { setShowEditModal(false); setClientToEdit(null); }}
                className="meta-btn-secondary text-xs"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSubmitting}
                className="meta-btn-buy text-xs"
              >
                {isSubmitting ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Delete Client Confirmation Modal */}
      {showDeleteModal && clientToDelete && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-3 backdrop-blur-sm">
          <div className="bg-white w-full max-w-sm rounded-[6px] p-4 border border-rose-200 shadow-2xl space-y-3">
            <div className="flex items-center justify-between border-b border-[#e2e8f0] pb-2">
              <div className="flex items-center gap-1.5 text-rose-600 font-bold text-xs">
                <AlertTriangle className="w-4 h-4" />
                <span>Delete Client</span>
              </div>
              <button
                type="button"
                onClick={() => { setShowDeleteModal(false); setClientToDelete(null); }}
                className="text-[#94a3b8] hover:text-[#0a1317] text-xs font-bold"
              >
                ✕
              </button>
            </div>

            <div className="space-y-2 text-xs text-[#0a1317]">
              <p>
                Are you sure you want to delete <strong className="font-bold text-[#0a1317]">{clientToDelete.name}</strong> (<span className="font-mono text-[#0064e0] font-bold">{clientToDelete.clientReference}</span>)?
              </p>

              <div className="p-2.5 bg-rose-50 border border-rose-200 rounded-[4px] text-[11px] text-rose-800 space-y-1">
                <p className="font-semibold">⚠️ This action will permanently remove:</p>
                <ul className="list-disc pl-4 space-y-0.5 text-[10.5px]">
                  <li>Client wallet record ({formatINR(clientToDelete.walletBalanceMinor)})</li>
                  <li>Recorded payment receipts history</li>
                  <li>Campaign jobs and ad account allocations</li>
                </ul>
              </div>

              {formError && (
                <div role="alert" className="border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] text-rose-700 rounded">
                  {formError}
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#d9e0e8]">
              <button
                type="button"
                onClick={() => { setShowDeleteModal(false); setClientToDelete(null); }}
                className="meta-btn-secondary text-xs"
                disabled={isDeleting}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleDeleteClient}
                disabled={isDeleting}
                className="px-3 py-1.5 bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold rounded-[4px] transition-colors disabled:opacity-50 flex items-center gap-1"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{isDeleting ? 'Deleting...' : 'Delete Client'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
