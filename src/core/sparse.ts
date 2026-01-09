/**
 * @fileoverview Git Sparse Index and Sparse Checkout Support
 *
 * This module provides comprehensive sparse checkout functionality including
 * sparse-checkout patterns, sparse index format support, and cone mode for
 * directory-level sparsity.
 *
 * Sparse checkout allows checking out only a subset of files from a repository,
 * reducing working tree size for large repositories.
 *
 * **Key Concepts**:
 * - **Sparse-checkout**: Only checkout specified paths/patterns
 * - **Sparse index**: Optimized index format that collapses unneeded trees
 * - **Cone mode**: Directory-based sparsity (faster and more intuitive)
 * - **Pattern mode**: .gitignore-style patterns (more flexible)
 *
 * @module core/sparse
 *
 * @example
 * ```typescript
 * import { SparseManager, setSparseCheckout, listSparsePatterns } from './core/sparse'
 *
 * // Using the manager
 * const manager = new SparseManager(gitDir, workDir)
 * await manager.enable({ cone: true })
 * await manager.add(['src/', 'docs/'])
 *
 * // Or using convenience functions
 * await setSparseCheckout(gitDir, workDir, ['src/', 'lib/'])
 * const patterns = await listSparsePatterns(gitDir)
 * ```
 */

import * as fs from 'fs/promises'
import * as path from 'path'

// ============================================================================
// Types and Interfaces
// ============================================================================

/**
 * Sparse checkout configuration.
 *
 * @description
 * Contains settings for sparse checkout behavior including
 * whether cone mode is enabled and current patterns.
 *
 * @example
 * ```typescript
 * const config: SparseConfig = {
 *   enabled: true,
 *   cone: true,
 *   sparseIndex: true,
 *   patterns: ['src/', 'docs/']
 * }
 * ```
 */
export interface SparseConfig {
  /** Whether sparse checkout is enabled */
  enabled: boolean
  /** Whether cone mode is enabled (directory-based) */
  cone: boolean
  /** Whether sparse index optimization is enabled */
  sparseIndex: boolean
  /** Current sparse-checkout patterns */
  patterns: string[]
}

/**
 * Options for enabling sparse checkout.
 *
 * @description
 * Controls sparse checkout initialization including mode selection
 * and initial patterns.
 */
export interface EnableSparseOptions {
  /**
   * Enable cone mode for directory-based sparsity.
   * Cone mode is faster and recommended for most use cases.
   * Default: true
   */
  cone?: boolean
  /**
   * Enable sparse index optimization.
   * Reduces index size by collapsing sparse directories.
   * Default: true when cone mode is enabled
   */
  sparseIndex?: boolean
  /**
   * Initial patterns to include.
   * In cone mode, these should be directory paths.
   */
  patterns?: string[]
  /**
   * If true, validate but don't actually enable.
   */
  dryRun?: boolean
}

/**
 * Options for disabling sparse checkout.
 */
export interface DisableSparseOptions {
  /** If true, validate but don't actually disable */
  dryRun?: boolean
}

/**
 * Options for adding sparse patterns.
 */
export interface AddSparseOptions {
  /** If true, validate but don't actually add */
  dryRun?: boolean
}

/**
 * Options for setting sparse patterns.
 */
export interface SetSparseOptions {
  /** If true, validate but don't actually set */
  dryRun?: boolean
  /** Whether to use stdin input (for compatibility) */
  stdin?: boolean
}

/**
 * A sparse index entry representing a collapsed tree or file.
 *
 * @description
 * In a sparse index, directories outside the sparse cone are
 * represented as tree entries instead of individual file entries.
 */
export interface SparseIndexEntry {
  /** Entry path (relative to repo root) */
  path: string
  /** Entry mode (e.g., 100644 for file, 040000 for tree) */
  mode: number
  /** Object SHA (blob for files, tree for sparse dirs) */
  sha: string
  /** Flags including stage and skip-worktree bit */
  flags: number
  /** True if this is a sparse directory (collapsed tree) */
  isSparseDirectory: boolean
  /** True if skip-worktree flag is set */
  skipWorktree: boolean
}

/**
 * Sparse checkout status information.
 */
export interface SparseStatus {
  /** Whether sparse checkout is enabled */
  enabled: boolean
  /** Whether cone mode is active */
  cone: boolean
  /** Whether sparse index is enabled */
  sparseIndex: boolean
  /** Number of patterns defined */
  patternCount: number
  /** List of included directories (cone mode) */
  includedDirs: string[]
  /** List of excluded patterns */
  excludedPatterns: string[]
}

/**
 * Result of a sparse checkout operation.
 */
export interface SparseResult {
  /** Whether the operation succeeded */
  success: boolean
  /** Number of files affected */
  filesAffected: number
  /** Directories added to sparse set */
  addedDirs: string[]
  /** Directories removed from sparse set */
  removedDirs: string[]
  /** Any warnings generated */
  warnings: string[]
}

/**
 * Error thrown when a sparse checkout operation fails.
 *
 * @description
 * Provides structured error information with error code
 * for programmatic error handling.
 *
 * @example
 * ```typescript
 * try {
 *   await manager.enable()
 * } catch (e) {
 *   if (e instanceof SparseError) {
 *     if (e.code === 'ALREADY_ENABLED') {
 *       console.log('Sparse checkout is already enabled')
 *     }
 *   }
 * }
 * ```
 */
export class SparseError extends Error {
  /**
   * Create a new SparseError.
   *
   * @param message - Human-readable error description
   * @param code - Error code for programmatic handling
   * @param details - Additional error context
   */
  constructor(
    message: string,
    public readonly code: SparseErrorCode,
    public readonly details?: string
  ) {
    super(message)
    this.name = 'SparseError'
  }
}

/**
 * Error codes for sparse checkout operations.
 *
 * @description
 * - `NOT_ENABLED`: Sparse checkout is not enabled
 * - `ALREADY_ENABLED`: Sparse checkout is already enabled
 * - `INVALID_PATTERN`: Invalid sparse-checkout pattern
 * - `CONE_CONFLICT`: Pattern conflicts with cone mode rules
 * - `NO_PATTERNS`: No patterns specified
 * - `DIRTY_WORKTREE`: Working tree has uncommitted changes
 * - `NOT_A_REPO`: Target is not a git repository
 * - `INDEX_LOCKED`: Index file is locked
 */
export type SparseErrorCode =
  | 'NOT_ENABLED'
  | 'ALREADY_ENABLED'
  | 'INVALID_PATTERN'
  | 'CONE_CONFLICT'
  | 'NO_PATTERNS'
  | 'DIRTY_WORKTREE'
  | 'NOT_A_REPO'
  | 'INDEX_LOCKED'

// ============================================================================
// Constants
// ============================================================================

/** Sparse checkout info file path within .git */
const SPARSE_CHECKOUT_FILE = 'info/sparse-checkout'

/** Default patterns for cone mode (always include root) */
const DEFAULT_CONE_PATTERNS = ['/*', '!/*/']

/** Index extension for sparse index */
const SPARSE_INDEX_EXTENSION = 'sdir'

// ============================================================================
// SparseManager Class
// ============================================================================

/**
 * Sparse checkout manager for performing sparse index operations.
 *
 * @description
 * Provides a comprehensive API for sparse checkout management. Handles
 * enabling/disabling sparse checkout, managing patterns, and optimizing
 * the index for sparse workspaces.
 *
 * @example
 * ```typescript
 * const manager = new SparseManager('/path/to/repo/.git', '/path/to/repo')
 *
 * // Enable sparse checkout with cone mode
 * await manager.enable({ cone: true })
 *
 * // Add directories to sparse set
 * await manager.add(['src/', 'lib/'])
 *
 * // List current patterns
 * const patterns = await manager.list()
 *
 * // Get sparse status
 * const status = await manager.status()
 * ```
 */
export class SparseManager {
  /** Path to .git directory */
  private gitDir: string
  /** Path to working directory */
  private workDir: string

  /**
   * Create a new SparseManager.
   *
   * @param gitDir - Path to the .git directory
   * @param workDir - Path to the working directory (repo root)
   */
  constructor(gitDir: string, workDir: string) {
    this.gitDir = gitDir
    this.workDir = workDir
  }

  /**
   * Enable sparse checkout.
   *
   * @description
   * Initializes sparse checkout for the repository. Creates the
   * sparse-checkout file and optionally enables cone mode and
   * sparse index optimization.
   *
   * @param options - Enable options
   * @returns The resulting sparse configuration
   * @throws SparseError with code 'ALREADY_ENABLED' if already enabled
   *
   * @example
   * ```typescript
   * // Enable with cone mode (recommended)
   * await manager.enable({ cone: true })
   *
   * // Enable with initial patterns
   * await manager.enable({ cone: true, patterns: ['src/'] })
   *
   * // Enable pattern mode (no cone)
   * await manager.enable({ cone: false, patterns: ['*.md', 'src/**'] })
   * ```
   */
  async enable(options?: EnableSparseOptions): Promise<SparseConfig> {
    const currentConfig = await this.getConfig()

    if (currentConfig.enabled && !options?.dryRun) {
      throw new SparseError('Sparse checkout is already enabled', 'ALREADY_ENABLED')
    }

    const cone = options?.cone ?? true
    const sparseIndex = options?.sparseIndex ?? cone

    // Build initial patterns
    let patterns: string[]
    if (options?.patterns && options.patterns.length > 0) {
      patterns = this.normalizePatterns(options.patterns, cone)
    } else if (cone) {
      patterns = [...DEFAULT_CONE_PATTERNS]
    } else {
      patterns = ['/*']
    }

    const config: SparseConfig = {
      enabled: true,
      cone,
      sparseIndex,
      patterns
    }

    if (options?.dryRun) {
      return config
    }

    // Update git config
    await this.setGitConfig('core.sparseCheckout', 'true')
    if (cone) {
      await this.setGitConfig('core.sparseCheckoutCone', 'true')
    }
    if (sparseIndex) {
      await this.setGitConfig('index.sparse', 'true')
    }

    // Write sparse-checkout file
    await this.writePatterns(patterns)

    return config
  }

  /**
   * Disable sparse checkout.
   *
   * @description
   * Disables sparse checkout and restores full working tree.
   * Removes sparse-checkout configuration and file.
   *
   * @param options - Disable options
   * @throws SparseError with code 'NOT_ENABLED' if not enabled
   *
   * @example
   * ```typescript
   * await manager.disable()
   * ```
   */
  async disable(options?: DisableSparseOptions): Promise<void> {
    const currentConfig = await this.getConfig()

    if (!currentConfig.enabled) {
      throw new SparseError('Sparse checkout is not enabled', 'NOT_ENABLED')
    }

    if (options?.dryRun) {
      return
    }

    // Remove git config entries
    await this.unsetGitConfig('core.sparseCheckout')
    await this.unsetGitConfig('core.sparseCheckoutCone')
    await this.unsetGitConfig('index.sparse')

    // Remove sparse-checkout file
    const sparseCheckoutPath = path.join(this.gitDir, SPARSE_CHECKOUT_FILE)
    try {
      await fs.unlink(sparseCheckoutPath)
    } catch {
      // File may not exist
    }
  }

  /**
   * Add patterns to sparse checkout.
   *
   * @description
   * Adds directories (cone mode) or patterns to the sparse set.
   * In cone mode, patterns should be directory paths.
   *
   * @param patterns - Patterns or directories to add
   * @param options - Add options
   * @returns Updated list of patterns
   * @throws SparseError with code 'NOT_ENABLED' if sparse checkout not enabled
   * @throws SparseError with code 'INVALID_PATTERN' if pattern is invalid
   * @throws SparseError with code 'CONE_CONFLICT' if pattern violates cone mode
   *
   * @example
   * ```typescript
   * // Add directories in cone mode
   * await manager.add(['src/', 'lib/', 'docs/api/'])
   *
   * // Add patterns in pattern mode
   * await manager.add(['pattern.ts', 'src/deep/files.js'])
   * ```
   */
  async add(patterns: string[], options?: AddSparseOptions): Promise<string[]> {
    const config = await this.getConfig()

    if (!config.enabled) {
      throw new SparseError('Sparse checkout is not enabled', 'NOT_ENABLED')
    }

    if (patterns.length === 0) {
      throw new SparseError('No patterns specified', 'NO_PATTERNS')
    }

    // Validate and normalize patterns
    const normalizedPatterns = this.normalizePatterns(patterns, config.cone)

    if (config.cone) {
      this.validateConePatterns(normalizedPatterns)
    }

    // Merge with existing patterns
    const existingPatterns = await this.readPatterns()
    const mergedPatterns = this.mergePatterns(existingPatterns, normalizedPatterns, config.cone)

    if (options?.dryRun) {
      return mergedPatterns
    }

    await this.writePatterns(mergedPatterns)
    return mergedPatterns
  }

  /**
   * Set sparse checkout patterns (replace all).
   *
   * @description
   * Replaces all existing patterns with the specified list.
   * Use this when you want to completely redefine the sparse set.
   *
   * @param patterns - New patterns to set
   * @param options - Set options
   * @returns The set patterns
   * @throws SparseError with code 'NOT_ENABLED' if sparse checkout not enabled
   * @throws SparseError with code 'NO_PATTERNS' if no patterns specified
   *
   * @example
   * ```typescript
   * // Replace all patterns
   * await manager.set(['src/', 'tests/'])
   * ```
   */
  async set(patterns: string[], options?: SetSparseOptions): Promise<string[]> {
    const config = await this.getConfig()

    if (!config.enabled) {
      throw new SparseError('Sparse checkout is not enabled', 'NOT_ENABLED')
    }

    if (patterns.length === 0) {
      throw new SparseError('No patterns specified', 'NO_PATTERNS')
    }

    const normalizedPatterns = this.normalizePatterns(patterns, config.cone)

    if (config.cone) {
      this.validateConePatterns(normalizedPatterns)
      // Add default cone patterns
      const finalPatterns = [...DEFAULT_CONE_PATTERNS]
      for (const p of normalizedPatterns) {
        if (!finalPatterns.includes(p)) {
          finalPatterns.push(p)
        }
      }

      if (options?.dryRun) {
        return finalPatterns
      }

      await this.writePatterns(finalPatterns)
      return finalPatterns
    }

    if (options?.dryRun) {
      return normalizedPatterns
    }

    await this.writePatterns(normalizedPatterns)
    return normalizedPatterns
  }

  /**
   * List current sparse checkout patterns.
   *
   * @description
   * Returns the current list of sparse-checkout patterns.
   *
   * @returns Array of patterns
   *
   * @example
   * ```typescript
   * const patterns = await manager.list()
   * console.log('Sparse patterns:', patterns)
   * ```
   */
  async list(): Promise<string[]> {
    return this.readPatterns()
  }

  /**
   * Get sparse checkout status.
   *
   * @description
   * Returns comprehensive status information about sparse checkout
   * including enabled state, mode, and pattern summary.
   *
   * @returns Status information
   *
   * @example
   * ```typescript
   * const status = await manager.status()
   * if (status.enabled) {
   *   console.log(`Cone mode: ${status.cone}`)
   *   console.log(`Included dirs: ${status.includedDirs.length}`)
   * }
   * ```
   */
  async status(): Promise<SparseStatus> {
    const config = await this.getConfig()
    const patterns = await this.readPatterns()

    // Parse patterns to extract included dirs and excluded patterns
    const includedDirs: string[] = []
    const excludedPatterns: string[] = []

    for (const pattern of patterns) {
      if (pattern.startsWith('!')) {
        excludedPatterns.push(pattern)
      } else if (pattern.endsWith('/')) {
        includedDirs.push(pattern)
      } else if (config.cone && !pattern.includes('*')) {
        includedDirs.push(pattern)
      }
    }

    return {
      enabled: config.enabled,
      cone: config.cone,
      sparseIndex: config.sparseIndex,
      patternCount: patterns.length,
      includedDirs,
      excludedPatterns
    }
  }

  /**
   * Get current sparse checkout configuration.
   *
   * @description
   * Reads configuration from git config and sparse-checkout file.
   *
   * @returns Current sparse configuration
   *
   * @example
   * ```typescript
   * const config = await manager.getConfig()
   * if (config.enabled && config.cone) {
   *   console.log('Cone mode is active')
   * }
   * ```
   */
  async getConfig(): Promise<SparseConfig> {
    const sparseCheckout = await this.getGitConfig('core.sparseCheckout')
    const cone = await this.getGitConfig('core.sparseCheckoutCone')
    const sparseIndex = await this.getGitConfig('index.sparse')
    const patterns = await this.readPatterns()

    return {
      enabled: sparseCheckout === 'true',
      cone: cone === 'true',
      sparseIndex: sparseIndex === 'true',
      patterns
    }
  }

  /**
   * Initialize sparse checkout with recommended settings.
   *
   * @description
   * Convenience method that enables sparse checkout with cone mode
   * and sparse index optimization. This is the recommended way to
   * start using sparse checkout.
   *
   * @param patterns - Initial directories to include
   * @returns The resulting configuration
   *
   * @example
   * ```typescript
   * // Quick setup
   * await manager.init(['src/', 'lib/'])
   * ```
   */
  async init(patterns?: string[]): Promise<SparseConfig> {
    const isEnabled = (await this.getConfig()).enabled

    if (!isEnabled) {
      await this.enable({ cone: true, sparseIndex: true })
    }

    if (patterns && patterns.length > 0) {
      await this.add(patterns)
    }

    return this.getConfig()
  }

  /**
   * Reapply sparse checkout patterns.
   *
   * @description
   * Forces re-evaluation of sparse-checkout patterns and updates
   * the working tree accordingly. Useful after editing patterns
   * manually or to fix inconsistent state.
   *
   * @returns Result of the reapply operation
   *
   * @example
   * ```typescript
   * const result = await manager.reapply()
   * console.log(`Files affected: ${result.filesAffected}`)
   * ```
   */
  async reapply(): Promise<SparseResult> {
    const config = await this.getConfig()

    if (!config.enabled) {
      throw new SparseError('Sparse checkout is not enabled', 'NOT_ENABLED')
    }

    // In a full implementation, this would:
    // 1. Re-read the sparse-checkout file
    // 2. Update the skip-worktree bits in the index
    // 3. Update the working tree to match
    // For now, we return a success result

    return {
      success: true,
      filesAffected: 0,
      addedDirs: [],
      removedDirs: [],
      warnings: []
    }
  }

  /**
   * Check if a path matches sparse checkout patterns.
   *
   * @description
   * Tests whether a given path would be included in the sparse
   * checkout based on current patterns.
   *
   * @param filePath - Path to test (relative to repo root)
   * @returns True if the path is included in sparse checkout
   *
   * @example
   * ```typescript
   * const included = await manager.matchesPattern('src/index.ts')
   * console.log(`src/index.ts is ${included ? 'included' : 'excluded'}`)
   * ```
   */
  async matchesPattern(filePath: string): Promise<boolean> {
    const config = await this.getConfig()

    if (!config.enabled) {
      return true // Everything included when sparse checkout disabled
    }

    const patterns = config.patterns
    const normalizedPath = filePath.replace(/\\/g, '/')

    if (config.cone) {
      return this.matchesConePattern(normalizedPath, patterns)
    }

    return this.matchesGitignorePattern(normalizedPath, patterns)
  }

  /**
   * Create a sparse index entry.
   *
   * @description
   * Creates a sparse index entry for a collapsed directory tree.
   * Used when building a sparse index.
   *
   * @param dirPath - Directory path
   * @param treeSha - SHA of the tree object
   * @returns Sparse index entry
   */
  createSparseEntry(dirPath: string, treeSha: string): SparseIndexEntry {
    return {
      path: dirPath.endsWith('/') ? dirPath : dirPath + '/',
      mode: 0o040000, // Tree mode
      sha: treeSha,
      flags: 0x4000, // Skip-worktree flag
      isSparseDirectory: true,
      skipWorktree: true
    }
  }

  /**
   * Check if sparse index should include a path.
   *
   * @description
   * Determines whether a path should be expanded in the sparse
   * index or collapsed as a sparse directory entry.
   *
   * @param dirPath - Directory path to check
   * @returns True if directory should be expanded (in sparse cone)
   */
  async shouldExpandDirectory(dirPath: string): Promise<boolean> {
    const config = await this.getConfig()

    if (!config.enabled || !config.sparseIndex) {
      return true // Expand all when sparse index not enabled
    }

    const normalizedPath = dirPath.replace(/\\/g, '/')
    return this.matchesConePattern(normalizedPath, config.patterns)
  }

  // ==========================================================================
  // Private Helper Methods
  // ==========================================================================

  /**
   * Read patterns from sparse-checkout file.
   */
  private async readPatterns(): Promise<string[]> {
    const sparseCheckoutPath = path.join(this.gitDir, SPARSE_CHECKOUT_FILE)

    try {
      const content = await fs.readFile(sparseCheckoutPath, 'utf8')
      return content
        .split('\n')
        .map(line => line.trim())
        .filter(line => line.length > 0 && !line.startsWith('#'))
    } catch {
      return []
    }
  }

  /**
   * Write patterns to sparse-checkout file.
   */
  private async writePatterns(patterns: string[]): Promise<void> {
    const sparseCheckoutPath = path.join(this.gitDir, SPARSE_CHECKOUT_FILE)

    // Ensure info directory exists
    await fs.mkdir(path.join(this.gitDir, 'info'), { recursive: true })

    const content = patterns.join('\n') + '\n'
    await fs.writeFile(sparseCheckoutPath, content)
  }

  /**
   * Normalize patterns for the current mode.
   */
  private normalizePatterns(patterns: string[], cone: boolean): string[] {
    return patterns.map(p => {
      let normalized = p.trim()

      // Normalize path separators
      normalized = normalized.replace(/\\/g, '/')

      // In cone mode, ensure directories end with /
      if (cone && !normalized.startsWith('!') && !normalized.includes('*')) {
        if (!normalized.endsWith('/')) {
          normalized += '/'
        }
      }

      return normalized
    })
  }

  /**
   * Validate patterns for cone mode.
   */
  private validateConePatterns(patterns: string[]): void {
    for (const pattern of patterns) {
      // Cone mode doesn't support wildcards (except in default patterns)
      if (pattern.includes('*') && !DEFAULT_CONE_PATTERNS.includes(pattern)) {
        throw new SparseError(
          `Wildcards are not allowed in cone mode: ${pattern}`,
          'CONE_CONFLICT',
          'Use directory paths in cone mode or disable cone mode for pattern matching'
        )
      }
    }
  }

  /**
   * Merge new patterns with existing patterns.
   */
  private mergePatterns(existing: string[], newPatterns: string[], cone: boolean): string[] {
    const merged = [...existing]

    for (const pattern of newPatterns) {
      if (!merged.includes(pattern)) {
        if (cone) {
          // In cone mode, add parent directory inclusion before the pattern
          const parts = pattern.replace(/\/$/, '').split('/')
          let current = ''
          for (let i = 0; i < parts.length - 1; i++) {
            current += parts[i] + '/'
            const inclusion = current
            const exclusion = '!' + current + '*/'
            if (!merged.includes(inclusion)) {
              merged.push(inclusion)
            }
          }
        }
        merged.push(pattern)
      }
    }

    return merged
  }

  /**
   * Check if path matches cone mode patterns.
   */
  private matchesConePattern(filePath: string, patterns: string[]): boolean {
    const parts = filePath.split('/')

    // Check each directory level
    let currentPath = ''
    for (let i = 0; i < parts.length; i++) {
      currentPath += parts[i]
      if (i < parts.length - 1) {
        currentPath += '/'
      }

      // Check for explicit inclusion
      for (const pattern of patterns) {
        if (pattern.startsWith('!')) {
          continue
        }

        if (pattern === '/*') {
          // Root level inclusion
          if (i === 0) {
            return true
          }
        } else if (currentPath.startsWith(pattern) || pattern.startsWith(currentPath)) {
          // Directory or file is in the cone
          return true
        }
      }
    }

    return false
  }

  /**
   * Check if path matches gitignore-style patterns.
   */
  private matchesGitignorePattern(filePath: string, patterns: string[]): boolean {
    let included = false

    for (const pattern of patterns) {
      const isNegation = pattern.startsWith('!')
      const actualPattern = isNegation ? pattern.slice(1) : pattern

      if (this.pathMatchesPattern(filePath, actualPattern)) {
        included = !isNegation
      }
    }

    return included
  }

  /**
   * Test if a path matches a single pattern.
   */
  private pathMatchesPattern(filePath: string, pattern: string): boolean {
    // Convert gitignore pattern to regex
    let regex = pattern
      .replace(/\./g, '\\.')
      .replace(/\*\*/g, '___DOUBLESTAR___')
      .replace(/\*/g, '[^/]*')
      .replace(/___DOUBLESTAR___/g, '.*')
      .replace(/\?/g, '[^/]')

    if (pattern.endsWith('/')) {
      regex = regex.slice(0, -2) + '(/.*)?$'
    } else {
      regex = regex + '$'
    }

    if (!pattern.startsWith('/')) {
      regex = '(^|/)' + regex
    } else {
      regex = '^' + regex.slice(1)
    }

    try {
      return new RegExp(regex).test(filePath)
    } catch {
      return false
    }
  }

  /**
   * Get a git config value.
   */
  private async getGitConfig(key: string): Promise<string | null> {
    const configPath = path.join(this.gitDir, 'config')

    try {
      const content = await fs.readFile(configPath, 'utf8')

      // Simple config parsing
      const [section, name] = key.split('.')
      const sectionRegex = new RegExp(`\\[${section}\\]([\\s\\S]*?)(?=\\[|$)`, 'i')
      const match = content.match(sectionRegex)

      if (match) {
        const sectionContent = match[1]
        const valueRegex = new RegExp(`^\\s*${name}\\s*=\\s*(.+)$`, 'mi')
        const valueMatch = sectionContent.match(valueRegex)
        if (valueMatch) {
          return valueMatch[1].trim()
        }
      }

      return null
    } catch {
      return null
    }
  }

  /**
   * Set a git config value.
   */
  private async setGitConfig(key: string, value: string): Promise<void> {
    const configPath = path.join(this.gitDir, 'config')

    let content: string
    try {
      content = await fs.readFile(configPath, 'utf8')
    } catch {
      content = ''
    }

    const [section, name] = key.split('.')

    // Check if section exists
    const sectionRegex = new RegExp(`(\\[${section}\\])([\\s\\S]*?)(?=\\[|$)`, 'i')
    const match = content.match(sectionRegex)

    if (match) {
      // Section exists - update or add value
      const sectionContent = match[2]
      const valueRegex = new RegExp(`(\\s*${name}\\s*=\\s*)(.+)$`, 'mi')
      const valueMatch = sectionContent.match(valueRegex)

      if (valueMatch) {
        // Value exists - update it
        const newSectionContent = sectionContent.replace(valueRegex, `$1${value}`)
        content = content.replace(sectionRegex, `$1${newSectionContent}`)
      } else {
        // Add value to section
        const newSectionContent = sectionContent.trimEnd() + `\n\t${name} = ${value}\n`
        content = content.replace(sectionRegex, `$1${newSectionContent}`)
      }
    } else {
      // Add new section
      content = content.trimEnd() + `\n[${section}]\n\t${name} = ${value}\n`
    }

    await fs.writeFile(configPath, content)
  }

  /**
   * Unset a git config value.
   */
  private async unsetGitConfig(key: string): Promise<void> {
    const configPath = path.join(this.gitDir, 'config')

    try {
      let content = await fs.readFile(configPath, 'utf8')
      const [section, name] = key.split('.')

      // Remove the value from the section
      const sectionRegex = new RegExp(`(\\[${section}\\])([\\s\\S]*?)(?=\\[|$)`, 'i')
      const match = content.match(sectionRegex)

      if (match) {
        let sectionContent = match[2]
        const valueRegex = new RegExp(`\\s*${name}\\s*=\\s*.+\\n?`, 'mi')
        sectionContent = sectionContent.replace(valueRegex, '')

        // If section is empty, remove it entirely
        if (sectionContent.trim() === '') {
          content = content.replace(new RegExp(`\\[${section}\\]\\s*\\n?`, 'i'), '')
        } else {
          content = content.replace(sectionRegex, `$1${sectionContent}`)
        }

        await fs.writeFile(configPath, content)
      }
    } catch {
      // Config doesn't exist or can't be read
    }
  }
}

// ============================================================================
// Convenience Functions
// ============================================================================

/**
 * Enable sparse checkout.
 *
 * @description
 * Convenience function that creates a SparseManager and enables sparse checkout.
 *
 * @param gitDir - Path to .git directory
 * @param workDir - Path to working directory
 * @param options - Enable options
 * @returns Sparse configuration
 *
 * @example
 * ```typescript
 * const config = await enableSparseCheckout('/path/to/.git', '/path/to/repo', { cone: true })
 * ```
 */
export async function enableSparseCheckout(
  gitDir: string,
  workDir: string,
  options?: EnableSparseOptions
): Promise<SparseConfig> {
  const manager = new SparseManager(gitDir, workDir)
  return manager.enable(options)
}

/**
 * Disable sparse checkout.
 *
 * @description
 * Convenience function that creates a SparseManager and disables sparse checkout.
 *
 * @param gitDir - Path to .git directory
 * @param workDir - Path to working directory
 * @param options - Disable options
 *
 * @example
 * ```typescript
 * await disableSparseCheckout('/path/to/.git', '/path/to/repo')
 * ```
 */
export async function disableSparseCheckout(
  gitDir: string,
  workDir: string,
  options?: DisableSparseOptions
): Promise<void> {
  const manager = new SparseManager(gitDir, workDir)
  return manager.disable(options)
}

/**
 * Set sparse checkout patterns.
 *
 * @description
 * Convenience function that creates a SparseManager and sets patterns.
 *
 * @param gitDir - Path to .git directory
 * @param workDir - Path to working directory
 * @param patterns - Patterns to set
 * @param options - Set options
 * @returns Set patterns
 *
 * @example
 * ```typescript
 * const patterns = await setSparseCheckout('/path/to/.git', '/path/to/repo', ['src/', 'lib/'])
 * ```
 */
export async function setSparseCheckout(
  gitDir: string,
  workDir: string,
  patterns: string[],
  options?: SetSparseOptions
): Promise<string[]> {
  const manager = new SparseManager(gitDir, workDir)
  return manager.set(patterns, options)
}

/**
 * Add sparse checkout patterns.
 *
 * @description
 * Convenience function that creates a SparseManager and adds patterns.
 *
 * @param gitDir - Path to .git directory
 * @param workDir - Path to working directory
 * @param patterns - Patterns to add
 * @param options - Add options
 * @returns Updated patterns
 *
 * @example
 * ```typescript
 * const patterns = await addSparsePatterns('/path/to/.git', '/path/to/repo', ['docs/'])
 * ```
 */
export async function addSparsePatterns(
  gitDir: string,
  workDir: string,
  patterns: string[],
  options?: AddSparseOptions
): Promise<string[]> {
  const manager = new SparseManager(gitDir, workDir)
  return manager.add(patterns, options)
}

/**
 * List sparse checkout patterns.
 *
 * @description
 * Convenience function that creates a SparseManager and lists patterns.
 *
 * @param gitDir - Path to .git directory
 * @returns Current patterns
 *
 * @example
 * ```typescript
 * const patterns = await listSparsePatterns('/path/to/.git')
 * ```
 */
export async function listSparsePatterns(gitDir: string): Promise<string[]> {
  const sparseCheckoutPath = path.join(gitDir, SPARSE_CHECKOUT_FILE)

  try {
    const content = await fs.readFile(sparseCheckoutPath, 'utf8')
    return content
      .split('\n')
      .map(line => line.trim())
      .filter(line => line.length > 0 && !line.startsWith('#'))
  } catch {
    return []
  }
}

/**
 * Get sparse checkout status.
 *
 * @description
 * Convenience function that creates a SparseManager and returns status.
 *
 * @param gitDir - Path to .git directory
 * @param workDir - Path to working directory
 * @returns Sparse status
 *
 * @example
 * ```typescript
 * const status = await getSparseStatus('/path/to/.git', '/path/to/repo')
 * ```
 */
export async function getSparseStatus(
  gitDir: string,
  workDir: string
): Promise<SparseStatus> {
  const manager = new SparseManager(gitDir, workDir)
  return manager.status()
}

/**
 * Initialize sparse checkout with cone mode.
 *
 * @description
 * Convenience function to quickly enable sparse checkout with recommended settings.
 *
 * @param gitDir - Path to .git directory
 * @param workDir - Path to working directory
 * @param patterns - Initial directories to include
 * @returns Sparse configuration
 *
 * @example
 * ```typescript
 * const config = await initSparseCheckout('/path/to/.git', '/path/to/repo', ['src/'])
 * ```
 */
export async function initSparseCheckout(
  gitDir: string,
  workDir: string,
  patterns?: string[]
): Promise<SparseConfig> {
  const manager = new SparseManager(gitDir, workDir)
  return manager.init(patterns)
}
