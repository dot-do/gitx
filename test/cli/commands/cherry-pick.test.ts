/**
 * gitx cherry-pick command tests
 *
 * RED phase tests for the cherry-pick command implementation.
 * These tests verify cherry-picking commits from one branch to another,
 * handling conflicts, aborting/continuing cherry-picks, and various options.
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import * as fs from 'fs/promises'
import * as path from 'path'
import * as os from 'os'
import {
  cherryPickCommand,
  cherryPick,
  cherryPickContinue,
  cherryPickAbort,
  getCherryPickStatus,
  type CherryPickOptions,
  type CherryPickResult,
  type CherryPickStatus
} from '../../../src/cli/commands/cherry-pick'
import { createCLI } from '../../../src/cli/index'

// ============================================================================
// Test Helpers
// ============================================================================

/**
 * Create a temporary directory for testing
 */
async function createTempDir(): Promise<string> {
  return await fs.mkdtemp(path.join(os.tmpdir(), 'gitx-cherry-pick-test-'))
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
  commits?: Array<{
    sha: string
    message: string
    tree: string
    parents: string[]
    author?: string
    date?: Date
  }>
  branches?: Record<string, string>  // branch name -> SHA
  stagedFiles?: Array<{
    path: string
    sha: string
    mode: number
  }>
  workingFiles?: Array<{
    path: string
    content: string
  }>
  headCommit?: string
  cherryPickInProgress?: {
    commitSha: string
    conflicts?: string[]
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

  // Write HEAD
  const branchName = options.branch ?? 'main'
  await fs.writeFile(path.join(gitDir, 'HEAD'), `ref: refs/heads/${branchName}\n`)

  // Write branch ref
  const headCommit = options.headCommit ?? options.commits?.[0]?.sha ?? 'a'.repeat(40)
  await fs.writeFile(
    path.join(gitDir, 'refs', 'heads', branchName),
    headCommit + '\n'
  )

  // Write additional branches
  if (options.branches) {
    for (const [branchName, sha] of Object.entries(options.branches)) {
      await fs.writeFile(
        path.join(gitDir, 'refs', 'heads', branchName),
        sha + '\n'
      )
    }
  }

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
  await fs.writeFile(path.join(gitDir, 'config'), config)

  // Write mock commits
  if (options.commits) {
    const commitsData: Record<string, any> = {}
    for (const commit of options.commits) {
      commitsData[commit.sha] = commit
    }
    await fs.writeFile(
      path.join(gitDir, 'mock-commits'),
      JSON.stringify(commitsData)
    )
  }

  // Write mock staged files
  if (options.stagedFiles && options.stagedFiles.length > 0) {
    const stagedData = options.stagedFiles.map(f =>
      `${f.sha} ${f.mode.toString(8)} ${f.path}`
    ).join('\n')
    await fs.writeFile(path.join(gitDir, 'mock-staged'), stagedData)
  }

  // Create working directory files
  if (options.workingFiles) {
    for (const file of options.workingFiles) {
      const filePath = path.join(basePath, file.path)
      await fs.mkdir(path.dirname(filePath), { recursive: true })
      await fs.writeFile(filePath, file.content)
    }
  }

  // Setup cherry-pick in progress state
  if (options.cherryPickInProgress) {
    await fs.writeFile(
      path.join(gitDir, 'CHERRY_PICK_HEAD'),
      options.cherryPickInProgress.commitSha + '\n'
    )
    if (options.cherryPickInProgress.conflicts) {
      // Write conflict markers to files
      for (const conflictPath of options.cherryPickInProgress.conflicts) {
        const filePath = path.join(basePath, conflictPath)
        await fs.mkdir(path.dirname(filePath), { recursive: true })
        await fs.writeFile(filePath, `<<<<<<< HEAD
our content
=======
their content
>>>>>>> ${options.cherryPickInProgress.commitSha.substring(0, 7)}`)
      }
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

// Sample SHAs for testing
const sampleSha = 'a'.repeat(40)
const sampleSha2 = 'b'.repeat(40)
const sampleSha3 = 'c'.repeat(40)

// ============================================================================
// Test Suite
// ============================================================================

describe('gitx cherry-pick command', () => {
  let tempDir: string

  beforeEach(async () => {
    tempDir = await createTempDir()
  })

  afterEach(async () => {
    await removeTempDir(tempDir)
  })

  // ==========================================================================
  // 1. Basic cherry-pick - Apply a single commit
  // ==========================================================================
  describe('Basic cherry-pick - Apply a single commit', () => {
    it('should cherry-pick a commit by SHA', async () => {
      const targetSha = 'target'.padEnd(40, '0')
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: sampleSha, message: 'Current HEAD', tree: 'tree1'.padEnd(40, '0'), parents: [] },
          { sha: targetSha, message: 'Commit to cherry-pick', tree: 'tree2'.padEnd(40, '0'), parents: [] }
        ],
        headCommit: sampleSha,
        config: {
          userName: 'Test User',
          userEmail: 'test@example.com'
        }
      })

      const result = await cherryPick(tempDir, targetSha)

      expect(result.success).toBe(true)
      expect(result.newCommitSha).toBeDefined()
      expect(result.newCommitSha?.length).toBe(40)
    })

    it('should cherry-pick a commit by short SHA', async () => {
      const targetSha = 'abc1234'.padEnd(40, '0')
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: sampleSha, message: 'Current HEAD', tree: 'tree1'.padEnd(40, '0'), parents: [] },
          { sha: targetSha, message: 'Commit to cherry-pick', tree: 'tree2'.padEnd(40, '0'), parents: [] }
        ],
        headCommit: sampleSha,
        config: {
          userName: 'Test User',
          userEmail: 'test@example.com'
        }
      })

      const result = await cherryPick(tempDir, 'abc1234')

      expect(result.success).toBe(true)
    })

    it('should preserve original commit message', async () => {
      const targetSha = 'target'.padEnd(40, '0')
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: sampleSha, message: 'Current HEAD', tree: 'tree1'.padEnd(40, '0'), parents: [] },
          { sha: targetSha, message: 'Original commit message', tree: 'tree2'.padEnd(40, '0'), parents: [] }
        ],
        headCommit: sampleSha,
        config: {
          userName: 'Test User',
          userEmail: 'test@example.com'
        }
      })

      const result = await cherryPick(tempDir, targetSha)

      expect(result.message).toBe('Original commit message')
    })

    it('should update HEAD to new commit', async () => {
      const targetSha = 'target'.padEnd(40, '0')
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: sampleSha, message: 'Current HEAD', tree: 'tree1'.padEnd(40, '0'), parents: [] },
          { sha: targetSha, message: 'Commit to cherry-pick', tree: 'tree2'.padEnd(40, '0'), parents: [] }
        ],
        headCommit: sampleSha,
        config: {
          userName: 'Test User',
          userEmail: 'test@example.com'
        }
      })

      const result = await cherryPick(tempDir, targetSha)

      // Verify HEAD was updated
      const branchRef = await fs.readFile(path.join(tempDir, '.git', 'refs', 'heads', 'main'), 'utf8')
      expect(branchRef.trim()).toBe(result.newCommitSha)
    })

    it('should cherry-pick via CLI', async () => {
      const targetSha = 'target'.padEnd(40, '0')
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: sampleSha, message: 'Current HEAD', tree: 'tree1'.padEnd(40, '0'), parents: [] },
          { sha: targetSha, message: 'Commit to cherry-pick', tree: 'tree2'.padEnd(40, '0'), parents: [] }
        ],
        headCommit: sampleSha,
        config: {
          userName: 'Test User',
          userEmail: 'test@example.com'
        }
      })

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('cherry-pick', cherryPickCommand)

      const result = await cli.run(['cherry-pick', targetSha, '--cwd', tempDir])

      expect(result.exitCode).toBe(0)
    })
  })

  // ==========================================================================
  // 2. Cherry-pick multiple commits
  // ==========================================================================
  describe('Cherry-pick multiple commits', () => {
    it('should cherry-pick multiple commits in order', async () => {
      const commit1 = 'commit1'.padEnd(40, '0')
      const commit2 = 'commit2'.padEnd(40, '0')
      const commit3 = 'commit3'.padEnd(40, '0')
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: sampleSha, message: 'Current HEAD', tree: 'tree0'.padEnd(40, '0'), parents: [] },
          { sha: commit1, message: 'First', tree: 'tree1'.padEnd(40, '0'), parents: [] },
          { sha: commit2, message: 'Second', tree: 'tree2'.padEnd(40, '0'), parents: [] },
          { sha: commit3, message: 'Third', tree: 'tree3'.padEnd(40, '0'), parents: [] }
        ],
        headCommit: sampleSha,
        config: {
          userName: 'Test User',
          userEmail: 'test@example.com'
        }
      })

      const result = await cherryPick(tempDir, [commit1, commit2, commit3])

      expect(result.success).toBe(true)
      expect(result.pickedCommits).toHaveLength(3)
    })

    it('should cherry-pick a range of commits (A..B)', async () => {
      const commit1 = 'commit1'.padEnd(40, '0')
      const commit2 = 'commit2'.padEnd(40, '0')
      const commit3 = 'commit3'.padEnd(40, '0')
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: sampleSha, message: 'Current HEAD', tree: 'tree0'.padEnd(40, '0'), parents: [] },
          { sha: commit1, message: 'First', tree: 'tree1'.padEnd(40, '0'), parents: [sampleSha] },
          { sha: commit2, message: 'Second', tree: 'tree2'.padEnd(40, '0'), parents: [commit1] },
          { sha: commit3, message: 'Third', tree: 'tree3'.padEnd(40, '0'), parents: [commit2] }
        ],
        headCommit: sampleSha,
        config: {
          userName: 'Test User',
          userEmail: 'test@example.com'
        }
      })

      const result = await cherryPick(tempDir, `${commit1}..${commit3}`)

      expect(result.success).toBe(true)
      expect(result.pickedCommits?.length).toBeGreaterThanOrEqual(2)
    })

    it('should cherry-pick multiple commits via CLI', async () => {
      const commit1 = 'commit1'.padEnd(40, '0')
      const commit2 = 'commit2'.padEnd(40, '0')
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: sampleSha, message: 'Current HEAD', tree: 'tree0'.padEnd(40, '0'), parents: [] },
          { sha: commit1, message: 'First', tree: 'tree1'.padEnd(40, '0'), parents: [] },
          { sha: commit2, message: 'Second', tree: 'tree2'.padEnd(40, '0'), parents: [] }
        ],
        headCommit: sampleSha,
        config: {
          userName: 'Test User',
          userEmail: 'test@example.com'
        }
      })

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('cherry-pick', cherryPickCommand)

      const result = await cli.run(['cherry-pick', commit1, commit2, '--cwd', tempDir])

      expect(result.exitCode).toBe(0)
    })
  })

  // ==========================================================================
  // 3. Cherry-pick with --no-commit (-n) flag
  // ==========================================================================
  describe('Cherry-pick with --no-commit (-n) flag', () => {
    it('should apply changes without committing with --no-commit', async () => {
      const targetSha = 'target'.padEnd(40, '0')
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: sampleSha, message: 'Current HEAD', tree: 'tree1'.padEnd(40, '0'), parents: [] },
          { sha: targetSha, message: 'Commit to cherry-pick', tree: 'tree2'.padEnd(40, '0'), parents: [] }
        ],
        headCommit: sampleSha,
        config: {
          userName: 'Test User',
          userEmail: 'test@example.com'
        }
      })

      const result = await cherryPick(tempDir, targetSha, { noCommit: true })

      expect(result.success).toBe(true)
      expect(result.newCommitSha).toBeUndefined()
      expect(result.staged).toBe(true)
    })

    it('should apply changes to staging area only with -n', async () => {
      const targetSha = 'target'.padEnd(40, '0')
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: sampleSha, message: 'Current HEAD', tree: 'tree1'.padEnd(40, '0'), parents: [] },
          { sha: targetSha, message: 'Commit to cherry-pick', tree: 'tree2'.padEnd(40, '0'), parents: [] }
        ],
        headCommit: sampleSha,
        config: {
          userName: 'Test User',
          userEmail: 'test@example.com'
        }
      })

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('cherry-pick', cherryPickCommand)

      const result = await cli.run(['cherry-pick', '-n', targetSha, '--cwd', tempDir])

      expect(result.exitCode).toBe(0)
      // HEAD should not have changed
      const branchRef = await fs.readFile(path.join(tempDir, '.git', 'refs', 'heads', 'main'), 'utf8')
      expect(branchRef.trim()).toBe(sampleSha)
    })

    it('should apply multiple commits without committing', async () => {
      const commit1 = 'commit1'.padEnd(40, '0')
      const commit2 = 'commit2'.padEnd(40, '0')
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: sampleSha, message: 'Current HEAD', tree: 'tree0'.padEnd(40, '0'), parents: [] },
          { sha: commit1, message: 'First', tree: 'tree1'.padEnd(40, '0'), parents: [] },
          { sha: commit2, message: 'Second', tree: 'tree2'.padEnd(40, '0'), parents: [] }
        ],
        headCommit: sampleSha,
        config: {
          userName: 'Test User',
          userEmail: 'test@example.com'
        }
      })

      const result = await cherryPick(tempDir, [commit1, commit2], { noCommit: true })

      expect(result.success).toBe(true)
      expect(result.staged).toBe(true)
    })
  })

  // ==========================================================================
  // 4. Cherry-pick with conflicts
  // ==========================================================================
  describe('Cherry-pick with conflicts', () => {
    it('should detect conflicts and stop', async () => {
      const targetSha = 'target'.padEnd(40, '0')
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: sampleSha, message: 'Current HEAD', tree: 'tree1'.padEnd(40, '0'), parents: [] },
          { sha: targetSha, message: 'Conflicting commit', tree: 'tree2'.padEnd(40, '0'), parents: [] }
        ],
        headCommit: sampleSha,
        workingFiles: [
          { path: 'conflict.txt', content: 'local content' }
        ],
        config: {
          userName: 'Test User',
          userEmail: 'test@example.com'
        }
      })
      // Mock conflict
      await fs.writeFile(path.join(tempDir, '.git', 'mock-conflicts'), 'conflict.txt\n')

      const result = await cherryPick(tempDir, targetSha)

      expect(result.success).toBe(false)
      expect(result.conflicts).toBeDefined()
      expect(result.conflicts?.length).toBeGreaterThan(0)
    })

    it('should create CHERRY_PICK_HEAD on conflict', async () => {
      const targetSha = 'target'.padEnd(40, '0')
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: sampleSha, message: 'Current HEAD', tree: 'tree1'.padEnd(40, '0'), parents: [] },
          { sha: targetSha, message: 'Conflicting commit', tree: 'tree2'.padEnd(40, '0'), parents: [] }
        ],
        headCommit: sampleSha,
        config: {
          userName: 'Test User',
          userEmail: 'test@example.com'
        }
      })
      await fs.writeFile(path.join(tempDir, '.git', 'mock-conflicts'), 'conflict.txt\n')

      await cherryPick(tempDir, targetSha)

      const cherryPickHead = await fs.readFile(path.join(tempDir, '.git', 'CHERRY_PICK_HEAD'), 'utf8')
      expect(cherryPickHead.trim()).toBe(targetSha)
    })

    it('should write conflict markers to files', async () => {
      const targetSha = 'target'.padEnd(40, '0')
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: sampleSha, message: 'Current HEAD', tree: 'tree1'.padEnd(40, '0'), parents: [] },
          { sha: targetSha, message: 'Conflicting commit', tree: 'tree2'.padEnd(40, '0'), parents: [] }
        ],
        headCommit: sampleSha,
        workingFiles: [
          { path: 'conflict.txt', content: 'local content' }
        ],
        config: {
          userName: 'Test User',
          userEmail: 'test@example.com'
        }
      })
      await fs.writeFile(path.join(tempDir, '.git', 'mock-conflicts'), 'conflict.txt\n')

      await cherryPick(tempDir, targetSha)

      const conflictContent = await fs.readFile(path.join(tempDir, 'conflict.txt'), 'utf8')
      expect(conflictContent).toContain('<<<<<<<')
      expect(conflictContent).toContain('=======')
      expect(conflictContent).toContain('>>>>>>>')
    })

    it('should return non-zero exit code via CLI on conflict', async () => {
      const targetSha = 'target'.padEnd(40, '0')
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: sampleSha, message: 'Current HEAD', tree: 'tree1'.padEnd(40, '0'), parents: [] },
          { sha: targetSha, message: 'Conflicting commit', tree: 'tree2'.padEnd(40, '0'), parents: [] }
        ],
        headCommit: sampleSha,
        config: {
          userName: 'Test User',
          userEmail: 'test@example.com'
        }
      })
      await fs.writeFile(path.join(tempDir, '.git', 'mock-conflicts'), 'conflict.txt\n')

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('cherry-pick', cherryPickCommand)

      const result = await cli.run(['cherry-pick', targetSha, '--cwd', tempDir])

      expect(result.exitCode).toBe(1)
      expect(capture.output.stderr.join('\n')).toMatch(/conflict/i)
    })
  })

  // ==========================================================================
  // 5. Cherry-pick --continue
  // ==========================================================================
  describe('Cherry-pick --continue', () => {
    it('should continue after resolving conflicts', async () => {
      const targetSha = 'target'.padEnd(40, '0')
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: sampleSha, message: 'Current HEAD', tree: 'tree1'.padEnd(40, '0'), parents: [] },
          { sha: targetSha, message: 'Cherry-picked commit', tree: 'tree2'.padEnd(40, '0'), parents: [] }
        ],
        headCommit: sampleSha,
        cherryPickInProgress: {
          commitSha: targetSha
        },
        workingFiles: [
          { path: 'resolved.txt', content: 'resolved content' }
        ],
        config: {
          userName: 'Test User',
          userEmail: 'test@example.com'
        }
      })

      const result = await cherryPickContinue(tempDir)

      expect(result.success).toBe(true)
      expect(result.newCommitSha).toBeDefined()
    })

    it('should fail if there are unresolved conflicts', async () => {
      const targetSha = 'target'.padEnd(40, '0')
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: sampleSha, message: 'Current HEAD', tree: 'tree1'.padEnd(40, '0'), parents: [] },
          { sha: targetSha, message: 'Cherry-picked commit', tree: 'tree2'.padEnd(40, '0'), parents: [] }
        ],
        headCommit: sampleSha,
        cherryPickInProgress: {
          commitSha: targetSha,
          conflicts: ['unresolved.txt']
        },
        config: {
          userName: 'Test User',
          userEmail: 'test@example.com'
        }
      })

      await expect(cherryPickContinue(tempDir))
        .rejects.toThrow(/unresolved|conflict/i)
    })

    it('should fail if no cherry-pick is in progress', async () => {
      await createMockGitRepo(tempDir, {
        config: {
          userName: 'Test User',
          userEmail: 'test@example.com'
        }
      })

      await expect(cherryPickContinue(tempDir))
        .rejects.toThrow(/no cherry-pick|not in progress/i)
    })

    it('should continue via CLI with --continue flag', async () => {
      const targetSha = 'target'.padEnd(40, '0')
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: sampleSha, message: 'Current HEAD', tree: 'tree1'.padEnd(40, '0'), parents: [] },
          { sha: targetSha, message: 'Cherry-picked commit', tree: 'tree2'.padEnd(40, '0'), parents: [] }
        ],
        headCommit: sampleSha,
        cherryPickInProgress: {
          commitSha: targetSha
        },
        config: {
          userName: 'Test User',
          userEmail: 'test@example.com'
        }
      })

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('cherry-pick', cherryPickCommand)

      const result = await cli.run(['cherry-pick', '--continue', '--cwd', tempDir])

      expect(result.exitCode).toBe(0)
    })

    it('should clean up CHERRY_PICK_HEAD after successful continue', async () => {
      const targetSha = 'target'.padEnd(40, '0')
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: sampleSha, message: 'Current HEAD', tree: 'tree1'.padEnd(40, '0'), parents: [] },
          { sha: targetSha, message: 'Cherry-picked commit', tree: 'tree2'.padEnd(40, '0'), parents: [] }
        ],
        headCommit: sampleSha,
        cherryPickInProgress: {
          commitSha: targetSha
        },
        config: {
          userName: 'Test User',
          userEmail: 'test@example.com'
        }
      })

      await cherryPickContinue(tempDir)

      await expect(fs.access(path.join(tempDir, '.git', 'CHERRY_PICK_HEAD')))
        .rejects.toThrow()
    })
  })

  // ==========================================================================
  // 6. Cherry-pick --abort
  // ==========================================================================
  describe('Cherry-pick --abort', () => {
    it('should abort an in-progress cherry-pick', async () => {
      const targetSha = 'target'.padEnd(40, '0')
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: sampleSha, message: 'Current HEAD', tree: 'tree1'.padEnd(40, '0'), parents: [] },
          { sha: targetSha, message: 'Cherry-picked commit', tree: 'tree2'.padEnd(40, '0'), parents: [] }
        ],
        headCommit: sampleSha,
        cherryPickInProgress: {
          commitSha: targetSha,
          conflicts: ['conflict.txt']
        },
        config: {
          userName: 'Test User',
          userEmail: 'test@example.com'
        }
      })

      const result = await cherryPickAbort(tempDir)

      expect(result.success).toBe(true)
    })

    it('should restore working tree to pre-cherry-pick state', async () => {
      const targetSha = 'target'.padEnd(40, '0')
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: sampleSha, message: 'Current HEAD', tree: 'tree1'.padEnd(40, '0'), parents: [] },
          { sha: targetSha, message: 'Cherry-picked commit', tree: 'tree2'.padEnd(40, '0'), parents: [] }
        ],
        headCommit: sampleSha,
        cherryPickInProgress: {
          commitSha: targetSha,
          conflicts: ['conflict.txt']
        },
        config: {
          userName: 'Test User',
          userEmail: 'test@example.com'
        }
      })
      // Write ORIG_HEAD for restoration
      await fs.writeFile(path.join(tempDir, '.git', 'ORIG_HEAD'), sampleSha + '\n')

      await cherryPickAbort(tempDir)

      // Verify HEAD is back to original
      const branchRef = await fs.readFile(path.join(tempDir, '.git', 'refs', 'heads', 'main'), 'utf8')
      expect(branchRef.trim()).toBe(sampleSha)
    })

    it('should remove CHERRY_PICK_HEAD after abort', async () => {
      const targetSha = 'target'.padEnd(40, '0')
      await createMockGitRepo(tempDir, {
        headCommit: sampleSha,
        cherryPickInProgress: {
          commitSha: targetSha
        },
        config: {
          userName: 'Test User',
          userEmail: 'test@example.com'
        }
      })

      await cherryPickAbort(tempDir)

      await expect(fs.access(path.join(tempDir, '.git', 'CHERRY_PICK_HEAD')))
        .rejects.toThrow()
    })

    it('should fail if no cherry-pick is in progress', async () => {
      await createMockGitRepo(tempDir, {
        config: {
          userName: 'Test User',
          userEmail: 'test@example.com'
        }
      })

      await expect(cherryPickAbort(tempDir))
        .rejects.toThrow(/no cherry-pick|not in progress/i)
    })

    it('should abort via CLI with --abort flag', async () => {
      const targetSha = 'target'.padEnd(40, '0')
      await createMockGitRepo(tempDir, {
        headCommit: sampleSha,
        cherryPickInProgress: {
          commitSha: targetSha
        },
        config: {
          userName: 'Test User',
          userEmail: 'test@example.com'
        }
      })

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('cherry-pick', cherryPickCommand)

      const result = await cli.run(['cherry-pick', '--abort', '--cwd', tempDir])

      expect(result.exitCode).toBe(0)
    })
  })

  // ==========================================================================
  // 7. Cherry-pick --skip
  // ==========================================================================
  describe('Cherry-pick --skip', () => {
    it('should skip the current commit in a multi-commit cherry-pick', async () => {
      const commit1 = 'commit1'.padEnd(40, '0')
      const commit2 = 'commit2'.padEnd(40, '0')
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: sampleSha, message: 'Current HEAD', tree: 'tree0'.padEnd(40, '0'), parents: [] },
          { sha: commit1, message: 'First (conflicting)', tree: 'tree1'.padEnd(40, '0'), parents: [] },
          { sha: commit2, message: 'Second', tree: 'tree2'.padEnd(40, '0'), parents: [] }
        ],
        headCommit: sampleSha,
        cherryPickInProgress: {
          commitSha: commit1,
          conflicts: ['conflict.txt']
        },
        config: {
          userName: 'Test User',
          userEmail: 'test@example.com'
        }
      })
      // Store remaining commits to process
      await fs.writeFile(
        path.join(tempDir, '.git', 'sequencer', 'todo'),
        `pick ${commit2} Second\n`
      ).catch(() => {})

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('cherry-pick', cherryPickCommand)

      const result = await cli.run(['cherry-pick', '--skip', '--cwd', tempDir])

      expect(result.exitCode).toBe(0)
    })
  })

  // ==========================================================================
  // 8. Cherry-pick status
  // ==========================================================================
  describe('Cherry-pick status', () => {
    it('should return status when cherry-pick is in progress', async () => {
      const targetSha = 'target'.padEnd(40, '0')
      await createMockGitRepo(tempDir, {
        cherryPickInProgress: {
          commitSha: targetSha
        }
      })

      const status = await getCherryPickStatus(tempDir)

      expect(status.inProgress).toBe(true)
      expect(status.cherryPickHead).toBe(targetSha)
    })

    it('should return status when no cherry-pick is in progress', async () => {
      await createMockGitRepo(tempDir)

      const status = await getCherryPickStatus(tempDir)

      expect(status.inProgress).toBe(false)
    })

    it('should list unresolved conflicts in status', async () => {
      const targetSha = 'target'.padEnd(40, '0')
      await createMockGitRepo(tempDir, {
        cherryPickInProgress: {
          commitSha: targetSha,
          conflicts: ['file1.txt', 'file2.txt']
        }
      })

      const status = await getCherryPickStatus(tempDir)

      expect(status.unresolvedConflicts).toHaveLength(2)
      expect(status.unresolvedConflicts).toContain('file1.txt')
      expect(status.unresolvedConflicts).toContain('file2.txt')
    })
  })

  // ==========================================================================
  // 9. Cherry-pick with -x flag (record original commit)
  // ==========================================================================
  describe('Cherry-pick with -x flag', () => {
    it('should append cherry-picked from line to commit message with -x', async () => {
      const targetSha = 'target'.padEnd(40, '0')
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: sampleSha, message: 'Current HEAD', tree: 'tree1'.padEnd(40, '0'), parents: [] },
          { sha: targetSha, message: 'Original message', tree: 'tree2'.padEnd(40, '0'), parents: [] }
        ],
        headCommit: sampleSha,
        config: {
          userName: 'Test User',
          userEmail: 'test@example.com'
        }
      })

      const result = await cherryPick(tempDir, targetSha, { recordOrigin: true })

      expect(result.message).toContain('cherry picked from commit')
      expect(result.message).toContain(targetSha)
    })

    it('should record origin via CLI with -x flag', async () => {
      const targetSha = 'target'.padEnd(40, '0')
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: sampleSha, message: 'Current HEAD', tree: 'tree1'.padEnd(40, '0'), parents: [] },
          { sha: targetSha, message: 'Original message', tree: 'tree2'.padEnd(40, '0'), parents: [] }
        ],
        headCommit: sampleSha,
        config: {
          userName: 'Test User',
          userEmail: 'test@example.com'
        }
      })

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('cherry-pick', cherryPickCommand)

      const result = await cli.run(['cherry-pick', '-x', targetSha, '--cwd', tempDir])

      expect(result.exitCode).toBe(0)
    })
  })

  // ==========================================================================
  // 10. Cherry-pick with -e/--edit flag
  // ==========================================================================
  describe('Cherry-pick with -e/--edit flag', () => {
    it('should allow editing commit message with --edit', async () => {
      const targetSha = 'target'.padEnd(40, '0')
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: sampleSha, message: 'Current HEAD', tree: 'tree1'.padEnd(40, '0'), parents: [] },
          { sha: targetSha, message: 'Original message', tree: 'tree2'.padEnd(40, '0'), parents: [] }
        ],
        headCommit: sampleSha,
        config: {
          userName: 'Test User',
          userEmail: 'test@example.com'
        }
      })

      // In non-interactive mode, --edit should be supported (may need mock editor)
      const result = await cherryPick(tempDir, targetSha, { edit: true, message: 'Edited message' })

      expect(result.success).toBe(true)
      expect(result.message).toBe('Edited message')
    })
  })

  // ==========================================================================
  // 11. Cherry-pick with -m/--mainline flag (for merge commits)
  // ==========================================================================
  describe('Cherry-pick with -m/--mainline flag', () => {
    it('should cherry-pick a merge commit with --mainline 1', async () => {
      const mergeSha = 'merge'.padEnd(40, '0')
      const parent1 = 'parent1'.padEnd(40, '0')
      const parent2 = 'parent2'.padEnd(40, '0')
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: sampleSha, message: 'Current HEAD', tree: 'tree0'.padEnd(40, '0'), parents: [] },
          { sha: parent1, message: 'Parent 1', tree: 'tree1'.padEnd(40, '0'), parents: [] },
          { sha: parent2, message: 'Parent 2', tree: 'tree2'.padEnd(40, '0'), parents: [] },
          { sha: mergeSha, message: 'Merge commit', tree: 'tree3'.padEnd(40, '0'), parents: [parent1, parent2] }
        ],
        headCommit: sampleSha,
        config: {
          userName: 'Test User',
          userEmail: 'test@example.com'
        }
      })

      const result = await cherryPick(tempDir, mergeSha, { mainline: 1 })

      expect(result.success).toBe(true)
    })

    it('should error when cherry-picking merge commit without --mainline', async () => {
      const mergeSha = 'merge'.padEnd(40, '0')
      const parent1 = 'parent1'.padEnd(40, '0')
      const parent2 = 'parent2'.padEnd(40, '0')
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: sampleSha, message: 'Current HEAD', tree: 'tree0'.padEnd(40, '0'), parents: [] },
          { sha: mergeSha, message: 'Merge commit', tree: 'tree3'.padEnd(40, '0'), parents: [parent1, parent2] }
        ],
        headCommit: sampleSha,
        config: {
          userName: 'Test User',
          userEmail: 'test@example.com'
        }
      })

      await expect(cherryPick(tempDir, mergeSha))
        .rejects.toThrow(/mainline|merge commit/i)
    })
  })

  // ==========================================================================
  // 12. Cherry-pick with --allow-empty flag
  // ==========================================================================
  describe('Cherry-pick with --allow-empty flag', () => {
    it('should allow empty commits with --allow-empty', async () => {
      const emptyCommit = 'empty'.padEnd(40, '0')
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: sampleSha, message: 'Current HEAD', tree: 'tree1'.padEnd(40, '0'), parents: [] },
          { sha: emptyCommit, message: 'Empty commit', tree: 'tree1'.padEnd(40, '0'), parents: [] }
        ],
        headCommit: sampleSha,
        config: {
          userName: 'Test User',
          userEmail: 'test@example.com'
        }
      })

      const result = await cherryPick(tempDir, emptyCommit, { allowEmpty: true })

      expect(result.success).toBe(true)
    })

    it('should fail on empty result without --allow-empty', async () => {
      const emptyCommit = 'empty'.padEnd(40, '0')
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: sampleSha, message: 'Current HEAD', tree: 'tree1'.padEnd(40, '0'), parents: [] },
          { sha: emptyCommit, message: 'Empty commit', tree: 'tree1'.padEnd(40, '0'), parents: [] }
        ],
        headCommit: sampleSha,
        config: {
          userName: 'Test User',
          userEmail: 'test@example.com'
        }
      })
      // Mark this as resulting in empty
      await fs.writeFile(path.join(tempDir, '.git', 'mock-empty-cherry-pick'), 'true')

      await expect(cherryPick(tempDir, emptyCommit))
        .rejects.toThrow(/empty|no changes/i)
    })
  })

  // ==========================================================================
  // 13. Cherry-pick with --ff flag (fast-forward if possible)
  // ==========================================================================
  describe('Cherry-pick with --ff flag', () => {
    it('should fast-forward when possible with --ff', async () => {
      const targetSha = 'target'.padEnd(40, '0')
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: sampleSha, message: 'Current HEAD', tree: 'tree1'.padEnd(40, '0'), parents: [] },
          { sha: targetSha, message: 'Child commit', tree: 'tree2'.padEnd(40, '0'), parents: [sampleSha] }
        ],
        headCommit: sampleSha,
        config: {
          userName: 'Test User',
          userEmail: 'test@example.com'
        }
      })

      const result = await cherryPick(tempDir, targetSha, { ff: true })

      expect(result.success).toBe(true)
      expect(result.fastForward).toBe(true)
    })
  })

  // ==========================================================================
  // 14. Error handling
  // ==========================================================================
  describe('Error handling', () => {
    it('should error when cherry-picking non-existent commit', async () => {
      await createMockGitRepo(tempDir, {
        config: {
          userName: 'Test User',
          userEmail: 'test@example.com'
        }
      })

      await expect(cherryPick(tempDir, 'nonexistent'.padEnd(40, '0')))
        .rejects.toThrow(/not found|does not exist|invalid/i)
    })

    it('should error in non-git directory', async () => {
      const nonGitDir = await createTempDir()

      try {
        await expect(cherryPick(nonGitDir, sampleSha))
          .rejects.toThrow(/not a git repository/i)
      } finally {
        await removeTempDir(nonGitDir)
      }
    })

    it('should error when there are uncommitted changes', async () => {
      const targetSha = 'target'.padEnd(40, '0')
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: sampleSha, message: 'Current HEAD', tree: 'tree1'.padEnd(40, '0'), parents: [] },
          { sha: targetSha, message: 'Commit to cherry-pick', tree: 'tree2'.padEnd(40, '0'), parents: [] }
        ],
        headCommit: sampleSha,
        workingFiles: [
          { path: 'dirty.txt', content: 'uncommitted changes' }
        ],
        config: {
          userName: 'Test User',
          userEmail: 'test@example.com'
        }
      })
      await fs.writeFile(path.join(tempDir, '.git', 'mock-uncommitted'), 'true')

      await expect(cherryPick(tempDir, targetSha))
        .rejects.toThrow(/uncommitted|dirty|changes/i)
    })

    it('should return non-zero exit code via CLI for errors', async () => {
      await createMockGitRepo(tempDir, {
        config: {
          userName: 'Test User',
          userEmail: 'test@example.com'
        }
      })

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('cherry-pick', cherryPickCommand)

      const result = await cli.run(['cherry-pick', 'nonexistent', '--cwd', tempDir])

      expect(result.exitCode).toBe(1)
    })

    it('should error when no commit is specified', async () => {
      await createMockGitRepo(tempDir, {
        config: {
          userName: 'Test User',
          userEmail: 'test@example.com'
        }
      })

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('cherry-pick', cherryPickCommand)

      const result = await cli.run(['cherry-pick', '--cwd', tempDir])

      expect(result.exitCode).toBe(1)
      expect(capture.output.stderr.join('\n')).toMatch(/commit|required|specify/i)
    })
  })

  // ==========================================================================
  // 15. Help and Usage
  // ==========================================================================
  describe('Help and Usage', () => {
    it('should show cherry-pick help with --help', async () => {
      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('cherry-pick', cherryPickCommand)

      const result = await cli.run(['cherry-pick', '--help'])

      expect(result.exitCode).toBe(0)
      expect(capture.output.stdout.join('\n').toLowerCase()).toContain('cherry-pick')
    })
  })
})

// ============================================================================
// Module Export Tests
// ============================================================================

describe('Cherry-pick Module Exports', () => {
  it('should export cherryPickCommand function', async () => {
    const module = await import('../../../src/cli/commands/cherry-pick')
    expect(typeof module.cherryPickCommand).toBe('function')
  })

  it('should export cherryPick function', async () => {
    const module = await import('../../../src/cli/commands/cherry-pick')
    expect(typeof module.cherryPick).toBe('function')
  })

  it('should export cherryPickContinue function', async () => {
    const module = await import('../../../src/cli/commands/cherry-pick')
    expect(typeof module.cherryPickContinue).toBe('function')
  })

  it('should export cherryPickAbort function', async () => {
    const module = await import('../../../src/cli/commands/cherry-pick')
    expect(typeof module.cherryPickAbort).toBe('function')
  })

  it('should export getCherryPickStatus function', async () => {
    const module = await import('../../../src/cli/commands/cherry-pick')
    expect(typeof module.getCherryPickStatus).toBe('function')
  })
})
