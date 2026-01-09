/**
 * @fileoverview Packed-refs support for Git reference storage
 *
 * This module provides functionality for reading, writing, and managing
 * the packed-refs file, which stores many refs efficiently in a single file.
 *
 * **Key Concepts**:
 * - The packed-refs file stores refs in a space-efficient format
 * - Loose refs (individual files) take precedence over packed refs
 * - Packing refs improves performance for repositories with many refs
 * - The pack-refs command consolidates loose refs into packed-refs
 *
 * @module refs/packed-refs
 *
 * @example
 * ```typescript
 * import { PackedRefsManager, parsePackedRefs, serializePackedRefs } from './refs/packed-refs'
 *
 * // Create manager with filesystem backend
 * const manager = new PackedRefsManager(gitDir)
 *
 * // Pack all refs
 * await manager.packRefs({ all: true })
 *
 * // Pack and prune stale refs
 * await manager.packRefs({ prune: true })
 * ```
 */

import { parsePackedRefs, serializePackedRefs, isValidSha } from './storage'

// Re-export parsing functions for convenience
export { parsePackedRefs, serializePackedRefs }

// ============================================================================
// Types and Interfaces
// ============================================================================

/**
 * Options for the pack-refs operation.
 *
 * @description
 * Controls which refs are packed and how stale refs are handled.
 */
export interface PackRefsOptions {
  /**
   * Pack all refs, including those already packed.
   * Without this, only loose refs are added to packed-refs.
   */
  all?: boolean

  /**
   * Remove stale refs from packed-refs file.
   * A ref is stale if there's a corresponding loose ref that overrides it.
   */
  prune?: boolean

  /**
   * Dry run - show what would be done without actually doing it.
   */
  dryRun?: boolean

  /**
   * Include tags in packing (default: true).
   */
  includeTags?: boolean

  /**
   * Include branches in packing (default: true).
   */
  includeBranches?: boolean
}

/**
 * Result of a pack-refs operation.
 *
 * @description
 * Contains statistics about the packing operation.
 */
export interface PackRefsResult {
  /** Number of refs that were packed */
  packed: number

  /** Number of refs that were pruned */
  pruned: number

  /** Total number of refs in packed-refs after operation */
  total: number

  /** List of ref names that were packed */
  packedRefs: string[]

  /** List of ref names that were pruned */
  prunedRefs: string[]
}

/**
 * Represents a peeled ref (for annotated tags).
 *
 * @description
 * Annotated tags can have a "peeled" value that points to the
 * underlying commit/object.
 */
export interface PeeledRef {
  /** The SHA of the ref itself (tag object for annotated tags) */
  sha: string

  /** The SHA of the peeled object (the commit the tag points to) */
  peeledSha?: string
}

/**
 * Backend interface for packed-refs file operations.
 *
 * @description
 * Implement this interface to provide file system access
 * for packed-refs operations.
 */
export interface PackedRefsBackend {
  /**
   * Read the packed-refs file content.
   *
   * @returns The raw content of the packed-refs file, or null if it doesn't exist
   */
  readPackedRefsFile(): Promise<string | null>

  /**
   * Write the packed-refs file.
   *
   * @param content - The content to write to packed-refs
   */
  writePackedRefsFile(content: string): Promise<void>

  /**
   * List all loose refs in the refs directory.
   *
   * @returns Array of { name, sha } for all loose refs
   */
  listLooseRefs(): Promise<Array<{ name: string; sha: string }>>

  /**
   * Delete a loose ref file.
   *
   * @param name - The full ref name (e.g., 'refs/heads/main')
   * @returns True if the file was deleted
   */
  deleteLooseRef(name: string): Promise<boolean>

  /**
   * Check if a loose ref exists.
   *
   * @param name - The full ref name
   * @returns True if the loose ref exists
   */
  looseRefExists(name: string): Promise<boolean>

  /**
   * Read a loose ref's SHA.
   *
   * @param name - The full ref name
   * @returns The SHA or null if not found
   */
  readLooseRef(name: string): Promise<string | null>
}

/**
 * Error thrown when a packed-refs operation fails.
 */
export class PackedRefsError extends Error {
  /**
   * Create a new PackedRefsError.
   *
   * @param message - Human-readable error message
   * @param code - Error code for programmatic handling
   */
  constructor(
    message: string,
    public readonly code: PackedRefsErrorCode
  ) {
    super(message)
    this.name = 'PackedRefsError'
  }
}

/**
 * Error codes for packed-refs operations.
 */
export type PackedRefsErrorCode =
  | 'PARSE_ERROR'
  | 'WRITE_ERROR'
  | 'LOCK_ERROR'
  | 'INVALID_FORMAT'

// ============================================================================
// PackedRefsManager Class
// ============================================================================

/**
 * Manager for packed-refs file operations.
 *
 * @description
 * Provides a high-level API for managing the packed-refs file,
 * including packing loose refs, pruning stale refs, and reading
 * refs with proper loose/packed precedence.
 *
 * @example
 * ```typescript
 * const manager = new PackedRefsManager(backend)
 *
 * // Read a ref (checks loose first, then packed)
 * const sha = await manager.getRef('refs/heads/main')
 *
 * // Pack all loose refs
 * const result = await manager.packRefs({ all: true })
 * console.log(`Packed ${result.packed} refs`)
 *
 * // Prune stale entries
 * await manager.packRefs({ prune: true })
 * ```
 */
export class PackedRefsManager {
  /**
   * Create a new PackedRefsManager.
   *
   * @param backend - The backend for file operations
   */
  constructor(private backend: PackedRefsBackend) {}

  /**
   * Get the packed refs map.
   *
   * @description
   * Reads and parses the packed-refs file.
   *
   * @returns Map of ref names to SHA values
   */
  async getPackedRefs(): Promise<Map<string, string>> {
    const content = await this.backend.readPackedRefsFile()
    if (!content) {
      return new Map()
    }
    return parsePackedRefs(content)
  }

  /**
   * Get the packed refs with peeled information.
   *
   * @description
   * Reads packed-refs and includes peeled SHA for annotated tags.
   *
   * @returns Map of ref names to PeeledRef objects
   */
  async getPackedRefsWithPeeled(): Promise<Map<string, PeeledRef>> {
    const content = await this.backend.readPackedRefsFile()
    if (!content) {
      return new Map()
    }
    return parsePackedRefsWithPeeled(content)
  }

  /**
   * Get a ref by name, respecting loose/packed precedence.
   *
   * @description
   * Loose refs take precedence over packed refs. This method
   * checks for a loose ref first, then falls back to packed.
   *
   * @param name - Full ref name
   * @returns The SHA or null if not found
   *
   * @example
   * ```typescript
   * const sha = await manager.getRef('refs/heads/main')
   * if (sha) {
   *   console.log(`main is at ${sha}`)
   * }
   * ```
   */
  async getRef(name: string): Promise<string | null> {
    // Check loose ref first (loose takes precedence)
    const looseSha = await this.backend.readLooseRef(name)
    if (looseSha) {
      return looseSha
    }

    // Fall back to packed ref
    const packed = await this.getPackedRefs()
    return packed.get(name) ?? null
  }

  /**
   * Check if a ref exists (loose or packed).
   *
   * @param name - Full ref name
   * @returns True if the ref exists
   */
  async refExists(name: string): Promise<boolean> {
    const sha = await this.getRef(name)
    return sha !== null
  }

  /**
   * Pack loose refs into the packed-refs file.
   *
   * @description
   * Consolidates loose ref files into the packed-refs file.
   * By default, only packs refs that are not already in packed-refs.
   * With --all, repacks everything. With --prune, removes stale entries.
   *
   * @param options - Pack options
   * @returns Result with statistics
   *
   * @example
   * ```typescript
   * // Pack all loose refs
   * const result = await manager.packRefs()
   * console.log(`Packed ${result.packed} refs`)
   *
   * // Pack and prune
   * const result = await manager.packRefs({ all: true, prune: true })
   * console.log(`Packed ${result.packed}, pruned ${result.pruned}`)
   * ```
   */
  async packRefs(options: PackRefsOptions = {}): Promise<PackRefsResult> {
    const {
      all = false,
      prune = false,
      dryRun = false,
      includeTags = true,
      includeBranches = true
    } = options

    // Get current packed refs
    const currentPacked = await this.getPackedRefs()

    // Get all loose refs
    const looseRefs = await this.backend.listLooseRefs()

    // Filter refs to pack
    const refsToPack = looseRefs.filter(ref => {
      // Skip HEAD (never packed)
      if (ref.name === 'HEAD') {
        return false
      }

      // Filter by type
      if (!includeBranches && ref.name.startsWith('refs/heads/')) {
        return false
      }
      if (!includeTags && ref.name.startsWith('refs/tags/')) {
        return false
      }

      // If not --all, only pack refs not already in packed-refs
      if (!all && currentPacked.has(ref.name)) {
        return false
      }

      return true
    })

    // Build new packed refs map
    const newPacked = new Map<string, string>()

    // Start with existing packed refs (unless --all, which rebuilds)
    if (!all) {
      currentPacked.forEach((sha, name) => {
        newPacked.set(name, sha)
      })
    }

    // Add/update refs from loose
    const packedRefs: string[] = []
    for (const ref of refsToPack) {
      if (!newPacked.has(ref.name) || newPacked.get(ref.name) !== ref.sha) {
        packedRefs.push(ref.name)
      }
      newPacked.set(ref.name, ref.sha)
    }

    // If --all, also include loose refs that were already packed (to update values)
    if (all) {
      for (const ref of looseRefs) {
        if (ref.name === 'HEAD') continue
        if (!includeBranches && ref.name.startsWith('refs/heads/')) continue
        if (!includeTags && ref.name.startsWith('refs/tags/')) continue

        if (!packedRefs.includes(ref.name)) {
          packedRefs.push(ref.name)
        }
        newPacked.set(ref.name, ref.sha)
      }
    }

    // Prune stale refs if requested
    const prunedRefs: string[] = []
    if (prune) {
      // A packed ref is stale if there's no corresponding loose ref
      // and the SHA doesn't match any existing object
      // For simplicity, we just remove packed refs that have a different
      // value in loose refs (the loose ref takes precedence anyway)
      const entries = Array.from(currentPacked.entries())
      for (const [name, packedSha] of entries) {
        const looseSha = await this.backend.readLooseRef(name)
        if (looseSha && looseSha !== packedSha) {
          // Loose ref exists with different value - packed entry is stale
          newPacked.delete(name)
          prunedRefs.push(name)
        }
      }
    }

    // Write the new packed-refs file
    if (!dryRun) {
      const content = serializePackedRefs(newPacked)
      await this.backend.writePackedRefsFile(content)
    }

    return {
      packed: packedRefs.length,
      pruned: prunedRefs.length,
      total: newPacked.size,
      packedRefs,
      prunedRefs
    }
  }

  /**
   * Remove a ref from the packed-refs file.
   *
   * @description
   * Removes a single ref from packed-refs. Used when deleting
   * a ref that was packed.
   *
   * @param name - Full ref name to remove
   * @returns True if the ref was removed
   */
  async removePackedRef(name: string): Promise<boolean> {
    const packed = await this.getPackedRefs()

    if (!packed.has(name)) {
      return false
    }

    packed.delete(name)

    const content = serializePackedRefs(packed)
    await this.backend.writePackedRefsFile(content)

    return true
  }

  /**
   * Add or update a ref in the packed-refs file.
   *
   * @description
   * Updates a single ref in packed-refs without full repacking.
   *
   * @param name - Full ref name
   * @param sha - SHA to store
   */
  async updatePackedRef(name: string, sha: string): Promise<void> {
    if (!isValidSha(sha)) {
      throw new PackedRefsError(`Invalid SHA: ${sha}`, 'INVALID_FORMAT')
    }

    const packed = await this.getPackedRefs()
    packed.set(name, sha)

    const content = serializePackedRefs(packed)
    await this.backend.writePackedRefsFile(content)
  }
}

// ============================================================================
// Parsing Functions
// ============================================================================

/**
 * Parse packed-refs content with peeled information.
 *
 * @description
 * Extended parsing that includes peeled SHA for annotated tags.
 * The peeled SHA appears on a line starting with ^ immediately
 * after the tag ref line.
 *
 * @param content - Raw packed-refs file content
 * @returns Map of ref names to PeeledRef objects
 *
 * @example
 * ```typescript
 * const content = `# pack-refs with: peeled
 * abc123 refs/tags/v1.0.0
 * ^def456
 * `
 * const refs = parsePackedRefsWithPeeled(content)
 * const tag = refs.get('refs/tags/v1.0.0')
 * console.log(tag.sha)       // 'abc123' (tag object)
 * console.log(tag.peeledSha) // 'def456' (underlying commit)
 * ```
 */
export function parsePackedRefsWithPeeled(content: string): Map<string, PeeledRef> {
  const refs = new Map<string, PeeledRef>()

  if (!content) {
    return refs
  }

  const lines = content.split(/\r?\n/)
  let lastRefName: string | null = null

  for (const line of lines) {
    const trimmed = line.trim()

    // Skip empty lines
    if (!trimmed) {
      continue
    }

    // Skip comment lines
    if (trimmed.startsWith('#')) {
      continue
    }

    // Handle peeled entries (lines starting with ^)
    if (trimmed.startsWith('^')) {
      if (lastRefName) {
        const peeledSha = trimmed.slice(1).trim()
        const existing = refs.get(lastRefName)
        if (existing) {
          existing.peeledSha = peeledSha
        }
      }
      continue
    }

    // Parse "sha refname" format
    const spaceIndex = trimmed.indexOf(' ')
    if (spaceIndex > 0) {
      const sha = trimmed.slice(0, spaceIndex)
      const refName = trimmed.slice(spaceIndex + 1)
      refs.set(refName, { sha })
      lastRefName = refName
    }
  }

  return refs
}

/**
 * Serialize refs to packed-refs format with peeled information.
 *
 * @description
 * Creates packed-refs content including peeled SHA for annotated tags.
 *
 * @param refs - Map of ref names to PeeledRef objects
 * @returns Packed-refs file content
 *
 * @example
 * ```typescript
 * const refs = new Map([
 *   ['refs/tags/v1.0.0', { sha: 'abc123', peeledSha: 'def456' }]
 * ])
 * const content = serializePackedRefsWithPeeled(refs)
 * ```
 */
export function serializePackedRefsWithPeeled(refs: Map<string, PeeledRef>): string {
  const lines: string[] = ['# pack-refs with: peeled fully-peeled sorted']

  // Sort refs alphabetically
  const sortedRefs = Array.from(refs.entries()).sort((a, b) => a[0].localeCompare(b[0]))

  for (const [refName, ref] of sortedRefs) {
    lines.push(`${ref.sha} ${refName}`)
    if (ref.peeledSha) {
      lines.push(`^${ref.peeledSha}`)
    }
  }

  return lines.join('\n') + '\n'
}

// ============================================================================
// Convenience Functions
// ============================================================================

/**
 * Check if packed-refs file has a specific header trait.
 *
 * @description
 * The packed-refs header can indicate various traits like 'peeled',
 * 'fully-peeled', 'sorted'. This checks for a specific trait.
 *
 * @param content - Raw packed-refs content
 * @param trait - Trait to check for (e.g., 'peeled', 'sorted')
 * @returns True if the trait is present
 *
 * @example
 * ```typescript
 * const content = '# pack-refs with: peeled fully-peeled sorted\n...'
 * hasPackedRefsTrait(content, 'sorted') // true
 * hasPackedRefsTrait(content, 'custom') // false
 * ```
 */
export function hasPackedRefsTrait(content: string, trait: string): boolean {
  const firstLine = content.split('\n')[0]
  if (!firstLine.startsWith('# pack-refs with:')) {
    return false
  }
  return firstLine.includes(trait)
}

/**
 * Get the packed-refs header traits.
 *
 * @param content - Raw packed-refs content
 * @returns Array of trait strings
 */
export function getPackedRefsTraits(content: string): string[] {
  const firstLine = content.split('\n')[0]
  const match = firstLine.match(/^# pack-refs with:\s*(.*)$/)
  if (!match) {
    return []
  }
  return match[1].trim().split(/\s+/)
}
