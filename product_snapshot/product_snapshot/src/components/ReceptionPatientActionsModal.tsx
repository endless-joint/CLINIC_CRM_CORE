import { useCallback, useState } from 'react'
import toast from 'react-hot-toast'
import VisitWorkflowModal from './VisitWorkflowModal'

interface PatientSummary {
  id: number
  mobile: string
  full_name: string
  gender: string
  dob: string
  address: string | null
  notes: string | null
  lastVisitDate?: string | null
  outstandingBalance?: number
}

interface AppointmentRow {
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

interface LedgerEntry {
  date: string
  type: string
  invoice_id: number
  description: string
  amount: number
  running_balance: number
  payment_status?: string
}

interface InvoiceRow {
  invoice_id: number
  appointment_id: number
  patient_id: number
  patient_name: string
  patient_mobile: string
  total: number
  final_total: number
  remaining_balance: number
  payment_status: string
  appointment_date: string
  doctor_name: string
  specialty_name: string
}

interface ReceptionPatientActionsModalProps {
  patient: PatientSummary
  onClose: () => void
  onNavigate?: (view: string, opts?: { patientId?: number }) => void
  onVisitStarted?: () => void
  onBookAppointment?: (patient: PatientSummary) => void
}

export default function ReceptionPatientActionsModal({
  patient,
  onClose,
  onNavigate: _onNavigate,
  onVisitStarted,
  onBookAppointment,
}: ReceptionPatientActionsModalProps) {
  const [showLedger, setShowLedger] = useState(false)
  const [ledgerEntries, setLedgerEntries] = useState<LedgerEntry[]>([])
  const [ledgerLoading, setLedgerLoading] = useState(false)
  const [showQuickPayment, setShowQuickPayment] = useState(false)
  const [unpaidInvoices, setUnpaidInvoices] = useState<InvoiceRow[]>([])
  const [quickPaymentLoading, setQuickPaymentLoading] = useState(false)
  const [visitAppointment, setVisitAppointment] = useState<AppointmentRow | null>(null)
  const [startVisitLoading, setStartVisitLoading] = useState(false)

  const loadLedger = useCallback(() => {
    setShowLedger(true)
    setLedgerEntries([])
    setLedgerLoading(true)
    window.api
      .getPatientLedger(patient.id)
      .then((list: LedgerEntry[]) => {
        setLedgerEntries(Array.isArray(list) ? list : [])
      })
      .catch(() => {
        toast.error('Failed to load ledger')
        setLedgerEntries([])
      })
      .finally(() => setLedgerLoading(false))
  }, [patient.id])

  const loadUnpaidInvoices = useCallback(() => {
    setShowQuickPayment(true)
    setUnpaidInvoices([])
    setQuickPaymentLoading(true)
    window.api
      .getInvoicesByPatientId(patient.id)
      .then((list: InvoiceRow[]) => {
        const unpaid = (Array.isArray(list) ? list : []).filter(
          (r) => r.payment_status === 'unpaid' || r.payment_status === 'partial'
        )
        setUnpaidInvoices(unpaid)
      })
      .catch(() => {
        toast.error('Failed to load invoices')
        setUnpaidInvoices([])
      })
      .finally(() => setQuickPaymentLoading(false))
  }, [patient.id])

  const handleStartVisit = useCallback(async () => {
    if (!patient?.id) return
    setStartVisitLoading(true)
    try {
      const from = new Date().toISOString().slice(0, 10)
      const list = await window.api.getAllAppointments({ fromDate: from, toDate: from })
      const rows = (Array.isArray(list) ? list : []) as AppointmentRow[]
      const todayForPatient = rows
        .filter((r) => r.patient_id === patient.id)
        .sort(
          (a, b) =>
            new Date(a.appointment_date).getTime() - new Date(b.appointment_date).getTime()
        )
      const row = todayForPatient[0]
      if (!row) {
        toast(
          'لا يوجد موعد اليوم / No appointment today — use Book Appointment',
          { duration: 5000 }
        )
        return
      }
      setVisitAppointment(row)
      onClose()
      onVisitStarted?.()
    } catch (e) {
      console.error(e)
      toast.error(e instanceof Error ? e.message : 'Failed to load appointments')
    } finally {
      setStartVisitLoading(false)
    }
  }, [patient.id, onClose, onVisitStarted])

  const handleBookAppointment = useCallback(() => {
    onBookAppointment?.(patient)
  }, [onBookAppointment, patient])

  if (visitAppointment != null) {
    return (
      <VisitWorkflowModal
        appointment={visitAppointment}
        onClose={() => setVisitAppointment(null)}
        onRefresh={onVisitStarted}
      />
    )
  }

  return (
    <div className="fixed inset-0 z-20 flex items-center justify-center bg-slate-900/50 p-4">
      <div className="w-full max-w-md rounded-lg border border-slate-200 bg-white p-6 shadow-lg">
        <h3 className="text-lg font-semibold text-slate-800">Quick actions — {patient.full_name}</h3>
        <p className="text-sm text-slate-600">{patient.mobile}</p>
        <div className="mt-4 flex flex-col gap-2">
          <button
            type="button"
            onClick={handleStartVisit}
            disabled={startVisitLoading}
            className="rounded bg-slate-700 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
          >
            {startVisitLoading ? 'Creating…' : 'Start Visit'}
          </button>
          <button
            type="button"
            onClick={handleBookAppointment}
            className="rounded border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            Book Appointment
          </button>
          <button
            type="button"
            onClick={loadLedger}
            className="rounded border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            View Ledger
          </button>
          <button
            type="button"
            onClick={loadUnpaidInvoices}
            className="rounded border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            Quick Payment
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded border border-slate-300 bg-slate-100 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-200"
          >
            Close
          </button>
        </div>
      </div>

      {showLedger && (
        <div className="fixed inset-0 z-30 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="max-h-[90vh] w-full max-w-2xl overflow-auto rounded-lg border border-slate-200 bg-white p-6 shadow-lg">
            <h4 className="text-lg font-semibold text-slate-800">Ledger — {patient.full_name}</h4>
            {ledgerLoading ? (
              <p className="mt-4 text-slate-500">Loading…</p>
            ) : ledgerEntries.length === 0 ? (
              <p className="mt-4 text-slate-500">No ledger entries.</p>
            ) : (
              <div className="mt-4 overflow-x-auto">
                <table className="w-full text-left text-sm text-slate-800">
                  <thead>
                    <tr className="border-b border-slate-200">
                      <th className="pb-2 pr-2 font-medium">Date</th>
                      <th className="pb-2 pr-2 font-medium">Type</th>
                      <th className="pb-2 pr-2 font-medium">Invoice</th>
                      <th className="pb-2 pr-2 font-medium">Amount</th>
                      <th className="pb-2 font-medium">Balance</th>
                    </tr>
                  </thead>
                  <tbody>
                    {ledgerEntries.map((e, i) => (
                      <tr key={i} className="border-b border-slate-100">
                        <td className="py-2 pr-2">{e.date ? new Date(e.date).toLocaleString() : '—'}</td>
                        <td className="py-2 pr-2">{e.type.replace(/_/g, ' ')}</td>
                        <td className="py-2 pr-2">#{e.invoice_id}</td>
                        <td className="py-2 pr-2">{e.amount > 0 ? '+' : ''}{e.amount.toFixed(2)} EGP</td>
                        <td className="py-2">{e.running_balance.toFixed(2)} EGP</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <div className="mt-4 flex justify-end">
              <button type="button" onClick={() => setShowLedger(false)} className="rounded border border-slate-300 px-4 py-2 text-slate-700 hover:bg-slate-50">Close</button>
            </div>
          </div>
        </div>
      )}

      {showQuickPayment && (
        <QuickPaymentSubModal
          patient={patient}
          invoices={unpaidInvoices}
          loading={quickPaymentLoading}
          onClose={() => setShowQuickPayment(false)}
          onSuccess={() => {
            setShowQuickPayment(false)
            onVisitStarted?.()
          }}
        />
      )}
    </div>
  )
}

function QuickPaymentSubModal({
  patient,
  invoices,
  loading,
  onClose,
  onSuccess,
}: {
  patient: PatientSummary
  invoices: InvoiceRow[]
  loading: boolean
  onClose: () => void
  onSuccess: () => void
}) {
  const [selectedInvoiceId, setSelectedInvoiceId] = useState<number | null>(null)
  const [amount, setAmount] = useState('')
  const [method, setMethod] = useState<'Cash' | 'InstaPay' | 'Smart Wallet' | 'Card'>('Cash')
  const [mobile, setMobile] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const selected = invoices.find((i) => i.invoice_id === selectedInvoiceId)
  const maxAmount = selected ? selected.remaining_balance : 0
  const amountNum = Number.parseFloat(amount) || 0

  const handleSubmit = async () => {
    if (!selectedInvoiceId || amountNum <= 0) {
      toast.error('Select an invoice and enter amount')
      return
    }
    if (amountNum > maxAmount) {
      toast.error('Amount cannot exceed remaining balance')
      return
    }
    if ((method === 'InstaPay' || method === 'Smart Wallet') && !mobile.trim()) {
      toast.error('Mobile required for this method')
      return
    }
    setSubmitting(true)
    try {
      const result = await window.api.createPayment({
        invoice_id: selectedInvoiceId,
        method,
        amount: amountNum,
        payment_category: 'appointment_payment',
        mobile_number: (method === 'InstaPay' || method === 'Smart Wallet') ? mobile.trim() : undefined,
      })
      if (result && 'success' in result && result.success) {
        toast.success('Payment recorded')
        onSuccess()
      } else {
        toast.error((result as { error?: string })?.error ?? 'Payment failed')
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Payment failed')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center bg-slate-900/50 p-4">
      <div className="w-full max-w-md rounded-lg border border-slate-200 bg-white p-6 shadow-lg">
        <h4 className="text-lg font-semibold text-slate-800">Quick Payment — {patient.full_name}</h4>
        {loading ? (
          <p className="mt-4 text-slate-500">Loading invoices…</p>
        ) : invoices.length === 0 ? (
          <p className="mt-4 text-slate-500">No unpaid or partial invoices.</p>
        ) : (
          <div className="mt-4 space-y-3">
            <div>
              <label className="block text-xs text-slate-500">Invoice</label>
              <select
                value={selectedInvoiceId ?? ''}
                onChange={(e) => {
                  const id = Number(e.target.value)
                  setSelectedInvoiceId(id || null)
                  const inv = invoices.find((i) => i.invoice_id === id)
                  if (inv) setAmount(String(inv.remaining_balance))
                }}
                className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-slate-800"
              >
                <option value="">Select</option>
                {invoices.map((inv) => (
                  <option key={inv.invoice_id} value={inv.invoice_id}>
                    #{inv.invoice_id} — {inv.remaining_balance.toFixed(2)} EGP due
                  </option>
                ))}
              </select>
            </div>
            {selected && (
              <>
                <div>
                  <label className="block text-xs text-slate-500">Amount (EGP)</label>
                  <input type="number" min={0} max={maxAmount} step={0.01} value={amount} onChange={(e) => setAmount(e.target.value)} className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-slate-800" />
                  <p className="text-xs text-slate-500">Remaining: {maxAmount.toFixed(2)} EGP</p>
                </div>
                <div>
                  <label className="block text-xs text-slate-500">Method</label>
                  <select value={method} onChange={(e) => setMethod(e.target.value as 'Cash' | 'InstaPay' | 'Smart Wallet' | 'Card')} className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-slate-800">
                    <option value="Cash">Cash</option>
                    <option value="Card">Card</option>
                    <option value="InstaPay">InstaPay</option>
                    <option value="Smart Wallet">Smart Wallet</option>
                  </select>
                </div>
                {(method === 'InstaPay' || method === 'Smart Wallet') && (
                  <div>
                    <label className="block text-xs text-slate-500">Mobile</label>
                    <input type="text" value={mobile} onChange={(e) => setMobile(e.target.value)} placeholder="+20..." className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-slate-800" />
                  </div>
                )}
                <div className="flex gap-2 justify-end mt-4">
                  <button type="button" onClick={onClose} className="rounded border border-slate-300 px-4 py-2 text-slate-700 hover:bg-slate-50">Cancel</button>
                  <button type="button" onClick={handleSubmit} disabled={submitting || amountNum <= 0} className="rounded bg-blue-600 px-4 py-2 font-medium text-white hover:bg-blue-700 disabled:opacity-50">{submitting ? 'Saving…' : 'Add payment'}</button>
                </div>
              </>
            )}
          </div>
        )}
        {!loading && invoices.length > 0 && !selected && (
          <div className="mt-4 flex justify-end">
            <button type="button" onClick={onClose} className="rounded border border-slate-300 px-4 py-2 text-slate-700 hover:bg-slate-50">Close</button>
          </div>
        )}
      </div>
    </div>
  )
}
