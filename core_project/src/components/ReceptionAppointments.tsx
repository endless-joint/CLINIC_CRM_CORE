import AppointmentListShared from './AppointmentListShared'

interface ReceptionAppointmentsProps {
  userRole?: string | null
}

export default function ReceptionAppointments({ userRole }: ReceptionAppointmentsProps) {
  return (
    <div className="flex flex-1 flex-col overflow-auto bg-slate-50 p-6">
      <AppointmentListShared userRole={userRole ?? undefined} title="Appointments" />
    </div>
  )
}
