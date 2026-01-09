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
/**
 * Push certificate protocol version.
 *
 * @description
 * The current push certificate format version. This is included in the
 * certificate header to allow for future format changes.
 */
export declare const PUSH_CERT_VERSION = "0.1";
/**
 * Certificate end marker.
 *
 * @description
 * This marker indicates the end of the certificate content before the
 * GPG signature begins.
 */
export declare const PUSH_CERT_END = "push-cert-end";
/**
 * Zero SHA - used for ref creation and deletion.
 */
export declare const ZERO_SHA: string;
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
    name: string;
    /** The pusher's email address */
    email: string;
    /** Unix timestamp of the push (defaults to current time) */
    timestamp?: number;
    /** Timezone offset (e.g., '+0000', '-0500') */
    timezone?: string;
}
/**
 * Ref update command for certificate.
 *
 * @description
 * A single ref update to be included in the push certificate.
 */
export interface CertificateCommand {
    /** Old SHA (ZERO_SHA for create) */
    oldSha: string;
    /** New SHA (ZERO_SHA for delete) */
    newSha: string;
    /** Full ref name (e.g., 'refs/heads/main') */
    refName: string;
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
    pusher: PusherIdentity;
    /** Repository URL being pushed to */
    pushee: string;
    /** Server-provided nonce for replay protection */
    nonce: string;
    /** Ref update commands */
    commands: CertificateCommand[];
}
/**
 * GPG signing options.
 *
 * @description
 * Options for signing the push certificate with GPG.
 */
export interface GPGSigningOptions {
    /** GPG key ID to use for signing */
    keyId?: string;
    /** Path to GPG program (defaults to 'gpg') */
    gpgProgram?: string;
    /** Additional GPG arguments */
    gpgArgs?: string[];
    /** Use GPG agent for passphrase */
    useAgent?: boolean;
}
/**
 * Parsed push certificate.
 *
 * @description
 * A parsed push certificate containing all extracted fields.
 */
export interface ParsedPushCertificate {
    /** Certificate version */
    version: string;
    /** Pusher identity */
    pusher: PusherIdentity;
    /** Repository URL */
    pushee: string;
    /** Server nonce */
    nonce: string;
    /** Ref update commands */
    commands: CertificateCommand[];
    /** GPG signature (ASCII-armored) */
    signature?: string;
    /** Raw certificate content (for verification) */
    rawContent: string;
}
/**
 * Certificate verification result.
 *
 * @description
 * Result of verifying a push certificate's GPG signature.
 */
export interface CertificateVerificationResult {
    /** Whether the signature is valid */
    valid: boolean;
    /** Key ID used for signing */
    keyId?: string;
    /** Signer's name from the key */
    signerName?: string;
    /** Signer's email from the key */
    signerEmail?: string;
    /** Error message if verification failed */
    error?: string;
    /** Whether the key is trusted */
    trusted?: boolean;
    /** Key fingerprint */
    fingerprint?: string;
}
/**
 * Push certificate nonce.
 *
 * @description
 * Server-generated nonce for push certificate requests.
 */
export interface PushCertNonce {
    /** The nonce value */
    nonce: string;
    /** Timestamp when nonce was generated */
    timestamp: number;
    /** Nonce expiration time in seconds */
    expiresIn: number;
}
/**
 * Push certificate capability options.
 *
 * @description
 * Options for the push-cert capability advertisement.
 */
export interface PushCertCapabilityOptions {
    /** Require signed pushes */
    required?: boolean;
    /** Nonce seed for generation */
    nonceSeed?: string;
    /** Allowed signing key IDs */
    allowedKeys?: string[];
}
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
export declare function generatePushCertificate(options: PushCertificateOptions): string;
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
export declare function generateNonce(seed?: string, expiresIn?: number): PushCertNonce;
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
export declare function verifyNonce(nonce: string, maxAge?: number): boolean;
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
export declare function signPushCertificate(content: string, options?: GPGSigningOptions): Promise<string>;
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
export declare function createMockSignature(content: string, keyId?: string): string;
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
export declare function formatSignedCertificate(content: string, signature: string): string;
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
export declare function encodePushCertificate(signedCertificate: string): string;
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
export declare function parsePushCertificate(raw: string): ParsedPushCertificate;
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
export declare function verifyPushCertificate(certificate: ParsedPushCertificate, options?: {
    gpgProgram?: string;
    trustedKeys?: string[];
}): Promise<CertificateVerificationResult>;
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
export declare function verifyCertificateNonce(certificate: ParsedPushCertificate, expectedNonce: string): boolean;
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
export declare function verifyCertificateCommands(certificate: ParsedPushCertificate, commands: CertificateCommand[]): boolean;
/**
 * Push signing mode.
 *
 * @description
 * Determines when to sign pushes:
 * - `false`: Never sign pushes
 * - `true`: Always sign pushes
 * - `if-asked`: Sign only when server requests it (default)
 */
export type PushGpgSign = boolean | 'if-asked';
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
export declare function parsePushGpgSign(value: string | boolean | undefined): PushGpgSign;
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
export declare function shouldSignPush(mode: PushGpgSign, serverRequestsSign: boolean): boolean;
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
export declare function buildPushCertCapability(nonce: string): string;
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
export declare function processPushCertificate(rawCertificate: string, expectedNonce: string, actualCommands: CertificateCommand[], options?: {
    gpgProgram?: string;
    trustedKeys?: string[];
    requireTrustedKey?: boolean;
}): Promise<CertificateVerificationResult & {
    nonceValid: boolean;
    commandsValid: boolean;
}>;
//# sourceMappingURL=push-certificate.d.ts.map