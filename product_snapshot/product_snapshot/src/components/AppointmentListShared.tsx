import { useCallback, useEffect, useState, type ReactNode } from 'react'
import toast from 'react-hot-toast'
import VisitWorkflowModal from './VisitWorkflowModal'
import { SearchInput, filterBySearch } from './SearchInput'
import { appointmentService } from '../domain/services/appointmentService'

export interface AppointmentRow {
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

const today = () => new Date().toISOString().slice(0, 10)

interface AppointmentListSharedProps {
  userRole?: string | null
  title?: string
  /** Rendered on the right of the title row (e.g. primary actions). */
  headerRight?: ReactNode
  /** Shift-gated new booking (shown on empty list). */
  onEmptyNewBooking?: () => void
}

export default function AppointmentListShared({
  title = 'Appointments',
  headerRight,
  onEmptyNewBooking,
}: AppointmentListSharedProps) {
  const [appointments, setAppointments] = useState<AppointmentRow[]>([])
  const [listLoading, setListLoading] = useState(true)
  const [apptFrom, setApptFrom] = useState(today())
  const [apptTo, setApptTo] = useState(today())
  const [apptStatus, setApptStatus] = useState<string>('')
  const [searchQuery, setSearchQuery] = useState('')
  const [visitId, setVisitId] = useState<number | null>(null)
  const [invoiceModalId, setInvoiceModalId] = useState<number | null>(null)
  const [apptModalId, setApptModalId] = useState<number | null>(null)

  const loadAppointments = useCallback(async () => {
    setListLoading(true)
    try {
      const filters: { fromDate?: string; toDate?: string; status?: string } = {}
      if (apptFrom) filters.fromDate = apptFrom
      if (apptTo) filters.toDate = apptTo
      if (apptStatus) filters.status = apptStatus
      const list = await window.api.getAllAppointments(filters)
      setAppointments((list ?? []) as AppointmentRow[])
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to load appointments')
      setAppointments([])
    } finally {
      setListLoading(false)
    }
  }, [apptFrom, apptTo, apptStatus])

  useEffect(() => {
    loadAppointments()
  }, [loadAppointments])

  const cancelAppt = useCallback(async (id: number) => {
    if (!confirm('Cancel this appointment? Invoice will be zeroed.')) return
    try {
      const res = await appointmentService.cancel(id)
      if (res && 'error' in res) {
        toast.error((res as { error: string }).error)
        return
      }
      loadAppointments()
      toast.success('Appointment cancelled')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Cancel failed')
    }
  }, [loadAppointments])

  const updateStatus = useCallback(
    async (id: number, status: 'pending' | 'completed') => {
      try {
        const res = await window.api.setAppointmentWorkflowStatus({ appointmentId: id, status })
        if (res && 'error' in res) {
          toast.error((res as { error: string }).error)
          return
        }
        toast.success(status === 'completed' ? 'Appointment marked as completed' : 'Appointment marked as pending')
        loadAppointments()
      } catch (e) {
        toast.error(e instanceof Error ? e.message : 'Failed to update status')
      }
    },
    [loadAppointments]
  )

  const filteredAppointments = filterBySearch(appointments, searchQuery, (a) => a.patient_name + ' ' + a.patient_mobile)
  const visitRow = appointments.find((a) => a.id === visitId)
  const apptEditRow = appointments.find((a) => a.id === apptModalId)

  return (
    <div className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold text-slate-800">{title}</h2>
        {headerRight}
      </div>
      <div className="flex flex-wrap items-end gap-4 mb-4">
        <div className="min-w-[200px]">
          <SearchInput value={searchQuery} onChange={setSearchQuery} placeholder="Search by patient name or mobile" />
        </div>
        <div>
          <label className="block text-xs text-slate-500 mb-1">From date</label>
          <input type="date" value={apptFrom} onChange={(e) => setApptFrom(e.target.value)} className="rounded border border-slate-300 px-3 py-2 text-slate-800" />
        </div>
        <div>
          <label className="block text-xs text-slate-500 mb-1">To date</label>
          <input type="date" value={apptTo} onChange={(e) => setApptTo(e.target.value)} className="rounded border border-slate-300 px-3 py-2 text-slate-800" />
        </div>
        <div>
          <label className="block text-xs text-slate-500 mb-1">Status</label>
          <select value={apptStatus} onChange={(e) => setApptStatus(e.target.value)} className="rounded border border-slate-300 px-3 py-2 text-slate-800">
            <option value="">All</option>
            <option value="pending">Pending</option>
            <option value="completed">Completed</option>
            <option value="cancelled">Cancelled</option>
          </select>
        </div>
        <button type="button" onClick={loadAppointments} className="rounded bg-blue-600 px-3 py-2 text-sm font-medium text-white hover:bg-blue-700">Load</button>
      </div>
      {listLoading ? (
        <p className="py-8 text-center text-sm text-slate-500">Loading…</p>
      ) : appointments.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-4 rounded-lg border border-dashed border-slate-200 bg-slate-50/80 px-6 py-10 text-center">
          <p className="text-base font-medium text-slate-800" dir="rtl">
            لا توجد مواعيد
          </p>
          <p className="text-sm text-slate-600" dir="ltr">
            No appointments
          </p>
          {onEmptyNewBooking && (
            <button
              type="button"
              onClick={() => onEmptyNewBooking()}
              className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700"
            >
              <span dir="rtl">حجز جديد</span>
              <span className="mx-1 text-blue-200">·</span>
              <span dir="ltr">New booking</span>
            </button>
          )}
        </div>
      ) : filteredAppointments.length === 0 ? (
        <p className="py-6 text-center text-sm text-slate-500">No appointments match your search.</p>
      ) : (
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm text-slate-800 border-collapse">
          <thead>
            <tr className="border-b border-slate-200">
              <th className="pb-2 pr-4 font-medium">Date</th>
              <th className="pb-2 pr-4 font-medium">Patient</th>
              <th className="pb-2 pr-4 font-medium">Specialty → Doctor</th>
              <th className="pb-2 pr-4 font-medium">Status</th>
              <th className="pb-2 pr-4 font-medium">Payment</th>
              <th className="pb-2 pr-4 font-medium">Actions</th>
            </tr>
          </thead>
          <tbody>
            {filteredAppointments.map((row) => (
              <tr key={row.id} className="border-b border-slate-100">
                <td className="py-2 pr-4">
                  <span
                    className={`inline-block h-2 w-2 rounded-full mr-2 ${
                      row.status === 'cancelled' ? 'bg-slate-300' : row.is_paid === 1 ? 'bg-emerald-500' : row.total_paid > 0 ? 'bg-amber-500' : 'bg-blue-500'
                    }`}
                    aria-hidden="true"
                  />
                  {row.appointment_date}
                </td>
                <td className="py-2 pr-4">{row.patient_name} ({row.patient_mobile})</td>
                <td className="py-2 pr-4">{row.specialty_name} → {row.doctor_name}</td>
                <td className="py-2 pr-4">{row.status}</td>
                <td className="py-2 pr-4">{row.payment_methods} · {row.total_paid.toFixed(2)} / {row.final_total.toFixed(2)} EGP {row.is_paid ? '✓' : '(unpaid)'}</td>
                <td className="py-2 pr-4 flex gap-2 flex-wrap">
                  <button
                    type="button"
                    onClick={() => setVisitId(row.id)}
                    className="rounded bg-slate-700 px-2 py-1 text-xs font-medium text-white hover:bg-slate-800"
                  >
                    Start Visit
                  </button>
                  <button
                    type="button"
                    onClick={() => setInvoiceModalId(row.id)}
                    className="rounded border border-slate-300 px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    View invoice
                  </button>
                  {row.status !== 'cancelled' && (
                    <>
                      <button
                        type="button"
                        onClick={() => updateStatus(row.id, 'completed')}
                        className="rounded bg-emerald-100 px-2 py-1 text-xs font-medium text-emerald-700 hover:bg-emerald-200"
                      >
                        Mark completed
                      </button>
                      <button
                        type="button"
                        onClick={() => updateStatus(row.id, 'pending')}
                        className="rounded bg-slate-100 px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-200"
                      >
                        Mark pending
                      </button>
                    </>
                  )}
                  {row.status !== 'cancelled' && row.is_paid === 0 && (
                    <button
                      type="button"
                      onClick={() => setApptModalId(row.id)}
                      className="rounded border border-slate-300 px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      Edit
                    </button>
                  )}
                  {row.status !== 'cancelled' && (
                    <button
                      type="button"
                      onClick={() => cancelAppt(row.id)}
                      className="rounded bg-red-100 px-2 py-1 text-xs font-medium text-red-700 hover:bg-red-200"
                    >
                      Cancel
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      )}

      {visitRow && (
        <VisitWorkflowModal appointment={visitRow} onClose={() => setVisitId(null)} onRefresh={loadAppointments} />
      )}

      {invoiceModalId != null && (
        <InvoiceModal appointmentId={invoiceModalId} onClose={() => setInvoiceModalId(null)} onPaymentAdded={loadAppointments} />
      )}

      {apptEditRow && apptModalId != null && (
        <AppointmentEditModal
          appointmentId={apptEditRow.id}
          initialDate={apptEditRow.appointment_date}
          initialNotes={apptEditRow.notes ?? ''}
          isPaid={apptEditRow.is_paid === 1}
          onClose={() => setApptModalId(null)}
          onSaved={() => { loadAppointments(); setApptModalId(null) }}
        />
      )}
    </div>
  )
}

function AppointmentEditModal({
  appointmentId,
  initialDate,
  initialNotes,
  isPaid,
  onClose,
  onSaved,
}: {
  appointmentId: number
  initialDate: string
  initialNotes: string
  isPaid: boolean
  onClose: () => void
  onSaved: () => void
}) {
  const [appointmentDate, setAppointmentDate] = useState(initialDate.slice(0, 16).replace(' ', 'T'))
  const [notes, setNotes] = useState(initialNotes)
  const [discount, setDiscount] = useState('0')
  const [saving, setSaving] = useState(false)
  useEffect(() => {
    window.api.getInvoiceByAppointmentId(appointmentId).then((res: unknown) => {
      const r = res as { invoice?: { discount?: number } } | null
      const inv = r?.invoice
      if (inv && inv.discount != null) setDiscount(String(inv.discount))
    }).catch(() => {})
  }, [appointmentId])
  const save = async () => {
    setSaving(true)
    try {
      const dateStr = appointmentDate.slice(0, 16).replace('T', ' ')
      const discountNum = Number.parseFloat(discount) || 0
      const res = await appointmentService.update(appointmentId, { datetime: dateStr, notes, discount: discountNum })
      if (res && 'error' in res) {
        toast.error((res as { error: string }).error)
        return
      }
      toast.success('Updated')
      onSaved()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed')
    } finally {
      setSaving(false)
    }
  }
  if (isPaid) return null
  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50" onClick={onClose}>
      <div className="bg-white rounded-lg p-4 w-full max-w-sm shadow-xl text-slate-800" onClick={(e) => e.stopPropagation()}>
        <h3 className="font-semibold mb-3">Edit appointment (unpaid only)</h3>
        <label className="block text-xs text-slate-500 mb-1">Date & time</label>
        <input type="datetime-local" value={appointmentDate} onChange={(e) => setAppointmentDate(e.target.value)} className="w-full rounded border border-slate-300 px-3 py-2 mb-2" />
        <label className="block text-xs text-slate-500 mb-1">Discount (EGP)</label>
        <input type="number" min={0} step={0.01} value={discount} onChange={(e) => setDiscount(e.target.value)} className="w-full rounded border border-slate-300 px-3 py-2 mb-2" />
        <label className="block text-xs text-slate-500 mb-1">Notes</label>
        <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} className="w-full rounded border border-slate-300 px-3 py-2 mb-4" />
        <div className="flex gap-2 justify-end">
          <button type="button" onClick={onClose} className="rounded px-3 py-1.5 text-sm font-medium border border-slate-300 bg-white text-slate-700 hover:bg-slate-50">Cancel</button>
          <button type="button" onClick={save} disabled={saving} className="rounded px-3 py-1.5 text-sm font-medium bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50">Save</button>
        </div>
      </div>
    </div>
  )
}

function InvoiceModal({ appointmentId, onClose, onPaymentAdded }: { appointmentId: number; onClose: () => void; onPaymentAdded?: () => void }) {
  const [inv, setInv] = useState<{
    invoice?: { invoice_id: number; total: number; discount: number; final_total: number; payment_status?: string }
    payments?: { id: number; amount: number; payment_method: string; payment_direction?: string }[]
    totals?: { remaining_balance: number; net_paid: number }
  } | null>(null)
  const [showAddPayment, setShowAddPayment] = useState(false)
  const refresh = useCallback(() => {
    window.api.getInvoiceByAppointmentId(appointmentId).then((res: unknown) => {
      setInv(res as typeof inv)
    }).catch(() => setInv(null))
  }, [appointmentId])
  useEffect(() => { refresh() }, [refresh])
  const invInvoice = inv?.invoice
  const remaining = inv?.totals?.remaining_balance ?? 0
  const totalPaid = inv?.totals?.net_paid ?? 0
  const status = (invInvoice?.payment_status as string | undefined) ?? (totalPaid <= 0 ? 'unpaid' : remaining <= 0 ? 'paid' : 'partial')
  const badgeClasses = status === 'paid' ? 'bg-emerald-100 text-emerald-700' : status === 'partial' ? 'bg-amber-100 text-amber-700' : 'bg-red-100 text-red-700'
  const label = status === 'paid' ? 'Paid' : status === 'partial' ? 'Partially paid' : 'Unpaid'

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50" onClick={onClose}>
      <div className="bg-white rounded-lg p-4 w-full max-w-md shadow-xl text-slate-800 max-h-[80vh] overflow-auto" onClick={(e) => e.stopPropagation()}>
        <h3 className="font-semibold mb-3">Invoice</h3>
        {inv && invInvoice && (
          <>
            <p className="text-sm text-slate-600">Total: {invInvoice.total} EGP · Discount: {invInvoice.discount} EGP · Final: {invInvoice.final_total} EGP</p>
            <div className="mt-3 flex flex-wrap items-center gap-3 text-sm">
              <span>Paid: <span className="font-semibold">{totalPaid.toFixed(2)} EGP</span></span>
              <span>Due: <span className="font-semibold">{remaining.toFixed(2)} EGP</span></span>
              <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${badgeClasses}`}>{label}</span>
            </div>
            {remaining > 0 && (
              <button type="button" onClick={() => setShowAddPayment(true)} className="mt-3 rounded bg-blue-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-700">Add payment</button>
            )}
            {(inv.payments?.length ?? 0) > 0 && (
              <div className="mt-3 text-sm">
                <p className="font-medium">Payments</p>
                {inv.payments!.map((p, i) => (
                  <p key={p.id ?? i}>{p.payment_direction === 'out' ? 'Refund ' : ''}{p.payment_method}: {p.payment_direction === 'out' ? '-' : ''}{p.amount} EGP</p>
                ))}
              </div>
            )}
          </>
        )}
        <div className="mt-4">
          <button type="button" onClick={onClose} className="rounded px-3 py-1.5 text-sm font-medium bg-blue-600 text-white hover:bg-blue-700">Close</button>
        </div>
      </div>
      {showAddPayment && inv?.invoice && (
        <AddPaymentModal
          invoiceId={inv.invoice.invoice_id}
          remainingBalance={remaining}
          onClose={() => setShowAddPayment(false)}
          onSuccess={() => { setShowAddPayment(false); refresh(); onPaymentAdded?.() }}
        />
      )}
    </div>
  )
}

function AddPaymentModal({
  invoiceId,
  remainingBalance,
  onClose,
  onSuccess,
}: {
  invoiceId: number
  remainingBalance: number
  onClose: () => void
  onSuccess: () => void
}) {
  const [method, setMethod] = useState<'Cash' | 'InstaPay' | 'Smart Wallet' | 'Card'>('Cash')
  const [amount, setAmount] = useState('')
  const [wallet_mobile, setWalletMobile] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const amountNum = Number.parseFloat(amount) || 0
  const handleSubmit = async () => {
    if (amountNum <= 0) { toast.error('Enter a valid amount'); return }
    if (amountNum > remainingBalance) { toast.error('Amount cannot exceed remaining balance'); return }
    if ((method === 'InstaPay' || method === 'Smart Wallet') && !wallet_mobile.trim()) { toast.error('Mobile required'); return }
    setSubmitting(true)
    try {
      const result = await window.api.addPaymentToInvoice({ invoiceId, amount: amountNum, method, wallet_mobile: wallet_mobile.trim() || undefined })
      if (result && 'error' in result) { toast.error((result as { error: string }).error); return }
      toast.success('Payment recorded')
      onSuccess()
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Failed') }
    finally { setSubmitting(false) }
  }
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/50 p-4">
      <div className="w-full max-w-md rounded-lg border border-slate-200 bg-white p-6 shadow-lg">
        <h4 className="text-lg font-semibold text-slate-800">Add payment</h4>
        <p className="mt-1 text-sm text-slate-500">Remaining: {remainingBalance.toFixed(2)} EGP</p>
        <div className="mt-4 space-y-3">
          <div>
            <label className="block text-xs text-slate-500">Method</label>
            <select value={method} onChange={(e) => setMethod(e.target.value as 'Cash' | 'InstaPay' | 'Smart Wallet' | 'Card')} className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-slate-800">
              <option value="Cash">Cash</option>
              <option value="InstaPay">InstaPay</option>
              <option value="Smart Wallet">Smart Wallet</option>
              <option value="Card">Card</option>
            </select>
          </div>
          <div>
            <label className="block text-xs text-slate-500">Amount (EGP)</label>
            <input type="number" min={0} step={0.01} value={amount} onChange={(e) => setAmount(e.target.value)} className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-slate-800" />
          </div>
          {(method === 'InstaPay' || method === 'Smart Wallet') && (
            <div>
              <label className="block text-xs text-slate-500">Mobile</label>
              <input type="text" value={wallet_mobile} onChange={(e) => setWalletMobile(e.target.value)} className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-slate-800" />
            </div>
          )}
        </div>
        <div className="mt-6 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded border border-slate-300 px-4 py-2 text-slate-700 hover:bg-slate-50">Cancel</button>
          <button type="button" onClick={handleSubmit} disabled={submitting || amountNum <= 0} className="rounded bg-blue-600 px-4 py-2 font-medium text-white hover:bg-blue-700 disabled:opacity-50">{submitting ? 'Saving…' : 'Save'}</button>
        </div>
      </div>
    </div>
  )
}
