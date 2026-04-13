import { useCallback, useEffect, useState } from 'react'
import toast from 'react-hot-toast'
import { useLocale } from '../locale/LocaleContext'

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

const adminInvoicesMessages = {
  heading: { en: 'Invoices', ar: 'الفواتير' },
  from: { en: 'From', ar: 'من' },
  to: { en: 'To', ar: 'إلى' },
  paymentStatus: { en: 'Payment status', ar: 'حالة الدفع' },
  doctor: { en: 'Doctor', ar: 'الطبيب' },
  all: { en: 'All', ar: 'الكل' },
  statusPaid: { en: 'Paid', ar: 'مدفوع' },
  statusPartial: { en: 'Partial', ar: 'جزئي' },
  statusUnpaid: { en: 'Unpaid', ar: 'غير مدفوع' },
  load: { en: 'Load', ar: 'تحميل' },
  exportCsv: { en: 'Export CSV', ar: 'تصدير CSV' },
  loading: { en: 'Loading…', ar: 'جاري التحميل…' },
  colId: { en: 'ID', ar: 'المعرّف' },
  colPatient: { en: 'Patient', ar: 'المريض' },
  colApptId: { en: 'Appt ID', ar: 'رقم الموعد' },
  colTotal: { en: 'Total', ar: 'الإجمالي' },
  colPaid: { en: 'Paid', ar: 'المدفوع' },
  colRemaining: { en: 'Remaining', ar: 'المتبقي' },
  colStatus: { en: 'Status', ar: 'الحالة' },
  colDate: { en: 'Date', ar: 'التاريخ' },
  colDoctor: { en: 'Doctor', ar: 'الطبيب' },
} as const

function paymentStatusLabel(status: string, t: (k: keyof typeof adminInvoicesMessages, m: typeof adminInvoicesMessages) => string): string {
  if (status === 'paid') return t('statusPaid', adminInvoicesMessages)
  if (status === 'partial') return t('statusPartial', adminInvoicesMessages)
  if (status === 'unpaid') return t('statusUnpaid', adminInvoicesMessages)
  return status
}

export default function AdminInvoices() {
  const { t, direction } = useLocale()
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
      toast.error(e instanceof Error ? e.message : 'Failed to load invoices')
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
    const headers = ['id', 'patient', 'appointment_id', 'invoice_total', 'total_paid', 'remaining_balance', 'status', 'date', 'doctor']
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
    a.download = `invoices-${fromDate}-${toDate}.csv`
    a.click()
    URL.revokeObjectURL(url)
    toast.success('CSV downloaded')
  }, [rows, fromDate, toDate])

  const totalPaid = (r: InvoiceRow) => r.final_total - r.remaining_balance

  return (
    <div className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm" dir={direction}>
      <h2 className="text-lg font-semibold text-slate-800 mb-3">{t('heading', adminInvoicesMessages)}</h2>
      <div className="flex flex-wrap items-end gap-4 mb-4">
        <div>
          <label className="block text-xs text-slate-500 mb-1">{t('from', adminInvoicesMessages)}</label>
          <input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} className="rounded border border-slate-300 px-3 py-2 text-slate-800" />
        </div>
        <div>
          <label className="block text-xs text-slate-500 mb-1">{t('to', adminInvoicesMessages)}</label>
          <input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} className="rounded border border-slate-300 px-3 py-2 text-slate-800" />
        </div>
        <div>
          <label className="block text-xs text-slate-500 mb-1">{t('paymentStatus', adminInvoicesMessages)}</label>
          <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="rounded border border-slate-300 px-3 py-2 text-slate-800">
            <option value="">{t('all', adminInvoicesMessages)}</option>
            <option value="paid">{t('statusPaid', adminInvoicesMessages)}</option>
            <option value="partial">{t('statusPartial', adminInvoicesMessages)}</option>
            <option value="unpaid">{t('statusUnpaid', adminInvoicesMessages)}</option>
          </select>
        </div>
        <div>
          <label className="block text-xs text-slate-500 mb-1">{t('doctor', adminInvoicesMessages)}</label>
          <select value={doctorId === '' ? '' : doctorId} onChange={(e) => setDoctorId(e.target.value === '' ? '' : Number(e.target.value))} className="rounded border border-slate-300 px-3 py-2 text-slate-800 min-w-[140px]">
            <option value="">{t('all', adminInvoicesMessages)}</option>
            {doctors.map((d) => (
              <option key={d.id} value={d.id}>{d.name}</option>
            ))}
          </select>
        </div>
        <button type="button" onClick={load} className="rounded bg-blue-600 px-3 py-2 text-sm font-medium text-white hover:bg-blue-700">{t('load', adminInvoicesMessages)}</button>
        <button type="button" onClick={exportCSV} className="rounded border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">{t('exportCsv', adminInvoicesMessages)}</button>
      </div>
      <div className="overflow-x-auto">
        {loading ? (
          <p className="text-slate-500">{t('loading', adminInvoicesMessages)}</p>
        ) : (
          <table className="w-full text-left text-sm text-slate-800 border-collapse">
            <thead>
              <tr className="border-b border-slate-200">
                <th className="pb-2 pr-4 font-medium">{t('colId', adminInvoicesMessages)}</th>
                <th className="pb-2 pr-4 font-medium">{t('colPatient', adminInvoicesMessages)}</th>
                <th className="pb-2 pr-4 font-medium">{t('colApptId', adminInvoicesMessages)}</th>
                <th className="pb-2 pr-4 font-medium">{t('colTotal', adminInvoicesMessages)}</th>
                <th className="pb-2 pr-4 font-medium">{t('colPaid', adminInvoicesMessages)}</th>
                <th className="pb-2 pr-4 font-medium">{t('colRemaining', adminInvoicesMessages)}</th>
                <th className="pb-2 pr-4 font-medium">{t('colStatus', adminInvoicesMessages)}</th>
                <th className="pb-2 pr-4 font-medium">{t('colDate', adminInvoicesMessages)}</th>
                <th className="pb-2 pr-4 font-medium">{t('colDoctor', adminInvoicesMessages)}</th>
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
                  <td className="py-2 pr-4">{paymentStatusLabel(r.payment_status, t)}</td>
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
