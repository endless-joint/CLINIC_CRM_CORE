import { useState, useCallback, useEffect } from 'react'
import { appConfig } from '@config/app.config'

interface ShiftLiveSummary {
  opening_balance: number
  expected_cash: number
  payment_breakdown: { method: string; total_in: number; total_out: number; net: number }[]
  refund_totals: { method: string; total: number }[]
  petty_cash_totals: { in: number; out: number; net: number }
  wallet_cash_impact: { instapay: number; smart_wallet: number }
  movement_timeline: { timestamp: string; type: 'payment' | 'refund' | 'petty'; amount: number; reference_id: number; user_id: number | null }[]
}

interface ShiftControlPanelProps {
  shiftId: number
  refreshIntervalMs?: number
}

export default function ShiftControlPanel({ shiftId, refreshIntervalMs = appConfig.timeouts.shiftLiveSummaryPollMs }: ShiftControlPanelProps) {
  const [summary, setSummary] = useState<ShiftLiveSummary | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const data = await window.api.getShiftLiveSummary(shiftId)
      setSummary(data as ShiftLiveSummary | null)
      setError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load shift summary')
      setSummary(null)
    }
  }, [shiftId])

  useEffect(() => {
    load()
    const t = setInterval(load, refreshIntervalMs)
    return () => clearInterval(t)
  }, [load, refreshIntervalMs])

  if (error) return <div className="rounded border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</div>
  if (!summary) return <div className="text-sm text-slate-500">Loading shift metrics…</div>

  return (
    <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm">
      <div className="grid grid-cols-2 gap-x-4 gap-y-1 sm:grid-cols-4">
        <div>
          <span className="text-slate-500">Opening balance</span>
          <p className="font-semibold text-slate-900">{summary.opening_balance.toFixed(2)} EGP</p>
        </div>
        <div>
          <span className="text-slate-500">Expected cash</span>
          <p className="font-semibold text-emerald-700">{summary.expected_cash.toFixed(2)} EGP</p>
        </div>
        <div>
          <span className="text-slate-500">Petty cash (in/out)</span>
          <p className="font-medium text-slate-800">+{summary.petty_cash_totals.in.toFixed(2)} / −{summary.petty_cash_totals.out.toFixed(2)}</p>
        </div>
        <div>
          <span className="text-slate-500">Wallet impact</span>
          <p className="font-medium text-slate-800">InstaPay: {summary.wallet_cash_impact.instapay.toFixed(2)} · Wallet: {summary.wallet_cash_impact.smart_wallet.toFixed(2)}</p>
        </div>
      </div>
      {summary.payment_breakdown.length > 0 && (
        <div>
          <span className="text-slate-600 font-medium">Payments by method</span>
          <ul className="mt-1 space-y-0.5">
            {summary.payment_breakdown.map((p) => (
              <li key={p.method} className="flex justify-between">
                <span>{p.method}</span>
                <span>In: {p.total_in.toFixed(2)} · Out: {p.total_out.toFixed(2)} · Net: {p.net.toFixed(2)} EGP</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {summary.refund_totals.length > 0 && (
        <div>
          <span className="text-slate-600 font-medium">Refund totals</span>
          <ul className="mt-1">
            {summary.refund_totals.map((r) => (
              <li key={r.method} className="flex justify-between">
                <span>{r.method}</span>
                <span className="text-rose-600">−{r.total.toFixed(2)} EGP</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div>
        <span className="text-slate-600 font-medium">Timeline</span>
        <ul className="mt-1 max-h-32 overflow-y-auto space-y-0.5 text-xs">
          {summary.movement_timeline.length === 0 && <li className="text-slate-500">No movements yet</li>}
          {summary.movement_timeline.map((m, i) => (
            <li key={`${m.timestamp}-${m.reference_id}-${i}`} className="flex justify-between border-b border-slate-100 py-0.5">
              <span className="text-slate-500">{new Date(m.timestamp).toLocaleTimeString()}</span>
              <span className={m.amount >= 0 ? 'text-emerald-600' : 'text-rose-600'}>
                {m.type}: {m.amount >= 0 ? '+' : ''}{m.amount.toFixed(2)} EGP
              </span>
              <span className="text-slate-400">#{m.reference_id}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}
