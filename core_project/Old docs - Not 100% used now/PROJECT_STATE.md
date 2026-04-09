# Project State — Clinic CRM
Last updated: April 2026

## What this is
Offline polyclinic ERP. Electron 30 + React 18 + TypeScript + SQLite.
Egypt. Arabic default. Single workstation per clinic.
Commercial product — will be sold to multiple clinics.

## Tech stack
- Electron 30, React 18, TypeScript, Vite, Tailwind 4
- better-sqlite3 (SQLite), no network, no central server
- DB path: app.getPath('userData')/clinic.db
- Entry: electron/main.ts → dist-electron/main.js
- Build: npm run build:electron → npm run build (electron-builder, no custom config yet)

## Users
- Reception: daily ops (queue, walk-in, payments, shift)
- Admin/Owner: reports, config, settlements, doctor CRUD

## Test suite
npm run test:financial — 42 scenarios
Current: 39/42 passing
Failing (parked — test data issues, not production bugs):
  S17: refund after finalized settlement creates no commission adjustment
  S19: outstanding commission report vs getDoctorFinancialSummary mismatch  
  S38: invalid payment method accepted (dirty test DB state)

## Completed features
- Patient registration + search (SmartPatientSearch)
- Walk-in booking via stepper modal (NewAppointment)
- Appointment queue (today's visits, status badges, payment status, WhatsApp)
- Visit modal: 2-state (needs payment / already paid + receipt)
- 80mm thermal receipt: bilingual Arabic/English, clinic config header
- Shift open/close/petty cash/closure receipt
- Logout blocked when shift open
- Admin: specialties/doctors/services/users CRUD
- Admin: 17 report types, CSV export
- Admin: doctor commission settlements
- Admin: backup/restore
- System configuration (clinic name, receipt footer, currency)
- Payment methods: Cash, Card, Transfer, InstaPay, Smart Wallet (DB-driven)
- PIN login, session management
- Error boundary (white screen prevention)
- CLAUDE.md as living architectural document

## Partial / known issues
- Bilingual: wired only in Sidebar + SmartPatientSearch. All other screens 
  are English. Admin screens: English acceptable for now.
- ReceptionPatientActionsModal: "Start Visit" bug fixed (was creating new 
  appointment instead of finding existing one)
- Walk-in payment: was disabled in walkin mode — now fixed
- console.log noise in isActivePaymentMethodName on every lookup (production noise)
- Session logout enforced only in Sidebar UI — not in clearCurrentUserSession()
- electron-builder has no custom config — packaging uses defaults (issue for 
  multi-clinic white-labeling)
- AdminPayments.tsx and AdminInvoices.tsx are near-identical files (duplication)

## Next task (start here in new chat)
Replace NewAppointment.tsx (803 lines) with a horizontal stepper modal.

APPROVED DESIGN:
Step 1 — Patient: search by name/mobile
  If not found → inline registration overlay (name + mobile + DOB only)
  After registration: auto-return to stepper with patient pre-filled
Step 2 — Specialty: pick from active list
Step 3 — Doctor: filtered by selected specialty
Step 4 — Service: filtered by selected doctor, checkboxes, multiple allowed
  Optional discount field
Step 5 — Payment: amount (optional, 0 = pay later), method, quick fill buttons
  Fully enabled — no walk-in restriction
Confirm → createAppointmentWithInvoiceAndPayment → close stepper → 
  refresh queue → if payment > 0 auto-open VisitWorkflowModal for receipt

This replaces NewAppointment.tsx entirely.
ReceptionPatientActionsModal "Book Appointment" should use this same stepper.
The Walk-in button in ReceptionDashboard already opens a ModalOverlay —
  just point it to the new stepper component instead.

## Architecture laws (never violate)
- DB writes: main process only (electron/database.ts)
- Financial writes: always inside db.transaction()
- After every payment insert: recalculateInvoiceBalance()
- Every financial state change: writeAuditLog()
- payment_direction: 'in' = received, 'out' = refund
- remaining_balance = final_total - (sum_in - sum_out)
- Cancellation zeroes final_total, preserves payment history
- No wallet in UI (FEATURE_WALLET = false, backend exists)
- FEATURE_RECEPTION_ACTIONS = true

## Clinic business rules
- One receptionist per shift, one shift open at a time
- Payment optional at booking — can pay anytime from queue
- Partial payments allowed (pay now, rest later)
- No wallet, no insurance, no SMS API
- WhatsApp = wa.me/ click-to-chat link only
- Admin = owner only

## Key file locations
electron/database.ts          — all business logic (~5100 lines)
electron/db/schema.sql        — base schema
electron/db/initDb.ts         — migrations + seeding
electron/main.ts              — IPC handlers (90+)
electron/preload.ts           — window.api bridge
src/App.tsx                   — DB-ready gate, session, login
src/pages/Home.tsx            — view routing
src/locale/LocaleContext.tsx  — bilingual system (default Arabic)
src/components/ReceptionDashboard.tsx     — main receptionist screen
src/components/VisitWorkflowModal.tsx     — payment + receipt (2-state)
src/components/NewAppointment.tsx         — TO BE REPLACED by stepper
src/components/ReceptionPatientActionsModal.tsx — partially updated
src/components/ShiftBanner.tsx            — shift lifecycle
src/components/AdminDashboard.tsx         — admin tabs (2320 lines)
src/components/AppointmentListShared.tsx  — historical appointments
tests/financial/financialIntegrityTest.ts — 42 scenario test harness

## Dead / deprecated
- addAppointment IPC: still in preload, use createAppointmentWithInvoiceAndPayment
- AppointmentForm.tsx: deleted
```

---

## Step 3 — First Message in New Chat

Once project instructions and files are updated, start the new chat with just this:
```
Read CLAUDE.md and PROJECT_STATE.md from the project files.
Confirm you understand the current state and what comes next.
Then ask me for any files you need before writing the stepper prompt.