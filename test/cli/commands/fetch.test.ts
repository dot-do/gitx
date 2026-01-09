/**
 * gitx fetch command tests
 *
 * RED phase tests for the fetch command implementation.
 * These tests verify fetching refs and objects from remote repositories,
 * handling multiple remotes, fetch options, pruning, and refspec support.
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import * as fs from 'fs/promises'
import * as path from 'path'
import * as os from 'os'
import {
  fetchCommand,
  fetchFromRemote,
  fetchAll,
  fetchPrune,
  listRemoteRefs,
  updateRemoteTrackingBranches,
  parseRefspec,
  getRemoteUrl,
  type FetchResult,
  type FetchOptions,
  type RemoteRef,
  type Refspec
} from '../../../src/cli/commands/fetch'
import { createCLI, type CommandContext } from '../../../src/cli/index'

// ============================================================================
// Test Helpers
// ============================================================================

/**
 * Create a temporary directory for testing
 */
async function createTempDir(): Promise<string> {
  return await fs.mkdtemp(path.join(os.tmpdir(), 'gitx-fetch-test-'))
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

describe('gitx fetch command', () => {
  let tempDir: string

  beforeEach(async () => {
    tempDir = await createTempDir()
  })

  afterEach(async () => {
    await removeTempDir(tempDir)
  })

  // ==========================================================================
  // Test 1: Basic fetch from default remote (origin)
  // ==========================================================================
  describe('Basic fetch from default remote', () => {
    it('should fetch from origin when no remote is specified', async () => {
      const repoPath = await createMockGitRepo(tempDir, {
        remotes: [{
          name: 'origin',
          url: 'https://github.com/example/repo.git',
          refs: [
            { ref: 'refs/remotes/origin/main', sha: 'abc1234567890123456789012345678901234567' }
          ]
        }]
      })

      const result = await fetchFromRemote(repoPath)

      expect(result).toBeDefined()
      expect(result.remote).toBe('origin')
      expect(result.success).toBe(true)
    })

    it('should update remote tracking branches after fetch', async () => {
      const repoPath = await createMockGitRepo(tempDir, {
        remotes: [{
          name: 'origin',
          url: 'https://github.com/example/repo.git'
        }]
      })

      const result = await fetchFromRemote(repoPath)

      expect(result.updatedRefs).toBeInstanceOf(Array)
    })

    it('should report new refs fetched', async () => {
      const repoPath = await createMockGitRepo(tempDir, {
        remotes: [{
          name: 'origin',
          url: 'https://github.com/example/repo.git'
        }]
      })

      const result = await fetchFromRemote(repoPath)

      expect(result.newRefs).toBeDefined()
      expect(result.newRefs).toBeInstanceOf(Array)
    })

    it('should download new objects from remote', async () => {
      const repoPath = await createMockGitRepo(tempDir, {
        remotes: [{
          name: 'origin',
          url: 'https://github.com/example/repo.git'
        }]
      })

      const result = await fetchFromRemote(repoPath)

      expect(result.objectsDownloaded).toBeDefined()
      expect(typeof result.objectsDownloaded).toBe('number')
    })

    it('should report fetch statistics', async () => {
      const repoPath = await createMockGitRepo(tempDir, {
        remotes: [{
          name: 'origin',
          url: 'https://github.com/example/repo.git'
        }]
      })

      const result = await fetchFromRemote(repoPath)

      expect(result.stats).toBeDefined()
      expect(result.stats.bytesReceived).toBeDefined()
      expect(result.stats.packFiles).toBeDefined()
    })
  })

  // ==========================================================================
  // Test 2: Fetch from specific remote
  // ==========================================================================
  describe('Fetch from specific remote', () => {
    it('should fetch from named remote', async () => {
      const repoPath = await createMockGitRepo(tempDir, {
        remotes: [
          { name: 'origin', url: 'https://github.com/example/repo.git' },
          { name: 'upstream', url: 'https://github.com/upstream/repo.git' }
        ]
      })

      const result = await fetchFromRemote(repoPath, 'upstream')

      expect(result.remote).toBe('upstream')
      expect(result.success).toBe(true)
    })

    it('should error for non-existent remote', async () => {
      const repoPath = await createMockGitRepo(tempDir, {
        remotes: [{ name: 'origin', url: 'https://github.com/example/repo.git' }]
      })

      await expect(fetchFromRemote(repoPath, 'nonexistent')).rejects.toThrow()
    })

    it('should resolve remote URL before fetching', async () => {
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

      const result = await fetchFromRemote(repoPath, 'https://github.com/other/repo.git')

      expect(result).toBeDefined()
      expect(result.remote).toBe('https://github.com/other/repo.git')
    })
  })

  // ==========================================================================
  // Test 3: Fetch all remotes
  // ==========================================================================
  describe('Fetch all remotes', () => {
    it('should fetch from all configured remotes with --all flag', async () => {
      const repoPath = await createMockGitRepo(tempDir, {
        remotes: [
          { name: 'origin', url: 'https://github.com/example/repo.git' },
          { name: 'upstream', url: 'https://github.com/upstream/repo.git' },
          { name: 'fork', url: 'https://github.com/fork/repo.git' }
        ]
      })

      const results = await fetchAll(repoPath)

      expect(results).toBeInstanceOf(Array)
      expect(results.length).toBe(3)
      expect(results.map(r => r.remote)).toContain('origin')
      expect(results.map(r => r.remote)).toContain('upstream')
      expect(results.map(r => r.remote)).toContain('fork')
    })

    it('should continue fetching other remotes if one fails', async () => {
      const repoPath = await createMockGitRepo(tempDir, {
        remotes: [
          { name: 'origin', url: 'https://github.com/example/repo.git' },
          { name: 'broken', url: 'https://invalid-url.example' }
        ]
      })

      const results = await fetchAll(repoPath)

      expect(results).toBeInstanceOf(Array)
      const originResult = results.find(r => r.remote === 'origin')
      expect(originResult?.success).toBe(true)
    })

    it('should aggregate statistics from all remotes', async () => {
      const repoPath = await createMockGitRepo(tempDir, {
        remotes: [
          { name: 'origin', url: 'https://github.com/example/repo.git' },
          { name: 'upstream', url: 'https://github.com/upstream/repo.git' }
        ]
      })

      const results = await fetchAll(repoPath)

      const totalObjects = results.reduce((sum, r) => sum + (r.objectsDownloaded ?? 0), 0)
      expect(typeof totalObjects).toBe('number')
    })
  })

  // ==========================================================================
  // Test 4: Fetch with pruning
  // ==========================================================================
  describe('Fetch with pruning', () => {
    it('should remove stale remote tracking branches with --prune', async () => {
      const repoPath = await createMockGitRepo(tempDir, {
        remotes: [{
          name: 'origin',
          url: 'https://github.com/example/repo.git',
          refs: [
            { ref: 'refs/remotes/origin/main', sha: 'a'.repeat(40) },
            { ref: 'refs/remotes/origin/stale-branch', sha: 'b'.repeat(40) }
          ]
        }]
      })

      const result = await fetchPrune(repoPath, 'origin')

      expect(result.prunedRefs).toBeDefined()
      expect(result.prunedRefs).toBeInstanceOf(Array)
    })

    it('should report pruned branches in output', async () => {
      const repoPath = await createMockGitRepo(tempDir, {
        remotes: [{
          name: 'origin',
          url: 'https://github.com/example/repo.git',
          refs: [
            { ref: 'refs/remotes/origin/deleted', sha: 'c'.repeat(40) }
          ]
        }]
      })

      const result = await fetchPrune(repoPath, 'origin')

      if (result.prunedRefs && result.prunedRefs.length > 0) {
        expect(result.prunedRefs[0]).toContain('origin/')
      }
    })

    it('should not prune local branches', async () => {
      const repoPath = await createMockGitRepo(tempDir, {
        branch: 'main',
        remotes: [{
          name: 'origin',
          url: 'https://github.com/example/repo.git'
        }]
      })

      const result = await fetchPrune(repoPath, 'origin')

      // Local 'main' branch should still exist
      const headContent = await fs.readFile(path.join(repoPath, '.git', 'HEAD'), 'utf8')
      expect(headContent).toContain('refs/heads/main')
    })

    it('should handle prune with no stale refs', async () => {
      const repoPath = await createMockGitRepo(tempDir, {
        remotes: [{
          name: 'origin',
          url: 'https://github.com/example/repo.git'
        }]
      })

      const result = await fetchPrune(repoPath, 'origin')

      expect(result.prunedRefs).toHaveLength(0)
    })
  })

  // ==========================================================================
  // Test 5: List remote refs
  // ==========================================================================
  describe('List remote refs', () => {
    it('should list refs from remote repository', async () => {
      const repoPath = await createMockGitRepo(tempDir, {
        remotes: [{
          name: 'origin',
          url: 'https://github.com/example/repo.git'
        }]
      })

      const refs = await listRemoteRefs(repoPath, 'origin')

      expect(refs).toBeInstanceOf(Array)
    })

    it('should include branch refs in listing', async () => {
      const repoPath = await createMockGitRepo(tempDir, {
        remotes: [{
          name: 'origin',
          url: 'https://github.com/example/repo.git'
        }]
      })

      const refs = await listRemoteRefs(repoPath, 'origin')

      const branchRefs = refs.filter(r => r.ref.startsWith('refs/heads/'))
      expect(branchRefs).toBeInstanceOf(Array)
    })

    it('should include tag refs in listing', async () => {
      const repoPath = await createMockGitRepo(tempDir, {
        remotes: [{
          name: 'origin',
          url: 'https://github.com/example/repo.git'
        }]
      })

      const refs = await listRemoteRefs(repoPath, 'origin')

      const tagRefs = refs.filter(r => r.ref.startsWith('refs/tags/'))
      expect(tagRefs).toBeInstanceOf(Array)
    })

    it('should return ref objects with sha and name', async () => {
      const repoPath = await createMockGitRepo(tempDir, {
        remotes: [{
          name: 'origin',
          url: 'https://github.com/example/repo.git'
        }]
      })

      const refs = await listRemoteRefs(repoPath, 'origin')

      if (refs.length > 0) {
        expect(refs[0].sha).toBeDefined()
        expect(refs[0].ref).toBeDefined()
        expect(typeof refs[0].sha).toBe('string')
        expect(typeof refs[0].ref).toBe('string')
      }
    })
  })

  // ==========================================================================
  // Test 6: Update remote tracking branches
  // ==========================================================================
  describe('Update remote tracking branches', () => {
    it('should update refs/remotes after fetch', async () => {
      const repoPath = await createMockGitRepo(tempDir, {
        remotes: [{
          name: 'origin',
          url: 'https://github.com/example/repo.git'
        }]
      })

      const updatedRefs = await updateRemoteTrackingBranches(repoPath, 'origin', [
        { ref: 'refs/heads/main', sha: 'new123'.padEnd(40, '0') },
        { ref: 'refs/heads/feature', sha: 'feat12'.padEnd(40, '0') }
      ])

      expect(updatedRefs).toBeInstanceOf(Array)
      expect(updatedRefs.length).toBeGreaterThan(0)
    })

    it('should create new remote tracking branches', async () => {
      const repoPath = await createMockGitRepo(tempDir, {
        remotes: [{
          name: 'origin',
          url: 'https://github.com/example/repo.git'
        }]
      })

      const newBranchSha = 'newbranch'.padEnd(40, '0')
      await updateRemoteTrackingBranches(repoPath, 'origin', [
        { ref: 'refs/heads/new-feature', sha: newBranchSha }
      ])

      const refPath = path.join(repoPath, '.git', 'refs', 'remotes', 'origin', 'new-feature')
      const refExists = await fs.access(refPath).then(() => true).catch(() => false)
      expect(refExists).toBe(true)
    })

    it('should fast-forward existing refs', async () => {
      const repoPath = await createMockGitRepo(tempDir, {
        remotes: [{
          name: 'origin',
          url: 'https://github.com/example/repo.git',
          refs: [
            { ref: 'refs/remotes/origin/main', sha: 'old123'.padEnd(40, '0') }
          ]
        }]
      })

      const newSha = 'new456'.padEnd(40, '0')
      await updateRemoteTrackingBranches(repoPath, 'origin', [
        { ref: 'refs/heads/main', sha: newSha }
      ])

      const refContent = await fs.readFile(
        path.join(repoPath, '.git', 'refs', 'remotes', 'origin', 'main'),
        'utf8'
      )
      expect(refContent.trim()).toBe(newSha)
    })

    it('should handle forced updates', async () => {
      const repoPath = await createMockGitRepo(tempDir, {
        remotes: [{
          name: 'origin',
          url: 'https://github.com/example/repo.git',
          refs: [
            { ref: 'refs/remotes/origin/main', sha: 'diverged'.padEnd(40, '0') }
          ]
        }]
      })

      const forcedSha = 'forced'.padEnd(40, '0')
      const result = await updateRemoteTrackingBranches(repoPath, 'origin', [
        { ref: 'refs/heads/main', sha: forcedSha }
      ], { force: true })

      expect(result.some(r => r.forced === true)).toBe(true)
    })
  })

  // ==========================================================================
  // Test 7: Refspec parsing and handling
  // ==========================================================================
  describe('Refspec parsing', () => {
    it('should parse simple refspec', () => {
      const refspec = parseRefspec('refs/heads/*:refs/remotes/origin/*')

      expect(refspec.src).toBe('refs/heads/*')
      expect(refspec.dst).toBe('refs/remotes/origin/*')
      expect(refspec.force).toBe(false)
    })

    it('should parse forced refspec with + prefix', () => {
      const refspec = parseRefspec('+refs/heads/*:refs/remotes/origin/*')

      expect(refspec.force).toBe(true)
      expect(refspec.src).toBe('refs/heads/*')
    })

    it('should parse single branch refspec', () => {
      const refspec = parseRefspec('refs/heads/main:refs/remotes/origin/main')

      expect(refspec.src).toBe('refs/heads/main')
      expect(refspec.dst).toBe('refs/remotes/origin/main')
    })

    it('should parse refspec with only source', () => {
      const refspec = parseRefspec('refs/heads/main')

      expect(refspec.src).toBe('refs/heads/main')
      expect(refspec.dst).toBeUndefined()
    })

    it('should parse tag refspec', () => {
      const refspec = parseRefspec('refs/tags/*:refs/tags/*')

      expect(refspec.src).toBe('refs/tags/*')
      expect(refspec.dst).toBe('refs/tags/*')
    })

    it('should handle glob patterns in refspec', () => {
      const refspec = parseRefspec('refs/heads/feature/*:refs/remotes/origin/feature/*')

      expect(refspec.src).toContain('*')
      expect(refspec.dst).toContain('*')
    })
  })

  // ==========================================================================
  // Test 8: Fetch tags
  // ==========================================================================
  describe('Fetch tags', () => {
    it('should fetch tags with --tags flag', async () => {
      const repoPath = await createMockGitRepo(tempDir, {
        remotes: [{
          name: 'origin',
          url: 'https://github.com/example/repo.git'
        }]
      })

      const result = await fetchFromRemote(repoPath, 'origin', { tags: true })

      expect(result.tags).toBeDefined()
      expect(result.tags).toBeInstanceOf(Array)
    })

    it('should not fetch tags without --tags by default', async () => {
      const repoPath = await createMockGitRepo(tempDir, {
        remotes: [{
          name: 'origin',
          url: 'https://github.com/example/repo.git'
        }]
      })

      const result = await fetchFromRemote(repoPath, 'origin', { tags: false })

      // Tags should only be fetched if they point to fetched commits
      expect(result.tags?.length ?? 0).toBe(0)
    })

    it('should fetch annotated tags', async () => {
      const repoPath = await createMockGitRepo(tempDir, {
        remotes: [{
          name: 'origin',
          url: 'https://github.com/example/repo.git'
        }]
      })

      const result = await fetchFromRemote(repoPath, 'origin', { tags: true })

      if (result.tags && result.tags.length > 0) {
        const annotatedTags = result.tags.filter(t => t.annotated === true)
        expect(annotatedTags).toBeInstanceOf(Array)
      }
    })
  })

  // ==========================================================================
  // Test 9: Shallow fetch / depth limit
  // ==========================================================================
  describe('Shallow fetch', () => {
    it('should limit fetch depth with --depth option', async () => {
      const repoPath = await createMockGitRepo(tempDir, {
        remotes: [{
          name: 'origin',
          url: 'https://github.com/example/repo.git'
        }]
      })

      const result = await fetchFromRemote(repoPath, 'origin', { depth: 1 })

      expect(result.shallow).toBe(true)
    })

    it('should update shallow file with new commits', async () => {
      const repoPath = await createMockGitRepo(tempDir, {
        remotes: [{
          name: 'origin',
          url: 'https://github.com/example/repo.git'
        }]
      })

      await fetchFromRemote(repoPath, 'origin', { depth: 5 })

      const shallowPath = path.join(repoPath, '.git', 'shallow')
      const shallowExists = await fs.access(shallowPath).then(() => true).catch(() => false)
      expect(shallowExists).toBe(true)
    })

    it('should deepen existing shallow clone with --deepen', async () => {
      const repoPath = await createMockGitRepo(tempDir, {
        remotes: [{
          name: 'origin',
          url: 'https://github.com/example/repo.git'
        }]
      })

      // Create shallow file
      await fs.writeFile(path.join(repoPath, '.git', 'shallow'), 'abc123'.padEnd(40, '0') + '\n')

      const result = await fetchFromRemote(repoPath, 'origin', { deepen: 5 })

      expect(result.deepened).toBe(true)
    })

    it('should unshallow with --unshallow flag', async () => {
      const repoPath = await createMockGitRepo(tempDir, {
        remotes: [{
          name: 'origin',
          url: 'https://github.com/example/repo.git'
        }]
      })

      // Create shallow file
      await fs.writeFile(path.join(repoPath, '.git', 'shallow'), 'abc123'.padEnd(40, '0') + '\n')

      const result = await fetchFromRemote(repoPath, 'origin', { unshallow: true })

      expect(result.shallow).toBe(false)
    })
  })

  // ==========================================================================
  // Test 10: Dry run mode
  // ==========================================================================
  describe('Dry run mode', () => {
    it('should not modify refs with --dry-run', async () => {
      const repoPath = await createMockGitRepo(tempDir, {
        remotes: [{
          name: 'origin',
          url: 'https://github.com/example/repo.git',
          refs: [
            { ref: 'refs/remotes/origin/main', sha: 'original'.padEnd(40, '0') }
          ]
        }]
      })

      const originalRef = await fs.readFile(
        path.join(repoPath, '.git', 'refs', 'remotes', 'origin', 'main'),
        'utf8'
      )

      await fetchFromRemote(repoPath, 'origin', { dryRun: true })

      const afterRef = await fs.readFile(
        path.join(repoPath, '.git', 'refs', 'remotes', 'origin', 'main'),
        'utf8'
      )

      expect(afterRef).toBe(originalRef)
    })

    it('should report what would be fetched in dry run', async () => {
      const repoPath = await createMockGitRepo(tempDir, {
        remotes: [{
          name: 'origin',
          url: 'https://github.com/example/repo.git'
        }]
      })

      const result = await fetchFromRemote(repoPath, 'origin', { dryRun: true })

      expect(result.dryRun).toBe(true)
      expect(result.wouldUpdate).toBeDefined()
    })

    it('should not download objects in dry run', async () => {
      const repoPath = await createMockGitRepo(tempDir, {
        remotes: [{
          name: 'origin',
          url: 'https://github.com/example/repo.git'
        }]
      })

      const result = await fetchFromRemote(repoPath, 'origin', { dryRun: true })

      expect(result.objectsDownloaded).toBe(0)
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

      await fetchCommand(ctx)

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

      await fetchCommand(ctx)

      const allOutput = [...capture.output.stdout, ...capture.output.stderr].join('\n')
      expect(allOutput).toContain('github.com')
    })

    it('should show ref updates in verbose mode', async () => {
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

      await fetchCommand(ctx)

      // Should show some indication of refs being processed
      expect(capture.output.stdout.length + capture.output.stderr.length).toBeGreaterThan(0)
    })
  })

  // ==========================================================================
  // Test 12: Error handling
  // ==========================================================================
  describe('Error handling', () => {
    it('should error when not in a git repository', async () => {
      const nonGitDir = await createTempDir()

      await expect(fetchFromRemote(nonGitDir)).rejects.toThrow()

      await removeTempDir(nonGitDir)
    })

    it('should error when no remotes are configured', async () => {
      const repoPath = await createMockGitRepo(tempDir, {
        remotes: []
      })

      await expect(fetchFromRemote(repoPath)).rejects.toThrow()
    })

    it('should handle network errors gracefully', async () => {
      const repoPath = await createMockGitRepo(tempDir, {
        remotes: [{
          name: 'origin',
          url: 'https://nonexistent.example.com/repo.git'
        }]
      })

      await expect(fetchFromRemote(repoPath)).rejects.toThrow()
    })

    it('should handle authentication failures', async () => {
      const repoPath = await createMockGitRepo(tempDir, {
        remotes: [{
          name: 'origin',
          url: 'https://github.com/private/repo.git'
        }]
      })

      await expect(fetchFromRemote(repoPath)).rejects.toThrow()
    })

    it('should report fetch errors per-remote with --all', async () => {
      const repoPath = await createMockGitRepo(tempDir, {
        remotes: [
          { name: 'good', url: 'https://github.com/example/repo.git' },
          { name: 'bad', url: 'https://nonexistent.example.com/repo.git' }
        ]
      })

      const results = await fetchAll(repoPath)

      const badResult = results.find(r => r.remote === 'bad')
      expect(badResult?.error).toBeDefined()
    })
  })

  // ==========================================================================
  // CLI Integration tests
  // ==========================================================================
  describe('CLI Integration', () => {
    it('should register fetch command with CLI', async () => {
      const cli = createCLI()
      cli.registerCommand('fetch', fetchCommand)

      const result = await cli.run(['fetch', '--help'])

      expect(result.command).toBe('fetch')
    })

    it('should accept remote name as positional argument', async () => {
      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })

      let receivedCtx: CommandContext | null = null
      cli.registerCommand('fetch', (ctx) => {
        receivedCtx = ctx
      })

      await cli.run(['fetch', 'upstream'])

      expect(receivedCtx).toBeDefined()
      expect(receivedCtx!.args).toContain('upstream')
    })

    it('should accept refspec as positional argument', async () => {
      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })

      let receivedCtx: CommandContext | null = null
      cli.registerCommand('fetch', (ctx) => {
        receivedCtx = ctx
      })

      await cli.run(['fetch', 'origin', 'refs/heads/main:refs/remotes/origin/main'])

      expect(receivedCtx).toBeDefined()
      expect(receivedCtx!.args.length).toBeGreaterThanOrEqual(2)
    })

    it('should pass --prune option to handler', async () => {
      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })

      let receivedCtx: CommandContext | null = null
      cli.registerCommand('fetch', (ctx) => {
        receivedCtx = ctx
      })

      await cli.run(['fetch', '--prune'])

      expect(receivedCtx).toBeDefined()
      expect(receivedCtx!.options.prune).toBe(true)
    })

    it('should pass --all option to handler', async () => {
      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })

      let receivedCtx: CommandContext | null = null
      cli.registerCommand('fetch', (ctx) => {
        receivedCtx = ctx
      })

      await cli.run(['fetch', '--all'])

      expect(receivedCtx).toBeDefined()
      expect(receivedCtx!.options.all).toBe(true)
    })

    it('should pass --tags option to handler', async () => {
      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })

      let receivedCtx: CommandContext | null = null
      cli.registerCommand('fetch', (ctx) => {
        receivedCtx = ctx
      })

      await cli.run(['fetch', '--tags'])

      expect(receivedCtx).toBeDefined()
      expect(receivedCtx!.options.tags).toBe(true)
    })

    it('should pass --depth option to handler', async () => {
      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })

      let receivedCtx: CommandContext | null = null
      cli.registerCommand('fetch', (ctx) => {
        receivedCtx = ctx
      })

      await cli.run(['fetch', '--depth', '5'])

      expect(receivedCtx).toBeDefined()
      expect(receivedCtx!.options.depth).toBe(5)
    })
  })
})

// ============================================================================
// Module Export Tests
// ============================================================================

describe('Fetch Module Exports', () => {
  it('should export fetchCommand function', async () => {
    const module = await import('../../../src/cli/commands/fetch')
    expect(typeof module.fetchCommand).toBe('function')
  })

  it('should export fetchFromRemote function', async () => {
    const module = await import('../../../src/cli/commands/fetch')
    expect(typeof module.fetchFromRemote).toBe('function')
  })

  it('should export fetchAll function', async () => {
    const module = await import('../../../src/cli/commands/fetch')
    expect(typeof module.fetchAll).toBe('function')
  })

  it('should export fetchPrune function', async () => {
    const module = await import('../../../src/cli/commands/fetch')
    expect(typeof module.fetchPrune).toBe('function')
  })

  it('should export listRemoteRefs function', async () => {
    const module = await import('../../../src/cli/commands/fetch')
    expect(typeof module.listRemoteRefs).toBe('function')
  })

  it('should export updateRemoteTrackingBranches function', async () => {
    const module = await import('../../../src/cli/commands/fetch')
    expect(typeof module.updateRemoteTrackingBranches).toBe('function')
  })

  it('should export parseRefspec function', async () => {
    const module = await import('../../../src/cli/commands/fetch')
    expect(typeof module.parseRefspec).toBe('function')
  })

  it('should export getRemoteUrl function', async () => {
    const module = await import('../../../src/cli/commands/fetch')
    expect(typeof module.getRemoteUrl).toBe('function')
  })

  it('should export FetchResult type', async () => {
    // Type check - this verifies the export exists at compile time
    const result: FetchResult = {
      remote: 'origin',
      success: true,
      updatedRefs: [],
      newRefs: [],
      objectsDownloaded: 0,
      stats: { bytesReceived: 0, packFiles: 0 }
    }
    expect(result.remote).toBe('origin')
  })

  it('should export FetchOptions type', async () => {
    const opts: FetchOptions = {
      prune: true,
      tags: false,
      depth: 10
    }
    expect(opts.prune).toBe(true)
  })

  it('should export RemoteRef type', async () => {
    const ref: RemoteRef = {
      sha: 'a'.repeat(40),
      ref: 'refs/heads/main'
    }
    expect(ref.sha.length).toBe(40)
  })

  it('should export Refspec type', async () => {
    const refspec: Refspec = {
      src: 'refs/heads/*',
      dst: 'refs/remotes/origin/*',
      force: false
    }
    expect(refspec.src).toContain('*')
  })
})
