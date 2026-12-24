import React, { useMemo, useState, useEffect } from 'react';
import {
  UserCheck,
  UserPlus,
  UserMinus,
  Users,
  Clock,
  MapPin,
  Search,
  X,
  Check,
  Copy,
  Calendar as CalendarIcon,
  ExternalLink,
  Edit2,
} from 'lucide-react';
import { CalendarEvent, SiteSettings, User, VolunteerSlot } from '../types/ledger';
import {
  apiVolunteerSignup,
  apiVolunteerUnsignup,
  apiAdminRemoveVolunteerSignup,
} from '../services/api';
import { canManageVolunteers } from '../utils/permissions';
import { VolunteerShiftsModal } from './VolunteerShiftsModal';
import {
  getCategoryStyle,
  formatLocalDateKey,
  parseLocalDateStr,
  getEventLocalBounds,
  formatEventTimeRange,
  getDisplayLocation,
} from '../utils/calendarCategories';

interface VolunteerViewProps {
  siteSettings: SiteSettings;
  activeUser: User;
  events: CalendarEvent[];
  loading?: boolean;
  initialFilterScope?: 'all' | 'open' | 'mine' | null;
  onClearInitialFilterScope?: () => void;
  onOpenCalendar: () => void;
  onOpenCalendarEvent: (eventId: string) => void;
  onEventsChanged: () => Promise<void>;
  onEventUpdated?: (updatedEvent: CalendarEvent) => void;
  onShowToast: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

export const VolunteerView: React.FC<VolunteerViewProps> = ({
  siteSettings,
  activeUser,
  events,
  loading = false,
  initialFilterScope,
  onClearInitialFilterScope,
  onOpenCalendar,
  onOpenCalendarEvent,
  onEventsChanged,
  onEventUpdated,
  onShowToast,
}) => {
  const canManageEvents = canManageVolunteers(activeUser);
  const calendarLabel = siteSettings.calendarName?.trim() || 'Calendar';

  const [searchQuery, setSearchQuery] = useState('');
  const [filterScope, setFilterScope] = useState<'all' | 'open' | 'mine'>(
    initialFilterScope || 'all'
  );
  const [busySlotId, setBusySlotId] = useState<string | null>(null);
  const [removingSignupId, setRemovingSignupId] = useState<string | null>(null);
  const [copiedEventId, setCopiedEventId] = useState<string | null>(null);
  const [editingShiftsEvent, setEditingShiftsEvent] = useState<CalendarEvent | null>(null);

  useEffect(() => {
    if (!initialFilterScope) return;
    setFilterScope(initialFilterScope);
    onClearInitialFilterScope?.();
  }, [initialFilterScope, onClearInitialFilterScope]);

  const upcomingVolunteerEvents = useMemo(() => {
    const nowMs = Date.now();
    return events
      .filter(ev => {
        if (!ev.volunteerEnabled) return false;
        const totalSpots = ev.volunteerSummary?.totalSpots || 0;
        if (totalSpots <= 0) return false;
        return getEventLocalBounds(ev).endMs >= nowMs;
      })
      .sort((a, b) => getEventLocalBounds(a).startMs - getEventLocalBounds(b).startMs);
  }, [events]);

  const stats = useMemo(() => {
    let totalSpots = 0;
    let filledSpots = 0;
    let openEventsCount = 0;
    let myEventsCount = 0;
    let myShiftsCount = 0;

    for (const ev of upcomingVolunteerEvents) {
      const summary = ev.volunteerSummary;
      if (!summary) continue;
      totalSpots += summary.totalSpots;
      filledSpots += summary.filledSpots;
      if (summary.openSpots > 0) openEventsCount++;
      if (summary.isSignedUpByMe) {
        myEventsCount++;
        myShiftsCount += summary.mySignedUpSlotIds.length;
      }
    }

    return {
      totalEvents: upcomingVolunteerEvents.length,
      totalSpots,
      filledSpots,
      openSpots: Math.max(0, totalSpots - filledSpots),
      openEventsCount,
      myEventsCount,
      myShiftsCount,
    };
  }, [upcomingVolunteerEvents]);

  const filteredEvents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return upcomingVolunteerEvents.filter(ev => {
      const summary = ev.volunteerSummary;
      if (filterScope === 'open' && (!summary || summary.openSpots <= 0)) {
        return false;
      }
      if (filterScope === 'mine' && !summary?.isSignedUpByMe) {
        return false;
      }
      if (!q) return true;
      const roleMatch = (ev.volunteerSlots || []).some(
        slot =>
          slot.roleTitle.toLowerCase().includes(q) ||
          (slot.shiftTime || '').toLowerCase().includes(q) ||
          (slot.notes || '').toLowerCase().includes(q)
      );
      return (
        ev.title.toLowerCase().includes(q) ||
        (ev.category || '').toLowerCase().includes(q) ||
        (ev.location || '').toLowerCase().includes(q) ||
        (ev.locationAddress || '').toLowerCase().includes(q) ||
        (ev.volunteerInstructions || '').toLowerCase().includes(q) ||
        roleMatch
      );
    });
  }, [upcomingVolunteerEvents, searchQuery, filterScope]);

  const agendaGroups = useMemo(() => {
    const groups: Array<{ dateKey: string; dateObj: Date; items: CalendarEvent[] }> = [];
    const lookup: Record<string, number> = {};
    for (const ev of filteredEvents) {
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
  }, [filteredEvents]);

  const todayKey = formatLocalDateKey(new Date());

  const handleToggleSignup = async (ev: CalendarEvent, slot: VolunteerSlot) => {
    if (busySlotId) return;
    setBusySlotId(slot.id);
    try {
      const updated = slot.isSignedUpByMe
        ? await apiVolunteerUnsignup(ev.id, slot.id)
        : await apiVolunteerSignup(ev.id, slot.id);
      if (onEventUpdated) {
        onEventUpdated(updated);
      } else {
        await onEventsChanged();
      }
      onShowToast(
        slot.isSignedUpByMe
          ? `Cancelled volunteer signup for ${slot.roleTitle}.`
          : `Signed up as ${slot.roleTitle} for ${ev.title}.`,
        slot.isSignedUpByMe ? 'info' : 'success'
      );
    } catch (err: any) {
      onShowToast(err.message || 'Could not update volunteer signup.', 'error');
    } finally {
      setBusySlotId(null);
    }
  };

  const handleAdminRemoveVolunteer = async (
    ev: CalendarEvent,
    signupId: string,
    volunteerName: string
  ) => {
    if (!canManageEvents || removingSignupId) return;
    setRemovingSignupId(signupId);
    try {
      const updated = await apiAdminRemoveVolunteerSignup(ev.id, signupId);
      if (onEventUpdated) {
        onEventUpdated(updated);
      } else {
        await onEventsChanged();
      }
      onShowToast(`Removed ${volunteerName} from volunteer roster.`, 'info');
    } catch (err: any) {
      onShowToast(err.message || 'Failed to remove volunteer.', 'error');
    } finally {
      setRemovingSignupId(null);
    }
  };

  const handleCopyEmails = async (ev: CalendarEvent) => {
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
      setCopiedEventId(ev.id);
      onShowToast(`Copied ${list.length} volunteer email${list.length === 1 ? '' : 's'}.`, 'success');
      setTimeout(() => setCopiedEventId(prev => (prev === ev.id ? null : prev)), 2000);
    } catch {
      onShowToast('Unable to copy emails automatically.', 'info');
    }
  };

  return (
    <div className="space-y-5 animate-in fade-in duration-300">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-900 tracking-tight flex items-center gap-2.5">
            <UserCheck className="w-6 h-6 text-emerald-600 shrink-0" />
            <span>Volunteer Opportunities</span>
          </h2>
          <p className="text-xs text-slate-500 mt-1 tabular-nums flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span>
              {stats.totalEvents} upcoming {stats.totalEvents === 1 ? 'event' : 'events'}
            </span>
            <span>·</span>
            <span>
              {stats.filledSpots} / {stats.totalSpots} spots filled
            </span>
            {stats.openSpots > 0 && (
              <>
                <span>·</span>
                <span className="text-blue-700 font-medium">{stats.openSpots} open</span>
              </>
            )}
            {stats.myShiftsCount > 0 && (
              <>
                <span>·</span>
                <span className="text-emerald-700 font-semibold">
                  You&apos;re signed up for {stats.myShiftsCount}{' '}
                  {stats.myShiftsCount === 1 ? 'shift' : 'shifts'}
                </span>
              </>
            )}
          </p>
        </div>

        <button
          type="button"
          onClick={onOpenCalendar}
          className="px-3.5 py-2 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 self-start sm:self-auto"
        >
          <CalendarIcon className="w-3.5 h-3.5 text-amber-600" />
          <span>Open {calendarLabel}</span>
        </button>
      </div>

      {/* Search & Filter Bar */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-3.5 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="relative md:w-80 shrink-0">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            placeholder="Search events, roles, shifts, venues..."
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

        <div className="inline-flex bg-slate-100 p-0.5 rounded-lg border border-slate-200/80 shrink-0 self-start md:self-auto">
          <button
            type="button"
            onClick={() => setFilterScope('all')}
            className={`px-3 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer tabular-nums ${
              filterScope === 'all'
                ? 'bg-white text-slate-900 shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            All Upcoming ({stats.totalEvents})
          </button>
          <button
            type="button"
            onClick={() => setFilterScope('open')}
            className={`px-3 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap inline-flex items-center gap-1 transition-colors cursor-pointer tabular-nums ${
              filterScope === 'open'
                ? 'bg-white text-blue-700 shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Users className="w-3 h-3" />
            <span>Open Spots ({stats.openEventsCount})</span>
          </button>
          <button
            type="button"
            onClick={() => setFilterScope('mine')}
            className={`px-3 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap inline-flex items-center gap-1 transition-colors cursor-pointer tabular-nums ${
              filterScope === 'mine'
                ? 'bg-white text-emerald-700 shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <UserCheck className="w-3 h-3" />
            <span>My Signups ({stats.myEventsCount})</span>
          </button>
        </div>
      </div>

      {/* Volunteer Agenda */}
      {loading ? (
        <div className="bg-white rounded-2xl border border-slate-200/80 p-16 text-center text-xs text-slate-500">
          Loading volunteer opportunities...
        </div>
      ) : agendaGroups.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200/80 p-12 text-center space-y-3">
          <Users className="w-8 h-8 text-slate-300 mx-auto" />
          <div className="text-sm font-semibold text-slate-800">
            {stats.totalEvents === 0
              ? 'No upcoming events currently require volunteers'
              : filterScope === 'mine'
              ? 'You have not signed up to volunteer for any upcoming events yet'
              : 'No volunteer events match your current filters'}
          </div>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            {stats.totalEvents === 0
              ? canManageEvents
                ? 'Enable Volunteer Signup on any calendar event to open roles and shifts here.'
                : 'Check back soon—upcoming volunteer opportunities will appear here automatically.'
              : 'Try switching filters or clearing your search to view all upcoming volunteer events.'}
          </p>
          <div className="pt-1 flex items-center justify-center gap-2">
            {(filterScope !== 'all' || searchQuery.trim()) && (
              <button
                type="button"
                onClick={() => {
                  setFilterScope('all');
                  setSearchQuery('');
                }}
                className="px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition-colors cursor-pointer"
              >
                Show All Upcoming
              </button>
            )}
            <button
              type="button"
              onClick={onOpenCalendar}
              className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition-colors cursor-pointer"
            >
              View {calendarLabel}
            </button>
          </div>
        </div>
      ) : (
        <div className="bg-white rounded-2xl border border-slate-200/80 overflow-hidden divide-y divide-slate-100">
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

                {/* Day Volunteer Events */}
                <div className="flex-1 space-y-4 min-w-0">
                  {group.items.map(ev => {
                    const catStyle = getCategoryStyle(ev.category);
                    const loc = getDisplayLocation(ev);
                    const slots = ev.volunteerSlots || [];
                    const summary = ev.volunteerSummary;
                    const hasAnyVolunteerEmails =
                      canManageEvents &&
                      slots.some(s => (s.volunteers || []).some(v => Boolean(v.volunteerEmail)));

                    return (
                      <div
                        key={ev.id}
                        className="rounded-xl border border-slate-200/80 bg-white overflow-hidden"
                      >
                        {/* Event Header */}
                        <div className="px-4 py-3.5 flex flex-col lg:flex-row lg:items-start justify-between gap-3 bg-slate-50/50 border-b border-slate-100">
                          <div className="min-w-0 space-y-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className={`w-2 h-2 rounded-full shrink-0 ${catStyle.dot}`} />
                              <button
                                type="button"
                                onClick={() => onOpenCalendarEvent(ev.id)}
                                className="text-sm font-bold text-slate-900 hover:text-blue-700 transition-colors text-left cursor-pointer"
                              >
                                {ev.title}
                              </button>
                              <span className="text-[11px] text-slate-500 font-medium">
                                · {ev.category || 'General'}
                              </span>
                            </div>

                            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-500">
                              <span className="inline-flex items-center gap-1 tabular-nums">
                                <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                <span>{formatEventTimeRange(ev)}</span>
                              </span>
                              {loc.primary && (
                                <>
                                  <span className="text-slate-300">·</span>
                                  <span className="inline-flex items-center gap-1 truncate max-w-sm">
                                    <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                    <span className="truncate">{loc.primary}</span>
                                  </span>
                                </>
                              )}
                              {summary && (
                                <>
                                  <span className="text-slate-300">·</span>
                                  <span className="inline-flex items-center gap-1 tabular-nums font-medium text-slate-700">
                                    <Users className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                    <span>
                                      {summary.filledSpots} / {summary.totalSpots} filled
                                    </span>
                                  </span>
                                  <span className="text-slate-300">·</span>
                                  {summary.isSignedUpByMe ? (
                                    <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                                      <Check className="w-3.5 h-3.5" />
                                      <span>You&apos;re signed up</span>
                                    </span>
                                  ) : summary.openSpots > 0 ? (
                                    <span className="text-blue-700 font-medium tabular-nums">
                                      Not signed up · {summary.openSpots}{' '}
                                      {summary.openSpots === 1 ? 'spot' : 'spots'} open
                                    </span>
                                  ) : (
                                    <span className="text-slate-400">
                                      Not signed up · All spots filled
                                    </span>
                                  )}
                                </>
                              )}
                            </div>

                            {ev.volunteerInstructions && (
                              <p className="text-xs text-slate-600 pt-1 leading-relaxed break-words">
                                {ev.volunteerInstructions}
                              </p>
                            )}
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
                            {canManageEvents && (
                              <button
                                type="button"
                                onClick={() => setEditingShiftsEvent(ev)}
                                className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                              >
                                <Edit2 className="w-3.5 h-3.5 text-slate-400" />
                                <span>Manage Shifts</span>
                              </button>
                            )}
                            {hasAnyVolunteerEmails && (
                              <button
                                type="button"
                                onClick={() => void handleCopyEmails(ev)}
                                className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                              >
                                {copiedEventId === ev.id ? (
                                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                                ) : (
                                  <Copy className="w-3.5 h-3.5 text-slate-400" />
                                )}
                                <span>{copiedEventId === ev.id ? 'Copied' : 'Copy Emails'}</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => onOpenCalendarEvent(ev.id)}
                              className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                            >
                              <span>Event Details</span>
                              <ExternalLink className="w-3 h-3 text-slate-400" />
                            </button>
                          </div>
                        </div>

                        {/* Roles / Shifts List */}
                        <div className="divide-y divide-slate-100">
                          {slots.map(slot => {
                            const isBusy = busySlotId === slot.id;
                            const volunteers = slot.volunteers || [];

                            return (
                              <div
                                key={slot.id}
                                className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                              >
                                <div className="min-w-0 flex-1 space-y-1">
                                  <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                                    <span className="text-xs font-bold text-slate-900">
                                      {slot.roleTitle}
                                    </span>
                                    {slot.shiftTime && (
                                      <span className="text-xs text-slate-500 tabular-nums">
                                        · {slot.shiftTime}
                                      </span>
                                    )}
                                    <span className="text-xs text-slate-500 tabular-nums">
                                      · {slot.filledCount} / {slot.spotsNeeded} filled
                                    </span>
                                    {slot.isSignedUpByMe ? (
                                      <span className="text-xs font-semibold text-emerald-700 inline-flex items-center gap-0.5">
                                        · <Check className="w-3 h-3" /> Signed up
                                      </span>
                                    ) : slot.spotsRemaining === 0 ? (
                                      <span className="text-xs text-slate-400">· Full</span>
                                    ) : (
                                      <span className="text-xs text-blue-700 tabular-nums">
                                        · {slot.spotsRemaining} open
                                      </span>
                                    )}
                                  </div>

                                  {slot.notes && (
                                    <p className="text-[11px] text-slate-500 leading-snug break-words">
                                      {slot.notes}
                                    </p>
                                  )}

                                  {volunteers.length > 0 && (
                                    <div>
                                      {canManageEvents ? (
                                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-600">
                                          {volunteers.map(vol => (
                                            <span
                                              key={vol.id}
                                              className="inline-flex items-center gap-1"
                                            >
                                              <span className="font-medium text-slate-800">
                                                {vol.volunteerName}
                                              </span>
                                              {vol.isCurrentUser && (
                                                <span className="text-emerald-700 font-semibold">
                                                  (You)
                                                </span>
                                              )}
                                              {vol.volunteerEmail && (
                                                <span className="text-slate-400">
                                                  ({vol.volunteerEmail})
                                                </span>
                                              )}
                                              <button
                                                type="button"
                                                disabled={removingSignupId === vol.id}
                                                onClick={() =>
                                                  void handleAdminRemoveVolunteer(
                                                    ev,
                                                    vol.id,
                                                    vol.volunteerName
                                                  )
                                                }
                                                title={`Remove ${vol.volunteerName}`}
                                                aria-label={`Remove ${vol.volunteerName} from ${slot.roleTitle}`}
                                                className="p-0.5 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                                              >
                                                <X className="w-3 h-3" />
                                              </button>
                                            </span>
                                          ))}
                                        </div>
                                      ) : (
                                        <div className="text-[11px] text-slate-500">
                                          <span className="text-slate-400">Signed up: </span>
                                          {volunteers.map((vol, idx) => (
                                            <span key={vol.id}>
                                              {idx > 0 ? ', ' : ''}
                                              <span
                                                className={
                                                  vol.isCurrentUser
                                                    ? 'font-semibold text-emerald-700'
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

                                <div className="shrink-0 flex items-center">
                                  {slot.isSignedUpByMe ? (
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() => void handleToggleSignup(ev, slot)}
                                      className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                                    >
                                      <UserMinus className="w-3.5 h-3.5" />
                                      <span>{isBusy ? 'Cancelling...' : 'Cancel Signup'}</span>
                                    </button>
                                  ) : slot.spotsRemaining > 0 ? (
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() => void handleToggleSignup(ev, slot)}
                                      className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:bg-blue-400 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                                    >
                                      <UserPlus className="w-3.5 h-3.5" />
                                      <span>{isBusy ? 'Signing up...' : 'Sign Up'}</span>
                                    </button>
                                  ) : (
                                    <span className="text-xs font-medium text-slate-400 whitespace-nowrap shrink-0">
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
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Volunteer Shifts Manager Modal */}
      {canManageEvents && (
        <VolunteerShiftsModal
          event={editingShiftsEvent}
          onClose={() => setEditingShiftsEvent(null)}
          onSaved={updated => {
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
