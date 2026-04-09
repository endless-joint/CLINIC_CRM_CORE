import fs from 'node:fs'
import path from 'node:path'
import Database from 'better-sqlite3'
import { app } from 'electron'
import { getDB } from '../database'

const BACKUP_DIR_NAME = 'backups'
const BACKUP_PREFIX = 'clinic-backup'
const MAX_BACKUPS = 10
const ONE_DAY_MS = 24 * 60 * 60 * 1000

function getDbPath(): string {
  return path.join(app.getPath('userData'), 'clinic.db')
}

function getBackupDir(): string {
  const dir = path.join(app.getPath('userData'), BACKUP_DIR_NAME)
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true })
  }
  return dir
}

function makeTimestamp(): string {
  return new Date().toISOString().replace(/[:.]/g, '-')
}

function listBackupFiles(): { file: string; fullPath: string; mtimeMs: number }[] {
  const dir = getBackupDir()
  if (!fs.existsSync(dir)) return []
  return fs
    .readdirSync(dir)
    .filter((name) => name.startsWith(BACKUP_PREFIX) && name.endsWith('.db'))
    .map((file) => {
      const fullPath = path.join(dir, file)
      const stat = fs.statSync(fullPath)
      return { file, fullPath, mtimeMs: stat.mtimeMs }
    })
    .sort((a, b) => b.mtimeMs - a.mtimeMs)
}

function pruneOldBackups(): void {
  const files = listBackupFiles()
  if (files.length <= MAX_BACKUPS) return
  const toDelete = files.slice(MAX_BACKUPS)
  for (const f of toDelete) {
    try {
      fs.unlinkSync(f.fullPath)
    } catch {
      // best-effort; never crash on cleanup
    }
  }
}

export function createManualBackup(): { success: true; path: string } | { success: false; error: string } {
  try {
    const dbPath = getDbPath()
    if (!fs.existsSync(dbPath)) {
      return { success: false, error: 'Database file not found.' }
    }
    // Ensure DB is initialized so WAL frames are flushed
    try {
      getDB()
    } catch {
      // ignore; DB may not be initialized yet
    }

    const dir = getBackupDir()
    const timestamp = makeTimestamp()
    const backupPath = path.join(dir, `${BACKUP_PREFIX}-${timestamp}.db`)
    fs.copyFileSync(dbPath, backupPath)
    pruneOldBackups()
    return { success: true, path: backupPath }
  } catch (err) {
    // Never let backup crash the app
    // eslint-disable-next-line no-console
    console.error('createManualBackup failed:', err)
    return { success: false, error: 'Backup failed.' }
  }
}

export function createAutoBackup(): void {
  try {
    const files = listBackupFiles()
    const now = Date.now()
    if (files.length > 0) {
      const newest = files[0]
      if (now - newest.mtimeMs < ONE_DAY_MS) {
        return
      }
    }
    // Fire-and-forget; ignore result
    createManualBackup()
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error('createAutoBackup failed:', err)
  }
}

export function validateBackupFile(backupPath: string): { valid: true } | { valid: false; error: string } {
  try {
    if (!backupPath || !fs.existsSync(backupPath)) {
      return { valid: false, error: 'Backup file not found.' }
    }
    const stat = fs.statSync(backupPath)
    if (!stat.isFile()) {
      return { valid: false, error: 'Backup path is not a file.' }
    }

    const db = new Database(backupPath, { readonly: true, fileMustExist: true })
    try {
      // Basic integrity check
      const integrity = db.prepare('PRAGMA integrity_check').get() as { integrity_check?: string } | undefined
      if (integrity && 'integrity_check' in integrity && integrity.integrity_check !== 'ok') {
        return { valid: false, error: 'SQLite integrity check failed.' }
      }

      const requiredTables = ['patients', 'appointments', 'invoices', 'payments', 'doctor_settlements', 'shifts']
      for (const table of requiredTables) {
        const row = db
          .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?")
          .get(table) as { name: string } | undefined
        if (!row) {
          return { valid: false, error: `Required table missing in backup: ${table}` }
        }
      }
    } finally {
      db.close()
    }
    return { valid: true }
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error('validateBackupFile failed:', err)
    return { valid: false, error: 'Backup validation failed.' }
  }
}

export function restoreBackup(backupPath: string): { success: true; willRestart: true } | { success: false; error: string } {
  try {
    const validation = validateBackupFile(backupPath)
    if (!validation.valid) {
      return { success: false, error: validation.error }
    }

    const dbPath = getDbPath()
    const backupsDir = getBackupDir()
    const timestamp = makeTimestamp()

    if (!fs.existsSync(backupPath)) {
      return { success: false, error: 'Backup file not found.' }
    }

    // Close current DB connection if initialized
    try {
      const currentDb = getDB()
      currentDb.close()
      // eslint-disable-next-line no-empty
    } catch {}

    if (fs.existsSync(dbPath)) {
      const safeCopyPath = path.join(backupsDir, `pre-restore-${timestamp}.db`)
      try {
        fs.copyFileSync(dbPath, safeCopyPath)
      } catch {
        // best-effort; ignore failure to snapshot existing db
      }
    }

    fs.copyFileSync(backupPath, dbPath)

    // Schedule full app restart so initDatabase runs against restored file
    app.relaunch()
    app.exit(0)

    return { success: true, willRestart: true }
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error('restoreBackup failed:', err)
    return { success: false, error: 'Restore failed.' }
  }
}

export function getBackupDirectory(): string {
  return getBackupDir()
}

export function listBackupsForUI(): { file: string; fullPath: string; mtimeMs: number }[] {
  return listBackupFiles()
}

