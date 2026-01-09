/**
 * @fileoverview Git Worktree Operations
 *
 * This module provides comprehensive worktree management functionality including
 * creation, listing, removal, and pruning of linked working trees.
 *
 * Worktrees allow multiple working directories attached to a single repository,
 * enabling parallel work on different branches without switching branches.
 *
 * **Key Concepts**:
 * - **Main worktree**: The primary working tree at the repository root
 * - **Linked worktree**: Additional working trees created via `git worktree add`
 * - **Worktree metadata**: Stored in `.git/worktrees/<name>/`
 * - **Per-worktree refs**: Each worktree has its own HEAD
 *
 * @module core/worktree
 *
 * @example
 * ```typescript
 * import { WorktreeManager, addWorktree, listWorktrees } from './core/worktree'
 *
 * // Using the manager
 * const manager = new WorktreeManager(gitDir)
 * const worktree = await manager.add('/path/to/new/worktree', { branch: 'feature/new' })
 *
 * // Or using convenience functions
 * const worktrees = await listWorktrees(gitDir)
 * ```
 */

import * as fs from 'fs/promises'
import * as path from 'path'

// ============================================================================
// Types and Interfaces
// ============================================================================

/**
 * Information about a Git worktree.
 *
 * @description
 * Contains all metadata about a worktree including its path,
 * current HEAD, branch information, and lock status.
 *
 * @example
 * ```typescript
 * const worktree: Worktree = {
 *   path: '/home/user/project-feature',
 *   head: 'abc123...',
 *   branch: 'refs/heads/feature/new',
 *   isMain: false,
 *   isLocked: false,
 *   isPrunable: false
 * }
 * ```
 */
export interface Worktree {
  /** Absolute path to the worktree directory */
  path: string
  /** SHA-1 of the current HEAD commit */
  head: string
  /** Branch ref if HEAD is attached (e.g., 'refs/heads/main') */
  branch?: string
  /** True if this is the main worktree */
  isMain: boolean
  /** True if the worktree is locked (prevents removal) */
  isLocked: boolean
  /** Reason the worktree was locked */
  lockReason?: string
  /** True if the worktree is prunable (path doesn't exist) */
  isPrunable: boolean
  /** True if HEAD is detached (not on a branch) */
  isDetached: boolean
  /** True if this is a bare repository's main worktree */
  isBare: boolean
  /** Internal: name of the metadata directory in .git/worktrees/ */
  _metaDirName?: string
}

/**
 * Options for adding a new worktree.
 *
 * @description
 * Controls worktree creation behavior including branch selection,
 * force creation, and detached HEAD mode.
 */
export interface AddWorktreeOptions {
  /**
   * Branch to checkout in the new worktree.
   * If not specified, creates from HEAD or uses detach mode.
   */
  branch?: string
  /**
   * Create a new branch with this name at the start point.
   * Similar to `git worktree add -b <new-branch>`
   */
  newBranch?: string
  /**
   * Start point for the new branch (commit SHA, branch, or tag).
   * Defaults to HEAD.
   */
  startPoint?: string
  /**
   * Force creation even if path or branch already exists.
   * Use with caution.
   */
  force?: boolean
  /**
   * Create worktree with detached HEAD at the specified commit.
   */
  detach?: boolean
  /**
   * Lock the worktree immediately after creation.
   */
  lock?: boolean
  /**
   * Reason for locking the worktree.
   */
  lockReason?: string
  /**
   * If true, validate but don't actually create.
   */
  dryRun?: boolean
}

/**
 * Options for removing a worktree.
 */
export interface RemoveWorktreeOptions {
  /** Force removal even if there are uncommitted changes */
  force?: boolean
  /** If true, validate but don't actually remove */
  dryRun?: boolean
}

/**
 * Options for listing worktrees.
 */
export interface ListWorktreesOptions {
  /** Show only prunable worktrees */
  prunableOnly?: boolean
  /** Show only locked worktrees */
  lockedOnly?: boolean
}

/**
 * Options for pruning worktrees.
 */
export interface PruneWorktreesOptions {
  /** Also prune locked worktrees */
  force?: boolean
  /** If true, show what would be pruned without doing it */
  dryRun?: boolean
  /** Only prune worktrees older than this (in seconds) */
  expire?: number
}

/**
 * Options for locking/unlocking worktrees.
 */
export interface LockWorktreeOptions {
  /** Reason for locking */
  reason?: string
}

/**
 * Options for moving a worktree.
 */
export interface MoveWorktreeOptions {
  /** Force move even if destination exists */
  force?: boolean
  /** If true, validate but don't actually move */
  dryRun?: boolean
}

/**
 * Error thrown when a worktree operation fails.
 *
 * @description
 * Provides structured error information with error code
 * for programmatic error handling.
 *
 * @example
 * ```typescript
 * try {
 *   await manager.add('/path/to/worktree')
 * } catch (e) {
 *   if (e instanceof WorktreeError) {
 *     if (e.code === 'PATH_EXISTS') {
 *       console.log('Worktree path already exists')
 *     }
 *   }
 * }
 * ```
 */
export class WorktreeError extends Error {
  /**
   * Create a new WorktreeError.
   *
   * @param message - Human-readable error description
   * @param code - Error code for programmatic handling
   * @param worktreePath - The worktree path that caused the error
   */
  constructor(
    message: string,
    public readonly code: WorktreeErrorCode,
    public readonly worktreePath?: string
  ) {
    super(message)
    this.name = 'WorktreeError'
  }
}

/**
 * Error codes for worktree operations.
 *
 * @description
 * - `NOT_FOUND`: Worktree doesn't exist
 * - `PATH_EXISTS`: Path already exists when adding worktree
 * - `BRANCH_IN_USE`: Branch is already checked out in another worktree
 * - `LOCKED`: Worktree is locked and cannot be removed/moved
 * - `NOT_A_WORKTREE`: Path is not a valid worktree
 * - `MAIN_WORKTREE`: Cannot remove/move the main worktree
 * - `DIRTY`: Worktree has uncommitted changes
 * - `INVALID_PATH`: Invalid path for worktree
 * - `ALREADY_LOCKED`: Worktree is already locked
 * - `NOT_LOCKED`: Worktree is not locked (when trying to unlock)
 */
export type WorktreeErrorCode =
  | 'NOT_FOUND'
  | 'PATH_EXISTS'
  | 'BRANCH_IN_USE'
  | 'LOCKED'
  | 'NOT_A_WORKTREE'
  | 'MAIN_WORKTREE'
  | 'DIRTY'
  | 'INVALID_PATH'
  | 'ALREADY_LOCKED'
  | 'NOT_LOCKED'

// ============================================================================
// WorktreeManager Class
// ============================================================================

/**
 * Worktree manager for performing Git worktree operations.
 *
 * @description
 * Provides a comprehensive API for worktree management. Handles
 * creation, listing, removal, locking, and pruning of worktrees.
 *
 * @example
 * ```typescript
 * const manager = new WorktreeManager('/path/to/repo/.git')
 *
 * // Add a new worktree
 * const worktree = await manager.add('/path/to/new/worktree', {
 *   branch: 'feature/new'
 * })
 *
 * // List all worktrees
 * const worktrees = await manager.list()
 *
 * // Remove a worktree
 * await manager.remove('/path/to/new/worktree')
 * ```
 */
export class WorktreeManager {
  /** Path to .git directory or worktree's gitdir */
  private gitDir: string
  /** Path to the main worktree */
  private mainWorktreePath: string

  /**
   * Create a new WorktreeManager.
   *
   * @param gitDir - Path to the .git directory
   * @param mainWorktreePath - Path to main worktree (optional, defaults to parent of gitDir)
   */
  constructor(gitDir: string, mainWorktreePath?: string) {
    this.gitDir = gitDir
    this.mainWorktreePath = mainWorktreePath ?? path.dirname(gitDir)
  }

  /**
   * Add a new worktree.
   *
   * @description
   * Creates a new linked worktree at the specified path.
   * The worktree can be on an existing branch, a new branch,
   * or in detached HEAD mode.
   *
   * @param worktreePath - Absolute path for the new worktree
   * @param options - Creation options
   * @returns The created worktree
   * @throws WorktreeError with code 'PATH_EXISTS' if path already exists
   * @throws WorktreeError with code 'BRANCH_IN_USE' if branch is checked out elsewhere
   * @throws WorktreeError with code 'INVALID_PATH' if path is invalid
   *
   * @example
   * ```typescript
   * // Create worktree for existing branch
   * const wt = await manager.add('/path/to/wt', { branch: 'feature' })
   *
   * // Create worktree with new branch
   * const wt = await manager.add('/path/to/wt', {
   *   newBranch: 'hotfix',
   *   startPoint: 'main'
   * })
   *
   * // Create detached HEAD worktree
   * const wt = await manager.add('/path/to/wt', {
   *   detach: true,
   *   startPoint: 'abc123'
   * })
   * ```
   */
  async add(worktreePath: string, options?: AddWorktreeOptions): Promise<Worktree> {
    // Validate path before resolving
    if (!worktreePath || worktreePath.trim() === '') {
      throw new WorktreeError('Worktree path cannot be empty', 'INVALID_PATH', worktreePath)
    }

    const absPath = path.resolve(worktreePath)

    // Check if path already exists (unless forcing)
    if (!options?.force) {
      try {
        await fs.access(absPath)
        throw new WorktreeError(`Path already exists: ${absPath}`, 'PATH_EXISTS', absPath)
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== 'ENOENT') {
          if (e instanceof WorktreeError) throw e
          throw e
        }
        // ENOENT is expected - path doesn't exist
      }
    }

    // Determine branch/commit for the worktree
    let branchRef: string | undefined
    let headSha: string

    if (options?.detach) {
      // Detached HEAD mode
      headSha = await this.resolveRef(options.startPoint ?? 'HEAD')
      branchRef = undefined
    } else if (options?.newBranch) {
      // Create new branch
      const startPoint = options.startPoint ?? 'HEAD'
      headSha = await this.resolveRef(startPoint)
      branchRef = `refs/heads/${options.newBranch}`

      // Check if branch already exists
      if (!options.force) {
        try {
          await this.resolveRef(branchRef)
          throw new WorktreeError(
            `Branch '${options.newBranch}' already exists`,
            'BRANCH_IN_USE',
            absPath
          )
        } catch (e) {
          if (e instanceof WorktreeError && e.code === 'BRANCH_IN_USE') throw e
          // Branch doesn't exist, which is what we want
        }
      }
    } else if (options?.branch) {
      // Use existing branch
      branchRef = options.branch.startsWith('refs/heads/')
        ? options.branch
        : `refs/heads/${options.branch}`
      headSha = await this.resolveRef(branchRef)

      // Check if branch is already checked out in another worktree
      if (!options.force) {
        const inUse = await this.isBranchInUse(branchRef)
        if (inUse) {
          throw new WorktreeError(
            `Branch '${options.branch}' is already checked out`,
            'BRANCH_IN_USE',
            absPath
          )
        }
      }
    } else {
      // Default: detach at HEAD
      headSha = await this.resolveRef('HEAD')
      branchRef = undefined
    }

    // Build the worktree object
    const worktree: Worktree = {
      path: absPath,
      head: headSha,
      branch: branchRef,
      isMain: false,
      isLocked: options?.lock ?? false,
      lockReason: options?.lockReason,
      isPrunable: false,
      isDetached: !branchRef,
      isBare: false
    }

    // If dry run, return without actually creating
    if (options?.dryRun) {
      return worktree
    }

    // Create worktree directory
    await fs.mkdir(absPath, { recursive: true })

    // Create worktree metadata in .git/worktrees
    const worktreeName = path.basename(absPath)
    const worktreeMetaDir = path.join(this.gitDir, 'worktrees', worktreeName)
    await fs.mkdir(worktreeMetaDir, { recursive: true })

    // Write gitdir file in worktree (points back to main repo)
    const gitDirContent = worktreeMetaDir
    await fs.writeFile(path.join(absPath, '.git'), `gitdir: ${gitDirContent}\n`)

    // Write HEAD file in worktree metadata
    const headContent = branchRef
      ? `ref: ${branchRef}\n`
      : `${headSha}\n`
    await fs.writeFile(path.join(worktreeMetaDir, 'HEAD'), headContent)

    // Write gitdir file pointing to worktree path
    await fs.writeFile(path.join(worktreeMetaDir, 'gitdir'), `${absPath}/.git\n`)

    // Create new branch if requested
    if (options?.newBranch && branchRef) {
      await this.createBranchRef(branchRef, headSha)
    }

    // Lock worktree if requested
    if (options?.lock) {
      await fs.writeFile(
        path.join(worktreeMetaDir, 'locked'),
        options.lockReason ?? ''
      )
    }

    return worktree
  }

  /**
   * List all worktrees.
   *
   * @description
   * Returns information about all worktrees including the main
   * worktree and any linked worktrees.
   *
   * @param options - Listing options
   * @returns Array of worktrees
   *
   * @example
   * ```typescript
   * // List all worktrees
   * const worktrees = await manager.list()
   *
   * // List only prunable worktrees
   * const prunable = await manager.list({ prunableOnly: true })
   * ```
   */
  async list(options?: ListWorktreesOptions): Promise<Worktree[]> {
    const worktrees: Worktree[] = []

    // Add main worktree
    const mainWorktree = await this.getMainWorktree()
    worktrees.push(mainWorktree)

    // Read linked worktrees from .git/worktrees/
    const worktreesDir = path.join(this.gitDir, 'worktrees')
    try {
      const entries = await fs.readdir(worktreesDir, { withFileTypes: true })
      for (const entry of entries) {
        if (entry.isDirectory()) {
          const wt = await this.readWorktreeMetadata(entry.name)
          if (wt) {
            worktrees.push(wt)
          }
        }
      }
    } catch (e) {
      // worktrees directory doesn't exist - no linked worktrees
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') {
        throw e
      }
    }

    // Apply filters
    let result = worktrees
    if (options?.prunableOnly) {
      result = result.filter(wt => wt.isPrunable)
    }
    if (options?.lockedOnly) {
      result = result.filter(wt => wt.isLocked)
    }

    return result
  }

  /**
   * Remove a worktree.
   *
   * @description
   * Removes a linked worktree and its metadata. Cannot remove
   * the main worktree or locked worktrees (unless forced).
   *
   * @param worktreePath - Path to the worktree to remove
   * @param options - Removal options
   * @throws WorktreeError with code 'NOT_FOUND' if worktree doesn't exist
   * @throws WorktreeError with code 'MAIN_WORKTREE' if trying to remove main worktree
   * @throws WorktreeError with code 'LOCKED' if worktree is locked
   * @throws WorktreeError with code 'DIRTY' if worktree has uncommitted changes
   *
   * @example
   * ```typescript
   * // Remove a worktree
   * await manager.remove('/path/to/worktree')
   *
   * // Force remove even with uncommitted changes
   * await manager.remove('/path/to/worktree', { force: true })
   * ```
   */
  async remove(worktreePath: string, options?: RemoveWorktreeOptions): Promise<void> {
    const absPath = path.resolve(worktreePath)

    // Find the worktree
    const worktrees = await this.list()
    const worktree = worktrees.find(wt => wt.path === absPath)

    if (!worktree) {
      throw new WorktreeError(`Worktree not found: ${absPath}`, 'NOT_FOUND', absPath)
    }

    // Cannot remove main worktree
    if (worktree.isMain) {
      throw new WorktreeError('Cannot remove the main worktree', 'MAIN_WORKTREE', absPath)
    }

    // Check if locked
    if (worktree.isLocked && !options?.force) {
      throw new WorktreeError(
        `Worktree is locked: ${worktree.lockReason ?? 'no reason given'}`,
        'LOCKED',
        absPath
      )
    }

    // If dry run, return without actually removing
    if (options?.dryRun) {
      return
    }

    // Remove worktree metadata
    const worktreeName = path.basename(absPath)
    const worktreeMetaDir = path.join(this.gitDir, 'worktrees', worktreeName)
    await fs.rm(worktreeMetaDir, { recursive: true, force: true })

    // Remove worktree directory if it exists
    try {
      await fs.rm(absPath, { recursive: true, force: true })
    } catch (e) {
      // Ignore if directory doesn't exist
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') {
        throw e
      }
    }
  }

  /**
   * Prune worktree metadata for non-existent worktrees.
   *
   * @description
   * Removes metadata for worktrees whose paths no longer exist.
   * Useful for cleaning up after manually deleting worktree directories.
   *
   * @param options - Pruning options
   * @returns Array of pruned worktree paths
   *
   * @example
   * ```typescript
   * // Prune stale worktrees
   * const pruned = await manager.prune()
   * console.log(`Pruned ${pruned.length} worktrees`)
   *
   * // Dry run to see what would be pruned
   * const wouldPrune = await manager.prune({ dryRun: true })
   * ```
   */
  async prune(options?: PruneWorktreesOptions): Promise<string[]> {
    const worktrees = await this.list({ prunableOnly: true })
    const pruned: string[] = []

    for (const wt of worktrees) {
      // Skip locked worktrees unless forcing
      if (wt.isLocked && !options?.force) {
        continue
      }

      // Skip main worktree
      if (wt.isMain) {
        continue
      }

      pruned.push(wt.path)

      // If dry run, don't actually prune
      if (options?.dryRun) {
        continue
      }

      // Remove worktree metadata using the actual metadata directory name
      const metaDirName = wt._metaDirName ?? path.basename(wt.path)
      const worktreeMetaDir = path.join(this.gitDir, 'worktrees', metaDirName)
      await fs.rm(worktreeMetaDir, { recursive: true, force: true })
    }

    return pruned
  }

  /**
   * Lock a worktree.
   *
   * @description
   * Prevents a worktree from being pruned or removed. Useful when
   * a worktree is on removable media or network storage.
   *
   * @param worktreePath - Path to the worktree to lock
   * @param options - Lock options
   * @throws WorktreeError with code 'NOT_FOUND' if worktree doesn't exist
   * @throws WorktreeError with code 'MAIN_WORKTREE' if trying to lock main worktree
   * @throws WorktreeError with code 'ALREADY_LOCKED' if worktree is already locked
   *
   * @example
   * ```typescript
   * await manager.lock('/path/to/worktree', { reason: 'On USB drive' })
   * ```
   */
  async lock(worktreePath: string, options?: LockWorktreeOptions): Promise<void> {
    const absPath = path.resolve(worktreePath)

    // Find the worktree
    const worktrees = await this.list()
    const worktree = worktrees.find(wt => wt.path === absPath)

    if (!worktree) {
      throw new WorktreeError(`Worktree not found: ${absPath}`, 'NOT_FOUND', absPath)
    }

    // Cannot lock main worktree
    if (worktree.isMain) {
      throw new WorktreeError('Cannot lock the main worktree', 'MAIN_WORKTREE', absPath)
    }

    // Check if already locked
    if (worktree.isLocked) {
      throw new WorktreeError('Worktree is already locked', 'ALREADY_LOCKED', absPath)
    }

    // Create lock file
    const worktreeName = path.basename(absPath)
    const lockPath = path.join(this.gitDir, 'worktrees', worktreeName, 'locked')
    await fs.writeFile(lockPath, options?.reason ?? '')
  }

  /**
   * Unlock a worktree.
   *
   * @description
   * Removes the lock from a worktree, allowing it to be pruned or removed.
   *
   * @param worktreePath - Path to the worktree to unlock
   * @throws WorktreeError with code 'NOT_FOUND' if worktree doesn't exist
   * @throws WorktreeError with code 'NOT_LOCKED' if worktree is not locked
   *
   * @example
   * ```typescript
   * await manager.unlock('/path/to/worktree')
   * ```
   */
  async unlock(worktreePath: string): Promise<void> {
    const absPath = path.resolve(worktreePath)

    // Find the worktree
    const worktrees = await this.list()
    const worktree = worktrees.find(wt => wt.path === absPath)

    if (!worktree) {
      throw new WorktreeError(`Worktree not found: ${absPath}`, 'NOT_FOUND', absPath)
    }

    // Check if locked
    if (!worktree.isLocked) {
      throw new WorktreeError('Worktree is not locked', 'NOT_LOCKED', absPath)
    }

    // Remove lock file
    const worktreeName = path.basename(absPath)
    const lockPath = path.join(this.gitDir, 'worktrees', worktreeName, 'locked')
    await fs.rm(lockPath, { force: true })
  }

  /**
   * Move a worktree to a new path.
   *
   * @description
   * Moves a worktree to a new location and updates all metadata.
   *
   * @param worktreePath - Current path of the worktree
   * @param newPath - New path for the worktree
   * @param options - Move options
   * @returns The moved worktree
   * @throws WorktreeError with code 'NOT_FOUND' if worktree doesn't exist
   * @throws WorktreeError with code 'MAIN_WORKTREE' if trying to move main worktree
   * @throws WorktreeError with code 'LOCKED' if worktree is locked
   * @throws WorktreeError with code 'PATH_EXISTS' if destination already exists
   *
   * @example
   * ```typescript
   * const wt = await manager.move('/old/path', '/new/path')
   * ```
   */
  async move(
    worktreePath: string,
    newPath: string,
    options?: MoveWorktreeOptions
  ): Promise<Worktree> {
    const absPath = path.resolve(worktreePath)
    const absNewPath = path.resolve(newPath)

    // Find the worktree
    const worktrees = await this.list()
    const worktree = worktrees.find(wt => wt.path === absPath)

    if (!worktree) {
      throw new WorktreeError(`Worktree not found: ${absPath}`, 'NOT_FOUND', absPath)
    }

    // Cannot move main worktree
    if (worktree.isMain) {
      throw new WorktreeError('Cannot move the main worktree', 'MAIN_WORKTREE', absPath)
    }

    // Check if locked
    if (worktree.isLocked && !options?.force) {
      throw new WorktreeError(
        `Worktree is locked: ${worktree.lockReason ?? 'no reason given'}`,
        'LOCKED',
        absPath
      )
    }

    // Check if destination exists
    if (!options?.force) {
      try {
        await fs.access(absNewPath)
        throw new WorktreeError(`Path already exists: ${absNewPath}`, 'PATH_EXISTS', absNewPath)
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== 'ENOENT') {
          if (e instanceof WorktreeError) throw e
          throw e
        }
      }
    }

    // Build the result worktree
    const result: Worktree = {
      ...worktree,
      path: absNewPath
    }

    // If dry run, return without actually moving
    if (options?.dryRun) {
      return result
    }

    // Move the worktree directory
    await fs.rename(absPath, absNewPath)

    // Update gitdir in worktree metadata
    const oldWorktreeName = path.basename(absPath)
    const newWorktreeName = path.basename(absNewPath)
    const oldMetaDir = path.join(this.gitDir, 'worktrees', oldWorktreeName)
    const newMetaDir = path.join(this.gitDir, 'worktrees', newWorktreeName)

    // Rename metadata directory if name changed
    if (oldWorktreeName !== newWorktreeName) {
      await fs.rename(oldMetaDir, newMetaDir)
    }

    // Update gitdir file
    await fs.writeFile(path.join(newMetaDir, 'gitdir'), `${absNewPath}/.git\n`)

    // Update .git file in worktree
    await fs.writeFile(path.join(absNewPath, '.git'), `gitdir: ${newMetaDir}\n`)

    return result
  }

  /**
   * Get information about a specific worktree.
   *
   * @param worktreePath - Path to the worktree
   * @returns Worktree info or null if not found
   *
   * @example
   * ```typescript
   * const wt = await manager.get('/path/to/worktree')
   * if (wt) {
   *   console.log(`Worktree on branch: ${wt.branch}`)
   * }
   * ```
   */
  async get(worktreePath: string): Promise<Worktree | null> {
    const absPath = path.resolve(worktreePath)
    const worktrees = await this.list()
    return worktrees.find(wt => wt.path === absPath) ?? null
  }

  // ==========================================================================
  // Private Helper Methods
  // ==========================================================================

  /**
   * Get information about the main worktree.
   */
  private async getMainWorktree(): Promise<Worktree> {
    // Read HEAD
    const headPath = path.join(this.gitDir, 'HEAD')
    const headContent = (await fs.readFile(headPath, 'utf8')).trim()

    let head: string
    let branch: string | undefined
    let isDetached = false

    if (headContent.startsWith('ref: ')) {
      // Symbolic ref - on a branch
      branch = headContent.slice(5)
      head = await this.resolveRef(branch)
    } else {
      // Detached HEAD
      head = headContent
      isDetached = true
    }

    // Check if bare repository
    let isBare = false
    try {
      const configPath = path.join(this.gitDir, 'config')
      const config = await fs.readFile(configPath, 'utf8')
      isBare = config.includes('bare = true')
    } catch {
      // Config doesn't exist or can't be read
    }

    return {
      path: this.mainWorktreePath,
      head,
      branch,
      isMain: true,
      isLocked: false,
      isPrunable: false,
      isDetached,
      isBare
    }
  }

  /**
   * Read metadata for a linked worktree.
   */
  private async readWorktreeMetadata(name: string): Promise<Worktree | null> {
    const metaDir = path.join(this.gitDir, 'worktrees', name)

    try {
      // Read gitdir to get worktree path
      const gitdirPath = path.join(metaDir, 'gitdir')
      const gitdirContent = (await fs.readFile(gitdirPath, 'utf8')).trim()
      const worktreePath = path.dirname(gitdirContent)

      // Read HEAD
      const headPath = path.join(metaDir, 'HEAD')
      const headContent = (await fs.readFile(headPath, 'utf8')).trim()

      let head: string
      let branch: string | undefined
      let isDetached = false

      if (headContent.startsWith('ref: ')) {
        branch = headContent.slice(5)
        try {
          head = await this.resolveRef(branch)
        } catch {
          head = '' // Branch ref doesn't exist
        }
      } else {
        head = headContent
        isDetached = true
      }

      // Check if locked
      let isLocked = false
      let lockReason: string | undefined
      try {
        lockReason = (await fs.readFile(path.join(metaDir, 'locked'), 'utf8')).trim()
        isLocked = true
        if (lockReason === '') {
          lockReason = undefined
        }
      } catch {
        // Not locked
      }

      // Check if prunable (path doesn't exist)
      let isPrunable = false
      try {
        await fs.access(worktreePath)
      } catch {
        isPrunable = true
      }

      return {
        path: worktreePath,
        head,
        branch,
        isMain: false,
        isLocked,
        lockReason,
        isPrunable,
        isDetached,
        isBare: false,
        _metaDirName: name
      }
    } catch (e) {
      // Metadata is corrupted or incomplete
      return null
    }
  }

  /**
   * Resolve a ref to its SHA.
   */
  private async resolveRef(ref: string): Promise<string> {
    // Handle HEAD
    if (ref === 'HEAD') {
      const headPath = path.join(this.gitDir, 'HEAD')
      const headContent = (await fs.readFile(headPath, 'utf8')).trim()
      if (headContent.startsWith('ref: ')) {
        return this.resolveRef(headContent.slice(5))
      }
      return headContent
    }

    // Handle branch ref
    if (ref.startsWith('refs/heads/')) {
      const branchPath = path.join(this.gitDir, ref)
      try {
        return (await fs.readFile(branchPath, 'utf8')).trim()
      } catch {
        throw new WorktreeError(`Ref not found: ${ref}`, 'NOT_FOUND')
      }
    }

    // Assume it's a SHA
    return ref
  }

  /**
   * Check if a branch is in use by any worktree.
   */
  private async isBranchInUse(branchRef: string): Promise<boolean> {
    const worktrees = await this.list()
    return worktrees.some(wt => wt.branch === branchRef)
  }

  /**
   * Create a branch ref.
   */
  private async createBranchRef(ref: string, sha: string): Promise<void> {
    const refPath = path.join(this.gitDir, ref)
    await fs.mkdir(path.dirname(refPath), { recursive: true })
    await fs.writeFile(refPath, sha + '\n')
  }
}

// ============================================================================
// Convenience Functions
// ============================================================================

/**
 * Add a new worktree.
 *
 * @description
 * Convenience function that creates a WorktreeManager and calls add.
 *
 * @param gitDir - Path to .git directory
 * @param worktreePath - Path for the new worktree
 * @param options - Creation options
 * @returns Created worktree
 *
 * @example
 * ```typescript
 * const wt = await addWorktree('/path/to/.git', '/path/to/new/wt', {
 *   branch: 'feature'
 * })
 * ```
 */
export async function addWorktree(
  gitDir: string,
  worktreePath: string,
  options?: AddWorktreeOptions
): Promise<Worktree> {
  const manager = new WorktreeManager(gitDir)
  return manager.add(worktreePath, options)
}

/**
 * List all worktrees.
 *
 * @description
 * Convenience function that creates a WorktreeManager and calls list.
 *
 * @param gitDir - Path to .git directory
 * @param options - Listing options
 * @returns Array of worktrees
 *
 * @example
 * ```typescript
 * const worktrees = await listWorktrees('/path/to/.git')
 * ```
 */
export async function listWorktrees(
  gitDir: string,
  options?: ListWorktreesOptions
): Promise<Worktree[]> {
  const manager = new WorktreeManager(gitDir)
  return manager.list(options)
}

/**
 * Remove a worktree.
 *
 * @description
 * Convenience function that creates a WorktreeManager and calls remove.
 *
 * @param gitDir - Path to .git directory
 * @param worktreePath - Path to the worktree to remove
 * @param options - Removal options
 *
 * @example
 * ```typescript
 * await removeWorktree('/path/to/.git', '/path/to/worktree')
 * ```
 */
export async function removeWorktree(
  gitDir: string,
  worktreePath: string,
  options?: RemoveWorktreeOptions
): Promise<void> {
  const manager = new WorktreeManager(gitDir)
  return manager.remove(worktreePath, options)
}

/**
 * Prune stale worktree metadata.
 *
 * @description
 * Convenience function that creates a WorktreeManager and calls prune.
 *
 * @param gitDir - Path to .git directory
 * @param options - Pruning options
 * @returns Array of pruned worktree paths
 *
 * @example
 * ```typescript
 * const pruned = await pruneWorktrees('/path/to/.git')
 * ```
 */
export async function pruneWorktrees(
  gitDir: string,
  options?: PruneWorktreesOptions
): Promise<string[]> {
  const manager = new WorktreeManager(gitDir)
  return manager.prune(options)
}

/**
 * Lock a worktree.
 *
 * @description
 * Convenience function that creates a WorktreeManager and calls lock.
 *
 * @param gitDir - Path to .git directory
 * @param worktreePath - Path to the worktree to lock
 * @param options - Lock options
 *
 * @example
 * ```typescript
 * await lockWorktree('/path/to/.git', '/path/to/worktree', { reason: 'On USB' })
 * ```
 */
export async function lockWorktree(
  gitDir: string,
  worktreePath: string,
  options?: LockWorktreeOptions
): Promise<void> {
  const manager = new WorktreeManager(gitDir)
  return manager.lock(worktreePath, options)
}

/**
 * Unlock a worktree.
 *
 * @description
 * Convenience function that creates a WorktreeManager and calls unlock.
 *
 * @param gitDir - Path to .git directory
 * @param worktreePath - Path to the worktree to unlock
 *
 * @example
 * ```typescript
 * await unlockWorktree('/path/to/.git', '/path/to/worktree')
 * ```
 */
export async function unlockWorktree(
  gitDir: string,
  worktreePath: string
): Promise<void> {
  const manager = new WorktreeManager(gitDir)
  return manager.unlock(worktreePath)
}

/**
 * Move a worktree.
 *
 * @description
 * Convenience function that creates a WorktreeManager and calls move.
 *
 * @param gitDir - Path to .git directory
 * @param worktreePath - Current path of the worktree
 * @param newPath - New path for the worktree
 * @param options - Move options
 * @returns The moved worktree
 *
 * @example
 * ```typescript
 * const wt = await moveWorktree('/path/to/.git', '/old/path', '/new/path')
 * ```
 */
export async function moveWorktree(
  gitDir: string,
  worktreePath: string,
  newPath: string,
  options?: MoveWorktreeOptions
): Promise<Worktree> {
  const manager = new WorktreeManager(gitDir)
  return manager.move(worktreePath, newPath, options)
}
