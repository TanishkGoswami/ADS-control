import type { HTMLAttributes, Ref } from 'react';
import { cn } from '../../lib/utils';

export type ChipVariant = 'bold' | 'subtle' | 'caption';
export type ChipColor =
  | 'orange'
  | 'lime'
  | 'rose'
  | 'yellow'
  | 'cyan'
  | 'blue'
  | 'purple'
  | 'neutral'
  | 'gray'
  | 'soft';

/**
 * Background and text pair per BoardUI color recipe (mapped to standard Tailwind tokens).
 */
export const CHIP_COLORS: Record<ChipColor, string> = {
  orange: 'bg-orange-100 text-orange-800',
  lime: 'bg-emerald-100 text-emerald-800',
  rose: 'bg-rose-100 text-rose-800',
  yellow: 'bg-amber-100 text-amber-800',
  cyan: 'bg-cyan-100 text-cyan-800',
  blue: 'bg-blue-100 text-blue-800',
  purple: 'bg-purple-100 text-purple-700',
  neutral: 'bg-slate-200/80 text-slate-600',
  gray: 'bg-slate-100 text-slate-800',
  soft: 'bg-slate-100 text-slate-600',
};

const VARIANT_STYLES: Record<ChipVariant, string> = {
  bold: 'py-0.5 text-[11px] font-semibold leading-4',
  subtle: 'py-1 text-[11px] font-medium leading-4',
  caption: 'py-1 text-[10px] font-medium leading-3 tracking-[0.02em]',
};

export interface ChipProps extends HTMLAttributes<HTMLSpanElement> {
  variant?: ChipVariant;
  color?: ChipColor;
  ref?: Ref<HTMLSpanElement>;
}

export function Chip({
  variant = 'bold',
  color = 'neutral',
  className,
  ref,
  ...props
}: ChipProps) {
  return (
    <span
      ref={ref}
      className={cn(
        'inline-flex items-center justify-center gap-1 rounded-md px-1.5 whitespace-nowrap transition-[padding,font-size] duration-200',
        VARIANT_STYLES[variant],
        CHIP_COLORS[color],
        className,
      )}
      {...props}
    />
  );
}

const DOT_COLORS: Record<ChipColor, string> = {
  orange: 'bg-orange-500',
  lime: 'bg-emerald-500',
  rose: 'bg-rose-500',
  yellow: 'bg-amber-500',
  cyan: 'bg-cyan-500',
  blue: 'bg-blue-500',
  purple: 'bg-purple-500',
  neutral: 'bg-slate-400',
  gray: 'bg-slate-600',
  soft: 'bg-slate-400',
};

export interface StatusDotProps extends HTMLAttributes<HTMLSpanElement> {
  color?: ChipColor;
}

export function StatusDot({ color = 'neutral', className, ...props }: StatusDotProps) {
  return (
    <span
      aria-hidden="true"
      className={cn('inline-block h-1.5 w-1.5 shrink-0 rounded-full', DOT_COLORS[color], className)}
      {...props}
    />
  );
}
