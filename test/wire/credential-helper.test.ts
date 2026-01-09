import { describe, it, expect, beforeEach, vi } from 'vitest'
import {
  Credential,
  CredentialHelper,
  CredentialHelperConfig,
  CredentialHelperExecutor,
  CredentialHelperExecuteResult,
  CredentialCache,
  serializeCredential,
  parseCredential,
  parseUrlToCredential,
  parseGitCredentialConfig,
  createCredentialHelperFromConfig,
  fillCredentials,
  approveCredentials,
  rejectCredentials,
  KNOWN_HELPERS,
  DEFAULT_HELPER_TIMEOUT,
} from '../../src/wire/credential-helper'

// ============================================================================
// 1. Credential Serialization Tests
// ============================================================================
describe('Credential Serialization', () => {
  describe('serializeCredential', () => {
    it('should serialize basic credential fields', () => {
      const credential: Credential = {
        protocol: 'https',
        host: 'github.com',
        username: 'alice',
        password: 'secret123',
      }

      const result = serializeCredential(credential)

      expect(result).toContain('protocol=https')
      expect(result).toContain('host=github.com')
      expect(result).toContain('username=alice')
      expect(result).toContain('password=secret123')
    })

    it('should serialize port when present', () => {
      const credential: Credential = {
        protocol: 'https',
        host: 'example.com',
        port: 8443,
      }

      const result = serializeCredential(credential)

      expect(result).toContain('port=8443')
    })

    it('should serialize path when present', () => {
      const credential: Credential = {
        protocol: 'https',
        host: 'github.com',
        path: '/user/repo.git',
      }

      const result = serializeCredential(credential)

      expect(result).toContain('path=/user/repo.git')
    })

    it('should serialize oauth tokens', () => {
      const credential: Credential = {
        protocol: 'https',
        host: 'github.com',
        oauth_token: 'gho_xxxxx',
        oauth_refresh_token: 'refresh_xxxxx',
      }

      const result = serializeCredential(credential)

      expect(result).toContain('oauth_token=gho_xxxxx')
      expect(result).toContain('oauth_refresh_token=refresh_xxxxx')
    })

    it('should serialize password expiry', () => {
      const credential: Credential = {
        protocol: 'https',
        host: 'github.com',
        password_expiry_utc: 1704067200,
      }

      const result = serializeCredential(credential)

      expect(result).toContain('password_expiry_utc=1704067200')
    })

    it('should serialize quit flag', () => {
      const credentialQuit: Credential = { quit: true }
      const credentialNoQuit: Credential = { quit: false }

      expect(serializeCredential(credentialQuit)).toContain('quit=1')
      expect(serializeCredential(credentialNoQuit)).toContain('quit=0')
    })

    it('should omit undefined fields', () => {
      const credential: Credential = {
        protocol: 'https',
        host: 'github.com',
      }

      const result = serializeCredential(credential)

      expect(result).not.toContain('username=')
      expect(result).not.toContain('password=')
      expect(result).not.toContain('port=')
    })

    it('should end with trailing newline', () => {
      const credential: Credential = {
        protocol: 'https',
        host: 'github.com',
      }

      const result = serializeCredential(credential)

      expect(result.endsWith('\n')).toBe(true)
    })

    it('should return empty string for empty credential', () => {
      const credential: Credential = {}

      const result = serializeCredential(credential)

      expect(result).toBe('')
    })
  })

  describe('parseCredential', () => {
    it('should parse basic credential fields', () => {
      const input = 'protocol=https\nhost=github.com\nusername=alice\npassword=secret123\n'

      const result = parseCredential(input)

      expect(result.protocol).toBe('https')
      expect(result.host).toBe('github.com')
      expect(result.username).toBe('alice')
      expect(result.password).toBe('secret123')
    })

    it('should parse port as number', () => {
      const input = 'protocol=https\nhost=example.com\nport=8443\n'

      const result = parseCredential(input)

      expect(result.port).toBe(8443)
    })

    it('should parse path', () => {
      const input = 'protocol=https\nhost=github.com\npath=/user/repo.git\n'

      const result = parseCredential(input)

      expect(result.path).toBe('/user/repo.git')
    }),

    it('should parse oauth tokens', () => {
      const input = 'oauth_token=gho_xxxxx\noauth_refresh_token=refresh_xxxxx\n'

      const result = parseCredential(input)

      expect(result.oauth_token).toBe('gho_xxxxx')
      expect(result.oauth_refresh_token).toBe('refresh_xxxxx')
    })

    it('should parse password expiry as number', () => {
      const input = 'password_expiry_utc=1704067200\n'

      const result = parseCredential(input)

      expect(result.password_expiry_utc).toBe(1704067200)
    })

    it('should parse quit flag', () => {
      expect(parseCredential('quit=1\n').quit).toBe(true)
      expect(parseCredential('quit=true\n').quit).toBe(true)
      expect(parseCredential('quit=0\n').quit).toBe(false)
    })

    it('should handle empty lines', () => {
      const input = '\nprotocol=https\n\nhost=github.com\n\n'

      const result = parseCredential(input)

      expect(result.protocol).toBe('https')
      expect(result.host).toBe('github.com')
    })

    it('should handle lines without equals sign', () => {
      const input = 'protocol=https\ninvalid line\nhost=github.com\n'

      const result = parseCredential(input)

      expect(result.protocol).toBe('https')
      expect(result.host).toBe('github.com')
    })

    it('should handle values containing equals sign', () => {
      const input = 'password=secret=with=equals\n'

      const result = parseCredential(input)

      expect(result.password).toBe('secret=with=equals')
    })

    it('should handle empty input', () => {
      const result = parseCredential('')

      expect(result).toEqual({})
    })

    it('should round-trip serialize and parse', () => {
      const original: Credential = {
        protocol: 'https',
        host: 'github.com',
        port: 443,
        path: '/user/repo.git',
        username: 'alice',
        password: 'secret123',
        oauth_token: 'gho_xxxxx',
        password_expiry_utc: 1704067200,
      }

      const serialized = serializeCredential(original)
      const parsed = parseCredential(serialized)

      expect(parsed).toEqual(original)
    })
  })
})

// ============================================================================
// 2. URL Parsing Tests
// ============================================================================
describe('URL Parsing', () => {
  describe('parseUrlToCredential', () => {
    it('should parse HTTPS URL', () => {
      const result = parseUrlToCredential('https://github.com/user/repo.git')

      expect(result.protocol).toBe('https')
      expect(result.host).toBe('github.com')
    })

    it('should parse HTTP URL', () => {
      const result = parseUrlToCredential('http://example.com/repo.git')

      expect(result.protocol).toBe('http')
      expect(result.host).toBe('example.com')
    })

    it('should parse URL with username', () => {
      const result = parseUrlToCredential('https://alice@github.com/user/repo.git')

      expect(result.protocol).toBe('https')
      expect(result.host).toBe('github.com')
      expect(result.username).toBe('alice')
    })

    it('should parse URL with username and password', () => {
      const result = parseUrlToCredential('https://alice:secret@github.com/repo.git')

      expect(result.username).toBe('alice')
      expect(result.password).toBe('secret')
    })

    it('should parse URL with port', () => {
      const result = parseUrlToCredential('https://example.com:8443/repo.git')

      expect(result.host).toBe('example.com')
      expect(result.port).toBe(8443)
    })

    it('should parse URL with path when useHttpPath is true', () => {
      const result = parseUrlToCredential('https://github.com/user/repo.git', {
        useHttpPath: true,
      })

      expect(result.path).toBe('/user/repo.git')
    })

    it('should not include path when useHttpPath is false', () => {
      const result = parseUrlToCredential('https://github.com/user/repo.git', {
        useHttpPath: false,
      })

      expect(result.path).toBeUndefined()
    })

    it('should parse SSH URL (git@host:path format)', () => {
      const result = parseUrlToCredential('git@github.com:user/repo.git')

      expect(result.protocol).toBe('ssh')
      expect(result.host).toBe('github.com')
      expect(result.username).toBe('git')
    })

    it('should parse SSH URL with path when useHttpPath is true', () => {
      const result = parseUrlToCredential('git@github.com:user/repo.git', {
        useHttpPath: true,
      })

      expect(result.path).toBe('/user/repo.git')
    })

    it('should decode URL-encoded username', () => {
      const result = parseUrlToCredential('https://alice%40example.com@github.com/repo')

      expect(result.username).toBe('alice@example.com')
    })

    it('should handle URL with no credentials', () => {
      const result = parseUrlToCredential('https://github.com/repo.git')

      expect(result.username).toBeUndefined()
      expect(result.password).toBeUndefined()
    })
  })
})

// ============================================================================
// 3. Credential Cache Tests
// ============================================================================
describe('CredentialCache', () => {
  let cache: CredentialCache

  beforeEach(() => {
    cache = new CredentialCache({ defaultTTL: 1000 }) // 1 second TTL
  })

  it('should store and retrieve credentials', () => {
    const credential: Credential = {
      protocol: 'https',
      host: 'github.com',
      username: 'alice',
      password: 'secret',
    }

    cache.store(credential)
    const result = cache.get({ protocol: 'https', host: 'github.com' })

    expect(result).toEqual(credential)
  })

  it('should return undefined for non-existent credentials', () => {
    const result = cache.get({ protocol: 'https', host: 'github.com' })

    expect(result).toBeUndefined()
  })

  it('should erase credentials', () => {
    const credential: Credential = {
      protocol: 'https',
      host: 'github.com',
      username: 'alice',
      password: 'secret',
    }

    cache.store(credential)
    cache.erase({ protocol: 'https', host: 'github.com' })
    const result = cache.get({ protocol: 'https', host: 'github.com' })

    expect(result).toBeUndefined()
  })

  it('should clear all credentials', () => {
    cache.store({ protocol: 'https', host: 'github.com', username: 'a', password: 'b' })
    cache.store({ protocol: 'https', host: 'gitlab.com', username: 'c', password: 'd' })

    expect(cache.size).toBe(2)

    cache.clear()

    expect(cache.size).toBe(0)
  })

  it('should expire credentials after TTL', async () => {
    const credential: Credential = {
      protocol: 'https',
      host: 'github.com',
      username: 'alice',
      password: 'secret',
    }

    cache.store(credential, 50) // 50ms TTL

    // Should be present immediately
    expect(cache.get({ protocol: 'https', host: 'github.com' })).toBeDefined()

    // Wait for TTL
    await new Promise(resolve => setTimeout(resolve, 100))

    // Should be expired
    expect(cache.get({ protocol: 'https', host: 'github.com' })).toBeUndefined()
  })

  it('should use password_expiry_utc for expiry', () => {
    const now = Math.floor(Date.now() / 1000)
    const credential: Credential = {
      protocol: 'https',
      host: 'github.com',
      username: 'alice',
      password: 'secret',
      password_expiry_utc: now - 1, // Already expired
    }

    cache.store(credential)

    expect(cache.get({ protocol: 'https', host: 'github.com' })).toBeUndefined()
  })

  it('should use port in cache key', () => {
    cache.store({
      protocol: 'https',
      host: 'example.com',
      port: 443,
      username: 'a',
      password: 'b',
    })
    cache.store({
      protocol: 'https',
      host: 'example.com',
      port: 8443,
      username: 'c',
      password: 'd',
    })

    expect(cache.size).toBe(2)
    expect(cache.get({ protocol: 'https', host: 'example.com', port: 443 })?.username).toBe('a')
    expect(cache.get({ protocol: 'https', host: 'example.com', port: 8443 })?.username).toBe('c')
  })

  it('should use path in cache key', () => {
    cache.store({
      protocol: 'https',
      host: 'github.com',
      path: '/user1/repo',
      username: 'a',
      password: 'b',
    })
    cache.store({
      protocol: 'https',
      host: 'github.com',
      path: '/user2/repo',
      username: 'c',
      password: 'd',
    })

    expect(cache.size).toBe(2)
  })
})

// ============================================================================
// 4. Credential Helper Tests
// ============================================================================
describe('CredentialHelper', () => {
  let mockExecutor: CredentialHelperExecutor
  let helper: CredentialHelper

  beforeEach(() => {
    mockExecutor = {
      execute: vi.fn(),
    }
  })

  describe('fill', () => {
    it('should return credentials from cache first', async () => {
      helper = new CredentialHelper({ helpers: ['store'] }, mockExecutor)

      // Pre-populate cache via approve
      await helper.approve({
        protocol: 'https',
        host: 'github.com',
        username: 'alice',
        password: 'cached-secret',
      })

      // Clear mock call count after approve (approve also calls executor)
      vi.mocked(mockExecutor.execute).mockClear()

      const result = await helper.fill('https://github.com/repo.git')

      expect(result.found).toBe(true)
      expect(result.helperUsed).toBe('cache')
      expect(result.credential.username).toBe('alice')
      expect(result.credential.password).toBe('cached-secret')
      expect(mockExecutor.execute).not.toHaveBeenCalled()
    })

    it('should call helper when cache miss', async () => {
      vi.mocked(mockExecutor.execute).mockResolvedValue({
        output: 'username=alice\npassword=helper-secret\n',
      })

      helper = new CredentialHelper({ helpers: ['store'] }, mockExecutor)
      const result = await helper.fill('https://github.com/repo.git')

      expect(result.found).toBe(true)
      expect(result.helperUsed).toBe('store')
      expect(result.credential.username).toBe('alice')
      expect(result.credential.password).toBe('helper-secret')
      expect(mockExecutor.execute).toHaveBeenCalledWith('store', 'get', expect.any(String))
    })

    it('should try multiple helpers in order', async () => {
      vi.mocked(mockExecutor.execute)
        .mockResolvedValueOnce({ output: '' }) // First helper returns nothing
        .mockResolvedValueOnce({ output: 'username=bob\npassword=from-second\n' })

      helper = new CredentialHelper({ helpers: ['first', 'second'] }, mockExecutor)
      const result = await helper.fill('https://github.com/repo.git')

      expect(result.found).toBe(true)
      expect(result.helperUsed).toBe('second')
      expect(result.credential.username).toBe('bob')
      expect(mockExecutor.execute).toHaveBeenCalledTimes(2)
    })

    it('should return not found when no helpers succeed', async () => {
      vi.mocked(mockExecutor.execute).mockResolvedValue({ output: '' })

      helper = new CredentialHelper({ helpers: ['store'] }, mockExecutor)
      const result = await helper.fill('https://github.com/repo.git')

      expect(result.found).toBe(false)
    })

    it('should continue to next helper on error', async () => {
      vi.mocked(mockExecutor.execute)
        .mockRejectedValueOnce(new Error('Helper failed'))
        .mockResolvedValueOnce({ output: 'username=alice\npassword=secret\n' })

      helper = new CredentialHelper({ helpers: ['broken', 'working'] }, mockExecutor)
      const result = await helper.fill('https://github.com/repo.git')

      expect(result.found).toBe(true)
      expect(result.helperUsed).toBe('working')
    })

    it('should accept credential object as input', async () => {
      vi.mocked(mockExecutor.execute).mockResolvedValue({
        output: 'username=alice\npassword=secret\n',
      })

      helper = new CredentialHelper({ helpers: ['store'] }, mockExecutor)
      const result = await helper.fill({ protocol: 'https', host: 'github.com' })

      expect(result.found).toBe(true)
    })

    it('should merge helper response with query', async () => {
      vi.mocked(mockExecutor.execute).mockResolvedValue({
        output: 'username=alice\npassword=secret\n', // No protocol/host
      })

      helper = new CredentialHelper({ helpers: ['store'] }, mockExecutor)
      const result = await helper.fill({ protocol: 'https', host: 'github.com' })

      expect(result.credential.protocol).toBe('https')
      expect(result.credential.host).toBe('github.com')
      expect(result.credential.username).toBe('alice')
    })

    it('should apply default username when not found', async () => {
      vi.mocked(mockExecutor.execute).mockResolvedValue({ output: '' })

      helper = new CredentialHelper({
        helpers: ['store'],
        defaultUsername: 'default-user',
      }, mockExecutor)
      const result = await helper.fill('https://github.com/repo.git')

      expect(result.found).toBe(false)
      expect(result.credential.username).toBe('default-user')
    })

    it('should cache filled credentials', async () => {
      vi.mocked(mockExecutor.execute).mockResolvedValue({
        output: 'username=alice\npassword=secret\n',
      })

      helper = new CredentialHelper({ helpers: ['store'] }, mockExecutor)

      // First call - hits helper
      await helper.fill('https://github.com/repo.git')
      expect(mockExecutor.execute).toHaveBeenCalledTimes(1)

      // Second call - should use cache
      const result = await helper.fill('https://github.com/repo.git')
      expect(mockExecutor.execute).toHaveBeenCalledTimes(1) // No additional call
      expect(result.helperUsed).toBe('cache')
    })

    it('should handle quit signal', async () => {
      vi.mocked(mockExecutor.execute).mockResolvedValue({
        output: 'username=alice\npassword=secret\nquit=1\n',
      })

      helper = new CredentialHelper({ helpers: ['store', 'cache'] }, mockExecutor)
      const result = await helper.fill('https://github.com/repo.git')

      expect(result.found).toBe(true)
      expect(result.credential.quit).toBe(true)
      // Should not continue to next helper when quit=true
      expect(mockExecutor.execute).toHaveBeenCalledTimes(1)
    })

    it('should include path when useHttpPath is true', async () => {
      vi.mocked(mockExecutor.execute).mockResolvedValue({
        output: 'username=alice\npassword=secret\n',
      })

      helper = new CredentialHelper({ helpers: ['store'], useHttpPath: true }, mockExecutor)
      await helper.fill('https://github.com/user/repo.git')

      const callArg = vi.mocked(mockExecutor.execute).mock.calls[0][2]
      expect(callArg).toContain('path=')
    })

    it('should accept oauth_token instead of password', async () => {
      vi.mocked(mockExecutor.execute).mockResolvedValue({
        output: 'username=alice\noauth_token=gho_xxxxx\n',
      })

      helper = new CredentialHelper({ helpers: ['store'] }, mockExecutor)
      const result = await helper.fill('https://github.com/repo.git')

      expect(result.found).toBe(true)
      expect(result.credential.oauth_token).toBe('gho_xxxxx')
    })
  })

  describe('approve', () => {
    it('should store credentials in cache', async () => {
      helper = new CredentialHelper({ helpers: [] }, mockExecutor)

      await helper.approve({
        protocol: 'https',
        host: 'github.com',
        username: 'alice',
        password: 'secret',
      })

      const result = await helper.fill('https://github.com/repo.git')
      expect(result.found).toBe(true)
      expect(result.helperUsed).toBe('cache')
    })

    it('should notify all helpers', async () => {
      vi.mocked(mockExecutor.execute).mockResolvedValue({ output: '' })

      helper = new CredentialHelper({ helpers: ['store', 'cache'] }, mockExecutor)
      const result = await helper.approve({
        protocol: 'https',
        host: 'github.com',
        username: 'alice',
        password: 'secret',
      })

      expect(result.success).toBe(true)
      expect(result.helpersNotified).toEqual(['store', 'cache'])
      expect(mockExecutor.execute).toHaveBeenCalledTimes(2)
    })

    it('should collect errors but continue', async () => {
      vi.mocked(mockExecutor.execute)
        .mockRejectedValueOnce(new Error('Helper 1 failed'))
        .mockResolvedValueOnce({ output: '' })

      helper = new CredentialHelper({ helpers: ['broken', 'working'] }, mockExecutor)
      const result = await helper.approve({
        protocol: 'https',
        host: 'github.com',
        username: 'alice',
        password: 'secret',
      })

      expect(result.success).toBe(false)
      expect(result.helpersNotified).toEqual(['working'])
      expect(result.errors).toHaveLength(1)
    })

    it('should pass store operation to helpers', async () => {
      vi.mocked(mockExecutor.execute).mockResolvedValue({ output: '' })

      helper = new CredentialHelper({ helpers: ['store'] }, mockExecutor)
      await helper.approve({
        protocol: 'https',
        host: 'github.com',
        username: 'alice',
        password: 'secret',
      })

      expect(mockExecutor.execute).toHaveBeenCalledWith('store', 'store', expect.any(String))
    })
  })

  describe('reject', () => {
    it('should remove credentials from cache', async () => {
      helper = new CredentialHelper({ helpers: [] }, mockExecutor)

      // Add to cache
      await helper.approve({
        protocol: 'https',
        host: 'github.com',
        username: 'alice',
        password: 'secret',
      })

      // Reject
      await helper.reject({ protocol: 'https', host: 'github.com' })

      // Should no longer be in cache
      const result = await helper.fill('https://github.com/repo.git')
      expect(result.found).toBe(false)
    })

    it('should notify all helpers with erase operation', async () => {
      vi.mocked(mockExecutor.execute).mockResolvedValue({ output: '' })

      helper = new CredentialHelper({ helpers: ['store', 'cache'] }, mockExecutor)
      await helper.reject({
        protocol: 'https',
        host: 'github.com',
        username: 'alice',
      })

      expect(mockExecutor.execute).toHaveBeenCalledWith('store', 'erase', expect.any(String))
      expect(mockExecutor.execute).toHaveBeenCalledWith('cache', 'erase', expect.any(String))
    })

    it('should return success and helpers notified', async () => {
      vi.mocked(mockExecutor.execute).mockResolvedValue({ output: '' })

      helper = new CredentialHelper({ helpers: ['store'] }, mockExecutor)
      const result = await helper.reject({
        protocol: 'https',
        host: 'github.com',
        username: 'alice',
      })

      expect(result.success).toBe(true)
      expect(result.helpersNotified).toEqual(['store'])
    })
  })

  describe('URL-specific configuration', () => {
    it('should use URL-specific helper', async () => {
      vi.mocked(mockExecutor.execute).mockResolvedValue({
        output: 'username=alice\npassword=secret\n',
      })

      const urlConfigs = new Map([
        ['https://github.com', { urlPattern: 'https://github.com', helper: 'github-helper' }],
      ])

      helper = new CredentialHelper({
        helpers: ['default-helper'],
        urlConfigs,
      }, mockExecutor)

      await helper.fill('https://github.com/repo.git')

      expect(mockExecutor.execute).toHaveBeenCalledWith('github-helper', 'get', expect.any(String))
    })

    it('should use longest matching URL pattern', async () => {
      vi.mocked(mockExecutor.execute).mockResolvedValue({
        output: 'username=alice\npassword=secret\n',
      })

      const urlConfigs = new Map([
        ['https://github.com', { urlPattern: 'https://github.com', helper: 'short' }],
        ['https://github.com/org', { urlPattern: 'https://github.com/org', helper: 'long' }],
      ])

      helper = new CredentialHelper({
        helpers: ['default'],
        urlConfigs,
        useHttpPath: true,
      }, mockExecutor)

      await helper.fill('https://github.com/org/repo.git')

      expect(mockExecutor.execute).toHaveBeenCalledWith('long', 'get', expect.any(String))
    })
  })

  describe('helper management', () => {
    it('should add helper', () => {
      helper = new CredentialHelper({ helpers: ['store'] })
      helper.addHelper('cache')

      expect(helper.getConfig().helpers).toEqual(['store', 'cache'])
    })

    it('should not add duplicate helper', () => {
      helper = new CredentialHelper({ helpers: ['store'] })
      helper.addHelper('store')

      expect(helper.getConfig().helpers).toEqual(['store'])
    })

    it('should remove helper', () => {
      helper = new CredentialHelper({ helpers: ['store', 'cache'] })
      helper.removeHelper('store')

      expect(helper.getConfig().helpers).toEqual(['cache'])
    })

    it('should set executor', async () => {
      helper = new CredentialHelper({ helpers: ['store'] })
      helper.setExecutor(mockExecutor)

      vi.mocked(mockExecutor.execute).mockResolvedValue({
        output: 'username=alice\npassword=secret\n',
      })

      await helper.fill('https://github.com/repo.git')

      expect(mockExecutor.execute).toHaveBeenCalled()
    })

    it('should clear cache', async () => {
      helper = new CredentialHelper({ helpers: [] })

      await helper.approve({
        protocol: 'https',
        host: 'github.com',
        username: 'alice',
        password: 'secret',
      })

      helper.clearCache()

      const result = await helper.fill('https://github.com/repo.git')
      expect(result.found).toBe(false)
    })
  })

  describe('no executor configured', () => {
    it('should return not found when no executor', async () => {
      helper = new CredentialHelper({ helpers: ['store'] })
      const result = await helper.fill('https://github.com/repo.git')

      expect(result.found).toBe(false)
    })
  })
})

// ============================================================================
// 5. Git Config Parsing Tests
// ============================================================================
describe('Git Config Parsing', () => {
  describe('parseGitCredentialConfig', () => {
    it('should parse single helper', () => {
      const config = `[credential]
  helper = store`

      const result = parseGitCredentialConfig(config)

      expect(result.helpers).toEqual(['store'])
    })

    it('should parse multiple helpers', () => {
      const config = `[credential]
  helper = osxkeychain
  helper = cache --timeout=300`

      const result = parseGitCredentialConfig(config)

      expect(result.helpers).toEqual(['osxkeychain', 'cache --timeout=300'])
    })

    it('should parse empty helper (clear helpers)', () => {
      const config = `[credential]
  helper = store
  helper =
  helper = cache`

      const result = parseGitCredentialConfig(config)

      // Empty helper clears previous, then adds new ones
      expect(result.helpers).toEqual(['cache'])
    })

    it('should parse useHttpPath', () => {
      const configTrue = `[credential]
  useHttpPath = true`
      const configFalse = `[credential]
  useHttpPath = false`

      expect(parseGitCredentialConfig(configTrue).useHttpPath).toBe(true)
      expect(parseGitCredentialConfig(configFalse).useHttpPath).toBe(false)
    })

    it('should parse default username', () => {
      const config = `[credential]
  username = alice`

      const result = parseGitCredentialConfig(config)

      expect(result.defaultUsername).toBe('alice')
    })

    it('should parse URL-specific configuration', () => {
      const config = `[credential "https://github.com"]
  helper = osxkeychain
  username = alice`

      const result = parseGitCredentialConfig(config)

      const urlConfig = result.urlConfigs?.get('https://github.com')
      expect(urlConfig).toBeDefined()
      expect(urlConfig?.helper).toBe('osxkeychain')
      expect(urlConfig?.username).toBe('alice')
    })

    it('should parse multiple URL-specific configurations', () => {
      const config = `[credential "https://github.com"]
  username = alice
[credential "https://gitlab.com"]
  username = bob`

      const result = parseGitCredentialConfig(config)

      expect(result.urlConfigs?.get('https://github.com')?.username).toBe('alice')
      expect(result.urlConfigs?.get('https://gitlab.com')?.username).toBe('bob')
    })

    it('should handle comments and empty lines', () => {
      const config = `
; This is a comment
# This is also a comment
[credential]
  ; Another comment
  helper = store

  username = alice`

      const result = parseGitCredentialConfig(config)

      expect(result.helpers).toEqual(['store'])
      expect(result.defaultUsername).toBe('alice')
    })

    it('should ignore non-credential sections', () => {
      const config = `[user]
  name = Alice
  email = alice@example.com
[credential]
  helper = store
[remote "origin"]
  url = https://github.com/repo.git`

      const result = parseGitCredentialConfig(config)

      expect(result.helpers).toEqual(['store'])
    })

    it('should handle case-insensitive keys', () => {
      const config = `[credential]
  Helper = store
  USEHTTPPATH = true`

      const result = parseGitCredentialConfig(config)

      expect(result.helpers).toEqual(['store'])
      expect(result.useHttpPath).toBe(true)
    })

    it('should parse useHttpPath with value 1', () => {
      const config = `[credential]
  useHttpPath = 1`

      const result = parseGitCredentialConfig(config)

      expect(result.useHttpPath).toBe(true)
    })
  })

  describe('createCredentialHelperFromConfig', () => {
    it('should create helper from config string', async () => {
      const config = `[credential]
  helper = store
  username = alice`

      const mockExecutor: CredentialHelperExecutor = {
        execute: vi.fn().mockResolvedValue({
          output: 'username=alice\npassword=secret\n',
        }),
      }

      const helper = createCredentialHelperFromConfig(config, mockExecutor)
      const result = await helper.fill('https://github.com/repo.git')

      expect(result.found).toBe(true)
      expect(result.credential.username).toBe('alice')
    })
  })
})

// ============================================================================
// 6. Standalone Functions Tests
// ============================================================================
describe('Standalone Functions', () => {
  let mockExecutor: CredentialHelperExecutor
  let helper: CredentialHelper

  beforeEach(() => {
    mockExecutor = {
      execute: vi.fn().mockResolvedValue({
        output: 'username=alice\npassword=secret\n',
      }),
    }
    helper = new CredentialHelper({ helpers: ['store'] }, mockExecutor)
  })

  describe('fillCredentials', () => {
    it('should fill credentials via helper', async () => {
      const result = await fillCredentials(helper, 'https://github.com/repo.git')

      expect(result.found).toBe(true)
      expect(result.credential.username).toBe('alice')
    })
  })

  describe('approveCredentials', () => {
    it('should approve credentials via helper', async () => {
      const result = await approveCredentials(helper, {
        protocol: 'https',
        host: 'github.com',
        username: 'alice',
        password: 'secret',
      })

      expect(result.success).toBe(true)
    })
  })

  describe('rejectCredentials', () => {
    it('should reject credentials via helper', async () => {
      const result = await rejectCredentials(helper, {
        protocol: 'https',
        host: 'github.com',
        username: 'alice',
      })

      expect(result.success).toBe(true)
    })
  })
})

// ============================================================================
// 7. Constants Tests
// ============================================================================
describe('Constants', () => {
  it('should export known helpers', () => {
    expect(KNOWN_HELPERS.OSXKEYCHAIN).toBe('osxkeychain')
    expect(KNOWN_HELPERS.WINCRED).toBe('wincred')
    expect(KNOWN_HELPERS.LIBSECRET).toBe('libsecret')
    expect(KNOWN_HELPERS.STORE).toBe('store')
    expect(KNOWN_HELPERS.CACHE).toBe('cache')
    expect(KNOWN_HELPERS.GCM).toBe('manager')
    expect(KNOWN_HELPERS.GCM_CORE).toBe('manager-core')
  })

  it('should export default timeout', () => {
    expect(DEFAULT_HELPER_TIMEOUT).toBe(30000)
  })
})

// ============================================================================
// 8. Error Handling Tests
// ============================================================================
describe('Error Handling', () => {
  it('should handle helper returning exit code', async () => {
    const mockExecutor: CredentialHelperExecutor = {
      execute: vi.fn().mockResolvedValue({
        output: '',
        exitCode: 1,
        error: 'Credential not found',
      }),
    }

    const helper = new CredentialHelper({ helpers: ['store'] }, mockExecutor)
    const result = await helper.fill('https://github.com/repo.git')

    // Should continue to next helper (or return not found)
    expect(result.found).toBe(false)
  })

  it('should handle malformed helper output', () => {
    // parseCredential should handle garbage input gracefully
    const result = parseCredential('garbage data without equals sign\nmore garbage\n')

    expect(result).toEqual({})
  })

  it('should handle URL parsing failures gracefully', () => {
    // Invalid URL format
    const result = parseUrlToCredential('not-a-valid-url')

    // Should still return an object, possibly empty
    expect(result).toBeDefined()
  })
})

// ============================================================================
// 9. Integration-style Tests
// ============================================================================
describe('Integration', () => {
  it('should handle full authentication flow', async () => {
    const mockExecutor: CredentialHelperExecutor = {
      execute: vi.fn().mockImplementation(async (helper, operation, input) => {
        if (operation === 'get') {
          // Simulate stored credential
          return { output: 'username=alice\npassword=stored-token\n' }
        }
        return { output: '' }
      }),
    }

    const helper = new CredentialHelper({ helpers: ['store'] }, mockExecutor)

    // 1. Fill credentials
    const fillResult = await helper.fill('https://github.com/user/repo.git')
    expect(fillResult.found).toBe(true)
    expect(fillResult.credential.username).toBe('alice')

    // 2. Use credentials for auth (simulated success)

    // 3. Approve credentials
    const approveResult = await helper.approve(fillResult.credential)
    expect(approveResult.success).toBe(true)

    // 4. Later, fill again (should use cache)
    const refillResult = await helper.fill('https://github.com/user/repo.git')
    expect(refillResult.helperUsed).toBe('cache')
  })

  it('should handle failed authentication flow', async () => {
    const mockExecutor: CredentialHelperExecutor = {
      execute: vi.fn().mockResolvedValue({
        output: 'username=alice\npassword=wrong-token\n',
      }),
    }

    const helper = new CredentialHelper({ helpers: ['store'] }, mockExecutor)

    // 1. Fill credentials
    const fillResult = await helper.fill('https://github.com/repo.git')
    expect(fillResult.found).toBe(true)

    // 2. Auth fails (simulated)

    // 3. Reject credentials
    const rejectResult = await helper.reject(fillResult.credential)
    expect(rejectResult.success).toBe(true)

    // 4. Credentials should be removed from cache
    vi.mocked(mockExecutor.execute).mockResolvedValue({ output: '' })
    const refillResult = await helper.fill('https://github.com/repo.git')
    expect(refillResult.helperUsed).not.toBe('cache')
  })
})
