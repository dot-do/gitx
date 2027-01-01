/**
 * @fileoverview Git Bisect Implementation
 *
 * Provides binary search functionality for finding the commit that introduced
 * a bug or change in a Git repository. This implements the core bisect algorithm
 * used by `git bisect`.
 *
 * ## How Bisect Works
 *
 * Git bisect performs a binary search through commit history to find the commit
 * that introduced a bug:
 *
 * 1. Mark a commit as "bad" (contains the bug)
 * 2. Mark a commit as "good" (doesn't contain the bug)
 * 3. Bisect calculates the commits between good and bad
 * 4. Binary search picks the middle commit
 * 5. User tests and marks as good/bad
 * 6. Repeat until the culprit is found
 *
 * ## Usage Example
 *
 * ```typescript
 * import { bisectStart, bisectGood, bisectBad, bisectNext, bisectReset } from './ops/bisect'
 *
 * // Start bisect session
 * const state = await bisectStart(badSha, goodSha, provider)
 *
 * // Get the first commit to test
 * let next = await bisectNext(state, provider)
 *
 * while (next.status === 'testing') {
 *   // Test the commit at next.current
 *   const isBuggy = await runTests(next.current)
 *
 *   if (isBuggy) {
 *     state = await bisectBad(next.current, state, provider)
 *   } else {
 *     state = await bisectGood(next.current, state, provider)
 *   }
 *
 *   next = await bisectNext(state, provider)
 * }
 *
 * if (next.status === 'found') {
 *   console.log('First bad commit:', next.culprit)
 * }
 *
 * // Clean up
 * bisectReset(state)
 * ```
 *
 * @module ops/bisect
 */

import type { CommitProvider } from '../types/storage'
import { assertValidSha } from '../types/objects'
import { getCommitsBetween, isAncestor } from './commit-traversal'

/**
 * Status of a bisect operation.
 *
 * - `idle`: No bisect in progress
 * - `active`: Bisect is active, waiting for test results
 * - `found`: First bad commit has been identified
 */
export type BisectStatus = 'idle' | 'active' | 'found'

/**
 * State of an ongoing bisect session.
 *
 * @interface BisectState
 *
 * @example
 * ```typescript
 * // Typical state during active bisect
 * const state: BisectState = {
 *   status: 'active',
 *   bad: 'abc123...',           // Known bad commit
 *   good: ['def456...'],        // Known good commits
 *   current: 'ghi789...',       // Currently being tested
 *   commits: ['...', '...'],    // Remaining candidates
 *   tested: new Map([...]),     // Already tested commits
 *   steps: 5                    // Estimated steps remaining
 * }
 * ```
 */
export interface BisectState {
  /** Current status of the bisect session */
  status: BisectStatus

  /** The known bad commit SHA */
  bad: string | null

  /** Array of known good commit SHAs */
  good: string[]

  /** The commit currently being tested (or null if not yet started) */
  current: string | null

  /** List of commits still to be tested (sorted from good to bad) */
  commits: string[]

  /** Map of tested commits: SHA -> 'good' | 'bad' */
  tested: Map<string, 'good' | 'bad'>

  /** Estimated number of steps remaining */
  steps: number

  /** The first bad commit (set when status is 'found') */
  culprit: string | null
}

/**
 * Result of calling bisectNext.
 *
 * @interface BisectNextResult
 */
export interface BisectNextResult {
  /** Current status after the operation */
  status: 'testing' | 'found' | 'error'

  /** The commit to test (when status is 'testing') */
  current: string | null

  /** The first bad commit (when status is 'found') */
  culprit: string | null

  /** Estimated steps remaining */
  stepsRemaining: number

  /** Total commits in the search range */
  totalCommits: number

  /** Error message (when status is 'error') */
  error?: string
}

/**
 * Options for starting a bisect session.
 *
 * @interface BisectStartOptions
 */
export interface BisectStartOptions {
  /**
   * Additional good commits to include.
   * Useful when you know multiple commits are good.
   */
  additionalGood?: string[]

  /**
   * Skip commits that match these patterns.
   * Useful for skipping untestable commits (e.g., broken builds).
   */
  skip?: string[]
}

/**
 * Creates an empty bisect state.
 *
 * @returns A new empty BisectState
 * @internal
 */
function createEmptyState(): BisectState {
  return {
    status: 'idle',
    bad: null,
    good: [],
    current: null,
    commits: [],
    tested: new Map(),
    steps: 0,
    culprit: null
  }
}

/**
 * Calculates the estimated number of bisect steps for N commits.
 *
 * Binary search is O(log2(n)), so we use log2(n) rounded up.
 *
 * @param n - Number of commits to search
 * @returns Estimated number of steps
 * @internal
 */
function estimateSteps(n: number): number {
  if (n <= 1) return 0
  return Math.ceil(Math.log2(n))
}

/**
 * Gets the commits between good and bad, sorted for binary search.
 *
 * @param bad - The bad commit SHA
 * @param goodCommits - Array of good commit SHAs
 * @param provider - The commit provider
 * @returns Array of commit SHAs to search through (excluding good, including bad)
 * @internal
 */
async function getBisectCommits(
  bad: string,
  goodCommits: string[],
  provider: CommitProvider
): Promise<string[]> {
  // Collect all commits between good and bad
  // We need commits reachable from bad but not reachable from any good commit
  const allCommits = new Set<string>()

  for (const good of goodCommits) {
    const commits = await getCommitsBetween(provider, good, bad)
    for (const sha of commits) {
      allCommits.add(sha)
    }
  }

  // Convert to array and sort topologically (oldest first for bisect)
  // For binary search, we want commits in order from good to bad
  const commitsArray = Array.from(allCommits)

  // Sort by distance from bad (we want to test middle first)
  // For simplicity, we'll just use the list as-is since getCommitsBetween
  // returns commits from end (bad) walking back to start (good)
  return commitsArray
}

/**
 * Finds the middle commit for binary search.
 *
 * @param commits - Array of commits to search
 * @returns The index of the middle commit
 * @internal
 */
function findMiddleIndex(commits: string[]): number {
  if (commits.length === 0) return -1
  return Math.floor(commits.length / 2)
}

/**
 * Start a new bisect session.
 *
 * Initializes the bisect state with a known bad commit and a known good commit,
 * then calculates the commits that need to be tested.
 *
 * @param bad - SHA of a commit known to be bad (contains the bug)
 * @param good - SHA of a commit known to be good (doesn't contain the bug)
 * @param provider - CommitProvider for accessing commit data
 * @param options - Optional configuration
 * @returns The initialized BisectState
 *
 * @throws Error if bad or good SHAs are invalid
 * @throws Error if good is not an ancestor of bad
 *
 * @example
 * ```typescript
 * // Start bisect with HEAD as bad and v1.0.0 as good
 * const state = await bisectStart(headSha, v1Sha, provider)
 * console.log(`Bisecting: ${state.commits.length} commits, ~${state.steps} steps`)
 * ```
 */
export async function bisectStart(
  bad: string,
  good: string,
  provider: CommitProvider,
  options: BisectStartOptions = {}
): Promise<BisectState> {
  // Validate inputs
  assertValidSha(bad, 'bad commit')
  assertValidSha(good, 'good commit')

  // Validate additional good commits
  const allGood = [good, ...(options.additionalGood || [])]
  for (const g of allGood) {
    assertValidSha(g, 'good commit')
  }

  // Verify good is ancestor of bad
  const isAnc = await isAncestor(provider, good, bad)
  if (!isAnc) {
    throw new Error(
      `Good commit ${good.slice(0, 7)} is not an ancestor of bad commit ${bad.slice(0, 7)}`
    )
  }

  // Get the commits between good and bad
  const commits = await getBisectCommits(bad, allGood, provider)

  // Filter out any skipped commits
  const skip = new Set(options.skip || [])
  const filteredCommits = commits.filter(sha => !skip.has(sha))

  const state: BisectState = {
    status: 'active',
    bad,
    good: allGood,
    current: null,
    commits: filteredCommits,
    tested: new Map(),
    steps: estimateSteps(filteredCommits.length),
    culprit: null
  }

  // Mark the initial good/bad commits as tested
  state.tested.set(bad, 'bad')
  for (const g of allGood) {
    state.tested.set(g, 'good')
  }

  return state
}

/**
 * Mark a commit as good (doesn't contain the bug).
 *
 * Updates the bisect state to narrow down the search range.
 * If no SHA is provided, marks the current commit as good.
 *
 * @param sha - SHA of the commit to mark as good (defaults to current)
 * @param state - Current bisect state
 * @param provider - CommitProvider for accessing commit data
 * @returns Updated BisectState
 *
 * @throws Error if no commit to mark (neither sha nor current is set)
 * @throws Error if SHA is invalid
 *
 * @example
 * ```typescript
 * // Mark current commit as good
 * state = await bisectGood(undefined, state, provider)
 *
 * // Or mark a specific commit as good
 * state = await bisectGood('abc123...', state, provider)
 * ```
 */
export async function bisectGood(
  sha: string | undefined,
  state: BisectState,
  provider: CommitProvider
): Promise<BisectState> {
  const commitSha = sha ?? state.current
  if (!commitSha) {
    throw new Error('No commit to mark as good')
  }

  assertValidSha(commitSha, 'commit')

  // Mark as good
  state.tested.set(commitSha, 'good')
  state.good.push(commitSha)

  // Remove commits that are ancestors of (or equal to) the good commit
  // These can't be the first bad commit
  const newCommits: string[] = []
  for (const c of state.commits) {
    if (c === commitSha) {
      continue // Skip the good commit itself
    }
    // Check if this commit is an ancestor of the good commit
    const isAncestorOfGood = await isAncestor(provider, c, commitSha)
    if (!isAncestorOfGood) {
      newCommits.push(c)
    }
  }

  state.commits = newCommits
  state.steps = estimateSteps(newCommits.length)
  state.current = null

  return state
}

/**
 * Mark a commit as bad (contains the bug).
 *
 * Updates the bisect state to narrow down the search range.
 * If no SHA is provided, marks the current commit as bad.
 *
 * @param sha - SHA of the commit to mark as bad (defaults to current)
 * @param state - Current bisect state
 * @param provider - CommitProvider for accessing commit data
 * @returns Updated BisectState
 *
 * @throws Error if no commit to mark (neither sha nor current is set)
 * @throws Error if SHA is invalid
 *
 * @example
 * ```typescript
 * // Mark current commit as bad
 * state = await bisectBad(undefined, state, provider)
 *
 * // Or mark a specific commit as bad
 * state = await bisectBad('abc123...', state, provider)
 * ```
 */
export async function bisectBad(
  sha: string | undefined,
  state: BisectState,
  provider: CommitProvider
): Promise<BisectState> {
  const commitSha = sha ?? state.current
  if (!commitSha) {
    throw new Error('No commit to mark as bad')
  }

  assertValidSha(commitSha, 'commit')

  // Mark as bad
  state.tested.set(commitSha, 'bad')
  state.bad = commitSha

  // Remove commits that are NOT ancestors of the bad commit
  // Only ancestors of bad can be the first bad commit
  const newCommits: string[] = []
  for (const c of state.commits) {
    if (c === commitSha) {
      continue // Skip the bad commit itself
    }
    // Check if this commit is an ancestor of the bad commit
    const isAncestorOfBad = await isAncestor(provider, c, commitSha)
    if (isAncestorOfBad) {
      newCommits.push(c)
    }
  }

  state.commits = newCommits
  state.steps = estimateSteps(newCommits.length)
  state.current = null

  return state
}

/**
 * Skip a commit during bisect.
 *
 * Marks a commit as untestable and removes it from the search space.
 * Use this when a commit can't be tested (e.g., broken build).
 *
 * @param sha - SHA of the commit to skip (defaults to current)
 * @param state - Current bisect state
 * @returns Updated BisectState
 *
 * @throws Error if no commit to skip
 * @throws Error if SHA is invalid
 *
 * @example
 * ```typescript
 * // Skip the current commit (e.g., broken build)
 * state = bisectSkip(undefined, state)
 * ```
 */
export function bisectSkip(
  sha: string | undefined,
  state: BisectState
): BisectState {
  const commitSha = sha ?? state.current
  if (!commitSha) {
    throw new Error('No commit to skip')
  }

  assertValidSha(commitSha, 'commit')

  // Remove from commits list
  state.commits = state.commits.filter(c => c !== commitSha)
  state.steps = estimateSteps(state.commits.length)
  state.current = null

  return state
}

/**
 * Get the next commit to test in the bisect process.
 *
 * Uses binary search to select the middle commit, which minimizes
 * the number of tests needed to find the culprit.
 *
 * @param state - Current bisect state
 * @param provider - CommitProvider for accessing commit data
 * @returns BisectNextResult with the next commit to test or the culprit
 *
 * @example
 * ```typescript
 * const result = await bisectNext(state, provider)
 *
 * if (result.status === 'testing') {
 *   console.log(`Test commit: ${result.current}`)
 *   console.log(`${result.stepsRemaining} steps remaining`)
 * } else if (result.status === 'found') {
 *   console.log(`First bad commit: ${result.culprit}`)
 * }
 * ```
 */
export async function bisectNext(
  state: BisectState,
  _provider: CommitProvider
): Promise<BisectNextResult> {
  // Check if we've found the culprit
  if (state.commits.length === 0) {
    // No more commits to test - the bad commit is the culprit
    state.status = 'found'
    state.culprit = state.bad

    return {
      status: 'found',
      current: null,
      culprit: state.bad,
      stepsRemaining: 0,
      totalCommits: 0
    }
  }

  // Find the middle commit using binary search
  const middleIndex = findMiddleIndex(state.commits)

  if (middleIndex < 0) {
    return {
      status: 'error',
      current: null,
      culprit: null,
      stepsRemaining: 0,
      totalCommits: 0,
      error: 'No commits to test'
    }
  }

  const nextCommit = state.commits[middleIndex]
  if (!nextCommit) {
    return {
      status: 'error',
      current: null,
      culprit: null,
      stepsRemaining: 0,
      totalCommits: 0,
      error: 'Invalid commit index'
    }
  }

  state.current = nextCommit

  return {
    status: 'testing',
    current: nextCommit,
    culprit: null,
    stepsRemaining: state.steps,
    totalCommits: state.commits.length
  }
}

/**
 * Reset and end the bisect session.
 *
 * Clears all bisect state, returning to the idle state.
 * Call this when bisect is complete or to abort an in-progress bisect.
 *
 * @param state - Current bisect state
 * @returns Fresh BisectState in idle status
 *
 * @example
 * ```typescript
 * // After finding the culprit or to abort
 * state = bisectReset(state)
 * console.log(state.status) // 'idle'
 * ```
 */
export function bisectReset(_state: BisectState): BisectState {
  return createEmptyState()
}

/**
 * Get a log of the bisect session.
 *
 * Returns a human-readable summary of the bisect progress.
 *
 * @param state - Current bisect state
 * @returns Array of log entries
 *
 * @example
 * ```typescript
 * const log = bisectLog(state)
 * for (const entry of log) {
 *   console.log(entry)
 * }
 * // Output:
 * // "bad: abc123 - Initial bad commit"
 * // "good: def456 - Initial good commit"
 * // "bad: ghi789 - Marked bad"
 * ```
 */
export function bisectLog(state: BisectState): string[] {
  const log: string[] = []

  log.push(`Bisect status: ${state.status}`)

  if (state.bad) {
    log.push(`bad: ${state.bad.slice(0, 7)}`)
  }

  for (const g of state.good) {
    log.push(`good: ${g.slice(0, 7)}`)
  }

  if (state.current) {
    log.push(`testing: ${state.current.slice(0, 7)}`)
  }

  log.push(`commits remaining: ${state.commits.length}`)
  log.push(`estimated steps: ${state.steps}`)

  if (state.culprit) {
    log.push(`first bad commit: ${state.culprit.slice(0, 7)}`)
  }

  return log
}

/**
 * Visualize the bisect state.
 *
 * Returns a visual representation of the current bisect range.
 *
 * @param state - Current bisect state
 * @returns ASCII visualization string
 *
 * @example
 * ```typescript
 * console.log(bisectVisualize(state))
 * // Output:
 * // [good] o---o---*---o---o---o [bad]
 * //              current
 * ```
 */
export function bisectVisualize(state: BisectState): string {
  if (state.status === 'idle') {
    return 'No bisect in progress'
  }

  if (state.status === 'found') {
    return `First bad commit found: ${state.culprit?.slice(0, 7) || 'unknown'}`
  }

  const parts: string[] = ['[good]']
  const currentIndex = state.current
    ? state.commits.indexOf(state.current)
    : -1

  for (let i = 0; i < Math.min(state.commits.length, 20); i++) {
    if (i === currentIndex) {
      parts.push('*')
    } else {
      parts.push('o')
    }
    if (i < state.commits.length - 1) {
      parts.push('---')
    }
  }

  if (state.commits.length > 20) {
    parts.push('...')
  }

  parts.push('[bad]')

  let result = parts.join('')

  if (state.current && currentIndex >= 0) {
    const padding = 6 + currentIndex * 4 // "[good]" + "o---" * index
    result += '\n' + ' '.repeat(padding) + 'current'
  }

  return result
}

/**
 * Run an automated bisect using a test function.
 *
 * Automatically runs bisect to completion using the provided test function.
 * The test function should return true if the commit is bad (contains the bug).
 *
 * @param bad - SHA of a commit known to be bad
 * @param good - SHA of a commit known to be good
 * @param provider - CommitProvider for accessing commit data
 * @param testFn - Async function that tests a commit, returns true if bad
 * @returns The SHA of the first bad commit
 *
 * @example
 * ```typescript
 * // Automated bisect with a test function
 * const culprit = await bisectRun(badSha, goodSha, provider, async (sha) => {
 *   // Checkout the commit and run tests
 *   await checkout(sha)
 *   const result = await runTests()
 *   return result.failed
 * })
 *
 * console.log(`Bug introduced in: ${culprit}`)
 * ```
 */
export async function bisectRun(
  bad: string,
  good: string,
  provider: CommitProvider,
  testFn: (sha: string) => Promise<boolean>
): Promise<string | null> {
  let state = await bisectStart(bad, good, provider)

  while (state.status === 'active') {
    const next = await bisectNext(state, provider)

    if (next.status === 'found') {
      return next.culprit
    }

    if (next.status === 'error') {
      throw new Error(next.error || 'Bisect error')
    }

    if (!next.current) {
      throw new Error('No commit to test')
    }

    // Test the commit
    const isBad = await testFn(next.current)

    if (isBad) {
      state = await bisectBad(next.current, state, provider)
    } else {
      state = await bisectGood(next.current, state, provider)
    }
  }

  return state.culprit
}
