import { useEffect, useState } from 'react'
import Sidebar from '../components/Sidebar'
import ShiftBanner from '../components/ShiftBanner'
import NewAppointment from '../components/NewAppointment'
import PatientRegistration from '../components/PatientRegistration'
import PatientList from '../components/PatientList'
import InvoiceList from '../components/InvoiceList'
import AdminDashboard from '../components/AdminDashboard'
import ReceptionDashboard from '../components/ReceptionDashboard'
import ReceptionAppointments from '../components/ReceptionAppointments'

type View = 'reception' | 'new_appointment' | 'new_patient' | 'patient_list' | 'invoice_list' | 'reception_appointments' | 'admin'

const RECEPTION_VIEWS: View[] = ['reception', 'new_appointment', 'new_patient', 'patient_list', 'invoice_list', 'reception_appointments']

type AdminTab = 'specialties' | 'doctors' | 'services' | 'users' | 'reports' | 'settlements' | 'payments' | 'invoices' | 'system' | 'audit' | 'configuration' | 'accounting'

interface HomeProps {
  onLogout?: () => void
}

export default function Home({ onLogout }: HomeProps) {
  const [view, setView] = useState<View>('reception')
  const [userRole, setUserRole] = useState<string | null>(null)
  const [adminTab, setAdminTab] = useState<AdminTab | undefined>(undefined)
  const [prefillPatientId, setPrefillPatientId] = useState<number | null>(null)
  const showShiftBanner = RECEPTION_VIEWS.includes(view)

  useEffect(() => {
    let cancelled = false
    window.api
      .sessionGetCurrent()
      .then((u) => {
        if (!cancelled) setUserRole(u?.role ?? null)
      })
      .catch(() => {
        if (!cancelled) setUserRole(null)
      })
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.key === 'n') {
        e.preventDefault()
        setView('new_appointment')
        return
      }
      if (e.ctrlKey && e.shiftKey && e.key === 'P') {
        e.preventDefault()
        setView('invoice_list')
        return
      }
      if (e.ctrlKey && e.key === 'f') {
        e.preventDefault()
        document.getElementById('patient-search-input')?.focus()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  const handleNavigate = (v: string, tabOrPayload?: string | { patientId?: number }) => {
    setView(v as View)
    if (v === 'new_appointment' && tabOrPayload != null && typeof tabOrPayload === 'object' && tabOrPayload.patientId != null) {
      setPrefillPatientId(tabOrPayload.patientId)
    } else {
      setPrefillPatientId(null)
    }
    if (typeof tabOrPayload === 'string') setAdminTab(tabOrPayload as AdminTab)
  }

  return (
    <div className="flex h-screen w-screen overflow-hidden">
      <div className="w-64 shrink-0">
        <Sidebar onNavigate={handleNavigate} userRole={userRole} onLogout={onLogout} />
      </div>
      <main className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {showShiftBanner && <ShiftBanner />}
        {view === 'reception' && (
          <ReceptionDashboard
            onNavigate={(v, opts?) => handleNavigate(v, opts as { patientId?: number } | undefined)}
          />
        )}
        {view === 'new_appointment' && (
          <NewAppointment
            prefillPatientId={prefillPatientId ?? undefined}
            onOpenNewPatient={() => setView('new_patient')}
          />
        )}
        {view === 'new_patient' && <PatientRegistration />}
        {view === 'patient_list' && <PatientList />}
        {view === 'invoice_list' && (
          <InvoiceList
            onJumpToAppointment={() => setView('admin')}
            onJumpToPatient={() => setView('patient_list')}
          />
        )}
        {view === 'reception_appointments' && <ReceptionAppointments userRole={userRole} />}
        {view === 'admin' &&
          (userRole && userRole.toLowerCase() === 'reception' ? (
            <div className="p-6 text-sm text-slate-600">
              Access to admin reports and configuration is restricted to Admin users.
            </div>
          ) : (
            <AdminDashboard initialTab={adminTab} onLogout={onLogout} />
          ))}
      </main>
    </div>
  )
}

