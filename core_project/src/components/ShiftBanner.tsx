import { useState, useCallback, useEffect } from 'react'
import toast from 'react-hot-toast'
import ShiftControlPanel from './ShiftControlPanel'
import ShiftClosureReceipt from './ShiftClosureReceipt'

interface ShiftRow {
  id: number
  opened_at: string
  opening_cash: number
  status: string
  closed_at?: string | null
  closing_cash_counted?: number | null
  closing_cash_expected?: number | null
  difference_amount?: number | null
  opened_by_user_id?: number | null
  opened_by_username?: string | null
}

type ClosureStep = 1 | 2 | 3 | 4 | 5

interface ClosureSnapshot {
  expected_cash: number
  payment_method_breakdown: { method: string; total_in: number; total_out: number; net: number }[]
  refund_totals: { method: string; total: number }[]
  petty_cash_totals: { in: number; out: number; net: number }
  wallet_totals: { instapay: number; smart_wallet: number }
}

export default function ShiftBanner() {
  const [shift, setShift] = useState<ShiftRow | null>(null)
  const [expectedBalance, setExpectedBalance] = useState<number | null>(null)
  const [openModal, setOpenModal] = useState(false)
  const [closeModal, setCloseModal] = useState(false)
  const [closureStep, setClosureStep] = useState<ClosureStep>(1)
  const [closureSnapshot, setClosureSnapshot] = useState<ClosureSnapshot | null>(null)
  const [openAmount, setOpenAmount] = useState('')
  const [closeAmount, setCloseAmount] = useState('')
  const [discrepancyNote, setDiscrepancyNote] = useState('')
  const [showControlPanel, setShowControlPanel] = useState(false)
  const [pettyModal, setPettyModal] = useState(false)
  const [pettyAmount, setPettyAmount] = useState('')
  const [pettyDesc, setPettyDesc] = useState('')
  const [pettyDir, setPettyDir] = useState<'in' | 'out'>('out')
  const [loading, setLoading] = useState(false)
  const [printClosureId, setPrintClosureId] = useState<number | null>(null)

  const loadShift = useCallback(async () => {
    try {
      const s = await window.api.getCurrentOpenShift()
      setShift(s as ShiftRow | null)
      if (s?.id) {
        const exp = await window.api.calculateShiftExpectedBalance(s.id)
        setExpectedBalance(exp)
      } else {
        setExpectedBalance(null)
      }
    } catch {
      setShift(null)
      setExpectedBalance(null)
    }
  }, [])

  useEffect(() => {
    loadShift()
  }, [loadShift])

  useEffect(() => {
    const unsubOpened = window.api.onShiftEvent('shift_opened', () => {
      loadShift()
    })
    const unsubUpdated = window.api.onShiftEvent('shift_updated', () => {
      loadShift()
    })
    const unsubClosed = window.api.onShiftEvent('shift_closed', () => {
      loadShift()
    })
    return () => {
      unsubOpened()
      unsubUpdated()
      unsubClosed()
    }
  }, [loadShift])

  const handleOpenShift = async () => {
    const amt = parseFloat(openAmount)
    if (Number.isNaN(amt) || amt < 0) {
      toast.error('Enter a valid opening cash amount (≥ 0)')
      return
    }
    setLoading(true)
    try {
      const res = await window.api.openShift(amt)
      if ('error' in res) {
        toast.error(res.error)
        return
      }
      toast.success('Shift opened successfully')
      setOpenModal(false)
      setOpenAmount('')
      loadShift()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to open shift')
    } finally {
      setLoading(false)
    }
  }

  const handlePettyCash = async () => {
    const amt = parseFloat(pettyAmount)
    if (Number.isNaN(amt) || amt <= 0) {
      toast.error('Enter a valid amount')
      return
    }
    if (!pettyDesc.trim() || pettyDesc.trim().length <= 3) {
      toast.error('Description must be at least 4 characters')
      return
    }
    if (!shift?.id) return
    setLoading(true)
    try {
      const res = await window.api.addPettyCashTransaction({ shiftId: shift.id, amount: amt, description: pettyDesc, direction: pettyDir })
      if ('error' in res) {
        toast.error(res.error)
        return
      }
      toast.success(`Petty cash ${pettyDir === 'in' ? 'added' : 'removed'}`)
      setPettyModal(false)
      setPettyAmount('')
      setPettyDesc('')
      loadShift()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed')
    } finally {
      setLoading(false)
    }
  }

  const openCloseWizard = useCallback(async () => {
    if (!shift?.id) return
    setClosureStep(1)
    setCloseAmount(expectedBalance != null ? String(expectedBalance.toFixed(2)) : '')
    setDiscrepancyNote('')
    try {
      const snap = await window.api.calculateShiftClosure(shift.id)
      setClosureSnapshot(snap as ClosureSnapshot | null)
    } catch {
      setClosureSnapshot(null)
    }
    setCloseModal(true)
  }, [shift?.id, expectedBalance])

  const handleCloseShift = async () => {
    const amt = parseFloat(closeAmount)
    if (Number.isNaN(amt)) {
      toast.error('Enter a valid counted amount')
      return
    }
    const diff = expectedBalance != null ? amt - expectedBalance : 0
    if (Math.abs(diff) > 0.01 && discrepancyNote.trim().length < 10) {
      toast.error('Discrepancy note required (min 10 characters) when there is a difference')
      return
    }
    setLoading(true)
    try {
      const res = await window.api.closeShift(amt, { discrepancy_note: discrepancyNote.trim() || undefined })
      if ('error' in res) {
        toast.error(res.error)
        return
      }
      const s = res.shift
      const d = Number(s.difference_amount ?? 0)
      if (Math.abs(d) > 0.01) {
        toast.success(`Shift closed and locked. Difference: ${d >= 0 ? '+' : ''}${d.toFixed(2)} EGP. Admin will be alerted.`)
      } else {
        toast.success('Shift closed and locked. Drawer balanced.')
      }
      setCloseModal(false)
      setCloseAmount('')
      setDiscrepancyNote('')
      setClosureStep(1)
      const cid = (res as { closureId?: number }).closureId
      if (typeof cid === 'number') setPrintClosureId(cid)
      loadShift()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to close shift')
    } finally {
      setLoading(false)
    }
  }

  const diffAmount = closeAmount && expectedBalance != null ? parseFloat(closeAmount) - expectedBalance : 0
  const hasMismatch = Math.abs(diffAmount) > 0.01
  const canProceedFromStep3 = !hasMismatch || discrepancyNote.trim().length >= 10

  if (!shift) {
    return (
      <>
        <div className="flex items-center justify-between border-b border-amber-200 bg-amber-50 px-4 py-2">
          <span className="text-sm font-medium text-amber-800">No shift open</span>
          <button
            onClick={() => setOpenModal(true)}
            className="rounded-md bg-amber-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-amber-700"
          >
            Open Shift
          </button>
        </div>
        {openModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
            <div className="w-full max-w-sm rounded-lg bg-white p-6 shadow-xl">
              <h3 className="text-lg font-semibold text-slate-900">Open Shift</h3>
              <p className="mt-2 text-sm text-slate-500">Enter opening cash in drawer (EGP).</p>
              <input
                type="number"
                min="0"
                step="0.01"
                value={openAmount}
                onChange={(e) => setOpenAmount(e.target.value)}
                placeholder="0.00"
                className="mt-3 w-full rounded-md border border-slate-300 px-3 py-2 text-slate-900 focus:border-blue-500 focus:outline-none"
              />
              <div className="mt-4 flex gap-2">
                <button
                  onClick={() => setOpenModal(false)}
                  className="flex-1 rounded-md border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  onClick={handleOpenShift}
                  disabled={loading}
                  className="flex-1 rounded-md bg-blue-600 px-3 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
                >
                  {loading ? 'Opening...' : 'Open'}
                </button>
              </div>
            </div>
          </div>
        )}
      </>
    )
  }

  const openedAt = shift.opened_at ? new Date(shift.opened_at).toLocaleString() : ''
  const openedBy = shift.opened_by_username ?? (shift.opened_by_user_id != null ? `User #${shift.opened_by_user_id}` : null)

  return (
    <>
      <div className="border-b border-emerald-200 bg-emerald-50 px-4 py-2">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-4">
            <span className="text-sm font-medium text-emerald-800">Shift open</span>
            <span className="text-xs text-emerald-600">Opened: {openedAt}</span>
            {openedBy && <span className="text-xs text-emerald-600">Opened by: {openedBy}</span>}
            <span className="text-xs text-emerald-600">Opening: {Number(shift.opening_cash).toFixed(2)} EGP</span>
            <span className="rounded bg-emerald-200 px-2 py-0.5 text-xs font-semibold text-emerald-900">
              Expected: {expectedBalance != null ? `${expectedBalance.toFixed(2)} EGP` : '—'}
            </span>
            <button
              type="button"
              onClick={() => setShowControlPanel((v) => !v)}
              className="text-xs font-medium text-emerald-700 underline"
            >
              {showControlPanel ? 'Hide' : 'Show'} live control
            </button>
          </div>
          <div className="flex gap-2">
            <button
              onClick={() => {
                setPettyAmount('')
                setPettyDesc('')
                setPettyDir('out')
                setPettyModal(true)
              }}
              className="rounded-md border border-emerald-400 px-3 py-1.5 text-sm font-medium text-emerald-800 hover:bg-emerald-100"
            >
              Petty Cash
            </button>
            <button
              onClick={openCloseWizard}
              className="rounded-md bg-emerald-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-emerald-700"
            >
              Close Shift
            </button>
          </div>
        </div>
        {showControlPanel && shift.id && (
          <div className="mt-3">
            <ShiftControlPanel shiftId={shift.id} />
          </div>
        )}
      </div>
      {pettyModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
          <div className="w-full max-w-sm rounded-lg bg-white p-6 shadow-xl">
            <h3 className="text-lg font-semibold text-slate-900">Petty Cash</h3>
            <p className="mt-2 text-sm text-slate-500">Record petty cash in or out.</p>
            <div className="mt-3 space-y-3">
              <div>
                <label className="block text-sm font-medium text-slate-700">Direction</label>
                <select
                  value={pettyDir}
                  onChange={(e) => setPettyDir(e.target.value as 'in' | 'out')}
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-slate-900"
                >
                  <option value="out">Out (from drawer)</option>
                  <option value="in">In (to drawer)</option>
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700">Amount (EGP)</label>
                <input
                  type="number"
                  min="0.01"
                  step="0.01"
                  value={pettyAmount}
                  onChange={(e) => setPettyAmount(e.target.value)}
                  placeholder="0.00"
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-slate-900 focus:border-blue-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700">Description</label>
                <input
                  type="text"
                  value={pettyDesc}
                  onChange={(e) => setPettyDesc(e.target.value)}
                  placeholder="e.g. Office supplies"
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-slate-900 focus:border-blue-500 focus:outline-none"
                />
              </div>
            </div>
            <div className="mt-4 flex gap-2">
              <button
                onClick={() => setPettyModal(false)}
                className="flex-1 rounded-md border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                onClick={handlePettyCash}
                disabled={loading}
                className="flex-1 rounded-md bg-emerald-600 px-3 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                {loading ? 'Saving...' : 'Save'}
              </button>
            </div>
          </div>
        </div>
      )}
      {closeModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
          <div className="w-full max-w-md rounded-lg bg-white p-6 shadow-xl">
            <h3 className="text-lg font-semibold text-slate-900">Close Shift — Step {closureStep} of 5</h3>

            {closureStep === 1 && (
              <>
                <p className="mt-2 text-sm text-slate-500">Closure calculation snapshot.</p>
                {closureSnapshot && (
                  <div className="mt-3 space-y-1 rounded border border-slate-200 p-3 text-sm">
                    <p><span className="text-slate-500">Expected cash:</span> <strong>{closureSnapshot.expected_cash.toFixed(2)} EGP</strong></p>
                    {closureSnapshot.payment_method_breakdown?.length > 0 && (
                      <p className="text-slate-600">Payments by method: {closureSnapshot.payment_method_breakdown.map((p) => `${p.method}: ${p.net.toFixed(2)}`).join(', ')}</p>
                    )}
                    <p className="text-slate-600">Petty: +{closureSnapshot.petty_cash_totals?.in?.toFixed(2) ?? 0} / −{closureSnapshot.petty_cash_totals?.out?.toFixed(2) ?? 0} EGP</p>
                  </div>
                )}
                <div className="mt-4 flex justify-end gap-2">
                  <button onClick={() => setCloseModal(false)} className="rounded-md border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">Cancel</button>
                  <button onClick={() => setClosureStep(2)} className="rounded-md bg-emerald-600 px-3 py-2 text-sm font-medium text-white hover:bg-emerald-700">Next</button>
                </div>
              </>
            )}

            {closureStep === 2 && (
              <>
                <p className="mt-2 text-sm text-slate-500">Enter the counted cash in the drawer.</p>
                <div className="mt-3">
                  <div className="flex justify-between text-sm mb-1"><span className="text-slate-500">Expected:</span><span className="font-medium">{expectedBalance != null ? `${expectedBalance.toFixed(2)} EGP` : '—'}</span></div>
                  <label className="block text-sm font-medium text-slate-700">Counted (EGP)</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={closeAmount}
                    onChange={(e) => setCloseAmount(e.target.value)}
                    className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-slate-900"
                  />
                  {closeAmount && expectedBalance != null && (
                    <div className={`mt-1 text-sm font-medium ${diffAmount >= 0 ? 'text-emerald-600' : 'text-red-600'}`}>
                      Difference: {diffAmount >= 0 ? '+' : ''}{diffAmount.toFixed(2)} EGP
                    </div>
                  )}
                </div>
                <div className="mt-4 flex justify-between gap-2">
                  <button onClick={() => setClosureStep(1)} className="rounded-md border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">Back</button>
                  <button onClick={() => setClosureStep(3)} className="rounded-md bg-emerald-600 px-3 py-2 text-sm font-medium text-white hover:bg-emerald-700">Next</button>
                </div>
              </>
            )}

            {closureStep === 3 && (
              <>
                <p className="mt-2 text-sm text-slate-500">Difference: {diffAmount >= 0 ? '+' : ''}{diffAmount.toFixed(2)} EGP</p>
                {hasMismatch && (
                  <>
                    <p className="mt-1 text-sm text-amber-700">A discrepancy note is required (min 10 characters).</p>
                    <textarea
                      value={discrepancyNote}
                      onChange={(e) => setDiscrepancyNote(e.target.value)}
                      placeholder="e.g. Short change to patient, corrected from safe"
                      className="mt-2 w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 min-h-[80px]"
                      maxLength={500}
                    />
                    <p className="text-xs text-slate-500">{discrepancyNote.length}/10 min characters</p>
                  </>
                )}
                {!hasMismatch && <p className="mt-2 text-sm text-emerald-600">No discrepancy. You can proceed.</p>}
                <div className="mt-4 flex justify-between gap-2">
                  <button onClick={() => setClosureStep(2)} className="rounded-md border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">Back</button>
                  <button onClick={() => setClosureStep(4)} disabled={!canProceedFromStep3} className="rounded-md bg-emerald-600 px-3 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-50">Next</button>
                </div>
              </>
            )}

            {closureStep === 4 && (
              <>
                <p className="mt-2 text-sm text-slate-500">Confirm closure. The shift will be locked after closing.</p>
                <ul className="mt-3 list-inside list-disc text-sm text-slate-700">
                  <li>Expected: {expectedBalance != null ? `${expectedBalance.toFixed(2)} EGP` : '—'}</li>
                  <li>Counted: {closeAmount || '—'} EGP</li>
                  <li>Difference: {diffAmount >= 0 ? '+' : ''}{diffAmount.toFixed(2)} EGP</li>
                  {hasMismatch && discrepancyNote && <li>Note: {discrepancyNote.slice(0, 50)}{discrepancyNote.length > 50 ? '…' : ''}</li>}
                </ul>
                <div className="mt-4 flex justify-between gap-2">
                  <button onClick={() => setClosureStep(3)} className="rounded-md border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">Back</button>
                  <button onClick={() => setClosureStep(5)} className="rounded-md bg-emerald-600 px-3 py-2 text-sm font-medium text-white hover:bg-emerald-700">Confirm &amp; close</button>
                </div>
              </>
            )}

            {closureStep === 5 && (
              <>
                <p className="mt-2 text-sm text-slate-500">Executing closure and locking shift…</p>
                <div className="mt-4 flex gap-2">
                  <button onClick={() => setCloseModal(false)} className="flex-1 rounded-md border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">Cancel</button>
                  <button
                    onClick={handleCloseShift}
                    disabled={loading}
                    className="flex-1 rounded-md bg-emerald-600 px-3 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
                  >
                    {loading ? 'Closing...' : 'Execute closure'}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
      {printClosureId != null && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
          <div className="max-h-[90vh] w-full max-w-lg overflow-auto rounded-lg bg-white shadow-xl">
            <ShiftClosureReceipt closureId={printClosureId} onClose={() => setPrintClosureId(null)} />
          </div>
        </div>
      )}
    </>
  )
}
