/**
 * @fileoverview Shared types and utilities for MCP Git Tools
 *
 * This module contains shared interfaces, types, and utility functions
 * used by individual git tool implementations.
 *
 * @module mcp/tools/types
 */

import type { CommitObject, TreeObject } from '../../types/objects'
import { RefStore } from '../../ops/branch'
import { DiffStatus } from '../../ops/tree-diff'

/**
 * Repository context for MCP tool operations.
 *
 * @description
 * This interface provides access to the git repository's storage layers,
 * enabling MCP tools to read and write git objects, manage references,
 * and interact with the index and working directory.
 *
 * The context must be set globally using {@link setRepositoryContext} before
 * invoking any tools that require repository access.
 */
export interface RepositoryContext {
  /**
   * Object store for reading and writing git objects.
   * @description Provides methods to access commits, trees, blobs, and raw objects.
   */
  objectStore: {
    /**
     * Get a raw git object by SHA.
     * @param sha - The 40-character hexadecimal SHA-1 hash
     * @returns The object with its type and data, or null if not found
     */
    getObject(sha: string): Promise<{ type: string; data: Uint8Array } | null>
    /**
     * Get a parsed commit object by SHA.
     * @param sha - The commit SHA
     * @returns The parsed commit object, or null if not found
     */
    getCommit(sha: string): Promise<CommitObject | null>
    /**
     * Get a parsed tree object by SHA.
     * @param sha - The tree SHA
     * @returns The parsed tree object, or null if not found
     */
    getTree(sha: string): Promise<TreeObject | null>
    /**
     * Get blob content by SHA.
     * @param sha - The blob SHA
     * @returns The blob data, or null if not found
     */
    getBlob(sha: string): Promise<Uint8Array | null>
    /**
     * Store a new git object.
     * @param type - The object type ('commit', 'tree', 'blob', 'tag')
     * @param data - The raw object data
     * @returns The SHA of the stored object
     */
    storeObject(type: string, data: Uint8Array): Promise<string>
    /**
     * Check if an object exists.
     * @param sha - The object SHA to check
     * @returns True if the object exists
     */
    hasObject(sha: string): Promise<boolean>
  }
  /**
   * Ref store for branch/tag operations.
   * @description Manages git references including HEAD, branches, and tags.
   */
  refStore: RefStore
  /**
   * Index/staging area for status/diff operations.
   * @description Optional - required for git_status and staged diff operations.
   */
  index?: {
    /**
     * Get all entries in the index.
     * @returns Array of index entries with path, mode, SHA, and stage number
     */
    getEntries(): Promise<Array<{ path: string; mode: string; sha: string; stage: number }>>
  }
  /**
   * Working directory interface for status operations.
   * @description Optional - required for working tree comparisons.
   */
  workdir?: {
    /**
     * Get all files in the working directory.
     * @returns Array of file entries with path, mode, and SHA
     */
    getFiles(): Promise<Array<{ path: string; mode: string; sha: string }>>
  }
}

/**
 * Tool context passed to handlers in the adapter.
 *
 * @description
 * This interface provides dependency-injected context to tool handlers
 * when invoked through the MCP adapter. It allows tools to access
 * the repository context without relying on global state.
 */
export interface ToolContext {
  /** Repository context for git operations */
  repository?: RepositoryContext | null
}

/**
 * @deprecated Global repository context is deprecated.
 * Use the context parameter passed to tool handlers instead.
 * This global state will be removed in a future version.
 */
let globalRepositoryContext: RepositoryContext | null = null

/**
 * Set the global repository context for MCP tools.
 *
 * @deprecated Use MCPAdapter.setRepositoryContext() instead.
 * The global context is only used as a fallback when context is not
 * passed via dependency injection. This function will be removed
 * in a future version.
 *
 * @param ctx - The repository context to set, or null to clear it
 */
export function setRepositoryContext(ctx: RepositoryContext | null): void {
  globalRepositoryContext = ctx
}

/**
 * Get the global repository context.
 *
 * @deprecated Use the context parameter passed to tool handlers instead.
 * This function will be removed in a future version.
 *
 * @returns The current repository context, or null if not set
 */
export function getRepositoryContext(): RepositoryContext | null {
  return globalRepositoryContext
}

/**
 * Get the repository context from the tool context or fall back to global.
 *
 * @description
 * This helper function resolves the repository context for tool handlers.
 * It first checks the dependency-injected context parameter, then falls
 * back to the deprecated global context for backward compatibility.
 *
 * @param context - The optional tool context passed to the handler
 * @returns The repository context, or null if not available
 */
export function resolveRepositoryContext(context?: ToolContext): RepositoryContext | null {
  // Prefer DI context over global state
  if (context?.repository) {
    return context.repository
  }
  // Fall back to global for backward compatibility
  return globalRepositoryContext
}

/**
 * JSON Schema definition for tool input parameters.
 */
export interface JSONSchema {
  /** The JSON Schema type ('object', 'string', 'number', 'boolean', 'array') */
  type: string
  /** Property definitions for object types */
  properties?: Record<string, JSONSchema>
  /** List of required property names */
  required?: string[]
  /** Human-readable description of the schema */
  description?: string
  /** Schema for array items */
  items?: JSONSchema
  /** Allowed values for enum types */
  enum?: string[]
  /** Default value if not provided */
  default?: unknown
  /** Minimum value for numeric types */
  minimum?: number
  /** Maximum value for numeric types */
  maximum?: number
  /** Regex pattern for string validation */
  pattern?: string
}

/**
 * Represents the result of invoking an MCP tool.
 */
export interface MCPToolResult {
  /**
   * Array of content blocks in the result.
   * Each block has a type and corresponding data.
   */
  content: Array<{
    /** Content type: 'text', 'image', or 'resource' */
    type: 'text' | 'image' | 'resource'
    /** Text content (for type: 'text') */
    text?: string
    /** Base64-encoded data (for type: 'image') */
    data?: string
    /** MIME type for binary content */
    mimeType?: string
  }>
  /** If true, the result represents an error condition */
  isError?: boolean
}

/**
 * Handler function type for MCP tools.
 * @param params - Parameters passed to the tool
 * @param context - Optional tool context with repository access (passed by adapter)
 */
export type MCPToolHandler = (params: Record<string, unknown>, context?: ToolContext) => Promise<MCPToolResult>

/**
 * Defines an MCP tool with its schema and handler.
 */
export interface MCPTool {
  /** Unique name identifying the tool (e.g., 'git_status') */
  name: string
  /** Human-readable description of what the tool does */
  description: string
  /** JSON Schema defining the tool's input parameters */
  inputSchema: JSONSchema
  /** Async function that implements the tool's functionality */
  handler: MCPToolHandler
}

// ============================================================================
// Validation Utilities
// ============================================================================

/**
 * Validate a path parameter to prevent command injection.
 *
 * @param path - The path to validate
 * @returns The validated path (defaults to '.' if undefined)
 * @throws {Error} If path contains forbidden characters or traversal patterns
 */
export function validatePath(path: string | undefined): string {
  if (!path) return '.'
  // Reject path traversal attempts
  if (path.includes('..') || path.startsWith('/') || /[<>|&;$`]/.test(path)) {
    throw new Error('Invalid path: contains forbidden characters')
  }
  return path
}

/**
 * Validate a branch or ref name according to git rules.
 *
 * @param name - The branch/ref name to validate
 * @returns The validated name
 * @throws {Error} If name contains invalid characters
 */
export function validateBranchName(name: string): string {
  // Git branch name rules
  if (!/^[a-zA-Z0-9._\/-]+$/.test(name) || name.includes('..')) {
    throw new Error('Invalid branch name')
  }
  return name
}

/**
 * Validate a commit reference (hash, branch, tag, HEAD, etc.).
 *
 * @param ref - The commit reference to validate
 * @returns The validated reference
 * @throws {Error} If reference contains invalid characters
 */
export function validateCommitRef(ref: string): string {
  // Allow hex hashes, branch names, tags, HEAD, HEAD~n, HEAD^n, etc.
  if (!/^[a-zA-Z0-9._\/-~^]+$/.test(ref) || ref.includes('..')) {
    throw new Error('Invalid commit reference')
  }
  return ref
}

/**
 * Validate a URL for git clone operations.
 *
 * @param url - The URL to validate
 * @returns The validated URL
 * @throws {Error} If URL contains shell injection characters
 */
export function validateUrl(url: string): string {
  // Reject shell injection characters in URLs
  if (/[<>|&;$`]/.test(url)) {
    throw new Error('Invalid URL: contains forbidden characters')
  }
  return url
}

/**
 * Validate a remote name.
 *
 * @param name - The remote name to validate
 * @returns The validated name
 * @throws {Error} If name contains invalid characters
 */
export function validateRemoteName(name: string): string {
  if (!/^[a-zA-Z0-9._-]+$/.test(name)) {
    throw new Error('Invalid remote name')
  }
  return name
}

// ============================================================================
// Formatting Utilities
// ============================================================================

/**
 * Convert DiffStatus enum to human-readable text.
 *
 * @param status - The DiffStatus enum value
 * @returns Human-readable status string
 */
export function getStatusText(status: DiffStatus): string {
  switch (status) {
    case DiffStatus.ADDED:
      return 'new file'
    case DiffStatus.DELETED:
      return 'deleted'
    case DiffStatus.MODIFIED:
      return 'modified'
    case DiffStatus.RENAMED:
      return 'renamed'
    case DiffStatus.COPIED:
      return 'copied'
    case DiffStatus.TYPE_CHANGED:
      return 'typechange'
    case DiffStatus.UNMERGED:
      return 'unmerged'
    default:
      return 'unknown'
  }
}

/**
 * Format a commit for log output.
 *
 * @param sha - The full 40-character commit SHA
 * @param commit - The parsed commit object
 * @param oneline - If true, returns abbreviated single-line format
 * @returns Formatted commit string
 */
export function formatCommit(
  sha: string,
  commit: CommitObject,
  oneline: boolean
): string {
  if (oneline) {
    const subject = commit.message.split('\n')[0]
    return `${sha.slice(0, 7)} ${subject}`
  }

  const lines: string[] = []
  lines.push(`commit ${sha}`)
  lines.push(`Author: ${commit.author.name} <${commit.author.email}>`)
  const date = new Date(commit.author.timestamp * 1000)
  lines.push(`Date:   ${date.toUTCString()}`)
  lines.push('')
  // Indent the commit message
  const messageLines = commit.message.split('\n')
  for (const line of messageLines) {
    lines.push(`    ${line}`)
  }
  lines.push('')
  return lines.join('\n')
}

/**
 * Recursively flattens a tree object into a map of file paths to their entries.
 *
 * @param objectStore - Object store for accessing tree objects
 * @param treeSha - SHA of the tree to flatten
 * @param prefix - Path prefix for nested trees (empty for root)
 * @param result - Map to populate with path -> { mode, sha } entries
 */
export async function flattenTree(
  objectStore: { getTree: (sha: string) => Promise<TreeObject | null> },
  treeSha: string,
  prefix: string,
  result: Map<string, { mode: string; sha: string }>
): Promise<void> {
  const tree = await objectStore.getTree(treeSha)
  if (!tree) return

  for (const entry of tree.entries) {
    const fullPath = prefix ? `${prefix}/${entry.name}` : entry.name
    // Derive type from mode (040000 = tree/directory)
    const entryType = entry.mode === '040000' ? 'tree' : 'blob'

    if (entryType === 'tree') {
      // Recurse into subdirectory
      await flattenTree(objectStore, entry.sha, fullPath, result)
    } else {
      // Add file entry
      result.set(fullPath, { mode: entry.mode, sha: entry.sha })
    }
  }
}
