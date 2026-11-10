import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  Clock,
  MapPin,
  RefreshCw,
  Search,
  ExternalLink,
  Download,
  Copy,
  Check,
  CalendarDays,
  List,
  Share2,
  X,
  AlertCircle,
} from 'lucide-react';
import { CalendarEvent, SiteSettings } from '../types/ledger';
import { apiFetchCalendarEvents, getCalendarExportUrl } from '../services/api';

interface CalendarViewProps {
  siteSettings: SiteSettings;
  onShowToast: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

export const CalendarView: React.FC<CalendarViewProps> = ({
  siteSettings,
  onShowToast,
}) => {
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [calendarTitle, setCalendarTitle] = useState<string>('Organization Calendar');
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const [calendarTimezone, setCalendarTimezone] = useState<string>('');
  const [isFreeBusy, setIsFreeBusy] = useState<boolean>(false);

  // View mode: 'month' or 'agenda'
  const [viewMode, setViewMode] = useState<'month' | 'agenda'>('month');

  // Currently viewed month (starts at current date)
  const [currentDate, setCurrentDate] = useState<Date>(() => new Date());

  // Search filter
  const [searchQuery, setSearchQuery] = useState<string>('');

  // Selected event for detail modal
  const [selectedEvent, setSelectedEvent] = useState<CalendarEvent | null>(null);

  // Subscribe modal
  const [showSubscribeModal, setShowSubscribeModal] = useState<boolean>(false);
  const [copiedFeed, setCopiedFeed] = useState<boolean>(false);

  const feedUrl = siteSettings.calendarFeedUrl?.trim() || '';
  const configuredName = siteSettings.calendarName?.trim() || 'Organization Calendar';

  const loadEvents = useCallback(async (forceRefresh = false) => {
    if (!feedUrl) {
      setError('No external calendar feed configured in Settings.');
      setLoading(false);
      return;
    }

    if (forceRefresh) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }
    setError(null);

    try {
      const data = await apiFetchCalendarEvents(forceRefresh);
      setEvents(data.events || []);
      setCalendarTitle(data.calendarName || configuredName);
      if (data.timezone) {
        setCalendarTimezone(data.timezone);
      }
      const freeBusyDetected =
        data.isFreeBusy ||
        (data.events &&
          data.events.length > 0 &&
          data.events.every(e => e.title.trim().toLowerCase() === 'busy'));
      setIsFreeBusy(Boolean(freeBusyDetected));

      if (forceRefresh) {
        onShowToast('Calendar refreshed with latest events', 'success');
      }
    } catch (err: any) {
      console.error('Failed to load calendar events:', err);
      setError(err.message || 'Unable to fetch external calendar events. Please check the feed URL.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [feedUrl, configuredName, onShowToast]);

  useEffect(() => {
    loadEvents();
  }, [loadEvents]);

  // Filter events by search
  const filteredEvents = useMemo(() => {
    if (!searchQuery.trim()) return events;
    const q = searchQuery.toLowerCase().trim();
    return events.filter(e =>
      e.title.toLowerCase().includes(q) ||
      (e.description && e.description.toLowerCase().includes(q)) ||
      (e.location && e.location.toLowerCase().includes(q))
    );
  }, [events, searchQuery]);

  // Calendar month calculation helpers
  const year = currentDate.getFullYear();
  const month = currentDate.getMonth(); // 0-indexed

  const monthName = useMemo(() => {
    return currentDate.toLocaleString('default', { month: 'long', year: 'numeric' });
  }, [currentDate]);

  const handlePrevMonth = () => {
    setCurrentDate(new Date(year, month - 1, 1));
  };

  const handleNextMonth = () => {
    setCurrentDate(new Date(year, month + 1, 1));
  };

  const handleToday = () => {
    setCurrentDate(new Date());
  };

  // Helper: Get local YYYY-MM-DD date key for an event in calendar's timezone
  const getEventDateKey = (ev: CalendarEvent): string => {
    if (ev.isAllDay && ev.startDateStr) {
      return ev.startDateStr;
    }
    if (ev.isAllDay) {
      return ev.start.slice(0, 10);
    }
    const d = new Date(ev.start);
    if (calendarTimezone) {
      try {
        const formatter = new Intl.DateTimeFormat('en-US', {
          timeZone: calendarTimezone,
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
        });
        const parts = formatter.formatToParts(d).reduce((acc, p) => {
          acc[p.type] = p.value;
          return acc;
        }, {} as Record<string, string>);
        return `${parts.year}-${parts.month}-${parts.day}`;
      } catch {
        // fallback
      }
    }
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  };

  // Build calendar matrix (35 or 42 cells) with consistent local date keys
  const calendarCells = useMemo(() => {
    const pad = (n: number) => String(n).padStart(2, '0');
    const toDateKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

    const firstDayOfMonth = new Date(year, month, 1);
    const startingDayOfWeek = firstDayOfMonth.getDay(); // 0 = Sun
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const daysInPrevMonth = new Date(year, month, 0).getDate();

    const cells: {
      date: Date;
      dateKey: string;
      isCurrentMonth: boolean;
      isToday: boolean;
      dayNumber: number;
    }[] = [];

    const today = new Date();
    const todayStr = toDateKey(today);

    // Prev month overflow
    for (let i = startingDayOfWeek - 1; i >= 0; i--) {
      const d = new Date(year, month - 1, daysInPrevMonth - i);
      const dateKey = toDateKey(d);
      cells.push({
        date: d,
        dateKey,
        isCurrentMonth: false,
        isToday: dateKey === todayStr,
        dayNumber: daysInPrevMonth - i,
      });
    }

    // Current month days
    for (let day = 1; day <= daysInMonth; day++) {
      const d = new Date(year, month, day);
      const dateKey = toDateKey(d);
      cells.push({
        date: d,
        dateKey,
        isCurrentMonth: true,
        isToday: dateKey === todayStr,
        dayNumber: day,
      });
    }

    // Next month overflow up to 35 or 42
    const remaining = (cells.length > 35 ? 42 : 35) - cells.length;
    for (let day = 1; day <= remaining; day++) {
      const d = new Date(year, month + 1, day);
      const dateKey = toDateKey(d);
      cells.push({
        date: d,
        dateKey,
        isCurrentMonth: false,
        isToday: dateKey === todayStr,
        dayNumber: day,
      });
    }

    return cells;
  }, [year, month]);

  // Index events by local ISO date (YYYY-MM-DD), with full multi-day span support
  const eventsByDate = useMemo(() => {
    const map = new Map<string, CalendarEvent[]>();
    const pad = (n: number) => String(n).padStart(2, '0');

    for (const ev of filteredEvents) {
      if (!ev.start) continue;

      const startKey = getEventDateKey(ev);

      if (ev.isAllDay) {
        // Multi-day all-day event expansion across every covered calendar day
        const endKey = ev.endDateStr || (ev.end ? ev.end.slice(0, 10) : startKey);
        const [sy, sm, sd] = startKey.split('-').map(Number);
        const [ey, em, ed] = endKey.split('-').map(Number);

        const curr = new Date(sy, sm - 1, sd, 12, 0, 0);
        const targetEnd = new Date(ey, em - 1, ed, 12, 0, 0);

        // In RFC 5545, DTEND is exclusive for all-day events when end > start
        const isMultiDay = targetEnd.getTime() > curr.getTime();
        const limitMs = isMultiDay ? targetEnd.getTime() : curr.getTime() + 24 * 3600 * 1000;

        let safety = 0;
        while (curr.getTime() < limitMs && safety < 60) {
          const k = `${curr.getFullYear()}-${pad(curr.getMonth() + 1)}-${pad(curr.getDate())}`;
          if (!map.has(k)) map.set(k, []);
          map.get(k)!.push(ev);
          curr.setDate(curr.getDate() + 1);
          safety++;
        }
      } else {
        // Timed event: indexed precisely to its local start date
        if (!map.has(startKey)) {
          map.set(startKey, []);
        }
        map.get(startKey)!.push(ev);
      }
    }

    // Sort each day's events: all-day first, then by start time
    map.forEach(list => {
      list.sort((a, b) => {
        if (a.isAllDay && !b.isAllDay) return -1;
        if (!a.isAllDay && b.isAllDay) return 1;
        return a.start.localeCompare(b.start);
      });
    });

    return map;
  }, [filteredEvents]);

  // Agenda view: Upcoming events from today onward (or filtered by month if requested)
  const upcomingEvents = useMemo(() => {
    const today = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    const todayStr = `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`;
    const sorted = [...filteredEvents].sort((a, b) => a.start.localeCompare(b.start));

    const upcoming = sorted.filter(e => {
      const endKey = e.isAllDay
        ? e.endDateStr || (e.end ? e.end.slice(0, 10) : getEventDateKey(e))
        : getEventDateKey(e);
      return endKey >= todayStr;
    });

    return upcoming.length > 0 ? upcoming : sorted;
  }, [filteredEvents]);

  // Group upcoming events by local date
  const groupedUpcomingEvents = useMemo(() => {
    const groups: { dateKey: string; dateLabel: string; events: CalendarEvent[] }[] = [];
    const dateMap = new Map<string, CalendarEvent[]>();

    for (const ev of upcomingEvents) {
      const key = getEventDateKey(ev);
      if (!dateMap.has(key)) {
        dateMap.set(key, []);
      }
      dateMap.get(key)!.push(ev);
    }

    const sortedKeys = Array.from(dateMap.keys()).sort();
    for (const key of sortedKeys) {
      const [y, m, d] = key.split('-').map(Number);
      const dateObj = new Date(y, m - 1, d, 12, 0, 0); // Noon avoids daylight saving shifts
      groups.push({
        dateKey: key,
        dateLabel: dateObj.toLocaleDateString(undefined, {
          weekday: 'short',
          month: 'short',
          day: 'numeric',
          year: 'numeric',
        }),
        events: dateMap.get(key)!,
      });
    }

    return groups;
  }, [upcomingEvents]);

  // Format event time string
  const formatEventTime = (ev: CalendarEvent) => {
    if (ev.isAllDay) return 'All Day';
    try {
      const s = new Date(ev.start);
      const startStr = s.toLocaleTimeString([], {
        hour: 'numeric',
        minute: '2-digit',
        timeZone: calendarTimezone || undefined,
      });
      if (ev.end) {
        const e = new Date(ev.end);
        const endStr = e.toLocaleTimeString([], {
          hour: 'numeric',
          minute: '2-digit',
          timeZone: calendarTimezone || undefined,
        });
        return `${startStr} - ${endStr}`;
      }
      return startStr;
    } catch {
      return '';
    }
  };

  // Helper: Format event date for display in modals and cards (supports multi-day all-day spans)
  const formatDisplayDate = (ev: CalendarEvent): string => {
    const [y, m, d] = getEventDateKey(ev).split('-').map(Number);
    const dateObj = new Date(y, m - 1, d, 12, 0, 0);

    if (!ev.isAllDay) {
      return new Date(ev.start).toLocaleDateString(undefined, {
        weekday: 'long',
        month: 'long',
        day: 'numeric',
        year: 'numeric',
        timeZone: calendarTimezone || undefined,
      });
    }

    const startStr = dateObj.toLocaleDateString(undefined, {
      weekday: 'long',
      month: 'long',
      day: 'numeric',
      year: 'numeric',
    });

    const endKey = ev.endDateStr || (ev.end ? ev.end.slice(0, 10) : '');
    if (endKey && endKey > getEventDateKey(ev)) {
      const [ey, em, ed] = endKey.split('-').map(Number);
      // In RFC 5545, DTEND is exclusive for all-day events: subtract 1 day for inclusive human display
      const endDateObj = new Date(ey, em - 1, ed, 12, 0, 0);
      endDateObj.setDate(endDateObj.getDate() - 1);
      if (endDateObj.getTime() > dateObj.getTime()) {
        const endStr = endDateObj.toLocaleDateString(undefined, {
          weekday: 'long',
          month: 'long',
          day: 'numeric',
          year: 'numeric',
        });
        return `${startStr} – ${endStr}`;
      }
    }

    return startStr;
  };

  // Helper: Format date for Google Calendar link (YYYYMMDDTHHMMSSZ or YYYYMMDD)
  const formatGoogleDate = (isoStr: string, isAllDay?: boolean, dateStr?: string) => {
    try {
      if (isAllDay) {
        if (dateStr) return dateStr.replace(/-/g, '');
        return isoStr.slice(0, 10).replace(/-/g, '');
      }
      const d = new Date(isoStr);
      return d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
    } catch {
      return isoStr.replace(/[-:]/g, '');
    }
  };

  // Helper: Generate Google Calendar Link for individual event
  const getGoogleCalendarEventUrl = (ev: CalendarEvent) => {
    const start = formatGoogleDate(ev.start, ev.isAllDay, ev.startDateStr);
    let end = ev.end ? formatGoogleDate(ev.end, ev.isAllDay, ev.endDateStr) : start;
    if (ev.isAllDay && (!ev.end || end === start)) {
      try {
        const [y, m, d] = (ev.startDateStr || ev.start.slice(0, 10)).split('-').map(Number);
        const nextDay = new Date(y, m - 1, d + 1, 12, 0, 0);
        const pad = (n: number) => String(n).padStart(2, '0');
        end = `${nextDay.getFullYear()}${pad(nextDay.getMonth() + 1)}${pad(nextDay.getDate())}`;
      } catch {
        // fallback
      }
    }
    const params = new URLSearchParams({
      action: 'TEMPLATE',
      text: ev.title,
      dates: `${start}/${end}`,
      details: ev.description || '',
      location: ev.location || '',
    });
    return `https://calendar.google.com/calendar/render?${params.toString()}`;
  };

  // Helper: Generate Microsoft 365 / Outlook Web Link for individual event
  const getOutlookCalendarEventUrl = (ev: CalendarEvent) => {
    const params = new URLSearchParams({
      path: '/calendar/action/compose',
      rru: 'addevent',
      subject: ev.title,
      startdt: ev.isAllDay ? (ev.startDateStr || ev.start.slice(0, 10)) : ev.start,
      enddt: ev.isAllDay ? (ev.endDateStr || ev.end?.slice(0, 10) || ev.start.slice(0, 10)) : (ev.end || ev.start),
      body: ev.description || '',
      location: ev.location || '',
      allday: ev.isAllDay ? 'true' : 'false',
    });
    return `https://outlook.office.com/calendar/0/deeplink/compose?${params.toString()}`;
  };

  // Helper: Download single event .ics
  const handleDownloadSingleIcs = (ev: CalendarEvent) => {
    const dtStart = ev.isAllDay
      ? `DTSTART;VALUE=DATE:${(ev.startDateStr || ev.start.slice(0, 10)).replace(/-/g, '')}`
      : `DTSTART:${new Date(ev.start).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')}`;

    let dtEnd = dtStart.replace('DTSTART', 'DTEND');
    if (ev.end) {
      dtEnd = ev.isAllDay
        ? `DTEND;VALUE=DATE:${(ev.endDateStr || ev.end.slice(0, 10)).replace(/-/g, '')}`
        : `DTEND:${new Date(ev.end).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')}`;
    }

    const clean = (s: string) => s.replace(/\r?\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\\;');

    const icsContent = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//LedgerSystem//EN',
      'CALSCALE:GREGORIAN',
      'BEGIN:VEVENT',
      `UID:${ev.id}@ledgersystem`,
      `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')}`,
      `SUMMARY:${clean(ev.title)}`,
      dtStart,
      dtEnd,
      ev.location ? `LOCATION:${clean(ev.location)}` : '',
      ev.description ? `DESCRIPTION:${clean(ev.description)}` : '',
      'STATUS:CONFIRMED',
      'END:VEVENT',
      'END:VCALENDAR',
    ]
      .filter(Boolean)
      .join('\r\n');

    const blob = new Blob([icsContent], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `${ev.title.replace(/[^a-zA-Z0-9_-]/g, '_')}.ics`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    onShowToast(`Downloaded event "${ev.title}" (.ics)`, 'success');
  };

  // Helper: Copy feed link
  const handleCopyFeedUrl = async () => {
    try {
      const fullUrl = feedUrl.startsWith('webcal://')
        ? feedUrl.replace('webcal://', 'https://')
        : feedUrl;
      await navigator.clipboard.writeText(fullUrl);
      setCopiedFeed(true);
      setTimeout(() => setCopiedFeed(false), 2500);
      onShowToast('Calendar feed URL copied to clipboard!', 'success');
    } catch {
      onShowToast('Could not copy to clipboard', 'error');
    }
  };

  // Subscribe URLs
  const webcalUrl = useMemo(() => {
    if (!feedUrl) return '';
    if (feedUrl.startsWith('webcal://')) return feedUrl;
    return feedUrl.replace(/^https?:\/\//i, 'webcal://');
  }, [feedUrl]);

  const googleSubscribeUrl = useMemo(() => {
    if (!feedUrl) return '';
    const cleanHttps = feedUrl.startsWith('webcal://')
      ? feedUrl.replace('webcal://', 'https://')
      : feedUrl;
    return `https://calendar.google.com/calendar/r?cid=${encodeURIComponent(cleanHttps)}`;
  }, [feedUrl]);

  const outlookSubscribeUrl = useMemo(() => {
    if (!feedUrl) return '';
    const cleanHttps = feedUrl.startsWith('webcal://')
      ? feedUrl.replace('webcal://', 'https://')
      : feedUrl;
    return `https://outlook.office.com/calendar/0/addcalendar?url=${encodeURIComponent(cleanHttps)}`;
  }, [feedUrl]);

  // Color tag based on event title/id for visual variety
  const getEventBadgeColor = (title: string) => {
    const colors = [
      'bg-blue-50 text-blue-700 border-blue-200 hover:bg-blue-100',
      'bg-indigo-50 text-indigo-700 border-indigo-200 hover:bg-indigo-100',
      'bg-violet-50 text-violet-700 border-violet-200 hover:bg-violet-100',
      'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100',
      'bg-amber-50 text-amber-700 border-amber-200 hover:bg-amber-100',
      'bg-sky-50 text-sky-700 border-sky-200 hover:bg-sky-100',
    ];
    let sum = 0;
    for (let i = 0; i < title.length; i++) {
      sum += title.charCodeAt(i);
    }
    return colors[sum % colors.length];
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      {/* Top Header Card */}
      <div className="bg-white rounded-2xl p-5 md:p-6 border border-slate-200/80 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="w-12 h-12 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0 border border-indigo-100 shadow-2xs">
            <CalendarIcon className="w-6 h-6" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-xl font-bold text-slate-900 tracking-tight">
                {calendarTitle}
              </h2>
              <span className="text-[10px] uppercase font-bold tracking-wider px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                Live Feed
              </span>
              {calendarTimezone && (
                <span
                  className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 border border-slate-200 hidden sm:inline"
                  title="Calendar Timezone"
                >
                  {calendarTimezone}
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Synced with external calendar • {events.length} event{events.length === 1 ? '' : 's'} loaded
              {calendarTimezone && (
                <span className="sm:hidden ml-1">• {calendarTimezone}</span>
              )}
            </p>
          </div>
        </div>

        {/* Action Buttons: Subscribe & Refresh */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowSubscribeModal(true)}
            className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 shadow-xs transition-colors"
          >
            <Share2 className="w-3.5 h-3.5" />
            <span>Subscribe to Calendar</span>
          </button>

          <button
            type="button"
            onClick={() => loadEvents(true)}
            disabled={refreshing || loading}
            className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors disabled:opacity-50"
            title="Refresh feed"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">Refresh</span>
          </button>
        </div>
      </div>

      {/* Google Calendar Free/Busy Privacy Mode Warning Banner */}
      {isFreeBusy && (
        <div className="bg-amber-50 border border-amber-200 rounded-2xl p-5 text-amber-900 shadow-xs animate-in fade-in duration-200 space-y-3">
          <div className="flex items-start gap-3">
            <div className="p-2 bg-amber-100 text-amber-700 rounded-xl shrink-0 mt-0.5">
              <AlertCircle className="w-5 h-5" />
            </div>
            <div className="flex-1 space-y-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-sm font-bold text-amber-950">
                  Google Calendar Privacy Mode Detected (&ldquo;See only free/busy&rdquo;)
                </h4>
                <span className="text-[10px] uppercase font-bold tracking-wider px-2 py-0.5 rounded-full bg-amber-200/70 text-amber-900 border border-amber-300">
                  Privacy Setting Active
                </span>
              </div>
              <p className="text-xs text-amber-800 leading-relaxed">
                All events in this feed are displaying as <strong>&ldquo;Busy&rdquo;</strong> because your Google Calendar sharing permission is set to <em>&ldquo;See only free/busy (hide details)&rdquo;</em>. In this mode, Google Calendar also completely omits all-day events (such as Nov 20) and any event marked as &ldquo;Free&rdquo; (such as Nov 23).
              </p>
            </div>
          </div>

          <div className="bg-white/90 rounded-xl p-4 border border-amber-200/90 text-xs text-amber-950 space-y-2.5 shadow-2xs">
            <div className="font-bold text-slate-900 text-xs flex items-center gap-1.5">
              <span>How to display real event titles and all-day events:</span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-2xs leading-relaxed">
              <div className="p-3 bg-white rounded-lg border border-amber-200 shadow-2xs space-y-1">
                <div className="font-bold text-indigo-700 flex items-center gap-1.5">
                  <span className="w-4 h-4 rounded-full bg-indigo-100 text-indigo-700 inline-flex items-center justify-center text-[10px] font-bold">1</span>
                  Option A: Use Secret iCal Address (Recommended)
                </div>
                <p className="text-slate-600">
                  In Google Calendar, open <strong>Settings</strong> &gt; click your calendar on the left &gt; scroll down to <strong>Integrate calendar</strong> &gt; copy the <strong>Secret address in iCal format</strong>. Paste that URL into Settings here. Your calendar remains private while showing all rehearsal names and all-day schedules.
                </p>
              </div>

              <div className="p-3 bg-white rounded-lg border border-amber-200 shadow-2xs space-y-1">
                <div className="font-bold text-emerald-700 flex items-center gap-1.5">
                  <span className="w-4 h-4 rounded-full bg-emerald-100 text-emerald-700 inline-flex items-center justify-center text-[10px] font-bold">2</span>
                  Option B: Allow Public Event Details
                </div>
                <p className="text-slate-600">
                  In Google Calendar, open <strong>Settings</strong> &gt; click your calendar on the left &gt; under <strong>Access permissions for events</strong>, switch the dropdown next to &ldquo;Make available to public&rdquo; from <em>&ldquo;See only free/busy&rdquo;</em> to <strong>&ldquo;See all event details&rdquo;</strong>.
                </p>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Error Banner */}
      {error && (
        <div className="p-4 bg-rose-50 border border-rose-200 rounded-2xl text-rose-800 text-xs flex items-start gap-3">
          <AlertCircle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
          <div className="flex-1">
            <div className="font-bold">Failed to sync external calendar feed</div>
            <div className="text-rose-700 mt-0.5">{error}</div>
            <div className="mt-2 flex items-center gap-2">
              <button
                type="button"
                onClick={() => loadEvents(true)}
                className="px-2.5 py-1 bg-rose-600 text-white rounded-lg text-2xs font-bold hover:bg-rose-700 transition-colors"
              >
                Retry
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Controls Bar: Month Navigation, Search, and View Mode Toggle */}
      <div className="bg-white rounded-2xl p-4 border border-slate-200/80 shadow-xs flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3">
        {/* Month Navigation */}
        <div className="flex items-center gap-2">
          <div className="flex items-center bg-slate-100 rounded-xl p-1 border border-slate-200">
            <button
              type="button"
              onClick={handlePrevMonth}
              className="p-1.5 hover:bg-white text-slate-700 rounded-lg transition-colors"
              title="Previous month"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={handleToday}
              className="px-2.5 py-1 text-xs font-bold text-slate-700 hover:bg-white rounded-lg transition-colors"
            >
              Today
            </button>
            <button
              type="button"
              onClick={handleNextMonth}
              className="p-1.5 hover:bg-white text-slate-700 rounded-lg transition-colors"
              title="Next month"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <h3 className="text-base font-bold text-slate-800 px-2 min-w-[160px]">
            {monthName}
          </h3>
        </div>

        {/* Search & View Switcher */}
        <div className="flex items-center gap-2.5">
          <div className="relative flex-1 sm:w-64">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Search events, locations..."
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-xl outline-none focus:bg-white focus:ring-2 focus:ring-indigo-500"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>

          <div className="flex bg-slate-100 p-1 rounded-xl border border-slate-200 shrink-0">
            <button
              type="button"
              onClick={() => setViewMode('month')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all ${
                viewMode === 'month'
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <CalendarDays className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Month</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('agenda')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all ${
                viewMode === 'agenda'
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <List className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Upcoming List</span>
            </button>
          </div>
        </div>
      </div>

      {/* Main Calendar Content */}
      {loading ? (
        <div className="bg-white rounded-2xl p-16 border border-slate-200 flex flex-col items-center justify-center text-center">
          <RefreshCw className="w-8 h-8 text-indigo-600 animate-spin mb-3" />
          <h4 className="text-sm font-bold text-slate-800">Loading Calendar Events...</h4>
          <p className="text-xs text-slate-500 mt-1">Fetching live feed from external calendar</p>
        </div>
      ) : viewMode === 'month' ? (
        /* MONTH GRID VIEW */
        <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs overflow-hidden">
          {/* Day of Week Headers */}
          <div className="grid grid-cols-7 border-b border-slate-200 bg-slate-50/75 text-center text-[11px] font-bold text-slate-600 uppercase tracking-wider py-2.5">
            <div>Sun</div>
            <div>Mon</div>
            <div>Tue</div>
            <div>Wed</div>
            <div>Thu</div>
            <div>Fri</div>
            <div>Sat</div>
          </div>

          {/* Month Grid Cells */}
          <div className="grid grid-cols-7 auto-rows-fr divide-x divide-y divide-slate-100">
            {calendarCells.map(cell => {
              const dayEvents = eventsByDate.get(cell.dateKey) || [];
              const maxDisplay = 3;
              const displayEvents = dayEvents.slice(0, maxDisplay);
              const extraCount = dayEvents.length - maxDisplay;

              return (
                <div
                  key={cell.dateKey}
                  className={`min-h-[110px] md:min-h-[125px] p-1.5 md:p-2 flex flex-col transition-colors ${
                    cell.isCurrentMonth ? 'bg-white' : 'bg-slate-50/40 text-slate-400'
                  } ${cell.isToday ? 'bg-indigo-50/20' : ''}`}
                >
                  {/* Date Header */}
                  <div className="flex items-center justify-between mb-1">
                    <span
                      className={`text-xs font-semibold inline-flex items-center justify-center w-6 h-6 rounded-full ${
                        cell.isToday
                          ? 'bg-indigo-600 text-white font-bold'
                          : cell.isCurrentMonth
                          ? 'text-slate-800'
                          : 'text-slate-400'
                      }`}
                    >
                      {cell.dayNumber}
                    </span>
                    {dayEvents.length > 0 && (
                      <span className="text-[10px] text-slate-400 font-medium">
                        {dayEvents.length}
                      </span>
                    )}
                  </div>

                  {/* Events list in cell */}
                  <div className="space-y-1 flex-1 overflow-hidden">
                    {displayEvents.map(ev => {
                      const colorClass = getEventBadgeColor(ev.title);
                      return (
                        <button
                          key={ev.id}
                          type="button"
                          onClick={() => setSelectedEvent(ev)}
                          className={`w-full text-left px-1.5 py-0.5 rounded-md text-[11px] font-medium border truncate transition-all block ${colorClass}`}
                          title={`${ev.title}${ev.location ? ` • ${ev.location}` : ''}`}
                        >
                          <span className="font-semibold mr-1">
                            {ev.isAllDay
                              ? 'All Day'
                              : new Date(ev.start).toLocaleTimeString([], {
                                  hour: 'numeric',
                                  minute: '2-digit',
                                  timeZone: calendarTimezone || undefined,
                                })}
                          </span>
                          <span>{ev.title}</span>
                        </button>
                      );
                    })}

                    {extraCount > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedEvent(dayEvents[maxDisplay]);
                        }}
                        className="text-[10px] text-indigo-600 font-bold hover:underline px-1 block"
                      >
                        +{extraCount} more...
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        /* AGENDA / UPCOMING LIST VIEW */
        <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs divide-y divide-slate-100 overflow-hidden">
          {groupedUpcomingEvents.length === 0 ? (
            <div className="p-12 text-center text-slate-500">
              <CalendarIcon className="w-10 h-10 mx-auto text-slate-300 mb-2" />
              <p className="text-sm font-semibold text-slate-700">No events found</p>
              <p className="text-xs text-slate-400 mt-1">
                {searchQuery
                  ? 'Try clearing your search query.'
                  : 'There are no events listed in this external feed.'}
              </p>
            </div>
          ) : (
            groupedUpcomingEvents.map(group => (
              <div key={group.dateKey} className="p-4 md:p-5">
                <div className="flex items-center gap-2 mb-3">
                  <div className="w-2 h-2 rounded-full bg-indigo-600"></div>
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                    {group.dateLabel}
                  </h4>
                  <span className="text-[10px] font-semibold text-slate-400">
                    ({group.events.length} event{group.events.length === 1 ? '' : 's'})
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {group.events.map(ev => (
                    <div
                      key={ev.id}
                      onClick={() => setSelectedEvent(ev)}
                      className="p-3.5 bg-slate-50/70 hover:bg-indigo-50/40 rounded-xl border border-slate-200 hover:border-indigo-200 cursor-pointer transition-all space-y-2 group"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <h5 className="text-sm font-bold text-slate-800 group-hover:text-indigo-600 transition-colors">
                          {ev.title}
                        </h5>
                        <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-white border border-slate-200 text-slate-600 shrink-0">
                          {formatEventTime(ev)}
                        </span>
                      </div>

                      {ev.location && (
                        <div className="flex items-center gap-1.5 text-xs text-slate-500 truncate">
                          <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          <span className="truncate">{ev.location}</span>
                        </div>
                      )}

                      {ev.description && (
                        <p className="text-xs text-slate-600 line-clamp-2 leading-relaxed">
                          {ev.description}
                        </p>
                      )}

                      {/* Quick Add buttons */}
                      <div className="pt-2 border-t border-slate-200/60 flex items-center justify-between text-2xs">
                        <span className="text-slate-400">Click to view details</span>
                        <div className="flex items-center gap-2" onClick={e => e.stopPropagation()}>
                          <a
                            href={getGoogleCalendarEventUrl(ev)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-indigo-600 hover:text-indigo-700 font-semibold"
                            title="Add to Google Calendar"
                          >
                            + Google
                          </a>
                          <span className="text-slate-300">•</span>
                          <a
                            href={getOutlookCalendarEventUrl(ev)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-indigo-600 hover:text-indigo-700 font-semibold"
                            title="Add to Microsoft 365 / Outlook"
                          >
                            + Outlook
                          </a>
                          <span className="text-slate-300">•</span>
                          <button
                            type="button"
                            onClick={() => handleDownloadSingleIcs(ev)}
                            className="text-indigo-600 hover:text-indigo-700 font-semibold"
                            title="Download .ics file"
                          >
                            .ics
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* EVENT DETAIL MODAL */}
      {selectedEvent && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-xl border border-slate-200 space-y-5 animate-in zoom-in-95 duration-150">
            {/* Header */}
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
              <div>
                <span className="text-[10px] uppercase font-bold tracking-wider text-indigo-600 bg-indigo-50 px-2 py-0.5 rounded-full border border-indigo-100">
                  Calendar Event
                </span>
                <h3 className="text-lg font-bold text-slate-900 mt-1.5">
                  {selectedEvent.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedEvent(null)}
                className="p-1.5 text-slate-400 hover:text-slate-600 rounded-lg hover:bg-slate-100 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Event Info */}
            <div className="space-y-3 text-xs text-slate-600">
              {/* Date & Time */}
              <div className="flex items-start gap-3 p-3 bg-slate-50 rounded-xl border border-slate-100">
                <Clock className="w-4 h-4 text-indigo-600 mt-0.5 shrink-0" />
                <div>
                  <div className="font-bold text-slate-800">Date & Time</div>
                  <div className="mt-0.5 text-slate-600 font-medium">
                    {formatDisplayDate(selectedEvent)}
                  </div>
                  <div className="text-indigo-600 font-semibold mt-0.5">
                    {formatEventTime(selectedEvent)}
                  </div>
                </div>
              </div>

              {/* Location */}
              {selectedEvent.location && (
                <div className="flex items-start gap-3 p-3 bg-slate-50 rounded-xl border border-slate-100">
                  <MapPin className="w-4 h-4 text-emerald-600 mt-0.5 shrink-0" />
                  <div className="flex-1">
                    <div className="font-bold text-slate-800">Location</div>
                    <div className="mt-0.5 text-slate-600">{selectedEvent.location}</div>
                    <a
                      href={`https://maps.google.com/?q=${encodeURIComponent(selectedEvent.location)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] text-blue-600 hover:underline mt-1 font-semibold"
                    >
                      <span>Open in Maps</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                </div>
              )}

              {/* Description */}
              {selectedEvent.description && (
                <div className="p-3 bg-slate-50 rounded-xl border border-slate-100">
                  <div className="font-bold text-slate-800 mb-1">Details</div>
                  <div className="whitespace-pre-line text-slate-600 leading-relaxed text-xs">
                    {selectedEvent.description}
                  </div>
                </div>
              )}
            </div>

            {/* Add to Personal Calendar section */}
            <div className="pt-2 border-t border-slate-100 space-y-2">
              <span className="text-[11px] font-bold text-slate-700 uppercase tracking-wider block">
                Add This Event to Your Calendar
              </span>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <a
                  href={getGoogleCalendarEventUrl(selectedEvent)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3 py-2 bg-white hover:bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 flex items-center justify-center gap-1.5 transition-colors shadow-2xs"
                >
                  <ExternalLink className="w-3.5 h-3.5 text-blue-600" />
                  <span>Google</span>
                </a>

                <a
                  href={getOutlookCalendarEventUrl(selectedEvent)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3 py-2 bg-white hover:bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 flex items-center justify-center gap-1.5 transition-colors shadow-2xs"
                >
                  <ExternalLink className="w-3.5 h-3.5 text-sky-600" />
                  <span>Outlook / M365</span>
                </a>

                <button
                  type="button"
                  onClick={() => handleDownloadSingleIcs(selectedEvent)}
                  className="px-3 py-2 bg-white hover:bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 flex items-center justify-center gap-1.5 transition-colors shadow-2xs"
                >
                  <Download className="w-3.5 h-3.5 text-slate-600" />
                  <span>Apple / .ics</span>
                </button>
              </div>
            </div>

            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={() => setSelectedEvent(null)}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-semibold transition-colors"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* SUBSCRIBE TO FULL CALENDAR MODAL */}
      {showSubscribeModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-xl border border-slate-200 space-y-5 animate-in zoom-in-95 duration-150">
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="p-2 bg-indigo-50 text-indigo-600 rounded-xl">
                  <Share2 className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    Subscribe to {calendarTitle}
                  </h3>
                  <p className="text-xs text-slate-500">
                    Stay up-to-date automatically in your favorite calendar app
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowSubscribeModal(false)}
                className="p-1.5 text-slate-400 hover:text-slate-600 rounded-lg hover:bg-slate-100 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Quick 1-Click Subscribe Buttons */}
            <div className="space-y-2.5">
              <span className="text-xs font-bold text-slate-700 block">
                Choose your calendar platform:
              </span>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {/* Google Calendar */}
                <a
                  href={googleSubscribeUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="p-3 bg-slate-50 hover:bg-blue-50/50 border border-slate-200 hover:border-blue-300 rounded-xl flex items-center gap-3 transition-colors group"
                >
                  <div className="w-8 h-8 rounded-lg bg-blue-100 text-blue-600 flex items-center justify-center font-bold text-xs shrink-0">
                    G
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-bold text-slate-800 group-hover:text-blue-700">
                      Google Calendar
                    </div>
                    <div className="text-[11px] text-slate-500 truncate">1-Click web subscribe</div>
                  </div>
                  <ExternalLink className="w-3.5 h-3.5 text-slate-400 group-hover:text-blue-600" />
                </a>

                {/* Microsoft 365 / Outlook */}
                <a
                  href={outlookSubscribeUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="p-3 bg-slate-50 hover:bg-sky-50/50 border border-slate-200 hover:border-sky-300 rounded-xl flex items-center gap-3 transition-colors group"
                >
                  <div className="w-8 h-8 rounded-lg bg-sky-100 text-sky-600 flex items-center justify-center font-bold text-xs shrink-0">
                    O
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-bold text-slate-800 group-hover:text-sky-700">
                      Microsoft 365 / Outlook
                    </div>
                    <div className="text-[11px] text-slate-500 truncate">1-Click web subscribe</div>
                  </div>
                  <ExternalLink className="w-3.5 h-3.5 text-slate-400 group-hover:text-sky-600" />
                </a>

                {/* Apple Calendar / Webcal */}
                <a
                  href={webcalUrl}
                  className="p-3 bg-slate-50 hover:bg-indigo-50/50 border border-slate-200 hover:border-indigo-300 rounded-xl flex items-center gap-3 transition-colors group"
                >
                  <div className="w-8 h-8 rounded-lg bg-indigo-100 text-indigo-600 flex items-center justify-center font-bold text-xs shrink-0">
                    <CalendarDays className="w-4 h-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-bold text-slate-800 group-hover:text-indigo-700">
                      Apple Calendar / Default App
                    </div>
                    <div className="text-[11px] text-slate-500 truncate">Opens system calendar</div>
                  </div>
                  <ExternalLink className="w-3.5 h-3.5 text-slate-400 group-hover:text-indigo-600" />
                </a>

                {/* Download Full .ICS File */}
                <a
                  href={getCalendarExportUrl()}
                  download="organization_calendar.ics"
                  className="p-3 bg-slate-50 hover:bg-emerald-50/50 border border-slate-200 hover:border-emerald-300 rounded-xl flex items-center gap-3 transition-colors group"
                >
                  <div className="w-8 h-8 rounded-lg bg-emerald-100 text-emerald-600 flex items-center justify-center font-bold text-xs shrink-0">
                    <Download className="w-4 h-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-bold text-slate-800 group-hover:text-emerald-700">
                      Download .ICS File
                    </div>
                    <div className="text-[11px] text-slate-500 truncate">Export snapshot</div>
                  </div>
                  <Download className="w-3.5 h-3.5 text-slate-400 group-hover:text-emerald-600" />
                </a>
              </div>
            </div>

            {/* Copy Feed URL Box */}
            <div className="pt-2 border-t border-slate-100 space-y-1.5">
              <label className="block text-xs font-bold text-slate-700">
                Or copy iCal feed address manually:
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  readOnly
                  value={feedUrl}
                  className="w-full px-3 py-2 bg-slate-50 rounded-xl border border-slate-200 text-xs font-mono text-slate-700 outline-none select-all"
                />
                <button
                  type="button"
                  onClick={handleCopyFeedUrl}
                  className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 shrink-0 transition-colors shadow-2xs"
                >
                  {copiedFeed ? (
                    <>
                      <Check className="w-3.5 h-3.5" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span>Copy</span>
                    </>
                  )}
                </button>
              </div>
              <p className="text-[11px] text-slate-400">
                Paste this URL into any calendar software (Apple Calendar, Thunderbird, Outlook, etc.) under "New Calendar Subscription".
              </p>
            </div>

            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={() => setShowSubscribeModal(false)}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-semibold transition-colors"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
