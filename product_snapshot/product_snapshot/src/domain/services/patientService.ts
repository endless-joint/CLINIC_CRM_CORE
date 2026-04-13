import type { Patient, PatientCreateInput } from '../models/patient'

type PatientRow = {
  id: number
  mobile: string
  full_name: string
  gender: string
  dob: string
  address: string | null
  notes: string | null
  lead_source_id?: number | null
  registered_at?: string
  created_at?: string
  updated_at?: string
}

function toPatient(row: PatientRow): Patient {
  const createdAt = row.created_at ?? row.registered_at ?? new Date(0).toISOString()
  const updatedAt = row.updated_at ?? createdAt
  return {
    id: row.id,
    mobile: row.mobile,
    fullName: row.full_name,
    gender: row.gender,
    dob: row.dob,
    address: row.address ?? null,
    notes: row.notes ?? null,
    leadSourceId: row.lead_source_id ?? null,
    createdAt,
    updatedAt,
  }
}

export const patientService = {
  async list(): Promise<Patient[]> {
    const res = await window.api.getPatients()
    const rows = Array.isArray(res) ? (res as PatientRow[]) : []
    return rows.map(toPatient)
  },

  async findByMobileOrName(query: string): Promise<Pick<Patient, 'id' | 'mobile' | 'fullName' | 'gender' | 'dob' | 'address' | 'notes' | 'createdAt' | 'updatedAt'>> {
    const res = await window.api.findPatientByMobileOrName(query)
    const rows = Array.isArray(res) ? (res as PatientRow[]) : []
    // API returns partial rows; timestamps may be missing. Derive best-effort.
    return rows.map((r) => {
      const p = toPatient(r as PatientRow)
      return {
        id: p.id,
        mobile: p.mobile,
        fullName: p.fullName,
        gender: p.gender,
        dob: p.dob,
        address: p.address,
        notes: p.notes,
        createdAt: p.createdAt,
        updatedAt: p.updatedAt,
      }
    })
  },

  async create(
    input: PatientCreateInput
  ): Promise<
    | { success: true; id: number }
    | {
        success: false
        error: string
        field?: string
        existingPatient?: { id: number; mobile: string; full_name: string; gender: string; dob: string; address: string | null; notes: string | null }
      }
  > {
    const payload = {
      mobile: input.mobile,
      full_name: input.fullName,
      gender: input.gender,
      dob: input.dob,
      address: input.address,
      notes: input.notes,
    }
    const res = await window.api.addPatient(payload)
    if (res && typeof res === 'object' && 'success' in (res as Record<string, unknown>) && (res as { success?: boolean }).success) {
      return { success: true, id: Number((res as { id?: number }).id) }
    }
    const err = res as { error?: string; field?: string; existingPatient?: { id: number; mobile: string; full_name: string; gender: string; dob: string; address: string | null; notes: string | null } }
    return {
      success: false,
      error: err?.error ?? 'Failed to create patient',
      field: err?.field,
      existingPatient: err?.existingPatient,
    }
  },
}

