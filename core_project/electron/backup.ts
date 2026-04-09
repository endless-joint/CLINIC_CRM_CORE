// electron/backup.ts
import fs from 'fs'
import path from 'path'
import { app } from 'electron'
import { getDB } from './database'

export function backupDatabaseToDocuments() {
  try {
    const db = getDB()

    const tables = ['specialties', 'doctors', 'services', 'patients', 'appointments', 'appointment_services', 'invoices', 'payments', 'users', 'audit_log', 'shifts', 'petty_cash_transactions']
    const data: Record<string, any[]> = {}

    for (const table of tables) {
      data[table] = db.prepare(`SELECT * FROM ${table}`).all()
    }

    const backupDir = path.join(
      app.getPath('documents'),
      'ClinicCRM_Backups'
    )

    if (!fs.existsSync(backupDir)) {
      fs.mkdirSync(backupDir, { recursive: true })
    }

    const timestamp = new Date()
      .toISOString()
      .replace(/[:.]/g, '-')

    const filePath = path.join(
      backupDir,
      `clinic-backup-${timestamp}.json`
    )

    fs.writeFileSync(filePath, JSON.stringify(data, null, 2))
  } catch (error) {
    // Silent failure: never crash app on backup
    console.error('Backup failed:', error)
  }
}
