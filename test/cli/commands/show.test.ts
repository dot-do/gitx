/**
 * Git Show Command Tests (CLI)
 *
 * RED phase tests for the gitx show command.
 * Tests verify display of commit information, diffs, and file contents at revisions.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import * as fs from 'fs/promises'
import * as path from 'path'
import * as os from 'os'
import * as zlib from 'zlib'
import { promisify } from 'util'
import {
  showCommand,
  getShow,
  formatShowOutput,
  parseRevisionPath,
  ShowOptions,
  ShowResult
} from '../../../src/cli/commands/show'
import { createFSAdapter, FSAdapter } from '../../../src/cli/fs-adapter'
import { createCLI, CommandContext } from '../../../src/cli/index'

const deflate = promisify(zlib.deflate)

// ============================================================================
// Git Object Writing Helpers
// ============================================================================

/**
 * Compute SHA-1 hash of data (simplified - uses crypto)
 */
async function sha1(data: Uint8Array): Promise<string> {
  const crypto = await import('crypto')
  return crypto.createHash('sha1').update(data).digest('hex')
}

/**
 * Write a git object to the objects directory
 */
async function writeGitObject(
  gitDir: string,
  type: string,
  content: Uint8Array | string
): Promise<string> {
  const encoder = new TextEncoder()
  const contentBytes = typeof content === 'string' ? encoder.encode(content) : content
  const header = encoder.encode(`${type} ${contentBytes.length}\0`)

  const fullData = new Uint8Array(header.length + contentBytes.length)
  fullData.set(header)
  fullData.set(contentBytes, header.length)

  const objectSha = await sha1(fullData)
  const compressed = await deflate(Buffer.from(fullData))

  const objDir = path.join(gitDir, 'objects', objectSha.substring(0, 2))
  await fs.mkdir(objDir, { recursive: true })
  await fs.writeFile(
    path.join(objDir, objectSha.substring(2)),
    compressed
  )

  return objectSha
}

/**
 * Create a tree entry buffer
 */
function createTreeEntry(mode: string, name: string, sha: string): Uint8Array {
  const encoder = new TextEncoder()
  const modeAndName = encoder.encode(`${mode} ${name}\0`)
  const shaBytes = new Uint8Array(20)
  for (let i = 0; i < 20; i++) {
    shaBytes[i] = parseInt(sha.substring(i * 2, i * 2 + 2), 16)
  }
  const entry = new Uint8Array(modeAndName.length + 20)
  entry.set(modeAndName)
  entry.set(shaBytes, modeAndName.length)
  return entry
}

/**
 * Write a tree object with entries
 */
async function writeTree(
  gitDir: string,
  entries: Array<{ mode: string; name: string; sha: string }>
): Promise<string> {
  let totalLength = 0
  const entryBuffers: Uint8Array[] = []

  for (const entry of entries) {
    const buf = createTreeEntry(entry.mode, entry.name, entry.sha)
    entryBuffers.push(buf)
    totalLength += buf.length
  }

  const treeContent = new Uint8Array(totalLength)
  let offset = 0
  for (const buf of entryBuffers) {
    treeContent.set(buf, offset)
    offset += buf.length
  }

  return writeGitObject(gitDir, 'tree', treeContent)
}

/**
 * Create a commit object and write it to disk
 */
async function writeCommit(
  gitDir: string,
  options: {
    tree: string
    parents: string[]
    message: string
    author: string
    email: string
    timestamp: number
  }
): Promise<string> {
  const lines: string[] = []
  lines.push(`tree ${options.tree}`)
  for (const parent of options.parents) {
    lines.push(`parent ${parent}`)
  }
  lines.push(`author ${options.author} <${options.email}> ${options.timestamp} +0000`)
  lines.push(`committer ${options.author} <${options.email}> ${options.timestamp} +0000`)
  lines.push('')
  lines.push(options.message)

  const content = lines.join('\n')
  return writeGitObject(gitDir, 'commit', content)
}

/**
 * Write a blob object
 */
async function writeBlob(gitDir: string, content: string): Promise<string> {
  return writeGitObject(gitDir, 'blob', content)
}

/**
 * Write a tag object
 */
async function writeTag(
  gitDir: string,
  options: {
    object: string
    type: string
    tag: string
    tagger: string
    email: string
    timestamp: number
    message: string
  }
): Promise<string> {
  const lines: string[] = []
  lines.push(`object ${options.object}`)
  lines.push(`type ${options.type}`)
  lines.push(`tag ${options.tag}`)
  lines.push(`tagger ${options.tagger} <${options.email}> ${options.timestamp} +0000`)
  lines.push('')
  lines.push(options.message)

  const content = lines.join('\n')
  return writeGitObject(gitDir, 'tag', content)
}

// ============================================================================
// Test Fixtures and Helpers
// ============================================================================

/**
 * Create a temporary directory for test repository
 */
async function createTempDir(): Promise<string> {
  return await fs.mkdtemp(path.join(os.tmpdir(), 'gitx-show-test-'))
}

/**
 * Clean up temporary directory
 */
async function removeTempDir(dirPath: string): Promise<void> {
  try {
    await fs.rm(dirPath, { recursive: true, force: true })
  } catch {
    // Ignore errors during cleanup
  }
}

/**
 * Create a mock git repository with commits
 */
async function createMockGitRepoWithCommits(
  basePath: string,
  options: {
    commitCount?: number
    withTags?: boolean
    withMerge?: boolean
    empty?: boolean
  } = {}
): Promise<{ repoPath: string; commits: string[] }> {
  const gitDir = path.join(basePath, '.git')
  const commits: string[] = []

  // Create basic structure
  await fs.mkdir(gitDir, { recursive: true })
  await fs.mkdir(path.join(gitDir, 'objects', 'info'), { recursive: true })
  await fs.mkdir(path.join(gitDir, 'objects', 'pack'), { recursive: true })
  await fs.mkdir(path.join(gitDir, 'refs', 'heads'), { recursive: true })
  await fs.mkdir(path.join(gitDir, 'refs', 'tags'), { recursive: true })

  // Write HEAD
  await fs.writeFile(path.join(gitDir, 'HEAD'), 'ref: refs/heads/main\n')

  // Write config
  const config = `[core]
\trepositoryformatversion = 0
\tfilemode = true
\tbare = false
`
  await fs.writeFile(path.join(gitDir, 'config'), config)

  if (options.empty) {
    return { repoPath: basePath, commits }
  }

  const commitCount = options.commitCount ?? 3
  const baseTimestamp = 1705312800 // Jan 15, 2024 10:00:00 UTC

  let parentSha = ''

  for (let i = 0; i < commitCount; i++) {
    // Create file content for this commit
    const fileContent = `Line 1 from commit ${i + 1}\nLine 2 from commit ${i + 1}\nLine 3 from commit ${i + 1}`
    const blobSha = await writeBlob(gitDir, fileContent)
    const treeSha = await writeTree(gitDir, [
      { mode: '100644', name: 'file.txt', sha: blobSha }
    ])

    const commitSha = await writeCommit(gitDir, {
      tree: treeSha,
      parents: parentSha ? [parentSha] : [],
      message: `Commit ${i + 1}\n\nThis is the body of commit ${i + 1}.`,
      author: i % 2 === 0 ? 'Alice' : 'Bob',
      email: i % 2 === 0 ? 'alice@example.com' : 'bob@example.com',
      timestamp: baseTimestamp + (i * 3600)
    })

    commits.push(commitSha)
    parentSha = commitSha
  }

  // Point main branch to last commit
  await fs.writeFile(path.join(gitDir, 'refs', 'heads', 'main'), commits[commits.length - 1] + '\n')

  // Create tags if requested
  if (options.withTags && commits.length > 0) {
    // Lightweight tag
    await fs.writeFile(path.join(gitDir, 'refs', 'tags', 'v1.0.0'), commits[0] + '\n')

    // Annotated tag
    const tagSha = await writeTag(gitDir, {
      object: commits[commits.length - 1],
      type: 'commit',
      tag: 'v2.0.0',
      tagger: 'Tagger',
      email: 'tagger@example.com',
      timestamp: baseTimestamp + 10000,
      message: 'Release v2.0.0'
    })
    await fs.writeFile(path.join(gitDir, 'refs', 'tags', 'v2.0.0'), tagSha + '\n')
  }

  // Create merge commit if requested
  if (options.withMerge && commits.length >= 2) {
    const fileContent = 'Merged content'
    const blobSha = await writeBlob(gitDir, fileContent)
    const treeSha = await writeTree(gitDir, [
      { mode: '100644', name: 'file.txt', sha: blobSha }
    ])

    const mergeSha = await writeCommit(gitDir, {
      tree: treeSha,
      parents: [commits[commits.length - 1], commits[0]],
      message: 'Merge branch feature into main',
      author: 'Merger',
      email: 'merger@example.com',
      timestamp: baseTimestamp + 20000
    })
    commits.push(mergeSha)
    await fs.writeFile(path.join(gitDir, 'refs', 'heads', 'main'), mergeSha + '\n')
  }

  return { repoPath: basePath, commits }
}

/**
 * Create output capture for CLI testing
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
// Test Suites
// ============================================================================

describe('Git Show Command (CLI)', () => {
  let tempDir: string

  beforeEach(async () => {
    tempDir = await createTempDir()
  })

  afterEach(async () => {
    await removeTempDir(tempDir)
  })

  // ==========================================================================
  // 1. Shows commit information by SHA
  // ==========================================================================
  describe('Shows commit information by SHA', () => {
    it('should display commit SHA in output', async () => {
      const { repoPath, commits } = await createMockGitRepoWithCommits(tempDir, { commitCount: 1 })
      const adapter = await createFSAdapter(repoPath)

      const result = await getShow(adapter, commits[0])

      expect(result.commit.sha).toBe(commits[0])
    })

    it('should display commit author name', async () => {
      const { repoPath, commits } = await createMockGitRepoWithCommits(tempDir, { commitCount: 1 })
      const adapter = await createFSAdapter(repoPath)

      const result = await getShow(adapter, commits[0])

      expect(result.commit.author.name).toBe('Alice')
    })

    it('should display commit author email', async () => {
      const { repoPath, commits } = await createMockGitRepoWithCommits(tempDir, { commitCount: 1 })
      const adapter = await createFSAdapter(repoPath)

      const result = await getShow(adapter, commits[0])

      expect(result.commit.author.email).toBe('alice@example.com')
    })

    it('should display commit date', async () => {
      const { repoPath, commits } = await createMockGitRepoWithCommits(tempDir, { commitCount: 1 })
      const adapter = await createFSAdapter(repoPath)

      const result = await getShow(adapter, commits[0])

      expect(result.commit.author.date).toBeInstanceOf(Date)
    })

    it('should display commit message', async () => {
      const { repoPath, commits } = await createMockGitRepoWithCommits(tempDir, { commitCount: 1 })
      const adapter = await createFSAdapter(repoPath)

      const result = await getShow(adapter, commits[0])

      expect(result.commit.message).toContain('Commit 1')
    })

    it('should display commit message body', async () => {
      const { repoPath, commits } = await createMockGitRepoWithCommits(tempDir, { commitCount: 1 })
      const adapter = await createFSAdapter(repoPath)

      const result = await getShow(adapter, commits[0])

      expect(result.commit.message).toContain('body of commit 1')
    })

    it('should display parent commit SHA', async () => {
      const { repoPath, commits } = await createMockGitRepoWithCommits(tempDir, { commitCount: 2 })
      const adapter = await createFSAdapter(repoPath)

      const result = await getShow(adapter, commits[1])

      expect(result.commit.parents).toContain(commits[0])
    })
  })

  // ==========================================================================
  // 2. Resolves branch names and tags
  // ==========================================================================
  describe('Resolves branch names and tags', () => {
    it('should resolve branch name to commit', async () => {
      const { repoPath, commits } = await createMockGitRepoWithCommits(tempDir, { commitCount: 2 })
      const adapter = await createFSAdapter(repoPath)

      const result = await getShow(adapter, 'main')

      expect(result.commit.sha).toBe(commits[1])
    })

    it('should resolve HEAD to current commit', async () => {
      const { repoPath, commits } = await createMockGitRepoWithCommits(tempDir, { commitCount: 2 })
      const adapter = await createFSAdapter(repoPath)

      const result = await getShow(adapter, 'HEAD')

      expect(result.commit.sha).toBe(commits[1])
    })

    it('should resolve lightweight tag to commit', async () => {
      const { repoPath, commits } = await createMockGitRepoWithCommits(tempDir, {
        commitCount: 2,
        withTags: true
      })
      const adapter = await createFSAdapter(repoPath)

      const result = await getShow(adapter, 'v1.0.0')

      expect(result.commit.sha).toBe(commits[0])
    })

    it('should resolve annotated tag to commit', async () => {
      const { repoPath, commits } = await createMockGitRepoWithCommits(tempDir, {
        commitCount: 2,
        withTags: true
      })
      const adapter = await createFSAdapter(repoPath)

      const result = await getShow(adapter, 'v2.0.0')

      expect(result.commit.sha).toBe(commits[1])
    })

    it('should support HEAD~n syntax', async () => {
      const { repoPath, commits } = await createMockGitRepoWithCommits(tempDir, { commitCount: 3 })
      const adapter = await createFSAdapter(repoPath)

      const result = await getShow(adapter, 'HEAD~1')

      expect(result.commit.sha).toBe(commits[1])
    })

    it('should support HEAD^n syntax', async () => {
      const { repoPath, commits } = await createMockGitRepoWithCommits(tempDir, { commitCount: 3 })
      const adapter = await createFSAdapter(repoPath)

      const result = await getShow(adapter, 'HEAD^')

      expect(result.commit.sha).toBe(commits[1])
    })

    it('should resolve short SHA', async () => {
      const { repoPath, commits } = await createMockGitRepoWithCommits(tempDir, { commitCount: 1 })
      const adapter = await createFSAdapter(repoPath)

      const shortSha = commits[0].substring(0, 7)
      const result = await getShow(adapter, shortSha)

      expect(result.commit.sha).toBe(commits[0])
    })
  })

  // ==========================================================================
  // 3. Shows diff for commit changes
  // ==========================================================================
  describe('Shows diff for commit changes', () => {
    it('should include diff in default output', async () => {
      const { repoPath, commits } = await createMockGitRepoWithCommits(tempDir, { commitCount: 2 })
      const adapter = await createFSAdapter(repoPath)

      const result = await getShow(adapter, commits[1])

      expect(result.diff).toBeDefined()
      expect(result.diff?.entries.length).toBeGreaterThan(0)
    })

    it('should show added lines in diff', async () => {
      const { repoPath, commits } = await createMockGitRepoWithCommits(tempDir, { commitCount: 2 })
      const adapter = await createFSAdapter(repoPath)

      const result = await getShow(adapter, commits[1])

      const allLines = result.diff?.entries.flatMap(e => e.hunks.flatMap(h => h.lines)) ?? []
      expect(allLines.some(l => l.type === 'addition')).toBe(true)
    })

    it('should show deleted lines in diff', async () => {
      const { repoPath, commits } = await createMockGitRepoWithCommits(tempDir, { commitCount: 2 })
      const adapter = await createFSAdapter(repoPath)

      const result = await getShow(adapter, commits[1])

      const allLines = result.diff?.entries.flatMap(e => e.hunks.flatMap(h => h.lines)) ?? []
      expect(allLines.some(l => l.type === 'deletion')).toBe(true)
    })

    it('should show file names in diff', async () => {
      const { repoPath, commits } = await createMockGitRepoWithCommits(tempDir, { commitCount: 2 })
      const adapter = await createFSAdapter(repoPath)

      const result = await getShow(adapter, commits[1])

      expect(result.diff?.entries.some(e => e.path === 'file.txt')).toBe(true)
    })

    it('should handle initial commit (no parent)', async () => {
      const { repoPath, commits } = await createMockGitRepoWithCommits(tempDir, { commitCount: 1 })
      const adapter = await createFSAdapter(repoPath)

      const result = await getShow(adapter, commits[0])

      // Initial commit should show all files as new additions
      expect(result.diff).toBeDefined()
      const allLines = result.diff?.entries.flatMap(e => e.hunks.flatMap(h => h.lines)) ?? []
      expect(allLines.every(l => l.type === 'addition')).toBe(true)
    })
  })

  // ==========================================================================
  // 4. Shows file content at revision
  // ==========================================================================
  describe('Shows file content at revision', () => {
    it('should show file content with revision:path syntax', async () => {
      const { repoPath, commits } = await createMockGitRepoWithCommits(tempDir, { commitCount: 1 })
      const adapter = await createFSAdapter(repoPath)

      const result = await getShow(adapter, `${commits[0]}:file.txt`)

      expect(result.fileContent).toBeDefined()
      expect(result.fileContent).toContain('Line 1 from commit 1')
    })

    it('should show file content with path option', async () => {
      const { repoPath, commits } = await createMockGitRepoWithCommits(tempDir, { commitCount: 1 })
      const adapter = await createFSAdapter(repoPath)

      const result = await getShow(adapter, commits[0], { path: 'file.txt' })

      expect(result.fileContent).toBeDefined()
      expect(result.fileContent).toContain('Line 1 from commit 1')
    })

    it('should return raw file content without commit metadata', async () => {
      const { repoPath, commits } = await createMockGitRepoWithCommits(tempDir, { commitCount: 1 })
      const adapter = await createFSAdapter(repoPath)

      const result = await getShow(adapter, `${commits[0]}:file.txt`, { format: 'raw' })

      expect(result.fileContent).not.toContain('Author:')
      expect(result.fileContent).not.toContain('Date:')
    })

    it('should handle binary file indication', async () => {
      // Binary files should be indicated as such
      const { repoPath, commits } = await createMockGitRepoWithCommits(tempDir, { commitCount: 1 })
      const adapter = await createFSAdapter(repoPath)

      // Add a binary file
      const gitDir = path.join(repoPath, '.git')
      const binaryContent = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
      const blobSha = await writeGitObject(gitDir, 'blob', binaryContent)
      const treeSha = await writeTree(gitDir, [
        { mode: '100644', name: 'image.png', sha: blobSha }
      ])
      const commitSha = await writeCommit(gitDir, {
        tree: treeSha,
        parents: [commits[0]],
        message: 'Add binary file',
        author: 'Test',
        email: 'test@example.com',
        timestamp: 1705400000
      })
      await fs.writeFile(path.join(gitDir, 'refs', 'heads', 'main'), commitSha + '\n')

      const result = await getShow(adapter, `${commitSha}:image.png`)

      expect(result.isBinary).toBe(true)
    })

    it('should throw error for non-existent file', async () => {
      const { repoPath, commits } = await createMockGitRepoWithCommits(tempDir, { commitCount: 1 })
      const adapter = await createFSAdapter(repoPath)

      await expect(
        getShow(adapter, `${commits[0]}:nonexistent.txt`)
      ).rejects.toThrow()
    })
  })

  // ==========================================================================
  // 5. Shows tag information
  // ==========================================================================
  describe('Shows tag information', () => {
    it('should show annotated tag details', async () => {
      const { repoPath, commits } = await createMockGitRepoWithCommits(tempDir, {
        commitCount: 1,
        withTags: true
      })
      const adapter = await createFSAdapter(repoPath)

      // Use --show-tag-details or similar option
      const result = await getShow(adapter, 'v2.0.0', { showTagDetails: true })

      expect(result.tag).toBeDefined()
      expect(result.tag?.name).toBe('v2.0.0')
    })

    it('should show tag tagger name', async () => {
      const { repoPath } = await createMockGitRepoWithCommits(tempDir, {
        commitCount: 1,
        withTags: true
      })
      const adapter = await createFSAdapter(repoPath)

      const result = await getShow(adapter, 'v2.0.0', { showTagDetails: true })

      expect(result.tag?.tagger?.name).toBe('Tagger')
    })

    it('should show tag message', async () => {
      const { repoPath } = await createMockGitRepoWithCommits(tempDir, {
        commitCount: 1,
        withTags: true
      })
      const adapter = await createFSAdapter(repoPath)

      const result = await getShow(adapter, 'v2.0.0', { showTagDetails: true })

      expect(result.tag?.message).toContain('Release v2.0.0')
    })

    it('should show tag target commit', async () => {
      const { repoPath, commits } = await createMockGitRepoWithCommits(tempDir, {
        commitCount: 2,
        withTags: true
      })
      const adapter = await createFSAdapter(repoPath)

      const result = await getShow(adapter, 'v2.0.0', { showTagDetails: true })

      expect(result.tag?.target).toBe(commits[1])
    })
  })

  // ==========================================================================
  // 6. Supports output formats
  // ==========================================================================
  describe('Supports output formats', () => {
    it('should support format=commit (default)', async () => {
      const { repoPath, commits } = await createMockGitRepoWithCommits(tempDir, { commitCount: 1 })
      const adapter = await createFSAdapter(repoPath)

      const result = await getShow(adapter, commits[0], { format: 'commit' })

      // Should include both commit info and diff
      expect(result.commit).toBeDefined()
      expect(result.diff).toBeDefined()
    })

    it('should support format=diff (diff only)', async () => {
      const { repoPath, commits } = await createMockGitRepoWithCommits(tempDir, { commitCount: 2 })
      const adapter = await createFSAdapter(repoPath)

      const result = await getShow(adapter, commits[1], { format: 'diff' })

      expect(result.diff).toBeDefined()
    })

    it('should support format=raw', async () => {
      const { repoPath, commits } = await createMockGitRepoWithCommits(tempDir, { commitCount: 1 })
      const adapter = await createFSAdapter(repoPath)

      const result = await getShow(adapter, commits[0], { format: 'raw' })

      // Raw format shows the raw git object content
      expect(result.rawContent).toBeDefined()
    })

    it('should support --stat option', async () => {
      const { repoPath, commits } = await createMockGitRepoWithCommits(tempDir, { commitCount: 2 })
      const adapter = await createFSAdapter(repoPath)

      const result = await getShow(adapter, commits[1], { stat: true })

      expect(result.stats).toBeDefined()
      expect(result.stats?.filesChanged).toBeGreaterThan(0)
    })

    it('should support --numstat option', async () => {
      const { repoPath, commits } = await createMockGitRepoWithCommits(tempDir, { commitCount: 2 })
      const adapter = await createFSAdapter(repoPath)

      const result = await getShow(adapter, commits[1], { numstat: true })

      expect(result.numstats).toBeDefined()
      expect(result.numstats?.length).toBeGreaterThan(0)
    })

    it('should support --name-only option', async () => {
      const { repoPath, commits } = await createMockGitRepoWithCommits(tempDir, { commitCount: 2 })
      const adapter = await createFSAdapter(repoPath)

      const result = await getShow(adapter, commits[1], { nameOnly: true })

      expect(result.changedFiles).toBeDefined()
      expect(result.changedFiles).toContain('file.txt')
    })

    it('should support --name-status option', async () => {
      const { repoPath, commits } = await createMockGitRepoWithCommits(tempDir, { commitCount: 2 })
      const adapter = await createFSAdapter(repoPath)

      const result = await getShow(adapter, commits[1], { nameStatus: true })

      expect(result.fileStatuses).toBeDefined()
      expect(result.fileStatuses?.some(f => f.path === 'file.txt')).toBe(true)
    })
  })

  // ==========================================================================
  // 7. Supports --no-patch option
  // ==========================================================================
  describe('Supports --no-patch option', () => {
    it('should hide diff when --no-patch is set', async () => {
      const { repoPath, commits } = await createMockGitRepoWithCommits(tempDir, { commitCount: 2 })
      const adapter = await createFSAdapter(repoPath)

      const result = await getShow(adapter, commits[1], { noPatch: true })

      expect(result.diff).toBeUndefined()
    })

    it('should still show commit info with --no-patch', async () => {
      const { repoPath, commits } = await createMockGitRepoWithCommits(tempDir, { commitCount: 2 })
      const adapter = await createFSAdapter(repoPath)

      const result = await getShow(adapter, commits[1], { noPatch: true })

      expect(result.commit).toBeDefined()
      expect(result.commit.sha).toBe(commits[1])
    })
  })

  // ==========================================================================
  // 8. Shows merge commit information
  // ==========================================================================
  describe('Shows merge commit information', () => {
    it('should show multiple parents for merge commit', async () => {
      const { repoPath, commits } = await createMockGitRepoWithCommits(tempDir, {
        commitCount: 2,
        withMerge: true
      })
      const adapter = await createFSAdapter(repoPath)

      const mergeCommit = commits[commits.length - 1]
      const result = await getShow(adapter, mergeCommit)

      expect(result.commit.parents.length).toBe(2)
    })

    it('should indicate merge commit in output', async () => {
      const { repoPath, commits } = await createMockGitRepoWithCommits(tempDir, {
        commitCount: 2,
        withMerge: true
      })
      const adapter = await createFSAdapter(repoPath)

      const mergeCommit = commits[commits.length - 1]
      const result = await getShow(adapter, mergeCommit)

      expect(result.commit.isMerge).toBe(true)
    })

    it('should show combined diff for merge commit', async () => {
      const { repoPath, commits } = await createMockGitRepoWithCommits(tempDir, {
        commitCount: 2,
        withMerge: true
      })
      const adapter = await createFSAdapter(repoPath)

      const mergeCommit = commits[commits.length - 1]
      const result = await getShow(adapter, mergeCommit)

      // Merge commits may have combined diff
      expect(result.diff).toBeDefined()
    })
  })

  // ==========================================================================
  // 9. Supports tree object display
  // ==========================================================================
  describe('Supports tree object display', () => {
    it('should show tree entries when given tree SHA', async () => {
      const { repoPath, commits } = await createMockGitRepoWithCommits(tempDir, { commitCount: 1 })
      const adapter = await createFSAdapter(repoPath)

      // Get tree SHA from commit
      const commitResult = await getShow(adapter, commits[0])
      const treeSha = commitResult.commit.tree

      const result = await getShow(adapter, treeSha)

      expect(result.tree).toBeDefined()
      expect(result.tree?.entries.length).toBeGreaterThan(0)
    })

    it('should show tree entry names', async () => {
      const { repoPath, commits } = await createMockGitRepoWithCommits(tempDir, { commitCount: 1 })
      const adapter = await createFSAdapter(repoPath)

      const commitResult = await getShow(adapter, commits[0])
      const treeSha = commitResult.commit.tree

      const result = await getShow(adapter, treeSha)

      expect(result.tree?.entries.some(e => e.name === 'file.txt')).toBe(true)
    })

    it('should show tree entry modes', async () => {
      const { repoPath, commits } = await createMockGitRepoWithCommits(tempDir, { commitCount: 1 })
      const adapter = await createFSAdapter(repoPath)

      const commitResult = await getShow(adapter, commits[0])
      const treeSha = commitResult.commit.tree

      const result = await getShow(adapter, treeSha)

      expect(result.tree?.entries.some(e => e.mode === '100644')).toBe(true)
    })
  })

  // ==========================================================================
  // 10. Error handling
  // ==========================================================================
  describe('Error handling', () => {
    it('should throw error for non-existent revision', async () => {
      const { repoPath } = await createMockGitRepoWithCommits(tempDir, { commitCount: 1 })
      const adapter = await createFSAdapter(repoPath)

      await expect(
        getShow(adapter, 'nonexistent')
      ).rejects.toThrow()
    })

    it('should throw error for invalid SHA', async () => {
      const { repoPath } = await createMockGitRepoWithCommits(tempDir, { commitCount: 1 })
      const adapter = await createFSAdapter(repoPath)

      await expect(
        getShow(adapter, 'invalid-sha')
      ).rejects.toThrow()
    })

    it('should throw error for empty repository', async () => {
      const { repoPath } = await createMockGitRepoWithCommits(tempDir, { empty: true })
      const adapter = await createFSAdapter(repoPath)

      await expect(
        getShow(adapter, 'HEAD')
      ).rejects.toThrow()
    })

    it('should provide helpful error message for missing revision', async () => {
      const { repoPath } = await createMockGitRepoWithCommits(tempDir, { commitCount: 1 })
      const adapter = await createFSAdapter(repoPath)

      try {
        await getShow(adapter, 'missing-ref')
        expect.fail('Should have thrown')
      } catch (err) {
        expect((err as Error).message).toMatch(/not found|invalid|unknown/i)
      }
    })
  })

  // ==========================================================================
  // 11. Output formatting
  // ==========================================================================
  describe('Output formatting', () => {
    it('should format commit header with SHA', async () => {
      const { repoPath, commits } = await createMockGitRepoWithCommits(tempDir, { commitCount: 1 })
      const adapter = await createFSAdapter(repoPath)

      const result = await getShow(adapter, commits[0])
      const formatted = formatShowOutput(result)

      expect(formatted).toContain(`commit ${commits[0]}`)
    })

    it('should format author line', async () => {
      const { repoPath, commits } = await createMockGitRepoWithCommits(tempDir, { commitCount: 1 })
      const adapter = await createFSAdapter(repoPath)

      const result = await getShow(adapter, commits[0])
      const formatted = formatShowOutput(result)

      expect(formatted).toMatch(/Author:.*Alice/)
    })

    it('should format date line', async () => {
      const { repoPath, commits } = await createMockGitRepoWithCommits(tempDir, { commitCount: 1 })
      const adapter = await createFSAdapter(repoPath)

      const result = await getShow(adapter, commits[0])
      const formatted = formatShowOutput(result)

      expect(formatted).toMatch(/Date:/)
    })

    it('should indent commit message', async () => {
      const { repoPath, commits } = await createMockGitRepoWithCommits(tempDir, { commitCount: 1 })
      const adapter = await createFSAdapter(repoPath)

      const result = await getShow(adapter, commits[0])
      const formatted = formatShowOutput(result)

      // Git typically indents commit messages with 4 spaces
      expect(formatted).toMatch(/^    /m)
    })

    it('should format diff headers', async () => {
      const { repoPath, commits } = await createMockGitRepoWithCommits(tempDir, { commitCount: 2 })
      const adapter = await createFSAdapter(repoPath)

      const result = await getShow(adapter, commits[1])
      const formatted = formatShowOutput(result)

      expect(formatted).toMatch(/diff --git/)
    })
  })

  // ==========================================================================
  // 12. Parse revision:path syntax
  // ==========================================================================
  describe('Parse revision:path syntax', () => {
    it('should parse commit:path format', () => {
      const result = parseRevisionPath('abc123:src/file.ts')

      expect(result.revision).toBe('abc123')
      expect(result.path).toBe('src/file.ts')
    })

    it('should parse HEAD:path format', () => {
      const result = parseRevisionPath('HEAD:README.md')

      expect(result.revision).toBe('HEAD')
      expect(result.path).toBe('README.md')
    })

    it('should parse branch:path format', () => {
      const result = parseRevisionPath('main:package.json')

      expect(result.revision).toBe('main')
      expect(result.path).toBe('package.json')
    })

    it('should handle revision without path', () => {
      const result = parseRevisionPath('HEAD')

      expect(result.revision).toBe('HEAD')
      expect(result.path).toBeUndefined()
    })

    it('should handle paths with colons', () => {
      const result = parseRevisionPath('HEAD:C:/Users/file.txt')

      expect(result.revision).toBe('HEAD')
      expect(result.path).toBe('C:/Users/file.txt')
    })
  })

  // ==========================================================================
  // CLI Integration Tests
  // ==========================================================================
  describe('CLI Integration', () => {
    it('should register show command handler', async () => {
      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })

      cli.registerCommand('show', showCommand)

      const result = await cli.run(['show', 'HEAD'], { skipCwdCheck: true })

      // Should execute (and throw "Not implemented" in RED phase)
      expect(result.error?.message).toBe('Not implemented')
    })

    it('should parse show command options from CLI args', async () => {
      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })

      let capturedCtx: CommandContext | null = null
      cli.registerCommand('show', (ctx) => {
        capturedCtx = ctx
        throw new Error('Not implemented')
      })

      await cli.run(['show', '--stat', 'HEAD'])

      expect(capturedCtx?.options.stat).toBe(true)
    })

    it('should pass revision argument to show command', async () => {
      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })

      let capturedCtx: CommandContext | null = null
      cli.registerCommand('show', (ctx) => {
        capturedCtx = ctx
        throw new Error('Not implemented')
      })

      await cli.run(['show', 'abc123'])

      expect(capturedCtx?.args).toContain('abc123')
    })

    it('should support --no-patch option', async () => {
      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })

      let capturedCtx: CommandContext | null = null
      cli.registerCommand('show', (ctx) => {
        capturedCtx = ctx
        throw new Error('Not implemented')
      })

      await cli.run(['show', '--no-patch', 'HEAD'])

      expect(capturedCtx?.options.noPatch || capturedCtx?.options['no-patch']).toBeDefined()
    })

    it('should support --format option', async () => {
      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })

      let capturedCtx: CommandContext | null = null
      cli.registerCommand('show', (ctx) => {
        capturedCtx = ctx
        throw new Error('Not implemented')
      })

      await cli.run(['show', '--format', 'raw', 'HEAD'])

      expect(capturedCtx?.options.format).toBe('raw')
    })

    it('should handle revision:path argument', async () => {
      const capture = createOutputCapture()
      const cli = createCLI({
        stdout: capture.stdout,
        stderr: capture.stderr
      })

      let capturedCtx: CommandContext | null = null
      cli.registerCommand('show', (ctx) => {
        capturedCtx = ctx
        throw new Error('Not implemented')
      })

      await cli.run(['show', 'HEAD:src/file.ts'])

      expect(capturedCtx?.args).toContain('HEAD:src/file.ts')
    })
  })

  // ==========================================================================
  // Module Exports Tests
  // ==========================================================================
  describe('Module Exports', () => {
    it('should export showCommand function', async () => {
      const module = await import('../../../src/cli/commands/show')
      expect(typeof module.showCommand).toBe('function')
    })

    it('should export getShow function', async () => {
      const module = await import('../../../src/cli/commands/show')
      expect(typeof module.getShow).toBe('function')
    })

    it('should export formatShowOutput function', async () => {
      const module = await import('../../../src/cli/commands/show')
      expect(typeof module.formatShowOutput).toBe('function')
    })

    it('should export parseRevisionPath function', async () => {
      const module = await import('../../../src/cli/commands/show')
      expect(typeof module.parseRevisionPath).toBe('function')
    })

    it('should export ShowOptions type', async () => {
      // Type check - verifies the export exists
      const opts: ShowOptions = {
        format: 'commit',
        noPatch: false
      }
      expect(opts.format).toBe('commit')
    })

    it('should export ShowResult type', async () => {
      // Type check - verifies the export exists
      const result: Partial<ShowResult> = {
        commit: {
          sha: 'abc123',
          message: 'test',
          author: { name: 'Test', email: 'test@example.com', date: new Date() },
          tree: 'tree123',
          parents: [],
          isMerge: false
        }
      }
      expect(result.commit?.sha).toBe('abc123')
    })
  })
})
