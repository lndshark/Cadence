import { Router, Request, Response } from 'express';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import bcrypt from 'bcryptjs';
import nodemailer from 'nodemailer';
import { getDb, persistDb } from './db';

const router = Router();

// Ensure safe upload directories
const RECEIPTS_DIR = path.resolve(process.cwd(), 'uploads/receipts');
const LOGOS_DIR = path.resolve(process.cwd(), 'uploads/logos');
const BACKUPS_DIR = path.resolve(process.cwd(), 'backups');

for (const dir of [RECEIPTS_DIR, LOGOS_DIR, BACKUPS_DIR]) {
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

// ==========================================
// AUTHENTICATION ENDPOINTS
// ==========================================

router.post('/auth/login', async (req: Request, res: Response) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({ status: 'error', message: 'Email and password required' });
    }

    const db = await getDb();
    const user = queryOne(db, 'SELECT * FROM users WHERE LOWER(email) = LOWER(?)', [email.trim()]);

    if (!user) {
      return res.status(401).json({ status: 'error', message: 'Invalid email or password' });
    }

    const isValid = bcrypt.compareSync(password, user.password_hash);
    if (!isValid) {
      return res.status(401).json({ status: 'error', message: 'Invalid email or password' });
    }

    // Never return the password_hash to the client!
    const { password_hash, ...safeUser } = user;
    addAuditLog(db, 'USER_LOGIN', safeUser.name, safeUser.id, `User logged in from IP ${req.ip || 'unknown'}`);
    persistDb();

    return res.json({
      status: 'success',
      user: {
        ...safeUser,
        isAdmin: !!safeUser.is_admin,
        requiresPasswordChange: !!safeUser.requires_password_change
      }
    });
  } catch (err: any) {
    return res.status(500).json({ status: 'error', message: err.message });
  }
});

router.post('/auth/change-password', async (req: Request, res: Response) => {
  try {
    const { userId, newPassword } = req.body;
    if (!userId || !newPassword || newPassword.trim().length < 6) {
      return res.status(400).json({ status: 'error', message: 'Password must be at least 6 characters' });
    }

    const db = await getDb();
    const salt = bcrypt.genSaltSync(10);
    const hash = bcrypt.hashSync(newPassword.trim(), salt);

    db.run(
      'UPDATE users SET password_hash = ?, requires_password_change = 0 WHERE id = ?',
      [hash, userId]
    );

    addAuditLog(db, 'PASSWORD_CHANGE', 'User', userId, 'Password updated');
    persistDb();

    return res.json({ status: 'success', message: 'Password updated successfully' });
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

    // 2. Fetch all students mapped to user with individual calculated balance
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
           WHERE t.student_id = s.id), 
          0
        ) as balance
      FROM students s
      ORDER BY s.name ASC
    `);

    // Ensure system_master_account is always present with its calculated balance
    let masterUserRow = userRows.find(u => u.id === 'system_master_account');
    if (!masterUserRow) {
      const now = new Date().toISOString();
      db.run(
        `INSERT OR REPLACE INTO users (id, name, email, phone_number, password_hash, is_admin, requires_password_change, created_at)
         VALUES (?, ?, ?, ?, ?, 0, 0, ?)`,
        ['system_master_account', 'Master Account', 'master@ledger.internal', null, 'LOCKED_SYSTEM_ACCOUNT', now]
      );
      persistDb();

      const masterTxSum = queryOne(db, `
        SELECT COALESCE(SUM(CASE WHEN type = 'credit' THEN amount ELSE -amount END), 0) as balance
        FROM transactions WHERE user_id = 'system_master_account'
      `);
      masterUserRow = {
        id: 'system_master_account',
        name: 'Master Account',
        email: 'master@ledger.internal',
        phoneNumber: null,
        isAdmin: 0,
        requiresPasswordChange: 0,
        createdAt: now,
        lastEmailed: null,
        balance: masterTxSum?.balance ?? 0
      };
      userRows.push(masterUserRow);
    }

    const studentsByUser: Record<string, any[]> = {};
    for (const s of studentRows) {
      if (!studentsByUser[s.userId]) studentsByUser[s.userId] = [];
      studentsByUser[s.userId].push(s);
    }

    const users = userRows.map(u => ({
      ...u,
      isAdmin: Boolean(u.isAdmin),
      requiresPasswordChange: Boolean(u.requiresPasswordChange),
      students: studentsByUser[u.id] || []
    }));

    // 3. Fetch all transactions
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

    // 4. Fetch categories
    const categoryRows = queryAll(db, 'SELECT name, type FROM categories ORDER BY name ASC');
    const creditCategories = categoryRows.filter(c => c.type === 'credit').map(c => c.name);
    const debitCategories = categoryRows.filter(c => c.type === 'debit').map(c => c.name);

    // 5. Fetch settings
    const settingRows = queryAll(db, 'SELECT key, value FROM settings');
    const settings: Record<string, any> = {};
    for (const row of settingRows) {
      if (row.key === 'masterAccountEnabled') {
        settings[row.key] = row.value === '1';
      } else {
        settings[row.key] = row.value;
      }
    }

    return res.json({
      status: 'success',
      users,
      transactions,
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

router.post('/transactions', async (req: Request, res: Response) => {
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
      return res.status(400).json({ status: 'error', message: 'Invalid transaction parameters' });
    }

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
         (id, user_id, student_id, type, amount, date, description, category, entity, receipt_url, original_tx_id, created_by, last_modified_by, last_modified_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?)`,
        [
          txId,
          userId,
          studentId || null,
          type,
          numAmount,
          txDate,
          description || 'Transaction',
          category || (type === 'credit' ? 'Payment' : 'General'),
          entity || null,
          receiptFile || null,
          actor,
          actor,
          now
        ]
      );

      // Check Master Account mirroring:
      // If user is not master account, and this is a payment credit, mirror it to Master Account
      const masterSetting = queryOne(db, "SELECT value FROM settings WHERE key = 'masterAccountEnabled'");
      const isMasterEnabled = masterSetting?.value === '1';

      if (isMasterEnabled && type === 'credit' && category === 'Payment' && userId !== 'system_master_account') {
        const student = studentId ? queryOne(db, 'SELECT name FROM students WHERE id = ?', [studentId]) : null;
        const u = queryOne(db, 'SELECT name FROM users WHERE id = ?', [userId]);
        const studentName = student?.name || u?.name || 'Student';
        const masterTxId = `${txId}_master`;
        const masterDesc = `${description || 'Payment'} from ${studentName}`;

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

      addAuditLog(db, 'ADD_TRANSACTION', actor, null, `Created ${type} of $${numAmount} for user ${userId}`);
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

router.put('/transactions/:id', async (req: Request, res: Response) => {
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
    const existing = queryOne(db, 'SELECT * FROM transactions WHERE id = ?', [id]);
    if (!existing) {
      return res.status(404).json({ status: 'error', message: 'Transaction not found' });
    }

    const numAmount = parseFloat(amount);
    if (isNaN(numAmount) || numAmount <= 0) {
      return res.status(400).json({ status: 'error', message: 'Invalid transaction amount' });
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

    db.run('BEGIN TRANSACTION;');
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
          receiptFile !== undefined ? receiptFile : existing.receipt_url,
          actor,
          now,
          id
        ]
      );

      // If mirrored master transaction exists, update it synchronously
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

    db.run('BEGIN TRANSACTION;');
    try {
      // Also delete any mirrored master transaction
      db.run('DELETE FROM transactions WHERE original_tx_id = ?', [id]);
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
    const { targets, type, amount, description, category, authorName } = req.body;
    // targets = array of { userId, studentId }
    const numAmount = parseFloat(amount);
    if (!Array.isArray(targets) || targets.length === 0 || isNaN(numAmount) || numAmount <= 0) {
      return res.status(400).json({ status: 'error', message: 'Invalid batch targets or amount' });
    }

    const db = await getDb();

    for (const t of targets) {
      if (!t.studentId || String(t.studentId).trim() === '') {
        return res.status(400).json({
          status: 'error',
          message: 'All batch transactions must be applied to a specific Student, not a general account',
        });
      }
      const st = queryOne(db, 'SELECT id FROM students WHERE id = ? AND user_id = ?', [t.studentId, t.userId]);
      if (!st) {
        return res.status(400).json({
          status: 'error',
          message: `Invalid student target for user ${t.userId}: Student not found in account.`,
        });
      }
    }
    const now = new Date().toISOString();
    const actor = authorName || 'System Admin';

    const masterSetting = queryOne(db, "SELECT value FROM settings WHERE key = 'masterAccountEnabled'");
    const isMasterEnabled = masterSetting?.value === '1';

    db.run('BEGIN TRANSACTION;');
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
            category || (type === 'credit' ? 'Payment' : 'General'),
            actor,
            actor,
            now
          ]
        );

        if (isMasterEnabled && type === 'credit' && (category === 'Payment' || !category)) {
          const st = queryOne(db, 'SELECT name FROM students WHERE id = ?', [t.studentId]);
          const masterTxId = `${txId}_master`;
          const studentName = st?.name || 'Student';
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

      addAuditLog(db, 'BATCH_TRANSACTIONS', actor, null, `Applied batch ${type} of $${numAmount} to ${targets.length} targets`);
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

// Assess Fees across school levels
router.post('/transactions/assess-fees', async (req: Request, res: Response) => {
  try {
    const { targetLevel, amount, description, date, authorName } = req.body;
    const numAmount = parseFloat(amount);
    if (isNaN(numAmount) || numAmount <= 0) {
      return res.status(400).json({ status: 'error', message: 'Valid fee amount required' });
    }

    const db = await getDb();
    let sql = 'SELECT id, user_id, name, school_level FROM students';
    const params: any[] = [];
    if (targetLevel && targetLevel !== 'Both') {
      sql += ' WHERE school_level = ?';
      params.push(targetLevel);
    }

    const students = queryAll(db, sql, params);
    if (students.length === 0) {
      return res.status(400).json({ status: 'error', message: 'No students found matching level' });
    }

    const now = new Date().toISOString();
    const txDate = date ? new Date(date).toISOString() : now;
    const actor = authorName || 'System Admin';

    db.run('BEGIN TRANSACTION;');
    try {
      for (const s of students) {
        const txId = `tx_fee_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
        db.run(
          `INSERT INTO transactions 
           (id, user_id, student_id, type, amount, date, description, category, created_by, last_modified_by, last_modified_at)
           VALUES (?, ?, ?, 'debit', ?, ?, ?, 'Fee Assessment', ?, ?, ?)`,
          [
            txId,
            s.user_id,
            s.id,
            numAmount,
            txDate,
            description || `Assessed Fee (${targetLevel || 'All'})`,
            actor,
            actor,
            now
          ]
        );
      }

      addAuditLog(db, 'ASSESS_FEES', actor, null, `Assessed $${numAmount} to ${students.length} students (${targetLevel})`);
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
    const { name, email, phoneNumber, students, isAdmin } = req.body;
    if (!name || !email) {
      return res.status(400).json({ status: 'error', message: 'Name and email are required' });
    }

    const db = await getDb();
    const existing = queryOne(db, 'SELECT id FROM users WHERE LOWER(email) = LOWER(?)', [email.trim()]);
    if (existing) {
      return res.status(400).json({ status: 'error', message: 'A user with this email already exists' });
    }

    const tempPassword = Math.random().toString(36).substring(2, 10);
    const salt = bcrypt.genSaltSync(10);
    const hash = bcrypt.hashSync(tempPassword, salt);
    const userId = `user_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const now = new Date().toISOString();

    db.run('BEGIN TRANSACTION;');
    try {
      db.run(
        `INSERT INTO users (id, name, email, phone_number, password_hash, is_admin, requires_password_change, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 1, ?)`,
        [userId, name.trim(), email.trim(), phoneNumber || null, hash, isAdmin ? 1 : 0, now]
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
                s.schoolLevel || 'High School',
                now
              ]
            );
          }
        }
      }

      addAuditLog(db, 'CREATE_USER', 'Admin', null, `Created user ${name} (${email})`);
      db.run('COMMIT;');
      persistDb();

      return res.json({ status: 'success', userId, tempPassword });
    } catch (innerErr: any) {
      db.run('ROLLBACK;');
      throw innerErr;
    }
  } catch (err: any) {
    return res.status(500).json({ status: 'error', message: err.message });
  }
});

router.put('/users/:id', async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { name, email, phoneNumber, students, isAdmin, newPassword } = req.body;

    const db = await getDb();
    const existing = queryOne(db, 'SELECT * FROM users WHERE id = ?', [id]);
    if (!existing) {
      return res.status(404).json({ status: 'error', message: 'User not found' });
    }

    // Safety: Protect the only admin from losing admin status
    if (existing.is_admin && isAdmin === false) {
      const admins = queryAll(db, "SELECT id FROM users WHERE is_admin = 1 AND id != 'system_master_account'");
      if (admins.length <= 1) {
        return res.status(400).json({ status: 'error', message: 'Action denied: Cannot remove admin privileges from the only administrator.' });
      }
    }

    db.run('BEGIN TRANSACTION;');
    try {
      let hash = existing.password_hash;
      let requiresChange = existing.requires_password_change;
      if (newPassword && newPassword.trim().length >= 6) {
        const salt = bcrypt.genSaltSync(10);
        hash = bcrypt.hashSync(newPassword.trim(), salt);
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
          email.trim(),
          phoneNumber || null,
          isAdmin !== undefined ? (isAdmin ? 1 : 0) : existing.is_admin,
          hash,
          requiresChange,
          id
        ]
      );

      // Synchronize students if provided
      if (Array.isArray(students)) {
        db.run('DELETE FROM students WHERE user_id = ?', [id]);
        const now = new Date().toISOString();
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
                s.schoolLevel || 'High School',
                now
              ]
            );
          }
        }
      }

      addAuditLog(db, 'UPDATE_USER', 'Admin', null, `Updated user ${name} (${id})`);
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

router.delete('/users/:id', async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const db = await getDb();
    const existing = queryOne(db, 'SELECT * FROM users WHERE id = ?', [id]);
    if (!existing) {
      return res.status(404).json({ status: 'error', message: 'User not found' });
    }

    if (existing.is_admin) {
      const admins = queryAll(db, "SELECT id FROM users WHERE is_admin = 1 AND id != 'system_master_account'");
      if (admins.length <= 1) {
        return res.status(400).json({ status: 'error', message: 'Action denied: At least one administrator must remain in the system.' });
      }
    }

    db.run('BEGIN TRANSACTION;');
    try {
      // Find all mirrored master transactions tied to this user's transactions and remove them
      const userTxIds = queryAll(db, 'SELECT id FROM transactions WHERE user_id = ?', [id]).map(r => r.id);
      for (const txId of userTxIds) {
        db.run('DELETE FROM transactions WHERE original_tx_id = ?', [txId]);
      }

      // Delete transactions, students, and user
      db.run('DELETE FROM transactions WHERE user_id = ?', [id]);
      db.run('DELETE FROM students WHERE user_id = ?', [id]);
      db.run('DELETE FROM users WHERE id = ?', [id]);

      addAuditLog(db, 'DELETE_USER', 'Admin', null, `Deleted user ${existing.name} (${existing.email})`);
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

router.get('/logo/:filename', (req: Request, res: Response) => {
  const { filename } = req.params;
  // Prevent directory traversal
  if (!filename || filename.includes('..') || filename.includes('/') || filename.includes('\\')) {
    return res.status(400).send('Invalid filename');
  }

  const safePath = path.join(LOGOS_DIR, filename);
  if (!fs.existsSync(safePath)) {
    return res.status(404).send('Logo not found');
  }

  return res.sendFile(safePath);
});

// ==========================================
// EMAIL SENDING (SERVER-SIDE SECURE DISPATCH)
// ==========================================

router.post('/send-email', async (req: Request, res: Response) => {
  try {
    const { to, toName, subject, message } = req.body;
    if (!to || !subject || !message) {
      return res.status(400).json({ status: 'error', message: 'Recipient, subject, and message required' });
    }

    const db = await getDb();
    const settings = queryAll(db, 'SELECT key, value FROM settings');
    const configMap: Record<string, string> = {};
    settings.forEach(s => { configMap[s.key] = s.value; });

    const host = configMap.smtpHost;
    const port = parseInt(configMap.smtpPort || '587');
    const user = configMap.smtpUser;
    const pass = configMap.smtpPassword;
    const secure = configMap.smtpSecure === '1' || port === 465;
    const fromName = configMap.treasurerName || 'Treasurer';
    const fromEmail = configMap.treasurerEmail || user;

    if (!host || !user || !pass) {
      // If SMTP is not configured yet, record audit log and return clean mock status
      addAuditLog(db, 'EMAIL_SIMULATED', fromName, null, `SMTP not configured; simulated email to ${to}: ${subject}`);
      persistDb();
      return res.json({
        status: 'success',
        simulated: true,
        message: 'SMTP credentials not configured in settings. Email logged to system audit.'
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

    addAuditLog(db, 'EMAIL_SENT', fromName, null, `Sent email to ${to}: ${subject}`);
    persistDb();

    return res.json({ status: 'success', message: 'Email sent successfully' });
  } catch (err: any) {
    return res.status(500).json({ status: 'error', message: `Email failed: ${err.message}` });
  }
});

// ==========================================
// SETTINGS & CATEGORIES
// ==========================================

router.post('/settings', async (req: Request, res: Response) => {
  try {
    const newSettings = req.body;
    const db = await getDb();

    db.run('BEGIN TRANSACTION;');
    try {
      for (const [key, value] of Object.entries(newSettings)) {
        const valStr = typeof value === 'boolean' ? (value ? '1' : '0') : String(value ?? '');
        db.run('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', [key, valStr]);
      }

      addAuditLog(db, 'UPDATE_SETTINGS', 'Admin', null, 'System settings updated');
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
// BACKUP & RESTORE
// ==========================================

router.post('/backup', async (_req: Request, res: Response) => {
  try {
    const db = await getDb();
    persistDb();

    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const backupName = `ledger_backup_${timestamp}.sqlite`;
    const backupPath = path.join(BACKUPS_DIR, backupName);

    const data = db.export();
    fs.writeFileSync(backupPath, Buffer.from(data));

    return res.json({
      status: 'success',
      filename: backupName,
      size: data.byteLength,
      message: `Database backup created: ${backupName}`
    });
  } catch (err: any) {
    return res.status(500).json({ status: 'error', message: err.message });
  }
});

router.get('/backups', (_req: Request, res: Response) => {
  try {
    if (!fs.existsSync(BACKUPS_DIR)) fs.mkdirSync(BACKUPS_DIR, { recursive: true });
    const files = fs.readdirSync(BACKUPS_DIR).filter(f => f.endsWith('.sqlite') || f.endsWith('.db')).map(f => {
      const stat = fs.statSync(path.join(BACKUPS_DIR, f));
      return {
        filename: f,
        size: stat.size,
        date: stat.mtime.toISOString()
      };
    });
    files.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
    return res.json({ status: 'success', backups: files });
  } catch (err: any) {
    return res.status(500).json({ status: 'error', message: err.message });
  }
});

export default router;
