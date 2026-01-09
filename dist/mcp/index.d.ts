/**
 * MCP Module Entry Point
 *
 * Exports all MCP-related functionality including tools, adapters, and DO standard.
 *
 * @module mcp
 */
export { DOBaseClass, GitxDO, createDOAdapter, DEFAULT_GIT_OPERATIONS, type DOSearchType, type DOObjectType, type DOSearchQuery, type DOSearchResult, type DOFetchRequest, type DOFetchResult, type DODoRequest, type DODoResult, type GitxDOConfig, type DOAdapter, } from './do-standard';
export { MCPAdapter, createMCPAdapter, MCPError, MCPErrorCode, type MCPCapability, type MCPServerConfig, type MCPRequest, type MCPResponse, type MCPToolInfo, type MCPResourceInfo, type MCPPromptArgument, type MCPPromptInfo, } from './adapter';
export { gitTools, registerTool, validateToolInput, invokeTool, listTools, getTool, type JSONSchema, type MCPToolResult, type MCPToolHandler, type MCPTool, } from './tools';
//# sourceMappingURL=index.d.ts.map