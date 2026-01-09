/**
 * @fileoverview gitx difftool command
 *
 * This module implements the `gitx difftool` command which launches an external
 * diff tool to view changes. Features include:
 * - Support for configured diff.tool and diff.external settings
 * - Common tool support (vimdiff, meld, kdiff3, etc.)
 * - Temporary file management for content comparison
 * - Directory diff support
 * - Prompt control for launching tools
 *
 * @module cli/commands/difftool
 *
 * @example
 * // Show unstaged changes in external tool
 * gitx difftool
 *
 * @example
 * // Show staged changes in external tool
 * gitx difftool --staged
 *
 * @example
 * // Use specific tool
 * gitx difftool --tool=meld
 *
 * @example
 * // Compare specific file
 * gitx difftool HEAD~1 -- path/to/file.ts
 */
import type { CommandContext } from '../index';
import { type DiffToolName } from '../../core/external-diff';
/**
 * Options for the difftool command.
 */
export interface DiffToolOptions {
    /** Specific tool to use (overrides config) */
    tool?: DiffToolName;
    /** Show staged changes */
    staged?: boolean;
    /** Alias for staged */
    cached?: boolean;
    /** Don't prompt before launching tool */
    noPrompt?: boolean;
    /** Prompt before launching tool */
    prompt?: boolean;
    /** Use directory diff mode */
    dirDiff?: boolean;
    /** Trust tool's exit code for file differences */
    trustExitCode?: boolean;
    /** Don't trust tool's exit code */
    noTrustExitCode?: boolean;
    /** Show available tools */
    toolHelp?: boolean;
    /** Commit to compare against */
    commit?: string;
    /** GUI mode (use graphical tool) */
    gui?: boolean;
    /** Specific file paths to diff */
    paths?: string[];
}
/**
 * Execute the difftool command.
 *
 * @description Main entry point for the difftool command. Launches the configured
 * external diff tool for viewing changes. Supports various comparison modes
 * and tool configurations.
 *
 * @param ctx - Command context with cwd, options, and I/O functions
 *
 * @example
 * await difftoolCommand({
 *   cwd: '/repo',
 *   options: { tool: 'meld' },
 *   args: [],
 *   rawArgs: [],
 *   stdout: console.log,
 *   stderr: console.error
 * })
 */
export declare function difftoolCommand(ctx: CommandContext): Promise<void>;
/**
 * List available diff tools.
 *
 * @returns Promise resolving to array of tool names with availability
 */
export declare function listDiffTools(): Promise<Array<{
    name: string;
    available: boolean;
    description: string;
}>>;
/**
 * Set the diff tool for a repository.
 *
 * @param repoPath - Path to the repository
 * @param toolName - Name of the tool to set
 * @returns Promise resolving when complete
 */
export declare function setDiffTool(repoPath: string, toolName: DiffToolName): Promise<void>;
/**
 * Configure a custom diff tool.
 *
 * @param repoPath - Path to the repository
 * @param name - Name for the custom tool
 * @param cmd - Command template for the tool
 * @returns Promise resolving when complete
 */
export declare function configureDiffTool(repoPath: string, name: string, cmd: string): Promise<void>;
//# sourceMappingURL=difftool.d.ts.map