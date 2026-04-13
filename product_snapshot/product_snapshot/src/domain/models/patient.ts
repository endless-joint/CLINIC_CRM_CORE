import type { EntityBase, ISODateTimeString } from './entity'

export type PatientGender = string

export interface Patient extends EntityBase {
  mobile: string
  fullName: string
  gender: PatientGender
  dob: ISODateTimeString | string
  address: string | null
  notes: string | null
  leadSourceId: number | null
}

export interface PatientCreateInput {
  mobile: string
  fullName: string
  gender: PatientGender
  dob: string
  address?: string
  notes?: string
}

