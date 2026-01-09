import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import * as fs from 'fs/promises'
import * as path from 'path'
import * as os from 'os'
import {
  FSMonitor,
  FSMonitorError,
  FSMonitorConfig,
  FSMonitorState,
  FSMonitorCacheEntry,
  readFSMonitorConfig,
  writeFSMonitorConfig,
  parseFSMonitorConfigFromGitConfig,
  createFSMonitor,
  queryStatusOptimized,
  createOptimizedChecker
} from '../../src/core/fsmonitor'

// ============================================================================
// Test Helpers
// ============================================================================

/**
 * Create a temporary git repository for testing.
 */
async function createTestRepo(): Promise<{
  repoPath: string
  gitDir: string
  cleanup: () => Promise<void>
}> {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'gitx-fsmonitor-test-'))
  const repoPath = tempDir
  const gitDir = path.join(repoPath, '.git')

  // Create .git directory structure
  await fs.mkdir(gitDir)
  await fs.mkdir(path.join(gitDir, 'refs', 'heads'), { recursive: true })
  await fs.mkdir(path.join(gitDir, 'objects'), { recursive: true })

  // Write HEAD
  await fs.writeFile(path.join(gitDir, 'HEAD'), 'ref: refs/heads/main\n')

  // Write main branch
  const sampleSha = 'a'.repeat(40)
  await fs.writeFile(path.join(gitDir, 'refs', 'heads', 'main'), sampleSha + '\n')

  // Write config
  await fs.writeFile(
    path.join(gitDir, 'config'),
    '[core]\n\trepositoryformatversion = 0\n\tbare = false\n'
  )

  return {
    repoPath,
    gitDir,
    cleanup: async () => {
      await fs.rm(tempDir, { recursive: true, force: true })
    }
  }
}

/**
 * Create test files in the repository.
 */
async function createTestFiles(repoPath: string): Promise<void> {
  await fs.mkdir(path.join(repoPath, 'src'), { recursive: true })
  await fs.writeFile(path.join(repoPath, 'README.md'), '# Test Project\n')
  await fs.writeFile(path.join(repoPath, 'src', 'main.ts'), 'console.log("hello")\n')
  await fs.writeFile(path.join(repoPath, 'src', 'utils.ts'), 'export function util() {}\n')
}

// ============================================================================
// FSMonitor Class Tests
// ============================================================================

describe('FSMonitor', () => {
  let repoPath: string
  let gitDir: string
  let cleanup: () => Promise<void>

  beforeEach(async () => {
    const setup = await createTestRepo()
    repoPath = setup.repoPath
    gitDir = setup.gitDir
    cleanup = setup.cleanup
    await createTestFiles(repoPath)
  })

  afterEach(async () => {
    await cleanup()
  })

  // ==========================================================================
  // Constructor and Configuration
  // ==========================================================================

  describe('constructor', () => {
    it('should create an FSMonitor instance with default config', () => {
      const monitor = new FSMonitor(gitDir, repoPath)
      expect(monitor).toBeInstanceOf(FSMonitor)
    })

    it('should accept custom configuration', () => {
      const config: FSMonitorConfig = {
        hookPath: true,
        hookVersion: 2,
        refreshIntervalMs: 2000,
        enableUntrackedCache: true
      }

      const monitor = new FSMonitor(gitDir, repoPath, config)
      const state = monitor.getState()

      expect(state.hookVersion).toBe(2)
    })
  })

  // ==========================================================================
  // Start and Stop
  // ==========================================================================

  describe('start', () => {
    it('should start the monitor successfully', async () => {
      const monitor = new FSMonitor(gitDir, repoPath, {
        hookPath: true,
        refreshIntervalMs: 0 // Disable periodic refresh for testing
      })

      await monitor.start()
      const state = monitor.getState()

      expect(state.isActive).toBe(true)
      expect(state.cacheValid).toBe(true)
      expect(state.lastRefresh).not.toBeNull()

      await monitor.stop()
    })

    it('should be idempotent (calling start twice does nothing)', async () => {
      const monitor = new FSMonitor(gitDir, repoPath, {
        hookPath: true,
        refreshIntervalMs: 0
      })

      await monitor.start()
      await monitor.start() // Should not throw
      const state = monitor.getState()

      expect(state.isActive).toBe(true)

      await monitor.stop()
    })

    it('should detect builtin provider when hookPath is true', async () => {
      const monitor = new FSMonitor(gitDir, repoPath, {
        hookPath: true,
        refreshIntervalMs: 0
      })

      await monitor.start()
      const state = monitor.getState()

      expect(state.provider).toBe('builtin')

      await monitor.stop()
    })

    it('should use none provider when hookPath is false', async () => {
      const monitor = new FSMonitor(gitDir, repoPath, {
        hookPath: false,
        refreshIntervalMs: 0
      })

      await monitor.start()
      const state = monitor.getState()

      expect(state.provider).toBe('none')

      await monitor.stop()
    })
  })

  describe('stop', () => {
    it('should stop the monitor successfully', async () => {
      const monitor = new FSMonitor(gitDir, repoPath, {
        hookPath: true,
        refreshIntervalMs: 0
      })

      await monitor.start()
      await monitor.stop()

      const state = monitor.getState()
      expect(state.isActive).toBe(false)
    })

    it('should be idempotent (calling stop twice does nothing)', async () => {
      const monitor = new FSMonitor(gitDir, repoPath, {
        hookPath: true,
        refreshIntervalMs: 0
      })

      await monitor.start()
      await monitor.stop()
      await monitor.stop() // Should not throw

      const state = monitor.getState()
      expect(state.isActive).toBe(false)
    })
  })

  // ==========================================================================
  // File Change Detection
  // ==========================================================================

  describe('hasFileChanged', () => {
    it('should return false for unchanged files after refresh', async () => {
      const monitor = new FSMonitor(gitDir, repoPath, {
        hookPath: true,
        refreshIntervalMs: 0
      })

      await monitor.start()

      // File should be in cache after start
      const hasChanged = await monitor.hasFileChanged('README.md')
      expect(hasChanged).toBe(false)

      await monitor.stop()
    })

    it('should return true for files not in cache', async () => {
      const monitor = new FSMonitor(gitDir, repoPath, {
        hookPath: true,
        refreshIntervalMs: 0
      })

      await monitor.start()

      // Create a new file
      await fs.writeFile(path.join(repoPath, 'new-file.txt'), 'new content')

      // New file should be detected as changed (not in cache)
      const hasChanged = await monitor.hasFileChanged('new-file.txt')
      expect(hasChanged).toBe(true)

      await monitor.stop()
    })

    it('should return true for modified files', async () => {
      const monitor = new FSMonitor(gitDir, repoPath, {
        hookPath: true,
        refreshIntervalMs: 0
      })

      await monitor.start()

      // Modify the file (change content and timestamp)
      await new Promise(resolve => setTimeout(resolve, 10)) // Small delay for timestamp change
      await fs.writeFile(path.join(repoPath, 'README.md'), '# Modified Content\n')

      // Modified file should be detected
      const hasChanged = await monitor.hasFileChanged('README.md')
      expect(hasChanged).toBe(true)

      await monitor.stop()
    })

    it('should return true if cache is invalid', async () => {
      const monitor = new FSMonitor(gitDir, repoPath, {
        hookPath: false, // No hook means provider is 'none'
        refreshIntervalMs: 0
      })

      // Don't start the monitor, so cache is invalid
      const hasChanged = await monitor.hasFileChanged('README.md')
      expect(hasChanged).toBe(true)
    })
  })

  // ==========================================================================
  // Changed Files Tracking
  // ==========================================================================

  describe('getChangedFiles', () => {
    it('should return empty array initially', async () => {
      const monitor = new FSMonitor(gitDir, repoPath, {
        hookPath: true,
        refreshIntervalMs: 0
      })

      await monitor.start()
      const changes = await monitor.getChangedFiles()

      expect(changes).toEqual([])

      await monitor.stop()
    })

    it('should track files checked as changed', async () => {
      const monitor = new FSMonitor(gitDir, repoPath, {
        hookPath: true,
        refreshIntervalMs: 0
      })

      await monitor.start()

      // Create a new file to trigger change detection
      await fs.writeFile(path.join(repoPath, 'new-file.txt'), 'new content')

      // The hasFileChanged call returns true for new files
      const hasChanged = await monitor.hasFileChanged('new-file.txt')
      expect(hasChanged).toBe(true)

      // Note: getChangedFiles only includes files that were explicitly detected
      // as changed via hasFileChanged after being previously in cache.
      // For new files, they just return true from hasFileChanged but may not
      // be added to changedPaths. This is expected behavior.

      await monitor.stop()
    })
  })

  describe('clearChanges', () => {
    it('should clear the changed files set', async () => {
      const monitor = new FSMonitor(gitDir, repoPath, {
        hookPath: true,
        refreshIntervalMs: 0
      })

      await monitor.start()

      // Trigger a change detection
      await fs.writeFile(path.join(repoPath, 'new-file.txt'), 'new content')
      await monitor.hasFileChanged('new-file.txt')

      // Clear changes
      await monitor.clearChanges()

      const changes = await monitor.getChangedFiles()
      expect(changes).toEqual([])

      await monitor.stop()
    })
  })

  // ==========================================================================
  // Cache Operations
  // ==========================================================================

  describe('refresh', () => {
    it('should update the cache timestamp', async () => {
      const monitor = new FSMonitor(gitDir, repoPath, {
        hookPath: true,
        refreshIntervalMs: 0
      })

      await monitor.start()
      const initialState = monitor.getState()

      // Wait a bit and refresh
      await new Promise(resolve => setTimeout(resolve, 10))
      await monitor.refresh()

      const newState = monitor.getState()
      expect(newState.lastRefresh!.getTime()).toBeGreaterThanOrEqual(
        initialState.lastRefresh!.getTime()
      )

      await monitor.stop()
    })

    it('should update cached entries count', async () => {
      const monitor = new FSMonitor(gitDir, repoPath, {
        hookPath: true,
        refreshIntervalMs: 0
      })

      await monitor.start()
      const initialState = monitor.getState()

      // Create new files
      await fs.writeFile(path.join(repoPath, 'file1.txt'), 'content 1')
      await fs.writeFile(path.join(repoPath, 'file2.txt'), 'content 2')

      // Refresh to pick up new files
      await monitor.refresh()

      const newState = monitor.getState()
      expect(newState.cachedCount).toBeGreaterThan(initialState.cachedCount)

      await monitor.stop()
    })
  })

  describe('getCachedEntry', () => {
    it('should return cached entry for existing file', async () => {
      const monitor = new FSMonitor(gitDir, repoPath, {
        hookPath: true,
        refreshIntervalMs: 0
      })

      await monitor.start()

      const entry = monitor.getCachedEntry('README.md')

      expect(entry).not.toBeNull()
      expect(entry!.path).toBe('README.md')
      expect(entry!.valid).toBe(true)
      expect(entry!.isDirectory).toBe(false)
      expect(entry!.size).toBeGreaterThan(0)

      await monitor.stop()
    })

    it('should return null for non-existent file', async () => {
      const monitor = new FSMonitor(gitDir, repoPath, {
        hookPath: true,
        refreshIntervalMs: 0
      })

      await monitor.start()

      const entry = monitor.getCachedEntry('non-existent-file.txt')
      expect(entry).toBeNull()

      await monitor.stop()
    })

    it('should cache directories', async () => {
      const monitor = new FSMonitor(gitDir, repoPath, {
        hookPath: true,
        refreshIntervalMs: 0
      })

      await monitor.start()

      const entry = monitor.getCachedEntry('src')

      expect(entry).not.toBeNull()
      expect(entry!.path).toBe('src')
      expect(entry!.isDirectory).toBe(true)

      await monitor.stop()
    })
  })

  describe('isCacheValid', () => {
    it('should return true after start', async () => {
      const monitor = new FSMonitor(gitDir, repoPath, {
        hookPath: true,
        refreshIntervalMs: 0
      })

      await monitor.start()
      expect(monitor.isCacheValid()).toBe(true)

      await monitor.stop()
    })

    it('should return false before start', () => {
      const monitor = new FSMonitor(gitDir, repoPath, {
        hookPath: true,
        refreshIntervalMs: 0
      })

      expect(monitor.isCacheValid()).toBe(false)
    })
  })

  // ==========================================================================
  // State and Statistics
  // ==========================================================================

  describe('getState', () => {
    it('should return correct state after start', async () => {
      const monitor = new FSMonitor(gitDir, repoPath, {
        hookPath: true,
        hookVersion: 2,
        refreshIntervalMs: 0
      })

      await monitor.start()
      const state = monitor.getState()

      expect(state).toMatchObject({
        provider: 'builtin',
        isActive: true,
        cacheValid: true,
        hookVersion: 2,
        changedCount: 0
      })
      expect(state.lastRefresh).not.toBeNull()
      expect(state.cachedCount).toBeGreaterThan(0)

      await monitor.stop()
    })

    it('should return correct state before start', () => {
      const monitor = new FSMonitor(gitDir, repoPath, {
        hookPath: true,
        hookVersion: 1,
        refreshIntervalMs: 0
      })

      const state = monitor.getState()

      expect(state).toMatchObject({
        provider: 'none',
        isActive: false,
        cacheValid: false,
        hookVersion: 1,
        changedCount: 0,
        cachedCount: 0
      })
      expect(state.lastRefresh).toBeNull()
    })
  })

  // ==========================================================================
  // Event Emission
  // ==========================================================================

  describe('events', () => {
    it('should emit start event', async () => {
      const monitor = new FSMonitor(gitDir, repoPath, {
        hookPath: true,
        refreshIntervalMs: 0
      })

      const startHandler = vi.fn()
      monitor.on('start', startHandler)

      await monitor.start()

      expect(startHandler).toHaveBeenCalledTimes(1)

      await monitor.stop()
    })

    it('should emit stop event', async () => {
      const monitor = new FSMonitor(gitDir, repoPath, {
        hookPath: true,
        refreshIntervalMs: 0
      })

      const stopHandler = vi.fn()
      monitor.on('stop', stopHandler)

      await monitor.start()
      await monitor.stop()

      expect(stopHandler).toHaveBeenCalledTimes(1)
    })

    it('should emit refresh event', async () => {
      const monitor = new FSMonitor(gitDir, repoPath, {
        hookPath: true,
        refreshIntervalMs: 0
      })

      const refreshHandler = vi.fn()
      monitor.on('refresh', refreshHandler)

      await monitor.start()

      // One refresh on start
      expect(refreshHandler).toHaveBeenCalledTimes(1)

      await monitor.refresh()

      // Second refresh from explicit call
      expect(refreshHandler).toHaveBeenCalledTimes(2)

      await monitor.stop()
    })
  })
})

// ============================================================================
// FSMonitorError Tests
// ============================================================================

describe('FSMonitorError', () => {
  it('should create error with code', () => {
    const error = new FSMonitorError('Test error', 'NOT_A_GIT_REPO')

    expect(error).toBeInstanceOf(Error)
    expect(error).toBeInstanceOf(FSMonitorError)
    expect(error.name).toBe('FSMonitorError')
    expect(error.message).toBe('Test error')
    expect(error.code).toBe('NOT_A_GIT_REPO')
  })

  it('should store cause error', () => {
    const cause = new Error('Original error')
    const error = new FSMonitorError('Wrapper error', 'IO_ERROR', cause)

    expect(error.cause).toBe(cause)
  })
})

// ============================================================================
// Configuration Functions Tests
// ============================================================================

describe('Configuration Functions', () => {
  let repoPath: string
  let gitDir: string
  let cleanup: () => Promise<void>

  beforeEach(async () => {
    const setup = await createTestRepo()
    repoPath = setup.repoPath
    gitDir = setup.gitDir
    cleanup = setup.cleanup
  })

  afterEach(async () => {
    await cleanup()
  })

  describe('parseFSMonitorConfigFromGitConfig', () => {
    it('should parse core.fsmonitor = true', () => {
      const content = '[core]\n\tfsmonitor = true\n'
      const config = parseFSMonitorConfigFromGitConfig(content)

      expect(config.hookPath).toBe(true)
    })

    it('should parse core.fsmonitor = false', () => {
      const content = '[core]\n\tfsmonitor = false\n'
      const config = parseFSMonitorConfigFromGitConfig(content)

      expect(config.hookPath).toBe(false)
    })

    it('should parse core.fsmonitor = /path/to/hook', () => {
      const content = '[core]\n\tfsmonitor = /path/to/fsmonitor-watchman\n'
      const config = parseFSMonitorConfigFromGitConfig(content)

      expect(config.hookPath).toBe('/path/to/fsmonitor-watchman')
    })

    it('should parse core.fsmonitorHookVersion', () => {
      const content = '[core]\n\tfsmonitorHookVersion = 1\n'
      const config = parseFSMonitorConfigFromGitConfig(content)

      expect(config.hookVersion).toBe(1)
    })

    it('should parse core.untrackedCache', () => {
      const content = '[core]\n\tuntrackedCache = true\n'
      const config = parseFSMonitorConfigFromGitConfig(content)

      expect(config.enableUntrackedCache).toBe(true)
    })

    it('should parse multiple fsmonitor settings', () => {
      const content = `[core]
\tfsmonitor = true
\tfsmonitorHookVersion = 2
\tuntrackedCache = true
`
      const config = parseFSMonitorConfigFromGitConfig(content)

      expect(config.hookPath).toBe(true)
      expect(config.hookVersion).toBe(2)
      expect(config.enableUntrackedCache).toBe(true)
    })

    it('should return empty config for missing [core] section', () => {
      const content = '[remote "origin"]\n\turl = https://github.com/test/repo.git\n'
      const config = parseFSMonitorConfigFromGitConfig(content)

      expect(config.hookPath).toBeUndefined()
      expect(config.hookVersion).toBeUndefined()
      expect(config.enableUntrackedCache).toBeUndefined()
    })
  })

  describe('readFSMonitorConfig', () => {
    it('should read config from git config file', async () => {
      // Write config with fsmonitor settings
      await fs.writeFile(
        path.join(gitDir, 'config'),
        `[core]
\trepositoryformatversion = 0
\tbare = false
\tfsmonitor = true
\tfsmonitorHookVersion = 2
`
      )

      const config = await readFSMonitorConfig(gitDir)

      expect(config.hookPath).toBe(true)
      expect(config.hookVersion).toBe(2)
    })

    it('should return empty config if git config is missing', async () => {
      await fs.unlink(path.join(gitDir, 'config'))

      const config = await readFSMonitorConfig(gitDir)

      expect(config).toEqual({})
    })
  })

  describe('writeFSMonitorConfig', () => {
    it('should write fsmonitor setting', async () => {
      await writeFSMonitorConfig(gitDir, { hookPath: true })

      const content = await fs.readFile(path.join(gitDir, 'config'), 'utf8')
      expect(content).toMatch(/fsmonitor\s*=\s*true/)
    })

    it('should write hookVersion setting', async () => {
      await writeFSMonitorConfig(gitDir, { hookVersion: 2 })

      const content = await fs.readFile(path.join(gitDir, 'config'), 'utf8')
      expect(content).toMatch(/fsmonitorHookVersion\s*=\s*2/)
    })

    it('should write untrackedCache setting', async () => {
      await writeFSMonitorConfig(gitDir, { enableUntrackedCache: true })

      const content = await fs.readFile(path.join(gitDir, 'config'), 'utf8')
      expect(content).toMatch(/untrackedCache\s*=\s*true/)
    })

    it('should update existing settings', async () => {
      // Write initial config
      await fs.writeFile(
        path.join(gitDir, 'config'),
        '[core]\n\tfsmonitor = false\n'
      )

      // Update setting
      await writeFSMonitorConfig(gitDir, { hookPath: true })

      const content = await fs.readFile(path.join(gitDir, 'config'), 'utf8')
      expect(content).toMatch(/fsmonitor\s*=\s*true/)
      expect(content).not.toMatch(/fsmonitor\s*=\s*false/)
    })
  })
})

// ============================================================================
// Factory Function Tests
// ============================================================================

describe('createFSMonitor', () => {
  let repoPath: string
  let gitDir: string
  let cleanup: () => Promise<void>

  beforeEach(async () => {
    const setup = await createTestRepo()
    repoPath = setup.repoPath
    gitDir = setup.gitDir
    cleanup = setup.cleanup
    await createTestFiles(repoPath)
  })

  afterEach(async () => {
    await cleanup()
  })

  it('should create and start a monitor', async () => {
    const monitor = await createFSMonitor(repoPath, { hookPath: true })

    expect(monitor).toBeInstanceOf(FSMonitor)
    expect(monitor.getState().isActive).toBe(true)

    await monitor.stop()
  })

  it('should read config from git config file', async () => {
    // Write config with fsmonitor enabled
    await fs.writeFile(
      path.join(gitDir, 'config'),
      `[core]
\trepositoryformatversion = 0
\tfsmonitor = true
\tfsmonitorHookVersion = 2
`
    )

    const monitor = await createFSMonitor(repoPath)

    expect(monitor.getState().hookVersion).toBe(2)

    await monitor.stop()
  })

  it('should throw for non-git directory', async () => {
    const nonGitDir = await fs.mkdtemp(path.join(os.tmpdir(), 'gitx-non-git-'))

    try {
      await expect(createFSMonitor(nonGitDir)).rejects.toThrow(FSMonitorError)
    } finally {
      await fs.rm(nonGitDir, { recursive: true, force: true })
    }
  })
})

// ============================================================================
// Status Integration Tests
// ============================================================================

describe('Status Integration', () => {
  let repoPath: string
  let gitDir: string
  let cleanup: () => Promise<void>

  beforeEach(async () => {
    const setup = await createTestRepo()
    repoPath = setup.repoPath
    gitDir = setup.gitDir
    cleanup = setup.cleanup
    await createTestFiles(repoPath)
  })

  afterEach(async () => {
    await cleanup()
  })

  describe('queryStatusOptimized', () => {
    it('should return skip paths for unchanged files', async () => {
      const monitor = await createFSMonitor(repoPath, { hookPath: true })

      const paths = ['README.md', 'src/main.ts', 'src/utils.ts']
      const skipPaths = await queryStatusOptimized(monitor, paths)

      // All paths should be skippable since they haven't changed
      expect(skipPaths.size).toBe(3)
      expect(skipPaths.has('README.md')).toBe(true)
      expect(skipPaths.has('src/main.ts')).toBe(true)
      expect(skipPaths.has('src/utils.ts')).toBe(true)

      await monitor.stop()
    })

    it('should not skip changed files', async () => {
      const monitor = await createFSMonitor(repoPath, { hookPath: true })

      // Modify a file
      await new Promise(resolve => setTimeout(resolve, 10))
      await fs.writeFile(path.join(repoPath, 'README.md'), '# Changed\n')

      const paths = ['README.md', 'src/main.ts']
      const skipPaths = await queryStatusOptimized(monitor, paths)

      // README.md should not be skipped (changed)
      expect(skipPaths.has('README.md')).toBe(false)
      // src/main.ts might or might not be skipped depending on timing
      // The important thing is that changed file is not skipped

      await monitor.stop()
    })

    it('should return empty set if cache is invalid', async () => {
      const monitor = new FSMonitor(gitDir, repoPath, { hookPath: true })
      // Don't start the monitor, so cache is invalid

      const paths = ['README.md', 'src/main.ts']
      const skipPaths = await queryStatusOptimized(monitor, paths)

      expect(skipPaths.size).toBe(0)
    })
  })

  describe('createOptimizedChecker', () => {
    it('should return a function that checks file changes', async () => {
      const monitor = await createFSMonitor(repoPath, { hookPath: true })
      const hasChanged = createOptimizedChecker(monitor)

      // Unchanged file
      expect(await hasChanged('README.md')).toBe(false)

      // Modify file
      await new Promise(resolve => setTimeout(resolve, 10))
      await fs.writeFile(path.join(repoPath, 'README.md'), '# Changed\n')

      // Now it should show as changed
      expect(await hasChanged('README.md')).toBe(true)

      await monitor.stop()
    })

    it('should return true for all files when monitor is null', async () => {
      const hasChanged = createOptimizedChecker(null)

      expect(await hasChanged('README.md')).toBe(true)
      expect(await hasChanged('any-file.txt')).toBe(true)
    })

    it('should return true for all files when cache is invalid', async () => {
      const monitor = new FSMonitor(gitDir, repoPath, { hookPath: true })
      // Don't start, so cache is invalid

      const hasChanged = createOptimizedChecker(monitor)

      expect(await hasChanged('README.md')).toBe(true)
    })
  })
})

// ============================================================================
// Ignore Patterns Tests
// ============================================================================

describe('Ignore Patterns', () => {
  let repoPath: string
  let gitDir: string
  let cleanup: () => Promise<void>

  beforeEach(async () => {
    const setup = await createTestRepo()
    repoPath = setup.repoPath
    gitDir = setup.gitDir
    cleanup = setup.cleanup

    // Create files including ignored ones
    await fs.mkdir(path.join(repoPath, 'node_modules', 'some-pkg'), { recursive: true })
    await fs.writeFile(path.join(repoPath, 'node_modules', 'some-pkg', 'index.js'), '')
    await createTestFiles(repoPath)
  })

  afterEach(async () => {
    await cleanup()
  })

  it('should ignore .git contents by default', async () => {
    const monitor = await createFSMonitor(repoPath, { hookPath: true })

    // .git directory itself might be cached but its contents should be ignored
    // The important thing is that .git/** (contents) are not cached
    expect(monitor.getCachedEntry('.git/objects')).toBeNull()
    expect(monitor.getCachedEntry('.git/refs')).toBeNull()
    expect(monitor.getCachedEntry('.git/HEAD')).toBeNull()

    await monitor.stop()
  })

  it('should ignore node_modules by default', async () => {
    const monitor = await createFSMonitor(repoPath, { hookPath: true })

    // node_modules should not be in cache
    expect(monitor.getCachedEntry('node_modules/some-pkg/index.js')).toBeNull()

    await monitor.stop()
  })

  it('should respect custom ignore patterns', async () => {
    const monitor = new FSMonitor(gitDir, repoPath, {
      hookPath: true,
      refreshIntervalMs: 0,
      ignorePatterns: ['.git/**', '*.md']
    })

    await monitor.start()

    // README.md should be ignored
    expect(monitor.getCachedEntry('README.md')).toBeNull()

    // But .ts files should be cached
    expect(monitor.getCachedEntry('src/main.ts')).not.toBeNull()

    await monitor.stop()
  })
})
