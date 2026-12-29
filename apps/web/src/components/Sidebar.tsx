import React, { useEffect, useMemo, useRef, useState } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  Layers,
  Users,
  Building2,
  BookOpenCheck,
  Scale,
  Bell,
  History,
  UserCog,
  WalletCards,
  KeyRound,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  LogOut,
  ChevronsUpDown,
  X,
} from 'lucide-react';
import { cn } from '../lib/utils';
import { useAuth } from '../features/auth/AuthContext';
import { Chip, type ChipColor } from './badges/chip';
import {
  Dropdown,
  DropdownDivider,
  DropdownGroup,
  DropdownItem,
  DropdownPopover,
  DropdownTrigger,
} from './dropdown/dropdown';

interface NavItem {
  name: string;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: string;
  badgeColor?: ChipColor;
  adminOnly?: boolean;
  roles?: string[];
}

const navItems: NavItem[] = [
  { name: 'Dashboard', href: '/', icon: LayoutDashboard },
  { name: 'Meta Assets', href: '/meta', icon: Layers, roles: ['ADMIN', 'ADS_MANAGER'] },
  { name: 'Meta Funding', href: '/meta-funding', icon: WalletCards, roles: ['ADMIN', 'FINANCE', 'ADS_MANAGER'] },
  { name: 'Clients & Wallets', href: '/clients', icon: Users, roles: ['ADMIN', 'FINANCE', 'ADS_MANAGER'] },
  { name: 'Team & Users', href: '/team', icon: UserCog, badge: 'Admin', badgeColor: 'purple', adminOnly: true },
  { name: 'Integrations', href: '/developer-api', icon: KeyRound, badge: 'Admin', badgeColor: 'purple', adminOnly: true },
  { name: 'Vendors & Credit', href: '/vendors', icon: Building2, badge: 'Receivable', badgeColor: 'lime', roles: ['ADMIN', 'FINANCE'] },
  { name: 'Financial Ledger', href: '/finance', icon: BookOpenCheck, roles: ['ADMIN', 'FINANCE'] },
  { name: 'Reconciliation', href: '/reconciliation', icon: Scale, roles: ['ADMIN', 'FINANCE'] },
  { name: 'Alert Center', href: '/alerts', icon: Bell },
  { name: 'Audit Trail', href: '/audit', icon: History, roles: ['ADMIN', 'FINANCE'] },
];

export const Sidebar: React.FC = () => {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const isAdmin = user?.role === 'ADMIN';
  const [collapsed, setCollapsed] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [accountOpen, setAccountOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const visibleNavItems = useMemo(
    () =>
      navItems.filter(
        (item) =>
          (!item.adminOnly || isAdmin) &&
          (!item.roles || item.roles.includes(user?.role || '')),
      ),
    [isAdmin, user?.role],
  );

  const filteredItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return visibleNavItems;
    return visibleNavItems.filter((item) => item.name.toLowerCase().includes(q));
  }, [query, visibleNavItems]);

  useEffect(() => {
    if (searchOpen) inputRef.current?.focus();
  }, [searchOpen]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'l') {
        e.preventDefault();
        setCollapsed(false);
        setSearchOpen(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const initials = user?.name
    ? user.name
        .split(' ')
        .map((n) => n[0])
        .join('')
        .slice(0, 2)
        .toUpperCase()
    : 'U';

  const roleColor: ChipColor = isAdmin
    ? 'purple'
    : user?.role === 'FINANCE'
      ? 'lime'
      : 'blue';

  const workspaceLabel = isAdmin
    ? 'Agency Operations'
    : user?.role === 'FINANCE'
      ? 'Finance & Treasury'
      : 'Media Buyer Workspace';

  return (
    <div className="hidden md:block shrink-0 p-2.5 pr-0 h-screen sticky top-0 z-20">
      <aside
        className={cn(
          'flex h-full flex-col justify-between overflow-hidden rounded-2xl border border-white bg-[#f4f6f8] p-2 shadow-[0_6px_24px_rgba(15,23,42,0.08),0_0_0_1px_#e4e7eb] select-none',
          'transition-[width] duration-300 ease-[cubic-bezier(0.32,0.72,0,1)]',
          collapsed ? 'w-[64px]' : 'w-[244px]',
        )}
      >
        {/* Top Section */}
        <div className="flex min-h-0 flex-1 flex-col gap-3">
          {/* Brand + Collapse Toggle */}
          <div className={cn('flex items-center px-1 pt-1', collapsed ? 'flex-col gap-2.5' : 'justify-between')}>
            <div className="flex items-center gap-2.5 min-w-0">
              <img
                src="/logo.png"
                alt="ADS Control Logo"
                className="h-8 w-8 shrink-0 rounded-xl bg-white object-contain p-0.5 shadow-2xs ring-1 ring-[#e2e8f0]"
              />
              {!collapsed && (
                <div className="min-w-0">
                  <div className="truncate text-[13px] font-bold tracking-tight text-[#0f172a]">
                    ADS CONTROL
                  </div>
                  <div className="truncate text-[10px] font-medium text-[#64748b]">
                    {workspaceLabel}
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => {
                if (!collapsed) {
                  setSearchOpen(false);
                  setQuery('');
                }
                setCollapsed((prev) => !prev);
              }}
              aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[#64748b] transition-colors hover:bg-white hover:text-[#0f172a]"
            >
              {collapsed ? (
                <PanelLeftOpen className="h-4 w-4" />
              ) : (
                <PanelLeftClose className="h-4 w-4" />
              )}
            </button>
          </div>

          {/* Quick Search Pill */}
          {collapsed ? (
            <button
              type="button"
              aria-label="Quick Search"
              title="Quick Search (⌘L)"
              onClick={() => {
                setCollapsed(false);
                setSearchOpen(true);
              }}
              className="mx-auto flex h-9 w-9 items-center justify-center rounded-full bg-white text-[#64748b] shadow-2xs ring-1 ring-[#e2e8f0] transition-colors hover:text-[#0f172a]"
            >
              <Search className="h-4 w-4" />
            </button>
          ) : searchOpen ? (
            <div className="flex h-9 items-center gap-2 rounded-full bg-white px-2.5 ring-2 ring-[#0064e0]/30">
              <Search className="h-3.5 w-3.5 shrink-0 text-[#64748b]" />
              <input
                ref={inputRef}
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    setQuery('');
                    setSearchOpen(false);
                  }
                }}
                placeholder="Search navigation…"
                className="min-w-0 flex-1 bg-transparent text-[12px] text-[#0f172a] placeholder:text-[#94a3b8] outline-none"
              />
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => {
                  setQuery('');
                  setSearchOpen(false);
                }}
                className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-[#f1f5f9] text-[#64748b] hover:text-[#0f172a]"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              className="flex h-9 w-full items-center justify-between gap-2 rounded-full bg-[#e9edf2]/80 px-2.5 text-[12px] text-[#64748b] transition-colors hover:bg-[#e2e7ee]"
            >
              <span className="flex items-center gap-2 truncate">
                <Search className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate font-medium">Quick Search</span>
              </span>
              <kbd className="rounded bg-white px-1.5 py-0.5 font-mono text-[9.5px] font-medium text-[#64748b] shadow-2xs ring-1 ring-[#d9e0e8]">
                ⌘L
              </kbd>
            </button>
          )}

          {/* Nav Links */}
          <nav className="flex-1 space-y-1 overflow-y-auto px-1 py-0.5 [scrollbar-width:none]">
            {filteredItems.length === 0 ? (
              <p className="px-2 py-4 text-center text-xs text-[#94a3b8]">No matching pages</p>
            ) : (
              filteredItems.map((item) => (
                <NavLink
                  key={item.href}
                  to={item.href}
                  end={item.href === '/'}
                  title={collapsed ? item.name : undefined}
                  className={({ isActive }) =>
                    cn(
                      'flex items-center rounded-xl outline-none transition-all duration-150 group focus-visible:ring-2 focus-visible:ring-[#0064e0]/35',
                      collapsed ? 'mx-auto h-9 w-9 justify-center' : 'justify-between px-2.5 py-2',
                      isActive
                        ? 'bg-gradient-to-b from-[#1a7ff5] to-[#0064e0] text-white shadow-[0_2px_6px_rgba(0,100,224,0.28)] font-semibold'
                        : 'text-[#475569] hover:bg-[#e9edf2]/80 hover:text-[#0f172a] font-medium',
                    )
                  }
                >
                  {({ isActive }) => (
                    <>
                      <div className={cn('flex items-center min-w-0', !collapsed && 'gap-2.5')}>
                        <item.icon
                          className={cn(
                            'h-[17px] w-[17px] shrink-0 transition-colors',
                            isActive ? 'text-white' : 'text-[#64748b] group-hover:text-[#0f172a]',
                          )}
                        />
                        {!collapsed && <span className="truncate text-[12.5px]">{item.name}</span>}
                      </div>
                      {!collapsed && item.badge && (
                        <Chip
                          variant="caption"
                          color={isActive ? 'soft' : item.badgeColor || 'neutral'}
                          className={isActive ? 'bg-white/20 text-white' : undefined}
                        >
                          {item.badge}
                        </Chip>
                      )}
                    </>
                  )}
                </NavLink>
              ))
            )}
          </nav>
        </div>

        {/* Bottom Floating User / Team Card with BoardUI Dropdown */}
        <div className="pt-2">
          <Dropdown isOpen={accountOpen} onOpenChange={setAccountOpen}>
            <DropdownTrigger
              aria-label="Workspace account menu"
              className={cn(
                'flex w-full items-center rounded-xl border border-[#e4e7eb] bg-white shadow-2xs transition-colors hover:border-[#cbd5e1]',
                collapsed ? 'justify-center p-1.5' : 'justify-between gap-2 p-2',
              )}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#0f172a] text-[10.5px] font-bold text-white">
                  {initials}
                </span>
                {!collapsed && (
                  <div className="min-w-0 text-left">
                    <div className="truncate text-[12px] font-semibold text-[#0f172a] leading-tight">
                      {user?.name || 'Operator'}
                    </div>
                    <div className="truncate text-[10px] font-medium text-[#64748b] leading-tight mt-0.5">
                      {user?.role || 'ADS_MANAGER'}
                    </div>
                  </div>
                )}
              </div>
              {!collapsed && <ChevronsUpDown className="h-3.5 w-3.5 shrink-0 text-[#94a3b8]" />}
            </DropdownTrigger>

            <DropdownPopover
              aria-label="Workspace account menu"
              variant="compact"
              placement="top start"
              className="w-[236px]"
            >
              <div className="flex items-center gap-2.5 px-2 py-2">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#0064e0] text-[11px] font-bold text-white">
                  {initials}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-xs font-semibold text-[#0f172a]">{user?.name || 'Operator'}</div>
                  <div className="truncate text-[10.5px] text-[#64748b]">{user?.email || 'ADS Control'}</div>
                </div>
                <Chip variant="caption" color={roleColor}>
                  {user?.role || 'USER'}
                </Chip>
              </div>
              <DropdownDivider />
              <DropdownGroup label="Quick Jump">
                <DropdownItem onSelect={() => { setAccountOpen(false); navigate('/'); }}>
                  <LayoutDashboard className="h-3.5 w-3.5 text-[#64748b]" />
                  <span>Dashboard</span>
                </DropdownItem>
                <DropdownItem onSelect={() => { setAccountOpen(false); navigate('/meta'); }}>
                  <Layers className="h-3.5 w-3.5 text-[#64748b]" />
                  <span>Meta Assets</span>
                </DropdownItem>
                <DropdownItem onSelect={() => { setAccountOpen(false); navigate('/clients'); }}>
                  <Users className="h-3.5 w-3.5 text-[#64748b]" />
                  <span>Clients &amp; Wallets</span>
                </DropdownItem>
              </DropdownGroup>
              <DropdownDivider />
              <DropdownItem
                danger
                onSelect={() => {
                  setAccountOpen(false);
                  logout();
                }}
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>Sign out</span>
              </DropdownItem>
            </DropdownPopover>
          </Dropdown>
        </div>
      </aside>
    </div>
  );
};
