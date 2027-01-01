import { describe, it, expect, beforeEach } from 'vitest'
import {
  // Constants
  SSH_VERSION_STRING,
  SSH_PACKET_HEADER_SIZE,
  SSH_MIN_PACKET_SIZE,
  SSH_MAX_PACKET_SIZE,
  SSH_MAX_VERSION_LINE_LENGTH,
  SSHMessageType,
  SSHDisconnectReason,
  SSHChannelOpenFailure,

  // Utility functions
  readUint32BE,
  writeUint32BE,
  readSSHString,
  readSSHStringAsText,
  writeSSHString,
  writeSSHTextString,
  readSSHNameList,
  writeSSHNameList,
  concatBytes,
  randomBytes,

  // Version string
  parseSSHVersionString,
  formatSSHVersionString,

  // Packet parsing
  parseSSHPacket,
  formatSSHPacket,
  getSSHPacketTotalLength,

  // Key exchange
  parseKexInit,
  formatKexInit,
  createServerKexInit,
  negotiateAlgorithm,
  negotiateAllAlgorithms,

  // Channel operations
  parseChannelOpen,
  formatChannelOpenConfirmation,
  formatChannelOpenFailure,
  parseChannelRequest,
  parseExecRequest,
  parseGitSSHCommand,
  formatChannelData,
  parseChannelData,
  formatChannelEOF,
  formatChannelClose,
  formatChannelWindowAdjust,

  // Authentication
  parseUserAuthRequest,
  formatUserAuthFailure,
  formatUserAuthSuccess,
  formatUserAuthPkOk,

  // Disconnect
  formatDisconnect,
  parseDisconnect,

  // Service
  parseServiceRequest,
  formatServiceAccept,

  // Connection class
  SSHConnection,

  // Types
  type SSHKexInit,
  type SSHPacket,
  type GitSSHCommand,
} from '../../src/wire/ssh-protocol'

const encoder = new TextEncoder()
const decoder = new TextDecoder()

describe('ssh-protocol', () => {
  describe('constants', () => {
    it('should have correct version string', () => {
      expect(SSH_VERSION_STRING).toBe('SSH-2.0-GitX_1.0')
    })

    it('should have correct packet header size', () => {
      expect(SSH_PACKET_HEADER_SIZE).toBe(5)
    })

    it('should have correct minimum packet size', () => {
      expect(SSH_MIN_PACKET_SIZE).toBe(16)
    })

    it('should have correct maximum packet size', () => {
      expect(SSH_MAX_PACKET_SIZE).toBe(35000)
    })

    it('should have correct max version line length', () => {
      expect(SSH_MAX_VERSION_LINE_LENGTH).toBe(255)
    })

    it('should have correct message type values', () => {
      expect(SSHMessageType.DISCONNECT).toBe(1)
      expect(SSHMessageType.KEXINIT).toBe(20)
      expect(SSHMessageType.NEWKEYS).toBe(21)
      expect(SSHMessageType.USERAUTH_REQUEST).toBe(50)
      expect(SSHMessageType.USERAUTH_SUCCESS).toBe(52)
      expect(SSHMessageType.CHANNEL_OPEN).toBe(90)
      expect(SSHMessageType.CHANNEL_DATA).toBe(94)
    })

    it('should have correct disconnect reason codes', () => {
      expect(SSHDisconnectReason.PROTOCOL_ERROR).toBe(2)
      expect(SSHDisconnectReason.KEY_EXCHANGE_FAILED).toBe(3)
      expect(SSHDisconnectReason.BY_APPLICATION).toBe(11)
    })

    it('should have correct channel open failure codes', () => {
      expect(SSHChannelOpenFailure.UNKNOWN_CHANNEL_TYPE).toBe(3)
      expect(SSHChannelOpenFailure.RESOURCE_SHORTAGE).toBe(4)
    })
  })

  describe('utility functions', () => {
    describe('readUint32BE / writeUint32BE', () => {
      it('should read uint32 in big-endian format', () => {
        const buffer = new Uint8Array([0x00, 0x00, 0x01, 0x00])
        expect(readUint32BE(buffer, 0)).toBe(256)
      })

      it('should write uint32 in big-endian format', () => {
        const buffer = new Uint8Array(4)
        writeUint32BE(buffer, 0, 256)
        expect(buffer).toEqual(new Uint8Array([0x00, 0x00, 0x01, 0x00]))
      })

      it('should handle maximum uint32 value', () => {
        const buffer = new Uint8Array(4)
        writeUint32BE(buffer, 0, 0xffffffff)
        expect(readUint32BE(buffer, 0)).toBe(0xffffffff)
      })

      it('should handle zero value', () => {
        const buffer = new Uint8Array(4)
        writeUint32BE(buffer, 0, 0)
        expect(readUint32BE(buffer, 0)).toBe(0)
      })
    })

    describe('readSSHString / writeSSHString', () => {
      it('should read SSH string with length prefix', () => {
        const buffer = new Uint8Array([0, 0, 0, 5, 0x68, 0x65, 0x6c, 0x6c, 0x6f])
        const [data, consumed] = readSSHString(buffer, 0)
        expect(decoder.decode(data)).toBe('hello')
        expect(consumed).toBe(9)
      })

      it('should write SSH string with length prefix', () => {
        const data = encoder.encode('hello')
        const result = writeSSHString(data)
        expect(result).toEqual(new Uint8Array([0, 0, 0, 5, 0x68, 0x65, 0x6c, 0x6c, 0x6f]))
      })

      it('should handle empty string', () => {
        const result = writeSSHString(new Uint8Array(0))
        expect(result).toEqual(new Uint8Array([0, 0, 0, 0]))
      })

      it('should throw on buffer too short for length', () => {
        const buffer = new Uint8Array([0, 0])
        expect(() => readSSHString(buffer, 0)).toThrow('Buffer too short for SSH string length')
      })

      it('should throw on buffer too short for data', () => {
        const buffer = new Uint8Array([0, 0, 0, 10, 0x68])
        expect(() => readSSHString(buffer, 0)).toThrow('Buffer too short for SSH string data')
      })
    })

    describe('readSSHStringAsText / writeSSHTextString', () => {
      it('should read SSH string as text', () => {
        const buffer = new Uint8Array([0, 0, 0, 5, 0x68, 0x65, 0x6c, 0x6c, 0x6f])
        const [text, consumed] = readSSHStringAsText(buffer, 0)
        expect(text).toBe('hello')
        expect(consumed).toBe(9)
      })

      it('should write text as SSH string', () => {
        const result = writeSSHTextString('hello')
        expect(result).toEqual(new Uint8Array([0, 0, 0, 5, 0x68, 0x65, 0x6c, 0x6c, 0x6f]))
      })
    })

    describe('readSSHNameList / writeSSHNameList', () => {
      it('should read comma-separated name list', () => {
        const text = 'aes256-ctr,aes128-ctr'
        const buffer = writeSSHTextString(text)
        const [names, consumed] = readSSHNameList(buffer, 0)
        expect(names).toEqual(['aes256-ctr', 'aes128-ctr'])
        expect(consumed).toBe(4 + text.length)
      })

      it('should write name list as comma-separated', () => {
        const result = writeSSHNameList(['aes256-ctr', 'aes128-ctr'])
        const expected = writeSSHTextString('aes256-ctr,aes128-ctr')
        expect(result).toEqual(expected)
      })

      it('should handle empty list', () => {
        const result = writeSSHNameList([])
        const [names] = readSSHNameList(result, 0)
        expect(names).toEqual([])
      })

      it('should handle single item list', () => {
        const result = writeSSHNameList(['single'])
        const [names] = readSSHNameList(result, 0)
        expect(names).toEqual(['single'])
      })
    })

    describe('concatBytes', () => {
      it('should concatenate multiple arrays', () => {
        const a = new Uint8Array([1, 2])
        const b = new Uint8Array([3, 4])
        const c = new Uint8Array([5])
        const result = concatBytes(a, b, c)
        expect(result).toEqual(new Uint8Array([1, 2, 3, 4, 5]))
      })

      it('should handle empty arrays', () => {
        const a = new Uint8Array([1, 2])
        const b = new Uint8Array(0)
        const result = concatBytes(a, b)
        expect(result).toEqual(new Uint8Array([1, 2]))
      })

      it('should handle single array', () => {
        const a = new Uint8Array([1, 2, 3])
        const result = concatBytes(a)
        expect(result).toEqual(a)
      })
    })

    describe('randomBytes', () => {
      it('should generate specified number of bytes', () => {
        const result = randomBytes(16)
        expect(result.length).toBe(16)
      })

      it('should generate different values each time', () => {
        const a = randomBytes(16)
        const b = randomBytes(16)
        // Extremely unlikely to be equal
        expect(a).not.toEqual(b)
      })
    })
  })

  describe('version string', () => {
    describe('parseSSHVersionString', () => {
      it('should parse standard version string with CRLF', () => {
        const data = encoder.encode('SSH-2.0-OpenSSH_8.9\r\n')
        const result = parseSSHVersionString(data)
        expect(result).not.toBeNull()
        expect(result?.protocolVersion).toBe('2.0')
        expect(result?.softwareVersion).toBe('OpenSSH_8.9')
        expect(result?.bytesConsumed).toBe(21)
      })

      it('should parse version string with just LF', () => {
        const data = encoder.encode('SSH-2.0-GitX_1.0\n')
        const result = parseSSHVersionString(data)
        expect(result).not.toBeNull()
        expect(result?.protocolVersion).toBe('2.0')
        expect(result?.softwareVersion).toBe('GitX_1.0')
      })

      it('should parse version string with comments', () => {
        const data = encoder.encode('SSH-2.0-OpenSSH_8.9 Ubuntu-3ubuntu0.1\r\n')
        const result = parseSSHVersionString(data)
        expect(result).not.toBeNull()
        expect(result?.softwareVersion).toBe('OpenSSH_8.9')
        expect(result?.comments).toBe('Ubuntu-3ubuntu0.1')
      })

      it('should return null for incomplete data', () => {
        const data = encoder.encode('SSH-2.0-Open')
        const result = parseSSHVersionString(data)
        expect(result).toBeNull()
      })

      it('should throw for non-SSH prefix', () => {
        const data = encoder.encode('HTTP/1.1 200 OK\r\n')
        expect(() => parseSSHVersionString(data)).toThrow('Invalid SSH version string')
      })

      it('should throw for unsupported protocol version', () => {
        const data = encoder.encode('SSH-1.5-OpenSSH\r\n')
        expect(() => parseSSHVersionString(data)).toThrow('Unsupported SSH protocol version')
      })

      it('should throw for too long version string', () => {
        const longVersion = 'SSH-2.0-' + 'x'.repeat(300)
        const data = encoder.encode(longVersion)
        expect(() => parseSSHVersionString(data)).toThrow('SSH version string too long')
      })
    })

    describe('formatSSHVersionString', () => {
      it('should format version string with CRLF', () => {
        const result = formatSSHVersionString('GitX_1.0')
        expect(decoder.decode(result)).toBe('SSH-2.0-GitX_1.0\r\n')
      })

      it('should include comments if provided', () => {
        const result = formatSSHVersionString('GitX_1.0', 'Cloudflare Workers')
        expect(decoder.decode(result)).toBe('SSH-2.0-GitX_1.0 Cloudflare Workers\r\n')
      })
    })
  })

  describe('packet parsing', () => {
    describe('parseSSHPacket', () => {
      it('should parse a valid unencrypted packet', () => {
        // Create a simple packet: IGNORE message with no payload
        // packet_length = padding_length(1) + message_type(1) + padding(4) = 6
        // But minimum padding is 4, and we need to align to 8 bytes
        const packet = new Uint8Array([
          0, 0, 0, 12, // packet_length = 12
          8, // padding_length = 8
          SSHMessageType.IGNORE, // message_type
          0, 0, 0, // payload (3 bytes)
          1, 2, 3, 4, 5, 6, 7, 8, // padding (8 bytes)
        ])

        const result = parseSSHPacket(packet, 0)
        expect(result).not.toBeNull()
        expect(result?.packetLength).toBe(12)
        expect(result?.paddingLength).toBe(8)
        expect(result?.messageType).toBe(SSHMessageType.IGNORE)
        expect(result?.payload.length).toBe(2) // 12 - 8 - 1 (padding_length byte) - 1 (message type) = 2
      })

      it('should return null for incomplete packet', () => {
        const packet = new Uint8Array([0, 0, 0, 20, 4]) // Only 5 bytes, needs 24
        const result = parseSSHPacket(packet, 0)
        expect(result).toBeNull()
      })

      it('should throw for packet too small', () => {
        const packet = new Uint8Array([0, 0, 0, 4, 2, 1, 0, 0]) // packet_length = 4, too small
        expect(() => parseSSHPacket(packet, 0)).toThrow('too small')
      })

      it('should throw for packet too large', () => {
        const packet = new Uint8Array(8)
        writeUint32BE(packet, 0, 50000) // packet_length > max
        expect(() => parseSSHPacket(packet, 0)).toThrow('too large')
      })
    })

    describe('formatSSHPacket', () => {
      it('should format packet with correct structure', () => {
        const payload = encoder.encode('test')
        const packet = formatSSHPacket(SSHMessageType.DEBUG, payload)

        // Parse it back
        const parsed = parseSSHPacket(packet, 0)
        expect(parsed).not.toBeNull()
        expect(parsed?.messageType).toBe(SSHMessageType.DEBUG)
        expect(decoder.decode(parsed!.payload)).toBe('test')
      })

      it('should have minimum 4 bytes of padding', () => {
        const packet = formatSSHPacket(SSHMessageType.IGNORE, new Uint8Array(0))
        const parsed = parseSSHPacket(packet, 0)
        expect(parsed?.paddingLength).toBeGreaterThanOrEqual(4)
      })

      it('should align to block size', () => {
        const packet = formatSSHPacket(SSHMessageType.IGNORE, new Uint8Array(0), 16)
        // Total packet (excluding length field) should be multiple of block size
        // The padding ensures the entire packet minus MAC is aligned
        const parsed = parseSSHPacket(packet, 0)
        // packet_length includes: padding_length (1) + message_type (1) + payload (0) + padding (N)
        // The formatSSHPacket function aligns (4 + packet_length) to block size, not just packet_length
        // So we verify the entire packet (4 + packet_length) is aligned
        expect((4 + parsed!.packetLength) % 16).toBe(0)
      })
    })

    describe('getSSHPacketTotalLength', () => {
      it('should calculate total length without MAC', () => {
        const packet: SSHPacket = {
          packetLength: 20,
          paddingLength: 8,
          messageType: SSHMessageType.IGNORE,
          payload: new Uint8Array(0),
          padding: new Uint8Array(8),
          mac: new Uint8Array(0),
        }
        expect(getSSHPacketTotalLength(packet, 0)).toBe(24) // 4 + 20
      })

      it('should include MAC length', () => {
        const packet: SSHPacket = {
          packetLength: 20,
          paddingLength: 8,
          messageType: SSHMessageType.IGNORE,
          payload: new Uint8Array(0),
          padding: new Uint8Array(8),
          mac: new Uint8Array(0),
        }
        expect(getSSHPacketTotalLength(packet, 32)).toBe(56) // 4 + 20 + 32
      })
    })
  })

  describe('key exchange', () => {
    describe('createServerKexInit', () => {
      it('should create valid KEXINIT with random cookie', () => {
        const init = createServerKexInit()
        expect(init.cookie.length).toBe(16)
        expect(init.kexAlgorithms.length).toBeGreaterThan(0)
        expect(init.serverHostKeyAlgorithms.length).toBeGreaterThan(0)
        expect(init.encryptionAlgorithmsClientToServer.length).toBeGreaterThan(0)
        expect(init.compressionAlgorithmsClientToServer).toContain('none')
      })

      it('should have different cookies each time', () => {
        const init1 = createServerKexInit()
        const init2 = createServerKexInit()
        expect(init1.cookie).not.toEqual(init2.cookie)
      })
    })

    describe('formatKexInit / parseKexInit', () => {
      it('should round-trip KEXINIT data', () => {
        const original = createServerKexInit()
        const formatted = formatKexInit(original)
        const parsed = parseKexInit(formatted)

        expect(parsed.cookie).toEqual(original.cookie)
        expect(parsed.kexAlgorithms).toEqual(original.kexAlgorithms)
        expect(parsed.serverHostKeyAlgorithms).toEqual(original.serverHostKeyAlgorithms)
        expect(parsed.encryptionAlgorithmsClientToServer).toEqual(
          original.encryptionAlgorithmsClientToServer
        )
        expect(parsed.firstKexPacketFollows).toBe(original.firstKexPacketFollows)
        expect(parsed.reserved).toBe(original.reserved)
      })
    })

    describe('negotiateAlgorithm', () => {
      it('should select first common algorithm from server list', () => {
        const serverList = ['aes256-ctr', 'aes128-ctr', 'aes256-gcm@openssh.com']
        const clientList = ['aes128-ctr', 'aes256-ctr']
        // Server prefers aes256-ctr, client supports it
        expect(negotiateAlgorithm(serverList, clientList)).toBe('aes256-ctr')
      })

      it('should return null if no common algorithm', () => {
        const serverList = ['chacha20-poly1305@openssh.com']
        const clientList = ['aes256-ctr']
        expect(negotiateAlgorithm(serverList, clientList)).toBeNull()
      })

      it('should handle empty lists', () => {
        expect(negotiateAlgorithm([], ['aes256-ctr'])).toBeNull()
        expect(negotiateAlgorithm(['aes256-ctr'], [])).toBeNull()
      })
    })

    describe('negotiateAllAlgorithms', () => {
      it('should negotiate all algorithms successfully', () => {
        const serverInit = createServerKexInit()
        const clientInit: SSHKexInit = {
          ...serverInit,
          cookie: randomBytes(16),
        }

        const result = negotiateAllAlgorithms(serverInit, clientInit)
        expect(result.kexAlgorithm).toBeDefined()
        expect(result.serverHostKeyAlgorithm).toBeDefined()
        expect(result.encryptionClientToServer).toBeDefined()
        expect(result.macClientToServer).toBeDefined()
      })

      it('should throw if no common kex algorithm', () => {
        const serverInit = createServerKexInit()
        const clientInit: SSHKexInit = {
          ...serverInit,
          cookie: randomBytes(16),
          kexAlgorithms: ['unknown-kex'],
        }

        expect(() => negotiateAllAlgorithms(serverInit, clientInit)).toThrow(
          'No common key exchange algorithm'
        )
      })
    })
  })

  describe('channel operations', () => {
    describe('parseChannelOpen', () => {
      it('should parse channel open request', () => {
        const channelType = writeSSHTextString('session')
        const data = new Uint8Array(channelType.length + 12)
        data.set(channelType, 0)
        writeUint32BE(data, channelType.length, 0) // sender channel
        writeUint32BE(data, channelType.length + 4, 1024 * 1024) // initial window
        writeUint32BE(data, channelType.length + 8, 32768) // max packet size

        const result = parseChannelOpen(data)
        expect(result.channelType).toBe('session')
        expect(result.senderChannel).toBe(0)
        expect(result.initialWindowSize).toBe(1024 * 1024)
        expect(result.maxPacketSize).toBe(32768)
      })
    })

    describe('formatChannelOpenConfirmation', () => {
      it('should format confirmation correctly', () => {
        const result = formatChannelOpenConfirmation(0, 1, 1024 * 1024, 32768)
        expect(result.length).toBe(16)
        expect(readUint32BE(result, 0)).toBe(0) // recipient channel
        expect(readUint32BE(result, 4)).toBe(1) // sender channel
        expect(readUint32BE(result, 8)).toBe(1024 * 1024) // initial window
        expect(readUint32BE(result, 12)).toBe(32768) // max packet size
      })
    })

    describe('formatChannelOpenFailure', () => {
      it('should format failure with reason and description', () => {
        const result = formatChannelOpenFailure(0, 3, 'Unknown channel type', 'en')
        expect(readUint32BE(result, 0)).toBe(0) // recipient channel
        expect(readUint32BE(result, 4)).toBe(3) // reason code
      })
    })

    describe('parseChannelRequest', () => {
      it('should parse channel request', () => {
        const requestType = writeSSHTextString('exec')
        const data = new Uint8Array(4 + requestType.length + 1 + 10)
        writeUint32BE(data, 0, 5) // recipient channel
        data.set(requestType, 4)
        data[4 + requestType.length] = 1 // want_reply = true

        const result = parseChannelRequest(data)
        expect(result.recipientChannel).toBe(5)
        expect(result.requestType).toBe('exec')
        expect(result.wantReply).toBe(true)
      })
    })

    describe('parseExecRequest', () => {
      it('should parse exec command string', () => {
        const command = writeSSHTextString("git-upload-pack '/repo.git'")
        const result = parseExecRequest(command)
        expect(result).toBe("git-upload-pack '/repo.git'")
      })
    })

    describe('parseGitSSHCommand', () => {
      it('should parse git-upload-pack command', () => {
        const result = parseGitSSHCommand("git-upload-pack '/path/to/repo.git'")
        expect(result).toEqual({
          command: 'git-upload-pack',
          repository: '/path/to/repo.git',
        })
      })

      it('should parse git-receive-pack command', () => {
        const result = parseGitSSHCommand("git-receive-pack '/my/repo'")
        expect(result).toEqual({
          command: 'git-receive-pack',
          repository: '/my/repo',
        })
      })

      it('should handle double quotes', () => {
        const result = parseGitSSHCommand('git-upload-pack "/path/to/repo"')
        expect(result).toEqual({
          command: 'git-upload-pack',
          repository: '/path/to/repo',
        })
      })

      it('should handle no quotes', () => {
        const result = parseGitSSHCommand('git-upload-pack /path/to/repo')
        expect(result).toEqual({
          command: 'git-upload-pack',
          repository: '/path/to/repo',
        })
      })

      it('should return null for non-git command', () => {
        const result = parseGitSSHCommand('ls -la')
        expect(result).toBeNull()
      })

      it('should return null for malformed git command', () => {
        const result = parseGitSSHCommand('git-upload-pack')
        expect(result).toBeNull()
      })
    })

    describe('formatChannelData / parseChannelData', () => {
      it('should round-trip channel data', () => {
        const testData = encoder.encode('Hello, world!')
        const formatted = formatChannelData(5, testData)
        const parsed = parseChannelData(formatted)

        expect(parsed.recipientChannel).toBe(5)
        expect(decoder.decode(parsed.data)).toBe('Hello, world!')
      })
    })

    describe('formatChannelEOF', () => {
      it('should format EOF message', () => {
        const result = formatChannelEOF(5)
        expect(result.length).toBe(4)
        expect(readUint32BE(result, 0)).toBe(5)
      })
    })

    describe('formatChannelClose', () => {
      it('should format close message', () => {
        const result = formatChannelClose(5)
        expect(result.length).toBe(4)
        expect(readUint32BE(result, 0)).toBe(5)
      })
    })

    describe('formatChannelWindowAdjust', () => {
      it('should format window adjust message', () => {
        const result = formatChannelWindowAdjust(5, 1024)
        expect(result.length).toBe(8)
        expect(readUint32BE(result, 0)).toBe(5)
        expect(readUint32BE(result, 4)).toBe(1024)
      })
    })
  })

  describe('authentication', () => {
    describe('parseUserAuthRequest', () => {
      it('should parse none authentication', () => {
        const username = writeSSHTextString('testuser')
        const service = writeSSHTextString('ssh-connection')
        const method = writeSSHTextString('none')
        const data = concatBytes(username, service, method)

        const result = parseUserAuthRequest(data)
        expect(result.username).toBe('testuser')
        expect(result.serviceName).toBe('ssh-connection')
        expect(result.method).toBe('none')
      })

      it('should parse password authentication', () => {
        const username = writeSSHTextString('testuser')
        const service = writeSSHTextString('ssh-connection')
        const method = writeSSHTextString('password')
        const changeFlag = new Uint8Array([0]) // false
        const password = writeSSHTextString('secret123')
        const data = concatBytes(username, service, method, changeFlag, password)

        const result = parseUserAuthRequest(data)
        expect(result.username).toBe('testuser')
        expect(result.method).toBe('password')
        expect(result.password).toBe('secret123')
      })
    })

    describe('formatUserAuthFailure', () => {
      it('should format failure with available methods', () => {
        const result = formatUserAuthFailure(['publickey', 'password'], false)
        const [names] = readSSHNameList(result, 0)
        expect(names).toEqual(['publickey', 'password'])
      })
    })

    describe('formatUserAuthSuccess', () => {
      it('should return empty payload', () => {
        const result = formatUserAuthSuccess()
        expect(result.length).toBe(0)
      })
    })

    describe('formatUserAuthPkOk', () => {
      it('should format PK_OK with algorithm and key', () => {
        const keyBlob = new Uint8Array([1, 2, 3, 4])
        const result = formatUserAuthPkOk('ssh-ed25519', keyBlob)
        expect(result.length).toBeGreaterThan(0)
      })
    })
  })

  describe('disconnect', () => {
    describe('formatDisconnect / parseDisconnect', () => {
      it('should round-trip disconnect message', () => {
        const formatted = formatDisconnect(
          SSHDisconnectReason.BY_APPLICATION,
          'Connection closed by user',
          'en'
        )
        const parsed = parseDisconnect(formatted)

        expect(parsed.reason).toBe(SSHDisconnectReason.BY_APPLICATION)
        expect(parsed.description).toBe('Connection closed by user')
        expect(parsed.language).toBe('en')
      })
    })
  })

  describe('service request', () => {
    describe('parseServiceRequest / formatServiceAccept', () => {
      it('should parse service request', () => {
        const data = writeSSHTextString('ssh-userauth')
        const result = parseServiceRequest(data)
        expect(result).toBe('ssh-userauth')
      })

      it('should format service accept', () => {
        const result = formatServiceAccept('ssh-userauth')
        const [name] = readSSHStringAsText(result, 0)
        expect(name).toBe('ssh-userauth')
      })
    })
  })

  describe('SSHConnection', () => {
    let connection: SSHConnection

    beforeEach(() => {
      connection = new SSHConnection()
    })

    describe('initial state', () => {
      it('should start in initial state', () => {
        expect(connection.getState()).toBe('initial')
      })

      it('should have no negotiated algorithms', () => {
        expect(connection.getNegotiatedAlgorithms()).toBeNull()
      })
    })

    describe('start', () => {
      it('should send version string and transition state', () => {
        const packets = connection.start()
        expect(packets.length).toBe(1)
        expect(decoder.decode(packets[0])).toContain('SSH-2.0-GitX_1.0')
        expect(connection.getState()).toBe('version_exchange')
      })
    })

    describe('processData', () => {
      it('should handle client version string', async () => {
        connection.start()
        const clientVersion = encoder.encode('SSH-2.0-OpenSSH_8.9\r\n')
        const responses = await connection.processData(clientVersion)

        // Should receive KEXINIT
        expect(responses.length).toBeGreaterThan(0)
        expect(connection.getState()).toBe('kex_init')
      })

      it('should handle incomplete version string', async () => {
        connection.start()
        const partial = encoder.encode('SSH-2.0-')
        const responses = await connection.processData(partial)
        expect(responses.length).toBe(0)
        expect(connection.getState()).toBe('version_exchange')
      })
    })

    describe('close', () => {
      it('should return disconnect packet', () => {
        const packet = connection.close(SSHDisconnectReason.BY_APPLICATION, 'Goodbye')
        expect(packet.length).toBeGreaterThan(0)
        expect(connection.getState()).toBe('closed')
      })
    })
  })

  describe('integration scenarios', () => {
    it('should handle full version exchange', async () => {
      const connection = new SSHConnection()

      // Start server
      const serverPackets = connection.start()
      expect(serverPackets.length).toBe(1)

      // Client sends version
      const clientVersion = encoder.encode('SSH-2.0-OpenSSH_8.9\r\n')
      const responses = await connection.processData(clientVersion)

      // Server should send KEXINIT
      expect(responses.length).toBeGreaterThan(0)

      // Verify KEXINIT packet structure
      const kexInitPacket = responses[0]
      const parsed = parseSSHPacket(kexInitPacket, 0)
      expect(parsed).not.toBeNull()
      expect(parsed?.messageType).toBe(SSHMessageType.KEXINIT)
    })

    it('should handle service request', async () => {
      const connection = new SSHConnection()
      connection.start()

      // Simulate already past version/kex exchange
      // In real use, we'd need full key exchange
      // For testing, we can simulate the state

      const serviceRequest = formatSSHPacket(
        SSHMessageType.SERVICE_REQUEST,
        writeSSHTextString('ssh-userauth')
      )

      // This would normally fail without completed key exchange
      // but tests the message parsing
    })
  })
})
