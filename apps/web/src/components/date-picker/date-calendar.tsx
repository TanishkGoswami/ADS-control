import { useEffect, useMemo, useState } from 'react';
import {
  Button,
  Calendar as AriaCalendar,
  Dialog,
  DialogTrigger,
  Popover,
  RangeCalendar as AriaRangeCalendar,
} from 'react-aria-components';
import type {
  CalendarProps as AriaCalendarProps,
  DateRange,
  DateValue,
  RangeCalendarProps as AriaRangeCalendarProps,
} from 'react-aria-components';
import { CalendarDate, getLocalTimeZone, parseDate, today } from '@internationalized/date';
import { Calendar as CalendarIcon, X } from 'lucide-react';
import { MonthPanel } from './shared';
import { cn } from '../../lib/utils';

export interface DateCalendarProps<T extends DateValue>
  extends Omit<AriaCalendarProps<T>, 'className' | 'children' | 'visibleDuration'> {
  showToday?: boolean;
  fullWidth?: boolean;
  className?: string;
}

export function DateCalendar<T extends DateValue>({
  showToday = true,
  fullWidth = false,
  className,
  ...props
}: DateCalendarProps<T>) {
  return (
    <AriaCalendar
      {...props}
      className={cn(fullWidth ? 'flex w-full outline-none' : 'inline-flex outline-none', className)}
    >
      <MonthPanel offset={0} showPrev showNext showToday={showToday} fullWidth={fullWidth} />
    </AriaCalendar>
  );
}

export interface DateRangeCalendarProps<T extends DateValue>
  extends Omit<AriaRangeCalendarProps<T>, 'className' | 'children' | 'visibleDuration'> {
  visibleMonths?: 1 | 2;
  showToday?: boolean;
  fullWidth?: boolean;
  className?: string;
}

export function DateRangeCalendar<T extends DateValue>({
  visibleMonths = 2,
  showToday = true,
  fullWidth = false,
  className,
  ...props
}: DateRangeCalendarProps<T>) {
  return (
    <AriaRangeCalendar
      {...props}
      visibleDuration={{ months: visibleMonths }}
      className={cn(fullWidth ? 'flex w-full outline-none' : 'inline-flex outline-none', className)}
    >
      <div className={cn('flex flex-wrap justify-center gap-2', fullWidth && 'w-full')}>
        {visibleMonths === 2 ? (
          <>
            <MonthPanel offset={0} showPrev showToday={showToday} fullWidth={fullWidth} />
            <MonthPanel offset={1} showNext showToday={showToday} fullWidth={fullWidth} />
          </>
        ) : (
          <MonthPanel offset={0} showPrev showNext showToday={showToday} fullWidth={fullWidth} />
        )}
      </div>
    </AriaRangeCalendar>
  );
}

function safeParseDate(value?: string): CalendarDate | null {
  if (!value) return null;
  try {
    return parseDate(value.slice(0, 10));
  } catch {
    return null;
  }
}

function formatShortDate(value: string) {
  const parsed = safeParseDate(value);
  if (!parsed) return value;
  const d = new Date(parsed.year, parsed.month - 1, parsed.day);
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

function formatChipDate(date: CalendarDate) {
  return `${String(date.day).padStart(2, '0')}/${String(date.month).padStart(2, '0')}/${date.year}`;
}

function parseChipDate(text: string): CalendarDate | null {
  const match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text.trim());
  if (!match) return null;
  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  try {
    return new CalendarDate(year, month, day);
  } catch {
    return null;
  }
}

function DateChipInput({
  date,
  label,
  onCommit,
}: {
  date: CalendarDate | null;
  label: string;
  onCommit: (date: CalendarDate) => void;
}) {
  const formatted = date ? formatChipDate(date) : '';
  const [text, setText] = useState(formatted);

  useEffect(() => {
    setText(formatted);
  }, [formatted]);

  const commit = () => {
    const parsed = parseChipDate(text);
    if (parsed) onCommit(parsed);
    else setText(formatted);
  };

  return (
    <input
      type="text"
      inputMode="numeric"
      value={text}
      placeholder="DD/MM/YYYY"
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
        if (e.key === 'Escape') setText(formatted);
      }}
      aria-label={label}
      className="h-8 w-[106px] rounded-lg border border-[#cfd6de] bg-white px-2.5 text-[12px] font-medium tabular-nums text-[#0f172a] placeholder:text-[#94a3b8] outline-none transition-colors focus:border-[#0064e0] focus:ring-2 focus:ring-[#0064e0]/15"
    />
  );
}

type Preset = {
  id: string;
  label: string;
  range: () => { start: CalendarDate; end: CalendarDate } | null;
};

function buildPresets(): Preset[] {
  const tz = getLocalTimeZone();
  return [
    { id: 'today', label: 'Today', range: () => { const d = today(tz); return { start: d, end: d }; } },
    { id: 'yesterday', label: 'Yesterday', range: () => { const d = today(tz).subtract({ days: 1 }); return { start: d, end: d }; } },
    { id: 'last7', label: 'Last 7 days', range: () => { const end = today(tz); return { start: end.subtract({ days: 6 }), end }; } },
    { id: 'last30', label: 'Last 30 days', range: () => { const end = today(tz); return { start: end.subtract({ days: 29 }), end }; } },
    {
      id: 'thisMonth',
      label: 'This month',
      range: () => {
        const end = today(tz);
        return { start: new CalendarDate(end.year, end.month, 1), end };
      },
    },
    {
      id: 'lastMonth',
      label: 'Last month',
      range: () => {
        const now = today(tz);
        const firstThis = new CalendarDate(now.year, now.month, 1);
        const end = firstThis.subtract({ days: 1 });
        return { start: new CalendarDate(end.year, end.month, 1), end };
      },
    },
    {
      id: 'thisYear',
      label: 'This year',
      range: () => {
        const end = today(tz);
        return { start: new CalendarDate(end.year, 1, 1), end };
      },
    },
    { id: 'all', label: 'All time', range: () => null },
  ];
}

export interface DateRangePickerFieldProps {
  from: string;
  to: string;
  onChange: (from: string, to: string) => void;
  placeholder?: string;
  ariaLabel?: string;
  clearable?: boolean;
  visibleMonths?: 1 | 2;
  className?: string;
  placement?: 'bottom start' | 'bottom end' | 'bottom';
}

/**
 * Full BoardUI Date Range Picker:
 * - Quick-select preset sidebar (Today, Yesterday, Last 7 days, This month, etc.)
 * - Dual-month React Aria RangeCalendar
 * - Footer with editable DD/MM/YYYY range chips + Cancel / Apply
 */
export function DateRangePickerField({
  from,
  to,
  onChange,
  placeholder = 'Select date range',
  ariaLabel = 'Date range',
  clearable = true,
  visibleMonths = 2,
  className,
  placement = 'bottom end',
}: DateRangePickerFieldProps) {
  const [isOpen, setIsOpen] = useState(false);
  const presets = useMemo(() => buildPresets(), []);

  const committed = useMemo<DateRange | null>(() => {
    const start = safeParseDate(from);
    const end = safeParseDate(to);
    if (!start || !end) return null;
    return { start, end };
  }, [from, to]);

  const [draft, setDraft] = useState<DateRange | null>(committed);
  const [activePreset, setActivePreset] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setDraft(committed);
      setActivePreset(null);
    }
  }, [isOpen, committed]);

  const hasValue = Boolean(from || to);
  const displayText =
    from && to
      ? from === to
        ? formatShortDate(from)
        : `${formatShortDate(from)} – ${formatShortDate(to)}`
      : from
        ? `From ${formatShortDate(from)}`
        : to
          ? `Until ${formatShortDate(to)}`
          : placeholder;

  const canApply =
    (draft?.start && draft?.end) || (draft === null && hasValue);

  const handleApply = () => {
    if (draft?.start && draft?.end) {
      onChange(draft.start.toString(), draft.end.toString());
    } else if (draft === null) {
      onChange('', '');
    }
    setIsOpen(false);
  };

  return (
    <div className={cn('inline-flex items-center gap-1', className)}>
      <DialogTrigger isOpen={isOpen} onOpenChange={setIsOpen}>
        <Button
          aria-label={ariaLabel}
          className={cn(
            'inline-flex h-[34px] items-center gap-2 rounded-md border border-[#cfd6de] bg-white px-2.5 text-[12px] outline-none transition-colors hover:border-[#94a3b8] focus-visible:border-[#0064e0] focus-visible:ring-2 focus-visible:ring-[#0064e0]/15',
            hasValue ? 'font-medium text-[#0f172a]' : 'text-[#64748b]',
          )}
        >
          <CalendarIcon className="h-3.5 w-3.5 shrink-0 text-[#64748b]" />
          <span className="whitespace-nowrap tabular-nums">{displayText}</span>
        </Button>

        <Popover
          placement={placement}
          offset={6}
          className="z-[120] outline-none"
        >
          <Dialog
            aria-label={ariaLabel}
            className="rounded-2xl border border-[#e2e8f0] bg-[#f4f5f7] p-2.5 shadow-[0_16px_40px_rgba(15,23,42,0.16)] outline-none"
          >
            <div className="flex flex-col md:flex-row gap-2.5">
              {/* Quick-select presets sidebar */}
              <div className="flex md:flex-col gap-0.5 overflow-x-auto md:w-[132px] shrink-0 p-1">
                {presets.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => {
                      setDraft(preset.range());
                      setActivePreset(preset.id);
                    }}
                    className={cn(
                      'rounded-lg px-2.5 py-1.5 text-left text-[12px] font-medium whitespace-nowrap transition-colors',
                      activePreset === preset.id
                        ? 'bg-white text-[#0064e0] shadow-sm'
                        : 'text-[#334155] hover:bg-white/70 hover:text-[#0f172a]',
                    )}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>

              {/* Dual-month calendar + footer */}
              <div className="flex flex-col gap-2.5">
                <DateRangeCalendar
                  aria-label={ariaLabel}
                  visibleMonths={visibleMonths}
                  value={draft}
                  onChange={(next) => {
                    setDraft(next);
                    setActivePreset(null);
                  }}
                />

                {/* Footer: editable DD/MM/YYYY range + Cancel / Apply */}
                <div className="flex flex-wrap items-center justify-between gap-2 px-1 pt-0.5">
                  <div className="flex items-center gap-1.5">
                    <DateChipInput
                      date={draft?.start ? (draft.start as CalendarDate) : null}
                      label="Start date"
                      onCommit={(d) => {
                        const end = draft?.end ? (draft.end as CalendarDate) : d;
                        setDraft(d.compare(end) > 0 ? { start: end, end: d } : { start: d, end });
                        setActivePreset(null);
                      }}
                    />
                    <span className="text-xs text-[#64748b]">–</span>
                    <DateChipInput
                      date={draft?.end ? (draft.end as CalendarDate) : null}
                      label="End date"
                      onCommit={(d) => {
                        const start = draft?.start ? (draft.start as CalendarDate) : d;
                        setDraft(d.compare(start) < 0 ? { start: d, end: start } : { start, end: d });
                        setActivePreset(null);
                      }}
                    />
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setIsOpen(false)}
                      className="inline-flex h-8 items-center rounded-lg border border-[#cfd6de] bg-white px-3 text-[12px] font-medium text-[#334155] transition-colors hover:bg-[#f8fafc]"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={!canApply}
                      onClick={handleApply}
                      className="inline-flex h-8 items-center rounded-lg bg-[#0f172a] px-3.5 text-[12px] font-semibold text-white transition-colors hover:bg-[#1e293b] disabled:cursor-not-allowed disabled:bg-[#cbd5e1] disabled:text-[#64748b]"
                    >
                      Apply
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </Dialog>
        </Popover>
      </DialogTrigger>

      {clearable && hasValue && (
        <button
          type="button"
          onClick={() => onChange('', '')}
          title="Clear date range"
          aria-label="Clear date range"
          className="inline-flex h-[34px] w-7 items-center justify-center rounded-md border border-[#cfd6de] bg-white text-[#64748b] transition-colors hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
}
