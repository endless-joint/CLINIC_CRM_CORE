import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.tsx'
import { ErrorBoundary } from './components/ErrorBoundary'
import './index.css'

function reportRendererError(message: string, source?: string, lineno?: number, colno?: number, error?: Error): void {
  try {
    if (typeof window !== 'undefined' && window.api?.crashLoggerReport) {
      window.api.crashLoggerReport({
        message: error?.message ?? message,
        stack: error?.stack,
        reason: source ? `${message} at ${source}:${lineno}:${colno}` : message,
      })
    }
  } catch {
    /* no-op */
  }
}

window.onerror = (message, source, lineno, colno, error) => {
  reportRendererError(String(message), source ?? undefined, lineno, colno, error ?? undefined)
  return false
}

window.onunhandledrejection = (event) => {
  reportRendererError(event.reason?.message ?? String(event.reason), undefined, undefined, undefined, event.reason)
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </React.StrictMode>,
)
