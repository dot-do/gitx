/**
 * @fileoverview Git Cherry-pick Command
 *
 * This module implements the `gitx cherry-pick` command which applies
 * changes from specific commits to the current branch.
 *
 * Features to implement:
 * - Cherry-pick single or multiple commits
 * - Conflict detection and handling
 * - --continue to resume after conflict resolution
 * - --abort to cancel in-progress cherry-pick
 * - --skip to skip current commit
 * - --no-commit (-n) to stage without committing
 * - -x to record original commit
 * - -m/--mainline for merge commits
 * - --allow-empty for empty commits
 *
 * @module cli/commands/cherry-pick
 */
import type { CommandContext } from '../index';
/**
 * Options for cherry-pick operation.
 */
export interface CherryPickOptions {
    /** Apply changes without committing */
    noCommit?: boolean;
    /** Record original commit in message */
    recordOrigin?: boolean;
    /** Edit the commit message */
    edit?: boolean;
    /** Custom commit message */
    message?: string;
    /** Mainline parent number for merge commits */
    mainline?: number;
    /** Allow empty commits */
    allowEmpty?: boolean;
    /** Fast-forward if possible */
    ff?: boolean;
}
/**
 * Result of a cherry-pick operation.
 */
export interface CherryPickResult {
    /** Whether the operation was successful */
    success: boolean;
    /** SHA of the new commit (if created) */
    newCommitSha?: string;
    /** Commit message used */
    message?: string;
    /** Whether changes were staged only (no commit) */
    staged?: boolean;
    /** Whether fast-forward was performed */
    fastForward?: boolean;
    /** List of conflicted files */
    conflicts?: string[];
    /** List of commits that were picked (for multi-commit) */
    pickedCommits?: string[];
}
/**
 * Status of an in-progress cherry-pick.
 */
export interface CherryPickStatus {
    /** Whether a cherry-pick is in progress */
    inProgress: boolean;
    /** SHA of the commit being cherry-picked */
    cherryPickHead?: string;
    /** List of unresolved conflict file paths */
    unresolvedConflicts: string[];
}
/**
 * Cherry-pick one or more commits.
 *
 * @param cwd - Working directory
 * @param commits - Commit SHA(s) or range to cherry-pick
 * @param options - Cherry-pick options
 * @returns Cherry-pick result
 */
export declare function cherryPick(_cwd: string, _commits: string | string[], _options?: CherryPickOptions): Promise<CherryPickResult>;
/**
 * Continue a cherry-pick after resolving conflicts.
 *
 * @param cwd - Working directory
 * @returns Cherry-pick result
 */
export declare function cherryPickContinue(_cwd: string): Promise<CherryPickResult>;
/**
 * Abort an in-progress cherry-pick.
 *
 * @param cwd - Working directory
 * @returns Result of abort operation
 */
export declare function cherryPickAbort(_cwd: string): Promise<{
    success: boolean;
}>;
/**
 * Get the status of an in-progress cherry-pick.
 *
 * @param cwd - Working directory
 * @returns Cherry-pick status
 */
export declare function getCherryPickStatus(_cwd: string): Promise<CherryPickStatus>;
/**
 * Command handler for `gitx cherry-pick`
 */
export declare function cherryPickCommand(context: CommandContext): Promise<void>;
//# sourceMappingURL=cherry-pick.d.ts.map