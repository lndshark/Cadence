/**
 * RFC 5545 iCalendar (ICS) Parser & Feed Handler
 * Supports Google Calendar, Microsoft 365 / Outlook, Apple Calendar, and Webcal feeds.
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
}

export interface CalendarFeedResult {
  calendarName: string;
  calendarDescription?: string;
  timezone?: string;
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
 * Parses iCalendar date-time strings into JS Date objects
 */
function parseIcsDate(valueStr: string, tzid?: string): { date: Date; isAllDay: boolean } {
  const cleanVal = valueStr.trim();

  // All-day date format: YYYYMMDD (e.g., 20261115)
  if (/^\d{8}$/.test(cleanVal)) {
    const year = parseInt(cleanVal.substring(0, 4), 10);
    const month = parseInt(cleanVal.substring(4, 6), 10) - 1;
    const day = parseInt(cleanVal.substring(6, 8), 10);
    // Use UTC midnight for all-day dates
    const date = new Date(Date.UTC(year, month, day, 0, 0, 0));
    return { date, isAllDay: true };
  }

  // Date-Time UTC format: YYYYMMDDTHHMMSSZ
  if (/^\d{8}T\d{6}Z$/.test(cleanVal)) {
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

    // If TZID contains UTC/GMT or Z
    if (tzid && (tzid.toUpperCase().includes('UTC') || tzid.toUpperCase().includes('GMT'))) {
      return { date: new Date(Date.UTC(year, month, day, hour, min, sec)), isAllDay: false };
    }

    // Default to local/browser interpretation
    const date = new Date(year, month, day, hour, min, sec);
    return { date, isAllDay: false };
  }

  // Fallback to standard Date parse
  const parsed = new Date(cleanVal);
  if (!isNaN(parsed.getTime())) {
    return { date: parsed, isAllDay: false };
  }

  return { date: new Date(), isAllDay: false };
}

/**
 * Parses RFC 5545 ICS string content into structured events
 */
export function parseIcs(
  rawIcs: string,
  options?: { windowStart?: Date; windowEnd?: Date }
): CalendarFeedResult {
  // 1. Unfold lines according to RFC 5545 section 3.1
  const unfolded = rawIcs
    .replace(/\r\n[ \t]/g, '')
    .replace(/\n[ \t]/g, '');

  const lines = unfolded.split(/\r?\n/);

  let calendarName = 'Organization Calendar';
  let calendarDescription = '';
  let timezone = '';

  const events: ParsedEvent[] = [];
  let inEvent = false;
  let currentFields: Record<string, { value: string; params: Record<string, string> }> = {};

  // Default display window: 3 months ago to 18 months ahead
  const now = new Date();
  const windowStart = options?.windowStart || new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000);
  const windowEnd = options?.windowEnd || new Date(now.getTime() + 540 * 24 * 60 * 60 * 1000);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;

    if (line === 'BEGIN:VCALENDAR') {
      continue;
    }

    if (line === 'BEGIN:VEVENT') {
      inEvent = true;
      currentFields = {};
      continue;
    }

    if (line === 'END:VEVENT') {
      inEvent = false;

      const summary = unescapeIcsText(currentFields['SUMMARY']?.value || 'Untitled Event');
      const description = unescapeIcsText(currentFields['DESCRIPTION']?.value || '');
      const location = unescapeIcsText(currentFields['LOCATION']?.value || '');
      const status = currentFields['STATUS']?.value || 'CONFIRMED';
      const uid = currentFields['UID']?.value || `evt_${events.length}_${Date.now()}`;
      const url = currentFields['URL']?.value || undefined;

      // Ignore cancelled events
      if (status.toUpperCase() === 'CANCELLED') {
        continue;
      }

      // Parse DTSTART
      const dtStartField = currentFields['DTSTART'];
      if (!dtStartField) continue;

      const { date: startDate, isAllDay } = parseIcsDate(
        dtStartField.value,
        dtStartField.params['TZID']
      );

      // Parse DTEND or calculate default
      let endDate = new Date(startDate.getTime() + (isAllDay ? 24 * 60 * 60 * 1000 : 60 * 60 * 1000));
      const dtEndField = currentFields['DTEND'];
      if (dtEndField) {
        endDate = parseIcsDate(dtEndField.value, dtEndField.params['TZID']).date;
      }

      const durationMs = endDate.getTime() - startDate.getTime();

      // Check for RRULE
      const rruleField = currentFields['RRULE']?.value;

      if (!rruleField) {
        // Single Occurrence
        if (startDate >= windowStart && startDate <= windowEnd) {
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
          });
        }
      } else {
        // Expand Recurring Event (Basic expansion for DAILY, WEEKLY, MONTHLY, YEARLY)
        const occurrences = expandRrule(
          startDate,
          durationMs,
          rruleField,
          windowStart,
          windowEnd
        );

        occurrences.forEach((occ, idx) => {
          events.push({
            id: `${uid}_${idx}`,
            uid,
            title: summary,
            description,
            location,
            start: occ.start.toISOString(),
            end: occ.end.toISOString(),
            isAllDay,
            status,
            url,
            isRecurring: true,
          });
        });
      }

      continue;
    }

    if (!inEvent) {
      // Calendar-level properties
      if (line.startsWith('X-WR-CALNAME:')) {
        calendarName = unescapeIcsText(line.substring('X-WR-CALNAME:'.length).trim());
      } else if (line.startsWith('X-WR-CALDESC:')) {
        calendarDescription = unescapeIcsText(line.substring('X-WR-CALDESC:'.length).trim());
      } else if (line.startsWith('X-WR-TIMEZONE:')) {
        timezone = line.substring('X-WR-TIMEZONE:'.length).trim();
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
          const pVal = p.substring(eqIdx + 1).replace(/"/g, '');
          params[pKey] = pVal;
        }
      });
    } else {
      key = key.toUpperCase();
    }

    currentFields[key] = { value: valuePart, params };
  }

  // Sort events chronologically by start date
  events.sort((a, b) => new Date(a.start).getTime() - new Date(b.start).getTime());

  return {
    calendarName,
    calendarDescription,
    timezone,
    events,
    totalCount: events.length,
    fetchedAt: new Date().toISOString(),
  };
}

/**
 * Expands recurring events within display window (DAILY, WEEKLY, MONTHLY, YEARLY)
 */
function expandRrule(
  origStart: Date,
  durationMs: number,
  rruleStr: string,
  windowStart: Date,
  windowEnd: Date
): Array<{ start: Date; end: Date }> {
  const result: Array<{ start: Date; end: Date }> = [];
  const parts = rruleStr.split(';').reduce((acc, part) => {
    const [k, v] = part.split('=');
    if (k && v) acc[k.toUpperCase()] = v.toUpperCase();
    return acc;
  }, {} as Record<string, string>);

  const freq = parts['FREQ'];
  const interval = parseInt(parts['INTERVAL'] || '1', 10);
  const count = parts['COUNT'] ? parseInt(parts['COUNT'], 10) : 100;
  let untilDate: Date | null = null;
  if (parts['UNTIL']) {
    untilDate = parseIcsDate(parts['UNTIL']).date;
  }

  let curr = new Date(origStart.getTime());
  let generated = 0;
  const maxIterations = Math.min(count, 150);

  while (generated < maxIterations) {
    if (untilDate && curr > untilDate) break;
    if (curr > windowEnd) break;

    if (curr >= windowStart && curr <= windowEnd) {
      result.push({
        start: new Date(curr.getTime()),
        end: new Date(curr.getTime() + durationMs),
      });
    }

    generated++;

    // Increment based on FREQUENCY
    if (freq === 'DAILY') {
      curr.setDate(curr.getDate() + interval);
    } else if (freq === 'WEEKLY') {
      curr.setDate(curr.getDate() + 7 * interval);
    } else if (freq === 'MONTHLY') {
      curr.setMonth(curr.getMonth() + interval);
    } else if (freq === 'YEARLY') {
      curr.setFullYear(curr.getFullYear() + interval);
    } else {
      // Unsupported frequency: break after initial occurrence
      break;
    }
  }

  return result;
}

/**
 * Normalizes input feed URL (converts webcal:// to https://)
 */
export function normalizeCalendarUrl(url: string): string {
  let clean = url.trim();
  if (clean.startsWith('webcal://')) {
    clean = 'https://' + clean.substring('webcal://'.length);
  } else if (clean.startsWith('http://')) {
    // Prefer https for modern Microsoft / Google endpoints
    if (clean.includes('google.com') || clean.includes('office365.com') || clean.includes('outlook.com')) {
      clean = 'https://' + clean.substring('http://'.length);
    }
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
      'User-Agent': 'Mozilla/5.0 (compatible; LedgerSystemCalendar/1.0)',
      'Accept': 'text/calendar, text/plain, */*',
      'Cache-Control': 'no-cache',
    },
    signal: AbortSignal.timeout(15000), // 15s timeout
  });

  if (!response.ok) {
    throw new Error(`Calendar feed returned HTTP status ${response.status}: ${response.statusText}`);
  }

  const icsText = await response.text();

  if (!icsText.includes('BEGIN:VCALENDAR')) {
    throw new Error('The URL provided does not point to a valid iCalendar (.ics) feed. Please ensure it is an iCal or Outlook/Google ICS link.');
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
