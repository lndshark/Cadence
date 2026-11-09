// server.ts
import express from "express";
import path3 from "path";
import fs3 from "fs";
import { fileURLToPath } from "url";

// server/api.ts
import { Router } from "express";
import multer from "multer";
import path2 from "path";
import fs2 from "fs";
import crypto from "crypto";
import bcrypt2 from "bcryptjs";
import nodemailer from "nodemailer";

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
async function getDb() {
  if (dbInstance) return dbInstance;
  const SQL = await initSqlJs();
  if (fs.existsSync(DB_FILE)) {
    try {
      const fileBuffer = fs.readFileSync(DB_FILE);
      dbInstance = new SQL.Database(fileBuffer);
    } catch (err) {
      console.error("Failed to read existing database file, creating a fresh one:", err);
      dbInstance = new SQL.Database();
    }
  } else {
    dbInstance = new SQL.Database();
  }
  initSchema(dbInstance);
  persistDb();
  return dbInstance;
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
      email TEXT NOT NULL UNIQUE,
      phone_number TEXT,
      password_hash TEXT NOT NULL,
      is_admin INTEGER NOT NULL DEFAULT 0,
      requires_password_change INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      last_emailed TEXT
    );
  `);
  db.run(`
    CREATE TABLE IF NOT EXISTS students (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      name TEXT NOT NULL,
      graduation_year INTEGER,
      section TEXT,
      school_level TEXT DEFAULT 'High School',
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );
  `);
  db.run(`
    CREATE TABLE IF NOT EXISTS transactions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      student_id TEXT,
      type TEXT NOT NULL CHECK(type IN ('credit', 'debit')),
      amount REAL NOT NULL CHECK(amount > 0),
      date TEXT NOT NULL,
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
    paymentUrl: "",
    paymentMethod: "url",
    squareApplicationId: "",
    squareAccessToken: "",
    squareLocationId: "",
    squareEnvironment: "sandbox",
    squareCurrency: "USD",
    masterAccountEnabled: "1",
    masterAccountName: "Master Account",
    csvExportDetailMode: "detail"
  };
  for (const [k, v] of Object.entries(defaultSettings)) {
    const existing = db.exec(`SELECT value FROM settings WHERE key = '${k}'`);
    if (existing.length === 0 || existing[0].values.length === 0) {
      db.run("INSERT INTO settings (key, value) VALUES (?, ?)", [k, v]);
    }
  }
  db.run(`
    UPDATE transactions
    SET 
      student_id = (SELECT orig.student_id FROM transactions orig WHERE orig.id = transactions.original_tx_id),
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

// server/api.ts
var router = Router();
var RECEIPTS_DIR = path2.resolve(process.cwd(), "uploads/receipts");
var LOGOS_DIR = path2.resolve(process.cwd(), "uploads/logos");
var BACKUPS_DIR2 = path2.resolve(process.cwd(), "backups");
for (const dir of [RECEIPTS_DIR, LOGOS_DIR, BACKUPS_DIR2]) {
  if (!fs2.existsSync(dir)) {
    fs2.mkdirSync(dir, { recursive: true });
  }
}
var storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, RECEIPTS_DIR);
  },
  filename: (_req, file, cb) => {
    const safeExt = path2.extname(file.originalname).toLowerCase();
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
    const ext = path2.extname(file.originalname).toLowerCase();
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
    const safeExt = path2.extname(file.originalname).toLowerCase();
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
    const ext = path2.extname(file.originalname).toLowerCase();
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
    const ext = path2.extname(file.originalname).toLowerCase();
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
function addAuditLog(db, action, actorName, actorId, details) {
  const id = `audit_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
  db.run(
    "INSERT INTO audit_logs (id, action, actor_name, actor_id, details, timestamp) VALUES (?, ?, ?, ?, ?, ?)",
    [id, action, actorName, actorId, details, (/* @__PURE__ */ new Date()).toISOString()]
  );
}
router.post("/auth/login", async (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({ status: "error", message: "Email and password required" });
    }
    const db = await getDb();
    const user = queryOne(db, "SELECT * FROM users WHERE LOWER(email) = LOWER(?)", [email.trim()]);
    if (!user) {
      return res.status(401).json({ status: "error", message: "Invalid email or password" });
    }
    const isValid = bcrypt2.compareSync(password, user.password_hash);
    if (!isValid) {
      return res.status(401).json({ status: "error", message: "Invalid email or password" });
    }
    const { password_hash, ...safeUser } = user;
    addAuditLog(db, "USER_LOGIN", safeUser.name, safeUser.id, `User logged in from IP ${req.ip || "unknown"}`);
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
    addAuditLog(db, "PASSWORD_CHANGE", "User", userId, "Password updated");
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
    const user = queryOne(db, "SELECT * FROM users WHERE LOWER(email) = ?", [cleanEmail]);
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
    const host = configMap.smtpHost;
    const port = parseInt(configMap.smtpPort || "587");
    const smtpUser = configMap.smtpUser;
    const pass = configMap.smtpPassword;
    const secure = configMap.smtpSecure === "1" || port === 465;
    const fromName = configMap.treasurerName || "Treasurer";
    const fromEmail = configMap.treasurerEmail || smtpUser;
    let emailSent = false;
    if (host && smtpUser && pass) {
      try {
        const transporter = nodemailer.createTransport({
          host,
          port,
          secure,
          auth: { user: smtpUser, pass }
        });
        await transporter.sendMail({
          from: `"${fromName}" <${smtpUser}>`,
          replyTo: fromEmail,
          to: `"${user.name}" <${user.email}>`,
          subject: `${orgTitle} - Password Reset Verification Code`,
          text: `Hello ${user.name},

You requested to reset your password for your ${orgTitle} account.

Your 6-digit verification code is:

${resetCode}

This verification code expires in 15 minutes.

If you did not request a password reset, please contact your administrator or ignore this email.

Sincerely,
${fromName}`
        });
        emailSent = true;
        addAuditLog(db, "PASSWORD_RESET_REQUEST", user.name, user.id, `Password reset code emailed to ${user.email}`);
      } catch (mailErr) {
        console.warn("Failed to send reset email via SMTP:", mailErr.message);
      }
    }
    if (!emailSent) {
      addAuditLog(db, "PASSWORD_RESET_SIMULATED", user.name, user.id, `Password reset code generated (${resetCode}) for ${user.email} (SMTP not configured)`);
    }
    persistDb();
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
    addAuditLog(db, "PASSWORD_RESET_SUCCESS", user.name, user.id, `Password successfully reset via verification code`);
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
        COALESCE(
          (SELECT SUM(CASE WHEN t.type = 'credit' THEN t.amount ELSE -t.amount END) 
           FROM transactions t 
           WHERE t.user_id = u.id), 
          0
        ) as balance
      FROM users u
      ORDER BY u.name ASC
    `);
    const studentRows = queryAll(db, `
      SELECT 
        s.id, 
        s.user_id as userId, 
        s.name, 
        s.graduation_year as graduationYear, 
        s.section, 
        s.school_level as schoolLevel,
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
      if (row.key === "masterAccountEnabled") {
        settings[row.key] = row.value === "1";
      } else {
        settings[row.key] = row.value;
      }
    }
    if (settings.logo && typeof settings.logo === "string") {
      if (settings.logo.startsWith("/api/logo/")) {
        const fn = settings.logo.replace("/api/logo/", "");
        const p = path2.join(LOGOS_DIR, fn);
        if (!fs2.existsSync(p)) {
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
      settings,
      categories: { credit: creditCategories, debit: debitCategories }
    });
  } catch (err) {
    return res.status(500).json({ status: "error", message: err.message });
  }
});
router.post("/transactions", async (req, res) => {
  try {
    const {
      userId,
      studentId,
      type,
      amount,
      date,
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
         (id, user_id, student_id, type, amount, date, description, category, entity, receipt_url, original_tx_id, created_by, last_modified_by, last_modified_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?)`,
        [
          txId,
          userId,
          studentId || null,
          type,
          numAmount,
          txDate,
          description || "Transaction",
          category || (type === "credit" ? "Payment" : "General"),
          entity || null,
          receiptFile || null,
          actor,
          actor,
          now
        ]
      );
      const masterSetting = queryOne(db, "SELECT value FROM settings WHERE key = 'masterAccountEnabled'");
      const isMasterEnabled = masterSetting?.value === "1";
      if (isMasterEnabled && type === "credit" && category === "Payment" && userId !== "system_master_account") {
        const student = studentId ? queryOne(db, "SELECT name FROM students WHERE id = ?", [studentId]) : null;
        const u = queryOne(db, "SELECT name FROM users WHERE id = ?", [userId]);
        const studentName = student?.name || u?.name || "Student";
        const masterTxId = `${txId}_master`;
        const masterDesc = `${description || "Payment"} from ${studentName}`;
        db.run(
          `INSERT INTO transactions 
           (id, user_id, student_id, type, amount, date, description, category, entity, receipt_url, original_tx_id, created_by, last_modified_by, last_modified_at)
           VALUES (?, 'system_master_account', ?, 'credit', ?, ?, ?, 'Fees', ?, NULL, ?, ?, ?, ?)`,
          [
            masterTxId,
            studentId || null,
            numAmount,
            txDate,
            masterDesc,
            studentName,
            txId,
            actor,
            actor,
            now
          ]
        );
      }
      addAuditLog(db, "ADD_TRANSACTION", actor, null, `Created ${type} of $${numAmount} for user ${userId}`);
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
    const masterSetting = queryOne(db, "SELECT value FROM settings WHERE key = 'masterAccountEnabled'");
    const isMasterEnabled = masterSetting?.value === "1";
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
      const mirror = isMasterEnabled && t.type === "credit" && (category === "Payment" || !t.category) && resolvedUserId !== "system_master_account";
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
      addAuditLog(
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
    db.run("BEGIN TRANSACTION;");
    try {
      db.run(
        `UPDATE transactions SET 
          type = ?, 
          amount = ?, 
          student_id = ?, 
          date = ?, 
          description = ?, 
          category = ?, 
          entity = ?, 
          receipt_url = ?, 
          last_modified_by = ?, 
          last_modified_at = ?
         WHERE id = ?`,
        [
          type,
          numAmount,
          studentId || null,
          date ? new Date(date).toISOString() : existing.date,
          description,
          category || existing.category,
          entity || existing.entity,
          receiptFile !== void 0 ? receiptFile : existing.receipt_url,
          actor,
          now,
          id
        ]
      );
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
            description = ?, 
            last_modified_by = ?, 
            last_modified_at = ?
           WHERE id = ?`,
          [
            numAmount,
            studentId || null,
            studentName,
            date ? new Date(date).toISOString() : mirrored.date,
            masterDesc,
            actor,
            now,
            mirrored.id
          ]
        );
      }
      addAuditLog(db, "UPDATE_TRANSACTION", actor, null, `Updated transaction ${id} ($${numAmount})`);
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
    db.run("BEGIN TRANSACTION;");
    try {
      db.run("DELETE FROM transactions WHERE original_tx_id = ?", [id]);
      db.run("DELETE FROM transactions WHERE id = ?", [id]);
      addAuditLog(db, "DELETE_TRANSACTION", authorName, null, `Deleted transaction ${id} (${existing.type} $${existing.amount})`);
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
    const { targets, type, amount, description, category, authorName } = req.body;
    const numAmount = parseFloat(amount);
    if (!Array.isArray(targets) || targets.length === 0 || isNaN(numAmount) || numAmount <= 0) {
      return res.status(400).json({ status: "error", message: "Invalid batch targets or amount" });
    }
    const db = await getDb();
    for (const t of targets) {
      if (!t.studentId || String(t.studentId).trim() === "") {
        return res.status(400).json({
          status: "error",
          message: "All batch transactions must be applied to a specific Student, not a general account"
        });
      }
      const st = queryOne(db, "SELECT id FROM students WHERE id = ? AND user_id = ?", [t.studentId, t.userId]);
      if (!st) {
        return res.status(400).json({
          status: "error",
          message: `Invalid student target for user ${t.userId}: Student not found in account.`
        });
      }
    }
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const actor = authorName || "System Admin";
    const masterSetting = queryOne(db, "SELECT value FROM settings WHERE key = 'masterAccountEnabled'");
    const isMasterEnabled = masterSetting?.value === "1";
    db.run("BEGIN TRANSACTION;");
    try {
      for (let i = 0; i < targets.length; i++) {
        const t = targets[i];
        const txId = `tx_batch_${Date.now()}_${i}_${Math.random().toString(36).substring(2, 6)}`;
        db.run(
          `INSERT INTO transactions 
           (id, user_id, student_id, type, amount, date, description, category, created_by, last_modified_by, last_modified_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            txId,
            t.userId,
            t.studentId || null,
            type,
            numAmount,
            now,
            `${description} (Batch)`,
            category || (type === "credit" ? "Payment" : "General"),
            actor,
            actor,
            now
          ]
        );
        if (isMasterEnabled && type === "credit" && (category === "Payment" || !category)) {
          const st = queryOne(db, "SELECT name FROM students WHERE id = ?", [t.studentId]);
          const masterTxId = `${txId}_master`;
          const studentName = st?.name || "Student";
          const masterDesc = `${description} from ${studentName}`;
          db.run(
            `INSERT INTO transactions 
             (id, user_id, student_id, type, amount, date, description, category, entity, receipt_url, original_tx_id, created_by, last_modified_by, last_modified_at)
             VALUES (?, 'system_master_account', ?, 'credit', ?, ?, ?, 'Fees', ?, NULL, ?, ?, ?, ?)`,
            [
              masterTxId,
              t.studentId || null,
              numAmount,
              now,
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
      addAuditLog(db, "BATCH_TRANSACTIONS", actor, null, `Applied batch ${type} of $${numAmount} to ${targets.length} targets`);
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
      authorName
    } = req.body;
    const numAmount = parseFloat(amount);
    if (isNaN(numAmount) || numAmount <= 0) {
      return res.status(400).json({ status: "error", message: "Valid fee amount required" });
    }
    const db = await getDb();
    let students = [];
    if (Array.isArray(studentIds) && studentIds.length > 0) {
      const placeholders = studentIds.map(() => "?").join(",");
      students = queryAll(
        db,
        `SELECT id, user_id, name, graduation_year, section, school_level FROM students WHERE id IN (${placeholders})`,
        studentIds
      );
    } else {
      let sql = "SELECT id, user_id, name, graduation_year, section, school_level FROM students WHERE 1=1";
      const params = [];
      if (targetLevel && targetLevel !== "Both" && targetLevel !== "all") {
        sql += " AND school_level = ?";
        params.push(targetLevel);
      }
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
      students = queryAll(db, sql, params);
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
           (id, user_id, student_id, type, amount, date, description, category, created_by, last_modified_by, last_modified_at)
           VALUES (?, ?, ?, 'debit', ?, ?, ?, ?, ?, ?, ?)`,
          [
            txId,
            s.user_id,
            s.id,
            numAmount,
            txDate,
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
      const scopeStr = scopeDetails.length > 0 ? ` [${scopeDetails.join(" \u2022 ")}]` : "";
      addAuditLog(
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
      addAuditLog(db, "GRADUATE_MIDDLE_SCHOOL", actor, null, `Promoted ${updatedCount} middle school students to High School`);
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
      db.run("DELETE FROM students WHERE id = ?", [id]);
      addAuditLog(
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
      addAuditLog(db, "SENIOR_WRITE_OFF", actor, null, `Wrote off $${numAmount} unpaid balance for ${targetLabel}. Note: ${txDesc}`);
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
      addAuditLog(db, "SENIOR_BATCH_WRITE_OFF", actor, null, `Wrote off total $${totalAmount.toFixed(2)} across ${processedCount} senior accounts.`);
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
    if (!name || !email) {
      return res.status(400).json({ status: "error", message: "Name and email are required" });
    }
    const db = await getDb();
    const existing = queryOne(db, "SELECT id FROM users WHERE LOWER(email) = LOWER(?)", [email.trim()]);
    if (existing) {
      return res.status(400).json({ status: "error", message: "A user with this email already exists" });
    }
    const tempPassword = initialPassword && initialPassword.trim().length >= 6 ? initialPassword.trim() : Math.random().toString(36).substring(2, 10);
    const salt = bcrypt2.genSaltSync(10);
    const hash = bcrypt2.hashSync(tempPassword, salt);
    const mustChange = requiresPasswordChange !== void 0 ? requiresPasswordChange ? 1 : 0 : 1;
    const userId = `user_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const now = (/* @__PURE__ */ new Date()).toISOString();
    db.run("BEGIN TRANSACTION;");
    try {
      db.run(
        `INSERT INTO users (id, name, email, phone_number, password_hash, is_admin, requires_password_change, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [userId, name.trim(), email.trim(), phoneNumber || null, hash, isAdmin ? 1 : 0, mustChange, now]
      );
      if (Array.isArray(students)) {
        for (const s of students) {
          if (s.name && s.name.trim()) {
            const studentId = `st_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
            db.run(
              `INSERT INTO students (id, user_id, name, graduation_year, section, school_level, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?)`,
              [
                studentId,
                userId,
                s.name.trim(),
                parseInt(s.graduationYear) || null,
                s.section || null,
                s.schoolLevel || "High School",
                now
              ]
            );
          }
        }
      }
      addAuditLog(db, "CREATE_USER", "Admin", null, `Created user ${name} (${email})`);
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
    db.run("BEGIN TRANSACTION;");
    try {
      let hash = existing.password_hash;
      let requiresChange = existing.requires_password_change;
      if (newPassword && newPassword.trim().length >= 6) {
        const salt = bcrypt2.genSaltSync(10);
        hash = bcrypt2.hashSync(newPassword.trim(), salt);
        requiresChange = req.body.requiresPasswordChange !== void 0 ? req.body.requiresPasswordChange ? 1 : 0 : 0;
      } else if (req.body.requiresPasswordChange !== void 0) {
        requiresChange = req.body.requiresPasswordChange ? 1 : 0;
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
          email.trim(),
          phoneNumber || null,
          isAdmin !== void 0 ? isAdmin ? 1 : 0 : existing.is_admin,
          hash,
          requiresChange,
          id
        ]
      );
      if (Array.isArray(students)) {
        db.run("DELETE FROM students WHERE user_id = ?", [id]);
        const now = (/* @__PURE__ */ new Date()).toISOString();
        for (const s of students) {
          if (s.name && s.name.trim()) {
            const stId = s.id || `st_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
            db.run(
              `INSERT INTO students (id, user_id, name, graduation_year, section, school_level, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?)`,
              [
                stId,
                id,
                s.name.trim(),
                parseInt(s.graduationYear) || null,
                s.section || null,
                s.schoolLevel || "High School",
                now
              ]
            );
          }
        }
      }
      addAuditLog(db, "UPDATE_USER", "Admin", null, `Updated user ${name} (${id})`);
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
      db.run('DELETE FROM transactions WHERE user_id = ? AND user_id != "system_master_account"', [id]);
      db.run("DELETE FROM students WHERE user_id = ?", [id]);
      db.run("DELETE FROM user_notes WHERE user_id = ?", [id]);
      db.run("DELETE FROM users WHERE id = ?", [id]);
      addAuditLog(db, "DELETE_USER", "Admin", null, `Deleted user ${existing.name} (${existing.email}) - preserved master account revenue`);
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
    addAuditLog(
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
    addAuditLog(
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
    addAuditLog(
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
    const { authorName } = req.body || {};
    const db = await getDb();
    db.run("DELETE FROM user_notes WHERE id = ? AND user_id = ?", [noteId, id]);
    addAuditLog(
      db,
      "DELETE_NOTE",
      authorName || "Admin",
      null,
      `Deleted note (${noteId}) from user account ${id}`
    );
    persistDb();
    return res.json({ status: "success" });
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
  const safePath = path2.join(RECEIPTS_DIR, filename);
  if (!fs2.existsSync(safePath)) {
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
    addAuditLog(db, "UPDATE_LOGO", "Admin", null, `Updated organization logo & browser favicon: ${req.file.filename}`);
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
    addAuditLog(db, "REMOVE_LOGO", "Admin", null, "Removed custom organization logo & restored default favicon");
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
  const defaultPath = path2.join(LOGOS_DIR, "default_logo.svg");
  if (fs2.existsSync(defaultPath)) {
    return res.sendFile(defaultPath);
  }
  return res.type("image/svg+xml").send(DEFAULT_LOGO_SVG);
});
router.get("/logo", (_req, res) => {
  const defaultPath = path2.join(LOGOS_DIR, "default_logo.svg");
  if (fs2.existsSync(defaultPath)) {
    return res.sendFile(defaultPath);
  }
  return res.type("image/svg+xml").send(DEFAULT_LOGO_SVG);
});
router.get("/logo/:filename", (req, res) => {
  const { filename } = req.params;
  if (!filename || filename.includes("..") || filename.includes("/") || filename.includes("\\")) {
    return res.status(400).send("Invalid filename");
  }
  const safePath = path2.join(LOGOS_DIR, filename);
  if (!fs2.existsSync(safePath)) {
    const defaultPath = path2.join(LOGOS_DIR, "default_logo.svg");
    if (fs2.existsSync(defaultPath)) {
      return res.sendFile(defaultPath);
    }
    return res.type("image/svg+xml").send(DEFAULT_LOGO_SVG);
  }
  return res.sendFile(safePath);
});
router.post("/send-email", async (req, res) => {
  try {
    const { to, toName, subject, message } = req.body;
    if (!to || !subject || !message) {
      return res.status(400).json({ status: "error", message: "Recipient, subject, and message required" });
    }
    const db = await getDb();
    const settings = queryAll(db, "SELECT key, value FROM settings");
    const configMap = {};
    settings.forEach((s) => {
      configMap[s.key] = s.value;
    });
    const host = configMap.smtpHost;
    const port = parseInt(configMap.smtpPort || "587");
    const user = configMap.smtpUser;
    const pass = configMap.smtpPassword;
    const secure = configMap.smtpSecure === "1" || port === 465;
    const fromName = configMap.treasurerName || "Treasurer";
    const fromEmail = configMap.treasurerEmail || user;
    if (!host || !user || !pass) {
      addAuditLog(db, "EMAIL_SIMULATED", fromName, null, `SMTP not configured; simulated email to ${to}: ${subject}`);
      persistDb();
      return res.json({
        status: "success",
        simulated: true,
        message: "SMTP credentials not configured in settings. Email logged to system audit."
      });
    }
    const transporter = nodemailer.createTransport({
      host,
      port,
      secure,
      auth: { user, pass }
    });
    await transporter.sendMail({
      from: `"${fromName}" <${user}>`,
      replyTo: fromEmail,
      to: toName ? `"${toName}" <${to}>` : to,
      subject,
      text: message
    });
    addAuditLog(db, "EMAIL_SENT", fromName, null, `Sent email to ${to}: ${subject}`);
    persistDb();
    return res.json({ status: "success", message: "Email sent successfully" });
  } catch (err) {
    return res.status(500).json({ status: "error", message: `Email failed: ${err.message}` });
  }
});
router.post("/settings", async (req, res) => {
  try {
    const newSettings = req.body;
    const db = await getDb();
    db.run("BEGIN TRANSACTION;");
    try {
      for (const [key, value] of Object.entries(newSettings)) {
        const valStr = typeof value === "boolean" ? value ? "1" : "0" : String(value ?? "");
        db.run("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)", [key, valStr]);
      }
      if (newSettings.masterAccountName) {
        db.run("UPDATE users SET name = ? WHERE id = 'system_master_account'", [String(newSettings.masterAccountName).trim()]);
      }
      addAuditLog(db, "UPDATE_SETTINGS", "Admin", null, "System settings updated");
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
    if (!userId || !studentId || !studentName?.trim() || !description?.trim()) {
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
    const userRow = queryOne(db, "SELECT id, name, email FROM users WHERE id = ?", [userId]);
    if (!userRow) {
      return res.status(404).json({ status: "error", message: "User account not found." });
    }
    const studentRow = queryOne(db, "SELECT id, name, user_id FROM students WHERE id = ?", [studentId]);
    if (!studentRow) {
      return res.status(404).json({ status: "error", message: "Target student not found in ledger." });
    }
    const settingRows = queryAll(db, "SELECT key, value FROM settings WHERE key IN ('squareAccessToken', 'squareLocationId', 'squareEnvironment', 'squareCurrency', 'masterAccountEnabled', 'masterAccountName')");
    const settingsMap = {};
    settingRows.forEach((r) => {
      settingsMap[r.key] = r.value;
    });
    const squareAccessToken = settingsMap["squareAccessToken"] || "";
    const squareLocationId = settingsMap["squareLocationId"] || "";
    const squareEnvironment = settingsMap["squareEnvironment"] || "sandbox";
    const squareCurrency = settingsMap["squareCurrency"] || "USD";
    const isMasterEnabled = settingsMap["masterAccountEnabled"] === "1";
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
    const effectiveStudentName = studentName.trim();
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
          studentId,
          numAmount,
          now,
          txDesc,
          entity,
          receiptUrl,
          now
        ]
      );
      if (isMasterEnabled) {
        const masterTxId = `${txId}_master`;
        const masterDesc = `Square Online Payment: ${effectiveDescription} from ${effectiveStudentName}`;
        db.run(
          `INSERT INTO transactions
           (id, user_id, student_id, type, amount, date, description, category, entity, receipt_url, original_tx_id, created_by, last_modified_by, last_modified_at)
           VALUES (?, 'system_master_account', ?, 'credit', ?, ?, ?, 'Fees', ?, NULL, ?, 'Square Payments API', 'Square Payments API', ?)`,
          [
            masterTxId,
            studentId,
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
      addAuditLog(
        db,
        "SQUARE_ONLINE_PAYMENT",
        actorName,
        userId,
        `Square Online Payment of $${numAmount.toFixed(2)} received for student ${effectiveStudentName} (${effectiveDescription}). Square Payment ID: ${squarePaymentId}`
      );
      db.run("COMMIT;");
      persistDb();
      return res.json({
        status: "success",
        transactionId: txId,
        squarePaymentId,
        receiptUrl,
        amount: numAmount,
        studentId,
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
var MAX_BACKUPS = 5;
function getBackupFilesList() {
  if (!fs2.existsSync(BACKUPS_DIR2)) fs2.mkdirSync(BACKUPS_DIR2, { recursive: true });
  const files = fs2.readdirSync(BACKUPS_DIR2).filter((f) => f.endsWith(".sqlite") || f.endsWith(".db") || f.endsWith(".sqlite3")).map((f) => {
    const fullPath = path2.join(BACKUPS_DIR2, f);
    const stat = fs2.statSync(fullPath);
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
    const backupPath = path2.join(BACKUPS_DIR2, backupName);
    const data = db.export();
    fs2.writeFileSync(backupPath, Buffer.from(data));
    const pruned = enforceMaxBackupsLimit();
    const actor = req.body?.authorName || "System Admin";
    addAuditLog(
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
router.get("/backups", (_req, res) => {
  try {
    enforceMaxBackupsLimit();
    const files = getBackupFilesList().map(({ mtime, ...rest }) => rest);
    return res.json({ status: "success", backups: files, maxAllowed: MAX_BACKUPS });
  } catch (err) {
    return res.status(500).json({ status: "error", message: err.message });
  }
});
router.get("/backups/:filename/download", (req, res) => {
  try {
    const safeFilename = path2.basename(req.params.filename);
    const filePath = path2.join(BACKUPS_DIR2, safeFilename);
    if (!fs2.existsSync(filePath)) {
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
    const safeFilename = path2.basename(req.params.filename);
    const filePath = path2.join(BACKUPS_DIR2, safeFilename);
    if (!fs2.existsSync(filePath)) {
      return res.status(404).json({ status: "error", message: "Backup file not found" });
    }
    fs2.unlinkSync(filePath);
    const db = await getDb();
    const actor = req.body?.authorName || "System Admin";
    addAuditLog(db, "DATABASE_BACKUP_DELETE", actor, null, `Deleted backup snapshot: ${safeFilename}`);
    persistDb();
    return res.json({ status: "success", message: `Backup snapshot ${safeFilename} was deleted successfully.` });
  } catch (err) {
    return res.status(500).json({ status: "error", message: err.message });
  }
});
router.post("/backups/:filename/restore", async (req, res) => {
  try {
    const safeFilename = path2.basename(req.params.filename);
    const filePath = path2.join(BACKUPS_DIR2, safeFilename);
    if (!fs2.existsSync(filePath)) {
      return res.status(404).json({ status: "error", message: "Backup snapshot file not found" });
    }
    const fileBuffer = fs2.readFileSync(filePath);
    await restoreDbFromBuffer(fileBuffer);
    const db = await getDb();
    const actor = req.body?.authorName || "System Admin";
    addAuditLog(db, "DATABASE_RESTORE_INPLACE", actor, null, `Restored database in-place from snapshot: ${safeFilename}`);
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
    const cleanOrig = path2.basename(req.file.originalname).replace(/[^a-zA-Z0-9._-]/g, "_");
    const savedBackupName = `ledger_upload_${dateStr}_${cleanOrig}`;
    const backupPath = path2.join(BACKUPS_DIR2, savedBackupName);
    fs2.writeFileSync(backupPath, req.file.buffer);
    const pruned = enforceMaxBackupsLimit();
    const db = await getDb();
    const actor = req.body?.authorName || "System Admin";
    addAuditLog(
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
var api_default = router;

// server.ts
var __filename = fileURLToPath(import.meta.url);
var __dirname = path3.dirname(__filename);
var app = express();
var PORT = process.env.PORT || 3e3;
app.use(express.json({ limit: "10mb" }));
app.use(express.urlencoded({ extended: true }));
app.use("/api", api_default);
app.get("/default-logo.svg", (_req, res) => {
  const p1 = path3.resolve(__dirname, "dist/default-logo.svg");
  const p2 = path3.resolve(__dirname, "public/default-logo.svg");
  const p3 = path3.resolve(__dirname, "uploads/logos/default_logo.svg");
  if (fs3.existsSync(p1)) return res.sendFile(p1);
  if (fs3.existsSync(p2)) return res.sendFile(p2);
  if (fs3.existsSync(p3)) return res.sendFile(p3);
  return res.redirect("/api/default-logo.svg");
});
var distPath = path3.resolve(__dirname, "dist");
app.use(express.static(distPath));
app.get("*", (_req, res) => {
  res.sendFile(path3.join(distPath, "index.html"));
});
app.listen(Number(PORT), "0.0.0.0", () => {
  console.log(`Server running on http://0.0.0.0:${PORT}`);
});
