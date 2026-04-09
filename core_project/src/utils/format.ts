/**
 * Format a number as currency: 1,000.00 EGP
 */
export function formatCurrency(value: number): string {
  return `${value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} EGP`
}

/**
 * Format a date string for display (consistent short date)
 */
export function formatDate(dateStr: string | null | undefined): string {
  if (dateStr == null || dateStr === '') return '—'
  const d = new Date(dateStr)
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })
}

/**
 * Format a date string for display with time
 */
export function formatDateTime(dateStr: string | null | undefined): string {
  if (dateStr == null || dateStr === '') return '—'
  const d = new Date(dateStr)
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleString(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
}
