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
import type { ObjectType } from '../types/objects';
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
export type ProtocolV2Command = 'ls-refs' | 'fetch' | 'server-option' | 'object-info';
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
    name: string;
    /** SHA-1/SHA-256 hash of the object this ref points to */
    oid: string;
    /** For annotated tags, the OID of the dereferenced object */
    peeled?: string;
    /** For symbolic refs, the target ref name */
    symrefTarget?: string;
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
    version: 2;
    /** Server agent identification */
    agent?: string;
    /** Object hash format (sha1 or sha256) */
    objectFormat?: 'sha1' | 'sha256';
    /** Session ID for debugging/tracking */
    sessionId?: string;
    /** ls-refs command sub-capabilities */
    lsRefs?: {
        /** Server can return unborn HEAD */
        unborn?: boolean;
        /** Server can return peel information */
        peel?: boolean;
        /** Server can return symref targets */
        symrefs?: boolean;
    };
    /** fetch command sub-capabilities */
    fetch?: {
        /** Server supports shallow clone */
        shallow?: boolean;
        /** Server supports partial clone filter */
        filter?: boolean;
        /** Server supports deepen-relative */
        deepenRelative?: boolean;
        /** Server supports deepen-since */
        deepenSince?: boolean;
        /** Server supports deepen-not */
        deepenNot?: boolean;
        /** Server waits for done before sending pack */
        waitForDone?: boolean;
        /** Server supports packfile-uris */
        packfileUris?: boolean;
        /** Server supports include-tag */
        includeTag?: boolean;
        /** Server supports sideband-all */
        sidebandAll?: boolean;
    };
    /** Server supports server-option command */
    serverOption?: boolean;
    /** Server supports object-info command */
    objectInfo?: boolean;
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
    repoId: string;
    /** Negotiated server capabilities */
    capabilities: V2ServerCapabilities;
    /** Client agent string */
    clientAgent?: string;
    /** Session ID (if provided by server) */
    sessionId?: string;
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
    refPrefix?: string[];
    /** Include symref target information */
    symrefs?: boolean;
    /** Include peeled object OID for tags */
    peel?: boolean;
    /** Include unborn HEAD in response */
    unborn?: boolean;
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
    wants: string[];
    /** Objects the client already has */
    haves?: string[];
    /** Whether client is done sending haves */
    done?: boolean;
    /** Request thin pack */
    thinPack?: boolean;
    /** Suppress progress messages */
    noProgress?: boolean;
    /** Include tags pointing to requested objects */
    includeTag?: boolean;
    /** Shallow clone depth */
    depth?: number;
    /** Deepen since timestamp */
    deepenSince?: number;
    /** Refs to not deepen past */
    deepenNot?: string[];
    /** Deepen relative to current shallow */
    deepenRelative?: boolean;
    /** Filter specification for partial clone */
    filter?: string;
    /** Use ofs-delta encoding */
    ofsDelta?: boolean;
    /** Use sideband for progress */
    sideBand?: boolean;
    /** Use sideband-64k for progress */
    sideBand64k?: boolean;
}
/**
 * fetch command response.
 *
 * @description
 * Result of a protocol v2 fetch command.
 */
export interface V2FetchResponse {
    /** Whether negotiation is complete and pack is included */
    packfileIncluded: boolean;
    /** ACKed common ancestors */
    acks: string[];
    /** NAK response (no common ancestors) */
    nak?: boolean;
    /** Shallow boundary commits */
    shallows?: string[];
    /** Commits no longer at shallow boundary */
    unshallows?: string[];
    /** The packfile data (if ready) */
    packfile?: Uint8Array;
    /** Whether more rounds of negotiation are needed */
    waitingForDone?: boolean;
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
    getObject(sha: string): Promise<{
        type: ObjectType;
        data: Uint8Array;
    } | null>;
    /**
     * Check if an object exists in the store.
     * @param sha - The SHA-1 hash to check
     * @returns true if the object exists
     */
    hasObject(sha: string): Promise<boolean>;
    /**
     * Get all refs in the repository.
     * @returns Array of V2Ref objects
     */
    getRefs(): Promise<V2Ref[]>;
    /**
     * Get HEAD ref information.
     * @returns HEAD ref with symref target if applicable
     */
    getHead(): Promise<V2Ref | null>;
    /**
     * Get all objects reachable from a given SHA.
     * @param sha - Starting object SHA
     * @param depth - Optional depth limit
     * @returns Array of reachable object SHAs
     */
    getReachableObjects(sha: string, depth?: number): Promise<string[]>;
    /**
     * Get the parent commit SHAs for a commit.
     * @param sha - The commit SHA
     * @returns Array of parent commit SHAs
     */
    getCommitParents(sha: string): Promise<string[]>;
}
/**
 * Default server capabilities for protocol v2.
 *
 * @description
 * A sensible set of capabilities for a protocol v2 server.
 */
export declare const DEFAULT_V2_SERVER_CAPABILITIES: V2ServerCapabilities;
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
export declare function createV2Session(repoId: string, capabilities?: Partial<V2ServerCapabilities>): V2Session;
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
export declare function formatV2CapabilityAdvertisement(capabilities: V2ServerCapabilities): string;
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
export declare function parseV2CapabilityAdvertisement(data: string): V2ServerCapabilities;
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
export declare function parseLsRefsRequest(data: string | Uint8Array): LsRefsOptions;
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
export declare function buildLsRefsRequest(options: LsRefsOptions, clientAgent?: string): string;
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
export declare function handleV2LsRefs(session: V2Session, store: V2ObjectStore, options: LsRefsOptions): Promise<string>;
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
export declare function parseLsRefsResponse(data: string | Uint8Array): V2Ref[];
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
export declare function parseFetchRequest(data: string | Uint8Array): V2FetchOptions;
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
export declare function buildV2FetchRequest(options: V2FetchOptions, clientAgent?: string): string;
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
export declare function handleV2Fetch(session: V2Session, store: V2ObjectStore, options: V2FetchOptions): Promise<V2FetchResponse>;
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
export declare function formatV2FetchResponse(response: V2FetchResponse): Uint8Array;
/**
 * Parse fetch response.
 *
 * @description
 * Parses a protocol v2 fetch response from the server.
 *
 * @param data - Raw response data
 * @returns Parsed fetch response
 */
export declare function parseFetchResponse(data: Uint8Array): V2FetchResponse;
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
export declare function handleV2InfoRefs(session: V2Session): string;
/**
 * Content-Type for protocol v2 responses.
 */
export declare const CONTENT_TYPE_V2 = "application/x-git-upload-pack-advertisement";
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
export declare function isProtocolV2Request(headers: Record<string, string | string[] | undefined>): boolean;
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
export declare function parseV2Command(data: string | Uint8Array): ProtocolV2Command | null;
//# sourceMappingURL=protocol-v2.d.ts.map