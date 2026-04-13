/**
 * Single source of truth for product constants: ports, timings, pagination, feature flags.
 * Safe to import from renderer and Electron (no `process.env` here).
 */

export const appConfig = {
  ports: {
    /** Vite dev server when `npm run dev` is used */
    viteDev: 5173,
  },

  timeouts: {
    /** Patient / booking search debounce */
    searchDebounceMs: 300,
    /** Shift live summary polling when using default interval */
    shiftLiveSummaryPollMs: 10_000,
    /** Short UI pause after queue actions (reception) */
    receptionQueueActionDelayMs: 400,
  },

  pagination: {
    auditLogDefaultLimit: 100,
    auditLogMinLimit: 1,
    auditLogMaxLimit: 500,
    /** Server-side clamp in `getAuditLog` matches these */
    auditLogDbDefaultLimit: 100,
    patientBalancePrefetchCap: 200,
    smartPatientSearchPreview: 5,
  },

  ui: {
    mainWindowWidth: 1200,
    mainWindowHeight: 800,
  },

  features: {
    /** Hide wallet UI; backend unchanged */
    wallet: false,
    /** Reception quick-actions modal vs legacy navigation */
    receptionActions: true,
  },

  /** Main-process diagnostics; keep false in production builds */
  debug: {
    /** Verbose `isActivePaymentMethodName` / `addPaymentToInvoice` tracing in `database.ts` */
    paymentMethodTrace: false,
  },
} as const

export type AppConfig = typeof appConfig

/** Convenience named exports for feature gates */
export const FEATURE_WALLET = appConfig.features.wallet
export const FEATURE_RECEPTION_ACTIONS = appConfig.features.receptionActions
