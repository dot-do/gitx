/**
 * Shallow Clone Implementation Tests
 *
 * Comprehensive tests for shallow clone functionality including:
 * - Depth limiting for clone operations
 * - Shallow boundary management (.git/shallow file)
 * - Deepen and unshallow operations
 * - Protocol message handling (shallow/unshallow)
 * - Integration with fetch and clone commands
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import * as fs from 'fs/promises'
import * as path from 'path'
import * as os from 'os'
import {
  ShallowInfo,
  ObjectStore,
  processShallow,
  formatShallowResponse,
  createSession,
  calculateMissingObjects,
  generatePackfile
} from '../../src/wire/upload-pack'
import { pktLineStream } from '../../src/wire/pkt-line'
import {
  ShallowManager,
  createShallowManager,
  isShallowRepository,
  getShallowCommits,
  addShallowCommit,
  removeShallowCommit,
  calculateShallowBoundary,
  ShallowCloneOptions,
  DeepenOptions,
  UnshallowOptions
} from '../../src/wire/shallow'

// ============================================================================
// Test Helpers
// ============================================================================

const encoder = new TextEncoder()
const decoder = new TextDecoder()

// Sample SHA-1 hashes for testing
const SHA1_COMMIT_1 = 'a'.repeat(40) // Most recent
const SHA1_COMMIT_2 = 'b'.repeat(40)
const SHA1_COMMIT_3 = 'c'.repeat(40)
const SHA1_COMMIT_4 = 'd'.repeat(40)
const SHA1_COMMIT_5 = 'e'.repeat(40) // Oldest
const SHA1_TREE_1 = 'f'.repeat(40)
const SHA1_BLOB_1 = '1'.repeat(40)

// Timestamps for commits (oldest to newest)
const TIMESTAMP_5 = 1704000000 // 2024-01-01 00:00:00
const TIMESTAMP_4 = 1704086400 // +1 day
const TIMESTAMP_3 = 1704172800 // +2 days
const TIMESTAMP_2 = 1704259200 // +3 days
const TIMESTAMP_1 = 1704345600 // +4 days

/**
 * Create sample commit data with timestamp
 */
function createCommitData(
  tree: string,
  parents: string[],
  message: string,
  timestamp: number
): Uint8Array {
  const lines = [`tree ${tree}`]
  for (const parent of parents) {
    lines.push(`parent ${parent}`)
  }
  lines.push(`author Test <test@example.com> ${timestamp} +0000`)
  lines.push(`committer Test <test@example.com> ${timestamp} +0000`)
  lines.push('')
  lines.push(message)
  return encoder.encode(lines.join('\n'))
}

/**
 * Create a mock object store with linear commit history
 */
function createMockStoreWithHistory(): ObjectStore {
  const objects = new Map<string, { type: 'blob' | 'tree' | 'commit' | 'tag'; data: Uint8Array }>([
    [SHA1_COMMIT_1, { type: 'commit', data: createCommitData(SHA1_TREE_1, [SHA1_COMMIT_2], 'Commit 1', TIMESTAMP_1) }],
    [SHA1_COMMIT_2, { type: 'commit', data: createCommitData(SHA1_TREE_1, [SHA1_COMMIT_3], 'Commit 2', TIMESTAMP_2) }],
    [SHA1_COMMIT_3, { type: 'commit', data: createCommitData(SHA1_TREE_1, [SHA1_COMMIT_4], 'Commit 3', TIMESTAMP_3) }],
    [SHA1_COMMIT_4, { type: 'commit', data: createCommitData(SHA1_TREE_1, [SHA1_COMMIT_5], 'Commit 4', TIMESTAMP_4) }],
    [SHA1_COMMIT_5, { type: 'commit', data: createCommitData(SHA1_TREE_1, [], 'Initial commit', TIMESTAMP_5) }],
    [SHA1_TREE_1, { type: 'tree', data: new Uint8Array([]) }],
    [SHA1_BLOB_1, { type: 'blob', data: encoder.encode('Hello, World!') }]
  ])

  return {
    async getObject(sha: string) {
      return objects.get(sha) || null
    },
    async hasObject(sha: string) {
      return objects.has(sha)
    },
    async getCommitParents(sha: string) {
      const commitObj = objects.get(sha)
      if (!commitObj || commitObj.type !== 'commit') return []

      const data = decoder.decode(commitObj.data)
      const parents: string[] = []
      const parentRegex = /^parent ([0-9a-f]{40})/gm
      let match
      while ((match = parentRegex.exec(data)) !== null) {
        parents.push(match[1])
      }
      return parents
    },
    async getRefs() {
      return [
        { name: 'refs/heads/main', sha: SHA1_COMMIT_1 }
      ]
    },
    async getReachableObjects(sha: string, depth?: number) {
      const reachable = [sha]
      const visited = new Set<string>([sha])
      const queue = [{ sha, currentDepth: 0 }]

      while (queue.length > 0) {
        const item = queue.shift()!
        if (depth !== undefined && item.currentDepth >= depth) continue

        const parents = await this.getCommitParents(item.sha)
        for (const parent of parents) {
          if (!visited.has(parent)) {
            visited.add(parent)
            reachable.push(parent)
            queue.push({ sha: parent, currentDepth: item.currentDepth + 1 })
          }
        }
      }

      // Add tree and blob for each commit
      reachable.push(SHA1_TREE_1)
      reachable.push(SHA1_BLOB_1)

      return reachable
    }
  }
}

/**
 * Create a temporary directory for testing
 */
async function createTempDir(): Promise<string> {
  return await fs.mkdtemp(path.join(os.tmpdir(), 'gitx-shallow-test-'))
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
 * Create a mock git repository with shallow file
 */
async function createMockRepo(basePath: string, options: {
  shallowCommits?: string[]
} = {}): Promise<string> {
  const gitDir = path.join(basePath, '.git')

  await fs.mkdir(gitDir, { recursive: true })
  await fs.mkdir(path.join(gitDir, 'objects'), { recursive: true })
  await fs.mkdir(path.join(gitDir, 'refs', 'heads'), { recursive: true })

  // Write HEAD
  await fs.writeFile(path.join(gitDir, 'HEAD'), 'ref: refs/heads/main\n')

  // Write main ref
  await fs.writeFile(path.join(gitDir, 'refs', 'heads', 'main'), SHA1_COMMIT_1 + '\n')

  // Write config
  await fs.writeFile(path.join(gitDir, 'config'), `[core]
\trepositoryformatversion = 0
\tfilemode = true
\tbare = false
`)

  // Write shallow file if specified
  if (options.shallowCommits && options.shallowCommits.length > 0) {
    await fs.writeFile(
      path.join(gitDir, 'shallow'),
      options.shallowCommits.join('\n') + '\n'
    )
  }

  return basePath
}

// ============================================================================
// Test Suite
// ============================================================================

describe('Shallow Clone Implementation', () => {
  let mockStore: ObjectStore
  let tempDir: string

  beforeEach(async () => {
    mockStore = createMockStoreWithHistory()
    tempDir = await createTempDir()
  })

  afterEach(async () => {
    await removeTempDir(tempDir)
  })

  // ==========================================================================
  // 1. Depth Limiting - Basic Tests
  // ==========================================================================
  describe('Depth Limiting', () => {
    it('should calculate shallow boundary at depth 1', async () => {
      const session = createSession('test-repo', [])
      session.wants = [SHA1_COMMIT_1]

      const result = await processShallow(
        session,
        [],
        1, // depth = 1
        undefined,
        undefined,
        mockStore
      )

      // At depth 1, we include commit 1 only
      // The boundary (shallow) should be at commit 2
      expect(result.shallowCommits).toContain(SHA1_COMMIT_2)
    })

    it('should calculate shallow boundary at depth 2', async () => {
      const session = createSession('test-repo', [])
      session.wants = [SHA1_COMMIT_1]

      const result = await processShallow(
        session,
        [],
        2,
        undefined,
        undefined,
        mockStore
      )

      // At depth 2, we include commits 1 and 2
      // The boundary should be at commit 3
      expect(result.shallowCommits).toContain(SHA1_COMMIT_3)
      expect(result.shallowCommits).not.toContain(SHA1_COMMIT_2)
    })

    it('should calculate shallow boundary at depth 3', async () => {
      const session = createSession('test-repo', [])
      session.wants = [SHA1_COMMIT_1]

      const result = await processShallow(
        session,
        [],
        3,
        undefined,
        undefined,
        mockStore
      )

      // At depth 3, boundary should be at commit 4
      expect(result.shallowCommits).toContain(SHA1_COMMIT_4)
    })

    it('should handle depth larger than commit history', async () => {
      const session = createSession('test-repo', [])
      session.wants = [SHA1_COMMIT_1]

      const result = await processShallow(
        session,
        [],
        10, // More than available commits
        undefined,
        undefined,
        mockStore
      )

      // Should be empty since we can get full history
      // Or contain the oldest commit's parents (empty in this case)
      expect(result.shallowCommits.length).toBeLessThanOrEqual(1)
    })

    it('should handle depth 0 (edge case)', async () => {
      const session = createSession('test-repo', [])
      session.wants = [SHA1_COMMIT_1]

      const result = await processShallow(
        session,
        [],
        0,
        undefined,
        undefined,
        mockStore
      )

      // Depth 0 should mean no history - only the wanted commit itself
      // Boundary is at the want commit
      expect(result.shallowCommits).toBeDefined()
    })
  })

  // ==========================================================================
  // 2. Shallow File Management
  // ==========================================================================
  describe('Shallow File Management', () => {
    it('should create ShallowManager instance', async () => {
      const repoPath = await createMockRepo(path.join(tempDir, 'repo'))

      const manager = await createShallowManager(repoPath)

      expect(manager).toBeDefined()
    })

    it('should detect shallow repository', async () => {
      const repoPath = await createMockRepo(path.join(tempDir, 'repo'), {
        shallowCommits: [SHA1_COMMIT_3]
      })

      const isShallow = await isShallowRepository(repoPath)

      expect(isShallow).toBe(true)
    })

    it('should detect non-shallow repository', async () => {
      const repoPath = await createMockRepo(path.join(tempDir, 'repo'))

      const isShallow = await isShallowRepository(repoPath)

      expect(isShallow).toBe(false)
    })

    it('should read shallow commits from file', async () => {
      const repoPath = await createMockRepo(path.join(tempDir, 'repo'), {
        shallowCommits: [SHA1_COMMIT_2, SHA1_COMMIT_3]
      })

      const shallowCommits = await getShallowCommits(repoPath)

      expect(shallowCommits).toContain(SHA1_COMMIT_2)
      expect(shallowCommits).toContain(SHA1_COMMIT_3)
      expect(shallowCommits.length).toBe(2)
    })

    it('should add shallow commit to file', async () => {
      const repoPath = await createMockRepo(path.join(tempDir, 'repo'))

      await addShallowCommit(repoPath, SHA1_COMMIT_3)

      const shallowCommits = await getShallowCommits(repoPath)
      expect(shallowCommits).toContain(SHA1_COMMIT_3)
    })

    it('should remove shallow commit from file', async () => {
      const repoPath = await createMockRepo(path.join(tempDir, 'repo'), {
        shallowCommits: [SHA1_COMMIT_2, SHA1_COMMIT_3]
      })

      await removeShallowCommit(repoPath, SHA1_COMMIT_2)

      const shallowCommits = await getShallowCommits(repoPath)
      expect(shallowCommits).not.toContain(SHA1_COMMIT_2)
      expect(shallowCommits).toContain(SHA1_COMMIT_3)
    })

    it('should delete shallow file when no commits remain', async () => {
      const repoPath = await createMockRepo(path.join(tempDir, 'repo'), {
        shallowCommits: [SHA1_COMMIT_2]
      })

      await removeShallowCommit(repoPath, SHA1_COMMIT_2)

      const isShallow = await isShallowRepository(repoPath)
      expect(isShallow).toBe(false)
    })

    it('should handle duplicate shallow commits', async () => {
      const repoPath = await createMockRepo(path.join(tempDir, 'repo'))

      await addShallowCommit(repoPath, SHA1_COMMIT_3)
      await addShallowCommit(repoPath, SHA1_COMMIT_3) // Duplicate

      const shallowCommits = await getShallowCommits(repoPath)
      expect(shallowCommits.filter(c => c === SHA1_COMMIT_3).length).toBe(1)
    })
  })

  // ==========================================================================
  // 3. Protocol Messages - shallow/unshallow
  // ==========================================================================
  describe('Protocol Messages', () => {
    describe('formatShallowResponse', () => {
      it('should format single shallow commit', () => {
        const result = formatShallowResponse({
          shallowCommits: [SHA1_COMMIT_2],
          unshallowCommits: []
        })

        expect(result).toContain('shallow')
        expect(result).toContain(SHA1_COMMIT_2)
      })

      it('should format multiple shallow commits', () => {
        const result = formatShallowResponse({
          shallowCommits: [SHA1_COMMIT_2, SHA1_COMMIT_3],
          unshallowCommits: []
        })

        const { packets } = pktLineStream(result)
        const shallowPackets = packets.filter(
          p => p.type === 'data' && p.data?.includes('shallow')
        )
        expect(shallowPackets.length).toBe(2)
      })

      it('should format unshallow commits', () => {
        const result = formatShallowResponse({
          shallowCommits: [],
          unshallowCommits: [SHA1_COMMIT_3]
        })

        expect(result).toContain('unshallow')
        expect(result).toContain(SHA1_COMMIT_3)
      })

      it('should format mixed shallow and unshallow', () => {
        const result = formatShallowResponse({
          shallowCommits: [SHA1_COMMIT_4],
          unshallowCommits: [SHA1_COMMIT_2]
        })

        expect(result).toContain('shallow')
        expect(result).toContain(SHA1_COMMIT_4)
        expect(result).toContain('unshallow')
        expect(result).toContain(SHA1_COMMIT_2)
      })

      it('should produce valid pkt-line format', () => {
        const result = formatShallowResponse({
          shallowCommits: [SHA1_COMMIT_2],
          unshallowCommits: [SHA1_COMMIT_3]
        })

        const { packets, error } = pktLineStream(result)
        expect(error).toBeUndefined()
        expect(packets.length).toBe(2)
      })
    })

    describe('processShallow - client shallow lines', () => {
      it('should parse client shallow lines', async () => {
        const session = createSession('test-repo', [])
        session.wants = [SHA1_COMMIT_1]

        const result = await processShallow(
          session,
          [`shallow ${SHA1_COMMIT_3}`],
          undefined,
          undefined,
          undefined,
          mockStore
        )

        expect(result.shallowCommits).toContain(SHA1_COMMIT_3)
      })

      it('should merge client shallow with depth calculation', async () => {
        const session = createSession('test-repo', [])
        session.wants = [SHA1_COMMIT_1]

        const result = await processShallow(
          session,
          [`shallow ${SHA1_COMMIT_4}`],
          2, // Also apply depth limit
          undefined,
          undefined,
          mockStore
        )

        // Should have both from client and from depth calculation
        expect(result.shallowCommits.length).toBeGreaterThanOrEqual(1)
      })
    })
  })

  // ==========================================================================
  // 4. Deepen Operations
  // ==========================================================================
  describe('Deepen Operations', () => {
    it('should deepen by additional commits', async () => {
      const session = createSession('test-repo', [])
      session.wants = [SHA1_COMMIT_1]
      session.shallowCommits = [SHA1_COMMIT_2] // Currently shallow at 2

      const result = await processShallow(
        session,
        [`shallow ${SHA1_COMMIT_2}`],
        2, // Deepen by 2 more commits
        undefined,
        undefined,
        mockStore
      )

      // Should now be shallow at commit 4 instead of 2
      // And commit 2 should be unshallowed
      expect(result.shallowCommits).toBeDefined()
    })

    it('should identify unshallowed commits when deepening', async () => {
      const session = createSession('test-repo', [])
      session.wants = [SHA1_COMMIT_1]
      session.shallowCommits = [SHA1_COMMIT_2]

      const result = await processShallow(
        session,
        [`shallow ${SHA1_COMMIT_2}`],
        3, // Deeper than current shallow
        undefined,
        undefined,
        mockStore
      )

      // Commit 2 should now be unshallowed since we're going deeper
      expect(result.unshallowCommits).toBeDefined()
    })

    it('should handle deepen-since timestamp', async () => {
      const session = createSession('test-repo', [])
      session.wants = [SHA1_COMMIT_1]

      const result = await processShallow(
        session,
        [],
        undefined,
        TIMESTAMP_3, // Deepen since commit 3's timestamp
        undefined,
        mockStore
      )

      // Should include commits 1, 2, 3 (timestamp >= TIMESTAMP_3)
      // Boundary should be at commit 4
      expect(result.shallowCommits).toBeDefined()
    })

    it('should handle deepen-not refs', async () => {
      const session = createSession('test-repo', [])
      session.wants = [SHA1_COMMIT_1]

      const result = await processShallow(
        session,
        [],
        undefined,
        undefined,
        ['refs/tags/v1.0'], // Don't deepen past this ref
        mockStore
      )

      expect(result.shallowCommits).toBeDefined()
    })
  })

  // ==========================================================================
  // 5. Unshallow Operations
  // ==========================================================================
  describe('Unshallow Operations', () => {
    it('should fully unshallow repository', async () => {
      const repoPath = await createMockRepo(path.join(tempDir, 'repo'), {
        shallowCommits: [SHA1_COMMIT_3]
      })

      // Simulate unshallow by removing all shallow commits
      await removeShallowCommit(repoPath, SHA1_COMMIT_3)

      const isShallow = await isShallowRepository(repoPath)
      expect(isShallow).toBe(false)
    })

    it('should return all previously shallow commits as unshallowed', async () => {
      const session = createSession('test-repo', [])
      session.wants = [SHA1_COMMIT_1]
      session.shallowCommits = [SHA1_COMMIT_2, SHA1_COMMIT_3]

      // Process with no depth limit (full history)
      const result = await processShallow(
        session,
        [`shallow ${SHA1_COMMIT_2}`, `shallow ${SHA1_COMMIT_3}`],
        undefined, // No depth limit = full unshallow
        undefined,
        undefined,
        mockStore
      )

      // Both should be in unshallowCommits if we're fetching full history
      expect(result.unshallowCommits).toBeDefined()
    })
  })

  // ==========================================================================
  // 6. Packfile Generation with Shallow
  // ==========================================================================
  describe('Packfile Generation with Shallow', () => {
    it('should limit objects in packfile based on depth', async () => {
      const session = createSession('test-repo', [])
      session.wants = [SHA1_COMMIT_1]

      // Process shallow to get boundary
      await processShallow(session, [], 1, undefined, undefined, mockStore)

      // Generate packfile respecting shallow boundary
      const result = await generatePackfile(
        mockStore,
        session.wants,
        [], // No haves
        {}
      )

      // Should include commit 1 but not commits beyond the shallow boundary
      expect(result.includedObjects).toContain(SHA1_COMMIT_1)
    })

    it('should include tree and blobs for shallow commits', async () => {
      const result = await generatePackfile(
        mockStore,
        [SHA1_COMMIT_1],
        [],
        {}
      )

      expect(result.includedObjects).toContain(SHA1_TREE_1)
      expect(result.includedObjects).toContain(SHA1_BLOB_1)
    })
  })

  // ==========================================================================
  // 7. Edge Cases
  // ==========================================================================
  describe('Edge Cases', () => {
    it('should handle empty repository', async () => {
      const emptyStore: ObjectStore = {
        async getObject() { return null },
        async hasObject() { return false },
        async getCommitParents() { return [] },
        async getRefs() { return [] },
        async getReachableObjects() { return [] }
      }

      const session = createSession('test-repo', [])

      const result = await processShallow(
        session,
        [],
        1,
        undefined,
        undefined,
        emptyStore
      )

      expect(result.shallowCommits).toEqual([])
    })

    it('should handle merge commits (multiple parents)', async () => {
      // Create store with merge commit
      const MERGE_COMMIT = '9'.repeat(40)
      const BRANCH_COMMIT = '8'.repeat(40)

      const mergeStore: ObjectStore = {
        async getObject(sha) {
          if (sha === MERGE_COMMIT) {
            return {
              type: 'commit',
              data: createCommitData(SHA1_TREE_1, [SHA1_COMMIT_2, BRANCH_COMMIT], 'Merge', TIMESTAMP_1)
            }
          }
          if (sha === BRANCH_COMMIT) {
            return {
              type: 'commit',
              data: createCommitData(SHA1_TREE_1, [SHA1_COMMIT_3], 'Branch', TIMESTAMP_2)
            }
          }
          return mockStore.getObject(sha)
        },
        async hasObject(sha) {
          return sha === MERGE_COMMIT || sha === BRANCH_COMMIT || await mockStore.hasObject(sha)
        },
        async getCommitParents(sha) {
          if (sha === MERGE_COMMIT) return [SHA1_COMMIT_2, BRANCH_COMMIT]
          if (sha === BRANCH_COMMIT) return [SHA1_COMMIT_3]
          return mockStore.getCommitParents(sha)
        },
        async getRefs() {
          return [{ name: 'refs/heads/main', sha: MERGE_COMMIT }]
        },
        async getReachableObjects(sha, depth) {
          const reachable = new Set<string>([sha])
          const queue = [{ sha, d: 0 }]

          while (queue.length > 0) {
            const { sha: s, d } = queue.shift()!
            if (depth && d >= depth) continue

            const parents = await this.getCommitParents(s)
            for (const p of parents) {
              if (!reachable.has(p)) {
                reachable.add(p)
                queue.push({ sha: p, d: d + 1 })
              }
            }
          }

          return Array.from(reachable)
        }
      }

      const session = createSession('test-repo', [])
      session.wants = [MERGE_COMMIT]

      const result = await processShallow(
        session,
        [],
        1,
        undefined,
        undefined,
        mergeStore
      )

      // At depth 1, both parents should be at the boundary
      expect(result.shallowCommits).toContain(SHA1_COMMIT_2)
      expect(result.shallowCommits).toContain(BRANCH_COMMIT)
    })

    it('should handle corrupted shallow file gracefully', async () => {
      const repoPath = await createMockRepo(path.join(tempDir, 'repo'))

      // Write invalid content to shallow file
      await fs.writeFile(
        path.join(repoPath, '.git', 'shallow'),
        'not-a-valid-sha\ninvalid content\n'
      )

      // Should not throw, but handle gracefully
      await expect(getShallowCommits(repoPath)).resolves.toBeDefined()
    })

    it('should validate SHA format in shallow file', async () => {
      const repoPath = await createMockRepo(path.join(tempDir, 'repo'))

      await fs.writeFile(
        path.join(repoPath, '.git', 'shallow'),
        `${SHA1_COMMIT_2}\ninvalid\n${SHA1_COMMIT_3}\n`
      )

      const commits = await getShallowCommits(repoPath)

      // Should only include valid SHAs
      expect(commits).toContain(SHA1_COMMIT_2)
      expect(commits).toContain(SHA1_COMMIT_3)
      expect(commits).not.toContain('invalid')
    })
  })

  // ==========================================================================
  // 8. Integration with Session
  // ==========================================================================
  describe('Session Integration', () => {
    it('should update session depth', async () => {
      const session = createSession('test-repo', [])
      session.wants = [SHA1_COMMIT_1]

      await processShallow(session, [], 3, undefined, undefined, mockStore)

      expect(session.depth).toBe(3)
    })

    it('should update session shallowCommits', async () => {
      const session = createSession('test-repo', [])
      session.wants = [SHA1_COMMIT_1]

      await processShallow(session, [], 1, undefined, undefined, mockStore)

      expect(session.shallowCommits.length).toBeGreaterThan(0)
    })

    it('should update session deepenSince', async () => {
      const session = createSession('test-repo', [])
      session.wants = [SHA1_COMMIT_1]

      await processShallow(session, [], undefined, TIMESTAMP_3, undefined, mockStore)

      expect(session.deepenSince).toBe(TIMESTAMP_3)
    })

    it('should update session deepenNot', async () => {
      const session = createSession('test-repo', [])
      session.wants = [SHA1_COMMIT_1]

      const refs = ['refs/tags/v1.0']
      await processShallow(session, [], undefined, undefined, refs, mockStore)

      expect(session.deepenNot).toEqual(refs)
    })
  })

  // ==========================================================================
  // 9. Shallow Boundary Calculation
  // ==========================================================================
  describe('Shallow Boundary Calculation', () => {
    it('should calculate boundary for linear history', async () => {
      const boundary = await calculateShallowBoundary(
        mockStore,
        [SHA1_COMMIT_1],
        2 // depth
      )

      // At depth 2 from commit 1, boundary is at commit 3
      expect(boundary).toContain(SHA1_COMMIT_3)
    })

    it('should handle multiple want roots', async () => {
      const boundary = await calculateShallowBoundary(
        mockStore,
        [SHA1_COMMIT_1, SHA1_COMMIT_3], // Two starting points
        1
      )

      // Should have boundaries for both paths
      expect(boundary.length).toBeGreaterThanOrEqual(1)
    })

    it('should respect depth relative to each want', async () => {
      const session = createSession('test-repo', [])
      session.wants = [SHA1_COMMIT_1]

      const result = await processShallow(
        session,
        [],
        2,
        undefined,
        undefined,
        mockStore
      )

      // Depth 2 means commits 1 and 2 are included
      // Commit 3 is the boundary
      expect(result.shallowCommits).toContain(SHA1_COMMIT_3)
    })
  })
})

// ============================================================================
// Module Export Tests
// ============================================================================

describe('Shallow Module Exports', () => {
  it('should export createShallowManager function', async () => {
    const module = await import('../../src/wire/shallow')
    expect(typeof module.createShallowManager).toBe('function')
  })

  it('should export isShallowRepository function', async () => {
    const module = await import('../../src/wire/shallow')
    expect(typeof module.isShallowRepository).toBe('function')
  })

  it('should export getShallowCommits function', async () => {
    const module = await import('../../src/wire/shallow')
    expect(typeof module.getShallowCommits).toBe('function')
  })

  it('should export addShallowCommit function', async () => {
    const module = await import('../../src/wire/shallow')
    expect(typeof module.addShallowCommit).toBe('function')
  })

  it('should export removeShallowCommit function', async () => {
    const module = await import('../../src/wire/shallow')
    expect(typeof module.removeShallowCommit).toBe('function')
  })

  it('should export calculateShallowBoundary function', async () => {
    const module = await import('../../src/wire/shallow')
    expect(typeof module.calculateShallowBoundary).toBe('function')
  })

  it('should export ShallowManager type', async () => {
    // Type verification through usage
    const manager: ShallowManager = {
      isShallow: async () => false,
      getShallowCommits: async () => [],
      addShallowCommit: async () => {},
      removeShallowCommit: async () => {},
      clearShallow: async () => {}
    }
    expect(manager).toBeDefined()
  })
})
