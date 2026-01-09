/**
 * @fileoverview HTTP/HTTPS Proxy Support for Git Transport
 *
 * This module implements proxy configuration and support for Git HTTP/HTTPS
 * transport operations. It provides:
 *
 * - Proxy configuration parsing from git config and environment variables
 * - HTTP_PROXY, HTTPS_PROXY, and NO_PROXY support
 * - Proxy authentication (Basic auth)
 * - SOCKS proxy support (SOCKS4, SOCKS4a, SOCKS5)
 *
 * @module wire/proxy
 *
 * ## Configuration Sources (in order of precedence)
 *
 * 1. Programmatic configuration
 * 2. Git config (`http.proxy`, `https.proxy`, `http.<url>.proxy`)
 * 3. Environment variables (`HTTP_PROXY`, `HTTPS_PROXY`, `ALL_PROXY`)
 *
 * ## Supported Proxy Protocols
 *
 * - HTTP: `http://[user:pass@]host[:port]`
 * - HTTPS: `https://[user:pass@]host[:port]`
 * - SOCKS4: `socks4://host[:port]`
 * - SOCKS4a: `socks4a://host[:port]`
 * - SOCKS5: `socks5://[user:pass@]host[:port]`
 * - SOCKS (auto): `socks://[user:pass@]host[:port]`
 *
 * @see {@link https://git-scm.com/docs/git-config#Documentation/git-config.txt-httpproxy} Git HTTP Proxy Config
 *
 * @example Basic usage
 * ```typescript
 * import { ProxyConfig, getProxyForUrl, parseProxyUrl } from './wire/proxy'
 *
 * // Parse proxy configuration from environment
 * const config = ProxyConfig.fromEnvironment()
 *
 * // Get proxy for a specific URL
 * const proxy = config.getProxyForUrl('https://github.com/user/repo.git')
 * if (proxy) {
 *   console.log(`Using proxy: ${proxy.host}:${proxy.port}`)
 * }
 * ```
 */

// ============================================================================
// Types and Interfaces
// ============================================================================

/**
 * Proxy protocol types.
 *
 * @description
 * Supported proxy protocols:
 * - `http`: HTTP CONNECT proxy
 * - `https`: HTTPS CONNECT proxy
 * - `socks4`: SOCKS4 proxy (IP only, no hostname resolution)
 * - `socks4a`: SOCKS4a proxy (supports hostname resolution)
 * - `socks5`: SOCKS5 proxy (supports authentication and UDP)
 * - `socks`: Auto-detect SOCKS version (defaults to SOCKS5)
 */
export type ProxyProtocol = 'http' | 'https' | 'socks4' | 'socks4a' | 'socks5' | 'socks'

/**
 * Parsed proxy URL components.
 *
 * @description
 * Contains all components extracted from a proxy URL including
 * optional authentication credentials.
 *
 * @example
 * ```typescript
 * const proxy: ProxyUrl = {
 *   protocol: 'http',
 *   host: 'proxy.example.com',
 *   port: 8080,
 *   username: 'user',
 *   password: 'pass'
 * }
 * ```
 */
export interface ProxyUrl {
  /** Proxy protocol (http, https, socks, etc.) */
  protocol: ProxyProtocol
  /** Proxy hostname or IP address */
  host: string
  /** Proxy port */
  port: number
  /** Username for proxy authentication (optional) */
  username?: string
  /** Password for proxy authentication (optional) */
  password?: string
  /** Original proxy URL string */
  original: string
}

/**
 * NO_PROXY entry matching configuration.
 *
 * @description
 * Represents a single entry from the NO_PROXY list. Entries can be:
 * - Hostname: `example.com` (matches exactly)
 * - Domain suffix: `.example.com` (matches subdomains)
 * - IP address: `192.168.1.1`
 * - IP range with CIDR: `192.168.0.0/24`
 * - Wildcard: `*` (matches all)
 */
export interface NoProxyEntry {
  /** The original entry string */
  pattern: string
  /** Whether this is a domain suffix match (starts with .) */
  isSuffix: boolean
  /** Whether this is a wildcard (*) */
  isWildcard: boolean
  /** Parsed CIDR range for IP matching */
  cidr?: {
    ip: number[]
    prefix: number
  }
}

/**
 * Proxy configuration options.
 *
 * @description
 * Configuration for proxy behavior including default proxies
 * for different protocols and URL-specific overrides.
 *
 * @example
 * ```typescript
 * const options: ProxyConfigOptions = {
 *   httpProxy: 'http://proxy:8080',
 *   httpsProxy: 'http://proxy:8080',
 *   noProxy: ['localhost', '127.0.0.1', '.internal.com'],
 *   timeout: 30000
 * }
 * ```
 */
export interface ProxyConfigOptions {
  /** HTTP proxy URL */
  httpProxy?: string | ProxyUrl
  /** HTTPS proxy URL */
  httpsProxy?: string | ProxyUrl
  /** SOCKS proxy URL (fallback for all protocols) */
  socksProxy?: string | ProxyUrl
  /** All-protocol proxy URL (lowest priority) */
  allProxy?: string | ProxyUrl
  /** List of hosts/patterns to bypass proxy */
  noProxy?: string | string[]
  /** URL-specific proxy configurations */
  urlProxies?: Map<string, string | ProxyUrl>
  /** Connection timeout in milliseconds */
  timeout?: number
  /** Whether to strictly validate proxy certificates (HTTPS proxies) */
  strictSSL?: boolean
}

/**
 * Proxy authentication credentials.
 *
 * @description
 * Credentials for authenticating with a proxy server.
 */
export interface ProxyAuth {
  /** Username for proxy authentication */
  username: string
  /** Password for proxy authentication */
  password: string
}

/**
 * Result of proxy resolution for a URL.
 *
 * @description
 * Contains the resolved proxy configuration for a specific target URL,
 * or indicates that no proxy should be used.
 */
export interface ProxyResolution {
  /** Whether a proxy should be used */
  useProxy: boolean
  /** The resolved proxy URL (if useProxy is true) */
  proxy?: ProxyUrl
  /** Reason for the resolution */
  reason: 'configured' | 'environment' | 'no_proxy' | 'direct'
}

// ============================================================================
// Constants
// ============================================================================

/**
 * Default ports for different proxy protocols.
 */
export const DEFAULT_PROXY_PORTS: Record<ProxyProtocol, number> = {
  http: 8080,
  https: 8080,
  socks4: 1080,
  socks4a: 1080,
  socks5: 1080,
  socks: 1080,
}

/**
 * Environment variable names for proxy configuration.
 */
export const PROXY_ENV_VARS = {
  HTTP_PROXY: ['HTTP_PROXY', 'http_proxy'],
  HTTPS_PROXY: ['HTTPS_PROXY', 'https_proxy'],
  ALL_PROXY: ['ALL_PROXY', 'all_proxy'],
  NO_PROXY: ['NO_PROXY', 'no_proxy'],
} as const

/**
 * Default connection timeout for proxy connections (30 seconds).
 */
export const DEFAULT_PROXY_TIMEOUT = 30000

// ============================================================================
// URL Parsing
// ============================================================================

/**
 * Regular expression for parsing proxy URLs.
 */
const PROXY_URL_REGEX = /^(https?|socks[45]?a?):\/\/(?:([^:@]+)(?::([^@]+))?@)?([^:/]+)(?::(\d+))?(\/.*)?$/i

/**
 * Parse a proxy URL string into components.
 *
 * @description
 * Parses a proxy URL and extracts the protocol, host, port, and
 * optional authentication credentials.
 *
 * @param url - The proxy URL string to parse
 * @returns Parsed proxy URL components
 *
 * @throws {Error} If the URL format is invalid
 *
 * @example
 * ```typescript
 * // Simple proxy URL
 * const proxy = parseProxyUrl('http://proxy.example.com:8080')
 * // { protocol: 'http', host: 'proxy.example.com', port: 8080 }
 *
 * // Proxy with authentication
 * const authProxy = parseProxyUrl('http://user:pass@proxy.example.com:8080')
 * // { protocol: 'http', host: 'proxy.example.com', port: 8080, username: 'user', password: 'pass' }
 *
 * // SOCKS5 proxy
 * const socks = parseProxyUrl('socks5://localhost:1080')
 * // { protocol: 'socks5', host: 'localhost', port: 1080 }
 * ```
 */
export function parseProxyUrl(url: string): ProxyUrl {
  if (!url || typeof url !== 'string') {
    throw new Error('Proxy URL must be a non-empty string')
  }

  const trimmed = url.trim()

  // Try to parse as URL
  const match = trimmed.match(PROXY_URL_REGEX)
  if (!match) {
    throw new Error(`Invalid proxy URL format: "${url}"`)
  }

  const [, protocolRaw, username, password, host, portStr] = match
  const protocol = protocolRaw.toLowerCase() as ProxyProtocol

  // Validate protocol
  if (!['http', 'https', 'socks', 'socks4', 'socks4a', 'socks5'].includes(protocol)) {
    throw new Error(`Unsupported proxy protocol: "${protocol}"`)
  }

  // Get port with default
  const port = portStr ? parseInt(portStr, 10) : DEFAULT_PROXY_PORTS[protocol]

  if (isNaN(port) || port < 1 || port > 65535) {
    throw new Error(`Invalid proxy port: "${portStr}"`)
  }

  const result: ProxyUrl = {
    protocol,
    host,
    port,
    original: url,
  }

  if (username) {
    result.username = decodeURIComponent(username)
  }
  if (password) {
    result.password = decodeURIComponent(password)
  }

  return result
}

/**
 * Check if a string is a valid proxy URL.
 *
 * @description
 * Validates whether a string can be parsed as a proxy URL
 * without throwing an error.
 *
 * @param url - The URL string to validate
 * @returns true if the URL is a valid proxy URL
 *
 * @example
 * ```typescript
 * isValidProxyUrl('http://proxy:8080') // true
 * isValidProxyUrl('socks5://localhost:1080') // true
 * isValidProxyUrl('invalid') // false
 * isValidProxyUrl('ftp://proxy:21') // false
 * ```
 */
export function isValidProxyUrl(url: string): boolean {
  try {
    parseProxyUrl(url)
    return true
  } catch {
    return false
  }
}

/**
 * Convert a ProxyUrl back to a URL string.
 *
 * @description
 * Serializes a ProxyUrl object back to a URL string, optionally
 * including or excluding authentication credentials.
 *
 * @param proxy - The proxy URL object
 * @param options - Serialization options
 * @returns Proxy URL string
 *
 * @example
 * ```typescript
 * const proxy: ProxyUrl = {
 *   protocol: 'http',
 *   host: 'proxy.example.com',
 *   port: 8080,
 *   username: 'user',
 *   password: 'pass'
 * }
 *
 * stringifyProxyUrl(proxy) // 'http://user:pass@proxy.example.com:8080'
 * stringifyProxyUrl(proxy, { includeAuth: false }) // 'http://proxy.example.com:8080'
 * ```
 */
export function stringifyProxyUrl(
  proxy: ProxyUrl,
  options: { includeAuth?: boolean } = {}
): string {
  const { includeAuth = true } = options

  let result = `${proxy.protocol}://`

  if (includeAuth && proxy.username) {
    result += encodeURIComponent(proxy.username)
    if (proxy.password) {
      result += `:${encodeURIComponent(proxy.password)}`
    }
    result += '@'
  }

  result += proxy.host

  // Only include port if non-default
  if (proxy.port !== DEFAULT_PROXY_PORTS[proxy.protocol]) {
    result += `:${proxy.port}`
  }

  return result
}

// ============================================================================
// NO_PROXY Parsing and Matching
// ============================================================================

/**
 * Parse a NO_PROXY string into entries.
 *
 * @description
 * Parses the NO_PROXY environment variable or configuration value
 * into a list of entries for matching.
 *
 * @param noProxy - NO_PROXY value (comma or space separated)
 * @returns Parsed NO_PROXY entries
 *
 * @example
 * ```typescript
 * const entries = parseNoProxy('localhost,127.0.0.1,.internal.com')
 * // [
 * //   { pattern: 'localhost', isSuffix: false, isWildcard: false },
 * //   { pattern: '127.0.0.1', isSuffix: false, isWildcard: false },
 * //   { pattern: '.internal.com', isSuffix: true, isWildcard: false }
 * // ]
 * ```
 */
export function parseNoProxy(noProxy: string | string[]): NoProxyEntry[] {
  const entries: NoProxyEntry[] = []

  // Handle array or string input
  const patterns = Array.isArray(noProxy)
    ? noProxy
    : noProxy.split(/[,\s]+/).filter(s => s.length > 0)

  for (const raw of patterns) {
    const pattern = raw.trim().toLowerCase()
    if (!pattern) continue

    // Wildcard match
    if (pattern === '*') {
      entries.push({ pattern, isSuffix: false, isWildcard: true })
      continue
    }

    // CIDR notation
    if (pattern.includes('/')) {
      const cidr = parseCIDR(pattern)
      if (cidr) {
        entries.push({ pattern, isSuffix: false, isWildcard: false, cidr })
        continue
      }
    }

    // Domain suffix (starts with .)
    const isSuffix = pattern.startsWith('.')
    entries.push({ pattern, isSuffix, isWildcard: false })
  }

  return entries
}

/**
 * Parse a CIDR notation string.
 *
 * @internal
 */
function parseCIDR(cidr: string): { ip: number[]; prefix: number } | undefined {
  const parts = cidr.split('/')
  if (parts.length !== 2) return undefined

  const ipStr = parts[0]
  const prefix = parseInt(parts[1], 10)

  if (isNaN(prefix) || prefix < 0 || prefix > 32) return undefined

  const ipParts = ipStr.split('.')
  if (ipParts.length !== 4) return undefined

  const ip: number[] = []
  for (const part of ipParts) {
    const num = parseInt(part, 10)
    if (isNaN(num) || num < 0 || num > 255) return undefined
    ip.push(num)
  }

  return { ip, prefix }
}

/**
 * Check if a host matches any NO_PROXY entry.
 *
 * @description
 * Tests whether a hostname or IP address matches any entry in
 * the NO_PROXY list.
 *
 * @param host - The hostname or IP address to test
 * @param entries - The parsed NO_PROXY entries
 * @returns true if the host matches any NO_PROXY entry
 *
 * @example
 * ```typescript
 * const entries = parseNoProxy('localhost,.internal.com,192.168.0.0/24')
 *
 * matchesNoProxy('localhost', entries) // true
 * matchesNoProxy('app.internal.com', entries) // true
 * matchesNoProxy('192.168.0.50', entries) // true
 * matchesNoProxy('github.com', entries) // false
 * ```
 */
export function matchesNoProxy(host: string, entries: NoProxyEntry[]): boolean {
  const lowerHost = host.toLowerCase()

  for (const entry of entries) {
    // Wildcard matches everything
    if (entry.isWildcard) {
      return true
    }

    // CIDR matching
    if (entry.cidr) {
      if (matchesCIDR(lowerHost, entry.cidr)) {
        return true
      }
      continue
    }

    // Domain suffix matching
    if (entry.isSuffix) {
      // .example.com matches app.example.com and example.com
      if (lowerHost.endsWith(entry.pattern) || lowerHost === entry.pattern.slice(1)) {
        return true
      }
      continue
    }

    // Exact match (or suffix without leading dot)
    if (lowerHost === entry.pattern || lowerHost.endsWith('.' + entry.pattern)) {
      return true
    }
  }

  return false
}

/**
 * Check if an IP matches a CIDR range.
 *
 * @internal
 */
function matchesCIDR(host: string, cidr: { ip: number[]; prefix: number }): boolean {
  // Parse host as IP
  const ipParts = host.split('.')
  if (ipParts.length !== 4) return false

  const hostIp: number[] = []
  for (const part of ipParts) {
    const num = parseInt(part, 10)
    if (isNaN(num) || num < 0 || num > 255) return false
    hostIp.push(num)
  }

  // Convert to 32-bit integers
  const hostInt = (hostIp[0] << 24) | (hostIp[1] << 16) | (hostIp[2] << 8) | hostIp[3]
  const cidrInt = (cidr.ip[0] << 24) | (cidr.ip[1] << 16) | (cidr.ip[2] << 8) | cidr.ip[3]

  // Create mask from prefix
  const mask = cidr.prefix === 0 ? 0 : (0xffffffff << (32 - cidr.prefix)) >>> 0

  // Compare masked values
  return ((hostInt >>> 0) & mask) === ((cidrInt >>> 0) & mask)
}

// ============================================================================
// Environment Variable Parsing
// ============================================================================

/**
 * Get a proxy environment variable value.
 *
 * @description
 * Retrieves a proxy environment variable, checking both uppercase
 * and lowercase variants.
 *
 * @param names - Variable names to check (uppercase, lowercase)
 * @returns The environment variable value or undefined
 *
 * @internal
 */
function getEnvVar(names: readonly string[]): string | undefined {
  if (typeof process === 'undefined' || !process.env) {
    return undefined
  }

  for (const name of names) {
    const value = process.env[name]
    if (value) {
      return value
    }
  }

  return undefined
}

/**
 * Get proxy configuration from environment variables.
 *
 * @description
 * Reads HTTP_PROXY, HTTPS_PROXY, ALL_PROXY, and NO_PROXY from
 * the environment and returns a configuration object.
 *
 * @returns Proxy configuration from environment
 *
 * @example
 * ```typescript
 * // Environment: HTTP_PROXY=http://proxy:8080 NO_PROXY=localhost
 * const config = getProxyFromEnvironment()
 * // {
 * //   httpProxy: 'http://proxy:8080',
 * //   noProxy: 'localhost'
 * // }
 * ```
 */
export function getProxyFromEnvironment(): ProxyConfigOptions {
  const config: ProxyConfigOptions = {}

  const httpProxy = getEnvVar(PROXY_ENV_VARS.HTTP_PROXY)
  if (httpProxy) {
    config.httpProxy = httpProxy
  }

  const httpsProxy = getEnvVar(PROXY_ENV_VARS.HTTPS_PROXY)
  if (httpsProxy) {
    config.httpsProxy = httpsProxy
  }

  const allProxy = getEnvVar(PROXY_ENV_VARS.ALL_PROXY)
  if (allProxy) {
    config.allProxy = allProxy
  }

  const noProxy = getEnvVar(PROXY_ENV_VARS.NO_PROXY)
  if (noProxy) {
    config.noProxy = noProxy
  }

  return config
}

// ============================================================================
// Git Config Parsing
// ============================================================================

/**
 * Parse proxy configuration from git config.
 *
 * @description
 * Parses git config format for proxy settings:
 * - `http.proxy`: Default proxy for HTTP
 * - `https.proxy`: Default proxy for HTTPS (falls back to http.proxy)
 * - `http.<url>.proxy`: URL-specific proxy
 * - `http.sslVerify`: SSL verification setting
 *
 * @param gitConfig - Git config content
 * @returns Proxy configuration from git config
 *
 * @example
 * ```typescript
 * const config = `
 * [http]
 *   proxy = http://proxy:8080
 * [http "https://github.com"]
 *   proxy = http://github-proxy:8080
 * `
 *
 * const proxyConfig = parseGitProxyConfig(config)
 * // {
 * //   httpProxy: 'http://proxy:8080',
 * //   urlProxies: Map { 'https://github.com' => 'http://github-proxy:8080' }
 * // }
 * ```
 */
export function parseGitProxyConfig(gitConfig: string): ProxyConfigOptions {
  const config: ProxyConfigOptions = {
    urlProxies: new Map(),
  }

  const lines = gitConfig.split('\n')
  let currentSection = ''
  let currentUrl = ''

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

      // Check for [http] or [http "url"]
      if (sectionFull === 'http') {
        currentSection = 'http'
        currentUrl = ''
      } else if (sectionFull.startsWith('http ')) {
        currentSection = 'http-url'
        // Extract URL (remove quotes)
        const urlMatch = sectionFull.match(/^http\s+"([^"]+)"$/)
        currentUrl = urlMatch ? urlMatch[1] : ''
      } else if (sectionFull === 'https') {
        currentSection = 'https'
        currentUrl = ''
      } else {
        currentSection = ''
        currentUrl = ''
      }
      continue
    }

    // Parse key-value pairs
    if (!currentSection) continue

    const kvMatch = trimmed.match(/^(\S+)\s*=\s*(.*)$/)
    if (!kvMatch) continue

    const [, key, value] = kvMatch
    const lowerKey = key.toLowerCase()

    if (currentSection === 'http') {
      if (lowerKey === 'proxy') {
        config.httpProxy = value
      } else if (lowerKey === 'sslverify') {
        config.strictSSL = value === 'true' || value === '1'
      } else if (lowerKey === 'noproxy') {
        config.noProxy = value
      }
    } else if (currentSection === 'https') {
      if (lowerKey === 'proxy') {
        config.httpsProxy = value
      }
    } else if (currentSection === 'http-url' && currentUrl) {
      if (lowerKey === 'proxy') {
        config.urlProxies?.set(currentUrl, value)
      }
    }
  }

  return config
}

// ============================================================================
// Proxy Configuration Class
// ============================================================================

/**
 * Proxy configuration manager.
 *
 * @description
 * Manages proxy configuration from multiple sources and provides
 * URL-specific proxy resolution. Configuration sources are checked
 * in the following order:
 *
 * 1. Programmatic configuration (passed to constructor)
 * 2. Git config (if provided)
 * 3. Environment variables
 *
 * @example
 * ```typescript
 * // Create from environment
 * const config = ProxyConfig.fromEnvironment()
 *
 * // Create with explicit configuration
 * const config = new ProxyConfig({
 *   httpProxy: 'http://proxy:8080',
 *   noProxy: ['localhost', '.internal.com']
 * })
 *
 * // Get proxy for URL
 * const resolution = config.getProxyForUrl('https://github.com/user/repo.git')
 * if (resolution.useProxy) {
 *   console.log(`Using proxy: ${resolution.proxy.host}:${resolution.proxy.port}`)
 * }
 * ```
 */
export class ProxyConfig {
  private readonly httpProxy?: ProxyUrl
  private readonly httpsProxy?: ProxyUrl
  private readonly socksProxy?: ProxyUrl
  private readonly allProxy?: ProxyUrl
  private readonly noProxyEntries: NoProxyEntry[]
  private readonly urlProxies: Map<string, ProxyUrl>
  private readonly timeout: number
  private readonly strictSSL: boolean

  /**
   * Create a new proxy configuration.
   *
   * @param options - Configuration options
   */
  constructor(options: ProxyConfigOptions = {}) {
    // Parse proxy URLs
    this.httpProxy = this.parseProxyOption(options.httpProxy)
    this.httpsProxy = this.parseProxyOption(options.httpsProxy)
    this.socksProxy = this.parseProxyOption(options.socksProxy)
    this.allProxy = this.parseProxyOption(options.allProxy)

    // Parse NO_PROXY
    this.noProxyEntries = options.noProxy
      ? parseNoProxy(options.noProxy)
      : []

    // Parse URL-specific proxies
    this.urlProxies = new Map()
    if (options.urlProxies) {
      for (const [url, proxy] of options.urlProxies) {
        const parsed = this.parseProxyOption(proxy)
        if (parsed) {
          this.urlProxies.set(url, parsed)
        }
      }
    }

    this.timeout = options.timeout ?? DEFAULT_PROXY_TIMEOUT
    this.strictSSL = options.strictSSL ?? true
  }

  /**
   * Parse a proxy option (string or ProxyUrl).
   *
   * @internal
   */
  private parseProxyOption(proxy?: string | ProxyUrl): ProxyUrl | undefined {
    if (!proxy) return undefined
    if (typeof proxy === 'string') {
      try {
        return parseProxyUrl(proxy)
      } catch {
        return undefined
      }
    }
    return proxy
  }

  /**
   * Create a ProxyConfig from environment variables.
   *
   * @returns ProxyConfig instance configured from environment
   *
   * @example
   * ```typescript
   * const config = ProxyConfig.fromEnvironment()
   * ```
   */
  static fromEnvironment(): ProxyConfig {
    return new ProxyConfig(getProxyFromEnvironment())
  }

  /**
   * Create a ProxyConfig from git config.
   *
   * @param gitConfig - Git config content
   * @param mergeEnv - Whether to merge with environment variables
   * @returns ProxyConfig instance
   *
   * @example
   * ```typescript
   * const config = ProxyConfig.fromGitConfig(gitConfigContent)
   * ```
   */
  static fromGitConfig(gitConfig: string, mergeEnv = true): ProxyConfig {
    const gitOptions = parseGitProxyConfig(gitConfig)

    if (mergeEnv) {
      const envOptions = getProxyFromEnvironment()
      // Git config takes precedence over environment
      return new ProxyConfig({
        httpProxy: gitOptions.httpProxy ?? envOptions.httpProxy,
        httpsProxy: gitOptions.httpsProxy ?? envOptions.httpsProxy,
        allProxy: gitOptions.allProxy ?? envOptions.allProxy,
        noProxy: gitOptions.noProxy ?? envOptions.noProxy,
        urlProxies: gitOptions.urlProxies,
        strictSSL: gitOptions.strictSSL,
      })
    }

    return new ProxyConfig(gitOptions)
  }

  /**
   * Get the proxy configuration for a specific URL.
   *
   * @description
   * Resolves the appropriate proxy for a given URL, checking:
   * 1. NO_PROXY list for exclusions
   * 2. URL-specific proxy configuration
   * 3. Protocol-specific proxy (HTTPS or HTTP)
   * 4. SOCKS proxy (if configured)
   * 5. ALL_PROXY fallback
   *
   * @param targetUrl - The URL to get proxy for
   * @returns Proxy resolution result
   *
   * @example
   * ```typescript
   * const resolution = config.getProxyForUrl('https://github.com/user/repo.git')
   * if (resolution.useProxy) {
   *   console.log(`Proxy: ${resolution.proxy.host}:${resolution.proxy.port}`)
   * } else {
   *   console.log('Direct connection')
   * }
   * ```
   */
  getProxyForUrl(targetUrl: string): ProxyResolution {
    // Parse target URL to extract host and protocol
    let host: string
    let protocol: string

    try {
      const parsed = new URL(targetUrl)
      host = parsed.hostname
      protocol = parsed.protocol.replace(':', '')
    } catch {
      // Try to extract host from URL-like string
      const hostMatch = targetUrl.match(/:\/\/([^:/]+)/)
      if (hostMatch) {
        host = hostMatch[1]
      } else {
        host = targetUrl
      }
      protocol = 'https' // Default to HTTPS
    }

    // Check NO_PROXY first
    if (matchesNoProxy(host, this.noProxyEntries)) {
      return {
        useProxy: false,
        reason: 'no_proxy',
      }
    }

    // Check URL-specific proxy
    for (const [urlPattern, proxy] of this.urlProxies) {
      if (targetUrl.startsWith(urlPattern)) {
        return {
          useProxy: true,
          proxy,
          reason: 'configured',
        }
      }
    }

    // Get protocol-specific proxy
    let proxy: ProxyUrl | undefined

    if (protocol === 'https' && this.httpsProxy) {
      proxy = this.httpsProxy
    } else if (protocol === 'http' && this.httpProxy) {
      proxy = this.httpProxy
    } else if (this.httpProxy) {
      // HTTP proxy can be used for HTTPS via CONNECT
      proxy = this.httpProxy
    }

    // Fall back to SOCKS proxy
    if (!proxy && this.socksProxy) {
      proxy = this.socksProxy
    }

    // Fall back to ALL_PROXY
    if (!proxy && this.allProxy) {
      proxy = this.allProxy
    }

    if (proxy) {
      return {
        useProxy: true,
        proxy,
        reason: 'configured',
      }
    }

    return {
      useProxy: false,
      reason: 'direct',
    }
  }

  /**
   * Check if a proxy is configured.
   *
   * @returns true if any proxy is configured
   */
  hasProxy(): boolean {
    return !!(this.httpProxy || this.httpsProxy || this.socksProxy || this.allProxy || this.urlProxies.size > 0)
  }

  /**
   * Get the connection timeout.
   *
   * @returns Timeout in milliseconds
   */
  getTimeout(): number {
    return this.timeout
  }

  /**
   * Get the SSL verification setting.
   *
   * @returns Whether to strictly verify SSL certificates
   */
  getStrictSSL(): boolean {
    return this.strictSSL
  }

  /**
   * Get the HTTP proxy URL.
   *
   * @returns HTTP proxy URL or undefined
   */
  getHttpProxy(): ProxyUrl | undefined {
    return this.httpProxy
  }

  /**
   * Get the HTTPS proxy URL.
   *
   * @returns HTTPS proxy URL or undefined
   */
  getHttpsProxy(): ProxyUrl | undefined {
    return this.httpsProxy
  }

  /**
   * Get the SOCKS proxy URL.
   *
   * @returns SOCKS proxy URL or undefined
   */
  getSocksProxy(): ProxyUrl | undefined {
    return this.socksProxy
  }

  /**
   * Get all NO_PROXY entries.
   *
   * @returns Array of NO_PROXY entries
   */
  getNoProxyEntries(): NoProxyEntry[] {
    return [...this.noProxyEntries]
  }
}

// ============================================================================
// Convenience Functions
// ============================================================================

/**
 * Get the proxy URL for a target URL using environment configuration.
 *
 * @description
 * Convenience function that creates a ProxyConfig from environment
 * and resolves the proxy for a URL in one step.
 *
 * @param targetUrl - The URL to get proxy for
 * @returns Proxy URL or undefined if no proxy
 *
 * @example
 * ```typescript
 * const proxy = getProxyForUrl('https://github.com/user/repo.git')
 * if (proxy) {
 *   console.log(`Using proxy: ${proxy.host}:${proxy.port}`)
 * }
 * ```
 */
export function getProxyForUrl(targetUrl: string): ProxyUrl | undefined {
  const config = ProxyConfig.fromEnvironment()
  const resolution = config.getProxyForUrl(targetUrl)
  return resolution.useProxy ? resolution.proxy : undefined
}

/**
 * Check if a URL should bypass the proxy.
 *
 * @description
 * Checks if a URL matches the NO_PROXY list from environment.
 *
 * @param targetUrl - The URL to check
 * @returns true if the URL should bypass the proxy
 *
 * @example
 * ```typescript
 * // NO_PROXY=localhost,.internal.com
 * shouldBypassProxy('http://localhost:3000') // true
 * shouldBypassProxy('https://app.internal.com') // true
 * shouldBypassProxy('https://github.com') // false
 * ```
 */
export function shouldBypassProxy(targetUrl: string): boolean {
  const config = ProxyConfig.fromEnvironment()
  const resolution = config.getProxyForUrl(targetUrl)
  return resolution.reason === 'no_proxy'
}

// ============================================================================
// HTTP Agent Creation Helpers
// ============================================================================

/**
 * Create proxy authorization header value.
 *
 * @description
 * Creates the Proxy-Authorization header value for Basic authentication.
 *
 * @param auth - Proxy authentication credentials
 * @returns Base64 encoded authorization header value
 *
 * @example
 * ```typescript
 * const auth = createProxyAuthHeader({ username: 'user', password: 'pass' })
 * // 'Basic dXNlcjpwYXNz'
 * ```
 */
export function createProxyAuthHeader(auth: ProxyAuth): string {
  const credentials = `${auth.username}:${auth.password}`
  // Use TextEncoder for cross-platform base64 encoding
  const bytes = new TextEncoder().encode(credentials)
  const base64 = btoa(String.fromCharCode(...bytes))
  return `Basic ${base64}`
}

/**
 * Get proxy authentication from a ProxyUrl.
 *
 * @description
 * Extracts authentication credentials from a ProxyUrl if present.
 *
 * @param proxy - The proxy URL
 * @returns Authentication credentials or undefined
 *
 * @example
 * ```typescript
 * const proxy = parseProxyUrl('http://user:pass@proxy:8080')
 * const auth = getProxyAuth(proxy)
 * // { username: 'user', password: 'pass' }
 * ```
 */
export function getProxyAuth(proxy: ProxyUrl): ProxyAuth | undefined {
  if (proxy.username && proxy.password) {
    return {
      username: proxy.username,
      password: proxy.password,
    }
  }
  return undefined
}

/**
 * Create HTTP CONNECT request for proxy tunnel.
 *
 * @description
 * Creates the HTTP CONNECT request used to establish a tunnel
 * through an HTTP proxy for HTTPS connections.
 *
 * @param host - Target host
 * @param port - Target port
 * @param proxyAuth - Optional proxy authentication
 * @returns HTTP CONNECT request as string
 *
 * @example
 * ```typescript
 * const request = createConnectRequest('github.com', 443, { username: 'user', password: 'pass' })
 * // 'CONNECT github.com:443 HTTP/1.1\r\nHost: github.com:443\r\nProxy-Authorization: Basic ...\r\n\r\n'
 * ```
 */
export function createConnectRequest(
  host: string,
  port: number,
  proxyAuth?: ProxyAuth
): string {
  const lines: string[] = [
    `CONNECT ${host}:${port} HTTP/1.1`,
    `Host: ${host}:${port}`,
  ]

  if (proxyAuth) {
    lines.push(`Proxy-Authorization: ${createProxyAuthHeader(proxyAuth)}`)
  }

  lines.push('', '') // Empty line to end headers
  return lines.join('\r\n')
}

/**
 * Parse HTTP CONNECT response.
 *
 * @description
 * Parses the response from an HTTP CONNECT request to determine
 * if the tunnel was established successfully.
 *
 * @param response - The HTTP response string
 * @returns Object with success status and optional error message
 *
 * @example
 * ```typescript
 * const result = parseConnectResponse('HTTP/1.1 200 Connection Established\r\n\r\n')
 * // { success: true }
 *
 * const error = parseConnectResponse('HTTP/1.1 407 Proxy Authentication Required\r\n\r\n')
 * // { success: false, statusCode: 407, error: 'Proxy Authentication Required' }
 * ```
 */
export function parseConnectResponse(response: string): {
  success: boolean
  statusCode?: number
  error?: string
} {
  const lines = response.split('\r\n')
  if (lines.length === 0) {
    return { success: false, error: 'Empty response' }
  }

  const statusLine = lines[0]
  const match = statusLine.match(/^HTTP\/\d\.\d\s+(\d{3})\s*(.*)$/)

  if (!match) {
    return { success: false, error: 'Invalid HTTP response' }
  }

  const statusCode = parseInt(match[1], 10)
  const statusText = match[2].trim()

  if (statusCode === 200) {
    return { success: true, statusCode }
  }

  return {
    success: false,
    statusCode,
    error: statusText || `Proxy returned status ${statusCode}`,
  }
}
