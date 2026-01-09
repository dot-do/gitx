/**
 * @fileoverview External Diff Tool Integration
 *
 * This module provides integration with external diff tools like vimdiff, meld,
 * kdiff3, and others. It handles:
 * - Configuration for diff.tool and diff.external settings
 * - Tool discovery and execution
 * - Temporary file management for passing content to external tools
 * - Support for common diff tool conventions
 *
 * @module core/external-diff
 *
 * @example
 * // Launch configured external diff tool
 * import { launchExternalDiffTool, getConfiguredDiffTool } from './core/external-diff'
 *
 * const tool = await getConfiguredDiffTool(repoPath)
 * await launchExternalDiffTool({
 *   tool,
 *   leftPath: '/tmp/old.ts',
 *   rightPath: '/tmp/new.ts',
 *   leftLabel: 'a/file.ts',
 *   rightLabel: 'b/file.ts'
 * })
 */
import { type ChildProcess } from 'child_process';
/**
 * Supported external diff tools.
 */
export type DiffToolName = 'vimdiff' | 'meld' | 'kdiff3' | 'opendiff' | 'p4merge' | 'bcompare' | 'araxis' | 'winmerge' | 'diffuse' | 'tkdiff' | 'xxdiff' | 'emerge' | 'gvimdiff' | 'ecmerge' | 'diffmerge' | 'code' | string;
/**
 * Configuration for an external diff tool.
 */
export interface DiffToolConfig {
    /** Name of the diff tool */
    name: DiffToolName;
    /** Path to the executable (if not in PATH) */
    path?: string;
    /** Command template with placeholders ($LOCAL, $REMOTE, $MERGED, $BASE) */
    cmd?: string;
    /** Whether this tool can handle directory diffs */
    supportsDirectoryDiff?: boolean;
    /** Whether this tool should be run with --wait or similar */
    trustExitCode?: boolean;
    /** Whether to prompt before launching */
    prompt?: boolean;
}
/**
 * Options for launching an external diff tool.
 */
export interface LaunchDiffToolOptions {
    /** The diff tool configuration to use */
    tool: DiffToolConfig;
    /** Path to the left/old file */
    leftPath: string;
    /** Path to the right/new file */
    rightPath: string;
    /** Label for the left file (shown in tool UI) */
    leftLabel?: string;
    /** Label for the right file (shown in tool UI) */
    rightLabel?: string;
    /** Whether to wait for the tool to exit */
    wait?: boolean;
    /** Working directory for the tool */
    cwd?: string;
}
/**
 * Result of launching an external diff tool.
 */
export interface LaunchDiffToolResult {
    /** Exit code from the tool (if waited) */
    exitCode?: number;
    /** The child process (if not waited) */
    process?: ChildProcess;
    /** Whether files were different (from exit code) */
    filesDiffer?: boolean;
    /** Error message if launch failed */
    error?: string;
}
/**
 * Options for creating temporary diff files.
 */
export interface TempDiffFileOptions {
    /** Content for the file */
    content: string | Uint8Array;
    /** Original filename (used for extension detection) */
    originalName: string;
    /** Prefix for temp file name */
    prefix?: string;
    /** Label to include in filename */
    label?: string;
}
/**
 * Result of creating temporary files for diff.
 */
export interface TempDiffFiles {
    /** Path to the left/old temp file */
    leftPath: string;
    /** Path to the right/new temp file */
    rightPath: string;
    /** Cleanup function to remove temp files */
    cleanup: () => Promise<void>;
}
/**
 * Default configurations for common diff tools.
 */
export declare const KNOWN_DIFF_TOOLS: Record<string, Partial<DiffToolConfig>>;
/**
 * Get the configured diff tool for a repository.
 *
 * @description Reads the diff.tool configuration from gitx config,
 * falling back to diff.external if not set.
 *
 * @param repoPath - Path to the repository
 * @returns Promise resolving to DiffToolConfig or null if not configured
 *
 * @example
 * const tool = await getConfiguredDiffTool('/path/to/repo')
 * if (tool) {
 *   console.log(`Using ${tool.name}`)
 * }
 */
export declare function getConfiguredDiffTool(repoPath: string): Promise<DiffToolConfig | null>;
/**
 * Get the default diff tool for the current platform.
 *
 * @description Returns the first available diff tool from the platform's
 * default list, checking if each tool is installed.
 *
 * @returns Promise resolving to DiffToolConfig or null if none found
 *
 * @example
 * const tool = await getDefaultDiffTool()
 * if (tool) {
 *   console.log(`Default tool: ${tool.name}`)
 * }
 */
export declare function getDefaultDiffTool(): Promise<DiffToolConfig | null>;
/**
 * Resolve a diff tool name to its full configuration.
 *
 * @param name - Name of the diff tool
 * @param gitConfig - Optional git config content for custom tool definitions
 * @returns DiffToolConfig with defaults applied
 */
export declare function resolveDiffTool(name: DiffToolName, gitConfig?: string): DiffToolConfig;
/**
 * Check if a diff tool is available in the system PATH.
 *
 * @param toolName - Name of the tool to check
 * @returns Promise resolving to true if available
 */
export declare function isToolAvailable(toolName: string): Promise<boolean>;
/**
 * Get a list of all available diff tools on the system.
 *
 * @returns Promise resolving to array of available tool names
 */
export declare function getAvailableDiffTools(): Promise<DiffToolName[]>;
/**
 * Launch an external diff tool.
 *
 * @description Spawns the configured diff tool with the provided file paths.
 * Handles command template expansion and platform-specific considerations.
 *
 * @param options - Launch options including tool config and file paths
 * @returns Promise resolving to LaunchDiffToolResult
 *
 * @example
 * const result = await launchExternalDiffTool({
 *   tool: { name: 'meld', cmd: 'meld "$LOCAL" "$REMOTE"' },
 *   leftPath: '/tmp/old.ts',
 *   rightPath: '/tmp/new.ts',
 *   wait: true
 * })
 * console.log(`Exit code: ${result.exitCode}`)
 */
export declare function launchExternalDiffTool(options: LaunchDiffToolOptions): Promise<LaunchDiffToolResult>;
/**
 * Expand a command template with variable substitutions.
 *
 * @param template - Command template with $VAR or ${VAR} placeholders
 * @param vars - Variables to substitute
 * @returns Expanded command string
 */
export declare function expandCommandTemplate(template: string, vars: Record<string, string>): string;
/**
 * Create temporary files for diff comparison.
 *
 * @description Creates temporary files with the provided content for passing
 * to external diff tools. Returns a cleanup function to remove the files.
 *
 * @param leftContent - Content for the left/old file
 * @param rightContent - Content for the right/new file
 * @param originalName - Original filename (for extension)
 * @returns Promise resolving to TempDiffFiles with paths and cleanup function
 *
 * @example
 * const temps = await createTempDiffFiles(
 *   'old content',
 *   'new content',
 *   'file.ts'
 * )
 * try {
 *   await launchExternalDiffTool({ tool, leftPath: temps.leftPath, rightPath: temps.rightPath })
 * } finally {
 *   await temps.cleanup()
 * }
 */
export declare function createTempDiffFiles(leftContent: string | Uint8Array, rightContent: string | Uint8Array, originalName: string): Promise<TempDiffFiles>;
/**
 * Create a temporary file with labeled content.
 *
 * @param options - Options for creating the temp file
 * @returns Promise resolving to the temp file path
 */
export declare function createTempDiffFile(options: TempDiffFileOptions): Promise<string>;
/**
 * Get a human-readable description of a diff tool.
 *
 * @param name - Tool name
 * @returns Description string
 */
export declare function getDiffToolDescription(name: DiffToolName): string;
/**
 * Validate that a diff tool configuration is correct.
 *
 * @param config - Tool configuration to validate
 * @returns Object with valid flag and any error message
 */
export declare function validateDiffToolConfig(config: DiffToolConfig): Promise<{
    valid: boolean;
    error?: string;
}>;
//# sourceMappingURL=external-diff.d.ts.map