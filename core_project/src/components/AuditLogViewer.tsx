import { useCallback, useEffect, useState } from 'react'
import toast from 'react-hot-toast'

interface AuditLogRow {
  id: number
  timestamp: string
  user_id: number | null
  entity_type: string
  entity_id: number | null
  action: string
  old_value: string | null
  new_value: string | null
}

export default function AuditLogViewer() {
  const [rows, setRows] = useState<AuditLogRow[]>([])
  const [loading, setLoading] = useState(true)
  const [limit, setLimit] = useState(100)
  const [offset] = useState(0)
  const [actionFilter, setActionFilter] = useState('')
  const [fromDate, setFromDate] = useState('')
  const [toDate, setToDate] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const list = await window.api.getAuditLog({
        limit,
        offset,
        action: actionFilter.trim() || undefined,
        fromDate: fromDate || undefined,
        toDate: toDate || undefined,
      })
      setRows(Array.isArray(list) ? (list as AuditLogRow[]) : [])
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to load audit log')
      setRows([])
    } finally {
      setLoading(false)
    }
  }, [limit, offset, actionFilter, fromDate, toDate])

  useEffect(() => {
    load()
  }, [load])

  const details = (row: AuditLogRow) => {
    if (row.new_value) return row.new_value
    if (row.old_value) return `was: ${row.old_value}`
    return '—'
  }

  return (
    <div className="rounded-lg border border-slate-200 bg-white p-4">
      <h2 className="text-sm font-semibold text-slate-700 mb-3">Audit Log</h2>
      <div className="flex flex-wrap items-end gap-4 mb-4">
        <div>
          <label className="block text-xs text-slate-500 mb-1">Action</label>
          <input type="text" value={actionFilter} onChange={(e) => setActionFilter(e.target.value)} placeholder="Filter by action" className="rounded border border-slate-300 px-3 py-2 text-slate-800 w-40" />
        </div>
        <div>
          <label className="block text-xs text-slate-500 mb-1">From date</label>
          <input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} className="rounded border border-slate-300 px-3 py-2 text-slate-800" />
        </div>
        <div>
          <label className="block text-xs text-slate-500 mb-1">To date</label>
          <input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} className="rounded border border-slate-300 px-3 py-2 text-slate-800" />
        </div>
        <div>
          <label className="block text-xs text-slate-500 mb-1">Limit</label>
          <input type="number" min={1} max={500} value={limit} onChange={(e) => setLimit(Number(e.target.value) || 100)} className="rounded border border-slate-300 px-3 py-2 text-slate-800 w-20" />
        </div>
        <button type="button" onClick={load} disabled={loading} className="rounded bg-blue-600 px-3 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50">Load</button>
      </div>
      {loading ? (
        <p className="text-sm text-slate-500">Loading…</p>
      ) : rows.length === 0 ? (
        <p className="text-sm text-slate-500">No audit entries.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm text-slate-800 border-collapse">
            <thead>
              <tr className="border-b border-slate-200">
                <th className="pb-2 pr-3 font-medium">Timestamp</th>
                <th className="pb-2 pr-3 font-medium">User</th>
                <th className="pb-2 pr-3 font-medium">Action</th>
                <th className="pb-2 pr-3 font-medium">Entity</th>
                <th className="pb-2 font-medium">Details</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id} className="border-b border-slate-100">
                  <td className="py-2 pr-3">{row.timestamp ? new Date(row.timestamp).toLocaleString() : '—'}</td>
                  <td className="py-2 pr-3">{row.user_id ?? '—'}</td>
                  <td className="py-2 pr-3">{row.action ?? '—'}</td>
                  <td className="py-2 pr-3">{row.entity_type ?? '—'} {row.entity_id != null ? `#${row.entity_id}` : ''}</td>
                  <td className="py-2 max-w-xs truncate" title={details(row)}>{details(row)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
