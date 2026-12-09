import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { getDb } from './db';

export type ReportDataset = 'students' | 'accounts' | 'transactions';
export type AccountScope = 'student_ledgers' | 'master' | 'all';
export type FilterOperator =
  | 'eq'
  | 'neq'
  | 'gt'
  | 'gte'
  | 'lt'
  | 'lte'
  | 'contains'
  | 'not_contains'
  | 'in'
  | 'is_true'
  | 'is_false'
  | 'is_empty'
  | 'is_not_empty';

export type GroupByField =
  | 'none'
  | 'category'
  | 'section'
  | 'schoolLevel'
  | 'graduationYear'
  | 'type'
  | 'month'
  | 'fiscalYear'
  | 'entity'
  | 'accountName'
  | 'studentName'
  | 'status';

export interface ReportFilter {
  field: string;
  operator: FilterOperator;
  value?: string;
  values?: string[];
}

export interface TransactionSubFilter {
  dateFrom?: string;
  dateTo?: string;
  type?: 'credit' | 'debit' | 'all';
  category?: string;
  descriptionContains?: string;
  entityContains?: string;
}

export interface NaturalLanguageReportSpec {
  title: string;
  interpretation?: string;
  isReadOnlyViolation?: boolean;
  rejectionReason?: string;
  dataset: ReportDataset;
  accountScope?: AccountScope;
  includeInactive?: boolean;
  onlyInactive?: boolean;
  excludeMirroredMaster?: boolean;
  dateFrom?: string;
  dateTo?: string;
  transactionFilter?: TransactionSubFilter;
  filters?: ReportFilter[];
  groupBy?: GroupByField;
  columns?: string[];
  sortBy?: string;
  sortDirection?: 'asc' | 'desc';
  limit?: number;
}

export interface GeneratedReportResult {
  title: string;
  interpretation: string;
  filename: string;
  dataset: ReportDataset;
  headers: string[];
  rows: (string | number)[][];
  summary: Array<{ label: string; value: string }>;
  totalMatchedRows: number;
  displayedRows: number;
  generatedAt: string;
}

interface RawUserRecord {
  id: string;
  name: string;
  email: string | null;
  phoneNumber: string | null;
  isAdmin: boolean;
  createdAt: string;
  lastEmailed: string | null;
  needsReview: boolean;
  reviewReason: string | null;
  balance: number;
}

interface RawStudentRecord {
  id: string;
  userId: string;
  name: string;
  graduationYear: number | string | null;
  section: string | null;
  schoolLevel: 'High School' | 'Middle School';
  isInactive: boolean;
  balance: number;
}

interface RawTransactionRecord {
  id: string;
  userId: string;
  studentId: string | null;
  type: 'credit' | 'debit';
  amount: number;
  date: string;
  description: string;
  category: string | null;
  entity: string | null;
  originalTxId: string | null;
  createdBy: string | null;
  fiscalYear?: number | null;
}

export interface LedgerSnapshot {
  users: RawUserRecord[];
  students: RawStudentRecord[];
  transactions: RawTransactionRecord[];
  categories: Array<{ name: string; type: string }>;
  fiscalYearStart: string;
  schoolYearStart: string;
  masterAccountName: string;
  masterAccountEnabled: boolean;
}

const MAX_QUERY_LENGTH = 500;
const MAX_REPORT_ROWS = 1000;

const READ_ONLY_VIOLATION_MESSAGE =
  'Natural-language report generation is strictly read-only and cannot create, modify, delete, or email ledger records.';

function createHttpError(statusCode: number, message: string): Error & { statusCode: number } {
  const err = new Error(message) as Error & { statusCode: number };
  err.statusCode = statusCode;
  return err;
}

/**
 * Runtime SQL read-only guard: ensures this module can NEVER execute any statement
 * other than a single SELECT query (no stacked statements, no DML/DDL/PRAGMA).
 */
export function assertReadOnlySql(sql: string): void {
  const stripped = sql
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/--[^\n]*/g, ' ')
    .trim();

  if (!/^SELECT\b/i.test(stripped)) {
    throw createHttpError(500, 'Read-only violation: only SELECT statements are permitted in report queries.');
  }
  if (stripped.includes(';')) {
    throw createHttpError(500, 'Read-only violation: stacked SQL statements are not permitted.');
  }
  if (
    /\b(INSERT|UPDATE|DELETE|DROP|ALTER|CREATE|REPLACE|ATTACH|DETACH|VACUUM|PRAGMA|REINDEX|BEGIN|COMMIT|ROLLBACK|SAVEPOINT|RELEASE)\b/i.test(
      stripped
    )
  ) {
    throw createHttpError(500, 'Read-only violation: mutating or administrative SQL keywords are forbidden.');
  }
}

export function queryAllRows(db: any, sql: string, params: any[] = []): any[] {
  assertReadOnlySql(sql);
  const stmt = db.prepare(sql);
  try {
    stmt.bind(params);
    const rows: any[] = [];
    while (stmt.step()) {
      rows.push(stmt.getAsObject());
    }
    return rows;
  } finally {
    stmt.free();
  }
}

/**
 * Server-side mutation-intent detector.
 * Rejects imperative write/action commands (e.g., "delete inactive students",
 * "update Alice's balance to 0", "charge all seniors $50", "send an email blast")
 * while allowing legitimate read-only queries containing accounting nouns/participles
 * (e.g., "show uniform charges", "all Write-Off credits", "flagged accounts", "created by Admin").
 */
export function detectMutationIntent(rawQuery: string): string | null {
  const q = rawQuery.trim();
  if (!q) return null;

  // Explicit SQL DML/DDL statements anywhere in the prompt
  if (
    /\b(DELETE\s+FROM|UPDATE\s+\w+\s+SET|INSERT\s+INTO|DROP\s+TABLE|ALTER\s+TABLE|TRUNCATE\s+TABLE|CREATE\s+TABLE)\b/i.test(
      q
    )
  ) {
    return READ_ONLY_VIOLATION_MESSAGE;
  }

  // Strip polite request prefixes to inspect the leading imperative verb
  const normalized = q
    .replace(
      /^(?:(?:please|kindly|hey|hi|hello)\s*,?\s*)*(?:(?:can|could|would|will)\s+you\s+(?:please\s+)?|(?:i\s+(?:want|need|would\s+like)\s+(?:you\s+)?to\s+)|(?:help\s+me\s+(?:to\s+)?)|(?:go\s+ahead\s+and\s+))*/i,
      ''
    )
    .trim();

  // Read-only leading verbs always pass the imperative-verb check
  if (
    /^(?:show|list|find|get|give|display|report|summarize|summarise|calculate|compute|count|total|sum|compare|break\s+down|breakdown|group|filter|search|lookup|look\s+up|view|export|generate|pull|fetch|tell|what|which|who|how\s+many|how\s+much|are\s+there|do\s+any)\b/i.test(
      normalized
    )
  ) {
    return null;
  }

  // Imperative write/mutation/side-effect verbs at the start of the command
  const imperativeWritePattern =
    /^(?:delete|remove|erase|purge|wipe|drop|truncate|clear|reset|update|modify|edit|change|alter|rename|set|fix|correct|adjust|insert|create|add|record|post|log|enter|apply|assign|charge|bill|debit|credit|refund|waive|transfer|pay|mark|flag|unflag|deactivate|reactivate|activate|archive|restore|import|upload|backup|send|email|notify|blast|message)\b/i;

  if (!imperativeWritePattern.test(normalized)) {
    return null;
  }

  // Guard against noun-phrase queries starting with "credit ..." / "debit ..." / "charge ..." / "email ..." / "log ..."
  // e.g., "credit transactions this month", "charge history for seniors", "email addresses missing"
  if (
    /^(?:credit|debit|charge|refund|transfer|email|backup|log)\s+(?:transactions?|history|report|summary|totals?|balances?|list|addresses?|status|entries|records?|categories|category|activity|breakdown|from|for|in|by|this|last|between|over|under|above|below)\b/i.test(
      normalized
    )
  ) {
    return null;
  }

  // "create/generate a report..." is a read-only request for a report, not a ledger mutation
  if (/^(?:create|make|build)\s+(?:a\s+|an\s+|me\s+a\s+)?(?:custom\s+)?(?:report|summary|list|table|export|breakdown)\b/i.test(normalized)) {
    return null;
  }

  return READ_ONLY_VIOLATION_MESSAGE;
}

function roundMoney(val: number): number {
  const num = Number(val) || 0;
  if (Math.abs(num) < 0.005) return 0;
  const rounded = (Math.sign(num) * Math.round((Math.abs(num) + Number.EPSILON) * 100)) / 100;
  return Object.is(rounded, -0) || Math.abs(rounded) < 0.005 ? 0 : rounded;
}

export function formatMoney(val: number): string {
  const normalized = roundMoney(val);
  const abs = Math.abs(normalized).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return normalized < 0 ? `-$${abs}` : `$${abs}`;
}

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (year < 1900 || year > 2200 || month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

/**
 * Extracts a timezone-independent calendar date string (YYYY-MM-DD) from an ISO date
 * or timestamp string without UTC-to-local day shift bugs.
 */
export function extractDateYmd(dateStr: string | null | undefined): string | null {
  if (!dateStr || typeof dateStr !== 'string') return null;
  const trimmed = dateStr.trim();
  if (!trimmed) return null;

  const isoMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})(?:$|[T\s])/);
  if (isoMatch) {
    const y = parseInt(isoMatch[1], 10);
    const m = parseInt(isoMatch[2], 10);
    const d = parseInt(isoMatch[3], 10);
    if (!isValidCalendarDate(y, m, d)) return null;
    return `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`;
  }

  // Fallback for non-ISO date formats if any exist in legacy data
  const parsed = new Date(trimmed);
  if (isNaN(parsed.getTime())) return null;
  return `${parsed.getFullYear()}-${String(parsed.getMonth() + 1).padStart(2, '0')}-${String(
    parsed.getDate()
  ).padStart(2, '0')}`;
}

function validateDateBoundYmd(dateStr: string | undefined, label: string): string | null {
  if (dateStr === undefined || dateStr === null) return null;
  if (typeof dateStr !== 'string') {
    throw createHttpError(422, `Invalid ${label} date value. Expected YYYY-MM-DD.`);
  }
  const trimmed = dateStr.trim();
  if (!trimmed) return null;

  const match = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) {
    throw createHttpError(422, `Invalid ${label} date "${trimmed}". Expected YYYY-MM-DD.`);
  }
  const y = parseInt(match[1], 10);
  const m = parseInt(match[2], 10);
  const d = parseInt(match[3], 10);
  if (!isValidCalendarDate(y, m, d)) {
    throw createHttpError(422, `Invalid calendar date "${trimmed}" for ${label}.`);
  }
  return trimmed;
}

export function formatShortDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const ymd = extractDateYmd(iso);
  if (!ymd) return String(iso);
  const [yStr, mStr, dStr] = ymd.split('-');
  const localNoon = new Date(parseInt(yStr, 10), parseInt(mStr, 10) - 1, parseInt(dStr, 10));
  return localNoon.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
}

export function getMonthKey(isoDate: string): string {
  const ymd = extractDateYmd(isoDate);
  return ymd ? ymd.slice(0, 7) : 'Unknown Month';
}

function computeSchoolLevel(
  graduationYear: number | string | null | undefined,
  schoolYearStartStr: string = '08-01',
  refDate: Date = new Date()
): 'High School' | 'Middle School' {
  if (!graduationYear) return 'High School';
  const gradYearNum =
    typeof graduationYear === 'number'
      ? graduationYear
      : parseInt(String(graduationYear).trim(), 10);
  if (isNaN(gradYearNum)) return 'High School';

  const [monthStr, dayStr] = (schoolYearStartStr || '08-01').split('-');
  let startMonth = parseInt(monthStr, 10);
  let startDay = parseInt(dayStr, 10);
  if (isNaN(startMonth) || startMonth < 1 || startMonth > 12) startMonth = 8;
  if (isNaN(startDay) || startDay < 1 || startDay > 31) startDay = 1;

  const currentCalYear = refDate.getFullYear();
  const currentMonth = refDate.getMonth() + 1;
  const currentDay = refDate.getDate();

  const isAfterOrOnCutoff =
    currentMonth > startMonth || (currentMonth === startMonth && currentDay >= startDay);
  const academicStartYear = isAfterOrOnCutoff ? currentCalYear : currentCalYear - 1;
  const seniorGradYear = academicStartYear + 1;

  return gradYearNum >= seniorGradYear + 4 ? 'Middle School' : 'High School';
}

function computeSeniorGradYear(schoolYearStartStr: string = '08-01', refDate: Date = new Date()): number {
  const [monthStr, dayStr] = (schoolYearStartStr || '08-01').split('-');
  let startMonth = parseInt(monthStr, 10);
  let startDay = parseInt(dayStr, 10);
  if (isNaN(startMonth) || startMonth < 1 || startMonth > 12) startMonth = 8;
  if (isNaN(startDay) || startDay < 1 || startDay > 31) startDay = 1;

  const currentCalYear = refDate.getFullYear();
  const currentMonth = refDate.getMonth() + 1;
  const currentDay = refDate.getDate();
  const isAfterOrOnCutoff =
    currentMonth > startMonth || (currentMonth === startMonth && currentDay >= startDay);
  const academicStartYear = isAfterOrOnCutoff ? currentCalYear : currentCalYear - 1;
  return academicStartYear + 1;
}

function parseFyStartParts(fiscalYearStartStr: string = '07-01'): { m: number; d: number } {
  const [mStr, dStr] = (fiscalYearStartStr || '07-01').split('-');
  let m = parseInt(mStr, 10);
  let d = parseInt(dStr, 10);
  if (isNaN(m) || m < 1 || m > 12) m = 7;
  if (isNaN(d) || d < 1 || d > 31) d = 1;
  return { m, d };
}

function formatFyLabel(fyStartYear: number, fiscalYearStartStr: string = '07-01'): string {
  const { m, d } = parseFyStartParts(fiscalYearStartStr);
  if (m === 1 && d === 1) return `FY ${fyStartYear}`;
  return `FY ${fyStartYear}-${fyStartYear + 1}`;
}

function computeFiscalYearRangeForStartYear(
  fyStartYear: number,
  fiscalYearStartStr: string = '07-01'
): {
  startYear: number;
  start: string;
  end: string;
  label: string;
} {
  const { m, d } = parseFyStartParts(fiscalYearStartStr);
  const startDate = new Date(fyStartYear, m - 1, d);
  const endDate = new Date(fyStartYear + 1, m - 1, d);
  endDate.setDate(endDate.getDate() - 1);

  const fmt = (dt: Date) =>
    `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;

  return {
    startYear: fyStartYear,
    start: fmt(startDate),
    end: fmt(endDate),
    label: formatFyLabel(fyStartYear, fiscalYearStartStr),
  };
}

function computeCurrentFiscalYearRange(fiscalYearStartStr: string = '07-01', refDate: Date = new Date()): {
  startYear: number;
  start: string;
  end: string;
  label: string;
} {
  const { m, d } = parseFyStartParts(fiscalYearStartStr);
  let fyStartYear = refDate.getFullYear();
  if (refDate.getMonth() + 1 < m || (refDate.getMonth() + 1 === m && refDate.getDate() < d)) {
    fyStartYear--;
  }
  return computeFiscalYearRangeForStartYear(fyStartYear, fiscalYearStartStr);
}

function getEffectiveTransactionFiscalYear(
  tx: RawTransactionRecord,
  fiscalYearStartStr: string = '07-01'
): number | null {
  if (
    tx.fiscalYear !== undefined &&
    tx.fiscalYear !== null &&
    Number.isInteger(Number(tx.fiscalYear)) &&
    Number(tx.fiscalYear) >= 1990 &&
    Number(tx.fiscalYear) <= 2150
  ) {
    return Number(tx.fiscalYear);
  }
  const ymd = extractDateYmd(tx.date);
  if (!ymd) return null;
  const [yStr, mStr, dStr] = ymd.split('-');
  const y = parseInt(yStr, 10);
  const mo = parseInt(mStr, 10);
  const day = parseInt(dStr, 10);
  const { m, d } = parseFyStartParts(fiscalYearStartStr);
  return mo < m || (mo === m && day < d) ? y - 1 : y;
}

/**
 * Checks if a [dateFrom, dateTo] pair corresponds exactly to a full fiscal year window.
 * If so, returns that fiscal year's start calendar year so manual tx.fiscalYear overrides are honored.
 */
function detectFullFiscalYearFromRange(
  dateFrom: string | null,
  dateTo: string | null,
  fiscalYearStartStr: string = '07-01'
): number | null {
  if (!dateFrom || !dateTo) return null;
  const candidateYear = parseInt(dateFrom.slice(0, 4), 10);
  if (!Number.isInteger(candidateYear)) return null;
  const expected = computeFiscalYearRangeForStartYear(candidateYear, fiscalYearStartStr);
  if (expected.start === dateFrom && expected.end === dateTo) {
    return candidateYear;
  }
  return null;
}

function matchesDateOrFiscalYearRange(
  tx: RawTransactionRecord,
  dateFrom: string | null,
  dateTo: string | null,
  fiscalYearStartStr: string = '07-01'
): boolean {
  if (!dateFrom && !dateTo) return true;
  const matchedFy = detectFullFiscalYearFromRange(dateFrom, dateTo, fiscalYearStartStr);
  if (matchedFy !== null) {
    return getEffectiveTransactionFiscalYear(tx, fiscalYearStartStr) === matchedFy;
  }
  const txYmd = extractDateYmd(tx.date);
  if (!txYmd) return false;
  if (dateFrom && txYmd < dateFrom) return false;
  if (dateTo && txYmd > dateTo) return false;
  return true;
}

function sanitizeFilename(title: string): string {
  const cleaned = title
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 60);
  const now = new Date();
  const dateStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
    now.getDate()
  ).padStart(2, '0')}`;
  return `${cleaned || 'Custom_Report'}_${dateStr}`;
}

/**
 * Load a strictly read-only, secret-free ledger snapshot directly from SQLite.
 * Explicitly excludes password_hash, password_resets, SMTP credentials, and Square tokens.
 */
export async function loadLedgerSnapshot(): Promise<LedgerSnapshot> {
  const db = await getDb();

  const settingsRows = queryAllRows(
    db,
    `SELECT key, value FROM settings
     WHERE key IN ('fiscalYearStart', 'schoolYearStart', 'masterAccountName', 'masterAccountEnabled')`
  );
  const settingsMap: Record<string, string> = {};
  for (const r of settingsRows) {
    settingsMap[r.key] = String(r.value ?? '');
  }

  const fiscalYearStart = settingsMap.fiscalYearStart || '07-01';
  const schoolYearStart = settingsMap.schoolYearStart || '08-01';
  const masterAccountName = settingsMap.masterAccountName || 'Master Account';
  const masterAccountEnabled = settingsMap.masterAccountEnabled !== '0';

  const rawUsers = queryAllRows(
    db,
    `SELECT
       u.id,
       u.name,
       u.email,
       u.phone_number as phoneNumber,
       u.is_admin as isAdmin,
       u.created_at as createdAt,
       u.last_emailed as lastEmailed,
       COALESCE(u.needs_review, 0) as needsReview,
       u.review_reason as reviewReason,
       COALESCE(
         (SELECT SUM(CASE WHEN t.type = 'credit' THEN t.amount ELSE -t.amount END)
          FROM transactions t
          WHERE t.user_id = u.id),
         0
       ) as balance
     FROM users u
     ORDER BY u.name ASC`
  );

  const users: RawUserRecord[] = rawUsers.map(u => ({
    id: String(u.id),
    name: String(u.name || ''),
    email: u.email ? String(u.email) : null,
    phoneNumber: u.phoneNumber ? String(u.phoneNumber) : null,
    isAdmin: Boolean(u.isAdmin),
    createdAt: String(u.createdAt || ''),
    lastEmailed: u.lastEmailed ? String(u.lastEmailed) : null,
    needsReview: Boolean(u.needsReview),
    reviewReason: u.reviewReason ? String(u.reviewReason) : null,
    balance: roundMoney(Number(u.balance) || 0),
  }));

  const rawStudents = queryAllRows(
    db,
    `SELECT
       s.id,
       s.user_id as userId,
       s.name,
       s.graduation_year as graduationYear,
       s.section,
       COALESCE(s.is_inactive, 0) as isInactive,
       COALESCE(
         (SELECT SUM(CASE WHEN t.type = 'credit' THEN t.amount ELSE -t.amount END)
          FROM transactions t
          WHERE t.student_id = s.id
            AND t.user_id != 'system_master_account'),
         0
       ) as balance
     FROM students s
     ORDER BY s.name ASC`
  );

  const students: RawStudentRecord[] = rawStudents.map(s => ({
    id: String(s.id),
    userId: String(s.userId),
    name: String(s.name || ''),
    graduationYear: s.graduationYear ?? null,
    section: s.section ? String(s.section) : null,
    schoolLevel: computeSchoolLevel(s.graduationYear, schoolYearStart),
    isInactive: Boolean(s.isInactive),
    balance: roundMoney(Number(s.balance) || 0),
  }));

  const rawTransactions = queryAllRows(
    db,
    `SELECT
       id,
       user_id as userId,
       student_id as studentId,
       type,
       amount,
       date,
       description,
       category,
       entity,
       original_tx_id as originalTxId,
       created_by as createdBy,
       fiscal_year as fiscalYear
     FROM transactions
     ORDER BY date DESC`
  );

  const transactions: RawTransactionRecord[] = rawTransactions.map(t => ({
    id: String(t.id),
    userId: String(t.userId),
    studentId: t.studentId ? String(t.studentId) : null,
    type: t.type === 'credit' ? 'credit' : 'debit',
    amount: roundMoney(Number(t.amount) || 0),
    date: String(t.date || ''),
    description: String(t.description || ''),
    category: t.category ? String(t.category) : null,
    entity: t.entity ? String(t.entity) : null,
    originalTxId: t.originalTxId ? String(t.originalTxId) : null,
    createdBy: t.createdBy ? String(t.createdBy) : null,
    fiscalYear:
      t.fiscalYear !== null && t.fiscalYear !== undefined && Number.isInteger(Number(t.fiscalYear))
        ? Number(t.fiscalYear)
        : null,
  }));

  const categories = queryAllRows(db, 'SELECT name, type FROM categories ORDER BY name ASC').map(c => ({
    name: String(c.name),
    type: String(c.type),
  }));

  return {
    users,
    students,
    transactions,
    categories,
    fiscalYearStart,
    schoolYearStart,
    masterAccountName,
    masterAccountEnabled,
  };
}

// Column registries (allowlisted fields only)
interface ColumnDef {
  key: string;
  label: string;
  format: 'text' | 'currency' | 'date' | 'boolean' | 'integer';
}

const STUDENT_COLUMNS: Record<string, ColumnDef> = {
  studentName: { key: 'studentName', label: 'Student', format: 'text' },
  parentName: { key: 'parentName', label: 'Parent / Account', format: 'text' },
  email: { key: 'email', label: 'Email', format: 'text' },
  phoneNumber: { key: 'phoneNumber', label: 'Phone', format: 'text' },
  section: { key: 'section', label: 'Section', format: 'text' },
  schoolLevel: { key: 'schoolLevel', label: 'School Level', format: 'text' },
  graduationYear: { key: 'graduationYear', label: 'Grad Year', format: 'text' },
  status: { key: 'status', label: 'Status', format: 'text' },
  studentBalance: { key: 'studentBalance', label: 'Student Balance', format: 'currency' },
  parentBalance: { key: 'parentBalance', label: 'Account Balance', format: 'currency' },
  totalCredits: { key: 'totalCredits', label: 'Credits', format: 'currency' },
  totalDebits: { key: 'totalDebits', label: 'Debits', format: 'currency' },
  netActivity: { key: 'netActivity', label: 'Net Activity', format: 'currency' },
  txCount: { key: 'txCount', label: 'Tx Count', format: 'integer' },
  needsReview: { key: 'needsReview', label: 'Flagged', format: 'boolean' },
  reviewReason: { key: 'reviewReason', label: 'Review Note', format: 'text' },
  hasEmail: { key: 'hasEmail', label: 'Has Email', format: 'boolean' },
  lastEmailed: { key: 'lastEmailed', label: 'Last Emailed', format: 'date' },
};

const ACCOUNT_COLUMNS: Record<string, ColumnDef> = {
  accountName: { key: 'accountName', label: 'Parent / Account', format: 'text' },
  email: { key: 'email', label: 'Email', format: 'text' },
  phoneNumber: { key: 'phoneNumber', label: 'Phone', format: 'text' },
  studentNames: { key: 'studentNames', label: 'Student(s)', format: 'text' },
  studentCount: { key: 'studentCount', label: 'Students', format: 'integer' },
  sections: { key: 'sections', label: 'Section(s)', format: 'text' },
  gradYears: { key: 'gradYears', label: 'Grad Year(s)', format: 'text' },
  schoolLevels: { key: 'schoolLevels', label: 'Level(s)', format: 'text' },
  status: { key: 'status', label: 'Status', format: 'text' },
  balance: { key: 'balance', label: 'Balance', format: 'currency' },
  totalCredits: { key: 'totalCredits', label: 'Credits', format: 'currency' },
  totalDebits: { key: 'totalDebits', label: 'Debits', format: 'currency' },
  netActivity: { key: 'netActivity', label: 'Net Activity', format: 'currency' },
  txCount: { key: 'txCount', label: 'Tx Count', format: 'integer' },
  needsReview: { key: 'needsReview', label: 'Flagged', format: 'boolean' },
  reviewReason: { key: 'reviewReason', label: 'Review Note', format: 'text' },
  hasEmail: { key: 'hasEmail', label: 'Has Email', format: 'boolean' },
  isAdmin: { key: 'isAdmin', label: 'Admin', format: 'boolean' },
  lastEmailed: { key: 'lastEmailed', label: 'Last Emailed', format: 'date' },
};

const TRANSACTION_COLUMNS: Record<string, ColumnDef> = {
  date: { key: 'date', label: 'Date', format: 'date' },
  fiscalYear: { key: 'fiscalYear', label: 'Fiscal Year', format: 'text' },
  accountName: { key: 'accountName', label: 'Account / Parent', format: 'text' },
  studentName: { key: 'studentName', label: 'Student', format: 'text' },
  section: { key: 'section', label: 'Section', format: 'text' },
  schoolLevel: { key: 'schoolLevel', label: 'Level', format: 'text' },
  graduationYear: { key: 'graduationYear', label: 'Grad Year', format: 'text' },
  type: { key: 'type', label: 'Type', format: 'text' },
  category: { key: 'category', label: 'Category', format: 'text' },
  description: { key: 'description', label: 'Description', format: 'text' },
  entity: { key: 'entity', label: 'Entity / Vendor', format: 'text' },
  amount: { key: 'amount', label: 'Amount', format: 'currency' },
  signedAmount: { key: 'signedAmount', label: 'Signed Amount', format: 'currency' },
  status: { key: 'status', label: 'Student Status', format: 'text' },
  createdBy: { key: 'createdBy', label: 'Recorded By', format: 'text' },
};

const GROUPED_COLUMNS: Record<string, ColumnDef> = {
  groupLabel: { key: 'groupLabel', label: 'Group', format: 'text' },
  count: { key: 'count', label: 'Count', format: 'integer' },
  totalCredits: { key: 'totalCredits', label: 'Total Credits', format: 'currency' },
  totalDebits: { key: 'totalDebits', label: 'Total Debits', format: 'currency' },
  netAmount: { key: 'netAmount', label: 'Net Total', format: 'currency' },
  totalAmount: { key: 'totalAmount', label: 'Total Amount', format: 'currency' },
  totalBalance: { key: 'totalBalance', label: 'Total Balance', format: 'currency' },
  averageAmount: { key: 'averageAmount', label: 'Average', format: 'currency' },
};

const VALID_OPERATORS = new Set<FilterOperator>([
  'eq',
  'neq',
  'gt',
  'gte',
  'lt',
  'lte',
  'contains',
  'not_contains',
  'in',
  'is_true',
  'is_false',
  'is_empty',
  'is_not_empty',
]);

const ALLOWED_FILTER_FIELDS: Record<ReportDataset, Set<string>> = {
  students: new Set([
    ...Object.keys(STUDENT_COLUMNS),
    'isInactive',
  ]),
  accounts: new Set([
    ...Object.keys(ACCOUNT_COLUMNS),
    'section',
    'graduationYear',
    'schoolLevel',
    'isInactive',
    'isMaster',
  ]),
  transactions: new Set([
    ...Object.keys(TRANSACTION_COLUMNS),
    'month',
    'isInactive',
    'isMaster',
  ]),
};

const FIELD_ALIASES: Record<ReportDataset, Record<string, string>> = {
  students: {
    balance: 'studentBalance',
    name: 'studentName',
    accountName: 'parentName',
    gradYear: 'graduationYear',
    level: 'schoolLevel',
    credits: 'totalCredits',
    debits: 'totalDebits',
    inactive: 'isInactive',
    flagged: 'needsReview',
    phone: 'phoneNumber',
  },
  accounts: {
    name: 'accountName',
    parentName: 'accountName',
    parentBalance: 'balance',
    studentBalance: 'balance',
    gradYear: 'graduationYear',
    level: 'schoolLevel',
    credits: 'totalCredits',
    debits: 'totalDebits',
    inactive: 'isInactive',
    flagged: 'needsReview',
    phone: 'phoneNumber',
  },
  transactions: {
    parentName: 'accountName',
    vendor: 'entity',
    gradYear: 'graduationYear',
    level: 'schoolLevel',
    inactive: 'isInactive',
    recordedBy: 'createdBy',
    memo: 'description',
    fy: 'fiscalYear',
    fiscal_year: 'fiscalYear',
  },
};

const FIELD_LABELS: Record<string, string> = {
  studentName: 'Student',
  parentName: 'Parent / Account',
  accountName: 'Account',
  email: 'Email',
  phoneNumber: 'Phone',
  section: 'Section',
  sections: 'Section',
  schoolLevel: 'School Level',
  schoolLevels: 'School Level',
  graduationYear: 'Grad Year',
  gradYears: 'Grad Year',
  status: 'Status',
  studentBalance: 'Student Balance',
  parentBalance: 'Account Balance',
  balance: 'Balance',
  totalCredits: 'Credits',
  totalDebits: 'Debits',
  netActivity: 'Net Activity',
  txCount: 'Tx Count',
  studentCount: 'Student Count',
  studentNames: 'Student(s)',
  needsReview: 'Flagged',
  reviewReason: 'Review Note',
  hasEmail: 'Has Email',
  isAdmin: 'Admin',
  isInactive: 'Inactive',
  isMaster: 'Master Account',
  lastEmailed: 'Last Emailed',
  date: 'Date',
  month: 'Month',
  fiscalYear: 'Fiscal Year',
  type: 'Type',
  category: 'Category',
  description: 'Description',
  entity: 'Entity / Vendor',
  amount: 'Amount',
  signedAmount: 'Signed Amount',
  createdBy: 'Recorded By',
  groupLabel: 'Group',
  count: 'Count',
  netAmount: 'Net Total',
  totalAmount: 'Total Amount',
  totalBalance: 'Total Balance',
  averageAmount: 'Average',
};

const NUMERIC_FIELDS = new Set([
  'studentBalance',
  'parentBalance',
  'balance',
  'totalCredits',
  'totalDebits',
  'netActivity',
  'txCount',
  'studentCount',
  'amount',
  'signedAmount',
  'graduationYear',
  'gradYears',
  'count',
  'netAmount',
  'totalAmount',
  'totalBalance',
  'averageAmount',
]);

const CURRENCY_FIELDS = new Set([
  'studentBalance',
  'parentBalance',
  'balance',
  'totalCredits',
  'totalDebits',
  'netActivity',
  'amount',
  'signedAmount',
  'netAmount',
  'totalAmount',
  'totalBalance',
  'averageAmount',
]);

const BOOLEAN_FIELDS = new Set(['isInactive', 'needsReview', 'hasEmail', 'isAdmin', 'isMaster']);
const DATE_FIELDS = new Set(['date', 'lastEmailed']);

function normalizeFieldName(dataset: ReportDataset, rawField: string): string {
  const trimmed = rawField.trim();
  const allowed = ALLOWED_FILTER_FIELDS[dataset];
  if (allowed.has(trimmed)) return trimmed;

  const aliases = FIELD_ALIASES[dataset];
  if (Object.prototype.hasOwnProperty.call(aliases, trimmed)) {
    return aliases[trimmed];
  }

  // Case-insensitive match against allowed fields and aliases
  const lower = trimmed.toLowerCase();
  for (const field of allowed) {
    if (field.toLowerCase() === lower) return field;
  }
  for (const [alias, canonical] of Object.entries(aliases)) {
    if (alias.toLowerCase() === lower) return canonical;
  }

  return trimmed;
}

function parseStrictNumber(raw: string | undefined): number | null {
  if (raw === undefined || raw === null) return null;
  const cleaned = String(raw).replace(/[$,\s]/g, '').trim();
  if (!cleaned) return null;
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : null;
}

function parseStrictBoolean(raw: string | undefined): boolean | null {
  if (raw === undefined || raw === null) return null;
  const lower = String(raw).trim().toLowerCase();
  if (lower === 'true' || lower === '1' || lower === 'yes') return true;
  if (lower === 'false' || lower === '0' || lower === 'no') return false;
  return null;
}

function validateAndNormalizeFilters(dataset: ReportDataset, rawFilters: ReportFilter[] | undefined): ReportFilter[] {
  if (!Array.isArray(rawFilters) || rawFilters.length === 0) return [];
  const allowed = ALLOWED_FILTER_FIELDS[dataset];
  const normalized: ReportFilter[] = [];

  for (const filter of rawFilters) {
    if (!filter || typeof filter.field !== 'string' || !filter.field.trim()) {
      throw createHttpError(422, 'Report query contained an incomplete filter without a field name.');
    }

    const field = normalizeFieldName(dataset, filter.field);
    if (!allowed.has(field)) {
      throw createHttpError(
        422,
        `Unsupported filter field "${filter.field}" for ${dataset} report. Please rephrase your query.`
      );
    }

    const op = filter.operator;
    if (!VALID_OPERATORS.has(op)) {
      throw createHttpError(422, `Unsupported filter operator "${String(op)}" on field "${field}".`);
    }

    if (op === 'is_true' || op === 'is_false' || op === 'is_empty' || op === 'is_not_empty') {
      normalized.push({ field, operator: op });
      continue;
    }

    if (BOOLEAN_FIELDS.has(field)) {
      if (op !== 'eq' && op !== 'neq') {
        throw createHttpError(422, `Operator "${op}" is not supported on boolean field "${field}".`);
      }
      const parsedBool = parseStrictBoolean(filter.value);
      if (parsedBool === null) {
        throw createHttpError(422, `Invalid boolean filter value "${String(filter.value ?? '')}" for "${field}".`);
      }
      normalized.push({ field, operator: op, value: String(parsedBool) });
      continue;
    }

    if (NUMERIC_FIELDS.has(field)) {
      if (op === 'in') {
        const rawList = Array.isArray(filter.values) && filter.values.length > 0
          ? filter.values
          : filter.value
          ? filter.value.split(',')
          : [];
        const parsedNums = rawList.map(v => parseStrictNumber(v)).filter((n): n is number => n !== null);
        if (parsedNums.length === 0) {
          throw createHttpError(422, `Filter on "${field}" requires at least one numeric value.`);
        }
        normalized.push({ field, operator: op, values: parsedNums.map(String) });
        continue;
      }

      if (op === 'contains' || op === 'not_contains') {
        // Allow contains/not_contains only on gradYears string-like matching if numeric fails, else treat cleanly
        const val = String(filter.value ?? '').trim();
        if (!val) {
          throw createHttpError(422, `Filter on "${field}" requires a non-empty value.`);
        }
        normalized.push({ field, operator: op, value: val });
        continue;
      }

      const targetNum = parseStrictNumber(filter.value);
      if (targetNum === null) {
        throw createHttpError(422, `Invalid numeric value "${String(filter.value ?? '')}" for filter on "${field}".`);
      }
      normalized.push({ field, operator: op, value: String(targetNum) });
      continue;
    }

    if (DATE_FIELDS.has(field)) {
      if (op === 'eq' || op === 'neq' || op === 'gt' || op === 'gte' || op === 'lt' || op === 'lte') {
        const ymd = validateDateBoundYmd(filter.value, field);
        if (!ymd) {
          throw createHttpError(422, `Date filter on "${field}" requires a valid YYYY-MM-DD value.`);
        }
        normalized.push({ field, operator: op, value: ymd });
        continue;
      }
    }

    if (op === 'in') {
      const rawList = Array.isArray(filter.values) && filter.values.length > 0
        ? filter.values
        : filter.value
        ? filter.value.split(',')
        : [];
      const cleaned = rawList.map(v => String(v).trim()).filter(Boolean);
      if (cleaned.length === 0) {
        throw createHttpError(422, `Filter on "${field}" requires at least one value.`);
      }
      normalized.push({ field, operator: op, values: cleaned });
      continue;
    }

    const strVal = String(filter.value ?? '').trim();
    if (!strVal) {
      throw createHttpError(422, `Filter on "${field}" requires a non-empty comparison value.`);
    }
    normalized.push({ field, operator: op, value: strVal });
  }

  return normalized;
}

function matchScalarValue(rawVal: any, field: string, filter: ReportFilter): boolean {
  const op = filter.operator;

  if (op === 'is_true') return Boolean(rawVal) === true;
  if (op === 'is_false') return Boolean(rawVal) === false;
  if (op === 'is_empty') return rawVal === null || rawVal === undefined || String(rawVal).trim() === '';
  if (op === 'is_not_empty') return rawVal !== null && rawVal !== undefined && String(rawVal).trim() !== '';

  if (BOOLEAN_FIELDS.has(field)) {
    const targetBool = parseStrictBoolean(filter.value);
    if (targetBool === null) return false;
    return op === 'eq' ? Boolean(rawVal) === targetBool : Boolean(rawVal) !== targetBool;
  }

  if (NUMERIC_FIELDS.has(field)) {
    // Prevent blank/null numeric fields (e.g., missing graduationYear) from coercing to 0!
    if (rawVal === null || rawVal === undefined || String(rawVal).trim() === '') {
      return false;
    }
    if (op === 'contains' || op === 'not_contains') {
      const strVal = String(rawVal).toLowerCase().trim();
      const targetStr = String(filter.value ?? '').toLowerCase().trim();
      return op === 'contains' ? strVal.includes(targetStr) : !strVal.includes(targetStr);
    }

    const numVal = Number(rawVal);
    if (!Number.isFinite(numVal)) return false;

    if (op === 'in') {
      const list = (filter.values || []).map(Number).filter(Number.isFinite);
      return list.some(n => Math.abs(numVal - n) < 0.0001);
    }

    const targetNum = parseStrictNumber(filter.value);
    if (targetNum === null) return false;

    switch (op) {
      case 'eq':
        return Math.abs(numVal - targetNum) < 0.0001;
      case 'neq':
        return Math.abs(numVal - targetNum) >= 0.0001;
      case 'gt':
        return numVal > targetNum;
      case 'gte':
        return numVal >= targetNum;
      case 'lt':
        return numVal < targetNum;
      case 'lte':
        return numVal <= targetNum;
      default:
        return false;
    }
  }

  if (DATE_FIELDS.has(field) && (op === 'eq' || op === 'neq' || op === 'gt' || op === 'gte' || op === 'lt' || op === 'lte')) {
    const recYmd = extractDateYmd(rawVal ? String(rawVal) : '');
    const targetYmd = filter.value || '';
    if (!recYmd || !targetYmd) return false;
    switch (op) {
      case 'eq':
        return recYmd === targetYmd;
      case 'neq':
        return recYmd !== targetYmd;
      case 'gt':
        return recYmd > targetYmd;
      case 'gte':
        return recYmd >= targetYmd;
      case 'lt':
        return recYmd < targetYmd;
      case 'lte':
        return recYmd <= targetYmd;
      default:
        return false;
    }
  }

  const strVal = String(rawVal ?? '').toLowerCase().trim();
  const targetStr = String(filter.value ?? '').toLowerCase().trim();

  switch (op) {
    case 'eq':
      return strVal === targetStr;
    case 'neq':
      return strVal !== targetStr;
    case 'contains':
      return strVal.includes(targetStr);
    case 'not_contains':
      return !strVal.includes(targetStr);
    case 'in': {
      const list = (filter.values || []).map(v => String(v).toLowerCase().trim()).filter(Boolean);
      return list.includes(strVal);
    }
    case 'gt':
      return strVal > targetStr;
    case 'gte':
      return strVal >= targetStr;
    case 'lt':
      return strVal < targetStr;
    case 'lte':
      return strVal <= targetStr;
    default:
      return false;
  }
}

function matchesFilter(record: Record<string, any>, filter: ReportFilter, dataset: ReportDataset): boolean {
  // Multi-student parent accounts: check membership across ALL linked children
  if (dataset === 'accounts') {
    let childList: any[] | null = null;
    let elemField = filter.field;

    if (filter.field === 'section' || filter.field === 'sections') {
      childList = Array.isArray(record._sections) ? record._sections : [];
      elemField = 'section';
    } else if (filter.field === 'graduationYear' || filter.field === 'gradYears') {
      childList = Array.isArray(record._gradYears) ? record._gradYears : [];
      elemField = 'graduationYear';
    } else if (filter.field === 'schoolLevel' || filter.field === 'schoolLevels') {
      childList = Array.isArray(record._schoolLevels) ? record._schoolLevels : [];
      elemField = 'schoolLevel';
    }

    if (childList !== null) {
      if (filter.operator === 'is_empty') return childList.length === 0;
      if (filter.operator === 'is_not_empty') return childList.length > 0;
      if (filter.operator === 'neq' || filter.operator === 'not_contains') {
        return childList.every(item => matchScalarValue(item, elemField, filter));
      }
      // Positive filter: match if ANY linked child satisfies the condition
      return childList.some(item => matchScalarValue(item, elemField, filter));
    }
  }

  return matchScalarValue(record[filter.field], filter.field, filter);
}

function formatCellValue(value: any, format: ColumnDef['format']): string | number {
  if (value === null || value === undefined || value === '') {
    return format === 'currency' ? formatMoney(0) : format === 'integer' ? 0 : '—';
  }
  switch (format) {
    case 'currency':
      return formatMoney(Number(value) || 0);
    case 'date':
      return formatShortDate(String(value));
    case 'boolean':
      return value ? 'Yes' : 'No';
    case 'integer':
      return Math.round(Number(value) || 0);
    default:
      return String(value);
  }
}

function sortRecords(
  records: Array<Record<string, any>>,
  sortBy: string | undefined,
  sortDirection: 'asc' | 'desc' = 'desc'
): Array<Record<string, any>> {
  if (!sortBy || records.length <= 1) return records;
  const dir = sortDirection === 'asc' ? 1 : -1;

  return [...records].sort((a, b) => {
    const av = a[sortBy];
    const bv = b[sortBy];
    if (av === bv) return 0;
    if (av === null || av === undefined || av === '') return 1;
    if (bv === null || bv === undefined || bv === '') return -1;

    if (DATE_FIELDS.has(sortBy)) {
      const ay = extractDateYmd(String(av)) || String(av);
      const by = extractDateYmd(String(bv)) || String(bv);
      if (ay !== by) return ay.localeCompare(by) * dir;
      return String(av).localeCompare(String(bv)) * dir;
    }

    if (NUMERIC_FIELDS.has(sortBy)) {
      return ((Number(av) || 0) - (Number(bv) || 0)) * dir;
    }
    return String(av).localeCompare(String(bv), undefined, { numeric: true, sensitivity: 'base' }) * dir;
  });
}

interface NormalizedTxSubFilter {
  dateFrom: string | null;
  dateTo: string | null;
  type: 'credit' | 'debit' | 'all';
  category: string | null;
  descriptionContains: string | null;
  entityContains: string | null;
}

function normalizeTxSubFilter(sub?: TransactionSubFilter): NormalizedTxSubFilter | undefined {
  if (!sub) return undefined;
  const dateFrom = validateDateBoundYmd(sub.dateFrom, 'transaction start');
  const dateTo = validateDateBoundYmd(sub.dateTo, 'transaction end');
  if (dateFrom && dateTo && dateFrom > dateTo) {
    throw createHttpError(422, `Start date (${dateFrom}) cannot be after end date (${dateTo}).`);
  }
  const type = sub.type === 'credit' || sub.type === 'debit' ? sub.type : 'all';
  const category = sub.category?.trim() || null;
  const descriptionContains = sub.descriptionContains?.trim() || null;
  const entityContains = sub.entityContains?.trim() || null;

  if (!dateFrom && !dateTo && type === 'all' && !category && !descriptionContains && !entityContains) {
    return undefined;
  }

  return { dateFrom, dateTo, type, category, descriptionContains, entityContains };
}

function matchesTxSubFilter(
  tx: RawTransactionRecord,
  sub?: NormalizedTxSubFilter,
  fiscalYearStartStr: string = '07-01'
): boolean {
  if (!sub) return true;
  if (sub.dateFrom || sub.dateTo) {
    if (!matchesDateOrFiscalYearRange(tx, sub.dateFrom, sub.dateTo, fiscalYearStartStr)) {
      return false;
    }
  }
  if (sub.type !== 'all' && tx.type !== sub.type) return false;
  if (sub.category) {
    const cat = (tx.category || '').toLowerCase();
    if (!cat.includes(sub.category.toLowerCase())) return false;
  }
  if (sub.descriptionContains) {
    if (!tx.description.toLowerCase().includes(sub.descriptionContains.toLowerCase())) {
      return false;
    }
  }
  if (sub.entityContains) {
    if (!(tx.entity || '').toLowerCase().includes(sub.entityContains.toLowerCase())) {
      return false;
    }
  }
  return true;
}

function describeFilterPredicate(f: ReportFilter): string {
  const label = FIELD_LABELS[f.field] || f.field;
  const formatVal = (v: string | undefined) => {
    if (v === undefined) return '';
    if (CURRENCY_FIELDS.has(f.field)) {
      const n = parseStrictNumber(v);
      return n !== null ? formatMoney(n) : v;
    }
    if (DATE_FIELDS.has(f.field)) {
      return formatShortDate(v);
    }
    return NUMERIC_FIELDS.has(f.field) ? v : `"${v}"`;
  };

  switch (f.operator) {
    case 'is_true':
      return `${label} is Yes`;
    case 'is_false':
      return `${label} is No`;
    case 'is_empty':
      return `${label} is empty`;
    case 'is_not_empty':
      return `${label} is not empty`;
    case 'eq':
      return `${label} = ${formatVal(f.value)}`;
    case 'neq':
      return `${label} != ${formatVal(f.value)}`;
    case 'gt':
      return `${label} > ${formatVal(f.value)}`;
    case 'gte':
      return `${label} >= ${formatVal(f.value)}`;
    case 'lt':
      return `${label} < ${formatVal(f.value)}`;
    case 'lte':
      return `${label} <= ${formatVal(f.value)}`;
    case 'contains':
      return `${label} contains "${f.value}"`;
    case 'not_contains':
      return `${label} does not contain "${f.value}"`;
    case 'in':
      return `${label} in (${(f.values || []).map(v => formatVal(v)).join(', ')})`;
    default:
      return `${label} ${f.operator} ${f.value ?? ''}`.trim();
  }
}

export interface GroundedInterpretationContext {
  dataset: ReportDataset;
  accountScope: AccountScope;
  masterAccountName: string;
  onlyInactive: boolean;
  includeInactive: boolean;
  excludeMirroredMaster: boolean;
  dateFrom: string | null;
  dateTo: string | null;
  txSubFilter?: NormalizedTxSubFilter;
  filters: ReportFilter[];
  groupBy: GroupByField;
  sortBy: string;
  sortDirection: 'asc' | 'desc';
  explicitLimit: number | null;
}

/**
 * Generates a 100% deterministic, grounded explanation from the EXACT executed query parameters.
 * Eliminates any possibility of LLM prose hallucinating filters, scopes, or date ranges that did not run.
 */
export function buildGroundedInterpretation(ctx: GroundedInterpretationContext): string {
  const parts: string[] = [];

  // Dataset + scope
  let subject = '';
  if (ctx.dataset === 'students') {
    subject = ctx.onlyInactive
      ? 'Inactive student ledger records'
      : ctx.includeInactive
      ? 'All student ledger records (active and inactive)'
      : 'Active student ledger records';
  } else if (ctx.dataset === 'accounts') {
    const scopeText =
      ctx.accountScope === 'master'
        ? `${ctx.masterAccountName} only`
        : ctx.accountScope === 'all'
        ? `all accounts (including ${ctx.masterAccountName})`
        : 'parent/family accounts';
    const statusText =
      ctx.accountScope === 'master'
        ? ''
        : ctx.onlyInactive
        ? ' (inactive only)'
        : ctx.includeInactive
        ? ' (active and inactive)'
        : ' (active only)';
    subject = `${scopeText.charAt(0).toUpperCase()}${scopeText.slice(1)}${statusText}`;
  } else {
    const scopeText =
      ctx.accountScope === 'master'
        ? `${ctx.masterAccountName} transactions`
        : ctx.accountScope === 'all'
        ? ctx.excludeMirroredMaster
          ? `All ledger transactions (excluding mirrored ${ctx.masterAccountName} entries)`
          : 'All ledger transactions'
        : 'Student ledger transactions';
    const statusText = ctx.onlyInactive
      ? ' for inactive students/accounts only'
      : ctx.includeInactive
      ? ' (including inactive)'
      : ' (active only)';
    subject = `${scopeText}${statusText}`;
  }
  parts.push(subject);

  // Top-level date range (transactions dataset)
  if (ctx.dataset === 'transactions') {
    if (ctx.dateFrom && ctx.dateTo) {
      parts.push(`from ${formatShortDate(ctx.dateFrom)} through ${formatShortDate(ctx.dateTo)}`);
    } else if (ctx.dateFrom) {
      parts.push(`on or after ${formatShortDate(ctx.dateFrom)}`);
    } else if (ctx.dateTo) {
      parts.push(`on or before ${formatShortDate(ctx.dateTo)}`);
    }
  }

  // Transaction activity sub-filter (students / accounts datasets)
  if (ctx.dataset !== 'transactions' && ctx.txSubFilter) {
    const subBits: string[] = [];
    if (ctx.txSubFilter.type !== 'all') subBits.push(`${ctx.txSubFilter.type}s`);
    if (ctx.txSubFilter.category) subBits.push(`category matching "${ctx.txSubFilter.category}"`);
    if (ctx.txSubFilter.descriptionContains) subBits.push(`description matching "${ctx.txSubFilter.descriptionContains}"`);
    if (ctx.txSubFilter.entityContains) subBits.push(`entity matching "${ctx.txSubFilter.entityContains}"`);
    if (ctx.txSubFilter.dateFrom && ctx.txSubFilter.dateTo) {
      subBits.push(`${formatShortDate(ctx.txSubFilter.dateFrom)} – ${formatShortDate(ctx.txSubFilter.dateTo)}`);
    } else if (ctx.txSubFilter.dateFrom) {
      subBits.push(`since ${formatShortDate(ctx.txSubFilter.dateFrom)}`);
    } else if (ctx.txSubFilter.dateTo) {
      subBits.push(`through ${formatShortDate(ctx.txSubFilter.dateTo)}`);
    }
    if (subBits.length > 0) {
      parts.push(`with activity scoped to ${subBits.join(', ')}`);
    }
  }

  // Filter predicates
  if (ctx.filters.length > 0) {
    parts.push(`where ${ctx.filters.map(describeFilterPredicate).join(' AND ')}`);
  }

  // Grouping
  if (ctx.groupBy !== 'none') {
    const groupLabel = FIELD_LABELS[ctx.groupBy] || ctx.groupBy;
    parts.push(`grouped by ${groupLabel}`);
  }

  // Sorting
  const sortLabel = FIELD_LABELS[ctx.sortBy] || ctx.sortBy;
  parts.push(`sorted by ${sortLabel} (${ctx.sortDirection === 'asc' ? 'ascending' : 'descending'})`);

  // Explicit row limit
  if (ctx.explicitLimit !== null) {
    parts.push(`limited to top ${ctx.explicitLimit}`);
  }

  return `${parts.join(', ')}.`;
}

/**
 * Deterministically executes a validated NaturalLanguageReportSpec against a LedgerSnapshot.
 * Pure, exact arithmetic — zero raw SQL or LLM-fabricated numbers.
 */
export function executeReportSpec(
  spec: NaturalLanguageReportSpec,
  snapshot: LedgerSnapshot
): GeneratedReportResult {
  if (spec.isReadOnlyViolation) {
    throw createHttpError(400, spec.rejectionReason?.trim() || READ_ONLY_VIOLATION_MESSAGE);
  }

  const dataset: ReportDataset =
    spec.dataset === 'accounts' || spec.dataset === 'transactions' ? spec.dataset : 'students';
  const groupBy: GroupByField = spec.groupBy || 'none';

  const rawLimit = spec.limit !== undefined && spec.limit !== null ? Number(spec.limit) : null;
  const explicitLimit =
    rawLimit !== null && Number.isFinite(rawLimit) && rawLimit >= 1 && rawLimit < MAX_REPORT_ROWS
      ? Math.floor(rawLimit)
      : null;
  const limit = explicitLimit !== null ? explicitLimit : MAX_REPORT_ROWS;

  // Validate date bounds strictly (no silent ignoring of malformed dates)
  const topDateFrom = validateDateBoundYmd(spec.dateFrom, 'start');
  const topDateTo = validateDateBoundYmd(spec.dateTo, 'end');
  if (topDateFrom && topDateTo && topDateFrom > topDateTo) {
    throw createHttpError(422, `Start date (${topDateFrom}) cannot be after end date (${topDateTo}).`);
  }

  // Validate & normalize all filters strictly (no silent dropping of unknown fields)
  const normalizedFilters = validateAndNormalizeFilters(dataset, spec.filters);

  const effectiveTxSubFilter = normalizeTxSubFilter(
    spec.transactionFilter ||
      (dataset !== 'transactions' && (topDateFrom || topDateTo)
        ? { dateFrom: topDateFrom || undefined, dateTo: topDateTo || undefined }
        : undefined)
  );

  const userById = new Map<string, RawUserRecord>();
  for (const u of snapshot.users) {
    userById.set(u.id, u);
  }

  const studentById = new Map<string, RawStudentRecord>();
  const studentsByUser = new Map<string, RawStudentRecord[]>();
  const inactiveStudentIds = new Set<string>();
  const allInactiveUserIds = new Set<string>();

  for (const s of snapshot.students) {
    studentById.set(s.id, s);
    const list = studentsByUser.get(s.userId) || [];
    list.push(s);
    studentsByUser.set(s.userId, list);
    if (s.isInactive) inactiveStudentIds.add(s.id);
  }

  for (const u of snapshot.users) {
    if (u.id === 'system_master_account') continue;
    const sts = studentsByUser.get(u.id) || [];
    if (sts.length > 0 && sts.every(s => s.isInactive)) {
      allInactiveUserIds.add(u.id);
    }
  }

  const txById = new Map<string, RawTransactionRecord>();
  for (const t of snapshot.transactions) {
    txById.set(t.id, t);
  }

  let records: Array<Record<string, any>> = [];
  let columnRegistry: Record<string, ColumnDef> = STUDENT_COLUMNS;
  let defaultColumns: string[] = [];
  let defaultSortBy = 'studentName';
  let defaultSortDir: 'asc' | 'desc' = 'asc';

  const accountScope: AccountScope = spec.accountScope || 'student_ledgers';
  const onlyInactive = Boolean(spec.onlyInactive);
  const includeInactive =
    dataset === 'transactions'
      ? onlyInactive
        ? true
        : spec.includeInactive !== false
      : onlyInactive
      ? true
      : Boolean(spec.includeInactive);
  const excludeMirroredMaster = Boolean(spec.excludeMirroredMaster);

  if (dataset === 'students') {
    columnRegistry = STUDENT_COLUMNS;
    defaultColumns = ['studentName', 'parentName', 'section', 'schoolLevel', 'graduationYear', 'studentBalance'];
    defaultSortBy = 'studentName';
    defaultSortDir = 'asc';

    const txByStudent = new Map<string, { credits: number; debits: number; count: number }>();
    for (const tx of snapshot.transactions) {
      if (tx.userId === 'system_master_account') continue;
      if (!matchesTxSubFilter(tx, effectiveTxSubFilter, snapshot.fiscalYearStart)) continue;

      // Attribute account-level (studentId == null) transactions on a sole-student parent
      // to that sole student so totalCredits - totalDebits reconciles 100% with studentBalance.
      let targetStudentId = tx.studentId;
      if (!targetStudentId) {
        const siblings = studentsByUser.get(tx.userId) || [];
        if (siblings.length === 1) {
          targetStudentId = siblings[0].id;
        }
      }
      if (!targetStudentId) continue;

      const cur = txByStudent.get(targetStudentId) || { credits: 0, debits: 0, count: 0 };
      if (tx.type === 'credit') cur.credits += tx.amount;
      else cur.debits += tx.amount;
      cur.count += 1;
      txByStudent.set(targetStudentId, cur);
    }

    for (const s of snapshot.students) {
      const parent = userById.get(s.userId);
      if (!parent || parent.id === 'system_master_account') continue;
      if (onlyInactive && !s.isInactive) continue;
      if (!includeInactive && s.isInactive) continue;

      const siblings = studentsByUser.get(parent.id) || [];
      const effectiveStudentBalance = siblings.length > 1 ? s.balance : parent.balance;
      const agg = txByStudent.get(s.id) || { credits: 0, debits: 0, count: 0 };

      records.push({
        studentName: s.name,
        parentName: parent.name,
        email: parent.email || '',
        phoneNumber: parent.phoneNumber || '',
        section: s.section || 'Unassigned',
        schoolLevel: s.schoolLevel,
        graduationYear: s.graduationYear !== null && String(s.graduationYear).trim() !== ''
          ? Number(s.graduationYear) || s.graduationYear
          : '',
        isInactive: s.isInactive,
        status: s.isInactive ? 'Inactive' : 'Active',
        studentBalance: roundMoney(effectiveStudentBalance),
        parentBalance: roundMoney(parent.balance),
        totalCredits: roundMoney(agg.credits),
        totalDebits: roundMoney(agg.debits),
        netActivity: roundMoney(agg.credits - agg.debits),
        txCount: agg.count,
        needsReview: parent.needsReview,
        reviewReason: parent.reviewReason || '',
        hasEmail: Boolean(parent.email && parent.email.trim()),
        lastEmailed: parent.lastEmailed || '',
      });
    }
  } else if (dataset === 'accounts') {
    columnRegistry = ACCOUNT_COLUMNS;
    defaultColumns = ['accountName', 'email', 'studentNames', 'gradYears', 'balance'];
    defaultSortBy = 'accountName';
    defaultSortDir = 'asc';

    const txByUser = new Map<string, { credits: number; debits: number; count: number }>();
    for (const tx of snapshot.transactions) {
      if (!matchesTxSubFilter(tx, effectiveTxSubFilter, snapshot.fiscalYearStart)) continue;
      const cur = txByUser.get(tx.userId) || { credits: 0, debits: 0, count: 0 };
      if (tx.type === 'credit') cur.credits += tx.amount;
      else cur.debits += tx.amount;
      cur.count += 1;
      txByUser.set(tx.userId, cur);
    }

    for (const u of snapshot.users) {
      const isMaster = u.id === 'system_master_account';
      if (accountScope === 'student_ledgers' && isMaster) continue;
      if (accountScope === 'master' && !isMaster) continue;

      const sts = studentsByUser.get(u.id) || [];
      const isAllInactive = sts.length > 0 && sts.every(s => s.isInactive);

      if (onlyInactive && !isAllInactive) continue;
      if (!includeInactive && isAllInactive) continue;

      const agg = txByUser.get(u.id) || { credits: 0, debits: 0, count: 0 };
      const uniqueSections = Array.from(new Set(sts.map(s => s.section).filter((v): v is string => Boolean(v))));
      const uniqueGradYears = Array.from(
        new Set(
          sts
            .map(s => (s.graduationYear !== null && String(s.graduationYear).trim() !== '' ? Number(s.graduationYear) : NaN))
            .filter(n => Number.isFinite(n))
        )
      ).sort((a, b) => a - b);
      const uniqueLevels = Array.from(new Set(sts.map(s => s.schoolLevel).filter(Boolean)));

      records.push({
        accountName: isMaster ? snapshot.masterAccountName : u.name,
        email: u.email || '',
        phoneNumber: u.phoneNumber || '',
        studentNames: sts.map(s => s.name).join(', '),
        studentCount: sts.length,
        sections: uniqueSections.join(', '),
        section: uniqueSections.join(', ') || 'Unassigned',
        gradYears: uniqueGradYears.join(', '),
        graduationYear: uniqueGradYears[0] !== undefined ? uniqueGradYears[0] : '',
        schoolLevels: uniqueLevels.join(', '),
        schoolLevel: uniqueLevels.join(', '),
        _sections: uniqueSections,
        _gradYears: uniqueGradYears,
        _schoolLevels: uniqueLevels,
        isInactive: isAllInactive,
        status: isMaster ? 'Master Account' : isAllInactive ? 'Inactive' : sts.length === 0 ? 'Personnel / No Students' : 'Active',
        balance: roundMoney(u.balance),
        totalCredits: roundMoney(agg.credits),
        totalDebits: roundMoney(agg.debits),
        netActivity: roundMoney(agg.credits - agg.debits),
        txCount: agg.count,
        needsReview: u.needsReview,
        reviewReason: u.reviewReason || '',
        hasEmail: Boolean(u.email && u.email.trim()),
        isAdmin: u.isAdmin,
        isMaster,
        lastEmailed: u.lastEmailed || '',
      });
    }
  } else {
    // transactions dataset
    columnRegistry = TRANSACTION_COLUMNS;
    defaultColumns = ['date', 'accountName', 'studentName', 'type', 'category', 'description', 'amount'];
    defaultSortBy = 'date';
    defaultSortDir = 'desc';

    for (const tx of snapshot.transactions) {
      const isMaster = tx.userId === 'system_master_account';
      if (accountScope === 'student_ledgers' && isMaster) continue;
      if (accountScope === 'master' && !isMaster) continue;
      if (accountScope === 'all' && excludeMirroredMaster && isMaster && tx.originalTxId) continue;

      if (topDateFrom || topDateTo) {
        if (!matchesDateOrFiscalYearRange(tx, topDateFrom, topDateTo, snapshot.fiscalYearStart)) {
          continue;
        }
      }

      // Determine inactive linkage (handles both direct student txns and mirrored master txns)
      let isFromInactive = false;
      let resolvedStudent = tx.studentId ? studentById.get(tx.studentId) : undefined;
      if (!resolvedStudent && isMaster && tx.originalTxId) {
        const orig = txById.get(tx.originalTxId);
        if (orig?.studentId) {
          resolvedStudent = studentById.get(orig.studentId);
        }
        if (orig && !orig.studentId && allInactiveUserIds.has(orig.userId)) {
          isFromInactive = true;
        }
      }
      if (resolvedStudent && inactiveStudentIds.has(resolvedStudent.id)) {
        isFromInactive = true;
      } else if (!isMaster && !tx.studentId && allInactiveUserIds.has(tx.userId)) {
        isFromInactive = true;
      }

      if (onlyInactive && !isFromInactive) continue;
      if (!includeInactive && isFromInactive) continue;

      const parent = userById.get(tx.userId);
      const signed = tx.type === 'credit' ? tx.amount : -tx.amount;
      const effectiveFy = getEffectiveTransactionFiscalYear(tx, snapshot.fiscalYearStart);

      records.push({
        date: tx.date,
        month: getMonthKey(tx.date),
        fiscalYear: effectiveFy !== null ? formatFyLabel(effectiveFy, snapshot.fiscalYearStart) : '',
        accountName: isMaster ? snapshot.masterAccountName : parent?.name || 'Unknown Account',
        studentName: resolvedStudent?.name || (isMaster ? tx.entity || 'Master Account' : 'Account-Level'),
        section: resolvedStudent?.section || 'Unassigned',
        schoolLevel: resolvedStudent?.schoolLevel || '',
        graduationYear:
          resolvedStudent && resolvedStudent.graduationYear !== null && String(resolvedStudent.graduationYear).trim() !== ''
            ? Number(resolvedStudent.graduationYear) || resolvedStudent.graduationYear
            : '',
        type: tx.type,
        category: tx.category || 'Uncategorized',
        description: tx.description,
        entity: tx.entity || '',
        amount: roundMoney(tx.amount),
        signedAmount: roundMoney(signed),
        isInactive: isFromInactive,
        status: isFromInactive ? 'Inactive' : 'Active',
        isMaster,
        createdBy: tx.createdBy || '',
      });
    }
  }

  // Apply strictly validated allowlisted filters
  if (normalizedFilters.length > 0) {
    records = records.filter(rec => normalizedFilters.every(f => matchesFilter(rec, f, dataset)));
  }

  const safeTitle = (spec.title || 'Custom Report').trim().slice(0, 100) || 'Custom Report';

  // Grouping / Aggregation mode
  if (groupBy !== 'none') {
    const groupLabelTitleMap: Record<Exclude<GroupByField, 'none'>, string> = {
      category: 'Category',
      section: 'Section',
      schoolLevel: 'School Level',
      graduationYear: 'Graduation Year',
      type: 'Transaction Type',
      month: 'Month',
      fiscalYear: 'Fiscal Year',
      entity: 'Entity / Vendor',
      accountName: 'Parent / Account',
      studentName: 'Student',
      status: 'Status',
    };

    const groups = new Map<
      string,
      {
        groupLabel: string;
        count: number;
        totalCredits: number;
        totalDebits: number;
        netAmount: number;
        totalAmount: number;
        totalBalance: number;
      }
    >();

    for (const rec of records) {
      let rawKey: any;
      if (groupBy === 'month') {
        rawKey = rec.month || (rec.date ? getMonthKey(rec.date) : 'Unknown');
      } else if (groupBy === 'accountName') {
        rawKey = rec.accountName || rec.parentName || 'Unknown';
      } else if (dataset === 'accounts' && groupBy === 'graduationYear') {
        rawKey = rec.gradYears || 'Unspecified';
      } else {
        rawKey = rec[groupBy];
      }

      const keyStr =
        rawKey === null || rawKey === undefined || String(rawKey).trim() === ''
          ? 'Unspecified'
          : String(rawKey);

      const g = groups.get(keyStr) || {
        groupLabel: keyStr,
        count: 0,
        totalCredits: 0,
        totalDebits: 0,
        netAmount: 0,
        totalAmount: 0,
        totalBalance: 0,
      };

      g.count += 1;

      if (dataset === 'transactions') {
        const amt = Number(rec.amount) || 0;
        if (rec.type === 'credit') g.totalCredits += amt;
        else g.totalDebits += amt;
        g.netAmount = g.totalCredits - g.totalDebits;
        g.totalAmount += amt;
      } else {
        const bal = Number(dataset === 'students' ? rec.studentBalance : rec.balance) || 0;
        g.totalBalance += bal;
        g.totalCredits += Number(rec.totalCredits) || 0;
        g.totalDebits += Number(rec.totalDebits) || 0;
        g.netAmount = g.totalCredits - g.totalDebits;
        g.totalAmount += bal;
      }

      groups.set(keyStr, g);
    }

    let groupedRows = Array.from(groups.values()).map(g => ({
      groupLabel: g.groupLabel,
      count: g.count,
      totalCredits: roundMoney(g.totalCredits),
      totalDebits: roundMoney(g.totalDebits),
      netAmount: roundMoney(g.netAmount),
      totalAmount: roundMoney(g.totalAmount),
      totalBalance: roundMoney(g.totalBalance),
      averageAmount: roundMoney(g.totalAmount / Math.max(1, g.count)),
    }));

    const sortKey =
      spec.sortBy && Object.prototype.hasOwnProperty.call(GROUPED_COLUMNS, spec.sortBy)
        ? spec.sortBy
        : dataset === 'transactions'
        ? 'totalAmount'
        : 'totalBalance';
    const sortDir: 'asc' | 'desc' = spec.sortDirection === 'asc' ? 'asc' : 'desc';

    groupedRows = sortRecords(groupedRows, sortKey, sortDir) as typeof groupedRows;

    const totalMatchedRows = groupedRows.length;
    const sliced = groupedRows.slice(0, limit);
    const isTruncated = sliced.length < totalMatchedRows;

    const requestedCols = (spec.columns || []).filter(c =>
      Object.prototype.hasOwnProperty.call(GROUPED_COLUMNS, c)
    );
    const activeCols =
      requestedCols.length > 0
        ? requestedCols.includes('groupLabel')
          ? requestedCols
          : ['groupLabel', ...requestedCols]
        : dataset === 'transactions'
        ? ['groupLabel', 'count', 'totalCredits', 'totalDebits', 'netAmount']
        : ['groupLabel', 'count', 'totalBalance', 'averageAmount'];

    const headers = activeCols.map(c =>
      c === 'groupLabel' ? groupLabelTitleMap[groupBy] || 'Group' : GROUPED_COLUMNS[c].label
    );

    const rows = sliced.map(row =>
      activeCols.map(c => formatCellValue((row as Record<string, any>)[c], GROUPED_COLUMNS[c].format))
    );

    // Reconcile summary metrics directly against the displayed rows (sliced)
    const sumCredits = roundMoney(sliced.reduce((s, r) => s + r.totalCredits, 0));
    const sumDebits = roundMoney(sliced.reduce((s, r) => s + r.totalDebits, 0));
    const sumBalance = roundMoney(sliced.reduce((s, r) => s + r.totalBalance, 0));
    const sumCount = sliced.reduce((s, r) => s + r.count, 0);

    const summary: Array<{ label: string; value: string }> =
      dataset === 'transactions'
        ? [
            { label: isTruncated ? 'Groups Shown' : 'Groups', value: isTruncated ? `${sliced.length} of ${totalMatchedRows}` : String(totalMatchedRows) },
            { label: 'Transactions', value: String(sumCount) },
            { label: 'Total Credits', value: formatMoney(sumCredits) },
            { label: 'Total Debits', value: formatMoney(sumDebits) },
            { label: 'Net Total', value: formatMoney(sumCredits - sumDebits) },
          ]
        : [
            { label: isTruncated ? 'Groups Shown' : 'Groups', value: isTruncated ? `${sliced.length} of ${totalMatchedRows}` : String(totalMatchedRows) },
            { label: dataset === 'students' ? 'Matching Students' : 'Matching Accounts', value: String(sumCount) },
            { label: 'Combined Balance', value: formatMoney(sumBalance) },
          ];

    if (dataset !== 'transactions' && effectiveTxSubFilter) {
      summary.push({ label: 'Period Credits', value: formatMoney(sumCredits) });
      summary.push({ label: 'Period Debits', value: formatMoney(sumDebits) });
    }

    const groundedInterpretation = buildGroundedInterpretation({
      dataset,
      accountScope,
      masterAccountName: snapshot.masterAccountName,
      onlyInactive,
      includeInactive,
      excludeMirroredMaster,
      dateFrom: topDateFrom,
      dateTo: topDateTo,
      txSubFilter: effectiveTxSubFilter,
      filters: normalizedFilters,
      groupBy,
      sortBy: sortKey,
      sortDirection: sortDir,
      explicitLimit,
    });

    return {
      title: safeTitle,
      interpretation: groundedInterpretation,
      filename: sanitizeFilename(safeTitle),
      dataset,
      headers,
      rows,
      summary,
      totalMatchedRows,
      displayedRows: rows.length,
      generatedAt: new Date().toISOString(),
    };
  }

  // Detail (non-grouped) report
  const normalizedSortCandidate = spec.sortBy ? normalizeFieldName(dataset, spec.sortBy) : undefined;
  const validSortBy =
    normalizedSortCandidate && Object.prototype.hasOwnProperty.call(columnRegistry, normalizedSortCandidate)
      ? normalizedSortCandidate
      : defaultSortBy;
  const sortDir: 'asc' | 'desc' = spec.sortDirection || defaultSortDir;

  const sorted = sortRecords(records, validSortBy, sortDir);
  const totalMatchedRows = sorted.length;
  const sliced = sorted.slice(0, limit);
  const isTruncated = sliced.length < totalMatchedRows;

  const requestedCols = (spec.columns || [])
    .map(c => normalizeFieldName(dataset, c))
    .filter(c => Object.prototype.hasOwnProperty.call(columnRegistry, c));
  const uniqueRequestedCols = Array.from(new Set(requestedCols));
  const activeCols = uniqueRequestedCols.length > 0 ? uniqueRequestedCols : defaultColumns;

  const headers = activeCols.map(c => columnRegistry[c].label);
  const rows = sliced.map(rec =>
    activeCols.map(c => formatCellValue(rec[c], columnRegistry[c].format))
  );

  // Reconcile summary KPIs against displayed rows (sliced) so cards always match the table & CSV to the penny
  let summary: Array<{ label: string; value: string }> = [];
  if (dataset === 'transactions') {
    const credits = roundMoney(sliced.filter(r => r.type === 'credit').reduce((s, r) => s + (Number(r.amount) || 0), 0));
    const debits = roundMoney(sliced.filter(r => r.type === 'debit').reduce((s, r) => s + (Number(r.amount) || 0), 0));
    summary = [
      {
        label: isTruncated ? 'Transactions Shown' : 'Matching Transactions',
        value: isTruncated ? `${sliced.length} of ${totalMatchedRows}` : String(totalMatchedRows),
      },
      { label: 'Total Credits', value: formatMoney(credits) },
      { label: 'Total Debits', value: formatMoney(debits) },
      { label: 'Net Total', value: formatMoney(credits - debits) },
    ];
  } else if (dataset === 'students') {
    const combinedBal = roundMoney(sliced.reduce((s, r) => s + (Number(r.studentBalance) || 0), 0));
    const totalOwed = roundMoney(
      sliced
        .filter(r => Number(r.studentBalance) < 0)
        .reduce((s, r) => s + Math.abs(Number(r.studentBalance)), 0)
    );
    summary = [
      {
        label: isTruncated ? 'Students Shown' : 'Matching Students',
        value: isTruncated ? `${sliced.length} of ${totalMatchedRows}` : String(totalMatchedRows),
      },
      { label: 'Combined Balance', value: formatMoney(combinedBal) },
      { label: 'Total Owed (Negative)', value: formatMoney(totalOwed) },
    ];
    if (effectiveTxSubFilter) {
      const periodCredits = roundMoney(sliced.reduce((s, r) => s + (Number(r.totalCredits) || 0), 0));
      const periodDebits = roundMoney(sliced.reduce((s, r) => s + (Number(r.totalDebits) || 0), 0));
      summary.push({ label: 'Period Credits', value: formatMoney(periodCredits) });
      summary.push({ label: 'Period Debits', value: formatMoney(periodDebits) });
    }
  } else {
    const combinedBal = roundMoney(sliced.reduce((s, r) => s + (Number(r.balance) || 0), 0));
    const totalOwed = roundMoney(
      sliced
        .filter(r => Number(r.balance) < 0)
        .reduce((s, r) => s + Math.abs(Number(r.balance)), 0)
    );
    summary = [
      {
        label: isTruncated ? 'Accounts Shown' : 'Matching Accounts',
        value: isTruncated ? `${sliced.length} of ${totalMatchedRows}` : String(totalMatchedRows),
      },
      { label: 'Combined Balance', value: formatMoney(combinedBal) },
      { label: 'Total Owed (Negative)', value: formatMoney(totalOwed) },
    ];
    if (effectiveTxSubFilter) {
      const periodCredits = roundMoney(sliced.reduce((s, r) => s + (Number(r.totalCredits) || 0), 0));
      const periodDebits = roundMoney(sliced.reduce((s, r) => s + (Number(r.totalDebits) || 0), 0));
      summary.push({ label: 'Period Credits', value: formatMoney(periodCredits) });
      summary.push({ label: 'Period Debits', value: formatMoney(periodDebits) });
    }
  }

  const groundedInterpretation = buildGroundedInterpretation({
    dataset,
    accountScope,
    masterAccountName: snapshot.masterAccountName,
    onlyInactive,
    includeInactive,
    excludeMirroredMaster,
    dateFrom: topDateFrom,
    dateTo: topDateTo,
    txSubFilter: effectiveTxSubFilter,
    filters: normalizedFilters,
    groupBy: 'none',
    sortBy: validSortBy,
    sortDirection: sortDir,
    explicitLimit,
  });

  return {
    title: safeTitle,
    interpretation: groundedInterpretation,
    filename: sanitizeFilename(safeTitle),
    dataset,
    headers,
    rows,
    summary,
    totalMatchedRows,
    displayedRows: rows.length,
    generatedAt: new Date().toISOString(),
  };
}

export function isNaturalLanguageReportingAvailable(): boolean {
  const key = (process.env.GEMINI_API_KEY || '').trim();
  if (!key) return false;
  if (key === 'MY_GEMINI_API_KEY' || /^your[_-]?.*api[_-]?key$/i.test(key)) return false;
  return true;
}

// Shared Gemini client factory (server-side only, with required User-Agent header)
function createGeminiClient(): GoogleGenAI {
  if (!isNaturalLanguageReportingAvailable()) {
    throw createHttpError(
      503,
      'Natural-language reporting is unavailable because GEMINI_API_KEY is not configured in the server environment.'
    );
  }
  const apiKey = process.env.GEMINI_API_KEY!.trim();

  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      timeout: 12_000,
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

const REPORT_SPEC_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    isReadOnlyViolation: {
      type: Type.BOOLEAN,
      description:
        'Set true ONLY if the user asks to create, add, edit, update, modify, charge, refund, delete, flag, deactivate, restore, import, or send emails/messages instead of running a read-only report.',
    },
    rejectionReason: {
      type: Type.STRING,
      description:
        'When isReadOnlyViolation is true, a short plain-language message explaining that report queries are strictly read-only.',
    },
    title: {
      type: Type.STRING,
      description: 'Concise, official report title (3 to 8 words).',
    },
    dataset: {
      type: Type.STRING,
      enum: ['students', 'accounts', 'transactions'],
      description:
        'Use "students" for student-level lists/rosters/balances, "accounts" for parent/family account lists, or "transactions" for itemized payments, charges, expenses, or cash flow.',
    },
    accountScope: {
      type: Type.STRING,
      enum: ['student_ledgers', 'master', 'all'],
      description:
        'Default "student_ledgers". Use "master" only when asking about the Master Account / organization expenses/deposits. Use "all" when explicitly asking for both.',
    },
    includeInactive: {
      type: Type.BOOLEAN,
      description:
        'Whether to include inactive students/accounts. Default false for students/accounts unless user asks for inactive/all/former students. Default true for historical transactions unless user says active only.',
    },
    onlyInactive: {
      type: Type.BOOLEAN,
      description: 'Set true ONLY if the user specifically asks for inactive students or inactive accounts.',
    },
    excludeMirroredMaster: {
      type: Type.BOOLEAN,
      description: 'When accountScope is "all", set true to avoid double-counting mirrored student credits.',
    },
    dateFrom: {
      type: Type.STRING,
      description: 'Optional inclusive start date in YYYY-MM-DD format.',
    },
    dateTo: {
      type: Type.STRING,
      description: 'Optional inclusive end date in YYYY-MM-DD format.',
    },
    transactionFilter: {
      type: Type.OBJECT,
      description:
        'Optional sub-filter used when dataset is "students" or "accounts" to restrict totalCredits, totalDebits, netActivity, and txCount to a specific date range, transaction type, category, or description.',
      properties: {
        dateFrom: { type: Type.STRING },
        dateTo: { type: Type.STRING },
        type: { type: Type.STRING, enum: ['credit', 'debit', 'all'] },
        category: { type: Type.STRING },
        descriptionContains: { type: Type.STRING },
        entityContains: { type: Type.STRING },
      },
    },
    filters: {
      type: Type.ARRAY,
      description:
        'List of filter predicates combined with logical AND. Return [] ONLY when no filtering condition was requested. For ANY condition in the user request (balance sign, section, grad year, type, category, amount, flagged, missing email, etc.), you MUST include the exact filter object(s) here.',
      items: {
        type: Type.OBJECT,
        properties: {
          field: {
            type: Type.STRING,
            description: 'Exact allowed field name from the selected dataset schema.',
          },
          operator: {
            type: Type.STRING,
            enum: [
              'eq',
              'neq',
              'gt',
              'gte',
              'lt',
              'lte',
              'contains',
              'not_contains',
              'in',
              'is_true',
              'is_false',
              'is_empty',
              'is_not_empty',
            ],
          },
          value: {
            type: Type.STRING,
            description: 'Comparison value as a string (numbers like "0", "-50", or "2026", booleans like "true").',
          },
          values: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: 'List of values when operator is "in".',
          },
        },
        required: ['field', 'operator'],
      },
    },
    groupBy: {
      type: Type.STRING,
      enum: [
        'none',
        'category',
        'section',
        'schoolLevel',
        'graduationYear',
        'type',
        'month',
        'fiscalYear',
        'entity',
        'accountName',
        'studentName',
        'status',
      ],
      description:
        'Use "none" for itemized row-by-row reports. Use a grouping dimension when the user asks for totals/breakdown/summary "by category", "by section", "by grad year", "by month", "by fiscal year", "by vendor", etc.',
    },
    columns: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: 'Ordered list of allowed column keys to display in the report table.',
    },
    sortBy: {
      type: Type.STRING,
      description: 'Allowed column key to sort results by.',
    },
    sortDirection: {
      type: Type.STRING,
      enum: ['asc', 'desc'],
    },
    limit: {
      type: Type.INTEGER,
      description: 'Optional row limit (e.g., 10 for "top 10"). Omit or leave unset for all matching rows.',
    },
  },
  required: ['title', 'dataset', 'filters'],
};

function extractErrorDetails(err: any): { status: number; message: string; codeText: string } {
  let status = Number(err?.status || err?.statusCode || err?.code || 0);
  let rawMsg = String(err?.message || 'Failed to interpret report query');
  let codeText = '';

  if (rawMsg.trim().startsWith('{')) {
    try {
      const parsed = JSON.parse(rawMsg);
      const inner = parsed?.error || parsed;
      if (typeof inner?.code === 'number' && !status) {
        status = inner.code;
      }
      if (typeof inner?.status === 'string') {
        codeText = inner.status;
      }
      if (typeof inner?.message === 'string' && inner.message.trim()) {
        rawMsg = inner.message.trim();
      }
    } catch {
      // keep raw message
    }
  }

  return { status, message: rawMsg, codeText };
}

function isTransientServiceError(err: any): boolean {
  const { status, message, codeText } = extractErrorDetails(err);
  const name = String(err?.name || '');
  return (
    status === 408 ||
    status === 500 ||
    status === 502 ||
    status === 503 ||
    status === 504 ||
    name === 'AbortError' ||
    name === 'TimeoutError' ||
    /UNAVAILABLE|DEADLINE_EXCEEDED|high demand|overloaded|temporarily unavailable|timed out|timeout|aborted/i.test(
      `${codeText} ${message}`
    )
  );
}

async function callGeminiWithRetry<T>(fn: () => Promise<T>, maxAttempts = 2): Promise<T> {
  let lastErr: any;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err: any) {
      lastErr = err;
      if (!isTransientServiceError(err) || attempt === maxAttempts) {
        throw err;
      }
      await new Promise(resolve => setTimeout(resolve, 400 * attempt));
    }
  }
  throw lastErr;
}

function normalizeGeminiError(err: any): { statusCode: number; message: string } {
  const { status, message, codeText } = extractErrorDetails(err);
  const name = String(err?.name || '');
  const combined = `${name} ${codeText} ${message}`;

  if (status === 403 || /PERMISSION_DENIED|API_KEY_INVALID|API key not valid/i.test(combined)) {
    return {
      statusCode: 403,
      message:
        'Gemini API authorization failed. Please verify the server GEMINI_API_KEY environment variable.',
    };
  }
  if (status === 429 || /RESOURCE_EXHAUSTED|quota/i.test(combined)) {
    return {
      statusCode: 429,
      message:
        'Gemini API quota limit reached. Please wait a moment and try again.',
    };
  }
  if (
    status === 408 ||
    status === 503 ||
    status === 504 ||
    /UNAVAILABLE|DEADLINE_EXCEEDED|AbortError|TimeoutError|high demand|overloaded|timed out|timeout|aborted/i.test(
      combined
    )
  ) {
    return {
      statusCode: 503,
      message: 'The AI report service is temporarily busy. Please try again in a few seconds.',
    };
  }
  if (status === 404 || /NOT_FOUND/i.test(combined)) {
    return {
      statusCode: 502,
      message: 'The configured AI model was unavailable. Please try again shortly.',
    };
  }
  return {
    statusCode: status >= 400 && status < 600 ? status : 500,
    message,
  };
}

export async function generateNaturalLanguageReport(rawQuery: string): Promise<GeneratedReportResult> {
  if (typeof rawQuery !== 'string') {
    throw createHttpError(400, 'Query must be a string.');
  }

  const query = rawQuery.trim();
  if (!query) {
    throw createHttpError(400, 'Please enter a report question or description.');
  }
  if (query.length > MAX_QUERY_LENGTH) {
    throw createHttpError(400, `Query must be ${MAX_QUERY_LENGTH} characters or fewer.`);
  }

  // Immediate server-side read-only guardrail (rejects mutation/write/action commands before calling Gemini or DB)
  const mutationRejection = detectMutationIntent(query);
  if (mutationRejection) {
    throw createHttpError(400, mutationRejection);
  }

  const snapshot = await loadLedgerSnapshot();
  const ai = createGeminiClient();

  const today = new Date();
  const todayIso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  const fy = computeCurrentFiscalYearRange(snapshot.fiscalYearStart, today);
  const prevFy = computeFiscalYearRangeForStartYear(fy.startYear - 1, snapshot.fiscalYearStart);
  const nextFy = computeFiscalYearRangeForStartYear(fy.startYear + 1, snapshot.fiscalYearStart);
  const seniorGradYear = computeSeniorGradYear(snapshot.schoolYearStart, today);

  // Only non-PII domain metadata is provided to Gemini (distinct categories, sections, grad years)
  const distinctSections = Array.from(
    new Set(snapshot.students.map(s => s.section).filter(Boolean))
  ).slice(0, 40);
  const distinctGradYears = Array.from(
    new Set(snapshot.students.map(s => s.graduationYear).filter(Boolean).map(String))
  )
    .sort()
    .slice(0, 20);
  const creditCategories = snapshot.categories.filter(c => c.type === 'credit').map(c => c.name);
  const debitCategories = snapshot.categories.filter(c => c.type === 'debit').map(c => c.name);

  const systemInstruction = `You are a strictly read-only financial ledger report planner for a school organization accounting application.
Convert the administrator's natural-language question into a JSON report specification matching the response schema.

STRICT READ-ONLY POLICY:
- This tool ONLY generates read-only reports. It can NEVER create, add, edit, update, modify, charge, refund, delete, flag, deactivate, restore, import, or email any records.
- If the user asks to perform any write, mutation, deletion, charge, refund, status change, or email action, set "isReadOnlyViolation": true and provide a clear "rejectionReason".

Current Context:
- Today's date: ${todayIso}
- Previous Fiscal Year (${prevFy.label}): ${prevFy.start} to ${prevFy.end}
- Current Fiscal Year (${fy.label}): ${fy.start} to ${fy.end} (fiscalYearStart=${snapshot.fiscalYearStart})
- Next Fiscal Year (${nextFy.label}): ${nextFy.start} to ${nextFy.end}
- School Year Start: ${snapshot.schoolYearStart}
- Current High School Graduation Years: Seniors=${seniorGradYear}, Juniors=${seniorGradYear + 1}, Sophomores=${seniorGradYear + 2}, Freshmen=${seniorGradYear + 3}
- Middle School Graduation Years: >= ${seniorGradYear + 4}
- Master Account Name: "${snapshot.masterAccountName}" (enabled=${snapshot.masterAccountEnabled})
- Available Credit Categories: ${creditCategories.join(', ') || 'Fees, Fundraiser, Donation, Write-Off'}
- Available Debit Categories: ${debitCategories.join(', ') || 'Uniform & Gear, Travel & Transport, Equipment, Competitions'}
- Known Student Sections: ${distinctSections.join(', ') || 'None yet'}
- Known Graduation Years: ${distinctGradYears.join(', ') || String(seniorGradYear)}

Allowed Fields by Dataset (use ONLY exact field names listed here):
1. dataset="students":
   studentName, parentName, email, phoneNumber, section, schoolLevel ("High School" | "Middle School"), graduationYear (number), isInactive (boolean), status ("Active" | "Inactive"), studentBalance (number, negative means money owed), parentBalance (number), totalCredits (number), totalDebits (number), netActivity (number), txCount (number), needsReview (boolean), reviewReason, hasEmail (boolean), lastEmailed
2. dataset="accounts":
   accountName, email, phoneNumber, studentNames, studentCount (number), sections, section, gradYears, graduationYear, schoolLevels, schoolLevel, isInactive (boolean), status, balance (number, negative means money owed), totalCredits (number), totalDebits (number), netActivity (number), txCount (number), needsReview (boolean), reviewReason, hasEmail (boolean), isAdmin (boolean), lastEmailed
3. dataset="transactions":
   date (YYYY-MM-DD), month (YYYY-MM), fiscalYear (e.g. "${fy.label}"), accountName, studentName, section, schoolLevel, graduationYear, type ("credit" | "debit"), category, description, entity, amount (positive number), signedAmount (positive for credit, negative for debit), isInactive (boolean), status ("Active" | "Inactive"), createdBy

Allowed Columns when groupBy != "none":
   groupLabel, count, totalCredits, totalDebits, netAmount, totalAmount, totalBalance, averageAmount

Rules:
- "negative balance", "owe money", "overdue", "in the red", "unpaid" => studentBalance < 0 (for students) or balance < 0 (for accounts). Sort ascending by balance so the largest debt appears first.
- "positive balance", "credit balance", "surplus" => studentBalance > 0 or balance > 0.
- "seniors" => graduationYear eq "${seniorGradYear}"; "juniors" => "${seniorGradYear + 1}"; "sophomores" => "${seniorGradYear + 2}"; "freshmen" => "${seniorGradYear + 3}".
- "missing email" / "no email" / "cannot log in" => hasEmail is_false.
- "flagged" / "needs review" => needsReview is_true.
- "expenses" / "fees" / "charges" / "spending" => dataset="transactions" with type eq "debit". If user mentions Master Account or organization expenses/vendors, set accountScope="master".
- "payments" / "deposits" / "credits" / "revenue" / "fundraiser" => dataset="transactions" with type eq "credit" (and category contains "Fundraiser" if fundraiser mentioned).
- If asking which students/accounts had specific transactions in a date range or category (e.g., "students who paid over $200 this fiscal year"), set dataset="students" (or "accounts"), populate transactionFilter (dateFrom, dateTo, type, category, descriptionContains), and filter on totalCredits / totalDebits / txCount.
- Always choose clean, relevant columns from the allowed list for the user's question.
- CRITICAL: NEVER omit a requested condition from "filters". Every condition mentioned by the user MUST appear in "filters", "dateFrom"/"dateTo", "transactionFilter", "accountScope", or "includeInactive"/"onlyInactive".

Examples:
1. "List all active students with negative balances"
   => {"title":"Active Students with Negative Balances","dataset":"students","includeInactive":false,"filters":[{"field":"studentBalance","operator":"lt","value":"0"}],"columns":["studentName","parentName","section","schoolLevel","graduationYear","studentBalance"],"sortBy":"studentBalance","sortDirection":"asc"}
2. "Top 10 largest expenses in Master Account this fiscal year"
   => {"title":"Top 10 Master Account Expenses","dataset":"transactions","accountScope":"master","dateFrom":"${fy.start}","dateTo":"${fy.end}","filters":[{"field":"type","operator":"eq","value":"debit"}],"columns":["date","category","description","entity","amount"],"sortBy":"amount","sortDirection":"desc","limit":10}
3. "Total credits by category this fiscal year"
   => {"title":"Credits by Category","dataset":"transactions","accountScope":"student_ledgers","dateFrom":"${fy.start}","dateTo":"${fy.end}","filters":[{"field":"type","operator":"eq","value":"credit"}],"groupBy":"category","sortBy":"totalCredits","sortDirection":"desc"}`;

  let spec: NaturalLanguageReportSpec;
  try {
    const requestPlan = (model: string, useLowThinking: boolean, attempts = 1) =>
      callGeminiWithRetry(
        () =>
          ai.models.generateContent({
            model,
            contents: `Generate a read-only report specification for this request: "${query}"`,
            config: {
              systemInstruction,
              responseMimeType: 'application/json',
              responseSchema: REPORT_SPEC_RESPONSE_SCHEMA,
              abortSignal: AbortSignal.timeout(12_000),
              ...(useLowThinking ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } } : {}),
            },
          }),
        attempts
      );

    let response;
    try {
      response = await requestPlan('gemini-4-hydrogen', true, 1);
    } catch (primaryErr: any) {
      if (isTransientServiceError(primaryErr)) {
        response = await requestPlan('gemini-3.1-flash-lite', false, 2);
      } else {
        throw primaryErr;
      }
    }

    const rawText = (response.text ?? '').trim();
    if (!rawText) {
      throw new Error('Empty response received from AI report planner.');
    }

    spec = JSON.parse(rawText) as NaturalLanguageReportSpec;
  } catch (err: any) {
    const normalized = normalizeGeminiError(err);
    throw createHttpError(normalized.statusCode, normalized.message);
  }

  return executeReportSpec(spec, snapshot);
}
