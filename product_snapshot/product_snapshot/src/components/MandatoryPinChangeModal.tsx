import { useState } from 'react'
import toast from 'react-hot-toast'

interface MandatoryPinChangeModalProps {
  onComplete: () => void
}

export default function MandatoryPinChangeModal({ onComplete }: MandatoryPinChangeModalProps) {
  const [pin, setPin] = useState('')
  const [confirmPin, setConfirmPin] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    const a = pin.trim()
    const b = confirmPin.trim()
    if (a.length < 4) {
      toast.error('PIN must be at least 4 characters')
      return
    }
    if (a !== b) {
      toast.error('PINs do not match')
      return
    }
    setSubmitting(true)
    try {
      const res = await window.api.sessionCompleteMandatoryPinChange(a)
      if (res && 'error' in res) {
        toast.error(res.error)
        return
      }
      toast.success('PIN updated')
      onComplete()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to update PIN')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="flex h-screen w-screen items-center justify-center bg-slate-100 p-4">
      <div className="w-full max-w-md rounded-xl border border-amber-200 bg-white p-8 shadow-lg">
        <h1 className="text-center text-lg font-bold text-slate-900" dir="rtl">
          يجب تغيير رمز الدخول
        </h1>
        <p className="mt-2 text-center text-sm text-slate-600" dir="rtl">
          لأسباب أمنية، اختر رمزاً جديداً قبل استخدام النظام.
        </p>
        <p className="mt-1 text-center text-sm text-slate-500">You must set a new PIN before continuing.</p>
        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <div>
            <label className="block text-sm font-medium text-slate-700">New PIN</label>
            <input
              type="password"
              inputMode="numeric"
              autoComplete="new-password"
              value={pin}
              onChange={(e) => setPin(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-800 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
              required
              minLength={4}
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700">Confirm PIN</label>
            <input
              type="password"
              inputMode="numeric"
              autoComplete="new-password"
              value={confirmPin}
              onChange={(e) => setConfirmPin(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-800 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
              required
              minLength={4}
            />
          </div>
          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-lg bg-blue-600 py-2.5 font-medium text-white hover:bg-blue-700 disabled:opacity-50"
          >
            {submitting ? 'Saving…' : 'Save PIN / حفظ الرمز'}
          </button>
        </form>
      </div>
    </div>
  )
}
