/**
 * MCP Module Entry Point
 *
 * Exports all MCP-related functionality including tools, adapters, and DO standard.
 *
 * @module mcp
 */

// Re-export DO standard classes, types, and constants
export {
  // Classes
  DOBaseClass,
  GitxDO,
  // Factory functions
  createDOAdapter,
  // Constants
  DEFAULT_GIT_OPERATIONS,
  // Type exports
  type DOSearchType,
  type DOObjectType,
  type DOSearchQuery,
  type DOSearchResult,
  type DOFetchRequest,
  type DOFetchResult,
  type DODoRequest,
  type DODoResult,
  type GitxDOConfig,
  type DOAdapter,
} from './do-standard'

// Re-export adapter
export {
  MCPAdapter,
  createMCPAdapter,
  MCPError,
  MCPErrorCode,
  type MCPCapability,
  type MCPServerConfig,
  type MCPRequest,
  type MCPResponse,
  type MCPToolInfo,
  type MCPResourceInfo,
  type MCPPromptArgument,
  type MCPPromptInfo,
} from './adapter'

// Re-export tools
export {
  gitTools,
  registerTool,
  validateToolInput,
  invokeTool,
  listTools,
  getTool,
  type JSONSchema,
  type MCPToolResult,
  type MCPToolHandler,
  type MCPTool,
} from './tools'
