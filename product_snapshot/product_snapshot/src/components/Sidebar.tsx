import { UserPlus, Users, CalendarPlus, Globe, Shield, FileText, BarChart3, Wallet, Database, Calendar, CalendarClock, Settings, LogOut } from 'lucide-react'
import toast from 'react-hot-toast'
import { useLocale } from '../locale/LocaleContext'

interface SidebarProps {
  onNavigate: (view: string, adminTab?: string) => void
  userRole?: string | null
  onLogout?: () => void
  /** Opens walk-in booking modal (shift-gated in Home). */
  onOpenBookAppointment?: () => void
}

const messages = {
  appTitle: { en: 'Clinic CRM', ar: 'نظام عيادة' },
  subtitle: { en: 'Reception Dashboard', ar: 'لوحة الاستقبال' },
  primaryAction: { en: 'Reception', ar: 'الاستقبال' },
  bookAppointment: { en: 'New booking', ar: 'موعد جديد' },
  newPatient: { en: 'New Patient', ar: 'مريض جديد' },
  patientsList: { en: 'Patients List', ar: 'قائمة المرضى' },
  invoices: { en: 'Invoices', ar: 'الفواتير' },
  appointments: { en: 'Appointments', ar: 'المواعيد' },
  admin: { en: 'Admin', ar: 'الإدارة' },
  operations: { en: 'Operations', ar: 'العمليات' },
  reports: { en: 'Reports', ar: 'التقارير' },
  settlements: { en: 'Settlements', ar: 'التسويات' },
  backupRestore: { en: 'Backup & Restore', ar: 'النسخ والاستعادة' },
  payments: { en: 'Payments', ar: 'المدفوعات' },
  configuration: { en: 'Configuration', ar: 'الإعدادات' },
  accounting: { en: 'Accounting', ar: 'المحاسبة' },
  toggleLang: { en: 'AR / EN', ar: 'عربي / إنجليزي' },
  logOut: { en: 'Log out', ar: 'تسجيل الخروج' },
}

const isAdmin = (role: string | null | undefined) =>
  role != null && (role === 'Admin' || role === 'admin')

export default function Sidebar({ onNavigate, userRole, onLogout, onOpenBookAppointment }: SidebarProps) {
  const { locale, setLocale, t, direction } = useLocale()
  const showOperations = isAdmin(userRole)
  const handleLogoutClick = async () => {
    const openShift = await window.api.getCurrentOpenShift()
    if (openShift) {
      toast.error('أغلق الشيفت أولاً / Close the shift before logging out')
      return
    }
    onLogout?.()
  }

  return (
    <aside className="flex h-full w-full flex-col border-r border-slate-200 bg-white" dir={direction}>
      {/* Header */}
      <div className="p-6">
        <h1 className="text-xl font-bold text-slate-900">{t('appTitle', messages)}</h1>
        <p className="text-sm text-slate-500">{t('subtitle', messages)}</p>
      </div>

      {/* Navigation Buttons */}
      <nav className="flex-1 space-y-3 px-4">
        {/* Primary Action: Reception Dashboard */}
        <button
          onClick={() => onNavigate('reception')}
          className="group flex w-full items-center gap-3 rounded-lg bg-blue-600 px-4 py-3 text-left font-semibold text-white shadow-md hover:bg-blue-700 transition-all"
        >
          <CalendarPlus className="h-5 w-5" />
          {t('primaryAction', messages)}
        </button>

        {onOpenBookAppointment && (
          <button
            type="button"
            onClick={() => onOpenBookAppointment()}
            className="flex w-full items-center gap-3 rounded-lg border border-slate-200 bg-white px-4 py-3 text-left font-medium text-slate-800 shadow-sm hover:bg-slate-50 transition-colors"
          >
            <CalendarClock className="h-5 w-5 text-blue-600" />
            {t('bookAppointment', messages)}
          </button>
        )}

        {/* Secondary Action: New Patient */}
        <button
          onClick={() => onNavigate('new_patient')}
          className="flex w-full items-center gap-3 rounded-lg border border-slate-200 px-4 py-3 text-left font-medium text-slate-700 hover:bg-slate-50 transition-colors"
        >
          <UserPlus className="h-5 w-5 text-slate-500" />
          {t('newPatient', messages)}
        </button>

        {/* Secondary Action: Patients List */}
        <button
          onClick={() => onNavigate('patient_list')}
          className="flex w-full items-center gap-3 rounded-lg border border-transparent px-4 py-3 text-left font-medium text-slate-700 hover:bg-slate-50 transition-colors"
        >
          <Users className="h-5 w-5 text-slate-500" />
          {t('patientsList', messages)}
        </button>

        {/* Invoices */}
        <button
          onClick={() => onNavigate('invoice_list')}
          className="flex w-full items-center gap-3 rounded-lg border border-transparent px-4 py-3 text-left font-medium text-slate-700 hover:bg-slate-50 transition-colors"
        >
          <FileText className="h-5 w-5 text-slate-500" />
          {t('invoices', messages)}
        </button>

        {/* Appointments (Reception + Admin) */}
        <button
          onClick={() => onNavigate('reception_appointments')}
          className="flex w-full items-center gap-3 rounded-lg border border-transparent px-4 py-3 text-left font-medium text-slate-700 hover:bg-slate-50 transition-colors"
        >
          <Calendar className="h-5 w-5 text-slate-500" />
          {t('appointments', messages)}
        </button>

        {/* Admin */}
        <button
          onClick={() => onNavigate('admin')}
          className="flex w-full items-center gap-3 rounded-lg border border-transparent px-4 py-3 text-left font-medium text-slate-700 hover:bg-slate-50 transition-colors"
        >
          <Shield className="h-5 w-5 text-slate-500" />
          {t('admin', messages)}
        </button>

        {/* Operations (Admin only) */}
        {showOperations && (
          <>
            <div className="pt-2 text-xs font-medium uppercase tracking text-slate-400">
              {t('operations', messages)}
            </div>
            <button
              onClick={() => onNavigate('admin', 'users')}
              className="flex w-full items-center gap-3 rounded-lg border border-transparent px-4 py-2 text-left text-sm font-medium text-slate-600 hover:bg-slate-50"
            >
              <Users className="h-4 w-4 text-slate-500" />
              Users
            </button>
            <button
              onClick={() => onNavigate('admin', 'reports')}
              className="flex w-full items-center gap-3 rounded-lg border border-transparent px-4 py-2 text-left text-sm font-medium text-slate-600 hover:bg-slate-50"
            >
              <BarChart3 className="h-4 w-4 text-slate-500" />
              {t('reports', messages)}
            </button>
            <button
              onClick={() => onNavigate('admin', 'settlements')}
              className="flex w-full items-center gap-3 rounded-lg border border-transparent px-4 py-2 text-left text-sm font-medium text-slate-600 hover:bg-slate-50"
            >
              <Wallet className="h-4 w-4 text-slate-500" />
              {t('settlements', messages)}
            </button>
            <button
              onClick={() => onNavigate('admin', 'payments')}
              className="flex w-full items-center gap-3 rounded-lg border border-transparent px-4 py-2 text-left text-sm font-medium text-slate-600 hover:bg-slate-50"
            >
              <FileText className="h-4 w-4 text-slate-500" />
              {t('payments', messages)}
            </button>
            <button
              onClick={() => onNavigate('admin', 'invoices')}
              className="flex w-full items-center gap-3 rounded-lg border border-transparent px-4 py-2 text-left text-sm font-medium text-slate-600 hover:bg-slate-50"
            >
              <FileText className="h-4 w-4 text-slate-500" />
              {t('invoices', messages)}
            </button>
            <button
              onClick={() => onNavigate('admin', 'configuration')}
              className="flex w-full items-center gap-3 rounded-lg border border-transparent px-4 py-2 text-left text-sm font-medium text-slate-600 hover:bg-slate-50"
            >
              <Settings className="h-4 w-4 text-slate-500" />
              {t('configuration', messages)}
            </button>
            <button
              onClick={() => onNavigate('admin', 'accounting')}
              className="flex w-full items-center gap-3 rounded-lg border border-transparent px-4 py-2 text-left text-sm font-medium text-slate-600 hover:bg-slate-50"
            >
              <FileText className="h-4 w-4 text-slate-500" />
              {t('accounting', messages)}
            </button>
            <button
              onClick={() => onNavigate('admin', 'system')}
              className="flex w-full items-center gap-3 rounded-lg border border-transparent px-4 py-2 text-left text-sm font-medium text-slate-600 hover:bg-slate-50"
            >
              <Database className="h-4 w-4 text-slate-500" />
              {t('backupRestore', messages)}
            </button>
            <button
              onClick={() => onNavigate('admin', 'audit')}
              className="flex w-full items-center gap-3 rounded-lg border border-transparent px-4 py-2 text-left text-sm font-medium text-slate-600 hover:bg-slate-50"
            >
              <FileText className="h-4 w-4 text-slate-500" />
              Audit Log
            </button>
          </>
        )}
      </nav>

      {/* Footer / Language Toggle & Logout */}
      <div className="border-t border-slate-100 p-4 space-y-2">
        <button
          type="button"
          onClick={() => setLocale(locale === 'ar' ? 'en' : 'ar')}
          className="flex w-full items-center justify-center gap-2 rounded-md py-2 text-sm font-medium text-slate-500 hover:bg-slate-50"
        >
          <Globe className="h-4 w-4" />
          {t('toggleLang', messages)}
        </button>
        {onLogout && (
          <button
            type="button"
            onClick={handleLogoutClick}
            className="flex w-full items-center justify-center gap-2 rounded-md py-2 text-sm font-medium text-slate-600 hover:bg-slate-100"
          >
            <LogOut className="h-4 w-4" />
            {t('logOut', messages)}
          </button>
        )}
      </div>
    </aside>
  )
}