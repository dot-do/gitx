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
import type { ObjectStore } from './upload-pack';
/**
 * Filter type enumeration.
 *
 * @description
 * Represents the different types of object filters supported by Git's
 * partial clone feature.
 */
export type FilterType = 'blob:none' | 'blob:limit' | 'tree:depth' | 'sparse:oid' | 'combine';
/**
 * Base filter specification interface.
 *
 * @description
 * Common properties shared by all filter specifications.
 */
export interface FilterSpecBase {
    /** The type of filter */
    type: FilterType;
    /** Original filter string for protocol communication */
    raw: string;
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
    type: 'blob:none';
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
    type: 'blob:limit';
    /** Size limit in bytes */
    limit: number;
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
    type: 'tree:depth';
    /** Maximum tree depth (0 = no trees) */
    depth: number;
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
    type: 'sparse:oid';
    /** OID of the blob containing sparse specification */
    oid: string;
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
    type: 'combine';
    /** Array of combined filters */
    filters: FilterSpec[];
}
/**
 * Union type for all filter specifications.
 */
export type FilterSpec = BlobNoneFilter | BlobLimitFilter | TreeDepthFilter | SparseOidFilter | CombineFilter;
/**
 * Options for partial clone operations.
 *
 * @description
 * Configuration options for initiating a partial clone.
 */
export interface PartialCloneOptions {
    /** Filter specification string */
    filter: string;
    /** URL of the repository to clone */
    url?: string;
    /** Destination path for the clone */
    destination?: string;
    /** Whether to track the remote as a promisor */
    promisorRemote?: boolean;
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
    name: string;
    /** URL of the remote */
    url: string;
    /** Filter specification used for partial clone */
    filter?: string;
    /** Whether this remote is a promisor */
    isPromisor: boolean;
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
    included: string[];
    /** Object SHAs filtered out (not in packfile) */
    filtered: string[];
    /** Statistics about filtering */
    stats: FilterStats;
}
/**
 * Statistics about filter application.
 */
export interface FilterStats {
    /** Total objects considered */
    totalObjects: number;
    /** Objects included after filtering */
    includedCount: number;
    /** Objects filtered out */
    filteredCount: number;
    /** Bytes saved by filtering (estimated) */
    bytesSaved: number;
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
    oid: string;
    /** Type of object (if known) */
    type?: 'blob' | 'tree' | 'commit' | 'tag';
    /** Path context (for sparse filter resolution) */
    path?: string;
}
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
export declare function parseFilterSpec(filterSpec: string): FilterSpec;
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
export declare function parseSize(sizeStr: string): number;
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
export declare function formatSize(bytes: number): string;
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
export declare function validateFilterSpec(filterSpec: string): {
    valid: boolean;
    error?: string;
};
/**
 * Check if a filter specification is supported.
 *
 * @description
 * Checks if the server supports the given filter type.
 *
 * @param filterSpec - Filter specification to check
 * @returns true if the filter is supported
 */
export declare function isFilterSupported(filterSpec: FilterSpec): boolean;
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
export declare function shouldFilterObject(filter: FilterSpec, objectType: 'blob' | 'tree' | 'commit' | 'tag', objectSize?: number, treePath?: string, treeDepth?: number): boolean;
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
export declare function applyFilter(filter: FilterSpec, objects: string[], store: ObjectStore): Promise<FilterResult>;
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
export declare function generateFilterLine(filter: FilterSpec): string;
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
export declare function parseFilterLine(line: string): FilterSpec | null;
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
export declare function createPromisorRemote(name: string, url: string, filter?: string): PromisorRemote;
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
export declare function generatePromisorConfig(promisor: PromisorRemote): Array<[string, string]>;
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
export declare function needsLazyFetch(oid: string, store: ObjectStore): Promise<boolean>;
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
export declare function createLazyFetchRequest(oid: string, type?: 'blob' | 'tree' | 'commit' | 'tag', path?: string): LazyFetchRequest;
/**
 * Batch multiple lazy fetch requests.
 *
 * @description
 * Groups multiple lazy fetch requests for efficient batched fetching.
 *
 * @param requests - Individual fetch requests
 * @returns Array of object IDs to fetch
 */
export declare function batchLazyFetchRequests(requests: LazyFetchRequest[]): string[];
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
export declare function calculateFilterStats(filter: FilterSpec, objects: string[], store: ObjectStore): Promise<FilterStats>;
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
export declare function getFilterSummary(stats: FilterStats): string;
//# sourceMappingURL=partial-clone.d.ts.map