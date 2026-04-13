import { useEffect, useState } from 'react'
import toast from 'react-hot-toast'
import { formatCurrency } from '../utils/format'

export interface RefundPatientModalPatient {
  id: number
  full_name: string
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

export default function RefundPatientModal({
  patient,
  onClose,
  onSuccess,
  initialInvoiceId,
}: {
  patient: RefundPatientModalPatient
  onClose: () => void
  onSuccess: () => void
  /** When set, selects this invoice once loaded if it has refundable balance. */
  initialInvoiceId?: number | null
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
    window.api
      .getInvoicesByPatientId(patient.id)
      .then((list) => {
        const arr = Array.isArray(list) ? list : []
        const withPaid = arr
          .map((r: InvoiceListRow) => ({ ...r, paidBalance: r.final_total - r.remaining_balance }))
          .filter((r: InvoiceListRow & { paidBalance: number }) => r.paidBalance > 0)
        setInvoices(withPaid)
      })
      .finally(() => setLoading(false))
  }, [patient.id])

  useEffect(() => {
    if (initialInvoiceId == null || invoices.length === 0) return
    const match = invoices.find((i) => i.invoice_id === initialInvoiceId)
    if (match && (match.final_total - match.remaining_balance) > 0) {
      setSelectedInvoiceId(initialInvoiceId)
    }
  }, [initialInvoiceId, invoices])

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
              <button type="button" onClick={onClose} className="rounded border border-slate-300 px-4 py-2 text-slate-700 hover:bg-slate-50">
                Close
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="mt-4">
              <label className="block text-xs text-slate-500">Invoice</label>
              <select
                value={selectedInvoiceId ?? ''}
                onChange={(e) => {
                  setSelectedInvoiceId(e.target.value ? Number(e.target.value) : null)
                  setAmount('')
                }}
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
                  <select
                    value={method}
                    onChange={(e) => setMethod(e.target.value)}
                    className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-slate-800"
                  >
                    {(activePaymentMethods.length
                      ? activePaymentMethods
                      : [
                          { id: 0, name: 'Cash', type: 'cash', receiving_number: null },
                          { id: 0, name: 'Card', type: 'card', receiving_number: null },
                          { id: 0, name: 'InstaPay', type: 'instapay', receiving_number: null },
                          { id: 0, name: 'Wallet', type: 'wallet', receiving_number: null },
                        ]
                    ).map((m) => (
                      <option key={m.id || m.name} value={m.name}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                </div>
                {needsMobile && (
                  <>
                    <div className="mt-2">
                      <label className="block text-xs text-slate-500">Mobile (required)</label>
                      <input
                        type="text"
                        value={wallet_mobile}
                        onChange={(e) => setWalletMobile(e.target.value)}
                        className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-slate-800"
                      />
                    </div>
                    <div className="mt-2">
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
              </>
            )}
            <div className="mt-6 flex justify-end gap-2">
              <button type="button" onClick={onClose} className="rounded border border-slate-300 px-4 py-2 text-slate-700 hover:bg-slate-50">
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSubmit}
                disabled={submitting || amountNum <= 0 || amountNum > maxRefund}
                className="rounded bg-rose-600 px-4 py-2 font-medium text-white hover:bg-rose-700 disabled:opacity-50"
              >
                {submitting ? 'Processing…' : 'Refund'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
