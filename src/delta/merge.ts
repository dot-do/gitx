/**
 * @fileoverview Delta merge: three-way log merge.
 *
 * Finds the common ancestor version between two branches,
 * computes both sets of changes, detects conflicts,
 * and produces a merged log.
 *
 * @module delta/merge
 */

import type { RefLogEntry, RefState } from './ref-log'
import { RefLog } from './ref-log'
import type { DeltaBranch } from './branch'

// ============================================================================
// Types
// ============================================================================

/** A conflict where both branches modified the same ref differently. */
export type MergeConflict =
  | { kind: 'divergent'; ref_name: string; base_sha: string | undefined; ours_sha: string; theirs_sha: string }
  | { kind: 'delete-update'; ref_name: string; base_sha: string; deleted_by: 'ours' | 'theirs'; kept_sha: string }

/** Result of a three-way merge. */
export interface MergeResult {
  /** Whether the merge completed without conflicts */
  success: boolean
  /** Merged state (only refs without conflicts) */
  merged: Map<string, RefState>
  /** Conflicts that need manual resolution */
  conflicts: MergeConflict[]
  /** The common ancestor version */
  baseVersion: number
}

// ============================================================================
// Merge Logic
// ============================================================================

/**
 * Compute changes made by a set of log entries relative to a base state.
 * Returns a map of ref_name -> final new_sha (or '' for deletion).
 */
export function computeChanges(entries: RefLogEntry[]): Map<string, string> {
  const changes = new Map<string, string>()
  for (const entry of entries) {
    changes.set(entry.ref_name, entry.new_sha)
  }
  return changes
}

/**
 * Find the common ancestor version between two branches.
 * Both branches must share the same parent log.
 * The common ancestor is the minimum of both base versions.
 */
export function findCommonAncestor(ours: DeltaBranch, theirs: DeltaBranch): number {
  return Math.min(ours.info.baseVersion, theirs.info.baseVersion)
}

/**
 * Perform a three-way merge of two branches.
 *
 * Algorithm:
 * 1. Find common ancestor version
 * 2. Get base state at ancestor
 * 3. Compute changes from each branch
 * 4. For each changed ref:
 *    - If only one branch changed it: accept that change
 *    - If both changed it to the same value: accept (no conflict)
 *    - If both changed it to different values: conflict
 */
export function threeWayMerge(
  parentLog: RefLog,
  ours: DeltaBranch,
  theirs: DeltaBranch,
): MergeResult {
  const baseVersion = findCommonAncestor(ours, theirs)

  // Compute base state at ancestor
  const baseEntries = parentLog.snapshot(baseVersion)
  const tempLog = new RefLog(null, '__merge_temp__')
  tempLog.loadEntries(baseEntries)
  const baseState = tempLog.replayState()

  // Compute changes from each branch
  const oursChanges = computeChanges([...ours.getBranchEntries()])
  const theirsChanges = computeChanges([...theirs.getBranchEntries()])

  // Start with base state
  const merged = new Map<string, RefState>(baseState)
  const conflicts: MergeConflict[] = []

  // All refs touched by either branch
  const allRefs = new Set([...oursChanges.keys(), ...theirsChanges.keys()])

  for (const ref of allRefs) {
    const oursChanged = oursChanges.has(ref)
    const theirsChanged = theirsChanges.has(ref)
    const baseSha = baseState.get(ref)?.sha

    if (oursChanged && theirsChanged) {
      const oursSha = oursChanges.get(ref)!
      const theirsSha = theirsChanges.get(ref)!

      if (oursSha === theirsSha) {
        // Both made same change - no conflict
        if (oursSha === '') {
          merged.delete(ref)
        } else {
          merged.set(ref, { ref_name: ref, sha: oursSha, version: 0 })
        }
      } else if (oursSha === '' || theirsSha === '') {
        // One side deleted, the other updated → delete-update conflict
        conflicts.push({
          kind: 'delete-update',
          ref_name: ref,
          base_sha: baseSha!,
          deleted_by: oursSha === '' ? 'ours' : 'theirs',
          kept_sha: oursSha === '' ? theirsSha : oursSha,
        })
      } else {
        // Both sides modified to different values → divergent conflict
        conflicts.push({
          kind: 'divergent',
          ref_name: ref,
          base_sha: baseSha,
          ours_sha: oursSha,
          theirs_sha: theirsSha,
        })
      }
    } else if (oursChanged) {
      const oursSha = oursChanges.get(ref)!
      if (oursSha === '') {
        merged.delete(ref)
      } else {
        merged.set(ref, { ref_name: ref, sha: oursSha, version: 0 })
      }
    } else if (theirsChanged) {
      const theirsSha = theirsChanges.get(ref)!
      if (theirsSha === '') {
        merged.delete(ref)
      } else {
        merged.set(ref, { ref_name: ref, sha: theirsSha, version: 0 })
      }
    }
  }

  return {
    success: conflicts.length === 0,
    merged,
    conflicts,
    baseVersion,
  }
}

/**
 * Fast-forward merge: when one branch has no changes,
 * just adopt the other branch's state.
 */
export function canFastForward(ours: DeltaBranch, theirs: DeltaBranch): 'ours' | 'theirs' | false {
  if (ours.getBranchEntries().length === 0) return 'theirs'
  if (theirs.getBranchEntries().length === 0) return 'ours'
  return false
}

/** Options for applying a merge result. */
export interface ApplyMergeOptions {
  /** Timestamp for the merge entries (default: Date.now()) */
  timestamp?: number
  /** If true, only apply non-conflicting changes (default: false) */
  skipConflicts?: boolean
}

/** Resolution for a single conflict. */
export interface ConflictResolution {
  /** The ref name being resolved */
  ref_name: string
  /** The chosen SHA (or '' to delete) */
  resolved_sha: string
}

/**
 * Apply a successful merge result to a target RefLog.
 *
 * Takes the merged state from threeWayMerge and creates new RefLog entries
 * that transition from the target's current state to the merged state.
 *
 * @param target - The RefLog to apply the merge to
 * @param mergeResult - The result from threeWayMerge
 * @param options - Options for the apply operation
 * @returns Array of created RefLogEntry objects
 * @throws Error if merge has unresolved conflicts and skipConflicts is false
 */
export function applyMergeResult(
  target: RefLog,
  mergeResult: MergeResult,
  options: ApplyMergeOptions = {},
): RefLogEntry[] {
  const { timestamp = Date.now(), skipConflicts = false } = options

  if (!mergeResult.success && !skipConflicts) {
    throw new Error(
      `Cannot apply merge with ${mergeResult.conflicts.length} unresolved conflicts. ` +
      'Resolve conflicts first or set skipConflicts: true.',
    )
  }

  const entries: RefLogEntry[] = []
  const currentState = target.replayState()

  // Apply each merged ref state
  for (const [ref_name, refState] of mergeResult.merged) {
    const currentSha = currentState.get(ref_name)?.sha ?? ''

    // Skip if no change needed
    if (currentSha === refState.sha) continue

    const entry = target.append(ref_name, currentSha, refState.sha, timestamp)
    entries.push(entry)
  }

  // Handle deletions: refs that exist in current state but not in merged state
  for (const [ref_name, refState] of currentState) {
    if (!mergeResult.merged.has(ref_name)) {
      // This ref was deleted in the merge
      const entry = target.append(ref_name, refState.sha, '', timestamp)
      entries.push(entry)
    }
  }

  return entries
}

/**
 * Resolve conflicts and apply the merge result.
 *
 * @param target - The RefLog to apply the merge to
 * @param mergeResult - The result from threeWayMerge
 * @param resolutions - Resolutions for each conflict
 * @param options - Options for the apply operation
 * @returns Array of created RefLogEntry objects
 * @throws Error if not all conflicts are resolved
 */
export function resolveAndApplyMerge(
  target: RefLog,
  mergeResult: MergeResult,
  resolutions: ConflictResolution[],
  options: ApplyMergeOptions = {},
): RefLogEntry[] {
  const { timestamp = Date.now() } = options

  // Verify all conflicts are resolved
  const conflictRefs = new Set(mergeResult.conflicts.map(c => c.ref_name))
  const resolvedRefs = new Set(resolutions.map(r => r.ref_name))

  const unresolvedConflicts = [...conflictRefs].filter(ref => !resolvedRefs.has(ref))
  if (unresolvedConflicts.length > 0) {
    throw new Error(
      `Unresolved conflicts for refs: ${unresolvedConflicts.join(', ')}`,
    )
  }

  // Create a new merged state including resolutions
  const resolvedMerged = new Map(mergeResult.merged)
  for (const resolution of resolutions) {
    if (resolution.resolved_sha === '') {
      resolvedMerged.delete(resolution.ref_name)
    } else {
      resolvedMerged.set(resolution.ref_name, {
        ref_name: resolution.ref_name,
        sha: resolution.resolved_sha,
        version: 0, // Will be set by the append
      })
    }
  }

  // Apply the resolved merge
  const resolvedResult: MergeResult = {
    success: true,
    merged: resolvedMerged,
    conflicts: [],
    baseVersion: mergeResult.baseVersion,
  }

  return applyMergeResult(target, resolvedResult, { timestamp })
}

/**
 * Create a merge commit entry that records the merge in the log.
 *
 * This is useful for tracking merge operations in the transaction history.
 * The merge entry uses a special ref format: refs/merge/{branch1}+{branch2}
 *
 * @param target - The RefLog to record the merge in
 * @param oursBranchName - Name of the first branch
 * @param theirsBranchName - Name of the second branch
 * @param mergeCommitSha - SHA of the merge commit (optional)
 * @param timestamp - Timestamp for the entry
 * @returns The created RefLogEntry
 */
export function recordMerge(
  target: RefLog,
  oursBranchName: string,
  theirsBranchName: string,
  mergeCommitSha: string,
  timestamp: number = Date.now(),
): RefLogEntry {
  const mergeRef = `refs/merge/${oursBranchName}+${theirsBranchName}`
  return target.append(mergeRef, '', mergeCommitSha, timestamp)
}
