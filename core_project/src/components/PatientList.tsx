import { useEffect, useState, useCallback, useMemo } from 'react'
import toast from 'react-hot-toast'
import { SearchInput, filterBySearch } from './SearchInput'
import ModalOverlay from './ModalOverlay'
import { formatCurrency, formatDate, formatDateTime } from '../utils/format'

interface PatientRow {
  id: number
  mobile: string
  full_name: string
  gender: string
  dob: string
  address: string | null
  notes: string | null
  registered_at: string
}

interface InvoiceListRow {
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

export default function PatientList() {
  const [patients, setPatients] = useState<PatientRow[]>([])
  const [loading, setLoading] = useState(true)
  const [searchQuery, setSearchQuery] = useState('')
  const [debtModalPatient, setDebtModalPatient] = useState<PatientRow | null>(null)
  const [debtInvoices, setDebtInvoices] = useState<InvoiceListRow[]>([])
  const [debtInvoicesLoading, setDebtInvoicesLoading] = useState(false)
  const [balanceModalPatient, setBalanceModalPatient] = useState<PatientRow | null>(null)
  const [ledgerPatient, setLedgerPatient] = useState<PatientRow | null>(null)
  const [ledgerEntries, setLedgerEntries] = useState<{ date: string; type: string; invoice_id: number; description: string; amount: number; running_balance: number; payment_status?: string }[]>([])
  const [ledgerLoading, setLedgerLoading] = useState(false)
  const [patientBalances, setPatientBalances] = useState<Record<number, number>>({})
  const [detailPatient, setDetailPatient] = useState<PatientRow | null>(null)
  const [refundPatient, setRefundPatient] = useState<PatientRow | null>(null)

  const fetchPatients = useCallback(() => {
    setLoading(true)
    window.api
      .getPatients()
      .then((data) => {
        if (data && typeof data === 'object' && 'error' in data) {
          toast.error((data as { error: string }).error ?? 'Failed to load patients')
          setPatients([])
          return
        }
        if (Array.isArray(data)) {
          setPatients(data as PatientRow[])
        } else {
          setPatients([])
        }
      })
      .catch(() => {
        toast.error('Failed to load patients')
        setPatients([])
      })
      .finally(() => setLoading(false))
  }, [])

  useEffect(() => {
    fetchPatients()
  }, [fetchPatients])

  useEffect(() => {
    if (patients.length === 0) {
      setPatientBalances({})
      return
    }
    const limit = 200
    const toFetch = patients.slice(0, limit)
    Promise.all(toFetch.map((p) => window.api.getPatientBalance(p.id).then((b) => [p.id, b] as const)))
      .then((pairs) => setPatientBalances(Object.fromEntries(pairs)))
      .catch(() => setPatientBalances({}))
  }, [patients])

  const openLedger = useCallback((patient: PatientRow) => {
    setLedgerPatient(patient)
    setLedgerEntries([])
    setLedgerLoading(true)
    window.api
      .getPatientLedger(patient.id)
      .then((list: { date: string; type: string; invoice_id: number; description: string; amount: number; running_balance: number; payment_status?: string }[]) => {
        setLedgerEntries(Array.isArray(list) ? list : [])
      })
      .catch(() => {
        toast.error('Failed to load ledger')
        setLedgerEntries([])
      })
      .finally(() => setLedgerLoading(false))
  }, [])

  const openPayOutstanding = useCallback((patient: PatientRow) => {
    setDebtModalPatient(patient)
    setDebtInvoices([])
    setDebtInvoicesLoading(true)
    window.api
      .getInvoicesByPatientId(patient.id)
      .then((list) => {
        const unpaid = (Array.isArray(list) ? list : []).filter(
          (r: InvoiceListRow) => r.payment_status === 'unpaid' || r.payment_status === 'partial'
        )
        setDebtInvoices(unpaid)
      })
      .catch(() => {
        toast.error('Failed to load invoices')
        setDebtInvoices([])
      })
      .finally(() => setDebtInvoicesLoading(false))
  }, [])

  const filteredPatients = useMemo(
    () => filterBySearch(patients, searchQuery, (p) => `${p.full_name} ${p.mobile}`),
    [patients, searchQuery]
  )

  return (
    <div className="flex flex-1 flex-col overflow-auto overflow-x-hidden bg-slate-50 p-6 min-w-0">
      <div className="rounded-lg border border-slate-200 bg-white p-6 shadow-sm">
        <h2 className="text-lg font-semibold text-slate-800">Patients List</h2>
        <div className="mt-3 flex gap-2">
          <div className="min-w-[200px] flex-1">
            <SearchInput
              id="patient-search-input"
              value={searchQuery}
              onChange={setSearchQuery}
              placeholder="Search by name or mobile"
            />
          </div>
        </div>
        {loading ? (
          <p className="mt-2 text-sm text-slate-500">Loading…</p>
        ) : filteredPatients.length === 0 ? (
          <p className="mt-2 text-sm text-slate-500">No patients match your search.</p>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-sm text-slate-800">
              <thead>
                <tr className="border-b border-slate-200">
                  <th className="pb-2 pr-4 font-medium">Name</th>
                  <th className="pb-2 pr-4 font-medium">Mobile</th>
                  <th className="pb-2 pr-4 font-medium">Gender</th>
                  <th className="pb-2 pr-4 font-medium">DOB</th>
                  <th className="pb-2 pr-4 font-medium">Registered</th>
                  <th className="pb-2 pr-4 font-medium text-right">Balance</th>
                  <th className="pb-2 font-medium">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredPatients.map((p) => {
                  const balance = patientBalances[p.id] ?? null
                  const balanceNum = balance ?? 0
                  return (
                    <tr key={p.id} className="border-b border-slate-100">
                      <td className="py-3 pr-4">
                        <button
                          type="button"
                          onClick={() => setDetailPatient(p)}
                          className="font-medium text-blue-600 hover:underline text-left"
                        >
                          {p.full_name ?? '—'}
                        </button>
                      </td>
                      <td className="py-3 pr-4">{p.mobile ?? '—'}</td>
                      <td className="py-3 pr-4">{p.gender ?? '—'}</td>
                      <td className="py-3 pr-4">{formatDate(p.dob)}</td>
                      <td className="py-3 pr-4">{formatDateTime(p.registered_at)}</td>
                      <td className="py-3 pr-4 text-right">
                        {balance === null ? (
                          <span className="text-slate-400">—</span>
                        ) : balanceNum > 0 ? (
                          <span className="font-medium text-red-600">{formatCurrency(balanceNum)}</span>
                        ) : balanceNum < 0 ? (
                          <span className="font-medium text-blue-600">{formatCurrency(balanceNum)}</span>
                        ) : (
                          <span className="text-slate-500">{formatCurrency(0)}</span>
                        )}
                      </td>
                      <td className="py-3 flex gap-2 flex-wrap items-center">
                        <button
                          type="button"
                          onClick={() => openLedger(p)}
                          className="rounded bg-slate-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-700"
                        >
                          Ledger
                        </button>
                        <button
                          type="button"
                          onClick={() => openPayOutstanding(p)}
                          className="rounded bg-violet-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-violet-700"
                        >
                          Pay Outstanding
                        </button>
                        <button
                          type="button"
                          onClick={() => setBalanceModalPatient(p)}
                          className="rounded border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          Add Payment
                        </button>
                        <button
                          type="button"
                          onClick={() => setRefundPatient(p)}
                          className="rounded bg-rose-100 px-3 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-200"
                        >
                          Refund
                        </button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {debtModalPatient && (
        <PayOutstandingModal
          patient={debtModalPatient}
          invoices={debtInvoices}
          loading={debtInvoicesLoading}
          onClose={() => setDebtModalPatient(null)}
          onSuccess={() => {
            setDebtModalPatient(null)
          }}
        />
      )}

      {balanceModalPatient && (
        <AddPaymentToBalanceModal
          patient={balanceModalPatient}
          onClose={() => setBalanceModalPatient(null)}
          onSuccess={() => setBalanceModalPatient(null)}
        />
      )}

      {ledgerPatient && (
        <PatientLedgerModal
          patient={ledgerPatient}
          entries={ledgerEntries}
          loading={ledgerLoading}
          onClose={() => setLedgerPatient(null)}
        />
      )}

      <ModalOverlay
        open={detailPatient != null}
        onClose={() => setDetailPatient(null)}
        title={detailPatient ? detailPatient.full_name : 'Patient details'}
        maxWidth="md"
      >
        {detailPatient && (
          <PatientDetailContent
            patient={detailPatient}
            balance={patientBalances[detailPatient.id] ?? null}
            onClose={() => setDetailPatient(null)}
            onLedger={() => { openLedger(detailPatient); setDetailPatient(null) }}
            onPayOutstanding={() => { openPayOutstanding(detailPatient); setDetailPatient(null) }}
            onAddPayment={() => { setBalanceModalPatient(detailPatient); setDetailPatient(null) }}
            onRefund={() => { setRefundPatient(detailPatient); setDetailPatient(null) }}
          />
        )}
      </ModalOverlay>

      {refundPatient && (
        <RefundPatientModal
          patient={refundPatient}
          onClose={() => setRefundPatient(null)}
          onSuccess={() => { setRefundPatient(null); fetchPatients() }}
        />
      )}
    </div>
  )
}

function PatientDetailContent({
  patient,
  balance,
  onClose,
  onLedger,
  onPayOutstanding,
  onAddPayment,
  onRefund,
}: {
  patient: PatientRow
  balance: number | null
  onClose: () => void
  onLedger: () => void
  onPayOutstanding: () => void
  onAddPayment: () => void
  onRefund: () => void
}) {
  return (
    <div className="space-y-4">
      <p className="text-sm text-slate-600">{patient.mobile}</p>
      <dl className="grid grid-cols-2 gap-2 text-sm">
        <dt className="text-slate-500">Gender</dt><dd>{patient.gender ?? '—'}</dd>
        <dt className="text-slate-500">DOB</dt><dd>{formatDate(patient.dob)}</dd>
        <dt className="text-slate-500">Registered</dt><dd>{formatDateTime(patient.registered_at)}</dd>
        <dt className="text-slate-500">Balance</dt>
        <dd>
          {balance === null ? '—' : balance > 0 ? <span className="text-red-600 font-medium">{formatCurrency(balance)}</span> : balance < 0 ? <span className="text-blue-600 font-medium">{formatCurrency(balance)}</span> : formatCurrency(0)}
        </dd>
      </dl>
      {patient.address && <p className="text-sm text-slate-600">Address: {patient.address}</p>}
      {patient.notes && <p className="text-sm text-slate-600">Notes: {patient.notes}</p>}
      <div className="flex flex-wrap gap-2 pt-2">
        <button type="button" onClick={onLedger} className="rounded bg-slate-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-slate-700">Ledger</button>
        <button type="button" onClick={onPayOutstanding} className="rounded bg-violet-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-violet-700">Pay Outstanding</button>
        <button type="button" onClick={onAddPayment} className="rounded border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50">Add Payment</button>
        <button type="button" onClick={onRefund} className="rounded bg-rose-100 px-3 py-1.5 text-sm font-medium text-rose-700 hover:bg-rose-200">Refund</button>
        <button type="button" onClick={onClose} className="rounded border border-slate-300 px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50">Close</button>
      </div>
    </div>
  )
}

function RefundPatientModal({
  patient,
  onClose,
  onSuccess,
}: {
  patient: PatientRow
  onClose: () => void
  onSuccess: () => void
}) {
  const [invoices, setInvoices] = useState<InvoiceListRow[]>([])
  const [loading, setLoading] = useState(true)
  const [selectedInvoiceId, setSelectedInvoiceId] = useState<number | null>(null)
  const [amount, setAmount] = useState('')
  const [method, setMethod] = useState<string>('Cash')
  const [wallet_mobile, setWalletMobile] = useState('')
  const [reference, setReference] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [activePaymentMethods, setActivePaymentMethods] = useState<{ id: number; name: string; type: string; receiving_number: string | null }[]>([])

  useEffect(() => {
    window.api.getInvoicesByPatientId(patient.id).then((list) => {
      const arr = Array.isArray(list) ? list : []
      const withPaid = arr
        .map((r: InvoiceListRow) => ({ ...r, paidBalance: r.final_total - r.remaining_balance }))
        .filter((r: InvoiceListRow & { paidBalance: number }) => r.paidBalance > 0)
      setInvoices(withPaid)
    }).finally(() => setLoading(false))
  }, [patient.id])
  useEffect(() => {
    window.api.getActivePaymentMethods().then((list) => setActivePaymentMethods(Array.isArray(list) ? list : [])).catch(() => {})
  }, [])

  const selected = invoices.find((i: InvoiceListRow & { paidBalance?: number }) => i.invoice_id === selectedInvoiceId) as (InvoiceListRow & { paidBalance?: number }) | undefined
  const maxRefund = selected?.paidBalance ?? 0
  const amountNum = Number.parseFloat(amount) || 0
  const selectedMethod = activePaymentMethods.find((m) => m.name === method)
  const needsMobile = selectedMethod?.type === 'instapay' || selectedMethod?.type === 'wallet'

  const handleSubmit = async () => {
    if (selectedInvoiceId == null || amountNum <= 0) {
      toast.error('Select an invoice and enter amount')
      return
    }
    if (amountNum > maxRefund) {
      toast.error(`Refund cannot exceed paid balance (${maxRefund.toFixed(2)} EGP)`)
      return
    }
    if (needsMobile && !wallet_mobile.trim()) {
      toast.error('Mobile number required for this method')
      return
    }
    setSubmitting(true)
    try {
      const result = await window.api.refundInvoicePayment({
        invoiceId: selectedInvoiceId,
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
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/60 p-4">
      <div className="w-full max-w-md rounded-lg border border-slate-200 bg-white p-6 shadow-xl">
        <h4 className="text-lg font-semibold text-slate-800">Refund — {patient.full_name}</h4>
        {loading ? (
          <p className="mt-4 text-slate-500">Loading invoices…</p>
        ) : invoices.length === 0 ? (
          <div className="mt-4">
            <p className="text-slate-500">No refundable invoices (no paid balance on any invoice).</p>
            <div className="mt-4 flex justify-end">
              <button type="button" onClick={onClose} className="rounded border border-slate-300 px-4 py-2 text-slate-700 hover:bg-slate-50">Close</button>
            </div>
          </div>
        ) : (
          <>
            <div className="mt-4">
              <label className="block text-xs text-slate-500">Invoice</label>
              <select
                value={selectedInvoiceId ?? ''}
                onChange={(e) => { setSelectedInvoiceId(e.target.value ? Number(e.target.value) : null); setAmount('') }}
                className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-slate-800"
              >
                <option value="">—</option>
                {invoices.map((inv: InvoiceListRow & { paidBalance?: number }) => (
                  <option key={inv.invoice_id} value={inv.invoice_id}>
                    #{inv.invoice_id} — Paid: {((inv as { paidBalance?: number }).paidBalance ?? 0).toFixed(2)} EGP
                  </option>
                ))}
              </select>
            </div>
            {selected && (
              <>
                <p className="mt-2 text-sm text-slate-600">Max refund: {formatCurrency(maxRefund)}</p>
                <div className="mt-2">
                  <label className="block text-xs text-slate-500">Amount (EGP)</label>
                  <input
                    type="number"
                    min={0}
                    step={1}
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    onWheel={(e) => e.currentTarget.blur()}
                    className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-slate-800"
                  />
                </div>
                <div className="mt-2">
                  <label className="block text-xs text-slate-500">Method</label>
                  <select value={method} onChange={(e) => setMethod(e.target.value)} className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-slate-800">
                    {(activePaymentMethods.length ? activePaymentMethods : [{ id: 0, name: 'Cash', type: 'cash', receiving_number: null }, { id: 0, name: 'Card', type: 'card', receiving_number: null }, { id: 0, name: 'InstaPay', type: 'instapay', receiving_number: null }, { id: 0, name: 'Wallet', type: 'wallet', receiving_number: null }]).map((m) => (
                      <option key={m.id || m.name} value={m.name}>{m.name}</option>
                    ))}
                  </select>
                </div>
                {needsMobile && (
                  <>
                    <div className="mt-2">
                      <label className="block text-xs text-slate-500">Mobile (required)</label>
                      <input type="text" value={wallet_mobile} onChange={(e) => setWalletMobile(e.target.value)} className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-slate-800" />
                    </div>
                    <div className="mt-2">
                      <label className="block text-xs text-slate-500">Reference</label>
                      <input type="text" value={reference} onChange={(e) => setReference(e.target.value)} className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-slate-800" />
                    </div>
                  </>
                )}
              </>
            )}
            <div className="mt-6 flex justify-end gap-2">
              <button type="button" onClick={onClose} className="rounded border border-slate-300 px-4 py-2 text-slate-700 hover:bg-slate-50">Cancel</button>
              <button type="button" onClick={handleSubmit} disabled={submitting || amountNum <= 0 || amountNum > maxRefund} className="rounded bg-rose-600 px-4 py-2 font-medium text-white hover:bg-rose-700 disabled:opacity-50">{submitting ? 'Processing…' : 'Refund'}</button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}

function PatientLedgerModal({
  patient,
  entries,
  loading,
  onClose,
}: {
  patient: PatientRow
  entries: { date: string; type: string; invoice_id: number; description: string; amount: number; running_balance: number; payment_status?: string }[]
  loading: boolean
  onClose: () => void
}) {
  const statusBadge = (status?: string) => {
    if (!status) return null
    const map: Record<string, { label: string; className: string }> = {
      paid: { label: 'مدفوع', className: 'bg-emerald-100 text-emerald-800' },
      partial: { label: 'جزئي', className: 'bg-blue-100 text-blue-800' },
      overpaid: { label: 'رصيد دائن', className: 'bg-violet-100 text-violet-800' },
      unpaid: { label: 'متأخر', className: 'bg-amber-100 text-amber-800' },
    }
    const s = map[status] ?? { label: status, className: 'bg-slate-100 text-slate-700' }
    return <span className={`rounded px-2 py-0.5 text-xs font-medium ${s.className}`}>{s.label}</span>
  }
  return (
    <div className="fixed inset-0 z-10 flex items-center justify-center bg-slate-900/50 p-4">
      <div className="max-h-[90vh] w-full max-w-3xl overflow-auto rounded-lg border border-slate-200 bg-white p-6 shadow-lg">
        <h4 className="text-lg font-semibold text-slate-800">Patient ledger — {patient.full_name}</h4>
        <p className="text-sm text-slate-600">{patient.mobile}</p>
        {loading ? (
          <p className="mt-4 text-slate-500">Loading…</p>
        ) : entries.length === 0 ? (
          <p className="mt-4 text-slate-500">No ledger entries.</p>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-sm text-slate-800 border-collapse">
              <thead>
                <tr className="border-b border-slate-200">
                  <th className="pb-2 pr-2 font-medium">Date</th>
                  <th className="pb-2 pr-2 font-medium">Type</th>
                  <th className="pb-2 pr-2 font-medium">Invoice</th>
                  <th className="pb-2 pr-2 font-medium">Description</th>
                  <th className="pb-2 pr-2 font-medium text-right">Amount</th>
                  <th className="pb-2 pr-2 font-medium text-right">Running balance</th>
                  <th className="pb-2 font-medium">Status</th>
                </tr>
              </thead>
              <tbody>
                {entries.map((e, i) => (
                  <tr key={i} className="border-b border-slate-100">
                    <td className="py-2 pr-2">{e.date ? new Date(e.date).toLocaleString() : '—'}</td>
                    <td className="py-2 pr-2">{e.type.replace(/_/g, ' ')}</td>
                    <td className="py-2 pr-2">#{e.invoice_id}</td>
                    <td className="py-2 pr-2">{e.description}</td>
                    <td className="py-2 pr-2 text-right">{e.amount > 0 ? '+' : ''}{e.amount.toFixed(2)} EGP</td>
                    <td className="py-2 pr-2 text-right font-medium">{e.running_balance.toFixed(2)} EGP</td>
                    <td className="py-2">{e.type === 'invoice_created' ? statusBadge(e.payment_status) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="mt-4 flex justify-end">
          <button type="button" onClick={onClose} className="rounded border border-slate-300 px-4 py-2 text-slate-700 hover:bg-slate-50">Close</button>
        </div>
      </div>
    </div>
  )
}

function PayOutstandingModal({
  patient,
  invoices,
  loading,
  onClose,
  onSuccess,
}: {
  patient: PatientRow
  invoices: InvoiceListRow[]
  loading: boolean
  onClose: () => void
  onSuccess: () => void
}) {
  const [selectedInvoiceId, setSelectedInvoiceId] = useState<number | null>(null)
  const [method, setMethod] = useState<'Cash' | 'InstaPay' | 'Smart Wallet'>('Cash')
  const [amount, setAmount] = useState('')
  const [mobile, setMobile] = useState('')
  const [reference, setReference] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const selected = invoices.find((i) => i.invoice_id === selectedInvoiceId)
  const remaining = selected?.remaining_balance ?? 0
  const amountNum = Number.parseFloat(amount) || 0

  const handleSubmit = async () => {
    if (selectedInvoiceId == null) {
      toast.error('Select an invoice')
      return
    }
    if (amountNum <= 0) {
      toast.error('Enter a valid amount')
      return
    }
    if (amountNum > remaining) {
      toast.error(`Amount cannot exceed remaining balance (${remaining.toFixed(2)} EGP)`)
      return
    }
    if ((method === 'InstaPay' || method === 'Smart Wallet') && !mobile.trim()) {
      toast.error('Mobile number required for this method')
      return
    }
    setSubmitting(true)
    try {
      const result = await window.api.createPayment({
        invoice_id: selectedInvoiceId,
        method,
        amount: amountNum,
        payment_category: 'debt_payment',
        mobile_number: method !== 'Cash' ? mobile : undefined,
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
      <div className="w-full max-w-lg rounded-lg border border-slate-200 bg-white p-6 shadow-lg">
        <h4 className="text-lg font-semibold text-slate-800">Pay outstanding balance</h4>
        <p className="mt-1 text-sm text-slate-600">{patient.full_name} · {patient.mobile}</p>

        {loading ? (
          <p className="mt-4 text-sm text-slate-500">Loading invoices…</p>
        ) : invoices.length === 0 ? (
          <p className="mt-4 text-sm text-slate-500">No unpaid or partial invoices for this patient.</p>
        ) : (
          <>
            <div className="mt-4">
              <label className="block text-xs text-slate-500">Select invoice</label>
              <select
                value={selectedInvoiceId ?? ''}
                onChange={(e) => {
                  setSelectedInvoiceId(e.target.value ? Number(e.target.value) : null)
                  setAmount('')
                }}
                className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-slate-800"
              >
                <option value="">—</option>
                {invoices.map((inv) => (
                  <option key={inv.invoice_id} value={inv.invoice_id}>
                    Invoice #{inv.invoice_id} — {inv.remaining_balance.toFixed(2)} EGP remaining · {inv.doctor_name} · {new Date(inv.appointment_date).toLocaleDateString()}
                  </option>
                ))}
              </select>
            </div>

            {selected && (
              <div className="mt-4 space-y-3">
                <p className="text-sm text-slate-600">Remaining: {remaining.toFixed(2)} EGP</p>
                <div>
                  <label className="block text-xs text-slate-500">Payment method</label>
                  <select
                    value={method}
                    onChange={(e) => setMethod(e.target.value as 'Cash' | 'InstaPay' | 'Smart Wallet')}
                    className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-slate-800"
                  >
                    <option value="Cash">Cash</option>
                    <option value="InstaPay">InstaPay</option>
                    <option value="Smart Wallet">Smart Wallet</option>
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
                    placeholder={remaining.toFixed(2)}
                    className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-slate-800"
                  />
                </div>
                {(method === 'InstaPay' || method === 'Smart Wallet') && (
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
            )}
          </>
        )}

        <div className="mt-6 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded border border-slate-300 px-4 py-2 text-slate-700 hover:bg-slate-50"
          >
            Close
          </button>
          {invoices.length > 0 && selectedInvoiceId != null && (
            <button
              type="button"
              onClick={handleSubmit}
              disabled={submitting || amountNum <= 0 || amountNum > remaining}
              className="rounded bg-violet-600 px-4 py-2 font-medium text-white hover:bg-violet-700 disabled:opacity-50"
            >
              {submitting ? 'Saving…' : 'Record payment'}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

function AddPaymentToBalanceModal({
  patient,
  onClose,
  onSuccess,
}: {
  patient: PatientRow
  onClose: () => void
  onSuccess: () => void
}) {
  const [method, setMethod] = useState<'Cash' | 'InstaPay' | 'Smart Wallet' | 'Card'>('Cash')
  const [amount, setAmount] = useState('')
  const [wallet_mobile, setWalletMobile] = useState('')
  const [reference, setReference] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const amountNum = Number.parseFloat(amount) || 0

  const handleSubmit = async () => {
    if (amountNum <= 0) {
      toast.error('Enter a valid amount')
      return
    }
    if ((method === 'InstaPay' || method === 'Smart Wallet') && !wallet_mobile.trim()) {
      toast.error('Mobile number is required for this method')
      return
    }
    setSubmitting(true)
    try {
      const result = await window.api.addPaymentToPatientBalance({
        patientId: patient.id,
        amount: amountNum,
        method,
        wallet_mobile: wallet_mobile.trim() || undefined,
        reference: reference.trim() || undefined,
      })
      if ('error' in result) {
        toast.error(result.error ?? 'Payment failed')
        return
      }
      const r = result as { success: true; total_allocated: number; allocated: { invoice_id: number; amount: number }[] }
      toast.success(`Payment recorded. Allocated ${r.total_allocated.toFixed(2)} EGP across ${r.allocated.length} invoice(s).`)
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
        <h4 className="text-lg font-semibold text-slate-800">Add payment to balance</h4>
        <p className="mt-1 text-sm text-slate-600">{patient.full_name} · {patient.mobile}</p>
        <p className="mt-1 text-xs text-slate-500">Amount will be applied to oldest unpaid invoices first.</p>
        <div className="mt-4 space-y-3">
          <div>
            <label className="block text-xs text-slate-500">Method</label>
            <select
              value={method}
              onChange={(e) => setMethod(e.target.value as 'Cash' | 'InstaPay' | 'Smart Wallet' | 'Card')}
              className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-slate-800"
            >
              <option value="Cash">Cash</option>
              <option value="InstaPay">InstaPay</option>
              <option value="Smart Wallet">Smart Wallet</option>
              <option value="Card">Card</option>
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
          </div>
          {(method === 'InstaPay' || method === 'Smart Wallet') && (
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
            disabled={submitting || amountNum <= 0}
            className="rounded bg-blue-600 px-4 py-2 font-medium text-white hover:bg-blue-700 disabled:opacity-50"
          >
            {submitting ? 'Saving…' : 'Add payment'}
          </button>
        </div>
      </div>
    </div>
  )
}

/** Reserved for future wallet overview UI; CreditWalletModal/UseWalletModal used inline. */
export function WalletModal({
  patient,
  onClose,
  onSuccess,
}: {
  patient: PatientRow
  onClose: () => void
  onSuccess: () => void
}) {
  const [balance, setBalance] = useState<number | null>(null)
  const [loading, setLoading] = useState(true)
  const [showCredit, setShowCredit] = useState(false)
  const [showUseWallet, setShowUseWallet] = useState(false)
  const [showTransactions, setShowTransactions] = useState(false)
  const [transactions, setTransactions] = useState<{ id: number; amount: number; direction: string; type: string; created_at: string; note: string | null }[]>([])

  useEffect(() => {
    let cancelled = false
    window.api.wallet.getBalance(patient.id).then((r) => {
      if (!cancelled && r.success && 'data' in r) setBalance(r.data)
      else if (!cancelled) setBalance(0)
    }).finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [patient.id])

  const refreshBalance = () => {
    window.api.wallet.getBalance(patient.id).then((r) => {
      if (r.success && 'data' in r) setBalance(r.data)
    })
  }

  const loadTransactions = () => {
    setShowTransactions(true)
    window.api.wallet.getTransactions(patient.id).then((r) => {
      if (r.success && 'data' in r) setTransactions(r.data as { id: number; amount: number; direction: string; type: string; created_at: string; note: string | null }[])
    })
  }

  const balanceNum = balance ?? 0
  const isNegative = balanceNum < 0

  return (
    <div className="fixed inset-0 z-10 flex items-center justify-center bg-slate-900/50 p-4">
      <div className="w-full max-w-md rounded-lg border border-slate-200 bg-white p-6 shadow-lg">
        <h4 className="text-lg font-semibold text-slate-800">Patient Wallet — {patient.full_name}</h4>
        <p className="mt-1 text-sm text-slate-600">{patient.mobile}</p>
        {loading ? (
          <p className="mt-4 text-slate-500">Loading…</p>
        ) : (
          <>
            <div className={`mt-4 rounded border p-3 ${isNegative ? 'border-rose-300 bg-rose-50' : 'border-slate-200 bg-slate-50'}`}>
              <p className="text-xs text-slate-500">{isNegative ? 'رصيد مستحق للمريض' : 'الرصيد الحالي'}</p>
              <p className={`text-xl font-semibold ${isNegative ? 'text-rose-700' : 'text-emerald-700'}`}>
                {balanceNum.toFixed(2)} EGP
              </p>
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setShowCredit(true)}
                className="rounded bg-blue-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-700"
              >
                Add Credit
              </button>
              <button
                type="button"
                onClick={() => setShowUseWallet(true)}
                disabled={balanceNum <= 0}
                className="rounded bg-violet-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-violet-700 disabled:opacity-50"
              >
                Use Wallet
              </button>
              <button
                type="button"
                onClick={loadTransactions}
                className="rounded border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                View Transactions
              </button>
            </div>
          </>
        )}
        <div className="mt-6 flex justify-end">
          <button type="button" onClick={onClose} className="rounded border border-slate-300 px-4 py-2 text-slate-700 hover:bg-slate-50">Close</button>
        </div>
      </div>

      {showCredit && (
        <CreditWalletModal
          patient={patient}
          onClose={() => { setShowCredit(false); refreshBalance() }}
          onSuccess={() => { setShowCredit(false); refreshBalance() }}
        />
      )}
      {showUseWallet && (
        <UseWalletModal
          patient={patient}
          currentBalance={balanceNum}
          onClose={() => setShowUseWallet(false)}
          onSuccess={() => { setShowUseWallet(false); refreshBalance(); onSuccess() }}
        />
      )}
      {showTransactions && (
        <div className="fixed inset-0 z-20 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="max-h-[80vh] w-full max-w-lg overflow-auto rounded-lg border border-slate-200 bg-white p-6 shadow-lg">
            <h4 className="text-lg font-semibold text-slate-800">Wallet transactions</h4>
            {transactions.length === 0 ? (
              <p className="mt-4 text-slate-500">No transactions.</p>
            ) : (
              <table className="mt-4 w-full text-sm text-slate-800">
                <thead>
                  <tr className="border-b border-slate-200">
                    <th className="pb-2 text-left">Date</th>
                    <th className="pb-2 text-left">Type</th>
                    <th className="pb-2 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {transactions.map((t) => (
                    <tr key={t.id} className="border-b border-slate-100">
                      <td className="py-1">{t.created_at ? new Date(t.created_at).toLocaleString() : '—'}</td>
                      <td className="py-1">{t.type}</td>
                      <td className="py-1 text-right">{t.direction === 'credit' ? '+' : '-'}{t.amount.toFixed(2)} EGP</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            <div className="mt-4 flex justify-end">
              <button type="button" onClick={() => setShowTransactions(false)} className="rounded border border-slate-300 px-4 py-2 text-slate-700 hover:bg-slate-50">Close</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function CreditWalletModal({ patient, onClose, onSuccess }: { patient: PatientRow; onClose: () => void; onSuccess: () => void }) {
  const [amount, setAmount] = useState('')
  const [note, setNote] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const amountNum = Number.parseFloat(amount) || 0
  const handleSubmit = async () => {
    if (amountNum <= 0) {
      toast.error('Enter a valid amount')
      return
    }
    setSubmitting(true)
    try {
      const r = await window.api.wallet.credit({ patientId: patient.id, amount: amountNum, type: 'manual_credit', note: note.trim() || undefined })
      if (!r.success || 'error' in r) {
        toast.error((r as { error: string }).error ?? 'Failed')
        return
      }
      toast.success('Wallet credited')
      onSuccess()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed')
    } finally {
      setSubmitting(false)
    }
  }
  return (
    <div className="fixed inset-0 z-20 flex items-center justify-center bg-slate-900/50 p-4">
      <div className="w-full max-w-sm rounded-lg border border-slate-200 bg-white p-6 shadow-lg">
        <h4 className="text-lg font-semibold text-slate-800">Add credit to wallet</h4>
        <div className="mt-4 space-y-3">
          <div>
            <label className="block text-xs text-slate-500">Amount (EGP)</label>
            <input type="number" min={0} step={0.01} value={amount} onChange={(e) => setAmount(e.target.value)} className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-slate-800" />
          </div>
          <div>
            <label className="block text-xs text-slate-500">Note (optional)</label>
            <input type="text" value={note} onChange={(e) => setNote(e.target.value)} className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-slate-800" />
          </div>
        </div>
        <div className="mt-6 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded border border-slate-300 px-4 py-2 text-slate-700 hover:bg-slate-50">Cancel</button>
          <button type="button" onClick={handleSubmit} disabled={submitting || amountNum <= 0} className="rounded bg-blue-600 px-4 py-2 font-medium text-white hover:bg-blue-700 disabled:opacity-50">{submitting ? 'Saving…' : 'Add credit'}</button>
        </div>
      </div>
    </div>
  )
}

function UseWalletModal({
  patient,
  currentBalance,
  onClose,
  onSuccess,
}: {
  patient: PatientRow
  currentBalance: number
  onClose: () => void
  onSuccess: () => void
}) {
  const [invoices, setInvoices] = useState<InvoiceListRow[]>([])
  const [loading, setLoading] = useState(true)
  const [selectedInvoiceId, setSelectedInvoiceId] = useState<number | null>(null)
  const [amount, setAmount] = useState('')
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    window.api.getInvoicesByPatientId(patient.id).then((list) => {
      const unpaid = (Array.isArray(list) ? list : []).filter(
        (r: InvoiceListRow) => r.payment_status === 'unpaid' || r.payment_status === 'partial'
      )
      setInvoices(unpaid)
    }).finally(() => setLoading(false))
  }, [patient.id])

  const selected = invoices.find((i) => i.invoice_id === selectedInvoiceId)
  const remaining = selected?.remaining_balance ?? 0
  const amountNum = Number.parseFloat(amount) || 0

  const handleSubmit = async () => {
    if (selectedInvoiceId == null || amountNum <= 0) {
      toast.error('Select an invoice and enter amount')
      return
    }
    if (amountNum > currentBalance) {
      toast.error('Amount cannot exceed wallet balance')
      return
    }
    if (amountNum > remaining) {
      toast.error(`Amount cannot exceed invoice remaining (${remaining.toFixed(2)} EGP)`)
      return
    }
    setSubmitting(true)
    try {
      const r = await window.api.wallet.debit({ patientId: patient.id, amount: amountNum, invoiceId: selectedInvoiceId })
      if (!r.success || 'error' in r) {
        toast.error((r as { error: string }).error ?? 'Failed')
        return
      }
      toast.success('Payment applied from wallet')
      onSuccess()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="fixed inset-0 z-20 flex items-center justify-center bg-slate-900/50 p-4">
      <div className="w-full max-w-md rounded-lg border border-slate-200 bg-white p-6 shadow-lg">
        <h4 className="text-lg font-semibold text-slate-800">Use wallet to pay invoice</h4>
        <p className="mt-1 text-sm text-slate-500">Wallet balance: {currentBalance.toFixed(2)} EGP</p>
        {loading ? (
          <p className="mt-4 text-slate-500">Loading invoices…</p>
        ) : invoices.length === 0 ? (
          <p className="mt-4 text-slate-500">No unpaid or partial invoices.</p>
        ) : (
          <>
            <div className="mt-4">
              <label className="block text-xs text-slate-500">Invoice</label>
              <select
                value={selectedInvoiceId ?? ''}
                onChange={(e) => { setSelectedInvoiceId(e.target.value ? Number(e.target.value) : null); setAmount('') }}
                className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-slate-800"
              >
                <option value="">—</option>
                {invoices.map((inv) => (
                  <option key={inv.invoice_id} value={inv.invoice_id}>
                    #{inv.invoice_id} — {inv.remaining_balance.toFixed(2)} EGP · {inv.doctor_name}
                  </option>
                ))}
              </select>
            </div>
            {selected && (
              <>
                <p className="mt-2 text-sm text-slate-600">Remaining: {remaining.toFixed(2)} EGP</p>
                <div className="mt-2">
                  <label className="block text-xs text-slate-500">Amount (EGP)</label>
                  <input type="number" min={0} step={0.01} value={amount} onChange={(e) => setAmount(e.target.value)} placeholder={Math.min(remaining, currentBalance).toFixed(2)} className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-slate-800" />
                </div>
              </>
            )}
          </>
        )}
        <div className="mt-6 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded border border-slate-300 px-4 py-2 text-slate-700 hover:bg-slate-50">Cancel</button>
          {invoices.length > 0 && selectedInvoiceId != null && (
            <button type="button" onClick={handleSubmit} disabled={submitting || amountNum <= 0 || amountNum > currentBalance || amountNum > remaining} className="rounded bg-violet-600 px-4 py-2 font-medium text-white hover:bg-violet-700 disabled:opacity-50">{submitting ? 'Applying…' : 'Apply'}</button>
          )}
        </div>
      </div>
    </div>
  )
}
