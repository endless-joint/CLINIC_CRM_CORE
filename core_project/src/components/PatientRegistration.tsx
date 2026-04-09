import { useEffect, useState } from 'react'
import toast, { Toaster } from 'react-hot-toast'

/* =========================
   TYPES
========================= */

interface Patient {
  mobile: string
  full_name: string
  gender: string
  dob: string
  address: string
  occupation?: string
  emergency_contact?: string
  blood_type?: string
  lead_source?: string
  notes?: string
  registered_at: string
}

const MOBILE_REGEX = /^\+?\d{8,15}$/
const HAS_LETTER = /[\p{L}]/u

function isValidMobile(value: string): boolean {
  return MOBILE_REGEX.test(value.trim())
}

function isValidName(value: string): boolean {
  const t = value.trim()
  return t.length >= 3 && HAS_LETTER.test(t)
}

function isValidDob(value: string): boolean {
  if (!value) return false
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return false
  const now = new Date()
  const ageMs = now.getTime() - d.getTime()
  const ageYears = ageMs / (1000 * 60 * 60 * 24 * 365.25)
  return ageYears >= 0 && ageYears <= 120
}

/* =========================
   COMPONENT
========================= */

export default function PatientRegistration() {
  const [patient, setPatient] = useState<Patient>({
    mobile: '',
    full_name: '',
    gender: 'Male',
    dob: '',
    address: '',
    occupation: '',
    emergency_contact: '',
    blood_type: '',
    lead_source: '',
    notes: '',
    registered_at: ''
  })

  const [existingMobiles, setExistingMobiles] = useState<Set<string>>(new Set())
  const [isExisting, setIsExisting] = useState(false)
  const [duplicateCandidate, setDuplicateCandidate] = useState<{
    id: number
    mobile: string
    full_name: string
    gender: string
    dob: string
    address: string | null
    notes: string | null
  } | null>(null)

  /* =========================
     LOAD EXISTING PATIENTS ONCE
  ========================= */

  useEffect(() => {
    window.api.getPatients()
      .then((data) => {
        if (Array.isArray(data)) {
          const mobiles = new Set((data as { mobile?: string }[]).map(p => p.mobile ?? ''))
          setExistingMobiles(mobiles)
        }
      })
      .catch(() => {
        toast.error('Failed to load existing patients')
      })
  }, [])

  /* =========================
     HANDLERS
  ========================= */

  const handleInputChange = (
    e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>
  ) => {
    const { name, value } = e.target
    setPatient(prev => ({ ...prev, [name]: value }))
  }

  const handleTextareaChange = (
    e: React.ChangeEvent<HTMLTextAreaElement>
  ) => {
    const { name, value } = e.target
    setPatient(prev => ({ ...prev, [name]: value }))
  }

  const handleMobileBlur = () => {
    if (existingMobiles.has(patient.mobile)) {
      setIsExisting(true)
      toast.error('Patient already exists — duplicates are blocked')
    } else {
      setIsExisting(false)
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()

    if (!patient.mobile || !patient.full_name) {
      toast.error('Mobile and Full Name are required')
      return
    }

    if (!isValidMobile(patient.mobile)) {
      toast.error('Invalid mobile number format')
      return
    }

    if (!isValidName(patient.full_name)) {
      toast.error('Full Name must be at least 3 characters')
      return
    }

    if (patient.dob && !isValidDob(patient.dob)) {
      toast.error('Invalid date of birth')
      return
    }

    if (isExisting) {
      toast.error('Duplicate patient blocked')
      return
    }

    const payload: Patient = {
      ...patient,
      registered_at: new Date().toISOString()
    }

    try {
      const result = await window.api.addPatient(payload)

      if ('error' in result) {
        const err = result as { error?: string; existingPatient?: { id: number; mobile: string; full_name: string; gender: string; dob: string; address: string | null; notes: string | null } }
        if (err.error === 'duplicate_candidate' && err.existingPatient) {
          setDuplicateCandidate(err.existingPatient)
          return
        }
        toast.error((err.error as string) ?? 'An unknown error occurred')
        return
      }

      toast.success('Patient registered successfully')

      setExistingMobiles(prev => new Set(prev).add(payload.mobile))

      setPatient({
        mobile: '',
        full_name: '',
        gender: 'Male',
        dob: '',
        address: '',
        occupation: '',
        emergency_contact: '',
        blood_type: '',
        lead_source: '',
        notes: '',
        registered_at: ''
      })

      setIsExisting(false)

    } catch {
      toast.error('Unexpected error while saving patient')
    }
  }

  /* =========================
     UI
  ========================= */

  return (
    <div className="p-6 max-w-xl mx-auto">
      <Toaster position="top-right" />

      {duplicateCandidate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40" role="dialog" aria-modal="true">
          <div className="mx-4 max-w-md rounded-lg border border-slate-200 bg-white p-4 shadow-lg">
            <h3 className="text-lg font-semibold text-slate-800">Patient already exists</h3>
            <p className="mt-2 text-sm text-slate-600">
              A patient with mobile {duplicateCandidate.mobile} already exists: {duplicateCandidate.full_name ?? '—'}.
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  setDuplicateCandidate(null)
                  toast.success('You can search for this patient by mobile to use them.')
                }}
                className="rounded bg-slate-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-slate-700"
              >
                Use existing
              </button>
              <button
                type="button"
                onClick={() => setDuplicateCandidate(null)}
                className="rounded border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Continue create new
              </button>
            </div>
          </div>
        </div>
      )}

      <h2 className="text-xl font-bold mb-4">
        Patient Registration
      </h2>

      <form onSubmit={handleSubmit} className="space-y-3">

        <input
          name="mobile"
          value={patient.mobile}
          onChange={handleInputChange}
          onBlur={handleMobileBlur}
          placeholder="Mobile (Unique)"
          className="w-full border px-3 py-2 rounded"
          required
        />

        <input
          name="full_name"
          value={patient.full_name}
          onChange={handleInputChange}
          placeholder="Full Name"
          className="w-full border px-3 py-2 rounded"
          required
        />

        <select
          name="gender"
          value={patient.gender}
          onChange={handleInputChange}
          className="w-full border px-3 py-2 rounded"
        >
          <option value="Male">Male</option>
          <option value="Female">Female</option>
        </select>

        <input
          type="date"
          name="dob"
          value={patient.dob}
          onChange={handleInputChange}
          className="w-full border px-3 py-2 rounded"
          required
        />

        <input
          name="address"
          value={patient.address}
          onChange={handleInputChange}
          placeholder="Address"
          className="w-full border px-3 py-2 rounded"
        />

        <input
          name="occupation"
          value={patient.occupation}
          onChange={handleInputChange}
          placeholder="Occupation (optional)"
          className="w-full border px-3 py-2 rounded"
        />

        <input
          name="emergency_contact"
          value={patient.emergency_contact}
          onChange={handleInputChange}
          placeholder="Emergency Contact (optional)"
          className="w-full border px-3 py-2 rounded"
        />

        <input
          name="blood_type"
          value={patient.blood_type}
          onChange={handleInputChange}
          placeholder="Blood Type (optional)"
          className="w-full border px-3 py-2 rounded"
        />

        <input
          name="lead_source"
          value={patient.lead_source}
          onChange={handleInputChange}
          placeholder="Lead Source (optional)"
          className="w-full border px-3 py-2 rounded"
        />

        <textarea
          name="notes"
          value={patient.notes}
          onChange={handleTextareaChange}
          placeholder="Notes (optional)"
          className="w-full border px-3 py-2 rounded"
        />

        <button
          type="submit"
          className="w-full !bg-blue-600 !text-white py-2 rounded hover:!bg-blue-700"
        >
          Register Patient
        </button>
      </form>
    </div>
  )
}
