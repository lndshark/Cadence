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
  Users,
  UserCheck,
  UserPlus,
  UserMinus,
  Paperclip,
} from 'lucide-react';
import { CalendarEvent, DocumentItem, SiteSettings, User, VolunteerSlot, VolunteerSlotInput } from '../types/ledger';
import { DocumentAttachmentPicker, DocumentAttachmentsList } from './DocumentAttachments';
import {
  apiCreateCalendarEvent,
  apiUpdateCalendarEvent,
  apiDeleteCalendarEvent,
  apiVolunteerSignup,
  apiVolunteerUnsignup,
  apiAdminRemoveVolunteerSignup,
  getCalendarFeedUrl,
  getCalendarExportUrl,
  getSingleEventIcsUrl,
} from '../services/api';
import {
  canManageEvents as canManageEventsRole,
  canManageVolunteers as canManageVolunteersRole,
  canManageEventAttachments as canManageEventAttachmentsRole,
  canManageDocuments as canManageDocumentsRole,
} from '../utils/permissions';
import { VolunteerShiftsModal } from './VolunteerShiftsModal';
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
  onEventUpdated?: (updatedEvent: CalendarEvent) => void;
  documents?: DocumentItem[];
  onDocumentsChanged?: () => Promise<void> | void;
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

interface VolunteerSlotFormRow {
  localKey: string;
  id?: string | null;
  roleTitle: string;
  shiftTime: string;
  spotsNeeded: number;
  notes: string;
  existingSignupCount?: number;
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
  volunteerEnabled: boolean;
  volunteerInstructions: string;
  volunteerSlots: VolunteerSlotFormRow[];
  attachmentIds: string[];
}

function makeDefaultVolunteerSlot(roleTitle = 'General Volunteer', spotsNeeded = 4): VolunteerSlotFormRow {
  return {
    localKey: `new_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    id: null,
    roleTitle,
    shiftTime: '',
    spotsNeeded,
    notes: '',
    existingSignupCount: 0,
  };
}

function buildInitialFormState(editingEvent?: CalendarEvent | null, presetDateStr?: string): EventFormState {
  if (editingEvent) {
    const mappedSlots: VolunteerSlotFormRow[] = (editingEvent.volunteerSlots || []).map((slot, idx) => ({
      localKey: slot.id || `slot_${idx}`,
      id: slot.id,
      roleTitle: slot.roleTitle || 'General Volunteer',
      shiftTime: slot.shiftTime || '',
      spotsNeeded: slot.spotsNeeded || 1,
      notes: slot.notes || '',
      existingSignupCount: slot.filledCount || 0,
    }));

    const volunteerFields = {
      volunteerEnabled: Boolean(editingEvent.volunteerEnabled),
      volunteerInstructions: editingEvent.volunteerInstructions || '',
      volunteerSlots:
        mappedSlots.length > 0
          ? mappedSlots
          : editingEvent.volunteerEnabled
          ? [makeDefaultVolunteerSlot()]
          : [],
    };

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
        ...volunteerFields,
        attachmentIds: (editingEvent.attachments || []).map(a => a.id),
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
      ...volunteerFields,
      attachmentIds: (editingEvent.attachments || []).map(a => a.id),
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
    volunteerEnabled: false,
    volunteerInstructions: '',
    volunteerSlots: [],
    attachmentIds: [],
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
  onEventUpdated,
  documents = [],
  onDocumentsChanged,
  onShowToast,
}) => {
  const canManageEvents = canManageEventsRole(activeUser);
  const canCoordVolunteers = canManageVolunteersRole(activeUser);
  const canAttachDocs = canManageEventAttachmentsRole(activeUser);
  const canUploadDocs = canManageDocumentsRole(activeUser);
  const volunteerSignupsEnabled =
    siteSettings.calendarEnabled !== false && siteSettings.volunteerSignupsEnabled !== false;
  const calendarName =
    siteSettings.calendarName?.trim() ||
    (siteSettings.title ? `${siteSettings.title} Calendar` : 'Organization Calendar');

  const [viewMode, setViewMode] = useState<'month' | 'agenda'>('month');
  const [agendaScope, setAgendaScope] = useState<'upcoming' | 'past'>('upcoming');
  const [currentDate, setCurrentDate] = useState<Date>(() => new Date());
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [volunteerFilter, setVolunteerFilter] = useState<'all' | 'open' | 'mine'>('all');

  // Modals
  const [selectedEvent, setSelectedEvent] = useState<CalendarEvent | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingEvent, setDeletingEvent] = useState(false);
  const [volunteerEditorEvent, setVolunteerEditorEvent] = useState<CalendarEvent | null>(null);

  // Volunteer actions state
  const [volunteerBusySlotId, setVolunteerBusySlotId] = useState<string | null>(null);
  const [removingSignupId, setRemovingSignupId] = useState<string | null>(null);
  const [copiedVolEmails, setCopiedVolEmails] = useState(false);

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
      if (volunteerSignupsEnabled && volunteerFilter === 'open') {
        if (!ev.volunteerEnabled || !ev.volunteerSummary || ev.volunteerSummary.openSpots <= 0) {
          return false;
        }
      } else if (volunteerSignupsEnabled && volunteerFilter === 'mine') {
        if (!ev.volunteerEnabled || !ev.volunteerSummary?.isSignedUpByMe) {
          return false;
        }
      }
      if (!q) return true;
      const roleMatch = volunteerSignupsEnabled && (ev.volunteerSlots || []).some(
        slot =>
          slot.roleTitle.toLowerCase().includes(q) ||
          (slot.shiftTime || '').toLowerCase().includes(q)
      );
      return (
        ev.title.toLowerCase().includes(q) ||
        (ev.description || '').toLowerCase().includes(q) ||
        (ev.location || '').toLowerCase().includes(q) ||
        (ev.locationAddress || '').toLowerCase().includes(q) ||
        cat.toLowerCase().includes(q) ||
        roleMatch
      );
    });
  }, [events, searchQuery, selectedCategory, volunteerFilter, volunteerSignupsEnabled]);

  const volunteerStats = useMemo(() => {
    const nowMs = Date.now();
    let openEvents = 0;
    let myEvents = 0;
    for (const ev of events) {
      if (!ev.volunteerEnabled || !ev.volunteerSummary) continue;
      const isUpcoming = getEventLocalBounds(ev).endMs >= nowMs;
      if (ev.volunteerSummary.isSignedUpByMe && isUpcoming) myEvents++;
      if (ev.volunteerSummary.openSpots > 0 && isUpcoming) openEvents++;
    }
    return { openEvents, myEvents };
  }, [events]);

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

      const effectiveVolunteerEnabled = volunteerSignupsEnabled
        ? formState.volunteerEnabled
        : Boolean(editingEvent?.volunteerEnabled);

      const normalizedVolunteerSlots: VolunteerSlotInput[] = volunteerSignupsEnabled
        ? formState.volunteerEnabled
          ? formState.volunteerSlots
              .filter(s => s.roleTitle.trim().length > 0)
              .map((s, idx) => ({
                id: s.id || null,
                roleTitle: s.roleTitle.trim(),
                shiftTime: s.shiftTime.trim() || null,
                spotsNeeded: Math.max(1, Math.min(200, Math.round(Number(s.spotsNeeded) || 1))),
                notes: s.notes.trim() || null,
                sortOrder: idx,
              }))
          : []
        : (editingEvent?.volunteerSlots || []).map((s, idx) => ({
            id: s.id,
            roleTitle: s.roleTitle,
            shiftTime: s.shiftTime || null,
            spotsNeeded: s.spotsNeeded,
            notes: s.notes || null,
            sortOrder: idx,
          }));

      if (volunteerSignupsEnabled && formState.volunteerEnabled && normalizedVolunteerSlots.length === 0) {
        onShowToast('Add at least one volunteer role with a title, or disable volunteer signup.', 'error');
        setSavingEvent(false);
        return;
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
        volunteerEnabled: effectiveVolunteerEnabled,
        volunteerInstructions: volunteerSignupsEnabled
          ? formState.volunteerEnabled
            ? formState.volunteerInstructions.trim() || null
            : null
          : editingEvent?.volunteerInstructions || null,
        volunteerSlots: normalizedVolunteerSlots,
        attachmentIds: formState.attachmentIds,
      };

      if (editingEvent) {
        await apiUpdateCalendarEvent(editingEvent.id, payload);
        onShowToast(`Updated "${payload.title}".`, 'success');
      } else {
        await apiCreateCalendarEvent(payload);
        onShowToast(`Created "${payload.title}".`, 'success');
      }

      setEditorModalOpen(false);
      await onDocumentsChanged?.();
      setEditingEvent(null);
      await onEventsChanged();
    } catch (err: any) {
      onShowToast(err.message || 'Failed to save event.', 'error');
    } finally {
      setSavingEvent(false);
    }
  };

  const handleToggleVolunteerSignup = async (ev: CalendarEvent, slot: VolunteerSlot) => {
    if (volunteerBusySlotId) return;
    setVolunteerBusySlotId(slot.id);
    try {
      const updated = slot.isSignedUpByMe
        ? await apiVolunteerUnsignup(ev.id, slot.id)
        : await apiVolunteerSignup(ev.id, slot.id);
      if (onEventUpdated) {
        onEventUpdated(updated);
      } else {
        await onEventsChanged();
      }
      setSelectedEvent(prev => (prev && prev.id === updated.id ? updated : prev));
      onShowToast(
        slot.isSignedUpByMe
          ? `Cancelled volunteer signup for ${slot.roleTitle}.`
          : `Signed up as ${slot.roleTitle} for ${ev.title}.`,
        slot.isSignedUpByMe ? 'info' : 'success'
      );
    } catch (err: any) {
      onShowToast(err.message || 'Could not update volunteer signup.', 'error');
    } finally {
      setVolunteerBusySlotId(null);
    }
  };

  const handleAdminRemoveVolunteer = async (
    ev: CalendarEvent,
    signupId: string,
    volunteerName: string
  ) => {
    if (!canCoordVolunteers || removingSignupId) return;
    setRemovingSignupId(signupId);
    try {
      const updated = await apiAdminRemoveVolunteerSignup(ev.id, signupId);
      if (onEventUpdated) {
        onEventUpdated(updated);
      } else {
        await onEventsChanged();
      }
      setSelectedEvent(prev => (prev && prev.id === updated.id ? updated : prev));
      onShowToast(`Removed ${volunteerName} from volunteer roster.`, 'info');
    } catch (err: any) {
      onShowToast(err.message || 'Failed to remove volunteer.', 'error');
    } finally {
      setRemovingSignupId(null);
    }
  };

  const handleCopyVolunteerEmails = async (ev: CalendarEvent) => {
    const emailSet = new Set<string>();
    for (const slot of ev.volunteerSlots || []) {
      for (const vol of slot.volunteers || []) {
        if (vol.volunteerEmail && vol.volunteerEmail.trim()) {
          emailSet.add(vol.volunteerEmail.trim());
        }
      }
    }
    const list = Array.from(emailSet);
    if (list.length === 0) {
      onShowToast('No volunteer email addresses available for this event.', 'info');
      return;
    }
    try {
      await navigator.clipboard.writeText(list.join(', '));
      setCopiedVolEmails(true);
      onShowToast(`Copied ${list.length} volunteer email${list.length === 1 ? '' : 's'}.`, 'success');
      setTimeout(() => setCopiedVolEmails(false), 2000);
    } catch {
      onShowToast('Unable to copy emails automatically.', 'info');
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
      <div className="bg-white rounded-2xl border border-slate-200/80 p-3.5 space-y-2.5">
        <div className="flex flex-col lg:flex-row lg:items-center gap-3">
          <div className="relative lg:w-72 shrink-0">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder="Search events, venues, volunteer roles..."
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

          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 lg:pb-0 flex-1">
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

          {/* Volunteer Quick Filter */}
          {volunteerSignupsEnabled && (
            <div className="inline-flex bg-slate-100 p-0.5 rounded-lg border border-slate-200/80 shrink-0 self-start lg:self-auto">
              <button
                type="button"
                onClick={() => setVolunteerFilter('all')}
                className={`px-2.5 py-1 rounded-md text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                  volunteerFilter === 'all'
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                All
              </button>
              <button
                type="button"
                onClick={() => setVolunteerFilter('open')}
                className={`px-2.5 py-1 rounded-md text-xs font-semibold whitespace-nowrap inline-flex items-center gap-1 transition-colors cursor-pointer ${
                  volunteerFilter === 'open'
                    ? 'bg-white text-blue-700 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Users className="w-3 h-3" />
                <span>Needs Volunteers</span>
                {volunteerStats.openEvents > 0 && (
                  <span className="tabular-nums opacity-75">({volunteerStats.openEvents})</span>
                )}
              </button>
              <button
                type="button"
                onClick={() => setVolunteerFilter('mine')}
                className={`px-2.5 py-1 rounded-md text-xs font-semibold whitespace-nowrap inline-flex items-center gap-1 transition-colors cursor-pointer ${
                  volunteerFilter === 'mine'
                    ? 'bg-white text-emerald-700 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <UserCheck className="w-3 h-3" />
                <span>My Signups</span>
                {volunteerStats.myEvents > 0 && (
                  <span className="tabular-nums opacity-75">({volunteerStats.myEvents})</span>
                )}
              </button>
            </div>
          )}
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
                      const volSummary =
                        volunteerSignupsEnabled && ev.volunteerEnabled ? ev.volunteerSummary : null;
                      const isVolMine = Boolean(volSummary?.isSignedUpByMe);
                      const hasVolOpen = Boolean(volSummary && volSummary.openSpots > 0);
                      const tooltipSuffix = isVolMine
                        ? ' · Signed up to volunteer'
                        : hasVolOpen
                        ? ` · ${volSummary?.openSpots} volunteer spot${volSummary?.openSpots === 1 ? '' : 's'} open`
                        : '';
                      return (
                        <button
                          key={ev.id}
                          type="button"
                          onClick={() => {
                            setConfirmDeleteId(null);
                            setSelectedEvent(ev);
                          }}
                          title={`${ev.title}${timePrefix ? ` (${timePrefix})` : ''}${tooltipSuffix}`}
                          className={`w-full text-left px-1.5 py-1 rounded-md border border-l-[3px] ${catStyle.bar} ${catStyle.softBg} ${catStyle.softBorder} hover:brightness-95 transition-all flex items-center justify-between gap-1 text-[11px] leading-tight cursor-pointer`}
                        >
                          <span className="truncate min-w-0">
                            {timePrefix && (
                              <span className="font-semibold text-slate-600 mr-1 tabular-nums hidden sm:inline">
                                {timePrefix}
                              </span>
                            )}
                            <span className="font-medium text-slate-800">{ev.title}</span>
                          </span>
                          {isVolMine ? (
                            <UserCheck className="w-3 h-3 text-emerald-600 shrink-0" />
                          ) : hasVolOpen ? (
                            <Users className="w-3 h-3 text-blue-600 shrink-0" />
                          ) : null}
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
                        const slots =
                          volunteerSignupsEnabled && ev.volunteerEnabled ? ev.volunteerSlots || [] : [];
                        const volSummary =
                          volunteerSignupsEnabled && ev.volunteerEnabled ? ev.volunteerSummary : null;
                        const singleSlot = slots.length === 1 ? slots[0] : null;
                        const isPast = getEventLocalBounds(ev).endMs < Date.now();
                        const isSingleBusy = Boolean(singleSlot && volunteerBusySlotId === singleSlot.id);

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

                              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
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
                                {volSummary && volSummary.totalSpots > 0 && (
                                  <span className="inline-flex items-center gap-1.5 tabular-nums">
                                    <Users className="w-3.5 h-3.5 shrink-0 text-slate-400" />
                                    <span>
                                      Volunteers: {volSummary.filledSpots}/{volSummary.totalSpots}
                                    </span>
                                    {volSummary.isSignedUpByMe && (
                                      <span className="text-emerald-700 font-semibold">
                                        · You&apos;re signed up
                                      </span>
                                    )}
                                  </span>
                                )}
                                {(ev.attachments?.length || 0) > 0 && (
                                  <span className="inline-flex items-center gap-1 tabular-nums text-slate-500">
                                    <Paperclip className="w-3.5 h-3.5 shrink-0 text-slate-400" />
                                    <span>
                                      {ev.attachments!.length}{' '}
                                      {ev.attachments!.length === 1 ? 'file' : 'files'}
                                    </span>
                                  </span>
                                )}
                              </div>
                            </div>

                            <div
                              className="flex items-center gap-1.5 shrink-0"
                              onClick={e => e.stopPropagation()}
                            >
                              {!isPast && singleSlot && (
                                singleSlot.isSignedUpByMe ? (
                                  <button
                                    type="button"
                                    disabled={isSingleBusy}
                                    onClick={() => void handleToggleVolunteerSignup(ev, singleSlot)}
                                    className="px-2.5 py-1.5 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200 text-emerald-700 text-xs font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                                  >
                                    <UserMinus className="w-3.5 h-3.5" />
                                    <span>{isSingleBusy ? 'Updating...' : 'Cancel Signup'}</span>
                                  </button>
                                ) : singleSlot.spotsRemaining > 0 ? (
                                  <button
                                    type="button"
                                    disabled={isSingleBusy}
                                    onClick={() => void handleToggleVolunteerSignup(ev, singleSlot)}
                                    className="px-2.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:bg-blue-400 text-white text-xs font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                                  >
                                    <UserPlus className="w-3.5 h-3.5" />
                                    <span>{isSingleBusy ? 'Signing up...' : 'Volunteer'}</span>
                                  </button>
                                ) : (
                                  <span className="px-2 text-xs font-medium text-slate-400 whitespace-nowrap shrink-0">
                                    Vol. Full
                                  </span>
                                )
                              )}
                              {!isPast && !singleSlot && volSummary && volSummary.totalSpots > 0 && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setConfirmDeleteId(null);
                                    setSelectedEvent(ev);
                                  }}
                                  className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                                    volSummary.isSignedUpByMe
                                      ? 'border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                                      : volSummary.openSpots > 0
                                      ? 'bg-blue-600 hover:bg-blue-700 text-white'
                                      : 'border border-slate-200 bg-white text-slate-500 hover:bg-slate-50'
                                  }`}
                                >
                                  {volSummary.isSignedUpByMe ? (
                                    <UserCheck className="w-3.5 h-3.5" />
                                  ) : (
                                    <UserPlus className="w-3.5 h-3.5" />
                                  )}
                                  <span className="tabular-nums">
                                    {volSummary.isSignedUpByMe
                                      ? 'Volunteering'
                                      : volSummary.openSpots > 0
                                      ? `Volunteer (${volSummary.openSpots})`
                                      : 'Volunteers Full'}
                                  </span>
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => handleDownloadSingleEventIcs(ev)}
                                title="Download .ics file"
                                className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 text-xs font-medium inline-flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap shrink-0"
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
                                className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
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
          className="fixed inset-0 z-50 bg-slate-950/45 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={() => setSelectedDayModal(null)}
          role="dialog"
          aria-modal="true"
        >
          <div
            className="bg-white rounded-2xl shadow-2xl border border-slate-200/80 w-full max-w-md overflow-hidden"
            onClick={e => e.stopPropagation()}
          >
            <div className="px-6 pt-5 pb-4 border-b border-slate-100 flex items-start justify-between gap-4">
              <div>
                <h3 className="text-base font-semibold tracking-tight text-slate-900">
                  {selectedDayModal.date.toLocaleDateString('en-US', {
                    weekday: 'long',
                    month: 'long',
                    day: 'numeric',
                  })}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                  {selectedDayModal.events.length} scheduled {selectedDayModal.events.length === 1 ? 'event' : 'events'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedDayModal(null)}
                aria-label="Close day events"
                className="p-2 -mr-1.5 -mt-1 rounded-full text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="px-3 py-2.5 max-h-[65vh] overflow-y-auto divide-y divide-slate-100">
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
                    className="w-full text-left px-3 py-3 rounded-xl hover:bg-slate-50 transition-colors cursor-pointer flex items-start gap-3"
                  >
                    <span className={`w-2 h-2 rounded-full mt-1.5 shrink-0 ${catStyle.dot}`} />
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-medium text-slate-900 truncate">{ev.title}</div>
                      <div className="text-xs text-slate-500 mt-0.5 flex items-center gap-1.5 tabular-nums">
                        <span>{formatEventTimeRange(ev)}</span>
                        <span className="text-slate-300">&middot;</span>
                        <span className={catStyle.text}>{ev.category || 'General'}</span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Event Detail Modal (All Users View + Admin Edit/Delete) */}
      {selectedEvent && (() => {
        const catStyle = getCategoryStyle(selectedEvent.category);
        const startDateObj =
          selectedEvent.isAllDay && selectedEvent.startDateStr
            ? parseLocalDateStr(selectedEvent.startDateStr)
            : new Date(selectedEvent.start);
        const leafMonth = Number.isNaN(startDateObj.getTime())
          ? ''
          : startDateObj.toLocaleDateString('en-US', { month: 'short' });
        const leafDay = Number.isNaN(startDateObj.getTime())
          ? ''
          : String(startDateObj.getDate());
        const loc = getDisplayLocation(selectedEvent);
        const isPastEvent = getEventLocalBounds(selectedEvent).endMs < Date.now();

        return (
          <div
            className="fixed inset-0 z-50 bg-slate-950/45 backdrop-blur-[2px] flex items-center justify-center p-4"
            onClick={() => {
              setSelectedEvent(null);
              setConfirmDeleteId(null);
            }}
            role="dialog"
            aria-modal="true"
            aria-label={selectedEvent.title}
          >
            <div
              className="bg-white rounded-2xl shadow-2xl border border-slate-200/80 w-full max-w-xl max-h-[90vh] flex flex-col overflow-hidden"
              onClick={e => e.stopPropagation()}
            >
              {/* Subtle top category hairline */}
              <div className={`h-1 w-full shrink-0 ${catStyle.dot}`} aria-hidden="true" />

              {/* Editorial Header with Date Leaf */}
              <div className="px-7 pt-6 pb-5 border-b border-slate-100 flex items-start justify-between gap-4">
                <div className="flex items-start gap-4 min-w-0">
                  {leafMonth && leafDay && (
                    <div
                      className="w-13 shrink-0 rounded-xl border border-slate-200/90 bg-slate-50/70 py-1.5 text-center select-none"
                      aria-hidden="true"
                    >
                      <div className={`text-[11px] font-semibold leading-tight ${catStyle.text}`}>
                        {leafMonth}
                      </div>
                      <div className="text-xl font-bold text-slate-900 leading-tight tabular-nums mt-0.5">
                        {leafDay}
                      </div>
                    </div>
                  )}
                  <div className="min-w-0 pt-0.5">
                    <div className="flex items-center gap-2 text-xs text-slate-500">
                      <span className={`font-medium ${catStyle.text}`}>
                        {selectedEvent.category || 'General'}
                      </span>
                      {isPastEvent && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>Past event</span>
                        </>
                      )}
                    </div>
                    <h3 className="text-xl font-semibold tracking-tight text-slate-900 leading-snug text-balance break-words mt-1">
                      {selectedEvent.title}
                    </h3>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedEvent(null);
                    setConfirmDeleteId(null);
                  }}
                  aria-label="Close event details"
                  className="p-2 -mr-1.5 -mt-1 rounded-full text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors shrink-0 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Body */}
              <div className="px-7 py-6 space-y-6 overflow-y-auto flex-1">
                {/* Key Event Details (When & Where) */}
                <div className="space-y-3.5">
                  <div className="flex items-start gap-3.5">
                    <div className="w-9 h-9 rounded-xl bg-slate-50 border border-slate-200/70 flex items-center justify-center text-slate-500 shrink-0">
                      <Clock className="w-4 h-4" />
                    </div>
                    <div className="min-w-0 pt-0.5">
                      <div className="text-sm font-medium text-slate-900">
                        {formatEventDateRange(selectedEvent)}
                      </div>
                      <div className="text-xs text-slate-500 mt-0.5 tabular-nums">
                        {formatEventTimeRange(selectedEvent)}
                      </div>
                    </div>
                  </div>

                  {loc.primary && (
                    <div className="flex items-start gap-3.5">
                      <div className="w-9 h-9 rounded-xl bg-slate-50 border border-slate-200/70 flex items-center justify-center text-slate-500 shrink-0">
                        <MapPin className="w-4 h-4" />
                      </div>
                      <div className="min-w-0 pt-0.5">
                        <div className="text-sm font-medium text-slate-900 break-words">
                          {loc.primary}
                        </div>
                        {loc.secondary && (
                          <div className="text-xs text-slate-500 mt-0.5 break-words">
                            {loc.secondary}
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>

                {/* Event Description / Notes */}
                {selectedEvent.description && (
                  <div className="pt-5 border-t border-slate-100">
                    <p className="text-sm text-slate-600 whitespace-pre-wrap leading-relaxed break-words">
                      {selectedEvent.description}
                    </p>
                  </div>
                )}

                {/* Volunteer Signup Section */}
                {volunteerSignupsEnabled &&
                  selectedEvent.volunteerEnabled &&
                  (selectedEvent.volunteerSlots?.length || 0) > 0 && (() => {
                    const slots = selectedEvent.volunteerSlots || [];
                    const summary = selectedEvent.volunteerSummary;
                    const fillPct =
                      summary && summary.totalSpots > 0
                        ? Math.min(100, Math.round((summary.filledSpots / summary.totalSpots) * 100))
                        : 0;
                    const hasAnyVolunteerEmails =
                      canCoordVolunteers &&
                      slots.some(s => (s.volunteers || []).some(v => Boolean(v.volunteerEmail)));

                    return (
                      <div className="pt-5 border-t border-slate-100 space-y-3.5">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2 text-[13px] font-semibold text-slate-900">
                              <Users className="w-4 h-4 text-blue-600 shrink-0" />
                              <span>Volunteer Signup</span>
                            </div>
                            {summary && (
                              <div className="mt-1.5 space-y-1.5">
                                <div className="text-xs text-slate-500 tabular-nums flex flex-wrap items-center gap-x-2">
                                  <span>
                                    {summary.filledSpots} of {summary.totalSpots} spots filled
                                  </span>
                                  <span aria-hidden="true">·</span>
                                  <span
                                    className={
                                      summary.openSpots > 0
                                        ? 'text-blue-600 font-medium'
                                        : 'text-emerald-700 font-medium'
                                    }
                                  >
                                    {summary.openSpots > 0 ? `${summary.openSpots} open` : 'All filled'}
                                  </span>
                                  {summary.isSignedUpByMe && (
                                    <>
                                      <span aria-hidden="true">·</span>
                                      <span className="text-emerald-700 font-medium">
                                        You&apos;re signed up
                                      </span>
                                    </>
                                  )}
                                </div>
                                <div className="h-1.5 w-full max-w-[220px] rounded-full bg-slate-100 overflow-hidden">
                                  <div
                                    className={`h-full rounded-full transition-all duration-300 ${
                                      fillPct >= 100 ? 'bg-emerald-500' : 'bg-blue-600'
                                    }`}
                                    style={{ width: `${fillPct}%` }}
                                  />
                                </div>
                              </div>
                            )}
                          </div>

                          {hasAnyVolunteerEmails && (
                            <button
                              type="button"
                              onClick={() => void handleCopyVolunteerEmails(selectedEvent)}
                              className="px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                            >
                              {copiedVolEmails ? (
                                <Check className="w-3.5 h-3.5 text-emerald-600" />
                              ) : (
                                <Copy className="w-3.5 h-3.5 text-slate-400" />
                              )}
                              <span>{copiedVolEmails ? 'Copied' : 'Copy emails'}</span>
                            </button>
                          )}
                        </div>

                        {selectedEvent.volunteerInstructions && (
                          <p className="text-xs text-slate-600 leading-relaxed whitespace-pre-wrap break-words">
                            {selectedEvent.volunteerInstructions}
                          </p>
                        )}

                        <div className="divide-y divide-slate-100 border-t border-slate-100">
                          {slots.map(slot => {
                            const isBusy = volunteerBusySlotId === slot.id;
                            const volunteers = slot.volunteers || [];

                            return (
                              <div
                                key={slot.id}
                                className="py-3.5 flex flex-col sm:flex-row sm:items-start justify-between gap-3"
                              >
                                <div className="min-w-0 flex-1 space-y-1">
                                  <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                                    <span className="text-sm font-medium text-slate-900">
                                      {slot.roleTitle}
                                    </span>
                                    {slot.shiftTime && (
                                      <span className="text-xs text-slate-500 tabular-nums">
                                        · {slot.shiftTime}
                                      </span>
                                    )}
                                  </div>

                                  <div className="text-xs text-slate-500 tabular-nums flex flex-wrap items-center gap-x-1.5">
                                    <span>
                                      {slot.filledCount} / {slot.spotsNeeded} filled
                                    </span>
                                    {slot.isSignedUpByMe && (
                                      <>
                                        <span aria-hidden="true">·</span>
                                        <span className="text-emerald-700 font-medium inline-flex items-center gap-0.5">
                                          <Check className="w-3 h-3" />
                                          <span>Signed up</span>
                                        </span>
                                      </>
                                    )}
                                    {!slot.isSignedUpByMe && slot.spotsRemaining === 0 && (
                                      <>
                                        <span aria-hidden="true">·</span>
                                        <span className="text-slate-400">Full</span>
                                      </>
                                    )}
                                  </div>

                                  {slot.notes && (
                                    <p className="text-xs text-slate-500 leading-snug break-words">
                                      {slot.notes}
                                    </p>
                                  )}

                                  {volunteers.length > 0 && (
                                    <div className="pt-1">
                                      {canCoordVolunteers ? (
                                        <div className="space-y-1">
                                          {volunteers.map(vol => (
                                            <div
                                              key={vol.id}
                                              className="flex items-center justify-between gap-2 text-xs text-slate-600"
                                            >
                                              <span className="truncate">
                                                <span className="font-medium text-slate-800">
                                                  {vol.volunteerName}
                                                </span>
                                                {vol.isCurrentUser && (
                                                  <span className="text-emerald-700 font-medium ml-1">
                                                    (You)
                                                  </span>
                                                )}
                                                {vol.volunteerEmail && (
                                                  <span className="text-slate-400 ml-1.5">
                                                    {vol.volunteerEmail}
                                                  </span>
                                                )}
                                              </span>
                                              <button
                                                type="button"
                                                disabled={removingSignupId === vol.id}
                                                onClick={() =>
                                                  void handleAdminRemoveVolunteer(
                                                    selectedEvent,
                                                    vol.id,
                                                    vol.volunteerName
                                                  )
                                                }
                                                title={`Remove ${vol.volunteerName}`}
                                                aria-label={`Remove ${vol.volunteerName} from ${slot.roleTitle}`}
                                                className="p-1 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer shrink-0"
                                              >
                                                <X className="w-3.5 h-3.5" />
                                              </button>
                                            </div>
                                          ))}
                                        </div>
                                      ) : (
                                        <div className="text-xs text-slate-500">
                                          <span className="text-slate-400">Volunteers: </span>
                                          {volunteers.map((vol, idx) => (
                                            <span key={vol.id}>
                                              {idx > 0 ? ', ' : ''}
                                              <span
                                                className={
                                                  vol.isCurrentUser
                                                    ? 'font-medium text-emerald-700'
                                                    : 'text-slate-700'
                                                }
                                              >
                                                {vol.volunteerName}
                                                {vol.isCurrentUser ? ' (You)' : ''}
                                              </span>
                                            </span>
                                          ))}
                                        </div>
                                      )}
                                    </div>
                                  )}
                                </div>

                                <div className="shrink-0 flex items-center sm:pt-0.5">
                                  {isPastEvent ? (
                                    <span className="text-xs text-slate-400 whitespace-nowrap">
                                      Ended
                                    </span>
                                  ) : slot.isSignedUpByMe ? (
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() =>
                                        void handleToggleVolunteerSignup(selectedEvent, slot)
                                      }
                                      className="px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200 text-slate-700 text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                                    >
                                      <UserMinus className="w-3.5 h-3.5" />
                                      <span>{isBusy ? 'Cancelling...' : 'Cancel'}</span>
                                    </button>
                                  ) : slot.spotsRemaining > 0 ? (
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() =>
                                        void handleToggleVolunteerSignup(selectedEvent, slot)
                                      }
                                      className="px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:bg-blue-400 text-white text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                                    >
                                      <UserPlus className="w-3.5 h-3.5" />
                                      <span>{isBusy ? 'Signing up...' : 'Sign up'}</span>
                                    </button>
                                  ) : (
                                    <span className="text-xs text-slate-400 whitespace-nowrap shrink-0">
                                      Full
                                    </span>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })()}

                {/* Attached Documents & Images */}
                <DocumentAttachmentsList
                  entityType="event"
                  entityId={selectedEvent.id}
                  attachments={selectedEvent.attachments || []}
                  libraryDocuments={documents}
                  canManage={canAttachDocs}
                  canUpload={canUploadDocs}
                  onAttachmentsUpdated={nextAttachments => {
                    const updatedEvent: CalendarEvent = {
                      ...selectedEvent,
                      attachments: nextAttachments,
                    };
                    setSelectedEvent(updatedEvent);
                    onEventUpdated?.(updatedEvent);
                  }}
                  onLibraryChanged={onDocumentsChanged}
                />

                {/* Minimal Add-to-Calendar Row */}
                <div className="pt-5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
                  <span className="text-xs font-medium text-slate-500">Add to calendar</span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleDownloadSingleEventIcs(selectedEvent)}
                      className="px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <Download className="w-3.5 h-3.5 text-slate-400" />
                      <span>.ics file</span>
                    </button>
                    <a
                      href={getGoogleCalendarQuickAddUrl(selectedEvent)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
                    >
                      <span>Google</span>
                      <ExternalLink className="w-3 h-3 text-slate-400" />
                    </a>
                    <a
                      href={getOutlookQuickAddUrl(selectedEvent)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
                    >
                      <span>Outlook</span>
                      <ExternalLink className="w-3 h-3 text-slate-400" />
                    </a>
                  </div>
                </div>
              </div>

              {/* Admin / Coordinator Footer */}
              {(canManageEvents || (canCoordVolunteers && volunteerSignupsEnabled)) && (
                <div className="px-7 py-4 border-t border-slate-100 bg-slate-50/40 flex items-center justify-between gap-3">
                  {canManageEvents ? (
                    confirmDeleteId === selectedEvent.id ? (
                      <div className="w-full flex items-center justify-between gap-3">
                        <span className="text-xs font-medium text-rose-700">
                          Delete this event permanently?
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            disabled={deletingEvent}
                            className="px-3 py-1.5 rounded-lg text-slate-600 hover:bg-slate-100 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteEvent(selectedEvent.id)}
                            disabled={deletingEvent}
                            className="px-3.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0"
                          >
                            {deletingEvent ? 'Deleting...' : 'Delete event'}
                          </button>
                        </div>
                      </div>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(selectedEvent.id)}
                          className="px-2.5 py-1.5 -ml-2 rounded-lg text-slate-500 hover:text-rose-600 hover:bg-rose-50/70 text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Delete</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditEventModal(selectedEvent)}
                          className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                          <span>Edit event</span>
                        </button>
                      </>
                    )
                  ) : (
                    <div className="w-full flex items-center justify-end">
                      <button
                        type="button"
                        onClick={() => setVolunteerEditorEvent(selectedEvent)}
                        className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                      >
                        <Users className="w-3.5 h-3.5" />
                        <span>
                          {selectedEvent.volunteerEnabled
                            ? 'Manage volunteer shifts'
                            : 'Enable volunteer signups'}
                        </span>
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        );
      })()}

      {/* Admin Create / Edit Event Modal */}
      {editorModalOpen && canManageEvents && (() => {
        const activeCatStyle = getCategoryStyle(formState.category);

        return (
          <div
            className="fixed inset-0 z-50 bg-slate-950/45 backdrop-blur-[2px] flex items-center justify-center p-4"
            onClick={() => setEditorModalOpen(false)}
            role="dialog"
            aria-modal="true"
            aria-label={editingEvent ? 'Edit Event' : 'New Event'}
          >
            <div
              className="bg-white rounded-2xl shadow-2xl border border-slate-200/80 w-full max-w-[620px] max-h-[92vh] flex flex-col overflow-hidden"
              onClick={e => e.stopPropagation()}
            >
              {/* Live category accent hairline */}
              <div
                className={`h-1 w-full shrink-0 transition-colors duration-200 ${activeCatStyle.dot}`}
                aria-hidden="true"
              />

              {/* Clean Minimal Header */}
              <div className="px-7 pt-6 pb-4 border-b border-slate-100 flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <h3 className="text-lg font-semibold tracking-tight text-slate-900">
                    {editingEvent ? 'Edit Event' : 'New Event'}
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Set the schedule, location, and any volunteer roles or attachments.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setEditorModalOpen(false)}
                  aria-label="Close event editor"
                  className="p-2 -mr-1.5 -mt-1 rounded-full text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer shrink-0"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={handleSaveEvent} className="flex flex-col flex-1 overflow-hidden">
                <div className="px-7 py-6 space-y-6 overflow-y-auto flex-1">
                  {/* Core Identity: Title & Category */}
                  <div className="space-y-4">
                    <div>
                      <label className="block text-xs font-medium text-slate-600 mb-1.5">
                        Event title
                      </label>
                      <input
                        type="text"
                        required
                        maxLength={200}
                        value={formState.title}
                        onChange={e => setFormState({ ...formState, title: e.target.value })}
                        placeholder="e.g. Spring Concert Dress Rehearsal"
                        className="w-full px-3.5 py-2.5 border border-slate-200 rounded-xl text-sm font-medium text-slate-900 placeholder:text-slate-400 placeholder:font-normal outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 transition-all"
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                      <div>
                        <label className="block text-xs font-medium text-slate-600 mb-1.5">
                          Category
                        </label>
                        <select
                          value={formState.category}
                          onChange={e => setFormState({ ...formState, category: e.target.value })}
                          className="w-full px-3.5 py-2.5 border border-slate-200 rounded-xl text-sm text-slate-800 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 transition-all cursor-pointer"
                        >
                          {CALENDAR_CATEGORIES.map(c => (
                            <option key={c.name} value={c.name}>
                              {c.name}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="flex items-end pb-1">
                        <div className="w-full flex items-center justify-between px-3.5 py-2 rounded-xl border border-slate-200/80 bg-slate-50/60">
                          <span className="text-xs font-medium text-slate-700">All-day event</span>
                          <button
                            type="button"
                            role="switch"
                            aria-checked={formState.isAllDay}
                            aria-label="Toggle all-day event"
                            onClick={() =>
                              setFormState(prev => ({ ...prev, isAllDay: !prev.isAllDay }))
                            }
                            className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors duration-200 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 ${
                              formState.isAllDay ? 'bg-blue-600' : 'bg-slate-300'
                            }`}
                          >
                            <span
                              className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow-xs transition-transform duration-200 ${
                                formState.isAllDay ? 'translate-x-4.5' : 'translate-x-1'
                              }`}
                            />
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Schedule Section */}
                  <div className="pt-5 border-t border-slate-100 space-y-3.5">
                    <div className="text-[13px] font-semibold text-slate-900">Date &amp; time</div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                      <div className="grid grid-cols-2 gap-2.5">
                        <div className={formState.isAllDay ? 'col-span-2' : ''}>
                          <label className="block text-xs font-medium text-slate-600 mb-1.5">
                            Starts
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
                            className="w-full px-3 py-2 border border-slate-200 rounded-xl text-sm text-slate-800 tabular-nums outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 transition-all"
                          />
                        </div>
                        {!formState.isAllDay && (
                          <div>
                            <label className="block text-xs font-medium text-slate-600 mb-1.5">
                              Start time
                            </label>
                            <input
                              type="time"
                              required
                              value={formState.startTime}
                              onChange={e =>
                                setFormState({ ...formState, startTime: e.target.value })
                              }
                              className="w-full px-3 py-2 border border-slate-200 rounded-xl text-sm text-slate-800 tabular-nums outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 transition-all"
                            />
                          </div>
                        )}
                      </div>

                      <div className="grid grid-cols-2 gap-2.5">
                        <div className={formState.isAllDay ? 'col-span-2' : ''}>
                          <label className="block text-xs font-medium text-slate-600 mb-1.5">
                            Ends
                          </label>
                          <input
                            type="date"
                            required
                            min={formState.startDate}
                            value={formState.endDate}
                            onChange={e => setFormState({ ...formState, endDate: e.target.value })}
                            className="w-full px-3 py-2 border border-slate-200 rounded-xl text-sm text-slate-800 tabular-nums outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 transition-all"
                          />
                        </div>
                        {!formState.isAllDay && (
                          <div>
                            <label className="block text-xs font-medium text-slate-600 mb-1.5">
                              End time
                            </label>
                            <input
                              type="time"
                              required
                              value={formState.endTime}
                              onChange={e => setFormState({ ...formState, endTime: e.target.value })}
                              className="w-full px-3 py-2 border border-slate-200 rounded-xl text-sm text-slate-800 tabular-nums outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 transition-all"
                            />
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Location & Details Section */}
                  <div className="pt-5 border-t border-slate-100 space-y-4">
                    <div className="text-[13px] font-semibold text-slate-900">
                      Location &amp; details
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                      <div>
                        <label className="block text-xs font-medium text-slate-600 mb-1.5">
                          Venue or room
                        </label>
                        <input
                          type="text"
                          value={formState.location}
                          onChange={e => setFormState({ ...formState, location: e.target.value })}
                          placeholder="Main Auditorium, Band Room"
                          className="w-full px-3.5 py-2.5 border border-slate-200 rounded-xl text-sm text-slate-800 placeholder:text-slate-400 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 transition-all"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-600 mb-1.5">
                          Address <span className="text-slate-400 font-normal">(optional)</span>
                        </label>
                        <input
                          type="text"
                          value={formState.locationAddress}
                          onChange={e =>
                            setFormState({ ...formState, locationAddress: e.target.value })
                          }
                          placeholder="100 School Dr, City, ST"
                          className="w-full px-3.5 py-2.5 border border-slate-200 rounded-xl text-sm text-slate-800 placeholder:text-slate-400 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 transition-all"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-600 mb-1.5">
                        Notes <span className="text-slate-400 font-normal">(optional)</span>
                      </label>
                      <textarea
                        rows={3}
                        value={formState.description}
                        onChange={e => setFormState({ ...formState, description: e.target.value })}
                        placeholder="Call times, attire, parking instructions, or event details..."
                        className="w-full px-3.5 py-2.5 border border-slate-200 rounded-xl text-sm text-slate-800 placeholder:text-slate-400 leading-relaxed outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 transition-all resize-y"
                      />
                    </div>
                  </div>

                  {/* Volunteer Signup Configuration */}
                  {volunteerSignupsEnabled && (
                    <div className="pt-5 border-t border-slate-100 space-y-4">
                      <div className="flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="text-[13px] font-semibold text-slate-900">
                            Volunteer signups
                          </div>
                          <p className="text-xs text-slate-500 mt-0.5">
                            Allow families to claim roles and shifts for this event.
                          </p>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={formState.volunteerEnabled}
                          aria-label="Enable volunteer signups for this event"
                          onClick={() => {
                            const enabled = !formState.volunteerEnabled;
                            setFormState(prev => ({
                              ...prev,
                              volunteerEnabled: enabled,
                              volunteerSlots:
                                enabled && prev.volunteerSlots.length === 0
                                  ? [makeDefaultVolunteerSlot()]
                                  : prev.volunteerSlots,
                            }));
                          }}
                          className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors duration-200 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 ${
                            formState.volunteerEnabled ? 'bg-blue-600' : 'bg-slate-300'
                          }`}
                        >
                          <span
                            className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow-xs transition-transform duration-200 ${
                              formState.volunteerEnabled ? 'translate-x-4.5' : 'translate-x-1'
                            }`}
                          />
                        </button>
                      </div>

                      {formState.volunteerEnabled && (
                        <div className="space-y-4">
                          <div>
                            <label className="block text-xs font-medium text-slate-600 mb-1.5">
                              Volunteer instructions{' '}
                              <span className="text-slate-400 font-normal">(optional)</span>
                            </label>
                            <input
                              type="text"
                              maxLength={500}
                              value={formState.volunteerInstructions}
                              onChange={e =>
                                setFormState({
                                  ...formState,
                                  volunteerInstructions: e.target.value,
                                })
                              }
                              placeholder="e.g. Arrive 15 minutes early and check in at the main entrance."
                              className="w-full px-3.5 py-2 border border-slate-200 rounded-xl text-sm text-slate-800 placeholder:text-slate-400 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 transition-all"
                            />
                          </div>

                          <div className="space-y-2.5">
                            <div className="flex items-center justify-between">
                              <span className="text-xs font-medium text-slate-600">
                                Roles &amp; shifts
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  setFormState(prev => ({
                                    ...prev,
                                    volunteerSlots: [
                                      ...prev.volunteerSlots,
                                      makeDefaultVolunteerSlot('', 2),
                                    ],
                                  }))
                                }
                                className="text-xs font-medium text-blue-600 hover:text-blue-700 inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                              >
                                <Plus className="w-3.5 h-3.5" />
                                <span>Add role</span>
                              </button>
                            </div>

                            <div className="divide-y divide-slate-100 border-t border-b border-slate-100">
                              {formState.volunteerSlots.map((slot, index) => (
                                <div key={slot.localKey} className="py-3 space-y-2">
                                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                                    <div className="sm:col-span-5">
                                      <label className="block text-[11px] font-medium text-slate-500 mb-1">
                                        Role title
                                      </label>
                                      <input
                                        type="text"
                                        required
                                        maxLength={120}
                                        value={slot.roleTitle}
                                        onChange={e =>
                                          setFormState(prev => ({
                                            ...prev,
                                            volunteerSlots: prev.volunteerSlots.map((item, i) =>
                                              i === index
                                                ? { ...item, roleTitle: e.target.value }
                                                : item
                                            ),
                                          }))
                                        }
                                        placeholder="Concessions, Chaperone"
                                        className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs text-slate-800 placeholder:text-slate-400 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 transition-all"
                                      />
                                    </div>
                                    <div className="sm:col-span-4">
                                      <label className="block text-[11px] font-medium text-slate-500 mb-1">
                                        Shift time
                                      </label>
                                      <input
                                        type="text"
                                        maxLength={80}
                                        value={slot.shiftTime}
                                        onChange={e =>
                                          setFormState(prev => ({
                                            ...prev,
                                            volunteerSlots: prev.volunteerSlots.map((item, i) =>
                                              i === index
                                                ? { ...item, shiftTime: e.target.value }
                                                : item
                                            ),
                                          }))
                                        }
                                        placeholder="5:30 PM – 7:00 PM"
                                        className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs text-slate-800 placeholder:text-slate-400 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 transition-all"
                                      />
                                    </div>
                                    <div className="sm:col-span-2">
                                      <label className="block text-[11px] font-medium text-slate-500 mb-1">
                                        Spots
                                      </label>
                                      <input
                                        type="number"
                                        min={1}
                                        max={200}
                                        required
                                        value={slot.spotsNeeded}
                                        onChange={e =>
                                          setFormState(prev => ({
                                            ...prev,
                                            volunteerSlots: prev.volunteerSlots.map((item, i) =>
                                              i === index
                                                ? {
                                                    ...item,
                                                    spotsNeeded: Math.max(
                                                      1,
                                                      parseInt(e.target.value, 10) || 1
                                                    ),
                                                  }
                                                : item
                                            ),
                                          }))
                                        }
                                        className="w-full px-2.5 py-2 border border-slate-200 rounded-lg text-xs text-slate-800 tabular-nums outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 transition-all"
                                      />
                                    </div>
                                    <div className="sm:col-span-1 flex justify-end">
                                      {formState.volunteerSlots.length > 1 && (
                                        <button
                                          type="button"
                                          onClick={() =>
                                            setFormState(prev => ({
                                              ...prev,
                                              volunteerSlots: prev.volunteerSlots.filter(
                                                (_, i) => i !== index
                                              ),
                                            }))
                                          }
                                          title="Remove role"
                                          aria-label="Remove volunteer role"
                                          className="p-2 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                                        >
                                          <Trash2 className="w-4 h-4" />
                                        </button>
                                      )}
                                    </div>
                                  </div>
                                  {(slot.existingSignupCount || 0) > 0 && (
                                    <p className="text-[11px] text-amber-700 tabular-nums">
                                      {slot.existingSignupCount} volunteer
                                      {slot.existingSignupCount === 1 ? '' : 's'} currently signed up
                                      for this role.
                                    </p>
                                  )}
                                </div>
                              ))}
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Document & Image Attachments */}
                  <DocumentAttachmentPicker
                    variant="minimal"
                    selectedIds={formState.attachmentIds}
                    onChange={nextIds =>
                      setFormState(prev => ({ ...prev, attachmentIds: nextIds }))
                    }
                    libraryDocuments={documents}
                    canUpload={canUploadDocs}
                    onDocumentUploaded={() => {
                      void onDocumentsChanged?.();
                    }}
                  />
                </div>

                {/* Clean Footer */}
                <div className="px-7 py-4 bg-slate-50/40 border-t border-slate-100 flex items-center justify-end gap-2.5">
                  <button
                    type="button"
                    onClick={() => setEditorModalOpen(false)}
                    disabled={savingEvent}
                    className="px-4 py-2 rounded-xl text-slate-600 hover:text-slate-900 hover:bg-slate-100 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={savingEvent}
                    className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:bg-blue-400 text-white text-xs font-medium shadow-xs transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    {savingEvent
                      ? 'Saving...'
                      : editingEvent
                      ? 'Save changes'
                      : 'Create event'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        );
      })()}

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

      {/* Volunteer Manager Shifts Modal */}
      {canCoordVolunteers && volunteerSignupsEnabled && (
        <VolunteerShiftsModal
          event={volunteerEditorEvent}
          onClose={() => setVolunteerEditorEvent(null)}
          onSaved={updated => {
            setSelectedEvent(prev => (prev && prev.id === updated.id ? updated : prev));
            if (onEventUpdated) {
              onEventUpdated(updated);
            } else {
              void onEventsChanged();
            }
          }}
          onShowToast={onShowToast}
        />
      )}
    </div>
  );
};
