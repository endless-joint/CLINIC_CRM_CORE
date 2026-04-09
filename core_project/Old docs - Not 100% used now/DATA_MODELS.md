# Data Models — Offline Clinic CRM

This document describes the final intended data models for the offline Clinic CRM. The system supports two roles: **Receptionist** and **Admin**. There is no Doctor UI. The system is 100% offline and cash-only, with no insurance logic.

---

## 1. Patient

**Purpose:** Represents a person who can receive appointments and be billed at the clinic.

**Fields:**

| Field       | Type   | Required | Optional |
|------------|--------|----------|----------|
| id         | number | ✓        |          |
| mobile     | text   | ✓        |          |
| full_name  | text   | ✓        |          |
| gender     | text   | ✓        |          |
| dob        | text (date) | ✓   |          |
| address    | text   |          | ✓        |
| notes      | text   |          | ✓        |
| created_at | text (date/time) | ✓ |        |

**Relationships:** A Patient can have many Appointments. Patient is referenced by Appointment.

**Business rule:** A Patient is created only if the mobile number does not already exist in the system (mobile is the unique business identifier).

---

## 2. Doctor

**Purpose:** Represents a doctor or provider whose services can be booked in appointments.

**Fields:**

| Field       | Type   | Required | Optional |
|------------|--------|----------|----------|
| id         | number | ✓        |          |
| name       | text   | ✓        |          |
| specialty  | text   | ✓        |          |
| created_at | text (date/time) | ✓ |        |

**Relationships:** A Doctor has many Services. A Doctor is referenced by Appointment and by Service.

---

## 3. Service

**Purpose:** Represents a billable service offered by a doctor (e.g. consultation, procedure).

**Fields:**

| Field      | Type   | Required | Optional |
|-----------|--------|----------|----------|
| id        | number | ✓        |          |
| doctor_id | number | ✓        |          |
| name      | text   | ✓        |          |
| cost      | number (decimal) | ✓ |       |
| created_at | text (date/time) | ✓ |        |

**Relationships:** Service belongs to one Doctor. Service can be referenced by one or more Appointment line items (an Appointment links to one or more Services).

**Business rule:** Services belong to Doctors; each Service is tied to a single Doctor.

---

## 4. Appointment

**Purpose:** Represents a booked visit where a patient sees a doctor for one or more services; created by the Receptionist.

**Fields:**

| Field            | Type   | Required | Optional |
|-----------------|--------|----------|----------|
| id              | number | ✓        |          |
| patient_id      | number | ✓        |          |
| doctor_id       | number | ✓        |          |
| appointment_date | text (date/time) | ✓ |       |
| status          | text   | ✓        |          |
| notes           | text   |          | ✓        |
| created_at      | text (date/time) | ✓ |        |

**Relationships:** Appointment references exactly one Patient and exactly one Doctor. Appointment references one or more Services (e.g. via appointment-service line items). One Invoice is auto-generated from an Appointment.

**Business rules:** An Appointment is created by the Receptionist. It must reference one Patient, one Doctor, and one or more Services.

---

## 5. Invoice

**Purpose:** Represents the bill for an appointment; generated automatically from the appointment and its services.

**Fields:**

| Field         | Type   | Required | Optional |
|--------------|--------|----------|----------|
| id           | number | ✓        |          |
| appointment_id | number | ✓      |          |
| total        | number (decimal) | ✓ |       |
| discount     | number (decimal) | ✓ |       |
| final_amount | number (decimal) | ✓ |       |
| status       | text   | ✓        |          |
| created_at   | text (date/time) | ✓ |        |

**Relationships:** Invoice is generated from one Appointment. Invoice can have one or more Payments.

**Business rules:** Invoice is auto-generated from an Appointment. It contains total, discount, and final amount.

---

## 6. Payment

**Purpose:** Represents a cash payment applied toward an invoice.

**Fields:**

| Field       | Type   | Required | Optional |
|------------|--------|----------|----------|
| id         | number | ✓        |          |
| invoice_id | number | ✓        |          |
| amount     | number (decimal) | ✓ |       |
| paid_at    | text (date/time) | ✓ |        |
| notes      | text   |          | ✓        |
| created_at | text (date/time) | ✓ |        |

**Relationships:** Payment is linked to one Invoice. An Invoice can have multiple Payments (e.g. partial payments).

**Business rule:** Payment is always linked to an Invoice. System is cash-only.

---

## Summary

- **Patient:** Unique by mobile; has many Appointments.
- **Doctor:** Has many Services; referenced by Appointments.
- **Service:** Belongs to one Doctor; referenced by Appointments.
- **Appointment:** One Patient, one Doctor, one or more Services; one Invoice.
- **Invoice:** From one Appointment; total, discount, final amount; has Payments.
- **Payment:** Linked to one Invoice; cash-only, offline.
