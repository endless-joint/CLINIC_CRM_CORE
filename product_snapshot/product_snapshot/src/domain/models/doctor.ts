import type { EntityBase } from './entity'

export interface Specialty extends EntityBase {
  name: string
  active: boolean
}

export interface Doctor extends EntityBase {
  name: string
  specialtyId: number
  active: boolean
}

