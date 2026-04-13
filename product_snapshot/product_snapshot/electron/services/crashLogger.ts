import fs from 'node:fs'
import path from 'node:path'
import { app } from 'electron'
import { AppError } from '../../core/errors/AppError'

type CrashEventKind = 'uncaughtException' | 'unhandledRejection' | 'ipc' | 'database'

function getLogDir(): string {
  const dir = path.join(app.getPath('userData'), 'logs')
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true })
  }
  return dir
}

function getLogFilePath(): string {
  const dir = getLogDir()
  const date = new Date().toISOString().slice(0, 10)
  return path.join(dir, `crash-${date}.log`)
}

function serializeError(error: unknown): {
  message: string
  name?: string
  stack?: string
  code?: string
  httpStatus?: number
  context?: Record<string, unknown>
} {
  if (AppError.isInstance(error)) {
    const j = error.toJSON()
    return {
      message: j.message,
      name: error.name,
      stack: error.stack,
      code: j.code,
      httpStatus: j.httpStatus,
      context: j.context,
    }
  }
  if (error instanceof Error) {
    return {
      message: error.message,
      name: error.name,
      stack: error.stack,
    }
  }
  return { message: String(error) }
}

export function logCrashEvent(kind: CrashEventKind, error: unknown, context?: Record<string, unknown>): void {
  try {
    const logFile = getLogFilePath()
    const entry = {
      timestamp: new Date().toISOString(),
      kind,
      error: serializeError(error),
      context: context ?? {},
    }
    fs.appendFileSync(logFile, JSON.stringify(entry) + '\n', { encoding: 'utf-8' })
  } catch {
    // As a last resort, write to stderr; never throw from logger
    // eslint-disable-next-line no-console
    console.error('Failed to write crash log entry')
  }
}

export function initCrashLogger(): void {
  process.on('uncaughtException', (err) => {
    logCrashEvent('uncaughtException', err)
  })

  process.on('unhandledRejection', (reason) => {
    logCrashEvent('unhandledRejection', reason)
  })
}

export function logDatabaseFailure(error: unknown, context?: Record<string, unknown>): void {
  logCrashEvent('database', error, context)
}

export function logIpcFailure(channel: string, error: unknown, context?: Record<string, unknown>): void {
  logCrashEvent('ipc', error, { channel, ...(context ?? {}) })
}

export function getLatestCrashLog():
  | { path: string; content: string | null; exists: true }
  | { path: string | null; content: null; exists: false } {
  try {
    const dir = getLogDir()
    const files = fs
      .readdirSync(dir)
      .filter((f) => f.startsWith('crash-') && f.endsWith('.log'))
      .map((file) => {
        const fullPath = path.join(dir, file)
        const stat = fs.statSync(fullPath)
        return { file, fullPath, mtimeMs: stat.mtimeMs }
      })
      .sort((a, b) => b.mtimeMs - a.mtimeMs)

    if (!files.length) {
      return { path: null, content: null, exists: false }
    }

    const latest = files[0]
    let content: string | null = null
    try {
      content = fs.readFileSync(latest.fullPath, 'utf-8')
    } catch {
      content = null
    }
    return { path: latest.fullPath, content, exists: true }
  } catch {
    return { path: null, content: null, exists: false }
  }
}

