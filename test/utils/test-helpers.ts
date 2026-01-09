/**
 * @fileoverview Test Utilities and Helpers
 *
 * Shared utilities for testing git operations including:
 * - Mock object store implementations
 * - Sample data generators
 * - Assertion helpers
 * - Common test fixtures
 *
 * @module test/utils/test-helpers
 */

import type {
  ObjectStore,
  BasicObjectStore,
  RefObjectStore,
  CommitProvider,
} from '../../src/types/storage'
import type {
  ObjectType,
  CommitObject,
  TreeObject,
  TreeEntry,
  Author,
} from '../../src/types/objects'
import { parseCommit, parseTree, serializeTree } from '../../src/types/objects'
import { hashObject } from '../../src/utils/hash'

// ============================================================================
// Constants
// ============================================================================

const encoder = new TextEncoder()
const decoder = new TextDecoder()

/** Sample SHA-1 hashes for testing (40-char hex strings) */
export const TEST_SHA = {
  COMMIT_1: 'a'.repeat(40),
  COMMIT_2: 'b'.repeat(40),
  COMMIT_3: 'c'.repeat(40),
  TREE_1: 'd'.repeat(40),
  TREE_2: 'e'.repeat(40),
  BLOB_1: 'f'.repeat(40),
  BLOB_2: '1'.repeat(40),
  TAG_1: '2'.repeat(40),
  ZERO: '0'.repeat(40),
} as const

/** Default test author */
export const TEST_AUTHOR: Author = {
  name: 'Test User',
  email: 'test@example.com',
  timestamp: 1704067200, // 2024-01-01 00:00:00 UTC
  timezone: '+0000',
}

/** Alternative test author */
export const TEST_AUTHOR_2: Author = {
  name: 'Another User',
  email: 'another@example.com',
  timestamp: 1704153600, // 2024-01-02 00:00:00 UTC
  timezone: '-0500',
}

// ============================================================================
// Mock Object Store
// ============================================================================

/**
 * Options for configuring MockObjectStore behavior
 */
export interface MockObjectStoreOptions {
  /** Enable operation logging */
  enableLogging?: boolean
  /** Simulate latency for async operations */
  simulateLatencyMs?: number
  /** Simulate random failures */
  failureRate?: number
}

/**
 * Mock implementation of ObjectStore for testing.
 *
 * Features:
 * - In-memory storage for objects and refs
 * - Automatic SHA computation
 * - Operation logging (optional)
 * - Configurable latency and failure simulation
 *
 * @example
 * ```typescript
 * const store = new MockObjectStore()
 * const sha = await store.storeObject('blob', encoder.encode('test'))
 * const obj = await store.getObject(sha)
 * ```
 */
export class MockObjectStore implements ObjectStore, CommitProvider {
  private objects: Map<string, { type: ObjectType; data: Uint8Array }> = new Map()
  private refs: Map<string, string> = new Map()
  private parsedCommits: Map<string, CommitObject> = new Map()
  private parsedTrees: Map<string, TreeObject> = new Map()
  private operationLog: string[] = []
  private options: MockObjectStoreOptions

  constructor(options: MockObjectStoreOptions = {}) {
    this.options = options
  }

  // ─────────────────────────────────────────────────────────────────────────
  // Internal Helpers
  // ─────────────────────────────────────────────────────────────────────────

  private log(operation: string): void {
    if (this.options.enableLogging) {
      this.operationLog.push(`${new Date().toISOString()} ${operation}`)
    }
  }

  private async maybeDelay(): Promise<void> {
    if (this.options.simulateLatencyMs && this.options.simulateLatencyMs > 0) {
      await new Promise(resolve => setTimeout(resolve, this.options.simulateLatencyMs))
    }
  }

  private maybeFail(): void {
    if (this.options.failureRate && Math.random() < this.options.failureRate) {
      throw new Error('Simulated failure')
    }
  }

  // ─────────────────────────────────────────────────────────────────────────
  // ObjectStore Implementation
  // ─────────────────────────────────────────────────────────────────────────

  async getObject(sha: string): Promise<{ type: string; data: Uint8Array } | null> {
    this.log(`getObject(${sha})`)
    await this.maybeDelay()
    this.maybeFail()
    return this.objects.get(sha) || null
  }

  async storeObject(type: string, data: Uint8Array): Promise<string> {
    const sha = await hashObject(type, data)
    this.log(`storeObject(${type}, ${data.length} bytes) -> ${sha}`)
    await this.maybeDelay()
    this.maybeFail()
    this.objects.set(sha, { type: type as ObjectType, data })
    return sha
  }

  async hasObject(sha: string): Promise<boolean> {
    this.log(`hasObject(${sha})`)
    await this.maybeDelay()
    return this.objects.has(sha)
  }

  async getRef(refName: string): Promise<string | null> {
    this.log(`getRef(${refName})`)
    await this.maybeDelay()
    return this.refs.get(refName) || null
  }

  async setRef(refName: string, sha: string): Promise<void> {
    this.log(`setRef(${refName}, ${sha})`)
    await this.maybeDelay()
    this.maybeFail()
    this.refs.set(refName, sha)
  }

  async deleteRef(refName: string): Promise<boolean> {
    this.log(`deleteRef(${refName})`)
    await this.maybeDelay()
    return this.refs.delete(refName)
  }

  async listRefs(prefix: string): Promise<Array<{ name: string; sha: string }>> {
    this.log(`listRefs(${prefix})`)
    await this.maybeDelay()
    const result: Array<{ name: string; sha: string }> = []
    for (const [name, sha] of this.refs) {
      if (name.startsWith(prefix)) {
        result.push({ name, sha })
      }
    }
    return result
  }

  async getTree(sha: string): Promise<TreeObject | null> {
    this.log(`getTree(${sha})`)
    await this.maybeDelay()

    const cached = this.parsedTrees.get(sha)
    if (cached) return cached

    const obj = this.objects.get(sha)
    if (!obj || obj.type !== 'tree') return null

    const tree = parseTree(obj.data)
    this.parsedTrees.set(sha, tree)
    return tree
  }

  async getBlob(sha: string): Promise<Uint8Array | null> {
    this.log(`getBlob(${sha})`)
    await this.maybeDelay()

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
    this.log(`getCommit(${sha})`)
    await this.maybeDelay()

    const cached = this.parsedCommits.get(sha)
    if (cached) return cached

    const obj = this.objects.get(sha)
    if (!obj || obj.type !== 'commit') return null

    const commit = parseCommit(obj.data)
    this.parsedCommits.set(sha, commit)
    return commit
  }

  // ─────────────────────────────────────────────────────────────────────────
  // Test Utilities
  // ─────────────────────────────────────────────────────────────────────────

  /**
   * Directly inject an object (bypasses SHA computation)
   */
  injectObject(sha: string, type: ObjectType, data: Uint8Array): void {
    this.objects.set(sha, { type, data })
  }

  /**
   * Clear all stored data
   */
  clear(): void {
    this.objects.clear()
    this.refs.clear()
    this.parsedCommits.clear()
    this.parsedTrees.clear()
    this.operationLog = []
  }

  /**
   * Get stored object count
   */
  getObjectCount(): number {
    return this.objects.size
  }

  /**
   * Get stored ref count
   */
  getRefCount(): number {
    return this.refs.size
  }

  /**
   * Get all stored object SHAs
   */
  getAllObjectShas(): string[] {
    return Array.from(this.objects.keys())
  }

  /**
   * Get all stored ref names
   */
  getAllRefNames(): string[] {
    return Array.from(this.refs.keys())
  }

  /**
   * Get operation log (when logging is enabled)
   */
  getOperationLog(): string[] {
    return [...this.operationLog]
  }
}

// ============================================================================
// Data Generators
// ============================================================================

/**
 * Create a commit object data buffer
 */
export function createCommitData(options: {
  tree: string
  parents?: string[]
  author?: Author
  committer?: Author
  message: string
}): Uint8Array {
  const author = options.author || TEST_AUTHOR
  const committer = options.committer || author
  const lines: string[] = [
    `tree ${options.tree}`,
  ]

  if (options.parents) {
    for (const parent of options.parents) {
      lines.push(`parent ${parent}`)
    }
  }

  lines.push(
    `author ${author.name} <${author.email}> ${author.timestamp} ${author.timezone}`,
    `committer ${committer.name} <${committer.email}> ${committer.timestamp} ${committer.timezone}`,
    '',
    options.message,
  )

  return encoder.encode(lines.join('\n'))
}

/**
 * Create a tree object data buffer
 */
export function createTreeData(entries: TreeEntry[]): Uint8Array {
  return serializeTree({ type: 'tree', entries })
}

/**
 * Create a blob from string content
 */
export function createBlobData(content: string): Uint8Array {
  return encoder.encode(content)
}

/**
 * Generate random binary data
 */
export function randomBinaryData(size: number): Uint8Array {
  const data = new Uint8Array(size)
  for (let i = 0; i < size; i++) {
    data[i] = Math.floor(Math.random() * 256)
  }
  return data
}

/**
 * Generate sequential binary data (predictable pattern)
 */
export function sequentialBinaryData(size: number): Uint8Array {
  const data = new Uint8Array(size)
  for (let i = 0; i < size; i++) {
    data[i] = i % 256
  }
  return data
}

// ============================================================================
// Test Fixtures
// ============================================================================

/**
 * Create a minimal repository fixture in the store
 *
 * Creates:
 * - A blob with "Hello, World!"
 * - A tree containing the blob
 * - An initial commit
 * - refs/heads/main pointing to the commit
 *
 * @returns The created SHAs
 */
export async function createMinimalRepoFixture(store: MockObjectStore): Promise<{
  blobSha: string
  treeSha: string
  commitSha: string
}> {
  // Create blob
  const blobContent = encoder.encode('Hello, World!')
  const blobSha = await store.storeObject('blob', blobContent)

  // Create tree
  const treeData = createTreeData([
    { mode: '100644', name: 'README.txt', sha: blobSha },
  ])
  const treeSha = await store.storeObject('tree', treeData)

  // Create commit
  const commitData = createCommitData({
    tree: treeSha,
    message: 'Initial commit\n',
  })
  const commitSha = await store.storeObject('commit', commitData)

  // Set refs
  await store.setRef('refs/heads/main', commitSha)
  await store.setRef('HEAD', commitSha)

  return { blobSha, treeSha, commitSha }
}

/**
 * Create a repository fixture with linear history
 *
 * Creates multiple commits with parent relationships.
 *
 * @param depth - Number of commits to create
 * @returns Array of commit SHAs (oldest first)
 */
export async function createLinearHistoryFixture(
  store: MockObjectStore,
  depth: number
): Promise<string[]> {
  const commitShas: string[] = []
  let parentSha: string | undefined

  for (let i = 0; i < depth; i++) {
    // Create unique blob for each commit
    const blobContent = encoder.encode(`Content version ${i}`)
    const blobSha = await store.storeObject('blob', blobContent)

    // Create tree
    const treeData = createTreeData([
      { mode: '100644', name: 'file.txt', sha: blobSha },
    ])
    const treeSha = await store.storeObject('tree', treeData)

    // Create commit
    const commitData = createCommitData({
      tree: treeSha,
      parents: parentSha ? [parentSha] : undefined,
      message: `Commit ${i + 1}\n`,
      author: {
        ...TEST_AUTHOR,
        timestamp: TEST_AUTHOR.timestamp + i * 3600, // 1 hour apart
      },
    })
    const commitSha = await store.storeObject('commit', commitData)
    commitShas.push(commitSha)
    parentSha = commitSha
  }

  // Set main to point to latest commit
  if (commitShas.length > 0) {
    await store.setRef('refs/heads/main', commitShas[commitShas.length - 1])
  }

  return commitShas
}

/**
 * Create a repository fixture with branching history
 *
 * Creates a main branch and a feature branch that diverges.
 *
 * @returns Branch tips and merge base
 */
export async function createBranchingHistoryFixture(store: MockObjectStore): Promise<{
  mainTip: string
  featureTip: string
  mergeBase: string
}> {
  // Create initial commit (merge base)
  const sharedBlob = await store.storeObject('blob', encoder.encode('Shared content'))
  const sharedTree = createTreeData([
    { mode: '100644', name: 'shared.txt', sha: sharedBlob },
  ])
  const sharedTreeSha = await store.storeObject('tree', sharedTree)
  const mergeBaseData = createCommitData({
    tree: sharedTreeSha,
    message: 'Initial commit\n',
  })
  const mergeBase = await store.storeObject('commit', mergeBaseData)

  // Create main branch commit
  const mainBlob = await store.storeObject('blob', encoder.encode('Main content'))
  const mainTree = createTreeData([
    { mode: '100644', name: 'shared.txt', sha: sharedBlob },
    { mode: '100644', name: 'main.txt', sha: mainBlob },
  ])
  const mainTreeSha = await store.storeObject('tree', mainTree)
  const mainData = createCommitData({
    tree: mainTreeSha,
    parents: [mergeBase],
    message: 'Update main\n',
    author: { ...TEST_AUTHOR, timestamp: TEST_AUTHOR.timestamp + 3600 },
  })
  const mainTip = await store.storeObject('commit', mainData)

  // Create feature branch commit
  const featureBlob = await store.storeObject('blob', encoder.encode('Feature content'))
  const featureTree = createTreeData([
    { mode: '100644', name: 'shared.txt', sha: sharedBlob },
    { mode: '100644', name: 'feature.txt', sha: featureBlob },
  ])
  const featureTreeSha = await store.storeObject('tree', featureTree)
  const featureData = createCommitData({
    tree: featureTreeSha,
    parents: [mergeBase],
    message: 'Add feature\n',
    author: TEST_AUTHOR_2,
  })
  const featureTip = await store.storeObject('commit', featureData)

  // Set refs
  await store.setRef('refs/heads/main', mainTip)
  await store.setRef('refs/heads/feature', featureTip)
  await store.setRef('HEAD', mainTip)

  return { mainTip, featureTip, mergeBase }
}

// ============================================================================
// Assertion Helpers
// ============================================================================

/**
 * Assert that a SHA-1 hash is valid
 */
export function assertValidSha(sha: string, context?: string): void {
  const isValid = /^[0-9a-f]{40}$/.test(sha)
  if (!isValid) {
    throw new Error(`${context ? context + ': ' : ''}Invalid SHA-1 hash: ${sha}`)
  }
}

/**
 * Assert that two Uint8Arrays are equal
 */
export function assertBytesEqual(actual: Uint8Array, expected: Uint8Array): void {
  if (actual.length !== expected.length) {
    throw new Error(`Byte array length mismatch: ${actual.length} !== ${expected.length}`)
  }
  for (let i = 0; i < actual.length; i++) {
    if (actual[i] !== expected[i]) {
      throw new Error(`Byte mismatch at index ${i}: ${actual[i]} !== ${expected[i]}`)
    }
  }
}

/**
 * Decode bytes to string
 */
export function decodeBytes(data: Uint8Array): string {
  return decoder.decode(data)
}

/**
 * Encode string to bytes
 */
export function encodeString(str: string): Uint8Array {
  return encoder.encode(str)
}
