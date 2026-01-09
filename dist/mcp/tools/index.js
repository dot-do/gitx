/**
 * @fileoverview MCP Git Tools Registry and Exports
 *
 * This module provides the central registry for all MCP git tools
 * and re-exports types and utilities for tool implementations.
 *
 * @module mcp/tools
 */
// Re-export types and utilities
export { setRepositoryContext, getRepositoryContext, resolveRepositoryContext, validatePath, validateBranchName, validateCommitRef, validateUrl, validateRemoteName, getStatusText, formatCommit, flattenTree, } from './types';
// Import all tool definitions
import { gitStatusTool } from './git-status';
import { gitLogTool } from './git-log';
import { gitDiffTool } from './git-diff';
import { gitCommitTool } from './git-commit';
import { gitBranchTool } from './git-branch';
import { gitCheckoutTool } from './git-checkout';
import { gitPushTool } from './git-push';
import { gitPullTool } from './git-pull';
import { gitCloneTool } from './git-clone';
import { gitInitTool } from './git-init';
import { gitAddTool } from './git-add';
import { gitResetTool } from './git-reset';
import { gitMergeTool } from './git-merge';
import { gitRebaseTool } from './git-rebase';
import { gitStashTool } from './git-stash';
import { gitTagTool } from './git-tag';
import { gitRemoteTool } from './git-remote';
import { gitFetchTool } from './git-fetch';
import { gitLsTreeTool } from './git-ls-tree';
import { gitShowTool } from './git-show';
import { gitBlameTool } from './git-blame';
import { gitCatFileTool } from './git-cat-file';
// Re-export individual tools for direct access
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
export const gitTools = [
    gitStatusTool,
    gitLogTool,
    gitDiffTool,
    gitCommitTool,
    gitBranchTool,
    gitCheckoutTool,
    gitPushTool,
    gitPullTool,
    gitCloneTool,
    gitInitTool,
    gitAddTool,
    gitResetTool,
    gitMergeTool,
    gitRebaseTool,
    gitStashTool,
    gitTagTool,
    gitRemoteTool,
    gitFetchTool,
    gitLsTreeTool,
    gitShowTool,
    gitBlameTool,
    gitCatFileTool,
];
/**
 * Internal registry for custom-registered tools.
 * @internal
 */
const toolRegistry = new Map();
// Register all git tools in the registry on module load
gitTools.forEach((tool) => {
    toolRegistry.set(tool.name, tool);
});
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
export function registerTool(tool) {
    if (!tool.handler || typeof tool.handler !== 'function') {
        throw new Error(`Tool '${tool.name}' must have a handler function`);
    }
    if (toolRegistry.has(tool.name)) {
        throw new Error(`Tool with name '${tool.name}' already exists (duplicate)`);
    }
    toolRegistry.set(tool.name, tool);
}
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
export function validateToolInput(tool, params) {
    const errors = [];
    const schema = tool.inputSchema;
    // Check required parameters
    if (schema.required) {
        for (const requiredParam of schema.required) {
            if (!(requiredParam in params) || params[requiredParam] === undefined) {
                errors.push(`Missing required parameter: ${requiredParam}`);
            }
        }
    }
    // Check parameter types
    if (schema.properties) {
        for (const [key, value] of Object.entries(params)) {
            const propSchema = schema.properties[key];
            if (!propSchema) {
                // Unknown parameter - could be an error or we could ignore it
                continue;
            }
            // Type validation
            const valueType = Array.isArray(value) ? 'array' : typeof value;
            if (propSchema.type && valueType !== propSchema.type) {
                errors.push(`Parameter '${key}' has invalid type: expected ${propSchema.type}, got ${valueType}`);
            }
            // Enum validation
            if (propSchema.enum && !propSchema.enum.includes(value)) {
                errors.push(`Parameter '${key}' must be one of: ${propSchema.enum.join(', ')}`);
            }
            // Number constraints
            if (propSchema.type === 'number' && typeof value === 'number') {
                if (propSchema.minimum !== undefined && value < propSchema.minimum) {
                    errors.push(`Parameter '${key}' must be at least ${propSchema.minimum}`);
                }
                if (propSchema.maximum !== undefined && value > propSchema.maximum) {
                    errors.push(`Parameter '${key}' must be at most ${propSchema.maximum}`);
                }
            }
            // String pattern validation
            if (propSchema.type === 'string' && typeof value === 'string' && propSchema.pattern) {
                const regex = new RegExp(propSchema.pattern);
                if (!regex.test(value)) {
                    errors.push(`Parameter '${key}' does not match required pattern: ${propSchema.pattern}`);
                }
            }
            // Array item type validation
            if (propSchema.type === 'array' && Array.isArray(value) && propSchema.items) {
                const itemType = propSchema.items.type;
                for (let i = 0; i < value.length; i++) {
                    const itemValueType = typeof value[i];
                    if (itemType && itemValueType !== itemType) {
                        errors.push(`Array item at index ${i} in '${key}' has invalid type: expected ${itemType}, got ${itemValueType}`);
                    }
                }
            }
        }
    }
    return {
        valid: errors.length === 0,
        errors,
    };
}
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
export async function invokeTool(toolName, params) {
    const tool = toolRegistry.get(toolName);
    if (!tool) {
        throw new Error(`Tool '${toolName}' not found (does not exist)`);
    }
    // Validate parameters before invoking
    const validation = validateToolInput(tool, params);
    if (!validation.valid) {
        return {
            content: [
                {
                    type: 'text',
                    text: `Validation error: ${validation.errors.join('; ')}`,
                },
            ],
            isError: true,
        };
    }
    // Invoke the handler with error handling
    // Pass undefined as context - the adapter may pass a real context
    try {
        return await tool.handler(params, undefined);
    }
    catch (error) {
        return {
            content: [
                {
                    type: 'text',
                    text: error instanceof Error ? error.message : String(error),
                },
            ],
            isError: true,
        };
    }
}
/**
 * Get a list of all registered tools.
 *
 * @description
 * Returns an array of all tools in the registry with their names, descriptions,
 * and input schemas. Handler functions are omitted for security and serialization.
 *
 * @returns Array of tool definitions without handler functions
 */
export function listTools() {
    const tools = [];
    for (const tool of toolRegistry.values()) {
        // Return tool without handler
        tools.push({
            name: tool.name,
            description: tool.description,
            inputSchema: tool.inputSchema,
        });
    }
    return tools;
}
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
export function getTool(name) {
    return toolRegistry.get(name);
}
//# sourceMappingURL=index.js.map