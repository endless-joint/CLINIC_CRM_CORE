import { useEffect, useState, useCallback } from 'react'
import toast from 'react-hot-toast'
import { Toaster } from 'react-hot-toast'
import Home from './pages/Home'
import Login from './components/Login'
import MandatoryPinChangeModal from './components/MandatoryPinChangeModal'
import FirstRunSetupWizardModal from './components/FirstRunSetupWizardModal'
import { LocaleProvider } from './locale/LocaleContext'

export default function App() {
  const [dbReady, setDbReady] = useState(false)
  const [sessionUser, setSessionUser] = useState<{
    id: number
    role: string
    must_change_pin?: number
  } | null | undefined>(undefined)
  const [firstRunWizardOpen, setFirstRunWizardOpen] = useState(false)
  const [firstRunWizardChecked, setFirstRunWizardChecked] = useState(false)

  useEffect(() => {
    let unsub: (() => void) | undefined
    window.api.appCheckReady().then((res) => {
      if (res?.data?.ready) setDbReady(true)
    }).catch(() => {})
    unsub = window.api.onAppDbReady(() => setDbReady(true))
    window.api.rendererReady?.()
    return () => { unsub?.() }
  }, [])

  const loadSession = useCallback(() => {
    window.api.sessionGetCurrent().then(setSessionUser).catch(() => setSessionUser(null))
  }, [])

  const handleLogout = useCallback(() => {
    void window.api.sessionLogout().then((res) => {
      if (res && 'error' in res) {
        if (res.error === 'SHIFT_OPEN_ON_LOGOUT') {
          toast.error('أغلق الشيفت أولاً / Close the shift before logging out')
        }
        return
      }
      setSessionUser(null)
    })
  }, [])

  useEffect(() => {
    if (!dbReady) return
    loadSession()
  }, [dbReady, loadSession])

  useEffect(() => {
    if (!dbReady || sessionUser === undefined || sessionUser === null || sessionUser.must_change_pin === 1) {
      setFirstRunWizardChecked(false)
      setFirstRunWizardOpen(false)
      return
    }
    let cancelled = false
    setFirstRunWizardChecked(false)
    window.api
      .onboardingGetWizardState()
      .then((s) => {
        if (cancelled) return
        if (s && typeof s === 'object' && 'showWizard' in s && (s as { showWizard: boolean }).showWizard) {
          setFirstRunWizardOpen(true)
        } else {
          setFirstRunWizardOpen(false)
        }
      })
      .catch(() => {
        if (!cancelled) setFirstRunWizardOpen(false)
      })
      .finally(() => {
        if (!cancelled) setFirstRunWizardChecked(true)
      })
    return () => {
      cancelled = true
    }
  }, [dbReady, sessionUser])

  useEffect(() => {
    const blockWheelOnNumber = (e: WheelEvent) => {
      const target = e.target as HTMLElement
      if (target.tagName === 'INPUT' && (target as HTMLInputElement).type === 'number') {
        e.preventDefault()
      }
    }
    document.addEventListener('wheel', blockWheelOnNumber, { passive: false })
    return () => document.removeEventListener('wheel', blockWheelOnNumber)
  }, [])

  if (!dbReady) {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-slate-50">
        <p className="text-slate-600">Preparing…</p>
      </div>
    )
  }

  return (
    <LocaleProvider>
      {sessionUser === undefined ? (
        <div className="flex h-screen w-screen items-center justify-center bg-slate-50">
          <p className="text-slate-600">Loading…</p>
        </div>
      ) : sessionUser == null ? (
        <>
          <Toaster position="top-right" />
          <Login onSuccess={loadSession} />
        </>
      ) : sessionUser.must_change_pin === 1 ? (
        <>
          <Toaster position="top-right" />
          <MandatoryPinChangeModal onComplete={() => void loadSession()} />
        </>
      ) : (
        <div className="h-screen w-screen overflow-hidden">
          <Toaster position="top-right" />
          {firstRunWizardChecked && (
            <FirstRunSetupWizardModal
              open={firstRunWizardOpen}
              onFinished={() => setFirstRunWizardOpen(false)}
            />
          )}
          <Home onLogout={handleLogout} />
        </div>
      )}
    </LocaleProvider>
  )
}
