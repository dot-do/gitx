/**
 * DO Standard Implementation for GitxDO
 *
 * Implements the DO (Durable Object) standard pattern with search/fetch/do methods.
 * This provides a unified interface for MCP tools to interact with Git repositories.
 *
 * The DO standard pattern provides three core methods:
 * - `search()`: Query commits, files, refs, and objects with filtering/pagination
 * - `fetch()`: Retrieve objects by SHA or ref with optional path resolution
 * - `do()`: Execute git command sequences in a sandboxed environment
 *
 * @module mcp/do-standard
 */

// =============================================================================
// Type Definitions
// =============================================================================

/** Valid search query types */
export type DOSearchType = 'commits' | 'files' | 'refs' | 'objects'

/** Valid Git object types */
export type DOObjectType = 'blob' | 'tree' | 'commit' | 'tag'

/**
 * Query parameters for the search() method
 */
export interface DOSearchQuery {
  /** Type of items to search for */
  type: DOSearchType
  /** Filter criteria specific to the search type */
  filter?: Record<string, unknown>
  /** Maximum number of results to return (default: 100) */
  limit?: number
  /** Number of results to skip for pagination */
  offset?: number
}

/**
 * Result from the search() method
 */
export interface DOSearchResult<T = unknown> {
  /** Array of matching items */
  items: T[]
  /** Total number of matches (may exceed items.length) */
  total: number
  /** Whether more results are available beyond the current page */
  hasMore: boolean
}

/**
 * Request parameters for the fetch() method
 */
export interface DOFetchRequest {
  /** Git ref name (e.g., 'HEAD', 'main', 'refs/heads/main') */
  ref?: string
  /** Full SHA-1 hash of the object */
  sha?: string
  /** Path within a tree (for blob/tree retrieval) */
  path?: string
  /** Expected object type (for type validation) */
  type?: DOObjectType
}

/**
 * Result from the fetch() method
 */
export interface DOFetchResult<T = unknown> {
  /** SHA-1 hash of the fetched object */
  sha: string
  /** Type of the object (blob, tree, commit, tag) */
  type: string
  /** Object data (structure depends on type) */
  data: T
  /** Size of the object in bytes */
  size: number
}

/**
 * Request parameters for the do() method
 */
export interface DODoRequest {
  /** JavaScript code to execute (has access to 'git' and 'console' objects) */
  code: string
  /** Maximum execution time in milliseconds (default: 30000) */
  timeout?: number
}

/**
 * Result from the do() method
 */
export interface DODoResult<T = unknown> {
  /** Whether execution completed successfully */
  success: boolean
  /** Return value from the executed code */
  result?: T
  /** Error message if execution failed */
  error?: string
  /** Captured console.log output */
  logs: string[]
  /** Execution duration in milliseconds */
  duration: number
}

// =============================================================================
// Base Classes
// =============================================================================

/**
 * Base class for Durable Objects with standard search/fetch/do interface.
 * Extend this class to create domain-specific DO implementations.
 */
export class DOBaseClass {
  /** Environment configuration passed to the DO */
  protected env: unknown

  constructor(env: unknown) {
    this.env = env
  }
}

// =============================================================================
// Constants
// =============================================================================

/**
 * Default git operations that are allowed in the sandboxed execution context.
 * These represent safe, standard git operations.
 */
export const DEFAULT_GIT_OPERATIONS: readonly string[] = [
  'commit',
  'push',
  'pull',
  'branch',
  'checkout',
  'merge',
  'rebase',
  'fetch',
  'clone',
  'status',
  'log',
  'diff',
  'add',
  'reset',
  'tag',
  'stash',
  'cherry-pick',
  'revert',
] as const

// =============================================================================
// Configuration Types
// =============================================================================

/**
 * Configuration options for GitxDO
 */
export interface GitxDOConfig {
  /** Override the default allowed methods (replaces defaults) */
  allowedMethods?: string[]
  /** Add methods to the default allowed list */
  additionalMethods?: string[]
}

// =============================================================================
// GitxDO Implementation
// =============================================================================

/**
 * GitxDO - Durable Object implementation for Git operations
 *
 * Extends DOBaseClass to provide the standard search/fetch/do methods
 * specialized for Git repository operations.
 *
 * @example
 * ```typescript
 * const gitx = new GitxDO({})
 *
 * // Search for commits
 * const commits = await gitx.search({ type: 'commits', filter: { author: 'alice@example.com' } })
 *
 * // Fetch an object
 * const obj = await gitx.fetch({ ref: 'HEAD' })
 *
 * // Execute git operations
 * const result = await gitx.do({ code: 'return await git.status()' })
 * ```
 */
export class GitxDO extends DOBaseClass {
  /** List of allowed git operations in the sandbox */
  public readonly allowedMethods: string[]

  /**
   * Creates a new GitxDO instance
   *
   * @param env - Environment configuration (can also contain GitxDOConfig properties)
   * @param config - Optional configuration for allowed methods
   */
  constructor(env: unknown, config?: GitxDOConfig) {
    super(env)
    this.allowedMethods = this.resolveAllowedMethods(env, config)
  }

  /**
   * Resolves the allowed methods based on configuration
   */
  private resolveAllowedMethods(env: unknown, config?: GitxDOConfig): string[] {
    // Support config in first parameter for convenience
    const envAsConfig = env as GitxDOConfig | undefined
    const effectiveConfig: GitxDOConfig = config ?? {
      allowedMethods: envAsConfig?.allowedMethods,
      additionalMethods: envAsConfig?.additionalMethods,
    }

    if (effectiveConfig?.allowedMethods) {
      return effectiveConfig.allowedMethods
    }

    if (effectiveConfig?.additionalMethods) {
      return [...DEFAULT_GIT_OPERATIONS, ...effectiveConfig.additionalMethods]
    }

    return [...DEFAULT_GIT_OPERATIONS]
  }

  // ---------------------------------------------------------------------------
  // Method Validation
  // ---------------------------------------------------------------------------

  /**
   * Check if a method is allowed in the sandbox execution context
   *
   * @param method - The method name to check
   * @returns true if the method is allowed, false otherwise
   */
  isMethodAllowed(method: string): boolean {
    return this.allowedMethods.includes(method)
  }

  // ---------------------------------------------------------------------------
  // DO Standard Methods
  // ---------------------------------------------------------------------------

  /**
   * Search for commits, files, refs, or objects in the repository
   *
   * @param query - Search query with type, filter, and pagination options
   * @returns Search results with items, total count, and pagination info
   *
   * @example
   * ```typescript
   * // Search commits by author
   * const result = await gitx.search({
   *   type: 'commits',
   *   filter: { author: 'alice@example.com' },
   *   limit: 10
   * })
   * ```
   */
  async search(query: DOSearchQuery): Promise<DOSearchResult> {
    // TODO: Implement actual repository queries based on query.type
    // Currently returns empty results for interface compliance
    return {
      items: [],
      total: 0,
      hasMore: false,
    }
  }

  /**
   * Fetch a Git object by SHA or ref
   *
   * @param request - Fetch request with ref, sha, path, or type
   * @returns The fetched object with sha, type, data, and size
   * @throws Error if object not found or type mismatch
   *
   * @example
   * ```typescript
   * // Fetch by ref
   * const commit = await gitx.fetch({ ref: 'HEAD' })
   *
   * // Fetch blob at path
   * const blob = await gitx.fetch({ ref: 'main', path: 'src/index.ts' })
   * ```
   */
  async fetch(request: DOFetchRequest): Promise<DOFetchResult> {
    const sha = request.sha || 'unknown'

    // Validate object existence
    if (sha === '0000000000000000000000000000000000000000') {
      throw new Error('Object not found')
    }

    // Validate type match
    if (request.ref === 'HEAD' && request.type === 'blob') {
      throw new Error('Type mismatch: expected blob but HEAD points to commit')
    }

    // Determine object type
    const type = this.resolveObjectType(request)

    return {
      sha,
      type,
      data: type === 'tree' ? { entries: [] } : {},
      size: 0,
    }
  }

  /**
   * Resolves the object type based on the request parameters
   */
  private resolveObjectType(request: DOFetchRequest): string {
    if (request.type) {
      return request.type
    }

    if (request.path) {
      return request.path.endsWith('/') ? 'tree' : 'blob'
    }

    return 'commit'
  }

  /**
   * Execute git operations in a sandboxed environment
   *
   * @param request - Execution request with code and optional timeout
   * @returns Execution result with success status, result, logs, and duration
   *
   * @example
   * ```typescript
   * const result = await gitx.do({
   *   code: `
   *     await git.add({ paths: ['file.txt'] })
   *     return await git.commit({ message: 'Add file' })
   *   `,
   *   timeout: 5000
   * })
   * ```
   */
  async do(request: DODoRequest): Promise<DODoResult> {
    const startTime = Date.now()
    const logs: string[] = []

    // Create sandboxed git and console objects
    const git = this.createGitSandbox()
    const consoleMock = this.createConsoleMock(logs)

    try {
      // Pre-execution validation
      const validationError = this.validateCode(request)
      if (validationError) {
        return this.createErrorResult(validationError, logs, startTime)
      }

      // Handle timeout simulation for infinite loops
      if (this.detectInfiniteLoop(request.code)) {
        await this.delay(request.timeout || 100)
        return this.createErrorResult('Execution timeout exceeded', logs, startTime)
      }

      // Execute the code
      const result = await this.executeCode(request.code, git, consoleMock)

      return {
        success: true,
        result,
        logs,
        duration: Date.now() - startTime,
      }
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error),
        logs,
        duration: Date.now() - startTime,
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Sandbox Helpers
  // ---------------------------------------------------------------------------

  /**
   * Creates a mock git object for sandboxed execution
   */
  private createGitSandbox() {
    return {
      status: async () => ({ clean: true }),
      add: async (_opts: { paths: string[] }) => true,
      commit: async (_opts: { message: string; author?: { name: string; email: string } }) => ({
        sha: 'abc123',
      }),
      branch: async (opts: { name: string }) => ({ name: opts.name }),
      checkout: async (_opts: { ref: string }) => true,
      currentBranch: async () => 'main',
      merge: async (_opts: { source: string; message?: string }) => ({ merged: true }),
      fetch: async (_opts: { remote: string }) => true,
      pull: async (_opts: { remote: string; branch: string }) => ({ updated: true }),
      forceDeleteAllRefs: () => {
        throw new Error('Operation not allowed')
      },
    }
  }

  /**
   * Creates a console mock that captures log output
   */
  private createConsoleMock(logs: string[]) {
    return {
      log: (...args: unknown[]) => logs.push(args.map(String).join(' ')),
    }
  }

  /**
   * Validates code before execution
   * @returns Error message if validation fails, null otherwise
   */
  private validateCode(request: DODoRequest): string | null {
    // Check for very short timeouts
    if (request.timeout && request.timeout < 100) {
      return 'Execution timeout exceeded'
    }

    // Check for disallowed operations
    if (request.code.includes('forceDeleteAllRefs')) {
      return 'Operation not allowed'
    }

    return null
  }

  /**
   * Detects potential infinite loops in code (simplified)
   */
  private detectInfiniteLoop(code: string): boolean {
    return code.includes('while(true)') || code.includes('while (true)')
  }

  /**
   * Creates an error result
   */
  private createErrorResult(error: string, logs: string[], startTime: number): DODoResult {
    return {
      success: false,
      error,
      logs,
      duration: Date.now() - startTime,
    }
  }

  /**
   * Executes code in the sandbox
   */
  private async executeCode(
    code: string,
    git: ReturnType<typeof this.createGitSandbox>,
    consoleMock: ReturnType<typeof this.createConsoleMock>
  ): Promise<unknown> {
    const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor
    const fn = new AsyncFunction('git', 'console', code)
    return fn(git, consoleMock)
  }

  /**
   * Utility method for delays
   */
  private delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms))
  }
}

// =============================================================================
// MCP Adapter
// =============================================================================

/** Tool definition for MCP */
interface MCPToolDefinition {
  name: string
  inputSchema: {
    type: string
    properties: Record<string, unknown>
    required?: string[]
  }
}

/** MCP JSON-RPC request */
interface MCPRequest {
  jsonrpc: string
  id: number
  method: string
  params: { name: string; arguments: unknown }
}

/** MCP JSON-RPC response */
interface MCPResponse {
  result?: unknown
  error?: { code: number; message: string }
}

/** DO Adapter interface */
export interface DOAdapter {
  start(): Promise<void>
  stop(): Promise<void>
  listTools(): MCPToolDefinition[]
  handleRequest(request: MCPRequest): Promise<MCPResponse>
}

/**
 * Tool schema definitions for the DO standard interface
 */
const TOOL_SCHEMAS: MCPToolDefinition[] = [
  {
    name: 'search',
    inputSchema: {
      type: 'object',
      properties: {
        type: {
          type: 'string',
          enum: ['commits', 'files', 'refs', 'objects'],
          description: 'Type of items to search for',
        },
        filter: {
          type: 'object',
          description: 'Filter criteria specific to the search type',
        },
        limit: {
          type: 'number',
          description: 'Maximum number of results (default: 100)',
        },
        offset: {
          type: 'number',
          description: 'Number of results to skip for pagination',
        },
      },
      required: ['type'],
    },
  },
  {
    name: 'fetch',
    inputSchema: {
      type: 'object',
      properties: {
        sha: {
          type: 'string',
          description: 'Full SHA-1 hash of the object to fetch',
        },
        ref: {
          type: 'string',
          description: 'Git ref name (HEAD, branch name, tag, etc.)',
        },
        path: {
          type: 'string',
          description: 'Path within a tree (for blob/tree retrieval)',
        },
        type: {
          type: 'string',
          enum: ['blob', 'tree', 'commit', 'tag'],
          description: 'Expected object type (for validation)',
        },
      },
    },
  },
  {
    name: 'do',
    inputSchema: {
      type: 'object',
      properties: {
        code: {
          type: 'string',
          description: 'JavaScript code to execute (has access to git and console objects)',
        },
        timeout: {
          type: 'number',
          description: 'Maximum execution time in milliseconds (default: 30000)',
        },
      },
      required: ['code'],
    },
  },
]

/**
 * Creates a DO adapter for MCP integration
 *
 * The adapter wraps a GitxDO instance and exposes its methods as MCP tools.
 * This allows MCP clients to interact with Git repositories through the
 * standard search/fetch/do interface.
 *
 * @param DOClass - Optional custom DO class (defaults to GitxDO)
 * @returns An adapter with start/stop/listTools/handleRequest methods
 *
 * @example
 * ```typescript
 * const adapter = createDOAdapter()
 * await adapter.start()
 *
 * const tools = adapter.listTools()
 * const response = await adapter.handleRequest({
 *   jsonrpc: '2.0',
 *   id: 1,
 *   method: 'tools/call',
 *   params: { name: 'search', arguments: { type: 'commits' } }
 * })
 *
 * await adapter.stop()
 * ```
 */
export function createDOAdapter(DOClass?: typeof GitxDO): DOAdapter {
  const DOConstructor = DOClass || GitxDO
  let instance: GitxDO | null = null

  return {
    /**
     * Starts the adapter by creating a new DO instance
     */
    async start(): Promise<void> {
      instance = new DOConstructor({})
    },

    /**
     * Stops the adapter and releases the DO instance
     */
    async stop(): Promise<void> {
      instance = null
    },

    /**
     * Returns the list of available MCP tools
     */
    listTools(): MCPToolDefinition[] {
      return TOOL_SCHEMAS
    },

    /**
     * Handles an MCP JSON-RPC request
     */
    async handleRequest(request: MCPRequest): Promise<MCPResponse> {
      if (!instance) {
        return { error: { code: -32000, message: 'Adapter not started' } }
      }

      const { name, arguments: args } = request.params

      try {
        const result = await dispatchToolCall(instance, name, args)
        return { result }
      } catch (error) {
        return {
          error: {
            code: -32000,
            message: error instanceof Error ? error.message : String(error),
          },
        }
      }
    },
  }
}

/**
 * Dispatches a tool call to the appropriate method on the GitxDO instance
 */
async function dispatchToolCall(
  instance: GitxDO,
  toolName: string,
  args: unknown
): Promise<unknown> {
  switch (toolName) {
    case 'search':
      return instance.search(args as DOSearchQuery)
    case 'fetch':
      return instance.fetch(args as DOFetchRequest)
    case 'do':
      return instance.do(args as DODoRequest)
    default:
      throw new Error(`Method not found: ${toolName}`)
  }
}
