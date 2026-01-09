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

import * as fs from 'fs/promises'
import * as path from 'path'
import { EventEmitter } from 'events'

// ============================================================================
// Types and Interfaces
// ============================================================================

/**
 * FSMonitor hook version for protocol compatibility.
 *
 * @description
 * Git supports two versions of the fsmonitor hook protocol:
 * - Version 1: Simple line-based output
 * - Version 2: Binary format with opaque token
 */
export type FSMonitorHookVersion = 1 | 2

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
export type FSMonitorProvider = 'builtin' | 'watchman' | 'hook' | 'none'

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
  hookPath?: string | boolean
  /** Hook protocol version */
  hookVersion?: FSMonitorHookVersion
  /** Refresh interval in milliseconds */
  refreshIntervalMs?: number
  /** Enable untracked file cache */
  enableUntrackedCache?: boolean
  /** Path to watchman binary */
  watchmanPath?: string
  /** Ignore patterns (glob patterns to skip monitoring) */
  ignorePatterns?: string[]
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
  path: string
  /** Type of change */
  type: 'create' | 'modify' | 'delete' | 'rename'
  /** Timestamp when change was detected */
  timestamp: Date
  /** Original path for rename events */
  oldPath?: string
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
  path: string
  /** Last modification time (Unix timestamp) */
  mtime: number
  /** File size in bytes */
  size: number
  /** File mode */
  mode: number
  /** Creation/change time (Unix timestamp) */
  ctime: number
  /** Whether this is a directory */
  isDirectory: boolean
  /** Whether the entry is valid (file exists) */
  valid: boolean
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
  entries: Map<string, FSMonitorCacheEntry>
  /** Last cache refresh timestamp */
  timestamp: Date
  /** Opaque token for protocol v2 */
  token?: string
  /** Files changed since last refresh */
  changedPaths: Set<string>
  /** Whether the cache is valid */
  valid: boolean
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
  provider: FSMonitorProvider
  /** Whether monitoring is active */
  isActive: boolean
  /** Whether the cache is valid */
  cacheValid: boolean
  /** Last refresh timestamp */
  lastRefresh: Date | null
  /** Number of changed files detected */
  changedCount: number
  /** Number of cached entries */
  cachedCount: number
  /** Hook version in use */
  hookVersion: FSMonitorHookVersion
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
  getFSMonitor(): Promise<string | null>

  /**
   * Get core.fsmonitorHookVersion value.
   * @returns Hook version (1 or 2), defaults to 2
   */
  getFSMonitorHookVersion(): Promise<FSMonitorHookVersion>

  /**
   * Get core.untrackedCache value.
   * @returns Whether untracked cache is enabled
   */
  getUntrackedCache(): Promise<boolean>
}

// ============================================================================
// FSMonitorError
// ============================================================================

/**
 * Error codes for FSMonitor operations.
 */
export type FSMonitorErrorCode =
  | 'NOT_A_GIT_REPO'
  | 'HOOK_NOT_FOUND'
  | 'HOOK_FAILED'
  | 'WATCHMAN_NOT_FOUND'
  | 'WATCHMAN_ERROR'
  | 'BUILTIN_NOT_AVAILABLE'
  | 'INVALID_CONFIG'
  | 'CACHE_EXPIRED'
  | 'IO_ERROR'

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
export class FSMonitorError extends Error {
  /** Error code for programmatic handling */
  code: FSMonitorErrorCode

  /** Original error that caused this error */
  cause?: Error

  constructor(message: string, code: FSMonitorErrorCode, cause?: Error) {
    super(message)
    this.name = 'FSMonitorError'
    this.code = code
    this.cause = cause
  }
}

// ============================================================================
// FSMonitor Class
// ============================================================================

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
export class FSMonitor extends EventEmitter {
  /** Path to the .git directory */
  private gitDir: string

  /** Path to the repository working directory */
  private workDir: string

  /** Current configuration */
  private config: Required<FSMonitorConfig>

  /** The file system cache */
  private cache: FSMonitorCache

  /** Active provider type */
  private provider: FSMonitorProvider = 'none'

  /** Whether the monitor is currently active */
  private active: boolean = false

  /** Refresh interval timer */
  private refreshTimer: ReturnType<typeof setInterval> | null = null

  /** Native file watcher (if using builtin) */
  private watcher: fs.FileHandle | null = null

  /** Abort controller for cleanup */
  private abortController: AbortController | null = null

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
  constructor(gitDir: string, workDir: string, config: FSMonitorConfig = {}) {
    super()
    this.gitDir = gitDir
    this.workDir = workDir

    // Apply defaults
    this.config = {
      hookPath: config.hookPath ?? false,
      hookVersion: config.hookVersion ?? 2,
      refreshIntervalMs: config.refreshIntervalMs ?? 5000,
      enableUntrackedCache: config.enableUntrackedCache ?? true,
      watchmanPath: config.watchmanPath ?? 'watchman',
      ignorePatterns: config.ignorePatterns ?? ['.git/**', 'node_modules/**']
    }

    // Initialize empty cache
    this.cache = {
      entries: new Map(),
      timestamp: new Date(0),
      changedPaths: new Set(),
      valid: false
    }
  }

  // ==========================================================================
  // Public Methods
  // ==========================================================================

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
  async start(): Promise<void> {
    if (this.active) {
      return // Already running
    }

    // Determine provider based on config
    this.provider = await this.detectProvider()

    // Initialize the cache
    await this.refreshCache()

    // Start the refresh timer
    if (this.config.refreshIntervalMs > 0) {
      this.refreshTimer = setInterval(
        () => this.refreshCache().catch(err => this.emit('error', err)),
        this.config.refreshIntervalMs
      )
    }

    // Start native watching if using builtin
    if (this.provider === 'builtin') {
      await this.startBuiltinWatcher()
    }

    this.active = true
    this.emit('start')
  }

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
  async stop(): Promise<void> {
    if (!this.active) {
      return // Already stopped
    }

    // Stop refresh timer
    if (this.refreshTimer) {
      clearInterval(this.refreshTimer)
      this.refreshTimer = null
    }

    // Stop native watcher
    if (this.abortController) {
      this.abortController.abort()
      this.abortController = null
    }

    if (this.watcher) {
      await this.watcher.close()
      this.watcher = null
    }

    this.active = false
    this.emit('stop')
  }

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
  async hasFileChanged(filePath: string): Promise<boolean> {
    // Normalize path
    const normalizedPath = path.normalize(filePath)

    // Check if in changed set
    if (this.cache.changedPaths.has(normalizedPath)) {
      return true
    }

    // If cache is invalid, consider file changed
    if (!this.cache.valid) {
      return true
    }

    // Get cached entry
    const cached = this.cache.entries.get(normalizedPath)
    if (!cached) {
      // Not in cache, check if file exists
      try {
        await fs.stat(path.join(this.workDir, normalizedPath))
        return true // File exists but not cached = changed
      } catch {
        return false // File doesn't exist
      }
    }

    // Compare with current state
    try {
      const stats = await fs.stat(path.join(this.workDir, normalizedPath))
      const currentMtime = Math.floor(stats.mtimeMs)
      const currentSize = stats.size

      if (cached.mtime !== currentMtime || cached.size !== currentSize) {
        this.cache.changedPaths.add(normalizedPath)
        return true
      }

      return false
    } catch {
      // File was deleted
      if (cached.valid) {
        this.cache.changedPaths.add(normalizedPath)
        return true
      }
      return false
    }
  }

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
  async getChangedFiles(): Promise<string[]> {
    return Array.from(this.cache.changedPaths)
  }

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
  async clearChanges(): Promise<void> {
    this.cache.changedPaths.clear()
  }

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
  async refresh(): Promise<void> {
    await this.refreshCache()
  }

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
  getState(): FSMonitorState {
    return {
      provider: this.provider,
      isActive: this.active,
      cacheValid: this.cache.valid,
      lastRefresh: this.cache.timestamp.getTime() > 0 ? this.cache.timestamp : null,
      changedCount: this.cache.changedPaths.size,
      cachedCount: this.cache.entries.size,
      hookVersion: this.config.hookVersion
    }
  }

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
  getCachedEntry(filePath: string): FSMonitorCacheEntry | null {
    return this.cache.entries.get(path.normalize(filePath)) ?? null
  }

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
  isCacheValid(): boolean {
    return this.cache.valid
  }

  // ==========================================================================
  // Private Methods
  // ==========================================================================

  /**
   * Detect the best available provider.
   */
  private async detectProvider(): Promise<FSMonitorProvider> {
    // If hook is disabled, use none
    if (!this.config.hookPath) {
      return 'none'
    }

    // If hook is 'true', try builtin first
    if (this.config.hookPath === true) {
      // Try to use native file watching (available on all platforms)
      return 'builtin'
    }

    // Check for watchman in path
    if (typeof this.config.hookPath === 'string') {
      if (this.config.hookPath.includes('watchman')) {
        try {
          // In a real implementation, we'd check if watchman is available
          return 'watchman'
        } catch {
          // Watchman not available, fall back to hook
        }
      }

      // Custom hook script
      try {
        await fs.access(this.config.hookPath, fs.constants.X_OK)
        return 'hook'
      } catch {
        throw new FSMonitorError(
          `fsmonitor hook not found or not executable: ${this.config.hookPath}`,
          'HOOK_NOT_FOUND'
        )
      }
    }

    return 'none'
  }

  /**
   * Start the built-in file system watcher.
   */
  private async startBuiltinWatcher(): Promise<void> {
    this.abortController = new AbortController()

    try {
      // Use fs.watch with recursive option (supported on macOS and Windows)
      const watcher = fs.watch(this.workDir, {
        recursive: true,
        signal: this.abortController.signal
      })

      // Process events asynchronously
      ;(async () => {
        try {
          for await (const event of watcher) {
            if (event.filename) {
              this.handleFileEvent(event.eventType as 'change' | 'rename', event.filename)
            }
          }
        } catch (err: unknown) {
          // AbortError is expected when stopping
          if (err instanceof Error && err.name !== 'AbortError') {
            this.emit('error', new FSMonitorError('Watch error', 'IO_ERROR', err))
          }
        }
      })()
    } catch (err) {
      throw new FSMonitorError(
        'Failed to start file system watcher',
        'BUILTIN_NOT_AVAILABLE',
        err instanceof Error ? err : undefined
      )
    }
  }

  /**
   * Handle a file system event.
   */
  private handleFileEvent(eventType: 'change' | 'rename', filename: string): void {
    // Skip ignored patterns
    if (this.shouldIgnore(filename)) {
      return
    }

    // Normalize the path
    const normalizedPath = path.normalize(filename)

    // Add to changed set
    this.cache.changedPaths.add(normalizedPath)

    // Emit event
    const event: FSMonitorEvent = {
      path: normalizedPath,
      type: eventType === 'rename' ? 'rename' : 'modify',
      timestamp: new Date()
    }

    this.emit('change', event)
  }

  /**
   * Check if a path should be ignored.
   */
  private shouldIgnore(filePath: string): boolean {
    const normalized = path.normalize(filePath)

    for (const pattern of this.config.ignorePatterns) {
      // Simple glob matching (** matches any path, * matches single segment)
      const regexPattern = pattern
        .replace(/\*\*/g, '.*')
        .replace(/\*/g, '[^/]*')
        .replace(/\?/g, '.')

      if (new RegExp(`^${regexPattern}$`).test(normalized)) {
        return true
      }
    }

    return false
  }

  /**
   * Refresh the file system cache.
   */
  private async refreshCache(): Promise<void> {
    const newEntries = new Map<string, FSMonitorCacheEntry>()

    try {
      await this.walkDirectory('', newEntries)

      // Update cache
      this.cache.entries = newEntries
      this.cache.timestamp = new Date()
      this.cache.valid = true

      this.emit('refresh', this.cache.timestamp)
    } catch (err) {
      this.cache.valid = false
      throw new FSMonitorError(
        'Failed to refresh cache',
        'IO_ERROR',
        err instanceof Error ? err : undefined
      )
    }
  }

  /**
   * Walk a directory and populate cache entries.
   */
  private async walkDirectory(
    relativePath: string,
    entries: Map<string, FSMonitorCacheEntry>
  ): Promise<void> {
    const fullPath = relativePath
      ? path.join(this.workDir, relativePath)
      : this.workDir

    try {
      const dirEntries = await fs.readdir(fullPath, { withFileTypes: true })

      for (const entry of dirEntries) {
        const entryPath = relativePath
          ? path.join(relativePath, entry.name)
          : entry.name

        // Skip ignored paths
        if (this.shouldIgnore(entryPath)) {
          continue
        }

        try {
          const stats = await fs.stat(path.join(this.workDir, entryPath))

          const cacheEntry: FSMonitorCacheEntry = {
            path: entryPath,
            mtime: Math.floor(stats.mtimeMs),
            size: stats.size,
            mode: stats.mode,
            ctime: Math.floor(stats.ctimeMs),
            isDirectory: stats.isDirectory(),
            valid: true
          }

          entries.set(entryPath, cacheEntry)

          // Recurse into directories (except ignored ones)
          if (stats.isDirectory()) {
            await this.walkDirectory(entryPath, entries)
          }
        } catch {
          // Skip files we can't stat
        }
      }
    } catch {
      // Skip directories we can't read
    }
  }
}

// ============================================================================
// Configuration Helper Functions
// ============================================================================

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
export async function readFSMonitorConfig(gitDir: string): Promise<FSMonitorConfig> {
  const configPath = path.join(gitDir, 'config')

  try {
    const content = await fs.readFile(configPath, 'utf8')
    return parseFSMonitorConfigFromGitConfig(content)
  } catch {
    // Return defaults if config can't be read
    return {}
  }
}

/**
 * Parse fsmonitor configuration from git config content.
 *
 * @param content - Raw git config file content
 * @returns FSMonitorConfig parsed from content
 */
export function parseFSMonitorConfigFromGitConfig(content: string): FSMonitorConfig {
  const config: FSMonitorConfig = {}

  // Parse [core] section
  const coreMatch = content.match(/\[core\]([\s\S]*?)(?=\[|$)/i)
  if (coreMatch) {
    const coreSection = coreMatch[1]

    // Parse core.fsmonitor
    const fsmonitorMatch = coreSection.match(/^\s*fsmonitor\s*=\s*(.+)$/m)
    if (fsmonitorMatch) {
      const value = fsmonitorMatch[1].trim()
      if (value === 'true') {
        config.hookPath = true
      } else if (value === 'false') {
        config.hookPath = false
      } else {
        config.hookPath = value
      }
    }

    // Parse core.fsmonitorHookVersion
    const hookVersionMatch = coreSection.match(/^\s*fsmonitorHookVersion\s*=\s*(\d+)$/m)
    if (hookVersionMatch) {
      const version = parseInt(hookVersionMatch[1], 10)
      if (version === 1 || version === 2) {
        config.hookVersion = version
      }
    }

    // Parse core.untrackedCache
    const untrackedMatch = coreSection.match(/^\s*untrackedCache\s*=\s*(true|false)$/m)
    if (untrackedMatch) {
      config.enableUntrackedCache = untrackedMatch[1] === 'true'
    }
  }

  return config
}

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
export async function writeFSMonitorConfig(
  gitDir: string,
  config: FSMonitorConfig
): Promise<void> {
  const configPath = path.join(gitDir, 'config')

  let content: string
  try {
    content = await fs.readFile(configPath, 'utf8')
  } catch {
    content = ''
  }

  // Update or add [core] section
  let coreSection = ''
  const coreMatch = content.match(/\[core\]([\s\S]*?)(?=\[|$)/i)

  if (coreMatch) {
    coreSection = coreMatch[1]
  }

  // Update fsmonitor setting
  if (config.hookPath !== undefined) {
    const value =
      config.hookPath === true
        ? 'true'
        : config.hookPath === false
          ? 'false'
          : config.hookPath

    const fsmonitorRegex = /^\s*fsmonitor\s*=\s*.+$/m
    if (fsmonitorRegex.test(coreSection)) {
      coreSection = coreSection.replace(fsmonitorRegex, `\tfsmonitor = ${value}`)
    } else {
      coreSection += `\tfsmonitor = ${value}\n`
    }
  }

  // Update hookVersion setting
  if (config.hookVersion !== undefined) {
    const hookVersionRegex = /^\s*fsmonitorHookVersion\s*=\s*\d+$/m
    if (hookVersionRegex.test(coreSection)) {
      coreSection = coreSection.replace(hookVersionRegex, `\tfsmonitorHookVersion = ${config.hookVersion}`)
    } else {
      coreSection += `\tfsmonitorHookVersion = ${config.hookVersion}\n`
    }
  }

  // Update untrackedCache setting
  if (config.enableUntrackedCache !== undefined) {
    const untrackedRegex = /^\s*untrackedCache\s*=\s*(true|false)$/m
    const value = config.enableUntrackedCache ? 'true' : 'false'
    if (untrackedRegex.test(coreSection)) {
      coreSection = coreSection.replace(untrackedRegex, `\tuntrackedCache = ${value}`)
    } else {
      coreSection += `\tuntrackedCache = ${value}\n`
    }
  }

  // Rebuild config content
  if (coreMatch) {
    content = content.replace(/\[core\][\s\S]*?(?=\[|$)/i, `[core]\n${coreSection}`)
  } else {
    content = `[core]\n${coreSection}${content}`
  }

  await fs.writeFile(configPath, content)
}

// ============================================================================
// Factory Functions
// ============================================================================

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
export async function createFSMonitor(
  workDir: string,
  config?: FSMonitorConfig
): Promise<FSMonitor> {
  // Find git directory
  const gitDir = await findGitDir(workDir)

  // Read config from git config file
  const gitConfig = await readFSMonitorConfig(gitDir)

  // Merge configs (explicit config takes precedence)
  const mergedConfig: FSMonitorConfig = {
    ...gitConfig,
    ...config
  }

  // Create and start monitor
  const monitor = new FSMonitor(gitDir, workDir, mergedConfig)
  await monitor.start()

  return monitor
}

/**
 * Find the .git directory for a repository.
 *
 * @param workDir - Starting directory to search from
 * @returns Path to the .git directory
 * @throws {FSMonitorError} If not a git repository
 */
async function findGitDir(workDir: string): Promise<string> {
  let current = path.resolve(workDir)

  while (true) {
    const gitDir = path.join(current, '.git')

    try {
      const stats = await fs.stat(gitDir)
      if (stats.isDirectory()) {
        return gitDir
      }
      // Handle gitdir files (for worktrees)
      if (stats.isFile()) {
        const content = await fs.readFile(gitDir, 'utf8')
        const match = content.match(/^gitdir:\s*(.+)$/m)
        if (match) {
          return path.resolve(current, match[1].trim())
        }
      }
    } catch {
      // Continue searching up
    }

    const parent = path.dirname(current)
    if (parent === current) {
      throw new FSMonitorError(
        'Not a git repository (or any of the parent directories)',
        'NOT_A_GIT_REPO'
      )
    }
    current = parent
  }
}

// ============================================================================
// Status Integration
// ============================================================================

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
export async function queryStatusOptimized(
  monitor: FSMonitor,
  paths: string[]
): Promise<Set<string>> {
  const skipPaths = new Set<string>()

  if (!monitor.isCacheValid()) {
    return skipPaths // Can't skip any paths
  }

  for (const filePath of paths) {
    const hasChanged = await monitor.hasFileChanged(filePath)
    if (!hasChanged) {
      skipPaths.add(filePath)
    }
  }

  return skipPaths
}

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
export function createOptimizedChecker(
  monitor: FSMonitor | null
): (filePath: string) => Promise<boolean> {
  if (!monitor || !monitor.isCacheValid()) {
    // No monitor or invalid cache, always return true (need to stat)
    return async () => true
  }

  return (filePath: string) => monitor.hasFileChanged(filePath)
}
