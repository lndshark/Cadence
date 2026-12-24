import React, { useMemo } from 'react';
import {
  Calendar as CalendarIcon,
  Clock,
  MapPin,
  ChevronRight,
  UserPlus,
  UserCheck,
  Users,
  AlertTriangle,
} from 'lucide-react';
import { CalendarEvent, SiteSettings } from '../types/ledger';
import {
  getUpcomingEventsNext7Days,
  getEventLocalBounds,
  getCategoryStyle,
  parseLocalDateStr,
  formatLocalDateKey,
  formatEventTimeRange,
  getDisplayLocation,
} from '../utils/calendarCategories';

interface UpcomingEventsCardProps {
  events: CalendarEvent[];
  siteSettings: SiteSettings;
  onOpenCalendar: () => void;
  onSelectEvent: (eventId: string) => void;
  onOpenMyVolunteerSignups?: () => void;
  flagVolunteerShortfall?: boolean;
  onOpenVolunteerNeeds?: () => void;
}

export const UpcomingEventsCard: React.FC<UpcomingEventsCardProps> = ({
  events,
  siteSettings,
  onOpenCalendar,
  onSelectEvent,
  onOpenMyVolunteerSignups,
  flagVolunteerShortfall = false,
  onOpenVolunteerNeeds,
}) => {
  const upcoming = useMemo(() => getUpcomingEventsNext7Days(events, 3), [events]);

  const volunteerSignupsEnabled =
    siteSettings.calendarEnabled !== false && siteSettings.volunteerSignupsEnabled !== false;
  const effectiveFlagShortfall = flagVolunteerShortfall && volunteerSignupsEnabled;

  const myUpcomingShiftsCount = useMemo(() => {
    if (!volunteerSignupsEnabled) return 0;
    const nowMs = Date.now();
    let count = 0;
    for (const ev of events) {
      if (!ev.volunteerEnabled || !ev.volunteerSummary?.isSignedUpByMe) continue;
      if (getEventLocalBounds(ev).endMs < nowMs) continue;
      count += ev.volunteerSummary.mySignedUpSlotIds.length;
    }
    return count;
  }, [events, volunteerSignupsEnabled]);

  const understaffedCount = useMemo(() => {
    if (!effectiveFlagShortfall) return 0;
    return upcoming.filter(
      ev => ev.volunteerEnabled && ev.volunteerSummary && ev.volunteerSummary.openSpots > 0
    ).length;
  }, [upcoming, effectiveFlagShortfall]);

  if (upcoming.length === 0) {
    return null;
  }

  const todayKey = formatLocalDateKey(new Date());
  const calendarLabel = siteSettings.calendarName?.trim() || 'Calendar';

  return (
    <section className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
      <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
            <CalendarIcon className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h3 className="text-sm font-bold text-slate-900 truncate">
              Upcoming Events
            </h3>
            <p className="text-[11px] text-slate-500 flex flex-wrap items-center gap-x-1.5">
              <span>Next 7 days</span>
              {flagVolunteerShortfall && understaffedCount > 0 && (
                <>
                  <span>·</span>
                  <span className="inline-flex items-center gap-1 text-amber-700 font-semibold tabular-nums">
                    <AlertTriangle className="w-3 h-3 shrink-0" />
                    <span>
                      {understaffedCount} {understaffedCount === 1 ? 'event needs' : 'events need'} volunteers
                    </span>
                  </span>
                </>
              )}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          {effectiveFlagShortfall && understaffedCount > 0 && onOpenVolunteerNeeds && (
            <>
              <button
                type="button"
                onClick={onOpenVolunteerNeeds}
                className="text-xs font-semibold text-amber-700 hover:text-amber-800 inline-flex items-center gap-1 shrink-0 transition-colors cursor-pointer whitespace-nowrap"
              >
                <AlertTriangle className="w-3.5 h-3.5" />
                <span>Volunteer Needs</span>
              </button>
              <span className="h-3.5 w-px bg-slate-200" aria-hidden="true" />
            </>
          )}
          {volunteerSignupsEnabled && onOpenMyVolunteerSignups && (
            <>
              <button
                type="button"
                onClick={onOpenMyVolunteerSignups}
                className="text-xs font-semibold text-emerald-700 hover:text-emerald-800 inline-flex items-center gap-1 shrink-0 transition-colors cursor-pointer whitespace-nowrap tabular-nums"
              >
                <UserCheck className="w-3.5 h-3.5" />
                <span>
                  My Signups{myUpcomingShiftsCount > 0 ? ` (${myUpcomingShiftsCount})` : ''}
                </span>
              </button>
              <span className="h-3.5 w-px bg-slate-200" aria-hidden="true" />
            </>
          )}
          <button
            type="button"
            onClick={onOpenCalendar}
            className="text-xs font-semibold text-blue-600 hover:text-blue-700 inline-flex items-center gap-1 shrink-0 transition-colors cursor-pointer whitespace-nowrap"
          >
            <span>View {calendarLabel}</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <div className="divide-y divide-slate-100">
        {upcoming.map(ev => {
          const catStyle = getCategoryStyle(ev.category);
          const dateObj =
            ev.isAllDay && ev.startDateStr
              ? parseLocalDateStr(ev.startDateStr)
              : new Date(ev.start);
          const dateKey = formatLocalDateKey(dateObj);
          const isToday = dateKey === todayKey;
          const loc = getDisplayLocation(ev);
          const volSummary =
            volunteerSignupsEnabled &&
            ev.volunteerEnabled &&
            ev.volunteerSummary &&
            ev.volunteerSummary.totalSpots > 0
              ? ev.volunteerSummary
              : null;
          const isShortOnVolunteers = Boolean(
            effectiveFlagShortfall && volSummary && volSummary.openSpots > 0
          );

          return (
            <div
              key={ev.id}
              role="button"
              tabIndex={0}
              onClick={() => onSelectEvent(ev.id)}
              onKeyDown={e => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onSelectEvent(ev.id);
                }
              }}
              className={`w-full text-left px-5 py-3.5 transition-colors flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-4 group cursor-pointer ${
                isShortOnVolunteers
                  ? 'bg-amber-50/45 hover:bg-amber-50/80'
                  : 'hover:bg-slate-50/80'
              }`}
            >
              <div className="flex items-center gap-4 flex-1 min-w-0">
                {/* Compact Date Block */}
                <div
                  className={`w-12 shrink-0 text-center py-1.5 rounded-xl border ${
                    isToday
                      ? 'bg-blue-600 border-blue-600 text-white'
                      : isShortOnVolunteers
                      ? 'bg-amber-100/70 border-amber-200/80 text-amber-950'
                      : 'bg-slate-50 border-slate-200/80 text-slate-800'
                  }`}
                >
                  <div
                    className={`text-[10px] font-semibold uppercase tracking-wider leading-none ${
                      isToday
                        ? 'text-blue-100'
                        : isShortOnVolunteers
                        ? 'text-amber-700'
                        : 'text-slate-400'
                    }`}
                  >
                    {dateObj.toLocaleDateString('en-US', { month: 'short' })}
                  </div>
                  <div className="text-base font-bold leading-tight mt-0.5 tabular-nums">
                    {dateObj.getDate()}
                  </div>
                </div>

                {/* Event Info */}
                <div className="flex-1 min-w-0 space-y-0.5">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className={`w-2 h-2 rounded-full shrink-0 ${catStyle.dot}`} />
                    <span className="text-sm font-semibold text-slate-900 group-hover:text-blue-700 transition-colors truncate">
                      {ev.title}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-slate-500">
                    <span className="inline-flex items-center gap-1 tabular-nums">
                      <Clock className="w-3 h-3 text-slate-400 shrink-0" />
                      <span>
                        {isToday
                          ? 'Today'
                          : dateObj.toLocaleDateString('en-US', { weekday: 'short' })}
                        {' · '}
                        {formatEventTimeRange(ev)}
                      </span>
                    </span>
                    <span className="text-slate-300 hidden sm:inline">·</span>
                    <span className="text-slate-500 font-medium">{ev.category || 'General'}</span>
                    {loc.primary && (
                      <>
                        <span className="text-slate-300 hidden sm:inline">·</span>
                        <span className="inline-flex items-center gap-1 truncate max-w-[220px]">
                          <MapPin className="w-3 h-3 text-slate-400 shrink-0" />
                          <span className="truncate">{loc.primary}</span>
                        </span>
                      </>
                    )}
                    {volSummary && (
                      <>
                        <span className="text-slate-300 hidden sm:inline">·</span>
                        {isShortOnVolunteers ? (
                          <span className="inline-flex items-center gap-1 tabular-nums text-amber-700 font-semibold">
                            <AlertTriangle className="w-3 h-3 shrink-0" />
                            <span>
                              Needs {volSummary.openSpots} more{' '}
                              {volSummary.openSpots === 1 ? 'volunteer' : 'volunteers'} (
                              {volSummary.filledSpots}/{volSummary.totalSpots} filled)
                            </span>
                          </span>
                        ) : (
                          <>
                            <span className="inline-flex items-center gap-1 tabular-nums text-slate-600 font-medium">
                              <Users className="w-3 h-3 text-slate-400 shrink-0" />
                              <span>
                                Volunteers required ({volSummary.filledSpots}/
                                {volSummary.totalSpots})
                              </span>
                            </span>
                            {!flagVolunteerShortfall && (
                              <>
                                <span className="text-slate-300 hidden sm:inline">·</span>
                                {volSummary.isSignedUpByMe ? (
                                  <span className="text-emerald-700 font-semibold">
                                    You&apos;re signed up
                                  </span>
                                ) : (
                                  <span className="text-slate-500">Not signed up</span>
                                )}
                              </>
                            )}
                          </>
                        )}
                      </>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-end gap-3 shrink-0 pl-16 sm:pl-0">
                {volSummary && (
                  <button
                    type="button"
                    onClick={e => {
                      e.stopPropagation();
                      onSelectEvent(ev.id);
                    }}
                    className={`inline-flex items-center gap-1 text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                      isShortOnVolunteers
                        ? 'text-amber-700 hover:text-amber-800 hover:underline'
                        : volSummary.isSignedUpByMe
                        ? 'text-emerald-700 hover:text-emerald-800 hover:underline'
                        : volSummary.openSpots > 0
                        ? 'text-blue-600 hover:text-blue-700 hover:underline'
                        : 'text-emerald-700 hover:text-emerald-800'
                    }`}
                  >
                    {isShortOnVolunteers ? (
                      <>
                        <AlertTriangle className="w-3.5 h-3.5" />
                        <span className="tabular-nums">
                          {volSummary.openSpots} Open {volSummary.openSpots === 1 ? 'Spot' : 'Spots'}
                        </span>
                      </>
                    ) : volSummary.isSignedUpByMe ? (
                      <>
                        <UserCheck className="w-3.5 h-3.5" />
                        <span>Manage Signup</span>
                      </>
                    ) : volSummary.openSpots > 0 ? (
                      <>
                        <UserPlus className="w-3.5 h-3.5" />
                        <span className="tabular-nums">
                          Volunteer Signup ({volSummary.openSpots} open)
                        </span>
                      </>
                    ) : (
                      <span>Volunteers Filled</span>
                    )}
                  </button>
                )}
                <ChevronRight className="w-4 h-4 text-slate-300 group-hover:text-blue-600 group-hover:translate-x-0.5 transition-all shrink-0 hidden sm:block" />
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
};
