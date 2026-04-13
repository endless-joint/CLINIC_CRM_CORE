import { useCallback, useEffect, useState } from 'react'
import toast from 'react-hot-toast'

const labels = {
  title: { ar: 'إعداد أول تشغيل', en: 'First-run setup' },
  subtitle: { ar: 'خطوات اختيارية — يمكنك التخطّي في أي وقت', en: 'Optional steps — you can skip anytime' },
  skipAll: { ar: 'تخطّي الإعداد بالكامل', en: 'Skip entire setup' },
  skipStep: { ar: 'تخطّي هذه الخطوة', en: 'Skip this step' },
  nextSave: { ar: 'حفظ والمتابعة', en: 'Save & continue' },
  finish: { ar: 'إنهاء', en: 'Finish' },
  stepOf: { ar: 'الخطوة', en: 'Step' },
  of: { ar: 'من', en: 'of' },
  step1Title: { ar: 'اسم العيادة وترويسة الإيصال', en: 'Clinic name & receipt header' },
  clinicName: { ar: 'اسم العيادة', en: 'Clinic name' },
  receiptHeader: { ar: 'سطر الترويسة على الإيصال (اختياري)', en: 'Receipt header line (optional)' },
  step2Title: { ar: 'أول تخصص', en: 'First specialty' },
  specialtyName: { ar: 'اسم التخصص', en: 'Specialty name' },
  step3Title: { ar: 'أول طبيب', en: 'First doctor' },
  doctorName: { ar: 'اسم الطبيب', en: 'Doctor name' },
  pickSpecialty: { ar: 'التخصص', en: 'Specialty' },
  step4Title: { ar: 'أول خدمة', en: 'First service' },
  serviceName: { ar: 'اسم الخدمة', en: 'Service name' },
  price: { ar: 'السعر (ج.م)', en: 'Price (EGP)' },
  pickDoctor: { ar: 'الطبيب', en: 'Doctor' },
  loadSpecsFailed: { ar: 'تعذّر تحميل التخصصات', en: 'Failed to load specialties' },
  loadDoctorsFailed: { ar: 'تعذّر تحميل الأطباء', en: 'Failed to load doctors' },
  needSpecialty: { ar: 'اختر تخصصاً أو أضف واحداً في الخطوة السابقة', en: 'Pick a specialty or add one in the previous step' },
  needDoctor: { ar: 'اختر طبيباً أو أضف واحداً في الخطوة السابقة', en: 'Pick a doctor or add one in the previous step' },
  invalidPrice: { ar: 'أدخل سعراً صالحاً', en: 'Enter a valid price' },
}

function BilingualLabel({ id }: { id: keyof typeof labels }) {
  const m = labels[id]
  return (
    <>
      <span dir="rtl" className="block font-medium text-slate-900">
        {m.ar}
      </span>
      <span dir="ltr" className="block text-xs font-normal text-slate-500">
        {m.en}
      </span>
    </>
  )
}

interface FirstRunSetupWizardModalProps {
  open: boolean
  onFinished: () => void
}

export default function FirstRunSetupWizardModal({ open, onFinished }: FirstRunSetupWizardModalProps) {
  const [step, setStep] = useState(0)
  const [clinicName, setClinicName] = useState('')
  const [receiptHeader, setReceiptHeader] = useState('')
  const [specialtyName, setSpecialtyName] = useState('')
  const [createdSpecialtyId, setCreatedSpecialtyId] = useState<number | null>(null)
  const [doctorName, setDoctorName] = useState('')
  const [createdDoctorId, setCreatedDoctorId] = useState<number | null>(null)
  const [serviceName, setServiceName] = useState('')
  const [servicePrice, setServicePrice] = useState('')

  const [specialtyOptions, setSpecialtyOptions] = useState<{ id: number; name: string }[]>([])
  const [selectedSpecialtyId, setSelectedSpecialtyId] = useState<number | ''>('')
  const [doctorOptions, setDoctorOptions] = useState<{ id: number; name: string }[]>([])
  const [selectedDoctorId, setSelectedDoctorId] = useState<number | ''>('')

  const markCompleted = useCallback(async () => {
    const res = await window.api.updateSystemConfiguration({ first_run_setup_completed: 1 })
    if (res && 'error' in res) {
      toast.error(res.error)
      return
    }
    onFinished()
  }, [onFinished])

  const loadSpecialties = useCallback(async () => {
    try {
      const list = await window.api.getSpecialties()
      setSpecialtyOptions(Array.isArray(list) ? list : [])
    } catch {
      toast.error(labels.loadSpecsFailed.ar + ' / ' + labels.loadSpecsFailed.en)
      setSpecialtyOptions([])
    }
  }, [])

  const loadDoctors = useCallback(async (specialtyId: number) => {
    try {
      const list = await window.api.getDoctorsBySpecialty(specialtyId)
      setDoctorOptions(Array.isArray(list) ? list : [])
    } catch {
      toast.error(labels.loadDoctorsFailed.ar + ' / ' + labels.loadDoctorsFailed.en)
      setDoctorOptions([])
    }
  }, [])

  useEffect(() => {
    if (!open) return
    setStep(0)
    setSpecialtyName('')
    setCreatedSpecialtyId(null)
    setDoctorName('')
    setCreatedDoctorId(null)
    setServiceName('')
    setServicePrice('')
    setSelectedSpecialtyId('')
    setSelectedDoctorId('')
    void window.api.getSystemConfiguration().then((c) => {
      if (c && c !== null && typeof c === 'object' && !('error' in c)) {
        setClinicName((c as { clinic_name?: string | null }).clinic_name ?? '')
        setReceiptHeader((c as { receipt_header_text?: string | null }).receipt_header_text ?? '')
      }
    })
    void loadSpecialties()
  }, [open, loadSpecialties])

  useEffect(() => {
    if (!open || step !== 2) return
    const sid = createdSpecialtyId ?? (typeof selectedSpecialtyId === 'number' ? selectedSpecialtyId : null)
    if (sid) void loadDoctors(sid)
    else setDoctorOptions([])
  }, [open, step, createdSpecialtyId, selectedSpecialtyId, loadDoctors])

  useEffect(() => {
    if (!open || step !== 2) return
    if (createdSpecialtyId) setSelectedSpecialtyId(createdSpecialtyId)
  }, [open, step, createdSpecialtyId])

  useEffect(() => {
    if (!open || step !== 3) return
    if (createdDoctorId) setSelectedDoctorId(createdDoctorId)
  }, [open, step, createdDoctorId])

  useEffect(() => {
    if (!open || step !== 3) return
    if (createdDoctorId) return
    const sid = createdSpecialtyId ?? (typeof selectedSpecialtyId === 'number' ? selectedSpecialtyId : null)
    if (sid) void loadDoctors(sid)
    else setDoctorOptions([])
  }, [open, step, createdDoctorId, createdSpecialtyId, selectedSpecialtyId, loadDoctors])

  const resolveSpecialtyId = (): number | null =>
    createdSpecialtyId ?? (typeof selectedSpecialtyId === 'number' ? selectedSpecialtyId : null)

  const resolveDoctorId = (): number | null =>
    createdDoctorId ?? (typeof selectedDoctorId === 'number' ? selectedDoctorId : null)

  const handleSkipAll = () => void markCompleted()

  const handleSkipStep = () => {
    if (step >= 3) void markCompleted()
    else {
      setStep((s) => s + 1)
      void loadSpecialties()
    }
  }

  const handleStep0Save = async () => {
    const res = await window.api.updateSystemConfiguration({
      clinic_name: clinicName.trim(),
      receipt_header_text: receiptHeader.trim(),
    })
    if (res && 'error' in res) {
      toast.error(res.error)
      return
    }
    setStep(1)
    void loadSpecialties()
  }

  const handleStep1Save = async () => {
    const name = specialtyName.trim()
    if (!name) {
      setStep(2)
      void loadSpecialties()
      return
    }
    const res = await window.api.createSpecialty(name)
    if (res && 'error' in res) {
      toast.error((res as { error: string }).error)
      return
    }
    const id = (res as { success: true; id: number }).id
    setCreatedSpecialtyId(id)
    setSelectedSpecialtyId(id)
    setStep(2)
    void loadSpecialties()
  }

  const handleStep2Save = async () => {
    const sid = resolveSpecialtyId()
    if (!sid) {
      toast.error(labels.needSpecialty.ar + ' / ' + labels.needSpecialty.en)
      return
    }
    const name = doctorName.trim()
    if (!name) {
      setStep(3)
      return
    }
    const res = await window.api.createDoctor(name, sid)
    if (res && 'error' in res) {
      toast.error((res as { error: string }).error)
      return
    }
    const id = (res as { success: true; id: number }).id
    setCreatedDoctorId(id)
    setSelectedDoctorId(id)
    setStep(3)
  }

  const handleStep3Save = async () => {
    const sid = resolveSpecialtyId()
    const did = resolveDoctorId()
    if (!sid) {
      toast.error(labels.needSpecialty.ar + ' / ' + labels.needSpecialty.en)
      return
    }
    if (!did) {
      toast.error(labels.needDoctor.ar + ' / ' + labels.needDoctor.en)
      return
    }
    const name = serviceName.trim()
    const price = Number(servicePrice)
    if (!name || !Number.isFinite(price) || price < 0) {
      toast.error(labels.invalidPrice.ar + ' / ' + labels.invalidPrice.en)
      return
    }
    const res = await window.api.createService(name, price, sid, did)
    if (res && 'error' in res) {
      toast.error((res as { error: string }).error)
      return
    }
    void markCompleted()
  }

  if (!open) return null

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/70 p-4" dir="rtl">
      <div
        className="w-full max-w-lg rounded-xl border border-slate-200 bg-white shadow-2xl"
        role="dialog"
        aria-modal="true"
        aria-labelledby="first-run-wizard-title"
      >
        <div className="border-b border-slate-200 px-5 py-4">
          <h2 id="first-run-wizard-title" className="text-lg font-bold text-slate-900">
            {labels.title.ar}
            <span className="mx-2 text-slate-300">|</span>
            <span dir="ltr" className="text-base font-semibold text-slate-600">
              {labels.title.en}
            </span>
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            {labels.subtitle.ar} — <span dir="ltr">{labels.subtitle.en}</span>
          </p>
          <p className="mt-2 text-xs text-slate-500">
            {labels.stepOf.ar} {step + 1} {labels.of.ar} 4 —{' '}
            <span dir="ltr">
              {labels.stepOf.en} {step + 1} {labels.of.en} 4
            </span>
          </p>
          <button
            type="button"
            onClick={() => void handleSkipAll()}
            className="mt-3 text-sm font-medium text-amber-700 underline hover:text-amber-900"
          >
            {labels.skipAll.ar} / <span dir="ltr">{labels.skipAll.en}</span>
          </button>
        </div>

        <div className="max-h-[min(60vh,420px)] overflow-y-auto px-5 py-4 space-y-4">
          {step === 0 && (
            <>
              <div className="font-semibold text-slate-800">
                {labels.step1Title.ar} / <span dir="ltr">{labels.step1Title.en}</span>
              </div>
              <div>
                <label className="mb-1 block">
                  <BilingualLabel id="clinicName" />
                </label>
                <input
                  type="text"
                  value={clinicName}
                  onChange={(e) => setClinicName(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900"
                  placeholder="مثال: عيادة النور"
                />
              </div>
              <div>
                <label className="mb-1 block">
                  <BilingualLabel id="receiptHeader" />
                </label>
                <input
                  type="text"
                  value={receiptHeader}
                  onChange={(e) => setReceiptHeader(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900"
                  placeholder="مثال: طب أسرة — Family medicine"
                />
              </div>
            </>
          )}

          {step === 1 && (
            <>
              <div className="font-semibold text-slate-800">
                {labels.step2Title.ar} / <span dir="ltr">{labels.step2Title.en}</span>
              </div>
              <div>
                <label className="mb-1 block">
                  <BilingualLabel id="specialtyName" />
                </label>
                <input
                  type="text"
                  value={specialtyName}
                  onChange={(e) => setSpecialtyName(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                  placeholder="مثال: باطنة"
                />
              </div>
            </>
          )}

          {step === 2 && (
            <>
              <div className="font-semibold text-slate-800">
                {labels.step3Title.ar} / <span dir="ltr">{labels.step3Title.en}</span>
              </div>
              {!createdSpecialtyId && (
                <div>
                  <label className="mb-1 block">
                    <BilingualLabel id="pickSpecialty" />
                  </label>
                  <select
                    value={selectedSpecialtyId === '' ? '' : String(selectedSpecialtyId)}
                    onChange={(e) => setSelectedSpecialtyId(e.target.value ? Number(e.target.value) : '')}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2"
                  >
                    <option value="">—</option>
                    {specialtyOptions.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <div>
                <label className="mb-1 block">
                  <BilingualLabel id="doctorName" />
                </label>
                <input
                  type="text"
                  value={doctorName}
                  onChange={(e) => setDoctorName(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                  placeholder="مثال: د. أحمد"
                />
              </div>
            </>
          )}

          {step === 3 && (
            <>
              <div className="font-semibold text-slate-800">
                {labels.step4Title.ar} / <span dir="ltr">{labels.step4Title.en}</span>
              </div>
              {!createdDoctorId && (
                <div>
                  <label className="mb-1 block">
                    <BilingualLabel id="pickDoctor" />
                  </label>
                  <select
                    value={selectedDoctorId === '' ? '' : String(selectedDoctorId)}
                    onChange={(e) => setSelectedDoctorId(e.target.value ? Number(e.target.value) : '')}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2"
                  >
                    <option value="">—</option>
                    {doctorOptions.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <div>
                <label className="mb-1 block">
                  <BilingualLabel id="serviceName" />
                </label>
                <input
                  type="text"
                  value={serviceName}
                  onChange={(e) => setServiceName(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                  placeholder="مثال: كشف"
                />
              </div>
              <div>
                <label className="mb-1 block">
                  <BilingualLabel id="price" />
                </label>
                <input
                  type="number"
                  min={0}
                  step={1}
                  value={servicePrice}
                  onChange={(e) => setServicePrice(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </div>
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 px-5 py-4">
          <button
            type="button"
            onClick={() => void handleSkipStep()}
            className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            {labels.skipStep.ar} / <span dir="ltr">{labels.skipStep.en}</span>
          </button>
          {step < 3 ? (
            <button
              type="button"
              onClick={() => {
                if (step === 0) void handleStep0Save()
                else if (step === 1) void handleStep1Save()
                else void handleStep2Save()
              }}
              className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700"
            >
              {labels.nextSave.ar} / <span dir="ltr">{labels.nextSave.en}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void handleStep3Save()}
              className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700"
            >
              {labels.finish.ar} / <span dir="ltr">{labels.finish.en}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
