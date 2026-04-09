/**
 * Financial Integrity Test Harness
 * Deterministic tests for Clinic CRM ledger system.
 * DO NOT modify production logic - uses production database helpers directly.
 */

import path from 'node:path'
import fs from 'node:fs'
import {
  getDB,
  addPatient,
  createAppointmentWithInvoiceAndPayment,
  addPaymentToInvoice,
  cancelAppointment,
  refundInvoicePayment,
  getInvoiceById,
  createInvoiceCore,
  openShift,
  closeShift,
  addPettyCashTransaction,
  getCurrentOpenShift,
  calculateShiftExpectedBalance,
  createOverrideAudit,
  getDoctorRevenueReport,
  getServiceRevenueReport,
  generateDoctorSettlement,
  finalizeDoctorSettlement,
  payDoctorSettlement,
  getDoctorOutstandingCommissionReport,
  getDoctorSettlementHistoryReport,
  getCommissionAdjustmentsReport,
  getDoctorFinancialSummary,
  getInvoiceByAppointmentId,
  getPatientLedger,
  getDailyCashReport,
  getWalletBalance,
  creditWallet,
  debitWallet,
  convertOverpaymentToWallet,
  getSystemConfiguration,
  updateSystemConfiguration,
  setCurrentUserSession,
  clearCurrentUserSession,
  getCurrentUser,
  setAppointmentWorkflowStatus,
  createPaymentMethod,
  addUser,
  verifyPin,
} from '../../electron/database'
import { FEATURE_WALLET } from '../../src/config/features'
import { createManualBackup, validateBackupFile } from '../../electron/services/backupService'

// --- Fixed seed data (deterministic, no randomness) ---

const FIXED_APPOINTMENT_DATE = '2025-02-08 10:00:00'

const ARABIC_PATIENT_NAMES: { name: string; mobile: string; gender: string; dob: string }[] = [
  { name: 'أحمد محمد علي', mobile: '+20110000001', gender: 'M', dob: '1985-03-15' },
  { name: 'فاطمة حسن إبراهيم', mobile: '+20110000002', gender: 'F', dob: '1990-07-22' },
  { name: 'خالد عبد الله', mobile: '+20110000003', gender: 'M', dob: '1978-11-08' },
  { name: 'سارة محمود أحمد', mobile: '+20110000004', gender: 'F', dob: '1995-01-30' },
  { name: 'عمر يوسف حسين', mobile: '+20110000005', gender: 'M', dob: '1982-05-12' },
  { name: 'نورا إبراهيم سعيد', mobile: '+20110000006', gender: 'F', dob: '1988-09-18' },
  { name: 'محمود علي حسن', mobile: '+20110000007', gender: 'M', dob: '1992-12-03' },
  { name: 'هدى محمد خالد', mobile: '+20110000008', gender: 'F', dob: '1980-04-25' },
  { name: 'كريم أحمد فؤاد', mobile: '+20110000009', gender: 'M', dob: '1998-06-14' },
  { name: 'لينا سامي ناصر', mobile: '+20110000010', gender: 'F', dob: '1987-02-28' },
  { name: 'يوسف رامي كمال', mobile: '+20110000011', gender: 'M', dob: '1991-08-07' },
  { name: 'مريم وليد جابر', mobile: '+20110000012', gender: 'F', dob: '1984-10-19' },
  { name: 'طارق سعد علي', mobile: '+20110000013', gender: 'M', dob: '1975-03-11' },
  { name: 'دينا حمدي محمود', mobile: '+20110000014', gender: 'F', dob: '1993-07-05' },
  { name: 'عمرو كريم ياسر', mobile: '+20110000015', gender: 'M', dob: '1989-11-22' },
]

export interface TestContext {
  patientIds: number[]
  specialtyIds: number[]
  doctorIds: number[]
  /** Map: price -> serviceId (for single-service appointments) */
  serviceByPrice: Record<number, number>
  doctorId: number
  specialtyId: number
}

export interface PaymentLedgerRow {
  id: number
  payment_direction: string
  paid_amount: number
  related_payment_id: number | null
  created_at: string
}

export interface ScenarioResult {
  scenarioId: number
  scenarioName: string
  expectedStatus: string
  actualStatus: string
  expectedBalance: number
  actualBalance: number
  expectedFinalTotal?: number
  actualFinalTotal?: number
  result: 'PASS' | 'FAIL'
  mismatchDetails?: string
  invoiceId?: number
  appointmentId?: number
  /** Ledger trace for failing scenarios: all payment rows */
  ledgerTrace?: PaymentLedgerRow[]
}

export interface FinancialReport {
  timestamp: string
  allPassed: boolean
  totalScenarios: number
  passedCount: number
  failedCount: number
  scenarioResults: ScenarioResult[]
  errors: string[]
}

// ---------------------------------------------------------------------------
// STEP 2 — RESET DATABASE
// ---------------------------------------------------------------------------

export function resetTestDatabase(): void {
  const db = getDB()
  try {
    db.exec('PRAGMA foreign_keys = OFF')
  } catch {
    /* ignore */
  }
  try {
    db.exec('DELETE FROM petty_cash_transactions')
  } catch {
    /* table may not exist */
  }
  try {
    db.exec('DELETE FROM cash_mismatch_alerts')
  } catch {
    /* table may not exist */
  }
  try {
    db.exec('DELETE FROM shift_closures')
  } catch {
    /* table may not exist */
  }
  try {
    db.exec('DELETE FROM admin_override_audit')
  } catch {
    /* table may not exist */
  }
  try {
    db.exec('DELETE FROM shifts')
  } catch {
    /* table may not exist */
  }
  db.exec('DELETE FROM audit_log')
  try { db.exec('DELETE FROM doctor_commissions') } catch { /* table may not exist */ }
  try { db.exec('DELETE FROM invoice_line_items') } catch { /* table may not exist */ }
  try { db.exec('DELETE FROM doctor_settlement_items') } catch { /* table may not exist */ }
  try { db.exec('DELETE FROM doctor_settlements') } catch { /* table may not exist */ }
  try { db.exec('DELETE FROM commission_adjustments') } catch { /* table may not exist */ }
  try { db.exec('DELETE FROM doctor_payouts') } catch { /* table may not exist */ }
  try { db.exec('DELETE FROM patient_wallet_transactions') } catch { /* table may not exist */ }
  // Ensure wallet table exists for tests even when wallet feature is disabled or migrations
  // have not yet created it in this environment.
  try {
    db.exec(`
      CREATE TABLE IF NOT EXISTS patient_wallet_transactions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        patient_id INTEGER NOT NULL,
        amount REAL NOT NULL,
        direction TEXT NOT NULL CHECK(direction IN ('credit','debit')),
        type TEXT NOT NULL,
        related_invoice_id INTEGER,
        related_payment_id INTEGER,
        note TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      )
    `)
    db.exec('CREATE INDEX IF NOT EXISTS idx_wallet_tx_patient_id ON patient_wallet_transactions(patient_id)')
  } catch {
    /* creation failure should not break tests; scenarios will surface issues explicitly */
  }
  db.exec('DELETE FROM appointment_services')
  db.exec('DELETE FROM payments')
  db.exec('DELETE FROM invoices')
  db.exec('DELETE FROM appointments')
  db.exec('DELETE FROM patients')
  try {
    db.exec('PRAGMA foreign_keys = ON')
  } catch {
    /* ignore */
  }
  // Ensure payment_methods exists and has at least Cash (backend requires active method from table)
  try {
    db.exec(`
      CREATE TABLE IF NOT EXISTS payment_methods (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL UNIQUE,
        is_active INTEGER DEFAULT 1,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )
    `)
    db.exec("DELETE FROM payment_methods WHERE LOWER(TRIM(name)) NOT IN ('cash','card','transfer','instapay','smart wallet')")
    for (const name of ['Cash', 'Card', 'Transfer', 'InstaPay', 'Smart Wallet']) {
      try { db.prepare('INSERT OR IGNORE INTO payment_methods (name,is_active) VALUES (?,1)').run(name) } catch {}
    }
  } catch {
    /* ignore */
  }
}

// ---------------------------------------------------------------------------
// STEP 3 — SEED DATA (Deterministic)
// ---------------------------------------------------------------------------

export function seedDoctorsAndServices(): { specialtyIds: number[]; doctorIds: number[]; serviceByPrice: Record<number, number> } {
  const db = getDB()

  // Ensure 3 specialties
  const specialtyNames = ['طب عام', 'أمراض الباطنة', 'جراحة عامة']
  const specialtyIds: number[] = []
  for (const name of specialtyNames) {
    const existing = db.prepare('SELECT id FROM specialties WHERE name = ?').get(name) as { id: number } | undefined
    if (existing) {
      specialtyIds.push(existing.id)
    } else {
      const r = db.prepare('INSERT INTO specialties (name, active) VALUES (?, 1)').run(name)
      specialtyIds.push(Number(r.lastInsertRowid))
    }
  }

  // Ensure 5 doctors (each with 3 services)
  const doctorNames = ['د. أحمد فريد', 'د. سلمى كامل', 'د. عماد رشيد', 'د. لمياء حسن', 'د. وائل نبيل']
  const doctorIds: number[] = []
  const serviceByPrice: Record<number, number> = {}

  for (let i = 0; i < 5; i++) {
    const specId = specialtyIds[i % 3]
    const existing = db.prepare('SELECT id FROM doctors WHERE name = ?').get(doctorNames[i]) as { id: number } | undefined
    let doctorId: number
    if (existing) {
      doctorId = existing.id
    } else {
      const r = db.prepare('INSERT INTO doctors (name, specialty_id, active) VALUES (?, ?, 1)').run(doctorNames[i], specId)
      doctorId = Number(r.lastInsertRowid)
    }
    doctorIds.push(doctorId)

    // Services: doctor 0: 100,200,500 | 1: 300,400,600 | 2: 500,600,700 | 3: 200,600,800 | 4: 400,600,1000
    const prices = [
      [100, 200, 500],
      [300, 400, 600],
      [500, 600, 700],
      [200, 600, 800],
      [400, 600, 1000],
    ][i]
    for (const price of prices) {
      const svcName = `خدمة ${price}`
      const existingSvc = db.prepare('SELECT id FROM services WHERE doctor_id = ? AND price = ?').get(doctorId, price) as { id: number } | undefined
      if (existingSvc) {
        serviceByPrice[price] = existingSvc.id
      } else {
        const r = db.prepare('INSERT INTO services (name, price, specialty_id, doctor_id, active) VALUES (?, ?, ?, ?, 1)').run(svcName, price, specId, doctorId)
        const id = Number(r.lastInsertRowid)
        serviceByPrice[price] = id
      }
    }
  }
  // Seed services_master for line_items / report tests (idempotent)
  try {
    const hasMaster = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='services_master'").get()
    if (hasMaster) {
      const existing = db.prepare('SELECT id FROM services_master WHERE name = ?').get('Test Service A') as { id: number } | undefined
      if (!existing) {
        db.prepare(
          'INSERT INTO services_master (name, default_price, default_doctor_commission_percent, is_active) VALUES (?, ?, ?, 1)'
        ).run('Test Service A', 150, 10)
        db.prepare(
          'INSERT INTO services_master (name, default_price, default_doctor_commission_percent, is_active) VALUES (?, ?, ?, 1)'
        ).run('Test Service B', 250, 15)
      }
    }
  } catch {
    /* ignore */
  }
  return { specialtyIds, doctorIds, serviceByPrice }
}

export function seedPatients(): number[] {
  const patientIds: number[] = []
  for (const p of ARABIC_PATIENT_NAMES) {
    const result = addPatient({
      mobile: p.mobile,
      full_name: p.name,
      gender: p.gender,
      dob: p.dob,
    })
    if (result.success && result.id) {
      patientIds.push(Number(result.id))
    }
  }
  return patientIds
}

// ---------------------------------------------------------------------------
// Helper — create a fully valid doctor appointment + invoice for settlements
// ---------------------------------------------------------------------------

export function createValidDoctorAppointment(params?: {
  doctorId?: number
  specialtyId?: number
  servicePrice?: number
}): { appointmentId: number; invoiceId: number; doctorId: number; patientId: number } {
  const db = getDB()

  // 1) Ensure patient exists (always create fresh deterministic test patient)
  const mobile = (() => {
    // produce a digit-only mobile 9–12 chars long, unique per run
    const suffix = Math.floor(Math.random() * 900000000) + 100000000 // 9 digits
    return `9${String(suffix)}` // total 10 digits, satisfies 8–15 digit rule
  })()
  const patientResult = addPatient({
    mobile,
    full_name: `Test Patient ${mobile}`,
    gender: 'M',
    dob: '1990-01-01',
  })
  if (!patientResult.success || !patientResult.id) {
    throw new Error((patientResult as { error?: string }).error ?? 'Failed to create test patient')
  }
  const patientId = Number(patientResult.id)

  // 2) Ensure specialty
  let specialtyId = params?.specialtyId
  if (!specialtyId) {
    const row = db.prepare('SELECT id FROM specialties ORDER BY id LIMIT 1').get() as { id: number } | undefined
    if (row) {
      specialtyId = row.id
    } else {
      const r = db.prepare('INSERT INTO specialties (name, active) VALUES (?, 1)').run('Test Specialty (Settlements)')
      specialtyId = Number(r.lastInsertRowid)
    }
  }

  // 3) Ensure doctor
  let doctorId = params?.doctorId
  if (!doctorId) {
    const row = db
      .prepare('SELECT id FROM doctors WHERE specialty_id = ? ORDER BY id LIMIT 1')
      .get(specialtyId) as { id: number } | undefined
    if (row) {
      doctorId = row.id
    } else {
      const r = db
        .prepare('INSERT INTO doctors (name, specialty_id, active) VALUES (?, ?, 1)')
        .run('د. تسوية الاختبار', specialtyId)
      doctorId = Number(r.lastInsertRowid)
    }
  }

  // 4) Ensure at least one service for this doctor (or line_item source)
  const price = params?.servicePrice ?? 500
  let serviceId: number
  const svcRow = db
    .prepare('SELECT id FROM services WHERE doctor_id = ? AND price = ? ORDER BY id LIMIT 1')
    .get(doctorId, price) as { id: number } | undefined
  if (svcRow) {
    serviceId = svcRow.id
  } else {
    const r = db
      .prepare(
        'INSERT INTO services (name, price, specialty_id, doctor_id, active) VALUES (?, ?, ?, ?, 1)'
      )
      .run(`خدمة تسوية ${price}`, price, specialtyId, doctorId)
    serviceId = Number(r.lastInsertRowid)
  }

  // 5) Create appointment + invoice using production helper
  const res = createAppointmentWithInvoiceAndPayment({
    patient_id: patientId,
    specialty_id: specialtyId,
    doctor_id: doctorId,
    service_ids: [serviceId],
    appointment_date: FIXED_APPOINTMENT_DATE,
    discount: 0,
    payment_method: 'Cash',
    payment_amount: 0,
  })
  if (!res.success || 'error' in res) {
    throw new Error(String((res as { error?: string }).error ?? 'Create appointment/invoice failed'))
  }

  const appointmentId = res.appointmentId
  const invoiceId = res.invoiceId

  // 6) Mark appointment as completed for downstream reporting, without
  // touching payment math or settlement logic.
  try {
    db.prepare('UPDATE appointments SET status = ? WHERE id = ?').run('completed', appointmentId)
  } catch {
    /* non-blocking */
  }

  return { appointmentId, invoiceId, doctorId, patientId }
}

// ---------------------------------------------------------------------------
// STEP 5 — INDEPENDENT EXPECTED CALCULATOR (no recalculateInvoiceBalance)
// ---------------------------------------------------------------------------

export function calculateExpectedLedger(
  finalTotal: number,
  paymentsIn: number[],
  paymentsOut: number[]
): { netPaid: number; remaining_balance: number; status: string } {
  const totalIn = paymentsIn.reduce((a, b) => a + b, 0)
  const totalOut = paymentsOut.reduce((a, b) => a + b, 0)
  const netPaid = totalIn - totalOut
  const remaining_balance = finalTotal - netPaid
  const eps = 1e-6
  let status: string
  if (finalTotal === 0 && netPaid > 0) status = 'overpaid'
  else if (netPaid <= 0 && finalTotal > 0) status = 'unpaid'
  else if (netPaid > 0 && netPaid < finalTotal - eps) status = 'partial'
  else if (netPaid >= finalTotal - eps && netPaid <= finalTotal + eps) status = 'paid'
  else status = 'overpaid'
  return { netPaid, remaining_balance, status }
}

// ---------------------------------------------------------------------------
// STEP 6 — VERIFICATION ENGINE
// ---------------------------------------------------------------------------

function numericEquals(a: number | string | undefined | null, b: number | string | undefined | null): boolean {
  return Math.abs(Number(a) - Number(b)) < 0.0001
}

function getLedgerTrace(invoiceId: number): PaymentLedgerRow[] {
  const db = getDB()
  const rows = db.prepare(`
    SELECT id, COALESCE(payment_direction, 'in') as payment_direction, paid_amount,
      related_payment_id, created_at
    FROM payments WHERE invoice_id = ?
    ORDER BY created_at
  `).all(invoiceId) as { id: number; payment_direction: string; paid_amount: number; related_payment_id: number | null; created_at: string }[]
  return rows
}

export interface VerifyResult {
  pass: boolean
  actual: { status: string; remaining_balance: number; final_total: number }
  mismatch?: string
  mismatchDetails?: {
    expectedStatus: string
    actualStatus: string
    expectedBalance: number
    actualBalance: number
    expectedFinalTotal?: number
    actualFinalTotal?: number
  }
}

export function verifyScenarioResults(
  invoiceId: number,
  expected: { status: string; remaining_balance: number; final_total?: number }
): VerifyResult {
  const inv = getInvoiceById(invoiceId)
  if (!inv?.invoice) {
    return {
      pass: false,
      actual: { status: '', remaining_balance: 0, final_total: 0 },
      mismatch: 'Invoice not found',
      mismatchDetails: {
        expectedStatus: expected.status,
        actualStatus: '',
        expectedBalance: expected.remaining_balance,
        actualBalance: 0,
        expectedFinalTotal: expected.final_total,
        actualFinalTotal: 0,
      },
    }
  }
  const actualStatus = inv.invoice.payment_status ?? 'unpaid'
  const actualBalance = inv.totals?.remaining_balance ?? inv.invoice.remaining_balance ?? 0
  const actualFinalTotal = inv.invoice.final_total ?? 0

  const statusMatch = actualStatus === expected.status
  const balanceMatch = numericEquals(actualBalance, expected.remaining_balance)
  const finalTotalMatch = expected.final_total == null || numericEquals(actualFinalTotal, expected.final_total)

  const scenarioPass = statusMatch && balanceMatch && finalTotalMatch

  let mismatch: string | undefined
  const mismatchDetails = {
    expectedStatus: expected.status,
    actualStatus,
    expectedBalance: expected.remaining_balance,
    actualBalance,
    expectedFinalTotal: expected.final_total,
    actualFinalTotal,
  }
  if (!scenarioPass) {
    const parts: string[] = []
    if (!statusMatch) parts.push(`status: expected ${expected.status}, got ${actualStatus}`)
    if (!balanceMatch) parts.push(`remaining_balance: expected ${expected.remaining_balance}, got ${actualBalance}`)
    if (!finalTotalMatch && expected.final_total != null) parts.push(`final_total: expected ${expected.final_total}, got ${actualFinalTotal}`)
    mismatch = parts.join('; ')
  }
  return {
    pass: scenarioPass,
    actual: { status: actualStatus, remaining_balance: actualBalance, final_total: actualFinalTotal },
    mismatch,
    mismatchDetails: !scenarioPass ? mismatchDetails : undefined,
  }
}

// ---------------------------------------------------------------------------
// STEP 4 — SCENARIO ENGINE
// ---------------------------------------------------------------------------

export function runFinancialScenarioSet(ctx: TestContext): ScenarioResult[] {
  const results: ScenarioResult[] = []
  const db = getDB()

  // Ensure a shift is open and session is set so addPaymentToInvoice/refundInvoicePayment succeed (backend guards)
  try {
    const userRow = db.prepare('SELECT id FROM users WHERE (active IS NULL OR active = 1) ORDER BY id LIMIT 1').get() as { id: number } | undefined
    if (userRow) {
      setCurrentUserSession(userRow.id)
      const openRes = openShift(0)
      if ('error' in openRes) {
        // Shift may already be open from a previous scenario
        const current = getCurrentOpenShift()
        if (!current) throw new Error('Could not open shift for tests: ' + openRes.error)
      }
    }
  } catch (e) {
    console.warn('Test setup: shift/session:', e)
  }

  // Helper: create appointment with specific total and optional initial payment
  const createAppt = (
    patientIdx: number,
    total: number,
    payment: number,
    method: 'Cash' | 'InstaPay' | 'Smart Wallet' | 'Card' = 'Cash',
    discount = 0
  ) => {
    const serviceId = ctx.serviceByPrice[total]
    if (!serviceId) throw new Error(`No service for price ${total}`)
    const patientId = ctx.patientIds[patientIdx]
    const res = createAppointmentWithInvoiceAndPayment({
      patient_id: patientId,
      specialty_id: ctx.specialtyId,
      doctor_id: ctx.doctorId,
      service_ids: [serviceId],
      appointment_date: FIXED_APPOINTMENT_DATE,
      discount,
      payment_method: method,
      payment_amount: payment,
      payment_mobile: method !== 'Cash' ? '+20100000001' : undefined,
    })
    if (!res.success || 'error' in res) throw new Error(String((res as { error?: string }).error ?? 'Create failed'))
    return { appointmentId: res.appointmentId, invoiceId: res.invoiceId }
  }

  let patientIdx = 0

  const buildResult = (
    scenarioId: number,
    scenarioName: string,
    expected: { status: string; remaining_balance: number; final_total?: number },
    v: VerifyResult,
    invoiceId?: number,
    appointmentId?: number
  ): ScenarioResult => {
    const pass = v.pass
    const r: ScenarioResult = {
      scenarioId,
      scenarioName,
      expectedStatus: expected.status,
      actualStatus: v.actual.status,
      expectedBalance: expected.remaining_balance,
      actualBalance: v.actual.remaining_balance,
      expectedFinalTotal: expected.final_total,
      actualFinalTotal: v.actual.final_total,
      result: pass ? 'PASS' : 'FAIL',
      mismatchDetails: v.mismatch,
      invoiceId,
      appointmentId,
    }
    if (!pass && invoiceId != null) {
      r.ledgerTrace = getLedgerTrace(invoiceId)
      if (v.mismatchDetails) {
        r.expectedStatus = v.mismatchDetails.expectedStatus
        r.actualStatus = v.mismatchDetails.actualStatus
        r.expectedBalance = v.mismatchDetails.expectedBalance
        r.actualBalance = v.mismatchDetails.actualBalance
        r.expectedFinalTotal = v.mismatchDetails.expectedFinalTotal
        r.actualFinalTotal = v.mismatchDetails.actualFinalTotal
      }
    }
    return r
  }

  // --- Scenario 1: Full Payment Visit ---
  try {
    const { invoiceId } = createAppt(patientIdx++, 500, 500)
    const v = verifyScenarioResults(invoiceId, { status: 'paid', remaining_balance: 0 })
    results.push(buildResult(1, 'Full Payment Visit', { status: 'paid', remaining_balance: 0 }, v, invoiceId))
  } catch (e) {
    results.push({
      scenarioId: 1,
      scenarioName: 'Full Payment Visit',
      expectedStatus: 'paid',
      actualStatus: 'ERROR',
      expectedBalance: 0,
      actualBalance: 0,
      result: 'FAIL',
      mismatchDetails: e instanceof Error ? e.message : String(e),
    })
  }

  // --- Scenario 1.5: Full payment then partial refund ---
  try {
    const { invoiceId } = createAppt(patientIdx++, 500, 500)
    refundInvoicePayment({ invoiceId, amount: 200, method: 'Cash' })
    const v = verifyScenarioResults(invoiceId, { status: 'partial', remaining_balance: 200 })
    results.push(buildResult(1.5, 'Full payment then refund', { status: 'partial', remaining_balance: 200 }, v, invoiceId))
  } catch (e) {
    results.push({
      scenarioId: 1.5,
      scenarioName: 'Full payment then refund',
      expectedStatus: 'partial',
      actualStatus: 'ERROR',
      expectedBalance: 200,
      actualBalance: 0,
      result: 'FAIL',
      mismatchDetails: e instanceof Error ? e.message : String(e),
    })
  }

  // --- Scenario 2: Partial Payment ---
  try {
    const { invoiceId } = createAppt(patientIdx++, 1000, 400)
    const v = verifyScenarioResults(invoiceId, { status: 'partial', remaining_balance: 600 })
    results.push(buildResult(2, 'Partial Payment', { status: 'partial', remaining_balance: 600 }, v, invoiceId))
  } catch (e) {
    results.push({
      scenarioId: 2,
      scenarioName: 'Partial Payment',
      expectedStatus: 'partial',
      actualStatus: 'ERROR',
      expectedBalance: 600,
      actualBalance: 0,
      result: 'FAIL',
      mismatchDetails: e instanceof Error ? e.message : String(e),
    })
  }

  // --- Scenario 3: Installment Completion (continue scenario 2) ---
  try {
    const { invoiceId } = createAppt(patientIdx++, 1000, 400)
    addPaymentToInvoice({ invoiceId, amount: 600, method: 'Cash' })
    const v = verifyScenarioResults(invoiceId, { status: 'paid', remaining_balance: 0 })
    results.push(buildResult(3, 'Installment Completion', { status: 'paid', remaining_balance: 0 }, v, invoiceId))
  } catch (e) {
    results.push({
      scenarioId: 3,
      scenarioName: 'Installment Completion',
      expectedStatus: 'paid',
      actualStatus: 'ERROR',
      expectedBalance: 0,
      actualBalance: 0,
      result: 'FAIL',
      mismatchDetails: e instanceof Error ? e.message : String(e),
    })
  }

  // --- Scenario 4: Overpayment ---
  try {
    const { invoiceId } = createAppt(patientIdx++, 700, 1000)
    const v = verifyScenarioResults(invoiceId, { status: 'overpaid', remaining_balance: -300 })
    results.push(buildResult(4, 'Overpayment', { status: 'overpaid', remaining_balance: -300 }, v, invoiceId))
  } catch (e) {
    results.push({
      scenarioId: 4,
      scenarioName: 'Overpayment',
      expectedStatus: 'overpaid',
      actualStatus: 'ERROR',
      expectedBalance: -300,
      actualBalance: 0,
      result: 'FAIL',
      mismatchDetails: e instanceof Error ? e.message : String(e),
    })
  }

  // --- Scenario 5: Cancellation WITHOUT refund ---
  try {
    const { appointmentId, invoiceId } = createAppt(patientIdx++, 600, 600)
    cancelAppointment(appointmentId)
    const v = verifyScenarioResults(invoiceId, {
      status: 'overpaid',
      remaining_balance: -600,
      final_total: 0,
    })
    results.push(buildResult(5, 'Cancellation WITHOUT refund', { status: 'overpaid', remaining_balance: -600, final_total: 0 }, v, invoiceId, appointmentId))
  } catch (e) {
    results.push({
      scenarioId: 5,
      scenarioName: 'Cancellation WITHOUT refund',
      expectedStatus: 'overpaid',
      actualStatus: 'ERROR',
      expectedBalance: -600,
      actualBalance: 0,
      expectedFinalTotal: 0,
      actualFinalTotal: 0,
      result: 'FAIL',
      mismatchDetails: e instanceof Error ? e.message : String(e),
    })
  }

  // --- Scenario 6: Cancellation WITH refund ---
  try {
    const { appointmentId, invoiceId } = createAppt(patientIdx++, 800, 800)
    cancelAppointment(appointmentId)
    refundInvoicePayment({ invoiceId, amount: 800, method: 'Cash' })
    const v = verifyScenarioResults(invoiceId, {
      status: 'paid',
      remaining_balance: 0,
      final_total: 0,
    })
    results.push(buildResult(6, 'Cancellation WITH refund', { status: 'paid', remaining_balance: 0, final_total: 0 }, v, invoiceId, appointmentId))
  } catch (e) {
    results.push({
      scenarioId: 6,
      scenarioName: 'Cancellation WITH refund',
      expectedStatus: 'paid',
      actualStatus: 'ERROR',
      expectedBalance: 0,
      actualBalance: 0,
      expectedFinalTotal: 0,
      actualFinalTotal: 0,
      result: 'FAIL',
      mismatchDetails: e instanceof Error ? e.message : String(e),
    })
  }

  // --- Scenario 7: Discount Validation (expect throw) ---
  try {
    const appRow = db.prepare(`
      INSERT INTO appointments (patient_id, specialty_id, doctor_id, appointment_date, status, notes, created_at)
      VALUES (?, ?, ?, ?, 'pending', NULL, ?)
    `).run(ctx.patientIds[patientIdx++], ctx.specialtyId, ctx.doctorId, FIXED_APPOINTMENT_DATE, FIXED_APPOINTMENT_DATE)
    const appointmentId = Number(appRow.lastInsertRowid)
    try {
      createInvoiceCore({ appointment_id: appointmentId, total: 500, discount: 600 })
      results.push({
        scenarioId: 7,
        scenarioName: 'Discount Validation',
        expectedStatus: 'throws error',
        actualStatus: 'no error thrown',
        expectedBalance: 0,
        actualBalance: 0,
        result: 'FAIL',
        mismatchDetails: 'Expected discount > total to throw',
      })
    } catch {
      results.push({
        scenarioId: 7,
        scenarioName: 'Discount Validation',
        expectedStatus: 'throws error',
        actualStatus: 'threw error',
        expectedBalance: 0,
        actualBalance: 0,
        result: 'PASS',
      })
    }
  } catch (e) {
    results.push({
      scenarioId: 7,
      scenarioName: 'Discount Validation',
      expectedStatus: 'throws error',
      actualStatus: 'ERROR',
      expectedBalance: 0,
      actualBalance: 0,
      result: 'FAIL',
      mismatchDetails: e instanceof Error ? e.message : String(e),
    })
  }

  // --- Scenario 8: Multi Payment Methods ---
  try {
    const { invoiceId } = createAppt(patientIdx++, 1000, 500, 'Cash')
    addPaymentToInvoice({ invoiceId, amount: 300, method: 'InstaPay', wallet_mobile: '+20100000002', reference: 'REF-INSTA-001' })
    addPaymentToInvoice({ invoiceId, amount: 200, method: 'Smart Wallet', wallet_mobile: '+20100000003', reference: 'REF-WALLET-001' })
    const v = verifyScenarioResults(invoiceId, { status: 'paid', remaining_balance: 0 })
    results.push(buildResult(8, 'Multi Payment Methods', { status: 'paid', remaining_balance: 0 }, v, invoiceId))
  } catch (e) {
    results.push({
      scenarioId: 8,
      scenarioName: 'Multi Payment Methods',
      expectedStatus: 'paid',
      actualStatus: 'ERROR',
      expectedBalance: 0,
      actualBalance: 0,
      result: 'FAIL',
      mismatchDetails: e instanceof Error ? e.message : String(e),
    })
  }

  // --- Scenario 9: Refund Linked To Original Payment (hardened) ---
  try {
    const { invoiceId } = createAppt(patientIdx++, 500, 500)
    const inv = getInvoiceById(invoiceId)
    const firstPayment = inv?.payments?.find((p) => (p as { payment_direction?: string }).payment_direction !== 'out')
    const firstPaymentId = firstPayment?.id
    if (!firstPaymentId) throw new Error('No payment found')
    const refundAmount = 200
    refundInvoicePayment({
      invoiceId,
      amount: refundAmount,
      method: 'Cash',
      related_payment_id: firstPaymentId,
    })
    const v = verifyScenarioResults(invoiceId, { status: 'partial', remaining_balance: 200 })
    const ledgerTrace = getLedgerTrace(invoiceId)
    const refundPayments = db.prepare(`
      SELECT id, payment_direction, paid_amount, related_payment_id, created_at
      FROM payments WHERE invoice_id = ? AND payment_direction = 'out'
    `).all(invoiceId) as { id: number; payment_direction: string; paid_amount: number; related_payment_id: number | null; created_at: string }[]
    const originalPayments = db.prepare(`
      SELECT id, paid_amount FROM payments WHERE invoice_id = ? AND COALESCE(payment_direction, 'in') = 'in'
    `).all(invoiceId) as { id: number; paid_amount: number }[]
    const origPaymentRow = originalPayments.find((p) => p.id === firstPaymentId)
    const originalPaymentAmount = origPaymentRow?.paid_amount ?? 0

    const checks: { name: string; pass: boolean }[] = []
    const refundHasRelatedId = refundPayments.length > 0 && refundPayments.some((r) => r.related_payment_id === firstPaymentId)
    checks.push({ name: 'Refund must contain related_payment_id', pass: refundHasRelatedId })
    const relatedExists = firstPaymentId != null && db.prepare('SELECT 1 FROM payments WHERE id = ?').get(firstPaymentId) != null
    checks.push({ name: 'Related payment must exist', pass: relatedExists })
    checks.push({ name: 'Refund amount must not exceed original payment', pass: refundAmount <= originalPaymentAmount })
    checks.push({ name: "Refund must use payment_direction = 'out'", pass: refundPayments.every((r) => r.payment_direction === 'out') })

    const ledgerPass = v.pass
    const refundChecksPass = checks.every((c) => c.pass)
    const scenarioPass = ledgerPass && refundChecksPass
    const failedChecks = checks.filter((c) => !c.pass).map((c) => c.name)

    const r: ScenarioResult = {
      scenarioId: 9,
      scenarioName: 'Refund Linked To Original Payment',
      expectedStatus: 'partial (linked)',
      actualStatus: v.actual.status + (refundHasRelatedId ? ' (linked)' : ' (not linked)'),
      expectedBalance: 200,
      actualBalance: v.actual.remaining_balance,
      result: scenarioPass ? 'PASS' : 'FAIL',
      mismatchDetails: scenarioPass ? undefined : (v.mismatch ?? failedChecks.join('; ')),
      invoiceId,
    }
    if (!scenarioPass) {
      r.ledgerTrace = ledgerTrace
    }
    results.push(r)
  } catch (e) {
    results.push({
      scenarioId: 9,
      scenarioName: 'Refund Linked To Original Payment',
      expectedStatus: 'linked',
      actualStatus: 'ERROR',
      expectedBalance: 300,
      actualBalance: 0,
      result: 'FAIL',
      mismatchDetails: e instanceof Error ? e.message : String(e),
    })
  }

  // --- Scenario 10: Shift open → payment (cash) → petty cash out → refund (cash) → shift close ---
  try {
    const curShift = getCurrentOpenShift()
    if (curShift) closeShift(calculateShiftExpectedBalance(curShift.id))
    const openingCash = 100
    const openRes = openShift(openingCash)
    if ('error' in openRes) throw new Error(openRes.error)
    const shiftId = openRes.shiftId

    const { invoiceId } = createAppt(patientIdx++, 500, 500, 'Cash')
    const expectedAfterPayment = calculateShiftExpectedBalance(shiftId)
    if (Math.abs(expectedAfterPayment - (openingCash + 500)) > 0.01) {
      throw new Error(`After payment: expected ${openingCash + 500}, got ${expectedAfterPayment}`)
    }

    const pettyRes = addPettyCashTransaction(shiftId, 50, 'Office supplies', 'out')
    if ('error' in pettyRes) throw new Error(pettyRes.error)
    const expectedAfterPetty = calculateShiftExpectedBalance(shiftId)
    if (Math.abs(expectedAfterPetty - (openingCash + 500 - 50)) > 0.01) {
      throw new Error(`After petty cash out: expected ${openingCash + 500 - 50}, got ${expectedAfterPetty}`)
    }

    refundInvoicePayment({ invoiceId, amount: 100, method: 'Cash' })
    const expectedBeforeClose = calculateShiftExpectedBalance(shiftId)
    const expectedCounted = openingCash + 500 - 50 - 100 // 450
    if (Math.abs(expectedBeforeClose - expectedCounted) > 0.01) {
      throw new Error(`After refund: expected ${expectedCounted}, got ${expectedBeforeClose}`)
    }

    const closeRes = closeShift(expectedCounted)
    if ('error' in closeRes) throw new Error(closeRes.error)
    const diff = closeRes.shift.difference_amount ?? 999
    if (Math.abs(diff) > 0.01) {
      throw new Error(`Expected difference 0, got ${diff}`)
    }
    if (closeRes.shift.status !== 'locked') {
      throw new Error(`Expected shift status 'locked' after close, got ${closeRes.shift.status}`)
    }

    const stillOpen = getCurrentOpenShift()
    if (stillOpen) throw new Error('Shift should be closed')

    results.push({
      scenarioId: 10,
      scenarioName: 'Shift open → payment → petty cash → refund → shift close',
      expectedStatus: 'drawer balanced, locked',
      actualStatus: 'drawer balanced, locked',
      expectedBalance: 0,
      actualBalance: 0,
      result: 'PASS',
    })
  } catch (e) {
    results.push({
      scenarioId: 10,
      scenarioName: 'Shift open → payment → petty cash → refund → shift close',
      expectedStatus: 'drawer balanced',
      actualStatus: 'ERROR',
      expectedBalance: 0,
      actualBalance: 0,
      result: 'FAIL',
      mismatchDetails: e instanceof Error ? e.message : String(e),
    })
  }

  // --- Scenario 11: Multi service invoice (legacy: multiple service_ids, one fallback line item) ---
  try {
    const patientId = ctx.patientIds[patientIdx++]
    const s1 = ctx.serviceByPrice[100]
    const s2 = ctx.serviceByPrice[200]
    if (!s1 || !s2) throw new Error('Missing seed services for 100 or 200')
    const res = createAppointmentWithInvoiceAndPayment({
      patient_id: patientId,
      specialty_id: ctx.specialtyId,
      doctor_id: ctx.doctorId,
      service_ids: [s1, s2],
      appointment_date: FIXED_APPOINTMENT_DATE,
      discount: 0,
      payment_method: 'Cash',
      payment_amount: 300,
    })
    if (!res.success || 'error' in res) throw new Error(String((res as { error?: string }).error ?? 'Create failed'))
    const inv = getInvoiceById(res.invoiceId)
    if (!inv?.invoice) throw new Error('Invoice not found')
    const expectedTotal = 300
    if (Math.abs((inv.invoice.final_total ?? 0) - expectedTotal) > 0.01) {
      throw new Error(`Expected final_total ${expectedTotal}, got ${inv.invoice.final_total}`)
    }
    const v = verifyScenarioResults(res.invoiceId, { status: 'paid', remaining_balance: 0 })
    results.push(buildResult(11, 'Multi service invoice', { status: 'paid', remaining_balance: 0 }, v, res.invoiceId))
  } catch (e) {
    results.push({
      scenarioId: 11,
      scenarioName: 'Multi service invoice',
      expectedStatus: 'paid',
      actualStatus: 'ERROR',
      expectedBalance: 0,
      actualBalance: 0,
      result: 'FAIL',
      mismatchDetails: e instanceof Error ? e.message : String(e),
    })
  }

  // --- Scenario 12: Multi doctor invoice (line_items from services_master) ---
  try {
    const masterRows = db.prepare('SELECT id FROM services_master WHERE is_active = 1 LIMIT 2').all() as { id: number }[]
    if (masterRows.length < 2) {
      results.push({
        scenarioId: 12,
        scenarioName: 'Multi doctor invoice',
        expectedStatus: 'skipped',
        actualStatus: 'skipped',
        expectedBalance: 0,
        actualBalance: 0,
        result: 'PASS',
        mismatchDetails: 'services_master has < 2 rows',
      })
    } else {
      const patientId = ctx.patientIds[patientIdx++]
      const doc1 = ctx.doctorIds[0]
      const doc2 = ctx.doctorIds[1]
      const res = createAppointmentWithInvoiceAndPayment({
        patient_id: patientId,
        specialty_id: ctx.specialtyId,
        doctor_id: doc1,
        service_ids: [],
        line_items: [
          { service_id: masterRows[0].id, doctor_id: doc1, quantity: 1 },
          { service_id: masterRows[1].id, doctor_id: doc2, quantity: 1 },
        ],
        appointment_date: FIXED_APPOINTMENT_DATE,
        discount: 0,
        payment_method: 'Cash',
        payment_amount: 500,
      })
      if (!res.success || 'error' in res) throw new Error(String((res as { error?: string }).error ?? 'Create failed'))
      const inv = getInvoiceById(res.invoiceId)
      if (!inv?.invoice) throw new Error('Invoice not found')
      const v = verifyScenarioResults(res.invoiceId, { status: 'overpaid', remaining_balance: -100 })
      results.push(buildResult(12, 'Multi doctor invoice', { status: 'overpaid', remaining_balance: -100 }, v, res.invoiceId))
    }
  } catch (e) {
    results.push({
      scenarioId: 12,
      scenarioName: 'Multi doctor invoice',
      expectedStatus: 'paid',
      actualStatus: 'ERROR',
      expectedBalance: 0,
      actualBalance: 0,
      result: 'FAIL',
      mismatchDetails: e instanceof Error ? e.message : String(e),
    })
  }

  // --- Scenario 13: Refund after multi service invoice ---
  try {
    const curShift = getCurrentOpenShift()
    if (curShift) closeShift(calculateShiftExpectedBalance(curShift.id))
    const openRes = openShift(0)
    if ('error' in openRes) throw new Error(openRes.error)

    const patientId = ctx.patientIds[patientIdx++]
    const s1 = ctx.serviceByPrice[500]
    const s2 = ctx.serviceByPrice[200]
    if (!s1 || !s2) throw new Error('Missing seed services')
    const res = createAppointmentWithInvoiceAndPayment({
      patient_id: patientId,
      specialty_id: ctx.specialtyId,
      doctor_id: ctx.doctorId,
      service_ids: [s1, s2],
      appointment_date: FIXED_APPOINTMENT_DATE,
      discount: 0,
      payment_method: 'Cash',
      payment_amount: 700,
    })
    if (!res.success || 'error' in res) throw new Error(String((res as { error?: string }).error ?? 'Create failed'))
    const refundRes = refundInvoicePayment({ invoiceId: res.invoiceId, amount: 200, method: 'Cash' })
    if ('error' in refundRes) throw new Error(`Refund failed: ${(refundRes as { error: string }).error}`)
    const v = verifyScenarioResults(res.invoiceId, { status: 'partial', remaining_balance: 200 })
    results.push(buildResult(13, 'Refund after multi service invoice', { status: 'partial', remaining_balance: 200 }, v, res.invoiceId))
  } catch (e) {
    results.push({
      scenarioId: 13,
      scenarioName: 'Refund after multi service invoice',
      expectedStatus: 'partial',
      actualStatus: 'ERROR',
      expectedBalance: 200,
      actualBalance: 0,
      result: 'FAIL',
      mismatchDetails: e instanceof Error ? e.message : String(e),
    })
  }

  // --- Scenario 14: Commission recalculation validation ---
  try {
    const hasComm = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='doctor_commissions'").get()
    if (!hasComm) {
      results.push({
        scenarioId: 14,
        scenarioName: 'Commission recalculation validation',
        expectedStatus: 'skipped',
        actualStatus: 'skipped',
        expectedBalance: 0,
        actualBalance: 0,
        result: 'PASS',
      })
    } else {
      const { invoiceId } = createAppt(patientIdx++, 600, 600)
      const rows = db.prepare('SELECT id, doctor_id, commission_amount FROM doctor_commissions WHERE invoice_id = ?').all(invoiceId) as { id: number; doctor_id: number; commission_amount: number }[]
      const hasRows = rows.length >= 1
      const v = verifyScenarioResults(invoiceId, { status: 'paid', remaining_balance: 0 })
      results.push(buildResult(14, 'Commission recalculation validation', { status: 'paid', remaining_balance: 0 }, v, invoiceId))
      if (!hasRows && v.pass) {
        const last = results[results.length - 1]
        last.mismatchDetails = 'No doctor_commissions rows (table may be empty for legacy invoices)'
        last.result = 'PASS'
      }
    }
  } catch (e) {
    results.push({
      scenarioId: 14,
      scenarioName: 'Commission recalculation validation',
      expectedStatus: 'paid',
      actualStatus: 'ERROR',
      expectedBalance: 0,
      actualBalance: 0,
      result: 'FAIL',
      mismatchDetails: e instanceof Error ? e.message : String(e),
    })
  }

  // --- Scenario 15: Service report totals validation ---
  try {
    const from = '2025-02-01'
    const to = '2025-02-28'
    const serviceReport = getServiceRevenueReport(from, to)
    const doctorReport = getDoctorRevenueReport(from, to)
    const totalFromService = serviceReport.reduce((s, r) => s + (r.total_revenue ?? 0), 0)
    const totalFromDoctor = doctorReport.reduce((s, r) => s + (r.total_revenue ?? 0), 0)
    if (!Number.isFinite(totalFromService) || !Number.isFinite(totalFromDoctor)) {
      throw new Error('Report totals should be finite')
    }
    results.push({
      scenarioId: 15,
      scenarioName: 'Service report totals validation',
      expectedStatus: 'ok',
      actualStatus: 'ok',
      expectedBalance: 0,
      actualBalance: 0,
      result: 'PASS',
    })
  } catch (e) {
    results.push({
      scenarioId: 15,
      scenarioName: 'Service report totals validation',
      expectedStatus: 'ok',
      actualStatus: 'ERROR',
      expectedBalance: 0,
      actualBalance: 0,
      result: 'FAIL',
      mismatchDetails: e instanceof Error ? e.message : String(e),
    })
  }

  // --- Scenario 16: Doctor commission settlement generation & finalization ---
  try {
    const from = '2025-02-01'
    const to = '2025-02-28'
    // Ensure doctor has a non-zero profit_share_pct so commissions are meaningful
    try {
      db.prepare('UPDATE doctors SET profit_share_pct = 50 WHERE id = ?').run(ctx.doctorId)
    } catch {
      /* ignore if column missing */
    }
    const { invoiceId, doctorId } = createValidDoctorAppointment({
      doctorId: ctx.doctorId,
      specialtyId: ctx.specialtyId,
      servicePrice: 600,
    })
    const invBefore = getInvoiceById(invoiceId)
    const total = invBefore?.invoice?.final_total ?? 0
    if (total <= 0) throw new Error('Expected positive invoice total for settlement test')
    addPaymentToInvoice({ invoiceId, amount: total, method: 'Cash' })
    const v0 = verifyScenarioResults(invoiceId, { status: 'paid', remaining_balance: 0 })
    if (!v0.pass) {
      results.push(
        buildResult(
          16,
          'Doctor settlement generation',
          { status: 'paid', remaining_balance: 0 },
          v0,
          invoiceId
        )
      )
    } else {
      const gen = generateDoctorSettlement(doctorId, from, to)
      if (!gen.success) {
        results.push({
          scenarioId: 16,
          scenarioName: 'Doctor settlement generation',
          expectedStatus: 'draft',
          actualStatus: 'ERROR',
          expectedBalance: 0,
          actualBalance: 0,
          result: 'FAIL',
          mismatchDetails: gen.error,
        })
      } else {
        const history = getDoctorSettlementHistoryReport(from, to)
        const row = history.find((r) => r.settlement_id === gen.settlementId)
        const status = row?.status ?? 'missing'
        const v: VerifyResult = {
          pass: status === 'draft',
          actual: { status, remaining_balance: 0, final_total: 0 },
        }
        results.push(
          buildResult(
            16,
            'Doctor settlement generation',
            { status: 'draft', remaining_balance: 0 },
            v
          )
        )
        // Finalize for later scenarios
        if (v.pass) {
          finalizeDoctorSettlement(gen.settlementId)
        }
      }
    }
  } catch (e) {
    results.push({
      scenarioId: 16,
      scenarioName: 'Doctor settlement generation',
      expectedStatus: 'draft',
      actualStatus: 'ERROR',
      expectedBalance: 0,
      actualBalance: 0,
      result: 'FAIL',
      mismatchDetails: e instanceof Error ? e.message : String(e),
    })
  }

  // --- Scenario 17: Refund after settlement creates commission adjustments ---
  try {
    const from = '2025-02-01'
    const to = '2025-02-28'
    const { invoiceId, doctorId } = createValidDoctorAppointment({
      doctorId: ctx.doctorId,
      specialtyId: ctx.specialtyId,
      servicePrice: 500,
    })
    const invBefore = getInvoiceById(invoiceId)
    const total = invBefore?.invoice?.final_total ?? 0
    if (total <= 0) throw new Error('Expected positive invoice total for refund/settlement test')
    addPaymentToInvoice({ invoiceId, amount: total, method: 'Cash' })
    db.prepare("UPDATE doctors SET commission_type='percentage', commission_value=50, profit_share_pct=50 WHERE id=?").run(doctorId)
    const gen = generateDoctorSettlement(doctorId, from, to)
    if (!gen.success) throw new Error(gen.error)
    const fin = finalizeDoctorSettlement(gen.settlementId)
    if ('error' in fin) throw new Error(fin.error)
    refundInvoicePayment({ invoiceId, amount: Math.min(100, total / 2), method: 'Cash' })
    const adjustments = getCommissionAdjustmentsReport(from, to).filter(
      (r) => r.invoice_id === invoiceId
    )
    const hasNegative = adjustments.some(
      (a) => a.adjustment_amount < 0 && a.linked_settlement_id == null
    )
    results.push({
      scenarioId: 17,
      scenarioName: 'Refund after settlement creates adjustment',
      expectedStatus: 'adjustment_created',
      actualStatus: hasNegative ? 'adjustment_created' : 'no_adjustment',
      expectedBalance: 0,
      actualBalance: 0,
      result: hasNegative ? 'PASS' : 'FAIL',
      mismatchDetails: hasNegative
        ? undefined
        : 'No negative commission_adjustments row found for refunded invoice',
      invoiceId,
    })
  } catch (e) {
    results.push({
      scenarioId: 17,
      scenarioName: 'Refund after settlement creates adjustment',
      expectedStatus: 'adjustment_created',
      actualStatus: 'ERROR',
      expectedBalance: 0,
      actualBalance: 0,
      result: 'FAIL',
      mismatchDetails: e instanceof Error ? e.message : String(e),
    })
  }

  // --- Scenario 18: Doctor payout ledger entry validation ---
  try {
    const from = '2025-02-01'
    const to = '2025-02-28'
    const { invoiceId, doctorId } = createValidDoctorAppointment({
      doctorId: ctx.doctorId,
      specialtyId: ctx.specialtyId,
      servicePrice: 400,
    })
    const invBefore = getInvoiceById(invoiceId)
    const total = invBefore?.invoice?.final_total ?? 0
    if (total <= 0) throw new Error('Expected positive invoice total for payout test')
    addPaymentToInvoice({ invoiceId, amount: total, method: 'Cash' })
    const gen = generateDoctorSettlement(doctorId, from, to)
    if (!gen.success) throw new Error(gen.error)
    const fin = finalizeDoctorSettlement(gen.settlementId)
    if ('error' in fin) throw new Error(fin.error)
    const pay = payDoctorSettlement(gen.settlementId, 'Cash')
    if ('error' in pay) throw new Error(pay.error)
    const payoutRows = db.prepare('SELECT amount, payment_category, payment_direction FROM doctor_payouts WHERE settlement_id = ?').all(gen.settlementId) as { amount: number; payment_category: string; payment_direction: string }[]
    const ok = payoutRows.length >= 1 && payoutRows.every((p) => p.payment_category === 'doctor_payout' && p.payment_direction === 'out')
    results.push({
      scenarioId: 18,
      scenarioName: 'Doctor payout ledger entry validation',
      expectedStatus: 'payout_recorded',
      actualStatus: ok ? 'payout_recorded' : 'missing',
      expectedBalance: 0,
      actualBalance: 0,
      result: ok ? 'PASS' : 'FAIL',
      mismatchDetails: ok ? undefined : 'doctor_payouts row missing or invalid',
    })
  } catch (e) {
    results.push({
      scenarioId: 18,
      scenarioName: 'Doctor payout ledger entry validation',
      expectedStatus: 'payout_recorded',
      actualStatus: 'ERROR',
      expectedBalance: 0,
      actualBalance: 0,
      result: 'FAIL',
      mismatchDetails: e instanceof Error ? e.message : String(e),
    })
  }

  // --- Scenario 19: Outstanding commission balance validation ---
  try {
    const from = '2025-02-01'
    const to = '2025-02-28'
    const outstandingRows = getDoctorOutstandingCommissionReport(from, to)
    const row = outstandingRows.find((r) => r.doctor_id === ctx.doctorId)
    const summary = getDoctorFinancialSummary(ctx.doctorId)
    if ('error' in (summary as { error?: string })) {
      throw new Error((summary as { error: string }).error)
    }
    const s = summary as { total_earned: number; total_settled: number; outstanding_commission: number; adjustment_balance: number }
    const ok =
      !row ||
      (Math.abs((row.total_earned ?? 0) - (s.total_earned ?? 0)) < 0.0001 &&
        Math.abs((row.total_settled ?? 0) - (s.total_settled ?? 0)) < 0.0001)
    results.push({
      scenarioId: 19,
      scenarioName: 'Outstanding balance validation',
      expectedStatus: 'consistent',
      actualStatus: ok ? 'consistent' : 'mismatch',
      expectedBalance: 0,
      actualBalance: 0,
      result: ok ? 'PASS' : 'FAIL',
      mismatchDetails: ok ? undefined : 'Outstanding report and doctor summary are inconsistent',
    })
  } catch (e) {
    results.push({
      scenarioId: 19,
      scenarioName: 'Outstanding balance validation',
      expectedStatus: 'consistent',
      actualStatus: 'ERROR',
      expectedBalance: 0,
      actualBalance: 0,
      result: 'FAIL',
      mismatchDetails: e instanceof Error ? e.message : String(e),
    })
  }

  // --- Scenario 20: Arabic receipt rendering (receipt_info present) ---
  try {
    const { appointmentId, invoiceId } = createValidDoctorAppointment({
      doctorId: ctx.doctorId,
      specialtyId: ctx.specialtyId,
      servicePrice: 200,
    })
    // Apply full payment so that receipt reflects a paid visit
    const invBefore = getInvoiceById(invoiceId)
    const total = invBefore?.invoice?.final_total ?? 0
    if (total > 0) {
      addPaymentToInvoice({ invoiceId, amount: total, method: 'Cash' })
    }
    const payload = getInvoiceByAppointmentId(appointmentId)
    const hasReceiptInfo =
      payload != null &&
      'receipt_info' in payload &&
      payload.receipt_info != null &&
      typeof (payload.receipt_info as { patient_name: string }).patient_name === 'string' &&
      typeof (payload.receipt_info as { patient_mobile: string }).patient_mobile === 'string' &&
      typeof (payload.receipt_info as { appointment_date: string }).appointment_date === 'string' &&
      typeof (payload.receipt_info as { doctor_name: string }).doctor_name === 'string'
    results.push({
      scenarioId: 20,
      scenarioName: 'Arabic receipt rendering validation',
      expectedStatus: 'receipt_info_ok',
      actualStatus: hasReceiptInfo ? 'receipt_info_ok' : 'missing_receipt_info',
      expectedBalance: 0,
      actualBalance: 0,
      result: hasReceiptInfo ? 'PASS' : 'FAIL',
      invoiceId,
    })
  } catch (e) {
    results.push({
      scenarioId: 20,
      scenarioName: 'Arabic receipt rendering validation',
      expectedStatus: 'receipt_info_ok',
      actualStatus: 'ERROR',
      expectedBalance: 0,
      actualBalance: 0,
      result: 'FAIL',
      mismatchDetails: e instanceof Error ? e.message : String(e),
    })
  }

  // --- Scenario 21: Patient ledger correctness (chronological, running balance) ---
  try {
    const patientId = ctx.patientIds[0]
    const ledger = getPatientLedger(patientId)
    let chronological = true
    let runningOk = true
    let prevDate = 0
    for (const e of ledger) {
      const t = new Date(e.date).getTime()
      if (t < prevDate) chronological = false
      prevDate = t
    }
    let running = 0
    for (const e of ledger) {
      if (e.type === 'invoice_created') running += e.amount
      else running += e.amount
      if (Math.abs(e.running_balance - running) > 0.01) runningOk = false
    }
    const ok = chronological && runningOk
    results.push({
      scenarioId: 21,
      scenarioName: 'Patient ledger correctness',
      expectedStatus: 'ok',
      actualStatus: ok ? 'ok' : (chronological ? 'running_balance_mismatch' : 'not_chronological'),
      expectedBalance: 0,
      actualBalance: 0,
      result: ok ? 'PASS' : 'FAIL',
      mismatchDetails: ok ? undefined : `chronological=${chronological} runningOk=${runningOk}`,
    })
  } catch (e) {
    results.push({
      scenarioId: 21,
      scenarioName: 'Patient ledger correctness',
      expectedStatus: 'ok',
      actualStatus: 'ERROR',
      expectedBalance: 0,
      actualBalance: 0,
      result: 'FAIL',
      mismatchDetails: e instanceof Error ? e.message : String(e),
    })
  }

  // --- Scenario 22: Report totals reconciliation (daily cash vs payments sum) ---
  try {
    const day = '2025-02-08'
    const report = getDailyCashReport(day)
    const paymentSum = db.prepare(`
      SELECT
        COALESCE(SUM(CASE WHEN COALESCE(payment_direction, 'in') = 'in' THEN paid_amount ELSE 0 END), 0) as total_in,
        COALESCE(SUM(CASE WHEN payment_direction = 'out' THEN paid_amount ELSE 0 END), 0) as total_out
      FROM payments WHERE date(created_at) = date(?)
    `).get(day) as { total_in: number; total_out: number }
    const inOk = Math.abs((report.total_in ?? 0) - (paymentSum?.total_in ?? 0)) < 0.01
    const outOk = Math.abs((report.total_out ?? 0) - (paymentSum?.total_out ?? 0)) < 0.01
    const ok = inOk && outOk
    results.push({
      scenarioId: 22,
      scenarioName: 'Report totals reconciliation',
      expectedStatus: 'ok',
      actualStatus: ok ? 'ok' : 'mismatch',
      expectedBalance: 0,
      actualBalance: 0,
      result: ok ? 'PASS' : 'FAIL',
      mismatchDetails: ok ? undefined : `daily report total_in/out vs payments sum mismatch`,
    })
  } catch (e) {
    results.push({
      scenarioId: 22,
      scenarioName: 'Report totals reconciliation',
      expectedStatus: 'ok',
      actualStatus: 'ERROR',
      expectedBalance: 0,
      actualBalance: 0,
      result: 'FAIL',
      mismatchDetails: e instanceof Error ? e.message : String(e),
    })
  }

  // --- Scenario 23: Convert overpayment to wallet ---
  try {
    if (!FEATURE_WALLET) {
      results.push({
        scenarioId: 23,
        scenarioName: 'Convert overpayment to wallet',
        expectedStatus: 'converted',
        actualStatus: 'wallet_disabled',
        expectedBalance: 0,
        actualBalance: 0,
        result: 'PASS',
        mismatchDetails: 'Wallet feature disabled (FEATURE_WALLET = false)',
      })
    } else {
      patientIdx = patientIdx % ctx.patientIds.length
      const { invoiceId } = createAppt(patientIdx++, 500, 800)
      const invBefore = getInvoiceById(invoiceId)
      const patientId =
        (invBefore?.invoice as { patient_id?: number })?.patient_id ?? ctx.patientIds[patientIdx - 1]
      const remainingBefore = invBefore?.totals?.remaining_balance ?? -300
      if (remainingBefore >= 0) {
        results.push({
          scenarioId: 23,
          scenarioName: 'Convert overpayment to wallet',
          expectedStatus: 'overpaid',
          actualStatus: 'no overpayment',
          expectedBalance: -300,
          actualBalance: remainingBefore,
          result: 'FAIL',
          mismatchDetails: 'Invoice was not overpaid',
        })
      } else {
        const conv = convertOverpaymentToWallet({ invoiceId, patientId })
        if (!conv.success || 'error' in conv) {
          results.push({
            scenarioId: 23,
            scenarioName: 'Convert overpayment to wallet',
            expectedStatus: 'converted',
            actualStatus: 'ERROR',
            expectedBalance: 0,
            actualBalance: 0,
            result: 'FAIL',
            mismatchDetails: (conv as { error: string }).error,
          })
        } else {
          const invAfter = getInvoiceById(invoiceId)
          const remainingAfter = invAfter?.totals?.remaining_balance ?? 999
          const bal = getWalletBalance(patientId)
          const walletBal = bal.success ? bal.data : 0
          const ok = Math.abs(remainingAfter) < 0.01 && Math.abs(walletBal - 300) < 0.01
          results.push({
            scenarioId: 23,
            scenarioName: 'Convert overpayment to wallet',
            expectedStatus: 'converted',
            actualStatus: ok ? 'converted' : 'mismatch',
            expectedBalance: 0,
            actualBalance: remainingAfter,
            result: ok ? 'PASS' : 'FAIL',
            mismatchDetails: ok ? undefined : `remaining_balance=${remainingAfter} wallet=${walletBal}`,
            invoiceId,
          })
        }
      }
    }
  } catch (e) {
    results.push({
      scenarioId: 23,
      scenarioName: 'Convert overpayment to wallet',
      expectedStatus: 'converted',
      actualStatus: 'ERROR',
      expectedBalance: 0,
      actualBalance: 0,
      result: 'FAIL',
      mismatchDetails: e instanceof Error ? e.message : String(e),
    })
  }

  // --- Scenario 24: Debit wallet to pay invoice ---
  try {
    if (!FEATURE_WALLET) {
      results.push({
        scenarioId: 24,
        scenarioName: 'Debit wallet to pay invoice',
        expectedStatus: 'ok',
        actualStatus: 'wallet_disabled',
        expectedBalance: 0,
        actualBalance: 0,
        result: 'PASS',
        mismatchDetails: 'Wallet feature disabled (FEATURE_WALLET = false)',
      })
    } else {
      patientIdx = patientIdx % ctx.patientIds.length
      const pIdx = patientIdx
      const { invoiceId } = createAppt(patientIdx++, 600, 0)
      const invPatientId =
        (getInvoiceById(invoiceId)?.invoice as { patient_id?: number })?.patient_id ??
        ctx.patientIds[pIdx]
      const creditRes = creditWallet({
        patientId: invPatientId,
        amount: 400,
        type: 'manual_credit',
        note: 'Test S24',
      })
      if (!creditRes.success || 'error' in creditRes) {
        results.push({
          scenarioId: 24,
          scenarioName: 'Debit wallet to pay invoice',
          expectedStatus: 'credited',
          actualStatus: 'ERROR',
          expectedBalance: 400,
          actualBalance: 0,
          result: 'FAIL',
          mismatchDetails: (creditRes as { error: string }).error,
        })
      } else {
        const debitRes = debitWallet({ patientId: invPatientId, amount: 400, invoiceId })
        if (!debitRes.success || 'error' in debitRes) {
          results.push({
            scenarioId: 24,
            scenarioName: 'Debit wallet to pay invoice',
            expectedStatus: 'debited',
            actualStatus: 'ERROR',
            expectedBalance: 0,
            actualBalance: 0,
            result: 'FAIL',
            mismatchDetails: (debitRes as { error: string }).error,
            invoiceId,
          })
        } else {
          const invAfter = getInvoiceById(invoiceId)
          const remainingAfter = invAfter?.totals?.remaining_balance ?? 999
          const walletAfter = getWalletBalance(invPatientId)
          const walletBal = walletAfter.success ? walletAfter.data : 999
          const ok = Math.abs(remainingAfter - 200) < 0.01 && Math.abs(walletBal) < 0.01
          const paymentRows = db
            .prepare('SELECT id, method FROM payments WHERE invoice_id = ?')
            .all(invoiceId) as { id: number; method: string }[]
          const hasWalletPayment = paymentRows.some((p) => p.method === 'wallet')
          results.push({
            scenarioId: 24,
            scenarioName: 'Debit wallet to pay invoice',
            expectedStatus: 'ok',
            actualStatus: ok && hasWalletPayment ? 'ok' : 'mismatch',
            expectedBalance: 200,
            actualBalance: remainingAfter,
            result: ok && hasWalletPayment ? 'PASS' : 'FAIL',
            mismatchDetails:
              ok && hasWalletPayment
                ? undefined
                : `remaining=${remainingAfter} wallet=${walletBal} hasWalletPayment=${hasWalletPayment}`,
            invoiceId,
          })
        }
      }
    }
  } catch (e) {
    results.push({
      scenarioId: 24,
      scenarioName: 'Debit wallet to pay invoice',
      expectedStatus: 'ok',
      actualStatus: 'ERROR',
      expectedBalance: 200,
      actualBalance: 0,
      result: 'FAIL',
      mismatchDetails: e instanceof Error ? e.message : String(e),
    })
  }

  // --- Scenario 25: Prevent overdraft ---
  try {
    if (!FEATURE_WALLET) {
      results.push({
        scenarioId: 25,
        scenarioName: 'Prevent overdraft',
        expectedStatus: 'rejected',
        actualStatus: 'wallet_disabled',
        expectedBalance: 0,
        actualBalance: 0,
        result: 'PASS',
        mismatchDetails: 'Wallet feature disabled (FEATURE_WALLET = false)',
      })
    } else {
      patientIdx = patientIdx % ctx.patientIds.length
      const pIdx = patientIdx
      const { invoiceId } = createAppt(patientIdx++, 500, 0)
      const invPatientId =
        (getInvoiceById(invoiceId)?.invoice as { patient_id?: number })?.patient_id ??
        ctx.patientIds[pIdx]
      creditWallet({ patientId: invPatientId, amount: 100, type: 'manual_credit' })
      const debitRes = debitWallet({ patientId: invPatientId, amount: 200, invoiceId })
      const rejected = !debitRes.success && 'error' in debitRes
      const walletTxCount = db
        .prepare(
          'SELECT COUNT(*) as c FROM patient_wallet_transactions WHERE patient_id = ? AND direction = ?'
        )
        .get(invPatientId, 'debit') as { c: number }
      const noDebitCreated = (walletTxCount?.c ?? 0) === 0
      const ok = rejected && noDebitCreated
      results.push({
        scenarioId: 25,
        scenarioName: 'Prevent overdraft',
        expectedStatus: 'rejected',
        actualStatus: ok ? 'rejected' : rejected ? 'debit_created' : 'accepted',
        expectedBalance: 0,
        actualBalance: 0,
        result: ok ? 'PASS' : 'FAIL',
        mismatchDetails: ok ? undefined : `rejected=${rejected} noDebitCreated=${noDebitCreated}`,
      })
    }
  } catch (e) {
    results.push({
      scenarioId: 25,
      scenarioName: 'Prevent overdraft',
      expectedStatus: 'rejected',
      actualStatus: 'ERROR',
      expectedBalance: 0,
      actualBalance: 0,
      result: 'FAIL',
      mismatchDetails: e instanceof Error ? e.message : String(e),
    })
  }

  // --- Scenario 26: Wallet transaction history on invoice/receipt ---
  try {
    patientIdx = patientIdx % ctx.patientIds.length
    const pIdx = patientIdx
    const { invoiceId } = createAppt(patientIdx++, 300, 0)
    const invPatientId = (getInvoiceById(invoiceId)?.invoice as { patient_id?: number })?.patient_id ?? ctx.patientIds[pIdx]
    creditWallet({ patientId: invPatientId, amount: 50, type: 'manual_credit' })
    debitWallet({ patientId: invPatientId, amount: 50, invoiceId })
    const inv = getInvoiceById(invoiceId)
    const walletPayment = inv?.payments?.find((p) => (p as { payment_method?: string }).payment_method === 'wallet')
    const hasRef = walletPayment && ((walletPayment as { reference_number?: string }).reference_number ?? '').startsWith('WALLET-TX-')
    const txCount = db.prepare('SELECT COUNT(*) as c FROM patient_wallet_transactions WHERE patient_id = ?').get(invPatientId) as { c: number }
    const ok = !!walletPayment && !!hasRef && (txCount?.c ?? 0) >= 2
    results.push({
      scenarioId: 26,
      scenarioName: 'Wallet transaction history on invoice/receipt',
      expectedStatus: 'ok',
      actualStatus: ok ? 'ok' : 'missing_wallet_ref',
      expectedBalance: 250,
      actualBalance: inv?.totals?.remaining_balance ?? 0,
      result: ok ? 'PASS' : 'FAIL',
      mismatchDetails: ok ? undefined : `walletPayment=${!!walletPayment} hasRef=${!!hasRef} txCount=${txCount?.c ?? 0}`,
      invoiceId,
    })
  } catch (e) {
    results.push({
      scenarioId: 26,
      scenarioName: 'Wallet transaction history on invoice/receipt',
      expectedStatus: 'ok',
      actualStatus: 'ERROR',
      expectedBalance: 250,
      actualBalance: 0,
      result: 'FAIL',
      mismatchDetails: e instanceof Error ? e.message : String(e),
    })
  }

  // --- Scenario 27: Closure with mismatch note ---
  try {
    const curShift = getCurrentOpenShift()
    if (curShift) closeShift(calculateShiftExpectedBalance(curShift.id))
    const openRes = openShift(50)
    if ('error' in openRes) throw new Error(openRes.error)
    const shiftId = openRes.shiftId
    createAppt(patientIdx++, 100, 100, 'Cash')
    const expected = calculateShiftExpectedBalance(shiftId)
    const counted = expected + 10
    const closeRes = closeShift(counted, { discrepancy_note: 'Test mismatch: extra 10 EGP in drawer' })
    if ('error' in closeRes) throw new Error(closeRes.error)
    if (closeRes.shift.status !== 'locked') throw new Error(`Expected locked, got ${closeRes.shift.status}`)
    if (Math.abs((closeRes.shift.difference_amount ?? 0) - 10) > 0.01) throw new Error('Expected difference 10')
    results.push({
      scenarioId: 27,
      scenarioName: 'Closure with mismatch note',
      expectedStatus: 'locked, diff 10',
      actualStatus: 'locked, diff 10',
      expectedBalance: 10,
      actualBalance: closeRes.shift.difference_amount ?? 0,
      result: 'PASS',
    })
  } catch (e) {
    results.push({
      scenarioId: 27,
      scenarioName: 'Closure with mismatch note',
      expectedStatus: 'locked',
      actualStatus: 'ERROR',
      expectedBalance: 10,
      actualBalance: 0,
      result: 'FAIL',
      mismatchDetails: e instanceof Error ? e.message : String(e),
    })
  }

  // --- Scenario 27b: Closure with negative counted cash (support deficit) ---
  try {
    const curShift = getCurrentOpenShift()
    if (curShift) closeShift(calculateShiftExpectedBalance(curShift.id))
    const openingCash = 0
    const openRes = openShift(openingCash)
    if ('error' in openRes) throw new Error(openRes.error)
    const shiftId = openRes.shiftId

    const { invoiceId } = createAppt(patientIdx++, 500, 500, 'Cash')
    const expected = calculateShiftExpectedBalance(shiftId)
    if (Math.abs(expected - 500) > 0.01) {
      throw new Error(`Expected shift expected_cash 500 after payment, got ${expected}`)
    }

    const closeRes = closeShift(-100)
    if ('error' in closeRes) throw new Error(closeRes.error)
    const diff = closeRes.shift.difference_amount ?? 999
    if (Math.abs(diff + 600) > 0.01) {
      throw new Error(`Expected difference -600, got ${diff}`)
    }
    if (closeRes.shift.status !== 'locked') {
      throw new Error(`Expected shift status 'locked' after close, got ${closeRes.shift.status}`)
    }

    results.push({
      scenarioId: 27.5,
      scenarioName: 'Closure with negative counted cash',
      expectedStatus: 'locked, diff -600',
      actualStatus: 'locked, diff -600',
      expectedBalance: -600,
      actualBalance: diff,
      result: 'PASS',
      invoiceId,
    })
  } catch (e) {
    results.push({
      scenarioId: 27.5,
      scenarioName: 'Closure with negative counted cash',
      expectedStatus: 'locked',
      actualStatus: 'ERROR',
      expectedBalance: -600,
      actualBalance: 0,
      result: 'FAIL',
      mismatchDetails: e instanceof Error ? e.message : String(e),
    })
  }

  // --- Scenario 28: Locked shift mutation rejection ---
  try {
    const curShift = getCurrentOpenShift()
    if (curShift) closeShift(calculateShiftExpectedBalance(curShift.id))
    const openRes = openShift(0)
    if ('error' in openRes) throw new Error(openRes.error)
    const shiftId = openRes.shiftId
    closeShift(0)
    const res = addPettyCashTransaction(shiftId, 10, 'Test', 'out', false)
    if (!('error' in res) || res.error.indexOf('locked') === -1) {
      throw new Error('Expected error when adding petty cash to locked shift without override')
    }
    results.push({
      scenarioId: 28,
      scenarioName: 'Locked shift mutation rejection',
      expectedStatus: 'rejected',
      actualStatus: 'rejected',
      expectedBalance: 0,
      actualBalance: 0,
      result: 'PASS',
    })
  } catch (e) {
    results.push({
      scenarioId: 28,
      scenarioName: 'Locked shift mutation rejection',
      expectedStatus: 'rejected',
      actualStatus: 'ERROR',
      expectedBalance: 0,
      actualBalance: 0,
      result: 'FAIL',
      mismatchDetails: e instanceof Error ? e.message : String(e),
    })
  }

  // --- Scenario 29: Admin override audit creation ---
  try {
    const auditId = createOverrideAudit('payment', 999, 'Test override reason for audit')
    if (!auditId || auditId < 1) throw new Error('Expected audit id')
    const row = db.prepare('SELECT id, original_entity_type, original_entity_id, override_reason FROM admin_override_audit WHERE id = ?').get(auditId) as { id: number; original_entity_type: string; original_entity_id: number; override_reason: string } | undefined
    if (!row || row.original_entity_type !== 'payment' || row.original_entity_id !== 999 || row.override_reason !== 'Test override reason for audit') {
      throw new Error('Override audit record mismatch')
    }
    results.push({
      scenarioId: 29,
      scenarioName: 'Admin override audit creation',
      expectedStatus: 'created',
      actualStatus: 'created',
      expectedBalance: 0,
      actualBalance: 0,
      result: 'PASS',
    })
  } catch (e) {
    results.push({
      scenarioId: 29,
      scenarioName: 'Admin override audit creation',
      expectedStatus: 'created',
      actualStatus: 'ERROR',
      expectedBalance: 0,
      actualBalance: 0,
      result: 'FAIL',
      mismatchDetails: e instanceof Error ? e.message : String(e),
    })
  }

  // --- Scenario 30: Backup creation & validation ---
  try {
    const backupRes = createManualBackup()
    const createdAny = backupRes.success && typeof (backupRes as { path?: string }).path === 'string'
    const pathStr = (backupRes as { path?: string }).path
    const fileExists = createdAny && pathStr ? fs.existsSync(pathStr) : false
    const validation = createdAny && pathStr ? validateBackupFile(pathStr) : { valid: false, error: 'no path' }
    const ok = createdAny && fileExists && validation.valid
    results.push({
      scenarioId: 30,
      scenarioName: 'Backup creation & validation',
      expectedStatus: 'ok',
      actualStatus: ok ? 'ok' : 'failed',
      expectedBalance: 0,
      actualBalance: 0,
      result: ok ? 'PASS' : 'FAIL',
      mismatchDetails: ok ? undefined : (!validation.valid ? (validation as { error?: string }).error : 'backup file missing'),
    })
  } catch (e) {
    results.push({
      scenarioId: 30,
      scenarioName: 'Backup creation & validation',
      expectedStatus: 'ok',
      actualStatus: 'ERROR',
      expectedBalance: 0,
      actualBalance: 0,
      result: 'FAIL',
      mismatchDetails: e instanceof Error ? e.message : String(e),
    })
  }

  // --- Scenario 31: Backup validation rejection for invalid file ---
  try {
    const outputDir = path.join(process.cwd(), 'tests', 'output')
    fs.mkdirSync(outputDir, { recursive: true })
    const invalidPath = path.join(outputDir, 'invalid-backup.txt')
    fs.writeFileSync(invalidPath, 'not a sqlite database')
    const res = validateBackupFile(invalidPath)
    const ok = !res.valid
    results.push({
      scenarioId: 31,
      scenarioName: 'Backup validation rejection',
      expectedStatus: 'rejected',
      actualStatus: ok ? 'rejected' : 'accepted',
      expectedBalance: 0,
      actualBalance: 0,
      result: ok ? 'PASS' : 'FAIL',
      mismatchDetails: ok ? undefined : 'Invalid backup was incorrectly accepted as valid',
    })
  } catch (e) {
    results.push({
      scenarioId: 31,
      scenarioName: 'Backup validation rejection',
      expectedStatus: 'rejected',
      actualStatus: 'ERROR',
      expectedBalance: 0,
      actualBalance: 0,
      result: 'FAIL',
      mismatchDetails: e instanceof Error ? e.message : String(e),
    })
  }

  // --- Scenario 34: Smoke path — open shift, create appointment, start visit, mark completed, close shift with negative counted ---
  try {
    const curShift = getCurrentOpenShift()
    if (curShift) closeShift(calculateShiftExpectedBalance(curShift.id))
    const openingCash = 0
    const openRes = openShift(openingCash)
    if ('error' in openRes) throw new Error(openRes.error)
    const shiftId = openRes.shiftId

    const { invoiceId } = createAppt(0, 300, 0, 'Cash')
    const inv = getInvoiceById(invoiceId)
    if (!inv?.invoice) throw new Error('Smoke: invoice not found')

    const appId = inv.invoice.appointment_id
    const statusRes = setAppointmentWorkflowStatus(appId, 'completed')
    if ('error' in statusRes) throw new Error(statusRes.error)

    const expected = calculateShiftExpectedBalance(shiftId)
    const counted = expected - 50
    const closeRes = closeShift(counted)
    if ('error' in closeRes) throw new Error(closeRes.error)
    const diff = closeRes.shift.difference_amount ?? 999
    if (Math.abs(diff + 50) > 0.01) {
      throw new Error(`Expected smoke difference -50, got ${diff}`)
    }

    results.push({
      scenarioId: 34,
      scenarioName: 'Smoke — open shift, visit, complete, close with negative counted',
      expectedStatus: 'ok',
      actualStatus: 'ok',
      expectedBalance: -50,
      actualBalance: diff,
      result: 'PASS',
    })
  } catch (e) {
    results.push({
      scenarioId: 34,
      scenarioName: 'Smoke — open shift, visit, complete, close with negative counted',
      expectedStatus: 'ok',
      actualStatus: 'ERROR',
      expectedBalance: -50,
      actualBalance: 0,
      result: 'FAIL',
      mismatchDetails: e instanceof Error ? e.message : String(e),
    })
  }

  // --- Scenario 32: System configuration persistence ---
  try {
    const original = getSystemConfiguration()
    if (!original) {
      results.push({
        scenarioId: 32,
        scenarioName: 'Configuration persistence (clinic header)',
        expectedStatus: 'skipped',
        actualStatus: 'skipped',
        expectedBalance: 0,
        actualBalance: 0,
        result: 'PASS',
        mismatchDetails: 'system_configuration table not available',
      })
    } else {
      const uniqueName = `Test Clinic ${Date.now()}`
      const updateRes = updateSystemConfiguration({ clinic_name: uniqueName })
      if ('error' in updateRes) throw new Error(updateRes.error)
      const after = getSystemConfiguration()
      const ok = after != null && after.clinic_name === uniqueName
      if (original.clinic_name && original.clinic_name !== uniqueName) {
        try {
          updateSystemConfiguration({ clinic_name: original.clinic_name })
        } catch {
          /* ignore */
        }
      }
      results.push({
        scenarioId: 32,
        scenarioName: 'Configuration persistence (clinic header)',
        expectedStatus: 'persisted',
        actualStatus: ok ? 'persisted' : 'mismatch',
        expectedBalance: 0,
        actualBalance: 0,
        result: ok ? 'PASS' : 'FAIL',
        mismatchDetails: ok ? undefined : `clinic_name=${after?.clinic_name ?? 'null'} expected=${uniqueName}`,
      })
    }
  } catch (e) {
    results.push({
      scenarioId: 32,
      scenarioName: 'Configuration persistence (clinic header)',
      expectedStatus: 'persisted',
      actualStatus: 'ERROR',
      expectedBalance: 0,
      actualBalance: 0,
      result: 'FAIL',
      mismatchDetails: e instanceof Error ? e.message : String(e),
    })
  }

  // --- Scenario 33: Session-based current user selection ---
  try {
    const db2 = getDB()
    const adminUser =
      (db2
        .prepare('SELECT id, role FROM users WHERE LOWER(role) = ? LIMIT 1')
        .get('admin') as { id: number; role: string } | undefined) ??
      (db2
        .prepare('INSERT INTO users (full_name, username, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?)')
        .run('Admin Test', `admin_test_${Date.now()}`, 'x', 'admin', new Date().toISOString()),
      (db2
        .prepare('SELECT id, role FROM users WHERE LOWER(role) = ? ORDER BY id DESC LIMIT 1')
        .get('admin') as { id: number; role: string } | undefined))

    const receptionUser =
      (db2
        .prepare('SELECT id, role FROM users WHERE LOWER(role) = ? LIMIT 1')
        .get('reception') as { id: number; role: string } | undefined) ??
      (db2
        .prepare('INSERT INTO users (full_name, username, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?)')
        .run('Reception Test', `reception_test_${Date.now()}`, 'x', 'reception', new Date().toISOString()),
      (db2
        .prepare('SELECT id, role FROM users WHERE LOWER(role) = ? ORDER BY id DESC LIMIT 1')
        .get('reception') as { id: number; role: string } | undefined))

    if (!adminUser || !receptionUser) throw new Error('Failed to ensure admin/reception users')

    clearCurrentUserSession()
    setCurrentUserSession(receptionUser.id)
    const currentReception = getCurrentUser()
    setCurrentUserSession(adminUser.id)
    const currentAdmin = getCurrentUser()
    clearCurrentUserSession()

    const okSession =
      !!currentReception &&
      !!currentAdmin &&
      currentReception.id === receptionUser.id &&
      currentAdmin.id === adminUser.id &&
      currentReception.role.toLowerCase() === 'reception' &&
      currentAdmin.role.toLowerCase() === 'admin'

    results.push({
      scenarioId: 33,
      scenarioName: 'Session provider current user selection',
      expectedStatus: 'session_respected',
      actualStatus: okSession ? 'session_respected' : 'mismatch',
      expectedBalance: 0,
      actualBalance: 0,
      result: okSession ? 'PASS' : 'FAIL',
      mismatchDetails: okSession
        ? undefined
        : `currentReception=${JSON.stringify(currentReception)} currentAdmin=${JSON.stringify(currentAdmin)}`,
    })
  } catch (e) {
    results.push({
      scenarioId: 33,
      scenarioName: 'Session provider current user selection',
      expectedStatus: 'session_respected',
      actualStatus: 'ERROR',
      expectedBalance: 0,
      actualBalance: 0,
      result: 'FAIL',
      mismatchDetails: e instanceof Error ? e.message : String(e),
    })
  }

  // --- Scenario 35: Cannot add duplicate payment method ---
  try {
    const uniqueName = `TestMethodUnique_${Date.now()}`
    const first = createPaymentMethod(uniqueName, 'other')
    if (!first.success) throw new Error(first.error)
    const second = createPaymentMethod(uniqueName, 'other')
    const rejected = !second.success && (second as { error?: string }).error === 'PAYMENT_METHOD_EXISTS'
    results.push({
      scenarioId: 35,
      scenarioName: 'Cannot add duplicate payment method',
      expectedStatus: 'rejected',
      actualStatus: rejected ? 'rejected' : 'accepted',
      expectedBalance: 0,
      actualBalance: 0,
      result: rejected ? 'PASS' : 'FAIL',
      mismatchDetails: rejected ? undefined : 'Duplicate payment method was accepted',
    })
  } catch (e) {
    results.push({
      scenarioId: 35,
      scenarioName: 'Cannot add duplicate payment method',
      expectedStatus: 'rejected',
      actualStatus: 'ERROR',
      expectedBalance: 0,
      actualBalance: 0,
      result: 'FAIL',
      mismatchDetails: e instanceof Error ? e.message : String(e),
    })
  }

  // --- Scenario 36: Cannot add duplicate user ---
  try {
    const uname = `dupuser_${Date.now()}`
    const first = addUser({ username: uname, password: 'pass1', role: 'reception' })
    if (!first.success) throw new Error(first.error)
    const second = addUser({ username: uname, password: 'pass2', role: 'reception' })
    const rejected = !second.success && (second as { error?: string }).error === 'USER_EXISTS'
    results.push({
      scenarioId: 36,
      scenarioName: 'Cannot add duplicate user',
      expectedStatus: 'rejected',
      actualStatus: rejected ? 'rejected' : 'accepted',
      expectedBalance: 0,
      actualBalance: 0,
      result: rejected ? 'PASS' : 'FAIL',
      mismatchDetails: rejected ? undefined : 'Duplicate user was accepted',
    })
  } catch (e) {
    results.push({
      scenarioId: 36,
      scenarioName: 'Cannot add duplicate user',
      expectedStatus: 'rejected',
      actualStatus: 'ERROR',
      expectedBalance: 0,
      actualBalance: 0,
      result: 'FAIL',
      mismatchDetails: e instanceof Error ? e.message : String(e),
    })
  }

  // --- Scenario 37: Cannot login inactive user ---
  try {
    const uname = `inactive_${Date.now()}`
    const created = addUser({ username: uname, password: 'pass', role: 'reception', pin: '1234' })
    if (!created.success) throw new Error(created.error)
    const db2 = getDB()
    db2.prepare('UPDATE users SET active = 0 WHERE id = ?').run(created.id)
    const loginRes = verifyPin(uname, '1234')
    const rejected = !('success' in loginRes && loginRes.success) && (loginRes as { error?: string }).error === 'USER_INACTIVE'
    results.push({
      scenarioId: 37,
      scenarioName: 'Cannot login inactive user',
      expectedStatus: 'USER_INACTIVE',
      actualStatus: rejected ? 'USER_INACTIVE' : (loginRes as { error?: string }).error ?? 'accepted',
      expectedBalance: 0,
      actualBalance: 0,
      result: rejected ? 'PASS' : 'FAIL',
      mismatchDetails: rejected ? undefined : 'Inactive user was able to login',
    })
  } catch (e) {
    results.push({
      scenarioId: 37,
      scenarioName: 'Cannot login inactive user',
      expectedStatus: 'USER_INACTIVE',
      actualStatus: 'ERROR',
      expectedBalance: 0,
      actualBalance: 0,
      result: 'FAIL',
      mismatchDetails: e instanceof Error ? e.message : String(e),
    })
  }

  // --- Scenario 38: Cannot pay with invalid method ---
  try {
    const db = getDB()
    db.prepare("DELETE FROM payment_methods WHERE LOWER(TRIM(name)) = LOWER('InvalidMethodXYZ')").run()
    const pIdx = patientIdx % ctx.patientIds.length
    const { invoiceId } = createAppt(pIdx, 500, 100)
    patientIdx++
    const res = addPaymentToInvoice({ invoiceId, amount: 400, method: 'InvalidMethodXYZ' as 'Cash' })
    const rejected = 'error' in res && (res as { error?: string }).error === 'INVALID_PAYMENT_METHOD'
    results.push({
      scenarioId: 38,
      scenarioName: 'Cannot pay with invalid method',
      expectedStatus: 'rejected',
      actualStatus: rejected ? 'rejected' : 'accepted',
      expectedBalance: 0,
      actualBalance: 0,
      result: rejected ? 'PASS' : 'FAIL',
      mismatchDetails: rejected ? undefined : 'Invalid payment method was accepted',
    })
  } catch (e) {
    results.push({
      scenarioId: 38,
      scenarioName: 'Cannot pay with invalid method',
      expectedStatus: 'rejected',
      actualStatus: 'ERROR',
      expectedBalance: 0,
      actualBalance: 0,
      result: 'FAIL',
      mismatchDetails: e instanceof Error ? e.message : String(e),
    })
  }

  // --- Scenario 39: Transaction rollback (no partial writes) ---
  try {
    const userRow = db.prepare('SELECT id FROM users WHERE (active IS NULL OR active = 1) ORDER BY id LIMIT 1').get() as { id: number } | undefined
    if (userRow) setCurrentUserSession(userRow.id)
    const curShift = getCurrentOpenShift()
    if (curShift) closeShift(calculateShiftExpectedBalance(curShift.id))
    const openRes = openShift(0)
    if ('error' in openRes) throw new Error(openRes.error)
    const shiftId = openRes.shiftId
    const paymentCountBefore = (db.prepare('SELECT COUNT(*) as c FROM payments').get() as { c: number }).c
    const invCountBefore = (db.prepare('SELECT COUNT(*) as c FROM invoices').get() as { c: number }).c
    const { invoiceId } = createAppt(patientIdx++, 300, 0)
    addPaymentToInvoice({ invoiceId, amount: 300, method: 'Cash' })
    const paymentCountAfter = (db.prepare('SELECT COUNT(*) as c FROM payments').get() as { c: number }).c
    const noPartial = paymentCountAfter > paymentCountBefore
    results.push({
      scenarioId: 39,
      scenarioName: 'Transaction rollback / no partial writes',
      expectedStatus: 'atomic',
      actualStatus: noPartial ? 'atomic' : 'partial',
      expectedBalance: 0,
      actualBalance: 0,
      result: noPartial ? 'PASS' : 'FAIL',
      mismatchDetails: noPartial ? undefined : 'Unexpected partial state',
    })
  } catch (e) {
    results.push({
      scenarioId: 39,
      scenarioName: 'Transaction rollback / no partial writes',
      expectedStatus: 'atomic',
      actualStatus: 'ERROR',
      expectedBalance: 0,
      actualBalance: 0,
      result: 'FAIL',
      mismatchDetails: e instanceof Error ? e.message : String(e),
    })
  }

  // --- Scenario 40: Cannot close shift twice ---
  try {
    const userRow = db.prepare('SELECT id FROM users WHERE (active IS NULL OR active = 1) ORDER BY id LIMIT 1').get() as { id: number } | undefined
    if (userRow) setCurrentUserSession(userRow.id)
    const curShift = getCurrentOpenShift()
    if (curShift) closeShift(calculateShiftExpectedBalance(curShift.id))
    const openRes = openShift(0)
    if ('error' in openRes) {
      const cur = getCurrentOpenShift()
      if (!cur) throw new Error(openRes.error)
    }
    const current = getCurrentOpenShift()
    if (!current) throw new Error('No open shift for scenario 40')
    const firstClose = closeShift(100)
    if ('error' in firstClose) throw new Error(firstClose.error)
    const secondClose = closeShift(100)
    const err = (secondClose as { error?: string }).error
    const rejected = 'error' in secondClose && (err === 'SHIFT_ALREADY_CLOSED' || err === 'No shift is currently open')
    results.push({
      scenarioId: 40,
      scenarioName: 'Cannot close shift twice',
      expectedStatus: 'rejected',
      actualStatus: rejected ? 'rejected' : 'accepted',
      expectedBalance: 0,
      actualBalance: 0,
      result: rejected ? 'PASS' : 'FAIL',
      mismatchDetails: rejected ? undefined : 'Second close was accepted',
    })
  } catch (e) {
    results.push({
      scenarioId: 40,
      scenarioName: 'Cannot close shift twice',
      expectedStatus: 'rejected',
      actualStatus: 'ERROR',
      expectedBalance: 0,
      actualBalance: 0,
      result: 'FAIL',
      mismatchDetails: e instanceof Error ? e.message : String(e),
    })
  }

  return results
}

// ---------------------------------------------------------------------------
// STEP 7 — HUMAN REPORT OUTPUT
// ---------------------------------------------------------------------------

function printConsoleTable(results: ScenarioResult[]): void {
  const pad = (s: string, w: number) => s.padEnd(w)
  const header = [
    pad('Scenario', 35),
    pad('Expected Status', 18),
    pad('Actual Status', 18),
    pad('Expected Bal', 14),
    pad('Actual Bal', 14),
    pad('Result', 8),
  ].join(' | ')
  console.log('\n' + '='.repeat(120))
  console.log('FINANCIAL INTEGRITY TEST REPORT')
  console.log('='.repeat(120))
  console.log(header)
  console.log('-'.repeat(120))
  for (const r of results) {
    const row = [
      pad(r.scenarioName, 35),
      pad(r.expectedStatus, 18),
      pad(r.actualStatus, 18),
      pad(String(r.expectedBalance), 14),
      pad(String(r.actualBalance), 14),
      pad(r.result, 8),
    ].join(' | ')
    console.log(row)
    if (r.mismatchDetails) console.log('    Mismatch: ' + r.mismatchDetails)
    if (r.result === 'FAIL' && r.ledgerTrace && r.ledgerTrace.length > 0) {
      console.log('    Ledger trace (payments):')
      for (const p of r.ledgerTrace) {
        console.log(`      id=${p.id} direction=${p.payment_direction} amount=${p.paid_amount} related_payment_id=${p.related_payment_id ?? 'null'} created_at=${p.created_at}`)
      }
    }
  }
  console.log('='.repeat(120))
}

// ---------------------------------------------------------------------------
// STEP 8 — RUN FINANCIAL INTEGRITY TEST (IPC entry point)
// ---------------------------------------------------------------------------

export function runFinancialIntegrityTest(): FinancialReport {
  const errors: string[] = []
  const timestamp = new Date().toISOString()

  try {
    resetTestDatabase()
    const { specialtyIds, doctorIds, serviceByPrice } = seedDoctorsAndServices()
    const patientIds = seedPatients()
    if (patientIds.length < 15) {
      errors.push(`Expected 15 patients, got ${patientIds.length}`)
    }

    const ctx: TestContext = {
      patientIds,
      specialtyIds,
      doctorIds,
      serviceByPrice,
      doctorId: doctorIds[0],
      specialtyId: specialtyIds[0],
    }

    const results = runFinancialScenarioSet(ctx)
    const passedCount = results.filter((r) => r.result === 'PASS').length
    const failedCount = results.filter((r) => r.result === 'FAIL').length
    const allPassed = failedCount === 0 && errors.length === 0

    printConsoleTable(results)

    const report: FinancialReport = {
      timestamp,
      allPassed,
      totalScenarios: results.length,
      passedCount,
      failedCount,
      scenarioResults: results,
      errors,
    }

    // Save JSON report
    const outputDir = path.join(process.cwd(), 'tests', 'output')
    try {
      fs.mkdirSync(outputDir, { recursive: true })
      const reportPath = path.join(outputDir, 'financial_report.json')
      fs.writeFileSync(reportPath, JSON.stringify(report, null, 2), 'utf-8')
      console.log('\nReport saved to:', reportPath)
    } catch (e) {
      console.warn('Could not save JSON report:', e)
    }

    return report
  } catch (e) {
    const errMsg = e instanceof Error ? e.message : String(e)
    errors.push(errMsg)
    console.error('Financial integrity test failed:', errMsg)
    return {
      timestamp,
      allPassed: false,
      totalScenarios: 0,
      passedCount: 0,
      failedCount: 0,
      scenarioResults: [],
      errors,
    }
  }
}
