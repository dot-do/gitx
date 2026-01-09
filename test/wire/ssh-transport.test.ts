import { describe, it, expect, beforeEach } from 'vitest'
import {
  parseSSHUrl,
  isSSHUrl,
  stringifySSHUrl,
  SSHUrl,
  SSHTransport,
  SSHTransportError,
  SSHTransportErrorCode,
  parseRefAdvertisement,
  buildWantRequest,
  buildPushRequest,
  buildSSHCommand,
  DEFAULT_SSH_FETCH_CAPABILITIES,
  DEFAULT_SSH_PUSH_CAPABILITIES,
  getSSHAgentSocket,
  isSSHAgentAvailable,
} from '../../src/wire/ssh-transport'
import { encodePktLine, FLUSH_PKT } from '../../src/wire/pkt-line'

// Sample SHA-1 hashes for testing
const SHA1_COMMIT_1 = 'a'.repeat(40)
const SHA1_COMMIT_2 = 'b'.repeat(40)
const SHA1_COMMIT_3 = 'c'.repeat(40)
const ZERO_SHA = '0'.repeat(40)

describe('Git SSH Transport', () => {
  // ==========================================================================
  // 1. SSH URL Parsing
  // ==========================================================================
  describe('parseSSHUrl', () => {
    describe('standard ssh:// URLs', () => {
      it('should parse basic ssh:// URL', () => {
        const url = parseSSHUrl('ssh://github.com/user/repo.git')

        expect(url.protocol).toBe('ssh')
        expect(url.host).toBe('github.com')
        expect(url.port).toBe(22)
        expect(url.user).toBe('git')
        expect(url.path).toBe('user/repo.git')
      })

      it('should parse ssh:// URL with user', () => {
        const url = parseSSHUrl('ssh://git@github.com/user/repo.git')

        expect(url.protocol).toBe('ssh')
        expect(url.host).toBe('github.com')
        expect(url.user).toBe('git')
        expect(url.path).toBe('user/repo.git')
      })

      it('should parse ssh:// URL with custom user', () => {
        const url = parseSSHUrl('ssh://myuser@example.com/repo.git')

        expect(url.user).toBe('myuser')
        expect(url.host).toBe('example.com')
      })

      it('should parse ssh:// URL with custom port', () => {
        const url = parseSSHUrl('ssh://git@example.com:2222/repo.git')

        expect(url.port).toBe(2222)
        expect(url.host).toBe('example.com')
      })

      it('should parse ssh:// URL with user and port', () => {
        const url = parseSSHUrl('ssh://deploy@server.example.com:8022/repos/project.git')

        expect(url.user).toBe('deploy')
        expect(url.host).toBe('server.example.com')
        expect(url.port).toBe(8022)
        expect(url.path).toBe('repos/project.git')
      })

      it('should handle empty path', () => {
        const url = parseSSHUrl('ssh://git@github.com/')

        expect(url.path).toBe('')
      })

      it('should preserve original URL', () => {
        const originalUrl = 'ssh://git@github.com/user/repo.git'
        const url = parseSSHUrl(originalUrl)

        expect(url.original).toBe(originalUrl)
      })
    })

    describe('git+ssh:// URLs', () => {
      it('should parse git+ssh:// URL', () => {
        const url = parseSSHUrl('git+ssh://github.com/user/repo.git')

        expect(url.protocol).toBe('git+ssh')
        expect(url.host).toBe('github.com')
        expect(url.path).toBe('user/repo.git')
      })

      it('should parse git+ssh:// URL with user', () => {
        const url = parseSSHUrl('git+ssh://git@github.com/user/repo.git')

        expect(url.protocol).toBe('git+ssh')
        expect(url.user).toBe('git')
      })

      it('should parse git+ssh:// URL with port', () => {
        const url = parseSSHUrl('git+ssh://git@example.com:2222/repo.git')

        expect(url.protocol).toBe('git+ssh')
        expect(url.port).toBe(2222)
      })
    })

    describe('SCP-style URLs', () => {
      it('should parse SCP-style URL (user@host:path)', () => {
        const url = parseSSHUrl('git@github.com:user/repo.git')

        expect(url.protocol).toBe('scp')
        expect(url.host).toBe('github.com')
        expect(url.user).toBe('git')
        expect(url.path).toBe('user/repo.git')
        expect(url.port).toBe(22)
      })

      it('should parse SCP-style URL without explicit user', () => {
        const url = parseSSHUrl('github.com:user/repo.git')

        expect(url.protocol).toBe('scp')
        expect(url.user).toBe('git')
        expect(url.host).toBe('github.com')
        expect(url.path).toBe('user/repo.git')
      })

      it('should parse SCP-style URL with custom user', () => {
        const url = parseSSHUrl('deploy@server.example.com:project.git')

        expect(url.user).toBe('deploy')
        expect(url.host).toBe('server.example.com')
        expect(url.path).toBe('project.git')
      })

      it('should parse SCP-style URL with nested path', () => {
        const url = parseSSHUrl('git@gitlab.com:group/subgroup/project.git')

        expect(url.host).toBe('gitlab.com')
        expect(url.path).toBe('group/subgroup/project.git')
      })
    })

    describe('error cases', () => {
      it('should throw for empty URL', () => {
        expect(() => parseSSHUrl('')).toThrow(SSHTransportError)
        expect(() => parseSSHUrl('')).toThrow('non-empty string')
      })

      it('should throw for null/undefined URL', () => {
        expect(() => parseSSHUrl(null as any)).toThrow(SSHTransportError)
        expect(() => parseSSHUrl(undefined as any)).toThrow(SSHTransportError)
      })

      it('should throw for HTTP URLs', () => {
        expect(() => parseSSHUrl('https://github.com/user/repo.git')).toThrow(SSHTransportError)
        try {
          parseSSHUrl('https://github.com/user/repo.git')
        } catch (e) {
          expect((e as SSHTransportError).code).toBe(SSHTransportErrorCode.INVALID_URL)
        }
      })

      it('should throw for local file paths', () => {
        expect(() => parseSSHUrl('/path/to/repo.git')).toThrow(SSHTransportError)
      })

      it('should throw for Windows paths that look like SCP', () => {
        expect(() => parseSSHUrl('C:\\path\\to\\repo.git')).toThrow(SSHTransportError)
        expect(() => parseSSHUrl('C:\\path\\to\\repo.git')).toThrow('Windows path')
      })

      it('should throw for malformed ssh:// URL', () => {
        expect(() => parseSSHUrl('ssh://')).toThrow(SSHTransportError)
        expect(() => parseSSHUrl('ssh:///path')).toThrow(SSHTransportError)
      })
    })

    describe('edge cases', () => {
      it('should handle URL with whitespace', () => {
        const url = parseSSHUrl('  ssh://git@github.com/repo.git  ')

        expect(url.host).toBe('github.com')
      })

      it('should handle IP address as host', () => {
        const url = parseSSHUrl('ssh://git@192.168.1.100/repo.git')

        expect(url.host).toBe('192.168.1.100')
      })

      it('should handle localhost', () => {
        const url = parseSSHUrl('ssh://git@localhost/repo.git')

        expect(url.host).toBe('localhost')
      })

      it('should handle underscore in hostname', () => {
        const url = parseSSHUrl('ssh://git@my_server.local/repo.git')

        expect(url.host).toBe('my_server.local')
      })
    })
  })

  // ==========================================================================
  // 2. isSSHUrl Detection
  // ==========================================================================
  describe('isSSHUrl', () => {
    it('should return true for ssh:// URLs', () => {
      expect(isSSHUrl('ssh://github.com/repo')).toBe(true)
      expect(isSSHUrl('ssh://git@github.com/repo')).toBe(true)
      expect(isSSHUrl('ssh://git@example.com:2222/repo')).toBe(true)
    })

    it('should return true for git+ssh:// URLs', () => {
      expect(isSSHUrl('git+ssh://github.com/repo')).toBe(true)
      expect(isSSHUrl('git+ssh://git@github.com/repo')).toBe(true)
    })

    it('should return true for SCP-style URLs', () => {
      expect(isSSHUrl('git@github.com:user/repo.git')).toBe(true)
      expect(isSSHUrl('deploy@server.com:project.git')).toBe(true)
      expect(isSSHUrl('example.com:repo.git')).toBe(true)
    })

    it('should return false for HTTP/HTTPS URLs', () => {
      expect(isSSHUrl('https://github.com/user/repo.git')).toBe(false)
      expect(isSSHUrl('http://github.com/user/repo.git')).toBe(false)
    })

    it('should return false for git:// URLs', () => {
      expect(isSSHUrl('git://github.com/user/repo.git')).toBe(false)
    })

    it('should return false for file paths', () => {
      expect(isSSHUrl('/path/to/repo')).toBe(false)
      expect(isSSHUrl('./repo')).toBe(false)
      expect(isSSHUrl('../repo')).toBe(false)
    })

    it('should return false for Windows paths', () => {
      expect(isSSHUrl('C:\\path\\to\\repo')).toBe(false)
      expect(isSSHUrl('D:\\repos\\project')).toBe(false)
    })

    it('should return false for empty/invalid input', () => {
      expect(isSSHUrl('')).toBe(false)
      expect(isSSHUrl(null as any)).toBe(false)
      expect(isSSHUrl(undefined as any)).toBe(false)
    })
  })

  // ==========================================================================
  // 3. stringifySSHUrl
  // ==========================================================================
  describe('stringifySSHUrl', () => {
    const sampleUrl: SSHUrl = {
      protocol: 'ssh',
      host: 'github.com',
      port: 22,
      user: 'git',
      path: 'user/repo.git',
      original: 'git@github.com:user/repo.git',
    }

    it('should convert to standard ssh:// format', () => {
      const result = stringifySSHUrl(sampleUrl, 'standard')

      expect(result).toBe('ssh://git@github.com/user/repo.git')
    })

    it('should convert to SCP-style format', () => {
      const result = stringifySSHUrl(sampleUrl, 'scp')

      expect(result).toBe('git@github.com:user/repo.git')
    })

    it('should include port if non-standard', () => {
      const urlWithPort = { ...sampleUrl, port: 2222 }
      const result = stringifySSHUrl(urlWithPort, 'standard')

      expect(result).toBe('ssh://git@github.com:2222/user/repo.git')
    })

    it('should preserve git+ssh protocol', () => {
      const gitSshUrl = { ...sampleUrl, protocol: 'git+ssh' as const }
      const result = stringifySSHUrl(gitSshUrl, 'standard')

      expect(result).toBe('git+ssh://git@github.com/user/repo.git')
    })

    it('should default to standard format', () => {
      const result = stringifySSHUrl(sampleUrl)

      expect(result).toContain('ssh://')
    })
  })

  // ==========================================================================
  // 4. SSH Command Building
  // ==========================================================================
  describe('buildSSHCommand', () => {
    it('should build git-upload-pack command', () => {
      const cmd = buildSSHCommand('git-upload-pack', 'repo.git')

      expect(cmd).toBe("git-upload-pack '/repo.git'")
    })

    it('should build git-receive-pack command', () => {
      const cmd = buildSSHCommand('git-receive-pack', 'repo.git')

      expect(cmd).toBe("git-receive-pack '/repo.git'")
    })

    it('should handle paths with spaces', () => {
      const cmd = buildSSHCommand('git-upload-pack', 'my repo.git')

      expect(cmd).toBe("git-upload-pack '/my repo.git'")
    })

    it('should escape single quotes in path', () => {
      const cmd = buildSSHCommand('git-upload-pack', "repo's-name.git")

      expect(cmd).toContain("'\\''")
    })

    it('should handle nested paths', () => {
      const cmd = buildSSHCommand('git-upload-pack', 'group/subgroup/repo.git')

      expect(cmd).toBe("git-upload-pack '/group/subgroup/repo.git'")
    })
  })

  // ==========================================================================
  // 5. Ref Advertisement Parsing
  // ==========================================================================
  describe('parseRefAdvertisement', () => {
    it('should parse simple ref advertisement', () => {
      const data =
        encodePktLine(`${SHA1_COMMIT_1} refs/heads/main\x00multi_ack side-band-64k\n`) +
        encodePktLine(`${SHA1_COMMIT_2} refs/heads/feature\n`) +
        FLUSH_PKT

      const result = parseRefAdvertisement(data)

      expect(result.refs).toHaveLength(2)
      expect(result.refs[0]).toEqual({ sha: SHA1_COMMIT_1, name: 'refs/heads/main' })
      expect(result.refs[1]).toEqual({ sha: SHA1_COMMIT_2, name: 'refs/heads/feature' })
    })

    it('should parse capabilities from first ref', () => {
      const data =
        encodePktLine(`${SHA1_COMMIT_1} refs/heads/main\x00multi_ack thin-pack side-band-64k\n`) +
        FLUSH_PKT

      const result = parseRefAdvertisement(data)

      expect(result.capabilities).toContain('multi_ack')
      expect(result.capabilities).toContain('thin-pack')
      expect(result.capabilities).toContain('side-band-64k')
    })

    it('should extract agent from capabilities', () => {
      const data =
        encodePktLine(`${SHA1_COMMIT_1} refs/heads/main\x00agent=git/2.40.0\n`) +
        FLUSH_PKT

      const result = parseRefAdvertisement(data)

      expect(result.serverAgent).toBe('git/2.40.0')
    })

    it('should extract HEAD symref', () => {
      const data =
        encodePktLine(`${SHA1_COMMIT_1} refs/heads/main\x00symref=HEAD:refs/heads/main\n`) +
        FLUSH_PKT

      const result = parseRefAdvertisement(data)

      expect(result.headSymref).toBe('refs/heads/main')
    })

    it('should parse peeled refs for annotated tags', () => {
      const data =
        encodePktLine(`${SHA1_COMMIT_1} refs/heads/main\x00multi_ack\n`) +
        encodePktLine(`${SHA1_COMMIT_2} refs/tags/v1.0.0\n`) +
        encodePktLine(`${SHA1_COMMIT_3} refs/tags/v1.0.0^{}\n`) +
        FLUSH_PKT

      const result = parseRefAdvertisement(data)

      const tag = result.refs.find(r => r.name === 'refs/tags/v1.0.0')
      expect(tag).toBeDefined()
      expect(tag?.peeled).toBe(SHA1_COMMIT_3)
    })

    it('should handle empty repository (zero SHA)', () => {
      const data =
        encodePktLine(`${ZERO_SHA} capabilities^{}\x00multi_ack side-band-64k\n`) +
        FLUSH_PKT

      const result = parseRefAdvertisement(data)

      expect(result.refs).toHaveLength(0)
      expect(result.capabilities).toContain('multi_ack')
    })

    it('should handle Uint8Array input', () => {
      const encoder = new TextEncoder()
      const data = encoder.encode(
        encodePktLine(`${SHA1_COMMIT_1} refs/heads/main\x00multi_ack\n`) +
        FLUSH_PKT
      )

      const result = parseRefAdvertisement(data)

      expect(result.refs).toHaveLength(1)
      expect(result.capabilities).toContain('multi_ack')
    })
  })

  // ==========================================================================
  // 6. Want Request Building
  // ==========================================================================
  describe('buildWantRequest', () => {
    it('should build basic want request', () => {
      const request = buildWantRequest([SHA1_COMMIT_1], [], ['thin-pack'])

      expect(request).toContain('want')
      expect(request).toContain(SHA1_COMMIT_1)
      expect(request).toContain('thin-pack')
      expect(request).toContain('done')
    })

    it('should include capabilities only on first want', () => {
      const request = buildWantRequest(
        [SHA1_COMMIT_1, SHA1_COMMIT_2],
        [],
        ['thin-pack', 'side-band-64k']
      )

      // First want has capabilities
      const lines = request.split('\n')
      const wantLines = lines.filter(l => l.includes('want'))

      expect(wantLines[0]).toContain('thin-pack')
      expect(wantLines[0]).toContain('side-band-64k')
      // Second want should not have capabilities
      if (wantLines.length > 1) {
        expect(wantLines[1]).not.toContain('thin-pack')
      }
    })

    it('should include have lines', () => {
      const request = buildWantRequest(
        [SHA1_COMMIT_1],
        [SHA1_COMMIT_2, SHA1_COMMIT_3],
        []
      )

      expect(request).toContain(`have ${SHA1_COMMIT_2}`)
      expect(request).toContain(`have ${SHA1_COMMIT_3}`)
    })

    it('should include flush packet before haves', () => {
      const request = buildWantRequest([SHA1_COMMIT_1], [SHA1_COMMIT_2], [])

      const flushIndex = request.indexOf(FLUSH_PKT)
      const haveIndex = request.indexOf('have')

      expect(flushIndex).toBeLessThan(haveIndex)
    })

    it('should include deepen for shallow clone', () => {
      const request = buildWantRequest([SHA1_COMMIT_1], [], [], { depth: 1 })

      expect(request).toContain('deepen 1')
    })

    it('should include deepen-since for date-based shallow', () => {
      const timestamp = 1704067200
      const request = buildWantRequest([SHA1_COMMIT_1], [], [], { shallowSince: timestamp })

      expect(request).toContain(`deepen-since ${timestamp}`)
    })

    it('should include deepen-not for excluding refs', () => {
      const request = buildWantRequest([SHA1_COMMIT_1], [], [], {
        shallowExclude: ['refs/heads/exclude'],
      })

      expect(request).toContain('deepen-not refs/heads/exclude')
    })

    it('should include filter for partial clone', () => {
      const request = buildWantRequest([SHA1_COMMIT_1], [], [], { filter: 'blob:none' })

      expect(request).toContain('filter blob:none')
    })

    it('should omit done when done=false', () => {
      const request = buildWantRequest([SHA1_COMMIT_1], [], [], { done: false })

      expect(request).not.toContain('done')
    })
  })

  // ==========================================================================
  // 7. Push Request Building
  // ==========================================================================
  describe('buildPushRequest', () => {
    it('should build basic push request', () => {
      const commands = [
        { oldSha: ZERO_SHA, newSha: SHA1_COMMIT_1, refName: 'refs/heads/main' },
      ]

      const request = buildPushRequest(commands, ['report-status'])

      expect(request).toContain(ZERO_SHA)
      expect(request).toContain(SHA1_COMMIT_1)
      expect(request).toContain('refs/heads/main')
      expect(request).toContain('report-status')
    })

    it('should include capabilities only on first command', () => {
      const commands = [
        { oldSha: ZERO_SHA, newSha: SHA1_COMMIT_1, refName: 'refs/heads/branch1' },
        { oldSha: ZERO_SHA, newSha: SHA1_COMMIT_2, refName: 'refs/heads/branch2' },
      ]

      const request = buildPushRequest(commands, ['report-status', 'atomic'])

      // First command has capabilities (after NUL byte)
      expect(request).toContain('\x00')

      // Count occurrences of capabilities string
      const matches = request.match(/report-status/g)
      expect(matches?.length).toBe(1)
    })

    it('should end with flush packet', () => {
      const commands = [
        { oldSha: ZERO_SHA, newSha: SHA1_COMMIT_1, refName: 'refs/heads/main' },
      ]

      const request = buildPushRequest(commands, [])

      expect(request).toContain(FLUSH_PKT)
    })

    it('should handle ref deletion', () => {
      const commands = [
        { oldSha: SHA1_COMMIT_1, newSha: ZERO_SHA, refName: 'refs/heads/to-delete' },
      ]

      const request = buildPushRequest(commands, ['delete-refs'])

      expect(request).toContain(SHA1_COMMIT_1)
      expect(request).toContain(ZERO_SHA)
      expect(request).toContain('refs/heads/to-delete')
    })

    it('should handle multiple ref updates', () => {
      const commands = [
        { oldSha: ZERO_SHA, newSha: SHA1_COMMIT_1, refName: 'refs/heads/main' },
        { oldSha: SHA1_COMMIT_2, newSha: SHA1_COMMIT_3, refName: 'refs/heads/feature' },
        { oldSha: SHA1_COMMIT_1, newSha: ZERO_SHA, refName: 'refs/heads/old' },
      ]

      const request = buildPushRequest(commands, ['report-status'])

      expect(request).toContain('refs/heads/main')
      expect(request).toContain('refs/heads/feature')
      expect(request).toContain('refs/heads/old')
    })
  })

  // ==========================================================================
  // 8. SSHTransport Class
  // ==========================================================================
  describe('SSHTransport', () => {
    describe('constructor', () => {
      it('should accept SSHUrl object', () => {
        const url = parseSSHUrl('git@github.com:user/repo.git')
        const transport = new SSHTransport(url)

        expect(transport.url).toEqual(url)
      })

      it('should accept URL string', () => {
        const transport = new SSHTransport('git@github.com:user/repo.git')

        expect(transport.url.host).toBe('github.com')
        expect(transport.url.user).toBe('git')
      })

      it('should start in disconnected state', () => {
        const transport = new SSHTransport('git@github.com:user/repo.git')

        expect(transport.state).toBe('disconnected')
      })

      it('should accept options', () => {
        const transport = new SSHTransport('git@github.com:user/repo.git', {
          connectTimeout: 60000,
          strictHostKeyChecking: false,
        })

        expect(transport.state).toBe('disconnected')
      })
    })

    describe('connect', () => {
      it('should throw if already connected', async () => {
        const transport = new SSHTransport('git@github.com:user/repo.git')

        // First connect
        await transport.connect('git-upload-pack')

        // Second connect should throw
        await expect(transport.connect('git-upload-pack')).rejects.toThrow(
          SSHTransportError
        )
      })
    })

    describe('fetch', () => {
      it('should throw if not connected', async () => {
        const transport = new SSHTransport('git@github.com:user/repo.git')

        await expect(transport.fetch([SHA1_COMMIT_1], [])).rejects.toThrow(
          SSHTransportError
        )
        await expect(transport.fetch([SHA1_COMMIT_1], [])).rejects.toThrow(
          'not connected'
        )
      })

      it('should throw if wrong service', async () => {
        const transport = new SSHTransport('git@github.com:user/repo.git')
        await transport.connect('git-receive-pack')

        await expect(transport.fetch([SHA1_COMMIT_1], [])).rejects.toThrow(
          'git-upload-pack'
        )
      })
    })

    describe('push', () => {
      it('should throw if not connected', async () => {
        const transport = new SSHTransport('git@github.com:user/repo.git')
        const commands = [
          { oldSha: ZERO_SHA, newSha: SHA1_COMMIT_1, refName: 'refs/heads/main' },
        ]

        await expect(transport.push(commands, new Uint8Array())).rejects.toThrow(
          'not connected'
        )
      })

      it('should throw if wrong service', async () => {
        const transport = new SSHTransport('git@github.com:user/repo.git')
        await transport.connect('git-upload-pack')

        const commands = [
          { oldSha: ZERO_SHA, newSha: SHA1_COMMIT_1, refName: 'refs/heads/main' },
        ]

        await expect(transport.push(commands, new Uint8Array())).rejects.toThrow(
          'git-receive-pack'
        )
      })
    })

    describe('close', () => {
      it('should transition to closed state', async () => {
        const transport = new SSHTransport('git@github.com:user/repo.git')
        await transport.connect('git-upload-pack')
        await transport.close()

        expect(transport.state).toBe('closed')
      })

      it('should be idempotent', async () => {
        const transport = new SSHTransport('git@github.com:user/repo.git')
        await transport.connect('git-upload-pack')

        await transport.close()
        await transport.close() // Should not throw

        expect(transport.state).toBe('closed')
      })
    })
  })

  // ==========================================================================
  // 9. SSHTransportError
  // ==========================================================================
  describe('SSHTransportError', () => {
    it('should have correct error code', () => {
      const error = new SSHTransportError(
        SSHTransportErrorCode.AUTH_FAILED,
        'Authentication failed'
      )

      expect(error.code).toBe(SSHTransportErrorCode.AUTH_FAILED)
      expect(error.name).toBe('SSHTransportError')
    })

    it('should include cause if provided', () => {
      const cause = new Error('Original error')
      const error = new SSHTransportError(
        SSHTransportErrorCode.CONNECTION_FAILED,
        'Connection failed',
        cause
      )

      expect(error.cause).toBe(cause)
    })

    it('should have all error codes', () => {
      expect(SSHTransportErrorCode.INVALID_URL).toBeDefined()
      expect(SSHTransportErrorCode.CONNECTION_FAILED).toBeDefined()
      expect(SSHTransportErrorCode.AUTH_FAILED).toBeDefined()
      expect(SSHTransportErrorCode.HOST_KEY_VERIFICATION_FAILED).toBeDefined()
      expect(SSHTransportErrorCode.TIMEOUT).toBeDefined()
      expect(SSHTransportErrorCode.COMMAND_FAILED).toBeDefined()
      expect(SSHTransportErrorCode.PROTOCOL_ERROR).toBeDefined()
      expect(SSHTransportErrorCode.NOT_CONNECTED).toBeDefined()
      expect(SSHTransportErrorCode.ALREADY_CONNECTED).toBeDefined()
    })
  })

  // ==========================================================================
  // 10. Default Capabilities
  // ==========================================================================
  describe('Default Capabilities', () => {
    describe('DEFAULT_SSH_FETCH_CAPABILITIES', () => {
      it('should include essential fetch capabilities', () => {
        expect(DEFAULT_SSH_FETCH_CAPABILITIES).toContain('multi_ack_detailed')
        expect(DEFAULT_SSH_FETCH_CAPABILITIES).toContain('side-band-64k')
        expect(DEFAULT_SSH_FETCH_CAPABILITIES).toContain('thin-pack')
        expect(DEFAULT_SSH_FETCH_CAPABILITIES).toContain('ofs-delta')
      })

      it('should include shallow clone capabilities', () => {
        expect(DEFAULT_SSH_FETCH_CAPABILITIES).toContain('shallow')
        expect(DEFAULT_SSH_FETCH_CAPABILITIES).toContain('deepen-since')
        expect(DEFAULT_SSH_FETCH_CAPABILITIES).toContain('deepen-not')
        expect(DEFAULT_SSH_FETCH_CAPABILITIES).toContain('deepen-relative')
      })

      it('should include include-tag', () => {
        expect(DEFAULT_SSH_FETCH_CAPABILITIES).toContain('include-tag')
      })
    })

    describe('DEFAULT_SSH_PUSH_CAPABILITIES', () => {
      it('should include essential push capabilities', () => {
        expect(DEFAULT_SSH_PUSH_CAPABILITIES).toContain('report-status')
        expect(DEFAULT_SSH_PUSH_CAPABILITIES).toContain('side-band-64k')
      })

      it('should include delete-refs capability', () => {
        expect(DEFAULT_SSH_PUSH_CAPABILITIES).toContain('delete-refs')
      })

      it('should include atomic push capability', () => {
        expect(DEFAULT_SSH_PUSH_CAPABILITIES).toContain('atomic')
      })
    })
  })

  // ==========================================================================
  // 11. Utility Functions
  // ==========================================================================
  describe('Utility Functions', () => {
    describe('getSSHAgentSocket', () => {
      it('should return SSH_AUTH_SOCK if set', () => {
        const originalValue = process.env.SSH_AUTH_SOCK
        process.env.SSH_AUTH_SOCK = '/tmp/ssh-agent.sock'

        const result = getSSHAgentSocket()

        expect(result).toBe('/tmp/ssh-agent.sock')

        // Restore
        if (originalValue !== undefined) {
          process.env.SSH_AUTH_SOCK = originalValue
        } else {
          delete process.env.SSH_AUTH_SOCK
        }
      })

      it('should return undefined if SSH_AUTH_SOCK not set', () => {
        const originalValue = process.env.SSH_AUTH_SOCK
        delete process.env.SSH_AUTH_SOCK

        const result = getSSHAgentSocket()

        expect(result).toBeUndefined()

        // Restore
        if (originalValue !== undefined) {
          process.env.SSH_AUTH_SOCK = originalValue
        }
      })
    })

    describe('isSSHAgentAvailable', () => {
      it('should return true if SSH_AUTH_SOCK is set', () => {
        const originalValue = process.env.SSH_AUTH_SOCK
        process.env.SSH_AUTH_SOCK = '/tmp/ssh-agent.sock'

        const result = isSSHAgentAvailable()

        expect(result).toBe(true)

        // Restore
        if (originalValue !== undefined) {
          process.env.SSH_AUTH_SOCK = originalValue
        } else {
          delete process.env.SSH_AUTH_SOCK
        }
      })

      it('should return false if SSH_AUTH_SOCK not set', () => {
        const originalValue = process.env.SSH_AUTH_SOCK
        delete process.env.SSH_AUTH_SOCK

        const result = isSSHAgentAvailable()

        expect(result).toBe(false)

        // Restore
        if (originalValue !== undefined) {
          process.env.SSH_AUTH_SOCK = originalValue
        }
      })
    })
  })

  // ==========================================================================
  // 12. Integration-like Tests
  // ==========================================================================
  describe('Integration Tests', () => {
    describe('URL parsing round-trip', () => {
      it('should handle ssh:// URL round-trip', () => {
        const original = 'ssh://git@github.com:2222/user/repo.git'
        const parsed = parseSSHUrl(original)
        const stringified = stringifySSHUrl(parsed, 'standard')

        // Parse again and verify
        const reparsed = parseSSHUrl(stringified)
        expect(reparsed.host).toBe(parsed.host)
        expect(reparsed.port).toBe(parsed.port)
        expect(reparsed.user).toBe(parsed.user)
        expect(reparsed.path).toBe(parsed.path)
      })

      it('should handle SCP-style URL round-trip', () => {
        const original = 'git@gitlab.com:group/project.git'
        const parsed = parseSSHUrl(original)
        const stringified = stringifySSHUrl(parsed, 'scp')

        expect(stringified).toBe(original)
      })
    })

    describe('Full fetch workflow', () => {
      it('should build correct fetch request sequence', () => {
        // 1. Parse URL
        const url = parseSSHUrl('git@github.com:user/repo.git')
        expect(url.host).toBe('github.com')

        // 2. Build SSH command
        const cmd = buildSSHCommand('git-upload-pack', url.path)
        expect(cmd).toContain('git-upload-pack')

        // 3. Parse ref advertisement (mock)
        const refData =
          encodePktLine(`${SHA1_COMMIT_1} refs/heads/main\x00multi_ack side-band-64k\n`) +
          FLUSH_PKT
        const refs = parseRefAdvertisement(refData)
        expect(refs.refs).toHaveLength(1)

        // 4. Build want request
        const wantRequest = buildWantRequest(
          [refs.refs[0].sha],
          [],
          refs.capabilities
        )
        expect(wantRequest).toContain('want')
        expect(wantRequest).toContain(SHA1_COMMIT_1)
      })
    })

    describe('Full push workflow', () => {
      it('should build correct push request sequence', () => {
        // 1. Parse URL
        const url = parseSSHUrl('git@github.com:user/repo.git')

        // 2. Build SSH command
        const cmd = buildSSHCommand('git-receive-pack', url.path)
        expect(cmd).toContain('git-receive-pack')

        // 3. Build push request
        const commands = [
          { oldSha: ZERO_SHA, newSha: SHA1_COMMIT_1, refName: 'refs/heads/main' },
        ]
        const pushRequest = buildPushRequest(commands, ['report-status', 'atomic'])

        expect(pushRequest).toContain(ZERO_SHA)
        expect(pushRequest).toContain(SHA1_COMMIT_1)
        expect(pushRequest).toContain('report-status')
      })
    })
  })
})
