import React from 'react';
import { useLocation } from 'react-router-dom';
import {
  Bell,
  BookOpenCheck,
  Building2,
  History,
  Home,
  KeyRound,
  Layers,
  Plus,
  RefreshCw,
  Scale,
  UserCog,
  Users,
  WalletCards,
} from 'lucide-react';
import { Breadcrumb, BreadcrumbItem } from './breadcrumb/breadcrumb';

interface HeaderProps {
  onRefresh?: () => void;
  openNewPaymentModal?: () => void;
  openCommandPalette?: () => void;
}

const ROUTE_META: Record<string, { label: string; icon: React.ComponentType<{ className?: string }> }> = {
  '/': { label: 'Dashboard', icon: Home },
  '/meta': { label: 'Meta Assets', icon: Layers },
  '/meta-funding': { label: 'Meta Funding', icon: WalletCards },
  '/clients': { label: 'Clients & Wallets', icon: Users },
  '/team': { label: 'Team & Users', icon: UserCog },
  '/developer-api': { label: 'Integrations', icon: KeyRound },
  '/vendors': { label: 'Vendors & Credit', icon: Building2 },
  '/finance': { label: 'Financial Ledger', icon: BookOpenCheck },
  '/reconciliation': { label: 'Reconciliation', icon: Scale },
  '/alerts': { label: 'Alert Center', icon: Bell },
  '/audit': { label: 'Audit Trail', icon: History },
};

export const Header: React.FC<HeaderProps> = ({ onRefresh, openNewPaymentModal }) => {
  const location = useLocation();
  const matched =
    ROUTE_META[location.pathname] ||
    Object.entries(ROUTE_META).find(([path]) => path !== '/' && location.pathname.startsWith(path))?.[1];
  const isHome = location.pathname === '/';

  return (
    <div className="px-4 sm:px-6 pt-3.5 pb-1 flex items-center justify-between gap-3">
      <Breadcrumb aria-label="Workspace breadcrumb">
        <BreadcrumbItem href="/" icon={Home} current={isHome}>
          {isHome ? 'Dashboard' : 'Workspace'}
        </BreadcrumbItem>
        {!isHome && matched && (
          <BreadcrumbItem current icon={matched.icon}>
            {matched.label}
          </BreadcrumbItem>
        )}
      </Breadcrumb>

      <div className="flex items-center gap-2 shrink-0">
        {onRefresh && (
          <button
            type="button"
            onClick={onRefresh}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#e2e8f0] bg-white px-2.5 text-[11.5px] font-medium text-[#475569] transition-colors hover:bg-[#f8fafc] hover:text-[#0f172a]"
            title="Sync from Meta & refresh balances"
          >
            <RefreshCw className="h-3 w-3 text-[#64748b]" />
            <span className="hidden sm:inline">Sync Meta</span>
          </button>
        )}

        {openNewPaymentModal && (
          <button
            type="button"
            onClick={openNewPaymentModal}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-gradient-to-b from-[#1a7ff5] to-[#0064e0] px-3 text-[11.5px] font-semibold text-white shadow-[0_1px_4px_rgba(0,100,224,0.22)] transition-all hover:from-[#1272e6] hover:to-[#0055c2]"
          >
            <Plus className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Post Entry</span>
          </button>
        )}
      </div>
    </div>
  );
};
