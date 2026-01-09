/**
 * @fileoverview gitx pack-refs command
 *
 * This module implements the `gitx pack-refs` command which packs
 * loose refs into the packed-refs file for better performance.
 *
 * @module cli/commands/pack-refs
 *
 * @example
 * ```bash
 * # Pack all refs
 * gitx pack-refs --all
 *
 * # Pack and prune stale refs
 * gitx pack-refs --prune
 *
 * # Dry run to see what would be done
 * gitx pack-refs --all --dry-run
 * ```
 */

import * as fs from 'fs/promises'
import * as path from 'path'
import type { CommandContext } from '../index'
import {
  PackedRefsManager,
  PackedRefsBackend,
  PackRefsOptions,
  parsePackedRefs,
  serializePackedRefs
} from '../../refs/packed-refs'

// ============================================================================
// Types
// ============================================================================

/**
 * Options for the pack-refs command.
 */
export interface PackRefsCommandOptions {
  /** Pack all refs, including those already packed */
  all?: boolean
  /** Remove stale packed refs */
  prune?: boolean
  /** Dry run - show what would be done */
  dryRun?: boolean
  /** Quiet mode */
  quiet?: boolean
}

// ============================================================================
// Command Handler
// ============================================================================

/**
 * Handler for the gitx pack-refs command.
 *
 * @param ctx - Command context with cwd, args, options
 * @throws Error if not in a git repository
 */
export async function packRefsCommand(ctx: CommandContext): Promise<void> {
  const { cwd, options, stdout, stderr: _stderr } = ctx

  // Check if we're in a git repository
  const gitDir = path.join(cwd, '.git')
  try {
    await fs.access(gitDir)
  } catch {
    throw new Error('not a git repository')
  }

  // Create file system backend
  const backend = createFileSystemBackend(gitDir)

  // Create manager and pack refs
  const manager = new PackedRefsManager(backend)

  const packOptions: PackRefsOptions = {
    all: options.all ?? false,
    prune: options.prune ?? false,
    dryRun: options.dryRun ?? false
  }

  const result = await manager.packRefs(packOptions)

  // Output result
  if (!options.quiet && !options.q) {
    if (options.dryRun) {
      stdout('Dry run mode - no changes made')
    }

    if (result.packed > 0) {
      stdout(`Packed ${result.packed} ref${result.packed !== 1 ? 's' : ''}`)
      if (!options.quiet) {
        for (const ref of result.packedRefs) {
          stdout(`  ${ref}`)
        }
      }
    }

    if (result.pruned > 0) {
      stdout(`Pruned ${result.pruned} stale ref${result.pruned !== 1 ? 's' : ''}`)
      if (!options.quiet) {
        for (const ref of result.prunedRefs) {
          stdout(`  ${ref}`)
        }
      }
    }

    if (result.packed === 0 && result.pruned === 0) {
      stdout('Nothing to pack')
    } else {
      stdout(`Total refs in packed-refs: ${result.total}`)
    }
  }
}

// ============================================================================
// File System Backend
// ============================================================================

/**
 * Create a file system backend for packed-refs operations.
 *
 * @param gitDir - Path to the .git directory
 * @returns PackedRefsBackend implementation
 */
export function createFileSystemBackend(gitDir: string): PackedRefsBackend {
  const packedRefsPath = path.join(gitDir, 'packed-refs')
  const refsDir = path.join(gitDir, 'refs')

  return {
    async readPackedRefsFile(): Promise<string | null> {
      try {
        return await fs.readFile(packedRefsPath, 'utf8')
      } catch {
        return null
      }
    },

    async writePackedRefsFile(content: string): Promise<void> {
      await fs.writeFile(packedRefsPath, content, 'utf8')
    },

    async listLooseRefs(): Promise<Array<{ name: string; sha: string }>> {
      const refs: Array<{ name: string; sha: string }> = []

      async function walkDir(dir: string, prefix: string): Promise<void> {
        try {
          const entries = await fs.readdir(dir, { withFileTypes: true })

          for (const entry of entries) {
            const entryPath = path.join(dir, entry.name)
            const refName = prefix ? `${prefix}/${entry.name}` : entry.name

            if (entry.isDirectory()) {
              await walkDir(entryPath, refName)
            } else if (entry.isFile()) {
              try {
                const content = await fs.readFile(entryPath, 'utf8')
                const sha = content.trim()
                // Only include if it looks like a SHA (direct ref)
                if (/^[0-9a-f]{40}$/i.test(sha)) {
                  refs.push({ name: `refs/${refName}`, sha })
                }
              } catch {
                // Skip unreadable files
              }
            }
          }
        } catch {
          // Directory doesn't exist or is unreadable
        }
      }

      await walkDir(refsDir, '')
      return refs
    },

    async deleteLooseRef(name: string): Promise<boolean> {
      const refPath = path.join(gitDir, name)
      try {
        await fs.unlink(refPath)
        return true
      } catch {
        return false
      }
    },

    async looseRefExists(name: string): Promise<boolean> {
      const refPath = path.join(gitDir, name)
      try {
        await fs.access(refPath)
        return true
      } catch {
        return false
      }
    },

    async readLooseRef(name: string): Promise<string | null> {
      const refPath = path.join(gitDir, name)
      try {
        const content = await fs.readFile(refPath, 'utf8')
        return content.trim()
      } catch {
        return null
      }
    }
  }
}

// ============================================================================
// Exported Functions for Direct Use
// ============================================================================

/**
 * Pack refs in a repository.
 *
 * @param gitDir - Path to the .git directory
 * @param options - Pack options
 * @returns Pack result with statistics
 *
 * @example
 * ```typescript
 * const result = await packRefs('/path/to/.git', { all: true })
 * console.log(`Packed ${result.packed} refs`)
 * ```
 */
export async function packRefs(
  gitDir: string,
  options: PackRefsOptions = {}
): Promise<{
  packed: number
  pruned: number
  total: number
  packedRefs: string[]
  prunedRefs: string[]
}> {
  const backend = createFileSystemBackend(gitDir)
  const manager = new PackedRefsManager(backend)
  return manager.packRefs(options)
}

/**
 * Read packed refs from a repository.
 *
 * @param gitDir - Path to the .git directory
 * @returns Map of ref names to SHA values
 *
 * @example
 * ```typescript
 * const refs = await readPackedRefs('/path/to/.git')
 * for (const [name, sha] of refs) {
 *   console.log(`${name} -> ${sha}`)
 * }
 * ```
 */
export async function readPackedRefs(gitDir: string): Promise<Map<string, string>> {
  const packedRefsPath = path.join(gitDir, 'packed-refs')
  try {
    const content = await fs.readFile(packedRefsPath, 'utf8')
    return parsePackedRefs(content)
  } catch {
    return new Map()
  }
}

/**
 * Write packed refs to a repository.
 *
 * @param gitDir - Path to the .git directory
 * @param refs - Map of ref names to SHA values
 *
 * @example
 * ```typescript
 * const refs = new Map([
 *   ['refs/heads/main', 'abc123...'],
 *   ['refs/tags/v1.0.0', 'def456...']
 * ])
 * await writePackedRefs('/path/to/.git', refs)
 * ```
 */
export async function writePackedRefs(
  gitDir: string,
  refs: Map<string, string>
): Promise<void> {
  const packedRefsPath = path.join(gitDir, 'packed-refs')
  const content = serializePackedRefs(refs)
  await fs.writeFile(packedRefsPath, content, 'utf8')
}
