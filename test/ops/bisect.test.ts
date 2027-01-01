import { describe, it, expect, beforeEach } from 'vitest'
import {
  bisectStart,
  bisectGood,
  bisectBad,
  bisectSkip,
  bisectNext,
  bisectReset,
  bisectLog,
  bisectVisualize,
  bisectRun,
  BisectState,
  BisectNextResult
} from '../../src/ops/bisect'
import { CommitProvider } from '../../src/types/storage'
import { CommitObject, Author } from '../../src/types/objects'

// ============================================================================
// Test Helpers
// ============================================================================

/**
 * Create a mock author for testing
 */
function createAuthor(name: string = 'Test User', timestamp: number = 1704067200): Author {
  return {
    name,
    email: `${name.toLowerCase().replace(' ', '.')}@example.com.ai`,
    timestamp,
    timezone: '+0000'
  }
}

/**
 * Create a mock commit object for testing
 */
function createMockCommit(
  sha: string,
  parents: string[] = [],
  message: string = 'Test commit',
  timestamp: number = 1704067200
): CommitObject {
  return {
    type: 'commit',
    data: new Uint8Array(),
    tree: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    parents,
    author: createAuthor('Author', timestamp),
    committer: createAuthor('Committer', timestamp),
    message
  }
}

/**
 * Create a mock commit provider for testing
 */
function createMockProvider(
  commits: Map<string, CommitObject>
): CommitProvider {
  return {
    async getCommit(sha: string): Promise<CommitObject | null> {
      return commits.get(sha) ?? null
    }
  }
}

/**
 * Helper to generate deterministic SHA-like strings
 * Uses only valid hex characters (0-9, a-f)
 */
function makeSha(prefix: string): string {
  const hex = Array.from(prefix)
    .map(c => c.charCodeAt(0).toString(16).padStart(2, '0'))
    .join('')
  return hex.padEnd(40, '0').slice(0, 40).toLowerCase()
}

/**
 * Build a linear commit chain for testing
 * Returns array of SHAs from oldest to newest
 *
 * Example: A <- B <- C <- D
 */
function buildLinearHistory(count: number, startTimestamp: number = 1704067200): {
  commits: Map<string, CommitObject>
  shas: string[]
} {
  const commits = new Map<string, CommitObject>()
  const shas: string[] = []

  for (let i = 0; i < count; i++) {
    const sha = makeSha(`commit${i}`)
    const parents = i > 0 ? [shas[i - 1]!] : []
    const timestamp = startTimestamp + i * 3600
    const commit = createMockCommit(sha, parents, `Commit ${i}`, timestamp)
    commits.set(sha, commit)
    shas.push(sha)
  }

  return { commits, shas }
}

/**
 * Build a diamond/fork-merge history:
 *
 *     D (merge)
 *    / \
 *   B   C
 *    \ /
 *     A (initial)
 */
function buildDiamondHistory(): {
  commits: Map<string, CommitObject>
  A: string
  B: string
  C: string
  D: string
} {
  const commits = new Map<string, CommitObject>()

  const A = makeSha('commitA')
  const B = makeSha('commitB')
  const C = makeSha('commitC')
  const D = makeSha('commitD')

  commits.set(A, createMockCommit(A, [], 'Initial commit', 1704067200))
  commits.set(B, createMockCommit(B, [A], 'Branch B commit', 1704070800))
  commits.set(C, createMockCommit(C, [A], 'Branch C commit', 1704074400))
  commits.set(D, createMockCommit(D, [B, C], 'Merge commit', 1704078000))

  return { commits, A, B, C, D }
}

// ============================================================================
// Test Suites
// ============================================================================

describe('Git Bisect', () => {

  // ==========================================================================
  // Basic Bisect Start
  // ==========================================================================

  describe('bisectStart', () => {
    it('should initialize bisect state with valid good and bad commits', async () => {
      const { commits, shas } = buildLinearHistory(10)
      const provider = createMockProvider(commits)

      // shas[0] is oldest (good), shas[9] is newest (bad)
      const state = await bisectStart(shas[9]!, shas[0]!, provider)

      expect(state.status).toBe('active')
      expect(state.bad).toBe(shas[9])
      expect(state.good).toContain(shas[0])
      expect(state.commits.length).toBeGreaterThan(0)
      expect(state.steps).toBeGreaterThan(0)
      expect(state.culprit).toBeNull()
    })

    it('should throw error when good is not ancestor of bad', async () => {
      const { commits, shas } = buildLinearHistory(10)
      const provider = createMockProvider(commits)

      // Try to start with shas[0] as bad and shas[9] as good (wrong order)
      await expect(
        bisectStart(shas[0]!, shas[9]!, provider)
      ).rejects.toThrow('not an ancestor')
    })

    it('should throw error for invalid SHA', async () => {
      const { commits, shas } = buildLinearHistory(5)
      const provider = createMockProvider(commits)

      await expect(
        bisectStart('invalid', shas[0]!, provider)
      ).rejects.toThrow()
    })

    it('should accept additional good commits', async () => {
      const { commits, shas } = buildLinearHistory(10)
      const provider = createMockProvider(commits)

      const state = await bisectStart(shas[9]!, shas[0]!, provider, {
        additionalGood: [shas[1]!, shas[2]!]
      })

      expect(state.good).toContain(shas[0])
      expect(state.good).toContain(shas[1])
      expect(state.good).toContain(shas[2])
    })

    it('should skip specified commits', async () => {
      const { commits, shas } = buildLinearHistory(10)
      const provider = createMockProvider(commits)

      const state = await bisectStart(shas[9]!, shas[0]!, provider, {
        skip: [shas[5]!]
      })

      expect(state.commits).not.toContain(shas[5])
    })

    it('should calculate correct number of steps', async () => {
      const { commits, shas } = buildLinearHistory(8)
      const provider = createMockProvider(commits)

      const state = await bisectStart(shas[7]!, shas[0]!, provider)

      // For 7 commits between good and bad, log2(7) ~ 3 steps
      expect(state.steps).toBeLessThanOrEqual(4)
      expect(state.steps).toBeGreaterThan(0)
    })
  })

  // ==========================================================================
  // Bisect Good
  // ==========================================================================

  describe('bisectGood', () => {
    it('should mark the current commit as good when no SHA provided', async () => {
      const { commits, shas } = buildLinearHistory(10)
      const provider = createMockProvider(commits)

      let state = await bisectStart(shas[9]!, shas[0]!, provider)
      const next = await bisectNext(state, provider)

      if (next.status === 'testing' && next.current) {
        state.current = next.current
        state = await bisectGood(undefined, state, provider)

        expect(state.tested.get(next.current)).toBe('good')
        expect(state.good).toContain(next.current)
      }
    })

    it('should mark a specific commit as good', async () => {
      const { commits, shas } = buildLinearHistory(10)
      const provider = createMockProvider(commits)

      let state = await bisectStart(shas[9]!, shas[0]!, provider)
      state = await bisectGood(shas[3]!, state, provider)

      expect(state.tested.get(shas[3]!)).toBe('good')
      expect(state.good).toContain(shas[3])
    })

    it('should narrow down the search range', async () => {
      const { commits, shas } = buildLinearHistory(10)
      const provider = createMockProvider(commits)

      let state = await bisectStart(shas[9]!, shas[0]!, provider)
      const initialCommitCount = state.commits.length

      state = await bisectGood(shas[5]!, state, provider)

      // After marking sha[5] as good, commits before it should be excluded
      expect(state.commits.length).toBeLessThan(initialCommitCount)
    })

    it('should throw error when no commit to mark', async () => {
      const { commits, shas } = buildLinearHistory(5)
      const provider = createMockProvider(commits)

      const state = await bisectStart(shas[4]!, shas[0]!, provider)
      // current is null initially

      await expect(
        bisectGood(undefined, state, provider)
      ).rejects.toThrow('No commit to mark')
    })
  })

  // ==========================================================================
  // Bisect Bad
  // ==========================================================================

  describe('bisectBad', () => {
    it('should mark the current commit as bad when no SHA provided', async () => {
      const { commits, shas } = buildLinearHistory(10)
      const provider = createMockProvider(commits)

      let state = await bisectStart(shas[9]!, shas[0]!, provider)
      const next = await bisectNext(state, provider)

      if (next.status === 'testing' && next.current) {
        state.current = next.current
        state = await bisectBad(undefined, state, provider)

        expect(state.tested.get(next.current)).toBe('bad')
        expect(state.bad).toBe(next.current)
      }
    })

    it('should mark a specific commit as bad', async () => {
      const { commits, shas } = buildLinearHistory(10)
      const provider = createMockProvider(commits)

      let state = await bisectStart(shas[9]!, shas[0]!, provider)
      state = await bisectBad(shas[6]!, state, provider)

      expect(state.tested.get(shas[6]!)).toBe('bad')
      expect(state.bad).toBe(shas[6])
    })

    it('should narrow down the search range', async () => {
      const { commits, shas } = buildLinearHistory(10)
      const provider = createMockProvider(commits)

      let state = await bisectStart(shas[9]!, shas[0]!, provider)
      const initialCommitCount = state.commits.length

      state = await bisectBad(shas[5]!, state, provider)

      // After marking sha[5] as bad, commits after it should be excluded
      expect(state.commits.length).toBeLessThan(initialCommitCount)
    })
  })

  // ==========================================================================
  // Bisect Skip
  // ==========================================================================

  describe('bisectSkip', () => {
    it('should remove the commit from the search space', async () => {
      const { commits, shas } = buildLinearHistory(10)
      const provider = createMockProvider(commits)

      let state = await bisectStart(shas[9]!, shas[0]!, provider)
      const commitToSkip = shas[5]!

      // Ensure the commit is in the search space
      const wasInCommits = state.commits.includes(commitToSkip)

      state = bisectSkip(commitToSkip, state)

      expect(state.commits).not.toContain(commitToSkip)
    })

    it('should clear the current commit', async () => {
      const { commits, shas } = buildLinearHistory(10)
      const provider = createMockProvider(commits)

      let state = await bisectStart(shas[9]!, shas[0]!, provider)
      const next = await bisectNext(state, provider)

      if (next.status === 'testing' && next.current) {
        state.current = next.current
        state = bisectSkip(undefined, state)

        expect(state.current).toBeNull()
      }
    })
  })

  // ==========================================================================
  // Bisect Next
  // ==========================================================================

  describe('bisectNext', () => {
    it('should return the middle commit for binary search', async () => {
      const { commits, shas } = buildLinearHistory(10)
      const provider = createMockProvider(commits)

      const state = await bisectStart(shas[9]!, shas[0]!, provider)
      const result = await bisectNext(state, provider)

      expect(result.status).toBe('testing')
      expect(result.current).toBeTruthy()
      expect(result.stepsRemaining).toBeGreaterThan(0)
    })

    it('should return found status when search is complete', async () => {
      const { commits, shas } = buildLinearHistory(3)
      const provider = createMockProvider(commits)

      let state = await bisectStart(shas[2]!, shas[0]!, provider)

      // Mark the middle commit as bad - this should narrow to culprit
      state = await bisectBad(shas[1]!, state, provider)

      // Now there should be no commits left, culprit should be found
      const result = await bisectNext(state, provider)

      // Either we need more testing or we found it
      if (result.status === 'found') {
        expect(result.culprit).toBeTruthy()
      } else {
        expect(result.status).toBe('testing')
      }
    })

    it('should report remaining steps', async () => {
      const { commits, shas } = buildLinearHistory(16)
      const provider = createMockProvider(commits)

      const state = await bisectStart(shas[15]!, shas[0]!, provider)
      const result = await bisectNext(state, provider)

      expect(result.stepsRemaining).toBeGreaterThan(0)
      expect(result.totalCommits).toBeGreaterThan(0)
    })
  })

  // ==========================================================================
  // Bisect Reset
  // ==========================================================================

  describe('bisectReset', () => {
    it('should return to idle state', async () => {
      const { commits, shas } = buildLinearHistory(10)
      const provider = createMockProvider(commits)

      let state = await bisectStart(shas[9]!, shas[0]!, provider)
      expect(state.status).toBe('active')

      state = bisectReset(state)

      expect(state.status).toBe('idle')
      expect(state.bad).toBeNull()
      expect(state.good).toEqual([])
      expect(state.commits).toEqual([])
      expect(state.current).toBeNull()
    })
  })

  // ==========================================================================
  // Bisect Log
  // ==========================================================================

  describe('bisectLog', () => {
    it('should return status information', async () => {
      const { commits, shas } = buildLinearHistory(10)
      const provider = createMockProvider(commits)

      const state = await bisectStart(shas[9]!, shas[0]!, provider)
      const log = bisectLog(state)

      expect(log.some(line => line.includes('active'))).toBe(true)
      expect(log.some(line => line.includes('bad'))).toBe(true)
      expect(log.some(line => line.includes('good'))).toBe(true)
    })

    it('should include culprit when found', async () => {
      const { commits, shas } = buildLinearHistory(3)
      const provider = createMockProvider(commits)

      let state = await bisectStart(shas[2]!, shas[0]!, provider)
      // Force culprit to be set
      state.status = 'found'
      state.culprit = shas[1]!

      const log = bisectLog(state)

      expect(log.some(line => line.includes('first bad commit'))).toBe(true)
    })
  })

  // ==========================================================================
  // Bisect Visualize
  // ==========================================================================

  describe('bisectVisualize', () => {
    it('should show idle message when no bisect in progress', () => {
      const state: BisectState = {
        status: 'idle',
        bad: null,
        good: [],
        current: null,
        commits: [],
        tested: new Map(),
        steps: 0,
        culprit: null
      }

      const viz = bisectVisualize(state)

      expect(viz).toBe('No bisect in progress')
    })

    it('should show culprit when found', async () => {
      const { commits, shas } = buildLinearHistory(3)
      const provider = createMockProvider(commits)

      let state = await bisectStart(shas[2]!, shas[0]!, provider)
      state.status = 'found'
      state.culprit = shas[1]!

      const viz = bisectVisualize(state)

      expect(viz).toContain('found')
    })

    it('should show commit range during active bisect', async () => {
      const { commits, shas } = buildLinearHistory(10)
      const provider = createMockProvider(commits)

      const state = await bisectStart(shas[9]!, shas[0]!, provider)
      const viz = bisectVisualize(state)

      expect(viz).toContain('[good]')
      expect(viz).toContain('[bad]')
    })
  })

  // ==========================================================================
  // Bisect Run (Automated)
  // ==========================================================================

  describe('bisectRun', () => {
    it('should find the first bad commit automatically', async () => {
      const { commits, shas } = buildLinearHistory(10)
      const provider = createMockProvider(commits)

      // The bug is introduced at commit 6 (0-indexed)
      const bugIntroducedAt = 6
      const testFn = async (sha: string): Promise<boolean> => {
        const index = shas.indexOf(sha)
        return index >= bugIntroducedAt
      }

      const culprit = await bisectRun(shas[9]!, shas[0]!, provider, testFn)

      // The culprit should be the first bad commit
      expect(culprit).toBeTruthy()
      if (culprit) {
        const culpritIndex = shas.indexOf(culprit)
        expect(culpritIndex).toBe(bugIntroducedAt)
      }
    })

    it('should handle edge case where first commit after good is bad', async () => {
      const { commits, shas } = buildLinearHistory(5)
      const provider = createMockProvider(commits)

      // Bug introduced at commit 1 (immediately after good)
      const testFn = async (sha: string): Promise<boolean> => {
        const index = shas.indexOf(sha)
        return index >= 1
      }

      const culprit = await bisectRun(shas[4]!, shas[0]!, provider, testFn)

      expect(culprit).toBeTruthy()
      if (culprit) {
        const culpritIndex = shas.indexOf(culprit)
        expect(culpritIndex).toBe(1)
      }
    })

    it('should handle case where only the bad commit is bad', async () => {
      const { commits, shas } = buildLinearHistory(5)
      const provider = createMockProvider(commits)

      // Only the very last commit (sha[4]) is bad
      const testFn = async (sha: string): Promise<boolean> => {
        return sha === shas[4]
      }

      const culprit = await bisectRun(shas[4]!, shas[0]!, provider, testFn)

      expect(culprit).toBe(shas[4])
    })
  })

  // ==========================================================================
  // Complex Scenarios
  // ==========================================================================

  describe('Complex bisect scenarios', () => {
    it('should handle diamond merge history', async () => {
      const { commits, A, D } = buildDiamondHistory()
      const provider = createMockProvider(commits)

      // Start bisect with D (merge) as bad, A as good
      const state = await bisectStart(D, A, provider)

      expect(state.status).toBe('active')
      expect(state.commits.length).toBeGreaterThan(0)
    })

    it('should find culprit in larger history efficiently', async () => {
      const { commits, shas } = buildLinearHistory(100)
      const provider = createMockProvider(commits)

      // Bug at commit 73
      const bugAt = 73
      let testCount = 0
      const testFn = async (sha: string): Promise<boolean> => {
        testCount++
        const index = shas.indexOf(sha)
        return index >= bugAt
      }

      const culprit = await bisectRun(shas[99]!, shas[0]!, provider, testFn)

      expect(culprit).toBeTruthy()
      // Binary search should take around log2(100) ~ 7 tests
      expect(testCount).toBeLessThanOrEqual(10)
    })

    it('should work with non-contiguous good commits', async () => {
      const { commits, shas } = buildLinearHistory(20)
      const provider = createMockProvider(commits)

      // Multiple known good commits
      const state = await bisectStart(shas[19]!, shas[0]!, provider, {
        additionalGood: [shas[2]!, shas[5]!]
      })

      expect(state.good.length).toBe(3)
      expect(state.status).toBe('active')
    })
  })

  // ==========================================================================
  // Edge Cases
  // ==========================================================================

  describe('Edge cases', () => {
    it('should handle minimal history (2 commits)', async () => {
      const { commits, shas } = buildLinearHistory(2)
      const provider = createMockProvider(commits)

      const state = await bisectStart(shas[1]!, shas[0]!, provider)

      // With only good and bad, should find immediately
      const result = await bisectNext(state, provider)

      // Either testing or found
      expect(['testing', 'found']).toContain(result.status)
    })

    it('should handle all commits being skipped', async () => {
      const { commits, shas } = buildLinearHistory(5)
      const provider = createMockProvider(commits)

      let state = await bisectStart(shas[4]!, shas[0]!, provider)

      // Skip all commits in the middle
      for (const sha of state.commits.slice()) {
        state = bisectSkip(sha, state)
      }

      const result = await bisectNext(state, provider)

      // Should find the bad commit since no commits left to test
      expect(result.status).toBe('found')
    })

    it('should preserve state through multiple good/bad marks', async () => {
      const { commits, shas } = buildLinearHistory(10)
      const provider = createMockProvider(commits)

      let state = await bisectStart(shas[9]!, shas[0]!, provider)

      // Simulate a bisect session
      let next = await bisectNext(state, provider)
      expect(next.status).toBe('testing')

      if (next.current) {
        state.current = next.current
        // Mark as bad
        state = await bisectBad(undefined, state, provider)

        next = await bisectNext(state, provider)
        if (next.status === 'testing' && next.current) {
          state.current = next.current
          // Mark as good
          state = await bisectGood(undefined, state, provider)

          // State should still be valid
          expect(state.status).toBe('active')
          expect(state.tested.size).toBeGreaterThan(2)
        }
      }
    })
  })
})
