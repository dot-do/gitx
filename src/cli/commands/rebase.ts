/**
 * gitx rebase command
 *
 * RED phase stub - This file contains type definitions and function stubs
 * that will be implemented in the GREEN phase.
 */

import type { CommandContext } from '../index'

// ============================================================================
// Types
// ============================================================================

/**
 * Options for rebase operations
 */
export interface RebaseOptions {
  /** Enable interactive rebase mode */
  interactive?: boolean
  /** Pre-defined todo list for interactive rebase */
  todoList?: string
  /** Automatically reorder fixup/squash commits */
  autosquash?: boolean
  /** Keep the same merge base */
  keepBase?: boolean
  /** Force rebase even when fast-forward is possible */
  noFastForward?: boolean
  /** Preserve merge commits during rebase */
  rebaseMerges?: boolean
  /** Quiet mode - suppress output */
  quiet?: boolean
}

/**
 * Options for --onto rebase
 */
export interface RebaseOntoOptions {
  /** The new base commit */
  onto: string
  /** The upstream branch (commits after this will be replayed) */
  upstream: string
  /** Optional branch to rebase (defaults to current branch) */
  branch?: string
}

/**
 * Result of a rebase operation
 */
export interface RebaseResult {
  /** Whether the operation succeeded */
  success: boolean
  /** Status of the rebase */
  status: 'rebased' | 'already-up-to-date' | 'conflicted' | 'paused'
  /** New HEAD after rebase */
  newHead?: string
  /** Target commit SHA for --onto */
  onto?: string
  /** Whether interactive mode was used */
  interactive?: boolean
  /** Generated todo list for interactive rebase */
  todoList?: string
  /** List of rebased commits */
  rebasedCommits?: Array<{ sha: string; message: string }>
  /** List of dropped commits (for interactive rebase) */
  droppedCommits?: string[]
  /** SHA where rebase paused (for edit action) */
  pausedAt?: string
  /** List of conflicted files */
  conflicts?: string[]
  /** Number of preserved merge commits */
  preservedMerges?: number
  /** Rebase statistics */
  stats?: {
    commitsRebased: number
  }
}

/**
 * Result of skip operation
 */
export interface SkipResult {
  /** Whether the operation succeeded */
  success: boolean
  /** SHA of the skipped commit */
  skippedCommit?: string
  /** Remaining commits to rebase */
  remainingCommits?: string[]
}

/**
 * Result of continue operation
 */
export interface ContinueResult {
  /** Whether the operation succeeded */
  success: boolean
  /** Final status after continue */
  status?: 'rebased' | 'conflicted' | 'paused'
  /** Commit SHA created during continue */
  commitSha?: string
}

/**
 * Result of abort operation
 */
export interface AbortResult {
  /** Whether the operation succeeded */
  success: boolean
}

/**
 * Status of an in-progress rebase
 */
export interface RebaseStatus {
  /** Whether a rebase is currently in progress */
  inProgress: boolean
  /** Current commit being rebased */
  currentCommit?: string
  /** Number of remaining commits */
  remainingCommits?: number
  /** The target (onto) commit */
  onto?: string
  /** List of unresolved conflicts */
  unresolvedConflicts?: string[]
}

// ============================================================================
// Stub Implementations
// ============================================================================

/**
 * CLI command handler for rebase
 * @throws Error - Not implemented
 */
export async function rebaseCommand(_ctx: CommandContext): Promise<void> {
  throw new Error('rebaseCommand not implemented')
}

/**
 * Rebase current branch onto upstream
 * @throws Error - Not implemented
 */
export async function rebaseBranch(
  _repoPath: string,
  _upstream: string,
  _options?: RebaseOptions
): Promise<RebaseResult> {
  throw new Error('rebaseBranch not implemented')
}

/**
 * Rebase with --onto option
 * @throws Error - Not implemented
 */
export async function rebaseOnto(
  _repoPath: string,
  _options: RebaseOntoOptions
): Promise<RebaseResult> {
  throw new Error('rebaseOnto not implemented')
}

/**
 * Check if rebase is possible
 * @throws Error - Not implemented
 */
export async function canRebase(
  _repoPath: string,
  _upstream: string
): Promise<boolean> {
  throw new Error('canRebase not implemented')
}

/**
 * Get current rebase status
 * @throws Error - Not implemented
 */
export async function getRebaseStatus(_repoPath: string): Promise<RebaseStatus> {
  throw new Error('getRebaseStatus not implemented')
}

/**
 * Abort in-progress rebase
 * @throws Error - Not implemented
 */
export async function abortRebase(_repoPath: string): Promise<AbortResult> {
  throw new Error('abortRebase not implemented')
}

/**
 * Continue rebase after resolving conflicts
 * @throws Error - Not implemented
 */
export async function continueRebase(_repoPath: string): Promise<ContinueResult> {
  throw new Error('continueRebase not implemented')
}

/**
 * Skip current commit and continue rebase
 * @throws Error - Not implemented
 */
export async function skipRebase(_repoPath: string): Promise<SkipResult> {
  throw new Error('skipRebase not implemented')
}
