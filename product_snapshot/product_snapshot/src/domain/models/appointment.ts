import type { EntityBase, ISODateTimeString } from './entity'

export type AppointmentStatus = string

export interface Appointment extends EntityBase {
  patientId: number
  specialtyId: number
  doctorId: number
  datetime: ISODateTimeString | string
  status: AppointmentStatus
  notes: string | null
}

export interface AppointmentCreateInput {
  patientId: number
  specialtyId: number
  doctorId: number
  datetime: string
  serviceIds: number[]
  notes?: string
  discount?: number
}

