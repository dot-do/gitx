/**
 * @fileoverview Git Credential Helper Support
 *
 * This module implements Git credential helper support for storing and retrieving
 * authentication credentials from external tools. It follows the Git credential
 * helper protocol specification.
 *
 * @module wire/credential-helper
 *
 * ## Credential Helper Protocol
 *
 * Git credential helpers communicate via stdin/stdout with a simple key-value
 * format:
 *
 * ```
 * protocol=https
 * host=github.com
 * username=alice
 * password=secret123
 * ```
 *
 * ## Operations
 *
 * - **fill**: Request credentials from helper
 * - **approve**: Store credentials after successful auth
 * - **reject**: Remove stored credentials after auth failure
 *
 * ## Supported Helpers
 *
 * - System credential stores (macOS Keychain, Windows Credential Manager)
 * - Git credential managers
 * - Custom helper scripts
 * - In-memory cache
 *
 * @see {@link https://git-scm.com/docs/git-credential} Git Credential Documentation
 * @see {@link https://git-scm.com/docs/gitcredentials} Git Credentials Configuration
 *
 * @example Basic usage
 * ```typescript
 * import { CredentialHelper, fillCredentials, approveCredentials } from './wire/credential-helper'
 *
 * // Create helper instance
 * const helper = new CredentialHelper({ helpers: ['store', 'cache --timeout=300'] })
 *
 * // Fill credentials for a URL
 * const creds = await fillCredentials(helper, 'https://github.com/user/repo.git')
 * if (creds) {
 *   console.log(`Username: ${creds.username}`)
 * }
 *
 * // After successful auth
 * await approveCredentials(helper, creds)
 *
 * // After failed auth
 * await rejectCredentials(helper, creds)
 * ```
 */
/**
 * Protocol types supported by credentials.
 *
 * @description
 * Common protocol types:
 * - `https`: HTTPS URLs
 * - `http`: HTTP URLs (not recommended for auth)
 * - `ssh`: SSH URLs (typically use key-based auth)
 */
export type CredentialProtocol = 'https' | 'http' | 'ssh' | string;
/**
 * Credential operations that can be performed.
 *
 * @description
 * - `get`: Alias for `fill` - retrieve credentials
 * - `fill`: Request credentials from helper
 * - `store`: Alias for `approve` - store after successful auth
 * - `approve`: Store credentials after successful authentication
 * - `erase`: Alias for `reject` - remove after failed auth
 * - `reject`: Remove stored credentials after auth failure
 */
export type CredentialOperation = 'get' | 'fill' | 'store' | 'approve' | 'erase' | 'reject';
/**
 * Credential data structure.
 *
 * @description
 * Contains authentication information for a specific host/path.
 * All fields are optional as helpers may only provide partial data.
 *
 * @example
 * ```typescript
 * const credential: Credential = {
 *   protocol: 'https',
 *   host: 'github.com',
 *   username: 'alice',
 *   password: 'personal-access-token'
 * }
 * ```
 */
export interface Credential {
    /** Protocol (e.g., 'https', 'http', 'ssh') */
    protocol?: CredentialProtocol;
    /** Hostname (e.g., 'github.com', 'gitlab.example.org') */
    host?: string;
    /** Port number if non-standard */
    port?: number;
    /** URL path (for path-based matching) */
    path?: string;
    /** Username for authentication */
    username?: string;
    /** Password or token for authentication */
    password?: string;
    /** OAuth token (alternative to password) */
    oauth_token?: string;
    /** OAuth refresh token */
    oauth_refresh_token?: string;
    /** Token expiry timestamp */
    password_expiry_utc?: number;
    /** Whether credentials should be stored */
    quit?: boolean;
}
/**
 * Credential helper configuration.
 *
 * @description
 * Configuration for credential helper behavior including:
 * - List of helper commands to try
 * - URL-specific credential settings
 * - Timeout and caching options
 *
 * @example
 * ```typescript
 * const config: CredentialHelperConfig = {
 *   helpers: ['osxkeychain', 'store'],
 *   useHttpPath: false,
 *   timeout: 30000
 * }
 * ```
 */
export interface CredentialHelperConfig {
    /** List of credential helper commands to try (in order) */
    helpers?: string[];
    /** Whether to include URL path in credential lookup */
    useHttpPath?: boolean;
    /** Timeout in milliseconds for helper operations */
    timeout?: number;
    /** Default username if not provided by helper */
    defaultUsername?: string;
    /** URL-specific configurations */
    urlConfigs?: Map<string, CredentialUrlConfig>;
}
/**
 * URL-specific credential configuration.
 *
 * @description
 * Allows per-URL credential settings, matching Git's
 * `credential.<url>.*` configuration options.
 *
 * @example
 * ```typescript
 * // In .gitconfig:
 * // [credential "https://github.com"]
 * //   username = alice
 * //   helper = osxkeychain
 *
 * const urlConfig: CredentialUrlConfig = {
 *   urlPattern: 'https://github.com',
 *   username: 'alice',
 *   helper: 'osxkeychain'
 * }
 * ```
 */
export interface CredentialUrlConfig {
    /** URL pattern to match (prefix matching) */
    urlPattern: string;
    /** Pre-configured username for this URL */
    username?: string;
    /** Specific helper for this URL (overrides default) */
    helper?: string;
    /** Whether to use HTTP path for this URL */
    useHttpPath?: boolean;
}
/**
 * Result of a credential fill operation.
 *
 * @description
 * Contains the filled credentials along with metadata about
 * which helper provided them.
 */
export interface CredentialFillResult {
    /** The filled credentials */
    credential: Credential;
    /** Name of the helper that provided credentials */
    helperUsed?: string;
    /** Whether credentials were found */
    found: boolean;
}
/**
 * Result of a credential approve/reject operation.
 *
 * @description
 * Contains information about which helpers were notified
 * of the credential status.
 */
export interface CredentialActionResult {
    /** Whether the operation succeeded */
    success: boolean;
    /** Helpers that were notified */
    helpersNotified: string[];
    /** Any errors that occurred */
    errors?: Error[];
}
/**
 * Credential helper executor interface.
 *
 * @description
 * Interface for executing credential helper commands.
 * Implementations can use different mechanisms (subprocess, WASM, etc.)
 *
 * @example
 * ```typescript
 * const executor: CredentialHelperExecutor = {
 *   async execute(helper, operation, input) {
 *     // Execute helper and return output
 *     return { output: 'username=alice\npassword=secret\n' }
 *   }
 * }
 * ```
 */
export interface CredentialHelperExecutor {
    /**
     * Execute a credential helper command.
     * @param helper - Helper command (e.g., 'osxkeychain', 'cache --timeout=300')
     * @param operation - Operation to perform (fill, approve, reject)
     * @param input - Input to send to helper (credential key-value format)
     * @returns Output from helper (credential key-value format)
     */
    execute(helper: string, operation: CredentialOperation, input: string): Promise<CredentialHelperExecuteResult>;
}
/**
 * Result from credential helper execution.
 */
export interface CredentialHelperExecuteResult {
    /** Output from the helper */
    output: string;
    /** Exit code if available */
    exitCode?: number;
    /** Error message if execution failed */
    error?: string;
}
/**
 * Known credential helper names.
 */
export declare const KNOWN_HELPERS: {
    /** macOS Keychain */
    readonly OSXKEYCHAIN: "osxkeychain";
    /** Windows Credential Manager */
    readonly WINCRED: "wincred";
    /** Linux Secret Service (libsecret) */
    readonly LIBSECRET: "libsecret";
    /** Git credential store (plain text file) */
    readonly STORE: "store";
    /** Git credential cache (in-memory daemon) */
    readonly CACHE: "cache";
    /** Git Credential Manager */
    readonly GCM: "manager";
    /** Git Credential Manager Core */
    readonly GCM_CORE: "manager-core";
};
/**
 * Default timeout for helper operations (30 seconds).
 */
export declare const DEFAULT_HELPER_TIMEOUT = 30000;
/**
 * Serialize a credential to Git credential format.
 *
 * @description
 * Converts a Credential object to the key=value format used by
 * Git credential helpers. Only non-empty values are included.
 *
 * @param credential - Credential to serialize
 * @returns Git credential format string
 *
 * @example
 * ```typescript
 * const cred: Credential = {
 *   protocol: 'https',
 *   host: 'github.com',
 *   username: 'alice',
 *   password: 'secret'
 * }
 *
 * const serialized = serializeCredential(cred)
 * // "protocol=https\nhost=github.com\nusername=alice\npassword=secret\n"
 * ```
 */
export declare function serializeCredential(credential: Credential): string;
/**
 * Parse a credential from Git credential format.
 *
 * @description
 * Parses the key=value format output from Git credential helpers
 * into a Credential object.
 *
 * @param input - Git credential format string
 * @returns Parsed Credential object
 *
 * @example
 * ```typescript
 * const input = "protocol=https\nhost=github.com\nusername=alice\npassword=secret\n"
 * const cred = parseCredential(input)
 * // { protocol: 'https', host: 'github.com', username: 'alice', password: 'secret' }
 * ```
 */
export declare function parseCredential(input: string): Credential;
/**
 * Parse a URL into credential components.
 *
 * @description
 * Extracts protocol, host, port, path, and embedded username
 * from a Git remote URL.
 *
 * @param url - Git remote URL
 * @param options - Parsing options
 * @returns Credential object with URL components
 *
 * @example
 * ```typescript
 * const cred = parseUrlToCredential('https://alice@github.com:443/repo.git')
 * // { protocol: 'https', host: 'github.com', port: 443, path: '/repo.git', username: 'alice' }
 * ```
 */
export declare function parseUrlToCredential(url: string, options?: {
    useHttpPath?: boolean;
}): Credential;
/**
 * In-memory credential cache.
 *
 * @description
 * Provides an in-memory cache for credentials with optional TTL.
 * This is used as a fallback when no system credential helpers
 * are available, or as a first-level cache before checking
 * persistent helpers.
 *
 * @example
 * ```typescript
 * const cache = new CredentialCache({ defaultTTL: 300000 }) // 5 minutes
 *
 * // Store credentials
 * cache.store({
 *   protocol: 'https',
 *   host: 'github.com',
 *   username: 'alice',
 *   password: 'secret'
 * })
 *
 * // Retrieve credentials
 * const cred = cache.get({ protocol: 'https', host: 'github.com' })
 *
 * // Remove credentials
 * cache.erase({ protocol: 'https', host: 'github.com' })
 * ```
 */
export declare class CredentialCache {
    private cache;
    private defaultTTL;
    /**
     * Create a new credential cache.
     * @param options - Cache options
     */
    constructor(options?: {
        defaultTTL?: number;
    });
    /**
     * Generate cache key from credential components.
     * @internal
     */
    private getCacheKey;
    /**
     * Get credentials from cache.
     * @param query - Credential query (protocol, host, etc.)
     * @returns Cached credential or undefined
     */
    get(query: Credential): Credential | undefined;
    /**
     * Store credentials in cache.
     * @param credential - Credential to store
     * @param ttl - Optional TTL override
     */
    store(credential: Credential, ttl?: number): void;
    /**
     * Remove credentials from cache.
     * @param credential - Credential to remove
     */
    erase(credential: Credential): void;
    /**
     * Clear all cached credentials.
     */
    clear(): void;
    /**
     * Get number of cached credentials.
     */
    get size(): number;
}
/**
 * Credential helper manager.
 *
 * @description
 * Manages credential operations across multiple credential helpers.
 * Implements the Git credential helper protocol for fill, approve,
 * and reject operations.
 *
 * **Helper Resolution Order**:
 * 1. In-memory cache
 * 2. URL-specific helpers
 * 3. Default helpers (in order)
 *
 * @example
 * ```typescript
 * const helper = new CredentialHelper({
 *   helpers: ['osxkeychain', 'cache --timeout=300'],
 *   useHttpPath: false
 * })
 *
 * // Get credentials
 * const creds = await helper.fill('https://github.com/user/repo.git')
 *
 * // Approve after successful auth
 * await helper.approve(creds)
 *
 * // Reject after failed auth
 * await helper.reject(creds)
 * ```
 */
export declare class CredentialHelper {
    private config;
    private cache;
    private executor?;
    /**
     * Create a new credential helper manager.
     * @param config - Configuration options
     * @param executor - Optional custom executor for helper commands
     */
    constructor(config?: CredentialHelperConfig, executor?: CredentialHelperExecutor);
    /**
     * Fill credentials for a URL.
     *
     * @description
     * Attempts to get credentials from:
     * 1. In-memory cache
     * 2. URL-specific helper (if configured)
     * 3. Default helpers (in order)
     *
     * @param url - Git remote URL or credential query
     * @returns Fill result with credentials
     *
     * @example
     * ```typescript
     * const result = await helper.fill('https://github.com/user/repo.git')
     * if (result.found) {
     *   console.log(`Using credentials from: ${result.helperUsed}`)
     * }
     * ```
     */
    fill(url: string | Credential): Promise<CredentialFillResult>;
    /**
     * Approve credentials after successful authentication.
     *
     * @description
     * Notifies all configured helpers to store the credentials
     * for future use. Called after successful authentication.
     *
     * @param credential - Credentials to store
     * @returns Action result
     *
     * @example
     * ```typescript
     * await helper.approve({
     *   protocol: 'https',
     *   host: 'github.com',
     *   username: 'alice',
     *   password: 'secret'
     * })
     * ```
     */
    approve(credential: Credential): Promise<CredentialActionResult>;
    /**
     * Reject credentials after failed authentication.
     *
     * @description
     * Notifies all configured helpers to remove the credentials.
     * Called after authentication failure to prevent reuse of
     * invalid credentials.
     *
     * @param credential - Credentials to remove
     * @returns Action result
     *
     * @example
     * ```typescript
     * await helper.reject({
     *   protocol: 'https',
     *   host: 'github.com',
     *   username: 'alice'
     * })
     * ```
     */
    reject(credential: Credential): Promise<CredentialActionResult>;
    /**
     * Get helpers applicable for a URL/credential.
     * @internal
     */
    private getHelpersForUrl;
    /**
     * Find URL-specific configuration.
     * @internal
     */
    private findUrlConfig;
    /**
     * Execute a credential helper.
     * @internal
     */
    private executeHelper;
    /**
     * Set the helper executor.
     * @param executor - Executor instance
     */
    setExecutor(executor: CredentialHelperExecutor): void;
    /**
     * Add a helper to the list.
     * @param helper - Helper command
     */
    addHelper(helper: string): void;
    /**
     * Remove a helper from the list.
     * @param helper - Helper command
     */
    removeHelper(helper: string): void;
    /**
     * Clear the in-memory cache.
     */
    clearCache(): void;
    /**
     * Get the current configuration.
     */
    getConfig(): CredentialHelperConfig;
}
/**
 * Fill credentials using a helper.
 *
 * @description
 * Convenience function for filling credentials.
 *
 * @param helper - Credential helper instance
 * @param url - Git remote URL
 * @returns Filled credentials
 *
 * @example
 * ```typescript
 * const creds = await fillCredentials(helper, 'https://github.com/user/repo.git')
 * if (creds.found) {
 *   console.log(`Username: ${creds.credential.username}`)
 * }
 * ```
 */
export declare function fillCredentials(helper: CredentialHelper, url: string): Promise<CredentialFillResult>;
/**
 * Approve credentials after successful auth.
 *
 * @description
 * Convenience function for approving credentials.
 *
 * @param helper - Credential helper instance
 * @param credential - Credentials to approve
 * @returns Action result
 */
export declare function approveCredentials(helper: CredentialHelper, credential: Credential): Promise<CredentialActionResult>;
/**
 * Reject credentials after failed auth.
 *
 * @description
 * Convenience function for rejecting credentials.
 *
 * @param helper - Credential helper instance
 * @param credential - Credentials to reject
 * @returns Action result
 */
export declare function rejectCredentials(helper: CredentialHelper, credential: Credential): Promise<CredentialActionResult>;
/**
 * Parse credential helper configuration from git config.
 *
 * @description
 * Parses git config format for credential settings:
 * - `credential.helper`: List of helpers to use
 * - `credential.useHttpPath`: Whether to use path in lookups
 * - `credential.username`: Default username
 * - `credential.<url>.*`: URL-specific settings
 *
 * @param gitConfig - Git config content
 * @returns Credential helper configuration
 *
 * @example
 * ```typescript
 * const config = `
 * [credential]
 *   helper = osxkeychain
 *   helper = cache --timeout=300
 * [credential "https://github.com"]
 *   username = alice
 * `
 *
 * const credConfig = parseGitCredentialConfig(config)
 * // { helpers: ['osxkeychain', 'cache --timeout=300'], urlConfigs: ... }
 * ```
 */
export declare function parseGitCredentialConfig(gitConfig: string): CredentialHelperConfig;
/**
 * Create credential helper from git config.
 *
 * @description
 * Convenience function to create a CredentialHelper instance
 * from git config content.
 *
 * @param gitConfig - Git config content
 * @param executor - Optional custom executor
 * @returns Configured credential helper
 *
 * @example
 * ```typescript
 * const helper = createCredentialHelperFromConfig(gitConfig)
 * const creds = await helper.fill('https://github.com/user/repo.git')
 * ```
 */
export declare function createCredentialHelperFromConfig(gitConfig: string, executor?: CredentialHelperExecutor): CredentialHelper;
//# sourceMappingURL=credential-helper.d.ts.map