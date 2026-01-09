/**
 * @fileoverview Git Reference Log (Reflog) System
 *
 * This module provides a complete implementation of Git reflogs, which track
 * when refs (branches, HEAD, etc.) were updated. Reflogs are essential for:
 * - Recovering from mistakes (git reflog + git reset)
 * - Understanding ref history (what HEAD pointed to last week)
 * - Supporting HEAD@{n} and branch@{n} syntax
 *
 * **Key Concepts**:
 * - Each ref has its own reflog file in .git/logs/
 * - Each entry records: old SHA, new SHA, author, timestamp, and message
 * - Reflogs can be pruned based on age (default: 90 days, or 30 for unreachable)
 *
 * @module refs/reflog
 *
 * @example
 * ```typescript
 * import { ReflogManager, parseReflogEntry, formatReflogEntry } from './refs/reflog'
 *
 * // Create manager
 * const manager = new ReflogManager(backend)
 *
 * // Add a reflog entry when updating a ref
 * await manager.appendEntry('refs/heads/main', {
 *   oldSha: 'abc123...',
 *   newSha: 'def456...',
 *   author: { name: 'Alice', email: 'alice@example.com', timestamp: Date.now()/1000, timezone: '+0000' },
 *   message: 'commit: Add new feature'
 * })
 *
 * // Read reflog entries
 * const entries = await manager.getEntries('refs/heads/main')
 * console.log(`Last action: ${entries[0].message}`)
 *
 * // Resolve HEAD@{5} to get the SHA HEAD pointed to 5 changes ago
 * const sha = await manager.resolveRefAtIndex('HEAD', 5)
 * ```
 */
import { Author } from '../types/objects';
/**
 * Represents a single reflog entry.
 *
 * @description
 * Each entry in a reflog records a change to a ref, including what
 * it was pointing to before and after, who made the change, and why.
 *
 * @example
 * ```typescript
 * const entry: ReflogEntry = {
 *   oldSha: '0000000000000000000000000000000000000000', // null SHA for new ref
 *   newSha: 'abc123def456789...',
 *   author: {
 *     name: 'Alice',
 *     email: 'alice@example.com',
 *     timestamp: 1704067200,
 *     timezone: '+0000'
 *   },
 *   message: 'branch: Created from HEAD'
 * }
 * ```
 */
export interface ReflogEntry {
    /** SHA before the change (all zeros for new ref) */
    oldSha: string;
    /** SHA after the change (all zeros for deleted ref) */
    newSha: string;
    /** Author who made the change */
    author: Author;
    /** Description of the change (e.g., 'commit: Add feature') */
    message: string;
}
/**
 * Options for listing reflog entries.
 */
export interface ListReflogOptions {
    /** Maximum number of entries to return */
    limit?: number;
    /** Skip this many entries before returning */
    offset?: number;
    /** Filter by message pattern (glob-style) */
    pattern?: string;
}
/**
 * Options for pruning reflog entries.
 */
export interface PruneReflogOptions {
    /** Remove entries older than this (in seconds, default: 90 days) */
    expireOlderThan?: number;
    /** Remove unreachable entries older than this (in seconds, default: 30 days) */
    expireUnreachableOlderThan?: number;
    /** Dry run - report what would be deleted without actually deleting */
    dryRun?: boolean;
}
/**
 * Result of reflog expiration/pruning.
 */
export interface PruneReflogResult {
    /** Ref name that was processed */
    refName: string;
    /** Number of entries removed (or would be removed in dry run) */
    entriesRemoved: number;
    /** Number of entries remaining */
    entriesRemaining: number;
}
/**
 * Error thrown when a reflog operation fails.
 */
export declare class ReflogError extends Error {
    readonly code: ReflogErrorCode;
    readonly refName?: string | undefined;
    constructor(message: string, code: ReflogErrorCode, refName?: string | undefined);
}
/**
 * Error codes for reflog operations.
 */
export type ReflogErrorCode = 'NOT_FOUND' | 'INVALID_INDEX' | 'INVALID_ENTRY' | 'PARSE_ERROR' | 'WRITE_ERROR';
/**
 * Storage backend interface for reflogs.
 */
export interface ReflogStorageBackend {
    /**
     * Read all reflog entries for a ref.
     *
     * @param refName - Full ref name (e.g., 'refs/heads/main', 'HEAD')
     * @returns Array of raw reflog lines, newest first
     */
    readReflog(refName: string): Promise<string[]>;
    /**
     * Write reflog entries for a ref.
     *
     * @param refName - Full ref name
     * @param lines - Array of raw reflog lines
     */
    writeReflog(refName: string, lines: string[]): Promise<void>;
    /**
     * Append an entry to a reflog.
     *
     * @param refName - Full ref name
     * @param line - Raw reflog line to append
     */
    appendReflog(refName: string, line: string): Promise<void>;
    /**
     * Delete a reflog file.
     *
     * @param refName - Full ref name
     * @returns True if deleted, false if not found
     */
    deleteReflog(refName: string): Promise<boolean>;
    /**
     * Check if a reflog exists for a ref.
     *
     * @param refName - Full ref name
     * @returns True if reflog exists
     */
    reflogExists(refName: string): Promise<boolean>;
    /**
     * List all refs that have reflogs.
     *
     * @returns Array of ref names
     */
    listReflogs(): Promise<string[]>;
}
/** Null SHA used when a ref is created (no previous value) */
export declare const NULL_SHA: string;
/** Default expiry time for reachable entries: 90 days in seconds */
export declare const DEFAULT_EXPIRE_SECONDS: number;
/** Default expiry time for unreachable entries: 30 days in seconds */
export declare const DEFAULT_EXPIRE_UNREACHABLE_SECONDS: number;
/**
 * Parse a reflog line into a ReflogEntry.
 *
 * @description
 * Reflog format: `<old-sha> <new-sha> <author> <timestamp> <timezone>\t<message>`
 *
 * @param line - Raw reflog line
 * @returns Parsed ReflogEntry
 * @throws ReflogError if line is malformed
 *
 * @example
 * ```typescript
 * const line = 'abc123... def456... Alice <alice@example.com> 1704067200 +0000\tcommit: Add feature'
 * const entry = parseReflogEntry(line)
 * console.log(entry.message) // 'commit: Add feature'
 * ```
 */
export declare function parseReflogEntry(line: string): ReflogEntry;
/**
 * Format a ReflogEntry into a reflog line.
 *
 * @description
 * Creates the standard Git reflog line format.
 *
 * @param entry - ReflogEntry to format
 * @returns Formatted reflog line
 *
 * @example
 * ```typescript
 * const entry: ReflogEntry = {
 *   oldSha: 'abc123...',
 *   newSha: 'def456...',
 *   author: { name: 'Alice', email: 'alice@example.com', timestamp: 1704067200, timezone: '+0000' },
 *   message: 'commit: Add feature'
 * }
 * const line = formatReflogEntry(entry)
 * // 'abc123... def456... Alice <alice@example.com> 1704067200 +0000\tcommit: Add feature'
 * ```
 */
export declare function formatReflogEntry(entry: ReflogEntry): string;
/**
 * Validate a reflog entry.
 *
 * @param entry - Entry to validate
 * @returns True if valid
 */
export declare function isValidReflogEntry(entry: ReflogEntry): boolean;
/**
 * Manager for Git reflog operations.
 *
 * @description
 * Provides a high-level API for managing reflogs including reading,
 * writing, appending, and pruning entries.
 *
 * @example
 * ```typescript
 * const manager = new ReflogManager(backend)
 *
 * // Append entry when updating ref
 * await manager.appendEntry('refs/heads/main', {
 *   oldSha: currentSha,
 *   newSha: newSha,
 *   author: committer,
 *   message: 'commit: Add new feature'
 * })
 *
 * // Get reflog history
 * const entries = await manager.getEntries('refs/heads/main')
 *
 * // Resolve HEAD@{3}
 * const sha = await manager.resolveRefAtIndex('HEAD', 3)
 * ```
 */
export declare class ReflogManager {
    private backend;
    constructor(backend: ReflogStorageBackend);
    /**
     * Get reflog entries for a ref.
     *
     * @description
     * Returns entries in reverse chronological order (newest first).
     *
     * @param refName - Full ref name or 'HEAD'
     * @param options - Listing options
     * @returns Array of ReflogEntry objects
     * @throws ReflogError with code 'NOT_FOUND' if reflog doesn't exist
     *
     * @example
     * ```typescript
     * const entries = await manager.getEntries('refs/heads/main', { limit: 10 })
     * for (const entry of entries) {
     *   console.log(`${entry.newSha.slice(0, 7)} ${entry.message}`)
     * }
     * ```
     */
    getEntries(refName: string, options?: ListReflogOptions): Promise<ReflogEntry[]>;
    /**
     * Append an entry to a ref's reflog.
     *
     * @description
     * Adds a new entry to the end of the reflog file. Creates the
     * reflog if it doesn't exist.
     *
     * @param refName - Full ref name or 'HEAD'
     * @param entry - Entry to append
     * @throws ReflogError with code 'INVALID_ENTRY' if entry is invalid
     *
     * @example
     * ```typescript
     * await manager.appendEntry('refs/heads/main', {
     *   oldSha: prevSha,
     *   newSha: newSha,
     *   author: { name: 'Alice', email: 'alice@example.com', timestamp: Date.now()/1000, timezone: '+0000' },
     *   message: 'commit (amend): Fix typo'
     * })
     * ```
     */
    appendEntry(refName: string, entry: ReflogEntry): Promise<void>;
    /**
     * Get the SHA a ref pointed to at a specific index.
     *
     * @description
     * Resolves ref@{n} syntax where n is the number of changes ago.
     * Index 0 is the most recent change (current value).
     *
     * @param refName - Full ref name or 'HEAD'
     * @param index - Index into reflog (0 = current, 1 = previous, etc.)
     * @returns SHA at that index
     * @throws ReflogError with code 'NOT_FOUND' if reflog doesn't exist
     * @throws ReflogError with code 'INVALID_INDEX' if index is out of bounds
     *
     * @example
     * ```typescript
     * // Get what HEAD pointed to 5 changes ago
     * const sha = await manager.resolveRefAtIndex('HEAD', 5)
     * ```
     */
    resolveRefAtIndex(refName: string, index: number): Promise<string>;
    /**
     * Get the SHA a ref pointed to at a specific time.
     *
     * @description
     * Resolves ref@{timestamp} syntax where timestamp is a Unix time.
     * Returns the SHA the ref pointed to at or before that time.
     *
     * @param refName - Full ref name or 'HEAD'
     * @param timestamp - Unix timestamp in seconds
     * @returns SHA at or before that time, or null if ref didn't exist yet
     *
     * @example
     * ```typescript
     * // Get what HEAD pointed to yesterday
     * const yesterday = Math.floor(Date.now() / 1000) - 86400
     * const sha = await manager.resolveRefAtTime('HEAD', yesterday)
     * ```
     */
    resolveRefAtTime(refName: string, timestamp: number): Promise<string | null>;
    /**
     * Delete a reflog.
     *
     * @description
     * Removes the reflog file for a ref. Used when deleting a branch.
     *
     * @param refName - Full ref name
     * @returns True if deleted, false if didn't exist
     *
     * @example
     * ```typescript
     * await manager.deleteReflog('refs/heads/deleted-branch')
     * ```
     */
    deleteReflog(refName: string): Promise<boolean>;
    /**
     * Check if a reflog exists.
     *
     * @param refName - Full ref name
     * @returns True if reflog exists
     */
    exists(refName: string): Promise<boolean>;
    /**
     * List all refs that have reflogs.
     *
     * @returns Array of ref names that have reflogs
     *
     * @example
     * ```typescript
     * const refs = await manager.listReflogs()
     * // ['HEAD', 'refs/heads/main', 'refs/heads/develop', ...]
     * ```
     */
    listReflogs(): Promise<string[]>;
    /**
     * Expire/prune old reflog entries.
     *
     * @description
     * Removes entries older than the specified age. This helps keep
     * reflogs from growing indefinitely.
     *
     * @param refName - Full ref name to prune (or 'all' for all reflogs)
     * @param options - Pruning options
     * @returns Result indicating how many entries were removed
     *
     * @example
     * ```typescript
     * // Prune entries older than 30 days
     * const result = await manager.expire('refs/heads/main', {
     *   expireOlderThan: 30 * 24 * 60 * 60
     * })
     * console.log(`Removed ${result.entriesRemoved} entries`)
     * ```
     */
    expire(refName: string, options?: PruneReflogOptions): Promise<PruneReflogResult>;
    /**
     * Get the number of entries in a reflog.
     *
     * @param refName - Full ref name
     * @returns Number of entries
     */
    getEntryCount(refName: string): Promise<number>;
}
/**
 * Create a reflog message for common operations.
 *
 * @description
 * Generates standard reflog message prefixes used by Git.
 *
 * @param operation - Type of operation
 * @param details - Additional details
 * @returns Formatted message
 *
 * @example
 * ```typescript
 * createReflogMessage('commit', 'Add new feature')
 * // 'commit: Add new feature'
 *
 * createReflogMessage('checkout', 'moving from main to feature')
 * // 'checkout: moving from main to feature'
 * ```
 */
export declare function createReflogMessage(operation: 'commit' | 'checkout' | 'branch' | 'reset' | 'merge' | 'rebase' | 'pull' | 'clone' | 'fetch', details?: string): string;
/**
 * Parse a ref@{...} reference.
 *
 * @description
 * Parses Git's reflog reference syntax.
 *
 * @param reference - Reference string (e.g., 'HEAD@{5}', 'main@{yesterday}')
 * @returns Parsed components or null if not a reflog reference
 *
 * @example
 * ```typescript
 * parseReflogReference('HEAD@{5}')
 * // { refName: 'HEAD', specifier: '5' }
 *
 * parseReflogReference('main@{2.days.ago}')
 * // { refName: 'main', specifier: '2.days.ago' }
 *
 * parseReflogReference('main')
 * // null (not a reflog reference)
 * ```
 */
export declare function parseReflogReference(reference: string): {
    refName: string;
    specifier: string;
} | null;
/**
 * Parse a reflog specifier into either an index or timestamp.
 *
 * @param specifier - The specifier from ref@{specifier}
 * @returns Either { type: 'index', value: number } or { type: 'time', value: number }
 *
 * @example
 * ```typescript
 * parseReflogSpecifier('5')
 * // { type: 'index', value: 5 }
 *
 * parseReflogSpecifier('1704067200')
 * // { type: 'time', value: 1704067200 }
 * ```
 */
export declare function parseReflogSpecifier(specifier: string): {
    type: 'index' | 'time';
    value: number;
} | null;
//# sourceMappingURL=reflog.d.ts.map