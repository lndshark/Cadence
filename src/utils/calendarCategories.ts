import { CalendarEvent } from '../types/ledger';

export interface CalendarCategoryStyle {
  name: string;
  dot: string;
  bar: string;
  text: string;
  softBg: string;
  softBorder: string;
}

export const CALENDAR_CATEGORIES: CalendarCategoryStyle[] = [
  {
    name: 'Rehearsal',
    dot: 'bg-indigo-500',
    bar: 'border-l-indigo-500',
    text: 'text-indigo-700',
    softBg: 'bg-indigo-50/80',
    softBorder: 'border-indigo-200/80',
  },
  {
    name: 'Performance / Concert',
    dot: 'bg-violet-500',
    bar: 'border-l-violet-500',
    text: 'text-violet-700',
    softBg: 'bg-violet-50/80',
    softBorder: 'border-violet-200/80',
  },
  {
    name: 'Competition',
    dot: 'bg-amber-500',
    bar: 'border-l-amber-500',
    text: 'text-amber-700',
    softBg: 'bg-amber-50/80',
    softBorder: 'border-amber-200/80',
  },
  {
    name: 'Fundraiser',
    dot: 'bg-emerald-500',
    bar: 'border-l-emerald-500',
    text: 'text-emerald-700',
    softBg: 'bg-emerald-50/80',
    softBorder: 'border-emerald-200/80',
  },
  {
    name: 'Meeting',
    dot: 'bg-sky-500',
    bar: 'border-l-sky-500',
    text: 'text-sky-700',
    softBg: 'bg-sky-50/80',
    softBorder: 'border-sky-200/80',
  },
  {
    name: 'Travel / Trip',
    dot: 'bg-cyan-500',
    bar: 'border-l-cyan-500',
    text: 'text-cyan-700',
    softBg: 'bg-cyan-50/80',
    softBorder: 'border-cyan-200/80',
  },
  {
    name: 'Deadline',
    dot: 'bg-rose-500',
    bar: 'border-l-rose-500',
    text: 'text-rose-700',
    softBg: 'bg-rose-50/80',
    softBorder: 'border-rose-200/80',
  },
  {
    name: 'General',
    dot: 'bg-slate-500',
    bar: 'border-l-slate-500',
    text: 'text-slate-700',
    softBg: 'bg-slate-100/80',
    softBorder: 'border-slate-200',
  },
];

export function getCategoryStyle(category?: string | null): CalendarCategoryStyle {
  const normalized = (category || 'General').trim().toLowerCase();
  const found = CALENDAR_CATEGORIES.find(c => c.name.toLowerCase() === normalized);
  return found || CALENDAR_CATEGORIES[CALENDAR_CATEGORIES.length - 1];
}

export function formatLocalDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function parseLocalDateStr(dateStr: string): Date {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1, 0, 0, 0, 0);
}

/**
 * Returns local start/end timestamps (ms) for an event, accurately handling
 * both all-day local date boundaries and timed ISO timestamps.
 */
export function getEventLocalBounds(ev: CalendarEvent): { startMs: number; endMs: number } {
  if (ev.isAllDay) {
    const startKey = ev.startDateStr || ev.start.slice(0, 10);
    const endKey = ev.endDateStr || startKey;
    const startDate = parseLocalDateStr(startKey);
    const endDate = parseLocalDateStr(endKey);
    endDate.setHours(23, 59, 59, 999);
    return { startMs: startDate.getTime(), endMs: endDate.getTime() };
  }
  const s = new Date(ev.start).getTime();
  const e = new Date(ev.end).getTime();
  return {
    startMs: Number.isNaN(s) ? 0 : s,
    endMs: Number.isNaN(e) ? s : e,
  };
}

/**
 * Filters events occurring within the next 7 days (from now through now + 7 days),
 * including ongoing events or all-day events happening today, sorted chronologically
 * and capped at `limit` (default 3).
 */
export function getUpcomingEventsNext7Days(
  events: CalendarEvent[],
  limit = 3,
  referenceDate: Date = new Date()
): CalendarEvent[] {
  const nowMs = referenceDate.getTime();
  const windowEndMs = nowMs + 7 * 24 * 60 * 60 * 1000;

  return events
    .filter(ev => {
      const { startMs, endMs } = getEventLocalBounds(ev);
      // Event has not finished yet AND starts before the 7-day horizon
      return endMs >= nowMs && startMs <= windowEndMs;
    })
    .sort((a, b) => getEventLocalBounds(a).startMs - getEventLocalBounds(b).startMs)
    .slice(0, limit);
}

export function formatEventTimeRange(ev: CalendarEvent): string {
  if (ev.isAllDay) {
    const startKey = ev.startDateStr || ev.start.slice(0, 10);
    const endKey = ev.endDateStr || startKey;
    if (endKey > startKey) {
      const endD = parseLocalDateStr(endKey);
      return `All Day (through ${endD.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })})`;
    }
    return 'All Day';
  }
  const start = new Date(ev.start);
  const end = new Date(ev.end);
  const startTime = start.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  const endTime = end.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  if (startTime === endTime) return startTime;
  return `${startTime} – ${endTime}`;
}

export function formatEventDateRange(ev: CalendarEvent): string {
  if (ev.isAllDay) {
    const startKey = ev.startDateStr || ev.start.slice(0, 10);
    const endKey = ev.endDateStr || startKey;
    const startD = parseLocalDateStr(startKey);
    const startLabel = startD.toLocaleDateString('en-US', {
      weekday: 'long',
      month: 'long',
      day: 'numeric',
      year: 'numeric',
    });
    if (endKey > startKey) {
      const endD = parseLocalDateStr(endKey);
      const endLabel = endD.toLocaleDateString('en-US', {
        weekday: 'short',
        month: 'long',
        day: 'numeric',
        year: 'numeric',
      });
      return `${startLabel} – ${endLabel}`;
    }
    return startLabel;
  }

  const start = new Date(ev.start);
  const end = new Date(ev.end);
  const sameDay = formatLocalDateKey(start) === formatLocalDateKey(end);
  const startStr = start.toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });
  if (sameDay) return startStr;
  const endStr = end.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
  return `${startStr} – ${endStr}`;
}

export function getDisplayLocation(ev: CalendarEvent): {
  primary: string;
  secondary: string | null;
  combined: string;
} {
  const name = (ev.location || '').trim();
  const addr = (ev.locationAddress || '').trim();
  if (name && addr) {
    if (addr.toLowerCase().includes(name.toLowerCase())) {
      return { primary: addr, secondary: null, combined: addr };
    }
    return { primary: name, secondary: addr, combined: `${name}, ${addr}` };
  }
  const single = name || addr;
  return { primary: single, secondary: null, combined: single };
}

function addOneDayToDateStr(dateStr: string): string {
  const d = parseLocalDateStr(dateStr);
  d.setDate(d.getDate() + 1);
  return formatLocalDateKey(d);
}

export function getGoogleCalendarQuickAddUrl(ev: CalendarEvent): string {
  const fmtUtc = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  let datesParam: string;
  if (ev.isAllDay) {
    const startKey = ev.startDateStr || ev.start.slice(0, 10);
    const endKeyExclusive = addOneDayToDateStr(ev.endDateStr || startKey);
    datesParam = `${startKey.replace(/-/g, '')}/${endKeyExclusive.replace(/-/g, '')}`;
  } else {
    datesParam = `${fmtUtc(new Date(ev.start))}/${fmtUtc(new Date(ev.end))}`;
  }
  const { combined } = getDisplayLocation(ev);
  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: ev.title,
    dates: datesParam,
    details: ev.description || '',
    location: combined,
  });
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

export function getOutlookQuickAddUrl(ev: CalendarEvent): string {
  const { combined } = getDisplayLocation(ev);
  const params = new URLSearchParams({
    path: '/calendar/action/compose',
    rru: 'addevent',
    subject: ev.title,
    body: ev.description || '',
    location: combined,
    allday: ev.isAllDay ? 'true' : 'false',
  });
  if (ev.isAllDay) {
    const startKey = ev.startDateStr || ev.start.slice(0, 10);
    const endKeyExclusive = addOneDayToDateStr(ev.endDateStr || startKey);
    params.set('startdt', startKey);
    params.set('enddt', endKeyExclusive);
  } else {
    params.set('startdt', new Date(ev.start).toISOString());
    params.set('enddt', new Date(ev.end).toISOString());
  }
  return `https://outlook.office.com/calendar/0/deeplink/compose?${params.toString()}`;
}
