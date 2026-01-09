/**
 * @fileoverview Partial Clone Support with Object Filtering
 *
 * This module implements Git's partial clone feature, which allows cloning
 * repositories with object filters to reduce initial download size. Objects
 * that are filtered out can be fetched on-demand when needed.
 *
 * @module wire/partial-clone
 *
 * ## Overview
 *
 * Partial clone uses the `--filter` option to specify which objects to exclude
 * from the initial clone. This is particularly useful for large repositories
 * where not all objects are needed immediately.
 *
 * ## Filter Types
 *
 * - **blob:none** - Exclude all blobs (file contents)
 * - **blob:limit=<size>** - Exclude blobs larger than specified size
 * - **tree:<depth>** - Exclude trees beyond specified depth (tree:0 = no trees)
 * - **sparse:oid=<blob-ish>** - Use sparse specification from blob
 * - **combine:<filter1>+<filter2>** - Combine multiple filters
 *
 * @example Basic usage
 * ```typescript
 * import {
 *   parseFilterSpec,
 *   FilterSpec,
 *   shouldFilterObject
 * } from './wire/partial-clone'
 *
 * // Parse a filter specification
 * const filter = parseFilterSpec('blob:limit=1m')
 *
 * // Check if an object should be filtered
 * const shouldFilter = shouldFilterObject(filter, 'blob', 2000000)
 * ```
 *
 * @see {@link https://git-scm.com/docs/git-rev-list#Documentation/git-rev-list.txt---filterltfilter-specgt}
 */

import type { ObjectStore } from './upload-pack'

// ============================================================================
// Types and Interfaces
// ============================================================================

/**
 * Filter type enumeration.
 *
 * @description
 * Represents the different types of object filters supported by Git's
 * partial clone feature.
 */
export type FilterType =
  | 'blob:none'     // Exclude all blobs
  | 'blob:limit'    // Exclude blobs larger than limit
  | 'tree:depth'    // Exclude trees beyond depth
  | 'sparse:oid'    // Sparse checkout filter
  | 'combine'       // Combined filters

/**
 * Base filter specification interface.
 *
 * @description
 * Common properties shared by all filter specifications.
 */
export interface FilterSpecBase {
  /** The type of filter */
  type: FilterType
  /** Original filter string for protocol communication */
  raw: string
}

/**
 * blob:none filter - excludes all blobs.
 *
 * @description
 * When this filter is active, no blob objects are included in the
 * packfile. They must be fetched on-demand when needed.
 *
 * @example
 * ```typescript
 * const filter: BlobNoneFilter = {
 *   type: 'blob:none',
 *   raw: 'blob:none'
 * }
 * ```
 */
export interface BlobNoneFilter extends FilterSpecBase {
  type: 'blob:none'
}

/**
 * blob:limit filter - excludes blobs above size threshold.
 *
 * @description
 * Excludes blob objects larger than the specified limit. The limit
 * can be specified with size suffixes (k, m, g).
 *
 * @example
 * ```typescript
 * const filter: BlobLimitFilter = {
 *   type: 'blob:limit',
 *   raw: 'blob:limit=1m',
 *   limit: 1048576  // 1MB in bytes
 * }
 * ```
 */
export interface BlobLimitFilter extends FilterSpecBase {
  type: 'blob:limit'
  /** Size limit in bytes */
  limit: number
}

/**
 * tree:depth filter - excludes trees beyond depth.
 *
 * @description
 * Limits tree objects to a maximum depth from the root. tree:0 means
 * no trees are included, tree:1 includes only root trees, etc.
 *
 * @example
 * ```typescript
 * const filter: TreeDepthFilter = {
 *   type: 'tree:depth',
 *   raw: 'tree:0',
 *   depth: 0
 * }
 * ```
 */
export interface TreeDepthFilter extends FilterSpecBase {
  type: 'tree:depth'
  /** Maximum tree depth (0 = no trees) */
  depth: number
}

/**
 * sparse:oid filter - sparse checkout filter.
 *
 * @description
 * Uses a sparse-checkout specification blob to determine which
 * paths to include. The oid references a blob containing the spec.
 *
 * @example
 * ```typescript
 * const filter: SparseOidFilter = {
 *   type: 'sparse:oid',
 *   raw: 'sparse:oid=abc123...',
 *   oid: 'abc123...'  // SHA of blob with sparse spec
 * }
 * ```
 */
export interface SparseOidFilter extends FilterSpecBase {
  type: 'sparse:oid'
  /** OID of the blob containing sparse specification */
  oid: string
}

/**
 * combine filter - combines multiple filters.
 *
 * @description
 * Combines multiple filter specifications. An object is filtered
 * if ANY of the combined filters would filter it.
 *
 * @example
 * ```typescript
 * const filter: CombineFilter = {
 *   type: 'combine',
 *   raw: 'combine:blob:none+tree:0',
 *   filters: [
 *     { type: 'blob:none', raw: 'blob:none' },
 *     { type: 'tree:depth', raw: 'tree:0', depth: 0 }
 *   ]
 * }
 * ```
 */
export interface CombineFilter extends FilterSpecBase {
  type: 'combine'
  /** Array of combined filters */
  filters: FilterSpec[]
}

/**
 * Union type for all filter specifications.
 */
export type FilterSpec =
  | BlobNoneFilter
  | BlobLimitFilter
  | TreeDepthFilter
  | SparseOidFilter
  | CombineFilter

/**
 * Options for partial clone operations.
 *
 * @description
 * Configuration options for initiating a partial clone.
 */
export interface PartialCloneOptions {
  /** Filter specification string */
  filter: string
  /** URL of the repository to clone */
  url?: string
  /** Destination path for the clone */
  destination?: string
  /** Whether to track the remote as a promisor */
  promisorRemote?: boolean
}

/**
 * Promisor remote tracking information.
 *
 * @description
 * Tracks information about promisor remotes that can provide
 * filtered-out objects on demand.
 */
export interface PromisorRemote {
  /** Name of the remote (e.g., 'origin') */
  name: string
  /** URL of the remote */
  url: string
  /** Filter specification used for partial clone */
  filter?: string
  /** Whether this remote is a promisor */
  isPromisor: boolean
}

/**
 * Result of filtering objects for a packfile.
 *
 * @description
 * Contains the sets of included and excluded objects after
 * applying a filter specification.
 */
export interface FilterResult {
  /** Object SHAs to include in packfile */
  included: string[]
  /** Object SHAs filtered out (not in packfile) */
  filtered: string[]
  /** Statistics about filtering */
  stats: FilterStats
}

/**
 * Statistics about filter application.
 */
export interface FilterStats {
  /** Total objects considered */
  totalObjects: number
  /** Objects included after filtering */
  includedCount: number
  /** Objects filtered out */
  filteredCount: number
  /** Bytes saved by filtering (estimated) */
  bytesSaved: number
}

/**
 * Lazy object fetch request.
 *
 * @description
 * Request to fetch an object that was filtered out during
 * partial clone.
 */
export interface LazyFetchRequest {
  /** SHA of the object to fetch */
  oid: string
  /** Type of object (if known) */
  type?: 'blob' | 'tree' | 'commit' | 'tag'
  /** Path context (for sparse filter resolution) */
  path?: string
}

// ============================================================================
// Constants
// ============================================================================

/** Regex for validating SHA-1 hashes */
const SHA1_REGEX = /^[0-9a-f]{40}$/i

/** Size suffixes and their multipliers */
const SIZE_SUFFIXES: Record<string, number> = {
  '': 1,
  'k': 1024,
  'm': 1024 * 1024,
  'g': 1024 * 1024 * 1024,
}

// ============================================================================
// Filter Parsing
// ============================================================================

/**
 * Parse a filter specification string.
 *
 * @description
 * Parses a Git filter specification string into a structured FilterSpec
 * object. Supports all standard filter types including combined filters.
 *
 * @param filterSpec - The filter specification string
 * @returns Parsed FilterSpec object
 *
 * @throws {Error} If the filter specification is invalid
 *
 * @example
 * ```typescript
 * // Simple blob filter
 * const filter1 = parseFilterSpec('blob:none')
 * // filter1.type === 'blob:none'
 *
 * // Size limit filter
 * const filter2 = parseFilterSpec('blob:limit=1m')
 * // filter2.type === 'blob:limit'
 * // filter2.limit === 1048576
 *
 * // Tree depth filter
 * const filter3 = parseFilterSpec('tree:0')
 * // filter3.type === 'tree:depth'
 * // filter3.depth === 0
 *
 * // Combined filter
 * const filter4 = parseFilterSpec('combine:blob:none+tree:0')
 * // filter4.type === 'combine'
 * // filter4.filters.length === 2
 * ```
 */
export function parseFilterSpec(filterSpec: string): FilterSpec {
  const trimmed = filterSpec.trim()

  if (!trimmed) {
    throw new Error('Empty filter specification')
  }

  // Handle combined filters
  if (trimmed.startsWith('combine:')) {
    return parseCombineFilter(trimmed)
  }

  // Handle blob:none
  if (trimmed === 'blob:none') {
    return {
      type: 'blob:none',
      raw: trimmed,
    }
  }

  // Handle blob:limit=<size>
  if (trimmed.startsWith('blob:limit=')) {
    return parseBlobLimitFilter(trimmed)
  }

  // Handle tree:<depth> or tree:none (same as tree:0)
  if (trimmed.startsWith('tree:')) {
    return parseTreeDepthFilter(trimmed)
  }

  // Handle sparse:oid=<oid>
  if (trimmed.startsWith('sparse:oid=')) {
    return parseSparseOidFilter(trimmed)
  }

  throw new Error(`Unknown filter specification: ${filterSpec}`)
}

/**
 * Parse a blob:limit filter.
 * @internal
 */
function parseBlobLimitFilter(filterSpec: string): BlobLimitFilter {
  const sizeStr = filterSpec.slice('blob:limit='.length)
  const limit = parseSize(sizeStr)

  if (limit < 0) {
    throw new Error(`Invalid blob limit: ${sizeStr}`)
  }

  return {
    type: 'blob:limit',
    raw: filterSpec,
    limit,
  }
}

/**
 * Parse a tree depth filter.
 * @internal
 */
function parseTreeDepthFilter(filterSpec: string): TreeDepthFilter {
  const depthStr = filterSpec.slice('tree:'.length)

  // tree:none is equivalent to tree:0
  if (depthStr === 'none') {
    return {
      type: 'tree:depth',
      raw: filterSpec,
      depth: 0,
    }
  }

  const depth = parseInt(depthStr, 10)

  if (isNaN(depth) || depth < 0) {
    throw new Error(`Invalid tree depth: ${depthStr}`)
  }

  return {
    type: 'tree:depth',
    raw: filterSpec,
    depth,
  }
}

/**
 * Parse a sparse:oid filter.
 * @internal
 */
function parseSparseOidFilter(filterSpec: string): SparseOidFilter {
  const oid = filterSpec.slice('sparse:oid='.length).toLowerCase()

  if (!SHA1_REGEX.test(oid)) {
    throw new Error(`Invalid OID in sparse filter: ${oid}`)
  }

  return {
    type: 'sparse:oid',
    raw: filterSpec,
    oid,
  }
}

/**
 * Parse a combined filter.
 * @internal
 */
function parseCombineFilter(filterSpec: string): CombineFilter {
  const filtersStr = filterSpec.slice('combine:'.length)

  if (!filtersStr) {
    throw new Error('Empty combine filter')
  }

  // Split on + but handle nested combines
  const parts = splitCombineFilter(filtersStr)

  if (parts.length < 2) {
    throw new Error('Combine filter requires at least two filters')
  }

  const filters = parts.map(part => parseFilterSpec(part))

  return {
    type: 'combine',
    raw: filterSpec,
    filters,
  }
}

/**
 * Split combined filter parts.
 * @internal
 */
function splitCombineFilter(filtersStr: string): string[] {
  // URL-decode the filter parts (+ becomes space in URLs, so we use URL encoding)
  // Standard format uses + as separator
  return filtersStr.split('+').filter(s => s.length > 0)
}

/**
 * Parse a size string with optional suffix.
 *
 * @description
 * Parses size strings like "100", "1k", "5m", "2g" into byte values.
 *
 * @param sizeStr - Size string to parse
 * @returns Size in bytes
 *
 * @example
 * ```typescript
 * parseSize('1024')    // 1024
 * parseSize('1k')      // 1024
 * parseSize('5m')      // 5242880
 * parseSize('2g')      // 2147483648
 * ```
 */
export function parseSize(sizeStr: string): number {
  const match = sizeStr.match(/^(\d+)([kmg]?)$/i)

  if (!match) {
    return -1
  }

  const value = parseInt(match[1], 10)
  const suffix = match[2].toLowerCase()
  const multiplier = SIZE_SUFFIXES[suffix] ?? 1

  return value * multiplier
}

/**
 * Format a size in bytes to human-readable string.
 *
 * @param bytes - Size in bytes
 * @returns Human-readable size string
 *
 * @example
 * ```typescript
 * formatSize(1024)       // '1k'
 * formatSize(5242880)    // '5m'
 * formatSize(100)        // '100'
 * ```
 */
export function formatSize(bytes: number): string {
  if (bytes >= 1024 * 1024 * 1024 && bytes % (1024 * 1024 * 1024) === 0) {
    return `${bytes / (1024 * 1024 * 1024)}g`
  }
  if (bytes >= 1024 * 1024 && bytes % (1024 * 1024) === 0) {
    return `${bytes / (1024 * 1024)}m`
  }
  if (bytes >= 1024 && bytes % 1024 === 0) {
    return `${bytes / 1024}k`
  }
  return `${bytes}`
}

// ============================================================================
// Filter Validation
// ============================================================================

/**
 * Validate a filter specification string.
 *
 * @description
 * Checks if a filter specification is valid without throwing an error.
 *
 * @param filterSpec - Filter specification to validate
 * @returns Object with valid flag and optional error message
 *
 * @example
 * ```typescript
 * const result = validateFilterSpec('blob:none')
 * // result.valid === true
 *
 * const badResult = validateFilterSpec('invalid')
 * // badResult.valid === false
 * // badResult.error === 'Unknown filter specification: invalid'
 * ```
 */
export function validateFilterSpec(filterSpec: string): {
  valid: boolean
  error?: string
} {
  try {
    parseFilterSpec(filterSpec)
    return { valid: true }
  } catch (e) {
    return {
      valid: false,
      error: e instanceof Error ? e.message : 'Unknown error',
    }
  }
}

/**
 * Check if a filter specification is supported.
 *
 * @description
 * Checks if the server supports the given filter type.
 *
 * @param filterSpec - Filter specification to check
 * @returns true if the filter is supported
 */
export function isFilterSupported(filterSpec: FilterSpec): boolean {
  switch (filterSpec.type) {
    case 'blob:none':
    case 'blob:limit':
    case 'tree:depth':
      return true
    case 'sparse:oid':
      // Sparse filters require additional infrastructure
      return true
    case 'combine':
      // All sub-filters must be supported
      return filterSpec.filters.every(f => isFilterSupported(f))
    default:
      return false
  }
}

// ============================================================================
// Filter Application
// ============================================================================

/**
 * Check if an object should be filtered based on filter spec.
 *
 * @description
 * Determines whether a specific object should be excluded from the
 * packfile based on the active filter specification.
 *
 * @param filter - Active filter specification
 * @param objectType - Type of the object
 * @param objectSize - Size of the object in bytes
 * @param treePath - Path within tree (for sparse filters)
 * @param treeDepth - Depth of tree from root (for tree filters)
 * @returns true if the object should be filtered (excluded)
 *
 * @example
 * ```typescript
 * const filter = parseFilterSpec('blob:limit=1m')
 *
 * // Small blob - not filtered
 * shouldFilterObject(filter, 'blob', 1000)  // false
 *
 * // Large blob - filtered
 * shouldFilterObject(filter, 'blob', 2000000)  // true
 *
 * // Commits are never filtered
 * shouldFilterObject(filter, 'commit', 2000000)  // false
 * ```
 */
export function shouldFilterObject(
  filter: FilterSpec,
  objectType: 'blob' | 'tree' | 'commit' | 'tag',
  objectSize?: number,
  treePath?: string,
  treeDepth?: number
): boolean {
  // Commits and tags are never filtered
  if (objectType === 'commit' || objectType === 'tag') {
    return false
  }

  switch (filter.type) {
    case 'blob:none':
      return objectType === 'blob'

    case 'blob:limit':
      return objectType === 'blob' && objectSize !== undefined && objectSize > filter.limit

    case 'tree:depth':
      return objectType === 'tree' && treeDepth !== undefined && treeDepth > filter.depth

    case 'sparse:oid':
      // Sparse filtering requires path matching - defer to specialized handler
      return false

    case 'combine':
      // Object is filtered if ANY filter would filter it
      return filter.filters.some(f =>
        shouldFilterObject(f, objectType, objectSize, treePath, treeDepth)
      )

    default:
      return false
  }
}

/**
 * Apply filter to a set of objects.
 *
 * @description
 * Applies a filter specification to a collection of objects,
 * returning the sets of included and filtered objects.
 *
 * @param filter - Filter specification to apply
 * @param objects - Array of objects to filter
 * @param store - Object store for resolving object details
 * @returns Filter result with included/filtered sets
 *
 * @example
 * ```typescript
 * const filter = parseFilterSpec('blob:limit=1m')
 * const objects = ['sha1', 'sha2', 'sha3']
 *
 * const result = await applyFilter(filter, objects, store)
 * // result.included contains objects that pass the filter
 * // result.filtered contains objects that are excluded
 * ```
 */
export async function applyFilter(
  filter: FilterSpec,
  objects: string[],
  store: ObjectStore
): Promise<FilterResult> {
  const included: string[] = []
  const filtered: string[] = []
  let bytesSaved = 0

  for (const sha of objects) {
    const obj = await store.getObject(sha)
    if (!obj) {
      // Object not found - include it anyway (might need to be fetched)
      included.push(sha)
      continue
    }

    const shouldFilter = shouldFilterObject(
      filter,
      obj.type,
      obj.data.length
    )

    if (shouldFilter) {
      filtered.push(sha)
      bytesSaved += obj.data.length
    } else {
      included.push(sha)
    }
  }

  return {
    included,
    filtered,
    stats: {
      totalObjects: objects.length,
      includedCount: included.length,
      filteredCount: filtered.length,
      bytesSaved,
    },
  }
}

// ============================================================================
// Protocol Integration
// ============================================================================

/**
 * Generate filter protocol line for wire protocol.
 *
 * @description
 * Creates the protocol line to send the filter specification
 * to the server during fetch/clone.
 *
 * @param filter - Filter specification
 * @returns Protocol line (without pkt-line encoding)
 *
 * @example
 * ```typescript
 * const filter = parseFilterSpec('blob:none')
 * const line = generateFilterLine(filter)
 * // line === 'filter blob:none'
 * ```
 */
export function generateFilterLine(filter: FilterSpec): string {
  return `filter ${filter.raw}`
}

/**
 * Parse filter from protocol line.
 *
 * @description
 * Parses a filter specification from a wire protocol line.
 *
 * @param line - Protocol line (e.g., 'filter blob:none')
 * @returns Parsed filter specification or null if not a filter line
 *
 * @example
 * ```typescript
 * const filter = parseFilterLine('filter blob:none')
 * // filter.type === 'blob:none'
 *
 * const notFilter = parseFilterLine('want abc123...')
 * // notFilter === null
 * ```
 */
export function parseFilterLine(line: string): FilterSpec | null {
  const trimmed = line.trim()

  if (!trimmed.startsWith('filter ')) {
    return null
  }

  const filterSpec = trimmed.slice('filter '.length)
  return parseFilterSpec(filterSpec)
}

// ============================================================================
// Promisor Remote Management
// ============================================================================

/**
 * Create promisor remote configuration.
 *
 * @description
 * Creates the configuration entry for a promisor remote that can
 * provide filtered-out objects on demand.
 *
 * @param name - Remote name
 * @param url - Remote URL
 * @param filter - Optional filter specification used
 * @returns Promisor remote configuration
 *
 * @example
 * ```typescript
 * const promisor = createPromisorRemote('origin', 'https://github.com/user/repo')
 * // promisor.isPromisor === true
 * ```
 */
export function createPromisorRemote(
  name: string,
  url: string,
  filter?: string
): PromisorRemote {
  return {
    name,
    url,
    filter,
    isPromisor: true,
  }
}

/**
 * Generate git config lines for promisor remote.
 *
 * @description
 * Creates the git config entries needed to track a promisor remote.
 *
 * @param promisor - Promisor remote configuration
 * @returns Array of git config key-value pairs
 *
 * @example
 * ```typescript
 * const promisor = createPromisorRemote('origin', 'https://example.com/repo', 'blob:none')
 * const config = generatePromisorConfig(promisor)
 * // [
 * //   ['remote.origin.promisor', 'true'],
 * //   ['remote.origin.partialCloneFilter', 'blob:none']
 * // ]
 * ```
 */
export function generatePromisorConfig(
  promisor: PromisorRemote
): Array<[string, string]> {
  const config: Array<[string, string]> = []

  if (promisor.isPromisor) {
    config.push([`remote.${promisor.name}.promisor`, 'true'])
  }

  if (promisor.filter) {
    config.push([`remote.${promisor.name}.partialCloneFilter`, promisor.filter])
  }

  return config
}

// ============================================================================
// Lazy Object Fetching
// ============================================================================

/**
 * Check if an object is missing and needs lazy fetching.
 *
 * @description
 * Determines if an object needs to be fetched from a promisor remote.
 *
 * @param oid - Object ID to check
 * @param store - Local object store
 * @returns true if object is missing and should be fetched
 */
export async function needsLazyFetch(
  oid: string,
  store: ObjectStore
): Promise<boolean> {
  return !(await store.hasObject(oid))
}

/**
 * Create a lazy fetch request.
 *
 * @description
 * Creates a request for fetching a filtered-out object from
 * a promisor remote.
 *
 * @param oid - Object ID to fetch
 * @param type - Optional object type hint
 * @param path - Optional path context
 * @returns Lazy fetch request
 *
 * @example
 * ```typescript
 * const request = createLazyFetchRequest('abc123...')
 * // Use this request to fetch from promisor remote
 * ```
 */
export function createLazyFetchRequest(
  oid: string,
  type?: 'blob' | 'tree' | 'commit' | 'tag',
  path?: string
): LazyFetchRequest {
  return {
    oid: oid.toLowerCase(),
    type,
    path,
  }
}

/**
 * Batch multiple lazy fetch requests.
 *
 * @description
 * Groups multiple lazy fetch requests for efficient batched fetching.
 *
 * @param requests - Individual fetch requests
 * @returns Array of object IDs to fetch
 */
export function batchLazyFetchRequests(
  requests: LazyFetchRequest[]
): string[] {
  const uniqueOids = new Set<string>()

  for (const req of requests) {
    uniqueOids.add(req.oid.toLowerCase())
  }

  return Array.from(uniqueOids)
}

// ============================================================================
// Filter Statistics
// ============================================================================

/**
 * Calculate filter statistics for a repository.
 *
 * @description
 * Estimates the impact of applying a filter to a set of objects.
 *
 * @param filter - Filter to evaluate
 * @param objects - Objects to analyze
 * @param store - Object store
 * @returns Statistics about filter impact
 */
export async function calculateFilterStats(
  filter: FilterSpec,
  objects: string[],
  store: ObjectStore
): Promise<FilterStats> {
  const result = await applyFilter(filter, objects, store)
  return result.stats
}

/**
 * Get a human-readable summary of filter impact.
 *
 * @param stats - Filter statistics
 * @returns Human-readable summary string
 *
 * @example
 * ```typescript
 * const summary = getFilterSummary(stats)
 * // 'Filtered 50 of 100 objects (50%), saving ~5.2 MB'
 * ```
 */
export function getFilterSummary(stats: FilterStats): string {
  const percentage = stats.totalObjects > 0
    ? Math.round((stats.filteredCount / stats.totalObjects) * 100)
    : 0

  const savedMB = stats.bytesSaved / (1024 * 1024)
  const savedStr = savedMB >= 1
    ? `${savedMB.toFixed(1)} MB`
    : `${(stats.bytesSaved / 1024).toFixed(1)} KB`

  return `Filtered ${stats.filteredCount} of ${stats.totalObjects} objects (${percentage}%), saving ~${savedStr}`
}
