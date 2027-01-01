/**
 * @fileoverview R2 Data Catalog Client
 *
 * Implements the Iceberg REST catalog protocol for R2 Data Catalog
 * integration, enabling queryable Iceberg tables via DuckDB/Spark.
 *
 * @module export/iceberg/catalog
 */

import type {
  TableIdentifier,
  TableMetadata,
  TableUpdate,
  TableRequirement,
} from './types'
import { r2PathWithPrefix } from '../../utils/r2-path'

// ============================================================================
// Types
// ============================================================================

/**
 * R2 Data Catalog configuration.
 */
export interface R2CatalogConfig {
  /** R2 bucket for storing Iceberg data */
  bucket: R2Bucket
  /** Base path prefix within bucket */
  prefix?: string
  /** Warehouse location URL */
  warehouseLocation: string
  /** Maximum retry attempts for optimistic concurrency conflicts (default: 3) */
  maxRetries?: number
}

/**
 * Location pointer data stored alongside table metadata.
 */
interface LocationData {
  location: string
  current_metadata: string
  /** Metadata version number for optimistic concurrency control */
  metadata_version?: number
}

/**
 * Catalog error.
 */
export class CatalogError extends Error {
  constructor(
    message: string,
    public readonly code: 'NOT_FOUND' | 'ALREADY_EXISTS' | 'CONFLICT' | 'INTERNAL',
    public readonly details?: Record<string, unknown>
  ) {
    super(message)
    this.name = 'CatalogError'
  }
}

/**
 * Error thrown when a ref name fails validation.
 */
export class InvalidRefNameError extends Error {
  constructor(
    public readonly refName: string,
    public readonly reason: string
  ) {
    super(`Invalid ref name "${refName}": ${reason}`)
    this.name = 'InvalidRefNameError'
  }
}

/**
 * Validates a Git ref name according to Git ref naming rules.
 *
 * Valid Git ref names:
 * - Cannot be empty
 * - Cannot start with a dot or end with .lock
 * - Cannot contain ..
 * - Cannot contain control characters (ASCII < 32)
 * - Cannot contain ~ ^ : \ ? * [ or @{
 *
 * @param refName - The ref name to validate
 * @throws InvalidRefNameError if the ref name is invalid
 */
export function validateRefName(refName: string): void {
  // Cannot be empty
  if (!refName || refName.length === 0) {
    throw new InvalidRefNameError(refName, 'ref name cannot be empty')
  }

  // Cannot start with a dot
  if (refName.startsWith('.')) {
    throw new InvalidRefNameError(refName, 'ref name cannot start with a dot')
  }

  // Cannot end with .lock
  if (refName.endsWith('.lock')) {
    throw new InvalidRefNameError(refName, 'ref name cannot end with .lock')
  }

  // Cannot contain ..
  if (refName.includes('..')) {
    throw new InvalidRefNameError(refName, 'ref name cannot contain ".."')
  }

  // Cannot contain control characters (ASCII < 32)
  for (let i = 0; i < refName.length; i++) {
    const code = refName.charCodeAt(i)
    if (code < 32) {
      throw new InvalidRefNameError(refName, 'ref name cannot contain control characters')
    }
  }

  // Cannot contain ~ ^ : \ ? * [ or @{
  const invalidChars = /[~^:\\?*\[]/
  if (invalidChars.test(refName)) {
    throw new InvalidRefNameError(refName, 'ref name cannot contain ~ ^ : \\ ? * or [')
  }

  // Cannot contain @{
  if (refName.includes('@{')) {
    throw new InvalidRefNameError(refName, 'ref name cannot contain "@{"')
  }
}

// ============================================================================
// R2 Data Catalog
// ============================================================================

/**
 * R2 Data Catalog client for Iceberg table management.
 *
 * @description
 * Implements a minimal Iceberg REST catalog protocol compatible with
 * R2 Data Catalog, storing metadata in R2 alongside Parquet data files.
 *
 * @example
 * ```typescript
 * const catalog = new R2DataCatalog({
 *   bucket: env.ANALYTICS_BUCKET,
 *   warehouseLocation: 'r2://gitx-analytics',
 * })
 *
 * // Register a new table
 * await catalog.registerTable('gitx', 'commits', 'r2://gitx-analytics/commits')
 *
 * // Update table with new snapshot
 * await catalog.updateTable('gitx', 'commits', [
 *   { action: 'add-snapshot', snapshot: newSnapshot },
 *   { action: 'set-snapshot-ref', ref_name: 'main', type: 'branch', snapshot_id: newSnapshot.snapshot_id },
 * ])
 * ```
 */
export class R2DataCatalog {
  private bucket: R2Bucket
  private prefix: string
  private maxRetries: number

  constructor(config: R2CatalogConfig) {
    this.bucket = config.bucket
    this.prefix = config.prefix ?? ''
    this.maxRetries = config.maxRetries ?? 3
    // warehouseLocation stored for future use in catalog operations
  }

  // ===========================================================================
  // Namespace Operations
  // ===========================================================================

  /**
   * Lists all namespaces in the catalog.
   */
  async listNamespaces(): Promise<string[][]> {
    const catalogPath = this.catalogPath('namespaces.json')
    const obj = await this.bucket.get(catalogPath)
    if (!obj) return []

    const data = await obj.json<{ namespaces: string[][] }>()
    return data.namespaces ?? []
  }

  /**
   * Creates a namespace.
   */
  async createNamespace(namespace: string[], properties?: Record<string, string>): Promise<void> {
    const namespaces = await this.listNamespaces()
    const key = namespace.join('.')

    // Check if already exists
    if (namespaces.some(ns => ns.join('.') === key)) {
      throw new CatalogError(`Namespace ${key} already exists`, 'ALREADY_EXISTS')
    }

    namespaces.push(namespace)

    await this.bucket.put(
      this.catalogPath('namespaces.json'),
      JSON.stringify({ namespaces }, null, 2),
      { httpMetadata: { contentType: 'application/json' } }
    )

    // Store namespace properties if provided
    if (properties && Object.keys(properties).length > 0) {
      await this.bucket.put(
        this.catalogPath(`namespaces/${key}/properties.json`),
        JSON.stringify(properties, null, 2),
        { httpMetadata: { contentType: 'application/json' } }
      )
    }
  }

  // ===========================================================================
  // Table Operations
  // ===========================================================================

  /**
   * Lists tables in a namespace.
   */
  async listTables(namespace: string): Promise<TableIdentifier[]> {
    const tablesPath = this.catalogPath(`namespaces/${namespace}/tables.json`)
    const obj = await this.bucket.get(tablesPath)
    if (!obj) return []

    const data = await obj.json<{ tables: string[] }>()
    return (data.tables ?? []).map(name => ({
      namespace: [namespace],
      name,
    }))
  }

  /**
   * Registers a new table in the catalog.
   *
   * @param namespace - Catalog namespace
   * @param table - Table name
   * @param location - R2 location for table data
   * @param metadata - Optional initial table metadata
   */
  async registerTable(
    namespace: string,
    table: string,
    location: string,
    metadata?: Partial<TableMetadata>
  ): Promise<TableMetadata> {
    // Ensure namespace exists
    const namespaces = await this.listNamespaces()
    if (!namespaces.some(ns => ns.join('.') === namespace)) {
      await this.createNamespace([namespace])
    }

    // Check if table already exists
    const tables = await this.listTables(namespace)
    if (tables.some(t => t.name === table)) {
      throw new CatalogError(`Table ${namespace}.${table} already exists`, 'ALREADY_EXISTS')
    }

    // Create initial metadata
    const now = Date.now()
    const tableMetadata = {
      format_version: 2 as const,
      table_uuid: crypto.randomUUID(),
      location,
      last_sequence_number: 0,
      last_updated_ms: now,
      last_column_id: metadata?.schemas?.[0]?.fields.length ?? 0,
      current_schema_id: 0,
      schemas: metadata?.schemas ?? [],
      default_spec_id: 0,
      partition_specs: metadata?.partition_specs ?? [{ spec_id: 0, fields: [] }],
      last_partition_id: 0,
      default_sort_order_id: 0,
      sort_orders: metadata?.sort_orders ?? [{ order_id: 0, fields: [] }],
      snapshots: [],
      snapshot_log: [],
      refs: {
        main: {
          snapshot_id: -1,
          type: 'branch' as const,
        },
      },
    } satisfies Omit<TableMetadata, 'properties'>
    const fullMetadata: TableMetadata = metadata?.properties
      ? { ...tableMetadata, properties: metadata.properties }
      : tableMetadata

    // Write metadata file
    const metadataPath = `${location}/metadata/v1.metadata.json`
    await this.bucket.put(
      this.r2Path(metadataPath),
      JSON.stringify(fullMetadata, null, 2),
      { httpMetadata: { contentType: 'application/json' } }
    )

    // Update tables list
    const tablesList = tables.map(t => t.name)
    tablesList.push(table)
    await this.bucket.put(
      this.catalogPath(`namespaces/${namespace}/tables.json`),
      JSON.stringify({ tables: tablesList }, null, 2),
      { httpMetadata: { contentType: 'application/json' } }
    )

    // Store table location pointer with initial version
    const locationData: LocationData = {
      location,
      current_metadata: metadataPath,
      metadata_version: 1,
    }
    await this.bucket.put(
      this.catalogPath(`namespaces/${namespace}/${table}/location.json`),
      JSON.stringify(locationData, null, 2),
      { httpMetadata: { contentType: 'application/json' } }
    )

    return fullMetadata
  }

  /**
   * Gets table metadata.
   */
  async getTable(namespace: string, table: string): Promise<TableMetadata> {
    const result = await this.getTableWithVersion(namespace, table)
    return result.metadata
  }

  /**
   * Gets table metadata along with version information for optimistic concurrency control.
   * @internal
   */
  private async getTableWithVersion(namespace: string, table: string): Promise<{
    metadata: TableMetadata
    locationData: LocationData
    locationEtag: string
  }> {
    const locationPath = this.catalogPath(`namespaces/${namespace}/${table}/location.json`)
    const locationObj = await this.bucket.get(locationPath)
    if (!locationObj) {
      throw new CatalogError(`Table ${namespace}.${table} not found`, 'NOT_FOUND')
    }

    const locationEtag = locationObj.etag
    const locationData = await locationObj.json<LocationData>()
    const metadataObj = await this.bucket.get(this.r2Path(locationData.current_metadata))
    if (!metadataObj) {
      throw new CatalogError(`Metadata for ${namespace}.${table} not found`, 'NOT_FOUND')
    }

    return {
      metadata: await metadataObj.json<TableMetadata>(),
      locationData,
      locationEtag,
    }
  }

  /**
   * Updates table metadata with atomic operations using optimistic concurrency control.
   *
   * This method implements the Iceberg standard pattern:
   * 1. Reads current metadata and location pointer (with ETag)
   * 2. Validates requirements against current state
   * 3. Applies updates in memory
   * 4. Writes new versioned metadata file (v1.metadata.json, v2.metadata.json, etc.)
   * 5. Atomically updates location pointer using conditional put (ETag check)
   *
   * If a concurrent update occurs, the conditional put fails and the operation is retried.
   *
   * @param namespace - Catalog namespace
   * @param table - Table name
   * @param updates - List of update operations
   * @param requirements - Optional requirements for optimistic locking
   * @throws CatalogError with code 'CONFLICT' if max retries exceeded due to concurrent updates
   */
  async updateTable(
    namespace: string,
    table: string,
    updates: TableUpdate[],
    requirements?: TableRequirement[]
  ): Promise<TableMetadata> {
    let lastError: Error | null = null
    let requirementsValidated = false

    for (let attempt = 0; attempt < this.maxRetries; attempt++) {
      try {
        // Only validate requirements on the first attempt - requirement failures
        // are not retriable (they indicate the client's assumption was wrong, not
        // a concurrent modification race)
        const result = await this.tryUpdateTable(
          namespace,
          table,
          updates,
          requirements,
          requirementsValidated // skip validation after first attempt
        )
        return result
      } catch (error) {
        if (error instanceof CatalogError && error.code === 'CONFLICT') {
          // Check if this is a requirement validation failure (has expected/actual in details)
          // Requirement validation failures should NOT be retried
          if (error.details?.expected !== undefined || error.details?.ref !== undefined) {
            throw error // Re-throw requirement validation errors immediately
          }
          // Concurrent modification detected, retry
          lastError = error
          requirementsValidated = true // Don't re-validate on retry
          // Small exponential backoff: 10ms, 20ms, 40ms, ...
          await new Promise(resolve => setTimeout(resolve, 10 * Math.pow(2, attempt)))
          continue
        }
        // Non-conflict errors should be rethrown immediately
        throw error
      }
    }

    // Max retries exceeded
    throw new CatalogError(
      `Failed to update table ${namespace}.${table} after ${this.maxRetries} attempts due to concurrent modifications`,
      'CONFLICT',
      { attempts: this.maxRetries, lastError: lastError?.message }
    )
  }

  /**
   * Attempts a single table update with optimistic concurrency control.
   * @internal
   */
  private async tryUpdateTable(
    namespace: string,
    table: string,
    updates: TableUpdate[],
    requirements?: TableRequirement[],
    skipRequirementValidation = false
  ): Promise<TableMetadata> {
    // Get current metadata with version info
    const { metadata: current, locationData, locationEtag } = await this.getTableWithVersion(namespace, table)

    // Validate requirements (only on first attempt - requirement failures are not retriable)
    if (requirements && !skipRequirementValidation) {
      for (const req of requirements) {
        this.validateRequirement(current, req)
      }
    }

    // Apply updates
    let metadata = { ...current }
    for (const update of updates) {
      metadata = this.applyUpdate(metadata, update)
    }

    // Calculate new version number
    const currentVersion = locationData.metadata_version ?? this.extractVersionFromPath(locationData.current_metadata)
    const newVersion = currentVersion + 1
    metadata.last_updated_ms = Date.now()

    // Write new metadata file (versioned, immutable once written)
    const newMetadataPath = `${locationData.location}/metadata/v${newVersion}.metadata.json`
    await this.bucket.put(
      this.r2Path(newMetadataPath),
      JSON.stringify(metadata, null, 2),
      { httpMetadata: { contentType: 'application/json' } }
    )

    // Atomically update location pointer with ETag check (optimistic concurrency)
    const locationPath = this.catalogPath(`namespaces/${namespace}/${table}/location.json`)
    const newLocationData: LocationData = {
      ...locationData,
      current_metadata: newMetadataPath,
      metadata_version: newVersion,
    }

    try {
      await this.bucket.put(
        locationPath,
        JSON.stringify(newLocationData, null, 2),
        {
          httpMetadata: { contentType: 'application/json' },
          onlyIf: { etagMatches: locationEtag },
        }
      )
    } catch (error) {
      // R2 returns a 412 Precondition Failed if ETag doesn't match
      // This indicates a concurrent modification
      if (this.isPreconditionFailed(error)) {
        // Clean up the orphaned metadata file we just wrote
        await this.bucket.delete(this.r2Path(newMetadataPath)).catch(() => {
          // Best effort cleanup, ignore errors
        })
        throw new CatalogError(
          `Concurrent modification detected for table ${namespace}.${table}`,
          'CONFLICT',
          { expectedVersion: currentVersion, attemptedVersion: newVersion }
        )
      }
      throw error
    }

    // Add to metadata log for history tracking
    if (!metadata.metadata_log) {
      metadata.metadata_log = []
    }
    metadata.metadata_log.push({
      metadata_file: newMetadataPath,
      timestamp_ms: metadata.last_updated_ms,
    })

    return metadata
  }

  /**
   * Extracts version number from metadata path (e.g., "v2.metadata.json" -> 2).
   * @internal
   */
  private extractVersionFromPath(metadataPath: string): number {
    const match = metadataPath.match(/\/v(\d+)\.metadata\.json$/)
    const versionStr = match?.[1]
    return versionStr !== undefined ? parseInt(versionStr, 10) : 1
  }

  /**
   * Checks if an error is a precondition failed error (412).
   * @internal
   */
  private isPreconditionFailed(error: unknown): boolean {
    // R2 throws an error when onlyIf condition fails
    // The specific error format may vary, so we check multiple indicators
    if (error && typeof error === 'object') {
      const e = error as { status?: number; code?: string; message?: string }
      if (e.status === 412) return true
      if (e.code === 'PreconditionFailed') return true
      if (e.message?.includes('412') || e.message?.includes('precondition')) return true
    }
    return false
  }

  /**
   * Drops a table from the catalog.
   *
   * @param namespace - Catalog namespace
   * @param table - Table name
   * @param purge - If true, delete all data files under the table location
   */
  async dropTable(namespace: string, table: string, purge = false): Promise<void> {
    const tables = await this.listTables(namespace)
    if (!tables.some(t => t.name === table)) {
      throw new CatalogError(`Table ${namespace}.${table} not found`, 'NOT_FOUND')
    }

    // IMPORTANT: Read all metadata BEFORE deleting anything
    // This prevents errors when purge=true needs metadata after location is deleted
    let tableLocation: string | null = null
    if (purge) {
      const metadata = await this.getTable(namespace, table).catch(() => null)
      if (metadata) {
        tableLocation = metadata.location
      }
    }

    // Remove from tables list
    const tablesList = tables.filter(t => t.name !== table).map(t => t.name)
    await this.bucket.put(
      this.catalogPath(`namespaces/${namespace}/tables.json`),
      JSON.stringify({ tables: tablesList }, null, 2),
      { httpMetadata: { contentType: 'application/json' } }
    )

    // Delete location pointer
    await this.bucket.delete(this.catalogPath(`namespaces/${namespace}/${table}/location.json`))

    // Purge data files if requested and location was retrieved
    if (purge && tableLocation) {
      const prefix = this.r2Path(tableLocation)
      const listed = await this.bucket.list({ prefix })
      for (const obj of listed.objects) {
        await this.bucket.delete(obj.key)
      }
    }
  }

  /**
   * Renames a table within a namespace or moves it to another namespace.
   *
   * @param fromNamespace - Source namespace
   * @param fromTable - Source table name
   * @param toNamespace - Destination namespace
   * @param toTable - Destination table name
   */
  async renameTable(
    fromNamespace: string,
    fromTable: string,
    toNamespace: string,
    toTable: string
  ): Promise<void> {
    const sameNamespace = fromNamespace === toNamespace

    // Verify source table exists
    const sourceTables = await this.listTables(fromNamespace)
    if (!sourceTables.some(t => t.name === fromTable)) {
      throw new CatalogError(`Table ${fromNamespace}.${fromTable} not found`, 'NOT_FOUND')
    }

    // Verify destination table doesn't exist (only if different from source)
    if (fromTable !== toTable || !sameNamespace) {
      const destTables = sameNamespace ? sourceTables : await this.listTables(toNamespace)
      if (destTables.some(t => t.name === toTable)) {
        throw new CatalogError(`Table ${toNamespace}.${toTable} already exists`, 'ALREADY_EXISTS')
      }
    }

    // Ensure destination namespace exists
    if (!sameNamespace) {
      const namespaces = await this.listNamespaces()
      if (!namespaces.some(ns => ns.join('.') === toNamespace)) {
        await this.createNamespace([toNamespace])
      }
    }

    // Get source table location data
    const sourceLocationPath = this.catalogPath(`namespaces/${fromNamespace}/${fromTable}/location.json`)
    const sourceLocationObj = await this.bucket.get(sourceLocationPath)
    if (!sourceLocationObj) {
      throw new CatalogError(`Location data for ${fromNamespace}.${fromTable} not found`, 'NOT_FOUND')
    }
    const locationData = await sourceLocationObj.json<LocationData>()

    // Write location pointer to new path
    await this.bucket.put(
      this.catalogPath(`namespaces/${toNamespace}/${toTable}/location.json`),
      JSON.stringify(locationData, null, 2),
      { httpMetadata: { contentType: 'application/json' } }
    )

    if (sameNamespace) {
      // Same namespace: update tables list atomically (remove old, add new)
      const newTablesList = sourceTables
        .filter(t => t.name !== fromTable)
        .map(t => t.name)
      newTablesList.push(toTable)
      await this.bucket.put(
        this.catalogPath(`namespaces/${fromNamespace}/tables.json`),
        JSON.stringify({ tables: newTablesList }, null, 2),
        { httpMetadata: { contentType: 'application/json' } }
      )
    } else {
      // Different namespaces: update both tables lists
      // Update destination tables list
      const destTables = await this.listTables(toNamespace)
      const destTablesList = destTables.map(t => t.name)
      destTablesList.push(toTable)
      await this.bucket.put(
        this.catalogPath(`namespaces/${toNamespace}/tables.json`),
        JSON.stringify({ tables: destTablesList }, null, 2),
        { httpMetadata: { contentType: 'application/json' } }
      )

      // Remove from source tables list
      const sourceTablesList = sourceTables.filter(t => t.name !== fromTable).map(t => t.name)
      await this.bucket.put(
        this.catalogPath(`namespaces/${fromNamespace}/tables.json`),
        JSON.stringify({ tables: sourceTablesList }, null, 2),
        { httpMetadata: { contentType: 'application/json' } }
      )
    }

    // Delete source location pointer (only if paths are different)
    if (sourceLocationPath !== this.catalogPath(`namespaces/${toNamespace}/${toTable}/location.json`)) {
      await this.bucket.delete(sourceLocationPath)
    }
  }

  /**
   * Gets namespace properties.
   *
   * @param namespace - Namespace to get properties for
   * @returns Namespace properties or empty object if none exist
   */
  async getNamespaceProperties(namespace: string[]): Promise<Record<string, string>> {
    const key = namespace.join('.')
    const propsPath = this.catalogPath(`namespaces/${key}/properties.json`)
    const obj = await this.bucket.get(propsPath)
    if (!obj) return {}
    return obj.json<Record<string, string>>()
  }

  /**
   * Sets namespace properties (merges with existing).
   *
   * @param namespace - Namespace to update
   * @param properties - Properties to set (merged with existing)
   */
  async setNamespaceProperties(namespace: string[], properties: Record<string, string>): Promise<void> {
    const existing = await this.getNamespaceProperties(namespace)
    const merged = { ...existing, ...properties }
    const key = namespace.join('.')

    await this.bucket.put(
      this.catalogPath(`namespaces/${key}/properties.json`),
      JSON.stringify(merged, null, 2),
      { httpMetadata: { contentType: 'application/json' } }
    )
  }

  /**
   * Drops a namespace if it is empty.
   *
   * @param namespace - Namespace to drop
   * @throws CatalogError if namespace is not empty or doesn't exist
   */
  async dropNamespace(namespace: string[]): Promise<void> {
    const key = namespace.join('.')
    const namespaces = await this.listNamespaces()

    if (!namespaces.some(ns => ns.join('.') === key)) {
      throw new CatalogError(`Namespace ${key} not found`, 'NOT_FOUND')
    }

    // Check if namespace has tables
    const tables = await this.listTables(key)
    if (tables.length > 0) {
      throw new CatalogError(
        `Namespace ${key} is not empty (contains ${tables.length} table(s))`,
        'CONFLICT',
        { tables: tables.map(t => t.name) }
      )
    }

    // Remove from namespaces list
    const updatedNamespaces = namespaces.filter(ns => ns.join('.') !== key)
    await this.bucket.put(
      this.catalogPath('namespaces.json'),
      JSON.stringify({ namespaces: updatedNamespaces }, null, 2),
      { httpMetadata: { contentType: 'application/json' } }
    )

    // Delete namespace properties if they exist
    await this.bucket.delete(this.catalogPath(`namespaces/${key}/properties.json`)).catch(() => {
      // Properties may not exist, ignore errors
    })

    // Delete tables.json if it exists (should be empty but clean up anyway)
    await this.bucket.delete(this.catalogPath(`namespaces/${key}/tables.json`)).catch(() => {
      // May not exist, ignore errors
    })
  }

  /**
   * Expires old snapshots from a table, removing them from metadata.
   *
   * This operation does not delete the underlying data files - use
   * removeOrphanFiles for that.
   *
   * @param namespace - Catalog namespace
   * @param table - Table name
   * @param olderThanMs - Expire snapshots older than this timestamp
   * @param retainLast - Minimum number of snapshots to retain (default: 1)
   * @returns Number of snapshots expired
   */
  async expireSnapshots(
    namespace: string,
    table: string,
    olderThanMs: number,
    retainLast = 1
  ): Promise<number> {
    const metadata = await this.getTable(namespace, table)
    const snapshots = metadata.snapshots ?? []

    if (snapshots.length <= retainLast) {
      return 0 // Nothing to expire
    }

    // Sort by timestamp (newest first) and determine which to keep
    const sorted = [...snapshots].sort((a, b) => b.timestamp_ms - a.timestamp_ms)
    const toKeep = sorted.slice(0, retainLast)
    const candidates = sorted.slice(retainLast)

    // Expire candidates older than threshold
    const expiredIds: number[] = []
    for (const snapshot of candidates) {
      if (snapshot.timestamp_ms < olderThanMs) {
        expiredIds.push(snapshot.snapshot_id)
      } else {
        toKeep.push(snapshot)
      }
    }

    if (expiredIds.length === 0) {
      return 0
    }

    // Update table to remove expired snapshots
    await this.updateTable(namespace, table, [
      { action: 'remove-snapshots', snapshot_ids: expiredIds },
    ])

    return expiredIds.length
  }

  // ===========================================================================
  // Private Methods
  // ===========================================================================

  private catalogPath(path: string): string {
    return this.prefix ? `${this.prefix}/catalog/${path}` : `catalog/${path}`
  }

  private r2Path(location: string): string {
    return r2PathWithPrefix(location, this.prefix || undefined)
  }



  private validateRequirement(metadata: TableMetadata, req: TableRequirement): void {
    switch (req.type) {
      case 'assert-create':
        throw new CatalogError('Table already exists', 'ALREADY_EXISTS')

      case 'assert-table-uuid':
        if (metadata.table_uuid !== req.uuid) {
          throw new CatalogError('Table UUID mismatch', 'CONFLICT', {
            expected: req.uuid,
            actual: metadata.table_uuid,
          })
        }
        break

      case 'assert-current-schema-id':
        if (metadata.current_schema_id !== req.current_schema_id) {
          throw new CatalogError('Schema ID mismatch', 'CONFLICT', {
            expected: req.current_schema_id,
            actual: metadata.current_schema_id,
          })
        }
        break

      case 'assert-ref-snapshot-id':
        validateRefName(req.ref)
        const refSnapshotId = metadata.refs?.[req.ref]?.snapshot_id ?? null
        if (refSnapshotId !== req.snapshot_id) {
          throw new CatalogError(`Ref ${req.ref} snapshot mismatch`, 'CONFLICT', {
            ref: req.ref,
            expected: req.snapshot_id,
            actual: refSnapshotId,
          })
        }
        break

      case 'assert-last-assigned-field-id':
        if (metadata.last_column_id !== req.last_assigned_field_id) {
          throw new CatalogError('Last assigned field ID mismatch', 'CONFLICT', {
            expected: req.last_assigned_field_id,
            actual: metadata.last_column_id,
          })
        }
        break

      case 'assert-last-assigned-partition-id':
        if (metadata.last_partition_id !== req.last_assigned_partition_id) {
          throw new CatalogError('Last assigned partition ID mismatch', 'CONFLICT', {
            expected: req.last_assigned_partition_id,
            actual: metadata.last_partition_id,
          })
        }
        break

      case 'assert-default-spec-id':
        if (metadata.default_spec_id !== req.default_spec_id) {
          throw new CatalogError('Default spec ID mismatch', 'CONFLICT', {
            expected: req.default_spec_id,
            actual: metadata.default_spec_id,
          })
        }
        break

      case 'assert-default-sort-order-id':
        if (metadata.default_sort_order_id !== req.default_sort_order_id) {
          throw new CatalogError('Default sort order ID mismatch', 'CONFLICT', {
            expected: req.default_sort_order_id,
            actual: metadata.default_sort_order_id,
          })
        }
        break

      default:
        // Exhaustive check: if this line errors at compile time,
        // a new requirement type was added that needs handling
        const _exhaustiveCheck: never = req
        throw new CatalogError(`Unknown requirement type: ${(_exhaustiveCheck as TableRequirement).type}`, 'INTERNAL')
    }
  }

  /**
   * Validates a TableUpdate object has the required structure for its action type.
   * Throws CatalogError if validation fails.
   * @internal
   */
  private validateUpdate(update: unknown): asserts update is TableUpdate {
    if (!update || typeof update !== 'object') {
      throw new CatalogError('Invalid update: expected object', 'INTERNAL', { update })
    }

    const u = update as Record<string, unknown>
    const action = u['action']
    if (typeof action !== 'string') {
      throw new CatalogError('Invalid update: missing or invalid action', 'INTERNAL', { update })
    }

    switch (action) {
      case 'add-schema':
        if (!this.isValidSchema(u['schema'])) {
          throw new CatalogError(
            'Invalid add-schema update: schema must have type "struct" and fields array',
            'INTERNAL',
            { update }
          )
        }
        break

      case 'set-current-schema':
        if (typeof u['schema_id'] !== 'number') {
          throw new CatalogError(
            'Invalid set-current-schema update: schema_id must be a number',
            'INTERNAL',
            { update }
          )
        }
        break

      case 'add-partition-spec':
        if (!this.isValidPartitionSpec(u['spec'])) {
          throw new CatalogError(
            'Invalid add-partition-spec update: spec must have spec_id and fields array',
            'INTERNAL',
            { update }
          )
        }
        break

      case 'set-default-spec':
        if (typeof u['spec_id'] !== 'number') {
          throw new CatalogError(
            'Invalid set-default-spec update: spec_id must be a number',
            'INTERNAL',
            { update }
          )
        }
        break

      case 'add-sort-order':
        if (!this.isValidSortOrder(u['sort_order'])) {
          throw new CatalogError(
            'Invalid add-sort-order update: sort_order must have order_id and fields array',
            'INTERNAL',
            { update }
          )
        }
        break

      case 'set-default-sort-order':
        if (typeof u['sort_order_id'] !== 'number') {
          throw new CatalogError(
            'Invalid set-default-sort-order update: sort_order_id must be a number',
            'INTERNAL',
            { update }
          )
        }
        break

      case 'add-snapshot':
        if (!this.isValidSnapshot(u['snapshot'])) {
          throw new CatalogError(
            'Invalid add-snapshot update: snapshot must have snapshot_id, sequence_number, timestamp_ms, manifest_list, and summary',
            'INTERNAL',
            { update }
          )
        }
        break

      case 'set-snapshot-ref': {
        const refName = u['ref_name']
        const type = u['type']
        const snapshotId = u['snapshot_id']
        if (typeof refName !== 'string' || !refName) {
          throw new CatalogError(
            'Invalid set-snapshot-ref update: ref_name must be a non-empty string',
            'INTERNAL',
            { update }
          )
        }
        if (type !== 'branch' && type !== 'tag') {
          throw new CatalogError(
            'Invalid set-snapshot-ref update: type must be "branch" or "tag"',
            'INTERNAL',
            { update }
          )
        }
        if (typeof snapshotId !== 'number') {
          throw new CatalogError(
            'Invalid set-snapshot-ref update: snapshot_id must be a number',
            'INTERNAL',
            { update }
          )
        }
        break
      }

      case 'remove-snapshots': {
        const snapshotIds = u['snapshot_ids']
        if (!Array.isArray(snapshotIds) || !snapshotIds.every(id => typeof id === 'number')) {
          throw new CatalogError(
            'Invalid remove-snapshots update: snapshot_ids must be an array of numbers',
            'INTERNAL',
            { update }
          )
        }
        break
      }

      case 'set-properties': {
        const updates = u['updates']
        if (!updates || typeof updates !== 'object' || Array.isArray(updates)) {
          throw new CatalogError(
            'Invalid set-properties update: updates must be an object',
            'INTERNAL',
            { update }
          )
        }
        break
      }

      case 'remove-properties': {
        const removals = u['removals']
        if (!Array.isArray(removals) || !removals.every(k => typeof k === 'string')) {
          throw new CatalogError(
            'Invalid remove-properties update: removals must be an array of strings',
            'INTERNAL',
            { update }
          )
        }
        break
      }

      case 'set-location': {
        const location = u['location']
        if (typeof location !== 'string' || !location) {
          throw new CatalogError(
            'Invalid set-location update: location must be a non-empty string',
            'INTERNAL',
            { update }
          )
        }
        break
      }

      default:
        throw new CatalogError(`Unknown update action: ${action}`, 'INTERNAL', { update })
    }
  }

  /**
   * Validates that a value is a valid IcebergSchema.
   * @internal
   */
  private isValidSchema(schema: unknown): boolean {
    if (!schema || typeof schema !== 'object') return false
    const s = schema as Record<string, unknown>
    const fields = s['fields']
    return (
      s['type'] === 'struct' &&
      typeof s['schema_id'] === 'number' &&
      Array.isArray(fields) &&
      fields.every((f: unknown) => this.isValidField(f))
    )
  }

  /**
   * Validates that a value is a valid IcebergField.
   * @internal
   */
  private isValidField(field: unknown): boolean {
    if (!field || typeof field !== 'object') return false
    const f = field as Record<string, unknown>
    return (
      typeof f['id'] === 'number' &&
      typeof f['name'] === 'string' &&
      typeof f['required'] === 'boolean' &&
      f['type'] !== undefined
    )
  }

  /**
   * Validates that a value is a valid PartitionSpec.
   * @internal
   */
  private isValidPartitionSpec(spec: unknown): boolean {
    if (!spec || typeof spec !== 'object') return false
    const s = spec as Record<string, unknown>
    const fields = s['fields']
    return (
      typeof s['spec_id'] === 'number' &&
      Array.isArray(fields) &&
      fields.every((f: unknown) => {
        if (!f || typeof f !== 'object') return false
        const pf = f as Record<string, unknown>
        return (
          typeof pf['source_id'] === 'number' &&
          typeof pf['field_id'] === 'number' &&
          typeof pf['name'] === 'string' &&
          pf['transform'] !== undefined
        )
      })
    )
  }

  /**
   * Validates that a value is a valid SortOrder.
   * @internal
   */
  private isValidSortOrder(order: unknown): boolean {
    if (!order || typeof order !== 'object') return false
    const o = order as Record<string, unknown>
    return typeof o['order_id'] === 'number' && Array.isArray(o['fields'])
  }

  /**
   * Validates that a value is a valid IcebergSnapshot.
   * @internal
   */
  private isValidSnapshot(snapshot: unknown): boolean {
    if (!snapshot || typeof snapshot !== 'object') return false
    const s = snapshot as Record<string, unknown>
    return (
      typeof s['snapshot_id'] === 'number' &&
      typeof s['sequence_number'] === 'number' &&
      typeof s['timestamp_ms'] === 'number' &&
      typeof s['manifest_list'] === 'string' &&
      s['summary'] !== undefined &&
      typeof s['summary'] === 'object'
    )
  }

  private applyUpdate(metadata: TableMetadata, update: TableUpdate): TableMetadata {
    // Validate update structure before processing
    this.validateUpdate(update)

    switch (update.action) {
      case 'add-schema':
        return {
          ...metadata,
          schemas: [...(metadata.schemas ?? []), update.schema],
          last_column_id: Math.max(
            metadata.last_column_id,
            ...update.schema.fields.map(f => f.id)
          ),
        }

      case 'set-current-schema':
        return {
          ...metadata,
          current_schema_id: update.schema_id,
        }

      case 'add-partition-spec':
        return {
          ...metadata,
          partition_specs: [...(metadata.partition_specs ?? []), update.spec],
          last_partition_id: Math.max(
            metadata.last_partition_id,
            ...update.spec.fields.map(f => f.field_id)
          ),
        }

      case 'set-default-spec':
        return {
          ...metadata,
          default_spec_id: update.spec_id,
        }

      case 'add-sort-order':
        return {
          ...metadata,
          sort_orders: [...(metadata.sort_orders ?? []), update.sort_order],
        }

      case 'set-default-sort-order':
        return {
          ...metadata,
          default_sort_order_id: update.sort_order_id,
        }

      case 'add-snapshot':
        return {
          ...metadata,
          last_sequence_number: update.snapshot.sequence_number,
          snapshots: [...(metadata.snapshots ?? []), update.snapshot],
          snapshot_log: [
            ...(metadata.snapshot_log ?? []),
            {
              snapshot_id: update.snapshot.snapshot_id,
              timestamp_ms: update.snapshot.timestamp_ms,
            },
          ],
        }

      case 'set-snapshot-ref': {
        validateRefName(update.ref_name)
        const updatedMetadata = {
          ...metadata,
          refs: {
            ...(metadata.refs ?? {}),
            [update.ref_name]: {
              snapshot_id: update.snapshot_id,
              type: update.type,
            },
          },
        }
        if (update.ref_name === 'main') {
          updatedMetadata.current_snapshot_id = update.snapshot_id
        }
        return updatedMetadata as TableMetadata
      }

      case 'remove-snapshots':
        return {
          ...metadata,
          snapshots: (metadata.snapshots ?? []).filter(
            s => !update.snapshot_ids.includes(s.snapshot_id)
          ),
        }

      case 'set-properties':
        return {
          ...metadata,
          properties: {
            ...(metadata.properties ?? {}),
            ...update.updates,
          },
        }

      case 'remove-properties':
        const props = { ...(metadata.properties ?? {}) }
        for (const key of update.removals) {
          delete props[key]
        }
        return {
          ...metadata,
          properties: props,
        }

      case 'set-location':
        return {
          ...metadata,
          location: update.location,
        }

      default:
        // This should never be reached due to validation, but TypeScript needs it
        return metadata
    }
  }
}
