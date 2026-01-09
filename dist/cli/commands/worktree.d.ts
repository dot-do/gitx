/**
 * @fileoverview Git Worktree Command
 *
 * This module implements the `gitx worktree` command which manages
 * multiple working trees attached to a single repository.
 *
 * Subcommands:
 * - `add <path> [branch]` - Create a new worktree
 * - `list` - List all worktrees
 * - `remove <path>` - Remove a worktree
 * - `prune` - Prune stale worktree metadata
 * - `lock <path>` - Lock a worktree
 * - `unlock <path>` - Unlock a worktree
 * - `move <path> <new-path>` - Move a worktree
 *
 * @module cli/commands/worktree
 *
 * @example
 * // Add a new worktree
 * // gitx worktree add ../feature-branch feature/new
 *
 * // List all worktrees
 * // gitx worktree list
 *
 * // Remove a worktree
 * // gitx worktree remove ../feature-branch
 */
import type { CommandContext } from '../index';
/**
 * Execute the worktree command from the CLI.
 *
 * @description Main entry point for the `gitx worktree` command. Routes to
 * the appropriate subcommand handler based on the first argument.
 *
 * @param ctx - Command context with cwd, args, options, and output functions
 * @returns Promise that resolves when command completes
 * @throws {Error} If not in a git repository
 * @throws {Error} If subcommand is missing or unknown
 *
 * @example
 * // CLI usage examples
 * // gitx worktree add ../feature feature/new  - Create worktree
 * // gitx worktree list                        - List worktrees
 * // gitx worktree remove ../feature           - Remove worktree
 * // gitx worktree prune                       - Prune stale metadata
 * // gitx worktree lock ../feature             - Lock worktree
 * // gitx worktree unlock ../feature           - Unlock worktree
 * // gitx worktree move ../old ../new          - Move worktree
 */
export declare function worktreeCommand(ctx: CommandContext): Promise<void>;
//# sourceMappingURL=worktree.d.ts.map