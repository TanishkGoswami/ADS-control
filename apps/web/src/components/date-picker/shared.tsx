import {
  Button,
  CalendarCell,
  CalendarGrid,
  CalendarGridBody,
  CalendarGridHeader,
  CalendarHeaderCell,
  Heading,
} from 'react-aria-components';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { cn } from '../../lib/utils';

export interface MonthPanelProps {
  offset?: number;
  showPrev?: boolean;
  showNext?: boolean;
  showToday?: boolean;
  fullWidth?: boolean;
}

/**
 * BoardUI-style month panel for React Aria Calendar and RangeCalendar.
 */
export function MonthPanel({
  offset = 0,
  showPrev = false,
  showNext = false,
  showToday = true,
  fullWidth = false,
}: MonthPanelProps) {
  return (
    <div
      className={cn(
        'rounded-xl border border-[#e4e7eb] bg-white p-4 shadow-[0_1px_2px_rgba(16,24,40,0.04)] select-none',
        fullWidth ? 'w-full flex-1 min-w-[280px]' : 'w-[300px]',
      )}
    >
      <header className="mb-3 flex items-center justify-between gap-2 px-1">
        <div className="flex w-7 items-center justify-start">
          {showPrev && (
            <Button
              slot="previous"
              className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[#64748b] transition-colors hover:bg-[#f1f5f9] hover:text-[#0f172a] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0064e0]/30"
            >
              <ChevronLeft className="h-4 w-4" />
            </Button>
          )}
        </div>

        <Heading
          className="text-[13px] font-semibold tracking-[-0.01em] text-[#0f172a]"
          aria-live="polite"
        />

        <div className="flex w-7 items-center justify-end">
          {showNext && (
            <Button
              slot="next"
              className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[#64748b] transition-colors hover:bg-[#f1f5f9] hover:text-[#0f172a] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0064e0]/30"
            >
              <ChevronRight className="h-4 w-4" />
            </Button>
          )}
        </div>
      </header>

      <CalendarGrid offset={{ months: offset }} className={cn('w-full border-separate border-spacing-y-1', fullWidth && 'table-fixed')}>
        <CalendarGridHeader>
          {(day) => (
            <CalendarHeaderCell className="pb-1.5 text-center text-[11px] font-medium text-[#64748b]">
              {day.slice(0, 2)}
            </CalendarHeaderCell>
          )}
        </CalendarGridHeader>
        <CalendarGridBody>
          {(date) => (
            <CalendarCell
              date={date}
              className={({
                isSelected,
                isSelectionStart,
                isSelectionEnd,
                isDisabled,
                isUnavailable,
                isOutsideMonth,
                isToday,
                isFocusVisible,
                isHovered,
              }) => {
                const isRangeMiddle = isSelected && !isSelectionStart && !isSelectionEnd;
                const isCap = isSelectionStart || isSelectionEnd || (isSelected && !isRangeMiddle);

                return cn(
                  'relative mx-auto flex h-8 w-full items-center justify-center text-[12px] font-medium tabular-nums outline-none transition-colors',
                  // Outside month & disabled
                  isOutsideMonth && 'pointer-events-none opacity-0',
                  !isOutsideMonth && isDisabled && 'cursor-not-allowed text-[#cbd5e1]',
                  !isOutsideMonth && isUnavailable && 'cursor-not-allowed text-[#94a3b8] line-through',
                  // Default interactive
                  !isOutsideMonth && !isDisabled && !isUnavailable && !isSelected && 'cursor-pointer rounded-lg text-[#0f172a]',
                  !isOutsideMonth && !isDisabled && !isUnavailable && !isSelected && isHovered && 'bg-[#f1f5f9]',
                  // Range middle band
                  !isOutsideMonth && isRangeMiddle && 'cursor-pointer rounded-none bg-[#e0eeff] text-[#0f172a]',
                  // Range start / end / single selected
                  !isOutsideMonth && isCap && 'cursor-pointer rounded-lg bg-[#60a5fa] font-semibold text-white shadow-[0_1px_2px_rgba(37,99,235,0.22)]',
                  !isOutsideMonth && isSelectionStart && !isSelectionEnd && 'rounded-r-none',
                  !isOutsideMonth && isSelectionEnd && !isSelectionStart && 'rounded-l-none',
                  // Keyboard focus ring
                  isFocusVisible && 'ring-2 ring-[#0064e0]/40 ring-offset-1',
                  // Today dot helper class
                  showToday && isToday && !isCap && 'font-semibold text-[#0064e0]',
                );
              }}
            >
              {({ formattedDate, isToday, isSelectionStart, isSelectionEnd, isSelected, isOutsideMonth }) => {
                const isRangeMiddle = isSelected && !isSelectionStart && !isSelectionEnd;
                const isCap = isSelectionStart || isSelectionEnd || (isSelected && !isRangeMiddle);
                return (
                  <>
                    <span>{formattedDate}</span>
                    {showToday && isToday && !isOutsideMonth && (
                      <span
                        className={cn(
                          'absolute bottom-1 left-1/2 h-1 w-1 -translate-x-1/2 rounded-full',
                          isCap ? 'bg-white' : 'bg-[#0064e0]',
                        )}
                      />
                    )}
                  </>
                );
              }}
            </CalendarCell>
          )}
        </CalendarGridBody>
      </CalendarGrid>
    </div>
  );
}
