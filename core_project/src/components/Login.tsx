import { useEffect, useState } from 'react'
import toast from 'react-hot-toast'

interface LoginProps {
  onSuccess: () => void
}

type UserOption = { id: number; username: string; role: string; active?: number }

export default function Login({ onSuccess }: LoginProps) {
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
    }).catch(() => toast.error('Failed to load users'))
    return () => { cancelled = true }
  }, [])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!username.trim()) {
      toast.error('Select a user')
      return
    }
    if (!pin.trim()) {
      toast.error('Enter PIN')
      return
    }
    setLoading(true)
    try {
      const result = await window.api.sessionLoginWithPin(username.trim(), pin)
      if (result && 'error' in result) {
        toast.error(result.error)
        return
      }
      toast.success('Logged in')
      onSuccess()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Login failed')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="flex h-screen w-screen items-center justify-center bg-slate-100">
      <div className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-8 shadow-lg">
        <h1 className="text-center text-xl font-bold text-slate-800">Clinic CRM</h1>
        <p className="mt-1 text-center text-sm text-slate-500">Sign in to continue</p>
        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <div>
            <label className="block text-sm font-medium text-slate-700">User</label>
            <select
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-800 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
              required
            >
              <option value="">Select user</option>
              {users.map((u) => (
                <option key={u.id} value={u.username}>{u.username}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700">PIN</label>
            <input
              type="password"
              inputMode="numeric"
              autoComplete="off"
              value={pin}
              onChange={(e) => setPin(e.target.value)}
              placeholder="••••"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-800 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
              required
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-lg bg-blue-600 py-2.5 font-medium text-white hover:bg-blue-700 disabled:opacity-50"
          >
            {loading ? 'Signing in…' : 'Sign in'}
          </button>
        </form>
      </div>
    </div>
  )
}
