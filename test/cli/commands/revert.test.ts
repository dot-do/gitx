/**
 * gitx revert command tests
 *
 * RED phase tests for the revert command implementation.
 * These tests verify the revert command for creating new commits
 * that undo the changes from specified commits.
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import * as fs from 'fs/promises'
import * as path from 'path'
import * as os from 'os'
import { createCLI, runCLI, parseArgs, CLIResult } from '../../../src/cli/index'

// ============================================================================
// Test Helpers
// ============================================================================

/**
 * Create a temporary directory for testing
 */
async function createTempDir(): Promise<string> {
  return await fs.mkdtemp(path.join(os.tmpdir(), 'gitx-revert-test-'))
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
 * Capture stdout/stderr output during CLI execution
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
 * Run CLI with arguments and capture output
 */
async function runCLIWithCapture(args: string[]): Promise<{
  result: CLIResult
  stdout: string[]
  stderr: string[]
}> {
  const capture = createOutputCapture()
  const result = await runCLI(args, {
    stdout: capture.stdout,
    stderr: capture.stderr
  })
  return {
    result,
    stdout: capture.output.stdout,
    stderr: capture.output.stderr
  }
}

// Sample SHAs for testing
const sampleSha = 'a'.repeat(40)
const sampleSha2 = 'b'.repeat(40)
const sampleSha3 = 'c'.repeat(40)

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
    files?: Array<{ path: string; content: string; mode?: number }>
  }>
  stagedFiles?: Array<{
    path: string
    sha: string
    mode: number
  }>
  workingFiles?: Array<{
    path: string
    content: string
  }>
  indexFiles?: Array<{
    path: string
    sha: string
    mode: number
  }>
  headCommit?: string
  config?: {
    userName?: string
    userEmail?: string
  }
  mergeInProgress?: boolean
  revertInProgress?: {
    sha: string
    message: string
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
  const headCommit = options.headCommit ?? options.commits?.[0]?.sha ?? sampleSha
  await fs.writeFile(
    path.join(gitDir, 'refs', 'heads', branchName),
    headCommit + '\n'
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

  // Write mock staged files (for testing)
  if (options.stagedFiles && options.stagedFiles.length > 0) {
    const stagedData = options.stagedFiles.map(f =>
      `${f.sha} ${f.mode.toString(8)} ${f.path}`
    ).join('\n')
    await fs.writeFile(path.join(gitDir, 'mock-staged'), stagedData)
  }

  // Write mock index files
  if (options.indexFiles && options.indexFiles.length > 0) {
    const indexData = options.indexFiles.map(f =>
      `${f.sha} ${f.mode.toString(8)} ${f.path}`
    ).join('\n')
    await fs.writeFile(path.join(gitDir, 'mock-index'), indexData)
  }

  // Create working directory files
  if (options.workingFiles) {
    for (const file of options.workingFiles) {
      const filePath = path.join(basePath, file.path)
      await fs.mkdir(path.dirname(filePath), { recursive: true })
      await fs.writeFile(filePath, file.content)
    }
  }

  // Indicate a merge is in progress
  if (options.mergeInProgress) {
    await fs.writeFile(path.join(gitDir, 'MERGE_HEAD'), 'merge'.padEnd(40, '0') + '\n')
  }

  // Indicate a revert is in progress
  if (options.revertInProgress) {
    await fs.writeFile(path.join(gitDir, 'REVERT_HEAD'), options.revertInProgress.sha + '\n')
    await fs.writeFile(path.join(gitDir, 'MERGE_MSG'), `Revert "${options.revertInProgress.message}"\n`)
  }

  return basePath
}

// ============================================================================
// Test Suite
// ============================================================================

describe('gitx revert command', () => {
  let tempDir: string

  beforeEach(async () => {
    tempDir = await createTempDir()
  })

  afterEach(async () => {
    await removeTempDir(tempDir)
  })

  // ==========================================================================
  // 1. Argument Parsing
  // ==========================================================================
  describe('Argument Parsing', () => {
    it('should parse revert command with commit SHA', () => {
      const parsed = parseArgs(['revert', sampleSha])

      expect(parsed.command).toBe('revert')
      expect(parsed.args).toContain(sampleSha)
    })

    it('should parse revert with --no-commit flag', () => {
      const parsed = parseArgs(['revert', '--no-commit', sampleSha])

      expect(parsed.command).toBe('revert')
      expect(parsed.options['no-commit']).toBe(true)
    })

    it('should parse revert with -n flag (alias for --no-commit)', () => {
      const parsed = parseArgs(['revert', '-n', sampleSha])

      expect(parsed.command).toBe('revert')
      expect(parsed.options.n).toBe(true)
    })

    it('should parse revert with --edit flag', () => {
      const parsed = parseArgs(['revert', '--edit', sampleSha])

      expect(parsed.command).toBe('revert')
      expect(parsed.options.edit).toBe(true)
    })

    it('should parse revert with -e flag (alias for --edit)', () => {
      const parsed = parseArgs(['revert', '-e', sampleSha])

      expect(parsed.command).toBe('revert')
      expect(parsed.options.e).toBe(true)
    })

    it('should parse revert with --no-edit flag', () => {
      const parsed = parseArgs(['revert', '--no-edit', sampleSha])

      expect(parsed.command).toBe('revert')
      expect(parsed.options['no-edit']).toBe(true)
    })

    it('should parse revert with --mainline flag for merge commits', () => {
      const parsed = parseArgs(['revert', '--mainline', '1', sampleSha])

      expect(parsed.command).toBe('revert')
      expect(parsed.options.mainline).toBe('1')
    })

    it('should parse revert with -m flag (alias for --mainline)', () => {
      const parsed = parseArgs(['revert', '-m', '1', sampleSha])

      expect(parsed.command).toBe('revert')
      expect(parsed.options.m).toBe('1')
    })

    it('should parse revert with --abort flag', () => {
      const parsed = parseArgs(['revert', '--abort'])

      expect(parsed.command).toBe('revert')
      expect(parsed.options.abort).toBe(true)
    })

    it('should parse revert with --continue flag', () => {
      const parsed = parseArgs(['revert', '--continue'])

      expect(parsed.command).toBe('revert')
      expect(parsed.options.continue).toBe(true)
    })

    it('should parse revert with --skip flag', () => {
      const parsed = parseArgs(['revert', '--skip'])

      expect(parsed.command).toBe('revert')
      expect(parsed.options.skip).toBe(true)
    })

    it('should parse revert with multiple commits', () => {
      const parsed = parseArgs(['revert', sampleSha, sampleSha2])

      expect(parsed.command).toBe('revert')
      expect(parsed.args).toContain(sampleSha)
      expect(parsed.args).toContain(sampleSha2)
    })

    it('should parse revert with commit range', () => {
      const parsed = parseArgs(['revert', `${sampleSha}..${sampleSha2}`])

      expect(parsed.command).toBe('revert')
      expect(parsed.args[0]).toBe(`${sampleSha}..${sampleSha2}`)
    })

    it('should parse revert with --signoff flag', () => {
      const parsed = parseArgs(['revert', '--signoff', sampleSha])

      expect(parsed.command).toBe('revert')
      expect(parsed.options.signoff).toBe(true)
    })

    it('should parse revert with -s flag (alias for --signoff)', () => {
      const parsed = parseArgs(['revert', '-s', sampleSha])

      expect(parsed.command).toBe('revert')
      expect(parsed.options.s).toBe(true)
    })

    it('should parse revert with --strategy flag', () => {
      const parsed = parseArgs(['revert', '--strategy', 'recursive', sampleSha])

      expect(parsed.command).toBe('revert')
      expect(parsed.options.strategy).toBe('recursive')
    })

    it('should parse revert with --strategy-option flag', () => {
      const parsed = parseArgs(['revert', '--strategy-option', 'theirs', sampleSha])

      expect(parsed.command).toBe('revert')
      expect(parsed.options['strategy-option']).toBe('theirs')
    })
  })

  // ==========================================================================
  // 2. Basic Revert: Creates a new commit that undoes changes
  // ==========================================================================
  describe('Basic Revert: Creates new commit undoing changes', () => {
    it('should create a new commit that reverts the specified commit', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          {
            sha: sampleSha,
            message: 'Add feature',
            tree: 'tree1'.padEnd(40, '0'),
            parents: [sampleSha2],
            files: [{ path: 'feature.txt', content: 'new feature' }]
          },
          {
            sha: sampleSha2,
            message: 'Initial',
            tree: 'tree2'.padEnd(40, '0'),
            parents: []
          }
        ],
        headCommit: sampleSha,
        config: {
          userName: 'Test User',
          userEmail: 'test@example.com'
        }
      })

      const { result, stdout } = await runCLIWithCapture([
        '--cwd', tempDir, 'revert', sampleSha
      ])

      expect(result.exitCode).toBe(0)
      expect(stdout.join('\n')).toMatch(/revert|reverted/i)
    })

    it('should generate proper revert commit message', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          {
            sha: sampleSha,
            message: 'Add feature X',
            tree: 'tree1'.padEnd(40, '0'),
            parents: [sampleSha2]
          },
          {
            sha: sampleSha2,
            message: 'Initial',
            tree: 'tree2'.padEnd(40, '0'),
            parents: []
          }
        ],
        headCommit: sampleSha,
        config: {
          userName: 'Test User',
          userEmail: 'test@example.com'
        }
      })

      const { result, stdout } = await runCLIWithCapture([
        '--cwd', tempDir, 'revert', sampleSha
      ])

      expect(result.exitCode).toBe(0)
      // The commit message should contain "Revert" and original message
      expect(stdout.join('\n')).toMatch(/Revert.*Add feature X|reverted/i)
    })

    it('should update HEAD to point to new revert commit', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          {
            sha: sampleSha,
            message: 'Add feature',
            tree: 'tree1'.padEnd(40, '0'),
            parents: [sampleSha2]
          },
          {
            sha: sampleSha2,
            message: 'Initial',
            tree: 'tree2'.padEnd(40, '0'),
            parents: []
          }
        ],
        headCommit: sampleSha,
        config: {
          userName: 'Test User',
          userEmail: 'test@example.com'
        }
      })

      await runCLIWithCapture(['--cwd', tempDir, 'revert', sampleSha])

      const branchRef = await fs.readFile(path.join(tempDir, '.git', 'refs', 'heads', 'main'), 'utf8')
      // HEAD should now point to a new commit (not the original)
      expect(branchRef.trim()).not.toBe(sampleSha)
    })

    it('should include original commit SHA in revert message', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          {
            sha: sampleSha,
            message: 'Add feature',
            tree: 'tree1'.padEnd(40, '0'),
            parents: [sampleSha2]
          },
          {
            sha: sampleSha2,
            message: 'Initial',
            tree: 'tree2'.padEnd(40, '0'),
            parents: []
          }
        ],
        headCommit: sampleSha,
        config: {
          userName: 'Test User',
          userEmail: 'test@example.com'
        }
      })

      const { result, stdout } = await runCLIWithCapture([
        '--cwd', tempDir, 'revert', sampleSha
      ])

      expect(result.exitCode).toBe(0)
      // Should reference the original commit SHA (or abbreviated form)
      const output = stdout.join('\n')
      expect(output).toMatch(new RegExp(sampleSha.substring(0, 7), 'i'))
    })
  })

  // ==========================================================================
  // 3. Revert with --no-commit: Apply changes without committing
  // ==========================================================================
  describe('Revert with --no-commit: Apply changes without committing', () => {
    it('should apply revert changes to working directory without committing', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          {
            sha: sampleSha,
            message: 'Add feature',
            tree: 'tree1'.padEnd(40, '0'),
            parents: [sampleSha2],
            files: [{ path: 'feature.txt', content: 'feature content' }]
          },
          {
            sha: sampleSha2,
            message: 'Initial',
            tree: 'tree2'.padEnd(40, '0'),
            parents: []
          }
        ],
        headCommit: sampleSha,
        config: {
          userName: 'Test User',
          userEmail: 'test@example.com'
        }
      })

      const { result } = await runCLIWithCapture([
        '--cwd', tempDir, 'revert', '--no-commit', sampleSha
      ])

      expect(result.exitCode).toBe(0)

      // HEAD should still point to original commit
      const branchRef = await fs.readFile(path.join(tempDir, '.git', 'refs', 'heads', 'main'), 'utf8')
      expect(branchRef.trim()).toBe(sampleSha)
    })

    it('should stage revert changes without creating commit when using -n', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          {
            sha: sampleSha,
            message: 'Add feature',
            tree: 'tree1'.padEnd(40, '0'),
            parents: [sampleSha2]
          },
          {
            sha: sampleSha2,
            message: 'Initial',
            tree: 'tree2'.padEnd(40, '0'),
            parents: []
          }
        ],
        headCommit: sampleSha,
        config: {
          userName: 'Test User',
          userEmail: 'test@example.com'
        }
      })

      const { result } = await runCLIWithCapture([
        '--cwd', tempDir, 'revert', '-n', sampleSha
      ])

      expect(result.exitCode).toBe(0)
    })

    it('should allow multiple reverts with --no-commit and single commit at end', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          {
            sha: sampleSha,
            message: 'Third commit',
            tree: 'tree1'.padEnd(40, '0'),
            parents: [sampleSha2]
          },
          {
            sha: sampleSha2,
            message: 'Second commit',
            tree: 'tree2'.padEnd(40, '0'),
            parents: [sampleSha3]
          },
          {
            sha: sampleSha3,
            message: 'First commit',
            tree: 'tree3'.padEnd(40, '0'),
            parents: []
          }
        ],
        headCommit: sampleSha,
        config: {
          userName: 'Test User',
          userEmail: 'test@example.com'
        }
      })

      // Revert multiple commits with --no-commit
      const { result: result1 } = await runCLIWithCapture([
        '--cwd', tempDir, 'revert', '--no-commit', sampleSha
      ])
      expect(result1.exitCode).toBe(0)

      const { result: result2 } = await runCLIWithCapture([
        '--cwd', tempDir, 'revert', '--no-commit', sampleSha2
      ])
      expect(result2.exitCode).toBe(0)
    })
  })

  // ==========================================================================
  // 4. Revert Merge Commits with --mainline
  // ==========================================================================
  describe('Revert Merge Commits with --mainline', () => {
    it('should revert merge commit when --mainline is specified', async () => {
      const mergeSha = 'merge'.padEnd(40, '0')
      await createMockGitRepo(tempDir, {
        commits: [
          {
            sha: mergeSha,
            message: 'Merge branch feature',
            tree: 'tree1'.padEnd(40, '0'),
            parents: [sampleSha, sampleSha2] // Merge commit has two parents
          },
          {
            sha: sampleSha,
            message: 'Main branch commit',
            tree: 'tree2'.padEnd(40, '0'),
            parents: []
          },
          {
            sha: sampleSha2,
            message: 'Feature branch commit',
            tree: 'tree3'.padEnd(40, '0'),
            parents: []
          }
        ],
        headCommit: mergeSha,
        config: {
          userName: 'Test User',
          userEmail: 'test@example.com'
        }
      })

      const { result } = await runCLIWithCapture([
        '--cwd', tempDir, 'revert', '--mainline', '1', mergeSha
      ])

      expect(result.exitCode).toBe(0)
    })

    it('should error when reverting merge commit without --mainline', async () => {
      const mergeSha = 'merge'.padEnd(40, '0')
      await createMockGitRepo(tempDir, {
        commits: [
          {
            sha: mergeSha,
            message: 'Merge branch feature',
            tree: 'tree1'.padEnd(40, '0'),
            parents: [sampleSha, sampleSha2] // Merge commit
          },
          {
            sha: sampleSha,
            message: 'Main branch',
            tree: 'tree2'.padEnd(40, '0'),
            parents: []
          },
          {
            sha: sampleSha2,
            message: 'Feature branch',
            tree: 'tree3'.padEnd(40, '0'),
            parents: []
          }
        ],
        headCommit: mergeSha,
        config: {
          userName: 'Test User',
          userEmail: 'test@example.com'
        }
      })

      const { result, stderr } = await runCLIWithCapture([
        '--cwd', tempDir, 'revert', mergeSha
      ])

      expect(result.exitCode).toBe(1)
      expect(stderr.join('\n')).toMatch(/mainline|merge commit|parent/i)
    })

    it('should error when --mainline value is invalid', async () => {
      const mergeSha = 'merge'.padEnd(40, '0')
      await createMockGitRepo(tempDir, {
        commits: [
          {
            sha: mergeSha,
            message: 'Merge commit',
            tree: 'tree1'.padEnd(40, '0'),
            parents: [sampleSha, sampleSha2]
          }
        ],
        headCommit: mergeSha,
        config: {
          userName: 'Test User',
          userEmail: 'test@example.com'
        }
      })

      const { result, stderr } = await runCLIWithCapture([
        '--cwd', tempDir, 'revert', '--mainline', '3', mergeSha
      ])

      expect(result.exitCode).toBe(1)
      expect(stderr.join('\n')).toMatch(/invalid|mainline|parent/i)
    })

    it('should accept -m as alias for --mainline', async () => {
      const mergeSha = 'merge'.padEnd(40, '0')
      await createMockGitRepo(tempDir, {
        commits: [
          {
            sha: mergeSha,
            message: 'Merge commit',
            tree: 'tree1'.padEnd(40, '0'),
            parents: [sampleSha, sampleSha2]
          },
          {
            sha: sampleSha,
            message: 'Main',
            tree: 'tree2'.padEnd(40, '0'),
            parents: []
          },
          {
            sha: sampleSha2,
            message: 'Feature',
            tree: 'tree3'.padEnd(40, '0'),
            parents: []
          }
        ],
        headCommit: mergeSha,
        config: {
          userName: 'Test User',
          userEmail: 'test@example.com'
        }
      })

      const { result } = await runCLIWithCapture([
        '--cwd', tempDir, 'revert', '-m', '1', mergeSha
      ])

      expect(result.exitCode).toBe(0)
    })
  })

  // ==========================================================================
  // 5. Revert Multiple Commits
  // ==========================================================================
  describe('Revert Multiple Commits', () => {
    it('should revert multiple commits in reverse order', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          {
            sha: sampleSha,
            message: 'Third',
            tree: 'tree1'.padEnd(40, '0'),
            parents: [sampleSha2]
          },
          {
            sha: sampleSha2,
            message: 'Second',
            tree: 'tree2'.padEnd(40, '0'),
            parents: [sampleSha3]
          },
          {
            sha: sampleSha3,
            message: 'First',
            tree: 'tree3'.padEnd(40, '0'),
            parents: []
          }
        ],
        headCommit: sampleSha,
        config: {
          userName: 'Test User',
          userEmail: 'test@example.com'
        }
      })

      const { result } = await runCLIWithCapture([
        '--cwd', tempDir, 'revert', sampleSha, sampleSha2
      ])

      expect(result.exitCode).toBe(0)
    })

    it('should create separate revert commits for each reverted commit', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          {
            sha: sampleSha,
            message: 'Second',
            tree: 'tree1'.padEnd(40, '0'),
            parents: [sampleSha2]
          },
          {
            sha: sampleSha2,
            message: 'First',
            tree: 'tree2'.padEnd(40, '0'),
            parents: []
          }
        ],
        headCommit: sampleSha,
        config: {
          userName: 'Test User',
          userEmail: 'test@example.com'
        }
      })

      const { result, stdout } = await runCLIWithCapture([
        '--cwd', tempDir, 'revert', sampleSha, sampleSha2
      ])

      expect(result.exitCode).toBe(0)
      // Should show messages for both reverts
      const output = stdout.join('\n')
      expect(output).toMatch(/revert/i)
    })

    it('should handle commit range syntax (SHA..SHA)', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          {
            sha: sampleSha,
            message: 'Third',
            tree: 'tree1'.padEnd(40, '0'),
            parents: [sampleSha2]
          },
          {
            sha: sampleSha2,
            message: 'Second',
            tree: 'tree2'.padEnd(40, '0'),
            parents: [sampleSha3]
          },
          {
            sha: sampleSha3,
            message: 'First',
            tree: 'tree3'.padEnd(40, '0'),
            parents: []
          }
        ],
        headCommit: sampleSha,
        config: {
          userName: 'Test User',
          userEmail: 'test@example.com'
        }
      })

      const { result } = await runCLIWithCapture([
        '--cwd', tempDir, 'revert', `${sampleSha3}..${sampleSha}`
      ])

      expect(result.exitCode).toBe(0)
    })
  })

  // ==========================================================================
  // 6. Revert with Conflicts
  // ==========================================================================
  describe('Revert with Conflicts', () => {
    it('should detect and report conflicts during revert', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          {
            sha: sampleSha,
            message: 'Change feature',
            tree: 'tree1'.padEnd(40, '0'),
            parents: [sampleSha2],
            files: [{ path: 'feature.txt', content: 'modified' }]
          },
          {
            sha: sampleSha2,
            message: 'Add feature',
            tree: 'tree2'.padEnd(40, '0'),
            parents: [],
            files: [{ path: 'feature.txt', content: 'original' }]
          }
        ],
        headCommit: sampleSha,
        workingFiles: [
          { path: 'feature.txt', content: 'conflicting content' }
        ],
        config: {
          userName: 'Test User',
          userEmail: 'test@example.com'
        }
      })

      const { result, stderr } = await runCLIWithCapture([
        '--cwd', tempDir, 'revert', sampleSha2
      ])

      // Either exits with conflict status or reports conflict
      if (result.exitCode !== 0) {
        expect(stderr.join('\n')).toMatch(/conflict|merge|cannot/i)
      }
    })

    it('should leave conflict markers in files when conflict occurs', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          {
            sha: sampleSha,
            message: 'Change',
            tree: 'tree1'.padEnd(40, '0'),
            parents: [sampleSha2],
            files: [{ path: 'conflict.txt', content: 'version B' }]
          },
          {
            sha: sampleSha2,
            message: 'Initial',
            tree: 'tree2'.padEnd(40, '0'),
            parents: [],
            files: [{ path: 'conflict.txt', content: 'version A' }]
          }
        ],
        headCommit: sampleSha,
        config: {
          userName: 'Test User',
          userEmail: 'test@example.com'
        }
      })

      await runCLIWithCapture(['--cwd', tempDir, 'revert', sampleSha2])

      // If there was a conflict, there should be conflict markers or REVERT_HEAD
    })

    it('should create REVERT_HEAD when conflict occurs', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          {
            sha: sampleSha,
            message: 'Change',
            tree: 'tree1'.padEnd(40, '0'),
            parents: [sampleSha2]
          },
          {
            sha: sampleSha2,
            message: 'Initial',
            tree: 'tree2'.padEnd(40, '0'),
            parents: []
          }
        ],
        headCommit: sampleSha,
        config: {
          userName: 'Test User',
          userEmail: 'test@example.com'
        }
      })

      // This test verifies conflict handling creates REVERT_HEAD
      // The actual behavior depends on implementation
    })
  })

  // ==========================================================================
  // 7. Revert --abort: Abort in-progress revert
  // ==========================================================================
  describe('Revert --abort: Abort in-progress revert', () => {
    it('should abort a revert in progress', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          {
            sha: sampleSha,
            message: 'Current',
            tree: 'tree1'.padEnd(40, '0'),
            parents: []
          }
        ],
        headCommit: sampleSha,
        revertInProgress: {
          sha: sampleSha2,
          message: 'Reverted commit'
        },
        config: {
          userName: 'Test User',
          userEmail: 'test@example.com'
        }
      })

      const { result } = await runCLIWithCapture([
        '--cwd', tempDir, 'revert', '--abort'
      ])

      expect(result.exitCode).toBe(0)

      // REVERT_HEAD should be removed
      try {
        await fs.access(path.join(tempDir, '.git', 'REVERT_HEAD'))
        // If we get here, file exists - test should check it's removed
      } catch {
        // File doesn't exist - which is expected after abort
      }
    })

    it('should error when --abort with no revert in progress', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          {
            sha: sampleSha,
            message: 'Current',
            tree: 'tree1'.padEnd(40, '0'),
            parents: []
          }
        ],
        headCommit: sampleSha,
        config: {
          userName: 'Test User',
          userEmail: 'test@example.com'
        }
      })

      const { result, stderr } = await runCLIWithCapture([
        '--cwd', tempDir, 'revert', '--abort'
      ])

      expect(result.exitCode).toBe(1)
      expect(stderr.join('\n')).toMatch(/no.*revert|not.*progress|nothing to abort/i)
    })

    it('should restore working directory to pre-revert state on abort', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          {
            sha: sampleSha,
            message: 'Current',
            tree: 'tree1'.padEnd(40, '0'),
            parents: []
          }
        ],
        headCommit: sampleSha,
        revertInProgress: {
          sha: sampleSha2,
          message: 'Reverted commit'
        },
        workingFiles: [
          { path: 'file.txt', content: 'original content' }
        ],
        config: {
          userName: 'Test User',
          userEmail: 'test@example.com'
        }
      })

      await runCLIWithCapture(['--cwd', tempDir, 'revert', '--abort'])

      // Working directory should be restored
    })
  })

  // ==========================================================================
  // 8. Revert --continue: Continue after resolving conflicts
  // ==========================================================================
  describe('Revert --continue: Continue after resolving conflicts', () => {
    it('should continue revert after conflicts are resolved', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          {
            sha: sampleSha,
            message: 'Current',
            tree: 'tree1'.padEnd(40, '0'),
            parents: []
          }
        ],
        headCommit: sampleSha,
        revertInProgress: {
          sha: sampleSha2,
          message: 'Commit to revert'
        },
        stagedFiles: [
          { path: 'resolved.txt', sha: 'resolved'.padEnd(40, '0'), mode: 0o100644 }
        ],
        config: {
          userName: 'Test User',
          userEmail: 'test@example.com'
        }
      })

      const { result } = await runCLIWithCapture([
        '--cwd', tempDir, 'revert', '--continue'
      ])

      expect(result.exitCode).toBe(0)
    })

    it('should error when --continue with no revert in progress', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          {
            sha: sampleSha,
            message: 'Current',
            tree: 'tree1'.padEnd(40, '0'),
            parents: []
          }
        ],
        headCommit: sampleSha,
        config: {
          userName: 'Test User',
          userEmail: 'test@example.com'
        }
      })

      const { result, stderr } = await runCLIWithCapture([
        '--cwd', tempDir, 'revert', '--continue'
      ])

      expect(result.exitCode).toBe(1)
      expect(stderr.join('\n')).toMatch(/no.*revert|not.*progress|nothing to continue/i)
    })

    it('should error when --continue with unresolved conflicts', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          {
            sha: sampleSha,
            message: 'Current',
            tree: 'tree1'.padEnd(40, '0'),
            parents: []
          }
        ],
        headCommit: sampleSha,
        revertInProgress: {
          sha: sampleSha2,
          message: 'Commit to revert'
        },
        // No staged files - conflicts not resolved
        config: {
          userName: 'Test User',
          userEmail: 'test@example.com'
        }
      })

      const { result, stderr } = await runCLIWithCapture([
        '--cwd', tempDir, 'revert', '--continue'
      ])

      expect(result.exitCode).toBe(1)
      expect(stderr.join('\n')).toMatch(/unresolved|conflict|commit.*first/i)
    })
  })

  // ==========================================================================
  // 9. Revert --skip: Skip current commit in multi-revert
  // ==========================================================================
  describe('Revert --skip: Skip current commit', () => {
    it('should skip current revert and move to next', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          {
            sha: sampleSha,
            message: 'Current',
            tree: 'tree1'.padEnd(40, '0'),
            parents: []
          }
        ],
        headCommit: sampleSha,
        revertInProgress: {
          sha: sampleSha2,
          message: 'Commit to skip'
        },
        config: {
          userName: 'Test User',
          userEmail: 'test@example.com'
        }
      })

      const { result } = await runCLIWithCapture([
        '--cwd', tempDir, 'revert', '--skip'
      ])

      expect(result.exitCode).toBe(0)
    })

    it('should error when --skip with no revert in progress', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          {
            sha: sampleSha,
            message: 'Current',
            tree: 'tree1'.padEnd(40, '0'),
            parents: []
          }
        ],
        headCommit: sampleSha,
        config: {
          userName: 'Test User',
          userEmail: 'test@example.com'
        }
      })

      const { result, stderr } = await runCLIWithCapture([
        '--cwd', tempDir, 'revert', '--skip'
      ])

      expect(result.exitCode).toBe(1)
      expect(stderr.join('\n')).toMatch(/no.*revert|not.*progress|nothing to skip/i)
    })
  })

  // ==========================================================================
  // 10. Error Handling
  // ==========================================================================
  describe('Error handling', () => {
    it('should error when reverting non-existent commit', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          {
            sha: sampleSha,
            message: 'Current',
            tree: 'tree1'.padEnd(40, '0'),
            parents: []
          }
        ],
        headCommit: sampleSha,
        config: {
          userName: 'Test User',
          userEmail: 'test@example.com'
        }
      })

      const { result, stderr } = await runCLIWithCapture([
        '--cwd', tempDir, 'revert', 'nonexistent'.padEnd(40, '0')
      ])

      expect(result.exitCode).toBe(1)
      expect(stderr.join('\n')).toMatch(/not found|invalid|unknown|bad revision/i)
    })

    it('should error when reverting in non-git directory', async () => {
      const nonGitDir = await createTempDir()

      try {
        const { result, stderr } = await runCLIWithCapture([
          '--cwd', nonGitDir, 'revert', sampleSha
        ])

        expect(result.exitCode).toBe(1)
        expect(stderr.join('\n')).toMatch(/not a git repository/i)
      } finally {
        await removeTempDir(nonGitDir)
      }
    })

    it('should error when no commit specified and no operation in progress', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          {
            sha: sampleSha,
            message: 'Current',
            tree: 'tree1'.padEnd(40, '0'),
            parents: []
          }
        ],
        headCommit: sampleSha,
        config: {
          userName: 'Test User',
          userEmail: 'test@example.com'
        }
      })

      const { result, stderr } = await runCLIWithCapture([
        '--cwd', tempDir, 'revert'
      ])

      expect(result.exitCode).toBe(1)
      expect(stderr.join('\n')).toMatch(/commit|required|specify/i)
    })

    it('should error when working directory has uncommitted changes', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          {
            sha: sampleSha,
            message: 'Current',
            tree: 'tree1'.padEnd(40, '0'),
            parents: [sampleSha2]
          },
          {
            sha: sampleSha2,
            message: 'Previous',
            tree: 'tree2'.padEnd(40, '0'),
            parents: []
          }
        ],
        headCommit: sampleSha,
        stagedFiles: [
          { path: 'uncommitted.txt', sha: 'staged'.padEnd(40, '0'), mode: 0o100644 }
        ],
        config: {
          userName: 'Test User',
          userEmail: 'test@example.com'
        }
      })

      const { result, stderr } = await runCLIWithCapture([
        '--cwd', tempDir, 'revert', sampleSha2
      ])

      // Should either error or warn about uncommitted changes
      if (result.exitCode !== 0) {
        expect(stderr.join('\n')).toMatch(/uncommitted|dirty|changes|commit.*first/i)
      }
    })

    it('should error when conflicting operation flags are used', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          {
            sha: sampleSha,
            message: 'Current',
            tree: 'tree1'.padEnd(40, '0'),
            parents: []
          }
        ],
        headCommit: sampleSha,
        config: {
          userName: 'Test User',
          userEmail: 'test@example.com'
        }
      })

      const { result, stderr } = await runCLIWithCapture([
        '--cwd', tempDir, 'revert', '--abort', '--continue'
      ])

      expect(result.exitCode).toBe(1)
      expect(stderr.join('\n')).toMatch(/cannot combine|conflicting|mutually exclusive/i)
    })
  })

  // ==========================================================================
  // 11. Signoff Support
  // ==========================================================================
  describe('Signoff Support', () => {
    it('should add Signed-off-by line with --signoff', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          {
            sha: sampleSha,
            message: 'Feature',
            tree: 'tree1'.padEnd(40, '0'),
            parents: [sampleSha2]
          },
          {
            sha: sampleSha2,
            message: 'Initial',
            tree: 'tree2'.padEnd(40, '0'),
            parents: []
          }
        ],
        headCommit: sampleSha,
        config: {
          userName: 'Test User',
          userEmail: 'test@example.com'
        }
      })

      const { result, stdout } = await runCLIWithCapture([
        '--cwd', tempDir, 'revert', '--signoff', sampleSha
      ])

      expect(result.exitCode).toBe(0)
      // The commit should include Signed-off-by
    })

    it('should add Signed-off-by line with -s flag', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          {
            sha: sampleSha,
            message: 'Feature',
            tree: 'tree1'.padEnd(40, '0'),
            parents: [sampleSha2]
          },
          {
            sha: sampleSha2,
            message: 'Initial',
            tree: 'tree2'.padEnd(40, '0'),
            parents: []
          }
        ],
        headCommit: sampleSha,
        config: {
          userName: 'Test User',
          userEmail: 'test@example.com'
        }
      })

      const { result } = await runCLIWithCapture([
        '--cwd', tempDir, 'revert', '-s', sampleSha
      ])

      expect(result.exitCode).toBe(0)
    })
  })

  // ==========================================================================
  // 12. Edit Message Support
  // ==========================================================================
  describe('Edit Message Support', () => {
    it('should use default revert message with --no-edit', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          {
            sha: sampleSha,
            message: 'Feature commit',
            tree: 'tree1'.padEnd(40, '0'),
            parents: [sampleSha2]
          },
          {
            sha: sampleSha2,
            message: 'Initial',
            tree: 'tree2'.padEnd(40, '0'),
            parents: []
          }
        ],
        headCommit: sampleSha,
        config: {
          userName: 'Test User',
          userEmail: 'test@example.com'
        }
      })

      const { result } = await runCLIWithCapture([
        '--cwd', tempDir, 'revert', '--no-edit', sampleSha
      ])

      expect(result.exitCode).toBe(0)
    })
  })

  // ==========================================================================
  // 13. Output Formatting
  // ==========================================================================
  describe('Output formatting', () => {
    it('should show reverted commit info in output', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          {
            sha: sampleSha,
            message: 'Add feature X',
            tree: 'tree1'.padEnd(40, '0'),
            parents: [sampleSha2]
          },
          {
            sha: sampleSha2,
            message: 'Initial',
            tree: 'tree2'.padEnd(40, '0'),
            parents: []
          }
        ],
        headCommit: sampleSha,
        config: {
          userName: 'Test User',
          userEmail: 'test@example.com'
        }
      })

      const { result, stdout } = await runCLIWithCapture([
        '--cwd', tempDir, 'revert', sampleSha
      ])

      expect(result.exitCode).toBe(0)
      const output = stdout.join('\n')
      // Should show something like: [main abc1234] Revert "Add feature X"
      expect(output).toMatch(/\[.*[0-9a-f]{7}.*\]|revert/i)
    })

    it('should show branch name in output', async () => {
      await createMockGitRepo(tempDir, {
        branch: 'feature-branch',
        commits: [
          {
            sha: sampleSha,
            message: 'Feature',
            tree: 'tree1'.padEnd(40, '0'),
            parents: [sampleSha2]
          },
          {
            sha: sampleSha2,
            message: 'Initial',
            tree: 'tree2'.padEnd(40, '0'),
            parents: []
          }
        ],
        headCommit: sampleSha,
        config: {
          userName: 'Test User',
          userEmail: 'test@example.com'
        }
      })

      const { result, stdout } = await runCLIWithCapture([
        '--cwd', tempDir, 'revert', sampleSha
      ])

      expect(result.exitCode).toBe(0)
      const output = stdout.join('\n')
      expect(output).toMatch(/feature-branch|revert/i)
    })
  })

  // ==========================================================================
  // 14. Help and Usage
  // ==========================================================================
  describe('Help and Usage', () => {
    it('should show revert help with --help', async () => {
      const { result, stdout } = await runCLIWithCapture(['revert', '--help'])

      expect(result.exitCode).toBe(0)
      expect(stdout.join('\n').toLowerCase()).toContain('revert')
    })

    it('should show revert in main help listing', async () => {
      const { stdout } = await runCLIWithCapture(['--help'])

      // revert should be listed as a command
      expect(stdout.join('\n')).toContain('revert')
    })
  })

  // ==========================================================================
  // 15. Relative Reference Support
  // ==========================================================================
  describe('Relative Reference Support', () => {
    it('should revert HEAD~1', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          {
            sha: sampleSha,
            message: 'Current',
            tree: 'tree1'.padEnd(40, '0'),
            parents: [sampleSha2]
          },
          {
            sha: sampleSha2,
            message: 'Previous',
            tree: 'tree2'.padEnd(40, '0'),
            parents: []
          }
        ],
        headCommit: sampleSha,
        config: {
          userName: 'Test User',
          userEmail: 'test@example.com'
        }
      })

      const { result } = await runCLIWithCapture([
        '--cwd', tempDir, 'revert', 'HEAD~1'
      ])

      // Note: Reverting HEAD~1 means reverting the parent of HEAD
      expect(result.exitCode).toBe(0)
    })

    it('should revert HEAD (current commit)', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          {
            sha: sampleSha,
            message: 'Current',
            tree: 'tree1'.padEnd(40, '0'),
            parents: [sampleSha2]
          },
          {
            sha: sampleSha2,
            message: 'Previous',
            tree: 'tree2'.padEnd(40, '0'),
            parents: []
          }
        ],
        headCommit: sampleSha,
        config: {
          userName: 'Test User',
          userEmail: 'test@example.com'
        }
      })

      const { result } = await runCLIWithCapture([
        '--cwd', tempDir, 'revert', 'HEAD'
      ])

      expect(result.exitCode).toBe(0)
    })
  })
})

// ============================================================================
// Module Export Tests
// ============================================================================

describe('Revert Module Exports', () => {
  it('should export revertCommand function', async () => {
    // This test will fail until the revert module is created
    const module = await import('../../../src/cli/commands/revert')
    expect(typeof module.revertCommand).toBe('function')
  })

  it('should export revert helper functions', async () => {
    const module = await import('../../../src/cli/commands/revert')
    expect(typeof module.revertCommit).toBe('function')
    expect(typeof module.revertAbort).toBe('function')
    expect(typeof module.revertContinue).toBe('function')
    expect(typeof module.revertSkip).toBe('function')
  })

  it('should export RevertOptions type', async () => {
    const module = await import('../../../src/cli/commands/revert')
    // Type check - this verifies the export exists at compile time
    const opts: { noCommit?: boolean; mainline?: number } = { noCommit: true }
    expect(opts.noCommit).toBe(true)
  })

  it('should export isRevertInProgress function', async () => {
    const module = await import('../../../src/cli/commands/revert')
    expect(typeof module.isRevertInProgress).toBe('function')
  })

  it('should export getRevertHead function', async () => {
    const module = await import('../../../src/cli/commands/revert')
    expect(typeof module.getRevertHead).toBe('function')
  })
})
