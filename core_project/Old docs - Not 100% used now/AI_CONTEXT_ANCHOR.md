# AI Context Anchor

Compact architecture snapshot for agent sessions. **Primary reference:** `PROJECT_RUNTIME_STATE.md`.

---

## Core Business Philosophy

- Offline-first policlinic ERP for Egypt
- Reception-first workflow priority
- Invoice-driven financial truth
- Human-error-resistant UI
- Speed + clarity over feature overload

---

## Financial Architecture

- **Invoice** = canonical billing document
- **Payments** support:
  - `payment_direction` (in/out)
  - partial payments
  - refunds linked to original payments (via `payment_category='refund'`, direction='out')
  - overpayment → patient credit (remaining_balance may be negative)
- Cancellation sets invoice `final_total = 0` but preserves payment history
- Shift-based cash drawer reconciliation (`shifts`, `shift_reconciliations` / petty_cash)
- Petty cash integrated into shift cash math
- Commission engine ledger-based and settlement-driven (`doctor_commissions`, `doctor_settlements`, `commission_adjustments`)

---

## Data Integrity Model

- Renderer **never** trusted for validation
- Main process handles: validation, ledger math, financial recalculation
- Every financial mutation writes `audit_log`
- All totals must be recalculatable from payments + invoices (`recalculateInvoiceBalance`)

---

## Service Billing Model

- Appointment → service line items (`appointment_services`)
- Each line links: doctor, specialty, service, service price snapshot
- Doctor commission derived from service lines

---

## Payroll Model

- `doctor_commissions` generate continuously from invoice/service lines
- `doctor_settlements` freeze commission state
- Refunds create negative commission adjustments (`commission_adjustments`)

---

## Cash Control Model

**Drawer Expected** =  
`opening_cash`  
+ cash payments in  
− cash refunds  
− petty cash out  
+ petty cash in  

---

## UI Design Philosophy

- Reception screens must require zero training
- Arabic-first readability for printed output
- Color communicates financial state
- Lists must be searchable in real time

---

## Key Paths

- **DB:** `electron/db/schema.sql`, `electron/database.ts`, `electron/db/initDb.ts`
- **IPC:** `electron/main.ts`, `electron/preload.ts`
- **Pages:** `src/pages/Home.tsx`; components: `src/components/` (AdminDashboard, InvoiceList, PatientList, NewAppointment, etc.)
- **Tests:** `tests/financial/financialIntegrityTest.ts`
