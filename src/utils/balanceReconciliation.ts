import { User, Student, Transaction } from '../types/ledger';

export type ReconciliationStatus =
  | 'discrepancy'
  | 'matched'
  | 'unmatched'
  | 'ambiguous'
  | 'invalid';

export interface ReconciliationCandidate {
  studentId: string;
  studentName: string;
  userId: string;
  parentName: string;
  email: string;
  isInactive: boolean;
  ledgerBalance: number;
  needsReview: boolean;
  reviewReason?: string | null;
}

export interface ReconciliationRow {
  id: string;
  rowNumber: number;
  csvStudentName: string;
  rawBalanceText: string;
  uploadedBalance: number | null;
  status: ReconciliationStatus;
  studentId?: string;
  studentName?: string;
  userId?: string;
  parentName?: string;
  email?: string;
  isInactive?: boolean;
  ledgerBalance?: number;
  /** ledgerBalance - uploadedBalance (positive means ledger is higher than CSV) */
  difference?: number;
  needsReview?: boolean;
  reviewReason?: string | null;
  isDuplicateInCsv?: boolean;
  ambiguousCandidates?: ReconciliationCandidate[];
  errorMessage?: string;
}

export interface DetectedReconciliationColumns {
  studentNameIndex: number;
  firstNameIndex: number;
  lastNameIndex: number;
  balanceIndex: number;
}

export interface ReconciliationResult {
  rows: ReconciliationRow[];
  discrepancies: ReconciliationRow[];
  matched: ReconciliationRow[];
  unmatchedOrInvalid: ReconciliationRow[];
  totalAbsoluteVariance: number;
  totalNetVariance: number;
}

export function roundCents(val: number): number {
  const num = Number(val) || 0;
  if (Math.abs(num) < 0.005) return 0;
  const rounded = (Math.sign(num) * Math.round((Math.abs(num) + Number.EPSILON) * 100)) / 100;
  return Object.is(rounded, -0) || Math.abs(rounded) < 0.005 ? 0 : rounded;
}

/**
 * Parses currency/balance strings including "$1,250.00", "-$45.50", "($45.50)",
 * "+100", unicode minus signs, and plain numbers. Returns null if unparseable.
 */
export function parseBalanceValue(raw: string | number | null | undefined): number | null {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? roundCents(raw) : null;
  }
  if (raw === null || raw === undefined) return null;
  let s = String(raw).trim();
  if (!s) return null;

  // Normalize unicode minus / en-dash / em-dash to ASCII hyphen
  s = s.replace(/[\u2212\u2013\u2014]/g, '-');

  let isNegative = false;
  // Accounting negative notation: ($45.50) or (45.50)
  if (/^\(.*\)$/.test(s)) {
    isNegative = true;
    s = s.slice(1, -1).trim();
  }

  // Handle trailing minus e.g. "45.50-"
  if (s.endsWith('-') && !s.startsWith('-')) {
    isNegative = true;
    s = s.slice(0, -1).trim();
  }

  // Remove currency symbol, spaces, and thousands commas
  s = s.replace(/[$,\s]/g, '');

  if (s.startsWith('-')) {
    isNegative = !isNegative;
    s = s.slice(1);
  } else if (s.startsWith('+')) {
    s = s.slice(1);
  }

  if (!/^\d*(?:\.\d+)?$/.test(s) || s === '' || s === '.') {
    return null;
  }

  const parsed = Number(s);
  if (!Number.isFinite(parsed)) return null;
  return roundCents(isNegative ? -parsed : parsed);
}

/**
 * Normalizes a student name for resilient matching (case-insensitive, trimmed,
 * collapsed whitespace, strips trailing/extra punctuation).
 */
export function normalizeStudentName(name: string): string {
  return (name || '')
    .toLowerCase()
    .replace(/[.'’`]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Produces normalized lookup variants for a name, including flipping "Last, First"
 * into "First Last".
 */
function getNameLookupKeys(rawName: string): string[] {
  const keys = new Set<string>();
  const trimmed = (rawName || '').trim();
  if (!trimmed) return [];

  keys.add(normalizeStudentName(trimmed));

  // Support "Last, First" -> "First Last"
  if (trimmed.includes(',')) {
    const parts = trimmed.split(',').map(p => p.trim()).filter(Boolean);
    if (parts.length === 2) {
      keys.add(normalizeStudentName(`${parts[1]} ${parts[0]}`));
    }
  } else {
    // Also index "First Last" as "Last First" variant only if needed? No — keep exact flipped only when comma is present so "Alex Jordan" never collides with "Jordan Alex".
  }

  return Array.from(keys).filter(Boolean);
}

export function detectReconciliationColumns(headers: string[]): DetectedReconciliationColumns {
  const lower = headers.map(h => h.toLowerCase().trim());

  const findIndexByPatterns = (patterns: RegExp[], excludeIndices: number[] = []) => {
    for (const p of patterns) {
      const idx = lower.findIndex((h, i) => !excludeIndices.includes(i) && p.test(h));
      if (idx !== -1) return idx;
    }
    return -1;
  };

  const studentNameIndex = findIndexByPatterns([
    /^student[\s_-]*name$/,
    /^student$/,
    /^full[\s_-]*name$/,
    /^member[\s_-]*name$/,
    /^pupil[\s_-]*name$/,
    /^name$/,
    /student.*name/,
  ]);

  const firstNameIndex = findIndexByPatterns([/^first[\s_-]*name$/, /^first$/, /student.*first/]);
  const lastNameIndex = findIndexByPatterns([/^last[\s_-]*name$/, /^last$/, /student.*last/]);

  const excluded = [studentNameIndex, firstNameIndex, lastNameIndex].filter(i => i !== -1);
  const balanceIndex = findIndexByPatterns(
    [
      /^current[\s_-]*balance$/,
      /^balance$/,
      /^student[\s_-]*balance$/,
      /^account[\s_-]*balance$/,
      /^ledger[\s_-]*balance$/,
      /^ending[\s_-]*balance$/,
      /^net[\s_-]*balance$/,
      /balance/,
      /^amount$/,
      /^total$/,
    ],
    excluded
  );

  return {
    studentNameIndex,
    firstNameIndex,
    lastNameIndex,
    balanceIndex,
  };
}

/**
 * Computes the authoritative ledger balance for a student, consistent with
 * StudentDirectory, UserDashboard, and Natural-Language Reports:
 * - Multi-student family account: student's own ledger balance
 * - Sole-student family account: parent/account balance (includes account-level entries)
 */
export function getAuthoritativeStudentBalance(
  student: Student,
  user: User,
  transactions: Transaction[]
): number {
  const siblings = user.students || [];
  if (siblings.length <= 1) {
    return roundCents(user.balance);
  }
  if (typeof student.balance === 'number' && Number.isFinite(student.balance)) {
    return roundCents(student.balance);
  }
  const studentTxs = transactions.filter(
    t => t.studentId === student.id && t.userId !== 'system_master_account'
  );
  const sum = studentTxs.reduce(
    (acc, t) => acc + (t.type === 'credit' ? Number(t.amount) || 0 : -(Number(t.amount) || 0)),
    0
  );
  return roundCents(sum);
}

/**
 * Compares uploaded CSV student balances against live ledger balances.
 */
export function reconcileStudentBalances(params: {
  csvRows: string[][];
  studentNameIndex: number;
  firstNameIndex?: number;
  lastNameIndex?: number;
  balanceIndex: number;
  users: User[];
  transactions: Transaction[];
}): ReconciliationResult {
  const {
    csvRows,
    studentNameIndex,
    firstNameIndex = -1,
    lastNameIndex = -1,
    balanceIndex,
    users,
    transactions,
  } = params;

  // Build normalized index of all students in the ledger (active & inactive)
  const candidatesByKey = new Map<string, ReconciliationCandidate[]>();

  for (const user of users) {
    if (user.id === 'system_master_account') continue;
    for (const student of user.students || []) {
      const candidate: ReconciliationCandidate = {
        studentId: student.id,
        studentName: student.name,
        userId: user.id,
        parentName: user.name,
        email: user.email || '',
        isInactive: Boolean(student.isInactive),
        ledgerBalance: getAuthoritativeStudentBalance(student, user, transactions),
        needsReview: Boolean(user.needsReview),
        reviewReason: user.reviewReason || null,
      };

      const normKey = normalizeStudentName(student.name);
      if (!normKey) continue;
      const existing = candidatesByKey.get(normKey) || [];
      existing.push(candidate);
      candidatesByKey.set(normKey, existing);
    }
  }

  const seenStudentIds = new Set<string>();
  const results: ReconciliationRow[] = [];

  for (let i = 0; i < csvRows.length; i++) {
    const row = csvRows[i];
    const rowNumber = i + 2; // 1-based accounting for header row

    let csvStudentName = '';
    if (studentNameIndex >= 0) {
      csvStudentName = (row[studentNameIndex] || '').trim();
    } else if (firstNameIndex >= 0 && lastNameIndex >= 0) {
      const first = (row[firstNameIndex] || '').trim();
      const last = (row[lastNameIndex] || '').trim();
      csvStudentName = `${first} ${last}`.trim();
    }

    const rawBalanceText = balanceIndex >= 0 ? (row[balanceIndex] ?? '').trim() : '';

    // Skip completely empty rows
    if (!csvStudentName && !rawBalanceText) {
      continue;
    }

    if (!csvStudentName) {
      results.push({
        id: `row_${rowNumber}`,
        rowNumber,
        csvStudentName: '',
        rawBalanceText,
        uploadedBalance: parseBalanceValue(rawBalanceText),
        status: 'invalid',
        errorMessage: 'Missing student name',
      });
      continue;
    }

    const uploadedBalance = parseBalanceValue(rawBalanceText);
    if (uploadedBalance === null) {
      results.push({
        id: `row_${rowNumber}`,
        rowNumber,
        csvStudentName,
        rawBalanceText,
        uploadedBalance: null,
        status: 'invalid',
        errorMessage: rawBalanceText
          ? `Invalid balance value "${rawBalanceText}"`
          : 'Missing balance value',
      });
      continue;
    }

    // Match against student index
    const lookupKeys = getNameLookupKeys(csvStudentName);
    let matches: ReconciliationCandidate[] = [];
    for (const key of lookupKeys) {
      const found = candidatesByKey.get(key);
      if (found && found.length > 0) {
        matches = found;
        break;
      }
    }

    // If multiple matches exist but exactly one is active, prefer the active student
    if (matches.length > 1) {
      const activeOnly = matches.filter(m => !m.isInactive);
      if (activeOnly.length === 1) {
        matches = activeOnly;
      }
    }

    if (matches.length === 0) {
      results.push({
        id: `row_${rowNumber}`,
        rowNumber,
        csvStudentName,
        rawBalanceText,
        uploadedBalance,
        status: 'unmatched',
        errorMessage: 'Student not found in ledger',
      });
      continue;
    }

    if (matches.length > 1) {
      results.push({
        id: `row_${rowNumber}`,
        rowNumber,
        csvStudentName,
        rawBalanceText,
        uploadedBalance,
        status: 'ambiguous',
        ambiguousCandidates: matches,
        errorMessage: `Matches ${matches.length} students with the same name`,
      });
      continue;
    }

    const match = matches[0];
    const isDuplicateInCsv = seenStudentIds.has(match.studentId);
    seenStudentIds.add(match.studentId);

    const difference = roundCents(match.ledgerBalance - uploadedBalance);
    const hasDiscrepancy = Math.abs(difference) >= 0.01;

    results.push({
      id: `row_${rowNumber}_${match.studentId}`,
      rowNumber,
      csvStudentName,
      rawBalanceText,
      uploadedBalance,
      status: hasDiscrepancy ? 'discrepancy' : 'matched',
      studentId: match.studentId,
      studentName: match.studentName,
      userId: match.userId,
      parentName: match.parentName,
      email: match.email,
      isInactive: match.isInactive,
      ledgerBalance: match.ledgerBalance,
      difference,
      needsReview: match.needsReview,
      reviewReason: match.reviewReason,
      isDuplicateInCsv,
    });
  }

  const discrepancies = results.filter(r => r.status === 'discrepancy');
  const matched = results.filter(r => r.status === 'matched');
  const unmatchedOrInvalid = results.filter(
    r => r.status === 'unmatched' || r.status === 'ambiguous' || r.status === 'invalid'
  );

  const totalAbsoluteVariance = roundCents(
    discrepancies.reduce((sum, r) => sum + Math.abs(r.difference || 0), 0)
  );
  const totalNetVariance = roundCents(
    discrepancies.reduce((sum, r) => sum + (r.difference || 0), 0)
  );

  return {
    rows: results,
    discrepancies,
    matched,
    unmatchedOrInvalid,
    totalAbsoluteVariance,
    totalNetVariance,
  };
}
