import type { Doctor, Specialty } from '../models/doctor'

type SpecialtyRow = { id: number; name: string; active?: number; created_at?: string; updated_at?: string }
type DoctorRow = { id: number; name: string; specialty_id: number; active?: number; created_at?: string; updated_at?: string }

function boolFromInt(v: unknown, fallback: boolean): boolean {
  if (typeof v === 'number') return v !== 0
  return fallback
}

function toSpecialty(row: SpecialtyRow): Specialty {
  const createdAt = row.created_at ?? new Date(0).toISOString()
  const updatedAt = row.updated_at ?? createdAt
  return {
    id: row.id,
    name: row.name,
    active: boolFromInt(row.active, true),
    createdAt,
    updatedAt,
  }
}

function toDoctor(row: DoctorRow): Doctor {
  const createdAt = row.created_at ?? new Date(0).toISOString()
  const updatedAt = row.updated_at ?? createdAt
  return {
    id: row.id,
    name: row.name,
    specialtyId: row.specialty_id,
    active: boolFromInt(row.active, true),
    createdAt,
    updatedAt,
  }
}

export const doctorService = {
  async listSpecialties(): Promise<Specialty[]> {
    const res = await window.api.getSpecialties()
    const rows = Array.isArray(res) ? (res as SpecialtyRow[]) : []
    return rows.map(toSpecialty)
  },

  async listDoctorsBySpecialty(specialtyId: number): Promise<Doctor[]> {
    const res = await window.api.getDoctorsBySpecialty(specialtyId)
    const rows = Array.isArray(res) ? (res as DoctorRow[]) : []
    return rows.map(toDoctor)
  },
}

