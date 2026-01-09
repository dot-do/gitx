/**
 * @fileoverview Git Capability Interface Tests
 *
 * Tests for the Git capability interface that integrates:
 * - Pack file parsing and generation
 * - Wire protocol operations
 * - DO storage integration
 * - Object storage interface methods
 *
 * This test suite validates the integration between core Git operations
 * and the storage layer, ensuring all capabilities work correctly together.
 *
 * @module test/capability/git-capability
 */

import { describe, it, expect, beforeEach } from 'vitest'
import {
  // Storage types
  ObjectStore,
  BasicObjectStore,
  RefObjectStore,
  TreeDiffObjectStore,
  CommitProvider,
  BasicCommitProvider,
  validateRefName,
  validateRefUpdate,
  validateStoreParams,
  assertValidSha,
  assertValidRefName,
} from '../../src/types/storage'
import {
  // Object types
  ObjectType,
  CommitObject,
  TreeObject,
  TreeEntry,
  Author,
  isValidSha,
  isValidObjectType,
  isValidMode,
} from '../../src/types/objects'
import { hexToBytes, bytesToHex } from '../../src/utils/hash'
import { hashObject } from '../../src/utils/hash'

// ============================================================================
// Test Helpers
// ============================================================================

const encoder = new TextEncoder()
const decoder = new TextDecoder()

/**
 * Serialize tree entries into raw Git tree content (WITHOUT header).
 * This matches how ObjectStore stores tree data.
 */
function serializeTreeRaw(entries: TreeEntry[]): Uint8Array {
  // Sort entries by name (Git sorts directories as if they have trailing /)
  const sortedEntries = [...entries].sort((a, b) => {
    const aName = a.mode === '040000' ? a.name + '/' : a.name
    const bName = b.mode === '040000' ? b.name + '/' : b.name
    return aName.localeCompare(bName)
  })

  // Build entry content
  const entryParts: Uint8Array[] = []
  for (const entry of sortedEntries) {
    const modeName = encoder.encode(`${entry.mode} ${entry.name}\0`)
    const sha20 = hexToBytes(entry.sha)
    const entryData = new Uint8Array(modeName.length + 20)
    entryData.set(modeName)
    entryData.set(sha20, modeName.length)
    entryParts.push(entryData)
  }

  // Calculate total content length
  const contentLength = entryParts.reduce((sum, part) => sum + part.length, 0)
  const content = new Uint8Array(contentLength)
  let offset = 0
  for (const part of entryParts) {
    content.set(part, offset)
    offset += part.length
  }

  return content
}

/**
 * Parse tree entries from raw Git tree data (WITHOUT header).
 * This matches how ObjectStore retrieves tree data.
 */
function parseTreeRaw(data: Uint8Array): TreeObject {
  const entries: TreeEntry[] = []
  let offset = 0

  while (offset < data.length) {
    // Find the null byte after mode+name
    let nullIndex = offset
    while (nullIndex < data.length && data[nullIndex] !== 0) {
      nullIndex++
    }

    const modeNameStr = decoder.decode(data.slice(offset, nullIndex))
    const spaceIndex = modeNameStr.indexOf(' ')
    const mode = modeNameStr.slice(0, spaceIndex)
    const name = modeNameStr.slice(spaceIndex + 1)

    // Read 20-byte SHA
    const sha20 = data.slice(nullIndex + 1, nullIndex + 21)
    const entrySha = bytesToHex(sha20)

    entries.push({ mode, name, sha: entrySha })
    offset = nullIndex + 21
  }

  return { type: 'tree', entries }
}

/**
 * Parse author line from commit content.
 */
function parseAuthorLine(line: string): Author {
  // Format: "author Name <email> timestamp timezone"
  const match = line.match(/^(?:author|committer) (.+?) <(.+?)> (\d+) ([+-]\d{4})$/)
  if (!match) {
    throw new Error(`Invalid author line: ${line}`)
  }
  return {
    name: match[1],
    email: match[2],
    timestamp: parseInt(match[3], 10),
    timezone: match[4],
  }
}

/**
 * Parse commit from raw Git commit data (WITHOUT header).
 * This matches how ObjectStore retrieves commit data.
 */
function parseCommitRaw(data: Uint8Array): CommitObject {
  const content = decoder.decode(data)
  const lines = content.split('\n')

  let tree = ''
  const parents: string[] = []
  let author: Author | null = null
  let committer: Author | null = null
  let messageStartIndex = 0

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    if (line === '') {
      messageStartIndex = i + 1
      break
    }

    if (line.startsWith('tree ')) {
      tree = line.slice(5)
    } else if (line.startsWith('parent ')) {
      parents.push(line.slice(7))
    } else if (line.startsWith('author ')) {
      author = parseAuthorLine(line)
    } else if (line.startsWith('committer ')) {
      committer = parseAuthorLine(line)
    }
  }

  const message = lines.slice(messageStartIndex).join('\n')

  if (!tree || !author || !committer) {
    throw new Error('Invalid commit: missing required fields')
  }

  return {
    type: 'commit',
    tree,
    parents,
    author,
    committer,
    message,
  }
}

// Sample SHA-1 hashes for testing
const SHA1_COMMIT_1 = 'a'.repeat(40)
const SHA1_COMMIT_2 = 'b'.repeat(40)
const SHA1_TREE_1 = 'c'.repeat(40)
const SHA1_BLOB_1 = 'd'.repeat(40)
const ZERO_SHA = '0'.repeat(40)

// Sample author for testing
const sampleAuthor: Author = {
  name: 'Test User',
  email: 'test@example.com',
  timestamp: 1704067200,
  timezone: '+0000',
}

/**
 * Mock implementation of ObjectStore for testing.
 * Implements all required interfaces for Git capability testing.
 */
class MockGitCapabilityStore implements ObjectStore, CommitProvider {
  private objects: Map<string, { type: ObjectType; data: Uint8Array }> = new Map()
  private refs: Map<string, string> = new Map()
  private parsedCommits: Map<string, CommitObject> = new Map()
  private parsedTrees: Map<string, TreeObject> = new Map()

  // ─────────────────────────────────────────────────────────────────────────
  // ObjectStore Implementation
  // ─────────────────────────────────────────────────────────────────────────

  async getObject(sha: string): Promise<{ type: string; data: Uint8Array } | null> {
    return this.objects.get(sha) || null
  }

  async storeObject(type: string, data: Uint8Array): Promise<string> {
    const sha = await hashObject(type, data)
    this.objects.set(sha, { type: type as ObjectType, data })
    return sha
  }

  async hasObject(sha: string): Promise<boolean> {
    return this.objects.has(sha)
  }

  async getRef(refName: string): Promise<string | null> {
    return this.refs.get(refName) || null
  }

  async setRef(refName: string, sha: string): Promise<void> {
    this.refs.set(refName, sha)
  }

  async deleteRef(refName: string): Promise<boolean> {
    return this.refs.delete(refName)
  }

  async listRefs(prefix: string): Promise<Array<{ name: string; sha: string }>> {
    const result: Array<{ name: string; sha: string }> = []
    for (const [name, sha] of this.refs) {
      if (name.startsWith(prefix)) {
        result.push({ name, sha })
      }
    }
    return result
  }

  async getTree(sha: string): Promise<TreeObject | null> {
    const cached = this.parsedTrees.get(sha)
    if (cached) return cached

    const obj = this.objects.get(sha)
    if (!obj || obj.type !== 'tree') return null

    const tree = parseTreeRaw(obj.data)
    this.parsedTrees.set(sha, tree)
    return tree
  }

  async getBlob(sha: string): Promise<Uint8Array | null> {
    const obj = this.objects.get(sha)
    if (!obj || obj.type !== 'blob') return null
    return obj.data
  }

  async exists(sha: string): Promise<boolean> {
    return this.hasObject(sha)
  }

  // ─────────────────────────────────────────────────────────────────────────
  // CommitProvider Implementation
  // ─────────────────────────────────────────────────────────────────────────

  async getCommit(sha: string): Promise<CommitObject | null> {
    const cached = this.parsedCommits.get(sha)
    if (cached) return cached

    const obj = this.objects.get(sha)
    if (!obj || obj.type !== 'commit') return null

    const commit = parseCommitRaw(obj.data)
    this.parsedCommits.set(sha, commit)
    return commit
  }

  // ─────────────────────────────────────────────────────────────────────────
  // Test Helpers
  // ─────────────────────────────────────────────────────────────────────────

  /**
   * Directly inject an object for testing
   */
  injectObject(sha: string, type: ObjectType, data: Uint8Array): void {
    this.objects.set(sha, { type, data })
  }

  /**
   * Clear all stored objects and refs
   */
  clear(): void {
    this.objects.clear()
    this.refs.clear()
    this.parsedCommits.clear()
    this.parsedTrees.clear()
  }

  /**
   * Get object count for testing
   */
  getObjectCount(): number {
    return this.objects.size
  }

  /**
   * Get ref count for testing
   */
  getRefCount(): number {
    return this.refs.size
  }
}

// ============================================================================
// Validation Helper Tests
// ============================================================================

describe('Git Capability Validation Helpers', () => {
  describe('validateRefName', () => {
    it('should accept valid ref names', () => {
      expect(validateRefName('refs/heads/main').isValid).toBe(true)
      expect(validateRefName('refs/tags/v1.0.0').isValid).toBe(true)
      expect(validateRefName('refs/remotes/origin/main').isValid).toBe(true)
      expect(validateRefName('HEAD').isValid).toBe(true)
    })

    it('should reject ref names starting with dot or slash', () => {
      expect(validateRefName('.hidden').isValid).toBe(false)
      expect(validateRefName('/refs/heads/main').isValid).toBe(false)
    })

    it('should reject ref names ending with slash or dot', () => {
      expect(validateRefName('refs/heads/').isValid).toBe(false)
      expect(validateRefName('refs/heads/main.').isValid).toBe(false)
    })

    it('should reject ref names containing ".."', () => {
      expect(validateRefName('refs/heads/../main').isValid).toBe(false)
      expect(validateRefName('refs..heads').isValid).toBe(false)
    })

    it('should reject ref names containing "//"', () => {
      expect(validateRefName('refs//heads/main').isValid).toBe(false)
    })

    it('should reject ref names ending with ".lock"', () => {
      expect(validateRefName('refs/heads/main.lock').isValid).toBe(false)
    })

    it('should reject ref names with control characters', () => {
      expect(validateRefName('refs/heads/ma\x00in').isValid).toBe(false)
      expect(validateRefName('refs/heads/ma\x1fin').isValid).toBe(false)
    })

    it('should reject ref names with special characters', () => {
      expect(validateRefName('refs/heads/main branch').isValid).toBe(false)
      expect(validateRefName('refs/heads/main~1').isValid).toBe(false)
      expect(validateRefName('refs/heads/main^1').isValid).toBe(false)
      expect(validateRefName('refs/heads/main:path').isValid).toBe(false)
      expect(validateRefName('refs/heads/main?').isValid).toBe(false)
      expect(validateRefName('refs/heads/main*').isValid).toBe(false)
      expect(validateRefName('refs/heads/main[0]').isValid).toBe(false)
      expect(validateRefName('refs/heads/main\\foo').isValid).toBe(false)
    })
  })

  describe('validateRefUpdate', () => {
    it('should accept valid ref update (update existing)', () => {
      expect(validateRefUpdate('refs/heads/main', SHA1_COMMIT_1, SHA1_COMMIT_2).isValid).toBe(true)
    })

    it('should accept valid ref creation (zero old SHA)', () => {
      expect(validateRefUpdate('refs/heads/new', ZERO_SHA, SHA1_COMMIT_1).isValid).toBe(true)
    })

    it('should accept valid ref deletion (zero new SHA)', () => {
      expect(validateRefUpdate('refs/heads/old', SHA1_COMMIT_1, ZERO_SHA).isValid).toBe(true)
    })

    it('should reject both SHAs being zero', () => {
      expect(validateRefUpdate('refs/heads/main', ZERO_SHA, ZERO_SHA).isValid).toBe(false)
    })

    it('should reject invalid old SHA', () => {
      expect(validateRefUpdate('refs/heads/main', 'invalid', SHA1_COMMIT_1).isValid).toBe(false)
    })

    it('should reject invalid new SHA', () => {
      expect(validateRefUpdate('refs/heads/main', SHA1_COMMIT_1, 'invalid').isValid).toBe(false)
    })

    it('should reject invalid ref name', () => {
      expect(validateRefUpdate('refs/../main', SHA1_COMMIT_1, SHA1_COMMIT_2).isValid).toBe(false)
    })
  })

  describe('validateStoreParams', () => {
    it('should accept valid blob type and data', () => {
      const result = validateStoreParams('blob', new Uint8Array([1, 2, 3]))
      expect(result.isValid).toBe(true)
    })

    it('should accept valid tree type and data', () => {
      const result = validateStoreParams('tree', new Uint8Array([1, 2, 3]))
      expect(result.isValid).toBe(true)
    })

    it('should accept valid commit type and data', () => {
      const result = validateStoreParams('commit', new Uint8Array([1, 2, 3]))
      expect(result.isValid).toBe(true)
    })

    it('should accept valid tag type and data', () => {
      const result = validateStoreParams('tag', new Uint8Array([1, 2, 3]))
      expect(result.isValid).toBe(true)
    })

    it('should reject invalid object type', () => {
      const result = validateStoreParams('invalid', new Uint8Array([1, 2, 3]))
      expect(result.isValid).toBe(false)
      expect(result.error).toContain('Invalid object type')
    })
  })

  describe('assertValidSha', () => {
    it('should not throw for valid SHA', () => {
      expect(() => assertValidSha(SHA1_COMMIT_1)).not.toThrow()
    })

    it('should throw for invalid SHA', () => {
      expect(() => assertValidSha('invalid')).toThrow()
      expect(() => assertValidSha('abc')).toThrow()
      expect(() => assertValidSha('g'.repeat(40))).toThrow()
    })

    it('should include context in error message', () => {
      expect(() => assertValidSha('invalid', 'tree')).toThrow(/tree SHA/i)
    })
  })

  describe('assertValidRefName', () => {
    it('should not throw for valid ref name', () => {
      expect(() => assertValidRefName('refs/heads/main')).not.toThrow()
    })

    it('should throw for invalid ref name', () => {
      expect(() => assertValidRefName('refs/../main')).toThrow()
    })
  })
})

// ============================================================================
// ObjectStore Interface Tests
// ============================================================================

describe('Git Capability ObjectStore Interface', () => {
  let store: MockGitCapabilityStore

  beforeEach(() => {
    store = new MockGitCapabilityStore()
  })

  describe('Object Storage Operations', () => {
    it('should store and retrieve a blob object', async () => {
      const content = encoder.encode('Hello, World!')
      const sha = await store.storeObject('blob', content)

      expect(sha).toHaveLength(40)
      expect(sha).toMatch(/^[0-9a-f]{40}$/)

      const obj = await store.getObject(sha)
      expect(obj).not.toBeNull()
      expect(obj!.type).toBe('blob')
      expect(obj!.data).toEqual(content)
    })

    it('should return null for non-existent object', async () => {
      const obj = await store.getObject(SHA1_COMMIT_1)
      expect(obj).toBeNull()
    })

    it('should check object existence correctly', async () => {
      const content = encoder.encode('test')
      const sha = await store.storeObject('blob', content)

      expect(await store.hasObject(sha)).toBe(true)
      expect(await store.hasObject(SHA1_COMMIT_1)).toBe(false)
    })

    it('should return consistent SHA for same content', async () => {
      const content = encoder.encode('consistent content')
      const sha1 = await store.storeObject('blob', content)
      const sha2 = await store.storeObject('blob', content)

      expect(sha1).toBe(sha2)
    })

    it('should store different types with different SHAs', async () => {
      const data = encoder.encode('same data')
      const blobSha = await store.storeObject('blob', data)
      const commitSha = await store.storeObject('commit', data)

      expect(blobSha).not.toBe(commitSha)
    })
  })

  describe('Reference Operations', () => {
    it('should set and get a reference', async () => {
      await store.setRef('refs/heads/main', SHA1_COMMIT_1)
      const sha = await store.getRef('refs/heads/main')

      expect(sha).toBe(SHA1_COMMIT_1)
    })

    it('should return null for non-existent ref', async () => {
      const sha = await store.getRef('refs/heads/nonexistent')
      expect(sha).toBeNull()
    })

    it('should update an existing reference', async () => {
      await store.setRef('refs/heads/main', SHA1_COMMIT_1)
      await store.setRef('refs/heads/main', SHA1_COMMIT_2)

      const sha = await store.getRef('refs/heads/main')
      expect(sha).toBe(SHA1_COMMIT_2)
    })

    it('should delete a reference', async () => {
      await store.setRef('refs/heads/feature', SHA1_COMMIT_1)
      const deleted = await store.deleteRef('refs/heads/feature')

      expect(deleted).toBe(true)
      expect(await store.getRef('refs/heads/feature')).toBeNull()
    })

    it('should return false when deleting non-existent ref', async () => {
      const deleted = await store.deleteRef('refs/heads/nonexistent')
      expect(deleted).toBe(false)
    })

    it('should list references with prefix', async () => {
      await store.setRef('refs/heads/main', SHA1_COMMIT_1)
      await store.setRef('refs/heads/feature', SHA1_COMMIT_2)
      await store.setRef('refs/tags/v1.0.0', SHA1_TREE_1)

      const branches = await store.listRefs('refs/heads/')
      expect(branches).toHaveLength(2)
      expect(branches.map(r => r.name)).toContain('refs/heads/main')
      expect(branches.map(r => r.name)).toContain('refs/heads/feature')

      const tags = await store.listRefs('refs/tags/')
      expect(tags).toHaveLength(1)
      expect(tags[0].name).toBe('refs/tags/v1.0.0')
    })

    it('should return empty array when no refs match prefix', async () => {
      await store.setRef('refs/heads/main', SHA1_COMMIT_1)

      const refs = await store.listRefs('refs/remotes/')
      expect(refs).toEqual([])
    })
  })

  describe('Typed Object Accessors', () => {
    it('should get a tree object', async () => {
      const entry: TreeEntry = {
        mode: '100644',
        name: 'file.txt',
        sha: SHA1_BLOB_1,
      }
      const treeData = serializeTreeRaw([entry])
      const sha = await store.storeObject('tree', treeData)

      const tree = await store.getTree(sha)
      expect(tree).not.toBeNull()
      expect(tree!.type).toBe('tree')
      expect(tree!.entries).toHaveLength(1)
      expect(tree!.entries[0].name).toBe('file.txt')
    })

    it('should return null when getting tree for non-tree object', async () => {
      const sha = await store.storeObject('blob', encoder.encode('not a tree'))
      const tree = await store.getTree(sha)
      expect(tree).toBeNull()
    })

    it('should get blob content', async () => {
      const content = encoder.encode('blob content')
      const sha = await store.storeObject('blob', content)

      const blobData = await store.getBlob(sha)
      expect(blobData).not.toBeNull()
      expect(blobData).toEqual(content)
    })

    it('should return null when getting blob for non-blob object', async () => {
      const entry: TreeEntry = {
        mode: '100644',
        name: 'file.txt',
        sha: SHA1_BLOB_1,
      }
      const treeData = serializeTreeRaw([entry])
      const sha = await store.storeObject('tree', treeData)

      const blobData = await store.getBlob(sha)
      expect(blobData).toBeNull()
    })

    it('should check existence via exists() method', async () => {
      const sha = await store.storeObject('blob', encoder.encode('test'))

      expect(await store.exists(sha)).toBe(true)
      expect(await store.exists(SHA1_COMMIT_1)).toBe(false)
    })
  })
})

// ============================================================================
// CommitProvider Interface Tests
// ============================================================================

describe('Git Capability CommitProvider Interface', () => {
  let store: MockGitCapabilityStore

  beforeEach(() => {
    store = new MockGitCapabilityStore()
  })

  it('should get a commit object', async () => {
    const commitData = encoder.encode(
      `tree ${SHA1_TREE_1}\n` +
      `author ${sampleAuthor.name} <${sampleAuthor.email}> ${sampleAuthor.timestamp} ${sampleAuthor.timezone}\n` +
      `committer ${sampleAuthor.name} <${sampleAuthor.email}> ${sampleAuthor.timestamp} ${sampleAuthor.timezone}\n` +
      `\n` +
      `Initial commit\n`
    )
    const sha = await store.storeObject('commit', commitData)

    const commit = await store.getCommit(sha)
    expect(commit).not.toBeNull()
    expect(commit!.type).toBe('commit')
    expect(commit!.tree).toBe(SHA1_TREE_1)
    expect(commit!.message).toBe('Initial commit\n')
    expect(commit!.author.name).toBe(sampleAuthor.name)
  })

  it('should return null for non-existent commit', async () => {
    const commit = await store.getCommit(SHA1_COMMIT_1)
    expect(commit).toBeNull()
  })

  it('should return null when getting commit for non-commit object', async () => {
    const sha = await store.storeObject('blob', encoder.encode('not a commit'))
    const commit = await store.getCommit(sha)
    expect(commit).toBeNull()
  })

  it('should parse commit with parent', async () => {
    const commitData = encoder.encode(
      `tree ${SHA1_TREE_1}\n` +
      `parent ${SHA1_COMMIT_1}\n` +
      `author ${sampleAuthor.name} <${sampleAuthor.email}> ${sampleAuthor.timestamp} ${sampleAuthor.timezone}\n` +
      `committer ${sampleAuthor.name} <${sampleAuthor.email}> ${sampleAuthor.timestamp} ${sampleAuthor.timezone}\n` +
      `\n` +
      `Second commit\n`
    )
    const sha = await store.storeObject('commit', commitData)

    const commit = await store.getCommit(sha)
    expect(commit).not.toBeNull()
    expect(commit!.parents).toHaveLength(1)
    expect(commit!.parents[0]).toBe(SHA1_COMMIT_1)
  })

  it('should parse merge commit with multiple parents', async () => {
    const commitData = encoder.encode(
      `tree ${SHA1_TREE_1}\n` +
      `parent ${SHA1_COMMIT_1}\n` +
      `parent ${SHA1_COMMIT_2}\n` +
      `author ${sampleAuthor.name} <${sampleAuthor.email}> ${sampleAuthor.timestamp} ${sampleAuthor.timezone}\n` +
      `committer ${sampleAuthor.name} <${sampleAuthor.email}> ${sampleAuthor.timestamp} ${sampleAuthor.timezone}\n` +
      `\n` +
      `Merge commit\n`
    )
    const sha = await store.storeObject('commit', commitData)

    const commit = await store.getCommit(sha)
    expect(commit).not.toBeNull()
    expect(commit!.parents).toHaveLength(2)
    expect(commit!.parents).toContain(SHA1_COMMIT_1)
    expect(commit!.parents).toContain(SHA1_COMMIT_2)
  })

  it('should cache parsed commits', async () => {
    const commitData = encoder.encode(
      `tree ${SHA1_TREE_1}\n` +
      `author ${sampleAuthor.name} <${sampleAuthor.email}> ${sampleAuthor.timestamp} ${sampleAuthor.timezone}\n` +
      `committer ${sampleAuthor.name} <${sampleAuthor.email}> ${sampleAuthor.timestamp} ${sampleAuthor.timezone}\n` +
      `\n` +
      `Test commit\n`
    )
    const sha = await store.storeObject('commit', commitData)

    const commit1 = await store.getCommit(sha)
    const commit2 = await store.getCommit(sha)

    // Both should return the same cached object
    expect(commit1).toBe(commit2)
  })
})

// ============================================================================
// Interface Compatibility Tests
// ============================================================================

describe('Git Capability Interface Compatibility', () => {
  let store: MockGitCapabilityStore

  beforeEach(() => {
    store = new MockGitCapabilityStore()
  })

  it('should satisfy BasicObjectStore interface', async () => {
    const basicStore: BasicObjectStore = store

    const sha = await basicStore.storeObject('blob', encoder.encode('test'))
    expect(await basicStore.getObject(sha)).not.toBeNull()
    expect(await basicStore.hasObject(sha)).toBe(true)
  })

  it('should satisfy RefObjectStore interface', async () => {
    const refStore: RefObjectStore = store

    const sha = await refStore.storeObject('blob', encoder.encode('test'))
    await refStore.setRef('refs/heads/main', sha)
    expect(await refStore.getRef('refs/heads/main')).toBe(sha)
    expect(await refStore.listRefs('refs/heads/')).toHaveLength(1)
    expect(await refStore.deleteRef('refs/heads/main')).toBe(true)
  })

  it('should satisfy TreeDiffObjectStore interface', async () => {
    const treeDiffStore: TreeDiffObjectStore = store

    // Create and store a tree
    const entry: TreeEntry = {
      mode: '100644',
      name: 'test.txt',
      sha: SHA1_BLOB_1,
    }
    const treeData = serializeTreeRaw([entry])
    const treeSha = await store.storeObject('tree', treeData)

    // Create and store a blob
    const blobContent = encoder.encode('file content')
    const blobSha = await store.storeObject('blob', blobContent)

    expect(await treeDiffStore.getTree(treeSha)).not.toBeNull()
    expect(await treeDiffStore.getBlob(blobSha)).not.toBeNull()
    expect(await treeDiffStore.exists(treeSha)).toBe(true)
  })

  it('should satisfy BasicCommitProvider interface', async () => {
    const commitProvider: BasicCommitProvider = store

    const commitData = encoder.encode(
      `tree ${SHA1_TREE_1}\n` +
      `author ${sampleAuthor.name} <${sampleAuthor.email}> ${sampleAuthor.timestamp} ${sampleAuthor.timezone}\n` +
      `committer ${sampleAuthor.name} <${sampleAuthor.email}> ${sampleAuthor.timestamp} ${sampleAuthor.timezone}\n` +
      `\n` +
      `Test commit\n`
    )
    const sha = await store.storeObject('commit', commitData)

    expect(await commitProvider.getCommit(sha)).not.toBeNull()
  })

  it('should satisfy full CommitProvider interface', async () => {
    const commitProvider: CommitProvider = store

    const commitData = encoder.encode(
      `tree ${SHA1_TREE_1}\n` +
      `author ${sampleAuthor.name} <${sampleAuthor.email}> ${sampleAuthor.timestamp} ${sampleAuthor.timezone}\n` +
      `committer ${sampleAuthor.name} <${sampleAuthor.email}> ${sampleAuthor.timestamp} ${sampleAuthor.timezone}\n` +
      `\n` +
      `Test commit\n`
    )
    const sha = await store.storeObject('commit', commitData)

    expect(await commitProvider.getCommit(sha)).not.toBeNull()
  })
})

// ============================================================================
// Integration Tests: Object Storage with Wire Protocol Data
// ============================================================================

describe('Git Capability Integration with Wire Protocol', () => {
  let store: MockGitCapabilityStore

  beforeEach(() => {
    store = new MockGitCapabilityStore()
  })

  it('should handle a simulated clone scenario', async () => {
    // Create a blob
    const blobContent = encoder.encode('file content')
    const blobSha = await store.storeObject('blob', blobContent)

    // Create a tree containing the blob
    const entry: TreeEntry = {
      mode: '100644',
      name: 'file.txt',
      sha: blobSha,
    }
    const treeData = serializeTreeRaw([entry])
    const treeSha = await store.storeObject('tree', treeData)

    // Create a commit pointing to the tree
    const commitData = encoder.encode(
      `tree ${treeSha}\n` +
      `author ${sampleAuthor.name} <${sampleAuthor.email}> ${sampleAuthor.timestamp} ${sampleAuthor.timezone}\n` +
      `committer ${sampleAuthor.name} <${sampleAuthor.email}> ${sampleAuthor.timestamp} ${sampleAuthor.timezone}\n` +
      `\n` +
      `Initial commit\n`
    )
    const commitSha = await store.storeObject('commit', commitData)

    // Set ref to point to the commit
    await store.setRef('refs/heads/main', commitSha)
    await store.setRef('HEAD', commitSha)

    // Verify the full object graph is accessible
    const mainRef = await store.getRef('refs/heads/main')
    expect(mainRef).toBe(commitSha)

    const commit = await store.getCommit(commitSha)
    expect(commit).not.toBeNull()
    expect(commit!.tree).toBe(treeSha)

    const tree = await store.getTree(treeSha)
    expect(tree).not.toBeNull()
    expect(tree!.entries).toHaveLength(1)
    expect(tree!.entries[0].sha).toBe(blobSha)

    const blob = await store.getBlob(blobSha)
    expect(blob).not.toBeNull()
    expect(decoder.decode(blob!)).toBe('file content')
  })

  it('should handle a simulated push scenario', async () => {
    // Simulate receiving objects from a push
    const blobContent = encoder.encode('new file')
    const blobSha = await store.storeObject('blob', blobContent)

    const entry: TreeEntry = {
      mode: '100644',
      name: 'new-file.txt',
      sha: blobSha,
    }
    const treeData = serializeTreeRaw([entry])
    const treeSha = await store.storeObject('tree', treeData)

    const commitData = encoder.encode(
      `tree ${treeSha}\n` +
      `author ${sampleAuthor.name} <${sampleAuthor.email}> ${sampleAuthor.timestamp} ${sampleAuthor.timezone}\n` +
      `committer ${sampleAuthor.name} <${sampleAuthor.email}> ${sampleAuthor.timestamp} ${sampleAuthor.timezone}\n` +
      `\n` +
      `Add new file\n`
    )
    const commitSha = await store.storeObject('commit', commitData)

    // Simulate ref update from push
    await store.setRef('refs/heads/feature', commitSha)

    // Verify objects were stored
    expect(store.getObjectCount()).toBe(3)

    // Verify ref was created
    const refs = await store.listRefs('refs/heads/')
    expect(refs.some(r => r.name === 'refs/heads/feature')).toBe(true)
  })

  it('should handle multiple branches', async () => {
    // Create shared blob
    const sharedBlob = await store.storeObject('blob', encoder.encode('shared'))

    // Create main branch commit
    const mainTree = serializeTreeRaw([{ mode: '100644', name: 'shared.txt', sha: sharedBlob }])
    const mainTreeSha = await store.storeObject('tree', mainTree)
    const mainCommitData = encoder.encode(
      `tree ${mainTreeSha}\n` +
      `author ${sampleAuthor.name} <${sampleAuthor.email}> ${sampleAuthor.timestamp} ${sampleAuthor.timezone}\n` +
      `committer ${sampleAuthor.name} <${sampleAuthor.email}> ${sampleAuthor.timestamp} ${sampleAuthor.timezone}\n` +
      `\n` +
      `Main branch commit\n`
    )
    const mainCommitSha = await store.storeObject('commit', mainCommitData)
    await store.setRef('refs/heads/main', mainCommitSha)

    // Create feature branch commit (child of main)
    const featureBlob = await store.storeObject('blob', encoder.encode('feature'))
    const featureTree = serializeTreeRaw([
      { mode: '100644', name: 'shared.txt', sha: sharedBlob },
      { mode: '100644', name: 'feature.txt', sha: featureBlob },
    ])
    const featureTreeSha = await store.storeObject('tree', featureTree)
    const featureCommitData = encoder.encode(
      `tree ${featureTreeSha}\n` +
      `parent ${mainCommitSha}\n` +
      `author ${sampleAuthor.name} <${sampleAuthor.email}> ${sampleAuthor.timestamp} ${sampleAuthor.timezone}\n` +
      `committer ${sampleAuthor.name} <${sampleAuthor.email}> ${sampleAuthor.timestamp} ${sampleAuthor.timezone}\n` +
      `\n` +
      `Add feature file\n`
    )
    const featureCommitSha = await store.storeObject('commit', featureCommitData)
    await store.setRef('refs/heads/feature', featureCommitSha)

    // Verify both branches
    const branches = await store.listRefs('refs/heads/')
    expect(branches).toHaveLength(2)

    // Verify parent relationship
    const featureCommit = await store.getCommit(featureCommitSha)
    expect(featureCommit!.parents).toContain(mainCommitSha)

    // Verify trees are different
    const mainTreeObj = await store.getTree(mainTreeSha)
    const featureTreeObj = await store.getTree(featureTreeSha)
    expect(mainTreeObj!.entries.length).toBeLessThan(featureTreeObj!.entries.length)
  })
})

// ============================================================================
// Edge Cases and Error Handling
// ============================================================================

describe('Git Capability Edge Cases', () => {
  let store: MockGitCapabilityStore

  beforeEach(() => {
    store = new MockGitCapabilityStore()
  })

  it('should handle empty blob', async () => {
    const sha = await store.storeObject('blob', new Uint8Array(0))
    const obj = await store.getObject(sha)
    expect(obj).not.toBeNull()
    expect(obj!.data).toHaveLength(0)
  })

  it('should handle large blob', async () => {
    const largeData = new Uint8Array(1024 * 1024) // 1MB
    for (let i = 0; i < largeData.length; i++) {
      largeData[i] = i % 256
    }
    const sha = await store.storeObject('blob', largeData)
    const obj = await store.getObject(sha)
    expect(obj).not.toBeNull()
    expect(obj!.data.length).toBe(largeData.length)
  })

  it('should handle blob with null bytes', async () => {
    const binaryData = new Uint8Array([0x00, 0x01, 0x02, 0x00, 0xff])
    const sha = await store.storeObject('blob', binaryData)
    const blob = await store.getBlob(sha)
    expect(blob).toEqual(binaryData)
  })

  it('should handle tree with many entries', async () => {
    const entries: TreeEntry[] = []
    for (let i = 0; i < 100; i++) {
      entries.push({
        mode: '100644',
        name: `file${i.toString().padStart(3, '0')}.txt`,
        sha: SHA1_BLOB_1,
      })
    }
    const treeData = serializeTreeRaw(entries)
    const sha = await store.storeObject('tree', treeData)

    const tree = await store.getTree(sha)
    expect(tree).not.toBeNull()
    expect(tree!.entries).toHaveLength(100)
  })

  it('should handle tree with various file modes', async () => {
    const entries: TreeEntry[] = [
      { mode: '100644', name: 'regular.txt', sha: SHA1_BLOB_1 },
      { mode: '100755', name: 'executable.sh', sha: SHA1_BLOB_1 },
      { mode: '120000', name: 'symlink', sha: SHA1_BLOB_1 },
      { mode: '040000', name: 'subdir', sha: SHA1_TREE_1 },
    ]
    const treeData = serializeTreeRaw(entries)
    const sha = await store.storeObject('tree', treeData)

    const tree = await store.getTree(sha)
    expect(tree).not.toBeNull()
    expect(tree!.entries.map(e => e.mode)).toEqual(['100644', '100755', '120000', '040000'])
  })

  it('should handle commit with long message', async () => {
    const longMessage = 'A'.repeat(10000)
    const commitData = encoder.encode(
      `tree ${SHA1_TREE_1}\n` +
      `author ${sampleAuthor.name} <${sampleAuthor.email}> ${sampleAuthor.timestamp} ${sampleAuthor.timezone}\n` +
      `committer ${sampleAuthor.name} <${sampleAuthor.email}> ${sampleAuthor.timestamp} ${sampleAuthor.timezone}\n` +
      `\n` +
      `${longMessage}\n`
    )
    const sha = await store.storeObject('commit', commitData)

    const commit = await store.getCommit(sha)
    expect(commit).not.toBeNull()
    expect(commit!.message.length).toBeGreaterThan(10000)
  })

  it('should handle ref with special characters in allowed set', async () => {
    // These characters should be allowed
    await store.setRef('refs/heads/feature-with-dash', SHA1_COMMIT_1)
    await store.setRef('refs/heads/feature_with_underscore', SHA1_COMMIT_1)
    await store.setRef('refs/heads/feature.with.dots', SHA1_COMMIT_1)

    expect(await store.getRef('refs/heads/feature-with-dash')).toBe(SHA1_COMMIT_1)
    expect(await store.getRef('refs/heads/feature_with_underscore')).toBe(SHA1_COMMIT_1)
    expect(await store.getRef('refs/heads/feature.with.dots')).toBe(SHA1_COMMIT_1)
  })
})
