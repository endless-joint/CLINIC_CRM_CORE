# Clinic CRM — Living Architecture

## Project overview
**Last updated:** 2026-04-04.

Offline-first **polyclinic reception + admin ERP** (Egypt): patient registry, same-day queue, appointments, invoicing, payments, shift drawer, doctor commission settlements, reports, backup/restore. **Arabic-first UX**, English secondary. **Deployment**: desktop **Electron** app per workstation; **SQLite** database under `app.getPath('userData')/clinic.db` (no central server). **Users**: reception (daily ops) and **admin** (CRUD, reports, configuration, settlements); staff authenticate with **PIN** (`users.pin_hash`, SHA256).

## Tech stack and architecture
| Layer | Role |
|--------|------|
| **Renderer** (`src/`) | React 18 + TypeScript + Vite + Tailwind 4. **No direct DB**; all writes via `window.api` (IPC). |
| **Preload** (`electron/preload.ts`) | `contextBridge.exposeInMainWorld('api', …)` — typed surface for renderer. |
| **Main** (`electron/main.ts`) | Window lifecycle, IPC handlers, delegates to `database.ts` / services. |
| **Data** (`electron/database.ts`) | **Single authority** for business logic and **all DB writes** (better-sqlite3). |
| **Schema** (`electron/db/schema.sql`, `initDb.ts`) | Baseline tables + **incremental migrations** (ALTERs, extra tables: shifts, payment_methods, wallet, settlements, etc.). |

**Build**: `build:electron` → `dist/` (renderer) + `dist-electron/main.js` + preload; full `npm run build` adds **electron-builder** (no custom builder manifest in repo — defaults).

## Core business rules (non-negotiable)
- **Writes**: only main process / `database.ts`. Renderer is **read/query** via IPC.
- **Money movement**: prefer **`db.transaction()`** for multi-step financial updates; after inserts that affect an invoice, **`recalculateInvoiceBalance()`** (and related status) must stay consistent with the ledger.
- **Invoice truth**: **`invoice_line_items`** hold priced snapshots; invoice header is aggregate. Changing **`services_master`** must not rewrite old lines.
- **Payments**: **`payment_direction`** `'in'` = received, `'out'` = refund/outflow; **`remaining_balance`** derives from **in − out** vs **`final_total`**; statuses include **unpaid / partial / paid / overpaid** (overpay allowed). **No product “wallet” in UI** (`FEATURE_WALLET = false`) — backend wallet tables/APIs still exist for tests/history.
- **Refunds**: payment row with **`payment_direction = 'out'`**, category **`refund`**. Cancellation path **zeros `final_total`** while preserving payment history where applicable.
- **Payment methods**: names validated against **`payment_methods`** with **`is_active = 1`** (`isActivePaymentMethodName`). **`createPaymentEntry`** enforces alignment with that table.
- **Shifts**: **exactly one open shift** at a time; **`addPaymentToInvoice` requires an open shift** (`SHIFT_NOT_OPEN` otherwise). Drawer math uses cash payments (direction-aware), refunds, and **petty cash** in/out. Closed shifts are **locked** (no further mutations tied to that shift).
- **Audit**: meaningful financial / shift actions should continue to go through **`writeAuditLog`** as today.

## Data model summary (plain language)
- **Organization**: `specialties` → `doctors` → catalog **`services`** (per doctor/specialty pricing). **`services_master`** is the billing catalog for **line items**.
- **Patients**: `patients` (mobile unique, demographics, lead source). **`lead_sources`** optional lookup.
- **Visits**: `appointments` + `appointment_services` (junction; legacy alongside line-item model).
- **Money**: `invoices` (1:1 `appointment_id`) → **`invoice_line_items`**, **`payments`** (shift_id when column exists), **`doctor_commissions`** per line.
- **Payroll**: `doctor_settlements` → `doctor_settlement_items`; **`commission_adjustments`**; **`doctor_payouts`** (separate from patient ledger).
- **Ops**: `shifts`, `shift_closures`, `petty_cash_transactions`, `cash_mismatch_alerts`, `admin_override_audit`.
- **Config**: `system_configuration` (clinic header, currency, defaults), **`system_printer_settings`**. **`payment_methods`** seeded (Cash, Card, Transfer, InstaPay, Smart Wallet).
- **Scaffold / legacy**: `ledger_entries`; **`patient_wallet` / wallet transactions** (backend + tests; UI gated).

## Feature status
| Area | Status |
|------|--------|
| Reception queue, patient search, visit modal (pay + receipt) | **Working** |
| Walk-in booking (`BookingStepperModal`, 5-step horizontal stepper; replaces `NewAppointment.tsx`) | **Working** |
| Inline patient registration from booking stepper | **Working** |
| Shifts (open/close, petty cash, closure receipt, alerts) | **Working** |
| Invoices, partial/overpay, refunds, cancellation | **Working** (per tests + code paths) |
| Admin reports (many kinds), CSV export, settlements UI | **Working** (large surface area — regressions possible) |
| Doctor commission generation/settlement/payout | **Working** with **gaps** (see tests) |
| Backup / restore, validation | **Working** (integrity scenarios run; noisy `validateBackupFile` log on intentional bad file) |
| Patient wallet in product | **Hidden** (`FEATURE_WALLET`); backend present |
| Bilingual UI | **Partial** — only some screens (see below) |
| `addAppointment` / legacy IPC | **Exposed in preload**; prefer **`createAppointment` / `createAppointmentWithInvoiceAndPayment`** in new code |

## Component map (src)
- **`App.tsx`** — DB ready gate, session load, **LocaleProvider only after login**, global number-input wheel guard.
- **`pages/Home.tsx`** — View switcher: reception vs admin; **reception users blocked** from `AdminDashboard`; shortcuts (Ctrl+N, Ctrl+Shift+P, Ctrl+F).
- **`Sidebar.tsx`** — Nav, **AR/EN toggle**, **logout blocked if shift open** (client-side check).
- **`Login.tsx`** — PIN login; **outside LocaleProvider** (English-ish only).
- **`ReceptionDashboard.tsx`** — Today’s queue, KPI, opens **VisitWorkflowModal** / **ReceptionPatientActionsModal** (`FEATURE_RECEPTION_ACTIONS`). Owns **`walkInPrefillPatient`** state and passes **`onBookAppointment`** to **ReceptionPatientActionsModal**.
- **`SmartPatientSearch.tsx`** — Search + localized strings; drives queue actions.
- **`VisitWorkflowModal.tsx`** — Payment entry + receipt path for a visit.
- **`BookingStepperModal.tsx`** — 5-step walk-in booking stepper (Patient → Specialty → Doctor → Services → Payment). Accepts **`prefillPatient`** prop. Inline patient mini-registration via **`addPatient`** IPC. Appointment datetime picker defaults to now. Simple + advanced billing modes. Eager-loads payment methods on open. Used by **ReceptionDashboard** (Walk-in button) and **ReceptionPatientActionsModal** (Book Appointment).
- **`ReceptionPatientActionsModal.tsx`** — Quick actions when `FEATURE_RECEPTION_ACTIONS`. **`onBookAppointment`** prop replaces **`onNavigate`** for the booking flow.
- **`ShiftBanner.tsx` / `ShiftControlPanel.tsx` / `ShiftClosureReceipt.tsx`** — Shift lifecycle and closure UX.
- **`PatientRegistration.tsx` / `PatientList.tsx`** — CRUD-lite for patients.
- **`InvoiceList.tsx`** — Invoice browse + links out.
- **`ReceptionAppointments.tsx`** — Reception-facing appointment list view.
- **`AppointmentListShared.tsx`** — Shared/historical appointment table patterns (not primary queue).
- **`AdminDashboard.tsx`** — Tabs: specialties, doctors, services, users, **many reports**, settlements, payments, invoices, system, audit, configuration, accounting; XLSX export; backup UI.
- **`AdminPayments.tsx` / `AdminInvoices.tsx` / `AuditLogViewer.tsx`** — Focused admin subscreens.
- **`SearchInput.tsx` / `ModalOverlay.tsx` / `ActionCard.tsx` / `ErrorBoundary.tsx`** — Shared UI primitives.

## Bilingual architecture
- **`LocaleContext.tsx`**: default **`ar`**, `direction` **`rtl` | `ltr`**, `setLocale`, **`t(key, messages)`** with inline **`Record<key, { en, ar }>`** per component.
- **Coverage today**: **`Sidebar`**, **`SmartPatientSearch`** — rest of app largely **English or hardcoded strings** (e.g. admin report labels, many toasts).
- **Login** screen is **not** wrapped in `LocaleProvider`.

## Known issues and parked items
- **Financial integrity harness** (`npm run test:financial`): **37 / 40 scenarios PASS** (last run). **FAIL**: (17) *refund after finalized settlement* — no negative **`commission_adjustments`** row found; (19) **outstanding commission report** vs **`getDoctorFinancialSummary`** mismatch; (38) **invalid payment method** — test observes **acceptance** (`INVALID_PAYMENT_METHOD` not returned — investigate shift/test ordering vs validation). Wallet sub-scenarios **PASS** with “wallet_disabled” notes when `FEATURE_WALLET` is false.
- **`isActivePaymentMethodName` / `addPaymentToInvoice`** log **verbose console** lines in production paths.
- **Session**: **`clearCurrentUserSession`** does **not** enforce shift closure — enforcement is **UI-only** in `Sidebar` today.
- **Fresh DB (Option A delete)** causes app not to launch — no admin user seeded on first init. Needs a default admin seed in **`initDb.ts`**. **PARKED.**
- **`BookingStepperModal`** submit payload typed as **`Record<string, unknown>`** — **`tsc`** reports type looseness, not a runtime error. Low priority cleanup.
- **Dead file note**: **`AppointmentForm.tsx`** is **not in repo**; **`addAppointment`** IPC remains in preload for legacy callers.

## Dead / deprecated
- **`NewAppointment.tsx`**: deleted and replaced by **`BookingStepperModal.tsx`**.

## Cursor operating rules
- Treat **`database.ts`**, **`schema.sql`**, and **migrations** as contracts: **no casual column drops/renames**. **Ledger / payment / shift** code in `database.ts` is **in-scope only when the task explicitly requires it** — pair changes with **`test:financial`** (and treat new failures as blockers).
- Prefer **one coherent change set** per task; **read this file** when joining the project; **update this file** when you change **architecture, invariants, or test status** meaningfully.
- **Financial or shift behavior**: verify against **`tests/financial/financialIntegrityTest.ts`** and real shift rules before shipping.
- Match existing **IPC + preload** patterns; keep **renderer free of DB credentials**.
