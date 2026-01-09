/**
 * @fileoverview Shallow Clone Support Implementation
 *
 * This module provides comprehensive support for Git shallow clones, including:
 * - Shallow boundary management (.git/shallow file)
 * - Depth limiting for clone and fetch operations
 * - Deepen and unshallow operations
 * - Integration with the Git wire protocol
 *
 * @module wire/shallow
 *
 * ## Overview
 *
 * A shallow clone is a Git repository with truncated history. Instead of
 * downloading the entire commit history, only a specified number of commits
 * (depth) are fetched. The commits at the boundary of this truncated history
 * are called "shallow commits" and are recorded in `.git/shallow`.
 *
 * ## Key Concepts
 *
 * - **Depth**: The number of commits to include from each ref tip
 * - **Shallow Boundary**: The commits at the edge of the truncated history
 * - **Deepen**: Fetch additional history beyond the current shallow boundary
 * - **Unshallow**: Convert a shallow clone to a full clone with complete history
 *
 * @example Basic usage
 * ```typescript
 * import {
 *   isShallowRepository,
 *   getShallowCommits,
 *   calculateShallowBoundary
 * } from './wire/shallow'
 *
 * // Check if repo is shallow
 * const isShallow = await isShallowRepository('/path/to/repo')
 *
 * // Get current shallow commits
 * const shallowCommits = await getShallowCommits('/path/to/repo')
 *
 * // Calculate boundary for depth 3
 * const boundary = await calculateShallowBoundary(store, ['HEAD'], 3)
 * ```
 */
import type { ObjectStore } from './upload-pack';
/**
 * Options for creating a shallow clone.
 *
 * @description
 * These options control how history is limited during clone operations.
 * Multiple options can be combined (e.g., depth with single-branch).
 */
export interface ShallowCloneOptions {
    /** Number of commits to include from each ref tip */
    depth?: number;
    /** Only clone commits after this Unix timestamp */
    since?: number;
    /** Don't clone history reachable from these refs */
    exclude?: string[];
    /** Only clone a single branch (combined with depth) */
    singleBranch?: boolean;
}
/**
 * Options for deepening a shallow clone.
 *
 * @description
 * Deepen operations fetch additional history for an already shallow clone.
 */
export interface DeepenOptions {
    /** Fetch this many additional commits beyond current boundary */
    depth?: number;
    /** Fetch commits until this Unix timestamp */
    since?: number;
    /** Don't fetch history reachable from these refs */
    exclude?: string[];
    /** Interpret depth relative to current shallow boundary */
    relative?: boolean;
}
/**
 * Options for unshallowing a repository.
 *
 * @description
 * Unshallow converts a shallow clone to a full clone with complete history.
 */
export interface UnshallowOptions {
    /** Update all refs, not just the current branch */
    all?: boolean;
}
/**
 * Manager interface for shallow clone operations.
 *
 * @description
 * Provides methods for managing the shallow state of a repository,
 * including reading and modifying the .git/shallow file.
 */
export interface ShallowManager {
    /** Check if the repository is a shallow clone */
    isShallow(): Promise<boolean>;
    /** Get all commits at the shallow boundary */
    getShallowCommits(): Promise<string[]>;
    /** Add a commit to the shallow boundary */
    addShallowCommit(sha: string): Promise<void>;
    /** Remove a commit from the shallow boundary */
    removeShallowCommit(sha: string): Promise<void>;
    /** Clear all shallow commits (convert to full clone) */
    clearShallow(): Promise<void>;
}
/**
 * Result of a shallow boundary calculation.
 *
 * @description
 * Contains information about which commits form the boundary
 * of a shallow clone at a given depth.
 */
export interface ShallowBoundaryResult {
    /** Commits at the shallow boundary (parents not included) */
    boundaryCommits: string[];
    /** All commits included within the depth limit */
    includedCommits: string[];
    /** Maximum depth actually reached (may be less than requested if history is shorter) */
    actualDepth: number;
}
/**
 * Create a shallow manager for a repository.
 *
 * @description
 * Creates an instance of ShallowManager that provides methods for
 * managing the shallow state of the repository at the given path.
 *
 * @param repoPath - Path to the repository (containing .git directory)
 * @returns ShallowManager instance
 *
 * @example
 * ```typescript
 * const manager = await createShallowManager('/path/to/repo')
 * const isShallow = await manager.isShallow()
 * const commits = await manager.getShallowCommits()
 * ```
 */
export declare function createShallowManager(repoPath: string): Promise<ShallowManager>;
/**
 * Check if a repository is a shallow clone.
 *
 * @description
 * Checks for the existence of a non-empty .git/shallow file,
 * which indicates the repository is a shallow clone.
 *
 * @param repoPath - Path to the repository
 * @returns true if the repository is shallow
 *
 * @example
 * ```typescript
 * if (await isShallowRepository('/path/to/repo')) {
 *   console.log('This is a shallow clone')
 * }
 * ```
 */
export declare function isShallowRepository(repoPath: string): Promise<boolean>;
/**
 * Get all shallow commits in a repository.
 *
 * @description
 * Reads the .git/shallow file and returns all commit SHAs that
 * form the boundary of the shallow clone.
 *
 * @param repoPath - Path to the repository
 * @returns Array of commit SHAs at the shallow boundary
 *
 * @example
 * ```typescript
 * const shallowCommits = await getShallowCommits('/path/to/repo')
 * console.log('Shallow at:', shallowCommits.length, 'commits')
 * ```
 */
export declare function getShallowCommits(repoPath: string): Promise<string[]>;
/**
 * Add a shallow commit to the repository.
 *
 * @description
 * Adds a commit SHA to the .git/shallow file, marking it as a
 * boundary commit. Creates the file if it doesn't exist.
 *
 * @param repoPath - Path to the repository
 * @param sha - Commit SHA to add to shallow boundary
 *
 * @example
 * ```typescript
 * await addShallowCommit('/path/to/repo', 'abc123...')
 * ```
 */
export declare function addShallowCommit(repoPath: string, sha: string): Promise<void>;
/**
 * Remove a shallow commit from the repository.
 *
 * @description
 * Removes a commit SHA from the .git/shallow file. If this was
 * the last shallow commit, the file is deleted (unshallowing).
 *
 * @param repoPath - Path to the repository
 * @param sha - Commit SHA to remove from shallow boundary
 *
 * @example
 * ```typescript
 * await removeShallowCommit('/path/to/repo', 'abc123...')
 * ```
 */
export declare function removeShallowCommit(repoPath: string, sha: string): Promise<void>;
/**
 * Calculate the shallow boundary for a given depth.
 *
 * @description
 * Walks the commit graph from the given starting points (wants) and
 * determines which commits would be at the shallow boundary for the
 * specified depth. This is used during fetch/clone to determine what
 * objects to include and where to stop the history.
 *
 * @param store - Object store to query commit parents
 * @param wants - Starting commit SHAs (typically ref tips)
 * @param depth - Number of commits to include from each starting point
 * @returns Array of commit SHAs that form the shallow boundary
 *
 * @example
 * ```typescript
 * const boundary = await calculateShallowBoundary(
 *   objectStore,
 *   ['abc123...'],  // Starting from HEAD
 *   3               // Include 3 commits
 * )
 * // boundary contains the commits at depth 3
 * ```
 */
export declare function calculateShallowBoundary(store: ObjectStore, wants: string[], depth: number): Promise<string[]>;
/**
 * Calculate detailed shallow boundary information.
 *
 * @description
 * Provides more detailed information about the shallow boundary,
 * including all commits that would be included and the actual
 * depth reached (which may be less than requested if the history
 * is shorter).
 *
 * @param store - Object store to query commit parents
 * @param wants - Starting commit SHAs
 * @param depth - Maximum depth to traverse
 * @returns Detailed boundary information
 *
 * @example
 * ```typescript
 * const result = await calculateDetailedShallowBoundary(store, ['HEAD'], 5)
 * console.log('Included:', result.includedCommits.length, 'commits')
 * console.log('Boundary:', result.boundaryCommits.length, 'commits')
 * console.log('Actual depth:', result.actualDepth)
 * ```
 */
export declare function calculateDetailedShallowBoundary(store: ObjectStore, wants: string[], depth: number): Promise<ShallowBoundaryResult>;
/**
 * Calculate objects to fetch when deepening a shallow clone.
 *
 * @description
 * Given the current shallow boundary and a deepen request, calculates
 * which additional commits need to be fetched and where the new
 * boundary will be.
 *
 * @param store - Object store
 * @param currentShallow - Current shallow commit SHAs
 * @param options - Deepen options
 * @returns Object containing commits to fetch and new boundary
 *
 * @example
 * ```typescript
 * const { commitsToFetch, newBoundary } = await calculateDeepen(
 *   store,
 *   ['abc123...'],  // Current boundary
 *   { depth: 5 }    // Fetch 5 more commits
 * )
 * ```
 */
export declare function calculateDeepen(store: ObjectStore, currentShallow: string[], options: DeepenOptions): Promise<{
    commitsToFetch: string[];
    newBoundary: string[];
    unshallowedCommits: string[];
}>;
/**
 * Format shallow commits for writing to .git/shallow file.
 *
 * @description
 * Formats an array of SHA-1 hashes for writing to the shallow file.
 *
 * @param commits - Array of commit SHAs
 * @returns Formatted string for shallow file
 *
 * @internal
 */
export declare function formatShallowFile(commits: string[]): string;
/**
 * Validate a commit SHA.
 *
 * @description
 * Checks if a string is a valid 40-character hexadecimal SHA-1 hash.
 *
 * @param sha - String to validate
 * @returns true if valid SHA-1
 *
 * @example
 * ```typescript
 * isValidSha('abc123...') // 40 hex chars -> true
 * isValidSha('invalid') // -> false
 * ```
 */
export declare function isValidSha(sha: string): boolean;
/**
 * Generate shallow/unshallow protocol lines.
 *
 * @description
 * Creates the protocol lines to send to a client during fetch/clone
 * to communicate the shallow boundary changes.
 *
 * @param shallowCommits - Commits at the new shallow boundary
 * @param unshallowCommits - Commits that are no longer shallow
 * @returns Array of protocol lines (without pkt-line encoding)
 *
 * @example
 * ```typescript
 * const lines = generateShallowProtocolLines(
 *   ['abc123...'],  // New shallow boundary
 *   ['def456...']   // Previously shallow, now have full history
 * )
 * // ['shallow abc123...', 'unshallow def456...']
 * ```
 */
export declare function generateShallowProtocolLines(shallowCommits: string[], unshallowCommits: string[]): string[];
/**
 * Parse shallow protocol lines from client.
 *
 * @description
 * Parses the shallow/deepen lines sent by a client during fetch.
 *
 * @param lines - Protocol lines from client
 * @returns Parsed shallow information
 *
 * @example
 * ```typescript
 * const info = parseShallowProtocolLines([
 *   'shallow abc123...',
 *   'deepen 5'
 * ])
 * // info.clientShallow = ['abc123...']
 * // info.depth = 5
 * ```
 */
export declare function parseShallowProtocolLines(lines: string[]): {
    clientShallow: string[];
    depth?: number;
    deepenSince?: number;
    deepenNot?: string[];
};
//# sourceMappingURL=shallow.d.ts.map