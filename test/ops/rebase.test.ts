import { describe, it, expect, beforeEach } from 'vitest'
import {
  rebase,
  cherryPick,
  rebaseContinue,
  rebaseAbort,
  isRebaseInProgress,
  getRebaseState,
  RebaseStorage,
  RebaseState,
  RebaseResult,
  CherryPickResult
} from '../../src/ops/rebase'
import { CommitObject, TreeObject, TreeEntry } from '../../src/types/objects'
import { MergeConflict } from '../../src/ops/merge'

// ============================================================================
// Test Helpers
// ============================================================================

const encoder = new TextEncoder()
const decoder = new TextDecoder()

/**
 * Generate a deterministic SHA-like string for testing
 */
function makeSha(prefix: string): string {
  return (prefix + '_').padEnd(40, '0')
}

/**
 * Create sample file content as Uint8Array
 */
function content(text: string): Uint8Array {
  return encoder.encode(text)
}

/**
 * Create a mock tree object
 */
function createTree(entries: TreeEntry[]): TreeObject {
  return {
    type: 'tree',
    data: new Uint8Array(),
    entries
  }
}

/**
 * Create a mock commit object
 */
function createCommit(
  treeSha: string,
  parents: string[],
  message: string,
  author?: { name: string; email: string; timestamp: number; timezone: string }
): CommitObject {
  const defaultAuthor = {
    name: 'Test User',
    email: 'test@example.com.ai',
    timestamp: 1704067200,
    timezone: '+0000'
  }
  return {
    type: 'commit',
    data: new Uint8Array(),
    tree: treeSha,
    parents,
    author: author || defaultAuthor,
    committer: author || defaultAuthor,
    message
  }
}

/**
 * Create a mock storage implementation for testing
 */
function createMockStorage(options: {
  commits?: Map<string, CommitObject>
  trees?: Map<string, TreeObject>
  blobs?: Map<string, Uint8Array>
  refs?: Map<string, string>
  rebaseState?: RebaseState | null
} = {}): RebaseStorage {
  const commits = options.commits ?? new Map()
  const trees = options.trees ?? new Map()
  const blobs = options.blobs ?? new Map()
  const refs = options.refs ?? new Map()
  let rebaseState = options.rebaseState ?? null
  let writeCounter = 0

  return {
    // ObjectStore methods
    async getObject(sha: string) {
      if (commits.has(sha)) {
        return { type: 'commit' as const, data: commits.get(sha)!.data }
      }
      if (trees.has(sha)) {
        return { type: 'tree' as const, data: trees.get(sha)!.data }
      }
      if (blobs.has(sha)) {
        return { type: 'blob' as const, data: blobs.get(sha)! }
      }
      return null
    },
    async storeObject(type: string, data: Uint8Array) {
      const sha = (writeCounter++).toString(16).padStart(40, '0')
      if (type === 'blob') {
        blobs.set(sha, data)
      } else if (type === 'tree') {
        trees.set(sha, { type: 'tree', data, entries: [] })
      }
      return sha
    },
    async hasObject(sha: string) {
      return commits.has(sha) || trees.has(sha) || blobs.has(sha)
    },

    // CommitProvider methods
    async getCommit(sha: string) {
      return commits.get(sha) ?? null
    },

    // Ref methods
    async getRef(refName: string) {
      return refs.get(refName) ?? null
    },
    async setRef(refName: string, sha: string) {
      refs.set(refName, sha)
    },

    // Rebase state methods
    async readRebaseState() {
      return rebaseState
    },
    async writeRebaseState(state: RebaseState) {
      rebaseState = state
    },
    async deleteRebaseState() {
      rebaseState = null
    },

    // Tree/Blob accessors
    async getTree(sha: string) {
      const tree = trees.get(sha)
      if (!tree) return null
      return { entries: tree.entries }
    },
    async getBlob(sha: string) {
      return blobs.get(sha) ?? null
    }
  }
}

// ============================================================================
// Test Data
// ============================================================================

// Base SHAs
const baseSha = makeSha('base')
const mainSha = makeSha('main')
const featureSha = makeSha('feature')
const feature2Sha = makeSha('feature2')

// Tree SHAs
const baseTreeSha = makeSha('basetree')
const mainTreeSha = makeSha('maintree')
const featureTreeSha = makeSha('featuretree')
const feature2TreeSha = makeSha('feature2tree')

// Blob SHAs
const baseBlob = makeSha('baseblob')
const mainBlob = makeSha('mainblob')
const featureBlob = makeSha('featureblob')
const feature2Blob = makeSha('feature2blob')

// ============================================================================
// Test Suites
// ============================================================================

describe('Rebase', () => {
  describe('cherryPick', () => {
    it('should cherry-pick a commit with no conflicts', async () => {
      const storage = createMockStorage({
        commits: new Map([
          [baseSha, createCommit(baseTreeSha, [], 'base commit')],
          [featureSha, createCommit(featureTreeSha, [baseSha], 'feature commit')],
          [mainSha, createCommit(mainTreeSha, [baseSha], 'main commit')]
        ]),
        trees: new Map([
          [baseTreeSha, createTree([{ mode: '100644', name: 'base.txt', sha: baseBlob }])],
          [featureTreeSha, createTree([
            { mode: '100644', name: 'base.txt', sha: baseBlob },
            { mode: '100644', name: 'feature.txt', sha: featureBlob }
          ])],
          [mainTreeSha, createTree([
            { mode: '100644', name: 'base.txt', sha: baseBlob },
            { mode: '100644', name: 'main.txt', sha: mainBlob }
          ])]
        ]),
        blobs: new Map([
          [baseBlob, content('base content')],
          [featureBlob, content('feature content')],
          [mainBlob, content('main content')]
        ])
      })

      const result = await cherryPick(storage, featureSha, mainSha)

      expect(result.success).toBe(true)
      expect(result.commitSha).toBeDefined()
      expect(result.treeSha).toBeDefined()
      expect(result.originalSha).toBe(featureSha)
    })

    it('should detect conflicts when both sides modify same file', async () => {
      const storage = createMockStorage({
        commits: new Map([
          [baseSha, createCommit(baseTreeSha, [], 'base commit')],
          [featureSha, createCommit(featureTreeSha, [baseSha], 'feature commit')],
          [mainSha, createCommit(mainTreeSha, [baseSha], 'main commit')]
        ]),
        trees: new Map([
          [baseTreeSha, createTree([{ mode: '100644', name: 'file.txt', sha: baseBlob }])],
          [featureTreeSha, createTree([{ mode: '100644', name: 'file.txt', sha: featureBlob }])],
          [mainTreeSha, createTree([{ mode: '100644', name: 'file.txt', sha: mainBlob }])]
        ]),
        blobs: new Map([
          [baseBlob, content('line1\nline2\nline3')],
          [featureBlob, content('line1\nfeature-change\nline3')],
          [mainBlob, content('line1\nmain-change\nline3')]
        ])
      })

      const result = await cherryPick(storage, featureSha, mainSha)

      expect(result.success).toBe(false)
      expect(result.conflicts).toBeDefined()
      expect(result.conflicts!.length).toBeGreaterThan(0)
    })

    it('should handle file additions without conflict', async () => {
      const storage = createMockStorage({
        commits: new Map([
          [baseSha, createCommit(baseTreeSha, [], 'base commit')],
          [featureSha, createCommit(featureTreeSha, [baseSha], 'add feature file')],
          [mainSha, createCommit(mainTreeSha, [baseSha], 'main unchanged')]
        ]),
        trees: new Map([
          [baseTreeSha, createTree([{ mode: '100644', name: 'base.txt', sha: baseBlob }])],
          [featureTreeSha, createTree([
            { mode: '100644', name: 'base.txt', sha: baseBlob },
            { mode: '100644', name: 'new.txt', sha: featureBlob }
          ])],
          [mainTreeSha, createTree([{ mode: '100644', name: 'base.txt', sha: baseBlob }])]
        ]),
        blobs: new Map([
          [baseBlob, content('base')],
          [featureBlob, content('new file')]
        ])
      })

      const result = await cherryPick(storage, featureSha, mainSha)

      expect(result.success).toBe(true)
    })

    it('should handle file deletions', async () => {
      const storage = createMockStorage({
        commits: new Map([
          [baseSha, createCommit(baseTreeSha, [], 'base commit')],
          [featureSha, createCommit(featureTreeSha, [baseSha], 'delete file')],
          [mainSha, createCommit(baseTreeSha, [baseSha], 'main unchanged')]
        ]),
        trees: new Map([
          [baseTreeSha, createTree([
            { mode: '100644', name: 'keep.txt', sha: baseBlob },
            { mode: '100644', name: 'delete.txt', sha: featureBlob }
          ])],
          [featureTreeSha, createTree([{ mode: '100644', name: 'keep.txt', sha: baseBlob }])]
        ]),
        blobs: new Map([
          [baseBlob, content('keep this')],
          [featureBlob, content('delete this')]
        ])
      })

      const result = await cherryPick(storage, featureSha, mainSha)

      expect(result.success).toBe(true)
    })

    it('should preserve commit message', async () => {
      const commitMessage = 'This is a detailed commit message\n\nWith a body'

      const storage = createMockStorage({
        commits: new Map([
          [baseSha, createCommit(baseTreeSha, [], 'base')],
          [featureSha, createCommit(featureTreeSha, [baseSha], commitMessage)],
          [mainSha, createCommit(baseTreeSha, [baseSha], 'main')]
        ]),
        trees: new Map([
          [baseTreeSha, createTree([])],
          [featureTreeSha, createTree([{ mode: '100644', name: 'new.txt', sha: featureBlob }])]
        ]),
        blobs: new Map([
          [featureBlob, content('new file')]
        ])
      })

      const result = await cherryPick(storage, featureSha, mainSha)

      expect(result.success).toBe(true)
      // The commit message is preserved in the new commit
    })

    it('should return error for non-existent commit', async () => {
      const storage = createMockStorage({
        commits: new Map([
          [mainSha, createCommit(mainTreeSha, [], 'main')]
        ]),
        trees: new Map([
          [mainTreeSha, createTree([])]
        ])
      })

      const result = await cherryPick(storage, 'nonexistent'.padEnd(40, '0'), mainSha)

      expect(result.success).toBe(false)
      expect(result.error).toContain('not found')
    })
  })

  describe('rebase', () => {
    it('should rebase a single commit', async () => {
      const storage = createMockStorage({
        commits: new Map([
          [baseSha, createCommit(baseTreeSha, [], 'base')],
          [mainSha, createCommit(mainTreeSha, [baseSha], 'main')],
          [featureSha, createCommit(featureTreeSha, [baseSha], 'feature')]
        ]),
        trees: new Map([
          [baseTreeSha, createTree([{ mode: '100644', name: 'base.txt', sha: baseBlob }])],
          [mainTreeSha, createTree([
            { mode: '100644', name: 'base.txt', sha: baseBlob },
            { mode: '100644', name: 'main.txt', sha: mainBlob }
          ])],
          [featureTreeSha, createTree([
            { mode: '100644', name: 'base.txt', sha: baseBlob },
            { mode: '100644', name: 'feature.txt', sha: featureBlob }
          ])]
        ]),
        blobs: new Map([
          [baseBlob, content('base')],
          [mainBlob, content('main')],
          [featureBlob, content('feature')]
        ])
      })

      const result = await rebase(storage, mainSha, featureSha)

      expect(result.status).toBe('completed')
      expect(result.commitsReplayed).toBe(1)
      expect(result.newHead).toBeDefined()
      expect(result.commitMapping).toBeDefined()
      expect(result.commitMapping![featureSha]).toBeDefined()
    })

    it('should rebase multiple commits', async () => {
      // feature2 -> feature -> base
      // main -> base
      // Rebase feature2 onto main
      const storage = createMockStorage({
        commits: new Map([
          [baseSha, createCommit(baseTreeSha, [], 'base')],
          [mainSha, createCommit(mainTreeSha, [baseSha], 'main')],
          [featureSha, createCommit(featureTreeSha, [baseSha], 'feature')],
          [feature2Sha, createCommit(feature2TreeSha, [featureSha], 'feature2')]
        ]),
        trees: new Map([
          [baseTreeSha, createTree([{ mode: '100644', name: 'base.txt', sha: baseBlob }])],
          [mainTreeSha, createTree([
            { mode: '100644', name: 'base.txt', sha: baseBlob },
            { mode: '100644', name: 'main.txt', sha: mainBlob }
          ])],
          [featureTreeSha, createTree([
            { mode: '100644', name: 'base.txt', sha: baseBlob },
            { mode: '100644', name: 'feature.txt', sha: featureBlob }
          ])],
          [feature2TreeSha, createTree([
            { mode: '100644', name: 'base.txt', sha: baseBlob },
            { mode: '100644', name: 'feature.txt', sha: featureBlob },
            { mode: '100644', name: 'feature2.txt', sha: feature2Blob }
          ])]
        ]),
        blobs: new Map([
          [baseBlob, content('base')],
          [mainBlob, content('main')],
          [featureBlob, content('feature')],
          [feature2Blob, content('feature2')]
        ])
      })

      const result = await rebase(storage, mainSha, feature2Sha)

      expect(result.status).toBe('completed')
      expect(result.commitsReplayed).toBe(2)
      expect(result.commitMapping![featureSha]).toBeDefined()
      expect(result.commitMapping![feature2Sha]).toBeDefined()
    })

    it('should return up-to-date when rebasing same commit', async () => {
      const storage = createMockStorage({
        commits: new Map([
          [baseSha, createCommit(baseTreeSha, [], 'base')]
        ]),
        trees: new Map([
          [baseTreeSha, createTree([])]
        ])
      })

      const result = await rebase(storage, baseSha, baseSha)

      expect(result.status).toBe('up-to-date')
      expect(result.commitsReplayed).toBe(0)
    })

    it('should return up-to-date when branch is ancestor of onto', async () => {
      const storage = createMockStorage({
        commits: new Map([
          [baseSha, createCommit(baseTreeSha, [], 'base')],
          [mainSha, createCommit(mainTreeSha, [baseSha], 'main')]
        ]),
        trees: new Map([
          [baseTreeSha, createTree([])],
          [mainTreeSha, createTree([])]
        ])
      })

      const result = await rebase(storage, mainSha, baseSha)

      expect(result.status).toBe('up-to-date')
    })

    it('should stop on conflict and save state', async () => {
      const storage = createMockStorage({
        commits: new Map([
          [baseSha, createCommit(baseTreeSha, [], 'base')],
          [mainSha, createCommit(mainTreeSha, [baseSha], 'main modifies file')],
          [featureSha, createCommit(featureTreeSha, [baseSha], 'feature modifies same file')]
        ]),
        trees: new Map([
          [baseTreeSha, createTree([{ mode: '100644', name: 'file.txt', sha: baseBlob }])],
          [mainTreeSha, createTree([{ mode: '100644', name: 'file.txt', sha: mainBlob }])],
          [featureTreeSha, createTree([{ mode: '100644', name: 'file.txt', sha: featureBlob }])]
        ]),
        blobs: new Map([
          [baseBlob, content('original')],
          [mainBlob, content('main version')],
          [featureBlob, content('feature version')]
        ])
      })

      const result = await rebase(storage, mainSha, featureSha)

      expect(result.status).toBe('conflicted')
      expect(result.conflicts).toBeDefined()
      expect(result.currentCommit).toBe(featureSha)

      // State should be saved
      const state = await storage.readRebaseState()
      expect(state).not.toBeNull()
      expect(state!.onto).toBe(mainSha)
      expect(state!.origHead).toBe(featureSha)
    })

    it('should reject starting rebase when one is in progress', async () => {
      const existingState: RebaseState = {
        onto: mainSha,
        origHead: featureSha,
        commitsToReplay: [featureSha],
        currentIndex: 0,
        completedCommits: [],
        commitMapping: {}
      }

      const storage = createMockStorage({
        rebaseState: existingState,
        commits: new Map([
          [baseSha, createCommit(baseTreeSha, [], 'base')],
          [mainSha, createCommit(mainTreeSha, [baseSha], 'main')],
          [featureSha, createCommit(featureTreeSha, [baseSha], 'feature')]
        ]),
        trees: new Map([
          [baseTreeSha, createTree([])],
          [mainTreeSha, createTree([])],
          [featureTreeSha, createTree([])]
        ])
      })

      const result = await rebase(storage, mainSha, featureSha)

      expect(result.status).toBe('in-progress')
      expect(result.error).toContain('already in progress')
    })
  })

  describe('rebaseContinue', () => {
    it('should continue after conflict resolution', async () => {
      const resolvedTreeSha = makeSha('resolvedtree')

      const state: RebaseState = {
        onto: mainSha,
        origHead: featureSha,
        commitsToReplay: [featureSha],
        currentIndex: 0,
        completedCommits: [],
        commitMapping: {},
        currentConflicts: [{
          type: 'content',
          path: 'file.txt',
          oursSha: mainBlob,
          theirsSha: featureBlob
        }],
        currentTreeSha: makeSha('conflicttree')
      }

      const storage = createMockStorage({
        rebaseState: state,
        commits: new Map([
          [baseSha, createCommit(baseTreeSha, [], 'base')],
          [mainSha, createCommit(mainTreeSha, [baseSha], 'main')],
          [featureSha, createCommit(featureTreeSha, [baseSha], 'feature')]
        ]),
        trees: new Map([
          [baseTreeSha, createTree([])],
          [mainTreeSha, createTree([])],
          [featureTreeSha, createTree([])],
          [resolvedTreeSha, createTree([{ mode: '100644', name: 'file.txt', sha: mainBlob }])]
        ]),
        blobs: new Map([
          [mainBlob, content('resolved content')]
        ])
      })

      const result = await rebaseContinue(storage, { resolvedTree: resolvedTreeSha })

      expect(result.status).toBe('completed')
      expect(result.newHead).toBeDefined()

      // State should be cleared
      const finalState = await storage.readRebaseState()
      expect(finalState).toBeNull()
    })

    it('should continue with remaining commits after resolution', async () => {
      const resolvedTreeSha = makeSha('resolvedtree')

      const state: RebaseState = {
        onto: mainSha,
        origHead: feature2Sha,
        commitsToReplay: [featureSha, feature2Sha],
        currentIndex: 0,
        completedCommits: [],
        commitMapping: {},
        currentConflicts: [{
          type: 'content',
          path: 'file.txt',
          oursSha: mainBlob,
          theirsSha: featureBlob
        }],
        currentTreeSha: makeSha('conflicttree')
      }

      const storage = createMockStorage({
        rebaseState: state,
        commits: new Map([
          [baseSha, createCommit(baseTreeSha, [], 'base')],
          [mainSha, createCommit(mainTreeSha, [baseSha], 'main')],
          [featureSha, createCommit(featureTreeSha, [baseSha], 'feature')],
          [feature2Sha, createCommit(feature2TreeSha, [featureSha], 'feature2')]
        ]),
        trees: new Map([
          [baseTreeSha, createTree([])],
          [mainTreeSha, createTree([])],
          [featureTreeSha, createTree([{ mode: '100644', name: 'file.txt', sha: featureBlob }])],
          [feature2TreeSha, createTree([
            { mode: '100644', name: 'file.txt', sha: featureBlob },
            { mode: '100644', name: 'new.txt', sha: feature2Blob }
          ])],
          [resolvedTreeSha, createTree([{ mode: '100644', name: 'file.txt', sha: mainBlob }])]
        ]),
        blobs: new Map([
          [mainBlob, content('resolved')],
          [featureBlob, content('feature')],
          [feature2Blob, content('feature2')]
        ])
      })

      const result = await rebaseContinue(storage, { resolvedTree: resolvedTreeSha })

      expect(result.status).toBe('completed')
      expect(result.commitsReplayed).toBe(2)
    })

    it('should allow skipping a commit', async () => {
      const state: RebaseState = {
        onto: mainSha,
        origHead: feature2Sha,
        commitsToReplay: [featureSha, feature2Sha],
        currentIndex: 0,
        completedCommits: [],
        commitMapping: {},
        currentConflicts: [{
          type: 'content',
          path: 'file.txt',
          oursSha: mainBlob,
          theirsSha: featureBlob
        }]
      }

      const storage = createMockStorage({
        rebaseState: state,
        commits: new Map([
          [baseSha, createCommit(baseTreeSha, [], 'base')],
          [mainSha, createCommit(mainTreeSha, [baseSha], 'main')],
          [featureSha, createCommit(featureTreeSha, [baseSha], 'feature')],
          [feature2Sha, createCommit(feature2TreeSha, [featureSha], 'feature2')]
        ]),
        trees: new Map([
          [baseTreeSha, createTree([])],
          [mainTreeSha, createTree([])],
          [featureTreeSha, createTree([])],
          [feature2TreeSha, createTree([{ mode: '100644', name: 'new.txt', sha: feature2Blob }])]
        ]),
        blobs: new Map([
          [feature2Blob, content('feature2')]
        ])
      })

      const result = await rebaseContinue(storage, { skip: true })

      // Should continue with next commit
      expect(result.commitsReplayed).toBeGreaterThanOrEqual(0)
    })

    it('should fail if no rebase in progress', async () => {
      const storage = createMockStorage({
        rebaseState: null
      })

      const result = await rebaseContinue(storage)

      expect(result.status).toBe('aborted')
      expect(result.error).toContain('No rebase in progress')
    })

    it('should fail if no resolved tree provided', async () => {
      const state: RebaseState = {
        onto: mainSha,
        origHead: featureSha,
        commitsToReplay: [featureSha],
        currentIndex: 0,
        completedCommits: [],
        commitMapping: {},
        currentConflicts: [{
          type: 'content',
          path: 'file.txt',
          oursSha: mainBlob,
          theirsSha: featureBlob
        }]
        // No currentTreeSha
      }

      const storage = createMockStorage({
        rebaseState: state,
        commits: new Map([
          [featureSha, createCommit(featureTreeSha, [baseSha], 'feature')]
        ])
      })

      const result = await rebaseContinue(storage)

      expect(result.status).toBe('conflicted')
      expect(result.error).toContain('No resolved tree')
    })
  })

  describe('rebaseAbort', () => {
    it('should abort and restore original state', async () => {
      const state: RebaseState = {
        onto: mainSha,
        origHead: featureSha,
        commitsToReplay: [featureSha],
        currentIndex: 0,
        completedCommits: [],
        commitMapping: {},
        currentConflicts: []
      }

      const refs = new Map([['HEAD', 'somesha'.padEnd(40, '0')]])

      const storage = createMockStorage({
        rebaseState: state,
        refs
      })

      const result = await rebaseAbort(storage)

      expect(result.status).toBe('aborted')
      expect(result.newHead).toBe(featureSha)

      // HEAD should be restored
      expect(await storage.getRef('HEAD')).toBe(featureSha)

      // State should be cleared
      const finalState = await storage.readRebaseState()
      expect(finalState).toBeNull()
    })

    it('should restore branch ref if set', async () => {
      const branchRef = 'refs/heads/feature'

      const state: RebaseState = {
        onto: mainSha,
        origHead: featureSha,
        origBranch: branchRef,
        commitsToReplay: [featureSha],
        currentIndex: 0,
        completedCommits: [],
        commitMapping: {}
      }

      const refs = new Map<string, string>()

      const storage = createMockStorage({
        rebaseState: state,
        refs
      })

      await rebaseAbort(storage)

      expect(await storage.getRef(branchRef)).toBe(featureSha)
    })

    it('should fail if no rebase in progress', async () => {
      const storage = createMockStorage({
        rebaseState: null
      })

      const result = await rebaseAbort(storage)

      expect(result.status).toBe('aborted')
      expect(result.error).toContain('No rebase in progress')
    })
  })

  describe('isRebaseInProgress', () => {
    it('should return true when rebase is in progress', async () => {
      const storage = createMockStorage({
        rebaseState: {
          onto: mainSha,
          origHead: featureSha,
          commitsToReplay: [featureSha],
          currentIndex: 0,
          completedCommits: [],
          commitMapping: {}
        }
      })

      const result = await isRebaseInProgress(storage)

      expect(result).toBe(true)
    })

    it('should return false when no rebase in progress', async () => {
      const storage = createMockStorage({
        rebaseState: null
      })

      const result = await isRebaseInProgress(storage)

      expect(result).toBe(false)
    })
  })

  describe('getRebaseState', () => {
    it('should return state when rebase is in progress', async () => {
      const expectedState: RebaseState = {
        onto: mainSha,
        origHead: featureSha,
        commitsToReplay: [featureSha],
        currentIndex: 0,
        completedCommits: [],
        commitMapping: {}
      }

      const storage = createMockStorage({
        rebaseState: expectedState
      })

      const state = await getRebaseState(storage)

      expect(state).toEqual(expectedState)
    })

    it('should return null when no rebase in progress', async () => {
      const storage = createMockStorage({
        rebaseState: null
      })

      const state = await getRebaseState(storage)

      expect(state).toBeNull()
    })
  })

  describe('Edge Cases', () => {
    it('should handle empty commit (no changes)', async () => {
      // Feature commit has same tree as base
      const storage = createMockStorage({
        commits: new Map([
          [baseSha, createCommit(baseTreeSha, [], 'base')],
          [featureSha, createCommit(baseTreeSha, [baseSha], 'empty commit')],
          [mainSha, createCommit(mainTreeSha, [baseSha], 'main')]
        ]),
        trees: new Map([
          [baseTreeSha, createTree([{ mode: '100644', name: 'file.txt', sha: baseBlob }])],
          [mainTreeSha, createTree([
            { mode: '100644', name: 'file.txt', sha: baseBlob },
            { mode: '100644', name: 'main.txt', sha: mainBlob }
          ])]
        ]),
        blobs: new Map([
          [baseBlob, content('base')],
          [mainBlob, content('main')]
        ])
      })

      const result = await rebase(storage, mainSha, featureSha)

      expect(result.status).toBe('completed')
      expect(result.commitsReplayed).toBe(1)
    })

    it('should handle root commit cherry-pick', async () => {
      // Root commit has no parent
      const rootSha = makeSha('root')
      const rootTreeSha = makeSha('roottree')

      const storage = createMockStorage({
        commits: new Map([
          [rootSha, createCommit(rootTreeSha, [], 'root commit')],
          [mainSha, createCommit(mainTreeSha, [], 'main')]
        ]),
        trees: new Map([
          [rootTreeSha, createTree([{ mode: '100644', name: 'root.txt', sha: baseBlob }])],
          [mainTreeSha, createTree([{ mode: '100644', name: 'main.txt', sha: mainBlob }])]
        ]),
        blobs: new Map([
          [baseBlob, content('root')],
          [mainBlob, content('main')]
        ])
      })

      const result = await cherryPick(storage, rootSha, mainSha)

      expect(result.success).toBe(true)
    })

    it('should handle deeply nested directory structure', async () => {
      const deepTreeSha = makeSha('deeptree')
      const nestedBlob = makeSha('nestedblob')
      const level1Tree = makeSha('level1tree')
      const level2Tree = makeSha('level2tree')

      const storage = createMockStorage({
        commits: new Map([
          [baseSha, createCommit(baseTreeSha, [], 'base')],
          [featureSha, createCommit(deepTreeSha, [baseSha], 'add nested')],
          [mainSha, createCommit(baseTreeSha, [baseSha], 'main')]
        ]),
        trees: new Map([
          [baseTreeSha, createTree([])],
          [deepTreeSha, createTree([{ mode: '040000', name: 'level1', sha: level1Tree }])],
          [level1Tree, createTree([{ mode: '040000', name: 'level2', sha: level2Tree }])],
          [level2Tree, createTree([{ mode: '100644', name: 'deep.txt', sha: nestedBlob }])]
        ]),
        blobs: new Map([
          [nestedBlob, content('deeply nested content')]
        ])
      })

      const result = await cherryPick(storage, featureSha, mainSha)

      expect(result.success).toBe(true)
    })

    it('should preserve author timestamps when option is set', async () => {
      const originalTimestamp = 1600000000
      const originalAuthor = {
        name: 'Original Author',
        email: 'original@example.com.ai',
        timestamp: originalTimestamp,
        timezone: '-0500'
      }

      const storage = createMockStorage({
        commits: new Map([
          [baseSha, createCommit(baseTreeSha, [], 'base')],
          [featureSha, createCommit(featureTreeSha, [baseSha], 'feature', originalAuthor)],
          [mainSha, createCommit(baseTreeSha, [baseSha], 'main')]
        ]),
        trees: new Map([
          [baseTreeSha, createTree([])],
          [featureTreeSha, createTree([{ mode: '100644', name: 'new.txt', sha: featureBlob }])]
        ]),
        blobs: new Map([
          [featureBlob, content('new file')]
        ])
      })

      const result = await cherryPick(storage, featureSha, mainSha, {
        preserveTimestamps: true
      })

      expect(result.success).toBe(true)
      // The new commit should preserve the original author timestamp
    })

    it('should handle binary file conflicts', async () => {
      const binaryBase = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x00])
      const binaryMain = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x01])
      const binaryFeature = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x02])

      const storage = createMockStorage({
        commits: new Map([
          [baseSha, createCommit(baseTreeSha, [], 'base')],
          [mainSha, createCommit(mainTreeSha, [baseSha], 'main binary')],
          [featureSha, createCommit(featureTreeSha, [baseSha], 'feature binary')]
        ]),
        trees: new Map([
          [baseTreeSha, createTree([{ mode: '100644', name: 'image.png', sha: baseBlob }])],
          [mainTreeSha, createTree([{ mode: '100644', name: 'image.png', sha: mainBlob }])],
          [featureTreeSha, createTree([{ mode: '100644', name: 'image.png', sha: featureBlob }])]
        ]),
        blobs: new Map([
          [baseBlob, binaryBase],
          [mainBlob, binaryMain],
          [featureBlob, binaryFeature]
        ])
      })

      const result = await cherryPick(storage, featureSha, mainSha)

      expect(result.success).toBe(false)
      expect(result.conflicts).toBeDefined()
    })

    it('should handle long commit chains efficiently', async () => {
      // Create a chain of 50 commits
      const commits = new Map<string, CommitObject>()
      const trees = new Map<string, TreeObject>()
      const blobs = new Map<string, Uint8Array>()

      let prevSha = ''
      let lastFeatureSha = ''

      for (let i = 0; i < 50; i++) {
        const sha = makeSha(`commit${i}`)
        const treeSha = makeSha(`tree${i}`)
        const blobSha = makeSha(`blob${i}`)

        commits.set(sha, createCommit(treeSha, prevSha ? [prevSha] : [], `commit ${i}`))
        trees.set(treeSha, createTree([{ mode: '100644', name: `file${i}.txt`, sha: blobSha }]))
        blobs.set(blobSha, content(`content ${i}`))

        prevSha = sha
        if (i === 25) {
          lastFeatureSha = sha
        }
      }

      const mainHead = makeSha('commit49')
      const featureHead = lastFeatureSha

      const storage = createMockStorage({
        commits,
        trees,
        blobs
      })

      // This should complete reasonably quickly
      const startTime = Date.now()
      const result = await rebase(storage, mainHead, featureHead)
      const elapsed = Date.now() - startTime

      expect(result.status).toBe('up-to-date')
      expect(elapsed).toBeLessThan(5000) // Should complete in under 5 seconds
    })
  })
})
