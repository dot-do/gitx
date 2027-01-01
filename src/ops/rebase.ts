/**
 * @fileoverview Git Rebase Implementation
 *
 * Provides functionality for rebasing commits onto a new base, including
 * cherry-picking individual commits and handling conflicts during the rebase.
 *
 * ## Overview
 *
 * Git rebase works by:
 * 1. Finding commits to replay (from common ancestor to branch tip)
 * 2. Cherry-picking each commit onto the new base
 * 3. Handling conflicts when they occur
 * 4. Creating new commits with updated parent pointers
 *
 * ## Supported Features
 *
 * - Basic rebase (onto another branch/commit)
 * - Cherry-pick individual commits
 * - Conflict detection and resolution
 * - Rebase state persistence for multi-step resolution
 * - Abort and continue operations
 *
 * ## Usage Example
 *
 * ```typescript
 * import { rebase, cherryPick, rebaseContinue, rebaseAbort } from './ops/rebase'
 *
 * // Rebase feature branch onto main
 * const result = await rebase(store, mainSha, featureBranchSha)
 *
 * if (result.status === 'conflicted') {
 *   // Resolve conflicts, then continue
 *   await rebaseContinue(store, { resolvedTree: resolvedTreeSha })
 * }
 *
 * // Or abort if needed
 * await rebaseAbort(store)
 * ```
 *
 * @module ops/rebase
 */

import type { Author } from '../types/objects'
import type { BasicObjectStore as ObjectStore, CommitProvider } from '../types/storage'
import { findCommonAncestor, topologicalSort } from './commit-traversal'
import { mergeContent, MergeConflict, isBinaryFile } from './merge'
import { createCommit, CommitOptions, getCurrentTimezone } from './commit'
import { buildTreeFromIndex, IndexEntry } from './tree-builder'

// ============================================================================
// Types
// ============================================================================

/**
 * Status of a rebase operation.
 *
 * @description
 * - `completed`: Rebase finished successfully, all commits replayed
 * - `conflicted`: Rebase paused due to conflict, needs resolution
 * - `in-progress`: Rebase started but not yet finished
 * - `aborted`: Rebase was cancelled and changes rolled back
 * - `up-to-date`: Branch is already up-to-date with target
 * - `fast-forward`: Branch was fast-forwarded (no rebase needed)
 */
export type RebaseStatus =
  | 'completed'
  | 'conflicted'
  | 'in-progress'
  | 'aborted'
  | 'up-to-date'
  | 'fast-forward'

/**
 * Result of a cherry-pick operation.
 *
 * @interface CherryPickResult
 */
export interface CherryPickResult {
  /** Whether the cherry-pick succeeded without conflicts */
  success: boolean
  /** SHA of the new commit if successful */
  commitSha?: string
  /** SHA of the resulting tree */
  treeSha?: string
  /** Conflicts if cherry-pick failed */
  conflicts?: MergeConflict[]
  /** Original commit that was cherry-picked */
  originalSha: string
  /** Error message if failed */
  error?: string
}

/**
 * Persistent state of an in-progress rebase operation.
 *
 * @description
 * When a rebase results in conflicts, this state is persisted to allow
 * the user to resolve conflicts and continue the rebase in a separate
 * operation.
 *
 * @interface RebaseState
 */
export interface RebaseState {
  /** SHA of the commit we're rebasing onto */
  onto: string
  /** Original HEAD before rebase started */
  origHead: string
  /** Original branch ref (e.g., 'refs/heads/feature') if rebasing a branch */
  origBranch?: string
  /** List of commit SHAs to be replayed, in order (oldest first) */
  commitsToReplay: string[]
  /** Index of the current commit being replayed (0-based) */
  currentIndex: number
  /** SHAs of commits already successfully replayed */
  completedCommits: string[]
  /** Mapping from original commit SHA to new commit SHA */
  commitMapping: Record<string, string>
  /** Current conflicts if any */
  currentConflicts?: MergeConflict[]
  /** Current working tree SHA (partially merged) */
  currentTreeSha?: string
  /** Author override for commits */
  author?: Author
  /** Committer override for commits */
  committer?: Author
  /** Whether to preserve original commit timestamps */
  preserveTimestamps?: boolean
}

/**
 * Options for rebase operations.
 *
 * @interface RebaseOptions
 */
export interface RebaseOptions {
  /** Author information for new commits */
  author?: Author
  /** Committer information for new commits */
  committer?: Author
  /** Preserve original commit timestamps (default: false) */
  preserveTimestamps?: boolean
  /** Strategy for handling conflicts: 'ours' or 'theirs' (default: stop on conflict) */
  conflictStrategy?: 'ours' | 'theirs'
  /** Allow rebasing when already up-to-date (default: false) */
  allowEmpty?: boolean
  /** The branch ref being rebased (for updating after completion) */
  branchRef?: string
}

/**
 * Result of a rebase operation.
 *
 * @interface RebaseResult
 */
export interface RebaseResult {
  /** Status of the rebase */
  status: RebaseStatus
  /** SHA of the new HEAD after rebase (if completed) */
  newHead?: string
  /** Mapping from original commit SHA to new commit SHA */
  commitMapping?: Record<string, string>
  /** Number of commits successfully replayed */
  commitsReplayed: number
  /** Total number of commits to replay */
  totalCommits: number
  /** Conflicts if status is 'conflicted' */
  conflicts?: MergeConflict[]
  /** Current commit being processed (if conflicted) */
  currentCommit?: string
  /** Error message if failed */
  error?: string
}

/**
 * Options for continuing a rebase after conflict resolution.
 *
 * @interface ContinueOptions
 */
export interface ContinueOptions {
  /** SHA of the resolved tree */
  resolvedTree?: string
  /** Override the commit message */
  message?: string
  /** Skip the current commit */
  skip?: boolean
}

/**
 * Storage interface for rebase operations.
 *
 * @description
 * Extends the basic ObjectStore with methods needed for rebase operations,
 * including ref management and rebase state persistence.
 */
export interface RebaseStorage extends ObjectStore, CommitProvider {
  /** Get a ref value */
  getRef(refName: string): Promise<string | null>
  /** Set a ref value */
  setRef(refName: string, sha: string): Promise<void>
  /** Read the current rebase state */
  readRebaseState(): Promise<RebaseState | null>
  /** Write rebase state */
  writeRebaseState(state: RebaseState): Promise<void>
  /** Delete rebase state */
  deleteRebaseState(): Promise<void>
  /** Get a tree object - overrides CommitProvider.getTree with a simpler return type for internal use */
  getTreeEntries(sha: string): Promise<{ entries: Array<{ mode: string; name: string; sha: string }> } | null>
  /** Get blob content */
  getBlob(sha: string): Promise<Uint8Array | null>
}

// ============================================================================
// Internal Helpers
// ============================================================================

/**
 * Get commits between two points in history (exclusive of base, inclusive of tip).
 * Returns commits in topological order (oldest first).
 */
async function getCommitsToReplay(
  provider: CommitProvider,
  base: string,
  tip: string
): Promise<string[]> {
  const commits: string[] = []
  const visited = new Set<string>()
  const baseAncestors = new Set<string>()

  // First, collect all ancestors of base (including base itself)
  const baseQueue = [base]
  while (baseQueue.length > 0) {
    const sha = baseQueue.shift()!
    if (baseAncestors.has(sha)) continue
    baseAncestors.add(sha)

    const commit = await provider.getCommit(sha)
    if (commit) {
      for (const parent of commit.parents) {
        baseQueue.push(parent)
      }
    }
  }

  // Now collect commits reachable from tip but not in baseAncestors
  const tipQueue = [tip]
  while (tipQueue.length > 0) {
    const sha = tipQueue.shift()!
    if (visited.has(sha) || baseAncestors.has(sha)) continue
    visited.add(sha)

    commits.push(sha)

    const commit = await provider.getCommit(sha)
    if (commit) {
      for (const parent of commit.parents) {
        if (!visited.has(parent) && !baseAncestors.has(parent)) {
          tipQueue.push(parent)
        }
      }
    }
  }

  // Sort topologically (oldest first for replay)
  const sorted = await topologicalSort(provider, commits)
  return sorted.reverse()
}

/**
 * Get all tree entries recursively as a flat map.
 */
async function getTreeEntriesFlat(
  storage: RebaseStorage,
  treeSha: string,
  prefix: string = ''
): Promise<Map<string, { mode: string; sha: string }>> {
  const entries = new Map<string, { mode: string; sha: string }>()
  const tree = await storage.getTreeEntries(treeSha)

  if (!tree) return entries

  for (const entry of tree.entries) {
    const fullPath = prefix ? `${prefix}/${entry.name}` : entry.name

    if (entry.mode === '040000' || entry.mode === '40000') {
      // Directory - recurse
      const subEntries = await getTreeEntriesFlat(storage, entry.sha, fullPath)
      for (const [subPath, subEntry] of subEntries) {
        entries.set(subPath, subEntry)
      }
    } else {
      entries.set(fullPath, { mode: entry.mode, sha: entry.sha })
    }
  }

  return entries
}

/**
 * Perform a three-way merge for cherry-pick.
 * Base is the parent of the commit being cherry-picked.
 * Ours is the current tree we're picking onto.
 * Theirs is the commit tree being cherry-picked.
 */
async function cherryPickMerge(
  storage: RebaseStorage,
  baseTreeSha: string,
  oursTreeSha: string,
  theirsTreeSha: string
): Promise<{ treeSha: string; conflicts: MergeConflict[] }> {
  // Get all entries from each tree
  const baseEntries = await getTreeEntriesFlat(storage, baseTreeSha)
  const oursEntries = await getTreeEntriesFlat(storage, oursTreeSha)
  const theirsEntries = await getTreeEntriesFlat(storage, theirsTreeSha)

  // Collect all paths
  const allPaths = new Set<string>()
  for (const path of baseEntries.keys()) allPaths.add(path)
  for (const path of oursEntries.keys()) allPaths.add(path)
  for (const path of theirsEntries.keys()) allPaths.add(path)

  const conflicts: MergeConflict[] = []
  const mergedEntries: IndexEntry[] = []

  for (const path of allPaths) {
    const baseEntry = baseEntries.get(path)
    const oursEntry = oursEntries.get(path)
    const theirsEntry = theirsEntries.get(path)

    // Cherry-pick logic: apply the diff from base->theirs onto ours
    // If theirs didn't change from base, keep ours
    // If ours didn't change from base (and exists), take theirs changes
    // If both changed differently, conflict

    const baseMode = baseEntry?.mode
    const baseSha = baseEntry?.sha
    const oursMode = oursEntry?.mode
    const oursSha = oursEntry?.sha
    const theirsMode = theirsEntry?.mode
    const theirsSha = theirsEntry?.sha

    // Case 1: File same in all three (or same in base and theirs)
    if (theirsSha === baseSha) {
      // No change in the commit being cherry-picked, keep ours
      if (oursEntry) {
        mergedEntries.push({
          path,
          mode: oursMode!,
          sha: oursSha!,
          flags: 0,
          size: 0,
          mtime: 0,
          ctime: 0
        })
      }
      // If ours doesn't have it, it stays deleted
      continue
    }

    // Case 2: File added in theirs (not in base)
    if (!baseEntry && theirsEntry) {
      if (!oursEntry) {
        // Added in theirs, not in ours - take theirs
        mergedEntries.push({
          path,
          mode: theirsMode!,
          sha: theirsSha!,
          flags: 0,
          size: 0,
          mtime: 0,
          ctime: 0
        })
      } else if (oursSha === theirsSha) {
        // Both added same content
        mergedEntries.push({
          path,
          mode: oursMode!,
          sha: oursSha!,
          flags: 0,
          size: 0,
          mtime: 0,
          ctime: 0
        })
      } else {
        // Add-add conflict
        const conflict: MergeConflict = { type: 'add-add', path }
        if (oursSha) conflict.oursSha = oursSha
        if (theirsSha) conflict.theirsSha = theirsSha
        if (oursMode) conflict.oursMode = oursMode
        if (theirsMode) conflict.theirsMode = theirsMode
        conflicts.push(conflict)
        // Include ours in merged tree for now
        mergedEntries.push({
          path,
          mode: oursMode!,
          sha: oursSha!,
          flags: 0,
          size: 0,
          mtime: 0,
          ctime: 0
        })
      }
      continue
    }

    // Case 3: File deleted in theirs (was in base)
    if (baseEntry && !theirsEntry) {
      if (!oursEntry || oursSha === baseSha) {
        // Either ours also deleted it, or ours unchanged - accept deletion
        continue
      } else {
        // Delete-modify conflict (we modified, they deleted)
        const conflict: MergeConflict = { type: 'delete-modify', path }
        if (baseSha) conflict.baseSha = baseSha
        if (oursSha) conflict.oursSha = oursSha
        if (baseMode) conflict.baseMode = baseMode
        if (oursMode) conflict.oursMode = oursMode
        conflicts.push(conflict)
        // Keep ours for now
        mergedEntries.push({
          path,
          mode: oursMode!,
          sha: oursSha!,
          flags: 0,
          size: 0,
          mtime: 0,
          ctime: 0
        })
      }
      continue
    }

    // Case 4: File modified in theirs
    if (baseEntry && theirsEntry) {
      if (!oursEntry) {
        // We deleted, they modified - modify-delete conflict
        const conflict: MergeConflict = { type: 'modify-delete', path }
        if (baseSha) conflict.baseSha = baseSha
        if (theirsSha) conflict.theirsSha = theirsSha
        if (baseMode) conflict.baseMode = baseMode
        if (theirsMode) conflict.theirsMode = theirsMode
        conflicts.push(conflict)
        continue
      }

      if (oursSha === baseSha) {
        // Ours unchanged, take theirs
        mergedEntries.push({
          path,
          mode: theirsMode!,
          sha: theirsSha!,
          flags: 0,
          size: 0,
          mtime: 0,
          ctime: 0
        })
        continue
      }

      if (oursSha === theirsSha) {
        // Both made same change
        mergedEntries.push({
          path,
          mode: oursMode!,
          sha: oursSha!,
          flags: 0,
          size: 0,
          mtime: 0,
          ctime: 0
        })
        continue
      }

      // Both modified differently - try content merge
      const baseContent = await storage.getBlob(baseSha!)
      const oursContent = await storage.getBlob(oursSha!)
      const theirsContent = await storage.getBlob(theirsSha!)

      if (!baseContent || !oursContent || !theirsContent) {
        // Can't read content, report as conflict
        const conflict: MergeConflict = { type: 'content', path }
        if (baseSha) conflict.baseSha = baseSha
        if (oursSha) conflict.oursSha = oursSha
        if (theirsSha) conflict.theirsSha = theirsSha
        if (baseMode) conflict.baseMode = baseMode
        if (oursMode) conflict.oursMode = oursMode
        if (theirsMode) conflict.theirsMode = theirsMode
        conflicts.push(conflict)
        mergedEntries.push({
          path,
          mode: oursMode!,
          sha: oursSha!,
          flags: 0,
          size: 0,
          mtime: 0,
          ctime: 0
        })
        continue
      }

      // Check for binary files
      if (isBinaryFile(baseContent) || isBinaryFile(oursContent) || isBinaryFile(theirsContent)) {
        const conflict: MergeConflict = { type: 'content', path }
        if (baseSha) conflict.baseSha = baseSha
        if (oursSha) conflict.oursSha = oursSha
        if (theirsSha) conflict.theirsSha = theirsSha
        if (baseMode) conflict.baseMode = baseMode
        if (oursMode) conflict.oursMode = oursMode
        if (theirsMode) conflict.theirsMode = theirsMode
        conflicts.push(conflict)
        mergedEntries.push({
          path,
          mode: oursMode!,
          sha: oursSha!,
          flags: 0,
          size: 0,
          mtime: 0,
          ctime: 0
        })
        continue
      }

      // Try three-way merge
      const mergeResult = mergeContent(baseContent, oursContent, theirsContent)

      if (mergeResult.hasConflicts) {
        const conflict: MergeConflict = { type: 'content', path }
        if (baseSha) conflict.baseSha = baseSha
        if (oursSha) conflict.oursSha = oursSha
        if (theirsSha) conflict.theirsSha = theirsSha
        if (baseMode) conflict.baseMode = baseMode
        if (oursMode) conflict.oursMode = oursMode
        if (theirsMode) conflict.theirsMode = theirsMode
        conflict.conflictedContent = mergeResult.merged
        conflict.markers = mergeResult.markers
        conflicts.push(conflict)
      }

      // Store merged content
      const mergedSha = await storage.storeObject('blob', mergeResult.merged)
      mergedEntries.push({
        path,
        mode: oursMode!,
        sha: mergedSha,
        flags: 0,
        size: 0,
        mtime: 0,
        ctime: 0
      })
    }
  }

  // Build the merged tree
  const treeResult = await buildTreeFromIndex(storage, mergedEntries)

  return {
    treeSha: treeResult.sha,
    conflicts
  }
}

// ============================================================================
// Public API
// ============================================================================

/**
 * Cherry-pick a single commit onto a new base.
 *
 * @description
 * Takes a commit and applies its changes onto a target commit. This is the
 * core operation used by rebase. The result is a new commit with the same
 * changes but a different parent.
 *
 * @param storage - The storage interface for reading/writing objects
 * @param commitSha - SHA of the commit to cherry-pick
 * @param ontoSha - SHA of the commit to apply changes onto
 * @param options - Optional configuration
 *
 * @returns Cherry-pick result with new commit SHA or conflicts
 *
 * @example
 * ```typescript
 * const result = await cherryPick(storage, 'abc123', 'def456')
 * if (result.success) {
 *   console.log('Cherry-picked to:', result.commitSha)
 * } else {
 *   console.log('Conflicts:', result.conflicts)
 * }
 * ```
 */
export async function cherryPick(
  storage: RebaseStorage,
  commitSha: string,
  ontoSha: string,
  options: RebaseOptions = {}
): Promise<CherryPickResult> {
  // Get the commit being cherry-picked
  const commit = await storage.getCommit(commitSha)
  if (!commit) {
    return {
      success: false,
      originalSha: commitSha,
      error: `Commit not found: ${commitSha}`
    }
  }

  // Get the onto commit
  const ontoCommit = await storage.getCommit(ontoSha)
  if (!ontoCommit) {
    return {
      success: false,
      originalSha: commitSha,
      error: `Target commit not found: ${ontoSha}`
    }
  }

  // Get the parent of the commit being cherry-picked (base for merge)
  // For a commit with no parents (root), the base tree is empty
  let baseTreeSha: string
  if (commit.parents.length > 0) {
    const parentCommit = await storage.getCommit(commit.parents[0]!)
    if (!parentCommit) {
      return {
        success: false,
        originalSha: commitSha,
        error: `Parent commit not found: ${commit.parents[0]}`
      }
    }
    baseTreeSha = parentCommit.tree
  } else {
    // Empty tree SHA (special case for root commits)
    baseTreeSha = await storage.storeObject('tree', new Uint8Array(0))
  }

  // Perform three-way merge
  const mergeResult = await cherryPickMerge(
    storage,
    baseTreeSha,
    ontoCommit.tree,
    commit.tree
  )

  // Handle conflicts based on strategy
  if (mergeResult.conflicts.length > 0) {
    if (options.conflictStrategy === 'ours') {
      // Keep current tree, ignore conflicts
    } else if (options.conflictStrategy === 'theirs') {
      // This would require re-merging with theirs preference
      // For now, treat as conflict
      return {
        success: false,
        originalSha: commitSha,
        treeSha: mergeResult.treeSha,
        conflicts: mergeResult.conflicts
      }
    } else {
      // Stop on conflict
      return {
        success: false,
        originalSha: commitSha,
        treeSha: mergeResult.treeSha,
        conflicts: mergeResult.conflicts
      }
    }
  }

  // Prepare author/committer
  const author = options.preserveTimestamps
    ? commit.author
    : options.author || {
        ...commit.author,
        timestamp: Math.floor(Date.now() / 1000),
        timezone: getCurrentTimezone()
      }

  const committer = options.committer || {
    name: commit.committer.name,
    email: commit.committer.email,
    timestamp: Math.floor(Date.now() / 1000),
    timezone: getCurrentTimezone()
  }

  // Create new commit
  const commitOptions: CommitOptions = {
    tree: mergeResult.treeSha,
    parents: [ontoSha],
    author,
    committer,
    message: commit.message,
    allowEmpty: true
  }

  const result = await createCommit(storage, commitOptions)

  return {
    success: true,
    commitSha: result.sha,
    treeSha: mergeResult.treeSha,
    originalSha: commitSha
  }
}

/**
 * Rebase a branch onto another commit.
 *
 * @description
 * Replays all commits from the branch (since diverging from the target)
 * onto the target commit. Creates new commits with the same changes but
 * different parent pointers.
 *
 * If conflicts occur, the rebase pauses and state is saved. Use
 * {@link rebaseContinue} or {@link rebaseAbort} to proceed.
 *
 * @param storage - The storage interface
 * @param onto - SHA of the commit to rebase onto
 * @param branch - SHA of the branch tip to rebase
 * @param options - Configuration options
 *
 * @returns Rebase result with status and commit mapping
 *
 * @throws {Error} When a rebase is already in progress
 *
 * @example
 * ```typescript
 * // Rebase feature onto main
 * const result = await rebase(storage, mainSha, featureSha)
 *
 * if (result.status === 'completed') {
 *   console.log('Rebased successfully')
 *   console.log('New HEAD:', result.newHead)
 * } else if (result.status === 'conflicted') {
 *   console.log('Resolve conflicts and continue')
 * }
 * ```
 */
export async function rebase(
  storage: RebaseStorage,
  onto: string,
  branch: string,
  options: RebaseOptions = {}
): Promise<RebaseResult> {
  // Check if rebase already in progress
  const existingState = await storage.readRebaseState()
  if (existingState) {
    return {
      status: 'in-progress',
      commitsReplayed: existingState.completedCommits.length,
      totalCommits: existingState.commitsToReplay.length,
      error: 'Rebase already in progress. Use rebaseContinue or rebaseAbort.'
    }
  }

  // Check if onto and branch are the same
  if (onto === branch) {
    return {
      status: 'up-to-date',
      commitsReplayed: 0,
      totalCommits: 0,
      newHead: onto,
      commitMapping: {}
    }
  }

  // Find merge base
  const mergeBase = await findCommonAncestor(storage, onto, branch)

  if (mergeBase === null) {
    return {
      status: 'completed',
      commitsReplayed: 0,
      totalCommits: 0,
      error: 'No common ancestor found between commits'
    }
  }

  // If branch is ancestor of onto, already up-to-date
  if (mergeBase === branch) {
    return {
      status: 'up-to-date',
      commitsReplayed: 0,
      totalCommits: 0,
      newHead: onto,
      commitMapping: {}
    }
  }

  // If onto is ancestor of branch, this is a fast-forward scenario
  // but we still rebase (create new commits)

  // Get commits to replay
  const commitsToReplay = await getCommitsToReplay(
    storage,
    Array.isArray(mergeBase) ? mergeBase[0]! : mergeBase,
    branch
  )

  if (commitsToReplay.length === 0) {
    return {
      status: 'up-to-date',
      commitsReplayed: 0,
      totalCommits: 0,
      newHead: onto,
      commitMapping: {}
    }
  }

  // Initialize rebase state
  const state: RebaseState = {
    onto,
    origHead: branch,
    commitsToReplay,
    currentIndex: 0,
    completedCommits: [],
    commitMapping: {}
  }
  if (options.branchRef) state.origBranch = options.branchRef
  if (options.author) state.author = options.author
  if (options.committer) state.committer = options.committer
  if (options.preserveTimestamps !== undefined) state.preserveTimestamps = options.preserveTimestamps

  // Start replaying commits
  let currentBase = onto
  const commitMapping: Record<string, string> = {}

  for (let i = 0; i < commitsToReplay.length; i++) {
    const commitSha = commitsToReplay[i]!
    state.currentIndex = i

    const cherryPickOptions: RebaseOptions = {}
    if (options.author) cherryPickOptions.author = options.author
    if (options.committer) cherryPickOptions.committer = options.committer
    if (options.preserveTimestamps !== undefined) cherryPickOptions.preserveTimestamps = options.preserveTimestamps
    if (options.conflictStrategy) cherryPickOptions.conflictStrategy = options.conflictStrategy

    const result = await cherryPick(storage, commitSha, currentBase, cherryPickOptions)

    if (!result.success) {
      // Conflict - save state and return
      if (result.conflicts) state.currentConflicts = result.conflicts
      if (result.treeSha) state.currentTreeSha = result.treeSha
      await storage.writeRebaseState(state)

      const conflictResult: RebaseResult = {
        status: 'conflicted',
        commitsReplayed: i,
        totalCommits: commitsToReplay.length,
        currentCommit: commitSha,
        commitMapping
      }
      if (result.conflicts) conflictResult.conflicts = result.conflicts
      return conflictResult
    }

    // Success - update state
    commitMapping[commitSha] = result.commitSha!
    state.commitMapping[commitSha] = result.commitSha!
    state.completedCommits.push(commitSha)
    currentBase = result.commitSha!
  }

  // All commits replayed successfully
  return {
    status: 'completed',
    newHead: currentBase,
    commitsReplayed: commitsToReplay.length,
    totalCommits: commitsToReplay.length,
    commitMapping
  }
}

/**
 * Continue a rebase after resolving conflicts.
 *
 * @description
 * After conflicts have been resolved (by providing a resolved tree),
 * this function continues the rebase from where it left off.
 *
 * @param storage - The storage interface
 * @param options - Continue options including resolved tree
 *
 * @returns Rebase result
 *
 * @throws {Error} When no rebase is in progress
 *
 * @example
 * ```typescript
 * // After resolving conflicts manually
 * const result = await rebaseContinue(storage, {
 *   resolvedTree: resolvedTreeSha
 * })
 * ```
 */
export async function rebaseContinue(
  storage: RebaseStorage,
  options: ContinueOptions = {}
): Promise<RebaseResult> {
  // Get current rebase state
  const state = await storage.readRebaseState()
  if (!state) {
    return {
      status: 'aborted',
      commitsReplayed: 0,
      totalCommits: 0,
      error: 'No rebase in progress'
    }
  }

  const currentCommitSha = state.commitsToReplay[state.currentIndex]
  if (!currentCommitSha) {
    await storage.deleteRebaseState()
    return {
      status: 'completed',
      commitsReplayed: state.completedCommits.length,
      totalCommits: state.commitsToReplay.length,
      commitMapping: state.commitMapping
    }
  }

  // Handle skip option
  if (options.skip) {
    state.currentIndex++
    delete state.currentConflicts
    delete state.currentTreeSha

    if (state.currentIndex >= state.commitsToReplay.length) {
      // All done
      const lastCompleted = state.completedCommits[state.completedCommits.length - 1]
      await storage.deleteRebaseState()
      const completedResult: RebaseResult = {
        status: 'completed',
        commitsReplayed: state.completedCommits.length,
        totalCommits: state.commitsToReplay.length,
        commitMapping: state.commitMapping
      }
      if (lastCompleted) completedResult.newHead = lastCompleted
      return completedResult
    }

    // Continue with remaining commits
    await storage.writeRebaseState(state)
    return rebaseContinueInternal(storage, state)
  }

  // Get the current commit
  const commit = await storage.getCommit(currentCommitSha)
  if (!commit) {
    return {
      status: 'aborted',
      commitsReplayed: state.completedCommits.length,
      totalCommits: state.commitsToReplay.length,
      error: `Commit not found: ${currentCommitSha}`
    }
  }

  // Use resolved tree or current tree
  const treeSha = options.resolvedTree || state.currentTreeSha
  if (!treeSha) {
    const conflictResult: RebaseResult = {
      status: 'conflicted',
      commitsReplayed: state.completedCommits.length,
      totalCommits: state.commitsToReplay.length,
      currentCommit: currentCommitSha,
      error: 'No resolved tree provided'
    }
    if (state.currentConflicts) conflictResult.conflicts = state.currentConflicts
    return conflictResult
  }

  // Get the current base (last completed commit or onto)
  const currentBase =
    state.completedCommits.length > 0
      ? state.commitMapping[state.completedCommits[state.completedCommits.length - 1]!]!
      : state.onto

  // Prepare author/committer
  const author = state.preserveTimestamps
    ? commit.author
    : state.author || {
        ...commit.author,
        timestamp: Math.floor(Date.now() / 1000),
        timezone: getCurrentTimezone()
      }

  const committer = state.committer || {
    name: commit.committer.name,
    email: commit.committer.email,
    timestamp: Math.floor(Date.now() / 1000),
    timezone: getCurrentTimezone()
  }

  // Create new commit with resolved tree
  const commitOptions: CommitOptions = {
    tree: treeSha,
    parents: [currentBase],
    author,
    committer,
    message: options.message || commit.message,
    allowEmpty: true
  }

  const result = await createCommit(storage, commitOptions)

  // Update state
  state.commitMapping[currentCommitSha] = result.sha
  state.completedCommits.push(currentCommitSha)
  state.currentIndex++
  delete state.currentConflicts
  delete state.currentTreeSha

  // Check if done
  if (state.currentIndex >= state.commitsToReplay.length) {
    await storage.deleteRebaseState()
    return {
      status: 'completed',
      newHead: result.sha,
      commitsReplayed: state.completedCommits.length,
      totalCommits: state.commitsToReplay.length,
      commitMapping: state.commitMapping
    }
  }

  // Continue with remaining commits
  await storage.writeRebaseState(state)
  return rebaseContinueInternal(storage, state, result.sha)
}

/**
 * Internal helper to continue rebase from a given state.
 */
async function rebaseContinueInternal(
  storage: RebaseStorage,
  state: RebaseState,
  currentBase?: string
): Promise<RebaseResult> {
  let base = currentBase ||
    (state.completedCommits.length > 0
      ? state.commitMapping[state.completedCommits[state.completedCommits.length - 1]!]!
      : state.onto)

  for (let i = state.currentIndex; i < state.commitsToReplay.length; i++) {
    const commitSha = state.commitsToReplay[i]!
    state.currentIndex = i

    const cherryPickOptions: RebaseOptions = {}
    if (state.author) cherryPickOptions.author = state.author
    if (state.committer) cherryPickOptions.committer = state.committer
    if (state.preserveTimestamps !== undefined) cherryPickOptions.preserveTimestamps = state.preserveTimestamps

    const result = await cherryPick(storage, commitSha, base, cherryPickOptions)

    if (!result.success) {
      // Conflict - save state and return
      if (result.conflicts) state.currentConflicts = result.conflicts
      if (result.treeSha) state.currentTreeSha = result.treeSha
      await storage.writeRebaseState(state)

      const conflictResult: RebaseResult = {
        status: 'conflicted',
        commitsReplayed: state.completedCommits.length,
        totalCommits: state.commitsToReplay.length,
        currentCommit: commitSha,
        commitMapping: state.commitMapping
      }
      if (result.conflicts) conflictResult.conflicts = result.conflicts
      return conflictResult
    }

    // Success - update state
    state.commitMapping[commitSha] = result.commitSha!
    state.completedCommits.push(commitSha)
    base = result.commitSha!
  }

  // All commits replayed successfully
  await storage.deleteRebaseState()

  return {
    status: 'completed',
    newHead: base,
    commitsReplayed: state.commitsToReplay.length,
    totalCommits: state.commitsToReplay.length,
    commitMapping: state.commitMapping
  }
}

/**
 * Abort an in-progress rebase.
 *
 * @description
 * Cancels the current rebase and restores the repository to its state
 * before the rebase began. All partially applied commits are discarded.
 *
 * @param storage - The storage interface
 *
 * @returns Rebase result with aborted status
 *
 * @example
 * ```typescript
 * const result = await rebaseAbort(storage)
 * if (result.status === 'aborted') {
 *   console.log('Rebase aborted, restored to', result.newHead)
 * }
 * ```
 */
export async function rebaseAbort(
  storage: RebaseStorage
): Promise<RebaseResult> {
  // Get current rebase state
  const state = await storage.readRebaseState()
  if (!state) {
    return {
      status: 'aborted',
      commitsReplayed: 0,
      totalCommits: 0,
      error: 'No rebase in progress'
    }
  }

  // Restore original HEAD
  await storage.setRef('HEAD', state.origHead)

  // Restore branch ref if it was set
  if (state.origBranch) {
    await storage.setRef(state.origBranch, state.origHead)
  }

  // Clear rebase state
  await storage.deleteRebaseState()

  return {
    status: 'aborted',
    newHead: state.origHead,
    commitsReplayed: 0,
    totalCommits: state.commitsToReplay.length
  }
}

/**
 * Check if a rebase is currently in progress.
 *
 * @param storage - The storage interface
 * @returns True if a rebase is in progress
 */
export async function isRebaseInProgress(
  storage: RebaseStorage
): Promise<boolean> {
  const state = await storage.readRebaseState()
  return state !== null
}

/**
 * Get the current rebase state if a rebase is in progress.
 *
 * @param storage - The storage interface
 * @returns The rebase state, or null if no rebase in progress
 */
export async function getRebaseState(
  storage: RebaseStorage
): Promise<RebaseState | null> {
  return storage.readRebaseState()
}
