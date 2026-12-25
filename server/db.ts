import initSqlJs, { Database } from 'sql.js';
import fs from 'fs';
import path from 'path';
import bcrypt from 'bcryptjs';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const UPLOADS_DIR = path.resolve(process.cwd(), 'uploads/receipts');
const DOCUMENTS_DIR = path.resolve(process.cwd(), 'uploads/documents');
const BACKUPS_DIR = path.resolve(process.cwd(), 'backups');
const DB_FILE = path.join(DATA_DIR, 'ledger.sqlite');

// Ensure required directories exist
for (const dir of [DATA_DIR, UPLOADS_DIR, DOCUMENTS_DIR, BACKUPS_DIR]) {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

let dbInstance: Database | null = null;
let dbInitPromise: Promise<Database> | null = null;

export async function getDb(): Promise<Database> {
  if (dbInstance) return dbInstance;
  if (dbInitPromise) return dbInitPromise;

  dbInitPromise = (async () => {
    const SQL = await initSqlJs();

    let instance: Database;
    if (fs.existsSync(DB_FILE)) {
      try {
        const fileBuffer = fs.readFileSync(DB_FILE);
        instance = new SQL.Database(fileBuffer);
      } catch (err) {
        console.error('Failed to read existing database file, creating a fresh one:', err);
        instance = new SQL.Database();
      }
    } else {
      console.log('No database found — creating fresh SQLite database with default admin login.');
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

export function persistDb() {
  if (!dbInstance) return;
  try {
    const data = dbInstance.export();
    const buffer = Buffer.from(data);
    fs.writeFileSync(DB_FILE, buffer);
  } catch (err) {
    console.error('Failed to persist database to disk:', err);
  }
}

export async function restoreDbFromBuffer(buffer: Buffer): Promise<void> {
  const SQL = await initSqlJs();
  let testDb: Database;
  try {
    testDb = new SQL.Database(buffer);
  } catch (err: any) {
    throw new Error('Corrupted or invalid SQLite database binary.');
  }

  // Validate that required tables exist
  const tablesRes = testDb.exec("SELECT name FROM sqlite_master WHERE type='table';");
  const tableNames = (tablesRes[0]?.values || []).map(row => String(row[0]));

  if (!tableNames.includes('users') || !tableNames.includes('transactions')) {
    throw new Error('Database is missing required Cadence tables (users, transactions).');
  }

  // Ensure schema migrations/defaults
  initSchema(testDb);

  dbInstance = testDb;
  persistDb();
}

function initSchema(db: Database) {
  // 1. Users table (password_hash instead of plaintext)
  db.run(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT UNIQUE,
      phone_number TEXT,
      password_hash TEXT,
      is_admin INTEGER NOT NULL DEFAULT 0,
      admin_roles TEXT,
      requires_password_change INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      last_emailed TEXT,
      needs_review INTEGER NOT NULL DEFAULT 0,
      review_reason TEXT,
      review_tagged_at TEXT,
      review_tagged_by TEXT
    );
  `);

  // Safe migrations for review & role columns first to ensure all columns exist
  try {
    db.run("ALTER TABLE users ADD COLUMN admin_roles TEXT;");
  } catch (e) {}
  try {
    db.run("ALTER TABLE users ADD COLUMN needs_review INTEGER NOT NULL DEFAULT 0;");
  } catch (e) {}
  try {
    db.run("ALTER TABLE users ADD COLUMN review_reason TEXT;");
  } catch (e) {}
  try {
    db.run("ALTER TABLE users ADD COLUMN review_tagged_at TEXT;");
  } catch (e) {}
  try {
    db.run("ALTER TABLE users ADD COLUMN review_tagged_by TEXT;");
  } catch (e) {}

  // Backfill granular admin_roles for legacy databases
  try {
    db.run(
      `UPDATE users SET admin_roles = '["full"]' WHERE is_admin = 1 AND (admin_roles IS NULL OR TRIM(admin_roles) = '')`
    );
    db.run(
      `UPDATE users SET admin_roles = '[]' WHERE is_admin = 0 AND (admin_roles IS NULL OR TRIM(admin_roles) = '')`
    );
  } catch (e) {}

  // Migration: If existing users table has email NOT NULL, rebuild it to allow nullable emails
  try {
    const colInfo = db.exec("PRAGMA table_info(users);");
    const emailCol = colInfo[0]?.values?.find((r: any[]) => r[1] === 'email');
    if (emailCol && emailCol[3] === 1) {
      db.run("PRAGMA foreign_keys=off;");
      db.run(`CREATE TABLE users_temp (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        email TEXT UNIQUE,
        phone_number TEXT,
        password_hash TEXT,
        is_admin INTEGER NOT NULL DEFAULT 0,
        admin_roles TEXT,
        requires_password_change INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        last_emailed TEXT,
        needs_review INTEGER NOT NULL DEFAULT 0,
        review_reason TEXT,
        review_tagged_at TEXT,
        review_tagged_by TEXT
      );`);
      db.run(`INSERT INTO users_temp SELECT id, name, email, phone_number, password_hash, is_admin, admin_roles, requires_password_change, created_at, last_emailed, needs_review, review_reason, review_tagged_at, review_tagged_by FROM users;`);
      db.run("DROP TABLE users;");
      db.run("ALTER TABLE users_temp RENAME TO users;");
      db.run("PRAGMA foreign_keys=on;");
    }
  } catch (migErr) {
    console.error('Failed to run users table nullable email migration:', migErr);
  }

  // 2. Students table (relational schema linked to user/parent)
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

  // Migration: Ensure is_inactive column exists in students table
  try {
    db.run("ALTER TABLE students ADD COLUMN is_inactive INTEGER NOT NULL DEFAULT 0;");
  } catch (e) {}

  // 3. Transactions table (authoritative double-entry tracking)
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
      payment_type TEXT,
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

  // Migration: Ensure fiscal_year column exists in transactions table
  try {
    db.run("ALTER TABLE transactions ADD COLUMN fiscal_year INTEGER;");
  } catch (e) {}

  // Migration: Ensure payment_type column exists in transactions table
  try {
    db.run("ALTER TABLE transactions ADD COLUMN payment_type TEXT;");
  } catch (e) {}

  // 4. Categories table
  db.run(`
    CREATE TABLE IF NOT EXISTS categories (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      type TEXT NOT NULL CHECK(type IN ('credit', 'debit')),
      UNIQUE(name, type)
    );
  `);

  // 5. Settings table (Key-Value)
  db.run(`
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `);

  // 6. Audit Logs table (secure accountability tracking)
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

  // 7. User Notes table (Internal comments and pinned account statuses)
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

  // 8. Password Resets table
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
  try {
    db.run("ALTER TABLE password_resets ADD COLUMN login_id TEXT;");
  } catch (e) {}

  // 9. Persistent Email Queue table (rate-limited strictly under 25 emails/minute)
  db.run(`
    CREATE TABLE IF NOT EXISTS email_queue (
      id TEXT PRIMARY KEY,
      to_email TEXT NOT NULL,
      to_name TEXT,
      subject TEXT NOT NULL,
      message TEXT NOT NULL,
      html_message TEXT,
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
  try {
    const eqInfo = db.exec('PRAGMA table_info(email_queue);');
    if (eqInfo.length > 0) {
      const eqCols = eqInfo[0].values.map((v: any[]) => v[1]);
      if (!eqCols.includes('html_message')) {
        db.run('ALTER TABLE email_queue ADD COLUMN html_message TEXT;');
      }
    }
  } catch (e) {}
  db.run(`CREATE INDEX IF NOT EXISTS idx_email_queue_status_priority ON email_queue(status, priority DESC, created_at ASC);`);
  db.run(`CREATE INDEX IF NOT EXISTS idx_email_queue_sent_at ON email_queue(sent_at);`);

  // 10. Assets table (Instruments, Equipment, Music, Uniforms, etc.)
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
      composer TEXT,
      arranger TEXT,
      music_genre TEXT,
      music_difficulty TEXT,
      music_ensemble_type TEXT,
      music_instrumentation TEXT,
      music_publisher TEXT,
      checked_out_student_id TEXT,
      checked_out_user_id TEXT,
      checked_out_at TEXT,
      due_date TEXT,
      checkout_notes TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);

  // Safe migrations for Music Library columns on existing databases
  for (const colDef of [
    'composer TEXT',
    'arranger TEXT',
    'music_genre TEXT',
    'music_difficulty TEXT',
    'music_ensemble_type TEXT',
    'music_instrumentation TEXT',
    'music_publisher TEXT',
  ]) {
    try {
      db.run(`ALTER TABLE assets ADD COLUMN ${colDef};`);
    } catch (e) {}
  }

  db.run(`CREATE INDEX IF NOT EXISTS idx_assets_status ON assets(status);`);
  db.run(`CREATE INDEX IF NOT EXISTS idx_assets_location ON assets(location);`);
  db.run(`CREATE INDEX IF NOT EXISTS idx_assets_category ON assets(category);`);
  db.run(`CREATE INDEX IF NOT EXISTS idx_assets_student ON assets(checked_out_student_id);`);
  db.run(`CREATE INDEX IF NOT EXISTS idx_assets_user ON assets(checked_out_user_id);`);
  db.run(`CREATE INDEX IF NOT EXISTS idx_assets_music_genre ON assets(music_genre);`);
  db.run(`CREATE INDEX IF NOT EXISTS idx_assets_music_difficulty ON assets(music_difficulty);`);

  // 11. Asset Custody History table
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

  // 12. Native Calendar Events table
  db.run(`
    CREATE TABLE IF NOT EXISTS calendar_events (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      description TEXT,
      category TEXT NOT NULL DEFAULT 'General',
      location TEXT,
      location_address TEXT,
      latitude REAL,
      longitude REAL,
      place_id TEXT,
      start_date TEXT NOT NULL,
      end_date TEXT NOT NULL,
      is_all_day INTEGER NOT NULL DEFAULT 0,
      start_date_str TEXT,
      end_date_str TEXT,
      volunteer_enabled INTEGER NOT NULL DEFAULT 0,
      volunteer_instructions TEXT,
      created_by TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);
  // Migrate existing calendar_events table if volunteer columns are missing
  try {
    const calColInfo = db.exec('PRAGMA table_info(calendar_events);');
    if (calColInfo.length > 0 && calColInfo[0].values.length > 0) {
      const calCols = calColInfo[0].values.map(v => String(v[1]));
      if (!calCols.includes('volunteer_enabled')) {
        db.run('ALTER TABLE calendar_events ADD COLUMN volunteer_enabled INTEGER NOT NULL DEFAULT 0;');
      }
      if (!calCols.includes('volunteer_instructions')) {
        db.run('ALTER TABLE calendar_events ADD COLUMN volunteer_instructions TEXT;');
      }
    }
  } catch (e) {
    console.warn('calendar_events volunteer column migration warning:', e);
  }
  db.run(`CREATE INDEX IF NOT EXISTS idx_calendar_events_start_date ON calendar_events(start_date);`);
  db.run(`CREATE INDEX IF NOT EXISTS idx_calendar_events_category ON calendar_events(category);`);

  // 12b. Volunteer Signup Slots & Signups tables (integrated with Calendar Events)
  db.run(`
    CREATE TABLE IF NOT EXISTS volunteer_slots (
      id TEXT PRIMARY KEY,
      event_id TEXT NOT NULL,
      role_title TEXT NOT NULL,
      shift_time TEXT,
      spots_needed INTEGER NOT NULL DEFAULT 1,
      sort_order INTEGER NOT NULL DEFAULT 0,
      notes TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (event_id) REFERENCES calendar_events(id) ON DELETE CASCADE
    );
  `);
  db.run(`CREATE INDEX IF NOT EXISTS idx_volunteer_slots_event_id ON volunteer_slots(event_id, sort_order ASC);`);

  db.run(`
    CREATE TABLE IF NOT EXISTS volunteer_signups (
      id TEXT PRIMARY KEY,
      event_id TEXT NOT NULL,
      slot_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      login_id TEXT,
      actor_key TEXT NOT NULL,
      login_type TEXT NOT NULL DEFAULT 'primary',
      volunteer_name TEXT NOT NULL,
      volunteer_email TEXT,
      notes TEXT,
      created_at TEXT NOT NULL,
      UNIQUE(slot_id, actor_key),
      FOREIGN KEY (event_id) REFERENCES calendar_events(id) ON DELETE CASCADE,
      FOREIGN KEY (slot_id) REFERENCES volunteer_slots(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );
  `);
  db.run(`CREATE INDEX IF NOT EXISTS idx_volunteer_signups_event_id ON volunteer_signups(event_id);`);
  db.run(`CREATE INDEX IF NOT EXISTS idx_volunteer_signups_slot_id ON volunteer_signups(slot_id);`);
  db.run(`CREATE INDEX IF NOT EXISTS idx_volunteer_signups_actor_key ON volunteer_signups(actor_key);`);

  // 13. Individual Account Logins table (additional Parent & Student logins tied to a Family Account)
  db.run(`
    CREATE TABLE IF NOT EXISTS account_logins (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      login_type TEXT NOT NULL CHECK(login_type IN ('parent', 'student')),
      student_id TEXT,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      phone_number TEXT,
      password_hash TEXT NOT NULL,
      is_admin INTEGER NOT NULL DEFAULT 0,
      admin_roles TEXT NOT NULL DEFAULT '[]',
      requires_password_change INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE
    );
  `);
  // Migrate existing account_logins table if is_admin / admin_roles columns are missing
  try {
    const loginColInfo = db.exec('PRAGMA table_info(account_logins);');
    if (loginColInfo.length > 0 && loginColInfo[0].values.length > 0) {
      const loginCols = loginColInfo[0].values.map(v => String(v[1]));
      if (!loginCols.includes('is_admin')) {
        db.run('ALTER TABLE account_logins ADD COLUMN is_admin INTEGER NOT NULL DEFAULT 0;');
      }
      if (!loginCols.includes('admin_roles')) {
        db.run("ALTER TABLE account_logins ADD COLUMN admin_roles TEXT NOT NULL DEFAULT '[]';");
      }
    }
  } catch (e) {
    console.warn('account_logins admin role column migration warning:', e);
  }
  db.run(`CREATE INDEX IF NOT EXISTS idx_account_logins_user_id ON account_logins(user_id);`);
  db.run(`CREATE INDEX IF NOT EXISTS idx_account_logins_student_id ON account_logins(student_id);`);

  // 14. Fundraisers & Progress Updates tables (with optional Event Calendar integration)
  db.run(`
    CREATE TABLE IF NOT EXISTS fundraisers (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      description TEXT,
      category TEXT NOT NULL DEFAULT 'General',
      goal_amount REAL NOT NULL DEFAULT 0,
      raised_amount REAL NOT NULL DEFAULT 0,
      start_date TEXT,
      due_date TEXT,
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('upcoming', 'active', 'completed', 'archived')),
      fundraising_url TEXT,
      fundraising_url_label TEXT,
      organizer_name TEXT,
      sync_start_to_calendar INTEGER NOT NULL DEFAULT 1,
      start_calendar_event_id TEXT,
      sync_to_calendar INTEGER NOT NULL DEFAULT 1,
      calendar_event_id TEXT,
      created_by TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);
  // Safe migration for start_calendar_event_id / sync_start_to_calendar on existing databases
  try {
    const fundColInfo = db.exec('PRAGMA table_info(fundraisers);');
    if (fundColInfo.length > 0 && fundColInfo[0].values.length > 0) {
      const fundCols = fundColInfo[0].values.map(v => String(v[1]));
      if (!fundCols.includes('sync_start_to_calendar')) {
        db.run('ALTER TABLE fundraisers ADD COLUMN sync_start_to_calendar INTEGER NOT NULL DEFAULT 1;');
      }
      if (!fundCols.includes('start_calendar_event_id')) {
        db.run('ALTER TABLE fundraisers ADD COLUMN start_calendar_event_id TEXT;');
      }
    }
  } catch (e) {
    console.warn('fundraisers start calendar column migration warning:', e);
  }
  db.run(`CREATE INDEX IF NOT EXISTS idx_fundraisers_status ON fundraisers(status);`);
  db.run(`CREATE INDEX IF NOT EXISTS idx_fundraisers_due_date ON fundraisers(due_date);`);
  db.run(`CREATE INDEX IF NOT EXISTS idx_fundraisers_calendar_event_id ON fundraisers(calendar_event_id);`);
  db.run(`CREATE INDEX IF NOT EXISTS idx_fundraisers_start_calendar_event_id ON fundraisers(start_calendar_event_id);`);

  db.run(`
    CREATE TABLE IF NOT EXISTS fundraiser_updates (
      id TEXT PRIMARY KEY,
      fundraiser_id TEXT NOT NULL,
      previous_amount REAL NOT NULL DEFAULT 0,
      new_amount REAL NOT NULL DEFAULT 0,
      delta_amount REAL NOT NULL DEFAULT 0,
      note TEXT,
      actor_name TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (fundraiser_id) REFERENCES fundraisers(id) ON DELETE CASCADE
    );
  `);
  db.run(`CREATE INDEX IF NOT EXISTS idx_fundraiser_updates_fundraiser_id ON fundraiser_updates(fundraiser_id, created_at DESC);`);

  // 15. Document Management & Entity Attachments (Events & Fundraisers)
  db.run(`
    CREATE TABLE IF NOT EXISTS documents (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      description TEXT,
      category TEXT NOT NULL DEFAULT 'General',
      original_filename TEXT NOT NULL,
      stored_filename TEXT NOT NULL UNIQUE,
      mime_type TEXT NOT NULL,
      file_size INTEGER NOT NULL DEFAULT 0,
      is_image INTEGER NOT NULL DEFAULT 0,
      uploaded_by TEXT NOT NULL,
      uploaded_by_id TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);
  db.run(`CREATE INDEX IF NOT EXISTS idx_documents_category ON documents(category);`);
  db.run(`CREATE INDEX IF NOT EXISTS idx_documents_is_image ON documents(is_image);`);

  db.run(`
    CREATE TABLE IF NOT EXISTS document_attachments (
      id TEXT PRIMARY KEY,
      document_id TEXT NOT NULL,
      entity_type TEXT NOT NULL CHECK(entity_type IN ('event', 'fundraiser')),
      entity_id TEXT NOT NULL,
      attached_by TEXT,
      created_at TEXT NOT NULL,
      UNIQUE(document_id, entity_type, entity_id),
      FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE CASCADE
    );
  `);
  db.run(`CREATE INDEX IF NOT EXISTS idx_doc_attachments_entity ON document_attachments(entity_type, entity_id);`);
  db.run(`CREATE INDEX IF NOT EXISTS idx_doc_attachments_doc_id ON document_attachments(document_id);`);

  // 16. Push Notifications & Per-Recipient Message History
  db.run(`
    CREATE TABLE IF NOT EXISTS push_subscriptions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      login_id TEXT NOT NULL DEFAULT '',
      login_type TEXT NOT NULL DEFAULT 'primary',
      endpoint TEXT NOT NULL UNIQUE,
      p256dh TEXT NOT NULL,
      auth TEXT NOT NULL,
      user_agent TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);
  db.run(`CREATE INDEX IF NOT EXISTS idx_push_subs_user ON push_subscriptions(user_id, login_id);`);

  db.run(`
    CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'general',
      priority TEXT NOT NULL DEFAULT 'normal',
      action_view TEXT,
      action_entity_id TEXT,
      audience_type TEXT NOT NULL DEFAULT 'all',
      audience_label TEXT,
      sender_user_id TEXT,
      sender_name TEXT NOT NULL,
      push_attempted INTEGER NOT NULL DEFAULT 0,
      push_delivered INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );
  `);
  db.run(`CREATE INDEX IF NOT EXISTS idx_notifications_created_at ON notifications(created_at DESC);`);

  db.run(`
    CREATE TABLE IF NOT EXISTS notification_recipients (
      id TEXT PRIMARY KEY,
      notification_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      login_id TEXT NOT NULL DEFAULT '',
      login_type TEXT NOT NULL DEFAULT 'primary',
      is_read INTEGER NOT NULL DEFAULT 0,
      read_at TEXT,
      is_deleted INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      UNIQUE(notification_id, user_id, login_id),
      FOREIGN KEY (notification_id) REFERENCES notifications(id) ON DELETE CASCADE
    );
  `);
  db.run(`CREATE INDEX IF NOT EXISTS idx_notif_rec_inbox ON notification_recipients(user_id, login_id, is_deleted, is_read, created_at DESC);`);
  db.run(`CREATE INDEX IF NOT EXISTS idx_notif_rec_notif_id ON notification_recipients(notification_id);`);

  // Seed default admin if no users exist
  const adminCheck = db.exec("SELECT COUNT(*) as count FROM users WHERE is_admin = 1 AND id != 'system_master_account'");
  const adminCount = adminCheck.length > 0 && adminCheck[0].values.length > 0 ? (adminCheck[0].values[0][0] as number) : 0;

  if (adminCount === 0) {
    const salt = bcrypt.genSaltSync(10);
    const passwordHash = bcrypt.hashSync('123admin!', salt);
    const now = new Date().toISOString();

    db.run(
      `INSERT OR REPLACE INTO users (id, name, email, phone_number, password_hash, is_admin, admin_roles, requires_password_change, created_at)
       VALUES (?, ?, ?, ?, ?, 1, '["full"]', 1, ?)`,
      ['admin_default_1', 'System Admin', 'admin@example.com', '(555) 010-0000', passwordHash, now]
    );

    // Initial audit log
    db.run(
      `INSERT INTO audit_logs (id, action, actor_name, actor_id, details, timestamp)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        'audit_init_' + Date.now(),
        'SYSTEM_INIT',
        'System',
        'system',
        'Default administrator account initialized (admin@example.com)',
        now
      ]
    );
  }

  // Seed system master account if missing
  const masterCheck = db.exec("SELECT COUNT(*) as count FROM users WHERE id = 'system_master_account'");
  const masterCount = masterCheck.length > 0 && masterCheck[0].values.length > 0 ? (masterCheck[0].values[0][0] as number) : 0;
  if (masterCount === 0) {
    const now = new Date().toISOString();
    db.run(
      `INSERT OR REPLACE INTO users (id, name, email, phone_number, password_hash, is_admin, admin_roles, requires_password_change, created_at)
       VALUES (?, ?, ?, ?, ?, 0, '[]', 0, ?)`,
      ['system_master_account', 'Master Account', 'master@ledger.internal', null, 'LOCKED_SYSTEM_ACCOUNT', now]
    );
  }

  // Seed default categories if empty
  const catCheck = db.exec('SELECT COUNT(*) FROM categories');
  const catCount = catCheck.length > 0 && catCheck[0].values.length > 0 ? (catCheck[0].values[0][0] as number) : 0;
  if (catCount === 0) {
    const defaultCats = [
      { id: 'cat_fees', name: 'Fees', type: 'credit' },
      { id: 'cat_fundraiser', name: 'Fundraiser', type: 'credit' },
      { id: 'cat_donation', name: 'Donation', type: 'credit' },
      { id: 'cat_writeoff', name: 'Write-Off', type: 'credit' },
      { id: 'cat_gear', name: 'Uniform & Gear', type: 'debit' },
      { id: 'cat_travel', name: 'Travel & Transport', type: 'debit' },
      { id: 'cat_equipment', name: 'Equipment', type: 'debit' },
      { id: 'cat_competition', name: 'Competitions', type: 'debit' },
    ];
    for (const c of defaultCats) {
      db.run('INSERT INTO categories (id, name, type) VALUES (?, ?, ?)', [c.id, c.name, c.type]);
    }
  } else {
    // Ensure Write-Off category exists in existing database
    db.run("INSERT OR IGNORE INTO categories (id, name, type) VALUES ('cat_writeoff', 'Write-Off', 'credit');");
  }

  // Seed default settings if empty
  const defaultSettings: Record<string, string> = {
    title: 'Cadence',
    treasurerName: 'System Admin',
    treasurerEmail: 'admin@example.com',
    reminderTemplate: 'Dear {name},\n\nThis is a friendly reminder that your student account currently has an outstanding balance of {balance}. Please review your dashboard statement at your earliest convenience.\n\nThank you,\n{treasurerName}',
    fiscalYearStart: '07-01',
    schoolYearStart: '08-01',
    titleFont: 'Inter',
    colorTheme: 'blue',
    themeStyle: 'classic',
    paymentUrl: '',
    paymentMethod: 'url',
    squareApplicationId: '',
    squareAccessToken: '',
    squareLocationId: '',
    squareEnvironment: 'sandbox',
    squareCurrency: 'USD',
    publicReceiptAutoSend: '1',
    publicReceiptFooter: 'Thank you for supporting our program! Please retain this email receipt for your records.',
    masterAccountEnabled: '1',
    masterAccountMirroring: '1',
    masterAccountName: 'Master Account',
    csvExportDetailMode: 'detail',
    calendarEnabled: '1',
    volunteerSignupsEnabled: '1',
    fundraisingEnabled: '1',
    pushNotificationsEnabled: '1',
    calendarName: '',
    assetManagementEnabled: '1',
    musicLibraryEnabled: '1',
    studentShowFinancials: '0',
    assetReminderSubject: 'Asset Return Reminder: {assetName} ({assetTag})',
    assetReminderTemplate: 'Dear {name},\n\nThis is a friendly reminder regarding the {category} checked out to {studentName}:\n\n• Asset: {assetName} ({assetTag})\n• Checked Out: {checkedOutDate}\n• Return Due Date: {dueDate}\n• Condition: {condition}\n\nPlease return this item to {location} or reply to let us know if you need an extension.\n\nThank you,\n{treasurerName}'
  };

  for (const [k, v] of Object.entries(defaultSettings)) {
    const existing = db.exec(`SELECT value FROM settings WHERE key = '${k}'`);
    if (existing.length === 0 || existing[0].values.length === 0) {
      db.run('INSERT INTO settings (key, value) VALUES (?, ?)', [k, v]);
    }
  }

  // Migrate untouched legacy default brand title to Cadence (leaves any custom org title intact)
  db.run("UPDATE settings SET value = 'Cadence' WHERE key = 'title' AND value = 'LedgerSystem'");

  // Only sync mirrored master transactions on startup if mirroring is enabled
  const mirrorSettingCheck = db.exec("SELECT value FROM settings WHERE key = 'masterAccountMirroring'");
  const isMirroringOn =
    mirrorSettingCheck.length === 0 ||
    mirrorSettingCheck[0].values.length === 0 ||
    mirrorSettingCheck[0].values[0][0] === '1';

  if (isMirroringOn) {
    // Ensure mirrored master transactions use student name and inherit fiscal_year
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
