import { ArrowLeft, ArrowRight } from 'lucide-react';
import { cn } from '../../lib/utils';

export interface PaginationProps {
  page: number;
  totalPages: number;
  onChange: (page: number) => void;
  /** Page numbers shown on each side of the current page. Default 1. */
  siblingCount?: number;
  className?: string;
}

const DOTS = 'dots' as const;

function range(start: number, end: number): number[] {
  return Array.from({ length: end - start + 1 }, (_, i) => start + i);
}

function paginationRange(current: number, total: number, sibling: number): (number | typeof DOTS)[] {
  const totalPageNumbers = sibling * 2 + 5;
  if (totalPageNumbers >= total) return range(1, total);

  const leftSibling = Math.max(current - sibling, 1);
  const rightSibling = Math.min(current + sibling, total);
  const showLeftDots = leftSibling > 2;
  const showRightDots = rightSibling < total - 2;

  if (!showLeftDots && showRightDots) {
    return [...range(1, 3 + 2 * sibling), DOTS, total];
  }
  if (showLeftDots && !showRightDots) {
    return [1, DOTS, ...range(total - (2 + 2 * sibling), total)];
  }
  return [1, DOTS, ...range(leftSibling, rightSibling), DOTS, total];
}

const cellClass =
  'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[12px] font-medium tabular-nums transition-[background-color,box-shadow,color] duration-150';

const navBtnClass =
  'inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#d9e0e8] bg-white px-2.5 text-[12px] font-medium text-[#334155] transition-colors hover:bg-[#f8fafc] hover:border-[#cbd5e1] disabled:cursor-not-allowed disabled:opacity-45';

/**
 * BoardUI-style controlled Pagination with Previous/Next buttons and 32px page number cells.
 */
export function Pagination({
  page,
  totalPages,
  onChange,
  siblingCount = 1,
  className,
}: PaginationProps) {
  if (totalPages <= 1) return null;
  const pages = paginationRange(page, totalPages, siblingCount);

  return (
    <nav
      aria-label="Pagination"
      className={cn('flex items-center justify-between gap-2', className)}
    >
      <button
        type="button"
        disabled={page <= 1}
        onClick={() => onChange(page - 1)}
        className={navBtnClass}
      >
        <ArrowLeft className="h-3.5 w-3.5" aria-hidden />
        <span>Previous</span>
      </button>

      <ul className="flex items-center gap-0.5">
        {pages.map((item, i) =>
          item === DOTS ? (
            <li key={`dots-${i}`} aria-hidden className={cn(cellClass, 'text-[#94a3b8]')}>
              …
            </li>
          ) : (
            <li key={item}>
              <button
                type="button"
                aria-label={`Go to page ${item}`}
                aria-current={item === page ? 'page' : undefined}
                onClick={() => onChange(item)}
                className={cn(
                  cellClass,
                  'cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-offset-1 focus-visible:ring-[#0064e0]/30',
                  item === page
                    ? 'border border-[#d9e0e8] bg-white font-semibold text-[#0f172a] shadow-sm'
                    : 'text-[#64748b] hover:bg-[#f1f5f9] hover:text-[#0f172a]',
                )}
              >
                {item}
              </button>
            </li>
          ),
        )}
      </ul>

      <button
        type="button"
        disabled={page >= totalPages}
        onClick={() => onChange(page + 1)}
        className={navBtnClass}
      >
        <span>Next</span>
        <ArrowRight className="h-3.5 w-3.5" aria-hidden />
      </button>
    </nav>
  );
}
