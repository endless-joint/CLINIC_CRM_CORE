import { useEffect, useMemo, useRef, useState, useCallback } from 'react'
import toast from 'react-hot-toast'
import { appointmentService } from '../domain/services/appointmentService'
import RefundPatientModal from './RefundPatientModal'
import { useLocale } from '../locale/LocaleContext'

const visitMessages = {
  visitTitle: { en: 'Visit workflow — Appointment', ar: 'سير عمل الزيارة — موعد' },
  closeEsc: { en: 'ESC · Close', ar: 'ESC · إغلاق' },
  loadingInvoice: { en: 'Loading invoice...', ar: 'جاري تحميل الفاتورة…' },
  paidBadge: { en: 'PAID ✓', ar: 'مدفوع ✓' },
  totalLine: { en: 'Total', ar: 'الإجمالي' },
  printReceipt: { en: 'Print receipt', ar: 'طباعة الإيصال' },
  refund: { en: 'Refund', ar: 'استرداد' },
  closeVisit: { en: 'Close visit', ar: 'إغلاق الزيارة' },
  remainingLine: { en: 'Remaining', ar: 'المتبقي' },
  outstandingBanner: { en: 'Outstanding balance', ar: 'رصيد مستحق' },
  creditBanner: { en: 'Credit balance', ar: 'رصيد دائن' },
  paymentMethod: { en: 'Payment method', ar: 'طريقة الدفع' },
  amountEgp: { en: 'Amount (EGP)', ar: 'المبلغ (ج.م)' },
  mobileLabel: { en: 'Mobile (required for InstaPay / Smart Wallet)', ar: 'الجوال (مطلوب لإنستاباي / المحفظة)' },
  referenceOptional: { en: 'Reference (optional)', ar: 'مرجع (اختياري)' },
  fullCash: { en: 'Full Cash', ar: 'كامل نقداً' },
  fullCard: { en: 'Full Card', ar: 'كامل بالبطاقة' },
  fullInstaPay: { en: 'Full InstaPay', ar: 'كامل إنستاباي' },
  savingPayment: { en: 'Saving…', ar: 'جاري الحفظ…' },
  savePayment: { en: 'F10 · Record payment', ar: 'F10 · تسجيل الدفع' },
  loadFailedToast: { en: 'Failed to load visit billing data', ar: 'تعذر تحميل بيانات الفاتورة' },
  noRemainingToast: { en: 'No remaining balance to pay', ar: 'لا يوجد رصيد متبقي للدفع' },
  invoiceRequiredToast: { en: 'Invoice is required before taking payment', ar: 'الفاتورة مطلوبة قبل تسجيل الدفع' },
  noPaymentToast: { en: 'No payment taken for this visit', ar: 'لم يُسجَّل دفع لهذه الزيارة' },
  amountExceedsPrefix: { en: 'Amount cannot exceed remaining balance', ar: 'المبلغ لا يمكن أن يتجاوز الرصيد المتبقي' },
  mobileRequiredToast: { en: 'Mobile number is required for this payment method', ar: 'رقم الجوال مطلوب لهذه الطريقة' },
  paymentFailedToast: { en: 'Payment failed', ar: 'فشل تسجيل الدفع' },
  paymentRecordedToast: { en: 'Payment recorded', ar: 'تم تسجيل الدفع' },
  visitCompletedToast: { en: 'Visit marked as completed', ar: 'تم وضع علامة اكتمال على الزيارة' },
  visitPendingToast: { en: 'Visit marked as pending', ar: 'تم وضع الزيارة قيد الانتظار' },
  statusFailedToast: { en: 'Failed to update status', ar: 'تعذر تحديث الحالة' },
  cancelConfirm: { en: 'Cancel this appointment? Invoice will be zeroed according to clinic policy.', ar: 'إلغاء هذا الموعد؟ ستُصفَّر الفاتورة وفق سياسة العيادة.' },
  cancelSuccessToast: { en: 'Appointment cancelled', ar: 'تم إلغاء الموعد' },
  cancelFailedToast: { en: 'Failed to cancel appointment', ar: 'تعذر إلغاء الموعد' },
  createBillVisit: { en: 'Create & Bill Visit', ar: 'إنشاء الزيارة والفاتورة' },
  collectPaymentPartial: { en: 'Collect Payment (partial)', ar: 'تحصيل دفع (جزئي)' },
  collectPayment: { en: 'Collect Payment', ar: 'تحصيل الدفع' },
  reprintReceipt: { en: 'Reprint Receipt', ar: 'إعادة طباعة الإيصال' },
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

interface InvoiceDetailPayment {
  id: number
  amount: number
  payment_method: string
  payment_direction?: string
  payment_category?: string
  payment_mobile: string | null
  reference_number: string | null
  created_at: string
}

interface InvoiceDetailPayload {
  invoice: {
    invoice_id: number
    appointment_id: number
    patient_id?: number
    total: number
    discount: number
    final_total: number
    remaining_balance?: number
    payment_status?: string
    paid_balance?: number
    created_at: string
  }
  payments: InvoiceDetailPayment[]
  totals: { total_in: number; total_out: number; net_paid: number; remaining_balance: number }
  receipt_info?: {
    patient_name: string
    patient_mobile: string
    appointment_date: string
    doctor_name: string
    specialty_name: string
  }
}

interface AppointmentServiceRow {
  service_id: number
  service_name: string
  price: number
}

interface PatientLedgerEntry {
  date: string
  type: string
  invoice_id: number
  description: string
  amount: number
  running_balance: number
  payment_status?: string
}

interface ReceiptSystemConfig {
  clinic_name: string | null
  clinic_address: string | null
  clinic_phone: string | null
  receipt_header_text: string | null
  receipt_footer_text: string | null
  currency_symbol: string | null
}

interface PrinterSettings {
  paper_width: string | null
  font_scale: number | null
  print_preview_enabled: number
}

interface VisitWorkflowModalProps {
  appointment: AdminAppointmentRow
  onClose: () => void
  /** Optional callback to refresh parent appointment / invoice lists after changes. */
  onRefresh?: () => void
}

interface PatientContextSummary {
  outstandingBalance: number
  creditBalance: number
  lastVisitDate: string | null
}

export default function VisitWorkflowModal({ appointment, onClose, onRefresh }: VisitWorkflowModalProps) {
  const { t, direction } = useLocale()
  const [services, setServices] = useState<AppointmentServiceRow[]>([])
  const [servicesLoading, setServicesLoading] = useState(true)

  const [invoiceDetail, setInvoiceDetail] = useState<InvoiceDetailPayload | null>(null)
  const [invoiceLoading, setInvoiceLoading] = useState(true)

  const [patientContext, setPatientContext] = useState<PatientContextSummary | null>(null)
  const [patientContextLoading, setPatientContextLoading] = useState(true)

  const [systemConfig, setSystemConfig] = useState<ReceiptSystemConfig | null>(null)
  const [printerSettings, setPrinterSettings] = useState<PrinterSettings | null>(null)

  const [paymentMethod, setPaymentMethod] = useState<string>('Cash')
  const [paymentAmount, setPaymentAmount] = useState('')
  const [paymentMobile, setPaymentMobile] = useState('')
  const [paymentReference, setPaymentReference] = useState('')
  const [paymentSubmitting, setPaymentSubmitting] = useState(false)
  const [status, setStatus] = useState<string>(appointment.status)
  const [activePaymentMethods, setActivePaymentMethods] = useState<{ id: number; name: string; type: string; receiving_number: string | null }[]>([])
  const [refundModalOpen, setRefundModalOpen] = useState(false)

  const paymentAmountInputRef = useRef<HTMLInputElement | null>(null)

  const hasInvoice = appointment.invoice_id != null
  const isInvoicePaid = appointment.is_paid === 1
  const hasAnyPayment = appointment.total_paid > 0

  const visitQuickActionLabel = useMemo(() => {
    if (!hasInvoice) return t('createBillVisit', visitMessages)
    if (!isInvoicePaid) return hasAnyPayment ? t('collectPaymentPartial', visitMessages) : t('collectPayment', visitMessages)
    return t('reprintReceipt', visitMessages)
  }, [hasInvoice, isInvoicePaid, hasAnyPayment, t])

  const remainingFromAppointment = useMemo(() => {
    const remaining = appointment.final_total - appointment.total_paid
    return Number.isFinite(remaining) ? remaining : 0
  }, [appointment.final_total, appointment.total_paid])

  const remainingFromInvoice = invoiceDetail?.totals?.remaining_balance ?? invoiceDetail?.invoice?.remaining_balance

  const effectiveRemaining = useMemo(() => {
    if (typeof remainingFromInvoice === 'number' && Number.isFinite(remainingFromInvoice)) {
      return remainingFromInvoice
    }
    return remainingFromAppointment
  }, [remainingFromInvoice, remainingFromAppointment])
  const isAlreadyPaidState = hasInvoice && effectiveRemaining <= 0

  useEffect(() => {
    window.api.getActivePaymentMethods().then((list) => setActivePaymentMethods(Array.isArray(list) ? list : [])).catch(() => setActivePaymentMethods([]))
  }, [])

  // If payment method was deleted while modal open, fall back to first available
  const selectedPaymentMethod = activePaymentMethods.find((m) => m.name === paymentMethod)
  const paymentMethodDeleted = activePaymentMethods.length > 0 && !selectedPaymentMethod
  useEffect(() => {
    if (paymentMethodDeleted) {
      setPaymentMethod(activePaymentMethods[0]?.name ?? 'Cash')
    }
  }, [paymentMethodDeleted, activePaymentMethods])
  const paymentNeedsMobile = selectedPaymentMethod?.type === 'instapay' || selectedPaymentMethod?.type === 'wallet' || (!activePaymentMethods.length && (paymentMethod === 'InstaPay' || paymentMethod === 'Smart Wallet'))

  const loadInvoiceAndServices = useCallback(async () => {
    setInvoiceLoading(true)
    setServicesLoading(true)
    try {
      const [inv, svc] = await Promise.all([
        window.api.getInvoiceByAppointmentId(appointment.id),
        window.api.getAppointmentServices(appointment.id),
      ])
      setInvoiceDetail(inv ?? null)
      setServices(Array.isArray(svc) ? (svc as AppointmentServiceRow[]) : [])
    } catch (e) {
      console.error('VisitWorkflowModal load failed', e)
      setInvoiceDetail(null)
      setServices([])
      toast.error(t('loadFailedToast', visitMessages))
    } finally {
      setInvoiceLoading(false)
      setServicesLoading(false)
    }
  }, [appointment.id, t])

  const loadPatientContext = useCallback(async () => {
    setPatientContextLoading(true)
    try {
      const ledger = await window.api.getPatientLedger(appointment.patient_id)
      const list = Array.isArray(ledger) ? (ledger as PatientLedgerEntry[]) : []
      if (list.length === 0) {
        setPatientContext({
          outstandingBalance: 0,
          creditBalance: 0,
          lastVisitDate: null,
        })
      } else {
        const last = list[list.length - 1]
        const running = last.running_balance ?? 0
        const outstandingBalance = running > 0 ? running : 0
        const creditBalance = running < 0 ? Math.abs(running) : 0
        const lastVisitEntry = [...list].reverse().find((e) => e.type === 'invoice_created')
        setPatientContext({
          outstandingBalance,
          creditBalance,
          lastVisitDate: lastVisitEntry?.date ?? null,
        })
      }
    } catch {
      setPatientContext({
        outstandingBalance: 0,
        creditBalance: 0,
        lastVisitDate: null,
      })
    } finally {
      setPatientContextLoading(false)
    }
  }, [appointment.patient_id])

  const loadPrinterConfig = useCallback(async () => {
    try {
      const [cfg, printer] = await Promise.all([
        window.api.getSystemConfiguration(),
        window.api.getSystemPrinterSettings(),
      ])
      setSystemConfig(cfg as ReceiptSystemConfig | null)
      setPrinterSettings(printer as PrinterSettings | null)
    } catch {
      setSystemConfig(null)
      setPrinterSettings(null)
    }
  }, [])

  useEffect(() => {
    loadInvoiceAndServices()
    loadPatientContext()
    loadPrinterConfig()
  }, [loadInvoiceAndServices, loadPatientContext, loadPrinterConfig])

  useEffect(() => {
    if (!isAlreadyPaidState && paymentAmountInputRef.current) {
      paymentAmountInputRef.current.focus()
      paymentAmountInputRef.current.select()
    }
  }, [isAlreadyPaidState])

  useEffect(() => {
    if (!isAlreadyPaidState && effectiveRemaining > 0) {
      setPaymentAmount(effectiveRemaining.toFixed(2))
    }
  }, [effectiveRemaining, isAlreadyPaidState])

  const handleKeyDown = useCallback(
    (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        onClose()
        return
      }
      if (e.key === 'F10') {
        e.preventDefault()
        if (!isAlreadyPaidState) {
          void handleSubmitPayment()
        }
      }
    },
    [isAlreadyPaidState, onClose]
  )

  useEffect(() => {
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [handleKeyDown])

  const quickSetFullCash = () => {
    if (effectiveRemaining <= 0) {
      toast.error(t('noRemainingToast', visitMessages))
      return
    }
    setPaymentMethod('Cash')
    setPaymentAmount(effectiveRemaining.toFixed(2))
  }

  const quickSetFullCard = () => {
    if (effectiveRemaining <= 0) {
      toast.error(t('noRemainingToast', visitMessages))
      return
    }
    setPaymentMethod('Card')
    setPaymentAmount(effectiveRemaining.toFixed(2))
  }

  const quickSetFullInstaPay = () => {
    if (effectiveRemaining <= 0) {
      toast.error(t('noRemainingToast', visitMessages))
      return
    }
    setPaymentMethod('InstaPay')
    setPaymentAmount(effectiveRemaining.toFixed(2))
  }

  const quickSetFullWallet = () => {
    if (effectiveRemaining <= 0) {
      toast.error(t('noRemainingToast', visitMessages))
      return
    }
    setPaymentMethod('Smart Wallet')
    setPaymentAmount(effectiveRemaining.toFixed(2))
  }

  const quickSetCustomSplit = () => {
    setPaymentAmount('')
  }

  const handleSubmitPayment = async () => {
    if (!hasInvoice || !invoiceDetail) {
      toast.error(t('invoiceRequiredToast', visitMessages))
      return
    }
    const amountNum = Number.parseFloat(paymentAmount || '0') || 0
    if (amountNum <= 0) {
      toast.success(t('noPaymentToast', visitMessages))
      if (onRefresh) onRefresh()
      return
    }
    if (amountNum > effectiveRemaining + 0.0001) {
      toast.error(`${t('amountExceedsPrefix', visitMessages)} (${effectiveRemaining.toFixed(2)} EGP)`)
      return
    }
    if (paymentNeedsMobile && !paymentMobile.trim()) {
      toast.error(t('mobileRequiredToast', visitMessages))
      return
    }

    setPaymentSubmitting(true)
    try {
      const res = await window.api.createPayment({
        invoice_id: invoiceDetail.invoice.invoice_id,
        method: paymentMethod,
        amount: amountNum,
        payment_category: 'appointment_payment',
        mobile_number: paymentNeedsMobile ? paymentMobile.trim() : undefined,
        reference_number: paymentReference.trim() || undefined,
      })
      if (res && typeof res === 'object' && 'error' in res) {
        toast.error((res as { error?: string }).error ?? t('paymentFailedToast', visitMessages))
        return
      }
      toast.success(t('paymentRecordedToast', visitMessages))
      await loadInvoiceAndServices()
      if (onRefresh) onRefresh()
    } catch (e) {
      console.error(e)
      toast.error(e instanceof Error ? e.message : t('paymentFailedToast', visitMessages))
    } finally {
      setPaymentSubmitting(false)
    }
  }

  const handlePrintReceipt = () => {
    window.print()
  }

  const handleCloseVisit = () => {
    if (onRefresh) onRefresh()
    onClose()
  }

  const applyStatusUpdate = async (nextStatus: 'pending' | 'completed') => {
    try {
      const res = await window.api.setAppointmentWorkflowStatus({
        appointmentId: appointment.id,
        status: nextStatus,
      })
      if (res && 'error' in res) {
        toast.error((res as { error: string }).error)
        return
      }
      setStatus(nextStatus)
      toast.success(nextStatus === 'completed' ? t('visitCompletedToast', visitMessages) : t('visitPendingToast', visitMessages))
      if (onRefresh) onRefresh()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t('statusFailedToast', visitMessages))
    }
  }

  const handleCancelAppointment = async () => {
    if (!confirm(t('cancelConfirm', visitMessages))) return
    try {
      const res = await appointmentService.cancel(appointment.id)
      if (res && 'error' in res) {
        toast.error((res as { error: string }).error)
        return
      }
      toast.success(t('cancelSuccessToast', visitMessages))
      if (onRefresh) onRefresh()
      onClose()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t('cancelFailedToast', visitMessages))
    }
  }

  const clinicName =
    (systemConfig?.clinic_name && systemConfig.clinic_name.trim()) || 'اسم العيادة'
  const clinicAddress =
    (systemConfig?.clinic_address && systemConfig.clinic_address.trim()) || 'العنوان'
  const clinicPhone =
    (systemConfig?.clinic_phone && systemConfig.clinic_phone.trim()) || 'رقم الهاتف'
  const currencySymbol =
    (systemConfig?.currency_symbol && systemConfig.currency_symbol.trim()) || 'EGP'
  const receiptFooter =
    (systemConfig?.receipt_footer_text && systemConfig.receipt_footer_text.trim()) || 'شكراً لزيارتكم'
  const paperWidth =
    (printerSettings?.paper_width && printerSettings.paper_width.trim()) || '80mm'
  const fontScale =
    printerSettings?.font_scale && Number.isFinite(printerSettings.font_scale)
      ? printerSettings.font_scale
      : 1

  const receiptInfo = invoiceDetail?.receipt_info
  const netPaid = invoiceDetail?.totals?.net_paid ?? 0
  const patientName = receiptInfo?.patient_name ?? appointment.patient_name
  const patientMobile = receiptInfo?.patient_mobile ?? appointment.patient_mobile
  const appointmentDate =
    receiptInfo?.appointment_date
      ? new Date(receiptInfo.appointment_date).toLocaleString('ar-EG')
      : appointment.appointment_date
  const doctorName = receiptInfo?.doctor_name ?? appointment.doctor_name

  const showOutstandingBanner =
    !patientContextLoading &&
    patientContext != null &&
    patientContext.outstandingBalance > 0
  const showCreditBanner =
    !patientContextLoading && patientContext != null && patientContext.creditBalance > 0

  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center bg-slate-900/60 p-4">
      <div className="w-full max-w-4xl max-h-[90vh] rounded-lg border border-slate-200 bg-white shadow-xl overflow-auto" dir={direction}>
        <header className="flex items-center justify-between border-b border-slate-200 px-5 py-3 bg-slate-50">
          <div>
            <h2 className="text-sm font-semibold text-slate-800">
              {t('visitTitle', visitMessages)} #{appointment.id}
            </h2>
            <p className="text-xs text-slate-500">
              {appointment.patient_name} · {appointment.patient_mobile} · {appointment.specialty_name} → {appointment.doctor_name}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded border border-slate-300 px-2 py-1 text-xs text-slate-600 hover:bg-slate-100"
          >
            {t('closeEsc', visitMessages)}
          </button>
        </header>

        <main className="px-5 py-4 space-y-4">
          {invoiceLoading ? (
            <section className="rounded border border-slate-200 bg-white p-8">
              <div className="flex items-center justify-center gap-3 text-slate-600">
                <span className="h-4 w-4 animate-spin rounded-full border-2 border-slate-300 border-t-slate-700" />
                <span className="text-sm">{t('loadingInvoice', visitMessages)}</span>
              </div>
            </section>
          ) : isAlreadyPaidState && invoiceDetail ? (
            <section className="rounded border border-slate-200 bg-white p-4">
              <div className="mb-3 flex flex-wrap items-center gap-2 text-sm text-slate-700">
                <span className="font-medium">{patientName}</span>
                <span>·</span>
                <span>{doctorName}</span>
                <span>·</span>
                <span>{t('totalLine', visitMessages)}: {invoiceDetail.invoice.final_total.toFixed(2)} EGP</span>
                <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-semibold text-emerald-800">{t('paidBadge', visitMessages)}</span>
              </div>

              <div
                  id="thermal-receipt"
                  className="mt-2 border border-slate-300 rounded p-3 text-xs text-slate-900 bg-white"
                  dir="rtl"
                  style={{ width: paperWidth, maxWidth: '100%', fontSize: `${12 * fontScale}px` }}
                >
                  <div className="text-center border-b border-slate-400 pb-1 mb-1">
                    <div style={{ fontWeight: 'bold', fontSize: '14px', textAlign: 'center' }}>
                      {systemConfig?.clinic_name ?? 'العيادة'}
                    </div>
                    {systemConfig?.receipt_header_text?.trim() && (
                      <div className="text-[11px] text-slate-700">{systemConfig.receipt_header_text}</div>
                    )}
                    {systemConfig?.clinic_address && (
                      <div>
                        {systemConfig.clinic_address} / {clinicAddress}
                      </div>
                    )}
                    {systemConfig?.clinic_phone && (
                      <div>
                        {systemConfig.clinic_phone} / {clinicPhone}
                      </div>
                    )}
                  </div>
                  <div className="text-center font-bold mb-1">
                    فاتورة / Invoice #{invoiceDetail.invoice.invoice_id}
                  </div>
                  <div className="mb-1">
                    التاريخ والوقت / Date &amp; Time:{' '}
                    {invoiceDetail.invoice.created_at
                      ? new Date(invoiceDetail.invoice.created_at).toLocaleString('ar-EG')
                      : appointmentDate}
                  </div>
                  <div className="border border-slate-300 p-1 mb-1">
                    <div className="font-semibold">اسم المريض / Patient</div>
                    <div>{patientName}</div>
                    <div className="font-semibold mt-1">رقم الهاتف / Phone</div>
                    <div>{patientMobile}</div>
                    <div className="font-semibold mt-1">الطبيب / Doctor</div>
                    <div>{doctorName}</div>
                    <div className="font-semibold mt-1">التخصص / Specialty</div>
                    <div>{appointment.specialty_name}</div>
                    <div className="font-semibold mt-1">تاريخ الزيارة / Visit date</div>
                    <div>{appointmentDate}</div>
                  </div>
                  <table className="w-full text-xs border-collapse border border-slate-300 mb-1">
                    <thead>
                      <tr className="bg-slate-100">
                        <th className="border border-slate-300 p-1 text-right">الخدمة / Service</th>
                        <th className="border border-slate-300 p-1 text-right">الطبيب / Doctor</th>
                        <th className="border border-slate-300 p-1 text-right">السعر / Price</th>
                      </tr>
                    </thead>
                    <tbody>
                      {services.map((s) => (
                        <tr key={s.service_id}>
                          <td className="border border-slate-200 p-1 text-right">{s.service_name}</td>
                          <td className="border border-slate-200 p-1 text-right">{doctorName}</td>
                          <td className="border border-slate-200 p-1 text-right">
                            {s.price.toFixed(2)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <div className="border border-slate-300 p-1 mb-1">
                    <div>
                      الإجمالي / Total:{' '}
                      {invoiceDetail.invoice.total.toFixed(2)} {currencySymbol}
                    </div>
                    <div>
                      الخصم / Discount:{' '}
                      {invoiceDetail.invoice.discount.toFixed(2)} {currencySymbol}
                    </div>
                    <div className="font-semibold">
                      الإجمالي بعد الخصم / Final total:{' '}
                      {invoiceDetail.invoice.final_total.toFixed(2)} {currencySymbol}
                    </div>
                    <div>
                      المدفوع / Paid:{' '}
                      {invoiceDetail.totals.net_paid.toFixed(2)} {currencySymbol}
                    </div>
                    <div className="font-semibold">
                      المتبقي / Remaining:{' '}
                      {Math.abs(invoiceDetail.totals.remaining_balance).toFixed(2)} {currencySymbol}
                    </div>
                  </div>
                  <table className="w-full text-[11px] border-collapse border border-slate-300 mb-1">
                    <thead>
                      <tr className="bg-slate-100">
                        <th className="border border-slate-300 p-1 text-right">
                          طريقة الدفع / Method
                        </th>
                        <th className="border border-slate-300 p-1 text-right">
                          المبلغ / Amount
                        </th>
                        <th className="border border-slate-300 p-1 text-right">
                          رقم المحفظة / Wallet
                        </th>
                        <th className="border border-slate-300 p-1 text-right">
                          المرجع / Reference
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {invoiceDetail.payments.map((p) => (
                        <tr key={p.id}>
                          <td className="border border-slate-200 p-1 text-right">
                            {p.payment_method}
                            {p.payment_direction === 'out' ? ' (استرداد)' : ''}
                          </td>
                          <td className="border border-slate-200 p-1 text-right">
                            {p.payment_direction === 'out' ? '-' : ''}
                            {p.amount.toFixed(2)}
                          </td>
                          <td className="border border-slate-200 p-1 text-right">
                            {p.payment_mobile ?? '—'}
                          </td>
                          <td className="border border-slate-200 p-1 text-right">
                            {p.reference_number ?? '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <div className="text-center border-t border-slate-400 pt-1 mt-1">
                    <div>
                      رقم الفاتورة / Invoice no.: {invoiceDetail.invoice.invoice_id}
                    </div>
                    <div className="mt-1">
                      {systemConfig?.receipt_footer_text ?? receiptFooter}
                    </div>
                  </div>
                </div>

              <div className="mt-4 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handlePrintReceipt}
                  className="rounded bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700"
                >
                  {t('printReceipt', visitMessages)}
                </button>
                {netPaid > 0 && (
                  <button
                    type="button"
                    onClick={() => setRefundModalOpen(true)}
                    className="rounded bg-rose-100 px-3 py-1.5 text-xs font-medium text-rose-800 hover:bg-rose-200"
                  >
                    {t('refund', visitMessages)}
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleCloseVisit}
                  className="ml-auto rounded bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-700"
                >
                  {t('closeVisit', visitMessages)}
                </button>
              </div>
            </section>
          ) : (
            <section className="rounded border border-slate-200 bg-white p-4">
              <div className="mb-1 text-sm text-slate-800">
                <span className="font-medium">{appointment.patient_name}</span> · {appointment.doctor_name}
              </div>
              <div className="mb-4 text-2xl font-bold text-rose-700">
                {t('remainingLine', visitMessages)}: {Math.max(0, effectiveRemaining).toFixed(2)} EGP
              </div>

              {showOutstandingBanner && patientContext && (
                <div
                  className="mb-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm font-medium text-amber-900"
                  dir={direction}
                >
                  {t('outstandingBanner', visitMessages)}: {patientContext.outstandingBalance.toFixed(2)} EGP
                </div>
              )}
              {showCreditBanner && patientContext && (
                <div
                  className="mb-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm font-medium text-emerald-900"
                  dir={direction}
                >
                  {t('creditBanner', visitMessages)}: {patientContext.creditBalance.toFixed(2)} EGP
                </div>
              )}

              <div className="grid gap-3 text-sm text-slate-700">
                <div>
                  <label className="block text-xs text-slate-500 mb-1">{t('paymentMethod', visitMessages)}</label>
                  <select
                    value={paymentMethod}
                    onChange={(e) => setPaymentMethod(e.target.value)}
                    className="w-full rounded border border-slate-300 px-3 py-2 text-sm text-slate-800"
                  >
                    {(activePaymentMethods.length > 0 ? activePaymentMethods : [{ id: 0, name: 'Cash', type: 'cash', receiving_number: null }, { id: 0, name: 'Card', type: 'card', receiving_number: null }, { id: 0, name: 'InstaPay', type: 'instapay', receiving_number: null }, { id: 0, name: 'Wallet', type: 'wallet', receiving_number: null }]).map((m) => (
                      <option key={m.id || m.name} value={m.name}>{m.name}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs text-slate-500 mb-1">{t('amountEgp', visitMessages)}</label>
                  <input
                    ref={paymentAmountInputRef}
                    type="number"
                    min={0}
                    step={0.01}
                    value={paymentAmount}
                    onChange={(e) => setPaymentAmount(e.target.value)}
                    className="w-full rounded border border-slate-300 px-3 py-2 text-sm text-slate-800"
                    placeholder={effectiveRemaining.toFixed(2)}
                  />
                </div>

                {(paymentNeedsMobile || (!activePaymentMethods.length && paymentMethod === 'Card')) && (
                  <>
                    <div>
                      <label className="block text-xs text-slate-500 mb-1">{t('mobileLabel', visitMessages)}</label>
                      <input
                        type="text"
                        value={paymentMobile}
                        onChange={(e) => setPaymentMobile(e.target.value)}
                        className="w-full rounded border border-slate-300 px-3 py-2 text-sm text-slate-800"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-slate-500 mb-1">{t('referenceOptional', visitMessages)}</label>
                      <input
                        type="text"
                        value={paymentReference}
                        onChange={(e) => setPaymentReference(e.target.value)}
                        className="w-full rounded border border-slate-300 px-3 py-2 text-sm text-slate-800"
                      />
                    </div>
                  </>
                )}
              </div>

              <div className="mt-4 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={quickSetFullCash}
                  className="rounded bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-700"
                >
                  {t('fullCash', visitMessages)}
                </button>
                <button
                  type="button"
                  onClick={quickSetFullCard}
                  className="rounded bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-700"
                >
                  {t('fullCard', visitMessages)}
                </button>
                <button
                  type="button"
                  onClick={quickSetFullInstaPay}
                  className="rounded bg-sky-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-sky-700"
                >
                  {t('fullInstaPay', visitMessages)}
                </button>
              </div>

              <div className="mt-5 flex flex-col gap-2 sm:flex-row sm:items-stretch">
                {invoiceDetail != null && netPaid > 0 && (
                  <button
                    type="button"
                    onClick={() => setRefundModalOpen(true)}
                    className="rounded bg-rose-100 px-4 py-3 text-sm font-semibold text-rose-800 hover:bg-rose-200 sm:shrink-0"
                  >
                    {t('refund', visitMessages)}
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleSubmitPayment}
                  disabled={paymentSubmitting}
                  className="min-h-[48px] flex-1 rounded bg-blue-600 px-5 py-3 text-base font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                >
                  {paymentSubmitting ? t('savingPayment', visitMessages) : t('savePayment', visitMessages)}
                </button>
              </div>
            </section>
          )}
        </main>
      </div>

      {refundModalOpen && (
        <RefundPatientModal
          patient={{ id: appointment.patient_id, full_name: appointment.patient_name }}
          initialInvoiceId={appointment.invoice_id}
          onClose={() => setRefundModalOpen(false)}
          onSuccess={async () => {
            setRefundModalOpen(false)
            await Promise.all([loadInvoiceAndServices(), loadPatientContext()])
            if (onRefresh) onRefresh()
          }}
        />
      )}
    </div>
  )
}

