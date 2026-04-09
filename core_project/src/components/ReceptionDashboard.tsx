import { useCallback, useEffect, useMemo, useState } from 'react'
import toast from 'react-hot-toast'
import SmartPatientSearch from './SmartPatientSearch'
import VisitWorkflowModal from './VisitWorkflowModal'
import ReceptionPatientActionsModal from './ReceptionPatientActionsModal'
import BookingStepperModal from './BookingStepperModal'
import { FEATURE_RECEPTION_ACTIONS } from '../config/features'

interface AppointmentRow {
  id: number
  patient_id: number
  patient_name: string
  patient_mobile: string
  specialty_id: number
  specialty_name: string
  doctor_id: number
  doctor_name: string
  appointment_date: string
  status: string
  notes: string | null
  invoice_id: number | null
  final_total: number
  total_paid: number
  is_paid: number
  payment_methods: string
}

interface PatientSummary {
  id: number
  mobile: string
  full_name: string
  gender: string
  dob: string
  address: string | null
  notes: string | null
  lastVisitDate?: string | null
  outstandingBalance?: number
}

interface ReceptionDashboardProps {
  onNavigate?: (view: string, opts?: { patientId?: number }) => void
}

const STATUS_ORDER: Record<string, number> = {
  pending: 0,
  confirmed: 1,
  checked_in: 1,
  completed: 2,
  cancelled: 3,
}

function todayISO(): string {
  return new Date().toISOString().slice(0, 10)
}

export default function ReceptionDashboard({ onNavigate }: ReceptionDashboardProps) {
  const [todayAppointments, setTodayAppointments] = useState<AppointmentRow[]>([])
  const [appointmentsLoading, setAppointmentsLoading] = useState(true)
  const [visitAppointment, setVisitAppointment] = useState<AppointmentRow | null>(null)
  const [actionsPatient, setActionsPatient] = useState<PatientSummary | null>(null)
  const [kpi, setKpi] = useState<{ revenue_today: number } | null>(null)
  const [showWalkIn, setShowWalkIn] = useState(false)
  const [walkInPrefillPatient, setWalkInPrefillPatient] = useState<PatientSummary | null>(null)

  const loadTodayAppointments = useCallback((): Promise<void> => {
    setAppointmentsLoading(true)
    const from = todayISO()
    const to = from
    return window.api
      .getAllAppointments({ fromDate: from, toDate: to })
      .then((list: unknown) => {
        const sorted = [...(Array.isArray(list) ? (list as AppointmentRow[]) : [])].sort(
          (a, b) =>
            (STATUS_ORDER[a.status] ?? 2) - (STATUS_ORDER[b.status] ?? 2) ||
            new Date(a.appointment_date).getTime() - new Date(b.appointment_date).getTime()
        )
        setTodayAppointments(sorted)
      })
      .catch(() => {
        setTodayAppointments([])
        toast.error('Failed to load today’s appointments')
      })
      .finally(() => setAppointmentsLoading(false))
  }, [])

  const loadKpi = useCallback(() => {
    const from = todayISO()
    window.api.getKpiSummary({ fromDate: from, toDate: from }).then((r: unknown) => {
      if (r && typeof r === 'object' && 'revenue_today' in r) setKpi(r as { revenue_today: number })
      else setKpi(null)
    }).catch(() => setKpi(null))
  }, [])

  useEffect(() => {
    loadTodayAppointments()
  }, [loadTodayAppointments])

  useEffect(() => {
    const unsubOpened = window.api.onShiftEvent('shift_opened', () => {
      loadTodayAppointments()
    })
    const unsubUpdated = window.api.onShiftEvent('shift_updated', () => {
      loadTodayAppointments()
    })
    const unsubClosed = window.api.onShiftEvent('shift_closed', () => {
      loadTodayAppointments()
    })
    return () => {
      unsubOpened()
      unsubUpdated()
      unsubClosed()
    }
  }, [loadTodayAppointments])

  useEffect(() => {
    loadKpi()
  }, [loadKpi])

  const waitingCount = useMemo(() => todayAppointments.filter((a) => a.status === 'pending').length, [todayAppointments])

  const updateStatus = useCallback(
    async (id: number, status: 'pending' | 'completed') => {
      try {
        const res = await window.api.setAppointmentWorkflowStatus({ appointmentId: id, status })
        if (res && 'error' in res) {
          toast.error((res as { error: string }).error)
          return
        }
        toast.success(status === 'completed' ? 'Appointment marked as completed' : 'Appointment marked as pending')
        loadTodayAppointments()
      } catch (e) {
        toast.error(e instanceof Error ? e.message : 'Failed to update status')
      }
    },
    [loadTodayAppointments]
  )

  const cancelAppt = useCallback(
    async (id: number) => {
      if (!confirm('Cancel this appointment? Invoice will be zeroed.')) return
      try {
        const res = await window.api.cancelAppointment(id)
        if (res && 'error' in res) {
          toast.error((res as { error: string }).error)
          return
        }
        toast.success('Appointment cancelled')
        loadTodayAppointments()
      } catch (e) {
        toast.error(e instanceof Error ? e.message : 'Cancel failed')
      }
    },
    [loadTodayAppointments]
  )

  const handlePatientSelect = useCallback((patient: PatientSummary) => {
    if (FEATURE_RECEPTION_ACTIONS) {
      setActionsPatient(patient)
    } else {
      onNavigate?.('new_appointment', { patientId: patient.id })
    }
  }, [onNavigate])

  const handleStartVisit = useCallback((row: AppointmentRow) => {
    if (!row?.id) return
    setVisitAppointment(row)
  }, [])

  const handleCloseVisit = useCallback(() => {
    setVisitAppointment(null)
    loadTodayAppointments()
  }, [loadTodayAppointments])

  return (
    <div className="flex flex-1 flex-col overflow-auto overflow-x-hidden bg-slate-50 p-6 min-w-0">
      <div className="mb-4 flex flex-wrap gap-4">
        <div className="rounded-lg border border-slate-200 bg-white px-5 py-3 shadow-sm min-w-[140px]">
          <p className="text-xs text-slate-500">Today appointments</p>
          <p className="text-lg font-semibold text-slate-800">{appointmentsLoading ? '…' : todayAppointments.length}</p>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white px-5 py-3 shadow-sm min-w-[140px]">
          <p className="text-xs text-slate-500">Waiting</p>
          <p className="text-lg font-semibold text-slate-800">{appointmentsLoading ? '…' : waitingCount}</p>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white px-5 py-3 shadow-sm min-w-[140px]">
          <p className="text-xs text-slate-500">Today revenue</p>
          <p className="text-lg font-semibold text-slate-800">{kpi != null ? `${Number(kpi.revenue_today).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} EGP` : '—'}</p>
        </div>
      </div>

      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-xl font-semibold text-slate-800">Reception</h1>
        <div className="flex gap-3">
          <button
            type="button"
            onClick={() => onNavigate?.('reception_appointments')}
            className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            Appointments
          </button>
        </div>
      </div>

      <div className="mb-4">
        <button
          type="button"
          onClick={() => {
            setShowWalkIn(true)
            setWalkInPrefillPatient(null)
          }}
          className="rounded-lg bg-blue-600 px-6 py-3 text-base font-semibold text-white hover:bg-blue-700 shadow-sm"
        >
          Walk-in
        </button>
      </div>

      <SmartPatientSearch onSelect={handlePatientSelect} />

      <section className="mt-6 rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
        <h2 className="mb-3 text-sm font-semibold text-slate-700">Today’s Appointments</h2>
        {appointmentsLoading ? (
          <p className="text-sm text-slate-500">Loading…</p>
        ) : todayAppointments.length === 0 ? (
          <p className="text-sm text-slate-500">لا توجد مواعيد اليوم / No appointments today</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm text-slate-800">
              <thead>
                <tr className="border-b border-slate-200">
                  <th className="pb-2 pr-3 font-medium w-10">#</th>
                  <th className="pb-2 pr-3 font-medium">Time</th>
                  <th className="pb-2 pr-3 font-medium">Patient</th>
                  <th className="pb-2 pr-3 font-medium">Doctor</th>
                  <th className="pb-2 pr-3 font-medium">Status</th>
                  <th className="pb-2 pr-3 font-medium">Payment</th>
                  <th className="pb-2 font-medium">Actions</th>
                </tr>
              </thead>
              <tbody>
                {todayAppointments.map((row) => (
                  <tr
                    key={row.id}
                    className={`border-b ${
                      row.status === 'pending'
                        ? 'border-amber-100 bg-amber-50/40'
                        : row.status === 'completed'
                        ? 'border-slate-100 bg-slate-50/30'
                        : row.status === 'cancelled'
                        ? 'border-red-50 bg-red-50/20 opacity-60'
                        : 'border-slate-100'
                    }`}
                  >
                    <td className="py-3 pr-3 font-bold text-slate-500 text-sm">
                      {todayAppointments.indexOf(row) + 1}
                    </td>
                    <td className="py-3 pr-3">
                      {row.appointment_date ? new Date(row.appointment_date).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }) : '—'}
                    </td>
                    <td className="py-3 pr-3">
                      <button
                        type="button"
                        onClick={() => onNavigate?.('new_appointment', { patientId: row.patient_id })}
                        className="text-left font-medium text-blue-700 hover:underline"
                      >
                        {row.patient_name ?? '—'}
                      </button>
                      {row.patient_mobile && (
                        <div className="text-xs text-slate-400 mt-0.5">{row.patient_mobile}</div>
                      )}
                    </td>
                    <td className="py-3 pr-3">{row.doctor_name ?? '—'}</td>
                    <td className="py-3 pr-3">
                      <span
                        className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${
                          row.status === 'pending'
                            ? 'bg-amber-100 text-amber-800'
                            : row.status === 'completed'
                            ? 'bg-emerald-100 text-emerald-800'
                            : row.status === 'cancelled'
                            ? 'bg-red-100 text-red-700'
                            : row.status === 'confirmed' || row.status === 'checked_in'
                            ? 'bg-blue-100 text-blue-800'
                            : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {row.status === 'pending'
                          ? 'Waiting'
                          : row.status === 'completed'
                          ? 'Done'
                          : row.status === 'cancelled'
                          ? 'Cancelled'
                          : row.status === 'confirmed'
                          ? 'Confirmed'
                          : row.status === 'checked_in'
                          ? 'In Room'
                          : row.status ?? '—'}
                      </span>
                    </td>
                    <td className="py-3 pr-3">
                      {row.final_total > 0 ? (
                        <span
                          className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${
                            row.is_paid === 1
                              ? 'bg-emerald-100 text-emerald-800'
                              : row.total_paid > 0
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-slate-100 text-slate-500'
                          }`}
                        >
                          {row.is_paid === 1
                            ? 'Paid'
                            : row.total_paid > 0
                            ? `Partial (${Number(row.total_paid).toFixed(0)} / ${Number(
                                row.final_total
                              ).toFixed(0)})`
                            : 'Unpaid'}
                        </span>
                      ) : (
                        <span className="text-xs text-slate-400">—</span>
                      )}
                    </td>
                    <td className="py-3">
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => handleStartVisit(row)}
                          className="rounded bg-slate-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-700"
                        >
                          Start Visit
                        </button>
                        {row.status !== 'cancelled' && (
                          <>
                            <button
                              type="button"
                              onClick={() => updateStatus(row.id, 'completed')}
                              className="rounded bg-emerald-100 px-3 py-1.5 text-xs font-medium text-emerald-700 hover:bg-emerald-200"
                            >
                              Done
                            </button>
                            <button
                              type="button"
                              onClick={() => updateStatus(row.id, 'pending')}
                              className="rounded bg-slate-100 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-200"
                            >
                              Pending
                            </button>
                            <button
                              type="button"
                              onClick={() => cancelAppt(row.id)}
                              className="rounded bg-red-100 px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-200"
                            >
                              Cancel
                            </button>
                          </>
                        )}
                        {row.patient_mobile && (
                          <a
                            href={`https://wa.me/${row.patient_mobile.replace(/[^0-9]/g, '')}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center rounded bg-green-100 px-3 py-1.5 text-xs font-medium text-green-700 hover:bg-green-200"
                          >
                            WhatsApp
                          </a>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {visitAppointment != null && (
        <VisitWorkflowModal
          appointment={visitAppointment}
          onClose={handleCloseVisit}
          onRefresh={loadTodayAppointments}
        />
      )}

      <BookingStepperModal
        open={showWalkIn}
        onClose={() => {
          setShowWalkIn(false)
          setWalkInPrefillPatient(null)
        }}
        prefillPatient={walkInPrefillPatient}
        onSuccess={async ({ appointmentId, paymentAmount }) => {
          setShowWalkIn(false)
          setWalkInPrefillPatient(null)
          loadKpi()

          await loadTodayAppointments()

          if (paymentAmount <= 0) return

          const from = todayISO()
          const findAppointmentRow = async (): Promise<AppointmentRow | undefined> => {
            try {
              const list = await window.api.getAllAppointments({ fromDate: from, toDate: from })
              const rows = Array.isArray(list) ? (list as AppointmentRow[]) : []
              return rows.find((r) => r.id === appointmentId)
            } catch {
              return undefined
            }
          }

          let row = await findAppointmentRow()
          if (!row) {
            await new Promise((resolve) => setTimeout(resolve, 400))
            row = await findAppointmentRow()
          }
          if (row) setVisitAppointment(row)
        }}
      />

      {FEATURE_RECEPTION_ACTIONS && actionsPatient != null && (
        <ReceptionPatientActionsModal
          patient={actionsPatient}
          onClose={() => setActionsPatient(null)}
          onNavigate={onNavigate}
          onVisitStarted={loadTodayAppointments}
          onBookAppointment={(patient) => {
            setWalkInPrefillPatient(patient)
            setShowWalkIn(true)
            setActionsPatient(null)
          }}
        />
      )}
    </div>
  )
}
