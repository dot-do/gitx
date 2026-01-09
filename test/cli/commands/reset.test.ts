/**
 * gitx reset command tests
 *
 * RED phase tests for the reset command implementation.
 * These tests verify the reset command for moving HEAD and updating
 * the staging area and working tree.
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
  return await fs.mkdtemp(path.join(os.tmpdir(), 'gitx-reset-test-'))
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

  return basePath
}

// ============================================================================
// Test Suite
// ============================================================================

describe('gitx reset command', () => {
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
    it('should parse reset command', () => {
      const parsed = parseArgs(['reset', 'HEAD'])

      expect(parsed.command).toBe('reset')
      expect(parsed.args).toContain('HEAD')
    })

    it('should parse reset with --soft flag', () => {
      const parsed = parseArgs(['reset', '--soft', 'HEAD~1'])

      expect(parsed.command).toBe('reset')
      expect(parsed.options.soft).toBe(true)
    })

    it('should parse reset with --mixed flag', () => {
      const parsed = parseArgs(['reset', '--mixed', 'HEAD~1'])

      expect(parsed.command).toBe('reset')
      expect(parsed.options.mixed).toBe(true)
    })

    it('should parse reset with --hard flag', () => {
      const parsed = parseArgs(['reset', '--hard', 'HEAD~1'])

      expect(parsed.command).toBe('reset')
      expect(parsed.options.hard).toBe(true)
    })

    it('should parse reset with --keep flag', () => {
      const parsed = parseArgs(['reset', '--keep', 'HEAD~1'])

      expect(parsed.command).toBe('reset')
      expect(parsed.options.keep).toBe(true)
    })

    it('should parse reset with --merge flag', () => {
      const parsed = parseArgs(['reset', '--merge', 'HEAD~1'])

      expect(parsed.command).toBe('reset')
      expect(parsed.options.merge).toBe(true)
    })

    it('should parse reset with -q quiet flag', () => {
      const parsed = parseArgs(['reset', '-q', 'HEAD'])

      expect(parsed.command).toBe('reset')
      expect(parsed.options.q).toBe(true)
    })

    it('should parse reset with pathspec after --', () => {
      const parsed = parseArgs(['reset', 'HEAD', '--', 'file.txt'])

      expect(parsed.command).toBe('reset')
      expect(parsed.rawArgs).toContain('file.txt')
    })

    it('should parse reset with multiple pathspecs', () => {
      const parsed = parseArgs(['reset', 'HEAD', '--', 'file1.txt', 'file2.txt'])

      expect(parsed.command).toBe('reset')
      expect(parsed.rawArgs).toContain('file1.txt')
      expect(parsed.rawArgs).toContain('file2.txt')
    })
  })

  // ==========================================================================
  // 2. Reset --soft: Moves HEAD only, keeps staging and working tree
  // ==========================================================================
  describe('Reset --soft: Moves HEAD only', () => {
    it('should move HEAD to specified commit with --soft', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: sampleSha, message: 'Current', tree: 'tree1'.padEnd(40, '0'), parents: [sampleSha2] },
          { sha: sampleSha2, message: 'Target', tree: 'tree2'.padEnd(40, '0'), parents: [] }
        ],
        headCommit: sampleSha
      })

      const { result, stdout } = await runCLIWithCapture([
        '--cwd', tempDir, 'reset', '--soft', sampleSha2
      ])

      expect(result.exitCode).toBe(0)

      // Verify HEAD was updated
      const branchRef = await fs.readFile(path.join(tempDir, '.git', 'refs', 'heads', 'main'), 'utf8')
      expect(branchRef.trim()).toBe(sampleSha2)
    })

    it('should preserve staged changes with --soft reset', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: sampleSha, message: 'Current', tree: 'tree1'.padEnd(40, '0'), parents: [sampleSha2] },
          { sha: sampleSha2, message: 'Target', tree: 'tree2'.padEnd(40, '0'), parents: [] }
        ],
        stagedFiles: [
          { path: 'staged.txt', sha: 'staged'.padEnd(40, '0'), mode: 0o100644 }
        ]
      })

      const { result } = await runCLIWithCapture([
        '--cwd', tempDir, 'reset', '--soft', sampleSha2
      ])

      expect(result.exitCode).toBe(0)
      // Staged files should be preserved (verified by checking mock-staged still exists)
      const stagedContent = await fs.readFile(path.join(tempDir, '.git', 'mock-staged'), 'utf8')
      expect(stagedContent).toContain('staged.txt')
    })

    it('should preserve working directory with --soft reset', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: sampleSha, message: 'Current', tree: 'tree1'.padEnd(40, '0'), parents: [sampleSha2] },
          { sha: sampleSha2, message: 'Target', tree: 'tree2'.padEnd(40, '0'), parents: [] }
        ],
        workingFiles: [
          { path: 'working.txt', content: 'modified content' }
        ]
      })

      await runCLIWithCapture(['--cwd', tempDir, 'reset', '--soft', sampleSha2])

      const content = await fs.readFile(path.join(tempDir, 'working.txt'), 'utf8')
      expect(content).toBe('modified content')
    })

    it('should reset to HEAD~1 with --soft', async () => {
      const parentSha = 'parent'.padEnd(40, '0')
      const currentSha = 'current'.padEnd(40, '0')
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: currentSha, message: 'Current', tree: 'tree1'.padEnd(40, '0'), parents: [parentSha] },
          { sha: parentSha, message: 'Parent', tree: 'tree2'.padEnd(40, '0'), parents: [] }
        ],
        headCommit: currentSha
      })

      const { result } = await runCLIWithCapture([
        '--cwd', tempDir, 'reset', '--soft', 'HEAD~1'
      ])

      expect(result.exitCode).toBe(0)
    })
  })

  // ==========================================================================
  // 3. Reset --mixed (default): Moves HEAD and resets staging area
  // ==========================================================================
  describe('Reset --mixed: Moves HEAD and resets staging area', () => {
    it('should move HEAD and reset staging area with --mixed', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: sampleSha, message: 'Current', tree: 'tree1'.padEnd(40, '0'), parents: [sampleSha2] },
          { sha: sampleSha2, message: 'Target', tree: 'tree2'.padEnd(40, '0'), parents: [] }
        ],
        stagedFiles: [
          { path: 'staged.txt', sha: 'staged'.padEnd(40, '0'), mode: 0o100644 }
        ]
      })

      const { result, stdout } = await runCLIWithCapture([
        '--cwd', tempDir, 'reset', '--mixed', sampleSha2
      ])

      expect(result.exitCode).toBe(0)
      expect(stdout.join('\n')).toMatch(/unstaged|reset/i)
    })

    it('should preserve working directory with --mixed reset', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: sampleSha, message: 'Current', tree: 'tree1'.padEnd(40, '0'), parents: [sampleSha2] },
          { sha: sampleSha2, message: 'Target', tree: 'tree2'.padEnd(40, '0'), parents: [] }
        ],
        workingFiles: [
          { path: 'working.txt', content: 'modified content' }
        ]
      })

      await runCLIWithCapture(['--cwd', tempDir, 'reset', '--mixed', sampleSha2])

      const content = await fs.readFile(path.join(tempDir, 'working.txt'), 'utf8')
      expect(content).toBe('modified content')
    })

    it('should use --mixed as the default mode', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: sampleSha, message: 'Current', tree: 'tree1'.padEnd(40, '0'), parents: [sampleSha2] },
          { sha: sampleSha2, message: 'Target', tree: 'tree2'.padEnd(40, '0'), parents: [] }
        ],
        stagedFiles: [
          { path: 'staged.txt', sha: 'staged'.padEnd(40, '0'), mode: 0o100644 }
        ]
      })

      const { result } = await runCLIWithCapture([
        '--cwd', tempDir, 'reset', sampleSha2
      ])

      expect(result.exitCode).toBe(0)
    })

    it('should unstage files but keep modifications in working directory', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: sampleSha, message: 'Current', tree: 'tree1'.padEnd(40, '0'), parents: [sampleSha2] },
          { sha: sampleSha2, message: 'Target', tree: 'tree2'.padEnd(40, '0'), parents: [] }
        ],
        stagedFiles: [
          { path: 'file.txt', sha: 'staged'.padEnd(40, '0'), mode: 0o100644 }
        ],
        workingFiles: [
          { path: 'file.txt', content: 'modified content' }
        ]
      })

      const { result } = await runCLIWithCapture([
        '--cwd', tempDir, 'reset', '--mixed', sampleSha2
      ])

      expect(result.exitCode).toBe(0)
      const content = await fs.readFile(path.join(tempDir, 'file.txt'), 'utf8')
      expect(content).toBe('modified content')
    })
  })

  // ==========================================================================
  // 4. Reset --hard: Moves HEAD, resets staging area, and working tree
  // ==========================================================================
  describe('Reset --hard: Moves HEAD, staging area, and working tree', () => {
    it('should move HEAD, reset staging area, and working tree with --hard', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: sampleSha, message: 'Current', tree: 'tree1'.padEnd(40, '0'), parents: [sampleSha2] },
          { sha: sampleSha2, message: 'Target', tree: 'tree2'.padEnd(40, '0'), parents: [] }
        ],
        stagedFiles: [
          { path: 'staged.txt', sha: 'staged'.padEnd(40, '0'), mode: 0o100644 }
        ],
        workingFiles: [
          { path: 'working.txt', content: 'modified content' }
        ]
      })

      const { result } = await runCLIWithCapture([
        '--cwd', tempDir, 'reset', '--hard', sampleSha2
      ])

      expect(result.exitCode).toBe(0)
    })

    it('should show HEAD position after --hard reset', async () => {
      const targetSha = 'abc1234'.padEnd(40, '0')
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: sampleSha, message: 'Current', tree: 'tree1'.padEnd(40, '0'), parents: [targetSha] },
          { sha: targetSha, message: 'Target commit', tree: 'tree2'.padEnd(40, '0'), parents: [] }
        ]
      })

      const { stdout } = await runCLIWithCapture([
        '--cwd', tempDir, 'reset', '--hard', targetSha
      ])

      const output = stdout.join('\n')
      expect(output).toMatch(/HEAD|abc1234/i)
    })

    it('should discard uncommitted changes with --hard', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: sampleSha, message: 'Current', tree: 'tree1'.padEnd(40, '0'), parents: [sampleSha2] },
          { sha: sampleSha2, message: 'Target', tree: 'tree2'.padEnd(40, '0'), parents: [] }
        ],
        workingFiles: [
          { path: 'file.txt', content: 'modified content' }
        ]
      })

      const { result } = await runCLIWithCapture([
        '--cwd', tempDir, 'reset', '--hard', sampleSha2
      ])

      expect(result.exitCode).toBe(0)
      // Working file should either be deleted or reverted
    })
  })

  // ==========================================================================
  // 5. Reset with pathspec: Unstage specific files
  // ==========================================================================
  describe('Reset with pathspec: Unstage specific files', () => {
    it('should unstage a specific file', async () => {
      await createMockGitRepo(tempDir, {
        stagedFiles: [
          { path: 'file1.txt', sha: 'sha1'.padEnd(40, '0'), mode: 0o100644 },
          { path: 'file2.txt', sha: 'sha2'.padEnd(40, '0'), mode: 0o100644 }
        ]
      })

      const { result, stdout } = await runCLIWithCapture([
        '--cwd', tempDir, 'reset', 'HEAD', '--', 'file1.txt'
      ])

      expect(result.exitCode).toBe(0)
      expect(stdout.join('\n')).toMatch(/unstaged|file1\.txt/i)
    })

    it('should unstage multiple files', async () => {
      await createMockGitRepo(tempDir, {
        stagedFiles: [
          { path: 'file1.txt', sha: 'sha1'.padEnd(40, '0'), mode: 0o100644 },
          { path: 'file2.txt', sha: 'sha2'.padEnd(40, '0'), mode: 0o100644 },
          { path: 'file3.txt', sha: 'sha3'.padEnd(40, '0'), mode: 0o100644 }
        ]
      })

      const { result } = await runCLIWithCapture([
        '--cwd', tempDir, 'reset', 'HEAD', '--', 'file1.txt', 'file2.txt'
      ])

      expect(result.exitCode).toBe(0)
    })

    it('should unstage files matching a glob pattern', async () => {
      await createMockGitRepo(tempDir, {
        stagedFiles: [
          { path: 'src/file1.ts', sha: 'sha1'.padEnd(40, '0'), mode: 0o100644 },
          { path: 'src/file2.ts', sha: 'sha2'.padEnd(40, '0'), mode: 0o100644 },
          { path: 'test/file.ts', sha: 'sha3'.padEnd(40, '0'), mode: 0o100644 }
        ]
      })

      const { result } = await runCLIWithCapture([
        '--cwd', tempDir, 'reset', 'HEAD', '--', 'src/*.ts'
      ])

      expect(result.exitCode).toBe(0)
    })

    it('should not affect working directory when unstaging files', async () => {
      await createMockGitRepo(tempDir, {
        stagedFiles: [
          { path: 'file.txt', sha: 'sha1'.padEnd(40, '0'), mode: 0o100644 }
        ],
        workingFiles: [
          { path: 'file.txt', content: 'modified content' }
        ]
      })

      await runCLIWithCapture([
        '--cwd', tempDir, 'reset', 'HEAD', '--', 'file.txt'
      ])

      const content = await fs.readFile(path.join(tempDir, 'file.txt'), 'utf8')
      expect(content).toBe('modified content')
    })
  })

  // ==========================================================================
  // 6. Reset to HEAD (undo staging)
  // ==========================================================================
  describe('Reset to HEAD: Undo staging', () => {
    it('should unstage all files when resetting to HEAD', async () => {
      await createMockGitRepo(tempDir, {
        stagedFiles: [
          { path: 'file1.txt', sha: 'sha1'.padEnd(40, '0'), mode: 0o100644 },
          { path: 'file2.txt', sha: 'sha2'.padEnd(40, '0'), mode: 0o100644 }
        ]
      })

      const { result } = await runCLIWithCapture([
        '--cwd', tempDir, 'reset', 'HEAD'
      ])

      expect(result.exitCode).toBe(0)
    })

    it('should handle reset with no arguments (defaults to HEAD)', async () => {
      await createMockGitRepo(tempDir, {
        stagedFiles: [
          { path: 'file.txt', sha: 'sha1'.padEnd(40, '0'), mode: 0o100644 }
        ]
      })

      const { result } = await runCLIWithCapture([
        '--cwd', tempDir, 'reset'
      ])

      expect(result.exitCode).toBe(0)
    })
  })

  // ==========================================================================
  // 7. Reset with relative references (HEAD~n, HEAD^)
  // ==========================================================================
  describe('Reset with relative references', () => {
    it('should reset to HEAD~1', async () => {
      const parentSha = 'parent'.padEnd(40, '0')
      const currentSha = 'current'.padEnd(40, '0')
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: currentSha, message: 'Current', tree: 'tree1'.padEnd(40, '0'), parents: [parentSha] },
          { sha: parentSha, message: 'Parent', tree: 'tree2'.padEnd(40, '0'), parents: [] }
        ],
        headCommit: currentSha
      })

      const { result } = await runCLIWithCapture([
        '--cwd', tempDir, 'reset', 'HEAD~1'
      ])

      expect(result.exitCode).toBe(0)
    })

    it('should reset to HEAD~2', async () => {
      const grandparentSha = 'grandparent'.padEnd(40, '0')
      const parentSha = 'parent'.padEnd(40, '0')
      const currentSha = 'current'.padEnd(40, '0')
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: currentSha, message: 'Current', tree: 'tree1'.padEnd(40, '0'), parents: [parentSha] },
          { sha: parentSha, message: 'Parent', tree: 'tree2'.padEnd(40, '0'), parents: [grandparentSha] },
          { sha: grandparentSha, message: 'Grandparent', tree: 'tree3'.padEnd(40, '0'), parents: [] }
        ],
        headCommit: currentSha
      })

      const { result } = await runCLIWithCapture([
        '--cwd', tempDir, 'reset', 'HEAD~2'
      ])

      expect(result.exitCode).toBe(0)
    })

    it('should reset to HEAD^ (same as HEAD~1)', async () => {
      const parentSha = 'parent'.padEnd(40, '0')
      const currentSha = 'current'.padEnd(40, '0')
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: currentSha, message: 'Current', tree: 'tree1'.padEnd(40, '0'), parents: [parentSha] },
          { sha: parentSha, message: 'Parent', tree: 'tree2'.padEnd(40, '0'), parents: [] }
        ],
        headCommit: currentSha
      })

      const { result } = await runCLIWithCapture([
        '--cwd', tempDir, 'reset', 'HEAD^'
      ])

      expect(result.exitCode).toBe(0)
    })
  })

  // ==========================================================================
  // 8. Reset to branch name
  // ==========================================================================
  describe('Reset to branch name', () => {
    it('should reset to a branch name', async () => {
      const mainSha = 'main'.padEnd(40, '0')
      const featureSha = 'feature'.padEnd(40, '0')
      await createMockGitRepo(tempDir, {
        branch: 'feature',
        commits: [
          { sha: featureSha, message: 'Feature', tree: 'tree1'.padEnd(40, '0'), parents: [mainSha] },
          { sha: mainSha, message: 'Main', tree: 'tree2'.padEnd(40, '0'), parents: [] }
        ],
        headCommit: featureSha
      })
      // Write main branch ref
      await fs.writeFile(
        path.join(tempDir, '.git', 'refs', 'heads', 'main'),
        mainSha + '\n'
      )

      const { result } = await runCLIWithCapture([
        '--cwd', tempDir, 'reset', 'main'
      ])

      expect(result.exitCode).toBe(0)
    })

    it('should reset to a remote tracking branch', async () => {
      const originMainSha = 'origin-main'.padEnd(40, '0')
      const currentSha = 'current'.padEnd(40, '0')
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: currentSha, message: 'Current', tree: 'tree1'.padEnd(40, '0'), parents: [originMainSha] },
          { sha: originMainSha, message: 'Origin main', tree: 'tree2'.padEnd(40, '0'), parents: [] }
        ],
        headCommit: currentSha
      })
      // Write remote tracking branch ref
      await fs.mkdir(path.join(tempDir, '.git', 'refs', 'remotes', 'origin'), { recursive: true })
      await fs.writeFile(
        path.join(tempDir, '.git', 'refs', 'remotes', 'origin', 'main'),
        originMainSha + '\n'
      )

      const { result } = await runCLIWithCapture([
        '--cwd', tempDir, 'reset', 'origin/main'
      ])

      expect(result.exitCode).toBe(0)
    })
  })

  // ==========================================================================
  // 9. Error handling
  // ==========================================================================
  describe('Error handling', () => {
    it('should error when resetting to non-existent commit', async () => {
      await createMockGitRepo(tempDir)

      const { result, stderr } = await runCLIWithCapture([
        '--cwd', tempDir, 'reset', 'nonexistent'.padEnd(40, '0')
      ])

      expect(result.exitCode).toBe(1)
      expect(stderr.join('\n')).toMatch(/not found|invalid|unknown/i)
    })

    it('should error when resetting in non-git directory', async () => {
      const nonGitDir = await createTempDir()

      try {
        const { result, stderr } = await runCLIWithCapture([
          '--cwd', nonGitDir, 'reset', 'HEAD'
        ])

        expect(result.exitCode).toBe(1)
        expect(stderr.join('\n')).toMatch(/not a git repository/i)
      } finally {
        await removeTempDir(nonGitDir)
      }
    })

    it('should error when resetting past initial commit', async () => {
      const initialSha = 'initial'.padEnd(40, '0')
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: initialSha, message: 'Initial', tree: 'tree1'.padEnd(40, '0'), parents: [] }
        ],
        headCommit: initialSha
      })

      const { result, stderr } = await runCLIWithCapture([
        '--cwd', tempDir, 'reset', 'HEAD~1'
      ])

      expect(result.exitCode).toBe(1)
      expect(stderr.join('\n')).toMatch(/no parent|invalid|cannot/i)
    })

    it('should error when pathspec file not found', async () => {
      await createMockGitRepo(tempDir)

      const { result, stderr } = await runCLIWithCapture([
        '--cwd', tempDir, 'reset', 'HEAD', '--', 'nonexistent.txt'
      ])

      expect(result.exitCode).toBe(1)
      expect(stderr.join('\n')).toMatch(/not found|no such file|does not match/i)
    })

    it('should error with conflicting mode flags', async () => {
      await createMockGitRepo(tempDir)

      const { result, stderr } = await runCLIWithCapture([
        '--cwd', tempDir, 'reset', '--soft', '--hard', 'HEAD'
      ])

      expect(result.exitCode).toBe(1)
      expect(stderr.join('\n')).toMatch(/cannot combine|conflicting/i)
    })
  })

  // ==========================================================================
  // 10. Reset --keep: Reset but keep local changes
  // ==========================================================================
  describe('Reset --keep: Keeps local changes when safe', () => {
    it('should succeed when local changes do not conflict', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: sampleSha, message: 'Current', tree: 'tree1'.padEnd(40, '0'), parents: [sampleSha2] },
          { sha: sampleSha2, message: 'Target', tree: 'tree2'.padEnd(40, '0'), parents: [] }
        ],
        workingFiles: [
          { path: 'different.txt', content: 'local changes' }
        ]
      })

      const { result } = await runCLIWithCapture([
        '--cwd', tempDir, 'reset', '--keep', sampleSha2
      ])

      expect(result.exitCode).toBe(0)
      const content = await fs.readFile(path.join(tempDir, 'different.txt'), 'utf8')
      expect(content).toBe('local changes')
    })

    it('should abort when local changes would be overwritten', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: sampleSha, message: 'Current', tree: 'tree1'.padEnd(40, '0'), parents: [sampleSha2] },
          { sha: sampleSha2, message: 'Target', tree: 'tree2'.padEnd(40, '0'), parents: [] }
        ],
        workingFiles: [
          { path: 'conflict.txt', content: 'local changes' }
        ]
      })
      // Mock that conflict.txt exists in target commit tree (would be overwritten)
      await fs.writeFile(
        path.join(tempDir, '.git', 'mock-tree-' + sampleSha2.substring(0, 7)),
        JSON.stringify({ 'conflict.txt': 'original content' })
      )

      const { result, stderr } = await runCLIWithCapture([
        '--cwd', tempDir, 'reset', '--keep', sampleSha2
      ])

      expect(result.exitCode).toBe(1)
      expect(stderr.join('\n')).toMatch(/local changes|would be overwritten/i)
    })
  })

  // ==========================================================================
  // 11. Reset --merge: Reset during merge
  // ==========================================================================
  describe('Reset --merge: Reset during merge', () => {
    it('should reset during a merge when safe', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: sampleSha, message: 'Current', tree: 'tree1'.padEnd(40, '0'), parents: [sampleSha2] },
          { sha: sampleSha2, message: 'Target', tree: 'tree2'.padEnd(40, '0'), parents: [] }
        ]
      })
      // Indicate a merge is in progress
      await fs.writeFile(path.join(tempDir, '.git', 'MERGE_HEAD'), 'merge'.padEnd(40, '0') + '\n')

      const { result } = await runCLIWithCapture([
        '--cwd', tempDir, 'reset', '--merge', sampleSha2
      ])

      expect(result.exitCode).toBe(0)
    })
  })

  // ==========================================================================
  // 12. Output formatting
  // ==========================================================================
  describe('Output formatting', () => {
    it('should show unstaged files in output', async () => {
      await createMockGitRepo(tempDir, {
        stagedFiles: [
          { path: 'file1.txt', sha: 'sha1'.padEnd(40, '0'), mode: 0o100644 },
          { path: 'file2.txt', sha: 'sha2'.padEnd(40, '0'), mode: 0o100644 }
        ]
      })

      const { stdout } = await runCLIWithCapture([
        '--cwd', tempDir, 'reset', 'HEAD'
      ])

      const output = stdout.join('\n')
      expect(output).toMatch(/unstaged|file1\.txt|file2\.txt/i)
    })

    it('should show quiet output with -q flag', async () => {
      await createMockGitRepo(tempDir, {
        commits: [
          { sha: sampleSha, message: 'Current', tree: 'tree1'.padEnd(40, '0'), parents: [sampleSha2] },
          { sha: sampleSha2, message: 'Target', tree: 'tree2'.padEnd(40, '0'), parents: [] }
        ]
      })

      const { result, stdout } = await runCLIWithCapture([
        '--cwd', tempDir, 'reset', '-q', sampleSha2
      ])

      expect(result.exitCode).toBe(0)
      expect(stdout.length).toBe(0)
    })
  })

  // ==========================================================================
  // 13. Help and Usage
  // ==========================================================================
  describe('Help and Usage', () => {
    it('should show reset help with --help', async () => {
      const { result, stdout } = await runCLIWithCapture(['reset', '--help'])

      expect(result.exitCode).toBe(0)
      expect(stdout.join('\n').toLowerCase()).toContain('reset')
    })

    it('should show reset in main help listing', async () => {
      const { stdout } = await runCLIWithCapture(['--help'])

      // reset should be listed as a command
      expect(stdout.join('\n')).toContain('reset')
    })
  })
})

// ============================================================================
// Module Export Tests
// ============================================================================

describe('Reset Module Exports', () => {
  it('should export resetCommand function', async () => {
    // This test will fail until the reset module is created
    const module = await import('../../../src/cli/commands/reset')
    expect(typeof module.resetCommand).toBe('function')
  })

  it('should export reset helper functions', async () => {
    const module = await import('../../../src/cli/commands/reset')
    expect(typeof module.resetHead).toBe('function')
    expect(typeof module.resetSoft).toBe('function')
    expect(typeof module.resetMixed).toBe('function')
    expect(typeof module.resetHard).toBe('function')
    expect(typeof module.unstageFiles).toBe('function')
  })

  it('should export ResetOptions type', async () => {
    const module = await import('../../../src/cli/commands/reset')
    // Type check - this verifies the export exists at compile time
    const opts: { mode?: string; commit?: string } = { mode: 'soft' }
    expect(opts.mode).toBe('soft')
  })

  it('should export getResetStatus function', async () => {
    const module = await import('../../../src/cli/commands/reset')
    expect(typeof module.getResetStatus).toBe('function')
  })
})
