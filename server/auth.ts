import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { Request, Response } from 'express';
import type { Database } from 'sql.js';

export type AdminRole =
  | 'full'
  | 'financial'
  | 'asset'
  | 'event'
  | 'volunteer'
  | 'fundraising'
  | 'document';
export type LoginType = 'primary' | 'parent' | 'student';

export const VALID_ADMIN_ROLES: readonly AdminRole[] = [
  'full',
  'financial',
  'asset',
  'event',
  'volunteer',
  'fundraising',
  'document',
] as const;

export interface AuthenticatedActor {
  id: string;
  loginId?: string | null;
  loginType: LoginType;
  studentId?: string | null;
  name: string;
  email: string | null;
  isAdmin: boolean;
  adminRoles: AdminRole[];
}

const SESSION_COOKIE_NAME = 'ledger_session';
const TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

let cachedSecret: string | null = null;

function getSessionSecret(): string {
  if (cachedSecret) return cachedSecret;
  if (process.env.SESSION_SECRET && process.env.SESSION_SECRET.trim().length >= 16) {
    cachedSecret = process.env.SESSION_SECRET.trim();
    return cachedSecret;
  }

  const dataDir = path.resolve(process.cwd(), 'data');
  const secretFile = path.join(dataDir, '.session_secret');
  try {
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true });
    }
    if (fs.existsSync(secretFile)) {
      const existing = fs.readFileSync(secretFile, 'utf-8').trim();
      if (existing.length >= 32) {
        cachedSecret = existing;
        return cachedSecret;
      }
    }
    const generated = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(secretFile, generated, { mode: 0o600 });
    cachedSecret = generated;
    return cachedSecret;
  } catch {
    cachedSecret = crypto.randomBytes(32).toString('hex');
    return cachedSecret;
  }
}

export function normalizeAdminRoles(
  rawRoles?: unknown,
  legacyIsAdmin?: boolean | number | null
): AdminRole[] {
  let parsed: unknown[] | null = null;

  if (Array.isArray(rawRoles)) {
    parsed = rawRoles;
  } else if (typeof rawRoles === 'string' && rawRoles.trim()) {
    try {
      const json = JSON.parse(rawRoles);
      if (Array.isArray(json)) {
        parsed = json;
      }
    } catch {
      parsed = rawRoles
        .split(',')
        .map(s => s.trim())
        .filter(Boolean);
    }
  }

  if (parsed !== null) {
    const validSet = new Set<AdminRole>();
    for (const item of parsed) {
      if (typeof item === 'string' && (VALID_ADMIN_ROLES as readonly string[]).includes(item)) {
        validSet.add(item as AdminRole);
      }
    }
    if (validSet.has('full')) {
      return ['full'];
    }
    return VALID_ADMIN_ROLES.filter(r => r !== 'full' && validSet.has(r));
  }

  return legacyIsAdmin ? ['full'] : [];
}

export function validateIncomingRoles(rawRoles: unknown): {
  valid: boolean;
  roles: AdminRole[];
  error?: string;
} {
  if (!Array.isArray(rawRoles)) {
    return { valid: false, roles: [], error: 'adminRoles must be an array of valid role identifiers.' };
  }
  const seen = new Set<AdminRole>();
  for (const item of rawRoles) {
    if (typeof item !== 'string' || !(VALID_ADMIN_ROLES as readonly string[]).includes(item)) {
      return {
        valid: false,
        roles: [],
        error: `Invalid admin role "${String(item)}". Allowed roles: ${VALID_ADMIN_ROLES.join(', ')}.`,
      };
    }
    seen.add(item as AdminRole);
  }
  if (seen.has('full')) {
    return { valid: true, roles: ['full'] };
  }
  return {
    valid: true,
    roles: VALID_ADMIN_ROLES.filter(r => r !== 'full' && seen.has(r)),
  };
}

export function signAuthToken(userId: string, options?: { loginId?: string | null }): string {
  const tokenBody: Record<string, any> = {
    sub: userId,
    exp: Date.now() + TOKEN_TTL_MS,
    nonce: crypto.randomBytes(8).toString('hex'),
  };
  if (options?.loginId) {
    tokenBody.lid = options.loginId;
  }

  const payload = Buffer.from(JSON.stringify(tokenBody)).toString('base64url');

  const sig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(payload)
    .digest('base64url');

  return `${payload}.${sig}`;
}

export function verifyAuthToken(token: string): { userId: string; loginId?: string | null; exp: number } | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  if (!payload || !sig) return null;

  const expectedSig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(payload)
    .digest('base64url');

  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf-8'));
    if (!parsed?.sub || typeof parsed.sub !== 'string' || typeof parsed.exp !== 'number') {
      return null;
    }
    if (Date.now() > parsed.exp) {
      return null;
    }
    return {
      userId: parsed.sub,
      loginId: typeof parsed.lid === 'string' && parsed.lid.trim() ? parsed.lid.trim() : null,
      exp: parsed.exp,
    };
  } catch {
    return null;
  }
}

function parseCookies(cookieHeader?: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

export function extractTokenFromRequest(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token) return token;
  }
  const cookies = parseCookies(req.headers.cookie);
  if (cookies[SESSION_COOKIE_NAME]) {
    return cookies[SESSION_COOKIE_NAME];
  }
  return null;
}

export function setSessionCookie(res: Response, token: string): void {
  const maxAgeSeconds = Math.floor(TOKEN_TTL_MS / 1000);
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSeconds}`
  );
}

export function clearSessionCookie(res: Response): void {
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`
  );
}

function queryRow(db: Database, sql: string, params: any[] = []): any | null {
  const stmt = db.prepare(sql);
  stmt.bind(params);
  let row: any | null = null;
  if (stmt.step()) {
    row = stmt.getAsObject();
  }
  stmt.free();
  return row;
}

function queryRows(db: Database, sql: string, params: any[] = []): any[] {
  const stmt = db.prepare(sql);
  stmt.bind(params);
  const rows: any[] = [];
  while (stmt.step()) {
    rows.push(stmt.getAsObject());
  }
  stmt.free();
  return rows;
}

export function resolveActorFromRequest(req: Request, db: Database): AuthenticatedActor | null {
  const token = extractTokenFromRequest(req);
  if (!token) return null;

  const verified = verifyAuthToken(token);
  if (!verified) return null;

  if (verified.loginId) {
    const login = queryRow(
      db,
      `SELECT l.id, l.user_id, l.login_type, l.student_id, l.name, l.email, l.is_admin, l.admin_roles
       FROM account_logins l
       INNER JOIN users u ON u.id = l.user_id
       WHERE l.id = ? AND l.user_id = ? AND u.id != 'system_master_account'`,
      [verified.loginId, verified.userId]
    );
    if (!login) return null;

    const loginType: LoginType = login.login_type === 'student' ? 'student' : 'parent';
    let studentId: string | null = null;
    if (loginType === 'student') {
      if (!login.student_id) return null;
      const studentRow = queryRow(
        db,
        'SELECT id FROM students WHERE id = ? AND user_id = ?',
        [login.student_id, login.user_id]
      );
      if (!studentRow) return null;
      studentId = String(studentRow.id);
    }

    // Only parent logins can hold admin roles; student logins are never admins
    const adminRoles =
      loginType === 'parent'
        ? normalizeAdminRoles(login.admin_roles, login.is_admin)
        : [];

    return {
      id: String(login.user_id),
      loginId: String(login.id),
      loginType,
      studentId,
      name: String(login.name || 'User'),
      email: login.email ? String(login.email) : null,
      isAdmin: adminRoles.length > 0,
      adminRoles,
    };
  }

  const row = queryRow(
    db,
    'SELECT id, name, email, is_admin, admin_roles FROM users WHERE id = ?',
    [verified.userId]
  );
  if (!row || row.id === 'system_master_account') return null;

  const adminRoles = normalizeAdminRoles(row.admin_roles, row.is_admin);
  return {
    id: String(row.id),
    loginId: null,
    loginType: 'primary',
    studentId: null,
    name: String(row.name || 'User'),
    email: row.email ? String(row.email) : null,
    isAdmin: adminRoles.length > 0,
    adminRoles,
  };
}

export function actorHasAnyRole(
  actor: AuthenticatedActor | null,
  allowedRoles: AdminRole[]
): boolean {
  if (!actor) return false;
  if (actor.adminRoles.includes('full')) return true;
  return allowedRoles.some(r => actor.adminRoles.includes(r));
}

export function countFullAdmins(
  db: Database,
  excludeUserId?: string,
  excludeLoginId?: string
): number {
  const rows = queryRows(
    db,
    "SELECT id, is_admin, admin_roles FROM users WHERE id != 'system_master_account'"
  );
  let count = 0;
  for (const r of rows) {
    if (excludeUserId && String(r.id) === excludeUserId) continue;
    const roles = normalizeAdminRoles(r.admin_roles, r.is_admin);
    if (roles.includes('full')) {
      count++;
    }
  }
  const loginRows = queryRows(
    db,
    `SELECT l.id, l.user_id, l.is_admin, l.admin_roles
     FROM account_logins l
     INNER JOIN users u ON u.id = l.user_id
     WHERE l.login_type = 'parent' AND u.id != 'system_master_account'`
  );
  for (const lr of loginRows) {
    if (excludeUserId && String(lr.user_id) === excludeUserId) continue;
    if (excludeLoginId && String(lr.id) === excludeLoginId) continue;
    const roles = normalizeAdminRoles(lr.admin_roles, lr.is_admin);
    if (roles.includes('full')) {
      count++;
    }
  }
  return count;
}

export interface RoutePolicy {
  mode: 'public' | 'auth' | 'roles';
  roles?: AdminRole[];
  label?: string;
}

/**
 * Resolves the required access policy for every API route.
 * Fail-closed: any unmatched non-public route requires authentication.
 */
export function resolveRoutePolicy(method: string, routePath: string): RoutePolicy {
  const m = method.toUpperCase();
  const p = routePath.replace(/\/+$/, '') || '/';

  // 1. Public authentication & initial SPA hydration / public payment portal / calendar feeds
  if (
    (m === 'POST' && (p === '/auth/login' || p === '/auth/logout' || p === '/auth/change-password' || p === '/auth/forgot-password' || p === '/auth/reset-password')) ||
    (m === 'GET' && (p === '/data' || p === '/default-logo.svg' || p === '/logo' || p.startsWith('/logo/') || p.startsWith('/receipts/') || p === '/payments/public-config' || p === '/calendar/events' || p === '/calendar/feed.ics' || p === '/calendar/export.ics' || /^\/calendar\/events\/[^/]+\.ics$/.test(p) || p === '/reports/nl-status')) ||
    (m === 'POST' && p === '/payments/public/process')
  ) {
    return { mode: 'public' };
  }

  // 2. Full Admin exclusive routes (role management, backups, branding logo, test connections)
  if (
    (m === 'PUT' && (/^\/users\/[^/]+\/roles$/.test(p) || /^\/users\/[^/]+\/logins\/[^/]+\/roles$/.test(p))) ||
    (m === 'POST' && (p === '/upload/logo' || p === '/payments/square/test-connection' || p === '/backup' || p === '/backup/trigger-auto' || p === '/backup/upload-restore' || /^\/backups\/[^/]+\/restore$/.test(p))) ||
    (m === 'GET' && (p === '/backup/schedule' || p === '/backups' || /^\/backups\/[^/]+\/download$/.test(p))) ||
    (m === 'DELETE' && (p === '/logo' || /^\/backups\/[^/]+$/.test(p)))
  ) {
    return { mode: 'roles', roles: ['full'], label: 'Full Admin' };
  }

  // 3. Settings route (Full Admin for all settings; scoped template exceptions checked inside handler)
  if (m === 'POST' && p === '/settings') {
    return { mode: 'roles', roles: ['full', 'financial', 'asset'], label: 'Admin' };
  }

  // 3b. Native Calendar Event mutations (Event Manager or Full Admin)
  if (
    (m === 'POST' && p === '/calendar/events') ||
    ((m === 'PUT' || m === 'DELETE') && /^\/calendar\/events\/[^/]+$/.test(p))
  ) {
    return { mode: 'roles', roles: ['event'], label: 'Event Manager or Full Admin' };
  }

  // 3b-vol. Volunteer shift configuration & roster coordination (Volunteer Manager, Event Manager, or Full Admin)
  if (
    (m === 'PUT' && /^\/calendar\/events\/[^/]+\/volunteer$/.test(p)) ||
    (m === 'DELETE' && /^\/calendar\/events\/[^/]+\/volunteer\/signups\/[^/]+$/.test(p))
  ) {
    return {
      mode: 'roles',
      roles: ['event', 'volunteer'],
      label: 'Volunteer Manager, Event Manager, or Full Admin',
    };
  }

  // 3c. Volunteer self-service one-click signup / un-signup (any authenticated user)
  if ((m === 'POST' || m === 'DELETE') && /^\/calendar\/events\/[^/]+\/volunteer\/signup$/.test(p)) {
    return { mode: 'auth' };
  }

  // 3d. Fundraising Dashboard (all authenticated users have read access; Fundraising Manager or Full Admin manage campaigns & progress)
  if (m === 'GET' && p === '/fundraisers') {
    return { mode: 'auth' };
  }
  if (
    (m === 'POST' && p === '/fundraisers') ||
    ((m === 'PUT' || m === 'DELETE') && /^\/fundraisers\/[^/]+$/.test(p)) ||
    (m === 'PATCH' && /^\/fundraisers\/[^/]+\/progress$/.test(p))
  ) {
    return { mode: 'roles', roles: ['fundraising'], label: 'Fundraising Manager or Full Admin' };
  }

  // 3e. Document Management (all authenticated users have read/download access; Document Manager manages library; entity-scoped attachments checked in handler)
  if (
    m === 'GET' &&
    (p === '/documents' || /^\/documents\/[^/]+\/file$/.test(p))
  ) {
    return { mode: 'auth' };
  }
  if (
    (m === 'POST' && p === '/documents') ||
    ((m === 'PUT' || m === 'DELETE') && /^\/documents\/[^/]+$/.test(p))
  ) {
    return { mode: 'roles', roles: ['document'], label: 'Document Manager or Full Admin' };
  }
  if ((m === 'POST' || m === 'DELETE') && p === '/documents/attachments') {
    return {
      mode: 'roles',
      roles: ['document', 'event', 'fundraising'],
      label: 'Document Manager, Event Manager, Fundraising Manager, or Full Admin',
    };
  }

  // 3f. Push Notifications & Per-User Message History
  if (
    (m === 'GET' && (p === '/push/vapid-public-key' || p === '/push/status' || p === '/notifications' || p === '/notifications/unread-count')) ||
    (m === 'POST' && (p === '/push/subscribe' || p === '/push/test' || p === '/notifications/mark-all-read')) ||
    (m === 'DELETE' && (p === '/push/subscribe' || /^\/notifications\/[^/]+$/.test(p))) ||
    (m === 'PATCH' && /^\/notifications\/[^/]+\/read$/.test(p))
  ) {
    return { mode: 'auth' };
  }
  if (
    (m === 'POST' && p === '/notifications/send') ||
    (m === 'GET' && p === '/notifications/sent') ||
    (m === 'DELETE' && /^\/notifications\/sent\/[^/]+$/.test(p))
  ) {
    return {
      mode: 'roles',
      roles: ['full', 'financial', 'asset', 'event', 'volunteer', 'fundraising', 'document'],
      label: 'Admin',
    };
  }

  // 4. Asset Management mutation & custody history routes (Asset Admin or Full Admin)
  if (
    (m === 'POST' && (p === '/assets' || /^\/assets\/[^/]+\/(checkout|checkin)$/.test(p))) ||
    ((m === 'PUT' || m === 'DELETE') && /^\/assets\/[^/]+$/.test(p)) ||
    (m === 'GET' && /^\/assets\/[^/]+\/history$/.test(p))
  ) {
    return { mode: 'roles', roles: ['asset'], label: 'Asset Admin or Full Admin' };
  }

  // 5. Asset & Music Library read route (any authenticated user; custody PII redacted for non-asset-admins)
  if (m === 'GET' && p === '/assets') {
    return { mode: 'auth' };
  }

  // 6. Email & multi-channel reminder routes (Financial Admin, Asset Admin, or Full Admin)
  if (
    (m === 'POST' &&
      (p === '/send-email' ||
        p === '/send-email-batch' ||
        p === '/email-queue/cancel' ||
        p === '/reminders/dispatch')) ||
    (m === 'GET' && p === '/email-queue/status')
  ) {
    return { mode: 'roles', roles: ['financial', 'asset'], label: 'Financial Admin, Asset Admin, or Full Admin' };
  }

  // 7. Financial & Ledger routes (Financial Admin or Full Admin)
  if (
    p === '/transactions' ||
    p.startsWith('/transactions/') ||
    p === '/students/batch-graduate-ms' ||
    /^\/students\/[^/]+(\/toggle-inactive)?$/.test(p) ||
    /^\/users\/[^/]+\/students\/[^/]+$/.test(p) ||
    p === '/seniors/write-off' ||
    p === '/seniors/batch-write-off' ||
    /^\/users\/[^/]+\/notes(\/[^/]+(\/pin)?)?$/.test(p) ||
    /^\/users\/[^/]+\/toggle-review$/.test(p) ||
    p === '/users/batch-review' ||
    p === '/upload/receipt' ||
    p === '/categories' ||
    p.startsWith('/categories/') ||
    p === '/audit/logs' ||
    p === '/system/health' ||
    p === '/reports/nl-query'
  ) {
    return { mode: 'roles', roles: ['financial'], label: 'Financial Admin or Full Admin' };
  }

  // 8. User CRUD, individual family logins & Square self-payment (require auth; contextual role/ownership checks enforced inside handlers)
  if (
    (m === 'POST' && p === '/users') ||
    ((m === 'PUT' || m === 'DELETE') && /^\/users\/[^/]+$/.test(p)) ||
    (m === 'POST' && /^\/users\/[^/]+\/logins$/.test(p)) ||
    ((m === 'PUT' || m === 'DELETE') && /^\/users\/[^/]+\/logins\/[^/]+$/.test(p)) ||
    (m === 'POST' && p === '/payments/square/process')
  ) {
    return { mode: 'auth' };
  }

  // Fail closed for any other API route
  return { mode: 'auth' };
}
