/**
 * @fileoverview MCP (Model Context Protocol) Git Tool Definitions
 *
 * This module provides tool definitions for git operations that can be
 * exposed via the Model Context Protocol for AI assistants. It defines
 * a comprehensive set of git tools including status, log, diff, commit,
 * branch, checkout, push, pull, clone, init, add, reset, merge, rebase,
 * stash, tag, remote, and fetch operations.
 *
 * The module uses a registry pattern for tool management, allowing dynamic
 * registration, validation, and invocation of tools. Each tool follows the
 * MCP specification with JSON Schema input validation and standardized
 * result formatting.
 *
 * @module mcp/tools
 *
 * @example
 * // Setting up repository context and invoking a tool
 * import { setRepositoryContext, invokeTool } from './tools'
 *
 * // Set up the repository context first
 * setRepositoryContext({
 *   objectStore: myObjectStore,
 *   refStore: myRefStore,
 *   index: myIndex
 * })
 *
 * // Invoke a tool
 * const result = await invokeTool('git_status', { short: true })
 * console.log(result.content[0].text)
 *
 * @example
 * // Registering a custom tool
 * import { registerTool } from './tools'
 *
 * registerTool({
 *   name: 'my_custom_tool',
 *   description: 'A custom tool',
 *   inputSchema: { type: 'object', properties: {} },
 *   handler: async (params) => ({
 *     content: [{ type: 'text', text: 'Hello!' }]
 *   })
 * })
 */

// Re-export everything from the tools directory
export {
  // Types
  RepositoryContext,
  ToolContext,
  JSONSchema,
  MCPToolResult,
  MCPToolHandler,
  MCPTool,

  // Repository context management
  setRepositoryContext,
  getRepositoryContext,
  resolveRepositoryContext,

  // Validation utilities
  validatePath,
  validateBranchName,
  validateCommitRef,
  validateUrl,
  validateRemoteName,

  // Formatting utilities
  getStatusText,
  formatCommit,
  flattenTree,

  // Tool registry
  gitTools,
  registerTool,
  validateToolInput,
  invokeTool,
  listTools,
  getTool,

  // Individual tools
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
} from './tools/index'
