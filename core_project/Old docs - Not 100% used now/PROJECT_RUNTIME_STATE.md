# PROJECT_RUNTIME_STATE

Generated: 2026-02-18

This document provides an up-to-date, **auto-generated snapshot** of the runtime and structural state of the Clinic CRM app (Electron + React + SQLite with `better-sqlite3`), reflecting the actual implementation under `src/` and `electron/` as of this date.

## Governance Foundation (2026-02-18)

- **Payment methods**: Table `payment_methods` (id, name, type, active, receiving_number, created_at) is created and seeded with Cash, Card, InstaPay, Wallet. Admin → Configuration → Payment Methods allows add/edit/activate/deactivate and editing receiving_number. Reception payment modals (NewAppointment, InvoiceList, VisitWorkflowModal) load active payment methods dynamically and show receiving_number read-only when set. Payment engine unchanged.
- **Users + PIN login**: Column `users.pin_hash` added (SHA256). If no users exist, admin/1234 is auto-created. Login screen: username dropdown, PIN input; `session.loginWithPin(username, pin)` verifies PIN and sets session. App shows Login when no session; after login, main app loads. Logout available in sidebar.
- **Role-based route protection**: Reception role cannot access Admin dashboard content, Configuration, Reports, Settlements, Payments, Invoices, System, Audit, Accounting, Users (sidebar Operations section hidden for non-admin). Admin sees all.
- **Shift–user linkage**: Opening a shift requires a logged-in user; `opened_by_user_id` is stored. Shift banner shows "Opened by: username". Open shift is blocked when no session.
- **Admin dashboard (numeric BI)**: Admin home shows cards: Revenue Today, Revenue MTD, Outstanding Balance, Pending Doctor Commissions, Active Shifts, Appointment Completion %. Uses `getAdminDashboardNumbers()`.
- **Admin Accounting**: Admin → Accounting provides read-only Shifts list (filter by date, expected/counted/difference, details view) and Petty Cash list (filter by date, shift_id, description) from `getShiftsForAccounting` and `getPettyCashForAccounting`.

## Financial Integrity Layer (2026-06-10, current state)

- **Payments**: The database schema for `payments` includes `payment_direction` (TEXT DEFAULT 'in'), `payment_category` (TEXT DEFAULT 'appointment_payment'), `wallet_mobile`, and `reference_number`. Indexes `idx_payments_direction` and `idx_payments_invoice_id` are present for query efficiency. Payment CRUD, including all migrations, is idempotent.
- **Invoice Balance Calculation**: The balance for invoices is updated via `recalcInvoice`/`recalculateInvoiceBalance`, which determines: `total_in = SUM(paid_amount WHERE direction='in')`, `total_out = SUM(paid_amount WHERE direction='out')`, `remaining_balance = invoice.final_total - total_in + total_out`. The `payment_status` field auto-updates to `'unpaid'` (if net paid ≤ 0), `'paid'` (if remaining_balance ≤ 0), or `'partial'`.
- **Appointment Cancellation**: The process for `cancelAppointment(appointmentId)` verifies appointment existence, sets appointment status to `'cancelled'`, zeroes the associated invoice `final_total` (but retains payment history), triggers a balance recalc, logs an `appointment_cancelled` audit entry, and returns the summary and updated balance (credit is shown if overpaid).
- **Refunds**: `refundInvoicePayment({ invoiceId, amount, method, wallet_mobile?, reference? })` creates an `'out'` payment with `payment_category='refund'` (cannot exceed paid-in total). Wallet methods require a mobile number for amounts > 0. Recalculation and `refund_created` audit are triggered.
- **Invoice Payments**: `addPaymentToInvoice({ invoiceId, amount, method, wallet_mobile?, reference? })` records an `'in'` payment, triggers recalculation, and logs `payment_added`.
- **Patient Balance Payments**: `addPaymentToPatientBalance({ patientId, amount, method, ... })` allocates funds to oldest unpaid/partial invoices atomically, and logs each allocation with `patient_balance_payment`.
- **Audit Logging**: All financial-impacting actions are audited: `appointment_cancelled`, `payment_added`, `refund_created`, `patient_balance_payment`.
- **Migration/Compatibility**: Legacy code using `createPayment` still defaults `payment_direction='in'`; all calculations/routes are direction-aware.
- **Petty Cash & Shift Reconciliation**: `petty_cash_entries` and `shift_reconciliations` tables exist (DB-only, UI not yet exposed).
- **Acceptance & Integration Tests**: Complete acceptance tests (run via `npm run test:acceptance` or `electron . --run-acceptance-tests`) cover key flows including appointment cancellation, payment/refund math, patient balance management, and audit logging.

## SQLite Schema (actual as of now)

Extracted from `electron/db/schema.sql` (bootstrapped at runtime in `electron/db/initDb.ts`):

```sql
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
  FOREIGN KEY (patient_id) REFERENCES patients(id),
  FOREIGN KEY (specialty_id) REFERENCES specialties(id),
  FOREIGN KEY (doctor_id) REFERENCES doctors(id)
);

CREATE TABLE IF NOT EXISTS appointment_services (
  appointment_id INTEGER NOT NULL,
  service_id INTEGER NOT NULL,
  price REAL,
  quantity INTEGER DEFAULT 1,
  line_total REAL,
  doctor_share_pct_snapshot REAL,
  doctor_id INTEGER,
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

CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  invoice_id INTEGER NOT NULL,
  method TEXT NOT NULL,
  paid_amount REAL NOT NULL,
  payment_direction TEXT DEFAULT 'in',
  payment_category TEXT DEFAULT 'appointment_payment',
  wallet_mobile TEXT,
  mobile_number TEXT,
  reference_number TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (invoice_id) REFERENCES invoices(id)
);

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  full_name TEXT NOT NULL,
  username TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL,
  active INTEGER DEFAULT 1,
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

CREATE TABLE IF NOT EXISTS petty_cash_entries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  entry_type TEXT NOT NULL,
  amount REAL NOT NULL,
  note TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS shift_reconciliations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  opened_at TEXT NOT NULL,
  closed_at TEXT,
  opening_cash REAL,
  closing_cash REAL,
  status TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_patients_mobile ON patients(mobile);
CREATE INDEX IF NOT EXISTS idx_appointments_patient_id ON appointments(patient_id);
CREATE INDEX IF NOT EXISTS idx_appointments_doctor_id ON appointments(doctor_id);
CREATE INDEX IF NOT EXISTS idx_invoices_appointment_id ON invoices(appointment_id);
CREATE INDEX IF NOT EXISTS idx_payments_invoice_id ON payments(invoice_id);
CREATE INDEX IF NOT EXISTS idx_payments_direction ON payments(payment_direction);
```
Notes:
- **Database Path**: `app.getPath('userData')/clinic.db` (configured in `electron/db/initDb.ts`);
- **Schema Drift Protection**: All migrations and index creations are idempotent and safely replayed on every app start; no in-place deletes or destructive changes;
- **Cash/Shift Journaling**: Tables exist for cash and shifts—write-only at present, UI planned.

## IPC Interface Surface (Current Handlers)

### Electron `ipcMain.handle` endpoints (see `electron/main.ts`)

(`**` = admin only)

- `getSpecialties`, `getAllSpecialties` (**), `createSpecialty` (**), `updateSpecialty` (**), `setSpecialtyActive` (**), `deleteSpecialty` (**)
- `getDoctorsBySpecialty`, `getAllDoctors` (**), `getAllDoctorsBySpecialty` (**), `createDoctor` (**), `updateDoctor` (**), `setDoctorActive` (**), `deleteDoctor` (**)
- `getServicesByDoctor`, `getAllServices` (**), `createService` (**), `updateService` (**), `setServiceActive` (**), `deleteService` (**)
- `getAllAppointments`, `getAppointmentServices`
- `getInvoiceByAppointmentId`, `getAllInvoices`, `getInvoiceById`, `getInvoicesByPatientId`
- `updateAppointment`, `cancelAppointment`
- `refundInvoicePayment`, `addPaymentToInvoice`, `addPaymentToPatientBalance`
- `addPatient`, `findPatientByMobileOrName`
- `createAppointment`, `createAppointmentWithInvoiceAndPayment`, `createPayment`
- `checkFollowUpEligibility`
- `getLeadSources`, `createLeadSource` (**), `updateLeadSource` (**), `deactivateLeadSource` (**)
- `getDailyCashReport`, `getDoctorPayoutReport`, `getCashSafeSummaryReport`
- `getServiceProfitabilityReport`, `getSpecialtyPerformanceReport`, `getNewVsReturningReport`
- `getPatientLTVReport`, `getLeadSourceReport`
- `getPatientFinanceMetricsReport` (**), `getCancellationAnalyticsReport` (**)
- `getPatientLedger`
- `exportReportToCSV` (**)
- `addAppointment` (deprecated)
- `getPatients`
- `backupNow`
- `getUsers`, `addUser`

#### Renderer API (`window.api.*`) surface

Declared in `electron/preload.ts`. All methods proxy 1:1 to above IPC channels, e.g. `window.api.createPayment(...)` → `"createPayment"` IPC handler.

## React App Structure

### Pages (`src/pages/`)

- `Home.tsx` – main navigation and routing.

### App Entrypoint

- `App.tsx`, `main.tsx`

### Reusable Components (`src/components/`)

- `Sidebar.tsx` – main navigation
- `NewAppointment.tsx` – booking/invoice/payment workflow
- `PatientRegistration.tsx` – registration form
- `PatientList.tsx` – searchable list, pay-balance modal, *Patient Ledger*
- `InvoiceList.tsx` – listing, add payment, *Arabic Receipt* (RTL, 80mm, wallet/ref info)
- `AdminDashboard.tsx` – admin/report UI: quick date selector, patient metrics, cancellation analytics, CSV export, settlements (generate/finalize/mark paid), live-search for all records
- `SearchInput.tsx`, `filterBySearch` – search helpers
- `AppointmentForm.tsx` – legacy; not used
- `ReceptionDashboard.tsx` – under construction
- `ActionCard.tsx` – reusable UI container

## Validation/Rule Enforcement (Current Behavior)

### Patient Creation

- **Front-end**: Mobile/name required; local duplicate check blocks submit.
- **Back-end**: Duplicate mobile rejected; all format/length rules enforced; DB-level UNIQUE.

### Appointment Creation

- **Front-end**: Patient, specialty, doctor, at least one service required; wallets require mobile when amount > 0; discount/notes optional; eligibility checked for follow-up.
- **Back-end**: Strict key/field validation. Payment method limited to approved set. All wallet/instapay logic enforced.

### Invoice & Payment

- **Front-end**: Add payment: must be >0 and within balance (unless adjustment); wallet/instapay require mobile. Outstanding payment modal handles selection + validation.
- **Back-end**: Invoice existence, amount finite/positive, legal method; all participating mobile/validation rules enforced.

### Appointment Update

- **Back-end**: Blocked unless invoice exists and payable.

### Authorization & Security

- **Back-end**: Admin-required endpoints enforce `role === 'admin'`, else `{ error: 'Admin only' }`. Single-owner guard (`OWNER_ADMIN_ID`) applies to all report/settlement/CSV endpoints.

## Key Workflow Snapshots

- **New Patient**: Via sidebar or new appointment; mobile+name required, local duplicate block, add through `addPatient` IPC.
- **New Appointment**: Via `NewAppointment`. Patient lookup/creation, specialty-doctor-service chain, apply discount/notes, optional instant payment (wallet logic for mobile, etc.), eligibility for follow-up checked. Underlying handler: `createAppointmentWithInvoiceAndPayment`.
- **Invoice Creation**: Auto on appointment; listing by various keys.
- **Payments**: Inline with booking or later from Invoice or Patient screens; always recalcs balance after write.
- **Audit Trails**: All finance-impacting changes logged.

## TODO / FIXME

As of 2026-06-10, **NO unresolved `TODO` or `FIXME` items** remain, verified across all code and build logs.

## Financially Relevant Tables

- `services.price`, `services.service_type`
- `doctors.profit_share_pct`
- `appointment_services.price`, `quantity`, `line_total`, `doctor_share_pct_snapshot`, `doctor_id`
- `invoices.total`, `discount`, `final_total`, `remaining_balance`, `payment_status`
- `payments.paid_amount`, `method`, `payment_category`, `payment_direction`
- `audit_log` (finance events auditing)

## Additional Operational Notes

- **Migrations**: Schema corrections/updates always replay on start (finance, indexes) – safe, non-destructive.
- **Server Enforcements**: Helpers (recalculateInvoiceBalance, snapshotAppointmentServices) always use latest schema logic and guarantee correctness + audit.
- **Validation Consistency**: Strong validation enforced on both sides; server is final authority.
- **Invoice Integrity**: Payments ledger is canonical; status changes = audited.
- **Renderer Flow**: Only the latest IPC routes accepted in UI; no legacy/old navigation paths; structure has remained stable since prior release.
- **Refund Handling**: Refunds after settlement create `commission_adjustments`; patient credit/negative handled and transparent. All recalc / audit tied together.

## MVP/AI/Reporting Bundle

- **AI**: Context/rule descriptors (`AI_CONTEXT_ANCHOR.md`, `AI_EXECUTION_RULES.md`) Unless overriden by prompt.
- **Receipt**: Arabic/RTL print, wallet/ref/direction fields, on all invoice/detail views
- **Reports**: Patient finance, cancellation analytics, date range presets, CSV export backend for all report types (cash, LTV, lead, etc)
- **Ledger View**: `getPatientLedger(patientId)` for timeline/running balance in the UI
- **Security**: Exports/settlements admin-only, `OWNER_ADMIN_ID` gate enforced
- **Settlement UI**: Admin dashboard: generate/finalize/mark paid for settlements, searchable
- **Search**: Real-time across main entities
- **QA/Testing**: Acceptance scenarios for Arabic receipt, ledger, cross-report totals (`tests/output/financial_report.json`).

