/**
 * Native RFC 5545 iCalendar (.ics) Generator
 * Produces standards-compliant VCALENDAR feeds and single-event downloads
 * compatible with Google Calendar, Microsoft Outlook / M365, and Apple Calendar.
 */

export interface NativeCalendarEvent {
  id: string;
  uid: string;
  title: string;
  description: string;
  category: string;
  location: string;
  locationAddress?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  placeId?: string | null;
  start: string; // ISO 8601
  end: string;   // ISO 8601
  isAllDay: boolean;
  startDateStr?: string | null; // YYYY-MM-DD (inclusive)
  endDateStr?: string | null;   // YYYY-MM-DD (inclusive)
  status: string;
  volunteerEnabled?: boolean;
  volunteerInstructions?: string | null;
  volunteerSlots?: any[];
  volunteerSummary?: {
    totalSpots: number;
    filledSpots: number;
    openSpots: number;
    isSignedUpByMe: boolean;
    mySignedUpSlotIds: string[];
  };
  attachments?: any[];
  createdBy?: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
}

/**
 * Escapes RFC 5545 text property values (SUMMARY, DESCRIPTION, LOCATION, CATEGORIES).
 */
function escapeIcsText(value: string): string {
  if (!value) return '';
  return value
    .replace(/\\/g, '\\\\')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

/**
 * Folds long content lines at 75 octets per RFC 5545 Section 3.1.
 */
function foldIcsLine(line: string): string {
  const bytes = Buffer.from(line, 'utf8');
  if (bytes.length <= 75) return line;

  const segments: string[] = [];
  let current = '';
  let currentBytes = 0;

  for (const ch of line) {
    const chBytes = Buffer.byteLength(ch, 'utf8');
    const limit = segments.length === 0 ? 75 : 74; // Continuation lines start with 1 space
    if (currentBytes + chBytes > limit && current.length > 0) {
      segments.push(current);
      current = ch;
      currentBytes = chBytes;
    } else {
      current += ch;
      currentBytes += chBytes;
    }
  }
  if (current.length > 0) {
    segments.push(current);
  }

  return segments.join('\r\n ');
}

/**
 * Formats a JS Date into RFC 5545 UTC timestamp: YYYYMMDDTHHMMSSZ
 */
function formatIcsUtcDateTime(dateInput: string | Date): string {
  const d = typeof dateInput === 'string' ? new Date(dateInput) : dateInput;
  if (isNaN(d.getTime())) {
    return formatIcsUtcDateTime(new Date());
  }
  const pad = (n: number) => String(n).padStart(2, '0');
  return (
    `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}` +
    `T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`
  );
}

/**
 * Formats a YYYY-MM-DD date string to YYYYMMDD, optionally adding days.
 * RFC 5545 requires DTEND for VALUE=DATE to be exclusive (day after last inclusive day).
 */
function formatIcsDateOnly(dateStr: string, addDays = 0): string {
  const parts = dateStr.split('-').map(Number);
  if (parts.length !== 3 || parts.some(isNaN)) {
    const fallback = new Date();
    fallback.setUTCDate(fallback.getUTCDate() + addDays);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${fallback.getUTCFullYear()}${pad(fallback.getUTCMonth() + 1)}${pad(fallback.getUTCDate())}`;
  }
  const d = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] + addDays));
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}`;
}

/**
 * Builds the combined location string suitable for calendar apps.
 */
function buildIcsLocation(ev: NativeCalendarEvent): string {
  const name = (ev.location || '').trim();
  const addr = (ev.locationAddress || '').trim();
  if (name && addr) {
    if (addr.toLowerCase().includes(name.toLowerCase())) {
      return addr;
    }
    return `${name}, ${addr}`;
  }
  return name || addr;
}

/**
 * Emits a single VEVENT block as an array of unfolded lines.
 */
function buildVEventLines(ev: NativeCalendarEvent, hostDomain: string): string[] {
  const lines: string[] = ['BEGIN:VEVENT'];
  const uid = ev.uid && ev.uid.includes('@') ? ev.uid : `${ev.id}@${hostDomain}`;
  const dtStamp = formatIcsUtcDateTime(ev.updatedAt || ev.createdAt || new Date());

  lines.push(`UID:${uid}`);
  lines.push(`DTSTAMP:${dtStamp}`);

  if (ev.isAllDay) {
    const startStr = ev.startDateStr || ev.start.slice(0, 10);
    const endStr = ev.endDateStr || startStr;
    lines.push(`DTSTART;VALUE=DATE:${formatIcsDateOnly(startStr, 0)}`);
    lines.push(`DTEND;VALUE=DATE:${formatIcsDateOnly(endStr, 1)}`);
  } else {
    lines.push(`DTSTART:${formatIcsUtcDateTime(ev.start)}`);
    lines.push(`DTEND:${formatIcsUtcDateTime(ev.end)}`);
  }

  lines.push(`SUMMARY:${escapeIcsText(ev.title || 'Untitled Event')}`);

  if (ev.description && ev.description.trim()) {
    lines.push(`DESCRIPTION:${escapeIcsText(ev.description.trim())}`);
  }

  const locationStr = buildIcsLocation(ev);
  if (locationStr) {
    lines.push(`LOCATION:${escapeIcsText(locationStr)}`);
  }

  if (
    typeof ev.latitude === 'number' &&
    typeof ev.longitude === 'number' &&
    Number.isFinite(ev.latitude) &&
    Number.isFinite(ev.longitude)
  ) {
    lines.push(`GEO:${ev.latitude.toFixed(6)};${ev.longitude.toFixed(6)}`);
  }

  if (ev.category && ev.category.trim()) {
    lines.push(`CATEGORIES:${escapeIcsText(ev.category.trim())}`);
  }

  lines.push(`STATUS:${(ev.status || 'CONFIRMED').toUpperCase()}`);

  if (ev.createdAt) {
    lines.push(`CREATED:${formatIcsUtcDateTime(ev.createdAt)}`);
  }
  if (ev.updatedAt) {
    lines.push(`LAST-MODIFIED:${formatIcsUtcDateTime(ev.updatedAt)}`);
  }

  lines.push('END:VEVENT');
  return lines;
}

/**
 * Generates a full RFC 5545 VCALENDAR feed string for subscription or export.
 */
export function generateCalendarIcs(
  events: NativeCalendarEvent[],
  calendarName = 'Organization Calendar',
  hostDomain = 'ledgersystem.local'
): string {
  const safeName = calendarName.trim() || 'Organization Calendar';
  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//LedgerSystem//Native Event Calendar 1.0//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeIcsText(safeName)}`,
    `NAME:${escapeIcsText(safeName)}`,
    'REFRESH-INTERVAL;VALUE=DURATION:PT1H',
    'X-PUBLISHED-TTL:PT1H',
  ];

  for (const ev of events) {
    lines.push(...buildVEventLines(ev, hostDomain));
  }

  lines.push('END:VCALENDAR');
  return lines.map(foldIcsLine).join('\r\n') + '\r\n';
}

/**
 * Generates an RFC 5545 .ics string for a single event download.
 */
export function generateSingleEventIcs(
  event: NativeCalendarEvent,
  calendarName = 'Organization Calendar',
  hostDomain = 'ledgersystem.local'
): string {
  return generateCalendarIcs([event], calendarName, hostDomain);
}
