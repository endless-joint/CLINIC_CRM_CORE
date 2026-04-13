import { createContext, useContext, useState, useMemo, ReactNode } from 'react'
import { AppError } from '@core/errors/AppError'

type Locale = 'en' | 'ar'

interface LocaleContextValue {
  locale: Locale
  direction: 'ltr' | 'rtl'
  setLocale: (locale: Locale) => void
}

const LocaleContext = createContext<LocaleContextValue | undefined>(undefined)

export function LocaleProvider({ children }: { children: ReactNode }) {
  const [locale, setLocale] = useState<Locale>('ar')
  const value = useMemo<LocaleContextValue>(
    () => ({
      locale,
      direction: locale === 'ar' ? 'rtl' : 'ltr',
      setLocale,
    }),
    [locale]
  )
  return <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>
}

export function useLocale() {
  const ctx = useContext(LocaleContext)
  if (!ctx) {
    throw new AppError({
      code: 'LOCALE_CONTEXT_MISSING',
      message: 'useLocale must be used within LocaleProvider',
      httpStatus: 500,
    })
  }
  const t = <K extends string>(
    key: K,
    messages: Record<K, { en: string; ar: string }>
  ): string => {
    const entry = messages[key]
    if (!entry) return key
    return ctx.locale === 'ar' ? entry.ar : entry.en
  }
  return { ...ctx, t }
}

