import { useCallback, useEffect, useMemo, useState } from 'react'
import toast from 'react-hot-toast'
import SmartPatientSearch from './SmartPatientSearch'
import VisitWorkflowModal from './VisitWorkflowModal'
import ReceptionPatientActionsModal from './ReceptionPatientActionsModal'
import { appConfig, FEATURE_RECEPTION_ACTIONS } from '@config/app.config'
import { appointmentService } from '../domain/services/appointmentService'
import { useLocale } from '../locale/LocaleContext'

const receptionMessages = {
  kpiTodayAppts: { en: 'Today appointments', ar: 'مواعيد اليوم' },
  kpiWaiting: { en: 'Waiting', ar: 'في الانتظار' },
  kpiTodayRevenue: { en: 'Today revenue', ar: 'إيراد اليوم' },
  receptionTitle: { en: 'Reception', ar: 'الاستقبال' },
  appointmentsBtn: { en: 'Appointments', ar: 'المواعيد' },
  shiftBlockTitle: { en: 'Open a shift first', ar: 'افتح الشيفت أولاً' },
  shiftBlockSubtitle: { en: 'Booking requires an open shift.', ar: 'الحجز يتطلب شيفتًا مفتوحًا.' },
  walkIn: { en: 'Walk-in', ar: 'زيارة مباشرة' },
  sectionTodayTitle: { en: "Today's Appointments", ar: 'مواعيد اليوم' },
  loading: { en: 'Loading…', ar: 'جاري التحميل…' },
  emptyToday: { en: 'No appointments today', ar: 'لا توجد مواعيد اليوم' },
  emptyQueueTitle: { en: 'Queue is empty', ar: 'لا يوجد مرضى في الطابور' },
  emptyQueueHint: { en: 'Add a walk-in or book an appointment.', ar: 'أضف زيارة مباشرة أو احجز موعداً.' },
  colHash: { en: '#', ar: '#' },
  colTime: { en: 'Time', ar: 'الوقت' },
  colPatient: { en: 'Patient', ar: 'المريض' },
  colDoctor: { en: 'Doctor', ar: 'الطبيب' },
  colStatus: { en: 'Status', ar: 'الحالة' },
  colPayment: { en: 'Payment', ar: 'الدفع' },
  colActions: { en: 'Actions', ar: 'إجراءات' },
  statusWaiting: { en: 'Waiting', ar: 'منتظر' },
  statusDone: { en: 'Done', ar: 'منتهٍ' },
  statusCancelled: { en: 'Cancelled', ar: 'ملغى' },
  statusConfirmed: { en: 'Confirmed', ar: 'مؤكد' },
  statusInRoom: { en: 'In Room', ar: 'بالغرفة' },
  payPaid: { en: 'Paid', ar: 'مدفوع' },
  payPartial: { en: 'Partial', ar: 'جزئي' },
  payUnpaid: { en: 'Unpaid', ar: 'غير مدفوع' },
  collectPayment: { en: 'Collect Payment', ar: 'تحصيل الدفع' },
  completePayment: { en: 'Complete Payment', ar: 'إكمال الدفع' },
  startVisit: { en: 'Start Visit', ar: 'بدء الزيارة' },
  doneBtn: { en: 'Done', ar: 'إنهاء' },
  receiptTitle: { en: 'Receipt', ar: 'إيصال' },
  cancelAppt: { en: 'Cancel appointment', ar: 'إلغاء الموعد' },
  whatsapp: { en: 'WhatsApp', ar: 'واتساب' },
  loadApptsFailed: { en: "Failed to load today's appointments", ar: 'تعذر تحميل مواعيد اليوم' },
  toastCompleted: { en: 'Appointment marked as completed', ar: 'تم وضع علامة اكتمال على الموعد' },
  toastPending: { en: 'Appointment marked as pending', ar: 'الموعد قيد الانتظار' },
  toastStatusFailed: { en: 'Failed to update status', ar: 'تعذر تحديث الحالة' },
  toastCancelled: { en: 'Appointment cancelled', ar: 'تم إلغاء الموعد' },
  toastCancelFailed: { en: 'Cancel failed', ar: 'فشل الإلغاء' },
  confirmCancel: { en: 'Cancel this appointment? The invoice will be zeroed.', ar: 'إلغاء هذا الموعد؟ ستُصفَّر الفاتورة.' },
}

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

type BookingPrefillPatient = { id: number; full_name: string; mobile: string; dob?: string } | null

interface ReceptionDashboardProps {
  onNavigate?: (view: string, opts?: { patientId?: number }) => void
  /** Called after caller verifies an open shift (see `tryOpenBooking`). */
  onOpenBooking?: (prefillPatient: BookingPrefillPatient) => void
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

type QueuePrimaryKind = 'collect' | 'complete' | 'start_visit' | 'done' | 'receipt' | 'none'

function getQueuePrimaryAction(row: AppointmentRow): QueuePrimaryKind {
  if (row.status === 'cancelled') return 'none'
  if (row.status === 'completed') return 'receipt'

  const hasPositiveBill = row.final_total > 0
  const fullyPaid = row.is_paid === 1
  const partialPay = hasPositiveBill && !fullyPaid && row.total_paid > 0
  const unpaidBill = hasPositiveBill && !fullyPaid && row.total_paid <= 0

  if (unpaidBill) return 'collect'
  if (partialPay) return 'complete'

  if (row.status === 'checked_in') return 'done'
  return 'start_visit'
}

export default function ReceptionDashboard({ onNavigate, onOpenBooking }: ReceptionDashboardProps) {
  const { t, direction } = useLocale()
  const [todayAppointments, setTodayAppointments] = useState<AppointmentRow[]>([])
  const [appointmentsLoading, setAppointmentsLoading] = useState(true)
  const [visitAppointment, setVisitAppointment] = useState<AppointmentRow | null>(null)
  const [actionsPatient, setActionsPatient] = useState<PatientSummary | null>(null)
  const [kpi, setKpi] = useState<{ revenue_today: number } | null>(null)
  const [bookingShiftBlocked, setBookingShiftBlocked] = useState(false)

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
        toast.error(t('loadApptsFailed', receptionMessages))
      })
      .finally(() => setAppointmentsLoading(false))
  }, [])

  const loadKpi = useCallback(() => {
    const from = todayISO()
    window.api.getKpiSummary({ fromDate: from, toDate: from }).then((r: unknown) => {
      if (r && typeof r === 'object' && 'revenue_today' in r) setKpi(r as { revenue_today: number })
      else setKpi(null)
    }).catch(() => setKpi(null))
  }, [t])

  useEffect(() => {
    loadTodayAppointments()
  }, [loadTodayAppointments])

  const tryOpenBooking = useCallback(
    async (prefill: BookingPrefillPatient) => {
      try {
        const shift = await window.api.getCurrentOpenShift()
        if (!shift) {
          setBookingShiftBlocked(true)
          return
        }
        setBookingShiftBlocked(false)
        onOpenBooking?.(prefill)
      } catch {
        setBookingShiftBlocked(true)
      }
    },
    [onOpenBooking]
  )

  useEffect(() => {
    const unsubOpened = window.api.onShiftEvent('shift_opened', () => {
      setBookingShiftBlocked(false)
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

  useEffect(() => {
    const onBookingComplete = async (ev: Event) => {
      const ce = ev as CustomEvent<{ appointmentId: number; paymentAmount: number }>
      const { appointmentId, paymentAmount } = ce.detail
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
        await new Promise((resolve) => setTimeout(resolve, appConfig.timeouts.receptionQueueActionDelayMs))
        row = await findAppointmentRow()
      }
      if (row) setVisitAppointment(row)
    }
    window.addEventListener('clinic-booking-complete', onBookingComplete)
    return () => window.removeEventListener('clinic-booking-complete', onBookingComplete)
  }, [loadKpi, loadTodayAppointments])

  const waitingCount = useMemo(() => todayAppointments.filter((a) => a.status === 'pending').length, [todayAppointments])

  const updateStatus = useCallback(
    async (id: number, status: 'pending' | 'completed') => {
      try {
        const res = await window.api.setAppointmentWorkflowStatus({ appointmentId: id, status })
        if (res && 'error' in res) {
          toast.error((res as { error: string }).error)
          return
        }
        toast.success(status === 'completed' ? t('toastCompleted', receptionMessages) : t('toastPending', receptionMessages))
        loadTodayAppointments()
      } catch (e) {
        toast.error(e instanceof Error ? e.message : t('toastStatusFailed', receptionMessages))
      }
    },
    [loadTodayAppointments, t]
  )

  const cancelAppt = useCallback(
    async (id: number) => {
      if (!window.confirm(t('confirmCancel', receptionMessages)))
        return
      try {
        const res = await appointmentService.cancel(id)
        if (res && 'error' in res) {
          toast.error((res as { error: string }).error)
          return
        }
        toast.success(t('toastCancelled', receptionMessages))
        loadTodayAppointments()
      } catch (e) {
        toast.error(e instanceof Error ? e.message : t('toastCancelFailed', receptionMessages))
      }
    },
    [loadTodayAppointments, t]
  )

  const handlePatientSelect = useCallback(
    (patient: PatientSummary) => {
      if (FEATURE_RECEPTION_ACTIONS) {
        setActionsPatient(patient)
      } else {
        void tryOpenBooking({
          id: patient.id,
          full_name: patient.full_name,
          mobile: patient.mobile,
          dob: patient.dob,
        })
      }
    },
    [tryOpenBooking]
  )

  const handleStartVisit = useCallback((row: AppointmentRow) => {
    if (!row?.id) return
    setVisitAppointment(row)
  }, [])

  const handleCloseVisit = useCallback(() => {
    setVisitAppointment(null)
    loadTodayAppointments()
  }, [loadTodayAppointments])

  return (
    <div className="flex flex-1 flex-col overflow-auto overflow-x-hidden bg-slate-50 p-6 min-w-0" dir={direction}>
      <div className="mb-4 flex flex-wrap gap-4">
        <div className="rounded-lg border border-slate-200 bg-white px-5 py-3 shadow-sm min-w-[140px]">
          <p className="text-xs text-slate-500">{t('kpiTodayAppts', receptionMessages)}</p>
          <p className="text-lg font-semibold text-slate-800">{appointmentsLoading ? '…' : todayAppointments.length}</p>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white px-5 py-3 shadow-sm min-w-[140px]">
          <p className="text-xs text-slate-500">{t('kpiWaiting', receptionMessages)}</p>
          <p className="text-lg font-semibold text-slate-800">{appointmentsLoading ? '…' : waitingCount}</p>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white px-5 py-3 shadow-sm min-w-[140px]">
          <p className="text-xs text-slate-500">{t('kpiTodayRevenue', receptionMessages)}</p>
          <p className="text-lg font-semibold text-slate-800">{kpi != null ? `${Number(kpi.revenue_today).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} EGP` : '—'}</p>
        </div>
      </div>

      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-xl font-semibold text-slate-800">{t('receptionTitle', receptionMessages)}</h1>
        <div className="flex gap-3">
          <button
            type="button"
            onClick={() => onNavigate?.('reception_appointments')}
            className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            {t('appointmentsBtn', receptionMessages)}
          </button>
        </div>
      </div>

      {bookingShiftBlocked && (
        <div
          className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-center"
          role="status"
          dir={direction}
        >
          <p className="font-medium text-slate-900">{t('shiftBlockTitle', receptionMessages)}</p>
          <p className="text-sm text-slate-600">{t('shiftBlockSubtitle', receptionMessages)}</p>
        </div>
      )}

      <div className="mb-4">
        <button
          type="button"
          onClick={() => void tryOpenBooking(null)}
          className="rounded-lg bg-blue-600 px-6 py-3 text-base font-semibold text-white hover:bg-blue-700 shadow-sm"
        >
          {t('walkIn', receptionMessages)}
        </button>
      </div>

      <SmartPatientSearch onSelect={handlePatientSelect} />

      <section className="mt-6 rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
        <h2 className="mb-3 text-sm font-semibold text-slate-700">{t('sectionTodayTitle', receptionMessages)}</h2>
        {appointmentsLoading ? (
          <p className="text-sm text-slate-500">{t('loading', receptionMessages)}</p>
        ) : todayAppointments.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-4 rounded-lg border border-dashed border-slate-200 bg-slate-50/80 px-6 py-10 text-center">
            <p className="text-base font-medium text-slate-800">{t('emptyQueueTitle', receptionMessages)}</p>
            <p className="text-sm text-slate-600">{t('emptyQueueHint', receptionMessages)}</p>
            <button
              type="button"
              onClick={() => void tryOpenBooking(null)}
              className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700"
            >
              {t('walkIn', receptionMessages)}
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm text-slate-800">
              <thead>
                <tr className="border-b border-slate-200">
                  <th className="pb-2 pr-3 font-medium w-10">{t('colHash', receptionMessages)}</th>
                  <th className="pb-2 pr-3 font-medium">{t('colTime', receptionMessages)}</th>
                  <th className="pb-2 pr-3 font-medium">{t('colPatient', receptionMessages)}</th>
                  <th className="pb-2 pr-3 font-medium">{t('colDoctor', receptionMessages)}</th>
                  <th className="pb-2 pr-3 font-medium">{t('colStatus', receptionMessages)}</th>
                  <th className="pb-2 pr-3 font-medium">{t('colPayment', receptionMessages)}</th>
                  <th className="pb-2 font-medium">{t('colActions', receptionMessages)}</th>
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
                        onClick={() =>
                          void tryOpenBooking({
                            id: row.patient_id,
                            full_name: row.patient_name,
                            mobile: row.patient_mobile,
                          })
                        }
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
                          ? t('statusWaiting', receptionMessages)
                          : row.status === 'completed'
                          ? t('statusDone', receptionMessages)
                          : row.status === 'cancelled'
                          ? t('statusCancelled', receptionMessages)
                          : row.status === 'confirmed'
                          ? t('statusConfirmed', receptionMessages)
                          : row.status === 'checked_in'
                          ? t('statusInRoom', receptionMessages)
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
                            ? t('payPaid', receptionMessages)
                            : row.total_paid > 0
                            ? `${t('payPartial', receptionMessages)} (${Number(row.total_paid).toFixed(0)} / ${Number(
                                row.final_total
                              ).toFixed(0)})`
                            : t('payUnpaid', receptionMessages)}
                        </span>
                      ) : (
                        <span className="text-xs text-slate-400">—</span>
                      )}
                    </td>
                    <td className="py-3">
                      <div className="flex flex-wrap items-center gap-2">
                        {(() => {
                          const primary = getQueuePrimaryAction(row)
                          if (primary === 'collect') {
                            return (
                              <button
                                type="button"
                                onClick={() => handleStartVisit(row)}
                                className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                              >
                                {t('collectPayment', receptionMessages)}
                              </button>
                            )
                          }
                          if (primary === 'complete') {
                            return (
                              <button
                                type="button"
                                onClick={() => handleStartVisit(row)}
                                className="rounded-lg bg-amber-400 px-3 py-1.5 text-xs font-semibold text-amber-950 hover:bg-amber-500"
                              >
                                {t('completePayment', receptionMessages)}
                              </button>
                            )
                          }
                          if (primary === 'start_visit') {
                            return (
                              <button
                                type="button"
                                onClick={() => handleStartVisit(row)}
                                className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
                              >
                                {t('startVisit', receptionMessages)}
                              </button>
                            )
                          }
                          if (primary === 'done') {
                            return (
                              <button
                                type="button"
                                onClick={() => updateStatus(row.id, 'completed')}
                                className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
                              >
                                {t('doneBtn', receptionMessages)}
                              </button>
                            )
                          }
                          if (primary === 'receipt') {
                            return (
                              <button
                                type="button"
                                onClick={() => handleStartVisit(row)}
                                className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                                title={t('receiptTitle', receptionMessages)}
                                aria-label={t('receiptTitle', receptionMessages)}
                              >
                                <svg
                                  xmlns="http://www.w3.org/2000/svg"
                                  viewBox="0 0 24 24"
                                  fill="none"
                                  stroke="currentColor"
                                  strokeWidth="2"
                                  className="h-5 w-5"
                                  aria-hidden
                                >
                                  <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                                  <path d="M14 2v6h6M16 13H8M16 17H8M10 9H8" />
                                </svg>
                              </button>
                            )
                          }
                          return null
                        })()}
                        {row.status !== 'cancelled' && (
                          <details className="relative">
                            <summary className="flex h-9 w-9 cursor-pointer list-none items-center justify-center rounded-lg border border-slate-200 bg-white text-lg leading-none text-slate-600 hover:bg-slate-50 [&::-webkit-details-marker]:hidden">
                              ⋯
                            </summary>
                            <div className="absolute end-0 z-20 mt-1 min-w-[180px] rounded-lg border border-slate-200 bg-white py-1 shadow-lg">
                              <button
                                type="button"
                                className="block w-full px-3 py-2 text-left text-sm text-red-700 hover:bg-red-50"
                                onClick={(e) => {
                                  const d = e.currentTarget.closest('details')
                                  d?.removeAttribute('open')
                                  void cancelAppt(row.id)
                                }}
                              >
                                {t('cancelAppt', receptionMessages)}
                              </button>
                              {row.patient_mobile && (
                                <a
                                  href={`https://wa.me/${row.patient_mobile.replace(/[^0-9]/g, '')}`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="block px-3 py-2 text-sm text-green-700 hover:bg-green-50"
                                  onClick={(e) => {
                                    const d = e.currentTarget.closest('details')
                                    d?.removeAttribute('open')
                                  }}
                                >
                                  {t('whatsapp', receptionMessages)}
                                </a>
                              )}
                            </div>
                          </details>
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

      {FEATURE_RECEPTION_ACTIONS && actionsPatient != null && (
        <ReceptionPatientActionsModal
          patient={actionsPatient}
          onClose={() => setActionsPatient(null)}
          onNavigate={onNavigate}
          onVisitStarted={loadTodayAppointments}
          onBookAppointment={(patient) => {
            void tryOpenBooking({
              id: patient.id,
              full_name: patient.full_name,
              mobile: patient.mobile,
              dob: patient.dob,
            })
            setActionsPatient(null)
          }}
        />
      )}
    </div>
  )
}
