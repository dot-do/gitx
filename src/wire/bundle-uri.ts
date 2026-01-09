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

import { encodePktLine, pktLineStream, FLUSH_PKT, DELIM_PKT } from './pkt-line'

// ============================================================================
// Types and Interfaces
// ============================================================================

/**
 * Bundle list mode determining how clients should process bundles.
 *
 * @description
 * - `all`: Client should download all bundles in the list (for incremental fetching)
 * - `any`: Client should download any single working bundle (for redundancy/CDN distribution)
 */
export type BundleListMode = 'all' | 'any'

/**
 * Hash algorithm used by the bundle.
 */
export type BundleHashAlgorithm = 'sha1' | 'sha256'

/**
 * Heuristic used for bundle selection.
 *
 * @description
 * - `creationToken`: Select bundles based on creation timestamp tokens
 * - `location`: Select bundles based on geographic proximity
 */
export type BundleHeuristic = 'creationToken'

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
  id: string

  /** URI to download the bundle from (HTTP/HTTPS) */
  uri: string

  /**
   * Creation token for incremental fetching.
   * Higher values indicate newer bundles.
   * Clients can skip bundles with tokens <= their last known token.
   */
  creationToken?: number

  /**
   * Filter specification if this is a partial clone bundle.
   * Uses the same syntax as partial clone filter (e.g., 'blob:none').
   */
  filter?: string

  /**
   * ID of another bundle that this bundle depends on.
   * Client must apply the required bundle first.
   */
  requiresBundle?: string

  /**
   * Hash algorithm used in the bundle (default: sha1).
   */
  hashAlgorithm?: BundleHashAlgorithm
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
  version: number

  /** Mode determining how to process bundles (all or any) */
  mode: BundleListMode

  /**
   * Heuristic for bundle selection.
   * When set to 'creationToken', bundles are ordered by their creation token.
   */
  heuristic?: BundleHeuristic

  /** Array of available bundles */
  bundles: BundleEntry[]
}

/**
 * Options for building a bundle-uri command request.
 */
export interface BundleUriRequestOptions {
  /** Client agent string */
  clientAgent?: string
}

/**
 * Result of downloading a bundle.
 */
export interface BundleDownloadResult {
  /** Whether the download succeeded */
  success: boolean

  /** The bundle data if successful */
  data?: Uint8Array

  /** Error message if failed */
  error?: string

  /** HTTP status code */
  statusCode?: number

  /** Content-Type header from response */
  contentType?: string
}

/**
 * Bundle verification result.
 */
export interface BundleVerificationResult {
  /** Whether the bundle passed verification */
  valid: boolean

  /** Error message if invalid */
  error?: string

  /** Bundle signature (first 8 bytes should be "# v2 git bundle") */
  signature?: string

  /** Prerequisites listed in bundle header */
  prerequisites?: string[]

  /** Refs included in the bundle */
  refs?: Array<{ name: string; oid: string }>
}

/**
 * Options for fetching bundles.
 */
export interface BundleFetchOptions {
  /** Timeout in milliseconds */
  timeout?: number

  /** Last known creation token (skip bundles <= this value) */
  lastCreationToken?: number

  /** Maximum number of bundles to download */
  maxBundles?: number

  /** Custom fetch function for HTTP requests */
  fetcher?: (url: string, options?: RequestInit) => Promise<Response>
}

/**
 * State tracked during bundle application.
 */
export interface BundleApplicationState {
  /** IDs of successfully applied bundles */
  appliedBundles: string[]

  /** Highest creation token seen */
  lastCreationToken?: number

  /** Total bytes downloaded */
  bytesDownloaded: number

  /** Number of objects unpacked */
  objectsUnpacked: number
}

// ============================================================================
// Constants
// ============================================================================

/** Bundle file signature (first bytes of a v2 git bundle) */
export const BUNDLE_SIGNATURE = '# v2 git bundle\n'

/** Bundle file signature as bytes */
export const BUNDLE_SIGNATURE_BYTES = new TextEncoder().encode(BUNDLE_SIGNATURE)

/** Bundle file signature for v3 (SHA-256) bundles */
export const BUNDLE_V3_SIGNATURE = '# v3 git bundle\n'

/** Content-Type for bundle files */
export const BUNDLE_CONTENT_TYPE = 'application/x-git-bundle'

/** Default timeout for bundle downloads (30 seconds) */
export const DEFAULT_BUNDLE_TIMEOUT = 30000

/** Maximum bundle size to download (1GB) */
export const MAX_BUNDLE_SIZE = 1024 * 1024 * 1024

// ============================================================================
// Bundle List Parsing
// ============================================================================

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
export function parseBundleList(data: string | Uint8Array): BundleList {
  const text = typeof data === 'string' ? data : new TextDecoder().decode(data)

  // If pkt-line encoded, extract the content
  let content = text
  if (text.match(/^[0-9a-f]{4}/)) {
    const { packets } = pktLineStream(text)
    const lines: string[] = []
    for (const packet of packets) {
      if (packet.type === 'flush' || packet.type === 'delim') continue
      if (packet.data) {
        lines.push(packet.data)
      }
    }
    content = lines.join('')
  }

  // Parse INI-style format
  const list: BundleList = {
    version: 0,
    mode: 'all',
    bundles: [],
  }

  let currentBundle: BundleEntry | null = null
  const lines = content.split('\n')

  for (const line of lines) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue

    // Section header: [bundle] or [bundle "id"]
    const sectionMatch = trimmed.match(/^\[bundle(?:\s+"([^"]+)")?\]$/)
    if (sectionMatch) {
      // Save previous bundle if any
      if (currentBundle) {
        list.bundles.push(currentBundle)
      }

      if (sectionMatch[1]) {
        // Named bundle section
        currentBundle = {
          id: sectionMatch[1],
          uri: '',
        }
      } else {
        // Global bundle section
        currentBundle = null
      }
      continue
    }

    // Key-value pair
    const kvMatch = trimmed.match(/^(\w+)\s*=\s*(.+)$/)
    if (kvMatch) {
      const [, key, value] = kvMatch

      if (currentBundle === null) {
        // Global bundle settings
        switch (key.toLowerCase()) {
          case 'version':
            list.version = parseInt(value, 10)
            break
          case 'mode':
            if (value === 'all' || value === 'any') {
              list.mode = value
            }
            break
          case 'heuristic':
            if (value === 'creationToken') {
              list.heuristic = value
            }
            break
        }
      } else {
        // Bundle-specific settings
        switch (key.toLowerCase()) {
          case 'uri':
            currentBundle.uri = value
            break
          case 'creationtoken':
            currentBundle.creationToken = parseInt(value, 10)
            break
          case 'filter':
            currentBundle.filter = value
            break
          case 'requiresbundle':
            currentBundle.requiresBundle = value
            break
          case 'hashalgorithm':
            if (value === 'sha1' || value === 'sha256') {
              currentBundle.hashAlgorithm = value
            }
            break
        }
      }
    }
  }

  // Save last bundle if any
  if (currentBundle && currentBundle.uri) {
    list.bundles.push(currentBundle)
  }

  // Validate required fields
  if (list.version === 0) {
    throw new Error('Bundle list missing required version field')
  }

  return list
}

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
export function formatBundleList(list: BundleList, usePktLine: boolean = false): string {
  const lines: string[] = []

  // Global bundle section
  lines.push('[bundle]')
  lines.push(`\tversion = ${list.version}`)
  lines.push(`\tmode = ${list.mode}`)
  if (list.heuristic) {
    lines.push(`\theuristic = ${list.heuristic}`)
  }
  lines.push('')

  // Bundle entries
  for (const bundle of list.bundles) {
    lines.push(`[bundle "${bundle.id}"]`)
    lines.push(`\turi = ${bundle.uri}`)
    if (bundle.creationToken !== undefined) {
      lines.push(`\tcreationToken = ${bundle.creationToken}`)
    }
    if (bundle.filter) {
      lines.push(`\tfilter = ${bundle.filter}`)
    }
    if (bundle.requiresBundle) {
      lines.push(`\trequiresBundle = ${bundle.requiresBundle}`)
    }
    if (bundle.hashAlgorithm) {
      lines.push(`\thashAlgorithm = ${bundle.hashAlgorithm}`)
    }
    lines.push('')
  }

  const content = lines.join('\n')

  if (usePktLine) {
    // Encode as pkt-line
    const pktLines: string[] = []
    for (const line of content.split('\n')) {
      if (line) {
        pktLines.push(encodePktLine(line + '\n') as string)
      }
    }
    pktLines.push(FLUSH_PKT)
    return pktLines.join('')
  }

  return content
}

// ============================================================================
// Bundle URI Protocol v2 Command
// ============================================================================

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
export function buildBundleUriRequest(options: BundleUriRequestOptions = {}): string {
  const lines: string[] = []

  // Command line
  lines.push(encodePktLine('command=bundle-uri\n') as string)

  // Agent capability
  if (options.clientAgent) {
    lines.push(encodePktLine(`agent=${options.clientAgent}\n`) as string)
  }

  // Delimiter before arguments (no arguments for bundle-uri)
  lines.push(DELIM_PKT)

  // Flush packet
  lines.push(FLUSH_PKT)

  return lines.join('')
}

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
export function parseBundleUriResponse(data: string | Uint8Array): BundleList {
  return parseBundleList(data)
}

// ============================================================================
// Bundle Download and Verification
// ============================================================================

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
export async function downloadBundle(
  uri: string,
  options: BundleFetchOptions = {}
): Promise<BundleDownloadResult> {
  const { timeout = DEFAULT_BUNDLE_TIMEOUT, fetcher = fetch } = options

  try {
    // Create abort controller for timeout
    const controller = new AbortController()
    const timeoutId = setTimeout(() => controller.abort(), timeout)

    const response = await fetcher(uri, {
      method: 'GET',
      signal: controller.signal,
      headers: {
        Accept: BUNDLE_CONTENT_TYPE,
      },
    })

    clearTimeout(timeoutId)

    if (!response.ok) {
      return {
        success: false,
        error: `HTTP ${response.status}: ${response.statusText}`,
        statusCode: response.status,
      }
    }

    // Check content length
    const contentLength = response.headers.get('content-length')
    if (contentLength && parseInt(contentLength, 10) > MAX_BUNDLE_SIZE) {
      return {
        success: false,
        error: `Bundle too large: ${contentLength} bytes exceeds maximum ${MAX_BUNDLE_SIZE}`,
        statusCode: response.status,
      }
    }

    const data = new Uint8Array(await response.arrayBuffer())

    return {
      success: true,
      data,
      statusCode: response.status,
      contentType: response.headers.get('content-type') || undefined,
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error'
    return {
      success: false,
      error: message.includes('abort') ? 'Download timeout' : message,
    }
  }
}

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
export function verifyBundle(data: Uint8Array): BundleVerificationResult {
  // Check minimum size
  if (data.length < BUNDLE_SIGNATURE_BYTES.length) {
    return {
      valid: false,
      error: 'Bundle too small to contain valid header',
    }
  }

  // Check signature
  const signatureBytes = data.slice(0, BUNDLE_SIGNATURE_BYTES.length)
  const signature = new TextDecoder().decode(signatureBytes)

  const isV2 = signature === BUNDLE_SIGNATURE
  const isV3 = signature === BUNDLE_V3_SIGNATURE

  if (!isV2 && !isV3) {
    return {
      valid: false,
      error: 'Invalid bundle signature',
      signature: signature.replace(/\n/g, '\\n'),
    }
  }

  // Parse header (up to the blank line before pack data)
  const text = new TextDecoder().decode(data)
  const headerEndIndex = text.indexOf('\n\n')

  if (headerEndIndex === -1) {
    return {
      valid: false,
      error: 'Missing header terminator',
      signature,
    }
  }

  const header = text.slice(BUNDLE_SIGNATURE.length, headerEndIndex)
  const lines = header.split('\n')

  const prerequisites: string[] = []
  const refs: Array<{ name: string; oid: string }> = []

  for (const line of lines) {
    if (!line.trim()) continue

    // Prerequisites start with -
    if (line.startsWith('-')) {
      const sha = line.slice(1).trim().split(' ')[0]
      if (sha && /^[0-9a-f]{40,64}$/i.test(sha)) {
        prerequisites.push(sha.toLowerCase())
      }
    } else {
      // Refs: <sha> <refname>
      const match = line.match(/^([0-9a-f]{40,64})\s+(.+)$/i)
      if (match) {
        refs.push({
          oid: match[1].toLowerCase(),
          name: match[2],
        })
      }
    }
  }

  // Bundles must have at least one ref
  if (refs.length === 0) {
    return {
      valid: false,
      error: 'Bundle contains no refs',
      signature,
      prerequisites,
    }
  }

  return {
    valid: true,
    signature,
    prerequisites,
    refs,
  }
}

// ============================================================================
// Bundle Selection and Prioritization
// ============================================================================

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
export function selectBundles(
  list: BundleList,
  options: BundleFetchOptions = {}
): BundleEntry[] {
  const { lastCreationToken, maxBundles } = options

  let bundles = [...list.bundles]

  // Filter by creation token
  if (lastCreationToken !== undefined && list.heuristic === 'creationToken') {
    bundles = bundles.filter(
      b => b.creationToken === undefined || b.creationToken > lastCreationToken
    )
  }

  // Sort by creation token if heuristic is set
  if (list.heuristic === 'creationToken') {
    bundles.sort((a, b) => {
      const tokenA = a.creationToken ?? 0
      const tokenB = b.creationToken ?? 0
      return tokenA - tokenB // Oldest first
    })
  }

  // Resolve dependencies (topological sort)
  bundles = resolveBundleDependencies(bundles)

  // Limit number of bundles
  if (maxBundles !== undefined && bundles.length > maxBundles) {
    bundles = bundles.slice(0, maxBundles)
  }

  // For 'any' mode, just return the first bundle
  if (list.mode === 'any' && bundles.length > 0) {
    return [bundles[0]]
  }

  return bundles
}

/**
 * Resolve bundle dependencies using topological sort.
 *
 * @description
 * Orders bundles so that required bundles come before dependent bundles.
 *
 * @param bundles - Bundles to sort
 * @returns Dependency-ordered bundles
 */
export function resolveBundleDependencies(bundles: BundleEntry[]): BundleEntry[] {
  const bundleMap = new Map<string, BundleEntry>()
  for (const bundle of bundles) {
    bundleMap.set(bundle.id, bundle)
  }

  const result: BundleEntry[] = []
  const visited = new Set<string>()
  const visiting = new Set<string>()

  function visit(bundle: BundleEntry): void {
    if (visited.has(bundle.id)) return
    if (visiting.has(bundle.id)) {
      // Circular dependency - skip
      return
    }

    visiting.add(bundle.id)

    // Visit required bundle first
    if (bundle.requiresBundle) {
      const required = bundleMap.get(bundle.requiresBundle)
      if (required) {
        visit(required)
      }
    }

    visiting.delete(bundle.id)
    visited.add(bundle.id)
    result.push(bundle)
  }

  for (const bundle of bundles) {
    visit(bundle)
  }

  return result
}

// ============================================================================
// Capability Negotiation
// ============================================================================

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
export function supportsBundleUri(
  capabilities: string | Map<string, string | undefined> | string[]
): boolean {
  if (typeof capabilities === 'string') {
    return capabilities.includes('bundle-uri')
  }

  if (Array.isArray(capabilities)) {
    return capabilities.includes('bundle-uri')
  }

  if (capabilities instanceof Map) {
    return capabilities.has('bundle-uri')
  }

  return false
}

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
export function addBundleUriCapability(capabilities: string[]): string[] {
  if (!capabilities.includes('bundle-uri')) {
    return [...capabilities, 'bundle-uri']
  }
  return capabilities
}

// ============================================================================
// Bundle Application State Management
// ============================================================================

/**
 * Create initial bundle application state.
 *
 * @returns Fresh application state
 */
export function createBundleApplicationState(): BundleApplicationState {
  return {
    appliedBundles: [],
    bytesDownloaded: 0,
    objectsUnpacked: 0,
  }
}

/**
 * Update application state after applying a bundle.
 *
 * @param state - Current state
 * @param bundle - Bundle that was applied
 * @param bytesDownloaded - Size of downloaded bundle
 * @param objectsUnpacked - Number of objects unpacked
 * @returns Updated state
 */
export function updateBundleApplicationState(
  state: BundleApplicationState,
  bundle: BundleEntry,
  bytesDownloaded: number,
  objectsUnpacked: number
): BundleApplicationState {
  return {
    appliedBundles: [...state.appliedBundles, bundle.id],
    lastCreationToken:
      bundle.creationToken !== undefined
        ? Math.max(state.lastCreationToken ?? 0, bundle.creationToken)
        : state.lastCreationToken,
    bytesDownloaded: state.bytesDownloaded + bytesDownloaded,
    objectsUnpacked: state.objectsUnpacked + objectsUnpacked,
  }
}

// ============================================================================
// Bundle Header Parsing
// ============================================================================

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
export function parseBundleHeader(
  data: Uint8Array
): { prerequisites: string[]; refs: Array<{ name: string; oid: string }> } | null {
  const verification = verifyBundle(data)
  if (!verification.valid) {
    return null
  }

  return {
    prerequisites: verification.prerequisites || [],
    refs: verification.refs || [],
  }
}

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
export async function checkPrerequisites(
  prerequisites: string[],
  hasObject: (sha: string) => Promise<boolean>
): Promise<string[]> {
  const missing: string[] = []

  for (const sha of prerequisites) {
    const exists = await hasObject(sha)
    if (!exists) {
      missing.push(sha)
    }
  }

  return missing
}

// ============================================================================
// JSON Bundle List Format (Alternative)
// ============================================================================

/**
 * JSON format for bundle lists (used by some implementations).
 */
export interface JsonBundleList {
  version: number
  mode: BundleListMode
  heuristic?: BundleHeuristic
  bundles: Array<{
    id: string
    uri: string
    creationToken?: number
    filter?: string
    requiresBundle?: string
    hashAlgorithm?: BundleHashAlgorithm
  }>
}

/**
 * Parse a JSON-formatted bundle list.
 *
 * @param json - JSON string or object
 * @returns Parsed bundle list
 */
export function parseBundleListJson(json: string | JsonBundleList): BundleList {
  const obj = typeof json === 'string' ? JSON.parse(json) : json

  return {
    version: obj.version,
    mode: obj.mode,
    heuristic: obj.heuristic,
    bundles: obj.bundles.map((b: JsonBundleList['bundles'][0]) => ({
      id: b.id,
      uri: b.uri,
      creationToken: b.creationToken,
      filter: b.filter,
      requiresBundle: b.requiresBundle,
      hashAlgorithm: b.hashAlgorithm,
    })),
  }
}

/**
 * Format a bundle list as JSON.
 *
 * @param list - Bundle list to format
 * @returns JSON string
 */
export function formatBundleListJson(list: BundleList): string {
  const json: JsonBundleList = {
    version: list.version,
    mode: list.mode,
    bundles: list.bundles.map(b => ({
      id: b.id,
      uri: b.uri,
      ...(b.creationToken !== undefined && { creationToken: b.creationToken }),
      ...(b.filter && { filter: b.filter }),
      ...(b.requiresBundle && { requiresBundle: b.requiresBundle }),
      ...(b.hashAlgorithm && { hashAlgorithm: b.hashAlgorithm }),
    })),
  }

  if (list.heuristic) {
    json.heuristic = list.heuristic
  }

  return JSON.stringify(json, null, 2)
}
