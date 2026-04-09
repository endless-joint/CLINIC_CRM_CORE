# AI TASK ROADMAP — CLINIC CRM MVP

This roadmap reflects the agreed production-safe order.
Tasks must NOT be skipped unless explicitly overridden by Product Owner.

---

# ✅ COMPLETED FOUNDATION

## System Stack

Electron + React + SQLite architecture operational

## Core Entities

Patients
Appointments
Invoices
Payments
Doctors
Specialties
Services
Audit Log

## Admin Configuration Spine

Admin can manage:

- Specialties
- Doctors
- Services
- Lead sources
..etc everything
Dropdowns read from DB

## Payment Engine Base

- Partial payments supported
- Payment status syncing exists
- Payment validation exists

---

# 🔄 CURRENT PHASE — FOUNDATION MIGRATIONS

## REQUIRED STRUCTURE EXPANSIONS

### Services

service_type column ✅

### Doctors

profit_share_pct ✅
follow_up_window ✅

### Appointment Services

doctor_share_pct_snapshot ✅

### Patients

lead_source_id ✅

### Lead Sources Table

Marketing attribution support ✅

### Invoices

remaining_balance cache ✅

### Payments

payment_category classification ✅

### Financial & clinical infrastructure

recalculateInvoiceBalance, snapshot accounting, follow-up eligibility helper, lead source CRUD IPC, indexes, audit ✅

Status:
COMPLETED

---

# 📌 NEXT PHASE — FINANCIAL EXPANSION ✅ (IN PROGRESS)

## Installment Support ✅

Multiple payments per invoice
Remaining balance tracking
Validation: payment ≤ remaining_balance unless category = adjustment
recalculateInvoiceBalance() after each payment

## Global Patient Debt Payments ✅

Invoice selection payment UI
"Pay Outstanding Balance" from Patient List
Default payment_category = debt_payment

## Invoice Management Page ✅

Invoice List: search (patient name, mobile, invoice id), filter (unpaid, partial, paid, cancelled)
Invoice Detail: services + price snapshots, payment history + category badges, remaining balance, Add payment

---

# 📌 CLINICAL RULE ENGINE ✅

Follow-Up Booking Validation:

- Based on service_type (followup_consult)
- Based on doctor follow_up_window
- Block booking + toast when ineligible; audit log booking_rejected

---

# 📌 REPORTING COMPLETION

Doctor payout reports
Cash safe reconciliation
Service profitability
Specialty performance
Patient LTV & retention
Lead source analytics

Export:
CSV/Excel required

---

# 📌 OPERATIONAL DASHBOARDS

Admin Dashboard:
Financial overview
Revenue metrics

Reception Dashboard:
Today's queue
Cash summary
Quick actions

---

# 📌 QUALITY OF LIFE

Global search (reusable SearchInput + client-side filterBySearch):
Patients ✅ (Patient List)
Invoices ✅ (Invoice List)
Doctors, Services: use same SearchInput/filterBySearch where lists are shown

Quick date range pickers (eg: Last 30 days, Month to date, Today...)

---

# 📌 HARDWARE SUPPORT

Electron printing module
Configurable printer target
Invoice receipt printing

---

# 📌 FUTURE (POST MVP)

Doctor mobile view
Refund workflow UI
Analytics charts

---

# 🔒 ROADMAP INTEGRITY RULE

Cursor must:

- Continue from current phase
- Never skip unfinished phases
- Never reimplement completed modules
- Only apply retro edits when schema requires
- Always update this AI task roadmap file while ongoing to make sure we never lose track

## Workflow Hardening Patch – Appointment/Invoice/Payment Integrity

- **New migrations**: Runtime-safe migrations extend `appointment_services` with `quantity`, `line_total`, and `doctor_id`, and `payments` with `wallet_mobile`, plus additional `IF NOT EXISTS` indexes on patients, appointments, invoices, and payments. All changes use `ALTER TABLE` only and are wrapped in try/catch to keep them idempotent across upgrades.
- **New IPC/server helpers**: The existing `recalculateInvoiceBalance` helper (now aliased as `recalcInvoice`) recomputes invoice `remaining_balance` and `payment_status` from `payments` and writes an `audit_log` entry when status changes. A new `snapshotAppointmentServices(appointmentId, doctorId, services[])` helper encapsulates price snapshotting (including quantity × price line totals) for appointment service rows.
- **Validation rules**: Back-end validators now enforce a strict mobile regex (`/^\+?\d{8,15}$/`), minimum name length, and DOB age bounds; front-end `PatientRegistration` mirrors these checks before invoking `addPatient`. Wallet/Instapay payments on both booking and subsequent payments require a valid mobile number; bad data is rejected with `{ success: false, error: string }`-style responses.
- **Invoice recalculation logic**: Every payment insert calls `recalculateInvoiceBalance` so invoices consistently maintain cached `remaining_balance` and `payment_status` (`unpaid | partial | paid`). Initial booking payments in `createAppointmentWithInvoiceAndPayment` are also bounded so the paid amount cannot exceed the invoice total.
- **Renderer wiring changes**: `NewAppointment` already uses the unified `createAppointmentWithInvoiceAndPayment` IPC and exposes amount/method/wallet-mobile/reference fields while allowing zero-amount payments; this patch only tightened validation and server contracts without changing the existing layout or navigation.
