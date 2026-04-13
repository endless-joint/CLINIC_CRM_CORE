import { useState, useCallback, useEffect } from 'react'
import toast from 'react-hot-toast'
import ShiftControlPanel from './ShiftControlPanel'
import ShiftClosureReceipt from './ShiftClosureReceipt'
import { useLocale } from '../locale/LocaleContext'

const shiftMessages = {
  openCashInvalid: { en: 'Enter a valid opening cash amount (≥ 0)', ar: 'أدخل مبلغ افتتاح صحيح (≥ 0)' },
  shiftOpenedToast: { en: 'Shift opened successfully', ar: 'تم فتح الشيفت بنجاح' },
  openShiftFailed: { en: 'Failed to open shift', ar: 'تعذر فتح الشيفت' },
  amountInvalid: { en: 'Enter a valid amount', ar: 'أدخل مبلغاً صحيحاً' },
  descTooShort: { en: 'Description must be at least 4 characters', ar: 'الوصف يجب أن يكون 4 أحرف على الأقل' },
  pettyAddedToast: { en: 'Petty cash added', ar: 'تمت إضافة الصندوق الصغير' },
  pettyRemovedToast: { en: 'Petty cash removed', ar: 'تم خصم الصندوق الصغير' },
  pettyFailed: { en: 'Failed', ar: 'فشلت العملية' },
  countedInvalid: { en: 'Enter a valid counted amount', ar: 'أدخل مبلغ الجرد الصحيح' },
  discrepancyNoteShort: { en: 'Discrepancy note required (min 10 characters) when there is a difference', ar: 'ملاحظة الفارق مطلوبة (10 أحرف على الأقل) عند وجود فرق' },
  closedDiffToast: { en: 'Shift closed and locked. Difference', ar: 'تم إغلاق الشيفت وتأمينه. الفارق' },
  adminAlerted: { en: 'Admin will be alerted.', ar: 'سيتم إشعار الإدارة.' },
  closedBalancedToast: { en: 'Shift closed and locked. Drawer balanced.', ar: 'تم إغلاق الشيفت وتأمينه. الصندوق متوازن.' },
  closeShiftFailed: { en: 'Failed to close shift', ar: 'تعذر إغلاق الشيفت' },
  noShiftOpen: { en: 'No shift open', ar: 'لا يوجد شيفت مفتوح' },
  openShiftBtn: { en: 'Open Shift', ar: 'فتح الشيفت' },
  openShiftTitle: { en: 'Open Shift', ar: 'فتح الشيفت' },
  openShiftHelp: { en: 'Enter opening cash in drawer (EGP).', ar: 'أدخل النقد الافتتاحي في الدرج (ج.م).' },
  cancel: { en: 'Cancel', ar: 'إلغاء' },
  opening: { en: 'Opening...', ar: 'جاري الفتح...' },
  open: { en: 'Open', ar: 'فتح' },
  shiftOpen: { en: 'Shift open', ar: 'الشيفت مفتوح' },
  openedAt: { en: 'Opened', ar: 'فُتح في' },
  openedBy: { en: 'Opened by', ar: 'فتحه' },
  openingCash: { en: 'Opening', ar: 'الافتتاح' },
  expected: { en: 'Expected', ar: 'المتوقع' },
  hideLive: { en: 'Hide', ar: 'إخفاء' },
  showLive: { en: 'Show', ar: 'عرض' },
  liveControl: { en: 'live control', ar: 'التحكم المباشر' },
  pettyCash: { en: 'Petty Cash', ar: 'صندوق صغير' },
  closeShift: { en: 'Close Shift', ar: 'إغلاق الشيفت' },
  pettyCashTitle: { en: 'Petty Cash', ar: 'الصندوق الصغير' },
  pettyCashHelp: { en: 'Record petty cash in or out.', ar: 'سجّل إدخال أو صرف من الصندوق الصغير.' },
  direction: { en: 'Direction', ar: 'الاتجاه' },
  pettyOut: { en: 'Out (from drawer)', ar: 'صرف (من الدرج)' },
  pettyIn: { en: 'In (to drawer)', ar: 'إيداع (في الدرج)' },
  amountEgp: { en: 'Amount (EGP)', ar: 'المبلغ (ج.م)' },
  description: { en: 'Description', ar: 'الوصف' },
  descPlaceholder: { en: 'e.g. Office supplies', ar: 'مثال: مستلزمات مكتب' },
  saving: { en: 'Saving...', ar: 'جاري الحفظ...' },
  save: { en: 'Save', ar: 'حفظ' },
  closeStep: { en: 'Close Shift — Step', ar: 'إغلاق الشيفت — خطوة' },
  of: { en: 'of', ar: 'من' },
  closureSnapshotHelp: { en: 'Closure calculation snapshot.', ar: 'ملخص حساب الإغلاق.' },
  expectedCash: { en: 'Expected cash', ar: 'النقد المتوقع' },
  paymentsByMethod: { en: 'Payments by method', ar: 'المدفوعات حسب الطريقة' },
  pettyLabel: { en: 'Petty', ar: 'صندوق صغير' },
  enterCounted: { en: 'Enter the counted cash in the drawer.', ar: 'أدخل النقد المعدود في الدرج.' },
  countedLabel: { en: 'Counted (EGP)', ar: 'المعدود (ج.م)' },
  difference: { en: 'Difference', ar: 'الفرق' },
  diffNoteRequired: { en: 'A discrepancy note is required (min 10 characters).', ar: 'ملاحظة الفارق مطلوبة (10 أحرف على الأقل).' },
  notePlaceholder: { en: 'e.g. Short change to patient, corrected from safe', ar: 'مثال: نقص فكة، تصحيح من الخزنة' },
  minChars: { en: 'min characters', ar: 'أحرف كحد أدنى' },
  noDiscrepancy: { en: 'No discrepancy. You can proceed.', ar: 'لا يوجد فرق. يمكنك المتابعة.' },
  confirmCloseHelp: { en: 'Confirm closure. The shift will be locked after closing.', ar: 'تأكيد الإغلاق. سيتم تأمين الشيفت بعد الإغلاق.' },
  countedSummary: { en: 'Counted', ar: 'المعدود' },
  noteSummary: { en: 'Note', ar: 'ملاحظة' },
  confirmCloseBtn: { en: 'Confirm & close', ar: 'تأكيد وإغلاق' },
  executingClose: { en: 'Executing closure and locking shift…', ar: 'جاري تنفيذ الإغلاق وتأمين الشيفت…' },
  closing: { en: 'Closing...', ar: 'جاري الإغلاق...' },
  executeClosure: { en: 'Execute closure', ar: 'تنفيذ الإغلاق' },
  next: { en: 'Next', ar: 'التالي' },
  back: { en: 'Back', ar: 'رجوع' },
  userHash: { en: 'User #', ar: 'مستخدم #' },
}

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
  const { t, direction } = useLocale()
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
      toast.error(t('openCashInvalid', shiftMessages))
      return
    }
    setLoading(true)
    try {
      const res = await window.api.openShift(amt)
      if ('error' in res) {
        toast.error(res.error)
        return
      }
      toast.success(t('shiftOpenedToast', shiftMessages))
      setOpenModal(false)
      setOpenAmount('')
      loadShift()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t('openShiftFailed', shiftMessages))
    } finally {
      setLoading(false)
    }
  }

  const handlePettyCash = async () => {
    const amt = parseFloat(pettyAmount)
    if (Number.isNaN(amt) || amt <= 0) {
      toast.error(t('amountInvalid', shiftMessages))
      return
    }
    if (!pettyDesc.trim() || pettyDesc.trim().length <= 3) {
      toast.error(t('descTooShort', shiftMessages))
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
      toast.success(pettyDir === 'in' ? t('pettyAddedToast', shiftMessages) : t('pettyRemovedToast', shiftMessages))
      setPettyModal(false)
      setPettyAmount('')
      setPettyDesc('')
      loadShift()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t('pettyFailed', shiftMessages))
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
      toast.error(t('countedInvalid', shiftMessages))
      return
    }
    const diff = expectedBalance != null ? amt - expectedBalance : 0
    if (Math.abs(diff) > 0.01 && discrepancyNote.trim().length < 10) {
      toast.error(t('discrepancyNoteShort', shiftMessages))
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
        toast.success(
          `${t('closedDiffToast', shiftMessages)}: ${d >= 0 ? '+' : ''}${d.toFixed(2)} EGP. ${t('adminAlerted', shiftMessages)}`
        )
      } else {
        toast.success(t('closedBalancedToast', shiftMessages))
      }
      setCloseModal(false)
      setCloseAmount('')
      setDiscrepancyNote('')
      setClosureStep(1)
      const cid = (res as { closureId?: number }).closureId
      if (typeof cid === 'number') setPrintClosureId(cid)
      loadShift()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t('closeShiftFailed', shiftMessages))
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
        <div className="flex items-center justify-between border-b border-amber-200 bg-amber-50 px-4 py-2" dir={direction}>
          <span className="text-sm font-medium text-amber-800">{t('noShiftOpen', shiftMessages)}</span>
          <button
            onClick={() => setOpenModal(true)}
            className="rounded-md bg-amber-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-amber-700"
          >
            {t('openShiftBtn', shiftMessages)}
          </button>
        </div>
        {openModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
            <div className="w-full max-w-sm rounded-lg bg-white p-6 shadow-xl" dir={direction}>
              <h3 className="text-lg font-semibold text-slate-900">{t('openShiftTitle', shiftMessages)}</h3>
              <p className="mt-2 text-sm text-slate-500">{t('openShiftHelp', shiftMessages)}</p>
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
                  {t('cancel', shiftMessages)}
                </button>
                <button
                  onClick={handleOpenShift}
                  disabled={loading}
                  className="flex-1 rounded-md bg-blue-600 px-3 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
                >
                  {loading ? t('opening', shiftMessages) : t('open', shiftMessages)}
                </button>
              </div>
            </div>
          </div>
        )}
      </>
    )
  }

  const openedAt = shift.opened_at ? new Date(shift.opened_at).toLocaleString() : ''
  const openedBy =
    shift.opened_by_username ??
    (shift.opened_by_user_id != null ? `${t('userHash', shiftMessages)}${shift.opened_by_user_id}` : null)

  return (
    <>
      <div className="border-b border-emerald-200 bg-emerald-50 px-4 py-2" dir={direction}>
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-4">
            <span className="text-sm font-medium text-emerald-800">{t('shiftOpen', shiftMessages)}</span>
            <span className="text-xs text-emerald-600">{t('openedAt', shiftMessages)}: {openedAt}</span>
            {openedBy && <span className="text-xs text-emerald-600">{t('openedBy', shiftMessages)}: {openedBy}</span>}
            <span className="text-xs text-emerald-600">{t('openingCash', shiftMessages)}: {Number(shift.opening_cash).toFixed(2)} EGP</span>
            <span className="rounded bg-emerald-200 px-2 py-0.5 text-xs font-semibold text-emerald-900">
              {t('expected', shiftMessages)}: {expectedBalance != null ? `${expectedBalance.toFixed(2)} EGP` : '—'}
            </span>
            <button
              type="button"
              onClick={() => setShowControlPanel((v) => !v)}
              className="text-xs font-medium text-emerald-700 underline"
            >
              {showControlPanel ? t('hideLive', shiftMessages) : t('showLive', shiftMessages)} {t('liveControl', shiftMessages)}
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
              {t('pettyCash', shiftMessages)}
            </button>
            <button
              onClick={openCloseWizard}
              className="rounded-md bg-emerald-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-emerald-700"
            >
              {t('closeShift', shiftMessages)}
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
          <div className="w-full max-w-sm rounded-lg bg-white p-6 shadow-xl" dir={direction}>
            <h3 className="text-lg font-semibold text-slate-900">{t('pettyCashTitle', shiftMessages)}</h3>
            <p className="mt-2 text-sm text-slate-500">{t('pettyCashHelp', shiftMessages)}</p>
            <div className="mt-3 space-y-3">
              <div>
                <label className="block text-sm font-medium text-slate-700">{t('direction', shiftMessages)}</label>
                <select
                  value={pettyDir}
                  onChange={(e) => setPettyDir(e.target.value as 'in' | 'out')}
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-slate-900"
                >
                  <option value="out">{t('pettyOut', shiftMessages)}</option>
                  <option value="in">{t('pettyIn', shiftMessages)}</option>
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700">{t('amountEgp', shiftMessages)}</label>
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
                <label className="block text-sm font-medium text-slate-700">{t('description', shiftMessages)}</label>
                <input
                  type="text"
                  value={pettyDesc}
                  onChange={(e) => setPettyDesc(e.target.value)}
                  placeholder={t('descPlaceholder', shiftMessages)}
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-slate-900 focus:border-blue-500 focus:outline-none"
                />
              </div>
            </div>
            <div className="mt-4 flex gap-2">
              <button
                onClick={() => setPettyModal(false)}
                className="flex-1 rounded-md border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                {t('cancel', shiftMessages)}
              </button>
              <button
                onClick={handlePettyCash}
                disabled={loading}
                className="flex-1 rounded-md bg-emerald-600 px-3 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                {loading ? t('saving', shiftMessages) : t('save', shiftMessages)}
              </button>
            </div>
          </div>
        </div>
      )}
      {closeModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
          <div className="w-full max-w-md rounded-lg bg-white p-6 shadow-xl" dir={direction}>
            <h3 className="text-lg font-semibold text-slate-900">
              {t('closeStep', shiftMessages)} {closureStep} {t('of', shiftMessages)} 5
            </h3>

            {closureStep === 1 && (
              <>
                <p className="mt-2 text-sm text-slate-500">{t('closureSnapshotHelp', shiftMessages)}</p>
                {closureSnapshot && (
                  <div className="mt-3 space-y-1 rounded border border-slate-200 p-3 text-sm">
                    <p><span className="text-slate-500">{t('expectedCash', shiftMessages)}:</span> <strong>{closureSnapshot.expected_cash.toFixed(2)} EGP</strong></p>
                    {closureSnapshot.payment_method_breakdown?.length > 0 && (
                      <p className="text-slate-600">{t('paymentsByMethod', shiftMessages)}: {closureSnapshot.payment_method_breakdown.map((p) => `${p.method}: ${p.net.toFixed(2)}`).join(', ')}</p>
                    )}
                    <p className="text-slate-600">{t('pettyLabel', shiftMessages)}: +{closureSnapshot.petty_cash_totals?.in?.toFixed(2) ?? 0} / −{closureSnapshot.petty_cash_totals?.out?.toFixed(2) ?? 0} EGP</p>
                  </div>
                )}
                <div className="mt-4 flex justify-end gap-2">
                  <button onClick={() => setCloseModal(false)} className="rounded-md border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">{t('cancel', shiftMessages)}</button>
                  <button onClick={() => setClosureStep(2)} className="rounded-md bg-emerald-600 px-3 py-2 text-sm font-medium text-white hover:bg-emerald-700">{t('next', shiftMessages)}</button>
                </div>
              </>
            )}

            {closureStep === 2 && (
              <>
                <p className="mt-2 text-sm text-slate-500">{t('enterCounted', shiftMessages)}</p>
                <div className="mt-3">
                  <div className="flex justify-between text-sm mb-1"><span className="text-slate-500">{t('expected', shiftMessages)}:</span><span className="font-medium">{expectedBalance != null ? `${expectedBalance.toFixed(2)} EGP` : '—'}</span></div>
                  <label className="block text-sm font-medium text-slate-700">{t('countedLabel', shiftMessages)}</label>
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
                      {t('difference', shiftMessages)}: {diffAmount >= 0 ? '+' : ''}{diffAmount.toFixed(2)} EGP
                    </div>
                  )}
                </div>
                <div className="mt-4 flex justify-between gap-2">
                  <button onClick={() => setClosureStep(1)} className="rounded-md border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">{t('back', shiftMessages)}</button>
                  <button onClick={() => setClosureStep(3)} className="rounded-md bg-emerald-600 px-3 py-2 text-sm font-medium text-white hover:bg-emerald-700">{t('next', shiftMessages)}</button>
                </div>
              </>
            )}

            {closureStep === 3 && (
              <>
                <p className="mt-2 text-sm text-slate-500">{t('difference', shiftMessages)}: {diffAmount >= 0 ? '+' : ''}{diffAmount.toFixed(2)} EGP</p>
                {hasMismatch && (
                  <>
                    <p className="mt-1 text-sm text-amber-700">{t('diffNoteRequired', shiftMessages)}</p>
                    <textarea
                      value={discrepancyNote}
                      onChange={(e) => setDiscrepancyNote(e.target.value)}
                      placeholder={t('notePlaceholder', shiftMessages)}
                      className="mt-2 w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 min-h-[80px]"
                      maxLength={500}
                    />
                    <p className="text-xs text-slate-500">{discrepancyNote.length}/10 {t('minChars', shiftMessages)}</p>
                  </>
                )}
                {!hasMismatch && <p className="mt-2 text-sm text-emerald-600">{t('noDiscrepancy', shiftMessages)}</p>}
                <div className="mt-4 flex justify-between gap-2">
                  <button onClick={() => setClosureStep(2)} className="rounded-md border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">{t('back', shiftMessages)}</button>
                  <button onClick={() => setClosureStep(4)} disabled={!canProceedFromStep3} className="rounded-md bg-emerald-600 px-3 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-50">{t('next', shiftMessages)}</button>
                </div>
              </>
            )}

            {closureStep === 4 && (
              <>
                <p className="mt-2 text-sm text-slate-500">{t('confirmCloseHelp', shiftMessages)}</p>
                <ul className="mt-3 list-inside list-disc text-sm text-slate-700">
                  <li>{t('expected', shiftMessages)}: {expectedBalance != null ? `${expectedBalance.toFixed(2)} EGP` : '—'}</li>
                  <li>{t('countedSummary', shiftMessages)}: {closeAmount || '—'} EGP</li>
                  <li>{t('difference', shiftMessages)}: {diffAmount >= 0 ? '+' : ''}{diffAmount.toFixed(2)} EGP</li>
                  {hasMismatch && discrepancyNote && <li>{t('noteSummary', shiftMessages)}: {discrepancyNote.slice(0, 50)}{discrepancyNote.length > 50 ? '…' : ''}</li>}
                </ul>
                <div className="mt-4 flex justify-between gap-2">
                  <button onClick={() => setClosureStep(3)} className="rounded-md border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">{t('back', shiftMessages)}</button>
                  <button onClick={() => setClosureStep(5)} className="rounded-md bg-emerald-600 px-3 py-2 text-sm font-medium text-white hover:bg-emerald-700">{t('confirmCloseBtn', shiftMessages)}</button>
                </div>
              </>
            )}

            {closureStep === 5 && (
              <>
                <p className="mt-2 text-sm text-slate-500">{t('executingClose', shiftMessages)}</p>
                <div className="mt-4 flex gap-2">
                  <button onClick={() => setCloseModal(false)} className="flex-1 rounded-md border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">{t('cancel', shiftMessages)}</button>
                  <button
                    onClick={handleCloseShift}
                    disabled={loading}
                    className="flex-1 rounded-md bg-emerald-600 px-3 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
                  >
                    {loading ? t('closing', shiftMessages) : t('executeClosure', shiftMessages)}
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
