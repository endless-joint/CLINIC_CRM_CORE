/**
 * Global type aliases for JSON-safe payloads and loose IPC boundaries.
 * Keep runtime values in `.ts` modules; this file is types-only.
 */

export {}

declare global {
  /** JSON-serializable scalar */
  type JsonPrimitive = string | number | boolean | null

  /** JSON tree (no `undefined`, `bigint`, `Date`, or `undefined` in arrays) */
  type JsonValue = JsonPrimitive | JsonValue[] | { [key: string]: JsonValue }

  type JsonObject = { [key: string]: JsonValue }

  /**
   * Typical SQLite row from `better-sqlite3` when columns are text/int/real/null.
   * Narrow further at DTO boundaries when you know the table shape.
   */
  type SqlRow = Record<string, string | number | null>
}
