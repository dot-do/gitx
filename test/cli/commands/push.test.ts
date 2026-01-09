/**
 * gitx push command tests
 *
 * RED phase tests for the push command implementation.
 * These tests verify pushing refs and objects to remote repositories,
 * handling force push, upstream tracking, refspecs, and various push options.
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import * as fs from 'fs/promises'
import * as path from 'path'
import * as os from 'os'
import {
  pushCommand,
  pushToRemote,
  pushAll,
  pushTags,
  setUpstream,
  deleteBranch,
  parseRefspec,
  getRemoteUrl,
  type PushResult,
  type PushOptions,
  type Refspec
} from '../../../src/cli/commands/push'
import { createCLI, runCLI, parseArgs, type CommandContext, type CLIResult } from '../../../src/cli/index'

// ============================================================================
// Test Helpers
// ============================================================================

/**
 * Create a temporary directory for testing
 */
async function createTempDir(): Promise<string> {
  return await fs.mkdtemp(path.join(os.tmpdir(), 'gitx-push-test-'))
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
const sampleSha = 'a'.repeat(40)
const sampleSha2 = 'b'.repeat(40)
const sampleSha3 = 'c'.repeat(40)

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
    parents?: string[]
  }>
  trackingBranch?: {
    local: string
    remote: string
    remoteBranch: string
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
  await fs.mkdir(path.join(gitDir, 'refs', 'remotes'), { recursive: true })
  await fs.mkdir(path.join(gitDir, 'refs', 'tags'), { recursive: true })

  // Write HEAD
  const branchName = options.branch ?? 'main'
  await fs.writeFile(path.join(gitDir, 'HEAD'), `ref: refs/heads/${branchName}\n`)

  // Write branch ref
  const commitSha = options.commits?.[0]?.sha ?? sampleSha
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

  // Add tracking branch configuration
  if (options.trackingBranch) {
    config += `[branch "${options.trackingBranch.local}"]\n`
    config += `\tremote = ${options.trackingBranch.remote}\n`
    config += `\tmerge = refs/heads/${options.trackingBranch.remoteBranch}\n`
  }

  await fs.writeFile(path.join(gitDir, 'config'), config)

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

// ============================================================================
// Test Suite
// ============================================================================

describe('gitx push command', () => {
  let tempDir: string

  beforeEach(async () => {
    tempDir = await createTempDir()
  })

  afterEach(async () => {
    await removeTempDir(tempDir)
  })

  // ==========================================================================
  // Test 1: Argument Parsing
  // ==========================================================================
  describe('Argument Parsing', () => {
    it('should parse push command', () => {
      const parsed = parseArgs(['push'])

      expect(parsed.command).toBe('push')
    })

    it('should parse push with remote name', () => {
      const parsed = parseArgs(['push', 'origin'])

      expect(parsed.command).toBe('push')
      expect(parsed.args).toContain('origin')
    })

    it('should parse push with remote and branch', () => {
      const parsed = parseArgs(['push', 'origin', 'main'])

      expect(parsed.command).toBe('push')
      expect(parsed.args).toContain('origin')
      expect(parsed.args).toContain('main')
    })

    it('should parse push with -u/--set-upstream flag', () => {
      const parsed = parseArgs(['push', '-u', 'origin', 'main'])

      expect(parsed.command).toBe('push')
      expect(parsed.options.u || parsed.options.setUpstream).toBe(true)
    })

    it('should parse push with --force flag', () => {
      const parsed = parseArgs(['push', '--force', 'origin', 'main'])

      expect(parsed.command).toBe('push')
      expect(parsed.options.force).toBe(true)
    })

    it('should parse push with -f flag', () => {
      const parsed = parseArgs(['push', '-f', 'origin', 'main'])

      expect(parsed.command).toBe('push')
      expect(parsed.options.f || parsed.options.force).toBe(true)
    })

    it('should parse push with --force-with-lease flag', () => {
      const parsed = parseArgs(['push', '--force-with-lease', 'origin', 'main'])

      expect(parsed.command).toBe('push')
      expect(parsed.options.forceWithLease).toBe(true)
    })

    it('should parse push with --all flag', () => {
      const parsed = parseArgs(['push', '--all'])

      expect(parsed.command).toBe('push')
      expect(parsed.options.all).toBe(true)
    })

    it('should parse push with --tags flag', () => {
      const parsed = parseArgs(['push', '--tags'])

      expect(parsed.command).toBe('push')
      expect(parsed.options.tags).toBe(true)
    })

    it('should parse push with --dry-run flag', () => {
      const parsed = parseArgs(['push', '--dry-run'])

      expect(parsed.command).toBe('push')
      expect(parsed.options.dryRun).toBe(true)
    })

    it('should parse push with -n flag (dry-run)', () => {
      const parsed = parseArgs(['push', '-n'])

      expect(parsed.command).toBe('push')
      expect(parsed.options.n || parsed.options.dryRun).toBe(true)
    })

    it('should parse push with --delete flag', () => {
      const parsed = parseArgs(['push', '--delete', 'origin', 'feature'])

      expect(parsed.command).toBe('push')
      expect(parsed.options.delete).toBe(true)
    })

    it('should parse push with -d flag (delete)', () => {
      const parsed = parseArgs(['push', '-d', 'origin', 'feature'])

      expect(parsed.command).toBe('push')
      expect(parsed.options.d || parsed.options.delete).toBe(true)
    })

    it('should parse push with refspec', () => {
      const parsed = parseArgs(['push', 'origin', 'main:main'])

      expect(parsed.command).toBe('push')
      expect(parsed.args).toContain('main:main')
    })

    it('should parse push with --quiet flag', () => {
      const parsed = parseArgs(['push', '--quiet'])

      expect(parsed.command).toBe('push')
      expect(parsed.options.quiet).toBe(true)
    })

    it('should parse push with --verbose flag', () => {
      const parsed = parseArgs(['push', '--verbose'])

      expect(parsed.command).toBe('push')
      expect(parsed.options.verbose).toBe(true)
    })

    it('should parse push with --no-verify flag', () => {
      const parsed = parseArgs(['push', '--no-verify'])

      expect(parsed.command).toBe('push')
      expect(parsed.options.noVerify).toBe(true)
    })
  })

  // ==========================================================================
  // Test 2: Basic push to default remote (origin)
  // ==========================================================================
  describe('Basic push to default remote', () => {
    it('should push to origin when no remote is specified', async () => {
      const repoPath = await createMockGitRepo(tempDir, {
        remotes: [{
          name: 'origin',
          url: 'https://github.com/example/repo.git',
          refs: [
            { ref: 'refs/remotes/origin/main', sha: sampleSha2 }
          ]
        }],
        trackingBranch: {
          local: 'main',
          remote: 'origin',
          remoteBranch: 'main'
        }
      })

      const result = await pushToRemote(repoPath)

      expect(result).toBeDefined()
      expect(result.remote).toBe('origin')
      expect(result.success).toBe(true)
    })

    it('should push current branch to tracked remote branch', async () => {
      const repoPath = await createMockGitRepo(tempDir, {
        branch: 'feature',
        remotes: [{
          name: 'origin',
          url: 'https://github.com/example/repo.git'
        }],
        trackingBranch: {
          local: 'feature',
          remote: 'origin',
          remoteBranch: 'feature'
        }
      })

      const result = await pushToRemote(repoPath)

      expect(result.branch).toBe('feature')
      expect(result.success).toBe(true)
    })

    it('should report pushed refs in result', async () => {
      const repoPath = await createMockGitRepo(tempDir, {
        remotes: [{
          name: 'origin',
          url: 'https://github.com/example/repo.git'
        }]
      })

      const result = await pushToRemote(repoPath)

      expect(result.pushedRefs).toBeDefined()
      expect(result.pushedRefs).toBeInstanceOf(Array)
    })

    it('should report push statistics', async () => {
      const repoPath = await createMockGitRepo(tempDir, {
        remotes: [{
          name: 'origin',
          url: 'https://github.com/example/repo.git'
        }]
      })

      const result = await pushToRemote(repoPath)

      expect(result.stats).toBeDefined()
      expect(result.stats.objectsSent).toBeDefined()
      expect(result.stats.bytesSent).toBeDefined()
    })
  })

  // ==========================================================================
  // Test 3: Push to specific remote
  // ==========================================================================
  describe('Push to specific remote', () => {
    it('should push to named remote', async () => {
      const repoPath = await createMockGitRepo(tempDir, {
        remotes: [
          { name: 'origin', url: 'https://github.com/example/repo.git' },
          { name: 'upstream', url: 'https://github.com/upstream/repo.git' }
        ]
      })

      const result = await pushToRemote(repoPath, 'upstream')

      expect(result.remote).toBe('upstream')
      expect(result.success).toBe(true)
    })

    it('should error for non-existent remote', async () => {
      const repoPath = await createMockGitRepo(tempDir, {
        remotes: [{ name: 'origin', url: 'https://github.com/example/repo.git' }]
      })

      await expect(pushToRemote(repoPath, 'nonexistent')).rejects.toThrow()
    })

    it('should resolve remote URL before pushing', async () => {
      const repoPath = await createMockGitRepo(tempDir, {
        remotes: [{
          name: 'origin',
          url: 'git@github.com:example/repo.git'
        }]
      })

      const url = await getRemoteUrl(repoPath, 'origin')

      expect(url).toBe('git@github.com:example/repo.git')
    })

    it('should support URL as remote argument', async () => {
      const repoPath = await createMockGitRepo(tempDir, {
        remotes: [{ name: 'origin', url: 'https://github.com/example/repo.git' }]
      })

      const result = await pushToRemote(repoPath, 'https://github.com/other/repo.git', 'main')

      expect(result).toBeDefined()
      expect(result.remote).toBe('https://github.com/other/repo.git')
    })
  })

  // ==========================================================================
  // Test 4: Push with refspec
  // ==========================================================================
  describe('Push with refspec', () => {
    it('should push with explicit refspec', async () => {
      const repoPath = await createMockGitRepo(tempDir, {
        remotes: [{
          name: 'origin',
          url: 'https://github.com/example/repo.git'
        }]
      })

      const result = await pushToRemote(repoPath, 'origin', 'main:main')

      expect(result.success).toBe(true)
    })

    it('should push local branch to different remote branch', async () => {
      const repoPath = await createMockGitRepo(tempDir, {
        remotes: [{
          name: 'origin',
          url: 'https://github.com/example/repo.git'
        }]
      })

      const result = await pushToRemote(repoPath, 'origin', 'local-branch:remote-branch')

      expect(result).toBeDefined()
    })

    it('should parse simple refspec', () => {
      const refspec = parseRefspec('refs/heads/main:refs/heads/main')

      expect(refspec.src).toBe('refs/heads/main')
      expect(refspec.dst).toBe('refs/heads/main')
      expect(refspec.force).toBe(false)
    })

    it('should parse forced refspec with + prefix', () => {
      const refspec = parseRefspec('+refs/heads/main:refs/heads/main')

      expect(refspec.force).toBe(true)
      expect(refspec.src).toBe('refs/heads/main')
    })

    it('should parse delete refspec (empty source)', () => {
      const refspec = parseRefspec(':refs/heads/feature')

      expect(refspec.src).toBe('')
      expect(refspec.dst).toBe('refs/heads/feature')
    })
  })

  // ==========================================================================
  // Test 5: Set upstream tracking
  // ==========================================================================
  describe('Set upstream tracking', () => {
    it('should set upstream with -u flag', async () => {
      const repoPath = await createMockGitRepo(tempDir, {
        remotes: [{
          name: 'origin',
          url: 'https://github.com/example/repo.git'
        }]
      })

      const result = await pushToRemote(repoPath, 'origin', 'main', { setUpstream: true })

      expect(result.upstreamSet).toBe(true)
    })

    it('should update git config with tracking info', async () => {
      const repoPath = await createMockGitRepo(tempDir, {
        remotes: [{
          name: 'origin',
          url: 'https://github.com/example/repo.git'
        }]
      })

      await setUpstream(repoPath, 'main', 'origin', 'main')

      const config = await fs.readFile(path.join(repoPath, '.git', 'config'), 'utf8')
      expect(config).toContain('[branch "main"]')
      expect(config).toContain('remote = origin')
    })

    it('should set different upstream branch', async () => {
      const repoPath = await createMockGitRepo(tempDir, {
        remotes: [{
          name: 'origin',
          url: 'https://github.com/example/repo.git'
        }]
      })

      await setUpstream(repoPath, 'feature', 'origin', 'main')

      const config = await fs.readFile(path.join(repoPath, '.git', 'config'), 'utf8')
      expect(config).toContain('[branch "feature"]')
      expect(config).toContain('merge = refs/heads/main')
    })
  })

  // ==========================================================================
  // Test 6: Force push
  // ==========================================================================
  describe('Force push', () => {
    it('should force push with --force flag', async () => {
      const repoPath = await createMockGitRepo(tempDir, {
        remotes: [{
          name: 'origin',
          url: 'https://github.com/example/repo.git',
          refs: [
            { ref: 'refs/remotes/origin/main', sha: 'diverged'.padEnd(40, '0') }
          ]
        }]
      })

      const result = await pushToRemote(repoPath, 'origin', 'main', { force: true })

      expect(result.forced).toBe(true)
      expect(result.success).toBe(true)
    })

    it('should reject non-fast-forward push without --force', async () => {
      const repoPath = await createMockGitRepo(tempDir, {
        remotes: [{
          name: 'origin',
          url: 'https://github.com/example/repo.git',
          refs: [
            { ref: 'refs/remotes/origin/main', sha: 'diverged'.padEnd(40, '0') }
          ]
        }]
      })

      await expect(pushToRemote(repoPath, 'origin', 'main', { force: false })).rejects.toThrow()
    })

    it('should support --force-with-lease', async () => {
      const repoPath = await createMockGitRepo(tempDir, {
        remotes: [{
          name: 'origin',
          url: 'https://github.com/example/repo.git',
          refs: [
            { ref: 'refs/remotes/origin/main', sha: sampleSha }
          ]
        }]
      })

      const result = await pushToRemote(repoPath, 'origin', 'main', { forceWithLease: true })

      expect(result.success).toBe(true)
    })

    it('should reject --force-with-lease when remote has changed', async () => {
      const repoPath = await createMockGitRepo(tempDir, {
        remotes: [{
          name: 'origin',
          url: 'https://github.com/example/repo.git',
          refs: [
            { ref: 'refs/remotes/origin/main', sha: 'changed-by-someone-else'.padEnd(40, '0') }
          ]
        }]
      })

      // Simulate that local tracking ref is outdated
      await fs.writeFile(
        path.join(repoPath, '.git', 'refs', 'remotes', 'origin', 'main'),
        'original-sha'.padEnd(40, '0') + '\n'
      )

      await expect(pushToRemote(repoPath, 'origin', 'main', { forceWithLease: true })).rejects.toThrow()
    })
  })

  // ==========================================================================
  // Test 7: Push all branches
  // ==========================================================================
  describe('Push all branches', () => {
    it('should push all local branches with --all', async () => {
      const repoPath = await createMockGitRepo(tempDir, {
        remotes: [{
          name: 'origin',
          url: 'https://github.com/example/repo.git'
        }]
      })

      // Create additional branches
      await fs.writeFile(
        path.join(repoPath, '.git', 'refs', 'heads', 'feature'),
        sampleSha2 + '\n'
      )
      await fs.writeFile(
        path.join(repoPath, '.git', 'refs', 'heads', 'develop'),
        sampleSha3 + '\n'
      )

      const results = await pushAll(repoPath, 'origin')

      expect(results).toBeInstanceOf(Array)
      expect(results.length).toBeGreaterThanOrEqual(3)
    })

    it('should report results for each branch', async () => {
      const repoPath = await createMockGitRepo(tempDir, {
        remotes: [{
          name: 'origin',
          url: 'https://github.com/example/repo.git'
        }]
      })

      await fs.writeFile(
        path.join(repoPath, '.git', 'refs', 'heads', 'feature'),
        sampleSha2 + '\n'
      )

      const results = await pushAll(repoPath, 'origin')

      expect(results.every(r => r.branch !== undefined)).toBe(true)
    })
  })

  // ==========================================================================
  // Test 8: Push tags
  // ==========================================================================
  describe('Push tags', () => {
    it('should push all tags with --tags flag', async () => {
      const repoPath = await createMockGitRepo(tempDir, {
        remotes: [{
          name: 'origin',
          url: 'https://github.com/example/repo.git'
        }]
      })

      // Create tags
      await fs.writeFile(
        path.join(repoPath, '.git', 'refs', 'tags', 'v1.0.0'),
        sampleSha + '\n'
      )
      await fs.writeFile(
        path.join(repoPath, '.git', 'refs', 'tags', 'v2.0.0'),
        sampleSha2 + '\n'
      )

      const result = await pushTags(repoPath, 'origin')

      expect(result.tagsPushed).toBeDefined()
      expect(result.tagsPushed).toBeInstanceOf(Array)
      expect(result.tagsPushed.length).toBeGreaterThanOrEqual(2)
    })

    it('should push specific tag', async () => {
      const repoPath = await createMockGitRepo(tempDir, {
        remotes: [{
          name: 'origin',
          url: 'https://github.com/example/repo.git'
        }]
      })

      await fs.writeFile(
        path.join(repoPath, '.git', 'refs', 'tags', 'v1.0.0'),
        sampleSha + '\n'
      )

      const result = await pushToRemote(repoPath, 'origin', 'refs/tags/v1.0.0')

      expect(result.success).toBe(true)
    })

    it('should push annotated tags', async () => {
      const repoPath = await createMockGitRepo(tempDir, {
        remotes: [{
          name: 'origin',
          url: 'https://github.com/example/repo.git'
        }]
      })

      // Create annotated tag (points to tag object, not commit)
      const tagObjectSha = 'tagobject'.padEnd(40, '0')
      await fs.writeFile(
        path.join(repoPath, '.git', 'refs', 'tags', 'v1.0.0'),
        tagObjectSha + '\n'
      )

      const result = await pushTags(repoPath, 'origin')

      expect(result.success).toBe(true)
    })
  })

  // ==========================================================================
  // Test 9: Delete remote branch
  // ==========================================================================
  describe('Delete remote branch', () => {
    it('should delete remote branch with --delete flag', async () => {
      const repoPath = await createMockGitRepo(tempDir, {
        remotes: [{
          name: 'origin',
          url: 'https://github.com/example/repo.git',
          refs: [
            { ref: 'refs/remotes/origin/feature', sha: sampleSha }
          ]
        }]
      })

      const result = await deleteBranch(repoPath, 'origin', 'feature')

      expect(result.deleted).toBe(true)
      expect(result.branch).toBe('feature')
    })

    it('should delete using empty source refspec', async () => {
      const repoPath = await createMockGitRepo(tempDir, {
        remotes: [{
          name: 'origin',
          url: 'https://github.com/example/repo.git',
          refs: [
            { ref: 'refs/remotes/origin/feature', sha: sampleSha }
          ]
        }]
      })

      const result = await pushToRemote(repoPath, 'origin', ':feature')

      expect(result.deleted).toBe(true)
    })

    it('should error when deleting non-existent remote branch', async () => {
      const repoPath = await createMockGitRepo(tempDir, {
        remotes: [{
          name: 'origin',
          url: 'https://github.com/example/repo.git'
        }]
      })

      await expect(deleteBranch(repoPath, 'origin', 'nonexistent')).rejects.toThrow()
    })
  })

  // ==========================================================================
  // Test 10: Dry run mode
  // ==========================================================================
  describe('Dry run mode', () => {
    it('should not actually push with --dry-run', async () => {
      const repoPath = await createMockGitRepo(tempDir, {
        remotes: [{
          name: 'origin',
          url: 'https://github.com/example/repo.git'
        }]
      })

      const result = await pushToRemote(repoPath, 'origin', 'main', { dryRun: true })

      expect(result.dryRun).toBe(true)
      expect(result.success).toBe(true)
    })

    it('should report what would be pushed in dry run', async () => {
      const repoPath = await createMockGitRepo(tempDir, {
        remotes: [{
          name: 'origin',
          url: 'https://github.com/example/repo.git'
        }]
      })

      const result = await pushToRemote(repoPath, 'origin', 'main', { dryRun: true })

      expect(result.wouldPush).toBeDefined()
      expect(result.wouldPush).toBeInstanceOf(Array)
    })
  })

  // ==========================================================================
  // Test 11: Verbose output
  // ==========================================================================
  describe('Verbose output', () => {
    it('should show detailed progress with --verbose', async () => {
      const repoPath = await createMockGitRepo(tempDir, {
        remotes: [{
          name: 'origin',
          url: 'https://github.com/example/repo.git'
        }]
      })

      const capture = createOutputCapture()
      const ctx = createMockContext({
        cwd: repoPath,
        options: { verbose: true },
        stdout: capture.stdout,
        stderr: capture.stderr
      })

      await pushCommand(ctx)

      const allOutput = [...capture.output.stdout, ...capture.output.stderr].join('\n')
      expect(allOutput.length).toBeGreaterThan(0)
    })

    it('should show remote URL in verbose mode', async () => {
      const repoPath = await createMockGitRepo(tempDir, {
        remotes: [{
          name: 'origin',
          url: 'https://github.com/example/repo.git'
        }]
      })

      const capture = createOutputCapture()
      const ctx = createMockContext({
        cwd: repoPath,
        options: { verbose: true },
        stdout: capture.stdout,
        stderr: capture.stderr
      })

      await pushCommand(ctx)

      const allOutput = [...capture.output.stdout, ...capture.output.stderr].join('\n')
      expect(allOutput).toContain('github.com')
    })
  })

  // ==========================================================================
  // Test 12: Error handling
  // ==========================================================================
  describe('Error handling', () => {
    it('should error when not in a git repository', async () => {
      const nonGitDir = await createTempDir()

      await expect(pushToRemote(nonGitDir)).rejects.toThrow()

      await removeTempDir(nonGitDir)
    })

    it('should error when no remotes are configured', async () => {
      const repoPath = await createMockGitRepo(tempDir, {
        remotes: []
      })

      await expect(pushToRemote(repoPath)).rejects.toThrow()
    })

    it('should error when current branch has no tracking', async () => {
      const repoPath = await createMockGitRepo(tempDir, {
        remotes: [{
          name: 'origin',
          url: 'https://github.com/example/repo.git'
        }]
        // No tracking branch configured
      })

      // Should error when no explicit remote/branch specified
      await expect(pushToRemote(repoPath)).rejects.toThrow()
    })

    it('should handle network errors gracefully', async () => {
      const repoPath = await createMockGitRepo(tempDir, {
        remotes: [{
          name: 'origin',
          url: 'https://nonexistent.example.com/repo.git'
        }],
        trackingBranch: {
          local: 'main',
          remote: 'origin',
          remoteBranch: 'main'
        }
      })

      await expect(pushToRemote(repoPath)).rejects.toThrow()
    })

    it('should handle authentication failures', async () => {
      const repoPath = await createMockGitRepo(tempDir, {
        remotes: [{
          name: 'origin',
          url: 'https://github.com/private/repo.git'
        }],
        trackingBranch: {
          local: 'main',
          remote: 'origin',
          remoteBranch: 'main'
        }
      })

      await expect(pushToRemote(repoPath)).rejects.toThrow()
    })

    it('should error on protected branch push rejection', async () => {
      const repoPath = await createMockGitRepo(tempDir, {
        remotes: [{
          name: 'origin',
          url: 'https://github.com/example/repo.git'
        }],
        trackingBranch: {
          local: 'main',
          remote: 'origin',
          remoteBranch: 'main'
        }
      })

      // Simulate protected branch rejection
      await fs.writeFile(
        path.join(repoPath, '.git', 'mock-protected-branches'),
        'main\n'
      )

      await expect(pushToRemote(repoPath, 'origin', 'main')).rejects.toThrow()
    })
  })

  // ==========================================================================
  // Test 13: Push without upstream (first push)
  // ==========================================================================
  describe('First push without upstream', () => {
    it('should suggest -u flag when pushing new branch', async () => {
      const repoPath = await createMockGitRepo(tempDir, {
        branch: 'new-feature',
        remotes: [{
          name: 'origin',
          url: 'https://github.com/example/repo.git'
        }]
        // No tracking branch
      })

      try {
        await pushToRemote(repoPath)
      } catch (error) {
        expect((error as Error).message).toMatch(/no upstream|set-upstream|-u/i)
      }
    })

    it('should succeed with explicit remote and branch', async () => {
      const repoPath = await createMockGitRepo(tempDir, {
        branch: 'new-feature',
        remotes: [{
          name: 'origin',
          url: 'https://github.com/example/repo.git'
        }]
      })

      const result = await pushToRemote(repoPath, 'origin', 'new-feature')

      expect(result.success).toBe(true)
    })
  })

  // ==========================================================================
  // CLI Integration tests
  // ==========================================================================
  describe('CLI Integration', () => {
    it('should register push command with CLI', async () => {
      const cli = createCLI()
      cli.registerCommand('push', pushCommand)

      const result = await cli.run(['push', '--help'])

      expect(result.command).toBe('push')
    })

    it('should accept remote name as positional argument', async () => {
      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })

      let receivedCtx: CommandContext | null = null
      cli.registerCommand('push', (ctx) => {
        receivedCtx = ctx
      })

      await cli.run(['push', 'upstream'])

      expect(receivedCtx).toBeDefined()
      expect(receivedCtx!.args).toContain('upstream')
    })

    it('should accept branch as positional argument', async () => {
      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })

      let receivedCtx: CommandContext | null = null
      cli.registerCommand('push', (ctx) => {
        receivedCtx = ctx
      })

      await cli.run(['push', 'origin', 'main'])

      expect(receivedCtx).toBeDefined()
      expect(receivedCtx!.args).toContain('origin')
      expect(receivedCtx!.args).toContain('main')
    })

    it('should pass --force option to handler', async () => {
      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })

      let receivedCtx: CommandContext | null = null
      cli.registerCommand('push', (ctx) => {
        receivedCtx = ctx
      })

      await cli.run(['push', '--force'])

      expect(receivedCtx).toBeDefined()
      expect(receivedCtx!.options.force).toBe(true)
    })

    it('should pass -u option to handler', async () => {
      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })

      let receivedCtx: CommandContext | null = null
      cli.registerCommand('push', (ctx) => {
        receivedCtx = ctx
      })

      await cli.run(['push', '-u', 'origin', 'main'])

      expect(receivedCtx).toBeDefined()
      expect(receivedCtx!.options.u || receivedCtx!.options.setUpstream).toBe(true)
    })

    it('should pass --tags option to handler', async () => {
      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })

      let receivedCtx: CommandContext | null = null
      cli.registerCommand('push', (ctx) => {
        receivedCtx = ctx
      })

      await cli.run(['push', '--tags'])

      expect(receivedCtx).toBeDefined()
      expect(receivedCtx!.options.tags).toBe(true)
    })

    it('should pass --delete option to handler', async () => {
      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })

      let receivedCtx: CommandContext | null = null
      cli.registerCommand('push', (ctx) => {
        receivedCtx = ctx
      })

      await cli.run(['push', '--delete', 'origin', 'feature'])

      expect(receivedCtx).toBeDefined()
      expect(receivedCtx!.options.delete).toBe(true)
    })

    it('should pass --dry-run option to handler', async () => {
      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })

      let receivedCtx: CommandContext | null = null
      cli.registerCommand('push', (ctx) => {
        receivedCtx = ctx
      })

      await cli.run(['push', '--dry-run'])

      expect(receivedCtx).toBeDefined()
      expect(receivedCtx!.options.dryRun).toBe(true)
    })
  })

  // ==========================================================================
  // Help and Usage
  // ==========================================================================
  describe('Help and Usage', () => {
    it('should show push help with --help', async () => {
      const { result, stdout } = await runCLIWithCapture(['push', '--help'])

      expect(result.exitCode).toBe(0)
      expect(stdout.join('\n').toLowerCase()).toContain('push')
    })

    it('should show push in main help listing', async () => {
      const { stdout } = await runCLIWithCapture(['--help'])

      // push should be listed as a command
      expect(stdout.join('\n')).toContain('push')
    })
  })
})

// ============================================================================
// Module Export Tests
// ============================================================================

describe('Push Module Exports', () => {
  it('should export pushCommand function', async () => {
    const module = await import('../../../src/cli/commands/push')
    expect(typeof module.pushCommand).toBe('function')
  })

  it('should export pushToRemote function', async () => {
    const module = await import('../../../src/cli/commands/push')
    expect(typeof module.pushToRemote).toBe('function')
  })

  it('should export pushAll function', async () => {
    const module = await import('../../../src/cli/commands/push')
    expect(typeof module.pushAll).toBe('function')
  })

  it('should export pushTags function', async () => {
    const module = await import('../../../src/cli/commands/push')
    expect(typeof module.pushTags).toBe('function')
  })

  it('should export setUpstream function', async () => {
    const module = await import('../../../src/cli/commands/push')
    expect(typeof module.setUpstream).toBe('function')
  })

  it('should export deleteBranch function', async () => {
    const module = await import('../../../src/cli/commands/push')
    expect(typeof module.deleteBranch).toBe('function')
  })

  it('should export parseRefspec function', async () => {
    const module = await import('../../../src/cli/commands/push')
    expect(typeof module.parseRefspec).toBe('function')
  })

  it('should export getRemoteUrl function', async () => {
    const module = await import('../../../src/cli/commands/push')
    expect(typeof module.getRemoteUrl).toBe('function')
  })

  it('should export PushResult type', async () => {
    // Type check - this verifies the export exists at compile time
    const result: PushResult = {
      remote: 'origin',
      success: true,
      branch: 'main',
      pushedRefs: [],
      stats: { objectsSent: 0, bytesSent: 0 }
    }
    expect(result.remote).toBe('origin')
  })

  it('should export PushOptions type', async () => {
    const opts: PushOptions = {
      force: true,
      dryRun: false,
      setUpstream: true
    }
    expect(opts.force).toBe(true)
  })

  it('should export Refspec type', async () => {
    const refspec: Refspec = {
      src: 'refs/heads/main',
      dst: 'refs/heads/main',
      force: false
    }
    expect(refspec.src).toContain('main')
  })
})
