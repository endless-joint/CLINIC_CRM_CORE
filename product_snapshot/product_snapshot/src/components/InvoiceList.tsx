import { useEffect, useState, useCallback, useMemo } from 'react'
import toast from 'react-hot-toast'
import { SearchInput, filterBySearch } from './SearchInput'
import ModalOverlay from './ModalOverlay'
import { FEATURE_WALLET } from '@config/app.config'
import { formatCurrency, formatDateTime } from '../utils/format'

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

/** Payload from getInvoiceById / getInvoiceByAppointmentId */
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
  payments: { id: number; amount: number; payment_method: string; payment_direction?: string; payment_category?: string; payment_mobile: string | null; reference_number: string | null; created_at: string }[]
  totals: { total_in: number; total_out: number; net_paid: number; remaining_balance: number }
  receipt_info?: { patient_name: string; patient_mobile: string; appointment_date: string; doctor_name: string; specialty_name: string }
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

type PaymentStatusFilter = '' | 'unpaid' | 'partial' | 'paid' | 'cancelled'

function StatusBadge({ status }: { status: string }) {
  const map: Record<string, string> = {
    unpaid: 'bg-amber-100 text-amber-800',
    partial: 'bg-blue-100 text-blue-800',
    paid: 'bg-emerald-100 text-emerald-800',
    cancelled: 'bg-slate-200 text-slate-600',
  }
  const c = map[status] ?? 'bg-slate-100 text-slate-700'
  return <span className={`rounded px-2 py-0.5 text-xs font-medium ${c}`}>{status}</span>
}

function PaymentCategoryBadge({ category }: { category?: string }) {
  const map: Record<string, string> = {
    appointment_payment: 'bg-slate-100 text-slate-700',
    debt_payment: 'bg-violet-100 text-violet-800',
    refund: 'bg-rose-100 text-rose-800',
    adjustment: 'bg-amber-100 text-amber-800',
  }
  const c = map[category ?? ''] ?? 'bg-slate-100 text-slate-600'
  const label = (category ?? 'appointment_payment').replace(/_/g, ' ')
  return <span className={`rounded px-2 py-0.5 text-xs font-medium ${c}`}>{label}</span>
}

export default function InvoiceList({
  onJumpToAppointment,
  onJumpToPatient,
}: {
  onJumpToAppointment?: (appointmentId: number) => void
  onJumpToPatient?: (patientId: number) => void
} = {}) {
  const [invoices, setInvoices] = useState<InvoiceListRow[]>([])
  const [loading, setLoading] = useState(true)
  const [searchQuery, setSearchQuery] = useState('')
  const [paymentStatusFilter, setPaymentStatusFilter] = useState<PaymentStatusFilter>('')
  const [selectedInvoiceId, setSelectedInvoiceId] = useState<number | null>(null)
  const [detail, setDetail] = useState<InvoiceDetailPayload | null>(null)
  const [detailServices, setDetailServices] = useState<{ service_name: string; price: number }[]>([])
  const [detailLoading, setDetailLoading] = useState(false)

  const fetchInvoices = useCallback(async () => {
    setLoading(true)
    try {
      const list = await window.api.getAllInvoices()
      setInvoices(Array.isArray(list) ? list : [])
    } catch {
      toast.error('Failed to load invoices')
      setInvoices([])
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    fetchInvoices()
  }, [fetchInvoices])

  const getSearchText = useCallback((row: InvoiceListRow) =>
    `${row.patient_name} ${row.patient_mobile} ${row.invoice_id}`, [])

  const filtered = useMemo(() => {
    const filteredBySearch = filterBySearch(invoices, searchQuery, getSearchText)
    return paymentStatusFilter === 'cancelled'
      ? filteredBySearch.filter((r) => r.appointment_status === 'cancelled')
      : paymentStatusFilter
        ? filteredBySearch.filter((r) => r.payment_status === paymentStatusFilter)
        : filteredBySearch
  }, [invoices, searchQuery, getSearchText, paymentStatusFilter])

  const openDetail = useCallback(async (invoiceId: number) => {
    setSelectedInvoiceId(invoiceId)
    setDetailLoading(true)
    setDetail(null)
    setDetailServices([])
    try {
      const inv = await window.api.getInvoiceById(invoiceId)
      const payload = inv && 'invoice' in inv ? inv : null
      if (payload) {
        setDetail(payload)
        const svc = await window.api.getAppointmentServices(payload.invoice.appointment_id)
        setDetailServices(Array.isArray(svc) ? svc : [])
      }
    } catch {
      toast.error('Failed to load invoice detail')
    } finally {
      setDetailLoading(false)
    }
  }, [])

  const closeDetail = useCallback(() => {
    setSelectedInvoiceId(null)
    setDetail(null)
    setDetailServices([])
  }, [])

  const onPaymentAdded = useCallback(() => {
    fetchInvoices()
    if (selectedInvoiceId != null) {
      window.api.getInvoiceById(selectedInvoiceId).then((inv) => inv && setDetail(inv))
    }
  }, [fetchInvoices, selectedInvoiceId])

  return (
    <div className="flex flex-1 flex-col overflow-auto overflow-x-hidden bg-slate-50 p-6 min-w-0">
      <div className="rounded-lg border border-slate-200 bg-white p-6 shadow-sm">
        <h2 className="text-lg font-semibold text-slate-800">Invoices</h2>

        <div className="mt-4 flex flex-wrap items-center gap-3">
          <div className="min-w-[200px] flex-1">
            <SearchInput
              value={searchQuery}
              onChange={setSearchQuery}
              placeholder="Patient name, mobile, or invoice ID"
            />
          </div>
          <div className="flex items-center gap-2">
            <span className="text-sm text-slate-500">Status:</span>
            <select
              value={paymentStatusFilter}
              onChange={(e) => setPaymentStatusFilter(e.target.value as PaymentStatusFilter)}
              className="rounded border border-slate-300 px-3 py-2 text-slate-800"
            >
              <option value="">All</option>
              <option value="unpaid">Unpaid</option>
              <option value="partial">Partial</option>
              <option value="paid">Paid</option>
              <option value="cancelled">Cancelled</option>
            </select>
          </div>
        </div>

        {loading ? (
          <p className="mt-4 text-sm text-slate-500">Loading…</p>
        ) : filtered.length === 0 ? (
          <p className="mt-4 text-sm text-slate-500">No invoices match your filters.</p>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-sm text-slate-800">
              <thead>
                <tr className="border-b border-slate-200">
                  <th className="pb-2 pr-2 font-medium">ID</th>
                  <th className="pb-2 pr-2 font-medium">Patient</th>
                  <th className="pb-2 pr-2 font-medium">Total</th>
                  <th className="pb-2 pr-2 font-medium">Remaining</th>
                  <th className="pb-2 pr-2 font-medium">Status</th>
                  <th className="pb-2 pr-2 font-medium">Appointment</th>
                  <th className="pb-2 pr-2 font-medium">Doctor</th>
                  <th className="pb-2 font-medium">Specialty</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((row) => (
                  <tr
                    key={row.invoice_id}
                    onClick={() => openDetail(row.invoice_id)}
                    className="cursor-pointer border-b border-slate-100 hover:bg-slate-50"
                  >
                    <td className="py-3 pr-2 font-medium text-blue-600">{row.invoice_id}</td>
                    <td className="py-3 pr-2">
                      {row.patient_name} · {row.patient_mobile}
                    </td>
                    <td className="py-3 pr-2">{formatCurrency(row.final_total)}</td>
                    <td className="py-3 pr-2">{formatCurrency(row.remaining_balance)}</td>
                    <td className="py-3 pr-2">
                      <StatusBadge status={row.payment_status} />
                      {row.appointment_status === 'cancelled' && (
                        <StatusBadge status="cancelled" />
                      )}
                    </td>
                    <td className="py-3 pr-2">{formatDateTime(row.appointment_date)}</td>
                    <td className="py-3 pr-2">{row.doctor_name || '—'}</td>
                    <td className="py-3">{row.specialty_name || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <ModalOverlay
          open={selectedInvoiceId != null && (detail != null || detailLoading)}
          onClose={closeDetail}
          title={detail ? `Invoice #${detail.invoice.invoice_id}` : 'Invoice details'}
          maxWidth="4xl"
        >
          {detailLoading ? (
            <p className="text-slate-500">Loading…</p>
          ) : detail ? (
            <InvoiceDetailView
              detail={detail}
              detailServices={detailServices}
              onPaymentAdded={onPaymentAdded}
              onJumpToAppointment={onJumpToAppointment}
              onJumpToPatient={onJumpToPatient}
            />
          ) : null}
        </ModalOverlay>
      </div>
    </div>
  )
}

function InvoiceDetailView({
  detail,
  detailServices,
  onPaymentAdded,
  onJumpToAppointment,
  onJumpToPatient,
}: {
  detail: InvoiceDetailPayload
  detailServices: { service_name: string; price: number }[]
  onPaymentAdded: () => void
  onJumpToAppointment?: (appointmentId: number) => void
  onJumpToPatient?: (patientId: number) => void
}) {
  const [showAddPayment, setShowAddPayment] = useState(false)
  const [showRefund, setShowRefund] = useState(false)
  const [systemConfig, setSystemConfig] = useState<ReceiptSystemConfig | null>(null)
  const [printerSettings, setPrinterSettings] = useState<PrinterSettings | null>(null)
  const inv = detail.invoice
  const totals = detail.totals
  const remaining = totals.remaining_balance
  const paidBalance = totals.net_paid

  useEffect(() => {
    let cancelled = false
    Promise.all([window.api.getSystemConfiguration(), window.api.getSystemPrinterSettings()])
      .then(([cfg, printer]) => {
        if (cancelled) return
        setSystemConfig(cfg as ReceiptSystemConfig | null)
        setPrinterSettings(printer as PrinterSettings | null)
      })
      .catch(() => {
        if (!cancelled) {
          setSystemConfig(null)
          setPrinterSettings(null)
        }
      })
    return () => {
      cancelled = true
    }
  }, [])

  const handlePrint = () => {
    window.print()
  }

  const receiptInfo = detail.receipt_info
  const patientName = receiptInfo?.patient_name ?? '—'
  const patientMobile = receiptInfo?.patient_mobile ?? '—'
  const appointmentDate = receiptInfo?.appointment_date ? new Date(receiptInfo.appointment_date).toLocaleString('ar-EG') : '—'
  const doctorName = receiptInfo?.doctor_name ?? '—'
  const statusLabel = remaining > 0 ? 'المتبقي' : remaining < 0 ? 'الرصيد الدائن' : 'مدفوع'
  const clinicName = (systemConfig?.clinic_name && systemConfig.clinic_name.trim()) || 'اسم العيادة'
  const receiptHeaderLine =
    systemConfig?.receipt_header_text && systemConfig.receipt_header_text.trim()
      ? systemConfig.receipt_header_text.trim()
      : ''
  const clinicAddress = (systemConfig?.clinic_address && systemConfig.clinic_address.trim()) || 'العنوان'
  const clinicPhone = (systemConfig?.clinic_phone && systemConfig.clinic_phone.trim()) || 'رقم الهاتف'
  const currencySymbol = (systemConfig?.currency_symbol && systemConfig.currency_symbol.trim()) || 'EGP'
  const receiptFooter = (systemConfig?.receipt_footer_text && systemConfig.receipt_footer_text.trim()) || 'شكراً لزيارتكم'
  const paperWidth = (printerSettings?.paper_width && printerSettings.paper_width.trim()) || '80mm'
  const fontScale = printerSettings?.font_scale && Number.isFinite(printerSettings.font_scale) ? printerSettings.font_scale : 1

  return (
    <>
      <div className="print:hidden">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-lg font-semibold text-slate-800">Invoice #{inv.invoice_id}</h3>
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge status={inv.payment_status ?? 'unpaid'} />
          {remaining > 0 && (
            <button
              type="button"
              onClick={() => setShowAddPayment(true)}
              className="rounded bg-blue-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-700"
            >
              Add Payment
            </button>
          )}
          {paidBalance > 0 && (
            <button
              type="button"
              onClick={() => setShowRefund(true)}
              className="rounded bg-rose-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-rose-700"
            >
              Refund
            </button>
          )}
          <button type="button" onClick={handlePrint} className="rounded border border-slate-400 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50">
            Print / طباعة
          </button>
          {onJumpToAppointment && (
            <button type="button" onClick={() => onJumpToAppointment(inv.appointment_id)} className="rounded border border-slate-400 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50">
              Jump to Appointment
            </button>
          )}
          {onJumpToPatient && inv.patient_id != null && (
            <button type="button" onClick={() => onJumpToPatient(inv.patient_id!)} className="rounded border border-slate-400 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50">
              Jump to Patient
            </button>
          )}
        </div>
      </div>

      <section className="mt-4">
        <h4 className="text-sm font-semibold text-slate-700">Services (price at booking)</h4>
        <ul className="mt-1 list-inside list-disc text-slate-600">
          {detailServices.map((s, i) => (
            <li key={i}>
              {s.service_name} — {s.price.toFixed(2)} EGP
            </li>
          ))}
        </ul>
      </section>

      <section className="mt-4">
        <h4 className="text-sm font-semibold text-slate-700">Totals</h4>
        <p className="text-slate-600">
          Subtotal: {formatCurrency(inv.total)} · Discount: {formatCurrency(inv.discount)} ·{' '}
          <strong>Total: {formatCurrency(inv.final_total)}</strong>
        </p>
        <p className="mt-1 font-medium text-slate-800">Remaining balance: {formatCurrency(remaining)}</p>
      </section>

      <section className="mt-4">
        <h4 className="text-sm font-semibold text-slate-700 mb-2">Payment history</h4>
        {detail.payments.length === 0 ? (
          <p className="text-sm text-slate-500">No payments yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm text-slate-800 border border-slate-200">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50">
                  <th className="p-2 font-medium">Type</th>
                  <th className="p-2 font-medium">Amount</th>
                  <th className="p-2 font-medium">Method</th>
                  <th className="p-2 font-medium">Category</th>
                  <th className="p-2 font-medium">Mobile</th>
                  <th className="p-2 font-medium">Reference</th>
                  <th className="p-2 font-medium">Date</th>
                </tr>
              </thead>
              <tbody>
                {detail.payments.map((p) => (
                  <tr
                    key={p.id}
                    className={`border-b border-slate-100 ${p.payment_direction === 'out' ? 'bg-rose-50/50' : ''}`}
                  >
                    <td className="p-2">
                      {p.payment_direction === 'out' ? <span className="font-medium text-rose-700">Refund</span> : 'Payment'}
                    </td>
                    <td className="p-2">{p.payment_direction === 'out' ? '-' : ''}{p.amount.toFixed(2)} EGP</td>
                    <td className="p-2">{p.payment_method}</td>
                    <td className="p-2"><PaymentCategoryBadge category={p.payment_category} /></td>
                    <td className="p-2">{p.payment_mobile ?? '—'}</td>
                    <td className="p-2">{p.reference_number ?? '—'}</td>
                    <td className="p-2">{p.created_at ? new Date(p.created_at).toLocaleString() : '—'}</td>
                  </tr>
                ))}
                <tr className="border-t-2 border-slate-300 bg-slate-100 font-medium">
                  <td className="p-2">Summary</td>
                  <td className="p-2" colSpan={6}>
                    Total in: {totals.total_in.toFixed(2)} EGP · Total out: {totals.total_out.toFixed(2)} EGP · Net paid: {totals.net_paid.toFixed(2)} EGP · Remaining: {totals.remaining_balance.toFixed(2)} EGP
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        )}
      </section>
      </div>

      {/* Arabic receipt — print only, RTL, thermal width */}
      <div
        className="hidden print:block mt-0 mx-auto text-black"
        dir="rtl"
        style={{ width: paperWidth, maxWidth: paperWidth, fontSize: `${12 * fontScale}px` }}
      >
        <div className="text-center border-b border-black pb-2 mb-2">
          <div className="font-bold text-lg">{clinicName}</div>
          {receiptHeaderLine && <div className="text-sm">{receiptHeaderLine}</div>}
          <div className="text-sm">{clinicAddress}</div>
          <div className="text-sm">{clinicPhone}</div>
        </div>
        <div className="text-center font-bold text-xl mb-2">فاتورة #{inv.invoice_id}</div>
        <div className="text-sm mb-2">{inv.created_at ? new Date(inv.created_at).toLocaleString('ar-EG') : '—'}</div>
        <div className="border border-slate-300 p-2 mb-2">
          <div className="font-semibold mb-1">اسم المريض</div>
          <div>{patientName}</div>
          <div className="font-semibold mt-1 mb-1">رقم الهاتف</div>
          <div>{patientMobile}</div>
          <div className="font-semibold mt-1 mb-1">التاريخ</div>
          <div>{appointmentDate}</div>
        </div>
        <table className="w-full text-sm border-collapse border border-slate-300 mb-2">
          <thead>
            <tr className="border-b border-slate-300 bg-slate-100">
              <th className="border border-slate-300 p-1 text-right">الخدمة</th>
              <th className="border border-slate-300 p-1 text-right">الطبيب</th>
              <th className="border border-slate-300 p-1 text-right">السعر</th>
            </tr>
          </thead>
          <tbody>
            {detailServices.map((s, i) => (
              <tr key={i} className="border-b border-slate-200">
                <td className="border border-slate-200 p-1 text-right">{s.service_name}</td>
                <td className="border border-slate-200 p-1 text-right">{doctorName}</td>
                <td className="border border-slate-200 p-1 text-right">{s.price.toFixed(2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="border border-slate-300 p-2 mb-2 text-sm">
          <div>الإجمالي: {inv.total.toFixed(2)} {currencySymbol}</div>
          <div>الخصم: {inv.discount.toFixed(2)} {currencySymbol}</div>
          <div className="font-semibold">الإجمالي بعد الخصم: {inv.final_total.toFixed(2)} {currencySymbol}</div>
          <div>المدفوع: {totals.net_paid.toFixed(2)} {currencySymbol}</div>
          <div className="font-semibold">
            {statusLabel}: {Math.abs(remaining).toFixed(2)} {currencySymbol}
          </div>
        </div>
        <table className="w-full text-xs border-collapse border border-slate-300 mb-2">
          <thead>
            <tr className="border-b border-slate-300 bg-slate-100">
              <th className="border border-slate-300 p-1 text-right">طريقة الدفع</th>
              <th className="border border-slate-300 p-1 text-right">المبلغ</th>
              <th className="border border-slate-300 p-1 text-right">رقم المحفظة</th>
              <th className="border border-slate-300 p-1 text-right">رقم العملية</th>
              <th className="border border-slate-300 p-1 text-right">التاريخ</th>
            </tr>
          </thead>
          <tbody>
            {detail.payments.map((p) => (
              <tr key={p.id} className="border-b border-slate-200">
                <td className="border border-slate-200 p-1 text-right">{p.payment_method}{p.payment_direction === 'out' ? ' (استرداد)' : ''}</td>
                <td className="border border-slate-200 p-1 text-right">{p.payment_direction === 'out' ? '-' : ''}{p.amount.toFixed(2)}</td>
                <td className="border border-slate-200 p-1 text-right">{p.payment_mobile ?? '—'}</td>
                <td className="border border-slate-200 p-1 text-right">{p.reference_number ?? '—'}</td>
                <td className="border border-slate-200 p-1 text-right">{p.created_at ? new Date(p.created_at).toLocaleString('ar-EG') : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="text-center border-t border-black pt-2 mt-2 text-sm">
          <div>رقم الفاتورة: {inv.invoice_id}</div>
          <div className="mt-1">{receiptFooter}</div>
        </div>
      </div>

      {showAddPayment && (
        <AddPaymentModal
          invoiceId={inv.invoice_id}
          patientId={inv.patient_id}
          remainingBalance={remaining}
          onClose={() => setShowAddPayment(false)}
          onSuccess={() => {
            setShowAddPayment(false)
            onPaymentAdded()
          }}
        />
      )}
      {showRefund && (
        <RefundModal
          invoiceId={inv.invoice_id}
          maxAmount={paidBalance}
          onClose={() => setShowRefund(false)}
          onSuccess={() => {
            setShowRefund(false)
            onPaymentAdded()
          }}
        />
      )}
    </>
  )
}

function RefundModal({
  invoiceId,
  maxAmount,
  onClose,
  onSuccess,
}: {
  invoiceId: number
  maxAmount: number
  onClose: () => void
  onSuccess: () => void
}) {
  const [method, setMethod] = useState<string>('Cash')
  const [amount, setAmount] = useState('')
  const [wallet_mobile, setWalletMobile] = useState('')
  const [reference, setReference] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [activePaymentMethods, setActivePaymentMethods] = useState<{ id: number; name: string; type: string; receiving_number: string | null }[]>([])

  useEffect(() => {
    window.api.getActivePaymentMethods().then((list) => setActivePaymentMethods(Array.isArray(list) ? list : [])).catch(() => {})
  }, [])

  const amountNum = Number.parseFloat(amount) || 0
  const overMax = amountNum > maxAmount
  const selectedMethod = activePaymentMethods.find((m) => m.name === method)
  const needsMobile = (selectedMethod?.type === 'instapay' || selectedMethod?.type === 'wallet' || (!activePaymentMethods.length && (method === 'InstaPay' || method === 'Smart Wallet')))

  const handleSubmit = async () => {
    if (amountNum <= 0) {
      toast.error('Enter a valid amount')
      return
    }
    if (overMax) {
      toast.error(`Refund cannot exceed paid amount (${maxAmount.toFixed(2)} EGP)`)
      return
    }
    if (needsMobile && !wallet_mobile.trim()) {
      toast.error('Mobile number is required for wallet refunds')
      return
    }
    setSubmitting(true)
    try {
      const result = await window.api.refundInvoicePayment({
        invoiceId,
        amount: amountNum,
        method: method as 'Cash' | 'InstaPay' | 'Smart Wallet' | 'Card',
        wallet_mobile: wallet_mobile.trim() || undefined,
        reference: reference.trim() || undefined,
      })
      if ('error' in result) {
        toast.error(result.error ?? 'Refund failed')
        return
      }
      toast.success('Refund recorded')
      onSuccess()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Refund failed')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="fixed inset-0 z-10 flex items-center justify-center bg-slate-900/50 p-4">
      <div className="w-full max-w-md rounded-lg border border-slate-200 bg-white p-6 shadow-lg">
        <h4 className="text-lg font-semibold text-slate-800">Refund payment</h4>
        <p className="mt-1 text-sm text-slate-500">Max refund (paid balance): {maxAmount.toFixed(2)} EGP</p>
        <div className="mt-4 space-y-3">
          <div>
            <label className="block text-xs text-slate-500">Method</label>
            <select
              value={method}
              onChange={(e) => setMethod(e.target.value)}
              className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-slate-800"
            >
              {(activePaymentMethods.length > 0 ? activePaymentMethods : [{ id: 0, name: 'Cash', type: 'cash', receiving_number: null }, { id: 0, name: 'Card', type: 'card', receiving_number: null }, { id: 0, name: 'InstaPay', type: 'instapay', receiving_number: null }, { id: 0, name: 'Wallet', type: 'wallet', receiving_number: null }]).map((m) => (
                <option key={m.id || m.name} value={m.name}>{m.name}</option>
              ))}
            </select>
            {selectedMethod?.receiving_number && (
              <p className="mt-1 text-xs text-slate-500">Receiving number: <span className="font-mono text-slate-700">{selectedMethod.receiving_number}</span></p>
            )}
          </div>
          <div>
            <label className="block text-xs text-slate-500">Amount (EGP)</label>
            <input
              type="number"
              min={0}
              step={0.01}
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-slate-800"
            />
            {overMax && (
              <p className="mt-1 text-xs text-amber-600">Amount cannot exceed paid balance.</p>
            )}
          </div>
          {needsMobile && (
            <>
              <div>
                <label className="block text-xs text-slate-500">Mobile (required)</label>
                <input
                  type="text"
                  value={wallet_mobile}
                  onChange={(e) => setWalletMobile(e.target.value)}
                  className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-slate-800"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-500">Reference</label>
                <input
                  type="text"
                  value={reference}
                  onChange={(e) => setReference(e.target.value)}
                  className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-slate-800"
                />
              </div>
            </>
          )}
        </div>
        <div className="mt-6 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded border border-slate-300 px-4 py-2 text-slate-700 hover:bg-slate-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSubmit}
            disabled={submitting || amountNum <= 0 || overMax}
            className="rounded bg-rose-600 px-4 py-2 font-medium text-white hover:bg-rose-700 disabled:opacity-50"
          >
            {submitting ? 'Processing…' : 'Refund'}
          </button>
        </div>
      </div>
    </div>
  )
}

function AddPaymentModal({
  invoiceId,
  patientId,
  remainingBalance,
  onClose,
  onSuccess,
}: {
  invoiceId: number
  patientId?: number
  remainingBalance: number
  onClose: () => void
  onSuccess: () => void
}) {
  const [method, setMethod] = useState<string>('Cash')
  const [amount, setAmount] = useState('')
  const [category, setCategory] = useState<string>('appointment_payment')
  const [mobile, setMobile] = useState('')
  const [reference, setReference] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [useWallet, setUseWallet] = useState(false)
  const [walletBalance, setWalletBalance] = useState<number>(0)
  const [activePaymentMethods, setActivePaymentMethods] = useState<{ id: number; name: string; type: string; receiving_number: string | null }[]>([])

  useEffect(() => {
    if (patientId != null) {
      window.api.wallet.getBalance(patientId).then((r) => {
        if (r.success && 'data' in r) setWalletBalance(r.data)
      })
    }
  }, [patientId])
  useEffect(() => {
    window.api.getActivePaymentMethods().then((list) => setActivePaymentMethods(Array.isArray(list) ? list : [])).catch(() => {})
  }, [])

  const amountNum = Number.parseFloat(amount) || 0
  const isAdjustment = category === 'adjustment'
  const overRemaining = !isAdjustment && amountNum > remainingBalance
  const canUseWallet = FEATURE_WALLET && (patientId != null && walletBalance > 0 && remainingBalance > 0)
  const selectedMethod = activePaymentMethods.find((m) => m.name === method)
  const needsMobile = selectedMethod?.type === 'instapay' || selectedMethod?.type === 'wallet' || (!activePaymentMethods.length && (method === 'InstaPay' || method === 'Smart Wallet'))

  const handleUseWalletClick = () => {
    setUseWallet(true)
    setAmount(Math.min(remainingBalance, walletBalance).toFixed(2))
  }

  const handleSubmit = async () => {
    if (amountNum <= 0) {
      toast.error('Enter a valid amount')
      return
    }
    if (overRemaining && !useWallet) {
      toast.error(`Amount cannot exceed remaining balance (${remainingBalance.toFixed(2)} EGP) unless category is Adjustment`)
      return
    }
    if (useWallet && patientId != null) {
      setSubmitting(true)
      try {
        const result = await window.api.wallet.debit({ patientId, amount: amountNum, invoiceId })
        if (!result.success || 'error' in result) {
          toast.error((result as { error: string }).error ?? 'Wallet payment failed')
          return
        }
        toast.success('Payment recorded from wallet')
        onSuccess()
      } catch (e) {
        toast.error(e instanceof Error ? e.message : 'Wallet payment failed')
      } finally {
        setSubmitting(false)
      }
      return
    }
    if (needsMobile && !mobile.trim()) {
      toast.error('Mobile number required for this method')
      return
    }
    // When category is 'refund', route through dedicated refund handler so that
    // payment_direction = 'out' and ledger math remains consistent.
    if (category === 'refund') {
      setSubmitting(true)
      try {
        const result = await window.api.refundInvoicePayment({
          invoiceId,
          amount: amountNum,
          method: method as 'Cash' | 'InstaPay' | 'Smart Wallet' | 'Card',
          wallet_mobile: needsMobile ? (mobile.trim() || undefined) : undefined,
          reference: reference.trim() || undefined,
        })
        if ('error' in result) {
          toast.error(result.error ?? 'Refund failed')
          return
        }
        toast.success('Refund recorded')
        onSuccess()
      } catch (e) {
        toast.error(e instanceof Error ? e.message : 'Refund failed')
      } finally {
        setSubmitting(false)
      }
      return
    }
    setSubmitting(true)
    try {
      const result = await window.api.createPayment({
        invoice_id: invoiceId,
        method: method as 'Cash' | 'InstaPay' | 'Smart Wallet' | 'Card',
        amount: amountNum,
        payment_category: category,
        mobile_number: needsMobile ? mobile.trim() || undefined : undefined,
        reference_number: reference.trim() || undefined,
      })
      if ('error' in result) {
        toast.error(result.error ?? 'Payment failed')
        return
      }
      toast.success('Payment recorded')
      onSuccess()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Payment failed')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="fixed inset-0 z-10 flex items-center justify-center bg-slate-900/50 p-4">
      <div className="w-full max-w-md rounded-lg border border-slate-200 bg-white p-6 shadow-lg">
        <h4 className="text-lg font-semibold text-slate-800">Add payment</h4>
        <p className="mt-1 text-sm text-slate-500">Remaining balance: {remainingBalance.toFixed(2)} EGP</p>
        {canUseWallet && (
          <div className="mt-3">
            <button
              type="button"
              onClick={handleUseWalletClick}
              className="rounded bg-emerald-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-emerald-700"
            >
              Use Wallet ({walletBalance.toFixed(2)} EGP available)
            </button>
            {useWallet && (
              <p className="mt-1 text-xs text-slate-600">Payment will be applied from patient wallet. Amount: {amount || '0'} EGP</p>
            )}
          </div>
        )}
        <div className="mt-4 space-y-3">
          <div>
            <label className="block text-xs text-slate-500">Method</label>
            <select
              value={useWallet ? 'Wallet' : method}
              onChange={(e) => { const v = e.target.value; if (v !== 'Wallet') { setUseWallet(false); setMethod(v) } }}
              className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-slate-800"
            >
              {canUseWallet && <option value="Wallet">Wallet</option>}
              {(activePaymentMethods.length > 0 ? activePaymentMethods : [{ id: 0, name: 'Cash', type: 'cash', receiving_number: null }, { id: 0, name: 'Card', type: 'card', receiving_number: null }, { id: 0, name: 'InstaPay', type: 'instapay', receiving_number: null }, { id: 0, name: 'Wallet', type: 'wallet', receiving_number: null }]).map((m) => (
                <option key={m.id || m.name} value={m.name}>{m.name}</option>
              ))}
            </select>
            {!useWallet && selectedMethod?.receiving_number && (
              <p className="mt-1 text-xs text-slate-500">Receiving number: <span className="font-mono text-slate-700">{selectedMethod.receiving_number}</span></p>
            )}
          </div>
          <div>
            <label className="block text-xs text-slate-500">Category</label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-slate-800"
            >
              <option value="appointment_payment">Appointment payment</option>
              <option value="debt_payment">Debt payment</option>
              <option value="refund">Refund</option>
              <option value="adjustment">Adjustment</option>
            </select>
          </div>
          <div>
            <label className="block text-xs text-slate-500">Amount (EGP)</label>
            <input
              type="number"
              min={0}
              step={0.01}
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-slate-800"
            />
            {overRemaining && (
              <p className="mt-1 text-xs text-amber-600">Amount exceeds remaining balance (use Adjustment to override).</p>
            )}
          </div>
          {needsMobile && (
            <>
              <div>
                <label className="block text-xs text-slate-500">Mobile (required)</label>
                <input
                  type="text"
                  value={mobile}
                  onChange={(e) => setMobile(e.target.value)}
                  className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-slate-800"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-500">Reference</label>
                <input
                  type="text"
                  value={reference}
                  onChange={(e) => setReference(e.target.value)}
                  className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-slate-800"
                />
              </div>
            </>
          )}
        </div>
        <div className="mt-6 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded border border-slate-300 px-4 py-2 text-slate-700 hover:bg-slate-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSubmit}
            disabled={submitting || amountNum <= 0 || overRemaining}
            className="rounded bg-blue-600 px-4 py-2 font-medium text-white hover:bg-blue-700 disabled:opacity-50"
          >
            {submitting ? 'Saving…' : 'Save payment'}
          </button>
        </div>
      </div>
    </div>
  )
}
