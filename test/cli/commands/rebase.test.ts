/**
 * gitx rebase command tests
 *
 * RED phase tests for the rebase command implementation.
 * These tests verify rebasing commits onto different bases,
 * interactive rebase, conflict handling, and rebase options.
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import * as fs from 'fs/promises'
import * as path from 'path'
import * as os from 'os'
import {
  rebaseCommand,
  rebaseBranch,
  rebaseOnto,
  canRebase,
  getRebaseStatus,
  abortRebase,
  continueRebase,
  skipRebase,
  type RebaseOptions,
  type RebaseResult,
  type RebaseStatus
} from '../../../src/cli/commands/rebase'
import { createCLI, type CommandContext } from '../../../src/cli/index'

// ============================================================================
// Test Helpers
// ============================================================================

/**
 * Create a temporary directory for testing
 */
async function createTempDir(): Promise<string> {
  return await fs.mkdtemp(path.join(os.tmpdir(), 'gitx-rebase-test-'))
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
 * Create a mock git repository for testing rebase scenarios
 */
async function createMockGitRepo(basePath: string, options: {
  currentBranch?: string
  branches?: Array<{
    name: string
    sha: string
    commits?: Array<{
      sha: string
      message: string
      parents?: string[]
    }>
  }>
  detached?: boolean
  currentSha?: string
  rebaseState?: {
    onto: string
    head: string
    originalHead: string
    currentCommit?: string
    remainingCommits?: string[]
    conflicts?: Array<{ path: string; content: string }>
  }
  uncommittedChanges?: Array<{ path: string; content: string }>
  stagedFiles?: Array<{ path: string; sha: string }>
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
  await fs.mkdir(path.join(gitDir, 'refs', 'remotes', 'origin'), { recursive: true })

  const branches = options.branches ?? [
    { name: 'main', sha: 'a'.repeat(40), commits: [{ sha: 'a'.repeat(40), message: 'initial' }] }
  ]
  const currentBranch = options.currentBranch ?? branches[0]?.name ?? 'main'

  // Write HEAD
  if (options.detached && options.currentSha) {
    await fs.writeFile(path.join(gitDir, 'HEAD'), options.currentSha + '\n')
  } else {
    await fs.writeFile(path.join(gitDir, 'HEAD'), `ref: refs/heads/${currentBranch}\n`)
  }

  // Write branch refs
  for (const branch of branches) {
    const branchRefPath = path.join(gitDir, 'refs', 'heads', branch.name)
    await fs.mkdir(path.dirname(branchRefPath), { recursive: true })
    await fs.writeFile(branchRefPath, branch.sha + '\n')
  }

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

  // Write rebase state if provided (for testing in-progress rebase)
  if (options.rebaseState) {
    const rebaseDir = path.join(gitDir, 'rebase-merge')
    await fs.mkdir(rebaseDir, { recursive: true })
    await fs.writeFile(path.join(rebaseDir, 'onto'), options.rebaseState.onto + '\n')
    await fs.writeFile(path.join(rebaseDir, 'head-name'), `refs/heads/${currentBranch}\n`)
    await fs.writeFile(path.join(rebaseDir, 'orig-head'), options.rebaseState.originalHead + '\n')

    if (options.rebaseState.currentCommit) {
      await fs.writeFile(path.join(rebaseDir, 'stopped-sha'), options.rebaseState.currentCommit + '\n')
    }

    if (options.rebaseState.remainingCommits) {
      await fs.writeFile(
        path.join(rebaseDir, 'git-rebase-todo'),
        options.rebaseState.remainingCommits.map(sha => `pick ${sha}`).join('\n') + '\n'
      )
    }

    // Write conflicted files if provided
    if (options.rebaseState.conflicts) {
      for (const conflict of options.rebaseState.conflicts) {
        const conflictedContent = `<<<<<<< HEAD
ours
=======
theirs
>>>>>>> ${options.rebaseState.currentCommit?.substring(0, 7) ?? 'commit'}`
        await fs.writeFile(path.join(basePath, conflict.path), conflictedContent)
      }
    }
  }

  // Write uncommitted changes if provided
  if (options.uncommittedChanges) {
    for (const change of options.uncommittedChanges) {
      const filePath = path.join(basePath, change.path)
      await fs.mkdir(path.dirname(filePath), { recursive: true })
      await fs.writeFile(filePath, change.content)
    }
  }

  // Write staged files info (mock index)
  if (options.stagedFiles && options.stagedFiles.length > 0) {
    const stagedData = options.stagedFiles.map(f => f.sha + ' ' + f.path).join('\n')
    await fs.writeFile(path.join(gitDir, 'mock-staged'), stagedData)
  }

  // Write mock commit graph for testing rebase scenarios
  const commitGraph: Record<string, { message: string; parents: string[]; tree: string }> = {}
  for (const branch of branches) {
    if (branch.commits) {
      for (const commit of branch.commits) {
        commitGraph[commit.sha] = {
          message: commit.message,
          parents: commit.parents ?? [],
          tree: commit.sha.replace(/./g, 't').substring(0, 40)
        }
      }
    } else {
      commitGraph[branch.sha] = {
        message: `Commit on ${branch.name}`,
        parents: [],
        tree: branch.sha.replace(/./g, 't').substring(0, 40)
      }
    }
  }
  await fs.writeFile(path.join(gitDir, 'mock-commit-graph'), JSON.stringify(commitGraph))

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

// Sample SHAs for testing
const mainSha = 'a'.repeat(40)
const featureSha = 'b'.repeat(40)
const commit1Sha = 'c'.repeat(40)
const commit2Sha = 'd'.repeat(40)
const commit3Sha = 'e'.repeat(40)

// ============================================================================
// Test Suite
// ============================================================================

describe('gitx rebase command', () => {
  let tempDir: string

  beforeEach(async () => {
    tempDir = await createTempDir()
  })

  afterEach(async () => {
    await removeTempDir(tempDir)
  })

  // ==========================================================================
  // 1. Basic Rebase
  // ==========================================================================
  describe('Basic rebase', () => {
    it('should rebase current branch onto target branch', async () => {
      await createMockGitRepo(tempDir, {
        currentBranch: 'feature',
        branches: [
          {
            name: 'main',
            sha: mainSha,
            commits: [{ sha: mainSha, message: 'main commit' }]
          },
          {
            name: 'feature',
            sha: featureSha,
            commits: [
              { sha: featureSha, message: 'feature commit', parents: [commit1Sha] },
              { sha: commit1Sha, message: 'base commit', parents: [] }
            ]
          }
        ],
        config: { userName: 'Test User', userEmail: 'test@example.com' }
      })

      const result = await rebaseBranch(tempDir, 'main')

      expect(result.success).toBe(true)
      expect(result.status).toBe('rebased')
    })

    it('should update HEAD to new rebased commits', async () => {
      await createMockGitRepo(tempDir, {
        currentBranch: 'feature',
        branches: [
          { name: 'main', sha: mainSha },
          { name: 'feature', sha: featureSha }
        ],
        config: { userName: 'Test User', userEmail: 'test@example.com' }
      })

      const result = await rebaseBranch(tempDir, 'main')

      expect(result.newHead).toBeDefined()
      expect(result.newHead?.length).toBe(40)
    })

    it('should preserve commit messages during rebase', async () => {
      await createMockGitRepo(tempDir, {
        currentBranch: 'feature',
        branches: [
          { name: 'main', sha: mainSha },
          {
            name: 'feature',
            sha: featureSha,
            commits: [
              { sha: featureSha, message: 'Important feature work' }
            ]
          }
        ],
        config: { userName: 'Test User', userEmail: 'test@example.com' }
      })

      const result = await rebaseBranch(tempDir, 'main')

      expect(result.rebasedCommits).toBeDefined()
      expect(result.rebasedCommits?.some(c => c.message.includes('Important feature work'))).toBe(true)
    })

    it('should report "already up-to-date" when no rebase needed', async () => {
      await createMockGitRepo(tempDir, {
        currentBranch: 'feature',
        branches: [
          { name: 'main', sha: mainSha },
          { name: 'feature', sha: mainSha } // Same SHA
        ],
        config: { userName: 'Test User', userEmail: 'test@example.com' }
      })

      const result = await rebaseBranch(tempDir, 'main')

      expect(result.status).toBe('already-up-to-date')
    })

    it('should rebase via CLI', async () => {
      await createMockGitRepo(tempDir, {
        currentBranch: 'feature',
        branches: [
          { name: 'main', sha: mainSha },
          { name: 'feature', sha: featureSha }
        ],
        config: { userName: 'Test User', userEmail: 'test@example.com' }
      })

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('rebase', rebaseCommand)

      const result = await cli.run(['rebase', 'main', '--cwd', tempDir])

      expect(result.exitCode).toBe(0)
    })

    it('should show rebase progress output', async () => {
      await createMockGitRepo(tempDir, {
        currentBranch: 'feature',
        branches: [
          { name: 'main', sha: mainSha },
          {
            name: 'feature',
            sha: featureSha,
            commits: [
              { sha: featureSha, message: 'commit 3', parents: [commit2Sha] },
              { sha: commit2Sha, message: 'commit 2', parents: [commit1Sha] },
              { sha: commit1Sha, message: 'commit 1', parents: [] }
            ]
          }
        ],
        config: { userName: 'Test User', userEmail: 'test@example.com' }
      })

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('rebase', rebaseCommand)

      await cli.run(['rebase', 'main', '--cwd', tempDir])

      const output = capture.output.stdout.join('\n')
      expect(output).toMatch(/rebase|applying|commit/i)
    })
  })

  // ==========================================================================
  // 2. Rebase --onto
  // ==========================================================================
  describe('Rebase --onto', () => {
    it('should rebase commits onto specified base', async () => {
      await createMockGitRepo(tempDir, {
        currentBranch: 'feature',
        branches: [
          { name: 'main', sha: mainSha },
          { name: 'develop', sha: commit1Sha },
          { name: 'feature', sha: featureSha }
        ],
        config: { userName: 'Test User', userEmail: 'test@example.com' }
      })

      const result = await rebaseOnto(tempDir, {
        onto: 'main',
        upstream: 'develop',
        branch: 'feature'
      })

      expect(result.success).toBe(true)
      expect(result.onto).toBe(mainSha)
    })

    it('should only replay commits after upstream', async () => {
      await createMockGitRepo(tempDir, {
        currentBranch: 'feature',
        branches: [
          { name: 'main', sha: mainSha },
          { name: 'develop', sha: commit1Sha },
          {
            name: 'feature',
            sha: featureSha,
            commits: [
              { sha: featureSha, message: 'feature work', parents: [commit2Sha] },
              { sha: commit2Sha, message: 'more work', parents: [commit1Sha] },
              { sha: commit1Sha, message: 'from develop', parents: [] }
            ]
          }
        ],
        config: { userName: 'Test User', userEmail: 'test@example.com' }
      })

      const result = await rebaseOnto(tempDir, {
        onto: 'main',
        upstream: 'develop'
      })

      // Should only replay commits after develop (commit2Sha and featureSha)
      expect(result.rebasedCommits?.length).toBe(2)
    })

    it('should work via CLI with --onto flag', async () => {
      await createMockGitRepo(tempDir, {
        currentBranch: 'feature',
        branches: [
          { name: 'main', sha: mainSha },
          { name: 'develop', sha: commit1Sha },
          { name: 'feature', sha: featureSha }
        ],
        config: { userName: 'Test User', userEmail: 'test@example.com' }
      })

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('rebase', rebaseCommand)

      const result = await cli.run(['rebase', '--onto', 'main', 'develop', '--cwd', tempDir])

      expect(result.exitCode).toBe(0)
    })

    it('should accept branch argument with --onto', async () => {
      await createMockGitRepo(tempDir, {
        currentBranch: 'main',
        branches: [
          { name: 'main', sha: mainSha },
          { name: 'develop', sha: commit1Sha },
          { name: 'feature', sha: featureSha }
        ],
        config: { userName: 'Test User', userEmail: 'test@example.com' }
      })

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('rebase', rebaseCommand)

      const result = await cli.run(['rebase', '--onto', 'main', 'develop', 'feature', '--cwd', tempDir])

      expect(result.exitCode).toBe(0)
    })
  })

  // ==========================================================================
  // 3. Interactive Rebase (-i)
  // ==========================================================================
  describe('Interactive rebase (-i)', () => {
    it('should support interactive rebase mode', async () => {
      await createMockGitRepo(tempDir, {
        currentBranch: 'feature',
        branches: [
          { name: 'main', sha: mainSha },
          {
            name: 'feature',
            sha: featureSha,
            commits: [
              { sha: featureSha, message: 'commit 2', parents: [commit1Sha] },
              { sha: commit1Sha, message: 'commit 1', parents: [mainSha] }
            ]
          }
        ],
        config: { userName: 'Test User', userEmail: 'test@example.com' }
      })

      const result = await rebaseBranch(tempDir, 'main', { interactive: true })

      expect(result.interactive).toBe(true)
      expect(result.todoList).toBeDefined()
    })

    it('should generate todo list for interactive rebase', async () => {
      await createMockGitRepo(tempDir, {
        currentBranch: 'feature',
        branches: [
          { name: 'main', sha: mainSha },
          {
            name: 'feature',
            sha: featureSha,
            commits: [
              { sha: featureSha, message: 'commit 2', parents: [commit1Sha] },
              { sha: commit1Sha, message: 'commit 1', parents: [mainSha] }
            ]
          }
        ],
        config: { userName: 'Test User', userEmail: 'test@example.com' }
      })

      const result = await rebaseBranch(tempDir, 'main', { interactive: true })

      expect(result.todoList).toContain('pick')
    })

    it('should support reword action in interactive rebase', async () => {
      await createMockGitRepo(tempDir, {
        currentBranch: 'feature',
        branches: [
          { name: 'main', sha: mainSha },
          { name: 'feature', sha: featureSha }
        ],
        config: { userName: 'Test User', userEmail: 'test@example.com' }
      })

      const todoList = `reword ${featureSha.substring(0, 7)} New commit message`

      const result = await rebaseBranch(tempDir, 'main', {
        interactive: true,
        todoList
      })

      expect(result.success).toBe(true)
    })

    it('should support squash action in interactive rebase', async () => {
      await createMockGitRepo(tempDir, {
        currentBranch: 'feature',
        branches: [
          { name: 'main', sha: mainSha },
          {
            name: 'feature',
            sha: featureSha,
            commits: [
              { sha: featureSha, message: 'commit 2', parents: [commit1Sha] },
              { sha: commit1Sha, message: 'commit 1', parents: [mainSha] }
            ]
          }
        ],
        config: { userName: 'Test User', userEmail: 'test@example.com' }
      })

      const todoList = `pick ${commit1Sha.substring(0, 7)} commit 1\nsquash ${featureSha.substring(0, 7)} commit 2`

      const result = await rebaseBranch(tempDir, 'main', {
        interactive: true,
        todoList
      })

      expect(result.success).toBe(true)
      // Squash should result in fewer commits
      expect(result.rebasedCommits?.length).toBeLessThan(2)
    })

    it('should support fixup action in interactive rebase', async () => {
      await createMockGitRepo(tempDir, {
        currentBranch: 'feature',
        branches: [
          { name: 'main', sha: mainSha },
          {
            name: 'feature',
            sha: featureSha,
            commits: [
              { sha: featureSha, message: 'fixup commit', parents: [commit1Sha] },
              { sha: commit1Sha, message: 'main commit', parents: [mainSha] }
            ]
          }
        ],
        config: { userName: 'Test User', userEmail: 'test@example.com' }
      })

      const todoList = `pick ${commit1Sha.substring(0, 7)} main commit\nfixup ${featureSha.substring(0, 7)} fixup commit`

      const result = await rebaseBranch(tempDir, 'main', {
        interactive: true,
        todoList
      })

      expect(result.success).toBe(true)
    })

    it('should support drop action in interactive rebase', async () => {
      await createMockGitRepo(tempDir, {
        currentBranch: 'feature',
        branches: [
          { name: 'main', sha: mainSha },
          {
            name: 'feature',
            sha: featureSha,
            commits: [
              { sha: featureSha, message: 'keep', parents: [commit1Sha] },
              { sha: commit1Sha, message: 'drop me', parents: [mainSha] }
            ]
          }
        ],
        config: { userName: 'Test User', userEmail: 'test@example.com' }
      })

      const todoList = `drop ${commit1Sha.substring(0, 7)} drop me\npick ${featureSha.substring(0, 7)} keep`

      const result = await rebaseBranch(tempDir, 'main', {
        interactive: true,
        todoList
      })

      expect(result.success).toBe(true)
      expect(result.droppedCommits).toContain(commit1Sha.substring(0, 7))
    })

    it('should support edit action in interactive rebase', async () => {
      await createMockGitRepo(tempDir, {
        currentBranch: 'feature',
        branches: [
          { name: 'main', sha: mainSha },
          { name: 'feature', sha: featureSha }
        ],
        config: { userName: 'Test User', userEmail: 'test@example.com' }
      })

      const todoList = `edit ${featureSha.substring(0, 7)} commit to edit`

      const result = await rebaseBranch(tempDir, 'main', {
        interactive: true,
        todoList
      })

      // Edit action should pause rebase
      expect(result.status).toBe('paused')
      expect(result.pausedAt).toBe(featureSha.substring(0, 7))
    })

    it('should work via CLI with -i flag', async () => {
      await createMockGitRepo(tempDir, {
        currentBranch: 'feature',
        branches: [
          { name: 'main', sha: mainSha },
          { name: 'feature', sha: featureSha }
        ],
        config: { userName: 'Test User', userEmail: 'test@example.com' }
      })

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('rebase', rebaseCommand)

      // Note: In real implementation, -i would open editor
      // For testing, we simulate with pre-defined todo list
      const result = await cli.run(['rebase', '-i', 'main', '--cwd', tempDir])

      expect(result.exitCode).toBe(0)
    })
  })

  // ==========================================================================
  // 4. Rebase Conflict Detection
  // ==========================================================================
  describe('Rebase conflict detection', () => {
    it('should detect conflicts during rebase', async () => {
      await createMockGitRepo(tempDir, {
        currentBranch: 'feature',
        branches: [
          { name: 'main', sha: mainSha },
          { name: 'feature', sha: featureSha }
        ],
        config: { userName: 'Test User', userEmail: 'test@example.com' }
      })

      // Mark as having conflicts
      await fs.writeFile(
        path.join(tempDir, '.git', 'mock-conflicts'),
        'file.txt\n'
      )

      const result = await rebaseBranch(tempDir, 'main')

      expect(result.status).toBe('conflicted')
      expect(result.conflicts).toBeDefined()
      expect(result.conflicts?.length).toBeGreaterThan(0)
    })

    it('should report conflicted files', async () => {
      await createMockGitRepo(tempDir, {
        currentBranch: 'feature',
        branches: [
          { name: 'main', sha: mainSha },
          { name: 'feature', sha: featureSha }
        ],
        config: { userName: 'Test User', userEmail: 'test@example.com' }
      })

      await fs.writeFile(
        path.join(tempDir, '.git', 'mock-conflicts'),
        'src/file1.txt\nsrc/file2.txt\n'
      )

      const result = await rebaseBranch(tempDir, 'main')

      expect(result.conflicts).toContain('src/file1.txt')
      expect(result.conflicts).toContain('src/file2.txt')
    })

    it('should write conflict markers to conflicted files', async () => {
      await createMockGitRepo(tempDir, {
        currentBranch: 'feature',
        branches: [
          { name: 'main', sha: mainSha },
          { name: 'feature', sha: featureSha }
        ],
        config: { userName: 'Test User', userEmail: 'test@example.com' }
      })

      await fs.writeFile(
        path.join(tempDir, '.git', 'mock-conflicts'),
        'file.txt\n'
      )
      await fs.writeFile(
        path.join(tempDir, '.git', 'mock-conflict-content'),
        JSON.stringify({
          'file.txt': { ours: 'our content', theirs: 'their content' }
        })
      )

      await rebaseBranch(tempDir, 'main')

      const fileContent = await fs.readFile(path.join(tempDir, 'file.txt'), 'utf8')
      expect(fileContent).toContain('<<<<<<<')
      expect(fileContent).toContain('=======')
      expect(fileContent).toContain('>>>>>>>')
    })

    it('should create rebase-merge directory on conflict', async () => {
      await createMockGitRepo(tempDir, {
        currentBranch: 'feature',
        branches: [
          { name: 'main', sha: mainSha },
          { name: 'feature', sha: featureSha }
        ],
        config: { userName: 'Test User', userEmail: 'test@example.com' }
      })

      await fs.writeFile(
        path.join(tempDir, '.git', 'mock-conflicts'),
        'file.txt\n'
      )

      await rebaseBranch(tempDir, 'main')

      const rebaseDir = path.join(tempDir, '.git', 'rebase-merge')
      const exists = await fs.access(rebaseDir).then(() => true).catch(() => false)
      expect(exists).toBe(true)
    })

    it('should return non-zero exit code on conflict via CLI', async () => {
      await createMockGitRepo(tempDir, {
        currentBranch: 'feature',
        branches: [
          { name: 'main', sha: mainSha },
          { name: 'feature', sha: featureSha }
        ],
        config: { userName: 'Test User', userEmail: 'test@example.com' }
      })

      await fs.writeFile(
        path.join(tempDir, '.git', 'mock-conflicts'),
        'file.txt\n'
      )

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('rebase', rebaseCommand)

      const result = await cli.run(['rebase', 'main', '--cwd', tempDir])

      expect(result.exitCode).toBe(1)
      expect(capture.output.stderr.join('\n')).toMatch(/conflict|fix conflicts/i)
    })
  })

  // ==========================================================================
  // 5. Rebase --abort
  // ==========================================================================
  describe('Rebase --abort', () => {
    it('should abort in-progress rebase', async () => {
      await createMockGitRepo(tempDir, {
        currentBranch: 'feature',
        branches: [
          { name: 'main', sha: mainSha },
          { name: 'feature', sha: featureSha }
        ],
        rebaseState: {
          onto: mainSha,
          head: featureSha,
          originalHead: featureSha,
          conflicts: [{ path: 'file.txt', content: 'conflict' }]
        }
      })

      const result = await abortRebase(tempDir)

      expect(result.success).toBe(true)
    })

    it('should restore HEAD to original commit', async () => {
      const originalHead = featureSha

      await createMockGitRepo(tempDir, {
        currentBranch: 'feature',
        branches: [
          { name: 'main', sha: mainSha },
          { name: 'feature', sha: originalHead }
        ],
        rebaseState: {
          onto: mainSha,
          head: commit1Sha,
          originalHead
        }
      })

      await abortRebase(tempDir)

      const headRef = await fs.readFile(
        path.join(tempDir, '.git', 'refs', 'heads', 'feature'),
        'utf8'
      )
      expect(headRef.trim()).toBe(originalHead)
    })

    it('should remove rebase-merge directory', async () => {
      await createMockGitRepo(tempDir, {
        currentBranch: 'feature',
        branches: [
          { name: 'main', sha: mainSha },
          { name: 'feature', sha: featureSha }
        ],
        rebaseState: {
          onto: mainSha,
          head: featureSha,
          originalHead: featureSha
        }
      })

      await abortRebase(tempDir)

      const rebaseDir = path.join(tempDir, '.git', 'rebase-merge')
      const exists = await fs.access(rebaseDir).then(() => true).catch(() => false)
      expect(exists).toBe(false)
    })

    it('should restore working directory', async () => {
      await createMockGitRepo(tempDir, {
        currentBranch: 'feature',
        branches: [
          { name: 'main', sha: mainSha },
          { name: 'feature', sha: featureSha }
        ],
        rebaseState: {
          onto: mainSha,
          head: featureSha,
          originalHead: featureSha,
          conflicts: [{ path: 'file.txt', content: 'conflict' }]
        }
      })

      await abortRebase(tempDir)

      const fileContent = await fs.readFile(path.join(tempDir, 'file.txt'), 'utf8').catch(() => '')
      expect(fileContent).not.toContain('<<<<<<<')
    })

    it('should work via CLI with --abort flag', async () => {
      await createMockGitRepo(tempDir, {
        currentBranch: 'feature',
        branches: [
          { name: 'main', sha: mainSha },
          { name: 'feature', sha: featureSha }
        ],
        rebaseState: {
          onto: mainSha,
          head: featureSha,
          originalHead: featureSha
        }
      })

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('rebase', rebaseCommand)

      const result = await cli.run(['rebase', '--abort', '--cwd', tempDir])

      expect(result.exitCode).toBe(0)
    })

    it('should fail when no rebase in progress', async () => {
      await createMockGitRepo(tempDir, {
        currentBranch: 'feature',
        branches: [
          { name: 'main', sha: mainSha },
          { name: 'feature', sha: featureSha }
        ]
      })

      await expect(abortRebase(tempDir)).rejects.toThrow(/no rebase/i)
    })
  })

  // ==========================================================================
  // 6. Rebase --continue
  // ==========================================================================
  describe('Rebase --continue', () => {
    it('should continue rebase after resolving conflicts', async () => {
      await createMockGitRepo(tempDir, {
        currentBranch: 'feature',
        branches: [
          { name: 'main', sha: mainSha },
          { name: 'feature', sha: featureSha }
        ],
        rebaseState: {
          onto: mainSha,
          head: featureSha,
          originalHead: featureSha,
          currentCommit: commit1Sha,
          remainingCommits: [commit2Sha, featureSha]
        },
        config: { userName: 'Test User', userEmail: 'test@example.com' }
      })

      // Simulate resolved conflicts
      await fs.writeFile(path.join(tempDir, 'file.txt'), 'resolved content')

      const result = await continueRebase(tempDir)

      expect(result.success).toBe(true)
    })

    it('should apply remaining commits after continue', async () => {
      await createMockGitRepo(tempDir, {
        currentBranch: 'feature',
        branches: [
          { name: 'main', sha: mainSha },
          { name: 'feature', sha: featureSha }
        ],
        rebaseState: {
          onto: mainSha,
          head: featureSha,
          originalHead: featureSha,
          currentCommit: commit1Sha,
          remainingCommits: [commit2Sha]
        },
        config: { userName: 'Test User', userEmail: 'test@example.com' }
      })

      const result = await continueRebase(tempDir)

      expect(result.status).toBe('rebased')
    })

    it('should fail to continue if conflicts remain', async () => {
      await createMockGitRepo(tempDir, {
        currentBranch: 'feature',
        branches: [
          { name: 'main', sha: mainSha },
          { name: 'feature', sha: featureSha }
        ],
        rebaseState: {
          onto: mainSha,
          head: featureSha,
          originalHead: featureSha,
          conflicts: [{ path: 'file.txt', content: 'still conflicted' }]
        }
      })

      await expect(continueRebase(tempDir))
        .rejects.toThrow(/unresolved|conflict/i)
    })

    it('should work via CLI with --continue flag', async () => {
      await createMockGitRepo(tempDir, {
        currentBranch: 'feature',
        branches: [
          { name: 'main', sha: mainSha },
          { name: 'feature', sha: featureSha }
        ],
        rebaseState: {
          onto: mainSha,
          head: featureSha,
          originalHead: featureSha
        },
        config: { userName: 'Test User', userEmail: 'test@example.com' }
      })

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('rebase', rebaseCommand)

      const result = await cli.run(['rebase', '--continue', '--cwd', tempDir])

      expect(result.exitCode).toBe(0)
    })

    it('should fail when no rebase in progress', async () => {
      await createMockGitRepo(tempDir, {
        currentBranch: 'feature',
        branches: [
          { name: 'main', sha: mainSha },
          { name: 'feature', sha: featureSha }
        ]
      })

      await expect(continueRebase(tempDir)).rejects.toThrow(/no rebase/i)
    })
  })

  // ==========================================================================
  // 7. Rebase --skip
  // ==========================================================================
  describe('Rebase --skip', () => {
    it('should skip current commit and continue', async () => {
      await createMockGitRepo(tempDir, {
        currentBranch: 'feature',
        branches: [
          { name: 'main', sha: mainSha },
          { name: 'feature', sha: featureSha }
        ],
        rebaseState: {
          onto: mainSha,
          head: featureSha,
          originalHead: featureSha,
          currentCommit: commit1Sha,
          remainingCommits: [commit2Sha, featureSha]
        },
        config: { userName: 'Test User', userEmail: 'test@example.com' }
      })

      const result = await skipRebase(tempDir)

      expect(result.success).toBe(true)
      expect(result.skippedCommit).toBe(commit1Sha)
    })

    it('should continue with remaining commits after skip', async () => {
      await createMockGitRepo(tempDir, {
        currentBranch: 'feature',
        branches: [
          { name: 'main', sha: mainSha },
          { name: 'feature', sha: featureSha }
        ],
        rebaseState: {
          onto: mainSha,
          head: featureSha,
          originalHead: featureSha,
          currentCommit: commit1Sha,
          remainingCommits: [commit2Sha]
        },
        config: { userName: 'Test User', userEmail: 'test@example.com' }
      })

      const result = await skipRebase(tempDir)

      expect(result.remainingCommits).toBeDefined()
    })

    it('should work via CLI with --skip flag', async () => {
      await createMockGitRepo(tempDir, {
        currentBranch: 'feature',
        branches: [
          { name: 'main', sha: mainSha },
          { name: 'feature', sha: featureSha }
        ],
        rebaseState: {
          onto: mainSha,
          head: featureSha,
          originalHead: featureSha,
          currentCommit: commit1Sha
        },
        config: { userName: 'Test User', userEmail: 'test@example.com' }
      })

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('rebase', rebaseCommand)

      const result = await cli.run(['rebase', '--skip', '--cwd', tempDir])

      expect(result.exitCode).toBe(0)
    })

    it('should fail when no rebase in progress', async () => {
      await createMockGitRepo(tempDir, {
        currentBranch: 'feature',
        branches: [
          { name: 'main', sha: mainSha },
          { name: 'feature', sha: featureSha }
        ]
      })

      await expect(skipRebase(tempDir)).rejects.toThrow(/no rebase/i)
    })
  })

  // ==========================================================================
  // 8. Rebase Status
  // ==========================================================================
  describe('Rebase status', () => {
    it('should detect rebase in progress', async () => {
      await createMockGitRepo(tempDir, {
        currentBranch: 'feature',
        branches: [
          { name: 'main', sha: mainSha },
          { name: 'feature', sha: featureSha }
        ],
        rebaseState: {
          onto: mainSha,
          head: featureSha,
          originalHead: featureSha
        }
      })

      const status = await getRebaseStatus(tempDir)

      expect(status.inProgress).toBe(true)
    })

    it('should report no rebase when clean', async () => {
      await createMockGitRepo(tempDir, {
        currentBranch: 'feature',
        branches: [
          { name: 'main', sha: mainSha },
          { name: 'feature', sha: featureSha }
        ]
      })

      const status = await getRebaseStatus(tempDir)

      expect(status.inProgress).toBe(false)
    })

    it('should report current commit being rebased', async () => {
      await createMockGitRepo(tempDir, {
        currentBranch: 'feature',
        branches: [
          { name: 'main', sha: mainSha },
          { name: 'feature', sha: featureSha }
        ],
        rebaseState: {
          onto: mainSha,
          head: featureSha,
          originalHead: featureSha,
          currentCommit: commit1Sha
        }
      })

      const status = await getRebaseStatus(tempDir)

      expect(status.currentCommit).toBe(commit1Sha)
    })

    it('should report remaining commits count', async () => {
      await createMockGitRepo(tempDir, {
        currentBranch: 'feature',
        branches: [
          { name: 'main', sha: mainSha },
          { name: 'feature', sha: featureSha }
        ],
        rebaseState: {
          onto: mainSha,
          head: featureSha,
          originalHead: featureSha,
          remainingCommits: [commit1Sha, commit2Sha, commit3Sha]
        }
      })

      const status = await getRebaseStatus(tempDir)

      expect(status.remainingCommits).toBe(3)
    })

    it('should report onto target', async () => {
      await createMockGitRepo(tempDir, {
        currentBranch: 'feature',
        branches: [
          { name: 'main', sha: mainSha },
          { name: 'feature', sha: featureSha }
        ],
        rebaseState: {
          onto: mainSha,
          head: featureSha,
          originalHead: featureSha
        }
      })

      const status = await getRebaseStatus(tempDir)

      expect(status.onto).toBe(mainSha)
    })

    it('should list unresolved conflicts', async () => {
      await createMockGitRepo(tempDir, {
        currentBranch: 'feature',
        branches: [
          { name: 'main', sha: mainSha },
          { name: 'feature', sha: featureSha }
        ],
        rebaseState: {
          onto: mainSha,
          head: featureSha,
          originalHead: featureSha,
          conflicts: [
            { path: 'file1.txt', content: 'conflict' },
            { path: 'file2.txt', content: 'conflict' }
          ]
        }
      })

      const status = await getRebaseStatus(tempDir)

      expect(status.unresolvedConflicts).toHaveLength(2)
    })
  })

  // ==========================================================================
  // 9. Error Handling - Branch Not Found
  // ==========================================================================
  describe('Error handling - branch not found', () => {
    it('should throw error for non-existent upstream', async () => {
      await createMockGitRepo(tempDir, {
        currentBranch: 'feature',
        branches: [
          { name: 'feature', sha: featureSha }
        ]
      })

      await expect(rebaseBranch(tempDir, 'nonexistent'))
        .rejects.toThrow(/not found|does not exist/i)
    })

    it('should return non-zero exit code for non-existent branch via CLI', async () => {
      await createMockGitRepo(tempDir, {
        currentBranch: 'feature',
        branches: [
          { name: 'feature', sha: featureSha }
        ]
      })

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('rebase', rebaseCommand)

      const result = await cli.run(['rebase', 'nonexistent', '--cwd', tempDir])

      expect(result.exitCode).toBe(1)
      expect(capture.output.stderr.join('\n')).toMatch(/not found|does not exist/i)
    })
  })

  // ==========================================================================
  // 10. Error Handling - Uncommitted Changes
  // ==========================================================================
  describe('Error handling - uncommitted changes', () => {
    it('should fail when working directory has uncommitted changes', async () => {
      await createMockGitRepo(tempDir, {
        currentBranch: 'feature',
        branches: [
          { name: 'main', sha: mainSha },
          { name: 'feature', sha: featureSha }
        ],
        uncommittedChanges: [{ path: 'file.txt', content: 'modified' }]
      })

      await expect(rebaseBranch(tempDir, 'main'))
        .rejects.toThrow(/uncommitted|changes|stash|commit/i)
    })

    it('should suggest stashing changes', async () => {
      await createMockGitRepo(tempDir, {
        currentBranch: 'feature',
        branches: [
          { name: 'main', sha: mainSha },
          { name: 'feature', sha: featureSha }
        ],
        uncommittedChanges: [{ path: 'file.txt', content: 'modified' }]
      })

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('rebase', rebaseCommand)

      await cli.run(['rebase', 'main', '--cwd', tempDir])

      expect(capture.output.stderr.join('\n')).toMatch(/stash|commit/i)
    })
  })

  // ==========================================================================
  // 11. Rebase with --keep-base
  // ==========================================================================
  describe('Rebase with --keep-base', () => {
    it('should rebase while keeping the same base commit', async () => {
      await createMockGitRepo(tempDir, {
        currentBranch: 'feature',
        branches: [
          { name: 'main', sha: mainSha },
          {
            name: 'feature',
            sha: featureSha,
            commits: [
              { sha: featureSha, message: 'feature work', parents: [commit1Sha] },
              { sha: commit1Sha, message: 'base', parents: [mainSha] }
            ]
          }
        ],
        config: { userName: 'Test User', userEmail: 'test@example.com' }
      })

      const result = await rebaseBranch(tempDir, 'main', { keepBase: true })

      expect(result.success).toBe(true)
    })

    it('should work via CLI with --keep-base flag', async () => {
      await createMockGitRepo(tempDir, {
        currentBranch: 'feature',
        branches: [
          { name: 'main', sha: mainSha },
          { name: 'feature', sha: featureSha }
        ],
        config: { userName: 'Test User', userEmail: 'test@example.com' }
      })

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('rebase', rebaseCommand)

      const result = await cli.run(['rebase', '--keep-base', 'main', '--cwd', tempDir])

      expect(result.exitCode).toBe(0)
    })
  })

  // ==========================================================================
  // 12. Rebase with --autosquash
  // ==========================================================================
  describe('Rebase with --autosquash', () => {
    it('should automatically reorder fixup commits', async () => {
      await createMockGitRepo(tempDir, {
        currentBranch: 'feature',
        branches: [
          { name: 'main', sha: mainSha },
          {
            name: 'feature',
            sha: featureSha,
            commits: [
              { sha: featureSha, message: 'fixup! original commit', parents: [commit2Sha] },
              { sha: commit2Sha, message: 'another commit', parents: [commit1Sha] },
              { sha: commit1Sha, message: 'original commit', parents: [mainSha] }
            ]
          }
        ],
        config: { userName: 'Test User', userEmail: 'test@example.com' }
      })

      const result = await rebaseBranch(tempDir, 'main', { interactive: true, autosquash: true })

      expect(result.success).toBe(true)
    })

    it('should automatically reorder squash commits', async () => {
      await createMockGitRepo(tempDir, {
        currentBranch: 'feature',
        branches: [
          { name: 'main', sha: mainSha },
          {
            name: 'feature',
            sha: featureSha,
            commits: [
              { sha: featureSha, message: 'squash! original commit', parents: [commit1Sha] },
              { sha: commit1Sha, message: 'original commit', parents: [mainSha] }
            ]
          }
        ],
        config: { userName: 'Test User', userEmail: 'test@example.com' }
      })

      const result = await rebaseBranch(tempDir, 'main', { interactive: true, autosquash: true })

      expect(result.success).toBe(true)
    })

    it('should work via CLI with --autosquash flag', async () => {
      await createMockGitRepo(tempDir, {
        currentBranch: 'feature',
        branches: [
          { name: 'main', sha: mainSha },
          { name: 'feature', sha: featureSha }
        ],
        config: { userName: 'Test User', userEmail: 'test@example.com' }
      })

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('rebase', rebaseCommand)

      const result = await cli.run(['rebase', '-i', '--autosquash', 'main', '--cwd', tempDir])

      expect(result.exitCode).toBe(0)
    })
  })

  // ==========================================================================
  // 13. Can Rebase Check
  // ==========================================================================
  describe('Can rebase check', () => {
    it('should return true when rebase is possible', async () => {
      await createMockGitRepo(tempDir, {
        currentBranch: 'feature',
        branches: [
          { name: 'main', sha: mainSha },
          { name: 'feature', sha: featureSha }
        ]
      })

      const canDo = await canRebase(tempDir, 'main')

      expect(canDo).toBe(true)
    })

    it('should return false when rebase in progress', async () => {
      await createMockGitRepo(tempDir, {
        currentBranch: 'feature',
        branches: [
          { name: 'main', sha: mainSha },
          { name: 'feature', sha: featureSha }
        ],
        rebaseState: {
          onto: mainSha,
          head: featureSha,
          originalHead: featureSha
        }
      })

      const canDo = await canRebase(tempDir, 'main')

      expect(canDo).toBe(false)
    })

    it('should return false with uncommitted changes', async () => {
      await createMockGitRepo(tempDir, {
        currentBranch: 'feature',
        branches: [
          { name: 'main', sha: mainSha },
          { name: 'feature', sha: featureSha }
        ],
        uncommittedChanges: [{ path: 'file.txt', content: 'modified' }]
      })

      const canDo = await canRebase(tempDir, 'main')

      expect(canDo).toBe(false)
    })
  })

  // ==========================================================================
  // 14. Non-Git Directory Error
  // ==========================================================================
  describe('Non-git directory error', () => {
    it('should throw error for non-git directory', async () => {
      const nonGitDir = await createTempDir()

      try {
        await expect(rebaseBranch(nonGitDir, 'main'))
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
        cli.registerCommand('rebase', rebaseCommand)

        const result = await cli.run(['rebase', 'main', '--cwd', nonGitDir])

        expect(result.exitCode).toBe(1)
        expect(capture.output.stderr.join('\n')).toMatch(/not a git repository/i)
      } finally {
        await removeTempDir(nonGitDir)
      }
    })
  })

  // ==========================================================================
  // 15. Detached HEAD State
  // ==========================================================================
  describe('Detached HEAD state', () => {
    it('should allow rebase in detached HEAD state', async () => {
      await createMockGitRepo(tempDir, {
        branches: [
          { name: 'main', sha: mainSha },
          { name: 'feature', sha: featureSha }
        ],
        detached: true,
        currentSha: featureSha,
        config: { userName: 'Test User', userEmail: 'test@example.com' }
      })

      const result = await rebaseBranch(tempDir, 'main')

      expect(result.success).toBe(true)
    })

    it('should update HEAD directly in detached state', async () => {
      await createMockGitRepo(tempDir, {
        branches: [
          { name: 'main', sha: mainSha },
          { name: 'feature', sha: featureSha }
        ],
        detached: true,
        currentSha: featureSha,
        config: { userName: 'Test User', userEmail: 'test@example.com' }
      })

      await rebaseBranch(tempDir, 'main')

      const head = await fs.readFile(path.join(tempDir, '.git', 'HEAD'), 'utf8')
      // HEAD should be updated to new SHA (not a ref)
      expect(head.trim()).not.toContain('ref:')
    })
  })

  // ==========================================================================
  // 16. Rebase Statistics
  // ==========================================================================
  describe('Rebase statistics', () => {
    it('should report number of commits rebased', async () => {
      await createMockGitRepo(tempDir, {
        currentBranch: 'feature',
        branches: [
          { name: 'main', sha: mainSha },
          {
            name: 'feature',
            sha: featureSha,
            commits: [
              { sha: featureSha, message: 'commit 3', parents: [commit2Sha] },
              { sha: commit2Sha, message: 'commit 2', parents: [commit1Sha] },
              { sha: commit1Sha, message: 'commit 1', parents: [mainSha] }
            ]
          }
        ],
        config: { userName: 'Test User', userEmail: 'test@example.com' }
      })

      const result = await rebaseBranch(tempDir, 'main')

      expect(result.stats).toBeDefined()
      expect(result.stats?.commitsRebased).toBeGreaterThan(0)
    })

    it('should display statistics via CLI', async () => {
      await createMockGitRepo(tempDir, {
        currentBranch: 'feature',
        branches: [
          { name: 'main', sha: mainSha },
          { name: 'feature', sha: featureSha }
        ],
        config: { userName: 'Test User', userEmail: 'test@example.com' }
      })

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('rebase', rebaseCommand)

      await cli.run(['rebase', 'main', '--cwd', tempDir])

      const output = capture.output.stdout.join('\n')
      expect(output).toMatch(/rebase|commit/i)
    })
  })

  // ==========================================================================
  // 17. Rebase Commit SHA
  // ==========================================================================
  describe('Rebase to commit SHA', () => {
    it('should accept commit SHA instead of branch name', async () => {
      await createMockGitRepo(tempDir, {
        currentBranch: 'feature',
        branches: [
          { name: 'main', sha: mainSha },
          { name: 'feature', sha: featureSha }
        ],
        config: { userName: 'Test User', userEmail: 'test@example.com' }
      })

      const result = await rebaseBranch(tempDir, mainSha)

      expect(result.success).toBe(true)
    })

    it('should accept short SHA', async () => {
      await createMockGitRepo(tempDir, {
        currentBranch: 'feature',
        branches: [
          { name: 'main', sha: mainSha },
          { name: 'feature', sha: featureSha }
        ],
        config: { userName: 'Test User', userEmail: 'test@example.com' }
      })

      const result = await rebaseBranch(tempDir, mainSha.substring(0, 7))

      expect(result.success).toBe(true)
    })
  })

  // ==========================================================================
  // 18. Remote Branch Rebase
  // ==========================================================================
  describe('Remote branch rebase', () => {
    it('should rebase onto remote tracking branch', async () => {
      await createMockGitRepo(tempDir, {
        currentBranch: 'feature',
        branches: [
          { name: 'main', sha: mainSha },
          { name: 'feature', sha: featureSha }
        ],
        config: { userName: 'Test User', userEmail: 'test@example.com' }
      })

      // Create remote tracking branch
      await fs.writeFile(
        path.join(tempDir, '.git', 'refs', 'remotes', 'origin', 'main'),
        commit1Sha + '\n'
      )

      const result = await rebaseBranch(tempDir, 'origin/main')

      expect(result.success).toBe(true)
    })
  })

  // ==========================================================================
  // 19. CLI Help and Usage
  // ==========================================================================
  describe('CLI help and usage', () => {
    it('should show help for rebase command', async () => {
      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('rebase', rebaseCommand)

      await cli.run(['rebase', '--help'])

      const output = capture.output.stdout.join('\n')
      expect(output).toMatch(/rebase/i)
      expect(output).toMatch(/--onto|--continue|--abort|--skip/i)
    })

    it('should show error when no upstream argument provided', async () => {
      await createMockGitRepo(tempDir, {
        currentBranch: 'feature',
        branches: [
          { name: 'feature', sha: featureSha }
        ]
      })

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('rebase', rebaseCommand)

      const result = await cli.run(['rebase', '--cwd', tempDir])

      expect(result.exitCode).toBe(1)
      expect(capture.output.stderr.join('\n')).toMatch(/upstream.*required|specify.*branch/i)
    })
  })

  // ==========================================================================
  // 20. CLI Registration
  // ==========================================================================
  describe('CLI registration', () => {
    it('should register rebase command with CLI', () => {
      const cli = createCLI()

      expect(() => cli.registerCommand('rebase', rebaseCommand)).not.toThrow()
    })

    it('should be callable after registration', async () => {
      await createMockGitRepo(tempDir, {
        currentBranch: 'feature',
        branches: [
          { name: 'main', sha: mainSha },
          { name: 'feature', sha: featureSha }
        ],
        config: { userName: 'Test User', userEmail: 'test@example.com' }
      })

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('rebase', rebaseCommand)

      const result = await cli.run(['rebase', 'main', '--cwd', tempDir])

      expect(typeof result.exitCode).toBe('number')
    })
  })

  // ==========================================================================
  // 21. Missing User Configuration
  // ==========================================================================
  describe('Missing user configuration', () => {
    it('should fail rebase without user.name', async () => {
      await createMockGitRepo(tempDir, {
        currentBranch: 'feature',
        branches: [
          { name: 'main', sha: mainSha },
          { name: 'feature', sha: featureSha }
        ],
        config: { userEmail: 'test@example.com' } // Missing userName
      })

      await expect(rebaseBranch(tempDir, 'main'))
        .rejects.toThrow(/user\.name|identity/i)
    })

    it('should fail rebase without user.email', async () => {
      await createMockGitRepo(tempDir, {
        currentBranch: 'feature',
        branches: [
          { name: 'main', sha: mainSha },
          { name: 'feature', sha: featureSha }
        ],
        config: { userName: 'Test User' } // Missing userEmail
      })

      await expect(rebaseBranch(tempDir, 'main'))
        .rejects.toThrow(/user\.email|identity/i)
    })
  })

  // ==========================================================================
  // 22. Rebase with --no-ff (Force Non-Fast-Forward)
  // ==========================================================================
  describe('Rebase with --no-ff', () => {
    it('should rebase even when fast-forward is possible', async () => {
      await createMockGitRepo(tempDir, {
        currentBranch: 'feature',
        branches: [
          { name: 'main', sha: mainSha },
          { name: 'feature', sha: featureSha }
        ],
        config: { userName: 'Test User', userEmail: 'test@example.com' }
      })

      const result = await rebaseBranch(tempDir, 'main', { noFastForward: true })

      expect(result.success).toBe(true)
    })
  })

  // ==========================================================================
  // 23. Rebase Preserving Merges
  // ==========================================================================
  describe('Rebase preserving merges (--rebase-merges)', () => {
    it('should preserve merge commits with --rebase-merges', async () => {
      await createMockGitRepo(tempDir, {
        currentBranch: 'feature',
        branches: [
          { name: 'main', sha: mainSha },
          {
            name: 'feature',
            sha: featureSha,
            commits: [
              { sha: featureSha, message: 'merge commit', parents: [commit1Sha, commit2Sha] },
              { sha: commit1Sha, message: 'first parent', parents: [mainSha] },
              { sha: commit2Sha, message: 'second parent', parents: [mainSha] }
            ]
          }
        ],
        config: { userName: 'Test User', userEmail: 'test@example.com' }
      })

      const result = await rebaseBranch(tempDir, 'main', { rebaseMerges: true })

      expect(result.success).toBe(true)
      expect(result.preservedMerges).toBeGreaterThan(0)
    })

    it('should work via CLI with --rebase-merges flag', async () => {
      await createMockGitRepo(tempDir, {
        currentBranch: 'feature',
        branches: [
          { name: 'main', sha: mainSha },
          { name: 'feature', sha: featureSha }
        ],
        config: { userName: 'Test User', userEmail: 'test@example.com' }
      })

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('rebase', rebaseCommand)

      const result = await cli.run(['rebase', '--rebase-merges', 'main', '--cwd', tempDir])

      expect(result.exitCode).toBe(0)
    })
  })

  // ==========================================================================
  // 24. Branch with Slash in Name
  // ==========================================================================
  describe('Branch with slash in name', () => {
    it('should handle branch names with slashes', async () => {
      await createMockGitRepo(tempDir, {
        currentBranch: 'feature/new-auth',
        branches: [
          { name: 'main', sha: mainSha },
          { name: 'feature/new-auth', sha: featureSha }
        ],
        config: { userName: 'Test User', userEmail: 'test@example.com' }
      })

      const result = await rebaseBranch(tempDir, 'main')

      expect(result.success).toBe(true)
    })
  })

  // ==========================================================================
  // 25. Quiet Mode
  // ==========================================================================
  describe('Quiet mode', () => {
    it('should suppress output with -q flag', async () => {
      await createMockGitRepo(tempDir, {
        currentBranch: 'feature',
        branches: [
          { name: 'main', sha: mainSha },
          { name: 'feature', sha: featureSha }
        ],
        config: { userName: 'Test User', userEmail: 'test@example.com' }
      })

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('rebase', rebaseCommand)

      await cli.run(['rebase', '-q', 'main', '--cwd', tempDir])

      expect(capture.output.stdout.length).toBe(0)
    })

    it('should still show errors in quiet mode', async () => {
      await createMockGitRepo(tempDir, {
        currentBranch: 'feature',
        branches: [
          { name: 'feature', sha: featureSha }
        ]
      })

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('rebase', rebaseCommand)

      await cli.run(['rebase', '-q', 'nonexistent', '--cwd', tempDir])

      expect(capture.output.stderr.length).toBeGreaterThan(0)
    })
  })
})

// ============================================================================
// Module Export Tests
// ============================================================================

describe('Rebase Module Exports', () => {
  it('should export rebaseCommand function', async () => {
    const module = await import('../../../src/cli/commands/rebase')
    expect(typeof module.rebaseCommand).toBe('function')
  })

  it('should export rebaseBranch function', async () => {
    const module = await import('../../../src/cli/commands/rebase')
    expect(typeof module.rebaseBranch).toBe('function')
  })

  it('should export rebaseOnto function', async () => {
    const module = await import('../../../src/cli/commands/rebase')
    expect(typeof module.rebaseOnto).toBe('function')
  })

  it('should export canRebase function', async () => {
    const module = await import('../../../src/cli/commands/rebase')
    expect(typeof module.canRebase).toBe('function')
  })

  it('should export getRebaseStatus function', async () => {
    const module = await import('../../../src/cli/commands/rebase')
    expect(typeof module.getRebaseStatus).toBe('function')
  })

  it('should export abortRebase function', async () => {
    const module = await import('../../../src/cli/commands/rebase')
    expect(typeof module.abortRebase).toBe('function')
  })

  it('should export continueRebase function', async () => {
    const module = await import('../../../src/cli/commands/rebase')
    expect(typeof module.continueRebase).toBe('function')
  })

  it('should export skipRebase function', async () => {
    const module = await import('../../../src/cli/commands/rebase')
    expect(typeof module.skipRebase).toBe('function')
  })

  it('should export RebaseOptions type', async () => {
    // Type check - this verifies the export exists at compile time
    const opts: RebaseOptions = {
      interactive: true,
      autosquash: false
    }
    expect(opts.interactive).toBe(true)
  })

  it('should export RebaseResult type', async () => {
    const result: RebaseResult = {
      success: true,
      status: 'rebased'
    }
    expect(result.success).toBe(true)
  })

  it('should export RebaseStatus type', async () => {
    const status: RebaseStatus = {
      inProgress: false
    }
    expect(status.inProgress).toBe(false)
  })
})
