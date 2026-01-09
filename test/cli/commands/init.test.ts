/**
 * gitx init command tests
 *
 * RED phase tests for the init command implementation.
 * These tests verify the init command creates a new git repository.
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import * as fs from 'fs/promises'
import * as path from 'path'
import * as os from 'os'
import {
  initCommand,
  initRepository,
  initBare,
  createInitialBranch,
  type InitOptions,
  type InitResult
} from '../../../src/cli/commands/init'
import { createCLI, type CommandContext } from '../../../src/cli/index'

// ============================================================================
// Test Helpers
// ============================================================================

/**
 * Create a temporary directory for testing
 */
async function createTempDir(): Promise<string> {
  return await fs.mkdtemp(path.join(os.tmpdir(), 'gitx-init-test-'))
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

describe('gitx init command', () => {
  let tempDir: string

  beforeEach(async () => {
    tempDir = await createTempDir()
  })

  afterEach(async () => {
    await removeTempDir(tempDir)
  })

  // ==========================================================================
  // Test 1: Basic repository initialization
  // ==========================================================================
  describe('Basic repository initialization', () => {
    it('should create a new git repository in the current directory', async () => {
      const result = await initRepository(tempDir)

      expect(result.success).toBe(true)
      expect(result.path).toBe(tempDir)
    })

    it('should create .git directory', async () => {
      await initRepository(tempDir)

      const gitDirExists = await fs.access(path.join(tempDir, '.git'))
        .then(() => true)
        .catch(() => false)
      expect(gitDirExists).toBe(true)
    })

    it('should create .git as a directory, not a file', async () => {
      await initRepository(tempDir)

      const stat = await fs.stat(path.join(tempDir, '.git'))
      expect(stat.isDirectory()).toBe(true)
    })

    it('should return the path to the initialized repository', async () => {
      const result = await initRepository(tempDir)

      expect(result.gitDir).toBe(path.join(tempDir, '.git'))
    })
  })

  // ==========================================================================
  // Test 2: Git directory structure
  // ==========================================================================
  describe('Git directory structure', () => {
    it('should create objects directory', async () => {
      await initRepository(tempDir)

      const objectsExists = await fs.access(path.join(tempDir, '.git', 'objects'))
        .then(() => true)
        .catch(() => false)
      expect(objectsExists).toBe(true)
    })

    it('should create objects/pack directory', async () => {
      await initRepository(tempDir)

      const packExists = await fs.access(path.join(tempDir, '.git', 'objects', 'pack'))
        .then(() => true)
        .catch(() => false)
      expect(packExists).toBe(true)
    })

    it('should create objects/info directory', async () => {
      await initRepository(tempDir)

      const infoExists = await fs.access(path.join(tempDir, '.git', 'objects', 'info'))
        .then(() => true)
        .catch(() => false)
      expect(infoExists).toBe(true)
    })

    it('should create refs directory', async () => {
      await initRepository(tempDir)

      const refsExists = await fs.access(path.join(tempDir, '.git', 'refs'))
        .then(() => true)
        .catch(() => false)
      expect(refsExists).toBe(true)
    })

    it('should create refs/heads directory', async () => {
      await initRepository(tempDir)

      const headsExists = await fs.access(path.join(tempDir, '.git', 'refs', 'heads'))
        .then(() => true)
        .catch(() => false)
      expect(headsExists).toBe(true)
    })

    it('should create refs/tags directory', async () => {
      await initRepository(tempDir)

      const tagsExists = await fs.access(path.join(tempDir, '.git', 'refs', 'tags'))
        .then(() => true)
        .catch(() => false)
      expect(tagsExists).toBe(true)
    })

    it('should create hooks directory', async () => {
      await initRepository(tempDir)

      const hooksExists = await fs.access(path.join(tempDir, '.git', 'hooks'))
        .then(() => true)
        .catch(() => false)
      expect(hooksExists).toBe(true)
    })

    it('should create info directory', async () => {
      await initRepository(tempDir)

      const infoExists = await fs.access(path.join(tempDir, '.git', 'info'))
        .then(() => true)
        .catch(() => false)
      expect(infoExists).toBe(true)
    })
  })

  // ==========================================================================
  // Test 3: HEAD file
  // ==========================================================================
  describe('HEAD file', () => {
    it('should create HEAD file', async () => {
      await initRepository(tempDir)

      const headExists = await fs.access(path.join(tempDir, '.git', 'HEAD'))
        .then(() => true)
        .catch(() => false)
      expect(headExists).toBe(true)
    })

    it('should point HEAD to refs/heads/main by default', async () => {
      await initRepository(tempDir)

      const head = await fs.readFile(path.join(tempDir, '.git', 'HEAD'), 'utf8')
      expect(head.trim()).toBe('ref: refs/heads/main')
    })

    it('should point HEAD to refs/heads/master when configured', async () => {
      await initRepository(tempDir, { initialBranch: 'master' })

      const head = await fs.readFile(path.join(tempDir, '.git', 'HEAD'), 'utf8')
      expect(head.trim()).toBe('ref: refs/heads/master')
    })
  })

  // ==========================================================================
  // Test 4: Config file
  // ==========================================================================
  describe('Config file', () => {
    it('should create config file', async () => {
      await initRepository(tempDir)

      const configExists = await fs.access(path.join(tempDir, '.git', 'config'))
        .then(() => true)
        .catch(() => false)
      expect(configExists).toBe(true)
    })

    it('should set repositoryformatversion to 0', async () => {
      await initRepository(tempDir)

      const config = await fs.readFile(path.join(tempDir, '.git', 'config'), 'utf8')
      expect(config).toContain('repositoryformatversion = 0')
    })

    it('should set filemode', async () => {
      await initRepository(tempDir)

      const config = await fs.readFile(path.join(tempDir, '.git', 'config'), 'utf8')
      expect(config).toMatch(/filemode\s*=\s*(true|false)/)
    })

    it('should set bare to false for normal repository', async () => {
      await initRepository(tempDir)

      const config = await fs.readFile(path.join(tempDir, '.git', 'config'), 'utf8')
      expect(config).toContain('bare = false')
    })

    it('should contain [core] section', async () => {
      await initRepository(tempDir)

      const config = await fs.readFile(path.join(tempDir, '.git', 'config'), 'utf8')
      expect(config).toContain('[core]')
    })
  })

  // ==========================================================================
  // Test 5: Description file
  // ==========================================================================
  describe('Description file', () => {
    it('should create description file', async () => {
      await initRepository(tempDir)

      const descExists = await fs.access(path.join(tempDir, '.git', 'description'))
        .then(() => true)
        .catch(() => false)
      expect(descExists).toBe(true)
    })

    it('should contain default description text', async () => {
      await initRepository(tempDir)

      const desc = await fs.readFile(path.join(tempDir, '.git', 'description'), 'utf8')
      expect(desc).toMatch(/unnamed repository|Unnamed repository/i)
    })
  })

  // ==========================================================================
  // Test 6: info/exclude file
  // ==========================================================================
  describe('info/exclude file', () => {
    it('should create info/exclude file', async () => {
      await initRepository(tempDir)

      const excludeExists = await fs.access(path.join(tempDir, '.git', 'info', 'exclude'))
        .then(() => true)
        .catch(() => false)
      expect(excludeExists).toBe(true)
    })

    it('should contain example exclude patterns', async () => {
      await initRepository(tempDir)

      const exclude = await fs.readFile(path.join(tempDir, '.git', 'info', 'exclude'), 'utf8')
      expect(exclude.length).toBeGreaterThan(0)
    })
  })

  // ==========================================================================
  // Test 7: Initialize with directory path
  // ==========================================================================
  describe('Initialize with directory path', () => {
    it('should initialize repository at specified path', async () => {
      const subDir = path.join(tempDir, 'my-repo')

      const result = await initRepository(subDir)

      expect(result.path).toBe(subDir)
      const gitDirExists = await fs.access(path.join(subDir, '.git'))
        .then(() => true)
        .catch(() => false)
      expect(gitDirExists).toBe(true)
    })

    it('should create the directory if it does not exist', async () => {
      const newDir = path.join(tempDir, 'new-repo')

      await initRepository(newDir)

      const dirExists = await fs.access(newDir)
        .then(() => true)
        .catch(() => false)
      expect(dirExists).toBe(true)
    })

    it('should create nested directories if needed', async () => {
      const nestedDir = path.join(tempDir, 'nested', 'deep', 'repo')

      await initRepository(nestedDir)

      const gitDirExists = await fs.access(path.join(nestedDir, '.git'))
        .then(() => true)
        .catch(() => false)
      expect(gitDirExists).toBe(true)
    })

    it('should handle path via CLI positional argument', async () => {
      const subDir = path.join(tempDir, 'cli-repo')

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('init', initCommand)

      const result = await cli.run(['init', subDir])

      expect(result.exitCode).toBe(0)
    })
  })

  // ==========================================================================
  // Test 8: Bare repository with --bare
  // ==========================================================================
  describe('Bare repository with --bare', () => {
    it('should create bare repository with --bare flag', async () => {
      const result = await initBare(tempDir)

      expect(result.bare).toBe(true)
    })

    it('should set bare = true in config for bare repository', async () => {
      await initBare(tempDir)

      const config = await fs.readFile(path.join(tempDir, 'config'), 'utf8')
      expect(config).toContain('bare = true')
    })

    it('should create objects directly in bare repository', async () => {
      await initBare(tempDir)

      const objectsExists = await fs.access(path.join(tempDir, 'objects'))
        .then(() => true)
        .catch(() => false)
      expect(objectsExists).toBe(true)
    })

    it('should create refs directly in bare repository', async () => {
      await initBare(tempDir)

      const refsExists = await fs.access(path.join(tempDir, 'refs'))
        .then(() => true)
        .catch(() => false)
      expect(refsExists).toBe(true)
    })

    it('should NOT create .git subdirectory in bare repository', async () => {
      await initBare(tempDir)

      const dotGitExists = await fs.access(path.join(tempDir, '.git'))
        .then(() => true)
        .catch(() => false)
      expect(dotGitExists).toBe(false)
    })

    it('should handle --bare via CLI', async () => {
      const bareDir = path.join(tempDir, 'bare-repo.git')

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('init', initCommand)

      const result = await cli.run(['init', '--bare', bareDir])

      expect(result.exitCode).toBe(0)
    })
  })

  // ==========================================================================
  // Test 9: Initial branch with --initial-branch / -b
  // ==========================================================================
  describe('Initial branch with --initial-branch / -b', () => {
    it('should use specified initial branch name', async () => {
      await initRepository(tempDir, { initialBranch: 'develop' })

      const head = await fs.readFile(path.join(tempDir, '.git', 'HEAD'), 'utf8')
      expect(head.trim()).toBe('ref: refs/heads/develop')
    })

    it('should handle --initial-branch via CLI', async () => {
      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('init', initCommand)

      const result = await cli.run(['init', '--initial-branch', 'develop', tempDir])

      expect(result.exitCode).toBe(0)
    })

    it('should handle -b via CLI', async () => {
      const subDir = path.join(tempDir, 'branch-test')

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('init', initCommand)

      const result = await cli.run(['init', '-b', 'trunk', subDir])

      expect(result.exitCode).toBe(0)
    })

    it('should validate branch name format', async () => {
      // Invalid branch names should be rejected
      await expect(initRepository(tempDir, { initialBranch: '' }))
        .rejects.toThrow(/invalid|branch name/i)
    })

    it('should reject branch names with invalid characters', async () => {
      await expect(initRepository(tempDir, { initialBranch: 'invalid..branch' }))
        .rejects.toThrow(/invalid|branch name/i)
    })

    it('should allow underscores in branch names', async () => {
      const result = await initRepository(tempDir, { initialBranch: 'my_branch' })

      expect(result.success).toBe(true)
    })

    it('should allow hyphens in branch names', async () => {
      const result = await initRepository(tempDir, { initialBranch: 'my-branch' })

      expect(result.success).toBe(true)
    })

    it('should allow slashes in branch names', async () => {
      const result = await initRepository(tempDir, { initialBranch: 'feature/my-feature' })

      expect(result.success).toBe(true)
    })
  })

  // ==========================================================================
  // Test 10: Re-initialization
  // ==========================================================================
  describe('Re-initialization of existing repository', () => {
    it('should reinitialize existing repository without error', async () => {
      // First init
      await initRepository(tempDir)

      // Second init
      const result = await initRepository(tempDir)

      expect(result.success).toBe(true)
      expect(result.reinitialized).toBe(true)
    })

    it('should preserve existing objects on reinit', async () => {
      await initRepository(tempDir)

      // Create a mock object
      const objectDir = path.join(tempDir, '.git', 'objects', 'ab')
      await fs.mkdir(objectDir, { recursive: true })
      await fs.writeFile(path.join(objectDir, 'cdef1234'), 'mock object')

      // Reinitialize
      await initRepository(tempDir)

      // Object should still exist
      const objectExists = await fs.access(path.join(objectDir, 'cdef1234'))
        .then(() => true)
        .catch(() => false)
      expect(objectExists).toBe(true)
    })

    it('should preserve existing refs on reinit', async () => {
      await initRepository(tempDir)

      // Create a mock ref
      await fs.writeFile(
        path.join(tempDir, '.git', 'refs', 'heads', 'main'),
        'a'.repeat(40) + '\n'
      )

      // Reinitialize
      await initRepository(tempDir)

      // Ref should still exist
      const refContent = await fs.readFile(
        path.join(tempDir, '.git', 'refs', 'heads', 'main'),
        'utf8'
      )
      expect(refContent.trim()).toBe('a'.repeat(40))
    })

    it('should preserve existing config on reinit', async () => {
      await initRepository(tempDir)

      // Add custom config
      const configPath = path.join(tempDir, '.git', 'config')
      const existingConfig = await fs.readFile(configPath, 'utf8')
      await fs.writeFile(configPath, existingConfig + '\n[custom]\n\tfoo = bar\n')

      // Reinitialize
      await initRepository(tempDir)

      const newConfig = await fs.readFile(configPath, 'utf8')
      expect(newConfig).toContain('foo = bar')
    })

    it('should output reinitialize message', async () => {
      await initRepository(tempDir)

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('init', initCommand)

      await cli.run(['init', tempDir])

      const output = capture.output.stdout.join('\n')
      expect(output).toMatch(/reinitialize|existing/i)
    })
  })

  // ==========================================================================
  // Test 11: Shared repository with --shared
  // ==========================================================================
  describe('Shared repository with --shared', () => {
    it('should set group permissions with --shared=group', async () => {
      const result = await initRepository(tempDir, { shared: 'group' })

      expect(result.shared).toBe('group')
    })

    it('should set world permissions with --shared=all', async () => {
      const result = await initRepository(tempDir, { shared: 'all' })

      expect(result.shared).toBe('all')
    })

    it('should handle --shared via CLI', async () => {
      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('init', initCommand)

      const result = await cli.run(['init', '--shared=group', tempDir])

      expect(result.exitCode).toBe(0)
    })

    it('should set core.sharedRepository in config', async () => {
      await initRepository(tempDir, { shared: 'group' })

      const config = await fs.readFile(path.join(tempDir, '.git', 'config'), 'utf8')
      expect(config).toMatch(/sharedRepository|sharedrepository/i)
    })
  })

  // ==========================================================================
  // Test 12: Template directory with --template
  // ==========================================================================
  describe('Template directory with --template', () => {
    it('should use specified template directory', async () => {
      const templateDir = path.join(tempDir, 'my-template')
      await fs.mkdir(path.join(templateDir, 'hooks'), { recursive: true })
      await fs.writeFile(path.join(templateDir, 'hooks', 'pre-commit'), '#!/bin/sh\necho hello')

      const repoDir = path.join(tempDir, 'new-repo')
      await initRepository(repoDir, { template: templateDir })

      const hookExists = await fs.access(path.join(repoDir, '.git', 'hooks', 'pre-commit'))
        .then(() => true)
        .catch(() => false)
      expect(hookExists).toBe(true)
    })

    it('should handle --template via CLI', async () => {
      const templateDir = path.join(tempDir, 'template')
      await fs.mkdir(templateDir, { recursive: true })
      const repoDir = path.join(tempDir, 'new-repo')

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('init', initCommand)

      const result = await cli.run(['init', '--template', templateDir, repoDir])

      expect(result.exitCode).toBe(0)
    })

    it('should copy files from template directory', async () => {
      const templateDir = path.join(tempDir, 'my-template')
      await fs.mkdir(path.join(templateDir, 'info'), { recursive: true })
      await fs.writeFile(path.join(templateDir, 'info', 'exclude'), '# Custom exclude')

      const repoDir = path.join(tempDir, 'new-repo')
      await initRepository(repoDir, { template: templateDir })

      const exclude = await fs.readFile(path.join(repoDir, '.git', 'info', 'exclude'), 'utf8')
      expect(exclude).toContain('Custom exclude')
    })
  })

  // ==========================================================================
  // Test 13: Quiet mode with --quiet / -q
  // ==========================================================================
  describe('Quiet mode with --quiet / -q', () => {
    it('should suppress output with --quiet', async () => {
      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('init', initCommand)

      await cli.run(['init', '--quiet', tempDir])

      expect(capture.output.stdout.join('\n')).toBe('')
    })

    it('should suppress output with -q', async () => {
      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('init', initCommand)

      const subDir = path.join(tempDir, 'quiet-test')
      await cli.run(['init', '-q', subDir])

      expect(capture.output.stdout.join('\n')).toBe('')
    })

    it('should still return success even in quiet mode', async () => {
      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('init', initCommand)

      const subDir = path.join(tempDir, 'quiet-test')
      const result = await cli.run(['init', '-q', subDir])

      expect(result.exitCode).toBe(0)
    })
  })

  // ==========================================================================
  // Test 14: Separate git directory with --separate-git-dir
  // ==========================================================================
  describe('Separate git directory with --separate-git-dir', () => {
    it('should create .git as a file pointing to separate git directory', async () => {
      const repoDir = path.join(tempDir, 'repo')
      const gitDir = path.join(tempDir, 'gitdir')

      await initRepository(repoDir, { separateGitDir: gitDir })

      const dotGitStat = await fs.stat(path.join(repoDir, '.git'))
      expect(dotGitStat.isFile()).toBe(true)
    })

    it('should contain gitdir reference in .git file', async () => {
      const repoDir = path.join(tempDir, 'repo')
      const gitDir = path.join(tempDir, 'gitdir')

      await initRepository(repoDir, { separateGitDir: gitDir })

      const dotGitContent = await fs.readFile(path.join(repoDir, '.git'), 'utf8')
      expect(dotGitContent).toContain('gitdir:')
      expect(dotGitContent).toContain(gitDir)
    })

    it('should create git directory at specified location', async () => {
      const repoDir = path.join(tempDir, 'repo')
      const gitDir = path.join(tempDir, 'gitdir')

      await initRepository(repoDir, { separateGitDir: gitDir })

      const objectsExists = await fs.access(path.join(gitDir, 'objects'))
        .then(() => true)
        .catch(() => false)
      expect(objectsExists).toBe(true)
    })

    it('should handle --separate-git-dir via CLI', async () => {
      const repoDir = path.join(tempDir, 'repo')
      const gitDir = path.join(tempDir, 'gitdir')

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('init', initCommand)

      const result = await cli.run(['init', '--separate-git-dir', gitDir, repoDir])

      expect(result.exitCode).toBe(0)
    })
  })

  // ==========================================================================
  // Test 15: Error handling
  // ==========================================================================
  describe('Error handling', () => {
    it('should error when trying to init inside an existing .git directory', async () => {
      await initRepository(tempDir)

      await expect(initRepository(path.join(tempDir, '.git')))
        .rejects.toThrow()
    })

    it('should error when path is a file', async () => {
      const filePath = path.join(tempDir, 'a-file')
      await fs.writeFile(filePath, 'content')

      await expect(initRepository(filePath))
        .rejects.toThrow(/not a directory|is a file/i)
    })

    it('should return non-zero exit code on error via CLI', async () => {
      const filePath = path.join(tempDir, 'a-file')
      await fs.writeFile(filePath, 'content')

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('init', initCommand)

      const result = await cli.run(['init', filePath])

      expect(result.exitCode).toBe(1)
    })

    it('should provide helpful error message', async () => {
      const filePath = path.join(tempDir, 'a-file')
      await fs.writeFile(filePath, 'content')

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('init', initCommand)

      await cli.run(['init', filePath])

      expect(capture.output.stderr.join('\n')).toMatch(/not a directory|is a file|error/i)
    })
  })

  // ==========================================================================
  // Test 16: Output messages
  // ==========================================================================
  describe('Output messages', () => {
    it('should output initialized message', async () => {
      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('init', initCommand)

      await cli.run(['init', tempDir])

      const output = capture.output.stdout.join('\n')
      expect(output).toMatch(/initialized|created/i)
    })

    it('should include repository path in output', async () => {
      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('init', initCommand)

      await cli.run(['init', tempDir])

      const output = capture.output.stdout.join('\n')
      expect(output).toContain(tempDir)
    })

    it('should indicate if bare repository', async () => {
      const bareDir = path.join(tempDir, 'bare.git')

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('init', initCommand)

      await cli.run(['init', '--bare', bareDir])

      const output = capture.output.stdout.join('\n')
      expect(output).toMatch(/bare/i)
    })
  })

  // ==========================================================================
  // Test 17: CLI Integration tests
  // ==========================================================================
  describe('CLI Integration', () => {
    it('should register init command with CLI', async () => {
      const cli = createCLI()
      cli.registerCommand('init', initCommand)

      const result = await cli.run(['init', '--help'])

      expect(result.command).toBe('init')
    })

    it('should accept directory as positional argument', async () => {
      const subDir = path.join(tempDir, 'positional-arg')

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('init', initCommand)

      const result = await cli.run(['init', subDir])

      expect(result.exitCode).toBe(0)
    })

    it('should use current directory when no path specified', async () => {
      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr,
        cwd: tempDir
      })
      cli.registerCommand('init', initCommand)

      const result = await cli.run(['init'])

      expect(result.exitCode).toBe(0)
      const gitDirExists = await fs.access(path.join(tempDir, '.git'))
        .then(() => true)
        .catch(() => false)
      expect(gitDirExists).toBe(true)
    })

    it('should show help with --help', async () => {
      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('init', initCommand)

      await cli.run(['init', '--help'])

      const output = capture.output.stdout.join('\n')
      expect(output).toMatch(/init/i)
    })
  })

  // ==========================================================================
  // Test 18: createInitialBranch helper
  // ==========================================================================
  describe('createInitialBranch helper', () => {
    it('should return main as default branch name', () => {
      const branchName = createInitialBranch()

      expect(branchName).toBe('main')
    })

    it('should return specified branch name', () => {
      const branchName = createInitialBranch('develop')

      expect(branchName).toBe('develop')
    })

    it('should validate branch name', () => {
      expect(() => createInitialBranch('invalid..name')).toThrow()
    })
  })

  // ==========================================================================
  // Test 19: Object format version with --object-format
  // ==========================================================================
  describe('Object format version with --object-format', () => {
    it('should support sha1 object format', async () => {
      const result = await initRepository(tempDir, { objectFormat: 'sha1' })

      expect(result.objectFormat).toBe('sha1')
    })

    it('should support sha256 object format', async () => {
      const result = await initRepository(tempDir, { objectFormat: 'sha256' })

      expect(result.objectFormat).toBe('sha256')
    })

    it('should handle --object-format via CLI', async () => {
      const subDir = path.join(tempDir, 'sha256-repo')

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('init', initCommand)

      const result = await cli.run(['init', '--object-format', 'sha256', subDir])

      expect(result.exitCode).toBe(0)
    })
  })
})

// ============================================================================
// Module Export Tests
// ============================================================================

describe('Init Module Exports', () => {
  it('should export initCommand function', async () => {
    const module = await import('../../../src/cli/commands/init')
    expect(typeof module.initCommand).toBe('function')
  })

  it('should export initRepository function', async () => {
    const module = await import('../../../src/cli/commands/init')
    expect(typeof module.initRepository).toBe('function')
  })

  it('should export initBare function', async () => {
    const module = await import('../../../src/cli/commands/init')
    expect(typeof module.initBare).toBe('function')
  })

  it('should export createInitialBranch function', async () => {
    const module = await import('../../../src/cli/commands/init')
    expect(typeof module.createInitialBranch).toBe('function')
  })

  it('should export InitResult type', async () => {
    // Type check - this verifies the export exists at compile time
    const result: InitResult = {
      success: true,
      path: '/path/to/repo',
      gitDir: '/path/to/repo/.git',
      bare: false,
      reinitialized: false
    }
    expect(result.success).toBe(true)
  })

  it('should export InitOptions type', async () => {
    const opts: InitOptions = {
      bare: false,
      initialBranch: 'main',
      shared: 'false',
      quiet: false
    }
    expect(opts.bare).toBe(false)
  })
})
