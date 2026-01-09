import { describe, it, expect, vi, beforeEach } from 'vitest'
import {
  // Constants
  PUSH_CERT_VERSION,
  PUSH_CERT_END,
  ZERO_SHA,

  // Types
  PusherIdentity,
  CertificateCommand,
  PushCertificateOptions,
  ParsedPushCertificate,

  // Certificate Generation
  generatePushCertificate,
  generateNonce,
  verifyNonce,

  // Signing
  createMockSignature,

  // Formatting
  formatSignedCertificate,
  encodePushCertificate,

  // Parsing
  parsePushCertificate,

  // Verification
  verifyCertificateNonce,
  verifyCertificateCommands,

  // Configuration
  parsePushGpgSign,
  shouldSignPush,

  // Server-side
  buildPushCertCapability,
} from '../../src/wire/push-certificate'
import { pktLineStream, FLUSH_PKT } from '../../src/wire/pkt-line'

// Sample test data
const TEST_SHA_1 = 'a'.repeat(40)
const TEST_SHA_2 = 'b'.repeat(40)
const TEST_SHA_3 = 'c'.repeat(40)

const TEST_PUSHER: PusherIdentity = {
  name: 'John Doe',
  email: 'john@example.com',
  timestamp: 1704067200,
  timezone: '+0000',
}

const TEST_COMMANDS: CertificateCommand[] = [
  { oldSha: ZERO_SHA, newSha: TEST_SHA_1, refName: 'refs/heads/main' },
  { oldSha: TEST_SHA_1, newSha: TEST_SHA_2, refName: 'refs/heads/feature' },
]

const TEST_OPTIONS: PushCertificateOptions = {
  pusher: TEST_PUSHER,
  pushee: 'https://github.com/user/repo.git',
  nonce: 'test-nonce-123',
  commands: TEST_COMMANDS,
}

describe('push-certificate', () => {
  // ==========================================================================
  // 1. Constants
  // ==========================================================================
  describe('Constants', () => {
    it('should have correct push certificate version', () => {
      expect(PUSH_CERT_VERSION).toBe('0.1')
    })

    it('should have correct push-cert-end marker', () => {
      expect(PUSH_CERT_END).toBe('push-cert-end')
    })

    it('should have correct ZERO_SHA', () => {
      expect(ZERO_SHA).toBe('0'.repeat(40))
      expect(ZERO_SHA.length).toBe(40)
    })
  })

  // ==========================================================================
  // 2. Certificate Generation
  // ==========================================================================
  describe('generatePushCertificate', () => {
    it('should generate certificate with correct version', () => {
      const cert = generatePushCertificate(TEST_OPTIONS)

      expect(cert).toContain(`certificate version ${PUSH_CERT_VERSION}`)
    })

    it('should include pusher information', () => {
      const cert = generatePushCertificate(TEST_OPTIONS)

      expect(cert).toContain('pusher John Doe <john@example.com>')
      expect(cert).toContain('1704067200')
      expect(cert).toContain('+0000')
    })

    it('should include pushee repository URL', () => {
      const cert = generatePushCertificate(TEST_OPTIONS)

      expect(cert).toContain('pushee https://github.com/user/repo.git')
    })

    it('should include nonce', () => {
      const cert = generatePushCertificate(TEST_OPTIONS)

      expect(cert).toContain('nonce test-nonce-123')
    })

    it('should include all commands', () => {
      const cert = generatePushCertificate(TEST_OPTIONS)

      expect(cert).toContain(`${ZERO_SHA} ${TEST_SHA_1} refs/heads/main`)
      expect(cert).toContain(`${TEST_SHA_1} ${TEST_SHA_2} refs/heads/feature`)
    })

    it('should use current timestamp if not provided', () => {
      const options: PushCertificateOptions = {
        ...TEST_OPTIONS,
        pusher: { name: 'Test', email: 'test@test.com' },
      }

      const before = Math.floor(Date.now() / 1000)
      const cert = generatePushCertificate(options)
      const after = Math.floor(Date.now() / 1000)

      // Extract timestamp from certificate
      const match = cert.match(/pusher Test <test@test\.com> (\d+)/)
      expect(match).not.toBeNull()

      const timestamp = parseInt(match![1], 10)
      expect(timestamp).toBeGreaterThanOrEqual(before)
      expect(timestamp).toBeLessThanOrEqual(after)
    })

    it('should use +0000 timezone if not provided', () => {
      const options: PushCertificateOptions = {
        ...TEST_OPTIONS,
        pusher: { name: 'Test', email: 'test@test.com' },
      }

      const cert = generatePushCertificate(options)

      expect(cert).toContain('+0000')
    })

    it('should handle empty commands array', () => {
      const options: PushCertificateOptions = {
        ...TEST_OPTIONS,
        commands: [],
      }

      const cert = generatePushCertificate(options)

      expect(cert).toContain(`certificate version ${PUSH_CERT_VERSION}`)
      expect(cert).toContain('nonce test-nonce-123')
    })

    it('should handle many commands', () => {
      const commands: CertificateCommand[] = []
      for (let i = 0; i < 100; i++) {
        commands.push({
          oldSha: ZERO_SHA,
          newSha: TEST_SHA_1,
          refName: `refs/heads/branch-${i}`,
        })
      }

      const options: PushCertificateOptions = {
        ...TEST_OPTIONS,
        commands,
      }

      const cert = generatePushCertificate(options)

      // All commands should be present
      for (let i = 0; i < 100; i++) {
        expect(cert).toContain(`refs/heads/branch-${i}`)
      }
    })

    it('should preserve command order', () => {
      const cert = generatePushCertificate(TEST_OPTIONS)
      const lines = cert.split('\n')

      const mainIndex = lines.findIndex((l) => l.includes('refs/heads/main'))
      const featureIndex = lines.findIndex((l) => l.includes('refs/heads/feature'))

      expect(mainIndex).toBeLessThan(featureIndex)
    })
  })

  // ==========================================================================
  // 3. Nonce Generation and Verification
  // ==========================================================================
  describe('generateNonce', () => {
    it('should generate a nonce with timestamp prefix', () => {
      const nonce = generateNonce()

      // Nonce format: timestamp.random
      expect(nonce.nonce).toMatch(/^[a-z0-9]+\.[a-f0-9]+$/)
    })

    it('should include timestamp in nonce object', () => {
      const before = Math.floor(Date.now() / 1000)
      const nonce = generateNonce()
      const after = Math.floor(Date.now() / 1000)

      expect(nonce.timestamp).toBeGreaterThanOrEqual(before)
      expect(nonce.timestamp).toBeLessThanOrEqual(after)
    })

    it('should use default expiration of 300 seconds', () => {
      const nonce = generateNonce()

      expect(nonce.expiresIn).toBe(300)
    })

    it('should use custom expiration when provided', () => {
      const nonce = generateNonce(undefined, 600)

      expect(nonce.expiresIn).toBe(600)
    })

    it('should generate unique nonces', () => {
      const nonce1 = generateNonce()
      const nonce2 = generateNonce()

      expect(nonce1.nonce).not.toBe(nonce2.nonce)
    })

    it('should incorporate seed into nonce generation', () => {
      const nonce1 = generateNonce('seed1')
      const nonce2 = generateNonce('seed2')

      // Different seeds should still generate unique nonces
      expect(nonce1.nonce).not.toBe(nonce2.nonce)
    })
  })

  describe('verifyNonce', () => {
    it('should verify valid fresh nonce', () => {
      const nonce = generateNonce()

      expect(verifyNonce(nonce.nonce)).toBe(true)
    })

    it('should reject expired nonce', () => {
      // Create a nonce with timestamp from the past
      const oldTimestamp = Math.floor(Date.now() / 1000) - 400
      const nonce = `${oldTimestamp.toString(36)}.abcd1234`

      expect(verifyNonce(nonce, 300)).toBe(false)
    })

    it('should accept nonce within custom maxAge', () => {
      // Create a nonce with timestamp 200 seconds ago
      const recentTimestamp = Math.floor(Date.now() / 1000) - 200
      const nonce = `${recentTimestamp.toString(36)}.abcd1234`

      expect(verifyNonce(nonce, 300)).toBe(true)
    })

    it('should reject nonce with future timestamp', () => {
      // Create a nonce with timestamp in the future
      const futureTimestamp = Math.floor(Date.now() / 1000) + 100
      const nonce = `${futureTimestamp.toString(36)}.abcd1234`

      expect(verifyNonce(nonce, 300)).toBe(false)
    })

    it('should reject invalid nonce format', () => {
      expect(verifyNonce('invalid')).toBe(false)
      expect(verifyNonce('')).toBe(false)
      expect(verifyNonce('no-dots')).toBe(false)
      expect(verifyNonce('too.many.dots')).toBe(false)
    })

    it('should reject nonce with invalid timestamp', () => {
      expect(verifyNonce('notanumber.abcd1234')).toBe(false)
    })
  })

  // ==========================================================================
  // 4. Mock Signature
  // ==========================================================================
  describe('createMockSignature', () => {
    it('should create ASCII-armored signature format', () => {
      const sig = createMockSignature('test content')

      expect(sig).toContain('-----BEGIN PGP SIGNATURE-----')
      expect(sig).toContain('-----END PGP SIGNATURE-----')
    })

    it('should include key ID in signature', () => {
      const sig = createMockSignature('test content', 'TESTKEY1')

      expect(sig).toContain('TESTKEY1')
    })

    it('should generate consistent signature for same content', () => {
      const sig1 = createMockSignature('test content', 'KEY1')
      const sig2 = createMockSignature('test content', 'KEY1')

      expect(sig1).toBe(sig2)
    })

    it('should generate different signature for different content', () => {
      const sig1 = createMockSignature('content 1', 'KEY1')
      const sig2 = createMockSignature('content 2', 'KEY1')

      expect(sig1).not.toBe(sig2)
    })
  })

  // ==========================================================================
  // 5. Certificate Formatting
  // ==========================================================================
  describe('formatSignedCertificate', () => {
    it('should combine content and signature', () => {
      const content = 'certificate content'
      const signature = '-----BEGIN PGP SIGNATURE-----\nSIG\n-----END PGP SIGNATURE-----'

      const formatted = formatSignedCertificate(content, signature)

      expect(formatted).toContain(content)
      expect(formatted).toContain(PUSH_CERT_END)
      expect(formatted).toContain(signature)
    })

    it('should place push-cert-end between content and signature', () => {
      const content = 'certificate content'
      const signature = '-----BEGIN PGP SIGNATURE-----\nSIG\n-----END PGP SIGNATURE-----'

      const formatted = formatSignedCertificate(content, signature)

      const contentEnd = formatted.indexOf(content) + content.length
      const pushCertEndPos = formatted.indexOf(PUSH_CERT_END)
      const sigStart = formatted.indexOf('-----BEGIN PGP SIGNATURE-----')

      expect(pushCertEndPos).toBeGreaterThan(contentEnd)
      expect(sigStart).toBeGreaterThan(pushCertEndPos)
    })

    it('should use newlines as separators', () => {
      const content = 'certificate content'
      const signature = '-----BEGIN PGP SIGNATURE-----\nSIG\n-----END PGP SIGNATURE-----'

      const formatted = formatSignedCertificate(content, signature)

      expect(formatted).toBe(`${content}\n${PUSH_CERT_END}\n${signature}`)
    })
  })

  describe('encodePushCertificate', () => {
    it('should start with push-cert marker', () => {
      const cert = generatePushCertificate(TEST_OPTIONS)
      const sig = createMockSignature(cert)
      const formatted = formatSignedCertificate(cert, sig)

      const encoded = encodePushCertificate(formatted)
      const { packets } = pktLineStream(encoded)

      expect(packets[0].type).toBe('data')
      expect(packets[0].data).toContain('push-cert')
    })

    it('should encode each line as pkt-line', () => {
      const cert = generatePushCertificate(TEST_OPTIONS)
      const sig = createMockSignature(cert)
      const formatted = formatSignedCertificate(cert, sig)

      const encoded = encodePushCertificate(formatted)
      const { packets } = pktLineStream(encoded)

      // Should have multiple data packets
      const dataPackets = packets.filter((p) => p.type === 'data')
      expect(dataPackets.length).toBeGreaterThan(1)
    })

    it('should end with flush packet', () => {
      const cert = generatePushCertificate(TEST_OPTIONS)
      const sig = createMockSignature(cert)
      const formatted = formatSignedCertificate(cert, sig)

      const encoded = encodePushCertificate(formatted)

      expect(encoded).toContain(FLUSH_PKT)
    })
  })

  // ==========================================================================
  // 6. Certificate Parsing
  // ==========================================================================
  describe('parsePushCertificate', () => {
    it('should parse certificate version', () => {
      const cert = generatePushCertificate(TEST_OPTIONS)
      const sig = createMockSignature(cert)
      const formatted = formatSignedCertificate(cert, sig)

      const parsed = parsePushCertificate(formatted)

      expect(parsed.version).toBe(PUSH_CERT_VERSION)
    })

    it('should parse pusher information', () => {
      const cert = generatePushCertificate(TEST_OPTIONS)
      const sig = createMockSignature(cert)
      const formatted = formatSignedCertificate(cert, sig)

      const parsed = parsePushCertificate(formatted)

      expect(parsed.pusher.name).toBe('John Doe')
      expect(parsed.pusher.email).toBe('john@example.com')
      expect(parsed.pusher.timestamp).toBe(1704067200)
      expect(parsed.pusher.timezone).toBe('+0000')
    })

    it('should parse pushee URL', () => {
      const cert = generatePushCertificate(TEST_OPTIONS)
      const sig = createMockSignature(cert)
      const formatted = formatSignedCertificate(cert, sig)

      const parsed = parsePushCertificate(formatted)

      expect(parsed.pushee).toBe('https://github.com/user/repo.git')
    })

    it('should parse nonce', () => {
      const cert = generatePushCertificate(TEST_OPTIONS)
      const sig = createMockSignature(cert)
      const formatted = formatSignedCertificate(cert, sig)

      const parsed = parsePushCertificate(formatted)

      expect(parsed.nonce).toBe('test-nonce-123')
    })

    it('should parse all commands', () => {
      const cert = generatePushCertificate(TEST_OPTIONS)
      const sig = createMockSignature(cert)
      const formatted = formatSignedCertificate(cert, sig)

      const parsed = parsePushCertificate(formatted)

      expect(parsed.commands).toHaveLength(2)
      expect(parsed.commands[0]).toEqual({
        oldSha: ZERO_SHA.toLowerCase(),
        newSha: TEST_SHA_1.toLowerCase(),
        refName: 'refs/heads/main',
      })
      expect(parsed.commands[1]).toEqual({
        oldSha: TEST_SHA_1.toLowerCase(),
        newSha: TEST_SHA_2.toLowerCase(),
        refName: 'refs/heads/feature',
      })
    })

    it('should extract GPG signature', () => {
      const cert = generatePushCertificate(TEST_OPTIONS)
      const sig = createMockSignature(cert)
      const formatted = formatSignedCertificate(cert, sig)

      const parsed = parsePushCertificate(formatted)

      expect(parsed.signature).toBeDefined()
      expect(parsed.signature).toContain('-----BEGIN PGP SIGNATURE-----')
      expect(parsed.signature).toContain('-----END PGP SIGNATURE-----')
    })

    it('should include raw content for verification', () => {
      const cert = generatePushCertificate(TEST_OPTIONS)
      const sig = createMockSignature(cert)
      const formatted = formatSignedCertificate(cert, sig)

      const parsed = parsePushCertificate(formatted)

      expect(parsed.rawContent).toContain(`certificate version ${PUSH_CERT_VERSION}`)
      expect(parsed.rawContent).toContain('nonce test-nonce-123')
      expect(parsed.rawContent).not.toContain('-----BEGIN PGP SIGNATURE-----')
    })

    it('should throw for missing version', () => {
      const invalid = `pusher Test <test@test.com> 123456 +0000
pushee https://example.com
nonce abc123

push-cert-end`

      expect(() => parsePushCertificate(invalid)).toThrow('missing version')
    })

    it('should throw for missing pusher', () => {
      const invalid = `certificate version 0.1
pushee https://example.com
nonce abc123

push-cert-end`

      expect(() => parsePushCertificate(invalid)).toThrow('pusher')
    })

    it('should throw for missing nonce', () => {
      const invalid = `certificate version 0.1
pusher Test <test@test.com> 123456 +0000
pushee https://example.com

push-cert-end`

      expect(() => parsePushCertificate(invalid)).toThrow('missing nonce')
    })

    it('should handle certificate without signature', () => {
      const cert = generatePushCertificate(TEST_OPTIONS)
      const formatted = `${cert}\n${PUSH_CERT_END}`

      const parsed = parsePushCertificate(formatted)

      expect(parsed.signature).toBeUndefined()
    })

    it('should normalize SHA case to lowercase', () => {
      const options: PushCertificateOptions = {
        ...TEST_OPTIONS,
        commands: [
          { oldSha: 'A'.repeat(40), newSha: 'B'.repeat(40), refName: 'refs/heads/test' },
        ],
      }

      const cert = generatePushCertificate(options)
      const sig = createMockSignature(cert)
      const formatted = formatSignedCertificate(cert, sig)

      const parsed = parsePushCertificate(formatted)

      expect(parsed.commands[0].oldSha).toBe('a'.repeat(40))
      expect(parsed.commands[0].newSha).toBe('b'.repeat(40))
    })
  })

  // ==========================================================================
  // 7. Certificate Verification
  // ==========================================================================
  describe('verifyCertificateNonce', () => {
    it('should return true for matching nonce', () => {
      const cert = generatePushCertificate(TEST_OPTIONS)
      const sig = createMockSignature(cert)
      const formatted = formatSignedCertificate(cert, sig)
      const parsed = parsePushCertificate(formatted)

      expect(verifyCertificateNonce(parsed, 'test-nonce-123')).toBe(true)
    })

    it('should return false for non-matching nonce', () => {
      const cert = generatePushCertificate(TEST_OPTIONS)
      const sig = createMockSignature(cert)
      const formatted = formatSignedCertificate(cert, sig)
      const parsed = parsePushCertificate(formatted)

      expect(verifyCertificateNonce(parsed, 'wrong-nonce')).toBe(false)
    })

    it('should be case-sensitive for nonce comparison', () => {
      const cert = generatePushCertificate(TEST_OPTIONS)
      const sig = createMockSignature(cert)
      const formatted = formatSignedCertificate(cert, sig)
      const parsed = parsePushCertificate(formatted)

      expect(verifyCertificateNonce(parsed, 'TEST-NONCE-123')).toBe(false)
    })
  })

  describe('verifyCertificateCommands', () => {
    it('should return true for matching commands', () => {
      const cert = generatePushCertificate(TEST_OPTIONS)
      const sig = createMockSignature(cert)
      const formatted = formatSignedCertificate(cert, sig)
      const parsed = parsePushCertificate(formatted)

      expect(verifyCertificateCommands(parsed, TEST_COMMANDS)).toBe(true)
    })

    it('should return false for different command count', () => {
      const cert = generatePushCertificate(TEST_OPTIONS)
      const sig = createMockSignature(cert)
      const formatted = formatSignedCertificate(cert, sig)
      const parsed = parsePushCertificate(formatted)

      const extraCommands = [
        ...TEST_COMMANDS,
        { oldSha: ZERO_SHA, newSha: TEST_SHA_3, refName: 'refs/heads/extra' },
      ]

      expect(verifyCertificateCommands(parsed, extraCommands)).toBe(false)
    })

    it('should return false for different old SHA', () => {
      const cert = generatePushCertificate(TEST_OPTIONS)
      const sig = createMockSignature(cert)
      const formatted = formatSignedCertificate(cert, sig)
      const parsed = parsePushCertificate(formatted)

      const modifiedCommands = [
        { oldSha: TEST_SHA_1, newSha: TEST_SHA_1, refName: 'refs/heads/main' },
        TEST_COMMANDS[1],
      ]

      expect(verifyCertificateCommands(parsed, modifiedCommands)).toBe(false)
    })

    it('should return false for different new SHA', () => {
      const cert = generatePushCertificate(TEST_OPTIONS)
      const sig = createMockSignature(cert)
      const formatted = formatSignedCertificate(cert, sig)
      const parsed = parsePushCertificate(formatted)

      const modifiedCommands = [
        { oldSha: ZERO_SHA, newSha: TEST_SHA_3, refName: 'refs/heads/main' },
        TEST_COMMANDS[1],
      ]

      expect(verifyCertificateCommands(parsed, modifiedCommands)).toBe(false)
    })

    it('should return false for different ref name', () => {
      const cert = generatePushCertificate(TEST_OPTIONS)
      const sig = createMockSignature(cert)
      const formatted = formatSignedCertificate(cert, sig)
      const parsed = parsePushCertificate(formatted)

      const modifiedCommands = [
        { oldSha: ZERO_SHA, newSha: TEST_SHA_1, refName: 'refs/heads/different' },
        TEST_COMMANDS[1],
      ]

      expect(verifyCertificateCommands(parsed, modifiedCommands)).toBe(false)
    })

    it('should be case-insensitive for SHA comparison', () => {
      const cert = generatePushCertificate(TEST_OPTIONS)
      const sig = createMockSignature(cert)
      const formatted = formatSignedCertificate(cert, sig)
      const parsed = parsePushCertificate(formatted)

      const uppercaseCommands: CertificateCommand[] = [
        { oldSha: ZERO_SHA.toUpperCase(), newSha: TEST_SHA_1.toUpperCase(), refName: 'refs/heads/main' },
        { oldSha: TEST_SHA_1.toUpperCase(), newSha: TEST_SHA_2.toUpperCase(), refName: 'refs/heads/feature' },
      ]

      expect(verifyCertificateCommands(parsed, uppercaseCommands)).toBe(true)
    })

    it('should return true for empty commands', () => {
      const options: PushCertificateOptions = {
        ...TEST_OPTIONS,
        commands: [],
      }
      const cert = generatePushCertificate(options)
      const sig = createMockSignature(cert)
      const formatted = formatSignedCertificate(cert, sig)
      const parsed = parsePushCertificate(formatted)

      expect(verifyCertificateCommands(parsed, [])).toBe(true)
    })
  })

  // ==========================================================================
  // 8. Configuration
  // ==========================================================================
  describe('parsePushGpgSign', () => {
    it('should parse "true" as true', () => {
      expect(parsePushGpgSign('true')).toBe(true)
      expect(parsePushGpgSign('TRUE')).toBe(true)
      expect(parsePushGpgSign('True')).toBe(true)
    })

    it('should parse "yes" as true', () => {
      expect(parsePushGpgSign('yes')).toBe(true)
      expect(parsePushGpgSign('YES')).toBe(true)
    })

    it('should parse "1" as true', () => {
      expect(parsePushGpgSign('1')).toBe(true)
    })

    it('should parse "false" as false', () => {
      expect(parsePushGpgSign('false')).toBe(false)
      expect(parsePushGpgSign('FALSE')).toBe(false)
      expect(parsePushGpgSign('False')).toBe(false)
    })

    it('should parse "no" as false', () => {
      expect(parsePushGpgSign('no')).toBe(false)
      expect(parsePushGpgSign('NO')).toBe(false)
    })

    it('should parse "0" as false', () => {
      expect(parsePushGpgSign('0')).toBe(false)
    })

    it('should parse "if-asked" as if-asked', () => {
      expect(parsePushGpgSign('if-asked')).toBe('if-asked')
      expect(parsePushGpgSign('IF-ASKED')).toBe('if-asked')
    })

    it('should parse boolean true as true', () => {
      expect(parsePushGpgSign(true)).toBe(true)
    })

    it('should parse boolean false as false', () => {
      expect(parsePushGpgSign(false)).toBe(false)
    })

    it('should default to if-asked for undefined', () => {
      expect(parsePushGpgSign(undefined)).toBe('if-asked')
    })

    it('should default to if-asked for unknown values', () => {
      expect(parsePushGpgSign('unknown')).toBe('if-asked')
      expect(parsePushGpgSign('maybe')).toBe('if-asked')
    })

    it('should handle whitespace', () => {
      expect(parsePushGpgSign('  true  ')).toBe(true)
      expect(parsePushGpgSign('  false  ')).toBe(false)
      expect(parsePushGpgSign('  if-asked  ')).toBe('if-asked')
    })
  })

  describe('shouldSignPush', () => {
    it('should return true when mode is true', () => {
      expect(shouldSignPush(true, false)).toBe(true)
      expect(shouldSignPush(true, true)).toBe(true)
    })

    it('should return false when mode is false', () => {
      expect(shouldSignPush(false, false)).toBe(false)
      expect(shouldSignPush(false, true)).toBe(false)
    })

    it('should return true when mode is if-asked and server requests sign', () => {
      expect(shouldSignPush('if-asked', true)).toBe(true)
    })

    it('should return false when mode is if-asked and server does not request sign', () => {
      expect(shouldSignPush('if-asked', false)).toBe(false)
    })
  })

  // ==========================================================================
  // 9. Server-side Functions
  // ==========================================================================
  describe('buildPushCertCapability', () => {
    it('should build push-cert capability string', () => {
      expect(buildPushCertCapability('abc123')).toBe('push-cert=abc123')
    })

    it('should include full nonce value', () => {
      const nonce = generateNonce()
      const cap = buildPushCertCapability(nonce.nonce)

      expect(cap).toBe(`push-cert=${nonce.nonce}`)
    })
  })

  // ==========================================================================
  // 10. Edge Cases
  // ==========================================================================
  describe('Edge Cases', () => {
    it('should handle special characters in pusher name', () => {
      const options: PushCertificateOptions = {
        ...TEST_OPTIONS,
        pusher: {
          name: 'John "Jack" O\'Doe',
          email: 'john@example.com',
          timestamp: 1704067200,
          timezone: '+0000',
        },
      }

      const cert = generatePushCertificate(options)
      expect(cert).toContain('John "Jack" O\'Doe')
    })

    it('should handle unicode in pusher name', () => {
      const options: PushCertificateOptions = {
        ...TEST_OPTIONS,
        pusher: {
          name: 'Jose Garcia',
          email: 'jose@example.com',
          timestamp: 1704067200,
          timezone: '+0000',
        },
      }

      const cert = generatePushCertificate(options)
      const sig = createMockSignature(cert)
      const formatted = formatSignedCertificate(cert, sig)

      const parsed = parsePushCertificate(formatted)
      expect(parsed.pusher.name).toBe('Jose Garcia')
    })

    it('should handle different timezone formats', () => {
      const options: PushCertificateOptions = {
        ...TEST_OPTIONS,
        pusher: {
          name: 'Test',
          email: 'test@test.com',
          timestamp: 1704067200,
          timezone: '-0500',
        },
      }

      const cert = generatePushCertificate(options)
      const sig = createMockSignature(cert)
      const formatted = formatSignedCertificate(cert, sig)

      const parsed = parsePushCertificate(formatted)
      expect(parsed.pusher.timezone).toBe('-0500')
    })

    it('should handle long ref names', () => {
      const longRefName = 'refs/heads/' + 'a'.repeat(200)
      const options: PushCertificateOptions = {
        ...TEST_OPTIONS,
        commands: [
          { oldSha: ZERO_SHA, newSha: TEST_SHA_1, refName: longRefName },
        ],
      }

      const cert = generatePushCertificate(options)
      const sig = createMockSignature(cert)
      const formatted = formatSignedCertificate(cert, sig)

      const parsed = parsePushCertificate(formatted)
      expect(parsed.commands[0].refName).toBe(longRefName)
    })

    it('should handle SSH repository URLs', () => {
      const options: PushCertificateOptions = {
        ...TEST_OPTIONS,
        pushee: 'git@github.com:user/repo.git',
      }

      const cert = generatePushCertificate(options)
      const sig = createMockSignature(cert)
      const formatted = formatSignedCertificate(cert, sig)

      const parsed = parsePushCertificate(formatted)
      expect(parsed.pushee).toBe('git@github.com:user/repo.git')
    })

    it('should handle file:// repository URLs', () => {
      const options: PushCertificateOptions = {
        ...TEST_OPTIONS,
        pushee: 'file:///path/to/repo.git',
      }

      const cert = generatePushCertificate(options)
      const sig = createMockSignature(cert)
      const formatted = formatSignedCertificate(cert, sig)

      const parsed = parsePushCertificate(formatted)
      expect(parsed.pushee).toBe('file:///path/to/repo.git')
    })
  })

  // ==========================================================================
  // 11. Integration Tests
  // ==========================================================================
  describe('Integration', () => {
    it('should round-trip certificate generation and parsing', () => {
      const cert = generatePushCertificate(TEST_OPTIONS)
      const sig = createMockSignature(cert, 'TESTKEY1')
      const formatted = formatSignedCertificate(cert, sig)

      const parsed = parsePushCertificate(formatted)

      expect(parsed.version).toBe(PUSH_CERT_VERSION)
      expect(parsed.pusher.name).toBe(TEST_OPTIONS.pusher.name)
      expect(parsed.pusher.email).toBe(TEST_OPTIONS.pusher.email)
      expect(parsed.pushee).toBe(TEST_OPTIONS.pushee)
      expect(parsed.nonce).toBe(TEST_OPTIONS.nonce)
      expect(parsed.commands).toHaveLength(TEST_OPTIONS.commands.length)
      expect(parsed.signature).toBeDefined()
    })

    it('should support complete push certificate workflow', () => {
      // 1. Server generates nonce
      const serverNonce = generateNonce('server-secret', 300)

      // 2. Server advertises capability
      const capability = buildPushCertCapability(serverNonce.nonce)
      expect(capability).toContain('push-cert=')

      // 3. Client generates certificate
      const clientOptions: PushCertificateOptions = {
        pusher: TEST_PUSHER,
        pushee: 'https://example.com/repo.git',
        nonce: serverNonce.nonce,
        commands: TEST_COMMANDS,
      }
      const cert = generatePushCertificate(clientOptions)

      // 4. Client signs certificate
      const sig = createMockSignature(cert, 'CLIENT_KEY')

      // 5. Client formats signed certificate
      const formatted = formatSignedCertificate(cert, sig)

      // 6. Server parses certificate
      const parsed = parsePushCertificate(formatted)

      // 7. Server verifies nonce
      expect(verifyCertificateNonce(parsed, serverNonce.nonce)).toBe(true)

      // 8. Server verifies commands match
      expect(verifyCertificateCommands(parsed, TEST_COMMANDS)).toBe(true)

      // 9. Nonce verification passes (fresh nonce)
      expect(verifyNonce(serverNonce.nonce, 300)).toBe(true)
    })

    it('should detect tampering with commands', () => {
      // Generate valid certificate
      const cert = generatePushCertificate(TEST_OPTIONS)
      const sig = createMockSignature(cert, 'VALID_KEY')
      const formatted = formatSignedCertificate(cert, sig)
      const parsed = parsePushCertificate(formatted)

      // Tampered commands
      const tamperedCommands: CertificateCommand[] = [
        { oldSha: ZERO_SHA, newSha: TEST_SHA_3, refName: 'refs/heads/main' },
        TEST_COMMANDS[1],
      ]

      expect(verifyCertificateCommands(parsed, tamperedCommands)).toBe(false)
    })

    it('should detect nonce replay', () => {
      // Create old nonce (expired)
      const oldTimestamp = Math.floor(Date.now() / 1000) - 600
      const replayedNonce = `${oldTimestamp.toString(36)}.replayed123`

      expect(verifyNonce(replayedNonce, 300)).toBe(false)
    })
  })
})
