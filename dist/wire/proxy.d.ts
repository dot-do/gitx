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
export type ProxyProtocol = 'http' | 'https' | 'socks4' | 'socks4a' | 'socks5' | 'socks';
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
    protocol: ProxyProtocol;
    /** Proxy hostname or IP address */
    host: string;
    /** Proxy port */
    port: number;
    /** Username for proxy authentication (optional) */
    username?: string;
    /** Password for proxy authentication (optional) */
    password?: string;
    /** Original proxy URL string */
    original: string;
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
    pattern: string;
    /** Whether this is a domain suffix match (starts with .) */
    isSuffix: boolean;
    /** Whether this is a wildcard (*) */
    isWildcard: boolean;
    /** Parsed CIDR range for IP matching */
    cidr?: {
        ip: number[];
        prefix: number;
    };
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
    httpProxy?: string | ProxyUrl;
    /** HTTPS proxy URL */
    httpsProxy?: string | ProxyUrl;
    /** SOCKS proxy URL (fallback for all protocols) */
    socksProxy?: string | ProxyUrl;
    /** All-protocol proxy URL (lowest priority) */
    allProxy?: string | ProxyUrl;
    /** List of hosts/patterns to bypass proxy */
    noProxy?: string | string[];
    /** URL-specific proxy configurations */
    urlProxies?: Map<string, string | ProxyUrl>;
    /** Connection timeout in milliseconds */
    timeout?: number;
    /** Whether to strictly validate proxy certificates (HTTPS proxies) */
    strictSSL?: boolean;
}
/**
 * Proxy authentication credentials.
 *
 * @description
 * Credentials for authenticating with a proxy server.
 */
export interface ProxyAuth {
    /** Username for proxy authentication */
    username: string;
    /** Password for proxy authentication */
    password: string;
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
    useProxy: boolean;
    /** The resolved proxy URL (if useProxy is true) */
    proxy?: ProxyUrl;
    /** Reason for the resolution */
    reason: 'configured' | 'environment' | 'no_proxy' | 'direct';
}
/**
 * Default ports for different proxy protocols.
 */
export declare const DEFAULT_PROXY_PORTS: Record<ProxyProtocol, number>;
/**
 * Environment variable names for proxy configuration.
 */
export declare const PROXY_ENV_VARS: {
    readonly HTTP_PROXY: readonly ["HTTP_PROXY", "http_proxy"];
    readonly HTTPS_PROXY: readonly ["HTTPS_PROXY", "https_proxy"];
    readonly ALL_PROXY: readonly ["ALL_PROXY", "all_proxy"];
    readonly NO_PROXY: readonly ["NO_PROXY", "no_proxy"];
};
/**
 * Default connection timeout for proxy connections (30 seconds).
 */
export declare const DEFAULT_PROXY_TIMEOUT = 30000;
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
export declare function parseProxyUrl(url: string): ProxyUrl;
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
export declare function isValidProxyUrl(url: string): boolean;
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
export declare function stringifyProxyUrl(proxy: ProxyUrl, options?: {
    includeAuth?: boolean;
}): string;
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
export declare function parseNoProxy(noProxy: string | string[]): NoProxyEntry[];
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
export declare function matchesNoProxy(host: string, entries: NoProxyEntry[]): boolean;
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
export declare function getProxyFromEnvironment(): ProxyConfigOptions;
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
export declare function parseGitProxyConfig(gitConfig: string): ProxyConfigOptions;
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
export declare class ProxyConfig {
    private readonly httpProxy?;
    private readonly httpsProxy?;
    private readonly socksProxy?;
    private readonly allProxy?;
    private readonly noProxyEntries;
    private readonly urlProxies;
    private readonly timeout;
    private readonly strictSSL;
    /**
     * Create a new proxy configuration.
     *
     * @param options - Configuration options
     */
    constructor(options?: ProxyConfigOptions);
    /**
     * Parse a proxy option (string or ProxyUrl).
     *
     * @internal
     */
    private parseProxyOption;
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
    static fromEnvironment(): ProxyConfig;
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
    static fromGitConfig(gitConfig: string, mergeEnv?: boolean): ProxyConfig;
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
    getProxyForUrl(targetUrl: string): ProxyResolution;
    /**
     * Check if a proxy is configured.
     *
     * @returns true if any proxy is configured
     */
    hasProxy(): boolean;
    /**
     * Get the connection timeout.
     *
     * @returns Timeout in milliseconds
     */
    getTimeout(): number;
    /**
     * Get the SSL verification setting.
     *
     * @returns Whether to strictly verify SSL certificates
     */
    getStrictSSL(): boolean;
    /**
     * Get the HTTP proxy URL.
     *
     * @returns HTTP proxy URL or undefined
     */
    getHttpProxy(): ProxyUrl | undefined;
    /**
     * Get the HTTPS proxy URL.
     *
     * @returns HTTPS proxy URL or undefined
     */
    getHttpsProxy(): ProxyUrl | undefined;
    /**
     * Get the SOCKS proxy URL.
     *
     * @returns SOCKS proxy URL or undefined
     */
    getSocksProxy(): ProxyUrl | undefined;
    /**
     * Get all NO_PROXY entries.
     *
     * @returns Array of NO_PROXY entries
     */
    getNoProxyEntries(): NoProxyEntry[];
}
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
export declare function getProxyForUrl(targetUrl: string): ProxyUrl | undefined;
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
export declare function shouldBypassProxy(targetUrl: string): boolean;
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
export declare function createProxyAuthHeader(auth: ProxyAuth): string;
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
export declare function getProxyAuth(proxy: ProxyUrl): ProxyAuth | undefined;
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
export declare function createConnectRequest(host: string, port: number, proxyAuth?: ProxyAuth): string;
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
export declare function parseConnectResponse(response: string): {
    success: boolean;
    statusCode?: number;
    error?: string;
};
//# sourceMappingURL=proxy.d.ts.map