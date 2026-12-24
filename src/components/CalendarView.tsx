import React, { useState, useEffect, useMemo } from 'react';
import {
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  Clock,
  MapPin,
  Download,
  ExternalLink,
  Search,
  List,
  Grid,
  X,
  Copy,
  Check,
  Plus,
  Edit2,
  Trash2,
  Rss,
  Tag,
  AlignLeft,
} from 'lucide-react';
import { CalendarEvent, SiteSettings, User } from '../types/ledger';
import {
  apiCreateCalendarEvent,
  apiUpdateCalendarEvent,
  apiDeleteCalendarEvent,
  getCalendarFeedUrl,
  getCalendarExportUrl,
  getSingleEventIcsUrl,
} from '../services/api';
import { hasAnyAdminRole } from '../utils/permissions';
import {
  CALENDAR_CATEGORIES,
  getCategoryStyle,
  formatLocalDateKey,
  parseLocalDateStr,
  getEventLocalBounds,
  formatEventTimeRange,
  formatEventDateRange,
  getDisplayLocation,
  getGoogleCalendarQuickAddUrl,
  getOutlookQuickAddUrl,
} from '../utils/calendarCategories';

interface CalendarViewProps {
  siteSettings: SiteSettings;
  activeUser: User;
  events: CalendarEvent[];
  loading?: boolean;
  initialEventId?: string | null;
  onClearInitialEventId?: () => void;
  onEventsChanged: () => Promise<void>;
  onShowToast: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

function toDateInputValue(d: Date): string {
  return formatLocalDateKey(d);
}

function toTimeInputValue(d: Date): string {
  const h = String(d.getHours()).padStart(2, '0');
  const m = String(d.getMinutes()).padStart(2, '0');
  return `${h}:${m}`;
}

interface EventFormState {
  title: string;
  category: string;
  isAllDay: boolean;
  startDate: string;
  startTime: string;
  endDate: string;
  endTime: string;
  location: string;
  locationAddress: string;
  description: string;
}

function buildInitialFormState(editingEvent?: CalendarEvent | null, presetDateStr?: string): EventFormState {
  if (editingEvent) {
    if (editingEvent.isAllDay) {
      const startKey = editingEvent.startDateStr || editingEvent.start.slice(0, 10);
      const endKey = editingEvent.endDateStr || startKey;
      return {
        title: editingEvent.title,
        category: editingEvent.category || 'General',
        isAllDay: true,
        startDate: startKey,
        startTime: '18:00',
        endDate: endKey,
        endTime: '20:00',
        location: editingEvent.location || '',
        locationAddress: editingEvent.locationAddress || '',
        description: editingEvent.description || '',
      };
    }
    const startD = new Date(editingEvent.start);
    const endD = new Date(editingEvent.end);
    return {
      title: editingEvent.title,
      category: editingEvent.category || 'General',
      isAllDay: false,
      startDate: toDateInputValue(startD),
      startTime: toTimeInputValue(startD),
      endDate: toDateInputValue(endD),
      endTime: toTimeInputValue(endD),
      location: editingEvent.location || '',
      locationAddress: editingEvent.locationAddress || '',
      description: editingEvent.description || '',
    };
  }

  const baseDate = presetDateStr || toDateInputValue(new Date());
  return {
    title: '',
    category: 'Rehearsal',
    isAllDay: false,
    startDate: baseDate,
    startTime: '18:00',
    endDate: baseDate,
    endTime: '19:30',
    location: '',
    locationAddress: '',
    description: '',
  };
}

export const CalendarView: React.FC<CalendarViewProps> = ({
  siteSettings,
  activeUser,
  events,
  loading = false,
  initialEventId,
  onClearInitialEventId,
  onEventsChanged,
  onShowToast,
}) => {
  const canManageEvents = hasAnyAdminRole(activeUser);
  const calendarName =
    siteSettings.calendarName?.trim() ||
    (siteSettings.title ? `${siteSettings.title} Calendar` : 'Organization Calendar');

  const [viewMode, setViewMode] = useState<'month' | 'agenda'>('month');
  const [agendaScope, setAgendaScope] = useState<'upcoming' | 'past'>('upcoming');
  const [currentDate, setCurrentDate] = useState<Date>(() => new Date());
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('All');

  // Modals
  const [selectedEvent, setSelectedEvent] = useState<CalendarEvent | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingEvent, setDeletingEvent] = useState(false);

  const [selectedDayModal, setSelectedDayModal] = useState<{
    date: Date;
    events: CalendarEvent[];
  } | null>(null);

  const [subscribeModalOpen, setSubscribeModalOpen] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);

  // Admin Create/Edit Event Modal
  const [editorModalOpen, setEditorModalOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState<CalendarEvent | null>(null);
  const [formState, setFormState] = useState<EventFormState>(() => buildInitialFormState());
  const [savingEvent, setSavingEvent] = useState(false);

  // Open an event directly when linked from Dashboard Upcoming Events widget
  useEffect(() => {
    if (!initialEventId) return;
    const match = events.find(e => e.id === initialEventId);
    if (match) {
      setSelectedEvent(match);
      const startDate = match.isAllDay && match.startDateStr
        ? parseLocalDateStr(match.startDateStr)
        : new Date(match.start);
      if (!isNaN(startDate.getTime())) {
        setCurrentDate(new Date(startDate.getFullYear(), startDate.getMonth(), 1));
      }
      onClearInitialEventId?.();
    }
  }, [initialEventId, events, onClearInitialEventId]);

  // Keep selectedEvent synchronized if events list reloads
  useEffect(() => {
    if (!selectedEvent) return;
    const fresh = events.find(e => e.id === selectedEvent.id);
    if (fresh) {
      setSelectedEvent(fresh);
    } else {
      setSelectedEvent(null);
    }
  }, [events]);

  // Close modals on Escape
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (editorModalOpen) setEditorModalOpen(false);
      else if (subscribeModalOpen) setSubscribeModalOpen(false);
      else if (selectedEvent) {
        setSelectedEvent(null);
        setConfirmDeleteId(null);
      } else if (selectedDayModal) setSelectedDayModal(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [editorModalOpen, subscribeModalOpen, selectedEvent, selectedDayModal]);

  const availableCategories = useMemo(() => {
    const presetNames = CALENDAR_CATEGORIES.map(c => c.name);
    const extra = new Set<string>();
    events.forEach(ev => {
      const c = (ev.category || 'General').trim();
      if (c && !presetNames.includes(c)) extra.add(c);
    });
    return ['All', ...presetNames, ...Array.from(extra).sort()];
  }, [events]);

  const filteredEvents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return events.filter(ev => {
      const cat = (ev.category || 'General').trim();
      if (selectedCategory !== 'All' && cat.toLowerCase() !== selectedCategory.toLowerCase()) {
        return false;
      }
      if (!q) return true;
      return (
        ev.title.toLowerCase().includes(q) ||
        (ev.description || '').toLowerCase().includes(q) ||
        (ev.location || '').toLowerCase().includes(q) ||
        (ev.locationAddress || '').toLowerCase().includes(q) ||
        cat.toLowerCase().includes(q)
      );
    });
  }, [events, searchQuery, selectedCategory]);

  // Month Grid Days (42 cells: 6 weeks)
  const monthDays = useMemo(() => {
    const year = currentDate.getFullYear();
    const month = currentDate.getMonth();
    const firstDay = new Date(year, month, 1);
    const startOffset = firstDay.getDay();
    const days: Array<{ date: Date; isCurrentMonth: boolean }> = [];

    for (let i = startOffset - 1; i >= 0; i--) {
      days.push({ date: new Date(year, month, -i), isCurrentMonth: false });
    }
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    for (let d = 1; d <= daysInMonth; d++) {
      days.push({ date: new Date(year, month, d), isCurrentMonth: true });
    }
    const remaining = 42 - days.length;
    for (let i = 1; i <= remaining; i++) {
      days.push({ date: new Date(year, month + 1, i), isCurrentMonth: false });
    }
    return days;
  }, [currentDate]);

  // Map YYYY-MM-DD -> events occurring on that day
  const eventsByDayKey = useMemo(() => {
    const map: Record<string, CalendarEvent[]> = {};
    const addToDay = (key: string, ev: CalendarEvent) => {
      if (!map[key]) map[key] = [];
      map[key].push(ev);
    };

    for (const ev of filteredEvents) {
      if (ev.isAllDay) {
        const startKey = ev.startDateStr || ev.start.slice(0, 10);
        const endKey = ev.endDateStr || startKey;
        const cur = parseLocalDateStr(startKey);
        const end = parseLocalDateStr(endKey);
        let guard = 0;
        while (cur <= end && guard < 366) {
          addToDay(formatLocalDateKey(cur), ev);
          cur.setDate(cur.getDate() + 1);
          guard++;
        }
      } else {
        const sDate = new Date(ev.start);
        const eDate = new Date(ev.end);
        const cur = new Date(sDate.getFullYear(), sDate.getMonth(), sDate.getDate());
        const end = new Date(eDate.getFullYear(), eDate.getMonth(), eDate.getDate());
        // If timed event ends exactly at midnight next day, don't spill onto next day
        if (
          end > cur &&
          eDate.getHours() === 0 &&
          eDate.getMinutes() === 0 &&
          eDate.getSeconds() === 0
        ) {
          end.setDate(end.getDate() - 1);
        }
        let guard = 0;
        while (cur <= end && guard < 366) {
          addToDay(formatLocalDateKey(cur), ev);
          cur.setDate(cur.getDate() + 1);
          guard++;
        }
      }
    }

    for (const key of Object.keys(map)) {
      map[key].sort((a, b) => {
        if (a.isAllDay !== b.isAllDay) return a.isAllDay ? -1 : 1;
        return getEventLocalBounds(a).startMs - getEventLocalBounds(b).startMs;
      });
    }
    return map;
  }, [filteredEvents]);

  // Grouped agenda events
  const agendaGroups = useMemo(() => {
    const nowMs = Date.now();
    const matched = filteredEvents
      .filter(ev => {
        const { endMs } = getEventLocalBounds(ev);
        return agendaScope === 'upcoming' ? endMs >= nowMs : endMs < nowMs;
      })
      .sort((a, b) => {
        const diff = getEventLocalBounds(a).startMs - getEventLocalBounds(b).startMs;
        return agendaScope === 'upcoming' ? diff : -diff;
      });

    const groups: Array<{ dateKey: string; dateObj: Date; items: CalendarEvent[] }> = [];
    const lookup: Record<string, number> = {};
    for (const ev of matched) {
      const dateKey = ev.isAllDay
        ? ev.startDateStr || ev.start.slice(0, 10)
        : formatLocalDateKey(new Date(ev.start));
      if (lookup[dateKey] === undefined) {
        lookup[dateKey] = groups.length;
        groups.push({
          dateKey,
          dateObj: parseLocalDateStr(dateKey),
          items: [ev],
        });
      } else {
        groups[lookup[dateKey]].items.push(ev);
      }
    }
    return groups;
  }, [filteredEvents, agendaScope]);

  const upcomingCount = useMemo(() => {
    const nowMs = Date.now();
    return events.filter(ev => getEventLocalBounds(ev).endMs >= nowMs).length;
  }, [events]);

  const todayKey = formatLocalDateKey(new Date());

  // Handlers
  const openNewEventModal = (presetDateStr?: string) => {
    if (!canManageEvents) return;
    setEditingEvent(null);
    setFormState(buildInitialFormState(null, presetDateStr));
    setEditorModalOpen(true);
  };

  const openEditEventModal = (ev: CalendarEvent) => {
    if (!canManageEvents) return;
    setSelectedEvent(null);
    setConfirmDeleteId(null);
    setEditingEvent(ev);
    setFormState(buildInitialFormState(ev));
    setEditorModalOpen(true);
  };

  const handleSaveEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageEvents) return;
    if (!formState.title.trim()) {
      onShowToast('Please enter an event title.', 'error');
      return;
    }

    setSavingEvent(true);
    try {
      let startIso: string | undefined;
      let endIso: string | undefined;
      let startDateStr: string | null = null;
      let endDateStr: string | null = null;

      if (formState.isAllDay) {
        startDateStr = formState.startDate;
        endDateStr = formState.endDate || formState.startDate;
        if (endDateStr < startDateStr) {
          onShowToast('End date cannot be earlier than start date.', 'error');
          setSavingEvent(false);
          return;
        }
      } else {
        const s = new Date(`${formState.startDate}T${formState.startTime || '00:00'}`);
        const en = new Date(`${formState.endDate || formState.startDate}T${formState.endTime || '00:00'}`);
        if (isNaN(s.getTime()) || isNaN(en.getTime())) {
          onShowToast('Please enter valid start and end dates and times.', 'error');
          setSavingEvent(false);
          return;
        }
        if (en.getTime() < s.getTime()) {
          onShowToast('End time cannot be earlier than start time.', 'error');
          setSavingEvent(false);
          return;
        }
        startIso = s.toISOString();
        endIso = en.toISOString();
      }

      const payload = {
        title: formState.title.trim(),
        category: formState.category.trim() || 'General',
        description: formState.description.trim(),
        location: formState.location.trim(),
        locationAddress: formState.locationAddress.trim() || null,
        latitude: null,
        longitude: null,
        placeId: null,
        isAllDay: formState.isAllDay,
        start: startIso,
        end: endIso,
        startDateStr,
        endDateStr,
      };

      if (editingEvent) {
        await apiUpdateCalendarEvent(editingEvent.id, payload);
        onShowToast(`Updated "${payload.title}".`, 'success');
      } else {
        await apiCreateCalendarEvent(payload);
        onShowToast(`Created "${payload.title}".`, 'success');
      }

      setEditorModalOpen(false);
      setEditingEvent(null);
      await onEventsChanged();
    } catch (err: any) {
      onShowToast(err.message || 'Failed to save event.', 'error');
    } finally {
      setSavingEvent(false);
    }
  };

  const handleDeleteEvent = async (eventId: string) => {
    if (!canManageEvents) return;
    setDeletingEvent(true);
    try {
      await apiDeleteCalendarEvent(eventId);
      setSelectedEvent(null);
      setConfirmDeleteId(null);
      onShowToast('Event deleted.', 'info');
      await onEventsChanged();
    } catch (err: any) {
      onShowToast(err.message || 'Failed to delete event.', 'error');
    } finally {
      setDeletingEvent(false);
    }
  };

  const handleDownloadSingleEventIcs = (ev: CalendarEvent) => {
    const a = document.createElement('a');
    a.href = getSingleEventIcsUrl(ev.id);
    a.download = `${ev.title.replace(/[^a-z0-9]/gi, '_').slice(0, 45) || 'event'}.ics`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const feedUrl = getCalendarFeedUrl();
  const webcalUrl = feedUrl.replace(/^https?:\/\//i, 'webcal://');
  const googleSubscribeUrl = `https://calendar.google.com/calendar/r?cid=${encodeURIComponent(webcalUrl)}`;
  const outlookSubscribeUrl = `https://outlook.office.com/calendar/0/addcalendar?url=${encodeURIComponent(feedUrl)}&name=${encodeURIComponent(calendarName)}`;

  const handleCopyFeedUrl = async () => {
    try {
      await navigator.clipboard.writeText(feedUrl);
      setCopiedUrl(true);
      onShowToast('Subscription feed URL copied to clipboard.', 'success');
      setTimeout(() => setCopiedUrl(false), 2000);
    } catch {
      onShowToast('Please select and copy the URL manually.', 'info');
    }
  };

  return (
    <div className="space-y-5 animate-in fade-in duration-300">
      {/* Page Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-900 tracking-tight flex items-center gap-2.5">
            <CalendarIcon className="w-6 h-6 text-amber-600 shrink-0" />
            <span>{calendarName}</span>
          </h2>
          <p className="text-xs text-slate-500 mt-1 tabular-nums">
            {upcomingCount} upcoming {upcomingCount === 1 ? 'event' : 'events'} • {events.length} total scheduled
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Month / Agenda Switcher */}
          <div className="inline-flex bg-slate-100 p-1 rounded-xl border border-slate-200/80">
            <button
              type="button"
              onClick={() => setViewMode('month')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${
                viewMode === 'month'
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Grid className="w-3.5 h-3.5" />
              <span>Calendar</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('agenda')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${
                viewMode === 'agenda'
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <List className="w-3.5 h-3.5" />
              <span>Agenda</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => setSubscribeModalOpen(true)}
            className="px-3.5 py-2 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <Rss className="w-3.5 h-3.5 text-amber-600" />
            <span>Subscribe</span>
          </button>

          {canManageEvents && (
            <button
              type="button"
              onClick={() => openNewEventModal()}
              className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>New Event</span>
            </button>
          )}
        </div>
      </div>

      {/* Filter & Search Bar */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-3.5 flex flex-col md:flex-row md:items-center gap-3">
        <div className="relative md:w-72 shrink-0">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            placeholder="Search events, venues, notes..."
            className="w-full pl-8 pr-8 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 outline-none focus:bg-white focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500 transition-colors"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Clear search"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 md:pb-0 flex-1">
          {availableCategories.map(cat => {
            const isSelected = selectedCategory === cat;
            const style = cat === 'All' ? null : getCategoryStyle(cat);
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategory(cat)}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap flex items-center gap-1.5 border transition-colors cursor-pointer shrink-0 ${
                  isSelected
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50 hover:text-slate-900'
                }`}
              >
                {style && (
                  <span
                    className={`w-2 h-2 rounded-full shrink-0 ${
                      isSelected ? 'bg-white' : style.dot
                    }`}
                  />
                )}
                <span>{cat}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Main Content: Month Grid OR Agenda View */}
      {loading ? (
        <div className="bg-white rounded-2xl border border-slate-200/80 p-16 text-center text-xs text-slate-500">
          Loading calendar events...
        </div>
      ) : viewMode === 'month' ? (
        <div className="bg-white rounded-2xl border border-slate-200/80 overflow-hidden">
          {/* Month Controls */}
          <div className="px-5 py-3.5 border-b border-slate-200/80 flex items-center justify-between gap-3">
            <h3 className="text-base font-bold text-slate-900 tracking-tight">
              {MONTHS[currentDate.getMonth()]} {currentDate.getFullYear()}
            </h3>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() =>
                  setCurrentDate(
                    new Date(currentDate.getFullYear(), currentDate.getMonth() - 1, 1)
                  )
                }
                aria-label="Previous month"
                className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 hover:text-slate-900 transition-colors cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setCurrentDate(new Date())}
                className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer"
              >
                Today
              </button>
              <button
                type="button"
                onClick={() =>
                  setCurrentDate(
                    new Date(currentDate.getFullYear(), currentDate.getMonth() + 1, 1)
                  )
                }
                aria-label="Next month"
                className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 hover:text-slate-900 transition-colors cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Weekday Headers */}
          <div className="grid grid-cols-7 border-b border-slate-200/80 bg-slate-50/70">
            {WEEKDAYS.map(day => (
              <div
                key={day}
                className="py-2 text-center text-[11px] font-semibold uppercase tracking-wider text-slate-500"
              >
                {day}
              </div>
            ))}
          </div>

          {/* 6-Week Calendar Grid */}
          <div className="grid grid-cols-7 divide-x divide-y divide-slate-100">
            {monthDays.map(({ date, isCurrentMonth }) => {
              const key = formatLocalDateKey(date);
              const isToday = key === todayKey;
              const dayEvents = eventsByDayKey[key] || [];
              const visible = dayEvents.slice(0, 3);
              const hiddenCount = dayEvents.length - visible.length;

              return (
                <div
                  key={key}
                  className={`group min-h-[104px] sm:min-h-[120px] p-1.5 sm:p-2 flex flex-col transition-colors ${
                    isCurrentMonth ? 'bg-white' : 'bg-slate-50/60'
                  }`}
                >
                  <div className="flex items-center justify-between mb-1">
                    <span
                      className={`text-xs font-semibold tabular-nums inline-flex items-center justify-center w-6 h-6 rounded-full ${
                        isToday
                          ? 'bg-blue-600 text-white'
                          : isCurrentMonth
                          ? 'text-slate-700'
                          : 'text-slate-400'
                      }`}
                    >
                      {date.getDate()}
                    </span>

                    {canManageEvents && (
                      <button
                        type="button"
                        onClick={() => openNewEventModal(key)}
                        title={`Add event on ${key}`}
                        aria-label={`Add event on ${key}`}
                        className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100 w-5 h-5 rounded-md text-slate-400 hover:text-blue-600 hover:bg-blue-50 inline-flex items-center justify-center transition-all cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  <div className="space-y-1 flex-1 min-w-0">
                    {visible.map(ev => {
                      const catStyle = getCategoryStyle(ev.category);
                      const timePrefix = ev.isAllDay
                        ? ''
                        : new Date(ev.start).toLocaleTimeString('en-US', {
                            hour: 'numeric',
                            minute: '2-digit',
                          });
                      return (
                        <button
                          key={ev.id}
                          type="button"
                          onClick={() => {
                            setConfirmDeleteId(null);
                            setSelectedEvent(ev);
                          }}
                          title={`${ev.title}${timePrefix ? ` (${timePrefix})` : ''}`}
                          className={`w-full text-left px-1.5 py-1 rounded-md border border-l-[3px] ${catStyle.bar} ${catStyle.softBg} ${catStyle.softBorder} hover:brightness-95 transition-all truncate text-[11px] leading-tight cursor-pointer`}
                        >
                          {timePrefix && (
                            <span className="font-semibold text-slate-600 mr-1 tabular-nums hidden sm:inline">
                              {timePrefix}
                            </span>
                          )}
                          <span className="font-medium text-slate-800">{ev.title}</span>
                        </button>
                      );
                    })}

                    {hiddenCount > 0 && (
                      <button
                        type="button"
                        onClick={() => setSelectedDayModal({ date, events: dayEvents })}
                        className="w-full text-left px-1.5 py-0.5 text-[11px] font-semibold text-blue-600 hover:text-blue-800 hover:underline cursor-pointer"
                      >
                        +{hiddenCount} more
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        /* Agenda View */
        <div className="bg-white rounded-2xl border border-slate-200/80 overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200/80 flex items-center justify-between gap-3">
            <h3 className="text-sm font-bold text-slate-800">
              {agendaScope === 'upcoming' ? 'Upcoming Schedule' : 'Past Events'}
            </h3>
            <div className="inline-flex bg-slate-100 p-0.5 rounded-lg border border-slate-200/80">
              <button
                type="button"
                onClick={() => setAgendaScope('upcoming')}
                className={`px-3 py-1 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                  agendaScope === 'upcoming'
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Upcoming
              </button>
              <button
                type="button"
                onClick={() => setAgendaScope('past')}
                className={`px-3 py-1 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                  agendaScope === 'past'
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Past
              </button>
            </div>
          </div>

          {agendaGroups.length === 0 ? (
            <div className="p-12 text-center space-y-3">
              <CalendarIcon className="w-8 h-8 text-slate-300 mx-auto" />
              <div className="text-sm font-semibold text-slate-700">
                No {agendaScope} events match your current filters
              </div>
              <p className="text-xs text-slate-500 max-w-sm mx-auto">
                {canManageEvents
                  ? 'Create a new event to populate the organization calendar and dashboard.'
                  : 'Check back soon or clear your category and search filters.'}
              </p>
              {canManageEvents && agendaScope === 'upcoming' && (
                <button
                  type="button"
                  onClick={() => openNewEventModal()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-semibold cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Create Event</span>
                </button>
              )}
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {agendaGroups.map(group => {
                const isGroupToday = group.dateKey === todayKey;
                return (
                  <div
                    key={group.dateKey}
                    className="p-4 sm:p-5 flex flex-col sm:flex-row gap-4"
                  >
                    {/* Date Rail */}
                    <div className="sm:w-28 shrink-0 flex sm:flex-col items-baseline sm:items-start gap-2 sm:gap-0.5">
                      <span
                        className={`text-[11px] font-semibold uppercase tracking-wider ${
                          isGroupToday ? 'text-blue-600' : 'text-slate-400'
                        }`}
                      >
                        {isGroupToday
                          ? 'Today'
                          : group.dateObj.toLocaleDateString('en-US', { weekday: 'short' })}
                      </span>
                      <span className="text-lg font-bold text-slate-900 tabular-nums leading-tight">
                        {group.dateObj.toLocaleDateString('en-US', {
                          month: 'short',
                          day: 'numeric',
                        })}
                      </span>
                      <span className="text-[11px] text-slate-400 tabular-nums">
                        {group.dateObj.getFullYear()}
                      </span>
                    </div>

                    {/* Day Events */}
                    <div className="flex-1 space-y-2.5 min-w-0">
                      {group.items.map(ev => {
                        const catStyle = getCategoryStyle(ev.category);
                        const loc = getDisplayLocation(ev);
                        return (
                          <div
                            key={ev.id}
                            onClick={() => {
                              setConfirmDeleteId(null);
                              setSelectedEvent(ev);
                            }}
                            className={`p-3.5 rounded-xl border border-slate-200/80 border-l-[3px] ${catStyle.bar} bg-white hover:bg-slate-50/70 transition-colors cursor-pointer flex flex-col sm:flex-row sm:items-center justify-between gap-3`}
                          >
                            <div className="min-w-0 space-y-1">
                              <div className="flex items-center gap-2 flex-wrap">
                                <h4 className="text-sm font-bold text-slate-900 truncate">
                                  {ev.title}
                                </h4>
                                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500">
                                  <span className={`w-1.5 h-1.5 rounded-full ${catStyle.dot}`} />
                                  <span>{ev.category || 'General'}</span>
                                </span>
                              </div>

                              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
                                <span className="inline-flex items-center gap-1.5 tabular-nums">
                                  <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                  <span>{formatEventTimeRange(ev)}</span>
                                </span>
                                {loc.primary && (
                                  <span className="inline-flex items-center gap-1.5 truncate max-w-md">
                                    <MapPin className="w-3.5 h-3.5 shrink-0 text-slate-400" />
                                    <span className="truncate">{loc.primary}</span>
                                  </span>
                                )}
                              </div>
                            </div>

                            <div
                              className="flex items-center gap-1.5 shrink-0"
                              onClick={e => e.stopPropagation()}
                            >
                              <button
                                type="button"
                                onClick={() => handleDownloadSingleEventIcs(ev)}
                                title="Download .ics file"
                                className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 text-xs font-medium inline-flex items-center gap-1 transition-colors cursor-pointer"
                              >
                                <Download className="w-3.5 h-3.5" />
                                <span>.ics</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setConfirmDeleteId(null);
                                  setSelectedEvent(ev);
                                }}
                                className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 text-xs font-semibold transition-colors cursor-pointer"
                              >
                                Details
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Day Overflow Modal */}
      {selectedDayModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4"
          onClick={() => setSelectedDayModal(null)}
        >
          <div
            className="bg-white rounded-2xl shadow-xl border border-slate-200 w-full max-w-md overflow-hidden"
            onClick={e => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  {selectedDayModal.date.toLocaleDateString('en-US', {
                    weekday: 'long',
                    month: 'long',
                    day: 'numeric',
                  })}
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  {selectedDayModal.events.length} scheduled events
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedDayModal(null)}
                aria-label="Close day events"
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-2 max-h-[65vh] overflow-y-auto">
              {selectedDayModal.events.map(ev => {
                const catStyle = getCategoryStyle(ev.category);
                return (
                  <button
                    key={ev.id}
                    type="button"
                    onClick={() => {
                      setSelectedDayModal(null);
                      setConfirmDeleteId(null);
                      setSelectedEvent(ev);
                    }}
                    className={`w-full text-left p-3 rounded-xl border border-slate-200 border-l-[3px] ${catStyle.bar} hover:bg-slate-50 transition-colors cursor-pointer`}
                  >
                    <div className="text-xs font-bold text-slate-900">{ev.title}</div>
                    <div className="text-[11px] text-slate-500 mt-0.5 flex items-center gap-2 tabular-nums">
                      <span>{formatEventTimeRange(ev)}</span>
                      <span>•</span>
                      <span>{ev.category || 'General'}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Event Detail Modal (All Users View + Admin Edit/Delete) */}
      {selectedEvent && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4"
          onClick={() => {
            setSelectedEvent(null);
            setConfirmDeleteId(null);
          }}
        >
          <div
            className="bg-white rounded-2xl shadow-xl border border-slate-200 w-full max-w-lg max-h-[90vh] flex flex-col overflow-hidden"
            onClick={e => e.stopPropagation()}
          >
            {/* Header */}
            <div className="px-6 py-4 border-b border-slate-100 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 mb-1">
                  <span
                    className={`w-2 h-2 rounded-full ${getCategoryStyle(selectedEvent.category).dot}`}
                  />
                  <span>{selectedEvent.category || 'General'}</span>
                </div>
                <h3 className="text-lg font-bold text-slate-900 leading-snug break-words">
                  {selectedEvent.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSelectedEvent(null);
                  setConfirmDeleteId(null);
                }}
                aria-label="Close event details"
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 shrink-0 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Body */}
            <div className="p-6 space-y-5 overflow-y-auto flex-1">
              {/* Date & Time */}
              <div className="flex items-start gap-2.5">
                <Clock className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
                <div>
                  <div className="text-xs font-semibold text-slate-800">
                    {formatEventDateRange(selectedEvent)}
                  </div>
                  <div className="text-xs text-slate-500 mt-0.5 tabular-nums">
                    {formatEventTimeRange(selectedEvent)}
                  </div>
                </div>
              </div>

              {/* Location */}
              {(() => {
                const loc = getDisplayLocation(selectedEvent);
                if (!loc.primary) return null;
                return (
                  <div className="flex items-start gap-2.5">
                    <MapPin className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-800 break-words">
                        {loc.primary}
                      </div>
                      {loc.secondary && (
                        <div className="text-[11px] text-slate-500 mt-0.5 break-words">
                          {loc.secondary}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })()}

              {/* Description */}
              {selectedEvent.description && (
                <div className="flex items-start gap-2.5 pt-1 border-t border-slate-100">
                  <AlignLeft className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                  <p className="text-xs text-slate-700 whitespace-pre-wrap leading-relaxed break-words">
                    {selectedEvent.description}
                  </p>
                </div>
              )}

              {/* Add to Personal Calendar Actions (All Users) */}
              <div className="pt-3 border-t border-slate-100 space-y-2">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Add to Your Calendar
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => handleDownloadSingleEventIcs(selectedEvent)}
                    className="px-3 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Download .ics</span>
                  </button>
                  <a
                    href={getGoogleCalendarQuickAddUrl(selectedEvent)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-3 py-2 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
                  >
                    <span>Google Calendar</span>
                    <ExternalLink className="w-3 h-3 text-slate-400" />
                  </a>
                  <a
                    href={getOutlookQuickAddUrl(selectedEvent)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-3 py-2 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
                  >
                    <span>Outlook</span>
                    <ExternalLink className="w-3 h-3 text-slate-400" />
                  </a>
                </div>
              </div>
            </div>

            {/* Admin Footer */}
            {canManageEvents && (
              <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-200/80 flex items-center justify-between gap-2">
                {confirmDeleteId === selectedEvent.id ? (
                  <div className="w-full flex items-center justify-between gap-3">
                    <span className="text-xs font-semibold text-rose-700">
                      Permanently delete this event?
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        disabled={deletingEvent}
                        className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 text-xs font-semibold cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteEvent(selectedEvent.id)}
                        disabled={deletingEvent}
                        className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold cursor-pointer"
                      >
                        {deletingEvent ? 'Deleting...' : 'Confirm Delete'}
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(selectedEvent.id)}
                      className="px-3 py-1.5 rounded-lg text-rose-600 hover:bg-rose-50 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Delete</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditEventModal(selectedEvent)}
                      className="px-3.5 py-1.5 rounded-lg bg-white hover:bg-slate-100 text-slate-800 border border-slate-200 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <Edit2 className="w-3.5 h-3.5" />
                      <span>Edit Event</span>
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Admin Create / Edit Event Modal */}
      {editorModalOpen && canManageEvents && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4"
          onClick={() => setEditorModalOpen(false)}
        >
          <div
            className="bg-white rounded-2xl shadow-xl border border-slate-200 w-full max-w-2xl max-h-[92vh] flex flex-col overflow-hidden"
            onClick={e => e.stopPropagation()}
          >
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                {editingEvent ? 'Edit Event' : 'Create Calendar Event'}
              </h3>
              <button
                type="button"
                onClick={() => setEditorModalOpen(false)}
                aria-label="Close event editor"
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveEvent} className="flex flex-col flex-1 overflow-hidden">
              <div className="p-6 space-y-4 overflow-y-auto flex-1">
                {/* Title & Category */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Event Title *
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={200}
                      value={formState.title}
                      onChange={e => setFormState({ ...formState, title: e.target.value })}
                      placeholder="e.g. Spring Concert Dress Rehearsal"
                      className="w-full px-3.5 py-2 bg-white border border-slate-200 rounded-xl text-xs text-slate-800 outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1 flex items-center gap-1">
                      <Tag className="w-3 h-3 text-slate-400" />
                      <span>Category</span>
                    </label>
                    <select
                      value={formState.category}
                      onChange={e => setFormState({ ...formState, category: e.target.value })}
                      className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs text-slate-800 outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer"
                    >
                      {CALENDAR_CATEGORIES.map(c => (
                        <option key={c.name} value={c.name}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* All-Day Toggle */}
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={formState.isAllDay}
                    onChange={e => setFormState({ ...formState, isAllDay: e.target.checked })}
                    className="w-4 h-4 rounded border-slate-300 text-blue-600 cursor-pointer"
                  />
                  <span>All-day event</span>
                </label>

                {/* Date & Time Inputs */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="grid grid-cols-2 gap-2">
                    <div className={formState.isAllDay ? 'col-span-2' : ''}>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Start Date *
                      </label>
                      <input
                        type="date"
                        required
                        value={formState.startDate}
                        onChange={e => {
                          const nextStart = e.target.value;
                          setFormState(prev => ({
                            ...prev,
                            startDate: nextStart,
                            endDate: prev.endDate < nextStart ? nextStart : prev.endDate,
                          }));
                        }}
                        className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs text-slate-800 outline-none focus:ring-2 focus:ring-blue-500"
                      />
                    </div>
                    {!formState.isAllDay && (
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Start Time *
                        </label>
                        <input
                          type="time"
                          required
                          value={formState.startTime}
                          onChange={e => setFormState({ ...formState, startTime: e.target.value })}
                          className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs text-slate-800 outline-none focus:ring-2 focus:ring-blue-500"
                        />
                      </div>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div className={formState.isAllDay ? 'col-span-2' : ''}>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        End Date *
                      </label>
                      <input
                        type="date"
                        required
                        min={formState.startDate}
                        value={formState.endDate}
                        onChange={e => setFormState({ ...formState, endDate: e.target.value })}
                        className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs text-slate-800 outline-none focus:ring-2 focus:ring-blue-500"
                      />
                    </div>
                    {!formState.isAllDay && (
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          End Time *
                        </label>
                        <input
                          type="time"
                          required
                          value={formState.endTime}
                          onChange={e => setFormState({ ...formState, endTime: e.target.value })}
                          className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs text-slate-800 outline-none focus:ring-2 focus:ring-blue-500"
                        />
                      </div>
                    )}
                  </div>
                </div>

                {/* Location Fields */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Venue / Location Name
                    </label>
                    <input
                      type="text"
                      value={formState.location}
                      onChange={e => setFormState({ ...formState, location: e.target.value })}
                      placeholder="e.g. Main Auditorium, Band Room"
                      className="w-full px-3.5 py-2 bg-white border border-slate-200 rounded-xl text-xs text-slate-800 outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Street Address (Optional)
                    </label>
                    <input
                      type="text"
                      value={formState.locationAddress}
                      onChange={e =>
                        setFormState({ ...formState, locationAddress: e.target.value })
                      }
                      placeholder="e.g. 100 School Dr, City, ST"
                      className="w-full px-3.5 py-2 bg-white border border-slate-200 rounded-xl text-xs text-slate-800 outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                </div>

                {/* Description */}
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Description / Notes
                  </label>
                  <textarea
                    rows={3}
                    value={formState.description}
                    onChange={e => setFormState({ ...formState, description: e.target.value })}
                    placeholder="Call times, attire, parking instructions, or volunteer sign-up notes..."
                    className="w-full px-3.5 py-2 bg-white border border-slate-200 rounded-xl text-xs text-slate-800 outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>

              <div className="px-6 py-4 bg-slate-50 border-t border-slate-200/80 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditorModalOpen(false)}
                  disabled={savingEvent}
                  className="px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 text-xs font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingEvent}
                  className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:bg-blue-400 text-white text-xs font-semibold shadow-xs cursor-pointer"
                >
                  {savingEvent
                    ? 'Saving...'
                    : editingEvent
                    ? 'Save Changes'
                    : 'Create Event'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Subscribe to Calendar Feed Modal (All Users) */}
      {subscribeModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4"
          onClick={() => setSubscribeModalOpen(false)}
        >
          <div
            className="bg-white rounded-2xl shadow-xl border border-slate-200 w-full max-w-lg overflow-hidden"
            onClick={e => e.stopPropagation()}
          >
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Rss className="w-4 h-4 text-amber-600" />
                <h3 className="text-base font-bold text-slate-900">
                  Subscribe to {calendarName}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSubscribeModalOpen(false)}
                aria-label="Close subscribe modal"
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-5">
              <p className="text-xs text-slate-600 leading-relaxed">
                Subscribe to receive automatic updates in your personal calendar app whenever events are added or updated.
              </p>

              {/* Direct Subscribe Buttons */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <a
                  href={googleSubscribeUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-4 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold flex items-center justify-between transition-colors"
                >
                  <span>Google Calendar</span>
                  <ExternalLink className="w-3.5 h-3.5 text-slate-400" />
                </a>
                <a
                  href={outlookSubscribeUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-4 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold flex items-center justify-between transition-colors"
                >
                  <span>Outlook / Microsoft 365</span>
                  <ExternalLink className="w-3.5 h-3.5 text-slate-400" />
                </a>
                <a
                  href={webcalUrl}
                  className="px-4 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold flex items-center justify-between transition-colors"
                >
                  <span>Apple Calendar (webcal)</span>
                  <ExternalLink className="w-3.5 h-3.5 text-slate-400" />
                </a>
                <a
                  href={getCalendarExportUrl()}
                  download
                  className="px-4 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold flex items-center justify-between transition-colors"
                >
                  <span>Download Full .ics</span>
                  <Download className="w-3.5 h-3.5 text-slate-400" />
                </a>
              </div>

              {/* Manual Copy Feed URL */}
              <div className="space-y-1.5 pt-2 border-t border-slate-100">
                <label className="block text-xs font-semibold text-slate-700">
                  iCalendar (.ics) Feed URL
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={feedUrl}
                    className="flex-1 px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-[11px] font-mono text-slate-700 outline-none select-all"
                  />
                  <button
                    type="button"
                    onClick={() => void handleCopyFeedUrl()}
                    className="px-3.5 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
                  >
                    {copiedUrl ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedUrl ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>
                <p className="text-[11px] text-slate-500">
                  In Google Calendar: <strong>Other calendars (+) &rarr; From URL</strong>. In Outlook: <strong>Add calendar &rarr; Subscribe from web</strong>.
                </p>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
