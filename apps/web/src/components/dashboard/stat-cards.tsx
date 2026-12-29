import type { ComponentType } from 'react';
import { NavLink } from 'react-router-dom';
import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react';
import { cn } from '../../lib/utils';
import { Chip } from '../badges/chip';
import { Skeleton } from '../skeleton/skeleton';

type IconComponent = ComponentType<{
  className?: string;
  'aria-hidden'?: boolean | 'true' | 'false';
}>;

export type StatTone = 'blue' | 'orange' | 'purple' | 'pink' | 'sky' | 'emerald';
export type StatDeltaColor = 'lime' | 'rose' | 'neutral';

export interface StatItem {
  icon: IconComponent;
  label: string;
  value: string;
  caption?: string;
  delta?: string;
  deltaColor?: StatDeltaColor;
  tone?: StatTone;
  to?: string;
  loading?: boolean;
}

const TILE_TONES: Record<StatTone, string> = {
  blue: 'from-blue-500 to-blue-600 shadow-blue-500/20',
  orange: 'from-orange-400 to-orange-500 shadow-orange-500/20',
  purple: 'from-purple-500 to-purple-600 shadow-purple-500/20',
  pink: 'from-rose-500 to-rose-600 shadow-rose-500/20',
  sky: 'from-sky-400 to-sky-500 shadow-sky-500/20',
  emerald: 'from-emerald-500 to-emerald-600 shadow-emerald-500/20',
};

const DELTA_STYLES: Record<StatDeltaColor, { pill: string; text: string; Icon: IconComponent }> = {
  lime: { pill: 'bg-emerald-100', text: 'text-emerald-800', Icon: ArrowUpRight },
  rose: { pill: 'bg-rose-100', text: 'text-rose-800', Icon: ArrowDownRight },
  neutral: { pill: 'bg-slate-100', text: 'text-slate-600', Icon: Minus },
};

function FooterStatCard({ stat }: { stat: StatItem }) {
  const deltaColor = stat.deltaColor ?? 'neutral';
  const deltaMeta = DELTA_STYLES[deltaColor];
  const DeltaIcon = deltaMeta.Icon;

  const content = (
    <section
      className={cn(
        'group flex min-w-0 flex-col rounded-2xl border border-[#e4e7eb] bg-[#f4f6f8] p-2 transition-all duration-150',
        stat.to && 'hover:border-[#cbd5e1] hover:shadow-[0_4px_14px_rgba(15,23,42,0.06)]',
      )}
    >
      <div className="flex w-full items-start justify-between gap-2.5 p-2">
        <span
          className={cn(
            'flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-b text-white shadow-sm',
            TILE_TONES[stat.tone ?? 'blue'],
          )}
        >
          <stat.icon className="h-5 w-5" aria-hidden />
        </span>
        {stat.to ? (
          <ArrowUpRight className="h-4 w-4 text-[#94a3b8] transition-colors group-hover:text-[#0064e0]" />
        ) : null}
      </div>

      <div className="flex flex-col gap-0.5 px-2 pt-2 pb-3.5">
        <p className="truncate text-[12px] font-medium text-[#64748b]">{stat.label}</p>
        {stat.loading ? (
          <Skeleton shape="text" className="mt-1 h-7 w-28" />
        ) : (
          <p className="text-[24px] font-bold leading-8 tracking-[-0.02em] text-[#0f172a] tabular-nums whitespace-nowrap">
            {stat.value}
          </p>
        )}
      </div>

      <div className="mt-auto flex w-full items-center justify-between gap-2 rounded-xl bg-white px-2.5 py-2 shadow-[0_1px_2px_rgba(15,23,42,0.04)] ring-1 ring-[#e4e7eb]/70">
        <p className="truncate text-[11.5px] font-medium text-[#64748b]">
          {stat.caption ?? 'Live balance'}
        </p>
        {stat.delta ? (
          <span className={cn('inline-flex shrink-0 items-center gap-0.5 rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums', deltaMeta.pill, deltaMeta.text)}>
            <DeltaIcon className="h-3 w-3 shrink-0" aria-hidden />
            {stat.delta}
          </span>
        ) : null}
      </div>
    </section>
  );

  if (stat.to) {
    return (
      <NavLink to={stat.to} className="block outline-none focus-visible:ring-2 focus-visible:ring-[#0064e0]/30 rounded-2xl">
        {content}
      </NavLink>
    );
  }
  return content;
}

export interface StatCardsProps {
  stats: StatItem[];
  variant?: 'footer' | 'plain';
  className?: string;
}

/**
 * BoardUI-style KPI StatCards (`footer` and `plain` variants).
 */
export function StatCards({ stats, variant = 'footer', className }: StatCardsProps) {
  if (variant === 'plain') {
    return (
      <div className={cn('grid grid-cols-2 lg:grid-cols-4 gap-3.5', className)}>
        {stats.map((stat) => (
          <section
            key={stat.label}
            className="flex min-w-0 flex-col justify-between gap-3 rounded-2xl border border-[#e4e7eb] bg-[#f4f6f8] p-4"
          >
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-white text-[#0f172a] shadow-2xs ring-1 ring-[#e2e8f0]">
              <stat.icon className="h-4 w-4" aria-hidden />
            </span>
            <div className="space-y-0.5">
              <p className="text-[12px] font-medium text-[#64748b] truncate">{stat.label}</p>
              <div className="flex flex-wrap items-center gap-2">
                {stat.loading ? (
                  <Skeleton shape="text" className="h-6 w-24" />
                ) : (
                  <p className="text-xl font-bold text-[#0f172a] tabular-nums whitespace-nowrap">{stat.value}</p>
                )}
                {stat.delta ? (
                  <Chip variant="bold" color={stat.deltaColor ?? 'neutral'}>
                    {stat.delta}
                  </Chip>
                ) : null}
              </div>
            </div>
          </section>
        ))}
      </div>
    );
  }

  return (
    <div className={cn('grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4', className)}>
      {stats.map((stat) => (
        <FooterStatCard key={stat.label} stat={stat} />
      ))}
    </div>
  );
}
