import nodemailer from 'nodemailer';
import { getDb, persistDb } from './db';
import {
  EMAIL_LOGO_CID,
  EmailLogoAttachment,
  getEmailBranding,
  buildStandardEmailHtmlDocument,
  prependStandardEmailTextHeader,
} from './emailTemplates';

/**
 * Rate-limit constants engineered to stay strictly under 25 emails/minute:
 * - Rolling window cap: max 24 emails in any 60.5-second window (500ms clock-jitter buffer)
 * - Minimum spacing: 2,600 ms between consecutive SMTP sends (~23.07/min steady pace, zero bursts)
 */
export const EMAIL_RATE_LIMIT_MAX_PER_MINUTE = 24;
export const EMAIL_RATE_LIMIT_WINDOW_MS = 60_500;
export const EMAIL_RATE_LIMIT_MIN_SPACING_MS = 2_600;
export const EMAIL_MAX_BATCH_SIZE = 2000;

export interface EmailJobInput {
  to: string;
  toName?: string;
  subject: string;
  message: string;
  html?: string;
  userId?: string | null;
  actorName?: string;
  auditAction?: string;
  auditDetails?: string;
}

export interface EnqueueOptions {
  priority?: number; // 0 = standard/batch, 1 = high (password resets, SMTP test)
  waitForSend?: boolean;
}

export interface EmailQueueStatus {
  maxPerMinute: number;
  minSpacingMs: number;
  sentLastMinute: number;
  queuedCount: number;
  sendingCount: number;
  sentCount: number;
  failedCount: number;
  estimatedSecondsRemaining: number;
}

export interface SmtpConfig {
  host: string;
  port: number;
  user: string;
  pass: string;
  secure: boolean;
  fromName: string;
  fromEmail: string;
}

type MailSenderFn = (
  config: SmtpConfig,
  mailOptions: {
    from: string;
    replyTo: string;
    to: string;
    subject: string;
    text: string;
    html?: string;
    attachments?: EmailLogoAttachment[];
  }
) => Promise<void>;

interface RateLimitConfig {
  maxPerMinute: number;
  windowMs: number;
  minSpacingMs: number;
}

let rateLimitConfig: RateLimitConfig = {
  maxPerMinute: EMAIL_RATE_LIMIT_MAX_PER_MINUTE,
  windowMs: EMAIL_RATE_LIMIT_WINDOW_MS,
  minSpacingMs: EMAIL_RATE_LIMIT_MIN_SPACING_MS,
};

let customMailSender: MailSenderFn | null = null;
let sentTimestamps: number[] = [];
let lastDispatchAttemptAt = 0;
let isProcessing = false;
let workerTimer: NodeJS.Timeout | null = null;
let initialized = false;

interface PendingWaiter {
  resolve: (result: { sent: boolean; simulated: boolean; message: string }) => void;
  reject: (err: Error) => void;
}
const pendingWaiters = new Map<string, PendingWaiter>();

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function hasHeaderInjection(value: string): boolean {
  return /[\r\n]/.test(value);
}

export function validateEmailJobInput(input: EmailJobInput): {
  to: string;
  toName?: string;
  subject: string;
  message: string;
  html?: string;
  userId: string | null;
  actorName?: string;
  auditAction: string;
  auditDetails?: string;
} {
  if (!input || typeof input !== 'object') {
    throw new Error('Invalid email payload');
  }

  const to = typeof input.to === 'string' ? input.to.trim() : '';
  const toName = typeof input.toName === 'string' ? input.toName.trim() : undefined;
  const subject = typeof input.subject === 'string' ? input.subject.trim() : '';
  const message = typeof input.message === 'string' ? input.message : '';
  const html = typeof input.html === 'string' && input.html.trim() ? input.html : undefined;

  if (!to || !EMAIL_REGEX.test(to) || hasHeaderInjection(to) || to.length > 254) {
    throw new Error(`Invalid recipient email address: ${to || '(empty)'}`);
  }
  if (toName && (hasHeaderInjection(toName) || toName.length > 200)) {
    throw new Error('Invalid recipient name');
  }
  if (!subject || hasHeaderInjection(subject) || subject.length > 300) {
    throw new Error('Subject is required and must be under 300 characters');
  }
  if (!message.trim() || message.length > 50_000) {
    throw new Error('Message body is required and must be under 50,000 characters');
  }
  if (html && html.length > 100_000) {
    throw new Error('HTML body must be under 100,000 characters');
  }

  return {
    to,
    toName: toName || undefined,
    subject,
    message,
    html,
    userId: typeof input.userId === 'string' && input.userId.trim() ? input.userId.trim() : null,
    actorName: typeof input.actorName === 'string' && input.actorName.trim() ? input.actorName.trim() : undefined,
    auditAction: typeof input.auditAction === 'string' && input.auditAction.trim() ? input.auditAction.trim() : 'EMAIL_SENT',
    auditDetails: typeof input.auditDetails === 'string' && input.auditDetails.trim() ? input.auditDetails.trim() : undefined,
  };
}

function queryAllRows(db: any, sql: string, params: any[] = []): any[] {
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

function queryOneRow(db: any, sql: string, params: any[] = []): any | null {
  const rows = queryAllRows(db, sql, params);
  return rows.length > 0 ? rows[0] : null;
}

function writeAuditLog(
  db: any,
  action: string,
  actorName: string,
  actorId: string | null,
  details: string
) {
  try {
    const id = `audit_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const now = new Date().toISOString();
    db.run(
      `INSERT INTO audit_logs (id, action, actor_name, actor_id, details, timestamp)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [id, action, actorName, actorId, details, now]
    );
  } catch (err) {
    console.error('[EmailQueue] Failed to write audit log:', err);
  }
}

export function getSmtpConfig(db: any): SmtpConfig | null {
  const settings = queryAllRows(db, 'SELECT key, value FROM settings');
  const configMap: Record<string, string> = {};
  for (const s of settings) {
    configMap[s.key] = s.value;
  }

  const host = (configMap.smtpHost || '').trim();
  const port = parseInt(configMap.smtpPort || '587', 10) || 587;
  const user = (configMap.smtpUser || '').trim();
  const pass = configMap.smtpPassword || '';
  const secure = configMap.smtpSecure === '1' || port === 465;
  const fromName = (configMap.treasurerName || 'Treasurer').replace(/[\r\n"]/g, '').trim() || 'Treasurer';
  const fromEmail = (configMap.treasurerEmail || user).trim();

  if (!host || !user || !pass) {
    return null;
  }

  return { host, port, user, pass, secure, fromName, fromEmail };
}

function getFromNameFallback(db: any): string {
  const row = queryOneRow(db, "SELECT value FROM settings WHERE key = 'treasurerName'");
  return (row?.value || 'Treasurer').replace(/[\r\n"]/g, '').trim() || 'Treasurer';
}

function pruneSentTimestamps(now: number): void {
  const cutoff = now - rateLimitConfig.windowMs;
  while (sentTimestamps.length > 0 && sentTimestamps[0] <= cutoff) {
    sentTimestamps.shift();
  }
}

export function getDelayUntilNextSlot(now = Date.now()): number {
  pruneSentTimestamps(now);

  let spacingWait = 0;
  if (lastDispatchAttemptAt > 0) {
    spacingWait = Math.max(0, lastDispatchAttemptAt + rateLimitConfig.minSpacingMs - now);
  }

  let windowWait = 0;
  if (sentTimestamps.length >= rateLimitConfig.maxPerMinute) {
    const oldest = sentTimestamps[0];
    windowWait = Math.max(0, oldest + rateLimitConfig.windowMs - now);
  }

  return Math.max(spacingWait, windowWait);
}

function recordDispatchTimestamp(now = Date.now()): void {
  pruneSentTimestamps(now);
  sentTimestamps.push(now);
  lastDispatchAttemptAt = now;
}

async function defaultMailSender(
  config: SmtpConfig,
  mailOptions: {
    from: string;
    replyTo: string;
    to: string;
    subject: string;
    text: string;
    html?: string;
    attachments?: EmailLogoAttachment[];
  }
): Promise<void> {
  const transporter = nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.secure,
    auth: { user: config.user, pass: config.pass },
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
    socketTimeout: 20_000,
  });

  try {
    await transporter.sendMail(mailOptions);
  } finally {
    transporter.close();
  }
}

function sanitizeErrorMessage(err: any, smtpPassword?: string): string {
  let msg = err?.message ? String(err.message) : 'Unknown SMTP error';
  if (smtpPassword && smtpPassword.length > 0) {
    msg = msg.split(smtpPassword).join('[REDACTED]');
  }
  return msg.slice(0, 500);
}

function scheduleNextTick(delayMs: number): void {
  if (workerTimer) {
    clearTimeout(workerTimer);
    workerTimer = null;
  }
  workerTimer = setTimeout(() => {
    workerTimer = null;
    processEmailQueue().catch(err => {
      console.error('[EmailQueue] Worker error:', err);
    });
  }, Math.max(0, delayMs));

  if (workerTimer.unref) {
    workerTimer.unref();
  }
}

async function hydrateFromDb(): Promise<void> {
  if (initialized) return;
  initialized = true;

  const db = await getDb();

  // Recover any jobs left in 'sending' state from an unexpected server restart
  const stuckRes = queryOneRow(db, "SELECT COUNT(*) as cnt FROM email_queue WHERE status = 'sending'");
  if (stuckRes && Number(stuckRes.cnt) > 0) {
    db.run("UPDATE email_queue SET status = 'queued' WHERE status = 'sending'");
    persistDb();
  }

  // Hydrate rolling-window send timestamps from recent sent emails in SQLite
  const now = Date.now();
  const windowStartIso = new Date(now - rateLimitConfig.windowMs).toISOString();
  const recentRows = queryAllRows(
    db,
    "SELECT sent_at FROM email_queue WHERE status = 'sent' AND sent_at IS NOT NULL AND sent_at >= ? ORDER BY sent_at ASC",
    [windowStartIso]
  );

  sentTimestamps = recentRows
    .map(r => new Date(r.sent_at).getTime())
    .filter(ts => Number.isFinite(ts) && ts > now - rateLimitConfig.windowMs);

  if (sentTimestamps.length > 0) {
    lastDispatchAttemptAt = sentTimestamps[sentTimestamps.length - 1];
  }
}

export async function processEmailQueue(): Promise<void> {
  if (isProcessing) return;
  isProcessing = true;

  try {
    await hydrateFromDb();

    while (true) {
      const db = await getDb();
      const nextJob = queryOneRow(
        db,
        `SELECT * FROM email_queue
         WHERE status = 'queued'
         ORDER BY priority DESC, created_at ASC, rowid ASC
         LIMIT 1`
      );

      if (!nextJob) {
        break;
      }

      const now = Date.now();
      const delay = getDelayUntilNextSlot(now);
      if (delay > 0) {
        scheduleNextTick(delay);
        break;
      }

      // Claim the job as 'sending'
      db.run(
        "UPDATE email_queue SET status = 'sending', attempts = attempts + 1 WHERE id = ? AND status = 'queued'",
        [nextJob.id]
      );
      persistDb();

      const smtpConfig = getSmtpConfig(db);
      const actorName = nextJob.actor_name || smtpConfig?.fromName || getFromNameFallback(db);

      if (!smtpConfig) {
        const nowIso = new Date().toISOString();
        db.run(
          "UPDATE email_queue SET status = 'simulated', sent_at = ? WHERE id = ?",
          [nowIso, nextJob.id]
        );
        writeAuditLog(
          db,
          'EMAIL_SIMULATED',
          actorName,
          nextJob.user_id || null,
          `SMTP not configured; simulated email to ${nextJob.to_email}: ${nextJob.subject}`
        );
        persistDb();

        const waiter = pendingWaiters.get(nextJob.id);
        if (waiter) {
          pendingWaiters.delete(nextJob.id);
          waiter.resolve({
            sent: false,
            simulated: true,
            message: 'SMTP credentials not configured in settings. Email logged to system audit.',
          });
        }
        continue;
      }

      // Record dispatch timestamp right before SMTP attempt to guarantee strict < 25/min compliance
      recordDispatchTimestamp(Date.now());

      const branding = getEmailBranding(db);
      const safeToName = nextJob.to_name ? String(nextJob.to_name).replace(/[\r\n"]/g, '').trim() : '';
      const formattedTo = safeToName ? `"${safeToName}" <${nextJob.to_email}>` : nextJob.to_email;
      const customHtml = nextJob.html_message && String(nextJob.html_message).trim()
        ? String(nextJob.html_message)
        : '';

      const finalText = customHtml
        ? String(nextJob.message)
        : prependStandardEmailTextHeader(branding, String(nextJob.message));
      const finalHtml = customHtml
        ? customHtml
        : buildStandardEmailHtmlDocument(branding, {
            subject: String(nextJob.subject),
            message: String(nextJob.message),
          });
      const attachments: EmailLogoAttachment[] =
        branding.logoAttachment && finalHtml.includes(`cid:${EMAIL_LOGO_CID}`)
          ? [branding.logoAttachment]
          : [];

      const mailOptions: {
        from: string;
        replyTo: string;
        to: string;
        subject: string;
        text: string;
        html?: string;
        attachments?: EmailLogoAttachment[];
      } = {
        from: `"${smtpConfig.fromName}" <${smtpConfig.user}>`,
        replyTo: smtpConfig.fromEmail,
        to: formattedTo,
        subject: nextJob.subject,
        text: finalText,
        html: finalHtml,
        ...(attachments.length > 0 ? { attachments } : {}),
      };

      const sender = customMailSender || defaultMailSender;

      try {
        await sender(smtpConfig, mailOptions);

        const sentIso = new Date().toISOString();
        db.run(
          "UPDATE email_queue SET status = 'sent', sent_at = ?, error_message = NULL WHERE id = ?",
          [sentIso, nextJob.id]
        );

        if (nextJob.user_id) {
          db.run('UPDATE users SET last_emailed = ? WHERE id = ?', [sentIso, nextJob.user_id]);
        }

        writeAuditLog(
          db,
          nextJob.audit_action || 'EMAIL_SENT',
          actorName,
          nextJob.user_id || null,
          nextJob.audit_details || `Sent email to ${nextJob.to_email}: ${nextJob.subject}`
        );
        persistDb();

        const waiter = pendingWaiters.get(nextJob.id);
        if (waiter) {
          pendingWaiters.delete(nextJob.id);
          waiter.resolve({
            sent: true,
            simulated: false,
            message: 'Email sent successfully',
          });
        }
      } catch (mailErr: any) {
        const cleanErr = sanitizeErrorMessage(mailErr, smtpConfig.pass);
        db.run(
          "UPDATE email_queue SET status = 'failed', error_message = ? WHERE id = ?",
          [cleanErr, nextJob.id]
        );
        writeAuditLog(
          db,
          'EMAIL_FAILED',
          actorName,
          nextJob.user_id || null,
          `Failed to send email to ${nextJob.to_email} (${nextJob.subject}): ${cleanErr}`
        );
        persistDb();

        const waiter = pendingWaiters.get(nextJob.id);
        if (waiter) {
          pendingWaiters.delete(nextJob.id);
          waiter.reject(new Error(cleanErr));
        }
      }
    }
  } finally {
    isProcessing = false;
  }
}

export async function enqueueEmail(
  rawInput: EmailJobInput,
  options: EnqueueOptions = {}
): Promise<{
  id: string | null;
  queued: boolean;
  sent: boolean;
  simulated: boolean;
  queuePosition: number;
  estimatedWaitSeconds: number;
  maxPerMinute: number;
  message: string;
}> {
  const input = validateEmailJobInput(rawInput);
  await hydrateFromDb();
  const db = await getDb();

  const smtpConfig = getSmtpConfig(db);
  if (!smtpConfig) {
    const actorName = input.actorName || getFromNameFallback(db);
    writeAuditLog(
      db,
      input.auditAction === 'PASSWORD_RESET_REQUEST' ? 'PASSWORD_RESET_SIMULATED' : 'EMAIL_SIMULATED',
      actorName,
      input.userId,
      input.auditDetails || `SMTP not configured; simulated email to ${input.to}: ${input.subject}`
    );
    persistDb();
    return {
      id: null,
      queued: false,
      sent: false,
      simulated: true,
      queuePosition: 0,
      estimatedWaitSeconds: 0,
      maxPerMinute: rateLimitConfig.maxPerMinute,
      message: 'SMTP credentials not configured in settings. Email logged to system audit.',
    };
  }

  const priority = options.priority ?? 0;
  const id = `mail_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
  const nowIso = new Date().toISOString();

  db.run(
    `INSERT INTO email_queue (
      id, to_email, to_name, subject, message, html_message, priority, status,
      user_id, actor_name, audit_action, audit_details, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 'queued', ?, ?, ?, ?, ?)`,
    [
      id,
      input.to,
      input.toName || null,
      input.subject,
      input.message,
      input.html || null,
      priority,
      input.userId,
      input.actorName || smtpConfig.fromName,
      input.auditAction,
      input.auditDetails || null,
      nowIso,
    ]
  );

  const aheadRow = queryOneRow(
    db,
    `SELECT COUNT(*) as cnt FROM email_queue
     WHERE status = 'queued' AND (priority > ? OR (priority = ? AND created_at <= ?))`,
    [priority, priority, nowIso]
  );
  const queuePosition = Math.max(1, Number(aheadRow?.cnt || 1));
  const nextSlotDelay = getDelayUntilNextSlot(Date.now());
  const estimatedWaitSeconds = Math.ceil(
    (nextSlotDelay + (queuePosition - 1) * rateLimitConfig.minSpacingMs) / 1000
  );

  persistDb();

  if (options.waitForSend) {
    const deliveryPromise = new Promise<{ sent: boolean; simulated: boolean; message: string }>((resolve, reject) => {
      pendingWaiters.set(id, { resolve, reject });
    });

    // Trigger queue processing immediately
    processEmailQueue().catch(err => {
      console.error('[EmailQueue] Immediate process error:', err);
    });

    const result = await deliveryPromise;
    return {
      id,
      queued: false,
      sent: result.sent,
      simulated: result.simulated,
      queuePosition: 0,
      estimatedWaitSeconds: 0,
      maxPerMinute: rateLimitConfig.maxPerMinute,
      message: result.message,
    };
  }

  // Kick off background processing without blocking the HTTP response
  processEmailQueue().catch(err => {
    console.error('[EmailQueue] Background process error:', err);
  });

  return {
    id,
    queued: true,
    sent: false,
    simulated: false,
    queuePosition,
    estimatedWaitSeconds,
    maxPerMinute: rateLimitConfig.maxPerMinute,
    message:
      queuePosition === 1 && nextSlotDelay === 0
        ? 'Email queued for immediate delivery.'
        : `Email queued (#${queuePosition} in queue, paced under 25/min).`,
  };
}

export async function enqueueEmailBatch(
  rawInputs: EmailJobInput[],
  options: { actorName?: string; priority?: number } = {}
): Promise<{
  queued: number;
  simulated: number;
  simulatedMode: boolean;
  estimatedSeconds: number;
  maxPerMinute: number;
  message: string;
}> {
  if (!Array.isArray(rawInputs) || rawInputs.length === 0) {
    throw new Error('At least one email recipient is required');
  }
  if (rawInputs.length > EMAIL_MAX_BATCH_SIZE) {
    throw new Error(`Batch size exceeds maximum limit of ${EMAIL_MAX_BATCH_SIZE} emails per request`);
  }

  const validated = rawInputs.map(validateEmailJobInput);
  await hydrateFromDb();
  const db = await getDb();

  const smtpConfig = getSmtpConfig(db);
  const actorName = options.actorName || smtpConfig?.fromName || getFromNameFallback(db);

  if (!smtpConfig) {
    writeAuditLog(
      db,
      'EMAIL_SIMULATED',
      actorName,
      null,
      `SMTP not configured; simulated batch of ${validated.length} email(s) (${validated[0].subject})`
    );
    persistDb();
    return {
      queued: 0,
      simulated: validated.length,
      simulatedMode: true,
      estimatedSeconds: 0,
      maxPerMinute: rateLimitConfig.maxPerMinute,
      message: `SMTP credentials not configured in settings. Simulated ${validated.length} email(s) in system audit.`,
    };
  }

  const priority = options.priority ?? 0;
  const baseTime = Date.now();

  db.run('BEGIN TRANSACTION;');
  try {
    for (let i = 0; i < validated.length; i++) {
      const item = validated[i];
      const id = `mail_${baseTime}_${i}_${Math.random().toString(36).substring(2, 7)}`;
      const createdAt = new Date(baseTime + i).toISOString();
      db.run(
        `INSERT INTO email_queue (
          id, to_email, to_name, subject, message, html_message, priority, status,
          user_id, actor_name, audit_action, audit_details, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 'queued', ?, ?, ?, ?, ?)`,
        [
          id,
          item.to,
          item.toName || null,
          item.subject,
          item.message,
          item.html || null,
          priority,
          item.userId,
          item.actorName || actorName,
          item.auditAction,
          item.auditDetails || null,
          createdAt,
        ]
      );
    }
    db.run('COMMIT;');
  } catch (err) {
    try {
      db.run('ROLLBACK;');
    } catch {
      // ignore rollback failure
    }
    throw err;
  }

  const pendingRow = queryOneRow(db, "SELECT COUNT(*) as cnt FROM email_queue WHERE status = 'queued'");
  const totalPending = Number(pendingRow?.cnt || validated.length);
  const nextSlotDelay = getDelayUntilNextSlot(Date.now());
  const estimatedSeconds = Math.ceil(
    (nextSlotDelay + Math.max(0, totalPending - 1) * rateLimitConfig.minSpacingMs) / 1000
  );

  persistDb();

  // Trigger background worker
  processEmailQueue().catch(err => {
    console.error('[EmailQueue] Batch background process error:', err);
  });

  return {
    queued: validated.length,
    simulated: 0,
    simulatedMode: false,
    estimatedSeconds,
    maxPerMinute: rateLimitConfig.maxPerMinute,
    message: `Queued ${validated.length} email(s) for delivery (paced at up to ${rateLimitConfig.maxPerMinute}/min).`,
  };
}

export async function getEmailQueueStatus(): Promise<EmailQueueStatus> {
  await hydrateFromDb();
  const db = await getDb();
  const now = Date.now();
  pruneSentTimestamps(now);

  const counts = queryAllRows(
    db,
    'SELECT status, COUNT(*) as cnt FROM email_queue GROUP BY status'
  );
  const map: Record<string, number> = {};
  for (const row of counts) {
    map[row.status] = Number(row.cnt || 0);
  }

  const queuedCount = map.queued || 0;
  const sendingCount = map.sending || 0;
  const sentCount = map.sent || 0;
  const failedCount = map.failed || 0;

  const nextSlotDelay = queuedCount > 0 ? getDelayUntilNextSlot(now) : 0;
  const estimatedSecondsRemaining =
    queuedCount > 0
      ? Math.ceil((nextSlotDelay + Math.max(0, queuedCount - 1) * rateLimitConfig.minSpacingMs) / 1000)
      : 0;

  return {
    maxPerMinute: rateLimitConfig.maxPerMinute,
    minSpacingMs: rateLimitConfig.minSpacingMs,
    sentLastMinute: sentTimestamps.length,
    queuedCount,
    sendingCount,
    sentCount,
    failedCount,
    estimatedSecondsRemaining,
  };
}

export async function cancelPendingEmails(): Promise<number> {
  await hydrateFromDb();
  const db = await getDb();

  const pendingRows = queryAllRows(db, "SELECT id FROM email_queue WHERE status = 'queued'");
  if (pendingRows.length === 0) return 0;

  db.run("UPDATE email_queue SET status = 'cancelled' WHERE status = 'queued'");
  persistDb();

  for (const row of pendingRows) {
    const waiter = pendingWaiters.get(row.id);
    if (waiter) {
      pendingWaiters.delete(row.id);
      waiter.reject(new Error('Email cancelled before dispatch'));
    }
  }

  return pendingRows.length;
}

export function startEmailQueueWorker(): void {
  hydrateFromDb()
    .then(() => {
      console.log(
        `[EmailQueue] Worker active: rate-limited to max ${rateLimitConfig.maxPerMinute} emails/min (min ${rateLimitConfig.minSpacingMs}ms spacing).`
      );
      return processEmailQueue();
    })
    .catch(err => {
      console.error('[EmailQueue] Failed to initialize email queue worker:', err);
    });
}

// Test hooks for deterministic verification
export function __configureEmailQueueForTest(opts: {
  maxPerMinute?: number;
  windowMs?: number;
  minSpacingMs?: number;
  mailSender?: MailSenderFn | null;
  resetState?: boolean;
}): void {
  if (opts.maxPerMinute !== undefined) rateLimitConfig.maxPerMinute = opts.maxPerMinute;
  if (opts.windowMs !== undefined) rateLimitConfig.windowMs = opts.windowMs;
  if (opts.minSpacingMs !== undefined) rateLimitConfig.minSpacingMs = opts.minSpacingMs;
  if (opts.mailSender !== undefined) customMailSender = opts.mailSender;
  if (opts.resetState) {
    sentTimestamps = [];
    lastDispatchAttemptAt = 0;
    initialized = false;
    if (workerTimer) {
      clearTimeout(workerTimer);
      workerTimer = null;
    }
  }
}
