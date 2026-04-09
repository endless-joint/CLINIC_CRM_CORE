Document generated from conversation on: 2026-02-26

---

# Clinic CRM — Authoritative Technical Context Document

---

# 1. Project Summary

Clinic CRM is an **offline-first desktop clinic management system** built with **Electron (main process), React (renderer), and SQLite (better-sqlite3)**. It targets **small medical centers and polyclinics**, with primary users being **clinic owners (admin) and reception/cashier staff**. The system is designed around a **financial-integrity-first philosophy**, ensuring atomic transactions, deterministic database initialization, strict validation enforcement, and shift-based cash control. It operates fully offline with no server dependency and emphasizes reception-first workflow efficiency and financial correctness over feature breadth.

---

# 2. Architecture Overview

## 2.1 Technology Stack

- Desktop framework: Electron  
- Renderer: React  
- Database: SQLite  
- Driver: better-sqlite3 (synchronous)  
- IPC: Electron `ipcMain.handle` + preload bridge  
- Fully offline (no external APIs discussed)

---

## 2.2 Process Model

### Electron Main Process

Primary authority layer.

Responsibilities:
- Database initialization and migrations  
- Enforcing `PRAGMA foreign_keys = ON`  
- Financial logic execution  
- Transaction boundaries (`db.transaction`)  
- Validation enforcement  
- Integrity validation at boot  
- Audit logging  
- Shift lifecycle control  
- IPC handlers  

All financial writes occur exclusively in the main process.

---

### Preload Layer

File:
```
electron/preload.ts
```

Responsibilities:
- Expose limited `window.api.*` methods  
- No direct DB access in renderer  
- Structured response contracts `{ success, error }`  
- Prevent raw SQL exposure  

---

### Renderer (React)

Files referenced:
```
src/components/ShiftBanner.tsx
src/components/ReceptionDashboard.tsx
src/components/VisitWorkflowModal.tsx
src/types/preload.d.ts
```

Responsibilities:
- UI rendering  
- Form submission  
- Error display  
- Role-based rendering  
- Arabic toggle (partial)  
- Shift status display  

Renderer performs no financial computation.

---

## 2.3 Database Initialization & Migration

Primary files:
```
electron/database.ts
electron/db/initDb.ts
electron/main.ts
```

Initialization guarantees:

- `PRAGMA foreign_keys = ON`  
- All required tables exist  
- Column existence validation  
- Migration from legacy `active` → `is_active` in `payment_methods`  
- Seed payment methods when table empty  
- Ensure at least one admin exists  
- Deterministic boot (no manual DB reset required)  

Integrity validation performed via:
```
validateDatabaseIntegrity()
```

Failure prevents app startup.

---

# 3. Data Model and Schema

## 3.1 Core Tables

### users

Columns (stated or inferred from validation):
- id  
- username (unique)  
- password_hash  
- role  
- pin / pin_hash (optional)  
- active flag  

Invariants:
- username unique  
- at least one admin required  

---

### payment_methods

Canonical schema:
```
id
name (unique, case-insensitive)
is_active
created_at
(optional) type
(optional) receiving_number
```

Migration rule:
```
UPDATE payment_methods
SET is_active = COALESCE(active, 1)
WHERE is_active IS NULL
```

Invariant:
- `is_active` is single source of truth  
- Duplicate names rejected  
- Deactivated methods unusable  

---

### patients

Columns: Not fully specified  
Used in:
- appointment linkage  
- balance allocation  

Not stated / verify in repo: unique constraints or identity rules.

---

### appointments

Columns:
- id  
- patient_id  
- status (implied)  
- Linked to invoices  

---

### invoices

Columns:
- id  
- appointment_id  
- final_total  
- remaining_balance  
- payment_status (unpaid | partial | paid)  

Invariant:
```
remaining_balance =
  final_total
  - SUM(payments where direction='in')
  + SUM(payments where direction='out')
```

---

### payments

Columns:
- id  
- invoice_id  
- method  
- paid_amount  
- payment_direction ('in' | 'out')  
- shift linkage  

Used for:
- Standard payments (direction = in)  
- Refunds (direction = out)  

---

### shifts

Columns:
- id  
- status (open | closed)  
- opened_at  
- closed_at  

Invariant:
- Only one open shift allowed  

---

### shift_closures

Stores:
- counted amount  
- mismatch amount  

---

### petty_cash_transactions

Linked to:
- shift_id  
- amount  
- description (implied)  

---

### audit_logs

Tracks:
- financial changes  
- shift events  
- user actions  

---

## 3.2 Indexes and Constraints

Confirmed:
- Unique username  
- Unique payment method name  
- Foreign keys enabled  

Not stated / verify:
- Explicit indexes  
- Cascade rules  

---

# 4. Core Workflows

## 4.1 New Patient

Flow:
1. Renderer submits patient data  
2. IPC handler creates record  
3. DB: insert into patients  

Tables:
- patients  

Validation:
- Backend enforced  
- Duplicate logic not specified  

---

## 4.2 New Appointment

Flow:
1. Create appointment  
2. Automatically create invoice  
3. Set:  
   - final_total  
   - remaining_balance = final_total  
   - payment_status = unpaid  

Tables:
- appointments  
- invoices  

Wrapped in transaction.

---

## 4.3 Add Payment

Flow:
1. Validate shift open  
2. Validate method active  
3. Validate amount > 0  
4. Prevent overpayment  
5. Insert payment (direction='in')  
6. Recalculate invoice  
7. Update payment_status  
8. Audit log entry  

Tables:
- payments  
- invoices  
- shifts  
- audit_logs  

Wrapped in transaction.

---

## 4.4 Refund

Flow:
1. Validate shift open  
2. Validate refund ≤ total paid  
3. Insert payment (direction='out')  
4. Recalculate invoice  
5. Update payment_status  
6. Audit log entry  

Tables:
- payments  
- invoices  
- audit_logs  

Atomic transaction.

---

## 4.5 Cancel Appointment

Mentioned but details not fully described.  
Not stated / verify in repo: cancellation effects on invoice.

---

## 4.6 Patient Balance Allocation

Mentioned conceptually (patient credit).  
Not fully specified in schema description.  
Not stated / verify in repo.

---

## 4.7 Shift Open

Flow:
- Insert into shifts  
- Audit log  
- Transaction wrapped  

---

## 4.8 Shift Close

Flow:
1. Validate shift open  
2. Insert shift_closure  
3. Compare counted amount  
4. Record mismatch  
5. Update shift status  
6. Audit log  

Transaction wrapped.

---

## 4.9 Petty Cash

Flow:
1. Validate shift open  
2. Insert petty_cash_transaction  
3. Audit log  

Transaction wrapped.

---

## 4.10 Settlement

Referenced but not deeply described.  
Not stated / verify in repo.

---

# 5. Validation and Rule Enforcement

## 5.1 Backend Validations (Authoritative)

Errors enforced:

- SHIFT_NOT_OPEN  
- SHIFT_ALREADY_CLOSED  
- INVALID_PAYMENT_METHOD  
- USER_EXISTS  
- USER_INACTIVE  
- INVALID_PIN  
- Overpayment rejection  
- Over-refund rejection  
- Negative amount rejection  

No silent fallbacks.

---

## 5.2 Frontend Validations

- Required fields  
- Basic formatting  
- PIN numeric enforcement  

No financial trust in frontend.

---

# 6. Security and Authorization

## 6.1 Role Model

Roles:
- admin  
- reception  

Admin-only:
- User management  
- Payment method management  
- System governance  

Reception:
- Operational workflows  

Authorization enforced in backend IPC.

---

## 6.2 Authentication

- Username + password (hashed)  
- Optional PIN  
- Inactive user blocked  
- Structured login errors  

Not stated / verify:
- Session persistence mechanism  
- Encryption at rest  

---

## 6.3 OWNER_ADMIN_ID

Mentioned conceptually.  
Not stated / verify in repo for implementation details.

---

# 7. Financial Integrity & Audit

## 7.1 Atomicity

All financial write paths wrapped with:

```
db.transaction()
```

Includes:
- addPaymentToInvoice  
- refundInvoicePayment  
- openShift  
- closeShift  
- addPettyCashTransaction  
- appointment + invoice creation  

---

## 7.2 Payment Direction Semantics

- `in` → money received  
- `out` → refund  

Balance recalculated using directional sums.

---

## 7.3 Audit Logging

Logged events:
- Shift open/close  
- Payment  
- Refund  
- Petty cash  

Not stated / verify:
- Log retention policy  

---

## 7.4 Acceptance Tests

File referenced:
```
tests/financial/financialIntegrityTest.ts
```

Covers:
- Duplicate payment method rejection  
- Duplicate user rejection  
- Inactive login rejection  
- Invalid payment method rejection  
- Transaction rollback behavior  
- Double shift close rejection  

Outputs:
```
PHASE1_BACKEND_INTEGRITY_OUTPUT.json
PHASE2_DEBUG_SIMULATION_REPORT.json
```

---

# 8. IPC and Renderer API Surface

IPC handled via:
```
ipcMain.handle(...)
```

Renderer access:
```
window.api.*
```

Endpoints (inferred from workflows):
- login  
- createUser  
- deactivateUser  
- getPaymentMethods  
- createPaymentMethod  
- setPaymentMethodActive  
- openShift  
- closeShift  
- addPaymentToInvoice  
- refundInvoicePayment  
- addPettyCashTransaction  
- createAppointmentWithInvoiceAndPayment  

Admin-only endpoints:
- User management  
- Payment method management  

Exact handler names: Not fully enumerated in conversation — verify in repo.

---

# 9. Testing and QA

Test types discussed:
- Financial integrity tests  
- Acceptance simulation tests  
- Edge-case abuse testing  
- Crash mid-transaction simulation  

How to run: Not specified — verify in repo.

Coverage:
- Backend logic  
- Transaction safety  
- Validation enforcement  

Not stated:
- UI test coverage  
- E2E automation  

---

# 10. UI/UX Notes

## 10.1 Philosophy

- Reception-first workflow  
- Shift visibility banner  
- Payment clarity  
- Structured error messages  
- Offline-first  

---

## 10.2 Arabic & RTL

Current:
- Sidebar localized  
- Full Arabic not complete  
- Full RTL not complete  
- Arabic receipts planned  

Pending:
- Full UI translation  
- RTL enforcement  

---

## 10.3 Known UX Issues

- Admin logout missing  
- Users page visibility issues  
- Petty cash UI not fully exposed  
- Payment method UI inconsistencies  
- Button wrapping layout issue  
- Some English labels remain  

---

# 11. Operational Notes and TODOs

- Full Arabic localization  
- RTL enforcement  
- Admin logout in admin view  
- UI polish  
- Petty cash UI exposure  
- Users page fixes  
- Concurrency stress testing  
- Schema version tracking not mentioned  
- Backup/export not mentioned  
- Encryption at rest not mentioned  

---

# 12. Risks and Unknowns

- No explicit encryption at rest  
- No session persistence documentation  
- No explicit schema version table mentioned  
- No automated migration versioning stated  
- No external integration described  
- No reporting/export layer documented  
- No performance benchmarking mentioned  
- No backup strategy documented  

All require verification in repo.

---

# 13. Appendix

## Referenced File Paths

```
electron/database.ts
electron/main.ts
electron/preload.ts
electron/db/initDb.ts
src/components/ShiftBanner.tsx
src/components/ReceptionDashboard.tsx
src/components/VisitWorkflowModal.tsx
src/types/preload.d.ts
tests/financial/financialIntegrityTest.ts
```

---

## Key SQL Snippet (Migration)

```sql
UPDATE payment_methods
SET is_active = COALESCE(active, 1)
WHERE is_active IS NULL;
```

---

## Glossary

- Shift: Daily cashier session  
- Payment Direction: Financial polarity (in/out)  
- Remaining Balance: Invoice outstanding amount  
- Petty Cash: Shift-level small expense  
- Settlement: End-of-shift financial reconciliation  
- Integrity Validation: Boot-time schema enforcement  

---

# How to Use This Document

To enable a full automated evaluation:

Collect:
- Complete repository tree  
- IPC handler list  
- Full SQLite schema dump  
- Test run outputs  
- Integrity validator output  
- Screenshots of Admin and Reception UI  
- Shift lifecycle logs  
- Sample DB file  
- Financial test logs  

