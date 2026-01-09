/**
 * @fileoverview Git fsmonitor Integration
 *
 * This module provides file system monitoring integration for faster git status
 * operations. It reduces the number of stat() calls on large repositories by
 * caching file system state and integrating with OS-level file system watchers.
 *
 * **Key Features**:
 * - Integration with OS file system monitoring APIs (fsevents on macOS, inotify on Linux)
 * - Support for core.fsmonitor configuration
 * - Cache file system state for faster status checks
 * - Hook into watchman or built-in fsevents
 * - Reduce stat() calls on large repositories
 *
 * **Configuration**:
 * Git configuration options supported:
 * - `core.fsmonitor`: Path to fsmonitor hook script or 'true' for built-in
 * - `core.fsmonitorHookVersion`: Version of the fsmonitor hook protocol (1 or 2)
 * - `core.untrackedCache`: Enable untracked file cache (works with fsmonitor)
 *
 * @module core/fsmonitor
 *
 * @example
 * ```typescript
 * import { FSMonitor, FSMonitorConfig, createFSMonitor } from './core/fsmonitor'
 *
 * // Using the monitor
 * const monitor = await createFSMonitor('/path/to/repo', {
 *   hookPath: true, // Use built-in monitoring
 *   refreshIntervalMs: 1000
 * })
 *
 * // Check if a file has changed
 * const hasChanges = await monitor.hasFileChanged('src/main.ts')
 *
 * // Get all changed files since last refresh
 * const changedFiles = await monitor.getChangedFiles()
 *
 * // Stop monitoring
 * await monitor.stop()
 * ```
 */
import { EventEmitter } from 'events';
/**
 * FSMonitor hook version for protocol compatibility.
 *
 * @description
 * Git supports two versions of the fsmonitor hook protocol:
 * - Version 1: Simple line-based output
 * - Version 2: Binary format with opaque token
 */
export type FSMonitorHookVersion = 1 | 2;
/**
 * FSMonitor provider type.
 *
 * @description
 * The source of file system monitoring:
 * - 'builtin': Uses native OS APIs (fsevents/inotify)
 * - 'watchman': Uses Facebook Watchman daemon
 * - 'hook': Uses a custom fsmonitor-watchman hook script
 * - 'none': No monitoring (fallback to stat() calls)
 */
export type FSMonitorProvider = 'builtin' | 'watchman' | 'hook' | 'none';
/**
 * Configuration for the FSMonitor.
 *
 * @description
 * Options for configuring the file system monitor behavior.
 *
 * @property hookPath - Path to fsmonitor hook script, 'true' for builtin, or false to disable
 * @property hookVersion - Protocol version to use (1 or 2)
 * @property refreshIntervalMs - How often to refresh the cache in milliseconds
 * @property enableUntrackedCache - Enable caching of untracked file status
 * @property watchmanPath - Path to watchman binary (if using watchman)
 */
export interface FSMonitorConfig {
    /** Path to hook script, 'true' for builtin, or false to disable */
    hookPath?: string | boolean;
    /** Hook protocol version */
    hookVersion?: FSMonitorHookVersion;
    /** Refresh interval in milliseconds */
    refreshIntervalMs?: number;
    /** Enable untracked file cache */
    enableUntrackedCache?: boolean;
    /** Path to watchman binary */
    watchmanPath?: string;
    /** Ignore patterns (glob patterns to skip monitoring) */
    ignorePatterns?: string[];
}
/**
 * File change event from the monitor.
 *
 * @description
 * Represents a detected change to a file or directory.
 *
 * @property path - Relative path from repository root
 * @property type - Type of change: 'create', 'modify', 'delete', or 'rename'
 * @property timestamp - When the change was detected
 * @property oldPath - For rename events, the original path
 */
export interface FSMonitorEvent {
    /** Relative path from repository root */
    path: string;
    /** Type of change */
    type: 'create' | 'modify' | 'delete' | 'rename';
    /** Timestamp when change was detected */
    timestamp: Date;
    /** Original path for rename events */
    oldPath?: string;
}
/**
 * Cached file state entry.
 *
 * @description
 * Stores the cached state of a file for comparison.
 *
 * @property path - File path relative to repository root
 * @property mtime - Last modification time
 * @property size - File size in bytes
 * @property mode - File mode
 * @property ctime - Creation/change time
 * @property isDirectory - Whether this is a directory
 */
export interface FSMonitorCacheEntry {
    /** Relative path from repository root */
    path: string;
    /** Last modification time (Unix timestamp) */
    mtime: number;
    /** File size in bytes */
    size: number;
    /** File mode */
    mode: number;
    /** Creation/change time (Unix timestamp) */
    ctime: number;
    /** Whether this is a directory */
    isDirectory: boolean;
    /** Whether the entry is valid (file exists) */
    valid: boolean;
}
/**
 * FSMonitor cache state.
 *
 * @description
 * The complete state of the file system cache.
 *
 * @property entries - Map of path to cache entry
 * @property timestamp - When the cache was last refreshed
 * @property token - Opaque token for fsmonitor protocol v2
 */
export interface FSMonitorCache {
    /** Cached file entries by path */
    entries: Map<string, FSMonitorCacheEntry>;
    /** Last cache refresh timestamp */
    timestamp: Date;
    /** Opaque token for protocol v2 */
    token?: string;
    /** Files changed since last refresh */
    changedPaths: Set<string>;
    /** Whether the cache is valid */
    valid: boolean;
}
/**
 * FSMonitor state returned by getState().
 *
 * @description
 * Summary of the current monitor state for status operations.
 *
 * @property provider - The monitoring provider in use
 * @property isActive - Whether monitoring is currently active
 * @property cacheValid - Whether the cache is considered valid
 * @property lastRefresh - When the cache was last refreshed
 * @property changedCount - Number of files with detected changes
 * @property cachedCount - Number of files in the cache
 */
export interface FSMonitorState {
    /** Active monitoring provider */
    provider: FSMonitorProvider;
    /** Whether monitoring is active */
    isActive: boolean;
    /** Whether the cache is valid */
    cacheValid: boolean;
    /** Last refresh timestamp */
    lastRefresh: Date | null;
    /** Number of changed files detected */
    changedCount: number;
    /** Number of cached entries */
    cachedCount: number;
    /** Hook version in use */
    hookVersion: FSMonitorHookVersion;
}
/**
 * Git configuration reader interface for fsmonitor settings.
 *
 * @description
 * Interface for reading fsmonitor-related configuration from git config.
 */
export interface FSMonitorConfigReader {
    /**
     * Get core.fsmonitor value.
     * @returns Hook path, 'true' for builtin, empty string if disabled
     */
    getFSMonitor(): Promise<string | null>;
    /**
     * Get core.fsmonitorHookVersion value.
     * @returns Hook version (1 or 2), defaults to 2
     */
    getFSMonitorHookVersion(): Promise<FSMonitorHookVersion>;
    /**
     * Get core.untrackedCache value.
     * @returns Whether untracked cache is enabled
     */
    getUntrackedCache(): Promise<boolean>;
}
/**
 * Error codes for FSMonitor operations.
 */
export type FSMonitorErrorCode = 'NOT_A_GIT_REPO' | 'HOOK_NOT_FOUND' | 'HOOK_FAILED' | 'WATCHMAN_NOT_FOUND' | 'WATCHMAN_ERROR' | 'BUILTIN_NOT_AVAILABLE' | 'INVALID_CONFIG' | 'CACHE_EXPIRED' | 'IO_ERROR';
/**
 * Custom error class for FSMonitor operations.
 *
 * @description
 * Provides detailed error information for fsmonitor failures.
 *
 * @example
 * ```typescript
 * try {
 *   const monitor = await createFSMonitor('/path/to/repo')
 * } catch (error) {
 *   if (error instanceof FSMonitorError) {
 *     if (error.code === 'WATCHMAN_NOT_FOUND') {
 *       console.log('Watchman is not installed, using fallback')
 *     }
 *   }
 * }
 * ```
 */
export declare class FSMonitorError extends Error {
    /** Error code for programmatic handling */
    code: FSMonitorErrorCode;
    /** Original error that caused this error */
    cause?: Error;
    constructor(message: string, code: FSMonitorErrorCode, cause?: Error);
}
/**
 * File system monitor for git repositories.
 *
 * @description
 * Provides file system monitoring integration for faster git status operations.
 * Caches file system state and integrates with OS-level file system watchers
 * to reduce the number of stat() calls on large repositories.
 *
 * **Usage**:
 * ```typescript
 * const monitor = new FSMonitor('/path/to/repo/.git', '/path/to/repo')
 * await monitor.start()
 *
 * // Check if files have changed
 * const changes = await monitor.getChangedFiles()
 *
 * // When done
 * await monitor.stop()
 * ```
 *
 * **Events**:
 * - 'change': Emitted when a file change is detected
 * - 'error': Emitted on monitoring errors
 * - 'refresh': Emitted when the cache is refreshed
 */
export declare class FSMonitor extends EventEmitter {
    /** Path to the .git directory */
    private gitDir;
    /** Path to the repository working directory */
    private workDir;
    /** Current configuration */
    private config;
    /** The file system cache */
    private cache;
    /** Active provider type */
    private provider;
    /** Whether the monitor is currently active */
    private active;
    /** Refresh interval timer */
    private refreshTimer;
    /** Native file watcher (if using builtin) */
    private watcher;
    /** Abort controller for cleanup */
    private abortController;
    /**
     * Create a new FSMonitor.
     *
     * @param gitDir - Path to the .git directory
     * @param workDir - Path to the repository working directory
     * @param config - Optional configuration
     *
     * @example
     * ```typescript
     * const monitor = new FSMonitor('/repo/.git', '/repo', {
     *   hookPath: true,
     *   refreshIntervalMs: 2000
     * })
     * ```
     */
    constructor(gitDir: string, workDir: string, config?: FSMonitorConfig);
    /**
     * Start the file system monitor.
     *
     * @description
     * Initializes the file system monitoring based on configuration.
     * Detects the best available provider and starts watching for changes.
     *
     * @returns Promise that resolves when monitoring is started
     *
     * @throws {FSMonitorError} If monitoring cannot be started
     *
     * @example
     * ```typescript
     * const monitor = new FSMonitor(gitDir, workDir)
     * await monitor.start()
     * console.log('Monitoring started with provider:', monitor.getState().provider)
     * ```
     */
    start(): Promise<void>;
    /**
     * Stop the file system monitor.
     *
     * @description
     * Stops all file system watching and cleans up resources.
     *
     * @returns Promise that resolves when monitoring is stopped
     *
     * @example
     * ```typescript
     * await monitor.stop()
     * console.log('Monitoring stopped')
     * ```
     */
    stop(): Promise<void>;
    /**
     * Check if a specific file has changed since the last cache refresh.
     *
     * @description
     * Performs a quick check using the cached file state. If the cache
     * is invalid or the file is not in the cache, falls back to stat().
     *
     * @param filePath - Relative path from repository root
     * @returns true if the file has changed or cache is invalid
     *
     * @example
     * ```typescript
     * if (await monitor.hasFileChanged('src/main.ts')) {
     *   console.log('File has been modified')
     * }
     * ```
     */
    hasFileChanged(filePath: string): Promise<boolean>;
    /**
     * Get all files that have changed since the last cache refresh.
     *
     * @description
     * Returns the set of file paths that have been detected as changed.
     * This is accumulated from file system events and explicit checks.
     *
     * @returns Array of changed file paths (relative to repository root)
     *
     * @example
     * ```typescript
     * const changes = await monitor.getChangedFiles()
     * for (const file of changes) {
     *   console.log('Changed:', file)
     * }
     * ```
     */
    getChangedFiles(): Promise<string[]>;
    /**
     * Clear the changed files set.
     *
     * @description
     * Resets the list of changed files. Call this after processing
     * the changes (e.g., after a git status operation).
     *
     * @example
     * ```typescript
     * const changes = await monitor.getChangedFiles()
     * // Process changes...
     * await monitor.clearChanges()
     * ```
     */
    clearChanges(): Promise<void>;
    /**
     * Force a full cache refresh.
     *
     * @description
     * Rebuilds the entire file cache by walking the working directory.
     * This is automatically called on start() and periodically based
     * on refreshIntervalMs.
     *
     * @returns Promise that resolves when refresh is complete
     *
     * @example
     * ```typescript
     * await monitor.refresh()
     * console.log('Cache refreshed at:', monitor.getState().lastRefresh)
     * ```
     */
    refresh(): Promise<void>;
    /**
     * Get the current monitor state.
     *
     * @description
     * Returns a summary of the current monitor state including provider,
     * cache validity, and statistics.
     *
     * @returns Current monitor state
     *
     * @example
     * ```typescript
     * const state = monitor.getState()
     * console.log(`Provider: ${state.provider}`)
     * console.log(`Active: ${state.isActive}`)
     * console.log(`Changed files: ${state.changedCount}`)
     * ```
     */
    getState(): FSMonitorState;
    /**
     * Query the cache for a file entry.
     *
     * @description
     * Returns the cached state of a file without checking the actual
     * file system. Useful for optimizing status operations.
     *
     * @param filePath - Relative path from repository root
     * @returns Cached entry or null if not cached
     *
     * @example
     * ```typescript
     * const entry = monitor.getCachedEntry('src/main.ts')
     * if (entry) {
     *   console.log(`Cached mtime: ${entry.mtime}`)
     * }
     * ```
     */
    getCachedEntry(filePath: string): FSMonitorCacheEntry | null;
    /**
     * Check if the cache is valid.
     *
     * @description
     * Returns whether the cache is considered valid for use.
     * The cache becomes invalid if an error occurs during refresh
     * or if the refresh interval has been exceeded significantly.
     *
     * @returns true if the cache is valid
     */
    isCacheValid(): boolean;
    /**
     * Detect the best available provider.
     */
    private detectProvider;
    /**
     * Start the built-in file system watcher.
     */
    private startBuiltinWatcher;
    /**
     * Handle a file system event.
     */
    private handleFileEvent;
    /**
     * Check if a path should be ignored.
     */
    private shouldIgnore;
    /**
     * Refresh the file system cache.
     */
    private refreshCache;
    /**
     * Walk a directory and populate cache entries.
     */
    private walkDirectory;
}
/**
 * Read fsmonitor configuration from git config file.
 *
 * @description
 * Parses git configuration to extract fsmonitor-related settings.
 *
 * @param gitDir - Path to the .git directory
 * @returns FSMonitorConfig with settings from git config
 *
 * @example
 * ```typescript
 * const config = await readFSMonitorConfig('/repo/.git')
 * console.log('Hook path:', config.hookPath)
 * ```
 */
export declare function readFSMonitorConfig(gitDir: string): Promise<FSMonitorConfig>;
/**
 * Parse fsmonitor configuration from git config content.
 *
 * @param content - Raw git config file content
 * @returns FSMonitorConfig parsed from content
 */
export declare function parseFSMonitorConfigFromGitConfig(content: string): FSMonitorConfig;
/**
 * Write fsmonitor configuration to git config.
 *
 * @description
 * Updates the git configuration file with fsmonitor settings.
 *
 * @param gitDir - Path to the .git directory
 * @param config - Configuration to write
 *
 * @example
 * ```typescript
 * await writeFSMonitorConfig('/repo/.git', {
 *   hookPath: true,
 *   hookVersion: 2
 * })
 * ```
 */
export declare function writeFSMonitorConfig(gitDir: string, config: FSMonitorConfig): Promise<void>;
/**
 * Create a new FSMonitor for a repository.
 *
 * @description
 * Factory function that creates and starts an FSMonitor for the specified
 * repository, automatically reading configuration from git config.
 *
 * @param workDir - Path to the repository working directory
 * @param config - Optional configuration overrides
 * @returns Started FSMonitor instance
 *
 * @throws {FSMonitorError} If the directory is not a git repository
 * @throws {FSMonitorError} If monitoring cannot be started
 *
 * @example
 * ```typescript
 * const monitor = await createFSMonitor('/path/to/repo')
 *
 * // Check for changes
 * const hasChanges = await monitor.hasFileChanged('src/main.ts')
 *
 * // When done
 * await monitor.stop()
 * ```
 */
export declare function createFSMonitor(workDir: string, config?: FSMonitorConfig): Promise<FSMonitor>;
/**
 * Query files for status with fsmonitor optimization.
 *
 * @description
 * Uses the fsmonitor cache to quickly identify which files need
 * full stat() calls during a status operation. Returns a set of
 * paths that definitely haven't changed (can skip stat).
 *
 * @param monitor - Active FSMonitor instance
 * @param paths - List of paths to query
 * @returns Set of paths that can be skipped (haven't changed)
 *
 * @example
 * ```typescript
 * const monitor = await createFSMonitor('/repo')
 * const skipPaths = await queryStatusOptimized(monitor, [
 *   'src/main.ts',
 *   'src/utils.ts',
 *   'package.json'
 * ])
 *
 * for (const path of allPaths) {
 *   if (skipPaths.has(path)) {
 *     // Use cached status
 *   } else {
 *     // Need to stat() this file
 *   }
 * }
 * ```
 */
export declare function queryStatusOptimized(monitor: FSMonitor, paths: string[]): Promise<Set<string>>;
/**
 * Create a status-optimized file checker function.
 *
 * @description
 * Returns a function that efficiently checks if files have changed
 * using the fsmonitor cache, falling back to stat() only when necessary.
 *
 * @param monitor - Active FSMonitor instance or null
 * @returns Function that checks if a file has changed
 *
 * @example
 * ```typescript
 * const monitor = await createFSMonitor('/repo')
 * const hasChanged = createOptimizedChecker(monitor)
 *
 * if (await hasChanged('src/main.ts')) {
 *   // File changed, update status
 * }
 * ```
 */
export declare function createOptimizedChecker(monitor: FSMonitor | null): (filePath: string) => Promise<boolean>;
//# sourceMappingURL=fsmonitor.d.ts.map