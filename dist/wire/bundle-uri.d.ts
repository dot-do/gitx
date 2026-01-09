/**
 * @fileoverview Git Bundle URI Support for Protocol v2
 *
 * This module implements the Git Bundle URI protocol extension, which allows
 * servers to advertise pre-packaged bundle files for optimized cloning.
 * Bundle URIs provide significant performance improvements for large repositories
 * by allowing clients to prefetch objects from HTTP-hosted bundles before
 * performing incremental fetch operations.
 *
 * @module wire/bundle-uri
 *
 * ## Overview
 *
 * Bundle URI support enables:
 * - CDN-hosted pre-packaged bundles for large repositories
 * - Reduced server load during clone operations
 * - Incremental updates via creation tokens
 * - Geographic distribution of repository data
 *
 * ## Protocol v2 Integration
 *
 * The bundle-uri capability is advertised in protocol v2 handshake:
 * ```
 * version 2
 * agent=git/2.40.0
 * bundle-uri
 * ...
 * ```
 *
 * Clients request bundle list via the bundle-uri command:
 * ```
 * command=bundle-uri
 * 0001
 * 0000
 * ```
 *
 * Server responds with a bundle list in key-value format:
 * ```
 * [bundle]
 *   version = 1
 *   mode = all|any
 *
 * [bundle "bundle-1"]
 *   uri = https://cdn.example.com/bundle-1.bundle
 *   creationToken = 12345
 * ```
 *
 * ## Bundle List Modes
 *
 * - **all**: Client should download all bundles in the list
 * - **any**: Client should download any single bundle that works
 *
 * @see {@link https://git-scm.com/docs/bundle-uri} Git Bundle URI Documentation
 * @see {@link https://git-scm.com/docs/protocol-v2#_bundle_uri} Protocol v2 bundle-uri command
 *
 * @example Basic usage
 * ```typescript
 * import {
 *   parseBundleList,
 *   formatBundleList,
 *   fetchBundleList,
 *   downloadBundle,
 *   verifyBundle
 * } from './wire/bundle-uri'
 *
 * // Parse server's bundle list
 * const list = parseBundleList(serverResponse)
 *
 * // Download and apply bundles
 * for (const bundle of list.bundles) {
 *   const data = await downloadBundle(bundle.uri)
 *   if (verifyBundle(data)) {
 *     await applyBundle(store, data)
 *   }
 * }
 * ```
 */
/**
 * Bundle list mode determining how clients should process bundles.
 *
 * @description
 * - `all`: Client should download all bundles in the list (for incremental fetching)
 * - `any`: Client should download any single working bundle (for redundancy/CDN distribution)
 */
export type BundleListMode = 'all' | 'any';
/**
 * Hash algorithm used by the bundle.
 */
export type BundleHashAlgorithm = 'sha1' | 'sha256';
/**
 * Heuristic used for bundle selection.
 *
 * @description
 * - `creationToken`: Select bundles based on creation timestamp tokens
 * - `location`: Select bundles based on geographic proximity
 */
export type BundleHeuristic = 'creationToken';
/**
 * Represents a single bundle entry in a bundle list.
 *
 * @description
 * Each bundle entry contains the URI to download the bundle from,
 * along with optional metadata for selection and verification.
 *
 * @example
 * ```typescript
 * const bundle: BundleEntry = {
 *   id: 'main-bundle',
 *   uri: 'https://cdn.example.com/repo.bundle',
 *   creationToken: 1704067200,
 *   filter: 'blob:none',
 *   requiresBundle: 'base-bundle'
 * }
 * ```
 */
export interface BundleEntry {
    /** Unique identifier for the bundle (from the section name) */
    id: string;
    /** URI to download the bundle from (HTTP/HTTPS) */
    uri: string;
    /**
     * Creation token for incremental fetching.
     * Higher values indicate newer bundles.
     * Clients can skip bundles with tokens <= their last known token.
     */
    creationToken?: number;
    /**
     * Filter specification if this is a partial clone bundle.
     * Uses the same syntax as partial clone filter (e.g., 'blob:none').
     */
    filter?: string;
    /**
     * ID of another bundle that this bundle depends on.
     * Client must apply the required bundle first.
     */
    requiresBundle?: string;
    /**
     * Hash algorithm used in the bundle (default: sha1).
     */
    hashAlgorithm?: BundleHashAlgorithm;
}
/**
 * Represents a parsed bundle list from a server.
 *
 * @description
 * A bundle list contains metadata about available bundles and
 * the rules for selecting and downloading them.
 *
 * @example
 * ```typescript
 * const list: BundleList = {
 *   version: 1,
 *   mode: 'all',
 *   heuristic: 'creationToken',
 *   bundles: [
 *     { id: 'base', uri: 'https://cdn.example.com/base.bundle' },
 *     { id: 'incremental', uri: 'https://cdn.example.com/incr.bundle', creationToken: 12345 }
 *   ]
 * }
 * ```
 */
export interface BundleList {
    /** Bundle list format version (currently always 1) */
    version: number;
    /** Mode determining how to process bundles (all or any) */
    mode: BundleListMode;
    /**
     * Heuristic for bundle selection.
     * When set to 'creationToken', bundles are ordered by their creation token.
     */
    heuristic?: BundleHeuristic;
    /** Array of available bundles */
    bundles: BundleEntry[];
}
/**
 * Options for building a bundle-uri command request.
 */
export interface BundleUriRequestOptions {
    /** Client agent string */
    clientAgent?: string;
}
/**
 * Result of downloading a bundle.
 */
export interface BundleDownloadResult {
    /** Whether the download succeeded */
    success: boolean;
    /** The bundle data if successful */
    data?: Uint8Array;
    /** Error message if failed */
    error?: string;
    /** HTTP status code */
    statusCode?: number;
    /** Content-Type header from response */
    contentType?: string;
}
/**
 * Bundle verification result.
 */
export interface BundleVerificationResult {
    /** Whether the bundle passed verification */
    valid: boolean;
    /** Error message if invalid */
    error?: string;
    /** Bundle signature (first 8 bytes should be "# v2 git bundle") */
    signature?: string;
    /** Prerequisites listed in bundle header */
    prerequisites?: string[];
    /** Refs included in the bundle */
    refs?: Array<{
        name: string;
        oid: string;
    }>;
}
/**
 * Options for fetching bundles.
 */
export interface BundleFetchOptions {
    /** Timeout in milliseconds */
    timeout?: number;
    /** Last known creation token (skip bundles <= this value) */
    lastCreationToken?: number;
    /** Maximum number of bundles to download */
    maxBundles?: number;
    /** Custom fetch function for HTTP requests */
    fetcher?: (url: string, options?: RequestInit) => Promise<Response>;
}
/**
 * State tracked during bundle application.
 */
export interface BundleApplicationState {
    /** IDs of successfully applied bundles */
    appliedBundles: string[];
    /** Highest creation token seen */
    lastCreationToken?: number;
    /** Total bytes downloaded */
    bytesDownloaded: number;
    /** Number of objects unpacked */
    objectsUnpacked: number;
}
/** Bundle file signature (first bytes of a v2 git bundle) */
export declare const BUNDLE_SIGNATURE = "# v2 git bundle\n";
/** Bundle file signature as bytes */
export declare const BUNDLE_SIGNATURE_BYTES: Uint8Array<ArrayBufferLike>;
/** Bundle file signature for v3 (SHA-256) bundles */
export declare const BUNDLE_V3_SIGNATURE = "# v3 git bundle\n";
/** Content-Type for bundle files */
export declare const BUNDLE_CONTENT_TYPE = "application/x-git-bundle";
/** Default timeout for bundle downloads (30 seconds) */
export declare const DEFAULT_BUNDLE_TIMEOUT = 30000;
/** Maximum bundle size to download (1GB) */
export declare const MAX_BUNDLE_SIZE: number;
/**
 * Parse a bundle list from server response.
 *
 * @description
 * Parses the INI-style bundle list format returned by the bundle-uri command.
 * The format uses sections for the global config and each bundle entry.
 *
 * Bundle list format:
 * ```
 * [bundle]
 *   version = 1
 *   mode = all
 *   heuristic = creationToken
 *
 * [bundle "bundle-id"]
 *   uri = https://example.com/bundle.bundle
 *   creationToken = 12345
 * ```
 *
 * @param data - Raw bundle list data (string or pkt-line encoded)
 * @returns Parsed bundle list
 *
 * @throws {Error} If version is missing or invalid
 * @throws {Error} If mode is missing or invalid
 *
 * @example
 * ```typescript
 * const response = await fetchBundleList(url)
 * const list = parseBundleList(response)
 *
 * console.log(`Mode: ${list.mode}`)
 * for (const bundle of list.bundles) {
 *   console.log(`Bundle: ${bundle.id} at ${bundle.uri}`)
 * }
 * ```
 */
export declare function parseBundleList(data: string | Uint8Array): BundleList;
/**
 * Format a bundle list for server response.
 *
 * @description
 * Serializes a BundleList into the INI-style format used by the bundle-uri command.
 *
 * @param list - Bundle list to format
 * @param usePktLine - Whether to encode as pkt-line (default: false)
 * @returns Formatted bundle list
 *
 * @example
 * ```typescript
 * const list: BundleList = {
 *   version: 1,
 *   mode: 'all',
 *   bundles: [
 *     { id: 'main', uri: 'https://cdn.example.com/main.bundle' }
 *   ]
 * }
 *
 * const response = formatBundleList(list, true)
 * // Returns pkt-line encoded bundle list
 * ```
 */
export declare function formatBundleList(list: BundleList, usePktLine?: boolean): string;
/**
 * Build a bundle-uri command request.
 *
 * @description
 * Constructs a protocol v2 bundle-uri command request to retrieve
 * the server's bundle list.
 *
 * Request format:
 * ```
 * command=bundle-uri
 * agent=client-agent
 * 0001
 * 0000
 * ```
 *
 * @param options - Request options
 * @returns Pkt-line formatted request
 *
 * @example
 * ```typescript
 * const request = buildBundleUriRequest({ clientAgent: 'gitx.do/1.0' })
 * // Send request to server
 * ```
 */
export declare function buildBundleUriRequest(options?: BundleUriRequestOptions): string;
/**
 * Parse a bundle-uri command response.
 *
 * @description
 * Parses the server's response to a bundle-uri command, which contains
 * the bundle list in pkt-line format.
 *
 * @param data - Raw response data
 * @returns Parsed bundle list
 *
 * @example
 * ```typescript
 * const response = await sendCommand(bundleUriRequest)
 * const list = parseBundleUriResponse(response)
 * ```
 */
export declare function parseBundleUriResponse(data: string | Uint8Array): BundleList;
/**
 * Download a bundle from a URI.
 *
 * @description
 * Fetches a bundle file from the given HTTP/HTTPS URI with proper
 * timeout handling and size validation.
 *
 * @param uri - Bundle URI to download from
 * @param options - Fetch options
 * @returns Download result with bundle data or error
 *
 * @example
 * ```typescript
 * const result = await downloadBundle('https://cdn.example.com/repo.bundle', {
 *   timeout: 60000
 * })
 *
 * if (result.success) {
 *   const verification = verifyBundle(result.data!)
 *   if (verification.valid) {
 *     await applyBundle(store, result.data!)
 *   }
 * }
 * ```
 */
export declare function downloadBundle(uri: string, options?: BundleFetchOptions): Promise<BundleDownloadResult>;
/**
 * Verify a bundle file's integrity and structure.
 *
 * @description
 * Validates a bundle file by checking:
 * - Bundle signature (# v2 git bundle or # v3 git bundle)
 * - Header format (prerequisites and refs)
 * - Basic structural integrity
 *
 * @param data - Bundle file data
 * @returns Verification result with parsed header info
 *
 * @example
 * ```typescript
 * const result = verifyBundle(bundleData)
 *
 * if (result.valid) {
 *   console.log(`Bundle has ${result.refs?.length} refs`)
 *   console.log(`Prerequisites: ${result.prerequisites?.join(', ')}`)
 * } else {
 *   console.error(`Invalid bundle: ${result.error}`)
 * }
 * ```
 */
export declare function verifyBundle(data: Uint8Array): BundleVerificationResult;
/**
 * Select bundles to download based on list mode and options.
 *
 * @description
 * Filters and orders bundles based on:
 * - Creation token (skip bundles <= lastCreationToken)
 * - Dependency ordering (required bundles first)
 * - Heuristic ordering (by creationToken if specified)
 *
 * @param list - Bundle list from server
 * @param options - Selection options
 * @returns Ordered array of bundles to download
 *
 * @example
 * ```typescript
 * const list = parseBundleList(response)
 * const toDownload = selectBundles(list, {
 *   lastCreationToken: 12345,
 *   maxBundles: 5
 * })
 *
 * for (const bundle of toDownload) {
 *   await downloadAndApply(bundle)
 * }
 * ```
 */
export declare function selectBundles(list: BundleList, options?: BundleFetchOptions): BundleEntry[];
/**
 * Resolve bundle dependencies using topological sort.
 *
 * @description
 * Orders bundles so that required bundles come before dependent bundles.
 *
 * @param bundles - Bundles to sort
 * @returns Dependency-ordered bundles
 */
export declare function resolveBundleDependencies(bundles: BundleEntry[]): BundleEntry[];
/**
 * Check if bundle-uri capability is advertised.
 *
 * @description
 * Checks the server's capability advertisement for bundle-uri support.
 *
 * @param capabilities - Server capability string or map
 * @returns true if bundle-uri is supported
 *
 * @example
 * ```typescript
 * if (supportsBundleUri(serverCapabilities)) {
 *   const request = buildBundleUriRequest()
 *   const response = await sendCommand(request)
 *   const list = parseBundleUriResponse(response)
 * }
 * ```
 */
export declare function supportsBundleUri(capabilities: string | Map<string, string | undefined> | string[]): boolean;
/**
 * Add bundle-uri to capability advertisement.
 *
 * @description
 * Adds the bundle-uri capability to a server's capability advertisement.
 * Used when setting up a server that supports bundle URIs.
 *
 * @param capabilities - Capability strings to augment
 * @returns Augmented capability strings
 *
 * @example
 * ```typescript
 * const caps = ['agent=gitx.do/1.0', 'ls-refs', 'fetch']
 * const withBundleUri = addBundleUriCapability(caps)
 * // ['agent=gitx.do/1.0', 'ls-refs', 'fetch', 'bundle-uri']
 * ```
 */
export declare function addBundleUriCapability(capabilities: string[]): string[];
/**
 * Create initial bundle application state.
 *
 * @returns Fresh application state
 */
export declare function createBundleApplicationState(): BundleApplicationState;
/**
 * Update application state after applying a bundle.
 *
 * @param state - Current state
 * @param bundle - Bundle that was applied
 * @param bytesDownloaded - Size of downloaded bundle
 * @param objectsUnpacked - Number of objects unpacked
 * @returns Updated state
 */
export declare function updateBundleApplicationState(state: BundleApplicationState, bundle: BundleEntry, bytesDownloaded: number, objectsUnpacked: number): BundleApplicationState;
/**
 * Parse bundle header to extract refs and prerequisites.
 *
 * @description
 * Extracts metadata from a bundle file header without processing the pack data.
 * Useful for checking prerequisites before applying.
 *
 * @param data - Bundle file data
 * @returns Parsed header or null if invalid
 */
export declare function parseBundleHeader(data: Uint8Array): {
    prerequisites: string[];
    refs: Array<{
        name: string;
        oid: string;
    }>;
} | null;
/**
 * Check if all prerequisites are available.
 *
 * @description
 * Verifies that all commit SHAs required by a bundle exist in the store.
 *
 * @param prerequisites - SHA list from bundle header
 * @param hasObject - Function to check if object exists
 * @returns Array of missing prerequisites (empty if all present)
 */
export declare function checkPrerequisites(prerequisites: string[], hasObject: (sha: string) => Promise<boolean>): Promise<string[]>;
/**
 * JSON format for bundle lists (used by some implementations).
 */
export interface JsonBundleList {
    version: number;
    mode: BundleListMode;
    heuristic?: BundleHeuristic;
    bundles: Array<{
        id: string;
        uri: string;
        creationToken?: number;
        filter?: string;
        requiresBundle?: string;
        hashAlgorithm?: BundleHashAlgorithm;
    }>;
}
/**
 * Parse a JSON-formatted bundle list.
 *
 * @param json - JSON string or object
 * @returns Parsed bundle list
 */
export declare function parseBundleListJson(json: string | JsonBundleList): BundleList;
/**
 * Format a bundle list as JSON.
 *
 * @param list - Bundle list to format
 * @returns JSON string
 */
export declare function formatBundleListJson(list: BundleList): string;
//# sourceMappingURL=bundle-uri.d.ts.map