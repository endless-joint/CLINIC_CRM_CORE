export interface Patient {
    id: number
    full_name: string
    phone: string
    gender: 'male' | 'female'
    age: number
    notes: string
    registered_at: string
  }
  