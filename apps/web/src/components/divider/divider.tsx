import type { HTMLAttributes, ReactNode, Ref } from 'react';
import { cn } from '../../lib/utils';

export type DividerVariant = 'single' | 'double' | 'fill';
export type DividerAlign = 'start' | 'center' | 'end';

export interface DividerProps extends Omit<HTMLAttributes<HTMLDivElement>, 'children'> {
  /** Single hairline, two framing hairlines, or a soft filled strip. */
  variant?: DividerVariant;
  /** Positions the divider content while keeping the remaining line flexible. */
  align?: DividerAlign;
  /** Text, a button, or any compact control placed in the divider. */
  children?: ReactNode;
  /** Extra classes for the content wrapper. */
  contentClassName?: string;
  ref?: Ref<HTMLDivElement>;
}

const ALIGN_STYLES: Record<DividerAlign, string> = {
  start: 'justify-start',
  center: 'justify-center',
  end: 'justify-end',
};

const WITH_CONTENT_STYLES: Record<DividerVariant, string> = {
  single: 'flex items-center gap-3',
  double: 'flex items-center border-y border-[#e4e7eb] py-2',
  fill: 'flex items-center rounded-lg bg-[#f1f5f9] px-3.5 py-2',
};

const EMPTY_STYLES: Record<DividerVariant, string> = {
  single: 'h-px bg-[#e4e7eb]',
  double: 'h-2 border-y border-[#e4e7eb]',
  fill: 'h-2 rounded-full bg-[#f1f5f9]',
};

/**
 * Horizontal content divider with three BoardUI surface treatments:
 * `single`, `double`, and `fill`.
 */
export function Divider({
  variant = 'single',
  align = 'center',
  children,
  contentClassName,
  className,
  ref,
  ...props
}: DividerProps) {
  const hasContent = children !== undefined && children !== null;

  if (!hasContent) {
    return (
      <div
        ref={ref}
        role="separator"
        aria-orientation="horizontal"
        data-variant={variant}
        className={cn('w-full', EMPTY_STYLES[variant], className)}
        {...props}
      />
    );
  }

  const showLeadingLine = variant === 'single' && align !== 'start';
  const showTrailingLine = variant === 'single' && align !== 'end';

  return (
    <div
      ref={ref}
      data-variant={variant}
      data-align={align}
      className={cn('w-full', WITH_CONTENT_STYLES[variant], ALIGN_STYLES[align], className)}
      {...props}
    >
      {showLeadingLine ? <span aria-hidden className="h-px min-w-0 flex-1 bg-[#e4e7eb]" /> : null}
      <div className={cn('shrink-0 text-[11px] font-semibold uppercase tracking-[0.04em] text-[#64748b]', contentClassName)}>
        {children}
      </div>
      {showTrailingLine ? <span aria-hidden className="h-px min-w-0 flex-1 bg-[#e4e7eb]" /> : null}
    </div>
  );
}
