/**
 * gitx stash command - Stash working directory changes
 */
import type { CommandContext } from '../index';
export interface StashEntry {
    ref: string;
    sha: string;
    shortSha: string;
    message: string;
    branch: string;
    date: Date;
}
export interface StashPushResult {
    success: boolean;
    stashRef: string;
    message: string;
}
export interface StashApplyResult {
    success: boolean;
    appliedRef: string;
    conflicts?: string[];
}
export interface StashDropResult {
    success: boolean;
    droppedRef: string;
    droppedSha?: string;
}
export interface StashShowResult {
    ref: string;
    files: Array<{
        path: string;
        status: string;
    }>;
}
export interface StashPushOptions {
    message?: string;
    keepIndex?: boolean;
    includeUntracked?: boolean;
    all?: boolean;
    pathspec?: string[];
}
export interface StashApplyOptions {
    ref?: string;
    index?: boolean;
}
/**
 * Get the number of stashed entries
 */
export declare function getStashCount(repoPath: string): Promise<number>;
/**
 * Push changes to the stash
 */
export declare function stashPush(repoPath: string, options?: StashPushOptions): Promise<StashPushResult>;
/**
 * List all stashed entries
 */
export declare function stashList(repoPath: string): Promise<StashEntry[]>;
/**
 * Apply a stashed entry
 */
export declare function stashApply(repoPath: string, options?: StashApplyOptions): Promise<StashApplyResult>;
/**
 * Pop a stashed entry (apply and remove)
 */
export declare function stashPop(repoPath: string, options?: StashApplyOptions): Promise<StashApplyResult>;
/**
 * Drop a stashed entry
 */
export declare function stashDrop(repoPath: string, ref?: string): Promise<StashDropResult>;
/**
 * Show contents of a stashed entry
 */
export declare function stashShow(repoPath: string, ref?: string): Promise<StashShowResult>;
/**
 * Clear all stashed entries
 */
export declare function stashClear(repoPath: string): Promise<void>;
/**
 * CLI command handler for stash
 */
export declare function stashCommand(ctx: CommandContext): Promise<void>;
//# sourceMappingURL=stash.d.ts.map