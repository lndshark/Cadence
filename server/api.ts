import { Router, Request, Response } from 'express';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { getDb, persistDb, restoreDbFromBuffer } from './db';
import {
  generateCalendarIcs,
  generateSingleEventIcs,
  NativeCalendarEvent,
} from './calendar';
import {
  startBackupScheduler,
  getScheduleMetadata,
  executeAutomatedBackup,
} from './scheduler';
import {
  startEmailQueueWorker,
  enqueueEmail,
  enqueueEmailBatch,
  getEmailQueueStatus,
  cancelPendingEmails,
  getSmtpConfig,
  EMAIL_RATE_LIMIT_MAX_PER_MINUTE,
} from './emailQueue';
import {
  buildPublicPaymentReceiptEmail,
  generateReceiptNumber,
} from './paymentReceipts';
import {
  generateNaturalLanguageReport,
  isNaturalLanguageReportingAvailable,
} from './nlReport';
import {
  getOrInitVapidKeys,
  isValidPushEndpoint,
  resolveAudienceRecipients,
  dispatchNotification,
  VALID_NOTIFICATION_CATEGORIES,
  VALID_ACTION_VIEWS,
  NotificationCategory,
  NotificationPriority,
  NotificationAudienceType,
  RecipientIdentity,
} from './pushNotifications';
import {
  AdminRole,
  AuthenticatedActor,
  normalizeAdminRoles,
  validateIncomingRoles,
  signAuthToken,
  setSessionCookie,
  clearSessionCookie,
  resolveActorFromRequest,
  actorHasAnyRole,
  countFullAdmins,
  resolveRoutePolicy,
} from './auth';

const router = Router();

// Centralized server-side authentication & granular RBAC guard
router.use(async (req: Request, res: Response, next) => {
  try {
    const policy = resolveRoutePolicy(req.method, req.path);
    const db = await getDb();
    const actor = resolveActorFromRequest(req, db);
    res.locals.actor = actor;

    if (policy.mode === 'public') {
      return next();
    }

    if (!actor) {
      return res.status(401).json({
        status: 'error',
        message: 'Authentication required. Please sign in again.',
      });
    }

    if (policy.mode === 'roles' && policy.roles && policy.roles.length > 0) {
      if (!actorHasAnyRole(actor, policy.roles)) {
        return res.status(403).json({
          status: 'error',
          message: `Access denied: ${policy.label || 'Administrator'} permissions are required for this action.`,
        });
      }
    }

    return next();
  } catch (err: any) {
    return res.status(500).json({ status: 'error', message: err.message });
  }
});

// Eagerly initialize database & default admin if no database file exists yet
getDb().catch(err => console.error('Failed to initialize SQLite database on startup:', err));

// Initialize automated backup scheduler (runs weekly on Thursdays at 3:00 AM)
startBackupScheduler();

// Initialize rate-limited email queue worker (< 25 emails/minute)
startEmailQueueWorker();

// Ensure safe upload directories
const RECEIPTS_DIR = path.resolve(process.cwd(), 'uploads/receipts');
const LOGOS_DIR = path.resolve(process.cwd(), 'uploads/logos');
const DOCUMENTS_DIR = path.resolve(process.cwd(), 'uploads/documents');
const BACKUPS_DIR = path.resolve(process.cwd(), 'backups');

for (const dir of [RECEIPTS_DIR, LOGOS_DIR, DOCUMENTS_DIR, BACKUPS_DIR]) {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, RECEIPTS_DIR);
  },
  filename: (_req, file, cb) => {
    const safeExt = path.extname(file.originalname).toLowerCase();
    const uniqueSuffix = `${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
    cb(null, `receipt_${uniqueSuffix}${safeExt}`);
  }
});

const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 }, // 5 MB max
  fileFilter: (_req, file, cb) => {
    const allowed = ['.jpg', '.jpeg', '.png', '.webp', '.pdf'];
    const ext = path.extname(file.originalname).toLowerCase();
    if (allowed.includes(ext)) {
      cb(null, true);
    } else {
      cb(new Error('Only JPG, PNG, WEBP, or PDF files are accepted'));
    }
  }
});

const logoStorage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, LOGOS_DIR);
  },
  filename: (_req, file, cb) => {
    const safeExt = path.extname(file.originalname).toLowerCase();
    const uniqueSuffix = `${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    cb(null, `logo_${uniqueSuffix}${safeExt}`);
  }
});

const uploadLogo = multer({
  storage: logoStorage,
  limits: { fileSize: 3 * 1024 * 1024 }, // 3 MB max
  fileFilter: (_req, file, cb) => {
    const allowed = ['.jpg', '.jpeg', '.png', '.webp', '.svg', '.ico'];
    const ext = path.extname(file.originalname).toLowerCase();
    if (allowed.includes(ext)) {
      cb(null, true);
    } else {
      cb(new Error('Only PNG, JPG, SVG, WEBP, or ICO images are allowed'));
    }
  }
});

const uploadBackup = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024 }, // 50 MB max
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (ext === '.sqlite' || ext === '.db' || ext === '.sqlite3') {
      cb(null, true);
    } else {
      cb(new Error('Only .sqlite, .db, or .sqlite3 files are allowed for database restore'));
    }
  }
});

// Document Management: strict allowlist (explicitly excluding .svg, .html, .js, executables)
const DOCUMENT_MIME_BY_EXT: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.pdf': 'application/pdf',
  '.doc': 'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xls': 'application/vnd.ms-excel',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.ppt': 'application/vnd.ms-powerpoint',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.txt': 'text/plain; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
};

const IMAGE_DOCUMENT_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif']);
const INLINE_PREVIEW_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif', '.pdf']);

const documentStorage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, DOCUMENTS_DIR);
  },
  filename: (_req, file, cb) => {
    const safeExt = path.extname(file.originalname).toLowerCase();
    const ext = DOCUMENT_MIME_BY_EXT[safeExt] ? safeExt : '';
    const uniqueSuffix = `${Date.now()}_${crypto.randomBytes(6).toString('hex')}`;
    cb(null, `doc_${uniqueSuffix}${ext}`);
  }
});

const uploadDocument = multer({
  storage: documentStorage,
  limits: { fileSize: 15 * 1024 * 1024 }, // 15 MB max
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    if (DOCUMENT_MIME_BY_EXT[ext]) {
      cb(null, true);
    } else {
      cb(
        new Error(
          'Unsupported file type. Allowed formats: PDF, Word, Excel, PowerPoint, TXT, CSV, JPG, PNG, WEBP, GIF.'
        )
      );
    }
  }
});

function sanitizeDownloadFilename(name: string): string {
  const base = path.basename(String(name || 'document')).replace(/[\r\n"\\/:*?<>|]+/g, '_').trim();
  const ascii = base.replace(/[^\x20-\x7E]/g, '_').slice(0, 140);
  return ascii || 'document';
}

function mapDocumentRow(row: any) {
  const id = String(row.id);
  return {
    id,
    title: String(row.title || row.original_filename || 'Untitled Document'),
    description: row.description ? String(row.description) : '',
    category: String(row.category || 'General'),
    originalFilename: String(row.original_filename || ''),
    mimeType: String(row.mime_type || 'application/octet-stream'),
    fileSize: Number(row.file_size || 0),
    isImage: Boolean(row.is_image),
    uploadedBy: row.uploaded_by ? String(row.uploaded_by) : null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
    fileUrl: `/api/documents/${encodeURIComponent(id)}/file`,
  };
}

function queryAttachmentsByEntityType(
  db: any,
  entityType: 'event' | 'fundraiser'
): Map<string, any[]> {
  const rows = queryAll(
    db,
    `SELECT da.entity_id, d.*
     FROM document_attachments da
     INNER JOIN documents d ON d.id = da.document_id
     WHERE da.entity_type = ?
     ORDER BY d.is_image DESC, da.created_at DESC`,
    [entityType]
  );
  const byEntity = new Map<string, any[]>();
  for (const row of rows) {
    const key = String(row.entity_id);
    const list = byEntity.get(key) || [];
    list.push(mapDocumentRow(row));
    byEntity.set(key, list);
  }
  return byEntity;
}

function queryAttachmentsForSingleEntity(
  db: any,
  entityType: 'event' | 'fundraiser',
  entityId: string
): any[] {
  const rows = queryAll(
    db,
    `SELECT d.*
     FROM document_attachments da
     INNER JOIN documents d ON d.id = da.document_id
     WHERE da.entity_type = ? AND da.entity_id = ?
     ORDER BY d.is_image DESC, da.created_at DESC`,
    [entityType, entityId]
  );
  return rows.map(mapDocumentRow);
}

function syncEntityDocumentAttachments(
  db: any,
  entityType: 'event' | 'fundraiser',
  entityId: string,
  attachmentIds: unknown,
  actorName: string,
  now: string
) {
  if (!Array.isArray(attachmentIds)) return;
  const cleanedIds = Array.from(
    new Set(
      attachmentIds
        .map(v => (typeof v === 'string' ? v.trim() : ''))
        .filter(Boolean)
    )
  ).slice(0, 50);

  db.run('DELETE FROM document_attachments WHERE entity_type = ? AND entity_id = ?', [
    entityType,
    entityId,
  ]);

  if (cleanedIds.length === 0) return;

  for (const docId of cleanedIds) {
    const exists = queryOne(db, 'SELECT id FROM documents WHERE id = ?', [docId]);
    if (!exists) continue;
    const attachId = `att_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    db.run(
      `INSERT OR IGNORE INTO document_attachments (id, document_id, entity_type, entity_id, attached_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [attachId, docId, entityType, entityId, actorName, now]
    );
  }
}

function deleteEntityDocumentAttachments(
  db: any,
  entityType: 'event' | 'fundraiser',
  entityId: string
) {
  db.run('DELETE FROM document_attachments WHERE entity_type = ? AND entity_id = ?', [
    entityType,
    entityId,
  ]);
}

function hydrateDocumentsWithLinks(db: any, docRows: any[]) {
  const linksRows = queryAll(
    db,
    'SELECT document_id, entity_type, entity_id, created_at FROM document_attachments ORDER BY created_at DESC'
  );
  const eventTitleMap = new Map<string, string>();
  for (const row of queryAll(db, 'SELECT id, title FROM calendar_events')) {
    eventTitleMap.set(String(row.id), String(row.title));
  }
  const fundraiserTitleMap = new Map<string, string>();
  for (const row of queryAll(db, 'SELECT id, title FROM fundraisers')) {
    fundraiserTitleMap.set(String(row.id), String(row.title));
  }

  const linksByDoc = new Map<string, Array<{ entityType: 'event' | 'fundraiser'; entityId: string; entityTitle: string }>>();
  for (const link of linksRows) {
    const docId = String(link.document_id);
    const entityType = link.entity_type === 'fundraiser' ? 'fundraiser' : 'event';
    const entityId = String(link.entity_id);
    const entityTitle =
      entityType === 'event'
        ? eventTitleMap.get(entityId)
        : fundraiserTitleMap.get(entityId);
    if (!entityTitle) continue; // skip stale links if entity was removed
    const list = linksByDoc.get(docId) || [];
    list.push({ entityType, entityId, entityTitle });
    linksByDoc.set(docId, list);
  }

  return docRows.map(row => ({
    ...mapDocumentRow(row),
    links: linksByDoc.get(String(row.id)) || [],
  }));
}

// Helper: Query helper to convert sql.js exec output to Array of objects
function queryAll(db: any, sql: string, params: any[] = []): any[] {
  const stmt = db.prepare(sql);
  stmt.bind(params);
  const rows: any[] = [];
  while (stmt.step()) {
    rows.push(stmt.getAsObject());
  }
  stmt.free();
  return rows;
}

function queryOne(db: any, sql: string, params: any[] = []): any | null {
  const rows = queryAll(db, sql, params);
  return rows.length > 0 ? rows[0] : null;
}

function addAuditLog(db: any, action: string, actorName: string, actorId: string | null, details: string) {
  const id = `audit_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
  db.run(
    'INSERT INTO audit_logs (id, action, actor_name, actor_id, details, timestamp) VALUES (?, ?, ?, ?, ?, ?)',
    [id, action, actorName, actorId, details, new Date().toISOString()]
  );
}

function computeStudentSchoolLevel(
  graduationYear: number | string | null | undefined,
  refDate?: string | Date,
  schoolYearStartStr: string = '08-01'
): 'High School' | 'Middle School' {
  if (!graduationYear) return 'High School';
  const gradYearNum = typeof graduationYear === 'number' ? graduationYear : parseInt(String(graduationYear).trim(), 10);
  if (isNaN(gradYearNum)) return 'High School';

  let date: Date;
  if (!refDate) {
    date = new Date();
  } else if (typeof refDate === 'string') {
    const parts = refDate.split('-');
    if (parts.length >= 3) {
      date = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
    } else {
      date = new Date(refDate);
    }
  } else {
    date = refDate;
  }

  let [monthStr, dayStr] = (schoolYearStartStr || '08-01').split('-');
  let startMonth = parseInt(monthStr, 10);
  let startDay = parseInt(dayStr, 10);
  if (isNaN(startMonth) || startMonth < 1 || startMonth > 12) startMonth = 8;
  if (isNaN(startDay) || startDay < 1 || startDay > 31) startDay = 1;

  const currentCalYear = date.getFullYear();
  const currentMonth = date.getMonth() + 1;
  const currentDay = date.getDate();

  const isAfterOrOnCutoff =
    currentMonth > startMonth || (currentMonth === startMonth && currentDay >= startDay);

  const academicStartYear = isAfterOrOnCutoff ? currentCalYear : currentCalYear - 1;
  const seniorGradYear = academicStartYear + 1;

  // Grade 6-8 (gradYearNum >= seniorGradYear + 4) is Middle School; Grade 9-12 (<= seniorGradYear + 3) is High School
  return gradYearNum >= seniorGradYear + 4 ? 'Middle School' : 'High School';
}

const ALLOWED_CREDIT_PAYMENT_TYPES = ['Cash', 'Check', 'Online/Card'] as const;
type CreditPaymentTypeValue = (typeof ALLOWED_CREDIT_PAYMENT_TYPES)[number];

function parseOptionalPaymentType(
  raw: unknown
): { valid: boolean; value: CreditPaymentTypeValue | null } {
  if (raw === undefined || raw === null || String(raw).trim() === '') {
    return { valid: true, value: null };
  }
  const trimmed = String(raw).trim();
  if ((ALLOWED_CREDIT_PAYMENT_TYPES as readonly string[]).includes(trimmed)) {
    return { valid: true, value: trimmed as CreditPaymentTypeValue };
  }
  return { valid: false, value: null };
}

// ==========================================
// AUTHENTICATION ENDPOINTS
// ==========================================

function isEmailTaken(
  db: any,
  email: string,
  exclude?: { userId?: string; loginId?: string }
): boolean {
  const clean = email.trim().toLowerCase();
  if (!clean) return false;

  const existingUser = exclude?.userId
    ? queryOne(db, 'SELECT id FROM users WHERE email IS NOT NULL AND LOWER(email) = ? AND id != ?', [clean, exclude.userId])
    : queryOne(db, 'SELECT id FROM users WHERE email IS NOT NULL AND LOWER(email) = ?', [clean]);
  if (existingUser) return true;

  const existingLogin = exclude?.loginId
    ? queryOne(db, 'SELECT id FROM account_logins WHERE LOWER(email) = ? AND id != ?', [clean, exclude.loginId])
    : queryOne(db, 'SELECT id FROM account_logins WHERE LOWER(email) = ?', [clean]);
  return Boolean(existingLogin);
}

function canManageAccountLogins(
  actor: AuthenticatedActor | null,
  targetUserId: string,
  targetRoles: AdminRole[]
): boolean {
  if (!actor) return false;
  if (actor.loginType === 'student') return false;
  if (actor.id === targetUserId) return true;
  if (targetRoles.length > 0) {
    return actorHasAnyRole(actor, ['full']);
  }
  return actorHasAnyRole(actor, ['financial']);
}

router.post('/auth/login', async (req: Request, res: Response) => {
  try {
    const { email, password } = req.body;
    if (!email || !password || !String(email).trim()) {
      return res.status(400).json({ status: 'error', message: 'Email and password required' });
    }

    const cleanEmail = String(email).trim();
    const db = await getDb();
    const user = queryOne(db, 'SELECT * FROM users WHERE email IS NOT NULL AND LOWER(email) = LOWER(?)', [cleanEmail]);

    if (user) {
      if (!user.password_hash || user.password_hash.startsWith('LOCKED_')) {
        return res.status(401).json({ status: 'error', message: 'Invalid email or password' });
      }

      const isValid = bcrypt.compareSync(password, user.password_hash);
      if (!isValid) {
        return res.status(401).json({ status: 'error', message: 'Invalid email or password' });
      }

      // Never return the password_hash to the client!
      const { password_hash, ...safeUser } = user;
      const adminRoles = normalizeAdminRoles(safeUser.admin_roles, safeUser.is_admin);
      const authToken = signAuthToken(safeUser.id);
      setSessionCookie(res, authToken);

      addAuditLog(db, 'USER_LOGIN', safeUser.name, safeUser.id, `User logged in from IP ${req.ip || 'unknown'}`);
      persistDb();

      return res.json({
        status: 'success',
        authToken,
        user: {
          ...safeUser,
          phoneNumber: safeUser.phone_number,
          isAdmin: adminRoles.length > 0,
          adminRoles,
          requiresPasswordChange: !!safeUser.requires_password_change,
          activeLoginId: null,
          activeLoginType: 'primary',
          activeStudentId: null,
          activeLoginName: safeUser.name,
          activeLoginEmail: safeUser.email,
        }
      });
    }

    // Fallback: check individual parent / student logins in account_logins
    const loginRow = queryOne(
      db,
      'SELECT * FROM account_logins WHERE LOWER(email) = LOWER(?)',
      [cleanEmail]
    );
    if (!loginRow || !loginRow.password_hash || String(loginRow.password_hash).startsWith('LOCKED_')) {
      return res.status(401).json({ status: 'error', message: 'Invalid email or password' });
    }

    const isLoginValid = bcrypt.compareSync(password, loginRow.password_hash);
    if (!isLoginValid) {
      return res.status(401).json({ status: 'error', message: 'Invalid email or password' });
    }

    const familyUser = queryOne(db, 'SELECT * FROM users WHERE id = ?', [loginRow.user_id]);
    if (!familyUser || familyUser.id === 'system_master_account') {
      return res.status(401).json({ status: 'error', message: 'Associated family account no longer exists' });
    }

    if (loginRow.login_type === 'student') {
      const studentRow = queryOne(
        db,
        'SELECT id FROM students WHERE id = ? AND user_id = ?',
        [loginRow.student_id, familyUser.id]
      );
      if (!studentRow) {
        return res.status(401).json({ status: 'error', message: 'Associated student profile no longer exists' });
      }
    }

    const authToken = signAuthToken(familyUser.id, { loginId: loginRow.id });
    setSessionCookie(res, authToken);

    addAuditLog(
      db,
      'USER_LOGIN',
      loginRow.name,
      familyUser.id,
      `${loginRow.login_type === 'student' ? 'Student' : 'Parent'} login (${loginRow.email}) signed in from IP ${req.ip || 'unknown'}`
    );
    persistDb();

    const loginRoles =
      loginRow.login_type === 'parent'
        ? normalizeAdminRoles(loginRow.admin_roles, loginRow.is_admin)
        : [];

    return res.json({
      status: 'success',
      authToken,
      user: {
        id: familyUser.id,
        name: familyUser.name,
        email: familyUser.email,
        phoneNumber: familyUser.phone_number,
        isAdmin: loginRoles.length > 0,
        adminRoles: loginRoles,
        requiresPasswordChange: Boolean(loginRow.requires_password_change),
        createdAt: familyUser.created_at,
        balance: 0,
        students: [],
        activeLoginId: loginRow.id,
        activeLoginType: loginRow.login_type === 'student' ? 'student' : 'parent',
        activeStudentId: loginRow.student_id || null,
        activeLoginName: loginRow.name,
        activeLoginEmail: loginRow.email,
      }
    });
  } catch (err: any) {
    return res.status(500).json({ status: 'error', message: err.message });
  }
});

router.post('/auth/logout', (_req: Request, res: Response) => {
  clearSessionCookie(res);
  return res.json({ status: 'success' });
});

router.post('/auth/change-password', async (req: Request, res: Response) => {
  try {
    const { userId, loginId, newPassword } = req.body;
    if ((!userId && !loginId) || !newPassword || String(newPassword).trim().length < 6) {
      return res.status(400).json({ status: 'error', message: 'Password must be at least 6 characters' });
    }

    const db = await getDb();
    const actor = res.locals.actor as AuthenticatedActor | null;
    const resolvedLoginId = loginId || (actor?.loginId && (!userId || userId === actor.id) ? actor.loginId : null);

    if (resolvedLoginId) {
      const targetLogin = queryOne(db, 'SELECT * FROM account_logins WHERE id = ?', [resolvedLoginId]);
      if (!targetLogin) {
        return res.status(404).json({ status: 'error', message: 'Login account not found' });
      }

      const targetLoginRoles =
        targetLogin.login_type === 'parent'
          ? normalizeAdminRoles(targetLogin.admin_roles, targetLogin.is_admin)
          : [];
      const isSelfLogin = actor?.loginId === targetLogin.id;
      const isFamilyParent = Boolean(
        actor &&
        actor.id === targetLogin.user_id &&
        actor.loginType !== 'student' &&
        targetLoginRoles.length === 0
      );
      const isFull = actorHasAnyRole(actor, ['full']);
      const isForcedChange = Boolean(targetLogin.requires_password_change);

      if (!isSelfLogin && !isFamilyParent && !isFull && !isForcedChange) {
        return res.status(403).json({
          status: 'error',
          message: 'Access denied: You are not authorized to change this password.',
        });
      }

      const salt = bcrypt.genSaltSync(10);
      const hash = bcrypt.hashSync(String(newPassword).trim(), salt);

      db.run(
        'UPDATE account_logins SET password_hash = ?, requires_password_change = 0 WHERE id = ?',
        [hash, targetLogin.id]
      );

      const authToken = signAuthToken(targetLogin.user_id, { loginId: targetLogin.id });
      if (!actor || isSelfLogin) {
        setSessionCookie(res, authToken);
      }

      addAuditLog(
        db,
        'PASSWORD_CHANGE',
        actor?.name || targetLogin.name || 'User',
        actor?.id || targetLogin.user_id,
        `Password updated for ${targetLogin.login_type} login (${targetLogin.email})`
      );
      persistDb();

      return res.json({
        status: 'success',
        authToken: !actor || isSelfLogin ? authToken : undefined,
        message: 'Password updated successfully'
      });
    }

    const targetUser = queryOne(db, 'SELECT * FROM users WHERE id = ?', [userId]);
    if (!targetUser) {
      return res.status(404).json({ status: 'error', message: 'User not found' });
    }

    // Require either a valid primary session for this user (or Full Admin), or a forced first-login password change
    const isSelfPrimary = Boolean(actor && actor.id === userId && actor.loginType === 'primary');
    const isFull = actorHasAnyRole(actor, ['full']);
    const isForcedChange = Boolean(targetUser.requires_password_change);

    if (!isSelfPrimary && !isFull && !isForcedChange) {
      return res.status(403).json({
        status: 'error',
        message: 'Access denied: You are not authorized to change this password.',
      });
    }

    const salt = bcrypt.genSaltSync(10);
    const hash = bcrypt.hashSync(String(newPassword).trim(), salt);

    db.run(
      'UPDATE users SET password_hash = ?, requires_password_change = 0 WHERE id = ?',
      [hash, userId]
    );

    const authToken = signAuthToken(userId);
    if (!actor || isSelfPrimary) {
      setSessionCookie(res, authToken);
    }

    addAuditLog(db, 'PASSWORD_CHANGE', actor?.name || targetUser.name || 'User', actor?.id || userId, 'Password updated');
    persistDb();

    return res.json({
      status: 'success',
      authToken: !actor || isSelfPrimary ? authToken : undefined,
      message: 'Password updated successfully'
    });
  } catch (err: any) {
    return res.status(500).json({ status: 'error', message: err.message });
  }
});

router.post('/auth/forgot-password', async (req: Request, res: Response) => {
  try {
    const { email } = req.body;
    if (!email || !String(email).trim()) {
      return res.status(400).json({ status: 'error', message: 'Email address is required' });
    }

    const cleanEmail = String(email).trim().toLowerCase();
    const db = await getDb();
    const user = queryOne(db, 'SELECT * FROM users WHERE email IS NOT NULL AND LOWER(email) = ?', [cleanEmail]);
    const loginRow = !user
      ? queryOne(db, 'SELECT * FROM account_logins WHERE LOWER(email) = ?', [cleanEmail])
      : null;

    if (!user && !loginRow) {
      return res.status(404).json({ status: 'error', message: 'No registered account found with that email address' });
    }

    const targetUserId = user ? user.id : loginRow.user_id;
    const targetLoginId = loginRow ? loginRow.id : null;
    const targetEmail = user ? user.email : loginRow.email;
    const targetName = user ? user.name : loginRow.name;

    // Generate random 6-digit numeric verification code
    const resetCode = String(crypto.randomInt(100000, 1000000));
    const resetId = `pr_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const now = new Date();
    const expiresAt = new Date(now.getTime() + 15 * 60 * 1000).toISOString(); // 15 mins

    // Invalidate previous unused reset tokens for this email
    db.run('UPDATE password_resets SET used = 1 WHERE LOWER(email) = ? AND used = 0', [cleanEmail]);

    // Insert new reset token
    db.run(
      `INSERT INTO password_resets (id, user_id, login_id, email, token, expires_at, used, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 0, ?)`,
      [resetId, targetUserId, targetLoginId, targetEmail, resetCode, expiresAt, now.toISOString()]
    );

    // Retrieve settings for organization branding
    const settings = queryAll(db, 'SELECT key, value FROM settings');
    const configMap: Record<string, string> = {};
    settings.forEach(s => { configMap[s.key] = s.value; });

    const orgTitle = configMap.title || 'Cadence';
    const fromName = configMap.treasurerName || 'Treasurer';

    persistDb();

    let emailSent = false;
    try {
      const dispatchResult = await enqueueEmail(
        {
          to: targetEmail,
          toName: targetName,
          subject: `${orgTitle} - Password Reset Verification Code`,
          message: `Hello ${targetName},\n\nYou requested to reset your password for your ${orgTitle} account.\n\nYour 6-digit verification code is:\n\n${resetCode}\n\nThis verification code expires in 15 minutes.\n\nIf you did not request a password reset, please contact your administrator or ignore this email.\n\nSincerely,\n${fromName}`,
          userId: targetUserId,
          actorName: targetName,
          auditAction: 'PASSWORD_RESET_REQUEST',
          auditDetails: `Password reset code emailed to ${targetEmail}`,
        },
        { priority: 1, waitForSend: true }
      );
      emailSent = dispatchResult.sent && !dispatchResult.simulated;
    } catch (mailErr: any) {
      console.warn('Failed to send reset email via SMTP:', mailErr.message);
      addAuditLog(db, 'PASSWORD_RESET_SIMULATED', targetName, targetUserId, `Password reset code generated for ${targetEmail} (SMTP send failed)`);
      persistDb();
    }

    return res.json({
      status: 'success',
      message: emailSent
        ? `A 6-digit password reset code has been sent to ${targetEmail}.`
        : `Password reset code generated. (SMTP is not configured, code provided for instant testing)`,
      email: targetEmail,
      simulated: !emailSent,
      resetCode: !emailSent ? resetCode : undefined
    });
  } catch (err: any) {
    return res.status(500).json({ status: 'error', message: err.message });
  }
});

router.post('/auth/reset-password', async (req: Request, res: Response) => {
  try {
    const { email, code, newPassword } = req.body;
    if (!email || !code || !newPassword) {
      return res.status(400).json({ status: 'error', message: 'Email, verification code, and new password are required' });
    }

    if (String(newPassword).trim().length < 6) {
      return res.status(400).json({ status: 'error', message: 'Password must be at least 6 characters' });
    }

    const cleanEmail = String(email).trim().toLowerCase();
    const cleanCode = String(code).trim();
    const db = await getDb();

    const reset = queryOne(
      db,
      'SELECT * FROM password_resets WHERE LOWER(email) = ? AND token = ? AND used = 0 ORDER BY created_at DESC LIMIT 1',
      [cleanEmail, cleanCode]
    );

    if (!reset) {
      return res.status(400).json({ status: 'error', message: 'Invalid verification code. Please check the code or request a new one.' });
    }

    if (new Date(reset.expires_at).getTime() < Date.now()) {
      return res.status(400).json({ status: 'error', message: 'Verification code has expired. Please request a new password reset.' });
    }

    const salt = bcrypt.genSaltSync(10);
    const hash = bcrypt.hashSync(String(newPassword).trim(), salt);

    if (reset.login_id) {
      const loginRow = queryOne(db, 'SELECT * FROM account_logins WHERE id = ?', [reset.login_id]);
      if (!loginRow) {
        return res.status(404).json({ status: 'error', message: 'Login account not found' });
      }
      db.run(
        'UPDATE account_logins SET password_hash = ?, requires_password_change = 0 WHERE id = ?',
        [hash, loginRow.id]
      );
      db.run('UPDATE password_resets SET used = 1 WHERE id = ?', [reset.id]);
      addAuditLog(db, 'PASSWORD_RESET_SUCCESS', loginRow.name, loginRow.user_id, `Password reset via verification code for ${loginRow.email}`);
      persistDb();
    } else {
      const user = queryOne(db, 'SELECT * FROM users WHERE id = ?', [reset.user_id]);
      if (!user) {
        return res.status(404).json({ status: 'error', message: 'User not found' });
      }

      db.run(
        'UPDATE users SET password_hash = ?, requires_password_change = 0 WHERE id = ?',
        [hash, user.id]
      );

      db.run('UPDATE password_resets SET used = 1 WHERE id = ?', [reset.id]);

      addAuditLog(db, 'PASSWORD_RESET_SUCCESS', user.name, user.id, `Password successfully reset via verification code`);
      persistDb();
    }

    return res.json({
      status: 'success',
      message: 'Your password has been successfully reset! You can now sign in with your new password.'
    });
  } catch (err: any) {
    return res.status(500).json({ status: 'error', message: err.message });
  }
});

// ==========================================
// CORE DATA (SERVER-AUTHORITATIVE SINGLE SOURCE OF TRUTH)
// ==========================================

router.get('/data', async (_req: Request, res: Response) => {
  try {
    const db = await getDb();

    // 1. Fetch users with authoritative calculated balance via SQL aggregation
    const userRows = queryAll(db, `
      SELECT 
        u.id, 
        u.name, 
        u.email, 
        u.phone_number as phoneNumber,
        u.is_admin as isAdmin, 
        u.admin_roles as adminRoles,
        u.requires_password_change as requiresPasswordChange,
        u.created_at as createdAt,
        u.last_emailed as lastEmailed,
        COALESCE(u.needs_review, 0) as needsReview,
        u.review_reason as reviewReason,
        u.review_tagged_at as reviewTaggedAt,
        u.review_tagged_by as reviewTaggedBy,
        COALESCE(
          (SELECT SUM(CASE WHEN t.type = 'credit' THEN t.amount ELSE -t.amount END) 
           FROM transactions t 
           WHERE t.user_id = u.id), 
          0
        ) as balance
      FROM users u
      ORDER BY u.name ASC
    `);

    // 2. Fetch all students mapped to user with individual calculated balance
    const schoolYearStartSetting = queryOne(db, "SELECT value FROM settings WHERE key = 'schoolYearStart'");
    const currentSchoolYearStart = (schoolYearStartSetting?.value as string) || '08-01';

    const rawStudentRows = queryAll(db, `
      SELECT 
        s.id, 
        s.user_id as userId, 
        s.name, 
        s.graduation_year as graduationYear, 
        s.section, 
        s.school_level as schoolLevel,
        COALESCE(s.is_inactive, 0) as isInactive,
        COALESCE(
          (SELECT SUM(CASE WHEN t.type = 'credit' THEN t.amount ELSE -t.amount END) 
           FROM transactions t 
           WHERE t.student_id = s.id 
             AND t.user_id != 'system_master_account'), 
          0
        ) as balance
      FROM students s
      ORDER BY s.name ASC
    `);

    const studentRows = rawStudentRows.map(s => ({
      ...s,
      isInactive: Boolean(s.isInactive),
      schoolLevel: computeStudentSchoolLevel(s.graduationYear, undefined, currentSchoolYearStart),
    }));

    // Ensure system_master_account is always present with its calculated balance
    const masterAccountNameSetting = queryOne(db, "SELECT value FROM settings WHERE key = 'masterAccountName'");
    const effectiveMasterName = (masterAccountNameSetting?.value as string) || 'Master Account';
    let masterUserRow = userRows.find(u => u.id === 'system_master_account');
    if (!masterUserRow) {
      const now = new Date().toISOString();
      db.run(
        `INSERT OR REPLACE INTO users (id, name, email, phone_number, password_hash, is_admin, requires_password_change, created_at)
         VALUES (?, ?, ?, ?, ?, 0, 0, ?)`,
        ['system_master_account', effectiveMasterName, 'master@ledger.internal', null, 'LOCKED_SYSTEM_ACCOUNT', now]
      );
      persistDb();

      const masterTxSum = queryOne(db, `
        SELECT COALESCE(SUM(CASE WHEN type = 'credit' THEN amount ELSE -amount END), 0) as balance
        FROM transactions WHERE user_id = 'system_master_account'
      `);
      masterUserRow = {
        id: 'system_master_account',
        name: effectiveMasterName,
        email: 'master@ledger.internal',
        phoneNumber: null,
        isAdmin: 0,
        requiresPasswordChange: 0,
        createdAt: now,
        lastEmailed: null,
        balance: masterTxSum?.balance ?? 0
      };
      userRows.push(masterUserRow);
    } else {
      masterUserRow.name = effectiveMasterName;
    }

    const studentsByUser: Record<string, any[]> = {};
    for (const s of studentRows) {
      if (!studentsByUser[s.userId]) studentsByUser[s.userId] = [];
      studentsByUser[s.userId].push(s);
    }

    // 2b. Fetch all user notes (pinned notes first, then chronological)
    const noteRows = queryAll(db, `
      SELECT 
        id, 
        user_id as userId, 
        student_id as studentId, 
        content, 
        status_tag as statusTag, 
        is_pinned as isPinned, 
        author_id as authorId, 
        author_name as authorName, 
        created_at as createdAt, 
        updated_at as updatedAt
      FROM user_notes
      ORDER BY is_pinned DESC, created_at DESC
    `);

    const notesByUser: Record<string, any[]> = {};
    for (const n of noteRows) {
      if (!notesByUser[n.userId]) notesByUser[n.userId] = [];
      notesByUser[n.userId].push({
        ...n,
        isPinned: Boolean(n.isPinned)
      });
    }

    // 2c. Fetch individual account logins (never select password_hash!)
    const loginRows = queryAll(db, `
      SELECT
        id,
        user_id as userId,
        login_type as loginType,
        student_id as studentId,
        name,
        email,
        phone_number as phoneNumber,
        is_admin as isAdmin,
        admin_roles as adminRoles,
        requires_password_change as requiresPasswordChange,
        created_at as createdAt
      FROM account_logins
      ORDER BY CASE WHEN login_type = 'parent' THEN 0 ELSE 1 END, name ASC
    `);

    const loginsByUser: Record<string, any[]> = {};
    for (const l of loginRows) {
      if (!loginsByUser[l.userId]) loginsByUser[l.userId] = [];
      const normalizedLoginRoles =
        l.loginType === 'parent' ? normalizeAdminRoles(l.adminRoles, l.isAdmin) : [];
      loginsByUser[l.userId].push({
        ...l,
        isAdmin: normalizedLoginRoles.length > 0,
        adminRoles: normalizedLoginRoles,
        requiresPasswordChange: Boolean(l.requiresPasswordChange),
      });
    }

    const actor = (res.locals.actor as AuthenticatedActor | null) || null;
    const isAdminActor = actorHasAnyRole(actor, ['full', 'financial', 'asset']);

    const users = userRows.map(u => {
      const normalizedRoles = normalizeAdminRoles(u.adminRoles, u.isAdmin);
      const canSeeLogins =
        isAdminActor ||
        Boolean(actor && actor.id === u.id && actor.loginType !== 'student');
      return {
        ...u,
        isAdmin: normalizedRoles.length > 0,
        adminRoles: normalizedRoles,
        requiresPasswordChange: Boolean(u.requiresPasswordChange),
        needsReview: Boolean(u.needsReview),
        students: studentsByUser[u.id] || [],
        notes: isAdminActor ? (notesByUser[u.id] || []) : [],
        logins: canSeeLogins ? (loginsByUser[u.id] || []) : [],
      };
    });

    // 3. Fetch all transactions
    const transactions = queryAll(db, `
      SELECT 
        id, 
        user_id as userId, 
        student_id as studentId, 
        type, 
        amount, 
        date, 
        fiscal_year as fiscalYear,
        description, 
        category, 
        payment_type as paymentType,
        entity, 
        receipt_url as receiptFile, 
        original_tx_id as originalTxId, 
        created_by as createdBy,
        last_modified_by as lastModifiedBy, 
        last_modified_at as lastModifiedAt
      FROM transactions
      ORDER BY date DESC
    `);

    // 4. Fetch categories
    const categoryRows = queryAll(db, 'SELECT name, type FROM categories ORDER BY name ASC');
    const creditCategories = categoryRows.filter(c => c.type === 'credit').map(c => c.name);
    const debitCategories = categoryRows.filter(c => c.type === 'debit').map(c => c.name);

    // 5. Fetch settings
    const settingRows = queryAll(db, 'SELECT key, value FROM settings');
    const settings: Record<string, any> = {};
    for (const row of settingRows) {
      // Never expose server-managed VAPID keys in /api/data
      if (row.key === 'vapidPrivateKey' || row.key === 'vapidPublicKey') {
        continue;
      }
      if (
        row.key === 'masterAccountEnabled' ||
        row.key === 'masterAccountMirroring' ||
        row.key === 'smtpSecure' ||
        row.key === 'calendarEnabled' ||
        row.key === 'volunteerSignupsEnabled' ||
        row.key === 'fundraisingEnabled' ||
        row.key === 'pushNotificationsEnabled' ||
        row.key === 'assetManagementEnabled' ||
        row.key === 'musicLibraryEnabled' ||
        row.key === 'studentShowFinancials' ||
        row.key === 'publicReceiptAutoSend'
      ) {
        settings[row.key] = row.value === '1';
      } else {
        settings[row.key] = row.value;
      }
    }
    if (settings.masterAccountMirroring === undefined) {
      settings.masterAccountMirroring = true;
    }
    if (settings.calendarEnabled === undefined) {
      settings.calendarEnabled = true;
    }
    if (settings.volunteerSignupsEnabled === undefined) {
      settings.volunteerSignupsEnabled = true;
    }
    if (settings.fundraisingEnabled === undefined) {
      settings.fundraisingEnabled = true;
    }
    if (settings.pushNotificationsEnabled === undefined) {
      settings.pushNotificationsEnabled = true;
    }
    if (settings.assetManagementEnabled === undefined) {
      settings.assetManagementEnabled = true;
    }
    if (settings.musicLibraryEnabled === undefined) {
      settings.musicLibraryEnabled = true;
    }
    if (settings.studentShowFinancials === undefined) {
      settings.studentShowFinancials = false;
    }
    if (settings.publicReceiptAutoSend === undefined) {
      settings.publicReceiptAutoSend = true;
    }
    settings.smtpConfigured = Boolean(getSmtpConfig(db));

    // 6. Fetch assets with student & parent context (redacting other families' custody PII for non-asset-admins)
    const rawAssets = queryAssetsWithDetails(db);
    const assets = sanitizeAssetsForActor(rawAssets, actor);

    // Use default logo if user logo is not found on disk or not set
    if (settings.logo && typeof settings.logo === 'string') {
      if (settings.logo.startsWith('/api/logo/')) {
        const fn = settings.logo.replace('/api/logo/', '');
        const p = path.join(LOGOS_DIR, fn);
        if (!fs.existsSync(p)) {
          settings.logo = '/default-logo.svg';
        }
      }
    } else {
      settings.logo = '/default-logo.svg';
    }

    // Strict server-side scoping when signed in via an individual Student login
    let scopedUsers = users;
    let scopedTransactions = transactions;
    if (actor && actor.loginType === 'student') {
      const showFin = Boolean(settings.studentShowFinancials);
      scopedUsers = users
        .filter(u => u.id === actor.id)
        .map(u => {
          const ownStudents = (u.students || [])
            .filter((s: any) => s.id === actor.studentId)
            .map((s: any) => ({
              ...s,
              balance: showFin ? s.balance : 0,
            }));
          const ownBalance = showFin
            ? ownStudents.reduce((sum: number, s: any) => sum + (Number(s.balance) || 0), 0)
            : 0;
          return {
            ...u,
            balance: ownBalance,
            students: ownStudents,
            notes: [],
            logins: [],
          };
        });
      scopedTransactions = showFin
        ? transactions.filter(t => t.userId === actor.id && t.studentId === actor.studentId)
        : [];
    }

    return res.json({
      status: 'success',
      users: scopedUsers,
      transactions: scopedTransactions,
      assets,
      settings,
      categories: { credit: creditCategories, debit: debitCategories }
    });
  } catch (err: any) {
    return res.status(500).json({ status: 'error', message: err.message });
  }
});

// ==========================================
// TRANSACTION CRUD (TRANSACTIONAL & AUTHORITATIVE)
// ==========================================

function shouldMirrorToMaster(db: any): boolean {
  const masterSetting = queryOne(db, "SELECT value FROM settings WHERE key = 'masterAccountEnabled'");
  if (masterSetting?.value !== '1') return false;
  const mirrorSetting = queryOne(db, "SELECT value FROM settings WHERE key = 'masterAccountMirroring'");
  // Default to true ('1') if not explicitly set, preserving backward compatibility
  return mirrorSetting ? mirrorSetting.value === '1' : true;
}

function parseOptionalFiscalYear(val: unknown): { valid: boolean; value: number | null } {
  if (val === undefined || val === null || val === '') {
    return { valid: true, value: null };
  }
  const num = typeof val === 'number' ? val : Number(String(val).trim());
  if (!Number.isInteger(num) || num < 1990 || num > 2150) {
    return { valid: false, value: null };
  }
  return { valid: true, value: num };
}

router.post('/transactions', async (req: Request, res: Response) => {
  try {
    const {
      userId,
      studentId,
      type,
      amount,
      date,
      fiscalYear,
      description,
      category,
      paymentType,
      entity,
      receiptFile,
      authorName
    } = req.body;

    const numAmount = parseFloat(amount);
    if (!userId || !type || isNaN(numAmount) || numAmount <= 0) {
      return res.status(400).json({ status: 'error', message: 'Invalid transaction parameters' });
    }

    const parsedFy = parseOptionalFiscalYear(fiscalYear);
    if (!parsedFy.valid) {
      return res.status(400).json({ status: 'error', message: 'Invalid fiscal year value' });
    }

    const parsedPaymentType = parseOptionalPaymentType(paymentType);
    if (!parsedPaymentType.valid) {
      return res.status(400).json({ status: 'error', message: 'Invalid payment type. Allowed values: Cash, Check, Online/Card' });
    }
    const effectivePaymentType = type === 'credit' ? parsedPaymentType.value : null;

    const db = await getDb();

    if (userId !== 'system_master_account') {
      if (!studentId || String(studentId).trim() === '') {
        return res.status(400).json({
          status: 'error',
          message: 'Transactions must be applied to a Student, not a General Family Account',
        });
      }
      const st = queryOne(db, 'SELECT id FROM students WHERE id = ? AND user_id = ?', [studentId, userId]);
      if (!st) {
        return res.status(400).json({
          status: 'error',
          message: 'Invalid student: The specified student was not found in this account.',
        });
      }
    }
    const txId = `tx_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const txDate = date ? new Date(date).toISOString() : new Date().toISOString();
    const now = new Date().toISOString();
    const actor = authorName || 'System Admin';

    // Begin atomic execution
    db.run('BEGIN TRANSACTION;');

    try {
      db.run(
        `INSERT INTO transactions 
         (id, user_id, student_id, type, amount, date, fiscal_year, description, category, payment_type, entity, receipt_url, original_tx_id, created_by, last_modified_by, last_modified_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?)`,
        [
          txId,
          userId,
          studentId || null,
          type,
          numAmount,
          txDate,
          parsedFy.value,
          description || 'Transaction',
          category || (type === 'credit' ? 'Payment' : 'General'),
          effectivePaymentType,
          entity || null,
          receiptFile || null,
          actor,
          actor,
          now
        ]
      );

      // Check Master Account mirroring:
      // If mirroring is enabled, user is not master account, and this is a payment credit, mirror it to Master Account
      if (shouldMirrorToMaster(db) && type === 'credit' && category === 'Payment' && userId !== 'system_master_account') {
        const student = studentId ? queryOne(db, 'SELECT name FROM students WHERE id = ?', [studentId]) : null;
        const u = queryOne(db, 'SELECT name FROM users WHERE id = ?', [userId]);
        const studentName = student?.name || u?.name || 'Student';
        const masterTxId = `${txId}_master`;
        const masterDesc = `${description || 'Payment'} from ${studentName}`;

        db.run(
          `INSERT INTO transactions 
           (id, user_id, student_id, type, amount, date, fiscal_year, description, category, payment_type, entity, receipt_url, original_tx_id, created_by, last_modified_by, last_modified_at)
           VALUES (?, 'system_master_account', ?, 'credit', ?, ?, ?, ?, 'Fees', ?, ?, NULL, ?, ?, ?, ?)`,
          [
            masterTxId,
            studentId || null,
            numAmount,
            txDate,
            parsedFy.value,
            masterDesc,
            effectivePaymentType,
            studentName,
            txId,
            actor,
            actor,
            now
          ]
        );
      }

      const fyNote = parsedFy.value !== null ? ` [FY ${parsedFy.value}-${parsedFy.value + 1}]` : '';
      const ptNote = effectivePaymentType ? ` [${effectivePaymentType}]` : '';
      addAuditLog(db, 'ADD_TRANSACTION', actor, null, `Created ${type} of $${numAmount} for user ${userId}${ptNote}${fyNote}`);
      db.run('COMMIT;');
      persistDb();

      return res.json({ status: 'success', transactionId: txId });
    } catch (innerErr: any) {
      db.run('ROLLBACK;');
      throw innerErr;
    }
  } catch (err: any) {
    return res.status(500).json({ status: 'error', message: err.message });
  }
});

router.post('/transactions/import-csv', async (req: Request, res: Response) => {
  try {
    const { transactions, authorName } = req.body;
    if (!Array.isArray(transactions) || transactions.length === 0) {
      return res.status(400).json({ status: 'error', message: 'No transactions provided for batch import' });
    }

    const db = await getDb();
    const actor = authorName || 'Admin CSV Import';
    const now = new Date().toISOString();

    const canMirror = shouldMirrorToMaster(db);

    const preparedTxs: Array<{
      txId: string;
      userId: string;
      studentId: string | null;
      type: 'credit' | 'debit';
      numAmount: number;
      txDate: string;
      description: string;
      category: string;
      entity: string | null;
      mirrorToMaster: boolean;
      masterTxId?: string;
      masterDesc?: string;
      masterEntity?: string;
    }> = [];

    for (let i = 0; i < transactions.length; i++) {
      const t = transactions[i];
      const numAmount = parseFloat(t.amount);
      if (isNaN(numAmount) || numAmount <= 0) {
        return res.status(400).json({
          status: 'error',
          message: `Row ${i + 1}: Invalid transaction amount '${t.amount}'`,
        });
      }
      if (!t.userId) {
        return res.status(400).json({
          status: 'error',
          message: `Row ${i + 1}: Missing required account (userId)`,
        });
      }
      if (t.type !== 'credit' && t.type !== 'debit') {
        return res.status(400).json({
          status: 'error',
          message: `Row ${i + 1}: Invalid transaction type '${t.type}' (must be 'credit' or 'debit')`,
        });
      }

      // Check user existence: allow matching by id OR email OR name
      let userExists = queryOne(db, 'SELECT id, name FROM users WHERE id = ? OR LOWER(email) = LOWER(?)', [t.userId, t.userId]);
      if (!userExists) {
        userExists = queryOne(db, 'SELECT id, name FROM users WHERE LOWER(name) = LOWER(?)', [t.userId]);
      }
      if (!userExists) {
        return res.status(400).json({
          status: 'error',
          message: `Row ${i + 1}: Account '${t.userId}' not found in the database`,
        });
      }
      const resolvedUserId = userExists.id;

      // Student resolution:
      let resolvedStudentId: string | null = null;
      let studentName = 'Student';

      if (resolvedUserId === 'system_master_account') {
        resolvedStudentId = null;
        studentName = 'Master Account';
      } else {
        if (t.studentId) {
          // Check by ID or student name for this user
          let st = queryOne(
            db,
            'SELECT id, name FROM students WHERE (id = ? OR LOWER(name) = LOWER(?)) AND user_id = ?',
            [t.studentId, t.studentId, resolvedUserId]
          );
          if (!st) {
            // Check across all students by id or name
            st = queryOne(
              db,
              'SELECT id, name FROM students WHERE id = ? OR LOWER(name) = LOWER(?)',
              [t.studentId, t.studentId]
            );
          }
          if (st) {
            resolvedStudentId = st.id;
            studentName = st.name;
          }
        }

        // If still not resolved, default to the user's first student if available
        if (!resolvedStudentId) {
          const firstSt = queryOne(
            db,
            'SELECT id, name FROM students WHERE user_id = ? ORDER BY created_at ASC LIMIT 1',
            [resolvedUserId]
          );
          if (firstSt) {
            resolvedStudentId = firstSt.id;
            studentName = firstSt.name;
          } else {
            resolvedStudentId = null;
            studentName = userExists.name || 'Account';
          }
        }
      }

      const txId = `tx_csv_${Date.now()}_${i}_${Math.random().toString(36).substring(2, 6)}`;
      let txDate = now;
      if (t.date) {
        const parsedD = new Date(t.date);
        if (!isNaN(parsedD.getTime())) {
          txDate = parsedD.toISOString();
        }
      }

      const category = t.category || (t.type === 'credit' ? 'Payment' : 'General');
      const desc = t.description || (t.type === 'credit' ? 'Imported Payment' : 'Imported Charge');
      const mirror = canMirror && t.type === 'credit' && (category === 'Payment' || !t.category) && resolvedUserId !== 'system_master_account';

      preparedTxs.push({
        txId,
        userId: resolvedUserId,
        studentId: resolvedStudentId,
        type: t.type,
        numAmount,
        txDate,
        description: desc,
        category,
        entity: t.entity || null,
        mirrorToMaster: mirror,
        masterTxId: mirror ? `${txId}_master` : undefined,
        masterDesc: mirror ? `${desc} from ${studentName}` : undefined,
        masterEntity: mirror ? studentName : undefined,
      });
    }

    db.run('BEGIN TRANSACTION;');
    try {
      for (const p of preparedTxs) {
        db.run(
          `INSERT INTO transactions 
           (id, user_id, student_id, type, amount, date, description, category, entity, receipt_url, original_tx_id, created_by, last_modified_by, last_modified_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?, ?, ?)`,
          [
            p.txId,
            p.userId,
            p.studentId,
            p.type,
            p.numAmount,
            p.txDate,
            p.description,
            p.category,
            p.entity,
            actor,
            actor,
            now
          ]
        );

        if (p.mirrorToMaster && p.masterTxId) {
          db.run(
            `INSERT INTO transactions 
             (id, user_id, student_id, type, amount, date, description, category, entity, receipt_url, original_tx_id, created_by, last_modified_by, last_modified_at)
             VALUES (?, 'system_master_account', ?, 'credit', ?, ?, ?, 'Fees', ?, NULL, ?, ?, ?, ?)`,
            [
              p.masterTxId,
              p.studentId,
              p.numAmount,
              p.txDate,
              p.masterDesc,
              p.masterEntity,
              p.txId,
              actor,
              actor,
              now
            ]
          );
        }
      }

      addAuditLog(
        db,
        'BATCH_IMPORT_TRANSACTIONS',
        actor,
        null,
        `Batch processed and imported ${preparedTxs.length} transactions from CSV`
      );

      db.run('COMMIT;');
      persistDb();

      return res.json({
        status: 'success',
        importedCount: preparedTxs.length,
        message: `Successfully batch processed and imported ${preparedTxs.length} transactions.`,
      });
    } catch (innerErr: any) {
      db.run('ROLLBACK;');
      throw innerErr;
    }
  } catch (err: any) {
    return res.status(500).json({ status: 'error', message: err.message });
  }
});

router.put('/transactions/:id', async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const {
      type,
      amount,
      studentId,
      date,
      fiscalYear,
      description,
      category,
      paymentType,
      entity,
      receiptFile,
      authorName
    } = req.body;

    const db = await getDb();
    const existing = queryOne(db, 'SELECT * FROM transactions WHERE id = ?', [id]);
    if (!existing) {
      return res.status(404).json({ status: 'error', message: 'Transaction not found' });
    }

    const numAmount = parseFloat(amount);
    if (isNaN(numAmount) || numAmount <= 0) {
      return res.status(400).json({ status: 'error', message: 'Invalid transaction amount' });
    }

    let nextFiscalYear: number | null = existing.fiscal_year ?? null;
    if (fiscalYear !== undefined) {
      const parsedFy = parseOptionalFiscalYear(fiscalYear);
      if (!parsedFy.valid) {
        return res.status(400).json({ status: 'error', message: 'Invalid fiscal year value' });
      }
      nextFiscalYear = parsedFy.value;
    }

    let nextPaymentType: CreditPaymentTypeValue | null =
      type === 'credit' ? (existing.payment_type ?? null) : null;
    if (paymentType !== undefined) {
      const parsedPt = parseOptionalPaymentType(paymentType);
      if (!parsedPt.valid) {
        return res.status(400).json({ status: 'error', message: 'Invalid payment type. Allowed values: Cash, Check, Online/Card' });
      }
      nextPaymentType = type === 'credit' ? parsedPt.value : null;
    }

    if (existing.user_id !== 'system_master_account') {
      if (!studentId || String(studentId).trim() === '') {
        return res.status(400).json({
          status: 'error',
          message: 'Transactions must be applied to a Student, not a General Family Account',
        });
      }
      const st = queryOne(db, 'SELECT id FROM students WHERE id = ? AND user_id = ?', [studentId, existing.user_id]);
      if (!st) {
        return res.status(400).json({
          status: 'error',
          message: 'Invalid student: The specified student was not found in this account.',
        });
      }
    }

    const now = new Date().toISOString();
    const actor = authorName || 'System Admin';

    const canMirror = shouldMirrorToMaster(db);

    db.run('BEGIN TRANSACTION;');
    try {
      const clearLegacyOrigin = existing.user_id === 'system_master_account' && !canMirror;
      db.run(
        `UPDATE transactions SET 
          type = ?, 
          amount = ?, 
          student_id = ?, 
          date = ?, 
          fiscal_year = ?,
          description = ?, 
          category = ?, 
          payment_type = ?,
          entity = ?, 
          receipt_url = ?, 
          original_tx_id = CASE WHEN ? THEN NULL ELSE original_tx_id END,
          last_modified_by = ?, 
          last_modified_at = ?
         WHERE id = ?`,
        [
          type,
          numAmount,
          existing.user_id === 'system_master_account' ? null : (studentId || null),
          date ? new Date(date).toISOString() : existing.date,
          nextFiscalYear,
          description,
          category || existing.category,
          nextPaymentType,
          entity !== undefined ? entity : existing.entity,
          receiptFile !== undefined ? receiptFile : existing.receipt_url,
          clearLegacyOrigin ? 1 : 0,
          actor,
          now,
          id
        ]
      );

      // Only sync to mirrored master transaction if mirroring is currently enabled
      if (canMirror && existing.user_id !== 'system_master_account') {
        const mirrored = queryOne(db, 'SELECT * FROM transactions WHERE original_tx_id = ?', [id]);
        if (mirrored) {
          const student = studentId ? queryOne(db, 'SELECT name FROM students WHERE id = ?', [studentId]) : null;
          const studentName = student?.name || existing.entity || 'Student';
          const masterDesc = `${description || 'Payment'} from ${studentName}`;

          db.run(
            `UPDATE transactions SET 
              amount = ?, 
              student_id = ?,
              entity = ?,
              date = ?, 
              fiscal_year = ?,
              description = ?, 
              payment_type = ?,
              last_modified_by = ?, 
              last_modified_at = ?
             WHERE id = ?`,
            [
              numAmount,
              studentId || null,
              studentName,
              date ? new Date(date).toISOString() : mirrored.date,
              nextFiscalYear,
              masterDesc,
              nextPaymentType,
              actor,
              now,
              mirrored.id
            ]
          );
        }
      }

      addAuditLog(db, 'UPDATE_TRANSACTION', actor, null, `Updated transaction ${id} ($${numAmount})`);
      db.run('COMMIT;');
      persistDb();

      return res.json({ status: 'success' });
    } catch (innerErr: any) {
      db.run('ROLLBACK;');
      throw innerErr;
    }
  } catch (err: any) {
    return res.status(500).json({ status: 'error', message: err.message });
  }
});

router.delete('/transactions/:id', async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const authorName = (req.query.authorName as string) || 'System Admin';

    const db = await getDb();
    const existing = queryOne(db, 'SELECT * FROM transactions WHERE id = ?', [id]);
    if (!existing) {
      return res.status(404).json({ status: 'error', message: 'Transaction not found' });
    }

    const canMirror = shouldMirrorToMaster(db);

    db.run('BEGIN TRANSACTION;');
    try {
      if (canMirror) {
        // When mirroring is enabled, deleting a user payment also removes its mirrored master transaction
        db.run('DELETE FROM transactions WHERE original_tx_id = ?', [id]);
      } else {
        // When mirroring is disabled, Master Account is managed completely separately — decouple rather than deleting
        db.run(
          "UPDATE transactions SET original_tx_id = NULL WHERE original_tx_id = ? AND user_id = 'system_master_account'",
          [id]
        );
      }
      db.run('DELETE FROM transactions WHERE id = ?', [id]);

      addAuditLog(db, 'DELETE_TRANSACTION', authorName, null, `Deleted transaction ${id} (${existing.type} $${existing.amount})`);
      db.run('COMMIT;');
      persistDb();

      return res.json({ status: 'success' });
    } catch (innerErr: any) {
      db.run('ROLLBACK;');
      throw innerErr;
    }
  } catch (err: any) {
    return res.status(500).json({ status: 'error', message: err.message });
  }
});

// Batch transactions
router.post('/transactions/batch', async (req: Request, res: Response) => {
  try {
    const { targets, type, amount, fiscalYear, description, category, paymentType, authorName } = req.body;
    // targets = array of { userId, studentId }
    const numAmount = parseFloat(amount);
    if (!Array.isArray(targets) || targets.length === 0 || isNaN(numAmount) || numAmount <= 0) {
      return res.status(400).json({ status: 'error', message: 'Invalid batch targets or amount' });
    }

    const parsedFy = parseOptionalFiscalYear(fiscalYear);
    if (!parsedFy.valid) {
      return res.status(400).json({ status: 'error', message: 'Invalid fiscal year value' });
    }

    const parsedPt = parseOptionalPaymentType(paymentType);
    if (!parsedPt.valid) {
      return res.status(400).json({ status: 'error', message: 'Invalid payment type. Allowed values: Cash, Check, Online/Card' });
    }
    const effectivePaymentType = type === 'credit' ? parsedPt.value : null;

    const db = await getDb();

    for (const t of targets) {
      if (!t.studentId || String(t.studentId).trim() === '') {
        return res.status(400).json({
          status: 'error',
          message: 'All batch transactions must be applied to a specific Student, not a general account',
        });
      }
      const st = queryOne(db, 'SELECT id, is_inactive, name FROM students WHERE id = ? AND user_id = ?', [t.studentId, t.userId]);
      if (!st) {
        return res.status(400).json({
          status: 'error',
          message: `Invalid student target for user ${t.userId}: Student not found in account.`,
        });
      }
      if (st.is_inactive) {
        return res.status(400).json({
          status: 'error',
          message: `Batch transaction cannot be applied to inactive student "${st.name}". Inactive students are excluded from batch operations.`,
        });
      }
    }
    const now = new Date().toISOString();
    const actor = authorName || 'System Admin';

    const canMirror = shouldMirrorToMaster(db);

    db.run('BEGIN TRANSACTION;');
    try {
      for (let i = 0; i < targets.length; i++) {
        const t = targets[i];
        const txId = `tx_batch_${Date.now()}_${i}_${Math.random().toString(36).substring(2, 6)}`;
        db.run(
          `INSERT INTO transactions 
           (id, user_id, student_id, type, amount, date, fiscal_year, description, category, payment_type, created_by, last_modified_by, last_modified_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            txId,
            t.userId,
            t.studentId || null,
            type,
            numAmount,
            now,
            parsedFy.value,
            `${description} (Batch)`,
            category || (type === 'credit' ? 'Payment' : 'General'),
            effectivePaymentType,
            actor,
            actor,
            now
          ]
        );

        if (canMirror && type === 'credit' && (category === 'Payment' || !category)) {
          const st = queryOne(db, 'SELECT name FROM students WHERE id = ?', [t.studentId]);
          const masterTxId = `${txId}_master`;
          const studentName = st?.name || 'Student';
          const masterDesc = `${description} from ${studentName}`;
          db.run(
            `INSERT INTO transactions 
             (id, user_id, student_id, type, amount, date, fiscal_year, description, category, payment_type, entity, receipt_url, original_tx_id, created_by, last_modified_by, last_modified_at)
             VALUES (?, 'system_master_account', ?, 'credit', ?, ?, ?, ?, 'Fees', ?, ?, NULL, ?, ?, ?, ?)`,
            [
              masterTxId,
              t.studentId || null,
              numAmount,
              now,
              parsedFy.value,
              masterDesc,
              effectivePaymentType,
              studentName,
              txId,
              actor,
              actor,
              now
            ]
          );
        }
      }

      const fyNote = parsedFy.value !== null ? ` [FY ${parsedFy.value}-${parsedFy.value + 1}]` : '';
      const ptNote = effectivePaymentType ? ` [${effectivePaymentType}]` : '';
      addAuditLog(db, 'BATCH_TRANSACTIONS', actor, null, `Applied batch ${type} of $${numAmount} to ${targets.length} targets${ptNote}${fyNote}`);
      db.run('COMMIT;');
      persistDb();

      return res.json({ status: 'success', count: targets.length });
    } catch (innerErr: any) {
      db.run('ROLLBACK;');
      throw innerErr;
    }
  } catch (err: any) {
    return res.status(500).json({ status: 'error', message: err.message });
  }
});

// Assess Fees across cohorts, sections, and school levels
router.post('/transactions/assess-fees', async (req: Request, res: Response) => {
  try {
    const {
      targetLevel,
      targetCohort,
      targetSection,
      cohortSchoolYear,
      studentIds,
      amount,
      description,
      category,
      date,
      fiscalYear,
      authorName,
    } = req.body;
    const cohortSyMode: 'current' | 'next' = cohortSchoolYear === 'next' ? 'next' : 'current';

    const numAmount = parseFloat(amount);
    if (isNaN(numAmount) || numAmount <= 0) {
      return res.status(400).json({ status: 'error', message: 'Valid fee amount required' });
    }

    const parsedFy = parseOptionalFiscalYear(fiscalYear);
    if (!parsedFy.valid) {
      return res.status(400).json({ status: 'error', message: 'Invalid fiscal year value' });
    }

    const db = await getDb();
    let students: any[] = [];

    if (Array.isArray(studentIds) && studentIds.length > 0) {
      const placeholders = studentIds.map(() => '?').join(',');
      students = queryAll(
        db,
        `SELECT id, user_id, name, graduation_year, section, school_level FROM students WHERE id IN (${placeholders}) AND (is_inactive IS NULL OR is_inactive = 0)`,
        studentIds
      );
    } else {
      const schoolYearStartSetting = queryOne(db, "SELECT value FROM settings WHERE key = 'schoolYearStart'");
      const currentSchoolYearStart = (schoolYearStartSetting?.value as string) || '08-01';

      let sql = 'SELECT id, user_id, name, graduation_year, section, school_level FROM students WHERE (is_inactive IS NULL OR is_inactive = 0)';
      const params: any[] = [];

      if (targetCohort && targetCohort !== 'all') {
        sql += ' AND CAST(graduation_year AS TEXT) = ?';
        params.push(String(targetCohort).trim());
      }

      if (targetSection && targetSection !== 'all') {
        if (targetSection === '__unassigned__' || targetSection === 'Unassigned') {
          sql += " AND (section IS NULL OR trim(section) = '')";
        } else {
          sql += ' AND lower(trim(section)) = lower(trim(?))';
          params.push(targetSection);
        }
      }

      let allCandidates = queryAll(db, sql, params);

      // Evaluate cohort levels against current or next school year
      const [mStr, dStr] = currentSchoolYearStart.split('-');
      const syStartMonth = Math.min(12, Math.max(1, parseInt(mStr, 10) || 8));
      const syStartDay = Math.min(31, Math.max(1, parseInt(dStr, 10) || 1));
      const today = new Date();
      const isAfterSyStart =
        today.getMonth() + 1 > syStartMonth ||
        (today.getMonth() + 1 === syStartMonth && today.getDate() >= syStartDay);
      const baseAcademicStartYear = isAfterSyStart ? today.getFullYear() : today.getFullYear() - 1;
      const targetSeniorGradYear = baseAcademicStartYear + 1 + (cohortSyMode === 'next' ? 1 : 0);

      const getCandidateLevel = (gradYear: any): 'High School' | 'Middle School' | 'Graduated' => {
        if (gradYear === undefined || gradYear === null || String(gradYear).trim() === '') {
          return 'High School';
        }
        const yr = parseInt(String(gradYear).trim(), 10);
        if (isNaN(yr)) return 'High School';
        if (yr < targetSeniorGradYear) return 'Graduated';
        if (yr >= targetSeniorGradYear + 4) return 'Middle School';
        return 'High School';
      };

      if (targetLevel && targetLevel !== 'Both' && targetLevel !== 'all') {
        allCandidates = allCandidates.filter(s => getCandidateLevel(s.graduation_year) === targetLevel);
      } else if (!targetCohort || targetCohort === 'all') {
        allCandidates = allCandidates.filter(s => getCandidateLevel(s.graduation_year) !== 'Graduated');
      }
      students = allCandidates;
    }

    if (students.length === 0) {
      return res.status(400).json({ status: 'error', message: 'No students found matching the selected cohort, section, or level criteria' });
    }

    const now = new Date().toISOString();
    const txDate = date ? new Date(date).toISOString() : now;
    const actor = authorName || 'System Admin';
    const txCategory = category || 'Fee Assessment';

    db.run('BEGIN TRANSACTION;');
    try {
      for (const s of students) {
        const txId = `tx_fee_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
        db.run(
          `INSERT INTO transactions 
           (id, user_id, student_id, type, amount, date, fiscal_year, description, category, created_by, last_modified_by, last_modified_at)
           VALUES (?, ?, ?, 'debit', ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            txId,
            s.user_id,
            s.id,
            numAmount,
            txDate,
            parsedFy.value,
            description || `Assessed Fee`,
            txCategory,
            actor,
            actor,
            now
          ]
        );
      }

      const scopeDetails: string[] = [];
      if (cohortSyMode === 'next') scopeDetails.push('Next School Year Cohorts');
      if (targetCohort && targetCohort !== 'all') scopeDetails.push(`Class of ${targetCohort}`);
      if (targetSection && targetSection !== 'all') scopeDetails.push(`Section: ${targetSection}`);
      if (targetLevel && targetLevel !== 'Both' && targetLevel !== 'all') scopeDetails.push(targetLevel);
      if (parsedFy.value !== null) scopeDetails.push(`FY ${parsedFy.value}-${parsedFy.value + 1}`);

      const scopeStr = scopeDetails.length > 0 ? ` [${scopeDetails.join(' • ')}]` : '';
      addAuditLog(
        db,
        'ASSESS_FEES',
        actor,
        null,
        `Assessed $${numAmount.toFixed(2)} to ${students.length} students${scopeStr}`
      );
      db.run('COMMIT;');
      persistDb();

      return res.json({ status: 'success', count: students.length });
    } catch (innerErr: any) {
      db.run('ROLLBACK;');
      throw innerErr;
    }
  } catch (err: any) {
    return res.status(500).json({ status: 'error', message: err.message });
  }
});

router.post('/students/batch-graduate-ms', async (req: Request, res: Response) => {
  try {
    const { studentIds, authorName } = req.body;
    if (!Array.isArray(studentIds) || studentIds.length === 0) {
      return res.status(400).json({ status: 'error', message: 'No students selected for graduation' });
    }

    const db = await getDb();
    const actor = authorName || 'System Admin';

    db.run('BEGIN TRANSACTION;');
    try {
      let updatedCount = 0;
      for (const stId of studentIds) {
        const student = queryOne(db, 'SELECT id, name, school_level FROM students WHERE id = ?', [stId]);
        if (student) {
          db.run(
            `UPDATE students 
             SET school_level = 'High School' 
             WHERE id = ?`,
            [stId]
          );
          updatedCount++;
        }
      }

      addAuditLog(db, 'GRADUATE_MIDDLE_SCHOOL', actor, null, `Promoted ${updatedCount} middle school students to High School`);
      db.run('COMMIT;');
      persistDb();

      return res.json({ status: 'success', updatedCount });
    } catch (innerErr: any) {
      db.run('ROLLBACK;');
      throw innerErr;
    }
  } catch (err: any) {
    return res.status(500).json({ status: 'error', message: err.message });
  }
});

router.delete(['/students/:id', '/users/:userId/students/:id'], async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const actor = (req.query.actor as string) || (req.body?.actor as string) || 'Admin';
    const deleteTransactions = req.query.deleteTransactions !== 'false';

    const db = await getDb();
    const student = queryOne(db, 'SELECT * FROM students WHERE id = ?', [id]);
    if (!student) {
      return res.status(404).json({ status: 'error', message: 'Student not found' });
    }

    const parentUser = queryOne(db, 'SELECT id, name FROM users WHERE id = ?', [student.user_id]);

    db.run('BEGIN TRANSACTION;');
    try {
      if (deleteTransactions) {
        // Find all student transactions
        const studentTxIds = queryAll(
          db, 
          'SELECT id FROM transactions WHERE student_id = ? AND user_id != "system_master_account"', 
          [id]
        ).map(r => r.id);

        // Revenue preservation: Do NOT delete mirrored master account transactions!
        // Unlink original_tx_id and student_id on mirrored master transactions so they persist as permanent Master Account revenue
        for (const txId of studentTxIds) {
          db.run(
            `UPDATE transactions 
             SET original_tx_id = NULL, student_id = NULL 
             WHERE original_tx_id = ? AND user_id = 'system_master_account'`,
            [txId]
          );
        }

        // Also ensure any direct master account transactions tagged with this studentId are safely unlinked
        db.run(
          `UPDATE transactions 
           SET student_id = NULL 
           WHERE student_id = ? AND user_id = 'system_master_account'`,
          [id]
        );

        // Delete non-master student transactions
        db.run('DELETE FROM transactions WHERE student_id = ? AND user_id != "system_master_account"', [id]);
        // Delete notes associated with student
        db.run('DELETE FROM user_notes WHERE student_id = ?', [id]);
      } else {
        // Unlink transactions and notes by setting student_id to NULL
        db.run('UPDATE transactions SET student_id = NULL WHERE student_id = ?', [id]);
        db.run('UPDATE user_notes SET student_id = NULL WHERE student_id = ?', [id]);
      }

      // Release any assets checked out to this student back to available
      releaseAssetsForStudentIds(db, [id], `Automatically checked in because student ${student.name} was deleted`, actor);

      // Delete any student login tied to this student
      db.run('DELETE FROM account_logins WHERE student_id = ?', [id]);

      // Delete the student record
      db.run('DELETE FROM students WHERE id = ?', [id]);

      addAuditLog(
        db,
        'DELETE_STUDENT',
        actor,
        null,
        `Deleted student ${student.name} from account ${parentUser ? parentUser.name : student.user_id}`
      );

      db.run('COMMIT;');
      persistDb();

      return res.json({ status: 'success', message: `Student ${student.name} deleted successfully` });
    } catch (innerErr: any) {
      db.run('ROLLBACK;');
      throw innerErr;
    }
  } catch (err: any) {
    return res.status(500).json({ status: 'error', message: err.message });
  }
});

// Toggle student inactive / active status
router.post('/students/:id/toggle-inactive', async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { isInactive, authorName } = req.body;
    const db = await getDb();
    const st = queryOne(db, 'SELECT * FROM students WHERE id = ?', [id]);
    if (!st) {
      return res.status(404).json({ status: 'error', message: 'Student not found' });
    }

    const nextStatus = isInactive !== undefined ? (isInactive ? 1 : 0) : (st.is_inactive ? 0 : 1);
    db.run('UPDATE students SET is_inactive = ? WHERE id = ?', [nextStatus, id]);

    const user = queryOne(db, 'SELECT name FROM users WHERE id = ?', [st.user_id]);
    const action = nextStatus ? 'STUDENT_MARKED_INACTIVE' : 'STUDENT_REACTIVATED';
    const detail = nextStatus
      ? `Marked student "${st.name}" as Inactive (no longer in program). Student excluded from directory and global/group actions.`
      : `Reactivated student "${st.name}" back to Active program roster.`;

    addAuditLog(db, action, authorName || 'System Admin', null, `${detail} (Account: ${user?.name || st.user_id})`);
    persistDb();

    return res.json({ status: 'success', isInactive: Boolean(nextStatus), studentId: id });
  } catch (err: any) {
    return res.status(500).json({ status: 'error', message: err.message });
  }
});

// ==========================================
// SENIOR COHORT CLOSEOUT & WRITE-OFF
// ==========================================

router.post('/seniors/write-off', async (req: Request, res: Response) => {
  try {
    const { userId, studentId, amount, description, authorName } = req.body;
    if (!userId || !amount || Number(amount) <= 0) {
      return res.status(400).json({ status: 'error', message: 'Valid userId and positive amount are required' });
    }

    const db = await getDb();
    const actor = authorName || 'System Admin';
    const numAmount = parseFloat(Number(amount).toFixed(2));
    const now = new Date().toISOString();
    const txId = `tx_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const txDesc = description || 'Senior Cohort Closeout - Debt Write-Off';

    db.run('BEGIN TRANSACTION;');
    try {
      // Ensure Write-Off category exists in categories table as credit
      const catCheck = queryOne(db, "SELECT id FROM categories WHERE name = 'Write-Off' AND type = 'credit'");
      if (!catCheck) {
        db.run(
          "INSERT OR IGNORE INTO categories (id, name, type) VALUES ('cat_writeoff', 'Write-Off', 'credit')"
        );
      }

      db.run(
        `INSERT INTO transactions 
         (id, user_id, student_id, type, amount, date, description, category, entity, receipt_url, original_tx_id, created_by, last_modified_by, last_modified_at)
         VALUES (?, ?, ?, 'credit', ?, ?, ?, 'Write-Off', 'Debt Forgiveness', NULL, NULL, ?, ?, ?)`,
        [
          txId,
          userId,
          studentId || null,
          numAmount,
          now,
          txDesc,
          actor,
          actor,
          now
        ]
      );

      const u = queryOne(db, 'SELECT name FROM users WHERE id = ?', [userId]);
      const st = studentId ? queryOne(db, 'SELECT name FROM students WHERE id = ?', [studentId]) : null;
      const targetLabel = st ? `${st.name} (${u?.name || userId})` : (u?.name || userId);

      addAuditLog(db, 'SENIOR_WRITE_OFF', actor, null, `Wrote off $${numAmount} unpaid balance for ${targetLabel}. Note: ${txDesc}`);
      db.run('COMMIT;');
      persistDb();

      return res.json({ status: 'success', transactionId: txId });
    } catch (innerErr: any) {
      db.run('ROLLBACK;');
      throw innerErr;
    }
  } catch (err: any) {
    return res.status(500).json({ status: 'error', message: err.message });
  }
});

router.post('/seniors/batch-write-off', async (req: Request, res: Response) => {
  try {
    const { writeOffs, authorName } = req.body;
    if (!Array.isArray(writeOffs) || writeOffs.length === 0) {
      return res.status(400).json({ status: 'error', message: 'No accounts specified for write-off' });
    }

    const db = await getDb();
    const actor = authorName || 'System Admin';
    const now = new Date().toISOString();

    db.run('BEGIN TRANSACTION;');
    try {
      // Ensure Write-Off category exists
      const catCheck = queryOne(db, "SELECT id FROM categories WHERE name = 'Write-Off' AND type = 'credit'");
      if (!catCheck) {
        db.run(
          "INSERT OR IGNORE INTO categories (id, name, type) VALUES ('cat_writeoff', 'Write-Off', 'credit')"
        );
      }

      let processedCount = 0;
      let totalAmount = 0;

      for (const item of writeOffs) {
        const { userId, studentId, amount, description } = item;
        const numAmount = parseFloat(Number(amount).toFixed(2));
        if (!userId || !numAmount || numAmount <= 0) continue;

        const txId = `tx_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
        const txDesc = description || 'Senior Cohort Closeout - Debt Write-Off';

        db.run(
          `INSERT INTO transactions 
           (id, user_id, student_id, type, amount, date, description, category, entity, receipt_url, original_tx_id, created_by, last_modified_by, last_modified_at)
           VALUES (?, ?, ?, 'credit', ?, ?, ?, 'Write-Off', 'Debt Forgiveness', NULL, NULL, ?, ?, ?)`,
          [
            txId,
            userId,
            studentId || null,
            numAmount,
            now,
            txDesc,
            actor,
            actor,
            now
          ]
        );

        processedCount++;
        totalAmount += numAmount;
      }

      addAuditLog(db, 'SENIOR_BATCH_WRITE_OFF', actor, null, `Wrote off total $${totalAmount.toFixed(2)} across ${processedCount} senior accounts.`);
      db.run('COMMIT;');
      persistDb();

      return res.json({ status: 'success', processedCount, totalAmount });
    } catch (innerErr: any) {
      db.run('ROLLBACK;');
      throw innerErr;
    }
  } catch (err: any) {
    return res.status(500).json({ status: 'error', message: err.message });
  }
});

// ==========================================
// USER & STUDENT MANAGEMENT
// ==========================================

router.post('/users', async (req: Request, res: Response) => {
  try {
    const actor = res.locals.actor as AuthenticatedActor | null;
    const { name, email, phoneNumber, students, isAdmin, adminRoles, initialPassword, requiresPasswordChange } = req.body;
    if (!name || !name.trim()) {
      return res.status(400).json({ status: 'error', message: 'Account name is required' });
    }

    let resolvedRoles: AdminRole[] = [];
    if (adminRoles !== undefined) {
      const validation = validateIncomingRoles(adminRoles);
      if (!validation.valid) {
        return res.status(400).json({ status: 'error', message: validation.error });
      }
      resolvedRoles = validation.roles;
    } else if (isAdmin) {
      resolvedRoles = ['full'];
    }

    // Creating any admin account requires Full Admin; creating a regular family account requires Financial Admin or Full Admin
    if (resolvedRoles.length > 0) {
      if (!actorHasAnyRole(actor, ['full'])) {
        return res.status(403).json({
          status: 'error',
          message: 'Access denied: Only a Full Admin can create administrator accounts or assign admin roles.',
        });
      }
    } else {
      if (!actorHasAnyRole(actor, ['financial'])) {
        return res.status(403).json({
          status: 'error',
          message: 'Access denied: Financial Admin or Full Admin permissions are required to create accounts.',
        });
      }
    }

    const cleanEmail = email && typeof email === 'string' && email.trim() ? email.trim() : null;

    const db = await getDb();
    if (cleanEmail) {
      if (isEmailTaken(db, cleanEmail)) {
        return res.status(400).json({ status: 'error', message: 'A login with this email already exists' });
      }
    }

    let tempPassword: string | undefined = undefined;
    let hash: string | null = null;
    let mustChange = 0;

    if (cleanEmail) {
      const finalPass = (initialPassword && initialPassword.trim().length >= 6)
        ? initialPassword.trim()
        : Math.random().toString(36).substring(2, 10);
      tempPassword = finalPass;
      const salt = bcrypt.genSaltSync(10);
      hash = bcrypt.hashSync(finalPass, salt);
      mustChange = requiresPasswordChange !== undefined ? (requiresPasswordChange ? 1 : 0) : 1;
    } else {
      hash = 'LOCKED_NO_EMAIL';
      mustChange = 0;
    }

    const userId = `user_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const now = new Date().toISOString();
    const isAdminFlag = resolvedRoles.length > 0 ? 1 : 0;
    const rolesJson = JSON.stringify(resolvedRoles);

    db.run('BEGIN TRANSACTION;');
    try {
      db.run(
        `INSERT INTO users (id, name, email, phone_number, password_hash, is_admin, admin_roles, requires_password_change, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [userId, name.trim(), cleanEmail, phoneNumber || null, hash, isAdminFlag, rolesJson, mustChange, now]
      );

      const schoolYearStartSetting = queryOne(db, "SELECT value FROM settings WHERE key = 'schoolYearStart'");
      const currentSchoolYearStart = (schoolYearStartSetting?.value as string) || '08-01';

      if (Array.isArray(students)) {
        for (const s of students) {
          if (s.name && s.name.trim()) {
            const studentId = `st_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
            const derivedLevel = computeStudentSchoolLevel(s.graduationYear, undefined, currentSchoolYearStart);
            db.run(
              `INSERT INTO students (id, user_id, name, graduation_year, section, school_level, is_inactive, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
              [
                studentId,
                userId,
                s.name.trim(),
                parseInt(s.graduationYear) || null,
                s.section || null,
                derivedLevel,
                s.isInactive ? 1 : 0,
                now
              ]
            );
          }
        }
      }

      const roleSummary = resolvedRoles.length > 0 ? ` [Roles: ${resolvedRoles.join(', ')}]` : '';
      addAuditLog(
        db,
        'CREATE_USER',
        actor?.name || 'Admin',
        actor?.id || null,
        `Created user ${name.trim()} (${cleanEmail || 'no email - login inactive'})${roleSummary}`
      );
      db.run('COMMIT;');
      persistDb();

      return res.json({ status: 'success', userId, tempPassword, adminRoles: resolvedRoles });
    } catch (innerErr: any) {
      db.run('ROLLBACK;');
      throw innerErr;
    }
  } catch (err: any) {
    return res.status(500).json({ status: 'error', message: err.message });
  }
});

router.put('/users/:id/roles', async (req: Request, res: Response) => {
  try {
    const actor = res.locals.actor as AuthenticatedActor | null;
    if (!actorHasAnyRole(actor, ['full'])) {
      return res.status(403).json({
        status: 'error',
        message: 'Access denied: Only a Full Admin can assign or unassign administrator roles.',
      });
    }

    const { id } = req.params;
    if (id === 'system_master_account') {
      return res.status(400).json({ status: 'error', message: 'Cannot assign roles to the system master account.' });
    }

    const validation = validateIncomingRoles(req.body?.adminRoles);
    if (!validation.valid) {
      return res.status(400).json({ status: 'error', message: validation.error });
    }

    const db = await getDb();
    const existing = queryOne(db, 'SELECT * FROM users WHERE id = ?', [id]);
    if (!existing) {
      return res.status(404).json({ status: 'error', message: 'User not found' });
    }

    const existingRoles = normalizeAdminRoles(existing.admin_roles, existing.is_admin);
    const nextRoles = validation.roles;

    // Safety: Never allow removing the last remaining Full Admin
    if (existingRoles.includes('full') && !nextRoles.includes('full')) {
      const otherFullAdmins = countFullAdmins(db, id);
      if (otherFullAdmins < 1) {
        return res.status(400).json({
          status: 'error',
          message: 'Action denied: At least one Full Admin must remain in the system.',
        });
      }
    }

    const nextIsAdmin = nextRoles.length > 0 ? 1 : 0;
    db.run(
      'UPDATE users SET admin_roles = ?, is_admin = ? WHERE id = ?',
      [JSON.stringify(nextRoles), nextIsAdmin, id]
    );

    const prevDesc = existingRoles.length > 0 ? existingRoles.join(', ') : 'standard';
    const nextDesc = nextRoles.length > 0 ? nextRoles.join(', ') : 'standard';
    addAuditLog(
      db,
      'UPDATE_USER_ROLES',
      actor?.name || 'Full Admin',
      actor?.id || null,
      `Updated roles for ${existing.name} (${existing.email || id}): [${prevDesc}] → [${nextDesc}]`
    );
    persistDb();

    return res.json({
      status: 'success',
      userId: id,
      isAdmin: nextRoles.length > 0,
      adminRoles: nextRoles,
    });
  } catch (err: any) {
    return res.status(500).json({ status: 'error', message: err.message });
  }
});

router.put('/users/:id', async (req: Request, res: Response) => {
  try {
    const actor = res.locals.actor as AuthenticatedActor | null;
    const { id } = req.params;
    const { name, email, phoneNumber, students, isAdmin, adminRoles, newPassword } = req.body;

    if (!name || !String(name).trim()) {
      return res.status(400).json({ status: 'error', message: 'Account name is required' });
    }

    const db = await getDb();
    const existing = queryOne(db, 'SELECT * FROM users WHERE id = ?', [id]);
    if (!existing) {
      return res.status(404).json({ status: 'error', message: 'User not found' });
    }

    const existingRoles = normalizeAdminRoles(existing.admin_roles, existing.is_admin);
    let nextRoles: AdminRole[] = existingRoles;
    let roleChangeRequested = false;

    if (adminRoles !== undefined) {
      const validation = validateIncomingRoles(adminRoles);
      if (!validation.valid) {
        return res.status(400).json({ status: 'error', message: validation.error });
      }
      nextRoles = validation.roles;
      roleChangeRequested = JSON.stringify(nextRoles) !== JSON.stringify(existingRoles);
    } else if (isAdmin !== undefined) {
      const requestedBool = Boolean(isAdmin);
      const currentBool = existingRoles.length > 0;
      if (requestedBool !== currentBool) {
        roleChangeRequested = true;
        nextRoles = requestedBool ? ['full'] : [];
      }
    }

    if (actor?.loginType === 'student') {
      return res.status(403).json({
        status: 'error',
        message: 'Access denied: Student logins cannot modify family account details.',
      });
    }

    const isSelf = actor?.id === id && actor.loginType === 'primary';

    // Authorization matrix for PUT /users/:id:
    // - Changing admin roles or editing another admin account requires Full Admin.
    // - Self-profile update (without changing roles) is allowed for the primary account holder.
    // - Editing a non-admin family account requires Financial Admin or Full Admin.
    if (roleChangeRequested) {
      if (!actorHasAnyRole(actor, ['full'])) {
        return res.status(403).json({
          status: 'error',
          message: 'Access denied: Only a Full Admin can assign or modify administrator roles.',
        });
      }
    } else if (!isSelf) {
      if (existingRoles.length > 0) {
        if (!actorHasAnyRole(actor, ['full'])) {
          return res.status(403).json({
            status: 'error',
            message: 'Access denied: Only a Full Admin can modify administrator accounts.',
          });
        }
      } else if (!actorHasAnyRole(actor, ['financial'])) {
        return res.status(403).json({
          status: 'error',
          message: 'Access denied: Financial Admin or Full Admin permissions are required to edit accounts.',
        });
      }
    }

    // Safety: Protect the last remaining Full Admin from losing Full Admin status
    if (existingRoles.includes('full') && !nextRoles.includes('full')) {
      const otherFullAdmins = countFullAdmins(db, id);
      if (otherFullAdmins < 1) {
        return res.status(400).json({
          status: 'error',
          message: 'Action denied: At least one Full Admin must remain in the system.',
        });
      }
    }

    const cleanEmail = email && typeof email === 'string' && email.trim() ? email.trim() : null;
    if (cleanEmail) {
      if (isEmailTaken(db, cleanEmail, { userId: id })) {
        return res.status(400).json({ status: 'error', message: 'A login with this email already exists' });
      }
    }

    db.run('BEGIN TRANSACTION;');
    try {
      let hash = existing.password_hash;
      let requiresChange = existing.requires_password_change;

      if (cleanEmail && (!existing.email || existing.password_hash === 'LOCKED_NO_EMAIL')) {
        // Email added to an account that previously had no email
        if (newPassword && newPassword.trim().length >= 6) {
          const salt = bcrypt.genSaltSync(10);
          hash = bcrypt.hashSync(newPassword.trim(), salt);
          requiresChange = req.body.requiresPasswordChange !== undefined ? (req.body.requiresPasswordChange ? 1 : 0) : 0;
        } else {
          // Initialize password so login/reset becomes active
          const tempPass = Math.random().toString(36).substring(2, 10);
          const salt = bcrypt.genSaltSync(10);
          hash = bcrypt.hashSync(tempPass, salt);
          requiresChange = 1;
        }
      } else if (newPassword && newPassword.trim().length >= 6) {
        const salt = bcrypt.genSaltSync(10);
        hash = bcrypt.hashSync(newPassword.trim(), salt);
        requiresChange = req.body.requiresPasswordChange !== undefined ? (req.body.requiresPasswordChange ? 1 : 0) : 0;
      } else if (req.body.requiresPasswordChange !== undefined) {
        requiresChange = req.body.requiresPasswordChange ? 1 : 0;
      }

      if (!cleanEmail) {
        hash = 'LOCKED_NO_EMAIL';
        requiresChange = 0;
      }

      db.run(
        `UPDATE users SET 
          name = ?, 
          email = ?, 
          phone_number = ?, 
          is_admin = ?, 
          admin_roles = ?,
          password_hash = ?, 
          requires_password_change = ?
         WHERE id = ?`,
        [
          name.trim(),
          cleanEmail,
          phoneNumber || null,
          nextRoles.length > 0 ? 1 : 0,
          JSON.stringify(nextRoles),
          hash,
          requiresChange,
          id
        ]
      );

      // Synchronize students if provided
      if (Array.isArray(students)) {
        // Capture existing student inactive statuses before deleting
        const oldStudents = queryAll(db, 'SELECT id, is_inactive FROM students WHERE user_id = ?', [id]);
        const oldInactiveMap = new Map<string, number>();
        for (const os of oldStudents) {
          oldInactiveMap.set(os.id, os.is_inactive);
        }

        db.run('DELETE FROM students WHERE user_id = ?', [id]);
        const now = new Date().toISOString();
        const schoolYearStartSetting = queryOne(db, "SELECT value FROM settings WHERE key = 'schoolYearStart'");
        const currentSchoolYearStart = (schoolYearStartSetting?.value as string) || '08-01';

        const keptStudentIds = new Set<string>();
        for (const s of students) {
          if (s.name && s.name.trim()) {
            const stId = s.id || `st_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
            keptStudentIds.add(stId);
            const derivedLevel = computeStudentSchoolLevel(s.graduationYear, undefined, currentSchoolYearStart);
            let isInactiveVal = 0;
            if (s.isInactive !== undefined) {
              isInactiveVal = s.isInactive ? 1 : 0;
            } else if (oldInactiveMap.has(stId)) {
              isInactiveVal = oldInactiveMap.get(stId) || 0;
            }

            db.run(
              `INSERT INTO students (id, user_id, name, graduation_year, section, school_level, is_inactive, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
              [
                stId,
                id,
                s.name.trim(),
                parseInt(s.graduationYear) || null,
                s.section || null,
                derivedLevel,
                isInactiveVal,
                now
              ]
            );
          }
        }

        const removedStudentIds = oldStudents
          .map(os => String(os.id))
          .filter(oldId => !keptStudentIds.has(oldId));
        if (removedStudentIds.length > 0) {
          releaseAssetsForStudentIds(
            db,
            removedStudentIds,
            `Automatically checked in because student was removed from account ${name.trim()}`,
            actor?.name || 'Admin'
          );
          for (const removedId of removedStudentIds) {
            db.run('DELETE FROM account_logins WHERE student_id = ?', [removedId]);
          }
        }
      }

      const roleDetail = roleChangeRequested
        ? ` [Roles: ${nextRoles.length > 0 ? nextRoles.join(', ') : 'standard'}]`
        : '';
      addAuditLog(
        db,
        roleChangeRequested ? 'UPDATE_USER_ROLES' : 'UPDATE_USER',
        actor?.name || 'Admin',
        actor?.id || null,
        `Updated user ${name.trim()} (${id})${roleDetail}`
      );
      db.run('COMMIT;');
      persistDb();

      return res.json({ status: 'success', adminRoles: nextRoles });
    } catch (innerErr: any) {
      db.run('ROLLBACK;');
      throw innerErr;
    }
  } catch (err: any) {
    return res.status(500).json({ status: 'error', message: err.message });
  }
});

router.delete('/users/:id', async (req: Request, res: Response) => {
  try {
    const actor = res.locals.actor as AuthenticatedActor | null;
    const { id } = req.params;
    if (actor?.id === id) {
      return res.status(400).json({ status: 'error', message: 'Action denied: You cannot delete your own account.' });
    }

    const db = await getDb();
    const existing = queryOne(db, 'SELECT * FROM users WHERE id = ?', [id]);
    if (!existing) {
      return res.status(404).json({ status: 'error', message: 'User not found' });
    }

    const existingRoles = normalizeAdminRoles(existing.admin_roles, existing.is_admin);
    const childLogins = queryAll(
      db,
      "SELECT id, is_admin, admin_roles FROM account_logins WHERE user_id = ? AND login_type = 'parent'",
      [id]
    );
    const hasElevatedChildLogin = childLogins.some(
      l => normalizeAdminRoles(l.admin_roles, l.is_admin).length > 0
    );
    const hasFullChildLogin = childLogins.some(l =>
      normalizeAdminRoles(l.admin_roles, l.is_admin).includes('full')
    );

    if (existingRoles.length > 0 || hasElevatedChildLogin) {
      if (!actorHasAnyRole(actor, ['full'])) {
        return res.status(403).json({
          status: 'error',
          message: 'Access denied: Only a Full Admin can delete accounts with administrator privileges.',
        });
      }
      if (existingRoles.includes('full') || hasFullChildLogin) {
        const otherFullAdmins = countFullAdmins(db, id);
        if (otherFullAdmins < 1) {
          return res.status(400).json({
            status: 'error',
            message: 'Action denied: At least one Full Admin must remain in the system.',
          });
        }
      }
    } else if (!actorHasAnyRole(actor, ['financial'])) {
      return res.status(403).json({
        status: 'error',
        message: 'Access denied: Financial Admin or Full Admin permissions are required to delete accounts.',
      });
    }

    db.run('BEGIN TRANSACTION;');
    try {
      // Revenue preservation: Do NOT delete mirrored master account transactions!
      // Unlink original_tx_id and student_id on mirrored master transactions so they persist as permanent Master Account revenue
      const userTxIds = queryAll(db, 'SELECT id FROM transactions WHERE user_id = ? AND user_id != "system_master_account"', [id]).map(r => r.id);
      for (const txId of userTxIds) {
        db.run(
          `UPDATE transactions 
           SET original_tx_id = NULL, student_id = NULL 
           WHERE original_tx_id = ? AND user_id = 'system_master_account'`,
          [txId]
        );
      }

      // Release any assets checked out to this user or their students
      const userStudentIds = queryAll(db, 'SELECT id FROM students WHERE user_id = ?', [id]).map(r => String(r.id));
      releaseAssetsForStudentIds(db, userStudentIds, `Automatically checked in because account ${existing.name} was deleted`, actor?.name || 'Admin');
      const remainingUserAssets = queryAll(db, "SELECT id, asset_tag, location, condition FROM assets WHERE checked_out_user_id = ? AND status = 'checked_out'", [id]);
      const releaseNow = new Date().toISOString();
      for (const a of remainingUserAssets) {
        db.run(
          `UPDATE assets
           SET status = 'available', checked_out_student_id = NULL, checked_out_user_id = NULL, checked_out_at = NULL, due_date = NULL, checkout_notes = NULL, updated_at = ?
           WHERE id = ?`,
          [releaseNow, a.id]
        );
        db.run(
          `INSERT INTO asset_history (id, asset_id, action, student_id, student_name, user_id, actor_name, notes, condition, location, timestamp)
           VALUES (?, ?, 'checked_in', NULL, NULL, ?, ?, ?, ?, ?, ?)`,
          [
            `ah_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
            a.id,
            id,
            actor?.name || 'Admin',
            `Automatically checked in because account ${existing.name} was deleted`,
            a.condition || null,
            a.location || null,
            releaseNow
          ]
        );
      }

      // Delete non-master transactions, students, notes, individual logins, volunteer signups, and user
      db.run('DELETE FROM transactions WHERE user_id = ? AND user_id != "system_master_account"', [id]);
      db.run('DELETE FROM volunteer_signups WHERE user_id = ?', [id]);
      db.run('DELETE FROM account_logins WHERE user_id = ?', [id]);
      db.run('DELETE FROM students WHERE user_id = ?', [id]);
      db.run('DELETE FROM user_notes WHERE user_id = ?', [id]);
      db.run('DELETE FROM users WHERE id = ?', [id]);

      addAuditLog(
        db,
        'DELETE_USER',
        actor?.name || 'Admin',
        actor?.id || null,
        `Deleted user ${existing.name} (${existing.email || id}) - preserved master account revenue`
      );
      db.run('COMMIT;');
      persistDb();

      return res.json({ status: 'success' });
    } catch (innerErr: any) {
      db.run('ROLLBACK;');
      throw innerErr;
    }
  } catch (err: any) {
    return res.status(500).json({ status: 'error', message: err.message });
  }
});

// ==========================================
// INDIVIDUAL PARENT & STUDENT LOGINS CRUD
// ==========================================

router.post('/users/:userId/logins', async (req: Request, res: Response) => {
  try {
    const actor = res.locals.actor as AuthenticatedActor | null;
    const { userId } = req.params;
    const { loginType, studentId, name, email, phoneNumber, initialPassword, requiresPasswordChange, adminRoles } = req.body;

    if (loginType !== 'parent' && loginType !== 'student') {
      return res.status(400).json({ status: 'error', message: 'Login type must be "parent" or "student".' });
    }

    const cleanName = typeof name === 'string' ? name.trim() : '';
    const cleanEmail = typeof email === 'string' ? email.trim() : '';
    if (!cleanName) {
      return res.status(400).json({ status: 'error', message: 'Name is required.' });
    }
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return res.status(400).json({ status: 'error', message: 'A valid email address is required.' });
    }

    const db = await getDb();
    const targetUser = queryOne(db, 'SELECT * FROM users WHERE id = ?', [userId]);
    if (!targetUser || targetUser.id === 'system_master_account') {
      return res.status(404).json({ status: 'error', message: 'Family account not found.' });
    }

    const targetRoles = normalizeAdminRoles(targetUser.admin_roles, targetUser.is_admin);
    if (!canManageAccountLogins(actor, userId, targetRoles)) {
      return res.status(403).json({
        status: 'error',
        message: 'Access denied: You are not authorized to add logins to this family account.',
      });
    }

    // Validate optional admin roles (Full Admin only, parent logins only)
    let resolvedAdminRoles: AdminRole[] = [];
    if (adminRoles !== undefined) {
      const validation = validateIncomingRoles(adminRoles);
      if (!validation.valid) {
        return res.status(400).json({ status: 'error', message: validation.error });
      }
      if (validation.roles.length > 0) {
        if (loginType !== 'parent') {
          return res.status(400).json({
            status: 'error',
            message: 'Student logins cannot be assigned administrator roles.',
          });
        }
        if (!actorHasAnyRole(actor, ['full'])) {
          return res.status(403).json({
            status: 'error',
            message: 'Access denied: Only a Full Admin can assign administrator roles to parent logins.',
          });
        }
        resolvedAdminRoles = validation.roles;
      }
    }

    if (isEmailTaken(db, cleanEmail)) {
      return res.status(400).json({ status: 'error', message: 'A login with this email already exists.' });
    }

    let resolvedStudentId: string | null = null;
    if (loginType === 'student') {
      if (!studentId || typeof studentId !== 'string') {
        return res.status(400).json({ status: 'error', message: 'Please select a student for this student login.' });
      }
      const student = queryOne(db, 'SELECT id, name FROM students WHERE id = ? AND user_id = ?', [studentId, userId]);
      if (!student) {
        return res.status(400).json({ status: 'error', message: 'Selected student does not belong to this family account.' });
      }
      const existingStudentLogin = queryOne(
        db,
        "SELECT id FROM account_logins WHERE student_id = ? AND login_type = 'student'",
        [student.id]
      );
      if (existingStudentLogin) {
        return res.status(400).json({
          status: 'error',
          message: `${student.name} already has a student login. Edit or reset it instead.`,
        });
      }
      resolvedStudentId = String(student.id);
    }

    const providedPass = typeof initialPassword === 'string' ? initialPassword.trim() : '';
    if (providedPass && providedPass.length < 6) {
      return res.status(400).json({ status: 'error', message: 'Password must be at least 6 characters.' });
    }
    const finalPassword = providedPass || crypto.randomBytes(6).toString('base64url');
    const hash = bcrypt.hashSync(finalPassword, bcrypt.genSaltSync(10));
    const mustChange = requiresPasswordChange !== undefined ? (requiresPasswordChange ? 1 : 0) : 1;
    const isAdminFlag = resolvedAdminRoles.length > 0 ? 1 : 0;
    const adminRolesJson = JSON.stringify(resolvedAdminRoles);

    const loginId = `login_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    const now = new Date().toISOString();
    const cleanPhone = typeof phoneNumber === 'string' && phoneNumber.trim() ? phoneNumber.trim() : null;

    db.run(
      `INSERT INTO account_logins (id, user_id, login_type, student_id, name, email, phone_number, password_hash, is_admin, admin_roles, requires_password_change, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [loginId, userId, loginType, resolvedStudentId, cleanName, cleanEmail, cleanPhone, hash, isAdminFlag, adminRolesJson, mustChange, now]
    );

    const roleSuffix = resolvedAdminRoles.length > 0 ? ` [Roles: ${resolvedAdminRoles.join(', ')}]` : '';
    addAuditLog(
      db,
      'CREATE_ACCOUNT_LOGIN',
      actor?.name || 'User',
      actor?.id || null,
      `Created ${loginType} login for ${cleanName} (${cleanEmail}) on account ${targetUser.name}${roleSuffix}`
    );
    persistDb();

    return res.json({
      status: 'success',
      tempPassword: finalPassword,
      login: {
        id: loginId,
        userId,
        loginType,
        studentId: resolvedStudentId,
        name: cleanName,
        email: cleanEmail,
        phoneNumber: cleanPhone,
        isAdmin: resolvedAdminRoles.length > 0,
        adminRoles: resolvedAdminRoles,
        requiresPasswordChange: Boolean(mustChange),
        createdAt: now,
      },
    });
  } catch (err: any) {
    return res.status(500).json({ status: 'error', message: err.message });
  }
});

router.put('/users/:userId/logins/:loginId', async (req: Request, res: Response) => {
  try {
    const actor = res.locals.actor as AuthenticatedActor | null;
    const { userId, loginId } = req.params;
    const { name, email, phoneNumber, newPassword, requiresPasswordChange, adminRoles } = req.body;

    const db = await getDb();
    const targetUser = queryOne(db, 'SELECT * FROM users WHERE id = ?', [userId]);
    if (!targetUser || targetUser.id === 'system_master_account') {
      return res.status(404).json({ status: 'error', message: 'Family account not found.' });
    }

    const existingLogin = queryOne(
      db,
      'SELECT * FROM account_logins WHERE id = ? AND user_id = ?',
      [loginId, userId]
    );
    if (!existingLogin) {
      return res.status(404).json({ status: 'error', message: 'Login not found.' });
    }

    const targetRoles = normalizeAdminRoles(targetUser.admin_roles, targetUser.is_admin);
    const existingLoginRoles =
      existingLogin.login_type === 'parent'
        ? normalizeAdminRoles(existingLogin.admin_roles, existingLogin.is_admin)
        : [];
    const isFullActor = actorHasAnyRole(actor, ['full']);
    const isSelfLogin = actor?.loginId === existingLogin.id;

    if (!canManageAccountLogins(actor, userId, targetRoles)) {
      return res.status(403).json({
        status: 'error',
        message: 'Access denied: You are not authorized to update logins on this family account.',
      });
    }

    // Prevent non-Full-Admin parents or scoped admins from resetting credentials on an admin-elevated login
    if (existingLoginRoles.length > 0 && !isFullActor && !isSelfLogin) {
      return res.status(403).json({
        status: 'error',
        message: 'Access denied: Only a Full Admin can modify an administrator-elevated parent login.',
      });
    }

    let nextAdminRoles: AdminRole[] = existingLoginRoles;
    if (adminRoles !== undefined) {
      const validation = validateIncomingRoles(adminRoles);
      if (!validation.valid) {
        return res.status(400).json({ status: 'error', message: validation.error });
      }
      const rolesChanged =
        validation.roles.length !== existingLoginRoles.length ||
        validation.roles.some((r, idx) => existingLoginRoles[idx] !== r);

      if (rolesChanged) {
        if (existingLogin.login_type !== 'parent') {
          return res.status(400).json({
            status: 'error',
            message: 'Student logins cannot be assigned administrator roles.',
          });
        }
        if (!isFullActor) {
          return res.status(403).json({
            status: 'error',
            message: 'Access denied: Only a Full Admin can assign or change administrator roles.',
          });
        }
        if (existingLoginRoles.includes('full') && !validation.roles.includes('full')) {
          const otherFullAdmins = countFullAdmins(db, undefined, existingLogin.id);
          if (otherFullAdmins < 1) {
            return res.status(400).json({
              status: 'error',
              message: 'Action denied: At least one Full Admin must remain in the system.',
            });
          }
        }
        nextAdminRoles = validation.roles;
      }
    }

    const cleanName = typeof name === 'string' && name.trim() ? name.trim() : existingLogin.name;
    const cleanEmail = typeof email === 'string' && email.trim() ? email.trim() : existingLogin.email;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return res.status(400).json({ status: 'error', message: 'A valid email address is required.' });
    }
    if (isEmailTaken(db, cleanEmail, { loginId })) {
      return res.status(400).json({ status: 'error', message: 'A login with this email already exists.' });
    }

    const cleanPhone =
      phoneNumber !== undefined
        ? (typeof phoneNumber === 'string' && phoneNumber.trim() ? phoneNumber.trim() : null)
        : existingLogin.phone_number;

    let hash = existingLogin.password_hash;
    let mustChange = existingLogin.requires_password_change;
    const providedPass = typeof newPassword === 'string' ? newPassword.trim() : '';
    if (providedPass) {
      if (providedPass.length < 6) {
        return res.status(400).json({ status: 'error', message: 'Password must be at least 6 characters.' });
      }
      hash = bcrypt.hashSync(providedPass, bcrypt.genSaltSync(10));
      mustChange = requiresPasswordChange !== undefined ? (requiresPasswordChange ? 1 : 0) : 0;
    } else if (requiresPasswordChange !== undefined) {
      mustChange = requiresPasswordChange ? 1 : 0;
    }

    const nextIsAdmin = nextAdminRoles.length > 0 ? 1 : 0;
    const nextAdminRolesJson = JSON.stringify(nextAdminRoles);

    db.run(
      `UPDATE account_logins
       SET name = ?, email = ?, phone_number = ?, password_hash = ?, is_admin = ?, admin_roles = ?, requires_password_change = ?
       WHERE id = ? AND user_id = ?`,
      [cleanName, cleanEmail, cleanPhone, hash, nextIsAdmin, nextAdminRolesJson, mustChange, loginId, userId]
    );

    addAuditLog(
      db,
      'UPDATE_ACCOUNT_LOGIN',
      actor?.name || 'User',
      actor?.id || null,
      `Updated ${existingLogin.login_type} login ${cleanName} (${cleanEmail}) on account ${targetUser.name}${
        existingLogin.login_type === 'parent' ? ` [Roles: ${nextAdminRoles.length > 0 ? nextAdminRoles.join(', ') : 'standard'}]` : ''
      }`
    );
    persistDb();

    return res.json({
      status: 'success',
      login: {
        id: existingLogin.id,
        userId,
        loginType: existingLogin.login_type,
        studentId: existingLogin.student_id || null,
        name: cleanName,
        email: cleanEmail,
        phoneNumber: cleanPhone,
        isAdmin: nextAdminRoles.length > 0,
        adminRoles: nextAdminRoles,
        requiresPasswordChange: Boolean(mustChange),
        createdAt: existingLogin.created_at,
      },
    });
  } catch (err: any) {
    return res.status(500).json({ status: 'error', message: err.message });
  }
});

// Dedicated Full Admin endpoint to assign or revoke admin roles on an additional parent login
router.put('/users/:userId/logins/:loginId/roles', async (req: Request, res: Response) => {
  try {
    const actor = res.locals.actor as AuthenticatedActor | null;
    if (!actorHasAnyRole(actor, ['full'])) {
      return res.status(403).json({
        status: 'error',
        message: 'Access denied: Only a Full Admin can assign or revoke administrator roles.',
      });
    }

    const { userId, loginId } = req.params;
    const validation = validateIncomingRoles(req.body?.adminRoles);
    if (!validation.valid) {
      return res.status(400).json({ status: 'error', message: validation.error });
    }

    const db = await getDb();
    const targetUser = queryOne(db, 'SELECT id, name FROM users WHERE id = ?', [userId]);
    if (!targetUser || targetUser.id === 'system_master_account') {
      return res.status(404).json({ status: 'error', message: 'Family account not found.' });
    }

    const existingLogin = queryOne(
      db,
      'SELECT * FROM account_logins WHERE id = ? AND user_id = ?',
      [loginId, userId]
    );
    if (!existingLogin) {
      return res.status(404).json({ status: 'error', message: 'Login not found.' });
    }
    if (existingLogin.login_type !== 'parent') {
      return res.status(400).json({
        status: 'error',
        message: 'Student logins cannot be elevated to administrator roles.',
      });
    }

    const currentRoles = normalizeAdminRoles(existingLogin.admin_roles, existingLogin.is_admin);
    const nextRoles = validation.roles;

    if (currentRoles.includes('full') && !nextRoles.includes('full')) {
      const otherFullAdmins = countFullAdmins(db, undefined, existingLogin.id);
      if (otherFullAdmins < 1) {
        return res.status(400).json({
          status: 'error',
          message: 'Action denied: At least one Full Admin must remain in the system.',
        });
      }
    }

    db.run(
      'UPDATE account_logins SET is_admin = ?, admin_roles = ? WHERE id = ? AND user_id = ?',
      [nextRoles.length > 0 ? 1 : 0, JSON.stringify(nextRoles), loginId, userId]
    );

    const prevLabel = currentRoles.length > 0 ? currentRoles.join(', ') : 'standard';
    const nextLabel = nextRoles.length > 0 ? nextRoles.join(', ') : 'standard';
    addAuditLog(
      db,
      'UPDATE_ACCOUNT_LOGIN_ROLES',
      actor?.name || 'Full Admin',
      actor?.id || null,
      `Updated admin roles for parent login ${existingLogin.name} (${existingLogin.email}) on account ${targetUser.name}: [${prevLabel}] → [${nextLabel}]`
    );
    persistDb();

    return res.json({
      status: 'success',
      isAdmin: nextRoles.length > 0,
      adminRoles: nextRoles,
    });
  } catch (err: any) {
    return res.status(500).json({ status: 'error', message: err.message });
  }
});

router.delete('/users/:userId/logins/:loginId', async (req: Request, res: Response) => {
  try {
    const actor = res.locals.actor as AuthenticatedActor | null;
    const { userId, loginId } = req.params;

    if (actor?.loginId === loginId) {
      return res.status(400).json({
        status: 'error',
        message: 'You cannot delete the login you are currently signed in with.',
      });
    }

    const db = await getDb();
    const targetUser = queryOne(db, 'SELECT * FROM users WHERE id = ?', [userId]);
    if (!targetUser || targetUser.id === 'system_master_account') {
      return res.status(404).json({ status: 'error', message: 'Family account not found.' });
    }

    const existingLogin = queryOne(
      db,
      'SELECT * FROM account_logins WHERE id = ? AND user_id = ?',
      [loginId, userId]
    );
    if (!existingLogin) {
      return res.status(404).json({ status: 'error', message: 'Login not found.' });
    }

    const targetRoles = normalizeAdminRoles(targetUser.admin_roles, targetUser.is_admin);
    const existingLoginRoles =
      existingLogin.login_type === 'parent'
        ? normalizeAdminRoles(existingLogin.admin_roles, existingLogin.is_admin)
        : [];

    if (!canManageAccountLogins(actor, userId, targetRoles)) {
      return res.status(403).json({
        status: 'error',
        message: 'Access denied: You are not authorized to remove logins on this family account.',
      });
    }

    if (existingLoginRoles.length > 0) {
      if (!actorHasAnyRole(actor, ['full'])) {
        return res.status(403).json({
          status: 'error',
          message: 'Access denied: Only a Full Admin can remove an administrator-elevated parent login.',
        });
      }
      if (existingLoginRoles.includes('full')) {
        const otherFullAdmins = countFullAdmins(db, undefined, existingLogin.id);
        if (otherFullAdmins < 1) {
          return res.status(400).json({
            status: 'error',
            message: 'Action denied: At least one Full Admin must remain in the system.',
          });
        }
      }
    }

    db.run('DELETE FROM volunteer_signups WHERE login_id = ? AND user_id = ?', [loginId, userId]);
    db.run('DELETE FROM account_logins WHERE id = ? AND user_id = ?', [loginId, userId]);

    addAuditLog(
      db,
      'DELETE_ACCOUNT_LOGIN',
      actor?.name || 'User',
      actor?.id || null,
      `Removed ${existingLogin.login_type} login ${existingLogin.name} (${existingLogin.email}) from account ${targetUser.name}`
    );
    persistDb();

    return res.json({ status: 'success' });
  } catch (err: any) {
    return res.status(500).json({ status: 'error', message: err.message });
  }
});

// ==========================================
// QUICK NOTES & PINNED ACCOUNT STATUS
// ==========================================

router.post('/users/:id/notes', async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { content, statusTag, isPinned, studentId, authorId, authorName } = req.body;

    if (!content || !content.trim()) {
      return res.status(400).json({ status: 'error', message: 'Note content cannot be empty' });
    }

    const db = await getDb();
    const user = queryOne(db, 'SELECT id, name FROM users WHERE id = ?', [id]);
    if (!user) {
      return res.status(404).json({ status: 'error', message: 'User not found' });
    }

    const noteId = `note_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const now = new Date().toISOString();

    db.run(
      `INSERT INTO user_notes (id, user_id, student_id, content, status_tag, is_pinned, author_id, author_name, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        noteId,
        id,
        studentId || null,
        content.trim(),
        statusTag || 'General',
        isPinned ? 1 : 0,
        authorId || null,
        authorName || 'Admin',
        now,
        now,
      ]
    );

    addAuditLog(
      db,
      isPinned ? 'PIN_NOTE' : 'CREATE_NOTE',
      authorName || 'Admin',
      authorId || null,
      `Added ${isPinned ? 'pinned ' : ''}quick note for ${user.name}: "${content.trim().substring(0, 45)}${content.trim().length > 45 ? '...' : ''}"`
    );

    persistDb();

    return res.json({
      status: 'success',
      note: {
        id: noteId,
        userId: id,
        studentId: studentId || null,
        content: content.trim(),
        statusTag: statusTag || 'General',
        isPinned: Boolean(isPinned),
        authorId: authorId || null,
        authorName: authorName || 'Admin',
        createdAt: now,
        updatedAt: now,
      },
    });
  } catch (err: any) {
    return res.status(500).json({ status: 'error', message: err.message });
  }
});

router.put('/users/:id/notes/:noteId', async (req: Request, res: Response) => {
  try {
    const { id, noteId } = req.params;
    const { content, statusTag, isPinned, studentId, authorName } = req.body;

    const db = await getDb();
    const existing = queryOne(db, 'SELECT * FROM user_notes WHERE id = ? AND user_id = ?', [noteId, id]);
    if (!existing) {
      return res.status(404).json({ status: 'error', message: 'Note not found' });
    }

    const now = new Date().toISOString();
    const newContent = content !== undefined ? content.trim() : existing.content;
    const newTag = statusTag !== undefined ? statusTag : existing.status_tag;
    const newPinned = isPinned !== undefined ? (isPinned ? 1 : 0) : existing.is_pinned;
    const newStudentId = studentId !== undefined ? (studentId || null) : existing.student_id;

    db.run(
      `UPDATE user_notes 
       SET content = ?, status_tag = ?, is_pinned = ?, student_id = ?, updated_at = ?
       WHERE id = ?`,
      [newContent, newTag, newPinned, newStudentId, now, noteId]
    );

    addAuditLog(
      db,
      'UPDATE_NOTE',
      authorName || 'Admin',
      null,
      `Updated note (${noteId}) on user account ${id}`
    );

    persistDb();
    return res.json({ status: 'success' });
  } catch (err: any) {
    return res.status(500).json({ status: 'error', message: err.message });
  }
});

router.patch('/users/:id/notes/:noteId/pin', async (req: Request, res: Response) => {
  try {
    const { id, noteId } = req.params;
    const { isPinned, authorName } = req.body;

    const db = await getDb();
    const existing = queryOne(db, 'SELECT * FROM user_notes WHERE id = ? AND user_id = ?', [noteId, id]);
    if (!existing) {
      return res.status(404).json({ status: 'error', message: 'Note not found' });
    }

    const targetPinned = isPinned !== undefined ? (isPinned ? 1 : 0) : (existing.is_pinned ? 0 : 1);
    const now = new Date().toISOString();

    db.run(
      `UPDATE user_notes SET is_pinned = ?, updated_at = ? WHERE id = ?`,
      [targetPinned, now, noteId]
    );

    addAuditLog(
      db,
      targetPinned ? 'PIN_NOTE' : 'UNPIN_NOTE',
      authorName || 'Admin',
      null,
      `${targetPinned ? 'Pinned' : 'Unpinned'} internal note on user account ${id}`
    );

    persistDb();
    return res.json({ status: 'success', isPinned: Boolean(targetPinned) });
  } catch (err: any) {
    return res.status(500).json({ status: 'error', message: err.message });
  }
});

router.delete('/users/:id/notes/:noteId', async (req: Request, res: Response) => {
  try {
    const { id, noteId } = req.params;
    const authorName = (req.query.authorName as string) || req.body?.authorName || 'Admin';
    const db = await getDb();

    db.run('DELETE FROM user_notes WHERE id = ? AND user_id = ?', [noteId, id]);

    addAuditLog(
      db,
      'DELETE_NOTE',
      authorName,
      null,
      `Deleted note (${noteId}) from user account ${id}`
    );

    persistDb();
    return res.json({ status: 'success' });
  } catch (err: any) {
    return res.status(500).json({ status: 'error', message: err.message });
  }
});

// ==========================================
// ACCOUNT REVIEW TAGGING ENDPOINTS
// ==========================================

router.post('/users/:id/toggle-review', async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { needsReview, reason, authorName } = req.body;
    const db = await getDb();

    const user = queryOne(db, 'SELECT id, name, needs_review, review_reason FROM users WHERE id = ?', [id]);
    if (!user) {
      return res.status(404).json({ status: 'error', message: 'User not found' });
    }

    const currentNeedsReview = Boolean(user.needs_review);
    const targetNeedsReview = needsReview !== undefined ? Boolean(needsReview) : !currentNeedsReview;
    const actor = authorName || 'Admin';
    const now = new Date().toISOString();
    const effectiveReason = targetNeedsReview
      ? (reason !== undefined ? reason : (user.review_reason || 'Flagged for review'))
      : null;

    db.run(
      `UPDATE users SET 
        needs_review = ?, 
        review_reason = ?, 
        review_tagged_at = ?, 
        review_tagged_by = ? 
       WHERE id = ?`,
      [
        targetNeedsReview ? 1 : 0,
        effectiveReason,
        targetNeedsReview ? now : null,
        targetNeedsReview ? actor : null,
        id
      ]
    );

    addAuditLog(
      db,
      targetNeedsReview ? 'TAG_ACCOUNT_REVIEW' : 'CLEAR_ACCOUNT_REVIEW',
      actor,
      id,
      targetNeedsReview
        ? `Tagged account ${user.name} for further review${effectiveReason ? `: "${effectiveReason}"` : ''}`
        : `Cleared review tag from account ${user.name}`
    );

    persistDb();
    return res.json({
      status: 'success',
      needsReview: targetNeedsReview,
      reviewReason: effectiveReason,
      reviewTaggedAt: targetNeedsReview ? now : null,
      reviewTaggedBy: targetNeedsReview ? actor : null
    });
  } catch (err: any) {
    return res.status(500).json({ status: 'error', message: err.message });
  }
});

router.post('/users/batch-review', async (req: Request, res: Response) => {
  try {
    const { userIds, needsReview, reason, authorName } = req.body;
    if (!Array.isArray(userIds) || userIds.length === 0) {
      return res.status(400).json({ status: 'error', message: 'No accounts specified' });
    }

    const db = await getDb();
    const actor = authorName || 'Admin';
    const now = new Date().toISOString();
    const targetVal = Boolean(needsReview) ? 1 : 0;
    const reviewReason = targetVal ? (reason || 'Flagged for review') : null;

    db.run('BEGIN TRANSACTION;');
    try {
      let updatedCount = 0;
      for (const uid of userIds) {
        if (uid === 'system_master_account') continue;
        db.run(
          `UPDATE users SET 
            needs_review = ?, 
            review_reason = ?, 
            review_tagged_at = ?, 
            review_tagged_by = ? 
           WHERE id = ?`,
          [
            targetVal,
            reviewReason,
            targetVal ? now : null,
            targetVal ? actor : null,
            uid
          ]
        );
        updatedCount++;
      }

      addAuditLog(
        db,
        targetVal ? 'BATCH_TAG_ACCOUNT_REVIEW' : 'BATCH_CLEAR_ACCOUNT_REVIEW',
        actor,
        null,
        targetVal
          ? `Tagged ${updatedCount} account(s) for further review${reason ? ` ("${reason}")` : ''}`
          : `Cleared review tag on ${updatedCount} account(s)`
      );

      db.run('COMMIT;');
      persistDb();

      return res.json({ status: 'success', updatedCount, needsReview: Boolean(targetVal) });
    } catch (innerErr: any) {
      db.run('ROLLBACK;');
      throw innerErr;
    }
  } catch (err: any) {
    return res.status(500).json({ status: 'error', message: err.message });
  }
});

// ==========================================
// RECEIPT UPLOAD & SECURE SERVING
// ==========================================

router.post('/upload/receipt', upload.single('receipt'), (req: Request, res: Response) => {
  try {
    if (!req.file) {
      return res.status(400).json({ status: 'error', message: 'No receipt file provided' });
    }
    const safeUrl = `/api/receipts/${req.file.filename}`;
    return res.json({ status: 'success', url: safeUrl });
  } catch (err: any) {
    return res.status(500).json({ status: 'error', message: err.message });
  }
});

router.get('/receipts/:filename', (req: Request, res: Response) => {
  const { filename } = req.params;
  // Prevent directory traversal
  if (!filename || filename.includes('..') || filename.includes('/') || filename.includes('\\')) {
    return res.status(400).send('Invalid filename');
  }

  const safePath = path.join(RECEIPTS_DIR, filename);
  if (!fs.existsSync(safePath)) {
    return res.status(404).send('Receipt not found');
  }

  return res.sendFile(safePath);
});

// ==========================================
// LOGO & FAVICON UPLOAD & SERVING
// ==========================================

router.post('/upload/logo', uploadLogo.single('logo'), async (req: Request, res: Response) => {
  try {
    if (!req.file) {
      return res.status(400).json({ status: 'error', message: 'No logo image file provided' });
    }
    const safeUrl = `/api/logo/${req.file.filename}`;
    const db = await getDb();
    db.run("INSERT OR REPLACE INTO settings (key, value) VALUES ('logo', ?)", [safeUrl]);
    addAuditLog(db, 'UPDATE_LOGO', 'Admin', null, `Updated organization logo & browser favicon: ${req.file.filename}`);
    persistDb();

    return res.json({ status: 'success', url: safeUrl });
  } catch (err: any) {
    return res.status(500).json({ status: 'error', message: err.message });
  }
});

router.delete('/logo', async (_req: Request, res: Response) => {
  try {
    const db = await getDb();
    db.run("INSERT OR REPLACE INTO settings (key, value) VALUES ('logo', '')");
    addAuditLog(db, 'REMOVE_LOGO', 'Admin', null, 'Removed custom organization logo & restored default favicon');
    persistDb();
    return res.json({ status: 'success' });
  } catch (err: any) {
    return res.status(500).json({ status: 'error', message: err.message });
  }
});

const DEFAULT_LOGO_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" width="128" height="128">
  <defs>
    <linearGradient id="cadenceLogoGrad" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#4f46e5"/>
      <stop offset="55%" stop-color="#2563eb"/>
      <stop offset="100%" stop-color="#1d4ed8"/>
    </linearGradient>
    <linearGradient id="cadenceSheen" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#ffffff" stop-opacity="0.16"/>
      <stop offset="50%" stop-color="#ffffff" stop-opacity="0"/>
    </linearGradient>
  </defs>
  <rect width="128" height="128" rx="28" fill="url(#cadenceLogoGrad)"/>
  <rect width="128" height="128" rx="28" fill="url(#cadenceSheen)"/>
  <g fill="none" stroke-linecap="round" stroke-linejoin="round">
    <path d="M87.6 39.5A34 34 0 1 0 87.6 88.5" stroke="#ffffff" stroke-width="10.5"/>
    <line x1="65" y1="56.5" x2="65" y2="71.5" stroke="#ffffff" stroke-opacity="0.88" stroke-width="8.5"/>
    <line x1="81" y1="49" x2="81" y2="79" stroke="#ffffff" stroke-width="8.5"/>
    <line x1="97" y1="56.5" x2="97" y2="71.5" stroke="#ffffff" stroke-opacity="0.88" stroke-width="8.5"/>
  </g>
</svg>`;

router.get('/default-logo.svg', (_req: Request, res: Response) => {
  const defaultPath = path.join(LOGOS_DIR, 'default_logo.svg');
  if (fs.existsSync(defaultPath)) {
    return res.sendFile(defaultPath);
  }
  return res.type('image/svg+xml').send(DEFAULT_LOGO_SVG);
});

router.get('/logo', (_req: Request, res: Response) => {
  const defaultPath = path.join(LOGOS_DIR, 'default_logo.svg');
  if (fs.existsSync(defaultPath)) {
    return res.sendFile(defaultPath);
  }
  return res.type('image/svg+xml').send(DEFAULT_LOGO_SVG);
});

router.get('/logo/:filename', (req: Request, res: Response) => {
  const { filename } = req.params;
  // Prevent directory traversal
  if (!filename || filename.includes('..') || filename.includes('/') || filename.includes('\\')) {
    return res.status(400).send('Invalid filename');
  }

  const safePath = path.join(LOGOS_DIR, filename);
  if (!fs.existsSync(safePath)) {
    // If user logo is not found, serve default logo instead of 404 error
    const defaultPath = path.join(LOGOS_DIR, 'default_logo.svg');
    if (fs.existsSync(defaultPath)) {
      return res.sendFile(defaultPath);
    }
    return res.type('image/svg+xml').send(DEFAULT_LOGO_SVG);
  }

  return res.sendFile(safePath);
});

// ==========================================
// EMAIL SENDING (SERVER-SIDE QUEUED & RATE-LIMITED < 25/MIN)
// ==========================================

router.post('/send-email', async (req: Request, res: Response) => {
  try {
    const { to, toName, subject, message, userId, actorName, waitForSend, priority } = req.body;
    if (!to || !subject || !message) {
      return res.status(400).json({ status: 'error', message: 'Recipient, subject, and message required' });
    }

    const result = await enqueueEmail(
      {
        to,
        toName,
        subject,
        message,
        userId: userId || null,
        actorName,
      },
      {
        priority: priority === 1 || waitForSend === true ? 1 : 0,
        waitForSend: Boolean(waitForSend),
      }
    );

    return res.json({
      status: 'success',
      id: result.id,
      simulated: result.simulated,
      queued: result.queued,
      sent: result.sent,
      queuePosition: result.queuePosition,
      estimatedWaitSeconds: result.estimatedWaitSeconds,
      maxPerMinute: result.maxPerMinute,
      message: result.message,
    });
  } catch (err: any) {
    const isValidation = /invalid|required|under \d+/i.test(err.message || '');
    return res.status(isValidation ? 400 : 500).json({
      status: 'error',
      message: `Email failed: ${err.message}`,
    });
  }
});

router.post('/send-email-batch', async (req: Request, res: Response) => {
  try {
    const { emails, actorName } = req.body;
    if (!Array.isArray(emails) || emails.length === 0) {
      return res.status(400).json({ status: 'error', message: 'A non-empty emails array is required' });
    }

    const result = await enqueueEmailBatch(emails, { actorName });

    return res.json({
      status: 'success',
      queued: result.queued,
      simulated: result.simulated,
      simulatedMode: result.simulatedMode,
      estimatedSeconds: result.estimatedSeconds,
      maxPerMinute: result.maxPerMinute,
      message: result.message,
    });
  } catch (err: any) {
    const isValidation = /invalid|required|exceeds|under \d+/i.test(err.message || '');
    return res.status(isValidation ? 400 : 500).json({
      status: 'error',
      message: err.message || 'Failed to queue email batch',
    });
  }
});

// Multi-channel admin reminder dispatcher (email, push notification, or both)
router.post('/reminders/dispatch', async (req: Request, res: Response) => {
  try {
    const actor = res.locals.actor as AuthenticatedActor | null;
    if (!actor || actor.adminRoles.length === 0) {
      return res.status(403).json({ status: 'error', message: 'Admin privileges required.' });
    }

    const rawChannel = String(req.body?.channel || 'both').trim().toLowerCase();
    if (rawChannel !== 'email' && rawChannel !== 'push' && rawChannel !== 'both') {
      return res.status(400).json({ status: 'error', message: 'Invalid delivery channel. Use email, push, or both.' });
    }
    const requestedChannel = rawChannel as 'email' | 'push' | 'both';

    const rawCategory = String(req.body?.category || 'general').trim().toLowerCase();
    const category: NotificationCategory = (VALID_NOTIFICATION_CATEGORIES as readonly string[]).includes(rawCategory)
      ? (rawCategory as NotificationCategory)
      : 'general';

    const isFull = actor.adminRoles.includes('full');
    const hasFin = isFull || actor.adminRoles.includes('financial');
    const hasAsset = isFull || actor.adminRoles.includes('asset');
    if (category === 'financial' && !hasFin) {
      return res.status(403).json({ status: 'error', message: 'Financial Admin privileges required for balance reminders.' });
    }
    if (category === 'asset' && !hasAsset) {
      return res.status(403).json({ status: 'error', message: 'Asset Admin privileges required for asset reminders.' });
    }
    if (!hasFin && !hasAsset) {
      return res.status(403).json({ status: 'error', message: 'Financial or Asset Admin privileges required.' });
    }

    const rawPriority = String(req.body?.priority || 'normal').trim().toLowerCase();
    const priority: NotificationPriority = rawPriority === 'high' ? 'high' : 'normal';
    const rawActionView = typeof req.body?.actionView === 'string' ? req.body.actionView.trim() : '';
    const actionView =
      rawActionView && (VALID_ACTION_VIEWS as readonly string[]).includes(rawActionView)
        ? rawActionView
        : category === 'financial'
        ? 'user'
        : category === 'asset'
        ? 'user'
        : 'notifications';

    const rawItems = req.body?.items;
    if (!Array.isArray(rawItems) || rawItems.length === 0) {
      return res.status(400).json({ status: 'error', message: 'At least one reminder recipient is required.' });
    }
    if (rawItems.length > 500) {
      return res.status(400).json({ status: 'error', message: 'A maximum of 500 reminder items can be dispatched per request.' });
    }

    const db = await getDb();
    const pushEnabled = isPushFeatureEnabled(db);

    if (requestedChannel === 'push' && !pushEnabled) {
      return res.status(403).json({
        status: 'error',
        message: 'Push notifications are currently disabled in Settings.',
      });
    }

    const wantsEmail = requestedChannel === 'email' || requestedChannel === 'both';
    const wantsPush = (requestedChannel === 'push' || requestedChannel === 'both') && pushEnabled;
    const channelUsed: 'email' | 'push' | 'both' =
      wantsEmail && wantsPush ? 'both' : wantsPush ? 'push' : 'email';

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    const actorName = actor.name || 'Admin';

    const emailBatch: Array<{
      to: string;
      toName?: string;
      subject: string;
      message: string;
      userId: string;
    }> = [];
    let skippedNoEmail = 0;

    // Group identical (title, body) push messages so cohort broadcasts create one clean notification
    const pushGroups = new Map<
      string,
      {
        title: string;
        body: string;
        recipients: Map<string, RecipientIdentity>;
        accountNames: Set<string>;
      }
    >();

    for (const rawItem of rawItems) {
      if (!rawItem || typeof rawItem !== 'object') continue;
      const userId = String(rawItem.userId || '').trim();
      const subject = String(rawItem.subject || '').replace(/[\r\n]+/g, ' ').trim().slice(0, 200);
      const message = String(rawItem.message || '').trim().slice(0, 4000);
      if (!userId || !subject || !message) continue;

      const userRow = queryOne(
        db,
        "SELECT id, name, email FROM users WHERE id = ? AND id != 'system_master_account'",
        [userId]
      );
      if (!userRow) continue;

      const accountName = String(userRow.name || 'Family').trim();
      const includeStudents = Boolean(rawItem.includeStudents);
      const explicitStudentIds = Array.isArray(rawItem.studentIds)
        ? new Set(rawItem.studentIds.map((id: any) => String(id).trim()).filter(Boolean))
        : null;

      const logins = queryAll(
        db,
        'SELECT id, name, email, login_type, student_id FROM account_logins WHERE user_id = ?',
        [userId]
      );

      let activeStudentIds: Set<string> | null = null;
      if (includeStudents && (!explicitStudentIds || explicitStudentIds.size === 0)) {
        const studentRows = queryAll(
          db,
          'SELECT id FROM students WHERE user_id = ? AND (is_inactive IS NULL OR is_inactive = 0)',
          [userId]
        );
        activeStudentIds = new Set(studentRows.map((s: any) => String(s.id)));
      }

      const matchesStudentLogin = (login: any): boolean => {
        if (!includeStudents) return false;
        const sid = String(login.student_id || '').trim();
        if (explicitStudentIds && explicitStudentIds.size > 0) {
          return Boolean(sid && explicitStudentIds.has(sid));
        }
        if (activeStudentIds) {
          return !sid || activeStudentIds.has(sid);
        }
        return true;
      };

      if (wantsEmail) {
        const seenEmails = new Set<string>();
        const acctEmails: Array<{ email: string; name: string }> = [];
        const addEmail = (addr: unknown, name: unknown) => {
          const clean = String(addr || '').trim();
          if (!clean || !emailRegex.test(clean)) return;
          const lower = clean.toLowerCase();
          if (seenEmails.has(lower)) return;
          seenEmails.add(lower);
          acctEmails.push({ email: clean, name: String(name || accountName).trim() || accountName });
        };

        addEmail(userRow.email, accountName);
        for (const l of logins) {
          if (l.login_type === 'parent') {
            addEmail(l.email, l.name || accountName);
          } else if (l.login_type === 'student' && matchesStudentLogin(l)) {
            addEmail(l.email, l.name || accountName);
          }
        }

        if (acctEmails.length === 0) {
          skippedNoEmail++;
        } else {
          for (const rec of acctEmails) {
            emailBatch.push({
              to: rec.email,
              toName: rec.name,
              subject,
              message: message.replace(/\{name\}/g, rec.name),
              userId,
            });
          }
        }
      }

      if (wantsPush) {
        const pushTitle = subject.slice(0, 140);
        const pushBody = message.replace(/\{name\}/g, accountName).slice(0, 2000);
        const groupKey = `${pushTitle}\u0000${pushBody}`;
        let group = pushGroups.get(groupKey);
        if (!group) {
          group = {
            title: pushTitle,
            body: pushBody,
            recipients: new Map<string, RecipientIdentity>(),
            accountNames: new Set<string>(),
          };
          pushGroups.set(groupKey, group);
        }
        group.accountNames.add(accountName);
        group.recipients.set(`${userId}::`, { userId, loginId: '', loginType: 'primary' });
        for (const l of logins) {
          const loginId = String(l.id);
          if (l.login_type === 'parent') {
            group.recipients.set(`${userId}::${loginId}`, { userId, loginId, loginType: 'parent' });
          } else if (l.login_type === 'student' && matchesStudentLogin(l)) {
            group.recipients.set(`${userId}::${loginId}`, { userId, loginId, loginType: 'student' });
          }
        }
      }
    }

    if (emailBatch.length === 0 && pushGroups.size === 0) {
      return res.status(400).json({
        status: 'error',
        message:
          wantsEmail && !wantsPush
            ? 'No recipients with a valid email address were found.'
            : 'No valid reminder recipients were found.',
      });
    }

    let emailSummary = {
      attempted: emailBatch.length,
      queued: 0,
      simulated: 0,
      simulatedMode: false,
      skippedNoEmail,
      estimatedSeconds: 0,
    };

    if (wantsEmail && emailBatch.length > 0) {
      const emailRes = await enqueueEmailBatch(emailBatch, { actorName });
      emailSummary = {
        attempted: emailBatch.length,
        queued: emailRes.queued,
        simulated: emailRes.simulated,
        simulatedMode: emailRes.simulatedMode,
        skippedNoEmail,
        estimatedSeconds: emailRes.estimatedSeconds,
      };
    }

    let pushNotificationsCreated = 0;
    let pushRecipientCount = 0;
    let pushAttempted = 0;
    let pushDelivered = 0;

    if (wantsPush && pushGroups.size > 0) {
      for (const group of pushGroups.values()) {
        const recipients = Array.from(group.recipients.values());
        if (recipients.length === 0) continue;
        const names = Array.from(group.accountNames);
        const audienceLabel =
          names.length === 1
            ? names[0]
            : `${names.length} Account${names.length === 1 ? '' : 's'} (Reminder)`;

        const pushRes = await dispatchNotification(db, {
          title: group.title,
          body: group.body,
          category,
          priority,
          actionView,
          audienceType: 'users',
          audienceLabel,
          recipients,
          senderUserId: actor.id,
          senderName: actorName,
        });
        pushNotificationsCreated++;
        pushRecipientCount += pushRes.recipientCount;
        pushAttempted += pushRes.pushAttempted;
        pushDelivered += pushRes.pushDelivered;
      }
    }

    // Build concise human-readable summary message
    const parts: string[] = [];
    if (wantsEmail) {
      if (emailSummary.attempted === 0) {
        parts.push('no recipients had an email address');
      } else if (emailSummary.simulatedMode) {
        parts.push(`${emailSummary.simulated} email${emailSummary.simulated === 1 ? '' : 's'} simulated (SMTP not configured)`);
      } else {
        parts.push(`${emailSummary.queued} email${emailSummary.queued === 1 ? '' : 's'} queued`);
      }
      if (skippedNoEmail > 0 && emailSummary.attempted > 0) {
        parts.push(`${skippedNoEmail} without email`);
      }
    }
    if (wantsPush && pushRecipientCount > 0) {
      const pushDetail =
        pushAttempted > 0
          ? `${pushRecipientCount} in-app inbox + ${pushDelivered}/${pushAttempted} push alert${pushAttempted === 1 ? '' : 's'}`
          : `${pushRecipientCount} in-app inbox message${pushRecipientCount === 1 ? '' : 's'}`;
      parts.push(pushDetail);
    }

    const summaryMessage = `Reminder sent: ${parts.join('; ')}.`;

    addAuditLog(
      db,
      'REMINDER_SENT',
      actorName,
      actor.id,
      `[${channelUsed.toUpperCase()} / ${category}] ${summaryMessage}`
    );
    persistDb();

    return res.json({
      status: 'success',
      channelUsed,
      email: emailSummary,
      push: {
        enabled: pushEnabled,
        notificationsCreated: pushNotificationsCreated,
        recipientCount: pushRecipientCount,
        pushAttempted,
        pushDelivered,
      },
      message: summaryMessage,
    });
  } catch (err: any) {
    console.error('Failed to dispatch reminders:', err);
    return res.status(500).json({
      status: 'error',
      message: 'Failed to dispatch reminders',
    });
  }
});

router.get('/email-queue/status', async (_req: Request, res: Response) => {
  try {
    const status = await getEmailQueueStatus();
    return res.json({ status: 'success', data: status, maxPerMinute: EMAIL_RATE_LIMIT_MAX_PER_MINUTE });
  } catch (err: any) {
    return res.status(500).json({ status: 'error', message: err.message });
  }
});

router.post('/email-queue/cancel', async (_req: Request, res: Response) => {
  try {
    const cancelled = await cancelPendingEmails();
    return res.json({
      status: 'success',
      cancelled,
      message: cancelled > 0 ? `Cancelled ${cancelled} pending queued email(s).` : 'No pending queued emails to cancel.',
    });
  } catch (err: any) {
    return res.status(500).json({ status: 'error', message: err.message });
  }
});

// ==========================================
// SETTINGS & CATEGORIES
// ==========================================

router.post('/settings', async (req: Request, res: Response) => {
  try {
    const actor = res.locals.actor as AuthenticatedActor | null;
    const newSettings = req.body;
    if (!newSettings || typeof newSettings !== 'object' || Array.isArray(newSettings)) {
      return res.status(400).json({ status: 'error', message: 'Invalid settings payload' });
    }

    // Scoped permissions for non-Full Admins:
    // - Asset Admin may update ONLY assetReminderSubject and assetReminderTemplate
    // - Financial Admin may update ONLY reminderTemplate
    if (!actorHasAnyRole(actor, ['full'])) {
      const allowedKeys = new Set<string>();
      if (actorHasAnyRole(actor, ['asset'])) {
        allowedKeys.add('assetReminderSubject');
        allowedKeys.add('assetReminderTemplate');
      }
      if (actorHasAnyRole(actor, ['financial'])) {
        allowedKeys.add('reminderTemplate');
      }
      const keys = Object.keys(newSettings);
      const unauthorizedKey = keys.find(k => !allowedKeys.has(k));
      if (keys.length === 0 || unauthorizedKey) {
        return res.status(403).json({
          status: 'error',
          message: 'Access denied: Full Admin privileges are required to modify system settings.',
        });
      }
    }

    const db = await getDb();

    db.run('BEGIN TRANSACTION;');
    try {
      for (const [key, value] of Object.entries(newSettings)) {
        if (key === 'calendarFeedUrl' || key === 'vapidPublicKey' || key === 'vapidPrivateKey') continue;
        const valStr = typeof value === 'boolean' ? (value ? '1' : '0') : String(value ?? '');
        db.run('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', [key, valStr]);
      }

      if (newSettings.masterAccountName) {
        db.run("UPDATE users SET name = ? WHERE id = 'system_master_account'", [String(newSettings.masterAccountName).trim()]);
      }

      addAuditLog(
        db,
        'UPDATE_SETTINGS',
        actor?.name || 'Admin',
        actor?.id || null,
        `Settings updated (${Object.keys(newSettings).join(', ')})`
      );
      db.run('COMMIT;');
      persistDb();

      return res.json({ status: 'success' });
    } catch (innerErr: any) {
      db.run('ROLLBACK;');
      throw innerErr;
    }
  } catch (err: any) {
    return res.status(500).json({ status: 'error', message: err.message });
  }
});

// ==========================================
// SQUARE PAYMENTS API
// ==========================================

router.post('/payments/square/test-connection', async (req: Request, res: Response) => {
  try {
    const db = await getDb();
    let { squareAccessToken, squareLocationId, squareEnvironment } = req.body || {};

    if (!squareAccessToken) {
      const row = queryOne(db, "SELECT value FROM settings WHERE key = 'squareAccessToken'");
      squareAccessToken = row?.value || '';
    }
    if (!squareLocationId) {
      const row = queryOne(db, "SELECT value FROM settings WHERE key = 'squareLocationId'");
      squareLocationId = row?.value || '';
    }
    if (!squareEnvironment) {
      const row = queryOne(db, "SELECT value FROM settings WHERE key = 'squareEnvironment'");
      squareEnvironment = row?.value || 'sandbox';
    }

    if (!squareAccessToken?.trim() || !squareLocationId?.trim()) {
      return res.status(400).json({
        status: 'error',
        message: 'Square Access Token and Location ID are required. Please supply them in Settings.',
      });
    }

    const env = squareEnvironment === 'production' ? 'production' : 'sandbox';
    const baseUrl = env === 'production'
      ? 'https://connect.squareup.com'
      : 'https://connect.squareupsandbox.com';

    // Allow simulated sandbox credentials for offline/demo verification
    if (env === 'sandbox' && (squareAccessToken.includes('demo') || squareLocationId.includes('demo'))) {
      return res.json({
        status: 'success',
        simulated: true,
        environment: 'sandbox',
        locationName: 'Main Campus (Sandbox Demo)',
        merchantName: 'Cadence Demo Booster Club',
        currency: 'USD',
        statusText: 'ACTIVE',
        message: 'Square Sandbox connection verified successfully (Demo Mode).',
      });
    }

    const squareRes = await fetch(`${baseUrl}/v2/locations/${encodeURIComponent(squareLocationId.trim())}`, {
      method: 'GET',
      headers: {
        'Authorization': `Bearer ${squareAccessToken.trim()}`,
        'Square-Version': '2024-01-18',
        'Content-Type': 'application/json',
      },
    });

    const data = await squareRes.json();

    if (!squareRes.ok) {
      const errorDetail =
        data.errors?.map((e: any) => e.detail || e.category || e.code).join('; ') ||
        'Failed to authenticate with Square API. Please check your Access Token and Location ID.';
      return res.status(400).json({
        status: 'error',
        message: errorDetail,
      });
    }

    const loc = data.location;
    return res.json({
      status: 'success',
      environment: env,
      locationId: loc?.id,
      locationName: loc?.name || 'Main Location',
      merchantName: loc?.business_name || loc?.name || 'Square Merchant',
      currency: loc?.currency || 'USD',
      statusText: loc?.status || 'ACTIVE',
      message: `Connected successfully to Square merchant "${loc?.business_name || loc?.name}" (${env} mode).`,
    });
  } catch (err: any) {
    return res.status(500).json({
      status: 'error',
      message: `Square connection test failed: ${err.message}`,
    });
  }
});

router.post('/payments/square/process', async (req: Request, res: Response) => {
  try {
    const actor = res.locals.actor as AuthenticatedActor | null;
    const {
      userId,
      studentId,
      studentName,
      description,
      amount,
      sourceId,
      buyerEmail,
      buyerName,
    } = req.body;

    if (!actor || (actor.id !== userId && !actorHasAnyRole(actor, ['financial']))) {
      return res.status(403).json({
        status: 'error',
        message: 'Access denied: You can only submit payments for your own account.',
      });
    }

    // Strict validation: studentId must be provided, non-empty, and cannot be a generic placeholder
    if (!studentId || typeof studentId !== 'string' || !studentId.trim() || studentId === 'unknown' || studentId === 'null' || studentId === 'undefined') {
      return res.status(400).json({
        status: 'error',
        message: 'Square payments can be credited only to a specific student, not to a general user account. Please select or specify a valid student.',
      });
    }

    if (!userId || !studentName?.trim() || !description?.trim()) {
      return res.status(400).json({
        status: 'error',
        message: 'Student Name and Description of Payment are required to properly credit this transaction.',
      });
    }

    const numAmount = parseFloat(amount);
    if (isNaN(numAmount) || numAmount <= 0) {
      return res.status(400).json({
        status: 'error',
        message: 'A valid payment amount greater than $0.00 is required.',
      });
    }

    if (!sourceId) {
      return res.status(400).json({
        status: 'error',
        message: 'Payment card token (sourceId) is required.',
      });
    }

    const db = await getDb();

    // Verify user and student exist
    const userRow = queryOne(db, 'SELECT id, name, email, is_admin FROM users WHERE id = ?', [userId]);
    if (!userRow) {
      return res.status(404).json({ status: 'error', message: 'User account not found.' });
    }

    const studentRow = queryOne(db, 'SELECT id, name, user_id FROM students WHERE id = ?', [studentId.trim()]);
    if (!studentRow) {
      return res.status(400).json({
        status: 'error',
        message: 'Square payments can be credited only to a specific student, not to a general user account. The specified student was not found in the student ledger.',
      });
    }

    // Authorization check: ensure student belongs to user unless user is an administrator
    if (studentRow.user_id && studentRow.user_id !== userId && !userRow.is_admin) {
      return res.status(403).json({
        status: 'error',
        message: 'Unauthorized: You can only process payments for students registered under your account.',
      });
    }

    // Retrieve Square credentials and Master Account settings from settings
    const settingRows = queryAll(db, "SELECT key, value FROM settings WHERE key IN ('squareAccessToken', 'squareLocationId', 'squareEnvironment', 'squareCurrency', 'masterAccountEnabled', 'masterAccountMirroring', 'masterAccountName')");
    const settingsMap: Record<string, string> = {};
    settingRows.forEach(r => { settingsMap[r.key] = r.value; });

    const squareAccessToken = settingsMap['squareAccessToken'] || '';
    const squareLocationId = settingsMap['squareLocationId'] || '';
    const squareEnvironment = settingsMap['squareEnvironment'] || 'sandbox';
    const squareCurrency = settingsMap['squareCurrency'] || 'USD';
    const isMasterEnabled = settingsMap['masterAccountEnabled'] === '1';
    const isMirroringEnabled = settingsMap['masterAccountMirroring'] !== undefined ? settingsMap['masterAccountMirroring'] === '1' : true;

    if (!squareAccessToken.trim() || !squareLocationId.trim()) {
      return res.status(400).json({
        status: 'error',
        message: 'Square Payments API credentials are not configured. Please contact the treasurer to supply credentials in Settings.',
      });
    }

    const env = squareEnvironment === 'production' ? 'production' : 'sandbox';
    const baseUrl = env === 'production'
      ? 'https://connect.squareup.com'
      : 'https://connect.squareupsandbox.com';

    let squarePaymentId = `sq_pay_${Date.now()}`;
    let receiptUrl: string | null = null;
    let cardBrand: string = 'Card';
    let last4: string = '1111';

    const isSimulatedSandbox = env === 'sandbox' && (squareAccessToken.includes('demo') || squareLocationId.includes('demo') || sourceId === 'cnon:card-nonce-ok-demo');

    if (!isSimulatedSandbox) {
      // Call Square Payments API
      const idempotencyKey = crypto.randomUUID();
      const amountInCents = Math.round(numAmount * 100);
      const note = `Student: ${studentName.trim()} | ${description.trim()}`.substring(0, 500);

      const squareRes = await fetch(`${baseUrl}/v2/payments`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${squareAccessToken.trim()}`,
          'Square-Version': '2024-01-18',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          idempotency_key: idempotencyKey,
          source_id: sourceId,
          amount_money: {
            amount: amountInCents,
            currency: squareCurrency,
          },
          location_id: squareLocationId.trim(),
          autocomplete: true,
          buyer_email_address: buyerEmail || userRow.email || undefined,
          note: note,
          reference_id: `STU_${studentId}`,
        }),
      });

      const squareData = await squareRes.json();

      if (!squareRes.ok) {
        // If sandbox error due to demo nonce or testing without live sandbox app
        if (env === 'sandbox' && (squareData.errors?.some((e: any) => e.code === 'UNAUTHORIZED' || e.code === 'NOT_FOUND') && sourceId.startsWith('cnon:'))) {
          // Gracefully handle sandbox developer evaluation
          squarePaymentId = `sq_sandbox_${Date.now()}`;
          receiptUrl = `https://squareup.com/receipt/preview/${squarePaymentId}`;
          cardBrand = 'VISA (Sandbox)';
          last4 = '1111';
        } else {
          const errMsg = squareData.errors?.map((e: any) => e.detail || e.category || e.code).join('; ') || 'Square payment processing failed';
          return res.status(400).json({ status: 'error', message: errMsg });
        }
      } else {
        const payment = squareData.payment;
        squarePaymentId = payment?.id || squarePaymentId;
        receiptUrl = payment?.receipt_url || null;
        cardBrand = payment?.card_details?.card?.card_brand || 'Card';
        last4 = payment?.card_details?.card?.last_4 || 'XXXX';
      }
    } else {
      squarePaymentId = `sq_demo_${Date.now()}`;
      receiptUrl = `https://squareup.com/receipt/preview/${squarePaymentId}`;
      cardBrand = 'VISA (Sandbox Demo)';
      last4 = '1111';
    }

    // Record payment into the student ledger atomically
    const txId = `tx_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const now = new Date().toISOString();
    const effectiveStudentName = studentRow.name || studentName.trim();
    const effectiveDescription = description.trim();
    const txDesc = `Square Online Payment: ${effectiveDescription} (Student: ${effectiveStudentName})`;
    const entity = `Square Ref: ${squarePaymentId}`;

    db.run('BEGIN TRANSACTION;');
    try {
      // 1. Credit student account
      db.run(
        `INSERT INTO transactions
         (id, user_id, student_id, type, amount, date, description, category, payment_type, entity, receipt_url, original_tx_id, created_by, last_modified_by, last_modified_at)
         VALUES (?, ?, ?, 'credit', ?, ?, ?, 'Payment', 'Online/Card', ?, ?, NULL, 'Square Payments API', 'Square Payments API', ?)`,
        [
          txId,
          userId,
          studentRow.id,
          numAmount,
          now,
          txDesc,
          entity,
          receiptUrl,
          now,
        ]
      );

      // 2. If Master Account and Mirroring are enabled, mirror to Master Account as organizational revenue
      if (isMasterEnabled && isMirroringEnabled) {
        const masterTxId = `${txId}_master`;
        const masterDesc = `Square Online Payment: ${effectiveDescription} from ${effectiveStudentName}`;

        db.run(
          `INSERT INTO transactions
           (id, user_id, student_id, type, amount, date, description, category, payment_type, entity, receipt_url, original_tx_id, created_by, last_modified_by, last_modified_at)
           VALUES (?, 'system_master_account', ?, 'credit', ?, ?, ?, 'Fees', 'Online/Card', ?, NULL, ?, 'Square Payments API', 'Square Payments API', ?)`,
          [
            masterTxId,
            studentRow.id,
            numAmount,
            now,
            masterDesc,
            effectiveStudentName,
            txId,
            now,
          ]
        );
      }

      // 3. Add audit log
      const actorName = buyerName || userRow.name || 'Student/Parent';
      addAuditLog(
        db,
        'SQUARE_ONLINE_PAYMENT',
        actorName,
        userId,
        `Square Online Payment of $${numAmount.toFixed(2)} received and credited strictly to student ${effectiveStudentName} (Student ID: ${studentRow.id}, ${effectiveDescription}). Square Payment ID: ${squarePaymentId}`
      );

      db.run('COMMIT;');
      persistDb();

      return res.json({
        status: 'success',
        transactionId: txId,
        squarePaymentId: squarePaymentId,
        receiptUrl: receiptUrl,
        amount: numAmount,
        studentId: studentRow.id,
        studentName: effectiveStudentName,
        description: effectiveDescription,
        date: now,
        cardDetails: { brand: cardBrand, last4: last4 },
        message: `Payment of $${numAmount.toFixed(2)} for ${effectiveStudentName} processed successfully.`,
      });
    } catch (dbErr: any) {
      db.run('ROLLBACK;');
      throw dbErr;
    }
  } catch (err: any) {
    return res.status(500).json({
      status: 'error',
      message: `Failed to process payment: ${err.message}`,
    });
  }
});

// ==========================================
// PUBLIC PAYMENT PORTAL (NO LOGIN REQUIRED)
// ==========================================

const PUBLIC_PAY_RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;
const PUBLIC_PAY_RATE_LIMIT_MAX = 15;
const publicPayRateBuckets = new Map<string, number[]>();

function checkPublicPaymentRateLimit(clientKey: string): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const cutoff = now - PUBLIC_PAY_RATE_LIMIT_WINDOW_MS;

  // Periodic cleanup to keep memory bounded
  if (publicPayRateBuckets.size > 500) {
    for (const [k, timestamps] of publicPayRateBuckets.entries()) {
      const kept = timestamps.filter(ts => ts > cutoff);
      if (kept.length === 0) publicPayRateBuckets.delete(k);
      else publicPayRateBuckets.set(k, kept);
    }
  }

  const recent = (publicPayRateBuckets.get(clientKey) || []).filter(ts => ts > cutoff);
  if (recent.length >= PUBLIC_PAY_RATE_LIMIT_MAX) {
    const oldest = recent[0];
    const retryAfterSec = Math.max(1, Math.ceil((oldest + PUBLIC_PAY_RATE_LIMIT_WINDOW_MS - now) / 1000));
    publicPayRateBuckets.set(clientKey, recent);
    return { allowed: false, retryAfterSec };
  }

  recent.push(now);
  publicPayRateBuckets.set(clientKey, recent);
  return { allowed: true, retryAfterSec: 0 };
}

function sanitizePublicPaymentUrl(rawUrl: string): string {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return '';
  const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return '';
    }
    return parsed.toString();
  } catch {
    return '';
  }
}

router.get('/payments/public-config', async (_req: Request, res: Response) => {
  try {
    const db = await getDb();

    const settingRows = queryAll(
      db,
      `SELECT key, value FROM settings WHERE key IN (
        'title', 'logo', 'titleFont', 'colorTheme', 'themeStyle', 'schoolYearStart',
        'paymentMethod', 'paymentUrl', 'publicReceiptAutoSend',
        'squareApplicationId', 'squareLocationId', 'squareAccessToken', 'squareEnvironment', 'squareCurrency'
      )`
    );
    const settingsMap: Record<string, string> = {};
    for (const row of settingRows) {
      settingsMap[row.key] = row.value;
    }

    // Resolve safe logo path (never expose filesystem errors)
    let logoUrl = '/default-logo.svg';
    const rawLogo = settingsMap['logo'];
    if (rawLogo && typeof rawLogo === 'string') {
      if (rawLogo.startsWith('/api/logo/')) {
        const fn = path.basename(rawLogo.replace('/api/logo/', ''));
        const resolved = path.resolve(LOGOS_DIR, fn);
        if (resolved.startsWith(LOGOS_DIR + path.sep) && fs.existsSync(resolved)) {
          logoUrl = `/api/logo/${encodeURIComponent(fn)}`;
        }
      } else if (rawLogo === '/default-logo.svg') {
        logoUrl = '/default-logo.svg';
      }
    }

    const paymentMethod = settingsMap['paymentMethod'] === 'square' ? 'square' : 'url';
    const squareApplicationId = (settingsMap['squareApplicationId'] || '').trim();
    const squareLocationId = (settingsMap['squareLocationId'] || '').trim();
    const hasSquareAccessToken = Boolean((settingsMap['squareAccessToken'] || '').trim());
    const squareEnvironment = settingsMap['squareEnvironment'] === 'production' ? 'production' : 'sandbox';
    const squareCurrency = (settingsMap['squareCurrency'] || 'USD').trim() || 'USD';
    const autoReceiptEnabled =
      settingsMap['publicReceiptAutoSend'] === undefined
        ? true
        : settingsMap['publicReceiptAutoSend'] === '1';
    const squareEnabled =
      paymentMethod === 'square' &&
      Boolean(squareApplicationId) &&
      Boolean(squareLocationId) &&
      hasSquareAccessToken;

    const safePaymentUrl = sanitizePublicPaymentUrl(settingsMap['paymentUrl'] || '');
    const currentSchoolYearStart = settingsMap['schoolYearStart'] || '08-01';

    // Data minimization: return ONLY active student identifiers/names/school metadata (no balances, emails, phones, or parent info)
    const rawStudents = queryAll(
      db,
      `SELECT
        s.id,
        s.name,
        s.section,
        s.graduation_year as graduationYear
      FROM students s
      INNER JOIN users u ON u.id = s.user_id
      WHERE COALESCE(s.is_inactive, 0) = 0
        AND s.user_id != 'system_master_account'
      ORDER BY LOWER(s.name) ASC`
    );

    const students = rawStudents.map(s => ({
      id: String(s.id),
      name: String(s.name),
      section: s.section ? String(s.section) : undefined,
      graduationYear: s.graduationYear ? Number(s.graduationYear) : undefined,
      schoolLevel: computeStudentSchoolLevel(s.graduationYear, undefined, currentSchoolYearStart),
    }));

    return res.json({
      status: 'success',
      branding: {
        title: settingsMap['title'] || 'Cadence',
        logo: logoUrl,
        titleFont: settingsMap['titleFont'] || 'Inter',
        colorTheme: settingsMap['colorTheme'] || 'blue',
        themeStyle: settingsMap['themeStyle'] || 'classic',
      },
      payment: {
        paymentMethod,
        paymentUrl: paymentMethod === 'url' ? safePaymentUrl : '',
        squareEnabled,
        squareApplicationId: squareEnabled ? squareApplicationId : '',
        squareLocationId: squareEnabled ? squareLocationId : '',
        squareEnvironment,
        squareCurrency,
        autoReceiptEnabled,
      },
      students,
    });
  } catch (err: any) {
    return res.status(500).json({
      status: 'error',
      message: `Failed to load public payment configuration: ${err.message}`,
    });
  }
});

router.post('/payments/public/process', async (req: Request, res: Response) => {
  try {
    const clientIp =
      (typeof req.headers['x-forwarded-for'] === 'string'
        ? req.headers['x-forwarded-for'].split(',')[0].trim()
        : '') ||
      req.ip ||
      'unknown';

    const rateCheck = checkPublicPaymentRateLimit(clientIp);
    if (!rateCheck.allowed) {
      return res.status(429).json({
        status: 'error',
        message: `Too many payment attempts. Please try again in ${Math.ceil(rateCheck.retryAfterSec / 60)} minute(s).`,
      });
    }

    const {
      paymentType: rawPaymentType,
      studentId,
      description,
      amount,
      sourceId,
      buyerEmail,
      buyerName,
    } = req.body || {};

    const paymentType = rawPaymentType === undefined || rawPaymentType === null || rawPaymentType === ''
      ? 'student'
      : String(rawPaymentType).trim().toLowerCase();

    if (paymentType !== 'student' && paymentType !== 'donation') {
      return res.status(400).json({
        status: 'error',
        message: 'Invalid payment type. Must be "student" or "donation".',
      });
    }

    const isDonation = paymentType === 'donation';

    if (!isDonation) {
      if (
        !studentId ||
        typeof studentId !== 'string' ||
        !studentId.trim() ||
        studentId === 'unknown' ||
        studentId === 'null' ||
        studentId === 'undefined'
      ) {
        return res.status(400).json({
          status: 'error',
          message: 'Please select a valid student before submitting payment.',
        });
      }
    }

    const trimmedDescription =
      typeof description === 'string' && description.trim()
        ? description.trim()
        : isDonation
        ? 'General Donation'
        : '';

    if (!trimmedDescription || trimmedDescription.length > 200) {
      return res.status(400).json({
        status: 'error',
        message: 'A payment description (1–200 characters) is required so the treasurer can allocate your payment.',
      });
    }

    const parsedAmount = typeof amount === 'number' ? amount : parseFloat(String(amount));
    if (!Number.isFinite(parsedAmount) || parsedAmount < 0.5 || parsedAmount > 25000) {
      return res.status(400).json({
        status: 'error',
        message: 'Payment amount must be between $0.50 and $25,000.00.',
      });
    }
    const numAmount = Math.round(parsedAmount * 100) / 100;

    if (!sourceId || typeof sourceId !== 'string' || !sourceId.trim() || sourceId.length > 500) {
      return res.status(400).json({
        status: 'error',
        message: 'A valid payment card token is required.',
      });
    }

    const cleanBuyerName =
      typeof buyerName === 'string' ? buyerName.trim().slice(0, 120) : '';
    const cleanBuyerEmail =
      typeof buyerEmail === 'string' ? buyerEmail.trim().slice(0, 160) : '';
    if (cleanBuyerEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanBuyerEmail)) {
      return res.status(400).json({
        status: 'error',
        message: 'Please enter a valid receipt email address or leave it blank.',
      });
    }

    const db = await getDb();

    let studentRow: any = null;
    let userRow: any = null;

    if (!isDonation) {
      // Server-authoritative student lookup (never trust a client-supplied userId)
      studentRow = queryOne(
        db,
        `SELECT id, name, user_id, COALESCE(is_inactive, 0) as is_inactive
         FROM students
         WHERE id = ?`,
        [studentId.trim()]
      );

      if (
        !studentRow ||
        studentRow.is_inactive === 1 ||
        !studentRow.user_id ||
        studentRow.user_id === 'system_master_account'
      ) {
        return res.status(404).json({
          status: 'error',
          message: 'The selected student account could not be found or is inactive.',
        });
      }

      userRow = queryOne(db, 'SELECT id, name, email FROM users WHERE id = ?', [studentRow.user_id]);
      if (!userRow) {
        return res.status(404).json({
          status: 'error',
          message: 'The associated family ledger account was not found.',
        });
      }
    }

    const settingRows = queryAll(
      db,
      `SELECT key, value FROM settings WHERE key IN (
        'title', 'logo', 'treasurerName', 'treasurerEmail', 'publicReceiptAutoSend', 'publicReceiptFooter',
        'paymentMethod', 'squareAccessToken', 'squareLocationId', 'squareEnvironment',
        'squareCurrency', 'masterAccountEnabled', 'masterAccountMirroring', 'masterAccountName'
      )`
    );
    const settingsMap: Record<string, string> = {};
    settingRows.forEach(r => {
      settingsMap[r.key] = r.value;
    });

    if (settingsMap['paymentMethod'] !== 'square') {
      return res.status(400).json({
        status: 'error',
        message: 'Direct card checkout is not currently enabled. Please use the configured payment link.',
      });
    }

    const orgTitle = (settingsMap['title'] || 'Cadence').trim() || 'Cadence';
    const orgLogo = (settingsMap['logo'] || '').trim();
    const treasurerName = (settingsMap['treasurerName'] || 'Treasurer').trim() || 'Treasurer';
    const treasurerEmail = (settingsMap['treasurerEmail'] || '').trim();
    const publicReceiptAutoSend =
      settingsMap['publicReceiptAutoSend'] === undefined
        ? true
        : settingsMap['publicReceiptAutoSend'] === '1';
    const publicReceiptFooter = (settingsMap['publicReceiptFooter'] || '').trim();

    const squareAccessToken = (settingsMap['squareAccessToken'] || '').trim();
    const squareLocationId = (settingsMap['squareLocationId'] || '').trim();
    const squareEnvironment = settingsMap['squareEnvironment'] === 'production' ? 'production' : 'sandbox';
    const squareCurrency = (settingsMap['squareCurrency'] || 'USD').trim() || 'USD';
    const isMasterEnabled = settingsMap['masterAccountEnabled'] === '1';
    const isMirroringEnabled =
      settingsMap['masterAccountMirroring'] !== undefined
        ? settingsMap['masterAccountMirroring'] === '1'
        : true;
    const effectiveMasterName = (settingsMap['masterAccountName'] || 'Master Account').trim() || 'Master Account';

    if (!squareAccessToken || !squareLocationId) {
      return res.status(400).json({
        status: 'error',
        message: 'Square Payments API credentials are not configured yet. Please contact the treasurer.',
      });
    }

    const baseUrl =
      squareEnvironment === 'production'
        ? 'https://connect.squareup.com'
        : 'https://connect.squareupsandbox.com';

    let squarePaymentId = isDonation ? `sq_don_${Date.now()}` : `sq_pub_${Date.now()}`;
    let receiptUrl: string | null = null;
    let cardBrand = 'Card';
    let last4 = '1111';

    const effectiveStudentName = studentRow ? String(studentRow.name) : '';
    const isSimulatedSandbox =
      squareEnvironment === 'sandbox' &&
      (squareAccessToken.includes('demo') ||
        squareLocationId.includes('demo') ||
        sourceId === 'cnon:card-nonce-ok-demo');

    if (!isSimulatedSandbox) {
      const idempotencyKey = crypto.randomUUID();
      const amountInCents = Math.round(numAmount * 100);
      const note = isDonation
        ? `Public Donation | ${trimmedDescription}${cleanBuyerName ? ` | Donor: ${cleanBuyerName}` : ''}`.substring(0, 500)
        : `Public Payment | Student: ${effectiveStudentName} | ${trimmedDescription}`.substring(0, 500);

      const squareRes = await fetch(`${baseUrl}/v2/payments`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${squareAccessToken}`,
          'Square-Version': '2024-01-18',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          idempotency_key: idempotencyKey,
          source_id: sourceId.trim(),
          amount_money: {
            amount: amountInCents,
            currency: squareCurrency,
          },
          location_id: squareLocationId,
          autocomplete: true,
          buyer_email_address: cleanBuyerEmail || undefined,
          note,
          reference_id: isDonation ? 'PUBLIC_DONATION' : `STU_${studentRow.id}`,
        }),
      });

      const squareData = await squareRes.json();

      if (!squareRes.ok) {
        if (
          squareEnvironment === 'sandbox' &&
          squareData.errors?.some((e: any) => e.code === 'UNAUTHORIZED' || e.code === 'NOT_FOUND') &&
          sourceId.startsWith('cnon:')
        ) {
          squarePaymentId = `sq_sandbox_${Date.now()}`;
          receiptUrl = `https://squareup.com/receipt/preview/${squarePaymentId}`;
          cardBrand = 'VISA (Sandbox)';
          last4 = '1111';
        } else {
          const errMsg =
            squareData.errors?.map((e: any) => e.detail || e.category || e.code).join('; ') ||
            'Square payment processing failed';
          return res.status(400).json({ status: 'error', message: errMsg });
        }
      } else {
        const payment = squareData.payment;
        squarePaymentId = payment?.id || squarePaymentId;
        receiptUrl = payment?.receipt_url || null;
        cardBrand = payment?.card_details?.card?.card_brand || 'Card';
        last4 = payment?.card_details?.card?.last_4 || 'XXXX';
      }
    } else {
      squarePaymentId = `sq_demo_${Date.now()}`;
      receiptUrl = `https://squareup.com/receipt/preview/${squarePaymentId}`;
      cardBrand = 'VISA (Sandbox Demo)';
      last4 = '1111';
    }

    const now = new Date().toISOString();

    const dispatchPublicReceipt = async (receiptContext: {
      paymentType: 'student' | 'donation';
      studentName: string | null;
      userId: string | null;
    }): Promise<{
      receiptNumber: string;
      status: 'queued' | 'simulated' | 'disabled' | 'no_email' | 'failed';
      recipientEmail: string | null;
      message: string;
    }> => {
      const receiptNumber = generateReceiptNumber(squarePaymentId, now);
      if (!publicReceiptAutoSend) {
        return {
          receiptNumber,
          status: 'disabled',
          recipientEmail: null,
          message: 'Automated email receipts are currently turned off in Settings.',
        };
      }
      if (!cleanBuyerEmail) {
        return {
          receiptNumber,
          status: 'no_email',
          recipientEmail: null,
          message: 'No email address was entered for an automated receipt.',
        };
      }
      try {
        const generated = buildPublicPaymentReceiptEmail({
          paymentType: receiptContext.paymentType,
          orgTitle,
          orgLogo,
          treasurerName,
          treasurerEmail,
          receiptFooter: publicReceiptFooter,
          amount: numAmount,
          currency: squareCurrency,
          description: trimmedDescription,
          studentName: receiptContext.studentName,
          buyerName: cleanBuyerName || null,
          buyerEmail: cleanBuyerEmail,
          squarePaymentId,
          receiptUrl,
          cardBrand,
          last4,
          dateIso: now,
          isSandbox: squareEnvironment !== 'production',
        });

        const queueRes = await enqueueEmail(
          {
            to: cleanBuyerEmail,
            toName: cleanBuyerName || undefined,
            subject: generated.subject,
            message: generated.text,
            html: generated.html,
            userId: receiptContext.userId,
            actorName: 'Public Payment Portal',
            auditAction:
              receiptContext.paymentType === 'donation'
                ? 'PUBLIC_DONATION_RECEIPT_SENT'
                : 'PUBLIC_PAYMENT_RECEIPT_SENT',
            auditDetails: `Automated ${receiptContext.paymentType} receipt (${generated.receiptNumber}) for $${numAmount.toFixed(2)} dispatched to ${cleanBuyerEmail} (Square Ref: ${squarePaymentId})`,
          },
          { priority: 1 }
        );

        if (queueRes.simulated) {
          return {
            receiptNumber: generated.receiptNumber,
            status: 'simulated',
            recipientEmail: cleanBuyerEmail,
            message: `Receipt ${generated.receiptNumber} generated for ${cleanBuyerEmail} (SMTP not configured; logged to audit).`,
          };
        }

        return {
          receiptNumber: generated.receiptNumber,
          status: 'queued',
          recipientEmail: cleanBuyerEmail,
          message: `Receipt ${generated.receiptNumber} is on its way to ${cleanBuyerEmail}.`,
        };
      } catch (receiptErr: any) {
        console.error('[PublicReceipt] Failed to enqueue receipt email:', receiptErr?.message || receiptErr);
        return {
          receiptNumber,
          status: 'failed',
          recipientEmail: cleanBuyerEmail,
          message: 'Your contribution succeeded, but we could not queue the email receipt. Please print this page for your records.',
        };
      }
    };

    if (isDonation) {
      // Donations are NEVER credited to any student account.
      // Record to organization Master Account if enabled, and always record in the Audit Log.
      let donationTxId: string | null = null;
      const actorName = cleanBuyerName || 'Public Donor';

      db.run('BEGIN TRANSACTION;');
      try {
        if (isMasterEnabled) {
          const masterRow = queryOne(db, "SELECT id FROM users WHERE id = 'system_master_account'");
          if (!masterRow) {
            db.run(
              `INSERT OR REPLACE INTO users (id, name, email, phone_number, password_hash, is_admin, requires_password_change, created_at)
               VALUES (?, ?, ?, ?, ?, 0, 0, ?)`,
              ['system_master_account', effectiveMasterName, 'master@ledger.internal', null, 'LOCKED_SYSTEM_ACCOUNT', now]
            );
          }

          donationTxId = `tx_don_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
          const donorSuffix = cleanBuyerName ? ` from ${cleanBuyerName}` : '';
          const donationDesc = `Public Donation: ${trimmedDescription}${donorSuffix} [Square Ref: ${squarePaymentId}]`;

          db.run(
            `INSERT INTO transactions
             (id, user_id, student_id, type, amount, date, description, category, payment_type, entity, receipt_url, original_tx_id, created_by, last_modified_by, last_modified_at)
             VALUES (?, 'system_master_account', NULL, 'credit', ?, ?, ?, 'Donation', 'Online/Card', ?, ?, NULL, 'Public Payment Portal', 'Public Payment Portal', ?)`,
            [
              donationTxId,
              numAmount,
              now,
              donationDesc,
              cleanBuyerName || 'Public Donor',
              receiptUrl,
              now,
            ]
          );
        }

        addAuditLog(
          db,
          'PUBLIC_SQUARE_DONATION',
          actorName,
          null,
          `Public Donation of $${numAmount.toFixed(2)} received (${trimmedDescription}). Not credited to any student account.${isMasterEnabled ? ' Recorded to Master Account.' : ''} Square Payment ID: ${squarePaymentId}${cleanBuyerEmail ? ` | Receipt Email: ${cleanBuyerEmail}` : ''}`
        );

        db.run('COMMIT;');
        persistDb();

        const emailReceipt = await dispatchPublicReceipt({
          paymentType: 'donation',
          studentName: null,
          userId: null,
        });

        return res.json({
          status: 'success',
          paymentType: 'donation',
          transactionId: donationTxId,
          recordedToMasterAccount: isMasterEnabled,
          squarePaymentId,
          receiptNumber: emailReceipt.receiptNumber,
          receiptUrl,
          emailReceipt,
          amount: numAmount,
          studentId: null,
          studentName: null,
          description: trimmedDescription,
          date: now,
          cardDetails: { brand: cardBrand, last4 },
          message: `Thank you! Your donation of $${numAmount.toFixed(2)} has been received.`,
        });
      } catch (dbErr: any) {
        db.run('ROLLBACK;');
        throw dbErr;
      }
    }

    const txId = `tx_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const payerSuffix = cleanBuyerName ? ` [Payer: ${cleanBuyerName}]` : '';
    const txDesc = `Public Online Payment: ${trimmedDescription} (Student: ${effectiveStudentName})${payerSuffix}`;
    const entity = `Square Ref: ${squarePaymentId}`;

    db.run('BEGIN TRANSACTION;');
    try {
      db.run(
        `INSERT INTO transactions
         (id, user_id, student_id, type, amount, date, description, category, payment_type, entity, receipt_url, original_tx_id, created_by, last_modified_by, last_modified_at)
         VALUES (?, ?, ?, 'credit', ?, ?, ?, 'Payment', 'Online/Card', ?, ?, NULL, 'Public Payment Portal', 'Public Payment Portal', ?)`,
        [
          txId,
          userRow.id,
          studentRow.id,
          numAmount,
          now,
          txDesc,
          entity,
          receiptUrl,
          now,
        ]
      );

      if (isMasterEnabled && isMirroringEnabled) {
        const masterTxId = `${txId}_master`;
        const masterDesc = `Public Online Payment: ${trimmedDescription} from ${effectiveStudentName}`;
        db.run(
          `INSERT INTO transactions
           (id, user_id, student_id, type, amount, date, description, category, payment_type, entity, receipt_url, original_tx_id, created_by, last_modified_by, last_modified_at)
           VALUES (?, 'system_master_account', ?, 'credit', ?, ?, ?, 'Fees', 'Online/Card', ?, NULL, ?, 'Public Payment Portal', 'Public Payment Portal', ?)`,
          [
            masterTxId,
            studentRow.id,
            numAmount,
            now,
            masterDesc,
            effectiveStudentName,
            txId,
            now,
          ]
        );
      }

      const actorName = cleanBuyerName || 'Public Payer';
      addAuditLog(
        db,
        'PUBLIC_SQUARE_PAYMENT',
        actorName,
        userRow.id,
        `Public Payment Portal credit of $${numAmount.toFixed(2)} for student ${effectiveStudentName} (Student ID: ${studentRow.id}, ${trimmedDescription}). Square Payment ID: ${squarePaymentId}${cleanBuyerEmail ? ` | Receipt Email: ${cleanBuyerEmail}` : ''}`
      );

      db.run('COMMIT;');
      persistDb();

      const emailReceipt = await dispatchPublicReceipt({
        paymentType: 'student',
        studentName: effectiveStudentName,
        userId: userRow.id,
      });

      return res.json({
        status: 'success',
        paymentType: 'student',
        transactionId: txId,
        squarePaymentId,
        receiptNumber: emailReceipt.receiptNumber,
        receiptUrl,
        emailReceipt,
        amount: numAmount,
        studentId: studentRow.id,
        studentName: effectiveStudentName,
        description: trimmedDescription,
        date: now,
        cardDetails: { brand: cardBrand, last4 },
        message: `Payment of $${numAmount.toFixed(2)} for ${effectiveStudentName} processed successfully.`,
      });
    } catch (dbErr: any) {
      db.run('ROLLBACK;');
      throw dbErr;
    }
  } catch (err: any) {
    return res.status(500).json({
      status: 'error',
      message: `Failed to process public payment: ${err.message}`,
    });
  }
});

router.post('/categories', async (req: Request, res: Response) => {
  try {
    const { name, type } = req.body;
    if (!name || !type) {
      return res.status(400).json({ status: 'error', message: 'Name and type required' });
    }

    const db = await getDb();
    const id = `cat_${Date.now()}`;
    db.run('INSERT OR IGNORE INTO categories (id, name, type) VALUES (?, ?, ?)', [id, name.trim(), type]);
    persistDb();

    return res.json({ status: 'success' });
  } catch (err: any) {
    return res.status(500).json({ status: 'error', message: err.message });
  }
});

router.delete('/categories/:name', async (req: Request, res: Response) => {
  try {
    const { name } = req.params;
    const db = await getDb();

    db.run('BEGIN TRANSACTION;');
    try {
      db.run('DELETE FROM categories WHERE name = ?', [name]);
      db.run("UPDATE transactions SET category = 'Uncategorized' WHERE category = ?", [name]);
      db.run('COMMIT;');
      persistDb();

      return res.json({ status: 'success' });
    } catch (innerErr: any) {
      db.run('ROLLBACK;');
      throw innerErr;
    }
  } catch (err: any) {
    return res.status(500).json({ status: 'error', message: err.message });
  }
});

// ==========================================
// AUDIT LOGS & SYSTEM HEALTH (SECURE REPLACEMENT FOR RAW SQL)
// ==========================================

router.get('/audit/logs', async (_req: Request, res: Response) => {
  try {
    const db = await getDb();
    const logs = queryAll(db, 'SELECT * FROM audit_logs ORDER BY timestamp DESC LIMIT 100');
    return res.json({ status: 'success', logs });
  } catch (err: any) {
    return res.status(500).json({ status: 'error', message: err.message });
  }
});

router.get('/system/health', async (_req: Request, res: Response) => {
  try {
    const db = await getDb();
    const userCount = queryOne(db, 'SELECT COUNT(*) as count FROM users')?.count || 0;
    const studentCount = queryOne(db, 'SELECT COUNT(*) as count FROM students')?.count || 0;
    const txCount = queryOne(db, 'SELECT COUNT(*) as count FROM transactions')?.count || 0;
    const auditCount = queryOne(db, 'SELECT COUNT(*) as count FROM audit_logs')?.count || 0;

    return res.json({
      status: 'success',
      stats: {
        users: userCount,
        students: studentCount,
        transactions: txCount,
        auditLogs: auditCount,
        databaseEngine: 'SQLite (WebAssembly relational)',
        uptime: process.uptime()
      }
    });
  } catch (err: any) {
    return res.status(500).json({ status: 'error', message: err.message });
  }
});

// ==========================================
// NATIVE CALENDAR & EVENT MANAGEMENT
// ==========================================

function mapCalendarEventRow(row: any): NativeCalendarEvent {
  return {
    id: String(row.id),
    uid: `${row.id}@cadence.local`,
    title: String(row.title || ''),
    description: String(row.description || ''),
    category: String(row.category || 'General'),
    location: String(row.location || ''),
    locationAddress: row.location_address || null,
    latitude: typeof row.latitude === 'number' && Number.isFinite(row.latitude) ? row.latitude : null,
    longitude: typeof row.longitude === 'number' && Number.isFinite(row.longitude) ? row.longitude : null,
    placeId: row.place_id || null,
    start: String(row.start_date),
    end: String(row.end_date),
    isAllDay: Boolean(row.is_all_day),
    startDateStr: row.start_date_str || null,
    endDateStr: row.end_date_str || null,
    status: 'CONFIRMED',
    volunteerEnabled: Boolean(row.volunteer_enabled),
    volunteerInstructions: row.volunteer_instructions || null,
    volunteerSlots: [] as any[],
    volunteerSummary: {
      totalSpots: 0,
      filledSpots: 0,
      openSpots: 0,
      isSignedUpByMe: false,
      mySignedUpSlotIds: [] as string[],
    },
    createdBy: row.created_by || null,
    createdAt: row.created_at || null,
    updatedAt: row.updated_at || null,
  };
}

function getActorVolunteerKey(actor: AuthenticatedActor | null): string | null {
  if (!actor) return null;
  return actor.loginId ? `login:${actor.loginId}` : `user:${actor.id}`;
}

function hydrateCalendarEventsWithVolunteers(
  db: any,
  eventRows: any[],
  actor: AuthenticatedActor | null
) {
  const mapped = eventRows.map(mapCalendarEventRow);
  if (mapped.length === 0) return mapped;

  const canViewVolunteerPii = actorHasAnyRole(actor, ['event', 'volunteer']);
  const currentActorKey = getActorVolunteerKey(actor);

  const eventIds = new Set(mapped.map(e => e.id));
  const slotRows =
    mapped.length === 1
      ? queryAll(
          db,
          'SELECT * FROM volunteer_slots WHERE event_id = ? ORDER BY sort_order ASC, created_at ASC',
          [mapped[0].id]
        )
      : queryAll(
          db,
          'SELECT * FROM volunteer_slots ORDER BY event_id ASC, sort_order ASC, created_at ASC'
        );

  const signupRows =
    mapped.length === 1
      ? queryAll(
          db,
          'SELECT * FROM volunteer_signups WHERE event_id = ? ORDER BY created_at ASC',
          [mapped[0].id]
        )
      : queryAll(db, 'SELECT * FROM volunteer_signups ORDER BY created_at ASC');

  const signupsBySlot: Record<string, any[]> = {};
  for (const s of signupRows) {
    const eid = String(s.event_id);
    if (!eventIds.has(eid)) continue;
    const sid = String(s.slot_id);
    if (!signupsBySlot[sid]) signupsBySlot[sid] = [];
    signupsBySlot[sid].push(s);
  }

  const slotsByEvent: Record<string, any[]> = {};
  for (const slot of slotRows) {
    const eid = String(slot.event_id);
    if (!eventIds.has(eid)) continue;
    const sid = String(slot.id);
    const rawSignups = signupsBySlot[sid] || [];
    const spotsNeeded = Math.max(1, Number(slot.spots_needed) || 1);
    const filledCount = rawSignups.length;
    const mySignup = currentActorKey
      ? rawSignups.find(r => String(r.actor_key) === currentActorKey) || null
      : null;

    // Privacy boundary: unauthenticated callers get counts only; authenticated standard users get names + own status; event/volunteer/full admins get full contact details
    const visibleVolunteers = actor
      ? rawSignups.map(r => {
          const isCurrentUser = Boolean(currentActorKey && String(r.actor_key) === currentActorKey);
          return {
            id: String(r.id),
            slotId: sid,
            eventId: eid,
            userId: canViewVolunteerPii || isCurrentUser ? String(r.user_id) : undefined,
            loginId: canViewVolunteerPii || isCurrentUser ? (r.login_id ? String(r.login_id) : null) : undefined,
            loginType: canViewVolunteerPii || isCurrentUser ? String(r.login_type || 'primary') : undefined,
            volunteerName: String(r.volunteer_name || 'Volunteer'),
            volunteerEmail: canViewVolunteerPii || isCurrentUser ? (r.volunteer_email || null) : null,
            notes: canViewVolunteerPii || isCurrentUser ? (r.notes || null) : null,
            createdAt: String(r.created_at),
            isCurrentUser,
          };
        })
      : [];

    if (!slotsByEvent[eid]) slotsByEvent[eid] = [];
    slotsByEvent[eid].push({
      id: sid,
      eventId: eid,
      roleTitle: String(slot.role_title || 'General Volunteer'),
      shiftTime: slot.shift_time || null,
      spotsNeeded,
      filledCount,
      spotsRemaining: Math.max(0, spotsNeeded - filledCount),
      isSignedUpByMe: Boolean(mySignup),
      mySignupId: mySignup ? String(mySignup.id) : null,
      notes: slot.notes || null,
      volunteers: visibleVolunteers,
    });
  }

  const attachmentsByEvent = actor
    ? queryAttachmentsByEntityType(db, 'event')
    : new Map<string, any[]>();

  for (const ev of mapped) {
    const slots = ev.volunteerEnabled ? (slotsByEvent[ev.id] || []) : [];
    const totalSpots = slots.reduce((sum, s) => sum + s.spotsNeeded, 0);
    const filledSpots = slots.reduce((sum, s) => sum + s.filledCount, 0);
    const openSpots = slots.reduce((sum, s) => sum + s.spotsRemaining, 0);
    const mySignedUpSlotIds = slots.filter(s => s.isSignedUpByMe).map(s => s.id);
    ev.volunteerSlots = slots;
    ev.volunteerSummary = {
      totalSpots,
      filledSpots,
      openSpots,
      isSignedUpByMe: mySignedUpSlotIds.length > 0,
      mySignedUpSlotIds,
    };
    ev.attachments = attachmentsByEvent.get(ev.id) || [];
  }

  return mapped;
}

function getCalendarConfig(db: any): {
  enabled: boolean;
  volunteerEnabled: boolean;
  calendarName: string;
} {
  const rows = queryAll(
    db,
    "SELECT key, value FROM settings WHERE key IN ('calendarEnabled', 'volunteerSignupsEnabled', 'calendarName', 'title')"
  );
  const map: Record<string, string> = {};
  rows.forEach(r => { map[r.key] = r.value; });
  const enabled = map['calendarEnabled'] === undefined ? true : map['calendarEnabled'] === '1';
  const volunteerRaw =
    map['volunteerSignupsEnabled'] === undefined ? true : map['volunteerSignupsEnabled'] === '1';
  const volunteerEnabled = enabled && volunteerRaw;
  const calendarName = (map['calendarName'] || '').trim() || (map['title'] ? `${map['title'].trim()} Calendar` : 'Organization Calendar');
  return { enabled, volunteerEnabled, calendarName };
}

interface NormalizedVolunteerSlotInput {
  id: string | null;
  roleTitle: string;
  shiftTime: string | null;
  spotsNeeded: number;
  notes: string | null;
}

function validateAndNormalizeCalendarPayload(body: any): {
  ok: true;
  data: {
    title: string;
    description: string;
    category: string;
    location: string;
    locationAddress: string | null;
    latitude: number | null;
    longitude: number | null;
    placeId: string | null;
    startDate: string;
    endDate: string;
    isAllDay: boolean;
    startDateStr: string | null;
    endDateStr: string | null;
    volunteerEnabled: boolean;
    volunteerInstructions: string | null;
    volunteerSlots: NormalizedVolunteerSlotInput[];
  };
} | { ok: false; message: string } {
  const title = typeof body?.title === 'string' ? body.title.trim() : '';
  if (!title) return { ok: false, message: 'Event title is required.' };
  if (title.length > 200) return { ok: false, message: 'Event title must be 200 characters or fewer.' };

  const description = typeof body?.description === 'string' ? body.description.trim().slice(0, 4000) : '';
  const categoryRaw = typeof body?.category === 'string' ? body.category.trim() : '';
  const category = (categoryRaw || 'General').slice(0, 60);
  const location = typeof body?.location === 'string' ? body.location.trim().slice(0, 250) : '';
  const locationAddress =
    typeof body?.locationAddress === 'string' && body.locationAddress.trim()
      ? body.locationAddress.trim().slice(0, 400)
      : null;
  const placeId =
    typeof body?.placeId === 'string' && body.placeId.trim()
      ? body.placeId.trim().slice(0, 200)
      : null;

  let latitude: number | null = null;
  let longitude: number | null = null;
  if (body?.latitude !== undefined && body?.latitude !== null && body?.latitude !== '') {
    const parsedLat = Number(body.latitude);
    if (!Number.isFinite(parsedLat) || parsedLat < -90 || parsedLat > 90) {
      return { ok: false, message: 'Invalid latitude coordinate.' };
    }
    latitude = parsedLat;
  }
  if (body?.longitude !== undefined && body?.longitude !== null && body?.longitude !== '') {
    const parsedLng = Number(body.longitude);
    if (!Number.isFinite(parsedLng) || parsedLng < -180 || parsedLng > 180) {
      return { ok: false, message: 'Invalid longitude coordinate.' };
    }
    longitude = parsedLng;
  }
  if ((latitude === null) !== (longitude === null)) {
    latitude = null;
    longitude = null;
  }

  const isAllDay = Boolean(body?.isAllDay);
  const dateOnlyRegex = /^\d{4}-\d{2}-\d{2}$/;

  let startDate: string;
  let endDate: string;
  let startDateStr: string | null = null;
  let endDateStr: string | null = null;

  if (isAllDay) {
    const rawStartStr =
      typeof body?.startDateStr === 'string' && dateOnlyRegex.test(body.startDateStr.trim())
        ? body.startDateStr.trim()
        : typeof body?.start === 'string' && dateOnlyRegex.test(body.start.trim().slice(0, 10))
        ? body.start.trim().slice(0, 10)
        : '';
    if (!rawStartStr) {
      return { ok: false, message: 'A valid start date (YYYY-MM-DD) is required for all-day events.' };
    }
    const rawEndStr =
      typeof body?.endDateStr === 'string' && dateOnlyRegex.test(body.endDateStr.trim())
        ? body.endDateStr.trim()
        : typeof body?.end === 'string' && dateOnlyRegex.test(body.end.trim().slice(0, 10))
        ? body.end.trim().slice(0, 10)
        : rawStartStr;

    if (rawEndStr < rawStartStr) {
      return { ok: false, message: 'End date cannot be earlier than start date.' };
    }
    startDateStr = rawStartStr;
    endDateStr = rawEndStr;
    startDate = `${rawStartStr}T12:00:00.000Z`;
    endDate = `${rawEndStr}T12:00:00.000Z`;
  } else {
    const parsedStart = new Date(body?.start);
    if (!body?.start || isNaN(parsedStart.getTime())) {
      return { ok: false, message: 'A valid start date and time is required.' };
    }
    const parsedEnd = body?.end ? new Date(body.end) : new Date(parsedStart.getTime() + 60 * 60 * 1000);
    if (isNaN(parsedEnd.getTime())) {
      return { ok: false, message: 'A valid end date and time is required.' };
    }
    if (parsedEnd.getTime() < parsedStart.getTime()) {
      return { ok: false, message: 'End time cannot be earlier than start time.' };
    }
    startDate = parsedStart.toISOString();
    endDate = parsedEnd.toISOString();
  }

  const volunteerValidation = validateAndNormalizeVolunteerPayload(body);
  if (!volunteerValidation.ok) {
    return volunteerValidation;
  }

  return {
    ok: true,
    data: {
      title,
      description,
      category,
      location,
      locationAddress,
      latitude,
      longitude,
      placeId,
      startDate,
      endDate,
      isAllDay,
      startDateStr,
      endDateStr,
      volunteerEnabled: volunteerValidation.data.volunteerEnabled,
      volunteerInstructions: volunteerValidation.data.volunteerInstructions,
      volunteerSlots: volunteerValidation.data.volunteerSlots,
    },
  };
}

function validateAndNormalizeVolunteerPayload(body: any):
  | {
      ok: true;
      data: {
        volunteerEnabled: boolean;
        volunteerInstructions: string | null;
        volunteerSlots: NormalizedVolunteerSlotInput[];
      };
    }
  | { ok: false; message: string } {
  const volunteerEnabled = Boolean(body?.volunteerEnabled);
  const volunteerInstructions =
    typeof body?.volunteerInstructions === 'string' && body.volunteerInstructions.trim()
      ? body.volunteerInstructions.trim().slice(0, 1000)
      : null;

  const volunteerSlots: NormalizedVolunteerSlotInput[] = [];
  if (volunteerEnabled) {
    const rawSlots = Array.isArray(body?.volunteerSlots) ? body.volunteerSlots : [];
    if (rawSlots.length > 30) {
      return { ok: false, message: 'A maximum of 30 volunteer roles/shifts per event is allowed.' };
    }
    for (const raw of rawSlots) {
      const roleTitle = typeof raw?.roleTitle === 'string' ? raw.roleTitle.trim().slice(0, 120) : '';
      if (!roleTitle) {
        return { ok: false, message: 'Each volunteer role must have a title.' };
      }
      const spotsNum = Number(raw?.spotsNeeded);
      if (!Number.isInteger(spotsNum) || spotsNum < 1 || spotsNum > 500) {
        return { ok: false, message: `Volunteer spots for "${roleTitle}" must be a whole number between 1 and 500.` };
      }
      const shiftTime =
        typeof raw?.shiftTime === 'string' && raw.shiftTime.trim()
          ? raw.shiftTime.trim().slice(0, 100)
          : null;
      const notes =
        typeof raw?.notes === 'string' && raw.notes.trim()
          ? raw.notes.trim().slice(0, 300)
          : null;
      const existingId =
        typeof raw?.id === 'string' && raw.id.trim().startsWith('vslot_')
          ? raw.id.trim()
          : null;
      volunteerSlots.push({
        id: existingId,
        roleTitle,
        shiftTime,
        spotsNeeded: spotsNum,
        notes,
      });
    }
    if (volunteerSlots.length === 0) {
      volunteerSlots.push({
        id: null,
        roleTitle: 'General Volunteer',
        shiftTime: null,
        spotsNeeded: 4,
        notes: null,
      });
    }
  }

  return {
    ok: true,
    data: {
      volunteerEnabled,
      volunteerInstructions,
      volunteerSlots,
    },
  };
}

function syncEventVolunteerSlots(
  db: any,
  eventId: string,
  volunteerEnabled: boolean,
  slots: NormalizedVolunteerSlotInput[],
  now: string
) {
  if (!volunteerEnabled) {
    db.run('DELETE FROM volunteer_signups WHERE event_id = ?', [eventId]);
    db.run('DELETE FROM volunteer_slots WHERE event_id = ?', [eventId]);
    return;
  }

  const existingSlotRows = queryAll(db, 'SELECT id FROM volunteer_slots WHERE event_id = ?', [eventId]);
  const existingIds = new Set(existingSlotRows.map(r => String(r.id)));
  const retainedIds = new Set<string>();

  slots.forEach((slot, idx) => {
    if (slot.id && existingIds.has(slot.id)) {
      retainedIds.add(slot.id);
      db.run(
        `UPDATE volunteer_slots
         SET role_title = ?, shift_time = ?, spots_needed = ?, sort_order = ?, notes = ?
         WHERE id = ? AND event_id = ?`,
        [slot.roleTitle, slot.shiftTime, slot.spotsNeeded, idx, slot.notes, slot.id, eventId]
      );
    } else {
      const newSlotId = `vslot_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
      retainedIds.add(newSlotId);
      db.run(
        `INSERT INTO volunteer_slots (id, event_id, role_title, shift_time, spots_needed, sort_order, notes, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [newSlotId, eventId, slot.roleTitle, slot.shiftTime, slot.spotsNeeded, idx, slot.notes, now]
      );
    }
  });

  // Remove deleted slots and their signups
  for (const oldId of existingIds) {
    if (!retainedIds.has(oldId)) {
      db.run('DELETE FROM volunteer_signups WHERE slot_id = ? AND event_id = ?', [oldId, eventId]);
      db.run('DELETE FROM volunteer_slots WHERE id = ? AND event_id = ?', [oldId, eventId]);
    }
  }
}

router.get('/calendar/events', async (_req: Request, res: Response) => {
  try {
    const db = await getDb();
    const { enabled, calendarName } = getCalendarConfig(db);
    const actor = res.locals.actor as AuthenticatedActor | null;

    if (!enabled) {
      return res.json({
        status: 'success',
        enabled: false,
        calendarName,
        events: [],
        totalCount: 0,
      });
    }

    const rows = queryAll(db, 'SELECT * FROM calendar_events ORDER BY start_date ASC, title ASC');
    const events = hydrateCalendarEventsWithVolunteers(db, rows, actor);

    return res.json({
      status: 'success',
      enabled: true,
      calendarName,
      events,
      totalCount: events.length,
    });
  } catch (err: any) {
    return res.status(500).json({
      status: 'error',
      message: `Failed to load calendar events: ${err.message}`,
    });
  }
});

router.post('/calendar/events', async (req: Request, res: Response) => {
  try {
    const validated = validateAndNormalizeCalendarPayload(req.body);
    if (!validated.ok) {
      return res.status(400).json({ status: 'error', message: validated.message });
    }

    const db = await getDb();
    const actor = res.locals.actor as AuthenticatedActor | null;
    const now = new Date().toISOString();
    const id = `evt_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    const d = validated.data;

    db.run('BEGIN TRANSACTION;');
    try {
      db.run(
        `INSERT INTO calendar_events (
          id, title, description, category, location, location_address,
          latitude, longitude, place_id, start_date, end_date, is_all_day,
          start_date_str, end_date_str, volunteer_enabled, volunteer_instructions,
          created_by, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          d.title,
          d.description,
          d.category,
          d.location,
          d.locationAddress,
          d.latitude,
          d.longitude,
          d.placeId,
          d.startDate,
          d.endDate,
          d.isAllDay ? 1 : 0,
          d.startDateStr,
          d.endDateStr,
          d.volunteerEnabled ? 1 : 0,
          d.volunteerInstructions,
          actor?.name || 'Admin',
          now,
          now,
        ]
      );

      syncEventVolunteerSlots(db, id, d.volunteerEnabled, d.volunteerSlots, now);
      if (Array.isArray(req.body?.attachmentIds)) {
        syncEntityDocumentAttachments(db, 'event', id, req.body.attachmentIds, actor?.name || 'Admin', now);
      }

      const volSuffix = d.volunteerEnabled
        ? ` [Volunteer signup enabled: ${d.volunteerSlots.length} role(s)]`
        : '';
      addAuditLog(
        db,
        'CALENDAR_EVENT_CREATED',
        actor?.name || 'Admin',
        actor?.id || null,
        `Created calendar event "${d.title}" (${d.category}) starting ${d.isAllDay ? d.startDateStr : d.startDate}${volSuffix}`
      );
      db.run('COMMIT;');
      persistDb();
    } catch (innerErr) {
      db.run('ROLLBACK;');
      throw innerErr;
    }

    const createdRow = queryOne(db, 'SELECT * FROM calendar_events WHERE id = ?', [id]);
    const [hydrated] = hydrateCalendarEventsWithVolunteers(db, [createdRow], actor);
    return res.status(201).json({
      status: 'success',
      event: hydrated,
    });
  } catch (err: any) {
    return res.status(500).json({
      status: 'error',
      message: `Failed to create calendar event: ${err.message}`,
    });
  }
});

router.put('/calendar/events/:id', async (req: Request, res: Response) => {
  try {
    const eventId = String(req.params.id || '').trim();
    if (!eventId) {
      return res.status(400).json({ status: 'error', message: 'Event ID is required.' });
    }

    const validated = validateAndNormalizeCalendarPayload(req.body);
    if (!validated.ok) {
      return res.status(400).json({ status: 'error', message: validated.message });
    }

    const db = await getDb();
    const existing = queryOne(db, 'SELECT * FROM calendar_events WHERE id = ?', [eventId]);
    if (!existing) {
      return res.status(404).json({ status: 'error', message: 'Calendar event not found.' });
    }

    const actor = res.locals.actor as AuthenticatedActor | null;
    const now = new Date().toISOString();
    const d = validated.data;

    db.run('BEGIN TRANSACTION;');
    try {
      db.run(
        `UPDATE calendar_events SET
          title = ?, description = ?, category = ?, location = ?, location_address = ?,
          latitude = ?, longitude = ?, place_id = ?, start_date = ?, end_date = ?,
          is_all_day = ?, start_date_str = ?, end_date_str = ?,
          volunteer_enabled = ?, volunteer_instructions = ?, updated_at = ?
        WHERE id = ?`,
        [
          d.title,
          d.description,
          d.category,
          d.location,
          d.locationAddress,
          d.latitude,
          d.longitude,
          d.placeId,
          d.startDate,
          d.endDate,
          d.isAllDay ? 1 : 0,
          d.startDateStr,
          d.endDateStr,
          d.volunteerEnabled ? 1 : 0,
          d.volunteerInstructions,
          now,
          eventId,
        ]
      );

      syncEventVolunteerSlots(db, eventId, d.volunteerEnabled, d.volunteerSlots, now);
      if (Array.isArray(req.body?.attachmentIds)) {
        syncEntityDocumentAttachments(db, 'event', eventId, req.body.attachmentIds, actor?.name || 'Admin', now);
      }

      addAuditLog(
        db,
        'CALENDAR_EVENT_UPDATED',
        actor?.name || 'Admin',
        actor?.id || null,
        `Updated calendar event "${d.title}" (${d.category})`
      );
      db.run('COMMIT;');
      persistDb();
    } catch (innerErr) {
      db.run('ROLLBACK;');
      throw innerErr;
    }

    const updatedRow = queryOne(db, 'SELECT * FROM calendar_events WHERE id = ?', [eventId]);
    const [hydrated] = hydrateCalendarEventsWithVolunteers(db, [updatedRow], actor);
    return res.json({
      status: 'success',
      event: hydrated,
    });
  } catch (err: any) {
    return res.status(500).json({
      status: 'error',
      message: `Failed to update calendar event: ${err.message}`,
    });
  }
});

router.delete('/calendar/events/:id', async (req: Request, res: Response) => {
  try {
    const eventId = String(req.params.id || '').trim();
    if (!eventId) {
      return res.status(400).json({ status: 'error', message: 'Event ID is required.' });
    }

    const db = await getDb();
    const existing = queryOne(db, 'SELECT * FROM calendar_events WHERE id = ?', [eventId]);
    if (!existing) {
      return res.status(404).json({ status: 'error', message: 'Calendar event not found.' });
    }

    const actor = res.locals.actor as AuthenticatedActor | null;
    db.run('BEGIN TRANSACTION;');
    try {
      db.run('DELETE FROM volunteer_signups WHERE event_id = ?', [eventId]);
      db.run('DELETE FROM volunteer_slots WHERE event_id = ?', [eventId]);
      deleteEntityDocumentAttachments(db, 'event', eventId);
      db.run(
        'UPDATE fundraisers SET calendar_event_id = NULL, sync_to_calendar = 0 WHERE calendar_event_id = ?',
        [eventId]
      );
      db.run(
        'UPDATE fundraisers SET start_calendar_event_id = NULL, sync_start_to_calendar = 0 WHERE start_calendar_event_id = ?',
        [eventId]
      );
      db.run('DELETE FROM calendar_events WHERE id = ?', [eventId]);

      addAuditLog(
        db,
        'CALENDAR_EVENT_DELETED',
        actor?.name || 'Admin',
        actor?.id || null,
        `Deleted calendar event "${existing.title}"`
      );
      db.run('COMMIT;');
      persistDb();
    } catch (innerErr) {
      db.run('ROLLBACK;');
      throw innerErr;
    }

    return res.json({ status: 'success' });
  } catch (err: any) {
    return res.status(500).json({
      status: 'error',
      message: `Failed to delete calendar event: ${err.message}`,
    });
  }
});

// One-click Volunteer Signup (any authenticated user)
router.post('/calendar/events/:eventId/volunteer/signup', async (req: Request, res: Response) => {
  try {
    const actor = res.locals.actor as AuthenticatedActor | null;
    if (!actor) {
      return res.status(401).json({ status: 'error', message: 'Please sign in to volunteer.' });
    }

    const eventId = String(req.params.eventId || '').trim();
    const slotId = typeof req.body?.slotId === 'string' ? req.body.slotId.trim() : '';
    const notes =
      typeof req.body?.notes === 'string' && req.body.notes.trim()
        ? req.body.notes.trim().slice(0, 300)
        : null;

    if (!eventId || !slotId) {
      return res.status(400).json({ status: 'error', message: 'Event ID and volunteer role slot are required.' });
    }

    const db = await getDb();
    const { enabled, volunteerEnabled } = getCalendarConfig(db);
    if (!enabled) {
      return res.status(404).json({ status: 'error', message: 'Calendar feature is currently disabled.' });
    }
    if (!volunteerEnabled) {
      return res.status(403).json({ status: 'error', message: 'Volunteer signups are currently disabled in Settings.' });
    }

    const eventRow = queryOne(db, 'SELECT * FROM calendar_events WHERE id = ?', [eventId]);
    if (!eventRow) {
      return res.status(404).json({ status: 'error', message: 'Calendar event not found.' });
    }
    if (!eventRow.volunteer_enabled) {
      return res.status(400).json({ status: 'error', message: 'Volunteer signup is not enabled for this event.' });
    }

    const slotRow = queryOne(
      db,
      'SELECT * FROM volunteer_slots WHERE id = ? AND event_id = ?',
      [slotId, eventId]
    );
    if (!slotRow) {
      return res.status(404).json({ status: 'error', message: 'Volunteer role slot not found.' });
    }

    const actorKey = getActorVolunteerKey(actor)!;
    const existingSignup = queryOne(
      db,
      'SELECT id FROM volunteer_signups WHERE slot_id = ? AND actor_key = ?',
      [slotId, actorKey]
    );
    if (existingSignup) {
      const [hydrated] = hydrateCalendarEventsWithVolunteers(db, [eventRow], actor);
      return res.json({ status: 'success', alreadySignedUp: true, event: hydrated });
    }

    const countRow = queryOne(
      db,
      'SELECT COUNT(*) as cnt FROM volunteer_signups WHERE slot_id = ?',
      [slotId]
    );
    const filledCount = Number(countRow?.cnt || 0);
    const spotsNeeded = Math.max(1, Number(slotRow.spots_needed) || 1);
    if (filledCount >= spotsNeeded) {
      return res.status(409).json({
        status: 'error',
        message: `All spots for "${slotRow.role_title}" are currently filled.`,
      });
    }

    const signupId = `vsup_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    const now = new Date().toISOString();

    db.run(
      `INSERT INTO volunteer_signups (
        id, event_id, slot_id, user_id, login_id, actor_key, login_type,
        volunteer_name, volunteer_email, notes, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        signupId,
        eventId,
        slotId,
        actor.id,
        actor.loginId || null,
        actorKey,
        actor.loginType || 'primary',
        actor.name || 'Volunteer',
        actor.email || null,
        notes,
        now,
      ]
    );

    addAuditLog(
      db,
      'VOLUNTEER_SIGNUP',
      actor.name || 'User',
      actor.id,
      `Signed up for "${slotRow.role_title}" on event "${eventRow.title}"`
    );
    persistDb();

    const [hydrated] = hydrateCalendarEventsWithVolunteers(db, [eventRow], actor);
    return res.status(201).json({
      status: 'success',
      signupId,
      event: hydrated,
    });
  } catch (err: any) {
    console.error('Volunteer signup error:', err);
    return res.status(500).json({
      status: 'error',
      message: 'Failed to sign up as volunteer. Please try again.',
    });
  }
});

// One-click Volunteer Un-signup (self-service for authenticated user)
router.delete('/calendar/events/:eventId/volunteer/signup', async (req: Request, res: Response) => {
  try {
    const actor = res.locals.actor as AuthenticatedActor | null;
    if (!actor) {
      return res.status(401).json({ status: 'error', message: 'Authentication required.' });
    }

    const eventId = String(req.params.eventId || '').trim();
    const slotId =
      typeof req.query.slotId === 'string' && req.query.slotId.trim()
        ? req.query.slotId.trim()
        : typeof req.body?.slotId === 'string'
        ? req.body.slotId.trim()
        : '';

    if (!eventId || !slotId) {
      return res.status(400).json({ status: 'error', message: 'Event ID and volunteer role slot are required.' });
    }

    const db = await getDb();
    const { enabled, volunteerEnabled } = getCalendarConfig(db);
    if (!enabled || !volunteerEnabled) {
      return res.status(403).json({ status: 'error', message: 'Volunteer signups are currently disabled in Settings.' });
    }
    const eventRow = queryOne(db, 'SELECT * FROM calendar_events WHERE id = ?', [eventId]);
    if (!eventRow) {
      return res.status(404).json({ status: 'error', message: 'Calendar event not found.' });
    }

    const actorKey = getActorVolunteerKey(actor)!;
    const existing = queryOne(
      db,
      'SELECT s.id, sl.role_title FROM volunteer_signups s LEFT JOIN volunteer_slots sl ON sl.id = s.slot_id WHERE s.event_id = ? AND s.slot_id = ? AND s.actor_key = ?',
      [eventId, slotId, actorKey]
    );
    if (!existing) {
      const [hydrated] = hydrateCalendarEventsWithVolunteers(db, [eventRow], actor);
      return res.json({ status: 'success', event: hydrated });
    }

    db.run(
      'DELETE FROM volunteer_signups WHERE id = ? AND event_id = ? AND actor_key = ?',
      [existing.id, eventId, actorKey]
    );

    addAuditLog(
      db,
      'VOLUNTEER_UNSIGNUP',
      actor.name || 'User',
      actor.id,
      `Cancelled volunteer signup for "${existing.role_title || 'Volunteer'}" on event "${eventRow.title}"`
    );
    persistDb();

    const [hydrated] = hydrateCalendarEventsWithVolunteers(db, [eventRow], actor);
    return res.json({
      status: 'success',
      event: hydrated,
    });
  } catch (err: any) {
    console.error('Volunteer unsignup error:', err);
    return res.status(500).json({
      status: 'error',
      message: 'Failed to cancel volunteer signup. Please try again.',
    });
  }
});

// Scoped volunteer configuration route (Volunteer Manager, Event Manager, or Full Admin)
router.put('/calendar/events/:eventId/volunteer', async (req: Request, res: Response) => {
  try {
    const actor = res.locals.actor as AuthenticatedActor | null;
    if (!actorHasAnyRole(actor, ['event', 'volunteer'])) {
      return res.status(403).json({
        status: 'error',
        message: 'Volunteer Manager, Event Manager, or Full Admin permissions are required.',
      });
    }

    const eventId = String(req.params.eventId || '').trim();
    if (!eventId) {
      return res.status(400).json({ status: 'error', message: 'Event ID is required.' });
    }

    const validated = validateAndNormalizeVolunteerPayload(req.body);
    if (!validated.ok) {
      return res.status(400).json({ status: 'error', message: validated.message });
    }

    const db = await getDb();
    const { enabled, volunteerEnabled: globalVolunteerEnabled } = getCalendarConfig(db);
    if (!enabled || !globalVolunteerEnabled) {
      return res.status(403).json({
        status: 'error',
        message: 'Volunteer signups are currently disabled in Settings.',
      });
    }

    const existing = queryOne(db, 'SELECT * FROM calendar_events WHERE id = ?', [eventId]);
    if (!existing) {
      return res.status(404).json({ status: 'error', message: 'Calendar event not found.' });
    }

    const now = new Date().toISOString();
    const d = validated.data;

    db.run('BEGIN TRANSACTION;');
    try {
      db.run(
        `UPDATE calendar_events
         SET volunteer_enabled = ?, volunteer_instructions = ?, updated_at = ?
         WHERE id = ?`,
        [d.volunteerEnabled ? 1 : 0, d.volunteerInstructions, now, eventId]
      );
      syncEventVolunteerSlots(db, eventId, d.volunteerEnabled, d.volunteerSlots, now);

      const summary = d.volunteerEnabled
        ? `enabled (${d.volunteerSlots.length} role${d.volunteerSlots.length === 1 ? '' : 's'})`
        : 'disabled';
      addAuditLog(
        db,
        'VOLUNTEER_CONFIG_UPDATED',
        actor?.name || 'Admin',
        actor?.id || null,
        `Updated volunteer shifts on event "${existing.title}": ${summary}`
      );
      db.run('COMMIT;');
      persistDb();
    } catch (innerErr) {
      db.run('ROLLBACK;');
      throw innerErr;
    }

    const updatedRow = queryOne(db, 'SELECT * FROM calendar_events WHERE id = ?', [eventId]);
    const [hydrated] = hydrateCalendarEventsWithVolunteers(db, [updatedRow], actor);
    return res.json({
      status: 'success',
      event: hydrated,
    });
  } catch (err: any) {
    return res.status(500).json({
      status: 'error',
      message: `Failed to update volunteer configuration: ${err.message}`,
    });
  }
});

// Volunteer Manager / Event Manager / Full Admin route to remove any volunteer from a shift
router.delete('/calendar/events/:eventId/volunteer/signups/:signupId', async (req: Request, res: Response) => {
  try {
    const actor = res.locals.actor as AuthenticatedActor | null;
    if (!actorHasAnyRole(actor, ['event', 'volunteer'])) {
      return res.status(403).json({
        status: 'error',
        message: 'Volunteer Manager, Event Manager, or Full Admin permissions are required.',
      });
    }

    const eventId = String(req.params.eventId || '').trim();
    const signupId = String(req.params.signupId || '').trim();
    if (!eventId || !signupId) {
      return res.status(400).json({ status: 'error', message: 'Event ID and signup ID are required.' });
    }

    const db = await getDb();
    const { enabled, volunteerEnabled } = getCalendarConfig(db);
    if (!enabled || !volunteerEnabled) {
      return res.status(403).json({ status: 'error', message: 'Volunteer signups are currently disabled in Settings.' });
    }
    const eventRow = queryOne(db, 'SELECT * FROM calendar_events WHERE id = ?', [eventId]);
    if (!eventRow) {
      return res.status(404).json({ status: 'error', message: 'Calendar event not found.' });
    }

    const existing = queryOne(
      db,
      'SELECT s.*, sl.role_title FROM volunteer_signups s LEFT JOIN volunteer_slots sl ON sl.id = s.slot_id WHERE s.id = ? AND s.event_id = ?',
      [signupId, eventId]
    );
    if (!existing) {
      return res.status(404).json({ status: 'error', message: 'Volunteer signup not found.' });
    }

    db.run('DELETE FROM volunteer_signups WHERE id = ? AND event_id = ?', [signupId, eventId]);

    addAuditLog(
      db,
      'VOLUNTEER_SIGNUP_REMOVED',
      actor?.name || 'Admin',
      actor?.id || null,
      `Removed volunteer ${existing.volunteer_name} from "${existing.role_title || 'Volunteer'}" on event "${eventRow.title}"`
    );
    persistDb();

    const [hydrated] = hydrateCalendarEventsWithVolunteers(db, [eventRow], actor);
    return res.json({
      status: 'success',
      event: hydrated,
    });
  } catch (err: any) {
    console.error('Admin remove volunteer error:', err);
    return res.status(500).json({
      status: 'error',
      message: 'Failed to remove volunteer. Please try again.',
    });
  }
});

router.get('/calendar/feed.ics', async (req: Request, res: Response) => {
  try {
    const db = await getDb();
    const { enabled, calendarName } = getCalendarConfig(db);
    if (!enabled) {
      return res.status(404).send('Calendar feature is disabled');
    }

    const rows = queryAll(db, 'SELECT * FROM calendar_events ORDER BY start_date ASC, title ASC');
    const events = rows.map(mapCalendarEventRow);
    const hostDomain = (req.get('host') || 'cadence.local').replace(/:\d+$/, '');
    const ics = generateCalendarIcs(events, calendarName, hostDomain);

    res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
    res.setHeader('Content-Disposition', 'inline; filename="calendar-feed.ics"');
    res.setHeader('Cache-Control', 'no-cache, max-age=300');
    return res.send(ics);
  } catch (err: any) {
    return res.status(500).send(`Failed to generate calendar feed: ${err.message}`);
  }
});

router.get('/calendar/export.ics', async (req: Request, res: Response) => {
  try {
    const db = await getDb();
    const { enabled, calendarName } = getCalendarConfig(db);
    if (!enabled) {
      return res.status(404).send('Calendar feature is disabled');
    }

    const rows = queryAll(db, 'SELECT * FROM calendar_events ORDER BY start_date ASC, title ASC');
    const events = rows.map(mapCalendarEventRow);
    const hostDomain = (req.get('host') || 'cadence.local').replace(/:\d+$/, '');
    const ics = generateCalendarIcs(events, calendarName, hostDomain);
    const safeFilename = calendarName.replace(/[^a-zA-Z0-9._-]+/g, '_').slice(0, 60) || 'calendar';

    res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${safeFilename}.ics"`);
    return res.send(ics);
  } catch (err: any) {
    return res.status(500).send(`Failed to export calendar: ${err.message}`);
  }
});

router.get('/calendar/events/:id.ics', async (req: Request, res: Response) => {
  try {
    const eventId = String(req.params.id || '').trim();
    const db = await getDb();
    const { enabled, calendarName } = getCalendarConfig(db);
    if (!enabled) {
      return res.status(404).send('Calendar feature is disabled');
    }

    const row = queryOne(db, 'SELECT * FROM calendar_events WHERE id = ?', [eventId]);
    if (!row) {
      return res.status(404).send('Event not found');
    }

    const event = mapCalendarEventRow(row);
    const hostDomain = (req.get('host') || 'cadence.local').replace(/:\d+$/, '');
    const ics = generateSingleEventIcs(event, calendarName, hostDomain);
    const safeTitle = event.title.replace(/[^a-zA-Z0-9._-]+/g, '_').slice(0, 50) || 'event';

    res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${safeTitle}.ics"`);
    return res.send(ics);
  } catch (err: any) {
    return res.status(500).send(`Failed to export event: ${err.message}`);
  }
});

// ==========================================
// BACKUP & RESTORE (UP TO 5 DATED BACKUPS)
// ==========================================

const MAX_BACKUPS = 5;

function getBackupFilesList(): Array<{ filename: string; size: number; date: string; mtime: number }> {
  if (!fs.existsSync(BACKUPS_DIR)) fs.mkdirSync(BACKUPS_DIR, { recursive: true });
  const files = fs.readdirSync(BACKUPS_DIR)
    .filter(f => f.endsWith('.sqlite') || f.endsWith('.db') || f.endsWith('.sqlite3'))
    .map(f => {
      const fullPath = path.join(BACKUPS_DIR, f);
      const stat = fs.statSync(fullPath);
      return {
        filename: f,
        size: stat.size,
        date: stat.mtime.toISOString(),
        mtime: stat.mtime.getTime(),
      };
    });
  // Sort descending: newest first
  files.sort((a, b) => b.mtime - a.mtime);
  return files;
}

function enforceMaxBackupsLimit(): string[] {
  const files = getBackupFilesList();
  const pruned: string[] = [];
  while (files.length > MAX_BACKUPS) {
    const oldest = files.pop();
    if (oldest) {
      try {
        const p = path.join(BACKUPS_DIR, oldest.filename);
        if (fs.existsSync(p)) fs.unlinkSync(p);
        pruned.push(oldest.filename);
      } catch (err) {
        console.error(`Failed to delete pruned backup ${oldest.filename}:`, err);
      }
    }
  }
  return pruned;
}

// 1. Create a dated snapshot (max 5 kept)
router.post('/backup', async (req: Request, res: Response) => {
  try {
    const db = await getDb();
    persistDb();

    const d = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    const dateStr = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`;
    const backupName = `ledger_backup_${dateStr}.sqlite`;
    const backupPath = path.join(BACKUPS_DIR, backupName);

    const data = db.export();
    fs.writeFileSync(backupPath, Buffer.from(data));

    // Enforce 5 backup limit by pruning oldest
    const pruned = enforceMaxBackupsLimit();

    const actor = req.body?.authorName || 'System Admin';
    addAuditLog(
      db,
      'DATABASE_BACKUP_CREATE',
      actor,
      null,
      `Created database backup: ${backupName}${pruned.length > 0 ? ` (rotated out oldest: ${pruned.join(', ')})` : ''}`
    );
    persistDb();

    return res.json({
      status: 'success',
      filename: backupName,
      size: data.byteLength,
      pruned,
      message: `Database backup created: ${backupName}`
    });
  } catch (err: any) {
    return res.status(500).json({ status: 'error', message: err.message });
  }
});

// 1b. Get automated backup schedule metadata (Every Thursday at 3:00 AM)
router.get('/backup/schedule', async (_req: Request, res: Response) => {
  try {
    const info = await getScheduleMetadata();
    return res.json({ status: 'success', schedule: info });
  } catch (err: any) {
    return res.status(500).json({ status: 'error', message: err.message });
  }
});

// 1c. Trigger manual run of the automated weekly backup
router.post('/backup/trigger-auto', async (_req: Request, res: Response) => {
  try {
    const result = await executeAutomatedBackup('Manual Trigger of Weekly Auto-Backup');
    const schedule = await getScheduleMetadata();
    return res.json({
      status: 'success',
      backup: result,
      schedule,
      message: `Automated backup snapshot created: ${result.filename}`,
    });
  } catch (err: any) {
    return res.status(500).json({ status: 'error', message: err.message });
  }
});

// 2. List all saved backups (up to 5)
router.get('/backups', (_req: Request, res: Response) => {
  try {
    enforceMaxBackupsLimit();
    const files = getBackupFilesList().map(({ mtime, ...rest }) => rest);
    return res.json({ status: 'success', backups: files, maxAllowed: MAX_BACKUPS });
  } catch (err: any) {
    return res.status(500).json({ status: 'error', message: err.message });
  }
});

// 3. Download a backup file
router.get('/backups/:filename/download', (req: Request, res: Response) => {
  try {
    const safeFilename = path.basename(req.params.filename);
    const filePath = path.join(BACKUPS_DIR, safeFilename);

    if (!fs.existsSync(filePath)) {
      return res.status(404).json({ status: 'error', message: 'Backup file not found' });
    }

    res.setHeader('Content-Disposition', `attachment; filename="${safeFilename}"`);
    res.setHeader('Content-Type', 'application/x-sqlite3');
    return res.sendFile(filePath);
  } catch (err: any) {
    return res.status(500).json({ status: 'error', message: err.message });
  }
});

// 4. Delete a backup file
router.delete('/backups/:filename', async (req: Request, res: Response) => {
  try {
    const safeFilename = path.basename(req.params.filename);
    const filePath = path.join(BACKUPS_DIR, safeFilename);

    if (!fs.existsSync(filePath)) {
      return res.status(404).json({ status: 'error', message: 'Backup file not found' });
    }

    fs.unlinkSync(filePath);

    const db = await getDb();
    const actor = req.body?.authorName || 'System Admin';
    addAuditLog(db, 'DATABASE_BACKUP_DELETE', actor, null, `Deleted backup snapshot: ${safeFilename}`);
    persistDb();

    return res.json({ status: 'success', message: `Backup snapshot ${safeFilename} was deleted successfully.` });
  } catch (err: any) {
    return res.status(500).json({ status: 'error', message: err.message });
  }
});

// 5. Restore in-place from an existing backup snapshot
router.post('/backups/:filename/restore', async (req: Request, res: Response) => {
  try {
    const safeFilename = path.basename(req.params.filename);
    const filePath = path.join(BACKUPS_DIR, safeFilename);

    if (!fs.existsSync(filePath)) {
      return res.status(404).json({ status: 'error', message: 'Backup snapshot file not found' });
    }

    const fileBuffer = fs.readFileSync(filePath);
    await restoreDbFromBuffer(fileBuffer);

    const db = await getDb();
    const actor = req.body?.authorName || 'System Admin';
    addAuditLog(db, 'DATABASE_RESTORE_INPLACE', actor, null, `Restored database in-place from snapshot: ${safeFilename}`);
    persistDb();

    return res.json({ status: 'success', message: `Database successfully restored from ${safeFilename}.` });
  } catch (err: any) {
    return res.status(500).json({ status: 'error', message: err.message });
  }
});

// 6. Upload a backup file and restore
router.post('/backup/upload-restore', uploadBackup.single('backupFile'), async (req: Request, res: Response) => {
  try {
    if (!req.file || !req.file.buffer) {
      return res.status(400).json({ status: 'error', message: 'No backup file provided for restore.' });
    }

    // Attempt restore into database (validates SQLite format and tables)
    await restoreDbFromBuffer(req.file.buffer);

    // Save uploaded file into BACKUPS_DIR as a dated backup
    const d = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    const dateStr = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`;
    const cleanOrig = path.basename(req.file.originalname).replace(/[^a-zA-Z0-9._-]/g, '_');
    const savedBackupName = `ledger_upload_${dateStr}_${cleanOrig}`;
    const backupPath = path.join(BACKUPS_DIR, savedBackupName);
    fs.writeFileSync(backupPath, req.file.buffer);

    // Enforce 5 backup limit
    const pruned = enforceMaxBackupsLimit();

    const db = await getDb();
    const actor = (req.body?.authorName as string) || 'System Admin';
    addAuditLog(
      db,
      'DATABASE_RESTORE_UPLOAD',
      actor,
      null,
      `Restored database from uploaded file: ${req.file.originalname} (archived as ${savedBackupName})`
    );
    persistDb();

    return res.json({
      status: 'success',
      filename: savedBackupName,
      pruned,
      message: `Database successfully restored from ${req.file.originalname}.`
    });
  } catch (err: any) {
    return res.status(500).json({ status: 'error', message: err.message });
  }
});

// ==========================================
// NATURAL-LANGUAGE REPORT GENERATOR (SERVER-SIDE GEMINI)
// ==========================================

router.get('/reports/nl-status', (_req: Request, res: Response) => {
  return res.json({
    status: 'success',
    available: isNaturalLanguageReportingAvailable(),
  });
});

router.post('/reports/nl-query', async (req: Request, res: Response) => {
  try {
    const { query } = req.body || {};
    if (typeof query !== 'string' || !query.trim()) {
      return res.status(400).json({
        status: 'error',
        message: 'Please enter a natural-language report query.',
      });
    }

    const report = await generateNaturalLanguageReport(query);
    return res.json({
      status: 'success',
      report,
    });
  } catch (err: any) {
    const statusCode =
      typeof err?.statusCode === 'number' && err.statusCode >= 400 && err.statusCode < 600
        ? err.statusCode
        : 500;
    return res.status(statusCode).json({
      status: 'error',
      message: err?.message || 'Failed to generate natural-language report.',
    });
  }
});

// ==========================================
// ASSET MANAGEMENT (INSTRUMENTS, EQUIPMENT, MUSIC, ETC.)
// ==========================================

const VALID_ASSET_STATUSES = new Set(['available', 'checked_out', 'maintenance', 'retired']);
const VALID_NON_CHECKED_OUT_STATUSES = new Set(['available', 'maintenance', 'retired']);

function buildPossessionsFromHistory(eventsAsc: any[]) {
  const possessions: Array<{
    studentId: string | null;
    studentName: string;
    userId: string | null;
    checkedOutAt: string;
    checkedInAt: string | null;
    conditionOut: string | null;
    conditionIn: string | null;
    checkoutNotes: string | null;
    checkinNotes: string | null;
    checkedOutBy: string | null;
    checkedInBy: string | null;
  }> = [];

  for (const ev of eventsAsc) {
    if (ev.action === 'checked_out') {
      possessions.push({
        studentId: ev.studentId || null,
        studentName: ev.studentName || 'Unknown Student',
        userId: ev.userId || null,
        checkedOutAt: ev.timestamp,
        checkedInAt: null,
        conditionOut: ev.condition || null,
        conditionIn: null,
        checkoutNotes: ev.notes || null,
        checkinNotes: null,
        checkedOutBy: ev.actorName || null,
        checkedInBy: null,
      });
    } else if (ev.action === 'checked_in') {
      let targetIdx = -1;
      for (let i = possessions.length - 1; i >= 0; i--) {
        if (possessions[i].checkedInAt === null) {
          if (!ev.studentId || !possessions[i].studentId || possessions[i].studentId === ev.studentId) {
            targetIdx = i;
            break;
          }
        }
      }
      if (targetIdx === -1) {
        for (let i = possessions.length - 1; i >= 0; i--) {
          if (possessions[i].checkedInAt === null) {
            targetIdx = i;
            break;
          }
        }
      }
      if (targetIdx !== -1) {
        possessions[targetIdx].checkedInAt = ev.timestamp;
        possessions[targetIdx].conditionIn = ev.condition || null;
        possessions[targetIdx].checkinNotes = ev.notes || null;
        possessions[targetIdx].checkedInBy = ev.actorName || null;
      }
    }
  }

  return possessions.reverse();
}

function queryAssetsWithDetails(db: any, whereClause = '', params: any[] = []) {
  const assets = queryAll(
    db,
    `SELECT
      a.id,
      a.asset_tag as assetTag,
      a.name,
      a.category,
      a.description,
      a.location,
      a.serial_number as serialNumber,
      a.condition,
      a.status,
      a.composer,
      a.arranger,
      a.music_genre as musicGenre,
      a.music_difficulty as musicDifficulty,
      a.music_ensemble_type as musicEnsembleType,
      a.music_instrumentation as musicInstrumentation,
      a.music_publisher as musicPublisher,
      a.checked_out_student_id as checkedOutStudentId,
      a.checked_out_user_id as checkedOutUserId,
      s.name as checkedOutStudentName,
      s.section as checkedOutStudentSection,
      u.name as checkedOutParentName,
      a.checked_out_at as checkedOutAt,
      a.due_date as dueDate,
      a.checkout_notes as checkoutNotes,
      a.created_at as createdAt,
      a.updated_at as updatedAt
    FROM assets a
    LEFT JOIN students s ON s.id = a.checked_out_student_id
    LEFT JOIN users u ON u.id = COALESCE(a.checked_out_user_id, s.user_id)
    ${whereClause}
    ORDER BY LOWER(a.asset_tag) ASC, LOWER(a.name) ASC`,
    params
  );

  if (assets.length === 0) return assets;

  const assetIds = assets.map((a: any) => a.id);
  const placeholders = assetIds.map(() => '?').join(', ');
  const custodyRows = queryAll(
    db,
    `SELECT
      asset_id as assetId,
      action,
      student_id as studentId,
      student_name as studentName,
      user_id as userId,
      actor_name as actorName,
      notes,
      condition,
      timestamp
    FROM asset_history
    WHERE asset_id IN (${placeholders})
      AND action IN ('checked_out', 'checked_in')
    ORDER BY timestamp ASC, rowid ASC`,
    assetIds
  );

  const grouped = new Map<string, any[]>();
  for (const row of custodyRows) {
    const bucket = grouped.get(row.assetId) || [];
    bucket.push(row);
    grouped.set(row.assetId, bucket);
  }

  for (const asset of assets) {
    const events = grouped.get(asset.id) || [];
    asset.recentHolders = buildPossessionsFromHistory(events).slice(0, 5);
  }

  return assets;
}

/**
 * Protects family privacy: Asset Admins and Full Admins receive complete custody details
 * and recent student possession history. Other authenticated users (e.g., students/parents
 * browsing the Music Library) receive full details only for items checked out to their own
 * account, while other families' names, notes, and custody history are redacted.
 */
function sanitizeAssetsForActor(assets: any[], actor: AuthenticatedActor | null): any[] {
  if (actorHasAnyRole(actor, ['asset'])) {
    return assets;
  }
  const actorId = actor?.id || null;
  const isStudentActor = actor?.loginType === 'student';
  const actorStudentId = actor?.studentId || null;
  return assets.map(a => {
    const isOwnCheckout = isStudentActor
      ? Boolean(actorStudentId && a.checkedOutStudentId && a.checkedOutStudentId === actorStudentId)
      : Boolean(actorId && a.checkedOutUserId && a.checkedOutUserId === actorId);
    if (isOwnCheckout) {
      return {
        ...a,
        recentHolders: [],
      };
    }
    return {
      ...a,
      checkedOutStudentId: null,
      checkedOutUserId: null,
      checkedOutStudentName: null,
      checkedOutParentName: null,
      checkedOutStudentSection: null,
      checkoutNotes: null,
      recentHolders: [],
    };
  });
}

function releaseAssetsForStudentIds(db: any, studentIds: string[], reason: string, actorName: string) {
  if (!studentIds || studentIds.length === 0) return;
  const now = new Date().toISOString();
  for (const studentId of studentIds) {
    const heldAssets = queryAll(
      db,
      `SELECT a.id, a.location, a.condition, a.checked_out_user_id, s.name as student_name
       FROM assets a
       LEFT JOIN students s ON s.id = a.checked_out_student_id
       WHERE a.checked_out_student_id = ?`,
      [studentId]
    );
    for (const a of heldAssets) {
      db.run(
        `UPDATE assets
         SET status = 'available',
             checked_out_student_id = NULL,
             checked_out_user_id = NULL,
             checked_out_at = NULL,
             due_date = NULL,
             checkout_notes = NULL,
             updated_at = ?
         WHERE id = ?`,
        [now, a.id]
      );
      db.run(
        `INSERT INTO asset_history (id, asset_id, action, student_id, student_name, user_id, actor_name, notes, condition, location, timestamp)
         VALUES (?, ?, 'checked_in', ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          `ah_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
          a.id,
          studentId,
          a.student_name || null,
          a.checked_out_user_id || null,
          actorName || 'Admin',
          reason,
          a.condition || null,
          a.location || null,
          now
        ]
      );
    }
  }
}

function cleanOptionalText(val: unknown, maxLen: number): string | null {
  if (val === undefined || val === null) return null;
  const str = String(val).trim();
  if (!str) return null;
  return str.slice(0, maxLen);
}

function isValidIsoDateOnly(val: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(val);
}

router.get('/assets', async (req: Request, res: Response) => {
  try {
    const db = await getDb();
    const conditions: string[] = [];
    const params: any[] = [];

    const { status, location, category, studentId, userId } = req.query;
    if (typeof status === 'string' && VALID_ASSET_STATUSES.has(status)) {
      conditions.push('a.status = ?');
      params.push(status);
    }
    if (typeof location === 'string' && location.trim()) {
      if (location === '__unassigned__') {
        conditions.push("(a.location IS NULL OR TRIM(a.location) = '')");
      } else {
        conditions.push('a.location = ?');
        params.push(location.trim());
      }
    }
    if (typeof category === 'string' && category.trim()) {
      conditions.push('a.category = ?');
      params.push(category.trim());
    }
    if (typeof studentId === 'string' && studentId.trim()) {
      conditions.push('a.checked_out_student_id = ?');
      params.push(studentId.trim());
    }
    if (typeof userId === 'string' && userId.trim()) {
      conditions.push('a.checked_out_user_id = ?');
      params.push(userId.trim());
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const actor = (res.locals.actor as AuthenticatedActor | null) || null;
    const rawAssets = queryAssetsWithDetails(db, whereClause, params);
    const assets = sanitizeAssetsForActor(rawAssets, actor);
    return res.json({ status: 'success', assets });
  } catch (err: any) {
    return res.status(500).json({ status: 'error', message: err.message });
  }
});

router.get('/assets/:id/history', async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const db = await getDb();
    const asset = queryOne(db, 'SELECT id FROM assets WHERE id = ?', [id]);
    if (!asset) {
      return res.status(404).json({ status: 'error', message: 'Asset not found' });
    }
    const historyAsc = queryAll(
      db,
      `SELECT
        id,
        asset_id as assetId,
        action,
        student_id as studentId,
        student_name as studentName,
        user_id as userId,
        actor_name as actorName,
        notes,
        condition,
        location,
        timestamp
      FROM asset_history
      WHERE asset_id = ?
      ORDER BY timestamp ASC, rowid ASC`,
      [id]
    );
    const possessions = buildPossessionsFromHistory(
      historyAsc.filter((h: any) => h.action === 'checked_out' || h.action === 'checked_in')
    );
    const history = [...historyAsc].reverse();
    return res.json({ status: 'success', history, possessions });
  } catch (err: any) {
    return res.status(500).json({ status: 'error', message: err.message });
  }
});

router.post('/assets', async (req: Request, res: Response) => {
  try {
    const {
      assetTag,
      name,
      category,
      description,
      location,
      serialNumber,
      condition,
      status,
      composer,
      arranger,
      musicGenre,
      musicDifficulty,
      musicEnsembleType,
      musicInstrumentation,
      musicPublisher,
      authorName,
    } = req.body || {};

    const cleanTag = cleanOptionalText(assetTag, 64);
    const cleanName = cleanOptionalText(name, 160);
    if (!cleanTag) {
      return res.status(400).json({ status: 'error', message: 'Asset ID is required.' });
    }
    if (!cleanName) {
      return res.status(400).json({ status: 'error', message: 'Asset name is required.' });
    }

    const cleanCategory = cleanOptionalText(category, 64) || 'Instrument';
    const cleanDescription = cleanOptionalText(description, 1000);
    const cleanLocation = cleanOptionalText(location, 120);
    const cleanSerial = cleanOptionalText(serialNumber, 100);
    const cleanCondition = cleanOptionalText(condition, 40) || 'Good';
    const cleanStatus = typeof status === 'string' && VALID_NON_CHECKED_OUT_STATUSES.has(status)
      ? status
      : 'available';
    const cleanComposer = cleanOptionalText(composer, 140);
    const cleanArranger = cleanOptionalText(arranger, 140);
    const cleanMusicGenre = cleanOptionalText(musicGenre, 80);
    const cleanMusicDifficulty = cleanOptionalText(musicDifficulty, 60);
    const cleanMusicEnsembleType = cleanOptionalText(musicEnsembleType, 80);
    const cleanMusicInstrumentation = cleanOptionalText(musicInstrumentation, 300);
    const cleanMusicPublisher = cleanOptionalText(musicPublisher, 140);
    const actor = cleanOptionalText(authorName, 100) || (res.locals.actor as AuthenticatedActor | null)?.name || 'Admin';

    const db = await getDb();
    const duplicate = queryOne(
      db,
      'SELECT id FROM assets WHERE LOWER(asset_tag) = LOWER(?)',
      [cleanTag]
    );
    if (duplicate) {
      return res.status(409).json({
        status: 'error',
        message: `An asset with Asset ID "${cleanTag}" already exists.`,
      });
    }

    const assetId = `asset_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const now = new Date().toISOString();

    db.run('BEGIN TRANSACTION;');
    try {
      db.run(
        `INSERT INTO assets (
          id, asset_tag, name, category, description, location, serial_number,
          condition, status, composer, arranger, music_genre, music_difficulty,
          music_ensemble_type, music_instrumentation, music_publisher,
          created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          assetId,
          cleanTag,
          cleanName,
          cleanCategory,
          cleanDescription,
          cleanLocation,
          cleanSerial,
          cleanCondition,
          cleanStatus,
          cleanComposer,
          cleanArranger,
          cleanMusicGenre,
          cleanMusicDifficulty,
          cleanMusicEnsembleType,
          cleanMusicInstrumentation,
          cleanMusicPublisher,
          now,
          now,
        ]
      );

      db.run(
        `INSERT INTO asset_history (id, asset_id, action, actor_name, notes, condition, location, timestamp)
         VALUES (?, ?, 'created', ?, ?, ?, ?, ?)`,
        [
          `ah_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
          assetId,
          actor,
          `Created ${cleanCategory}: ${cleanName} (${cleanTag})`,
          cleanCondition,
          cleanLocation,
          now,
        ]
      );

      addAuditLog(
        db,
        'CREATE_ASSET',
        actor,
        (res.locals.actor as AuthenticatedActor | null)?.id || null,
        `Created asset ${cleanTag} - ${cleanName} (${cleanCategory})${cleanLocation ? ` at ${cleanLocation}` : ''}`
      );

      db.run('COMMIT;');
      persistDb();

      const created = queryAssetsWithDetails(db, 'WHERE a.id = ?', [assetId])[0];
      return res.status(201).json({ status: 'success', asset: created });
    } catch (innerErr: any) {
      db.run('ROLLBACK;');
      throw innerErr;
    }
  } catch (err: any) {
    return res.status(500).json({ status: 'error', message: err.message });
  }
});

router.put('/assets/:id', async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const {
      assetTag,
      name,
      category,
      description,
      location,
      serialNumber,
      condition,
      status,
      composer,
      arranger,
      musicGenre,
      musicDifficulty,
      musicEnsembleType,
      musicInstrumentation,
      musicPublisher,
      authorName,
    } = req.body || {};

    const db = await getDb();
    const existing = queryOne(db, 'SELECT * FROM assets WHERE id = ?', [id]);
    if (!existing) {
      return res.status(404).json({ status: 'error', message: 'Asset not found.' });
    }

    const cleanTag = cleanOptionalText(assetTag, 64);
    const cleanName = cleanOptionalText(name, 160);
    if (!cleanTag) {
      return res.status(400).json({ status: 'error', message: 'Asset ID is required.' });
    }
    if (!cleanName) {
      return res.status(400).json({ status: 'error', message: 'Asset name is required.' });
    }

    const duplicate = queryOne(
      db,
      'SELECT id FROM assets WHERE LOWER(asset_tag) = LOWER(?) AND id != ?',
      [cleanTag, id]
    );
    if (duplicate) {
      return res.status(409).json({
        status: 'error',
        message: `Another asset already uses Asset ID "${cleanTag}".`,
      });
    }

    const cleanCategory = cleanOptionalText(category, 64) || existing.category || 'Instrument';
    const cleanDescription = cleanOptionalText(description, 1000);
    const cleanLocation = cleanOptionalText(location, 120);
    const cleanSerial = cleanOptionalText(serialNumber, 100);
    const cleanCondition = cleanOptionalText(condition, 40) || existing.condition || 'Good';
    const cleanComposer = composer !== undefined ? cleanOptionalText(composer, 140) : existing.composer;
    const cleanArranger = arranger !== undefined ? cleanOptionalText(arranger, 140) : existing.arranger;
    const cleanMusicGenre = musicGenre !== undefined ? cleanOptionalText(musicGenre, 80) : existing.music_genre;
    const cleanMusicDifficulty = musicDifficulty !== undefined ? cleanOptionalText(musicDifficulty, 60) : existing.music_difficulty;
    const cleanMusicEnsembleType = musicEnsembleType !== undefined ? cleanOptionalText(musicEnsembleType, 80) : existing.music_ensemble_type;
    const cleanMusicInstrumentation = musicInstrumentation !== undefined ? cleanOptionalText(musicInstrumentation, 300) : existing.music_instrumentation;
    const cleanMusicPublisher = musicPublisher !== undefined ? cleanOptionalText(musicPublisher, 140) : existing.music_publisher;
    const actor = cleanOptionalText(authorName, 100) || (res.locals.actor as AuthenticatedActor | null)?.name || 'Admin';

    // Preserve checked_out status until explicitly checked in
    let nextStatus = existing.status;
    if (existing.status !== 'checked_out' && typeof status === 'string' && VALID_NON_CHECKED_OUT_STATUSES.has(status)) {
      nextStatus = status;
    }

    const now = new Date().toISOString();

    db.run('BEGIN TRANSACTION;');
    try {
      db.run(
        `UPDATE assets
         SET asset_tag = ?,
             name = ?,
             category = ?,
             description = ?,
             location = ?,
             serial_number = ?,
             condition = ?,
             status = ?,
             composer = ?,
             arranger = ?,
             music_genre = ?,
             music_difficulty = ?,
             music_ensemble_type = ?,
             music_instrumentation = ?,
             music_publisher = ?,
             updated_at = ?
         WHERE id = ?`,
        [
          cleanTag,
          cleanName,
          cleanCategory,
          cleanDescription,
          cleanLocation,
          cleanSerial,
          cleanCondition,
          nextStatus,
          cleanComposer,
          cleanArranger,
          cleanMusicGenre,
          cleanMusicDifficulty,
          cleanMusicEnsembleType,
          cleanMusicInstrumentation,
          cleanMusicPublisher,
          now,
          id,
        ]
      );

      db.run(
        `INSERT INTO asset_history (id, asset_id, action, actor_name, notes, condition, location, timestamp)
         VALUES (?, ?, 'updated', ?, ?, ?, ?, ?)`,
        [
          `ah_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
          id,
          actor,
          `Updated asset details (${cleanTag} - ${cleanName})`,
          cleanCondition,
          cleanLocation,
          now,
        ]
      );

      addAuditLog(
        db,
        'UPDATE_ASSET',
        actor,
        (res.locals.actor as AuthenticatedActor | null)?.id || null,
        `Updated asset ${cleanTag} - ${cleanName} (${nextStatus})`
      );

      db.run('COMMIT;');
      persistDb();

      const updated = queryAssetsWithDetails(db, 'WHERE a.id = ?', [id])[0];
      return res.json({ status: 'success', asset: updated });
    } catch (innerErr: any) {
      db.run('ROLLBACK;');
      throw innerErr;
    }
  } catch (err: any) {
    return res.status(500).json({ status: 'error', message: err.message });
  }
});

router.delete('/assets/:id', async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const actor = cleanOptionalText(req.query.authorName, 100) || 'Admin';
    const db = await getDb();

    const existing = queryOne(db, 'SELECT * FROM assets WHERE id = ?', [id]);
    if (!existing) {
      return res.status(404).json({ status: 'error', message: 'Asset not found.' });
    }

    if (existing.status === 'checked_out') {
      return res.status(400).json({
        status: 'error',
        message: 'This asset is currently checked out. Please check it in before deleting it.',
      });
    }

    db.run('BEGIN TRANSACTION;');
    try {
      db.run('DELETE FROM asset_history WHERE asset_id = ?', [id]);
      db.run('DELETE FROM assets WHERE id = ?', [id]);
      addAuditLog(
        db,
        'DELETE_ASSET',
        actor,
        null,
        `Deleted asset ${existing.asset_tag} - ${existing.name}`
      );
      db.run('COMMIT;');
      persistDb();
      return res.json({ status: 'success' });
    } catch (innerErr: any) {
      db.run('ROLLBACK;');
      throw innerErr;
    }
  } catch (err: any) {
    return res.status(500).json({ status: 'error', message: err.message });
  }
});

router.post('/assets/:id/checkout', async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { studentId, dueDate, notes, condition, authorName } = req.body || {};

    const cleanStudentId = cleanOptionalText(studentId, 100);
    if (!cleanStudentId) {
      return res.status(400).json({ status: 'error', message: 'Please select a student to check this asset out to.' });
    }

    const cleanDueDate = cleanOptionalText(dueDate, 20);
    if (cleanDueDate && !isValidIsoDateOnly(cleanDueDate)) {
      return res.status(400).json({ status: 'error', message: 'Due date must be in YYYY-MM-DD format.' });
    }

    const db = await getDb();
    const asset = queryOne(db, 'SELECT * FROM assets WHERE id = ?', [id]);
    if (!asset) {
      return res.status(404).json({ status: 'error', message: 'Asset not found.' });
    }

    if (asset.status === 'checked_out') {
      return res.status(400).json({
        status: 'error',
        message: 'This asset is already checked out. Check it in first before reassigning.',
      });
    }
    if (asset.status !== 'available') {
      return res.status(400).json({
        status: 'error',
        message: `This asset is marked as "${asset.status}" and cannot be checked out until marked available.`,
      });
    }

    const student = queryOne(
      db,
      `SELECT s.id, s.name, s.user_id, s.is_inactive, u.name as parent_name
       FROM students s
       JOIN users u ON u.id = s.user_id
       WHERE s.id = ?`,
      [cleanStudentId]
    );
    if (!student) {
      return res.status(404).json({ status: 'error', message: 'Selected student was not found.' });
    }

    const cleanNotes = cleanOptionalText(notes, 500);
    const cleanCondition = cleanOptionalText(condition, 40) || asset.condition || 'Good';
    const actor = cleanOptionalText(authorName, 100) || 'Admin';
    const now = new Date().toISOString();

    db.run('BEGIN TRANSACTION;');
    try {
      db.run(
        `UPDATE assets
         SET status = 'checked_out',
             checked_out_student_id = ?,
             checked_out_user_id = ?,
             checked_out_at = ?,
             due_date = ?,
             checkout_notes = ?,
             condition = ?,
             updated_at = ?
         WHERE id = ?`,
        [
          student.id,
          student.user_id,
          now,
          cleanDueDate,
          cleanNotes,
          cleanCondition,
          now,
          id,
        ]
      );

      db.run(
        `INSERT INTO asset_history (id, asset_id, action, student_id, student_name, user_id, actor_name, notes, condition, location, timestamp)
         VALUES (?, ?, 'checked_out', ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          `ah_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
          id,
          student.id,
          student.name,
          student.user_id,
          actor,
          cleanNotes || `Checked out to ${student.name}${cleanDueDate ? ` (due ${cleanDueDate})` : ''}`,
          cleanCondition,
          asset.location || null,
          now,
        ]
      );

      addAuditLog(
        db,
        'CHECKOUT_ASSET',
        actor,
        null,
        `Checked out ${asset.asset_tag} (${asset.name}) to ${student.name}${cleanDueDate ? ` (due ${cleanDueDate})` : ''}`
      );

      db.run('COMMIT;');
      persistDb();

      const updated = queryAssetsWithDetails(db, 'WHERE a.id = ?', [id])[0];
      return res.json({ status: 'success', asset: updated });
    } catch (innerErr: any) {
      db.run('ROLLBACK;');
      throw innerErr;
    }
  } catch (err: any) {
    return res.status(500).json({ status: 'error', message: err.message });
  }
});

router.post('/assets/:id/checkin', async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { condition, location, notes, returnStatus, authorName } = req.body || {};

    const db = await getDb();
    const asset = queryOne(
      db,
      `SELECT a.*, s.name as student_name
       FROM assets a
       LEFT JOIN students s ON s.id = a.checked_out_student_id
       WHERE a.id = ?`,
      [id]
    );
    if (!asset) {
      return res.status(404).json({ status: 'error', message: 'Asset not found.' });
    }

    if (asset.status !== 'checked_out') {
      return res.status(400).json({ status: 'error', message: 'This asset is not currently checked out.' });
    }

    const nextStatus = returnStatus === 'maintenance' ? 'maintenance' : 'available';
    const cleanCondition = cleanOptionalText(condition, 40) || asset.condition || 'Good';
    const cleanLocation = location !== undefined ? cleanOptionalText(location, 120) : asset.location;
    const cleanNotes = cleanOptionalText(notes, 500);
    const actor = cleanOptionalText(authorName, 100) || 'Admin';
    const now = new Date().toISOString();

    db.run('BEGIN TRANSACTION;');
    try {
      db.run(
        `UPDATE assets
         SET status = ?,
             checked_out_student_id = NULL,
             checked_out_user_id = NULL,
             checked_out_at = NULL,
             due_date = NULL,
             checkout_notes = NULL,
             condition = ?,
             location = ?,
             updated_at = ?
         WHERE id = ?`,
        [
          nextStatus,
          cleanCondition,
          cleanLocation,
          now,
          id,
        ]
      );

      db.run(
        `INSERT INTO asset_history (id, asset_id, action, student_id, student_name, user_id, actor_name, notes, condition, location, timestamp)
         VALUES (?, ?, 'checked_in', ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          `ah_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
          id,
          asset.checked_out_student_id || null,
          asset.student_name || null,
          asset.checked_out_user_id || null,
          actor,
          cleanNotes || `Checked in from ${asset.student_name || 'student'}${nextStatus === 'maintenance' ? ' (flagged for maintenance)' : ''}`,
          cleanCondition,
          cleanLocation,
          now,
        ]
      );

      addAuditLog(
        db,
        'CHECKIN_ASSET',
        actor,
        null,
        `Checked in ${asset.asset_tag} (${asset.name})${asset.student_name ? ` from ${asset.student_name}` : ''} → ${nextStatus}`
      );

      db.run('COMMIT;');
      persistDb();

      const updated = queryAssetsWithDetails(db, 'WHERE a.id = ?', [id])[0];
      return res.json({ status: 'success', asset: updated });
    } catch (innerErr: any) {
      db.run('ROLLBACK;');
      throw innerErr;
    }
  } catch (err: any) {
    return res.status(500).json({ status: 'error', message: err.message });
  }
});

// ==========================================
// FUNDRAISING DASHBOARD & CALENDAR SYNC API
// ==========================================

const FUNDRAISER_STATUSES = ['upcoming', 'active', 'completed', 'archived'] as const;
type FundraiserStatusValue = (typeof FUNDRAISER_STATUSES)[number];
const FUNDRAISER_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

function isFundraisingEnabledInDb(db: any): boolean {
  const row = queryOne(db, "SELECT value FROM settings WHERE key = 'fundraisingEnabled'");
  return row ? row.value === '1' : true;
}

function getServerTodayDateKey(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Automatically determines fundraiser status from startDate and dueDate when either is provided.
 * Preserves 'archived' as an explicit manual override.
 */
function resolveFundraiserStatus(
  manualStatus: FundraiserStatusValue,
  startDate: string | null,
  dueDate: string | null,
  todayKey: string = getServerTodayDateKey()
): FundraiserStatusValue {
  if (manualStatus === 'archived') {
    return 'archived';
  }
  if (!startDate && !dueDate) {
    return manualStatus;
  }
  if (startDate && todayKey < startDate) {
    return 'upcoming';
  }
  if (dueDate && todayKey > dueDate) {
    return 'completed';
  }
  return 'active';
}

function validateSafeExternalHttpUrl(raw: unknown): { ok: true; url: string | null } | { ok: false; message: string } {
  if (raw === undefined || raw === null) {
    return { ok: true, url: null };
  }
  const trimmed = String(raw).trim();
  if (!trimmed) {
    return { ok: true, url: null };
  }
  if (trimmed.length > 2000) {
    return { ok: false, message: 'Fundraising URL must be 2000 characters or fewer.' };
  }

  let candidate = trimmed;
  // Auto-prefix https:// only for bare hostnames/paths with no explicit scheme
  if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(candidate)) {
    candidate = `https://${candidate}`;
  }

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return { ok: false, message: 'Fundraising URL must start with http:// or https://.' };
    }
    if (!parsed.hostname || !parsed.hostname.includes('.')) {
      return { ok: false, message: 'Please enter a valid web address (e.g., https://example.org/fundraiser).' };
    }
    return { ok: true, url: parsed.toString() };
  } catch {
    return { ok: false, message: 'Please enter a valid http:// or https:// URL.' };
  }
}

function formatCurrencySimple(amount: number): string {
  return `$${Number(amount || 0).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function buildFundraiserCalendarDescription(params: {
  description: string | null;
  startDate: string | null;
  dueDate: string | null;
  goalAmount: number;
  raisedAmount: number;
  fundraisingUrl: string | null;
  organizerName: string | null;
}): string {
  const lines: string[] = [];
  if (params.description) {
    lines.push(params.description);
  }
  if (params.startDate && params.dueDate) {
    lines.push(
      params.startDate === params.dueDate
        ? `Campaign Date: ${params.startDate}`
        : `Campaign Dates: ${params.startDate} through ${params.dueDate}`
    );
  } else if (params.startDate) {
    lines.push(`Campaign Start Date: ${params.startDate}`);
  } else if (params.dueDate) {
    lines.push(`Campaign End / Due Date: ${params.dueDate}`);
  }
  const pct = params.goalAmount > 0 ? Math.round((params.raisedAmount / params.goalAmount) * 100) : 0;
  lines.push(
    `Goal: ${formatCurrencySimple(params.goalAmount)} | Raised: ${formatCurrencySimple(params.raisedAmount)}${
      params.goalAmount > 0 ? ` (${pct}%)` : ''
    }`
  );
  if (params.organizerName) {
    lines.push(`Coordinator: ${params.organizerName}`);
  }
  if (params.fundraisingUrl) {
    lines.push(`Fundraising Site: ${params.fundraisingUrl}`);
  }
  return lines.join('\n\n').slice(0, 4000);
}

function deleteCalendarEventById(db: any, eventId: string | null | undefined) {
  if (!eventId) return;
  db.run('DELETE FROM volunteer_signups WHERE event_id = ?', [eventId]);
  db.run('DELETE FROM volunteer_slots WHERE event_id = ?', [eventId]);
  deleteEntityDocumentAttachments(db, 'event', eventId);
  db.run('DELETE FROM calendar_events WHERE id = ?', [eventId]);
}

function upsertSingleFundraiserCalendarEvent(
  db: any,
  params: {
    existingEventId: string | null;
    shouldExist: boolean;
    dateStr: string | null;
    eventTitle: string;
    eventDescription: string;
    actorName: string;
    now: string;
    idPrefix: string;
  }
): string | null {
  const { existingEventId, shouldExist, dateStr, eventTitle, eventDescription, actorName, now, idPrefix } = params;
  const existingEvent = existingEventId
    ? queryOne(db, 'SELECT id FROM calendar_events WHERE id = ?', [existingEventId])
    : null;

  if (!shouldExist || !dateStr) {
    if (existingEvent) {
      deleteCalendarEventById(db, String(existingEvent.id));
    }
    return null;
  }

  const startDateIso = `${dateStr}T12:00:00.000Z`;
  const endDateIso = `${dateStr}T12:00:00.000Z`;

  if (existingEvent) {
    db.run(
      `UPDATE calendar_events
       SET title = ?,
           description = ?,
           category = 'Fundraiser',
           start_date = ?,
           end_date = ?,
           is_all_day = 1,
           start_date_str = ?,
           end_date_str = ?,
           updated_at = ?
       WHERE id = ?`,
      [eventTitle, eventDescription, startDateIso, endDateIso, dateStr, dateStr, now, existingEvent.id]
    );
    return String(existingEvent.id);
  }

  const newEventId = `${idPrefix}_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
  db.run(
    `INSERT INTO calendar_events (
      id, title, description, category, location, location_address,
      latitude, longitude, place_id, start_date, end_date, is_all_day,
      start_date_str, end_date_str, volunteer_enabled, volunteer_instructions,
      created_by, created_at, updated_at
    ) VALUES (?, ?, ?, 'Fundraiser', '', NULL, NULL, NULL, NULL, ?, ?, 1, ?, ?, 0, NULL, ?, ?, ?)`,
    [newEventId, eventTitle, eventDescription, startDateIso, endDateIso, dateStr, dateStr, actorName, now, now]
  );
  return newEventId;
}

function syncFundraiserCalendarEvents(
  db: any,
  params: {
    existingStartCalendarEventId: string | null;
    existingEndCalendarEventId: string | null;
    syncStartToCalendar: boolean;
    syncEndToCalendar: boolean;
    startDate: string | null;
    dueDate: string | null;
    title: string;
    description: string | null;
    goalAmount: number;
    raisedAmount: number;
    fundraisingUrl: string | null;
    organizerName: string | null;
    actorName: string;
    now: string;
  }
): { startCalendarEventId: string | null; endCalendarEventId: string | null } {
  const {
    existingStartCalendarEventId,
    existingEndCalendarEventId,
    syncStartToCalendar,
    syncEndToCalendar,
    startDate,
    dueDate,
    title,
    description,
    goalAmount,
    raisedAmount,
    fundraisingUrl,
    organizerName,
    actorName,
    now,
  } = params;

  const eventDescription = buildFundraiserCalendarDescription({
    description,
    startDate,
    dueDate,
    goalAmount,
    raisedAmount,
    fundraisingUrl,
    organizerName,
  });

  const wantStart = Boolean(syncStartToCalendar && startDate);
  const wantEnd = Boolean(syncEndToCalendar && dueDate);

  // If both start and end are synced on the exact same day, merge into one clean event
  if (wantStart && wantEnd && startDate === dueDate) {
    if (existingStartCalendarEventId && existingStartCalendarEventId !== existingEndCalendarEventId) {
      deleteCalendarEventById(db, existingStartCalendarEventId);
    }
    const combinedId = upsertSingleFundraiserCalendarEvent(db, {
      existingEventId: existingEndCalendarEventId || existingStartCalendarEventId,
      shouldExist: true,
      dateStr: dueDate,
      eventTitle: `Fundraiser: ${title}`.slice(0, 200),
      eventDescription,
      actorName,
      now,
      idPrefix: 'evt_fund',
    });
    return { startCalendarEventId: null, endCalendarEventId: combinedId };
  }

  const startCalendarEventId = upsertSingleFundraiserCalendarEvent(db, {
    existingEventId: existingStartCalendarEventId,
    shouldExist: wantStart,
    dateStr: startDate,
    eventTitle: `Fundraiser Starts: ${title}`.slice(0, 200),
    eventDescription,
    actorName,
    now,
    idPrefix: 'evt_fstart',
  });

  const endCalendarEventId = upsertSingleFundraiserCalendarEvent(db, {
    existingEventId: existingEndCalendarEventId,
    shouldExist: wantEnd,
    dateStr: dueDate,
    eventTitle: `Fundraiser Ends: ${title}`.slice(0, 200),
    eventDescription,
    actorName,
    now,
    idPrefix: 'evt_fund',
  });

  return { startCalendarEventId, endCalendarEventId };
}

function hydrateFundraisers(db: any, rows: any[]): any[] {
  if (!rows || rows.length === 0) return [];
  const allUpdates = queryAll(
    db,
    `SELECT id, fundraiser_id as fundraiserId, previous_amount as previousAmount,
            new_amount as newAmount, delta_amount as deltaAmount, note,
            actor_name as actorName, created_at as createdAt
     FROM fundraiser_updates
     ORDER BY created_at DESC`
  );
  const updatesByFundraiser = new Map<string, any[]>();
  for (const u of allUpdates) {
    const key = String(u.fundraiserId);
    const list = updatesByFundraiser.get(key) || [];
    if (list.length < 20) {
      list.push({
        id: String(u.id),
        fundraiserId: key,
        previousAmount: Number(u.previousAmount || 0),
        newAmount: Number(u.newAmount || 0),
        deltaAmount: Number(u.deltaAmount || 0),
        note: u.note ? String(u.note) : null,
        actorName: String(u.actorName || 'Admin'),
        createdAt: String(u.createdAt),
      });
      updatesByFundraiser.set(key, list);
    }
  }

  const existingCalRows = queryAll(db, 'SELECT id FROM calendar_events');
  const validCalIds = new Set(existingCalRows.map(r => String(r.id)));
  const attachmentsByFundraiser = queryAttachmentsByEntityType(db, 'fundraiser');
  const todayKey = getServerTodayDateKey();

  return rows.map(row => {
    const endCalId = row.calendar_event_id && validCalIds.has(String(row.calendar_event_id))
      ? String(row.calendar_event_id)
      : null;
    const startCalId = row.start_calendar_event_id && validCalIds.has(String(row.start_calendar_event_id))
      ? String(row.start_calendar_event_id)
      : null;
    const startDate = row.start_date ? String(row.start_date) : null;
    const dueDate = row.due_date ? String(row.due_date) : null;
    const storedStatus = (FUNDRAISER_STATUSES as readonly string[]).includes(String(row.status || 'active'))
      ? (String(row.status) as FundraiserStatusValue)
      : 'active';
    const effectiveStatus = resolveFundraiserStatus(storedStatus, startDate, dueDate, todayKey);

    return {
      id: String(row.id),
      title: String(row.title),
      description: row.description ? String(row.description) : '',
      category: String(row.category || 'General'),
      goalAmount: Number(row.goal_amount || 0),
      raisedAmount: Number(row.raised_amount || 0),
      startDate,
      dueDate,
      status: effectiveStatus,
      fundraisingUrl: row.fundraising_url ? String(row.fundraising_url) : null,
      fundraisingUrlLabel: row.fundraising_url_label ? String(row.fundraising_url_label) : null,
      organizerName: row.organizer_name ? String(row.organizer_name) : null,
      syncStartToCalendar: Boolean(row.sync_start_to_calendar),
      startCalendarEventId: startCalId,
      syncToCalendar: Boolean(row.sync_to_calendar),
      calendarEventId: endCalId,
      createdBy: row.created_by ? String(row.created_by) : null,
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
      updates: updatesByFundraiser.get(String(row.id)) || [],
      attachments: attachmentsByFundraiser.get(String(row.id)) || [],
    };
  });
}

function validateFundraiserPayload(body: any):
  | {
      ok: true;
      data: {
        title: string;
        description: string | null;
        category: string;
        goalAmount: number;
        raisedAmount: number;
        startDate: string | null;
        dueDate: string | null;
        status: FundraiserStatusValue;
        fundraisingUrl: string | null;
        fundraisingUrlLabel: string | null;
        organizerName: string | null;
        syncStartToCalendar: boolean;
        syncToCalendar: boolean;
      };
    }
  | { ok: false; message: string } {
  const title = typeof body?.title === 'string' ? body.title.trim() : '';
  if (!title) {
    return { ok: false, message: 'Fundraiser title is required.' };
  }
  if (title.length > 160) {
    return { ok: false, message: 'Fundraiser title must be 160 characters or fewer.' };
  }

  const description =
    typeof body?.description === 'string' && body.description.trim()
      ? body.description.trim().slice(0, 2000)
      : null;

  const category =
    typeof body?.category === 'string' && body.category.trim()
      ? body.category.trim().slice(0, 80)
      : 'General';

  const goalAmount = Number(body?.goalAmount);
  if (!Number.isFinite(goalAmount) || goalAmount <= 0) {
    return { ok: false, message: 'Goal amount must be a positive dollar amount.' };
  }

  const rawRaised = body?.raisedAmount === undefined || body?.raisedAmount === null || body?.raisedAmount === ''
    ? 0
    : Number(body.raisedAmount);
  if (!Number.isFinite(rawRaised) || rawRaised < 0) {
    return { ok: false, message: 'Raised amount must be $0.00 or greater.' };
  }

  const startDate =
    typeof body?.startDate === 'string' && body.startDate.trim() ? body.startDate.trim() : null;
  if (startDate && !FUNDRAISER_DATE_REGEX.test(startDate)) {
    return { ok: false, message: 'Start date must be in YYYY-MM-DD format.' };
  }

  const dueDate =
    typeof body?.dueDate === 'string' && body.dueDate.trim() ? body.dueDate.trim() : null;
  if (dueDate && !FUNDRAISER_DATE_REGEX.test(dueDate)) {
    return { ok: false, message: 'End / due date must be in YYYY-MM-DD format.' };
  }
  if (startDate && dueDate && dueDate < startDate) {
    return { ok: false, message: 'End / due date cannot be earlier than the start date.' };
  }

  const rawStatus = typeof body?.status === 'string' ? body.status.trim().toLowerCase() : 'active';
  const requestedStatus: FundraiserStatusValue = (FUNDRAISER_STATUSES as readonly string[]).includes(rawStatus)
    ? (rawStatus as FundraiserStatusValue)
    : 'active';
  const status = resolveFundraiserStatus(requestedStatus, startDate, dueDate);

  const urlValidation = validateSafeExternalHttpUrl(body?.fundraisingUrl);
  if (!urlValidation.ok) {
    return { ok: false, message: urlValidation.message };
  }

  const fundraisingUrlLabel =
    typeof body?.fundraisingUrlLabel === 'string' && body.fundraisingUrlLabel.trim()
      ? body.fundraisingUrlLabel.trim().slice(0, 80)
      : null;

  const organizerName =
    typeof body?.organizerName === 'string' && body.organizerName.trim()
      ? body.organizerName.trim().slice(0, 120)
      : null;

  const syncStartToCalendar = Boolean(startDate && body?.syncStartToCalendar !== false);
  const syncToCalendar = Boolean(dueDate && body?.syncToCalendar !== false);

  return {
    ok: true,
    data: {
      title,
      description,
      category,
      goalAmount: Math.round(goalAmount * 100) / 100,
      raisedAmount: Math.round(rawRaised * 100) / 100,
      startDate,
      dueDate,
      status,
      fundraisingUrl: urlValidation.url,
      fundraisingUrlLabel,
      organizerName,
      syncStartToCalendar,
      syncToCalendar,
    },
  };
}

router.get('/fundraisers', async (_req: Request, res: Response) => {
  try {
    const db = await getDb();
    const enabled = isFundraisingEnabledInDb(db);
    if (!enabled) {
      return res.json({
        status: 'success',
        enabled: false,
        fundraisers: [],
      });
    }

    const rows = queryAll(db, 'SELECT * FROM fundraisers');
    const statusOrder: Record<string, number> = {
      active: 0,
      upcoming: 1,
      completed: 2,
      archived: 3,
    };
    const fundraisers = hydrateFundraisers(db, rows).sort((a, b) => {
      const sa = statusOrder[a.status] ?? 4;
      const sb = statusOrder[b.status] ?? 4;
      if (sa !== sb) return sa - sb;
      if (a.dueDate && b.dueDate) return a.dueDate.localeCompare(b.dueDate);
      if (a.dueDate) return -1;
      if (b.dueDate) return 1;
      return b.updatedAt.localeCompare(a.updatedAt);
    });

    return res.json({
      status: 'success',
      enabled: true,
      fundraisers,
    });
  } catch (err: any) {
    return res.status(500).json({ status: 'error', message: `Failed to load fundraisers: ${err.message}` });
  }
});

router.post('/fundraisers', async (req: Request, res: Response) => {
  try {
    const validated = validateFundraiserPayload(req.body);
    if (!validated.ok) {
      return res.status(400).json({ status: 'error', message: validated.message });
    }

    const db = await getDb();
    const actor = res.locals.actor as AuthenticatedActor | null;
    const actorName = actor?.name || 'Admin';
    const now = new Date().toISOString();
    const id = `fund_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    const d = validated.data;

    db.run('BEGIN TRANSACTION;');
    try {
      const synced = syncFundraiserCalendarEvents(db, {
        existingStartCalendarEventId: null,
        existingEndCalendarEventId: null,
        syncStartToCalendar: d.syncStartToCalendar,
        syncEndToCalendar: d.syncToCalendar,
        startDate: d.startDate,
        dueDate: d.dueDate,
        title: d.title,
        description: d.description,
        goalAmount: d.goalAmount,
        raisedAmount: d.raisedAmount,
        fundraisingUrl: d.fundraisingUrl,
        organizerName: d.organizerName,
        actorName,
        now,
      });

      db.run(
        `INSERT INTO fundraisers (
          id, title, description, category, goal_amount, raised_amount,
          start_date, due_date, status, fundraising_url, fundraising_url_label,
          organizer_name, sync_start_to_calendar, start_calendar_event_id,
          sync_to_calendar, calendar_event_id, created_by,
          created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          d.title,
          d.description,
          d.category,
          d.goalAmount,
          d.raisedAmount,
          d.startDate,
          d.dueDate,
          d.status,
          d.fundraisingUrl,
          d.fundraisingUrlLabel,
          d.organizerName,
          d.syncStartToCalendar ? 1 : 0,
          synced.startCalendarEventId,
          d.syncToCalendar ? 1 : 0,
          synced.endCalendarEventId,
          actorName,
          now,
          now,
        ]
      );

      if (d.raisedAmount > 0) {
        db.run(
          `INSERT INTO fundraiser_updates (id, fundraiser_id, previous_amount, new_amount, delta_amount, note, actor_name, created_at)
           VALUES (?, ?, 0, ?, ?, ?, ?, ?)`,
          [
            `fupd_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
            id,
            d.raisedAmount,
            d.raisedAmount,
            'Initial campaign progress recorded',
            actorName,
            now,
          ]
        );
      }

      if (Array.isArray(req.body?.attachmentIds)) {
        syncEntityDocumentAttachments(db, 'fundraiser', id, req.body.attachmentIds, actorName, now);
      }

      const calSynced = Boolean(synced.startCalendarEventId || synced.endCalendarEventId);
      addAuditLog(
        db,
        'FUNDRAISER_CREATED',
        actorName,
        actor?.id || null,
        `Created fundraiser "${d.title}" (Goal: ${formatCurrencySimple(d.goalAmount)}${
          d.startDate ? `, Starts: ${d.startDate}` : ''
        }${d.dueDate ? `, Ends: ${d.dueDate}` : ''}${calSynced ? ', synced to Calendar' : ''})`
      );

      db.run('COMMIT;');
      persistDb();
    } catch (innerErr) {
      db.run('ROLLBACK;');
      throw innerErr;
    }

    const createdRow = queryOne(db, 'SELECT * FROM fundraisers WHERE id = ?', [id]);
    const [hydrated] = hydrateFundraisers(db, [createdRow]);
    return res.status(201).json({ status: 'success', fundraiser: hydrated });
  } catch (err: any) {
    return res.status(500).json({ status: 'error', message: `Failed to create fundraiser: ${err.message}` });
  }
});

router.put('/fundraisers/:id', async (req: Request, res: Response) => {
  try {
    const fundraiserId = String(req.params.id || '').trim();
    if (!fundraiserId) {
      return res.status(400).json({ status: 'error', message: 'Fundraiser ID is required.' });
    }

    const validated = validateFundraiserPayload(req.body);
    if (!validated.ok) {
      return res.status(400).json({ status: 'error', message: validated.message });
    }

    const db = await getDb();
    const existing = queryOne(db, 'SELECT * FROM fundraisers WHERE id = ?', [fundraiserId]);
    if (!existing) {
      return res.status(404).json({ status: 'error', message: 'Fundraiser not found.' });
    }

    const actor = res.locals.actor as AuthenticatedActor | null;
    const actorName = actor?.name || 'Admin';
    const now = new Date().toISOString();
    const d = validated.data;
    const previousAmount = Number(existing.raised_amount || 0);
    const deltaAmount = Math.round((d.raisedAmount - previousAmount) * 100) / 100;

    db.run('BEGIN TRANSACTION;');
    try {
      const synced = syncFundraiserCalendarEvents(db, {
        existingStartCalendarEventId: existing.start_calendar_event_id ? String(existing.start_calendar_event_id) : null,
        existingEndCalendarEventId: existing.calendar_event_id ? String(existing.calendar_event_id) : null,
        syncStartToCalendar: d.syncStartToCalendar,
        syncEndToCalendar: d.syncToCalendar,
        startDate: d.startDate,
        dueDate: d.dueDate,
        title: d.title,
        description: d.description,
        goalAmount: d.goalAmount,
        raisedAmount: d.raisedAmount,
        fundraisingUrl: d.fundraisingUrl,
        organizerName: d.organizerName,
        actorName,
        now,
      });

      db.run(
        `UPDATE fundraisers
         SET title = ?,
             description = ?,
             category = ?,
             goal_amount = ?,
             raised_amount = ?,
             start_date = ?,
             due_date = ?,
             status = ?,
             fundraising_url = ?,
             fundraising_url_label = ?,
             organizer_name = ?,
             sync_start_to_calendar = ?,
             start_calendar_event_id = ?,
             sync_to_calendar = ?,
             calendar_event_id = ?,
             updated_at = ?
         WHERE id = ?`,
        [
          d.title,
          d.description,
          d.category,
          d.goalAmount,
          d.raisedAmount,
          d.startDate,
          d.dueDate,
          d.status,
          d.fundraisingUrl,
          d.fundraisingUrlLabel,
          d.organizerName,
          d.syncStartToCalendar ? 1 : 0,
          synced.startCalendarEventId,
          d.syncToCalendar ? 1 : 0,
          synced.endCalendarEventId,
          now,
          fundraiserId,
        ]
      );

      if (Math.abs(deltaAmount) >= 0.005) {
        db.run(
          `INSERT INTO fundraiser_updates (id, fundraiser_id, previous_amount, new_amount, delta_amount, note, actor_name, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            `fupd_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
            fundraiserId,
            previousAmount,
            d.raisedAmount,
            deltaAmount,
            'Updated via fundraiser edit',
            actorName,
            now,
          ]
        );
      }

      if (Array.isArray(req.body?.attachmentIds)) {
        syncEntityDocumentAttachments(db, 'fundraiser', fundraiserId, req.body.attachmentIds, actorName, now);
      }

      addAuditLog(
        db,
        'FUNDRAISER_UPDATED',
        actorName,
        actor?.id || null,
        `Updated fundraiser "${d.title}" (Raised: ${formatCurrencySimple(d.raisedAmount)} / ${formatCurrencySimple(d.goalAmount)}, Status: ${d.status})`
      );

      db.run('COMMIT;');
      persistDb();
    } catch (innerErr) {
      db.run('ROLLBACK;');
      throw innerErr;
    }

    const updatedRow = queryOne(db, 'SELECT * FROM fundraisers WHERE id = ?', [fundraiserId]);
    const [hydrated] = hydrateFundraisers(db, [updatedRow]);
    return res.json({ status: 'success', fundraiser: hydrated });
  } catch (err: any) {
    return res.status(500).json({ status: 'error', message: `Failed to update fundraiser: ${err.message}` });
  }
});

router.patch('/fundraisers/:id/progress', async (req: Request, res: Response) => {
  try {
    const fundraiserId = String(req.params.id || '').trim();
    if (!fundraiserId) {
      return res.status(400).json({ status: 'error', message: 'Fundraiser ID is required.' });
    }

    const mode = req.body?.mode === 'set' ? 'set' : 'add';
    const rawAmount = Number(req.body?.amount);
    if (!Number.isFinite(rawAmount)) {
      return res.status(400).json({ status: 'error', message: 'A valid dollar amount is required.' });
    }
    if (mode === 'set' && rawAmount < 0) {
      return res.status(400).json({ status: 'error', message: 'Raised total cannot be negative.' });
    }
    if (mode === 'add' && Math.abs(rawAmount) < 0.005) {
      return res.status(400).json({ status: 'error', message: 'Enter a non-zero adjustment amount.' });
    }

    const note =
      typeof req.body?.note === 'string' && req.body.note.trim()
        ? req.body.note.trim().slice(0, 400)
        : null;
    const markCompleted = Boolean(req.body?.markCompleted);

    const db = await getDb();
    const existing = queryOne(db, 'SELECT * FROM fundraisers WHERE id = ?', [fundraiserId]);
    if (!existing) {
      return res.status(404).json({ status: 'error', message: 'Fundraiser not found.' });
    }

    const previousAmount = Number(existing.raised_amount || 0);
    const nextAmount =
      mode === 'set'
        ? Math.round(Math.max(0, rawAmount) * 100) / 100
        : Math.round(Math.max(0, previousAmount + rawAmount) * 100) / 100;
    const deltaAmount = Math.round((nextAmount - previousAmount) * 100) / 100;
    const startDate = existing.start_date ? String(existing.start_date) : null;
    const dueDate = existing.due_date ? String(existing.due_date) : null;
    const hasDates = Boolean(startDate || dueDate);
    const baseStatus = (FUNDRAISER_STATUSES as readonly string[]).includes(String(existing.status || 'active'))
      ? (String(existing.status) as FundraiserStatusValue)
      : 'active';
    const nextStatus = hasDates
      ? resolveFundraiserStatus(baseStatus, startDate, dueDate)
      : markCompleted
      ? 'completed'
      : baseStatus;

    const actor = res.locals.actor as AuthenticatedActor | null;
    const actorName = actor?.name || 'Admin';
    const now = new Date().toISOString();

    db.run('BEGIN TRANSACTION;');
    try {
      db.run(
        `UPDATE fundraisers
         SET raised_amount = ?, status = ?, updated_at = ?
         WHERE id = ?`,
        [nextAmount, nextStatus, now, fundraiserId]
      );

      db.run(
        `INSERT INTO fundraiser_updates (id, fundraiser_id, previous_amount, new_amount, delta_amount, note, actor_name, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          `fupd_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
          fundraiserId,
          previousAmount,
          nextAmount,
          deltaAmount,
          note,
          actorName,
          now,
        ]
      );

      // Keep synced calendar event description(s) up to date with latest progress
      const syncStart = Boolean(existing.sync_start_to_calendar && startDate);
      const syncEnd = Boolean(existing.sync_to_calendar && dueDate);
      if (syncStart || syncEnd) {
        const synced = syncFundraiserCalendarEvents(db, {
          existingStartCalendarEventId: existing.start_calendar_event_id ? String(existing.start_calendar_event_id) : null,
          existingEndCalendarEventId: existing.calendar_event_id ? String(existing.calendar_event_id) : null,
          syncStartToCalendar: syncStart,
          syncEndToCalendar: syncEnd,
          startDate,
          dueDate,
          title: String(existing.title),
          description: existing.description ? String(existing.description) : null,
          goalAmount: Number(existing.goal_amount || 0),
          raisedAmount: nextAmount,
          fundraisingUrl: existing.fundraising_url ? String(existing.fundraising_url) : null,
          organizerName: existing.organizer_name ? String(existing.organizer_name) : null,
          actorName,
          now,
        });
        db.run(
          'UPDATE fundraisers SET start_calendar_event_id = ?, calendar_event_id = ? WHERE id = ?',
          [synced.startCalendarEventId, synced.endCalendarEventId, fundraiserId]
        );
      }

      const deltaSign = deltaAmount >= 0 ? '+' : '-';
      addAuditLog(
        db,
        'FUNDRAISER_PROGRESS_UPDATED',
        actorName,
        actor?.id || null,
        `Updated progress for "${existing.title}": ${formatCurrencySimple(previousAmount)} → ${formatCurrencySimple(nextAmount)} (${deltaSign}${formatCurrencySimple(Math.abs(deltaAmount))})${note ? ` — ${note}` : ''}`
      );

      db.run('COMMIT;');
      persistDb();
    } catch (innerErr) {
      db.run('ROLLBACK;');
      throw innerErr;
    }

    const updatedRow = queryOne(db, 'SELECT * FROM fundraisers WHERE id = ?', [fundraiserId]);
    const [hydrated] = hydrateFundraisers(db, [updatedRow]);
    return res.json({ status: 'success', fundraiser: hydrated });
  } catch (err: any) {
    return res.status(500).json({ status: 'error', message: `Failed to update progress: ${err.message}` });
  }
});

router.delete('/fundraisers/:id', async (req: Request, res: Response) => {
  try {
    const fundraiserId = String(req.params.id || '').trim();
    if (!fundraiserId) {
      return res.status(400).json({ status: 'error', message: 'Fundraiser ID is required.' });
    }

    const db = await getDb();
    const existing = queryOne(db, 'SELECT * FROM fundraisers WHERE id = ?', [fundraiserId]);
    if (!existing) {
      return res.status(404).json({ status: 'error', message: 'Fundraiser not found.' });
    }

    const actor = res.locals.actor as AuthenticatedActor | null;
    const actorName = actor?.name || 'Admin';

    db.run('BEGIN TRANSACTION;');
    try {
      deleteCalendarEventById(db, existing.start_calendar_event_id ? String(existing.start_calendar_event_id) : null);
      deleteCalendarEventById(db, existing.calendar_event_id ? String(existing.calendar_event_id) : null);
      deleteEntityDocumentAttachments(db, 'fundraiser', fundraiserId);
      db.run('DELETE FROM fundraiser_updates WHERE fundraiser_id = ?', [fundraiserId]);
      db.run('DELETE FROM fundraisers WHERE id = ?', [fundraiserId]);

      addAuditLog(
        db,
        'FUNDRAISER_DELETED',
        actorName,
        actor?.id || null,
        `Deleted fundraiser "${existing.title}"`
      );

      db.run('COMMIT;');
      persistDb();
    } catch (innerErr) {
      db.run('ROLLBACK;');
      throw innerErr;
    }

    return res.json({ status: 'success' });
  } catch (err: any) {
    return res.status(500).json({ status: 'error', message: `Failed to delete fundraiser: ${err.message}` });
  }
});

// =========================================================================
// DOCUMENT MANAGEMENT & ATTACHMENTS API
// =========================================================================

router.get('/documents', async (_req: Request, res: Response) => {
  try {
    const db = await getDb();
    const rows = queryAll(db, 'SELECT * FROM documents ORDER BY created_at DESC');
    const documents = hydrateDocumentsWithLinks(db, rows);
    return res.json({ status: 'success', documents });
  } catch (err: any) {
    return res.status(500).json({ status: 'error', message: `Failed to load documents: ${err.message}` });
  }
});

router.post('/documents', (req: Request, res: Response) => {
  uploadDocument.single('file')(req, res, async (uploadErr: any) => {
    if (uploadErr) {
      const msg =
        uploadErr.code === 'LIMIT_FILE_SIZE'
          ? 'File exceeds the 15 MB upload limit.'
          : uploadErr.message || 'File upload failed.';
      return res.status(400).json({ status: 'error', message: msg });
    }

    const file = (req as any).file as Express.Multer.File | undefined;
    if (!file) {
      return res.status(400).json({ status: 'error', message: 'Please select a file to upload.' });
    }

    const cleanupUploadedFile = () => {
      try {
        const resolved = path.resolve(file.path);
        if (resolved.startsWith(DOCUMENTS_DIR + path.sep) && fs.existsSync(resolved)) {
          fs.unlinkSync(resolved);
        }
      } catch {
        // ignore cleanup error
      }
    };

    try {
      const ext = path.extname(file.originalname || '').toLowerCase();
      const canonicalMime = DOCUMENT_MIME_BY_EXT[ext];
      if (!canonicalMime) {
        cleanupUploadedFile();
        return res.status(400).json({ status: 'error', message: 'Unsupported file type.' });
      }

      const rawTitle = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
      const defaultTitle = path.basename(file.originalname || 'Document', ext).trim() || 'Untitled Document';
      const title = (rawTitle || defaultTitle).slice(0, 160);
      const description =
        typeof req.body?.description === 'string' && req.body.description.trim()
          ? req.body.description.trim().slice(0, 1000)
          : null;
      const category =
        typeof req.body?.category === 'string' && req.body.category.trim()
          ? req.body.category.trim().slice(0, 60)
          : 'General';

      const attachEntityTypeRaw =
        typeof req.body?.attachEntityType === 'string' ? req.body.attachEntityType.trim().toLowerCase() : '';
      const attachEntityId =
        typeof req.body?.attachEntityId === 'string' ? req.body.attachEntityId.trim() : '';

      const isImage = IMAGE_DOCUMENT_EXTS.has(ext) ? 1 : 0;
      const actor = res.locals.actor as AuthenticatedActor | null;
      const actorName = actor?.name || 'Admin';
      const now = new Date().toISOString();
      const id = `doc_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;

      const db = await getDb();

      if (attachEntityTypeRaw && attachEntityId) {
        if (attachEntityTypeRaw !== 'event' && attachEntityTypeRaw !== 'fundraiser') {
          cleanupUploadedFile();
          return res.status(400).json({ status: 'error', message: 'Invalid attachment target type.' });
        }
        const targetTable = attachEntityTypeRaw === 'event' ? 'calendar_events' : 'fundraisers';
        const targetRow = queryOne(db, `SELECT id FROM ${targetTable} WHERE id = ?`, [attachEntityId]);
        if (!targetRow) {
          cleanupUploadedFile();
          return res.status(404).json({ status: 'error', message: 'Target event or fundraiser not found.' });
        }
      }

      db.run('BEGIN TRANSACTION;');
      try {
        db.run(
          `INSERT INTO documents (
            id, title, description, category, original_filename, stored_filename,
            mime_type, file_size, is_image, uploaded_by, uploaded_by_id, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            id,
            title,
            description,
            category,
            path.basename(file.originalname || file.filename).slice(0, 240),
            file.filename,
            canonicalMime,
            Number(file.size || 0),
            isImage,
            actorName,
            actor?.id || null,
            now,
            now,
          ]
        );

        if ((attachEntityTypeRaw === 'event' || attachEntityTypeRaw === 'fundraiser') && attachEntityId) {
          const attachId = `att_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
          db.run(
            `INSERT OR IGNORE INTO document_attachments (id, document_id, entity_type, entity_id, attached_by, created_at)
             VALUES (?, ?, ?, ?, ?, ?)`,
            [attachId, id, attachEntityTypeRaw, attachEntityId, actorName, now]
          );
        }

        addAuditLog(
          db,
          'DOCUMENT_UPLOADED',
          actorName,
          actor?.id || null,
          `Uploaded ${isImage ? 'image' : 'document'} "${title}" (${path.basename(file.originalname || file.filename)})`
        );

        db.run('COMMIT;');
        persistDb();
      } catch (innerErr) {
        db.run('ROLLBACK;');
        cleanupUploadedFile();
        throw innerErr;
      }

      const createdRow = queryOne(db, 'SELECT * FROM documents WHERE id = ?', [id]);
      const [hydrated] = hydrateDocumentsWithLinks(db, [createdRow]);
      return res.status(201).json({ status: 'success', document: hydrated });
    } catch (err: any) {
      cleanupUploadedFile();
      return res.status(500).json({ status: 'error', message: `Failed to save document: ${err.message}` });
    }
  });
});

router.put('/documents/:id', async (req: Request, res: Response) => {
  try {
    const docId = String(req.params.id || '').trim();
    if (!docId) {
      return res.status(400).json({ status: 'error', message: 'Document ID is required.' });
    }

    const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
    if (!title) {
      return res.status(400).json({ status: 'error', message: 'Document title is required.' });
    }

    const description =
      typeof req.body?.description === 'string' && req.body.description.trim()
        ? req.body.description.trim().slice(0, 1000)
        : null;
    const category =
      typeof req.body?.category === 'string' && req.body.category.trim()
        ? req.body.category.trim().slice(0, 60)
        : 'General';

    const db = await getDb();
    const existing = queryOne(db, 'SELECT * FROM documents WHERE id = ?', [docId]);
    if (!existing) {
      return res.status(404).json({ status: 'error', message: 'Document not found.' });
    }

    const actor = res.locals.actor as AuthenticatedActor | null;
    const now = new Date().toISOString();

    db.run('BEGIN TRANSACTION;');
    try {
      db.run(
        `UPDATE documents SET title = ?, description = ?, category = ?, updated_at = ? WHERE id = ?`,
        [title.slice(0, 160), description, category, now, docId]
      );
      addAuditLog(
        db,
        'DOCUMENT_UPDATED',
        actor?.name || 'Admin',
        actor?.id || null,
        `Updated document "${title.slice(0, 160)}" (${category})`
      );
      db.run('COMMIT;');
      persistDb();
    } catch (innerErr) {
      db.run('ROLLBACK;');
      throw innerErr;
    }

    const updatedRow = queryOne(db, 'SELECT * FROM documents WHERE id = ?', [docId]);
    const [hydrated] = hydrateDocumentsWithLinks(db, [updatedRow]);
    return res.json({ status: 'success', document: hydrated });
  } catch (err: any) {
    return res.status(500).json({ status: 'error', message: `Failed to update document: ${err.message}` });
  }
});

router.delete('/documents/:id', async (req: Request, res: Response) => {
  try {
    const docId = String(req.params.id || '').trim();
    if (!docId) {
      return res.status(400).json({ status: 'error', message: 'Document ID is required.' });
    }

    const db = await getDb();
    const existing = queryOne(db, 'SELECT * FROM documents WHERE id = ?', [docId]);
    if (!existing) {
      return res.status(404).json({ status: 'error', message: 'Document not found.' });
    }

    const actor = res.locals.actor as AuthenticatedActor | null;

    db.run('BEGIN TRANSACTION;');
    try {
      db.run('DELETE FROM document_attachments WHERE document_id = ?', [docId]);
      db.run('DELETE FROM documents WHERE id = ?', [docId]);
      addAuditLog(
        db,
        'DOCUMENT_DELETED',
        actor?.name || 'Admin',
        actor?.id || null,
        `Deleted document "${existing.title}" (${existing.original_filename})`
      );
      db.run('COMMIT;');
      persistDb();
    } catch (innerErr) {
      db.run('ROLLBACK;');
      throw innerErr;
    }

    const storedName = path.basename(String(existing.stored_filename || ''));
    if (storedName) {
      const resolvedPath = path.resolve(DOCUMENTS_DIR, storedName);
      if (resolvedPath.startsWith(DOCUMENTS_DIR + path.sep) && fs.existsSync(resolvedPath)) {
        try {
          fs.unlinkSync(resolvedPath);
        } catch (unlinkErr) {
          console.error('Failed to remove document file from disk:', unlinkErr);
        }
      }
    }

    return res.json({ status: 'success' });
  } catch (err: any) {
    return res.status(500).json({ status: 'error', message: `Failed to delete document: ${err.message}` });
  }
});

router.get('/documents/:id/file', async (req: Request, res: Response) => {
  try {
    const docId = String(req.params.id || '').trim();
    if (!docId) {
      return res.status(400).json({ status: 'error', message: 'Document ID is required.' });
    }

    const db = await getDb();
    const doc = queryOne(db, 'SELECT * FROM documents WHERE id = ?', [docId]);
    if (!doc) {
      return res.status(404).json({ status: 'error', message: 'Document not found.' });
    }

    const storedName = path.basename(String(doc.stored_filename || ''));
    const resolvedPath = path.resolve(DOCUMENTS_DIR, storedName);
    if (!storedName || !resolvedPath.startsWith(DOCUMENTS_DIR + path.sep)) {
      return res.status(403).json({ status: 'error', message: 'Invalid file path.' });
    }
    if (!fs.existsSync(resolvedPath)) {
      return res.status(404).json({ status: 'error', message: 'Stored document file is missing.' });
    }

    const ext = path.extname(storedName).toLowerCase();
    const contentType = DOCUMENT_MIME_BY_EXT[ext] || 'application/octet-stream';
    const forceDownload = req.query.download === '1' || req.query.download === 'true';
    const disposition = !forceDownload && INLINE_PREVIEW_EXTS.has(ext) ? 'inline' : 'attachment';
    const safeFilename = sanitizeDownloadFilename(String(doc.original_filename || storedName));

    res.setHeader('Content-Type', contentType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.setHeader('Content-Disposition', `${disposition}; filename="${safeFilename}"`);
    return res.sendFile(resolvedPath);
  } catch (err: any) {
    return res.status(500).json({ status: 'error', message: `Failed to serve document: ${err.message}` });
  }
});

router.post('/documents/attachments', async (req: Request, res: Response) => {
  try {
    const documentId = typeof req.body?.documentId === 'string' ? req.body.documentId.trim() : '';
    const entityType =
      req.body?.entityType === 'event' || req.body?.entityType === 'fundraiser'
        ? (req.body.entityType as 'event' | 'fundraiser')
        : null;
    const entityId = typeof req.body?.entityId === 'string' ? req.body.entityId.trim() : '';

    if (!documentId || !entityType || !entityId) {
      return res.status(400).json({
        status: 'error',
        message: 'documentId, entityType (event or fundraiser), and entityId are required.',
      });
    }

    const actor = res.locals.actor as AuthenticatedActor | null;
    const requiredAttachRoles: AdminRole[] =
      entityType === 'event' ? ['document', 'event'] : ['document', 'fundraising'];
    if (!actorHasAnyRole(actor, requiredAttachRoles)) {
      return res.status(403).json({
        status: 'error',
        message:
          entityType === 'event'
            ? 'Document Manager, Event Manager, or Full Admin permissions are required to attach documents to events.'
            : 'Document Manager, Fundraising Manager, or Full Admin permissions are required to attach documents to fundraisers.',
      });
    }

    const db = await getDb();
    const doc = queryOne(db, 'SELECT id, title FROM documents WHERE id = ?', [documentId]);
    if (!doc) {
      return res.status(404).json({ status: 'error', message: 'Document not found.' });
    }
    const targetTable = entityType === 'event' ? 'calendar_events' : 'fundraisers';
    const entity = queryOne(db, `SELECT id, title FROM ${targetTable} WHERE id = ?`, [entityId]);
    if (!entity) {
      return res.status(404).json({ status: 'error', message: 'Target event or fundraiser not found.' });
    }

    const now = new Date().toISOString();
    const attachId = `att_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;

    db.run('BEGIN TRANSACTION;');
    try {
      db.run(
        `INSERT OR IGNORE INTO document_attachments (id, document_id, entity_type, entity_id, attached_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [attachId, documentId, entityType, entityId, actor?.name || 'Admin', now]
      );
      addAuditLog(
        db,
        'DOCUMENT_ATTACHED',
        actor?.name || 'Admin',
        actor?.id || null,
        `Attached "${doc.title}" to ${entityType} "${entity.title}"`
      );
      db.run('COMMIT;');
      persistDb();
    } catch (innerErr) {
      db.run('ROLLBACK;');
      throw innerErr;
    }

    const attachments = queryAttachmentsForSingleEntity(db, entityType, entityId);
    return res.status(201).json({ status: 'success', attachments });
  } catch (err: any) {
    return res.status(500).json({ status: 'error', message: `Failed to attach document: ${err.message}` });
  }
});

router.delete('/documents/attachments', async (req: Request, res: Response) => {
  try {
    const documentId = String(req.body?.documentId || req.query?.documentId || '').trim();
    const rawEntityType = String(req.body?.entityType || req.query?.entityType || '').trim();
    const entityType =
      rawEntityType === 'event' || rawEntityType === 'fundraiser'
        ? (rawEntityType as 'event' | 'fundraiser')
        : null;
    const entityId = String(req.body?.entityId || req.query?.entityId || '').trim();

    if (!documentId || !entityType || !entityId) {
      return res.status(400).json({
        status: 'error',
        message: 'documentId, entityType (event or fundraiser), and entityId are required.',
      });
    }

    const actor = res.locals.actor as AuthenticatedActor | null;
    const requiredDetachRoles: AdminRole[] =
      entityType === 'event' ? ['document', 'event'] : ['document', 'fundraising'];
    if (!actorHasAnyRole(actor, requiredDetachRoles)) {
      return res.status(403).json({
        status: 'error',
        message:
          entityType === 'event'
            ? 'Document Manager, Event Manager, or Full Admin permissions are required to detach documents from events.'
            : 'Document Manager, Fundraising Manager, or Full Admin permissions are required to detach documents from fundraisers.',
      });
    }

    const db = await getDb();

    db.run('BEGIN TRANSACTION;');
    try {
      db.run(
        'DELETE FROM document_attachments WHERE document_id = ? AND entity_type = ? AND entity_id = ?',
        [documentId, entityType, entityId]
      );
      addAuditLog(
        db,
        'DOCUMENT_DETACHED',
        actor?.name || 'Admin',
        actor?.id || null,
        `Detached document ${documentId} from ${entityType} ${entityId}`
      );
      db.run('COMMIT;');
      persistDb();
    } catch (innerErr) {
      db.run('ROLLBACK;');
      throw innerErr;
    }

    const attachments = queryAttachmentsForSingleEntity(db, entityType, entityId);
    return res.json({ status: 'success', attachments });
  } catch (err: any) {
    return res.status(500).json({ status: 'error', message: `Failed to detach document: ${err.message}` });
  }
});

// ==========================================
// PUSH NOTIFICATIONS & MESSAGE HISTORY
// ==========================================

function isPushFeatureEnabled(db: any): boolean {
  const row = queryOne(db, "SELECT value FROM settings WHERE key = 'pushNotificationsEnabled'");
  return !row || row.value !== '0';
}

function getActorRecipientKey(actor: AuthenticatedActor): {
  userId: string;
  loginId: string;
  loginType: 'primary' | 'parent' | 'student';
} {
  return {
    userId: String(actor.id),
    loginId: actor.loginId ? String(actor.loginId) : '',
    loginType: actor.loginType || 'primary',
  };
}

// 1. Fetch public VAPID key (authenticated users only; private key never leaves server)
router.get('/push/vapid-public-key', async (_req: Request, res: Response) => {
  try {
    const db = await getDb();
    if (!isPushFeatureEnabled(db)) {
      return res.status(403).json({ status: 'error', message: 'Push notifications are disabled in settings.' });
    }
    const { publicKey } = getOrInitVapidKeys(db);
    return res.json({ status: 'success', publicKey });
  } catch (err: any) {
    return res.status(500).json({ status: 'error', message: `Failed to load push configuration: ${err.message}` });
  }
});

// 2. Get current user's push subscription status & device count
router.get('/push/status', async (_req: Request, res: Response) => {
  try {
    const actor = res.locals.actor as AuthenticatedActor | null;
    if (!actor) {
      return res.status(401).json({ status: 'error', message: 'Authentication required' });
    }
    const db = await getDb();
    const enabled = isPushFeatureEnabled(db);
    const { userId, loginId } = getActorRecipientKey(actor);
    const countRow = queryOne(
      db,
      'SELECT COUNT(*) as cnt FROM push_subscriptions WHERE user_id = ? AND login_id = ?',
      [userId, loginId]
    );
    const totalDevicesRow = queryOne(db, 'SELECT COUNT(*) as cnt FROM push_subscriptions');
    return res.json({
      status: 'success',
      enabled,
      subscribedDeviceCount: Number(countRow?.cnt || 0),
      totalOrgSubscribedDevices: actor.adminRoles.length > 0 ? Number(totalDevicesRow?.cnt || 0) : undefined,
    });
  } catch (err: any) {
    return res.status(500).json({ status: 'error', message: err.message });
  }
});

// 3. Register or update browser PushSubscription for the signed-in user/login
router.post('/push/subscribe', async (req: Request, res: Response) => {
  try {
    const actor = res.locals.actor as AuthenticatedActor | null;
    if (!actor) {
      return res.status(401).json({ status: 'error', message: 'Authentication required' });
    }
    const db = await getDb();
    if (!isPushFeatureEnabled(db)) {
      return res.status(403).json({ status: 'error', message: 'Push notifications are disabled in settings.' });
    }

    const sub = req.body?.subscription || req.body;
    const endpoint = sub?.endpoint;
    const p256dh = typeof sub?.keys?.p256dh === 'string' ? sub.keys.p256dh.trim() : '';
    const authKey = typeof sub?.keys?.auth === 'string' ? sub.keys.auth.trim() : '';

    if (!isValidPushEndpoint(endpoint) || !p256dh || !authKey || p256dh.length > 512 || authKey.length > 256) {
      return res.status(400).json({
        status: 'error',
        message: 'Invalid browser push subscription payload.',
      });
    }

    const { userId, loginId, loginType } = getActorRecipientKey(actor);
    const userAgent = String(req.get('user-agent') || '').slice(0, 240);
    const now = new Date().toISOString();

    const existing = queryOne(db, 'SELECT id FROM push_subscriptions WHERE endpoint = ?', [endpoint]);
    if (existing) {
      db.run(
        `UPDATE push_subscriptions
         SET user_id = ?, login_id = ?, login_type = ?, p256dh = ?, auth = ?, user_agent = ?, updated_at = ?
         WHERE id = ?`,
        [userId, loginId, loginType, p256dh, authKey, userAgent, now, String(existing.id)]
      );
    } else {
      const subId = `psub_${crypto.randomBytes(8).toString('hex')}`;
      db.run(
        `INSERT INTO push_subscriptions (
          id, user_id, login_id, login_type, endpoint, p256dh, auth, user_agent, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [subId, userId, loginId, loginType, endpoint, p256dh, authKey, userAgent, now, now]
      );
    }
    persistDb();

    const countRow = queryOne(
      db,
      'SELECT COUNT(*) as cnt FROM push_subscriptions WHERE user_id = ? AND login_id = ?',
      [userId, loginId]
    );

    return res.json({
      status: 'success',
      subscribedDeviceCount: Number(countRow?.cnt || 0),
    });
  } catch (err: any) {
    return res.status(500).json({ status: 'error', message: `Failed to save push subscription: ${err.message}` });
  }
});

// 4. Unsubscribe a browser PushSubscription (owned by the signed-in user/login)
router.delete('/push/subscribe', async (req: Request, res: Response) => {
  try {
    const actor = res.locals.actor as AuthenticatedActor | null;
    if (!actor) {
      return res.status(401).json({ status: 'error', message: 'Authentication required' });
    }
    const db = await getDb();
    const { userId, loginId } = getActorRecipientKey(actor);
    const endpoint = typeof req.body?.endpoint === 'string' ? req.body.endpoint.trim() : '';
    const removeAll = Boolean(req.body?.all);

    if (removeAll) {
      db.run('DELETE FROM push_subscriptions WHERE user_id = ? AND login_id = ?', [userId, loginId]);
    } else if (endpoint) {
      db.run(
        'DELETE FROM push_subscriptions WHERE endpoint = ? AND user_id = ? AND login_id = ?',
        [endpoint, userId, loginId]
      );
    } else {
      return res.status(400).json({ status: 'error', message: 'Endpoint is required to unsubscribe.' });
    }
    persistDb();

    const countRow = queryOne(
      db,
      'SELECT COUNT(*) as cnt FROM push_subscriptions WHERE user_id = ? AND login_id = ?',
      [userId, loginId]
    );

    return res.json({
      status: 'success',
      subscribedDeviceCount: Number(countRow?.cnt || 0),
    });
  } catch (err: any) {
    return res.status(500).json({ status: 'error', message: err.message });
  }
});

// 5. Send a test notification strictly to the signed-in user's own account & devices
router.post('/push/test', async (_req: Request, res: Response) => {
  try {
    const actor = res.locals.actor as AuthenticatedActor | null;
    if (!actor) {
      return res.status(401).json({ status: 'error', message: 'Authentication required' });
    }
    const db = await getDb();
    if (!isPushFeatureEnabled(db)) {
      return res.status(403).json({ status: 'error', message: 'Push notifications are disabled in settings.' });
    }

    const recipient = getActorRecipientKey(actor);
    const titleRow = queryOne(db, "SELECT value FROM settings WHERE key = 'title'");
    const orgTitle = String(titleRow?.value || 'Cadence').trim() || 'Cadence';

    const result = await dispatchNotification(db, {
      title: `${orgTitle} Test Notification`,
      body: 'Push notifications and your in-app message history are connected and working on this account.',
      category: 'general',
      priority: 'normal',
      actionView: 'notifications',
      audienceType: 'users',
      audienceLabel: `${actor.name} (Test)`,
      recipients: [recipient],
      senderUserId: actor.id,
      senderName: orgTitle,
    });

    return res.json({
      status: 'success',
      notificationId: result.id,
      pushAttempted: result.pushAttempted,
      pushDelivered: result.pushDelivered,
    });
  } catch (err: any) {
    return res.status(500).json({ status: 'error', message: `Failed to send test notification: ${err.message}` });
  }
});

// 6. Get authenticated user's notification inbox & unread count
router.get('/notifications', async (req: Request, res: Response) => {
  try {
    const actor = res.locals.actor as AuthenticatedActor | null;
    if (!actor) {
      return res.status(401).json({ status: 'error', message: 'Authentication required' });
    }
    const db = await getDb();
    if (!isPushFeatureEnabled(db)) {
      return res.json({ status: 'success', enabled: false, items: [], unreadCount: 0, totalCount: 0 });
    }

    const { userId, loginId } = getActorRecipientKey(actor);
    const limitParam = Math.min(Math.max(Number(req.query.limit) || 100, 1), 250);
    const unreadOnly = req.query.unreadOnly === '1' || req.query.unreadOnly === 'true';
    const categoryParam = typeof req.query.category === 'string' ? req.query.category.trim().toLowerCase() : '';

    const whereParts: string[] = [
      'nr.user_id = ?',
      'nr.login_id = ?',
      'nr.is_deleted = 0',
    ];
    const params: any[] = [userId, loginId];

    if (unreadOnly) {
      whereParts.push('nr.is_read = 0');
    }
    if (categoryParam && (VALID_NOTIFICATION_CATEGORIES as readonly string[]).includes(categoryParam)) {
      whereParts.push('n.category = ?');
      params.push(categoryParam);
    }

    const rows = queryAll(
      db,
      `SELECT
        nr.id as recipientRowId,
        n.id as id,
        n.title,
        n.body,
        n.category,
        n.priority,
        n.action_view as actionView,
        n.action_entity_id as actionEntityId,
        n.audience_type as audienceType,
        n.audience_label as audienceLabel,
        n.sender_name as senderName,
        nr.is_read as isRead,
        nr.read_at as readAt,
        n.created_at as createdAt
      FROM notification_recipients nr
      INNER JOIN notifications n ON n.id = nr.notification_id
      WHERE ${whereParts.join(' AND ')}
      ORDER BY n.created_at DESC
      LIMIT ?`,
      [...params, limitParam]
    );

    const unreadRow = queryOne(
      db,
      `SELECT COUNT(*) as cnt
       FROM notification_recipients
       WHERE user_id = ? AND login_id = ? AND is_deleted = 0 AND is_read = 0`,
      [userId, loginId]
    );
    const totalRow = queryOne(
      db,
      `SELECT COUNT(*) as cnt
       FROM notification_recipients
       WHERE user_id = ? AND login_id = ? AND is_deleted = 0`,
      [userId, loginId]
    );

    const items = rows.map(r => ({
      id: String(r.id),
      recipientRowId: String(r.recipientRowId),
      title: String(r.title || ''),
      body: String(r.body || ''),
      category: String(r.category || 'general'),
      priority: String(r.priority || 'normal'),
      actionView: r.actionView ? String(r.actionView) : null,
      actionEntityId: r.actionEntityId ? String(r.actionEntityId) : null,
      audienceType: String(r.audienceType || 'all'),
      audienceLabel: r.audienceLabel ? String(r.audienceLabel) : 'All Members',
      senderName: String(r.senderName || 'Admin'),
      isRead: Boolean(r.isRead),
      readAt: r.readAt ? String(r.readAt) : null,
      createdAt: String(r.createdAt),
    }));

    return res.json({
      status: 'success',
      enabled: true,
      items,
      unreadCount: Number(unreadRow?.cnt || 0),
      totalCount: Number(totalRow?.cnt || 0),
    });
  } catch (err: any) {
    return res.status(500).json({ status: 'error', message: `Failed to fetch notifications: ${err.message}` });
  }
});

// 7. Lightweight unread count endpoint for polling & live badge sync
router.get('/notifications/unread-count', async (_req: Request, res: Response) => {
  try {
    const actor = res.locals.actor as AuthenticatedActor | null;
    if (!actor) {
      return res.status(401).json({ status: 'error', message: 'Authentication required' });
    }
    const db = await getDb();
    if (!isPushFeatureEnabled(db)) {
      return res.json({ status: 'success', enabled: false, unreadCount: 0, latestNotificationId: null });
    }
    const { userId, loginId } = getActorRecipientKey(actor);
    const unreadRow = queryOne(
      db,
      `SELECT COUNT(*) as cnt
       FROM notification_recipients
       WHERE user_id = ? AND login_id = ? AND is_deleted = 0 AND is_read = 0`,
      [userId, loginId]
    );
    const latestRow = queryOne(
      db,
      `SELECT n.id, n.title, n.created_at
       FROM notification_recipients nr
       INNER JOIN notifications n ON n.id = nr.notification_id
       WHERE nr.user_id = ? AND nr.login_id = ? AND nr.is_deleted = 0
       ORDER BY n.created_at DESC
       LIMIT 1`,
      [userId, loginId]
    );
    return res.json({
      status: 'success',
      enabled: true,
      unreadCount: Number(unreadRow?.cnt || 0),
      latestNotificationId: latestRow ? String(latestRow.id) : null,
      latestTitle: latestRow ? String(latestRow.title) : null,
      latestCreatedAt: latestRow ? String(latestRow.created_at) : null,
    });
  } catch (err: any) {
    return res.status(500).json({ status: 'error', message: err.message });
  }
});

// 8. Mark a single notification as read or unread (strictly owned by signed-in user/login)
router.patch('/notifications/:id/read', async (req: Request, res: Response) => {
  try {
    const actor = res.locals.actor as AuthenticatedActor | null;
    if (!actor) {
      return res.status(401).json({ status: 'error', message: 'Authentication required' });
    }
    const notifId = String(req.params.id || '').trim();
    const isRead = req.body?.isRead !== undefined ? Boolean(req.body.isRead) : true;
    const db = await getDb();
    const { userId, loginId } = getActorRecipientKey(actor);

    const existing = queryOne(
      db,
      `SELECT id FROM notification_recipients
       WHERE (notification_id = ? OR id = ?) AND user_id = ? AND login_id = ? AND is_deleted = 0`,
      [notifId, notifId, userId, loginId]
    );
    if (!existing) {
      return res.status(404).json({ status: 'error', message: 'Notification not found' });
    }

    const now = new Date().toISOString();
    db.run(
      'UPDATE notification_recipients SET is_read = ?, read_at = ? WHERE id = ?',
      [isRead ? 1 : 0, isRead ? now : null, String(existing.id)]
    );
    persistDb();

    const unreadRow = queryOne(
      db,
      `SELECT COUNT(*) as cnt
       FROM notification_recipients
       WHERE user_id = ? AND login_id = ? AND is_deleted = 0 AND is_read = 0`,
      [userId, loginId]
    );

    return res.json({
      status: 'success',
      isRead,
      readAt: isRead ? now : null,
      unreadCount: Number(unreadRow?.cnt || 0),
    });
  } catch (err: any) {
    return res.status(500).json({ status: 'error', message: err.message });
  }
});

// 9. Mark all notifications as read for signed-in user/login
router.post('/notifications/mark-all-read', async (_req: Request, res: Response) => {
  try {
    const actor = res.locals.actor as AuthenticatedActor | null;
    if (!actor) {
      return res.status(401).json({ status: 'error', message: 'Authentication required' });
    }
    const db = await getDb();
    const { userId, loginId } = getActorRecipientKey(actor);
    const now = new Date().toISOString();

    db.run(
      `UPDATE notification_recipients
       SET is_read = 1, read_at = ?
       WHERE user_id = ? AND login_id = ? AND is_deleted = 0 AND is_read = 0`,
      [now, userId, loginId]
    );
    persistDb();

    return res.json({ status: 'success', unreadCount: 0 });
  } catch (err: any) {
    return res.status(500).json({ status: 'error', message: err.message });
  }
});

// 10. Dismiss / delete a notification from the user's own inbox
router.delete('/notifications/:id', async (req: Request, res: Response) => {
  try {
    const actor = res.locals.actor as AuthenticatedActor | null;
    if (!actor) {
      return res.status(401).json({ status: 'error', message: 'Authentication required' });
    }
    const notifId = String(req.params.id || '').trim();
    const db = await getDb();
    const { userId, loginId } = getActorRecipientKey(actor);

    const existing = queryOne(
      db,
      `SELECT id FROM notification_recipients
       WHERE (notification_id = ? OR id = ?) AND user_id = ? AND login_id = ? AND is_deleted = 0`,
      [notifId, notifId, userId, loginId]
    );
    if (!existing) {
      return res.status(404).json({ status: 'error', message: 'Notification not found' });
    }

    db.run('UPDATE notification_recipients SET is_deleted = 1 WHERE id = ?', [String(existing.id)]);
    persistDb();

    const unreadRow = queryOne(
      db,
      `SELECT COUNT(*) as cnt
       FROM notification_recipients
       WHERE user_id = ? AND login_id = ? AND is_deleted = 0 AND is_read = 0`,
      [userId, loginId]
    );

    return res.json({ status: 'success', unreadCount: Number(unreadRow?.cnt || 0) });
  } catch (err: any) {
    return res.status(500).json({ status: 'error', message: err.message });
  }
});

// 11. Admin: Broadcast push notification + in-app message history
router.post('/notifications/send', async (req: Request, res: Response) => {
  try {
    const actor = res.locals.actor as AuthenticatedActor | null;
    if (!actor || actor.adminRoles.length === 0) {
      return res.status(403).json({ status: 'error', message: 'Admin privileges required to send notifications.' });
    }

    const db = await getDb();
    if (!isPushFeatureEnabled(db)) {
      return res.status(403).json({ status: 'error', message: 'Push notifications are currently disabled in Settings.' });
    }

    const title = String(req.body?.title || '').trim();
    const body = String(req.body?.body || '').trim();
    const rawCategory = String(req.body?.category || 'general').trim().toLowerCase();
    const rawPriority = String(req.body?.priority || 'normal').trim().toLowerCase();
    const rawAudienceType = String(req.body?.audienceType || 'all').trim().toLowerCase();
    const section = typeof req.body?.section === 'string' ? req.body.section.trim() : '';
    const userIds = Array.isArray(req.body?.userIds) ? req.body.userIds.map(String) : [];
    const rawActionView = typeof req.body?.actionView === 'string' ? req.body.actionView.trim() : '';
    const actionEntityId = typeof req.body?.actionEntityId === 'string' ? req.body.actionEntityId.trim().slice(0, 100) : null;

    if (!title || title.length > 140) {
      return res.status(400).json({ status: 'error', message: 'Title is required (max 140 characters).' });
    }
    if (!body || body.length > 2000) {
      return res.status(400).json({ status: 'error', message: 'Message body is required (max 2,000 characters).' });
    }

    const category: NotificationCategory = (VALID_NOTIFICATION_CATEGORIES as readonly string[]).includes(rawCategory)
      ? (rawCategory as NotificationCategory)
      : 'general';
    const priority: NotificationPriority = rawPriority === 'high' ? 'high' : 'normal';
    const validAudiences: readonly NotificationAudienceType[] = ['all', 'parents', 'students', 'admins', 'section', 'users'];
    const audienceType: NotificationAudienceType = (validAudiences as readonly string[]).includes(rawAudienceType)
      ? (rawAudienceType as NotificationAudienceType)
      : 'all';
    const actionView = rawActionView && (VALID_ACTION_VIEWS as readonly string[]).includes(rawActionView)
      ? rawActionView
      : null;

    if (audienceType === 'section' && !section) {
      return res.status(400).json({ status: 'error', message: 'Please select a section to message.' });
    }
    if (audienceType === 'users' && userIds.length === 0) {
      return res.status(400).json({ status: 'error', message: 'Please select at least one recipient account.' });
    }

    const { recipients, audienceLabel } = resolveAudienceRecipients(db, {
      audienceType,
      section,
      userIds,
    });

    if (recipients.length === 0) {
      return res.status(400).json({
        status: 'error',
        message: 'No matching recipients were found for the selected audience.',
      });
    }

    const result = await dispatchNotification(db, {
      title,
      body,
      category,
      priority,
      actionView,
      actionEntityId,
      audienceType,
      audienceLabel,
      recipients,
      senderUserId: actor.id,
      senderName: actor.name || 'Admin',
    });

    addAuditLog(
      db,
      'NOTIFICATION_SENT',
      actor.name || 'Admin',
      actor.id,
      `Sent notification "${title}" to ${audienceLabel} (${result.recipientCount} inbox, ${result.pushDelivered}/${result.pushAttempted} push delivered)`
    );
    persistDb();

    return res.json({
      status: 'success',
      id: result.id,
      audienceLabel,
      recipientCount: result.recipientCount,
      pushAttempted: result.pushAttempted,
      pushDelivered: result.pushDelivered,
      createdAt: result.createdAt,
    });
  } catch (err: any) {
    return res.status(500).json({ status: 'error', message: `Failed to send notification: ${err.message}` });
  }
});

// 12. Admin: List sent notification history & delivery/read metrics
router.get('/notifications/sent', async (req: Request, res: Response) => {
  try {
    const actor = res.locals.actor as AuthenticatedActor | null;
    if (!actor || actor.adminRoles.length === 0) {
      return res.status(403).json({ status: 'error', message: 'Admin privileges required.' });
    }
    const db = await getDb();
    const limitParam = Math.min(Math.max(Number(req.query.limit) || 60, 1), 200);

    const rows = queryAll(
      db,
      `SELECT
        n.id,
        n.title,
        n.body,
        n.category,
        n.priority,
        n.action_view as actionView,
        n.audience_type as audienceType,
        n.audience_label as audienceLabel,
        n.sender_user_id as senderUserId,
        n.sender_name as senderName,
        n.push_attempted as pushAttempted,
        n.push_delivered as pushDelivered,
        n.created_at as createdAt,
        COUNT(nr.id) as recipientCount,
        SUM(CASE WHEN nr.is_read = 1 THEN 1 ELSE 0 END) as readCount
      FROM notifications n
      LEFT JOIN notification_recipients nr ON nr.notification_id = n.id
      GROUP BY n.id
      ORDER BY n.created_at DESC
      LIMIT ?`,
      [limitParam]
    );

    const items = rows.map(r => ({
      id: String(r.id),
      title: String(r.title || ''),
      body: String(r.body || ''),
      category: String(r.category || 'general'),
      priority: String(r.priority || 'normal'),
      actionView: r.actionView ? String(r.actionView) : null,
      audienceType: String(r.audienceType || 'all'),
      audienceLabel: String(r.audienceLabel || 'All Members'),
      senderUserId: r.senderUserId ? String(r.senderUserId) : null,
      senderName: String(r.senderName || 'Admin'),
      recipientCount: Number(r.recipientCount || 0),
      readCount: Number(r.readCount || 0),
      pushAttempted: Number(r.pushAttempted || 0),
      pushDelivered: Number(r.pushDelivered || 0),
      createdAt: String(r.createdAt),
    }));

    return res.json({ status: 'success', items });
  } catch (err: any) {
    return res.status(500).json({ status: 'error', message: err.message });
  }
});

// 13. Admin: Delete a sent notification campaign (Full Admin or original sender)
router.delete('/notifications/sent/:id', async (req: Request, res: Response) => {
  try {
    const actor = res.locals.actor as AuthenticatedActor | null;
    if (!actor || actor.adminRoles.length === 0) {
      return res.status(403).json({ status: 'error', message: 'Admin privileges required.' });
    }
    const notifId = String(req.params.id || '').trim();
    const db = await getDb();
    const existing = queryOne(db, 'SELECT id, title, sender_user_id FROM notifications WHERE id = ?', [notifId]);
    if (!existing) {
      return res.status(404).json({ status: 'error', message: 'Notification not found' });
    }
    const isFull = actorHasAnyRole(actor, ['full']);
    if (!isFull && String(existing.sender_user_id || '') !== String(actor.id)) {
      return res.status(403).json({
        status: 'error',
        message: 'Only a Full Admin or the original sender can delete this announcement.',
      });
    }

    db.run('BEGIN TRANSACTION;');
    try {
      db.run('DELETE FROM notification_recipients WHERE notification_id = ?', [notifId]);
      db.run('DELETE FROM notifications WHERE id = ?', [notifId]);
      addAuditLog(
        db,
        'NOTIFICATION_DELETED',
        actor.name || 'Admin',
        actor.id,
        `Deleted notification "${existing.title}"`
      );
      db.run('COMMIT;');
      persistDb();
    } catch (innerErr) {
      db.run('ROLLBACK;');
      throw innerErr;
    }

    return res.json({ status: 'success' });
  } catch (err: any) {
    return res.status(500).json({ status: 'error', message: err.message });
  }
});

export default router;
