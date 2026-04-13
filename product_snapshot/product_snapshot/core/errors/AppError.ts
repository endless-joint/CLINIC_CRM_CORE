/**
 * Normalized application error shape for logging, IPC responses, and future HTTP APIs.
 */

export type AppErrorJSON = {
  code: string
  message: string
  context: Record<string, unknown> | undefined
  httpStatus: number
}

export type AppErrorInit = {
  code: string
  message: string
  context?: Record<string, unknown>
  /** Defaults to 500 when omitted */
  httpStatus?: number
  cause?: unknown
}

export class AppError extends Error {
  readonly code: string
  readonly context: Record<string, unknown> | undefined
  readonly httpStatus: number

  constructor(init: AppErrorInit) {
    super(init.message)
    this.name = 'AppError'
    this.code = init.code
    this.context = init.context
    this.httpStatus = init.httpStatus ?? 500
    if (init.cause instanceof Error) {
      ;(this as Error & { cause?: Error }).cause = init.cause
    }
  }

  toJSON(): AppErrorJSON {
    return {
      code: this.code,
      message: this.message,
      context: this.context,
      httpStatus: this.httpStatus,
    }
  }

  static isInstance(e: unknown): e is AppError {
    return e instanceof AppError
  }
}

const VALIDATION_MESSAGE = /cannot|required|Invalid|must be|exceed|negative|greater than zero/i

function inferHttpStatus(message: string, fallback: number): number {
  if (message === 'INVALID_PAYMENT_METHOD') return 400
  if (message.startsWith('Test setup:')) return 500
  if (VALIDATION_MESSAGE.test(message)) return 400
  if (message === 'Database not initialized') return 503
  return fallback
}

function inferCode(message: string, defaultCode: string): string {
  if (message === 'INVALID_PAYMENT_METHOD') return 'INVALID_PAYMENT_METHOD'
  if (message === 'Database not initialized') return 'DATABASE_NOT_READY'
  return defaultCode
}

/**
 * Converts any thrown value into {@link AppError} for consistent logging and IPC payloads.
 */
export function normalizeUnknownError(error: unknown, defaultCode = 'UNHANDLED_ERROR'): AppError {
  if (AppError.isInstance(error)) return error
  if (error instanceof Error) {
    const httpStatus = inferHttpStatus(error.message, 500)
    const code = inferCode(error.message, defaultCode)
    return new AppError({
      code,
      message: error.message,
      httpStatus,
      cause: error,
    })
  }
  return new AppError({
    code: defaultCode,
    message: typeof error === 'string' ? error : JSON.stringify(error),
    httpStatus: 500,
    cause: error,
  })
}

/** Plain object returned to renderer on IPC handler failure */
export type IpcErrorEnvelope = {
  error: string
  code: string
  httpStatus: number
  context: Record<string, unknown> | undefined
}

export function appErrorToIpcEnvelope(err: AppError): IpcErrorEnvelope {
  const j = err.toJSON()
  return {
    error: j.message,
    code: j.code,
    httpStatus: j.httpStatus,
    context: j.context,
  }
}

/**
 * Use inside `ipcMain.handle` bodies to convert thrown errors into a stable IPC payload
 * (without changing Electron’s default behavior for unhandled rejections).
 */
export async function wrapThrownForIpc<T>(
  channel: string,
  fn: () => T | Promise<T>,
  logFailure: (channel: string, error: unknown, context?: Record<string, unknown>) => void
): Promise<T | IpcErrorEnvelope> {
  try {
    return await Promise.resolve(fn())
  } catch (err) {
    const app = normalizeUnknownError(err, 'IPC_HANDLER_ERROR')
    logFailure(channel, app, app.toJSON())
    return appErrorToIpcEnvelope(app)
  }
}
