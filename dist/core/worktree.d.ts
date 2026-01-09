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
    path: string;
    /** SHA-1 of the current HEAD commit */
    head: string;
    /** Branch ref if HEAD is attached (e.g., 'refs/heads/main') */
    branch?: string;
    /** True if this is the main worktree */
    isMain: boolean;
    /** True if the worktree is locked (prevents removal) */
    isLocked: boolean;
    /** Reason the worktree was locked */
    lockReason?: string;
    /** True if the worktree is prunable (path doesn't exist) */
    isPrunable: boolean;
    /** True if HEAD is detached (not on a branch) */
    isDetached: boolean;
    /** True if this is a bare repository's main worktree */
    isBare: boolean;
    /** Internal: name of the metadata directory in .git/worktrees/ */
    _metaDirName?: string;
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
    branch?: string;
    /**
     * Create a new branch with this name at the start point.
     * Similar to `git worktree add -b <new-branch>`
     */
    newBranch?: string;
    /**
     * Start point for the new branch (commit SHA, branch, or tag).
     * Defaults to HEAD.
     */
    startPoint?: string;
    /**
     * Force creation even if path or branch already exists.
     * Use with caution.
     */
    force?: boolean;
    /**
     * Create worktree with detached HEAD at the specified commit.
     */
    detach?: boolean;
    /**
     * Lock the worktree immediately after creation.
     */
    lock?: boolean;
    /**
     * Reason for locking the worktree.
     */
    lockReason?: string;
    /**
     * If true, validate but don't actually create.
     */
    dryRun?: boolean;
}
/**
 * Options for removing a worktree.
 */
export interface RemoveWorktreeOptions {
    /** Force removal even if there are uncommitted changes */
    force?: boolean;
    /** If true, validate but don't actually remove */
    dryRun?: boolean;
}
/**
 * Options for listing worktrees.
 */
export interface ListWorktreesOptions {
    /** Show only prunable worktrees */
    prunableOnly?: boolean;
    /** Show only locked worktrees */
    lockedOnly?: boolean;
}
/**
 * Options for pruning worktrees.
 */
export interface PruneWorktreesOptions {
    /** Also prune locked worktrees */
    force?: boolean;
    /** If true, show what would be pruned without doing it */
    dryRun?: boolean;
    /** Only prune worktrees older than this (in seconds) */
    expire?: number;
}
/**
 * Options for locking/unlocking worktrees.
 */
export interface LockWorktreeOptions {
    /** Reason for locking */
    reason?: string;
}
/**
 * Options for moving a worktree.
 */
export interface MoveWorktreeOptions {
    /** Force move even if destination exists */
    force?: boolean;
    /** If true, validate but don't actually move */
    dryRun?: boolean;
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
export declare class WorktreeError extends Error {
    readonly code: WorktreeErrorCode;
    readonly worktreePath?: string | undefined;
    /**
     * Create a new WorktreeError.
     *
     * @param message - Human-readable error description
     * @param code - Error code for programmatic handling
     * @param worktreePath - The worktree path that caused the error
     */
    constructor(message: string, code: WorktreeErrorCode, worktreePath?: string | undefined);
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
export type WorktreeErrorCode = 'NOT_FOUND' | 'PATH_EXISTS' | 'BRANCH_IN_USE' | 'LOCKED' | 'NOT_A_WORKTREE' | 'MAIN_WORKTREE' | 'DIRTY' | 'INVALID_PATH' | 'ALREADY_LOCKED' | 'NOT_LOCKED';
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
export declare class WorktreeManager {
    /** Path to .git directory or worktree's gitdir */
    private gitDir;
    /** Path to the main worktree */
    private mainWorktreePath;
    /**
     * Create a new WorktreeManager.
     *
     * @param gitDir - Path to the .git directory
     * @param mainWorktreePath - Path to main worktree (optional, defaults to parent of gitDir)
     */
    constructor(gitDir: string, mainWorktreePath?: string);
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
    add(worktreePath: string, options?: AddWorktreeOptions): Promise<Worktree>;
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
    list(options?: ListWorktreesOptions): Promise<Worktree[]>;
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
    remove(worktreePath: string, options?: RemoveWorktreeOptions): Promise<void>;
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
    prune(options?: PruneWorktreesOptions): Promise<string[]>;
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
    lock(worktreePath: string, options?: LockWorktreeOptions): Promise<void>;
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
    unlock(worktreePath: string): Promise<void>;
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
    move(worktreePath: string, newPath: string, options?: MoveWorktreeOptions): Promise<Worktree>;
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
    get(worktreePath: string): Promise<Worktree | null>;
    /**
     * Get information about the main worktree.
     */
    private getMainWorktree;
    /**
     * Read metadata for a linked worktree.
     */
    private readWorktreeMetadata;
    /**
     * Resolve a ref to its SHA.
     */
    private resolveRef;
    /**
     * Check if a branch is in use by any worktree.
     */
    private isBranchInUse;
    /**
     * Create a branch ref.
     */
    private createBranchRef;
}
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
export declare function addWorktree(gitDir: string, worktreePath: string, options?: AddWorktreeOptions): Promise<Worktree>;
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
export declare function listWorktrees(gitDir: string, options?: ListWorktreesOptions): Promise<Worktree[]>;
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
export declare function removeWorktree(gitDir: string, worktreePath: string, options?: RemoveWorktreeOptions): Promise<void>;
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
export declare function pruneWorktrees(gitDir: string, options?: PruneWorktreesOptions): Promise<string[]>;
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
export declare function lockWorktree(gitDir: string, worktreePath: string, options?: LockWorktreeOptions): Promise<void>;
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
export declare function unlockWorktree(gitDir: string, worktreePath: string): Promise<void>;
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
export declare function moveWorktree(gitDir: string, worktreePath: string, newPath: string, options?: MoveWorktreeOptions): Promise<Worktree>;
//# sourceMappingURL=worktree.d.ts.map