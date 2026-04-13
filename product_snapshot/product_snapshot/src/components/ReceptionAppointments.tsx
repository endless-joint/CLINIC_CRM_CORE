import { CalendarClock } from 'lucide-react'
import AppointmentListShared from './AppointmentListShared'

interface ReceptionAppointmentsProps {
  userRole?: string | null
  /** Shift-gated booking opener (same contract as Home sidebar / Ctrl+N). */
  onNewBooking?: () => void
}

export default function ReceptionAppointments({ userRole, onNewBooking }: ReceptionAppointmentsProps) {
  return (
    <div className="flex flex-1 flex-col overflow-auto bg-slate-50 p-6">
      <AppointmentListShared
        userRole={userRole ?? undefined}
        title="Appointments"
        onEmptyNewBooking={onNewBooking}
        headerRight={
          onNewBooking ? (
            <button
              type="button"
              onClick={() => onNewBooking()}
              className="inline-flex shrink-0 items-center gap-2 rounded-lg border border-blue-200 bg-white px-3 py-2 text-sm font-medium text-blue-700 shadow-sm hover:bg-blue-50"
            >
              <CalendarClock className="h-4 w-4" aria-hidden />
              <span>
                <span dir="rtl">حجز جديد</span>
                <span className="text-slate-400"> / </span>
                <span dir="ltr">New Booking</span>
              </span>
            </button>
          ) : null
        }
      />
    </div>
  )
}
