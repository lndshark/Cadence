import React, { useMemo, useState } from 'react';
import { UserCheck, Clock, MapPin, ChevronRight, UserMinus } from 'lucide-react';
import { CalendarEvent, SiteSettings, VolunteerSlot } from '../types/ledger';
import {
  getEventLocalBounds,
  getCategoryStyle,
  parseLocalDateStr,
  formatLocalDateKey,
  formatEventTimeRange,
  getDisplayLocation,
} from '../utils/calendarCategories';

interface MyVolunteerSignupsCardProps {
  events: CalendarEvent[];
  siteSettings: SiteSettings;
  onOpenCalendar: () => void;
  onSelectEvent: (eventId: string) => void;
  onCancelSignup: (
    eventId: string,
    slotId: string,
    roleTitle: string,
    eventTitle: string
  ) => Promise<void>;
}

interface SignedUpItem {
  event: CalendarEvent;
  slot: VolunteerSlot;
  startMs: number;
}

export const MyVolunteerSignupsCard: React.FC<MyVolunteerSignupsCardProps> = ({
  events,
  siteSettings,
  onOpenCalendar,
  onSelectEvent,
  onCancelSignup,
}) => {
  const [cancellingKey, setCancellingKey] = useState<string | null>(null);

  const signedUpItems = useMemo<SignedUpItem[]>(() => {
    const nowMs = Date.now();
    const list: SignedUpItem[] = [];
    for (const ev of events) {
      if (!ev.volunteerEnabled) continue;
      const bounds = getEventLocalBounds(ev);
      if (bounds.endMs < nowMs) continue;
      for (const slot of ev.volunteerSlots || []) {
        if (slot.isSignedUpByMe) {
          list.push({ event: ev, slot, startMs: bounds.startMs });
        }
      }
    }
    list.sort((a, b) => a.startMs - b.startMs);
    return list;
  }, [events]);

  if (signedUpItems.length === 0) {
    return null;
  }

  const todayKey = formatLocalDateKey(new Date());
  const calendarLabel = siteSettings.calendarName?.trim() || 'Calendar';

  const handleCancel = async (item: SignedUpItem) => {
    const key = `${item.event.id}:${item.slot.id}`;
    if (cancellingKey) return;
    setCancellingKey(key);
    try {
      await onCancelSignup(item.event.id, item.slot.id, item.slot.roleTitle, item.event.title);
    } finally {
      setCancellingKey(null);
    }
  };

  return (
    <section className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
      <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
            <UserCheck className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h3 className="text-sm font-bold text-slate-900 truncate">
              My Volunteer Signups
            </h3>
            <p className="text-[11px] text-slate-500 tabular-nums">
              {signedUpItems.length} upcoming {signedUpItems.length === 1 ? 'shift' : 'shifts'}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onOpenCalendar}
          className="text-xs font-semibold text-blue-600 hover:text-blue-700 inline-flex items-center gap-1 shrink-0 transition-colors cursor-pointer whitespace-nowrap"
        >
          <span>Browse {calendarLabel}</span>
          <ChevronRight className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="divide-y divide-slate-100">
        {signedUpItems.map(item => {
          const { event: ev, slot } = item;
          const catStyle = getCategoryStyle(ev.category);
          const dateObj =
            ev.isAllDay && ev.startDateStr
              ? parseLocalDateStr(ev.startDateStr)
              : new Date(ev.start);
          const dateKey = formatLocalDateKey(dateObj);
          const isToday = dateKey === todayKey;
          const loc = getDisplayLocation(ev);
          const key = `${ev.id}:${slot.id}`;
          const isCancelling = cancellingKey === key;

          return (
            <div
              key={key}
              role="button"
              tabIndex={0}
              onClick={() => onSelectEvent(ev.id)}
              onKeyDown={e => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onSelectEvent(ev.id);
                }
              }}
              className="w-full text-left px-5 py-3.5 hover:bg-slate-50/80 transition-colors flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-4 group cursor-pointer"
            >
              <div className="flex items-center gap-4 flex-1 min-w-0">
                {/* Compact Date Block */}
                <div
                  className={`w-12 shrink-0 text-center py-1.5 rounded-xl border ${
                    isToday
                      ? 'bg-emerald-600 border-emerald-600 text-white'
                      : 'bg-slate-50 border-slate-200/80 text-slate-800'
                  }`}
                >
                  <div
                    className={`text-[10px] font-semibold uppercase tracking-wider leading-none ${
                      isToday ? 'text-emerald-100' : 'text-slate-400'
                    }`}
                  >
                    {dateObj.toLocaleDateString('en-US', { month: 'short' })}
                  </div>
                  <div className="text-base font-bold leading-tight mt-0.5 tabular-nums">
                    {dateObj.getDate()}
                  </div>
                </div>

                {/* Shift & Event Info */}
                <div className="flex-1 min-w-0 space-y-0.5">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className={`w-2 h-2 rounded-full shrink-0 ${catStyle.dot}`} />
                    <span className="text-sm font-semibold text-slate-900 group-hover:text-blue-700 transition-colors truncate">
                      {ev.title}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
                    <span className="font-semibold text-emerald-700">{slot.roleTitle}</span>
                    {slot.shiftTime && (
                      <>
                        <span className="text-slate-300">·</span>
                        <span className="tabular-nums text-slate-600">{slot.shiftTime}</span>
                      </>
                    )}
                    <span className="text-slate-300">·</span>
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
                    {loc.primary && (
                      <>
                        <span className="text-slate-300 hidden sm:inline">·</span>
                        <span className="inline-flex items-center gap-1 truncate max-w-[200px]">
                          <MapPin className="w-3 h-3 text-slate-400 shrink-0" />
                          <span className="truncate">{loc.primary}</span>
                        </span>
                      </>
                    )}
                  </div>
                </div>
              </div>

              <div
                className="flex items-center justify-end gap-2 shrink-0 pl-16 sm:pl-0"
                onClick={e => e.stopPropagation()}
              >
                <button
                  type="button"
                  disabled={isCancelling}
                  onClick={() => void handleCancel(item)}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200 text-slate-700 text-xs font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <UserMinus className="w-3.5 h-3.5" />
                  <span>{isCancelling ? 'Cancelling...' : 'Cancel Signup'}</span>
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
};
