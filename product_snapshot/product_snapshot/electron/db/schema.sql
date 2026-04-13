PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS specialties (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS doctors (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  specialty_id INTEGER NOT NULL,
  active INTEGER DEFAULT 1,
  profit_share_pct REAL DEFAULT 0,
  follow_up_window INTEGER DEFAULT 14,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (specialty_id) REFERENCES specialties(id)
);

CREATE TABLE IF NOT EXISTS services (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  price REAL NOT NULL,
  specialty_id INTEGER NOT NULL,
  doctor_id INTEGER NOT NULL,
  service_type TEXT DEFAULT 'procedure',
  active INTEGER DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (specialty_id) REFERENCES specialties(id),
  FOREIGN KEY (doctor_id) REFERENCES doctors(id)
);

-- Services master: catalog for billing (default_price, default_doctor_commission_percent).
-- Changing master later MUST NOT alter old invoices; line items store snapshots.
CREATE TABLE IF NOT EXISTS services_master (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  default_price REAL NOT NULL DEFAULT 0,
  default_doctor_commission_percent REAL NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS lead_sources (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  active INTEGER DEFAULT 1,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS patients (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  mobile TEXT UNIQUE NOT NULL,
  full_name TEXT NOT NULL,
  gender TEXT NOT NULL,
  dob TEXT NOT NULL,
  address TEXT,
  notes TEXT,
  lead_source TEXT,
  lead_source_id INTEGER,
  registered_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (lead_source_id) REFERENCES lead_sources(id)
);

CREATE TABLE IF NOT EXISTS appointments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  patient_id INTEGER NOT NULL,
  specialty_id INTEGER NOT NULL,
  doctor_id INTEGER NOT NULL,
  appointment_date TEXT NOT NULL,
  status TEXT NOT NULL,
  notes TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (patient_id) REFERENCES patients(id),
  FOREIGN KEY (specialty_id) REFERENCES specialties(id),
  FOREIGN KEY (doctor_id) REFERENCES doctors(id)
);

CREATE TABLE IF NOT EXISTS appointment_services (
  appointment_id INTEGER NOT NULL,
  service_id INTEGER NOT NULL,
  price REAL,
  doctor_share_pct_snapshot REAL,
  PRIMARY KEY (appointment_id, service_id),
  FOREIGN KEY (appointment_id) REFERENCES appointments(id),
  FOREIGN KEY (service_id) REFERENCES services(id)
);

CREATE TABLE IF NOT EXISTS invoices (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  appointment_id INTEGER NOT NULL UNIQUE,
  total REAL NOT NULL,
  discount REAL NOT NULL,
  final_total REAL NOT NULL,
  remaining_balance REAL DEFAULT 0,
  payment_status TEXT DEFAULT 'unpaid',
  created_at TEXT NOT NULL,
  FOREIGN KEY (appointment_id) REFERENCES appointments(id)
);

-- Line items are the SOURCE of invoice totals. Invoices remain aggregate summary only.
-- All price & commission stored as snapshots; changing services_master does not alter old invoices.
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
);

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
);

CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  invoice_id INTEGER NOT NULL,
  method TEXT NOT NULL,
  paid_amount REAL NOT NULL,
  payment_category TEXT DEFAULT 'appointment_payment',
  mobile_number TEXT,
  reference_number TEXT,
  related_payment_id INTEGER NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (invoice_id) REFERENCES invoices(id),
  FOREIGN KEY (related_payment_id) REFERENCES payments(id)
);

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  full_name TEXT NOT NULL,
  username TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL,
  active INTEGER DEFAULT 1,
  must_change_pin INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  timestamp TEXT NOT NULL,
  user_id INTEGER,
  entity_type TEXT NOT NULL,
  entity_id INTEGER,
  action TEXT NOT NULL,
  old_value TEXT,
  new_value TEXT
);

-- Doctor commission settlement tables (payroll layer, non-invasive to core ledger)
CREATE TABLE IF NOT EXISTS doctor_settlements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  doctor_id INTEGER NOT NULL,
  period_start TEXT NOT NULL,
  period_end TEXT NOT NULL,
  total_commission REAL NOT NULL,
  adjustment_amount REAL NOT NULL DEFAULT 0,
  net_paid REAL NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','finalized','paid')),
  finalized_at TEXT,
  paid_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (doctor_id) REFERENCES doctors(id)
);

CREATE TABLE IF NOT EXISTS doctor_settlement_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  settlement_id INTEGER NOT NULL,
  commission_id INTEGER NOT NULL,
  invoice_id INTEGER NOT NULL,
  line_item_id INTEGER NOT NULL,
  commission_amount_snapshot REAL NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (settlement_id) REFERENCES doctor_settlements(id),
  FOREIGN KEY (commission_id) REFERENCES doctor_commissions(id),
  FOREIGN KEY (invoice_id) REFERENCES invoices(id),
  FOREIGN KEY (line_item_id) REFERENCES invoice_line_items(id)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_doctor_settlement_items_commission_id
  ON doctor_settlement_items(commission_id);

CREATE TABLE IF NOT EXISTS commission_adjustments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  doctor_id INTEGER NOT NULL,
  invoice_id INTEGER NOT NULL,
  line_item_id INTEGER NOT NULL,
  adjustment_amount REAL NOT NULL,
  reason TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  linked_settlement_id INTEGER,
  FOREIGN KEY (doctor_id) REFERENCES doctors(id),
  FOREIGN KEY (invoice_id) REFERENCES invoices(id),
  FOREIGN KEY (line_item_id) REFERENCES invoice_line_items(id),
  FOREIGN KEY (linked_settlement_id) REFERENCES doctor_settlements(id)
);

CREATE INDEX IF NOT EXISTS idx_commission_adjustments_doctor_id
  ON commission_adjustments(doctor_id);

CREATE INDEX IF NOT EXISTS idx_commission_adjustments_linked_settlement_id
  ON commission_adjustments(linked_settlement_id);

-- Doctor payout ledger (separate from patient payments ledger to avoid affecting invoice math)
CREATE TABLE IF NOT EXISTS doctor_payouts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  settlement_id INTEGER NOT NULL,
  doctor_id INTEGER NOT NULL,
  amount REAL NOT NULL,
  method TEXT NOT NULL,
  payment_direction TEXT NOT NULL DEFAULT 'out',
  payment_category TEXT NOT NULL DEFAULT 'doctor_payout',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (settlement_id) REFERENCES doctor_settlements(id),
  FOREIGN KEY (doctor_id) REFERENCES doctors(id)
);

CREATE INDEX IF NOT EXISTS idx_doctor_payouts_doctor_id
  ON doctor_payouts(doctor_id);

CREATE INDEX IF NOT EXISTS idx_doctor_payouts_settlement_id
  ON doctor_payouts(settlement_id);

-- ---------------------------------------------------------------------------
-- System configuration & printer settings (non-destructive, idempotent)
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS system_configuration (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  clinic_name TEXT,
  clinic_address TEXT,
  clinic_phone TEXT,
  receipt_header_text TEXT,
  receipt_footer_text TEXT,
  currency_symbol TEXT DEFAULT 'ج.م',
  default_shift_opening_balance REAL DEFAULT 0,
  default_payment_method TEXT DEFAULT 'Cash',
  first_run_setup_completed INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS system_printer_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  paper_width TEXT DEFAULT '80mm',
  font_scale REAL DEFAULT 1.0,
  print_preview_enabled INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Generic ledger entries scaffold (for backup validation & future journaling)
CREATE TABLE IF NOT EXISTS ledger_entries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  entry_type TEXT NOT NULL,
  reference_type TEXT,
  reference_id INTEGER,
  amount REAL NOT NULL,
  direction TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
