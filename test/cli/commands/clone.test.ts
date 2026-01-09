/**
 * gitx clone command tests
 *
 * RED phase tests for the clone command implementation.
 * These tests verify cloning repositories from remote URLs,
 * handling clone options, directory naming, and error handling.
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import * as fs from 'fs/promises'
import * as path from 'path'
import * as os from 'os'
import {
  cloneCommand,
  cloneRepository,
  cloneShallow,
  cloneBare,
  cloneMirror,
  parseCloneUrl,
  getDefaultDirectory,
  type CloneOptions,
  type CloneResult
} from '../../../src/cli/commands/clone'
import { createCLI, type CommandContext } from '../../../src/cli/index'

// ============================================================================
// Test Helpers
// ============================================================================

/**
 * Create a temporary directory for testing
 */
async function createTempDir(): Promise<string> {
  return await fs.mkdtemp(path.join(os.tmpdir(), 'gitx-clone-test-'))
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
 * Create a mock bare git repository for testing clones
 */
async function createMockBareRepo(basePath: string, options: {
  branch?: string
  commits?: Array<{
    sha: string
    message: string
  }>
} = {}): Promise<string> {
  const gitDir = basePath

  // Create basic git structure
  await fs.mkdir(gitDir, { recursive: true })
  await fs.mkdir(path.join(gitDir, 'objects'), { recursive: true })
  await fs.mkdir(path.join(gitDir, 'refs', 'heads'), { recursive: true })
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
  const config = `[core]
\trepositoryformatversion = 0
\tfilemode = true
\tbare = true
`
  await fs.writeFile(path.join(gitDir, 'config'), config)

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

describe('gitx clone command', () => {
  let tempDir: string
  let sourceRepo: string

  beforeEach(async () => {
    tempDir = await createTempDir()
    sourceRepo = path.join(tempDir, 'source.git')
    await createMockBareRepo(sourceRepo)
  })

  afterEach(async () => {
    await removeTempDir(tempDir)
  })

  // ==========================================================================
  // Test 1: Basic clone from URL
  // ==========================================================================
  describe('Basic clone from URL', () => {
    it('should clone a repository from URL', async () => {
      const destPath = path.join(tempDir, 'cloned-repo')

      const result = await cloneRepository('https://github.com/example/repo.git', destPath)

      expect(result).toBeDefined()
      expect(result.success).toBe(true)
      expect(result.path).toBe(destPath)
    })

    it('should create .git directory in cloned repo', async () => {
      const destPath = path.join(tempDir, 'cloned-repo')

      await cloneRepository(sourceRepo, destPath)

      const gitDirExists = await fs.access(path.join(destPath, '.git'))
        .then(() => true)
        .catch(() => false)
      expect(gitDirExists).toBe(true)
    })

    it('should clone HEAD ref correctly', async () => {
      const destPath = path.join(tempDir, 'cloned-repo')

      await cloneRepository(sourceRepo, destPath)

      const head = await fs.readFile(path.join(destPath, '.git', 'HEAD'), 'utf8')
      expect(head).toContain('ref: refs/heads/')
    })

    it('should set up origin remote', async () => {
      const destPath = path.join(tempDir, 'cloned-repo')

      await cloneRepository(sourceRepo, destPath)

      const config = await fs.readFile(path.join(destPath, '.git', 'config'), 'utf8')
      expect(config).toContain('[remote "origin"]')
      expect(config).toContain(`url = ${sourceRepo}`)
    })

    it('should download objects from remote', async () => {
      const destPath = path.join(tempDir, 'cloned-repo')

      const result = await cloneRepository(sourceRepo, destPath)

      expect(result.objectsReceived).toBeDefined()
      expect(result.objectsReceived).toBeGreaterThanOrEqual(0)
    })
  })

  // ==========================================================================
  // Test 2: Clone with custom directory name
  // ==========================================================================
  describe('Clone with custom directory name', () => {
    it('should clone to specified directory', async () => {
      const destPath = path.join(tempDir, 'custom-name')

      const result = await cloneRepository(sourceRepo, destPath)

      expect(result.path).toBe(destPath)
      const exists = await fs.access(destPath).then(() => true).catch(() => false)
      expect(exists).toBe(true)
    })

    it('should use repo name when no directory specified', async () => {
      // cloneRepository should derive directory name from URL
      const url = 'https://github.com/example/my-project.git'
      const expectedDir = 'my-project'

      const derivedDir = getDefaultDirectory(url)

      expect(derivedDir).toBe(expectedDir)
    })

    it('should handle URLs without .git suffix', async () => {
      const url = 'https://github.com/example/my-project'
      const expectedDir = 'my-project'

      const derivedDir = getDefaultDirectory(url)

      expect(derivedDir).toBe(expectedDir)
    })

    it('should handle SSH URLs', async () => {
      const url = 'git@github.com:example/my-project.git'
      const expectedDir = 'my-project'

      const derivedDir = getDefaultDirectory(url)

      expect(derivedDir).toBe(expectedDir)
    })

    it('should handle file:// URLs', async () => {
      const url = 'file:///path/to/repo.git'
      const expectedDir = 'repo'

      const derivedDir = getDefaultDirectory(url)

      expect(derivedDir).toBe(expectedDir)
    })
  })

  // ==========================================================================
  // Test 3: Clone with --depth (shallow clone)
  // ==========================================================================
  describe('Shallow clone with --depth', () => {
    it('should create shallow clone with --depth option', async () => {
      const destPath = path.join(tempDir, 'shallow-clone')

      const result = await cloneShallow(sourceRepo, destPath, 1)

      expect(result.shallow).toBe(true)
    })

    it('should create .git/shallow file for shallow clone', async () => {
      const destPath = path.join(tempDir, 'shallow-clone')

      await cloneShallow(sourceRepo, destPath, 1)

      const shallowExists = await fs.access(path.join(destPath, '.git', 'shallow'))
        .then(() => true)
        .catch(() => false)
      expect(shallowExists).toBe(true)
    })

    it('should limit history to specified depth', async () => {
      const destPath = path.join(tempDir, 'shallow-clone')

      const result = await cloneShallow(sourceRepo, destPath, 5)

      expect(result.depth).toBe(5)
    })

    it('should handle --depth via CLI', async () => {
      const destPath = path.join(tempDir, 'shallow-clone')

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('clone', cloneCommand)

      const result = await cli.run(['clone', '--depth', '1', sourceRepo, destPath])

      expect(result.exitCode).toBe(0)
    })
  })

  // ==========================================================================
  // Test 4: Clone with --bare
  // ==========================================================================
  describe('Bare clone with --bare', () => {
    it('should create bare clone without working directory', async () => {
      const destPath = path.join(tempDir, 'bare-clone.git')

      const result = await cloneBare(sourceRepo, destPath)

      expect(result.bare).toBe(true)
    })

    it('should set core.bare to true in bare clone', async () => {
      const destPath = path.join(tempDir, 'bare-clone.git')

      await cloneBare(sourceRepo, destPath)

      const config = await fs.readFile(path.join(destPath, 'config'), 'utf8')
      expect(config).toContain('bare = true')
    })

    it('should not create working directory in bare clone', async () => {
      const destPath = path.join(tempDir, 'bare-clone.git')

      await cloneBare(sourceRepo, destPath)

      // In bare repo, objects are at top level, not in .git subdirectory
      const objectsExists = await fs.access(path.join(destPath, 'objects'))
        .then(() => true)
        .catch(() => false)
      const dotGitExists = await fs.access(path.join(destPath, '.git'))
        .then(() => true)
        .catch(() => false)

      expect(objectsExists).toBe(true)
      expect(dotGitExists).toBe(false)
    })

    it('should handle --bare via CLI', async () => {
      const destPath = path.join(tempDir, 'bare-clone.git')

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('clone', cloneCommand)

      const result = await cli.run(['clone', '--bare', sourceRepo, destPath])

      expect(result.exitCode).toBe(0)
    })
  })

  // ==========================================================================
  // Test 5: Clone with --mirror
  // ==========================================================================
  describe('Mirror clone with --mirror', () => {
    it('should create mirror clone', async () => {
      const destPath = path.join(tempDir, 'mirror-clone.git')

      const result = await cloneMirror(sourceRepo, destPath)

      expect(result.mirror).toBe(true)
    })

    it('should set up mirror refspec', async () => {
      const destPath = path.join(tempDir, 'mirror-clone.git')

      await cloneMirror(sourceRepo, destPath)

      const config = await fs.readFile(path.join(destPath, 'config'), 'utf8')
      expect(config).toContain('mirror = true')
    })

    it('should copy all refs in mirror clone', async () => {
      const destPath = path.join(tempDir, 'mirror-clone.git')

      const result = await cloneMirror(sourceRepo, destPath)

      expect(result.refs).toBeDefined()
      expect(result.refs.length).toBeGreaterThan(0)
    })

    it('should handle --mirror via CLI', async () => {
      const destPath = path.join(tempDir, 'mirror-clone.git')

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('clone', cloneCommand)

      const result = await cli.run(['clone', '--mirror', sourceRepo, destPath])

      expect(result.exitCode).toBe(0)
    })
  })

  // ==========================================================================
  // Test 6: Clone specific branch with --branch/-b
  // ==========================================================================
  describe('Clone specific branch', () => {
    it('should clone specific branch with --branch', async () => {
      const destPath = path.join(tempDir, 'branch-clone')

      const result = await cloneRepository(sourceRepo, destPath, { branch: 'main' })

      expect(result.branch).toBe('main')
    })

    it('should checkout specified branch after clone', async () => {
      const destPath = path.join(tempDir, 'branch-clone')

      await cloneRepository(sourceRepo, destPath, { branch: 'main' })

      const head = await fs.readFile(path.join(destPath, '.git', 'HEAD'), 'utf8')
      expect(head.trim()).toBe('ref: refs/heads/main')
    })

    it('should error when specified branch does not exist', async () => {
      const destPath = path.join(tempDir, 'branch-clone')

      await expect(cloneRepository(sourceRepo, destPath, { branch: 'nonexistent' }))
        .rejects.toThrow()
    })

    it('should handle -b via CLI', async () => {
      const destPath = path.join(tempDir, 'branch-clone')

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('clone', cloneCommand)

      const result = await cli.run(['clone', '-b', 'main', sourceRepo, destPath])

      expect(result.exitCode).toBe(0)
    })

    it('should handle --branch via CLI', async () => {
      const destPath = path.join(tempDir, 'branch-clone')

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('clone', cloneCommand)

      const result = await cli.run(['clone', '--branch', 'main', sourceRepo, destPath])

      expect(result.exitCode).toBe(0)
    })
  })

  // ==========================================================================
  // Test 7: Clone with --single-branch
  // ==========================================================================
  describe('Single branch clone', () => {
    it('should clone only single branch with --single-branch', async () => {
      const destPath = path.join(tempDir, 'single-branch-clone')

      const result = await cloneRepository(sourceRepo, destPath, {
        branch: 'main',
        singleBranch: true
      })

      expect(result.singleBranch).toBe(true)
    })

    it('should set up refspec for single branch only', async () => {
      const destPath = path.join(tempDir, 'single-branch-clone')

      await cloneRepository(sourceRepo, destPath, {
        branch: 'main',
        singleBranch: true
      })

      const config = await fs.readFile(path.join(destPath, '.git', 'config'), 'utf8')
      expect(config).toContain('refs/heads/main')
    })

    it('should handle --single-branch via CLI', async () => {
      const destPath = path.join(tempDir, 'single-branch-clone')

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('clone', cloneCommand)

      const result = await cli.run(['clone', '--single-branch', '-b', 'main', sourceRepo, destPath])

      expect(result.exitCode).toBe(0)
    })
  })

  // ==========================================================================
  // Test 8: Clone with --no-checkout
  // ==========================================================================
  describe('Clone without checkout', () => {
    it('should clone without checking out working tree with --no-checkout', async () => {
      const destPath = path.join(tempDir, 'no-checkout-clone')

      const result = await cloneRepository(sourceRepo, destPath, { noCheckout: true })

      expect(result.checkedOut).toBe(false)
    })

    it('should have empty working directory with --no-checkout', async () => {
      const destPath = path.join(tempDir, 'no-checkout-clone')

      await cloneRepository(sourceRepo, destPath, { noCheckout: true })

      const entries = await fs.readdir(destPath)
      // Only .git should exist, no working tree files
      expect(entries).toEqual(['.git'])
    })

    it('should handle --no-checkout via CLI', async () => {
      const destPath = path.join(tempDir, 'no-checkout-clone')

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('clone', cloneCommand)

      const result = await cli.run(['clone', '--no-checkout', sourceRepo, destPath])

      expect(result.exitCode).toBe(0)
    })
  })

  // ==========================================================================
  // Test 9: Clone with --origin
  // ==========================================================================
  describe('Clone with custom origin name', () => {
    it('should use custom remote name with --origin', async () => {
      const destPath = path.join(tempDir, 'custom-origin-clone')

      const result = await cloneRepository(sourceRepo, destPath, { origin: 'upstream' })

      expect(result.remoteName).toBe('upstream')
    })

    it('should configure custom remote name in config', async () => {
      const destPath = path.join(tempDir, 'custom-origin-clone')

      await cloneRepository(sourceRepo, destPath, { origin: 'upstream' })

      const config = await fs.readFile(path.join(destPath, '.git', 'config'), 'utf8')
      expect(config).toContain('[remote "upstream"]')
      expect(config).not.toContain('[remote "origin"]')
    })

    it('should handle --origin via CLI', async () => {
      const destPath = path.join(tempDir, 'custom-origin-clone')

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('clone', cloneCommand)

      const result = await cli.run(['clone', '--origin', 'upstream', sourceRepo, destPath])

      expect(result.exitCode).toBe(0)
    })

    it('should handle -o via CLI', async () => {
      const destPath = path.join(tempDir, 'custom-origin-clone')

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('clone', cloneCommand)

      const result = await cli.run(['clone', '-o', 'upstream', sourceRepo, destPath])

      expect(result.exitCode).toBe(0)
    })
  })

  // ==========================================================================
  // Test 10: Clone with --recursive/--recurse-submodules
  // ==========================================================================
  describe('Clone with submodules', () => {
    it('should clone submodules with --recursive', async () => {
      const destPath = path.join(tempDir, 'recursive-clone')

      const result = await cloneRepository(sourceRepo, destPath, { recursive: true })

      expect(result.submodulesInitialized).toBe(true)
    })

    it('should handle --recursive via CLI', async () => {
      const destPath = path.join(tempDir, 'recursive-clone')

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('clone', cloneCommand)

      const result = await cli.run(['clone', '--recursive', sourceRepo, destPath])

      expect(result.exitCode).toBe(0)
    })

    it('should handle --recurse-submodules via CLI', async () => {
      const destPath = path.join(tempDir, 'recursive-clone')

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('clone', cloneCommand)

      const result = await cli.run(['clone', '--recurse-submodules', sourceRepo, destPath])

      expect(result.exitCode).toBe(0)
    })
  })

  // ==========================================================================
  // Test 11: Clone progress and verbose output
  // ==========================================================================
  describe('Clone progress output', () => {
    it('should show progress by default', async () => {
      const destPath = path.join(tempDir, 'progress-clone')

      const capture = createOutputCapture()
      const ctx = createMockContext({
        cwd: tempDir,
        args: [sourceRepo, destPath],
        stdout: capture.stdout,
        stderr: capture.stderr
      })

      await cloneCommand(ctx)

      const allOutput = [...capture.output.stdout, ...capture.output.stderr].join('\n')
      expect(allOutput.length).toBeGreaterThan(0)
    })

    it('should suppress output with --quiet/-q', async () => {
      const destPath = path.join(tempDir, 'quiet-clone')

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('clone', cloneCommand)

      await cli.run(['clone', '--quiet', sourceRepo, destPath])

      // Quiet mode should minimize output
      expect(capture.output.stdout.join('\n')).toBe('')
    })

    it('should show verbose output with --verbose/-v', async () => {
      const destPath = path.join(tempDir, 'verbose-clone')

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('clone', cloneCommand)

      await cli.run(['clone', '--verbose', sourceRepo, destPath])

      const allOutput = [...capture.output.stdout, ...capture.output.stderr].join('\n')
      expect(allOutput.length).toBeGreaterThan(0)
    })
  })

  // ==========================================================================
  // Test 12: Error handling - invalid URL
  // ==========================================================================
  describe('Error handling - invalid URL', () => {
    it('should error for invalid URL', async () => {
      const destPath = path.join(tempDir, 'error-clone')

      await expect(cloneRepository('not-a-valid-url', destPath))
        .rejects.toThrow()
    })

    it('should return non-zero exit code for invalid URL via CLI', async () => {
      const destPath = path.join(tempDir, 'error-clone')

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('clone', cloneCommand)

      const result = await cli.run(['clone', 'not-a-valid-url', destPath])

      expect(result.exitCode).toBe(1)
    })

    it('should provide helpful error message for invalid URL', async () => {
      const destPath = path.join(tempDir, 'error-clone')

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('clone', cloneCommand)

      await cli.run(['clone', 'not-a-valid-url', destPath])

      expect(capture.output.stderr.join('\n')).toMatch(/invalid|url|repository/i)
    })
  })

  // ==========================================================================
  // Test 13: Error handling - destination exists
  // ==========================================================================
  describe('Error handling - destination exists', () => {
    it('should error when destination directory already exists', async () => {
      const destPath = path.join(tempDir, 'existing-dir')
      await fs.mkdir(destPath, { recursive: true })

      await expect(cloneRepository(sourceRepo, destPath))
        .rejects.toThrow(/already exists|destination path/i)
    })

    it('should error when destination is a file', async () => {
      const destPath = path.join(tempDir, 'existing-file')
      await fs.writeFile(destPath, 'content')

      await expect(cloneRepository(sourceRepo, destPath))
        .rejects.toThrow()
    })

    it('should return non-zero exit code when destination exists via CLI', async () => {
      const destPath = path.join(tempDir, 'existing-dir')
      await fs.mkdir(destPath, { recursive: true })

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('clone', cloneCommand)

      const result = await cli.run(['clone', sourceRepo, destPath])

      expect(result.exitCode).toBe(1)
    })
  })

  // ==========================================================================
  // Test 14: Error handling - network errors
  // ==========================================================================
  describe('Error handling - network errors', () => {
    it('should handle network errors gracefully', async () => {
      const destPath = path.join(tempDir, 'network-error-clone')

      await expect(cloneRepository('https://nonexistent.example.com/repo.git', destPath))
        .rejects.toThrow()
    })

    it('should handle authentication failures', async () => {
      const destPath = path.join(tempDir, 'auth-error-clone')

      await expect(cloneRepository('https://github.com/private/repo.git', destPath))
        .rejects.toThrow()
    })

    it('should clean up partial clone on failure', async () => {
      const destPath = path.join(tempDir, 'failed-clone')

      try {
        await cloneRepository('https://nonexistent.example.com/repo.git', destPath)
      } catch {
        // Expected to fail
      }

      const exists = await fs.access(destPath).then(() => true).catch(() => false)
      expect(exists).toBe(false)
    })
  })

  // ==========================================================================
  // Test 15: Error handling - missing URL argument
  // ==========================================================================
  describe('Error handling - missing arguments', () => {
    it('should error when no URL is provided via CLI', async () => {
      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('clone', cloneCommand)

      const result = await cli.run(['clone'])

      expect(result.exitCode).toBe(1)
      expect(capture.output.stderr.join('\n')).toMatch(/repository|url|missing/i)
    })
  })

  // ==========================================================================
  // Test 16: URL parsing
  // ==========================================================================
  describe('URL parsing', () => {
    it('should parse HTTPS URLs', () => {
      const parsed = parseCloneUrl('https://github.com/owner/repo.git')

      expect(parsed.protocol).toBe('https')
      expect(parsed.host).toBe('github.com')
      expect(parsed.owner).toBe('owner')
      expect(parsed.repo).toBe('repo')
    })

    it('should parse SSH URLs', () => {
      const parsed = parseCloneUrl('git@github.com:owner/repo.git')

      expect(parsed.protocol).toBe('ssh')
      expect(parsed.host).toBe('github.com')
      expect(parsed.owner).toBe('owner')
      expect(parsed.repo).toBe('repo')
    })

    it('should parse git:// URLs', () => {
      const parsed = parseCloneUrl('git://github.com/owner/repo.git')

      expect(parsed.protocol).toBe('git')
      expect(parsed.host).toBe('github.com')
      expect(parsed.owner).toBe('owner')
      expect(parsed.repo).toBe('repo')
    })

    it('should parse file:// URLs', () => {
      const parsed = parseCloneUrl('file:///path/to/repo.git')

      expect(parsed.protocol).toBe('file')
      expect(parsed.path).toBe('/path/to/repo.git')
    })

    it('should parse local paths', () => {
      const parsed = parseCloneUrl('/path/to/local/repo')

      expect(parsed.protocol).toBe('file')
      expect(parsed.path).toBe('/path/to/local/repo')
    })

    it('should handle URLs with ports', () => {
      const parsed = parseCloneUrl('https://github.com:8443/owner/repo.git')

      expect(parsed.host).toBe('github.com')
      expect(parsed.port).toBe(8443)
    })

    it('should handle URLs with userinfo', () => {
      const parsed = parseCloneUrl('https://user:pass@github.com/owner/repo.git')

      expect(parsed.user).toBe('user')
    })
  })

  // ==========================================================================
  // Test 17: Clone with --jobs/-j for parallel submodule fetch
  // ==========================================================================
  describe('Parallel submodule fetch', () => {
    it('should accept --jobs option for parallel submodule fetch', async () => {
      const destPath = path.join(tempDir, 'parallel-clone')

      const result = await cloneRepository(sourceRepo, destPath, {
        recursive: true,
        jobs: 4
      })

      expect(result.jobs).toBe(4)
    })

    it('should handle -j via CLI', async () => {
      const destPath = path.join(tempDir, 'parallel-clone')

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('clone', cloneCommand)

      const result = await cli.run(['clone', '--recursive', '-j', '4', sourceRepo, destPath])

      expect(result.exitCode).toBe(0)
    })
  })

  // ==========================================================================
  // Test 18: Clone with --filter for partial clone
  // ==========================================================================
  describe('Partial clone with --filter', () => {
    it('should create partial clone with blob filter', async () => {
      const destPath = path.join(tempDir, 'partial-clone')

      const result = await cloneRepository(sourceRepo, destPath, {
        filter: 'blob:none'
      })

      expect(result.partial).toBe(true)
      expect(result.filter).toBe('blob:none')
    })

    it('should handle --filter via CLI', async () => {
      const destPath = path.join(tempDir, 'partial-clone')

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('clone', cloneCommand)

      const result = await cli.run(['clone', '--filter', 'blob:none', sourceRepo, destPath])

      expect(result.exitCode).toBe(0)
    })
  })

  // ==========================================================================
  // CLI Integration tests
  // ==========================================================================
  describe('CLI Integration', () => {
    it('should register clone command with CLI', async () => {
      const cli = createCLI()
      cli.registerCommand('clone', cloneCommand)

      const result = await cli.run(['clone', '--help'])

      expect(result.command).toBe('clone')
    })

    it('should accept URL as first positional argument', async () => {
      const destPath = path.join(tempDir, 'positional-clone')

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })

      let receivedCtx: CommandContext | null = null
      cli.registerCommand('clone', (ctx) => {
        receivedCtx = ctx
      })

      await cli.run(['clone', sourceRepo, destPath])

      expect(receivedCtx).toBeDefined()
      expect(receivedCtx!.args[0]).toBe(sourceRepo)
    })

    it('should accept directory as second positional argument', async () => {
      const destPath = path.join(tempDir, 'positional-clone')

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })

      let receivedCtx: CommandContext | null = null
      cli.registerCommand('clone', (ctx) => {
        receivedCtx = ctx
      })

      await cli.run(['clone', sourceRepo, destPath])

      expect(receivedCtx).toBeDefined()
      expect(receivedCtx!.args[1]).toBe(destPath)
    })

    it('should show help with --help', async () => {
      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('clone', cloneCommand)

      await cli.run(['clone', '--help'])

      const output = capture.output.stdout.join('\n')
      expect(output).toMatch(/clone/i)
    })
  })
})

// ============================================================================
// Module Export Tests
// ============================================================================

describe('Clone Module Exports', () => {
  it('should export cloneCommand function', async () => {
    const module = await import('../../../src/cli/commands/clone')
    expect(typeof module.cloneCommand).toBe('function')
  })

  it('should export cloneRepository function', async () => {
    const module = await import('../../../src/cli/commands/clone')
    expect(typeof module.cloneRepository).toBe('function')
  })

  it('should export cloneShallow function', async () => {
    const module = await import('../../../src/cli/commands/clone')
    expect(typeof module.cloneShallow).toBe('function')
  })

  it('should export cloneBare function', async () => {
    const module = await import('../../../src/cli/commands/clone')
    expect(typeof module.cloneBare).toBe('function')
  })

  it('should export cloneMirror function', async () => {
    const module = await import('../../../src/cli/commands/clone')
    expect(typeof module.cloneMirror).toBe('function')
  })

  it('should export parseCloneUrl function', async () => {
    const module = await import('../../../src/cli/commands/clone')
    expect(typeof module.parseCloneUrl).toBe('function')
  })

  it('should export getDefaultDirectory function', async () => {
    const module = await import('../../../src/cli/commands/clone')
    expect(typeof module.getDefaultDirectory).toBe('function')
  })

  it('should export CloneResult type', async () => {
    // Type check - this verifies the export exists at compile time
    const result: CloneResult = {
      success: true,
      path: '/path/to/repo',
      objectsReceived: 0,
      branch: 'main',
      remoteName: 'origin'
    }
    expect(result.success).toBe(true)
  })

  it('should export CloneOptions type', async () => {
    const opts: CloneOptions = {
      branch: 'main',
      depth: 1,
      bare: false,
      mirror: false,
      origin: 'origin',
      recursive: false
    }
    expect(opts.branch).toBe('main')
  })
})
