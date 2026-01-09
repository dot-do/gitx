/**
 * gitx bisect command tests
 *
 * RED phase tests for the bisect command implementation.
 * These tests verify the bisect command for binary search debugging
 * through commit history to find when a bug was introduced.
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import * as fs from 'fs/promises'
import * as path from 'path'
import * as os from 'os'
import {
  bisectCommand,
  bisectStart,
  bisectBad,
  bisectGood,
  bisectReset,
  bisectLog,
  bisectSkip,
  bisectRun,
  bisectVisualize,
  getBisectStatus,
  type BisectOptions,
  type BisectResult,
  type BisectStatus
} from '../../../src/cli/commands/bisect'
import { createCLI, type CommandContext } from '../../../src/cli/index'

// ============================================================================
// Test Helpers
// ============================================================================

/**
 * Create a temporary directory for testing
 */
async function createTempDir(): Promise<string> {
  return await fs.mkdtemp(path.join(os.tmpdir(), 'gitx-bisect-test-'))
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
 * Create a mock git repository for testing bisect scenarios
 */
async function createMockGitRepo(basePath: string, options: {
  currentBranch?: string
  commits?: Array<{
    sha: string
    message: string
    parents?: string[]
    date?: Date
  }>
  headCommit?: string
  bisectState?: {
    bad?: string
    good?: string[]
    current?: string
    started?: boolean
    log?: Array<{ action: string; sha: string; message?: string }>
    remaining?: string[]
    skipped?: string[]
  }
  config?: {
    userName?: string
    userEmail?: string
  }
} = {}): Promise<string> {
  const gitDir = path.join(basePath, '.git')

  // Create basic git structure
  await fs.mkdir(gitDir, { recursive: true })
  await fs.mkdir(path.join(gitDir, 'objects'), { recursive: true })
  await fs.mkdir(path.join(gitDir, 'refs', 'heads'), { recursive: true })
  await fs.mkdir(path.join(gitDir, 'refs', 'bisect'), { recursive: true })

  const currentBranch = options.currentBranch ?? 'main'

  // Write HEAD
  await fs.writeFile(path.join(gitDir, 'HEAD'), `ref: refs/heads/${currentBranch}\n`)

  // Default commits if not provided
  const commits = options.commits ?? [
    { sha: 'a'.repeat(40), message: 'initial commit' }
  ]

  // Write branch ref
  const headCommit = options.headCommit ?? commits[0]?.sha ?? 'a'.repeat(40)
  await fs.writeFile(
    path.join(gitDir, 'refs', 'heads', currentBranch),
    headCommit + '\n'
  )

  // Write config
  let config = `[core]
\trepositoryformatversion = 0
\tfilemode = true
\tbare = false
`
  if (options.config?.userName || options.config?.userEmail) {
    config += `[user]\n`
    if (options.config?.userName) {
      config += `\tname = ${options.config.userName}\n`
    }
    if (options.config?.userEmail) {
      config += `\temail = ${options.config.userEmail}\n`
    }
  }
  await fs.writeFile(path.join(gitDir, 'config'), config)

  // Write mock commit graph
  const commitGraph: Record<string, { message: string; parents: string[]; date: number }> = {}
  for (let i = 0; i < commits.length; i++) {
    const commit = commits[i]
    commitGraph[commit.sha] = {
      message: commit.message,
      parents: commit.parents ?? (i < commits.length - 1 ? [commits[i + 1].sha] : []),
      date: commit.date ? commit.date.getTime() : Date.now() - (i * 86400000)
    }
  }
  await fs.writeFile(path.join(gitDir, 'mock-commit-graph'), JSON.stringify(commitGraph))

  // Write bisect state if provided
  if (options.bisectState) {
    const bisectDir = path.join(gitDir, 'refs', 'bisect')

    if (options.bisectState.started) {
      // Mark bisect as started
      await fs.writeFile(path.join(gitDir, 'BISECT_START'), currentBranch + '\n')
    }

    if (options.bisectState.bad) {
      await fs.writeFile(path.join(bisectDir, 'bad'), options.bisectState.bad + '\n')
    }

    if (options.bisectState.good && options.bisectState.good.length > 0) {
      for (let i = 0; i < options.bisectState.good.length; i++) {
        const goodSha = options.bisectState.good[i]
        await fs.writeFile(
          path.join(bisectDir, `good-${goodSha.substring(0, 7)}`),
          goodSha + '\n'
        )
      }
    }

    if (options.bisectState.current) {
      await fs.writeFile(path.join(gitDir, 'BISECT_HEAD'), options.bisectState.current + '\n')
    }

    if (options.bisectState.log && options.bisectState.log.length > 0) {
      const logContent = options.bisectState.log
        .map(entry => `# ${entry.action}: [${entry.sha.substring(0, 7)}] ${entry.message ?? ''}`)
        .join('\n')
      await fs.writeFile(path.join(gitDir, 'BISECT_LOG'), logContent + '\n')
    }

    if (options.bisectState.skipped && options.bisectState.skipped.length > 0) {
      for (const skippedSha of options.bisectState.skipped) {
        await fs.writeFile(
          path.join(bisectDir, `skip-${skippedSha.substring(0, 7)}`),
          skippedSha + '\n'
        )
      }
    }

    if (options.bisectState.remaining) {
      await fs.writeFile(
        path.join(gitDir, 'mock-bisect-remaining'),
        JSON.stringify(options.bisectState.remaining)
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

// Sample SHAs for testing (representing a linear commit history)
const commit1 = 'aaaaaaa'.padEnd(40, '0') // oldest/initial
const commit2 = 'bbbbbbb'.padEnd(40, '0')
const commit3 = 'ccccccc'.padEnd(40, '0')
const commit4 = 'ddddddd'.padEnd(40, '0')
const commit5 = 'eeeeeee'.padEnd(40, '0')
const commit6 = 'fffffff'.padEnd(40, '0')
const commit7 = 'ggggggg'.padEnd(40, '0')
const commit8 = 'hhhhhhh'.padEnd(40, '0') // newest/HEAD

// ============================================================================
// Test Suite
// ============================================================================

describe('gitx bisect command', () => {
  let tempDir: string

  beforeEach(async () => {
    tempDir = await createTempDir()
  })

  afterEach(async () => {
    await removeTempDir(tempDir)
  })

  // ==========================================================================
  // 1. bisect start - Start a bisect session
  // ==========================================================================
  describe('bisect start - Start a bisect session', () => {
    it('should start a bisect session', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: commit8, message: 'commit 8' },
          { sha: commit7, message: 'commit 7' },
          { sha: commit6, message: 'commit 6' },
          { sha: commit5, message: 'commit 5' },
          { sha: commit4, message: 'commit 4' },
          { sha: commit3, message: 'commit 3' },
          { sha: commit2, message: 'commit 2' },
          { sha: commit1, message: 'commit 1' }
        ],
        headCommit: commit8
      })

      const result = await bisectStart(tempDir)

      expect(result.success).toBe(true)
      expect(result.started).toBe(true)
    })

    it('should start bisect with bad and good refs', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: commit8, message: 'commit 8' },
          { sha: commit4, message: 'commit 4' },
          { sha: commit1, message: 'commit 1' }
        ],
        headCommit: commit8
      })

      const result = await bisectStart(tempDir, {
        bad: commit8,
        good: [commit1]
      })

      expect(result.success).toBe(true)
      expect(result.badRef).toBe(commit8)
      expect(result.goodRefs).toContain(commit1)
    })

    it('should checkout to midpoint commit after start', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: commit8, message: 'commit 8' },
          { sha: commit7, message: 'commit 7' },
          { sha: commit6, message: 'commit 6' },
          { sha: commit5, message: 'commit 5' },
          { sha: commit4, message: 'commit 4' },
          { sha: commit3, message: 'commit 3' },
          { sha: commit2, message: 'commit 2' },
          { sha: commit1, message: 'commit 1' }
        ],
        headCommit: commit8
      })

      const result = await bisectStart(tempDir, {
        bad: commit8,
        good: [commit1]
      })

      expect(result.currentCommit).toBeDefined()
      // Should be somewhere in the middle
      expect(result.currentCommit).not.toBe(commit8)
      expect(result.currentCommit).not.toBe(commit1)
    })

    it('should report number of revisions to test', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: commit8, message: 'commit 8' },
          { sha: commit7, message: 'commit 7' },
          { sha: commit6, message: 'commit 6' },
          { sha: commit5, message: 'commit 5' },
          { sha: commit4, message: 'commit 4' },
          { sha: commit3, message: 'commit 3' },
          { sha: commit2, message: 'commit 2' },
          { sha: commit1, message: 'commit 1' }
        ],
        headCommit: commit8
      })

      const result = await bisectStart(tempDir, {
        bad: commit8,
        good: [commit1]
      })

      expect(result.remaining).toBeGreaterThan(0)
      expect(result.stepsRemaining).toBeGreaterThan(0)
    })

    it('should work via CLI', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: commit8, message: 'commit 8' },
          { sha: commit1, message: 'commit 1' }
        ],
        headCommit: commit8
      })

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('bisect', bisectCommand)

      const result = await cli.run(['bisect', 'start', '--cwd', tempDir])

      expect(result.exitCode).toBe(0)
    })

    it('should accept HEAD as bad ref', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: commit8, message: 'commit 8' },
          { sha: commit1, message: 'commit 1' }
        ],
        headCommit: commit8
      })

      const result = await bisectStart(tempDir, {
        bad: 'HEAD',
        good: [commit1]
      })

      expect(result.success).toBe(true)
      expect(result.badRef).toBe(commit8)
    })

    it('should fail if already bisecting', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: commit8, message: 'commit 8' },
          { sha: commit1, message: 'commit 1' }
        ],
        headCommit: commit8,
        bisectState: {
          started: true,
          bad: commit8,
          good: [commit1]
        }
      })

      await expect(bisectStart(tempDir))
        .rejects.toThrow(/already.*bisect|bisect.*progress/i)
    })

    it('should support --no-checkout option', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: commit8, message: 'commit 8' },
          { sha: commit1, message: 'commit 1' }
        ],
        headCommit: commit8
      })

      const result = await bisectStart(tempDir, {
        bad: commit8,
        good: [commit1],
        noCheckout: true
      })

      expect(result.success).toBe(true)
      // HEAD should remain on original commit
    })

    it('should support --first-parent option', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: commit8, message: 'commit 8' },
          { sha: commit4, message: 'commit 4', parents: [commit3, commit2] }, // merge commit
          { sha: commit3, message: 'commit 3' },
          { sha: commit2, message: 'commit 2' },
          { sha: commit1, message: 'commit 1' }
        ],
        headCommit: commit8
      })

      const result = await bisectStart(tempDir, {
        bad: commit8,
        good: [commit1],
        firstParent: true
      })

      expect(result.success).toBe(true)
    })
  })

  // ==========================================================================
  // 2. bisect bad - Mark current commit as bad
  // ==========================================================================
  describe('bisect bad - Mark current commit as bad', () => {
    it('should mark current commit as bad', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: commit8, message: 'commit 8' },
          { sha: commit4, message: 'commit 4' },
          { sha: commit1, message: 'commit 1' }
        ],
        headCommit: commit8,
        bisectState: {
          started: true,
          good: [commit1],
          current: commit4
        }
      })

      const result = await bisectBad(tempDir)

      expect(result.success).toBe(true)
      expect(result.markedBad).toBe(commit4)
    })

    it('should mark specific commit as bad', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: commit8, message: 'commit 8' },
          { sha: commit4, message: 'commit 4' },
          { sha: commit1, message: 'commit 1' }
        ],
        headCommit: commit8,
        bisectState: {
          started: true,
          good: [commit1]
        }
      })

      const result = await bisectBad(tempDir, commit8)

      expect(result.success).toBe(true)
      expect(result.markedBad).toBe(commit8)
    })

    it('should move to next midpoint after marking bad', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: commit8, message: 'commit 8' },
          { sha: commit7, message: 'commit 7' },
          { sha: commit6, message: 'commit 6' },
          { sha: commit5, message: 'commit 5' },
          { sha: commit4, message: 'commit 4' },
          { sha: commit1, message: 'commit 1' }
        ],
        headCommit: commit8,
        bisectState: {
          started: true,
          bad: commit8,
          good: [commit1],
          current: commit5,
          remaining: [commit7, commit6, commit5, commit4, commit3, commit2]
        }
      })

      const result = await bisectBad(tempDir)

      expect(result.nextCommit).toBeDefined()
      // Next commit should be between good and new bad
    })

    it('should report found culprit when narrowed down', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: commit3, message: 'introduce bug' },
          { sha: commit2, message: 'good commit' },
          { sha: commit1, message: 'initial' }
        ],
        headCommit: commit3,
        bisectState: {
          started: true,
          bad: commit3,
          good: [commit2],
          current: commit3,
          remaining: []
        }
      })

      const result = await bisectBad(tempDir)

      expect(result.found).toBe(true)
      expect(result.culprit).toBe(commit3)
    })

    it('should fail when not bisecting', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: commit8, message: 'commit 8' }
        ],
        headCommit: commit8
      })

      await expect(bisectBad(tempDir))
        .rejects.toThrow(/not.*bisect|no bisect/i)
    })

    it('should work via CLI', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: commit8, message: 'commit 8' },
          { sha: commit1, message: 'commit 1' }
        ],
        headCommit: commit8,
        bisectState: {
          started: true,
          good: [commit1]
        }
      })

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('bisect', bisectCommand)

      const result = await cli.run(['bisect', 'bad', '--cwd', tempDir])

      expect(result.exitCode).toBe(0)
    })

    it('should accept "new" as alias for bad', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: commit8, message: 'commit 8' },
          { sha: commit1, message: 'commit 1' }
        ],
        headCommit: commit8,
        bisectState: {
          started: true,
          good: [commit1]
        }
      })

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('bisect', bisectCommand)

      const result = await cli.run(['bisect', 'new', '--cwd', tempDir])

      expect(result.exitCode).toBe(0)
    })
  })

  // ==========================================================================
  // 3. bisect good - Mark current commit as good
  // ==========================================================================
  describe('bisect good - Mark current commit as good', () => {
    it('should mark current commit as good', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: commit8, message: 'commit 8' },
          { sha: commit4, message: 'commit 4' },
          { sha: commit1, message: 'commit 1' }
        ],
        headCommit: commit8,
        bisectState: {
          started: true,
          bad: commit8,
          current: commit4
        }
      })

      const result = await bisectGood(tempDir)

      expect(result.success).toBe(true)
      expect(result.markedGood).toBe(commit4)
    })

    it('should mark specific commit as good', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: commit8, message: 'commit 8' },
          { sha: commit4, message: 'commit 4' },
          { sha: commit1, message: 'commit 1' }
        ],
        headCommit: commit8,
        bisectState: {
          started: true,
          bad: commit8
        }
      })

      const result = await bisectGood(tempDir, commit1)

      expect(result.success).toBe(true)
      expect(result.markedGood).toBe(commit1)
    })

    it('should move to next midpoint after marking good', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: commit8, message: 'commit 8' },
          { sha: commit7, message: 'commit 7' },
          { sha: commit6, message: 'commit 6' },
          { sha: commit5, message: 'commit 5' },
          { sha: commit4, message: 'commit 4' },
          { sha: commit1, message: 'commit 1' }
        ],
        headCommit: commit8,
        bisectState: {
          started: true,
          bad: commit8,
          good: [commit1],
          current: commit4,
          remaining: [commit7, commit6, commit5, commit4, commit3, commit2]
        }
      })

      const result = await bisectGood(tempDir)

      expect(result.nextCommit).toBeDefined()
    })

    it('should allow multiple good commits', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: commit8, message: 'commit 8' },
          { sha: commit4, message: 'commit 4' },
          { sha: commit2, message: 'commit 2' },
          { sha: commit1, message: 'commit 1' }
        ],
        headCommit: commit8,
        bisectState: {
          started: true,
          bad: commit8,
          good: [commit1]
        }
      })

      const result = await bisectGood(tempDir, commit2)

      expect(result.success).toBe(true)
    })

    it('should fail when not bisecting', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: commit8, message: 'commit 8' }
        ],
        headCommit: commit8
      })

      await expect(bisectGood(tempDir))
        .rejects.toThrow(/not.*bisect|no bisect/i)
    })

    it('should work via CLI', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: commit8, message: 'commit 8' },
          { sha: commit1, message: 'commit 1' }
        ],
        headCommit: commit8,
        bisectState: {
          started: true,
          bad: commit8
        }
      })

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('bisect', bisectCommand)

      const result = await cli.run(['bisect', 'good', commit1, '--cwd', tempDir])

      expect(result.exitCode).toBe(0)
    })

    it('should accept "old" as alias for good', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: commit8, message: 'commit 8' },
          { sha: commit1, message: 'commit 1' }
        ],
        headCommit: commit8,
        bisectState: {
          started: true,
          bad: commit8
        }
      })

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('bisect', bisectCommand)

      const result = await cli.run(['bisect', 'old', commit1, '--cwd', tempDir])

      expect(result.exitCode).toBe(0)
    })
  })

  // ==========================================================================
  // 4. bisect reset - End a bisect session
  // ==========================================================================
  describe('bisect reset - End a bisect session', () => {
    it('should end bisect session and return to original branch', async () => {
      await createMockGitRepo(tempDir, {
        currentBranch: 'main',
        commits: [
          { sha: commit8, message: 'commit 8' },
          { sha: commit4, message: 'commit 4' },
          { sha: commit1, message: 'commit 1' }
        ],
        headCommit: commit8,
        bisectState: {
          started: true,
          bad: commit8,
          good: [commit1],
          current: commit4
        }
      })

      const result = await bisectReset(tempDir)

      expect(result.success).toBe(true)
      expect(result.restoredBranch).toBe('main')
    })

    it('should clean up bisect state files', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: commit8, message: 'commit 8' },
          { sha: commit1, message: 'commit 1' }
        ],
        headCommit: commit8,
        bisectState: {
          started: true,
          bad: commit8,
          good: [commit1]
        }
      })

      await bisectReset(tempDir)

      // Check that bisect files are cleaned up
      const bisectStart = path.join(tempDir, '.git', 'BISECT_START')
      const exists = await fs.access(bisectStart).then(() => true).catch(() => false)
      expect(exists).toBe(false)
    })

    it('should reset to specific commit if provided', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: commit8, message: 'commit 8' },
          { sha: commit4, message: 'commit 4' },
          { sha: commit1, message: 'commit 1' }
        ],
        headCommit: commit8,
        bisectState: {
          started: true,
          bad: commit8,
          good: [commit1],
          current: commit4
        }
      })

      const result = await bisectReset(tempDir, commit1)

      expect(result.success).toBe(true)
      expect(result.restoredTo).toBe(commit1)
    })

    it('should succeed even when not bisecting (no-op)', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: commit8, message: 'commit 8' }
        ],
        headCommit: commit8
      })

      const result = await bisectReset(tempDir)

      expect(result.success).toBe(true)
    })

    it('should work via CLI', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: commit8, message: 'commit 8' },
          { sha: commit1, message: 'commit 1' }
        ],
        headCommit: commit8,
        bisectState: {
          started: true,
          bad: commit8,
          good: [commit1]
        }
      })

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('bisect', bisectCommand)

      const result = await cli.run(['bisect', 'reset', '--cwd', tempDir])

      expect(result.exitCode).toBe(0)
    })
  })

  // ==========================================================================
  // 5. bisect skip - Skip current commit
  // ==========================================================================
  describe('bisect skip - Skip current commit', () => {
    it('should skip current commit', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: commit8, message: 'commit 8' },
          { sha: commit5, message: 'commit 5' },
          { sha: commit4, message: 'commit 4' },
          { sha: commit1, message: 'commit 1' }
        ],
        headCommit: commit8,
        bisectState: {
          started: true,
          bad: commit8,
          good: [commit1],
          current: commit5
        }
      })

      const result = await bisectSkip(tempDir)

      expect(result.success).toBe(true)
      expect(result.skipped).toBe(commit5)
    })

    it('should skip specific commit', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: commit8, message: 'commit 8' },
          { sha: commit5, message: 'commit 5' },
          { sha: commit4, message: 'commit 4' },
          { sha: commit1, message: 'commit 1' }
        ],
        headCommit: commit8,
        bisectState: {
          started: true,
          bad: commit8,
          good: [commit1],
          current: commit5
        }
      })

      const result = await bisectSkip(tempDir, commit4)

      expect(result.success).toBe(true)
      expect(result.skipped).toBe(commit4)
    })

    it('should skip range of commits', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: commit8, message: 'commit 8' },
          { sha: commit7, message: 'commit 7' },
          { sha: commit6, message: 'commit 6' },
          { sha: commit5, message: 'commit 5' },
          { sha: commit1, message: 'commit 1' }
        ],
        headCommit: commit8,
        bisectState: {
          started: true,
          bad: commit8,
          good: [commit1],
          current: commit6
        }
      })

      // Skip commits 5-7
      const result = await bisectSkip(tempDir, `${commit5}..${commit7}`)

      expect(result.success).toBe(true)
      expect(result.skippedCount).toBeGreaterThan(1)
    })

    it('should move to next testable commit after skip', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: commit8, message: 'commit 8' },
          { sha: commit5, message: 'commit 5' },
          { sha: commit4, message: 'commit 4' },
          { sha: commit1, message: 'commit 1' }
        ],
        headCommit: commit8,
        bisectState: {
          started: true,
          bad: commit8,
          good: [commit1],
          current: commit5
        }
      })

      const result = await bisectSkip(tempDir)

      expect(result.nextCommit).toBeDefined()
      expect(result.nextCommit).not.toBe(commit5)
    })

    it('should fail when not bisecting', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: commit8, message: 'commit 8' }
        ],
        headCommit: commit8
      })

      await expect(bisectSkip(tempDir))
        .rejects.toThrow(/not.*bisect|no bisect/i)
    })

    it('should work via CLI', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: commit8, message: 'commit 8' },
          { sha: commit1, message: 'commit 1' }
        ],
        headCommit: commit8,
        bisectState: {
          started: true,
          bad: commit8,
          good: [commit1]
        }
      })

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('bisect', bisectCommand)

      const result = await cli.run(['bisect', 'skip', '--cwd', tempDir])

      expect(result.exitCode).toBe(0)
    })
  })

  // ==========================================================================
  // 6. bisect log - Show bisect log
  // ==========================================================================
  describe('bisect log - Show bisect log', () => {
    it('should show bisect log', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: commit8, message: 'commit 8' },
          { sha: commit4, message: 'commit 4' },
          { sha: commit1, message: 'commit 1' }
        ],
        headCommit: commit8,
        bisectState: {
          started: true,
          bad: commit8,
          good: [commit1],
          log: [
            { action: 'start', sha: commit8, message: 'started bisect' },
            { action: 'bad', sha: commit8, message: 'marked bad' },
            { action: 'good', sha: commit1, message: 'marked good' }
          ]
        }
      })

      const result = await bisectLog(tempDir)

      expect(result.entries).toHaveLength(3)
    })

    it('should include action and commit info in log', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: commit8, message: 'commit 8' },
          { sha: commit1, message: 'commit 1' }
        ],
        headCommit: commit8,
        bisectState: {
          started: true,
          bad: commit8,
          good: [commit1],
          log: [
            { action: 'bad', sha: commit8 }
          ]
        }
      })

      const result = await bisectLog(tempDir)

      expect(result.entries[0].action).toBe('bad')
      expect(result.entries[0].sha).toBe(commit8)
    })

    it('should return empty log when not bisecting', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: commit8, message: 'commit 8' }
        ],
        headCommit: commit8
      })

      const result = await bisectLog(tempDir)

      expect(result.entries).toHaveLength(0)
    })

    it('should work via CLI', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: commit8, message: 'commit 8' },
          { sha: commit1, message: 'commit 1' }
        ],
        headCommit: commit8,
        bisectState: {
          started: true,
          bad: commit8,
          good: [commit1],
          log: [
            { action: 'bad', sha: commit8 }
          ]
        }
      })

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('bisect', bisectCommand)

      const result = await cli.run(['bisect', 'log', '--cwd', tempDir])

      expect(result.exitCode).toBe(0)
    })
  })

  // ==========================================================================
  // 7. bisect run - Automated bisect with script
  // ==========================================================================
  describe('bisect run - Automated bisect with script', () => {
    it('should run automated bisect with test script', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: commit8, message: 'bad commit' },
          { sha: commit7, message: 'commit 7' },
          { sha: commit6, message: 'commit 6' },
          { sha: commit5, message: 'commit 5' },
          { sha: commit4, message: 'first bad' },
          { sha: commit3, message: 'commit 3' },
          { sha: commit2, message: 'commit 2' },
          { sha: commit1, message: 'good commit' }
        ],
        headCommit: commit8,
        bisectState: {
          started: true,
          bad: commit8,
          good: [commit1]
        }
      })

      // Test script returns 0 for good, 1 for bad
      const result = await bisectRun(tempDir, 'test -f good_marker')

      expect(result.success).toBe(true)
      expect(result.found).toBe(true)
      expect(result.culprit).toBeDefined()
    })

    it('should handle exit code 125 as skip', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: commit8, message: 'commit 8' },
          { sha: commit4, message: 'untestable' },
          { sha: commit1, message: 'commit 1' }
        ],
        headCommit: commit8,
        bisectState: {
          started: true,
          bad: commit8,
          good: [commit1]
        }
      })

      // Script exits with 125 to skip
      const result = await bisectRun(tempDir, 'exit 125')

      expect(result.skippedCommits).toBeDefined()
    })

    it('should handle exit codes 1-127 (except 125) as bad', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: commit8, message: 'commit 8' },
          { sha: commit1, message: 'commit 1' }
        ],
        headCommit: commit8,
        bisectState: {
          started: true,
          bad: commit8,
          good: [commit1]
        }
      })

      const result = await bisectRun(tempDir, 'exit 1')

      expect(result.found).toBeDefined()
    })

    it('should handle exit code 0 as good', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: commit8, message: 'commit 8' },
          { sha: commit1, message: 'commit 1' }
        ],
        headCommit: commit8,
        bisectState: {
          started: true,
          bad: commit8,
          good: [commit1]
        }
      })

      const result = await bisectRun(tempDir, 'exit 0')

      expect(result.success).toBe(true)
    })

    it('should abort on exit codes 128 and higher', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: commit8, message: 'commit 8' },
          { sha: commit1, message: 'commit 1' }
        ],
        headCommit: commit8,
        bisectState: {
          started: true,
          bad: commit8,
          good: [commit1]
        }
      })

      await expect(bisectRun(tempDir, 'exit 128'))
        .rejects.toThrow(/abort|fatal|error/i)
    })

    it('should fail when not bisecting', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: commit8, message: 'commit 8' }
        ],
        headCommit: commit8
      })

      await expect(bisectRun(tempDir, 'true'))
        .rejects.toThrow(/not.*bisect|no bisect/i)
    })

    it('should work via CLI', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: commit8, message: 'commit 8' },
          { sha: commit1, message: 'commit 1' }
        ],
        headCommit: commit8,
        bisectState: {
          started: true,
          bad: commit8,
          good: [commit1]
        }
      })

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('bisect', bisectCommand)

      const result = await cli.run(['bisect', 'run', 'true', '--cwd', tempDir])

      expect(result.exitCode).toBe(0)
    })

    it('should report steps taken during automated bisect', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: commit8, message: 'commit 8' },
          { sha: commit4, message: 'commit 4' },
          { sha: commit1, message: 'commit 1' }
        ],
        headCommit: commit8,
        bisectState: {
          started: true,
          bad: commit8,
          good: [commit1]
        }
      })

      const result = await bisectRun(tempDir, 'true')

      expect(result.stepsTaken).toBeGreaterThan(0)
    })
  })

  // ==========================================================================
  // 8. bisect visualize - Show remaining suspects
  // ==========================================================================
  describe('bisect visualize - Show remaining suspects', () => {
    it('should show remaining commits to test', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: commit8, message: 'commit 8' },
          { sha: commit6, message: 'commit 6' },
          { sha: commit4, message: 'commit 4' },
          { sha: commit1, message: 'commit 1' }
        ],
        headCommit: commit8,
        bisectState: {
          started: true,
          bad: commit8,
          good: [commit1],
          remaining: [commit6, commit4]
        }
      })

      const result = await bisectVisualize(tempDir)

      expect(result.remaining).toHaveLength(2)
    })

    it('should include commit info in visualization', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: commit8, message: 'commit 8' },
          { sha: commit4, message: 'suspect commit' },
          { sha: commit1, message: 'commit 1' }
        ],
        headCommit: commit8,
        bisectState: {
          started: true,
          bad: commit8,
          good: [commit1],
          remaining: [commit4]
        }
      })

      const result = await bisectVisualize(tempDir)

      expect(result.remaining[0].message).toContain('suspect')
    })

    it('should fail when not bisecting', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: commit8, message: 'commit 8' }
        ],
        headCommit: commit8
      })

      await expect(bisectVisualize(tempDir))
        .rejects.toThrow(/not.*bisect|no bisect/i)
    })

    it('should work via CLI', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: commit8, message: 'commit 8' },
          { sha: commit1, message: 'commit 1' }
        ],
        headCommit: commit8,
        bisectState: {
          started: true,
          bad: commit8,
          good: [commit1],
          remaining: [commit4]
        }
      })

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('bisect', bisectCommand)

      const result = await cli.run(['bisect', 'visualize', '--cwd', tempDir])

      expect(result.exitCode).toBe(0)
    })

    it('should accept "view" as alias', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: commit8, message: 'commit 8' },
          { sha: commit1, message: 'commit 1' }
        ],
        headCommit: commit8,
        bisectState: {
          started: true,
          bad: commit8,
          good: [commit1],
          remaining: [commit4]
        }
      })

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('bisect', bisectCommand)

      const result = await cli.run(['bisect', 'view', '--cwd', tempDir])

      expect(result.exitCode).toBe(0)
    })
  })

  // ==========================================================================
  // 9. getBisectStatus - Get current bisect status
  // ==========================================================================
  describe('getBisectStatus - Get current bisect status', () => {
    it('should return bisect status when bisecting', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: commit8, message: 'commit 8' },
          { sha: commit4, message: 'commit 4' },
          { sha: commit1, message: 'commit 1' }
        ],
        headCommit: commit8,
        bisectState: {
          started: true,
          bad: commit8,
          good: [commit1],
          current: commit4
        }
      })

      const status = await getBisectStatus(tempDir)

      expect(status.inProgress).toBe(true)
      expect(status.bad).toBe(commit8)
      expect(status.good).toContain(commit1)
      expect(status.current).toBe(commit4)
    })

    it('should report not bisecting when no session', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: commit8, message: 'commit 8' }
        ],
        headCommit: commit8
      })

      const status = await getBisectStatus(tempDir)

      expect(status.inProgress).toBe(false)
    })

    it('should report remaining steps estimate', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: commit8, message: 'commit 8' },
          { sha: commit7, message: 'commit 7' },
          { sha: commit6, message: 'commit 6' },
          { sha: commit5, message: 'commit 5' },
          { sha: commit1, message: 'commit 1' }
        ],
        headCommit: commit8,
        bisectState: {
          started: true,
          bad: commit8,
          good: [commit1],
          remaining: [commit7, commit6, commit5]
        }
      })

      const status = await getBisectStatus(tempDir)

      expect(status.stepsRemaining).toBeGreaterThan(0)
    })

    it('should report skipped commits', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: commit8, message: 'commit 8' },
          { sha: commit4, message: 'commit 4' },
          { sha: commit1, message: 'commit 1' }
        ],
        headCommit: commit8,
        bisectState: {
          started: true,
          bad: commit8,
          good: [commit1],
          skipped: [commit4]
        }
      })

      const status = await getBisectStatus(tempDir)

      expect(status.skipped).toContain(commit4)
    })
  })

  // ==========================================================================
  // 10. Error handling - Invalid refs
  // ==========================================================================
  describe('Error handling - Invalid refs', () => {
    it('should error when bad ref does not exist', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: commit8, message: 'commit 8' },
          { sha: commit1, message: 'commit 1' }
        ],
        headCommit: commit8
      })

      await expect(bisectStart(tempDir, {
        bad: 'nonexistent'.padEnd(40, '0'),
        good: [commit1]
      })).rejects.toThrow(/not found|invalid|unknown/i)
    })

    it('should error when good ref does not exist', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: commit8, message: 'commit 8' }
        ],
        headCommit: commit8
      })

      await expect(bisectStart(tempDir, {
        bad: commit8,
        good: ['nonexistent'.padEnd(40, '0')]
      })).rejects.toThrow(/not found|invalid|unknown/i)
    })

    it('should error when good is not ancestor of bad', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: commit8, message: 'commit 8' },
          { sha: commit4, message: 'commit 4', parents: [] }, // not connected
          { sha: commit1, message: 'commit 1' }
        ],
        headCommit: commit8
      })

      await expect(bisectStart(tempDir, {
        bad: commit8,
        good: [commit4]
      })).rejects.toThrow(/ancestor|unreachable|not.*related/i)
    })

    it('should return non-zero exit code for invalid ref via CLI', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: commit8, message: 'commit 8' }
        ],
        headCommit: commit8
      })

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('bisect', bisectCommand)

      const result = await cli.run(['bisect', 'start', 'nonexistent', '--cwd', tempDir])

      expect(result.exitCode).toBe(1)
    })
  })

  // ==========================================================================
  // 11. Error handling - Non-git directory
  // ==========================================================================
  describe('Error handling - Non-git directory', () => {
    it('should error when run in non-git directory', async () => {
      const nonGitDir = await createTempDir()

      try {
        await expect(bisectStart(nonGitDir))
          .rejects.toThrow(/not a git repository/i)
      } finally {
        await removeTempDir(nonGitDir)
      }
    })

    it('should return non-zero exit code for non-git directory via CLI', async () => {
      const nonGitDir = await createTempDir()

      try {
        const capture = createOutputCapture()
        const cli = createCLI({
          stdout: capture.stdout,
          stderr: capture.stderr
        })
        cli.registerCommand('bisect', bisectCommand)

        const result = await cli.run(['bisect', 'start', '--cwd', nonGitDir])

        expect(result.exitCode).toBe(1)
        expect(capture.output.stderr.join('\n')).toMatch(/not a git repository/i)
      } finally {
        await removeTempDir(nonGitDir)
      }
    })
  })

  // ==========================================================================
  // 12. Bisect with terms (custom good/bad terminology)
  // ==========================================================================
  describe('Bisect with custom terms', () => {
    it('should support custom term for bad (--term-bad)', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: commit8, message: 'commit 8' },
          { sha: commit1, message: 'commit 1' }
        ],
        headCommit: commit8
      })

      const result = await bisectStart(tempDir, {
        termBad: 'broken',
        termGood: 'fixed'
      })

      expect(result.success).toBe(true)
    })

    it('should support custom term for good (--term-good)', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: commit8, message: 'commit 8' },
          { sha: commit1, message: 'commit 1' }
        ],
        headCommit: commit8
      })

      const result = await bisectStart(tempDir, {
        termBad: 'slow',
        termGood: 'fast'
      })

      expect(result.success).toBe(true)
    })

    it('should work via CLI with --term-bad and --term-good', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: commit8, message: 'commit 8' },
          { sha: commit1, message: 'commit 1' }
        ],
        headCommit: commit8
      })

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('bisect', bisectCommand)

      const result = await cli.run([
        'bisect', 'start',
        '--term-bad', 'broken',
        '--term-good', 'working',
        '--cwd', tempDir
      ])

      expect(result.exitCode).toBe(0)
    })
  })

  // ==========================================================================
  // 13. Bisect replay
  // ==========================================================================
  describe('Bisect replay', () => {
    it('should replay bisect session from log file', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: commit8, message: 'commit 8' },
          { sha: commit4, message: 'commit 4' },
          { sha: commit1, message: 'commit 1' }
        ],
        headCommit: commit8
      })

      // Create a log file to replay
      const logContent = `# bad: [${commit8.substring(0, 7)}] commit 8
# good: [${commit1.substring(0, 7)}] commit 1`
      const logPath = path.join(tempDir, 'bisect.log')
      await fs.writeFile(logPath, logContent)

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('bisect', bisectCommand)

      const result = await cli.run(['bisect', 'replay', logPath, '--cwd', tempDir])

      expect(result.exitCode).toBe(0)
    })
  })

  // ==========================================================================
  // 14. CLI registration and help
  // ==========================================================================
  describe('CLI registration and help', () => {
    it('should register bisect command with CLI', () => {
      const cli = createCLI()

      expect(() => cli.registerCommand('bisect', bisectCommand)).not.toThrow()
    })

    it('should show help for bisect command', async () => {
      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('bisect', bisectCommand)

      await cli.run(['bisect', '--help'])

      const output = capture.output.stdout.join('\n')
      expect(output).toMatch(/bisect/i)
      expect(output).toMatch(/start|bad|good|reset/i)
    })

    it('should show help for unknown subcommand', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: commit8, message: 'commit 8' }
        ],
        headCommit: commit8
      })

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('bisect', bisectCommand)

      const result = await cli.run(['bisect', 'unknown-subcommand', '--cwd', tempDir])

      expect(result.exitCode).toBe(1)
    })
  })

  // ==========================================================================
  // 15. Bisect with pathspecs
  // ==========================================================================
  describe('Bisect with pathspecs', () => {
    it('should limit bisect to specific paths', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: commit8, message: 'commit 8' },
          { sha: commit1, message: 'commit 1' }
        ],
        headCommit: commit8
      })

      const result = await bisectStart(tempDir, {
        bad: commit8,
        good: [commit1],
        paths: ['src/']
      })

      expect(result.success).toBe(true)
    })

    it('should work via CLI with -- pathspec', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: commit8, message: 'commit 8' },
          { sha: commit1, message: 'commit 1' }
        ],
        headCommit: commit8
      })

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('bisect', bisectCommand)

      const result = await cli.run([
        'bisect', 'start', commit8, commit1,
        '--', 'src/',
        '--cwd', tempDir
      ])

      expect(result.exitCode).toBe(0)
    })
  })

  // ==========================================================================
  // 16. Binary search efficiency
  // ==========================================================================
  describe('Binary search efficiency', () => {
    it('should find culprit in logarithmic steps', async () => {
      // 8 commits should take at most 3 steps (log2(8) = 3)
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: commit8, message: 'commit 8' },
          { sha: commit7, message: 'commit 7' },
          { sha: commit6, message: 'commit 6' },
          { sha: commit5, message: 'culprit' },
          { sha: commit4, message: 'commit 4' },
          { sha: commit3, message: 'commit 3' },
          { sha: commit2, message: 'commit 2' },
          { sha: commit1, message: 'commit 1' }
        ],
        headCommit: commit8
      })

      const startResult = await bisectStart(tempDir, {
        bad: commit8,
        good: [commit1]
      })

      // For 7 commits between good and bad, should need ~3 steps
      expect(startResult.stepsRemaining).toBeLessThanOrEqual(3)
    })

    it('should estimate steps correctly', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: commit8, message: 'commit 8' },
          { sha: commit4, message: 'commit 4' },
          { sha: commit1, message: 'commit 1' }
        ],
        headCommit: commit8,
        bisectState: {
          started: true,
          bad: commit8,
          good: [commit1],
          remaining: [commit7, commit6, commit5, commit4, commit3, commit2]
        }
      })

      const status = await getBisectStatus(tempDir)

      // 6 commits remaining = log2(6) = ~2.5, so 2-3 steps
      expect(status.stepsRemaining).toBeGreaterThanOrEqual(2)
      expect(status.stepsRemaining).toBeLessThanOrEqual(4)
    })
  })

  // ==========================================================================
  // 17. Edge cases
  // ==========================================================================
  describe('Edge cases', () => {
    it('should handle single commit between good and bad', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: commit3, message: 'bad' },
          { sha: commit2, message: 'culprit' },
          { sha: commit1, message: 'good' }
        ],
        headCommit: commit3
      })

      const result = await bisectStart(tempDir, {
        bad: commit3,
        good: [commit1]
      })

      expect(result.remaining).toBeLessThanOrEqual(2)
    })

    it('should handle adjacent good and bad commits', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: commit2, message: 'bad (first bad)' },
          { sha: commit1, message: 'good' }
        ],
        headCommit: commit2
      })

      const result = await bisectStart(tempDir, {
        bad: commit2,
        good: [commit1]
      })

      expect(result.found).toBe(true)
      expect(result.culprit).toBe(commit2)
    })

    it('should handle when good and bad are the same', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: commit1, message: 'commit' }
        ],
        headCommit: commit1
      })

      await expect(bisectStart(tempDir, {
        bad: commit1,
        good: [commit1]
      })).rejects.toThrow(/same|equal|identical/i)
    })

    it('should handle all commits being skipped', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: commit4, message: 'commit 4' },
          { sha: commit3, message: 'commit 3' },
          { sha: commit2, message: 'commit 2' },
          { sha: commit1, message: 'commit 1' }
        ],
        headCommit: commit4,
        bisectState: {
          started: true,
          bad: commit4,
          good: [commit1],
          skipped: [commit3, commit2]
        }
      })

      const status = await getBisectStatus(tempDir)

      // When all middle commits are skipped, bisect should report it
      expect(status.cannotNarrowFurther || status.remaining === 0).toBe(true)
    })
  })
})

// ============================================================================
// Module Export Tests
// ============================================================================

describe('Bisect Module Exports', () => {
  it('should export bisectCommand function', async () => {
    const module = await import('../../../src/cli/commands/bisect')
    expect(typeof module.bisectCommand).toBe('function')
  })

  it('should export bisectStart function', async () => {
    const module = await import('../../../src/cli/commands/bisect')
    expect(typeof module.bisectStart).toBe('function')
  })

  it('should export bisectBad function', async () => {
    const module = await import('../../../src/cli/commands/bisect')
    expect(typeof module.bisectBad).toBe('function')
  })

  it('should export bisectGood function', async () => {
    const module = await import('../../../src/cli/commands/bisect')
    expect(typeof module.bisectGood).toBe('function')
  })

  it('should export bisectReset function', async () => {
    const module = await import('../../../src/cli/commands/bisect')
    expect(typeof module.bisectReset).toBe('function')
  })

  it('should export bisectLog function', async () => {
    const module = await import('../../../src/cli/commands/bisect')
    expect(typeof module.bisectLog).toBe('function')
  })

  it('should export bisectSkip function', async () => {
    const module = await import('../../../src/cli/commands/bisect')
    expect(typeof module.bisectSkip).toBe('function')
  })

  it('should export bisectRun function', async () => {
    const module = await import('../../../src/cli/commands/bisect')
    expect(typeof module.bisectRun).toBe('function')
  })

  it('should export bisectVisualize function', async () => {
    const module = await import('../../../src/cli/commands/bisect')
    expect(typeof module.bisectVisualize).toBe('function')
  })

  it('should export getBisectStatus function', async () => {
    const module = await import('../../../src/cli/commands/bisect')
    expect(typeof module.getBisectStatus).toBe('function')
  })

  it('should export BisectOptions type', async () => {
    // Type check - verifies export exists at compile time
    const opts: BisectOptions = {
      bad: 'abc',
      good: ['def']
    }
    expect(opts.bad).toBe('abc')
  })

  it('should export BisectResult type', async () => {
    const result: BisectResult = {
      success: true
    }
    expect(result.success).toBe(true)
  })

  it('should export BisectStatus type', async () => {
    const status: BisectStatus = {
      inProgress: false
    }
    expect(status.inProgress).toBe(false)
  })
})
