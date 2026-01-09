import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import {
  parseProxyUrl,
  isValidProxyUrl,
  stringifyProxyUrl,
  parseNoProxy,
  matchesNoProxy,
  getProxyFromEnvironment,
  parseGitProxyConfig,
  ProxyConfig,
  getProxyForUrl,
  shouldBypassProxy,
  createProxyAuthHeader,
  getProxyAuth,
  createConnectRequest,
  parseConnectResponse,
  DEFAULT_PROXY_PORTS,
  PROXY_ENV_VARS,
  DEFAULT_PROXY_TIMEOUT,
  ProxyUrl,
  ProxyProtocol,
  NoProxyEntry,
  ProxyConfigOptions,
} from '../../src/wire/proxy'

describe('HTTP/HTTPS Proxy Support', () => {
  // ==========================================================================
  // 1. URL Parsing
  // ==========================================================================
  describe('parseProxyUrl', () => {
    describe('HTTP proxy URLs', () => {
      it('should parse simple HTTP proxy URL', () => {
        const result = parseProxyUrl('http://proxy.example.com:8080')

        expect(result.protocol).toBe('http')
        expect(result.host).toBe('proxy.example.com')
        expect(result.port).toBe(8080)
        expect(result.username).toBeUndefined()
        expect(result.password).toBeUndefined()
      })

      it('should parse HTTP proxy URL with default port', () => {
        const result = parseProxyUrl('http://proxy.example.com')

        expect(result.protocol).toBe('http')
        expect(result.host).toBe('proxy.example.com')
        expect(result.port).toBe(8080) // Default HTTP proxy port
      })

      it('should parse HTTP proxy URL with authentication', () => {
        const result = parseProxyUrl('http://user:pass@proxy.example.com:8080')

        expect(result.protocol).toBe('http')
        expect(result.host).toBe('proxy.example.com')
        expect(result.port).toBe(8080)
        expect(result.username).toBe('user')
        expect(result.password).toBe('pass')
      })

      it('should decode URL-encoded credentials', () => {
        const result = parseProxyUrl('http://user%40domain:p%40ss%3Aword@proxy.example.com:8080')

        expect(result.username).toBe('user@domain')
        expect(result.password).toBe('p@ss:word')
      })

      it('should handle username without password', () => {
        const result = parseProxyUrl('http://user@proxy.example.com:8080')

        expect(result.username).toBe('user')
        expect(result.password).toBeUndefined()
      })
    })

    describe('HTTPS proxy URLs', () => {
      it('should parse HTTPS proxy URL', () => {
        const result = parseProxyUrl('https://proxy.example.com:8443')

        expect(result.protocol).toBe('https')
        expect(result.host).toBe('proxy.example.com')
        expect(result.port).toBe(8443)
      })

      it('should parse HTTPS proxy with default port', () => {
        const result = parseProxyUrl('https://proxy.example.com')

        expect(result.protocol).toBe('https')
        expect(result.port).toBe(8080) // Default HTTPS proxy port
      })

      it('should parse HTTPS proxy with authentication', () => {
        const result = parseProxyUrl('https://user:pass@proxy.example.com:8443')

        expect(result.username).toBe('user')
        expect(result.password).toBe('pass')
      })
    })

    describe('SOCKS proxy URLs', () => {
      it('should parse SOCKS proxy URL', () => {
        const result = parseProxyUrl('socks://proxy.example.com:1080')

        expect(result.protocol).toBe('socks')
        expect(result.host).toBe('proxy.example.com')
        expect(result.port).toBe(1080)
      })

      it('should parse SOCKS proxy with default port', () => {
        const result = parseProxyUrl('socks://proxy.example.com')

        expect(result.protocol).toBe('socks')
        expect(result.port).toBe(1080) // Default SOCKS port
      })

      it('should parse SOCKS4 proxy URL', () => {
        const result = parseProxyUrl('socks4://proxy.example.com:1080')

        expect(result.protocol).toBe('socks4')
        expect(result.host).toBe('proxy.example.com')
        expect(result.port).toBe(1080)
      })

      it('should parse SOCKS4a proxy URL', () => {
        const result = parseProxyUrl('socks4a://proxy.example.com:1080')

        expect(result.protocol).toBe('socks4a')
      })

      it('should parse SOCKS5 proxy URL', () => {
        const result = parseProxyUrl('socks5://proxy.example.com:1080')

        expect(result.protocol).toBe('socks5')
      })

      it('should parse SOCKS5 proxy with authentication', () => {
        const result = parseProxyUrl('socks5://user:pass@proxy.example.com:1080')

        expect(result.protocol).toBe('socks5')
        expect(result.username).toBe('user')
        expect(result.password).toBe('pass')
      })
    })

    describe('error cases', () => {
      it('should throw for empty URL', () => {
        expect(() => parseProxyUrl('')).toThrow('Proxy URL must be a non-empty string')
      })

      it('should throw for null URL', () => {
        expect(() => parseProxyUrl(null as any)).toThrow('Proxy URL must be a non-empty string')
      })

      it('should throw for undefined URL', () => {
        expect(() => parseProxyUrl(undefined as any)).toThrow('Proxy URL must be a non-empty string')
      })

      it('should throw for invalid protocol', () => {
        expect(() => parseProxyUrl('ftp://proxy.example.com:21')).toThrow('Invalid proxy URL format')
      })

      it('should throw for invalid URL format', () => {
        expect(() => parseProxyUrl('not-a-url')).toThrow('Invalid proxy URL format')
      })

      it('should throw for missing host', () => {
        expect(() => parseProxyUrl('http://:8080')).toThrow('Invalid proxy URL format')
      })

      it('should throw for invalid port', () => {
        expect(() => parseProxyUrl('http://proxy.example.com:99999')).toThrow('Invalid proxy port')
      })

      it('should throw for non-numeric port', () => {
        expect(() => parseProxyUrl('http://proxy.example.com:abc')).toThrow('Invalid proxy URL format')
      })
    })

    describe('original URL preservation', () => {
      it('should preserve original URL string', () => {
        const url = 'http://proxy.example.com:8080'
        const result = parseProxyUrl(url)

        expect(result.original).toBe(url)
      })
    })
  })

  // ==========================================================================
  // 2. URL Validation
  // ==========================================================================
  describe('isValidProxyUrl', () => {
    it('should return true for valid HTTP proxy URL', () => {
      expect(isValidProxyUrl('http://proxy.example.com:8080')).toBe(true)
    })

    it('should return true for valid HTTPS proxy URL', () => {
      expect(isValidProxyUrl('https://proxy.example.com:8443')).toBe(true)
    })

    it('should return true for valid SOCKS proxy URL', () => {
      expect(isValidProxyUrl('socks5://proxy.example.com:1080')).toBe(true)
    })

    it('should return false for invalid URL', () => {
      expect(isValidProxyUrl('not-a-url')).toBe(false)
    })

    it('should return false for unsupported protocol', () => {
      expect(isValidProxyUrl('ftp://proxy.example.com:21')).toBe(false)
    })

    it('should return false for empty string', () => {
      expect(isValidProxyUrl('')).toBe(false)
    })
  })

  // ==========================================================================
  // 3. URL Stringification
  // ==========================================================================
  describe('stringifyProxyUrl', () => {
    it('should stringify simple proxy URL', () => {
      const proxy: ProxyUrl = {
        protocol: 'http',
        host: 'proxy.example.com',
        port: 8080,
        original: 'http://proxy.example.com:8080',
      }

      const result = stringifyProxyUrl(proxy)

      // Port 8080 is the default for HTTP proxy, so it's omitted
      expect(result).toBe('http://proxy.example.com')
    })

    it('should omit default port', () => {
      const proxy: ProxyUrl = {
        protocol: 'http',
        host: 'proxy.example.com',
        port: 8080, // Default HTTP proxy port
        original: 'http://proxy.example.com',
      }

      const result = stringifyProxyUrl(proxy)

      expect(result).toBe('http://proxy.example.com')
    })

    it('should include authentication by default', () => {
      const proxy: ProxyUrl = {
        protocol: 'http',
        host: 'proxy.example.com',
        port: 8080,
        username: 'user',
        password: 'pass',
        original: 'http://user:pass@proxy.example.com:8080',
      }

      const result = stringifyProxyUrl(proxy)

      expect(result).toContain('user')
      expect(result).toContain('pass')
    })

    it('should exclude authentication when includeAuth is false', () => {
      const proxy: ProxyUrl = {
        protocol: 'http',
        host: 'proxy.example.com',
        port: 8080,
        username: 'user',
        password: 'pass',
        original: 'http://user:pass@proxy.example.com:8080',
      }

      const result = stringifyProxyUrl(proxy, { includeAuth: false })

      expect(result).not.toContain('user')
      expect(result).not.toContain('pass')
      // Port 8080 is the default for HTTP proxy, so it's omitted
      expect(result).toBe('http://proxy.example.com')
    })

    it('should URL-encode special characters in credentials', () => {
      const proxy: ProxyUrl = {
        protocol: 'http',
        host: 'proxy.example.com',
        port: 8080,
        username: 'user@domain',
        password: 'p@ss:word',
        original: 'http://user@domain:p@ss:word@proxy.example.com:8080',
      }

      const result = stringifyProxyUrl(proxy)

      expect(result).toContain('user%40domain')
      expect(result).toContain('p%40ss%3Aword')
    })
  })

  // ==========================================================================
  // 4. NO_PROXY Parsing
  // ==========================================================================
  describe('parseNoProxy', () => {
    it('should parse comma-separated NO_PROXY string', () => {
      const entries = parseNoProxy('localhost,127.0.0.1,.internal.com')

      expect(entries).toHaveLength(3)
      expect(entries[0].pattern).toBe('localhost')
      expect(entries[1].pattern).toBe('127.0.0.1')
      expect(entries[2].pattern).toBe('.internal.com')
    })

    it('should parse space-separated NO_PROXY string', () => {
      const entries = parseNoProxy('localhost 127.0.0.1 .internal.com')

      expect(entries).toHaveLength(3)
    })

    it('should parse array of NO_PROXY patterns', () => {
      const entries = parseNoProxy(['localhost', '127.0.0.1', '.internal.com'])

      expect(entries).toHaveLength(3)
    })

    it('should identify domain suffix patterns', () => {
      const entries = parseNoProxy('.example.com')

      expect(entries[0].isSuffix).toBe(true)
    })

    it('should identify non-suffix patterns', () => {
      const entries = parseNoProxy('example.com')

      expect(entries[0].isSuffix).toBe(false)
    })

    it('should identify wildcard pattern', () => {
      const entries = parseNoProxy('*')

      expect(entries[0].isWildcard).toBe(true)
    })

    it('should parse CIDR notation', () => {
      const entries = parseNoProxy('192.168.0.0/24')

      expect(entries[0].cidr).toBeDefined()
      expect(entries[0].cidr?.ip).toEqual([192, 168, 0, 0])
      expect(entries[0].cidr?.prefix).toBe(24)
    })

    it('should handle empty NO_PROXY string', () => {
      const entries = parseNoProxy('')

      expect(entries).toHaveLength(0)
    })

    it('should handle empty array', () => {
      const entries = parseNoProxy([])

      expect(entries).toHaveLength(0)
    })

    it('should trim whitespace from patterns', () => {
      const entries = parseNoProxy('  localhost  ,  127.0.0.1  ')

      expect(entries[0].pattern).toBe('localhost')
      expect(entries[1].pattern).toBe('127.0.0.1')
    })
  })

  // ==========================================================================
  // 5. NO_PROXY Matching
  // ==========================================================================
  describe('matchesNoProxy', () => {
    describe('exact hostname matching', () => {
      it('should match exact hostname', () => {
        const entries = parseNoProxy('localhost')

        expect(matchesNoProxy('localhost', entries)).toBe(true)
        expect(matchesNoProxy('LOCALHOST', entries)).toBe(true) // Case-insensitive
        expect(matchesNoProxy('other.host', entries)).toBe(false)
      })
    })

    describe('domain suffix matching', () => {
      it('should match domain suffix', () => {
        const entries = parseNoProxy('.example.com')

        expect(matchesNoProxy('app.example.com', entries)).toBe(true)
        expect(matchesNoProxy('sub.app.example.com', entries)).toBe(true)
        expect(matchesNoProxy('example.com', entries)).toBe(true) // Bare domain also matches
        expect(matchesNoProxy('notexample.com', entries)).toBe(false)
      })

      it('should match subdomain without leading dot', () => {
        const entries = parseNoProxy('example.com')

        expect(matchesNoProxy('app.example.com', entries)).toBe(true)
        expect(matchesNoProxy('example.com', entries)).toBe(true)
      })
    })

    describe('wildcard matching', () => {
      it('should match everything with wildcard', () => {
        const entries = parseNoProxy('*')

        expect(matchesNoProxy('any.host.com', entries)).toBe(true)
        expect(matchesNoProxy('localhost', entries)).toBe(true)
        expect(matchesNoProxy('192.168.1.1', entries)).toBe(true)
      })
    })

    describe('CIDR matching', () => {
      it('should match IP in CIDR range', () => {
        const entries = parseNoProxy('192.168.0.0/24')

        expect(matchesNoProxy('192.168.0.1', entries)).toBe(true)
        expect(matchesNoProxy('192.168.0.255', entries)).toBe(true)
        expect(matchesNoProxy('192.168.1.1', entries)).toBe(false)
      })

      it('should match IP in larger CIDR range', () => {
        const entries = parseNoProxy('10.0.0.0/8')

        expect(matchesNoProxy('10.1.2.3', entries)).toBe(true)
        expect(matchesNoProxy('10.255.255.255', entries)).toBe(true)
        expect(matchesNoProxy('11.0.0.1', entries)).toBe(false)
      })

      it('should match single IP with /32', () => {
        const entries = parseNoProxy('192.168.1.100/32')

        expect(matchesNoProxy('192.168.1.100', entries)).toBe(true)
        expect(matchesNoProxy('192.168.1.101', entries)).toBe(false)
      })

      it('should not match hostname against CIDR', () => {
        const entries = parseNoProxy('192.168.0.0/24')

        expect(matchesNoProxy('hostname.local', entries)).toBe(false)
      })
    })

    describe('multiple patterns', () => {
      it('should match if any pattern matches', () => {
        const entries = parseNoProxy('localhost,127.0.0.1,.internal.com')

        expect(matchesNoProxy('localhost', entries)).toBe(true)
        expect(matchesNoProxy('127.0.0.1', entries)).toBe(true)
        expect(matchesNoProxy('app.internal.com', entries)).toBe(true)
        expect(matchesNoProxy('external.com', entries)).toBe(false)
      })
    })
  })

  // ==========================================================================
  // 6. Environment Variable Reading
  // ==========================================================================
  describe('getProxyFromEnvironment', () => {
    const originalEnv = process.env

    beforeEach(() => {
      // Reset environment
      process.env = { ...originalEnv }
      // Clear proxy-related env vars
      delete process.env.HTTP_PROXY
      delete process.env.http_proxy
      delete process.env.HTTPS_PROXY
      delete process.env.https_proxy
      delete process.env.ALL_PROXY
      delete process.env.all_proxy
      delete process.env.NO_PROXY
      delete process.env.no_proxy
    })

    afterEach(() => {
      process.env = originalEnv
    })

    it('should read HTTP_PROXY environment variable', () => {
      process.env.HTTP_PROXY = 'http://proxy:8080'

      const config = getProxyFromEnvironment()

      expect(config.httpProxy).toBe('http://proxy:8080')
    })

    it('should read lowercase http_proxy', () => {
      process.env.http_proxy = 'http://proxy:8080'

      const config = getProxyFromEnvironment()

      expect(config.httpProxy).toBe('http://proxy:8080')
    })

    it('should prefer uppercase HTTP_PROXY over lowercase', () => {
      process.env.HTTP_PROXY = 'http://upper:8080'
      process.env.http_proxy = 'http://lower:8080'

      const config = getProxyFromEnvironment()

      expect(config.httpProxy).toBe('http://upper:8080')
    })

    it('should read HTTPS_PROXY environment variable', () => {
      process.env.HTTPS_PROXY = 'http://proxy:8080'

      const config = getProxyFromEnvironment()

      expect(config.httpsProxy).toBe('http://proxy:8080')
    })

    it('should read ALL_PROXY environment variable', () => {
      process.env.ALL_PROXY = 'http://proxy:8080'

      const config = getProxyFromEnvironment()

      expect(config.allProxy).toBe('http://proxy:8080')
    })

    it('should read NO_PROXY environment variable', () => {
      process.env.NO_PROXY = 'localhost,127.0.0.1'

      const config = getProxyFromEnvironment()

      expect(config.noProxy).toBe('localhost,127.0.0.1')
    })

    it('should return empty config when no env vars set', () => {
      const config = getProxyFromEnvironment()

      expect(config.httpProxy).toBeUndefined()
      expect(config.httpsProxy).toBeUndefined()
      expect(config.allProxy).toBeUndefined()
      expect(config.noProxy).toBeUndefined()
    })
  })

  // ==========================================================================
  // 7. Git Config Parsing
  // ==========================================================================
  describe('parseGitProxyConfig', () => {
    it('should parse http.proxy setting', () => {
      const gitConfig = `
[http]
  proxy = http://proxy:8080
`
      const config = parseGitProxyConfig(gitConfig)

      expect(config.httpProxy).toBe('http://proxy:8080')
    })

    it('should parse https.proxy setting', () => {
      const gitConfig = `
[https]
  proxy = http://proxy:8443
`
      const config = parseGitProxyConfig(gitConfig)

      expect(config.httpsProxy).toBe('http://proxy:8443')
    })

    it('should parse URL-specific proxy setting', () => {
      const gitConfig = `
[http "https://github.com"]
  proxy = http://github-proxy:8080
`
      const config = parseGitProxyConfig(gitConfig)

      expect(config.urlProxies?.get('https://github.com')).toBe('http://github-proxy:8080')
    })

    it('should parse multiple URL-specific proxies', () => {
      const gitConfig = `
[http "https://github.com"]
  proxy = http://github-proxy:8080
[http "https://gitlab.com"]
  proxy = http://gitlab-proxy:8080
`
      const config = parseGitProxyConfig(gitConfig)

      expect(config.urlProxies?.get('https://github.com')).toBe('http://github-proxy:8080')
      expect(config.urlProxies?.get('https://gitlab.com')).toBe('http://gitlab-proxy:8080')
    })

    it('should parse http.sslVerify setting', () => {
      const gitConfig = `
[http]
  sslVerify = false
`
      const config = parseGitProxyConfig(gitConfig)

      expect(config.strictSSL).toBe(false)
    })

    it('should parse http.noProxy setting', () => {
      const gitConfig = `
[http]
  noProxy = localhost,127.0.0.1
`
      const config = parseGitProxyConfig(gitConfig)

      expect(config.noProxy).toBe('localhost,127.0.0.1')
    })

    it('should skip comments and empty lines', () => {
      const gitConfig = `
# This is a comment
[http]
  ; Another comment
  proxy = http://proxy:8080

`
      const config = parseGitProxyConfig(gitConfig)

      expect(config.httpProxy).toBe('http://proxy:8080')
    })

    it('should handle different key-value formats', () => {
      const gitConfig = `
[http]
  proxy=http://proxy:8080
`
      const config = parseGitProxyConfig(gitConfig)

      expect(config.httpProxy).toBe('http://proxy:8080')
    })
  })

  // ==========================================================================
  // 8. ProxyConfig Class
  // ==========================================================================
  describe('ProxyConfig', () => {
    describe('constructor', () => {
      it('should create empty config', () => {
        const config = new ProxyConfig()

        expect(config.hasProxy()).toBe(false)
      })

      it('should accept httpProxy option', () => {
        const config = new ProxyConfig({
          httpProxy: 'http://proxy:8080',
        })

        expect(config.getHttpProxy()?.host).toBe('proxy')
        expect(config.getHttpProxy()?.port).toBe(8080)
      })

      it('should accept httpsProxy option', () => {
        const config = new ProxyConfig({
          httpsProxy: 'http://proxy:8443',
        })

        expect(config.getHttpsProxy()?.host).toBe('proxy')
        expect(config.getHttpsProxy()?.port).toBe(8443)
      })

      it('should accept socksProxy option', () => {
        const config = new ProxyConfig({
          socksProxy: 'socks5://proxy:1080',
        })

        expect(config.getSocksProxy()?.host).toBe('proxy')
        expect(config.getSocksProxy()?.port).toBe(1080)
      })

      it('should accept noProxy option as string', () => {
        const config = new ProxyConfig({
          noProxy: 'localhost,127.0.0.1',
        })

        expect(config.getNoProxyEntries()).toHaveLength(2)
      })

      it('should accept noProxy option as array', () => {
        const config = new ProxyConfig({
          noProxy: ['localhost', '127.0.0.1'],
        })

        expect(config.getNoProxyEntries()).toHaveLength(2)
      })

      it('should accept timeout option', () => {
        const config = new ProxyConfig({
          timeout: 60000,
        })

        expect(config.getTimeout()).toBe(60000)
      })

      it('should use default timeout', () => {
        const config = new ProxyConfig()

        expect(config.getTimeout()).toBe(DEFAULT_PROXY_TIMEOUT)
      })

      it('should accept strictSSL option', () => {
        const config = new ProxyConfig({
          strictSSL: false,
        })

        expect(config.getStrictSSL()).toBe(false)
      })

      it('should default strictSSL to true', () => {
        const config = new ProxyConfig()

        expect(config.getStrictSSL()).toBe(true)
      })
    })

    describe('fromEnvironment', () => {
      const originalEnv = process.env

      beforeEach(() => {
        process.env = { ...originalEnv }
        delete process.env.HTTP_PROXY
        delete process.env.HTTPS_PROXY
        delete process.env.NO_PROXY
      })

      afterEach(() => {
        process.env = originalEnv
      })

      it('should create config from environment', () => {
        process.env.HTTP_PROXY = 'http://proxy:8080'
        process.env.NO_PROXY = 'localhost'

        const config = ProxyConfig.fromEnvironment()

        expect(config.getHttpProxy()?.host).toBe('proxy')
        expect(config.getNoProxyEntries()).toHaveLength(1)
      })
    })

    describe('fromGitConfig', () => {
      it('should create config from git config', () => {
        const gitConfig = `
[http]
  proxy = http://proxy:8080
`
        const config = ProxyConfig.fromGitConfig(gitConfig, false)

        expect(config.getHttpProxy()?.host).toBe('proxy')
      })

      it('should merge with environment when mergeEnv is true', () => {
        const originalEnv = process.env
        process.env = { ...originalEnv, NO_PROXY: 'localhost' }

        const gitConfig = `
[http]
  proxy = http://proxy:8080
`
        const config = ProxyConfig.fromGitConfig(gitConfig, true)

        expect(config.getHttpProxy()?.host).toBe('proxy')
        expect(config.getNoProxyEntries()).toHaveLength(1)

        process.env = originalEnv
      })
    })

    describe('getProxyForUrl', () => {
      it('should return HTTP proxy for HTTP URLs', () => {
        const config = new ProxyConfig({
          httpProxy: 'http://http-proxy:8080',
          httpsProxy: 'http://https-proxy:8443',
        })

        const resolution = config.getProxyForUrl('http://example.com/repo.git')

        expect(resolution.useProxy).toBe(true)
        expect(resolution.proxy?.host).toBe('http-proxy')
        expect(resolution.reason).toBe('configured')
      })

      it('should return HTTPS proxy for HTTPS URLs', () => {
        const config = new ProxyConfig({
          httpProxy: 'http://http-proxy:8080',
          httpsProxy: 'http://https-proxy:8443',
        })

        const resolution = config.getProxyForUrl('https://example.com/repo.git')

        expect(resolution.useProxy).toBe(true)
        expect(resolution.proxy?.host).toBe('https-proxy')
      })

      it('should fall back to HTTP proxy for HTTPS if no HTTPS proxy', () => {
        const config = new ProxyConfig({
          httpProxy: 'http://http-proxy:8080',
        })

        const resolution = config.getProxyForUrl('https://example.com/repo.git')

        expect(resolution.useProxy).toBe(true)
        expect(resolution.proxy?.host).toBe('http-proxy')
      })

      it('should fall back to SOCKS proxy', () => {
        const config = new ProxyConfig({
          socksProxy: 'socks5://socks-proxy:1080',
        })

        const resolution = config.getProxyForUrl('https://example.com/repo.git')

        expect(resolution.useProxy).toBe(true)
        expect(resolution.proxy?.host).toBe('socks-proxy')
      })

      it('should fall back to ALL_PROXY', () => {
        const config = new ProxyConfig({
          allProxy: 'http://all-proxy:8080',
        })

        const resolution = config.getProxyForUrl('https://example.com/repo.git')

        expect(resolution.useProxy).toBe(true)
        expect(resolution.proxy?.host).toBe('all-proxy')
      })

      it('should respect NO_PROXY for exact match', () => {
        const config = new ProxyConfig({
          httpProxy: 'http://proxy:8080',
          noProxy: 'example.com',
        })

        const resolution = config.getProxyForUrl('http://example.com/repo.git')

        expect(resolution.useProxy).toBe(false)
        expect(resolution.reason).toBe('no_proxy')
      })

      it('should respect NO_PROXY for domain suffix', () => {
        const config = new ProxyConfig({
          httpProxy: 'http://proxy:8080',
          noProxy: '.internal.com',
        })

        const resolution = config.getProxyForUrl('http://app.internal.com/repo.git')

        expect(resolution.useProxy).toBe(false)
        expect(resolution.reason).toBe('no_proxy')
      })

      it('should use URL-specific proxy', () => {
        const config = new ProxyConfig({
          httpProxy: 'http://default-proxy:8080',
          urlProxies: new Map([['https://github.com', 'http://github-proxy:8080']]),
        })

        const resolution = config.getProxyForUrl('https://github.com/user/repo.git')

        expect(resolution.useProxy).toBe(true)
        expect(resolution.proxy?.host).toBe('github-proxy')
      })

      it('should return direct connection when no proxy configured', () => {
        const config = new ProxyConfig()

        const resolution = config.getProxyForUrl('https://example.com/repo.git')

        expect(resolution.useProxy).toBe(false)
        expect(resolution.reason).toBe('direct')
      })
    })

    describe('hasProxy', () => {
      it('should return true when httpProxy is set', () => {
        const config = new ProxyConfig({
          httpProxy: 'http://proxy:8080',
        })

        expect(config.hasProxy()).toBe(true)
      })

      it('should return true when httpsProxy is set', () => {
        const config = new ProxyConfig({
          httpsProxy: 'http://proxy:8080',
        })

        expect(config.hasProxy()).toBe(true)
      })

      it('should return true when socksProxy is set', () => {
        const config = new ProxyConfig({
          socksProxy: 'socks5://proxy:1080',
        })

        expect(config.hasProxy()).toBe(true)
      })

      it('should return true when allProxy is set', () => {
        const config = new ProxyConfig({
          allProxy: 'http://proxy:8080',
        })

        expect(config.hasProxy()).toBe(true)
      })

      it('should return true when urlProxies is set', () => {
        const config = new ProxyConfig({
          urlProxies: new Map([['https://github.com', 'http://proxy:8080']]),
        })

        expect(config.hasProxy()).toBe(true)
      })

      it('should return false when no proxy is set', () => {
        const config = new ProxyConfig()

        expect(config.hasProxy()).toBe(false)
      })
    })
  })

  // ==========================================================================
  // 9. Convenience Functions
  // ==========================================================================
  describe('getProxyForUrl', () => {
    const originalEnv = process.env

    beforeEach(() => {
      process.env = { ...originalEnv }
      delete process.env.HTTP_PROXY
      delete process.env.HTTPS_PROXY
      delete process.env.NO_PROXY
    })

    afterEach(() => {
      process.env = originalEnv
    })

    it('should return proxy from environment', () => {
      process.env.HTTP_PROXY = 'http://proxy:8080'

      const proxy = getProxyForUrl('http://example.com')

      expect(proxy?.host).toBe('proxy')
    })

    it('should return undefined when no proxy configured', () => {
      const proxy = getProxyForUrl('http://example.com')

      expect(proxy).toBeUndefined()
    })
  })

  describe('shouldBypassProxy', () => {
    const originalEnv = process.env

    beforeEach(() => {
      process.env = { ...originalEnv }
      delete process.env.HTTP_PROXY
      delete process.env.NO_PROXY
    })

    afterEach(() => {
      process.env = originalEnv
    })

    it('should return true for hosts in NO_PROXY', () => {
      process.env.HTTP_PROXY = 'http://proxy:8080'
      process.env.NO_PROXY = 'localhost'

      expect(shouldBypassProxy('http://localhost:3000')).toBe(true)
    })

    it('should return false for hosts not in NO_PROXY', () => {
      process.env.HTTP_PROXY = 'http://proxy:8080'
      process.env.NO_PROXY = 'localhost'

      expect(shouldBypassProxy('http://example.com')).toBe(false)
    })
  })

  // ==========================================================================
  // 10. Proxy Authentication
  // ==========================================================================
  describe('createProxyAuthHeader', () => {
    it('should create Basic auth header', () => {
      const auth = createProxyAuthHeader({
        username: 'user',
        password: 'pass',
      })

      expect(auth).toMatch(/^Basic /)
      // Base64 of "user:pass" is "dXNlcjpwYXNz"
      expect(auth).toBe('Basic dXNlcjpwYXNz')
    })

    it('should handle special characters in credentials', () => {
      const auth = createProxyAuthHeader({
        username: 'user@domain',
        password: 'p@ss:word',
      })

      expect(auth).toMatch(/^Basic /)
    })
  })

  describe('getProxyAuth', () => {
    it('should extract auth from proxy URL', () => {
      const proxy = parseProxyUrl('http://user:pass@proxy:8080')
      const auth = getProxyAuth(proxy)

      expect(auth?.username).toBe('user')
      expect(auth?.password).toBe('pass')
    })

    it('should return undefined for proxy without auth', () => {
      const proxy = parseProxyUrl('http://proxy:8080')
      const auth = getProxyAuth(proxy)

      expect(auth).toBeUndefined()
    })

    it('should return undefined for proxy with only username', () => {
      const proxy = parseProxyUrl('http://user@proxy:8080')
      const auth = getProxyAuth(proxy)

      // Username without password is not valid auth
      expect(auth).toBeUndefined()
    })
  })

  // ==========================================================================
  // 11. HTTP CONNECT Helpers
  // ==========================================================================
  describe('createConnectRequest', () => {
    it('should create CONNECT request without auth', () => {
      const request = createConnectRequest('example.com', 443)

      expect(request).toContain('CONNECT example.com:443 HTTP/1.1')
      expect(request).toContain('Host: example.com:443')
      expect(request).toMatch(/\r\n\r\n$/)
    })

    it('should include Proxy-Authorization header with auth', () => {
      const request = createConnectRequest('example.com', 443, {
        username: 'user',
        password: 'pass',
      })

      expect(request).toContain('CONNECT example.com:443 HTTP/1.1')
      expect(request).toContain('Proxy-Authorization: Basic')
    })

    it('should use CRLF line endings', () => {
      const request = createConnectRequest('example.com', 443)

      expect(request.split('\r\n').length).toBeGreaterThan(2)
    })
  })

  describe('parseConnectResponse', () => {
    it('should parse successful 200 response', () => {
      const response = 'HTTP/1.1 200 Connection Established\r\n\r\n'
      const result = parseConnectResponse(response)

      expect(result.success).toBe(true)
      expect(result.statusCode).toBe(200)
    })

    it('should parse 407 Proxy Authentication Required', () => {
      const response = 'HTTP/1.1 407 Proxy Authentication Required\r\n\r\n'
      const result = parseConnectResponse(response)

      expect(result.success).toBe(false)
      expect(result.statusCode).toBe(407)
      expect(result.error).toBe('Proxy Authentication Required')
    })

    it('should parse 502 Bad Gateway', () => {
      const response = 'HTTP/1.1 502 Bad Gateway\r\n\r\n'
      const result = parseConnectResponse(response)

      expect(result.success).toBe(false)
      expect(result.statusCode).toBe(502)
    })

    it('should handle empty response', () => {
      const result = parseConnectResponse('')

      expect(result.success).toBe(false)
      expect(result.error).toBe('Invalid HTTP response')
    })

    it('should handle invalid HTTP response', () => {
      const result = parseConnectResponse('not an HTTP response')

      expect(result.success).toBe(false)
      expect(result.error).toBe('Invalid HTTP response')
    })
  })

  // ==========================================================================
  // 12. Constants
  // ==========================================================================
  describe('Constants', () => {
    describe('DEFAULT_PROXY_PORTS', () => {
      it('should have correct default ports', () => {
        expect(DEFAULT_PROXY_PORTS.http).toBe(8080)
        expect(DEFAULT_PROXY_PORTS.https).toBe(8080)
        expect(DEFAULT_PROXY_PORTS.socks).toBe(1080)
        expect(DEFAULT_PROXY_PORTS.socks4).toBe(1080)
        expect(DEFAULT_PROXY_PORTS.socks4a).toBe(1080)
        expect(DEFAULT_PROXY_PORTS.socks5).toBe(1080)
      })
    })

    describe('PROXY_ENV_VARS', () => {
      it('should have both uppercase and lowercase variants', () => {
        expect(PROXY_ENV_VARS.HTTP_PROXY).toContain('HTTP_PROXY')
        expect(PROXY_ENV_VARS.HTTP_PROXY).toContain('http_proxy')
        expect(PROXY_ENV_VARS.HTTPS_PROXY).toContain('HTTPS_PROXY')
        expect(PROXY_ENV_VARS.HTTPS_PROXY).toContain('https_proxy')
        expect(PROXY_ENV_VARS.ALL_PROXY).toContain('ALL_PROXY')
        expect(PROXY_ENV_VARS.ALL_PROXY).toContain('all_proxy')
        expect(PROXY_ENV_VARS.NO_PROXY).toContain('NO_PROXY')
        expect(PROXY_ENV_VARS.NO_PROXY).toContain('no_proxy')
      })
    })

    describe('DEFAULT_PROXY_TIMEOUT', () => {
      it('should be 30 seconds', () => {
        expect(DEFAULT_PROXY_TIMEOUT).toBe(30000)
      })
    })
  })

  // ==========================================================================
  // 13. Integration Tests
  // ==========================================================================
  describe('Integration Tests', () => {
    describe('Complete proxy resolution flow', () => {
      const originalEnv = process.env

      beforeEach(() => {
        process.env = { ...originalEnv }
        delete process.env.HTTP_PROXY
        delete process.env.HTTPS_PROXY
        delete process.env.ALL_PROXY
        delete process.env.NO_PROXY
      })

      afterEach(() => {
        process.env = originalEnv
      })

      it('should resolve proxy for GitHub HTTPS URL', () => {
        process.env.HTTPS_PROXY = 'http://corporate-proxy:8080'
        process.env.NO_PROXY = 'localhost,.internal.com'

        const config = ProxyConfig.fromEnvironment()
        const resolution = config.getProxyForUrl('https://github.com/user/repo.git')

        expect(resolution.useProxy).toBe(true)
        expect(resolution.proxy?.host).toBe('corporate-proxy')
        expect(resolution.proxy?.port).toBe(8080)
      })

      it('should bypass proxy for internal URLs', () => {
        process.env.HTTPS_PROXY = 'http://corporate-proxy:8080'
        process.env.NO_PROXY = 'localhost,.internal.com'

        const config = ProxyConfig.fromEnvironment()
        const resolution = config.getProxyForUrl('https://git.internal.com/user/repo.git')

        expect(resolution.useProxy).toBe(false)
        expect(resolution.reason).toBe('no_proxy')
      })

      it('should handle authenticated proxy', () => {
        process.env.HTTPS_PROXY = 'http://user:pass@corporate-proxy:8080'

        const config = ProxyConfig.fromEnvironment()
        const resolution = config.getProxyForUrl('https://github.com/user/repo.git')

        expect(resolution.useProxy).toBe(true)
        expect(resolution.proxy?.username).toBe('user')
        expect(resolution.proxy?.password).toBe('pass')

        // Create CONNECT request with auth
        const auth = getProxyAuth(resolution.proxy!)
        const connectRequest = createConnectRequest('github.com', 443, auth)

        expect(connectRequest).toContain('Proxy-Authorization: Basic')
      })

      it('should handle SOCKS proxy for SSH-like operations', () => {
        const config = new ProxyConfig({
          socksProxy: 'socks5://socks-proxy:1080',
        })

        const resolution = config.getProxyForUrl('https://github.com/user/repo.git')

        expect(resolution.useProxy).toBe(true)
        expect(resolution.proxy?.protocol).toBe('socks5')
        expect(resolution.proxy?.host).toBe('socks-proxy')
      })
    })

    describe('Git config integration', () => {
      const originalEnv = process.env

      beforeEach(() => {
        process.env = { ...originalEnv }
        delete process.env.HTTP_PROXY
        delete process.env.HTTPS_PROXY
        delete process.env.NO_PROXY
      })

      afterEach(() => {
        process.env = originalEnv
      })

      it('should use git config proxy with environment fallback', () => {
        process.env.NO_PROXY = 'localhost'

        const gitConfig = `
[http]
  proxy = http://git-config-proxy:8080
`
        const config = ProxyConfig.fromGitConfig(gitConfig, true)

        // Git config proxy
        expect(config.getHttpProxy()?.host).toBe('git-config-proxy')
        // Environment NO_PROXY
        expect(config.getNoProxyEntries()).toHaveLength(1)
      })

      it('should use URL-specific git config proxy', () => {
        const gitConfig = `
[http]
  proxy = http://default-proxy:8080
[http "https://github.com"]
  proxy = http://github-proxy:8080
`
        const config = ProxyConfig.fromGitConfig(gitConfig, false)

        // Default proxy for other URLs
        const otherResolution = config.getProxyForUrl('https://gitlab.com/user/repo.git')
        expect(otherResolution.proxy?.host).toBe('default-proxy')

        // URL-specific proxy for GitHub
        const githubResolution = config.getProxyForUrl('https://github.com/user/repo.git')
        expect(githubResolution.proxy?.host).toBe('github-proxy')
      })
    })
  })
})
