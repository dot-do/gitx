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
DOBaseClass, GitxDO, 
// Factory functions
createDOAdapter, 
// Constants
DEFAULT_GIT_OPERATIONS, } from './do-standard';
// Re-export adapter
export { MCPAdapter, createMCPAdapter, MCPError, MCPErrorCode, } from './adapter';
// Re-export tools
export { gitTools, registerTool, validateToolInput, invokeTool, listTools, getTool, } from './tools';
//# sourceMappingURL=index.js.map