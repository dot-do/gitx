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

import type { ObjectStore } from './upload-pack'

// ============================================================================
// Types and Interfaces
// ============================================================================

/**
 * Options for creating a shallow clone.
 *
 * @description
 * These options control how history is limited during clone operations.
 * Multiple options can be combined (e.g., depth with single-branch).
 */
export interface ShallowCloneOptions {
  /** Number of commits to include from each ref tip */
  depth?: number
  /** Only clone commits after this Unix timestamp */
  since?: number
  /** Don't clone history reachable from these refs */
  exclude?: string[]
  /** Only clone a single branch (combined with depth) */
  singleBranch?: boolean
}

/**
 * Options for deepening a shallow clone.
 *
 * @description
 * Deepen operations fetch additional history for an already shallow clone.
 */
export interface DeepenOptions {
  /** Fetch this many additional commits beyond current boundary */
  depth?: number
  /** Fetch commits until this Unix timestamp */
  since?: number
  /** Don't fetch history reachable from these refs */
  exclude?: string[]
  /** Interpret depth relative to current shallow boundary */
  relative?: boolean
}

/**
 * Options for unshallowing a repository.
 *
 * @description
 * Unshallow converts a shallow clone to a full clone with complete history.
 */
export interface UnshallowOptions {
  /** Update all refs, not just the current branch */
  all?: boolean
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
  isShallow(): Promise<boolean>

  /** Get all commits at the shallow boundary */
  getShallowCommits(): Promise<string[]>

  /** Add a commit to the shallow boundary */
  addShallowCommit(sha: string): Promise<void>

  /** Remove a commit from the shallow boundary */
  removeShallowCommit(sha: string): Promise<void>

  /** Clear all shallow commits (convert to full clone) */
  clearShallow(): Promise<void>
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
  boundaryCommits: string[]
  /** All commits included within the depth limit */
  includedCommits: string[]
  /** Maximum depth actually reached (may be less than requested if history is shorter) */
  actualDepth: number
}

// ============================================================================
// Constants
// ============================================================================

/** Regex pattern for validating SHA-1 hashes */
const SHA1_REGEX = /^[0-9a-f]{40}$/i

// ============================================================================
// Shallow File Management
// ============================================================================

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
export async function createShallowManager(repoPath: string): Promise<ShallowManager> {
  const fs = await import('fs/promises')
  const path = await import('path')

  const gitDir = path.join(repoPath, '.git')
  const shallowPath = path.join(gitDir, 'shallow')

  return {
    async isShallow(): Promise<boolean> {
      try {
        const stat = await fs.stat(shallowPath)
        return stat.isFile() && stat.size > 0
      } catch {
        return false
      }
    },

    async getShallowCommits(): Promise<string[]> {
      try {
        const content = await fs.readFile(shallowPath, 'utf8')
        return parseShallowFile(content)
      } catch {
        return []
      }
    },

    async addShallowCommit(sha: string): Promise<void> {
      const normalizedSha = sha.toLowerCase()
      if (!SHA1_REGEX.test(normalizedSha)) {
        throw new Error(`Invalid SHA: ${sha}`)
      }

      const commits = await this.getShallowCommits()
      if (!commits.includes(normalizedSha)) {
        commits.push(normalizedSha)
        await fs.writeFile(shallowPath, commits.join('\n') + '\n')
      }
    },

    async removeShallowCommit(sha: string): Promise<void> {
      const normalizedSha = sha.toLowerCase()
      const commits = await this.getShallowCommits()
      const filtered = commits.filter(c => c !== normalizedSha)

      if (filtered.length === 0) {
        // Remove shallow file when no more shallow commits
        try {
          await fs.unlink(shallowPath)
        } catch {
          // File may already be deleted
        }
      } else {
        await fs.writeFile(shallowPath, filtered.join('\n') + '\n')
      }
    },

    async clearShallow(): Promise<void> {
      try {
        await fs.unlink(shallowPath)
      } catch {
        // File may not exist
      }
    }
  }
}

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
export async function isShallowRepository(repoPath: string): Promise<boolean> {
  const manager = await createShallowManager(repoPath)
  return manager.isShallow()
}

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
export async function getShallowCommits(repoPath: string): Promise<string[]> {
  const manager = await createShallowManager(repoPath)
  return manager.getShallowCommits()
}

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
export async function addShallowCommit(repoPath: string, sha: string): Promise<void> {
  const manager = await createShallowManager(repoPath)
  return manager.addShallowCommit(sha)
}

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
export async function removeShallowCommit(repoPath: string, sha: string): Promise<void> {
  const manager = await createShallowManager(repoPath)
  return manager.removeShallowCommit(sha)
}

// ============================================================================
// Shallow Boundary Calculation
// ============================================================================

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
export async function calculateShallowBoundary(
  store: ObjectStore,
  wants: string[],
  depth: number
): Promise<string[]> {
  if (depth <= 0) {
    // Depth 0 means only the want commits themselves
    return wants.map(w => w.toLowerCase())
  }

  const boundary: Set<string> = new Set()
  const visited: Set<string> = new Set()

  // BFS from each want to find commits at the boundary
  for (const want of wants) {
    const queue: Array<{ sha: string; currentDepth: number }> = [
      { sha: want.toLowerCase(), currentDepth: 0 }
    ]

    while (queue.length > 0) {
      const { sha, currentDepth } = queue.shift()!

      if (visited.has(sha)) continue
      visited.add(sha)

      // Get parents of this commit
      const parents = await store.getCommitParents(sha)

      if (currentDepth >= depth - 1) {
        // We're at the depth limit - parents are at the boundary
        for (const parent of parents) {
          const lowerParent = parent.toLowerCase()
          if (!visited.has(lowerParent)) {
            boundary.add(lowerParent)
          }
        }
      } else {
        // Continue walking to find boundary
        for (const parent of parents) {
          const lowerParent = parent.toLowerCase()
          if (!visited.has(lowerParent)) {
            queue.push({ sha: lowerParent, currentDepth: currentDepth + 1 })
          }
        }
      }
    }
  }

  return Array.from(boundary)
}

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
export async function calculateDetailedShallowBoundary(
  store: ObjectStore,
  wants: string[],
  depth: number
): Promise<ShallowBoundaryResult> {
  const included: Set<string> = new Set()
  const boundary: Set<string> = new Set()
  let maxDepthReached = 0

  for (const want of wants) {
    const queue: Array<{ sha: string; currentDepth: number }> = [
      { sha: want.toLowerCase(), currentDepth: 0 }
    ]

    while (queue.length > 0) {
      const { sha, currentDepth } = queue.shift()!

      if (included.has(sha)) continue
      included.add(sha)
      maxDepthReached = Math.max(maxDepthReached, currentDepth + 1)

      const parents = await store.getCommitParents(sha)

      if (currentDepth >= depth - 1 || depth <= 0) {
        // At boundary
        for (const parent of parents) {
          boundary.add(parent.toLowerCase())
        }
      } else {
        for (const parent of parents) {
          const lowerParent = parent.toLowerCase()
          if (!included.has(lowerParent)) {
            queue.push({ sha: lowerParent, currentDepth: currentDepth + 1 })
          }
        }
      }
    }
  }

  // Remove from boundary anything that's also included
  for (const sha of included) {
    boundary.delete(sha)
  }

  return {
    boundaryCommits: Array.from(boundary),
    includedCommits: Array.from(included),
    actualDepth: Math.min(maxDepthReached, depth)
  }
}

// ============================================================================
// Deepen Operations
// ============================================================================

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
export async function calculateDeepen(
  store: ObjectStore,
  currentShallow: string[],
  options: DeepenOptions
): Promise<{
  commitsToFetch: string[]
  newBoundary: string[]
  unshallowedCommits: string[]
}> {
  const commitsToFetch: Set<string> = new Set()
  const newBoundary: Set<string> = new Set()
  const unshallowed: Set<string> = new Set()

  const depth = options.depth ?? 1
  const since = options.since

  for (const shallowSha of currentShallow) {
    const queue: Array<{ sha: string; currentDepth: number }> = [
      { sha: shallowSha.toLowerCase(), currentDepth: 0 }
    ]
    const visited = new Set<string>()

    while (queue.length > 0) {
      const { sha, currentDepth } = queue.shift()!

      if (visited.has(sha)) continue
      visited.add(sha)

      // Get commit data to check timestamp if needed
      if (since !== undefined) {
        const obj = await store.getObject(sha)
        if (obj && obj.type === 'commit') {
          const commitStr = new TextDecoder().decode(obj.data)
          const timestampMatch = commitStr.match(/^committer .* (\d+) [+-]\d{4}$/m)
          if (timestampMatch) {
            const timestamp = parseInt(timestampMatch[1], 10)
            if (timestamp < since) {
              // Stop here - commit is before the since date
              newBoundary.add(sha)
              continue
            }
          }
        }
      }

      // Mark this commit as needing to be fetched
      if (currentDepth > 0 || !currentShallow.includes(sha)) {
        commitsToFetch.add(sha)
      }

      // The previously shallow commit is now unshallowed
      if (currentShallow.includes(sha) && currentDepth === 0) {
        unshallowed.add(sha)
      }

      const parents = await store.getCommitParents(sha)

      if (currentDepth >= depth - 1) {
        // At new boundary
        for (const parent of parents) {
          newBoundary.add(parent.toLowerCase())
        }
      } else {
        for (const parent of parents) {
          const lowerParent = parent.toLowerCase()
          if (!visited.has(lowerParent)) {
            queue.push({ sha: lowerParent, currentDepth: currentDepth + 1 })
          }
        }
      }
    }
  }

  return {
    commitsToFetch: Array.from(commitsToFetch),
    newBoundary: Array.from(newBoundary),
    unshallowedCommits: Array.from(unshallowed)
  }
}

// ============================================================================
// Helper Functions
// ============================================================================

/**
 * Parse the contents of a .git/shallow file.
 *
 * @description
 * Parses the shallow file format, which contains one SHA-1 hash
 * per line. Invalid lines are filtered out.
 *
 * @param content - Contents of the shallow file
 * @returns Array of valid SHA-1 hashes
 *
 * @internal
 */
function parseShallowFile(content: string): string[] {
  return content
    .split('\n')
    .map(line => line.trim().toLowerCase())
    .filter(line => SHA1_REGEX.test(line))
}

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
export function formatShallowFile(commits: string[]): string {
  if (commits.length === 0) return ''
  return commits.map(c => c.toLowerCase()).join('\n') + '\n'
}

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
export function isValidSha(sha: string): boolean {
  return SHA1_REGEX.test(sha)
}

// ============================================================================
// Protocol Integration
// ============================================================================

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
export function generateShallowProtocolLines(
  shallowCommits: string[],
  unshallowCommits: string[]
): string[] {
  const lines: string[] = []

  for (const sha of shallowCommits) {
    lines.push(`shallow ${sha.toLowerCase()}`)
  }

  for (const sha of unshallowCommits) {
    lines.push(`unshallow ${sha.toLowerCase()}`)
  }

  return lines
}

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
export function parseShallowProtocolLines(lines: string[]): {
  clientShallow: string[]
  depth?: number
  deepenSince?: number
  deepenNot?: string[]
} {
  const clientShallow: string[] = []
  let depth: number | undefined
  let deepenSince: number | undefined
  const deepenNot: string[] = []

  for (const line of lines) {
    if (line.startsWith('shallow ')) {
      const sha = line.slice(8).trim()
      if (isValidSha(sha)) {
        clientShallow.push(sha.toLowerCase())
      }
    } else if (line.startsWith('deepen ')) {
      depth = parseInt(line.slice(7).trim(), 10)
    } else if (line.startsWith('deepen-since ')) {
      deepenSince = parseInt(line.slice(13).trim(), 10)
    } else if (line.startsWith('deepen-not ')) {
      deepenNot.push(line.slice(11).trim())
    }
  }

  return {
    clientShallow,
    depth: depth !== undefined && !isNaN(depth) ? depth : undefined,
    deepenSince: deepenSince !== undefined && !isNaN(deepenSince) ? deepenSince : undefined,
    deepenNot: deepenNot.length > 0 ? deepenNot : undefined
  }
}
