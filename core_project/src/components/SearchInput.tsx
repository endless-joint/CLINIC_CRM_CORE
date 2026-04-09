export interface SearchInputProps {
  value: string
  onChange: (value: string) => void
  placeholder?: string
  className?: string
  disabled?: boolean
  id?: string
  'data-testid'?: string
}

/**
 * Reusable search input. Filter client-side after fetching:
 * const filtered = filterBySearch(items, query, (item) => item.name + ' ' + item.mobile)
 */
export function SearchInput({ value, onChange, placeholder = 'Search…', className = '', disabled, id, 'data-testid': testId }: SearchInputProps) {
  return (
    <input
      type="text"
      role="searchbox"
      id={id}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      disabled={disabled}
      data-testid={testId}
      className={`rounded border border-slate-300 bg-white px-3 py-2 text-slate-800 placeholder-slate-400 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500 disabled:opacity-50 ${className}`}
    />
  )
}

/**
 * Filter a list client-side by search query.
 * getSearchText should return a string to match against (e.g. name + mobile).
 */
export function filterBySearch<T>(
  items: T[],
  query: string,
  getSearchText: (item: T) => string
): T[] {
  const q = query.trim().toLowerCase()
  if (!q) return items
  return items.filter((item) => getSearchText(item).toLowerCase().includes(q))
}

export default SearchInput
