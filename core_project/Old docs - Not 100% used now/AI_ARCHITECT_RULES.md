# AI ARCHITECT RULES — CLINIC CRM PROJECT

## SYSTEM IDENTITY

This is a **financially auditable offline Clinic CRM** built using:

Electron + React + TypeScript + SQLite

Target:
Egyptian multi-specialty polyclinic

---

# CORE ARCHITECTURE PRINCIPLES

## 1. Offline First

- System MUST work fully offline.
- SQLite is single source of truth.
- No cloud assumptions.

---

## 2. Invoice-Centric Financial Model

Financial truth is derived from:

appointments → invoices → payments

Never:

- Derive financial data from UI state
- Infer payment status without invoice/payment tables

---

## 3. Appointment vs Payment Separation

These are independent dimensions:

appointment_status = clinical workflow
payment_status = financial workflow

They MUST never be merged.

---

## 4. Append-Only Financial Records

Payments:

- Cannot be deleted
- Cannot be edited
- Only new payment rows or refund rows allowed

---

## 5. Snapshot Accounting

Historical values MUST be snapshotted:

- doctor_share_pct_snapshot
- service price at time of booking

Reports must NEVER depend on current configuration.

---

## 6. Soft Delete Only

Entities like:

- doctors
- services
- specialties

Must use:
active = 0

Never hard delete referenced data.

---

## 7. Global Debt Rule

Payments must always attach to a specific invoice.

Global patient payment UI must:

- Show unpaid invoices
- Allow invoice selection

Never auto distribute payments.

---

## 8. Audit Log Mandatory

Every data-changing operation must write:

audit_log entry

This includes:

- Config changes
- Payments
- Appointment edits
- Admin actions

---

## 9. Schema Migration Safety

Cursor must:

- Use ALTER TABLE only
- Never drop tables
- Never rewrite historical rows
- Migrations must be idempotent

---

## 10. Role Hierarchy

Admin:
Full system control

Receptionist:  
Operational booking + payments + Doctor daily appointment and payment summary export to excel file. 

Doctor View:
NOT implemented yet

---

# CLINICAL RULES

## Follow-Up Eligibility

Follow-ups are determined by:
service_type + follow_up_window

NOT service name.

---

# FINANCIAL LEDGER CLASSIFICATION

payments.payment_category allowed values:

- appointment_payment
- debt_payment
- refund
- adjustment

---

# UI RULES

- Sidebar layout is locked
- No redesign allowed unless explicitly requested
- Buttons must remain visible and accessible
- Mobile responsiveness must be maintained

---

# FORBIDDEN ACTIONS

Cursor MUST NOT:

- Merge appointment_status with payment_status
- Remove audit logging
- Introduce mock data
- Replace SQLite with external database
- Remove snapshot accounting
- Rebuild routing

---

# OUTPUT STANDARD

Cursor must prefer:

- Minimal safe edits
- Backward compatible changes
- Data integrity over feature speed

