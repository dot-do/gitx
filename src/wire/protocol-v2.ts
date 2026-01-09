/**
 * @fileoverview Git Protocol v2 Implementation
 *
 * This module implements Git protocol v2, the modern wire protocol for Git operations.
 * Protocol v2 provides improved performance and extensibility over protocol v1 through:
 *
 * - Command-based request/response model
 * - Better capability advertisement
 * - Server-side filtering and sparse checkout support
 * - Improved packfile negotiation
 *
 * @module wire/protocol-v2
 *
 * ## Protocol Overview
 *
 * Protocol v2 uses a command-based model where the client sends commands
 * and the server responds. The main commands are:
 *
 * - **ls-refs**: List references with server-side filtering
 * - **fetch**: Fetch objects with improved negotiation
 * - **object-info**: Query object information without fetching
 *
 * ## Capability Advertisement
 *
 * Unlike v1 where capabilities are attached to the first ref line, v2 advertises
 * capabilities in a separate handshake phase with line-by-line format:
 *
 * ```
 * version 2
 * agent=git/2.40.0
 * ls-refs
 * fetch=shallow wait-for-done filter
 * server-option
 * object-format=sha1
 * ```
 *
 * @see {@link https://git-scm.com/docs/protocol-v2} Git Protocol v2 Specification
 *
 * @example Basic protocol v2 fetch
 * ```typescript
 * import {
 *   createV2Session,
 *   handleV2InfoRefs,
 *   handleV2LsRefs,
 *   handleV2Fetch
 * } from './wire/protocol-v2'
 *
 * // Create session and handle capability advertisement
 * const session = createV2Session('my-repo')
 * const caps = await handleV2InfoRefs(store, session)
 *
 * // List refs with filtering
 * const refs = await handleV2LsRefs(session, store, {
 *   refPrefix: ['refs/heads/'],
 *   peel: true,
 *   symrefs: true
 * })
 *
 * // Fetch objects
 * const pack = await handleV2Fetch(session, store, {
 *   wants: ['abc123...'],
 *   haves: ['def456...'],
 *   done: true
 * })
 * ```
 */

import type { ObjectType } from '../types/objects'
import { encodePktLine, FLUSH_PKT, DELIM_PKT, pktLineStream } from './pkt-line'
import type { CapabilityEntry, ServerCapabilitiesV2 } from './capabilities'

// ============================================================================
// Types and Interfaces
// ============================================================================

/**
 * Protocol v2 commands.
 *
 * @description
 * The available commands in Git protocol v2:
 * - `ls-refs`: List references with server-side filtering
 * - `fetch`: Fetch objects with improved negotiation
 * - `server-option`: Pass server-specific options
 * - `object-info`: Query object information (optional)
 */
export type ProtocolV2Command = 'ls-refs' | 'fetch' | 'server-option' | 'object-info'

/**
 * Reference with optional peeled value and symref target.
 *
 * @description
 * Represents a Git reference in protocol v2 format, which can include
 * additional metadata like the peeled value (for tags) and symref target.
 *
 * @example
 * ```typescript
 * const branch: V2Ref = {
 *   name: 'refs/heads/main',
 *   oid: 'abc123...'
 * }
 *
 * const head: V2Ref = {
 *   name: 'HEAD',
 *   oid: 'abc123...',
 *   symrefTarget: 'refs/heads/main'
 * }
 *
 * const tag: V2Ref = {
 *   name: 'refs/tags/v1.0.0',
 *   oid: 'tag-oid...',
 *   peeled: 'commit-oid...'
 * }
 * ```
 */
export interface V2Ref {
  /** Full ref name (e.g., 'refs/heads/main', 'HEAD') */
  name: string
  /** SHA-1/SHA-256 hash of the object this ref points to */
  oid: string
  /** For annotated tags, the OID of the dereferenced object */
  peeled?: string
  /** For symbolic refs, the target ref name */
  symrefTarget?: string
}

/**
 * Protocol v2 server capabilities.
 *
 * @description
 * Capabilities advertised by the server in protocol v2 format.
 * Commands are listed with their sub-capabilities.
 *
 * @example
 * ```typescript
 * const caps: V2ServerCapabilities = {
 *   version: 2,
 *   agent: 'gitx.do/1.0',
 *   objectFormat: 'sha1',
 *   lsRefs: { symrefs: true, peel: true, unborn: true },
 *   fetch: {
 *     shallow: true,
 *     filter: true,
 *     waitForDone: true
 *   },
 *   serverOption: true
 * }
 * ```
 */
export interface V2ServerCapabilities {
  /** Protocol version (always 2) */
  version: 2
  /** Server agent identification */
  agent?: string
  /** Object hash format (sha1 or sha256) */
  objectFormat?: 'sha1' | 'sha256'
  /** Session ID for debugging/tracking */
  sessionId?: string
  /** ls-refs command sub-capabilities */
  lsRefs?: {
    /** Server can return unborn HEAD */
    unborn?: boolean
    /** Server can return peel information */
    peel?: boolean
    /** Server can return symref targets */
    symrefs?: boolean
  }
  /** fetch command sub-capabilities */
  fetch?: {
    /** Server supports shallow clone */
    shallow?: boolean
    /** Server supports partial clone filter */
    filter?: boolean
    /** Server supports deepen-relative */
    deepenRelative?: boolean
    /** Server supports deepen-since */
    deepenSince?: boolean
    /** Server supports deepen-not */
    deepenNot?: boolean
    /** Server waits for done before sending pack */
    waitForDone?: boolean
    /** Server supports packfile-uris */
    packfileUris?: boolean
    /** Server supports include-tag */
    includeTag?: boolean
    /** Server supports sideband-all */
    sidebandAll?: boolean
  }
  /** Server supports server-option command */
  serverOption?: boolean
  /** Server supports object-info command */
  objectInfo?: boolean
}

/**
 * Protocol v2 session state.
 *
 * @description
 * Maintains state across protocol v2 operations, including the negotiated
 * capabilities and session metadata.
 *
 * @example
 * ```typescript
 * const session = createV2Session('my-repo')
 * // session.capabilities populated during capability negotiation
 * ```
 */
export interface V2Session {
  /** Repository identifier */
  repoId: string
  /** Negotiated server capabilities */
  capabilities: V2ServerCapabilities
  /** Client agent string */
  clientAgent?: string
  /** Session ID (if provided by server) */
  sessionId?: string
}

/**
 * ls-refs command options.
 *
 * @description
 * Options for the ls-refs command to filter and format the ref list.
 *
 * @example
 * ```typescript
 * const options: LsRefsOptions = {
 *   refPrefix: ['refs/heads/', 'refs/tags/'],
 *   symrefs: true,
 *   peel: true
 * }
 *
 * const refs = await handleV2LsRefs(session, store, options)
 * ```
 */
export interface LsRefsOptions {
  /** Ref prefixes to filter by (e.g., 'refs/heads/') */
  refPrefix?: string[]
  /** Include symref target information */
  symrefs?: boolean
  /** Include peeled object OID for tags */
  peel?: boolean
  /** Include unborn HEAD in response */
  unborn?: boolean
}

/**
 * fetch command options.
 *
 * @description
 * Options for the protocol v2 fetch command.
 *
 * @example
 * ```typescript
 * const options: V2FetchOptions = {
 *   wants: ['abc123...'],
 *   haves: ['def456...'],
 *   done: true,
 *   thinPack: true,
 *   noProgress: false,
 *   includeTag: true
 * }
 *
 * const result = await handleV2Fetch(session, store, options)
 * ```
 */
export interface V2FetchOptions {
  /** Objects the client wants */
  wants: string[]
  /** Objects the client already has */
  haves?: string[]
  /** Whether client is done sending haves */
  done?: boolean
  /** Request thin pack */
  thinPack?: boolean
  /** Suppress progress messages */
  noProgress?: boolean
  /** Include tags pointing to requested objects */
  includeTag?: boolean
  /** Shallow clone depth */
  depth?: number
  /** Deepen since timestamp */
  deepenSince?: number
  /** Refs to not deepen past */
  deepenNot?: string[]
  /** Deepen relative to current shallow */
  deepenRelative?: boolean
  /** Filter specification for partial clone */
  filter?: string
  /** Use ofs-delta encoding */
  ofsDelta?: boolean
  /** Use sideband for progress */
  sideBand?: boolean
  /** Use sideband-64k for progress */
  sideBand64k?: boolean
}

/**
 * fetch command response.
 *
 * @description
 * Result of a protocol v2 fetch command.
 */
export interface V2FetchResponse {
  /** Whether negotiation is complete and pack is included */
  packfileIncluded: boolean
  /** ACKed common ancestors */
  acks: string[]
  /** NAK response (no common ancestors) */
  nak?: boolean
  /** Shallow boundary commits */
  shallows?: string[]
  /** Commits no longer at shallow boundary */
  unshallows?: string[]
  /** The packfile data (if ready) */
  packfile?: Uint8Array
  /** Whether more rounds of negotiation are needed */
  waitingForDone?: boolean
}

/**
 * Object store interface for protocol v2 operations.
 *
 * @description
 * Defines the methods required from an object store to support
 * protocol v2 operations.
 */
export interface V2ObjectStore {
  /**
   * Get an object by its SHA.
   * @param sha - The SHA-1 hash of the object
   * @returns The object type and data, or null if not found
   */
  getObject(sha: string): Promise<{ type: ObjectType; data: Uint8Array } | null>

  /**
   * Check if an object exists in the store.
   * @param sha - The SHA-1 hash to check
   * @returns true if the object exists
   */
  hasObject(sha: string): Promise<boolean>

  /**
   * Get all refs in the repository.
   * @returns Array of V2Ref objects
   */
  getRefs(): Promise<V2Ref[]>

  /**
   * Get HEAD ref information.
   * @returns HEAD ref with symref target if applicable
   */
  getHead(): Promise<V2Ref | null>

  /**
   * Get all objects reachable from a given SHA.
   * @param sha - Starting object SHA
   * @param depth - Optional depth limit
   * @returns Array of reachable object SHAs
   */
  getReachableObjects(sha: string, depth?: number): Promise<string[]>

  /**
   * Get the parent commit SHAs for a commit.
   * @param sha - The commit SHA
   * @returns Array of parent commit SHAs
   */
  getCommitParents(sha: string): Promise<string[]>
}

// ============================================================================
// Constants
// ============================================================================

const encoder = new TextEncoder()
const decoder = new TextDecoder()

/** SHA-1 regex for validation */
const SHA_REGEX = /^[0-9a-f]{40,64}$/i

/**
 * Default server capabilities for protocol v2.
 *
 * @description
 * A sensible set of capabilities for a protocol v2 server.
 */
export const DEFAULT_V2_SERVER_CAPABILITIES: V2ServerCapabilities = {
  version: 2,
  agent: 'gitx.do/1.0',
  objectFormat: 'sha1',
  lsRefs: {
    peel: true,
    symrefs: true,
    unborn: true,
  },
  fetch: {
    shallow: true,
    filter: true,
    waitForDone: true,
    includeTag: true,
  },
  serverOption: true,
}

// ============================================================================
// Session Management
// ============================================================================

/**
 * Create a new protocol v2 session.
 *
 * @description
 * Initializes a new session for protocol v2 operations.
 *
 * @param repoId - Repository identifier for logging/tracking
 * @param capabilities - Optional initial capabilities
 * @returns New V2Session object
 *
 * @example
 * ```typescript
 * const session = createV2Session('my-repo')
 * ```
 */
export function createV2Session(
  repoId: string,
  capabilities?: Partial<V2ServerCapabilities>
): V2Session {
  return {
    repoId,
    capabilities: {
      ...DEFAULT_V2_SERVER_CAPABILITIES,
      ...capabilities,
    },
  }
}

// ============================================================================
// Capability Advertisement
// ============================================================================

/**
 * Format protocol v2 capability advertisement.
 *
 * @description
 * Creates a pkt-line formatted capability advertisement for the
 * initial protocol v2 handshake. This is sent in response to
 * GET /info/refs?service=git-upload-pack with Git-Protocol: version=2.
 *
 * @param capabilities - Server capabilities to advertise
 * @returns Pkt-line formatted capability advertisement
 *
 * @example
 * ```typescript
 * const advertisement = formatV2CapabilityAdvertisement({
 *   version: 2,
 *   agent: 'gitx.do/1.0',
 *   lsRefs: { peel: true, symrefs: true },
 *   fetch: { shallow: true, filter: true }
 * })
 * // "000eversion 2\n0017agent=gitx.do/1.0\n..."
 * ```
 */
export function formatV2CapabilityAdvertisement(
  capabilities: V2ServerCapabilities
): string {
  const lines: string[] = []

  // Version line first (mandatory)
  lines.push(encodePktLine('version 2\n') as string)

  // Agent capability
  if (capabilities.agent) {
    lines.push(encodePktLine(`agent=${capabilities.agent}\n`) as string)
  }

  // ls-refs command with sub-capabilities
  if (capabilities.lsRefs) {
    const subCaps: string[] = []
    if (capabilities.lsRefs.unborn) subCaps.push('unborn')
    if (capabilities.lsRefs.peel) subCaps.push('peel')
    if (capabilities.lsRefs.symrefs) subCaps.push('symrefs')

    if (subCaps.length > 0) {
      lines.push(encodePktLine(`ls-refs=${subCaps.join(' ')}\n`) as string)
    } else {
      lines.push(encodePktLine('ls-refs\n') as string)
    }
  }

  // fetch command with sub-capabilities
  if (capabilities.fetch) {
    const subCaps: string[] = []
    if (capabilities.fetch.shallow) subCaps.push('shallow')
    if (capabilities.fetch.filter) subCaps.push('filter')
    if (capabilities.fetch.waitForDone) subCaps.push('wait-for-done')
    if (capabilities.fetch.includeTag) subCaps.push('include-tag')
    if (capabilities.fetch.deepenRelative) subCaps.push('deepen-relative')
    if (capabilities.fetch.deepenSince) subCaps.push('deepen-since')
    if (capabilities.fetch.deepenNot) subCaps.push('deepen-not')
    if (capabilities.fetch.packfileUris) subCaps.push('packfile-uris')
    if (capabilities.fetch.sidebandAll) subCaps.push('sideband-all')

    if (subCaps.length > 0) {
      lines.push(encodePktLine(`fetch=${subCaps.join(' ')}\n`) as string)
    } else {
      lines.push(encodePktLine('fetch\n') as string)
    }
  }

  // server-option command
  if (capabilities.serverOption) {
    lines.push(encodePktLine('server-option\n') as string)
  }

  // object-info command
  if (capabilities.objectInfo) {
    lines.push(encodePktLine('object-info\n') as string)
  }

  // object-format
  if (capabilities.objectFormat) {
    lines.push(encodePktLine(`object-format=${capabilities.objectFormat}\n`) as string)
  }

  // End with flush packet
  lines.push(FLUSH_PKT)

  return lines.join('')
}

/**
 * Parse protocol v2 capability advertisement.
 *
 * @description
 * Parses a protocol v2 capability advertisement from the server.
 *
 * @param data - Raw pkt-line formatted data
 * @returns Parsed server capabilities
 *
 * @throws {Error} If data doesn't start with "version 2"
 *
 * @example
 * ```typescript
 * const caps = parseV2CapabilityAdvertisement(
 *   '000eversion 2\n0017agent=git/2.40.0\n...'
 * )
 * // caps.version === 2
 * // caps.agent === 'git/2.40.0'
 * ```
 */
export function parseV2CapabilityAdvertisement(data: string): V2ServerCapabilities {
  const { packets } = pktLineStream(data)

  const caps: V2ServerCapabilities = {
    version: 2,
  }

  let foundVersion = false

  for (const packet of packets) {
    if (packet.type === 'flush' || packet.type === 'delim') {
      continue
    }
    if (!packet.data) continue

    // Trim trailing whitespace/newlines from the line
    const line = packet.data.replace(/[\r\n]+$/, '').trim()

    if (line === 'version 2') {
      foundVersion = true
      continue
    }

    // Parse capability=value or just capability
    const eqIndex = line.indexOf('=')
    if (eqIndex === -1) {
      // Simple capability (command)
      if (line === 'ls-refs') {
        caps.lsRefs = {}
      } else if (line === 'fetch') {
        caps.fetch = {}
      } else if (line === 'server-option') {
        caps.serverOption = true
      } else if (line === 'object-info') {
        caps.objectInfo = true
      }
    } else {
      const name = line.slice(0, eqIndex)
      // Trim the value to remove any trailing whitespace
      const value = line.slice(eqIndex + 1).trim()

      if (name === 'agent') {
        caps.agent = value
      } else if (name === 'object-format') {
        caps.objectFormat = value as 'sha1' | 'sha256'
      } else if (name === 'session-id') {
        caps.sessionId = value
      } else if (name === 'ls-refs') {
        caps.lsRefs = parseLsRefsSubCaps(value)
      } else if (name === 'fetch') {
        caps.fetch = parseFetchSubCaps(value)
      }
    }
  }

  if (!foundVersion) {
    throw new Error('Invalid protocol v2 advertisement: missing "version 2"')
  }

  return caps
}

/**
 * Parse ls-refs sub-capabilities.
 * @internal
 */
function parseLsRefsSubCaps(value: string): NonNullable<V2ServerCapabilities['lsRefs']> {
  const result: NonNullable<V2ServerCapabilities['lsRefs']> = {}
  const parts = value.split(/\s+/)

  for (const part of parts) {
    if (part === 'unborn') result.unborn = true
    else if (part === 'peel') result.peel = true
    else if (part === 'symrefs') result.symrefs = true
  }

  return result
}

/**
 * Parse fetch sub-capabilities.
 * @internal
 */
function parseFetchSubCaps(value: string): NonNullable<V2ServerCapabilities['fetch']> {
  const result: NonNullable<V2ServerCapabilities['fetch']> = {}
  const parts = value.split(/\s+/)

  for (const part of parts) {
    if (part === 'shallow') result.shallow = true
    else if (part === 'filter') result.filter = true
    else if (part === 'wait-for-done') result.waitForDone = true
    else if (part === 'include-tag') result.includeTag = true
    else if (part === 'deepen-relative') result.deepenRelative = true
    else if (part === 'deepen-since') result.deepenSince = true
    else if (part === 'deepen-not') result.deepenNot = true
    else if (part === 'packfile-uris') result.packfileUris = true
    else if (part === 'sideband-all') result.sidebandAll = true
  }

  return result
}

// ============================================================================
// ls-refs Command
// ============================================================================

/**
 * Parse ls-refs command request.
 *
 * @description
 * Parses a protocol v2 ls-refs command request from the client.
 *
 * Request format:
 * ```
 * command=ls-refs
 * agent=client-agent
 * 0001
 * peel
 * symrefs
 * ref-prefix refs/heads/
 * ref-prefix refs/tags/
 * 0000
 * ```
 *
 * @param data - Raw pkt-line formatted request
 * @returns Parsed ls-refs options
 *
 * @example
 * ```typescript
 * const options = parseLsRefsRequest(requestData)
 * // options.refPrefix === ['refs/heads/', 'refs/tags/']
 * // options.peel === true
 * ```
 */
export function parseLsRefsRequest(data: string | Uint8Array): LsRefsOptions {
  const str = typeof data === 'string' ? data : decoder.decode(data)
  const { packets } = pktLineStream(str)

  const options: LsRefsOptions = {
    refPrefix: [],
  }

  let inArguments = false

  for (const packet of packets) {
    if (packet.type === 'delim') {
      inArguments = true
      continue
    }
    if (packet.type === 'flush') {
      break
    }
    if (!packet.data) continue

    const line = packet.data.trim()

    // Skip command and capability lines before delimiter
    if (!inArguments) {
      if (line.startsWith('command=')) continue
      if (line.startsWith('agent=')) continue
      continue
    }

    // Parse arguments after delimiter
    if (line === 'peel') {
      options.peel = true
    } else if (line === 'symrefs') {
      options.symrefs = true
    } else if (line === 'unborn') {
      options.unborn = true
    } else if (line.startsWith('ref-prefix ')) {
      const prefix = line.slice(11)
      options.refPrefix!.push(prefix)
    }
  }

  return options
}

/**
 * Build ls-refs command request.
 *
 * @description
 * Constructs a protocol v2 ls-refs command request.
 *
 * @param options - ls-refs options
 * @param clientAgent - Client agent string
 * @returns Pkt-line formatted request
 *
 * @example
 * ```typescript
 * const request = buildLsRefsRequest({
 *   refPrefix: ['refs/heads/'],
 *   peel: true,
 *   symrefs: true
 * }, 'gitx.do/1.0')
 * ```
 */
export function buildLsRefsRequest(
  options: LsRefsOptions,
  clientAgent?: string
): string {
  const lines: string[] = []

  // Command line
  lines.push(encodePktLine('command=ls-refs\n') as string)

  // Agent capability
  if (clientAgent) {
    lines.push(encodePktLine(`agent=${clientAgent}\n`) as string)
  }

  // Delimiter before arguments
  lines.push(DELIM_PKT)

  // Arguments
  if (options.peel) {
    lines.push(encodePktLine('peel\n') as string)
  }
  if (options.symrefs) {
    lines.push(encodePktLine('symrefs\n') as string)
  }
  if (options.unborn) {
    lines.push(encodePktLine('unborn\n') as string)
  }
  if (options.refPrefix) {
    for (const prefix of options.refPrefix) {
      lines.push(encodePktLine(`ref-prefix ${prefix}\n`) as string)
    }
  }

  // Flush packet
  lines.push(FLUSH_PKT)

  return lines.join('')
}

/**
 * Handle ls-refs command.
 *
 * @description
 * Processes a protocol v2 ls-refs command and returns the filtered refs.
 *
 * @param session - Current V2 session
 * @param store - Object store to get refs from
 * @param options - ls-refs options from client
 * @returns Pkt-line formatted ref list
 *
 * @example
 * ```typescript
 * const response = await handleV2LsRefs(session, store, {
 *   refPrefix: ['refs/heads/'],
 *   peel: true,
 *   symrefs: true
 * })
 * ```
 */
export async function handleV2LsRefs(
  session: V2Session,
  store: V2ObjectStore,
  options: LsRefsOptions
): Promise<string> {
  const lines: string[] = []

  // Get all refs
  const allRefs = await store.getRefs()
  const head = await store.getHead()

  // Add HEAD if requested (unborn or regular)
  if (head) {
    const headLine = formatV2RefLine(head, options)
    lines.push(encodePktLine(headLine) as string)
  } else if (options.unborn && session.capabilities.lsRefs?.unborn) {
    // Unborn HEAD
    lines.push(encodePktLine('unborn HEAD symref-target:refs/heads/main\n') as string)
  }

  // Filter refs by prefix
  let filteredRefs = allRefs
  if (options.refPrefix && options.refPrefix.length > 0) {
    filteredRefs = allRefs.filter((ref) =>
      options.refPrefix!.some((prefix) => ref.name.startsWith(prefix))
    )
  }

  // Sort refs alphabetically
  filteredRefs.sort((a, b) => a.name.localeCompare(b.name))

  // Format each ref
  for (const ref of filteredRefs) {
    const refLine = formatV2RefLine(ref, options)
    lines.push(encodePktLine(refLine) as string)
  }

  // End with flush
  lines.push(FLUSH_PKT)

  return lines.join('')
}

/**
 * Format a single ref line for ls-refs response.
 * @internal
 */
function formatV2RefLine(ref: V2Ref, options: LsRefsOptions): string {
  let line = `${ref.oid} ${ref.name}`

  // Add peeled OID if requested and available
  if (options.peel && ref.peeled) {
    line += ` peeled:${ref.peeled}`
  }

  // Add symref target if requested and available
  if (options.symrefs && ref.symrefTarget) {
    line += ` symref-target:${ref.symrefTarget}`
  }

  return line + '\n'
}

/**
 * Parse ls-refs response.
 *
 * @description
 * Parses a protocol v2 ls-refs response from the server.
 *
 * @param data - Raw pkt-line formatted response
 * @returns Array of parsed refs
 *
 * @example
 * ```typescript
 * const refs = parseLsRefsResponse(responseData)
 * // refs = [{ name: 'refs/heads/main', oid: 'abc123...', ... }]
 * ```
 */
export function parseLsRefsResponse(data: string | Uint8Array): V2Ref[] {
  const str = typeof data === 'string' ? data : decoder.decode(data)
  const { packets } = pktLineStream(str)

  const refs: V2Ref[] = []

  for (const packet of packets) {
    if (packet.type === 'flush' || packet.type === 'delim') {
      break
    }
    if (!packet.data) continue

    const line = packet.data.trim()

    // Handle unborn HEAD
    if (line.startsWith('unborn ')) {
      const rest = line.slice(7)
      const parts = rest.split(' ')
      const ref: V2Ref = {
        name: parts[0],
        oid: '0'.repeat(40), // Unborn refs have no OID
      }

      // Parse attributes
      for (let i = 1; i < parts.length; i++) {
        const attr = parts[i]
        if (attr.startsWith('symref-target:')) {
          ref.symrefTarget = attr.slice(14)
        }
      }

      refs.push(ref)
      continue
    }

    // Parse regular ref line: <oid> <refname> [attrs...]
    const spaceIndex = line.indexOf(' ')
    if (spaceIndex === -1) continue

    const oid = line.slice(0, spaceIndex)
    if (!SHA_REGEX.test(oid)) continue

    const rest = line.slice(spaceIndex + 1)
    const parts = rest.split(' ')

    const ref: V2Ref = {
      name: parts[0],
      oid: oid.toLowerCase(),
    }

    // Parse attributes
    for (let i = 1; i < parts.length; i++) {
      const attr = parts[i]
      if (attr.startsWith('peeled:')) {
        ref.peeled = attr.slice(7).toLowerCase()
      } else if (attr.startsWith('symref-target:')) {
        ref.symrefTarget = attr.slice(14)
      }
    }

    refs.push(ref)
  }

  return refs
}

// ============================================================================
// fetch Command
// ============================================================================

/**
 * Parse fetch command request.
 *
 * @description
 * Parses a protocol v2 fetch command request from the client.
 *
 * Request format:
 * ```
 * command=fetch
 * agent=client-agent
 * 0001
 * thin-pack
 * ofs-delta
 * want <oid>
 * want <oid>
 * have <oid>
 * done
 * 0000
 * ```
 *
 * @param data - Raw pkt-line formatted request
 * @returns Parsed fetch options
 *
 * @example
 * ```typescript
 * const options = parseFetchRequest(requestData)
 * // options.wants === ['abc123...', 'def456...']
 * // options.done === true
 * ```
 */
export function parseFetchRequest(data: string | Uint8Array): V2FetchOptions {
  const str = typeof data === 'string' ? data : decoder.decode(data)
  const { packets } = pktLineStream(str)

  const options: V2FetchOptions = {
    wants: [],
    haves: [],
  }

  let inArguments = false

  for (const packet of packets) {
    if (packet.type === 'delim') {
      inArguments = true
      continue
    }
    if (packet.type === 'flush') {
      break
    }
    if (!packet.data) continue

    const line = packet.data.trim()

    // Skip command and capability lines before delimiter
    if (!inArguments) {
      if (line.startsWith('command=')) continue
      if (line.startsWith('agent=')) continue
      continue
    }

    // Parse arguments after delimiter
    if (line === 'thin-pack') {
      options.thinPack = true
    } else if (line === 'ofs-delta') {
      options.ofsDelta = true
    } else if (line === 'no-progress') {
      options.noProgress = true
    } else if (line === 'include-tag') {
      options.includeTag = true
    } else if (line === 'done') {
      options.done = true
    } else if (line === 'deepen-relative') {
      options.deepenRelative = true
    } else if (line === 'sideband-all') {
      options.sideBand64k = true
    } else if (line.startsWith('want ')) {
      const oid = line.slice(5).trim().toLowerCase()
      if (SHA_REGEX.test(oid)) {
        options.wants.push(oid)
      }
    } else if (line.startsWith('have ')) {
      const oid = line.slice(5).trim().toLowerCase()
      if (SHA_REGEX.test(oid)) {
        options.haves!.push(oid)
      }
    } else if (line.startsWith('deepen ')) {
      options.depth = parseInt(line.slice(7), 10)
    } else if (line.startsWith('deepen-since ')) {
      options.deepenSince = parseInt(line.slice(13), 10)
    } else if (line.startsWith('deepen-not ')) {
      if (!options.deepenNot) options.deepenNot = []
      options.deepenNot.push(line.slice(11))
    } else if (line.startsWith('filter ')) {
      options.filter = line.slice(7)
    }
  }

  return options
}

/**
 * Build fetch command request.
 *
 * @description
 * Constructs a protocol v2 fetch command request.
 *
 * @param options - fetch options
 * @param clientAgent - Client agent string
 * @returns Pkt-line formatted request
 *
 * @example
 * ```typescript
 * const request = buildFetchRequest({
 *   wants: ['abc123...'],
 *   haves: ['def456...'],
 *   done: true,
 *   thinPack: true
 * }, 'gitx.do/1.0')
 * ```
 */
export function buildV2FetchRequest(
  options: V2FetchOptions,
  clientAgent?: string
): string {
  const lines: string[] = []

  // Command line
  lines.push(encodePktLine('command=fetch\n') as string)

  // Agent capability
  if (clientAgent) {
    lines.push(encodePktLine(`agent=${clientAgent}\n`) as string)
  }

  // Delimiter before arguments
  lines.push(DELIM_PKT)

  // Capabilities/options
  if (options.thinPack) {
    lines.push(encodePktLine('thin-pack\n') as string)
  }
  if (options.ofsDelta) {
    lines.push(encodePktLine('ofs-delta\n') as string)
  }
  if (options.noProgress) {
    lines.push(encodePktLine('no-progress\n') as string)
  }
  if (options.includeTag) {
    lines.push(encodePktLine('include-tag\n') as string)
  }
  if (options.sideBand64k) {
    lines.push(encodePktLine('sideband-all\n') as string)
  }

  // Shallow options
  if (options.depth !== undefined) {
    lines.push(encodePktLine(`deepen ${options.depth}\n`) as string)
  }
  if (options.deepenSince !== undefined) {
    lines.push(encodePktLine(`deepen-since ${options.deepenSince}\n`) as string)
  }
  if (options.deepenRelative) {
    lines.push(encodePktLine('deepen-relative\n') as string)
  }
  if (options.deepenNot) {
    for (const ref of options.deepenNot) {
      lines.push(encodePktLine(`deepen-not ${ref}\n`) as string)
    }
  }

  // Filter
  if (options.filter) {
    lines.push(encodePktLine(`filter ${options.filter}\n`) as string)
  }

  // Wants
  for (const want of options.wants) {
    lines.push(encodePktLine(`want ${want}\n`) as string)
  }

  // Haves
  if (options.haves) {
    for (const have of options.haves) {
      lines.push(encodePktLine(`have ${have}\n`) as string)
    }
  }

  // Done
  if (options.done) {
    lines.push(encodePktLine('done\n') as string)
  }

  // Flush packet
  lines.push(FLUSH_PKT)

  return lines.join('')
}

/**
 * Handle fetch command.
 *
 * @description
 * Processes a protocol v2 fetch command and returns the response
 * with ACKs/NAKs and optionally the packfile.
 *
 * @param session - Current V2 session
 * @param store - Object store
 * @param options - fetch options from client
 * @returns Fetch response with packfile if ready
 *
 * @example
 * ```typescript
 * const response = await handleV2Fetch(session, store, {
 *   wants: ['abc123...'],
 *   haves: ['def456...'],
 *   done: true
 * })
 *
 * if (response.packfileIncluded) {
 *   // Send packfile
 * }
 * ```
 */
export async function handleV2Fetch(
  session: V2Session,
  store: V2ObjectStore,
  options: V2FetchOptions
): Promise<V2FetchResponse> {
  const response: V2FetchResponse = {
    packfileIncluded: false,
    acks: [],
  }

  // Check which haves we have in common
  const commonAncestors: string[] = []
  if (options.haves) {
    for (const have of options.haves) {
      const exists = await store.hasObject(have)
      if (exists) {
        commonAncestors.push(have)
        response.acks.push(have)
      }
    }
  }

  // If no common ancestors found, NAK
  if (commonAncestors.length === 0 && (options.haves?.length ?? 0) > 0) {
    response.nak = true
  }

  // Check if we should wait for done
  const waitForDone = session.capabilities.fetch?.waitForDone ?? false
  if (waitForDone && !options.done) {
    response.waitingForDone = true
    return response
  }

  // Ready to send packfile if done or no wait-for-done
  if (options.done || !waitForDone) {
    response.packfileIncluded = true

    // Calculate missing objects
    const missingObjects = await calculateMissingObjects(
      store,
      options.wants,
      commonAncestors
    )

    // Generate packfile
    response.packfile = await generateV2Packfile(store, Array.from(missingObjects))
  }

  return response
}

/**
 * Format fetch response.
 *
 * @description
 * Formats a protocol v2 fetch response for sending to the client.
 *
 * @param response - Fetch response to format
 * @returns Pkt-line formatted response
 *
 * @example
 * ```typescript
 * const formatted = formatV2FetchResponse(response)
 * // Send formatted response to client
 * ```
 */
export function formatV2FetchResponse(response: V2FetchResponse): Uint8Array {
  const lines: string[] = []

  // Acknowledgments section
  if (response.acks.length > 0) {
    lines.push(encodePktLine('acknowledgments\n') as string)
    for (const ack of response.acks) {
      lines.push(encodePktLine(`ACK ${ack}\n`) as string)
    }
  }

  // NAK if no common ancestors
  if (response.nak) {
    lines.push(encodePktLine('acknowledgments\n') as string)
    lines.push(encodePktLine('NAK\n') as string)
  }

  // Waiting for done
  if (response.waitingForDone) {
    // End acknowledgments section, wait for more haves
    lines.push(FLUSH_PKT)
    return encoder.encode(lines.join(''))
  }

  // Ready marker before packfile
  if (response.packfileIncluded) {
    lines.push(encodePktLine('ready\n') as string)
  }

  // Shallow info
  if (response.shallows && response.shallows.length > 0) {
    lines.push(encodePktLine('shallow-info\n') as string)
    for (const sha of response.shallows) {
      lines.push(encodePktLine(`shallow ${sha}\n`) as string)
    }
    for (const sha of response.unshallows ?? []) {
      lines.push(encodePktLine(`unshallow ${sha}\n`) as string)
    }
  }

  // Delimiter before packfile
  if (response.packfileIncluded) {
    lines.push(DELIM_PKT)
    lines.push(encodePktLine('packfile\n') as string)
  }

  // Convert to Uint8Array
  const headerData = encoder.encode(lines.join(''))

  // If we have a packfile, append it
  if (response.packfile && response.packfile.length > 0) {
    const result = new Uint8Array(headerData.length + response.packfile.length)
    result.set(headerData, 0)
    result.set(response.packfile, headerData.length)
    return result
  }

  // Add flush if no packfile
  if (!response.packfileIncluded) {
    const flush = encoder.encode(FLUSH_PKT)
    const result = new Uint8Array(headerData.length + flush.length)
    result.set(headerData, 0)
    result.set(flush, headerData.length)
    return result
  }

  return headerData
}

/**
 * Parse fetch response.
 *
 * @description
 * Parses a protocol v2 fetch response from the server.
 *
 * @param data - Raw response data
 * @returns Parsed fetch response
 */
export function parseFetchResponse(data: Uint8Array): V2FetchResponse {
  const response: V2FetchResponse = {
    packfileIncluded: false,
    acks: [],
  }

  // Find packfile marker or end of metadata
  const text = decoder.decode(data)
  const packfileIndex = text.indexOf('packfile')

  // Parse pkt-line metadata
  const metadataEnd = packfileIndex !== -1 ? packfileIndex : text.length
  const metadataText = text.slice(0, metadataEnd)
  const { packets } = pktLineStream(metadataText)

  let inAcknowledgments = false
  let inShallowInfo = false

  for (const packet of packets) {
    if (packet.type === 'flush' || packet.type === 'delim') {
      inAcknowledgments = false
      inShallowInfo = false
      continue
    }
    if (!packet.data) continue

    const line = packet.data.trim()

    if (line === 'acknowledgments') {
      inAcknowledgments = true
      continue
    }
    if (line === 'shallow-info') {
      inShallowInfo = true
      continue
    }
    if (line === 'ready') {
      response.packfileIncluded = true
      continue
    }
    if (line === 'NAK') {
      response.nak = true
      continue
    }

    if (inAcknowledgments && line.startsWith('ACK ')) {
      response.acks.push(line.slice(4).toLowerCase())
    }

    if (inShallowInfo) {
      if (line.startsWith('shallow ')) {
        if (!response.shallows) response.shallows = []
        response.shallows.push(line.slice(8).toLowerCase())
      } else if (line.startsWith('unshallow ')) {
        if (!response.unshallows) response.unshallows = []
        response.unshallows.push(line.slice(10).toLowerCase())
      }
    }
  }

  // Extract packfile data if present
  if (response.packfileIncluded && packfileIndex !== -1) {
    // Find the newline after "packfile" and start of PACK
    const packStart = text.indexOf('PACK', packfileIndex)
    if (packStart !== -1) {
      response.packfile = data.slice(packStart)
    }
  }

  return response
}

// ============================================================================
// Helper Functions
// ============================================================================

/**
 * Calculate objects missing from the client.
 *
 * @description
 * Determines which objects need to be sent based on what the client
 * wants and what they already have.
 *
 * @param store - Object store
 * @param wants - Objects client wants
 * @param haves - Objects client has
 * @returns Set of object SHAs to include in packfile
 */
async function calculateMissingObjects(
  store: V2ObjectStore,
  wants: string[],
  haves: string[]
): Promise<Set<string>> {
  const missing = new Set<string>()
  const havesSet = new Set(haves.map((h) => h.toLowerCase()))
  const visited = new Set<string>()

  async function walkObject(sha: string): Promise<void> {
    const lowerSha = sha.toLowerCase()
    if (visited.has(lowerSha) || havesSet.has(lowerSha)) {
      return
    }
    visited.add(lowerSha)

    const exists = await store.hasObject(lowerSha)
    if (!exists) {
      return
    }

    missing.add(lowerSha)

    // Walk commit parents
    const obj = await store.getObject(lowerSha)
    if (obj && obj.type === 'commit') {
      const parents = await store.getCommitParents(lowerSha)
      for (const parent of parents) {
        await walkObject(parent)
      }
    }
  }

  // Walk from each want
  for (const want of wants) {
    await walkObject(want)
  }

  return missing
}

/**
 * Generate a packfile for protocol v2.
 *
 * @description
 * Creates a packfile containing the specified objects.
 *
 * @param store - Object store
 * @param objects - Object SHAs to include
 * @returns Packfile binary data
 */
async function generateV2Packfile(
  store: V2ObjectStore,
  objects: string[]
): Promise<Uint8Array> {
  // Minimal packfile implementation
  // Full implementation would use the upload-pack module

  if (objects.length === 0) {
    return createEmptyPackfile()
  }

  // Build packfile with header and placeholder objects
  const header = createPackfileHeader(objects.length)

  // For now, return just the header for empty pack
  // Full implementation would compress and include objects
  const checksum = await sha1(header)
  const result = new Uint8Array(header.length + 20)
  result.set(header)
  result.set(checksum, header.length)

  return result
}

/**
 * Create packfile header.
 * @internal
 */
function createPackfileHeader(objectCount: number): Uint8Array {
  const header = new Uint8Array(12)

  // PACK signature
  header[0] = 0x50 // P
  header[1] = 0x41 // A
  header[2] = 0x43 // C
  header[3] = 0x4b // K

  // Version 2
  header[4] = 0
  header[5] = 0
  header[6] = 0
  header[7] = 2

  // Object count (big-endian 32-bit)
  header[8] = (objectCount >> 24) & 0xff
  header[9] = (objectCount >> 16) & 0xff
  header[10] = (objectCount >> 8) & 0xff
  header[11] = objectCount & 0xff

  return header
}

/**
 * Create empty packfile.
 * @internal
 */
async function createEmptyPackfile(): Promise<Uint8Array> {
  const header = createPackfileHeader(0)
  const checksum = await sha1(header)
  const result = new Uint8Array(header.length + 20)
  result.set(header)
  result.set(checksum, header.length)
  return result
}

/**
 * Calculate SHA-1 hash.
 * @internal
 */
async function sha1(data: Uint8Array): Promise<Uint8Array> {
  const hashBuffer = await crypto.subtle.digest('SHA-1', data)
  return new Uint8Array(hashBuffer)
}

// ============================================================================
// Smart HTTP Integration
// ============================================================================

/**
 * Handle protocol v2 info/refs request.
 *
 * @description
 * Handles the initial capability advertisement for protocol v2
 * when the client sends Git-Protocol: version=2 header.
 *
 * @param session - V2 session
 * @returns Pkt-line formatted capability advertisement
 *
 * @example
 * ```typescript
 * // Check for Git-Protocol header
 * if (request.headers['Git-Protocol'] === 'version=2') {
 *   const session = createV2Session('my-repo')
 *   const response = handleV2InfoRefs(session)
 *   // Send response with appropriate content type
 * }
 * ```
 */
export function handleV2InfoRefs(session: V2Session): string {
  return formatV2CapabilityAdvertisement(session.capabilities)
}

/**
 * Content-Type for protocol v2 responses.
 */
export const CONTENT_TYPE_V2 = 'application/x-git-upload-pack-advertisement'

/**
 * Check if request is protocol v2.
 *
 * @description
 * Determines if the client is requesting protocol v2 based on
 * the Git-Protocol header.
 *
 * @param headers - Request headers
 * @returns true if client wants protocol v2
 *
 * @example
 * ```typescript
 * if (isProtocolV2Request(request.headers)) {
 *   // Handle as protocol v2
 * } else {
 *   // Handle as protocol v1
 * }
 * ```
 */
export function isProtocolV2Request(
  headers: Record<string, string | string[] | undefined>
): boolean {
  const gitProtocol = headers['git-protocol'] || headers['Git-Protocol']

  if (!gitProtocol) {
    return false
  }

  const value = Array.isArray(gitProtocol) ? gitProtocol[0] : gitProtocol
  return value.includes('version=2')
}

/**
 * Parse protocol v2 command from request.
 *
 * @description
 * Determines which command the client is requesting based on
 * the request body.
 *
 * @param data - Request body
 * @returns The command name or null if not recognized
 *
 * @example
 * ```typescript
 * const command = parseV2Command(requestBody)
 * if (command === 'ls-refs') {
 *   // Handle ls-refs
 * } else if (command === 'fetch') {
 *   // Handle fetch
 * }
 * ```
 */
export function parseV2Command(
  data: string | Uint8Array
): ProtocolV2Command | null {
  const str = typeof data === 'string' ? data : decoder.decode(data)
  const { packets } = pktLineStream(str)

  for (const packet of packets) {
    if (packet.type === 'flush' || packet.type === 'delim') {
      continue
    }
    if (!packet.data) continue

    const line = packet.data.trim()
    if (line.startsWith('command=')) {
      const command = line.slice(8) as ProtocolV2Command
      if (
        command === 'ls-refs' ||
        command === 'fetch' ||
        command === 'server-option' ||
        command === 'object-info'
      ) {
        return command
      }
    }
  }

  return null
}
