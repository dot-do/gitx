/**
 * @fileoverview gitx reset command
 *
 * This module implements the `gitx reset` command which resets the current
 * HEAD to a specified state. It supports:
 * - --soft: moves HEAD only, keeps staging and working tree
 * - --mixed: moves HEAD and resets staging area (default)
 * - --hard: moves HEAD, resets staging area and working tree
 * - --keep: reset keeping local changes when safe
 * - --merge: reset during merge
 * - Unstaging specific files with pathspec
 *
 * @module cli/commands/reset
 */
import type { CommandContext } from '../index';
/**
 * Options for the reset command.
 */
export interface ResetOptions {
    /** Soft reset: move HEAD only, keep staging and working tree */
    soft?: boolean;
    /** Mixed reset: move HEAD and reset staging area (default) */
    mixed?: boolean;
    /** Hard reset: move HEAD, reset staging area and working tree */
    hard?: boolean;
    /** Keep reset: reset but keep local changes when safe */
    keep?: boolean;
    /** Merge reset: reset during merge */
    merge?: boolean;
    /** Quiet mode: suppress output */
    quiet?: boolean;
    /** Target commit or ref to reset to */
    commit?: string;
    /** Files to unstage (pathspec) */
    pathspec?: string[];
}
/**
 * Result of a reset operation.
 */
export interface ResetResult {
    /** Whether the reset succeeded */
    success: boolean;
    /** New HEAD position (SHA) */
    newHead?: string;
    /** Files that were unstaged */
    unstaged?: string[];
    /** Error message if failed */
    error?: string;
}
/**
 * Status information about a reset operation.
 */
export interface ResetStatus {
    /** Current HEAD SHA */
    currentHead: string;
    /** Target SHA */
    targetHead: string;
    /** Files that would be affected */
    affectedFiles: string[];
    /** Mode of reset */
    mode: 'soft' | 'mixed' | 'hard' | 'keep' | 'merge';
}
/**
 * Handler for the gitx reset command.
 *
 * @param ctx - Command context with cwd, args, options
 * @throws Error if not in a git repository or invalid arguments
 */
export declare function resetCommand(ctx: CommandContext): Promise<void>;
/**
 * Reset HEAD to the specified commit, keeping staging area and working tree.
 *
 * @param cwd - Working directory (repository root)
 * @param commit - Commit SHA or ref to reset to
 * @returns ResetResult
 */
export declare function resetSoft(cwd: string, commit: string): Promise<ResetResult>;
/**
 * Reset HEAD and staging area to the specified commit, keeping working tree.
 *
 * @param cwd - Working directory (repository root)
 * @param commit - Commit SHA or ref to reset to
 * @returns ResetResult
 */
export declare function resetMixed(cwd: string, commit: string): Promise<ResetResult>;
/**
 * Reset HEAD, staging area, and working tree to the specified commit.
 *
 * @param cwd - Working directory (repository root)
 * @param commit - Commit SHA or ref to reset to
 * @returns ResetResult
 */
export declare function resetHard(cwd: string, commit: string): Promise<ResetResult>;
/**
 * Reset HEAD keeping local changes when safe.
 *
 * @param cwd - Working directory (repository root)
 * @param commit - Commit SHA or ref to reset to
 * @returns ResetResult
 */
export declare function resetKeep(cwd: string, commit: string): Promise<ResetResult>;
/**
 * Reset during a merge operation.
 *
 * @param cwd - Working directory (repository root)
 * @param commit - Commit SHA or ref to reset to
 * @returns ResetResult
 */
export declare function resetMerge(cwd: string, commit: string): Promise<ResetResult>;
/**
 * Reset HEAD to the current commit (useful for unstaging).
 *
 * @param cwd - Working directory (repository root)
 * @returns ResetResult
 */
export declare function resetHead(cwd: string): Promise<ResetResult>;
/**
 * Unstage specific files.
 *
 * @param cwd - Working directory (repository root)
 * @param files - Files to unstage
 * @param options - Options including target commit
 * @returns ResetResult
 */
export declare function unstageFiles(cwd: string, files: string[], options?: {
    commit?: string;
}): Promise<ResetResult>;
/**
 * Get status information about what a reset would do.
 *
 * @param cwd - Working directory (repository root)
 * @param commit - Target commit
 * @param mode - Reset mode
 * @returns ResetStatus
 */
export declare function getResetStatus(cwd: string, commit: string, mode?: 'soft' | 'mixed' | 'hard' | 'keep' | 'merge'): Promise<ResetStatus>;
//# sourceMappingURL=reset.d.ts.map