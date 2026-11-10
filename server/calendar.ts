/**
 * RFC 5545 iCalendar (ICS) Parser & Feed Handler
 * Comprehensive support for Google Calendar, Microsoft 365 / Outlook, Apple Calendar, and Webcal feeds.
 * Correctly handles timezones, daylight saving transitions, all-day event dates, and recurring rules.
 */

export interface ParsedEvent {
  id: string;
  uid: string;
  title: string;
  description: string;
  location: string;
  start: string; // ISO string
  end: string;   // ISO string
  isAllDay: boolean;
  status: string;
  url?: string;
  isRecurring?: boolean;
  startDateStr?: string; // Literal YYYY-MM-DD
  endDateStr?: string;   // Literal YYYY-MM-DD
}

export interface CalendarFeedResult {
  calendarName: string;
  calendarDescription?: string;
  timezone?: string;
  isFreeBusy?: boolean;
  events: ParsedEvent[];
  totalCount: number;
  fetchedAt: string;
}

// In-memory cache with 5-minute TTL to prevent rate-limiting from Google / Microsoft
interface CacheEntry {
  data: CalendarFeedResult;
  rawIcs: string;
  cachedAt: number;
}
const feedCache = new Map<string, CacheEntry>();
const CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes

/**
 * Common timezone alias mapping (standardizing abbreviations & Windows timezone names to IANA IDs)
 */
const TIMEZONE_ALIASES: Record<string, string> = {
  EST: 'America/New_York',
  EDT: 'America/New_York',
  'EASTERN STANDARD TIME': 'America/New_York',
  'EASTERN TIME': 'America/New_York',
  CST: 'America/Chicago',
  CDT: 'America/Chicago',
  'CENTRAL STANDARD TIME': 'America/Chicago',
  'CENTRAL TIME': 'America/Chicago',
  MST: 'America/Denver',
  MDT: 'America/Denver',
  'MOUNTAIN STANDARD TIME': 'America/Denver',
  'MOUNTAIN TIME': 'America/Denver',
  PST: 'America/Los_Angeles',
  PDT: 'America/Los_Angeles',
  'PACIFIC STANDARD TIME': 'America/Los_Angeles',
  'PACIFIC TIME': 'America/Los_Angeles',
  AKST: 'America/Anchorage',
  AKDT: 'America/Anchorage',
  HST: 'Pacific/Honolulu',
  GMT: 'UTC',
  UTC: 'UTC',
  'GREENWICH MEAN TIME': 'UTC',
  'COORDINATED UNIVERSAL TIME': 'UTC',
};

/**
 * Normalizes timezone string to valid IANA timezone identifier
 */
function resolveTimezone(tz?: string): string {
  if (!tz) return 'UTC';
  const clean = tz.replace(/^["']|["']$/g, '').trim();
  const upper = clean.toUpperCase();
  if (TIMEZONE_ALIASES[upper]) {
    return TIMEZONE_ALIASES[upper];
  }
  // Remove TZID prefix if present e.g. "/freeassociation.sourceforge.net/Tzfile/America/New_York"
  const matchSlash = clean.match(/([A-Za-z_]+\/[A-Za-z_]+(?:\/[A-Za-z_]+)?)$/);
  if (matchSlash) {
    return matchSlash[1];
  }
  return clean;
}

/**
 * Converts a local datetime in a specific IANA timezone into a UTC Date object
 */
function localToUtc(
  year: number,
  month: number, // 0-indexed
  day: number,
  hour: number,
  min: number,
  sec: number,
  timeZone?: string
): Date {
  const utcGuess = new Date(Date.UTC(year, month, day, hour, min, sec));
  const resolvedTz = resolveTimezone(timeZone);
  if (!resolvedTz || resolvedTz === 'UTC') {
    return utcGuess;
  }

  try {
    const formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: resolvedTz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    });

    const parts = formatter.formatToParts(utcGuess).reduce((acc, p) => {
      acc[p.type] = p.value;
      return acc;
    }, {} as Record<string, string>);

    const asTzYear = parseInt(parts.year, 10);
    const asTzMonth = parseInt(parts.month, 10) - 1;
    const asTzDay = parseInt(parts.day, 10);
    const asTzHour = parseInt(parts.hour, 10);
    const asTzMin = parseInt(parts.minute, 10);
    const asTzSec = parseInt(parts.second, 10);

    const tzTime = Date.UTC(asTzYear, asTzMonth, asTzDay, asTzHour, asTzMin, asTzSec);
    const offsetDiff = utcGuess.getTime() - tzTime;
    return new Date(utcGuess.getTime() + offsetDiff);
  } catch {
    // If timezone format fails, fallback to UTC guess
    return utcGuess;
  }
}

/**
 * Extracts wall-clock date and time components (year, month, day, hour, min, sec, dayOfWeek)
 * in a specified IANA timezone.
 */
function getWallClockParts(date: Date, tz?: string) {
  const resolvedTz = resolveTimezone(tz);
  if (!resolvedTz || resolvedTz === 'UTC') {
    return {
      year: date.getUTCFullYear(),
      month: date.getUTCMonth(),
      day: date.getUTCDate(),
      hour: date.getUTCHours(),
      min: date.getUTCMinutes(),
      sec: date.getUTCSeconds(),
      dayOfWeek: date.getUTCDay(),
    };
  }

  try {
    const formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: resolvedTz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      weekday: 'short',
      hourCycle: 'h23',
    });

    const parts = formatter.formatToParts(date).reduce((acc, p) => {
      acc[p.type] = p.value;
      return acc;
    }, {} as Record<string, string>);

    const D_MAP: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

    return {
      year: parseInt(parts.year, 10),
      month: parseInt(parts.month, 10) - 1,
      day: parseInt(parts.day, 10),
      hour: parseInt(parts.hour, 10),
      min: parseInt(parts.minute, 10),
      sec: parseInt(parts.second, 10),
      dayOfWeek: D_MAP[parts.weekday] ?? 0,
    };
  } catch {
    return {
      year: date.getUTCFullYear(),
      month: date.getUTCMonth(),
      day: date.getUTCDate(),
      hour: date.getUTCHours(),
      min: date.getUTCMinutes(),
      sec: date.getUTCSeconds(),
      dayOfWeek: date.getUTCDay(),
    };
  }
}

/**
 * Unescapes RFC 5545 text strings
 */
function unescapeIcsText(str: string): string {
  if (!str) return '';
  return str
    .replace(/\\n/gi, '\n')
    .replace(/\\,/g, ',')
    .replace(/\\;/g, ';')
    .replace(/\\\\/g, '\\');
}

/**
 * Unfolds folded lines according to RFC 5545 Section 3.1
 */
function unfoldIcsLines(rawIcs: string): string[] {
  const rawNormalized = rawIcs.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const rawLines = rawNormalized.split('\n');
  const unfolded: string[] = [];

  for (let i = 0; i < rawLines.length; i++) {
    const line = rawLines[i];
    if ((line.startsWith(' ') || line.startsWith('\t')) && unfolded.length > 0) {
      // Continuation of previous line: strip single leading whitespace character
      unfolded[unfolded.length - 1] += line.slice(1);
    } else {
      unfolded.push(line);
    }
  }

  return unfolded;
}

interface ParsedIcsDateResult {
  date: Date;
  isAllDay: boolean;
  dateStr?: string; // Literal YYYY-MM-DD ONLY for all-day events
}

/**
 * Parses iCalendar date-time strings into JS Date objects with timezone handling.
 * Note: dateStr is strictly populated for all-day events (isAllDay: true) to prevent
 * timed events from having their local calendar day overridden by UTC day strings.
 */
function parseIcsDate(
  valueStr: string,
  tzid?: string,
  calendarTz?: string
): ParsedIcsDateResult {
  const cleanVal = valueStr.trim();
  const pad = (n: number) => String(n).padStart(2, '0');

  // All-day date format: YYYYMMDD (e.g., 20261115)
  if (/^\d{8}$/.test(cleanVal)) {
    const year = parseInt(cleanVal.substring(0, 4), 10);
    const month = parseInt(cleanVal.substring(4, 6), 10) - 1;
    const day = parseInt(cleanVal.substring(6, 8), 10);
    const dateStr = `${year}-${pad(month + 1)}-${pad(day)}`;

    // Store all-day dates at UTC noon (12:00:00).
    // Noon UTC ensures that any client in timezones UTC-11 through UTC+12 will never roll over to an adjacent calendar day.
    const date = new Date(Date.UTC(year, month, day, 12, 0, 0));
    return { date, isAllDay: true, dateStr };
  }

  // Date-Time UTC format: YYYYMMDDTHHMMSSZ (e.g. 20261115T190000Z)
  if (/^\d{8}T\d{6}Z$/i.test(cleanVal)) {
    const year = parseInt(cleanVal.substring(0, 4), 10);
    const month = parseInt(cleanVal.substring(4, 6), 10) - 1;
    const day = parseInt(cleanVal.substring(6, 8), 10);
    const hour = parseInt(cleanVal.substring(9, 11), 10);
    const min = parseInt(cleanVal.substring(11, 13), 10);
    const sec = parseInt(cleanVal.substring(13, 15), 10);
    const date = new Date(Date.UTC(year, month, day, hour, min, sec));
    return { date, isAllDay: false };
  }

  // Date-Time local / TZID format: YYYYMMDDTHHMMSS
  const matchTime = cleanVal.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})/);
  if (matchTime) {
    const year = parseInt(matchTime[1], 10);
    const month = parseInt(matchTime[2], 10) - 1;
    const day = parseInt(matchTime[3], 10);
    const hour = parseInt(matchTime[4], 10);
    const min = parseInt(matchTime[5], 10);
    const sec = parseInt(matchTime[6], 10);

    const activeTz = tzid || calendarTz;
    const date = localToUtc(year, month, day, hour, min, sec, activeTz);
    return { date, isAllDay: false };
  }

  // Fallback standard parse
  const fallbackDate = new Date(cleanVal);
  if (!isNaN(fallbackDate.getTime())) {
    return { date: fallbackDate, isAllDay: false };
  }

  const now = new Date();
  return { date: now, isAllDay: false };
}

/**
 * Parses RFC 5545 ICS string content into structured events
 */
export function parseIcs(
  rawIcs: string,
  options?: { windowStart?: Date; windowEnd?: Date }
): CalendarFeedResult {
  const lines = unfoldIcsLines(rawIcs);

  let calendarName = 'Organization Calendar';
  let calendarDescription = '';
  let calendarTimezone = '';

  // Pre-scan for X-WR-TIMEZONE or VTIMEZONE TZID so timezone is known ahead of event parsing
  const wrTzMatch = rawIcs.match(/(?:^|\r?\n)X-WR-TIMEZONE:(.*?)(?:\r?\n|$)/i);
  if (wrTzMatch && wrTzMatch[1]) {
    calendarTimezone = resolveTimezone(wrTzMatch[1].trim());
  } else {
    const vtzMatch = rawIcs.match(/BEGIN:VTIMEZONE[\s\S]*?TZID:(.*?)(?:\r?\n|$)/i);
    if (vtzMatch && vtzMatch[1]) {
      calendarTimezone = resolveTimezone(vtzMatch[1].trim());
    }
  }

  const events: ParsedEvent[] = [];
  let inEvent = false;
  let inVTimezone = false;

  interface FieldEntry {
    value: string;
    params: Record<string, string>;
  }

  let currentFields: Record<string, FieldEntry[]> = {};

  // Generous display window: 24 months in the past to 24 months ahead
  const now = new Date();
  const windowStart = options?.windowStart || new Date(now.getTime() - 730 * 24 * 60 * 60 * 1000);
  const windowEnd = options?.windowEnd || new Date(now.getTime() + 730 * 24 * 60 * 60 * 1000);

  // Map to hold overridden recurrence instances: key = `${uid}_${recIdDateStr}`
  const overriddenInstances = new Map<string, ParsedEvent>();
  // Set of cancelled recurrence instances: key = `${uid}_${exdateStr}`
  const cancelledInstances = new Set<string>();

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;

    if (line === 'BEGIN:VCALENDAR') {
      continue;
    }

    if (line === 'BEGIN:VTIMEZONE') {
      inVTimezone = true;
      continue;
    }

    if (line === 'END:VTIMEZONE') {
      inVTimezone = false;
      continue;
    }

    if (inVTimezone) {
      if (line.startsWith('TZID:') && !calendarTimezone) {
        calendarTimezone = resolveTimezone(line.substring(5).trim());
      }
      continue;
    }

    if (line === 'BEGIN:VEVENT') {
      inEvent = true;
      currentFields = {};
      continue;
    }

    if (line === 'END:VEVENT') {
      inEvent = false;

      const summary = unescapeIcsText(currentFields['SUMMARY']?.[0]?.value || 'Untitled Event');
      const description = unescapeIcsText(currentFields['DESCRIPTION']?.[0]?.value || '');
      const location = unescapeIcsText(currentFields['LOCATION']?.[0]?.value || '');
      const status = currentFields['STATUS']?.[0]?.value || 'CONFIRMED';
      const uid = currentFields['UID']?.[0]?.value || `evt_${events.length}_${Date.now()}`;
      const url = currentFields['URL']?.[0]?.value || undefined;

      // Ignore cancelled base events
      if (status.toUpperCase() === 'CANCELLED') {
        continue;
      }

      // Parse DTSTART
      const dtStartEntry = currentFields['DTSTART']?.[0];
      if (!dtStartEntry) continue;

      const tzid = dtStartEntry.params['TZID'];
      const { date: startDate, isAllDay, dateStr: startDateStr } = parseIcsDate(
        dtStartEntry.value,
        tzid,
        calendarTimezone
      );

      // Parse DTEND or DURATION or calculate default
      let endDate: Date;
      let endDateStr: string | undefined;

      const dtEndEntry = currentFields['DTEND']?.[0];
      if (dtEndEntry) {
        const parsedEnd = parseIcsDate(dtEndEntry.value, dtEndEntry.params['TZID'], calendarTimezone);
        endDate = parsedEnd.date;
        endDateStr = parsedEnd.dateStr;
      } else {
        const durationEntry = currentFields['DURATION']?.[0]?.value;
        let durationMs = isAllDay ? 24 * 60 * 60 * 1000 : 60 * 60 * 1000;
        if (durationEntry) {
          const matchDuration = durationEntry.match(/P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?/);
          if (matchDuration) {
            const days = parseInt(matchDuration[1] || '0', 10);
            const hours = parseInt(matchDuration[2] || '0', 10);
            const mins = parseInt(matchDuration[3] || '0', 10);
            const secs = parseInt(matchDuration[4] || '0', 10);
            durationMs = ((days * 24 + hours) * 60 + mins) * 60 * 1000 + secs * 1000;
          }
        }
        endDate = new Date(startDate.getTime() + durationMs);
        if (isAllDay) {
          endDateStr = endDate.toISOString().slice(0, 10);
        }
      }

      const durationMs = Math.max(0, endDate.getTime() - startDate.getTime());

      // Collect all EXDATE entries for this event
      const exdateEntries = currentFields['EXDATE'] || [];
      const exdateSet = new Set<string>();
      for (const exEntry of exdateEntries) {
        // EXDATE can have multiple comma-separated dates
        const dateTokens = exEntry.value.split(',');
        for (const tok of dateTokens) {
          const parsedEx = parseIcsDate(tok, exEntry.params['TZID'], calendarTimezone);
          if (parsedEx.dateStr) {
            exdateSet.add(parsedEx.dateStr);
            cancelledInstances.add(`${uid}_${parsedEx.dateStr}`);
          }
          const isoDate = parsedEx.date.toISOString().slice(0, 10);
          exdateSet.add(isoDate);
          cancelledInstances.add(`${uid}_${isoDate}`);
        }
      }

      // Check for RECURRENCE-ID (overrides a specific occurrence in a series)
      const recIdEntry = currentFields['RECURRENCE-ID']?.[0];
      if (recIdEntry) {
        const parsedRecId = parseIcsDate(recIdEntry.value, recIdEntry.params['TZID'], calendarTimezone);
        const recKey = `${uid}_${parsedRecId.dateStr || parsedRecId.date.toISOString().slice(0, 10)}`;

        const overriddenEvent: ParsedEvent = {
          id: `${uid}_rec_${parsedRecId.dateStr || parsedRecId.date.toISOString().slice(0, 10)}`,
          uid,
          title: summary,
          description,
          location,
          start: startDate.toISOString(),
          end: endDate.toISOString(),
          isAllDay,
          status,
          url,
          startDateStr: isAllDay ? startDateStr : undefined,
          endDateStr: isAllDay ? endDateStr : undefined,
          isRecurring: true,
        };

        overriddenInstances.set(recKey, overriddenEvent);
        continue;
      }

      // Check for RRULE
      const rruleField = currentFields['RRULE']?.[0]?.value;

      if (!rruleField) {
        // Single Occurrence
        if (endDate >= windowStart && startDate <= windowEnd) {
          events.push({
            id: uid,
            uid,
            title: summary,
            description,
            location,
            start: startDate.toISOString(),
            end: endDate.toISOString(),
            isAllDay,
            status,
            url,
            startDateStr: isAllDay ? startDateStr : undefined,
            endDateStr: isAllDay ? endDateStr : undefined,
          });
        }
      } else {
        // Expand Recurring Event with robust support for FREQ, BYDAY, INTERVAL, UNTIL, COUNT, and EXDATE
        const occurrences = expandRrule(
          startDate,
          durationMs,
          rruleField,
          windowStart,
          windowEnd,
          exdateSet,
          calendarTimezone
        );

        occurrences.forEach((occ, idx) => {
          const occDateStr = occ.start.toISOString().slice(0, 10);
          const recKey = `${uid}_${occDateStr}`;

          // If this recurrence instance was explicitly cancelled or overridden, skip it
          if (cancelledInstances.has(recKey) || overriddenInstances.has(recKey)) {
            return;
          }

          events.push({
            id: `${uid}_${idx}_${occDateStr}`,
            uid,
            title: summary,
            description,
            location,
            start: occ.start.toISOString(),
            end: occ.end.toISOString(),
            isAllDay,
            status,
            url,
            startDateStr: isAllDay ? occDateStr : undefined,
            endDateStr: isAllDay ? occ.end.toISOString().slice(0, 10) : undefined,
            isRecurring: true,
          });
        });
      }

      continue;
    }

    if (!inEvent) {
      // Calendar-level metadata properties
      if (line.startsWith('X-WR-CALNAME:')) {
        calendarName = unescapeIcsText(line.substring(13).trim());
      } else if (line.startsWith('X-WR-CALDESC:')) {
        calendarDescription = unescapeIcsText(line.substring(13).trim());
      } else if (line.startsWith('X-WR-TIMEZONE:') && !calendarTimezone) {
        calendarTimezone = resolveTimezone(line.substring(14).trim());
      }
      continue;
    }

    // Inside VEVENT: Parse key[;params]:value
    const colonIdx = line.indexOf(':');
    if (colonIdx === -1) continue;

    const keyPart = line.substring(0, colonIdx);
    const valuePart = line.substring(colonIdx + 1);

    const semicolonIdx = keyPart.indexOf(';');
    let key = keyPart;
    const params: Record<string, string> = {};

    if (semicolonIdx !== -1) {
      key = keyPart.substring(0, semicolonIdx).toUpperCase();
      const rawParams = keyPart.substring(semicolonIdx + 1).split(';');
      rawParams.forEach(p => {
        const eqIdx = p.indexOf('=');
        if (eqIdx !== -1) {
          const pKey = p.substring(0, eqIdx).toUpperCase();
          const pVal = p.substring(eqIdx + 1).replace(/^["']|["']$/g, '');
          params[pKey] = pVal;
        }
      });
    } else {
      key = key.toUpperCase();
    }

    if (!currentFields[key]) {
      currentFields[key] = [];
    }
    currentFields[key].push({ value: valuePart, params });
  }

  // Add all valid overridden instances
  for (const overridden of overriddenInstances.values()) {
    const sDate = new Date(overridden.start);
    const eDate = new Date(overridden.end);
    if (eDate >= windowStart && sDate <= windowEnd) {
      events.push(overridden);
    }
  }

  // Sort events chronologically by start date
  events.sort((a, b) => new Date(a.start).getTime() - new Date(b.start).getTime());

  // Free/Busy detection: When a calendar feed is in "See only free/busy (hide details)" mode,
  // Google Calendar emits "SUMMARY:Busy" for all events and omits all-day and free events.
  const isFreeBusy =
    events.length > 0 &&
    events.every(ev => ev.title.trim().toLowerCase() === 'busy');

  return {
    calendarName,
    calendarDescription,
    timezone: calendarTimezone,
    isFreeBusy,
    events,
    totalCount: events.length,
    fetchedAt: new Date().toISOString(),
  };
}

/**
 * Expands recurring events within display window with support for BYDAY, FREQ, INTERVAL, UNTIL, and fast-forward
 */
function expandRrule(
  origStart: Date,
  durationMs: number,
  rruleStr: string,
  windowStart: Date,
  windowEnd: Date,
  exdateSet: Set<string>,
  calendarTz?: string
): Array<{ start: Date; end: Date }> {
  const result: Array<{ start: Date; end: Date }> = [];
  const parts = rruleStr.split(';').reduce((acc, part) => {
    const [k, v] = part.split('=');
    if (k && v) acc[k.toUpperCase()] = v.toUpperCase();
    return acc;
  }, {} as Record<string, string>);

  const freq = parts['FREQ'] || 'WEEKLY';
  const interval = Math.max(1, parseInt(parts['INTERVAL'] || '1', 10));
  const count = parts['COUNT'] ? parseInt(parts['COUNT'], 10) : undefined;

  let untilDate: Date | null = null;
  if (parts['UNTIL']) {
    untilDate = parseIcsDate(parts['UNTIL'], undefined, calendarTz).date;
  }

  const DAY_MAP: Record<string, number> = {
    SU: 0,
    MO: 1,
    TU: 2,
    WE: 3,
    TH: 4,
    FR: 5,
    SA: 6,
  };

  const byDays = parts['BYDAY']
    ? parts['BYDAY']
        .split(',')
        .map(d => DAY_MAP[d.trim().replace(/^[-+0-9]+/, '')])
        .filter(d => d !== undefined)
    : undefined;

  const origParts = getWallClockParts(origStart, calendarTz);
  const pad = (n: number) => String(n).padStart(2, '0');

  if (freq === 'WEEKLY') {
    // If no BYDAY specified, default to the day of week of origStart
    const targetDays = byDays && byDays.length > 0 ? byDays : [origParts.dayOfWeek];

    // Compute base Sunday in calendar date terms
    const baseSunday = new Date(Date.UTC(origParts.year, origParts.month, origParts.day, 12, 0, 0));
    baseSunday.setUTCDate(baseSunday.getUTCDate() - origParts.dayOfWeek);

    let weekSunday = new Date(baseSunday.getTime());
    let generatedTotal = 0;

    // Fast-forward long-running recurrences if baseSunday is far before windowStart and no COUNT restriction
    if (!count && windowStart.getTime() - weekSunday.getTime() > 28 * 24 * 3600 * 1000) {
      const weeksDiff = Math.floor((windowStart.getTime() - weekSunday.getTime()) / (7 * 24 * 3600 * 1000));
      const jumpWeeks = Math.floor(weeksDiff / interval) * interval - 2 * interval;
      if (jumpWeeks > 0) {
        weekSunday.setUTCDate(weekSunday.getUTCDate() + jumpWeeks * 7);
      }
    }

    while (weekSunday <= windowEnd) {
      if (untilDate && weekSunday > untilDate) break;

      for (const dayOfWeek of targetDays) {
        const occDate = new Date(weekSunday.getTime());
        occDate.setUTCDate(weekSunday.getUTCDate() + dayOfWeek);

        const occYear = occDate.getUTCFullYear();
        const occMonth = occDate.getUTCMonth();
        const occDay = occDate.getUTCDate();

        // Convert the local date + original wall-clock time into UTC Date
        const occurrenceStart = localToUtc(
          occYear,
          occMonth,
          occDay,
          origParts.hour,
          origParts.min,
          origParts.sec,
          calendarTz
        );
        const occurrenceEnd = new Date(occurrenceStart.getTime() + durationMs);

        if (occurrenceStart < origStart) continue;
        if (untilDate && occurrenceStart > untilDate) break;
        if (count !== undefined && generatedTotal >= count) break;

        generatedTotal++;

        const occIsoDate = `${occYear}-${pad(occMonth + 1)}-${pad(occDay)}`;
        if (exdateSet.has(occIsoDate)) continue;

        if (occurrenceEnd >= windowStart && occurrenceStart <= windowEnd) {
          result.push({
            start: occurrenceStart,
            end: occurrenceEnd,
          });
        }
      }

      if (count !== undefined && generatedTotal >= count) break;
      weekSunday.setUTCDate(weekSunday.getUTCDate() + 7 * interval);
      if (result.length > 1000) break; // Circuit breaker
    }

    return result;
  }

  // Daily, Monthly, and Yearly recurrences
  let currDate = new Date(Date.UTC(origParts.year, origParts.month, origParts.day, 12, 0, 0));
  let generatedTotal = 0;

  // Fast-forward for DAILY
  if (freq === 'DAILY' && !count && windowStart.getTime() - currDate.getTime() > 14 * 24 * 3600 * 1000) {
    const daysDiff = Math.floor((windowStart.getTime() - currDate.getTime()) / (24 * 3600 * 1000));
    const jumpDays = Math.floor(daysDiff / interval) * interval - 2 * interval;
    if (jumpDays > 0) {
      currDate.setUTCDate(currDate.getUTCDate() + jumpDays);
    }
  }

  // Fast-forward for MONTHLY
  if (freq === 'MONTHLY' && !count) {
    const monthsDiff =
      (windowStart.getUTCFullYear() - currDate.getUTCFullYear()) * 12 +
      (windowStart.getUTCMonth() - currDate.getUTCMonth());
    if (monthsDiff > 6) {
      const jumpMonths = Math.floor(monthsDiff / interval) * interval - 2 * interval;
      if (jumpMonths > 0) {
        currDate.setUTCMonth(currDate.getUTCMonth() + jumpMonths);
      }
    }
  }

  const maxSafety = count || 1500;

  while (generatedTotal < maxSafety) {
    const occYear = currDate.getUTCFullYear();
    const occMonth = currDate.getUTCMonth();
    const occDay = currDate.getUTCDate();

    const occurrenceStart = localToUtc(
      occYear,
      occMonth,
      occDay,
      origParts.hour,
      origParts.min,
      origParts.sec,
      calendarTz
    );
    const occurrenceEnd = new Date(occurrenceStart.getTime() + durationMs);

    if (untilDate && occurrenceStart > untilDate) break;
    if (occurrenceStart > windowEnd) break;

    if (occurrenceStart >= origStart) {
      generatedTotal++;
      const occIsoDate = `${occYear}-${pad(occMonth + 1)}-${pad(occDay)}`;
      if (!exdateSet.has(occIsoDate)) {
        if (occurrenceEnd >= windowStart && occurrenceStart <= windowEnd) {
          result.push({
            start: occurrenceStart,
            end: occurrenceEnd,
          });
        }
      }
    }

    if (count !== undefined && generatedTotal >= count) break;

    if (freq === 'DAILY') {
      currDate.setUTCDate(currDate.getUTCDate() + interval);
    } else if (freq === 'MONTHLY') {
      currDate.setUTCMonth(currDate.getUTCMonth() + interval);
    } else if (freq === 'YEARLY') {
      currDate.setUTCFullYear(currDate.getUTCFullYear() + interval);
    } else {
      break;
    }

    if (result.length > 1000) break; // Circuit breaker
  }

  return result;
}

/**
 * Normalizes input feed URL:
 * - Converts webcal:// to https://
 * - Automatically detects Google Calendar web embed URLs (/calendar/embed?src=...) and converts to direct .ics endpoint
 * - Automatically detects Google Calendar cid URLs (/calendar/u/0?cid=...) and converts to direct .ics endpoint
 * - Ensures https for Google and Microsoft endpoints
 */
export function normalizeCalendarUrl(url: string): string {
  let clean = url.trim();

  // Convert webcal protocol
  if (clean.startsWith('webcal://')) {
    clean = 'https://' + clean.substring(9);
  } else if (clean.startsWith('http://')) {
    if (
      clean.includes('google.com') ||
      clean.includes('office365.com') ||
      clean.includes('outlook.com') ||
      clean.includes('live.com')
    ) {
      clean = 'https://' + clean.substring(7);
    }
  }

  // Handle Google Calendar web URLs
  try {
    const parsed = new URL(clean);
    if (parsed.hostname.includes('calendar.google.com')) {
      const src = parsed.searchParams.get('src') || parsed.searchParams.get('cid');
      if (src && !parsed.pathname.endsWith('.ics')) {
        return `https://calendar.google.com/calendar/ical/${encodeURIComponent(src)}/public/basic.ics`;
      }
    }
  } catch {
    // ignore parse error, return clean string
  }

  return clean;
}

/**
 * Fetches and parses an external calendar feed with caching
 */
export async function fetchCalendarFeed(
  feedUrl: string,
  options?: { forceRefresh?: boolean }
): Promise<{ result: CalendarFeedResult; rawIcs: string }> {
  const normalizedUrl = normalizeCalendarUrl(feedUrl);
  const now = Date.now();

  if (!options?.forceRefresh) {
    const cached = feedCache.get(normalizedUrl);
    if (cached && now - cached.cachedAt < CACHE_TTL_MS) {
      return { result: cached.data, rawIcs: cached.rawIcs };
    }
  }

  const response = await fetch(normalizedUrl, {
    method: 'GET',
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36 (compatible; LedgerSystemCalendar/2.0)',
      Accept: 'text/calendar, text/plain, */*',
      'Cache-Control': 'no-cache',
    },
    signal: AbortSignal.timeout(15000), // 15s timeout
  });

  if (!response.ok) {
    throw new Error(`Calendar feed returned HTTP status ${response.status}: ${response.statusText}`);
  }

  const icsText = await response.text();

  if (!icsText.includes('BEGIN:VCALENDAR')) {
    // Check if user provided an embed link that was private or HTML page
    if (icsText.includes('<!DOCTYPE html') || icsText.includes('<html')) {
      throw new Error(
        'The calendar feed returned an HTML webpage instead of an iCal feed. If using Google Calendar, please copy the "Public address in iCal format" (.ics URL) from your Google Calendar Settings.'
      );
    }
    throw new Error(
      'The URL provided does not point to a valid iCalendar (.ics) feed. Please ensure it is an iCal or Outlook/Google ICS link.'
    );
  }

  const parsed = parseIcs(icsText);

  // Update cache
  feedCache.set(normalizedUrl, {
    data: parsed,
    rawIcs: icsText,
    cachedAt: now,
  });

  return { result: parsed, rawIcs: icsText };
}

/**
 * Clears the feed cache
 */
export function clearFeedCache(feedUrl?: string) {
  if (feedUrl) {
    feedCache.delete(normalizeCalendarUrl(feedUrl));
  } else {
    feedCache.clear();
  }
}
