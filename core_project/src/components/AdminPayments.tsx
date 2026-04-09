import { useCallback, useEffect, useState } from 'react'
import toast from 'react-hot-toast'

interface InvoiceRow {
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

const today = () => new Date().toISOString().slice(0, 10)

export default function AdminPayments() {
  const [rows, setRows] = useState<InvoiceRow[]>([])
  const [loading, setLoading] = useState(true)
  const [fromDate, setFromDate] = useState(today())
  const [toDate, setToDate] = useState(today())
  const [statusFilter, setStatusFilter] = useState<string>('')
  const [doctorId, setDoctorId] = useState<number | ''>('')
  const [doctors, setDoctors] = useState<{ id: number; name: string; specialty_id: number }[]>([])

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const filters: { fromDate?: string; toDate?: string; payment_status?: string; doctorId?: number } = {
        fromDate,
        toDate,
      }
      if (statusFilter) filters.payment_status = statusFilter
      if (doctorId !== '') filters.doctorId = doctorId
      const list = await window.api.getAllInvoices(filters)
      setRows((list ?? []) as InvoiceRow[])
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to load payments')
      setRows([])
    } finally {
      setLoading(false)
    }
  }, [fromDate, toDate, statusFilter, doctorId])

  useEffect(() => {
    load()
  }, [load])

  useEffect(() => {
    window.api.getAllDoctors().then((list: unknown) => {
      const arr = Array.isArray(list) ? list : []
      setDoctors(arr as { id: number; name: string; specialty_id: number }[])
    }).catch(() => setDoctors([]))
  }, [])

  const exportCSV = useCallback(() => {
    const headers = ['invoice_id', 'patient', 'appointment_id', 'invoice_total', 'total_paid', 'remaining_balance', 'status', 'date', 'doctor']
    const totalPaid = (r: InvoiceRow) => r.final_total - r.remaining_balance
    const lines = [headers.join(',')]
    for (const r of rows) {
      lines.push([
        r.invoice_id,
        `"${(r.patient_name || '').replace(/"/g, '""')}"`,
        r.appointment_id,
        r.final_total.toFixed(2),
        totalPaid(r).toFixed(2),
        r.remaining_balance.toFixed(2),
        r.payment_status,
        r.appointment_date,
        `"${(r.doctor_name || '').replace(/"/g, '""')}"`,
      ].join(','))
    }
    const csv = lines.join('\n')
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `payments-${fromDate}-${toDate}.csv`
    a.click()
    URL.revokeObjectURL(url)
    toast.success('CSV downloaded')
  }, [rows, fromDate, toDate])

  const totalPaid = (r: InvoiceRow) => r.final_total - r.remaining_balance

  return (
    <div className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
      <h2 className="text-lg font-semibold text-slate-800 mb-3">Payments (by invoice)</h2>
      <div className="flex flex-wrap items-end gap-4 mb-4">
        <div>
          <label className="block text-xs text-slate-500 mb-1">From</label>
          <input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} className="rounded border border-slate-300 px-3 py-2 text-slate-800" />
        </div>
        <div>
          <label className="block text-xs text-slate-500 mb-1">To</label>
          <input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} className="rounded border border-slate-300 px-3 py-2 text-slate-800" />
        </div>
        <div>
          <label className="block text-xs text-slate-500 mb-1">Payment status</label>
          <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="rounded border border-slate-300 px-3 py-2 text-slate-800">
            <option value="">All</option>
            <option value="paid">Paid</option>
            <option value="partial">Partial</option>
            <option value="unpaid">Unpaid</option>
          </select>
        </div>
        <div>
          <label className="block text-xs text-slate-500 mb-1">Doctor</label>
          <select value={doctorId === '' ? '' : doctorId} onChange={(e) => setDoctorId(e.target.value === '' ? '' : Number(e.target.value))} className="rounded border border-slate-300 px-3 py-2 text-slate-800 min-w-[140px]">
            <option value="">All</option>
            {doctors.map((d) => (
              <option key={d.id} value={d.id}>{d.name}</option>
            ))}
          </select>
        </div>
        <button type="button" onClick={load} className="rounded bg-blue-600 px-3 py-2 text-sm font-medium text-white hover:bg-blue-700">Load</button>
        <button type="button" onClick={exportCSV} className="rounded border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">Export CSV</button>
      </div>
      <div className="overflow-x-auto">
        {loading ? (
          <p className="text-slate-500">Loading…</p>
        ) : (
          <table className="w-full text-left text-sm text-slate-800 border-collapse">
            <thead>
              <tr className="border-b border-slate-200">
                <th className="pb-2 pr-4 font-medium">Invoice ID</th>
                <th className="pb-2 pr-4 font-medium">Patient</th>
                <th className="pb-2 pr-4 font-medium">Appt ID</th>
                <th className="pb-2 pr-4 font-medium">Total</th>
                <th className="pb-2 pr-4 font-medium">Paid</th>
                <th className="pb-2 pr-4 font-medium">Remaining</th>
                <th className="pb-2 pr-4 font-medium">Status</th>
                <th className="pb-2 pr-4 font-medium">Date</th>
                <th className="pb-2 pr-4 font-medium">Doctor</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.invoice_id} className="border-b border-slate-100">
                  <td className="py-2 pr-4">{r.invoice_id}</td>
                  <td className="py-2 pr-4">{r.patient_name} ({r.patient_mobile})</td>
                  <td className="py-2 pr-4">{r.appointment_id}</td>
                  <td className="py-2 pr-4">{r.final_total.toFixed(2)}</td>
                  <td className="py-2 pr-4">{totalPaid(r).toFixed(2)}</td>
                  <td className="py-2 pr-4">{r.remaining_balance.toFixed(2)}</td>
                  <td className="py-2 pr-4">{r.payment_status}</td>
                  <td className="py-2 pr-4">{r.appointment_date}</td>
                  <td className="py-2 pr-4">{r.doctor_name}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  )
}
