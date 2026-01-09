/**
 * gitx tag command tests
 *
 * RED phase tests for the tag command implementation.
 * These tests verify tag listing, creation, deletion, and display.
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import * as fs from 'fs/promises'
import * as path from 'path'
import * as os from 'os'
import {
  tagCommand,
  listTags,
  createTag,
  deleteTag,
  showTag,
  type TagInfo,
  type CreateTagOptions,
  type ListTagOptions
} from '../../../src/cli/commands/tag'
import { createCLI } from '../../../src/cli/index'

// ============================================================================
// Test Helpers
// ============================================================================

/**
 * Create a temporary directory for testing
 */
async function createTempDir(): Promise<string> {
  return await fs.mkdtemp(path.join(os.tmpdir(), 'gitx-tag-test-'))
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
  tags?: Array<{
    name: string
    sha: string
    annotated?: boolean
    message?: string
    tagger?: { name: string; email: string; timestamp: number }
  }>
  branches?: Array<{
    name: string
    sha: string
    isCurrent?: boolean
  }>
  commits?: Array<{
    sha: string
    message: string
    tree?: string
    parent?: string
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
  await fs.mkdir(path.join(gitDir, 'refs', 'tags'), { recursive: true })

  // Set up branches
  const branches = options.branches ?? [{ name: 'main', sha: 'a'.repeat(40), isCurrent: true }]
  const currentBranch = branches.find(b => b.isCurrent) ?? branches[0]

  // Write HEAD
  await fs.writeFile(path.join(gitDir, 'HEAD'), `ref: refs/heads/${currentBranch.name}\n`)

  // Write branch refs
  for (const branch of branches) {
    await fs.writeFile(
      path.join(gitDir, 'refs', 'heads', branch.name),
      branch.sha + '\n'
    )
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

  // Write tags
  if (options.tags) {
    for (const tag of options.tags) {
      const tagRefPath = path.join(gitDir, 'refs', 'tags', ...tag.name.split('/'))
      await fs.mkdir(path.dirname(tagRefPath), { recursive: true })

      if (tag.annotated) {
        // For annotated tags, create a tag object and point ref to it
        const tagObjSha = `tagobj${tag.name}`.padEnd(40, '0').substring(0, 40)
        await fs.writeFile(tagRefPath, tagObjSha + '\n')

        // Store tag object metadata
        const tagObjDir = path.join(gitDir, 'mock-tag-objects')
        await fs.mkdir(tagObjDir, { recursive: true })
        await fs.writeFile(
          path.join(tagObjDir, tagObjSha),
          JSON.stringify({
            object: tag.sha,
            type: 'commit',
            tag: tag.name,
            tagger: tag.tagger ?? {
              name: 'Test User',
              email: 'test@example.com',
              timestamp: Math.floor(Date.now() / 1000)
            },
            message: tag.message ?? ''
          })
        )
      } else {
        // Lightweight tag - points directly to commit
        await fs.writeFile(tagRefPath, tag.sha + '\n')
      }
    }
  }

  // Write mock commits
  if (options.commits) {
    const commitsDir = path.join(gitDir, 'mock-commits')
    await fs.mkdir(commitsDir, { recursive: true })
    for (const commit of options.commits) {
      await fs.writeFile(
        path.join(commitsDir, commit.sha.substring(0, 7)),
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

// ============================================================================
// Test Suite
// ============================================================================

describe('gitx tag command', () => {
  let tempDir: string

  beforeEach(async () => {
    tempDir = await createTempDir()
  })

  afterEach(async () => {
    await removeTempDir(tempDir)
  })

  // ==========================================================================
  // 1. Lists all tags
  // ==========================================================================
  describe('Lists all tags', () => {
    it('should list all tags in repository', async () => {
      await createMockGitRepo(tempDir, {
        tags: [
          { name: 'v1.0.0', sha: 'a'.repeat(40) },
          { name: 'v1.1.0', sha: 'b'.repeat(40) },
          { name: 'v2.0.0', sha: 'c'.repeat(40) }
        ]
      })

      const tags = await listTags(tempDir)

      expect(tags).toHaveLength(3)
      expect(tags.map(t => t.name)).toContain('v1.0.0')
      expect(tags.map(t => t.name)).toContain('v1.1.0')
      expect(tags.map(t => t.name)).toContain('v2.0.0')
    })

    it('should list tags sorted alphabetically by default', async () => {
      await createMockGitRepo(tempDir, {
        tags: [
          { name: 'zebra', sha: 'a'.repeat(40) },
          { name: 'alpha', sha: 'b'.repeat(40) },
          { name: 'middle', sha: 'c'.repeat(40) }
        ]
      })

      const tags = await listTags(tempDir)
      const names = tags.map(t => t.name)

      expect(names).toEqual(['alpha', 'middle', 'zebra'])
    })

    it('should return empty array when no tags exist', async () => {
      await createMockGitRepo(tempDir)

      const tags = await listTags(tempDir)

      expect(tags).toHaveLength(0)
    })

    it('should list tags via CLI', async () => {
      await createMockGitRepo(tempDir, {
        tags: [
          { name: 'v1.0.0', sha: 'a'.repeat(40) },
          { name: 'v2.0.0', sha: 'b'.repeat(40) }
        ]
      })

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('tag', tagCommand)

      const result = await cli.run(['tag', '--cwd', tempDir])

      expect(result.exitCode).toBe(0)
      const output = capture.output.stdout.join('\n')
      expect(output).toContain('v1.0.0')
      expect(output).toContain('v2.0.0')
    })

    it('should list tags via CLI with -l/--list flag', async () => {
      await createMockGitRepo(tempDir, {
        tags: [
          { name: 'v1.0.0', sha: 'a'.repeat(40) }
        ]
      })

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('tag', tagCommand)

      const result = await cli.run(['tag', '-l', '--cwd', tempDir])

      expect(result.exitCode).toBe(0)
      expect(capture.output.stdout.join('\n')).toContain('v1.0.0')
    })

    it('should filter tags with pattern using -l <pattern>', async () => {
      await createMockGitRepo(tempDir, {
        tags: [
          { name: 'v1.0.0', sha: 'a'.repeat(40) },
          { name: 'v1.1.0', sha: 'b'.repeat(40) },
          { name: 'release-1.0', sha: 'c'.repeat(40) }
        ]
      })

      const tags = await listTags(tempDir, { pattern: 'v1.*' })

      expect(tags).toHaveLength(2)
      expect(tags.map(t => t.name)).toContain('v1.0.0')
      expect(tags.map(t => t.name)).toContain('v1.1.0')
      expect(tags.map(t => t.name)).not.toContain('release-1.0')
    })

    it('should handle tags with slashes in names', async () => {
      await createMockGitRepo(tempDir, {
        tags: [
          { name: 'releases/v1.0.0', sha: 'a'.repeat(40) },
          { name: 'releases/v2.0.0', sha: 'b'.repeat(40) }
        ]
      })

      const tags = await listTags(tempDir)

      expect(tags.map(t => t.name)).toContain('releases/v1.0.0')
      expect(tags.map(t => t.name)).toContain('releases/v2.0.0')
    })
  })

  // ==========================================================================
  // 2. Creates lightweight tag
  // ==========================================================================
  describe('Creates lightweight tag', () => {
    it('should create a lightweight tag pointing to HEAD', async () => {
      const headSha = 'a'.repeat(40)
      await createMockGitRepo(tempDir, {
        branches: [{ name: 'main', sha: headSha, isCurrent: true }],
        config: {
          userName: 'Test User',
          userEmail: 'test@example.com'
        }
      })

      await createTag(tempDir, 'v1.0.0')

      const tags = await listTags(tempDir)
      const newTag = tags.find(t => t.name === 'v1.0.0')

      expect(newTag).toBeDefined()
      expect(newTag!.sha).toBe(headSha)
      expect(newTag!.type).toBe('lightweight')
    })

    it('should create a lightweight tag pointing to specific commit', async () => {
      const targetSha = 'b'.repeat(40)
      await createMockGitRepo(tempDir, {
        branches: [{ name: 'main', sha: 'a'.repeat(40), isCurrent: true }],
        commits: [{ sha: targetSha, message: 'target commit' }],
        config: {
          userName: 'Test User',
          userEmail: 'test@example.com'
        }
      })

      await createTag(tempDir, 'v1.0.0', { target: targetSha })

      const tags = await listTags(tempDir)
      const newTag = tags.find(t => t.name === 'v1.0.0')

      expect(newTag).toBeDefined()
      expect(newTag!.sha).toBe(targetSha)
    })

    it('should create lightweight tag via CLI', async () => {
      await createMockGitRepo(tempDir, {
        branches: [{ name: 'main', sha: 'a'.repeat(40), isCurrent: true }],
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
      cli.registerCommand('tag', tagCommand)

      const result = await cli.run(['tag', 'v1.0.0', '--cwd', tempDir])

      expect(result.exitCode).toBe(0)

      const tags = await listTags(tempDir)
      expect(tags.map(t => t.name)).toContain('v1.0.0')
    })

    it('should create lightweight tag at specific commit via CLI', async () => {
      const targetSha = 'abc1234'.padEnd(40, '0')
      await createMockGitRepo(tempDir, {
        branches: [{ name: 'main', sha: 'a'.repeat(40), isCurrent: true }],
        commits: [{ sha: targetSha, message: 'target' }],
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
      cli.registerCommand('tag', tagCommand)

      const result = await cli.run(['tag', 'v1.0.0', targetSha, '--cwd', tempDir])

      expect(result.exitCode).toBe(0)
    })

    it('should throw error if tag already exists', async () => {
      await createMockGitRepo(tempDir, {
        tags: [{ name: 'v1.0.0', sha: 'a'.repeat(40) }],
        config: {
          userName: 'Test User',
          userEmail: 'test@example.com'
        }
      })

      await expect(createTag(tempDir, 'v1.0.0')).rejects.toThrow(/already exists/i)
    })

    it('should allow overwriting tag with --force', async () => {
      const newSha = 'b'.repeat(40)
      await createMockGitRepo(tempDir, {
        tags: [{ name: 'v1.0.0', sha: 'a'.repeat(40) }],
        branches: [{ name: 'main', sha: newSha, isCurrent: true }],
        config: {
          userName: 'Test User',
          userEmail: 'test@example.com'
        }
      })

      await createTag(tempDir, 'v1.0.0', { force: true })

      const tags = await listTags(tempDir)
      const tag = tags.find(t => t.name === 'v1.0.0')
      expect(tag!.sha).toBe(newSha)
    })
  })

  // ==========================================================================
  // 3. Creates annotated tag with -a flag
  // ==========================================================================
  describe('Creates annotated tag with -a flag', () => {
    it('should create an annotated tag with message', async () => {
      await createMockGitRepo(tempDir, {
        branches: [{ name: 'main', sha: 'a'.repeat(40), isCurrent: true }],
        config: {
          userName: 'Test User',
          userEmail: 'test@example.com'
        }
      })

      await createTag(tempDir, 'v1.0.0', {
        annotated: true,
        message: 'Release version 1.0.0'
      })

      const tags = await listTags(tempDir)
      const newTag = tags.find(t => t.name === 'v1.0.0')

      expect(newTag).toBeDefined()
      expect(newTag!.type).toBe('annotated')
    })

    it('should include tagger information in annotated tag', async () => {
      await createMockGitRepo(tempDir, {
        branches: [{ name: 'main', sha: 'a'.repeat(40), isCurrent: true }],
        config: {
          userName: 'Test User',
          userEmail: 'test@example.com'
        }
      })

      await createTag(tempDir, 'v1.0.0', {
        annotated: true,
        message: 'Release version 1.0.0'
      })

      const tagInfo = await showTag(tempDir, 'v1.0.0')

      expect(tagInfo.tagger).toBeDefined()
      expect(tagInfo.tagger?.name).toBe('Test User')
      expect(tagInfo.tagger?.email).toBe('test@example.com')
    })

    it('should create annotated tag via CLI with -a -m flags', async () => {
      await createMockGitRepo(tempDir, {
        branches: [{ name: 'main', sha: 'a'.repeat(40), isCurrent: true }],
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
      cli.registerCommand('tag', tagCommand)

      const result = await cli.run(['tag', '-a', 'v1.0.0', '-m', 'Release 1.0.0', '--cwd', tempDir])

      expect(result.exitCode).toBe(0)

      const tags = await listTags(tempDir)
      const tag = tags.find(t => t.name === 'v1.0.0')
      expect(tag?.type).toBe('annotated')
    })

    it('should create annotated tag via CLI with --annotate flag', async () => {
      await createMockGitRepo(tempDir, {
        branches: [{ name: 'main', sha: 'a'.repeat(40), isCurrent: true }],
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
      cli.registerCommand('tag', tagCommand)

      const result = await cli.run(['tag', '--annotate', 'v1.0.0', '-m', 'Release', '--cwd', tempDir])

      expect(result.exitCode).toBe(0)
    })

    it('should require message for annotated tag', async () => {
      await createMockGitRepo(tempDir, {
        branches: [{ name: 'main', sha: 'a'.repeat(40), isCurrent: true }],
        config: {
          userName: 'Test User',
          userEmail: 'test@example.com'
        }
      })

      await expect(createTag(tempDir, 'v1.0.0', { annotated: true }))
        .rejects.toThrow(/message.*required/i)
    })

    it('should store tag message in annotated tag', async () => {
      await createMockGitRepo(tempDir, {
        branches: [{ name: 'main', sha: 'a'.repeat(40), isCurrent: true }],
        config: {
          userName: 'Test User',
          userEmail: 'test@example.com'
        }
      })

      await createTag(tempDir, 'v1.0.0', {
        annotated: true,
        message: 'This is the release message'
      })

      const tagInfo = await showTag(tempDir, 'v1.0.0')

      expect(tagInfo.message).toContain('This is the release message')
    })
  })

  // ==========================================================================
  // 4. Creates tag with -m message flag (implies annotated)
  // ==========================================================================
  describe('Creates tag with -m message flag', () => {
    it('should create annotated tag when -m is provided without -a', async () => {
      await createMockGitRepo(tempDir, {
        branches: [{ name: 'main', sha: 'a'.repeat(40), isCurrent: true }],
        config: {
          userName: 'Test User',
          userEmail: 'test@example.com'
        }
      })

      await createTag(tempDir, 'v1.0.0', { message: 'Release message' })

      const tags = await listTags(tempDir)
      const tag = tags.find(t => t.name === 'v1.0.0')

      expect(tag?.type).toBe('annotated')
    })

    it('should create annotated tag via CLI with just -m flag', async () => {
      await createMockGitRepo(tempDir, {
        branches: [{ name: 'main', sha: 'a'.repeat(40), isCurrent: true }],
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
      cli.registerCommand('tag', tagCommand)

      const result = await cli.run(['tag', 'v1.0.0', '-m', 'My release', '--cwd', tempDir])

      expect(result.exitCode).toBe(0)

      const tags = await listTags(tempDir)
      const tag = tags.find(t => t.name === 'v1.0.0')
      expect(tag?.type).toBe('annotated')
    })

    it('should handle multi-line messages', async () => {
      await createMockGitRepo(tempDir, {
        branches: [{ name: 'main', sha: 'a'.repeat(40), isCurrent: true }],
        config: {
          userName: 'Test User',
          userEmail: 'test@example.com'
        }
      })

      const multiLineMessage = 'Release 1.0.0\n\nThis release includes:\n- Feature A\n- Feature B'

      await createTag(tempDir, 'v1.0.0', { message: multiLineMessage })

      const tagInfo = await showTag(tempDir, 'v1.0.0')

      expect(tagInfo.message).toContain('Feature A')
      expect(tagInfo.message).toContain('Feature B')
    })
  })

  // ==========================================================================
  // 5. Deletes tag with -d flag
  // ==========================================================================
  describe('Deletes tag with -d flag', () => {
    it('should delete an existing tag', async () => {
      await createMockGitRepo(tempDir, {
        tags: [
          { name: 'v1.0.0', sha: 'a'.repeat(40) },
          { name: 'v2.0.0', sha: 'b'.repeat(40) }
        ]
      })

      await deleteTag(tempDir, 'v1.0.0')

      const tags = await listTags(tempDir)
      expect(tags.map(t => t.name)).not.toContain('v1.0.0')
      expect(tags.map(t => t.name)).toContain('v2.0.0')
    })

    it('should throw error when deleting non-existent tag', async () => {
      await createMockGitRepo(tempDir)

      await expect(deleteTag(tempDir, 'nonexistent'))
        .rejects.toThrow(/not found|does not exist/i)
    })

    it('should delete tag via CLI with -d flag', async () => {
      await createMockGitRepo(tempDir, {
        tags: [{ name: 'v1.0.0', sha: 'a'.repeat(40) }]
      })

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('tag', tagCommand)

      const result = await cli.run(['tag', '-d', 'v1.0.0', '--cwd', tempDir])

      expect(result.exitCode).toBe(0)
      expect(capture.output.stdout.join('\n')).toMatch(/deleted.*v1\.0\.0/i)
    })

    it('should delete tag via CLI with --delete flag', async () => {
      await createMockGitRepo(tempDir, {
        tags: [{ name: 'v1.0.0', sha: 'a'.repeat(40) }]
      })

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('tag', tagCommand)

      const result = await cli.run(['tag', '--delete', 'v1.0.0', '--cwd', tempDir])

      expect(result.exitCode).toBe(0)
    })

    it('should delete multiple tags at once', async () => {
      await createMockGitRepo(tempDir, {
        tags: [
          { name: 'v1.0.0', sha: 'a'.repeat(40) },
          { name: 'v1.1.0', sha: 'b'.repeat(40) },
          { name: 'v2.0.0', sha: 'c'.repeat(40) }
        ]
      })

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('tag', tagCommand)

      const result = await cli.run(['tag', '-d', 'v1.0.0', 'v1.1.0', '--cwd', tempDir])

      expect(result.exitCode).toBe(0)

      const tags = await listTags(tempDir)
      expect(tags.map(t => t.name)).not.toContain('v1.0.0')
      expect(tags.map(t => t.name)).not.toContain('v1.1.0')
      expect(tags.map(t => t.name)).toContain('v2.0.0')
    })

    it('should show deleted tag reference in output', async () => {
      const sha = 'abc1234'.padEnd(40, '0')
      await createMockGitRepo(tempDir, {
        tags: [{ name: 'v1.0.0', sha }]
      })

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('tag', tagCommand)

      await cli.run(['tag', '-d', 'v1.0.0', '--cwd', tempDir])

      const output = capture.output.stdout.join('\n')
      expect(output).toMatch(/deleted.*v1\.0\.0/i)
    })
  })

  // ==========================================================================
  // 6. Shows tag details with git tag -v or show
  // ==========================================================================
  describe('Shows tag details', () => {
    it('should show lightweight tag information', async () => {
      const sha = 'a'.repeat(40)
      await createMockGitRepo(tempDir, {
        tags: [{ name: 'v1.0.0', sha }]
      })

      const tagInfo = await showTag(tempDir, 'v1.0.0')

      expect(tagInfo.name).toBe('v1.0.0')
      expect(tagInfo.sha).toBe(sha)
      expect(tagInfo.type).toBe('lightweight')
    })

    it('should show annotated tag information with tagger and message', async () => {
      const tagger = {
        name: 'Test User',
        email: 'test@example.com',
        timestamp: 1704067200
      }
      await createMockGitRepo(tempDir, {
        tags: [{
          name: 'v1.0.0',
          sha: 'a'.repeat(40),
          annotated: true,
          message: 'Release 1.0.0',
          tagger
        }]
      })

      const tagInfo = await showTag(tempDir, 'v1.0.0')

      expect(tagInfo.type).toBe('annotated')
      expect(tagInfo.message).toContain('Release 1.0.0')
      expect(tagInfo.tagger?.name).toBe('Test User')
      expect(tagInfo.tagger?.email).toBe('test@example.com')
    })

    it('should throw error for non-existent tag', async () => {
      await createMockGitRepo(tempDir)

      await expect(showTag(tempDir, 'nonexistent'))
        .rejects.toThrow(/not found|does not exist/i)
    })

    it('should show tag via CLI with -n flag (show messages)', async () => {
      await createMockGitRepo(tempDir, {
        tags: [{
          name: 'v1.0.0',
          sha: 'a'.repeat(40),
          annotated: true,
          message: 'Release message here'
        }]
      })

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('tag', tagCommand)

      const result = await cli.run(['tag', '-n', '--cwd', tempDir])

      expect(result.exitCode).toBe(0)
      const output = capture.output.stdout.join('\n')
      expect(output).toContain('v1.0.0')
      expect(output).toContain('Release message here')
    })

    it('should show tag via CLI with -n<num> to limit message lines', async () => {
      await createMockGitRepo(tempDir, {
        tags: [{
          name: 'v1.0.0',
          sha: 'a'.repeat(40),
          annotated: true,
          message: 'Line 1\nLine 2\nLine 3\nLine 4'
        }]
      })

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('tag', tagCommand)

      const result = await cli.run(['tag', '-n2', '--cwd', tempDir])

      expect(result.exitCode).toBe(0)
    })
  })

  // ==========================================================================
  // 7. Handles invalid tag names
  // ==========================================================================
  describe('Handles invalid tag names', () => {
    it('should reject tag names starting with dash', async () => {
      await createMockGitRepo(tempDir, {
        config: {
          userName: 'Test User',
          userEmail: 'test@example.com'
        }
      })

      await expect(createTag(tempDir, '-invalid'))
        .rejects.toThrow(/invalid.*tag.*name/i)
    })

    it('should reject tag names with double dots', async () => {
      await createMockGitRepo(tempDir, {
        config: {
          userName: 'Test User',
          userEmail: 'test@example.com'
        }
      })

      await expect(createTag(tempDir, 'invalid..name'))
        .rejects.toThrow(/invalid.*tag.*name/i)
    })

    it('should reject tag names ending with .lock', async () => {
      await createMockGitRepo(tempDir, {
        config: {
          userName: 'Test User',
          userEmail: 'test@example.com'
        }
      })

      await expect(createTag(tempDir, 'tag.lock'))
        .rejects.toThrow(/invalid.*tag.*name/i)
    })

    it('should reject tag names with spaces', async () => {
      await createMockGitRepo(tempDir, {
        config: {
          userName: 'Test User',
          userEmail: 'test@example.com'
        }
      })

      await expect(createTag(tempDir, 'invalid name'))
        .rejects.toThrow(/invalid.*tag.*name/i)
    })

    it('should reject tag names with tilde', async () => {
      await createMockGitRepo(tempDir, {
        config: {
          userName: 'Test User',
          userEmail: 'test@example.com'
        }
      })

      await expect(createTag(tempDir, 'invalid~name'))
        .rejects.toThrow(/invalid.*tag.*name/i)
    })

    it('should reject tag names with caret', async () => {
      await createMockGitRepo(tempDir, {
        config: {
          userName: 'Test User',
          userEmail: 'test@example.com'
        }
      })

      await expect(createTag(tempDir, 'invalid^name'))
        .rejects.toThrow(/invalid.*tag.*name/i)
    })

    it('should reject tag names with colon', async () => {
      await createMockGitRepo(tempDir, {
        config: {
          userName: 'Test User',
          userEmail: 'test@example.com'
        }
      })

      await expect(createTag(tempDir, 'invalid:name'))
        .rejects.toThrow(/invalid.*tag.*name/i)
    })

    it('should accept valid tag names with slashes', async () => {
      await createMockGitRepo(tempDir, {
        config: {
          userName: 'Test User',
          userEmail: 'test@example.com'
        }
      })

      await createTag(tempDir, 'releases/v1.0.0')

      const tags = await listTags(tempDir)
      expect(tags.map(t => t.name)).toContain('releases/v1.0.0')
    })

    it('should accept valid semver tag names', async () => {
      await createMockGitRepo(tempDir, {
        config: {
          userName: 'Test User',
          userEmail: 'test@example.com'
        }
      })

      await createTag(tempDir, 'v1.0.0-beta.1+build.123')

      const tags = await listTags(tempDir)
      expect(tags.map(t => t.name)).toContain('v1.0.0-beta.1+build.123')
    })
  })

  // ==========================================================================
  // 8. Sorts tags by version with --sort
  // ==========================================================================
  describe('Sorts tags with --sort option', () => {
    it('should sort tags by version with --sort=version', async () => {
      await createMockGitRepo(tempDir, {
        tags: [
          { name: 'v1.9.0', sha: 'a'.repeat(40) },
          { name: 'v1.10.0', sha: 'b'.repeat(40) },
          { name: 'v1.2.0', sha: 'c'.repeat(40) },
          { name: 'v2.0.0', sha: 'd'.repeat(40) }
        ]
      })

      const tags = await listTags(tempDir, { sort: 'version' })
      const names = tags.map(t => t.name)

      expect(names).toEqual(['v1.2.0', 'v1.9.0', 'v1.10.0', 'v2.0.0'])
    })

    it('should sort tags in descending order with --sort=-version', async () => {
      await createMockGitRepo(tempDir, {
        tags: [
          { name: 'v1.0.0', sha: 'a'.repeat(40) },
          { name: 'v2.0.0', sha: 'b'.repeat(40) },
          { name: 'v1.5.0', sha: 'c'.repeat(40) }
        ]
      })

      const tags = await listTags(tempDir, { sort: 'version', sortDirection: 'desc' })
      const names = tags.map(t => t.name)

      expect(names).toEqual(['v2.0.0', 'v1.5.0', 'v1.0.0'])
    })

    it('should sort tags via CLI with --sort flag', async () => {
      await createMockGitRepo(tempDir, {
        tags: [
          { name: 'v1.10.0', sha: 'a'.repeat(40) },
          { name: 'v1.2.0', sha: 'b'.repeat(40) }
        ]
      })

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('tag', tagCommand)

      const result = await cli.run(['tag', '--sort=version', '--cwd', tempDir])

      expect(result.exitCode).toBe(0)
    })

    it('should sort by creation date with --sort=creatordate', async () => {
      await createMockGitRepo(tempDir, {
        tags: [
          {
            name: 'v1.0.0',
            sha: 'a'.repeat(40),
            annotated: true,
            message: 'First',
            tagger: { name: 'User', email: 'user@example.com', timestamp: 1704067200 }
          },
          {
            name: 'v2.0.0',
            sha: 'b'.repeat(40),
            annotated: true,
            message: 'Second',
            tagger: { name: 'User', email: 'user@example.com', timestamp: 1704153600 }
          }
        ]
      })

      const tags = await listTags(tempDir, { sort: 'creatordate' })

      expect(tags[0].name).toBe('v1.0.0')
      expect(tags[1].name).toBe('v2.0.0')
    })
  })

  // ==========================================================================
  // 9. Points-at option to filter by commit
  // ==========================================================================
  describe('Points-at option to filter by commit', () => {
    it('should filter tags pointing to specific commit with --points-at', async () => {
      const targetSha = 'a'.repeat(40)
      await createMockGitRepo(tempDir, {
        tags: [
          { name: 'v1.0.0', sha: targetSha },
          { name: 'v1.0.1', sha: targetSha },
          { name: 'v2.0.0', sha: 'b'.repeat(40) }
        ]
      })

      const tags = await listTags(tempDir, { pointsAt: targetSha })

      expect(tags).toHaveLength(2)
      expect(tags.map(t => t.name)).toContain('v1.0.0')
      expect(tags.map(t => t.name)).toContain('v1.0.1')
      expect(tags.map(t => t.name)).not.toContain('v2.0.0')
    })

    it('should filter tags via CLI with --points-at flag', async () => {
      const targetSha = 'a'.repeat(40)
      await createMockGitRepo(tempDir, {
        tags: [
          { name: 'v1.0.0', sha: targetSha },
          { name: 'v2.0.0', sha: 'b'.repeat(40) }
        ]
      })

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('tag', tagCommand)

      const result = await cli.run(['tag', '--points-at', targetSha, '--cwd', tempDir])

      expect(result.exitCode).toBe(0)
      const output = capture.output.stdout.join('\n')
      expect(output).toContain('v1.0.0')
      expect(output).not.toContain('v2.0.0')
    })

    it('should filter tags pointing to HEAD with --points-at HEAD', async () => {
      const headSha = 'a'.repeat(40)
      await createMockGitRepo(tempDir, {
        branches: [{ name: 'main', sha: headSha, isCurrent: true }],
        tags: [
          { name: 'v1.0.0', sha: headSha },
          { name: 'v0.9.0', sha: 'b'.repeat(40) }
        ]
      })

      const tags = await listTags(tempDir, { pointsAt: 'HEAD' })

      expect(tags).toHaveLength(1)
      expect(tags[0].name).toBe('v1.0.0')
    })
  })

  // ==========================================================================
  // 10. Contains option to filter by ancestry
  // ==========================================================================
  describe('Contains option to filter by ancestry', () => {
    it('should filter tags containing specific commit with --contains', async () => {
      await createMockGitRepo(tempDir, {
        tags: [
          { name: 'v1.0.0', sha: 'a'.repeat(40) },
          { name: 'v2.0.0', sha: 'b'.repeat(40) }
        ],
        commits: [
          { sha: 'a'.repeat(40), message: 'First' },
          { sha: 'b'.repeat(40), message: 'Second', parent: 'a'.repeat(40) }
        ]
      })

      const tags = await listTags(tempDir, { contains: 'a'.repeat(40) })

      // v2.0.0 contains v1.0.0's commit in its history
      expect(tags.map(t => t.name)).toContain('v2.0.0')
    })

    it('should filter tags via CLI with --contains flag', async () => {
      const commitSha = 'a'.repeat(40)
      await createMockGitRepo(tempDir, {
        tags: [
          { name: 'v1.0.0', sha: commitSha },
          { name: 'v2.0.0', sha: 'b'.repeat(40) }
        ]
      })

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('tag', tagCommand)

      const result = await cli.run(['tag', '--contains', commitSha, '--cwd', tempDir])

      expect(result.exitCode).toBe(0)
    })
  })

  // ==========================================================================
  // 11. Non-git directory handling
  // ==========================================================================
  describe('Non-git directory handling', () => {
    it('should error when run in non-git directory', async () => {
      const nonGitDir = await createTempDir()

      try {
        await expect(listTags(nonGitDir)).rejects.toThrow(/not a git repository/i)
      } finally {
        await removeTempDir(nonGitDir)
      }
    })

    it('should return non-zero exit code via CLI for non-git directory', async () => {
      const nonGitDir = await createTempDir()

      try {
        const capture = createOutputCapture()
        const cli = createCLI({
          stdout: capture.stdout,
          stderr: capture.stderr
        })
        cli.registerCommand('tag', tagCommand)

        const result = await cli.run(['tag', '--cwd', nonGitDir])

        expect(result.exitCode).toBe(1)
        expect(capture.output.stderr.join('\n')).toMatch(/not a git repository/i)
      } finally {
        await removeTempDir(nonGitDir)
      }
    })
  })

  // ==========================================================================
  // 12. CLI Integration
  // ==========================================================================
  describe('CLI Integration', () => {
    it('should register tag command with CLI', () => {
      const cli = createCLI()

      expect(() => cli.registerCommand('tag', tagCommand)).not.toThrow()
    })

    it('should show help for tag command', async () => {
      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('tag', tagCommand)

      await cli.run(['tag', '--help'])

      const output = capture.output.stdout.join('\n')
      expect(output).toMatch(/tag/i)
    })

    it('should handle unknown flag gracefully', async () => {
      await createMockGitRepo(tempDir)

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('tag', tagCommand)

      const result = await cli.run(['tag', '--unknown-flag', '--cwd', tempDir])

      expect(result.exitCode).toBe(1)
    })
  })

  // ==========================================================================
  // 13. Edge cases
  // ==========================================================================
  describe('Edge cases', () => {
    it('should handle many tags (50+)', async () => {
      const tags = Array.from({ length: 50 }, (_, i) => ({
        name: `v${Math.floor(i / 10)}.${i % 10}.0`,
        sha: `${i}`.padStart(2, '0').repeat(20)
      }))

      await createMockGitRepo(tempDir, { tags })

      const result = await listTags(tempDir)

      expect(result).toHaveLength(50)
    })

    it('should handle empty tag name in create', async () => {
      await createMockGitRepo(tempDir, {
        config: {
          userName: 'Test User',
          userEmail: 'test@example.com'
        }
      })

      await expect(createTag(tempDir, ''))
        .rejects.toThrow(/invalid.*tag.*name|empty/i)
    })

    it('should handle whitespace-only tag name', async () => {
      await createMockGitRepo(tempDir, {
        config: {
          userName: 'Test User',
          userEmail: 'test@example.com'
        }
      })

      await expect(createTag(tempDir, '   '))
        .rejects.toThrow(/invalid.*tag.*name|empty/i)
    })

    it('should handle tag with very long name', async () => {
      await createMockGitRepo(tempDir, {
        config: {
          userName: 'Test User',
          userEmail: 'test@example.com'
        }
      })

      const longName = 'v' + '1'.repeat(200)

      // Should either succeed or fail with clear error
      try {
        await createTag(tempDir, longName)
        const tags = await listTags(tempDir)
        expect(tags.map(t => t.name)).toContain(longName)
      } catch (error) {
        expect((error as Error).message).toMatch(/invalid|too long/i)
      }
    })

    it('should handle special characters in annotated tag message', async () => {
      await createMockGitRepo(tempDir, {
        branches: [{ name: 'main', sha: 'a'.repeat(40), isCurrent: true }],
        config: {
          userName: 'Test User',
          userEmail: 'test@example.com'
        }
      })

      const specialMessage = 'Release with "quotes", <angle brackets>, & ampersands'

      await createTag(tempDir, 'v1.0.0', {
        annotated: true,
        message: specialMessage
      })

      const tagInfo = await showTag(tempDir, 'v1.0.0')
      expect(tagInfo.message).toContain('quotes')
      expect(tagInfo.message).toContain('ampersands')
    })

    it('should handle unicode in tag message', async () => {
      await createMockGitRepo(tempDir, {
        branches: [{ name: 'main', sha: 'a'.repeat(40), isCurrent: true }],
        config: {
          userName: 'Test User',
          userEmail: 'test@example.com'
        }
      })

      const unicodeMessage = 'Release with emoji and international chars'

      await createTag(tempDir, 'v1.0.0', {
        annotated: true,
        message: unicodeMessage
      })

      const tagInfo = await showTag(tempDir, 'v1.0.0')
      expect(tagInfo.message).toContain('emoji')
    })
  })

  // ==========================================================================
  // 14. Verbose output with -v flag
  // ==========================================================================
  describe('Verbose output with -v flag', () => {
    it('should show SHA alongside tag names with -v', async () => {
      const sha = 'abc1234'.padEnd(40, '0')
      await createMockGitRepo(tempDir, {
        tags: [{ name: 'v1.0.0', sha }]
      })

      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })
      cli.registerCommand('tag', tagCommand)

      await cli.run(['tag', '-v', '--cwd', tempDir])

      const output = capture.output.stdout.join('\n')
      expect(output).toContain('v1.0.0')
      expect(output).toContain('abc1234')
    })
  })
})
