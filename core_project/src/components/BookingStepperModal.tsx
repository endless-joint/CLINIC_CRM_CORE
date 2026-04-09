import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import toast from 'react-hot-toast'
import ModalOverlay from './ModalOverlay'
import { useLocale } from '../locale/LocaleContext'

type Step = 1 | 2 | 3 | 4 | 5

type PatientSummary = {
  id: number
  full_name: string
  mobile: string
  dob?: string
}

type Specialty = { id: number; name: string }
type Doctor = { id: number; name: string; specialty_id: number }
type Service = { id: number; name: string; price: number; specialty_id: number; doctor_id: number; service_type?: string }
type ServiceMaster = { id: number; name: string; default_price: number; default_doctor_commission_percent: number; is_active: number }
type PaymentMethod = { id: number; name: string; type: string; receiving_number: string | null }

type DiscountMode = 'absolute' | 'percent'

type LineItemRow = {
  key: string
  service_id: number
  doctor_id: number
  quantity: number
  unit_price?: number
}

export interface BookingStepperModalProps {
  open: boolean
  onClose: () => void
  onSuccess: (result: { appointmentId: number; invoiceId: number; paymentAmount: number }) => void
  prefillPatient?: { id: number; full_name: string; mobile: string; dob?: string } | null
}

const STEPS: { step: Step; label: string }[] = [
  { step: 1, label: 'Patient' },
  { step: 2, label: 'Specialty' },
  { step: 3, label: 'Doctor' },
  { step: 4, label: 'Services' },
  { step: 5, label: 'Payment' },
]

function pad2(n: number): string {
  return String(n).padStart(2, '0')
}

function formatNowLocalYYYYMMDDHHMM(): string {
  const d = new Date()
  const yyyy = d.getFullYear()
  const mm = pad2(d.getMonth() + 1)
  const dd = pad2(d.getDate())
  const hh = pad2(d.getHours())
  const min = pad2(d.getMinutes())
  return `${yyyy}-${mm}-${dd} ${hh}:${min}`
}

/** "YYYY-MM-DD HH:MM" → value for input[type=datetime-local] ("YYYY-MM-DDTHH:mm"). */
function ymdHmToDatetimeLocal(ymdHm: string): string {
  const s = ymdHm.trim()
  const sp = s.indexOf(' ')
  if (sp < 0) return ''
  const datePart = s.slice(0, sp)
  const timePart = s.slice(sp + 1).trim()
  if (!/^\d{4}-\d{2}-\d{2}$/.test(datePart) || !/^\d{2}:\d{2}$/.test(timePart)) return ''
  return `${datePart}T${timePart}`
}

/** input[type=datetime-local] value ("YYYY-MM-DDTHH:mm" or with seconds) → "YYYY-MM-DD HH:MM". */
function datetimeLocalToYmdHm(local: string): string {
  const v = local.trim()
  if (!v) return formatNowLocalYYYYMMDDHHMM()
  const [datePart, rest = ''] = v.split('T')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(datePart)) return formatNowLocalYYYYMMDDHHMM()
  const m = rest.match(/^(\d{2}):(\d{2})/)
  if (!m) return `${datePart} 00:00`
  return `${datePart} ${m[1]}:${m[2]}`
}

function todayDatetimeLocalMin(): string {
  const d = new Date()
  const yyyy = d.getFullYear()
  const mm = pad2(d.getMonth() + 1)
  const dd = pad2(d.getDate())
  return `${yyyy}-${mm}-${dd}T00:00`
}

function currency(n: number): string {
  return `${Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} EGP`
}

function isMobileRequiredForMethod(methodType: string | undefined, amount: number): boolean {
  if (amount <= 0) return false
  return methodType === 'instapay' || methodType === 'wallet'
}

function dotClass(active: boolean, completed: boolean): string {
  if (active) return 'border-blue-600 bg-blue-600 text-white'
  if (completed) return 'border-emerald-600 bg-emerald-50 text-emerald-700'
  return 'border-slate-300 bg-white text-slate-600'
}

export default function BookingStepperModal({ open, onClose, onSuccess, prefillPatient }: BookingStepperModalProps) {
  const { direction } = useLocale()

  const [step, setStep] = useState<Step>(1)

  // Step 1
  const [patient, setPatient] = useState<PatientSummary | null>(null)
  const [internalPrefill, setInternalPrefill] = useState<PatientSummary | null>(null)
  const [patientQuery, setPatientQuery] = useState('')
  const [patientSearching, setPatientSearching] = useState(false)
  const [patientSearchedOnce, setPatientSearchedOnce] = useState(false)
  const [patientResults, setPatientResults] = useState<PatientSummary[]>([])
  const [patientSelectedFromResults, setPatientSelectedFromResults] = useState(false)

  const [regFullName, setRegFullName] = useState('')
  const [regGender, setRegGender] = useState<'male' | 'female'>('male')
  const [regMobile, setRegMobile] = useState('')
  const [regDob, setRegDob] = useState('')
  const [regAddress, setRegAddress] = useState('')
  const [regNotes, setRegNotes] = useState('')
  const [regSubmitting, setRegSubmitting] = useState(false)

  // Step 2
  const [specialties, setSpecialties] = useState<Specialty[]>([])
  const [specialtiesLoading, setSpecialtiesLoading] = useState(false)
  const [selectedSpecialtyId, setSelectedSpecialtyId] = useState<number | null>(null)

  // Step 3
  const [doctors, setDoctors] = useState<Doctor[]>([])
  const [doctorsLoading, setDoctorsLoading] = useState(false)
  const [selectedDoctorId, setSelectedDoctorId] = useState<number | null>(null)

  // Step 4
  const [services, setServices] = useState<Service[]>([])
  const [servicesLoading, setServicesLoading] = useState(false)
  const [followUpEligible, setFollowUpEligible] = useState<boolean | null>(null)
  const [selectedServiceIds, setSelectedServiceIds] = useState<number[]>([])

  const [advancedBilling, setAdvancedBilling] = useState(false)
  const [servicesMaster, setServicesMaster] = useState<ServiceMaster[]>([])
  const [servicesMasterLoading, setServicesMasterLoading] = useState(false)
  const [lineItems, setLineItems] = useState<LineItemRow[]>([])

  const [discountMode, setDiscountMode] = useState<DiscountMode>('absolute')
  const [discountInput, setDiscountInput] = useState('')

  // Step 5
  const [appointmentDate, setAppointmentDate] = useState(() => formatNowLocalYYYYMMDDHHMM())
  const [paymentMethods, setPaymentMethods] = useState<PaymentMethod[]>([])
  const [paymentMethodsLoading, setPaymentMethodsLoading] = useState(false)
  const [paymentMethodName, setPaymentMethodName] = useState<string>('')
  const [paymentAmountInput, setPaymentAmountInput] = useState('')
  const [paymentMobile, setPaymentMobile] = useState('')
  const [paymentReference, setPaymentReference] = useState('')
  const [submitLoading, setSubmitLoading] = useState(false)
  const [mobileError, setMobileError] = useState<string | null>(null)

  const searchDebounceRef = useRef<number | null>(null)

  const resetAll = useCallback(() => {
    setStep(1)

    setPatient(null)
    setInternalPrefill(null)
    setPatientQuery('')
    setPatientSearching(false)
    setPatientSearchedOnce(false)
    setPatientResults([])
    setPatientSelectedFromResults(false)
    setRegFullName('')
    setRegGender('male')
    setRegMobile('')
    setRegDob('')
    setRegAddress('')
    setRegNotes('')
    setRegSubmitting(false)

    setSpecialties([])
    setSpecialtiesLoading(false)
    setSelectedSpecialtyId(null)

    setDoctors([])
    setDoctorsLoading(false)
    setSelectedDoctorId(null)

    setServices([])
    setServicesLoading(false)
    setFollowUpEligible(null)
    setSelectedServiceIds([])

    setAdvancedBilling(false)
    setServicesMaster([])
    setServicesMasterLoading(false)
    setLineItems([])

    setDiscountMode('absolute')
    setDiscountInput('')

    setAppointmentDate(formatNowLocalYYYYMMDDHHMM())

    setPaymentMethods([])
    setPaymentMethodsLoading(false)
    setPaymentMethodName('')
    setPaymentAmountInput('')
    setPaymentMobile('')
    setPaymentReference('')
    setSubmitLoading(false)
    setMobileError(null)

    if (searchDebounceRef.current != null) {
      window.clearTimeout(searchDebounceRef.current)
      searchDebounceRef.current = null
    }
  }, [])

  useEffect(() => {
    if (!open) {
      resetAll()
      return
    }
    resetAll()
    if (prefillPatient) {
      const p: PatientSummary = { id: prefillPatient.id, full_name: prefillPatient.full_name, mobile: prefillPatient.mobile, dob: prefillPatient.dob }
      setInternalPrefill(p)
      setPatient(p)
    }
  }, [open, prefillPatient, resetAll])

  const effectivePatient = patient

  const handleSearchPatients = useCallback(async () => {
    const q = patientQuery.trim()
    setPatientSearchedOnce(true)
    setPatientSelectedFromResults(false)
    if (!q) {
      setPatientResults([])
      toast.error('Enter mobile or name to search')
      return
    }
    setPatientSearching(true)
    try {
      const list = await window.api.findPatientByMobileOrName(q)
      const arr = Array.isArray(list) ? (list as PatientSummary[]) : []
      setPatientResults(arr)
      if (arr.length === 1) {
        setPatient(arr[0])
        setPatientSelectedFromResults(true)
      }
    } catch {
      setPatientResults([])
      toast.error('Search failed')
    } finally {
      setPatientSearching(false)
    }
  }, [patientQuery])

  useEffect(() => {
    if (!open) return
    if (internalPrefill) return
    const q = patientQuery.trim()
    if (!q) {
      if (searchDebounceRef.current != null) {
        window.clearTimeout(searchDebounceRef.current)
        searchDebounceRef.current = null
      }
      setPatientResults([])
      setPatientSearchedOnce(false)
      setPatientSelectedFromResults(false)
      return
    }
    if (searchDebounceRef.current != null) window.clearTimeout(searchDebounceRef.current)
    searchDebounceRef.current = window.setTimeout(() => {
      handleSearchPatients()
    }, 300)
    return () => {
      if (searchDebounceRef.current != null) window.clearTimeout(searchDebounceRef.current)
    }
  }, [open, internalPrefill, patientQuery, handleSearchPatients])

  const canGoNextFromPatient = effectivePatient != null

  const showMiniRegistration = useMemo(() => {
    if (internalPrefill) return false
    if (!patientSearchedOnce) return false
    if (patientSearching) return false
    return patientResults.length === 0
  }, [internalPrefill, patientSearchedOnce, patientSearching, patientResults.length])

  const loadSpecialties = useCallback(async () => {
    setSpecialtiesLoading(true)
    try {
      const list = await window.api.getSpecialties()
      const arr = Array.isArray(list) ? (list as Specialty[]) : []
      setSpecialties(arr)
      if (arr.length === 1) {
        setSelectedSpecialtyId(arr[0].id)
        setStep(3)
      }
    } catch {
      setSpecialties([])
      toast.error('Failed to load specialties')
    } finally {
      setSpecialtiesLoading(false)
    }
  }, [])

  useEffect(() => {
    if (!open) return
    loadSpecialties()
  }, [open, loadSpecialties])

  const loadDoctors = useCallback(async (specialtyId: number) => {
    setDoctorsLoading(true)
    try {
      const list = await window.api.getDoctorsBySpecialty(specialtyId)
      const arr = Array.isArray(list) ? (list as Doctor[]) : []
      setDoctors(arr)
      if (arr.length === 1) {
        setSelectedDoctorId(arr[0].id)
        setStep(4)
      }
    } catch {
      setDoctors([])
      toast.error('Failed to load doctors')
    } finally {
      setDoctorsLoading(false)
    }
  }, [])

  useEffect(() => {
    if (!open) return
    if (!selectedSpecialtyId) {
      setDoctors([])
      setSelectedDoctorId(null)
      return
    }
    setSelectedDoctorId(null)
    setServices([])
    setSelectedServiceIds([])
    setLineItems([])
    setFollowUpEligible(null)
    loadDoctors(selectedSpecialtyId)
  }, [open, selectedSpecialtyId, loadDoctors])

  const loadServices = useCallback(async (doctorId: number) => {
    setServicesLoading(true)
    try {
      const list = await window.api.getServicesByDoctor(doctorId)
      const arr = Array.isArray(list) ? (list as Service[]) : []
      setServices(arr)
    } catch {
      setServices([])
      toast.error('Failed to load services')
    } finally {
      setServicesLoading(false)
    }
  }, [])

  useEffect(() => {
    if (!open) return
    if (!selectedDoctorId) {
      setServices([])
      setSelectedServiceIds([])
      setLineItems([])
      setFollowUpEligible(null)
      return
    }
    setSelectedServiceIds([])
    setLineItems([])
    loadServices(selectedDoctorId)
  }, [open, selectedDoctorId, loadServices])

  useEffect(() => {
    if (!open) return
    if (!effectivePatient?.id || !selectedDoctorId) {
      setFollowUpEligible(null)
      return
    }
    let cancelled = false
    window.api
      .checkFollowUpEligibility(effectivePatient.id, selectedDoctorId, 'followup_consult')
      .then((r: unknown) => {
        if (cancelled) return
        const eligible = !!(r && typeof r === 'object' && 'eligible' in (r as Record<string, unknown>) && (r as { eligible: unknown }).eligible)
        setFollowUpEligible(eligible)
      })
      .catch(() => {
        if (!cancelled) setFollowUpEligible(null)
      })
    return () => {
      cancelled = true
    }
  }, [open, effectivePatient?.id, selectedDoctorId])

  const visibleServices = useMemo(() => {
    return services.filter((s) => {
      if (s.service_type === 'followup_consult') return followUpEligible === true
      return true
    })
  }, [services, followUpEligible])

  const toggleService = useCallback((id: number) => {
    setSelectedServiceIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
  }, [])

  const subtotalSimple = useMemo(() => {
    return selectedServiceIds.reduce((sum, id) => {
      const s = visibleServices.find((x) => x.id === id)
      return sum + (s?.price ?? 0)
    }, 0)
  }, [selectedServiceIds, visibleServices])

  const subtotalAdvanced = useMemo(() => {
    return lineItems.reduce((sum, row) => {
      const m = servicesMaster.find((x) => x.id === row.service_id)
      const price = row.unit_price ?? m?.default_price ?? 0
      return sum + price * Math.max(1, row.quantity || 1)
    }, 0)
  }, [lineItems, servicesMaster])

  const subtotal = advancedBilling ? subtotalAdvanced : subtotalSimple

  const discountAbs = useMemo(() => {
    const raw = Number.parseFloat(discountInput) || 0
    let abs = discountMode === 'absolute' ? raw : subtotal > 0 ? (subtotal * raw) / 100 : 0
    if (abs > subtotal) abs = subtotal
    if (abs < 0) abs = 0
    return abs
  }, [discountInput, discountMode, subtotal])

  const total = useMemo(() => Math.max(0, subtotal - discountAbs), [subtotal, discountAbs])

  const commissionPreview = useMemo(() => {
    if (!advancedBilling) return 0
    return lineItems.reduce((sum, row) => {
      const m = servicesMaster.find((x) => x.id === row.service_id)
      const pct = m?.default_doctor_commission_percent ?? 0
      const price = row.unit_price ?? m?.default_price ?? 0
      const lineTotal = price * Math.max(1, row.quantity || 1)
      return sum + (lineTotal * pct) / 100
    }, 0)
  }, [advancedBilling, lineItems, servicesMaster])

  const hasSelectedServices = selectedServiceIds.length > 0
  const hasLineItems = lineItems.length > 0
  const canGoNextFromServices = advancedBilling ? hasLineItems : hasSelectedServices

  const loadServicesMaster = useCallback(async () => {
    setServicesMasterLoading(true)
    try {
      const list = await window.api.getServicesMaster()
      const arr = Array.isArray(list) ? (list as ServiceMaster[]) : []
      setServicesMaster(arr)
    } catch {
      setServicesMaster([])
      toast.error('Failed to load service catalog')
    } finally {
      setServicesMasterLoading(false)
    }
  }, [])

  useEffect(() => {
    if (!open) return
    if (!advancedBilling) return
    if (servicesMaster.length > 0) return
    loadServicesMaster()
  }, [open, advancedBilling, servicesMaster.length, loadServicesMaster])

  const ensureLineItemsInitialized = useCallback(() => {
    if (lineItems.length > 0) return
    const firstService = servicesMaster.find((s) => s.is_active === 1) ?? servicesMaster[0]
    const firstDoctor = doctors[0]
    if (!firstService || !firstDoctor) return
    setLineItems([{ key: crypto.randomUUID(), service_id: firstService.id, doctor_id: firstDoctor.id, quantity: 1, unit_price: firstService.default_price }])
  }, [doctors, lineItems.length, servicesMaster])

  useEffect(() => {
    if (!open) return
    if (!advancedBilling) return
    ensureLineItemsInitialized()
  }, [open, advancedBilling, ensureLineItemsInitialized])

  const paymentAmountNum = useMemo(() => Math.max(0, Number.parseFloat(paymentAmountInput) || 0), [paymentAmountInput])
  const selectedPaymentMethod = useMemo(() => paymentMethods.find((m) => m.name === paymentMethodName), [paymentMethods, paymentMethodName])
  const methodType = selectedPaymentMethod?.type
  const needsMobile = isMobileRequiredForMethod(methodType, paymentAmountNum)

  const loadPaymentMethods = useCallback(async () => {
    setPaymentMethodsLoading(true)
    try {
      const list = await window.api.getActivePaymentMethods()
      const arr = Array.isArray(list) ? (list as PaymentMethod[]) : []
      setPaymentMethods(arr)
      if (arr.length > 0) setPaymentMethodName(arr[0].name)
    } catch {
      setPaymentMethods([])
      toast.error('Failed to load payment methods')
    } finally {
      setPaymentMethodsLoading(false)
    }
  }, [])

  useEffect(() => {
    if (!open) return
    loadPaymentMethods()
  }, [open, loadPaymentMethods])

  useEffect(() => {
    if (!open) return
    setMobileError(null)
    if (!needsMobile) return
    if (!paymentMobile.trim()) setMobileError('Mobile number is required for this method when amount > 0')
  }, [open, needsMobile, paymentMobile])

  const canSubmit = useMemo(() => {
    if (!effectivePatient) return false
    if (!selectedSpecialtyId) return false
    if (!selectedDoctorId) return false
    if (!canGoNextFromServices) return false
    if (paymentAmountNum > 0 && !paymentMethodName) return false
    if (needsMobile && !paymentMobile.trim()) return false
    return true
  }, [
    effectivePatient,
    selectedSpecialtyId,
    selectedDoctorId,
    canGoNextFromServices,
    paymentAmountNum,
    paymentMethodName,
    needsMobile,
    paymentMobile,
  ])

  const goBack = useCallback(() => {
    setStep((s) => (s > 1 ? ((s - 1) as Step) : s))
  }, [])

  const completedStep = useCallback(
    (s: Step) => {
      if (s === 1) return effectivePatient != null
      if (s === 2) return selectedSpecialtyId != null
      if (s === 3) return selectedDoctorId != null
      if (s === 4) return canGoNextFromServices
      return false
    },
    [effectivePatient, selectedSpecialtyId, selectedDoctorId, canGoNextFromServices]
  )

  const handleJumpTo = useCallback(
    (target: Step) => {
      if (target >= step) return
      if (!completedStep(target)) return
      setStep(target)
    },
    [completedStep, step]
  )

  const submit = useCallback(async () => {
    if (!canSubmit) return
    setSubmitLoading(true)
    try {
      const payload: Record<string, unknown> = {
        patient_id: effectivePatient!.id,
        specialty_id: selectedSpecialtyId!,
        doctor_id: selectedDoctorId!,
        appointment_date: appointmentDate,
      }

      if (discountAbs > 0) payload.discount = discountAbs

      if (!advancedBilling) {
        payload.service_ids = selectedServiceIds
      } else {
        payload.service_ids = []
        payload.line_items = lineItems.map((r) => ({
          service_id: r.service_id,
          doctor_id: r.doctor_id,
          quantity: Math.max(1, r.quantity || 1),
          unit_price: r.unit_price,
        }))
      }

      if (paymentAmountNum > 0) {
        payload.payment_amount = paymentAmountNum
        payload.payment_method = paymentMethodName
        if (needsMobile) payload.payment_mobile = paymentMobile.trim()
        if (paymentReference.trim()) payload.payment_reference = paymentReference.trim()
      }

      const result = await window.api.createAppointmentWithInvoiceAndPayment(payload)
      if (result && typeof result === 'object' && 'error' in (result as Record<string, unknown>)) {
        toast.error(((result as { error?: string }).error as string) ?? 'Failed to create appointment')
        return
      }
      if (!result || typeof result !== 'object' || !('appointmentId' in (result as Record<string, unknown>)) || !('invoiceId' in (result as Record<string, unknown>))) {
        toast.error('Unexpected response while creating appointment')
        return
      }
      const appointmentId = Number((result as { appointmentId: unknown }).appointmentId)
      const invoiceId = Number((result as { invoiceId: unknown }).invoiceId)
      onSuccess({ appointmentId, invoiceId, paymentAmount: paymentAmountNum })
      onClose()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to create appointment')
    } finally {
      setSubmitLoading(false)
    }
  }, [
    advancedBilling,
    canSubmit,
    discountAbs,
    effectivePatient,
    lineItems,
    needsMobile,
    onClose,
    onSuccess,
    paymentAmountNum,
    paymentMethodName,
    paymentMobile,
    paymentReference,
    selectedDoctorId,
    selectedServiceIds,
    selectedSpecialtyId,
    appointmentDate,
  ])

  const responsiveStepIndicator = (
    <div className="mb-4">
      <div className="sm:hidden text-sm text-slate-700">
        <span className="font-semibold">Step {step} of 5</span> — {STEPS.find((s) => s.step === step)?.label}
      </div>
      <div className="hidden sm:flex items-center gap-2" dir={direction}>
        {STEPS.map((s, idx) => {
          const isActive = s.step === step
          const isCompleted = s.step < step && completedStep(s.step)
          const clickable = isCompleted
          return (
            <div key={s.step} className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => clickable && handleJumpTo(s.step)}
                className={`inline-flex h-8 w-8 items-center justify-center rounded-full border text-sm font-semibold ${dotClass(isActive, isCompleted)} ${clickable ? 'cursor-pointer' : 'cursor-default'}`}
                aria-label={`Step ${s.step}: ${s.label}`}
                disabled={!clickable}
              >
                {isCompleted ? '✓' : s.step}
              </button>
              <div className={`text-sm ${isActive ? 'font-semibold text-slate-900' : isCompleted ? 'text-slate-700' : 'text-slate-500'}`}>
                {s.label}
              </div>
              {idx < STEPS.length - 1 && <div className="h-px w-6 bg-slate-200" aria-hidden="true" />}
            </div>
          )
        })}
      </div>
    </div>
  )

  const PatientStep = (
    <div className="space-y-4">
      {internalPrefill && effectivePatient ? (
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="text-sm font-semibold text-slate-900">{effectivePatient.full_name}</div>
              <div className="text-sm text-slate-600">{effectivePatient.mobile}</div>
              {effectivePatient.dob && <div className="text-xs text-slate-500 mt-1">DOB {effectivePatient.dob}</div>}
            </div>
            <button
              type="button"
              onClick={() => {
                setInternalPrefill(null)
                setPatient(null)
                setPatientQuery('')
                setPatientResults([])
                setPatientSearchedOnce(false)
                setPatientSelectedFromResults(false)
              }}
              className="rounded border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Change patient
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="rounded-lg border border-slate-200 bg-white p-4">
            <label className="block text-xs font-medium text-slate-600 mb-1">Search patient</label>
            <div className="flex gap-2">
              <input
                type="text"
                placeholder="Mobile or name"
                value={patientQuery}
                onChange={(e) => setPatientQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleSearchPatients()
                }}
                className="flex-1 rounded border border-slate-300 px-3 py-2 text-slate-800"
              />
              <button
                type="button"
                onClick={handleSearchPatients}
                disabled={patientSearching}
                className="rounded bg-blue-600 px-4 py-2 text-white disabled:opacity-50"
              >
                {patientSearching ? 'Searching…' : 'Search'}
              </button>
            </div>

            {patientResults.length > 1 && (
              <div className="mt-3">
                <div className="text-xs text-slate-500 mb-2">Select a patient</div>
                <div className="max-h-56 overflow-auto rounded border border-slate-200">
                  {patientResults.map((p) => {
                    const selected = effectivePatient?.id === p.id && patientSelectedFromResults
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => {
                          setPatient(p)
                          setPatientSelectedFromResults(true)
                        }}
                        className={`w-full px-3 py-2 text-left text-sm hover:bg-slate-50 border-b border-slate-100 last:border-b-0 ${
                          selected ? 'bg-blue-50 ring-1 ring-inset ring-blue-200' : 'bg-white'
                        }`}
                      >
                        <div className="font-medium text-slate-800">{p.full_name}</div>
                        <div className="text-xs text-slate-500">{p.mobile}{p.dob ? ` · DOB ${p.dob}` : ''}</div>
                      </button>
                    )
                  })}
                </div>
              </div>
            )}
          </div>

          {showMiniRegistration && (
            <div className="rounded-lg border border-slate-200 bg-white p-4">
              <div className="text-sm font-semibold text-slate-800">Not found — register patient</div>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-600 mb-1">Full name *</label>
                  <input
                    type="text"
                    value={regFullName}
                    onChange={(e) => setRegFullName(e.target.value)}
                    className="w-full rounded border border-slate-300 px-3 py-2 text-slate-800"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Gender *</label>
                  <select
                    value={regGender}
                    onChange={(e) => setRegGender(e.target.value as 'male' | 'female')}
                    className="w-full rounded border border-slate-300 px-3 py-2 text-slate-800"
                  >
                    <option value="male">Male</option>
                    <option value="female">Female</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Mobile *</label>
                  <input
                    type="text"
                    value={regMobile}
                    onChange={(e) => setRegMobile(e.target.value)}
                    className="w-full rounded border border-slate-300 px-3 py-2 text-slate-800"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">DOB (optional)</label>
                  <input
                    type="date"
                    value={regDob}
                    onChange={(e) => setRegDob(e.target.value)}
                    className="w-full rounded border border-slate-300 px-3 py-2 text-slate-800"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-600 mb-1">Address (optional)</label>
                  <input
                    type="text"
                    value={regAddress}
                    onChange={(e) => setRegAddress(e.target.value)}
                    className="w-full rounded border border-slate-300 px-3 py-2 text-slate-800"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-600 mb-1">Notes (optional)</label>
                  <textarea
                    rows={2}
                    value={regNotes}
                    onChange={(e) => setRegNotes(e.target.value)}
                    className="w-full rounded border border-slate-300 px-3 py-2 text-slate-800 resize-y min-h-[2.5rem]"
                  />
                </div>
              </div>
              <div className="mt-4 flex justify-end">
                <button
                  type="button"
                  disabled={regSubmitting}
                  onClick={async () => {
                    if (!regFullName.trim() || !regMobile.trim()) {
                      toast.error('Full name and mobile are required')
                      return
                    }
                    setRegSubmitting(true)
                    try {
                      const created = await window.api.addPatient({
                        full_name: regFullName.trim(),
                        mobile: regMobile.trim(),
                        gender: regGender,
                        dob: regDob ? regDob : '',
                        address: regAddress.trim() || undefined,
                        notes: regNotes.trim() || undefined,
                      })
                      if (!created || typeof created !== 'object' || !('success' in (created as Record<string, unknown>))) {
                        toast.error('Failed to create patient')
                        return
                      }

                      const result = created as {
                        success: boolean
                        id?: number | bigint
                        error?: string
                        existingPatient?: { id: number; mobile: string; full_name: string; gender: string; dob: string }
                      }

                      if (result.success === false) {
                        if (result.existingPatient) {
                          setPatient({
                            id: Number(result.existingPatient.id),
                            full_name: result.existingPatient.full_name,
                            mobile: result.existingPatient.mobile,
                            dob: result.existingPatient.dob || undefined,
                          })
                          toast('Patient with this mobile already exists — selected automatically', { duration: 4500 })
                          setStep(2)
                          return
                        }
                        toast.error(result.error ?? 'Failed to create patient')
                        return
                      }

                      const newId = result.id
                      if (newId == null) {
                        toast.error('Failed to create patient')
                        return
                      }
                      const p: PatientSummary = {
                        id: Number(newId),
                        full_name: regFullName.trim(),
                        mobile: regMobile.trim(),
                        dob: regDob ? regDob : undefined,
                      }
                      setPatient(p)
                      setStep(2)
                    } catch (e) {
                      toast.error(e instanceof Error ? e.message : 'Failed to create patient')
                    } finally {
                      setRegSubmitting(false)
                    }
                  }}
                  className="rounded bg-blue-600 px-5 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
                >
                  {regSubmitting ? 'Creating…' : 'Create & continue'}
                </button>
              </div>
            </div>
          )}

          {effectivePatient && (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
              <div className="text-sm font-semibold text-slate-900">{effectivePatient.full_name}</div>
              <div className="text-sm text-slate-600">{effectivePatient.mobile}{effectivePatient.dob ? ` · DOB ${effectivePatient.dob}` : ''}</div>
            </div>
          )}
        </>
      )}

      <div className="flex justify-end">
        <button
          type="button"
          onClick={() => setStep(2)}
          disabled={!canGoNextFromPatient}
          className="rounded bg-blue-600 px-6 py-2 font-medium text-white hover:bg-blue-700 disabled:opacity-50"
        >
          Next
        </button>
      </div>
    </div>
  )

  const SpecialtyStep = (
    <div>
      {specialtiesLoading ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-16 rounded-lg border border-slate-200 bg-slate-100 animate-pulse" />
          ))}
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {specialties.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => {
                setSelectedSpecialtyId(s.id)
                setStep(3)
              }}
              className="rounded-lg border border-slate-200 bg-white p-4 text-left hover:bg-slate-50"
            >
              <div className="font-semibold text-slate-800">{s.name}</div>
            </button>
          ))}
          {specialties.length === 0 && (
            <div className="text-sm text-slate-500">No specialties found.</div>
          )}
        </div>
      )}
      <div className="mt-4 flex justify-between">
        <button
          type="button"
          onClick={goBack}
          className="rounded border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
        >
          Back
        </button>
        <div />
      </div>
    </div>
  )

  const DoctorStep = (
    <div>
      {doctorsLoading ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-16 rounded-lg border border-slate-200 bg-slate-100 animate-pulse" />
          ))}
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {doctors.map((d) => (
            <button
              key={d.id}
              type="button"
              onClick={() => {
                setSelectedDoctorId(d.id)
                setStep(4)
              }}
              className={`rounded-lg border p-4 text-left hover:bg-slate-50 ${
                selectedDoctorId === d.id
                  ? 'border-blue-500 bg-blue-50 ring-1 ring-blue-400'
                  : 'border-slate-200 bg-white'
              }`}
            >
              <div className="font-semibold text-slate-800">{d.name}</div>
            </button>
          ))}
          {doctors.length === 0 && (
            <div className="text-sm text-slate-500">No doctors found.</div>
          )}
        </div>
      )}
      <div className="mt-4 flex justify-between">
        <button
          type="button"
          onClick={goBack}
          className="rounded border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
        >
          Back
        </button>
        <div />
      </div>
    </div>
  )

  const ServicesStep = (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div className="text-sm font-semibold text-slate-800">Services</div>
        <label className="flex items-center gap-2 text-sm text-slate-700">
          <span className="text-sm">Advanced billing</span>
          <button
            type="button"
            onClick={() => setAdvancedBilling((v) => !v)}
            className={`relative inline-flex h-6 w-11 items-center rounded-full border ${
              advancedBilling ? 'bg-blue-600 border-blue-600' : 'bg-slate-200 border-slate-300'
            }`}
            aria-label="Toggle advanced billing"
          >
            <span
              className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition ${
                advancedBilling ? 'translate-x-5' : 'translate-x-1'
              }`}
            />
          </button>
        </label>
      </div>

      {!advancedBilling ? (
        <div className="rounded-lg border border-slate-200 bg-white p-4">
          {servicesLoading ? (
            <div className="space-y-2">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="h-6 rounded bg-slate-100 animate-pulse" />
              ))}
            </div>
          ) : (
            <div className="space-y-2">
              {visibleServices.map((s) => (
                <label key={s.id} className="flex items-center justify-between gap-3 rounded border border-slate-200 px-3 py-2 hover:bg-slate-50 cursor-pointer">
                  <div className="flex items-center gap-3">
                    <input type="checkbox" checked={selectedServiceIds.includes(s.id)} onChange={() => toggleService(s.id)} />
                    <div className="text-sm text-slate-800">
                      {s.name}
                      {s.service_type === 'followup_consult' && (
                        <span className="ml-2 inline-flex items-center rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-700">
                          Follow-up
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="text-sm text-slate-600">{currency(s.price)}</div>
                </label>
              ))}
              {!servicesLoading && visibleServices.length === 0 && (
                <div className="text-sm text-slate-500">No services for this doctor.</div>
              )}
            </div>
          )}
        </div>
      ) : (
        <div className="rounded-lg border border-slate-200 bg-white p-4">
          {servicesMasterLoading ? (
            <div className="space-y-2">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="h-6 rounded bg-slate-100 animate-pulse" />
              ))}
            </div>
          ) : (
            <>
              <div className="space-y-3">
                {lineItems.map((row) => {
                  const master = servicesMaster.find((m) => m.id === row.service_id)
                  const unitPrice = row.unit_price ?? master?.default_price ?? 0
                  const qty = Math.max(1, row.quantity || 1)
                  return (
                    <div key={row.key} className="rounded border border-slate-200 bg-slate-50 p-3">
                      <div className="grid gap-3 sm:grid-cols-12">
                        <div className="sm:col-span-5">
                          <label className="block text-xs font-medium text-slate-600 mb-1">Service</label>
                          <select
                            value={row.service_id}
                            onChange={(e) => {
                              const id = Number(e.target.value)
                              const m = servicesMaster.find((x) => x.id === id)
                              setLineItems((prev) =>
                                prev.map((r) => (r.key === row.key ? { ...r, service_id: id, unit_price: m?.default_price } : r))
                              )
                            }}
                            className="w-full rounded border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800"
                          >
                            {servicesMaster.map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.name} — {currency(s.default_price)}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="sm:col-span-3">
                          <label className="block text-xs font-medium text-slate-600 mb-1">Doctor</label>
                          <select
                            value={row.doctor_id}
                            onChange={(e) => setLineItems((prev) => prev.map((r) => (r.key === row.key ? { ...r, doctor_id: Number(e.target.value) } : r)))}
                            className="w-full rounded border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800"
                          >
                            {doctors.map((d) => (
                              <option key={d.id} value={d.id}>
                                {d.name}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="sm:col-span-2">
                          <label className="block text-xs font-medium text-slate-600 mb-1">Qty</label>
                          <input
                            type="number"
                            min={1}
                            value={qty}
                            onChange={(e) => {
                              const v = Math.max(1, Number(e.target.value) || 1)
                              setLineItems((prev) => prev.map((r) => (r.key === row.key ? { ...r, quantity: v } : r)))
                            }}
                            className="w-full rounded border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800"
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <label className="block text-xs font-medium text-slate-600 mb-1">Unit price</label>
                          <input
                            type="number"
                            min={0}
                            step={0.01}
                            value={row.unit_price ?? ''}
                            placeholder={String(master?.default_price ?? 0)}
                            onChange={(e) => {
                              const v = Number(e.target.value)
                              setLineItems((prev) => prev.map((r) => (r.key === row.key ? { ...r, unit_price: Number.isFinite(v) && v >= 0 ? v : undefined } : r)))
                            }}
                            className="w-full rounded border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800"
                          />
                        </div>
                      </div>
                      <div className="mt-2 flex items-center justify-between gap-3">
                        <div className="text-sm text-slate-700">
                          Line total: <span className="font-semibold">{currency(unitPrice * qty)}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setLineItems((prev) => prev.filter((r) => r.key !== row.key))}
                          className="rounded border border-red-300 bg-red-50 px-3 py-1.5 text-sm font-medium text-red-700 hover:bg-red-100"
                        >
                          Remove
                        </button>
                      </div>
                    </div>
                  )
                })}
              </div>

              <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => {
                    const firstService = servicesMaster.find((s) => s.is_active === 1) ?? servicesMaster[0]
                    const firstDoctor = doctors[0]
                    if (!firstService || !firstDoctor) {
                      toast.error('No catalog services or doctors available')
                      return
                    }
                    setLineItems((prev) => [
                      ...prev,
                      { key: crypto.randomUUID(), service_id: firstService.id, doctor_id: firstDoctor.id, quantity: 1, unit_price: firstService.default_price },
                    ])
                  }}
                  className="rounded border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Add line
                </button>
                <div className="text-sm text-slate-600">
                  Commission preview: <span className="font-semibold">{currency(commissionPreview)}</span>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      <div className="rounded-lg border border-slate-200 bg-white p-4">
        <div className="flex items-center justify-between gap-3">
          <div className="text-sm font-semibold text-slate-800">Discount</div>
          <div className="flex items-center gap-1 rounded border border-slate-300 bg-slate-50 p-1 text-xs">
            <button
              type="button"
              onClick={() => setDiscountMode('absolute')}
              className={`rounded px-2 py-1 ${discountMode === 'absolute' ? 'bg-blue-600 text-white' : 'text-slate-700'}`}
            >
              EGP
            </button>
            <button
              type="button"
              onClick={() => setDiscountMode('percent')}
              className={`rounded px-2 py-1 ${discountMode === 'percent' ? 'bg-blue-600 text-white' : 'text-slate-700'}`}
            >
              %
            </button>
          </div>
        </div>
        <div className="mt-2">
          <input
            type="number"
            min={0}
            step={0.01}
            value={discountInput}
            onChange={(e) => setDiscountInput(e.target.value)}
            placeholder="0"
            className="w-full rounded border border-slate-300 px-3 py-2 text-slate-800"
          />
          <div className="mt-2 text-xs text-slate-500">
            Applied discount: <span className="font-semibold">{currency(discountAbs)}</span> (Subtotal {currency(subtotal)})
          </div>
        </div>
      </div>

      <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 p-4">
        <div className="text-sm text-slate-700">
          Subtotal <span className="font-semibold">{currency(subtotal)}</span> · Discount <span className="font-semibold">{currency(discountAbs)}</span>
        </div>
        <div className="text-sm font-semibold text-slate-900">Total {currency(total)}</div>
      </div>

      <div className="flex justify-between">
        <button
          type="button"
          onClick={goBack}
          className="rounded border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
        >
          Back
        </button>
        <button
          type="button"
          onClick={() => setStep(5)}
          disabled={!canGoNextFromServices}
          className="rounded bg-blue-600 px-6 py-2 font-medium text-white hover:bg-blue-700 disabled:opacity-50"
        >
          Next
        </button>
      </div>
    </div>
  )

  const PaymentStep = (
    <div className="flex flex-col min-h-[55vh]">
      <div className="min-h-0 flex-1 overflow-auto pr-1">
        <div className="space-y-4">
          <div className="rounded-lg border border-slate-200 bg-white p-4">
            <div className="flex items-center justify-between gap-3">
              <div className="text-sm font-semibold text-slate-800">Payment</div>
              <button
                type="button"
                onClick={() => setPaymentAmountInput('0')}
                className="rounded border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Pay Later
              </button>
            </div>

            <div className="mt-3">
              <label className="block text-xs font-medium text-slate-600 mb-1">{'Appointment date & time'}</label>
              <input
                type="datetime-local"
                min={todayDatetimeLocalMin()}
                value={ymdHmToDatetimeLocal(appointmentDate)}
                onChange={(e) => setAppointmentDate(datetimeLocalToYmdHm(e.target.value))}
                className="w-full rounded border border-slate-300 px-3 py-2 text-slate-800"
              />
            </div>

            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Amount (EGP)</label>
                <input
                  type="number"
                  min={0}
                  step={0.01}
                  value={paymentAmountInput}
                  onChange={(e) => setPaymentAmountInput(e.target.value)}
                  placeholder="0 = Pay later"
                  className="w-full rounded border border-slate-300 px-3 py-2 text-slate-800"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Payment method</label>
                <select
                  value={paymentMethodName}
                  onChange={(e) => setPaymentMethodName(e.target.value)}
                  disabled={paymentMethodsLoading || paymentMethods.length === 0}
                  className="w-full rounded border border-slate-300 px-3 py-2 text-slate-800 disabled:opacity-50"
                >
                  <option value="" disabled>
                    Select method
                  </option>
                  {paymentMethods.map((m) => (
                    <option key={m.id || m.name} value={m.name}>
                      {m.name}
                    </option>
                  ))}
                </select>
                {selectedPaymentMethod?.receiving_number && (
                  <div className="mt-1 text-xs text-slate-500">
                    Receiving number: <span className="font-mono text-slate-700">{selectedPaymentMethod.receiving_number}</span>
                  </div>
                )}
              </div>
            </div>

            {paymentMethods.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-2">
                {paymentMethods.map((m) => (
                  <button
                    key={m.id || m.name}
                    type="button"
                    onClick={() => {
                      setPaymentMethodName(m.name)
                      setPaymentAmountInput(total.toFixed(2))
                    }}
                    disabled={total <= 0}
                    className="rounded bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                  >
                    Full {m.name}
                  </button>
                ))}
              </div>
            )}

            {needsMobile && (
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Mobile (required)</label>
                  <input
                    type="text"
                    value={paymentMobile}
                    onChange={(e) => setPaymentMobile(e.target.value)}
                    className={`w-full rounded border px-3 py-2 text-slate-800 ${
                      mobileError ? 'border-red-400 bg-red-50/30' : 'border-slate-300'
                    }`}
                    placeholder="e.g. 01xxxxxxxxx"
                  />
                  {mobileError && <div className="mt-1 text-xs text-red-600">{mobileError}</div>}
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Reference (optional)</label>
                  <input
                    type="text"
                    value={paymentReference}
                    onChange={(e) => setPaymentReference(e.target.value)}
                    className="w-full rounded border border-slate-300 px-3 py-2 text-slate-800"
                  />
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="shrink-0 border-t border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="text-sm text-slate-700">
            Subtotal <span className="font-semibold">{currency(subtotal)}</span> · Discount{' '}
            <span className="font-semibold">{currency(discountAbs)}</span> · Total{' '}
            <span className="font-semibold">{currency(total)}</span> · Amount entered{' '}
            <span className="font-semibold">{currency(paymentAmountNum)}</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={goBack}
              className="rounded border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Back
            </button>
            <button
              type="button"
              onClick={submit}
              disabled={!canSubmit || submitLoading}
              className="rounded bg-blue-600 px-6 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
            >
              {submitLoading ? 'Confirming…' : 'Confirm'}
            </button>
          </div>
        </div>
      </div>
    </div>
  )

  const content = (
    <div>
      {responsiveStepIndicator}

      {step === 1 && PatientStep}
      {step === 2 && specialties.length !== 1 && SpecialtyStep}
      {step === 3 && DoctorStep}
      {step === 4 && ServicesStep}
      {step === 5 && PaymentStep}
    </div>
  )

  return (
    <ModalOverlay
      open={open}
      onClose={onClose}
      title="Walk-in"
      maxWidth="4xl"
      ariaLabel="Walk-in appointment"
      dir={direction}
    >
      {content}
    </ModalOverlay>
  )
}

