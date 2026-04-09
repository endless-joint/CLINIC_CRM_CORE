# Clinic CRM — Full Audit Report

**Generated:** 2026-02-26  
**Scope:** Electron + React + SQLite (better-sqlite3), read-only audit.

---

## Executive Summary

- **Repo:** clinic-crm (npm, package-lock.json), main entry `dist-electron/main.js`.
- **DB path at runtime:** `app.getPath('userData') + '/clinic.db'` (e.g. `%APPDATA%/clinic-crm/clinic.db` on Windows).
- **Architecture:** Main process holds SQLite and IPC handlers; renderer uses `window.api.*` via preload; session and role-based access (Admin vs Reception).
- **Tests:** Acceptance (5/5 passed). Financial integrity: 36/42 passed, 6 failed (multi payment methods, refund/settlement edge cases, invalid payment method accepted).
- **Lint:** ESLint reported 23 errors and 7 warnings (no-explicit-any, unused vars, prefer-const, unused eslint-disable, react-hooks deps).
- **Security:** npm audit reported 12 vulnerabilities (0 critical, 8 high, 4 moderate). Notable: xlsx (high, direct), electron-builder/tar/rollup/minimatch (high), Electron ASAR bypass (moderate).

---

## Findings

### Architecture

- **Stack:** Vite + React 18 + TypeScript, Electron 30, better-sqlite3. Single BrowserWindow, preload exposes a single `api` object.
- **Entry:** `electron/main.ts` registers all IPC handlers inside `createWindow()`; DB is initialized in `app.whenReady()` before window creation. Acceptance and financial tests run in headless mode and exit.
- **Session:** In-memory current user; PIN/login via `session.loginWithPin`; `requireAdmin()` used for ~35 handlers (specialties, doctors, services, lead sources, payment methods, settlements, audit, accounting, users, system config).

### Database

- **Schema:** `electron/db/schema.sql` defines 21 tables (specialties, doctors, services, services_master, lead_sources, patients, appointments, appointment_services, invoices, invoice_line_items, doctor_commissions, payments, users, audit_log, doctor_settlements, doctor_settlement_items, commission_adjustments, doctor_payouts, system_configuration, system_printer_settings, ledger_entries). Additional tables (shifts, shift_closures, petty_cash_transactions, payment_methods, patient_wallet_transactions, etc.) and indexes are created in `initDb.ts` via migrations.
- **Foreign keys:** `PRAGMA foreign_keys = ON` in schema and initDb.
- **DB checks:** Live PRAGMA/table count not run against a real DB (better-sqlite3 built for Electron; no fixture DB in tests). Static parse: 24 tables in schema, 5 explicit indexes in schema; initDb adds more (e.g. idx_appointments_patient_id, idx_payments_invoice_id).

### IPC

- **Handlers:** 90+ `ipcMain.handle` registrations in `electron/main.ts`. Full list in `static_summary.json` and `ipc_surface.csv`.
- **Preload:** `window.api` exposes 1:1 invoke wrappers plus `wallet.*`, `session*`, `backup*`, `onAppDbReady`, `onShiftEvent`, `onAdminAlertCashMismatch`.
- **Admin-only:** Handlers that call `requireAdmin()` before proceeding are documented in `ipc_surface.csv` (admin_only=true). addPettyCashTransaction is admin-gated only when `admin_override` is true.

### Financial Integrity (Behavioral)

| Function | File | Summary |
|----------|------|--------|
| **recalcInvoice(invoiceId)** | electron/database.ts | Alias for `recalculateInvoiceBalance(invoiceId)`. No direct FS/network. |
| **recalculateInvoiceBalance(invoiceId)** | electron/database.ts | Reads payments (direction-aware), computes net paid, updates `invoices.remaining_balance` and `payment_status`; writes audit_log on status change. DB only. |
| **refundInvoicePayment(payload)** | electron/database.ts | Requires open shift; validates amount ≤ paid balance and active payment method; creates payment with direction `out`, category `refund`; optional commission adjustments; audit `refund_created`. DB only. |
| **addPaymentToInvoice(payload)** | electron/database.ts | Requires open shift; creates `in` payment via `createPaymentEntry` (which calls `recalculateInvoiceBalance`); may trigger doctor commissions if invoice becomes paid; audit `payment_added`. DB only. |
| **addPaymentToPatientBalance(payload)** | electron/database.ts | Allocates amount to oldest unpaid/partial invoices in a transaction; creates payments and audit `patient_balance_payment`. No shift check. DB only. |
| **cancelAppointment(appointmentId)** | electron/database.ts | Sets appointment status to `cancelled`; zeros invoice total/discount/final_total; calls `recalculateInvoiceBalance` and doctor commission recalc; audit `appointment_cancelled`, `invoice_voided_due_to_cancellation`. DB only. |

**Flags:** No direct filesystem or network calls in these functions; all go through getDB() and writeAuditLog().

### Security

- **npm audit:** 8 high, 4 moderate. High: xlsx (direct, prototype pollution + ReDoS), electron-builder/app-builder-lib/tar (path traversal / race), rollup (arbitrary file write), minimatch (ReDoS). Moderate: Electron ASAR bypass, esbuild (dev server), ajv ReDoS.
- **Recommendation:** Upgrade xlsx to ≥0.19.3 if possible (audit reports no fix for current range); plan Electron and electron-builder major upgrades; run `npm audit fix` where non-breaking.

### Tests

- **Acceptance:** `npm run test:acceptance` — 5 passed, 0 failed.
- **Financial:** `npm run test:financial` — 36 passed, 6 failed:
  - Multi Payment Methods: expected paid, got partial (single payment recorded).
  - Refund after multi service invoice: expected partial, got paid (refund not reflected in balance).
  - Doctor settlement generation: invoice expected paid, remained unpaid.
  - Refund after settlement creates adjustment: no negative commission_adjustments row.
  - Outstanding balance validation: report vs doctor summary inconsistent.
  - Cannot pay with invalid method: expected rejection, payment accepted.
- **Note:** validateBackupFile threw "file is not a database" during financial test run (non-fatal). No `npm test` script; only test:acceptance and test:financial.

### Documentation & UX

- **Present:** AI_CONTEXT_ANCHOR.md (architecture, financial model, paths). PROJECT_RUNTIME_STATE.md (governance, financial layer, schema snapshot). No AI_EXECUTION_RULES.md found. No project root README.
- **Missing:** README (install, run, test, backup/restore). Dedicated install/run/test/backup/restore docs. Environment (Node/Electron) and build prerequisites.

---

## Actionable Recommendations

1. **Financial tests:** Fix 6 failing scenarios (multi-method payment handling, refund/settlement adjustment, invalid payment method validation) and re-run test:financial.
2. **Lint:** Address ESLint errors (replace `any`, remove unused vars/disables, use const where appropriate) and consider fixing react-hooks/exhaustive-deps and react-refresh warnings.
3. **Security:** Prioritize xlsx upgrade or replacement; schedule Electron and electron-builder upgrades; run npm audit fix for non-breaking updates.
4. **Docs:** Add README with install, run, test, and backup/restore; optionally add AI_EXECUTION_RULES.md and environment notes.
5. **DB checks:** If desired, add a small Node script using system SQLite3 CLI or a read-only DB open (e.g. in CI with Electron’s Node) to run PRAGMA and table count against a fixture DB.

---

## Next Steps

- Run financial integrity tests after code fixes and confirm all 42 scenarios pass.
- Re-run npm audit after dependency updates and document remaining exceptions.
- Introduce a minimal README and link it from AI_CONTEXT_ANCHOR.md.

---

## Artifacts in audit-output/

| File | Description |
|------|-------------|
| cursor_full_report.md | This report |
| static_summary.json | File tree summary, package info, IPC list, schema objects, TODOs, ESLint summary |
| test_report.json | Acceptance + financial test results and failure summary |
| db_checks.json | Schema-derived table/index list and PRAGMA note |
| ipc_surface.csv | IPC channel, file, admin_only, renderer proxy, primary tables |
| npm_audit.json | Full npm audit output |
