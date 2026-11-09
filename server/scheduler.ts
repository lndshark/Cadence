import fs from 'fs';
import path from 'path';
import { getDb, persistDb } from './db';

const BACKUPS_DIR = path.resolve(process.cwd(), 'backups');
const MAX_BACKUPS = 5;

// Ensure backups directory exists
if (!fs.existsSync(BACKUPS_DIR)) {
  fs.mkdirSync(BACKUPS_DIR, { recursive: true });
}

export interface BackupScheduleInfo {
  enabled: boolean;
  dayOfWeek: number; // 0=Sun, 1=Mon, 2=Tue, 3=Wed, 4=Thu, 5=Fri, 6=Sat
  dayName: string;
  hour: number;
  minute: number;
  timeString: string;
  nextRun: string; // ISO string
  nextRunFormatted: string;
  lastRun: string | null; // ISO string
  lastFilename: string | null;
  lastStatus: string | null;
}

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

// Helper to calculate the next occurrence of Thursday at 3:00 AM
export function getNextScheduledRun(targetDay = 4, targetHour = 3, targetMinute = 0): Date {
  const now = new Date();
  const next = new Date(now);
  next.setHours(targetHour, targetMinute, 0, 0);

  // Current day of week (0=Sun, 4=Thu)
  const currentDay = now.getDay();
  let daysUntil = (targetDay - currentDay + 7) % 7;

  // If today is targetDay, but target time has already passed today, push to next week
  if (daysUntil === 0 && now.getTime() >= next.getTime()) {
    daysUntil = 7;
  }

  next.setDate(now.getDate() + daysUntil);
  return next;
}

// Format date into human readable string
export function formatScheduledDate(date: Date): string {
  return date.toLocaleString('en-US', {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
}

function getBackupFilesList(): { filename: string; size: number; mtime: number; date: string }[] {
  if (!fs.existsSync(BACKUPS_DIR)) return [];
  const files = fs
    .readdirSync(BACKUPS_DIR)
    .filter(f => f.endsWith('.sqlite') || f.endsWith('.db'))
    .map(f => {
      const stats = fs.statSync(path.join(BACKUPS_DIR, f));
      return {
        filename: f,
        size: stats.size,
        mtime: stats.mtimeMs,
        date: stats.mtime.toISOString(),
      };
    });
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
        console.error(`[Scheduler] Failed to prune backup ${oldest.filename}:`, err);
      }
    }
  }
  return pruned;
}

function addAuditLog(db: any, action: string, actorName: string, details: string) {
  try {
    const id = `audit_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const now = new Date().toISOString();
    db.run(
      `INSERT INTO audit_logs (id, action, actor_name, actor_id, details, timestamp)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [id, action, actorName, 'system_scheduler', details, now]
    );
  } catch (err) {
    console.error('[Scheduler] Failed to write audit log:', err);
  }
}

// Authoritative function that creates an automated backup snapshot
export async function executeAutomatedBackup(reason = 'Automated Weekly Schedule (Thursday 3:00 AM)'): Promise<{
  filename: string;
  size: number;
  pruned: string[];
  timestamp: string;
}> {
  const db = await getDb();
  persistDb();

  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const dateStr = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`;
  const backupName = `ledger_backup_auto_${dateStr}.sqlite`;
  const backupPath = path.join(BACKUPS_DIR, backupName);

  const data = db.export();
  fs.writeFileSync(backupPath, Buffer.from(data));

  // Prune oldest snapshots beyond slot limit
  const pruned = enforceMaxBackupsLimit();

  const nowIso = new Date().toISOString();

  // Record audit log
  addAuditLog(
    db,
    'DATABASE_BACKUP_AUTO',
    'Scheduled Automated Task',
    `Automated scheduled backup created: ${backupName}${pruned.length > 0 ? ` (rotated out oldest: ${pruned.join(', ')})` : ''} [${reason}]`
  );

  // Update schedule status in settings
  db.run("INSERT OR REPLACE INTO settings (key, value) VALUES ('autoBackupLastRun', ?)", [nowIso]);
  db.run("INSERT OR REPLACE INTO settings (key, value) VALUES ('autoBackupLastFilename', ?)", [backupName]);
  db.run("INSERT OR REPLACE INTO settings (key, value) VALUES ('autoBackupLastStatus', 'success')");

  persistDb();

  console.log(`[Scheduler] Successfully created scheduled backup snapshot: ${backupName} (${data.byteLength} bytes)`);
  return {
    filename: backupName,
    size: data.byteLength,
    pruned,
    timestamp: nowIso,
  };
}

// Get current schedule metadata
export async function getScheduleMetadata(): Promise<BackupScheduleInfo> {
  const db = await getDb();

  const getVal = (key: string, def: string): string => {
    try {
      const res = db.exec(`SELECT value FROM settings WHERE key = '${key}'`);
      if (res.length > 0 && res[0].values.length > 0 && res[0].values[0][0] != null) {
        return String(res[0].values[0][0]);
      }
    } catch {
      // ignore
    }
    return def;
  };

  const enabled = getVal('autoBackupEnabled', '1') === '1';
  const targetDay = parseInt(getVal('autoBackupDay', '4'), 10) || 4; // 4 = Thursday
  const targetHour = parseInt(getVal('autoBackupHour', '3'), 10); // 3 AM
  const targetMinute = parseInt(getVal('autoBackupMinute', '0'), 10) || 0;
  const lastRun = getVal('autoBackupLastRun', '');
  const lastFilename = getVal('autoBackupLastFilename', '');
  const lastStatus = getVal('autoBackupLastStatus', '');

  const nextDate = getNextScheduledRun(targetDay, targetHour, targetMinute);

  const pad = (n: number) => String(n).padStart(2, '0');
  const timeString = `${pad(targetHour)}:${pad(targetMinute)} (3:00 AM)`;

  return {
    enabled,
    dayOfWeek: targetDay,
    dayName: DAY_NAMES[targetDay] || 'Thursday',
    hour: targetHour,
    minute: targetMinute,
    timeString,
    nextRun: nextDate.toISOString(),
    nextRunFormatted: formatScheduledDate(nextDate),
    lastRun: lastRun || null,
    lastFilename: lastFilename || null,
    lastStatus: lastStatus || null,
  };
}

let schedulerTimer: NodeJS.Timeout | null = null;
let lastExecutedDateKey = '';

// Check and trigger scheduled backup if current time matches Thursday at 3:00 AM
export async function checkAndRunSchedule(): Promise<boolean> {
  try {
    const meta = await getScheduleMetadata();
    if (!meta.enabled) return false;

    const now = new Date();
    // Check if current day of week matches (4 = Thursday)
    const currentDay = now.getDay();
    const currentHour = now.getHours();
    const currentMinute = now.getMinutes();

    const pad = (n: number) => String(n).padStart(2, '0');
    const todayDateKey = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;

    // Target: Thursday (4) at 03:00
    if (
      currentDay === meta.dayOfWeek &&
      currentHour === meta.hour &&
      currentMinute === meta.minute
    ) {
      if (lastExecutedDateKey === todayDateKey) {
        // Already executed for today
        return false;
      }

      // Check if lastRun was within the last 2 hours to prevent double runs across server restarts
      if (meta.lastRun) {
        const lastRunTime = new Date(meta.lastRun).getTime();
        if (now.getTime() - lastRunTime < 2 * 60 * 60 * 1000) {
          lastExecutedDateKey = todayDateKey;
          return false;
        }
      }

      console.log(`[Scheduler] Triggering scheduled backup for ${meta.dayName} at ${meta.timeString}...`);
      lastExecutedDateKey = todayDateKey;
      await executeAutomatedBackup(`Scheduled Weekly Backup (${meta.dayName} at 3:00 AM)`);
      return true;
    }
  } catch (err) {
    console.error('[Scheduler] Error checking backup schedule:', err);
  }
  return false;
}

// Start in-memory background timer (runs check every 30 seconds)
export function startBackupScheduler() {
  if (schedulerTimer) {
    clearInterval(schedulerTimer);
  }

  // Initial calculation & announcement
  getScheduleMetadata().then(meta => {
    console.log(
      `[Scheduler] Database automated backup scheduler active: Every ${meta.dayName} at 3:00 AM. Next scheduled run: ${meta.nextRunFormatted}`
    );
  }).catch(() => {});

  // Run check every 30 seconds
  schedulerTimer = setInterval(() => {
    checkAndRunSchedule();
  }, 30 * 1000);

  // Prevent scheduler timer from blocking process exit
  if (schedulerTimer.unref) {
    schedulerTimer.unref();
  }
}
