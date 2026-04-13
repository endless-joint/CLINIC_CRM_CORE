import { app, BrowserWindow, dialog } from 'electron'
import path from 'node:path'
import { ipcMain } from 'electron'
import {
  initDatabase,
  runAcceptanceTests,
  getDB,
  getCurrentUser,
  getSpecialties,
  getDoctorsBySpecialty,
  getServicesByDoctor,
  getAllSpecialties,
  createSpecialty,
  updateSpecialty,
  setSpecialtyActive,
  deleteSpecialty,
  getAllDoctors,
  getAllDoctorsBySpecialty,
  createDoctor,
  updateDoctor,
  setDoctorActive,
  deleteDoctor,
  getAllServices,
  createService,
  updateService,
  setServiceActive,
  deleteService,
  getAllAppointments,
  getAppointmentServices,
  getInvoiceByAppointmentId,
  getAllInvoices,
  getInvoiceById,
  getInvoicesByPatientId,
  updateAppointment,
  cancelAppointment,
  refundInvoicePayment,
  addPaymentToInvoice,
  addPaymentToPatientBalance,
  addPatient,
  findPatientByMobileOrName,
  createAppointment,
  createAppointmentWithInvoiceAndPayment,
  createPayment,
  getFinancialHealthSnapshot,
  getDailyCashReport,
  getDoctorPayoutReport,
  getCashSafeSummaryReport,
  getServiceProfitabilityReport,
  getSpecialtyPerformanceReport,
  getNewVsReturningReport,
  getPatientLTVReport,
  getLeadSourceReport,
  getDoctorRevenueReport,
  getServiceRevenueReport,
  getServicesMaster,
  generateDoctorSettlement,
  finalizeDoctorSettlement,
  payDoctorSettlement,
  getDoctorSettlementHistoryReport,
  getDoctorOutstandingCommissionReport,
  getCommissionAdjustmentsReport,
  getDoctorFinancialSummary,
  getPatientFinanceMetricsReport,
  getCancellationAnalyticsReport,
  getAuditLog,
  getPatientLedger,
  getPatientBalance,
  getWalletTransactions,
  getWalletBalance,
  creditWallet,
  debitWallet,
  convertOverpaymentToWallet,
  getKpiSummary,
  getAdminDashboardNumbers,
  exportReportToCSV,
  getCurrentOpenShift,
  openShift,
  closeShift,
  calculateShiftExpectedBalance,
  calculateShiftClosure,
  addPettyCashTransaction,
  getCashSafeSummaryReportByShift,
  getShiftLiveSummary,
  getShiftClosureSummaryReport,
  getCashDiscrepancyHistoryReport,
  getShiftClosureForReceipt,
  getShiftsForAccounting,
  getPettyCashForAccounting,
  getPatients,
  checkFollowUpEligibility,
  getLeadSources,
  createLeadSource,
  updateLeadSource,
  deactivateLeadSource,
  getPaymentMethods,
  getActivePaymentMethods,
  createPaymentMethod,
  updatePaymentMethod,
  setPaymentMethodActive,
  setCurrentUserSession,
  clearCurrentUserSession,
  getSessionUser,
  verifyPin,
  addUser as addUserDb,
  updateUser,
  setUserActive,
  setUserPin,
  completeMandatoryPinChange,
  getSystemConfiguration,
  updateSystemConfiguration,
  isOrgCatalogEmpty,
  getSystemPrinterSettings,
  updateSystemPrinterSettings,
  setAppointmentWorkflowStatus,
  validateDatabaseIntegrity,
  //seedTestData,
} from './database'
import { runFinancialIntegrityTest } from '../tests/financial/financialIntegrityTest'
import { createAutoBackup, createManualBackup, validateBackupFile, restoreBackup, listBackupsForUI, getBackupDirectory } from './services/backupService'
import { initCrashLogger, getLatestCrashLog, logCrashEvent, logIpcFailure } from './services/crashLogger'
import { appConfig } from '../config/app.config'
import {
  validateProcessEnvOrThrow,
  isElectronTestHarnessRun,
  shouldRunAcceptanceSuite,
  shouldRunFinancialSuite,
  type ParsedProcessEnv,
} from '../config/env.schema'
import { installIpcInvokeErrorLogging } from '../core/errors/ipcHandlePatch'

installIpcInvokeErrorLogging(ipcMain, logIpcFailure)

/** When authentication is incomplete, treat as single-owner mode: user id matching this is considered Admin. */
const OWNER_ADMIN_ID = 1

function requireAdmin(): { error: string } | null {
  const user = getCurrentUser()
  if (!user) return null
  if (user.id === OWNER_ADMIN_ID) return null
  if (user.role === 'Admin' || user.role === 'admin') return null
  return { error: 'Admin only' }
}

let mainWindow: BrowserWindow | null = null

function createWindow(parsedEnv: ParsedProcessEnv) {
  ipcMain.handle('renderer-ready', async () => {
    mainWindow?.webContents.send('app-db-ready')
    return { ok: true }
  })

  ipcMain.handle('getSpecialties', async () => getSpecialties())
  ipcMain.handle('getDoctorsBySpecialty', async (_e, specialtyId: number) => getDoctorsBySpecialty(specialtyId))
  ipcMain.handle('getServicesByDoctor', async (_e, doctorId: number) => getServicesByDoctor(doctorId))
  ipcMain.handle('getAllSpecialties', async () => {
    const err = requireAdmin()
    if (err) return err
    return getAllSpecialties()
  })
  ipcMain.handle('createSpecialty', async (_e, name: string) => {
    const err = requireAdmin()
    if (err) return err
    return createSpecialty(name)
  })
  ipcMain.handle('updateSpecialty', async (_e, id: number, name: string) => {
    const err = requireAdmin()
    if (err) return err
    return updateSpecialty(id, name)
  })
  ipcMain.handle('setSpecialtyActive', async (_e, id: number, active: boolean) => {
    const err = requireAdmin()
    if (err) return err
    return setSpecialtyActive(id, active)
  })
  ipcMain.handle('deleteSpecialty', async (_e, id: number) => {
    const err = requireAdmin()
    if (err) return err
    return deleteSpecialty(id)
  })
  ipcMain.handle('getAllDoctors', async () => {
    const err = requireAdmin()
    if (err) return err
    return getAllDoctors()
  })
  ipcMain.handle('getAllDoctorsBySpecialty', async (_e, specialtyId: number) => {
    const err = requireAdmin()
    if (err) return err
    return getAllDoctorsBySpecialty(specialtyId)
  })
  ipcMain.handle('createDoctor', async (_e, name: string, specialtyId: number) => {
    const err = requireAdmin()
    if (err) return err
    return createDoctor(name, specialtyId)
  })
  ipcMain.handle('updateDoctor', async (_e, id: number, name: string, specialtyId: number, options?: { profit_share_pct?: number; follow_up_window?: number; commission_type?: string; commission_value?: number }) => {
    const err = requireAdmin()
    if (err) return err
    return updateDoctor(id, name, specialtyId, options)
  })
  ipcMain.handle('setDoctorActive', async (_e, id: number, active: boolean) => {
    const err = requireAdmin()
    if (err) return err
    return setDoctorActive(id, active)
  })
  ipcMain.handle('deleteDoctor', async (_e, id: number) => {
    const err = requireAdmin()
    if (err) return err
    return deleteDoctor(id)
  })
  ipcMain.handle('getAllServices', async () => {
    const err = requireAdmin()
    if (err) return err
    return getAllServices()
  })
  ipcMain.handle('createService', async (_e, name: string, price: number, specialtyId: number, doctorId: number) => {
    const err = requireAdmin()
    if (err) return err
    return createService(name, price, specialtyId, doctorId)
  })
  ipcMain.handle('updateService', async (_e, id: number, name: string, price: number, specialtyId: number, doctorId: number) => {
    const err = requireAdmin()
    if (err) return err
    return updateService(id, name, price, specialtyId, doctorId)
  })
  ipcMain.handle('setServiceActive', async (_e, id: number, active: boolean) => {
    const err = requireAdmin()
    if (err) return err
    return setServiceActive(id, active)
  })
  ipcMain.handle('deleteService', async (_e, id: number) => {
    const err = requireAdmin()
    if (err) return err
    return deleteService(id)
  })
  ipcMain.handle('getAllAppointments', async (_e, filters?: { fromDate?: string; toDate?: string; status?: string }) => getAllAppointments(filters))
  ipcMain.handle('getAppointmentServices', async (_e, appointmentId: number) => getAppointmentServices(appointmentId))
  ipcMain.handle('getInvoiceByAppointmentId', async (_e, appointmentId: number) => getInvoiceByAppointmentId(appointmentId))
  ipcMain.handle('getAllInvoices', async (_e, filters?: { payment_status?: string; appointment_status?: string }) => getAllInvoices(filters))
  ipcMain.handle('getInvoiceById', async (_e, invoiceId: number) => getInvoiceById(invoiceId))
  ipcMain.handle('getInvoicesByPatientId', async (_e, patientId: number) => getInvoicesByPatientId(patientId))
  ipcMain.handle('updateAppointment', async (_e, appointmentId: number, payload: Parameters<typeof updateAppointment>[1]) => updateAppointment(appointmentId, payload))
  ipcMain.handle('cancelAppointment', async (_e, appointmentId: number) => cancelAppointment(appointmentId))
  ipcMain.handle('refundInvoicePayment', async (_e, payload: Parameters<typeof refundInvoicePayment>[0]) => refundInvoicePayment(payload))
  ipcMain.handle('addPaymentToInvoice', async (_e, payload: Parameters<typeof addPaymentToInvoice>[0]) => addPaymentToInvoice(payload))
  ipcMain.handle('addPaymentToPatientBalance', async (_e, payload: Parameters<typeof addPaymentToPatientBalance>[0]) => addPaymentToPatientBalance(payload))
  ipcMain.handle('addPatient', async (_e, patientData: Parameters<typeof addPatient>[0]) => {
    try {
      return addPatient(patientData)
    } catch (err) {
      return { success: false, error: err instanceof Error ? err.message : 'Failed to add patient' }
    }
  })
  ipcMain.handle('app:checkReady', async () => {
    try {
      getDB()
      return { success: true, data: { ready: true } }
    } catch {
      return { success: true, data: { ready: false } }
    }
  })
  ipcMain.handle('crashLogger.report', async (_e, payload: { message?: string; stack?: string; reason?: string }) => {
    try {
      logCrashEvent('ipc', payload.reason ?? payload.message ?? 'renderer error', { source: 'renderer', ...payload })
      return {}
    } catch {
      return {}
    }
  })
  ipcMain.handle('findPatientByMobileOrName', async (_e, query: string) => findPatientByMobileOrName(query))
  ipcMain.handle('createAppointment', async (_e, payload: Parameters<typeof createAppointment>[0]) => createAppointment(payload))
  ipcMain.handle('createAppointmentWithInvoiceAndPayment', async (_e, payload: Parameters<typeof createAppointmentWithInvoiceAndPayment>[0]) => createAppointmentWithInvoiceAndPayment(payload))
  ipcMain.handle('createPayment', async (_e, payload: Parameters<typeof createPayment>[0]) => createPayment(payload))
  ipcMain.handle('checkFollowUpEligibility', async (_e, patientId: number, doctorId: number, serviceType: string) => checkFollowUpEligibility(patientId, doctorId, serviceType))
  ipcMain.handle('getLeadSources', async () => getLeadSources())
  ipcMain.handle('createLeadSource', async (_e, name: string) => {
    const err = requireAdmin()
    if (err) return err
    return createLeadSource(name)
  })
  ipcMain.handle('updateLeadSource', async (_e, id: number, name: string) => {
    const err = requireAdmin()
    if (err) return err
    return updateLeadSource(id, name)
  })
  ipcMain.handle('deactivateLeadSource', async (_e, id: number) => {
    const err = requireAdmin()
    if (err) return err
    return deactivateLeadSource(id)
  })
  ipcMain.handle('getPaymentMethods', async () => getPaymentMethods())
  ipcMain.handle('getActivePaymentMethods', async () => getActivePaymentMethods())
  ipcMain.handle('createPaymentMethod', async (_e, payload: { name: string; type: string; receiving_number?: string }) => {
    const err = requireAdmin()
    if (err) return err
    return createPaymentMethod(payload.name, payload.type, payload.receiving_number)
  })
  ipcMain.handle('updatePaymentMethod', async (_e, id: number, payload: { name?: string; type?: string; receiving_number?: string }) => {
    const err = requireAdmin()
    if (err) return err
    return updatePaymentMethod(id, payload)
  })
  ipcMain.handle('setPaymentMethodActive', async (_e, id: number, active: boolean) => {
    const err = requireAdmin()
    if (err) return err
    return setPaymentMethodActive(id, active)
  })
  ipcMain.handle('getFinancialHealthSnapshot', async (_e, fromDate: string, toDate: string) => getFinancialHealthSnapshot(fromDate, toDate))
  ipcMain.handle('getDailyCashReport', async (_e, date: string) => getDailyCashReport(date))
  ipcMain.handle('getDoctorPayoutReport', async (_e, fromDate: string, toDate: string, filters?: unknown) => getDoctorPayoutReport(fromDate, toDate, filters as Parameters<typeof getDoctorPayoutReport>[2]))
  ipcMain.handle('getCashSafeSummaryReport', async (_e, fromDate: string, toDate: string) => getCashSafeSummaryReport(fromDate, toDate))
  ipcMain.handle('getServiceProfitabilityReport', async (_e, fromDate: string, toDate: string, filters?: unknown) => getServiceProfitabilityReport(fromDate, toDate, filters as Parameters<typeof getServiceProfitabilityReport>[2]))
  ipcMain.handle('getSpecialtyPerformanceReport', async (_e, fromDate: string, toDate: string, filters?: unknown) => getSpecialtyPerformanceReport(fromDate, toDate, filters as Parameters<typeof getSpecialtyPerformanceReport>[2]))
  ipcMain.handle('getNewVsReturningReport', async (_e, fromDate: string, toDate: string) => getNewVsReturningReport(fromDate, toDate))
  ipcMain.handle('getPatientLTVReport', async (_e, fromDate: string, toDate: string) => getPatientLTVReport(fromDate, toDate))
  ipcMain.handle('getLeadSourceReport', async (_e, fromDate: string, toDate: string) => getLeadSourceReport(fromDate, toDate))
  ipcMain.handle('getDoctorRevenueReport', async (_e, fromDate: string, toDate: string) => getDoctorRevenueReport(fromDate, toDate))
  ipcMain.handle('getServiceRevenueReport', async (_e, fromDate: string, toDate: string) => getServiceRevenueReport(fromDate, toDate))
  ipcMain.handle('getServicesMaster', async () => getServicesMaster())
  ipcMain.handle('exportReportToCSV', async (_e, type: Parameters<typeof exportReportToCSV>[0], filters: Parameters<typeof exportReportToCSV>[1]) => {
    const err = requireAdmin()
    if (err) return err
    return exportReportToCSV(type, filters)
  })

  ipcMain.handle('generateDoctorSettlement', async (_e, payload: { doctorId: number; periodStart: string; periodEnd: string }) => {
    const err = requireAdmin()
    if (err) return err
    return generateDoctorSettlement(payload.doctorId, payload.periodStart, payload.periodEnd)
  })
  ipcMain.handle('finalizeDoctorSettlement', async (_e, settlementId: number) => {
    const err = requireAdmin()
    if (err) return err
    return finalizeDoctorSettlement(settlementId)
  })
  ipcMain.handle('payDoctorSettlement', async (_e, settlementId: number, paymentMethod: string) => {
    const err = requireAdmin()
    if (err) return err
    return payDoctorSettlement(settlementId, paymentMethod)
  })
  ipcMain.handle('getDoctorSettlementHistoryReport', async (_e, fromDate: string, toDate: string) => {
    const err = requireAdmin()
    if (err) return err
    return getDoctorSettlementHistoryReport(fromDate, toDate)
  })
  ipcMain.handle('getDoctorOutstandingCommissionReport', async (_e, fromDate: string, toDate: string) => {
    const err = requireAdmin()
    if (err) return err
    return getDoctorOutstandingCommissionReport(fromDate, toDate)
  })
  ipcMain.handle('getCommissionAdjustmentsReport', async (_e, fromDate: string, toDate: string) => {
    const err = requireAdmin()
    if (err) return err
    return getCommissionAdjustmentsReport(fromDate, toDate)
  })
  ipcMain.handle('getPatientFinanceMetricsReport', async (_e, fromDate: string, toDate: string) => {
    const err = requireAdmin()
    if (err) return err
    return getPatientFinanceMetricsReport(fromDate, toDate)
  })
  ipcMain.handle('getCancellationAnalyticsReport', async (_e, fromDate: string, toDate: string) => {
    const err = requireAdmin()
    if (err) return err
    return getCancellationAnalyticsReport(fromDate, toDate)
  })
  ipcMain.handle('getDoctorFinancialSummary', async (_e, doctorId: number) => {
    const err = requireAdmin()
    if (err) return err
    return getDoctorFinancialSummary(doctorId)
  })
  ipcMain.handle('getAuditLog', async (_e, params: { limit?: number; offset?: number; action?: string; fromDate?: string; toDate?: string }) => {
    const err = requireAdmin()
    if (err) return err
    return getAuditLog(params ?? {})
  })

  ipcMain.handle('getCurrentOpenShift', async () => getCurrentOpenShift())
  ipcMain.handle('openShift', async (_e, openingCash: number) => {
    const result = openShift(openingCash)
    if (result && 'success' in result && result.success && mainWindow) {
      mainWindow.webContents.send('shift_opened', { shiftId: result.shiftId })
    }
    return result
  })
  ipcMain.handle('closeShift', async (_e, closingCounted: number, options?: { discrepancy_note?: string }) => {
    const result = closeShift(closingCounted, options)
    if (result && 'shift' in result && result.shift && Math.abs(result.shift.difference_amount ?? 0) > 0.001 && mainWindow) {
      mainWindow.webContents.send('admin.alertCashMismatch', { shiftId: result.shift.id, discrepancy_amount: result.shift.difference_amount, closureId: (result as { closureId?: number }).closureId })
    }
    if (result && 'shift' in result && result.shift && mainWindow) {
      const payload = { shiftId: result.shift.id, shift: result.shift, closureId: (result as { closureId?: number }).closureId }
      mainWindow.webContents.send('shift_closed', payload)
      mainWindow.webContents.send('shift_updated', payload)
    }
    return result
  })
  ipcMain.handle('calculateShiftExpectedBalance', async (_e, shiftId: number) => calculateShiftExpectedBalance(shiftId))
  ipcMain.handle('calculateShiftClosure', async (_e, shiftId: number) => calculateShiftClosure(shiftId))
  ipcMain.handle(
    'addPettyCashTransaction',
    async (
      _e,
      payload: { shiftId: number; amount: number; description: string; direction: 'in' | 'out'; admin_override?: boolean }
    ) => {
      if (payload.admin_override) {
        const err = requireAdmin()
        if (err) return err
      }
      const result = addPettyCashTransaction(
        payload.shiftId,
        payload.amount,
        payload.description,
        payload.direction,
        payload.admin_override
      )
      if (result && 'success' in result && result.success && mainWindow) {
        mainWindow.webContents.send('shift_updated', { shiftId: payload.shiftId })
      }
      return result
    }
  )
  ipcMain.handle('getShiftLiveSummary', async (_e, shiftId: number) => getShiftLiveSummary(shiftId))
  ipcMain.handle('getCashSafeSummaryReportByShift', async (_e, fromDate: string, toDate: string) => getCashSafeSummaryReportByShift(fromDate, toDate))
  ipcMain.handle('getShiftClosureSummaryReport', async (_e, fromDate: string, toDate: string) => getShiftClosureSummaryReport(fromDate, toDate))
  ipcMain.handle('getCashDiscrepancyHistoryReport', async (_e, fromDate: string, toDate: string) => getCashDiscrepancyHistoryReport(fromDate, toDate))
  ipcMain.handle('getShiftClosureForReceipt', async (_e, closureId: number) => getShiftClosureForReceipt(closureId))
  ipcMain.handle('getShiftsForAccounting', async (_e, fromDate: string, toDate: string) => {
    const err = requireAdmin()
    if (err) return err
    return getShiftsForAccounting(fromDate, toDate)
  })
  ipcMain.handle('getPettyCashForAccounting', async (_e, fromDate: string, toDate: string) => {
    const err = requireAdmin()
    if (err) return err
    return getPettyCashForAccounting(fromDate, toDate)
  })
  ipcMain.handle('setAppointmentStatus', async (_e, appointmentId: number, status: 'pending' | 'completed') =>
    setAppointmentWorkflowStatus(appointmentId, status)
  )
  ipcMain.handle(
    'setAppointmentWorkflowStatus',
    async (_e, payload: { appointmentId: number; status: 'pending' | 'completed'; actorId?: number | null }) =>
      setAppointmentWorkflowStatus(payload.appointmentId, payload.status)
  )

  ipcMain.handle('addAppointment', async () => ({ error: 'Use createAppointment with specialty_id, doctor_id, service_ids.' }))

  ipcMain.handle('runFinancialIntegrityTest', async () => {
    try {
      const report = runFinancialIntegrityTest()
      return {
        success: true,
        allPassed: report.allPassed,
        passedCount: report.passedCount,
        failedCount: report.failedCount,
        totalScenarios: report.totalScenarios,
        scenarioResults: report.scenarioResults,
        errors: report.errors,
      }
    } catch (err) {
      console.error(err)
      return {
        success: false,
        error: err instanceof Error ? err.message : String(err),
        allPassed: false,
        passedCount: 0,
        failedCount: 0,
        totalScenarios: 0,
        scenarioResults: [],
        errors: [err instanceof Error ? err.message : String(err)],
      }
    }
  })

  ipcMain.handle('getPatientLedger', async (_e, patientId: number) => getPatientLedger(patientId))
  ipcMain.handle('getPatientBalance', async (_e, patientId: number) => getPatientBalance(patientId))

  ipcMain.handle('getWalletTransactions', async (_e, patientId: number) => getWalletTransactions(patientId))
  ipcMain.handle('getWalletBalance', async (_e, patientId: number) => getWalletBalance(patientId))
  ipcMain.handle('creditWallet', async (_e, payload: Parameters<typeof creditWallet>[0]) => creditWallet(payload))
  ipcMain.handle('debitWallet', async (_e, payload: Parameters<typeof debitWallet>[0]) => debitWallet(payload))
  ipcMain.handle('convertOverpaymentToWallet', async (_e, payload: Parameters<typeof convertOverpaymentToWallet>[0]) => convertOverpaymentToWallet(payload))
  ipcMain.handle('getKpiSummary', async (_e, params?: Parameters<typeof getKpiSummary>[0]) => getKpiSummary(params))
  ipcMain.handle('getAdminDashboardNumbers', async () => getAdminDashboardNumbers())

  ipcMain.handle('getPatients', async () => {
    try {
      const list = getPatients()
      return Array.isArray(list) ? list : []
    } catch (err) {
      console.error(err)
      return { error: 'Failed to fetch patients' }
    }
  })

  ipcMain.handle('session.login', async (_e, userId: number) => {
    const res = setCurrentUserSession(userId)
    return res
  })

  ipcMain.handle('session.loginWithPin', async (_e, username: string, pin: string) => {
    const result = verifyPin(username, pin)
    if ('success' in result && result.success) {
      const sessionRes = setCurrentUserSession(result.user.id)
      if (sessionRes && 'error' in sessionRes) return sessionRes
      return { success: true, user: result.user }
    }
    return result
  })
  ipcMain.handle('session.logout', async () => {
    const openShift = getCurrentOpenShift()
    if (openShift) return { error: 'SHIFT_OPEN_ON_LOGOUT' }
    return clearCurrentUserSession()
  })

  ipcMain.handle('session.getCurrent', async () => {
    return getSessionUser()
  })

  ipcMain.handle('session.completeMandatoryPinChange', async (_e, newPin: string) => {
    return completeMandatoryPinChange(typeof newPin === 'string' ? newPin : '')
  })

  ipcMain.handle('crashLogger.getLatest', async () => {
    return getLatestCrashLog()
  })

  ipcMain.handle('getSystemConfiguration', async () => {
    try {
      const cfg = getSystemConfiguration()
      return cfg
    } catch (err) {
      console.error(err)
      return { error: 'Failed to load configuration' }
    }
  })

  ipcMain.handle('onboarding.getWizardState', async () => {
    const user = getCurrentUser()
    if (!user) return { showWizard: false }
    const isAdmin =
      user.id === OWNER_ADMIN_ID || user.role === 'Admin' || user.role === 'admin'
    if (!isAdmin) return { showWizard: false }
    const cfg = getSystemConfiguration()
    if (!cfg || (cfg.first_run_setup_completed ?? 0) === 1) return { showWizard: false }
    if (!isOrgCatalogEmpty()) return { showWizard: false }
    return { showWizard: true }
  })

  ipcMain.handle(
    'updateSystemConfiguration',
    async (_e, payload: Parameters<typeof updateSystemConfiguration>[0]) => {
      const err = requireAdmin()
      if (err) return err
      const res = updateSystemConfiguration(payload)
      return res
    }
  )

  ipcMain.handle('getSystemPrinterSettings', async () => {
    try {
      const settings = getSystemPrinterSettings()
      return settings
    } catch (err) {
      console.error(err)
      return { error: 'Failed to load printer settings' }
    }
  })

  ipcMain.handle(
    'updateSystemPrinterSettings',
    async (_e, payload: Parameters<typeof updateSystemPrinterSettings>[0]) => {
      const err = requireAdmin()
      if (err) return err
      const res = updateSystemPrinterSettings(payload)
      return res
    }
  )

  ipcMain.handle('backupNow', async () => {
    try {
      const result = createManualBackup()
      if (!result.success) {
        return { error: result.error }
      }
      return { success: true, path: result.path }
    } catch (err) {
      console.error(err)
      return { error: 'Backup failed' }
    }
  })

  ipcMain.handle('backup.getMetadata', async () => {
    try {
      return {
        success: true,
        directory: getBackupDirectory(),
        backups: listBackupsForUI(),
      }
    } catch (err) {
      console.error(err)
      return { success: false, error: 'Failed to list backups' }
    }
  })

  ipcMain.handle('backup.selectFile', async () => {
    if (!mainWindow) return { canceled: true }
    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'Select Clinic CRM backup',
      defaultPath: getBackupDirectory(),
      properties: ['openFile'],
      filters: [{ name: 'SQLite backups', extensions: ['db'] }],
    })
    if (result.canceled || !result.filePaths.length) {
      return { canceled: true }
    }
    return { canceled: false, path: result.filePaths[0] }
  })

  ipcMain.handle('backup.validate', async (_e, backupPath: string) => {
    return validateBackupFile(backupPath)
  })

  ipcMain.handle('backup.restore', async (_e, backupPath: string) => {
    return restoreBackup(backupPath)
  })

  ipcMain.handle('getUsers', async () => {
    try {
      const db = getDB()
      return db.prepare('SELECT * FROM users').all()
    } catch (err) {
      console.error(err)
      return { error: 'Failed to fetch users' }
    }
  })
  ipcMain.handle('addUser', async (_event, userData: { full_name?: string; username: string; password_hash?: string; password?: string; role: string; pin?: string }) => {
    const adminErr = requireAdmin()
    if (adminErr) return adminErr
    const result = addUserDb(userData)
    if (result.success) return { success: true }
    return { success: false, error: result.error }
  })
  ipcMain.handle('updateUser', async (_e, id: number, payload: { full_name?: string; username?: string; role?: string }) => {
    const adminErr = requireAdmin()
    if (adminErr) return adminErr
    return updateUser(id, payload)
  })
  ipcMain.handle('setUserActive', async (_e, id: number, active: boolean) => {
    const adminErr = requireAdmin()
    if (adminErr) return adminErr
    return setUserActive(id, active)
  })
  ipcMain.handle('setUserPin', async (_e, id: number, pin: string) => {
    const adminErr = requireAdmin()
    if (adminErr) return adminErr
    return setUserPin(id, pin)
  })

  mainWindow = new BrowserWindow({
    width: appConfig.ui.mainWindowWidth,
    height: appConfig.ui.mainWindowHeight,
    webPreferences: {
      preload: path.join(app.getAppPath(), 'dist-electron/preload.mjs')
    }
  })

  if (parsedEnv.viteDevServerUrl) {
    mainWindow.loadURL(parsedEnv.viteDevServerUrl)
  } else {
    mainWindow.loadFile(
      path.join(app.getAppPath(), 'dist/index.html')
    )
  }
}

app.whenReady().then(() => {
  let parsedEnv: ParsedProcessEnv
  try {
    parsedEnv = validateProcessEnvOrThrow(process.env)
  } catch (err) {
    console.error(err)
    app.quit()
    process.exit(1)
    return
  }

  initCrashLogger()
  initDatabase()
  const isTestRun = isElectronTestHarnessRun(parsedEnv, process.argv)
  if (!isTestRun) {
    const integrity = validateDatabaseIntegrity()
    if (!integrity.valid) {
      console.error('Database integrity check failed:', integrity.error)
      app.quit()
      process.exit(1)
    }
  }

  // Auto-backup on startup if last backup is older than 24 hours (skip test modes)
  if (!isTestRun) {
    try {
      createAutoBackup()
    } catch (err) {
      console.error('Auto-backup failed:', err)
    }
  }

  if (shouldRunAcceptanceSuite(parsedEnv, process.argv)) {
    const result = runAcceptanceTests()
    console.log('Acceptance tests:', result.passed, 'passed', result.failed, 'failed')
    if (result.errors.length) result.errors.forEach((e) => console.error(e))
    app.quit()
    process.exit(result.failed > 0 ? 1 : 0)
  }
  if (shouldRunFinancialSuite(parsedEnv, process.argv)) {
    const report = runFinancialIntegrityTest()
    console.log(JSON.stringify(report, null, 2))
    app.quit()
    process.exit(report.allPassed ? 0 : 1)
  }
//   seedTestData()
  createWindow(parsedEnv)
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
