/**
 * @fileoverview Git Submodule Command
 *
 * This module implements the `gitx submodule` command which manages
 * submodules (nested repositories) within a parent repository.
 *
 * Subcommands:
 * - `add <url> [<path>]` - Add a new submodule
 * - `init [<path>...]` - Initialize submodules
 * - `update [<path>...]` - Update submodules
 * - `status [<path>...]` - Show submodule status
 * - `deinit <path>...` - De-initialize submodules
 * - `sync [<path>...]` - Sync submodule URLs
 * - `foreach <command>` - Run command in each submodule
 *
 * @module cli/commands/submodule
 *
 * @example
 * // Add a new submodule
 * // gitx submodule add https://github.com/example/lib.git libs/example
 *
 * // Initialize and update all submodules
 * // gitx submodule update --init
 *
 * // Show submodule status
 * // gitx submodule status
 */
import type { CommandContext } from '../index';
/**
 * Execute the submodule command from the CLI.
 *
 * @description Main entry point for the `gitx submodule` command. Routes to
 * the appropriate subcommand handler based on the first argument.
 *
 * @param ctx - Command context with cwd, args, options, and output functions
 * @returns Promise that resolves when command completes
 * @throws {Error} If not in a git repository
 * @throws {Error} If subcommand is missing or unknown
 *
 * @example
 * // CLI usage examples
 * // gitx submodule add https://example.com/repo.git libs/repo
 * // gitx submodule init
 * // gitx submodule update --init --recursive
 * // gitx submodule status
 * // gitx submodule deinit libs/old
 * // gitx submodule sync
 */
export declare function submoduleCommand(ctx: CommandContext): Promise<void>;
//# sourceMappingURL=submodule.d.ts.map