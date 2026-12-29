import { useId, useState } from 'react';
import { Area, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Chip } from '../badges/chip';
import { cn } from '../../lib/utils';

export type RevenuePoint = {
  label: string;
  current: number;
  previous: number;
};

const formatINRCompact = (value: number) => {
  if (value >= 100000) return `₹${(value / 100000).toFixed(1)}L`;
  if (value >= 1000) return `₹${Math.round(value / 1000)}k`;
  return `₹${Math.round(value)}`;
};

const formatINRFull = (value: number) =>
  new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(value);

function describeDelta(current: number, previous: number) {
  if (previous <= 0 && current <= 0) return { label: '0%', color: 'neutral' as const };
  if (previous <= 0) return { label: 'Live', color: 'lime' as const };
  const change = ((current - previous) / previous) * 100;
  const rounded = Math.round(change * 10) / 10;
  if (rounded === 0) return { label: '0%', color: 'neutral' as const };
  return {
    label: `${rounded > 0 ? '+' : ''}${rounded}%`,
    color: rounded > 0 ? ('lime' as const) : ('rose' as const),
  };
}

function ActiveDot({ cx: x, cy: y }: { cx?: number; cy?: number }) {
  if (x === undefined || y === undefined) return null;
  return (
    <g>
      <circle cx={x} cy={y} r={7} fill="#0064e0" opacity={0.22} />
      <circle cx={x} cy={y} r={4} fill="#0064e0" stroke="#f4f6f8" strokeWidth={2} />
    </g>
  );
}

export interface RevenueChartCardProps {
  data: RevenuePoint[];
  title?: string;
  currentLabel?: string;
  previousLabel?: string;
  comparisonSuffix?: string;
  className?: string;
}

/**
 * BoardUI-style RevenueChartCard built on Recharts.
 * Current series is a filled blue area + solid line; comparison series is dashed behind it.
 * Hovering any point swaps the headline figure and delta chip live.
 */
export function RevenueChartCard({
  data,
  title = 'Balance overview',
  currentLabel = 'Available',
  previousLabel = 'Allocated',
  comparisonSuffix = 'allocated',
  className,
}: RevenueChartCardProps) {
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const gradientId = useId();

  const totalCurrent = data.reduce((sum, p) => sum + p.current, 0);
  const totalPrevious = data.reduce((sum, p) => sum + p.previous, 0);
  const hovering = activeIndex !== null && activeIndex >= 0 && activeIndex < data.length;
  const point = hovering ? data[activeIndex] : null;

  const headlineValue = point ? point.current : totalCurrent;
  const comparison = point ? point.previous : totalPrevious;
  const delta = describeDelta(headlineValue, comparison);
  const label = point ? point.label : title;
  const yMax = Math.max(100, ...data.map((d) => Math.max(d.current, d.previous)));

  return (
    <section
      className={cn(
        'flex h-[290px] min-w-0 flex-1 flex-col gap-4 rounded-2xl border border-[#e4e7eb] bg-[#f4f6f8] px-4 pt-4 pb-3',
        className,
      )}
    >
      <div className="flex w-full flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 flex-col gap-0.5">
          <p className="w-full text-[12px] font-medium text-[#64748b] truncate">{label}</p>
          <div className="flex w-full items-center gap-2">
            <p className="text-[22px] font-bold leading-7 tracking-[-0.02em] whitespace-nowrap text-[#0f172a] tabular-nums">
              {formatINRFull(headlineValue)}
            </p>
            <Chip variant="bold" color={delta.color}>
              {delta.label}
            </Chip>
          </div>
          <p className="text-[11.5px] font-medium text-[#64748b] tabular-nums">
            {formatINRFull(comparison)} {comparisonSuffix}
          </p>
        </div>

        <dl className="flex shrink-0 items-center gap-4 text-[11.5px] font-medium text-[#64748b]">
          <div className="flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-[#0064e0]" aria-hidden />
            <dt>{currentLabel}</dt>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-[#94a3b8]" aria-hidden />
            <dt>{previousLabel}</dt>
          </div>
        </dl>
      </div>

      <div className="min-h-0 w-full flex-1">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart
            data={data}
            margin={{ top: 6, right: 8, bottom: 0, left: 0 }}
            onMouseMove={(state) => {
              const index = Number(state?.activeTooltipIndex);
              if (state?.isTooltipActive && Number.isFinite(index)) setActiveIndex(index);
            }}
            onMouseLeave={() => setActiveIndex(null)}
          >
            <defs>
              <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#0064e0" stopOpacity={0.22} />
                <stop offset="100%" stopColor="#0064e0" stopOpacity={0} />
              </linearGradient>
            </defs>
            <YAxis
              width={52}
              domain={[0, yMax * 1.15]}
              tickCount={4}
              tickFormatter={formatINRCompact}
              tickLine={false}
              axisLine={false}
              tick={{ fontSize: 11, fill: '#94a3b8' }}
            />
            <XAxis
              dataKey="label"
              tickLine={false}
              axisLine={false}
              tickMargin={10}
              interval="preserveStartEnd"
              tick={{ fontSize: 11, fill: '#64748b' }}
            />
            <Tooltip
              content={() => null}
              cursor={{ stroke: '#cbd5e1', strokeWidth: 1, strokeDasharray: '4 4' }}
            />
            <Line
              type="monotone"
              dataKey="previous"
              stroke="#94a3b8"
              strokeWidth={1.75}
              strokeDasharray="5 5"
              dot={false}
              activeDot={false}
              isAnimationActive
              animationDuration={400}
            />
            <Area
              type="monotone"
              dataKey="current"
              stroke="none"
              fill={`url(#${gradientId})`}
              isAnimationActive
              animationDuration={400}
            />
            <Line
              type="monotone"
              dataKey="current"
              stroke="#0064e0"
              strokeWidth={2.25}
              dot={false}
              activeDot={<ActiveDot />}
              isAnimationActive
              animationDuration={400}
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </section>
  );
}
