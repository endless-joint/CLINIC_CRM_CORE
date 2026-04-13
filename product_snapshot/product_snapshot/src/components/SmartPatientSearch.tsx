import { useCallback, useEffect, useMemo, useState } from 'react'
import toast from 'react-hot-toast'
import { useLocale } from '../locale/LocaleContext'
import { patientService } from '../domain/services/patientService'
import { appConfig } from '@config/app.config'

interface PatientSummary {
  id: number
  mobile: string
  full_name: string
  gender: string
  dob: string
  address: string | null
  notes: string | null
  lastVisitDate: string | null
  outstandingBalance: number
}

interface SmartPatientSearchProps {
  onSelect: (patient: PatientSummary) => void
}

const messages = {
  searchPlaceholder: { en: 'Search by name / mobile / ID', ar: 'ابحث بالاسم أو الهاتف أو الرقم' },
  searchLabel: { en: 'Patient', ar: 'المريض' },
  noResults: { en: 'No patient found. Create new?', ar: 'لا يوجد مريض. إنشاء مريض جديد؟' },
  createNew: { en: 'Create new patient', ar: 'إنشاء مريض جديد' },
  lastVisit: { en: 'Last visit', ar: 'أحدث زيارة' },
  outstanding: { en: 'Outstanding', ar: 'المستحق' },
  credit: { en: 'Credit', ar: 'رصيد دائن' },
}

export default function SmartPatientSearch({ onSelect }: SmartPatientSearchProps) {
  const { t, direction } = useLocale()
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<PatientSummary[]>([])
  const [loading, setLoading] = useState(false)
  const [debounced, setDebounced] = useState('')

  useEffect(() => {
    const id = setTimeout(() => setDebounced(query.trim()), appConfig.timeouts.searchDebounceMs)
    return () => clearTimeout(id)
  }, [query])

  const isNumericQuery = useMemo(
    () => debounced !== '' && /^[0-9]+$/.test(debounced.replace(/^\+/, '')),
    [debounced]
  )

  const runSearch = useCallback(async () => {
    const q = debounced
    if (!q) {
      setResults([])
      return
    }
    setLoading(true)
    try {
      let candidates: { id: number; mobile: string; full_name: string; gender: string; dob: string; address: string | null; notes: string | null }[] = []
      try {
        const list = await patientService.findByMobileOrName(q)
        if (Array.isArray(list)) {
          candidates = list.map((p) => ({
            id: p.id,
            mobile: p.mobile,
            full_name: p.fullName,
            gender: p.gender,
            dob: String(p.dob),
            address: p.address,
            notes: p.notes,
          }))
        }
      } catch {
        /* ignore, handled below */
      }
      if (isNumericQuery) {
        try {
          const all = await patientService.list()
          const id = Number(q)
          const byId = all.find((p) => p.id === id)
          if (byId && !candidates.some((c) => c.id === byId.id)) {
            candidates = [
              {
                id: byId.id,
                mobile: byId.mobile,
                full_name: byId.fullName,
                gender: byId.gender,
                dob: String(byId.dob),
                address: byId.address,
                notes: byId.notes,
              },
            ].concat(candidates)
          }
        } catch {
          /* ignore */
        }
      }
      const limited = candidates.slice(0, appConfig.pagination.smartPatientSearchPreview)
      const withFinance: PatientSummary[] = []
      for (const p of limited) {
        try {
          const ledger = await window.api.getPatientLedger(p.id)
          const list = Array.isArray(ledger) ? ledger : []
          let lastVisitDate: string | null = null
          let running = 0
          for (const e of list) {
            running = e.running_balance
            if (e.type === 'invoice_created') {
              lastVisitDate = e.date
            }
          }
          const outstanding = running > 0 ? running : 0
          const credit = running < 0 ? Math.abs(running) : 0
          
          withFinance.push({
            ...p,
            lastVisitDate,
            outstandingBalance: outstanding || -credit,
          })
        } catch {
          withFinance.push({
            ...p,
            lastVisitDate: null,
            outstandingBalance: 0,
          })
        }
      }
      setResults(withFinance)
      if (withFinance.length === 0) {
        toast(t('noResults', messages))
      }
    } catch (e) {
      console.error(e)
      toast.error('Search failed')
    } finally {
      setLoading(false)
    }
  }, [debounced, isNumericQuery, t])

  useEffect(() => {
    void runSearch()
  }, [runSearch])

  const handleSelect = (p: PatientSummary) => {
    onSelect(p)
  }

  return (
    <section className="mb-4 rounded-lg border border-slate-200 bg-white p-4" dir={direction}>
      <h2 className="text-sm font-semibold text-sate-700 mb-2">{t('searchLabel', messages)}</h2>
      <div className="flex gap-2">
        <input
          id="patient-search-input"
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t('searchPlaceholder', messages)}
          className="flex-1 rounded border border-slate-300 px-3 py-2 text-slate-800"
        />
        <button
          type="button"
          onClick={() => runSearch()}
          disabled={loading}
          className="rounded bg-blue-600 px-3 py-2 text-sm font-medium text-white disabled:opacity-50"
        >
          {loading ? '…' : 'Go'}
        </button>
      </div>
      {results.length > 0 && (
        <div className="mt-3 space-y-2 max-h-64 overflow-y-auto">
          {results.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => handleSelect(p)}
              className="w-full text-left rounded border border-slate-200 px-3 py-2 hover:bg-slate-50"
            >
              <div className="flex justify-between items-center">
                <div>
                  <div className="font-medium text-slate-800">
                    {p.full_name} · {p.mobile}
                  </div>
                  {p.lastVisitDate && (
                    <div className="text-xs text-slate-500">
                      {t('lastVisit', messages)}: {new Date(p.lastVisitDate).toLocaleString()}
                    </div>
                  )}
                </div>
                <div className="text-right text-xs">
                  {p.outstandingBalance > 0 && (
                    <div className="text-amber-700">
                      {t('outstanding', messages)}: {p.outstandingBalance.toFixed(2)}
                    </div>
                  )}
                  {p.outstandingBalance < 0 && (
                    <div className="text-emerald-700">
                      {t('credit', messages)}: {Math.abs(p.outstandingBalance).toFixed(2)}
                    </div>
                  )}
                </div>
              </div>
            </button>
          ))}
        </div>
      )}
    </section>
  )
}

