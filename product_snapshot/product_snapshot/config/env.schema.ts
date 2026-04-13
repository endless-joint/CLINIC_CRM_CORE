/**
 * Canonical environment variable names and parsing/validation for Node-side boot
 * (Electron main, Vite config). Renderer must not import this module.
 */

import { AppError } from '../core/errors/AppError'

export const ENV_KEYS = {
  NODE_ENV: 'NODE_ENV',
  VITE_DEV_SERVER_URL: 'VITE_DEV_SERVER_URL',
  RUN_ACCEPTANCE_TESTS: 'RUN_ACCEPTANCE_TESTS',
  RUN_FINANCIAL_INTEGRITY_TEST: 'RUN_FINANCIAL_INTEGRITY_TEST',
} as const

export const TEST_ARGV_FLAGS = {
  acceptance: '--run-acceptance-tests',
  financial: '--run-financial-integrity-test',
} as const

/** Typed, validated subset of `process.env` used by this app */
export type ParsedProcessEnv = {
  nodeEnv: string | undefined
  viteDevServerUrl: string | undefined
  runAcceptanceTests: boolean
  runFinancialIntegrityTest: boolean
}

function parseTriStateFlag(key: string, raw: string | undefined): { ok: true; value: boolean } | { ok: false; error: string } {
  if (raw === undefined || raw === '') return { ok: true, value: false }
  if (raw === '0' || raw === 'false') return { ok: true, value: false }
  if (raw === '1' || raw === 'true') return { ok: true, value: true }
  return { ok: false, error: `${key} must be unset, 0, 1, true, or false (got ${JSON.stringify(raw)})` }
}

/**
 * Validates supported env vars and returns a typed snapshot.
 * @throws Error listing validation failures (fail-fast at boot)
 */
export function validateProcessEnvOrThrow(env: NodeJS.ProcessEnv): ParsedProcessEnv {
  const errors: string[] = []

  let viteDevServerUrl: string | undefined
  const rawUrl = env[ENV_KEYS.VITE_DEV_SERVER_URL]
  if (rawUrl != null && rawUrl !== '') {
    try {
      const u = new URL(rawUrl)
      if (u.protocol !== 'http:' && u.protocol !== 'https:') {
        errors.push(`${ENV_KEYS.VITE_DEV_SERVER_URL} must use http: or https:`)
      } else {
        viteDevServerUrl = rawUrl
      }
    } catch {
      errors.push(`${ENV_KEYS.VITE_DEV_SERVER_URL} is not a valid URL`)
    }
  }

  let runAcceptanceTests = false
  const acc = parseTriStateFlag(ENV_KEYS.RUN_ACCEPTANCE_TESTS, env[ENV_KEYS.RUN_ACCEPTANCE_TESTS])
  if (!acc.ok) errors.push(acc.error)
  else runAcceptanceTests = acc.value

  let runFinancialIntegrityTest = false
  const fin = parseTriStateFlag(ENV_KEYS.RUN_FINANCIAL_INTEGRITY_TEST, env[ENV_KEYS.RUN_FINANCIAL_INTEGRITY_TEST])
  if (!fin.ok) errors.push(fin.error)
  else runFinancialIntegrityTest = fin.value

  const nodeEnv = env[ENV_KEYS.NODE_ENV]
  if (nodeEnv != null && nodeEnv !== '' && !['development', 'production', 'test'].includes(nodeEnv)) {
    errors.push(`${ENV_KEYS.NODE_ENV} has unexpected value: ${nodeEnv}`)
  }

  if (errors.length) {
    throw new AppError({
      code: 'ENV_VALIDATION_FAILED',
      message: `Environment validation failed:\n- ${errors.join('\n- ')}`,
      httpStatus: 400,
      context: { errors },
    })
  }

  return {
    nodeEnv,
    viteDevServerUrl,
    runAcceptanceTests,
    runFinancialIntegrityTest,
  }
}

export function isElectronTestHarnessRun(parsed: ParsedProcessEnv, argv: string[]): boolean {
  return (
    parsed.runAcceptanceTests ||
    parsed.runFinancialIntegrityTest ||
    argv.includes(TEST_ARGV_FLAGS.acceptance) ||
    argv.includes(TEST_ARGV_FLAGS.financial)
  )
}

export function shouldRunAcceptanceSuite(parsed: ParsedProcessEnv, argv: string[]): boolean {
  return parsed.runAcceptanceTests || argv.includes(TEST_ARGV_FLAGS.acceptance)
}

export function shouldRunFinancialSuite(parsed: ParsedProcessEnv, argv: string[]): boolean {
  return parsed.runFinancialIntegrityTest || argv.includes(TEST_ARGV_FLAGS.financial)
}

/** Used from `vite.config.ts` (Node); reads `process.env` once at config evaluation time */
export function isNodeTestBuild(): boolean {
  return process.env[ENV_KEYS.NODE_ENV] === 'test'
}
