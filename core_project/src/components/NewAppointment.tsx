import { useEffect, useState, useCallback } from 'react'
import toast, { Toaster } from 'react-hot-toast'

type Specialty = { id: number; name: string }
type Doctor = { id: number; name: string; specialty_id: number }
type Service = { id: number; name: string; price: number; specialty_id: number; doctor_id: number; service_type?: string }
type ServiceMaster = { id: number; name: string; default_price: number; default_doctor_commission_percent: number; is_active: number }
type LineItemRow = { service_id: number; doctor_id: number; quantity: number; unit_price?: number }
type PatientFound = { id: number; mobile: string; full_name: string; gender: string; dob: string; address: string | null; notes: string | null }

type DiscountMode = 'absolute' | 'percent'

interface NewAppointmentDraft {
  patient: PatientFound | null
  searchQuery: string
  selectedSpecialtyId: number | ''
  selectedDoctorId: number | ''
  selectedServiceIds: number[]
  lineItems: LineItemRow[]
  discount: string
  discountMode: DiscountMode
  amountPaid: string
  paymentMethod: string
  paymentMobile: string
  paymentReference: string
  appointmentDate: string
  notes: string
}

let lastNewAppointmentDraft: NewAppointmentDraft | null = null
let lastPatientForNextAppointment: PatientFound | null = null

interface NewAppointmentProps {
  onOpenNewPatient?: () => void
  /** Optional mode: default = full booking (with payment), 'walkin' = appointment only (payment in visit flow). */
  mode?: 'default' | 'walkin'
  /** Optional callback when appointment+invoice are created successfully. */
  onAppointmentCreated?: (payload: { appointmentId: number; invoiceId: number }) => void
  /** Prefill patient by id (e.g. from Reception patient search). */
  prefillPatientId?: number
}

export default function NewAppointment({ onOpenNewPatient, mode = 'default', onAppointmentCreated, prefillPatientId }: NewAppointmentProps) {
  const [searchQuery, setSearchQuery] = useState('')
  const [patient, setPatient] = useState<PatientFound | null>(null)
  const [searching, setSearching] = useState(false)
  const [prefillLoaded, setPrefillLoaded] = useState(false)

  const [specialties, setSpecialties] = useState<Specialty[]>([])
  const [doctors, setDoctors] = useState<Doctor[]>([])
  const [services, setServices] = useState<Service[]>([])
  const [servicesMaster, setServicesMaster] = useState<ServiceMaster[]>([])

  const [selectedSpecialtyId, setSelectedSpecialtyId] = useState<number | ''>('')
  const [selectedDoctorId, setSelectedDoctorId] = useState<number | ''>('')
  const [selectedServiceIds, setSelectedServiceIds] = useState<number[]>([])
  const [lineItems, setLineItems] = useState<LineItemRow[]>([])
  const [showAdvancedBilling, setShowAdvancedBilling] = useState(false)

  const [discount, setDiscount] = useState<string>('')
  const [discountMode, setDiscountMode] = useState<DiscountMode>('absolute')
  const [amountPaid, setAmountPaid] = useState<string>(mode === 'walkin' ? '0' : '0')
  const [paymentMethod, setPaymentMethod] = useState<string>('Cash')
  const [paymentMobile, setPaymentMobile] = useState('')
  const [paymentReference, setPaymentReference] = useState('')
  const [activePaymentMethods, setActivePaymentMethods] = useState<{ id: number; name: string; type: string; receiving_number: string | null }[]>([])

  const [appointmentDate, setAppointmentDate] = useState(() => new Date().toISOString().slice(0, 16))
  const [notes, setNotes] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const [followUpEligible, setFollowUpEligible] = useState<boolean | null>(null)

  const loadSpecialties = useCallback(async () => {
    try {
      const list = await window.api.getSpecialties()
      setSpecialties(Array.isArray(list) ? list : [])
    } catch {
      toast.error('Failed to load specialties')
    }
  }, [])

  useEffect(() => {
    loadSpecialties()
  }, [loadSpecialties])

  const loadActivePaymentMethods = useCallback(async () => {
    try {
      const list = await window.api.getActivePaymentMethods()
      const arr = Array.isArray(list) ? list : []
      setActivePaymentMethods(arr)
      if (arr.length > 0 && !arr.some((m) => m.name === paymentMethod)) setPaymentMethod(arr[0].name)
    } catch {
      setActivePaymentMethods([])
    }
  }, [])
  useEffect(() => {
    loadActivePaymentMethods()
  }, [loadActivePaymentMethods])

  // Restore cached draft if user navigates away and returns
  useEffect(() => {
    if (lastNewAppointmentDraft) {
      setPatient(lastNewAppointmentDraft.patient)
      setSearchQuery(lastNewAppointmentDraft.searchQuery)
      setSelectedSpecialtyId(lastNewAppointmentDraft.selectedSpecialtyId)
      setSelectedDoctorId(lastNewAppointmentDraft.selectedDoctorId)
      setSelectedServiceIds(lastNewAppointmentDraft.selectedServiceIds)
      setLineItems(lastNewAppointmentDraft.lineItems)
      setDiscount(lastNewAppointmentDraft.discount)
      setDiscountMode(lastNewAppointmentDraft.discountMode)
      setAmountPaid(lastNewAppointmentDraft.amountPaid)
      setPaymentMethod(lastNewAppointmentDraft.paymentMethod)
      setPaymentMobile(lastNewAppointmentDraft.paymentMobile)
      setPaymentReference(lastNewAppointmentDraft.paymentReference)
      setAppointmentDate(lastNewAppointmentDraft.appointmentDate)
      setNotes(lastNewAppointmentDraft.notes)
      return
    }
    // Autofill last patient if available and no draft restored
    if (!patient && lastPatientForNextAppointment) {
      setPatient(lastPatientForNextAppointment)
      setSearchQuery(lastPatientForNextAppointment.mobile || lastPatientForNextAppointment.full_name)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Persist draft in memory (not localStorage)
  useEffect(() => {
    lastNewAppointmentDraft = {
      patient,
      searchQuery,
      selectedSpecialtyId,
      selectedDoctorId,
      selectedServiceIds,
      lineItems,
      discount,
      discountMode,
      amountPaid,
      paymentMethod,
      paymentMobile,
      paymentReference,
      appointmentDate,
      notes,
    }
  }, [
    patient,
    searchQuery,
    selectedSpecialtyId,
    selectedDoctorId,
    selectedServiceIds,
    lineItems,
    discount,
    discountMode,
    amountPaid,
    paymentMethod,
    paymentMobile,
    paymentReference,
    appointmentDate,
    notes,
  ])

  useEffect(() => {
    if (prefillPatientId == null || prefillLoaded) return
    let cancelled = false
    window.api.getPatients().then((list: unknown) => {
      if (cancelled) return
      const arr = Array.isArray(list) ? list : []
      const found = (arr as PatientFound[]).find((p) => p.id === prefillPatientId)
      if (found) setPatient(found)
      setPrefillLoaded(true)
    }).catch(() => setPrefillLoaded(true))
    return () => { cancelled = true }
  }, [prefillPatientId, prefillLoaded])

  const loadServicesMaster = useCallback(async () => {
    try {
      const list = await window.api.getServicesMaster()
      setServicesMaster(Array.isArray(list) ? list : [])
    } catch {
      setServicesMaster([])
    }
  }, [])
  useEffect(() => {
    loadServicesMaster()
  }, [loadServicesMaster])

  useEffect(() => {
    if (!selectedSpecialtyId) {
      setDoctors([])
      setSelectedDoctorId('')
      setServices([])
      setSelectedServiceIds([])
      return
    }
    let cancelled = false
    window.api.getDoctorsBySpecialty(Number(selectedSpecialtyId)).then((list) => {
      if (!cancelled) {
        setDoctors(Array.isArray(list) ? list : [])
        setSelectedDoctorId('')
        setServices([])
        setSelectedServiceIds([])
      }
    }).catch(() => {
      if (!cancelled) toast.error('Failed to load doctors')
    })
    return () => { cancelled = true }
  }, [selectedSpecialtyId])

  useEffect(() => {
    if (!selectedDoctorId) {
      setServices([])
      setSelectedServiceIds([])
      return
    }
    let cancelled = false
    window.api.getServicesByDoctor(Number(selectedDoctorId)).then((list) => {
      if (!cancelled) {
        setServices(Array.isArray(list) ? list : [])
        setSelectedServiceIds([])
      }
    }).catch(() => {
      if (!cancelled) toast.error('Failed to load services')
    })
    return () => { cancelled = true }
  }, [selectedDoctorId])

  // Follow-up consultation visibility based on previous completed visit within window
  useEffect(() => {
    if (!patient || !selectedDoctorId) {
      setFollowUpEligible(false)
      return
    }
    let cancelled = false
    window.api
      .checkFollowUpEligibility(patient.id, Number(selectedDoctorId), 'followup_consult')
      .then((eligibility) => {
        if (!cancelled) setFollowUpEligible(!!eligibility?.eligible)
      })
      .catch(() => {
        if (!cancelled) setFollowUpEligible(null)
      })
    return () => {
      cancelled = true
    }
  }, [patient, selectedDoctorId])

  const handleSearch = useCallback(async () => {
    const q = searchQuery.trim()
    if (!q) {
      toast.error('Enter mobile or name to search')
      return
    }
    setSearching(true)
    try {
      const list = await window.api.findPatientByMobileOrName(q)
      if (!Array.isArray(list) || list.length === 0) {
        setPatient(null)
        toast((t) => (
          <span>
            Patient not found —{' '}
            {onOpenNewPatient && (
              <button
                type="button"
                className="ml-1 underline font-medium text-blue-600"
                onClick={() => {
                  toast.dismiss(t.id)
                  onOpenNewPatient()
                }}
              >
                Create new patient
              </button>
            )}
          </span>
        ), { duration: 8000 })
      } else {
        const found = list[0] as PatientFound
        setPatient(found)
        lastPatientForNextAppointment = found
        toast.success('Patient found')
      }
    } catch {
      toast.error('Search failed')
    } finally {
      setSearching(false)
    }
  }, [searchQuery, onOpenNewPatient])

  const toggleService = (id: number) => {
    setSelectedServiceIds((prev) =>
      prev.includes(id) ? prev.filter((s) => s !== id) : [...prev, id]
    )
  }

  const totalFromLineItems = lineItems.reduce((sum, row) => {
    const m = servicesMaster.find((x) => x.id === row.service_id)
    const price = row.unit_price ?? m?.default_price ?? 0
    return sum + price * (row.quantity || 1)
  }, 0)
  const totalFromServices = selectedServiceIds.reduce((sum, id) => {
    const s = services.find((x) => x.id === id)
    return sum + (s?.price ?? 0)
  }, 0)
  const subtotal = lineItems.length > 0 ? totalFromLineItems : totalFromServices
  const rawDiscount = Number.parseFloat(discount) || 0
  let discountNum =
    discountMode === 'absolute'
      ? rawDiscount
      : subtotal > 0
        ? (subtotal * rawDiscount) / 100
        : 0
  if (discountNum > subtotal) {
    discountNum = subtotal
  }
  const finalTotal = Math.max(0, subtotal - discountNum)
  const commissionPreview = lineItems.reduce((sum, row) => {
    const m = servicesMaster.find((x) => x.id === row.service_id)
    const pct = m?.default_doctor_commission_percent ?? 0
    const price = row.unit_price ?? m?.default_price ?? 0
    const lineTotal = price * (row.quantity || 1)
    return sum + (lineTotal * pct) / 100
  }, 0)

  const paidNum = Math.max(0, Number.parseFloat(amountPaid) || 0)
  const selectedPaymentMethod = activePaymentMethods.find((m) => m.name === paymentMethod)
  const needsMobile = (selectedPaymentMethod?.type === 'instapay' || selectedPaymentMethod?.type === 'wallet' || (!activePaymentMethods.length && (paymentMethod === 'InstaPay' || paymentMethod === 'Smart Wallet'))) && paidNum > 0
  const hasAtLeastOneLineItem = selectedServiceIds.length >= 1 || lineItems.length >= 1
  const canSubmit =
    patient != null &&
    selectedSpecialtyId !== '' &&
    selectedDoctorId !== '' &&
    hasAtLeastOneLineItem &&
    (!needsMobile || paymentMobile.trim() !== '')

  const handleSubmit = async () => {
    if (!patient) {
      toast.error('Select a patient first')
      return
    }
    if (!selectedSpecialtyId || !selectedDoctorId) {
      toast.error('Select specialty and doctor')
      return
    }
    if (!hasAtLeastOneLineItem) {
      toast.error('Add at least one service or billing line item')
      return
    }
    if (needsMobile && !paymentMobile.trim()) {
      toast.error('Mobile number is required for InstaPay and Smart Wallet when amount > 0')
      return
    }

    // Follow-up enforcement: block if any selected service is follow-up and patient ineligible
    const hasFollowUpService = selectedServiceIds.some((id) => {
      const s = services.find((x) => x.id === id)
      return s?.service_type === 'followup_consult'
    })
    if (hasFollowUpService && selectedDoctorId) {
      const eligibility = await window.api.checkFollowUpEligibility(patient.id, Number(selectedDoctorId), 'followup_consult')
      if (!eligibility.eligible) {
        toast.error(eligibility.reason ?? 'Follow-up booking not allowed. ' + (eligibility.reason || 'Check follow-up window rule.'))
        return
      }
    }

    setSubmitting(true)
    try {
      const dateStr = appointmentDate.slice(0, 16).replace('T', ' ')
      const useLineItems = lineItems.length > 0
      const result = await window.api.createAppointmentWithInvoiceAndPayment({
        patient_id: patient.id,
        specialty_id: Number(selectedSpecialtyId),
        doctor_id: Number(selectedDoctorId),
        service_ids: useLineItems ? [] : selectedServiceIds,
        appointment_date: dateStr,
        discount: discountNum || undefined,
        notes: notes.trim() || undefined,
        payment_amount: paidNum || undefined,
        payment_method: paymentMethod as 'Cash' | 'InstaPay' | 'Smart Wallet' | 'Card',
        payment_mobile: paidNum > 0 && (selectedPaymentMethod?.type === 'instapay' || selectedPaymentMethod?.type === 'wallet' || (!activePaymentMethods.length && (paymentMethod === 'InstaPay' || paymentMethod === 'Smart Wallet'))) ? paymentMobile.trim() : undefined,
        payment_reference: paidNum > 0 ? (paymentReference.trim() || undefined) : undefined,
        ...(useLineItems ? { line_items: lineItems.map((r) => ({ service_id: r.service_id, doctor_id: r.doctor_id, quantity: r.quantity, unit_price: r.unit_price })) } : {}),
      })

      if ('error' in result) {
        toast.error(result.error ?? 'Failed to create appointment')
        return
      }
      toast.success(paidNum > 0 ? 'Appointment and payment recorded' : 'Appointment created')
      if (patient) {
        lastPatientForNextAppointment = patient
      }
      if (!('error' in result) && onAppointmentCreated && 'appointmentId' in result && 'invoiceId' in result) {
        onAppointmentCreated({ appointmentId: (result as { appointmentId: number; invoiceId: number }).appointmentId, invoiceId: (result as { appointmentId: number; invoiceId: number }).invoiceId })
      }
      setPatient(null)
      setSearchQuery('')
      setSelectedSpecialtyId('')
      setSelectedDoctorId('')
      setSelectedServiceIds([])
      setLineItems([])
      setDiscount('')
      setAmountPaid('0')
      setPaymentMobile('')
      setPaymentReference('')
      setNotes('')
      // reset draft after successful submit
      lastNewAppointmentDraft = null
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to create appointment')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="flex flex-1 flex-col overflow-auto bg-slate-50 p-6">
      <Toaster position="top-center" />

      {/* Patient search */}
      <section className="mb-6 rounded-lg border border-slate-200 bg-white p-4">
        <h2 className="text-sm font-semibold text-slate-700 mb-2">Patient</h2>
        <div className="flex gap-2">
          <input
            type="text"
            placeholder="Mobile or name"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && handleSearch()}
            className="flex-1 rounded border border-slate-300 px-3 py-2 text-slate-800"
          />
          <button
            type="button"
            onClick={handleSearch}
            disabled={searching}
            className="rounded bg-blue-600 px-4 py-2 text-white disabled:opacity-50"
          >
            {searching ? 'Searching…' : 'Search'}
          </button>
          {patient && (
            <button
              type="button"
              onClick={() => setPatient(null)}
              className="rounded border border-slate-300 px-3 py-2 text-slate-700 hover:bg-slate-50"
            >
              Clear
            </button>
          )}
        </div>
        {patient && (
          <div className="mt-2 text-sm text-slate-600">
            <span className="font-medium">{patient.full_name}</span> · {patient.mobile}
            {patient.dob && ` · DOB ${patient.dob}`}
            {patient.address && ` · ${patient.address}`}
            <span className="ml-2 text-slate-400">(read-only)</span>
          </div>
        )}
      </section>

      {/* Specialty → Doctor → Services */}
      <section className="mb-6 rounded-lg border border-slate-200 bg-white p-4">
        <h2 className="text-sm font-semibold text-slate-700 mb-2">Appointment</h2>
        <div className="grid gap-4">
          <div>
            <label className="block text-xs text-slate-500 mb-1">Specialty</label>
            <select
              value={selectedSpecialtyId === '' ? '' : selectedSpecialtyId}
              onChange={(e) => setSelectedSpecialtyId(e.target.value === '' ? '' : Number(e.target.value))}
              className="w-full rounded border border-slate-300 px-3 py-2 text-slate-800"
            >
              <option value="">Select specialty</option>
              {specialties.map((s) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs text-slate-500 mb-1">Doctor</label>
            <select
              value={selectedDoctorId === '' ? '' : selectedDoctorId}
              onChange={(e) => setSelectedDoctorId(e.target.value === '' ? '' : Number(e.target.value))}
              disabled={!selectedSpecialtyId}
              className="w-full rounded border border-slate-300 px-3 py-2 text-slate-800 disabled:opacity-50"
            >
              <option value="">Select doctor</option>
              {doctors.map((d) => (
                <option key={d.id} value={d.id}>{d.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs text-slate-500 mb-1">Services (select one or more)</label>
            <div className="flex flex-col gap-1">
              {services
                .filter((s) => {
                  if (s.service_type === 'followup_consult') {
                    return followUpEligible === true
                  }
                  return true
                })
                .map((s) => (
                  <label key={s.id} className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={selectedServiceIds.includes(s.id)}
                      onChange={() => toggleService(s.id)}
                    />
                    <span className="text-slate-800">{s.name}</span>
                    <span className="text-slate-500 text-sm">— {s.price} EGP</span>
                  </label>
                ))}
              {services.length === 0 && selectedDoctorId && <span className="text-slate-500 text-sm">No services for this doctor</span>}
            </div>
          </div>

          {/* Services Section: billing line items from catalog (optional) */}
          <div>
            <button
              type="button"
              onClick={() => setShowAdvancedBilling((prev) => !prev)}
              className="mb-2 text-xs font-medium text-blue-700 hover:underline"
            >
              Advanced billing {showAdvancedBilling ? '▴' : '▾'}
            </button>
            {showAdvancedBilling && (
              <>
                <h3 className="text-xs font-semibold text-slate-600 mb-2">Services Section (billing line items)</h3>
                <p className="text-xs text-slate-500 mb-2">Add lines from the service catalog. When used, these define the invoice total instead of the checkboxes above.</p>
                {lineItems.map((row, idx) => (
                  <div key={idx} className="flex flex-wrap items-end gap-2 mb-2 p-2 rounded border border-slate-200 bg-slate-50">
                    <div className="min-w-[140px]">
                      <label className="block text-xs text-slate-500 mb-0.5">Service</label>
                      <select
                        value={row.service_id}
                        onChange={(e) => {
                          const id = Number(e.target.value)
                          const m = servicesMaster.find((x) => x.id === id)
                          setLineItems((prev) => prev.map((r, i) => (i === idx ? { ...r, service_id: id, unit_price: m?.default_price } : r)))
                        }}
                        className="w-full rounded border border-slate-300 px-2 py-1.5 text-slate-800 text-sm"
                      >
                        {servicesMaster.map((s) => (
                          <option key={s.id} value={s.id}>{s.name} — {s.default_price} EGP</option>
                        ))}
                      </select>
                    </div>
                    <div className="min-w-[120px]">
                      <label className="block text-xs text-slate-500 mb-0.5">Doctor</label>
                      <select
                        value={row.doctor_id}
                        onChange={(e) => setLineItems((prev) => prev.map((r, i) => (i === idx ? { ...r, doctor_id: Number(e.target.value) } : r)))}
                        className="w-full rounded border border-slate-300 px-2 py-1.5 text-slate-800 text-sm"
                      >
                        {doctors.map((d) => (
                          <option key={d.id} value={d.id}>{d.name}</option>
                        ))}
                      </select>
                    </div>
                    <div className="w-16">
                      <label className="block text-xs text-slate-500 mb-0.5">Qty</label>
                      <input
                        type="number"
                        min={1}
                        value={row.quantity}
                        onChange={(e) => setLineItems((prev) => prev.map((r, i) => (i === idx ? { ...r, quantity: Math.max(1, Number(e.target.value) || 1) } : r)))}
                        className="w-full rounded border border-slate-300 px-2 py-1.5 text-slate-800 text-sm"
                      />
                    </div>
                    <div className="w-20">
                      <label className="block text-xs text-slate-500 mb-0.5">Price</label>
                      <input
                        type="number"
                        min={0}
                        step={0.01}
                        value={row.unit_price ?? servicesMaster.find((m) => m.id === row.service_id)?.default_price ?? ''}
                        onChange={(e) => setLineItems((prev) => prev.map((r, i) => (i === idx ? { ...r, unit_price: Number(e.target.value) || undefined } : r)))}
                        className="w-full rounded border border-slate-300 px-2 py-1.5 text-slate-800 text-sm"
                      />
                    </div>
                    <div className="text-sm text-slate-600 self-center">
                      = {( ((row.unit_price ?? servicesMaster.find((m) => m.id === row.service_id)?.default_price) ?? 0) * (row.quantity || 1) ).toFixed(2)} EGP
                    </div>
                    <button
                      type="button"
                      onClick={() => setLineItems((prev) => prev.filter((_, i) => i !== idx))}
                      className="rounded border border-red-300 bg-red-50 px-2 py-1.5 text-red-700 text-sm hover:bg-red-100"
                    >
                      Remove
                    </button>
                  </div>
                ))}
                <button
                  type="button"
                  onClick={() => {
                    const firstMaster = servicesMaster[0]
                    const firstDoctor = doctors[0]
                    if (firstMaster && firstDoctor) {
                      setLineItems((prev) => [...prev, { service_id: firstMaster.id, doctor_id: firstDoctor.id, quantity: 1, unit_price: firstMaster.default_price }])
                    } else {
                      toast.error('Select specialty and doctor first, and ensure service catalog has entries')
                    }
                  }}
                  disabled={!selectedSpecialtyId || doctors.length === 0 || servicesMaster.length === 0}
                  className="rounded border border-slate-300 bg-white px-3 py-1.5 text-slate-700 text-sm hover:bg-slate-50 disabled:opacity-50"
                >
                  Add service line
                </button>
                {lineItems.length > 0 && (
                  <div className="mt-2 text-xs text-slate-600">
                    Commission preview: {commissionPreview.toFixed(2)} EGP
                  </div>
                )}
              </>
            )}
          </div>

          <div>
            <label className="block text-xs text-slate-500 mb-1">Discount</label>
            <div className="flex gap-2">
              <input
                type="number"
                min={0}
                step={0.01}
                value={discount}
                onChange={(e) => setDiscount(e.target.value)}
                placeholder="0"
                className="w-full rounded border border-slate-300 px-3 py-2 text-slate-800"
              />
              <div className="flex items-center gap-1 rounded border border-slate-300 bg-slate-50 px-1 py-1 text-xs">
                <button
                  type="button"
                  onClick={() => setDiscountMode('absolute')}
                  className={`rounded px-2 py-0.5 ${
                    discountMode === 'absolute' ? 'bg-blue-600 text-white' : 'text-slate-700'
                  }`}
                >
                  EGP
                </button>
                <button
                  type="button"
                  onClick={() => setDiscountMode('percent')}
                  className={`rounded px-2 py-0.5 ${
                    discountMode === 'percent' ? 'bg-blue-600 text-white' : 'text-slate-700'
                  }`}
                >
                  %
                </button>
              </div>
            </div>
            <p className="mt-1 text-xs text-slate-500">
              Applied discount: <span className="font-semibold">{discountNum.toFixed(2)} EGP</span>{' '}
              (Subtotal {subtotal.toFixed(2)} EGP)
            </p>
          </div>
          <div className="font-medium text-slate-800">
            Subtotal: {subtotal.toFixed(2)} EGP · Discount: {discountNum.toFixed(2)} EGP ·{' '}
            <strong>Total: {finalTotal.toFixed(2)} EGP</strong>
          </div>
          <div>
            <label className="block text-xs text-slate-500 mb-1">Notes (optional)</label>
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={2}
              className="w-full rounded border border-slate-300 px-3 py-2 text-slate-800"
            />
          </div>
        </div>
      </section>

      {/* Payment */}
      <section className="mb-6 rounded-lg border border-slate-200 bg-white p-4">
        <h2 className="text-sm font-semibold text-slate-700 mb-2">Payment</h2>
        <div className="grid gap-4">
          <div>
            <label className="block text-xs text-slate-500 mb-1">Amount paid (EGP)</label>
            <input
              type="number"
              min={0}
              step={0.01}
              value={amountPaid}
              onChange={(e) => setAmountPaid(e.target.value)}
              placeholder="0"
              className="w-full rounded border border-slate-300 px-3 py-2 text-slate-800"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-500 mb-1">Payment method</label>
            <select
              value={paymentMethod}
              onChange={(e) => setPaymentMethod(e.target.value)}
              className="w-full rounded border border-slate-300 px-3 py-2 text-slate-800"
            >
              {(activePaymentMethods.length > 0 ? activePaymentMethods : [{ id: 0, name: 'Cash', type: 'cash', receiving_number: null }, { id: 0, name: 'Card', type: 'card', receiving_number: null }, { id: 0, name: 'InstaPay', type: 'instapay', receiving_number: null }, { id: 0, name: 'Wallet', type: 'wallet', receiving_number: null }]).map((m) => (
                <option key={m.id || m.name} value={m.name}>{m.name}</option>
              ))}
            </select>
            {activePaymentMethods.find((m) => m.name === paymentMethod)?.receiving_number && (
              <p className="mt-1 text-xs text-slate-500">Receiving number: <span className="font-mono text-slate-700">{activePaymentMethods.find((m) => m.name === paymentMethod)?.receiving_number}</span></p>
            )}
          </div>
          {(activePaymentMethods.find((m) => m.name === paymentMethod)?.type === 'instapay' || activePaymentMethods.find((m) => m.name === paymentMethod)?.type === 'wallet' || (!activePaymentMethods.length && (paymentMethod === 'InstaPay' || paymentMethod === 'Smart Wallet'))) && (
            <>
              <div>
                <label className="block text-xs text-slate-500 mb-1">Mobile number (required when amount &gt; 0)</label>
                <input
                  type="text"
                  value={paymentMobile}
                  onChange={(e) => setPaymentMobile(e.target.value)}
                  placeholder="e.g. 01xxxxxxxxx"
                  className="w-full rounded border border-slate-300 px-3 py-2 text-slate-800"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">Reference (optional)</label>
                <input
                  type="text"
                  value={paymentReference}
                  onChange={(e) => setPaymentReference(e.target.value)}
                  className="w-full rounded border border-slate-300 px-3 py-2 text-slate-800"
                />
              </div>
            </>
          )}
          <div className="flex flex-wrap gap-2 text-xs">
            <span className="text-slate-500 mr-2">Quick fill:</span>
            <button
              type="button"
              onClick={() => {
                if (finalTotal <= 0) {
                  toast.error('No total to pay')
                  return
                }
                setPaymentMethod('Cash')
                setAmountPaid(finalTotal.toFixed(2))
              }}
              className="rounded bg-emerald-600 px-3 py-1.5 font-medium text-white hover:bg-emerald-700"
            >
              Full Cash
            </button>
            <button
              type="button"
              onClick={() => {
                if (finalTotal <= 0) {
                  toast.error('No total to pay')
                  return
                }
                setPaymentMethod('Card')
                setAmountPaid(finalTotal.toFixed(2))
              }}
              className="rounded bg-indigo-600 px-3 py-1.5 font-medium text-white hover:bg-indigo-700"
            >
              Full Card
            </button>
            <button
              type="button"
              onClick={() => {
                if (finalTotal <= 0) {
                  toast.error('No total to pay')
                  return
                }
                setPaymentMethod('Smart Wallet')
                setAmountPaid(finalTotal.toFixed(2))
              }}
              className="rounded bg-violet-600 px-3 py-1.5 font-medium text-white hover:bg-violet-700"
            >
              Full Wallet
            </button>
            <button
              type="button"
              onClick={() => {
                if (finalTotal <= 0) {
                  toast.error('No total to pay')
                  return
                }
                setPaymentMethod('InstaPay')
                setAmountPaid(finalTotal.toFixed(2))
              }}
              className="rounded bg-sky-600 px-3 py-1.5 font-medium text-white hover:bg-sky-700"
            >
              Full InstaPay
            </button>
          </div>
        </div>
      </section>

      <div className="flex justify-end">
        <button
          type="button"
          onClick={handleSubmit}
          disabled={!canSubmit || submitting}
          className="rounded !bg-blue-600 px-6 py-2 font-medium !text-white disabled:opacity-50"
        >
          {submitting ? 'Creating…' : 'Confirm appointment'}
        </button>
      </div>
    </div>
  )
}
