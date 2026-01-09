/**
 * gitx pull command tests
 *
 * RED phase tests for the pull command implementation.
 * These tests verify pulling (fetch + merge) from remote repositories,
 * handling different merge strategies, rebase support, and conflict handling.
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import * as fs from 'fs/promises'
import * as path from 'path'
import * as os from 'os'
import {
  pullCommand,
  pullFromRemote,
  type PullResult,
  type PullOptions
} from '../../../src/cli/commands/pull'
import { createCLI, type CommandContext } from '../../../src/cli/index'

// ============================================================================
// Test Helpers
// ============================================================================

/**
 * Create a temporary directory for testing
 */
async function createTempDir(): Promise<string> {
  return await fs.mkdtemp(path.join(os.tmpdir(), 'gitx-pull-test-'))
}

/**
 * Clean up temporary directory
 */
async function removeTempDir(dirPath: string): Promise<void> {
  try {
    await fs.rm(dirPath, { recursive: true, force: true })
  } catch {
    // Ignore cleanup errors
  }
}

/**
 * Create a mock git repository for testing
 */
async function createMockGitRepo(basePath: string, options: {
  branch?: string
  remotes?: Array<{
    name: string
    url: string
    refs?: Array<{ ref: string; sha: string }>
  }>
  commits?: Array<{
    sha: string
    message: string
    tree: string
  }>
  config?: {
    userName?: string
    userEmail?: string
  }
  tracking?: {
    local: string
    remote: string
    remoteBranch: string
  }
  diverged?: boolean
  conflicts?: string[]
} = {}): Promise<string> {
  const gitDir = path.join(basePath, '.git')

  // Create basic git structure
  await fs.mkdir(gitDir, { recursive: true })
  await fs.mkdir(path.join(gitDir, 'objects'), { recursive: true })
  await fs.mkdir(path.join(gitDir, 'refs', 'heads'), { recursive: true })
  await fs.mkdir(path.join(gitDir, 'refs', 'remotes'), { recursive: true })
  await fs.mkdir(path.join(gitDir, 'refs', 'tags'), { recursive: true })

  // Write HEAD
  const branchName = options.branch ?? 'main'
  await fs.writeFile(path.join(gitDir, 'HEAD'), `ref: refs/heads/${branchName}\n`)

  // Write branch ref
  const commitSha = options.commits?.[0]?.sha ?? 'a'.repeat(40)
  await fs.writeFile(
    path.join(gitDir, 'refs', 'heads', branchName),
    commitSha + '\n'
  )

  // Write config
  let config = `[core]
\trepositoryformatversion = 0
\tfilemode = true
\tbare = false
`
  if (options.config?.userName !== undefined || options.config?.userEmail !== undefined) {
    config += `[user]\n`
    if (options.config?.userName !== undefined) {
      config += `\tname = ${options.config.userName}\n`
    }
    if (options.config?.userEmail !== undefined) {
      config += `\temail = ${options.config.userEmail}\n`
    }
  }

  // Add remotes to config
  if (options.remotes) {
    for (const remote of options.remotes) {
      config += `[remote "${remote.name}"]\n`
      config += `\turl = ${remote.url}\n`
      config += `\tfetch = +refs/heads/*:refs/remotes/${remote.name}/*\n`

      // Create remote tracking refs directory
      await fs.mkdir(path.join(gitDir, 'refs', 'remotes', remote.name), { recursive: true })

      // Write remote refs
      if (remote.refs) {
        for (const ref of remote.refs) {
          const refPath = ref.ref.replace('refs/remotes/', '')
          await fs.writeFile(
            path.join(gitDir, 'refs', 'remotes', refPath),
            ref.sha + '\n'
          )
        }
      }
    }
  }

  // Add tracking branch config
  if (options.tracking) {
    config += `[branch "${options.tracking.local}"]\n`
    config += `\tremote = ${options.tracking.remote}\n`
    config += `\tmerge = refs/heads/${options.tracking.remoteBranch}\n`
  }

  await fs.writeFile(path.join(gitDir, 'config'), config)

  // Mock diverged state
  if (options.diverged) {
    await fs.writeFile(path.join(gitDir, 'mock-diverged'), '1')
  }

  // Mock conflicts
  if (options.conflicts && options.conflicts.length > 0) {
    await fs.writeFile(path.join(gitDir, 'mock-conflicts'), options.conflicts.join('\n'))
  }

  // Write mock commits
  if (options.commits) {
    for (const commit of options.commits) {
      await fs.writeFile(
        path.join(gitDir, 'mock-commit-' + commit.sha.substring(0, 7)),
        JSON.stringify(commit)
      )
    }
  }

  return basePath
}

/**
 * Capture CLI output
 */
function createOutputCapture() {
  const output: { stdout: string[]; stderr: string[] } = {
    stdout: [],
    stderr: []
  }

  return {
    output,
    stdout: (msg: string) => output.stdout.push(msg),
    stderr: (msg: string) => output.stderr.push(msg)
  }
}

/**
 * Create a mock command context
 */
function createMockContext(overrides: Partial<CommandContext> = {}): CommandContext {
  const capture = createOutputCapture()
  return {
    cwd: process.cwd(),
    args: [],
    options: {},
    rawArgs: [],
    stdout: capture.stdout,
    stderr: capture.stderr,
    ...overrides
  }
}

// ============================================================================
// Test Suite
// ============================================================================

describe('gitx pull command', () => {
  let tempDir: string

  beforeEach(async () => {
    tempDir = await createTempDir()
  })

  afterEach(async () => {
    await removeTempDir(tempDir)
  })

  // ==========================================================================
  // Test 1: Basic pull from default remote (origin)
  // ==========================================================================
  describe('Basic pull from default remote', () => {
    it('should pull from origin when no remote is specified', async () => {
      const repoPath = await createMockGitRepo(tempDir, {
        config: { userName: 'Test User', userEmail: 'test@example.com' },
        remotes: [{
          name: 'origin',
          url: 'https://github.com/example/repo.git',
          refs: [
            { ref: 'refs/remotes/origin/main', sha: 'abc1234567890123456789012345678901234567' }
          ]
        }],
        tracking: {
          local: 'main',
          remote: 'origin',
          remoteBranch: 'main'
        }
      })

      const result = await pullFromRemote(repoPath)

      expect(result).toBeDefined()
      expect(result.remote).toBe('origin')
      expect(result.success).toBe(true)
    })

    it('should fetch and merge in one operation', async () => {
      const repoPath = await createMockGitRepo(tempDir, {
        config: { userName: 'Test User', userEmail: 'test@example.com' },
        remotes: [{
          name: 'origin',
          url: 'https://github.com/example/repo.git'
        }],
        tracking: {
          local: 'main',
          remote: 'origin',
          remoteBranch: 'main'
        }
      })

      const result = await pullFromRemote(repoPath)

      expect(result.fetched).toBe(true)
      expect(result.merged).toBeDefined()
    })

    it('should update HEAD after successful pull', async () => {
      const repoPath = await createMockGitRepo(tempDir, {
        config: { userName: 'Test User', userEmail: 'test@example.com' },
        remotes: [{
          name: 'origin',
          url: 'https://github.com/example/repo.git',
          refs: [
            { ref: 'refs/remotes/origin/main', sha: 'newsha'.padEnd(40, '0') }
          ]
        }],
        tracking: {
          local: 'main',
          remote: 'origin',
          remoteBranch: 'main'
        }
      })

      const result = await pullFromRemote(repoPath)

      expect(result.newHead).toBeDefined()
    })

    it('should report pull statistics', async () => {
      const repoPath = await createMockGitRepo(tempDir, {
        config: { userName: 'Test User', userEmail: 'test@example.com' },
        remotes: [{
          name: 'origin',
          url: 'https://github.com/example/repo.git'
        }],
        tracking: {
          local: 'main',
          remote: 'origin',
          remoteBranch: 'main'
        }
      })

      const result = await pullFromRemote(repoPath)

      expect(result.stats).toBeDefined()
    })
  })

  // ==========================================================================
  // Test 2: Pull from specific remote
  // ==========================================================================
  describe('Pull from specific remote', () => {
    it('should pull from named remote', async () => {
      const repoPath = await createMockGitRepo(tempDir, {
        config: { userName: 'Test User', userEmail: 'test@example.com' },
        remotes: [
          { name: 'origin', url: 'https://github.com/example/repo.git' },
          { name: 'upstream', url: 'https://github.com/upstream/repo.git' }
        ]
      })

      const result = await pullFromRemote(repoPath, 'upstream', 'main')

      expect(result.remote).toBe('upstream')
      expect(result.success).toBe(true)
    })

    it('should pull specific branch from remote', async () => {
      const repoPath = await createMockGitRepo(tempDir, {
        config: { userName: 'Test User', userEmail: 'test@example.com' },
        remotes: [{
          name: 'origin',
          url: 'https://github.com/example/repo.git',
          refs: [
            { ref: 'refs/remotes/origin/develop', sha: 'dev123'.padEnd(40, '0') }
          ]
        }]
      })

      const result = await pullFromRemote(repoPath, 'origin', 'develop')

      expect(result.branch).toBe('develop')
    })

    it('should error for non-existent remote', async () => {
      const repoPath = await createMockGitRepo(tempDir, {
        remotes: [{ name: 'origin', url: 'https://github.com/example/repo.git' }]
      })

      await expect(pullFromRemote(repoPath, 'nonexistent')).rejects.toThrow()
    })

    it('should error for non-existent branch on remote', async () => {
      const repoPath = await createMockGitRepo(tempDir, {
        remotes: [{
          name: 'origin',
          url: 'https://github.com/example/repo.git'
        }]
      })

      await expect(pullFromRemote(repoPath, 'origin', 'nonexistent-branch')).rejects.toThrow()
    })
  })

  // ==========================================================================
  // Test 3: Fast-forward pull
  // ==========================================================================
  describe('Fast-forward pull', () => {
    it('should fast-forward when local is behind remote', async () => {
      const repoPath = await createMockGitRepo(tempDir, {
        config: { userName: 'Test User', userEmail: 'test@example.com' },
        remotes: [{
          name: 'origin',
          url: 'https://github.com/example/repo.git',
          refs: [
            { ref: 'refs/remotes/origin/main', sha: 'ahead1'.padEnd(40, '0') }
          ]
        }],
        tracking: {
          local: 'main',
          remote: 'origin',
          remoteBranch: 'main'
        }
      })

      const result = await pullFromRemote(repoPath)

      expect(result.mergeType).toBe('fast-forward')
    })

    it('should report already up-to-date when no changes', async () => {
      const currentSha = 'same12'.padEnd(40, '0')
      const repoPath = await createMockGitRepo(tempDir, {
        config: { userName: 'Test User', userEmail: 'test@example.com' },
        commits: [{ sha: currentSha, message: 'Current', tree: 'tree1' }],
        remotes: [{
          name: 'origin',
          url: 'https://github.com/example/repo.git',
          refs: [
            { ref: 'refs/remotes/origin/main', sha: currentSha }
          ]
        }],
        tracking: {
          local: 'main',
          remote: 'origin',
          remoteBranch: 'main'
        }
      })

      const result = await pullFromRemote(repoPath)

      expect(result.mergeType).toBe('already-up-to-date')
    })

    it('should fail fast-forward with --ff-only when diverged', async () => {
      const repoPath = await createMockGitRepo(tempDir, {
        config: { userName: 'Test User', userEmail: 'test@example.com' },
        diverged: true,
        remotes: [{
          name: 'origin',
          url: 'https://github.com/example/repo.git',
          refs: [
            { ref: 'refs/remotes/origin/main', sha: 'diverged'.padEnd(40, '0') }
          ]
        }],
        tracking: {
          local: 'main',
          remote: 'origin',
          remoteBranch: 'main'
        }
      })

      await expect(pullFromRemote(repoPath, undefined, undefined, { fastForwardOnly: true })).rejects.toThrow()
    })
  })

  // ==========================================================================
  // Test 4: Pull with merge commit
  // ==========================================================================
  describe('Pull with merge commit', () => {
    it('should create merge commit when branches have diverged', async () => {
      const repoPath = await createMockGitRepo(tempDir, {
        config: { userName: 'Test User', userEmail: 'test@example.com' },
        diverged: true,
        remotes: [{
          name: 'origin',
          url: 'https://github.com/example/repo.git',
          refs: [
            { ref: 'refs/remotes/origin/main', sha: 'remote1'.padEnd(40, '0') }
          ]
        }],
        tracking: {
          local: 'main',
          remote: 'origin',
          remoteBranch: 'main'
        }
      })

      const result = await pullFromRemote(repoPath)

      expect(result.mergeType).toBe('merge')
      expect(result.mergeCommitSha).toBeDefined()
    })

    it('should create merge commit with --no-ff even when fast-forward is possible', async () => {
      const repoPath = await createMockGitRepo(tempDir, {
        config: { userName: 'Test User', userEmail: 'test@example.com' },
        remotes: [{
          name: 'origin',
          url: 'https://github.com/example/repo.git',
          refs: [
            { ref: 'refs/remotes/origin/main', sha: 'ahead2'.padEnd(40, '0') }
          ]
        }],
        tracking: {
          local: 'main',
          remote: 'origin',
          remoteBranch: 'main'
        }
      })

      const result = await pullFromRemote(repoPath, undefined, undefined, { noFastForward: true })

      expect(result.mergeType).toBe('merge')
    })

    it('should use custom merge message with -m option', async () => {
      const repoPath = await createMockGitRepo(tempDir, {
        config: { userName: 'Test User', userEmail: 'test@example.com' },
        diverged: true,
        remotes: [{
          name: 'origin',
          url: 'https://github.com/example/repo.git',
          refs: [
            { ref: 'refs/remotes/origin/main', sha: 'remote2'.padEnd(40, '0') }
          ]
        }],
        tracking: {
          local: 'main',
          remote: 'origin',
          remoteBranch: 'main'
        }
      })

      const customMessage = 'Custom pull merge message'
      const result = await pullFromRemote(repoPath, undefined, undefined, { message: customMessage })

      expect(result.message).toBe(customMessage)
    })
  })

  // ==========================================================================
  // Test 5: Pull with rebase
  // ==========================================================================
  describe('Pull with rebase', () => {
    it('should rebase local commits on top of remote with --rebase', async () => {
      const repoPath = await createMockGitRepo(tempDir, {
        config: { userName: 'Test User', userEmail: 'test@example.com' },
        diverged: true,
        remotes: [{
          name: 'origin',
          url: 'https://github.com/example/repo.git',
          refs: [
            { ref: 'refs/remotes/origin/main', sha: 'remote3'.padEnd(40, '0') }
          ]
        }],
        tracking: {
          local: 'main',
          remote: 'origin',
          remoteBranch: 'main'
        }
      })

      const result = await pullFromRemote(repoPath, undefined, undefined, { rebase: true })

      expect(result.mergeType).toBe('rebase')
    })

    it('should preserve merge commits with --rebase=preserve-merges', async () => {
      const repoPath = await createMockGitRepo(tempDir, {
        config: { userName: 'Test User', userEmail: 'test@example.com' },
        diverged: true,
        remotes: [{
          name: 'origin',
          url: 'https://github.com/example/repo.git',
          refs: [
            { ref: 'refs/remotes/origin/main', sha: 'remote4'.padEnd(40, '0') }
          ]
        }],
        tracking: {
          local: 'main',
          remote: 'origin',
          remoteBranch: 'main'
        }
      })

      const result = await pullFromRemote(repoPath, undefined, undefined, { rebase: 'preserve-merges' })

      expect(result.rebaseMode).toBe('preserve-merges')
    })

    it('should handle rebase conflicts', async () => {
      const repoPath = await createMockGitRepo(tempDir, {
        config: { userName: 'Test User', userEmail: 'test@example.com' },
        diverged: true,
        conflicts: ['file.txt'],
        remotes: [{
          name: 'origin',
          url: 'https://github.com/example/repo.git',
          refs: [
            { ref: 'refs/remotes/origin/main', sha: 'remote5'.padEnd(40, '0') }
          ]
        }],
        tracking: {
          local: 'main',
          remote: 'origin',
          remoteBranch: 'main'
        }
      })

      const result = await pullFromRemote(repoPath, undefined, undefined, { rebase: true })

      expect(result.conflicts).toBeDefined()
      expect(result.conflicts!.length).toBeGreaterThan(0)
    })
  })

  // ==========================================================================
  // Test 6: Pull with conflicts
  // ==========================================================================
  describe('Pull with conflicts', () => {
    it('should detect merge conflicts during pull', async () => {
      const repoPath = await createMockGitRepo(tempDir, {
        config: { userName: 'Test User', userEmail: 'test@example.com' },
        diverged: true,
        conflicts: ['conflicted.txt', 'another.txt'],
        remotes: [{
          name: 'origin',
          url: 'https://github.com/example/repo.git',
          refs: [
            { ref: 'refs/remotes/origin/main', sha: 'conflict'.padEnd(40, '0') }
          ]
        }],
        tracking: {
          local: 'main',
          remote: 'origin',
          remoteBranch: 'main'
        }
      })

      const result = await pullFromRemote(repoPath)

      expect(result.mergeType).toBe('conflicted')
      expect(result.conflicts).toContain('conflicted.txt')
    })

    it('should create MERGE_HEAD file on conflict', async () => {
      const repoPath = await createMockGitRepo(tempDir, {
        config: { userName: 'Test User', userEmail: 'test@example.com' },
        diverged: true,
        conflicts: ['file.txt'],
        remotes: [{
          name: 'origin',
          url: 'https://github.com/example/repo.git',
          refs: [
            { ref: 'refs/remotes/origin/main', sha: 'conflict2'.padEnd(40, '0') }
          ]
        }],
        tracking: {
          local: 'main',
          remote: 'origin',
          remoteBranch: 'main'
        }
      })

      await pullFromRemote(repoPath)

      const mergeHeadExists = await fs.access(path.join(repoPath, '.git', 'MERGE_HEAD'))
        .then(() => true)
        .catch(() => false)
      expect(mergeHeadExists).toBe(true)
    })

    it('should allow continuing after conflict resolution', async () => {
      const repoPath = await createMockGitRepo(tempDir, {
        config: { userName: 'Test User', userEmail: 'test@example.com' }
      })

      // Set up merge in progress state
      const gitDir = path.join(repoPath, '.git')
      await fs.writeFile(path.join(gitDir, 'MERGE_HEAD'), 'merging'.padEnd(40, '0') + '\n')
      await fs.writeFile(path.join(gitDir, 'ORIG_HEAD'), 'original'.padEnd(40, '0') + '\n')
      await fs.writeFile(path.join(gitDir, 'MERGE_MSG'), 'Merge pull\n')

      // Import continuePull (would be exported from pull module)
      const { continuePull } = await import('../../../src/cli/commands/pull')
      const result = await continuePull(repoPath)

      expect(result.success).toBe(true)
    })
  })

  // ==========================================================================
  // Test 7: Tracking branch resolution
  // ==========================================================================
  describe('Tracking branch resolution', () => {
    it('should use upstream tracking branch when no args specified', async () => {
      const repoPath = await createMockGitRepo(tempDir, {
        config: { userName: 'Test User', userEmail: 'test@example.com' },
        remotes: [{
          name: 'origin',
          url: 'https://github.com/example/repo.git',
          refs: [
            { ref: 'refs/remotes/origin/main', sha: 'tracked'.padEnd(40, '0') }
          ]
        }],
        tracking: {
          local: 'main',
          remote: 'origin',
          remoteBranch: 'main'
        }
      })

      const result = await pullFromRemote(repoPath)

      expect(result.remote).toBe('origin')
      expect(result.branch).toBe('main')
    })

    it('should error when no tracking branch and no args', async () => {
      const repoPath = await createMockGitRepo(tempDir, {
        remotes: [{
          name: 'origin',
          url: 'https://github.com/example/repo.git'
        }]
        // No tracking config
      })

      await expect(pullFromRemote(repoPath)).rejects.toThrow(/no tracking/)
    })

    it('should override tracking branch with explicit args', async () => {
      const repoPath = await createMockGitRepo(tempDir, {
        config: { userName: 'Test User', userEmail: 'test@example.com' },
        remotes: [{
          name: 'origin',
          url: 'https://github.com/example/repo.git',
          refs: [
            { ref: 'refs/remotes/origin/feature', sha: 'feature1'.padEnd(40, '0') }
          ]
        }],
        tracking: {
          local: 'main',
          remote: 'origin',
          remoteBranch: 'main'
        }
      })

      const result = await pullFromRemote(repoPath, 'origin', 'feature')

      expect(result.branch).toBe('feature')
    })
  })

  // ==========================================================================
  // Test 8: Pull with tags
  // ==========================================================================
  describe('Pull with tags', () => {
    it('should fetch tags with --tags option', async () => {
      const repoPath = await createMockGitRepo(tempDir, {
        config: { userName: 'Test User', userEmail: 'test@example.com' },
        remotes: [{
          name: 'origin',
          url: 'https://github.com/example/repo.git'
        }],
        tracking: {
          local: 'main',
          remote: 'origin',
          remoteBranch: 'main'
        }
      })

      const result = await pullFromRemote(repoPath, undefined, undefined, { tags: true })

      expect(result.tags).toBeDefined()
    })

    it('should not fetch tags by default', async () => {
      const repoPath = await createMockGitRepo(tempDir, {
        config: { userName: 'Test User', userEmail: 'test@example.com' },
        remotes: [{
          name: 'origin',
          url: 'https://github.com/example/repo.git'
        }],
        tracking: {
          local: 'main',
          remote: 'origin',
          remoteBranch: 'main'
        }
      })

      const result = await pullFromRemote(repoPath)

      // Tags should only include those pointing to fetched commits
      expect(result.tags?.length ?? 0).toBe(0)
    })
  })

  // ==========================================================================
  // Test 9: Shallow pull
  // ==========================================================================
  describe('Shallow pull', () => {
    it('should limit depth with --depth option', async () => {
      const repoPath = await createMockGitRepo(tempDir, {
        config: { userName: 'Test User', userEmail: 'test@example.com' },
        remotes: [{
          name: 'origin',
          url: 'https://github.com/example/repo.git'
        }],
        tracking: {
          local: 'main',
          remote: 'origin',
          remoteBranch: 'main'
        }
      })

      const result = await pullFromRemote(repoPath, undefined, undefined, { depth: 1 })

      expect(result.shallow).toBe(true)
    })

    it('should unshallow with --unshallow option', async () => {
      const repoPath = await createMockGitRepo(tempDir, {
        config: { userName: 'Test User', userEmail: 'test@example.com' },
        remotes: [{
          name: 'origin',
          url: 'https://github.com/example/repo.git'
        }],
        tracking: {
          local: 'main',
          remote: 'origin',
          remoteBranch: 'main'
        }
      })

      // Create shallow file
      await fs.writeFile(path.join(repoPath, '.git', 'shallow'), 'abc123'.padEnd(40, '0') + '\n')

      const result = await pullFromRemote(repoPath, undefined, undefined, { unshallow: true })

      expect(result.shallow).toBe(false)
    })
  })

  // ==========================================================================
  // Test 10: Error handling
  // ==========================================================================
  describe('Error handling', () => {
    it('should error when not in a git repository', async () => {
      const nonGitDir = await createTempDir()

      await expect(pullFromRemote(nonGitDir)).rejects.toThrow()

      await removeTempDir(nonGitDir)
    })

    it('should error with uncommitted changes', async () => {
      const repoPath = await createMockGitRepo(tempDir, {
        remotes: [{
          name: 'origin',
          url: 'https://github.com/example/repo.git'
        }],
        tracking: {
          local: 'main',
          remote: 'origin',
          remoteBranch: 'main'
        }
      })

      // Create uncommitted changes marker
      await fs.writeFile(path.join(repoPath, '.git', 'mock-uncommitted'), '1')

      await expect(pullFromRemote(repoPath)).rejects.toThrow(/uncommitted|changes/)
    })

    it('should handle network errors gracefully', async () => {
      const repoPath = await createMockGitRepo(tempDir, {
        remotes: [{
          name: 'origin',
          url: 'https://nonexistent.example.com/repo.git'
        }],
        tracking: {
          local: 'main',
          remote: 'origin',
          remoteBranch: 'main'
        }
      })

      await expect(pullFromRemote(repoPath)).rejects.toThrow()
    })

    it('should handle authentication failures', async () => {
      const repoPath = await createMockGitRepo(tempDir, {
        remotes: [{
          name: 'origin',
          url: 'https://github.com/private/repo.git'
        }],
        tracking: {
          local: 'main',
          remote: 'origin',
          remoteBranch: 'main'
        }
      })

      await expect(pullFromRemote(repoPath)).rejects.toThrow()
    })
  })

  // ==========================================================================
  // Test 11: Verbose output
  // ==========================================================================
  describe('Verbose output', () => {
    it('should show detailed progress with --verbose', async () => {
      const repoPath = await createMockGitRepo(tempDir, {
        config: { userName: 'Test User', userEmail: 'test@example.com' },
        remotes: [{
          name: 'origin',
          url: 'https://github.com/example/repo.git'
        }],
        tracking: {
          local: 'main',
          remote: 'origin',
          remoteBranch: 'main'
        }
      })

      const capture = createOutputCapture()
      const ctx = createMockContext({
        cwd: repoPath,
        options: { verbose: true },
        stdout: capture.stdout,
        stderr: capture.stderr
      })

      await pullCommand(ctx)

      const allOutput = [...capture.output.stdout, ...capture.output.stderr].join('\n')
      expect(allOutput.length).toBeGreaterThan(0)
    })

    it('should show remote URL in verbose mode', async () => {
      const repoPath = await createMockGitRepo(tempDir, {
        config: { userName: 'Test User', userEmail: 'test@example.com' },
        remotes: [{
          name: 'origin',
          url: 'https://github.com/example/repo.git'
        }],
        tracking: {
          local: 'main',
          remote: 'origin',
          remoteBranch: 'main'
        }
      })

      const capture = createOutputCapture()
      const ctx = createMockContext({
        cwd: repoPath,
        options: { verbose: true },
        stdout: capture.stdout,
        stderr: capture.stderr
      })

      await pullCommand(ctx)

      const allOutput = [...capture.output.stdout, ...capture.output.stderr].join('\n')
      expect(allOutput).toContain('github.com')
    })
  })

  // ==========================================================================
  // Test 12: Abort pull operation
  // ==========================================================================
  describe('Abort pull operation', () => {
    it('should abort in-progress merge with --abort', async () => {
      const repoPath = await createMockGitRepo(tempDir, {
        config: { userName: 'Test User', userEmail: 'test@example.com' }
      })

      // Set up merge in progress state
      const gitDir = path.join(repoPath, '.git')
      await fs.writeFile(path.join(gitDir, 'MERGE_HEAD'), 'merging'.padEnd(40, '0') + '\n')
      await fs.writeFile(path.join(gitDir, 'ORIG_HEAD'), 'original'.padEnd(40, '0') + '\n')

      const { abortPull } = await import('../../../src/cli/commands/pull')
      const result = await abortPull(repoPath)

      expect(result.success).toBe(true)
    })

    it('should restore original HEAD after abort', async () => {
      const originalSha = 'original'.padEnd(40, '0')
      const repoPath = await createMockGitRepo(tempDir, {
        config: { userName: 'Test User', userEmail: 'test@example.com' }
      })

      // Set up merge in progress state
      const gitDir = path.join(repoPath, '.git')
      await fs.writeFile(path.join(gitDir, 'MERGE_HEAD'), 'merging'.padEnd(40, '0') + '\n')
      await fs.writeFile(path.join(gitDir, 'ORIG_HEAD'), originalSha + '\n')
      await fs.writeFile(path.join(gitDir, 'refs', 'heads', 'main'), 'merging'.padEnd(40, '0') + '\n')

      const { abortPull } = await import('../../../src/cli/commands/pull')
      await abortPull(repoPath)

      const headContent = await fs.readFile(path.join(repoPath, '.git', 'refs', 'heads', 'main'), 'utf8')
      expect(headContent.trim()).toBe(originalSha)
    })

    it('should error when no merge in progress', async () => {
      const repoPath = await createMockGitRepo(tempDir, {})

      const { abortPull } = await import('../../../src/cli/commands/pull')
      await expect(abortPull(repoPath)).rejects.toThrow(/no merge/)
    })
  })

  // ==========================================================================
  // CLI Integration tests
  // ==========================================================================
  describe('CLI Integration', () => {
    it('should register pull command with CLI', async () => {
      const cli = createCLI()
      cli.registerCommand('pull', pullCommand)

      const result = await cli.run(['pull', '--help'])

      expect(result.command).toBe('pull')
    })

    it('should accept remote name as positional argument', async () => {
      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })

      let receivedCtx: CommandContext | null = null
      cli.registerCommand('pull', (ctx) => {
        receivedCtx = ctx
      })

      await cli.run(['pull', 'upstream'])

      expect(receivedCtx).toBeDefined()
      expect(receivedCtx!.args).toContain('upstream')
    })

    it('should accept remote and branch as positional arguments', async () => {
      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })

      let receivedCtx: CommandContext | null = null
      cli.registerCommand('pull', (ctx) => {
        receivedCtx = ctx
      })

      await cli.run(['pull', 'origin', 'feature-branch'])

      expect(receivedCtx).toBeDefined()
      expect(receivedCtx!.args.length).toBeGreaterThanOrEqual(2)
    })

    it('should pass --rebase option to handler', async () => {
      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })

      let receivedCtx: CommandContext | null = null
      cli.registerCommand('pull', (ctx) => {
        receivedCtx = ctx
      })

      await cli.run(['pull', '--rebase'])

      expect(receivedCtx).toBeDefined()
      expect(receivedCtx!.options.rebase).toBe(true)
    })

    it('should pass --no-ff option to handler', async () => {
      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })

      let receivedCtx: CommandContext | null = null
      cli.registerCommand('pull', (ctx) => {
        receivedCtx = ctx
      })

      await cli.run(['pull', '--no-ff'])

      expect(receivedCtx).toBeDefined()
      expect(receivedCtx!.options['no-ff'] || receivedCtx!.options.noFf || receivedCtx!.options.ff === false).toBe(true)
    })

    it('should pass --ff-only option to handler', async () => {
      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })

      let receivedCtx: CommandContext | null = null
      cli.registerCommand('pull', (ctx) => {
        receivedCtx = ctx
      })

      await cli.run(['pull', '--ff-only'])

      expect(receivedCtx).toBeDefined()
      expect(receivedCtx!.options['ff-only'] || receivedCtx!.options.ffOnly).toBe(true)
    })
  })
})

// ============================================================================
// Module Export Tests
// ============================================================================

describe('Pull Module Exports', () => {
  it('should export pullCommand function', async () => {
    const module = await import('../../../src/cli/commands/pull')
    expect(typeof module.pullCommand).toBe('function')
  })

  it('should export pullFromRemote function', async () => {
    const module = await import('../../../src/cli/commands/pull')
    expect(typeof module.pullFromRemote).toBe('function')
  })

  it('should export abortPull function', async () => {
    const module = await import('../../../src/cli/commands/pull')
    expect(typeof module.abortPull).toBe('function')
  })

  it('should export continuePull function', async () => {
    const module = await import('../../../src/cli/commands/pull')
    expect(typeof module.continuePull).toBe('function')
  })

  it('should export PullResult type', async () => {
    // Type check - this verifies the export exists at compile time
    const result: PullResult = {
      remote: 'origin',
      branch: 'main',
      success: true,
      fetched: true,
      mergeType: 'fast-forward'
    }
    expect(result.remote).toBe('origin')
  })

  it('should export PullOptions type', async () => {
    const opts: PullOptions = {
      rebase: true,
      noFastForward: false,
      tags: true
    }
    expect(opts.rebase).toBe(true)
  })
})
