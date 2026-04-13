const MOBILE_REGEX = /^\+?\d{8,15}$/
const HAS_LETTER = /[\p{L}]/u

export function isValidMobile(value: string): boolean {
  return MOBILE_REGEX.test(value.trim())
}

export function isValidName(value: string): boolean {
  const t = value.trim()
  return t.length >= 3 && HAS_LETTER.test(t)
}

export function isValidDob(value: string): boolean {
  if (!value) return false
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return false
  const now = new Date()
  const ageMs = now.getTime() - d.getTime()
  const ageYears = ageMs / (1000 * 60 * 60 * 24 * 365.25)
  return ageYears >= 0 && ageYears <= 120
}

