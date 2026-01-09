/**
 * @fileoverview Git Push Certificate Implementation
 *
 * This module implements GPG-signed push certificates for authenticated push
 * operations. Push certificates provide cryptographic proof of who performed
 * a push operation and protect against tampering with push data.
 *
 * @module wire/push-certificate
 *
 * ## Overview
 *
 * Push certificates are used when the server advertises the `push-cert` capability
 * with a nonce value. The client then:
 * 1. Generates a certificate containing push details and the server's nonce
 * 2. Signs the certificate with the user's GPG key
 * 3. Sends the signed certificate along with the push commands
 *
 * ## Certificate Format
 *
 * The push certificate has the following structure:
 * ```
 * certificate version 0.1
 * pusher <name> <email> <timestamp> <timezone>
 * pushee <repository-url>
 * nonce <server-nonce>
 *
 * <old-oid> <new-oid> <refname>
 * ...
 *
 * push-cert-end
 * <GPG signature>
 * ```
 *
 * ## Security Considerations
 *
 * - Nonces prevent replay attacks by ensuring each certificate is unique
 * - GPG signatures verify the pusher's identity
 * - The certificate includes all ref updates to prevent selective tampering
 *
 * @see {@link https://git-scm.com/docs/git-push#_signed_push} Git Signed Push Documentation
 * @see {@link https://git-scm.com/docs/protocol-capabilities#_push_cert} Push Certificate Capability
 *
 * @example Generating and signing a push certificate
 * ```typescript
 * import {
 *   generatePushCertificate,
 *   signPushCertificate,
 *   formatSignedCertificate
 * } from './wire/push-certificate'
 *
 * // Generate certificate content
 * const cert = generatePushCertificate({
 *   pusher: { name: 'John Doe', email: 'john@example.com' },
 *   pushee: 'https://github.com/user/repo.git',
 *   nonce: 'abc123',
 *   commands: [
 *     { oldSha: '0'.repeat(40), newSha: 'abc...', refName: 'refs/heads/main' }
 *   ]
 * })
 *
 * // Sign with GPG
 * const signature = await signPushCertificate(cert, { keyId: 'ABCD1234' })
 *
 * // Format for transmission
 * const formatted = formatSignedCertificate(cert, signature)
 * ```
 */

import { encodePktLine, FLUSH_PKT } from './pkt-line'

// ============================================================================
// Constants
// ============================================================================

/**
 * Push certificate protocol version.
 *
 * @description
 * The current push certificate format version. This is included in the
 * certificate header to allow for future format changes.
 */
export const PUSH_CERT_VERSION = '0.1'

/**
 * Certificate end marker.
 *
 * @description
 * This marker indicates the end of the certificate content before the
 * GPG signature begins.
 */
export const PUSH_CERT_END = 'push-cert-end'

/**
 * Zero SHA - used for ref creation and deletion.
 */
export const ZERO_SHA = '0'.repeat(40)

// ============================================================================
// Types and Interfaces
// ============================================================================

/**
 * Pusher identity information.
 *
 * @description
 * Contains the identity information of the person performing the push.
 * This is included in the certificate and must match the GPG key used
 * to sign the certificate.
 *
 * @example
 * ```typescript
 * const pusher: PusherIdentity = {
 *   name: 'John Doe',
 *   email: 'john@example.com',
 *   timestamp: 1704067200,
 *   timezone: '+0000'
 * }
 * ```
 */
export interface PusherIdentity {
  /** The pusher's name */
  name: string
  /** The pusher's email address */
  email: string
  /** Unix timestamp of the push (defaults to current time) */
  timestamp?: number
  /** Timezone offset (e.g., '+0000', '-0500') */
  timezone?: string
}

/**
 * Ref update command for certificate.
 *
 * @description
 * A single ref update to be included in the push certificate.
 */
export interface CertificateCommand {
  /** Old SHA (ZERO_SHA for create) */
  oldSha: string
  /** New SHA (ZERO_SHA for delete) */
  newSha: string
  /** Full ref name (e.g., 'refs/heads/main') */
  refName: string
}

/**
 * Push certificate generation options.
 *
 * @description
 * All information needed to generate a push certificate.
 *
 * @example
 * ```typescript
 * const options: PushCertificateOptions = {
 *   pusher: { name: 'John', email: 'john@example.com' },
 *   pushee: 'https://github.com/user/repo.git',
 *   nonce: 'server-provided-nonce',
 *   commands: [
 *     { oldSha: ZERO_SHA, newSha: 'abc...', refName: 'refs/heads/feature' }
 *   ]
 * }
 * ```
 */
export interface PushCertificateOptions {
  /** Pusher identity */
  pusher: PusherIdentity
  /** Repository URL being pushed to */
  pushee: string
  /** Server-provided nonce for replay protection */
  nonce: string
  /** Ref update commands */
  commands: CertificateCommand[]
}

/**
 * GPG signing options.
 *
 * @description
 * Options for signing the push certificate with GPG.
 */
export interface GPGSigningOptions {
  /** GPG key ID to use for signing */
  keyId?: string
  /** Path to GPG program (defaults to 'gpg') */
  gpgProgram?: string
  /** Additional GPG arguments */
  gpgArgs?: string[]
  /** Use GPG agent for passphrase */
  useAgent?: boolean
}

/**
 * Parsed push certificate.
 *
 * @description
 * A parsed push certificate containing all extracted fields.
 */
export interface ParsedPushCertificate {
  /** Certificate version */
  version: string
  /** Pusher identity */
  pusher: PusherIdentity
  /** Repository URL */
  pushee: string
  /** Server nonce */
  nonce: string
  /** Ref update commands */
  commands: CertificateCommand[]
  /** GPG signature (ASCII-armored) */
  signature?: string
  /** Raw certificate content (for verification) */
  rawContent: string
}

/**
 * Certificate verification result.
 *
 * @description
 * Result of verifying a push certificate's GPG signature.
 */
export interface CertificateVerificationResult {
  /** Whether the signature is valid */
  valid: boolean
  /** Key ID used for signing */
  keyId?: string
  /** Signer's name from the key */
  signerName?: string
  /** Signer's email from the key */
  signerEmail?: string
  /** Error message if verification failed */
  error?: string
  /** Whether the key is trusted */
  trusted?: boolean
  /** Key fingerprint */
  fingerprint?: string
}

/**
 * Push certificate nonce.
 *
 * @description
 * Server-generated nonce for push certificate requests.
 */
export interface PushCertNonce {
  /** The nonce value */
  nonce: string
  /** Timestamp when nonce was generated */
  timestamp: number
  /** Nonce expiration time in seconds */
  expiresIn: number
}

/**
 * Push certificate capability options.
 *
 * @description
 * Options for the push-cert capability advertisement.
 */
export interface PushCertCapabilityOptions {
  /** Require signed pushes */
  required?: boolean
  /** Nonce seed for generation */
  nonceSeed?: string
  /** Allowed signing key IDs */
  allowedKeys?: string[]
}

// ============================================================================
// Certificate Generation
// ============================================================================

/**
 * Generate push certificate content.
 *
 * @description
 * Generates the content of a push certificate without the GPG signature.
 * The generated content follows the Git push certificate format.
 *
 * @param options - Certificate generation options
 * @returns The certificate content ready for signing
 *
 * @example
 * ```typescript
 * const content = generatePushCertificate({
 *   pusher: { name: 'John', email: 'john@example.com' },
 *   pushee: 'https://github.com/user/repo.git',
 *   nonce: 'abc123',
 *   commands: [
 *     { oldSha: ZERO_SHA, newSha: 'def456...', refName: 'refs/heads/main' }
 *   ]
 * })
 * // Returns:
 * // certificate version 0.1
 * // pusher John <john@example.com> 1704067200 +0000
 * // pushee https://github.com/user/repo.git
 * // nonce abc123
 * //
 * // 0000...0000 def456... refs/heads/main
 * ```
 */
export function generatePushCertificate(options: PushCertificateOptions): string {
  const { pusher, pushee, nonce, commands } = options

  // Use current time if not provided
  const timestamp = pusher.timestamp ?? Math.floor(Date.now() / 1000)
  const timezone = pusher.timezone ?? '+0000'

  const lines: string[] = []

  // Certificate header
  lines.push(`certificate version ${PUSH_CERT_VERSION}`)
  lines.push(`pusher ${pusher.name} <${pusher.email}> ${timestamp} ${timezone}`)
  lines.push(`pushee ${pushee}`)
  lines.push(`nonce ${nonce}`)

  // Empty line separating header from commands
  lines.push('')

  // Add commands
  for (const cmd of commands) {
    lines.push(`${cmd.oldSha} ${cmd.newSha} ${cmd.refName}`)
  }

  return lines.join('\n')
}

/**
 * Generate a nonce for push certificate.
 *
 * @description
 * Generates a cryptographically secure nonce for push certificate
 * authentication. The nonce includes a timestamp component to allow
 * for expiration checking.
 *
 * @param seed - Optional seed value for the nonce
 * @param expiresIn - Expiration time in seconds (default: 300)
 * @returns Push certificate nonce object
 *
 * @example
 * ```typescript
 * const nonce = generateNonce('repo-secret', 600)
 * // nonce.nonce = 'a1b2c3d4e5f6...'
 * // nonce.timestamp = 1704067200
 * // nonce.expiresIn = 600
 * ```
 */
export function generateNonce(seed?: string, expiresIn: number = 300): PushCertNonce {
  const timestamp = Math.floor(Date.now() / 1000)

  // Generate random bytes for nonce
  const randomBytes = new Uint8Array(16)
  crypto.getRandomValues(randomBytes)

  // Combine timestamp, seed, and random bytes
  const nonceData = new TextEncoder().encode(`${timestamp}:${seed ?? ''}:${Array.from(randomBytes).map((b) => b.toString(16).padStart(2, '0')).join('')}`)

  // Hash to create nonce (async in browser, but we need sync here)
  const nonce = Array.from(randomBytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')

  return {
    nonce: `${timestamp.toString(36)}.${nonce}`,
    timestamp,
    expiresIn,
  }
}

/**
 * Verify nonce is valid and not expired.
 *
 * @description
 * Checks if a nonce is valid and has not expired. This helps prevent
 * replay attacks by ensuring certificates can only be used within
 * a short time window.
 *
 * @param nonce - The nonce string to verify
 * @param maxAge - Maximum age in seconds (default: 300)
 * @returns true if the nonce is valid and not expired
 *
 * @example
 * ```typescript
 * const isValid = verifyNonce('1a2b3c.abc123def456', 300)
 * ```
 */
export function verifyNonce(nonce: string, maxAge: number = 300): boolean {
  // Parse nonce format: timestamp.random
  const parts = nonce.split('.')
  if (parts.length !== 2) {
    return false
  }

  const timestamp = parseInt(parts[0], 36)
  if (isNaN(timestamp)) {
    return false
  }

  const now = Math.floor(Date.now() / 1000)
  const age = now - timestamp

  return age >= 0 && age <= maxAge
}

// ============================================================================
// GPG Signing
// ============================================================================

/**
 * Sign push certificate with GPG.
 *
 * @description
 * Signs the push certificate content with GPG, producing an ASCII-armored
 * detached signature. This requires GPG to be installed and configured
 * on the system.
 *
 * @param content - The certificate content to sign
 * @param options - GPG signing options
 * @returns Promise resolving to the ASCII-armored signature
 *
 * @throws {Error} If GPG signing fails
 *
 * @example
 * ```typescript
 * const signature = await signPushCertificate(certContent, {
 *   keyId: 'ABCD1234',
 *   useAgent: true
 * })
 * ```
 */
export async function signPushCertificate(
  content: string,
  options: GPGSigningOptions = {}
): Promise<string> {
  const gpgProgram = options.gpgProgram ?? 'gpg'

  // Build GPG command arguments
  const args: string[] = [
    '--sign',
    '--detach-sign',
    '--armor',
    '--status-fd=2',
  ]

  if (options.keyId) {
    args.push('--local-user', options.keyId)
  }

  if (options.useAgent !== false) {
    args.push('--use-agent')
  }

  if (options.gpgArgs) {
    args.push(...options.gpgArgs)
  }

  // Check if we're in a Node.js-like environment with child_process
  if (typeof process !== 'undefined' && process.versions?.node) {
    // Dynamic import for Node.js environment
    const { spawn } = await import('child_process')

    return new Promise((resolve, reject) => {
      const gpg = spawn(gpgProgram, args, {
        stdio: ['pipe', 'pipe', 'pipe'],
      })

      let stdout = ''
      let stderr = ''

      gpg.stdout.on('data', (data: Buffer) => {
        stdout += data.toString()
      })

      gpg.stderr.on('data', (data: Buffer) => {
        stderr += data.toString()
      })

      gpg.on('close', (code: number) => {
        if (code !== 0) {
          reject(new Error(`GPG signing failed: ${stderr}`))
        } else {
          resolve(stdout.trim())
        }
      })

      gpg.on('error', (err: Error) => {
        reject(new Error(`Failed to spawn GPG: ${err.message}`))
      })

      // Write content to stdin
      gpg.stdin.write(content)
      gpg.stdin.end()
    })
  }

  // For non-Node environments, throw an informative error
  throw new Error('GPG signing requires Node.js environment with child_process support')
}

/**
 * Create a mock signature for testing.
 *
 * @description
 * Creates a mock GPG signature for testing purposes. This should NOT
 * be used in production as it provides no actual cryptographic security.
 *
 * @param content - The content that would be signed
 * @param keyId - Mock key ID
 * @returns Mock ASCII-armored signature
 *
 * @internal
 */
export function createMockSignature(content: string, keyId: string = 'MOCK0001'): string {
  // Create a deterministic "signature" based on content hash
  const encoder = new TextEncoder()
  const data = encoder.encode(content)

  // Simple hash for testing (not cryptographically secure)
  let hash = 0
  for (let i = 0; i < data.length; i++) {
    hash = ((hash << 5) - hash + data[i]) | 0
  }

  const mockSig = Math.abs(hash).toString(16).padStart(8, '0')

  return `-----BEGIN PGP SIGNATURE-----

iQEzBAABCAAdFiEE${keyId}FjAUGAQAAQsKAQIDBBYD
BQJh${mockSig}ACgkQ${keyId}
${mockSig}${mockSig}${mockSig}${mockSig}
${mockSig}${mockSig}${mockSig}${mockSig}
=MOCK
-----END PGP SIGNATURE-----`
}

// ============================================================================
// Certificate Formatting
// ============================================================================

/**
 * Format signed certificate for transmission.
 *
 * @description
 * Combines the certificate content with its GPG signature into the
 * format expected by the Git protocol.
 *
 * @param content - The certificate content
 * @param signature - The ASCII-armored GPG signature
 * @returns Formatted certificate with signature
 *
 * @example
 * ```typescript
 * const formatted = formatSignedCertificate(certContent, gpgSignature)
 * // Returns certificate + push-cert-end + signature
 * ```
 */
export function formatSignedCertificate(content: string, signature: string): string {
  return `${content}\n${PUSH_CERT_END}\n${signature}`
}

/**
 * Encode push certificate for pkt-line transmission.
 *
 * @description
 * Encodes a signed push certificate in pkt-line format for transmission
 * during a push operation. Each line is separately encoded.
 *
 * @param signedCertificate - The complete signed certificate
 * @returns Pkt-line encoded certificate
 *
 * @example
 * ```typescript
 * const pktLines = encodePushCertificate(signedCert)
 * // Returns: push-cert-packet + certificate-lines + signature
 * ```
 */
export function encodePushCertificate(signedCertificate: string): string {
  const lines: string[] = []

  // Start with push-cert marker
  lines.push(encodePktLine('push-cert\n') as string)

  // Encode each line of the certificate
  const certLines = signedCertificate.split('\n')
  for (const line of certLines) {
    lines.push(encodePktLine(line + '\n') as string)
  }

  // End with flush packet
  lines.push(FLUSH_PKT)

  return lines.join('')
}

// ============================================================================
// Certificate Parsing
// ============================================================================

/**
 * Parse a push certificate from raw content.
 *
 * @description
 * Parses a raw push certificate string into a structured object.
 * Extracts all header fields, commands, and the GPG signature.
 *
 * @param raw - Raw certificate content
 * @returns Parsed certificate object
 *
 * @throws {Error} If the certificate format is invalid
 *
 * @example
 * ```typescript
 * const parsed = parsePushCertificate(rawCert)
 * // parsed.version === '0.1'
 * // parsed.pusher.name === 'John Doe'
 * // parsed.commands.length === 2
 * ```
 */
export function parsePushCertificate(raw: string): ParsedPushCertificate {
  const lines = raw.split('\n')

  let version = ''
  let pusher: PusherIdentity = { name: '', email: '' }
  let pushee = ''
  let nonce = ''
  const commands: CertificateCommand[] = []
  let signature = ''
  let inSignature = false
  let inCommands = false

  // Track raw content (everything before signature)
  const contentLines: string[] = []

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]

    if (line.startsWith('-----BEGIN PGP SIGNATURE-----')) {
      inSignature = true
      signature = lines.slice(i).join('\n')
      break
    }

    if (line === PUSH_CERT_END) {
      contentLines.push(line)
      continue
    }

    contentLines.push(line)

    if (line.startsWith('certificate version ')) {
      version = line.slice('certificate version '.length)
    } else if (line.startsWith('pusher ')) {
      pusher = parsePusherLine(line.slice('pusher '.length))
    } else if (line.startsWith('pushee ')) {
      pushee = line.slice('pushee '.length)
    } else if (line.startsWith('nonce ')) {
      nonce = line.slice('nonce '.length)
      inCommands = true
    } else if (inCommands && line.trim() !== '' && !line.startsWith('-')) {
      const cmd = parseCommandLine(line)
      if (cmd) {
        commands.push(cmd)
      }
    }
  }

  if (!version) {
    throw new Error('Invalid push certificate: missing version')
  }

  if (!pusher.name || !pusher.email) {
    throw new Error('Invalid push certificate: missing or invalid pusher')
  }

  if (!nonce) {
    throw new Error('Invalid push certificate: missing nonce')
  }

  return {
    version,
    pusher,
    pushee,
    nonce,
    commands,
    signature: signature || undefined,
    rawContent: contentLines.join('\n'),
  }
}

/**
 * Parse pusher line from certificate.
 *
 * @internal
 */
function parsePusherLine(line: string): PusherIdentity {
  // Format: Name <email> timestamp timezone
  // Example: John Doe <john@example.com> 1704067200 +0000

  const emailMatch = line.match(/<([^>]+)>/)
  if (!emailMatch) {
    throw new Error('Invalid pusher format: missing email')
  }

  const email = emailMatch[1]
  const name = line.slice(0, line.indexOf('<')).trim()
  const afterEmail = line.slice(line.indexOf('>') + 1).trim()
  const parts = afterEmail.split(/\s+/)

  const timestamp = parts[0] ? parseInt(parts[0], 10) : undefined
  const timezone = parts[1] || undefined

  return { name, email, timestamp, timezone }
}

/**
 * Parse command line from certificate.
 *
 * @internal
 */
function parseCommandLine(line: string): CertificateCommand | null {
  // Format: oldSha newSha refName
  const parts = line.trim().split(/\s+/)
  if (parts.length < 3) {
    return null
  }

  const [oldSha, newSha, refName] = parts

  // Validate SHA format
  if (!/^[0-9a-f]{40}$/i.test(oldSha) || !/^[0-9a-f]{40}$/i.test(newSha)) {
    return null
  }

  return {
    oldSha: oldSha.toLowerCase(),
    newSha: newSha.toLowerCase(),
    refName,
  }
}

// ============================================================================
// Certificate Verification
// ============================================================================

/**
 * Verify push certificate signature.
 *
 * @description
 * Verifies the GPG signature on a push certificate. This checks that
 * the signature is valid and optionally that the signing key is trusted.
 *
 * @param certificate - The parsed push certificate
 * @param options - Verification options
 * @returns Promise resolving to verification result
 *
 * @example
 * ```typescript
 * const result = await verifyPushCertificate(parsed, {
 *   gpgProgram: '/usr/bin/gpg',
 *   trustedKeys: ['ABCD1234', 'EFGH5678']
 * })
 *
 * if (result.valid) {
 *   console.log(`Signed by ${result.signerName} (${result.signerEmail})`)
 * }
 * ```
 */
export async function verifyPushCertificate(
  certificate: ParsedPushCertificate,
  options: {
    gpgProgram?: string
    trustedKeys?: string[]
  } = {}
): Promise<CertificateVerificationResult> {
  if (!certificate.signature) {
    return { valid: false, error: 'Certificate has no signature' }
  }

  const gpgProgram = options.gpgProgram ?? 'gpg'

  // Check if we're in a Node.js-like environment with child_process
  if (typeof process !== 'undefined' && process.versions?.node) {
    const { spawn } = await import('child_process')
    const { writeFileSync, unlinkSync, mkdtempSync } = await import('fs')
    const { join } = await import('path')
    const { tmpdir } = await import('os')

    // Create temporary files for verification
    const tempDir = mkdtempSync(join(tmpdir(), 'pushcert-'))
    const contentFile = join(tempDir, 'content')
    const sigFile = join(tempDir, 'sig.asc')

    try {
      // Write content and signature to temp files
      writeFileSync(contentFile, certificate.rawContent)
      writeFileSync(sigFile, certificate.signature)

      return new Promise((resolve) => {
        const gpg = spawn(gpgProgram, [
          '--verify',
          '--status-fd=1',
          sigFile,
          contentFile,
        ])

        let stdout = ''
        let stderr = ''

        gpg.stdout.on('data', (data: Buffer) => {
          stdout += data.toString()
        })

        gpg.stderr.on('data', (data: Buffer) => {
          stderr += data.toString()
        })

        gpg.on('close', (code: number) => {
          // Parse GPG status output
          const result = parseGPGVerifyOutput(stdout, stderr, code === 0)

          // Check if key is in trusted list
          if (result.valid && options.trustedKeys && result.keyId) {
            result.trusted = options.trustedKeys.some(
              (k) => result.keyId!.includes(k) || result.fingerprint?.includes(k)
            )
          }

          resolve(result)
        })

        gpg.on('error', () => {
          resolve({ valid: false, error: 'Failed to spawn GPG' })
        })
      })
    } finally {
      // Cleanup temp files
      try {
        unlinkSync(contentFile)
        unlinkSync(sigFile)
        unlinkSync(tempDir)
      } catch {
        // Ignore cleanup errors
      }
    }
  }

  return { valid: false, error: 'GPG verification requires Node.js environment' }
}

/**
 * Parse GPG verify command output.
 *
 * @internal
 */
function parseGPGVerifyOutput(
  stdout: string,
  stderr: string,
  success: boolean
): CertificateVerificationResult {
  const output = stdout + '\n' + stderr

  // Extract key ID from VALIDSIG or GOODSIG
  const validSigMatch = output.match(/\[GNUPG:\] VALIDSIG\s+(\S+)/)
  const goodSigMatch = output.match(/\[GNUPG:\] GOODSIG\s+(\S+)\s+(.*)/)

  if (success && (validSigMatch || goodSigMatch)) {
    const fingerprint = validSigMatch ? validSigMatch[1] : undefined
    const keyId = goodSigMatch ? goodSigMatch[1] : fingerprint?.slice(-16)

    // Parse signer info from GOODSIG
    let signerName: string | undefined
    let signerEmail: string | undefined

    if (goodSigMatch && goodSigMatch[2]) {
      const signerInfo = goodSigMatch[2]
      const emailMatch = signerInfo.match(/<([^>]+)>/)
      if (emailMatch) {
        signerEmail = emailMatch[1]
        signerName = signerInfo.slice(0, signerInfo.indexOf('<')).trim()
      } else {
        signerName = signerInfo
      }
    }

    return {
      valid: true,
      keyId,
      fingerprint,
      signerName,
      signerEmail,
    }
  }

  // Check for specific errors
  if (output.includes('NO_PUBKEY') || output.includes('No public key')) {
    const noKeyMatch = output.match(/NO_PUBKEY\s+(\S+)/)
    return {
      valid: false,
      error: 'Public key not found',
      keyId: noKeyMatch ? noKeyMatch[1] : undefined,
    }
  }

  if (output.includes('BADSIG')) {
    const badSigMatch = output.match(/BADSIG\s+(\S+)/)
    return {
      valid: false,
      error: 'Bad signature',
      keyId: badSigMatch ? badSigMatch[1] : undefined,
    }
  }

  if (output.includes('EXPSIG')) {
    return { valid: false, error: 'Signature expired' }
  }

  if (output.includes('EXPKEYSIG')) {
    return { valid: false, error: 'Signing key expired' }
  }

  return { valid: false, error: 'Signature verification failed' }
}

/**
 * Verify push certificate nonce matches expected value.
 *
 * @description
 * Checks that the nonce in a push certificate matches the expected
 * server-generated nonce. This prevents replay attacks.
 *
 * @param certificate - The parsed push certificate
 * @param expectedNonce - The expected nonce value
 * @returns true if nonces match
 *
 * @example
 * ```typescript
 * if (!verifyCertificateNonce(parsed, serverNonce)) {
 *   throw new Error('Nonce mismatch - possible replay attack')
 * }
 * ```
 */
export function verifyCertificateNonce(
  certificate: ParsedPushCertificate,
  expectedNonce: string
): boolean {
  return certificate.nonce === expectedNonce
}

/**
 * Verify push certificate commands match request.
 *
 * @description
 * Checks that the commands in the push certificate match the actual
 * push commands. This prevents attackers from tampering with push
 * operations.
 *
 * @param certificate - The parsed push certificate
 * @param commands - The actual push commands
 * @returns true if commands match
 *
 * @example
 * ```typescript
 * if (!verifyCertificateCommands(parsed, actualCommands)) {
 *   throw new Error('Certificate commands do not match push request')
 * }
 * ```
 */
export function verifyCertificateCommands(
  certificate: ParsedPushCertificate,
  commands: CertificateCommand[]
): boolean {
  if (certificate.commands.length !== commands.length) {
    return false
  }

  for (let i = 0; i < commands.length; i++) {
    const certCmd = certificate.commands[i]
    const actualCmd = commands[i]

    if (
      certCmd.oldSha.toLowerCase() !== actualCmd.oldSha.toLowerCase() ||
      certCmd.newSha.toLowerCase() !== actualCmd.newSha.toLowerCase() ||
      certCmd.refName !== actualCmd.refName
    ) {
      return false
    }
  }

  return true
}

// ============================================================================
// Configuration
// ============================================================================

/**
 * Push signing mode.
 *
 * @description
 * Determines when to sign pushes:
 * - `false`: Never sign pushes
 * - `true`: Always sign pushes
 * - `if-asked`: Sign only when server requests it (default)
 */
export type PushGpgSign = boolean | 'if-asked'

/**
 * Get push signing mode from config.
 *
 * @description
 * Parses the push.gpgSign configuration value into a PushGpgSign type.
 *
 * @param value - Configuration value
 * @returns Parsed signing mode
 *
 * @example
 * ```typescript
 * const mode = parsePushGpgSign('true')     // true
 * const mode = parsePushGpgSign('false')    // false
 * const mode = parsePushGpgSign('if-asked') // 'if-asked'
 * ```
 */
export function parsePushGpgSign(value: string | boolean | undefined): PushGpgSign {
  if (value === undefined) {
    return 'if-asked'
  }

  if (typeof value === 'boolean') {
    return value
  }

  const normalized = value.toLowerCase().trim()

  if (normalized === 'true' || normalized === 'yes' || normalized === '1') {
    return true
  }

  if (normalized === 'false' || normalized === 'no' || normalized === '0') {
    return false
  }

  if (normalized === 'if-asked') {
    return 'if-asked'
  }

  return 'if-asked'
}

/**
 * Check if push should be signed.
 *
 * @description
 * Determines if a push operation should be signed based on the
 * configuration and server capabilities.
 *
 * @param mode - Push signing mode from config
 * @param serverRequestsSign - Whether server advertises push-cert capability
 * @returns true if push should be signed
 *
 * @example
 * ```typescript
 * if (shouldSignPush(config.pushGpgSign, serverCapabilities.pushCert)) {
 *   // Generate and sign certificate
 * }
 * ```
 */
export function shouldSignPush(mode: PushGpgSign, serverRequestsSign: boolean): boolean {
  if (mode === true) {
    return true
  }

  if (mode === false) {
    return false
  }

  // mode === 'if-asked'
  return serverRequestsSign
}

// ============================================================================
// Server-side Functions
// ============================================================================

/**
 * Build push-cert capability string for advertisement.
 *
 * @description
 * Builds the capability string for advertising push certificate support
 * during ref advertisement.
 *
 * @param nonce - The nonce to include in the capability
 * @returns Capability string (e.g., 'push-cert=abc123')
 *
 * @example
 * ```typescript
 * const nonce = generateNonce()
 * const capString = buildPushCertCapability(nonce.nonce)
 * // 'push-cert=1a2b3c.abc123def456...'
 * ```
 */
export function buildPushCertCapability(nonce: string): string {
  return `push-cert=${nonce}`
}

/**
 * Process push certificate in receive-pack.
 *
 * @description
 * Processes and validates a push certificate during a receive-pack
 * operation. This is used on the server side to verify signed pushes.
 *
 * @param rawCertificate - Raw certificate data
 * @param expectedNonce - The nonce that was advertised
 * @param actualCommands - The actual push commands received
 * @param options - Verification options
 * @returns Verification result
 *
 * @example
 * ```typescript
 * const result = await processPushCertificate(
 *   certData,
 *   advertisedNonce,
 *   receivedCommands,
 *   { trustedKeys: ['ABCD1234'] }
 * )
 *
 * if (!result.valid) {
 *   rejectPush('Certificate verification failed: ' + result.error)
 * }
 * ```
 */
export async function processPushCertificate(
  rawCertificate: string,
  expectedNonce: string,
  actualCommands: CertificateCommand[],
  options: {
    gpgProgram?: string
    trustedKeys?: string[]
    requireTrustedKey?: boolean
  } = {}
): Promise<CertificateVerificationResult & { nonceValid: boolean; commandsValid: boolean }> {
  // Parse certificate
  let parsed: ParsedPushCertificate
  try {
    parsed = parsePushCertificate(rawCertificate)
  } catch (err) {
    return {
      valid: false,
      error: `Failed to parse certificate: ${err instanceof Error ? err.message : 'unknown error'}`,
      nonceValid: false,
      commandsValid: false,
    }
  }

  // Verify nonce
  const nonceValid = verifyCertificateNonce(parsed, expectedNonce)
  if (!nonceValid) {
    return {
      valid: false,
      error: 'Nonce mismatch',
      nonceValid: false,
      commandsValid: false,
    }
  }

  // Verify commands
  const commandsValid = verifyCertificateCommands(parsed, actualCommands)
  if (!commandsValid) {
    return {
      valid: false,
      error: 'Commands do not match certificate',
      nonceValid: true,
      commandsValid: false,
    }
  }

  // Verify GPG signature
  const verifyResult = await verifyPushCertificate(parsed, {
    gpgProgram: options.gpgProgram,
    trustedKeys: options.trustedKeys,
  })

  // Check if trusted key is required
  if (verifyResult.valid && options.requireTrustedKey && !verifyResult.trusted) {
    return {
      ...verifyResult,
      valid: false,
      error: 'Signing key is not in trusted list',
      nonceValid: true,
      commandsValid: true,
    }
  }

  return {
    ...verifyResult,
    nonceValid: true,
    commandsValid: true,
  }
}
