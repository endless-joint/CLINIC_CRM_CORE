import { useEffect, useState } from 'react'
import toast from 'react-hot-toast'
import { Globe } from 'lucide-react'
import { useLocale } from '../locale/LocaleContext'

interface LoginProps {
  onSuccess: () => void
}

type UserOption = { id: number; username: string; role: string; active?: number }

const messages = {
  appTitle: { en: 'Clinic CRM', ar: 'نظام عيادة' },
  subtitle: { en: 'Sign in to continue', ar: 'سجّل الدخول للمتابعة' },
  userLabel: { en: 'User', ar: 'المستخدم' },
  selectUser: { en: 'Select user', ar: 'اختر مستخدماً' },
  pinLabel: { en: 'PIN', ar: 'رمز PIN' },
  pinPlaceholder: { en: '••••', ar: '••••' },
  signingIn: { en: 'Signing in…', ar: 'جاري تسجيل الدخول…' },
  signIn: { en: 'Sign in', ar: 'تسجيل الدخول' },
  toggleLang: { en: 'AR / EN', ar: 'عربي / إنجليزي' },
  selectUserToast: { en: 'Select a user', ar: 'اختر مستخدماً' },
  enterPinToast: { en: 'Enter PIN', ar: 'أدخل رمز PIN' },
  loggedInToast: { en: 'Logged in', ar: 'تم تسجيل الدخول' },
  loginFailedToast: { en: 'Login failed', ar: 'فشل تسجيل الدخول' },
  loadUsersFailedToast: { en: 'Failed to load users', ar: 'تعذر تحميل المستخدمين' },
}

export default function Login({ onSuccess }: LoginProps) {
  const { locale, setLocale, t, direction } = useLocale()
  const [users, setUsers] = useState<UserOption[]>([])
  const [username, setUsername] = useState('')
  const [pin, setPin] = useState('')
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    let cancelled = false
    window.api.getUsers().then((res) => {
      if (cancelled) return
      if (res && typeof res === 'object' && 'error' in res) {
        toast.error((res as { error: string }).error)
        return
      }
      const list = Array.isArray(res) ? (res as UserOption[]) : []
      const active = list.filter((u) => u.active !== 0)
      setUsers(active)
      if (active.length > 0 && !username) setUsername(active[0].username)
    }).catch(() => toast.error(t('loadUsersFailedToast', messages)))
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- load once; toast uses locale at failure time only
  }, [])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!username.trim()) {
      toast.error(t('selectUserToast', messages))
      return
    }
    if (!pin.trim()) {
      toast.error(t('enterPinToast', messages))
      return
    }
    setLoading(true)
    try {
      const result = await window.api.sessionLoginWithPin(username.trim(), pin)
      if (result && 'error' in result) {
        toast.error(result.error)
        return
      }
      toast.success(t('loggedInToast', messages))
      onSuccess()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t('loginFailedToast', messages))
    } finally {
      setLoading(false)
    }
  }

  return (
    <div
      className="flex h-screen w-screen flex-col items-center justify-center bg-slate-100"
      dir={direction}
    >
      <div className="absolute end-4 top-4">
        <button
          type="button"
          onClick={() => setLocale(locale === 'ar' ? 'en' : 'ar')}
          className="flex items-center gap-2 rounded-md border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-600 shadow-sm hover:bg-slate-50"
        >
          <Globe className="h-4 w-4" />
          {t('toggleLang', messages)}
        </button>
      </div>
      <div className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-8 shadow-lg">
        <h1 className="text-center text-xl font-bold text-slate-800">{t('appTitle', messages)}</h1>
        <p className="mt-1 text-center text-sm text-slate-500">{t('subtitle', messages)}</p>
        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <div>
            <label className="block text-sm font-medium text-slate-700">{t('userLabel', messages)}</label>
            <select
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-800 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
              required
            >
              <option value="">{t('selectUser', messages)}</option>
              {users.map((u) => (
                <option key={u.id} value={u.username}>{u.username}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700">{t('pinLabel', messages)}</label>
            <input
              type="password"
              inputMode="numeric"
              autoComplete="off"
              value={pin}
              onChange={(e) => setPin(e.target.value)}
              placeholder={t('pinPlaceholder', messages)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-800 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
              required
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-lg bg-blue-600 py-2.5 font-medium text-white hover:bg-blue-700 disabled:opacity-50"
          >
            {loading ? t('signingIn', messages) : t('signIn', messages)}
          </button>
        </form>
      </div>
    </div>
  )
}
