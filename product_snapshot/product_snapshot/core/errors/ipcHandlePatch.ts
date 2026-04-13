import type { IpcMain, IpcMainInvokeEvent } from 'electron'
import { normalizeUnknownError } from './AppError'

type InvokeListener = (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown

/**
 * Wraps `ipcMain.handle` so handler failures are logged with a normalized {@link AppError}
 * then **rethrown** (renderer `invoke` still rejects — no contract break vs plain `Error`).
 */
export function installIpcInvokeErrorLogging(ipcMain: IpcMain, logIpcFailure: (channel: string, error: unknown, context?: Record<string, unknown>) => void): void {
  const original = ipcMain.handle.bind(ipcMain) as (channel: string, listener: InvokeListener) => void

  ipcMain.handle = ((channel: string, listener: InvokeListener) => {
    return original(channel, async (event, ...args) => {
      try {
        return await listener(event, ...args)
      } catch (err) {
        const app = normalizeUnknownError(err, 'IPC_HANDLER_ERROR')
        logIpcFailure(channel, app, app.toJSON())
        throw app
      }
    })
  }) as IpcMain['handle']
}
