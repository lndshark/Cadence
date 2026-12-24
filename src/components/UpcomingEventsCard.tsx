import React, { useMemo } from 'react';
import { Calendar as CalendarIcon, Clock, MapPin, ChevronRight } from 'lucide-react';
import { CalendarEvent, SiteSettings } from '../types/ledger';
import {
  getUpcomingEventsNext7Days,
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
}

export const UpcomingEventsCard: React.FC<UpcomingEventsCardProps> = ({
  events,
  siteSettings,
  onOpenCalendar,
  onSelectEvent,
}) => {
  const upcoming = useMemo(() => getUpcomingEventsNext7Days(events, 3), [events]);
  const todayKey = formatLocalDateKey(new Date());
  const calendarLabel = siteSettings.calendarName?.trim() || 'Calendar';

  return (
    <section className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
      <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
            <CalendarIcon className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h3 className="text-sm font-bold text-slate-900 truncate">
              Upcoming Events
            </h3>
            <p className="text-[11px] text-slate-500">
              Next 7 days
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onOpenCalendar}
          className="text-xs font-semibold text-blue-600 hover:text-blue-700 inline-flex items-center gap-1 shrink-0 transition-colors cursor-pointer"
        >
          <span>View {calendarLabel}</span>
          <ChevronRight className="w-3.5 h-3.5" />
        </button>
      </div>

      {upcoming.length === 0 ? (
        <div className="px-5 py-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-slate-500">
          <span>No events scheduled in the next 7 days.</span>
          <button
            type="button"
            onClick={onOpenCalendar}
            className="text-xs font-semibold text-slate-700 hover:text-blue-600 underline self-start sm:self-auto cursor-pointer"
          >
            Browse full schedule
          </button>
        </div>
      ) : (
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

            return (
              <button
                key={ev.id}
                type="button"
                onClick={() => onSelectEvent(ev.id)}
                className="w-full text-left px-5 py-3.5 hover:bg-slate-50/80 transition-colors flex items-center gap-4 group cursor-pointer"
              >
                {/* Compact Date Block */}
                <div
                  className={`w-12 shrink-0 text-center py-1.5 rounded-xl border ${
                    isToday
                      ? 'bg-blue-600 border-blue-600 text-white'
                      : 'bg-slate-50 border-slate-200/80 text-slate-800'
                  }`}
                >
                  <div
                    className={`text-[10px] font-semibold uppercase tracking-wider leading-none ${
                      isToday ? 'text-blue-100' : 'text-slate-400'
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
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-slate-500">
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
                    <span className="text-slate-300 hidden sm:inline">•</span>
                    <span className="text-slate-500 font-medium">{ev.category || 'General'}</span>
                    {loc.primary && (
                      <>
                        <span className="text-slate-300 hidden sm:inline">•</span>
                        <span className="inline-flex items-center gap-1 truncate max-w-[220px]">
                          <MapPin className="w-3 h-3 text-slate-400 shrink-0" />
                          <span className="truncate">{loc.primary}</span>
                        </span>
                      </>
                    )}
                  </div>
                </div>

                <ChevronRight className="w-4 h-4 text-slate-300 group-hover:text-blue-600 group-hover:translate-x-0.5 transition-all shrink-0" />
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
};
