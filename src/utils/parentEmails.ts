import { User } from '../types/ledger';

export interface ParentEmailRecipient {
  email: string;
  name: string;
  isPrimary: boolean;
  role: 'primary_parent' | 'parent' | 'student';
  studentId?: string | null;
}

/**
 * Returns all unique parent email recipients associated with a family account:
 * the primary account email plus every additional 'parent' login email (excluding student logins).
 */
export function getParentEmailRecipients(user?: User | null): ParentEmailRecipient[] {
  return getAccountEmailRecipients(user, { includeStudents: false });
}

export function getParentEmailList(user?: User | null): string[] {
  return getParentEmailRecipients(user).map(r => r.email);
}

/**
 * Returns unique email recipients associated with a family account,
 * optionally including individual student logins (all, active-only, or scoped to specific student IDs).
 */
export function getAccountEmailRecipients(
  user?: User | null,
  options?: {
    includeStudents?: boolean;
    studentIds?: string[] | Set<string>;
    activeStudentsOnly?: boolean;
  }
): ParentEmailRecipient[] {
  if (!user) return [];
  const includeStudents = options?.includeStudents ?? true;
  const studentIdFilter = options?.studentIds
    ? options.studentIds instanceof Set
      ? options.studentIds
      : new Set(options.studentIds)
    : null;
  const activeStudentsOnly = Boolean(options?.activeStudentsOnly);
  const inactiveStudentIds = activeStudentsOnly
    ? new Set((user.students || []).filter(s => s.isInactive).map(s => s.id))
    : null;

  const seen = new Set<string>();
  const recipients: ParentEmailRecipient[] = [];

  if (user.email && user.email.trim()) {
    const clean = user.email.trim();
    const key = clean.toLowerCase();
    seen.add(key);
    recipients.push({
      email: clean,
      name: user.name || 'Parent',
      isPrimary: true,
      role: 'primary_parent',
    });
  }

  for (const login of user.logins || []) {
    if (login.loginType !== 'parent') continue;
    if (!login.email || !login.email.trim()) continue;
    const clean = login.email.trim();
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    recipients.push({
      email: clean,
      name: login.name || user.name || 'Parent',
      isPrimary: false,
      role: 'parent',
    });
  }

  if (includeStudents) {
    for (const login of user.logins || []) {
      if (login.loginType !== 'student') continue;
      if (!login.email || !login.email.trim()) continue;
      if (studentIdFilter && (!login.studentId || !studentIdFilter.has(login.studentId))) {
        continue;
      }
      if (inactiveStudentIds && login.studentId && inactiveStudentIds.has(login.studentId)) {
        continue;
      }
      const clean = login.email.trim();
      const key = clean.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      const matchedStudent = login.studentId
        ? (user.students || []).find(s => s.id === login.studentId)
        : undefined;
      recipients.push({
        email: clean,
        name: login.name || matchedStudent?.name || 'Student',
        isPrimary: false,
        role: 'student',
        studentId: login.studentId || null,
      });
    }
  }

  return recipients;
}

/**
 * Returns all parent email recipients on a family account PLUS the student login email
 * for the specific student who currently holds the checked-out asset or music piece.
 */
export function getAssetReminderRecipients(
  account?: User | null,
  checkedOutStudentId?: string | null
): ParentEmailRecipient[] {
  return getAccountEmailRecipients(account, {
    includeStudents: Boolean(checkedOutStudentId),
    studentIds: checkedOutStudentId ? [checkedOutStudentId] : [],
  });
}

/**
 * Formats a concise human-readable recipient label (e.g., "Smith Family (2 parents & 1 student)").
 */
export function formatRecipientSummary(
  recipients: ParentEmailRecipient[],
  fallbackName = 'Family'
): string {
  if (recipients.length === 0) return fallbackName;
  if (recipients.length === 1) return recipients[0].name || fallbackName;

  const parentCount = recipients.filter(r => r.role !== 'student').length;
  const studentCount = recipients.filter(r => r.role === 'student').length;
  const parts: string[] = [];
  if (parentCount > 0) {
    parts.push(`${parentCount} ${parentCount === 1 ? 'parent' : 'parents'}`);
  }
  if (studentCount > 0) {
    parts.push(`${studentCount} ${studentCount === 1 ? 'student' : 'students'}`);
  }
  return `${fallbackName} (${parts.join(' & ')})`;
}
