/**
 * @fileoverview MCP Git Tools Registry and Exports
 *
 * This module provides the central registry for all MCP git tools
 * and re-exports types and utilities for tool implementations.
 *
 * @module mcp/tools
 */
export { RepositoryContext, ToolContext, setRepositoryContext, getRepositoryContext, resolveRepositoryContext, JSONSchema, MCPToolResult, MCPToolHandler, MCPTool, validatePath, validateBranchName, validateCommitRef, validateUrl, validateRemoteName, getStatusText, formatCommit, flattenTree, } from './types';
import type { MCPTool, MCPToolResult } from './types';
export { gitStatusTool } from './git-status';
export { gitLogTool } from './git-log';
export { gitDiffTool } from './git-diff';
export { gitCommitTool } from './git-commit';
export { gitBranchTool } from './git-branch';
export { gitCheckoutTool } from './git-checkout';
export { gitPushTool } from './git-push';
export { gitPullTool } from './git-pull';
export { gitCloneTool } from './git-clone';
export { gitInitTool } from './git-init';
export { gitAddTool } from './git-add';
export { gitResetTool } from './git-reset';
export { gitMergeTool } from './git-merge';
export { gitRebaseTool } from './git-rebase';
export { gitStashTool } from './git-stash';
export { gitTagTool } from './git-tag';
export { gitRemoteTool } from './git-remote';
export { gitFetchTool } from './git-fetch';
export { gitLsTreeTool } from './git-ls-tree';
export { gitShowTool } from './git-show';
export { gitBlameTool } from './git-blame';
export { gitCatFileTool } from './git-cat-file';
/**
 * Registry of available git tools.
 *
 * @description
 * Array containing all built-in git tool definitions. Each tool
 * implements a specific git operation following the MCP specification.
 *
 * Available tools:
 * - git_status: Show repository status
 * - git_log: Show commit history
 * - git_diff: Show differences between commits
 * - git_commit: Create a new commit
 * - git_branch: List, create, or delete branches
 * - git_checkout: Switch branches or restore files
 * - git_push: Upload commits to remote
 * - git_pull: Fetch and integrate from remote
 * - git_clone: Clone a repository
 * - git_init: Initialize a new repository
 * - git_add: Stage files for commit
 * - git_reset: Reset HEAD to a state
 * - git_merge: Merge branches
 * - git_rebase: Rebase commits
 * - git_stash: Stash changes
 * - git_tag: Manage tags
 * - git_remote: Manage remotes
 * - git_fetch: Fetch from remotes
 * - git_ls_tree: List tree contents
 * - git_show: Show git objects
 * - git_blame: Show line-by-line authorship
 * - git_cat_file: Show object content
 */
export declare const gitTools: MCPTool[];
/**
 * Register a new tool in the registry.
 *
 * @description
 * Adds a custom tool to the global tool registry. The tool must have a valid
 * handler function and a unique name. Once registered, the tool can be invoked
 * using {@link invokeTool}.
 *
 * Note: Built-in git tools are automatically registered on module load.
 *
 * @param tool - The tool definition to register
 * @throws {Error} If tool handler is missing or not a function
 * @throws {Error} If a tool with the same name already exists
 */
export declare function registerTool(tool: MCPTool): void;
/**
 * Validate input parameters against a tool's schema.
 *
 * @description
 * Performs comprehensive validation of tool parameters against the tool's
 * JSON Schema definition. Checks for required parameters, type correctness,
 * enum values, numeric constraints, string patterns, and array item types.
 *
 * @param tool - The tool whose schema to validate against
 * @param params - The parameters to validate
 * @returns Validation result object with valid flag and array of error messages
 */
export declare function validateToolInput(tool: MCPTool, params: Record<string, unknown>): {
    valid: boolean;
    errors: string[];
};
/**
 * Invoke a tool by name with the given parameters.
 *
 * @description
 * Looks up a tool by name in the registry, validates the provided parameters
 * against the tool's schema, and executes the tool's handler. Validation
 * errors and execution errors are returned as MCPToolResult with isError=true
 * rather than throwing exceptions.
 *
 * @param toolName - Name of the tool to invoke (e.g., 'git_status')
 * @param params - Parameters to pass to the tool handler
 * @returns Promise resolving to the tool result
 * @throws {Error} If the tool is not found in the registry
 */
export declare function invokeTool(toolName: string, params: Record<string, unknown>): Promise<MCPToolResult>;
/**
 * Get a list of all registered tools.
 *
 * @description
 * Returns an array of all tools in the registry with their names, descriptions,
 * and input schemas. Handler functions are omitted for security and serialization.
 *
 * @returns Array of tool definitions without handler functions
 */
export declare function listTools(): Array<Omit<MCPTool, 'handler'>>;
/**
 * Get a tool by name.
 *
 * @description
 * Retrieves a tool definition from the registry by its name. Returns the
 * complete tool object including the handler function. Returns undefined
 * if no tool with the given name exists.
 *
 * @param name - Name of the tool to retrieve (e.g., 'git_status')
 * @returns The complete tool definition if found, undefined otherwise
 */
export declare function getTool(name: string): MCPTool | undefined;
//# sourceMappingURL=index.d.ts.map