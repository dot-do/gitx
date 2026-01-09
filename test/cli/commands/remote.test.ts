/**
 * gitx remote command tests
 *
 * RED phase tests for the remote command implementation.
 * These tests verify remote management including listing, adding, removing,
 * renaming remotes, and showing/setting URLs.
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import * as fs from 'fs/promises'
import * as path from 'path'
import * as os from 'os'
import {
  remoteCommand,
  listRemotes,
  addRemote,
  removeRemote,
  renameRemote,
  getRemoteUrl,
  setRemoteUrl,
  getRemotePushUrl,
  setRemotePushUrl,
  showRemote,
  pruneRemote,
  type RemoteInfo,
  type RemoteShowInfo
} from '../../../src/cli/commands/remote'
import { createCLI, type CommandContext } from '../../../src/cli/index'

// ============================================================================
// Test Helpers
// ============================================================================

/**
 * Create a temporary directory for testing
 */
async function createTempDir(): Promise<string> {
  return await fs.mkdtemp(path.join(os.tmpdir(), 'gitx-remote-test-'))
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
    pushUrl?: string
    refs?: Array<{ ref: string; sha: string }>
  }>
} = {}): Promise<string> {
  const gitDir = path.join(basePath, '.git')

  // Create basic git structure
  await fs.mkdir(gitDir, { recursive: true })
  await fs.mkdir(path.join(gitDir, 'objects'), { recursive: true })
  await fs.mkdir(path.join(gitDir, 'refs', 'heads'), { recursive: true })
  await fs.mkdir(path.join(gitDir, 'refs', 'remotes'), { recursive: true })

  // Write HEAD
  const branchName = options.branch ?? 'main'
  await fs.writeFile(path.join(gitDir, 'HEAD'), `ref: refs/heads/${branchName}\n`)

  // Write branch ref
  await fs.writeFile(
    path.join(gitDir, 'refs', 'heads', branchName),
    'a'.repeat(40) + '\n'
  )

  // Build config
  let config = `[core]
\trepositoryformatversion = 0
\tfilemode = true
\tbare = false
`

  // Add remotes to config
  if (options.remotes) {
    for (const remote of options.remotes) {
      config += `[remote "${remote.name}"]\n`
      config += `\turl = ${remote.url}\n`
      if (remote.pushUrl) {
        config += `\tpushurl = ${remote.pushUrl}\n`
      }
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

describe('gitx remote command', () => {
  let tempDir: string

  beforeEach(async () => {
    tempDir = await createTempDir()
  })

  afterEach(async () => {
    await removeTempDir(tempDir)
  })

  // ==========================================================================
  // 1. List remotes (basic and verbose)
  // ==========================================================================
  describe('List remotes', () => {
    it('should list all configured remotes', async () => {
      await createMockGitRepo(tempDir, {
        remotes: [
          { name: 'origin', url: 'https://github.com/example/repo.git' },
          { name: 'upstream', url: 'https://github.com/upstream/repo.git' }
        ]
      })

      const remotes = await listRemotes(tempDir)

      expect(remotes).toHaveLength(2)
      expect(remotes.map(r => r.name)).toContain('origin')
      expect(remotes.map(r => r.name)).toContain('upstream')
    })

    it('should return empty array when no remotes are configured', async () => {
      await createMockGitRepo(tempDir, { remotes: [] })

      const remotes = await listRemotes(tempDir)

      expect(remotes).toHaveLength(0)
    })

    it('should return remote URLs in verbose mode', async () => {
      await createMockGitRepo(tempDir, {
        remotes: [
          { name: 'origin', url: 'https://github.com/example/repo.git' }
        ]
      })

      const remotes = await listRemotes(tempDir, { verbose: true })

      expect(remotes[0].name).toBe('origin')
      expect(remotes[0].fetchUrl).toBe('https://github.com/example/repo.git')
      expect(remotes[0].pushUrl).toBe('https://github.com/example/repo.git')
    })

    it('should show different push URL when configured', async () => {
      await createMockGitRepo(tempDir, {
        remotes: [{
          name: 'origin',
          url: 'https://github.com/example/repo.git',
          pushUrl: 'git@github.com:example/repo.git'
        }]
      })

      const remotes = await listRemotes(tempDir, { verbose: true })

      expect(remotes[0].fetchUrl).toBe('https://github.com/example/repo.git')
      expect(remotes[0].pushUrl).toBe('git@github.com:example/repo.git')
    })

    it('should list remotes via CLI', async () => {
      await createMockGitRepo(tempDir, {
        remotes: [
          { name: 'origin', url: 'https://github.com/example/repo.git' }
        ]
      })

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('remote', remoteCommand)

      const result = await cli.run(['remote', '--cwd', tempDir])

      expect(result.exitCode).toBe(0)
      expect(capture.output.stdout.join('\n')).toContain('origin')
    })

    it('should list remotes with URLs via CLI with -v flag', async () => {
      await createMockGitRepo(tempDir, {
        remotes: [
          { name: 'origin', url: 'https://github.com/example/repo.git' }
        ]
      })

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('remote', remoteCommand)

      const result = await cli.run(['remote', '-v', '--cwd', tempDir])

      expect(result.exitCode).toBe(0)
      const output = capture.output.stdout.join('\n')
      expect(output).toContain('origin')
      expect(output).toContain('https://github.com/example/repo.git')
    })

    it('should sort remotes alphabetically', async () => {
      await createMockGitRepo(tempDir, {
        remotes: [
          { name: 'zebra', url: 'https://github.com/zebra/repo.git' },
          { name: 'alpha', url: 'https://github.com/alpha/repo.git' },
          { name: 'origin', url: 'https://github.com/origin/repo.git' }
        ]
      })

      const remotes = await listRemotes(tempDir)
      const names = remotes.map(r => r.name)

      expect(names).toEqual(['alpha', 'origin', 'zebra'])
    })
  })

  // ==========================================================================
  // 2. Add remote
  // ==========================================================================
  describe('Add remote', () => {
    it('should add a new remote', async () => {
      await createMockGitRepo(tempDir, { remotes: [] })

      await addRemote(tempDir, 'origin', 'https://github.com/example/repo.git')

      const remotes = await listRemotes(tempDir)
      expect(remotes.map(r => r.name)).toContain('origin')
    })

    it('should set fetch URL for the new remote', async () => {
      await createMockGitRepo(tempDir, { remotes: [] })

      await addRemote(tempDir, 'origin', 'https://github.com/example/repo.git')

      const url = await getRemoteUrl(tempDir, 'origin')
      expect(url).toBe('https://github.com/example/repo.git')
    })

    it('should throw error if remote already exists', async () => {
      await createMockGitRepo(tempDir, {
        remotes: [{ name: 'origin', url: 'https://github.com/example/repo.git' }]
      })

      await expect(addRemote(tempDir, 'origin', 'https://github.com/other/repo.git'))
        .rejects.toThrow(/already exists/i)
    })

    it('should add remote via CLI', async () => {
      await createMockGitRepo(tempDir, { remotes: [] })

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('remote', remoteCommand)

      const result = await cli.run([
        'remote', 'add', 'origin', 'https://github.com/example/repo.git',
        '--cwd', tempDir
      ])

      expect(result.exitCode).toBe(0)

      const remotes = await listRemotes(tempDir)
      expect(remotes.map(r => r.name)).toContain('origin')
    })

    it('should validate remote name', async () => {
      await createMockGitRepo(tempDir, { remotes: [] })

      await expect(addRemote(tempDir, '-invalid', 'https://github.com/example/repo.git'))
        .rejects.toThrow(/invalid.*remote.*name/i)
    })

    it('should validate URL format', async () => {
      await createMockGitRepo(tempDir, { remotes: [] })

      await expect(addRemote(tempDir, 'origin', 'not-a-valid-url'))
        .rejects.toThrow(/invalid.*url/i)
    })

    it('should add remote with custom fetch refspec', async () => {
      await createMockGitRepo(tempDir, { remotes: [] })

      await addRemote(tempDir, 'origin', 'https://github.com/example/repo.git', {
        fetch: '+refs/heads/main:refs/remotes/origin/main'
      })

      const remotes = await listRemotes(tempDir)
      expect(remotes.map(r => r.name)).toContain('origin')
    })

    it('should support adding remote with -t option to track specific branch', async () => {
      await createMockGitRepo(tempDir, { remotes: [] })

      await addRemote(tempDir, 'origin', 'https://github.com/example/repo.git', {
        track: ['main', 'develop']
      })

      const remotes = await listRemotes(tempDir)
      expect(remotes.map(r => r.name)).toContain('origin')
    })

    it('should support adding remote with --mirror option', async () => {
      await createMockGitRepo(tempDir, { remotes: [] })

      await addRemote(tempDir, 'mirror', 'https://github.com/example/repo.git', {
        mirror: 'fetch'
      })

      const remotes = await listRemotes(tempDir)
      expect(remotes.map(r => r.name)).toContain('mirror')
    })
  })

  // ==========================================================================
  // 3. Remove remote
  // ==========================================================================
  describe('Remove remote', () => {
    it('should remove an existing remote', async () => {
      await createMockGitRepo(tempDir, {
        remotes: [
          { name: 'origin', url: 'https://github.com/example/repo.git' },
          { name: 'upstream', url: 'https://github.com/upstream/repo.git' }
        ]
      })

      await removeRemote(tempDir, 'origin')

      const remotes = await listRemotes(tempDir)
      expect(remotes.map(r => r.name)).not.toContain('origin')
      expect(remotes.map(r => r.name)).toContain('upstream')
    })

    it('should throw error if remote does not exist', async () => {
      await createMockGitRepo(tempDir, { remotes: [] })

      await expect(removeRemote(tempDir, 'nonexistent'))
        .rejects.toThrow(/not found|does not exist/i)
    })

    it('should remove remote via CLI', async () => {
      await createMockGitRepo(tempDir, {
        remotes: [{ name: 'origin', url: 'https://github.com/example/repo.git' }]
      })

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('remote', remoteCommand)

      const result = await cli.run(['remote', 'remove', 'origin', '--cwd', tempDir])

      expect(result.exitCode).toBe(0)

      const remotes = await listRemotes(tempDir)
      expect(remotes.map(r => r.name)).not.toContain('origin')
    })

    it('should also accept "rm" as alias for "remove"', async () => {
      await createMockGitRepo(tempDir, {
        remotes: [{ name: 'origin', url: 'https://github.com/example/repo.git' }]
      })

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('remote', remoteCommand)

      const result = await cli.run(['remote', 'rm', 'origin', '--cwd', tempDir])

      expect(result.exitCode).toBe(0)

      const remotes = await listRemotes(tempDir)
      expect(remotes.map(r => r.name)).not.toContain('origin')
    })

    it('should remove remote tracking branches when removing remote', async () => {
      await createMockGitRepo(tempDir, {
        remotes: [{
          name: 'origin',
          url: 'https://github.com/example/repo.git',
          refs: [
            { ref: 'refs/remotes/origin/main', sha: 'a'.repeat(40) },
            { ref: 'refs/remotes/origin/develop', sha: 'b'.repeat(40) }
          ]
        }]
      })

      await removeRemote(tempDir, 'origin')

      // Check that refs/remotes/origin directory is removed
      const remotesDir = path.join(tempDir, '.git', 'refs', 'remotes', 'origin')
      const exists = await fs.access(remotesDir).then(() => true).catch(() => false)
      expect(exists).toBe(false)
    })
  })

  // ==========================================================================
  // 4. Rename remote
  // ==========================================================================
  describe('Rename remote', () => {
    it('should rename an existing remote', async () => {
      await createMockGitRepo(tempDir, {
        remotes: [{ name: 'origin', url: 'https://github.com/example/repo.git' }]
      })

      await renameRemote(tempDir, 'origin', 'upstream')

      const remotes = await listRemotes(tempDir)
      expect(remotes.map(r => r.name)).not.toContain('origin')
      expect(remotes.map(r => r.name)).toContain('upstream')
    })

    it('should preserve remote URL after rename', async () => {
      await createMockGitRepo(tempDir, {
        remotes: [{ name: 'origin', url: 'https://github.com/example/repo.git' }]
      })

      await renameRemote(tempDir, 'origin', 'upstream')

      const url = await getRemoteUrl(tempDir, 'upstream')
      expect(url).toBe('https://github.com/example/repo.git')
    })

    it('should throw error if old remote does not exist', async () => {
      await createMockGitRepo(tempDir, { remotes: [] })

      await expect(renameRemote(tempDir, 'nonexistent', 'newname'))
        .rejects.toThrow(/not found|does not exist/i)
    })

    it('should throw error if new remote name already exists', async () => {
      await createMockGitRepo(tempDir, {
        remotes: [
          { name: 'origin', url: 'https://github.com/example/repo.git' },
          { name: 'upstream', url: 'https://github.com/upstream/repo.git' }
        ]
      })

      await expect(renameRemote(tempDir, 'origin', 'upstream'))
        .rejects.toThrow(/already exists/i)
    })

    it('should rename remote via CLI', async () => {
      await createMockGitRepo(tempDir, {
        remotes: [{ name: 'origin', url: 'https://github.com/example/repo.git' }]
      })

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('remote', remoteCommand)

      const result = await cli.run(['remote', 'rename', 'origin', 'upstream', '--cwd', tempDir])

      expect(result.exitCode).toBe(0)

      const remotes = await listRemotes(tempDir)
      expect(remotes.map(r => r.name)).toContain('upstream')
    })

    it('should update remote tracking branch refs after rename', async () => {
      await createMockGitRepo(tempDir, {
        remotes: [{
          name: 'origin',
          url: 'https://github.com/example/repo.git',
          refs: [
            { ref: 'refs/remotes/origin/main', sha: 'a'.repeat(40) }
          ]
        }]
      })

      await renameRemote(tempDir, 'origin', 'upstream')

      // Check that refs/remotes/upstream exists
      const newRemotesDir = path.join(tempDir, '.git', 'refs', 'remotes', 'upstream')
      const newExists = await fs.access(newRemotesDir).then(() => true).catch(() => false)
      expect(newExists).toBe(true)

      // Check that refs/remotes/origin is removed
      const oldRemotesDir = path.join(tempDir, '.git', 'refs', 'remotes', 'origin')
      const oldExists = await fs.access(oldRemotesDir).then(() => true).catch(() => false)
      expect(oldExists).toBe(false)
    })
  })

  // ==========================================================================
  // 5. Get/Set remote URL
  // ==========================================================================
  describe('Get and set remote URL', () => {
    it('should get the URL of a remote', async () => {
      await createMockGitRepo(tempDir, {
        remotes: [{ name: 'origin', url: 'https://github.com/example/repo.git' }]
      })

      const url = await getRemoteUrl(tempDir, 'origin')

      expect(url).toBe('https://github.com/example/repo.git')
    })

    it('should throw error for non-existent remote', async () => {
      await createMockGitRepo(tempDir, { remotes: [] })

      await expect(getRemoteUrl(tempDir, 'nonexistent'))
        .rejects.toThrow(/not found|does not exist/i)
    })

    it('should set the URL of a remote', async () => {
      await createMockGitRepo(tempDir, {
        remotes: [{ name: 'origin', url: 'https://github.com/example/repo.git' }]
      })

      await setRemoteUrl(tempDir, 'origin', 'https://github.com/newexample/repo.git')

      const url = await getRemoteUrl(tempDir, 'origin')
      expect(url).toBe('https://github.com/newexample/repo.git')
    })

    it('should get/set URL via CLI', async () => {
      await createMockGitRepo(tempDir, {
        remotes: [{ name: 'origin', url: 'https://github.com/example/repo.git' }]
      })

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('remote', remoteCommand)

      // Get URL
      const getResult = await cli.run(['remote', 'get-url', 'origin', '--cwd', tempDir])
      expect(getResult.exitCode).toBe(0)
      expect(capture.output.stdout.join('\n')).toContain('https://github.com/example/repo.git')

      // Set URL
      capture.output.stdout = []
      const setResult = await cli.run([
        'remote', 'set-url', 'origin', 'https://github.com/new/repo.git',
        '--cwd', tempDir
      ])
      expect(setResult.exitCode).toBe(0)

      // Verify new URL
      const newUrl = await getRemoteUrl(tempDir, 'origin')
      expect(newUrl).toBe('https://github.com/new/repo.git')
    })

    it('should support --push option for get-url', async () => {
      await createMockGitRepo(tempDir, {
        remotes: [{
          name: 'origin',
          url: 'https://github.com/example/repo.git',
          pushUrl: 'git@github.com:example/repo.git'
        }]
      })

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('remote', remoteCommand)

      const result = await cli.run(['remote', 'get-url', '--push', 'origin', '--cwd', tempDir])

      expect(result.exitCode).toBe(0)
      expect(capture.output.stdout.join('\n')).toContain('git@github.com:example/repo.git')
    })

    it('should support --push option for set-url', async () => {
      await createMockGitRepo(tempDir, {
        remotes: [{ name: 'origin', url: 'https://github.com/example/repo.git' }]
      })

      await setRemotePushUrl(tempDir, 'origin', 'git@github.com:example/repo.git')

      const pushUrl = await getRemotePushUrl(tempDir, 'origin')
      expect(pushUrl).toBe('git@github.com:example/repo.git')

      // Fetch URL should be unchanged
      const fetchUrl = await getRemoteUrl(tempDir, 'origin')
      expect(fetchUrl).toBe('https://github.com/example/repo.git')
    })

    it('should support --add option for set-url to add additional URL', async () => {
      await createMockGitRepo(tempDir, {
        remotes: [{ name: 'origin', url: 'https://github.com/example/repo.git' }]
      })

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('remote', remoteCommand)

      const result = await cli.run([
        'remote', 'set-url', '--add', 'origin', 'https://gitlab.com/example/repo.git',
        '--cwd', tempDir
      ])

      expect(result.exitCode).toBe(0)
    })

    it('should support --delete option for set-url to remove URL', async () => {
      await createMockGitRepo(tempDir, {
        remotes: [{ name: 'origin', url: 'https://github.com/example/repo.git' }]
      })

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('remote', remoteCommand)

      const result = await cli.run([
        'remote', 'set-url', '--delete', 'origin', 'https://github.com/example/repo.git',
        '--cwd', tempDir
      ])

      expect(result.exitCode).toBe(0)
    })
  })

  // ==========================================================================
  // 6. Show remote details
  // ==========================================================================
  describe('Show remote details', () => {
    it('should show detailed info about a remote', async () => {
      await createMockGitRepo(tempDir, {
        remotes: [{
          name: 'origin',
          url: 'https://github.com/example/repo.git',
          refs: [
            { ref: 'refs/remotes/origin/main', sha: 'a'.repeat(40) },
            { ref: 'refs/remotes/origin/develop', sha: 'b'.repeat(40) }
          ]
        }]
      })

      const info = await showRemote(tempDir, 'origin')

      expect(info.name).toBe('origin')
      expect(info.fetchUrl).toBe('https://github.com/example/repo.git')
      expect(info.pushUrl).toBe('https://github.com/example/repo.git')
      expect(info.branches).toBeDefined()
    })

    it('should throw error for non-existent remote', async () => {
      await createMockGitRepo(tempDir, { remotes: [] })

      await expect(showRemote(tempDir, 'nonexistent'))
        .rejects.toThrow(/not found|does not exist/i)
    })

    it('should show remote via CLI', async () => {
      await createMockGitRepo(tempDir, {
        remotes: [{ name: 'origin', url: 'https://github.com/example/repo.git' }]
      })

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('remote', remoteCommand)

      const result = await cli.run(['remote', 'show', 'origin', '--cwd', tempDir])

      expect(result.exitCode).toBe(0)
      const output = capture.output.stdout.join('\n')
      expect(output).toContain('origin')
      expect(output).toContain('https://github.com/example/repo.git')
    })

    it('should show HEAD branch information', async () => {
      await createMockGitRepo(tempDir, {
        remotes: [{
          name: 'origin',
          url: 'https://github.com/example/repo.git',
          refs: [
            { ref: 'refs/remotes/origin/main', sha: 'a'.repeat(40) }
          ]
        }]
      })

      const info = await showRemote(tempDir, 'origin')

      expect(info.headBranch).toBeDefined()
    })

    it('should show remote tracking branches', async () => {
      await createMockGitRepo(tempDir, {
        remotes: [{
          name: 'origin',
          url: 'https://github.com/example/repo.git',
          refs: [
            { ref: 'refs/remotes/origin/main', sha: 'a'.repeat(40) },
            { ref: 'refs/remotes/origin/feature', sha: 'b'.repeat(40) }
          ]
        }]
      })

      const info = await showRemote(tempDir, 'origin')

      expect(info.trackingBranches).toBeInstanceOf(Array)
      expect(info.trackingBranches).toContain('main')
      expect(info.trackingBranches).toContain('feature')
    })

    it('should support -n flag to not query remote', async () => {
      await createMockGitRepo(tempDir, {
        remotes: [{ name: 'origin', url: 'https://github.com/example/repo.git' }]
      })

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('remote', remoteCommand)

      const result = await cli.run(['remote', 'show', '-n', 'origin', '--cwd', tempDir])

      expect(result.exitCode).toBe(0)
    })
  })

  // ==========================================================================
  // 7. Prune remote
  // ==========================================================================
  describe('Prune remote', () => {
    it('should prune stale remote tracking branches', async () => {
      await createMockGitRepo(tempDir, {
        remotes: [{
          name: 'origin',
          url: 'https://github.com/example/repo.git',
          refs: [
            { ref: 'refs/remotes/origin/main', sha: 'a'.repeat(40) },
            { ref: 'refs/remotes/origin/stale-branch', sha: 'b'.repeat(40) }
          ]
        }]
      })

      const result = await pruneRemote(tempDir, 'origin')

      expect(result.prunedRefs).toBeDefined()
      expect(result.prunedRefs).toBeInstanceOf(Array)
    })

    it('should throw error for non-existent remote', async () => {
      await createMockGitRepo(tempDir, { remotes: [] })

      await expect(pruneRemote(tempDir, 'nonexistent'))
        .rejects.toThrow(/not found|does not exist/i)
    })

    it('should prune remote via CLI', async () => {
      await createMockGitRepo(tempDir, {
        remotes: [{ name: 'origin', url: 'https://github.com/example/repo.git' }]
      })

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('remote', remoteCommand)

      const result = await cli.run(['remote', 'prune', 'origin', '--cwd', tempDir])

      expect(result.exitCode).toBe(0)
    })

    it('should support --dry-run flag', async () => {
      await createMockGitRepo(tempDir, {
        remotes: [{
          name: 'origin',
          url: 'https://github.com/example/repo.git',
          refs: [
            { ref: 'refs/remotes/origin/stale', sha: 'a'.repeat(40) }
          ]
        }]
      })

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('remote', remoteCommand)

      const result = await cli.run(['remote', 'prune', '--dry-run', 'origin', '--cwd', tempDir])

      expect(result.exitCode).toBe(0)
      // In dry-run mode, refs should not actually be deleted
    })
  })

  // ==========================================================================
  // 8. Update remote
  // ==========================================================================
  describe('Update remote', () => {
    it('should update fetch specs for remotes', async () => {
      await createMockGitRepo(tempDir, {
        remotes: [{ name: 'origin', url: 'https://github.com/example/repo.git' }]
      })

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('remote', remoteCommand)

      const result = await cli.run(['remote', 'update', '--cwd', tempDir])

      expect(result.exitCode).toBe(0)
    })

    it('should support updating specific remote groups', async () => {
      await createMockGitRepo(tempDir, {
        remotes: [
          { name: 'origin', url: 'https://github.com/example/repo.git' },
          { name: 'upstream', url: 'https://github.com/upstream/repo.git' }
        ]
      })

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('remote', remoteCommand)

      const result = await cli.run(['remote', 'update', 'origin', '--cwd', tempDir])

      expect(result.exitCode).toBe(0)
    })

    it('should support --prune flag for update', async () => {
      await createMockGitRepo(tempDir, {
        remotes: [{ name: 'origin', url: 'https://github.com/example/repo.git' }]
      })

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('remote', remoteCommand)

      const result = await cli.run(['remote', 'update', '--prune', '--cwd', tempDir])

      expect(result.exitCode).toBe(0)
    })
  })

  // ==========================================================================
  // 9. Error handling
  // ==========================================================================
  describe('Error handling', () => {
    it('should error when not in a git repository', async () => {
      const nonGitDir = await createTempDir()

      try {
        await expect(listRemotes(nonGitDir)).rejects.toThrow(/not a git repository/i)
      } finally {
        await removeTempDir(nonGitDir)
      }
    })

    it('should show usage error for invalid subcommand', async () => {
      await createMockGitRepo(tempDir, { remotes: [] })

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('remote', remoteCommand)

      const result = await cli.run(['remote', 'invalid-subcommand', '--cwd', tempDir])

      expect(result.exitCode).toBe(1)
    })

    it('should show usage error for add with missing arguments', async () => {
      await createMockGitRepo(tempDir, { remotes: [] })

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('remote', remoteCommand)

      const result = await cli.run(['remote', 'add', '--cwd', tempDir])

      expect(result.exitCode).toBe(1)
    })

    it('should show usage error for remove with missing remote name', async () => {
      await createMockGitRepo(tempDir, { remotes: [] })

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('remote', remoteCommand)

      const result = await cli.run(['remote', 'remove', '--cwd', tempDir])

      expect(result.exitCode).toBe(1)
    })
  })

  // ==========================================================================
  // CLI Integration
  // ==========================================================================
  describe('CLI Integration', () => {
    it('should register remote command with CLI', () => {
      const cli = createCLI()
      cli.registerCommand('remote', remoteCommand)

      expect(() => cli.registerCommand('remote', remoteCommand)).not.toThrow()
    })

    it('should pass verbose flag to handler', async () => {
      await createMockGitRepo(tempDir, {
        remotes: [{ name: 'origin', url: 'https://github.com/example/repo.git' }]
      })

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })

      let receivedCtx: CommandContext | null = null
      cli.registerCommand('remote', (ctx) => {
        receivedCtx = ctx
      })

      await cli.run(['remote', '-v', '--cwd', tempDir])

      expect(receivedCtx).toBeDefined()
      expect(receivedCtx!.options.v || receivedCtx!.options.verbose).toBeTruthy()
    })

    it('should handle --verbose long form', async () => {
      await createMockGitRepo(tempDir, {
        remotes: [{ name: 'origin', url: 'https://github.com/example/repo.git' }]
      })

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })

      let receivedCtx: CommandContext | null = null
      cli.registerCommand('remote', (ctx) => {
        receivedCtx = ctx
      })

      await cli.run(['remote', '--verbose', '--cwd', tempDir])

      expect(receivedCtx).toBeDefined()
      expect(receivedCtx!.options.verbose).toBeTruthy()
    })
  })
})

// ============================================================================
// Module Export Tests
// ============================================================================

describe('Remote Module Exports', () => {
  it('should export remoteCommand function', async () => {
    const module = await import('../../../src/cli/commands/remote')
    expect(typeof module.remoteCommand).toBe('function')
  })

  it('should export listRemotes function', async () => {
    const module = await import('../../../src/cli/commands/remote')
    expect(typeof module.listRemotes).toBe('function')
  })

  it('should export addRemote function', async () => {
    const module = await import('../../../src/cli/commands/remote')
    expect(typeof module.addRemote).toBe('function')
  })

  it('should export removeRemote function', async () => {
    const module = await import('../../../src/cli/commands/remote')
    expect(typeof module.removeRemote).toBe('function')
  })

  it('should export renameRemote function', async () => {
    const module = await import('../../../src/cli/commands/remote')
    expect(typeof module.renameRemote).toBe('function')
  })

  it('should export getRemoteUrl function', async () => {
    const module = await import('../../../src/cli/commands/remote')
    expect(typeof module.getRemoteUrl).toBe('function')
  })

  it('should export setRemoteUrl function', async () => {
    const module = await import('../../../src/cli/commands/remote')
    expect(typeof module.setRemoteUrl).toBe('function')
  })

  it('should export getRemotePushUrl function', async () => {
    const module = await import('../../../src/cli/commands/remote')
    expect(typeof module.getRemotePushUrl).toBe('function')
  })

  it('should export setRemotePushUrl function', async () => {
    const module = await import('../../../src/cli/commands/remote')
    expect(typeof module.setRemotePushUrl).toBe('function')
  })

  it('should export showRemote function', async () => {
    const module = await import('../../../src/cli/commands/remote')
    expect(typeof module.showRemote).toBe('function')
  })

  it('should export pruneRemote function', async () => {
    const module = await import('../../../src/cli/commands/remote')
    expect(typeof module.pruneRemote).toBe('function')
  })

  it('should export RemoteInfo type', async () => {
    // Type check - this verifies the export exists at compile time
    const info: RemoteInfo = {
      name: 'origin',
      fetchUrl: 'https://github.com/example/repo.git',
      pushUrl: 'https://github.com/example/repo.git'
    }
    expect(info.name).toBe('origin')
  })

  it('should export RemoteShowInfo type', async () => {
    // Type check - this verifies the export exists at compile time
    const info: RemoteShowInfo = {
      name: 'origin',
      fetchUrl: 'https://github.com/example/repo.git',
      pushUrl: 'https://github.com/example/repo.git',
      branches: [],
      trackingBranches: []
    }
    expect(info.name).toBe('origin')
  })
})
