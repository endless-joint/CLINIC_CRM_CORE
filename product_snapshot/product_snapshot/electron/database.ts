import Database from 'better-sqlite3'
import { createHash } from 'node:crypto'
import { appConfig } from '../config/app.config'
import { AppError, normalizeUnknownError } from '../core/errors/AppError'
import { initDatabase as initDbFromSchema } from './db/initDb'
import { logDatabaseFailure } from './services/crashLogger'

function hashPin(pin: string): string {
  return createHash('sha256').update(pin, 'utf8').digest('hex')
}

let db: Database.Database
let currentSessionUser: { id: number; role: string } | null = null

/** Safe migrations: add missing columns without destroying data. Ignore duplicate column errors. */
function runDefensiveMigrations(database: Database.Database): void {
  const migrations: string[] = [
    "ALTER TABLE invoices ADD COLUMN payment_status TEXT DEFAULT 'unpaid'",
    'ALTER TABLE invoices ADD COLUMN remaining_balance REAL DEFAULT 0',
    'ALTER TABLE doctors ADD COLUMN profit_share_pct REAL DEFAULT 0',
    'ALTER TABLE doctors ADD COLUMN follow_up_window INTEGER DEFAULT 14',
    'ALTER TABLE patients ADD COLUMN lead_source_id INTEGER',
    'ALTER TABLE patients ADD COLUMN created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP',
    'ALTER TABLE patients ADD COLUMN updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP',
    'ALTER TABLE appointment_services ADD COLUMN price REAL',
    'ALTER TABLE appointment_services ADD COLUMN quantity INTEGER DEFAULT 1',
    'ALTER TABLE appointment_services ADD COLUMN line_total REAL DEFAULT 0',
    'ALTER TABLE appointment_services ADD COLUMN doctor_id INTEGER',
    "ALTER TABLE payments ADD COLUMN payment_category TEXT DEFAULT 'appointment_payment'",
    'ALTER TABLE payments ADD COLUMN wallet_mobile TEXT',
    "ALTER TABLE payments ADD COLUMN payment_direction TEXT DEFAULT 'in'",
  ]
  for (const sql of migrations) {
    try {
      database.exec(sql)
    } catch {
      /* duplicate column or already exists - ignore */
    }
  }
  try {
    database.exec('ALTER TABLE payments ADD COLUMN related_payment_id INTEGER NULL')
  } catch {
    /* duplicate column - ignore */
  }
  try {
    database.exec('CREATE INDEX IF NOT EXISTS idx_payments_direction ON payments(payment_direction)')
  } catch {
    /* index already exists */
  }
  try {
    database.exec('CREATE INDEX IF NOT EXISTS idx_payments_related ON payments(related_payment_id)')
  } catch {
    /* index already exists */
  }
  try {
    database.exec('ALTER TABLE payments ADD COLUMN shift_id INTEGER')
  } catch {
    /* duplicate column - ignore */
  }
  try {
    database.exec('CREATE INDEX IF NOT EXISTS idx_payments_shift_id ON payments(shift_id)')
  } catch {
    /* index already exists */
  }
  // Ensure default payment methods exist (idempotent).
  try {
    for (const name of ['Cash', 'Card', 'Transfer', 'InstaPay', 'Smart Wallet']) {
      try {
        database.prepare('INSERT OR IGNORE INTO payment_methods (name, is_active) VALUES (?, 1)').run(name)
        try {
          database.prepare('UPDATE payment_methods SET is_active = 1 WHERE LOWER(TRIM(name)) = LOWER(?)').run(name)
        } catch {
          /* ignore */
        }
      } catch {
        try {
          database.prepare('INSERT OR IGNORE INTO payment_methods (name) VALUES (?)').run(name)
        } catch {
          /* ignore */
        }
      }
    }
  } catch {
    /* non-fatal */
  }
  // PIN login (governance): add pin_hash to users if missing
  try {
    database.exec('ALTER TABLE users ADD COLUMN pin_hash TEXT')
  } catch {
    /* column already exists */
  }
  try {
    database.exec('ALTER TABLE users ADD COLUMN must_change_pin INTEGER DEFAULT 0')
  } catch {
    /* column already exists */
  }
  // Appointments: updated_at for stable entity timestamps
  try {
    database.exec('ALTER TABLE appointments ADD COLUMN updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP')
  } catch {
    /* column already exists */
  }
  // Backfill patient timestamps for older installs
  try {
    database.exec(`
      UPDATE patients
      SET created_at = COALESCE(created_at, registered_at, CURRENT_TIMESTAMP),
          updated_at = COALESCE(updated_at, created_at, registered_at, CURRENT_TIMESTAMP)
    `)
  } catch {
    /* ignore */
  }
  try {
    database.exec('ALTER TABLE system_configuration ADD COLUMN receipt_header_text TEXT')
  } catch {
    /* duplicate column */
  }
  try {
    database.exec(
      'ALTER TABLE system_configuration ADD COLUMN first_run_setup_completed INTEGER NOT NULL DEFAULT 0'
    )
  } catch {
    /* duplicate column */
  }
  try {
    const defaultPinHash = hashPin('1234')
    database.prepare(
      "UPDATE users SET pin_hash = ? WHERE pin_hash IS NULL OR pin_hash = ''"
    ).run(defaultPinHash)
  } catch {
    /* non-fatal */
  }
  try {
    const defaultPinHash = hashPin('1234')
    database
      .prepare("UPDATE users SET must_change_pin = 1 WHERE LOWER(TRIM(role)) = 'admin' AND pin_hash = ?")
      .run(defaultPinHash)
  } catch {
    /* non-fatal */
  }
  // Ensure patient wallet table exists for compatibility with wallet-enabled builds and tests.
  try {
    database.exec(`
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
    database.exec('CREATE INDEX IF NOT EXISTS idx_wallet_tx_patient_id ON patient_wallet_transactions(patient_id)')
  } catch {
    /* creation failure is non-fatal; wallet helpers will report unavailability */
  }
  // Shifts table (Financial Operations - drawer tracking)
  try {
    database.exec(`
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
        FOREIGN KEY (opened_by_user_id) REFERENCES users(id)
      )
    `)
  } catch {
    /* table may already exist */
  }
  try {
    database.exec(`ALTER TABLE shifts ADD COLUMN closed_by_user_id INTEGER`)
  } catch {
    /* duplicate column */
  }
  try {
    database.exec(`
      CREATE TABLE IF NOT EXISTS shift_closures (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        shift_id INTEGER NOT NULL,
        expected_cash REAL NOT NULL,
        counted_cash REAL NOT NULL,
        discrepancy_amount REAL NOT NULL,
        discrepancy_note TEXT,
        closed_by_user_id INTEGER,
        closed_at TEXT NOT NULL,
        closure_snapshot_json TEXT,
        FOREIGN KEY (shift_id) REFERENCES shifts(id),
        FOREIGN KEY (closed_by_user_id) REFERENCES users(id)
      )
    `)
  } catch {
    /* table may already exist */
  }
  try {
    database.exec(`
      CREATE TABLE IF NOT EXISTS admin_override_audit (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        original_entity_type TEXT NOT NULL,
        original_entity_id INTEGER NOT NULL,
        override_reason TEXT NOT NULL,
        admin_user_id INTEGER,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        reversal_ledger_entry_id INTEGER,
        FOREIGN KEY (admin_user_id) REFERENCES users(id)
      )
    `)
  } catch {
    /* table may already exist */
  }
  try {
    const info = database.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='admin_override_audit'").get() as { sql: string } | undefined
    if (info?.sql?.includes('admin_user_id INTEGER NOT NULL')) {
      database.exec('PRAGMA foreign_keys = OFF')
      database.exec(`
        CREATE TABLE admin_override_audit_new (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          original_entity_type TEXT NOT NULL,
          original_entity_id INTEGER NOT NULL,
          override_reason TEXT NOT NULL,
          admin_user_id INTEGER,
          created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
          reversal_ledger_entry_id INTEGER,
          FOREIGN KEY (admin_user_id) REFERENCES users(id)
        )
      `)
      database.exec('INSERT INTO admin_override_audit_new SELECT id, original_entity_type, original_entity_id, override_reason, admin_user_id, created_at, reversal_ledger_entry_id FROM admin_override_audit')
      database.exec('DROP TABLE admin_override_audit')
      database.exec('ALTER TABLE admin_override_audit_new RENAME TO admin_override_audit')
      database.exec('PRAGMA foreign_keys = ON')
    }
  } catch (e) {
    console.error('admin_override_audit migration:', e)
    try { database.exec('PRAGMA foreign_keys = ON') } catch { /* ignore */ }
  }
  try {
    database.exec(`
      CREATE TABLE IF NOT EXISTS cash_mismatch_alerts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        shift_id INTEGER NOT NULL,
        closure_id INTEGER,
        discrepancy_amount REAL NOT NULL,
        discrepancy_note TEXT,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        acknowledged INTEGER DEFAULT 0,
        FOREIGN KEY (shift_id) REFERENCES shifts(id),
        FOREIGN KEY (closure_id) REFERENCES shift_closures(id)
      )
    `)
  } catch {
    /* table may already exist */
  }

  // Ensure default system_configuration row exists (idempotent, matches initDb seed)
  try {
    const cfgExists = database
      .prepare('SELECT 1 FROM system_configuration WHERE id = 1')
      .get()
    if (!cfgExists) {
      database
        .prepare(`
        INSERT INTO system_configuration
          (id, clinic_name, clinic_address, clinic_phone,
           receipt_footer_text, currency_symbol,
           default_shift_opening_balance, default_payment_method)
        VALUES (1, 'العيادة', '', '', 'شكراً لزيارتكم', 'ج.م', 0, 'Cash')
      `)
        .run()
    }
  } catch {
    /* ignore */
  }
  // Support status 'locked': SQLite cannot ALTER CHECK, so recreate shifts if needed
  try {
    const shiftInfo = database.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='shifts'").get() as { sql: string } | undefined
    if (shiftInfo?.sql && !shiftInfo.sql.includes("'locked'")) {
      database.exec('PRAGMA foreign_keys = OFF')
      database.exec(`
        CREATE TABLE shifts_new (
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
      database.exec(`INSERT INTO shifts_new (id, opened_by_user_id, opened_at, opening_cash, closed_at, closing_cash_counted, closing_cash_expected, difference_amount, status)
        SELECT id, opened_by_user_id, opened_at, opening_cash, closed_at, closing_cash_counted, closing_cash_expected, difference_amount, status FROM shifts`)
      database.exec('DROP TABLE shifts')
      database.exec('ALTER TABLE shifts_new RENAME TO shifts')
      const cols = database.prepare('PRAGMA table_info(shifts)').all() as { name: string }[]
      if (cols.some((c) => c.name === 'closed_by_user_id') === false) {
        try { database.exec('ALTER TABLE shifts ADD COLUMN closed_by_user_id INTEGER') } catch { /* ignore */ }
      }
      database.exec('PRAGMA foreign_keys = ON')
    }
  } catch (e) {
    console.error('Shifts migration (locked status):', e)
    try { database.exec('PRAGMA foreign_keys = ON') } catch { /* ignore */ }
  }
  try {
    database.exec(`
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
  } catch {
    /* table may already exist */
  }
  // Doctor commission config (doctors table)
  try {
    const docCols = database.prepare("PRAGMA table_info(doctors)").all() as { name: string }[]
    if (!docCols.some((c) => c.name === 'commission_type')) {
      database.exec("ALTER TABLE doctors ADD COLUMN commission_type TEXT DEFAULT 'percentage'")
    }
    if (!docCols.some((c) => c.name === 'commission_value')) {
      database.exec('ALTER TABLE doctors ADD COLUMN commission_value REAL DEFAULT 0')
    }
  } catch {
    /* ignore */
  }
  // Doctor commissions table: ensure optional columns for settlement
  try {
    const dcCols = database.prepare("PRAGMA table_info(doctor_commissions)").all() as { name: string }[]
    if (dcCols.length > 0) {
      if (!dcCols.some((c) => c.name === 'appointment_id')) database.exec('ALTER TABLE doctor_commissions ADD COLUMN appointment_id INTEGER')
      if (!dcCols.some((c) => c.name === 'commission_rate')) database.exec('ALTER TABLE doctor_commissions ADD COLUMN commission_rate REAL')
      if (!dcCols.some((c) => c.name === 'settled')) database.exec('ALTER TABLE doctor_commissions ADD COLUMN settled INTEGER DEFAULT 0')
      if (!dcCols.some((c) => c.name === 'settlement_id')) database.exec('ALTER TABLE doctor_commissions ADD COLUMN settlement_id INTEGER')
    }
  } catch {
    /* ignore */
  }
  try {
    database.exec('CREATE INDEX IF NOT EXISTS idx_doc_commission_doctor ON doctor_commissions(doctor_id)')
    database.exec('CREATE INDEX IF NOT EXISTS idx_doc_commission_invoice ON doctor_commissions(invoice_id)')
  } catch {
    /* index may exist */
  }
  // Financial constraints via triggers (SQLite does not support ADD CONSTRAINT on existing tables)
  try {
    database.exec(`
      CREATE TRIGGER IF NOT EXISTS invoices_validate_discount_insert
      BEFORE INSERT ON invoices FOR EACH ROW BEGIN
        SELECT CASE
          WHEN NEW.discount < 0 THEN RAISE(ABORT, 'discount cannot be negative')
          WHEN NEW.discount > NEW.total THEN RAISE(ABORT, 'discount cannot exceed total')
          WHEN NEW.total < 0 THEN RAISE(ABORT, 'total cannot be negative')
          WHEN NEW.final_total < 0 THEN RAISE(ABORT, 'final_total cannot be negative')
        END;
      END;
    `)
  } catch {
    /* trigger may already exist or SQLite version */
  }
  try {
    database.exec(`
      CREATE TRIGGER IF NOT EXISTS invoices_validate_discount_update
      BEFORE UPDATE ON invoices FOR EACH ROW BEGIN
        SELECT CASE
          WHEN NEW.discount < 0 THEN RAISE(ABORT, 'discount cannot be negative')
          WHEN NEW.discount > NEW.total THEN RAISE(ABORT, 'discount cannot exceed total')
          WHEN NEW.total < 0 THEN RAISE(ABORT, 'total cannot be negative')
          WHEN NEW.final_total < 0 THEN RAISE(ABORT, 'final_total cannot be negative')
        END;
      END;
    `)
  } catch {
    /* ignore */
  }
  try {
    database.exec(`
      CREATE TRIGGER IF NOT EXISTS payments_validate_amount_insert
      BEFORE INSERT ON payments FOR EACH ROW BEGIN
        SELECT CASE WHEN NEW.paid_amount <= 0 THEN RAISE(ABORT, 'paid_amount must be positive') END;
      END;
    `)
  } catch {
    /* ignore */
  }
  try {
    database.exec(`
      CREATE TRIGGER IF NOT EXISTS payments_validate_amount_update
      BEFORE UPDATE ON payments FOR EACH ROW BEGIN
        SELECT CASE WHEN NEW.paid_amount <= 0 THEN RAISE(ABORT, 'paid_amount must be positive') END;
      END;
    `)
  } catch {
    /* ignore */
  }
}

export function initDatabase(): Database.Database {
  try {
    db = initDbFromSchema()
    runDefensiveMigrations(db)
    db.pragma('journal_mode = WAL')
    db.pragma('foreign_keys = ON')
    return db
  } catch (e) {
    logDatabaseFailure(e, { phase: 'initDatabase' })
    throw normalizeUnknownError(e, 'DATABASE_INIT_FAILED')
  }
}

export function getDB(): Database.Database {
  if (!db) {
    throw new AppError({
      code: 'DATABASE_NOT_READY',
      message: 'Database not initialized',
      httpStatus: 503,
    })
  }
  return db
}

const REQUIRED_TABLES = ['users', 'payment_methods', 'appointments', 'invoices', 'payments', 'shifts'] as const

const REQUIRED_COLUMNS: Record<string, string[]> = {
  payment_methods: ['id', 'name', 'is_active'],
  users: ['id', 'username', 'password_hash', 'role'],
  invoices: ['id', 'appointment_id', 'final_total', 'remaining_balance', 'payment_status'],
  payments: ['id', 'invoice_id', 'method', 'paid_amount', 'payment_direction'],
  shifts: ['id', 'status', 'opened_at'],
}

/** Validates database integrity. Verifies tables, required columns, PRAGMA foreign_keys = ON. Call after initDatabase. */
export function validateDatabaseIntegrity(): { valid: true } | { valid: false; error: string } {
  try {
    const database = getDB()
    const fk = database.prepare('PRAGMA foreign_keys').get() as { foreign_keys: number }
    if (fk?.foreign_keys !== 1) {
      return { valid: false, error: 'PRAGMA foreign_keys is not ON; referential integrity not enforced' }
    }
    for (const table of REQUIRED_TABLES) {
      const row = database.prepare(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name=?"
      ).get(table)
      if (!row) return { valid: false, error: `Missing required table: ${table}` }
    }
    for (const [table, cols] of Object.entries(REQUIRED_COLUMNS)) {
      const info = database.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]
      const names = new Set(info.map((c) => c.name))
      for (const col of cols) {
        if (!names.has(col)) return { valid: false, error: `Missing required column: ${table}.${col}` }
      }
    }
    const adminCount = database.prepare(
      "SELECT COUNT(*) as c FROM users WHERE LOWER(TRIM(role)) = 'admin' AND (active IS NULL OR active = 1)"
    ).get() as { c: number }
    if (adminCount.c < 1) return { valid: false, error: 'No admin user exists' }
    const pmCount = database.prepare('SELECT COUNT(*) as c FROM payment_methods').get() as { c: number }
    if (pmCount.c < 1) return { valid: false, error: 'Payment methods table is empty' }
    return { valid: true }
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    console.error('Database integrity check failed:', msg)
    return { valid: false, error: msg }
  }
}

function hasColumn(table: string, column: string): boolean {
  try {
    const database = getDB()
    const cols = database.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]
    return cols.some((c) => c.name === column)
  } catch {
    return false
  }
}

function ensureColumn(table: string, column: string, alterSql: string): void {
  if (hasColumn(table, column)) return
  try {
    const database = getDB()
    database.exec(alterSql)
  } catch (e) {
    // Don't fail runtime flows; caller will use fallback SQL
    console.error(`Failed to add ${table}.${column}:`, e)
  }
}

function writeAuditLog(entityType: string, entityId: number | null, action: string, oldValue: string | null, newValue: string | null): void {
  try {
    const database = getDB()
    database.prepare(`
      INSERT INTO audit_log (timestamp, user_id, entity_type, entity_id, action, old_value, new_value)
      VALUES (?, NULL, ?, ?, ?, ?, ?)
    `).run(new Date().toISOString(), entityType, entityId ?? null, action, oldValue, newValue)
  } catch (e) {
    console.error('Audit log write failed:', e)
  }
}

export interface GetAuditLogParams {
  limit?: number
  offset?: number
  action?: string
  fromDate?: string
  toDate?: string
}

export interface AuditLogRow {
  id: number
  timestamp: string
  user_id: number | null
  entity_type: string
  entity_id: number | null
  action: string
  old_value: string | null
  new_value: string | null
}

export function getAuditLog(params: GetAuditLogParams): AuditLogRow[] {
  try {
    const db = getDB()
    const limit = Math.min(
      appConfig.pagination.auditLogMaxLimit,
      Math.max(appConfig.pagination.auditLogMinLimit, params.limit ?? appConfig.pagination.auditLogDbDefaultLimit)
    )
    const offset = Math.max(0, params.offset ?? 0)
    const conditions: string[] = []
    const args: (string | number)[] = []
    if (params.action?.trim()) {
      conditions.push('action = ?')
      args.push(params.action.trim())
    }
    if (params.fromDate) {
      conditions.push('date(timestamp) >= date(?)')
      args.push(params.fromDate)
    }
    if (params.toDate) {
      conditions.push('date(timestamp) <= date(?)')
      args.push(params.toDate)
    }
    const where = conditions.length ? ' WHERE ' + conditions.join(' AND ') : ''
    const rows = db.prepare(`
      SELECT id, timestamp, user_id, entity_type, entity_id, action, old_value, new_value
      FROM audit_log ${where}
      ORDER BY id DESC
      LIMIT ? OFFSET ?
    `).all(...args, limit, offset) as AuditLogRow[]
    return rows
  } catch (e) {
    console.error('getAuditLog:', e)
    return []
  }
}

// ---------------------------------------------------------------------------
// SHIFT MANAGEMENT (Financial Operations - drawer tracking)
// ---------------------------------------------------------------------------

function hasShiftsTable(): boolean {
  try {
    const db = getDB()
    const t = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='shifts'").get()
    return t != null
  } catch {
    return false
  }
}

export interface ShiftRow {
  id: number
  opened_by_user_id: number | null
  opened_by_username?: string | null
  opened_at: string
  opening_cash: number
  closed_at: string | null
  closing_cash_counted: number | null
  closing_cash_expected: number | null
  difference_amount: number | null
  status: string
}

/** Returns the currently open shift or null (includes opened_by_username when available). */
export function getCurrentOpenShift(): ShiftRow | null {
  if (!hasShiftsTable()) return null
  const db = getDB()
  const row = db.prepare(`
    SELECT s.id, s.opened_by_user_id, s.opened_at, s.opening_cash, s.closed_at,
           s.closing_cash_counted, s.closing_cash_expected, s.difference_amount, s.status,
           u.username AS opened_by_username
    FROM shifts s
    LEFT JOIN users u ON u.id = s.opened_by_user_id
    WHERE s.status = ?
    ORDER BY s.opened_at DESC
    LIMIT 1
  `).get('open') as ShiftRow | undefined
  return row ?? null
}

/**
 * Expected drawer balance (cash-only):
 * opening_cash + sum(cash in) - sum(cash out) - petty_cash_out + petty_cash_in
 */
export function calculateShiftExpectedBalance(shiftId: number): number {
  const db = getDB()
  const shift = db.prepare('SELECT opening_cash FROM shifts WHERE id = ?').get(shiftId) as { opening_cash: number } | undefined
  if (!shift) return 0

  // Cash-only: method = 'Cash'. Exclude InstaPay, Smart Wallet, Card.
  const cashIn = db.prepare(`
    SELECT COALESCE(SUM(paid_amount), 0) as s FROM payments
    WHERE shift_id = ? AND method = 'Cash' AND COALESCE(payment_direction, 'in') = 'in'
  `).get(shiftId) as { s: number }
  const cashOut = db.prepare(`
    SELECT COALESCE(SUM(paid_amount), 0) as s FROM payments
    WHERE shift_id = ? AND method = 'Cash' AND payment_direction = 'out'
  `).get(shiftId) as { s: number }

  let pettyIn = 0
  let pettyOut = 0
  if (hasShiftsTable()) {
    try {
      const pIn = db.prepare("SELECT COALESCE(SUM(amount), 0) as s FROM petty_cash_transactions WHERE shift_id = ? AND direction = 'in'").get(shiftId) as { s: number } | undefined
      const pOut = db.prepare("SELECT COALESCE(SUM(amount), 0) as s FROM petty_cash_transactions WHERE shift_id = ? AND direction = 'out'").get(shiftId) as { s: number } | undefined
      pettyIn = Number(pIn?.s ?? 0)
      pettyOut = Number(pOut?.s ?? 0)
    } catch {
      /* table may not exist yet */
    }
  }

  return Number(shift.opening_cash) + Number(cashIn?.s ?? 0) - Number(cashOut?.s ?? 0) - pettyOut + pettyIn
}

export function openShift(openingCash: number): { success: true; shiftId: number } | { error: string } {
  if (!hasShiftsTable()) return { error: 'Shifts table not available' }
  const user = getSessionUser()
  if (!user) return { error: 'You must be logged in to open a shift' }
  const db = getDB()
  const current = getCurrentOpenShift()
  if (current) return { error: 'A shift is already open. Close it before opening a new one.' }
  if (!Number.isFinite(openingCash) || openingCash < 0) return { error: 'Opening cash must be a non-negative number' }

  const openedBy = user.id
  const openedAt = new Date().toISOString()
  const shiftId = db.transaction(() => {
    const r = db.prepare(`
      INSERT INTO shifts (opened_by_user_id, opened_at, opening_cash, status)
      VALUES (?, ?, ?, 'open')
    `).run(openedBy, openedAt, openingCash)
    const id = Number(r.lastInsertRowid)
    writeAuditLog('shift', id, 'shift_opened', null, JSON.stringify({ opening_cash: openingCash, opened_by: openedBy }))
    return id
  })()
  return { success: true, shiftId }
}

export interface CloseShiftOptions {
  discrepancy_note?: string
}

export function closeShift(closingCounted: number, options?: CloseShiftOptions): { success: true; shift: ShiftRow; closureId?: number } | { error: string } {
  if (!hasShiftsTable()) return { error: 'Shifts table not available' }
  const current = getCurrentOpenShift()
  if (!current) return { error: 'No shift is currently open' }
  if (!Number.isFinite(closingCounted)) return { error: 'Closing counted must be a valid number' }
  const db = getDB()
  const shiftRow = db.prepare('SELECT status FROM shifts WHERE id = ?').get(current.id) as { status: string } | undefined
  if (shiftRow?.status !== 'open') return { error: 'SHIFT_ALREADY_CLOSED' }

  const expected = calculateShiftExpectedBalance(current.id)
  const difference = closingCounted - expected
  const closedAt = new Date().toISOString()
  const user = getCurrentUser()
  const closedByUserId = user?.id ?? null
  const snapshot = calculateShiftClosure(current.id)
  const closureSnapshotJson = snapshot ? JSON.stringify(snapshot) : null
  const discrepancyNote = options?.discrepancy_note?.trim() ?? null

  const result = db.transaction(() => {
    db.prepare(`
      UPDATE shifts SET closed_at = ?, closing_cash_counted = ?, closing_cash_expected = ?, difference_amount = ?, status = ?, closed_by_user_id = ?
      WHERE id = ?
    `).run(closedAt, closingCounted, expected, difference, 'locked', closedByUserId, current.id)

    let closureId: number | undefined
    if (hasShiftClosuresTable()) {
      const r = db.prepare(`
        INSERT INTO shift_closures (shift_id, expected_cash, counted_cash, discrepancy_amount, discrepancy_note, closed_by_user_id, closed_at, closure_snapshot_json)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `).run(current.id, expected, closingCounted, difference, discrepancyNote, closedByUserId, closedAt, closureSnapshotJson)
      closureId = Number(r.lastInsertRowid)
    }

    if (hasCashMismatchAlertsTable() && Math.abs(difference) > 0.001) {
      db.prepare(`
        INSERT INTO cash_mismatch_alerts (shift_id, closure_id, discrepancy_amount, discrepancy_note)
        VALUES (?, ?, ?, ?)
      `).run(current.id, closureId ?? null, difference, discrepancyNote)
    }

    const updated = db.prepare('SELECT id, opened_by_user_id, opened_at, opening_cash, closed_at, closing_cash_counted, closing_cash_expected, difference_amount, status FROM shifts WHERE id = ?').get(current.id) as ShiftRow
    writeAuditLog('shift', current.id, 'shift_closed', null, JSON.stringify({ closing_cash_counted: closingCounted, closing_cash_expected: expected, difference_amount: difference, status: 'locked' }))
    return { shift: updated, closureId }
  })()

  return { success: true, shift: result.shift, closureId: result.closureId }
}

export function addPettyCashTransaction(shiftId: number, amount: number, description: string, direction: 'in' | 'out', adminOverride?: boolean): { success: true; id: number } | { error: string } {
  if (!hasShiftsTable()) return { error: 'Shifts table not available' }
  const db = getDB()
  const shift = db.prepare('SELECT id, status FROM shifts WHERE id = ?').get(shiftId) as { id: number; status: string } | undefined
  if (!shift) return { error: 'Shift not found' }
  if (shift.status === 'locked' && !adminOverride) return { error: 'Shift is locked. Admin override required to mutate.' }
  if (shift.status !== 'open') return { error: 'Cannot add petty cash to a closed shift' }
  if (!Number.isFinite(amount) || amount <= 0) return { error: 'Amount must be positive' }
  const desc = (description ?? '').trim()
  if (!desc || desc.length <= 3) return { error: 'Description must be at least 4 characters' }

  const id = db.transaction(() => {
    const r = db.prepare(`
      INSERT INTO petty_cash_transactions (shift_id, amount, description, direction)
      VALUES (?, ?, ?, ?)
    `).run(shiftId, amount, desc, direction)
    const newId = Number(r.lastInsertRowid)
    writeAuditLog('petty_cash', newId, 'petty_cash_' + direction, null, JSON.stringify({ shift_id: shiftId, amount, description, direction }))
    return newId
  })()
  return { success: true, id }
}

export function setAppointmentWorkflowStatus(
  appointmentId: number,
  status: 'pending' | 'completed'
): { success: true; status: 'pending' | 'completed' } | { error: string } {
  try {
    const allowed: ('pending' | 'completed')[] = ['pending', 'completed']
    if (!allowed.includes(status)) return { error: 'Invalid status' }
    const db = getDB()
    const row = db
      .prepare('SELECT status FROM appointments WHERE id = ?')
      .get(appointmentId) as { status: string } | undefined
    if (!row) return { error: 'Appointment not found' }
    if (row.status === status) return { success: true, status }
    db.prepare('UPDATE appointments SET status = ? WHERE id = ?').run(status, appointmentId)
    try {
      writeAuditLog(
        'appointment',
        appointmentId,
        'status_updated',
        JSON.stringify({ status: row.status }),
        JSON.stringify({ status })
      )
    } catch {
      // audit failures must not break status update
    }
    return { success: true, status }
  } catch (e) {
    console.error(e)
    return { error: e instanceof Error ? e.message : 'Failed to update appointment status' }
  }
}

/** Returns shift status: open | closed | locked */
export function getShiftStatus(shiftId: number): 'open' | 'closed' | 'locked' | null {
  if (!hasShiftsTable()) return null
  const row = getDB().prepare('SELECT status FROM shifts WHERE id = ?').get(shiftId) as { status: string } | undefined
  if (!row) return null
  return row.status as 'open' | 'closed' | 'locked'
}

/** Reject if shift is locked and adminOverride is false. */
export function requireShiftEditable(shiftId: number | null, adminOverride?: boolean): { error: string } | null {
  if (shiftId == null) return null
  const status = getShiftStatus(shiftId)
  if (status === 'locked' && !adminOverride) return { error: 'Shift is locked. Admin override required to mutate.' }
  return null
}

export interface ShiftLiveSummary {
  opening_balance: number
  expected_cash: number
  payment_breakdown: { method: string; total_in: number; total_out: number; net: number }[]
  refund_totals: { method: string; total: number }[]
  petty_cash_totals: { in: number; out: number; net: number }
  wallet_cash_impact: { instapay: number; smart_wallet: number }
  movement_timeline: { timestamp: string; type: 'payment' | 'refund' | 'petty'; amount: number; reference_id: number; user_id: number | null }[]
}

export function getShiftLiveSummary(shiftId: number): ShiftLiveSummary | null {
  if (!hasShiftsTable()) return null
  const db = getDB()
  const shift = db.prepare('SELECT id, opening_cash FROM shifts WHERE id = ?').get(shiftId) as { id: number; opening_cash: number } | undefined
  if (!shift) return null

  const opening_balance = Number(shift.opening_cash)
  const expected_cash = calculateShiftExpectedBalance(shiftId)

  const paymentRows = db.prepare(`
    SELECT method, COALESCE(payment_direction, 'in') as dir, SUM(paid_amount) as total
    FROM payments WHERE shift_id = ?
    GROUP BY method, dir
  `).all(shiftId) as { method: string; dir: string; total: number }[]
  const methodMap = new Map<string, { in: number; out: number }>()
  for (const r of paymentRows) {
    const m = methodMap.get(r.method) ?? { in: 0, out: 0 }
    if (r.dir === 'in') m.in += Number(r.total)
    else m.out += Number(r.total)
    methodMap.set(r.method, m)
  }
  const payment_breakdown = Array.from(methodMap.entries()).map(([method, v]) => ({
    method,
    total_in: v.in,
    total_out: v.out,
    net: v.in - v.out,
  }))

  const refundRows = db.prepare(`
    SELECT method, SUM(paid_amount) as total FROM payments
    WHERE shift_id = ? AND payment_direction = 'out' AND COALESCE(payment_category, '') = 'refund'
    GROUP BY method
  `).all(shiftId) as { method: string; total: number }[]
  const refund_totals = refundRows.map((r) => ({ method: r.method, total: Number(r.total) }))

  let petty_in = 0
  let petty_out = 0
  try {
    const pIn = db.prepare("SELECT COALESCE(SUM(amount), 0) as s FROM petty_cash_transactions WHERE shift_id = ? AND direction = 'in'").get(shiftId) as { s: number }
    const pOut = db.prepare("SELECT COALESCE(SUM(amount), 0) as s FROM petty_cash_transactions WHERE shift_id = ? AND direction = 'out'").get(shiftId) as { s: number }
    petty_in = Number(pIn?.s ?? 0)
    petty_out = Number(pOut?.s ?? 0)
  } catch {
    /* ignore */
  }
  const petty_cash_totals = { in: petty_in, out: petty_out, net: petty_in - petty_out }

  const wallet_cash_impact = {
    instapay: payment_breakdown.find((p) => p.method === 'InstaPay')?.net ?? 0,
    smart_wallet: payment_breakdown.find((p) => p.method === 'Smart Wallet')?.net ?? 0,
  }

  const paymentTimeline = db.prepare(`
    SELECT p.id, p.created_at, p.paid_amount, p.payment_direction, p.payment_category
    FROM payments p WHERE p.shift_id = ?
    ORDER BY p.created_at
  `).all(shiftId) as { id: number; created_at: string; paid_amount: number; payment_direction: string; payment_category: string }[]
  const pettyTimeline = db.prepare(`
    SELECT id, created_at, amount, direction FROM petty_cash_transactions WHERE shift_id = ? ORDER BY created_at
  `).all(shiftId) as { id: number; created_at: string; amount: number; direction: string }[]

  const movement_timeline: ShiftLiveSummary['movement_timeline'] = []
  for (const p of paymentTimeline) {
    const type = p.payment_direction === 'out' ? 'refund' : 'payment'
    movement_timeline.push({
      timestamp: p.created_at,
      type,
      amount: p.payment_direction === 'out' ? -Number(p.paid_amount) : Number(p.paid_amount),
      reference_id: p.id,
      user_id: null,
    })
  }
  for (const pt of pettyTimeline) {
    movement_timeline.push({
      timestamp: pt.created_at,
      type: 'petty',
      amount: pt.direction === 'in' ? Number(pt.amount) : -Number(pt.amount),
      reference_id: pt.id,
      user_id: null,
    })
  }
  movement_timeline.sort((a, b) => a.timestamp.localeCompare(b.timestamp))

  return {
    opening_balance,
    expected_cash,
    payment_breakdown,
    refund_totals,
    petty_cash_totals,
    wallet_cash_impact,
    movement_timeline,
  }
}

export interface ShiftClosureSnapshot {
  expected_cash: number
  payment_method_breakdown: { method: string; total_in: number; total_out: number; net: number }[]
  refund_totals: { method: string; total: number }[]
  petty_cash_totals: { in: number; out: number; net: number }
  wallet_totals: { instapay: number; smart_wallet: number }
}

export function calculateShiftClosure(shiftId: number): ShiftClosureSnapshot | null {
  const summary = getShiftLiveSummary(shiftId)
  if (!summary) return null
  return {
    expected_cash: summary.expected_cash,
    payment_method_breakdown: summary.payment_breakdown,
    refund_totals: summary.refund_totals,
    petty_cash_totals: summary.petty_cash_totals,
    wallet_totals: summary.wallet_cash_impact,
  }
}

function hasShiftClosuresTable(): boolean {
  try {
    return getDB().prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='shift_closures'").get() != null
  } catch {
    return false
  }
}

function hasCashMismatchAlertsTable(): boolean {
  try {
    return getDB().prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='cash_mismatch_alerts'").get() != null
  } catch {
    return false
  }
}

export function createOverrideAudit(originalEntityType: string, originalEntityId: number, overrideReason: string, reversalLedgerEntryId?: number): number {
  const db = getDB()
  const user = getCurrentUser()
  const adminId = user?.id ?? null
  const r = db.prepare(`
    INSERT INTO admin_override_audit (original_entity_type, original_entity_id, override_reason, admin_user_id, reversal_ledger_entry_id)
    VALUES (?, ?, ?, ?, ?)
  `).run(originalEntityType, originalEntityId, overrideReason, adminId, reversalLedgerEntryId ?? null)
  writeAuditLog('admin_override', Number(r.lastInsertRowid), 'override_audit', null, JSON.stringify({ original_entity_type: originalEntityType, original_entity_id: originalEntityId, override_reason: overrideReason }))
  return Number(r.lastInsertRowid)
}

const MOBILE_REGEX = /^\+?\d{8,15}$/

export function validateMobile(value: string | null | undefined): boolean {
  if (!value) return false
  const trimmed = value.trim()
  return MOBILE_REGEX.test(trimmed)
}

/** At least one Unicode letter (including Arabic). */
const HAS_LETTER = /[\p{L}]/u
export function validateName(value: string | null | undefined): boolean {
  if (!value) return false
  const trimmed = value.trim()
  if (trimmed.length < 3) return false
  if (!HAS_LETTER.test(trimmed)) return false
  return true
}

export function validateDOB(value: string | null | undefined): boolean {
  if (!value) return false
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return false
  const now = new Date()
  const ageMs = now.getTime() - d.getTime()
  const ageYears = ageMs / (1000 * 60 * 60 * 24 * 365.25)
  return ageYears >= 0 && ageYears <= 120
}

export interface PatientInsert {
  mobile: string
  full_name: string
  gender: string
  dob: string
  address?: string
  notes?: string
}

export function getSpecialties(): { id: number; name: string }[] {
  const db = getDB()
  // Backward-compatible: some older DBs have no "active" column
  if (hasColumn('specialties', 'active')) {
    const rows = db.prepare('SELECT id, name FROM specialties WHERE COALESCE(active, 1) = 1 ORDER BY name').all() as { id: number; name: string }[]
    return rows
  }
  const rows = db.prepare('SELECT id, name FROM specialties ORDER BY name').all() as { id: number; name: string }[]
  return rows
}

export function getDoctorsBySpecialty(specialtyId: number): { id: number; name: string; specialty_id: number }[] {
  const db = getDB()
  if (hasColumn('doctors', 'active')) {
    return db.prepare('SELECT id, name, specialty_id FROM doctors WHERE specialty_id = ? AND COALESCE(active, 1) = 1 ORDER BY name').all(specialtyId) as { id: number; name: string; specialty_id: number }[]
  }
  return db.prepare('SELECT id, name, specialty_id FROM doctors WHERE specialty_id = ? ORDER BY name').all(specialtyId) as { id: number; name: string; specialty_id: number }[]
}

export function getAllDoctorsBySpecialty(specialtyId: number): { id: number; name: string; specialty_id: number }[] {
  const db = getDB()
  return db.prepare('SELECT id, name, specialty_id FROM doctors WHERE specialty_id = ? ORDER BY name').all(specialtyId) as { id: number; name: string; specialty_id: number }[]
}

export function getServicesByDoctor(doctorId: number): { id: number; name: string; price: number; specialty_id: number; doctor_id: number; service_type?: string }[] {
  const db = getDB()
  const typeCol = hasColumn('services', 'service_type') ? ', COALESCE(service_type, \'procedure\') as service_type' : ''
  if (hasColumn('services', 'active')) {
    return db.prepare(`SELECT id, name, price, specialty_id, doctor_id${typeCol} FROM services WHERE doctor_id = ? AND COALESCE(active, 1) = 1 ORDER BY name`).all(doctorId) as { id: number; name: string; price: number; specialty_id: number; doctor_id: number; service_type?: string }[]
  }
  return db.prepare(`SELECT id, name, price, specialty_id, doctor_id${typeCol} FROM services WHERE doctor_id = ? ORDER BY name`).all(doctorId) as { id: number; name: string; price: number; specialty_id: number; doctor_id: number; service_type?: string }[]
}

function hasServicesMasterTable(): boolean {
  try {
    const r = getDB().prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='services_master'").get() as { name: string } | undefined
    return !!r
  } catch {
    return false
  }
}

export interface ServicesMasterRow {
  id: number
  name: string
  default_price: number
  default_doctor_commission_percent: number
  is_active: number
}

export function getServicesMaster(): ServicesMasterRow[] {
  if (!hasServicesMasterTable()) return []
  const db = getDB()
  return db.prepare('SELECT id, name, default_price, default_doctor_commission_percent, COALESCE(is_active, 1) as is_active FROM services_master WHERE COALESCE(is_active, 1) = 1 ORDER BY name').all() as ServicesMasterRow[]
}

// --- Admin: Specialties CRUD ---
export function getAllSpecialties(): { id: number; name: string; active: number }[] {
  const db = getDB()
  // Ensure "active" exists for admin toggles, but stay compatible if ALTER fails
  ensureColumn('specialties', 'active', 'ALTER TABLE specialties ADD COLUMN active INTEGER DEFAULT 1')
  if (hasColumn('specialties', 'active')) {
    return db.prepare('SELECT id, name, COALESCE(active, 1) as active FROM specialties ORDER BY name').all() as { id: number; name: string; active: number }[]
  }
  return db.prepare('SELECT id, name, 1 as active FROM specialties ORDER BY name').all() as { id: number; name: string; active: number }[]
}

export function createSpecialty(name: string): { success: true; id: number } | { error: string } {
  try {
    const db = getDB()
    const r = db.prepare('INSERT INTO specialties (name, active) VALUES (?, 1)').run(name.trim())
    const newId = r.lastInsertRowid as number
    writeAuditLog('specialty', newId, 'create', null, JSON.stringify({ name: name.trim(), active: 1 }))
    return { success: true, id: newId }
  } catch (e) {
    console.error(e)
    return { error: e instanceof Error ? e.message : 'Failed to create specialty' }
  }
}

export function updateSpecialty(id: number, name: string): { success: true } | { error: string } {
  try {
    const db = getDB()
    const row = db.prepare('SELECT name FROM specialties WHERE id = ?').get(id) as { name: string } | undefined
    const oldValue = row ? JSON.stringify({ name: row.name }) : null
    db.prepare('UPDATE specialties SET name = ? WHERE id = ?').run(name.trim(), id)
    writeAuditLog('specialty', id, 'update', oldValue, JSON.stringify({ name: name.trim() }))
    return { success: true }
  } catch (e) {
    console.error(e)
    return { error: e instanceof Error ? e.message : 'Failed to update specialty' }
  }
}

export function setSpecialtyActive(id: number, active: boolean): { success: true } | { error: string } {
  try {
    const db = getDB()
    const row = db.prepare('SELECT active FROM specialties WHERE id = ?').get(id) as { active: number } | undefined
    const oldValue = row ? JSON.stringify({ active: row.active }) : null
    db.prepare('UPDATE specialties SET active = ? WHERE id = ?').run(active ? 1 : 0, id)
    writeAuditLog('specialty', id, 'set_active', oldValue, JSON.stringify({ active: active ? 1 : 0 }))
    return { success: true }
  } catch (e) {
    console.error(e)
    return { error: e instanceof Error ? e.message : 'Failed to update specialty' }
  }
}

export function deleteSpecialty(id: number): { success: true } | { error: string } {
  try {
    const db = getDB()
    const doctors = db.prepare('SELECT id FROM doctors WHERE specialty_id = ?').all(id) as { id: number }[]
    const hasAppointments = db.prepare('SELECT 1 FROM appointments WHERE specialty_id = ? LIMIT 1').get(id)
    if (doctors.length > 0 || hasAppointments) {
      db.prepare('UPDATE specialties SET active = 0 WHERE id = ?').run(id)
      writeAuditLog('specialty', id, 'soft_delete', JSON.stringify({ reason: 'has_doctors_or_appointments' }), JSON.stringify({ active: 0 }))
      return { success: true }
    }
    const row = db.prepare('SELECT name, active FROM specialties WHERE id = ?').get(id) as { name: string; active: number } | undefined
    db.prepare('DELETE FROM specialties WHERE id = ?').run(id)
    if (row) writeAuditLog('specialty', id, 'delete', JSON.stringify(row), null)
    return { success: true }
  } catch (e) {
    console.error(e)
    return { error: e instanceof Error ? e.message : 'Failed to delete specialty' }
  }
}

// --- Admin: Doctors CRUD ---
export function getAllDoctors(): { id: number; name: string; specialty_id: number; specialty_name: string; active: number; commission_type?: string; commission_value?: number }[] {
  const db = getDB()
  ensureColumn('doctors', 'active', 'ALTER TABLE doctors ADD COLUMN active INTEGER DEFAULT 1')
  const activeExpr = hasColumn('doctors', 'active') ? 'COALESCE(d.active, 1) as active' : '1 as active'
  const commissionCols = hasColumn('doctors', 'commission_type') && hasColumn('doctors', 'commission_value')
    ? ', d.commission_type, d.commission_value' : ''
  return db.prepare(`
    SELECT d.id, d.name, d.specialty_id, COALESCE(s.name, '') as specialty_name, ${activeExpr}${commissionCols}
    FROM doctors d LEFT JOIN specialties s ON s.id = d.specialty_id
    ORDER BY s.name, d.name
  `).all() as { id: number; name: string; specialty_id: number; specialty_name: string; active: number; commission_type?: string; commission_value?: number }[]
}

export function createDoctor(name: string, specialty_id: number): { success: true; id: number } | { error: string } {
  try {
    const db = getDB()
    const r = db.prepare('INSERT INTO doctors (name, specialty_id, active) VALUES (?, ?, 1)').run(name.trim(), specialty_id)
    const newId = r.lastInsertRowid as number
    writeAuditLog('doctor', newId, 'create', null, JSON.stringify({ name: name.trim(), specialty_id, active: 1 }))
    return { success: true, id: newId }
  } catch (e) {
    console.error(e)
    return { error: e instanceof Error ? e.message : 'Failed to create doctor' }
  }
}

export function updateDoctor(
  id: number,
  name: string,
  specialty_id: number,
  options?: { profit_share_pct?: number; follow_up_window?: number; commission_type?: string; commission_value?: number }
): { success: true } | { error: string } {
  try {
    const db = getDB()
    const row = db.prepare('SELECT name, specialty_id FROM doctors WHERE id = ?').get(id) as {
      name: string
      specialty_id: number
      profit_share_pct?: number
      follow_up_window?: number
    } | undefined
    if (!row) return { error: 'Doctor not found' }
    const oldSnapshot: Record<string, unknown> = { name: row.name, specialty_id: row.specialty_id }
    if (hasColumn('doctors', 'profit_share_pct')) {
      const r = db.prepare('SELECT profit_share_pct, follow_up_window FROM doctors WHERE id = ?').get(id) as { profit_share_pct: number; follow_up_window: number }
      oldSnapshot.profit_share_pct = r?.profit_share_pct
      oldSnapshot.follow_up_window = r?.follow_up_window
    }
    if (hasColumn('doctors', 'commission_type')) {
      const r = db.prepare('SELECT commission_type, commission_value FROM doctors WHERE id = ?').get(id) as { commission_type: string; commission_value: number } | undefined
      oldSnapshot.commission_type = r?.commission_type
      oldSnapshot.commission_value = r?.commission_value
    }
    db.prepare('UPDATE doctors SET name = ?, specialty_id = ? WHERE id = ?').run(name.trim(), specialty_id, id)
    if (options && hasColumn('doctors', 'profit_share_pct')) {
      if (options.profit_share_pct != null) {
        db.prepare('UPDATE doctors SET profit_share_pct = ? WHERE id = ?').run(options.profit_share_pct, id)
      }
      if (options.follow_up_window != null) {
        db.prepare('UPDATE doctors SET follow_up_window = ? WHERE id = ?').run(options.follow_up_window, id)
      }
    }
    if (options && hasColumn('doctors', 'commission_type')) {
      if (options.commission_type != null) {
        const v = options.commission_type === 'fixed' ? 'fixed' : 'percentage'
        db.prepare('UPDATE doctors SET commission_type = ? WHERE id = ?').run(v, id)
      }
      if (options.commission_value != null) {
        const v = Number(options.commission_value)
        if (Number.isFinite(v) && v >= 0) {
          db.prepare('UPDATE doctors SET commission_value = ? WHERE id = ?').run(v, id)
        }
      }
    }
    const newSnapshot: Record<string, unknown> = { name: name.trim(), specialty_id }
    if (options) {
      if (options.profit_share_pct != null) newSnapshot.profit_share_pct = options.profit_share_pct
      if (options.follow_up_window != null) newSnapshot.follow_up_window = options.follow_up_window
      if (options.commission_type != null) newSnapshot.commission_type = options.commission_type
      if (options.commission_value != null) newSnapshot.commission_value = options.commission_value
    }
    writeAuditLog('doctor', id, 'update', JSON.stringify(oldSnapshot), JSON.stringify(newSnapshot))
    return { success: true }
  } catch (e) {
    console.error(e)
    return { error: e instanceof Error ? e.message : 'Failed to update doctor' }
  }
}

export function setDoctorActive(id: number, active: boolean): { success: true } | { error: string } {
  try {
    const db = getDB()
    const row = db.prepare('SELECT active FROM doctors WHERE id = ?').get(id) as { active: number } | undefined
    const oldValue = row ? JSON.stringify({ active: row.active }) : null
    db.prepare('UPDATE doctors SET active = ? WHERE id = ?').run(active ? 1 : 0, id)
    writeAuditLog('doctor', id, 'set_active', oldValue, JSON.stringify({ active: active ? 1 : 0 }))
    return { success: true }
  } catch (e) {
    console.error(e)
    return { error: e instanceof Error ? e.message : 'Failed to update doctor' }
  }
}

export function deleteDoctor(id: number): { success: true } | { error: string } {
  try {
    const db = getDB()
    const apps = db.prepare('SELECT id FROM appointments WHERE doctor_id = ?').all(id) as { id: number }[]
    if (apps.length > 0) {
      db.prepare('UPDATE doctors SET active = 0 WHERE id = ?').run(id)
      writeAuditLog('doctor', id, 'soft_delete', JSON.stringify({ reason: 'has_appointments' }), JSON.stringify({ active: 0 }))
      return { success: true }
    }
    const services = db.prepare('SELECT id FROM services WHERE doctor_id = ?').all(id) as { id: number }[]
    if (services.length > 0) return { error: 'Doctor has services. Disable or reassign them first.' }
    const row = db.prepare('SELECT name, specialty_id FROM doctors WHERE id = ?').get(id) as { name: string; specialty_id: number } | undefined
    db.prepare('DELETE FROM doctors WHERE id = ?').run(id)
    if (row) writeAuditLog('doctor', id, 'delete', JSON.stringify(row), null)
    return { success: true }
  } catch (e) {
    console.error(e)
    return { error: e instanceof Error ? e.message : 'Failed to delete doctor' }
  }
}

// --- Admin: Services CRUD ---
export function getAllServices(): { id: number; name: string; price: number; specialty_id: number; doctor_id: number; specialty_name: string; doctor_name: string; active: number }[] {
  const db = getDB()
  ensureColumn('services', 'active', 'ALTER TABLE services ADD COLUMN active INTEGER DEFAULT 1')
  const activeExpr = hasColumn('services', 'active') ? 'COALESCE(s.active, 1) as active' : '1 as active'
  return db.prepare(`
    SELECT s.id, s.name, s.price, s.specialty_id, s.doctor_id,
      COALESCE(sp.name, '') as specialty_name, COALESCE(d.name, '') as doctor_name,
      ${activeExpr}
    FROM services s
    LEFT JOIN specialties sp ON sp.id = s.specialty_id
    LEFT JOIN doctors d ON d.id = s.doctor_id
    ORDER BY sp.name, d.name, s.name
  `).all() as { id: number; name: string; price: number; specialty_id: number; doctor_id: number; specialty_name: string; doctor_name: string; active: number }[]
}

export function createService(name: string, price: number, specialty_id: number, doctor_id: number): { success: true; id: number } | { error: string } {
  try {
    const db = getDB()
    const r = db.prepare('INSERT INTO services (name, price, specialty_id, doctor_id, active) VALUES (?, ?, ?, ?, 1)').run(name.trim(), price, specialty_id, doctor_id)
    const newId = r.lastInsertRowid as number
    writeAuditLog('service', newId, 'create', null, JSON.stringify({ name: name.trim(), price, specialty_id, doctor_id, active: 1 }))
    return { success: true, id: newId }
  } catch (e) {
    console.error(e)
    return { error: e instanceof Error ? e.message : 'Failed to create service' }
  }
}

export function updateService(id: number, name: string, price: number, specialty_id: number, doctor_id: number): { success: true } | { error: string } {
  try {
    const db = getDB()
    const row = db.prepare('SELECT name, price, specialty_id, doctor_id FROM services WHERE id = ?').get(id) as { name: string; price: number; specialty_id: number; doctor_id: number } | undefined
    const oldValue = row ? JSON.stringify({ name: row.name, price: row.price, specialty_id: row.specialty_id, doctor_id: row.doctor_id }) : null
    db.prepare('UPDATE services SET name = ?, price = ?, specialty_id = ?, doctor_id = ? WHERE id = ?').run(name.trim(), price, specialty_id, doctor_id, id)
    writeAuditLog('service', id, 'update', oldValue, JSON.stringify({ name: name.trim(), price, specialty_id, doctor_id }))
    return { success: true }
  } catch (e) {
    console.error(e)
    return { error: e instanceof Error ? e.message : 'Failed to update service' }
  }
}

export function setServiceActive(id: number, active: boolean): { success: true } | { error: string } {
  try {
    const db = getDB()
    const row = db.prepare('SELECT active FROM services WHERE id = ?').get(id) as { active: number } | undefined
    const oldValue = row ? JSON.stringify({ active: row.active }) : null
    db.prepare('UPDATE services SET active = ? WHERE id = ?').run(active ? 1 : 0, id)
    writeAuditLog('service', id, 'set_active', oldValue, JSON.stringify({ active: active ? 1 : 0 }))
    return { success: true }
  } catch (e) {
    console.error(e)
    return { error: e instanceof Error ? e.message : 'Failed to update service' }
  }
}

export function deleteService(id: number): { success: true } | { error: string } {
  try {
    const db = getDB()
    const linked = db.prepare('SELECT 1 FROM appointment_services WHERE service_id = ? LIMIT 1').get(id)
    if (linked) {
      db.prepare('UPDATE services SET active = 0 WHERE id = ?').run(id)
      writeAuditLog('service', id, 'soft_delete', JSON.stringify({ reason: 'used_in_appointments' }), JSON.stringify({ active: 0 }))
      return { success: true }
    }
    const row = db.prepare('SELECT name, price, doctor_id FROM services WHERE id = ?').get(id) as { name: string; price: number; doctor_id: number } | undefined
    db.prepare('DELETE FROM services WHERE id = ?').run(id)
    if (row) writeAuditLog('service', id, 'delete', JSON.stringify(row), null)
    return { success: true }
  } catch (e) {
    console.error(e)
    return { error: e instanceof Error ? e.message : 'Failed to delete service' }
  }
}

export function addPatient(patient: PatientInsert): { success: boolean; id?: number | bigint; error?: string; field?: string; existingPatient?: { id: number; mobile: string; full_name: string; gender: string; dob: string; address: string | null; notes: string | null } } {
  try {
    const db = getDB()

    if (!validateMobile(patient.mobile)) {
      return { success: false, error: 'Mobile must be 8–15 digits, optional leading +', field: 'mobile' }
    }
    if (!validateName(patient.full_name)) {
      return { success: false, error: 'Full name must be at least 3 characters and contain at least one letter', field: 'full_name' }
    }
    if (patient.dob && !validateDOB(patient.dob)) {
      return { success: false, error: 'Date of birth must be valid and age between 0 and 120', field: 'dob' }
    }

    // Check for duplicate mobile and return structured duplicate_candidate for UI smart handling
    const existing = db
      .prepare('SELECT id, mobile, full_name, gender, dob, address, notes FROM patients WHERE mobile = ?')
      .get(patient.mobile) as { id: number; mobile: string; full_name: string; gender: string; dob: string; address: string | null; notes: string | null } | undefined
    if (existing) {
      return {
        success: false,
        error: 'duplicate_candidate',
        field: 'mobile',
        existingPatient: existing,
      }
    }

    // NOTE: registered_at is now handled by DEFAULT CURRENT_TIMESTAMP in schema.sql
    const stmt = db.prepare(`
      INSERT INTO patients (mobile, full_name, gender, dob, address, notes)
      VALUES (@mobile, @full_name, @gender, @dob, @address, @notes)
    `)

    const info = stmt.run({
      mobile: patient.mobile,
      full_name: patient.full_name,
      gender: patient.gender,
      dob: patient.dob,
      address: patient.address ?? null,
      notes: patient.notes ?? null,
    })
    const newId = info.lastInsertRowid as number
    try {
      writeAuditLog('patient', newId, 'create', null, JSON.stringify({ mobile: patient.mobile, full_name: patient.full_name }))
    } catch {
      // audit failures must not break core flow
    }
    return { success: true, id: newId }
  } catch (e) {
    console.error(e)
    return { success: false, error: 'Database error' }
  }
}


export function findPatientByMobileOrName(query: string): { id: number; mobile: string; full_name: string; gender: string; dob: string; address: string | null; notes: string | null }[] {
  const db = getDB()
  const q = `%${query.trim()}%`
  return db.prepare(`
    SELECT id, mobile, full_name, gender, dob, address, notes
    FROM patients
    WHERE mobile LIKE ? OR full_name LIKE ?
    ORDER BY full_name
    LIMIT 50
  `).all(q, q) as { id: number; mobile: string; full_name: string; gender: string; dob: string; address: string | null; notes: string | null }[]
}

const PAYMENT_METHODS = ['Cash', 'InstaPay', 'Smart Wallet', 'Card'] as const
export type PaymentMethodType = (typeof PAYMENT_METHODS)[number]

export interface CreateAppointmentPayload {
  patient_id: number
  specialty_id: number
  doctor_id: number
  service_ids: number[]
  appointment_date: string
  discount?: number
  notes?: string
  payment_method?: 'Cash' | 'InstaPay' | 'Smart Wallet'
  payment_amount?: number
  payment_mobile?: string
  payment_reference?: string
}

export interface CreateAppointmentWithInvoiceAndPaymentPayload {
  patient_id: number
  specialty_id: number
  doctor_id: number
  service_ids: number[]
  appointment_date: string
  discount?: number
  notes?: string
  payment_amount?: number
  payment_method: 'Cash' | 'InstaPay' | 'Smart Wallet' | 'Card'
  payment_mobile?: string
  payment_reference?: string
  /** Optional: line items from services_master. When provided, total = SUM(line_total); invoice_line_items inserted. */
  line_items?: InvoiceLineItemInput[]
}

/** Params for single source of invoice creation. total = sum of line items; discount applied to get final_total. */
export interface CreateInvoiceCoreParams {
  appointment_id: number
  total: number
  discount: number
  created_at?: string
}

/**
 * Single source of invoice creation. Inserts invoice only; never calculates payment status inline or clamps remaining balance.
 * remaining_balance is set to final_total; payment_status to 'unpaid'. Always calls recalculateInvoiceBalance after insert.
 */
export function createInvoiceCore(params: CreateInvoiceCoreParams): number {
  const { appointment_id, total, discount } = params
  const created_at = params.created_at ?? new Date().toISOString()
  if (discount < 0) {
    throw new AppError({ code: 'INVOICE_DISCOUNT_INVALID', message: 'Discount cannot be negative', httpStatus: 400 })
  }
  if (discount > total) {
    throw new AppError({ code: 'INVOICE_DISCOUNT_INVALID', message: 'Discount cannot exceed total', httpStatus: 400 })
  }
  if (total < 0) {
    throw new AppError({ code: 'INVOICE_TOTAL_INVALID', message: 'Total cannot be negative', httpStatus: 400 })
  }
  const final_total = total - discount
  if (final_total < 0) {
    throw new AppError({ code: 'INVOICE_FINAL_INVALID', message: 'Final total cannot be negative', httpStatus: 400 })
  }
  const db = getDB()
  let invoiceId: number
  if (hasColumn('invoices', 'remaining_balance') && hasColumn('invoices', 'payment_status')) {
    const invRun = db.prepare(`
      INSERT INTO invoices (appointment_id, total, discount, final_total, remaining_balance, payment_status, created_at)
      VALUES (?, ?, ?, ?, ?, 'unpaid', ?)
    `).run(appointment_id, total, discount, final_total, final_total, created_at)
    invoiceId = Number(invRun.lastInsertRowid)
  } else if (hasColumn('invoices', 'remaining_balance')) {
    const invRun = db.prepare(`
      INSERT INTO invoices (appointment_id, total, discount, final_total, remaining_balance, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(appointment_id, total, discount, final_total, final_total, created_at)
    invoiceId = Number(invRun.lastInsertRowid)
  } else {
    const invRun = db.prepare(`
      INSERT INTO invoices (appointment_id, total, discount, final_total, created_at)
      VALUES (?, ?, ?, ?, ?)
    `).run(appointment_id, total, discount, final_total, created_at)
    invoiceId = Number(invRun.lastInsertRowid)
  }
  recalculateInvoiceBalance(invoiceId)
  return invoiceId
}

function hasInvoiceLineItemsTable(): boolean {
  try {
    const r = getDB().prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='invoice_line_items'").get() as { name: string } | undefined
    return !!r
  } catch {
    return false
  }
}

function hasDoctorCommissionsTable(): boolean {
  try {
    const r = getDB().prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='doctor_commissions'").get() as { name: string } | undefined
    return !!r
  } catch {
    return false
  }
}

function hasDoctorSettlementsTable(): boolean {
  try {
    const r = getDB().prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='doctor_settlements'").get() as { name: string } | undefined
    return !!r
  } catch {
    return false
  }
}

function hasCommissionAdjustmentsTable(): boolean {
  try {
    const r = getDB().prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='commission_adjustments'").get() as { name: string } | undefined
    return !!r
  } catch {
    return false
  }
}

function hasDoctorPayoutsTable(): boolean {
  try {
    const r = getDB().prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='doctor_payouts'").get() as { name: string } | undefined
    return !!r
  } catch {
    return false
  }
}

/** Line item input for invoice creation (from services_master). Prices/commission are snapshotted. */
export interface InvoiceLineItemInput {
  service_id: number
  doctor_id: number
  quantity?: number
  unit_price?: number
}

/** Insert line items for an invoice. Used when services[] are provided. Total must already match SUM(line_total). */
export function insertInvoiceLineItems(
  invoiceId: number,
  items: { service_id: number | null; doctor_id: number | null; service_name_snapshot: string; unit_price: number; quantity: number; line_total: number; doctor_commission_percent_snapshot: number }[],
  created_at: string
): void {
  if (!hasInvoiceLineItemsTable() || items.length === 0) return
  const db = getDB()
  const stmt = db.prepare(`
    INSERT INTO invoice_line_items (invoice_id, service_id, doctor_id, service_name_snapshot, unit_price, quantity, line_total, doctor_commission_percent_snapshot, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `)
  for (const it of items) {
    stmt.run(invoiceId, it.service_id ?? null, it.doctor_id ?? null, it.service_name_snapshot, it.unit_price, it.quantity, it.line_total, it.doctor_commission_percent_snapshot, created_at)
  }
}

/** Insert single fallback line item "General Service" (backward compatibility when no line_items provided). */
export function insertFallbackLineItem(invoiceId: number, total: number, doctorId: number, commissionPercent: number, created_at: string): void {
  if (!hasInvoiceLineItemsTable()) return
  const db = getDB()
  db.prepare(`
    INSERT INTO invoice_line_items (invoice_id, service_id, doctor_id, service_name_snapshot, unit_price, quantity, line_total, doctor_commission_percent_snapshot, created_at)
    VALUES (?, NULL, ?, 'General Service', ?, 1, ?, ?, ?)
  `).run(invoiceId, doctorId, total, total, commissionPercent, created_at)
}

/**
 * Calculate doctor commissions from invoice line items and store in doctor_commissions.
 * Re-run on: invoice creation, invoice service edit (future), refund affecting invoice total (e.g. void).
 */
export function calculateDoctorCommissionForInvoice(invoiceId: number): void {
  if (!hasInvoiceLineItemsTable() || !hasDoctorCommissionsTable()) return
  const db = getDB()
  db.prepare('DELETE FROM doctor_commissions WHERE invoice_id = ?').run(invoiceId)
  const rows = db.prepare(`
    SELECT id, doctor_id, line_total, doctor_commission_percent_snapshot
    FROM invoice_line_items WHERE invoice_id = ?
  `).all(invoiceId) as { id: number; doctor_id: number | null; line_total: number; doctor_commission_percent_snapshot: number }[]
  const created_at = new Date().toISOString()
  const ins = db.prepare(`
    INSERT INTO doctor_commissions (invoice_id, doctor_id, line_item_id, commission_amount, created_at)
    VALUES (?, ?, ?, ?, ?)
  `)
  for (const r of rows) {
    const doctorId = r.doctor_id ?? 0
    const pct = Number(r.doctor_commission_percent_snapshot) || 0
    const commission_amount = (Number(r.line_total) * pct) / 100
    ins.run(invoiceId, doctorId, r.id, commission_amount, created_at)
  }
}

/**
 * Create doctor_commissions for a paid invoice when not already present.
 * Uses doctors.commission_type / commission_value when present; else line item snapshot.
 * Idempotent: does nothing if doctor_commissions already has rows for this invoice.
 */
export function createDoctorCommissionsForInvoice(invoiceId: number): void {
  if (!hasInvoiceLineItemsTable() || !hasDoctorCommissionsTable()) return
  const database = getDB()
  const inv = database.prepare('SELECT id, appointment_id, payment_status FROM invoices WHERE id = ?').get(invoiceId) as { id: number; appointment_id: number; payment_status: string } | undefined
  if (!inv || inv.payment_status !== 'paid') return
  const existing = database.prepare('SELECT 1 FROM doctor_commissions WHERE invoice_id = ? LIMIT 1').get(invoiceId)
  if (existing) return

  const appointmentId = inv.appointment_id
  const lineRows = database.prepare(`
    SELECT id, doctor_id, line_total, quantity, doctor_commission_percent_snapshot FROM invoice_line_items WHERE invoice_id = ?
  `).all(invoiceId) as { id: number; doctor_id: number | null; line_total: number; quantity: number; doctor_commission_percent_snapshot: number }[]
  if (lineRows.length === 0) {
    try {
      writeAuditLog('invoice', invoiceId, 'commission_skip_no_lines', null, JSON.stringify({ message: 'No line items for commission' }))
    } catch {
      /* non-blocking */
    }
    return
  }

  const created_at = new Date().toISOString()
  const hasAppointmentCol = hasColumn('doctor_commissions', 'appointment_id')
  const hasRateCol = hasColumn('doctor_commissions', 'commission_rate')
  const ins = database.prepare(`
    INSERT INTO doctor_commissions (invoice_id, doctor_id, line_item_id, commission_amount, created_at${hasAppointmentCol ? ', appointment_id' : ''}${hasRateCol ? ', commission_rate' : ''})
    VALUES (?, ?, ?, ?, ?${hasAppointmentCol ? ', ?' : ''}${hasRateCol ? ', ?' : ''})
  `)
  let inserted = 0
  for (const r of lineRows) {
    const doctorId = r.doctor_id ?? 0
    if (doctorId <= 0) continue
    const lineTotal = Number(r.line_total) || 0
    const qty = Math.max(1, Number(r.quantity) || 1)
    let commissionAmount: number
    let commissionRate: number
    if (hasColumn('doctors', 'commission_type') && hasColumn('doctors', 'commission_value')) {
      const doc = database.prepare('SELECT commission_type, commission_value FROM doctors WHERE id = ?').get(doctorId) as { commission_type: string; commission_value: number } | undefined
      const cType = (doc?.commission_type ?? 'percentage') as string
      const cVal = Number(doc?.commission_value ?? 0) || 0
      if (cType === 'fixed') {
        commissionAmount = cVal * qty
        commissionRate = cVal
      } else {
        commissionRate = cVal
        commissionAmount = (lineTotal * cVal) / 100
      }
    } else {
      const pct = Number(r.doctor_commission_percent_snapshot) || 0
      commissionRate = pct
      commissionAmount = (lineTotal * pct) / 100
    }
    if (!Number.isFinite(commissionAmount)) continue
    if (hasAppointmentCol && hasRateCol) {
      ins.run(invoiceId, doctorId, r.id, commissionAmount, created_at, appointmentId, commissionRate)
    } else if (hasAppointmentCol) {
      ins.run(invoiceId, doctorId, r.id, commissionAmount, created_at, appointmentId)
    } else if (hasRateCol) {
      ins.run(invoiceId, doctorId, r.id, commissionAmount, created_at, commissionRate)
    } else {
      ins.run(invoiceId, doctorId, r.id, commissionAmount, created_at)
    }
    inserted++
  }
  if (inserted > 0) {
    try {
      writeAuditLog('invoice', invoiceId, 'doctor_commissions_created', null, JSON.stringify({ count: inserted }))
    } catch {
      /* non-blocking */
    }
  }
}

export function createAppointment(payload: CreateAppointmentPayload): { success: true; appointmentId: number; invoiceId: number } | { error: string } {
  try {
    const db = getDB()
    if (!payload.specialty_id || !payload.doctor_id || !payload.service_ids?.length || !payload.patient_id) {
      return { error: 'Appointment requires specialty, doctor, at least one service, and patient' }
    }
    // Follow-up enforcement: block if service is follow-up and patient ineligible
    if (hasColumn('services', 'service_type')) {
      const placeholders = payload.service_ids.map(() => '?').join(',')
      const serviceTypes = db.prepare(`SELECT id, service_type FROM services WHERE id IN (${placeholders})`).all(...payload.service_ids) as { id: number; service_type: string | null }[]
      const hasFollowUp = serviceTypes.some((s) => s.service_type === 'followup_consult')
      if (hasFollowUp) {
        const eligibility = checkFollowUpEligibility(payload.patient_id, payload.doctor_id, 'followup_consult')
        if (!eligibility.eligible) {
          writeAuditLog('follow_up', 0, 'booking_rejected', null, JSON.stringify({ patient_id: payload.patient_id, doctor_id: payload.doctor_id, reason: eligibility.reason }))
          return { error: eligibility.reason ?? 'Follow-up not allowed' }
        }
      }
    }
    const method = payload.payment_method
    if (method) {
      if (method !== 'Cash' && method !== 'InstaPay' && method !== 'Smart Wallet') {
        return { error: 'Invalid payment method' }
      }
      if (method === 'InstaPay' || method === 'Smart Wallet') {
        if (!payload.payment_mobile?.trim()) return { error: 'Mobile number is required for InstaPay and Smart Wallet' }
      }
    }

    const serviceIds = payload.service_ids
    const prices = db.prepare('SELECT id, price FROM services WHERE id IN (?' + ',?'.repeat(serviceIds.length - 1) + ')').all(...serviceIds) as { id: number; price: number }[]
    if (prices.length !== serviceIds.length) return { error: 'One or more invalid service IDs' }
    const total = prices.reduce((s, p) => s + p.price, 0)
    const discount = payload.discount ?? 0
    if (discount < 0) return { error: 'Discount cannot be negative' }
    if (discount > total) return { error: 'Discount cannot exceed total' }
    const final_total = total - discount
    const created_at = new Date().toISOString()
    const status = 'pending'

    const insertApp = db.prepare(`
      INSERT INTO appointments (patient_id, specialty_id, doctor_id, appointment_date, status, notes, created_at)
      VALUES (@patient_id, @specialty_id, @doctor_id, @appointment_date, @status, @notes, @created_at)
    `)
    const runApp = insertApp.run({
      patient_id: payload.patient_id,
      specialty_id: payload.specialty_id,
      doctor_id: payload.doctor_id,
      appointment_date: payload.appointment_date,
      status,
      notes: payload.notes ?? null,
      created_at,
    })
    const appointmentId = runApp.lastInsertRowid as number
    try {
      writeAuditLog(
        'appointment',
        appointmentId,
        'create',
        null,
        JSON.stringify({
          patient_id: payload.patient_id,
          doctor_id: payload.doctor_id,
          specialty_id: payload.specialty_id,
          appointment_date: payload.appointment_date,
        })
      )
    } catch {
      // audit failures must not break booking flow
    }

    // Snapshot accounting: set doctor_share_pct_snapshot from appointment's doctor (only on insert, never update later)
    let doctorSharePct: number | null = null
    if (hasColumn('appointment_services', 'doctor_share_pct_snapshot') && hasColumn('doctors', 'profit_share_pct')) {
      const doc = db.prepare('SELECT profit_share_pct FROM doctors WHERE id = ?').get(payload.doctor_id) as { profit_share_pct: number | null } | undefined
      doctorSharePct = doc?.profit_share_pct ?? null
    }
    try {
      if (hasColumn('appointment_services', 'doctor_share_pct_snapshot')) {
        const insertAppSvc = db.prepare('INSERT INTO appointment_services (appointment_id, service_id, price, doctor_share_pct_snapshot) VALUES (?, ?, ?, ?)')
        for (const p of prices) insertAppSvc.run(appointmentId, p.id, p.price, doctorSharePct)
      } else {
        const insertAppSvc = db.prepare('INSERT INTO appointment_services (appointment_id, service_id, price) VALUES (?, ?, ?)')
        for (const p of prices) insertAppSvc.run(appointmentId, p.id, p.price)
      }
    } catch {
      try {
        const insertAppSvc = db.prepare('INSERT INTO appointment_services (appointment_id, service_id) VALUES (?, ?)')
        for (const p of prices) insertAppSvc.run(appointmentId, p.id)
      } catch {
        /* fallback without price */
      }
    }

    const invoiceId = createInvoiceCore({ appointment_id: appointmentId, total, discount, created_at })
    if (hasInvoiceLineItemsTable()) {
      let doctorSharePct = 0
      if (hasColumn('doctors', 'profit_share_pct')) {
        const doc = db.prepare('SELECT commission_type, commission_value, profit_share_pct FROM doctors WHERE id = ?').get(payload.doctor_id) as { commission_type?: string | null; commission_value?: number | null; profit_share_pct: number | null } | undefined
        const commissionType = (doc?.commission_type ?? 'percentage') as string
        const commissionValue = doc?.commission_value
        const profitSharePct = doc?.profit_share_pct
        doctorSharePct = commissionType === 'percentage' ? Number(commissionValue ?? profitSharePct ?? 0) : 0
      }
      insertFallbackLineItem(invoiceId, total, payload.doctor_id, doctorSharePct, created_at)
      calculateDoctorCommissionForInvoice(invoiceId)
    }
    try {
      writeAuditLog(
        'invoice',
        invoiceId,
        'create',
        null,
        JSON.stringify({ appointment_id: appointmentId, total, discount, final_total })
      )
    } catch {
      // ignore audit failures
    }

    let paymentId: number | null = null
    if (method && payload.payment_amount != null && payload.payment_amount > 0) {
      paymentId = createPaymentEntry({
        invoice_id: invoiceId,
        method,
        paid_amount: payload.payment_amount,
        payment_direction: 'in',
        payment_category: 'appointment_payment',
        mobile_number: payload.payment_mobile ?? null,
        reference_number: payload.payment_reference ?? null,
        created_at,
      })
      try {
        writeAuditLog(
          'payment',
          paymentId,
          'create',
          null,
          JSON.stringify({ invoice_id: invoiceId, method, amount: payload.payment_amount, payment_category: 'appointment_payment' })
        )
      } catch {
        // ignore audit failures
      }
    }
    return { success: true, appointmentId, invoiceId }
  } catch (e) {
    console.error(e)
    return { error: e instanceof Error ? e.message : 'Failed to create appointment' }
  }
}

/** Single IPC flow: create appointment, invoice, and payment (or zero-payment entry) in one transaction. */
export function createAppointmentWithInvoiceAndPayment(
  payload: CreateAppointmentWithInvoiceAndPaymentPayload
): { success: true; appointmentId: number; invoiceId: number } | { success: false; error: string } {
  try {
    const database = getDB()
    const useLineItems = Array.isArray(payload.line_items) && payload.line_items.length > 0
    if (!useLineItems && (!payload.patient_id || !payload.specialty_id || !payload.doctor_id || !payload.service_ids?.length)) {
      return { success: false, error: 'Appointment requires patient, specialty, doctor, and at least one service (or line_items)' }
    }
    if (useLineItems && (!payload.patient_id || !payload.specialty_id || !payload.doctor_id)) {
      return { success: false, error: 'Appointment requires patient, specialty, and doctor when using line_items' }
    }
    const method = payload.payment_method
    if (!isActivePaymentMethodName(method)) {
      return { success: false, error: 'INVALID_PAYMENT_METHOD' }
    }
    if ((method === 'InstaPay' || method === 'Smart Wallet') && (payload.payment_amount ?? 0) > 0) {
      if (!payload.payment_mobile?.trim()) return { success: false, error: 'Mobile number is required for InstaPay and Smart Wallet' }
      if (!validateMobile(payload.payment_mobile)) return { success: false, error: 'Invalid mobile number for wallet/Instapay payment' }
    }

    type SnapshotRow = { service_id: number | null; doctor_id: number | null; service_name_snapshot: string; unit_price: number; quantity: number; line_total: number; doctor_commission_percent_snapshot: number }
    let total: number
    let discount: number
    let created_at: string
    let snapshotRows: SnapshotRow[] = []
    let prices: { id: number; price: number }[] = []
    let doctorSharePct: number | null = null

    if (useLineItems && hasServicesMasterTable()) {
      const lineInputs = payload.line_items!
      const masterIds = [...new Set(lineInputs.map((l) => l.service_id))]
      const placeholders = masterIds.map(() => '?').join(',')
      const masterRows = database.prepare(
        `SELECT id, name, default_price, default_doctor_commission_percent FROM services_master WHERE id IN (${placeholders}) AND COALESCE(is_active, 1) = 1`
      ).all(...masterIds) as { id: number; name: string; default_price: number; default_doctor_commission_percent: number }[]
      const masterMap = new Map(masterRows.map((r) => [r.id, r]))
      for (const inp of lineInputs) {
        const m = masterMap.get(inp.service_id)
        if (!m) return { success: false, error: `Invalid or inactive service_master id: ${inp.service_id}` }
        const qty = Math.max(1, inp.quantity ?? 1)
        const unitPrice = Number.isFinite(inp.unit_price) && (inp.unit_price as number) >= 0 ? (inp.unit_price as number) : m.default_price
        const lineTotal = unitPrice * qty
        let commissionPct = m.default_doctor_commission_percent
        if (hasColumn('doctors', 'profit_share_pct')) {
          const doc = database.prepare('SELECT commission_type, commission_value, profit_share_pct FROM doctors WHERE id = ?').get(inp.doctor_id) as { commission_type?: string | null; commission_value?: number | null; profit_share_pct: number | null } | undefined
          const commissionType = (doc?.commission_type ?? 'percentage') as string
          const commissionValue = doc?.commission_value
          const profitSharePct = doc?.profit_share_pct
          if (commissionType === 'percentage') {
            const pct = Number(commissionValue ?? profitSharePct ?? NaN)
            if (Number.isFinite(pct)) commissionPct = pct
          }
        }
        snapshotRows.push({
          service_id: inp.service_id,
          doctor_id: inp.doctor_id,
          service_name_snapshot: m.name,
          unit_price: unitPrice,
          quantity: qty,
          line_total: lineTotal,
          doctor_commission_percent_snapshot: commissionPct,
        })
      }
      total = snapshotRows.reduce((s, r) => s + r.line_total, 0)
      discount = payload.discount ?? 0
      created_at = new Date().toISOString()
      if (discount < 0) return { success: false, error: 'Discount cannot be negative' }
      if (discount > total) return { success: false, error: 'Discount cannot exceed total' }
    } else {
      if (!payload.service_ids?.length) return { success: false, error: 'Appointment requires at least one service or line_items' }
      if (hasColumn('services', 'service_type')) {
        const placeholders = payload.service_ids.map(() => '?').join(',')
        const serviceTypes = database.prepare(`SELECT id, service_type FROM services WHERE id IN (${placeholders})`).all(...payload.service_ids) as { id: number; service_type: string | null }[]
        const hasFollowUp = serviceTypes.some((s) => s.service_type === 'followup_consult')
        if (hasFollowUp) {
          const eligibility = checkFollowUpEligibility(payload.patient_id, payload.doctor_id, 'followup_consult')
          if (!eligibility.eligible) {
            writeAuditLog('follow_up', 0, 'booking_rejected', null, JSON.stringify({ patient_id: payload.patient_id, doctor_id: payload.doctor_id, reason: eligibility.reason }))
            return { success: false, error: eligibility.reason ?? 'Follow-up not allowed' }
          }
        }
      }
      const serviceIds = payload.service_ids
      prices = database.prepare('SELECT id, price FROM services WHERE id IN (?' + ',?'.repeat(serviceIds.length - 1) + ')').all(...serviceIds) as { id: number; price: number }[]
      if (prices.length !== serviceIds.length) return { success: false, error: 'One or more invalid service IDs' }
      total = prices.reduce((s, p) => s + p.price, 0)
      discount = payload.discount ?? 0
      created_at = new Date().toISOString()
      if (discount < 0) return { success: false, error: 'Discount cannot be negative' }
      if (discount > total) return { success: false, error: 'Discount cannot exceed total' }
      if (hasColumn('doctors', 'profit_share_pct')) {
        const doc = database.prepare('SELECT profit_share_pct FROM doctors WHERE id = ?').get(payload.doctor_id) as { profit_share_pct: number | null } | undefined
        doctorSharePct = doc?.profit_share_pct ?? null
      }
    }

    const paidAmount = Math.max(0, Number(payload.payment_amount) || 0)
    const status = 'pending'

    const result = database.transaction(() => {
      const insertApp = database.prepare(`
        INSERT INTO appointments (patient_id, specialty_id, doctor_id, appointment_date, status, notes, created_at)
        VALUES (@patient_id, @specialty_id, @doctor_id, @appointment_date, @status, @notes, @created_at)
      `)
      const runApp = insertApp.run({
        patient_id: payload.patient_id,
        specialty_id: payload.specialty_id,
        doctor_id: payload.doctor_id,
        appointment_date: payload.appointment_date,
        status,
        notes: payload.notes ?? null,
        created_at,
      })
      const appointmentId = runApp.lastInsertRowid as number

      if (useLineItems && snapshotRows.length > 0) {
        const invoiceId = createInvoiceCore({ appointment_id: appointmentId, total, discount, created_at })
        insertInvoiceLineItems(invoiceId, snapshotRows, created_at)
        calculateDoctorCommissionForInvoice(invoiceId)
        let paymentId = 0
        if (paidAmount > 0) {
          const payMethod = method === 'Card' ? 'Card' : method
          paymentId = createPaymentEntry({
            invoice_id: invoiceId,
            method: payMethod,
            paid_amount: paidAmount,
            payment_direction: 'in',
            payment_category: 'appointment_payment',
            mobile_number: (payMethod === 'InstaPay' || payMethod === 'Smart Wallet') ? (payload.payment_mobile?.trim() ?? null) : null,
            reference_number: payload.payment_reference?.trim() ?? null,
            created_at,
          })
        }
        return { appointmentId, invoiceId, paymentId }
      }

      let doctorSharePctTx = doctorSharePct
      if (doctorSharePctTx === null && hasColumn('appointment_services', 'doctor_share_pct_snapshot') && hasColumn('doctors', 'profit_share_pct')) {
        const doc = database.prepare('SELECT profit_share_pct FROM doctors WHERE id = ?').get(payload.doctor_id) as { profit_share_pct: number | null } | undefined
        doctorSharePctTx = doc?.profit_share_pct ?? null
      }
      if (hasColumn('appointment_services', 'doctor_share_pct_snapshot')) {
        const insertAppSvc = database.prepare('INSERT INTO appointment_services (appointment_id, service_id, price, doctor_share_pct_snapshot) VALUES (?, ?, ?, ?)')
        for (const p of prices) insertAppSvc.run(appointmentId, p.id, p.price, doctorSharePctTx)
      } else {
        const insertAppSvc = database.prepare('INSERT INTO appointment_services (appointment_id, service_id, price) VALUES (?, ?, ?)')
        for (const p of prices) insertAppSvc.run(appointmentId, p.id, p.price)
      }

      const invoiceId = createInvoiceCore({ appointment_id: appointmentId, total, discount, created_at })
      if (hasInvoiceLineItemsTable()) {
        const commissionPct = doctorSharePctTx != null ? doctorSharePctTx : 0
        insertFallbackLineItem(invoiceId, total, payload.doctor_id, commissionPct, created_at)
        calculateDoctorCommissionForInvoice(invoiceId)
      }
      let paymentId = 0
      if (paidAmount > 0) {
        const payMethod = method === 'Card' ? 'Card' : method
        paymentId = createPaymentEntry({
          invoice_id: invoiceId,
          method: payMethod,
          paid_amount: paidAmount,
          payment_direction: 'in',
          payment_category: 'appointment_payment',
          mobile_number: (payMethod === 'InstaPay' || payMethod === 'Smart Wallet') ? (payload.payment_mobile?.trim() ?? null) : null,
          reference_number: payload.payment_reference?.trim() ?? null,
          created_at,
        })
      }
      return { appointmentId, invoiceId, paymentId }
    })()

    const final_total = total - discount
    try {
      writeAuditLog(
        'appointment',
        result.appointmentId,
        'create',
        null,
        JSON.stringify({ patient_id: payload.patient_id, doctor_id: payload.doctor_id, specialty_id: payload.specialty_id, invoice_id: result.invoiceId })
      )
      writeAuditLog(
        'invoice',
        result.invoiceId,
        'create',
        null,
        JSON.stringify({ appointment_id: result.appointmentId, total, discount, final_total })
      )
      if (result.paymentId) {
        writeAuditLog(
          'payment',
          result.paymentId,
          'create',
          null,
          JSON.stringify({ invoice_id: result.invoiceId, method: payload.payment_method, amount: paidAmount, payment_category: 'appointment_payment' })
        )
      }
    } catch {
      // audit failures must never break booking flow
    }
    return { success: true, appointmentId: result.appointmentId, invoiceId: result.invoiceId }
  } catch (e) {
    console.error(e)
    return { success: false, error: e instanceof Error ? e.message : 'Failed to create appointment' }
  }
}

const PAYMENT_CATEGORIES = ['appointment_payment', 'debt_payment', 'refund', 'adjustment'] as const
export type PaymentCategory = (typeof PAYMENT_CATEGORIES)[number]

export interface CreatePaymentPayload {
  invoice_id: number
  method: 'Cash' | 'InstaPay' | 'Smart Wallet' | string
  amount: number
  payment_category?: PaymentCategory | string
  mobile_number?: string
  reference_number?: string
}

/** Safe payment entry: insert only, validate paid_amount > 0 and mobile when method !== Cash, then recalc invoice. */
export interface CreatePaymentEntryParams {
  invoice_id: number
  method: 'Cash' | 'InstaPay' | 'Smart Wallet' | 'Card' | string
  paid_amount: number
  payment_direction: 'in' | 'out'
  payment_category?: PaymentCategory | string
  mobile_number?: string | null
  reference_number?: string | null
  related_payment_id?: number | null
  created_at?: string
}

export function createPaymentEntry(params: CreatePaymentEntryParams): number {
  const { invoice_id, method, paid_amount, payment_direction } = params
  if (!Number.isFinite(paid_amount) || paid_amount <= 0) {
    throw new AppError({ code: 'PAYMENT_AMOUNT_INVALID', message: 'paid_amount must be greater than zero', httpStatus: 400 })
  }
  const methodNorm = method === 'Card' ? 'Card' : method === 'wallet' ? 'wallet' : method
  if (methodNorm !== 'Cash' && methodNorm !== 'InstaPay' && methodNorm !== 'Smart Wallet' && methodNorm !== 'Card' && methodNorm !== 'wallet') {
    throw new AppError({ code: 'INVALID_PAYMENT_METHOD', message: 'INVALID_PAYMENT_METHOD', httpStatus: 400 })
  }
  if (methodNorm !== 'Cash' && methodNorm !== 'wallet') {
    if (!params.mobile_number?.trim()) {
      throw new AppError({
        code: 'PAYMENT_MOBILE_REQUIRED',
        message: 'Mobile number is required for non-cash payment methods',
        httpStatus: 400,
      })
    }
    if (!validateMobile(params.mobile_number)) {
      throw new AppError({ code: 'PAYMENT_MOBILE_INVALID', message: 'Invalid mobile number', httpStatus: 400 })
    }
  }
  const category = (params.payment_category && PAYMENT_CATEGORIES.includes(params.payment_category as PaymentCategory))
    ? params.payment_category
    : payment_direction === 'out' ? 'refund' : 'appointment_payment'
  const created_at = params.created_at ?? new Date().toISOString()
  const mobileVal = params.mobile_number?.trim() ?? null
  const refVal = params.reference_number?.trim() ?? null
  const relatedId = params.related_payment_id ?? null
  const db = getDB()
  // Auto-attach to currently open shift (per Financial Operations spec)
  const currentShift = getCurrentOpenShift()
  const shiftId = currentShift?.id ?? null

  let lastId: number
  if (hasColumn('payments', 'shift_id') && hasColumn('payments', 'related_payment_id')) {
    const info = db.prepare(`
      INSERT INTO payments (invoice_id, method, paid_amount, payment_direction, payment_category, mobile_number, reference_number, related_payment_id, shift_id, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(invoice_id, methodNorm, paid_amount, payment_direction, category, mobileVal, refVal, relatedId, shiftId, created_at)
    lastId = Number(info.lastInsertRowid)
  } else if (hasColumn('payments', 'shift_id')) {
    const info = db.prepare(`
      INSERT INTO payments (invoice_id, method, paid_amount, payment_direction, payment_category, mobile_number, reference_number, shift_id, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(invoice_id, methodNorm, paid_amount, payment_direction, category, mobileVal, refVal, shiftId, created_at)
    lastId = Number(info.lastInsertRowid)
  } else if (hasColumn('payments', 'related_payment_id')) {
    const info = db.prepare(`
      INSERT INTO payments (invoice_id, method, paid_amount, payment_direction, payment_category, mobile_number, reference_number, related_payment_id, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(invoice_id, methodNorm, paid_amount, payment_direction, category, mobileVal, refVal, relatedId, created_at)
    lastId = Number(info.lastInsertRowid)
  } else if (hasColumn('payments', 'payment_direction')) {
    const info = db.prepare(`
      INSERT INTO payments (invoice_id, method, paid_amount, payment_direction, payment_category, mobile_number, reference_number, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(invoice_id, methodNorm, paid_amount, payment_direction, category, mobileVal, refVal, created_at)
    lastId = Number(info.lastInsertRowid)
  } else if (hasColumn('payments', 'payment_category')) {
    const info = db.prepare(`
      INSERT INTO payments (invoice_id, method, paid_amount, payment_category, mobile_number, reference_number, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(invoice_id, methodNorm, paid_amount, category, mobileVal, refVal, created_at)
    lastId = Number(info.lastInsertRowid)
  } else {
    const info = db.prepare(`
      INSERT INTO payments (invoice_id, method, paid_amount, mobile_number, reference_number, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(invoice_id, methodNorm, paid_amount, mobileVal, refVal, created_at)
    lastId = Number(info.lastInsertRowid)
  }
  const paymentId = lastId
  recalculateInvoiceBalance(invoice_id)
  return paymentId
}

export function createPayment(payload: CreatePaymentPayload): { success: true; id: number } | { success: false; error: string } {
  try {
    const db = getDB()
    const invoice = db.prepare('SELECT id FROM invoices WHERE id = ?').get(payload.invoice_id) as { id: number } | undefined
    if (!invoice) return { success: false, error: 'Invoice not found' }
    const category = (payload.payment_category && PAYMENT_CATEGORIES.includes(payload.payment_category as PaymentCategory))
      ? payload.payment_category
      : 'appointment_payment'
    const amount = Number(payload.amount)
    const method = payload.method
    if (!method || !isActivePaymentMethodName(method)) {
      return { success: false, error: 'INVALID_PAYMENT_METHOD' }
    }
    const paymentId = db.transaction(() => {
      const id = createPaymentEntry({
        invoice_id: payload.invoice_id,
        method,
        paid_amount: amount,
        payment_direction: 'in',
        payment_category: category,
        mobile_number: payload.mobile_number ?? null,
        reference_number: payload.reference_number ?? null,
      })
      writeAuditLog('payment', id, 'payment_added', null, JSON.stringify({ invoice_id: payload.invoice_id, method, amount, payment_category: category }))
      try {
        const invRow = db.prepare('SELECT payment_status FROM invoices WHERE id = ?').get(payload.invoice_id) as { payment_status: string } | undefined
        if (invRow?.payment_status === 'paid') createDoctorCommissionsForInvoice(payload.invoice_id)
      } catch {
        /* non-blocking */
      }
      return id
    })()
    return { success: true, id: paymentId }
  } catch (e) {
    console.error(e)
    return { success: false, error: e instanceof Error ? e.message : 'Failed to create payment' }
  }
}

export interface RefundInvoicePaymentPayload {
  invoiceId: number
  amount: number
  method: 'Cash' | 'InstaPay' | 'Smart Wallet' | 'Card'
  wallet_mobile?: string
  reference?: string
  /** Link refund to original payment (recommended for audit). */
  related_payment_id?: number | null
}

export function refundInvoicePayment(payload: RefundInvoicePaymentPayload): { success: true; id: number } | { error: string } {
  try {
    const openShift = getCurrentOpenShift()
    if (!openShift) return { error: 'SHIFT_NOT_OPEN' }
    const db = getDB()
    const inv = db.prepare('SELECT id, final_total FROM invoices WHERE id = ?').get(payload.invoiceId) as { id: number; final_total: number } | undefined
    if (!inv) return { error: 'Invoice not found' }
    const paidBalance = getInvoicePaidBalance(payload.invoiceId)
    const amount = Number(payload.amount)
    if (!Number.isFinite(amount) || amount <= 0) return { error: 'Refund amount must be greater than zero' }
    if (amount > paidBalance) return { error: `Refund cannot exceed paid amount (${paidBalance.toFixed(2)} EGP)` }
    const method = payload.method
    if (!isActivePaymentMethodName(method)) return { error: 'INVALID_PAYMENT_METHOD' }
    const paymentId = db.transaction(() => {
      const id = createPaymentEntry({
        invoice_id: payload.invoiceId,
        method,
        paid_amount: amount,
        payment_direction: 'out',
        payment_category: 'refund',
        mobile_number: payload.wallet_mobile ?? null,
        reference_number: payload.reference ?? null,
        related_payment_id: payload.related_payment_id ?? null,
      })

      recalculateInvoiceBalance(payload.invoiceId)

      writeAuditLog('payment', id, 'refund_created', null, JSON.stringify({ invoice_id: payload.invoiceId, method, amount, related_payment_id: payload.related_payment_id ?? null }))
      try {
        if (hasDoctorSettlementsTable() && hasDoctorCommissionsTable() && hasCommissionAdjustmentsTable()) {
          createCommissionAdjustmentsForRefund(payload.invoiceId, amount)
        }
      } catch (e) {
        console.error('Failed to create commission adjustments for refund:', e)
      }
      return id
    })()
    return { success: true, id: paymentId }
  } catch (e) {
    console.error(e)
    return { error: e instanceof Error ? e.message : 'Failed to process refund' }
  }
}

export type AddPaymentToInvoicePayload =
  | {
      invoiceId: number
      method: string
      amount: number
      wallet_mobile?: string
      reference?: string
    }
  | {
      invoiceId: number
      payment_items: Array<{
        method: string
        amount: number
        wallet_mobile?: string
        reference?: string
      }>
    }

export function addPaymentToInvoice(
  payload: AddPaymentToInvoicePayload
):
  | { success: true; id: number }
  | { success: true; ids: number[] }
  | { error: string } {
  try {
    const db = getDB()
    const inv = db
      .prepare('SELECT id, remaining_balance FROM invoices WHERE id = ?')
      .get(payload.invoiceId) as { id: number; remaining_balance: number } | undefined
    if (!inv) return { error: 'Invoice not found' }

    const isSinglePayment = 'method' in payload
    const isMultiPayment = 'payment_items' in payload

    if (isSinglePayment && isMultiPayment) return { error: 'Cannot specify both method and payment_items' }
    if (!isSinglePayment && !isMultiPayment) return { error: 'Must specify either method or payment_items' }

    if (isSinglePayment) {
      const amount = Number(payload.amount)
      if (!Number.isFinite(amount) || amount <= 0) return { error: 'Amount must be greater than zero' }
      const method = payload.method
      if (appConfig.debug.paymentMethodTrace) console.log('[addPaymentToInvoice] validating method', method)
      if (!isActivePaymentMethodName(method)) {
        if (appConfig.debug.paymentMethodTrace)
          console.log('[addPaymentToInvoice] method invalid via isActivePaymentMethodName', method)
        return { error: 'INVALID_PAYMENT_METHOD' }
      }
    } else {
      const items = payload.payment_items
      if (!items || items.length === 0) return { error: 'payment_items cannot be empty' }

      let totalAmount = 0
      for (const item of items) {
        const amt = Number(item.amount)
        if (!Number.isFinite(amt) || amt <= 0) return { error: `Invalid amount for method ${item.method}` }
        if (!isActivePaymentMethodName(item.method)) return { error: `Invalid payment method: ${item.method}` }
        totalAmount += amt
      }

      if (totalAmount > inv.remaining_balance) {
        return {
          error: `Total payment (${totalAmount}) exceeds remaining balance (${inv.remaining_balance})`,
        }
      }
    }

    const openShift = getCurrentOpenShift()
    if (!openShift) return { error: 'SHIFT_NOT_OPEN' }

    if (isSinglePayment) {
      const amount = Number(payload.amount)
      const method = payload.method
      const paymentId = db.transaction(() => {
        const id = createPaymentEntry({
          invoice_id: payload.invoiceId,
          method,
          paid_amount: amount,
          payment_direction: 'in',
          payment_category: 'appointment_payment',
          mobile_number: payload.wallet_mobile ?? null,
          reference_number: payload.reference ?? null,
        })
        writeAuditLog(
          'payment',
          id,
          'payment_added',
          null,
          JSON.stringify({ invoice_id: payload.invoiceId, method, amount })
        )
        try {
          const invRow = db
            .prepare('SELECT payment_status FROM invoices WHERE id = ?')
            .get(payload.invoiceId) as { payment_status: string } | undefined
          if (invRow?.payment_status === 'paid') createDoctorCommissionsForInvoice(payload.invoiceId)
        } catch {
          /* non-blocking */
        }
        return id
      })()
      return { success: true, id: paymentId }
    }

    const items = payload.payment_items
    const paymentIds = db.transaction(() => {
      const groupId = `split_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`
      const ids: number[] = []

      for (const item of items) {
        const id = createPaymentEntry({
          invoice_id: payload.invoiceId,
          method: item.method,
          paid_amount: Number(item.amount),
          payment_direction: 'in',
          payment_category: 'appointment_payment',
          mobile_number: item.wallet_mobile ?? null,
          reference_number: item.reference ?? null,
        })
        writeAuditLog(
          'payment',
          id,
          'payment_added',
          null,
          JSON.stringify({
            invoice_id: payload.invoiceId,
            method: item.method,
            amount: item.amount,
            split_payment_group_id: groupId,
          })
        )
        ids.push(id)
      }

      try {
        const invRow = db
          .prepare('SELECT payment_status FROM invoices WHERE id = ?')
          .get(payload.invoiceId) as { payment_status: string } | undefined
        if (invRow?.payment_status === 'paid') createDoctorCommissionsForInvoice(payload.invoiceId)
      } catch {
        /* non-blocking */
      }

      return ids
    })()

    return { success: true, ids: paymentIds }
  } catch (e) {
    console.error(e)
    return { error: e instanceof Error ? e.message : 'Failed to add payment' }
  }
}

export interface AddPaymentToPatientBalancePayload {
  patientId: number
  amount: number
  method: 'Cash' | 'InstaPay' | 'Smart Wallet' | 'Card'
  wallet_mobile?: string
  reference?: string
}

export interface AddPaymentToPatientBalanceResult {
  success: true
  allocated: { invoice_id: number; amount: number }[]
  total_allocated: number
}

export function addPaymentToPatientBalance(payload: AddPaymentToPatientBalancePayload): AddPaymentToPatientBalanceResult | { error: string } {
  try {
    const db = getDB()
    const amount = Number(payload.amount)
    if (!Number.isFinite(amount) || amount <= 0) return { error: 'Amount must be greater than zero' }
    const method = payload.method
    if (!isActivePaymentMethodName(method)) return { error: 'INVALID_PAYMENT_METHOD' }
    if ((method === 'InstaPay' || method === 'Smart Wallet') && amount > 0) {
      if (!(payload.wallet_mobile?.trim())) return { error: 'Mobile number is required for wallet payments' }
      if (!validateMobile(payload.wallet_mobile)) return { error: 'Invalid mobile number for wallet payment' }
    }
    const patient = db.prepare('SELECT id FROM patients WHERE id = ?').get(payload.patientId) as { id: number } | undefined
    if (!patient) return { error: 'Patient not found' }
    const invoiceList = getInvoicesByPatientId(payload.patientId).filter(
      (r) => r.payment_status === 'unpaid' || r.payment_status === 'partial'
    ).sort((a, b) => new Date(a.appointment_date).getTime() - new Date(b.appointment_date).getTime())
    if (invoiceList.length === 0) return { error: 'No unpaid or partial invoices for this patient' }
    const mobileVal = (method === 'InstaPay' || method === 'Smart Wallet') ? (payload.wallet_mobile?.trim() ?? null) : null
    const refVal = payload.reference?.trim() ?? null
    const allocated: { invoice_id: number; amount: number }[] = []
    let remaining = amount
    const database = getDB()
    database.transaction(() => {
      for (const inv of invoiceList) {
        if (remaining <= 0) break
        const invRow = database.prepare('SELECT remaining_balance FROM invoices WHERE id = ?').get(inv.invoice_id) as { remaining_balance: number } | undefined
        const balance = Number(invRow?.remaining_balance ?? 0)
        const applyAmount = Math.min(remaining, balance > 0 ? balance : remaining)
        if (applyAmount <= 0) continue
        const created_at = new Date().toISOString()
        const paymentId = createPaymentEntry({
          invoice_id: inv.invoice_id,
          method,
          paid_amount: applyAmount,
          payment_direction: 'in',
          payment_category: 'debt_payment',
          mobile_number: mobileVal ?? undefined,
          reference_number: refVal ?? undefined,
          created_at,
        })
        writeAuditLog('payment', paymentId, 'patient_balance_payment', null, JSON.stringify({ patient_id: payload.patientId, invoice_id: inv.invoice_id, amount: applyAmount }))
        allocated.push({ invoice_id: inv.invoice_id, amount: applyAmount })
        remaining -= applyAmount
      }
    })()
    const total_allocated = allocated.reduce((s, a) => s + a.amount, 0)
    return { success: true, allocated, total_allocated }
  } catch (e) {
    console.error(e)
    return { error: e instanceof Error ? e.message : 'Failed to allocate payment to patient balance' }
  }
}

// --- Patient Wallet (optional, ledger-first) ---
function hasWalletTable(): boolean {
  try {
    getDB().prepare("SELECT 1 FROM patient_wallet_transactions LIMIT 0").run()
    return true
  } catch {
    return false
  }
}

export interface WalletTransactionRow {
  id: number
  patient_id: number
  amount: number
  direction: string
  type: string
  related_invoice_id: number | null
  related_payment_id: number | null
  note: string | null
  created_at: string
}

export function getWalletTransactions(patientId: number): { success: true; data: WalletTransactionRow[] } | { success: false; error: string } {
  if (!hasWalletTable()) return { success: false, error: 'Wallet not available' }
  try {
    const db = getDB()
    const rows = db.prepare(`
      SELECT id, patient_id, amount, direction, type, related_invoice_id, related_payment_id, note, created_at
      FROM patient_wallet_transactions WHERE patient_id = ? ORDER BY created_at DESC
    `).all(patientId) as WalletTransactionRow[]
    return { success: true, data: rows }
  } catch (e) {
    return { success: false, error: e instanceof Error ? e.message : 'Failed to get wallet transactions' }
  }
}

export function getWalletBalance(patientId: number): { success: true; data: number } | { success: false; error: string } {
  if (!hasWalletTable()) return { success: false, error: 'Wallet not available' }
  try {
    const db = getDB()
    const rows = db.prepare(`
      SELECT direction, amount FROM patient_wallet_transactions WHERE patient_id = ?
    `).all(patientId) as { direction: string; amount: number }[]
    let balance = 0
    for (const r of rows) {
      if (r.direction === 'credit') balance += r.amount
      else balance -= r.amount
    }
    return { success: true, data: balance }
  } catch (e) {
    return { success: false, error: e instanceof Error ? e.message : 'Failed to get wallet balance' }
  }
}

export function creditWallet(params: { patientId: number; amount: number; type: string; note?: string }): { success: true; data: { txId: number; balance: number } } | { success: false; error: string } {
  if (!hasWalletTable()) return { success: false, error: 'Wallet not available' }
  const amount = Number(params.amount)
  if (!Number.isFinite(amount) || amount <= 0) return { success: false, error: 'Amount must be greater than zero' }
  try {
    const db = getDB()
    const patient = db.prepare('SELECT id FROM patients WHERE id = ?').get(params.patientId) as { id: number } | undefined
    if (!patient) return { success: false, error: 'Patient not found' }
    const created_at = new Date().toISOString()
    const typeVal = (params.type && ['overpayment_convert', 'manual_credit', 'wallet_payment', 'adjustment'].includes(params.type)) ? params.type : 'manual_credit'
    const info = db.prepare(`
      INSERT INTO patient_wallet_transactions (patient_id, amount, direction, type, note, created_at)
      VALUES (?, ?, 'credit', ?, ?, ?)
    `).run(params.patientId, amount, typeVal, params.note?.trim() ?? null, created_at)
    const txId = Number(info.lastInsertRowid)
    writeAuditLog('wallet', txId, 'wallet_credit', null, JSON.stringify({ patient_id: params.patientId, amount, type: typeVal }))
    const bal = getWalletBalance(params.patientId)
    const balance = bal.success ? bal.data : 0
    return { success: true, data: { txId, balance } }
  } catch (e) {
    return { success: false, error: e instanceof Error ? e.message : 'Failed to credit wallet' }
  }
}

export function debitWallet(params: { patientId: number; amount: number; type?: string; note?: string; invoiceId: number }): { success: true; data: { txId: number; paymentId: number; balance: number } } | { success: false; error: string } {
  if (!hasWalletTable()) return { success: false, error: 'Wallet not available' }
  const amount = Number(params.amount)
  if (!Number.isFinite(amount) || amount <= 0) return { success: false, error: 'Amount must be greater than zero' }
  const bal = getWalletBalance(params.patientId)
  if (!bal.success) return { success: false, error: bal.error }
  if (bal.data < amount) return { success: false, error: `Insufficient wallet balance (${bal.data.toFixed(2)} EGP)` }
  const db = getDB()
  const inv = db.prepare('SELECT id FROM invoices WHERE id = ?').get(params.invoiceId) as { id: number } | undefined
  if (!inv) return { success: false, error: 'Invoice not found' }
  const walletRef = `WALLET-TX-${Date.now()}`
  try {
    const paymentId = createPaymentEntry({
      invoice_id: params.invoiceId,
      method: 'wallet',
      paid_amount: amount,
      payment_direction: 'in',
      payment_category: 'appointment_payment',
      reference_number: walletRef,
    })
    const created_at = new Date().toISOString()
    const info = db.prepare(`
      INSERT INTO patient_wallet_transactions (patient_id, amount, direction, type, related_invoice_id, related_payment_id, note, created_at)
      VALUES (?, ?, 'debit', 'wallet_payment', ?, ?, ?, ?)
    `).run(params.patientId, amount, params.invoiceId, paymentId, params.note?.trim() ?? null, created_at)
    const txId = Number(info.lastInsertRowid)
    recalculateInvoiceBalance(params.invoiceId)
    writeAuditLog('wallet', txId, 'wallet_debit', null, JSON.stringify({ patient_id: params.patientId, amount, invoice_id: params.invoiceId, payment_id: paymentId }))
    const newBal = getWalletBalance(params.patientId)
    const balance = newBal.success ? newBal.data : 0
    return { success: true, data: { txId, paymentId, balance } }
  } catch (e) {
    return { success: false, error: e instanceof Error ? e.message : 'Failed to debit wallet' }
  }
}

export function convertOverpaymentToWallet(params: { invoiceId: number; patientId: number }): { success: true; data: { balance: number } } | { success: false; error: string } {
  if (!hasWalletTable()) return { success: false, error: 'Wallet not available' }
  const db = getDB()
  const inv = db.prepare('SELECT id, remaining_balance FROM invoices WHERE id = ?').get(params.invoiceId) as { id: number; remaining_balance: number } | undefined
  if (!inv) return { success: false, error: 'Invoice not found' }
  const remaining = Number(inv.remaining_balance ?? 0)
  if (remaining >= 0) return { success: false, error: 'Invoice has no overpayment (remaining balance must be negative)' }
  const amount = -remaining
  try {
    const created_at = new Date().toISOString()
    db.prepare(`
      INSERT INTO patient_wallet_transactions (patient_id, amount, direction, type, related_invoice_id, note, created_at)
      VALUES (?, ?, 'credit', 'overpayment_convert', ?, 'Overpayment converted to wallet', ?)
    `).run(params.patientId, amount, params.invoiceId, created_at)
    db.prepare('UPDATE invoices SET remaining_balance = 0, payment_status = ? WHERE id = ?').run('paid', params.invoiceId)
    writeAuditLog('invoice', params.invoiceId, 'overpayment_converted', JSON.stringify({ remaining_balance: remaining }), JSON.stringify({ new_remaining_balance: 0, wallet_credit: amount }))
    const newBal = getWalletBalance(params.patientId)
    const balance = newBal.success ? newBal.data : 0
    return { success: true, data: { balance } }
  } catch (e) {
    return { success: false, error: e instanceof Error ? e.message : 'Failed to convert overpayment' }
  }
}

// --- Admin: Appointment oversight ---
export interface AdminAppointmentRow {
  id: number
  patient_id: number
  patient_name: string
  patient_mobile: string
  specialty_id: number
  specialty_name: string
  doctor_id: number
  doctor_name: string
  appointment_date: string
  status: string
  notes: string | null
  invoice_id: number | null
  final_total: number
  total_paid: number
  is_paid: number
  payment_methods: string
}

export function getAllAppointments(filters?: { fromDate?: string; toDate?: string; status?: string }): AdminAppointmentRow[] {
  const db = getDB()
  let sql = `
    SELECT a.id, a.patient_id, COALESCE(p.full_name, '') as patient_name, COALESCE(p.mobile, '') as patient_mobile,
      a.specialty_id, COALESCE(sp.name, '') as specialty_name,
      a.doctor_id, COALESCE(d.name, '') as doctor_name,
      a.appointment_date, a.status, a.notes,
      i.id as invoice_id, COALESCE(i.final_total, 0) as final_total
    FROM appointments a
    LEFT JOIN patients p ON p.id = a.patient_id
    LEFT JOIN specialties sp ON sp.id = a.specialty_id
    LEFT JOIN doctors d ON d.id = a.doctor_id
    LEFT JOIN invoices i ON i.appointment_id = a.id
  `
  const params: (string | number)[] = []
  const conditions: string[] = []
  if (filters?.fromDate) {
    conditions.push('date(a.appointment_date) >= date(?)')
    params.push(filters.fromDate)
  }
  if (filters?.toDate) {
    conditions.push('date(a.appointment_date) <= date(?)')
    params.push(filters.toDate)
  }
  if (filters?.status) {
    conditions.push('a.status = ?')
    params.push(filters.status)
  }
  if (conditions.length) sql += ' WHERE ' + conditions.join(' AND ')
  sql += ' ORDER BY a.appointment_date DESC'
  const rows = db.prepare(sql).all(...params) as (AdminAppointmentRow & { total_paid?: number; payment_methods?: string })[]
  const out: AdminAppointmentRow[] = []
  for (const r of rows) {
    let totalPaid = 0
    const methods: string[] = []
    if (r.invoice_id) {
      if (hasColumn('payments', 'payment_direction')) {
        const inRow = db.prepare("SELECT COALESCE(SUM(paid_amount), 0) as s FROM payments WHERE invoice_id = ? AND COALESCE(payment_direction, 'in') = 'in'").get(r.invoice_id) as { s: number } | undefined
        const outRow = db.prepare("SELECT COALESCE(SUM(paid_amount), 0) as s FROM payments WHERE invoice_id = ? AND payment_direction = 'out'").get(r.invoice_id) as { s: number } | undefined
        totalPaid = (inRow?.s ?? 0) - (outRow?.s ?? 0)
        const payments = db.prepare('SELECT method, paid_amount FROM payments WHERE invoice_id = ?').all(r.invoice_id) as { method: string; paid_amount: number }[]
        for (const p of payments) methods.push(p.method)
      } else {
        const payments = db.prepare('SELECT method, paid_amount FROM payments WHERE invoice_id = ?').all(r.invoice_id) as { method: string; paid_amount: number }[]
        for (const p of payments) {
          totalPaid += p.paid_amount
          methods.push(p.method)
        }
      }
    }
    out.push({
      ...r,
      total_paid: totalPaid,
      is_paid: (r.final_total ?? 0) <= totalPaid ? 1 : 0,
      payment_methods: methods.join(', ') || '—',
    })
  }
  return out
}

export function getAppointmentServices(appointmentId: number): { service_id: number; service_name: string; price: number }[] {
  const db = getDB()
  // Backward-compatible: older DBs have no appointment_services.price
  if (!hasColumn('appointment_services', 'price')) {
    return db.prepare(`
      SELECT aps.service_id, s.name as service_name, s.price as price
      FROM appointment_services aps
      JOIN services s ON s.id = aps.service_id
      WHERE aps.appointment_id = ?
    `).all(appointmentId) as { service_id: number; service_name: string; price: number }[]
  }
  return db.prepare(`
    SELECT aps.service_id, s.name as service_name, COALESCE(aps.price, s.price) as price
    FROM appointment_services aps
    JOIN services s ON s.id = aps.service_id
    WHERE aps.appointment_id = ?
  `).all(appointmentId) as { service_id: number; service_name: string; price: number }[]
}

export interface InvoiceDetail {
  invoice_id: number
  appointment_id: number
  patient_id?: number
  total: number
  discount: number
  final_total: number
  remaining_balance?: number
  payment_status?: 'unpaid' | 'partial' | 'paid' | string
  paid_balance?: number
  created_at: string
  payments: { id: number; amount: number; payment_method: string; payment_direction?: string; payment_category?: string; payment_mobile: string | null; reference_number: string | null; created_at: string }[]
}

export interface InvoiceDetailPayload {
  invoice: Omit<InvoiceDetail, 'payments'> & { payments?: InvoiceDetail['payments'] }
  payments: InvoiceDetail['payments']
  totals: { total_in: number; total_out: number; net_paid: number; remaining_balance: number }
  /** For Arabic receipt: patient + appointment context */
  receipt_info?: { patient_name: string; patient_mobile: string; appointment_date: string; doctor_name: string; specialty_name: string }
}

function getInvoiceDetailPayload(inv: { invoice_id: number; appointment_id: number; total: number; discount: number; final_total: number; remaining_balance?: number; payment_status?: string; paid_balance?: number; created_at: string }, patient_id?: number): InvoiceDetailPayload {
  const db = getDB()
  let totalIn = 0
  let totalOut = 0
  if (hasColumn('payments', 'payment_direction')) {
    const inRow = db.prepare("SELECT COALESCE(SUM(paid_amount), 0) as s FROM payments WHERE invoice_id = ? AND COALESCE(payment_direction, 'in') = 'in'").get(inv.invoice_id) as { s: number } | undefined
    const outRow = db.prepare("SELECT COALESCE(SUM(paid_amount), 0) as s FROM payments WHERE invoice_id = ? AND payment_direction = 'out'").get(inv.invoice_id) as { s: number } | undefined
    totalIn = inRow?.s ?? 0
    totalOut = outRow?.s ?? 0
  } else {
    const row = db.prepare('SELECT COALESCE(SUM(paid_amount), 0) as paid FROM payments WHERE invoice_id = ?').get(inv.invoice_id) as { paid: number } | undefined
    totalIn = row?.paid ?? 0
  }
  const netPaid = totalIn - totalOut
  const remainingBalance = inv.final_total - netPaid
  const payIdCol = 'id, '
  const payDirCol = hasColumn('payments', 'payment_direction') ? 'payment_direction, payment_category, ' : (hasColumn('payments', 'payment_category') ? 'payment_category, ' : '')
  const mobileCol = hasColumn('payments', 'wallet_mobile')
    ? 'COALESCE(wallet_mobile, mobile_number) as payment_mobile'
    : 'mobile_number as payment_mobile'
  const payCols = `${payIdCol}method, paid_amount, ${payDirCol}${mobileCol}, reference_number, created_at`
  const payments = db.prepare(`SELECT ${payCols} FROM payments WHERE invoice_id = ? ORDER BY created_at`).all(inv.invoice_id) as { id: number; method: string; paid_amount: number; payment_direction?: string; payment_category?: string; payment_mobile: string | null; reference_number: string | null; created_at: string }[]
  const paymentRecords = payments.map((p) => ({
    id: p.id,
    amount: p.paid_amount,
    payment_method: p.method,
    payment_direction: (p as { payment_direction?: string }).payment_direction ?? 'in',
    payment_category: (p as { payment_category?: string }).payment_category ?? 'appointment_payment',
    payment_mobile: p.payment_mobile ?? null,
    reference_number: p.reference_number ?? null,
    created_at: p.created_at,
  }))
  const invoice: InvoiceDetailPayload['invoice'] = {
    invoice_id: inv.invoice_id,
    appointment_id: inv.appointment_id,
    total: inv.total,
    discount: inv.discount,
    final_total: inv.final_total,
    remaining_balance: remainingBalance,
    payment_status: inv.payment_status ?? 'unpaid',
    paid_balance: netPaid,
    created_at: inv.created_at,
  }
  if (patient_id != null) (invoice as { patient_id?: number }).patient_id = patient_id
  return {
    invoice,
    payments: paymentRecords,
    totals: { total_in: totalIn, total_out: totalOut, net_paid: netPaid, remaining_balance: remainingBalance },
  }
}

function getReceiptInfoForAppointment(appointmentId: number): InvoiceDetailPayload['receipt_info'] | undefined {
  try {
    const db = getDB()
    const row = db.prepare(`
      SELECT COALESCE(p.full_name, '') as patient_name, COALESCE(p.mobile, '') as patient_mobile,
        a.appointment_date, COALESCE(d.name, '') as doctor_name, COALESCE(sp.name, '') as specialty_name
      FROM appointments a
      LEFT JOIN patients p ON p.id = a.patient_id
      LEFT JOIN doctors d ON d.id = a.doctor_id
      LEFT JOIN specialties sp ON sp.id = a.specialty_id
      WHERE a.id = ?
    `).get(appointmentId) as { patient_name: string; patient_mobile: string; appointment_date: string; doctor_name: string; specialty_name: string } | undefined
    if (!row) return undefined
    return {
      patient_name: row.patient_name,
      patient_mobile: row.patient_mobile,
      appointment_date: row.appointment_date,
      doctor_name: row.doctor_name,
      specialty_name: row.specialty_name,
    }
  } catch {
    return undefined
  }
}

export function getInvoiceByAppointmentId(appointmentId: number): InvoiceDetailPayload | null {
  const db = getDB()
  const remainingCol = hasColumn('invoices', 'remaining_balance') ? 'COALESCE(i.remaining_balance, i.final_total) as remaining_balance,' : ''
  const inv = db.prepare(`
    SELECT i.id as invoice_id, i.appointment_id, a.patient_id,
      i.total, i.discount, i.final_total, ${remainingCol}
      COALESCE(i.payment_status, 'unpaid') as payment_status, i.created_at
    FROM invoices i
    LEFT JOIN appointments a ON a.id = i.appointment_id
    WHERE i.appointment_id = ?
  `).get(appointmentId) as { invoice_id: number; appointment_id: number; patient_id: number | null; total: number; discount: number; final_total: number; remaining_balance?: number; payment_status: string; created_at: string } | undefined
  if (!inv) return null
  try {
    const payload = getInvoiceDetailPayload(
      { ...inv, remaining_balance: inv.remaining_balance ?? inv.final_total, paid_balance: 0 },
      inv.patient_id ?? undefined
    )
    payload.receipt_info = getReceiptInfoForAppointment(appointmentId)
    return payload
  } catch (e) {
    console.error('getInvoiceByAppointmentId:', e)
    return null
  }
}

export interface InvoiceListRow {
  invoice_id: number
  appointment_id: number
  patient_id: number
  patient_name: string
  patient_mobile: string
  total: number
  discount: number
  final_total: number
  remaining_balance: number
  payment_status: string
  appointment_date: string
  appointment_status: string
  doctor_name: string
  specialty_name: string
}

export function getAllInvoices(filters?: {
  payment_status?: string
  appointment_status?: string
  fromDate?: string
  toDate?: string
  doctorId?: number
}): InvoiceListRow[] {
  const db = getDB()
  const hasRemaining = hasColumn('invoices', 'remaining_balance')
  const hasDirection = hasColumn('payments', 'payment_direction')
  const netPaidFallback = hasDirection
    ? `(COALESCE((SELECT SUM(paid_amount) FROM payments p WHERE p.invoice_id = i.id AND COALESCE(p.payment_direction,'in')='in'), 0) - COALESCE((SELECT SUM(paid_amount) FROM payments p WHERE p.invoice_id = i.id AND p.payment_direction='out'), 0))`
    : 'COALESCE((SELECT SUM(paid_amount) FROM payments WHERE invoice_id = i.id), 0)'
  const remainingExpr = hasRemaining
    ? `COALESCE(i.remaining_balance, i.final_total - ${netPaidFallback})`
    : `i.final_total - ${netPaidFallback}`
  let sql = `
    SELECT i.id as invoice_id, i.appointment_id, a.patient_id,
      COALESCE(p.full_name, '') as patient_name, COALESCE(p.mobile, '') as patient_mobile,
      i.total, i.discount, i.final_total, ${remainingExpr} as remaining_balance,
      COALESCE(i.payment_status, 'unpaid') as payment_status,
      a.appointment_date, a.status as appointment_status,
      COALESCE(d.name, '') as doctor_name, COALESCE(sp.name, '') as specialty_name
    FROM invoices i
    JOIN appointments a ON a.id = i.appointment_id
    LEFT JOIN patients p ON p.id = a.patient_id
    LEFT JOIN doctors d ON d.id = a.doctor_id
    LEFT JOIN specialties sp ON sp.id = a.specialty_id
  `
  const params: (string | number)[] = []
  const conditions: string[] = []
  if (filters?.payment_status) {
    conditions.push('COALESCE(i.payment_status, \'unpaid\') = ?')
    params.push(filters.payment_status)
  }
  if (filters?.appointment_status) {
    conditions.push('a.status = ?')
    params.push(filters.appointment_status)
  }
  if (filters?.fromDate) {
    conditions.push('DATE(a.appointment_date) >= ?')
    params.push(filters.fromDate)
  }
  if (filters?.toDate) {
    conditions.push('DATE(a.appointment_date) <= ?')
    params.push(filters.toDate)
  }
  if (filters?.doctorId != null) {
    conditions.push('a.doctor_id = ?')
    params.push(filters.doctorId)
  }
  if (conditions.length) sql += ' WHERE ' + conditions.join(' AND ')
  sql += ' ORDER BY a.appointment_date DESC'
  return db.prepare(sql).all(...params) as InvoiceListRow[]
}

export function getInvoiceById(invoiceId: number): InvoiceDetailPayload | null {
  const db = getDB()
  const row = db.prepare('SELECT appointment_id FROM invoices WHERE id = ?').get(invoiceId) as { appointment_id: number } | undefined
  if (!row) return null
  const payload = getInvoiceByAppointmentId(row.appointment_id)
  if (payload && payload.invoice.invoice_id !== invoiceId) {
    payload.invoice.invoice_id = invoiceId
  }
  return payload
}

export function getInvoicesByPatientId(patientId: number): InvoiceListRow[] {
  const db = getDB()
  const hasRemaining = hasColumn('invoices', 'remaining_balance')
  const hasDirection = hasColumn('payments', 'payment_direction')
  const netPaidFallback = hasDirection
    ? `(COALESCE((SELECT SUM(paid_amount) FROM payments p WHERE p.invoice_id = i.id AND COALESCE(p.payment_direction,'in')='in'), 0) - COALESCE((SELECT SUM(paid_amount) FROM payments p WHERE p.invoice_id = i.id AND p.payment_direction='out'), 0))`
    : 'COALESCE((SELECT SUM(paid_amount) FROM payments WHERE invoice_id = i.id), 0)'
  const remainingExpr = hasRemaining
    ? `COALESCE(i.remaining_balance, i.final_total - ${netPaidFallback})`
    : `i.final_total - ${netPaidFallback}`
  const sql = `
    SELECT i.id as invoice_id, i.appointment_id, a.patient_id,
      COALESCE(p.full_name, '') as patient_name, COALESCE(p.mobile, '') as patient_mobile,
      i.total, i.discount, i.final_total, ${remainingExpr} as remaining_balance,
      COALESCE(i.payment_status, 'unpaid') as payment_status,
      a.appointment_date, a.status as appointment_status,
      COALESCE(d.name, '') as doctor_name, COALESCE(sp.name, '') as specialty_name
    FROM invoices i
    JOIN appointments a ON a.id = i.appointment_id
    LEFT JOIN patients p ON p.id = a.patient_id
    LEFT JOIN doctors d ON d.id = a.doctor_id
    LEFT JOIN specialties sp ON sp.id = a.specialty_id
    WHERE a.patient_id = ?
    ORDER BY a.appointment_date DESC
  `
  return db.prepare(sql).all(patientId) as InvoiceListRow[]
}

export interface PatientLedgerEntry {
  date: string
  type: 'invoice_created' | 'payment' | 'refund' | 'cancellation_adjustment'
  invoice_id: number
  description: string
  amount: number
  running_balance: number
  payment_status?: string
}

/** Chronological ledger for patient: invoice creation, payments, refunds, cancellation. Running balance = outstanding (positive) or credit (negative). */
export function getPatientLedger(patientId: number): PatientLedgerEntry[] {
  const db = getDB()
  const invoices = getInvoicesByPatientId(patientId)
  const entries: PatientLedgerEntry[] = []
  const hasDirection = hasColumn('payments', 'payment_direction')

  for (const inv of invoices) {
    const apptDate = inv.appointment_date ?? ''
    const isCancelled = inv.appointment_status === 'cancelled'
    entries.push({
      date: apptDate,
      type: 'invoice_created',
      invoice_id: inv.invoice_id,
      description: isCancelled ? `Invoice #${inv.invoice_id} (cancelled)` : `Invoice #${inv.invoice_id} created`,
      amount: isCancelled ? 0 : inv.final_total,
      running_balance: 0,
      payment_status: inv.payment_status,
    })
    const payments = db.prepare(`
      SELECT paid_amount, COALESCE(payment_direction, 'in') as payment_direction, payment_category, created_at
      FROM payments WHERE invoice_id = ? ORDER BY created_at
    `).all(inv.invoice_id) as { paid_amount: number; payment_direction: string; payment_category: string; created_at: string }[]
    for (const p of payments) {
      const isOut = hasDirection && p.payment_direction === 'out'
      const type = isOut ? (p.payment_category === 'refund' ? 'refund' : 'cancellation_adjustment') : 'payment'
      const amount = isOut ? p.paid_amount : -p.paid_amount
      entries.push({
        date: p.created_at,
        type,
        invoice_id: inv.invoice_id,
        description: isOut ? `Refund #${inv.invoice_id}` : `Payment #${inv.invoice_id}`,
        amount,
        running_balance: 0,
      })
    }
  }

  entries.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime())
  let running = 0
  for (const e of entries) {
    if (e.type === 'invoice_created') running += e.amount
    else running += e.amount
    e.running_balance = running
  }
  return entries
}

/** Read-only: total balance for patient (sum of remaining_balance across their invoices). Positive = debt, negative = credit. */
export function getPatientBalance(patientId: number): number {
  const db = getDB()
  if (!hasColumn('invoices', 'remaining_balance')) return 0
  const row = db.prepare(`
    SELECT COALESCE(SUM(i.remaining_balance), 0) AS s
    FROM invoices i
    JOIN appointments a ON a.id = i.appointment_id
    WHERE a.patient_id = ?
  `).get(patientId) as { s: number } | undefined
  return Number(row?.s ?? 0)
}

/** Payment status after recalculation. Supports overpaid and negative remaining_balance for ERP-grade ledger. */
export type InvoicePaymentStatus = 'unpaid' | 'partial' | 'paid' | 'overpaid'

/** Reusable: recalc remaining_balance and payment_status from payments (direction-aware). No clamps; supports overpaid. */
export function recalculateInvoiceBalance(invoiceId: number): void {
  try {
    const db = getDB()
    const inv = db.prepare('SELECT id, final_total, payment_status FROM invoices WHERE id = ?').get(invoiceId) as { id: number; final_total: number; payment_status?: string } | undefined
    if (!inv) return
    let totalIn: number
    let totalOut: number
    if (hasColumn('payments', 'payment_direction')) {
      const inRow = db.prepare("SELECT COALESCE(SUM(paid_amount), 0) as s FROM payments WHERE invoice_id = ? AND COALESCE(payment_direction, 'in') = 'in'").get(invoiceId) as { s: number } | undefined
      const outRow = db.prepare("SELECT COALESCE(SUM(paid_amount), 0) as s FROM payments WHERE invoice_id = ? AND payment_direction = 'out'").get(invoiceId) as { s: number } | undefined
      totalIn = inRow?.s ?? 0
      totalOut = outRow?.s ?? 0
    } else {
      const row = db.prepare('SELECT COALESCE(SUM(paid_amount), 0) as paid FROM payments WHERE invoice_id = ?').get(invoiceId) as { paid: number } | undefined
      totalIn = row?.paid ?? 0
      totalOut = 0
    }
    const netPaid = totalIn - totalOut
    const remaining_balance = inv.final_total - netPaid
    const eps = 1e-6
    let status: InvoicePaymentStatus
    if (inv.final_total === 0 && netPaid > 0) status = 'overpaid'
    else if (netPaid <= 0 && inv.final_total > 0) status = 'unpaid'
    else if (netPaid > 0 && netPaid < inv.final_total - eps) status = 'partial'
    else if (netPaid >= inv.final_total - eps && netPaid <= inv.final_total + eps) status = 'paid'
    else status = 'overpaid'
    if (hasColumn('invoices', 'remaining_balance')) {
      db.prepare('UPDATE invoices SET remaining_balance = ?, payment_status = ? WHERE id = ?').run(remaining_balance, status, invoiceId)
    } else {
      db.prepare('UPDATE invoices SET payment_status = ? WHERE id = ?').run(status, invoiceId)
    }
    if (inv.payment_status !== status) {
      writeAuditLog('invoice', invoiceId, 'payment_status_updated', JSON.stringify({ old_status: inv.payment_status ?? null }), JSON.stringify({ new_status: status, total_in: totalIn, total_out: totalOut, final_total: inv.final_total, remaining_balance }))
    }
  } catch (e) {
    console.error('Failed to recalculate invoice balance for invoice', invoiceId, e)
  }
}

/** Alias helper matching workflow spec naming. */
export function recalcInvoice(invoiceId: number): void {
  recalculateInvoiceBalance(invoiceId)
}

/** Net paid balance for an invoice (total_in - total_out). Used for refund validation. */
export function getInvoicePaidBalance(invoiceId: number): number {
  const db = getDB()
  if (hasColumn('payments', 'payment_direction')) {
    const inRow = db.prepare("SELECT COALESCE(SUM(paid_amount), 0) as s FROM payments WHERE invoice_id = ? AND COALESCE(payment_direction, 'in') = 'in'").get(invoiceId) as { s: number } | undefined
    const outRow = db.prepare("SELECT COALESCE(SUM(paid_amount), 0) as s FROM payments WHERE invoice_id = ? AND payment_direction = 'out'").get(invoiceId) as { s: number } | undefined
    return (inRow?.s ?? 0) - (outRow?.s ?? 0)
  }
  const row = db.prepare('SELECT COALESCE(SUM(paid_amount), 0) as paid FROM payments WHERE invoice_id = ?').get(invoiceId) as { paid: number } | undefined
  return row?.paid ?? 0
}

export interface SnapshotServiceInput {
  serviceId: number
  quantity?: number
}

/** Snapshot appointment_services rows with price and quantity, computing line_total per row. */
export function snapshotAppointmentServices(
  appointmentId: number,
  doctorId: number,
  services: SnapshotServiceInput[]
): { total: number } | { error: string } {
  try {
    if (!services.length) return { error: 'No services provided' }
    const db = getDB()
    const serviceIds = services.map((s) => s.serviceId)
    const placeholders = serviceIds.map(() => '?').join(',')
    const priceRows = db
      .prepare(`SELECT id, price FROM services WHERE id IN (${placeholders})`)
      .all(...serviceIds) as { id: number; price: number }[]
    if (priceRows.length !== serviceIds.length) {
      return { error: 'One or more invalid service IDs' }
    }
    const priceMap = new Map<number, number>(priceRows.map((r) => [r.id, r.price]))
    let doctorSharePct: number | null = null
    if (hasColumn('appointment_services', 'doctor_share_pct_snapshot') && hasColumn('doctors', 'profit_share_pct')) {
      const doc = db
        .prepare('SELECT profit_share_pct FROM doctors WHERE id = ?')
        .get(doctorId) as { profit_share_pct: number | null } | undefined
      doctorSharePct = doc?.profit_share_pct ?? null
    }
    const enriched = services.map((s) => {
      const price = priceMap.get(s.serviceId) ?? 0
      const quantity = s.quantity && s.quantity > 0 ? s.quantity : 1
      const lineTotal = price * quantity
      return { serviceId: s.serviceId, price, quantity, lineTotal }
    })
    let total = 0
    for (const row of enriched) total += row.lineTotal

    try {
      const stmt = db.prepare(
        'INSERT INTO appointment_services (appointment_id, service_id, price, quantity, line_total, doctor_id, doctor_share_pct_snapshot) VALUES (?, ?, ?, ?, ?, ?, ?)'
      )
      for (const s of enriched) {
        stmt.run(appointmentId, s.serviceId, s.price, s.quantity, s.lineTotal, doctorId, doctorSharePct)
      }
      return { total }
    } catch {
      try {
        const stmt = db.prepare(
          'INSERT INTO appointment_services (appointment_id, service_id, price, doctor_share_pct_snapshot) VALUES (?, ?, ?, ?)'
        )
        for (const s of enriched) {
          stmt.run(appointmentId, s.serviceId, s.price, doctorSharePct)
        }
        return { total }
      } catch {
        try {
          const stmt = db.prepare('INSERT INTO appointment_services (appointment_id, service_id, price) VALUES (?, ?, ?)')
          for (const s of enriched) {
            stmt.run(appointmentId, s.serviceId, s.price)
          }
          return { total }
        } catch {
          const stmt = db.prepare('INSERT INTO appointment_services (appointment_id, service_id) VALUES (?, ?)')
          for (const s of enriched) {
            stmt.run(appointmentId, s.serviceId)
          }
          return { total }
        }
      }
    }
  } catch (e) {
    console.error('snapshotAppointmentServices failed:', e)
    return { error: 'Failed to snapshot appointment services' }
  }
}


function getTotalPaidForAppointment(appointmentId: number): number {
  const db = getDB()
  const inv = db.prepare('SELECT id FROM invoices WHERE appointment_id = ?').get(appointmentId) as { id: number } | undefined
  if (!inv) return 0
  return getInvoicePaidBalance(inv.id)
}

export function updateAppointment(
  appointmentId: number,
  payload: { appointment_date?: string; specialty_id?: number; doctor_id?: number; service_ids?: number[]; discount?: number; notes?: string; admin_override?: boolean }
): { success: true } | { error: string } {
  try {
    const db = getDB()
    const inv = db.prepare('SELECT id, final_total FROM invoices WHERE appointment_id = ?').get(appointmentId) as { id: number; final_total: number } | undefined
    if (!inv) return { error: 'Appointment has no invoice' }
    if (hasColumn('payments', 'shift_id')) {
      const shiftIds = db.prepare('SELECT DISTINCT shift_id FROM payments WHERE invoice_id = ? AND shift_id IS NOT NULL').all(inv.id) as { shift_id: number }[]
      for (const { shift_id } of shiftIds) {
        const err = requireShiftEditable(shift_id, payload.admin_override)
        if (err) return err
      }
    }
    const totalPaid = getTotalPaidForAppointment(appointmentId)
    if (totalPaid >= inv.final_total) return { error: 'Cannot edit paid appointment' }
    if (payload.appointment_date != null) {
      db.prepare('UPDATE appointments SET appointment_date = ? WHERE id = ?').run(payload.appointment_date, appointmentId)
    }
    if (payload.specialty_id != null) db.prepare('UPDATE appointments SET specialty_id = ? WHERE id = ?').run(payload.specialty_id, appointmentId)
    if (payload.doctor_id != null) db.prepare('UPDATE appointments SET doctor_id = ? WHERE id = ?').run(payload.doctor_id, appointmentId)
    if (payload.notes !== undefined) db.prepare('UPDATE appointments SET notes = ? WHERE id = ?').run(payload.notes ?? null, appointmentId)
    try {
      if (hasColumn('appointments', 'updated_at')) {
        db.prepare("UPDATE appointments SET updated_at = datetime('now') WHERE id = ?").run(appointmentId)
      }
    } catch {
      /* ignore */
    }
    if (payload.service_ids != null && payload.service_ids.length > 0) {
      db.prepare('DELETE FROM appointment_services WHERE appointment_id = ?').run(appointmentId)
      const prices = db.prepare('SELECT id, price FROM services WHERE id IN (?' + ',?'.repeat(payload.service_ids.length - 1) + ')').all(...payload.service_ids) as { id: number; price: number }[]
      const doctorId = payload.doctor_id != null ? payload.doctor_id : (db.prepare('SELECT doctor_id FROM appointments WHERE id = ?').get(appointmentId) as { doctor_id: number }).doctor_id
      let doctorSharePct: number | null = null
      if (hasColumn('appointment_services', 'doctor_share_pct_snapshot') && hasColumn('doctors', 'profit_share_pct')) {
        const doc = db.prepare('SELECT profit_share_pct FROM doctors WHERE id = ?').get(doctorId) as { profit_share_pct: number | null } | undefined
        doctorSharePct = doc?.profit_share_pct ?? null
      }
      try {
        if (hasColumn('appointment_services', 'doctor_share_pct_snapshot')) {
          const ins = db.prepare('INSERT INTO appointment_services (appointment_id, service_id, price, doctor_share_pct_snapshot) VALUES (?, ?, ?, ?)')
          for (const p of prices) ins.run(appointmentId, p.id, p.price, doctorSharePct)
        } else {
          const ins = db.prepare('INSERT INTO appointment_services (appointment_id, service_id, price) VALUES (?, ?, ?)')
          for (const p of prices) ins.run(appointmentId, p.id, p.price)
        }
      } catch {
        const ins = db.prepare('INSERT INTO appointment_services (appointment_id, service_id) VALUES (?, ?)')
        for (const p of prices) ins.run(appointmentId, p.id)
      }
      const total = prices.reduce((s, p) => s + p.price, 0)
      const discount = payload.discount ?? 0
      if (discount < 0) return { error: 'Discount cannot be negative' }
      if (discount > total) return { error: 'Discount cannot exceed total' }
      const final_total = total - discount
      db.prepare('UPDATE invoices SET total = ?, discount = ?, final_total = ? WHERE appointment_id = ?').run(total, discount, final_total, appointmentId)
    } else if (payload.discount != null) {
      const invRow = db.prepare('SELECT total FROM invoices WHERE appointment_id = ?').get(appointmentId) as { total: number }
      if (payload.discount < 0) return { error: 'Discount cannot be negative' }
      if (payload.discount > invRow.total) return { error: 'Discount cannot exceed total' }
      const final_total = invRow.total - payload.discount
      db.prepare('UPDATE invoices SET discount = ?, final_total = ? WHERE appointment_id = ?').run(payload.discount, final_total, appointmentId)
    }
    return { success: true }
  } catch (e) {
    console.error(e)
    return { error: e instanceof Error ? e.message : 'Failed to update appointment' }
  }
}

export interface CancelAppointmentResult {
  success: true
  appointment_id: number
  patient_name: string
  appointment_date: string
  status: string
  outstanding_balance: number
  invoice_id: number | null
}

export function cancelAppointment(appointmentId: number): CancelAppointmentResult | { error: string } {
  try {
    const db = getDB()
    const row = db.prepare(`
      SELECT a.id, a.appointment_date, a.status, p.full_name as patient_name, i.id as invoice_id
      FROM appointments a
      LEFT JOIN patients p ON p.id = a.patient_id
      LEFT JOIN invoices i ON i.appointment_id = a.id
      WHERE a.id = ?
    `).get(appointmentId) as { id: number; appointment_date: string; status: string; patient_name: string; invoice_id: number | null } | undefined
    if (!row) return { error: 'Appointment not found' }
    db.prepare('UPDATE appointments SET status = ? WHERE id = ?').run('cancelled', appointmentId)
    writeAuditLog('appointment', appointmentId, 'appointment_cancelled', JSON.stringify({ previous_status: row.status }), JSON.stringify({ status: 'cancelled' }))
    if (row.invoice_id != null) {
      db.prepare('UPDATE invoices SET total = 0, final_total = 0, discount = 0 WHERE id = ?').run(row.invoice_id)
      recalculateInvoiceBalance(row.invoice_id)
      if (hasDoctorCommissionsTable()) calculateDoctorCommissionForInvoice(row.invoice_id)
      writeAuditLog('invoice', row.invoice_id, 'invoice_voided_due_to_cancellation', null, JSON.stringify({ appointment_id: appointmentId }))
    }
    const invRow = row.invoice_id != null
      ? db.prepare('SELECT remaining_balance FROM invoices WHERE id = ?').get(row.invoice_id) as { remaining_balance: number } | undefined
      : null
    const outstandingBalance = invRow != null ? Number(invRow.remaining_balance ?? 0) : 0
    return {
      success: true,
      appointment_id: appointmentId,
      patient_name: row.patient_name ?? '',
      appointment_date: row.appointment_date,
      status: 'cancelled',
      outstanding_balance: outstandingBalance,
      invoice_id: row.invoice_id,
    }
  } catch (e) {
    console.error(e)
    return { error: e instanceof Error ? e.message : 'Failed to cancel appointment' }
  }
}

function paymentMobileCol(): string {
  return hasColumn('payments', 'wallet_mobile')
    ? 'COALESCE(p.wallet_mobile, p.mobile_number) as payment_mobile'
    : 'p.mobile_number as payment_mobile'
}

export function getFinancialHealthSnapshot(fromDate: string, toDate: string): {
  total_incoming: number
  total_refunded: number
  net_revenue: number
  outstanding_balance: number
  cancelled_value: number
} {
  const db = getDB()
  const sign = hasColumn('payments', 'payment_direction')
    ? "SUM(CASE WHEN COALESCE(payment_direction, 'in') = 'in' THEN paid_amount ELSE 0 END)"
    : 'SUM(paid_amount)'
  const outSum = hasColumn('payments', 'payment_direction')
    ? "SUM(CASE WHEN payment_direction = 'out' THEN paid_amount ELSE 0 END)"
    : '0'
  const paymentTotals = db.prepare(`
    SELECT ${sign} as total_in, ${outSum} as total_out
    FROM payments p
    WHERE date(p.created_at) BETWEEN date(?) AND date(?)
  `).get(fromDate, toDate) as { total_in: number; total_out: number }
  const totalIn = Number(paymentTotals?.total_in ?? 0)
  const totalOut = Number(paymentTotals?.total_out ?? 0)
  const outstanding = db.prepare(`
    SELECT COALESCE(SUM(CASE WHEN COALESCE(i.remaining_balance, 0) > 0 THEN i.remaining_balance ELSE 0 END), 0) as s FROM invoices i
    JOIN appointments a ON a.id = i.appointment_id AND a.status != 'cancelled'
    WHERE date(a.appointment_date) BETWEEN date(?) AND date(?)
  `).get(fromDate, toDate) as { s: number } | undefined
  const cancelled = db.prepare(`
    SELECT COALESCE(SUM(i.final_total), 0) as s FROM invoices i
    JOIN appointments a ON a.id = i.appointment_id AND a.status = 'cancelled'
    WHERE date(a.appointment_date) BETWEEN date(?) AND date(?)
  `).get(fromDate, toDate) as { s: number } | undefined
  return {
    total_incoming: totalIn,
    total_refunded: totalOut,
    net_revenue: totalIn - totalOut,
    outstanding_balance: Number(outstanding?.s ?? 0),
    cancelled_value: Number(cancelled?.s ?? 0),
  }
}

export function getDailyCashReport(date: string): {
  totalCash: number
  totalInstaPay: number
  totalSmartWallet: number
  total_in: number
  total_out: number
  net: number
  byInvoice: { invoice_id: number; method: string; amount: number; payment_mobile: string | null; reference_number: string | null; payment_direction: string; payment_category: string; appointment_status?: string }[]
} {
  const db = getDB()
  const sign = hasColumn('payments', 'payment_direction')
    ? "CASE WHEN COALESCE(p.payment_direction, 'in') = 'in' THEN p.paid_amount ELSE -p.paid_amount END"
    : 'p.paid_amount'
  const dirCol = hasColumn('payments', 'payment_direction') ? 'COALESCE(p.payment_direction, \'in\') as payment_direction, COALESCE(p.payment_category, \'appointment_payment\') as payment_category,' : ''
  const mobileCol = paymentMobileCol()
  const rows = db.prepare(`
    SELECT p.invoice_id, p.method, (${sign}) as amount, ${mobileCol}, p.reference_number, ${dirCol} a.status as appointment_status
    FROM payments p
    JOIN invoices i ON i.id = p.invoice_id
    JOIN appointments a ON a.id = i.appointment_id
    WHERE date(p.created_at) = date(?)
  `).all(date) as { invoice_id: number; method: string; amount: number; payment_mobile: string | null; reference_number: string | null; payment_direction?: string; payment_category?: string; appointment_status?: string }[]
  let totalCash = 0, totalInstaPay = 0, totalSmartWallet = 0, totalIn = 0, totalOut = 0
  const byInvoice = rows.map((r) => {
    const amt = Number(r.amount)
    if (r.method === 'Cash') totalCash += amt
    else if (r.method === 'InstaPay') totalInstaPay += amt
    else if (r.method === 'Smart Wallet') totalSmartWallet += amt
    if (amt >= 0) totalIn += amt
    else totalOut += -amt
    return {
      invoice_id: r.invoice_id,
      method: r.method,
      amount: amt,
      payment_mobile: r.payment_mobile ?? null,
      reference_number: r.reference_number ?? null,
      payment_direction: r.payment_direction ?? 'in',
      payment_category: r.payment_category ?? 'appointment_payment',
      appointment_status: r.appointment_status,
    }
  })
  return { totalCash, totalInstaPay, totalSmartWallet, total_in: totalIn, total_out: totalOut, net: totalIn - totalOut, byInvoice }
}

export interface KpiSummaryResult {
  revenue_today: number
  outstanding_receivables: number
  top3_doctors: { doctor_name: string; total_revenue: number }[]
  wallet_total_credits: number
}

export function getKpiSummary(params?: { fromDate?: string; toDate?: string }): KpiSummaryResult {
  const today = new Date().toISOString().slice(0, 10)
  const from = params?.fromDate ?? today
  const to = params?.toDate ?? today
  const db = getDB()
  const daily = getDailyCashReport(today)
  const revenue_today = daily.net
  const outstandingRow = db.prepare(`
    SELECT COALESCE(SUM(remaining_balance), 0) as s FROM invoices WHERE COALESCE(remaining_balance, 0) > 0
  `).get() as { s: number } | undefined
  const outstanding_receivables = Number(outstandingRow?.s ?? 0)
  let top3_doctors: { doctor_name: string; total_revenue: number }[] = []
  if (hasInvoiceLineItemsTable()) {
    const docRows = getDoctorRevenueReport(from, to)
    top3_doctors = docRows.slice(0, 3).map((r) => ({ doctor_name: r.doctor_name, total_revenue: r.total_revenue ?? 0 }))
  }
  let wallet_total_credits = 0
  if (hasWalletTable()) {
    const rows = db.prepare(`
      SELECT patient_id, SUM(CASE WHEN direction='credit' THEN amount WHEN direction='debit' THEN -amount END) as balance
      FROM patient_wallet_transactions GROUP BY patient_id
    `).all() as { patient_id: number; balance: number }[]
    for (const r of rows) {
      if (Number(r.balance) > 0) wallet_total_credits += Number(r.balance)
    }
  }
  return { revenue_today, outstanding_receivables, top3_doctors, wallet_total_credits }
}

export interface AdminDashboardNumbers {
  revenue_today: number
  revenue_mtd: number
  outstanding_balance: number
  pending_doctor_commissions: number
  active_shifts: number
  appointment_completion_pct: number
}

export function getAdminDashboardNumbers(): AdminDashboardNumbers {
  const today = new Date().toISOString().slice(0, 10)
  const now = new Date()
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const monthStart = `${y}-${m}-01`
  const db = getDB()

  const daily = getDailyCashReport(today)
  const revenue_today = daily.net

  const mtdRow = db.prepare(`
    SELECT
      COALESCE(SUM(CASE WHEN payment_direction = 'in' THEN paid_amount ELSE 0 END), 0) -
      COALESCE(SUM(CASE WHEN payment_direction = 'out' THEN paid_amount ELSE 0 END), 0) AS net
    FROM payments
    WHERE date(created_at) >= date(?) AND date(created_at) <= date(?)
  `).get(monthStart, today) as { net: number } | undefined
  const revenue_mtd = Number(mtdRow?.net ?? 0)

  const outstandingRow = db.prepare(`
    SELECT COALESCE(SUM(remaining_balance), 0) AS s FROM invoices WHERE COALESCE(remaining_balance, 0) > 0
  `).get() as { s: number } | undefined
  const outstanding_balance = Number(outstandingRow?.s ?? 0)

  let pending_doctor_commissions = 0
  if (hasDoctorCommissionsTable()) {
    const rows = getDoctorOutstandingCommissionReport(monthStart, today)
    for (const r of rows) pending_doctor_commissions += Number(r.outstanding_commission ?? 0)
  }

  const currentShift = getCurrentOpenShift()
  const active_shifts = currentShift ? 1 : 0

  const apptRow = db.prepare(`
    SELECT
      COUNT(*) AS total,
      SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) AS completed
    FROM appointments
    WHERE date(appointment_date) >= date(?) AND date(appointment_date) <= date(?)
  `).get(monthStart, today) as { total: number; completed: number } | undefined
  const total = Number(apptRow?.total ?? 0)
  const completed = Number(apptRow?.completed ?? 0)
  const appointment_completion_pct = total > 0 ? (completed / total) * 100 : 0

  return {
    revenue_today,
    revenue_mtd,
    outstanding_balance,
    pending_doctor_commissions,
    active_shifts,
    appointment_completion_pct,
  }
}

export interface ReportFilters {
  fromDate?: string
  toDate?: string
  date?: string
  specialtyId?: number
  doctorId?: number
  paymentMethod?: string
}

export function getDoctorPayoutReport(fromDate: string, toDate: string, _filters?: ReportFilters): { id: number; name: string; total: number; cancelled_count: number; cancelled_value: number }[] {
  const db = getDB()
  const from = fromDate ?? new Date().toISOString().slice(0, 10)
  const to = toDate ?? from
  return db.prepare(`
    SELECT d.id, d.name,
      COALESCE(SUM(CASE WHEN a.status != 'cancelled' THEN i.final_total ELSE 0 END), 0) as total,
      COALESCE(SUM(CASE WHEN a.status = 'cancelled' THEN 1 ELSE 0 END), 0) as cancelled_count,
      COALESCE(SUM(CASE WHEN a.status = 'cancelled' THEN i.final_total ELSE 0 END), 0) as cancelled_value
    FROM doctors d
    LEFT JOIN appointments a ON a.doctor_id = d.id AND date(a.appointment_date) BETWEEN date(?) AND date(?)
    LEFT JOIN invoices i ON i.appointment_id = a.id
    GROUP BY d.id, d.name
    ORDER BY total DESC
  `).all(from, to) as { id: number; name: string; total: number; cancelled_count: number; cancelled_value: number }[]
}

export function getCashSafeSummaryReport(fromDate: string, toDate: string): { date: string; total_cash: number; total_instapay: number; total_smart_wallet: number; total: number; total_in: number; total_out: number; net: number }[] {
  const db = getDB()
  const from = fromDate ?? new Date().toISOString().slice(0, 10)
  const to = toDate ?? from
  const amtExpr = hasColumn('payments', 'payment_direction')
    ? "CASE WHEN COALESCE(p.payment_direction, 'in') = 'in' THEN p.paid_amount ELSE -p.paid_amount END"
    : 'p.paid_amount'
  const inExpr = hasColumn('payments', 'payment_direction')
    ? "SUM(CASE WHEN COALESCE(p.payment_direction, 'in') = 'in' THEN p.paid_amount ELSE 0 END)"
    : 'SUM(p.paid_amount)'
  const outExpr = hasColumn('payments', 'payment_direction')
    ? "SUM(CASE WHEN p.payment_direction = 'out' THEN p.paid_amount ELSE 0 END)"
    : '0'
  const rows = db.prepare(`
    SELECT date(p.created_at) as date,
      COALESCE(SUM(CASE WHEN p.method = 'Cash' THEN (${amtExpr}) ELSE 0 END), 0) as total_cash,
      COALESCE(SUM(CASE WHEN p.method = 'InstaPay' THEN (${amtExpr}) ELSE 0 END), 0) as total_instapay,
      COALESCE(SUM(CASE WHEN p.method = 'Smart Wallet' THEN (${amtExpr}) ELSE 0 END), 0) as total_smart_wallet,
      COALESCE(SUM(${amtExpr}), 0) as total,
      COALESCE(${inExpr}, 0) as total_in,
      COALESCE(${outExpr}, 0) as total_out
    FROM payments p
    WHERE date(p.created_at) BETWEEN date(?) AND date(?)
    GROUP BY date(p.created_at)
    ORDER BY date
  `).all(from, to) as { date: string; total_cash: number; total_instapay: number; total_smart_wallet: number; total: number; total_in: number; total_out: number }[]
  return rows.map((r) => ({ ...r, net: (r.total_in ?? 0) - (r.total_out ?? 0) }))
}

/** Safe Report grouped by shift_id (per Financial Operations spec). Cash-only drawer excluded from digital wallets. */
export function getCashSafeSummaryReportByShift(fromDate: string, toDate: string): { shift_id: number; opened_at: string; closed_at: string | null; opening_cash: number; total_cash_in: number; total_cash_out: number; cash_net: number; total_instapay: number; total_smart_wallet: number }[] {
  if (!hasShiftsTable()) return []
  const db = getDB()
  const from = fromDate ?? new Date().toISOString().slice(0, 10)
  const to = toDate ?? from
  const amtExpr = hasColumn('payments', 'payment_direction')
    ? "CASE WHEN COALESCE(p.payment_direction, 'in') = 'in' THEN p.paid_amount ELSE -p.paid_amount END"
    : 'p.paid_amount'
  const rows = db.prepare(`
    SELECT s.id as shift_id, s.opened_at, s.closed_at, s.opening_cash,
      COALESCE(SUM(CASE WHEN p.method = 'Cash' AND COALESCE(p.payment_direction, 'in') = 'in' THEN p.paid_amount ELSE 0 END), 0) as total_cash_in,
      COALESCE(SUM(CASE WHEN p.method = 'Cash' AND p.payment_direction = 'out' THEN p.paid_amount ELSE 0 END), 0) as total_cash_out,
      COALESCE(SUM(CASE WHEN p.method = 'InstaPay' THEN (${amtExpr}) ELSE 0 END), 0) as total_instapay,
      COALESCE(SUM(CASE WHEN p.method = 'Smart Wallet' THEN (${amtExpr}) ELSE 0 END), 0) as total_smart_wallet
    FROM shifts s
    LEFT JOIN payments p ON p.shift_id = s.id
    WHERE date(s.opened_at) BETWEEN date(?) AND date(?)
    GROUP BY s.id, s.opened_at, s.closed_at, s.opening_cash
    ORDER BY s.opened_at
  `).all(from, to) as { shift_id: number; opened_at: string; closed_at: string | null; opening_cash: number; total_cash_in: number; total_cash_out: number; total_instapay: number; total_smart_wallet: number }[]
  return rows.map((r) => ({
    ...r,
    cash_net: Number(r.opening_cash) + Number(r.total_cash_in) - Number(r.total_cash_out),
  }))
}

export function getServiceProfitabilityReport(fromDate: string, toDate: string, _filters?: ReportFilters): { id: number; name: string; price: number; appointment_count: number; total_revenue: number; cancelled_count: number }[] {
  const db = getDB()
  const from = fromDate ?? new Date().toISOString().slice(0, 10)
  const to = toDate ?? from
  return db.prepare(`
    SELECT s.id, s.name, s.price,
      COUNT(DISTINCT CASE WHEN a.status != 'cancelled' THEN a.id END) as appointment_count,
      COALESCE(SUM(CASE WHEN a.status != 'cancelled' THEN aps.price ELSE 0 END), 0) as total_revenue,
      COUNT(DISTINCT CASE WHEN a.status = 'cancelled' THEN a.id END) as cancelled_count
    FROM services s
    LEFT JOIN appointment_services aps ON aps.service_id = s.id
    LEFT JOIN appointments a ON a.id = aps.appointment_id AND date(a.appointment_date) BETWEEN date(?) AND date(?)
    GROUP BY s.id, s.name, s.price
    ORDER BY total_revenue DESC
  `).all(from, to) as { id: number; name: string; price: number; appointment_count: number; total_revenue: number; cancelled_count: number }[]
}

export function getSpecialtyPerformanceReport(fromDate: string, toDate: string, _filters?: ReportFilters): { id: number; name: string; appointment_count: number; total_revenue: number; cancelled_count: number; cancelled_value: number }[] {
  const db = getDB()
  const from = fromDate ?? new Date().toISOString().slice(0, 10)
  const to = toDate ?? from
  return db.prepare(`
    SELECT sp.id, sp.name,
      COUNT(DISTINCT CASE WHEN a.status != 'cancelled' THEN a.id END) as appointment_count,
      COALESCE(SUM(CASE WHEN a.status != 'cancelled' THEN i.final_total ELSE 0 END), 0) as total_revenue,
      COUNT(DISTINCT CASE WHEN a.status = 'cancelled' THEN a.id END) as cancelled_count,
      COALESCE(SUM(CASE WHEN a.status = 'cancelled' THEN i.final_total ELSE 0 END), 0) as cancelled_value
    FROM specialties sp
    LEFT JOIN appointments a ON a.specialty_id = sp.id AND date(a.appointment_date) BETWEEN date(?) AND date(?)
    LEFT JOIN invoices i ON i.appointment_id = a.id
    GROUP BY sp.id, sp.name
    ORDER BY total_revenue DESC
  `).all(from, to) as { id: number; name: string; appointment_count: number; total_revenue: number; cancelled_count: number; cancelled_value: number }[]
}

export function getNewVsReturningReport(fromDate: string, toDate: string): { patient_id: number; full_name: string; visit_count: number; type: string; cancelled_count: number }[] {
  const db = getDB()
  const from = fromDate ?? new Date().toISOString().slice(0, 10)
  const to = toDate ?? from
  const firstVisit = db.prepare(`
    SELECT patient_id, MIN(appointment_date) as first_date
    FROM appointments
    GROUP BY patient_id
  `).all() as { patient_id: number; first_date: string }[]
  const firstMap = new Map(firstVisit.map(r => [r.patient_id, r.first_date]))
  const rows = db.prepare(`
    SELECT a.patient_id, COALESCE(p.full_name, '') as full_name,
      COUNT(CASE WHEN a.status != 'cancelled' THEN 1 END) as visit_count,
      COUNT(CASE WHEN a.status = 'cancelled' THEN 1 END) as cancelled_count
    FROM appointments a
    JOIN patients p ON p.id = a.patient_id
    WHERE date(a.appointment_date) BETWEEN date(?) AND date(?)
    GROUP BY a.patient_id, p.full_name
    ORDER BY visit_count DESC
  `).all(from, to) as { patient_id: number; full_name: string; visit_count: number; cancelled_count: number }[]
  return rows.map(r => {
    const first = firstMap.get(r.patient_id)
    const type = first && dateInRange(first, from, to) ? 'New' : 'Returning'
    return { ...r, type }
  })
}

function dateInRange(d: string, from: string, to: string): boolean {
  return d >= from && d <= to
}

export function getPatientLTVReport(fromDate: string, toDate: string): { patient_id: number; full_name: string; visit_count: number; total_paid: number }[] {
  const db = getDB()
  const from = fromDate ?? new Date().toISOString().slice(0, 10)
  const to = toDate ?? from
  const netExpr = hasColumn('payments', 'payment_direction')
    ? "SUM(CASE WHEN COALESCE(pay.payment_direction, 'in') = 'in' THEN pay.paid_amount ELSE -pay.paid_amount END)"
    : 'SUM(pay.paid_amount)'
  return db.prepare(`
    SELECT a.patient_id, COALESCE(p.full_name, '') as full_name,
      COUNT(DISTINCT a.id) as visit_count,
      COALESCE(${netExpr}, 0) as total_paid
    FROM appointments a
    JOIN patients p ON p.id = a.patient_id
    LEFT JOIN invoices i ON i.appointment_id = a.id
    LEFT JOIN payments pay ON pay.invoice_id = i.id
    WHERE date(a.appointment_date) BETWEEN date(?) AND date(?)
    GROUP BY a.patient_id, p.full_name
    ORDER BY total_paid DESC
  `).all(from, to) as { patient_id: number; full_name: string; visit_count: number; total_paid: number }[]
}

/** Patient finance metrics: outstanding (positive), credit_balance (negative remaining), LTV, new vs returning in range. */
export function getPatientFinanceMetricsReport(fromDate: string, toDate: string): { patient_id: number; full_name: string; mobile: string; outstanding: number; credit_balance: number; total_paid_ltv: number; visit_count: number; type: string }[] {
  const db = getDB()
  const from = fromDate ?? new Date().toISOString().slice(0, 10)
  const to = toDate ?? from
  const remainingCol = hasColumn('invoices', 'remaining_balance') ? 'COALESCE(i.remaining_balance, i.final_total)' : 'i.final_total'
  const firstVisit = db.prepare('SELECT patient_id, MIN(appointment_date) as first_date FROM appointments GROUP BY patient_id').all() as { patient_id: number; first_date: string }[]
  const firstMap = new Map(firstVisit.map(r => [r.patient_id, r.first_date]))
  const rows = db.prepare(`
    SELECT a.patient_id, COALESCE(p.full_name, '') as full_name, COALESCE(p.mobile, '') as mobile,
      COALESCE(SUM(CASE WHEN (${remainingCol}) > 0 THEN (${remainingCol}) ELSE 0 END), 0) as outstanding,
      COALESCE(SUM(CASE WHEN (${remainingCol}) < 0 THEN -(${remainingCol}) ELSE 0 END), 0) as credit_balance
    FROM appointments a
    JOIN patients p ON p.id = a.patient_id
    JOIN invoices i ON i.appointment_id = a.id
    WHERE date(a.appointment_date) BETWEEN date(?) AND date(?)
    GROUP BY a.patient_id, p.full_name, p.mobile
  `).all(from, to) as { patient_id: number; full_name: string; mobile: string; outstanding: number; credit_balance: number }[]
  const ltvMap = new Map((getPatientLTVReport(from, to)).map(r => [r.patient_id, { total_paid: r.total_paid, visit_count: r.visit_count }]))
  return rows.map(r => {
    const ltv = ltvMap.get(r.patient_id)
    const first = firstMap.get(r.patient_id)
    const type = first && dateInRange(first, from, to) ? 'New' : 'Returning'
    return {
      patient_id: r.patient_id,
      full_name: r.full_name,
      mobile: r.mobile,
      outstanding: Number(r.outstanding),
      credit_balance: Number(r.credit_balance),
      total_paid_ltv: ltv ? Number(ltv.total_paid) : 0,
      visit_count: ltv?.visit_count ?? 0,
      type,
    }
  })
}

/** Cancellation analytics: cancelled count, cancelled revenue value, refund total, refund % of paid in range. */
export function getCancellationAnalyticsReport(fromDate: string, toDate: string): { cancelled_appointment_count: number; cancelled_revenue_value: number; refund_total: number; total_paid_in_range: number; refund_pct: number } {
  const db = getDB()
  const from = fromDate ?? new Date().toISOString().slice(0, 10)
  const to = toDate ?? from
  const cancelled = db.prepare(`
    SELECT COUNT(DISTINCT a.id) as cnt, COALESCE(SUM(i.final_total), 0) as val
    FROM appointments a
    JOIN invoices i ON i.appointment_id = a.id
    WHERE a.status = 'cancelled' AND date(a.appointment_date) BETWEEN date(?) AND date(?)
  `).get(from, to) as { cnt: number; val: number }
  const refundTotal = hasColumn('payments', 'payment_direction')
    ? (db.prepare(`SELECT COALESCE(SUM(paid_amount), 0) as s FROM payments WHERE payment_direction = 'out' AND date(created_at) BETWEEN date(?) AND date(?)`).get(from, to) as { s: number })?.s ?? 0
    : 0
  const totalPaid = hasColumn('payments', 'payment_direction')
    ? (db.prepare(`SELECT COALESCE(SUM(CASE WHEN COALESCE(payment_direction,'in')='in' THEN paid_amount ELSE 0 END), 0) as s FROM payments WHERE date(created_at) BETWEEN date(?) AND date(?)`).get(from, to) as { s: number })?.s ?? 0
    : (db.prepare(`SELECT COALESCE(SUM(paid_amount), 0) as s FROM payments WHERE date(created_at) BETWEEN date(?) AND date(?)`).get(from, to) as { s: number })?.s ?? 0
  const refundPct = totalPaid > 0 ? (Number(refundTotal) / totalPaid) * 100 : 0
  return {
    cancelled_appointment_count: Number(cancelled?.cnt ?? 0),
    cancelled_revenue_value: Number(cancelled?.val ?? 0),
    refund_total: Number(refundTotal),
    total_paid_in_range: Number(totalPaid),
    refund_pct: Math.round(refundPct * 100) / 100,
  }
}

export function getLeadSourceReport(fromDate: string, toDate: string): { lead_source: string; patient_count: number; appointment_count: number; total_revenue: number; cancelled_count: number; cancelled_value: number }[] {
  const db = getDB()
  const from = fromDate ?? new Date().toISOString().slice(0, 10)
  const to = toDate ?? from
  return db.prepare(`
    SELECT COALESCE(NULLIF(TRIM(p.lead_source), ''), 'Not set') as lead_source,
      COUNT(DISTINCT p.id) as patient_count,
      COUNT(DISTINCT CASE WHEN a.status != 'cancelled' THEN a.id END) as appointment_count,
      COALESCE(SUM(CASE WHEN a.status != 'cancelled' THEN i.final_total ELSE 0 END), 0) as total_revenue,
      COUNT(DISTINCT CASE WHEN a.status = 'cancelled' THEN a.id END) as cancelled_count,
      COALESCE(SUM(CASE WHEN a.status = 'cancelled' THEN i.final_total ELSE 0 END), 0) as cancelled_value
    FROM patients p
    LEFT JOIN appointments a ON a.patient_id = p.id AND date(a.appointment_date) BETWEEN date(?) AND date(?)
    LEFT JOIN invoices i ON i.appointment_id = a.id
    GROUP BY COALESCE(NULLIF(TRIM(p.lead_source), ''), 'Not set')
    ORDER BY total_revenue DESC
  `).all(from, to) as { lead_source: string; patient_count: number; appointment_count: number; total_revenue: number; cancelled_count: number; cancelled_value: number }[]
}

// --- Doctor commission settlements & payroll layer (does not affect core invoice/payment math) ---

export interface DoctorSettlementSummary {
  settlement_id: number
  doctor_id: number
  doctor_name: string
  period_start: string
  period_end: string
  total_commission: number
  adjustment_amount: number
  net_paid: number
  status: string
  finalized_at: string | null
  paid_at: string | null
  created_at: string
}

export interface DoctorOutstandingCommissionRow {
  doctor_id: number
  doctor_name: string
  total_earned: number
  total_settled: number
  pending_adjustments: number
  outstanding_commission: number
}

function createCommissionAdjustmentsForRefund(invoiceId: number, refundAmount: number): void {
  if (!hasDoctorSettlementsTable() || !hasDoctorCommissionsTable() || !hasCommissionAdjustmentsTable()) return
  const db = getDB()
  const inv = db.prepare('SELECT final_total FROM invoices WHERE id = ?').get(invoiceId) as { final_total: number } | undefined
  if (!inv) return
  const finalTotal = Number(inv.final_total ?? 0)
  const amount = Number(refundAmount)
  if (!Number.isFinite(finalTotal) || finalTotal <= 0) return
  if (!Number.isFinite(amount) || amount <= 0) return
  const ratioRaw = amount / finalTotal
  const ratio = Math.max(0, Math.min(1, ratioRaw))
  if (ratio <= 0) return

  const commissionRows = db.prepare(`
    SELECT dc.id as commission_id, dc.doctor_id, dc.line_item_id, dc.commission_amount
    FROM doctor_commissions dc
    JOIN doctor_settlement_items si ON si.commission_id = dc.id
    WHERE dc.invoice_id = ?
  `).all(invoiceId) as { commission_id: number; doctor_id: number; line_item_id: number; commission_amount: number }[]
  if (commissionRows.length === 0) return

  const dateRow = db
    .prepare(
      `SELECT a.appointment_date as ad, i.created_at as ic
       FROM invoices i
       JOIN appointments a ON a.id = i.appointment_id
       WHERE i.id = ?`
    )
    .get(invoiceId) as { ad: string | null; ic: string | null } | undefined
  const rawDate = dateRow?.ad?.trim() || dateRow?.ic?.trim() || new Date().toISOString()
  const created_at = /\d{4}-\d{2}-\d{2}T/.test(rawDate)
    ? rawDate
    : rawDate.replace(' ', 'T')
  const reason = `Refund ${amount} on invoice ${invoiceId} (ratio ${(ratio * 100).toFixed(2)}%)`
  const stmt = db.prepare(`
    INSERT INTO commission_adjustments (doctor_id, invoice_id, line_item_id, adjustment_amount, reason, created_at, linked_settlement_id)
    VALUES (?, ?, ?, ?, ?, ?, NULL)
  `)

  for (const r of commissionRows) {
    const base = Number(r.commission_amount ?? 0)
    if (!Number.isFinite(base) || base === 0) continue
    const adj = -base * ratio
    if (!Number.isFinite(adj) || adj === 0) continue
    stmt.run(r.doctor_id, invoiceId, r.line_item_id, adj, reason, created_at)
  }
}

export function generateDoctorSettlement(
  doctorId: number,
  periodStart: string,
  periodEnd: string
): { success: true; settlementId: number; total_commission: number; adjustment_amount: number; net_paid: number; item_count: number } | { success: false; error: string } {
  if (!hasDoctorSettlementsTable() || !hasDoctorCommissionsTable()) {
    return { success: false, error: 'Doctor settlements not available' }
  }
  if (!doctorId || !periodStart || !periodEnd) {
    return { success: false, error: 'doctorId, periodStart, and periodEnd are required' }
  }
  const db = getDB()
  const doctor = db.prepare('SELECT id, name FROM doctors WHERE id = ?').get(doctorId) as { id: number; name: string } | undefined
  if (!doctor) return { success: false, error: 'Doctor not found' }

  const commissions = db.prepare(`
    SELECT dc.id, dc.invoice_id, dc.line_item_id, dc.commission_amount
    FROM doctor_commissions dc
    LEFT JOIN invoices i ON i.id = dc.invoice_id
    LEFT JOIN appointments a ON a.id = i.appointment_id
    WHERE dc.doctor_id = ?
      AND dc.commission_amount > 0
      AND (
        date(a.appointment_date) BETWEEN date(?) AND date(?)
        OR date(COALESCE(dc.created_at, i.created_at)) BETWEEN date(?) AND date(?)
      )
      AND NOT EXISTS (
        SELECT 1 FROM doctor_settlement_items si WHERE si.commission_id = dc.id
      )
  `).all(doctorId, periodStart, periodEnd, periodStart, periodEnd) as { id: number; invoice_id: number; line_item_id: number; commission_amount: number }[]

  if (commissions.length === 0) {
    // Debug trace: if there are paid invoices or commission rows but no unsettled
    // commissions in this period, log a snapshot to help diagnose why the UI
    // might show zero settlements.
    try {
      const invoiceRows = db.prepare(`
        SELECT i.id as invoice_id, i.payment_status, i.created_at, a.appointment_date
        FROM invoices i
        JOIN appointments a ON a.id = i.appointment_id
        WHERE a.doctor_id = ?
          AND a.status != 'cancelled'
          AND (
            date(a.appointment_date) BETWEEN date(?) AND date(?)
            OR date(i.created_at) BETWEEN date(?) AND date(?)
          )
        ORDER BY i.created_at DESC
        LIMIT 20
      `).all(doctorId, periodStart, periodEnd, periodStart, periodEnd) as {
        invoice_id: number
        payment_status: string
        created_at: string
        appointment_date: string
      }[]

      const commissionSample = db.prepare(`
        SELECT dc.id, dc.invoice_id, dc.line_item_id, dc.commission_amount, dc.created_at,
               i.created_at as invoice_created_at,
               a.appointment_date
        FROM doctor_commissions dc
        LEFT JOIN invoices i ON i.id = dc.invoice_id
        LEFT JOIN appointments a ON a.id = i.appointment_id
        WHERE dc.doctor_id = ?
        ORDER BY dc.created_at DESC
        LIMIT 20
      `).all(doctorId) as {
        id: number
        invoice_id: number
        line_item_id: number
        commission_amount: number
        created_at: string
        invoice_created_at: string | null
        appointment_date: string | null
      }[]

      if (invoiceRows.length > 0 || commissionSample.length > 0) {
        // Non-breaking debug output only.
        // eslint-disable-next-line no-console
        console.warn('[doctor_settlement][debug] No unsettled commissions found for period', {
          doctorId,
          periodStart,
          periodEnd,
          invoiceCount: invoiceRows.length,
          commissionCount: commissionSample.length,
          invoices_sample: invoiceRows,
          commissions_sample: commissionSample,
        })
      }
    } catch (e) {
      // eslint-disable-next-line no-console
      console.error('[doctor_settlement][debug] Failed to log debug snapshot', e)
    }
    return { success: false, error: 'No unsettled commissions in this period' }
  }

  let adjustments: { id: number; adjustment_amount: number }[] = []
  if (hasCommissionAdjustmentsTable()) {
    adjustments = db.prepare(`
      SELECT id, adjustment_amount
      FROM commission_adjustments
      WHERE doctor_id = ?
        AND linked_settlement_id IS NULL
        AND date(created_at) BETWEEN date(?) AND date(?)
    `).all(doctorId, periodStart, periodEnd) as { id: number; adjustment_amount: number }[]
  }

  const nowIso = new Date().toISOString()
  const txResult = db.transaction(() => {
    const totalCommission = commissions.reduce((s, c) => s + Number(c.commission_amount ?? 0), 0)
    const adjustmentAmount = adjustments.reduce((s, a) => s + Number(a.adjustment_amount ?? 0), 0)
    const netPaid = totalCommission + adjustmentAmount
    const info = db.prepare(`
      INSERT INTO doctor_settlements (doctor_id, period_start, period_end, total_commission, adjustment_amount, net_paid, status, created_at)
      VALUES (?, ?, ?, ?, ?, ?, 'draft', ?)
    `).run(doctorId, periodStart, periodEnd, totalCommission, adjustmentAmount, netPaid, nowIso)
    const settlementId = Number(info.lastInsertRowid)

    const itemStmt = db.prepare(`
      INSERT INTO doctor_settlement_items (settlement_id, commission_id, invoice_id, line_item_id, commission_amount_snapshot, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `)
    for (const c of commissions) {
      itemStmt.run(settlementId, c.id, c.invoice_id, c.line_item_id, Number(c.commission_amount ?? 0), nowIso)
    }
    if (adjustments.length && hasCommissionAdjustmentsTable()) {
      const upd = db.prepare('UPDATE commission_adjustments SET linked_settlement_id = ? WHERE id = ?')
      for (const a of adjustments) {
        upd.run(settlementId, a.id)
      }
    }
    return { settlementId, totalCommission, adjustmentAmount, netPaid, itemCount: commissions.length }
  })()

  try {
    writeAuditLog(
      'doctor_settlement',
      txResult.settlementId,
      'create',
      null,
      JSON.stringify({
        doctor_id: doctorId,
        period_start: periodStart,
        period_end: periodEnd,
        total_commission: txResult.totalCommission,
        adjustment_amount: txResult.adjustmentAmount,
        net_paid: txResult.netPaid,
      })
    )
  } catch {
    /* audit failures must not break payroll */
  }

  return {
    success: true,
    settlementId: txResult.settlementId,
    total_commission: txResult.totalCommission,
    adjustment_amount: txResult.adjustmentAmount,
    net_paid: txResult.netPaid,
    item_count: txResult.itemCount,
  }
}

export function finalizeDoctorSettlement(settlementId: number): { success: true } | { error: string } {
  if (!hasDoctorSettlementsTable()) return { error: 'Doctor settlements not available' }
  const db = getDB()
  const row = db.prepare('SELECT id, doctor_id, status FROM doctor_settlements WHERE id = ?').get(settlementId) as {
    id: number
    doctor_id: number
    status: string
  } | undefined
  if (!row) return { error: 'Settlement not found' }
  if (row.status !== 'draft') return { error: 'Only draft settlements can be finalized' }

  const itemAgg = db.prepare(`
    SELECT COALESCE(SUM(commission_amount_snapshot), 0) as total_commission
    FROM doctor_settlement_items
    WHERE settlement_id = ?
  `).get(settlementId) as { total_commission: number } | undefined
  const totalCommission = Number(itemAgg?.total_commission ?? 0)

  let adjSum = 0
  if (hasCommissionAdjustmentsTable()) {
    const adjRow = db.prepare(`
      SELECT COALESCE(SUM(adjustment_amount), 0) as s
      FROM commission_adjustments
      WHERE linked_settlement_id = ?
    `).get(settlementId) as { s: number } | undefined
    adjSum = Number(adjRow?.s ?? 0)
  }
  const netPaid = totalCommission + adjSum
  const finalizedAt = new Date().toISOString()

  db.prepare(`
    UPDATE doctor_settlements
    SET total_commission = ?, adjustment_amount = ?, net_paid = ?, status = 'finalized', finalized_at = ?
    WHERE id = ?
  `).run(totalCommission, adjSum, netPaid, finalizedAt, settlementId)

  try {
    writeAuditLog(
      'doctor_settlement',
      settlementId,
      'finalize',
      null,
      JSON.stringify({ total_commission: totalCommission, adjustment_amount: adjSum, net_paid: netPaid })
    )
  } catch {
    /* ignore audit failures */
  }

  return { success: true }
}

export function payDoctorSettlement(settlementId: number, paymentMethod: string): { success: true; payoutId: number } | { error: string } {
  if (!hasDoctorSettlementsTable() || !hasDoctorPayoutsTable()) return { error: 'Doctor payouts not available' }
  const db = getDB()
  const row = db.prepare('SELECT id, doctor_id, net_paid, status FROM doctor_settlements WHERE id = ?').get(settlementId) as {
    id: number
    doctor_id: number
    net_paid: number
    status: string
  } | undefined
  if (!row) return { error: 'Settlement not found' }
  if (row.status === 'paid') return { error: 'Settlement already paid' }
  if (row.status !== 'finalized') return { error: 'Only finalized settlements can be paid' }

  const amount = Number(row.net_paid ?? 0)
  if (!Number.isFinite(amount) || amount < 0) return { error: 'Invalid settlement amount' }

  const method = (paymentMethod || 'Cash').trim()
  const created_at = new Date().toISOString()
  const info = db.prepare(`
    INSERT INTO doctor_payouts (settlement_id, doctor_id, amount, method, payment_direction, payment_category, created_at)
    VALUES (?, ?, ?, ?, 'out', 'doctor_payout', ?)
  `).run(settlementId, row.doctor_id, amount, method, created_at)
  const payoutId = Number(info.lastInsertRowid)

  db.prepare('UPDATE doctor_settlements SET status = ?, paid_at = ? WHERE id = ?').run('paid', created_at, settlementId)

  try {
    writeAuditLog(
      'doctor_settlement',
      settlementId,
      'paid',
      null,
      JSON.stringify({ amount, method, payout_id: payoutId })
    )
  } catch {
    /* ignore audit failures */
  }

  return { success: true, payoutId }
}

export function getDoctorSettlementHistoryReport(fromDate: string, toDate: string): DoctorSettlementSummary[] {
  if (!hasDoctorSettlementsTable()) return []
  const db = getDB()
  const from = fromDate ?? new Date().toISOString().slice(0, 10)
  const to = toDate ?? from
  return db.prepare(`
    SELECT
      s.id as settlement_id,
      s.doctor_id,
      COALESCE(d.name, '') as doctor_name,
      s.period_start,
      s.period_end,
      COALESCE(s.total_commission, 0) as total_commission,
      COALESCE(s.adjustment_amount, 0) as adjustment_amount,
      COALESCE(s.net_paid, 0) as net_paid,
      COALESCE(s.status, 'draft') as status,
      s.finalized_at,
      s.paid_at,
      s.created_at
    FROM doctor_settlements s
    LEFT JOIN doctors d ON d.id = s.doctor_id
    WHERE date(s.period_start) BETWEEN date(?) AND date(?)
       OR date(s.created_at) BETWEEN date(?) AND date(?)
    ORDER BY s.created_at DESC, s.id DESC
  `).all(from, to, from, to) as DoctorSettlementSummary[]
}

export function getDoctorOutstandingCommissionReport(_fromDate: string, _toDate: string): DoctorOutstandingCommissionRow[] {
  if (!hasDoctorCommissionsTable()) return []
  const db = getDB()

  /** Same aggregates as `getDoctorFinancialSummary` (lifetime / open adjustments), so report rows match per-doctor summary. */
  const earnedRows = db.prepare(`
    SELECT dc.doctor_id, COALESCE(d.name, '') as doctor_name,
      COALESCE(SUM(dc.commission_amount), 0) as total_earned
    FROM doctor_commissions dc
    JOIN invoices i ON i.id = dc.invoice_id
    JOIN appointments a ON a.id = i.appointment_id AND a.status != 'cancelled'
    LEFT JOIN doctors d ON d.id = dc.doctor_id
    GROUP BY dc.doctor_id, d.name
  `).all() as { doctor_id: number | null; doctor_name: string; total_earned: number }[]

  const settledRows = hasDoctorSettlementsTable()
    ? (db.prepare(`
        SELECT doctor_id, COALESCE(SUM(net_paid), 0) as total_settled
        FROM doctor_settlements
        WHERE status IN ('finalized', 'paid')
        GROUP BY doctor_id
      `).all() as { doctor_id: number; total_settled: number }[])
    : []

  const pendingAdjRows = hasCommissionAdjustmentsTable()
    ? (db.prepare(`
        SELECT doctor_id, COALESCE(SUM(adjustment_amount), 0) as pending_adjustments
        FROM commission_adjustments
        WHERE linked_settlement_id IS NULL
        GROUP BY doctor_id
      `).all() as { doctor_id: number; pending_adjustments: number }[])
    : []

  const byDoctor = new Map<number, DoctorOutstandingCommissionRow>()

  for (const r of earnedRows) {
    const did = r.doctor_id ?? 0
    byDoctor.set(did, {
      doctor_id: did,
      doctor_name: r.doctor_name,
      total_earned: Number(r.total_earned ?? 0),
      total_settled: 0,
      pending_adjustments: 0,
      outstanding_commission: 0,
    })
  }

  for (const r of settledRows) {
    const did = r.doctor_id
    const existing = byDoctor.get(did) ?? {
      doctor_id: did,
      doctor_name: '',
      total_earned: 0,
      total_settled: 0,
      pending_adjustments: 0,
      outstanding_commission: 0,
    }
    existing.total_settled = Number(r.total_settled ?? 0)
    byDoctor.set(did, existing)
  }

  for (const r of pendingAdjRows) {
    const did = r.doctor_id
    const existing = byDoctor.get(did) ?? {
      doctor_id: did,
      doctor_name: '',
      total_earned: 0,
      total_settled: 0,
      pending_adjustments: 0,
      outstanding_commission: 0,
    }
    existing.pending_adjustments = Number(r.pending_adjustments ?? 0)
    byDoctor.set(did, existing)
  }

  for (const row of byDoctor.values()) {
    row.outstanding_commission = row.total_earned + row.pending_adjustments - row.total_settled
  }

  return Array.from(byDoctor.values()).sort((a, b) => b.outstanding_commission - a.outstanding_commission)
}

export function getCommissionAdjustmentsReport(fromDate: string, toDate: string): {
  id: number
  doctor_id: number
  doctor_name: string
  invoice_id: number
  line_item_id: number
  service_name: string
  adjustment_amount: number
  reason: string | null
  created_at: string
  linked_settlement_id: number | null
  settlement_status: string | null
}[] {
  if (!hasCommissionAdjustmentsTable()) return []
  const db = getDB()
  const from = fromDate ?? new Date().toISOString().slice(0, 10)
  const to = toDate ?? from
  return db.prepare(`
    SELECT
      ca.id,
      ca.doctor_id,
      COALESCE(d.name, '') as doctor_name,
      ca.invoice_id,
      ca.line_item_id,
      COALESCE(li.service_name_snapshot, '') as service_name,
      ca.adjustment_amount,
      ca.reason,
      ca.created_at,
      ca.linked_settlement_id,
      s.status as settlement_status
    FROM commission_adjustments ca
    LEFT JOIN doctors d ON d.id = ca.doctor_id
    LEFT JOIN doctor_settlements s ON s.id = ca.linked_settlement_id
    LEFT JOIN invoice_line_items li ON li.id = ca.line_item_id
    WHERE date(ca.created_at) BETWEEN date(?) AND date(?)
    ORDER BY ca.created_at DESC, ca.id DESC
  `).all(from, to) as {
    id: number
    doctor_id: number
    doctor_name: string
    invoice_id: number
    line_item_id: number
    service_name: string
    adjustment_amount: number
    reason: string | null
    created_at: string
    linked_settlement_id: number | null
    settlement_status: string | null
  }[]
}

export function getDoctorFinancialSummary(doctorId: number): {
  doctor_id: number
  total_earned: number
  total_settled: number
  outstanding_commission: number
  adjustment_balance: number
} | { error: string } {
  if (!hasDoctorCommissionsTable()) {
    return { error: 'Doctor commissions not available' }
  }
  const db = getDB()
  const doc = db.prepare('SELECT id FROM doctors WHERE id = ?').get(doctorId) as { id: number } | undefined
  if (!doc) return { error: 'Doctor not found' }

  const earnedRow = db.prepare(`
    SELECT COALESCE(SUM(dc.commission_amount), 0) as s
    FROM doctor_commissions dc
    JOIN invoices i ON i.id = dc.invoice_id
    JOIN appointments a ON a.id = i.appointment_id AND a.status != 'cancelled'
    WHERE dc.doctor_id = ?
  `).get(doctorId) as { s: number } | undefined

  const settledRow = hasDoctorSettlementsTable()
    ? (db.prepare(`
        SELECT COALESCE(SUM(net_paid), 0) as s
        FROM doctor_settlements
        WHERE doctor_id = ?
          AND status IN ('finalized', 'paid')
      `).get(doctorId) as { s: number } | undefined)
    : { s: 0 }

  const adjRow = hasCommissionAdjustmentsTable()
    ? (db.prepare(`
        SELECT COALESCE(SUM(adjustment_amount), 0) as s
        FROM commission_adjustments
        WHERE doctor_id = ?
          AND linked_settlement_id IS NULL
      `).get(doctorId) as { s: number } | undefined)
    : { s: 0 }

  const totalEarned = Number(earnedRow?.s ?? 0)
  const totalSettled = Number(settledRow?.s ?? 0)
  const adjBalance = Number(adjRow?.s ?? 0)
  const outstanding = totalEarned + adjBalance - totalSettled

  return {
    doctor_id: doctorId,
    total_earned: totalEarned,
    total_settled: totalSettled,
    outstanding_commission: outstanding,
    adjustment_balance: adjBalance,
  }
}

/** Doctor Revenue Report: from invoice_line_items (line_total per doctor). Use when table exists; else returns empty. */
export function getDoctorRevenueReport(fromDate: string, toDate: string): { doctor_id: number; doctor_name: string; line_count: number; total_revenue: number; total_commission: number }[] {
  if (!hasInvoiceLineItemsTable()) return []
  const db = getDB()
  const from = fromDate ?? new Date().toISOString().slice(0, 10)
  const to = toDate ?? from
  const rows = db.prepare(`
    SELECT li.doctor_id, COALESCE(d.name, '') as doctor_name,
      COUNT(li.id) as line_count,
      COALESCE(SUM(li.line_total), 0) as total_revenue
    FROM invoice_line_items li
    JOIN invoices i ON i.id = li.invoice_id
    JOIN appointments a ON a.id = i.appointment_id AND a.status != 'cancelled' AND date(a.appointment_date) BETWEEN date(?) AND date(?)
    LEFT JOIN doctors d ON d.id = li.doctor_id
    GROUP BY li.doctor_id, d.name
    ORDER BY total_revenue DESC
  `).all(from, to) as { doctor_id: number | null; doctor_name: string; line_count: number; total_revenue: number }[]
  if (!hasDoctorCommissionsTable()) {
    return rows.map((r) => ({ ...r, doctor_id: r.doctor_id ?? 0, total_commission: 0 }))
  }
  const withCommission = rows.map((r) => {
    const did = r.doctor_id ?? 0
    const sumRow = db.prepare(`
      SELECT COALESCE(SUM(dc.commission_amount), 0) as s
      FROM doctor_commissions dc
      JOIN invoices i ON i.id = dc.invoice_id
      JOIN appointments a ON a.id = i.appointment_id AND a.status != 'cancelled' AND date(a.appointment_date) BETWEEN date(?) AND date(?)
      WHERE dc.doctor_id = ?
    `).get(from, to, did) as { s: number } | undefined
    return { ...r, doctor_id: did, total_commission: Number(sumRow?.s ?? 0) }
  })
  return withCommission
}

/** Service Revenue Report: from invoice_line_items (service_name_snapshot, line_total). */
export function getServiceRevenueReport(fromDate: string, toDate: string): { service_name: string; line_count: number; total_revenue: number }[] {
  if (!hasInvoiceLineItemsTable()) return []
  const db = getDB()
  const from = fromDate ?? new Date().toISOString().slice(0, 10)
  const to = toDate ?? from
  return db.prepare(`
    SELECT li.service_name_snapshot as service_name,
      COUNT(li.id) as line_count,
      COALESCE(SUM(li.line_total), 0) as total_revenue
    FROM invoice_line_items li
    JOIN invoices i ON i.id = li.invoice_id
    JOIN appointments a ON a.id = i.appointment_id AND a.status != 'cancelled' AND date(a.appointment_date) BETWEEN date(?) AND date(?)
    GROUP BY li.service_name_snapshot
    ORDER BY total_revenue DESC
  `).all(from, to) as { service_name: string; line_count: number; total_revenue: number }[]
}

/** Accounting: list shifts with expected/counted/difference for date range. */
export function getShiftsForAccounting(fromDate: string, toDate: string): {
  id: number
  opened_at: string
  closed_at: string | null
  opening_cash: number
  closing_cash_expected: number | null
  closing_cash_counted: number | null
  difference_amount: number | null
  status: string
  opened_by_username: string | null
}[] {
  if (!hasShiftsTable()) return []
  const db = getDB()
  const from = fromDate ?? new Date().toISOString().slice(0, 10)
  const to = toDate ?? from
  return db.prepare(`
    SELECT s.id, s.opened_at, s.closed_at, s.opening_cash, s.closing_cash_expected, s.closing_cash_counted, s.difference_amount, s.status,
           u.username AS opened_by_username
    FROM shifts s
    LEFT JOIN users u ON u.id = s.opened_by_user_id
    WHERE date(s.opened_at) BETWEEN date(?) AND date(?)
    ORDER BY s.opened_at DESC
  `).all(from, to) as {
  id: number
  opened_at: string
  closed_at: string | null
  opening_cash: number
  closing_cash_expected: number | null
  closing_cash_counted: number | null
  difference_amount: number | null
  status: string
  opened_by_username: string | null
}[]
}

/** Accounting: list petty cash entries (petty_cash_transactions) for date range. */
export function getPettyCashForAccounting(fromDate: string, toDate: string): {
  id: number
  shift_id: number
  amount: number
  description: string | null
  direction: string
  created_at: string
}[] {
  try {
    const db = getDB()
    const from = fromDate ?? new Date().toISOString().slice(0, 10)
    const to = toDate ?? from
    const rows = db.prepare(`
      SELECT p.id, p.shift_id, p.amount, p.description, p.direction, p.created_at
      FROM petty_cash_transactions p
      JOIN shifts s ON s.id = p.shift_id
      WHERE date(p.created_at) BETWEEN date(?) AND date(?)
      ORDER BY p.created_at DESC
    `).all(from, to) as { id: number; shift_id: number; amount: number; description: string | null; direction: string; created_at: string }[]
    return rows
  } catch {
    return []
  }
}

export function getShiftClosureSummaryReport(fromDate: string, toDate: string): {
  closure_id: number
  shift_id: number
  closed_at: string
  expected_cash: number
  counted_cash: number
  discrepancy_amount: number
  discrepancy_note: string | null
  closed_by_user_id: number | null
}[] {
  if (!hasShiftClosuresTable()) return []
  const db = getDB()
  const from = fromDate ?? new Date().toISOString().slice(0, 10)
  const to = toDate ?? from
  return db.prepare(`
    SELECT id as closure_id, shift_id, closed_at, expected_cash, counted_cash, discrepancy_amount, discrepancy_note, closed_by_user_id
    FROM shift_closures
    WHERE date(closed_at) BETWEEN date(?) AND date(?)
    ORDER BY closed_at DESC
  `).all(from, to) as {
    closure_id: number
    shift_id: number
    closed_at: string
    expected_cash: number
    counted_cash: number
    discrepancy_amount: number
    discrepancy_note: string | null
    closed_by_user_id: number | null
  }[]
}

export function getShiftClosureForReceipt(closureId: number): {
  shift_id: number
  opened_at: string
  opening_cash: number
  opened_by_user_id: number | null
  closed_at: string
  expected_cash: number
  counted_cash: number
  discrepancy_amount: number
  discrepancy_note: string | null
  closed_by_user_id: number | null
  closure_snapshot_json: string | null
  opened_by_name: string | null
  closed_by_name: string | null
} | null {
  if (!hasShiftClosuresTable()) return null
  const db = getDB()
  const row = db.prepare(`
    SELECT c.id, c.shift_id, c.expected_cash, c.counted_cash, c.discrepancy_amount, c.discrepancy_note, c.closed_by_user_id, c.closed_at, c.closure_snapshot_json,
      s.opened_at, s.opening_cash, s.opened_by_user_id
    FROM shift_closures c
    JOIN shifts s ON s.id = c.shift_id
    WHERE c.id = ?
  `).get(closureId) as { shift_id: number; opened_at: string; opening_cash: number; opened_by_user_id: number | null; closed_at: string; expected_cash: number; counted_cash: number; discrepancy_amount: number; discrepancy_note: string | null; closed_by_user_id: number | null; closure_snapshot_json: string | null } | undefined
  if (!row) return null
  const openedByName = row.opened_by_user_id ? (db.prepare('SELECT full_name FROM users WHERE id = ?').get(row.opened_by_user_id) as { full_name: string } | undefined)?.full_name ?? null : null
  const closedByName = row.closed_by_user_id ? (db.prepare('SELECT full_name FROM users WHERE id = ?').get(row.closed_by_user_id) as { full_name: string } | undefined)?.full_name ?? null : null
  return {
    shift_id: row.shift_id,
    opened_at: row.opened_at,
    opening_cash: row.opening_cash,
    opened_by_user_id: row.opened_by_user_id,
    closed_at: row.closed_at,
    expected_cash: row.expected_cash,
    counted_cash: row.counted_cash,
    discrepancy_amount: row.discrepancy_amount,
    discrepancy_note: row.discrepancy_note,
    closed_by_user_id: row.closed_by_user_id,
    closure_snapshot_json: row.closure_snapshot_json,
    opened_by_name: openedByName,
    closed_by_name: closedByName,
  }
}

export function getCashDiscrepancyHistoryReport(fromDate: string, toDate: string): {
  id: number
  shift_id: number
  closure_id: number | null
  discrepancy_amount: number
  discrepancy_note: string | null
  created_at: string
  acknowledged: number
}[] {
  if (!hasCashMismatchAlertsTable()) return []
  const db = getDB()
  const from = fromDate ?? new Date().toISOString().slice(0, 10)
  const to = toDate ?? from
  return db.prepare(`
    SELECT a.id, a.shift_id, a.closure_id, a.discrepancy_amount, a.discrepancy_note, a.created_at, a.acknowledged
    FROM cash_mismatch_alerts a
    WHERE date(a.created_at) BETWEEN date(?) AND date(?)
    ORDER BY a.created_at DESC
  `).all(from, to) as {
    id: number
    shift_id: number
    closure_id: number | null
    discrepancy_amount: number
    discrepancy_note: string | null
    created_at: string
    acknowledged: number
  }[]
}

export type ReportType =
  | 'daily_cash'
  | 'doctor_payout'
  | 'cash_safe_summary'
  | 'cash_safe_by_shift'
  | 'shift_closure_summary'
  | 'cash_discrepancy_history'
  | 'service_profitability'
  | 'specialty_performance'
  | 'new_vs_returning'
  | 'patient_ltv'
  | 'patient_finance_metrics'
  | 'cancellation_analytics'
  | 'doctor_revenue'
  | 'service_revenue'
  | 'doctor_settlement_history'
  | 'doctor_commission_outstanding'
  | 'commission_adjustments_ledger'
  | 'lead_source'
  | 'wallet_balances'

export function exportReportToCSV(type: ReportType, filters: { date?: string; fromDate?: string; toDate?: string }): { success: true; csv: string } | { error: string } {
  const db = getDB()
  try {
    let csv = ''
    if (type === 'daily_cash') {
      const date = filters.date ?? new Date().toISOString().slice(0, 10)
      const r = getDailyCashReport(date)
      csv = 'Invoice ID,Method,Amount\n'
      for (const row of r.byInvoice) csv += `${row.invoice_id},${row.method},${row.amount}\n`
      csv += `\nTotal Cash,${r.totalCash}\nTotal InstaPay,${r.totalInstaPay}\nTotal Smart Wallet,${r.totalSmartWallet}\n`
    } else if (type === 'doctor_payout') {
      const from = filters.fromDate ?? new Date().toISOString().slice(0, 10)
      const to = filters.toDate ?? from
      const rows = db.prepare(`
        SELECT d.id, d.name, SUM(i.final_total) as total
        FROM doctors d
        JOIN appointments a ON a.doctor_id = d.id
        JOIN invoices i ON i.appointment_id = a.id
        WHERE date(a.appointment_date) BETWEEN date(?) AND date(?)
        GROUP BY d.id, d.name
      `).all(from, to) as { id: number; name: string; total: number }[]
      csv = 'Doctor ID,Doctor Name,Total\n'
      for (const row of rows) csv += `${row.id},${row.name},${row.total}\n`
    } else if (type === 'service_profitability') {
      const from = filters.fromDate ?? new Date().toISOString().slice(0, 10)
      const to = filters.toDate ?? from
      const rows = db.prepare(`
        SELECT s.id, s.name, s.price, COUNT(DISTINCT a.id) as appointment_count, SUM(s.price) as total_revenue
        FROM services s
        JOIN appointment_services aps ON aps.service_id = s.id
        JOIN appointments a ON a.id = aps.appointment_id
        WHERE date(a.appointment_date) BETWEEN date(?) AND date(?)
        GROUP BY s.id, s.name, s.price
      `).all(from, to) as { id: number; name: string; price: number; appointment_count: number; total_revenue: number }[]
      csv = 'Service ID,Service Name,Price,Appointment Count,Total Revenue\n'
      for (const row of rows) csv += `${row.id},${row.name},${row.price},${row.appointment_count},${row.total_revenue}\n`
    } else if (type === 'specialty_performance') {
      const from = filters.fromDate ?? new Date().toISOString().slice(0, 10)
      const to = filters.toDate ?? from
      const rows = db.prepare(`
        SELECT sp.id, sp.name, COUNT(DISTINCT a.id) as appointment_count, COALESCE(SUM(i.final_total), 0) as total_revenue
        FROM specialties sp
        LEFT JOIN appointments a ON a.specialty_id = sp.id AND date(a.appointment_date) BETWEEN date(?) AND date(?)
        LEFT JOIN invoices i ON i.appointment_id = a.id
        GROUP BY sp.id, sp.name
      `).all(from, to) as { id: number; name: string; appointment_count: number; total_revenue: number }[]
      csv = 'Specialty ID,Specialty Name,Appointment Count,Total Revenue\n'
      for (const row of rows) csv += `${row.id},${row.name},${row.appointment_count},${row.total_revenue}\n`
    } else if (type === 'new_vs_returning') {
      const from = filters.fromDate ?? new Date().toISOString().slice(0, 10)
      const to = filters.toDate ?? from
      const firstVisit = db.prepare(`
        SELECT patient_id, MIN(appointment_date) as first_date
        FROM appointments
        GROUP BY patient_id
      `).all() as { patient_id: number; first_date: string }[]
      const firstMap = new Map(firstVisit.map(r => [r.patient_id, r.first_date]))
      const rows = db.prepare(`
        SELECT a.patient_id, p.full_name, COUNT(*) as visit_count
        FROM appointments a
        JOIN patients p ON p.id = a.patient_id
        WHERE date(a.appointment_date) BETWEEN date(?) AND date(?)
        GROUP BY a.patient_id, p.full_name
      `).all(from, to) as { patient_id: number; full_name: string; visit_count: number }[]
      csv = 'Patient ID,Patient Name,Visit Count,New/Returning\n'
      for (const row of rows) {
        const first = firstMap.get(row.patient_id)
        const isNew = first && dateInRange(first, from, to)
        csv += `${row.patient_id},${row.full_name},${row.visit_count},${isNew ? 'New' : 'Returning'}\n`
      }
    } else if (type === 'doctor_revenue') {
      const from = filters.fromDate ?? new Date().toISOString().slice(0, 10)
      const to = filters.toDate ?? from
      const rows = getDoctorRevenueReport(from, to)
      csv = 'Doctor ID,Doctor Name,Line Count,Total Revenue,Total Commission\n'
      for (const row of rows) csv += `${row.doctor_id},${row.doctor_name},${row.line_count},${row.total_revenue},${row.total_commission}\n`
    } else if (type === 'service_revenue') {
      const from = filters.fromDate ?? new Date().toISOString().slice(0, 10)
      const to = filters.toDate ?? from
      const rows = getServiceRevenueReport(from, to)
      csv = 'Service Name,Line Count,Total Revenue\n'
      for (const row of rows) csv += `${row.service_name},${row.line_count},${row.total_revenue}\n`
    } else if (type === 'doctor_settlement_history') {
      const from = filters.fromDate ?? new Date().toISOString().slice(0, 10)
      const to = filters.toDate ?? from
      const rows = getDoctorSettlementHistoryReport(from, to)
      csv = 'Settlement ID,Doctor ID,Doctor Name,Period Start,Period End,Total Commission,Adjustment Amount,Net Paid,Status,Finalized At,Paid At,Created At\n'
      for (const row of rows) {
        csv += `${row.settlement_id},${row.doctor_id},${row.doctor_name},${row.period_start},${row.period_end},${row.total_commission},${row.adjustment_amount},${row.net_paid},${row.status},${row.finalized_at ?? ''},${row.paid_at ?? ''},${row.created_at}\n`
      }
    } else if (type === 'doctor_commission_outstanding') {
      const from = filters.fromDate ?? new Date().toISOString().slice(0, 10)
      const to = filters.toDate ?? from
      const rows = getDoctorOutstandingCommissionReport(from, to)
      csv = 'Doctor ID,Doctor Name,Total Earned,Total Settled,Pending Adjustments,Outstanding Commission\n'
      for (const row of rows) {
        csv += `${row.doctor_id},${row.doctor_name},${row.total_earned},${row.total_settled},${row.pending_adjustments},${row.outstanding_commission}\n`
      }
    } else if (type === 'commission_adjustments_ledger') {
      const from = filters.fromDate ?? new Date().toISOString().slice(0, 10)
      const to = filters.toDate ?? from
      const rows = getCommissionAdjustmentsReport(from, to)
      csv = 'ID,Doctor ID,Doctor Name,Invoice ID,Line Item ID,Service Name,Adjustment Amount,Reason,Created At,Linked Settlement ID,Settlement Status\n'
      for (const row of rows) {
        csv += `${row.id},${row.doctor_id},${row.doctor_name},${row.invoice_id},${row.line_item_id},${row.service_name},${row.adjustment_amount},${(row.reason ?? '').replace(/"/g, '""')},${row.created_at},${row.linked_settlement_id ?? ''},${row.settlement_status ?? ''}\n`
      }
    } else if (type === 'cash_safe_summary') {
      const from = filters.fromDate ?? new Date().toISOString().slice(0, 10)
      const to = filters.toDate ?? from
      const rows = getCashSafeSummaryReport(from, to)
      csv = 'Date,Total Cash,Total InstaPay,Total Smart Wallet,Total,Total In,Total Out,Net\n'
      for (const row of rows) {
        csv += `${row.date},${row.total_cash},${row.total_instapay},${row.total_smart_wallet},${row.total},${row.total_in},${row.total_out},${row.net}\n`
      }
    } else if (type === 'cash_safe_by_shift') {
      const from = filters.fromDate ?? new Date().toISOString().slice(0, 10)
      const to = filters.toDate ?? from
      const rows = getCashSafeSummaryReportByShift(from, to)
      csv = 'Shift ID,Opened At,Closed At,Opening Cash,Total Cash In,Total Cash Out,Cash Net,Total InstaPay,Total Smart Wallet\n'
      for (const row of rows) {
        csv += `${row.shift_id},${row.opened_at},${row.closed_at ?? ''},${row.opening_cash},${row.total_cash_in},${row.total_cash_out},${row.cash_net},${row.total_instapay},${row.total_smart_wallet}\n`
      }
    } else if (type === 'patient_finance_metrics') {
      const from = filters.fromDate ?? new Date().toISOString().slice(0, 10)
      const to = filters.toDate ?? from
      const rows = getPatientFinanceMetricsReport(from, to)
      csv = 'Patient ID,Full Name,Mobile,Outstanding,Credit Balance,Total Paid LTV,Visit Count,Type\n'
      for (const row of rows) {
        csv += `${row.patient_id},${(row.full_name ?? '').replace(/"/g, '""')},${row.mobile},${row.outstanding},${row.credit_balance},${row.total_paid_ltv},${row.visit_count},${row.type}\n`
      }
    } else if (type === 'cancellation_analytics') {
      const from = filters.fromDate ?? new Date().toISOString().slice(0, 10)
      const to = filters.toDate ?? from
      const row = getCancellationAnalyticsReport(from, to)
      csv = 'Cancelled Count,Cancelled Revenue,Refund Total,Total Paid,Refund %\n'
      csv += `${row.cancelled_appointment_count},${row.cancelled_revenue_value},${row.refund_total},${row.total_paid_in_range},${row.refund_pct}\n`
    } else if (type === 'lead_source') {
      const from = filters.fromDate ?? new Date().toISOString().slice(0, 10)
      const to = filters.toDate ?? from
      const rows = getLeadSourceReport(from, to)
      csv = 'Lead Source,Patient Count,Appointment Count,Total Revenue,Cancelled Count,Cancelled Value\n'
      for (const row of rows) {
        csv += `${(row.lead_source ?? '').replace(/"/g, '""')},${row.patient_count},${row.appointment_count},${row.total_revenue},${row.cancelled_count},${row.cancelled_value}\n`
      }
    } else if (type === 'patient_ltv') {
      const from = filters.fromDate ?? new Date().toISOString().slice(0, 10)
      const to = filters.toDate ?? from
      const rows = getPatientLTVReport(from, to)
      csv = 'Patient ID,Full Name,Visit Count,Total Paid\n'
      for (const row of rows) {
        csv += `${row.patient_id},${(row.full_name ?? '').replace(/"/g, '""')},${row.visit_count},${row.total_paid}\n`
      }
    } else if (type === 'wallet_balances') {
      if (!hasWalletTable()) return { error: 'Wallet not available' }
      const rows = db.prepare(`
        SELECT w.patient_id, COALESCE(p.full_name, '') as full_name, COALESCE(p.mobile, '') as mobile,
          SUM(CASE WHEN w.direction='credit' THEN w.amount WHEN w.direction='debit' THEN -w.amount END) as balance
        FROM patient_wallet_transactions w
        LEFT JOIN patients p ON p.id = w.patient_id
        GROUP BY w.patient_id
      `).all() as { patient_id: number; full_name: string; mobile: string; balance: number }[]
      csv = 'Patient ID,Full Name,Mobile,Balance\n'
      for (const row of rows) {
        csv += `${row.patient_id},${(row.full_name ?? '').replace(/"/g, '""')},${(row.mobile ?? '').replace(/"/g, '""')},${row.balance}\n`
      }
    } else if (type === 'shift_closure_summary') {
      const from = filters.fromDate ?? new Date().toISOString().slice(0, 10)
      const to = filters.toDate ?? from
      const rows = getShiftClosureSummaryReport(from, to)
      csv = 'Closure ID,Shift ID,Closed At,Expected Cash,Counted Cash,Discrepancy Amount,Discrepancy Note,Closed By User ID\n'
      for (const row of rows) {
        csv += `${row.closure_id},${row.shift_id},${row.closed_at},${row.expected_cash},${row.counted_cash},${row.discrepancy_amount},${(row.discrepancy_note ?? '').replace(/"/g, '""')},${row.closed_by_user_id ?? ''}\n`
      }
    } else if (type === 'cash_discrepancy_history') {
      const from = filters.fromDate ?? new Date().toISOString().slice(0, 10)
      const to = filters.toDate ?? from
      const rows = getCashDiscrepancyHistoryReport(from, to)
      csv = 'ID,Shift ID,Closure ID,Discrepancy Amount,Discrepancy Note,Created At,Acknowledged\n'
      for (const row of rows) {
        csv += `${row.id},${row.shift_id},${row.closure_id ?? ''},${row.discrepancy_amount},${(row.discrepancy_note ?? '').replace(/"/g, '""')},${row.created_at},${row.acknowledged}\n`
      }
    } else {
      return { error: 'Unknown report type' }
    }
    return { success: true, csv }
  } catch (e) {
    console.error(e)
    return { error: e instanceof Error ? e.message : 'Export failed' }
  }
}

/** Row shape from `SELECT * FROM patients` (see `electron/db/schema.sql`) */
export interface PatientDbRow {
  id: number
  mobile: string
  full_name: string
  gender: string
  dob: string
  address: string | null
  notes: string | null
  lead_source: string | null
  lead_source_id: number | null
  registered_at: string
  created_at: string
  updated_at: string
}

export function getPatients(): PatientDbRow[] {
  const db = getDB()
  return db.prepare('SELECT * FROM patients ORDER BY registered_at DESC').all() as PatientDbRow[]
}

// --- Follow-up eligibility (backend only; do not block UI) ---
export function checkFollowUpEligibility(patientId: number, doctorId: number, serviceType: string): { eligible: boolean; reason?: string } {
  try {
    if (serviceType !== 'followup_consult') {
      return { eligible: true }
    }
    const db = getDB()
    if (!hasColumn('services', 'service_type') || !hasColumn('doctors', 'follow_up_window')) {
      return { eligible: true }
    }
    const doctor = db.prepare('SELECT follow_up_window FROM doctors WHERE id = ?').get(doctorId) as { follow_up_window: number } | undefined
    const windowDays = doctor?.follow_up_window ?? 14
    const primaryRows = db.prepare(`
      SELECT a.id, a.appointment_date
      FROM appointments a
      JOIN appointment_services aps ON aps.appointment_id = a.id
      JOIN services s ON s.id = aps.service_id
      WHERE a.patient_id = ? AND a.doctor_id = ? AND s.service_type = 'primary_consult'
      ORDER BY a.appointment_date DESC
      LIMIT 1
    `).all(patientId, doctorId) as { id: number; appointment_date: string }[]
    if (primaryRows.length === 0) {
      return { eligible: false, reason: 'No prior primary consultation with this doctor' }
    }
    const lastPrimary = primaryRows[0]
    const lastDate = new Date(lastPrimary.appointment_date)
    const now = new Date()
    const daysDiff = Math.floor((now.getTime() - lastDate.getTime()) / (24 * 60 * 60 * 1000))
    if (daysDiff > windowDays) {
      return { eligible: false, reason: `Follow-up window (${windowDays} days) exceeded` }
    }
    return { eligible: true }
  } catch (e) {
    console.error('checkFollowUpEligibility failed:', e)
    return { eligible: true }
  }
}

// --- Lead sources (audit on all changes) ---
function tableExists(table: string): boolean {
  try {
    const db = getDB()
    const r = db.prepare(`SELECT name FROM sqlite_master WHERE type='table' AND name=?`).get(table) as { name: string } | undefined
    return !!r
  } catch {
    return false
  }
}

export interface LeadSourceRow {
  id: number
  name: string
  active: number
  created_at: string | null
}

export function getLeadSources(): LeadSourceRow[] {
  try {
    const db = getDB()
    if (!tableExists('lead_sources')) return []
    return db.prepare('SELECT id, name, COALESCE(active, 1) as active, created_at FROM lead_sources ORDER BY name').all() as LeadSourceRow[]
  } catch (e) {
    console.error('getLeadSources failed:', e)
    return []
  }
}

export function createLeadSource(name: string): { success: true; id: number } | { error: string } {
  try {
    const db = getDB()
    if (!tableExists('lead_sources')) return { error: 'Lead sources table not available' }
    const r = db.prepare('INSERT INTO lead_sources (name, active) VALUES (?, 1)').run(name.trim())
    const newId = r.lastInsertRowid as number
    writeAuditLog('lead_source', newId, 'create', null, JSON.stringify({ name: name.trim(), active: 1 }))
    return { success: true, id: newId }
  } catch (e) {
    console.error(e)
    return { error: e instanceof Error ? e.message : 'Failed to create lead source' }
  }
}

export function updateLeadSource(id: number, name: string): { success: true } | { error: string } {
  try {
    const db = getDB()
    if (!tableExists('lead_sources')) return { error: 'Lead sources table not available' }
    const row = db.prepare('SELECT name FROM lead_sources WHERE id = ?').get(id) as { name: string } | undefined
    if (!row) return { error: 'Lead source not found' }
    const oldValue = JSON.stringify({ name: row.name })
    db.prepare('UPDATE lead_sources SET name = ? WHERE id = ?').run(name.trim(), id)
    writeAuditLog('lead_source', id, 'update', oldValue, JSON.stringify({ name: name.trim() }))
    return { success: true }
  } catch (e) {
    console.error(e)
    return { error: e instanceof Error ? e.message : 'Failed to update lead source' }
  }
}

export function deactivateLeadSource(id: number): { success: true } | { error: string } {
  try {
    const db = getDB()
    if (!tableExists('lead_sources')) return { error: 'Lead sources table not available' }
    const row = db.prepare('SELECT name, active FROM lead_sources WHERE id = ?').get(id) as { name: string; active: number } | undefined
    if (!row) return { error: 'Lead source not found' }
    const oldValue = JSON.stringify({ active: row.active })
    db.prepare('UPDATE lead_sources SET active = 0 WHERE id = ?').run(id)
    writeAuditLog('lead_source', id, 'deactivate', oldValue, JSON.stringify({ active: 0 }))
    return { success: true }
  } catch (e) {
    console.error(e)
    return { error: e instanceof Error ? e.message : 'Failed to deactivate lead source' }
  }
}

// ---------------------------------------------------------------------------
// Payment methods configuration (governance)
// ---------------------------------------------------------------------------

export interface PaymentMethodRow {
  id: number
  name: string
  type: string
  active: number
  receiving_number: string | null
  created_at: string | null
}

function paymentMethodsTableExists(): boolean {
  try {
    const db = getDB()
    const r = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='payment_methods'").get()
    return !!r
  } catch {
    return false
  }
}

/** Returns true if the given method name exists in payment_methods and is_active = 1. Single source of truth: is_active. */
function isActivePaymentMethodName(methodName: string): boolean {
  const raw = String(methodName ?? '')
  const trimmed = raw.trim()
  if (!paymentMethodsTableExists() || !trimmed) {
    if (appConfig.debug.paymentMethodTrace)
      console.log('[isActivePaymentMethodName] table missing or empty name', { methodName, trimmed })
    return false
  }
  try {
    const db = getDB()
    const row = db.prepare(
      'SELECT 1 FROM payment_methods WHERE LOWER(TRIM(name)) = LOWER(?) AND is_active = 1'
    ).get(trimmed)
    const exists = !!row
    if (appConfig.debug.paymentMethodTrace)
      console.log('[isActivePaymentMethodName] lookup', { methodName, trimmed, exists })
    return exists
  } catch (e) {
    if (appConfig.debug.paymentMethodTrace)
      console.log('[isActivePaymentMethodName] error during lookup', {
        methodName,
        error: e instanceof Error ? e.message : String(e),
      })
    return false
  }
}

export function getPaymentMethods(): PaymentMethodRow[] {
  if (!paymentMethodsTableExists()) return []
  const db = getDB()
  return db.prepare('SELECT id, name, type, COALESCE(is_active, 1) as active, receiving_number, created_at FROM payment_methods ORDER BY name').all() as PaymentMethodRow[]
}

export function getActivePaymentMethods(): PaymentMethodRow[] {
  if (!paymentMethodsTableExists()) return []
  const db = getDB()
  return db.prepare('SELECT id, name, type, COALESCE(is_active, 1) as active, receiving_number, created_at FROM payment_methods WHERE is_active = 1 ORDER BY name').all() as PaymentMethodRow[]
}

export function createPaymentMethod(name: string, type: string, receivingNumber?: string): { success: true; id: number } | { success: false; error: string } {
  try {
    const db = getDB()
    if (!paymentMethodsTableExists()) return { success: false, error: 'Payment methods table not available' }
    const trimmed = String(name).trim()
    if (!trimmed) return { success: false, error: 'Payment method name is required' }
    const existing = db.prepare('SELECT id FROM payment_methods WHERE LOWER(TRIM(name)) = LOWER(?)').get(trimmed) as { id: number } | undefined
    if (existing) return { success: false, error: 'PAYMENT_METHOD_EXISTS' }
    if (hasColumn('payment_methods', 'type') && hasColumn('payment_methods', 'receiving_number')) {
      const r = db.prepare('INSERT INTO payment_methods (name, type, receiving_number, is_active) VALUES (?, ?, ?, 1)').run(trimmed, (type ?? '').trim() || 'other', receivingNumber?.trim() ?? null)
      return { success: true, id: Number(r.lastInsertRowid) }
    }
    const r = db.prepare('INSERT INTO payment_methods (name, is_active) VALUES (?, 1)').run(trimmed)
    return { success: true, id: Number(r.lastInsertRowid) }
  } catch (e) {
    return { success: false, error: e instanceof Error ? e.message : 'Failed to create payment method' }
  }
}

export function updatePaymentMethod(id: number, payload: { name?: string; type?: string; receiving_number?: string }): { success: true } | { error: string } {
  try {
    const db = getDB()
    if (!paymentMethodsTableExists()) return { error: 'Payment methods table not available' }
    const row = db.prepare('SELECT id FROM payment_methods WHERE id = ?').get(id)
    if (!row) return { error: 'Payment method not found' }
    if (payload.name != null) db.prepare('UPDATE payment_methods SET name = ? WHERE id = ?').run(payload.name.trim(), id)
    if (payload.type != null) db.prepare('UPDATE payment_methods SET type = ? WHERE id = ?').run(payload.type.trim(), id)
    if (payload.receiving_number !== undefined) db.prepare('UPDATE payment_methods SET receiving_number = ? WHERE id = ?').run(payload.receiving_number?.trim() ?? null, id)
    return { success: true }
  } catch (e) {
    return { error: e instanceof Error ? e.message : 'Failed to update payment method' }
  }
}

export function setPaymentMethodActive(id: number, active: boolean): { success: true } | { error: string } {
  try {
    const db = getDB()
    if (!paymentMethodsTableExists()) return { error: 'Payment methods table not available' }
    const row = db.prepare('SELECT id FROM payment_methods WHERE id = ?').get(id)
    if (!row) return { error: 'Payment method not found' }
    db.prepare('UPDATE payment_methods SET is_active = ? WHERE id = ?').run(active ? 1 : 0, id)
    return { success: true }
  } catch (e) {
    return { error: e instanceof Error ? e.message : 'Failed to update payment method' }
  }
}

// ---------------------------------------------------------------------------
// System configuration (clinic header / receipt settings)
// ---------------------------------------------------------------------------

function ensureSystemConfigurationRow(): void {
  try {
    const db = getDB()
    const exists = db
      .prepare("SELECT id FROM sqlite_master WHERE type = 'table' AND name = 'system_configuration'")
      .get() as { id?: number } | undefined
    if (!exists) return
    const row = db.prepare('SELECT id FROM system_configuration WHERE id = 1').get() as { id: number } | undefined
    if (!row) {
      db.prepare(`
        INSERT INTO system_configuration (
          id,
          clinic_name,
          clinic_address,
          clinic_phone,
          receipt_footer_text,
          currency_symbol,
          default_shift_opening_balance,
          default_payment_method
        )
        VALUES (
          1,
          'عيادة بدون اسم',
          '',
          '',
          'شكراً لثقتكم بنا',
          'ج.م',
          0,
          'Cash'
        )
      `).run()
    }
  } catch {
    // best-effort; ignore
  }
}

export interface SystemConfigurationRow {
  id: number
  clinic_name: string | null
  clinic_address: string | null
  clinic_phone: string | null
  receipt_header_text: string | null
  receipt_footer_text: string | null
  currency_symbol: string | null
  default_shift_opening_balance: number | null
  default_payment_method: string | null
  /** 1 = first-run setup wizard finished or skipped */
  first_run_setup_completed: number | null
  created_at?: string
  updated_at?: string
}

export function getSystemConfiguration(): SystemConfigurationRow | null {
  try {
    const db = getDB()
    if (!tableExists('system_configuration')) return null
    ensureSystemConfigurationRow()
    const row = db
      .prepare(
        `SELECT id,
                clinic_name,
                clinic_address,
                clinic_phone,
                receipt_header_text,
                receipt_footer_text,
                currency_symbol,
                default_shift_opening_balance,
                default_payment_method,
                COALESCE(first_run_setup_completed, 0) AS first_run_setup_completed,
                created_at,
                updated_at
         FROM system_configuration
         WHERE id = 1`
      )
      .get() as SystemConfigurationRow | undefined
    return row ?? null
  } catch (e) {
    console.error(e)
    return null
  }
}

export function updateSystemConfiguration(
  payload: Partial<Omit<SystemConfigurationRow, 'id' | 'created_at' | 'updated_at'>>
): { success: true } | { error: string } {
  try {
    const db = getDB()
    if (!tableExists('system_configuration')) return { error: 'System configuration table not available' }
    ensureSystemConfigurationRow()
    const now = new Date().toISOString()
    db.prepare(
      `
      UPDATE system_configuration
      SET
        clinic_name = COALESCE(@clinic_name, clinic_name),
        clinic_address = COALESCE(@clinic_address, clinic_address),
        clinic_phone = COALESCE(@clinic_phone, clinic_phone),
        receipt_header_text = COALESCE(@receipt_header_text, receipt_header_text),
        receipt_footer_text = COALESCE(@receipt_footer_text, receipt_footer_text),
        currency_symbol = COALESCE(@currency_symbol, currency_symbol),
        default_shift_opening_balance = COALESCE(@default_shift_opening_balance, default_shift_opening_balance),
        default_payment_method = COALESCE(@default_payment_method, default_payment_method),
        first_run_setup_completed = COALESCE(@first_run_setup_completed, first_run_setup_completed),
        updated_at = @updated_at
      WHERE id = 1
    `
    ).run({
      clinic_name: payload.clinic_name ?? null,
      clinic_address: payload.clinic_address ?? null,
      clinic_phone: payload.clinic_phone ?? null,
      receipt_header_text: payload.receipt_header_text ?? null,
      receipt_footer_text: payload.receipt_footer_text ?? null,
      currency_symbol: payload.currency_symbol ?? null,
      default_shift_opening_balance: payload.default_shift_opening_balance ?? null,
      default_payment_method: payload.default_payment_method ?? null,
      first_run_setup_completed: payload.first_run_setup_completed ?? null,
      updated_at: now,
    })
    return { success: true }
  } catch (e) {
    console.error(e)
    return { error: e instanceof Error ? e.message : 'Failed to update configuration' }
  }
}

/** True when specialties, doctors, and services tables have zero rows (fresh catalog). */
export function isOrgCatalogEmpty(): boolean {
  try {
    const db = getDB()
    const s = db.prepare('SELECT COUNT(*) AS c FROM specialties').get() as { c: number }
    const d = db.prepare('SELECT COUNT(*) AS c FROM doctors').get() as { c: number }
    const sv = db.prepare('SELECT COUNT(*) AS c FROM services').get() as { c: number }
    return (s?.c ?? 0) === 0 && (d?.c ?? 0) === 0 && (sv?.c ?? 0) === 0
  } catch {
    return false
  }
}

// ---------------------------------------------------------------------------
// Printer settings (receipt layout / preview controls)
// ---------------------------------------------------------------------------

function ensurePrinterSettingsRow(): void {
  try {
    const db = getDB()
    const exists = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'system_printer_settings'")
      .get() as { name?: string } | undefined
    if (!exists) return
    const row = db.prepare('SELECT id FROM system_printer_settings WHERE id = 1').get() as { id: number } | undefined
    if (!row) {
      db.prepare(
        `
        INSERT INTO system_printer_settings (
          id,
          paper_width,
          font_scale,
          print_preview_enabled
        )
        VALUES (1, '80mm', 1.0, 1)
      `
      ).run()
    }
  } catch {
    // best-effort
  }
}

export interface SystemPrinterSettingsRow {
  id: number
  paper_width: string | null
  font_scale: number | null
  print_preview_enabled: number
  created_at?: string
  updated_at?: string
}

export function getSystemPrinterSettings(): SystemPrinterSettingsRow | null {
  try {
    const db = getDB()
    if (!tableExists('system_printer_settings')) return null
    ensurePrinterSettingsRow()
    const row = db
      .prepare(
        `SELECT id, paper_width, font_scale, print_preview_enabled, created_at, updated_at
         FROM system_printer_settings
         WHERE id = 1`
      )
      .get() as SystemPrinterSettingsRow | undefined
    return row ?? null
  } catch (e) {
    console.error(e)
    return null
  }
}

export function updateSystemPrinterSettings(
  payload: Partial<Omit<SystemPrinterSettingsRow, 'id' | 'created_at' | 'updated_at'>>
): { success: true } | { error: string } {
  try {
    const db = getDB()
    if (!tableExists('system_printer_settings')) return { error: 'Printer settings table not available' }
    ensurePrinterSettingsRow()
    const now = new Date().toISOString()
    db.prepare(
      `
      UPDATE system_printer_settings
      SET
        paper_width = COALESCE(@paper_width, paper_width),
        font_scale = COALESCE(@font_scale, font_scale),
        print_preview_enabled = COALESCE(@print_preview_enabled, print_preview_enabled),
        updated_at = @updated_at
      WHERE id = 1
    `
    ).run({
      paper_width: payload.paper_width ?? null,
      font_scale: payload.font_scale ?? null,
      print_preview_enabled:
        typeof payload.print_preview_enabled === 'number' ? payload.print_preview_enabled : undefined,
      updated_at: now,
    })
    return { success: true }
  } catch (e) {
    console.error(e)
    return { error: e instanceof Error ? e.message : 'Failed to update printer settings' }
  }
}

// ---------------------------------------------------------------------------
// Session handling (simple in-memory login for Electron process)
// ---------------------------------------------------------------------------

export function setCurrentUserSession(userId: number): { success: true } | { error: string } {
  try {
    const db = getDB()
    const row = db
      .prepare('SELECT id, role FROM users WHERE id = ? AND COALESCE(active, 1) = 1')
      .get(userId) as { id: number; role: string } | undefined
    if (!row) return { error: 'User not found or inactive' }
    currentSessionUser = { id: row.id, role: row.role }
    return { success: true }
  } catch (e) {
    console.error(e)
    return { error: e instanceof Error ? e.message : 'Failed to start session' }
  }
}

export function clearCurrentUserSession(): { success: true } {
  currentSessionUser = null
  return { success: true }
}

export function getSessionUser(): { id: number; role: string; must_change_pin: number } | null {
  if (!currentSessionUser) return null
  try {
    const database = getDB()
    const row = database
      .prepare(
        'SELECT role, COALESCE(must_change_pin, 0) AS m FROM users WHERE id = ? AND COALESCE(active, 1) = 1'
      )
      .get(currentSessionUser.id) as { role: string; m: number } | undefined
    if (!row) {
      currentSessionUser = null
      return null
    }
    return {
      id: currentSessionUser.id,
      role: row.role,
      must_change_pin: Number(row.m) === 1 ? 1 : 0,
    }
  } catch {
    return {
      id: currentSessionUser.id,
      role: currentSessionUser.role,
      must_change_pin: 0,
    }
  }
}

export function getCurrentUser(): { id: number; role: string; must_change_pin: number } | null {
  try {
    if (currentSessionUser) return getSessionUser()
    const database = getDB()
    const row = database
      .prepare(
        'SELECT id, role, COALESCE(must_change_pin, 0) AS m FROM users WHERE COALESCE(active, 1) = 1 ORDER BY id LIMIT 1'
      )
      .get() as { id: number; role: string; m: number } | undefined
    if (!row) return null
    return { id: row.id, role: row.role, must_change_pin: Number(row.m) === 1 ? 1 : 0 }
  } catch {
    try {
      if (!currentSessionUser) return null
      const database = getDB()
      const row = database
        .prepare('SELECT id, role FROM users WHERE COALESCE(active, 1) = 1 ORDER BY id LIMIT 1')
        .get() as { id: number; role: string } | undefined
      return row ? { id: row.id, role: row.role, must_change_pin: 0 } : null
    } catch {
      return null
    }
  }
}

/** Verify PIN and return user for session. Uses pin_hash (SHA256). Returns USER_INACTIVE when user exists but is inactive. */
export function verifyPin(username: string, pin: string): { success: true; user: { id: number; username: string; role: string } } | { error: string } {
  try {
    const db = getDB()
    const trimmed = String(username).trim()
    if (!trimmed) return { error: 'Invalid username' }
    const row = db.prepare(
      'SELECT id, username, role, pin_hash, active FROM users WHERE TRIM(username) = ?'
    ).get(trimmed) as { id: number; username: string; role: string; pin_hash: string | null; active: number | null } | undefined
    if (!row) return { error: 'Invalid username' }
    if ((row.active ?? 1) !== 1) return { error: 'USER_INACTIVE' }
    if (!row.pin_hash) return { error: 'PIN not set for this user' }
    const inputHash = hashPin(pin)
    if (row.pin_hash !== inputHash) return { error: 'Invalid PIN' }
    return { success: true, user: { id: row.id, username: row.username, role: row.role } }
  } catch (e) {
    return { error: e instanceof Error ? e.message : 'Login failed' }
  }
}

export interface AddUserPayload {
  full_name?: string
  username: string
  password?: string
  password_hash?: string
  role: string
  pin?: string
}

/** Create user with validation. Returns structured errors: USER_EXISTS, INVALID_ROLE, INVALID_PIN. */
export function addUser(payload: AddUserPayload): { success: true; id: number } | { success: false; error: string } {
  try {
    const db = getDB()
    const username = String(payload.username).trim()
    if (!username) return { success: false, error: 'Username is required' }
    const role = String(payload.role).trim().toLowerCase()
    if (role !== 'admin' && role !== 'reception') return { success: false, error: 'INVALID_ROLE' }
    const password = payload.password ?? ''
    const passwordHash = payload.password_hash
    const hash = passwordHash ?? (password.length >= 1
      ? createHash('sha256').update(password, 'utf8').digest('hex')
      : '')
    if (!hash && !passwordHash) return { success: false, error: 'Password is required' }
    const existing = db.prepare('SELECT id FROM users WHERE LOWER(TRIM(username)) = LOWER(?)').get(username) as { id: number } | undefined
    if (existing) return { success: false, error: 'USER_EXISTS' }
    let pinHash: string | null = null
    if (payload.pin != null && String(payload.pin).trim() !== '') {
      const pinStr = String(payload.pin).trim()
      if (!/^\d+$/.test(pinStr)) return { success: false, error: 'INVALID_PIN' }
      pinHash = hashPin(pinStr)
    }
    const createdAt = new Date().toISOString()
    const fullName = (payload.full_name ?? username).trim()
    try {
      const r = db.prepare(
        'INSERT INTO users (full_name, username, password_hash, pin_hash, role, active, created_at) VALUES (?, ?, ?, ?, ?, 1, ?)'
      ).run(fullName, username, hash, pinHash, role, createdAt)
      return { success: true, id: Number(r.lastInsertRowid) }
    } catch {
      const r = db.prepare(
        'INSERT INTO users (username, password_hash, role, active, created_at) VALUES (?, ?, ?, 1, ?)'
      ).run(username, hash, role, createdAt)
      return { success: true, id: Number(r.lastInsertRowid) }
    }
  } catch (e) {
    return { success: false, error: e instanceof Error ? e.message : 'Failed to add user' }
  }
}

/** Update user profile (full_name, username, role). Admin only. */
export function updateUser(
  id: number,
  payload: { full_name?: string; username?: string; role?: string }
): { success: true } | { error: string } {
  try {
    const db = getDB()
    const row = db.prepare('SELECT id FROM users WHERE id = ?').get(id) as { id: number } | undefined
    if (!row) return { error: 'User not found' }
    if (payload.full_name != null) db.prepare('UPDATE users SET full_name = ? WHERE id = ?').run(payload.full_name.trim(), id)
    if (payload.username != null) db.prepare('UPDATE users SET username = ? WHERE id = ?').run(payload.username.trim(), id)
    if (payload.role != null) db.prepare('UPDATE users SET role = ? WHERE id = ?').run(payload.role.trim(), id)
    return { success: true }
  } catch (e) {
    return { error: e instanceof Error ? e.message : 'Failed to update user' }
  }
}

/** Set user active flag. Admin only. */
export function setUserActive(id: number, active: boolean): { success: true } | { error: string } {
  try {
    const db = getDB()
    const row = db.prepare('SELECT id FROM users WHERE id = ?').get(id) as { id: number } | undefined
    if (!row) return { error: 'User not found' }
    db.prepare('UPDATE users SET active = ? WHERE id = ?').run(active ? 1 : 0, id)
    return { success: true }
  } catch (e) {
    return { error: e instanceof Error ? e.message : 'Failed to update user' }
  }
}

/** Set or update user PIN (stored as SHA256). Admin only. Clears `must_change_pin` when present. */
export function setUserPin(id: number, pin: string): { success: true } | { error: string } {
  try {
    const database = getDB()
    const row = database.prepare('SELECT id FROM users WHERE id = ?').get(id) as { id: number } | undefined
    if (!row) return { error: 'User not found' }
    const pinStr = pin.trim()
    if (pinStr.length < 4) return { error: 'PIN must be at least 4 characters' }
    const pinHash = hashPin(pinStr)
    database.prepare('UPDATE users SET pin_hash = ?, must_change_pin = 0 WHERE id = ?').run(pinHash, id)
    return { success: true }
  } catch (e) {
    return { error: e instanceof Error ? e.message : 'Failed to set PIN' }
  }
}

/**
 * Logged-in user only: set a new PIN when `must_change_pin` is 1, then clear the flag.
 * Does not require admin (used for first-login PIN change).
 */
export function completeMandatoryPinChange(pin: string): { success: true } | { error: string } {
  if (!currentSessionUser) return { error: 'No active session' }
  try {
    const database = getDB()
    const pinStr = String(pin).trim()
    if (pinStr.length < 4) return { error: 'PIN must be at least 4 characters' }
    const pinHash = hashPin(pinStr)
    const result = database
      .prepare(
        'UPDATE users SET pin_hash = ?, must_change_pin = 0 WHERE id = ? AND COALESCE(must_change_pin, 0) = 1'
      )
      .run(pinHash, currentSessionUser.id)
    if (result.changes === 0) {
      return { error: 'PIN change is not required or user not found' }
    }
    return { success: true }
  } catch (e) {
    return { error: e instanceof Error ? e.message : 'Failed to update PIN' }
  }
}

/** Acceptance tests for financial integrity. Returns { passed, failed, errors }. Run when RUN_ACCEPTANCE_TESTS=1 */
export function runAcceptanceTests(): { passed: number; failed: number; errors: string[] } {
  const errors: string[] = []
  let passed = 0
  const db = getDB()

  const ensureTestData = (): { patientId: number; specialtyId: number; doctorId: number; serviceId: number } => {
    let specialtyId = db.prepare('SELECT id FROM specialties LIMIT 1').get() as { id: number } | undefined
    if (!specialtyId) {
      db.prepare('INSERT INTO specialties (name, active) VALUES (?, 1)').run('_TestSpec')
      specialtyId = { id: Number(db.prepare('SELECT last_insert_rowid()').get() as { 'last_insert_rowid()': number }) }
    }
    let doctorId = db.prepare('SELECT id FROM doctors WHERE specialty_id = ? LIMIT 1').get(specialtyId.id) as { id: number } | undefined
    if (!doctorId) {
      db.prepare('INSERT INTO doctors (name, specialty_id, active) VALUES (?, ?, 1)').run('_TestDoctor', specialtyId.id)
      doctorId = { id: Number(db.prepare('SELECT last_insert_rowid()').get() as { 'last_insert_rowid()': number }) }
    }
    let serviceId = db.prepare('SELECT id FROM services WHERE doctor_id = ? LIMIT 1').get(doctorId.id) as { id: number } | undefined
    if (!serviceId) {
      db.prepare('INSERT INTO services (name, price, specialty_id, doctor_id, active) VALUES (?, 100, ?, ?, 1)').run('_TestService', specialtyId.id, doctorId.id)
      serviceId = { id: Number(db.prepare('SELECT last_insert_rowid()').get() as { 'last_insert_rowid()': number }) }
    }
    let patientRow = db.prepare('SELECT id FROM patients WHERE mobile = ?').get('+20000000001') as { id: number } | undefined
    if (!patientRow) {
      addPatient({ mobile: '+20000000001', full_name: '_Test Patient', gender: 'M', dob: '1990-01-01', address: undefined })
      patientRow = db.prepare('SELECT id FROM patients WHERE mobile = ?').get('+20000000001') as { id: number } | undefined
    }
    if (!patientRow) {
      throw new AppError({
        code: 'TEST_PATIENT_SETUP_FAILED',
        message: 'Test setup: could not create or find patient',
        httpStatus: 500,
      })
    }
    return { patientId: patientRow.id, specialtyId: specialtyId.id, doctorId: doctorId.id, serviceId: serviceId.id }
  }

  try {
    const { patientId, specialtyId, doctorId, serviceId } = ensureTestData()

    // 1. Cancel unpaid appointment
    const app1 = createAppointmentWithInvoiceAndPayment({
      patient_id: patientId,
      specialty_id: specialtyId,
      doctor_id: doctorId,
      service_ids: [serviceId],
      appointment_date: new Date().toISOString().slice(0, 19).replace('T', ' '),
      payment_method: 'Cash',
      payment_amount: 0,
    })
    if (!app1.success || 'error' in app1) {
      errors.push('Setup: create unpaid appointment failed: ' + (app1.error ?? 'unknown'))
    } else {
      const cancel1 = cancelAppointment(app1.appointmentId)
      if ('error' in cancel1) errors.push('Test 1 (cancel unpaid): ' + cancel1.error)
      else if (cancel1.outstanding_balance < 0) errors.push('Test 1: outstanding_balance should be >= 0')
      else passed++
    }

    // 2. Cancel paid appointment → refund possible
    const app2 = createAppointmentWithInvoiceAndPayment({
      patient_id: patientId,
      specialty_id: specialtyId,
      doctor_id: doctorId,
      service_ids: [serviceId],
      appointment_date: new Date().toISOString().slice(0, 19).replace('T', ' '),
      payment_method: 'Cash',
      payment_amount: 100,
    })
    if (!app2.success || 'error' in app2) {
      errors.push('Setup 2: create paid appointment failed: ' + (app2.error ?? 'unknown'))
    } else {
      const cancel2 = cancelAppointment(app2.appointmentId)
      if ('error' in cancel2) errors.push('Test 2a (cancel paid): ' + cancel2.error)
      else {
        const inv2 = getInvoiceById(app2.invoiceId)
        const paid = inv2?.totals?.net_paid ?? inv2?.invoice?.paid_balance ?? getInvoicePaidBalance(app2.invoiceId)
        if (paid <= 0) errors.push('Test 2b: paid balance should be > 0 after cancel (invoice unchanged)')
        else passed++
      }
    }

    // 3. Refund reduces paid balance
    const app3 = createAppointmentWithInvoiceAndPayment({
      patient_id: patientId,
      specialty_id: specialtyId,
      doctor_id: doctorId,
      service_ids: [serviceId],
      appointment_date: new Date().toISOString().slice(0, 19).replace('T', ' '),
      payment_method: 'Cash',
      payment_amount: 80,
    })
    if (app3.success && !('error' in app3)) {
      const before = getInvoicePaidBalance(app3.invoiceId)
      const ref = refundInvoicePayment({ invoiceId: app3.invoiceId, amount: 30, method: 'Cash' })
      if ('error' in ref) errors.push('Test 3 (refund): ' + ref.error)
      else {
        const after = getInvoicePaidBalance(app3.invoiceId)
        if (Math.abs(after - (before - 30)) > 0.01) errors.push(`Test 3: paid balance after refund expected ${before - 30}, got ${after}`)
        else passed++
      }
    }

    // 4. Payment from patient page reduces invoice balance (use a separate patient so one unpaid invoice)
    addPatient({ mobile: '+20000000002', full_name: '_Test Patient 4', gender: 'M', dob: '1990-01-01', address: undefined })
    const patient4Row = db.prepare('SELECT id FROM patients WHERE mobile = ?').get('+20000000002') as { id: number } | undefined
    const patient4Id = patient4Row?.id ?? 0
    if (!patient4Id) errors.push('Test 4 setup: patient not found')
    const app4 = patient4Id ? createAppointmentWithInvoiceAndPayment({
      patient_id: patient4Id,
      specialty_id: specialtyId,
      doctor_id: doctorId,
      service_ids: [serviceId],
      appointment_date: new Date().toISOString().slice(0, 19).replace('T', ' '),
      payment_method: 'Cash',
      payment_amount: 0,
    }) : { success: false as const, error: 'no patient' }
    if (app4.success && !('error' in app4)) {
      const invBefore = getInvoiceById(app4.invoiceId)
      const remainingBefore = invBefore?.totals?.remaining_balance ?? invBefore?.invoice?.remaining_balance ?? 100
      const add = addPaymentToPatientBalance({ patientId: patient4Id, amount: 40, method: 'Cash' })
      if ('error' in add) errors.push('Test 4 (patient balance payment): ' + add.error)
      else {
        const invAfter = getInvoiceById(app4.invoiceId)
        const remainingAfter = invAfter?.totals?.remaining_balance ?? invAfter?.invoice?.remaining_balance ?? -1
        if (remainingAfter > remainingBefore - 40 + 0.01) errors.push(`Test 4: remaining should decrease; before=${remainingBefore} after=${remainingAfter}`)
        else passed++
      }
    }

    // 5. Ledger math remains correct
    const app5 = createAppointmentWithInvoiceAndPayment({
      patient_id: patientId,
      specialty_id: specialtyId,
      doctor_id: doctorId,
      service_ids: [serviceId],
      appointment_date: new Date().toISOString().slice(0, 19).replace('T', ' '),
      payment_method: 'Cash',
      payment_amount: 50,
    })
    if (app5.success && !('error' in app5)) {
      refundInvoicePayment({ invoiceId: app5.invoiceId, amount: 20, method: 'Cash' })
      const inv = getInvoiceById(app5.invoiceId)
      const finalTotal = inv?.invoice?.final_total ?? 100
      const remaining = inv?.totals?.remaining_balance ?? inv?.invoice?.remaining_balance ?? -1
      const paidBal = getInvoicePaidBalance(app5.invoiceId)
      const expectedRemaining = Math.max(0, finalTotal - paidBal)
      if (Math.abs(remaining - expectedRemaining) > 0.01) errors.push(`Test 5 (ledger): remaining=${remaining}, expected ${expectedRemaining} (final_total=${finalTotal}, paid_balance=${paidBal})`)
      else passed++
    }
  } catch (e) {
    errors.push('Acceptance tests threw: ' + (e instanceof Error ? e.message : String(e)))
  }

  return { passed, failed: errors.length, errors }
}
