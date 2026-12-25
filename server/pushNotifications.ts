import crypto from 'crypto';
import net from 'net';
import { createRequire } from 'module';
import type webPushTypes from 'web-push';
import type { Database } from 'sql.js';
import { persistDb } from './db';
import { normalizeAdminRoles } from './auth';

const require = createRequire(import.meta.url);
const webpush: typeof webPushTypes = require('web-push');

export type NotificationCategory =
  | 'general'
  | 'event'
  | 'volunteer'
  | 'fundraising'
  | 'financial'
  | 'asset'
  | 'document'
  | 'urgent';

export type NotificationPriority = 'normal' | 'high';

export type NotificationAudienceType =
  | 'all'
  | 'parents'
  | 'students'
  | 'admins'
  | 'section'
  | 'users';

export const VALID_NOTIFICATION_CATEGORIES: readonly NotificationCategory[] = [
  'general',
  'event',
  'volunteer',
  'fundraising',
  'financial',
  'asset',
  'document',
  'urgent',
] as const;

export const VALID_ACTION_VIEWS: readonly string[] = [
  'user',
  'calendar',
  'volunteer',
  'fundraising',
  'documents',
  'musicLibrary',
  'notifications',
] as const;

export interface RecipientIdentity {
  userId: string;
  loginId: string; // '' for primary login, or account_logins.id
  loginType: 'primary' | 'parent' | 'student';
}

export interface StoredPushSubscription {
  id: string;
  userId: string;
  loginId: string;
  loginType: string;
  endpoint: string;
  p256dh: string;
  auth: string;
}

function queryRows(db: Database, sql: string, params: any[] = []): Record<string, any>[] {
  const stmt = db.prepare(sql);
  try {
    if (params.length > 0) stmt.bind(params);
    const results: Record<string, any>[] = [];
    while (stmt.step()) {
      results.push(stmt.getAsObject());
    }
    return results;
  } finally {
    stmt.free();
  }
}

function querySingle(db: Database, sql: string, params: any[] = []): Record<string, any> | null {
  const rows = queryRows(db, sql, params);
  return rows.length > 0 ? rows[0] : null;
}

function isPrivateOrLocalIp(host: string): boolean {
  const clean = host.replace(/^\[|\]$/g, '').toLowerCase();
  if (
    clean === 'localhost' ||
    clean === '0.0.0.0' ||
    clean === '::1' ||
    clean.endsWith('.localhost') ||
    clean.endsWith('.local') ||
    clean.endsWith('.internal')
  ) {
    return true;
  }
  const ipVersion = net.isIP(clean);
  if (ipVersion === 4) {
    const parts = clean.split('.').map(Number);
    if (parts[0] === 10 || parts[0] === 127 || parts[0] === 0) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    if (parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127) return true;
  } else if (ipVersion === 6) {
    if (clean === '::1' || clean.startsWith('fc') || clean.startsWith('fd') || clean.startsWith('fe80')) {
      return true;
    }
  }
  return false;
}

/**
 * Validates that a browser PushSubscription endpoint is a safe public HTTPS URL
 * (prevents SSRF against internal/loopback/metadata targets).
 */
export function isValidPushEndpoint(endpoint: unknown): endpoint is string {
  if (typeof endpoint !== 'string') return false;
  const trimmed = endpoint.trim();
  if (!trimmed || trimmed.length > 2048) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return false;
    if (!parsed.hostname || isPrivateOrLocalIp(parsed.hostname)) return false;
    return true;
  } catch {
    return false;
  }
}

/**
 * Returns the active VAPID key pair, prioritizing environment variables and
 * otherwise auto-generating & persisting a pair in SQLite settings.
 */
export function getOrInitVapidKeys(db: Database): {
  publicKey: string;
  privateKey: string;
  subject: string;
} {
  const envPublic = (process.env.VAPID_PUBLIC_KEY || '').trim();
  const envPrivate = (process.env.VAPID_PRIVATE_KEY || '').trim();
  const envSubject = (process.env.VAPID_SUBJECT || '').trim();

  const emailRow = querySingle(db, "SELECT value FROM settings WHERE key = 'treasurerEmail'");
  const treasurerEmail = String(emailRow?.value || '').trim();
  const fallbackSubject = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(treasurerEmail)
    ? `mailto:${treasurerEmail}`
    : 'mailto:admin@cadence.app';
  const subject = envSubject || fallbackSubject;

  if (envPublic && envPrivate) {
    return { publicKey: envPublic, privateKey: envPrivate, subject };
  }

  const pubRow = querySingle(db, "SELECT value FROM settings WHERE key = 'vapidPublicKey'");
  const privRow = querySingle(db, "SELECT value FROM settings WHERE key = 'vapidPrivateKey'");

  let publicKey = String(pubRow?.value || '').trim();
  let privateKey = String(privRow?.value || '').trim();

  if (!publicKey || !privateKey) {
    const generated = webpush.generateVAPIDKeys();
    publicKey = generated.publicKey;
    privateKey = generated.privateKey;
    db.run('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', ['vapidPublicKey', publicKey]);
    db.run('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', ['vapidPrivateKey', privateKey]);
    persistDb();
  }

  return { publicKey, privateKey, subject };
}

/**
 * Resolves all recipient identities matching the requested audience.
 */
export function resolveAudienceRecipients(
  db: Database,
  options: {
    audienceType: NotificationAudienceType;
    section?: string;
    userIds?: string[];
  }
): { recipients: RecipientIdentity[]; audienceLabel: string } {
  const allUsers = queryRows(
    db,
    "SELECT id, name, is_admin, admin_roles FROM users WHERE id != 'system_master_account'"
  );
  const allLogins = queryRows(
    db,
    `SELECT l.id, l.user_id, l.login_type, l.student_id, l.is_admin, l.admin_roles
     FROM account_logins l
     INNER JOIN users u ON u.id = l.user_id
     WHERE u.id != 'system_master_account'`
  );
  const allStudents = queryRows(
    db,
    `SELECT id, user_id, section, is_inactive FROM students`
  );

  const map = new Map<string, RecipientIdentity>();
  const add = (r: RecipientIdentity) => {
    const key = `${r.userId}::${r.loginId}`;
    if (!map.has(key)) map.set(key, r);
  };

  let audienceLabel = 'All Members';

  if (options.audienceType === 'all') {
    audienceLabel = 'All Members';
    for (const u of allUsers) {
      add({ userId: String(u.id), loginId: '', loginType: 'primary' });
    }
    for (const l of allLogins) {
      const lType = l.login_type === 'student' ? 'student' : 'parent';
      add({ userId: String(l.user_id), loginId: String(l.id), loginType: lType });
    }
  } else if (options.audienceType === 'parents') {
    audienceLabel = 'Parents & Guardians';
    for (const u of allUsers) {
      add({ userId: String(u.id), loginId: '', loginType: 'primary' });
    }
    for (const l of allLogins) {
      if (l.login_type === 'parent') {
        add({ userId: String(l.user_id), loginId: String(l.id), loginType: 'parent' });
      }
    }
  } else if (options.audienceType === 'students') {
    audienceLabel = 'Students';
    for (const l of allLogins) {
      if (l.login_type === 'student') {
        add({ userId: String(l.user_id), loginId: String(l.id), loginType: 'student' });
      }
    }
  } else if (options.audienceType === 'admins') {
    audienceLabel = 'Administrators';
    for (const u of allUsers) {
      if (normalizeAdminRoles(u.admin_roles, u.is_admin).length > 0) {
        add({ userId: String(u.id), loginId: '', loginType: 'primary' });
      }
    }
    for (const l of allLogins) {
      if (l.login_type === 'parent' && normalizeAdminRoles(l.admin_roles, l.is_admin).length > 0) {
        add({ userId: String(l.user_id), loginId: String(l.id), loginType: 'parent' });
      }
    }
  } else if (options.audienceType === 'section') {
    const targetSection = (options.section || '').trim();
    const targetLower = targetSection.toLowerCase();
    audienceLabel = targetSection ? `Section: ${targetSection}` : 'Selected Section';
    const matchingUserIds = new Set<string>();
    const matchingStudentIds = new Set<string>();
    for (const s of allStudents) {
      if (s.is_inactive) continue;
      if (String(s.section || '').trim().toLowerCase() === targetLower) {
        matchingUserIds.add(String(s.user_id));
        matchingStudentIds.add(String(s.id));
      }
    }
    for (const uid of matchingUserIds) {
      add({ userId: uid, loginId: '', loginType: 'primary' });
    }
    for (const l of allLogins) {
      if (l.login_type === 'parent' && matchingUserIds.has(String(l.user_id))) {
        add({ userId: String(l.user_id), loginId: String(l.id), loginType: 'parent' });
      } else if (l.login_type === 'student' && matchingStudentIds.has(String(l.student_id || ''))) {
        add({ userId: String(l.user_id), loginId: String(l.id), loginType: 'student' });
      }
    }
  } else if (options.audienceType === 'users') {
    const requested = new Set(
      (options.userIds || [])
        .map(id => String(id).trim())
        .filter(id => id && id !== 'system_master_account')
    );
    const validUsers = allUsers.filter(u => requested.has(String(u.id)));
    audienceLabel =
      validUsers.length === 1
        ? String(validUsers[0].name)
        : `${validUsers.length} Selected Account${validUsers.length === 1 ? '' : 's'}`;
    for (const u of validUsers) {
      add({ userId: String(u.id), loginId: '', loginType: 'primary' });
    }
    for (const l of allLogins) {
      if (requested.has(String(l.user_id))) {
        const lType = l.login_type === 'student' ? 'student' : 'parent';
        add({ userId: String(l.user_id), loginId: String(l.id), loginType: lType });
      }
    }
  }

  return { recipients: Array.from(map.values()), audienceLabel };
}

/**
 * Sends Web Push payloads to a set of browser push subscriptions and removes
 * expired/unsubscribed endpoints (404/410) automatically.
 */
export async function sendWebPushToSubscriptions(
  db: Database,
  subscriptions: StoredPushSubscription[],
  payload: {
    notificationId: string;
    title: string;
    body: string;
    category: string;
    priority: string;
    actionView?: string | null;
    actionEntityId?: string | null;
    orgTitle: string;
    iconUrl: string;
    createdAt: string;
  }
): Promise<{ attempted: number; delivered: number; pruned: number }> {
  if (subscriptions.length === 0) {
    return { attempted: 0, delivered: 0, pruned: 0 };
  }

  const { publicKey, privateKey, subject } = getOrInitVapidKeys(db);
  webpush.setVapidDetails(subject, publicKey, privateKey);

  const payloadString = JSON.stringify({
    id: payload.notificationId,
    title: payload.title,
    body: payload.body,
    category: payload.category,
    priority: payload.priority,
    actionView: payload.actionView || 'notifications',
    actionEntityId: payload.actionEntityId || null,
    orgTitle: payload.orgTitle,
    icon: payload.iconUrl,
    badge: '/notification-badge.png',
    createdAt: payload.createdAt,
  });

  let delivered = 0;
  let pruned = 0;
  const expiredIds: string[] = [];

  await Promise.all(
    subscriptions.map(async sub => {
      try {
        await webpush.sendNotification(
          {
            endpoint: sub.endpoint,
            keys: {
              p256dh: sub.p256dh,
              auth: sub.auth,
            },
          },
          payloadString,
          { TTL: 60 * 60 * 24 } // 24 hours
        );
        delivered++;
      } catch (err: any) {
        const statusCode = err?.statusCode;
        if (statusCode === 404 || statusCode === 410) {
          expiredIds.push(sub.id);
        } else {
          console.warn(`Web push delivery error (status ${statusCode || 'unknown'}):`, err?.message || err);
        }
      }
    })
  );

  if (expiredIds.length > 0) {
    for (const subId of expiredIds) {
      db.run('DELETE FROM push_subscriptions WHERE id = ?', [subId]);
      pruned++;
    }
    persistDb();
  }

  return {
    attempted: subscriptions.length,
    delivered,
    pruned,
  };
}

/**
 * Persists a notification + per-recipient inbox rows, then dispatches Web Push
 * notifications to all subscribed devices belonging to those recipients.
 */
export async function dispatchNotification(
  db: Database,
  params: {
    title: string;
    body: string;
    category: NotificationCategory;
    priority: NotificationPriority;
    actionView?: string | null;
    actionEntityId?: string | null;
    audienceType: NotificationAudienceType;
    audienceLabel: string;
    recipients: RecipientIdentity[];
    senderUserId?: string | null;
    senderName: string;
  }
): Promise<{
  id: string;
  recipientCount: number;
  pushAttempted: number;
  pushDelivered: number;
  createdAt: string;
}> {
  const id = `notif_${crypto.randomBytes(8).toString('hex')}`;
  const now = new Date().toISOString();

  db.run('BEGIN TRANSACTION;');
  try {
    db.run(
      `INSERT INTO notifications (
        id, title, body, category, priority, action_view, action_entity_id,
        audience_type, audience_label, sender_user_id, sender_name,
        push_attempted, push_delivered, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?)`,
      [
        id,
        params.title,
        params.body,
        params.category,
        params.priority,
        params.actionView || null,
        params.actionEntityId || null,
        params.audienceType,
        params.audienceLabel,
        params.senderUserId || null,
        params.senderName,
        now,
      ]
    );

    for (const rec of params.recipients) {
      const recId = `nrec_${crypto.randomBytes(8).toString('hex')}`;
      db.run(
        `INSERT OR IGNORE INTO notification_recipients (
          id, notification_id, user_id, login_id, login_type,
          is_read, read_at, is_deleted, created_at
        ) VALUES (?, ?, ?, ?, ?, 0, NULL, 0, ?)`,
        [recId, id, rec.userId, rec.loginId, rec.loginType, now]
      );
    }

    db.run('COMMIT;');
    persistDb();
  } catch (err) {
    db.run('ROLLBACK;');
    throw err;
  }

  // Gather matching browser push subscriptions
  const recipientKeySet = new Set(params.recipients.map(r => `${r.userId}::${r.loginId}`));
  const allSubs = queryRows(
    db,
    'SELECT id, user_id, login_id, login_type, endpoint, p256dh, auth FROM push_subscriptions'
  );
  const matchingSubs: StoredPushSubscription[] = [];
  for (const row of allSubs) {
    const key = `${String(row.user_id)}::${String(row.login_id || '')}`;
    if (recipientKeySet.has(key)) {
      matchingSubs.push({
        id: String(row.id),
        userId: String(row.user_id),
        loginId: String(row.login_id || ''),
        loginType: String(row.login_type || 'primary'),
        endpoint: String(row.endpoint),
        p256dh: String(row.p256dh),
        auth: String(row.auth),
      });
    }
  }

  const titleRow = querySingle(db, "SELECT value FROM settings WHERE key = 'title'");
  const logoRow = querySingle(db, "SELECT value FROM settings WHERE key = 'logo'");
  const orgTitle = String(titleRow?.value || 'Cadence').trim() || 'Cadence';
  const rawLogo = String(logoRow?.value || '').trim();
  const isRasterCustomLogo =
    rawLogo.startsWith('/api/logo/') && !/\.svg(\?|#|$)/i.test(rawLogo);
  const iconUrl = isRasterCustomLogo ? rawLogo : '/notification-icon.png';

  const pushResult = await sendWebPushToSubscriptions(db, matchingSubs, {
    notificationId: id,
    title: params.title,
    body: params.body,
    category: params.category,
    priority: params.priority,
    actionView: params.actionView,
    actionEntityId: params.actionEntityId,
    orgTitle,
    iconUrl,
    createdAt: now,
  });

  if (pushResult.attempted > 0 || pushResult.delivered > 0) {
    db.run(
      'UPDATE notifications SET push_attempted = ?, push_delivered = ? WHERE id = ?',
      [pushResult.attempted, pushResult.delivered, id]
    );
    persistDb();
  }

  return {
    id,
    recipientCount: params.recipients.length,
    pushAttempted: pushResult.attempted,
    pushDelivered: pushResult.delivered,
    createdAt: now,
  };
}
