import { useEffect, useCallback } from 'react'

export interface ModalOverlayProps {
  /** Whether the modal is open. */
  open: boolean
  /** Called when user requests close (backdrop click, ESC). */
  onClose: () => void
  /** Optional title shown in the panel header. */
  title?: string
  /** Panel content. */
  children: React.ReactNode
  /** Optional max width (default: max-w-3xl). */
  maxWidth?: 'sm' | 'md' | 'lg' | 'xl' | '2xl' | '3xl' | '4xl'
  /** Optional dir for RTL (default: uses document dir or 'ltr'). */
  dir?: 'ltr' | 'rtl'
  /** Optional aria label for accessibility. */
  ariaLabel?: string
}

const MAX_WIDTH_CLASS = {
  sm: 'max-w-sm',
  md: 'max-w-md',
  lg: 'max-w-lg',
  xl: 'max-w-xl',
  '2xl': 'max-w-2xl',
  '3xl': 'max-w-3xl',
  '4xl': 'max-w-4xl',
}

export default function ModalOverlay({
  open,
  onClose,
  title,
  children,
  maxWidth = '3xl',
  dir,
  ariaLabel = title || 'Dialog',
}: ModalOverlayProps) {
  const handleKeyDown = useCallback(
    (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        onClose()
      }
    },
    [onClose]
  )

  useEffect(() => {
    if (!open) return
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [open, handleKeyDown])

  useEffect(() => {
    if (open) {
      const prev = document.body.style.overflow
      document.body.style.overflow = 'hidden'
      return () => {
        document.body.style.overflow = prev
      }
    }
  }, [open])

  if (!open) return null

  const effectiveDir = dir ?? (typeof document !== 'undefined' ? document.documentElement.dir : 'ltr') ?? 'ltr'

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4"
      role="dialog"
      aria-modal="true"
      aria-label={ariaLabel}
      dir={effectiveDir}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        className={`w-full ${MAX_WIDTH_CLASS[maxWidth]} max-h-[90vh] flex flex-col rounded-lg border border-slate-200 bg-white shadow-xl`}
        onClick={(e) => e.stopPropagation()}
      >
        {title != null && (
          <div className="flex shrink-0 items-center justify-between border-b border-slate-200 px-4 py-3">
            <h2 className="text-lg font-semibold text-slate-800">{title}</h2>
            <button
              type="button"
              onClick={onClose}
              className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-700"
              aria-label="Close"
            >
              <span className="text-xl leading-none">&times;</span>
            </button>
          </div>
        )}
        <div className="min-h-0 flex-1 overflow-y-auto p-4">{children}</div>
      </div>
    </div>
  )
}
