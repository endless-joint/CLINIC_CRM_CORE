import { useState, useCallback, useEffect } from 'react'
import * as XLSX from 'xlsx'
import toast from 'react-hot-toast'
import { SearchInput, filterBySearch } from './SearchInput'
import { useLocale } from '../locale/LocaleContext'
import AuditLogViewer from './AuditLogViewer'
import AdminPayments from './AdminPayments'
import AdminInvoices from './AdminInvoices'
import { FEATURE_WALLET } from '@config/app.config'
export type AdminTab = 'specialties' | 'doctors' | 'services' | 'users' | 'reports' | 'settlements' | 'payments' | 'invoices' | 'system' | 'audit' | 'configuration' | 'accounting'

type ReportKind =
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
  | 'lead_source'
  | 'doctor_revenue'
  | 'service_revenue'
  | 'doctor_settlement_history'
  | 'doctor_commission_outstanding'
  | 'commission_adjustments_ledger'

const reportLabelMessages: Record<ReportKind, { en: string; ar: string }> = {
  daily_cash: { en: 'Daily Cash Report', ar: 'تقرير النقد اليومي' },
  doctor_payout: { en: 'Doctor Payout', ar: 'صرفيات الأطباء' },
  cash_safe_summary: { en: 'Cash Safe Summary', ar: 'ملخص خزنة النقد' },
  cash_safe_by_shift: { en: 'Safe Report by Shift', ar: 'تقرير الخزنة حسب الشيفت' },
  shift_closure_summary: { en: 'Shift Closure Summary', ar: 'ملخص إغلاق الشيفت' },
  cash_discrepancy_history: { en: 'Cash Discrepancy History', ar: 'سجل فروقات النقد' },
  service_profitability: { en: 'Service Profitability', ar: 'ربحية الخدمات' },
  specialty_performance: { en: 'Specialty Performance', ar: 'أداء التخصصات' },
  new_vs_returning: { en: 'New vs Returning Patients', ar: 'مرضى جدد مقابل عائدون' },
  patient_ltv: { en: 'Patient LTV', ar: 'قيمة المريض مدى الحياة' },
  patient_finance_metrics: { en: 'Patient Finance Metrics', ar: 'مؤشرات مالية للمرضى' },
  cancellation_analytics: { en: 'Cancellation Analytics', ar: 'تحليلات الإلغاء' },
  lead_source: { en: 'Lead Source Tracking', ar: 'تتبع مصدر العميل' },
  doctor_revenue: { en: 'Doctor Revenue Report', ar: 'تقرير إيرادات الأطباء' },
  service_revenue: { en: 'Service Revenue Report', ar: 'تقرير إيرادات الخدمات' },
  doctor_settlement_history: { en: 'Doctor Settlement History', ar: 'سجل تسويات الأطباء' },
  doctor_commission_outstanding: { en: 'Outstanding Commission Balance', ar: 'رصيد العمولات المستحق' },
  commission_adjustments_ledger: { en: 'Commission Adjustments Ledger', ar: 'دفتر تسويات العمولات' },
}

const today = () => new Date().toISOString().slice(0, 10)

export type ReportCategory = 'Operations' | 'Accounting' | 'Marketing'

const REPORTS_BY_CATEGORY: Record<ReportCategory, ReportKind[]> = {
  Operations: [
    'daily_cash',
    'doctor_payout',
    'cash_safe_summary',
    'cash_safe_by_shift',
    'shift_closure_summary',
    'cash_discrepancy_history',
    'service_profitability',
    'specialty_performance',
    'new_vs_returning',
    'doctor_revenue',
    'service_revenue',
  ],
  Accounting: [
    'patient_finance_metrics',
    'doctor_settlement_history',
    'doctor_commission_outstanding',
    'commission_adjustments_ledger',
  ],
  Marketing: ['patient_ltv', 'lead_source', 'cancellation_analytics'],
}

const REPORT_HINTS: Record<ReportKind, string> = {
  daily_cash: 'Payments by method for a single day. Totals: Cash, InstaPay, Smart Wallet.',
  doctor_payout: 'Revenue per doctor in date range (from appointments → invoices).',
  cash_safe_summary: 'Daily breakdown of Cash vs InstaPay vs Smart Wallet over date range.',
  cash_safe_by_shift: 'Cash drawer summary grouped by shift (cash-only drawer, digital wallets excluded).',
  shift_closure_summary: 'Closed shifts with expected/counted cash and discrepancy in date range.',
  cash_discrepancy_history: 'Alerts for cash mismatches at shift closure in date range.',
  service_profitability: 'Service usage and revenue in date range.',
  specialty_performance: 'Appointment count and revenue per specialty in date range.',
  new_vs_returning: 'Patients in range: first visit in range = New, else Returning.',
  patient_ltv: 'Total paid per patient in date range (visit count + total paid).',
  patient_finance_metrics: 'Outstanding per patient, credit balances, LTV, New vs Returning ratio.',
  cancellation_analytics: 'Cancelled appointment count, cancelled revenue value, refund percentage.',
  lead_source: 'Patients and revenue grouped by lead source (requires lead_source on patients).',
  doctor_revenue: 'Revenue and commission per doctor from invoice line items in date range.',
  service_revenue: 'Revenue per service name from invoice line items in date range.',
  doctor_settlement_history: 'Doctor commission settlements (draft/finalized/paid) over date range.',
  doctor_commission_outstanding: 'Per-doctor earned vs settled commissions and current outstanding balance.',
  commission_adjustments_ledger: 'Negative/positive commission adjustments created after refunds, by doctor and invoice.',
}

const reportHintMessages: Record<ReportKind, { en: string; ar: string }> = {
  daily_cash: {
    en: REPORT_HINTS.daily_cash,
    ar: 'مدفوعات حسب الطريقة ليوم واحد. الإجماليات: نقد، إنستاباي، محفظة ذكية.',
  },
  doctor_payout: {
    en: REPORT_HINTS.doctor_payout,
    ar: 'الإيراد لكل طبيب في الفترة (من المواعيد → الفواتير).',
  },
  cash_safe_summary: {
    en: REPORT_HINTS.cash_safe_summary,
    ar: 'تفصيل يومي للنقد مقابل إنستاباي مقابل المحفظة الذكية على الفترة.',
  },
  cash_safe_by_shift: {
    en: REPORT_HINTS.cash_safe_by_shift,
    ar: 'ملخص درج النقد مجمّع حسب الشيفت (نقد فقط، المحافظ الرقمية مستبعدة).',
  },
  shift_closure_summary: {
    en: REPORT_HINTS.shift_closure_summary,
    ar: 'شيفتات مُغلقة مع النقد المتوقع/المعدود والفرق في الفترة.',
  },
  cash_discrepancy_history: {
    en: REPORT_HINTS.cash_discrepancy_history,
    ar: 'تنبيهات لفروقات النقد عند إغلاق الشيفت في الفترة.',
  },
  service_profitability: {
    en: REPORT_HINTS.service_profitability,
    ar: 'استخدام الخدمات والإيراد في الفترة.',
  },
  specialty_performance: {
    en: REPORT_HINTS.specialty_performance,
    ar: 'عدد المواعيد والإيراد لكل تخصص في الفترة.',
  },
  new_vs_returning: {
    en: REPORT_HINTS.new_vs_returning,
    ar: 'المرضى في الفترة: أول زيارة في الفترة = جديد، وإلا عائد.',
  },
  patient_ltv: {
    en: REPORT_HINTS.patient_ltv,
    ar: 'إجمالي المدفوع لكل مريض في الفترة (عدد الزيارات + الإجمالي).',
  },
  patient_finance_metrics: {
    en: REPORT_HINTS.patient_finance_metrics,
    ar: 'المستحق لكل مريض، أرصدة دائنة، LTV، نسبة جدد مقابل عائدين.',
  },
  cancellation_analytics: {
    en: REPORT_HINTS.cancellation_analytics,
    ar: 'عدد المواعيد الملغاة، قيمة الإلغاء، نسبة الاسترداد.',
  },
  lead_source: {
    en: REPORT_HINTS.lead_source,
    ar: 'المرضى والإيراد مجمّعون حسب مصدر العميل (يتطلب حقل مصدر في المرضى).',
  },
  doctor_revenue: {
    en: REPORT_HINTS.doctor_revenue,
    ar: 'الإيراد والعمولة لكل طبيب من بنود الفاتورة في الفترة.',
  },
  service_revenue: {
    en: REPORT_HINTS.service_revenue,
    ar: 'الإيراد لكل خدمة من بنود الفاتورة في الفترة.',
  },
  doctor_settlement_history: {
    en: REPORT_HINTS.doctor_settlement_history,
    ar: 'تسويات عمولة الأطباء (مسودة/نهائي/مدفوع) على الفترة.',
  },
  doctor_commission_outstanding: {
    en: REPORT_HINTS.doctor_commission_outstanding,
    ar: 'لكل طبيب: المكتسب مقابل المسوّى والرصيد المستحق الحالي.',
  },
  commission_adjustments_ledger: {
    en: REPORT_HINTS.commission_adjustments_ledger,
    ar: 'تسويات عمولة سالبة/موجبة بعد الاسترداد، حسب الطبيب والفاتورة.',
  },
}

const reportUiMessages = {
  kpiSummary: { en: 'KPI Summary', ar: 'ملخص المؤشرات' },
  revenueToday: { en: 'Revenue Today', ar: 'إيراد اليوم' },
  outstandingReceivables: { en: 'Outstanding Receivables', ar: 'ذمم مستحقة' },
  top3Doctors: { en: 'Top 3 Doctors (Revenue)', ar: 'أعلى 3 أطباء (إيراد)' },
  walletCredits: { en: 'Wallet Total Credits', ar: 'إجمالي أرصدة المحفظة' },
  financialHealth: { en: 'Financial Health Snapshot', ar: 'لمحة الصحة المالية' },
  totalIncoming: { en: 'Total incoming', ar: 'إجمالي الوارد' },
  totalRefunded: { en: 'Total refunded', ar: 'إجمالي المسترد' },
  netRevenue: { en: 'Net revenue', ar: 'صافي الإيراد' },
  outstandingBalance: { en: 'Outstanding balance', ar: 'الرصيد المستحق' },
  cancelledValue: { en: 'Cancelled value', ar: 'قيمة الملغى' },
  reportsHeading: { en: 'Reports', ar: 'التقارير' },
  category: { en: 'Category', ar: 'التصنيف' },
  report: { en: 'Report', ar: 'التقرير' },
  catOperations: { en: 'Operations', ar: 'العمليات' },
  catAccounting: { en: 'Accounting', ar: 'المحاسبة' },
  catMarketing: { en: 'Marketing', ar: 'التسويق' },
  quick: { en: 'Quick', ar: 'سريع' },
  today: { en: 'Today', ar: 'اليوم' },
  thisWeek: { en: 'This Week', ar: 'هذا الأسبوع' },
  thisMonth: { en: 'This Month', ar: 'هذا الشهر' },
  monthToDate: { en: 'Month to Date', ar: 'منذ بداية الشهر' },
  custom: { en: 'Custom', ar: 'مخصص' },
  date: { en: 'Date', ar: 'التاريخ' },
  from: { en: 'From', ar: 'من' },
  to: { en: 'To', ar: 'إلى' },
  runReport: { en: 'Run report', ar: 'تشغيل التقرير' },
  loading: { en: 'Loading…', ar: 'جاري التحميل…' },
  results: { en: 'Results', ar: 'النتائج' },
  exportXlsx: { en: 'Export XLSX', ar: 'تصدير XLSX' },
  selectReportHint: { en: 'Select a report and click Run report.', ar: 'اختر تقريراً ثم اضغط تشغيل التقرير.' },
  totalCash: { en: 'Total Cash', ar: 'إجمالي النقد' },
  totalInstaPay: { en: 'Total InstaPay', ar: 'إجمالي إنستاباي' },
  totalSmartWallet: { en: 'Total Smart Wallet', ar: 'إجمالي المحفظة الذكية' },
  totalIn: { en: 'Total in', ar: 'إجمالي وارد' },
  totalOut: { en: 'Total out', ar: 'إجمالي صادر' },
  net: { en: 'Net', ar: 'الصافي' },
  reportFailedToast: { en: 'Report failed', ar: 'فشل التقرير' },
  exportedToast: { en: 'Exported as XLSX', ar: 'تم التصدير كـ XLSX' },
  exportFailedToast: { en: 'Export failed', ar: 'فشل التصدير' },
} as const

/** SQL / API column keys → table header (AR default via t). */
const reportColumnMessages = {
  invoice_id: { en: 'Invoice ID', ar: 'رقم الفاتورة' },
  method: { en: 'Method', ar: 'الطريقة' },
  amount: { en: 'Amount', ar: 'المبلغ' },
  payment_mobile: { en: 'Payment mobile', ar: 'جوال الدفع' },
  reference_number: { en: 'Reference', ar: 'المرجع' },
  payment_direction: { en: 'Direction', ar: 'الاتجاه' },
  payment_category: { en: 'Category', ar: 'التصنيف' },
  appointment_status: { en: 'Appointment status', ar: 'حالة الموعد' },
  id: { en: 'ID', ar: 'المعرّف' },
  name: { en: 'Name', ar: 'الاسم' },
  total: { en: 'Total', ar: 'الإجمالي' },
  cancelled_count: { en: 'Cancelled count', ar: 'عدد الملغى' },
  cancelled_value: { en: 'Cancelled value', ar: 'قيمة الملغى' },
  date: { en: 'Date', ar: 'التاريخ' },
  total_cash: { en: 'Total cash', ar: 'إجمالي النقد' },
  total_instapay: { en: 'Total InstaPay', ar: 'إجمالي إنستاباي' },
  total_smart_wallet: { en: 'Total Smart Wallet', ar: 'إجمالي المحفظة' },
  total_in: { en: 'Total in', ar: 'إجمالي وارد' },
  total_out: { en: 'Total out', ar: 'إجمالي صادر' },
  net: { en: 'Net', ar: 'الصافي' },
  shift_id: { en: 'Shift ID', ar: 'رقم الشيفت' },
  opened_at: { en: 'Opened at', ar: 'وقت الفتح' },
  closed_at: { en: 'Closed at', ar: 'وقت الإغلاق' },
  opening_cash: { en: 'Opening cash', ar: 'النقد الافتتاحي' },
  total_cash_in: { en: 'Cash in', ar: 'نقد وارد' },
  total_cash_out: { en: 'Cash out', ar: 'نقد صادر' },
  cash_net: { en: 'Cash net', ar: 'صافي النقد' },
  closure_id: { en: 'Closure ID', ar: 'رقم الإغلاق' },
  expected_cash: { en: 'Expected cash', ar: 'النقد المتوقع' },
  counted_cash: { en: 'Counted cash', ar: 'النقد المعدود' },
  discrepancy_amount: { en: 'Discrepancy', ar: 'الفرق' },
  discrepancy_note: { en: 'Discrepancy note', ar: 'ملاحظة الفرق' },
  closed_by_user_id: { en: 'Closed by user', ar: 'أغلقه المستخدم' },
  price: { en: 'Price', ar: 'السعر' },
  appointment_count: { en: 'Appointments', ar: 'عدد المواعيد' },
  total_revenue: { en: 'Total revenue', ar: 'إجمالي الإيراد' },
  patient_id: { en: 'Patient ID', ar: 'رقم المريض' },
  full_name: { en: 'Full name', ar: 'الاسم الكامل' },
  visit_count: { en: 'Visits', ar: 'عدد الزيارات' },
  type: { en: 'Type', ar: 'النوع' },
  mobile: { en: 'Mobile', ar: 'الجوال' },
  outstanding: { en: 'Outstanding', ar: 'المستحق' },
  credit_balance: { en: 'Credit balance', ar: 'رصيد دائن' },
  total_paid_ltv: { en: 'Total paid (LTV)', ar: 'إجمالي المدفوع' },
  total_paid: { en: 'Total paid', ar: 'إجمالي المدفوع' },
  cancelled_appointment_count: { en: 'Cancelled appointments', ar: 'مواعيد ملغاة' },
  cancelled_revenue_value: { en: 'Cancelled revenue', ar: 'إيراد ملغى' },
  refund_total: { en: 'Refund total', ar: 'إجمالي الاسترداد' },
  total_paid_in_range: { en: 'Total paid in range', ar: 'المدفوع في الفترة' },
  refund_pct: { en: 'Refund %', ar: 'نسبة الاسترداد' },
  lead_source: { en: 'Lead source', ar: 'مصدر العميل' },
  patient_count: { en: 'Patients', ar: 'عدد المرضى' },
  doctor_id: { en: 'Doctor ID', ar: 'رقم الطبيب' },
  doctor_name: { en: 'Doctor', ar: 'الطبيب' },
  line_count: { en: 'Line items', ar: 'عدد البنود' },
  total_commission: { en: 'Total commission', ar: 'إجمالي العمولة' },
  service_name: { en: 'Service', ar: 'الخدمة' },
  settlement_id: { en: 'Settlement ID', ar: 'رقم التسوية' },
  period_start: { en: 'Period start', ar: 'بداية الفترة' },
  period_end: { en: 'Period end', ar: 'نهاية الفترة' },
  adjustment_amount: { en: 'Adjustment', ar: 'التسوية' },
  net_paid: { en: 'Net paid', ar: 'الصافي المدفوع' },
  status: { en: 'Status', ar: 'الحالة' },
  finalized_at: { en: 'Finalized at', ar: 'تاريخ الإقرار' },
  paid_at: { en: 'Paid at', ar: 'تاريخ الدفع' },
  created_at: { en: 'Created at', ar: 'تاريخ الإنشاء' },
  total_earned: { en: 'Total earned', ar: 'إجمالي المكتسب' },
  total_settled: { en: 'Total settled', ar: 'إجمالي المسوّى' },
  pending_adjustments: { en: 'Pending adjustments', ar: 'تسويات معلقة' },
  outstanding_commission: { en: 'Outstanding commission', ar: 'عمولة مستحقة' },
  line_item_id: { en: 'Line item ID', ar: 'رقم بند الفاتورة' },
  reason: { en: 'Reason', ar: 'السبب' },
  linked_settlement_id: { en: 'Linked settlement', ar: 'تسوية مرتبطة' },
  settlement_status: { en: 'Settlement status', ar: 'حالة التسوية' },
  acknowledged: { en: 'Acknowledged', ar: 'تم الاطلاع' },
} satisfies Record<string, { en: string; ar: string }>

/** Admin shell: tabs, KPI strip, CRUD tables, system/backup, settlements, configuration, accounting. */
const adminUiMessages = {
  tabSpecialties: { en: 'Specialties', ar: 'التخصصات' },
  tabDoctors: { en: 'Doctors', ar: 'الأطباء' },
  tabServices: { en: 'Services', ar: 'الخدمات' },
  tabUsers: { en: 'Users', ar: 'المستخدمون' },
  tabReports: { en: 'Reports', ar: 'التقارير' },
  tabSettlements: { en: 'Settlements', ar: 'التسويات' },
  tabPayments: { en: 'Payments', ar: 'المدفوعات' },
  tabInvoices: { en: 'Invoices', ar: 'الفواتير' },
  tabSystem: { en: 'System', ar: 'النظام' },
  tabAudit: { en: 'Audit Log', ar: 'سجل التدقيق' },
  tabConfiguration: { en: 'Configuration', ar: 'الإعدادات' },
  tabAccounting: { en: 'Accounting', ar: 'المحاسبة' },
  pageTitle: { en: 'Admin — System Control', ar: 'الإدارة — لوحة التحكم' },
  logOut: { en: 'Log out', ar: 'تسجيل الخروج' },
  loadingSummary: { en: 'Loading summary…', ar: 'جاري تحميل الملخص…' },
  kpiRevenueToday: { en: 'Revenue Today', ar: 'إيراد اليوم' },
  kpiRevenueMtd: { en: 'Revenue MTD', ar: 'إيراد الشهر' },
  kpiOutstandingBalance: { en: 'Outstanding Balance', ar: 'رصيد مستحق' },
  kpiPendingCommissions: { en: 'Pending Doctor Commissions', ar: 'عمولات معلقة' },
  kpiActiveShifts: { en: 'Active Shifts', ar: 'شيفتات نشطة' },
  kpiAppointmentCompletion: { en: 'Appointment Completion %', ar: 'نسبة إتمام المواعيد' },
  colId: { en: 'ID', ar: 'المعرّف' },
  colName: { en: 'Name', ar: 'الاسم' },
  colActive: { en: 'Active', ar: 'نشط' },
  colActions: { en: 'Actions', ar: 'إجراءات' },
  colSpecialty: { en: 'Specialty', ar: 'التخصص' },
  colDoctor: { en: 'Doctor', ar: 'الطبيب' },
  colPrice: { en: 'Price', ar: 'السعر' },
  colFullName: { en: 'Full name', ar: 'الاسم الكامل' },
  colUsername: { en: 'Username', ar: 'اسم المستخدم' },
  colRole: { en: 'Role', ar: 'الدور' },
  colCommission: { en: 'Commission', ar: 'العمولة' },
  colAdjustment: { en: 'Adjustment', ar: 'التسوية' },
  colNetPaid: { en: 'Net paid', ar: 'الصافي المدفوع' },
  colStatus: { en: 'Status', ar: 'الحالة' },
  colPeriod: { en: 'Period', ar: 'الفترة' },
  yes: { en: 'Yes', ar: 'نعم' },
  no: { en: 'No', ar: 'لا' },
  edit: { en: 'Edit', ar: 'تعديل' },
  delete: { en: 'Delete', ar: 'حذف' },
  remove: { en: 'Remove', ar: 'إزالة' },
  disable: { en: 'Disable', ar: 'تعطيل' },
  enable: { en: 'Enable', ar: 'تفعيل' },
  cancel: { en: 'Cancel', ar: 'إلغاء' },
  save: { en: 'Save', ar: 'حفظ' },
  close: { en: 'Close', ar: 'إغلاق' },
  apply: { en: 'Apply', ar: 'تطبيق' },
  activate: { en: 'Activate', ar: 'تنشيط' },
  deactivate: { en: 'Deactivate', ar: 'إلغاء التنشيط' },
  all: { en: 'All', ar: 'الكل' },
  select: { en: 'Select', ar: 'اختر' },
  sectionSpecialties: { en: 'Specialties', ar: 'التخصصات' },
  addSpecialty: { en: 'Add specialty', ar: 'إضافة تخصص' },
  addSpecialtyTitle: { en: 'Add specialty', ar: 'إضافة تخصص' },
  editSpecialtyTitle: { en: 'Edit specialty', ar: 'تعديل التخصص' },
  sectionDoctors: { en: 'Doctors', ar: 'الأطباء' },
  doctorSearchPlaceholder: { en: 'Search by name or specialty', ar: 'بحث بالاسم أو التخصص' },
  filterBySpecialty: { en: 'Filter by specialty:', ar: 'تصفية حسب التخصص:' },
  addDoctor: { en: 'Add doctor', ar: 'إضافة طبيب' },
  addDoctorTitle: { en: 'Add doctor', ar: 'إضافة طبيب' },
  editDoctorTitle: { en: 'Edit doctor', ar: 'تعديل الطبيب' },
  commissionType: { en: 'Commission type', ar: 'نوع العمولة' },
  commissionPct: { en: 'Percentage', ar: 'نسبة مئوية' },
  commissionFixed: { en: 'Fixed (per unit)', ar: 'ثابت (لكل وحدة)' },
  commissionValuePct: { en: 'Commission value (0–100)', ar: 'قيمة العمولة (0–100)' },
  commissionValueFixed: { en: 'Commission value (≥ 0 EGP per unit)', ar: 'قيمة العمولة (≥ 0 ج.م لكل وحدة)' },
  sectionServices: { en: 'Services', ar: 'الخدمات' },
  filterByDoctor: { en: 'Filter by doctor:', ar: 'تصفية حسب الطبيب:' },
  addService: { en: 'Add service', ar: 'إضافة خدمة' },
  addServiceTitle: { en: 'Add service', ar: 'إضافة خدمة' },
  editServiceTitle: { en: 'Edit service', ar: 'تعديل الخدمة' },
  priceEgp: { en: 'Price (EGP)', ar: 'السعر (ج.م)' },
  sectionUsers: { en: 'Users Management', ar: 'إدارة المستخدمين' },
  createUser: { en: 'Create user', ar: 'إنشاء مستخدم' },
  createUserTitle: { en: 'Create user', ar: 'إنشاء مستخدم' },
  editUserTitle: { en: 'Edit user', ar: 'تعديل المستخدم' },
  editRole: { en: 'Edit role', ar: 'تعديل الدور' },
  setPin: { en: 'Set PIN', ar: 'تعيين الرقم السري' },
  setPinTitle: { en: 'Set PIN', ar: 'تعيين الرقم السري' },
  setPinHint: { en: 'PIN is used for login. Minimum 4 characters.', ar: 'الرقم السري يُستخدم لتسجيل الدخول. 4 أحرف على الأقل.' },
  passwordOptional: { en: 'Password (optional)', ar: 'كلمة المرور (اختياري)' },
  role: { en: 'Role', ar: 'الدور' },
  roleAdmin: { en: 'Admin', ar: 'مدير' },
  roleReception: { en: 'Reception', ar: 'استقبال' },
  pinForLogin: { en: 'PIN (min 4 digits, for login)', ar: 'الرقم السري (4 أرقام على الأقل، لتسجيل الدخول)' },
  pinPlaceholder: { en: 'Required for login', ar: 'مطلوب لتسجيل الدخول' },
  newPin: { en: 'New PIN', ar: 'رقم سري جديد' },
  confirmPin: { en: 'Confirm PIN', ar: 'تأكيد الرقم السري' },
  create: { en: 'Create', ar: 'إنشاء' },
  settlementDashboard: { en: 'Settlement dashboard', ar: 'لوحة التسويات' },
  settlementSearchPlaceholder: { en: 'Search by doctor name', ar: 'بحث باسم الطبيب' },
  periodStart: { en: 'Period start', ar: 'بداية الفترة' },
  periodEnd: { en: 'Period end', ar: 'نهاية الفترة' },
  generateSettlement: { en: 'Generate settlement', ar: 'إنشاء تسوية' },
  generating: { en: 'Generating…', ar: 'جاري الإنشاء…' },
  settlementHistoryHint: {
    en: 'Settlement history · Outstanding commission and adjustment ledger are in Reports.',
    ar: 'سجل التسويات · العمولات المستحقة ودفتر التسويات في التقارير.',
  },
  loadingEllipsis: { en: 'Loading…', ar: 'جاري التحميل…' },
  finalize: { en: 'Finalize', ar: 'إقرار' },
  markAsPaid: { en: 'Mark as paid', ar: 'تسجيل كمدفوع' },
  paid: { en: 'Paid', ar: 'مدفوع' },
  noSettlements: { en: 'No settlements in the last 12 months. Generate one above.', ar: 'لا توجد تسويات في آخر 12 شهراً. أنشئ واحدة أعلاه.' },
  paymentMethodsTitle: { en: 'Payment Methods', ar: 'طرق الدفع' },
  paymentMethodsIntro: {
    en: 'Configure payment methods shown at reception. Active methods appear in payment modals; receiving number is shown read-only when set.',
    ar: 'اضبط طرق الدفع الظاهرة في الاستقبال. الطرق النشطة تظهر في نوافذ الدفع؛ رقم الاستقبال يُعرض للقراءة فقط عند تعيينه.',
  },
  addPaymentMethod: { en: 'Add payment method', ar: 'إضافة طريقة دفع' },
  addPaymentMethodTitle: { en: 'Add payment method', ar: 'إضافة طريقة دفع' },
  editPaymentMethodTitle: { en: 'Edit payment method', ar: 'تعديل طريقة الدفع' },
  colType: { en: 'Type', ar: 'النوع' },
  receivingNumber: { en: 'Receiving number', ar: 'رقم الاستلام' },
  receivingNumberOptional: { en: 'Receiving number (optional)', ar: 'رقم الاستلام (اختياري)' },
  namePlaceholderCash: { en: 'e.g. Cash', ar: 'مثال: نقد' },
  receivingPlaceholder: { en: 'e.g. account or wallet number', ar: 'مثال: رقم حساب أو محفظة' },
  accountingTitle: { en: 'Accounting (read-only)', ar: 'المحاسبة (للعرض فقط)' },
  labelFrom: { en: 'From', ar: 'من' },
  labelTo: { en: 'To', ar: 'إلى' },
  shiftsHeading: { en: 'Shifts', ar: 'الشيفتات' },
  opened: { en: 'Opened', ar: 'الفتح' },
  closed: { en: 'Closed', ar: 'الإغلاق' },
  openedBy: { en: 'Opened by', ar: 'فتحه' },
  expected: { en: 'Expected', ar: 'المتوقع' },
  counted: { en: 'Counted', ar: 'المعدود' },
  difference: { en: 'Difference', ar: 'الفرق' },
  details: { en: 'Details', ar: 'التفاصيل' },
  view: { en: 'View', ar: 'عرض' },
  pettyCashHeading: { en: 'Petty Cash', ar: 'الصندوق الصغير' },
  colShiftId: { en: 'Shift ID', ar: 'رقم الشيفت' },
  colDate: { en: 'Date', ar: 'التاريخ' },
  colDirection: { en: 'Direction', ar: 'الاتجاه' },
  colAmount: { en: 'Amount', ar: 'المبلغ' },
  colDescription: { en: 'Description', ar: 'الوصف' },
  shiftDetailsPrefix: { en: 'Shift #', ar: 'الشيفت #' },
  shiftDetailsSuffix: { en: ' details', ar: ' — التفاصيل' },
  noData: { en: 'No data', ar: 'لا بيانات' },
  shiftOpenedLabel: { en: 'Opened:', ar: 'الفتح:' },
  shiftClosedLabel: { en: 'Closed:', ar: 'الإغلاق:' },
  shiftOpenedByLabel: { en: 'Opened by:', ar: 'فتحه:' },
  openingCash: { en: 'Opening cash:', ar: 'النقد الافتتاحي:' },
  expectedLabel: { en: 'Expected:', ar: 'المتوقع:' },
  countedLabel: { en: 'Counted:', ar: 'المعدود:' },
  differenceLabel: { en: 'Difference:', ar: 'الفرق:' },
  statusLabel: { en: 'Status:', ar: 'الحالة:' },
  systemConfigTitle: { en: 'System configuration & safety', ar: 'إعدادات النظام والأمان' },
  walletMvpNote: {
    en: 'Wallet feature disabled in MVP. DB and backend unchanged.',
    ar: 'ميزة المحفظة معطّلة في النسخة الأولى. قاعدة البيانات والخلفية دون تغيير.',
  },
  clinicReceiptBlock: { en: 'Clinic & receipt configuration', ar: 'إعدادات العيادة والإيصال' },
  loadingConfig: { en: 'Loading configuration…', ar: 'جاري تحميل الإعدادات…' },
  clinicName: { en: 'Clinic name', ar: 'اسم العيادة' },
  receiptHeader: { en: 'Receipt header line', ar: 'سطر ترويسة الإيصال' },
  clinicPhone: { en: 'Clinic phone', ar: 'هاتف العيادة' },
  clinicAddress: { en: 'Clinic address', ar: 'عنوان العيادة' },
  currencySymbol: { en: 'Currency symbol', ar: 'رمز العملة' },
  defaultShiftOpening: { en: 'Default shift opening balance', ar: 'رصيد افتتاح الشيفت الافتراضي' },
  receiptFooter: { en: 'Receipt footer text (Arabic-friendly)', ar: 'نص تذييل الإيصال (مناسب للعربية)' },
  printerLine: { en: 'Printer:', ar: 'الطابعة:' },
  paperWidth: { en: 'Paper width', ar: 'عرض الورق' },
  fontScale: { en: 'Font scale', ar: 'حجم الخط' },
  preview: { en: 'Preview', ar: 'المعاينة' },
  enabled: { en: 'Enabled', ar: 'مفعّل' },
  disabled: { en: 'Disabled', ar: 'معطّل' },
  saveConfiguration: { en: 'Save configuration', ar: 'حفظ الإعدادات' },
  databaseBackup: { en: 'Database backup', ar: 'النسخ الاحتياطي لقاعدة البيانات' },
  databaseBackupIntro: {
    en: 'Manual backup creates a full SQLite copy in a protected folder. Auto-backup runs once per day on startup.',
    ar: 'النسخ اليدوي ينسخ ملف SQLite كاملاً إلى مجلد محمي. النسخ التلقائي يعمل مرة يومياً عند التشغيل.',
  },
  createManualBackup: { en: 'Create manual backup', ar: 'إنشاء نسخة احتياطية' },
  loadingBackupList: { en: 'Loading backup list…', ar: 'جاري تحميل قائمة النسخ…' },
  locationLabel: { en: 'Location:', ar: 'المسار:' },
  storedBackups: { en: 'Stored backups:', ar: 'نسخ محفوظة:' },
  keepsLast10: { en: '(keeps last 10)', ar: '(يحتفظ بآخر 10)' },
  latestLabel: { en: 'Latest:', ar: 'الأحدث:' },
  restoreTitle: { en: 'Restore from backup (safe wizard)', ar: 'استعادة من نسخة احتياطية (معالج آمن)' },
  restoreIntro: {
    en: '1) Select a backup file, 2) Validate schema, 3) Confirm destructive restore. The app will restart after restore.',
    ar: '1) اختر ملف نسخة، 2) تحقق من المخطط، 3) أكّد الاستعادة التدميرية. سيعاد تشغيل التطبيق بعد الاستعادة.',
  },
  selectBackupFile: { en: 'Select backup file…', ar: 'اختر ملف نسخة احتياطية…' },
  selectedLabel: { en: 'Selected:', ar: 'المحدد:' },
  validateBackup: { en: 'Validate backup', ar: 'التحقق من النسخة' },
  restoreFromBackup: { en: 'Restore from backup', ar: 'استعادة من النسخة' },
  backupValidMsg: {
    en: 'Backup passed validation (required tables present, integrity check OK).',
    ar: 'اجتازت النسخة التحقق (الجداول المطلوبة موجودة، فحص السلامة سليم).',
  },
  backupInvalidPrefix: { en: 'Backup invalid:', ar: 'نسخة غير صالحة:' },
  unknownError: { en: 'Unknown error', ar: 'خطأ غير معروف' },
  confirmDeleteSpecialty: { en: 'Delete this specialty? (Only if it has no doctors)', ar: 'حذف هذا التخصص؟ (فقط إن لم يكن له أطباء)' },
  confirmDeleteDoctor: { en: 'Delete this doctor? (Only if no services/appointments)', ar: 'حذف هذا الطبيب؟ (فقط إن لم تكن له خدمات أو مواعيد)' },
  confirmRemoveService: { en: 'Remove this service? (Only if not used in appointments)', ar: 'إزالة هذه الخدمة؟ (فقط إن لم تُستخدم في مواعيد)' },
  confirmRestore: { en: 'Restore will overwrite current data and restart the app. Continue?', ar: 'الاستعادة ستستبدل البيانات الحالية وتعيد تشغيل التطبيق. المتابعة؟' },
} as const

const ADMIN_TAB_LABEL_KEY: Record<AdminTab, keyof typeof adminUiMessages> = {
  specialties: 'tabSpecialties',
  doctors: 'tabDoctors',
  services: 'tabServices',
  users: 'tabUsers',
  reports: 'tabReports',
  settlements: 'tabSettlements',
  payments: 'tabPayments',
  invoices: 'tabInvoices',
  system: 'tabSystem',
  audit: 'tabAudit',
  configuration: 'tabConfiguration',
  accounting: 'tabAccounting',
}

type ReportColumnKey = keyof typeof reportColumnMessages

function reportColumnHeader(col: string, t: (key: ReportColumnKey, messages: typeof reportColumnMessages) => string): string {
  if (Object.prototype.hasOwnProperty.call(reportColumnMessages, col)) {
    return t(col as ReportColumnKey, reportColumnMessages)
  }
  return col.replace(/_/g, ' ')
}

interface BackupFileSummary {
  file: string
  fullPath: string
  mtimeMs: number
}

interface BackupMetadata {
  directory: string
  backups: BackupFileSummary[]
}

interface SystemConfig {
  clinic_name: string | null
  clinic_address: string | null
  clinic_phone: string | null
  receipt_header_text: string | null
  receipt_footer_text: string | null
  currency_symbol: string | null
  default_shift_opening_balance: number | null
  default_payment_method: string | null
}

interface PrinterSettings {
  paper_width: string | null
  font_scale: number | null
  print_preview_enabled: number
}

type SpecialtyRow = { id: number; name: string; active: number }
type DoctorRow = { id: number; name: string; specialty_id: number; specialty_name: string; active: number; commission_type?: string; commission_value?: number }
type ServiceRow = { id: number; name: string; price: number; specialty_id: number; doctor_id: number; specialty_name: string; doctor_name: string; active: number }

const ADMIN_TABS: AdminTab[] = ['specialties', 'doctors', 'services', 'users', 'reports', 'settlements', 'payments', 'invoices', 'system', 'audit', 'configuration', 'accounting']

interface AdminDashboardProps {
  initialTab?: AdminTab | string
  onLogout?: () => void
}

type UserRow = { id: number; full_name: string; username: string; role: string; active: number; created_at: string }

export default function AdminDashboard({ initialTab, onLogout }: AdminDashboardProps) {
  const { t, direction } = useLocale()
  const [activeTab, setActiveTab] = useState<AdminTab>(
    initialTab && ADMIN_TABS.includes(initialTab as AdminTab) ? (initialTab as AdminTab) : 'specialties'
  )

  useEffect(() => {
    if (initialTab && ADMIN_TABS.includes(initialTab as AdminTab)) {
      setActiveTab(initialTab as AdminTab)
    }
  }, [initialTab])

  // --- BI summary (top cards) ---
  const [kpiSummary, setKpiSummary] = useState<{
    revenue_today: number
    outstanding_receivables: number
    top3_doctors: { doctor_name: string; total_revenue: number }[]
    wallet_total_credits: number
  } | null>(null)
  const [dashboardNumbers, setDashboardNumbers] = useState<{
    revenue_today: number
    revenue_mtd: number
    outstanding_balance: number
    pending_doctor_commissions: number
    active_shifts: number
    appointment_completion_pct: number
  } | null>(null)
  const [openShift, setOpenShift] = useState<{ id: number; opened_at: string; opening_cash: number; status: string } | null>(null)
  const [biLoading, setBiLoading] = useState(true)
  useEffect(() => {
    let cancelled = false
    setBiLoading(true)
    const today = new Date().toISOString().slice(0, 10)
    Promise.all([
      window.api.getKpiSummary({ fromDate: today, toDate: today }).catch(() => null),
      window.api.getAdminDashboardNumbers().catch(() => null),
      window.api.getCurrentOpenShift().catch(() => null),
    ]).then(([kpi, numbers, shift]) => {
      if (!cancelled) {
        setKpiSummary(kpi ?? null)
        setDashboardNumbers(numbers ?? null)
        setOpenShift(shift ?? null)
      }
    }).finally(() => {
      if (!cancelled) setBiLoading(false)
    })
    return () => { cancelled = true }
  }, [])

  // --- Specialties ---
  const [specialties, setSpecialties] = useState<SpecialtyRow[]>([])
  const [specialtyModal, setSpecialtyModal] = useState<'add' | 'edit' | null>(null)
  const [specialtyEditId, setSpecialtyEditId] = useState<number | null>(null)
  const [specialtyName, setSpecialtyName] = useState('')
  const loadSpecialties = useCallback(async () => {
    try {
      const list = await window.api.getAllSpecialties()
      if (list && typeof list === 'object' && 'error' in list) {
        toast.error((list as { error: string }).error)
        return
      }
      setSpecialties(Array.isArray(list) ? list : [])
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to load specialties')
    }
  }, [])
  useEffect(() => {
    if (activeTab === 'specialties') loadSpecialties()
  }, [activeTab, loadSpecialties])

  // --- Doctors ---
  const [doctors, setDoctors] = useState<DoctorRow[]>([])
  const [doctorModal, setDoctorModal] = useState<'add' | 'edit' | null>(null)
  const [doctorEditId, setDoctorEditId] = useState<number | null>(null)
  const [doctorName, setDoctorName] = useState('')
  const [doctorSpecialtyId, setDoctorSpecialtyId] = useState<number | ''>('')
  const [doctorCommissionType, setDoctorCommissionType] = useState<'percentage' | 'fixed'>('percentage')
  const [doctorCommissionValue, setDoctorCommissionValue] = useState<string>('0')
  const loadDoctors = useCallback(async () => {
    try {
      const list = await window.api.getAllDoctors()
      if (list && typeof list === 'object' && 'error' in list) {
        toast.error((list as { error: string }).error)
        return
      }
      setDoctors(Array.isArray(list) ? list : [])
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to load doctors')
    }
  }, [])
  useEffect(() => {
    if (activeTab === 'doctors') {
      loadDoctors()
      loadSpecialties()
    }
  }, [activeTab, loadDoctors, loadSpecialties])

  // --- Services ---
  const [services, setServices] = useState<ServiceRow[]>([])
  const [serviceModal, setServiceModal] = useState<'add' | 'edit' | null>(null)
  const [serviceEditId, setServiceEditId] = useState<number | null>(null)
  const [serviceName, setServiceName] = useState('')
  const [servicePrice, setServicePrice] = useState('')
  const [serviceSpecialtyId, setServiceSpecialtyId] = useState<number | ''>('')
  const [serviceDoctorId, setServiceDoctorId] = useState<number | ''>('')
  const [doctorsForService, setDoctorsForService] = useState<{ id: number; name: string }[]>([])
  const loadServices = useCallback(async () => {
    try {
      const list = await window.api.getAllServices()
      if (list && typeof list === 'object' && 'error' in list) {
        toast.error((list as { error: string }).error)
        return
      }
      setServices(Array.isArray(list) ? list : [])
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to load services')
    }
  }, [])
  useEffect(() => {
    if (activeTab === 'services') {
      loadServices()
      loadSpecialties()
      loadDoctors()
    }
  }, [activeTab, loadServices, loadSpecialties, loadDoctors])
  useEffect(() => {
    if (serviceSpecialtyId === '') {
      setDoctorsForService([])
      setServiceDoctorId('')
      return
    }
    let cancelled = false
    window.api.getAllDoctorsBySpecialty(Number(serviceSpecialtyId)).then((list) => {
      if (!cancelled) setDoctorsForService(list ?? [])
    }).catch(() => {})
    return () => { cancelled = true }
  }, [serviceSpecialtyId])

  // --- Reports (existing) ---
  const [reportCategory, setReportCategory] = useState<ReportCategory>('Operations')
  const [report, setReport] = useState<ReportKind>('daily_cash')
  const [fromDate, setFromDate] = useState(today())
  const [toDate, setToDate] = useState(today())
  const [singleDate, setSingleDate] = useState(today())
  type QuickDatePreset = 'today' | 'this_week' | 'this_month' | 'month_to_date' | 'custom'
  const [quickDatePreset, setQuickDatePreset] = useState<QuickDatePreset>('today')
  const setQuickDates = (preset: QuickDatePreset) => {
    const now = new Date()
    const y = now.getFullYear()
    const m = String(now.getMonth() + 1).padStart(2, '0')
    const d = String(now.getDate()).padStart(2, '0')
    const todayStr = `${y}-${m}-${d}`
    if (preset === 'today') {
      setFromDate(todayStr)
      setToDate(todayStr)
      setSingleDate(todayStr)
    } else if (preset === 'this_week') {
      const day = now.getDay()
      const mon = day === 0 ? 6 : day - 1
      const monDate = new Date(now)
      monDate.setDate(now.getDate() - mon)
      const ms = `${monDate.getFullYear()}-${String(monDate.getMonth() + 1).padStart(2, '0')}-${String(monDate.getDate()).padStart(2, '0')}`
      setFromDate(ms)
      setToDate(todayStr)
      setSingleDate(todayStr)
    } else if (preset === 'this_month') {
      const first = `${y}-${m}-01`
      const lastDay = new Date(y, now.getMonth() + 1, 0)
      const last = `${lastDay.getFullYear()}-${String(lastDay.getMonth() + 1).padStart(2, '0')}-${String(lastDay.getDate()).padStart(2, '0')}`
      setFromDate(first)
      setToDate(last)
      setSingleDate(todayStr)
    } else if (preset === 'month_to_date') {
      setFromDate(`${y}-${m}-01`)
      setToDate(todayStr)
      setSingleDate(todayStr)
    } else if (preset === 'custom') {
      setQuickDatePreset('custom')
      return
    }
    setQuickDatePreset(preset)
  }
  const [loading, setLoading] = useState(false)
  const [rows, setRows] = useState<Record<string, unknown>[]>([])
  const [summary, setSummary] = useState<{ totalCash?: number; totalInstaPay?: number; totalSmartWallet?: number; total_in?: number; total_out?: number; net?: number } | null>(null)
  const [financialSnapshot, setFinancialSnapshot] = useState<{ total_incoming: number; total_refunded: number; net_revenue: number; outstanding_balance: number; cancelled_value: number } | null>(null)
    const [reportKpiSummary, setReportKpiSummary] = useState<{ revenue_today: number; outstanding_receivables: number; top3_doctors: { doctor_name: string; total_revenue: number }[]; wallet_total_credits: number } | null>(null)

  const loadFinancialSnapshot = useCallback(async () => {
    try {
      const snap = await window.api.getFinancialHealthSnapshot(fromDate, toDate)
      setFinancialSnapshot(snap)
    } catch {
      setFinancialSnapshot(null)
    }
  }, [fromDate, toDate])

  const loadKpiSummary = useCallback(async () => {
    try {
      const kpi = await window.api.getKpiSummary({ fromDate, toDate })
      setReportKpiSummary(kpi)
    } catch {
      setReportKpiSummary(null)
    }
  }, [fromDate, toDate])

  useEffect(() => {
    if (activeTab === 'reports') {
      loadFinancialSnapshot()
      loadKpiSummary()
    }
  }, [activeTab, loadFinancialSnapshot, loadKpiSummary])

  const runReport = useCallback(async () => {
    setLoading(true)
    setSummary(null)
    setRows([])
    try {
      if (report === 'daily_cash') {
        const res = await window.api.getDailyCashReport(singleDate)
        setSummary({
          totalCash: res.totalCash,
          totalInstaPay: res.totalInstaPay,
          totalSmartWallet: res.totalSmartWallet,
          total_in: res.total_in,
          total_out: res.total_out,
          net: res.net,
        })
        setRows(res.byInvoice as Record<string, unknown>[])
        return
      }
      if (report === 'doctor_payout') {
        const res = await window.api.getDoctorPayoutReport(fromDate, toDate)
        setRows(res as Record<string, unknown>[])
        return
      }
      if (report === 'cash_safe_summary') {
        const res = await window.api.getCashSafeSummaryReport(fromDate, toDate)
        setRows(res as Record<string, unknown>[])
        return
      }
      if (report === 'cash_safe_by_shift') {
        const res = await window.api.getCashSafeSummaryReportByShift(fromDate, toDate)
        setRows(res as Record<string, unknown>[])
        return
      }
      if (report === 'shift_closure_summary') {
        const res = await window.api.getShiftClosureSummaryReport(fromDate, toDate)
        setRows(Array.isArray(res) ? res as Record<string, unknown>[] : [])
        return
      }
      if (report === 'cash_discrepancy_history') {
        const res = await window.api.getCashDiscrepancyHistoryReport(fromDate, toDate)
        setRows(Array.isArray(res) ? res as Record<string, unknown>[] : [])
        return
      }
      if (report === 'service_profitability') {
        const res = await window.api.getServiceProfitabilityReport(fromDate, toDate)
        setRows(res as Record<string, unknown>[])
        return
      }
      if (report === 'specialty_performance') {
        const res = await window.api.getSpecialtyPerformanceReport(fromDate, toDate)
        setRows(res as Record<string, unknown>[])
        return
      }
      if (report === 'new_vs_returning') {
        const res = await window.api.getNewVsReturningReport(fromDate, toDate)
        setRows(res as Record<string, unknown>[])
        return
      }
      if (report === 'patient_ltv') {
        const res = await window.api.getPatientLTVReport(fromDate, toDate)
        setRows(res as Record<string, unknown>[])
        return
      }
      if (report === 'lead_source') {
        const res = await window.api.getLeadSourceReport(fromDate, toDate)
        setRows(res as Record<string, unknown>[])
        return
      }
      if (report === 'doctor_revenue') {
        const res = await window.api.getDoctorRevenueReport(fromDate, toDate)
        setRows(res as Record<string, unknown>[])
        return
      }
      if (report === 'service_revenue') {
        const res = await window.api.getServiceRevenueReport(fromDate, toDate)
        setRows(res as Record<string, unknown>[])
        return
      }
      if (report === 'doctor_settlement_history') {
        const res = await window.api.getDoctorSettlementHistoryReport(fromDate, toDate)
        setRows(res as Record<string, unknown>[])
        return
      }
      if (report === 'doctor_commission_outstanding') {
        const res = await window.api.getDoctorOutstandingCommissionReport(fromDate, toDate)
        setRows(res as Record<string, unknown>[])
        return
      }
      if (report === 'commission_adjustments_ledger') {
        const res = await window.api.getCommissionAdjustmentsReport(fromDate, toDate)
        setRows(res as Record<string, unknown>[])
        return
      }
      if (report === 'patient_finance_metrics') {
        const res = await window.api.getPatientFinanceMetricsReport(fromDate, toDate)
        setRows(Array.isArray(res) ? res as Record<string, unknown>[] : [])
        return
      }
      if (report === 'cancellation_analytics') {
        const res = await window.api.getCancellationAnalyticsReport(fromDate, toDate)
        setRows(res && typeof res === 'object' && !Array.isArray(res) ? [res as Record<string, unknown>] : [])
        return
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t('reportFailedToast', reportUiMessages))
    } finally {
      setLoading(false)
    }
  }, [report, fromDate, toDate, singleDate, t])

  const columns = rows.length > 0 ? Object.keys(rows[0] as Record<string, unknown>) : []
  const isSingleDateReport = report === 'daily_cash'
  const reportsInCategory = REPORTS_BY_CATEGORY[reportCategory]
  const reportInCategory = reportsInCategory.includes(report) ? report : reportsInCategory[0]

  useEffect(() => {
    const list = REPORTS_BY_CATEGORY[reportCategory]
    if (!list.includes(report)) setReport(list[0])
  }, [reportCategory, report])

  // --- Specialty handlers ---
  const openAddSpecialty = () => {
    setSpecialtyName('')
    setSpecialtyEditId(null)
    setSpecialtyModal('add')
  }
  const openEditSpecialty = (row: SpecialtyRow) => {
    setSpecialtyName(row.name)
    setSpecialtyEditId(row.id)
    setSpecialtyModal('edit')
  }
  const saveSpecialty = async () => {
    const name = specialtyName.trim()
    if (!name) {
      toast.error('Name required')
      return
    }
    try {
      if (specialtyModal === 'add') {
        const res = await window.api.createSpecialty(name)
        if ('error' in res) {
          toast.error(res.error)
          return
        }
        toast.success('Specialty added')
      } else if (specialtyEditId != null) {
        const res = await window.api.updateSpecialty(specialtyEditId, name)
        if ('error' in res) {
          toast.error(res.error)
          return
        }
        toast.success('Specialty updated')
      }
      setSpecialtyModal(null)
      loadSpecialties()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to save')
    }
  }
  const toggleSpecialtyActive = async (row: SpecialtyRow) => {
    try {
      const res = await window.api.setSpecialtyActive(row.id, row.active !== 1)
      if ('error' in res) {
        toast.error(res.error)
        return
      }
      toast.success(row.active === 1 ? 'Specialty disabled' : 'Specialty enabled')
      loadSpecialties()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed')
    }
  }
  const deleteSpecialtyRow = async (id: number) => {
    if (!confirm(t('confirmDeleteSpecialty', adminUiMessages))) return
    try {
      const res = await window.api.deleteSpecialty(id)
      if ('error' in res) {
        toast.error(res.error)
        return
      }
      toast.success('Specialty deleted')
      loadSpecialties()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed')
    }
  }

  // --- Doctor handlers ---
  const openAddDoctor = () => {
    setDoctorName('')
    setDoctorSpecialtyId(specialties[0]?.id ?? '')
    setDoctorEditId(null)
    setDoctorModal('add')
  }
  const openEditDoctor = (row: DoctorRow) => {
    setDoctorName(row.name)
    setDoctorSpecialtyId(row.specialty_id)
    setDoctorEditId(row.id)
    setDoctorModal('edit')
    setDoctorCommissionType((row.commission_type === 'fixed' ? 'fixed' : 'percentage') as 'percentage' | 'fixed')
    setDoctorCommissionValue(row.commission_value != null ? String(row.commission_value) : '0')
  }
  const saveDoctor = async () => {
    const name = doctorName.trim()
    if (!name) {
      toast.error('Name required')
      return
    }
    const sid = doctorSpecialtyId === '' ? specialties[0]?.id : Number(doctorSpecialtyId)
    if (!sid) {
      toast.error('Select a specialty')
      return
    }
    try {
      if (doctorModal === 'add') {
        const res = await window.api.createDoctor(name, sid)
        if ('error' in res) {
          toast.error(res.error)
          return
        }
        toast.success('Doctor added')
      } else if (doctorEditId != null) {
        const commVal = Number.parseFloat(doctorCommissionValue)
        const pctOk = doctorCommissionType === 'percentage' && Number.isFinite(commVal) && commVal >= 0 && commVal <= 100
        const fixedOk = doctorCommissionType === 'fixed' && Number.isFinite(commVal) && commVal >= 0
        type UpdateDoctorOptions = { profit_share_pct?: number; follow_up_window?: number; commission_type?: string; commission_value?: number }
        const options: UpdateDoctorOptions = {}
        if (pctOk || fixedOk) {
          options.commission_type = doctorCommissionType
          options.commission_value = commVal
        }
        const res = await window.api.updateDoctor(doctorEditId, name, sid, options)
        if ('error' in res) {
          toast.error(res.error)
          return
        }
        toast.success('Doctor updated')
      }
      setDoctorModal(null)
      loadDoctors()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to save')
    }
  }
  const toggleDoctorActive = async (row: DoctorRow) => {
    try {
      const res = await window.api.setDoctorActive(row.id, row.active !== 1)
      if ('error' in res) {
        toast.error(res.error)
        return
      }
      toast.success(row.active === 1 ? 'Doctor disabled' : 'Doctor enabled')
      loadDoctors()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed')
    }
  }
  const deleteDoctorRow = async (id: number) => {
    if (!confirm(t('confirmDeleteDoctor', adminUiMessages))) return
    try {
      const res = await window.api.deleteDoctor(id)
      if ('error' in res) {
        toast.error(res.error)
        return
      }
      toast.success('Doctor deleted')
      loadDoctors()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed')
    }
  }

  // --- Service handlers ---
  const openAddService = () => {
    setServiceName('')
    setServicePrice('')
    setServiceSpecialtyId(specialties[0]?.id ?? '')
    setServiceDoctorId('')
    setServiceEditId(null)
    setServiceModal('add')
  }
  const openEditService = (row: ServiceRow) => {
    setServiceName(row.name)
    setServicePrice(String(row.price))
    setServiceSpecialtyId(row.specialty_id)
    setServiceDoctorId(row.doctor_id)
    setServiceEditId(row.id)
    setServiceModal('edit')
  }
  const saveService = async () => {
    const name = serviceName.trim()
    if (!name) {
      toast.error('Name required')
      return
    }
    const price = Number.parseFloat(servicePrice)
    if (Number.isNaN(price) || price < 0) {
      toast.error('Valid price required')
      return
    }
    const sid = serviceSpecialtyId === '' ? specialties[0]?.id : Number(serviceSpecialtyId)
    const did = serviceDoctorId === '' ? doctorsForService[0]?.id : Number(serviceDoctorId)
    if (!sid || !did) {
      toast.error('Select specialty and doctor')
      return
    }
    try {
      if (serviceModal === 'add') {
        const res = await window.api.createService(name, price, sid, did)
        if ('error' in res) {
          toast.error(res.error)
          return
        }
        toast.success('Service added')
      } else if (serviceEditId != null) {
        const res = await window.api.updateService(serviceEditId, name, price, sid, did)
        if ('error' in res) {
          toast.error(res.error)
          return
        }
        toast.success('Service updated')
      }
      setServiceModal(null)
      loadServices()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to save')
    }
  }
  const toggleServiceActive = async (row: ServiceRow) => {
    try {
      const res = await window.api.setServiceActive(row.id, row.active !== 1)
      if ('error' in res) {
        toast.error(res.error)
        return
      }
      toast.success(row.active === 1 ? 'Service disabled' : 'Service enabled')
      loadServices()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed')
    }
  }
  const deleteServiceRow = async (id: number) => {
    if (!confirm(t('confirmRemoveService', adminUiMessages))) return
    try {
      const res = await window.api.deleteService(id)
      if ('error' in res) {
        toast.error(res.error)
        return
      }
      toast.success('Service removed')
      loadServices()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed')
    }
  }

  const btnPrimary = 'rounded px-3 py-1.5 text-sm font-medium bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50'
  const btnSecondary = 'rounded px-3 py-1.5 text-sm font-medium border border-slate-400 bg-white text-slate-800 hover:bg-slate-100'
  const btnDanger = 'rounded px-3 py-1.5 text-sm font-medium bg-red-600 text-white hover:bg-red-700 border border-red-700'

  const [filterDoctorSpecialtyId, setFilterDoctorSpecialtyId] = useState<number | ''>('')
  const [filterServiceDoctorId, setFilterServiceDoctorId] = useState<number | ''>('')
  const [doctorSearchQuery, setDoctorSearchQuery] = useState('')
  const [settlementSearchQuery, setSettlementSearchQuery] = useState('')
  // --- Settlements state (must be declared before filteredSettlementList / loadSettlementList) ---
  const [settlementDoctorId, setSettlementDoctorId] = useState<number | ''>('')
  const [settlementPeriodStart, setSettlementPeriodStart] = useState(today())
  const [settlementPeriodEnd, setSettlementPeriodEnd] = useState(today())
  const [settlementList, setSettlementList] = useState<{ settlement_id: number; doctor_id: number; doctor_name: string; period_start: string; period_end: string; total_commission: number; adjustment_amount: number; net_paid: number; status: string; finalized_at: string | null; paid_at: string | null; created_at: string }[]>([])
  const [settlementListLoading, setSettlementListLoading] = useState(false)
  const [settlementGenerating, setSettlementGenerating] = useState(false)
  const filteredDoctorsBySpecialty = filterDoctorSpecialtyId === '' ? doctors : doctors.filter((d) => d.specialty_id === filterDoctorSpecialtyId)
  const filteredDoctors = filterBySearch(filteredDoctorsBySpecialty, doctorSearchQuery, (d) => d.name + ' ' + d.specialty_name)
  const filteredServices = filterServiceDoctorId === '' ? services : services.filter((s) => s.doctor_id === filterServiceDoctorId)
  const filteredSettlementList = filterBySearch(settlementList, settlementSearchQuery, (s) => s.doctor_name)
  // --- System / Backup state ---
  const [systemConfigLoading, setSystemConfigLoading] = useState(false)
  const [systemConfigDraft, setSystemConfigDraft] = useState<SystemConfig>({
    clinic_name: '',
    clinic_address: '',
    clinic_phone: '',
    receipt_header_text: '',
    receipt_footer_text: '',
    currency_symbol: 'ج.م',
    default_shift_opening_balance: 0,
    default_payment_method: 'Cash',
  })
  const [printerSettingsDraft, setPrinterSettingsDraft] = useState<PrinterSettings>({
    paper_width: '80mm',
    font_scale: 1,
    print_preview_enabled: 1,
  })
  const [backupMeta, setBackupMeta] = useState<BackupMetadata | null>(null)
  const [backupMetaLoading, setBackupMetaLoading] = useState(false)
  const [selectedBackupPath, setSelectedBackupPath] = useState<string>('')
  const [backupValidation, setBackupValidation] = useState<{ valid: boolean; error?: string } | null>(null)
  const [restoringBackup, setRestoringBackup] = useState(false)
  // #region agent log
  if (activeTab === 'settlements' && settlementList.length > 0 && filteredSettlementList.length > 0) {
    const row = filteredSettlementList[0] as Record<string, unknown>
    fetch('http://127.0.0.1:7242/ingest/f058eb9f-da42-4ae6-83e5-395a471222ff',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'AdminDashboard.tsx:filteredSettlementList',message:'first row shape',data:{settlement_id:row.settlement_id,doctor_name:row.doctor_name,status:row.status,hasCommission:row.total_commission!==undefined},timestamp:Date.now(),hypothesisId:'H2-H5'})}).catch(()=>{});
  }
  // #endregion

  const loadSettlementList = useCallback(async () => {
    setSettlementListLoading(true)
    try {
      const from = new Date()
      from.setMonth(from.getMonth() - 12)
      const to = new Date()
      const res = await window.api.getDoctorSettlementHistoryReport(from.toISOString().slice(0, 10), to.toISOString().slice(0, 10))
      // #region agent log
      const _log = { location: 'AdminDashboard.tsx:loadSettlementList', isArray: Array.isArray(res), resKeys: res && typeof res === 'object' && !Array.isArray(res) ? Object.keys(res as object) : undefined, arrLen: Array.isArray(res) ? (res as unknown[]).length : 0, firstRowKeys: Array.isArray(res) && (res as unknown[]).length > 0 ? Object.keys((res as Record<string, unknown>[])[0]) : undefined }
      console.log('[DEBUG settlement]', _log)
      fetch('http://127.0.0.1:7242/ingest/f058eb9f-da42-4ae6-83e5-395a471222ff',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'AdminDashboard.tsx:loadSettlementList',message:'getDoctorSettlementHistoryReport result',data:_log,timestamp:Date.now(),hypothesisId:'H1-H2-H4'})}).catch(()=>{});
      // #endregion
      setSettlementList(Array.isArray(res) ? res as typeof settlementList : [])
    } catch (e) {
      // #region agent log
      fetch('http://127.0.0.1:7242/ingest/f058eb9f-da42-4ae6-83e5-395a471222ff',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'AdminDashboard.tsx:loadSettlementList',message:'loadSettlementList catch',data:{err:String(e)},timestamp:Date.now(),hypothesisId:'H1'})}).catch(()=>{});
      // #endregion
      setSettlementList([])
    } finally {
      setSettlementListLoading(false)
    }
  }, [])
  useEffect(() => {
    if (activeTab === 'settlements') {
      loadSettlementList()
      loadDoctors()
    }
  }, [activeTab, loadSettlementList, loadDoctors])
  const generateSettlement = async () => {
    const doctorId = settlementDoctorId === '' ? doctors[0]?.id : Number(settlementDoctorId)
    if (!doctorId) {
      toast.error('Select a doctor')
      return
    }
    setSettlementGenerating(true)
    try {
      const res = await window.api.generateDoctorSettlement({ doctorId, periodStart: settlementPeriodStart, periodEnd: settlementPeriodEnd })
      if (res && typeof res === 'object' && 'error' in res) {
        toast.error((res as { error: string }).error)
        return
      }
      const r = res as { success: true; settlementId: number; net_paid: number }
      toast.success(`Settlement #${r.settlementId} created. Net: ${r.net_paid.toFixed(2)} EGP`)
      loadSettlementList()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to generate settlement')
    } finally {
      setSettlementGenerating(false)
    }
  }
  const finalizeSettlement = async (id: number) => {
    try {
      const res = await window.api.finalizeDoctorSettlement(id)
      if (res && typeof res === 'object' && 'error' in res) {
        toast.error((res as { error: string }).error)
        return
      }
      toast.success('Settlement finalized')
      loadSettlementList()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to finalize')
    }
  }
  const paySettlement = async (id: number) => {
    try {
      const res = await window.api.payDoctorSettlement(id, 'Cash')
      if (res && typeof res === 'object' && 'error' in res) {
        toast.error((res as { error: string }).error)
        return
      }
      toast.success('Settlement marked as paid')
      loadSettlementList()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to mark paid')
    }
  }

  const loadSystemConfig = useCallback(async () => {
    setSystemConfigLoading(true)
    try {
      const cfg = await window.api.getSystemConfiguration()
      if (cfg) {
        const normalized: SystemConfig = {
          clinic_name: cfg.clinic_name ?? '',
          clinic_address: cfg.clinic_address ?? '',
          clinic_phone: cfg.clinic_phone ?? '',
          receipt_header_text: cfg.receipt_header_text ?? '',
          receipt_footer_text: cfg.receipt_footer_text ?? '',
          currency_symbol: cfg.currency_symbol ?? 'ج.م',
          default_shift_opening_balance: cfg.default_shift_opening_balance ?? 0,
          default_payment_method: cfg.default_payment_method ?? 'Cash',
        }
        setSystemConfigDraft(normalized)
      }
      const printer = await window.api.getSystemPrinterSettings()
      if (printer) {
        setPrinterSettingsDraft({
          paper_width: printer.paper_width ?? '80mm',
          font_scale: printer.font_scale ?? 1,
          print_preview_enabled: printer.print_preview_enabled ?? 1,
        })
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to load configuration')
    } finally {
      setSystemConfigLoading(false)
    }
  }, [])

  const loadBackupMetadata = useCallback(async () => {
    setBackupMetaLoading(true)
    try {
      const res = await window.api.backupGetMetadata()
      if (res && 'success' in res && res.success) {
        setBackupMeta({ directory: res.directory, backups: res.backups ?? [] })
      } else if (res && 'error' in res) {
        toast.error(res.error)
        setBackupMeta(null)
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to load backup metadata')
      setBackupMeta(null)
    } finally {
      setBackupMetaLoading(false)
    }
  }, [])

  useEffect(() => {
    if (activeTab === 'system') {
      loadSystemConfig()
      loadBackupMetadata()
    }
  }, [activeTab, loadSystemConfig, loadBackupMetadata])

  // --- Payment methods (Configuration) ---
  type PaymentMethodRow = { id: number; name: string; type: string; active: number; receiving_number: string | null; created_at: string | null }
  const [paymentMethods, setPaymentMethods] = useState<PaymentMethodRow[]>([])
  const [paymentMethodModal, setPaymentMethodModal] = useState<'add' | 'edit' | null>(null)
  const [paymentMethodEditId, setPaymentMethodEditId] = useState<number | null>(null)
  const [paymentMethodName, setPaymentMethodName] = useState('')
  const [paymentMethodType, setPaymentMethodType] = useState('cash')
  const [paymentMethodReceivingNumber, setPaymentMethodReceivingNumber] = useState('')
  const loadPaymentMethods = useCallback(async () => {
    try {
      const list = await window.api.getPaymentMethods()
      setPaymentMethods(Array.isArray(list) ? list : [])
    } catch {
      setPaymentMethods([])
    }
  }, [])
  useEffect(() => {
    if (activeTab === 'configuration') loadPaymentMethods()
  }, [activeTab, loadPaymentMethods])

  // --- Users ---
  const [usersList, setUsersList] = useState<UserRow[]>([])
  const [userModal, setUserModal] = useState<'add' | null>(null)
  const [userEditId, setUserEditId] = useState<number | null>(null)
  const [userPinId, setUserPinId] = useState<number | null>(null)
  const [userFullName, setUserFullName] = useState('')
  const [userUsername, setUserUsername] = useState('')
  const [userPassword, setUserPassword] = useState('')
  const [userRole, setUserRole] = useState<string>('reception')
  const [userPin, setUserPin] = useState('')
  const [userPinConfirm, setUserPinConfirm] = useState('')
  const loadUsers = useCallback(async () => {
    try {
      const list = await window.api.getUsers()
      if (list && typeof list === 'object' && 'error' in list) {
        toast.error((list as { error: string }).error)
        return
      }
      const rows = Array.isArray(list) ? list as Array<{ id?: number; full_name: string; username: string; role: string; active?: number; created_at: string }> : []
      setUsersList(rows.map((u) => ({
        id: u.id ?? 0,
        full_name: u.full_name,
        username: u.username,
        role: u.role,
        active: u.active ?? 1,
        created_at: u.created_at,
      })))
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to load users')
    }
  }, [])
  useEffect(() => {
    if (activeTab === 'users') loadUsers()
  }, [activeTab, loadUsers])

  // --- Accounting: Shifts + Petty Cash ---
  const [accountingFrom, setAccountingFrom] = useState(today())
  const [accountingTo, setAccountingTo] = useState(today())
  const [shiftsList, setShiftsList] = useState<{ id: number; opened_at: string; closed_at: string | null; opening_cash: number; closing_cash_expected: number | null; closing_cash_counted: number | null; difference_amount: number | null; status: string; opened_by_username: string | null }[]>([])
  const [pettyCashList, setPettyCashList] = useState<{ id: number; shift_id: number; amount: number; description: string | null; direction: string; created_at: string }[]>([])
  const [shiftDetailsId, setShiftDetailsId] = useState<number | null>(null)
  const loadAccounting = useCallback(async () => {
    try {
      const [shifts, petty] = await Promise.all([
        window.api.getShiftsForAccounting(accountingFrom, accountingTo),
        window.api.getPettyCashForAccounting(accountingFrom, accountingTo),
      ])
      setShiftsList(Array.isArray(shifts) ? shifts : [])
      setPettyCashList(Array.isArray(petty) ? petty : [])
    } catch {
      setShiftsList([])
      setPettyCashList([])
    }
  }, [accountingFrom, accountingTo])
  useEffect(() => {
    if (activeTab === 'accounting') loadAccounting()
  }, [activeTab, loadAccounting])

  return (
    <div className="flex flex-1 flex-col overflow-auto bg-slate-50 p-6" dir={direction}>
      <div className="flex flex-wrap items-center justify-between gap-4 mb-4">
        <h1 className="text-xl font-bold text-slate-800">{t('pageTitle', adminUiMessages)}</h1>
        {onLogout && (
          <button
            type="button"
            onClick={onLogout}
            className="rounded px-3 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 flex items-center gap-2"
          >
            {t('logOut', adminUiMessages)}
          </button>
        )}
      </div>

      {/* BI summary cards (numeric only) — equal height, clean grid */}
      <div className="mb-4 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
        {biLoading ? (
          <div className="col-span-2 sm:col-span-6 text-sm text-slate-500 py-4">{t('loadingSummary', adminUiMessages)}</div>
        ) : (
          <>
            <button type="button" onClick={() => setActiveTab('payments')} className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm text-left hover:bg-slate-50/80 transition-colors flex flex-col min-h-[88px]">
              <p className="text-xs font-medium text-slate-500">{t('kpiRevenueToday', adminUiMessages)}</p>
              <p className="text-lg font-semibold text-slate-800 mt-1">
                {dashboardNumbers?.revenue_today != null ? Number(dashboardNumbers.revenue_today).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : kpiSummary?.revenue_today != null ? Number(kpiSummary.revenue_today).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '—'}
              </p>
            </button>
            <div className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm flex flex-col min-h-[88px]">
              <p className="text-xs font-medium text-slate-500">{t('kpiRevenueMtd', adminUiMessages)}</p>
              <p className="text-lg font-semibold text-slate-800 mt-1">
                {dashboardNumbers?.revenue_mtd != null ? Number(dashboardNumbers.revenue_mtd).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '—'}
              </p>
            </div>
            <button type="button" onClick={() => setActiveTab('invoices')} className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm text-left hover:bg-slate-50/80 transition-colors flex flex-col min-h-[88px]">
              <p className="text-xs font-medium text-slate-500">{t('kpiOutstandingBalance', adminUiMessages)}</p>
              <p className="text-lg font-semibold text-slate-800 mt-1">
                {dashboardNumbers?.outstanding_balance != null ? Number(dashboardNumbers.outstanding_balance).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : kpiSummary?.outstanding_receivables != null ? Number(kpiSummary.outstanding_receivables).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '—'}
              </p>
            </button>
            <div className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm flex flex-col min-h-[88px]">
              <p className="text-xs font-medium text-slate-500">{t('kpiPendingCommissions', adminUiMessages)}</p>
              <p className="text-lg font-semibold text-slate-800 mt-1">
                {dashboardNumbers?.pending_doctor_commissions != null ? Number(dashboardNumbers.pending_doctor_commissions).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '—'}
              </p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm flex flex-col min-h-[88px]">
              <p className="text-xs font-medium text-slate-500">{t('kpiActiveShifts', adminUiMessages)}</p>
              <p className="text-lg font-semibold text-slate-800 mt-1">
                {dashboardNumbers?.active_shifts != null ? String(dashboardNumbers.active_shifts) : openShift ? '1' : '0'}
              </p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm flex flex-col min-h-[88px]">
              <p className="text-xs font-medium text-slate-500">{t('kpiAppointmentCompletion', adminUiMessages)}</p>
              <p className="text-lg font-semibold text-slate-800 mt-1">
                {dashboardNumbers?.appointment_completion_pct != null ? `${Number(dashboardNumbers.appointment_completion_pct).toFixed(1)}%` : '—'}
              </p>
            </div>
          </>
        )}
      </div>

      <div className="flex flex-wrap gap-2 mb-4 items-center">
        {ADMIN_TABS.map((tab) => (
          <button
            key={tab}
            type="button"
            onClick={() => setActiveTab(tab)}
            className={`rounded px-3 py-1.5 text-sm font-medium transition-colors ${
              activeTab === tab ? 'bg-blue-600 text-white' : 'bg-slate-200 text-slate-800 hover:bg-slate-300'
            }`}
          >
            {t(ADMIN_TAB_LABEL_KEY[tab], adminUiMessages)}
          </button>
        ))}
      </div>

      {/* --- Specialties --- */}
      {activeTab === 'specialties' && (
        <section className="rounded-lg border border-slate-200 bg-white p-4">
          <div className="flex justify-between items-center mb-3">
            <h2 className="text-sm font-semibold text-slate-700">{t('sectionSpecialties', adminUiMessages)}</h2>
            <button type="button" onClick={openAddSpecialty} className={btnPrimary}>
              {t('addSpecialty', adminUiMessages)}
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm text-slate-800 border-collapse">
              <thead>
                <tr className="border-b border-slate-200">
                  <th className="pb-2 pr-4 font-medium">{t('colId', adminUiMessages)}</th>
                  <th className="pb-2 pr-4 font-medium">{t('colName', adminUiMessages)}</th>
                  <th className="pb-2 pr-4 font-medium">{t('colActive', adminUiMessages)}</th>
                  <th className="pb-2 pr-4 font-medium">{t('colActions', adminUiMessages)}</th>
                </tr>
              </thead>
              <tbody>
                {specialties.map((row) => (
                  <tr key={row.id} className="border-b border-slate-100">
                    <td className="py-2 pr-4">{row.id}</td>
                    <td className="py-2 pr-4">{row.name}</td>
                    <td className="py-2 pr-4">{row.active === 1 ? t('yes', adminUiMessages) : t('no', adminUiMessages)}</td>
                    <td className="py-2 pr-4 flex gap-2 flex-wrap">
                      <button type="button" onClick={() => openEditSpecialty(row)} className={btnSecondary}>{t('edit', adminUiMessages)}</button>
                      <button type="button" onClick={() => toggleSpecialtyActive(row)} className={btnSecondary}>{row.active === 1 ? t('disable', adminUiMessages) : t('enable', adminUiMessages)}</button>
                      <button type="button" onClick={() => deleteSpecialtyRow(row.id)} className={btnDanger}>{t('delete', adminUiMessages)}</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* --- Doctors --- */}
      {activeTab === 'doctors' && (
        <section className="rounded-lg border border-slate-200 bg-white p-4">
          <div className="flex flex-wrap justify-between items-center gap-3 mb-3">
            <h2 className="text-sm font-semibold text-slate-700">{t('sectionDoctors', adminUiMessages)}</h2>
            <div className="flex items-center gap-2 flex-wrap">
              <div className="min-w-[180px]">
                <SearchInput value={doctorSearchQuery} onChange={setDoctorSearchQuery} placeholder={t('doctorSearchPlaceholder', adminUiMessages)} />
              </div>
              <label className="text-xs text-slate-600">{t('filterBySpecialty', adminUiMessages)}</label>
              <select
                value={filterDoctorSpecialtyId === '' ? '' : filterDoctorSpecialtyId}
                onChange={(e) => setFilterDoctorSpecialtyId(e.target.value === '' ? '' : Number(e.target.value))}
                className="rounded border border-slate-400 px-3 py-1.5 text-sm text-slate-800 bg-white"
              >
                <option value="">{t('all', adminUiMessages)}</option>
                {specialties.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
              <button type="button" onClick={openAddDoctor} className={btnPrimary} disabled={specialties.length === 0}>
                {t('addDoctor', adminUiMessages)}
              </button>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm text-slate-800 border-collapse">
              <thead>
                <tr className="border-b border-slate-200">
                  <th className="pb-2 pr-4 font-medium">{t('colId', adminUiMessages)}</th>
                  <th className="pb-2 pr-4 font-medium">{t('colName', adminUiMessages)}</th>
                  <th className="pb-2 pr-4 font-medium">{t('colSpecialty', adminUiMessages)}</th>
                  <th className="pb-2 pr-4 font-medium">{t('colActive', adminUiMessages)}</th>
                  <th className="pb-2 pr-4 font-medium">{t('colActions', adminUiMessages)}</th>
                </tr>
              </thead>
              <tbody>
                {filteredDoctors.map((row) => (
                  <tr key={row.id} className="border-b border-slate-100">
                    <td className="py-2 pr-4">{row.id}</td>
                    <td className="py-2 pr-4">{row.name}</td>
                    <td className="py-2 pr-4">{row.specialty_name}</td>
                    <td className="py-2 pr-4">{row.active === 1 ? t('yes', adminUiMessages) : t('no', adminUiMessages)}</td>
                    <td className="py-2 pr-4 flex gap-2 flex-wrap">
                      <button type="button" onClick={() => openEditDoctor(row)} className={btnSecondary}>{t('edit', adminUiMessages)}</button>
                      <button type="button" onClick={() => toggleDoctorActive(row)} className={btnSecondary}>{row.active === 1 ? t('disable', adminUiMessages) : t('enable', adminUiMessages)}</button>
                      <button type="button" onClick={() => deleteDoctorRow(row.id)} className={btnDanger}>{t('delete', adminUiMessages)}</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* --- Services --- */}
      {activeTab === 'services' && (
        <section className="rounded-lg border border-slate-200 bg-white p-4">
          <div className="flex flex-wrap justify-between items-center gap-3 mb-3">
            <h2 className="text-sm font-semibold text-slate-700">{t('sectionServices', adminUiMessages)}</h2>
            <div className="flex items-center gap-2 flex-wrap">
              <label className="text-xs text-slate-600">{t('filterByDoctor', adminUiMessages)}</label>
              <select
                value={filterServiceDoctorId === '' ? '' : filterServiceDoctorId}
                onChange={(e) => setFilterServiceDoctorId(e.target.value === '' ? '' : Number(e.target.value))}
                className="rounded border border-slate-400 px-3 py-1.5 text-sm text-slate-800 bg-white"
              >
                <option value="">{t('all', adminUiMessages)}</option>
                {doctors.map((d) => (
                  <option key={d.id} value={d.id}>{d.name} ({d.specialty_name})</option>
                ))}
              </select>
              <button type="button" onClick={openAddService} className={btnPrimary} disabled={specialties.length === 0}>
                {t('addService', adminUiMessages)}
              </button>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm text-slate-800 border-collapse">
              <thead>
                <tr className="border-b border-slate-200">
                  <th className="pb-2 pr-4 font-medium">{t('colId', adminUiMessages)}</th>
                  <th className="pb-2 pr-4 font-medium">{t('colName', adminUiMessages)}</th>
                  <th className="pb-2 pr-4 font-medium">{t('colPrice', adminUiMessages)}</th>
                  <th className="pb-2 pr-4 font-medium">{t('colSpecialty', adminUiMessages)}</th>
                  <th className="pb-2 pr-4 font-medium">{t('colDoctor', adminUiMessages)}</th>
                  <th className="pb-2 pr-4 font-medium">{t('colActive', adminUiMessages)}</th>
                  <th className="pb-2 pr-4 font-medium">{t('colActions', adminUiMessages)}</th>
                </tr>
              </thead>
              <tbody>
                {filteredServices.map((row) => (
                  <tr key={row.id} className="border-b border-slate-100">
                    <td className="py-2 pr-4">{row.id}</td>
                    <td className="py-2 pr-4">{row.name}</td>
                    <td className="py-2 pr-4">{row.price} EGP</td>
                    <td className="py-2 pr-4">{row.specialty_name}</td>
                    <td className="py-2 pr-4">{row.doctor_name}</td>
                    <td className="py-2 pr-4">{row.active === 1 ? t('yes', adminUiMessages) : t('no', adminUiMessages)}</td>
                    <td className="py-2 pr-4 flex gap-2 flex-wrap">
                      <button type="button" onClick={() => openEditService(row)} className={btnSecondary}>{t('edit', adminUiMessages)}</button>
                      <button type="button" onClick={() => toggleServiceActive(row)} className={btnSecondary}>{row.active === 1 ? t('disable', adminUiMessages) : t('enable', adminUiMessages)}</button>
                      <button type="button" onClick={() => deleteServiceRow(row.id)} className={btnDanger}>{t('remove', adminUiMessages)}</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* --- Users --- */}
      {activeTab === 'users' && (
        <section className="rounded-lg border border-slate-200 bg-white p-4">
          <div className="flex justify-between items-center mb-3">
            <h2 className="text-sm font-semibold text-slate-700">{t('sectionUsers', adminUiMessages)}</h2>
            <button
              type="button"
              onClick={() => {
                setUserModal('add')
                setUserFullName('')
                setUserUsername('')
                setUserPassword('')
                setUserRole('reception')
                setUserPin('')
              }}
              className={btnPrimary}
            >
              {t('createUser', adminUiMessages)}
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm text-slate-800 border-collapse">
              <thead>
                <tr className="border-b border-slate-200">
                  <th className="pb-2 pr-4 font-medium">{t('colId', adminUiMessages)}</th>
                  <th className="pb-2 pr-4 font-medium">{t('colFullName', adminUiMessages)}</th>
                  <th className="pb-2 pr-4 font-medium">{t('colUsername', adminUiMessages)}</th>
                  <th className="pb-2 pr-4 font-medium">{t('colRole', adminUiMessages)}</th>
                  <th className="pb-2 pr-4 font-medium">{t('colActive', adminUiMessages)}</th>
                  <th className="pb-2 pr-4 font-medium">{t('colActions', adminUiMessages)}</th>
                </tr>
              </thead>
              <tbody>
                {usersList.map((row) => (
                  <tr key={row.id} className="border-b border-slate-100">
                    <td className="py-2 pr-4">{row.id}</td>
                    <td className="py-2 pr-4">{row.full_name}</td>
                    <td className="py-2 pr-4">{row.username}</td>
                    <td className="py-2 pr-4">{row.role}</td>
                    <td className="py-2 pr-4">{row.active === 1 ? t('yes', adminUiMessages) : t('no', adminUiMessages)}</td>
                    <td className="py-2 pr-4 flex gap-2 flex-wrap">
                      <button
                        type="button"
                        onClick={() => {
                          setUserEditId(row.id)
                          setUserFullName(row.full_name)
                          setUserUsername(row.username)
                          setUserRole(row.role)
                        }}
                        className={btnSecondary}
                      >
                        {t('editRole', adminUiMessages)}
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          const res = await window.api.setUserActive(row.id, row.active !== 1)
                          if (res && 'error' in res) toast.error((res as { error: string }).error)
                          else { toast.success(row.active === 1 ? 'Deactivated' : 'Activated'); loadUsers() }
                        }}
                        className={btnSecondary}
                      >
                        {row.active === 1 ? t('deactivate', adminUiMessages) : t('activate', adminUiMessages)}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setUserPinId(row.id)
                          setUserPin('')
                          setUserPinConfirm('')
                        }}
                        className={btnSecondary}
                      >
                        {t('setPin', adminUiMessages)}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {userModal === 'add' && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
              <div className="w-full max-w-md rounded-lg bg-white p-6 shadow-xl">
                <h3 className="text-lg font-semibold text-slate-900">{t('createUserTitle', adminUiMessages)}</h3>
                <div className="mt-3 space-y-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700">{t('colFullName', adminUiMessages)}</label>
                    <input
                      type="text"
                      value={userFullName}
                      onChange={(e) => setUserFullName(e.target.value)}
                      className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-slate-800"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700">{t('colUsername', adminUiMessages)}</label>
                    <input
                      type="text"
                      value={userUsername}
                      onChange={(e) => setUserUsername(e.target.value)}
                      className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-slate-800"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700">{t('passwordOptional', adminUiMessages)}</label>
                    <input
                      type="password"
                      value={userPassword}
                      onChange={(e) => setUserPassword(e.target.value)}
                      className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-slate-800"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700">{t('role', adminUiMessages)}</label>
                    <select value={userRole} onChange={(e) => setUserRole(e.target.value)} className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-slate-800">
                      <option value="admin">{t('roleAdmin', adminUiMessages)}</option>
                      <option value="reception">{t('roleReception', adminUiMessages)}</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700">{t('pinForLogin', adminUiMessages)}</label>
                    <input
                      type="password"
                      value={userPin}
                      onChange={(e) => setUserPin(e.target.value)}
                      placeholder={t('pinPlaceholder', adminUiMessages)}
                      className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-slate-800"
                    />
                  </div>
                </div>
                <div className="mt-4 flex gap-2 justify-end">
                  <button type="button" onClick={() => setUserModal(null)} className="rounded-md border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">{t('cancel', adminUiMessages)}</button>
                  <button
                    type="button"
                    onClick={async () => {
                      if (!userFullName.trim() || !userUsername.trim()) { toast.error('Full name and username required'); return }
                      if (!userPin.trim() || userPin.length < 4) { toast.error('PIN must be at least 4 characters'); return }
                      const res = await window.api.addUser({
                        full_name: userFullName.trim(),
                        username: userUsername.trim(),
                        role: userRole,
                        pin: userPin,
                        ...(userPassword ? { password: userPassword } : {}),
                      })
                      if (res && 'error' in res) toast.error((res as { error: string }).error)
                      else { toast.success('User created'); setUserModal(null); loadUsers() }
                    }}
                    className={btnPrimary}
                  >
                    {t('create', adminUiMessages)}
                  </button>
                </div>
              </div>
            </div>
          )}
          {userEditId != null && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
              <div className="w-full max-w-md rounded-lg bg-white p-6 shadow-xl">
                <h3 className="text-lg font-semibold text-slate-900">{t('editUserTitle', adminUiMessages)}</h3>
                <div className="mt-3 space-y-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700">{t('colFullName', adminUiMessages)}</label>
                    <input type="text" value={userFullName} onChange={(e) => setUserFullName(e.target.value)} className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-slate-800" />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700">{t('colUsername', adminUiMessages)}</label>
                    <input type="text" value={userUsername} onChange={(e) => setUserUsername(e.target.value)} className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-slate-800" />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700">{t('role', adminUiMessages)}</label>
                    <select value={userRole} onChange={(e) => setUserRole(e.target.value)} className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-slate-800">
                      <option value="admin">{t('roleAdmin', adminUiMessages)}</option>
                      <option value="reception">{t('roleReception', adminUiMessages)}</option>
                    </select>
                  </div>
                </div>
                <div className="mt-4 flex gap-2 justify-end">
                  <button type="button" onClick={() => setUserEditId(null)} className="rounded-md border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">{t('cancel', adminUiMessages)}</button>
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await window.api.updateUser(userEditId, { full_name: userFullName.trim(), username: userUsername.trim(), role: userRole })
                      if (res && 'error' in res) toast.error((res as { error: string }).error)
                      else { toast.success('Updated'); setUserEditId(null); loadUsers() }
                    }}
                    className={btnPrimary}
                  >
                    {t('save', adminUiMessages)}
                  </button>
                </div>
              </div>
            </div>
          )}
          {userPinId != null && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
              <div className="w-full max-w-md rounded-lg bg-white p-6 shadow-xl">
                <h3 className="text-lg font-semibold text-slate-900">{t('setPinTitle', adminUiMessages)}</h3>
                <p className="text-xs text-slate-500 mt-1">{t('setPinHint', adminUiMessages)}</p>
                <div className="mt-3 space-y-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700">{t('newPin', adminUiMessages)}</label>
                    <input type="password" value={userPin} onChange={(e) => setUserPin(e.target.value)} className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-slate-800" />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700">{t('confirmPin', adminUiMessages)}</label>
                    <input type="password" value={userPinConfirm} onChange={(e) => setUserPinConfirm(e.target.value)} className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-slate-800" />
                  </div>
                </div>
                <div className="mt-4 flex gap-2 justify-end">
                  <button type="button" onClick={() => setUserPinId(null)} className="rounded-md border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">{t('cancel', adminUiMessages)}</button>
                  <button
                    type="button"
                    onClick={async () => {
                      if (userPin.length < 4) { toast.error('PIN must be at least 4 characters'); return }
                      if (userPin !== userPinConfirm) { toast.error('PINs do not match'); return }
                      const res = await window.api.setUserPin(userPinId, userPin)
                      if (res && 'error' in res) toast.error((res as { error: string }).error)
                      else { toast.success('PIN set'); setUserPinId(null); loadUsers() }
                    }}
                    className={btnPrimary}
                  >
                    {t('setPin', adminUiMessages)}
                  </button>
                </div>
              </div>
            </div>
          )}
        </section>
      )}

      {/* --- Payments --- */}
      {activeTab === 'payments' && (
        <section className="rounded-lg border border-slate-200 bg-white p-4">
          <AdminPayments />
        </section>
      )}

      {/* --- Invoices --- */}
      {activeTab === 'invoices' && (
        <section className="rounded-lg border border-slate-200 bg-white p-4">
          <AdminInvoices />
        </section>
      )}

      {/* --- Reports --- */}
      {activeTab === 'reports' && (
        <div dir={direction}>
          {reportKpiSummary != null && (
            <section className="rounded-lg border border-slate-200 bg-white p-4 mb-4">
              <h2 className="text-sm font-semibold text-slate-700 mb-3">{t('kpiSummary', reportUiMessages)}</h2>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                <button
                  type="button"
                  onClick={() => { setReport('daily_cash'); setQuickDates('today') }}
                  className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-left hover:bg-slate-100 transition-colors"
                >
                  <p className="text-xs text-slate-500">{t('revenueToday', reportUiMessages)}</p>
                  <p className="text-lg font-semibold text-slate-800">{reportKpiSummary.revenue_today.toFixed(2)} EGP</p>
                </button>
                <button
                  type="button"
                  onClick={() => setReport('patient_finance_metrics')}
                  className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-left hover:bg-slate-100 transition-colors"
                >
                  <p className="text-xs text-slate-500">{t('outstandingReceivables', reportUiMessages)}</p>
                  <p className="text-lg font-semibold text-slate-800">{reportKpiSummary.outstanding_receivables.toFixed(2)} EGP</p>
                </button>
                <button
                  type="button"
                  onClick={() => setReport('doctor_revenue')}
                  className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-left hover:bg-slate-100 transition-colors"
                >
                  <p className="text-xs text-slate-500">{t('top3Doctors', reportUiMessages)}</p>
                  <ul className="mt-1 text-sm text-slate-700">
                    {reportKpiSummary.top3_doctors.slice(0, 3).map((d, i) => (
                      <li key={i}>{d.doctor_name}: {d.total_revenue.toFixed(0)} EGP</li>
                    ))}
                    {reportKpiSummary.top3_doctors.length === 0 && <li className="text-slate-500">—</li>}
                  </ul>
                </button>
                {FEATURE_WALLET && (
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-left">
                    <p className="text-xs text-slate-500">{t('walletCredits', reportUiMessages)}</p>
                    <p className="text-lg font-semibold text-slate-800">{reportKpiSummary.wallet_total_credits.toFixed(2)} EGP</p>
                  </div>
                )}
              </div>
            </section>
          )}
          {financialSnapshot != null && (
            <section className="rounded-lg border border-slate-200 bg-slate-50 p-4 mb-4">
              <h2 className="text-sm font-semibold text-slate-700 mb-2">{t('financialHealth', reportUiMessages)}</h2>
              <div className="flex flex-wrap gap-6 text-sm">
                <span>{t('totalIncoming', reportUiMessages)}: <strong>{financialSnapshot.total_incoming.toFixed(2)} EGP</strong></span>
                <span>{t('totalRefunded', reportUiMessages)}: <strong>{financialSnapshot.total_refunded.toFixed(2)} EGP</strong></span>
                <span>{t('netRevenue', reportUiMessages)}: <strong>{financialSnapshot.net_revenue.toFixed(2)} EGP</strong></span>
                <span>{t('outstandingBalance', reportUiMessages)}: <strong>{financialSnapshot.outstanding_balance.toFixed(2)} EGP</strong></span>
                <span>{t('cancelledValue', reportUiMessages)}: <strong>{financialSnapshot.cancelled_value.toFixed(2)} EGP</strong></span>
              </div>
            </section>
          )}
          <section className="rounded-lg border border-slate-200 bg-white p-4 mb-4">
            <h2 className="text-sm font-semibold text-slate-700 mb-3">{t('reportsHeading', reportUiMessages)}</h2>
            <div className="flex flex-wrap items-center gap-3 mb-3">
              <div>
                <label className="block text-xs text-slate-500 mb-1">{t('category', reportUiMessages)}</label>
                <select
                  value={reportCategory}
                  onChange={(e) => {
                    const cat = e.target.value as ReportCategory
                    setReportCategory(cat)
                    setReport(REPORTS_BY_CATEGORY[cat][0])
                  }}
                  className="rounded border border-slate-300 px-3 py-2 text-slate-800"
                >
                  <option value="Operations">{t('catOperations', reportUiMessages)}</option>
                  <option value="Accounting">{t('catAccounting', reportUiMessages)}</option>
                  <option value="Marketing">{t('catMarketing', reportUiMessages)}</option>
                </select>
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">{t('report', reportUiMessages)}</label>
                <select
                  value={reportInCategory}
                  onChange={(e) => setReport(e.target.value as ReportKind)}
                  className="rounded border border-slate-300 px-3 py-2 text-slate-800 min-w-[220px]"
                >
                  {reportsInCategory.map((r) => (
                    <option key={r} value={r}>{t(r, reportLabelMessages)}</option>
                  ))}
                </select>
              </div>
            </div>
            <p className="text-xs text-slate-500 mb-3">{t(report, reportHintMessages)}</p>
            <div className="flex flex-wrap items-center gap-2 mb-3">
              <span className="text-xs text-slate-600">{t('quick', reportUiMessages)}:</span>
              {(['today', 'this_week', 'this_month', 'month_to_date', 'custom'] as QuickDatePreset[]).map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => preset === 'custom' ? setQuickDatePreset('custom') : setQuickDates(preset)}
                  className={`rounded px-2 py-1 text-xs font-medium ${quickDatePreset === preset ? 'bg-blue-600 text-white' : 'bg-slate-200 text-slate-700 hover:bg-slate-300'}`}
                >
                  {preset === 'today' ? t('today', reportUiMessages) : preset === 'this_week' ? t('thisWeek', reportUiMessages) : preset === 'this_month' ? t('thisMonth', reportUiMessages) : preset === 'month_to_date' ? t('monthToDate', reportUiMessages) : t('custom', reportUiMessages)}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-end gap-4">
              {isSingleDateReport ? (
                <div>
                  <label className="block text-xs text-slate-500 mb-1">{t('date', reportUiMessages)}</label>
                  <input type="date" value={singleDate} onChange={(e) => { setSingleDate(e.target.value); setQuickDatePreset('custom') }} className="rounded border border-slate-300 px-3 py-2 text-slate-800" />
                </div>
              ) : (
                <>
                  <div>
                    <label className="block text-xs text-slate-500 mb-1">{t('from', reportUiMessages)}</label>
                    <input type="date" value={fromDate} onChange={(e) => { setFromDate(e.target.value); setQuickDatePreset('custom') }} className="rounded border border-slate-300 px-3 py-2 text-slate-800" />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-500 mb-1">{t('to', reportUiMessages)}</label>
                    <input type="date" value={toDate} onChange={(e) => { setToDate(e.target.value); setQuickDatePreset('custom') }} className="rounded border border-slate-300 px-3 py-2 text-slate-800" />
                  </div>
                </>
              )}
              <button type="button" onClick={runReport} disabled={loading} className={btnPrimary}>
                {loading ? t('loading', reportUiMessages) : t('runReport', reportUiMessages)}
              </button>
            </div>
          </section>
          {summary && (
            <div className="rounded-lg border border-slate-200 bg-white p-4 mb-4 flex flex-wrap gap-6">
              {summary.totalCash != null && <span className="text-slate-700">{t('totalCash', reportUiMessages)}: <strong>{Number(summary.totalCash).toFixed(2)} EGP</strong></span>}
              {summary.totalInstaPay != null && <span className="text-slate-700">{t('totalInstaPay', reportUiMessages)}: <strong>{Number(summary.totalInstaPay).toFixed(2)} EGP</strong></span>}
              {summary.totalSmartWallet != null && <span className="text-slate-700">{t('totalSmartWallet', reportUiMessages)}: <strong>{Number(summary.totalSmartWallet).toFixed(2)} EGP</strong></span>}
              {summary.total_in != null && <span className="text-slate-700">{t('totalIn', reportUiMessages)}: <strong>{Number(summary.total_in).toFixed(2)} EGP</strong></span>}
              {summary.total_out != null && <span className="text-slate-700">{t('totalOut', reportUiMessages)}: <strong>{Number(summary.total_out).toFixed(2)} EGP</strong></span>}
              {summary.net != null && <span className="text-slate-700">{t('net', reportUiMessages)}: <strong>{Number(summary.net).toFixed(2)} EGP</strong></span>}
            </div>
          )}
          <section className="rounded-lg border border-slate-200 bg-white p-4 flex-1 overflow-auto">
            <div className="flex items-center justify-between mb-2">
              <h2 className="text-sm font-semibold text-slate-700">{t('results', reportUiMessages)}</h2>
              {rows.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    try {
                      const ws = XLSX.utils.json_to_sheet(rows as Record<string, unknown>[])
                      const wb = XLSX.utils.book_new()
                      XLSX.utils.book_append_sheet(wb, ws, 'Report')
                      const filename = report === 'daily_cash' ? `report-${report}-${singleDate}.xlsx` : `report-${report}-${fromDate}-${toDate}.xlsx`
                      XLSX.writeFile(wb, filename)
                      toast.success(t('exportedToast', reportUiMessages))
                    } catch (e) {
                      toast.error(e instanceof Error ? e.message : t('exportFailedToast', reportUiMessages))
                    }
                  }}
                  className={btnSecondary}
                >
                  {t('exportXlsx', reportUiMessages)}
                </button>
              )}
            </div>
            {rows.length === 0 && !loading && <p className="text-sm text-slate-500">{t('selectReportHint', reportUiMessages)}</p>}
            {rows.length > 0 && (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm text-slate-800 border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200">
                      {columns.map((col) => (
                        <th key={col} className="pb-2 pr-4 font-medium whitespace-nowrap">{reportColumnHeader(col, t)}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row, i) => (
                      <tr key={i} className="border-b border-slate-100">
                        {columns.map((col) => {
                          const val = (row as Record<string, unknown>)[col]
                          const display = typeof val === 'number' && (col.includes('total') || col.includes('amount') || col.includes('revenue') || col.includes('price') || col.includes('paid') || col.includes('cash') || col.includes('instapay') || col.includes('wallet') || col.includes('value'))
                            ? Number(val).toFixed(2)
                            : String(val ?? '')
                          return <td key={col} className="py-2 pr-4">{display}</td>
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}

      {/* --- Settlements --- */}
      {activeTab === 'settlements' && (
        <section className="rounded-lg border border-slate-200 bg-white p-4">
          <h2 className="text-sm font-semibold text-slate-700 mb-3">{t('settlementDashboard', adminUiMessages)}</h2>
          <div className="mb-3">
            <SearchInput value={settlementSearchQuery} onChange={setSettlementSearchQuery} placeholder={t('settlementSearchPlaceholder', adminUiMessages)} />
          </div>
          <div className="flex flex-wrap items-end gap-4 mb-4 p-3 bg-slate-50 rounded">
            <div>
              <label className="block text-xs text-slate-500 mb-1">{t('colDoctor', adminUiMessages)}</label>
              <select
                value={settlementDoctorId === '' ? '' : settlementDoctorId}
                onChange={(e) => setSettlementDoctorId(e.target.value === '' ? '' : Number(e.target.value))}
                className="rounded border border-slate-300 px-3 py-2 text-slate-800"
              >
                <option value="">{t('select', adminUiMessages)}</option>
                {doctors.filter((d) => d.active === 1).map((d) => (
                  <option key={d.id} value={d.id}>{d.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs text-slate-500 mb-1">{t('periodStart', adminUiMessages)}</label>
              <input type="date" value={settlementPeriodStart} onChange={(e) => setSettlementPeriodStart(e.target.value)} className="rounded border border-slate-300 px-3 py-2 text-slate-800" />
            </div>
            <div>
              <label className="block text-xs text-slate-500 mb-1">{t('periodEnd', adminUiMessages)}</label>
              <input type="date" value={settlementPeriodEnd} onChange={(e) => setSettlementPeriodEnd(e.target.value)} className="rounded border border-slate-300 px-3 py-2 text-slate-800" />
            </div>
            <button type="button" onClick={generateSettlement} disabled={settlementGenerating} className={btnPrimary}>
              {settlementGenerating ? t('generating', adminUiMessages) : t('generateSettlement', adminUiMessages)}
            </button>
          </div>
          <p className="text-xs text-slate-500 mb-2">{t('settlementHistoryHint', adminUiMessages)}</p>
          {settlementListLoading ? (
            <p className="text-slate-500">{t('loadingEllipsis', adminUiMessages)}</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm text-slate-800 border-collapse">
                <thead>
                  <tr className="border-b border-slate-200">
                    <th className="pb-2 pr-4 font-medium">{t('colId', adminUiMessages)}</th>
                    <th className="pb-2 pr-4 font-medium">{t('colDoctor', adminUiMessages)}</th>
                    <th className="pb-2 pr-4 font-medium">{t('colPeriod', adminUiMessages)}</th>
                    <th className="pb-2 pr-4 font-medium">{t('colCommission', adminUiMessages)}</th>
                    <th className="pb-2 pr-4 font-medium">{t('colAdjustment', adminUiMessages)}</th>
                    <th className="pb-2 pr-4 font-medium">{t('colNetPaid', adminUiMessages)}</th>
                    <th className="pb-2 pr-4 font-medium">{t('colStatus', adminUiMessages)}</th>
                    <th className="pb-2 font-medium">{t('colActions', adminUiMessages)}</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredSettlementList.map((row) => (
                    <tr key={row.settlement_id} className="border-b border-slate-100">
                      <td className="py-2 pr-4">{row.settlement_id}</td>
                      <td className="py-2 pr-4">{row.doctor_name}</td>
                      <td className="py-2 pr-4">{row.period_start} → {row.period_end}</td>
                      <td className="py-2 pr-4">{Number(row.total_commission).toFixed(2)}</td>
                      <td className="py-2 pr-4">{Number(row.adjustment_amount).toFixed(2)}</td>
                      <td className="py-2 pr-4">{Number(row.net_paid).toFixed(2)} EGP</td>
                      <td className="py-2 pr-4">{row.status}</td>
                      <td className="py-2 flex gap-2 flex-wrap">
                        {row.status === 'draft' && (
                          <button type="button" onClick={() => finalizeSettlement(row.settlement_id)} className={btnPrimary}>{t('finalize', adminUiMessages)}</button>
                        )}
                        {row.status === 'finalized' && (
                          <button type="button" onClick={() => paySettlement(row.settlement_id)} className={btnPrimary}>{t('markAsPaid', adminUiMessages)}</button>
                        )}
                        {row.status === 'paid' && <span className="text-emerald-600 text-xs">{t('paid', adminUiMessages)}</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {!settlementListLoading && settlementList.length === 0 && (
            <p className="mt-2 text-sm text-slate-500">{t('noSettlements', adminUiMessages)}</p>
          )}
        </section>
      )}

      {/* --- Audit Log --- */}
      {activeTab === 'audit' && (
        <section className="rounded-lg border border-slate-200 bg-white p-4">
          <AuditLogViewer />
        </section>
      )}

      {/* --- Configuration: Payment Methods --- */}
      {activeTab === 'configuration' && (
        <section className="rounded-lg border border-slate-200 bg-white p-4">
          <h2 className="text-sm font-semibold text-slate-700 mb-3">{t('paymentMethodsTitle', adminUiMessages)}</h2>
          <p className="text-xs text-slate-500 mb-3">{t('paymentMethodsIntro', adminUiMessages)}</p>
          <div className="flex justify-end mb-3">
            <button
              type="button"
              onClick={() => {
                setPaymentMethodModal('add')
                setPaymentMethodName('')
                setPaymentMethodType('cash')
                setPaymentMethodReceivingNumber('')
                setPaymentMethodEditId(null)
              }}
              className={btnPrimary}
            >
              {t('addPaymentMethod', adminUiMessages)}
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm text-slate-800 border-collapse">
              <thead>
                <tr className="border-b border-slate-200">
                  <th className="pb-2 pr-4 font-medium">{t('colName', adminUiMessages)}</th>
                  <th className="pb-2 pr-4 font-medium">{t('colType', adminUiMessages)}</th>
                  <th className="pb-2 pr-4 font-medium">{t('receivingNumber', adminUiMessages)}</th>
                  <th className="pb-2 pr-4 font-medium">{t('colActive', adminUiMessages)}</th>
                  <th className="pb-2 pr-4 font-medium">{t('colActions', adminUiMessages)}</th>
                </tr>
              </thead>
              <tbody>
                {paymentMethods.map((row) => (
                  <tr key={row.id} className="border-b border-slate-100">
                    <td className="py-2 pr-4">{row.name}</td>
                    <td className="py-2 pr-4">{row.type}</td>
                    <td className="py-2 pr-4">{row.receiving_number ?? '—'}</td>
                    <td className="py-2 pr-4">{row.active === 1 ? t('yes', adminUiMessages) : t('no', adminUiMessages)}</td>
                    <td className="py-2 pr-4 flex gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setPaymentMethodEditId(row.id)
                          setPaymentMethodModal('edit')
                          setPaymentMethodName(row.name)
                          setPaymentMethodType(row.type)
                          setPaymentMethodReceivingNumber(row.receiving_number ?? '')
                        }}
                        className="text-blue-600 hover:underline text-xs"
                      >
                        {t('edit', adminUiMessages)}
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          const res = await window.api.setPaymentMethodActive(row.id, row.active !== 1)
                          if (res && 'error' in res) toast.error((res as { error: string }).error)
                          else { toast.success(row.active === 1 ? 'Deactivated' : 'Activated'); loadPaymentMethods() }
                        }}
                        className="text-slate-600 hover:underline text-xs"
                      >
                        {row.active === 1 ? t('deactivate', adminUiMessages) : t('activate', adminUiMessages)}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {paymentMethodModal && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
              <div className="w-full max-w-md rounded-lg bg-white p-6 shadow-xl">
                <h3 className="text-lg font-semibold text-slate-900">{paymentMethodModal === 'add' ? t('addPaymentMethodTitle', adminUiMessages) : t('editPaymentMethodTitle', adminUiMessages)}</h3>
                <div className="mt-3 space-y-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700">{t('colName', adminUiMessages)}</label>
                    <input
                      type="text"
                      value={paymentMethodName}
                      onChange={(e) => setPaymentMethodName(e.target.value)}
                      placeholder={t('namePlaceholderCash', adminUiMessages)}
                      className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-slate-800"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700">{t('colType', adminUiMessages)}</label>
                    <select
                      value={paymentMethodType}
                      onChange={(e) => setPaymentMethodType(e.target.value)}
                      className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-slate-800"
                    >
                      <option value="cash">cash</option>
                      <option value="card">card</option>
                      <option value="instapay">instapay</option>
                      <option value="wallet">wallet</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700">{t('receivingNumberOptional', adminUiMessages)}</label>
                    <input
                      type="text"
                      value={paymentMethodReceivingNumber}
                      onChange={(e) => setPaymentMethodReceivingNumber(e.target.value)}
                      placeholder={t('receivingPlaceholder', adminUiMessages)}
                      className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-slate-800"
                    />
                  </div>
                </div>
                <div className="mt-4 flex gap-2 justify-end">
                  <button type="button" onClick={() => setPaymentMethodModal(null)} className="rounded-md border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">
                    {t('cancel', adminUiMessages)}
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      if (!paymentMethodName.trim()) { toast.error('Name is required'); return }
                      if (paymentMethodModal === 'add') {
                        const res = await window.api.createPaymentMethod({
                          name: paymentMethodName.trim(),
                          type: paymentMethodType,
                          receiving_number: paymentMethodReceivingNumber.trim() || undefined,
                        })
                        if (res && 'error' in res) toast.error(res.error)
                        else { toast.success('Added'); setPaymentMethodModal(null); loadPaymentMethods() }
                      } else if (paymentMethodEditId != null) {
                        const res = await window.api.updatePaymentMethod(paymentMethodEditId, {
                          name: paymentMethodName.trim(),
                          type: paymentMethodType,
                          receiving_number: paymentMethodReceivingNumber.trim() || undefined,
                        })
                        if (res && 'error' in res) toast.error(res.error)
                        else { toast.success('Updated'); setPaymentMethodModal(null); loadPaymentMethods() }
                      }
                    }}
                    className={btnPrimary}
                  >
                    {paymentMethodModal === 'add' ? t('create', adminUiMessages) : t('save', adminUiMessages)}
                  </button>
                </div>
              </div>
            </div>
          )}
        </section>
      )}

      {/* --- Accounting: Shifts + Petty Cash --- */}
      {activeTab === 'accounting' && (
        <section className="rounded-lg border border-slate-200 bg-white p-4">
          <h2 className="text-sm font-semibold text-slate-700 mb-3">{t('accountingTitle', adminUiMessages)}</h2>
          <div className="flex flex-wrap gap-4 mb-4 items-center">
            <label className="text-xs text-slate-600">{t('labelFrom', adminUiMessages)}</label>
            <input type="date" value={accountingFrom} onChange={(e) => setAccountingFrom(e.target.value)} className="rounded border border-slate-300 px-2 py-1 text-sm" />
            <label className="text-xs text-slate-600">{t('labelTo', adminUiMessages)}</label>
            <input type="date" value={accountingTo} onChange={(e) => setAccountingTo(e.target.value)} className="rounded border border-slate-300 px-2 py-1 text-sm" />
            <button type="button" onClick={loadAccounting} className={btnPrimary}>{t('apply', adminUiMessages)}</button>
          </div>
          <h3 className="text-xs font-semibold text-slate-600 mt-4 mb-2">{t('shiftsHeading', adminUiMessages)}</h3>
          <div className="overflow-x-auto mb-6">
            <table className="w-full text-left text-sm border-collapse">
              <thead>
                <tr className="border-b border-slate-200">
                  <th className="pb-2 pr-2 font-medium">{t('colId', adminUiMessages)}</th>
                  <th className="pb-2 pr-2 font-medium">{t('opened', adminUiMessages)}</th>
                  <th className="pb-2 pr-2 font-medium">{t('closed', adminUiMessages)}</th>
                  <th className="pb-2 pr-2 font-medium">{t('openedBy', adminUiMessages)}</th>
                  <th className="pb-2 pr-2 font-medium">{t('expected', adminUiMessages)}</th>
                  <th className="pb-2 pr-2 font-medium">{t('counted', adminUiMessages)}</th>
                  <th className="pb-2 pr-2 font-medium">{t('difference', adminUiMessages)}</th>
                  <th className="pb-2 pr-2 font-medium">{t('colStatus', adminUiMessages)}</th>
                  <th className="pb-2 pr-2 font-medium">{t('details', adminUiMessages)}</th>
                </tr>
              </thead>
              <tbody>
                {shiftsList.map((row) => (
                  <tr key={row.id} className="border-b border-slate-100">
                    <td className="py-1 pr-2">{row.id}</td>
                    <td className="py-1 pr-2">{row.opened_at ? new Date(row.opened_at).toLocaleString() : '—'}</td>
                    <td className="py-1 pr-2">{row.closed_at ? new Date(row.closed_at).toLocaleString() : '—'}</td>
                    <td className="py-1 pr-2">{row.opened_by_username ?? '—'}</td>
                    <td className="py-1 pr-2">{row.closing_cash_expected != null ? Number(row.closing_cash_expected).toFixed(2) : '—'}</td>
                    <td className="py-1 pr-2">{row.closing_cash_counted != null ? Number(row.closing_cash_counted).toFixed(2) : '—'}</td>
                    <td className="py-1 pr-2">{row.difference_amount != null ? Number(row.difference_amount).toFixed(2) : '—'}</td>
                    <td className="py-1 pr-2">{row.status}</td>
                    <td className="py-1 pr-2">
                      <button type="button" onClick={() => setShiftDetailsId(row.id)} className="text-blue-600 hover:underline text-xs">{t('view', adminUiMessages)}</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <h3 className="text-xs font-semibold text-slate-600 mt-4 mb-2">{t('pettyCashHeading', adminUiMessages)}</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm border-collapse">
              <thead>
                <tr className="border-b border-slate-200">
                  <th className="pb-2 pr-2 font-medium">{t('colId', adminUiMessages)}</th>
                  <th className="pb-2 pr-2 font-medium">{t('colShiftId', adminUiMessages)}</th>
                  <th className="pb-2 pr-2 font-medium">{t('colDate', adminUiMessages)}</th>
                  <th className="pb-2 pr-2 font-medium">{t('colDirection', adminUiMessages)}</th>
                  <th className="pb-2 pr-2 font-medium">{t('colAmount', adminUiMessages)}</th>
                  <th className="pb-2 pr-2 font-medium">{t('colDescription', adminUiMessages)}</th>
                </tr>
              </thead>
              <tbody>
                {pettyCashList.map((row) => (
                  <tr key={row.id} className="border-b border-slate-100">
                    <td className="py-1 pr-2">{row.id}</td>
                    <td className="py-1 pr-2">{row.shift_id}</td>
                    <td className="py-1 pr-2">{row.created_at ? new Date(row.created_at).toLocaleString() : '—'}</td>
                    <td className="py-1 pr-2">{row.direction}</td>
                    <td className="py-1 pr-2">{Number(row.amount).toFixed(2)}</td>
                    <td className="py-1 pr-2">{row.description ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {shiftDetailsId != null && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
              <div className="w-full max-w-md rounded-lg bg-white p-6 shadow-xl">
                <h3 className="text-lg font-semibold text-slate-900">{t('shiftDetailsPrefix', adminUiMessages)}{shiftDetailsId}{t('shiftDetailsSuffix', adminUiMessages)}</h3>
                {(() => {
                  const shift = shiftsList.find((s) => s.id === shiftDetailsId)
                  if (!shift) return <p className="mt-2 text-sm text-slate-500">{t('noData', adminUiMessages)}</p>
                  return (
                    <div className="mt-3 space-y-1 text-sm text-slate-700">
                      <p>{t('shiftOpenedLabel', adminUiMessages)} {new Date(shift.opened_at).toLocaleString()}</p>
                      <p>{t('shiftClosedLabel', adminUiMessages)} {shift.closed_at ? new Date(shift.closed_at).toLocaleString() : '—'}</p>
                      <p>{t('shiftOpenedByLabel', adminUiMessages)} {shift.opened_by_username ?? '—'}</p>
                      <p>{t('openingCash', adminUiMessages)} {Number(shift.opening_cash).toFixed(2)} EGP</p>
                      <p>{t('expectedLabel', adminUiMessages)} {shift.closing_cash_expected != null ? Number(shift.closing_cash_expected).toFixed(2) : '—'} EGP</p>
                      <p>{t('countedLabel', adminUiMessages)} {shift.closing_cash_counted != null ? Number(shift.closing_cash_counted).toFixed(2) : '—'} EGP</p>
                      <p>{t('differenceLabel', adminUiMessages)} {shift.difference_amount != null ? Number(shift.difference_amount).toFixed(2) : '—'} EGP</p>
                      <p>{t('statusLabel', adminUiMessages)} {shift.status}</p>
                    </div>
                  )
                })()}
                <div className="mt-4">
                  <button type="button" onClick={() => setShiftDetailsId(null)} className={btnPrimary}>{t('close', adminUiMessages)}</button>
                </div>
              </div>
            </div>
          )}
        </section>
      )}

      {/* --- System / Backup & Restore --- */}
      {activeTab === 'system' && (
        <section className="rounded-lg border border-slate-200 bg-white p-4">
          <h2 className="text-sm font-semibold text-slate-700 mb-3">{t('systemConfigTitle', adminUiMessages)}</h2>
          {!FEATURE_WALLET && (
            <p className="mb-4 text-xs text-slate-500 rounded border border-slate-200 bg-slate-50 px-3 py-2">{t('walletMvpNote', adminUiMessages)}</p>
          )}
          <div className="mb-4 rounded border border-slate-200 bg-slate-50 p-4">
            <h3 className="text-sm font-semibold text-slate-800 mb-2">{t('clinicReceiptBlock', adminUiMessages)}</h3>
            {systemConfigLoading ? (
              <p className="text-xs text-slate-500">{t('loadingConfig', adminUiMessages)}</p>
            ) : (
              <div className="grid gap-3 md:grid-cols-2 text-sm">
                <div>
                  <label className="block text-xs text-slate-500 mb-1">{t('clinicName', adminUiMessages)}</label>
                  <input
                    type="text"
                    value={systemConfigDraft.clinic_name ?? ''}
                    onChange={(e) => setSystemConfigDraft((prev) => ({ ...prev, clinic_name: e.target.value }))}
                    className="w-full rounded border border-slate-300 px-3 py-1.5 text-slate-800"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-500 mb-1">{t('receiptHeader', adminUiMessages)}</label>
                  <input
                    type="text"
                    value={systemConfigDraft.receipt_header_text ?? ''}
                    onChange={(e) => setSystemConfigDraft((prev) => ({ ...prev, receipt_header_text: e.target.value }))}
                    className="w-full rounded border border-slate-300 px-3 py-1.5 text-slate-800"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-500 mb-1">{t('clinicPhone', adminUiMessages)}</label>
                  <input
                    type="text"
                    value={systemConfigDraft.clinic_phone ?? ''}
                    onChange={(e) => setSystemConfigDraft((prev) => ({ ...prev, clinic_phone: e.target.value }))}
                    className="w-full rounded border border-slate-300 px-3 py-1.5 text-slate-800"
                  />
                </div>
                <div className="md:col-span-2">
                  <label className="block text-xs text-slate-500 mb-1">{t('clinicAddress', adminUiMessages)}</label>
                  <input
                    type="text"
                    value={systemConfigDraft.clinic_address ?? ''}
                    onChange={(e) => setSystemConfigDraft((prev) => ({ ...prev, clinic_address: e.target.value }))}
                    className="w-full rounded border border-slate-300 px-3 py-1.5 text-slate-800"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-500 mb-1">{t('currencySymbol', adminUiMessages)}</label>
                  <input
                    type="text"
                    value={systemConfigDraft.currency_symbol ?? ''}
                    onChange={(e) => setSystemConfigDraft((prev) => ({ ...prev, currency_symbol: e.target.value }))}
                    className="w-full rounded border border-slate-300 px-3 py-1.5 text-slate-800"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-500 mb-1">{t('defaultShiftOpening', adminUiMessages)}</label>
                  <input
                    type="number"
                    min={0}
                    step={0.01}
                    value={systemConfigDraft.default_shift_opening_balance ?? 0}
                    onChange={(e) =>
                      setSystemConfigDraft((prev) => ({
                        ...prev,
                        default_shift_opening_balance: Number.isNaN(Number(e.target.value))
                          ? 0
                          : Number(e.target.value),
                      }))
                    }
                    className="w-full rounded border border-slate-300 px-3 py-1.5 text-slate-800"
                  />
                </div>
                <div className="md:col-span-2">
                  <label className="block text-xs text-slate-500 mb-1">{t('receiptFooter', adminUiMessages)}</label>
                  <textarea
                    rows={2}
                    value={systemConfigDraft.receipt_footer_text ?? ''}
                    onChange={(e) => setSystemConfigDraft((prev) => ({ ...prev, receipt_footer_text: e.target.value }))}
                    className="w-full rounded border border-slate-300 px-3 py-1.5 text-slate-800"
                  />
                </div>
              </div>
            )}
            <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs text-slate-600">
                <span className="font-semibold">{t('printerLine', adminUiMessages)}</span>{' '}
                <span>
                  {t('paperWidth', adminUiMessages)} {printerSettingsDraft.paper_width ?? '80mm'} · {t('fontScale', adminUiMessages)}{' '}
                  {(printerSettingsDraft.font_scale ?? 1).toFixed(2)} · {t('preview', adminUiMessages)}{' '}
                  {printerSettingsDraft.print_preview_enabled ? t('enabled', adminUiMessages) : t('disabled', adminUiMessages)}
                </span>
              </div>
              <button
                type="button"
                className={btnPrimary}
                disabled={systemConfigLoading}
                onClick={async () => {
                  try {
                    const [cfgRes, printerRes] = await Promise.all([
                      window.api.updateSystemConfiguration(systemConfigDraft),
                      window.api.updateSystemPrinterSettings(printerSettingsDraft),
                    ])
                    if (cfgRes && 'error' in cfgRes) {
                      toast.error(cfgRes.error)
                      return
                    }
                    if (printerRes && 'error' in printerRes) {
                      toast.error(printerRes.error)
                      return
                    }
                    toast.success('Configuration saved')
                    loadSystemConfig()
                  } catch (e) {
                    toast.error(e instanceof Error ? e.message : 'Failed to save configuration')
                  }
                }}
              >
                {t('saveConfiguration', adminUiMessages)}
              </button>
            </div>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <div className="rounded border border-slate-200 p-4">
              <h3 className="text-sm font-semibold text-slate-800 mb-2">{t('databaseBackup', adminUiMessages)}</h3>
              <p className="text-xs text-slate-500 mb-3">
                {t('databaseBackupIntro', adminUiMessages)}
              </p>
              <button
                type="button"
                className={btnPrimary}
                onClick={async () => {
                  try {
                    const res = await window.api.backupNow()
                    if (res && 'error' in res && res.error) {
                      toast.error(res.error)
                    } else {
                      toast.success('Backup created')
                      loadBackupMetadata()
                    }
                  } catch (e) {
                    toast.error(e instanceof Error ? e.message : 'Backup failed')
                  }
                }}
              >
                {t('createManualBackup', adminUiMessages)}
              </button>
              <div className="mt-3 text-xs text-slate-600">
                {backupMetaLoading && <p>{t('loadingBackupList', adminUiMessages)}</p>}
                {!backupMetaLoading && backupMeta && (
                  <>
                    <p className="mb-1">
                      {t('locationLabel', adminUiMessages)} <span className="font-mono break-all">{backupMeta.directory}</span>
                    </p>
                    <p className="mb-1">
                      {t('storedBackups', adminUiMessages)} <strong>{backupMeta.backups.length}</strong> {t('keepsLast10', adminUiMessages)}
                    </p>
                    {backupMeta.backups.length > 0 && (
                      <p className="mb-1">
                        {t('latestLabel', adminUiMessages)} {backupMeta.backups[0].file}
                      </p>
                    )}
                  </>
                )}
              </div>
            </div>

            <div className="rounded border border-slate-200 p-4">
              <h3 className="text-sm font-semibold text-slate-800 mb-2">{t('restoreTitle', adminUiMessages)}</h3>
              <p className="text-xs text-slate-500 mb-3">
                {t('restoreIntro', adminUiMessages)}
              </p>
              <div className="flex flex-col gap-2 text-sm">
                <button
                  type="button"
                  className={btnSecondary}
                  onClick={async () => {
                    try {
                      const res = await window.api.backupSelectFile()
                      if (res && !res.canceled && 'path' in res) {
                        setSelectedBackupPath(res.path)
                        setBackupValidation(null)
                      }
                    } catch (e) {
                      toast.error(e instanceof Error ? e.message : 'File dialog failed')
                    }
                  }}
                >
                  {t('selectBackupFile', adminUiMessages)}
                </button>
                {selectedBackupPath && (
                  <p className="text-xs text-slate-600 break-all">
                    {t('selectedLabel', adminUiMessages)} <span className="font-mono">{selectedBackupPath}</span>
                  </p>
                )}
                <div className="flex gap-2 mt-2">
                  <button
                    type="button"
                    className={btnSecondary}
                    disabled={!selectedBackupPath}
                    onClick={async () => {
                      if (!selectedBackupPath) return
                      try {
                        const res = await window.api.backupValidate(selectedBackupPath)
                        if (res.valid) {
                          setBackupValidation({ valid: true })
                          toast.success('Backup is valid')
                        } else {
                          setBackupValidation({ valid: false, error: res.error })
                          toast.error(res.error)
                        }
                      } catch (e) {
                        const msg = e instanceof Error ? e.message : 'Validation failed'
                        setBackupValidation({ valid: false, error: msg })
                        toast.error(msg)
                      }
                    }}
                  >
                    {t('validateBackup', adminUiMessages)}
                  </button>
                  <button
                    type="button"
                    className={btnDanger}
                    disabled={!selectedBackupPath || !backupValidation || !backupValidation.valid || restoringBackup}
                    onClick={async () => {
                      if (!selectedBackupPath || !backupValidation?.valid) return
                      if (!window.confirm(t('confirmRestore', adminUiMessages))) return
                      setRestoringBackup(true)
                      try {
                        const res = await window.api.backupRestore(selectedBackupPath)
                        if (res && 'error' in res && !res.success) {
                          toast.error(res.error)
                        } else {
                          toast.success('Restore started. The app will restart.')
                        }
                      } catch (e) {
                        toast.error(e instanceof Error ? e.message : 'Restore failed')
                      } finally {
                        setRestoringBackup(false)
                      }
                    }}
                  >
                    {t('restoreFromBackup', adminUiMessages)}
                  </button>
                </div>
                {backupValidation && (
                  <p className={`mt-1 text-xs ${backupValidation.valid ? 'text-emerald-700' : 'text-rose-700'}`}>
                    {backupValidation.valid
                      ? t('backupValidMsg', adminUiMessages)
                      : `${t('backupInvalidPrefix', adminUiMessages)} ${backupValidation.error ?? t('unknownError', adminUiMessages)}`}
                  </p>
                )}
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Specialty modal */}
      {specialtyModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50" onClick={() => setSpecialtyModal(null)}>
          <div className="bg-white rounded-lg p-4 w-full max-w-sm shadow-xl text-slate-800" onClick={(e) => e.stopPropagation()}>
            <h3 className="font-semibold mb-3">{specialtyModal === 'add' ? t('addSpecialtyTitle', adminUiMessages) : t('editSpecialtyTitle', adminUiMessages)}</h3>
            <label className="block text-xs text-slate-500 mb-1">{t('colName', adminUiMessages)}</label>
            <input type="text" value={specialtyName} onChange={(e) => setSpecialtyName(e.target.value)} className="w-full rounded border border-slate-300 px-3 py-2 mb-4" />
            <div className="flex gap-2 justify-end">
              <button type="button" onClick={() => setSpecialtyModal(null)} className={btnSecondary}>{t('cancel', adminUiMessages)}</button>
              <button type="button" onClick={saveSpecialty} className={btnPrimary}>{t('save', adminUiMessages)}</button>
            </div>
          </div>
        </div>
      )}

      {/* Doctor modal */}
      {doctorModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50" onClick={() => setDoctorModal(null)}>
          <div className="bg-white rounded-lg p-4 w-full max-w-sm shadow-xl text-slate-800" onClick={(e) => e.stopPropagation()}>
            <h3 className="font-semibold mb-3">{doctorModal === 'add' ? t('addDoctorTitle', adminUiMessages) : t('editDoctorTitle', adminUiMessages)}</h3>
            <label className="block text-xs text-slate-500 mb-1">{t('colName', adminUiMessages)}</label>
            <input type="text" value={doctorName} onChange={(e) => setDoctorName(e.target.value)} className="w-full rounded border border-slate-300 px-3 py-2 mb-2" />
            <label className="block text-xs text-slate-500 mb-1">{t('colSpecialty', adminUiMessages)}</label>
            <select value={doctorSpecialtyId === '' ? '' : doctorSpecialtyId} onChange={(e) => setDoctorSpecialtyId(e.target.value === '' ? '' : Number(e.target.value))} className="w-full rounded border border-slate-300 px-3 py-2 mb-2">
              {specialties.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
            {doctorModal === 'edit' && (
              <>
                <label className="block text-xs text-slate-500 mb-1 mt-2">{t('commissionType', adminUiMessages)}</label>
                <select value={doctorCommissionType} onChange={(e) => setDoctorCommissionType(e.target.value as 'percentage' | 'fixed')} className="w-full rounded border border-slate-300 px-3 py-2 mb-2">
                  <option value="percentage">{t('commissionPct', adminUiMessages)}</option>
                  <option value="fixed">{t('commissionFixed', adminUiMessages)}</option>
                </select>
                <label className="block text-xs text-slate-500 mb-1">
                  {doctorCommissionType === 'percentage' ? t('commissionValuePct', adminUiMessages) : t('commissionValueFixed', adminUiMessages)}
                </label>
                <input type="number" min={0} max={doctorCommissionType === 'percentage' ? 100 : undefined} step={0.01} value={doctorCommissionValue} onChange={(e) => setDoctorCommissionValue(e.target.value)} className="w-full rounded border border-slate-300 px-3 py-2 mb-2" />
              </>
            )}
            <div className="flex gap-2 justify-end mt-4">
              <button type="button" onClick={() => setDoctorModal(null)} className={btnSecondary}>{t('cancel', adminUiMessages)}</button>
              <button type="button" onClick={saveDoctor} className={btnPrimary}>{t('save', adminUiMessages)}</button>
            </div>
          </div>
        </div>
      )}

      {/* Service modal */}
      {serviceModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50" onClick={() => setServiceModal(null)}>
          <div className="bg-white rounded-lg p-4 w-full max-w-sm shadow-xl text-slate-800" onClick={(e) => e.stopPropagation()}>
            <h3 className="font-semibold mb-3">{serviceModal === 'add' ? t('addServiceTitle', adminUiMessages) : t('editServiceTitle', adminUiMessages)}</h3>
            <label className="block text-xs text-slate-500 mb-1">{t('colName', adminUiMessages)}</label>
            <input type="text" value={serviceName} onChange={(e) => setServiceName(e.target.value)} className="w-full rounded border border-slate-300 px-3 py-2 mb-2" />
            <label className="block text-xs text-slate-500 mb-1">{t('priceEgp', adminUiMessages)}</label>
            <input type="number" min={0} step={0.01} value={servicePrice} onChange={(e) => setServicePrice(e.target.value)} className="w-full rounded border border-slate-300 px-3 py-2 mb-2" />
            <label className="block text-xs text-slate-500 mb-1">{t('colSpecialty', adminUiMessages)}</label>
            <select value={serviceSpecialtyId === '' ? '' : serviceSpecialtyId} onChange={(e) => setServiceSpecialtyId(e.target.value === '' ? '' : Number(e.target.value))} className="w-full rounded border border-slate-300 px-3 py-2 mb-2">
              {specialties.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
            <label className="block text-xs text-slate-500 mb-1">{t('colDoctor', adminUiMessages)}</label>
            <select value={serviceDoctorId === '' ? '' : serviceDoctorId} onChange={(e) => setServiceDoctorId(e.target.value === '' ? '' : Number(e.target.value))} className="w-full rounded border border-slate-300 px-3 py-2 mb-4">
              {doctorsForService.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
            <div className="flex gap-2 justify-end">
              <button type="button" onClick={() => setServiceModal(null)} className={btnSecondary}>{t('cancel', adminUiMessages)}</button>
              <button type="button" onClick={saveService} className={btnPrimary}>{t('save', adminUiMessages)}</button>
            </div>
          </div>
        </div>
      )}

    </div>
  )
}
