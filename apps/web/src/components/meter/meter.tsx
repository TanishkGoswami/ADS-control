import { useEffect, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from 'react';
import { Meter as AriaMeter } from 'react-aria-components';
import type { MeterProps as AriaMeterProps } from 'react-aria-components';
import { cn } from '../../lib/utils';

export type MeterTone = 'accent' | 'success' | 'warning' | 'error';
export type MeterVariant = 'bar' | 'dashes';
export type MeterSize = 'sm' | 'md' | 'lg';

const TONE_CLASSES: Record<MeterTone, string> = {
  accent: 'text-[#0064e0]',
  success: 'text-emerald-600',
  warning: 'text-amber-500',
  error: 'text-rose-600',
};

const BAR_HEIGHTS: Record<MeterSize, string> = {
  sm: 'h-1',
  md: 'h-1.5',
  lg: 'h-2',
};

const DASH = 4;
const DASH_GAP = 4;
const DASH_HEIGHTS: Record<MeterSize, number> = { sm: 12, md: 16, lg: 20 };
const POINTER_AWAY = '-9999';
const REACH = 'max(0, 1 - max(var(--pointer) - var(--dash), var(--dash) - var(--pointer)) / 44)';
const RISE = `1 calc(1 + 0.5 * ${REACH} * ${REACH})`;

function DashTrack({
  percentage,
  size,
  onHoverLevelChange,
  className,
}: {
  percentage: number;
  size: MeterSize;
  onHoverLevelChange?: (level: number | null) => void;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const rising = useRef(false);
  const hovered = useRef<number | null>(null);
  const [width, setWidth] = useState<number | null>(null);

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const level = Math.min(100, Math.max(0, percentage));
  const height = DASH_HEIGHTS[size];
  const count = width === null ? 0 : Math.max(1, Math.floor((width + DASH_GAP) / (DASH + DASH_GAP)));
  const pitch = width !== null && count > 1 ? (width - DASH) / (count - 1) : 0;
  const lit =
    level <= 0
      ? 0
      : level >= 100
        ? count
        : Math.min(count - 1, Math.max(1, Math.round((level / 100) * count)));

  const levelAt = (index: number) =>
    index < lit
      ? ((index + 1) / lit) * level
      : level + ((index - lit + 1) / Math.max(1, count - lit)) * (100 - level);

  const report = (index: number | null) => {
    if (index === hovered.current) return;
    hovered.current = index;
    onHoverLevelChange?.(index === null ? null : levelAt(index));
  };

  const follow = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const x = event.clientX - box.left;
    if (rising.current) event.currentTarget.style.setProperty('--pointer', x.toFixed(1));
    if (count > 0) report(pitch > 0 ? Math.min(count - 1, Math.max(0, Math.round((x - DASH / 2) / pitch))) : 0);
  };

  const enter = (event: PointerEvent<HTMLDivElement>) => {
    rising.current = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    follow(event);
  };

  const leave = (event: PointerEvent<HTMLDivElement>) => {
    event.currentTarget.style.setProperty('--pointer', POINTER_AWAY);
    report(null);
  };

  return (
    <div
      ref={ref}
      aria-hidden
      className={cn('relative w-full before:absolute before:inset-x-0 before:-inset-y-2', className)}
      style={{ height, '--pointer': POINTER_AWAY } as CSSProperties}
      onPointerEnter={enter}
      onPointerMove={follow}
      onPointerLeave={leave}
      onPointerCancel={leave}
    >
      {width !== null &&
        Array.from({ length: count }, (_, index) => {
          const left = Math.round(index * pitch);
          return (
            <span
              key={index}
              className={cn(
                'absolute bottom-0 origin-bottom rounded-full transition-[scale,background-color] duration-200 ease-out',
                index < lit ? 'bg-current' : 'bg-[#e2e8f0]',
              )}
              style={{ left, width: DASH, height, scale: RISE, '--dash': left + DASH / 2 } as CSSProperties}
            />
          );
        })}
    </div>
  );
}

export interface MeterProps extends Omit<AriaMeterProps, 'children' | 'className'> {
  label?: ReactNode;
  showValueLabel?: boolean;
  description?: ReactNode;
  tone?: MeterTone;
  variant?: MeterVariant;
  size?: MeterSize;
  onHoverValueChange?: (value: number | null) => void;
  className?: string;
}

/**
 * BoardUI-style Meter built on React Aria (`role="meter"`).
 * Supports both continuous `bar` and interactive hover-wave `dashes` variants.
 */
export function Meter({
  label,
  showValueLabel,
  description,
  tone = 'accent',
  variant = 'bar',
  size = 'md',
  onHoverValueChange,
  className,
  ...props
}: MeterProps) {
  const showValue = showValueLabel ?? label != null;
  const { minValue = 0, maxValue = 100 } = props;

  return (
    <AriaMeter {...props} className={cn('flex w-full flex-col gap-1.5', className)}>
      {({ percentage, valueText }) => (
        <>
          {label != null || showValue ? (
            <div className="flex items-baseline justify-between gap-3">
              {label != null ? (
                <span className="min-w-0 truncate text-[11px] font-semibold text-[#334155]">{label}</span>
              ) : (
                <span />
              )}
              {showValue ? (
                <span className="shrink-0 text-[11px] font-medium tabular-nums text-[#64748b]">{valueText}</span>
              ) : null}
            </div>
          ) : null}

          {variant === 'dashes' ? (
            <DashTrack
              percentage={percentage}
              size={size}
              className={TONE_CLASSES[tone]}
              onHoverLevelChange={
                onHoverValueChange &&
                ((level) => onHoverValueChange(level === null ? null : minValue + (level / 100) * (maxValue - minValue)))
              }
            />
          ) : (
            <div className={cn('w-full overflow-hidden rounded-full bg-[#e2e8f0]', BAR_HEIGHTS[size], TONE_CLASSES[tone])}>
              <div
                className="h-full rounded-full bg-current transition-[width] duration-300 ease-out"
                style={{ width: `${Math.min(100, Math.max(0, percentage))}%` }}
              />
            </div>
          )}

          {description ? <span className="text-[10.5px] font-medium text-[#64748b]">{description}</span> : null}
        </>
      )}
    </AriaMeter>
  );
}
