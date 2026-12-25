import { User, AdminRole, AccountLogin, AccountLoginType, Transaction, SiteSettings, AuditLog, SystemStats, CalendarEvent, VolunteerSlotInput, Asset, AssetHistoryEntry, AssetPossessionRecord, AssetStatus, Fundraiser, FundraiserStatus, DocumentItem, DocumentEntityType, UserNotification, SentNotificationSummary, PushStatusInfo, NotificationCategory, NotificationPriority, NotificationAudienceType } from '../types/ledger';

const API_BASE = '/api';
const AUTH_TOKEN_STORAGE_KEY = 'ledger_auth_token_v1';

let inMemoryAuthToken: string | null = null;

export function getAuthToken(): string | null {
  if (inMemoryAuthToken) return inMemoryAuthToken;
  try {
    const stored = sessionStorage.getItem(AUTH_TOKEN_STORAGE_KEY);
    if (stored) {
      inMemoryAuthToken = stored;
      return stored;
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

export function setAuthToken(token: string | null | undefined): void {
  inMemoryAuthToken = token || null;
  try {
    if (token) {
      sessionStorage.setItem(AUTH_TOKEN_STORAGE_KEY, token);
    } else {
      sessionStorage.removeItem(AUTH_TOKEN_STORAGE_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

export function clearAuthToken(): void {
  setAuthToken(null);
}

function authFetch(url: string, init: RequestInit = {}): Promise<Response> {
  const token = getAuthToken();
  const headers = new Headers(init.headers || {});
  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  return fetch(url, {
    ...init,
    credentials: 'same-origin',
    headers,
  });
}

const TRANSIENT_HTTP_STATUSES = new Set([502, 503, 504]);
const TRANSIENT_RETRY_DELAYS_MS = [400, 900, 1600];

function isTransientNetworkError(err: unknown): boolean {
  if (!err) return false;
  if (err instanceof TypeError) return true;
  const message = typeof (err as { message?: unknown }).message === 'string'
    ? (err as { message: string }).message.toLowerCase()
    : '';
  return (
    message.includes('failed to fetch') ||
    message.includes('networkerror') ||
    message.includes('network request failed') ||
    message.includes('load failed')
  );
}

async function authFetchWithRetry(
  url: string,
  init: RequestInit = {},
  retryDelays: number[] = TRANSIENT_RETRY_DELAYS_MS
): Promise<Response> {
  const method = (init.method || 'GET').toUpperCase();
  const canRetry = method === 'GET' || method === 'HEAD';
  const maxAttempts = canRetry ? retryDelays.length + 1 : 1;

  let lastError: unknown;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      const res = await authFetch(url, init);
      if (canRetry && TRANSIENT_HTTP_STATUSES.has(res.status) && attempt < maxAttempts - 1) {
        await new Promise(resolve => setTimeout(resolve, retryDelays[attempt]));
        continue;
      }
      return res;
    } catch (err) {
      lastError = err;
      if (!canRetry || !isTransientNetworkError(err) || attempt >= maxAttempts - 1) {
        throw err;
      }
      await new Promise(resolve => setTimeout(resolve, retryDelays[attempt]));
    }
  }
  throw lastError;
}

export async function apiFetchData(): Promise<{
  users: User[];
  transactions: Transaction[];
  assets: Asset[];
  settings: SiteSettings;
  categories: { credit: string[]; debit: string[] };
}> {
  const res = await authFetchWithRetry(`${API_BASE}/data`);
  if (!res.ok) {
    const err = await res.json().catch(() => ({ message: 'Failed to fetch ledger data' }));
    throw new Error(err.message || 'Server error');
  }
  const json = await res.json();
  return {
    users: json.users || [],
    transactions: json.transactions || [],
    assets: json.assets || [],
    settings: json.settings || {},
    categories: json.categories || { credit: [], debit: [] },
  };
}

export async function apiLogin(email: string, password: string): Promise<User> {
  const res = await authFetch(`${API_BASE}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const data = await res.json();
  if (!res.ok || data.status !== 'success') {
    throw new Error(data.message || 'Invalid email or password');
  }
  if (data.authToken) {
    setAuthToken(data.authToken);
  }
  return data.user;
}

export async function apiLogout(): Promise<void> {
  clearAuthToken();
  try {
    await authFetch(`${API_BASE}/auth/logout`, { method: 'POST' });
  } catch {
    // ignore network errors during logout
  }
}

export async function apiChangePassword(
  userId: string,
  newPassword: string,
  loginId?: string | null
): Promise<void> {
  const res = await authFetch(`${API_BASE}/auth/change-password`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userId, loginId: loginId || undefined, newPassword }),
  });
  const data = await res.json();
  if (!res.ok || data.status !== 'success') {
    throw new Error(data.message || 'Failed to update password');
  }
  if (data.authToken) {
    setAuthToken(data.authToken);
  }
}

export async function apiForgotPassword(email: string): Promise<{
  status: string;
  message: string;
  email: string;
  simulated?: boolean;
  resetCode?: string;
}> {
  const res = await authFetch(`${API_BASE}/auth/forgot-password`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email }),
  });
  const data = await res.json();
  if (!res.ok || data.status !== 'success') {
    throw new Error(data.message || 'Failed to request password reset');
  }
  return data;
}

export async function apiResetPassword(payload: {
  email: string;
  code: string;
  newPassword: string;
}): Promise<{
  status: string;
  message: string;
}> {
  const res = await authFetch(`${API_BASE}/auth/reset-password`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok || data.status !== 'success') {
    throw new Error(data.message || 'Failed to reset password');
  }
  return data;
}

export async function apiCreateTransaction(payload: {
  userId: string;
  studentId?: string | null;
  type: 'credit' | 'debit';
  amount: number;
  date?: string;
  fiscalYear?: number | null;
  description: string;
  category?: string;
  paymentType?: 'Cash' | 'Check' | 'Online/Card' | null;
  entity?: string;
  receiptFile?: string | null;
  authorName?: string;
}): Promise<string> {
  const res = await authFetch(`${API_BASE}/transactions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok || data.status !== 'success') {
    throw new Error(data.message || 'Failed to create transaction');
  }
  return data.transactionId;
}

export async function apiUpdateTransaction(
  id: string,
  payload: {
    type: 'credit' | 'debit';
    amount: number;
    studentId?: string | null;
    date?: string;
    fiscalYear?: number | null;
    description: string;
    category?: string;
    paymentType?: 'Cash' | 'Check' | 'Online/Card' | null;
    entity?: string;
    receiptFile?: string | null;
    authorName?: string;
  }
): Promise<void> {
  const res = await authFetch(`${API_BASE}/transactions/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok || data.status !== 'success') {
    throw new Error(data.message || 'Failed to update transaction');
  }
}

export async function apiDeleteTransaction(id: string, authorName?: string): Promise<void> {
  const res = await authFetch(`${API_BASE}/transactions/${id}?authorName=${encodeURIComponent(authorName || '')}`, {
    method: 'DELETE',
  });
  const data = await res.json();
  if (!res.ok || data.status !== 'success') {
    throw new Error(data.message || 'Failed to delete transaction');
  }
}

export async function apiBatchTransactions(payload: {
  targets: Array<{ userId: string; studentId?: string | null }>;
  type: 'credit' | 'debit';
  amount: number;
  fiscalYear?: number | null;
  description: string;
  category?: string;
  paymentType?: 'Cash' | 'Check' | 'Online/Card' | null;
  authorName?: string;
}): Promise<number> {
  const res = await authFetch(`${API_BASE}/transactions/batch`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok || data.status !== 'success') {
    throw new Error(data.message || 'Failed to execute batch transactions');
  }
  return data.count;
}

export async function apiAssessFees(payload: {
  targetLevel?: string;
  targetCohort?: string;
  targetSection?: string;
  cohortSchoolYear?: 'current' | 'next';
  studentIds?: string[];
  amount: number;
  description: string;
  category?: string;
  date?: string;
  fiscalYear?: number | null;
  authorName?: string;
}): Promise<number> {
  const res = await authFetch(`${API_BASE}/transactions/assess-fees`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok || data.status !== 'success') {
    throw new Error(data.message || 'Failed to assess fees');
  }
  return data.count;
}

export async function apiCreateUser(payload: {
  name: string;
  email?: string | null;
  phoneNumber?: string;
  students?: any[];
  isAdmin: boolean;
  adminRoles?: AdminRole[];
  initialPassword?: string;
  requiresPasswordChange?: boolean;
}): Promise<{ userId: string; tempPassword?: string }> {
  const res = await authFetch(`${API_BASE}/users`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok || data.status !== 'success') {
    throw new Error(data.message || 'Failed to create user');
  }
  return { userId: data.userId, tempPassword: data.tempPassword };
}

export async function apiUpdateUser(
  id: string,
  payload: {
    name: string;
    email?: string | null;
    phoneNumber?: string;
    students?: any[];
    isAdmin?: boolean;
    adminRoles?: AdminRole[];
    newPassword?: string;
    requiresPasswordChange?: boolean;
  }
): Promise<void> {
  const res = await authFetch(`${API_BASE}/users/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok || data.status !== 'success') {
    throw new Error(data.message || 'Failed to update user');
  }
}

export async function apiUpdateUserRoles(
  id: string,
  adminRoles: AdminRole[]
): Promise<{ userId: string; isAdmin: boolean; adminRoles: AdminRole[] }> {
  const res = await authFetch(`${API_BASE}/users/${id}/roles`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ adminRoles }),
  });
  const data = await res.json();
  if (!res.ok || data.status !== 'success') {
    throw new Error(data.message || 'Failed to update administrator roles');
  }
  return {
    userId: data.userId,
    isAdmin: Boolean(data.isAdmin),
    adminRoles: data.adminRoles || [],
  };
}

export async function apiDeleteUser(id: string): Promise<void> {
  const res = await authFetch(`${API_BASE}/users/${id}`, {
    method: 'DELETE',
  });
  const data = await res.json();
  if (!res.ok || data.status !== 'success') {
    throw new Error(data.message || 'Failed to delete user');
  }
}

export async function apiCreateAccountLogin(
  userId: string,
  payload: {
    loginType: AccountLoginType;
    studentId?: string | null;
    name: string;
    email: string;
    phoneNumber?: string;
    initialPassword?: string;
    requiresPasswordChange?: boolean;
    adminRoles?: AdminRole[];
  }
): Promise<{ login: AccountLogin; tempPassword: string }> {
  const res = await authFetch(`${API_BASE}/users/${encodeURIComponent(userId)}/logins`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok || data.status !== 'success') {
    throw new Error(data.message || 'Failed to create login');
  }
  return { login: data.login, tempPassword: data.tempPassword };
}

export async function apiUpdateAccountLogin(
  userId: string,
  loginId: string,
  payload: {
    name?: string;
    email?: string;
    phoneNumber?: string | null;
    newPassword?: string;
    requiresPasswordChange?: boolean;
    adminRoles?: AdminRole[];
  }
): Promise<AccountLogin> {
  const res = await authFetch(
    `${API_BASE}/users/${encodeURIComponent(userId)}/logins/${encodeURIComponent(loginId)}`,
    {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }
  );
  const data = await res.json();
  if (!res.ok || data.status !== 'success') {
    throw new Error(data.message || 'Failed to update login');
  }
  return data.login;
}

export async function apiUpdateAccountLoginRoles(
  userId: string,
  loginId: string,
  adminRoles: AdminRole[]
): Promise<{ isAdmin: boolean; adminRoles: AdminRole[] }> {
  const res = await authFetch(
    `${API_BASE}/users/${encodeURIComponent(userId)}/logins/${encodeURIComponent(loginId)}/roles`,
    {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ adminRoles }),
    }
  );
  const data = await res.json();
  if (!res.ok || data.status !== 'success') {
    throw new Error(data.message || 'Failed to update login roles');
  }
  return { isAdmin: Boolean(data.isAdmin), adminRoles: data.adminRoles || [] };
}

export async function apiDeleteAccountLogin(userId: string, loginId: string): Promise<void> {
  const res = await authFetch(
    `${API_BASE}/users/${encodeURIComponent(userId)}/logins/${encodeURIComponent(loginId)}`,
    {
      method: 'DELETE',
    }
  );
  const data = await res.json();
  if (!res.ok || data.status !== 'success') {
    throw new Error(data.message || 'Failed to delete login');
  }
}

export async function apiToggleUserReview(
  id: string,
  payload?: {
    needsReview?: boolean;
    reason?: string;
    authorName?: string;
  }
): Promise<{
  needsReview: boolean;
  reviewReason?: string | null;
  reviewTaggedAt?: string | null;
  reviewTaggedBy?: string | null;
}> {
  const res = await authFetch(`${API_BASE}/users/${id}/toggle-review`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload || {}),
  });
  const data = await res.json();
  if (!res.ok || data.status !== 'success') {
    throw new Error(data.message || 'Failed to update review status');
  }
  return data;
}

export async function apiBatchUserReview(payload: {
  userIds: string[];
  needsReview: boolean;
  reason?: string;
  authorName?: string;
}): Promise<{ updatedCount: number; needsReview: boolean }> {
  const res = await authFetch(`${API_BASE}/users/batch-review`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok || data.status !== 'success') {
    throw new Error(data.message || 'Failed to batch update review status');
  }
  return data;
}

export async function apiDeleteStudent(
  studentId: string,
  deleteTransactions = true,
  actorName?: string
): Promise<void> {
  const params = new URLSearchParams();
  if (deleteTransactions) params.append('deleteTransactions', 'true');
  if (actorName) params.append('actor', actorName);

  const res = await authFetch(`${API_BASE}/students/${studentId}?${params.toString()}`, {
    method: 'DELETE',
  });
  const data = await res.json();
  if (!res.ok || data.status !== 'success') {
    throw new Error(data.message || 'Failed to delete student');
  }
}

export async function apiToggleStudentInactive(
  studentId: string,
  isInactive?: boolean,
  authorName?: string
): Promise<{ isInactive: boolean; studentId: string }> {
  const res = await authFetch(`${API_BASE}/students/${studentId}/toggle-inactive`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ isInactive, authorName }),
  });
  const data = await res.json();
  if (!res.ok || data.status !== 'success') {
    throw new Error(data.message || 'Failed to update student active status');
  }
  return data;
}

export async function apiUploadReceipt(file: File): Promise<string> {
  const formData = new FormData();
  formData.append('receipt', file);
  const res = await authFetch(`${API_BASE}/upload/receipt`, {
    method: 'POST',
    body: formData,
  });
  const data = await res.json();
  if (!res.ok || data.status !== 'success') {
    throw new Error(data.message || 'Failed to upload receipt');
  }
  return data.url;
}

export async function apiUploadLogo(file: File): Promise<string> {
  const formData = new FormData();
  formData.append('logo', file);
  const res = await authFetch(`${API_BASE}/upload/logo`, {
    method: 'POST',
    body: formData,
  });
  const data = await res.json();
  if (!res.ok || data.status !== 'success') {
    throw new Error(data.message || 'Failed to upload logo');
  }
  return data.url;
}

export async function apiRemoveLogo(): Promise<void> {
  const res = await authFetch(`${API_BASE}/logo`, {
    method: 'DELETE',
  });
  const data = await res.json();
  if (!res.ok || data.status !== 'success') {
    throw new Error(data.message || 'Failed to remove logo');
  }
}

export interface EmailQueueStatusResponse {
  maxPerMinute: number;
  minSpacingMs: number;
  sentLastMinute: number;
  queuedCount: number;
  sendingCount: number;
  sentCount: number;
  failedCount: number;
  estimatedSecondsRemaining: number;
}

export async function apiSendEmail(payload: {
  to: string;
  toName?: string;
  subject: string;
  message: string;
  userId?: string;
  actorName?: string;
  waitForSend?: boolean;
  priority?: number;
}): Promise<{
  message: string;
  simulated?: boolean;
  queued?: boolean;
  sent?: boolean;
  queuePosition?: number;
  estimatedWaitSeconds?: number;
  maxPerMinute?: number;
}> {
  const res = await authFetch(`${API_BASE}/send-email`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok || data.status !== 'success') {
    throw new Error(data.message || 'Failed to send email');
  }
  return data;
}

export async function apiSendEmailBatch(
  emails: Array<{
    to: string;
    toName?: string;
    subject: string;
    message: string;
    userId?: string;
  }>,
  actorName?: string
): Promise<{
  queued: number;
  simulated: number;
  simulatedMode: boolean;
  estimatedSeconds: number;
  maxPerMinute: number;
  message: string;
}> {
  const res = await authFetch(`${API_BASE}/send-email-batch`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ emails, actorName }),
  });
  const data = await res.json();
  if (!res.ok || data.status !== 'success') {
    throw new Error(data.message || 'Failed to queue email batch');
  }
  return data;
}

export async function apiGetEmailQueueStatus(): Promise<EmailQueueStatusResponse> {
  const res = await authFetch(`${API_BASE}/email-queue/status`);
  const data = await res.json();
  if (!res.ok || data.status !== 'success') {
    throw new Error(data.message || 'Failed to fetch email queue status');
  }
  return data.data;
}

export async function apiCancelPendingEmails(): Promise<{ cancelled: number; message: string }> {
  const res = await authFetch(`${API_BASE}/email-queue/cancel`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
  });
  const data = await res.json();
  if (!res.ok || data.status !== 'success') {
    throw new Error(data.message || 'Failed to cancel pending emails');
  }
  return data;
}

export async function apiDispatchReminders(payload: {
  channel: 'email' | 'push' | 'both';
  category?:
    | 'general'
    | 'event'
    | 'volunteer'
    | 'fundraising'
    | 'financial'
    | 'asset'
    | 'document'
    | 'urgent';
  priority?: 'normal' | 'high';
  actionView?: string | null;
  items: Array<{
    userId: string;
    subject: string;
    message: string;
    includeStudents?: boolean;
    studentIds?: string[];
  }>;
}): Promise<{
  channelUsed: 'email' | 'push' | 'both';
  email: {
    attempted: number;
    queued: number;
    simulated: number;
    simulatedMode: boolean;
    skippedNoEmail: number;
    estimatedSeconds: number;
  };
  push: {
    enabled: boolean;
    notificationsCreated: number;
    recipientCount: number;
    pushAttempted: number;
    pushDelivered: number;
  };
  message: string;
}> {
  const res = await authFetch(`${API_BASE}/reminders/dispatch`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok || data.status !== 'success') {
    throw new Error(data.message || 'Failed to send reminders');
  }
  return data;
}

export async function apiUpdateSettings(settings: Partial<SiteSettings>): Promise<void> {
  const res = await authFetch(`${API_BASE}/settings`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(settings),
  });
  const data = await res.json();
  if (!res.ok || data.status !== 'success') {
    throw new Error(data.message || 'Failed to update settings');
  }
}

export async function apiGraduateMiddleSchool(
  studentIds: string[],
  authorName?: string
): Promise<{ updatedCount: number }> {
  const res = await authFetch(`${API_BASE}/students/batch-graduate-ms`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ studentIds, authorName }),
  });
  const data = await res.json();
  if (!res.ok || data.status !== 'success') {
    throw new Error(data.message || 'Failed to graduate Middle School students');
  }
  return data;
}

export async function apiWriteOffSenior(payload: {
  userId: string;
  studentId?: string | null;
  amount: number;
  description?: string;
  authorName?: string;
}): Promise<{ transactionId: string }> {
  const res = await authFetch(`${API_BASE}/seniors/write-off`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok || data.status !== 'success') {
    throw new Error(data.message || 'Failed to write off account');
  }
  return data;
}

export async function apiBatchWriteOffSeniors(
  writeOffs: Array<{
    userId: string;
    studentId?: string | null;
    amount: number;
    description?: string;
  }>,
  authorName?: string
): Promise<{ processedCount: number; totalAmount: number }> {
  const res = await authFetch(`${API_BASE}/seniors/batch-write-off`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ writeOffs, authorName }),
  });
  const data = await res.json();
  if (!res.ok || data.status !== 'success') {
    throw new Error(data.message || 'Failed to batch write off accounts');
  }
  return data;
}

export async function apiCreateCategory(name: string, type: 'credit' | 'debit'): Promise<void> {
  const res = await authFetch(`${API_BASE}/categories`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, type }),
  });
  const data = await res.json();
  if (!res.ok || data.status !== 'success') {
    throw new Error(data.message || 'Failed to create category');
  }
}

export async function apiDeleteCategory(name: string): Promise<void> {
  const res = await authFetch(`${API_BASE}/categories/${encodeURIComponent(name)}`, {
    method: 'DELETE',
  });
  const data = await res.json();
  if (!res.ok || data.status !== 'success') {
    throw new Error(data.message || 'Failed to delete category');
  }
}

export async function apiFetchAuditLogs(): Promise<AuditLog[]> {
  const res = await authFetch(`${API_BASE}/audit/logs`);
  const data = await res.json();
  if (!res.ok || data.status !== 'success') {
    throw new Error(data.message || 'Failed to fetch audit logs');
  }
  return data.logs || [];
}

export async function apiFetchSystemHealth(): Promise<SystemStats> {
  const res = await authFetch(`${API_BASE}/system/health`);
  const data = await res.json();
  if (!res.ok || data.status !== 'success') {
    throw new Error(data.message || 'Failed to fetch system stats');
  }
  return data.stats;
}

export async function apiCreateBackup(authorName?: string): Promise<{ filename: string; size: number; pruned?: string[] }> {
  const res = await authFetch(`${API_BASE}/backup`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ authorName }),
  });
  const data = await res.json();
  if (!res.ok || data.status !== 'success') {
    throw new Error(data.message || 'Failed to create backup');
  }
  return { filename: data.filename, size: data.size, pruned: data.pruned };
}

export async function apiFetchBackups(): Promise<Array<{ filename: string; size: number; date: string }>> {
  const res = await authFetch(`${API_BASE}/backups`);
  const data = await res.json();
  if (!res.ok || data.status !== 'success') {
    throw new Error(data.message || 'Failed to fetch backups');
  }
  return data.backups || [];
}

export interface BackupScheduleMetadata {
  enabled: boolean;
  dayOfWeek: number;
  dayName: string;
  hour: number;
  minute: number;
  timeString: string;
  nextRun: string;
  nextRunFormatted: string;
  lastRun: string | null;
  lastFilename: string | null;
  lastStatus: string | null;
}

export async function apiFetchBackupSchedule(): Promise<BackupScheduleMetadata> {
  const res = await authFetch(`${API_BASE}/backup/schedule`);
  const data = await res.json();
  if (!res.ok || data.status !== 'success') {
    throw new Error(data.message || 'Failed to fetch backup schedule');
  }
  return data.schedule;
}

export async function apiTriggerAutoBackup(): Promise<{
  backup: { filename: string; size: number; pruned?: string[] };
  schedule: BackupScheduleMetadata;
  message: string;
}> {
  const res = await authFetch(`${API_BASE}/backup/trigger-auto`, {
    method: 'POST',
  });
  const data = await res.json();
  if (!res.ok || data.status !== 'success') {
    throw new Error(data.message || 'Failed to trigger scheduled backup');
  }
  return data;
}

export function getBackupDownloadUrl(filename: string): string {
  return `${API_BASE}/backups/${encodeURIComponent(filename)}/download`;
}

export async function apiDownloadBackup(filename: string): Promise<void> {
  const url = getBackupDownloadUrl(filename);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

export async function apiDeleteBackup(filename: string, authorName?: string): Promise<void> {
  const res = await authFetch(`${API_BASE}/backups/${encodeURIComponent(filename)}`, {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ authorName }),
  });
  const data = await res.json();
  if (!res.ok || data.status !== 'success') {
    throw new Error(data.message || 'Failed to delete backup snapshot');
  }
}

export async function apiRestoreBackupInPlace(filename: string, authorName?: string): Promise<void> {
  const res = await authFetch(`${API_BASE}/backups/${encodeURIComponent(filename)}/restore`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ authorName }),
  });
  const data = await res.json();
  if (!res.ok || data.status !== 'success') {
    throw new Error(data.message || 'Failed to restore database from backup');
  }
}

export async function apiUploadAndRestoreBackup(
  file: File,
  authorName?: string
): Promise<{ filename: string; message: string }> {
  const formData = new FormData();
  formData.append('backupFile', file);
  if (authorName) formData.append('authorName', authorName);

  const res = await authFetch(`${API_BASE}/backup/upload-restore`, {
    method: 'POST',
    body: formData,
  });
  const data = await res.json();
  if (!res.ok || data.status !== 'success') {
    throw new Error(data.message || 'Failed to upload and restore backup');
  }
  return { filename: data.filename, message: data.message };
}

export async function apiAddUserNote(
  userId: string,
  payload: {
    content: string;
    statusTag?: string;
    isPinned?: boolean;
    studentId?: string | null;
    authorId?: string;
    authorName?: string;
  }
): Promise<{ id: string }> {
  const res = await authFetch(`${API_BASE}/users/${userId}/notes`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok || data.status !== 'success') {
    throw new Error(data.message || 'Failed to add quick note');
  }
  return data.note;
}

export async function apiUpdateUserNote(
  userId: string,
  noteId: string,
  payload: {
    content?: string;
    statusTag?: string;
    isPinned?: boolean;
    studentId?: string | null;
    authorName?: string;
  }
): Promise<void> {
  const res = await authFetch(`${API_BASE}/users/${userId}/notes/${noteId}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok || data.status !== 'success') {
    throw new Error(data.message || 'Failed to update quick note');
  }
}

export async function apiTogglePinUserNote(
  userId: string,
  noteId: string,
  isPinned?: boolean,
  authorName?: string
): Promise<boolean> {
  const res = await authFetch(`${API_BASE}/users/${userId}/notes/${noteId}/pin`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ isPinned, authorName }),
  });
  const data = await res.json();
  if (!res.ok || data.status !== 'success') {
    throw new Error(data.message || 'Failed to toggle pin state');
  }
  return data.isPinned;
}

export async function apiDeleteUserNote(
  userId: string,
  noteId: string,
  authorName?: string
): Promise<void> {
  const query = authorName ? `?authorName=${encodeURIComponent(authorName)}` : '';
  const res = await authFetch(`${API_BASE}/users/${userId}/notes/${noteId}${query}`, {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ authorName }),
  });
  const data = await res.json();
  if (!res.ok || data.status !== 'success') {
    throw new Error(data.message || 'Failed to delete quick note');
  }
}

export async function apiImportTransactions(
  transactions: Array<{
    userId: string;
    studentId?: string | null;
    type: 'credit' | 'debit';
    amount: number;
    date?: string;
    description: string;
    category?: string;
    entity?: string;
  }>,
  authorName?: string
): Promise<{ status: string; importedCount: number; message: string }> {
  const res = await authFetch(`${API_BASE}/transactions/import-csv`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ transactions, authorName }),
  });
  const data = await res.json();
  if (!res.ok || data.status !== 'success') {
    throw new Error(data.message || 'Failed to import transactions');
  }
  return data;
}

export async function apiTestSquareConnection(payload: {
  squareAccessToken?: string;
  squareLocationId?: string;
  squareEnvironment?: 'sandbox' | 'production';
}): Promise<{
  status: string;
  message: string;
  locationName?: string;
  merchantName?: string;
  currency?: string;
  environment?: string;
  simulated?: boolean;
}> {
  const res = await authFetch(`${API_BASE}/payments/square/test-connection`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok || data.status !== 'success') {
    throw new Error(data.message || 'Square connection test failed');
  }
  return data;
}

export async function apiProcessSquarePayment(payload: {
  userId: string;
  studentId: string;
  studentName: string;
  description: string;
  amount: number;
  sourceId: string;
  buyerEmail?: string;
  buyerName?: string;
}): Promise<{
  status: string;
  transactionId: string;
  squarePaymentId: string;
  receiptUrl?: string | null;
  amount: number;
  studentId: string;
  studentName: string;
  description: string;
  date: string;
  cardDetails?: { brand?: string; last4?: string };
  message: string;
}> {
  const res = await authFetch(`${API_BASE}/payments/square/process`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok || data.status !== 'success') {
    throw new Error(data.message || 'Failed to process payment');
  }
  return data;
}

export interface PublicPaymentStudent {
  id: string;
  name: string;
  section?: string;
  graduationYear?: number;
  schoolLevel?: string;
}

export interface PublicPaymentConfig {
  branding: {
    title: string;
    logo: string;
    titleFont: string;
    colorTheme: string;
    themeStyle: string;
  };
  payment: {
    paymentMethod: 'square' | 'url';
    paymentUrl: string;
    squareEnabled: boolean;
    squareApplicationId: string;
    squareLocationId: string;
    squareEnvironment: 'sandbox' | 'production';
    squareCurrency: string;
    autoReceiptEnabled?: boolean;
  };
  students: PublicPaymentStudent[];
}

export async function apiFetchPublicPaymentConfig(): Promise<PublicPaymentConfig> {
  const res = await authFetchWithRetry(`${API_BASE}/payments/public-config`);
  const data = await res.json();
  if (!res.ok || data.status !== 'success') {
    throw new Error(data.message || 'Failed to load public payment portal');
  }
  return {
    branding: data.branding,
    payment: data.payment,
    students: data.students || [],
  };
}

export async function apiProcessPublicSquarePayment(payload: {
  paymentType?: 'student' | 'donation';
  studentId?: string | null;
  description: string;
  amount: number;
  sourceId: string;
  buyerEmail?: string;
  buyerName?: string;
}): Promise<{
  status: string;
  paymentType?: 'student' | 'donation';
  transactionId: string | null;
  recordedToMasterAccount?: boolean;
  squarePaymentId: string;
  receiptNumber?: string;
  receiptUrl?: string | null;
  emailReceipt?: {
    receiptNumber: string;
    status: 'queued' | 'simulated' | 'disabled' | 'no_email' | 'failed';
    recipientEmail: string | null;
    message: string;
  };
  amount: number;
  studentId: string | null;
  studentName: string | null;
  description: string;
  date: string;
  cardDetails?: { brand?: string; last4?: string };
  message: string;
}> {
  const res = await authFetch(`${API_BASE}/payments/public/process`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok || data.status !== 'success') {
    throw new Error(data.message || 'Failed to process payment');
  }
  return data;
}

export interface CalendarEventMutationPayload {
  title: string;
  description?: string;
  category: string;
  location?: string;
  locationAddress?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  placeId?: string | null;
  start?: string;
  end?: string;
  isAllDay: boolean;
  startDateStr?: string | null;
  endDateStr?: string | null;
  volunteerEnabled?: boolean;
  volunteerInstructions?: string | null;
  volunteerSlots?: Array<{
    id?: string | null;
    roleTitle: string;
    shiftTime?: string | null;
    spotsNeeded: number;
    notes?: string | null;
  }>;
  attachmentIds?: string[];
}

export async function apiFetchCalendarEvents(): Promise<{
  status: string;
  enabled: boolean;
  calendarName: string;
  events: CalendarEvent[];
  totalCount: number;
}> {
  const res = await authFetchWithRetry(`${API_BASE}/calendar/events`);
  const data = await res.json();
  if (!res.ok || data.status !== 'success') {
    throw new Error(data.message || 'Failed to load calendar events');
  }
  return data;
}

export async function apiCreateCalendarEvent(
  payload: CalendarEventMutationPayload
): Promise<CalendarEvent> {
  const res = await authFetch(`${API_BASE}/calendar/events`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok || data.status !== 'success') {
    throw new Error(data.message || 'Failed to create calendar event');
  }
  return data.event;
}

export async function apiUpdateCalendarEvent(
  eventId: string,
  payload: CalendarEventMutationPayload
): Promise<CalendarEvent> {
  const res = await authFetch(`${API_BASE}/calendar/events/${encodeURIComponent(eventId)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok || data.status !== 'success') {
    throw new Error(data.message || 'Failed to update calendar event');
  }
  return data.event;
}

export async function apiDeleteCalendarEvent(eventId: string): Promise<void> {
  const res = await authFetch(`${API_BASE}/calendar/events/${encodeURIComponent(eventId)}`, {
    method: 'DELETE',
  });
  const data = await res.json();
  if (!res.ok || data.status !== 'success') {
    throw new Error(data.message || 'Failed to delete calendar event');
  }
}

export async function apiVolunteerSignup(
  eventId: string,
  slotId: string,
  notes?: string
): Promise<CalendarEvent> {
  const res = await authFetch(
    `${API_BASE}/calendar/events/${encodeURIComponent(eventId)}/volunteer/signup`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ slotId, notes }),
    }
  );
  const data = await res.json();
  if (!res.ok || data.status !== 'success') {
    throw new Error(data.message || 'Failed to sign up as volunteer');
  }
  return data.event;
}

export async function apiVolunteerUnsignup(
  eventId: string,
  slotId: string
): Promise<CalendarEvent> {
  const res = await authFetch(
    `${API_BASE}/calendar/events/${encodeURIComponent(eventId)}/volunteer/signup?slotId=${encodeURIComponent(slotId)}`,
    {
      method: 'DELETE',
    }
  );
  const data = await res.json();
  if (!res.ok || data.status !== 'success') {
    throw new Error(data.message || 'Failed to cancel volunteer signup');
  }
  return data.event;
}

export async function apiAdminRemoveVolunteerSignup(
  eventId: string,
  signupId: string
): Promise<CalendarEvent> {
  const res = await authFetch(
    `${API_BASE}/calendar/events/${encodeURIComponent(eventId)}/volunteer/signups/${encodeURIComponent(signupId)}`,
    {
      method: 'DELETE',
    }
  );
  const data = await res.json();
  if (!res.ok || data.status !== 'success') {
    throw new Error(data.message || 'Failed to remove volunteer');
  }
  return data.event;
}

export async function apiUpdateEventVolunteerConfig(
  eventId: string,
  payload: {
    volunteerEnabled: boolean;
    volunteerInstructions?: string | null;
    volunteerSlots?: VolunteerSlotInput[];
  }
): Promise<CalendarEvent> {
  const res = await authFetch(
    `${API_BASE}/calendar/events/${encodeURIComponent(eventId)}/volunteer`,
    {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }
  );
  const data = await res.json();
  if (!res.ok || data.status !== 'success') {
    throw new Error(data.message || 'Failed to update volunteer configuration');
  }
  return data.event;
}

export function getCalendarFeedUrl(): string {
  if (typeof window !== 'undefined') {
    return `${window.location.origin}${API_BASE}/calendar/feed.ics`;
  }
  return `${API_BASE}/calendar/feed.ics`;
}

export function getCalendarExportUrl(): string {
  return `${API_BASE}/calendar/export.ics`;
}

export function getSingleEventIcsUrl(eventId: string): string {
  return `${API_BASE}/calendar/events/${encodeURIComponent(eventId)}.ics`;
}

export interface NaturalLanguageReportResponse {
  title: string;
  interpretation: string;
  filename: string;
  dataset: 'students' | 'accounts' | 'transactions';
  headers: string[];
  rows: (string | number)[][];
  summary: Array<{ label: string; value: string }>;
  totalMatchedRows: number;
  displayedRows: number;
  generatedAt: string;
}

export async function apiGetNaturalLanguageReportStatus(): Promise<boolean> {
  try {
    const res = await authFetch(`${API_BASE}/reports/nl-status`);
    if (!res.ok) return false;
    const data = await res.json();
    return Boolean(data?.available);
  } catch {
    return false;
  }
}

export async function apiGenerateNaturalLanguageReport(
  query: string
): Promise<NaturalLanguageReportResponse> {
  const res = await authFetch(`${API_BASE}/reports/nl-query`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query }),
  });
  const data = await res.json();
  if (!res.ok || data.status !== 'success') {
    throw new Error(data.message || 'Failed to generate report');
  }
  return data.report;
}

// ==========================================
// ASSET MANAGEMENT API
// ==========================================

export async function apiFetchAssets(filters?: {
  status?: AssetStatus;
  location?: string;
  category?: string;
  studentId?: string;
  userId?: string;
}): Promise<Asset[]> {
  const params = new URLSearchParams();
  if (filters?.status) params.set('status', filters.status);
  if (filters?.location) params.set('location', filters.location);
  if (filters?.category) params.set('category', filters.category);
  if (filters?.studentId) params.set('studentId', filters.studentId);
  if (filters?.userId) params.set('userId', filters.userId);
  const qs = params.toString();
  const res = await authFetch(`${API_BASE}/assets${qs ? `?${qs}` : ''}`);
  const data = await res.json();
  if (!res.ok || data.status !== 'success') {
    throw new Error(data.message || 'Failed to load assets');
  }
  return data.assets || [];
}

export async function apiFetchAssetHistory(assetId: string): Promise<{
  history: AssetHistoryEntry[];
  possessions: AssetPossessionRecord[];
}> {
  const res = await authFetch(`${API_BASE}/assets/${encodeURIComponent(assetId)}/history`);
  const data = await res.json();
  if (!res.ok || data.status !== 'success') {
    throw new Error(data.message || 'Failed to load asset history');
  }
  return {
    history: data.history || [],
    possessions: data.possessions || [],
  };
}

export interface AssetMutationPayload {
  assetTag: string;
  name: string;
  category: string;
  description?: string;
  location?: string;
  serialNumber?: string;
  condition?: string;
  status?: 'available' | 'maintenance' | 'retired';
  composer?: string;
  arranger?: string;
  musicGenre?: string;
  musicDifficulty?: string;
  musicEnsembleType?: string;
  musicInstrumentation?: string;
  musicPublisher?: string;
  authorName?: string;
}

export async function apiCreateAsset(payload: AssetMutationPayload): Promise<Asset> {
  const res = await authFetch(`${API_BASE}/assets`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok || data.status !== 'success') {
    throw new Error(data.message || 'Failed to create asset');
  }
  return data.asset;
}

export async function apiUpdateAsset(
  assetId: string,
  payload: AssetMutationPayload
): Promise<Asset> {
  const res = await authFetch(`${API_BASE}/assets/${encodeURIComponent(assetId)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok || data.status !== 'success') {
    throw new Error(data.message || 'Failed to update asset');
  }
  return data.asset;
}

export async function apiDeleteAsset(assetId: string, authorName?: string): Promise<void> {
  const qs = authorName ? `?authorName=${encodeURIComponent(authorName)}` : '';
  const res = await authFetch(`${API_BASE}/assets/${encodeURIComponent(assetId)}${qs}`, {
    method: 'DELETE',
  });
  const data = await res.json();
  if (!res.ok || data.status !== 'success') {
    throw new Error(data.message || 'Failed to delete asset');
  }
}

export async function apiCheckoutAsset(
  assetId: string,
  payload: {
    studentId: string;
    dueDate?: string;
    notes?: string;
    condition?: string;
    authorName?: string;
  }
): Promise<Asset> {
  const res = await authFetch(`${API_BASE}/assets/${encodeURIComponent(assetId)}/checkout`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok || data.status !== 'success') {
    throw new Error(data.message || 'Failed to check out asset');
  }
  return data.asset;
}

export async function apiCheckinAsset(
  assetId: string,
  payload: {
    condition?: string;
    location?: string;
    notes?: string;
    returnStatus?: 'available' | 'maintenance';
    authorName?: string;
  }
): Promise<Asset> {
  const res = await authFetch(`${API_BASE}/assets/${encodeURIComponent(assetId)}/checkin`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok || data.status !== 'success') {
    throw new Error(data.message || 'Failed to check in asset');
  }
  return data.asset;
}

export interface FundraiserMutationPayload {
  title: string;
  description?: string;
  category?: string;
  goalAmount: number;
  raisedAmount?: number;
  startDate?: string | null;
  dueDate?: string | null;
  status?: FundraiserStatus;
  fundraisingUrl?: string | null;
  fundraisingUrlLabel?: string | null;
  organizerName?: string | null;
  syncStartToCalendar?: boolean;
  syncToCalendar?: boolean;
  attachmentIds?: string[];
}

export async function apiFetchFundraisers(): Promise<{
  status: string;
  enabled: boolean;
  fundraisers: Fundraiser[];
}> {
  const res = await authFetchWithRetry(`${API_BASE}/fundraisers`);
  const data = await res.json();
  if (!res.ok || data.status !== 'success') {
    throw new Error(data.message || 'Failed to load fundraisers');
  }
  return {
    status: data.status,
    enabled: Boolean(data.enabled),
    fundraisers: data.fundraisers || [],
  };
}

export async function apiCreateFundraiser(
  payload: FundraiserMutationPayload
): Promise<Fundraiser> {
  const res = await authFetch(`${API_BASE}/fundraisers`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok || data.status !== 'success') {
    throw new Error(data.message || 'Failed to create fundraiser');
  }
  return data.fundraiser;
}

export async function apiUpdateFundraiser(
  id: string,
  payload: FundraiserMutationPayload
): Promise<Fundraiser> {
  const res = await authFetch(`${API_BASE}/fundraisers/${encodeURIComponent(id)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok || data.status !== 'success') {
    throw new Error(data.message || 'Failed to update fundraiser');
  }
  return data.fundraiser;
}

export async function apiUpdateFundraiserProgress(
  id: string,
  payload: {
    mode: 'add' | 'set';
    amount: number;
    note?: string;
    markCompleted?: boolean;
  }
): Promise<Fundraiser> {
  const res = await authFetch(`${API_BASE}/fundraisers/${encodeURIComponent(id)}/progress`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok || data.status !== 'success') {
    throw new Error(data.message || 'Failed to update fundraiser progress');
  }
  return data.fundraiser;
}

export async function apiDeleteFundraiser(id: string): Promise<void> {
  const res = await authFetch(`${API_BASE}/fundraisers/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
  const data = await res.json();
  if (!res.ok || data.status !== 'success') {
    throw new Error(data.message || 'Failed to delete fundraiser');
  }
}

export async function apiFetchDocuments(): Promise<DocumentItem[]> {
  const res = await authFetchWithRetry(`${API_BASE}/documents`);
  const data = await res.json();
  if (!res.ok || data.status !== 'success') {
    throw new Error(data.message || 'Failed to load documents');
  }
  return data.documents || [];
}

export async function apiUploadDocument(payload: {
  file: File;
  title?: string;
  description?: string;
  category?: string;
  attachEntityType?: DocumentEntityType;
  attachEntityId?: string;
}): Promise<DocumentItem> {
  const formData = new FormData();
  formData.append('file', payload.file);
  if (payload.title) formData.append('title', payload.title);
  if (payload.description) formData.append('description', payload.description);
  if (payload.category) formData.append('category', payload.category);
  if (payload.attachEntityType) formData.append('attachEntityType', payload.attachEntityType);
  if (payload.attachEntityId) formData.append('attachEntityId', payload.attachEntityId);

  const res = await authFetch(`${API_BASE}/documents`, {
    method: 'POST',
    body: formData,
  });
  const data = await res.json();
  if (!res.ok || data.status !== 'success') {
    throw new Error(data.message || 'Failed to upload file');
  }
  return data.document;
}

export async function apiUpdateDocument(
  id: string,
  payload: { title: string; category?: string; description?: string }
): Promise<DocumentItem> {
  const res = await authFetch(`${API_BASE}/documents/${encodeURIComponent(id)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok || data.status !== 'success') {
    throw new Error(data.message || 'Failed to update document');
  }
  return data.document;
}

export async function apiDeleteDocument(id: string): Promise<void> {
  const res = await authFetch(`${API_BASE}/documents/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
  const data = await res.json();
  if (!res.ok || data.status !== 'success') {
    throw new Error(data.message || 'Failed to delete document');
  }
}

export async function apiAttachDocument(payload: {
  documentId: string;
  entityType: DocumentEntityType;
  entityId: string;
}): Promise<DocumentItem[]> {
  const res = await authFetch(`${API_BASE}/documents/attachments`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok || data.status !== 'success') {
    throw new Error(data.message || 'Failed to attach document');
  }
  return data.attachments || [];
}

export async function apiDetachDocument(payload: {
  documentId: string;
  entityType: DocumentEntityType;
  entityId: string;
}): Promise<DocumentItem[]> {
  const res = await authFetch(`${API_BASE}/documents/attachments`, {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok || data.status !== 'success') {
    throw new Error(data.message || 'Failed to detach document');
  }
  return data.attachments || [];
}

export async function apiFetchDocumentBlob(id: string, download = false): Promise<Blob> {
  const suffix = download ? '?download=1' : '';
  const res = await authFetch(`${API_BASE}/documents/${encodeURIComponent(id)}/file${suffix}`);
  if (!res.ok) {
    let message = 'Failed to fetch document file';
    try {
      const errData = await res.json();
      if (errData?.message) message = errData.message;
    } catch {
      // ignore non-json error body
    }
    throw new Error(message);
  }
  return res.blob();
}

// ==========================================
// PUSH NOTIFICATIONS & MESSAGE HISTORY
// ==========================================

export async function apiGetVapidPublicKey(): Promise<{ publicKey: string }> {
  const res = await authFetch(`${API_BASE}/push/vapid-public-key`);
  const data = await res.json();
  if (!res.ok || data.status !== 'success' || !data.publicKey) {
    throw new Error(data.message || 'Failed to load push configuration');
  }
  return { publicKey: String(data.publicKey) };
}

export async function apiGetPushStatus(): Promise<PushStatusInfo> {
  const res = await authFetch(`${API_BASE}/push/status`);
  const data = await res.json();
  if (!res.ok || data.status !== 'success') {
    throw new Error(data.message || 'Failed to load push status');
  }
  return {
    enabled: Boolean(data.enabled),
    subscribedDeviceCount: Number(data.subscribedDeviceCount || 0),
    totalOrgSubscribedDevices:
      data.totalOrgSubscribedDevices !== undefined ? Number(data.totalOrgSubscribedDevices) : undefined,
  };
}

export async function apiSubscribePush(
  subscription: PushSubscriptionJSON
): Promise<{ subscribedDeviceCount: number }> {
  const res = await authFetch(`${API_BASE}/push/subscribe`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ subscription }),
  });
  const data = await res.json();
  if (!res.ok || data.status !== 'success') {
    throw new Error(data.message || 'Failed to save push subscription');
  }
  return { subscribedDeviceCount: Number(data.subscribedDeviceCount || 0) };
}

export async function apiUnsubscribePush(options: {
  endpoint?: string;
  all?: boolean;
}): Promise<{ subscribedDeviceCount: number }> {
  const res = await authFetch(`${API_BASE}/push/subscribe`, {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(options),
  });
  const data = await res.json();
  if (!res.ok || data.status !== 'success') {
    throw new Error(data.message || 'Failed to unsubscribe push notifications');
  }
  return { subscribedDeviceCount: Number(data.subscribedDeviceCount || 0) };
}

export async function apiSendTestPush(): Promise<{
  notificationId: string;
  pushAttempted: number;
  pushDelivered: number;
}> {
  const res = await authFetch(`${API_BASE}/push/test`, {
    method: 'POST',
  });
  const data = await res.json();
  if (!res.ok || data.status !== 'success') {
    throw new Error(data.message || 'Failed to send test notification');
  }
  return {
    notificationId: String(data.notificationId),
    pushAttempted: Number(data.pushAttempted || 0),
    pushDelivered: Number(data.pushDelivered || 0),
  };
}

export async function apiGetNotifications(options?: {
  limit?: number;
  unreadOnly?: boolean;
  category?: string;
}): Promise<{
  enabled: boolean;
  items: UserNotification[];
  unreadCount: number;
  totalCount: number;
}> {
  const params = new URLSearchParams();
  if (options?.limit) params.set('limit', String(options.limit));
  if (options?.unreadOnly) params.set('unreadOnly', '1');
  if (options?.category && options.category !== 'all') params.set('category', options.category);
  const qs = params.toString();
  const res = await authFetchWithRetry(`${API_BASE}/notifications${qs ? `?${qs}` : ''}`);
  const data = await res.json();
  if (!res.ok || data.status !== 'success') {
    throw new Error(data.message || 'Failed to load notifications');
  }
  return {
    enabled: Boolean(data.enabled),
    items: data.items || [],
    unreadCount: Number(data.unreadCount || 0),
    totalCount: Number(data.totalCount || 0),
  };
}

export async function apiGetUnreadNotificationCount(): Promise<{
  enabled: boolean;
  unreadCount: number;
  latestNotificationId: string | null;
  latestTitle: string | null;
  latestCreatedAt: string | null;
}> {
  const res = await authFetch(`${API_BASE}/notifications/unread-count`);
  const data = await res.json();
  if (!res.ok || data.status !== 'success') {
    throw new Error(data.message || 'Failed to fetch unread count');
  }
  return {
    enabled: Boolean(data.enabled),
    unreadCount: Number(data.unreadCount || 0),
    latestNotificationId: data.latestNotificationId || null,
    latestTitle: data.latestTitle || null,
    latestCreatedAt: data.latestCreatedAt || null,
  };
}

export async function apiMarkNotificationRead(
  id: string,
  isRead = true
): Promise<{ isRead: boolean; readAt: string | null; unreadCount: number }> {
  const res = await authFetch(`${API_BASE}/notifications/${encodeURIComponent(id)}/read`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ isRead }),
  });
  const data = await res.json();
  if (!res.ok || data.status !== 'success') {
    throw new Error(data.message || 'Failed to update notification');
  }
  return {
    isRead: Boolean(data.isRead),
    readAt: data.readAt || null,
    unreadCount: Number(data.unreadCount || 0),
  };
}

export async function apiMarkAllNotificationsRead(): Promise<{ unreadCount: number }> {
  const res = await authFetch(`${API_BASE}/notifications/mark-all-read`, {
    method: 'POST',
  });
  const data = await res.json();
  if (!res.ok || data.status !== 'success') {
    throw new Error(data.message || 'Failed to mark notifications as read');
  }
  return { unreadCount: Number(data.unreadCount || 0) };
}

export async function apiDeleteNotification(id: string): Promise<{ unreadCount: number }> {
  const res = await authFetch(`${API_BASE}/notifications/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
  const data = await res.json();
  if (!res.ok || data.status !== 'success') {
    throw new Error(data.message || 'Failed to delete notification');
  }
  return { unreadCount: Number(data.unreadCount || 0) };
}

export interface SendNotificationPayload {
  title: string;
  body: string;
  category?: NotificationCategory;
  priority?: NotificationPriority;
  audienceType: NotificationAudienceType;
  section?: string;
  userIds?: string[];
  actionView?: string | null;
  actionEntityId?: string | null;
}

export async function apiSendNotification(payload: SendNotificationPayload): Promise<{
  id: string;
  audienceLabel: string;
  recipientCount: number;
  pushAttempted: number;
  pushDelivered: number;
  createdAt: string;
}> {
  const res = await authFetch(`${API_BASE}/notifications/send`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok || data.status !== 'success') {
    throw new Error(data.message || 'Failed to send notification');
  }
  return {
    id: String(data.id),
    audienceLabel: String(data.audienceLabel || ''),
    recipientCount: Number(data.recipientCount || 0),
    pushAttempted: Number(data.pushAttempted || 0),
    pushDelivered: Number(data.pushDelivered || 0),
    createdAt: String(data.createdAt),
  };
}

export async function apiGetSentNotifications(limit = 60): Promise<SentNotificationSummary[]> {
  const res = await authFetchWithRetry(`${API_BASE}/notifications/sent?limit=${limit}`);
  const data = await res.json();
  if (!res.ok || data.status !== 'success') {
    throw new Error(data.message || 'Failed to load sent notifications');
  }
  return data.items || [];
}

export async function apiDeleteSentNotification(id: string): Promise<void> {
  const res = await authFetch(`${API_BASE}/notifications/sent/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
  const data = await res.json();
  if (!res.ok || data.status !== 'success') {
    throw new Error(data.message || 'Failed to delete announcement');
  }
}



