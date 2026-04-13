import { useCallback, useEffect, useState } from 'react'
import Sidebar from '../components/Sidebar'
import ShiftBanner from '../components/ShiftBanner'
import BookingStepperModal from '../components/BookingStepperModal'
import PatientRegistration from '../components/PatientRegistration'
import PatientList from '../components/PatientList'
import InvoiceList from '../components/InvoiceList'
import AdminDashboard from '../components/AdminDashboard'
import ReceptionDashboard from '../components/ReceptionDashboard'
import ReceptionAppointments from '../components/ReceptionAppointments'

type View = 'reception' | 'new_patient' | 'patient_list' | 'invoice_list' | 'reception_appointments' | 'admin'

const RECEPTION_VIEWS: View[] = ['reception', 'new_patient', 'patient_list', 'invoice_list', 'reception_appointments']

type AdminTab = 'specialties' | 'doctors' | 'services' | 'users' | 'reports' | 'settlements' | 'payments' | 'invoices' | 'system' | 'audit' | 'configuration' | 'accounting'

type BookingPrefill = { id: number; full_name: string; mobile: string; dob?: string } | null

interface HomeProps {
  onLogout?: () => void
}

export default function Home({ onLogout }: HomeProps) {
  const [view, setView] = useState<View>('reception')
  const [userRole, setUserRole] = useState<string | null>(null)
  const [adminTab, setAdminTab] = useState<AdminTab | undefined>(undefined)
  const [bookingOpen, setBookingOpen] = useState(false)
  const [bookingPrefill, setBookingPrefill] = useState<BookingPrefill>(null)
  const [homeShiftGate, setHomeShiftGate] = useState(false)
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
    const unsub = window.api.onShiftEvent('shift_opened', () => {
      setHomeShiftGate(false)
    })
    return () => unsub()
  }, [])

  const tryOpenBookingFromShell = useCallback(async () => {
    try {
      const shift = await window.api.getCurrentOpenShift()
      if (!shift) {
        setHomeShiftGate(true)
        return
      }
      setHomeShiftGate(false)
      setBookingPrefill(null)
      setBookingOpen(true)
    } catch {
      setHomeShiftGate(true)
    }
  }, [])

  const openBookingFromReception = useCallback((prefill: BookingPrefill) => {
    setBookingPrefill(prefill)
    setBookingOpen(true)
  }, [])

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.key === 'n') {
        e.preventDefault()
        void tryOpenBookingFromShell()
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
  }, [tryOpenBookingFromShell])

  const handleNavigate = (v: string, tabOrPayload?: string | { patientId?: number }) => {
    setView(v as View)
    if (typeof tabOrPayload === 'string') setAdminTab(tabOrPayload as AdminTab)
  }

  return (
    <div className="flex h-screen w-screen overflow-hidden">
      <div className="w-64 shrink-0">
        <Sidebar
          onNavigate={handleNavigate}
          userRole={userRole}
          onLogout={onLogout}
          onOpenBookAppointment={() => void tryOpenBookingFromShell()}
        />
      </div>
      <main className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {showShiftBanner && <ShiftBanner />}
        {homeShiftGate && (
          <div
            className="shrink-0 border-b border-amber-200 bg-amber-50 px-4 py-3 text-center"
            role="status"
            dir="rtl"
          >
            <p className="font-medium text-slate-900">افتح الشيفت أولاً</p>
            <p className="text-sm text-slate-600" dir="ltr">
              Open a shift first
            </p>
          </div>
        )}
        {view === 'reception' && (
          <ReceptionDashboard onNavigate={handleNavigate} onOpenBooking={openBookingFromReception} />
        )}
        {view === 'new_patient' && <PatientRegistration />}
        {view === 'patient_list' && (
          <PatientList onRegisterPatient={() => setView('new_patient')} />
        )}
        {view === 'invoice_list' && (
          <InvoiceList
            onJumpToAppointment={() => setView('admin')}
            onJumpToPatient={() => setView('patient_list')}
          />
        )}
        {view === 'reception_appointments' && (
          <ReceptionAppointments userRole={userRole} onNewBooking={() => void tryOpenBookingFromShell()} />
        )}
        {view === 'admin' &&
          (userRole && userRole.toLowerCase() === 'reception' ? (
            <div className="p-6 text-sm text-slate-600">
              Access to admin reports and configuration is restricted to Admin users.
            </div>
          ) : (
            <AdminDashboard initialTab={adminTab} onLogout={onLogout} />
          ))}

        <BookingStepperModal
          open={bookingOpen}
          onClose={() => {
            setBookingOpen(false)
            setBookingPrefill(null)
          }}
          prefillPatient={bookingPrefill}
          onSuccess={({ appointmentId, paymentAmount }) => {
            setBookingOpen(false)
            setBookingPrefill(null)
            window.dispatchEvent(
              new CustomEvent('clinic-booking-complete', {
                detail: { appointmentId, paymentAmount },
              })
            )
          }}
        />
      </main>
    </div>
  )
}
