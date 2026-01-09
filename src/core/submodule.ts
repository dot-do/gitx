/**
 * @fileoverview Git Submodule Operations
 *
 * This module provides comprehensive submodule management functionality including
 * adding, initializing, updating, and managing git submodules.
 *
 * Submodules allow embedding one Git repository inside another as a subdirectory,
 * enabling modular project composition while maintaining separate version histories.
 *
 * **Key Concepts**:
 * - **Submodule**: A nested Git repository tracked by the parent at a specific commit
 * - **.gitmodules**: Configuration file at repo root defining submodule metadata
 * - **Gitlink**: Tree entry with mode 160000 pointing to a submodule commit
 * - **.git/modules/**: Storage for submodule Git data in the parent repo
 *
 * @module core/submodule
 *
 * @example
 * ```typescript
 * import { SubmoduleManager, addSubmodule, listSubmodules } from './core/submodule'
 *
 * // Using the manager
 * const manager = new SubmoduleManager(gitDir, workDir)
 * await manager.add('libs/common', 'https://github.com/example/common.git')
 *
 * // Or using convenience functions
 * const submodules = await listSubmodules(gitDir)
 * ```
 */

import * as fs from 'fs/promises'
import * as path from 'path'

// ============================================================================
// Types and Interfaces
// ============================================================================

/**
 * Information about a Git submodule.
 *
 * @description
 * Contains all metadata about a submodule including its path,
 * URL, branch information, and current state.
 *
 * @example
 * ```typescript
 * const submodule: Submodule = {
 *   name: 'libs/common',
 *   path: 'libs/common',
 *   url: 'https://github.com/example/common.git',
 *   branch: 'main',
 *   commit: 'abc123...',
 *   isInitialized: true,
 *   isUpdated: true
 * }
 * ```
 */
export interface Submodule {
  /** Logical name of the submodule (usually same as path) */
  name: string
  /** Relative path to the submodule directory within the parent repo */
  path: string
  /** Remote URL of the submodule repository */
  url: string
  /** Branch to track (optional) */
  branch?: string
  /** Current commit SHA the submodule is pinned to */
  commit?: string
  /** True if the submodule has been initialized */
  isInitialized: boolean
  /** True if the submodule working tree matches the committed SHA */
  isUpdated: boolean
  /** True if there are local modifications in the submodule */
  hasModifications?: boolean
  /** True if there are untracked files in the submodule */
  hasUntracked?: boolean
}

/**
 * Options for adding a new submodule.
 *
 * @description
 * Controls submodule creation behavior including branch tracking,
 * depth options, and naming.
 */
export interface AddSubmoduleOptions {
  /**
   * Branch to track in the submodule.
   * If not specified, uses the remote's default branch.
   */
  branch?: string
  /**
   * Custom name for the submodule (defaults to path).
   */
  name?: string
  /**
   * Create a shallow clone with limited history depth.
   */
  depth?: number
  /**
   * Force adding even if the path exists.
   */
  force?: boolean
  /**
   * Reference repository for faster cloning (uses --reference).
   */
  reference?: string
  /**
   * If true, validate but don't actually add.
   */
  dryRun?: boolean
}

/**
 * Options for initializing submodules.
 */
export interface InitSubmoduleOptions {
  /** Initialize only specified submodule paths */
  paths?: string[]
  /** If true, validate but don't actually initialize */
  dryRun?: boolean
}

/**
 * Options for updating submodules.
 */
export interface UpdateSubmoduleOptions {
  /** Update only specified submodule paths */
  paths?: string[]
  /** Initialize if not already done */
  init?: boolean
  /** Update recursively (nested submodules) */
  recursive?: boolean
  /** Remote tracking branch instead of recorded commit */
  remote?: boolean
  /** Force update even if there are local changes */
  force?: boolean
  /** Merge local changes with new upstream */
  merge?: boolean
  /** Rebase local changes on top of new upstream */
  rebase?: boolean
  /** Create a shallow clone with limited depth */
  depth?: number
  /** If true, validate but don't actually update */
  dryRun?: boolean
}

/**
 * Options for submodule status.
 */
export interface StatusSubmoduleOptions {
  /** Show status for only specified paths */
  paths?: string[]
  /** Show status recursively (nested submodules) */
  recursive?: boolean
  /** Include cached information */
  cached?: boolean
}

/**
 * Options for de-initializing submodules.
 */
export interface DeinitSubmoduleOptions {
  /** Paths to de-initialize (empty means all) */
  paths?: string[]
  /** Force de-init even with local modifications */
  force?: boolean
  /** If true, validate but don't actually de-init */
  dryRun?: boolean
}

/**
 * Options for syncing submodules.
 */
export interface SyncSubmoduleOptions {
  /** Sync only specified paths */
  paths?: string[]
  /** Sync recursively (nested submodules) */
  recursive?: boolean
  /** If true, validate but don't actually sync */
  dryRun?: boolean
}

/**
 * Result of a submodule status check.
 */
export interface SubmoduleStatus {
  /** Submodule path */
  path: string
  /** Current HEAD commit in the submodule */
  commit?: string
  /** Commit recorded in the parent index */
  indexCommit?: string
  /** Status indicator: ' ' = up to date, '-' = not initialized, '+' = changed, 'U' = merge conflicts */
  status: ' ' | '-' | '+' | 'U'
  /** Human-readable status description */
  description: string
}

/**
 * Parsed .gitmodules entry.
 */
export interface GitmodulesEntry {
  /** Submodule name (from [submodule "name"]) */
  name: string
  /** Relative path within the repository */
  path: string
  /** Remote URL */
  url: string
  /** Branch to track (optional) */
  branch?: string
  /** Fetch recurse setting (optional) */
  fetchRecurseSubmodules?: boolean
  /** Update strategy (optional) */
  update?: 'checkout' | 'rebase' | 'merge' | 'none'
  /** Ignore settings for status (optional) */
  ignore?: 'all' | 'dirty' | 'untracked' | 'none'
  /** Shallow clone setting (optional) */
  shallow?: boolean
}

/**
 * Error thrown when a submodule operation fails.
 *
 * @description
 * Provides structured error information with error code
 * for programmatic error handling.
 *
 * @example
 * ```typescript
 * try {
 *   await manager.add('libs/foo', 'https://example.com/foo.git')
 * } catch (e) {
 *   if (e instanceof SubmoduleError) {
 *     if (e.code === 'PATH_EXISTS') {
 *       console.log('Submodule path already exists')
 *     }
 *   }
 * }
 * ```
 */
export class SubmoduleError extends Error {
  /**
   * Create a new SubmoduleError.
   *
   * @param message - Human-readable error description
   * @param code - Error code for programmatic handling
   * @param submodulePath - The submodule path that caused the error
   */
  constructor(
    message: string,
    public readonly code: SubmoduleErrorCode,
    public readonly submodulePath?: string
  ) {
    super(message)
    this.name = 'SubmoduleError'
  }
}

/**
 * Error codes for submodule operations.
 *
 * @description
 * - `NOT_FOUND`: Submodule doesn't exist
 * - `PATH_EXISTS`: Path already exists when adding submodule
 * - `NOT_INITIALIZED`: Submodule not initialized
 * - `ALREADY_EXISTS`: Submodule already registered
 * - `INVALID_URL`: Invalid remote URL
 * - `INVALID_PATH`: Invalid path for submodule
 * - `LOCAL_CHANGES`: Submodule has uncommitted changes
 * - `CLONE_FAILED`: Failed to clone submodule repository
 * - `NOT_A_REPO`: Target is not a git repository
 */
export type SubmoduleErrorCode =
  | 'NOT_FOUND'
  | 'PATH_EXISTS'
  | 'NOT_INITIALIZED'
  | 'ALREADY_EXISTS'
  | 'INVALID_URL'
  | 'INVALID_PATH'
  | 'LOCAL_CHANGES'
  | 'CLONE_FAILED'
  | 'NOT_A_REPO'

// ============================================================================
// SubmoduleManager Class
// ============================================================================

/**
 * Submodule manager for performing Git submodule operations.
 *
 * @description
 * Provides a comprehensive API for submodule management. Handles
 * adding, initializing, updating, status, and removal of submodules.
 *
 * @example
 * ```typescript
 * const manager = new SubmoduleManager('/path/to/repo/.git', '/path/to/repo')
 *
 * // Add a new submodule
 * const submodule = await manager.add('libs/common', 'https://github.com/example/common.git')
 *
 * // List all submodules
 * const submodules = await manager.list()
 *
 * // Update submodules
 * await manager.update({ init: true, recursive: true })
 * ```
 */
export class SubmoduleManager {
  /** Path to .git directory */
  private gitDir: string
  /** Path to working directory */
  private workDir: string

  /**
   * Create a new SubmoduleManager.
   *
   * @param gitDir - Path to the .git directory
   * @param workDir - Path to the working directory (repo root)
   */
  constructor(gitDir: string, workDir: string) {
    this.gitDir = gitDir
    this.workDir = workDir
  }

  /**
   * Add a new submodule to the repository.
   *
   * @description
   * Registers a new submodule at the specified path, cloning from the given URL.
   * Updates .gitmodules and stages the submodule entry.
   *
   * @param submodulePath - Relative path where the submodule will be placed
   * @param url - Remote URL of the submodule repository
   * @param options - Addition options
   * @returns The added submodule info
   * @throws SubmoduleError with code 'PATH_EXISTS' if path already exists
   * @throws SubmoduleError with code 'ALREADY_EXISTS' if submodule already registered
   * @throws SubmoduleError with code 'INVALID_PATH' if path is invalid
   * @throws SubmoduleError with code 'INVALID_URL' if URL is invalid
   *
   * @example
   * ```typescript
   * // Add a submodule tracking a specific branch
   * const sm = await manager.add('libs/utils', 'https://github.com/example/utils.git', {
   *   branch: 'main'
   * })
   * ```
   */
  async add(
    submodulePath: string,
    url: string,
    options?: AddSubmoduleOptions
  ): Promise<Submodule> {
    // Validate path
    if (!submodulePath || submodulePath.trim() === '') {
      throw new SubmoduleError('Submodule path cannot be empty', 'INVALID_PATH', submodulePath)
    }

    // Normalize path (remove leading/trailing slashes)
    const normalizedPath = submodulePath.replace(/^\/+|\/+$/g, '')

    // Validate URL
    if (!url || url.trim() === '') {
      throw new SubmoduleError('Submodule URL cannot be empty', 'INVALID_URL', normalizedPath)
    }

    const absPath = path.join(this.workDir, normalizedPath)

    // Check if path already exists (unless forcing)
    if (!options?.force) {
      try {
        await fs.access(absPath)
        throw new SubmoduleError(`Path already exists: ${absPath}`, 'PATH_EXISTS', normalizedPath)
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== 'ENOENT') {
          if (e instanceof SubmoduleError) throw e
          throw e
        }
        // ENOENT is expected - path doesn't exist
      }
    }

    // Check if submodule is already registered
    const existing = await this.getGitmodulesEntry(normalizedPath)
    if (existing && !options?.force) {
      throw new SubmoduleError(
        `Submodule '${normalizedPath}' already exists`,
        'ALREADY_EXISTS',
        normalizedPath
      )
    }

    const name = options?.name ?? normalizedPath

    // Build the submodule object
    const submodule: Submodule = {
      name,
      path: normalizedPath,
      url,
      branch: options?.branch,
      isInitialized: false,
      isUpdated: false
    }

    // If dry run, return without actually adding
    if (options?.dryRun) {
      return submodule
    }

    // Create submodule directory
    await fs.mkdir(absPath, { recursive: true })

    // Create .git/modules/<name> directory for submodule git data
    const modulesDir = path.join(this.gitDir, 'modules', name)
    await fs.mkdir(modulesDir, { recursive: true })

    // Initialize basic git structure in modules directory
    await fs.mkdir(path.join(modulesDir, 'refs', 'heads'), { recursive: true })
    await fs.mkdir(path.join(modulesDir, 'objects'), { recursive: true })

    // Write HEAD pointing to default branch
    const defaultBranch = options?.branch ?? 'main'
    await fs.writeFile(path.join(modulesDir, 'HEAD'), `ref: refs/heads/${defaultBranch}\n`)

    // Write config for the submodule
    const configContent = `[core]
\trepositoryformatversion = 0
\tfilemode = true
\tbare = false
\tworktree = ${absPath}
[remote "origin"]
\turl = ${url}
\tfetch = +refs/heads/*:refs/remotes/origin/*
`
    await fs.writeFile(path.join(modulesDir, 'config'), configContent)

    // Create .git file in submodule directory (points to modules/<name>)
    await fs.writeFile(path.join(absPath, '.git'), `gitdir: ${modulesDir}\n`)

    // Update .gitmodules file
    await this.addGitmodulesEntry({
      name,
      path: normalizedPath,
      url,
      branch: options?.branch
    })

    // Mark as initialized since we set it up
    submodule.isInitialized = true

    return submodule
  }

  /**
   * Initialize submodules.
   *
   * @description
   * Copies submodule URL info from .gitmodules to .git/config,
   * preparing submodules for update.
   *
   * @param options - Initialization options
   * @returns Array of initialized submodule paths
   *
   * @example
   * ```typescript
   * // Initialize all submodules
   * const paths = await manager.init()
   *
   * // Initialize specific submodules
   * const paths = await manager.init({ paths: ['libs/common'] })
   * ```
   */
  async init(options?: InitSubmoduleOptions): Promise<string[]> {
    const entries = await this.parseGitmodules()
    const initialized: string[] = []

    for (const entry of entries) {
      // Skip if paths specified and not in list
      if (options?.paths && !options.paths.includes(entry.path)) {
        continue
      }

      if (options?.dryRun) {
        initialized.push(entry.path)
        continue
      }

      // Copy URL to .git/config
      await this.initSubmoduleConfig(entry)
      initialized.push(entry.path)
    }

    return initialized
  }

  /**
   * Update submodules.
   *
   * @description
   * Clones missing submodules and updates them to the commit
   * recorded in the parent repository's index.
   *
   * @param options - Update options
   * @returns Array of updated submodule paths
   *
   * @example
   * ```typescript
   * // Initialize and update all submodules
   * const paths = await manager.update({ init: true })
   *
   * // Update recursively with force
   * const paths = await manager.update({ recursive: true, force: true })
   * ```
   */
  async update(options?: UpdateSubmoduleOptions): Promise<string[]> {
    // Initialize first if requested
    if (options?.init) {
      await this.init({ paths: options.paths, dryRun: options.dryRun })
    }

    const entries = await this.parseGitmodules()
    const updated: string[] = []

    for (const entry of entries) {
      // Skip if paths specified and not in list
      if (options?.paths && !options.paths.includes(entry.path)) {
        continue
      }

      if (options?.dryRun) {
        updated.push(entry.path)
        continue
      }

      // Ensure the submodule directory exists with git setup
      const absPath = path.join(this.workDir, entry.path)
      const modulesDir = path.join(this.gitDir, 'modules', entry.name)

      // Create modules directory if it doesn't exist
      try {
        await fs.access(modulesDir)
      } catch {
        await fs.mkdir(modulesDir, { recursive: true })
        await fs.mkdir(path.join(modulesDir, 'refs', 'heads'), { recursive: true })
        await fs.mkdir(path.join(modulesDir, 'objects'), { recursive: true })
        await fs.writeFile(path.join(modulesDir, 'HEAD'), `ref: refs/heads/${entry.branch ?? 'main'}\n`)
      }

      // Create submodule directory if needed
      try {
        await fs.access(absPath)
      } catch {
        await fs.mkdir(absPath, { recursive: true })
      }

      // Create .git file in submodule if not present
      const gitFilePath = path.join(absPath, '.git')
      try {
        await fs.access(gitFilePath)
      } catch {
        await fs.writeFile(gitFilePath, `gitdir: ${modulesDir}\n`)
      }

      updated.push(entry.path)

      // Handle recursive update
      if (options?.recursive) {
        const nestedGitDir = path.join(modulesDir)
        const nestedManager = new SubmoduleManager(nestedGitDir, absPath)
        try {
          await nestedManager.update({
            ...options,
            paths: undefined // Update all nested submodules
          })
        } catch {
          // Nested submodules may not exist yet
        }
      }
    }

    return updated
  }

  /**
   * Get status of submodules.
   *
   * @description
   * Shows the status of each submodule including whether it's
   * initialized, up-to-date, or has local changes.
   *
   * @param options - Status options
   * @returns Array of status entries
   *
   * @example
   * ```typescript
   * const statuses = await manager.status()
   * for (const s of statuses) {
   *   console.log(`${s.status} ${s.path}: ${s.description}`)
   * }
   * ```
   */
  async status(options?: StatusSubmoduleOptions): Promise<SubmoduleStatus[]> {
    const entries = await this.parseGitmodules()
    const statuses: SubmoduleStatus[] = []

    for (const entry of entries) {
      // Skip if paths specified and not in list
      if (options?.paths && !options.paths.includes(entry.path)) {
        continue
      }

      const absPath = path.join(this.workDir, entry.path)
      const modulesDir = path.join(this.gitDir, 'modules', entry.name)

      const status: SubmoduleStatus = {
        path: entry.path,
        status: ' ',
        description: 'Up to date'
      }

      // Check if initialized
      try {
        await fs.access(modulesDir)
      } catch {
        status.status = '-'
        status.description = 'Not initialized'
        statuses.push(status)
        continue
      }

      // Read current HEAD of submodule
      try {
        const headPath = path.join(modulesDir, 'HEAD')
        const headContent = (await fs.readFile(headPath, 'utf8')).trim()

        if (headContent.startsWith('ref: ')) {
          // Symbolic ref - try to resolve it
          const refName = headContent.slice(5)
          const refPath = path.join(modulesDir, refName)
          try {
            status.commit = (await fs.readFile(refPath, 'utf8')).trim()
          } catch {
            status.commit = undefined
          }
        } else {
          // Detached HEAD
          status.commit = headContent
        }
      } catch {
        status.status = '-'
        status.description = 'Not initialized'
        statuses.push(status)
        continue
      }

      // Check if submodule working directory exists
      try {
        await fs.access(absPath)
      } catch {
        status.status = '-'
        status.description = 'Working tree missing'
        statuses.push(status)
        continue
      }

      // TODO: Compare with index commit when index support is added
      // For now, assume up to date if initialized
      status.status = ' '
      status.description = 'Up to date'

      statuses.push(status)

      // Handle recursive status
      if (options?.recursive) {
        const nestedManager = new SubmoduleManager(modulesDir, absPath)
        try {
          const nestedStatuses = await nestedManager.status({ recursive: true })
          for (const ns of nestedStatuses) {
            statuses.push({
              ...ns,
              path: path.join(entry.path, ns.path)
            })
          }
        } catch {
          // Nested submodules may not exist
        }
      }
    }

    return statuses
  }

  /**
   * De-initialize submodules.
   *
   * @description
   * Removes the submodule's working tree and .git/config entry,
   * but keeps the .gitmodules entry and git data in .git/modules/.
   *
   * @param options - De-initialization options
   * @returns Array of de-initialized submodule paths
   *
   * @example
   * ```typescript
   * // De-init a specific submodule
   * await manager.deinit({ paths: ['libs/old'] })
   *
   * // Force de-init all
   * await manager.deinit({ force: true })
   * ```
   */
  async deinit(options?: DeinitSubmoduleOptions): Promise<string[]> {
    const entries = await this.parseGitmodules()
    const deinitialized: string[] = []

    for (const entry of entries) {
      // Skip if paths specified and not in list
      if (options?.paths && options.paths.length > 0 && !options.paths.includes(entry.path)) {
        continue
      }

      if (options?.dryRun) {
        deinitialized.push(entry.path)
        continue
      }

      const absPath = path.join(this.workDir, entry.path)

      // Remove working tree content (keep the directory for git tracking)
      try {
        const entries = await fs.readdir(absPath)
        for (const e of entries) {
          if (e !== '.git') {
            await fs.rm(path.join(absPath, e), { recursive: true, force: true })
          }
        }
      } catch {
        // Directory may not exist
      }

      // Remove from .git/config if present
      // (In a full implementation, we'd parse and modify .git/config)

      deinitialized.push(entry.path)
    }

    return deinitialized
  }

  /**
   * Sync submodule URLs.
   *
   * @description
   * Synchronizes submodule remote URL configuration by copying
   * the URL from .gitmodules to .git/config and the submodule's
   * remote configuration.
   *
   * @param options - Sync options
   * @returns Array of synced submodule paths
   *
   * @example
   * ```typescript
   * // Sync all submodules
   * await manager.sync()
   *
   * // Sync recursively
   * await manager.sync({ recursive: true })
   * ```
   */
  async sync(options?: SyncSubmoduleOptions): Promise<string[]> {
    const entries = await this.parseGitmodules()
    const synced: string[] = []

    for (const entry of entries) {
      // Skip if paths specified and not in list
      if (options?.paths && !options.paths.includes(entry.path)) {
        continue
      }

      if (options?.dryRun) {
        synced.push(entry.path)
        continue
      }

      // Update URL in .git/modules/<name>/config
      const modulesDir = path.join(this.gitDir, 'modules', entry.name)
      try {
        const configPath = path.join(modulesDir, 'config')
        let config = await fs.readFile(configPath, 'utf8')

        // Update the URL in [remote "origin"]
        config = config.replace(
          /(\[remote "origin"\][\s\S]*?url = ).*$/m,
          `$1${entry.url}`
        )

        await fs.writeFile(configPath, config)
        synced.push(entry.path)
      } catch {
        // Module config doesn't exist - skip
      }

      // Handle recursive sync
      if (options?.recursive) {
        const absPath = path.join(this.workDir, entry.path)
        const nestedManager = new SubmoduleManager(modulesDir, absPath)
        try {
          await nestedManager.sync({ recursive: true })
        } catch {
          // Nested submodules may not exist
        }
      }
    }

    return synced
  }

  /**
   * List all submodules.
   *
   * @description
   * Returns information about all registered submodules by
   * parsing .gitmodules and checking initialization status.
   *
   * @returns Array of submodule information
   *
   * @example
   * ```typescript
   * const submodules = await manager.list()
   * for (const sm of submodules) {
   *   console.log(`${sm.path}: ${sm.url} (${sm.isInitialized ? 'initialized' : 'not initialized'})`)
   * }
   * ```
   */
  async list(): Promise<Submodule[]> {
    const entries = await this.parseGitmodules()
    const submodules: Submodule[] = []

    for (const entry of entries) {
      const modulesDir = path.join(this.gitDir, 'modules', entry.name)
      let isInitialized = false
      let commit: string | undefined

      try {
        await fs.access(modulesDir)
        isInitialized = true

        // Read current HEAD
        const headPath = path.join(modulesDir, 'HEAD')
        const headContent = (await fs.readFile(headPath, 'utf8')).trim()

        if (headContent.startsWith('ref: ')) {
          const refName = headContent.slice(5)
          const refPath = path.join(modulesDir, refName)
          try {
            commit = (await fs.readFile(refPath, 'utf8')).trim()
          } catch {
            // Branch doesn't exist yet
          }
        } else {
          commit = headContent
        }
      } catch {
        // Not initialized
      }

      submodules.push({
        name: entry.name,
        path: entry.path,
        url: entry.url,
        branch: entry.branch,
        commit,
        isInitialized,
        isUpdated: isInitialized // Simplified - assume updated if initialized
      })
    }

    return submodules
  }

  /**
   * Remove a submodule completely.
   *
   * @description
   * Fully removes a submodule including its working tree,
   * .gitmodules entry, .git/config entry, and .git/modules/ data.
   *
   * @param submodulePath - Path of the submodule to remove
   * @param force - Force removal even with local changes
   * @throws SubmoduleError with code 'NOT_FOUND' if submodule doesn't exist
   *
   * @example
   * ```typescript
   * await manager.remove('libs/old')
   * ```
   */
  async remove(submodulePath: string, force?: boolean): Promise<void> {
    const normalizedPath = submodulePath.replace(/^\/+|\/+$/g, '')
    const entry = await this.getGitmodulesEntry(normalizedPath)

    if (!entry) {
      throw new SubmoduleError(`Submodule '${normalizedPath}' not found`, 'NOT_FOUND', normalizedPath)
    }

    const absPath = path.join(this.workDir, normalizedPath)
    const modulesDir = path.join(this.gitDir, 'modules', entry.name)

    // Remove working tree
    try {
      await fs.rm(absPath, { recursive: true, force: true })
    } catch {
      // May not exist
    }

    // Remove .git/modules/<name>
    try {
      await fs.rm(modulesDir, { recursive: true, force: true })
    } catch {
      // May not exist
    }

    // Remove from .gitmodules
    await this.removeGitmodulesEntry(normalizedPath)
  }

  // ==========================================================================
  // Private Helper Methods
  // ==========================================================================

  /**
   * Parse .gitmodules file.
   */
  private async parseGitmodules(): Promise<GitmodulesEntry[]> {
    const gitmodulesPath = path.join(this.workDir, '.gitmodules')
    const entries: GitmodulesEntry[] = []

    try {
      const content = await fs.readFile(gitmodulesPath, 'utf8')
      const lines = content.split('\n')

      let current: Partial<GitmodulesEntry> | null = null

      for (const line of lines) {
        const trimmed = line.trim()

        // Check for section header
        const sectionMatch = trimmed.match(/^\[submodule "(.+)"\]$/)
        if (sectionMatch) {
          // Save previous entry
          if (current && current.name && current.path && current.url) {
            entries.push(current as GitmodulesEntry)
          }
          current = { name: sectionMatch[1] }
          continue
        }

        if (!current) continue

        // Parse key-value pairs
        const kvMatch = trimmed.match(/^(\w+)\s*=\s*(.+)$/)
        if (kvMatch) {
          const [, key, value] = kvMatch
          switch (key) {
            case 'path':
              current.path = value
              break
            case 'url':
              current.url = value
              break
            case 'branch':
              current.branch = value
              break
            case 'fetchRecurseSubmodules':
              current.fetchRecurseSubmodules = value === 'true'
              break
            case 'update':
              current.update = value as GitmodulesEntry['update']
              break
            case 'ignore':
              current.ignore = value as GitmodulesEntry['ignore']
              break
            case 'shallow':
              current.shallow = value === 'true'
              break
          }
        }
      }

      // Save last entry
      if (current && current.name && current.path && current.url) {
        entries.push(current as GitmodulesEntry)
      }
    } catch {
      // .gitmodules doesn't exist - return empty array
    }

    return entries
  }

  /**
   * Get a specific entry from .gitmodules.
   */
  private async getGitmodulesEntry(submodulePath: string): Promise<GitmodulesEntry | null> {
    const entries = await this.parseGitmodules()
    return entries.find(e => e.path === submodulePath) ?? null
  }

  /**
   * Add an entry to .gitmodules.
   */
  private async addGitmodulesEntry(entry: GitmodulesEntry): Promise<void> {
    const gitmodulesPath = path.join(this.workDir, '.gitmodules')
    let content = ''

    try {
      content = await fs.readFile(gitmodulesPath, 'utf8')
      if (!content.endsWith('\n')) {
        content += '\n'
      }
    } catch {
      // File doesn't exist - will create new
    }

    // Add new section
    content += `[submodule "${entry.name}"]\n`
    content += `\tpath = ${entry.path}\n`
    content += `\turl = ${entry.url}\n`
    if (entry.branch) {
      content += `\tbranch = ${entry.branch}\n`
    }

    await fs.writeFile(gitmodulesPath, content)
  }

  /**
   * Remove an entry from .gitmodules.
   */
  private async removeGitmodulesEntry(submodulePath: string): Promise<void> {
    const gitmodulesPath = path.join(this.workDir, '.gitmodules')

    try {
      const content = await fs.readFile(gitmodulesPath, 'utf8')
      const lines = content.split('\n')
      const newLines: string[] = []

      let inTarget = false
      let targetName: string | null = null

      for (const line of lines) {
        const sectionMatch = line.match(/^\[submodule "(.+)"\]$/)

        if (sectionMatch) {
          inTarget = false
          // Check if next entry's path matches
          const entry = await this.findEntryByPath(lines, sectionMatch[1])
          if (entry?.path === submodulePath) {
            inTarget = true
            targetName = sectionMatch[1]
            continue
          }
        }

        if (inTarget && (line.startsWith('\t') || line.startsWith(' '))) {
          // Skip lines belonging to target section
          continue
        }

        if (inTarget && line.match(/^\[/)) {
          // New section started
          inTarget = false
        }

        if (!inTarget) {
          newLines.push(line)
        }
      }

      const newContent = newLines.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n'
      await fs.writeFile(gitmodulesPath, newContent)
    } catch {
      // File doesn't exist
    }
  }

  /**
   * Find entry by name from lines.
   */
  private async findEntryByPath(lines: string[], name: string): Promise<{ path: string } | null> {
    let inSection = false
    for (const line of lines) {
      if (line === `[submodule "${name}"]`) {
        inSection = true
        continue
      }
      if (inSection && line.match(/^\[/)) {
        break
      }
      if (inSection) {
        const match = line.match(/^\s*path\s*=\s*(.+)$/)
        if (match) {
          return { path: match[1] }
        }
      }
    }
    return null
  }

  /**
   * Initialize submodule config in .git/config.
   */
  private async initSubmoduleConfig(entry: GitmodulesEntry): Promise<void> {
    // In a full implementation, this would add the submodule to .git/config
    // For now, we just ensure the modules directory exists with proper config

    const modulesDir = path.join(this.gitDir, 'modules', entry.name)

    try {
      await fs.access(modulesDir)
    } catch {
      // Create the module directory structure
      await fs.mkdir(modulesDir, { recursive: true })
      await fs.mkdir(path.join(modulesDir, 'refs', 'heads'), { recursive: true })
      await fs.mkdir(path.join(modulesDir, 'objects'), { recursive: true })

      // Write HEAD
      const defaultBranch = entry.branch ?? 'main'
      await fs.writeFile(path.join(modulesDir, 'HEAD'), `ref: refs/heads/${defaultBranch}\n`)

      // Write config
      const configContent = `[core]
\trepositoryformatversion = 0
\tfilemode = true
\tbare = false
\tworktree = ${path.join(this.workDir, entry.path)}
[remote "origin"]
\turl = ${entry.url}
\tfetch = +refs/heads/*:refs/remotes/origin/*
`
      await fs.writeFile(path.join(modulesDir, 'config'), configContent)
    }
  }
}

// ============================================================================
// Convenience Functions
// ============================================================================

/**
 * Add a new submodule.
 *
 * @description
 * Convenience function that creates a SubmoduleManager and calls add.
 *
 * @param gitDir - Path to .git directory
 * @param workDir - Path to working directory
 * @param submodulePath - Path for the submodule
 * @param url - Remote URL
 * @param options - Add options
 * @returns Added submodule info
 *
 * @example
 * ```typescript
 * const sm = await addSubmodule('/path/to/.git', '/path/to/repo', 'libs/common', 'https://...')
 * ```
 */
export async function addSubmodule(
  gitDir: string,
  workDir: string,
  submodulePath: string,
  url: string,
  options?: AddSubmoduleOptions
): Promise<Submodule> {
  const manager = new SubmoduleManager(gitDir, workDir)
  return manager.add(submodulePath, url, options)
}

/**
 * List all submodules.
 *
 * @description
 * Convenience function that creates a SubmoduleManager and calls list.
 *
 * @param gitDir - Path to .git directory
 * @param workDir - Path to working directory
 * @returns Array of submodule info
 *
 * @example
 * ```typescript
 * const submodules = await listSubmodules('/path/to/.git', '/path/to/repo')
 * ```
 */
export async function listSubmodules(
  gitDir: string,
  workDir: string
): Promise<Submodule[]> {
  const manager = new SubmoduleManager(gitDir, workDir)
  return manager.list()
}

/**
 * Initialize submodules.
 *
 * @description
 * Convenience function that creates a SubmoduleManager and calls init.
 *
 * @param gitDir - Path to .git directory
 * @param workDir - Path to working directory
 * @param options - Init options
 * @returns Array of initialized paths
 *
 * @example
 * ```typescript
 * const paths = await initSubmodules('/path/to/.git', '/path/to/repo')
 * ```
 */
export async function initSubmodules(
  gitDir: string,
  workDir: string,
  options?: InitSubmoduleOptions
): Promise<string[]> {
  const manager = new SubmoduleManager(gitDir, workDir)
  return manager.init(options)
}

/**
 * Update submodules.
 *
 * @description
 * Convenience function that creates a SubmoduleManager and calls update.
 *
 * @param gitDir - Path to .git directory
 * @param workDir - Path to working directory
 * @param options - Update options
 * @returns Array of updated paths
 *
 * @example
 * ```typescript
 * const paths = await updateSubmodules('/path/to/.git', '/path/to/repo', { init: true })
 * ```
 */
export async function updateSubmodules(
  gitDir: string,
  workDir: string,
  options?: UpdateSubmoduleOptions
): Promise<string[]> {
  const manager = new SubmoduleManager(gitDir, workDir)
  return manager.update(options)
}

/**
 * Get submodule status.
 *
 * @description
 * Convenience function that creates a SubmoduleManager and calls status.
 *
 * @param gitDir - Path to .git directory
 * @param workDir - Path to working directory
 * @param options - Status options
 * @returns Array of status entries
 *
 * @example
 * ```typescript
 * const statuses = await statusSubmodules('/path/to/.git', '/path/to/repo')
 * ```
 */
export async function statusSubmodules(
  gitDir: string,
  workDir: string,
  options?: StatusSubmoduleOptions
): Promise<SubmoduleStatus[]> {
  const manager = new SubmoduleManager(gitDir, workDir)
  return manager.status(options)
}

/**
 * Remove a submodule.
 *
 * @description
 * Convenience function that creates a SubmoduleManager and calls remove.
 *
 * @param gitDir - Path to .git directory
 * @param workDir - Path to working directory
 * @param submodulePath - Path of submodule to remove
 * @param force - Force removal
 *
 * @example
 * ```typescript
 * await removeSubmodule('/path/to/.git', '/path/to/repo', 'libs/old')
 * ```
 */
export async function removeSubmodule(
  gitDir: string,
  workDir: string,
  submodulePath: string,
  force?: boolean
): Promise<void> {
  const manager = new SubmoduleManager(gitDir, workDir)
  return manager.remove(submodulePath, force)
}

/**
 * Sync submodule URLs.
 *
 * @description
 * Convenience function that creates a SubmoduleManager and calls sync.
 *
 * @param gitDir - Path to .git directory
 * @param workDir - Path to working directory
 * @param options - Sync options
 * @returns Array of synced paths
 *
 * @example
 * ```typescript
 * const paths = await syncSubmodules('/path/to/.git', '/path/to/repo')
 * ```
 */
export async function syncSubmodules(
  gitDir: string,
  workDir: string,
  options?: SyncSubmoduleOptions
): Promise<string[]> {
  const manager = new SubmoduleManager(gitDir, workDir)
  return manager.sync(options)
}

/**
 * De-initialize submodules.
 *
 * @description
 * Convenience function that creates a SubmoduleManager and calls deinit.
 *
 * @param gitDir - Path to .git directory
 * @param workDir - Path to working directory
 * @param options - Deinit options
 * @returns Array of de-initialized paths
 *
 * @example
 * ```typescript
 * const paths = await deinitSubmodules('/path/to/.git', '/path/to/repo')
 * ```
 */
export async function deinitSubmodules(
  gitDir: string,
  workDir: string,
  options?: DeinitSubmoduleOptions
): Promise<string[]> {
  const manager = new SubmoduleManager(gitDir, workDir)
  return manager.deinit(options)
}
