/**
 * @fileoverview Git Reflog Command
 *
 * This module implements the `gitx reflog` command which displays and manages
 * reference logs (reflogs). Reflogs record when the tips of branches and other
 * references were updated.
 *
 * Features include:
 * - Show reflog entries (default action)
 * - Show reflog for specific ref (HEAD, branch name)
 * - Delete specific reflog entries
 * - Expire/prune old reflog entries
 *
 * @module cli/commands/reflog
 *
 * @example
 * // Show HEAD reflog
 * gitx reflog
 *
 * // Show reflog for specific branch
 * gitx reflog refs/heads/main
 *
 * // Show with limit
 * gitx reflog -n 10
 *
 * // Expire old entries
 * gitx reflog expire --expire=90.days refs/heads/main
 */
import type { CommandContext } from '../index';
/**
 * Parsed reflog entry for display.
 */
export interface ReflogDisplayEntry {
    /** Index in the reflog (0 = most recent) */
    index: number;
    /** Short SHA of the new state */
    shortSha: string;
    /** Full SHA of the new state */
    sha: string;
    /** Reflog selector (e.g., HEAD@{0}) */
    selector: string;
    /** Action/message describing the change */
    message: string;
    /** Timestamp of the change */
    timestamp: number;
}
/**
 * Options for the reflog command.
 */
export interface ReflogOptions {
    /** Maximum number of entries to show */
    limit?: number;
    /** Show all entries (ignore limit) */
    all?: boolean;
    /** Action: 'show' (default), 'expire', 'delete' */
    action?: 'show' | 'expire' | 'delete';
    /** For expire: number of days after which to expire entries */
    expireDays?: number;
    /** Dry run - show what would be done without doing it */
    dryRun?: boolean;
}
/**
 * Execute the reflog command from the CLI.
 *
 * @description Main entry point for the `gitx reflog` command. Handles
 * showing, expiring, and deleting reflog entries.
 *
 * Subcommands:
 * - `gitx reflog` or `gitx reflog show` - Display reflog entries
 * - `gitx reflog expire` - Prune old reflog entries
 * - `gitx reflog delete` - Delete specific reflog entries
 *
 * @param ctx - Command context with cwd, args, options, and output functions
 * @returns Promise that resolves when command completes
 * @throws {Error} If not in a git repository
 *
 * @example
 * // Show HEAD reflog
 * gitx reflog
 *
 * // Show branch reflog with limit
 * gitx reflog main -n 5
 *
 * // Expire old entries
 * gitx reflog expire --expire=30.days HEAD
 */
export declare function reflogCommand(ctx: CommandContext): Promise<void>;
/**
 * List all refs that have reflogs.
 */
export declare function listReflogs(cwd: string): Promise<string[]>;
/**
 * Append a reflog entry for a ref update.
 */
export declare function appendReflogEntry(cwd: string, refName: string, oldSha: string, newSha: string, author: {
    name: string;
    email: string;
}, message: string): Promise<void>;
//# sourceMappingURL=reflog.d.ts.map