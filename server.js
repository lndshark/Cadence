// server.ts
import "dotenv/config";
import express from "express";
import path4 from "path";
import fs4 from "fs";
import { fileURLToPath } from "url";

// server/api.ts
import { Router } from "express";
import multer from "multer";
import path3 from "path";
import fs3 from "fs";
import crypto from "crypto";
import bcrypt2 from "bcryptjs";

// server/db.ts
import initSqlJs from "sql.js";
import fs from "fs";
import path from "path";
import bcrypt from "bcryptjs";
var DATA_DIR = path.resolve(process.cwd(), "data");
var UPLOADS_DIR = path.resolve(process.cwd(), "uploads/receipts");
var BACKUPS_DIR = path.resolve(process.cwd(), "backups");
var DB_FILE = path.join(DATA_DIR, "ledger.sqlite");
for (const dir of [DATA_DIR, UPLOADS_DIR, BACKUPS_DIR]) {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}
var dbInstance = null;
var dbInitPromise = null;
async function getDb() {
  if (dbInstance) return dbInstance;
  if (dbInitPromise) return dbInitPromise;
  dbInitPromise = (async () => {
    const SQL = await initSqlJs();
    let instance;
    if (fs.existsSync(DB_FILE)) {
      try {
        const fileBuffer = fs.readFileSync(DB_FILE);
        instance = new SQL.Database(fileBuffer);
      } catch (err) {
        console.error("Failed to read existing database file, creating a fresh one:", err);
        instance = new SQL.Database();
      }
    } else {
      console.log("No database found \u2014 creating fresh SQLite database with default admin login.");
      instance = new SQL.Database();
    }
    initSchema(instance);
    dbInstance = instance;
    persistDb();
    return instance;
  })();
  try {
    return await dbInitPromise;
  } catch (err) {
    dbInitPromise = null;
    throw err;
  }
}
function persistDb() {
  if (!dbInstance) return;
  try {
    const data = dbInstance.export();
    const buffer = Buffer.from(data);
    fs.writeFileSync(DB_FILE, buffer);
  } catch (err) {
    console.error("Failed to persist database to disk:", err);
  }
}
async function restoreDbFromBuffer(buffer) {
  const SQL = await initSqlJs();
  let testDb;
  try {
    testDb = new SQL.Database(buffer);
  } catch (err) {
    throw new Error("Corrupted or invalid SQLite database binary.");
  }
  const tablesRes = testDb.exec("SELECT name FROM sqlite_master WHERE type='table';");
  const tableNames = (tablesRes[0]?.values || []).map((row) => String(row[0]));
  if (!tableNames.includes("users") || !tableNames.includes("transactions")) {
    throw new Error("Database is missing required LedgerSystem tables (users, transactions).");
  }
  initSchema(testDb);
  dbInstance = testDb;
  persistDb();
}
function initSchema(db) {
  db.run(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT UNIQUE,
      phone_number TEXT,
      password_hash TEXT,
      is_admin INTEGER NOT NULL DEFAULT 0,
      requires_password_change INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      last_emailed TEXT,
      needs_review INTEGER NOT NULL DEFAULT 0,
      review_reason TEXT,
      review_tagged_at TEXT,
      review_tagged_by TEXT
    );
  `);
  try {
    db.run("ALTER TABLE users ADD COLUMN needs_review INTEGER NOT NULL DEFAULT 0;");
  } catch (e) {
  }
  try {
    db.run("ALTER TABLE users ADD COLUMN review_reason TEXT;");
  } catch (e) {
  }
  try {
    db.run("ALTER TABLE users ADD COLUMN review_tagged_at TEXT;");
  } catch (e) {
  }
  try {
    db.run("ALTER TABLE users ADD COLUMN review_tagged_by TEXT;");
  } catch (e) {
  }
  try {
    const colInfo = db.exec("PRAGMA table_info(users);");
    const emailCol = colInfo[0]?.values?.find((r) => r[1] === "email");
    if (emailCol && emailCol[3] === 1) {
      db.run("PRAGMA foreign_keys=off;");
      db.run(`CREATE TABLE users_temp (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        email TEXT UNIQUE,
        phone_number TEXT,
        password_hash TEXT,
        is_admin INTEGER NOT NULL DEFAULT 0,
        requires_password_change INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        last_emailed TEXT,
        needs_review INTEGER NOT NULL DEFAULT 0,
        review_reason TEXT,
        review_tagged_at TEXT,
        review_tagged_by TEXT
      );`);
      db.run(`INSERT INTO users_temp SELECT id, name, email, phone_number, password_hash, is_admin, requires_password_change, created_at, last_emailed, needs_review, review_reason, review_tagged_at, review_tagged_by FROM users;`);
      db.run("DROP TABLE users;");
      db.run("ALTER TABLE users_temp RENAME TO users;");
      db.run("PRAGMA foreign_keys=on;");
    }
  } catch (migErr) {
    console.error("Failed to run users table nullable email migration:", migErr);
  }
  db.run(`
    CREATE TABLE IF NOT EXISTS students (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      name TEXT NOT NULL,
      graduation_year INTEGER,
      section TEXT,
      school_level TEXT DEFAULT 'High School',
      is_inactive INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );
  `);
  try {
    db.run("ALTER TABLE students ADD COLUMN is_inactive INTEGER NOT NULL DEFAULT 0;");
  } catch (e) {
  }
  db.run(`
    CREATE TABLE IF NOT EXISTS transactions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      student_id TEXT,
      type TEXT NOT NULL CHECK(type IN ('credit', 'debit')),
      amount REAL NOT NULL CHECK(amount > 0),
      date TEXT NOT NULL,
      fiscal_year INTEGER,
      description TEXT NOT NULL,
      category TEXT,
      entity TEXT,
      receipt_url TEXT,
      original_tx_id TEXT,
      created_by TEXT,
      last_modified_by TEXT,
      last_modified_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE SET NULL
    );
  `);
  try {
    db.run("ALTER TABLE transactions ADD COLUMN fiscal_year INTEGER;");
  } catch (e) {
  }
  db.run(`
    CREATE TABLE IF NOT EXISTS categories (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      type TEXT NOT NULL CHECK(type IN ('credit', 'debit')),
      UNIQUE(name, type)
    );
  `);
  db.run(`
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `);
  db.run(`
    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      action TEXT NOT NULL,
      actor_name TEXT NOT NULL,
      actor_id TEXT,
      details TEXT,
      timestamp TEXT NOT NULL
    );
  `);
  db.run(`
    CREATE TABLE IF NOT EXISTS user_notes (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      student_id TEXT,
      content TEXT NOT NULL,
      status_tag TEXT DEFAULT 'General',
      is_pinned INTEGER NOT NULL DEFAULT 0,
      author_id TEXT,
      author_name TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE SET NULL
    );
  `);
  db.run(`CREATE INDEX IF NOT EXISTS idx_user_notes_user_id ON user_notes(user_id);`);
  db.run(`
    CREATE TABLE IF NOT EXISTS password_resets (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      email TEXT NOT NULL,
      token TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      used INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );
  `);
  db.run(`CREATE INDEX IF NOT EXISTS idx_password_resets_email ON password_resets(email);`);
  db.run(`CREATE INDEX IF NOT EXISTS idx_password_resets_token ON password_resets(token);`);
  db.run(`
    CREATE TABLE IF NOT EXISTS email_queue (
      id TEXT PRIMARY KEY,
      to_email TEXT NOT NULL,
      to_name TEXT,
      subject TEXT NOT NULL,
      message TEXT NOT NULL,
      priority INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'queued' CHECK(status IN ('queued', 'sending', 'sent', 'failed', 'simulated', 'cancelled')),
      user_id TEXT,
      actor_name TEXT,
      audit_action TEXT DEFAULT 'EMAIL_SENT',
      audit_details TEXT,
      error_message TEXT,
      attempts INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      sent_at TEXT
    );
  `);
  db.run(`CREATE INDEX IF NOT EXISTS idx_email_queue_status_priority ON email_queue(status, priority DESC, created_at ASC);`);
  db.run(`CREATE INDEX IF NOT EXISTS idx_email_queue_sent_at ON email_queue(sent_at);`);
  db.run(`
    CREATE TABLE IF NOT EXISTS assets (
      id TEXT PRIMARY KEY,
      asset_tag TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'Instrument',
      description TEXT,
      location TEXT,
      serial_number TEXT,
      condition TEXT DEFAULT 'Good',
      status TEXT NOT NULL DEFAULT 'available' CHECK(status IN ('available', 'checked_out', 'maintenance', 'retired')),
      checked_out_student_id TEXT,
      checked_out_user_id TEXT,
      checked_out_at TEXT,
      due_date TEXT,
      checkout_notes TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);
  db.run(`CREATE INDEX IF NOT EXISTS idx_assets_status ON assets(status);`);
  db.run(`CREATE INDEX IF NOT EXISTS idx_assets_location ON assets(location);`);
  db.run(`CREATE INDEX IF NOT EXISTS idx_assets_category ON assets(category);`);
  db.run(`CREATE INDEX IF NOT EXISTS idx_assets_student ON assets(checked_out_student_id);`);
  db.run(`CREATE INDEX IF NOT EXISTS idx_assets_user ON assets(checked_out_user_id);`);
  db.run(`
    CREATE TABLE IF NOT EXISTS asset_history (
      id TEXT PRIMARY KEY,
      asset_id TEXT NOT NULL,
      action TEXT NOT NULL,
      student_id TEXT,
      student_name TEXT,
      user_id TEXT,
      actor_name TEXT,
      notes TEXT,
      condition TEXT,
      location TEXT,
      timestamp TEXT NOT NULL,
      FOREIGN KEY (asset_id) REFERENCES assets(id) ON DELETE CASCADE
    );
  `);
  db.run(`CREATE INDEX IF NOT EXISTS idx_asset_history_asset_id ON asset_history(asset_id, timestamp DESC);`);
  const adminCheck = db.exec("SELECT COUNT(*) as count FROM users WHERE is_admin = 1 AND id != 'system_master_account'");
  const adminCount = adminCheck.length > 0 && adminCheck[0].values.length > 0 ? adminCheck[0].values[0][0] : 0;
  if (adminCount === 0) {
    const salt = bcrypt.genSaltSync(10);
    const passwordHash = bcrypt.hashSync("123admin!", salt);
    const now = (/* @__PURE__ */ new Date()).toISOString();
    db.run(
      `INSERT OR REPLACE INTO users (id, name, email, phone_number, password_hash, is_admin, requires_password_change, created_at)
       VALUES (?, ?, ?, ?, ?, 1, 1, ?)`,
      ["admin_default_1", "System Admin", "admin@example.com", "(555) 010-0000", passwordHash, now]
    );
    db.run(
      `INSERT INTO audit_logs (id, action, actor_name, actor_id, details, timestamp)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        "audit_init_" + Date.now(),
        "SYSTEM_INIT",
        "System",
        "system",
        "Default administrator account initialized (admin@example.com)",
        now
      ]
    );
  }
  const masterCheck = db.exec("SELECT COUNT(*) as count FROM users WHERE id = 'system_master_account'");
  const masterCount = masterCheck.length > 0 && masterCheck[0].values.length > 0 ? masterCheck[0].values[0][0] : 0;
  if (masterCount === 0) {
    const now = (/* @__PURE__ */ new Date()).toISOString();
    db.run(
      `INSERT OR REPLACE INTO users (id, name, email, phone_number, password_hash, is_admin, requires_password_change, created_at)
       VALUES (?, ?, ?, ?, ?, 0, 0, ?)`,
      ["system_master_account", "Master Account", "master@ledger.internal", null, "LOCKED_SYSTEM_ACCOUNT", now]
    );
  }
  const catCheck = db.exec("SELECT COUNT(*) FROM categories");
  const catCount = catCheck.length > 0 && catCheck[0].values.length > 0 ? catCheck[0].values[0][0] : 0;
  if (catCount === 0) {
    const defaultCats = [
      { id: "cat_fees", name: "Fees", type: "credit" },
      { id: "cat_fundraiser", name: "Fundraiser", type: "credit" },
      { id: "cat_donation", name: "Donation", type: "credit" },
      { id: "cat_writeoff", name: "Write-Off", type: "credit" },
      { id: "cat_gear", name: "Uniform & Gear", type: "debit" },
      { id: "cat_travel", name: "Travel & Transport", type: "debit" },
      { id: "cat_equipment", name: "Equipment", type: "debit" },
      { id: "cat_competition", name: "Competitions", type: "debit" }
    ];
    for (const c of defaultCats) {
      db.run("INSERT INTO categories (id, name, type) VALUES (?, ?, ?)", [c.id, c.name, c.type]);
    }
  } else {
    db.run("INSERT OR IGNORE INTO categories (id, name, type) VALUES ('cat_writeoff', 'Write-Off', 'credit');");
  }
  const defaultSettings = {
    title: "LedgerSystem",
    treasurerName: "System Admin",
    treasurerEmail: "admin@example.com",
    reminderTemplate: "Dear {name},\n\nThis is a friendly reminder that your student account currently has an outstanding balance of {balance}. Please review your dashboard statement at your earliest convenience.\n\nThank you,\n{treasurerName}",
    fiscalYearStart: "07-01",
    schoolYearStart: "08-01",
    titleFont: "Inter",
    colorTheme: "blue",
    themeStyle: "classic",
    paymentUrl: "",
    paymentMethod: "url",
    squareApplicationId: "",
    squareAccessToken: "",
    squareLocationId: "",
    squareEnvironment: "sandbox",
    squareCurrency: "USD",
    masterAccountEnabled: "1",
    masterAccountMirroring: "1",
    masterAccountName: "Master Account",
    csvExportDetailMode: "detail",
    calendarFeedUrl: "",
    calendarName: "",
    assetManagementEnabled: "1",
    assetReminderSubject: "Asset Return Reminder: {assetName} ({assetTag})",
    assetReminderTemplate: "Dear {name},\n\nThis is a friendly reminder regarding the {category} checked out to {studentName}:\n\n\u2022 Asset: {assetName} ({assetTag})\n\u2022 Checked Out: {checkedOutDate}\n\u2022 Return Due Date: {dueDate}\n\u2022 Condition: {condition}\n\nPlease return this item to {location} or reply to let us know if you need an extension.\n\nThank you,\n{treasurerName}"
  };
  for (const [k, v] of Object.entries(defaultSettings)) {
    const existing = db.exec(`SELECT value FROM settings WHERE key = '${k}'`);
    if (existing.length === 0 || existing[0].values.length === 0) {
      db.run("INSERT INTO settings (key, value) VALUES (?, ?)", [k, v]);
    }
  }
  const mirrorSettingCheck = db.exec("SELECT value FROM settings WHERE key = 'masterAccountMirroring'");
  const isMirroringOn = mirrorSettingCheck.length === 0 || mirrorSettingCheck[0].values.length === 0 || mirrorSettingCheck[0].values[0][0] === "1";
  if (isMirroringOn) {
    db.run(`
      UPDATE transactions
      SET 
        student_id = (SELECT orig.student_id FROM transactions orig WHERE orig.id = transactions.original_tx_id),
        fiscal_year = (SELECT orig.fiscal_year FROM transactions orig WHERE orig.id = transactions.original_tx_id),
        entity = (
          SELECT s.name 
          FROM transactions orig 
          JOIN students s ON s.id = orig.student_id 
          WHERE orig.id = transactions.original_tx_id
        ),
        description = (
          SELECT orig.description || ' from ' || s.name
          FROM transactions orig
          JOIN students s ON s.id = orig.student_id
          WHERE orig.id = transactions.original_tx_id
        )
      WHERE original_tx_id IS NOT NULL 
        AND user_id = 'system_master_account'
        AND (
          SELECT orig.student_id 
          FROM transactions orig 
          WHERE orig.id = transactions.original_tx_id
        ) IS NOT NULL;
    `);
  }
}

// server/calendar.ts
var feedCache = /* @__PURE__ */ new Map();
var CACHE_TTL_MS = 5 * 60 * 1e3;
var TIMEZONE_ALIASES = {
  EST: "America/New_York",
  EDT: "America/New_York",
  "EASTERN STANDARD TIME": "America/New_York",
  "EASTERN TIME": "America/New_York",
  CST: "America/Chicago",
  CDT: "America/Chicago",
  "CENTRAL STANDARD TIME": "America/Chicago",
  "CENTRAL TIME": "America/Chicago",
  MST: "America/Denver",
  MDT: "America/Denver",
  "MOUNTAIN STANDARD TIME": "America/Denver",
  "MOUNTAIN TIME": "America/Denver",
  PST: "America/Los_Angeles",
  PDT: "America/Los_Angeles",
  "PACIFIC STANDARD TIME": "America/Los_Angeles",
  "PACIFIC TIME": "America/Los_Angeles",
  AKST: "America/Anchorage",
  AKDT: "America/Anchorage",
  HST: "Pacific/Honolulu",
  GMT: "UTC",
  UTC: "UTC",
  "GREENWICH MEAN TIME": "UTC",
  "COORDINATED UNIVERSAL TIME": "UTC"
};
function resolveTimezone(tz) {
  if (!tz) return "UTC";
  const clean = tz.replace(/^["']|["']$/g, "").trim();
  const upper = clean.toUpperCase();
  if (TIMEZONE_ALIASES[upper]) {
    return TIMEZONE_ALIASES[upper];
  }
  const matchSlash = clean.match(/([A-Za-z_]+\/[A-Za-z_]+(?:\/[A-Za-z_]+)?)$/);
  if (matchSlash) {
    return matchSlash[1];
  }
  return clean;
}
function localToUtc(year, month, day, hour, min, sec, timeZone) {
  const utcGuess = new Date(Date.UTC(year, month, day, hour, min, sec));
  const resolvedTz = resolveTimezone(timeZone);
  if (!resolvedTz || resolvedTz === "UTC") {
    return utcGuess;
  }
  try {
    const formatter = new Intl.DateTimeFormat("en-US", {
      timeZone: resolvedTz,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23"
    });
    const parts = formatter.formatToParts(utcGuess).reduce((acc, p) => {
      acc[p.type] = p.value;
      return acc;
    }, {});
    const asTzYear = parseInt(parts.year, 10);
    const asTzMonth = parseInt(parts.month, 10) - 1;
    const asTzDay = parseInt(parts.day, 10);
    const asTzHour = parseInt(parts.hour, 10);
    const asTzMin = parseInt(parts.minute, 10);
    const asTzSec = parseInt(parts.second, 10);
    const tzTime = Date.UTC(asTzYear, asTzMonth, asTzDay, asTzHour, asTzMin, asTzSec);
    const offsetDiff = utcGuess.getTime() - tzTime;
    return new Date(utcGuess.getTime() + offsetDiff);
  } catch {
    return utcGuess;
  }
}
function getWallClockParts(date, tz) {
  const resolvedTz = resolveTimezone(tz);
  if (!resolvedTz || resolvedTz === "UTC") {
    return {
      year: date.getUTCFullYear(),
      month: date.getUTCMonth(),
      day: date.getUTCDate(),
      hour: date.getUTCHours(),
      min: date.getUTCMinutes(),
      sec: date.getUTCSeconds(),
      dayOfWeek: date.getUTCDay()
    };
  }
  try {
    const formatter = new Intl.DateTimeFormat("en-US", {
      timeZone: resolvedTz,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      weekday: "short",
      hourCycle: "h23"
    });
    const parts = formatter.formatToParts(date).reduce((acc, p) => {
      acc[p.type] = p.value;
      return acc;
    }, {});
    const D_MAP = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
    return {
      year: parseInt(parts.year, 10),
      month: parseInt(parts.month, 10) - 1,
      day: parseInt(parts.day, 10),
      hour: parseInt(parts.hour, 10),
      min: parseInt(parts.minute, 10),
      sec: parseInt(parts.second, 10),
      dayOfWeek: D_MAP[parts.weekday] ?? 0
    };
  } catch {
    return {
      year: date.getUTCFullYear(),
      month: date.getUTCMonth(),
      day: date.getUTCDate(),
      hour: date.getUTCHours(),
      min: date.getUTCMinutes(),
      sec: date.getUTCSeconds(),
      dayOfWeek: date.getUTCDay()
    };
  }
}
function unescapeIcsText(str) {
  if (!str) return "";
  return str.replace(/\\n/gi, "\n").replace(/\\,/g, ",").replace(/\\;/g, ";").replace(/\\\\/g, "\\");
}
function unfoldIcsLines(rawIcs) {
  const rawNormalized = rawIcs.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const rawLines = rawNormalized.split("\n");
  const unfolded = [];
  for (let i = 0; i < rawLines.length; i++) {
    const line = rawLines[i];
    if ((line.startsWith(" ") || line.startsWith("	")) && unfolded.length > 0) {
      unfolded[unfolded.length - 1] += line.slice(1);
    } else {
      unfolded.push(line);
    }
  }
  return unfolded;
}
function parseIcsDate(valueStr, tzid, calendarTz) {
  const cleanVal = valueStr.trim();
  const pad = (n) => String(n).padStart(2, "0");
  if (/^\d{8}$/.test(cleanVal)) {
    const year = parseInt(cleanVal.substring(0, 4), 10);
    const month = parseInt(cleanVal.substring(4, 6), 10) - 1;
    const day = parseInt(cleanVal.substring(6, 8), 10);
    const dateStr = `${year}-${pad(month + 1)}-${pad(day)}`;
    const date = new Date(Date.UTC(year, month, day, 12, 0, 0));
    return { date, isAllDay: true, dateStr };
  }
  if (/^\d{8}T\d{6}Z$/i.test(cleanVal)) {
    const year = parseInt(cleanVal.substring(0, 4), 10);
    const month = parseInt(cleanVal.substring(4, 6), 10) - 1;
    const day = parseInt(cleanVal.substring(6, 8), 10);
    const hour = parseInt(cleanVal.substring(9, 11), 10);
    const min = parseInt(cleanVal.substring(11, 13), 10);
    const sec = parseInt(cleanVal.substring(13, 15), 10);
    const date = new Date(Date.UTC(year, month, day, hour, min, sec));
    return { date, isAllDay: false };
  }
  const matchTime = cleanVal.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})/);
  if (matchTime) {
    const year = parseInt(matchTime[1], 10);
    const month = parseInt(matchTime[2], 10) - 1;
    const day = parseInt(matchTime[3], 10);
    const hour = parseInt(matchTime[4], 10);
    const min = parseInt(matchTime[5], 10);
    const sec = parseInt(matchTime[6], 10);
    const activeTz = tzid || calendarTz;
    const date = localToUtc(year, month, day, hour, min, sec, activeTz);
    return { date, isAllDay: false };
  }
  const fallbackDate = new Date(cleanVal);
  if (!isNaN(fallbackDate.getTime())) {
    return { date: fallbackDate, isAllDay: false };
  }
  const now = /* @__PURE__ */ new Date();
  return { date: now, isAllDay: false };
}
function parseIcs(rawIcs, options) {
  const lines = unfoldIcsLines(rawIcs);
  let calendarName = "Organization Calendar";
  let calendarDescription = "";
  let calendarTimezone = "";
  const wrTzMatch = rawIcs.match(/(?:^|\r?\n)X-WR-TIMEZONE:(.*?)(?:\r?\n|$)/i);
  if (wrTzMatch && wrTzMatch[1]) {
    calendarTimezone = resolveTimezone(wrTzMatch[1].trim());
  } else {
    const vtzMatch = rawIcs.match(/BEGIN:VTIMEZONE[\s\S]*?TZID:(.*?)(?:\r?\n|$)/i);
    if (vtzMatch && vtzMatch[1]) {
      calendarTimezone = resolveTimezone(vtzMatch[1].trim());
    }
  }
  const events = [];
  let inEvent = false;
  let inVTimezone = false;
  let currentFields = {};
  const now = /* @__PURE__ */ new Date();
  const windowStart = options?.windowStart || new Date(now.getTime() - 730 * 24 * 60 * 60 * 1e3);
  const windowEnd = options?.windowEnd || new Date(now.getTime() + 730 * 24 * 60 * 60 * 1e3);
  const overriddenInstances = /* @__PURE__ */ new Map();
  const cancelledInstances = /* @__PURE__ */ new Set();
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    if (line === "BEGIN:VCALENDAR") {
      continue;
    }
    if (line === "BEGIN:VTIMEZONE") {
      inVTimezone = true;
      continue;
    }
    if (line === "END:VTIMEZONE") {
      inVTimezone = false;
      continue;
    }
    if (inVTimezone) {
      if (line.startsWith("TZID:") && !calendarTimezone) {
        calendarTimezone = resolveTimezone(line.substring(5).trim());
      }
      continue;
    }
    if (line === "BEGIN:VEVENT") {
      inEvent = true;
      currentFields = {};
      continue;
    }
    if (line === "END:VEVENT") {
      inEvent = false;
      const summary = unescapeIcsText(currentFields["SUMMARY"]?.[0]?.value || "Untitled Event");
      const description = unescapeIcsText(currentFields["DESCRIPTION"]?.[0]?.value || "");
      const location = unescapeIcsText(currentFields["LOCATION"]?.[0]?.value || "");
      const status = currentFields["STATUS"]?.[0]?.value || "CONFIRMED";
      const uid = currentFields["UID"]?.[0]?.value || `evt_${events.length}_${Date.now()}`;
      const url = currentFields["URL"]?.[0]?.value || void 0;
      if (status.toUpperCase() === "CANCELLED") {
        continue;
      }
      const dtStartEntry = currentFields["DTSTART"]?.[0];
      if (!dtStartEntry) continue;
      const tzid = dtStartEntry.params["TZID"];
      const { date: startDate, isAllDay, dateStr: startDateStr } = parseIcsDate(
        dtStartEntry.value,
        tzid,
        calendarTimezone
      );
      let endDate;
      let endDateStr;
      const dtEndEntry = currentFields["DTEND"]?.[0];
      if (dtEndEntry) {
        const parsedEnd = parseIcsDate(dtEndEntry.value, dtEndEntry.params["TZID"], calendarTimezone);
        endDate = parsedEnd.date;
        endDateStr = parsedEnd.dateStr;
      } else {
        const durationEntry = currentFields["DURATION"]?.[0]?.value;
        let durationMs2 = isAllDay ? 24 * 60 * 60 * 1e3 : 60 * 60 * 1e3;
        if (durationEntry) {
          const matchDuration = durationEntry.match(/P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?/);
          if (matchDuration) {
            const days = parseInt(matchDuration[1] || "0", 10);
            const hours = parseInt(matchDuration[2] || "0", 10);
            const mins = parseInt(matchDuration[3] || "0", 10);
            const secs = parseInt(matchDuration[4] || "0", 10);
            durationMs2 = ((days * 24 + hours) * 60 + mins) * 60 * 1e3 + secs * 1e3;
          }
        }
        endDate = new Date(startDate.getTime() + durationMs2);
        if (isAllDay) {
          endDateStr = endDate.toISOString().slice(0, 10);
        }
      }
      const durationMs = Math.max(0, endDate.getTime() - startDate.getTime());
      const exdateEntries = currentFields["EXDATE"] || [];
      const exdateSet = /* @__PURE__ */ new Set();
      for (const exEntry of exdateEntries) {
        const dateTokens = exEntry.value.split(",");
        for (const tok of dateTokens) {
          const parsedEx = parseIcsDate(tok, exEntry.params["TZID"], calendarTimezone);
          if (parsedEx.dateStr) {
            exdateSet.add(parsedEx.dateStr);
            cancelledInstances.add(`${uid}_${parsedEx.dateStr}`);
          }
          const isoDate = parsedEx.date.toISOString().slice(0, 10);
          exdateSet.add(isoDate);
          cancelledInstances.add(`${uid}_${isoDate}`);
        }
      }
      const recIdEntry = currentFields["RECURRENCE-ID"]?.[0];
      if (recIdEntry) {
        const parsedRecId = parseIcsDate(recIdEntry.value, recIdEntry.params["TZID"], calendarTimezone);
        const recKey = `${uid}_${parsedRecId.dateStr || parsedRecId.date.toISOString().slice(0, 10)}`;
        const overriddenEvent = {
          id: `${uid}_rec_${parsedRecId.dateStr || parsedRecId.date.toISOString().slice(0, 10)}`,
          uid,
          title: summary,
          description,
          location,
          start: startDate.toISOString(),
          end: endDate.toISOString(),
          isAllDay,
          status,
          url,
          startDateStr: isAllDay ? startDateStr : void 0,
          endDateStr: isAllDay ? endDateStr : void 0,
          isRecurring: true
        };
        overriddenInstances.set(recKey, overriddenEvent);
        continue;
      }
      const rruleField = currentFields["RRULE"]?.[0]?.value;
      if (!rruleField) {
        if (endDate >= windowStart && startDate <= windowEnd) {
          events.push({
            id: uid,
            uid,
            title: summary,
            description,
            location,
            start: startDate.toISOString(),
            end: endDate.toISOString(),
            isAllDay,
            status,
            url,
            startDateStr: isAllDay ? startDateStr : void 0,
            endDateStr: isAllDay ? endDateStr : void 0
          });
        }
      } else {
        const occurrences = expandRrule(
          startDate,
          durationMs,
          rruleField,
          windowStart,
          windowEnd,
          exdateSet,
          calendarTimezone
        );
        occurrences.forEach((occ, idx) => {
          const occDateStr = occ.start.toISOString().slice(0, 10);
          const recKey = `${uid}_${occDateStr}`;
          if (cancelledInstances.has(recKey) || overriddenInstances.has(recKey)) {
            return;
          }
          events.push({
            id: `${uid}_${idx}_${occDateStr}`,
            uid,
            title: summary,
            description,
            location,
            start: occ.start.toISOString(),
            end: occ.end.toISOString(),
            isAllDay,
            status,
            url,
            startDateStr: isAllDay ? occDateStr : void 0,
            endDateStr: isAllDay ? occ.end.toISOString().slice(0, 10) : void 0,
            isRecurring: true
          });
        });
      }
      continue;
    }
    if (!inEvent) {
      if (line.startsWith("X-WR-CALNAME:")) {
        calendarName = unescapeIcsText(line.substring(13).trim());
      } else if (line.startsWith("X-WR-CALDESC:")) {
        calendarDescription = unescapeIcsText(line.substring(13).trim());
      } else if (line.startsWith("X-WR-TIMEZONE:") && !calendarTimezone) {
        calendarTimezone = resolveTimezone(line.substring(14).trim());
      }
      continue;
    }
    const colonIdx = line.indexOf(":");
    if (colonIdx === -1) continue;
    const keyPart = line.substring(0, colonIdx);
    const valuePart = line.substring(colonIdx + 1);
    const semicolonIdx = keyPart.indexOf(";");
    let key = keyPart;
    const params = {};
    if (semicolonIdx !== -1) {
      key = keyPart.substring(0, semicolonIdx).toUpperCase();
      const rawParams = keyPart.substring(semicolonIdx + 1).split(";");
      rawParams.forEach((p) => {
        const eqIdx = p.indexOf("=");
        if (eqIdx !== -1) {
          const pKey = p.substring(0, eqIdx).toUpperCase();
          const pVal = p.substring(eqIdx + 1).replace(/^["']|["']$/g, "");
          params[pKey] = pVal;
        }
      });
    } else {
      key = key.toUpperCase();
    }
    if (!currentFields[key]) {
      currentFields[key] = [];
    }
    currentFields[key].push({ value: valuePart, params });
  }
  for (const overridden of overriddenInstances.values()) {
    const sDate = new Date(overridden.start);
    const eDate = new Date(overridden.end);
    if (eDate >= windowStart && sDate <= windowEnd) {
      events.push(overridden);
    }
  }
  events.sort((a, b) => new Date(a.start).getTime() - new Date(b.start).getTime());
  const isFreeBusy = events.length > 0 && events.every((ev) => ev.title.trim().toLowerCase() === "busy");
  return {
    calendarName,
    calendarDescription,
    timezone: calendarTimezone,
    isFreeBusy,
    events,
    totalCount: events.length,
    fetchedAt: (/* @__PURE__ */ new Date()).toISOString()
  };
}
function expandRrule(origStart, durationMs, rruleStr, windowStart, windowEnd, exdateSet, calendarTz) {
  const result = [];
  const parts = rruleStr.split(";").reduce((acc, part) => {
    const [k, v] = part.split("=");
    if (k && v) acc[k.toUpperCase()] = v.toUpperCase();
    return acc;
  }, {});
  const freq = parts["FREQ"] || "WEEKLY";
  const interval = Math.max(1, parseInt(parts["INTERVAL"] || "1", 10));
  const count = parts["COUNT"] ? parseInt(parts["COUNT"], 10) : void 0;
  let untilDate = null;
  if (parts["UNTIL"]) {
    untilDate = parseIcsDate(parts["UNTIL"], void 0, calendarTz).date;
  }
  const DAY_MAP = {
    SU: 0,
    MO: 1,
    TU: 2,
    WE: 3,
    TH: 4,
    FR: 5,
    SA: 6
  };
  const byDays = parts["BYDAY"] ? parts["BYDAY"].split(",").map((d) => DAY_MAP[d.trim().replace(/^[-+0-9]+/, "")]).filter((d) => d !== void 0) : void 0;
  const origParts = getWallClockParts(origStart, calendarTz);
  const pad = (n) => String(n).padStart(2, "0");
  if (freq === "WEEKLY") {
    const targetDays = byDays && byDays.length > 0 ? byDays : [origParts.dayOfWeek];
    const baseSunday = new Date(Date.UTC(origParts.year, origParts.month, origParts.day, 12, 0, 0));
    baseSunday.setUTCDate(baseSunday.getUTCDate() - origParts.dayOfWeek);
    let weekSunday = new Date(baseSunday.getTime());
    let generatedTotal2 = 0;
    if (!count && windowStart.getTime() - weekSunday.getTime() > 28 * 24 * 3600 * 1e3) {
      const weeksDiff = Math.floor((windowStart.getTime() - weekSunday.getTime()) / (7 * 24 * 3600 * 1e3));
      const jumpWeeks = Math.floor(weeksDiff / interval) * interval - 2 * interval;
      if (jumpWeeks > 0) {
        weekSunday.setUTCDate(weekSunday.getUTCDate() + jumpWeeks * 7);
      }
    }
    while (weekSunday <= windowEnd) {
      if (untilDate && weekSunday > untilDate) break;
      for (const dayOfWeek of targetDays) {
        const occDate = new Date(weekSunday.getTime());
        occDate.setUTCDate(weekSunday.getUTCDate() + dayOfWeek);
        const occYear = occDate.getUTCFullYear();
        const occMonth = occDate.getUTCMonth();
        const occDay = occDate.getUTCDate();
        const occurrenceStart = localToUtc(
          occYear,
          occMonth,
          occDay,
          origParts.hour,
          origParts.min,
          origParts.sec,
          calendarTz
        );
        const occurrenceEnd = new Date(occurrenceStart.getTime() + durationMs);
        if (occurrenceStart < origStart) continue;
        if (untilDate && occurrenceStart > untilDate) break;
        if (count !== void 0 && generatedTotal2 >= count) break;
        generatedTotal2++;
        const occIsoDate = `${occYear}-${pad(occMonth + 1)}-${pad(occDay)}`;
        if (exdateSet.has(occIsoDate)) continue;
        if (occurrenceEnd >= windowStart && occurrenceStart <= windowEnd) {
          result.push({
            start: occurrenceStart,
            end: occurrenceEnd
          });
        }
      }
      if (count !== void 0 && generatedTotal2 >= count) break;
      weekSunday.setUTCDate(weekSunday.getUTCDate() + 7 * interval);
      if (result.length > 1e3) break;
    }
    return result;
  }
  let currDate = new Date(Date.UTC(origParts.year, origParts.month, origParts.day, 12, 0, 0));
  let generatedTotal = 0;
  if (freq === "DAILY" && !count && windowStart.getTime() - currDate.getTime() > 14 * 24 * 3600 * 1e3) {
    const daysDiff = Math.floor((windowStart.getTime() - currDate.getTime()) / (24 * 3600 * 1e3));
    const jumpDays = Math.floor(daysDiff / interval) * interval - 2 * interval;
    if (jumpDays > 0) {
      currDate.setUTCDate(currDate.getUTCDate() + jumpDays);
    }
  }
  if (freq === "MONTHLY" && !count) {
    const monthsDiff = (windowStart.getUTCFullYear() - currDate.getUTCFullYear()) * 12 + (windowStart.getUTCMonth() - currDate.getUTCMonth());
    if (monthsDiff > 6) {
      const jumpMonths = Math.floor(monthsDiff / interval) * interval - 2 * interval;
      if (jumpMonths > 0) {
        currDate.setUTCMonth(currDate.getUTCMonth() + jumpMonths);
      }
    }
  }
  const maxSafety = count || 1500;
  while (generatedTotal < maxSafety) {
    const occYear = currDate.getUTCFullYear();
    const occMonth = currDate.getUTCMonth();
    const occDay = currDate.getUTCDate();
    const occurrenceStart = localToUtc(
      occYear,
      occMonth,
      occDay,
      origParts.hour,
      origParts.min,
      origParts.sec,
      calendarTz
    );
    const occurrenceEnd = new Date(occurrenceStart.getTime() + durationMs);
    if (untilDate && occurrenceStart > untilDate) break;
    if (occurrenceStart > windowEnd) break;
    if (occurrenceStart >= origStart) {
      generatedTotal++;
      const occIsoDate = `${occYear}-${pad(occMonth + 1)}-${pad(occDay)}`;
      if (!exdateSet.has(occIsoDate)) {
        if (occurrenceEnd >= windowStart && occurrenceStart <= windowEnd) {
          result.push({
            start: occurrenceStart,
            end: occurrenceEnd
          });
        }
      }
    }
    if (count !== void 0 && generatedTotal >= count) break;
    if (freq === "DAILY") {
      currDate.setUTCDate(currDate.getUTCDate() + interval);
    } else if (freq === "MONTHLY") {
      currDate.setUTCMonth(currDate.getUTCMonth() + interval);
    } else if (freq === "YEARLY") {
      currDate.setUTCFullYear(currDate.getUTCFullYear() + interval);
    } else {
      break;
    }
    if (result.length > 1e3) break;
  }
  return result;
}
function normalizeCalendarUrl(url) {
  let clean = url.trim();
  if (clean.startsWith("webcal://")) {
    clean = "https://" + clean.substring(9);
  } else if (clean.startsWith("http://")) {
    if (clean.includes("google.com") || clean.includes("office365.com") || clean.includes("outlook.com") || clean.includes("live.com")) {
      clean = "https://" + clean.substring(7);
    }
  }
  try {
    const parsed = new URL(clean);
    if (parsed.hostname.includes("calendar.google.com")) {
      const src = parsed.searchParams.get("src") || parsed.searchParams.get("cid");
      if (src && !parsed.pathname.endsWith(".ics")) {
        return `https://calendar.google.com/calendar/ical/${encodeURIComponent(src)}/public/basic.ics`;
      }
    }
  } catch {
  }
  return clean;
}
async function fetchCalendarFeed(feedUrl, options) {
  const normalizedUrl = normalizeCalendarUrl(feedUrl);
  const now = Date.now();
  if (!options?.forceRefresh) {
    const cached = feedCache.get(normalizedUrl);
    if (cached && now - cached.cachedAt < CACHE_TTL_MS) {
      return { result: cached.data, rawIcs: cached.rawIcs };
    }
  }
  const response = await fetch(normalizedUrl, {
    method: "GET",
    headers: {
      "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36 (compatible; LedgerSystemCalendar/2.0)",
      Accept: "text/calendar, text/plain, */*",
      "Cache-Control": "no-cache"
    },
    signal: AbortSignal.timeout(15e3)
    // 15s timeout
  });
  if (!response.ok) {
    throw new Error(`Calendar feed returned HTTP status ${response.status}: ${response.statusText}`);
  }
  const icsText = await response.text();
  if (!icsText.includes("BEGIN:VCALENDAR")) {
    if (icsText.includes("<!DOCTYPE html") || icsText.includes("<html")) {
      throw new Error(
        'The calendar feed returned an HTML webpage instead of an iCal feed. If using Google Calendar, please copy the "Public address in iCal format" (.ics URL) from your Google Calendar Settings.'
      );
    }
    throw new Error(
      "The URL provided does not point to a valid iCalendar (.ics) feed. Please ensure it is an iCal or Outlook/Google ICS link."
    );
  }
  const parsed = parseIcs(icsText);
  feedCache.set(normalizedUrl, {
    data: parsed,
    rawIcs: icsText,
    cachedAt: now
  });
  return { result: parsed, rawIcs: icsText };
}
function clearFeedCache(feedUrl) {
  if (feedUrl) {
    feedCache.delete(normalizeCalendarUrl(feedUrl));
  } else {
    feedCache.clear();
  }
}

// server/scheduler.ts
import fs2 from "fs";
import path2 from "path";
var BACKUPS_DIR2 = path2.resolve(process.cwd(), "backups");
var MAX_BACKUPS = 5;
if (!fs2.existsSync(BACKUPS_DIR2)) {
  fs2.mkdirSync(BACKUPS_DIR2, { recursive: true });
}
var DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
function getNextScheduledRun(targetDay = 4, targetHour = 3, targetMinute = 0) {
  const now = /* @__PURE__ */ new Date();
  const next = new Date(now);
  next.setHours(targetHour, targetMinute, 0, 0);
  const currentDay = now.getDay();
  let daysUntil = (targetDay - currentDay + 7) % 7;
  if (daysUntil === 0 && now.getTime() >= next.getTime()) {
    daysUntil = 7;
  }
  next.setDate(now.getDate() + daysUntil);
  return next;
}
function formatScheduledDate(date) {
  return date.toLocaleString("en-US", {
    weekday: "long",
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true
  });
}
function getBackupFilesList() {
  if (!fs2.existsSync(BACKUPS_DIR2)) return [];
  const files = fs2.readdirSync(BACKUPS_DIR2).filter((f) => f.endsWith(".sqlite") || f.endsWith(".db")).map((f) => {
    const stats = fs2.statSync(path2.join(BACKUPS_DIR2, f));
    return {
      filename: f,
      size: stats.size,
      mtime: stats.mtimeMs,
      date: stats.mtime.toISOString()
    };
  });
  files.sort((a, b) => b.mtime - a.mtime);
  return files;
}
function enforceMaxBackupsLimit() {
  const files = getBackupFilesList();
  const pruned = [];
  while (files.length > MAX_BACKUPS) {
    const oldest = files.pop();
    if (oldest) {
      try {
        const p = path2.join(BACKUPS_DIR2, oldest.filename);
        if (fs2.existsSync(p)) fs2.unlinkSync(p);
        pruned.push(oldest.filename);
      } catch (err) {
        console.error(`[Scheduler] Failed to prune backup ${oldest.filename}:`, err);
      }
    }
  }
  return pruned;
}
function addAuditLog(db, action, actorName, details) {
  try {
    const id = `audit_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const now = (/* @__PURE__ */ new Date()).toISOString();
    db.run(
      `INSERT INTO audit_logs (id, action, actor_name, actor_id, details, timestamp)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [id, action, actorName, "system_scheduler", details, now]
    );
  } catch (err) {
    console.error("[Scheduler] Failed to write audit log:", err);
  }
}
async function executeAutomatedBackup(reason = "Automated Weekly Schedule (Thursday 3:00 AM)") {
  const db = await getDb();
  persistDb();
  const d = /* @__PURE__ */ new Date();
  const pad = (n) => String(n).padStart(2, "0");
  const dateStr = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`;
  const backupName = `ledger_backup_auto_${dateStr}.sqlite`;
  const backupPath = path2.join(BACKUPS_DIR2, backupName);
  const data = db.export();
  fs2.writeFileSync(backupPath, Buffer.from(data));
  const pruned = enforceMaxBackupsLimit();
  const nowIso = (/* @__PURE__ */ new Date()).toISOString();
  addAuditLog(
    db,
    "DATABASE_BACKUP_AUTO",
    "Scheduled Automated Task",
    `Automated scheduled backup created: ${backupName}${pruned.length > 0 ? ` (rotated out oldest: ${pruned.join(", ")})` : ""} [${reason}]`
  );
  db.run("INSERT OR REPLACE INTO settings (key, value) VALUES ('autoBackupLastRun', ?)", [nowIso]);
  db.run("INSERT OR REPLACE INTO settings (key, value) VALUES ('autoBackupLastFilename', ?)", [backupName]);
  db.run("INSERT OR REPLACE INTO settings (key, value) VALUES ('autoBackupLastStatus', 'success')");
  persistDb();
  console.log(`[Scheduler] Successfully created scheduled backup snapshot: ${backupName} (${data.byteLength} bytes)`);
  return {
    filename: backupName,
    size: data.byteLength,
    pruned,
    timestamp: nowIso
  };
}
async function getScheduleMetadata() {
  const db = await getDb();
  const getVal = (key, def) => {
    try {
      const res = db.exec(`SELECT value FROM settings WHERE key = '${key}'`);
      if (res.length > 0 && res[0].values.length > 0 && res[0].values[0][0] != null) {
        return String(res[0].values[0][0]);
      }
    } catch {
    }
    return def;
  };
  const enabled = getVal("autoBackupEnabled", "1") === "1";
  const targetDay = parseInt(getVal("autoBackupDay", "4"), 10) || 4;
  const targetHour = parseInt(getVal("autoBackupHour", "3"), 10);
  const targetMinute = parseInt(getVal("autoBackupMinute", "0"), 10) || 0;
  const lastRun = getVal("autoBackupLastRun", "");
  const lastFilename = getVal("autoBackupLastFilename", "");
  const lastStatus = getVal("autoBackupLastStatus", "");
  const nextDate = getNextScheduledRun(targetDay, targetHour, targetMinute);
  const pad = (n) => String(n).padStart(2, "0");
  const timeString = `${pad(targetHour)}:${pad(targetMinute)} (3:00 AM)`;
  return {
    enabled,
    dayOfWeek: targetDay,
    dayName: DAY_NAMES[targetDay] || "Thursday",
    hour: targetHour,
    minute: targetMinute,
    timeString,
    nextRun: nextDate.toISOString(),
    nextRunFormatted: formatScheduledDate(nextDate),
    lastRun: lastRun || null,
    lastFilename: lastFilename || null,
    lastStatus: lastStatus || null
  };
}
var schedulerTimer = null;
var lastExecutedDateKey = "";
async function checkAndRunSchedule() {
  try {
    const meta = await getScheduleMetadata();
    if (!meta.enabled) return false;
    const now = /* @__PURE__ */ new Date();
    const currentDay = now.getDay();
    const currentHour = now.getHours();
    const currentMinute = now.getMinutes();
    const pad = (n) => String(n).padStart(2, "0");
    const todayDateKey = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
    if (currentDay === meta.dayOfWeek && currentHour === meta.hour && currentMinute === meta.minute) {
      if (lastExecutedDateKey === todayDateKey) {
        return false;
      }
      if (meta.lastRun) {
        const lastRunTime = new Date(meta.lastRun).getTime();
        if (now.getTime() - lastRunTime < 2 * 60 * 60 * 1e3) {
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
    console.error("[Scheduler] Error checking backup schedule:", err);
  }
  return false;
}
function startBackupScheduler() {
  if (schedulerTimer) {
    clearInterval(schedulerTimer);
  }
  getScheduleMetadata().then((meta) => {
    console.log(
      `[Scheduler] Database automated backup scheduler active: Every ${meta.dayName} at 3:00 AM. Next scheduled run: ${meta.nextRunFormatted}`
    );
  }).catch(() => {
  });
  schedulerTimer = setInterval(() => {
    checkAndRunSchedule();
  }, 30 * 1e3);
  if (schedulerTimer.unref) {
    schedulerTimer.unref();
  }
}

// server/emailQueue.ts
import nodemailer from "nodemailer";
var EMAIL_RATE_LIMIT_MAX_PER_MINUTE = 24;
var EMAIL_RATE_LIMIT_WINDOW_MS = 60500;
var EMAIL_RATE_LIMIT_MIN_SPACING_MS = 2600;
var EMAIL_MAX_BATCH_SIZE = 2e3;
var rateLimitConfig = {
  maxPerMinute: EMAIL_RATE_LIMIT_MAX_PER_MINUTE,
  windowMs: EMAIL_RATE_LIMIT_WINDOW_MS,
  minSpacingMs: EMAIL_RATE_LIMIT_MIN_SPACING_MS
};
var customMailSender = null;
var sentTimestamps = [];
var lastDispatchAttemptAt = 0;
var isProcessing = false;
var workerTimer = null;
var initialized = false;
var pendingWaiters = /* @__PURE__ */ new Map();
var EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
function hasHeaderInjection(value) {
  return /[\r\n]/.test(value);
}
function validateEmailJobInput(input) {
  if (!input || typeof input !== "object") {
    throw new Error("Invalid email payload");
  }
  const to = typeof input.to === "string" ? input.to.trim() : "";
  const toName = typeof input.toName === "string" ? input.toName.trim() : void 0;
  const subject = typeof input.subject === "string" ? input.subject.trim() : "";
  const message = typeof input.message === "string" ? input.message : "";
  if (!to || !EMAIL_REGEX.test(to) || hasHeaderInjection(to) || to.length > 254) {
    throw new Error(`Invalid recipient email address: ${to || "(empty)"}`);
  }
  if (toName && (hasHeaderInjection(toName) || toName.length > 200)) {
    throw new Error("Invalid recipient name");
  }
  if (!subject || hasHeaderInjection(subject) || subject.length > 300) {
    throw new Error("Subject is required and must be under 300 characters");
  }
  if (!message.trim() || message.length > 5e4) {
    throw new Error("Message body is required and must be under 50,000 characters");
  }
  return {
    to,
    toName: toName || void 0,
    subject,
    message,
    userId: typeof input.userId === "string" && input.userId.trim() ? input.userId.trim() : null,
    actorName: typeof input.actorName === "string" && input.actorName.trim() ? input.actorName.trim() : void 0,
    auditAction: typeof input.auditAction === "string" && input.auditAction.trim() ? input.auditAction.trim() : "EMAIL_SENT",
    auditDetails: typeof input.auditDetails === "string" && input.auditDetails.trim() ? input.auditDetails.trim() : void 0
  };
}
function queryAllRows(db, sql, params = []) {
  const stmt = db.prepare(sql);
  try {
    stmt.bind(params);
    const rows = [];
    while (stmt.step()) {
      rows.push(stmt.getAsObject());
    }
    return rows;
  } finally {
    stmt.free();
  }
}
function queryOneRow(db, sql, params = []) {
  const rows = queryAllRows(db, sql, params);
  return rows.length > 0 ? rows[0] : null;
}
function writeAuditLog(db, action, actorName, actorId, details) {
  try {
    const id = `audit_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const now = (/* @__PURE__ */ new Date()).toISOString();
    db.run(
      `INSERT INTO audit_logs (id, action, actor_name, actor_id, details, timestamp)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [id, action, actorName, actorId, details, now]
    );
  } catch (err) {
    console.error("[EmailQueue] Failed to write audit log:", err);
  }
}
function getSmtpConfig(db) {
  const settings = queryAllRows(db, "SELECT key, value FROM settings");
  const configMap = {};
  for (const s of settings) {
    configMap[s.key] = s.value;
  }
  const host = (configMap.smtpHost || "").trim();
  const port = parseInt(configMap.smtpPort || "587", 10) || 587;
  const user = (configMap.smtpUser || "").trim();
  const pass = configMap.smtpPassword || "";
  const secure = configMap.smtpSecure === "1" || port === 465;
  const fromName = (configMap.treasurerName || "Treasurer").replace(/[\r\n"]/g, "").trim() || "Treasurer";
  const fromEmail = (configMap.treasurerEmail || user).trim();
  if (!host || !user || !pass) {
    return null;
  }
  return { host, port, user, pass, secure, fromName, fromEmail };
}
function getFromNameFallback(db) {
  const row = queryOneRow(db, "SELECT value FROM settings WHERE key = 'treasurerName'");
  return (row?.value || "Treasurer").replace(/[\r\n"]/g, "").trim() || "Treasurer";
}
function pruneSentTimestamps(now) {
  const cutoff = now - rateLimitConfig.windowMs;
  while (sentTimestamps.length > 0 && sentTimestamps[0] <= cutoff) {
    sentTimestamps.shift();
  }
}
function getDelayUntilNextSlot(now = Date.now()) {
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
function recordDispatchTimestamp(now = Date.now()) {
  pruneSentTimestamps(now);
  sentTimestamps.push(now);
  lastDispatchAttemptAt = now;
}
async function defaultMailSender(config, mailOptions) {
  const transporter = nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.secure,
    auth: { user: config.user, pass: config.pass },
    connectionTimeout: 15e3,
    greetingTimeout: 15e3,
    socketTimeout: 2e4
  });
  try {
    await transporter.sendMail(mailOptions);
  } finally {
    transporter.close();
  }
}
function sanitizeErrorMessage(err, smtpPassword) {
  let msg = err?.message ? String(err.message) : "Unknown SMTP error";
  if (smtpPassword && smtpPassword.length > 0) {
    msg = msg.split(smtpPassword).join("[REDACTED]");
  }
  return msg.slice(0, 500);
}
function scheduleNextTick(delayMs) {
  if (workerTimer) {
    clearTimeout(workerTimer);
    workerTimer = null;
  }
  workerTimer = setTimeout(() => {
    workerTimer = null;
    processEmailQueue().catch((err) => {
      console.error("[EmailQueue] Worker error:", err);
    });
  }, Math.max(0, delayMs));
  if (workerTimer.unref) {
    workerTimer.unref();
  }
}
async function hydrateFromDb() {
  if (initialized) return;
  initialized = true;
  const db = await getDb();
  const stuckRes = queryOneRow(db, "SELECT COUNT(*) as cnt FROM email_queue WHERE status = 'sending'");
  if (stuckRes && Number(stuckRes.cnt) > 0) {
    db.run("UPDATE email_queue SET status = 'queued' WHERE status = 'sending'");
    persistDb();
  }
  const now = Date.now();
  const windowStartIso = new Date(now - rateLimitConfig.windowMs).toISOString();
  const recentRows = queryAllRows(
    db,
    "SELECT sent_at FROM email_queue WHERE status = 'sent' AND sent_at IS NOT NULL AND sent_at >= ? ORDER BY sent_at ASC",
    [windowStartIso]
  );
  sentTimestamps = recentRows.map((r) => new Date(r.sent_at).getTime()).filter((ts) => Number.isFinite(ts) && ts > now - rateLimitConfig.windowMs);
  if (sentTimestamps.length > 0) {
    lastDispatchAttemptAt = sentTimestamps[sentTimestamps.length - 1];
  }
}
async function processEmailQueue() {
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
      db.run(
        "UPDATE email_queue SET status = 'sending', attempts = attempts + 1 WHERE id = ? AND status = 'queued'",
        [nextJob.id]
      );
      persistDb();
      const smtpConfig = getSmtpConfig(db);
      const actorName = nextJob.actor_name || smtpConfig?.fromName || getFromNameFallback(db);
      if (!smtpConfig) {
        const nowIso = (/* @__PURE__ */ new Date()).toISOString();
        db.run(
          "UPDATE email_queue SET status = 'simulated', sent_at = ? WHERE id = ?",
          [nowIso, nextJob.id]
        );
        writeAuditLog(
          db,
          "EMAIL_SIMULATED",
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
            message: "SMTP credentials not configured in settings. Email logged to system audit."
          });
        }
        continue;
      }
      recordDispatchTimestamp(Date.now());
      const safeToName = nextJob.to_name ? String(nextJob.to_name).replace(/[\r\n"]/g, "").trim() : "";
      const formattedTo = safeToName ? `"${safeToName}" <${nextJob.to_email}>` : nextJob.to_email;
      const mailOptions = {
        from: `"${smtpConfig.fromName}" <${smtpConfig.user}>`,
        replyTo: smtpConfig.fromEmail,
        to: formattedTo,
        subject: nextJob.subject,
        text: nextJob.message
      };
      const sender = customMailSender || defaultMailSender;
      try {
        await sender(smtpConfig, mailOptions);
        const sentIso = (/* @__PURE__ */ new Date()).toISOString();
        db.run(
          "UPDATE email_queue SET status = 'sent', sent_at = ?, error_message = NULL WHERE id = ?",
          [sentIso, nextJob.id]
        );
        if (nextJob.user_id) {
          db.run("UPDATE users SET last_emailed = ? WHERE id = ?", [sentIso, nextJob.user_id]);
        }
        writeAuditLog(
          db,
          nextJob.audit_action || "EMAIL_SENT",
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
            message: "Email sent successfully"
          });
        }
      } catch (mailErr) {
        const cleanErr = sanitizeErrorMessage(mailErr, smtpConfig.pass);
        db.run(
          "UPDATE email_queue SET status = 'failed', error_message = ? WHERE id = ?",
          [cleanErr, nextJob.id]
        );
        writeAuditLog(
          db,
          "EMAIL_FAILED",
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
async function enqueueEmail(rawInput, options = {}) {
  const input = validateEmailJobInput(rawInput);
  await hydrateFromDb();
  const db = await getDb();
  const smtpConfig = getSmtpConfig(db);
  if (!smtpConfig) {
    const actorName = input.actorName || getFromNameFallback(db);
    writeAuditLog(
      db,
      input.auditAction === "PASSWORD_RESET_REQUEST" ? "PASSWORD_RESET_SIMULATED" : "EMAIL_SIMULATED",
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
      message: "SMTP credentials not configured in settings. Email logged to system audit."
    };
  }
  const priority = options.priority ?? 0;
  const id = `mail_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
  const nowIso = (/* @__PURE__ */ new Date()).toISOString();
  db.run(
    `INSERT INTO email_queue (
      id, to_email, to_name, subject, message, priority, status,
      user_id, actor_name, audit_action, audit_details, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, 'queued', ?, ?, ?, ?, ?)`,
    [
      id,
      input.to,
      input.toName || null,
      input.subject,
      input.message,
      priority,
      input.userId,
      input.actorName || smtpConfig.fromName,
      input.auditAction,
      input.auditDetails || null,
      nowIso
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
    (nextSlotDelay + (queuePosition - 1) * rateLimitConfig.minSpacingMs) / 1e3
  );
  persistDb();
  if (options.waitForSend) {
    const deliveryPromise = new Promise((resolve, reject) => {
      pendingWaiters.set(id, { resolve, reject });
    });
    processEmailQueue().catch((err) => {
      console.error("[EmailQueue] Immediate process error:", err);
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
      message: result.message
    };
  }
  processEmailQueue().catch((err) => {
    console.error("[EmailQueue] Background process error:", err);
  });
  return {
    id,
    queued: true,
    sent: false,
    simulated: false,
    queuePosition,
    estimatedWaitSeconds,
    maxPerMinute: rateLimitConfig.maxPerMinute,
    message: queuePosition === 1 && nextSlotDelay === 0 ? "Email queued for immediate delivery." : `Email queued (#${queuePosition} in queue, paced under 25/min).`
  };
}
async function enqueueEmailBatch(rawInputs, options = {}) {
  if (!Array.isArray(rawInputs) || rawInputs.length === 0) {
    throw new Error("At least one email recipient is required");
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
      "EMAIL_SIMULATED",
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
      message: `SMTP credentials not configured in settings. Simulated ${validated.length} email(s) in system audit.`
    };
  }
  const priority = options.priority ?? 0;
  const baseTime = Date.now();
  db.run("BEGIN TRANSACTION;");
  try {
    for (let i = 0; i < validated.length; i++) {
      const item = validated[i];
      const id = `mail_${baseTime}_${i}_${Math.random().toString(36).substring(2, 7)}`;
      const createdAt = new Date(baseTime + i).toISOString();
      db.run(
        `INSERT INTO email_queue (
          id, to_email, to_name, subject, message, priority, status,
          user_id, actor_name, audit_action, audit_details, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'queued', ?, ?, ?, ?, ?)`,
        [
          id,
          item.to,
          item.toName || null,
          item.subject,
          item.message,
          priority,
          item.userId,
          item.actorName || actorName,
          item.auditAction,
          item.auditDetails || null,
          createdAt
        ]
      );
    }
    db.run("COMMIT;");
  } catch (err) {
    try {
      db.run("ROLLBACK;");
    } catch {
    }
    throw err;
  }
  const pendingRow = queryOneRow(db, "SELECT COUNT(*) as cnt FROM email_queue WHERE status = 'queued'");
  const totalPending = Number(pendingRow?.cnt || validated.length);
  const nextSlotDelay = getDelayUntilNextSlot(Date.now());
  const estimatedSeconds = Math.ceil(
    (nextSlotDelay + Math.max(0, totalPending - 1) * rateLimitConfig.minSpacingMs) / 1e3
  );
  persistDb();
  processEmailQueue().catch((err) => {
    console.error("[EmailQueue] Batch background process error:", err);
  });
  return {
    queued: validated.length,
    simulated: 0,
    simulatedMode: false,
    estimatedSeconds,
    maxPerMinute: rateLimitConfig.maxPerMinute,
    message: `Queued ${validated.length} email(s) for delivery (paced at up to ${rateLimitConfig.maxPerMinute}/min).`
  };
}
async function getEmailQueueStatus() {
  await hydrateFromDb();
  const db = await getDb();
  const now = Date.now();
  pruneSentTimestamps(now);
  const counts = queryAllRows(
    db,
    "SELECT status, COUNT(*) as cnt FROM email_queue GROUP BY status"
  );
  const map = {};
  for (const row of counts) {
    map[row.status] = Number(row.cnt || 0);
  }
  const queuedCount = map.queued || 0;
  const sendingCount = map.sending || 0;
  const sentCount = map.sent || 0;
  const failedCount = map.failed || 0;
  const nextSlotDelay = queuedCount > 0 ? getDelayUntilNextSlot(now) : 0;
  const estimatedSecondsRemaining = queuedCount > 0 ? Math.ceil((nextSlotDelay + Math.max(0, queuedCount - 1) * rateLimitConfig.minSpacingMs) / 1e3) : 0;
  return {
    maxPerMinute: rateLimitConfig.maxPerMinute,
    minSpacingMs: rateLimitConfig.minSpacingMs,
    sentLastMinute: sentTimestamps.length,
    queuedCount,
    sendingCount,
    sentCount,
    failedCount,
    estimatedSecondsRemaining
  };
}
async function cancelPendingEmails() {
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
      waiter.reject(new Error("Email cancelled before dispatch"));
    }
  }
  return pendingRows.length;
}
function startEmailQueueWorker() {
  hydrateFromDb().then(() => {
    console.log(
      `[EmailQueue] Worker active: rate-limited to max ${rateLimitConfig.maxPerMinute} emails/min (min ${rateLimitConfig.minSpacingMs}ms spacing).`
    );
    return processEmailQueue();
  }).catch((err) => {
    console.error("[EmailQueue] Failed to initialize email queue worker:", err);
  });
}

// server/nlReport.ts
import { GoogleGenAI, ThinkingLevel, Type } from "@google/genai";
var MAX_QUERY_LENGTH = 500;
var MAX_REPORT_ROWS = 1e3;
var READ_ONLY_VIOLATION_MESSAGE = "Natural-language report generation is strictly read-only and cannot create, modify, delete, or email ledger records.";
function createHttpError(statusCode, message) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}
function assertReadOnlySql(sql) {
  const stripped = sql.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/--[^\n]*/g, " ").trim();
  if (!/^SELECT\b/i.test(stripped)) {
    throw createHttpError(500, "Read-only violation: only SELECT statements are permitted in report queries.");
  }
  if (stripped.includes(";")) {
    throw createHttpError(500, "Read-only violation: stacked SQL statements are not permitted.");
  }
  if (/\b(INSERT|UPDATE|DELETE|DROP|ALTER|CREATE|REPLACE|ATTACH|DETACH|VACUUM|PRAGMA|REINDEX|BEGIN|COMMIT|ROLLBACK|SAVEPOINT|RELEASE)\b/i.test(
    stripped
  )) {
    throw createHttpError(500, "Read-only violation: mutating or administrative SQL keywords are forbidden.");
  }
}
function queryAllRows2(db, sql, params = []) {
  assertReadOnlySql(sql);
  const stmt = db.prepare(sql);
  try {
    stmt.bind(params);
    const rows = [];
    while (stmt.step()) {
      rows.push(stmt.getAsObject());
    }
    return rows;
  } finally {
    stmt.free();
  }
}
function detectMutationIntent(rawQuery) {
  const q = rawQuery.trim();
  if (!q) return null;
  if (/\b(DELETE\s+FROM|UPDATE\s+\w+\s+SET|INSERT\s+INTO|DROP\s+TABLE|ALTER\s+TABLE|TRUNCATE\s+TABLE|CREATE\s+TABLE)\b/i.test(
    q
  )) {
    return READ_ONLY_VIOLATION_MESSAGE;
  }
  const normalized = q.replace(
    /^(?:(?:please|kindly|hey|hi|hello)\s*,?\s*)*(?:(?:can|could|would|will)\s+you\s+(?:please\s+)?|(?:i\s+(?:want|need|would\s+like)\s+(?:you\s+)?to\s+)|(?:help\s+me\s+(?:to\s+)?)|(?:go\s+ahead\s+and\s+))*/i,
    ""
  ).trim();
  if (/^(?:show|list|find|get|give|display|report|summarize|summarise|calculate|compute|count|total|sum|compare|break\s+down|breakdown|group|filter|search|lookup|look\s+up|view|export|generate|pull|fetch|tell|what|which|who|how\s+many|how\s+much|are\s+there|do\s+any)\b/i.test(
    normalized
  )) {
    return null;
  }
  const imperativeWritePattern = /^(?:delete|remove|erase|purge|wipe|drop|truncate|clear|reset|update|modify|edit|change|alter|rename|set|fix|correct|adjust|insert|create|add|record|post|log|enter|apply|assign|charge|bill|debit|credit|refund|waive|transfer|pay|mark|flag|unflag|deactivate|reactivate|activate|archive|restore|import|upload|backup|send|email|notify|blast|message)\b/i;
  if (!imperativeWritePattern.test(normalized)) {
    return null;
  }
  if (/^(?:credit|debit|charge|refund|transfer|email|backup|log)\s+(?:transactions?|history|report|summary|totals?|balances?|list|addresses?|status|entries|records?|categories|category|activity|breakdown|from|for|in|by|this|last|between|over|under|above|below)\b/i.test(
    normalized
  )) {
    return null;
  }
  if (/^(?:create|make|build)\s+(?:a\s+|an\s+|me\s+a\s+)?(?:custom\s+)?(?:report|summary|list|table|export|breakdown)\b/i.test(normalized)) {
    return null;
  }
  return READ_ONLY_VIOLATION_MESSAGE;
}
function roundMoney(val) {
  const num = Number(val) || 0;
  if (Math.abs(num) < 5e-3) return 0;
  const rounded = Math.sign(num) * Math.round((Math.abs(num) + Number.EPSILON) * 100) / 100;
  return Object.is(rounded, -0) || Math.abs(rounded) < 5e-3 ? 0 : rounded;
}
function formatMoney(val) {
  const normalized = roundMoney(val);
  const abs = Math.abs(normalized).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
  return normalized < 0 ? `-$${abs}` : `$${abs}`;
}
function isValidCalendarDate(year, month, day) {
  if (year < 1900 || year > 2200 || month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const dt = new Date(Date.UTC(year, month - 1, day));
  return dt.getUTCFullYear() === year && dt.getUTCMonth() === month - 1 && dt.getUTCDate() === day;
}
function extractDateYmd(dateStr) {
  if (!dateStr || typeof dateStr !== "string") return null;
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
  const parsed = new Date(trimmed);
  if (isNaN(parsed.getTime())) return null;
  return `${parsed.getFullYear()}-${String(parsed.getMonth() + 1).padStart(2, "0")}-${String(
    parsed.getDate()
  ).padStart(2, "0")}`;
}
function validateDateBoundYmd(dateStr, label) {
  if (dateStr === void 0 || dateStr === null) return null;
  if (typeof dateStr !== "string") {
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
function formatShortDate(iso) {
  if (!iso) return "\u2014";
  const ymd = extractDateYmd(iso);
  if (!ymd) return String(iso);
  const [yStr, mStr, dStr] = ymd.split("-");
  const localNoon = new Date(parseInt(yStr, 10), parseInt(mStr, 10) - 1, parseInt(dStr, 10));
  return localNoon.toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" });
}
function getMonthKey(isoDate) {
  const ymd = extractDateYmd(isoDate);
  return ymd ? ymd.slice(0, 7) : "Unknown Month";
}
function computeSchoolLevel(graduationYear, schoolYearStartStr = "08-01", refDate = /* @__PURE__ */ new Date()) {
  if (!graduationYear) return "High School";
  const gradYearNum = typeof graduationYear === "number" ? graduationYear : parseInt(String(graduationYear).trim(), 10);
  if (isNaN(gradYearNum)) return "High School";
  const [monthStr, dayStr] = (schoolYearStartStr || "08-01").split("-");
  let startMonth = parseInt(monthStr, 10);
  let startDay = parseInt(dayStr, 10);
  if (isNaN(startMonth) || startMonth < 1 || startMonth > 12) startMonth = 8;
  if (isNaN(startDay) || startDay < 1 || startDay > 31) startDay = 1;
  const currentCalYear = refDate.getFullYear();
  const currentMonth = refDate.getMonth() + 1;
  const currentDay = refDate.getDate();
  const isAfterOrOnCutoff = currentMonth > startMonth || currentMonth === startMonth && currentDay >= startDay;
  const academicStartYear = isAfterOrOnCutoff ? currentCalYear : currentCalYear - 1;
  const seniorGradYear = academicStartYear + 1;
  return gradYearNum >= seniorGradYear + 4 ? "Middle School" : "High School";
}
function computeSeniorGradYear(schoolYearStartStr = "08-01", refDate = /* @__PURE__ */ new Date()) {
  const [monthStr, dayStr] = (schoolYearStartStr || "08-01").split("-");
  let startMonth = parseInt(monthStr, 10);
  let startDay = parseInt(dayStr, 10);
  if (isNaN(startMonth) || startMonth < 1 || startMonth > 12) startMonth = 8;
  if (isNaN(startDay) || startDay < 1 || startDay > 31) startDay = 1;
  const currentCalYear = refDate.getFullYear();
  const currentMonth = refDate.getMonth() + 1;
  const currentDay = refDate.getDate();
  const isAfterOrOnCutoff = currentMonth > startMonth || currentMonth === startMonth && currentDay >= startDay;
  const academicStartYear = isAfterOrOnCutoff ? currentCalYear : currentCalYear - 1;
  return academicStartYear + 1;
}
function parseFyStartParts(fiscalYearStartStr = "07-01") {
  const [mStr, dStr] = (fiscalYearStartStr || "07-01").split("-");
  let m = parseInt(mStr, 10);
  let d = parseInt(dStr, 10);
  if (isNaN(m) || m < 1 || m > 12) m = 7;
  if (isNaN(d) || d < 1 || d > 31) d = 1;
  return { m, d };
}
function formatFyLabel(fyStartYear, fiscalYearStartStr = "07-01") {
  const { m, d } = parseFyStartParts(fiscalYearStartStr);
  if (m === 1 && d === 1) return `FY ${fyStartYear}`;
  return `FY ${fyStartYear}-${fyStartYear + 1}`;
}
function computeFiscalYearRangeForStartYear(fyStartYear, fiscalYearStartStr = "07-01") {
  const { m, d } = parseFyStartParts(fiscalYearStartStr);
  const startDate = new Date(fyStartYear, m - 1, d);
  const endDate = new Date(fyStartYear + 1, m - 1, d);
  endDate.setDate(endDate.getDate() - 1);
  const fmt = (dt) => `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
  return {
    startYear: fyStartYear,
    start: fmt(startDate),
    end: fmt(endDate),
    label: formatFyLabel(fyStartYear, fiscalYearStartStr)
  };
}
function computeCurrentFiscalYearRange(fiscalYearStartStr = "07-01", refDate = /* @__PURE__ */ new Date()) {
  const { m, d } = parseFyStartParts(fiscalYearStartStr);
  let fyStartYear = refDate.getFullYear();
  if (refDate.getMonth() + 1 < m || refDate.getMonth() + 1 === m && refDate.getDate() < d) {
    fyStartYear--;
  }
  return computeFiscalYearRangeForStartYear(fyStartYear, fiscalYearStartStr);
}
function getEffectiveTransactionFiscalYear(tx, fiscalYearStartStr = "07-01") {
  if (tx.fiscalYear !== void 0 && tx.fiscalYear !== null && Number.isInteger(Number(tx.fiscalYear)) && Number(tx.fiscalYear) >= 1990 && Number(tx.fiscalYear) <= 2150) {
    return Number(tx.fiscalYear);
  }
  const ymd = extractDateYmd(tx.date);
  if (!ymd) return null;
  const [yStr, mStr, dStr] = ymd.split("-");
  const y = parseInt(yStr, 10);
  const mo = parseInt(mStr, 10);
  const day = parseInt(dStr, 10);
  const { m, d } = parseFyStartParts(fiscalYearStartStr);
  return mo < m || mo === m && day < d ? y - 1 : y;
}
function detectFullFiscalYearFromRange(dateFrom, dateTo, fiscalYearStartStr = "07-01") {
  if (!dateFrom || !dateTo) return null;
  const candidateYear = parseInt(dateFrom.slice(0, 4), 10);
  if (!Number.isInteger(candidateYear)) return null;
  const expected = computeFiscalYearRangeForStartYear(candidateYear, fiscalYearStartStr);
  if (expected.start === dateFrom && expected.end === dateTo) {
    return candidateYear;
  }
  return null;
}
function matchesDateOrFiscalYearRange(tx, dateFrom, dateTo, fiscalYearStartStr = "07-01") {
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
function sanitizeFilename(title) {
  const cleaned = title.replace(/[^a-zA-Z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 60);
  const now = /* @__PURE__ */ new Date();
  const dateStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(
    now.getDate()
  ).padStart(2, "0")}`;
  return `${cleaned || "Custom_Report"}_${dateStr}`;
}
async function loadLedgerSnapshot() {
  const db = await getDb();
  const settingsRows = queryAllRows2(
    db,
    `SELECT key, value FROM settings
     WHERE key IN ('fiscalYearStart', 'schoolYearStart', 'masterAccountName', 'masterAccountEnabled')`
  );
  const settingsMap = {};
  for (const r of settingsRows) {
    settingsMap[r.key] = String(r.value ?? "");
  }
  const fiscalYearStart = settingsMap.fiscalYearStart || "07-01";
  const schoolYearStart = settingsMap.schoolYearStart || "08-01";
  const masterAccountName = settingsMap.masterAccountName || "Master Account";
  const masterAccountEnabled = settingsMap.masterAccountEnabled !== "0";
  const rawUsers = queryAllRows2(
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
  const users = rawUsers.map((u) => ({
    id: String(u.id),
    name: String(u.name || ""),
    email: u.email ? String(u.email) : null,
    phoneNumber: u.phoneNumber ? String(u.phoneNumber) : null,
    isAdmin: Boolean(u.isAdmin),
    createdAt: String(u.createdAt || ""),
    lastEmailed: u.lastEmailed ? String(u.lastEmailed) : null,
    needsReview: Boolean(u.needsReview),
    reviewReason: u.reviewReason ? String(u.reviewReason) : null,
    balance: roundMoney(Number(u.balance) || 0)
  }));
  const rawStudents = queryAllRows2(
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
  const students = rawStudents.map((s) => ({
    id: String(s.id),
    userId: String(s.userId),
    name: String(s.name || ""),
    graduationYear: s.graduationYear ?? null,
    section: s.section ? String(s.section) : null,
    schoolLevel: computeSchoolLevel(s.graduationYear, schoolYearStart),
    isInactive: Boolean(s.isInactive),
    balance: roundMoney(Number(s.balance) || 0)
  }));
  const rawTransactions = queryAllRows2(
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
  const transactions = rawTransactions.map((t) => ({
    id: String(t.id),
    userId: String(t.userId),
    studentId: t.studentId ? String(t.studentId) : null,
    type: t.type === "credit" ? "credit" : "debit",
    amount: roundMoney(Number(t.amount) || 0),
    date: String(t.date || ""),
    description: String(t.description || ""),
    category: t.category ? String(t.category) : null,
    entity: t.entity ? String(t.entity) : null,
    originalTxId: t.originalTxId ? String(t.originalTxId) : null,
    createdBy: t.createdBy ? String(t.createdBy) : null,
    fiscalYear: t.fiscalYear !== null && t.fiscalYear !== void 0 && Number.isInteger(Number(t.fiscalYear)) ? Number(t.fiscalYear) : null
  }));
  const categories = queryAllRows2(db, "SELECT name, type FROM categories ORDER BY name ASC").map((c) => ({
    name: String(c.name),
    type: String(c.type)
  }));
  return {
    users,
    students,
    transactions,
    categories,
    fiscalYearStart,
    schoolYearStart,
    masterAccountName,
    masterAccountEnabled
  };
}
var STUDENT_COLUMNS = {
  studentName: { key: "studentName", label: "Student", format: "text" },
  parentName: { key: "parentName", label: "Parent / Account", format: "text" },
  email: { key: "email", label: "Email", format: "text" },
  phoneNumber: { key: "phoneNumber", label: "Phone", format: "text" },
  section: { key: "section", label: "Section", format: "text" },
  schoolLevel: { key: "schoolLevel", label: "School Level", format: "text" },
  graduationYear: { key: "graduationYear", label: "Grad Year", format: "text" },
  status: { key: "status", label: "Status", format: "text" },
  studentBalance: { key: "studentBalance", label: "Student Balance", format: "currency" },
  parentBalance: { key: "parentBalance", label: "Account Balance", format: "currency" },
  totalCredits: { key: "totalCredits", label: "Credits", format: "currency" },
  totalDebits: { key: "totalDebits", label: "Debits", format: "currency" },
  netActivity: { key: "netActivity", label: "Net Activity", format: "currency" },
  txCount: { key: "txCount", label: "Tx Count", format: "integer" },
  needsReview: { key: "needsReview", label: "Flagged", format: "boolean" },
  reviewReason: { key: "reviewReason", label: "Review Note", format: "text" },
  hasEmail: { key: "hasEmail", label: "Has Email", format: "boolean" },
  lastEmailed: { key: "lastEmailed", label: "Last Emailed", format: "date" }
};
var ACCOUNT_COLUMNS = {
  accountName: { key: "accountName", label: "Parent / Account", format: "text" },
  email: { key: "email", label: "Email", format: "text" },
  phoneNumber: { key: "phoneNumber", label: "Phone", format: "text" },
  studentNames: { key: "studentNames", label: "Student(s)", format: "text" },
  studentCount: { key: "studentCount", label: "Students", format: "integer" },
  sections: { key: "sections", label: "Section(s)", format: "text" },
  gradYears: { key: "gradYears", label: "Grad Year(s)", format: "text" },
  schoolLevels: { key: "schoolLevels", label: "Level(s)", format: "text" },
  status: { key: "status", label: "Status", format: "text" },
  balance: { key: "balance", label: "Balance", format: "currency" },
  totalCredits: { key: "totalCredits", label: "Credits", format: "currency" },
  totalDebits: { key: "totalDebits", label: "Debits", format: "currency" },
  netActivity: { key: "netActivity", label: "Net Activity", format: "currency" },
  txCount: { key: "txCount", label: "Tx Count", format: "integer" },
  needsReview: { key: "needsReview", label: "Flagged", format: "boolean" },
  reviewReason: { key: "reviewReason", label: "Review Note", format: "text" },
  hasEmail: { key: "hasEmail", label: "Has Email", format: "boolean" },
  isAdmin: { key: "isAdmin", label: "Admin", format: "boolean" },
  lastEmailed: { key: "lastEmailed", label: "Last Emailed", format: "date" }
};
var TRANSACTION_COLUMNS = {
  date: { key: "date", label: "Date", format: "date" },
  fiscalYear: { key: "fiscalYear", label: "Fiscal Year", format: "text" },
  accountName: { key: "accountName", label: "Account / Parent", format: "text" },
  studentName: { key: "studentName", label: "Student", format: "text" },
  section: { key: "section", label: "Section", format: "text" },
  schoolLevel: { key: "schoolLevel", label: "Level", format: "text" },
  graduationYear: { key: "graduationYear", label: "Grad Year", format: "text" },
  type: { key: "type", label: "Type", format: "text" },
  category: { key: "category", label: "Category", format: "text" },
  description: { key: "description", label: "Description", format: "text" },
  entity: { key: "entity", label: "Entity / Vendor", format: "text" },
  amount: { key: "amount", label: "Amount", format: "currency" },
  signedAmount: { key: "signedAmount", label: "Signed Amount", format: "currency" },
  status: { key: "status", label: "Student Status", format: "text" },
  createdBy: { key: "createdBy", label: "Recorded By", format: "text" }
};
var GROUPED_COLUMNS = {
  groupLabel: { key: "groupLabel", label: "Group", format: "text" },
  count: { key: "count", label: "Count", format: "integer" },
  totalCredits: { key: "totalCredits", label: "Total Credits", format: "currency" },
  totalDebits: { key: "totalDebits", label: "Total Debits", format: "currency" },
  netAmount: { key: "netAmount", label: "Net Total", format: "currency" },
  totalAmount: { key: "totalAmount", label: "Total Amount", format: "currency" },
  totalBalance: { key: "totalBalance", label: "Total Balance", format: "currency" },
  averageAmount: { key: "averageAmount", label: "Average", format: "currency" }
};
var VALID_OPERATORS = /* @__PURE__ */ new Set([
  "eq",
  "neq",
  "gt",
  "gte",
  "lt",
  "lte",
  "contains",
  "not_contains",
  "in",
  "is_true",
  "is_false",
  "is_empty",
  "is_not_empty"
]);
var ALLOWED_FILTER_FIELDS = {
  students: /* @__PURE__ */ new Set([
    ...Object.keys(STUDENT_COLUMNS),
    "isInactive"
  ]),
  accounts: /* @__PURE__ */ new Set([
    ...Object.keys(ACCOUNT_COLUMNS),
    "section",
    "graduationYear",
    "schoolLevel",
    "isInactive",
    "isMaster"
  ]),
  transactions: /* @__PURE__ */ new Set([
    ...Object.keys(TRANSACTION_COLUMNS),
    "month",
    "isInactive",
    "isMaster"
  ])
};
var FIELD_ALIASES = {
  students: {
    balance: "studentBalance",
    name: "studentName",
    accountName: "parentName",
    gradYear: "graduationYear",
    level: "schoolLevel",
    credits: "totalCredits",
    debits: "totalDebits",
    inactive: "isInactive",
    flagged: "needsReview",
    phone: "phoneNumber"
  },
  accounts: {
    name: "accountName",
    parentName: "accountName",
    parentBalance: "balance",
    studentBalance: "balance",
    gradYear: "graduationYear",
    level: "schoolLevel",
    credits: "totalCredits",
    debits: "totalDebits",
    inactive: "isInactive",
    flagged: "needsReview",
    phone: "phoneNumber"
  },
  transactions: {
    parentName: "accountName",
    vendor: "entity",
    gradYear: "graduationYear",
    level: "schoolLevel",
    inactive: "isInactive",
    recordedBy: "createdBy",
    memo: "description",
    fy: "fiscalYear",
    fiscal_year: "fiscalYear"
  }
};
var FIELD_LABELS = {
  studentName: "Student",
  parentName: "Parent / Account",
  accountName: "Account",
  email: "Email",
  phoneNumber: "Phone",
  section: "Section",
  sections: "Section",
  schoolLevel: "School Level",
  schoolLevels: "School Level",
  graduationYear: "Grad Year",
  gradYears: "Grad Year",
  status: "Status",
  studentBalance: "Student Balance",
  parentBalance: "Account Balance",
  balance: "Balance",
  totalCredits: "Credits",
  totalDebits: "Debits",
  netActivity: "Net Activity",
  txCount: "Tx Count",
  studentCount: "Student Count",
  studentNames: "Student(s)",
  needsReview: "Flagged",
  reviewReason: "Review Note",
  hasEmail: "Has Email",
  isAdmin: "Admin",
  isInactive: "Inactive",
  isMaster: "Master Account",
  lastEmailed: "Last Emailed",
  date: "Date",
  month: "Month",
  fiscalYear: "Fiscal Year",
  type: "Type",
  category: "Category",
  description: "Description",
  entity: "Entity / Vendor",
  amount: "Amount",
  signedAmount: "Signed Amount",
  createdBy: "Recorded By",
  groupLabel: "Group",
  count: "Count",
  netAmount: "Net Total",
  totalAmount: "Total Amount",
  totalBalance: "Total Balance",
  averageAmount: "Average"
};
var NUMERIC_FIELDS = /* @__PURE__ */ new Set([
  "studentBalance",
  "parentBalance",
  "balance",
  "totalCredits",
  "totalDebits",
  "netActivity",
  "txCount",
  "studentCount",
  "amount",
  "signedAmount",
  "graduationYear",
  "gradYears",
  "count",
  "netAmount",
  "totalAmount",
  "totalBalance",
  "averageAmount"
]);
var CURRENCY_FIELDS = /* @__PURE__ */ new Set([
  "studentBalance",
  "parentBalance",
  "balance",
  "totalCredits",
  "totalDebits",
  "netActivity",
  "amount",
  "signedAmount",
  "netAmount",
  "totalAmount",
  "totalBalance",
  "averageAmount"
]);
var BOOLEAN_FIELDS = /* @__PURE__ */ new Set(["isInactive", "needsReview", "hasEmail", "isAdmin", "isMaster"]);
var DATE_FIELDS = /* @__PURE__ */ new Set(["date", "lastEmailed"]);
function normalizeFieldName(dataset, rawField) {
  const trimmed = rawField.trim();
  const allowed = ALLOWED_FILTER_FIELDS[dataset];
  if (allowed.has(trimmed)) return trimmed;
  const aliases = FIELD_ALIASES[dataset];
  if (Object.prototype.hasOwnProperty.call(aliases, trimmed)) {
    return aliases[trimmed];
  }
  const lower = trimmed.toLowerCase();
  for (const field of allowed) {
    if (field.toLowerCase() === lower) return field;
  }
  for (const [alias, canonical] of Object.entries(aliases)) {
    if (alias.toLowerCase() === lower) return canonical;
  }
  return trimmed;
}
function parseStrictNumber(raw) {
  if (raw === void 0 || raw === null) return null;
  const cleaned = String(raw).replace(/[$,\s]/g, "").trim();
  if (!cleaned) return null;
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : null;
}
function parseStrictBoolean(raw) {
  if (raw === void 0 || raw === null) return null;
  const lower = String(raw).trim().toLowerCase();
  if (lower === "true" || lower === "1" || lower === "yes") return true;
  if (lower === "false" || lower === "0" || lower === "no") return false;
  return null;
}
function validateAndNormalizeFilters(dataset, rawFilters) {
  if (!Array.isArray(rawFilters) || rawFilters.length === 0) return [];
  const allowed = ALLOWED_FILTER_FIELDS[dataset];
  const normalized = [];
  for (const filter of rawFilters) {
    if (!filter || typeof filter.field !== "string" || !filter.field.trim()) {
      throw createHttpError(422, "Report query contained an incomplete filter without a field name.");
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
    if (op === "is_true" || op === "is_false" || op === "is_empty" || op === "is_not_empty") {
      normalized.push({ field, operator: op });
      continue;
    }
    if (BOOLEAN_FIELDS.has(field)) {
      if (op !== "eq" && op !== "neq") {
        throw createHttpError(422, `Operator "${op}" is not supported on boolean field "${field}".`);
      }
      const parsedBool = parseStrictBoolean(filter.value);
      if (parsedBool === null) {
        throw createHttpError(422, `Invalid boolean filter value "${String(filter.value ?? "")}" for "${field}".`);
      }
      normalized.push({ field, operator: op, value: String(parsedBool) });
      continue;
    }
    if (NUMERIC_FIELDS.has(field)) {
      if (op === "in") {
        const rawList = Array.isArray(filter.values) && filter.values.length > 0 ? filter.values : filter.value ? filter.value.split(",") : [];
        const parsedNums = rawList.map((v) => parseStrictNumber(v)).filter((n) => n !== null);
        if (parsedNums.length === 0) {
          throw createHttpError(422, `Filter on "${field}" requires at least one numeric value.`);
        }
        normalized.push({ field, operator: op, values: parsedNums.map(String) });
        continue;
      }
      if (op === "contains" || op === "not_contains") {
        const val = String(filter.value ?? "").trim();
        if (!val) {
          throw createHttpError(422, `Filter on "${field}" requires a non-empty value.`);
        }
        normalized.push({ field, operator: op, value: val });
        continue;
      }
      const targetNum = parseStrictNumber(filter.value);
      if (targetNum === null) {
        throw createHttpError(422, `Invalid numeric value "${String(filter.value ?? "")}" for filter on "${field}".`);
      }
      normalized.push({ field, operator: op, value: String(targetNum) });
      continue;
    }
    if (DATE_FIELDS.has(field)) {
      if (op === "eq" || op === "neq" || op === "gt" || op === "gte" || op === "lt" || op === "lte") {
        const ymd = validateDateBoundYmd(filter.value, field);
        if (!ymd) {
          throw createHttpError(422, `Date filter on "${field}" requires a valid YYYY-MM-DD value.`);
        }
        normalized.push({ field, operator: op, value: ymd });
        continue;
      }
    }
    if (op === "in") {
      const rawList = Array.isArray(filter.values) && filter.values.length > 0 ? filter.values : filter.value ? filter.value.split(",") : [];
      const cleaned = rawList.map((v) => String(v).trim()).filter(Boolean);
      if (cleaned.length === 0) {
        throw createHttpError(422, `Filter on "${field}" requires at least one value.`);
      }
      normalized.push({ field, operator: op, values: cleaned });
      continue;
    }
    const strVal = String(filter.value ?? "").trim();
    if (!strVal) {
      throw createHttpError(422, `Filter on "${field}" requires a non-empty comparison value.`);
    }
    normalized.push({ field, operator: op, value: strVal });
  }
  return normalized;
}
function matchScalarValue(rawVal, field, filter) {
  const op = filter.operator;
  if (op === "is_true") return Boolean(rawVal) === true;
  if (op === "is_false") return Boolean(rawVal) === false;
  if (op === "is_empty") return rawVal === null || rawVal === void 0 || String(rawVal).trim() === "";
  if (op === "is_not_empty") return rawVal !== null && rawVal !== void 0 && String(rawVal).trim() !== "";
  if (BOOLEAN_FIELDS.has(field)) {
    const targetBool = parseStrictBoolean(filter.value);
    if (targetBool === null) return false;
    return op === "eq" ? Boolean(rawVal) === targetBool : Boolean(rawVal) !== targetBool;
  }
  if (NUMERIC_FIELDS.has(field)) {
    if (rawVal === null || rawVal === void 0 || String(rawVal).trim() === "") {
      return false;
    }
    if (op === "contains" || op === "not_contains") {
      const strVal2 = String(rawVal).toLowerCase().trim();
      const targetStr2 = String(filter.value ?? "").toLowerCase().trim();
      return op === "contains" ? strVal2.includes(targetStr2) : !strVal2.includes(targetStr2);
    }
    const numVal = Number(rawVal);
    if (!Number.isFinite(numVal)) return false;
    if (op === "in") {
      const list = (filter.values || []).map(Number).filter(Number.isFinite);
      return list.some((n) => Math.abs(numVal - n) < 1e-4);
    }
    const targetNum = parseStrictNumber(filter.value);
    if (targetNum === null) return false;
    switch (op) {
      case "eq":
        return Math.abs(numVal - targetNum) < 1e-4;
      case "neq":
        return Math.abs(numVal - targetNum) >= 1e-4;
      case "gt":
        return numVal > targetNum;
      case "gte":
        return numVal >= targetNum;
      case "lt":
        return numVal < targetNum;
      case "lte":
        return numVal <= targetNum;
      default:
        return false;
    }
  }
  if (DATE_FIELDS.has(field) && (op === "eq" || op === "neq" || op === "gt" || op === "gte" || op === "lt" || op === "lte")) {
    const recYmd = extractDateYmd(rawVal ? String(rawVal) : "");
    const targetYmd = filter.value || "";
    if (!recYmd || !targetYmd) return false;
    switch (op) {
      case "eq":
        return recYmd === targetYmd;
      case "neq":
        return recYmd !== targetYmd;
      case "gt":
        return recYmd > targetYmd;
      case "gte":
        return recYmd >= targetYmd;
      case "lt":
        return recYmd < targetYmd;
      case "lte":
        return recYmd <= targetYmd;
      default:
        return false;
    }
  }
  const strVal = String(rawVal ?? "").toLowerCase().trim();
  const targetStr = String(filter.value ?? "").toLowerCase().trim();
  switch (op) {
    case "eq":
      return strVal === targetStr;
    case "neq":
      return strVal !== targetStr;
    case "contains":
      return strVal.includes(targetStr);
    case "not_contains":
      return !strVal.includes(targetStr);
    case "in": {
      const list = (filter.values || []).map((v) => String(v).toLowerCase().trim()).filter(Boolean);
      return list.includes(strVal);
    }
    case "gt":
      return strVal > targetStr;
    case "gte":
      return strVal >= targetStr;
    case "lt":
      return strVal < targetStr;
    case "lte":
      return strVal <= targetStr;
    default:
      return false;
  }
}
function matchesFilter(record, filter, dataset) {
  if (dataset === "accounts") {
    let childList = null;
    let elemField = filter.field;
    if (filter.field === "section" || filter.field === "sections") {
      childList = Array.isArray(record._sections) ? record._sections : [];
      elemField = "section";
    } else if (filter.field === "graduationYear" || filter.field === "gradYears") {
      childList = Array.isArray(record._gradYears) ? record._gradYears : [];
      elemField = "graduationYear";
    } else if (filter.field === "schoolLevel" || filter.field === "schoolLevels") {
      childList = Array.isArray(record._schoolLevels) ? record._schoolLevels : [];
      elemField = "schoolLevel";
    }
    if (childList !== null) {
      if (filter.operator === "is_empty") return childList.length === 0;
      if (filter.operator === "is_not_empty") return childList.length > 0;
      if (filter.operator === "neq" || filter.operator === "not_contains") {
        return childList.every((item) => matchScalarValue(item, elemField, filter));
      }
      return childList.some((item) => matchScalarValue(item, elemField, filter));
    }
  }
  return matchScalarValue(record[filter.field], filter.field, filter);
}
function formatCellValue(value, format) {
  if (value === null || value === void 0 || value === "") {
    return format === "currency" ? formatMoney(0) : format === "integer" ? 0 : "\u2014";
  }
  switch (format) {
    case "currency":
      return formatMoney(Number(value) || 0);
    case "date":
      return formatShortDate(String(value));
    case "boolean":
      return value ? "Yes" : "No";
    case "integer":
      return Math.round(Number(value) || 0);
    default:
      return String(value);
  }
}
function sortRecords(records, sortBy, sortDirection = "desc") {
  if (!sortBy || records.length <= 1) return records;
  const dir = sortDirection === "asc" ? 1 : -1;
  return [...records].sort((a, b) => {
    const av = a[sortBy];
    const bv = b[sortBy];
    if (av === bv) return 0;
    if (av === null || av === void 0 || av === "") return 1;
    if (bv === null || bv === void 0 || bv === "") return -1;
    if (DATE_FIELDS.has(sortBy)) {
      const ay = extractDateYmd(String(av)) || String(av);
      const by = extractDateYmd(String(bv)) || String(bv);
      if (ay !== by) return ay.localeCompare(by) * dir;
      return String(av).localeCompare(String(bv)) * dir;
    }
    if (NUMERIC_FIELDS.has(sortBy)) {
      return ((Number(av) || 0) - (Number(bv) || 0)) * dir;
    }
    return String(av).localeCompare(String(bv), void 0, { numeric: true, sensitivity: "base" }) * dir;
  });
}
function normalizeTxSubFilter(sub) {
  if (!sub) return void 0;
  const dateFrom = validateDateBoundYmd(sub.dateFrom, "transaction start");
  const dateTo = validateDateBoundYmd(sub.dateTo, "transaction end");
  if (dateFrom && dateTo && dateFrom > dateTo) {
    throw createHttpError(422, `Start date (${dateFrom}) cannot be after end date (${dateTo}).`);
  }
  const type = sub.type === "credit" || sub.type === "debit" ? sub.type : "all";
  const category = sub.category?.trim() || null;
  const descriptionContains = sub.descriptionContains?.trim() || null;
  const entityContains = sub.entityContains?.trim() || null;
  if (!dateFrom && !dateTo && type === "all" && !category && !descriptionContains && !entityContains) {
    return void 0;
  }
  return { dateFrom, dateTo, type, category, descriptionContains, entityContains };
}
function matchesTxSubFilter(tx, sub, fiscalYearStartStr = "07-01") {
  if (!sub) return true;
  if (sub.dateFrom || sub.dateTo) {
    if (!matchesDateOrFiscalYearRange(tx, sub.dateFrom, sub.dateTo, fiscalYearStartStr)) {
      return false;
    }
  }
  if (sub.type !== "all" && tx.type !== sub.type) return false;
  if (sub.category) {
    const cat = (tx.category || "").toLowerCase();
    if (!cat.includes(sub.category.toLowerCase())) return false;
  }
  if (sub.descriptionContains) {
    if (!tx.description.toLowerCase().includes(sub.descriptionContains.toLowerCase())) {
      return false;
    }
  }
  if (sub.entityContains) {
    if (!(tx.entity || "").toLowerCase().includes(sub.entityContains.toLowerCase())) {
      return false;
    }
  }
  return true;
}
function describeFilterPredicate(f) {
  const label = FIELD_LABELS[f.field] || f.field;
  const formatVal = (v) => {
    if (v === void 0) return "";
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
    case "is_true":
      return `${label} is Yes`;
    case "is_false":
      return `${label} is No`;
    case "is_empty":
      return `${label} is empty`;
    case "is_not_empty":
      return `${label} is not empty`;
    case "eq":
      return `${label} = ${formatVal(f.value)}`;
    case "neq":
      return `${label} != ${formatVal(f.value)}`;
    case "gt":
      return `${label} > ${formatVal(f.value)}`;
    case "gte":
      return `${label} >= ${formatVal(f.value)}`;
    case "lt":
      return `${label} < ${formatVal(f.value)}`;
    case "lte":
      return `${label} <= ${formatVal(f.value)}`;
    case "contains":
      return `${label} contains "${f.value}"`;
    case "not_contains":
      return `${label} does not contain "${f.value}"`;
    case "in":
      return `${label} in (${(f.values || []).map((v) => formatVal(v)).join(", ")})`;
    default:
      return `${label} ${f.operator} ${f.value ?? ""}`.trim();
  }
}
function buildGroundedInterpretation(ctx) {
  const parts = [];
  let subject = "";
  if (ctx.dataset === "students") {
    subject = ctx.onlyInactive ? "Inactive student ledger records" : ctx.includeInactive ? "All student ledger records (active and inactive)" : "Active student ledger records";
  } else if (ctx.dataset === "accounts") {
    const scopeText = ctx.accountScope === "master" ? `${ctx.masterAccountName} only` : ctx.accountScope === "all" ? `all accounts (including ${ctx.masterAccountName})` : "parent/family accounts";
    const statusText = ctx.accountScope === "master" ? "" : ctx.onlyInactive ? " (inactive only)" : ctx.includeInactive ? " (active and inactive)" : " (active only)";
    subject = `${scopeText.charAt(0).toUpperCase()}${scopeText.slice(1)}${statusText}`;
  } else {
    const scopeText = ctx.accountScope === "master" ? `${ctx.masterAccountName} transactions` : ctx.accountScope === "all" ? ctx.excludeMirroredMaster ? `All ledger transactions (excluding mirrored ${ctx.masterAccountName} entries)` : "All ledger transactions" : "Student ledger transactions";
    const statusText = ctx.onlyInactive ? " for inactive students/accounts only" : ctx.includeInactive ? " (including inactive)" : " (active only)";
    subject = `${scopeText}${statusText}`;
  }
  parts.push(subject);
  if (ctx.dataset === "transactions") {
    if (ctx.dateFrom && ctx.dateTo) {
      parts.push(`from ${formatShortDate(ctx.dateFrom)} through ${formatShortDate(ctx.dateTo)}`);
    } else if (ctx.dateFrom) {
      parts.push(`on or after ${formatShortDate(ctx.dateFrom)}`);
    } else if (ctx.dateTo) {
      parts.push(`on or before ${formatShortDate(ctx.dateTo)}`);
    }
  }
  if (ctx.dataset !== "transactions" && ctx.txSubFilter) {
    const subBits = [];
    if (ctx.txSubFilter.type !== "all") subBits.push(`${ctx.txSubFilter.type}s`);
    if (ctx.txSubFilter.category) subBits.push(`category matching "${ctx.txSubFilter.category}"`);
    if (ctx.txSubFilter.descriptionContains) subBits.push(`description matching "${ctx.txSubFilter.descriptionContains}"`);
    if (ctx.txSubFilter.entityContains) subBits.push(`entity matching "${ctx.txSubFilter.entityContains}"`);
    if (ctx.txSubFilter.dateFrom && ctx.txSubFilter.dateTo) {
      subBits.push(`${formatShortDate(ctx.txSubFilter.dateFrom)} \u2013 ${formatShortDate(ctx.txSubFilter.dateTo)}`);
    } else if (ctx.txSubFilter.dateFrom) {
      subBits.push(`since ${formatShortDate(ctx.txSubFilter.dateFrom)}`);
    } else if (ctx.txSubFilter.dateTo) {
      subBits.push(`through ${formatShortDate(ctx.txSubFilter.dateTo)}`);
    }
    if (subBits.length > 0) {
      parts.push(`with activity scoped to ${subBits.join(", ")}`);
    }
  }
  if (ctx.filters.length > 0) {
    parts.push(`where ${ctx.filters.map(describeFilterPredicate).join(" AND ")}`);
  }
  if (ctx.groupBy !== "none") {
    const groupLabel = FIELD_LABELS[ctx.groupBy] || ctx.groupBy;
    parts.push(`grouped by ${groupLabel}`);
  }
  const sortLabel = FIELD_LABELS[ctx.sortBy] || ctx.sortBy;
  parts.push(`sorted by ${sortLabel} (${ctx.sortDirection === "asc" ? "ascending" : "descending"})`);
  if (ctx.explicitLimit !== null) {
    parts.push(`limited to top ${ctx.explicitLimit}`);
  }
  return `${parts.join(", ")}.`;
}
function executeReportSpec(spec, snapshot) {
  if (spec.isReadOnlyViolation) {
    throw createHttpError(400, spec.rejectionReason?.trim() || READ_ONLY_VIOLATION_MESSAGE);
  }
  const dataset = spec.dataset === "accounts" || spec.dataset === "transactions" ? spec.dataset : "students";
  const groupBy = spec.groupBy || "none";
  const rawLimit = spec.limit !== void 0 && spec.limit !== null ? Number(spec.limit) : null;
  const explicitLimit = rawLimit !== null && Number.isFinite(rawLimit) && rawLimit >= 1 && rawLimit < MAX_REPORT_ROWS ? Math.floor(rawLimit) : null;
  const limit = explicitLimit !== null ? explicitLimit : MAX_REPORT_ROWS;
  const topDateFrom = validateDateBoundYmd(spec.dateFrom, "start");
  const topDateTo = validateDateBoundYmd(spec.dateTo, "end");
  if (topDateFrom && topDateTo && topDateFrom > topDateTo) {
    throw createHttpError(422, `Start date (${topDateFrom}) cannot be after end date (${topDateTo}).`);
  }
  const normalizedFilters = validateAndNormalizeFilters(dataset, spec.filters);
  const effectiveTxSubFilter = normalizeTxSubFilter(
    spec.transactionFilter || (dataset !== "transactions" && (topDateFrom || topDateTo) ? { dateFrom: topDateFrom || void 0, dateTo: topDateTo || void 0 } : void 0)
  );
  const userById = /* @__PURE__ */ new Map();
  for (const u of snapshot.users) {
    userById.set(u.id, u);
  }
  const studentById = /* @__PURE__ */ new Map();
  const studentsByUser = /* @__PURE__ */ new Map();
  const inactiveStudentIds = /* @__PURE__ */ new Set();
  const allInactiveUserIds = /* @__PURE__ */ new Set();
  for (const s of snapshot.students) {
    studentById.set(s.id, s);
    const list = studentsByUser.get(s.userId) || [];
    list.push(s);
    studentsByUser.set(s.userId, list);
    if (s.isInactive) inactiveStudentIds.add(s.id);
  }
  for (const u of snapshot.users) {
    if (u.id === "system_master_account") continue;
    const sts = studentsByUser.get(u.id) || [];
    if (sts.length > 0 && sts.every((s) => s.isInactive)) {
      allInactiveUserIds.add(u.id);
    }
  }
  const txById = /* @__PURE__ */ new Map();
  for (const t of snapshot.transactions) {
    txById.set(t.id, t);
  }
  let records = [];
  let columnRegistry = STUDENT_COLUMNS;
  let defaultColumns = [];
  let defaultSortBy = "studentName";
  let defaultSortDir = "asc";
  const accountScope = spec.accountScope || "student_ledgers";
  const onlyInactive = Boolean(spec.onlyInactive);
  const includeInactive = dataset === "transactions" ? onlyInactive ? true : spec.includeInactive !== false : onlyInactive ? true : Boolean(spec.includeInactive);
  const excludeMirroredMaster = Boolean(spec.excludeMirroredMaster);
  if (dataset === "students") {
    columnRegistry = STUDENT_COLUMNS;
    defaultColumns = ["studentName", "parentName", "section", "schoolLevel", "graduationYear", "studentBalance"];
    defaultSortBy = "studentName";
    defaultSortDir = "asc";
    const txByStudent = /* @__PURE__ */ new Map();
    for (const tx of snapshot.transactions) {
      if (tx.userId === "system_master_account") continue;
      if (!matchesTxSubFilter(tx, effectiveTxSubFilter, snapshot.fiscalYearStart)) continue;
      let targetStudentId = tx.studentId;
      if (!targetStudentId) {
        const siblings = studentsByUser.get(tx.userId) || [];
        if (siblings.length === 1) {
          targetStudentId = siblings[0].id;
        }
      }
      if (!targetStudentId) continue;
      const cur = txByStudent.get(targetStudentId) || { credits: 0, debits: 0, count: 0 };
      if (tx.type === "credit") cur.credits += tx.amount;
      else cur.debits += tx.amount;
      cur.count += 1;
      txByStudent.set(targetStudentId, cur);
    }
    for (const s of snapshot.students) {
      const parent = userById.get(s.userId);
      if (!parent || parent.id === "system_master_account") continue;
      if (onlyInactive && !s.isInactive) continue;
      if (!includeInactive && s.isInactive) continue;
      const siblings = studentsByUser.get(parent.id) || [];
      const effectiveStudentBalance = siblings.length > 1 ? s.balance : parent.balance;
      const agg = txByStudent.get(s.id) || { credits: 0, debits: 0, count: 0 };
      records.push({
        studentName: s.name,
        parentName: parent.name,
        email: parent.email || "",
        phoneNumber: parent.phoneNumber || "",
        section: s.section || "Unassigned",
        schoolLevel: s.schoolLevel,
        graduationYear: s.graduationYear !== null && String(s.graduationYear).trim() !== "" ? Number(s.graduationYear) || s.graduationYear : "",
        isInactive: s.isInactive,
        status: s.isInactive ? "Inactive" : "Active",
        studentBalance: roundMoney(effectiveStudentBalance),
        parentBalance: roundMoney(parent.balance),
        totalCredits: roundMoney(agg.credits),
        totalDebits: roundMoney(agg.debits),
        netActivity: roundMoney(agg.credits - agg.debits),
        txCount: agg.count,
        needsReview: parent.needsReview,
        reviewReason: parent.reviewReason || "",
        hasEmail: Boolean(parent.email && parent.email.trim()),
        lastEmailed: parent.lastEmailed || ""
      });
    }
  } else if (dataset === "accounts") {
    columnRegistry = ACCOUNT_COLUMNS;
    defaultColumns = ["accountName", "email", "studentNames", "gradYears", "balance"];
    defaultSortBy = "accountName";
    defaultSortDir = "asc";
    const txByUser = /* @__PURE__ */ new Map();
    for (const tx of snapshot.transactions) {
      if (!matchesTxSubFilter(tx, effectiveTxSubFilter, snapshot.fiscalYearStart)) continue;
      const cur = txByUser.get(tx.userId) || { credits: 0, debits: 0, count: 0 };
      if (tx.type === "credit") cur.credits += tx.amount;
      else cur.debits += tx.amount;
      cur.count += 1;
      txByUser.set(tx.userId, cur);
    }
    for (const u of snapshot.users) {
      const isMaster = u.id === "system_master_account";
      if (accountScope === "student_ledgers" && isMaster) continue;
      if (accountScope === "master" && !isMaster) continue;
      const sts = studentsByUser.get(u.id) || [];
      const isAllInactive = sts.length > 0 && sts.every((s) => s.isInactive);
      if (onlyInactive && !isAllInactive) continue;
      if (!includeInactive && isAllInactive) continue;
      const agg = txByUser.get(u.id) || { credits: 0, debits: 0, count: 0 };
      const uniqueSections = Array.from(new Set(sts.map((s) => s.section).filter((v) => Boolean(v))));
      const uniqueGradYears = Array.from(
        new Set(
          sts.map((s) => s.graduationYear !== null && String(s.graduationYear).trim() !== "" ? Number(s.graduationYear) : NaN).filter((n) => Number.isFinite(n))
        )
      ).sort((a, b) => a - b);
      const uniqueLevels = Array.from(new Set(sts.map((s) => s.schoolLevel).filter(Boolean)));
      records.push({
        accountName: isMaster ? snapshot.masterAccountName : u.name,
        email: u.email || "",
        phoneNumber: u.phoneNumber || "",
        studentNames: sts.map((s) => s.name).join(", "),
        studentCount: sts.length,
        sections: uniqueSections.join(", "),
        section: uniqueSections.join(", ") || "Unassigned",
        gradYears: uniqueGradYears.join(", "),
        graduationYear: uniqueGradYears[0] !== void 0 ? uniqueGradYears[0] : "",
        schoolLevels: uniqueLevels.join(", "),
        schoolLevel: uniqueLevels.join(", "),
        _sections: uniqueSections,
        _gradYears: uniqueGradYears,
        _schoolLevels: uniqueLevels,
        isInactive: isAllInactive,
        status: isMaster ? "Master Account" : isAllInactive ? "Inactive" : sts.length === 0 ? "Personnel / No Students" : "Active",
        balance: roundMoney(u.balance),
        totalCredits: roundMoney(agg.credits),
        totalDebits: roundMoney(agg.debits),
        netActivity: roundMoney(agg.credits - agg.debits),
        txCount: agg.count,
        needsReview: u.needsReview,
        reviewReason: u.reviewReason || "",
        hasEmail: Boolean(u.email && u.email.trim()),
        isAdmin: u.isAdmin,
        isMaster,
        lastEmailed: u.lastEmailed || ""
      });
    }
  } else {
    columnRegistry = TRANSACTION_COLUMNS;
    defaultColumns = ["date", "accountName", "studentName", "type", "category", "description", "amount"];
    defaultSortBy = "date";
    defaultSortDir = "desc";
    for (const tx of snapshot.transactions) {
      const isMaster = tx.userId === "system_master_account";
      if (accountScope === "student_ledgers" && isMaster) continue;
      if (accountScope === "master" && !isMaster) continue;
      if (accountScope === "all" && excludeMirroredMaster && isMaster && tx.originalTxId) continue;
      if (topDateFrom || topDateTo) {
        if (!matchesDateOrFiscalYearRange(tx, topDateFrom, topDateTo, snapshot.fiscalYearStart)) {
          continue;
        }
      }
      let isFromInactive = false;
      let resolvedStudent = tx.studentId ? studentById.get(tx.studentId) : void 0;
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
      const signed = tx.type === "credit" ? tx.amount : -tx.amount;
      const effectiveFy = getEffectiveTransactionFiscalYear(tx, snapshot.fiscalYearStart);
      records.push({
        date: tx.date,
        month: getMonthKey(tx.date),
        fiscalYear: effectiveFy !== null ? formatFyLabel(effectiveFy, snapshot.fiscalYearStart) : "",
        accountName: isMaster ? snapshot.masterAccountName : parent?.name || "Unknown Account",
        studentName: resolvedStudent?.name || (isMaster ? tx.entity || "Master Account" : "Account-Level"),
        section: resolvedStudent?.section || "Unassigned",
        schoolLevel: resolvedStudent?.schoolLevel || "",
        graduationYear: resolvedStudent && resolvedStudent.graduationYear !== null && String(resolvedStudent.graduationYear).trim() !== "" ? Number(resolvedStudent.graduationYear) || resolvedStudent.graduationYear : "",
        type: tx.type,
        category: tx.category || "Uncategorized",
        description: tx.description,
        entity: tx.entity || "",
        amount: roundMoney(tx.amount),
        signedAmount: roundMoney(signed),
        isInactive: isFromInactive,
        status: isFromInactive ? "Inactive" : "Active",
        isMaster,
        createdBy: tx.createdBy || ""
      });
    }
  }
  if (normalizedFilters.length > 0) {
    records = records.filter((rec) => normalizedFilters.every((f) => matchesFilter(rec, f, dataset)));
  }
  const safeTitle = (spec.title || "Custom Report").trim().slice(0, 100) || "Custom Report";
  if (groupBy !== "none") {
    const groupLabelTitleMap = {
      category: "Category",
      section: "Section",
      schoolLevel: "School Level",
      graduationYear: "Graduation Year",
      type: "Transaction Type",
      month: "Month",
      fiscalYear: "Fiscal Year",
      entity: "Entity / Vendor",
      accountName: "Parent / Account",
      studentName: "Student",
      status: "Status"
    };
    const groups = /* @__PURE__ */ new Map();
    for (const rec of records) {
      let rawKey;
      if (groupBy === "month") {
        rawKey = rec.month || (rec.date ? getMonthKey(rec.date) : "Unknown");
      } else if (groupBy === "accountName") {
        rawKey = rec.accountName || rec.parentName || "Unknown";
      } else if (dataset === "accounts" && groupBy === "graduationYear") {
        rawKey = rec.gradYears || "Unspecified";
      } else {
        rawKey = rec[groupBy];
      }
      const keyStr = rawKey === null || rawKey === void 0 || String(rawKey).trim() === "" ? "Unspecified" : String(rawKey);
      const g = groups.get(keyStr) || {
        groupLabel: keyStr,
        count: 0,
        totalCredits: 0,
        totalDebits: 0,
        netAmount: 0,
        totalAmount: 0,
        totalBalance: 0
      };
      g.count += 1;
      if (dataset === "transactions") {
        const amt = Number(rec.amount) || 0;
        if (rec.type === "credit") g.totalCredits += amt;
        else g.totalDebits += amt;
        g.netAmount = g.totalCredits - g.totalDebits;
        g.totalAmount += amt;
      } else {
        const bal = Number(dataset === "students" ? rec.studentBalance : rec.balance) || 0;
        g.totalBalance += bal;
        g.totalCredits += Number(rec.totalCredits) || 0;
        g.totalDebits += Number(rec.totalDebits) || 0;
        g.netAmount = g.totalCredits - g.totalDebits;
        g.totalAmount += bal;
      }
      groups.set(keyStr, g);
    }
    let groupedRows = Array.from(groups.values()).map((g) => ({
      groupLabel: g.groupLabel,
      count: g.count,
      totalCredits: roundMoney(g.totalCredits),
      totalDebits: roundMoney(g.totalDebits),
      netAmount: roundMoney(g.netAmount),
      totalAmount: roundMoney(g.totalAmount),
      totalBalance: roundMoney(g.totalBalance),
      averageAmount: roundMoney(g.totalAmount / Math.max(1, g.count))
    }));
    const sortKey = spec.sortBy && Object.prototype.hasOwnProperty.call(GROUPED_COLUMNS, spec.sortBy) ? spec.sortBy : dataset === "transactions" ? "totalAmount" : "totalBalance";
    const sortDir2 = spec.sortDirection === "asc" ? "asc" : "desc";
    groupedRows = sortRecords(groupedRows, sortKey, sortDir2);
    const totalMatchedRows2 = groupedRows.length;
    const sliced2 = groupedRows.slice(0, limit);
    const isTruncated2 = sliced2.length < totalMatchedRows2;
    const requestedCols2 = (spec.columns || []).filter(
      (c) => Object.prototype.hasOwnProperty.call(GROUPED_COLUMNS, c)
    );
    const activeCols2 = requestedCols2.length > 0 ? requestedCols2.includes("groupLabel") ? requestedCols2 : ["groupLabel", ...requestedCols2] : dataset === "transactions" ? ["groupLabel", "count", "totalCredits", "totalDebits", "netAmount"] : ["groupLabel", "count", "totalBalance", "averageAmount"];
    const headers2 = activeCols2.map(
      (c) => c === "groupLabel" ? groupLabelTitleMap[groupBy] || "Group" : GROUPED_COLUMNS[c].label
    );
    const rows2 = sliced2.map(
      (row) => activeCols2.map((c) => formatCellValue(row[c], GROUPED_COLUMNS[c].format))
    );
    const sumCredits = roundMoney(sliced2.reduce((s, r) => s + r.totalCredits, 0));
    const sumDebits = roundMoney(sliced2.reduce((s, r) => s + r.totalDebits, 0));
    const sumBalance = roundMoney(sliced2.reduce((s, r) => s + r.totalBalance, 0));
    const sumCount = sliced2.reduce((s, r) => s + r.count, 0);
    const summary2 = dataset === "transactions" ? [
      { label: isTruncated2 ? "Groups Shown" : "Groups", value: isTruncated2 ? `${sliced2.length} of ${totalMatchedRows2}` : String(totalMatchedRows2) },
      { label: "Transactions", value: String(sumCount) },
      { label: "Total Credits", value: formatMoney(sumCredits) },
      { label: "Total Debits", value: formatMoney(sumDebits) },
      { label: "Net Total", value: formatMoney(sumCredits - sumDebits) }
    ] : [
      { label: isTruncated2 ? "Groups Shown" : "Groups", value: isTruncated2 ? `${sliced2.length} of ${totalMatchedRows2}` : String(totalMatchedRows2) },
      { label: dataset === "students" ? "Matching Students" : "Matching Accounts", value: String(sumCount) },
      { label: "Combined Balance", value: formatMoney(sumBalance) }
    ];
    if (dataset !== "transactions" && effectiveTxSubFilter) {
      summary2.push({ label: "Period Credits", value: formatMoney(sumCredits) });
      summary2.push({ label: "Period Debits", value: formatMoney(sumDebits) });
    }
    const groundedInterpretation2 = buildGroundedInterpretation({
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
      sortDirection: sortDir2,
      explicitLimit
    });
    return {
      title: safeTitle,
      interpretation: groundedInterpretation2,
      filename: sanitizeFilename(safeTitle),
      dataset,
      headers: headers2,
      rows: rows2,
      summary: summary2,
      totalMatchedRows: totalMatchedRows2,
      displayedRows: rows2.length,
      generatedAt: (/* @__PURE__ */ new Date()).toISOString()
    };
  }
  const normalizedSortCandidate = spec.sortBy ? normalizeFieldName(dataset, spec.sortBy) : void 0;
  const validSortBy = normalizedSortCandidate && Object.prototype.hasOwnProperty.call(columnRegistry, normalizedSortCandidate) ? normalizedSortCandidate : defaultSortBy;
  const sortDir = spec.sortDirection || defaultSortDir;
  const sorted = sortRecords(records, validSortBy, sortDir);
  const totalMatchedRows = sorted.length;
  const sliced = sorted.slice(0, limit);
  const isTruncated = sliced.length < totalMatchedRows;
  const requestedCols = (spec.columns || []).map((c) => normalizeFieldName(dataset, c)).filter((c) => Object.prototype.hasOwnProperty.call(columnRegistry, c));
  const uniqueRequestedCols = Array.from(new Set(requestedCols));
  const activeCols = uniqueRequestedCols.length > 0 ? uniqueRequestedCols : defaultColumns;
  const headers = activeCols.map((c) => columnRegistry[c].label);
  const rows = sliced.map(
    (rec) => activeCols.map((c) => formatCellValue(rec[c], columnRegistry[c].format))
  );
  let summary = [];
  if (dataset === "transactions") {
    const credits = roundMoney(sliced.filter((r) => r.type === "credit").reduce((s, r) => s + (Number(r.amount) || 0), 0));
    const debits = roundMoney(sliced.filter((r) => r.type === "debit").reduce((s, r) => s + (Number(r.amount) || 0), 0));
    summary = [
      {
        label: isTruncated ? "Transactions Shown" : "Matching Transactions",
        value: isTruncated ? `${sliced.length} of ${totalMatchedRows}` : String(totalMatchedRows)
      },
      { label: "Total Credits", value: formatMoney(credits) },
      { label: "Total Debits", value: formatMoney(debits) },
      { label: "Net Total", value: formatMoney(credits - debits) }
    ];
  } else if (dataset === "students") {
    const combinedBal = roundMoney(sliced.reduce((s, r) => s + (Number(r.studentBalance) || 0), 0));
    const totalOwed = roundMoney(
      sliced.filter((r) => Number(r.studentBalance) < 0).reduce((s, r) => s + Math.abs(Number(r.studentBalance)), 0)
    );
    summary = [
      {
        label: isTruncated ? "Students Shown" : "Matching Students",
        value: isTruncated ? `${sliced.length} of ${totalMatchedRows}` : String(totalMatchedRows)
      },
      { label: "Combined Balance", value: formatMoney(combinedBal) },
      { label: "Total Owed (Negative)", value: formatMoney(totalOwed) }
    ];
    if (effectiveTxSubFilter) {
      const periodCredits = roundMoney(sliced.reduce((s, r) => s + (Number(r.totalCredits) || 0), 0));
      const periodDebits = roundMoney(sliced.reduce((s, r) => s + (Number(r.totalDebits) || 0), 0));
      summary.push({ label: "Period Credits", value: formatMoney(periodCredits) });
      summary.push({ label: "Period Debits", value: formatMoney(periodDebits) });
    }
  } else {
    const combinedBal = roundMoney(sliced.reduce((s, r) => s + (Number(r.balance) || 0), 0));
    const totalOwed = roundMoney(
      sliced.filter((r) => Number(r.balance) < 0).reduce((s, r) => s + Math.abs(Number(r.balance)), 0)
    );
    summary = [
      {
        label: isTruncated ? "Accounts Shown" : "Matching Accounts",
        value: isTruncated ? `${sliced.length} of ${totalMatchedRows}` : String(totalMatchedRows)
      },
      { label: "Combined Balance", value: formatMoney(combinedBal) },
      { label: "Total Owed (Negative)", value: formatMoney(totalOwed) }
    ];
    if (effectiveTxSubFilter) {
      const periodCredits = roundMoney(sliced.reduce((s, r) => s + (Number(r.totalCredits) || 0), 0));
      const periodDebits = roundMoney(sliced.reduce((s, r) => s + (Number(r.totalDebits) || 0), 0));
      summary.push({ label: "Period Credits", value: formatMoney(periodCredits) });
      summary.push({ label: "Period Debits", value: formatMoney(periodDebits) });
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
    groupBy: "none",
    sortBy: validSortBy,
    sortDirection: sortDir,
    explicitLimit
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
    generatedAt: (/* @__PURE__ */ new Date()).toISOString()
  };
}
function isNaturalLanguageReportingAvailable() {
  const key = (process.env.GEMINI_API_KEY || "").trim();
  if (!key) return false;
  if (key === "MY_GEMINI_API_KEY" || /^your[_-]?.*api[_-]?key$/i.test(key)) return false;
  return true;
}
function createGeminiClient() {
  if (!isNaturalLanguageReportingAvailable()) {
    throw createHttpError(
      503,
      "Natural-language reporting is unavailable because GEMINI_API_KEY is not configured in the server environment."
    );
  }
  const apiKey = process.env.GEMINI_API_KEY.trim();
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      timeout: 12e3,
      headers: {
        "User-Agent": "aistudio-build"
      }
    }
  });
}
var REPORT_SPEC_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    isReadOnlyViolation: {
      type: Type.BOOLEAN,
      description: "Set true ONLY if the user asks to create, add, edit, update, modify, charge, refund, delete, flag, deactivate, restore, import, or send emails/messages instead of running a read-only report."
    },
    rejectionReason: {
      type: Type.STRING,
      description: "When isReadOnlyViolation is true, a short plain-language message explaining that report queries are strictly read-only."
    },
    title: {
      type: Type.STRING,
      description: "Concise, official report title (3 to 8 words)."
    },
    dataset: {
      type: Type.STRING,
      enum: ["students", "accounts", "transactions"],
      description: 'Use "students" for student-level lists/rosters/balances, "accounts" for parent/family account lists, or "transactions" for itemized payments, charges, expenses, or cash flow.'
    },
    accountScope: {
      type: Type.STRING,
      enum: ["student_ledgers", "master", "all"],
      description: 'Default "student_ledgers". Use "master" only when asking about the Master Account / organization expenses/deposits. Use "all" when explicitly asking for both.'
    },
    includeInactive: {
      type: Type.BOOLEAN,
      description: "Whether to include inactive students/accounts. Default false for students/accounts unless user asks for inactive/all/former students. Default true for historical transactions unless user says active only."
    },
    onlyInactive: {
      type: Type.BOOLEAN,
      description: "Set true ONLY if the user specifically asks for inactive students or inactive accounts."
    },
    excludeMirroredMaster: {
      type: Type.BOOLEAN,
      description: 'When accountScope is "all", set true to avoid double-counting mirrored student credits.'
    },
    dateFrom: {
      type: Type.STRING,
      description: "Optional inclusive start date in YYYY-MM-DD format."
    },
    dateTo: {
      type: Type.STRING,
      description: "Optional inclusive end date in YYYY-MM-DD format."
    },
    transactionFilter: {
      type: Type.OBJECT,
      description: 'Optional sub-filter used when dataset is "students" or "accounts" to restrict totalCredits, totalDebits, netActivity, and txCount to a specific date range, transaction type, category, or description.',
      properties: {
        dateFrom: { type: Type.STRING },
        dateTo: { type: Type.STRING },
        type: { type: Type.STRING, enum: ["credit", "debit", "all"] },
        category: { type: Type.STRING },
        descriptionContains: { type: Type.STRING },
        entityContains: { type: Type.STRING }
      }
    },
    filters: {
      type: Type.ARRAY,
      description: "List of filter predicates combined with logical AND. Return [] ONLY when no filtering condition was requested. For ANY condition in the user request (balance sign, section, grad year, type, category, amount, flagged, missing email, etc.), you MUST include the exact filter object(s) here.",
      items: {
        type: Type.OBJECT,
        properties: {
          field: {
            type: Type.STRING,
            description: "Exact allowed field name from the selected dataset schema."
          },
          operator: {
            type: Type.STRING,
            enum: [
              "eq",
              "neq",
              "gt",
              "gte",
              "lt",
              "lte",
              "contains",
              "not_contains",
              "in",
              "is_true",
              "is_false",
              "is_empty",
              "is_not_empty"
            ]
          },
          value: {
            type: Type.STRING,
            description: 'Comparison value as a string (numbers like "0", "-50", or "2026", booleans like "true").'
          },
          values: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: 'List of values when operator is "in".'
          }
        },
        required: ["field", "operator"]
      }
    },
    groupBy: {
      type: Type.STRING,
      enum: [
        "none",
        "category",
        "section",
        "schoolLevel",
        "graduationYear",
        "type",
        "month",
        "fiscalYear",
        "entity",
        "accountName",
        "studentName",
        "status"
      ],
      description: 'Use "none" for itemized row-by-row reports. Use a grouping dimension when the user asks for totals/breakdown/summary "by category", "by section", "by grad year", "by month", "by fiscal year", "by vendor", etc.'
    },
    columns: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: "Ordered list of allowed column keys to display in the report table."
    },
    sortBy: {
      type: Type.STRING,
      description: "Allowed column key to sort results by."
    },
    sortDirection: {
      type: Type.STRING,
      enum: ["asc", "desc"]
    },
    limit: {
      type: Type.INTEGER,
      description: 'Optional row limit (e.g., 10 for "top 10"). Omit or leave unset for all matching rows.'
    }
  },
  required: ["title", "dataset", "filters"]
};
function extractErrorDetails(err) {
  let status = Number(err?.status || err?.statusCode || err?.code || 0);
  let rawMsg = String(err?.message || "Failed to interpret report query");
  let codeText = "";
  if (rawMsg.trim().startsWith("{")) {
    try {
      const parsed = JSON.parse(rawMsg);
      const inner = parsed?.error || parsed;
      if (typeof inner?.code === "number" && !status) {
        status = inner.code;
      }
      if (typeof inner?.status === "string") {
        codeText = inner.status;
      }
      if (typeof inner?.message === "string" && inner.message.trim()) {
        rawMsg = inner.message.trim();
      }
    } catch {
    }
  }
  return { status, message: rawMsg, codeText };
}
function isTransientServiceError(err) {
  const { status, message, codeText } = extractErrorDetails(err);
  const name = String(err?.name || "");
  return status === 408 || status === 500 || status === 502 || status === 503 || status === 504 || name === "AbortError" || name === "TimeoutError" || /UNAVAILABLE|DEADLINE_EXCEEDED|high demand|overloaded|temporarily unavailable|timed out|timeout|aborted/i.test(
    `${codeText} ${message}`
  );
}
async function callGeminiWithRetry(fn, maxAttempts = 2) {
  let lastErr;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (!isTransientServiceError(err) || attempt === maxAttempts) {
        throw err;
      }
      await new Promise((resolve) => setTimeout(resolve, 400 * attempt));
    }
  }
  throw lastErr;
}
function normalizeGeminiError(err) {
  const { status, message, codeText } = extractErrorDetails(err);
  const name = String(err?.name || "");
  const combined = `${name} ${codeText} ${message}`;
  if (status === 403 || /PERMISSION_DENIED|API_KEY_INVALID|API key not valid/i.test(combined)) {
    return {
      statusCode: 403,
      message: "Gemini API authorization failed. Please verify the server GEMINI_API_KEY environment variable."
    };
  }
  if (status === 429 || /RESOURCE_EXHAUSTED|quota/i.test(combined)) {
    return {
      statusCode: 429,
      message: "Gemini API quota limit reached. Please wait a moment and try again."
    };
  }
  if (status === 408 || status === 503 || status === 504 || /UNAVAILABLE|DEADLINE_EXCEEDED|AbortError|TimeoutError|high demand|overloaded|timed out|timeout|aborted/i.test(
    combined
  )) {
    return {
      statusCode: 503,
      message: "The AI report service is temporarily busy. Please try again in a few seconds."
    };
  }
  if (status === 404 || /NOT_FOUND/i.test(combined)) {
    return {
      statusCode: 502,
      message: "The configured AI model was unavailable. Please try again shortly."
    };
  }
  return {
    statusCode: status >= 400 && status < 600 ? status : 500,
    message
  };
}
async function generateNaturalLanguageReport(rawQuery) {
  if (typeof rawQuery !== "string") {
    throw createHttpError(400, "Query must be a string.");
  }
  const query = rawQuery.trim();
  if (!query) {
    throw createHttpError(400, "Please enter a report question or description.");
  }
  if (query.length > MAX_QUERY_LENGTH) {
    throw createHttpError(400, `Query must be ${MAX_QUERY_LENGTH} characters or fewer.`);
  }
  const mutationRejection = detectMutationIntent(query);
  if (mutationRejection) {
    throw createHttpError(400, mutationRejection);
  }
  const snapshot = await loadLedgerSnapshot();
  const ai = createGeminiClient();
  const today = /* @__PURE__ */ new Date();
  const todayIso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
  const fy = computeCurrentFiscalYearRange(snapshot.fiscalYearStart, today);
  const prevFy = computeFiscalYearRangeForStartYear(fy.startYear - 1, snapshot.fiscalYearStart);
  const nextFy = computeFiscalYearRangeForStartYear(fy.startYear + 1, snapshot.fiscalYearStart);
  const seniorGradYear = computeSeniorGradYear(snapshot.schoolYearStart, today);
  const distinctSections = Array.from(
    new Set(snapshot.students.map((s) => s.section).filter(Boolean))
  ).slice(0, 40);
  const distinctGradYears = Array.from(
    new Set(snapshot.students.map((s) => s.graduationYear).filter(Boolean).map(String))
  ).sort().slice(0, 20);
  const creditCategories = snapshot.categories.filter((c) => c.type === "credit").map((c) => c.name);
  const debitCategories = snapshot.categories.filter((c) => c.type === "debit").map((c) => c.name);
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
- Available Credit Categories: ${creditCategories.join(", ") || "Fees, Fundraiser, Donation, Write-Off"}
- Available Debit Categories: ${debitCategories.join(", ") || "Uniform & Gear, Travel & Transport, Equipment, Competitions"}
- Known Student Sections: ${distinctSections.join(", ") || "None yet"}
- Known Graduation Years: ${distinctGradYears.join(", ") || String(seniorGradYear)}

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
  let spec;
  try {
    const requestPlan = (model, useLowThinking, attempts = 1) => callGeminiWithRetry(
      () => ai.models.generateContent({
        model,
        contents: `Generate a read-only report specification for this request: "${query}"`,
        config: {
          systemInstruction,
          responseMimeType: "application/json",
          responseSchema: REPORT_SPEC_RESPONSE_SCHEMA,
          abortSignal: AbortSignal.timeout(12e3),
          ...useLowThinking ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } } : {}
        }
      }),
      attempts
    );
    let response;
    try {
      response = await requestPlan("gemini-4-hydrogen", true, 1);
    } catch (primaryErr) {
      if (isTransientServiceError(primaryErr)) {
        response = await requestPlan("gemini-3.1-flash-lite", false, 2);
      } else {
        throw primaryErr;
      }
    }
    const rawText = (response.text ?? "").trim();
    if (!rawText) {
      throw new Error("Empty response received from AI report planner.");
    }
    spec = JSON.parse(rawText);
  } catch (err) {
    const normalized = normalizeGeminiError(err);
    throw createHttpError(normalized.statusCode, normalized.message);
  }
  return executeReportSpec(spec, snapshot);
}

// server/api.ts
var router = Router();
getDb().catch((err) => console.error("Failed to initialize SQLite database on startup:", err));
startBackupScheduler();
startEmailQueueWorker();
var RECEIPTS_DIR = path3.resolve(process.cwd(), "uploads/receipts");
var LOGOS_DIR = path3.resolve(process.cwd(), "uploads/logos");
var BACKUPS_DIR3 = path3.resolve(process.cwd(), "backups");
for (const dir of [RECEIPTS_DIR, LOGOS_DIR, BACKUPS_DIR3]) {
  if (!fs3.existsSync(dir)) {
    fs3.mkdirSync(dir, { recursive: true });
  }
}
var storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, RECEIPTS_DIR);
  },
  filename: (_req, file, cb) => {
    const safeExt = path3.extname(file.originalname).toLowerCase();
    const uniqueSuffix = `${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
    cb(null, `receipt_${uniqueSuffix}${safeExt}`);
  }
});
var upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 },
  // 5 MB max
  fileFilter: (_req, file, cb) => {
    const allowed = [".jpg", ".jpeg", ".png", ".webp", ".pdf"];
    const ext = path3.extname(file.originalname).toLowerCase();
    if (allowed.includes(ext)) {
      cb(null, true);
    } else {
      cb(new Error("Only JPG, PNG, WEBP, or PDF files are accepted"));
    }
  }
});
var logoStorage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, LOGOS_DIR);
  },
  filename: (_req, file, cb) => {
    const safeExt = path3.extname(file.originalname).toLowerCase();
    const uniqueSuffix = `${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    cb(null, `logo_${uniqueSuffix}${safeExt}`);
  }
});
var uploadLogo = multer({
  storage: logoStorage,
  limits: { fileSize: 3 * 1024 * 1024 },
  // 3 MB max
  fileFilter: (_req, file, cb) => {
    const allowed = [".jpg", ".jpeg", ".png", ".webp", ".svg", ".ico"];
    const ext = path3.extname(file.originalname).toLowerCase();
    if (allowed.includes(ext)) {
      cb(null, true);
    } else {
      cb(new Error("Only PNG, JPG, SVG, WEBP, or ICO images are allowed"));
    }
  }
});
var uploadBackup = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024 },
  // 50 MB max
  fileFilter: (_req, file, cb) => {
    const ext = path3.extname(file.originalname).toLowerCase();
    if (ext === ".sqlite" || ext === ".db" || ext === ".sqlite3") {
      cb(null, true);
    } else {
      cb(new Error("Only .sqlite, .db, or .sqlite3 files are allowed for database restore"));
    }
  }
});
function queryAll(db, sql, params = []) {
  const stmt = db.prepare(sql);
  stmt.bind(params);
  const rows = [];
  while (stmt.step()) {
    rows.push(stmt.getAsObject());
  }
  stmt.free();
  return rows;
}
function queryOne(db, sql, params = []) {
  const rows = queryAll(db, sql, params);
  return rows.length > 0 ? rows[0] : null;
}
function addAuditLog2(db, action, actorName, actorId, details) {
  const id = `audit_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
  db.run(
    "INSERT INTO audit_logs (id, action, actor_name, actor_id, details, timestamp) VALUES (?, ?, ?, ?, ?, ?)",
    [id, action, actorName, actorId, details, (/* @__PURE__ */ new Date()).toISOString()]
  );
}
function computeStudentSchoolLevel(graduationYear, refDate, schoolYearStartStr = "08-01") {
  if (!graduationYear) return "High School";
  const gradYearNum = typeof graduationYear === "number" ? graduationYear : parseInt(String(graduationYear).trim(), 10);
  if (isNaN(gradYearNum)) return "High School";
  let date;
  if (!refDate) {
    date = /* @__PURE__ */ new Date();
  } else if (typeof refDate === "string") {
    const parts = refDate.split("-");
    if (parts.length >= 3) {
      date = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
    } else {
      date = new Date(refDate);
    }
  } else {
    date = refDate;
  }
  let [monthStr, dayStr] = (schoolYearStartStr || "08-01").split("-");
  let startMonth = parseInt(monthStr, 10);
  let startDay = parseInt(dayStr, 10);
  if (isNaN(startMonth) || startMonth < 1 || startMonth > 12) startMonth = 8;
  if (isNaN(startDay) || startDay < 1 || startDay > 31) startDay = 1;
  const currentCalYear = date.getFullYear();
  const currentMonth = date.getMonth() + 1;
  const currentDay = date.getDate();
  const isAfterOrOnCutoff = currentMonth > startMonth || currentMonth === startMonth && currentDay >= startDay;
  const academicStartYear = isAfterOrOnCutoff ? currentCalYear : currentCalYear - 1;
  const seniorGradYear = academicStartYear + 1;
  return gradYearNum >= seniorGradYear + 4 ? "Middle School" : "High School";
}
router.post("/auth/login", async (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password || !email.trim()) {
      return res.status(400).json({ status: "error", message: "Email and password required" });
    }
    const db = await getDb();
    const user = queryOne(db, "SELECT * FROM users WHERE email IS NOT NULL AND LOWER(email) = LOWER(?)", [email.trim()]);
    if (!user || !user.password_hash || user.password_hash.startsWith("LOCKED_")) {
      return res.status(401).json({ status: "error", message: "Invalid email or password" });
    }
    const isValid = bcrypt2.compareSync(password, user.password_hash);
    if (!isValid) {
      return res.status(401).json({ status: "error", message: "Invalid email or password" });
    }
    const { password_hash, ...safeUser } = user;
    addAuditLog2(db, "USER_LOGIN", safeUser.name, safeUser.id, `User logged in from IP ${req.ip || "unknown"}`);
    persistDb();
    return res.json({
      status: "success",
      user: {
        ...safeUser,
        isAdmin: !!safeUser.is_admin,
        requiresPasswordChange: !!safeUser.requires_password_change
      }
    });
  } catch (err) {
    return res.status(500).json({ status: "error", message: err.message });
  }
});
router.post("/auth/change-password", async (req, res) => {
  try {
    const { userId, newPassword } = req.body;
    if (!userId || !newPassword || newPassword.trim().length < 6) {
      return res.status(400).json({ status: "error", message: "Password must be at least 6 characters" });
    }
    const db = await getDb();
    const salt = bcrypt2.genSaltSync(10);
    const hash = bcrypt2.hashSync(newPassword.trim(), salt);
    db.run(
      "UPDATE users SET password_hash = ?, requires_password_change = 0 WHERE id = ?",
      [hash, userId]
    );
    addAuditLog2(db, "PASSWORD_CHANGE", "User", userId, "Password updated");
    persistDb();
    return res.json({ status: "success", message: "Password updated successfully" });
  } catch (err) {
    return res.status(500).json({ status: "error", message: err.message });
  }
});
router.post("/auth/forgot-password", async (req, res) => {
  try {
    const { email } = req.body;
    if (!email || !email.trim()) {
      return res.status(400).json({ status: "error", message: "Email address is required" });
    }
    const cleanEmail = email.trim().toLowerCase();
    const db = await getDb();
    const user = queryOne(db, "SELECT * FROM users WHERE email IS NOT NULL AND LOWER(email) = ?", [cleanEmail]);
    if (!user) {
      return res.status(404).json({ status: "error", message: "No registered account found with that email address" });
    }
    const resetCode = Math.floor(1e5 + Math.random() * 9e5).toString();
    const resetId = `pr_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const now = /* @__PURE__ */ new Date();
    const expiresAt = new Date(now.getTime() + 15 * 60 * 1e3).toISOString();
    db.run("UPDATE password_resets SET used = 1 WHERE user_id = ? AND used = 0", [user.id]);
    db.run(
      `INSERT INTO password_resets (id, user_id, email, token, expires_at, used, created_at)
       VALUES (?, ?, ?, ?, ?, 0, ?)`,
      [resetId, user.id, user.email, resetCode, expiresAt, now.toISOString()]
    );
    const settings = queryAll(db, "SELECT key, value FROM settings");
    const configMap = {};
    settings.forEach((s) => {
      configMap[s.key] = s.value;
    });
    const orgTitle = configMap.title || "LedgerSystem";
    const fromName = configMap.treasurerName || "Treasurer";
    persistDb();
    let emailSent = false;
    try {
      const dispatchResult = await enqueueEmail(
        {
          to: user.email,
          toName: user.name,
          subject: `${orgTitle} - Password Reset Verification Code`,
          message: `Hello ${user.name},

You requested to reset your password for your ${orgTitle} account.

Your 6-digit verification code is:

${resetCode}

This verification code expires in 15 minutes.

If you did not request a password reset, please contact your administrator or ignore this email.

Sincerely,
${fromName}`,
          userId: user.id,
          actorName: user.name,
          auditAction: "PASSWORD_RESET_REQUEST",
          auditDetails: `Password reset code emailed to ${user.email}`
        },
        { priority: 1, waitForSend: true }
      );
      emailSent = dispatchResult.sent && !dispatchResult.simulated;
    } catch (mailErr) {
      console.warn("Failed to send reset email via SMTP:", mailErr.message);
      addAuditLog2(db, "PASSWORD_RESET_SIMULATED", user.name, user.id, `Password reset code generated for ${user.email} (SMTP send failed)`);
      persistDb();
    }
    return res.json({
      status: "success",
      message: emailSent ? `A 6-digit password reset code has been sent to ${user.email}.` : `Password reset code generated. (SMTP is not configured, code provided for instant testing)`,
      email: user.email,
      simulated: !emailSent,
      resetCode: !emailSent ? resetCode : void 0
    });
  } catch (err) {
    return res.status(500).json({ status: "error", message: err.message });
  }
});
router.post("/auth/reset-password", async (req, res) => {
  try {
    const { email, code, newPassword } = req.body;
    if (!email || !code || !newPassword) {
      return res.status(400).json({ status: "error", message: "Email, verification code, and new password are required" });
    }
    if (newPassword.trim().length < 6) {
      return res.status(400).json({ status: "error", message: "Password must be at least 6 characters" });
    }
    const cleanEmail = email.trim().toLowerCase();
    const cleanCode = code.trim();
    const db = await getDb();
    const reset = queryOne(
      db,
      "SELECT * FROM password_resets WHERE LOWER(email) = ? AND token = ? AND used = 0 ORDER BY created_at DESC LIMIT 1",
      [cleanEmail, cleanCode]
    );
    if (!reset) {
      return res.status(400).json({ status: "error", message: "Invalid verification code. Please check the code or request a new one." });
    }
    if (new Date(reset.expires_at).getTime() < Date.now()) {
      return res.status(400).json({ status: "error", message: "Verification code has expired. Please request a new password reset." });
    }
    const user = queryOne(db, "SELECT * FROM users WHERE id = ?", [reset.user_id]);
    if (!user) {
      return res.status(404).json({ status: "error", message: "User not found" });
    }
    const salt = bcrypt2.genSaltSync(10);
    const hash = bcrypt2.hashSync(newPassword.trim(), salt);
    db.run(
      "UPDATE users SET password_hash = ?, requires_password_change = 0 WHERE id = ?",
      [hash, user.id]
    );
    db.run("UPDATE password_resets SET used = 1 WHERE id = ?", [reset.id]);
    addAuditLog2(db, "PASSWORD_RESET_SUCCESS", user.name, user.id, `Password successfully reset via verification code`);
    persistDb();
    return res.json({
      status: "success",
      message: "Your password has been successfully reset! You can now sign in with your new password."
    });
  } catch (err) {
    return res.status(500).json({ status: "error", message: err.message });
  }
});
router.get("/data", async (_req, res) => {
  try {
    const db = await getDb();
    const userRows = queryAll(db, `
      SELECT 
        u.id, 
        u.name, 
        u.email, 
        u.phone_number as phoneNumber,
        u.is_admin as isAdmin, 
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
    const schoolYearStartSetting = queryOne(db, "SELECT value FROM settings WHERE key = 'schoolYearStart'");
    const currentSchoolYearStart = schoolYearStartSetting?.value || "08-01";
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
    const studentRows = rawStudentRows.map((s) => ({
      ...s,
      isInactive: Boolean(s.isInactive),
      schoolLevel: computeStudentSchoolLevel(s.graduationYear, void 0, currentSchoolYearStart)
    }));
    const masterAccountNameSetting = queryOne(db, "SELECT value FROM settings WHERE key = 'masterAccountName'");
    const effectiveMasterName = masterAccountNameSetting?.value || "Master Account";
    let masterUserRow = userRows.find((u) => u.id === "system_master_account");
    if (!masterUserRow) {
      const now = (/* @__PURE__ */ new Date()).toISOString();
      db.run(
        `INSERT OR REPLACE INTO users (id, name, email, phone_number, password_hash, is_admin, requires_password_change, created_at)
         VALUES (?, ?, ?, ?, ?, 0, 0, ?)`,
        ["system_master_account", effectiveMasterName, "master@ledger.internal", null, "LOCKED_SYSTEM_ACCOUNT", now]
      );
      persistDb();
      const masterTxSum = queryOne(db, `
        SELECT COALESCE(SUM(CASE WHEN type = 'credit' THEN amount ELSE -amount END), 0) as balance
        FROM transactions WHERE user_id = 'system_master_account'
      `);
      masterUserRow = {
        id: "system_master_account",
        name: effectiveMasterName,
        email: "master@ledger.internal",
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
    const studentsByUser = {};
    for (const s of studentRows) {
      if (!studentsByUser[s.userId]) studentsByUser[s.userId] = [];
      studentsByUser[s.userId].push(s);
    }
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
    const notesByUser = {};
    for (const n of noteRows) {
      if (!notesByUser[n.userId]) notesByUser[n.userId] = [];
      notesByUser[n.userId].push({
        ...n,
        isPinned: Boolean(n.isPinned)
      });
    }
    const users = userRows.map((u) => ({
      ...u,
      isAdmin: Boolean(u.isAdmin),
      requiresPasswordChange: Boolean(u.requiresPasswordChange),
      needsReview: Boolean(u.needsReview),
      students: studentsByUser[u.id] || [],
      notes: notesByUser[u.id] || []
    }));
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
        entity, 
        receipt_url as receiptFile, 
        original_tx_id as originalTxId, 
        created_by as createdBy,
        last_modified_by as lastModifiedBy, 
        last_modified_at as lastModifiedAt
      FROM transactions
      ORDER BY date DESC
    `);
    const categoryRows = queryAll(db, "SELECT name, type FROM categories ORDER BY name ASC");
    const creditCategories = categoryRows.filter((c) => c.type === "credit").map((c) => c.name);
    const debitCategories = categoryRows.filter((c) => c.type === "debit").map((c) => c.name);
    const settingRows = queryAll(db, "SELECT key, value FROM settings");
    const settings = {};
    for (const row of settingRows) {
      if (row.key === "masterAccountEnabled" || row.key === "masterAccountMirroring" || row.key === "smtpSecure" || row.key === "assetManagementEnabled") {
        settings[row.key] = row.value === "1";
      } else {
        settings[row.key] = row.value;
      }
    }
    if (settings.masterAccountMirroring === void 0) {
      settings.masterAccountMirroring = true;
    }
    if (settings.assetManagementEnabled === void 0) {
      settings.assetManagementEnabled = true;
    }
    const assets = queryAssetsWithDetails(db);
    if (settings.logo && typeof settings.logo === "string") {
      if (settings.logo.startsWith("/api/logo/")) {
        const fn = settings.logo.replace("/api/logo/", "");
        const p = path3.join(LOGOS_DIR, fn);
        if (!fs3.existsSync(p)) {
          settings.logo = "/default-logo.svg";
        }
      }
    } else {
      settings.logo = "/default-logo.svg";
    }
    return res.json({
      status: "success",
      users,
      transactions,
      assets,
      settings,
      categories: { credit: creditCategories, debit: debitCategories }
    });
  } catch (err) {
    return res.status(500).json({ status: "error", message: err.message });
  }
});
function shouldMirrorToMaster(db) {
  const masterSetting = queryOne(db, "SELECT value FROM settings WHERE key = 'masterAccountEnabled'");
  if (masterSetting?.value !== "1") return false;
  const mirrorSetting = queryOne(db, "SELECT value FROM settings WHERE key = 'masterAccountMirroring'");
  return mirrorSetting ? mirrorSetting.value === "1" : true;
}
function parseOptionalFiscalYear(val) {
  if (val === void 0 || val === null || val === "") {
    return { valid: true, value: null };
  }
  const num = typeof val === "number" ? val : Number(String(val).trim());
  if (!Number.isInteger(num) || num < 1990 || num > 2150) {
    return { valid: false, value: null };
  }
  return { valid: true, value: num };
}
router.post("/transactions", async (req, res) => {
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
      entity,
      receiptFile,
      authorName
    } = req.body;
    const numAmount = parseFloat(amount);
    if (!userId || !type || isNaN(numAmount) || numAmount <= 0) {
      return res.status(400).json({ status: "error", message: "Invalid transaction parameters" });
    }
    const parsedFy = parseOptionalFiscalYear(fiscalYear);
    if (!parsedFy.valid) {
      return res.status(400).json({ status: "error", message: "Invalid fiscal year value" });
    }
    const db = await getDb();
    if (userId !== "system_master_account") {
      if (!studentId || String(studentId).trim() === "") {
        return res.status(400).json({
          status: "error",
          message: "Transactions must be applied to a Student, not a General Family Account"
        });
      }
      const st = queryOne(db, "SELECT id FROM students WHERE id = ? AND user_id = ?", [studentId, userId]);
      if (!st) {
        return res.status(400).json({
          status: "error",
          message: "Invalid student: The specified student was not found in this account."
        });
      }
    }
    const txId = `tx_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const txDate = date ? new Date(date).toISOString() : (/* @__PURE__ */ new Date()).toISOString();
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const actor = authorName || "System Admin";
    db.run("BEGIN TRANSACTION;");
    try {
      db.run(
        `INSERT INTO transactions 
         (id, user_id, student_id, type, amount, date, fiscal_year, description, category, entity, receipt_url, original_tx_id, created_by, last_modified_by, last_modified_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?)`,
        [
          txId,
          userId,
          studentId || null,
          type,
          numAmount,
          txDate,
          parsedFy.value,
          description || "Transaction",
          category || (type === "credit" ? "Payment" : "General"),
          entity || null,
          receiptFile || null,
          actor,
          actor,
          now
        ]
      );
      if (shouldMirrorToMaster(db) && type === "credit" && category === "Payment" && userId !== "system_master_account") {
        const student = studentId ? queryOne(db, "SELECT name FROM students WHERE id = ?", [studentId]) : null;
        const u = queryOne(db, "SELECT name FROM users WHERE id = ?", [userId]);
        const studentName = student?.name || u?.name || "Student";
        const masterTxId = `${txId}_master`;
        const masterDesc = `${description || "Payment"} from ${studentName}`;
        db.run(
          `INSERT INTO transactions 
           (id, user_id, student_id, type, amount, date, fiscal_year, description, category, entity, receipt_url, original_tx_id, created_by, last_modified_by, last_modified_at)
           VALUES (?, 'system_master_account', ?, 'credit', ?, ?, ?, ?, 'Fees', ?, NULL, ?, ?, ?, ?)`,
          [
            masterTxId,
            studentId || null,
            numAmount,
            txDate,
            parsedFy.value,
            masterDesc,
            studentName,
            txId,
            actor,
            actor,
            now
          ]
        );
      }
      const fyNote = parsedFy.value !== null ? ` [FY ${parsedFy.value}-${parsedFy.value + 1}]` : "";
      addAuditLog2(db, "ADD_TRANSACTION", actor, null, `Created ${type} of $${numAmount} for user ${userId}${fyNote}`);
      db.run("COMMIT;");
      persistDb();
      return res.json({ status: "success", transactionId: txId });
    } catch (innerErr) {
      db.run("ROLLBACK;");
      throw innerErr;
    }
  } catch (err) {
    return res.status(500).json({ status: "error", message: err.message });
  }
});
router.post("/transactions/import-csv", async (req, res) => {
  try {
    const { transactions, authorName } = req.body;
    if (!Array.isArray(transactions) || transactions.length === 0) {
      return res.status(400).json({ status: "error", message: "No transactions provided for batch import" });
    }
    const db = await getDb();
    const actor = authorName || "Admin CSV Import";
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const canMirror = shouldMirrorToMaster(db);
    const preparedTxs = [];
    for (let i = 0; i < transactions.length; i++) {
      const t = transactions[i];
      const numAmount = parseFloat(t.amount);
      if (isNaN(numAmount) || numAmount <= 0) {
        return res.status(400).json({
          status: "error",
          message: `Row ${i + 1}: Invalid transaction amount '${t.amount}'`
        });
      }
      if (!t.userId) {
        return res.status(400).json({
          status: "error",
          message: `Row ${i + 1}: Missing required account (userId)`
        });
      }
      if (t.type !== "credit" && t.type !== "debit") {
        return res.status(400).json({
          status: "error",
          message: `Row ${i + 1}: Invalid transaction type '${t.type}' (must be 'credit' or 'debit')`
        });
      }
      let userExists = queryOne(db, "SELECT id, name FROM users WHERE id = ? OR LOWER(email) = LOWER(?)", [t.userId, t.userId]);
      if (!userExists) {
        userExists = queryOne(db, "SELECT id, name FROM users WHERE LOWER(name) = LOWER(?)", [t.userId]);
      }
      if (!userExists) {
        return res.status(400).json({
          status: "error",
          message: `Row ${i + 1}: Account '${t.userId}' not found in the database`
        });
      }
      const resolvedUserId = userExists.id;
      let resolvedStudentId = null;
      let studentName = "Student";
      if (resolvedUserId === "system_master_account") {
        resolvedStudentId = null;
        studentName = "Master Account";
      } else {
        if (t.studentId) {
          let st = queryOne(
            db,
            "SELECT id, name FROM students WHERE (id = ? OR LOWER(name) = LOWER(?)) AND user_id = ?",
            [t.studentId, t.studentId, resolvedUserId]
          );
          if (!st) {
            st = queryOne(
              db,
              "SELECT id, name FROM students WHERE id = ? OR LOWER(name) = LOWER(?)",
              [t.studentId, t.studentId]
            );
          }
          if (st) {
            resolvedStudentId = st.id;
            studentName = st.name;
          }
        }
        if (!resolvedStudentId) {
          const firstSt = queryOne(
            db,
            "SELECT id, name FROM students WHERE user_id = ? ORDER BY created_at ASC LIMIT 1",
            [resolvedUserId]
          );
          if (firstSt) {
            resolvedStudentId = firstSt.id;
            studentName = firstSt.name;
          } else {
            resolvedStudentId = null;
            studentName = userExists.name || "Account";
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
      const category = t.category || (t.type === "credit" ? "Payment" : "General");
      const desc = t.description || (t.type === "credit" ? "Imported Payment" : "Imported Charge");
      const mirror = canMirror && t.type === "credit" && (category === "Payment" || !t.category) && resolvedUserId !== "system_master_account";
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
        masterTxId: mirror ? `${txId}_master` : void 0,
        masterDesc: mirror ? `${desc} from ${studentName}` : void 0,
        masterEntity: mirror ? studentName : void 0
      });
    }
    db.run("BEGIN TRANSACTION;");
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
      addAuditLog2(
        db,
        "BATCH_IMPORT_TRANSACTIONS",
        actor,
        null,
        `Batch processed and imported ${preparedTxs.length} transactions from CSV`
      );
      db.run("COMMIT;");
      persistDb();
      return res.json({
        status: "success",
        importedCount: preparedTxs.length,
        message: `Successfully batch processed and imported ${preparedTxs.length} transactions.`
      });
    } catch (innerErr) {
      db.run("ROLLBACK;");
      throw innerErr;
    }
  } catch (err) {
    return res.status(500).json({ status: "error", message: err.message });
  }
});
router.put("/transactions/:id", async (req, res) => {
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
      entity,
      receiptFile,
      authorName
    } = req.body;
    const db = await getDb();
    const existing = queryOne(db, "SELECT * FROM transactions WHERE id = ?", [id]);
    if (!existing) {
      return res.status(404).json({ status: "error", message: "Transaction not found" });
    }
    const numAmount = parseFloat(amount);
    if (isNaN(numAmount) || numAmount <= 0) {
      return res.status(400).json({ status: "error", message: "Invalid transaction amount" });
    }
    let nextFiscalYear = existing.fiscal_year ?? null;
    if (fiscalYear !== void 0) {
      const parsedFy = parseOptionalFiscalYear(fiscalYear);
      if (!parsedFy.valid) {
        return res.status(400).json({ status: "error", message: "Invalid fiscal year value" });
      }
      nextFiscalYear = parsedFy.value;
    }
    if (existing.user_id !== "system_master_account") {
      if (!studentId || String(studentId).trim() === "") {
        return res.status(400).json({
          status: "error",
          message: "Transactions must be applied to a Student, not a General Family Account"
        });
      }
      const st = queryOne(db, "SELECT id FROM students WHERE id = ? AND user_id = ?", [studentId, existing.user_id]);
      if (!st) {
        return res.status(400).json({
          status: "error",
          message: "Invalid student: The specified student was not found in this account."
        });
      }
    }
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const actor = authorName || "System Admin";
    const canMirror = shouldMirrorToMaster(db);
    db.run("BEGIN TRANSACTION;");
    try {
      const clearLegacyOrigin = existing.user_id === "system_master_account" && !canMirror;
      db.run(
        `UPDATE transactions SET 
          type = ?, 
          amount = ?, 
          student_id = ?, 
          date = ?, 
          fiscal_year = ?,
          description = ?, 
          category = ?, 
          entity = ?, 
          receipt_url = ?, 
          original_tx_id = CASE WHEN ? THEN NULL ELSE original_tx_id END,
          last_modified_by = ?, 
          last_modified_at = ?
         WHERE id = ?`,
        [
          type,
          numAmount,
          existing.user_id === "system_master_account" ? null : studentId || null,
          date ? new Date(date).toISOString() : existing.date,
          nextFiscalYear,
          description,
          category || existing.category,
          entity !== void 0 ? entity : existing.entity,
          receiptFile !== void 0 ? receiptFile : existing.receipt_url,
          clearLegacyOrigin ? 1 : 0,
          actor,
          now,
          id
        ]
      );
      if (canMirror && existing.user_id !== "system_master_account") {
        const mirrored = queryOne(db, "SELECT * FROM transactions WHERE original_tx_id = ?", [id]);
        if (mirrored) {
          const student = studentId ? queryOne(db, "SELECT name FROM students WHERE id = ?", [studentId]) : null;
          const studentName = student?.name || existing.entity || "Student";
          const masterDesc = `${description || "Payment"} from ${studentName}`;
          db.run(
            `UPDATE transactions SET 
              amount = ?, 
              student_id = ?,
              entity = ?,
              date = ?, 
              fiscal_year = ?,
              description = ?, 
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
              actor,
              now,
              mirrored.id
            ]
          );
        }
      }
      addAuditLog2(db, "UPDATE_TRANSACTION", actor, null, `Updated transaction ${id} ($${numAmount})`);
      db.run("COMMIT;");
      persistDb();
      return res.json({ status: "success" });
    } catch (innerErr) {
      db.run("ROLLBACK;");
      throw innerErr;
    }
  } catch (err) {
    return res.status(500).json({ status: "error", message: err.message });
  }
});
router.delete("/transactions/:id", async (req, res) => {
  try {
    const { id } = req.params;
    const authorName = req.query.authorName || "System Admin";
    const db = await getDb();
    const existing = queryOne(db, "SELECT * FROM transactions WHERE id = ?", [id]);
    if (!existing) {
      return res.status(404).json({ status: "error", message: "Transaction not found" });
    }
    const canMirror = shouldMirrorToMaster(db);
    db.run("BEGIN TRANSACTION;");
    try {
      if (canMirror) {
        db.run("DELETE FROM transactions WHERE original_tx_id = ?", [id]);
      } else {
        db.run(
          "UPDATE transactions SET original_tx_id = NULL WHERE original_tx_id = ? AND user_id = 'system_master_account'",
          [id]
        );
      }
      db.run("DELETE FROM transactions WHERE id = ?", [id]);
      addAuditLog2(db, "DELETE_TRANSACTION", authorName, null, `Deleted transaction ${id} (${existing.type} $${existing.amount})`);
      db.run("COMMIT;");
      persistDb();
      return res.json({ status: "success" });
    } catch (innerErr) {
      db.run("ROLLBACK;");
      throw innerErr;
    }
  } catch (err) {
    return res.status(500).json({ status: "error", message: err.message });
  }
});
router.post("/transactions/batch", async (req, res) => {
  try {
    const { targets, type, amount, fiscalYear, description, category, authorName } = req.body;
    const numAmount = parseFloat(amount);
    if (!Array.isArray(targets) || targets.length === 0 || isNaN(numAmount) || numAmount <= 0) {
      return res.status(400).json({ status: "error", message: "Invalid batch targets or amount" });
    }
    const parsedFy = parseOptionalFiscalYear(fiscalYear);
    if (!parsedFy.valid) {
      return res.status(400).json({ status: "error", message: "Invalid fiscal year value" });
    }
    const db = await getDb();
    for (const t of targets) {
      if (!t.studentId || String(t.studentId).trim() === "") {
        return res.status(400).json({
          status: "error",
          message: "All batch transactions must be applied to a specific Student, not a general account"
        });
      }
      const st = queryOne(db, "SELECT id, is_inactive, name FROM students WHERE id = ? AND user_id = ?", [t.studentId, t.userId]);
      if (!st) {
        return res.status(400).json({
          status: "error",
          message: `Invalid student target for user ${t.userId}: Student not found in account.`
        });
      }
      if (st.is_inactive) {
        return res.status(400).json({
          status: "error",
          message: `Batch transaction cannot be applied to inactive student "${st.name}". Inactive students are excluded from batch operations.`
        });
      }
    }
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const actor = authorName || "System Admin";
    const canMirror = shouldMirrorToMaster(db);
    db.run("BEGIN TRANSACTION;");
    try {
      for (let i = 0; i < targets.length; i++) {
        const t = targets[i];
        const txId = `tx_batch_${Date.now()}_${i}_${Math.random().toString(36).substring(2, 6)}`;
        db.run(
          `INSERT INTO transactions 
           (id, user_id, student_id, type, amount, date, fiscal_year, description, category, created_by, last_modified_by, last_modified_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            txId,
            t.userId,
            t.studentId || null,
            type,
            numAmount,
            now,
            parsedFy.value,
            `${description} (Batch)`,
            category || (type === "credit" ? "Payment" : "General"),
            actor,
            actor,
            now
          ]
        );
        if (canMirror && type === "credit" && (category === "Payment" || !category)) {
          const st = queryOne(db, "SELECT name FROM students WHERE id = ?", [t.studentId]);
          const masterTxId = `${txId}_master`;
          const studentName = st?.name || "Student";
          const masterDesc = `${description} from ${studentName}`;
          db.run(
            `INSERT INTO transactions 
             (id, user_id, student_id, type, amount, date, fiscal_year, description, category, entity, receipt_url, original_tx_id, created_by, last_modified_by, last_modified_at)
             VALUES (?, 'system_master_account', ?, 'credit', ?, ?, ?, ?, 'Fees', ?, NULL, ?, ?, ?, ?)`,
            [
              masterTxId,
              t.studentId || null,
              numAmount,
              now,
              parsedFy.value,
              masterDesc,
              studentName,
              txId,
              actor,
              actor,
              now
            ]
          );
        }
      }
      const fyNote = parsedFy.value !== null ? ` [FY ${parsedFy.value}-${parsedFy.value + 1}]` : "";
      addAuditLog2(db, "BATCH_TRANSACTIONS", actor, null, `Applied batch ${type} of $${numAmount} to ${targets.length} targets${fyNote}`);
      db.run("COMMIT;");
      persistDb();
      return res.json({ status: "success", count: targets.length });
    } catch (innerErr) {
      db.run("ROLLBACK;");
      throw innerErr;
    }
  } catch (err) {
    return res.status(500).json({ status: "error", message: err.message });
  }
});
router.post("/transactions/assess-fees", async (req, res) => {
  try {
    const {
      targetLevel,
      targetCohort,
      targetSection,
      studentIds,
      amount,
      description,
      category,
      date,
      fiscalYear,
      authorName
    } = req.body;
    const numAmount = parseFloat(amount);
    if (isNaN(numAmount) || numAmount <= 0) {
      return res.status(400).json({ status: "error", message: "Valid fee amount required" });
    }
    const parsedFy = parseOptionalFiscalYear(fiscalYear);
    if (!parsedFy.valid) {
      return res.status(400).json({ status: "error", message: "Invalid fiscal year value" });
    }
    const db = await getDb();
    let students = [];
    if (Array.isArray(studentIds) && studentIds.length > 0) {
      const placeholders = studentIds.map(() => "?").join(",");
      students = queryAll(
        db,
        `SELECT id, user_id, name, graduation_year, section, school_level FROM students WHERE id IN (${placeholders}) AND (is_inactive IS NULL OR is_inactive = 0)`,
        studentIds
      );
    } else {
      const schoolYearStartSetting = queryOne(db, "SELECT value FROM settings WHERE key = 'schoolYearStart'");
      const currentSchoolYearStart = schoolYearStartSetting?.value || "08-01";
      let sql = "SELECT id, user_id, name, graduation_year, section, school_level FROM students WHERE (is_inactive IS NULL OR is_inactive = 0)";
      const params = [];
      if (targetCohort && targetCohort !== "all") {
        sql += " AND CAST(graduation_year AS TEXT) = ?";
        params.push(String(targetCohort).trim());
      }
      if (targetSection && targetSection !== "all") {
        if (targetSection === "__unassigned__" || targetSection === "Unassigned") {
          sql += " AND (section IS NULL OR trim(section) = '')";
        } else {
          sql += " AND lower(trim(section)) = lower(trim(?))";
          params.push(targetSection);
        }
      }
      let allCandidates = queryAll(db, sql, params);
      if (targetLevel && targetLevel !== "Both" && targetLevel !== "all") {
        allCandidates = allCandidates.filter((s) => {
          const studentLevel = computeStudentSchoolLevel(s.graduation_year, date, currentSchoolYearStart);
          return studentLevel === targetLevel;
        });
      }
      students = allCandidates;
    }
    if (students.length === 0) {
      return res.status(400).json({ status: "error", message: "No students found matching the selected cohort, section, or level criteria" });
    }
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const txDate = date ? new Date(date).toISOString() : now;
    const actor = authorName || "System Admin";
    const txCategory = category || "Fee Assessment";
    db.run("BEGIN TRANSACTION;");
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
      const scopeDetails = [];
      if (targetCohort && targetCohort !== "all") scopeDetails.push(`Class of ${targetCohort}`);
      if (targetSection && targetSection !== "all") scopeDetails.push(`Section: ${targetSection}`);
      if (targetLevel && targetLevel !== "Both" && targetLevel !== "all") scopeDetails.push(targetLevel);
      if (parsedFy.value !== null) scopeDetails.push(`FY ${parsedFy.value}-${parsedFy.value + 1}`);
      const scopeStr = scopeDetails.length > 0 ? ` [${scopeDetails.join(" \u2022 ")}]` : "";
      addAuditLog2(
        db,
        "ASSESS_FEES",
        actor,
        null,
        `Assessed $${numAmount.toFixed(2)} to ${students.length} students${scopeStr}`
      );
      db.run("COMMIT;");
      persistDb();
      return res.json({ status: "success", count: students.length });
    } catch (innerErr) {
      db.run("ROLLBACK;");
      throw innerErr;
    }
  } catch (err) {
    return res.status(500).json({ status: "error", message: err.message });
  }
});
router.post("/students/batch-graduate-ms", async (req, res) => {
  try {
    const { studentIds, authorName } = req.body;
    if (!Array.isArray(studentIds) || studentIds.length === 0) {
      return res.status(400).json({ status: "error", message: "No students selected for graduation" });
    }
    const db = await getDb();
    const actor = authorName || "System Admin";
    db.run("BEGIN TRANSACTION;");
    try {
      let updatedCount = 0;
      for (const stId of studentIds) {
        const student = queryOne(db, "SELECT id, name, school_level FROM students WHERE id = ?", [stId]);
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
      addAuditLog2(db, "GRADUATE_MIDDLE_SCHOOL", actor, null, `Promoted ${updatedCount} middle school students to High School`);
      db.run("COMMIT;");
      persistDb();
      return res.json({ status: "success", updatedCount });
    } catch (innerErr) {
      db.run("ROLLBACK;");
      throw innerErr;
    }
  } catch (err) {
    return res.status(500).json({ status: "error", message: err.message });
  }
});
router.delete(["/students/:id", "/users/:userId/students/:id"], async (req, res) => {
  try {
    const { id } = req.params;
    const actor = req.query.actor || req.body?.actor || "Admin";
    const deleteTransactions = req.query.deleteTransactions !== "false";
    const db = await getDb();
    const student = queryOne(db, "SELECT * FROM students WHERE id = ?", [id]);
    if (!student) {
      return res.status(404).json({ status: "error", message: "Student not found" });
    }
    const parentUser = queryOne(db, "SELECT id, name FROM users WHERE id = ?", [student.user_id]);
    db.run("BEGIN TRANSACTION;");
    try {
      if (deleteTransactions) {
        const studentTxIds = queryAll(
          db,
          'SELECT id FROM transactions WHERE student_id = ? AND user_id != "system_master_account"',
          [id]
        ).map((r) => r.id);
        for (const txId of studentTxIds) {
          db.run(
            `UPDATE transactions 
             SET original_tx_id = NULL, student_id = NULL 
             WHERE original_tx_id = ? AND user_id = 'system_master_account'`,
            [txId]
          );
        }
        db.run(
          `UPDATE transactions 
           SET student_id = NULL 
           WHERE student_id = ? AND user_id = 'system_master_account'`,
          [id]
        );
        db.run('DELETE FROM transactions WHERE student_id = ? AND user_id != "system_master_account"', [id]);
        db.run("DELETE FROM user_notes WHERE student_id = ?", [id]);
      } else {
        db.run("UPDATE transactions SET student_id = NULL WHERE student_id = ?", [id]);
        db.run("UPDATE user_notes SET student_id = NULL WHERE student_id = ?", [id]);
      }
      releaseAssetsForStudentIds(db, [id], `Automatically checked in because student ${student.name} was deleted`, actor);
      db.run("DELETE FROM students WHERE id = ?", [id]);
      addAuditLog2(
        db,
        "DELETE_STUDENT",
        actor,
        null,
        `Deleted student ${student.name} from account ${parentUser ? parentUser.name : student.user_id}`
      );
      db.run("COMMIT;");
      persistDb();
      return res.json({ status: "success", message: `Student ${student.name} deleted successfully` });
    } catch (innerErr) {
      db.run("ROLLBACK;");
      throw innerErr;
    }
  } catch (err) {
    return res.status(500).json({ status: "error", message: err.message });
  }
});
router.post("/students/:id/toggle-inactive", async (req, res) => {
  try {
    const { id } = req.params;
    const { isInactive, authorName } = req.body;
    const db = await getDb();
    const st = queryOne(db, "SELECT * FROM students WHERE id = ?", [id]);
    if (!st) {
      return res.status(404).json({ status: "error", message: "Student not found" });
    }
    const nextStatus = isInactive !== void 0 ? isInactive ? 1 : 0 : st.is_inactive ? 0 : 1;
    db.run("UPDATE students SET is_inactive = ? WHERE id = ?", [nextStatus, id]);
    const user = queryOne(db, "SELECT name FROM users WHERE id = ?", [st.user_id]);
    const action = nextStatus ? "STUDENT_MARKED_INACTIVE" : "STUDENT_REACTIVATED";
    const detail = nextStatus ? `Marked student "${st.name}" as Inactive (no longer in program). Student excluded from directory and global/group actions.` : `Reactivated student "${st.name}" back to Active program roster.`;
    addAuditLog2(db, action, authorName || "System Admin", null, `${detail} (Account: ${user?.name || st.user_id})`);
    persistDb();
    return res.json({ status: "success", isInactive: Boolean(nextStatus), studentId: id });
  } catch (err) {
    return res.status(500).json({ status: "error", message: err.message });
  }
});
router.post("/seniors/write-off", async (req, res) => {
  try {
    const { userId, studentId, amount, description, authorName } = req.body;
    if (!userId || !amount || Number(amount) <= 0) {
      return res.status(400).json({ status: "error", message: "Valid userId and positive amount are required" });
    }
    const db = await getDb();
    const actor = authorName || "System Admin";
    const numAmount = parseFloat(Number(amount).toFixed(2));
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const txId = `tx_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const txDesc = description || "Senior Cohort Closeout - Debt Write-Off";
    db.run("BEGIN TRANSACTION;");
    try {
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
      const u = queryOne(db, "SELECT name FROM users WHERE id = ?", [userId]);
      const st = studentId ? queryOne(db, "SELECT name FROM students WHERE id = ?", [studentId]) : null;
      const targetLabel = st ? `${st.name} (${u?.name || userId})` : u?.name || userId;
      addAuditLog2(db, "SENIOR_WRITE_OFF", actor, null, `Wrote off $${numAmount} unpaid balance for ${targetLabel}. Note: ${txDesc}`);
      db.run("COMMIT;");
      persistDb();
      return res.json({ status: "success", transactionId: txId });
    } catch (innerErr) {
      db.run("ROLLBACK;");
      throw innerErr;
    }
  } catch (err) {
    return res.status(500).json({ status: "error", message: err.message });
  }
});
router.post("/seniors/batch-write-off", async (req, res) => {
  try {
    const { writeOffs, authorName } = req.body;
    if (!Array.isArray(writeOffs) || writeOffs.length === 0) {
      return res.status(400).json({ status: "error", message: "No accounts specified for write-off" });
    }
    const db = await getDb();
    const actor = authorName || "System Admin";
    const now = (/* @__PURE__ */ new Date()).toISOString();
    db.run("BEGIN TRANSACTION;");
    try {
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
        const txDesc = description || "Senior Cohort Closeout - Debt Write-Off";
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
      addAuditLog2(db, "SENIOR_BATCH_WRITE_OFF", actor, null, `Wrote off total $${totalAmount.toFixed(2)} across ${processedCount} senior accounts.`);
      db.run("COMMIT;");
      persistDb();
      return res.json({ status: "success", processedCount, totalAmount });
    } catch (innerErr) {
      db.run("ROLLBACK;");
      throw innerErr;
    }
  } catch (err) {
    return res.status(500).json({ status: "error", message: err.message });
  }
});
router.post("/users", async (req, res) => {
  try {
    const { name, email, phoneNumber, students, isAdmin, initialPassword, requiresPasswordChange } = req.body;
    if (!name || !name.trim()) {
      return res.status(400).json({ status: "error", message: "Account name is required" });
    }
    const cleanEmail = email && typeof email === "string" && email.trim() ? email.trim() : null;
    const db = await getDb();
    if (cleanEmail) {
      const existing = queryOne(db, "SELECT id FROM users WHERE LOWER(email) = LOWER(?)", [cleanEmail]);
      if (existing) {
        return res.status(400).json({ status: "error", message: "A user with this email already exists" });
      }
    }
    let tempPassword = void 0;
    let hash = null;
    let mustChange = 0;
    if (cleanEmail) {
      const finalPass = initialPassword && initialPassword.trim().length >= 6 ? initialPassword.trim() : Math.random().toString(36).substring(2, 10);
      tempPassword = finalPass;
      const salt = bcrypt2.genSaltSync(10);
      hash = bcrypt2.hashSync(finalPass, salt);
      mustChange = requiresPasswordChange !== void 0 ? requiresPasswordChange ? 1 : 0 : 1;
    } else {
      hash = "LOCKED_NO_EMAIL";
      mustChange = 0;
    }
    const userId = `user_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const now = (/* @__PURE__ */ new Date()).toISOString();
    db.run("BEGIN TRANSACTION;");
    try {
      db.run(
        `INSERT INTO users (id, name, email, phone_number, password_hash, is_admin, requires_password_change, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [userId, name.trim(), cleanEmail, phoneNumber || null, hash, isAdmin ? 1 : 0, mustChange, now]
      );
      const schoolYearStartSetting = queryOne(db, "SELECT value FROM settings WHERE key = 'schoolYearStart'");
      const currentSchoolYearStart = schoolYearStartSetting?.value || "08-01";
      if (Array.isArray(students)) {
        for (const s of students) {
          if (s.name && s.name.trim()) {
            const studentId = `st_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
            const derivedLevel = computeStudentSchoolLevel(s.graduationYear, void 0, currentSchoolYearStart);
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
      addAuditLog2(db, "CREATE_USER", "Admin", null, `Created user ${name.trim()} (${cleanEmail || "no email - login inactive"})`);
      db.run("COMMIT;");
      persistDb();
      return res.json({ status: "success", userId, tempPassword });
    } catch (innerErr) {
      db.run("ROLLBACK;");
      throw innerErr;
    }
  } catch (err) {
    return res.status(500).json({ status: "error", message: err.message });
  }
});
router.put("/users/:id", async (req, res) => {
  try {
    const { id } = req.params;
    const { name, email, phoneNumber, students, isAdmin, newPassword } = req.body;
    const db = await getDb();
    const existing = queryOne(db, "SELECT * FROM users WHERE id = ?", [id]);
    if (!existing) {
      return res.status(404).json({ status: "error", message: "User not found" });
    }
    if (existing.is_admin && isAdmin === false) {
      const admins = queryAll(db, "SELECT id FROM users WHERE is_admin = 1 AND id != 'system_master_account'");
      if (admins.length <= 1) {
        return res.status(400).json({ status: "error", message: "Action denied: Cannot remove admin privileges from the only administrator." });
      }
    }
    const cleanEmail = email && typeof email === "string" && email.trim() ? email.trim() : null;
    if (cleanEmail) {
      const existingEmail = queryOne(db, "SELECT id FROM users WHERE LOWER(email) = LOWER(?) AND id != ?", [cleanEmail, id]);
      if (existingEmail) {
        return res.status(400).json({ status: "error", message: "A user with this email already exists" });
      }
    }
    db.run("BEGIN TRANSACTION;");
    try {
      let hash = existing.password_hash;
      let requiresChange = existing.requires_password_change;
      if (cleanEmail && (!existing.email || existing.password_hash === "LOCKED_NO_EMAIL")) {
        if (newPassword && newPassword.trim().length >= 6) {
          const salt = bcrypt2.genSaltSync(10);
          hash = bcrypt2.hashSync(newPassword.trim(), salt);
          requiresChange = req.body.requiresPasswordChange !== void 0 ? req.body.requiresPasswordChange ? 1 : 0 : 0;
        } else {
          const tempPass = Math.random().toString(36).substring(2, 10);
          const salt = bcrypt2.genSaltSync(10);
          hash = bcrypt2.hashSync(tempPass, salt);
          requiresChange = 1;
        }
      } else if (newPassword && newPassword.trim().length >= 6) {
        const salt = bcrypt2.genSaltSync(10);
        hash = bcrypt2.hashSync(newPassword.trim(), salt);
        requiresChange = req.body.requiresPasswordChange !== void 0 ? req.body.requiresPasswordChange ? 1 : 0 : 0;
      } else if (req.body.requiresPasswordChange !== void 0) {
        requiresChange = req.body.requiresPasswordChange ? 1 : 0;
      }
      if (!cleanEmail) {
        hash = "LOCKED_NO_EMAIL";
        requiresChange = 0;
      }
      db.run(
        `UPDATE users SET 
          name = ?, 
          email = ?, 
          phone_number = ?, 
          is_admin = ?, 
          password_hash = ?, 
          requires_password_change = ?
         WHERE id = ?`,
        [
          name.trim(),
          cleanEmail,
          phoneNumber || null,
          isAdmin !== void 0 ? isAdmin ? 1 : 0 : existing.is_admin,
          hash,
          requiresChange,
          id
        ]
      );
      if (Array.isArray(students)) {
        const oldStudents = queryAll(db, "SELECT id, is_inactive FROM students WHERE user_id = ?", [id]);
        const oldInactiveMap = /* @__PURE__ */ new Map();
        for (const os of oldStudents) {
          oldInactiveMap.set(os.id, os.is_inactive);
        }
        db.run("DELETE FROM students WHERE user_id = ?", [id]);
        const now = (/* @__PURE__ */ new Date()).toISOString();
        const schoolYearStartSetting = queryOne(db, "SELECT value FROM settings WHERE key = 'schoolYearStart'");
        const currentSchoolYearStart = schoolYearStartSetting?.value || "08-01";
        const keptStudentIds = /* @__PURE__ */ new Set();
        for (const s of students) {
          if (s.name && s.name.trim()) {
            const stId = s.id || `st_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
            keptStudentIds.add(stId);
            const derivedLevel = computeStudentSchoolLevel(s.graduationYear, void 0, currentSchoolYearStart);
            let isInactiveVal = 0;
            if (s.isInactive !== void 0) {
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
        const removedStudentIds = oldStudents.map((os) => String(os.id)).filter((oldId) => !keptStudentIds.has(oldId));
        if (removedStudentIds.length > 0) {
          releaseAssetsForStudentIds(
            db,
            removedStudentIds,
            `Automatically checked in because student was removed from account ${name.trim()}`,
            "Admin"
          );
        }
      }
      addAuditLog2(db, "UPDATE_USER", "Admin", null, `Updated user ${name} (${id})`);
      db.run("COMMIT;");
      persistDb();
      return res.json({ status: "success" });
    } catch (innerErr) {
      db.run("ROLLBACK;");
      throw innerErr;
    }
  } catch (err) {
    return res.status(500).json({ status: "error", message: err.message });
  }
});
router.delete("/users/:id", async (req, res) => {
  try {
    const { id } = req.params;
    const db = await getDb();
    const existing = queryOne(db, "SELECT * FROM users WHERE id = ?", [id]);
    if (!existing) {
      return res.status(404).json({ status: "error", message: "User not found" });
    }
    if (existing.is_admin) {
      const admins = queryAll(db, "SELECT id FROM users WHERE is_admin = 1 AND id != 'system_master_account'");
      if (admins.length <= 1) {
        return res.status(400).json({ status: "error", message: "Action denied: At least one administrator must remain in the system." });
      }
    }
    db.run("BEGIN TRANSACTION;");
    try {
      const userTxIds = queryAll(db, 'SELECT id FROM transactions WHERE user_id = ? AND user_id != "system_master_account"', [id]).map((r) => r.id);
      for (const txId of userTxIds) {
        db.run(
          `UPDATE transactions 
           SET original_tx_id = NULL, student_id = NULL 
           WHERE original_tx_id = ? AND user_id = 'system_master_account'`,
          [txId]
        );
      }
      const userStudentIds = queryAll(db, "SELECT id FROM students WHERE user_id = ?", [id]).map((r) => String(r.id));
      releaseAssetsForStudentIds(db, userStudentIds, `Automatically checked in because account ${existing.name} was deleted`, "Admin");
      const remainingUserAssets = queryAll(db, "SELECT id, asset_tag, location, condition FROM assets WHERE checked_out_user_id = ? AND status = 'checked_out'", [id]);
      const releaseNow = (/* @__PURE__ */ new Date()).toISOString();
      for (const a of remainingUserAssets) {
        db.run(
          `UPDATE assets
           SET status = 'available', checked_out_student_id = NULL, checked_out_user_id = NULL, checked_out_at = NULL, due_date = NULL, checkout_notes = NULL, updated_at = ?
           WHERE id = ?`,
          [releaseNow, a.id]
        );
        db.run(
          `INSERT INTO asset_history (id, asset_id, action, student_id, student_name, user_id, actor_name, notes, condition, location, timestamp)
           VALUES (?, ?, 'checked_in', NULL, NULL, ?, 'Admin', ?, ?, ?, ?)`,
          [
            `ah_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
            a.id,
            id,
            `Automatically checked in because account ${existing.name} was deleted`,
            a.condition || null,
            a.location || null,
            releaseNow
          ]
        );
      }
      db.run('DELETE FROM transactions WHERE user_id = ? AND user_id != "system_master_account"', [id]);
      db.run("DELETE FROM students WHERE user_id = ?", [id]);
      db.run("DELETE FROM user_notes WHERE user_id = ?", [id]);
      db.run("DELETE FROM users WHERE id = ?", [id]);
      addAuditLog2(db, "DELETE_USER", "Admin", null, `Deleted user ${existing.name} (${existing.email}) - preserved master account revenue`);
      db.run("COMMIT;");
      persistDb();
      return res.json({ status: "success" });
    } catch (innerErr) {
      db.run("ROLLBACK;");
      throw innerErr;
    }
  } catch (err) {
    return res.status(500).json({ status: "error", message: err.message });
  }
});
router.post("/users/:id/notes", async (req, res) => {
  try {
    const { id } = req.params;
    const { content, statusTag, isPinned, studentId, authorId, authorName } = req.body;
    if (!content || !content.trim()) {
      return res.status(400).json({ status: "error", message: "Note content cannot be empty" });
    }
    const db = await getDb();
    const user = queryOne(db, "SELECT id, name FROM users WHERE id = ?", [id]);
    if (!user) {
      return res.status(404).json({ status: "error", message: "User not found" });
    }
    const noteId = `note_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const now = (/* @__PURE__ */ new Date()).toISOString();
    db.run(
      `INSERT INTO user_notes (id, user_id, student_id, content, status_tag, is_pinned, author_id, author_name, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        noteId,
        id,
        studentId || null,
        content.trim(),
        statusTag || "General",
        isPinned ? 1 : 0,
        authorId || null,
        authorName || "Admin",
        now,
        now
      ]
    );
    addAuditLog2(
      db,
      isPinned ? "PIN_NOTE" : "CREATE_NOTE",
      authorName || "Admin",
      authorId || null,
      `Added ${isPinned ? "pinned " : ""}quick note for ${user.name}: "${content.trim().substring(0, 45)}${content.trim().length > 45 ? "..." : ""}"`
    );
    persistDb();
    return res.json({
      status: "success",
      note: {
        id: noteId,
        userId: id,
        studentId: studentId || null,
        content: content.trim(),
        statusTag: statusTag || "General",
        isPinned: Boolean(isPinned),
        authorId: authorId || null,
        authorName: authorName || "Admin",
        createdAt: now,
        updatedAt: now
      }
    });
  } catch (err) {
    return res.status(500).json({ status: "error", message: err.message });
  }
});
router.put("/users/:id/notes/:noteId", async (req, res) => {
  try {
    const { id, noteId } = req.params;
    const { content, statusTag, isPinned, studentId, authorName } = req.body;
    const db = await getDb();
    const existing = queryOne(db, "SELECT * FROM user_notes WHERE id = ? AND user_id = ?", [noteId, id]);
    if (!existing) {
      return res.status(404).json({ status: "error", message: "Note not found" });
    }
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const newContent = content !== void 0 ? content.trim() : existing.content;
    const newTag = statusTag !== void 0 ? statusTag : existing.status_tag;
    const newPinned = isPinned !== void 0 ? isPinned ? 1 : 0 : existing.is_pinned;
    const newStudentId = studentId !== void 0 ? studentId || null : existing.student_id;
    db.run(
      `UPDATE user_notes 
       SET content = ?, status_tag = ?, is_pinned = ?, student_id = ?, updated_at = ?
       WHERE id = ?`,
      [newContent, newTag, newPinned, newStudentId, now, noteId]
    );
    addAuditLog2(
      db,
      "UPDATE_NOTE",
      authorName || "Admin",
      null,
      `Updated note (${noteId}) on user account ${id}`
    );
    persistDb();
    return res.json({ status: "success" });
  } catch (err) {
    return res.status(500).json({ status: "error", message: err.message });
  }
});
router.patch("/users/:id/notes/:noteId/pin", async (req, res) => {
  try {
    const { id, noteId } = req.params;
    const { isPinned, authorName } = req.body;
    const db = await getDb();
    const existing = queryOne(db, "SELECT * FROM user_notes WHERE id = ? AND user_id = ?", [noteId, id]);
    if (!existing) {
      return res.status(404).json({ status: "error", message: "Note not found" });
    }
    const targetPinned = isPinned !== void 0 ? isPinned ? 1 : 0 : existing.is_pinned ? 0 : 1;
    const now = (/* @__PURE__ */ new Date()).toISOString();
    db.run(
      `UPDATE user_notes SET is_pinned = ?, updated_at = ? WHERE id = ?`,
      [targetPinned, now, noteId]
    );
    addAuditLog2(
      db,
      targetPinned ? "PIN_NOTE" : "UNPIN_NOTE",
      authorName || "Admin",
      null,
      `${targetPinned ? "Pinned" : "Unpinned"} internal note on user account ${id}`
    );
    persistDb();
    return res.json({ status: "success", isPinned: Boolean(targetPinned) });
  } catch (err) {
    return res.status(500).json({ status: "error", message: err.message });
  }
});
router.delete("/users/:id/notes/:noteId", async (req, res) => {
  try {
    const { id, noteId } = req.params;
    const authorName = req.query.authorName || req.body?.authorName || "Admin";
    const db = await getDb();
    db.run("DELETE FROM user_notes WHERE id = ? AND user_id = ?", [noteId, id]);
    addAuditLog2(
      db,
      "DELETE_NOTE",
      authorName,
      null,
      `Deleted note (${noteId}) from user account ${id}`
    );
    persistDb();
    return res.json({ status: "success" });
  } catch (err) {
    return res.status(500).json({ status: "error", message: err.message });
  }
});
router.post("/users/:id/toggle-review", async (req, res) => {
  try {
    const { id } = req.params;
    const { needsReview, reason, authorName } = req.body;
    const db = await getDb();
    const user = queryOne(db, "SELECT id, name, needs_review, review_reason FROM users WHERE id = ?", [id]);
    if (!user) {
      return res.status(404).json({ status: "error", message: "User not found" });
    }
    const currentNeedsReview = Boolean(user.needs_review);
    const targetNeedsReview = needsReview !== void 0 ? Boolean(needsReview) : !currentNeedsReview;
    const actor = authorName || "Admin";
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const effectiveReason = targetNeedsReview ? reason !== void 0 ? reason : user.review_reason || "Flagged for review" : null;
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
    addAuditLog2(
      db,
      targetNeedsReview ? "TAG_ACCOUNT_REVIEW" : "CLEAR_ACCOUNT_REVIEW",
      actor,
      id,
      targetNeedsReview ? `Tagged account ${user.name} for further review${effectiveReason ? `: "${effectiveReason}"` : ""}` : `Cleared review tag from account ${user.name}`
    );
    persistDb();
    return res.json({
      status: "success",
      needsReview: targetNeedsReview,
      reviewReason: effectiveReason,
      reviewTaggedAt: targetNeedsReview ? now : null,
      reviewTaggedBy: targetNeedsReview ? actor : null
    });
  } catch (err) {
    return res.status(500).json({ status: "error", message: err.message });
  }
});
router.post("/users/batch-review", async (req, res) => {
  try {
    const { userIds, needsReview, reason, authorName } = req.body;
    if (!Array.isArray(userIds) || userIds.length === 0) {
      return res.status(400).json({ status: "error", message: "No accounts specified" });
    }
    const db = await getDb();
    const actor = authorName || "Admin";
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const targetVal = Boolean(needsReview) ? 1 : 0;
    const reviewReason = targetVal ? reason || "Flagged for review" : null;
    db.run("BEGIN TRANSACTION;");
    try {
      let updatedCount = 0;
      for (const uid of userIds) {
        if (uid === "system_master_account") continue;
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
      addAuditLog2(
        db,
        targetVal ? "BATCH_TAG_ACCOUNT_REVIEW" : "BATCH_CLEAR_ACCOUNT_REVIEW",
        actor,
        null,
        targetVal ? `Tagged ${updatedCount} account(s) for further review${reason ? ` ("${reason}")` : ""}` : `Cleared review tag on ${updatedCount} account(s)`
      );
      db.run("COMMIT;");
      persistDb();
      return res.json({ status: "success", updatedCount, needsReview: Boolean(targetVal) });
    } catch (innerErr) {
      db.run("ROLLBACK;");
      throw innerErr;
    }
  } catch (err) {
    return res.status(500).json({ status: "error", message: err.message });
  }
});
router.post("/upload/receipt", upload.single("receipt"), (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ status: "error", message: "No receipt file provided" });
    }
    const safeUrl = `/api/receipts/${req.file.filename}`;
    return res.json({ status: "success", url: safeUrl });
  } catch (err) {
    return res.status(500).json({ status: "error", message: err.message });
  }
});
router.get("/receipts/:filename", (req, res) => {
  const { filename } = req.params;
  if (!filename || filename.includes("..") || filename.includes("/") || filename.includes("\\")) {
    return res.status(400).send("Invalid filename");
  }
  const safePath = path3.join(RECEIPTS_DIR, filename);
  if (!fs3.existsSync(safePath)) {
    return res.status(404).send("Receipt not found");
  }
  return res.sendFile(safePath);
});
router.post("/upload/logo", uploadLogo.single("logo"), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ status: "error", message: "No logo image file provided" });
    }
    const safeUrl = `/api/logo/${req.file.filename}`;
    const db = await getDb();
    db.run("INSERT OR REPLACE INTO settings (key, value) VALUES ('logo', ?)", [safeUrl]);
    addAuditLog2(db, "UPDATE_LOGO", "Admin", null, `Updated organization logo & browser favicon: ${req.file.filename}`);
    persistDb();
    return res.json({ status: "success", url: safeUrl });
  } catch (err) {
    return res.status(500).json({ status: "error", message: err.message });
  }
});
router.delete("/logo", async (_req, res) => {
  try {
    const db = await getDb();
    db.run("INSERT OR REPLACE INTO settings (key, value) VALUES ('logo', '')");
    addAuditLog2(db, "REMOVE_LOGO", "Admin", null, "Removed custom organization logo & restored default favicon");
    persistDb();
    return res.json({ status: "success" });
  } catch (err) {
    return res.status(500).json({ status: "error", message: err.message });
  }
});
var DEFAULT_LOGO_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" width="128" height="128">
  <defs>
    <linearGradient id="ledgerLogoGrad" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#3b82f6"/>
      <stop offset="100%" stop-color="#1d4ed8"/>
    </linearGradient>
  </defs>
  <rect width="128" height="128" rx="28" fill="url(#ledgerLogoGrad)"/>
  <g fill="none" stroke="#ffffff" stroke-width="8.5" stroke-linecap="round" stroke-linejoin="round">
    <line x1="64" y1="22" x2="64" y2="106"/>
    <path d="M86 44H54a14 14 0 0 0 0 28h20a14 14 0 0 1 0 28H42"/>
  </g>
</svg>`;
router.get("/default-logo.svg", (_req, res) => {
  const defaultPath = path3.join(LOGOS_DIR, "default_logo.svg");
  if (fs3.existsSync(defaultPath)) {
    return res.sendFile(defaultPath);
  }
  return res.type("image/svg+xml").send(DEFAULT_LOGO_SVG);
});
router.get("/logo", (_req, res) => {
  const defaultPath = path3.join(LOGOS_DIR, "default_logo.svg");
  if (fs3.existsSync(defaultPath)) {
    return res.sendFile(defaultPath);
  }
  return res.type("image/svg+xml").send(DEFAULT_LOGO_SVG);
});
router.get("/logo/:filename", (req, res) => {
  const { filename } = req.params;
  if (!filename || filename.includes("..") || filename.includes("/") || filename.includes("\\")) {
    return res.status(400).send("Invalid filename");
  }
  const safePath = path3.join(LOGOS_DIR, filename);
  if (!fs3.existsSync(safePath)) {
    const defaultPath = path3.join(LOGOS_DIR, "default_logo.svg");
    if (fs3.existsSync(defaultPath)) {
      return res.sendFile(defaultPath);
    }
    return res.type("image/svg+xml").send(DEFAULT_LOGO_SVG);
  }
  return res.sendFile(safePath);
});
router.post("/send-email", async (req, res) => {
  try {
    const { to, toName, subject, message, userId, actorName, waitForSend, priority } = req.body;
    if (!to || !subject || !message) {
      return res.status(400).json({ status: "error", message: "Recipient, subject, and message required" });
    }
    const result = await enqueueEmail(
      {
        to,
        toName,
        subject,
        message,
        userId: userId || null,
        actorName
      },
      {
        priority: priority === 1 || waitForSend === true ? 1 : 0,
        waitForSend: Boolean(waitForSend)
      }
    );
    return res.json({
      status: "success",
      id: result.id,
      simulated: result.simulated,
      queued: result.queued,
      sent: result.sent,
      queuePosition: result.queuePosition,
      estimatedWaitSeconds: result.estimatedWaitSeconds,
      maxPerMinute: result.maxPerMinute,
      message: result.message
    });
  } catch (err) {
    const isValidation = /invalid|required|under \d+/i.test(err.message || "");
    return res.status(isValidation ? 400 : 500).json({
      status: "error",
      message: `Email failed: ${err.message}`
    });
  }
});
router.post("/send-email-batch", async (req, res) => {
  try {
    const { emails, actorName } = req.body;
    if (!Array.isArray(emails) || emails.length === 0) {
      return res.status(400).json({ status: "error", message: "A non-empty emails array is required" });
    }
    const result = await enqueueEmailBatch(emails, { actorName });
    return res.json({
      status: "success",
      queued: result.queued,
      simulated: result.simulated,
      simulatedMode: result.simulatedMode,
      estimatedSeconds: result.estimatedSeconds,
      maxPerMinute: result.maxPerMinute,
      message: result.message
    });
  } catch (err) {
    const isValidation = /invalid|required|exceeds|under \d+/i.test(err.message || "");
    return res.status(isValidation ? 400 : 500).json({
      status: "error",
      message: err.message || "Failed to queue email batch"
    });
  }
});
router.get("/email-queue/status", async (_req, res) => {
  try {
    const status = await getEmailQueueStatus();
    return res.json({ status: "success", data: status, maxPerMinute: EMAIL_RATE_LIMIT_MAX_PER_MINUTE });
  } catch (err) {
    return res.status(500).json({ status: "error", message: err.message });
  }
});
router.post("/email-queue/cancel", async (_req, res) => {
  try {
    const cancelled = await cancelPendingEmails();
    return res.json({
      status: "success",
      cancelled,
      message: cancelled > 0 ? `Cancelled ${cancelled} pending queued email(s).` : "No pending queued emails to cancel."
    });
  } catch (err) {
    return res.status(500).json({ status: "error", message: err.message });
  }
});
router.post("/settings", async (req, res) => {
  try {
    const newSettings = req.body;
    const db = await getDb();
    db.run("BEGIN TRANSACTION;");
    try {
      if (newSettings.calendarFeedUrl !== void 0) {
        if (typeof newSettings.calendarFeedUrl === "string" && newSettings.calendarFeedUrl.trim()) {
          newSettings.calendarFeedUrl = normalizeCalendarUrl(newSettings.calendarFeedUrl);
        }
        clearFeedCache();
      }
      for (const [key, value] of Object.entries(newSettings)) {
        const valStr = typeof value === "boolean" ? value ? "1" : "0" : String(value ?? "");
        db.run("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)", [key, valStr]);
      }
      if (newSettings.masterAccountName) {
        db.run("UPDATE users SET name = ? WHERE id = 'system_master_account'", [String(newSettings.masterAccountName).trim()]);
      }
      addAuditLog2(db, "UPDATE_SETTINGS", "Admin", null, "System settings updated");
      db.run("COMMIT;");
      persistDb();
      return res.json({ status: "success" });
    } catch (innerErr) {
      db.run("ROLLBACK;");
      throw innerErr;
    }
  } catch (err) {
    return res.status(500).json({ status: "error", message: err.message });
  }
});
router.post("/payments/square/test-connection", async (req, res) => {
  try {
    const db = await getDb();
    let { squareAccessToken, squareLocationId, squareEnvironment } = req.body || {};
    if (!squareAccessToken) {
      const row = queryOne(db, "SELECT value FROM settings WHERE key = 'squareAccessToken'");
      squareAccessToken = row?.value || "";
    }
    if (!squareLocationId) {
      const row = queryOne(db, "SELECT value FROM settings WHERE key = 'squareLocationId'");
      squareLocationId = row?.value || "";
    }
    if (!squareEnvironment) {
      const row = queryOne(db, "SELECT value FROM settings WHERE key = 'squareEnvironment'");
      squareEnvironment = row?.value || "sandbox";
    }
    if (!squareAccessToken?.trim() || !squareLocationId?.trim()) {
      return res.status(400).json({
        status: "error",
        message: "Square Access Token and Location ID are required. Please supply them in Settings."
      });
    }
    const env = squareEnvironment === "production" ? "production" : "sandbox";
    const baseUrl = env === "production" ? "https://connect.squareup.com" : "https://connect.squareupsandbox.com";
    if (env === "sandbox" && (squareAccessToken.includes("demo") || squareLocationId.includes("demo"))) {
      return res.json({
        status: "success",
        simulated: true,
        environment: "sandbox",
        locationName: "Main Campus (Sandbox Demo)",
        merchantName: "LedgerSystem Demo Booster Club",
        currency: "USD",
        statusText: "ACTIVE",
        message: "Square Sandbox connection verified successfully (Demo Mode)."
      });
    }
    const squareRes = await fetch(`${baseUrl}/v2/locations/${encodeURIComponent(squareLocationId.trim())}`, {
      method: "GET",
      headers: {
        "Authorization": `Bearer ${squareAccessToken.trim()}`,
        "Square-Version": "2024-01-18",
        "Content-Type": "application/json"
      }
    });
    const data = await squareRes.json();
    if (!squareRes.ok) {
      const errorDetail = data.errors?.map((e) => e.detail || e.category || e.code).join("; ") || "Failed to authenticate with Square API. Please check your Access Token and Location ID.";
      return res.status(400).json({
        status: "error",
        message: errorDetail
      });
    }
    const loc = data.location;
    return res.json({
      status: "success",
      environment: env,
      locationId: loc?.id,
      locationName: loc?.name || "Main Location",
      merchantName: loc?.business_name || loc?.name || "Square Merchant",
      currency: loc?.currency || "USD",
      statusText: loc?.status || "ACTIVE",
      message: `Connected successfully to Square merchant "${loc?.business_name || loc?.name}" (${env} mode).`
    });
  } catch (err) {
    return res.status(500).json({
      status: "error",
      message: `Square connection test failed: ${err.message}`
    });
  }
});
router.post("/payments/square/process", async (req, res) => {
  try {
    const {
      userId,
      studentId,
      studentName,
      description,
      amount,
      sourceId,
      buyerEmail,
      buyerName
    } = req.body;
    if (!studentId || typeof studentId !== "string" || !studentId.trim() || studentId === "unknown" || studentId === "null" || studentId === "undefined") {
      return res.status(400).json({
        status: "error",
        message: "Square payments can be credited only to a specific student, not to a general user account. Please select or specify a valid student."
      });
    }
    if (!userId || !studentName?.trim() || !description?.trim()) {
      return res.status(400).json({
        status: "error",
        message: "Student Name and Description of Payment are required to properly credit this transaction."
      });
    }
    const numAmount = parseFloat(amount);
    if (isNaN(numAmount) || numAmount <= 0) {
      return res.status(400).json({
        status: "error",
        message: "A valid payment amount greater than $0.00 is required."
      });
    }
    if (!sourceId) {
      return res.status(400).json({
        status: "error",
        message: "Payment card token (sourceId) is required."
      });
    }
    const db = await getDb();
    const userRow = queryOne(db, "SELECT id, name, email, is_admin FROM users WHERE id = ?", [userId]);
    if (!userRow) {
      return res.status(404).json({ status: "error", message: "User account not found." });
    }
    const studentRow = queryOne(db, "SELECT id, name, user_id FROM students WHERE id = ?", [studentId.trim()]);
    if (!studentRow) {
      return res.status(400).json({
        status: "error",
        message: "Square payments can be credited only to a specific student, not to a general user account. The specified student was not found in the student ledger."
      });
    }
    if (studentRow.user_id && studentRow.user_id !== userId && !userRow.is_admin) {
      return res.status(403).json({
        status: "error",
        message: "Unauthorized: You can only process payments for students registered under your account."
      });
    }
    const settingRows = queryAll(db, "SELECT key, value FROM settings WHERE key IN ('squareAccessToken', 'squareLocationId', 'squareEnvironment', 'squareCurrency', 'masterAccountEnabled', 'masterAccountMirroring', 'masterAccountName')");
    const settingsMap = {};
    settingRows.forEach((r) => {
      settingsMap[r.key] = r.value;
    });
    const squareAccessToken = settingsMap["squareAccessToken"] || "";
    const squareLocationId = settingsMap["squareLocationId"] || "";
    const squareEnvironment = settingsMap["squareEnvironment"] || "sandbox";
    const squareCurrency = settingsMap["squareCurrency"] || "USD";
    const isMasterEnabled = settingsMap["masterAccountEnabled"] === "1";
    const isMirroringEnabled = settingsMap["masterAccountMirroring"] !== void 0 ? settingsMap["masterAccountMirroring"] === "1" : true;
    if (!squareAccessToken.trim() || !squareLocationId.trim()) {
      return res.status(400).json({
        status: "error",
        message: "Square Payments API credentials are not configured. Please contact the treasurer to supply credentials in Settings."
      });
    }
    const env = squareEnvironment === "production" ? "production" : "sandbox";
    const baseUrl = env === "production" ? "https://connect.squareup.com" : "https://connect.squareupsandbox.com";
    let squarePaymentId = `sq_pay_${Date.now()}`;
    let receiptUrl = null;
    let cardBrand = "Card";
    let last4 = "1111";
    const isSimulatedSandbox = env === "sandbox" && (squareAccessToken.includes("demo") || squareLocationId.includes("demo") || sourceId === "cnon:card-nonce-ok-demo");
    if (!isSimulatedSandbox) {
      const idempotencyKey = crypto.randomUUID();
      const amountInCents = Math.round(numAmount * 100);
      const note = `Student: ${studentName.trim()} | ${description.trim()}`.substring(0, 500);
      const squareRes = await fetch(`${baseUrl}/v2/payments`, {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${squareAccessToken.trim()}`,
          "Square-Version": "2024-01-18",
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          idempotency_key: idempotencyKey,
          source_id: sourceId,
          amount_money: {
            amount: amountInCents,
            currency: squareCurrency
          },
          location_id: squareLocationId.trim(),
          autocomplete: true,
          buyer_email_address: buyerEmail || userRow.email || void 0,
          note,
          reference_id: `STU_${studentId}`
        })
      });
      const squareData = await squareRes.json();
      if (!squareRes.ok) {
        if (env === "sandbox" && (squareData.errors?.some((e) => e.code === "UNAUTHORIZED" || e.code === "NOT_FOUND") && sourceId.startsWith("cnon:"))) {
          squarePaymentId = `sq_sandbox_${Date.now()}`;
          receiptUrl = `https://squareup.com/receipt/preview/${squarePaymentId}`;
          cardBrand = "VISA (Sandbox)";
          last4 = "1111";
        } else {
          const errMsg = squareData.errors?.map((e) => e.detail || e.category || e.code).join("; ") || "Square payment processing failed";
          return res.status(400).json({ status: "error", message: errMsg });
        }
      } else {
        const payment = squareData.payment;
        squarePaymentId = payment?.id || squarePaymentId;
        receiptUrl = payment?.receipt_url || null;
        cardBrand = payment?.card_details?.card?.card_brand || "Card";
        last4 = payment?.card_details?.card?.last_4 || "XXXX";
      }
    } else {
      squarePaymentId = `sq_demo_${Date.now()}`;
      receiptUrl = `https://squareup.com/receipt/preview/${squarePaymentId}`;
      cardBrand = "VISA (Sandbox Demo)";
      last4 = "1111";
    }
    const txId = `tx_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const effectiveStudentName = studentRow.name || studentName.trim();
    const effectiveDescription = description.trim();
    const txDesc = `Square Online Payment: ${effectiveDescription} (Student: ${effectiveStudentName})`;
    const entity = `Square Ref: ${squarePaymentId}`;
    db.run("BEGIN TRANSACTION;");
    try {
      db.run(
        `INSERT INTO transactions
         (id, user_id, student_id, type, amount, date, description, category, entity, receipt_url, original_tx_id, created_by, last_modified_by, last_modified_at)
         VALUES (?, ?, ?, 'credit', ?, ?, ?, 'Payment', ?, ?, NULL, 'Square Payments API', 'Square Payments API', ?)`,
        [
          txId,
          userId,
          studentRow.id,
          numAmount,
          now,
          txDesc,
          entity,
          receiptUrl,
          now
        ]
      );
      if (isMasterEnabled && isMirroringEnabled) {
        const masterTxId = `${txId}_master`;
        const masterDesc = `Square Online Payment: ${effectiveDescription} from ${effectiveStudentName}`;
        db.run(
          `INSERT INTO transactions
           (id, user_id, student_id, type, amount, date, description, category, entity, receipt_url, original_tx_id, created_by, last_modified_by, last_modified_at)
           VALUES (?, 'system_master_account', ?, 'credit', ?, ?, ?, 'Fees', ?, NULL, ?, 'Square Payments API', 'Square Payments API', ?)`,
          [
            masterTxId,
            studentRow.id,
            numAmount,
            now,
            masterDesc,
            effectiveStudentName,
            txId,
            now
          ]
        );
      }
      const actorName = buyerName || userRow.name || "Student/Parent";
      addAuditLog2(
        db,
        "SQUARE_ONLINE_PAYMENT",
        actorName,
        userId,
        `Square Online Payment of $${numAmount.toFixed(2)} received and credited strictly to student ${effectiveStudentName} (Student ID: ${studentRow.id}, ${effectiveDescription}). Square Payment ID: ${squarePaymentId}`
      );
      db.run("COMMIT;");
      persistDb();
      return res.json({
        status: "success",
        transactionId: txId,
        squarePaymentId,
        receiptUrl,
        amount: numAmount,
        studentId: studentRow.id,
        studentName: effectiveStudentName,
        description: effectiveDescription,
        date: now,
        cardDetails: { brand: cardBrand, last4 },
        message: `Payment of $${numAmount.toFixed(2)} for ${effectiveStudentName} processed successfully.`
      });
    } catch (dbErr) {
      db.run("ROLLBACK;");
      throw dbErr;
    }
  } catch (err) {
    return res.status(500).json({
      status: "error",
      message: `Failed to process payment: ${err.message}`
    });
  }
});
var PUBLIC_PAY_RATE_LIMIT_WINDOW_MS = 15 * 60 * 1e3;
var PUBLIC_PAY_RATE_LIMIT_MAX = 15;
var publicPayRateBuckets = /* @__PURE__ */ new Map();
function checkPublicPaymentRateLimit(clientKey) {
  const now = Date.now();
  const cutoff = now - PUBLIC_PAY_RATE_LIMIT_WINDOW_MS;
  if (publicPayRateBuckets.size > 500) {
    for (const [k, timestamps] of publicPayRateBuckets.entries()) {
      const kept = timestamps.filter((ts) => ts > cutoff);
      if (kept.length === 0) publicPayRateBuckets.delete(k);
      else publicPayRateBuckets.set(k, kept);
    }
  }
  const recent = (publicPayRateBuckets.get(clientKey) || []).filter((ts) => ts > cutoff);
  if (recent.length >= PUBLIC_PAY_RATE_LIMIT_MAX) {
    const oldest = recent[0];
    const retryAfterSec = Math.max(1, Math.ceil((oldest + PUBLIC_PAY_RATE_LIMIT_WINDOW_MS - now) / 1e3));
    publicPayRateBuckets.set(clientKey, recent);
    return { allowed: false, retryAfterSec };
  }
  recent.push(now);
  publicPayRateBuckets.set(clientKey, recent);
  return { allowed: true, retryAfterSec: 0 };
}
function sanitizePublicPaymentUrl(rawUrl) {
  const trimmed = (rawUrl || "").trim();
  if (!trimmed) return "";
  const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return "";
    }
    return parsed.toString();
  } catch {
    return "";
  }
}
router.get("/payments/public-config", async (_req, res) => {
  try {
    const db = await getDb();
    const settingRows = queryAll(
      db,
      `SELECT key, value FROM settings WHERE key IN (
        'title', 'logo', 'titleFont', 'colorTheme', 'themeStyle', 'schoolYearStart',
        'paymentMethod', 'paymentUrl',
        'squareApplicationId', 'squareLocationId', 'squareAccessToken', 'squareEnvironment', 'squareCurrency'
      )`
    );
    const settingsMap = {};
    for (const row of settingRows) {
      settingsMap[row.key] = row.value;
    }
    let logoUrl = "/default-logo.svg";
    const rawLogo = settingsMap["logo"];
    if (rawLogo && typeof rawLogo === "string") {
      if (rawLogo.startsWith("/api/logo/")) {
        const fn = path3.basename(rawLogo.replace("/api/logo/", ""));
        const resolved = path3.resolve(LOGOS_DIR, fn);
        if (resolved.startsWith(LOGOS_DIR + path3.sep) && fs3.existsSync(resolved)) {
          logoUrl = `/api/logo/${encodeURIComponent(fn)}`;
        }
      } else if (rawLogo === "/default-logo.svg") {
        logoUrl = "/default-logo.svg";
      }
    }
    const paymentMethod = settingsMap["paymentMethod"] === "square" ? "square" : "url";
    const squareApplicationId = (settingsMap["squareApplicationId"] || "").trim();
    const squareLocationId = (settingsMap["squareLocationId"] || "").trim();
    const hasSquareAccessToken = Boolean((settingsMap["squareAccessToken"] || "").trim());
    const squareEnvironment = settingsMap["squareEnvironment"] === "production" ? "production" : "sandbox";
    const squareCurrency = (settingsMap["squareCurrency"] || "USD").trim() || "USD";
    const squareEnabled = paymentMethod === "square" && Boolean(squareApplicationId) && Boolean(squareLocationId) && hasSquareAccessToken;
    const safePaymentUrl = sanitizePublicPaymentUrl(settingsMap["paymentUrl"] || "");
    const currentSchoolYearStart = settingsMap["schoolYearStart"] || "08-01";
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
    const students = rawStudents.map((s) => ({
      id: String(s.id),
      name: String(s.name),
      section: s.section ? String(s.section) : void 0,
      graduationYear: s.graduationYear ? Number(s.graduationYear) : void 0,
      schoolLevel: computeStudentSchoolLevel(s.graduationYear, void 0, currentSchoolYearStart)
    }));
    return res.json({
      status: "success",
      branding: {
        title: settingsMap["title"] || "LedgerSystem",
        logo: logoUrl,
        titleFont: settingsMap["titleFont"] || "Inter",
        colorTheme: settingsMap["colorTheme"] || "blue",
        themeStyle: settingsMap["themeStyle"] || "classic"
      },
      payment: {
        paymentMethod,
        paymentUrl: paymentMethod === "url" ? safePaymentUrl : "",
        squareEnabled,
        squareApplicationId: squareEnabled ? squareApplicationId : "",
        squareLocationId: squareEnabled ? squareLocationId : "",
        squareEnvironment,
        squareCurrency
      },
      students
    });
  } catch (err) {
    return res.status(500).json({
      status: "error",
      message: `Failed to load public payment configuration: ${err.message}`
    });
  }
});
router.post("/payments/public/process", async (req, res) => {
  try {
    const clientIp = (typeof req.headers["x-forwarded-for"] === "string" ? req.headers["x-forwarded-for"].split(",")[0].trim() : "") || req.ip || "unknown";
    const rateCheck = checkPublicPaymentRateLimit(clientIp);
    if (!rateCheck.allowed) {
      return res.status(429).json({
        status: "error",
        message: `Too many payment attempts. Please try again in ${Math.ceil(rateCheck.retryAfterSec / 60)} minute(s).`
      });
    }
    const {
      paymentType: rawPaymentType,
      studentId,
      description,
      amount,
      sourceId,
      buyerEmail,
      buyerName
    } = req.body || {};
    const paymentType = rawPaymentType === void 0 || rawPaymentType === null || rawPaymentType === "" ? "student" : String(rawPaymentType).trim().toLowerCase();
    if (paymentType !== "student" && paymentType !== "donation") {
      return res.status(400).json({
        status: "error",
        message: 'Invalid payment type. Must be "student" or "donation".'
      });
    }
    const isDonation = paymentType === "donation";
    if (!isDonation) {
      if (!studentId || typeof studentId !== "string" || !studentId.trim() || studentId === "unknown" || studentId === "null" || studentId === "undefined") {
        return res.status(400).json({
          status: "error",
          message: "Please select a valid student before submitting payment."
        });
      }
    }
    const trimmedDescription = typeof description === "string" && description.trim() ? description.trim() : isDonation ? "General Donation" : "";
    if (!trimmedDescription || trimmedDescription.length > 200) {
      return res.status(400).json({
        status: "error",
        message: "A payment description (1\u2013200 characters) is required so the treasurer can allocate your payment."
      });
    }
    const parsedAmount = typeof amount === "number" ? amount : parseFloat(String(amount));
    if (!Number.isFinite(parsedAmount) || parsedAmount < 0.5 || parsedAmount > 25e3) {
      return res.status(400).json({
        status: "error",
        message: "Payment amount must be between $0.50 and $25,000.00."
      });
    }
    const numAmount = Math.round(parsedAmount * 100) / 100;
    if (!sourceId || typeof sourceId !== "string" || !sourceId.trim() || sourceId.length > 500) {
      return res.status(400).json({
        status: "error",
        message: "A valid payment card token is required."
      });
    }
    const cleanBuyerName = typeof buyerName === "string" ? buyerName.trim().slice(0, 120) : "";
    const cleanBuyerEmail = typeof buyerEmail === "string" ? buyerEmail.trim().slice(0, 160) : "";
    if (cleanBuyerEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanBuyerEmail)) {
      return res.status(400).json({
        status: "error",
        message: "Please enter a valid receipt email address or leave it blank."
      });
    }
    const db = await getDb();
    let studentRow = null;
    let userRow = null;
    if (!isDonation) {
      studentRow = queryOne(
        db,
        `SELECT id, name, user_id, COALESCE(is_inactive, 0) as is_inactive
         FROM students
         WHERE id = ?`,
        [studentId.trim()]
      );
      if (!studentRow || studentRow.is_inactive === 1 || !studentRow.user_id || studentRow.user_id === "system_master_account") {
        return res.status(404).json({
          status: "error",
          message: "The selected student account could not be found or is inactive."
        });
      }
      userRow = queryOne(db, "SELECT id, name, email FROM users WHERE id = ?", [studentRow.user_id]);
      if (!userRow) {
        return res.status(404).json({
          status: "error",
          message: "The associated family ledger account was not found."
        });
      }
    }
    const settingRows = queryAll(
      db,
      `SELECT key, value FROM settings WHERE key IN (
        'paymentMethod', 'squareAccessToken', 'squareLocationId', 'squareEnvironment',
        'squareCurrency', 'masterAccountEnabled', 'masterAccountMirroring', 'masterAccountName'
      )`
    );
    const settingsMap = {};
    settingRows.forEach((r) => {
      settingsMap[r.key] = r.value;
    });
    if (settingsMap["paymentMethod"] !== "square") {
      return res.status(400).json({
        status: "error",
        message: "Direct card checkout is not currently enabled. Please use the configured payment link."
      });
    }
    const squareAccessToken = (settingsMap["squareAccessToken"] || "").trim();
    const squareLocationId = (settingsMap["squareLocationId"] || "").trim();
    const squareEnvironment = settingsMap["squareEnvironment"] === "production" ? "production" : "sandbox";
    const squareCurrency = (settingsMap["squareCurrency"] || "USD").trim() || "USD";
    const isMasterEnabled = settingsMap["masterAccountEnabled"] === "1";
    const isMirroringEnabled = settingsMap["masterAccountMirroring"] !== void 0 ? settingsMap["masterAccountMirroring"] === "1" : true;
    const effectiveMasterName = (settingsMap["masterAccountName"] || "Master Account").trim() || "Master Account";
    if (!squareAccessToken || !squareLocationId) {
      return res.status(400).json({
        status: "error",
        message: "Square Payments API credentials are not configured yet. Please contact the treasurer."
      });
    }
    const baseUrl = squareEnvironment === "production" ? "https://connect.squareup.com" : "https://connect.squareupsandbox.com";
    let squarePaymentId = isDonation ? `sq_don_${Date.now()}` : `sq_pub_${Date.now()}`;
    let receiptUrl = null;
    let cardBrand = "Card";
    let last4 = "1111";
    const effectiveStudentName = studentRow ? String(studentRow.name) : "";
    const isSimulatedSandbox = squareEnvironment === "sandbox" && (squareAccessToken.includes("demo") || squareLocationId.includes("demo") || sourceId === "cnon:card-nonce-ok-demo");
    if (!isSimulatedSandbox) {
      const idempotencyKey = crypto.randomUUID();
      const amountInCents = Math.round(numAmount * 100);
      const note = isDonation ? `Public Donation | ${trimmedDescription}${cleanBuyerName ? ` | Donor: ${cleanBuyerName}` : ""}`.substring(0, 500) : `Public Payment | Student: ${effectiveStudentName} | ${trimmedDescription}`.substring(0, 500);
      const squareRes = await fetch(`${baseUrl}/v2/payments`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${squareAccessToken}`,
          "Square-Version": "2024-01-18",
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          idempotency_key: idempotencyKey,
          source_id: sourceId.trim(),
          amount_money: {
            amount: amountInCents,
            currency: squareCurrency
          },
          location_id: squareLocationId,
          autocomplete: true,
          buyer_email_address: cleanBuyerEmail || void 0,
          note,
          reference_id: isDonation ? "PUBLIC_DONATION" : `STU_${studentRow.id}`
        })
      });
      const squareData = await squareRes.json();
      if (!squareRes.ok) {
        if (squareEnvironment === "sandbox" && squareData.errors?.some((e) => e.code === "UNAUTHORIZED" || e.code === "NOT_FOUND") && sourceId.startsWith("cnon:")) {
          squarePaymentId = `sq_sandbox_${Date.now()}`;
          receiptUrl = `https://squareup.com/receipt/preview/${squarePaymentId}`;
          cardBrand = "VISA (Sandbox)";
          last4 = "1111";
        } else {
          const errMsg = squareData.errors?.map((e) => e.detail || e.category || e.code).join("; ") || "Square payment processing failed";
          return res.status(400).json({ status: "error", message: errMsg });
        }
      } else {
        const payment = squareData.payment;
        squarePaymentId = payment?.id || squarePaymentId;
        receiptUrl = payment?.receipt_url || null;
        cardBrand = payment?.card_details?.card?.card_brand || "Card";
        last4 = payment?.card_details?.card?.last_4 || "XXXX";
      }
    } else {
      squarePaymentId = `sq_demo_${Date.now()}`;
      receiptUrl = `https://squareup.com/receipt/preview/${squarePaymentId}`;
      cardBrand = "VISA (Sandbox Demo)";
      last4 = "1111";
    }
    const now = (/* @__PURE__ */ new Date()).toISOString();
    if (isDonation) {
      let donationTxId = null;
      const actorName = cleanBuyerName || "Public Donor";
      db.run("BEGIN TRANSACTION;");
      try {
        if (isMasterEnabled) {
          const masterRow = queryOne(db, "SELECT id FROM users WHERE id = 'system_master_account'");
          if (!masterRow) {
            db.run(
              `INSERT OR REPLACE INTO users (id, name, email, phone_number, password_hash, is_admin, requires_password_change, created_at)
               VALUES (?, ?, ?, ?, ?, 0, 0, ?)`,
              ["system_master_account", effectiveMasterName, "master@ledger.internal", null, "LOCKED_SYSTEM_ACCOUNT", now]
            );
          }
          donationTxId = `tx_don_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
          const donorSuffix = cleanBuyerName ? ` from ${cleanBuyerName}` : "";
          const donationDesc = `Public Donation: ${trimmedDescription}${donorSuffix} [Square Ref: ${squarePaymentId}]`;
          db.run(
            `INSERT INTO transactions
             (id, user_id, student_id, type, amount, date, description, category, entity, receipt_url, original_tx_id, created_by, last_modified_by, last_modified_at)
             VALUES (?, 'system_master_account', NULL, 'credit', ?, ?, ?, 'Donation', ?, ?, NULL, 'Public Payment Portal', 'Public Payment Portal', ?)`,
            [
              donationTxId,
              numAmount,
              now,
              donationDesc,
              cleanBuyerName || "Public Donor",
              receiptUrl,
              now
            ]
          );
        }
        addAuditLog2(
          db,
          "PUBLIC_SQUARE_DONATION",
          actorName,
          null,
          `Public Donation of $${numAmount.toFixed(2)} received (${trimmedDescription}). Not credited to any student account.${isMasterEnabled ? " Recorded to Master Account." : ""} Square Payment ID: ${squarePaymentId}${cleanBuyerEmail ? ` | Receipt Email: ${cleanBuyerEmail}` : ""}`
        );
        db.run("COMMIT;");
        persistDb();
        return res.json({
          status: "success",
          paymentType: "donation",
          transactionId: donationTxId,
          recordedToMasterAccount: isMasterEnabled,
          squarePaymentId,
          receiptUrl,
          amount: numAmount,
          studentId: null,
          studentName: null,
          description: trimmedDescription,
          date: now,
          cardDetails: { brand: cardBrand, last4 },
          message: `Thank you! Your donation of $${numAmount.toFixed(2)} has been received.`
        });
      } catch (dbErr) {
        db.run("ROLLBACK;");
        throw dbErr;
      }
    }
    const txId = `tx_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const payerSuffix = cleanBuyerName ? ` [Payer: ${cleanBuyerName}]` : "";
    const txDesc = `Public Online Payment: ${trimmedDescription} (Student: ${effectiveStudentName})${payerSuffix}`;
    const entity = `Square Ref: ${squarePaymentId}`;
    db.run("BEGIN TRANSACTION;");
    try {
      db.run(
        `INSERT INTO transactions
         (id, user_id, student_id, type, amount, date, description, category, entity, receipt_url, original_tx_id, created_by, last_modified_by, last_modified_at)
         VALUES (?, ?, ?, 'credit', ?, ?, ?, 'Payment', ?, ?, NULL, 'Public Payment Portal', 'Public Payment Portal', ?)`,
        [
          txId,
          userRow.id,
          studentRow.id,
          numAmount,
          now,
          txDesc,
          entity,
          receiptUrl,
          now
        ]
      );
      if (isMasterEnabled && isMirroringEnabled) {
        const masterTxId = `${txId}_master`;
        const masterDesc = `Public Online Payment: ${trimmedDescription} from ${effectiveStudentName}`;
        db.run(
          `INSERT INTO transactions
           (id, user_id, student_id, type, amount, date, description, category, entity, receipt_url, original_tx_id, created_by, last_modified_by, last_modified_at)
           VALUES (?, 'system_master_account', ?, 'credit', ?, ?, ?, 'Fees', ?, NULL, ?, 'Public Payment Portal', 'Public Payment Portal', ?)`,
          [
            masterTxId,
            studentRow.id,
            numAmount,
            now,
            masterDesc,
            effectiveStudentName,
            txId,
            now
          ]
        );
      }
      const actorName = cleanBuyerName || "Public Payer";
      addAuditLog2(
        db,
        "PUBLIC_SQUARE_PAYMENT",
        actorName,
        userRow.id,
        `Public Payment Portal credit of $${numAmount.toFixed(2)} for student ${effectiveStudentName} (Student ID: ${studentRow.id}, ${trimmedDescription}). Square Payment ID: ${squarePaymentId}${cleanBuyerEmail ? ` | Receipt Email: ${cleanBuyerEmail}` : ""}`
      );
      db.run("COMMIT;");
      persistDb();
      return res.json({
        status: "success",
        paymentType: "student",
        transactionId: txId,
        squarePaymentId,
        receiptUrl,
        amount: numAmount,
        studentId: studentRow.id,
        studentName: effectiveStudentName,
        description: trimmedDescription,
        date: now,
        cardDetails: { brand: cardBrand, last4 },
        message: `Payment of $${numAmount.toFixed(2)} for ${effectiveStudentName} processed successfully.`
      });
    } catch (dbErr) {
      db.run("ROLLBACK;");
      throw dbErr;
    }
  } catch (err) {
    return res.status(500).json({
      status: "error",
      message: `Failed to process public payment: ${err.message}`
    });
  }
});
router.post("/categories", async (req, res) => {
  try {
    const { name, type } = req.body;
    if (!name || !type) {
      return res.status(400).json({ status: "error", message: "Name and type required" });
    }
    const db = await getDb();
    const id = `cat_${Date.now()}`;
    db.run("INSERT OR IGNORE INTO categories (id, name, type) VALUES (?, ?, ?)", [id, name.trim(), type]);
    persistDb();
    return res.json({ status: "success" });
  } catch (err) {
    return res.status(500).json({ status: "error", message: err.message });
  }
});
router.delete("/categories/:name", async (req, res) => {
  try {
    const { name } = req.params;
    const db = await getDb();
    db.run("BEGIN TRANSACTION;");
    try {
      db.run("DELETE FROM categories WHERE name = ?", [name]);
      db.run("UPDATE transactions SET category = 'Uncategorized' WHERE category = ?", [name]);
      db.run("COMMIT;");
      persistDb();
      return res.json({ status: "success" });
    } catch (innerErr) {
      db.run("ROLLBACK;");
      throw innerErr;
    }
  } catch (err) {
    return res.status(500).json({ status: "error", message: err.message });
  }
});
router.get("/audit/logs", async (_req, res) => {
  try {
    const db = await getDb();
    const logs = queryAll(db, "SELECT * FROM audit_logs ORDER BY timestamp DESC LIMIT 100");
    return res.json({ status: "success", logs });
  } catch (err) {
    return res.status(500).json({ status: "error", message: err.message });
  }
});
router.get("/system/health", async (_req, res) => {
  try {
    const db = await getDb();
    const userCount = queryOne(db, "SELECT COUNT(*) as count FROM users")?.count || 0;
    const studentCount = queryOne(db, "SELECT COUNT(*) as count FROM students")?.count || 0;
    const txCount = queryOne(db, "SELECT COUNT(*) as count FROM transactions")?.count || 0;
    const auditCount = queryOne(db, "SELECT COUNT(*) as count FROM audit_logs")?.count || 0;
    return res.json({
      status: "success",
      stats: {
        users: userCount,
        students: studentCount,
        transactions: txCount,
        auditLogs: auditCount,
        databaseEngine: "SQLite (WebAssembly relational)",
        uptime: process.uptime()
      }
    });
  } catch (err) {
    return res.status(500).json({ status: "error", message: err.message });
  }
});
router.get("/calendar/events", async (req, res) => {
  try {
    const db = await getDb();
    const rows = queryAll(db, "SELECT key, value FROM settings WHERE key IN ('calendarFeedUrl', 'calendarName', 'title')");
    const map = {};
    rows.forEach((r) => {
      map[r.key] = r.value;
    });
    const feedUrl = map["calendarFeedUrl"]?.trim();
    if (!feedUrl) {
      return res.json({
        status: "success",
        configured: false,
        calendarName: map["calendarName"] || map["title"] || "Organization Calendar",
        events: [],
        totalCount: 0
      });
    }
    const forceRefresh = req.query.force === "true";
    const { result } = await fetchCalendarFeed(feedUrl, { forceRefresh });
    return res.json({
      status: "success",
      configured: true,
      feedUrl,
      calendarName: map["calendarName"] || result.calendarName || map["title"] || "Organization Calendar",
      calendarDescription: result.calendarDescription,
      timezone: result.timezone,
      isFreeBusy: result.isFreeBusy,
      events: result.events,
      totalCount: result.totalCount,
      fetchedAt: result.fetchedAt
    });
  } catch (err) {
    return res.status(500).json({
      status: "error",
      message: `Failed to fetch calendar feed: ${err.message}`
    });
  }
});
router.post("/calendar/test-feed", async (req, res) => {
  try {
    const { url } = req.body || {};
    if (!url || typeof url !== "string" || !url.trim()) {
      return res.status(400).json({ status: "error", message: "Calendar feed URL is required" });
    }
    const cleanUrl = normalizeCalendarUrl(url);
    const { result } = await fetchCalendarFeed(cleanUrl, { forceRefresh: true });
    return res.json({
      status: "success",
      calendarName: result.calendarName,
      calendarDescription: result.calendarDescription,
      timezone: result.timezone,
      isFreeBusy: result.isFreeBusy,
      totalCount: result.totalCount,
      sampleEvents: result.events.slice(0, 5),
      message: `Connected successfully! Found ${result.totalCount} calendar events.`
    });
  } catch (err) {
    return res.status(400).json({
      status: "error",
      message: `Could not load calendar feed: ${err.message}`
    });
  }
});
router.get("/calendar/export.ics", async (_req, res) => {
  try {
    const db = await getDb();
    const row = queryOne(db, "SELECT value FROM settings WHERE key = 'calendarFeedUrl'");
    const feedUrl = row?.value?.trim();
    if (!feedUrl) {
      return res.status(404).send("No calendar feed URL configured");
    }
    const { rawIcs } = await fetchCalendarFeed(feedUrl);
    res.setHeader("Content-Type", "text/calendar; charset=utf-8");
    res.setHeader("Content-Disposition", 'attachment; filename="calendar.ics"');
    return res.send(rawIcs);
  } catch (err) {
    return res.status(500).send(`Failed to export calendar: ${err.message}`);
  }
});
var MAX_BACKUPS2 = 5;
function getBackupFilesList2() {
  if (!fs3.existsSync(BACKUPS_DIR3)) fs3.mkdirSync(BACKUPS_DIR3, { recursive: true });
  const files = fs3.readdirSync(BACKUPS_DIR3).filter((f) => f.endsWith(".sqlite") || f.endsWith(".db") || f.endsWith(".sqlite3")).map((f) => {
    const fullPath = path3.join(BACKUPS_DIR3, f);
    const stat = fs3.statSync(fullPath);
    return {
      filename: f,
      size: stat.size,
      date: stat.mtime.toISOString(),
      mtime: stat.mtime.getTime()
    };
  });
  files.sort((a, b) => b.mtime - a.mtime);
  return files;
}
function enforceMaxBackupsLimit2() {
  const files = getBackupFilesList2();
  const pruned = [];
  while (files.length > MAX_BACKUPS2) {
    const oldest = files.pop();
    if (oldest) {
      try {
        const p = path3.join(BACKUPS_DIR3, oldest.filename);
        if (fs3.existsSync(p)) fs3.unlinkSync(p);
        pruned.push(oldest.filename);
      } catch (err) {
        console.error(`Failed to delete pruned backup ${oldest.filename}:`, err);
      }
    }
  }
  return pruned;
}
router.post("/backup", async (req, res) => {
  try {
    const db = await getDb();
    persistDb();
    const d = /* @__PURE__ */ new Date();
    const pad = (n) => String(n).padStart(2, "0");
    const dateStr = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`;
    const backupName = `ledger_backup_${dateStr}.sqlite`;
    const backupPath = path3.join(BACKUPS_DIR3, backupName);
    const data = db.export();
    fs3.writeFileSync(backupPath, Buffer.from(data));
    const pruned = enforceMaxBackupsLimit2();
    const actor = req.body?.authorName || "System Admin";
    addAuditLog2(
      db,
      "DATABASE_BACKUP_CREATE",
      actor,
      null,
      `Created database backup: ${backupName}${pruned.length > 0 ? ` (rotated out oldest: ${pruned.join(", ")})` : ""}`
    );
    persistDb();
    return res.json({
      status: "success",
      filename: backupName,
      size: data.byteLength,
      pruned,
      message: `Database backup created: ${backupName}`
    });
  } catch (err) {
    return res.status(500).json({ status: "error", message: err.message });
  }
});
router.get("/backup/schedule", async (_req, res) => {
  try {
    const info = await getScheduleMetadata();
    return res.json({ status: "success", schedule: info });
  } catch (err) {
    return res.status(500).json({ status: "error", message: err.message });
  }
});
router.post("/backup/trigger-auto", async (_req, res) => {
  try {
    const result = await executeAutomatedBackup("Manual Trigger of Weekly Auto-Backup");
    const schedule = await getScheduleMetadata();
    return res.json({
      status: "success",
      backup: result,
      schedule,
      message: `Automated backup snapshot created: ${result.filename}`
    });
  } catch (err) {
    return res.status(500).json({ status: "error", message: err.message });
  }
});
router.get("/backups", (_req, res) => {
  try {
    enforceMaxBackupsLimit2();
    const files = getBackupFilesList2().map(({ mtime, ...rest }) => rest);
    return res.json({ status: "success", backups: files, maxAllowed: MAX_BACKUPS2 });
  } catch (err) {
    return res.status(500).json({ status: "error", message: err.message });
  }
});
router.get("/backups/:filename/download", (req, res) => {
  try {
    const safeFilename = path3.basename(req.params.filename);
    const filePath = path3.join(BACKUPS_DIR3, safeFilename);
    if (!fs3.existsSync(filePath)) {
      return res.status(404).json({ status: "error", message: "Backup file not found" });
    }
    res.setHeader("Content-Disposition", `attachment; filename="${safeFilename}"`);
    res.setHeader("Content-Type", "application/x-sqlite3");
    return res.sendFile(filePath);
  } catch (err) {
    return res.status(500).json({ status: "error", message: err.message });
  }
});
router.delete("/backups/:filename", async (req, res) => {
  try {
    const safeFilename = path3.basename(req.params.filename);
    const filePath = path3.join(BACKUPS_DIR3, safeFilename);
    if (!fs3.existsSync(filePath)) {
      return res.status(404).json({ status: "error", message: "Backup file not found" });
    }
    fs3.unlinkSync(filePath);
    const db = await getDb();
    const actor = req.body?.authorName || "System Admin";
    addAuditLog2(db, "DATABASE_BACKUP_DELETE", actor, null, `Deleted backup snapshot: ${safeFilename}`);
    persistDb();
    return res.json({ status: "success", message: `Backup snapshot ${safeFilename} was deleted successfully.` });
  } catch (err) {
    return res.status(500).json({ status: "error", message: err.message });
  }
});
router.post("/backups/:filename/restore", async (req, res) => {
  try {
    const safeFilename = path3.basename(req.params.filename);
    const filePath = path3.join(BACKUPS_DIR3, safeFilename);
    if (!fs3.existsSync(filePath)) {
      return res.status(404).json({ status: "error", message: "Backup snapshot file not found" });
    }
    const fileBuffer = fs3.readFileSync(filePath);
    await restoreDbFromBuffer(fileBuffer);
    const db = await getDb();
    const actor = req.body?.authorName || "System Admin";
    addAuditLog2(db, "DATABASE_RESTORE_INPLACE", actor, null, `Restored database in-place from snapshot: ${safeFilename}`);
    persistDb();
    return res.json({ status: "success", message: `Database successfully restored from ${safeFilename}.` });
  } catch (err) {
    return res.status(500).json({ status: "error", message: err.message });
  }
});
router.post("/backup/upload-restore", uploadBackup.single("backupFile"), async (req, res) => {
  try {
    if (!req.file || !req.file.buffer) {
      return res.status(400).json({ status: "error", message: "No backup file provided for restore." });
    }
    await restoreDbFromBuffer(req.file.buffer);
    const d = /* @__PURE__ */ new Date();
    const pad = (n) => String(n).padStart(2, "0");
    const dateStr = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`;
    const cleanOrig = path3.basename(req.file.originalname).replace(/[^a-zA-Z0-9._-]/g, "_");
    const savedBackupName = `ledger_upload_${dateStr}_${cleanOrig}`;
    const backupPath = path3.join(BACKUPS_DIR3, savedBackupName);
    fs3.writeFileSync(backupPath, req.file.buffer);
    const pruned = enforceMaxBackupsLimit2();
    const db = await getDb();
    const actor = req.body?.authorName || "System Admin";
    addAuditLog2(
      db,
      "DATABASE_RESTORE_UPLOAD",
      actor,
      null,
      `Restored database from uploaded file: ${req.file.originalname} (archived as ${savedBackupName})`
    );
    persistDb();
    return res.json({
      status: "success",
      filename: savedBackupName,
      pruned,
      message: `Database successfully restored from ${req.file.originalname}.`
    });
  } catch (err) {
    return res.status(500).json({ status: "error", message: err.message });
  }
});
router.get("/reports/nl-status", (_req, res) => {
  return res.json({
    status: "success",
    available: isNaturalLanguageReportingAvailable()
  });
});
router.post("/reports/nl-query", async (req, res) => {
  try {
    const { query } = req.body || {};
    if (typeof query !== "string" || !query.trim()) {
      return res.status(400).json({
        status: "error",
        message: "Please enter a natural-language report query."
      });
    }
    const report = await generateNaturalLanguageReport(query);
    return res.json({
      status: "success",
      report
    });
  } catch (err) {
    const statusCode = typeof err?.statusCode === "number" && err.statusCode >= 400 && err.statusCode < 600 ? err.statusCode : 500;
    return res.status(statusCode).json({
      status: "error",
      message: err?.message || "Failed to generate natural-language report."
    });
  }
});
var VALID_ASSET_STATUSES = /* @__PURE__ */ new Set(["available", "checked_out", "maintenance", "retired"]);
var VALID_NON_CHECKED_OUT_STATUSES = /* @__PURE__ */ new Set(["available", "maintenance", "retired"]);
function buildPossessionsFromHistory(eventsAsc) {
  const possessions = [];
  for (const ev of eventsAsc) {
    if (ev.action === "checked_out") {
      possessions.push({
        studentId: ev.studentId || null,
        studentName: ev.studentName || "Unknown Student",
        userId: ev.userId || null,
        checkedOutAt: ev.timestamp,
        checkedInAt: null,
        conditionOut: ev.condition || null,
        conditionIn: null,
        checkoutNotes: ev.notes || null,
        checkinNotes: null,
        checkedOutBy: ev.actorName || null,
        checkedInBy: null
      });
    } else if (ev.action === "checked_in") {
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
function queryAssetsWithDetails(db, whereClause = "", params = []) {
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
  const assetIds = assets.map((a) => a.id);
  const placeholders = assetIds.map(() => "?").join(", ");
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
  const grouped = /* @__PURE__ */ new Map();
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
function releaseAssetsForStudentIds(db, studentIds, reason, actorName) {
  if (!studentIds || studentIds.length === 0) return;
  const now = (/* @__PURE__ */ new Date()).toISOString();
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
          actorName || "Admin",
          reason,
          a.condition || null,
          a.location || null,
          now
        ]
      );
    }
  }
}
function cleanOptionalText(val, maxLen) {
  if (val === void 0 || val === null) return null;
  const str = String(val).trim();
  if (!str) return null;
  return str.slice(0, maxLen);
}
function isValidIsoDateOnly(val) {
  return /^\d{4}-\d{2}-\d{2}$/.test(val);
}
router.get("/assets", async (req, res) => {
  try {
    const db = await getDb();
    const conditions = [];
    const params = [];
    const { status, location, category, studentId, userId } = req.query;
    if (typeof status === "string" && VALID_ASSET_STATUSES.has(status)) {
      conditions.push("a.status = ?");
      params.push(status);
    }
    if (typeof location === "string" && location.trim()) {
      if (location === "__unassigned__") {
        conditions.push("(a.location IS NULL OR TRIM(a.location) = '')");
      } else {
        conditions.push("a.location = ?");
        params.push(location.trim());
      }
    }
    if (typeof category === "string" && category.trim()) {
      conditions.push("a.category = ?");
      params.push(category.trim());
    }
    if (typeof studentId === "string" && studentId.trim()) {
      conditions.push("a.checked_out_student_id = ?");
      params.push(studentId.trim());
    }
    if (typeof userId === "string" && userId.trim()) {
      conditions.push("a.checked_out_user_id = ?");
      params.push(userId.trim());
    }
    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
    const assets = queryAssetsWithDetails(db, whereClause, params);
    return res.json({ status: "success", assets });
  } catch (err) {
    return res.status(500).json({ status: "error", message: err.message });
  }
});
router.get("/assets/:id/history", async (req, res) => {
  try {
    const { id } = req.params;
    const db = await getDb();
    const asset = queryOne(db, "SELECT id FROM assets WHERE id = ?", [id]);
    if (!asset) {
      return res.status(404).json({ status: "error", message: "Asset not found" });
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
      historyAsc.filter((h) => h.action === "checked_out" || h.action === "checked_in")
    );
    const history = [...historyAsc].reverse();
    return res.json({ status: "success", history, possessions });
  } catch (err) {
    return res.status(500).json({ status: "error", message: err.message });
  }
});
router.post("/assets", async (req, res) => {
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
      authorName
    } = req.body || {};
    const cleanTag = cleanOptionalText(assetTag, 64);
    const cleanName = cleanOptionalText(name, 160);
    if (!cleanTag) {
      return res.status(400).json({ status: "error", message: "Asset ID is required." });
    }
    if (!cleanName) {
      return res.status(400).json({ status: "error", message: "Asset name is required." });
    }
    const cleanCategory = cleanOptionalText(category, 64) || "Instrument";
    const cleanDescription = cleanOptionalText(description, 1e3);
    const cleanLocation = cleanOptionalText(location, 120);
    const cleanSerial = cleanOptionalText(serialNumber, 100);
    const cleanCondition = cleanOptionalText(condition, 40) || "Good";
    const cleanStatus = typeof status === "string" && VALID_NON_CHECKED_OUT_STATUSES.has(status) ? status : "available";
    const actor = cleanOptionalText(authorName, 100) || "Admin";
    const db = await getDb();
    const duplicate = queryOne(
      db,
      "SELECT id FROM assets WHERE LOWER(asset_tag) = LOWER(?)",
      [cleanTag]
    );
    if (duplicate) {
      return res.status(409).json({
        status: "error",
        message: `An asset with Asset ID "${cleanTag}" already exists.`
      });
    }
    const assetId = `asset_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const now = (/* @__PURE__ */ new Date()).toISOString();
    db.run("BEGIN TRANSACTION;");
    try {
      db.run(
        `INSERT INTO assets (
          id, asset_tag, name, category, description, location, serial_number,
          condition, status, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
          now,
          now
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
          now
        ]
      );
      addAuditLog2(
        db,
        "CREATE_ASSET",
        actor,
        null,
        `Created asset ${cleanTag} - ${cleanName} (${cleanCategory})${cleanLocation ? ` at ${cleanLocation}` : ""}`
      );
      db.run("COMMIT;");
      persistDb();
      const created = queryAssetsWithDetails(db, "WHERE a.id = ?", [assetId])[0];
      return res.status(201).json({ status: "success", asset: created });
    } catch (innerErr) {
      db.run("ROLLBACK;");
      throw innerErr;
    }
  } catch (err) {
    return res.status(500).json({ status: "error", message: err.message });
  }
});
router.put("/assets/:id", async (req, res) => {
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
      authorName
    } = req.body || {};
    const db = await getDb();
    const existing = queryOne(db, "SELECT * FROM assets WHERE id = ?", [id]);
    if (!existing) {
      return res.status(404).json({ status: "error", message: "Asset not found." });
    }
    const cleanTag = cleanOptionalText(assetTag, 64);
    const cleanName = cleanOptionalText(name, 160);
    if (!cleanTag) {
      return res.status(400).json({ status: "error", message: "Asset ID is required." });
    }
    if (!cleanName) {
      return res.status(400).json({ status: "error", message: "Asset name is required." });
    }
    const duplicate = queryOne(
      db,
      "SELECT id FROM assets WHERE LOWER(asset_tag) = LOWER(?) AND id != ?",
      [cleanTag, id]
    );
    if (duplicate) {
      return res.status(409).json({
        status: "error",
        message: `Another asset already uses Asset ID "${cleanTag}".`
      });
    }
    const cleanCategory = cleanOptionalText(category, 64) || existing.category || "Instrument";
    const cleanDescription = cleanOptionalText(description, 1e3);
    const cleanLocation = cleanOptionalText(location, 120);
    const cleanSerial = cleanOptionalText(serialNumber, 100);
    const cleanCondition = cleanOptionalText(condition, 40) || existing.condition || "Good";
    const actor = cleanOptionalText(authorName, 100) || "Admin";
    let nextStatus = existing.status;
    if (existing.status !== "checked_out" && typeof status === "string" && VALID_NON_CHECKED_OUT_STATUSES.has(status)) {
      nextStatus = status;
    }
    const now = (/* @__PURE__ */ new Date()).toISOString();
    db.run("BEGIN TRANSACTION;");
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
          now,
          id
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
          now
        ]
      );
      addAuditLog2(
        db,
        "UPDATE_ASSET",
        actor,
        null,
        `Updated asset ${cleanTag} - ${cleanName} (${nextStatus})`
      );
      db.run("COMMIT;");
      persistDb();
      const updated = queryAssetsWithDetails(db, "WHERE a.id = ?", [id])[0];
      return res.json({ status: "success", asset: updated });
    } catch (innerErr) {
      db.run("ROLLBACK;");
      throw innerErr;
    }
  } catch (err) {
    return res.status(500).json({ status: "error", message: err.message });
  }
});
router.delete("/assets/:id", async (req, res) => {
  try {
    const { id } = req.params;
    const actor = cleanOptionalText(req.query.authorName, 100) || "Admin";
    const db = await getDb();
    const existing = queryOne(db, "SELECT * FROM assets WHERE id = ?", [id]);
    if (!existing) {
      return res.status(404).json({ status: "error", message: "Asset not found." });
    }
    if (existing.status === "checked_out") {
      return res.status(400).json({
        status: "error",
        message: "This asset is currently checked out. Please check it in before deleting it."
      });
    }
    db.run("BEGIN TRANSACTION;");
    try {
      db.run("DELETE FROM asset_history WHERE asset_id = ?", [id]);
      db.run("DELETE FROM assets WHERE id = ?", [id]);
      addAuditLog2(
        db,
        "DELETE_ASSET",
        actor,
        null,
        `Deleted asset ${existing.asset_tag} - ${existing.name}`
      );
      db.run("COMMIT;");
      persistDb();
      return res.json({ status: "success" });
    } catch (innerErr) {
      db.run("ROLLBACK;");
      throw innerErr;
    }
  } catch (err) {
    return res.status(500).json({ status: "error", message: err.message });
  }
});
router.post("/assets/:id/checkout", async (req, res) => {
  try {
    const { id } = req.params;
    const { studentId, dueDate, notes, condition, authorName } = req.body || {};
    const cleanStudentId = cleanOptionalText(studentId, 100);
    if (!cleanStudentId) {
      return res.status(400).json({ status: "error", message: "Please select a student to check this asset out to." });
    }
    const cleanDueDate = cleanOptionalText(dueDate, 20);
    if (cleanDueDate && !isValidIsoDateOnly(cleanDueDate)) {
      return res.status(400).json({ status: "error", message: "Due date must be in YYYY-MM-DD format." });
    }
    const db = await getDb();
    const asset = queryOne(db, "SELECT * FROM assets WHERE id = ?", [id]);
    if (!asset) {
      return res.status(404).json({ status: "error", message: "Asset not found." });
    }
    if (asset.status === "checked_out") {
      return res.status(400).json({
        status: "error",
        message: "This asset is already checked out. Check it in first before reassigning."
      });
    }
    if (asset.status !== "available") {
      return res.status(400).json({
        status: "error",
        message: `This asset is marked as "${asset.status}" and cannot be checked out until marked available.`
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
      return res.status(404).json({ status: "error", message: "Selected student was not found." });
    }
    const cleanNotes = cleanOptionalText(notes, 500);
    const cleanCondition = cleanOptionalText(condition, 40) || asset.condition || "Good";
    const actor = cleanOptionalText(authorName, 100) || "Admin";
    const now = (/* @__PURE__ */ new Date()).toISOString();
    db.run("BEGIN TRANSACTION;");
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
          id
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
          cleanNotes || `Checked out to ${student.name}${cleanDueDate ? ` (due ${cleanDueDate})` : ""}`,
          cleanCondition,
          asset.location || null,
          now
        ]
      );
      addAuditLog2(
        db,
        "CHECKOUT_ASSET",
        actor,
        null,
        `Checked out ${asset.asset_tag} (${asset.name}) to ${student.name}${cleanDueDate ? ` (due ${cleanDueDate})` : ""}`
      );
      db.run("COMMIT;");
      persistDb();
      const updated = queryAssetsWithDetails(db, "WHERE a.id = ?", [id])[0];
      return res.json({ status: "success", asset: updated });
    } catch (innerErr) {
      db.run("ROLLBACK;");
      throw innerErr;
    }
  } catch (err) {
    return res.status(500).json({ status: "error", message: err.message });
  }
});
router.post("/assets/:id/checkin", async (req, res) => {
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
      return res.status(404).json({ status: "error", message: "Asset not found." });
    }
    if (asset.status !== "checked_out") {
      return res.status(400).json({ status: "error", message: "This asset is not currently checked out." });
    }
    const nextStatus = returnStatus === "maintenance" ? "maintenance" : "available";
    const cleanCondition = cleanOptionalText(condition, 40) || asset.condition || "Good";
    const cleanLocation = location !== void 0 ? cleanOptionalText(location, 120) : asset.location;
    const cleanNotes = cleanOptionalText(notes, 500);
    const actor = cleanOptionalText(authorName, 100) || "Admin";
    const now = (/* @__PURE__ */ new Date()).toISOString();
    db.run("BEGIN TRANSACTION;");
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
          id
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
          cleanNotes || `Checked in from ${asset.student_name || "student"}${nextStatus === "maintenance" ? " (flagged for maintenance)" : ""}`,
          cleanCondition,
          cleanLocation,
          now
        ]
      );
      addAuditLog2(
        db,
        "CHECKIN_ASSET",
        actor,
        null,
        `Checked in ${asset.asset_tag} (${asset.name})${asset.student_name ? ` from ${asset.student_name}` : ""} \u2192 ${nextStatus}`
      );
      db.run("COMMIT;");
      persistDb();
      const updated = queryAssetsWithDetails(db, "WHERE a.id = ?", [id])[0];
      return res.json({ status: "success", asset: updated });
    } catch (innerErr) {
      db.run("ROLLBACK;");
      throw innerErr;
    }
  } catch (err) {
    return res.status(500).json({ status: "error", message: err.message });
  }
});
var api_default = router;

// server.ts
var __filename = fileURLToPath(import.meta.url);
var __dirname = path4.dirname(__filename);
var app = express();
var PORT = process.env.PORT || 3e3;
app.use(express.json({ limit: "10mb" }));
app.use(express.urlencoded({ extended: true }));
app.use("/api", api_default);
app.get("/default-logo.svg", (_req, res) => {
  const p1 = path4.resolve(__dirname, "dist/default-logo.svg");
  const p2 = path4.resolve(__dirname, "public/default-logo.svg");
  const p3 = path4.resolve(__dirname, "uploads/logos/default_logo.svg");
  if (fs4.existsSync(p1)) return res.sendFile(p1);
  if (fs4.existsSync(p2)) return res.sendFile(p2);
  if (fs4.existsSync(p3)) return res.sendFile(p3);
  return res.redirect("/api/default-logo.svg");
});
var distPath = path4.resolve(__dirname, "dist");
app.use(express.static(distPath));
app.get("*", (_req, res) => {
  res.sendFile(path4.join(distPath, "index.html"));
});
app.listen(Number(PORT), "0.0.0.0", () => {
  console.log(`Server running on http://0.0.0.0:${PORT}`);
});
