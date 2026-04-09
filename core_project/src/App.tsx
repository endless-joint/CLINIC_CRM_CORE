import { useEffect, useState, useCallback } from 'react'
import { Toaster } from 'react-hot-toast'
import Home from './pages/Home'
import Login from './components/Login'
import { LocaleProvider } from './locale/LocaleContext'

export default function App() {
  const [dbReady, setDbReady] = useState(false)
  const [sessionUser, setSessionUser] = useState<{ id: number; role: string } | null | undefined>(undefined)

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
    window.api.sessionLogout().then(() => setSessionUser(null))
  }, [])

  useEffect(() => {
    if (!dbReady) return
    loadSession()
  }, [dbReady, loadSession])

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

  if (sessionUser === undefined) {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-slate-50">
        <p className="text-slate-600">Loading…</p>
      </div>
    )
  }

  if (sessionUser == null) {
    return (
      <>
        <Toaster position="top-right" />
        <Login onSuccess={loadSession} />
      </>
    )
  }

  return (
    <LocaleProvider>
      <div className="h-screen w-screen overflow-hidden">
        <Toaster position="top-right" />
        <Home onLogout={handleLogout} />
      </div>
    </LocaleProvider>
  )
}
