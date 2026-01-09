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
/** Valid search query types */
export type DOSearchType = 'commits' | 'files' | 'refs' | 'objects';
/** Valid Git object types */
export type DOObjectType = 'blob' | 'tree' | 'commit' | 'tag';
/**
 * Query parameters for the search() method
 */
export interface DOSearchQuery {
    /** Type of items to search for */
    type: DOSearchType;
    /** Filter criteria specific to the search type */
    filter?: Record<string, unknown>;
    /** Maximum number of results to return (default: 100) */
    limit?: number;
    /** Number of results to skip for pagination */
    offset?: number;
}
/**
 * Result from the search() method
 */
export interface DOSearchResult<T = unknown> {
    /** Array of matching items */
    items: T[];
    /** Total number of matches (may exceed items.length) */
    total: number;
    /** Whether more results are available beyond the current page */
    hasMore: boolean;
}
/**
 * Request parameters for the fetch() method
 */
export interface DOFetchRequest {
    /** Git ref name (e.g., 'HEAD', 'main', 'refs/heads/main') */
    ref?: string;
    /** Full SHA-1 hash of the object */
    sha?: string;
    /** Path within a tree (for blob/tree retrieval) */
    path?: string;
    /** Expected object type (for type validation) */
    type?: DOObjectType;
}
/**
 * Result from the fetch() method
 */
export interface DOFetchResult<T = unknown> {
    /** SHA-1 hash of the fetched object */
    sha: string;
    /** Type of the object (blob, tree, commit, tag) */
    type: string;
    /** Object data (structure depends on type) */
    data: T;
    /** Size of the object in bytes */
    size: number;
}
/**
 * Request parameters for the do() method
 */
export interface DODoRequest {
    /** JavaScript code to execute (has access to 'git' and 'console' objects) */
    code: string;
    /** Maximum execution time in milliseconds (default: 30000) */
    timeout?: number;
}
/**
 * Result from the do() method
 */
export interface DODoResult<T = unknown> {
    /** Whether execution completed successfully */
    success: boolean;
    /** Return value from the executed code */
    result?: T;
    /** Error message if execution failed */
    error?: string;
    /** Captured console.log output */
    logs: string[];
    /** Execution duration in milliseconds */
    duration: number;
}
/**
 * Base class for Durable Objects with standard search/fetch/do interface.
 * Extend this class to create domain-specific DO implementations.
 */
export declare class DOBaseClass {
    /** Environment configuration passed to the DO */
    protected env: unknown;
    constructor(env: unknown);
}
/**
 * Default git operations that are allowed in the sandboxed execution context.
 * These represent safe, standard git operations.
 */
export declare const DEFAULT_GIT_OPERATIONS: readonly string[];
/**
 * Configuration options for GitxDO
 */
export interface GitxDOConfig {
    /** Override the default allowed methods (replaces defaults) */
    allowedMethods?: string[];
    /** Add methods to the default allowed list */
    additionalMethods?: string[];
}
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
export declare class GitxDO extends DOBaseClass {
    /** List of allowed git operations in the sandbox */
    readonly allowedMethods: string[];
    /**
     * Creates a new GitxDO instance
     *
     * @param env - Environment configuration (can also contain GitxDOConfig properties)
     * @param config - Optional configuration for allowed methods
     */
    constructor(env: unknown, config?: GitxDOConfig);
    /**
     * Resolves the allowed methods based on configuration
     */
    private resolveAllowedMethods;
    /**
     * Check if a method is allowed in the sandbox execution context
     *
     * @param method - The method name to check
     * @returns true if the method is allowed, false otherwise
     */
    isMethodAllowed(method: string): boolean;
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
    search(query: DOSearchQuery): Promise<DOSearchResult>;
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
    fetch(request: DOFetchRequest): Promise<DOFetchResult>;
    /**
     * Resolves the object type based on the request parameters
     */
    private resolveObjectType;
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
    do(request: DODoRequest): Promise<DODoResult>;
    /**
     * Creates a mock git object for sandboxed execution
     */
    private createGitSandbox;
    /**
     * Creates a console mock that captures log output
     */
    private createConsoleMock;
    /**
     * Validates code before execution
     * @returns Error message if validation fails, null otherwise
     */
    private validateCode;
    /**
     * Detects potential infinite loops in code (simplified)
     */
    private detectInfiniteLoop;
    /**
     * Creates an error result
     */
    private createErrorResult;
    /**
     * Executes code in the sandbox
     */
    private executeCode;
    /**
     * Utility method for delays
     */
    private delay;
}
/** Tool definition for MCP */
interface MCPToolDefinition {
    name: string;
    inputSchema: {
        type: string;
        properties: Record<string, unknown>;
        required?: string[];
    };
}
/** MCP JSON-RPC request */
interface MCPRequest {
    jsonrpc: string;
    id: number;
    method: string;
    params: {
        name: string;
        arguments: unknown;
    };
}
/** MCP JSON-RPC response */
interface MCPResponse {
    result?: unknown;
    error?: {
        code: number;
        message: string;
    };
}
/** DO Adapter interface */
export interface DOAdapter {
    start(): Promise<void>;
    stop(): Promise<void>;
    listTools(): MCPToolDefinition[];
    handleRequest(request: MCPRequest): Promise<MCPResponse>;
}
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
export declare function createDOAdapter(DOClass?: typeof GitxDO): DOAdapter;
export {};
//# sourceMappingURL=do-standard.d.ts.map