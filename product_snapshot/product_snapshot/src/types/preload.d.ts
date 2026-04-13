interface Patient {
  id?: number
  mobile: string
  full_name: string
  gender: string
  dob: string
  address?: string
  notes?: string
  registered_at?: string
  created_at?: string
}

interface User {
  id?: number
  full_name: string
  username: string
  password_hash: string
  role: string
  active?: number
  created_at: string
}

interface PatientInsert {
  mobile: string
  full_name: string
  gender: string
  dob: string
  address?: string
  notes?: string
}

interface CreateAppointmentPayload {
  patient_id: number
  specialty_id: number
  doctor_id: number
  service_ids: number[]
  appointment_date: string
  discount?: number
  notes?: string
  payment_method?: 'Cash' | 'InstaPay' | 'Smart Wallet'
  payment_amount?: number
  payment_mobile?: string
  payment_reference?: string
}

interface InvoiceLineItemInput {
  service_id: number
  doctor_id: number
  quantity?: number
  unit_price?: number
}

interface CreateAppointmentWithInvoiceAndPaymentPayload {
  patient_id: number
  specialty_id: number
  doctor_id: number
  service_ids: number[]
  appointment_date: string
  discount?: number
  notes?: string
  payment_amount?: number
  payment_method: 'Cash' | 'InstaPay' | 'Smart Wallet' | 'Card'
  payment_mobile?: string
  payment_reference?: string
  line_items?: InvoiceLineItemInput[]
}

type ReportType =
  | 'daily_cash'
  | 'doctor_payout'
  | 'cash_safe_summary'
  | 'cash_safe_by_shift'
  | 'shift_closure_summary'
  | 'cash_discrepancy_history'
  | 'service_profitability'
  | 'specialty_performance'
  | 'new_vs_returning'
  | 'patient_ltv'
  | 'patient_finance_metrics'
  | 'cancellation_analytics'
  | 'doctor_revenue'
  | 'service_revenue'
  | 'doctor_settlement_history'
  | 'doctor_commission_outstanding'
  | 'commission_adjustments_ledger'
  | 'lead_source'
  | 'wallet_balances'

interface ReportFilters {
  date?: string
  fromDate?: string
  toDate?: string
}

interface AdminAppointmentRow {
  id: number
  patient_id: number
  patient_name: string
  patient_mobile: string
  specialty_id: number
  specialty_name: string
  doctor_id: number
  doctor_name: string
  appointment_date: string
  status: string
  notes: string | null
  invoice_id: number | null
  final_total: number
  total_paid: number
  is_paid: number
  payment_methods: string
}

interface InvoiceDetailPayload {
  invoice: { invoice_id: number; appointment_id: number; patient_id?: number; total: number; discount: number; final_total: number; remaining_balance?: number; payment_status?: string; paid_balance?: number; created_at: string }
  payments: { id: number; amount: number; payment_method: string; payment_direction?: string; payment_category?: string; payment_mobile: string | null; reference_number: string | null; created_at: string }[]
  totals: { total_in: number; total_out: number; net_paid: number; remaining_balance: number }
}

interface InvoiceListRow {
  invoice_id: number
  appointment_id: number
  patient_id: number
  patient_name: string
  patient_mobile: string
  total: number
  discount: number
  final_total: number
  remaining_balance: number
  payment_status: string
  appointment_date: string
  appointment_status: string
  doctor_name: string
  specialty_name: string
}

interface PreloadAPI {
  getDoctorSettlementHistoryReport(fromDate: string, toDate: string): unknown
  getDoctorOutstandingCommissionReport(fromDate: string, toDate: string): unknown
  getCommissionAdjustmentsReport(fromDate: string, toDate: string): unknown
  getPatientFinanceMetricsReport(fromDate: string, toDate: string): unknown
  getCancellationAnalyticsReport(fromDate: string, toDate: string): unknown
  generateDoctorSettlement(arg0: { doctorId: number; periodStart: string; periodEnd: string }): unknown
  finalizeDoctorSettlement(id: number): unknown
  payDoctorSettlement(id: number, arg1: string): unknown
  getSpecialties: () => Promise<{ id: number; name: string }[]>
  getDoctorsBySpecialty: (specialtyId: number) => Promise<{ id: number; name: string; specialty_id: number }[]>
  getServicesByDoctor: (doctorId: number) => Promise<{ id: number; name: string; price: number; specialty_id: number; doctor_id: number }[]>
  getAllSpecialties: () => Promise<{ id: number; name: string; active: number }[]>
  createSpecialty: (name: string) => Promise<{ success: true; id: number } | { error: string }>
  updateSpecialty: (id: number, name: string) => Promise<{ success: true } | { error: string }>
  setSpecialtyActive: (id: number, active: boolean) => Promise<{ success: true } | { error: string }>
  deleteSpecialty: (id: number) => Promise<{ success: true } | { error: string }>
  getAllDoctors: () => Promise<{ id: number; name: string; specialty_id: number; specialty_name: string; active: number }[]>
  getAllDoctorsBySpecialty: (specialtyId: number) => Promise<{ id: number; name: string; specialty_id: number }[]>
  createDoctor: (name: string, specialtyId: number) => Promise<{ success: true; id: number } | { error: string }>
  updateDoctor: (id: number, name: string, specialtyId: number, options?: { profit_share_pct?: number; follow_up_window?: number; commission_type?: string; commission_value?: number }) => Promise<{ success: true } | { error: string }>
  setDoctorActive: (id: number, active: boolean) => Promise<{ success: true } | { error: string }>
  deleteDoctor: (id: number) => Promise<{ success: true } | { error: string }>
  getAllServices: () => Promise<{ id: number; name: string; price: number; specialty_id: number; doctor_id: number; specialty_name: string; doctor_name: string; active: number }[]>
  createService: (name: string, price: number, specialtyId: number, doctorId: number) => Promise<{ success: true; id: number } | { error: string }>
  updateService: (id: number, name: string, price: number, specialtyId: number, doctorId: number) => Promise<{ success: true } | { error: string }>
  setServiceActive: (id: number, active: boolean) => Promise<{ success: true } | { error: string }>
  deleteService: (id: number) => Promise<{ success: true } | { error: string }>
  getAllAppointments: (filters?: { fromDate?: string; toDate?: string; status?: string }) => Promise<AdminAppointmentRow[]>
  getAppointmentServices: (appointmentId: number) => Promise<{ service_id: number; service_name: string; price: number }[]>
  getInvoiceByAppointmentId: (appointmentId: number) => Promise<InvoiceDetailPayload | null>
  getAllInvoices: (filters?: { payment_status?: string; appointment_status?: string; fromDate?: string; toDate?: string; doctorId?: number }) => Promise<InvoiceListRow[]>
  getInvoiceById: (invoiceId: number) => Promise<InvoiceDetailPayload | null>
  getFinancialHealthSnapshot: (fromDate: string, toDate: string) => Promise<{ total_incoming: number; total_refunded: number; net_revenue: number; outstanding_balance: number; cancelled_value: number }>
  getInvoicesByPatientId: (patientId: number) => Promise<InvoiceListRow[]>
  updateAppointment: (appointmentId: number, payload: { appointment_date?: string; specialty_id?: number; doctor_id?: number; service_ids?: number[]; discount?: number; notes?: string }) => Promise<{ success: true } | { error: string }>
  cancelAppointment: (appointmentId: number) => Promise<{ success: true; appointment_id: number; patient_name: string; appointment_date: string; status: string; outstanding_balance: number; invoice_id: number | null } | { error: string }>
  refundInvoicePayment: (payload: { invoiceId: number; amount: number; method: 'Cash' | 'InstaPay' | 'Smart Wallet' | 'Card'; wallet_mobile?: string; reference?: string }) => Promise<{ success: true; id: number } | { error: string }>
  addPaymentToInvoice: (payload: { invoiceId: number; amount: number; method: 'Cash' | 'InstaPay' | 'Smart Wallet' | 'Card'; wallet_mobile?: string; reference?: string }) => Promise<{ success: true; id: number } | { error: string }>
  addPaymentToPatientBalance: (payload: { patientId: number; amount: number; method: 'Cash' | 'InstaPay' | 'Smart Wallet' | 'Card'; wallet_mobile?: string; reference?: string }) => Promise<{ success: true; allocated: { invoice_id: number; amount: number }[]; total_allocated: number } | { error: string }>
  addPatient: (data: PatientInsert) => Promise<{ success?: true; id?: number; error?: string; field?: string; existingPatient?: Patient }>
  findPatientByMobileOrName: (query: string) => Promise<{ id: number; mobile: string; full_name: string; gender: string; dob: string; address: string | null; notes: string | null }[]>
  createAppointment: (payload: CreateAppointmentPayload) => Promise<{ success: true; appointmentId: number; invoiceId: number } | { error: string }>
  createAppointmentWithInvoiceAndPayment: (payload: CreateAppointmentWithInvoiceAndPaymentPayload) => Promise<{ success: true; appointmentId: number; invoiceId: number } | { error: string }>
  getDailyCashReport: (date: string) => Promise<{ totalCash: number; totalInstaPay: number; totalSmartWallet: number; total_in: number; total_out: number; net: number; byInvoice: { invoice_id: number; method: string; amount: number; payment_mobile: string | null; reference_number: string | null; payment_direction: string; payment_category: string; appointment_status?: string }[] }>
  getDoctorPayoutReport: (fromDate: string, toDate: string, filters?: ReportFilters) => Promise<{ id: number; name: string; total: number }[]>
  getCashSafeSummaryReport: (fromDate: string, toDate: string) => Promise<{ date: string; total_cash: number; total_instapay: number; total_smart_wallet: number; total: number }[]>
  getServiceProfitabilityReport: (fromDate: string, toDate: string, filters?: ReportFilters) => Promise<{ id: number; name: string; price: number; appointment_count: number; total_revenue: number }[]>
  getSpecialtyPerformanceReport: (fromDate: string, toDate: string, filters?: ReportFilters) => Promise<{ id: number; name: string; appointment_count: number; total_revenue: number }[]>
  getNewVsReturningReport: (fromDate: string, toDate: string) => Promise<{ patient_id: number; full_name: string; visit_count: number; type: string }[]>
  getPatientLTVReport: (fromDate: string, toDate: string) => Promise<{ patient_id: number; full_name: string; visit_count: number; total_paid: number }[]>
  getLeadSourceReport: (fromDate: string, toDate: string) => Promise<{ lead_source: string; patient_count: number; appointment_count: number; total_revenue: number }[]>
  getDoctorRevenueReport: (fromDate: string, toDate: string) => Promise<{ doctor_id: number; doctor_name: string; line_count: number; total_revenue: number; total_commission: number }[]>
  getServiceRevenueReport: (fromDate: string, toDate: string) => Promise<{ service_name: string; line_count: number; total_revenue: number }[]>
  getServicesMaster: () => Promise<{ id: number; name: string; default_price: number; default_doctor_commission_percent: number; is_active: number }[]>
  exportReportToCSV: (type: ReportType, filters: ReportFilters) => Promise<{ success: true; csv: string } | { error: string }>
  getCurrentOpenShift: () => Promise<{ id: number; opened_at: string; opening_cash: number; status: string } | null>
  openShift: (openingCash: number) => Promise<{ success: true; shiftId: number } | { error: string }>
  closeShift: (closingCounted: number, options?: { discrepancy_note?: string }) => Promise<{ success: true; shift: { id: number; closing_cash_counted: number; closing_cash_expected: number; difference_amount: number }; closureId?: number } | { error: string }>
  calculateShiftExpectedBalance: (shiftId: number) => Promise<number>
  calculateShiftClosure: (shiftId: number) => Promise<{ expected_cash: number; payment_method_breakdown: unknown[]; refund_totals: unknown[]; petty_cash_totals: { in: number; out: number; net: number }; wallet_totals: { instapay: number; smart_wallet: number } } | null>
  addPettyCashTransaction: (payload: { shiftId: number; amount: number; description: string; direction: 'in' | 'out'; admin_override?: boolean }) => Promise<{ success: true; id: number } | { error: string }>
  getShiftLiveSummary: (shiftId: number) => Promise<{ opening_balance: number; expected_cash: number; payment_breakdown: { method: string; total_in: number; total_out: number; net: number }[]; refund_totals: { method: string; total: number }[]; petty_cash_totals: { in: number; out: number; net: number }; wallet_cash_impact: { instapay: number; smart_wallet: number }; movement_timeline: { timestamp: string; type: 'payment' | 'refund' | 'petty'; amount: number; reference_id: number; user_id: number | null }[] } | null>
  getCashSafeSummaryReportByShift: (fromDate: string, toDate: string) => Promise<{ shift_id: number; opened_at: string; closed_at: string | null; opening_cash: number; total_cash_in: number; total_cash_out: number; cash_net: number }[]>
  getShiftClosureSummaryReport: (fromDate: string, toDate: string) => Promise<unknown[]>
  getCashDiscrepancyHistoryReport: (fromDate: string, toDate: string) => Promise<unknown[]>
  getShiftClosureForReceipt: (closureId: number) => Promise<{ shift_id: number; opened_at: string; opening_cash: number; opened_by_name: string | null; closed_at: string; expected_cash: number; counted_cash: number; discrepancy_amount: number; discrepancy_note: string | null; closed_by_name: string | null; closure_snapshot_json: string | null } | null>
  getShiftsForAccounting: (fromDate: string, toDate: string) => Promise<{ id: number; opened_at: string; closed_at: string | null; opening_cash: number; closing_cash_expected: number | null; closing_cash_counted: number | null; difference_amount: number | null; status: string; opened_by_username: string | null }[] | { error: string }>
  getPettyCashForAccounting: (fromDate: string, toDate: string) => Promise<{ id: number; shift_id: number; amount: number; description: string | null; direction: string; created_at: string }[] | { error: string }>
  getAdminDashboardNumbers: () => Promise<{ revenue_today: number; revenue_mtd: number; outstanding_balance: number; pending_doctor_commissions: number; active_shifts: number; appointment_completion_pct: number }>
  getAuditLog: (params?: { limit?: number; offset?: number; action?: string; fromDate?: string; toDate?: string }) => Promise<unknown[] | { error: string }>
  onShiftEvent: (event: 'shift_opened' | 'shift_updated' | 'shift_closed', callback: (payload: { shiftId: number; shift?: unknown; closureId?: number }) => void) => () => void
  onAdminAlertCashMismatch: (callback: (payload: { shiftId: number; discrepancy_amount: number; closureId?: number }) => void) => () => void
  getPatientLedger: (patientId: number) => Promise<{ date: string; type: string; invoice_id: number; description: string; amount: number; running_balance: number; payment_status?: string }[]>
  getPatientBalance: (patientId: number) => Promise<number>
  getPatients: () => Promise<unknown[] | { error: string }>
  getSystemConfiguration: () => Promise<{
    id: number
    clinic_name: string | null
    clinic_address: string | null
    clinic_phone: string | null
    receipt_header_text: string | null
    receipt_footer_text: string | null
    currency_symbol: string | null
    default_shift_opening_balance: number | null
    default_payment_method: string | null
    first_run_setup_completed?: number | null
    created_at?: string
    updated_at?: string
  } | null>
  updateSystemConfiguration: (
    payload: Partial<{
      clinic_name: string | null
      clinic_address: string | null
      clinic_phone: string | null
      receipt_header_text: string | null
      receipt_footer_text: string | null
      currency_symbol: string | null
      default_shift_opening_balance: number | null
      default_payment_method: string | null
      first_run_setup_completed?: number | null
    }>
  ) => Promise<{ success: true } | { error: string }>
  onboardingGetWizardState: () => Promise<{ showWizard: boolean }>
  getSystemPrinterSettings: () => Promise<{
    id: number
    paper_width: string | null
    font_scale: number | null
    print_preview_enabled: number
    created_at?: string
    updated_at?: string
  } | null>
  updateSystemPrinterSettings: (
    payload: Partial<{
      paper_width: string | null
      font_scale: number | null
      print_preview_enabled: number
    }>
  ) => Promise<{ success: true } | { error: string }>
  setAppointmentStatus: (appointmentId: number, status: 'pending' | 'completed') => Promise<{ success: true; status: 'pending' | 'completed' } | { error: string }>
  setAppointmentWorkflowStatus: (
    payload: { appointmentId: number; status: 'pending' | 'completed'; actorId?: number | null }
  ) => Promise<{ success: true; status: 'pending' | 'completed' } | { error: string }>
  sessionLogin: (userId: number) => Promise<{ success: true } | { error: string }>
  sessionLoginWithPin: (username: string, pin: string) => Promise<{ success: true; user: { id: number; username: string; role: string } } | { error: string }>
  devResetPin: (username: string, newPin: string) => Promise<{ success: true; userId: number; username: string } | { success: false; error: string }>
  sessionLogout: () => Promise<{ success: true } | { error: string }>
  sessionGetCurrent: () => Promise<{ id: number; role: string; must_change_pin: number } | null>
  sessionCompleteMandatoryPinChange: (newPin: string) => Promise<{ success: true } | { error: string }>
  getLatestCrashLog: () => Promise<{ path: string; content: string | null; exists: true } | { path: string | null; content: null; exists: false }>
  appCheckReady: () => Promise<{ success: true; data: { ready: boolean } }>
  /** Optional: notifies main that renderer is ready (triggers db-ready signal in dev). */
  rendererReady?: () => void
  onAppDbReady: (callback: () => void) => () => void
  crashLoggerReport: (payload: { message?: string; stack?: string; reason?: string }) => Promise<void>
  backupNow: () => Promise<{ success?: true; error?: string; path?: string }>
  backupGetMetadata: () => Promise<{ success: true; directory: string; backups: { file: string; fullPath: string; mtimeMs: number }[] } | { success: false; error: string }>
  backupSelectFile: () => Promise<{ canceled: true } | { canceled: false; path: string }>
  backupValidate: (backupPath: string) => Promise<{ valid: true } | { valid: false; error: string }>
  backupRestore: (backupPath: string) => Promise<{ success: true; willRestart: true } | { success: false; error: string }>
  getUsers: () => Promise<User[] | { error: string }>
  addUser: (data: { full_name: string; username: string; role: string; pin?: string; password?: string }) => Promise<{ success?: true; error?: string }>
  updateUser: (id: number, payload: { full_name?: string; username?: string; role?: string }) => Promise<{ success?: true; error?: string }>
  setUserActive: (id: number, active: boolean) => Promise<{ success?: true; error?: string }>
  setUserPin: (id: number, pin: string) => Promise<{ success?: true; error?: string }>
  addAppointment: (payload: unknown) => Promise<{ error: string }>
  createPayment: (payload: { invoice_id: number; method: 'Cash' | 'InstaPay' | 'Smart Wallet' | string; amount: number; payment_category?: string; mobile_number?: string; reference_number?: string }) => Promise<{ success: true; id: number } | { error: string }>
  checkFollowUpEligibility: (patientId: number, doctorId: number, serviceType: string) => Promise<{ eligible: boolean; reason?: string }>
  runFinancialIntegrityTest: () => Promise<{ success: boolean; allPassed: boolean; passedCount: number; failedCount: number; totalScenarios: number; scenarioResults: unknown[]; errors: string[] } | { success: false; error: string }>
  getLeadSources: () => Promise<{ id: number; name: string; active: number; created_at: string | null }[]>
  createLeadSource: (name: string) => Promise<{ success: true; id: number } | { error: string }>
  updateLeadSource: (id: number, name: string) => Promise<{ success: true } | { error: string }>
  deactivateLeadSource: (id: number) => Promise<{ success: true } | { error: string }>
  getPaymentMethods: () => Promise<{ id: number; name: string; type: string; active: number; receiving_number: string | null; created_at: string | null }[]>
  getActivePaymentMethods: () => Promise<{ id: number; name: string; type: string; active: number; receiving_number: string | null; created_at: string | null }[]>
  createPaymentMethod: (payload: { name: string; type: string; receiving_number?: string }) => Promise<{ success: true; id: number } | { error: string }>
  updatePaymentMethod: (id: number, payload: { name?: string; type?: string; receiving_number?: string }) => Promise<{ success: true } | { error: string }>
  setPaymentMethodActive: (id: number, active: boolean) => Promise<{ success: true } | { error: string }>
  wallet: {
    getTransactions: (patientId: number) => Promise<{ success: true; data: unknown[] } | { success: false; error: string }>
    getBalance: (patientId: number) => Promise<{ success: true; data: number } | { success: false; error: string }>
    credit: (payload: { patientId: number; amount: number; type: string; note?: string }) => Promise<{ success: true; data: { txId: number; balance: number } } | { success: false; error: string }>
    debit: (payload: { patientId: number; amount: number; type?: string; note?: string; invoiceId: number }) => Promise<{ success: true; data: { txId: number; paymentId: number; balance: number } } | { success: false; error: string }>
    convertOverpayment: (payload: { invoiceId: number; patientId: number }) => Promise<{ success: true; data: { balance: number } } | { success: false; error: string }>
  }
  getKpiSummary: (params?: { fromDate?: string; toDate?: string }) => Promise<{ revenue_today: number; outstanding_receivables: number; top3_doctors: { doctor_name: string; total_revenue: number }[]; wallet_total_credits: number }>
}

declare global {
  interface Window {
    api: PreloadAPI
  }
}

export {}
