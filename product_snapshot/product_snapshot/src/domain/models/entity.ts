export type ISODateTimeString = string

export interface EntityBase {
  id: number
  createdAt: ISODateTimeString
  updatedAt: ISODateTimeString
}

