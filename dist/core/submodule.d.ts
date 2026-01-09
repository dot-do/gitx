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
    name: string;
    /** Relative path to the submodule directory within the parent repo */
    path: string;
    /** Remote URL of the submodule repository */
    url: string;
    /** Branch to track (optional) */
    branch?: string;
    /** Current commit SHA the submodule is pinned to */
    commit?: string;
    /** True if the submodule has been initialized */
    isInitialized: boolean;
    /** True if the submodule working tree matches the committed SHA */
    isUpdated: boolean;
    /** True if there are local modifications in the submodule */
    hasModifications?: boolean;
    /** True if there are untracked files in the submodule */
    hasUntracked?: boolean;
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
    branch?: string;
    /**
     * Custom name for the submodule (defaults to path).
     */
    name?: string;
    /**
     * Create a shallow clone with limited history depth.
     */
    depth?: number;
    /**
     * Force adding even if the path exists.
     */
    force?: boolean;
    /**
     * Reference repository for faster cloning (uses --reference).
     */
    reference?: string;
    /**
     * If true, validate but don't actually add.
     */
    dryRun?: boolean;
}
/**
 * Options for initializing submodules.
 */
export interface InitSubmoduleOptions {
    /** Initialize only specified submodule paths */
    paths?: string[];
    /** If true, validate but don't actually initialize */
    dryRun?: boolean;
}
/**
 * Options for updating submodules.
 */
export interface UpdateSubmoduleOptions {
    /** Update only specified submodule paths */
    paths?: string[];
    /** Initialize if not already done */
    init?: boolean;
    /** Update recursively (nested submodules) */
    recursive?: boolean;
    /** Remote tracking branch instead of recorded commit */
    remote?: boolean;
    /** Force update even if there are local changes */
    force?: boolean;
    /** Merge local changes with new upstream */
    merge?: boolean;
    /** Rebase local changes on top of new upstream */
    rebase?: boolean;
    /** Create a shallow clone with limited depth */
    depth?: number;
    /** If true, validate but don't actually update */
    dryRun?: boolean;
}
/**
 * Options for submodule status.
 */
export interface StatusSubmoduleOptions {
    /** Show status for only specified paths */
    paths?: string[];
    /** Show status recursively (nested submodules) */
    recursive?: boolean;
    /** Include cached information */
    cached?: boolean;
}
/**
 * Options for de-initializing submodules.
 */
export interface DeinitSubmoduleOptions {
    /** Paths to de-initialize (empty means all) */
    paths?: string[];
    /** Force de-init even with local modifications */
    force?: boolean;
    /** If true, validate but don't actually de-init */
    dryRun?: boolean;
}
/**
 * Options for syncing submodules.
 */
export interface SyncSubmoduleOptions {
    /** Sync only specified paths */
    paths?: string[];
    /** Sync recursively (nested submodules) */
    recursive?: boolean;
    /** If true, validate but don't actually sync */
    dryRun?: boolean;
}
/**
 * Result of a submodule status check.
 */
export interface SubmoduleStatus {
    /** Submodule path */
    path: string;
    /** Current HEAD commit in the submodule */
    commit?: string;
    /** Commit recorded in the parent index */
    indexCommit?: string;
    /** Status indicator: ' ' = up to date, '-' = not initialized, '+' = changed, 'U' = merge conflicts */
    status: ' ' | '-' | '+' | 'U';
    /** Human-readable status description */
    description: string;
}
/**
 * Parsed .gitmodules entry.
 */
export interface GitmodulesEntry {
    /** Submodule name (from [submodule "name"]) */
    name: string;
    /** Relative path within the repository */
    path: string;
    /** Remote URL */
    url: string;
    /** Branch to track (optional) */
    branch?: string;
    /** Fetch recurse setting (optional) */
    fetchRecurseSubmodules?: boolean;
    /** Update strategy (optional) */
    update?: 'checkout' | 'rebase' | 'merge' | 'none';
    /** Ignore settings for status (optional) */
    ignore?: 'all' | 'dirty' | 'untracked' | 'none';
    /** Shallow clone setting (optional) */
    shallow?: boolean;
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
export declare class SubmoduleError extends Error {
    readonly code: SubmoduleErrorCode;
    readonly submodulePath?: string | undefined;
    /**
     * Create a new SubmoduleError.
     *
     * @param message - Human-readable error description
     * @param code - Error code for programmatic handling
     * @param submodulePath - The submodule path that caused the error
     */
    constructor(message: string, code: SubmoduleErrorCode, submodulePath?: string | undefined);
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
export type SubmoduleErrorCode = 'NOT_FOUND' | 'PATH_EXISTS' | 'NOT_INITIALIZED' | 'ALREADY_EXISTS' | 'INVALID_URL' | 'INVALID_PATH' | 'LOCAL_CHANGES' | 'CLONE_FAILED' | 'NOT_A_REPO';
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
export declare class SubmoduleManager {
    /** Path to .git directory */
    private gitDir;
    /** Path to working directory */
    private workDir;
    /**
     * Create a new SubmoduleManager.
     *
     * @param gitDir - Path to the .git directory
     * @param workDir - Path to the working directory (repo root)
     */
    constructor(gitDir: string, workDir: string);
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
    add(submodulePath: string, url: string, options?: AddSubmoduleOptions): Promise<Submodule>;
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
    init(options?: InitSubmoduleOptions): Promise<string[]>;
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
    update(options?: UpdateSubmoduleOptions): Promise<string[]>;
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
    status(options?: StatusSubmoduleOptions): Promise<SubmoduleStatus[]>;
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
    deinit(options?: DeinitSubmoduleOptions): Promise<string[]>;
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
    sync(options?: SyncSubmoduleOptions): Promise<string[]>;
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
    list(): Promise<Submodule[]>;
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
    remove(submodulePath: string, force?: boolean): Promise<void>;
    /**
     * Parse .gitmodules file.
     */
    private parseGitmodules;
    /**
     * Get a specific entry from .gitmodules.
     */
    private getGitmodulesEntry;
    /**
     * Add an entry to .gitmodules.
     */
    private addGitmodulesEntry;
    /**
     * Remove an entry from .gitmodules.
     */
    private removeGitmodulesEntry;
    /**
     * Find entry by name from lines.
     */
    private findEntryByPath;
    /**
     * Initialize submodule config in .git/config.
     */
    private initSubmoduleConfig;
}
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
export declare function addSubmodule(gitDir: string, workDir: string, submodulePath: string, url: string, options?: AddSubmoduleOptions): Promise<Submodule>;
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
export declare function listSubmodules(gitDir: string, workDir: string): Promise<Submodule[]>;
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
export declare function initSubmodules(gitDir: string, workDir: string, options?: InitSubmoduleOptions): Promise<string[]>;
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
export declare function updateSubmodules(gitDir: string, workDir: string, options?: UpdateSubmoduleOptions): Promise<string[]>;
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
export declare function statusSubmodules(gitDir: string, workDir: string, options?: StatusSubmoduleOptions): Promise<SubmoduleStatus[]>;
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
export declare function removeSubmodule(gitDir: string, workDir: string, submodulePath: string, force?: boolean): Promise<void>;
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
export declare function syncSubmodules(gitDir: string, workDir: string, options?: SyncSubmoduleOptions): Promise<string[]>;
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
export declare function deinitSubmodules(gitDir: string, workDir: string, options?: DeinitSubmoduleOptions): Promise<string[]>;
//# sourceMappingURL=submodule.d.ts.map