import { useState, useEffect } from 'react'

interface ClosureSnapshot {
  expected_cash?: number
  payment_method_breakdown?: { method: string; total_in: number; total_out: number; net: number }[]
  refund_totals?: { method: string; total: number }[]
  petty_cash_totals?: { in: number; out: number; net: number }
  wallet_totals?: { instapay: number; smart_wallet: number }
}

interface ReceiptData {
  shift_id: number
  opened_at: string
  opening_cash: number
  opened_by_name: string | null
  closed_at: string
  expected_cash: number
  counted_cash: number
  discrepancy_amount: number
  discrepancy_note: string | null
  closed_by_name: string | null
  closure_snapshot_json: string | null
}

interface ReceiptSystemConfig {
  clinic_name: string | null
  receipt_header_text: string | null
}

interface PrinterSettings {
  paper_width: string | null
  font_scale: number | null
}

interface ShiftClosureReceiptProps {
  closureId: number
  onClose?: () => void
}

export default function ShiftClosureReceipt({ closureId, onClose }: ShiftClosureReceiptProps) {
  const [data, setData] = useState<ReceiptData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [systemConfig, setSystemConfig] = useState<ReceiptSystemConfig | null>(null)
  const [printerSettings, setPrinterSettings] = useState<PrinterSettings | null>(null)

  useEffect(() => {
    let cancelled = false
    window.api.getShiftClosureForReceipt(closureId).then((res) => {
      if (!cancelled) {
        setData(res as ReceiptData | null)
        setError(res ? null : 'Closure not found')
      }
    }).catch((e) => {
      if (!cancelled) setError(e instanceof Error ? e.message : 'Failed to load')
    })
    return () => { cancelled = true }
  }, [closureId])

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

  if (error) return <div className="p-4 text-rose-600">{error}</div>
  if (!data) return <div className="p-4 text-slate-500">Loading…</div>

  const snapshot: ClosureSnapshot | null = data.closure_snapshot_json
    ? (() => {
        try {
          return JSON.parse(data.closure_snapshot_json) as ClosureSnapshot
        } catch {
          return null
        }
      })()
    : null
  const diff = data.discrepancy_amount
  const clinicName = (systemConfig?.clinic_name && systemConfig.clinic_name.trim()) || 'اسم العيادة — Clinic Header'
  const receiptHeaderLine =
    systemConfig?.receipt_header_text && systemConfig.receipt_header_text.trim()
      ? systemConfig.receipt_header_text.trim()
      : ''
  const paperWidth = (printerSettings?.paper_width && printerSettings.paper_width.trim()) || '80mm'
  const fontScale = printerSettings?.font_scale && Number.isFinite(printerSettings.font_scale) ? printerSettings.font_scale : 1

  return (
    <>
      <div className="print:hidden flex items-center justify-between border-b border-slate-200 p-3">
        <h3 className="font-semibold text-slate-800">Shift closure receipt</h3>
        <div className="flex gap-2">
          {onClose && <button type="button" onClick={onClose} className="rounded border border-slate-300 px-3 py-1.5 text-sm">Close</button>}
          <button type="button" onClick={handlePrint} className="rounded bg-slate-800 px-3 py-1.5 text-sm text-white">Print / طباعة</button>
        </div>
      </div>
      <div
        className="hidden print:block mx-auto text-black"
        dir="rtl"
        style={{ width: paperWidth, maxWidth: paperWidth, fontSize: `${12 * fontScale}px` }}
      >
        <div className="text-center border-b border-black pb-2 mb-2">
          <div className="font-bold text-base">{clinicName}</div>
          {receiptHeaderLine && <div className="text-xs">{receiptHeaderLine}</div>}
          <div className="text-xs">إقفال turn — Shift Closure Receipt</div>
        </div>
        <div className="flex justify-between text-sm mb-1">
          <span>رقم الوردية</span>
          <span>{data.shift_id}</span>
        </div>
        <div className="flex justify-between text-sm mb-1">
          <span>فتح بواسطة</span>
          <span>{data.opened_by_name ?? '—'}</span>
        </div>
        <div className="flex justify-between text-sm mb-1">
          <span>إقفال بواسطة</span>
          <span>{data.closed_by_name ?? '—'}</span>
        </div>
        <div className="border-t border-slate-300 pt-2 mt-2">
          <div className="flex justify-between text-sm"><span>رصيد الافتتاح</span><span>{Number(data.opening_cash).toFixed(2)} ج.م</span></div>
          <div className="flex justify-between text-sm"><span>المتوقع في الدرج</span><span>{Number(data.expected_cash).toFixed(2)} ج.م</span></div>
          <div className="flex justify-between text-sm"><span>المعد فعلياً</span><span>{Number(data.counted_cash).toFixed(2)} ج.م</span></div>
          <div className={`flex justify-between text-sm font-medium ${diff !== 0 ? 'text-rose-700' : ''}`}>
            <span>الفرق</span><span>{diff >= 0 ? '+' : ''}{diff.toFixed(2)} ج.م</span>
          </div>
        </div>
        {snapshot?.payment_method_breakdown && snapshot.payment_method_breakdown.length > 0 && (
          <div className="border-t border-slate-300 pt-2 mt-2">
            <div className="font-semibold text-sm mb-1">تفصيل الدفع</div>
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-300">
                  <th className="text-right py-0.5">الطريقة</th>
                  <th className="text-left py-0.5">صافي</th>
                </tr>
              </thead>
              <tbody>
                {snapshot.payment_method_breakdown.map((p) => (
                  <tr key={p.method} className="border-b border-slate-100">
                    <td className="text-right py-0.5">{p.method}</td>
                    <td className="text-left py-0.5">{p.net.toFixed(2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {snapshot?.refund_totals && snapshot.refund_totals.length > 0 && (
          <div className="mt-1 text-xs">
            <span className="font-semibold">المستردات: </span>
            {snapshot.refund_totals.map((r) => `${r.method}: ${r.total.toFixed(2)}`).join('، ')}
          </div>
        )}
        {snapshot?.petty_cash_totals && (
          <div className="mt-1 text-xs">
            <span className="font-semibold">صندوق المصروفات: </span>
            دخول {snapshot.petty_cash_totals.in.toFixed(2)} / خروج {snapshot.petty_cash_totals.out.toFixed(2)} ج.م
          </div>
        )}
        {snapshot?.wallet_totals && (
          <div className="mt-1 text-xs">
            <span className="font-semibold">المحافظ: </span>
            إنستاباي {snapshot.wallet_totals.instapay.toFixed(2)} / المحفظة {snapshot.wallet_totals.smart_wallet.toFixed(2)} ج.م
          </div>
        )}
        <div className="border-t border-slate-300 pt-2 mt-2 text-xs text-slate-600">
          وقت الإقفال: {new Date(data.closed_at).toLocaleString('ar-EG')}
        </div>
        {data.discrepancy_note && (
          <div className="mt-1 text-xs">ملاحظة الفرق: {data.discrepancy_note}</div>
        )}
        <div className="border-t border-black pt-2 mt-2 text-center text-xs text-slate-500">
          Audit footer — إقفال الوردية نهائي
        </div>
      </div>
    </>
  )
}
