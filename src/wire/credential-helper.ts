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

// ============================================================================
// Types and Interfaces
// ============================================================================

/**
 * Protocol types supported by credentials.
 *
 * @description
 * Common protocol types:
 * - `https`: HTTPS URLs
 * - `http`: HTTP URLs (not recommended for auth)
 * - `ssh`: SSH URLs (typically use key-based auth)
 */
export type CredentialProtocol = 'https' | 'http' | 'ssh' | string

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
export type CredentialOperation = 'get' | 'fill' | 'store' | 'approve' | 'erase' | 'reject'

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
  protocol?: CredentialProtocol
  /** Hostname (e.g., 'github.com', 'gitlab.example.org') */
  host?: string
  /** Port number if non-standard */
  port?: number
  /** URL path (for path-based matching) */
  path?: string
  /** Username for authentication */
  username?: string
  /** Password or token for authentication */
  password?: string
  /** OAuth token (alternative to password) */
  oauth_token?: string
  /** OAuth refresh token */
  oauth_refresh_token?: string
  /** Token expiry timestamp */
  password_expiry_utc?: number
  /** Whether credentials should be stored */
  quit?: boolean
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
  helpers?: string[]
  /** Whether to include URL path in credential lookup */
  useHttpPath?: boolean
  /** Timeout in milliseconds for helper operations */
  timeout?: number
  /** Default username if not provided by helper */
  defaultUsername?: string
  /** URL-specific configurations */
  urlConfigs?: Map<string, CredentialUrlConfig>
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
  urlPattern: string
  /** Pre-configured username for this URL */
  username?: string
  /** Specific helper for this URL (overrides default) */
  helper?: string
  /** Whether to use HTTP path for this URL */
  useHttpPath?: boolean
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
  credential: Credential
  /** Name of the helper that provided credentials */
  helperUsed?: string
  /** Whether credentials were found */
  found: boolean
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
  success: boolean
  /** Helpers that were notified */
  helpersNotified: string[]
  /** Any errors that occurred */
  errors?: Error[]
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
  execute(
    helper: string,
    operation: CredentialOperation,
    input: string
  ): Promise<CredentialHelperExecuteResult>
}

/**
 * Result from credential helper execution.
 */
export interface CredentialHelperExecuteResult {
  /** Output from the helper */
  output: string
  /** Exit code if available */
  exitCode?: number
  /** Error message if execution failed */
  error?: string
}

// ============================================================================
// Constants
// ============================================================================

/**
 * Known credential helper names.
 */
export const KNOWN_HELPERS = {
  /** macOS Keychain */
  OSXKEYCHAIN: 'osxkeychain',
  /** Windows Credential Manager */
  WINCRED: 'wincred',
  /** Linux Secret Service (libsecret) */
  LIBSECRET: 'libsecret',
  /** Git credential store (plain text file) */
  STORE: 'store',
  /** Git credential cache (in-memory daemon) */
  CACHE: 'cache',
  /** Git Credential Manager */
  GCM: 'manager',
  /** Git Credential Manager Core */
  GCM_CORE: 'manager-core',
} as const

/**
 * Default timeout for helper operations (30 seconds).
 */
export const DEFAULT_HELPER_TIMEOUT = 30000

// ============================================================================
// Credential Serialization
// ============================================================================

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
export function serializeCredential(credential: Credential): string {
  const lines: string[] = []

  if (credential.protocol) lines.push(`protocol=${credential.protocol}`)
  if (credential.host) lines.push(`host=${credential.host}`)
  if (credential.port) lines.push(`port=${credential.port}`)
  if (credential.path) lines.push(`path=${credential.path}`)
  if (credential.username) lines.push(`username=${credential.username}`)
  if (credential.password) lines.push(`password=${credential.password}`)
  if (credential.oauth_token) lines.push(`oauth_token=${credential.oauth_token}`)
  if (credential.oauth_refresh_token) {
    lines.push(`oauth_refresh_token=${credential.oauth_refresh_token}`)
  }
  if (credential.password_expiry_utc !== undefined) {
    lines.push(`password_expiry_utc=${credential.password_expiry_utc}`)
  }
  if (credential.quit !== undefined) {
    lines.push(`quit=${credential.quit ? '1' : '0'}`)
  }

  // Add trailing newline for proper format
  return lines.length > 0 ? lines.join('\n') + '\n' : ''
}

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
export function parseCredential(input: string): Credential {
  const credential: Credential = {}
  const lines = input.split('\n')

  for (const line of lines) {
    const trimmed = line.trim()
    if (!trimmed || !trimmed.includes('=')) continue

    const eqIndex = trimmed.indexOf('=')
    const key = trimmed.slice(0, eqIndex)
    const value = trimmed.slice(eqIndex + 1)

    switch (key) {
      case 'protocol':
        credential.protocol = value
        break
      case 'host':
        credential.host = value
        break
      case 'port':
        credential.port = parseInt(value, 10)
        break
      case 'path':
        credential.path = value
        break
      case 'username':
        credential.username = value
        break
      case 'password':
        credential.password = value
        break
      case 'oauth_token':
        credential.oauth_token = value
        break
      case 'oauth_refresh_token':
        credential.oauth_refresh_token = value
        break
      case 'password_expiry_utc':
        credential.password_expiry_utc = parseInt(value, 10)
        break
      case 'quit':
        credential.quit = value === '1' || value === 'true'
        break
    }
  }

  return credential
}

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
export function parseUrlToCredential(
  url: string,
  options?: { useHttpPath?: boolean }
): Credential {
  const credential: Credential = {}

  try {
    // Handle SSH URLs (git@host:path format)
    if (url.includes('@') && url.includes(':') && !url.includes('://')) {
      const sshMatch = url.match(/^([^@]+)@([^:]+):(.+)$/)
      if (sshMatch) {
        credential.protocol = 'ssh'
        credential.username = sshMatch[1]
        credential.host = sshMatch[2]
        if (options?.useHttpPath) {
          credential.path = '/' + sshMatch[3]
        }
        return credential
      }
    }

    // Parse as URL
    const parsed = new URL(url)

    credential.protocol = parsed.protocol.replace(':', '')
    credential.host = parsed.hostname

    // Extract port if non-standard
    if (parsed.port) {
      credential.port = parseInt(parsed.port, 10)
    }

    // Extract username from URL if present
    if (parsed.username) {
      credential.username = decodeURIComponent(parsed.username)
    }

    // Extract password from URL if present (not recommended but supported)
    if (parsed.password) {
      credential.password = decodeURIComponent(parsed.password)
    }

    // Include path if configured
    if (options?.useHttpPath && parsed.pathname) {
      credential.path = parsed.pathname
    }
  } catch {
    // If URL parsing fails, try to extract host directly
    const hostMatch = url.match(/:\/\/([^@/]+@)?([^/:]+)/)
    if (hostMatch) {
      credential.host = hostMatch[2]
      if (hostMatch[1]) {
        credential.username = hostMatch[1].replace('@', '')
      }
    }
  }

  return credential
}

// ============================================================================
// In-Memory Credential Cache
// ============================================================================

/**
 * In-memory credential cache entry.
 */
interface CacheEntry {
  credential: Credential
  expiresAt?: number
}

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
export class CredentialCache {
  private cache: Map<string, CacheEntry> = new Map()
  private defaultTTL: number

  /**
   * Create a new credential cache.
   * @param options - Cache options
   */
  constructor(options?: { defaultTTL?: number }) {
    // Default TTL: 15 minutes
    this.defaultTTL = options?.defaultTTL ?? 15 * 60 * 1000
  }

  /**
   * Generate cache key from credential components.
   * @internal
   */
  private getCacheKey(credential: Credential): string {
    const parts: string[] = []
    if (credential.protocol) parts.push(credential.protocol)
    if (credential.host) parts.push(credential.host)
    if (credential.port) parts.push(String(credential.port))
    if (credential.path) parts.push(credential.path)
    return parts.join(':')
  }

  /**
   * Get credentials from cache.
   * @param query - Credential query (protocol, host, etc.)
   * @returns Cached credential or undefined
   */
  get(query: Credential): Credential | undefined {
    const key = this.getCacheKey(query)
    const entry = this.cache.get(key)

    if (!entry) return undefined

    // Check expiry
    if (entry.expiresAt && Date.now() > entry.expiresAt) {
      this.cache.delete(key)
      return undefined
    }

    return entry.credential
  }

  /**
   * Store credentials in cache.
   * @param credential - Credential to store
   * @param ttl - Optional TTL override
   */
  store(credential: Credential, ttl?: number): void {
    const key = this.getCacheKey(credential)
    const expiresAt = credential.password_expiry_utc
      ? credential.password_expiry_utc * 1000
      : Date.now() + (ttl ?? this.defaultTTL)

    this.cache.set(key, {
      credential,
      expiresAt,
    })
  }

  /**
   * Remove credentials from cache.
   * @param credential - Credential to remove
   */
  erase(credential: Credential): void {
    const key = this.getCacheKey(credential)
    this.cache.delete(key)
  }

  /**
   * Clear all cached credentials.
   */
  clear(): void {
    this.cache.clear()
  }

  /**
   * Get number of cached credentials.
   */
  get size(): number {
    return this.cache.size
  }
}

// ============================================================================
// Credential Helper Class
// ============================================================================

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
export class CredentialHelper {
  private config: CredentialHelperConfig
  private cache: CredentialCache
  private executor?: CredentialHelperExecutor

  /**
   * Create a new credential helper manager.
   * @param config - Configuration options
   * @param executor - Optional custom executor for helper commands
   */
  constructor(config?: CredentialHelperConfig, executor?: CredentialHelperExecutor) {
    this.config = {
      helpers: config?.helpers ?? [],
      useHttpPath: config?.useHttpPath ?? false,
      timeout: config?.timeout ?? DEFAULT_HELPER_TIMEOUT,
      defaultUsername: config?.defaultUsername,
      urlConfigs: config?.urlConfigs ?? new Map(),
    }
    this.cache = new CredentialCache()
    this.executor = executor
  }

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
  async fill(url: string | Credential): Promise<CredentialFillResult> {
    // Parse URL if string
    const query = typeof url === 'string'
      ? parseUrlToCredential(url, { useHttpPath: this.config.useHttpPath })
      : url

    // Check in-memory cache first
    const cached = this.cache.get(query)
    if (cached && cached.username && cached.password) {
      return {
        credential: cached,
        helperUsed: 'cache',
        found: true,
      }
    }

    // Get applicable helpers
    const helpers = this.getHelpersForUrl(query)

    // Try each helper in order
    for (const helper of helpers) {
      try {
        const result = await this.executeHelper(helper, 'get', query)
        if (result && result.username && (result.password || result.oauth_token)) {
          // Check for quit signal
          if (result.quit) {
            return {
              credential: result,
              helperUsed: helper,
              found: true,
            }
          }

          // Merge with query (helper may not return all fields)
          const credential: Credential = {
            ...query,
            ...result,
          }

          // Cache the result
          this.cache.store(credential)

          return {
            credential,
            helperUsed: helper,
            found: true,
          }
        }
      } catch {
        // Continue to next helper on error
        continue
      }
    }

    // Apply default username if set
    if (this.config.defaultUsername && !query.username) {
      query.username = this.config.defaultUsername
    }

    return {
      credential: query,
      found: false,
    }
  }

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
  async approve(credential: Credential): Promise<CredentialActionResult> {
    // Store in cache
    this.cache.store(credential)

    const helpers = this.getHelpersForUrl(credential)
    const helpersNotified: string[] = []
    const errors: Error[] = []

    // Notify each helper
    for (const helper of helpers) {
      try {
        await this.executeHelper(helper, 'store', credential)
        helpersNotified.push(helper)
      } catch (e) {
        errors.push(e instanceof Error ? e : new Error(String(e)))
      }
    }

    return {
      success: errors.length === 0,
      helpersNotified,
      errors: errors.length > 0 ? errors : undefined,
    }
  }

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
  async reject(credential: Credential): Promise<CredentialActionResult> {
    // Remove from cache
    this.cache.erase(credential)

    const helpers = this.getHelpersForUrl(credential)
    const helpersNotified: string[] = []
    const errors: Error[] = []

    // Notify each helper
    for (const helper of helpers) {
      try {
        await this.executeHelper(helper, 'erase', credential)
        helpersNotified.push(helper)
      } catch (e) {
        errors.push(e instanceof Error ? e : new Error(String(e)))
      }
    }

    return {
      success: errors.length === 0,
      helpersNotified,
      errors: errors.length > 0 ? errors : undefined,
    }
  }

  /**
   * Get helpers applicable for a URL/credential.
   * @internal
   */
  private getHelpersForUrl(credential: Credential): string[] {
    // Check for URL-specific helper
    const urlConfig = this.findUrlConfig(credential)
    if (urlConfig?.helper) {
      return [urlConfig.helper]
    }

    return this.config.helpers ?? []
  }

  /**
   * Find URL-specific configuration.
   * @internal
   */
  private findUrlConfig(credential: Credential): CredentialUrlConfig | undefined {
    if (!this.config.urlConfigs) return undefined

    // Build URL for matching
    let url = ''
    if (credential.protocol) url += credential.protocol + '://'
    if (credential.host) url += credential.host
    if (credential.port) url += ':' + credential.port
    if (credential.path) url += credential.path

    // Find longest matching prefix
    let bestMatch: CredentialUrlConfig | undefined
    let bestMatchLength = 0

    this.config.urlConfigs.forEach((config, pattern) => {
      if (url.startsWith(pattern) && pattern.length > bestMatchLength) {
        bestMatch = config
        bestMatchLength = pattern.length
      }
    })

    return bestMatch
  }

  /**
   * Execute a credential helper.
   * @internal
   */
  private async executeHelper(
    helper: string,
    operation: CredentialOperation,
    credential: Credential
  ): Promise<Credential | undefined> {
    if (!this.executor) {
      // No executor configured - return undefined
      return undefined
    }

    const input = serializeCredential(credential)
    const result = await this.executor.execute(helper, operation, input)

    if (result.error || (result.exitCode !== undefined && result.exitCode !== 0)) {
      throw new Error(result.error || `Helper ${helper} failed with exit code ${result.exitCode}`)
    }

    if (!result.output || result.output.trim() === '') {
      return undefined
    }

    return parseCredential(result.output)
  }

  /**
   * Set the helper executor.
   * @param executor - Executor instance
   */
  setExecutor(executor: CredentialHelperExecutor): void {
    this.executor = executor
  }

  /**
   * Add a helper to the list.
   * @param helper - Helper command
   */
  addHelper(helper: string): void {
    this.config.helpers = this.config.helpers ?? []
    if (!this.config.helpers.includes(helper)) {
      this.config.helpers.push(helper)
    }
  }

  /**
   * Remove a helper from the list.
   * @param helper - Helper command
   */
  removeHelper(helper: string): void {
    if (this.config.helpers) {
      this.config.helpers = this.config.helpers.filter(h => h !== helper)
    }
  }

  /**
   * Clear the in-memory cache.
   */
  clearCache(): void {
    this.cache.clear()
  }

  /**
   * Get the current configuration.
   */
  getConfig(): CredentialHelperConfig {
    return { ...this.config }
  }
}

// ============================================================================
// Standalone Functions
// ============================================================================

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
export async function fillCredentials(
  helper: CredentialHelper,
  url: string
): Promise<CredentialFillResult> {
  return helper.fill(url)
}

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
export async function approveCredentials(
  helper: CredentialHelper,
  credential: Credential
): Promise<CredentialActionResult> {
  return helper.approve(credential)
}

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
export async function rejectCredentials(
  helper: CredentialHelper,
  credential: Credential
): Promise<CredentialActionResult> {
  return helper.reject(credential)
}

// ============================================================================
// Git Config Parsing
// ============================================================================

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
export function parseGitCredentialConfig(gitConfig: string): CredentialHelperConfig {
  const config: CredentialHelperConfig = {
    helpers: [],
    urlConfigs: new Map(),
  }

  const lines = gitConfig.split('\n')
  let currentSection = ''
  let currentUrlPattern = ''

  for (const line of lines) {
    const trimmed = line.trim()

    // Skip empty lines and comments
    if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith(';')) {
      continue
    }

    // Check for section header
    const sectionMatch = trimmed.match(/^\[([^\]]+)\]$/)
    if (sectionMatch) {
      const sectionFull = sectionMatch[1].trim()

      // Check for [credential] or [credential "url"]
      if (sectionFull === 'credential') {
        currentSection = 'credential'
        currentUrlPattern = ''
      } else if (sectionFull.startsWith('credential ')) {
        currentSection = 'credential-url'
        // Extract URL pattern (remove quotes)
        const urlMatch = sectionFull.match(/^credential\s+"([^"]+)"$/)
        currentUrlPattern = urlMatch ? urlMatch[1] : ''
      } else {
        currentSection = ''
        currentUrlPattern = ''
      }
      continue
    }

    // Parse key-value pairs
    if (!currentSection.startsWith('credential')) continue

    const kvMatch = trimmed.match(/^(\S+)\s*=\s*(.*)$/)
    if (!kvMatch) continue

    const [, key, value] = kvMatch

    if (currentSection === 'credential') {
      // Global credential settings
      switch (key.toLowerCase()) {
        case 'helper':
          config.helpers = config.helpers ?? []
          // Empty value clears helpers
          if (!value) {
            config.helpers = []
          } else {
            config.helpers.push(value)
          }
          break
        case 'usehttppath':
          config.useHttpPath = value === 'true' || value === '1'
          break
        case 'username':
          config.defaultUsername = value
          break
      }
    } else if (currentSection === 'credential-url' && currentUrlPattern) {
      // URL-specific settings
      let urlConfig = config.urlConfigs?.get(currentUrlPattern)
      if (!urlConfig) {
        urlConfig = { urlPattern: currentUrlPattern }
        config.urlConfigs?.set(currentUrlPattern, urlConfig)
      }

      switch (key.toLowerCase()) {
        case 'helper':
          urlConfig.helper = value
          break
        case 'username':
          urlConfig.username = value
          break
        case 'usehttppath':
          urlConfig.useHttpPath = value === 'true' || value === '1'
          break
      }
    }
  }

  return config
}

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
export function createCredentialHelperFromConfig(
  gitConfig: string,
  executor?: CredentialHelperExecutor
): CredentialHelper {
  const config = parseGitCredentialConfig(gitConfig)
  return new CredentialHelper(config, executor)
}
