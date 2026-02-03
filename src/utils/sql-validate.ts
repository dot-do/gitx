/**
 * @fileoverview Runtime validation for SQL result casting
 *
 * Provides a `typedQuery` utility that replaces raw `.toArray() as T[]`
 * casts with optional runtime shape validation. In development mode the
 * first row of each result set is checked against expected keys so that
 * schema drift is caught early.
 *
 * Also provides SQL injection protection via `validateTableName` which
 * validates table names against an allowlist of known tables.
 *
 * @module utils/sql-validate
 */

// ============================================================================
// Table Name Allowlist (SQL Injection Protection)
// ============================================================================

/**
 * Allowlist of valid table names in the GitX schema.
 *
 * This includes all tables from:
 * - SCHEMA_SQL (main schema)
 * - THIN_SCHEMA_SQL (thin coordinator schema)
 * - Module-specific tables (bloom_filter, sha_cache, etc.)
 *
 * @internal
 */
const VALID_TABLE_NAMES = new Set([
  // Main schema tables (from SCHEMA_SQL in do/schema.ts)
  'objects',
  'object_index',
  'hot_objects',
  'wal',
  'refs',
  'git',
  'git_branches',
  'git_content',
  'exec',
  'bundle_index',
  'bundle_metadata',
  'branch_protection',

  // Thin coordinator schema tables (from THIN_SCHEMA_SQL)
  'bloom_filter',
  'sha_cache',
  'compaction_journal',
  'compaction_retries',
  'write_buffer_wal',

  // Background migration tables (from tiered/background-migration.ts)
  'tier_migration_state',
  'tier_migration_history',

  // SQLite system tables (for schema introspection)
  'sqlite_master',
])

/**
 * SQL Injection Error thrown when an invalid table name is detected.
 */
export class SqlInjectionError extends Error {
  constructor(tableName: string) {
    super(`Invalid table name: "${tableName}" is not in the allowlist`)
    this.name = 'SqlInjectionError'
  }
}

/**
 * Validate that a table name is in the allowlist of known table names.
 *
 * This provides defense-in-depth against SQL injection attacks where
 * a table name might be dynamically constructed. Even though all current
 * usages use module-level constants, this validation ensures safety if
 * the code is modified in the future.
 *
 * @param name - The table name to validate
 * @returns The validated table name (unchanged if valid)
 * @throws {SqlInjectionError} If the table name is not in the allowlist
 *
 * @example
 * ```ts
 * const TABLE_NAME = 'bloom_filter'
 * const validated = validateTableName(TABLE_NAME)
 * sql.exec(`SELECT * FROM ${validated}`)
 * ```
 */
export function validateTableName(name: string): string {
  if (!VALID_TABLE_NAMES.has(name)) {
    throw new SqlInjectionError(name)
  }
  return name
}

/**
 * Check if a table name is valid without throwing.
 *
 * @param name - The table name to check
 * @returns true if the table name is in the allowlist
 *
 * @example
 * ```ts
 * if (isValidTableName(userInput)) {
 *   // Safe to use in query
 * }
 * ```
 */
export function isValidTableName(name: string): boolean {
  return VALID_TABLE_NAMES.has(name)
}

/**
 * Get the set of all valid table names.
 * Useful for debugging and documentation.
 *
 * @returns A frozen set of valid table names
 */
export function getValidTableNames(): ReadonlySet<string> {
  return VALID_TABLE_NAMES
}

// ============================================================================
// Types
// ============================================================================

/** Minimal interface matching the return value of `sql.exec(...)`. */
export interface SqlResult {
  toArray(): unknown[]
}

/** A user-supplied type-guard that narrows an unknown row to `T`. */
export type RowValidator<T> = (row: unknown) => row is T

// ============================================================================
// Row validation helpers
// ============================================================================

/**
 * Check that `row` is a non-null object containing every key in `keys`.
 *
 * This is intentionally lightweight: it only asserts key presence, not
 * value types, which keeps the overhead minimal for hot paths.
 */
export function validateRowKeys(row: unknown, keys: string[]): boolean {
  if (row === null || row === undefined || typeof row !== 'object') {
    return false
  }
  const obj = row as Record<string, unknown>
  for (const key of keys) {
    if (!(key in obj)) {
      return false
    }
  }
  return true
}

/**
 * Build a simple `RowValidator` that checks for the presence of `keys`.
 *
 * @example
 * ```ts
 * const isRefRow = validateRow<RefRow>(['name', 'target', 'type'])
 * const refs = typedQuery(result, isRefRow)
 * ```
 */
export function validateRow<T extends Record<string, unknown>>(
  keys: (keyof T & string)[]
): RowValidator<T> {
  return (row: unknown): row is T => validateRowKeys(row, keys)
}

// ============================================================================
// Main utility
// ============================================================================

/**
 * Safely extract typed rows from a SQL query result.
 *
 * Replaces the common `result.toArray() as T[]` pattern with an optional
 * runtime check. When a `validator` is supplied the first row of the result
 * set is validated; a failing check throws immediately so that bugs caused
 * by schema drift surface during development rather than silently producing
 * corrupt data.
 *
 * @param result   - The object returned by `sql.exec(...)`.
 * @param validator - Optional type-guard. When omitted the cast is still
 *                    performed but no runtime check takes place (equivalent
 *                    to the old `as T[]` behaviour).
 * @returns The result rows typed as `T[]`.
 *
 * @example
 * ```ts
 * interface CountRow { cnt: number }
 * const rows = typedQuery<CountRow>(
 *   storage.sql.exec('SELECT COUNT(*) as cnt FROM table'),
 *   validateRow<CountRow>(['cnt']),
 * )
 * ```
 */
export function typedQuery<T extends Record<string, unknown>>(
  result: SqlResult,
  validator?: RowValidator<T>
): T[] {
  const rows = result.toArray()
  if (rows.length === 0) return [] as T[]

  if (validator && !validator(rows[0])) {
    const sample = JSON.stringify(rows[0])
    throw new TypeError(
      `typedQuery: first row failed validation. Got: ${sample}`
    )
  }

  return rows as T[]
}
