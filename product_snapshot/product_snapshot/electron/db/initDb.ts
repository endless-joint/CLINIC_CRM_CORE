import Database from 'better-sqlite3'
import fs from 'fs'
import path from 'path'
import { createHash } from 'node:crypto'
import { app } from 'electron'
import { AppError } from '../../core/errors/AppError'

function hashPin(pin: string): string {
  return createHash('sha256').update(pin, 'utf8').digest('hex')
}

export function initDatabase(): Database.Database {
  const dbPath = path.join(app.getPath('userData'), 'clinic.db')
  const db = new Database(dbPath)
  db.exec('PRAGMA foreign_keys = ON')
  const schemaPath = path.join(import.meta.dirname, 'schema.sql')
  if (!fs.existsSync(schemaPath)) {
    const fallback = path.join(app.getAppPath(), 'electron', 'db', 'schema.sql')
    if (fs.existsSync(fallback)) {
      db.exec(fs.readFileSync(fallback, 'utf-8'))
      try { 
        db.exec('ALTER TABLE patients ADD COLUMN registered_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP') } catch { /* column already exists */ }
      try {
        db.exec('ALTER TABLE patients ADD COLUMN created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP')
      } catch { /* column already exists */ }
      try {
        db.exec('ALTER TABLE patients ADD COLUMN updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP')
      } catch { /* column already exists */ }
      try { 
        db.exec('ALTER TABLE appointments ADD COLUMN specialty_id INTEGER') 
      } catch { 
        /* column already exists */ 
      }
      try { 
        db.exec('ALTER TABLE appointments ADD COLUMN doctor_id INTEGER') 
      } catch { 
        /* column already exists */ 
      }
      try { 
        db.exec('ALTER TABLE appointments ADD COLUMN notes TEXT') 
      } catch { 
        /* column already exists */ 
      }
      try { 
        db.exec('ALTER TABLE appointments ADD COLUMN created_at TEXT') 
      } catch { 
        /* column already exists */ 
      }
      try {
        db.exec('ALTER TABLE appointments ADD COLUMN updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP')
      } catch { /* column already exists */ }
      try { db.exec('ALTER TABLE patients ADD COLUMN lead_source TEXT') } catch { /* column already exists */ }
      try {
        db.exec(`
          UPDATE patients
          SET created_at = COALESCE(created_at, registered_at, CURRENT_TIMESTAMP),
              updated_at = COALESCE(updated_at, created_at, registered_at, CURRENT_TIMESTAMP)
        `)
      } catch { /* ignore */ }
      // Payment methods: always create and seed when empty (no dependency on test reset)
      db.exec(`
        CREATE TABLE IF NOT EXISTS payment_methods (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name TEXT NOT NULL UNIQUE,
          is_active INTEGER DEFAULT 1,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )
      `)
      const pmCount = db.prepare('SELECT COUNT(*) as c FROM payment_methods').get() as { c: number }
      if (pmCount.c === 0) {
        for (const name of ['Cash', 'Card', 'Transfer', 'InstaPay', 'Smart Wallet']) {
          db.prepare('INSERT OR IGNORE INTO payment_methods (name, is_active) VALUES (?, 1)').run(name)
        }
      }
      try {
        db.exec('ALTER TABLE users ADD COLUMN must_change_pin INTEGER DEFAULT 0')
      } catch {
        /* column already exists */
      }
      try {
        const adminExists = db.prepare("SELECT 1 FROM users WHERE LOWER(TRIM(role)) = 'admin' LIMIT 1").get()
        if (!adminExists) {
          const pinHash = hashPin('1234')
          const createdAt = new Date().toISOString()
          try {
            db.prepare(
              'INSERT INTO users (full_name, username, password_hash, pin_hash, role, active, created_at, must_change_pin) VALUES (?, ?, ?, ?, ?, 1, ?, 1)'
            ).run('Admin', 'admin', '', pinHash, 'admin', createdAt)
          } catch {
            db.prepare('INSERT INTO users (username, password_hash, role, active, created_at) VALUES (?, ?, ?, 1, ?)').run('admin', '', 'admin', createdAt)
          }
        }
      } catch { /* ignore */ }
      try {
        const defaultHash = hashPin('1234')
        db.prepare(
          "UPDATE users SET must_change_pin = 1 WHERE LOWER(TRIM(role)) = 'admin' AND pin_hash = ?"
        ).run(defaultHash)
      } catch {
        /* ignore */
      }
      try {
        const cfgExists = db.prepare(
          'SELECT 1 FROM system_configuration WHERE id = 1'
        ).get()
        if (!cfgExists) {
          db.prepare(`
        INSERT INTO system_configuration
          (id, clinic_name, clinic_address, clinic_phone,
           receipt_footer_text, currency_symbol,
           default_shift_opening_balance, default_payment_method)
        VALUES (1, 'العيادة', '', '', 'شكراً لزيارتكم', 'ج.م', 0, 'Cash')
      `).run()
        }
      } catch { /* ignore */ }
      return db
    }
    throw new AppError({
      code: 'SCHEMA_FILE_NOT_FOUND',
      message: 'schema.sql not found next to main script or at electron/db/schema.sql',
      httpStatus: 500,
    })
  }
  const schema = fs.readFileSync(schemaPath, 'utf-8')
  db.exec(schema)
    try { 
    db.exec('ALTER TABLE patients ADD COLUMN registered_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP') 
  } catch { 
    /* column already exists */ 
  }
  try {
    db.exec('ALTER TABLE patients ADD COLUMN created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP')
  } catch {
    /* column already exists */
  }
  try {
    db.exec('ALTER TABLE patients ADD COLUMN updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP')
  } catch {
    /* column already exists */
  }
  try { 
    db.exec('ALTER TABLE appointments ADD COLUMN specialty_id INTEGER') 
  } catch { 
    /* column already exists */ 
  }
  try { 
    db.exec('ALTER TABLE appointments ADD COLUMN doctor_id INTEGER') 
  } catch { 
    /* column already exists */ 
  }
  try { 
    db.exec('ALTER TABLE appointments ADD COLUMN notes TEXT') 
  } catch { 
    /* column already exists */ 
  }
    try { 
    db.exec('ALTER TABLE appointments ADD COLUMN created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP') 
  } catch { 
    /* column already exists */ 
  }
  try { 
    db.exec('ALTER TABLE appointments ADD COLUMN updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP') 
  } catch { 
    /* column already exists */ 
  }
  try {
    db.exec('ALTER TABLE patients ADD COLUMN lead_source TEXT')
  } catch {
    /* column already exists */
  }
  try {
    db.exec(`
      UPDATE patients
      SET created_at = COALESCE(created_at, registered_at, CURRENT_TIMESTAMP),
          updated_at = COALESCE(updated_at, created_at, registered_at, CURRENT_TIMESTAMP)
    `)
  } catch {
    /* ignore */
  }
  try {
    // Keep ALTER TABLE compatible with older SQLite versions (avoid NOT NULL here)
    db.exec('ALTER TABLE specialties ADD COLUMN active INTEGER DEFAULT 1')
  } catch {
    /* column already exists */
  }
  try {
    db.exec('ALTER TABLE doctors ADD COLUMN active INTEGER DEFAULT 1')
  } catch {
    /* column already exists */
  }
  try {
    db.exec('ALTER TABLE services ADD COLUMN active INTEGER DEFAULT 1')
  } catch {
    /* column already exists */
  }
  try {
    db.exec('ALTER TABLE specialties ADD COLUMN created_at TEXT DEFAULT CURRENT_TIMESTAMP')
  } catch {
    /* column already exists */
  }
  try {
    db.exec('ALTER TABLE specialties ADD COLUMN updated_at TEXT DEFAULT CURRENT_TIMESTAMP')
  } catch {
    /* column already exists */
  }
  try {
    db.exec('ALTER TABLE doctors ADD COLUMN created_at TEXT DEFAULT CURRENT_TIMESTAMP')
  } catch {
    /* column already exists */
  }
  try {
    db.exec('ALTER TABLE doctors ADD COLUMN updated_at TEXT DEFAULT CURRENT_TIMESTAMP')
  } catch {
    /* column already exists */
  }
  try {
    db.exec('ALTER TABLE services ADD COLUMN created_at TEXT DEFAULT CURRENT_TIMESTAMP')
  } catch {
    /* column already exists */
  }
  try {
    db.exec('ALTER TABLE services ADD COLUMN updated_at TEXT DEFAULT CURRENT_TIMESTAMP')
  } catch {
    /* column already exists */
  }
  try {
    db.exec('ALTER TABLE appointment_services ADD COLUMN price REAL')
  } catch {
    /* column already exists */
  }
  try {
    db.exec('ALTER TABLE appointment_services ADD COLUMN quantity INTEGER DEFAULT 1')
  } catch {
    /* column already exists */
  }
  try {
    db.exec('ALTER TABLE appointment_services ADD COLUMN line_total REAL DEFAULT 0')
  } catch {
    /* column already exists */
  }
  try {
    db.exec('ALTER TABLE appointment_services ADD COLUMN doctor_id INTEGER')
  } catch {
    /* column already exists */
  }
  try {
    db.exec("ALTER TABLE invoices ADD COLUMN payment_status TEXT DEFAULT 'unpaid'")
  } catch {
    /* column already exists */
  }

  // --- Foundation migrations (idempotent, ALTER TABLE only) ---
  try {
    db.exec("ALTER TABLE services ADD COLUMN service_type TEXT DEFAULT 'procedure'")
  } catch {
    /* column already exists */
  }
  try {
    db.exec("UPDATE services SET service_type = 'procedure' WHERE service_type IS NULL")
  } catch {
    /* ignore */
  }

  try {
    db.exec('ALTER TABLE doctors ADD COLUMN profit_share_pct REAL DEFAULT 0')
  } catch {
    /* column already exists */
  }
  try {
    db.exec('ALTER TABLE doctors ADD COLUMN follow_up_window INTEGER DEFAULT 14')
  } catch {
    /* column already exists */
  }

  try {
    db.exec('ALTER TABLE appointment_services ADD COLUMN doctor_share_pct_snapshot REAL')
  } catch {
    /* column already exists */
  }

  try {
    db.exec('ALTER TABLE patients ADD COLUMN lead_source_id INTEGER')
  } catch {
    /* column already exists */
  }

  // Lead sources table
  db.exec(`
    CREATE TABLE IF NOT EXISTS lead_sources (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      active INTEGER DEFAULT 1,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    )
  `)
  try {
    const existing = db.prepare('SELECT 1 FROM lead_sources LIMIT 1').get()
    if (!existing) {
      db.prepare('INSERT INTO lead_sources (name, active) VALUES (?, 1)').run('Walk-in')
    }
  } catch {
    /* ignore */
  }

  try {
    db.exec('ALTER TABLE invoices ADD COLUMN remaining_balance REAL DEFAULT 0')
  } catch {
    /* column already exists */
  }
  try {
    db.exec(`
      UPDATE invoices SET remaining_balance = final_total - COALESCE(
        (SELECT SUM(paid_amount) FROM payments WHERE payments.invoice_id = invoices.id), 0
      )
    `)
  } catch {
    /* ignore */
  }

  try {
    db.exec("ALTER TABLE payments ADD COLUMN payment_category TEXT DEFAULT 'appointment_payment'")
  } catch {
    /* column already exists */
  }

  try {
    db.exec('ALTER TABLE payments ADD COLUMN wallet_mobile TEXT')
  } catch {
    /* column already exists */
  }

  try {
    db.exec("ALTER TABLE payments ADD COLUMN payment_direction TEXT DEFAULT 'in'")
  } catch {
    /* column already exists */
  }

  try {
    db.exec('ALTER TABLE payments ADD COLUMN related_payment_id INTEGER NULL')
  } catch {
    /* column already exists */
  }

  // Performance indexes (CREATE INDEX IF NOT EXISTS)
  const indexes = [
    'CREATE INDEX IF NOT EXISTS idx_appointments_patient_id ON appointments(patient_id)',
    'CREATE INDEX IF NOT EXISTS idx_appointments_doctor_id ON appointments(doctor_id)',
    'CREATE INDEX IF NOT EXISTS idx_invoices_appointment_id ON invoices(appointment_id)',
    'CREATE INDEX IF NOT EXISTS idx_payments_invoice_id ON payments(invoice_id)',
    'CREATE INDEX IF NOT EXISTS idx_services_doctor_id ON services(doctor_id)',
    'CREATE INDEX IF NOT EXISTS idx_patients_lead_source_id ON patients(lead_source_id)',
    'CREATE INDEX IF NOT EXISTS idx_patients_mobile ON patients(mobile)',
    // Named as in workflow hardening spec (duplicates on same columns are acceptable but guarded by IF NOT EXISTS)
    'CREATE INDEX IF NOT EXISTS idx_patients_mobile_spec ON patients(mobile)',
    'CREATE INDEX IF NOT EXISTS idx_appointments_patient ON appointments(patient_id)',
    'CREATE INDEX IF NOT EXISTS idx_appointments_doctor ON appointments(doctor_id)',
    'CREATE INDEX IF NOT EXISTS idx_invoices_appointment ON invoices(appointment_id)',
    'CREATE INDEX IF NOT EXISTS idx_payments_invoice ON payments(invoice_id)',
    'CREATE INDEX IF NOT EXISTS idx_payments_direction ON payments(payment_direction)',
  ]
  for (const sql of indexes) {
    try {
      db.exec(sql)
    } catch {
      /* index may already exist with different name; ignore */
    }
  }

  // Shifts table (per Financial Operations spec); status: open | closed | locked
  db.exec(`
    CREATE TABLE IF NOT EXISTS shifts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      opened_by_user_id INTEGER,
      opened_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      opening_cash REAL NOT NULL DEFAULT 0,
      closed_at TEXT,
      closing_cash_counted REAL,
      closing_cash_expected REAL,
      difference_amount REAL,
      status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed', 'locked')),
      closed_by_user_id INTEGER,
      FOREIGN KEY (opened_by_user_id) REFERENCES users(id)
    )
  `)
  try {
    db.exec('CREATE TABLE IF NOT EXISTS shift_closures (id INTEGER PRIMARY KEY AUTOINCREMENT, shift_id INTEGER NOT NULL, expected_cash REAL NOT NULL, counted_cash REAL NOT NULL, discrepancy_amount REAL NOT NULL, discrepancy_note TEXT, closed_by_user_id INTEGER, closed_at TEXT NOT NULL, closure_snapshot_json TEXT, FOREIGN KEY (shift_id) REFERENCES shifts(id))')
  } catch { /* ignore */ }
  try {
    db.exec('CREATE TABLE IF NOT EXISTS admin_override_audit (id INTEGER PRIMARY KEY AUTOINCREMENT, original_entity_type TEXT NOT NULL, original_entity_id INTEGER NOT NULL, override_reason TEXT NOT NULL, admin_user_id INTEGER, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, reversal_ledger_entry_id INTEGER, FOREIGN KEY (admin_user_id) REFERENCES users(id))')
  } catch { /* ignore */ }
  try {
    db.exec('CREATE TABLE IF NOT EXISTS cash_mismatch_alerts (id INTEGER PRIMARY KEY AUTOINCREMENT, shift_id INTEGER NOT NULL, closure_id INTEGER, discrepancy_amount REAL NOT NULL, discrepancy_note TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, acknowledged INTEGER DEFAULT 0, FOREIGN KEY (shift_id) REFERENCES shifts(id), FOREIGN KEY (closure_id) REFERENCES shift_closures(id))')
  } catch { /* ignore */ }
  try {
    db.exec('ALTER TABLE payments ADD COLUMN shift_id INTEGER')
  } catch {
    /* column already exists */
  }
  try {
    db.exec('CREATE INDEX IF NOT EXISTS idx_payments_shift_id ON payments(shift_id)')
  } catch {
    /* index may already exist */
  }

  // Petty cash transactions (per Financial Operations spec)
  db.exec(`
    CREATE TABLE IF NOT EXISTS petty_cash_transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      shift_id INTEGER NOT NULL,
      amount REAL NOT NULL,
      description TEXT,
      direction TEXT NOT NULL CHECK (direction IN ('in', 'out')),
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (shift_id) REFERENCES shifts(id)
    )
  `)

  // Services master + invoice line items + doctor commissions (ERP billing foundation)
  db.exec(`
    CREATE TABLE IF NOT EXISTS services_master (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      default_price REAL NOT NULL DEFAULT 0,
      default_doctor_commission_percent REAL NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `)
  db.exec(`
    CREATE TABLE IF NOT EXISTS invoice_line_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      invoice_id INTEGER NOT NULL,
      service_id INTEGER NULL,
      doctor_id INTEGER NULL,
      service_name_snapshot TEXT NOT NULL,
      unit_price REAL NOT NULL DEFAULT 0,
      quantity INTEGER NOT NULL DEFAULT 1,
      line_total REAL NOT NULL DEFAULT 0,
      doctor_commission_percent_snapshot REAL NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (invoice_id) REFERENCES invoices(id),
      FOREIGN KEY (service_id) REFERENCES services_master(id),
      FOREIGN KEY (doctor_id) REFERENCES doctors(id)
    )
  `)
  db.exec(`
    CREATE TABLE IF NOT EXISTS doctor_commissions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      invoice_id INTEGER NOT NULL,
      doctor_id INTEGER NOT NULL,
      line_item_id INTEGER NOT NULL,
      commission_amount REAL NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (invoice_id) REFERENCES invoices(id),
      FOREIGN KEY (doctor_id) REFERENCES doctors(id),
      FOREIGN KEY (line_item_id) REFERENCES invoice_line_items(id)
    )
  `)
  try {
    db.exec('CREATE INDEX IF NOT EXISTS idx_invoice_line_items_invoice_id ON invoice_line_items(invoice_id)')
  } catch {
    /* index may already exist */
  }
  try {
    db.exec('CREATE INDEX IF NOT EXISTS idx_doctor_commissions_invoice_id ON doctor_commissions(invoice_id)')
  } catch {
    /* index may already exist */
  }

  // Patient wallet (idempotent)
  db.exec(`
    CREATE TABLE IF NOT EXISTS patient_wallet_transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      patient_id INTEGER NOT NULL,
      amount REAL NOT NULL,
      direction TEXT NOT NULL CHECK(direction IN ('credit','debit')),
      type TEXT NOT NULL,
      related_invoice_id INTEGER,
      related_payment_id INTEGER,
      note TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
  `)
  try {
    db.exec('CREATE INDEX IF NOT EXISTS idx_wallet_tx_patient_id ON patient_wallet_transactions(patient_id)')
  } catch {
    /* index may already exist */
  }
  try {
    db.exec(`
      CREATE VIEW IF NOT EXISTS patient_wallet_balance AS
      SELECT patient_id, COALESCE(SUM(CASE WHEN direction='credit' THEN amount WHEN direction='debit' THEN -amount END),0) AS balance
      FROM patient_wallet_transactions
      GROUP BY patient_id
    `)
  } catch {
    /* view may not be supported or already exist; balance computed in IPC */
  }

  // Payment methods configuration (governance) — single source of truth: is_active
  db.exec(`
    CREATE TABLE IF NOT EXISTS payment_methods (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      is_active INTEGER DEFAULT 1,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `)
  try {
    db.exec('ALTER TABLE payment_methods ADD COLUMN is_active INTEGER DEFAULT 1')
  } catch { /* column may exist */ }
  try {
    db.exec('ALTER TABLE payment_methods ADD COLUMN type TEXT')
  } catch { /* column may exist */ }
  try {
    db.exec('ALTER TABLE payment_methods ADD COLUMN receiving_number TEXT')
  } catch { /* column may exist */ }
  try {
    const info = db.prepare('PRAGMA table_info(payment_methods)').all() as { name: string }[]
    const hasActive = info.some((c) => c.name === 'active')
    if (hasActive) {
      db.exec('UPDATE payment_methods SET is_active = COALESCE(active, 1) WHERE is_active IS NULL')
    }
  } catch { /* ignore */ }
  try {
    const count = db.prepare('SELECT COUNT(*) as c FROM payment_methods').get() as { c: number }
    if (count.c === 0) {
      for (const name of ['Cash', 'Card', 'Transfer', 'InstaPay', 'Smart Wallet']) {
        db.prepare('INSERT OR IGNORE INTO payment_methods (name, is_active) VALUES (?, 1)').run(name)
      }
    }
  } catch {
    /* ignore */
  }

  // Users: add pin_hash for PIN-based login (governance)
  try {
    db.exec('ALTER TABLE users ADD COLUMN pin_hash TEXT')
  } catch {
    /* column already exists */
  }
  try {
    db.exec('ALTER TABLE users ADD COLUMN pin TEXT')
  } catch {
    /* column already exists */
  }
  try {
    db.exec('ALTER TABLE users ADD COLUMN must_change_pin INTEGER DEFAULT 0')
  } catch {
    /* column already exists */
  }
  try {
    const adminExists = db.prepare(
      "SELECT 1 FROM users WHERE LOWER(TRIM(role)) = 'admin' LIMIT 1"
    ).get()
    if (!adminExists) {
      const pinHash = hashPin('1234')
      const createdAt = new Date().toISOString()
  try {
        db.prepare(
          'INSERT INTO users (full_name, username, password_hash, pin_hash, role, active, created_at, must_change_pin) VALUES (?, ?, ?, ?, ?, 1, ?, 1)'
        ).run('Admin', 'admin', '', pinHash, 'admin', createdAt)
      } catch {
        db.prepare(
          'INSERT INTO users (username, password_hash, role, active, created_at) VALUES (?, ?, ?, 1, ?)'
        ).run('admin', '', 'admin', createdAt)
      }
    }
  } catch {
    /* ignore */
  }
  try {
    const defaultHash = hashPin('1234')
    db.prepare(
      "UPDATE users SET must_change_pin = 1 WHERE LOWER(TRIM(role)) = 'admin' AND pin_hash = ?"
    ).run(defaultHash)
  } catch {
    /* ignore */
  }

  try {
    const cfgExists = db.prepare(
      'SELECT 1 FROM system_configuration WHERE id = 1'
    ).get()
    if (!cfgExists) {
      db.prepare(`
        INSERT INTO system_configuration
          (id, clinic_name, clinic_address, clinic_phone,
           receipt_footer_text, currency_symbol,
           default_shift_opening_balance, default_payment_method)
        VALUES (1, 'العيادة', '', '', 'شكراً لزيارتكم', 'ج.م', 0, 'Cash')
      `).run()
    }
  } catch {
    /* ignore */
  }

  return db
}
