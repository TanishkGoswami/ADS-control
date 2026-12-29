import React, { useEffect, useMemo, useState } from 'react';
import {
  History,
  User,
  Clock,
  Download,
  RefreshCw,
  Search,
  ShieldCheck,
  AlertTriangle,
  Wallet,
  Layers,
  Eye,
  Copy,
  Check,
  RotateCcw,
  FolderGit2,
  KeyRound,
  Braces,
  Database,
  Globe,
  Cpu,
} from 'lucide-react';
import { exportToCSV } from '../../lib/export';
import { fetchAuditLogsApi, AuditLogDto } from '../../lib/api';
import { formatDateTime, formatINR } from '@ads-control/shared';
import { Chip, StatusDot, type ChipColor } from '../../components/badges/chip';
import { StatCards } from '../../components/dashboard/stat-cards';
import { Skeleton, SkeletonText } from '../../components/skeleton/skeleton';
import { Pagination } from '../../components/pagination/pagination';
import { SimpleComboBox } from '../../components/combobox/combobox';
import { DateRangePickerField } from '../../components/date-picker/date-calendar';
import { Divider } from '../../components/divider/divider';
import { LinkButton } from '../../components/buttons/link-button';
import { Drawer, DrawerBody, DrawerFooter, DrawerHeader } from '../../components/drawer/drawer';
import { TreeView, TreeViewItem } from '../../components/tree-view/tree-view';

const actionColor = (action: string): ChipColor => {
  const a = action.toUpperCase();
  if (a.includes('DELETE') || a.includes('REVOKED') || a.includes('FAILED') || a.includes('EXPIRED') || a.includes('CANCELLED')) {
    return 'rose';
  }
  if (a.includes('LOGIN') || a.includes('CREATED') || a.includes('CONFIRMED') || a.includes('APPROVED')) {
    return 'lime';
  }
  if (a.includes('UPDATED') || a.includes('MAPPED') || a.includes('ASSIGNED')) {
    return 'blue';
  }
  return 'purple';
};

const entityIcon = (entityType: string) => {
  const e = entityType.toUpperCase();
  if (e.includes('SESSION') || e.includes('USER')) return KeyRound;
  if (e.includes('EXTENSION') || e.includes('DEVICE')) return Cpu;
  if (e.includes('TOPUP') || e.includes('FUND') || e.includes('PAYMENT') || e.includes('LEDGER')) return Wallet;
  if (e.includes('META') || e.includes('AD_ACCOUNT')) return Globe;
  return Database;
};

const formatLabel = (value?: string): string => {
  if (!value) return '';
  const spaced = value
    .replace(/_/g, ' ')
    .toLowerCase()
    .replace(/\btopup\b/g, 'top-up')
    .replace(/\bmeta\b/g, 'Meta')
    .replace(/\bupi\b/g, 'UPI')
    .replace(/\bqr\b/g, 'QR')
    .replace(/\bapi\b/g, 'API')
    .replace(/\bid\b/g, 'ID');
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
};

const formatRoleLabel = (role?: string): string => {
  if (role === 'ADMIN') return 'Admin';
  if (role === 'FINANCE') return 'Finance';
  if (role === 'ADS_MANAGER') return 'Ads Manager';
  if (role === 'CLIENT') return 'Client';
  return formatLabel(role);
};

const roleChipColor = (role?: string): ChipColor => {
  if (role === 'ADMIN') return 'purple';
  if (role === 'FINANCE') return 'lime';
  if (role === 'ADS_MANAGER') return 'blue';
  return 'neutral';
};

const formatDateGroup = (iso: string): string => {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Unknown date';
  const today = new Date();
  const isToday = date.toDateString() === today.toDateString();
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  const isYesterday = date.toDateString() === yesterday.toDateString();
  if (isToday) return 'Today';
  if (isYesterday) return 'Yesterday';
  return date.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
};

const summarizePayload = (log: AuditLogDto): string => {
  const state = log.newState;
  if (!state || typeof state !== 'object') return 'Event state recorded';
  const entries = Object.entries(state);
  if (entries.length === 0) return 'No payload changes recorded';

  const parts: string[] = [];
  if (state.reason) parts.push(`Reason: ${String(state.reason)}`);
  if (state.amountMinor !== undefined) {
    try {
      parts.push(`Amount: ${formatINR(state.amountMinor)}`);
    } catch {
      parts.push(`Amount: ${String(state.amountMinor)}`);
    }
  }
  if (state.ownerName) parts.push(`Owner: ${String(state.ownerName)}`);
  if (state.paymentMethod) parts.push(`Method: ${String(state.paymentMethod).replace(/_/g, ' ')}`);
  if (state.accountId) parts.push(`Account: ${String(state.accountId)}`);
  if (state.automatic === true) parts.push('Automatic expiry');
  if (state.expiresAt) parts.push(`Session expires ${formatDateTime(String(state.expiresAt))}`);
  if (state.releasedAt) parts.push(`Released ${formatDateTime(String(state.releasedAt))}`);

  if (parts.length > 0) return parts.join(' • ');
  return `${entries.length} field${entries.length > 1 ? 's' : ''} recorded`;
};

const shortId = (id?: string) => {
  if (!id) return '—';
  if (id.length <= 14) return id;
  return `${id.slice(0, 8)}…${id.slice(-4)}`;
};

function renderJsonTreeNodes(data: unknown, prefix: string): React.ReactNode {
  if (data === null || data === undefined) {
    return (
      <TreeViewItem
        id={`${prefix}-null`}
        label="null"
        icon={Braces}
        iconClassName="text-slate-400"
      />
    );
  }
  if (typeof data !== 'object') {
    return (
      <TreeViewItem
        id={`${prefix}-val`}
        label={String(data)}
        icon={Braces}
        iconClassName="text-blue-500"
      />
    );
  }

  const entries = Array.isArray(data)
    ? data.map((v, i) => [`[${i}]`, v] as const)
    : Object.entries(data as Record<string, unknown>);

  if (entries.length === 0) {
    return (
      <TreeViewItem
        id={`${prefix}-empty`}
        label="Empty object {}"
        icon={Braces}
        iconClassName="text-slate-400"
      />
    );
  }

  return entries.map(([key, value]) => {
    const nodeId = `${prefix}-${key}`;
    const isObject = value !== null && typeof value === 'object';
    if (isObject) {
      return (
        <TreeViewItem
          key={nodeId}
          id={nodeId}
          label={key}
          trailingContent={
            <Chip variant="caption" color="gray" className="font-mono">
              {Array.isArray(value) ? `${value.length} items` : `${Object.keys(value as object).length} keys`}
            </Chip>
          }
        >
          {renderJsonTreeNodes(value, nodeId)}
        </TreeViewItem>
      );
    }

    let formattedValue = String(value);
    if (key === 'amountMinor') {
      try {
        formattedValue = `${formatINR(String(value))} (${String(value)})`;
      } catch {
        formattedValue = String(value);
      }
    }

    return (
      <TreeViewItem
        key={nodeId}
        id={nodeId}
        label={key}
        icon={Braces}
        iconClassName={
          typeof value === 'boolean'
            ? 'text-purple-500'
            : typeof value === 'number'
            ? 'text-emerald-600'
            : 'text-[#0064e0]'
        }
        trailingContent={
          <span className="max-w-[200px] truncate font-mono text-[11px] font-medium text-[#0f172a]" title={formattedValue}>
            {formattedValue}
          </span>
        }
      />
    );
  });
}

export const AuditPage: React.FC = () => {
  const [logs, setLogs] = useState<AuditLogDto[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [search, setSearch] = useState('');
  const [actionFilter, setActionFilter] = useState('');
  const [entityFilter, setEntityFilter] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [page, setPage] = useState(1);
  const [selectedLog, setSelectedLog] = useState<AuditLogDto | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const pageSize = 15;

  const loadAuditLogs = async () => {
    setIsLoading(true);
    try {
      const data = await fetchAuditLogsApi(100);
      setLogs(data);
    } catch (err) {
      console.warn('Failed to load audit logs:', err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadAuditLogs();
  }, []);

  const uniqueActions = useMemo(
    () => Array.from(new Set(logs.map((l) => l.action))).sort(),
    [logs],
  );

  // Build TreeView taxonomy: EntityType -> Action -> count
  const taxonomy = useMemo(() => {
    const map = new Map<string, { count: number; actions: Map<string, number> }>();
    for (const log of logs) {
      const entity = map.get(log.entityType) || { count: 0, actions: new Map<string, number>() };
      entity.count += 1;
      entity.actions.set(log.action, (entity.actions.get(log.action) || 0) + 1);
      map.set(log.entityType, entity);
    }
    return Array.from(map.entries())
      .sort((a, b) => b[1].count - a[1].count)
      .map(([entityType, info]) => ({
        entityType,
        count: info.count,
        actions: Array.from(info.actions.entries()).sort((a, b) => b[1] - a[1]),
      }));
  }, [logs]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const fromTime = dateFrom ? new Date(`${dateFrom}T00:00:00`).getTime() : null;
    const toTime = dateTo ? new Date(`${dateTo}T23:59:59.999`).getTime() : null;

    return logs.filter((log) => {
      if (entityFilter && log.entityType !== entityFilter) return false;
      if (actionFilter && log.action !== actionFilter) return false;
      if (fromTime !== null || toTime !== null) {
        const ts = new Date(log.createdAt).getTime();
        if (fromTime !== null && ts < fromTime) return false;
        if (toTime !== null && ts > toTime) return false;
      }
      if (!q) return true;
      return [
        log.action,
        log.entityType,
        log.entityId,
        log.actorUserId,
        log.actor?.name,
        log.actor?.email,
        JSON.stringify(log.newState || {}),
      ].some((v) => String(v || '').toLowerCase().includes(q));
    });
  }, [logs, search, actionFilter, entityFilter, dateFrom, dateTo]);

  useEffect(() => setPage(1), [search, actionFilter, entityFilter, dateFrom, dateTo]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const visible = filtered.slice((page - 1) * pageSize, page * pageSize);

  // Group visible logs by date label for Divider headers
  const groupedVisible = useMemo(() => {
    const groups: { label: string; items: AuditLogDto[] }[] = [];
    for (const log of visible) {
      const label = formatDateGroup(log.createdAt);
      const last = groups[groups.length - 1];
      if (last && last.label === label) {
        last.items.push(log);
      } else {
        groups.push({ label, items: [log] });
      }
    }
    return groups;
  }, [visible]);

  // Stats
  const stats = useMemo(() => {
    const logins = logs.filter((l) => l.action.toUpperCase().includes('LOGIN')).length;
    const funding = logs.filter((l) => {
      const s = `${l.entityType} ${l.action}`.toUpperCase();
      return s.includes('FUND') || s.includes('TOPUP') || s.includes('PAYMENT');
    }).length;
    const risk = logs.filter((l) => {
      const a = l.action.toUpperCase();
      return a.includes('REVOKED') || a.includes('CANCELLED') || a.includes('FAILED') || a.includes('DELETE') || a.includes('EXPIRED');
    }).length;
    return { total: logs.length, logins, funding, risk };
  }, [logs]);

  const hasFilters = Boolean(search || actionFilter || entityFilter || dateFrom || dateTo);

  const resetFilters = () => {
    setSearch('');
    setActionFilter('');
    setEntityFilter('');
    setDateFrom('');
    setDateTo('');
  };

  const handleTreeSelect = (keys: any) => {
    const selected = Array.from(keys as Set<string>)[0];
    if (!selected || selected === 'root-all') {
      setEntityFilter('');
      setActionFilter('');
      return;
    }
    if (selected.startsWith('entity::')) {
      setEntityFilter(selected.replace('entity::', ''));
      setActionFilter('');
      return;
    }
    if (selected.startsWith('action::')) {
      const [, ent, act] = selected.split('::');
      setEntityFilter(ent);
      setActionFilter(act);
    }
  };

  const selectedTreeKey = useMemo(() => {
    if (entityFilter && actionFilter) return [`action::${entityFilter}::${actionFilter}`];
    if (entityFilter) return [`entity::${entityFilter}`];
    return ['root-all'];
  }, [entityFilter, actionFilter]);

  const handleCopyJson = async (log: AuditLogDto) => {
    try {
      await navigator.clipboard.writeText(
        JSON.stringify(
          {
            id: log.id,
            action: log.action,
            entityType: log.entityType,
            entityId: log.entityId,
            actor: log.actor || log.actorUserId || 'SYSTEM',
            createdAt: log.createdAt,
            previousState: log.previousState ?? null,
            newState: log.newState ?? null,
          },
          null,
          2,
        ),
      );
      setCopiedId(log.id);
      setTimeout(() => setCopiedId(null), 1600);
    } catch {
      // Clipboard unavailable
    }
  };

  const handleExportAudit = () => {
    exportToCSV(
      filtered.map((log) => ({
        Action: log.action,
        EntityType: log.entityType,
        EntityId: log.entityId,
        Actor: log.actor?.name || log.actorUserId || 'SYSTEM',
        ActorEmail: log.actor?.email || '',
        Summary: summarizePayload(log),
        NewState: JSON.stringify(log.newState || {}),
        Timestamp: formatDateTime(log.createdAt),
      })),
      'security_audit_trail',
    );
  };

  return (
    <div className="space-y-4 pb-10 font-sans">
      {/* Hero Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-[#e4e7eb] bg-white p-4 shadow-xs">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-b from-blue-500 to-blue-600 text-white shadow-sm shadow-blue-500/20">
            <History className="h-5 w-5" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-[15px] font-bold tracking-tight text-[#0f172a]">
                Immutable Audit Trail
              </h1>
              <Chip variant="subtle" color="blue" className="tabular-nums">
                {filtered.length} events
              </Chip>
              <Chip variant="caption" color="lime">
                <StatusDot color="lime" />
                Append-only
              </Chip>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={loadAuditLogs}
            disabled={isLoading}
            className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-[#e4e7eb] bg-white px-3 text-xs font-medium text-[#0f172a] transition-colors hover:bg-[#f1f5f9] disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 text-[#64748b] ${isLoading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>

          <button
            onClick={handleExportAudit}
            disabled={filtered.length === 0}
            className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-[#e4e7eb] bg-white px-3 text-xs font-medium text-[#0f172a] transition-colors hover:bg-[#f1f5f9] disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5 text-[#64748b]" />
            <span>Export CSV</span>
          </button>
        </div>
      </div>

      {/* KPI StatCards */}
      <StatCards
        variant="footer"
        stats={[
          {
            icon: History,
            label: 'Total Events',
            value: String(stats.total),
            caption: 'Loaded audit window',
            delta: 'Immutable',
            deltaColor: 'neutral',
            tone: 'blue',
            loading: isLoading,
          },
          {
            icon: ShieldCheck,
            label: 'Security & Logins',
            value: String(stats.logins),
            caption: 'Web session sign-ins',
            delta: 'Verified',
            deltaColor: 'lime',
            tone: 'emerald',
            loading: isLoading,
          },
          {
            icon: Wallet,
            label: 'Funding & Top-ups',
            value: String(stats.funding),
            caption: 'Wallet & Meta events',
            delta: 'Tracked',
            deltaColor: 'neutral',
            tone: 'purple',
            loading: isLoading,
          },
          {
            icon: AlertTriangle,
            label: 'Revoked & Expired',
            value: String(stats.risk),
            caption: 'Cancellations & failures',
            delta: stats.risk > 0 ? 'Review' : 'Clean',
            deltaColor: stats.risk > 0 ? 'rose' : 'lime',
            tone: 'orange',
            loading: isLoading,
          },
        ]}
      />

      {/* Split Workspace: TreeView Taxonomy + Event Stream */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Left: BoardUI TreeView Explorer */}
        <aside className="lg:col-span-4 space-y-2.5">
          <div className="rounded-2xl border border-[#e4e7eb] bg-white p-3.5 shadow-xs space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <FolderGit2 className="h-4 w-4 text-[#0064e0]" />
                <h2 className="text-xs font-bold uppercase tracking-wider text-[#0f172a]">
                  Event Explorer
                </h2>
              </div>
              {hasFilters && (
                <LinkButton
                  size="xs"
                  leadingIcon={RotateCcw}
                  onClick={resetFilters}
                >
                  Reset
                </LinkButton>
              )}
            </div>

            <Divider variant="single" />

            {isLoading ? (
              <div aria-busy className="space-y-2.5 p-1">
                <Skeleton shape="text" className="h-6 w-full" />
                <Skeleton shape="text" className="h-6 w-5/6 ml-4" />
                <Skeleton shape="text" className="h-6 w-4/6 ml-8" />
                <Skeleton shape="text" className="h-6 w-5/6 ml-4" />
                <Skeleton shape="text" className="h-6 w-4/6 ml-8" />
              </div>
            ) : (
              <TreeView
                aria-label="Audit event taxonomy"
                size="sm"
                showGuides
                selectionMode="single"
                selectedKeys={selectedTreeKey}
                onSelectionChange={handleTreeSelect}
                defaultExpandedKeys={['root-all', ...taxonomy.slice(0, 3).map((t) => `entity::${t.entityType}`)]}
                className="border-[#eef1f4] bg-[#fafbfc]/60"
              >
                <TreeViewItem
                  id="root-all"
                  label="All Audit Events"
                  icon={Layers}
                  iconClassName="text-[#0064e0]"
                  trailingContent={
                    <Chip variant="caption" color="blue" className="tabular-nums">
                      {logs.length}
                    </Chip>
                  }
                >
                  {taxonomy.map((group) => {
                    const GroupIcon = entityIcon(group.entityType);
                    return (
                      <TreeViewItem
                        key={`entity::${group.entityType}`}
                        id={`entity::${group.entityType}`}
                        label={formatLabel(group.entityType)}
                        icon={GroupIcon}
                        iconClassName="text-[#475569]"
                        trailingContent={
                          <Chip variant="caption" color="gray" className="tabular-nums">
                            {group.count}
                          </Chip>
                        }
                      >
                        {group.actions.map(([action, count]) => (
                          <TreeViewItem
                            key={`action::${group.entityType}::${action}`}
                            id={`action::${group.entityType}::${action}`}
                            label={formatLabel(action)}
                            icon={null}
                            trailingContent={
                              <Chip variant="caption" color={actionColor(action)} className="tabular-nums">
                                {count}
                              </Chip>
                            }
                          />
                        ))}
                      </TreeViewItem>
                    );
                  })}
                </TreeViewItem>
              </TreeView>
            )}
          </div>
        </aside>

        {/* Right: Filter Toolbar + Date-Grouped Audit Stream */}
        <section className="lg:col-span-8 rounded-2xl border border-[#e4e7eb] bg-white shadow-xs overflow-hidden">
          {/* Toolbar */}
          <div className="flex flex-wrap items-center gap-2.5 border-b border-[#e4e7eb] bg-[#fafbfc] p-3.5">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#94a3b8]" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search action, actor name, entity, or payload…"
                className="h-[34px] w-full rounded-md border border-[#cfd6de] bg-white pl-8 pr-3 text-xs text-[#0f172a] placeholder:text-[#94a3b8] outline-none transition-colors focus:border-[#0064e0] focus:ring-2 focus:ring-[#0064e0]/15"
              />
            </div>

            <SimpleComboBox
              value={actionFilter}
              onChange={setActionFilter}
              placeholder="All actions"
              ariaLabel="Filter by audit action"
              className="w-[200px]"
              options={[
                { value: '', label: 'All actions' },
                ...uniqueActions.map((a) => ({ value: a, label: formatLabel(a) })),
              ]}
            />

            <DateRangePickerField
              from={dateFrom}
              to={dateTo}
              onChange={(from, to) => {
                setDateFrom(from);
                setDateTo(to);
              }}
              placeholder="Filter dates"
              ariaLabel="Filter audit events by date range"
              className="w-auto"
            />
          </div>

          {/* Active Filter Bar */}
          {hasFilters && (
            <div className="flex flex-wrap items-center gap-2 border-b border-[#eef1f4] bg-[#eff6ff]/50 px-3.5 py-2 text-xs">
              <span className="text-[11px] font-medium text-[#64748b]">Active filters:</span>
              {entityFilter && (
                <Chip variant="caption" color="blue">
                  Entity: {formatLabel(entityFilter)}
                </Chip>
              )}
              {actionFilter && (
                <Chip variant="caption" color={actionColor(actionFilter)}>
                  {formatLabel(actionFilter)}
                </Chip>
              )}
              {(dateFrom || dateTo) && (
                <Chip variant="caption" color="purple">
                  {dateFrom || 'Start'} → {dateTo || 'Now'}
                </Chip>
              )}
              <LinkButton
                size="xs"
                variant="secondary"
                onClick={resetFilters}
                className="ml-auto"
              >
                Clear all
              </LinkButton>
            </div>
          )}

          {/* Event Stream */}
          {isLoading ? (
            <div aria-busy className="p-4 space-y-4">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="rounded-xl border border-[#f1f5f9] p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Skeleton shape="rect" className="h-5 w-32" />
                      <Skeleton shape="text" className="h-3.5 w-24" />
                    </div>
                    <Skeleton shape="text" className="h-3 w-28" />
                  </div>
                  <SkeletonText lines={2} lineClassName="h-3" />
                </div>
              ))}
            </div>
          ) : visible.length === 0 ? (
            <div className="p-12 text-center space-y-2">
              <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-[#f1f5f9] text-[#64748b]">
                <History className="h-5 w-5" />
              </div>
              <div className="text-sm font-semibold text-[#0f172a]">No audit events match</div>
              <p className="text-xs text-[#64748b]">
                Try clearing your tree or date filters to view all recorded security events.
              </p>
              {hasFilters && (
                <div className="pt-1">
                  <LinkButton size="small" onClick={resetFilters}>
                    Reset filters
                  </LinkButton>
                </div>
              )}
            </div>
          ) : (
            <div className="p-3.5 space-y-4">
              {groupedVisible.map((group) => (
                <div key={group.label} className="space-y-2">
                  <Divider variant="fill" align="start" contentClassName="flex w-full items-center justify-between normal-case tracking-normal">
                    <span className="text-xs font-bold text-[#0f172a]">{group.label}</span>
                    <Chip variant="caption" color="gray" className="tabular-nums">
                      {group.items.length} event{group.items.length > 1 ? 's' : ''}
                    </Chip>
                  </Divider>

                  <div className="divide-y divide-[#f1f5f9] rounded-xl border border-[#eef1f4] overflow-hidden">
                    {group.items.map((log) => {
                      const EntityIcon = entityIcon(log.entityType);
                      const actorName = log.actor?.name || (log.actorUserId ? `User ${shortId(log.actorUserId)}` : 'SYSTEM');

                      return (
                        <div
                          key={log.id}
                          onClick={() => setSelectedLog(log)}
                          className="group cursor-pointer bg-white px-3.5 py-3 transition-colors hover:bg-[#f8fafc] space-y-2"
                        >
                          {/* Row 1: Action Chip + Entity + Time */}
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5">
                            <div className="flex flex-wrap items-center gap-2 min-w-0">
                              <Chip variant="bold" color={actionColor(log.action)} className="text-[11px]">
                                <StatusDot color={actionColor(log.action)} />
                                {formatLabel(log.action)}
                              </Chip>
                              <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#0f172a]">
                                <EntityIcon className="h-3.5 w-3.5 text-[#64748b]" />
                                {formatLabel(log.entityType)}
                              </span>
                              <Chip variant="caption" color="gray" className="font-mono">
                                {shortId(log.entityId)}
                              </Chip>
                            </div>
                            <div className="inline-flex items-center gap-1 text-[11px] font-medium tabular-nums text-[#64748b] shrink-0">
                              <Clock className="h-3 w-3 text-[#94a3b8]" />
                              <span>{formatDateTime(log.createdAt)}</span>
                            </div>
                          </div>

                          {/* Row 2: Human-readable Summary */}
                          <p className="text-xs text-[#334155] leading-snug">
                            {summarizePayload(log)}
                          </p>

                          {/* Row 3: Real Actor + Inspect Trigger */}
                          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                            <div className="flex items-center gap-1.5 text-[11px] text-[#64748b]">
                              <User className="h-3 w-3 text-[#94a3b8]" />
                              <span className="font-semibold text-[#0f172a]">{actorName}</span>
                              {log.actor?.role && (
                                <Chip variant="caption" color={roleChipColor(log.actor.role)}>
                                  {formatRoleLabel(log.actor.role)}
                                </Chip>
                              )}
                              {log.actor?.email && (
                                <span className="hidden sm:inline text-[#94a3b8]">• {log.actor.email}</span>
                              )}
                            </div>

                            <LinkButton
                              size="xs"
                              leadingIcon={Eye}
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedLog(log);
                              }}
                            >
                              Inspect
                            </LinkButton>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Pagination Footer */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#e4e7eb] bg-[#fafbfc] px-4 py-3">
            <span className="text-[11px] text-[#64748b] tabular-nums">
              Showing <strong>{visible.length ? (page - 1) * pageSize + 1 : 0}</strong>–<strong>{Math.min(page * pageSize, filtered.length)}</strong> of <strong>{filtered.length}</strong>
            </span>
            <Pagination page={page} totalPages={totalPages} onChange={setPage} />
          </div>
        </section>
      </div>

      {/* BoardUI Slide-Over Event Inspector Drawer with TreeView JSON Payload */}
      <Drawer
        isOpen={Boolean(selectedLog)}
        onOpenChange={(open) => {
          if (!open) setSelectedLog(null);
        }}
        placement="end"
        size="lg"
      >
        {({ close }) =>
          selectedLog ? (
            <>
              <DrawerHeader
                title={formatLabel(selectedLog.action)}
                description={`${formatLabel(selectedLog.entityType)} • ${formatDateTime(selectedLog.createdAt)}`}
                badge={
                  <Chip variant="bold" color={actionColor(selectedLog.action)} className="text-[11px]">
                    <StatusDot color={actionColor(selectedLog.action)} />
                    Immutable
                  </Chip>
                }
                onClose={close}
              />

              <DrawerBody className="space-y-4">
                {/* Summary Strip */}
                <div className="rounded-xl border border-[#e4e7eb] bg-[#f8fafc] p-3.5 text-xs text-[#334155]">
                  {summarizePayload(selectedLog)}
                </div>

                {/* Metadata */}
                <Divider variant="double" align="start">
                  Event Metadata
                </Divider>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                  <div className="rounded-xl border border-[#eef1f4] bg-white p-3 space-y-0.5">
                    <span className="text-[10.5px] font-semibold uppercase tracking-wider text-[#64748b]">Actor</span>
                    <div className="font-semibold text-[#0f172a]">
                      {selectedLog.actor?.name || (selectedLog.actorUserId ? `User ${shortId(selectedLog.actorUserId)}` : 'SYSTEM')}
                    </div>
                    {selectedLog.actor?.email && (
                      <div className="text-[11px] text-[#64748b]">{selectedLog.actor.email}</div>
                    )}
                  </div>

                  <div className="rounded-xl border border-[#eef1f4] bg-white p-3 space-y-0.5">
                    <span className="text-[10.5px] font-semibold uppercase tracking-wider text-[#64748b]">Entity ID</span>
                    <div className="font-mono text-[11.5px] font-semibold text-[#0f172a] break-all">
                      {selectedLog.entityId}
                    </div>
                    <div className="text-[11px] text-[#64748b]">{formatLabel(selectedLog.entityType)}</div>
                  </div>
                </div>

                {/* TreeView JSON Inspector */}
                <Divider variant="single" align="start">
                  State Tree Inspector
                </Divider>

                <TreeView
                  aria-label="Audit payload tree"
                  size="sm"
                  showGuides
                  selectionMode="none"
                  defaultExpandedKeys={['new-state', 'prev-state']}
                  className="bg-[#fafbfc]/50"
                >
                  <TreeViewItem
                    id="new-state"
                    label="New State"
                    iconClassName="text-emerald-600"
                    trailingContent={
                      <Chip variant="caption" color="lime">
                        After
                      </Chip>
                    }
                  >
                    {renderJsonTreeNodes(selectedLog.newState ?? {}, 'new-state')}
                  </TreeViewItem>
                  {selectedLog.previousState ? (
                    <TreeViewItem
                      id="prev-state"
                      label="Previous State"
                      iconClassName="text-amber-600"
                      trailingContent={
                        <Chip variant="caption" color="yellow">
                          Before
                        </Chip>
                      }
                    >
                      {renderJsonTreeNodes(selectedLog.previousState, 'prev-state')}
                    </TreeViewItem>
                  ) : null}
                </TreeView>
              </DrawerBody>

              <DrawerFooter>
                <LinkButton
                  size="small"
                  leadingIcon={copiedId === selectedLog.id ? Check : Copy}
                  onClick={() => handleCopyJson(selectedLog)}
                  className="mr-auto"
                >
                  {copiedId === selectedLog.id ? 'Copied JSON' : 'Copy full JSON'}
                </LinkButton>
                <button
                  type="button"
                  onClick={close}
                  className="inline-flex h-9 items-center rounded-xl border border-[#e4e7eb] bg-white px-4 text-xs font-semibold text-[#0f172a] transition-colors hover:bg-[#f1f5f9]"
                >
                  Close
                </button>
              </DrawerFooter>
            </>
          ) : null
        }
      </Drawer>
    </div>
  );
};
