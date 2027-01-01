/**
 * @fileoverview Git SSH Protocol Implementation
 *
 * This module implements SSH transport layer handling for Git operations in
 * Cloudflare Workers. Due to WebCrypto limitations, this is a partial
 * implementation that provides:
 *
 * - SSH packet framing and parsing
 * - Key exchange message formatting
 * - Channel multiplexing for git operations
 * - Integration hooks for upload-pack and receive-pack
 *
 * ## Limitations
 *
 * Full SSH implementation requires cryptographic operations that WebCrypto
 * does not fully support:
 *
 * - **Diffie-Hellman key exchange**: WebCrypto supports ECDH but not classic DH
 * - **Curve25519**: Not supported in WebCrypto (Ed25519 only for signing)
 * - **ChaCha20-Poly1305**: Not available in WebCrypto
 *
 * For production use, consider:
 * - Using a WebAssembly-based crypto library (e.g., libsodium-wasm)
 * - Proxying SSH through an external service
 * - Using HTTP/HTTPS transport instead
 *
 * ## Protocol Overview
 *
 * SSH Git transport works as follows:
 * 1. Client connects and initiates key exchange
 * 2. Server and client negotiate encryption algorithms
 * 3. Key exchange establishes session keys
 * 4. Client requests a channel for git-upload-pack or git-receive-pack
 * 5. Git protocol runs over the encrypted channel
 *
 * @module wire/ssh-protocol
 *
 * @see {@link https://datatracker.ietf.org/doc/html/rfc4253} SSH Transport Layer
 * @see {@link https://datatracker.ietf.org/doc/html/rfc4254} SSH Connection Protocol
 * @see {@link https://git-scm.com/book/en/v2/Git-Internals-Transfer-Protocols} Git Transfer Protocols
 *
 * @example
 * ```typescript
 * import {
 *   parseSSHPacket,
 *   formatSSHPacket,
 *   SSHConnection,
 *   SSHMessageType,
 * } from './wire/ssh-protocol'
 *
 * // Parse incoming SSH packet
 * const packet = parseSSHPacket(data)
 * if (packet.messageType === SSHMessageType.KEXINIT) {
 *   // Handle key exchange init
 * }
 *
 * // Format outgoing packet
 * const response = formatSSHPacket(SSHMessageType.KEXINIT, payload)
 * ```
 */

// ============================================================================
// Constants
// ============================================================================

/** Text encoder for string to bytes conversion */
const encoder = new TextEncoder()

/** Text decoder for bytes to string conversion */
const decoder = new TextDecoder()

/** SSH protocol version string */
export const SSH_VERSION_STRING = 'SSH-2.0-GitX_1.0'

/** SSH packet header size (4 bytes length + 1 byte padding length) */
export const SSH_PACKET_HEADER_SIZE = 5

/** Minimum SSH packet size (including header) */
export const SSH_MIN_PACKET_SIZE = 16

/** Maximum SSH packet size (per RFC 4253) */
export const SSH_MAX_PACKET_SIZE = 35000

/** SSH protocol identification line max length */
export const SSH_MAX_VERSION_LINE_LENGTH = 255

/**
 * SSH message type codes (RFC 4253, RFC 4254).
 *
 * @description
 * These are the standard SSH protocol message types used during
 * connection establishment, key exchange, and channel operations.
 */
export const SSHMessageType = {
  // Transport layer protocol (1-49)
  DISCONNECT: 1,
  IGNORE: 2,
  UNIMPLEMENTED: 3,
  DEBUG: 4,
  SERVICE_REQUEST: 5,
  SERVICE_ACCEPT: 6,

  // Key exchange (20-29)
  KEXINIT: 20,
  NEWKEYS: 21,

  // Key exchange method specific (30-49)
  KEX_DH_GEX_REQUEST_OLD: 30,
  KEX_DH_GEX_GROUP: 31,
  KEX_DH_GEX_INIT: 32,
  KEX_DH_GEX_REPLY: 33,
  KEX_DH_GEX_REQUEST: 34,

  KEX_ECDH_INIT: 30,
  KEX_ECDH_REPLY: 31,

  // User authentication (50-79)
  USERAUTH_REQUEST: 50,
  USERAUTH_FAILURE: 51,
  USERAUTH_SUCCESS: 52,
  USERAUTH_BANNER: 53,
  USERAUTH_PK_OK: 60,

  // Connection protocol (80-127)
  GLOBAL_REQUEST: 80,
  REQUEST_SUCCESS: 81,
  REQUEST_FAILURE: 82,
  CHANNEL_OPEN: 90,
  CHANNEL_OPEN_CONFIRMATION: 91,
  CHANNEL_OPEN_FAILURE: 92,
  CHANNEL_WINDOW_ADJUST: 93,
  CHANNEL_DATA: 94,
  CHANNEL_EXTENDED_DATA: 95,
  CHANNEL_EOF: 96,
  CHANNEL_CLOSE: 97,
  CHANNEL_REQUEST: 98,
  CHANNEL_SUCCESS: 99,
  CHANNEL_FAILURE: 100,
} as const

export type SSHMessageTypeValue = (typeof SSHMessageType)[keyof typeof SSHMessageType]

/**
 * SSH disconnect reason codes (RFC 4253).
 */
export const SSHDisconnectReason = {
  HOST_NOT_ALLOWED_TO_CONNECT: 1,
  PROTOCOL_ERROR: 2,
  KEY_EXCHANGE_FAILED: 3,
  RESERVED: 4,
  MAC_ERROR: 5,
  COMPRESSION_ERROR: 6,
  SERVICE_NOT_AVAILABLE: 7,
  PROTOCOL_VERSION_NOT_SUPPORTED: 8,
  HOST_KEY_NOT_VERIFIABLE: 9,
  CONNECTION_LOST: 10,
  BY_APPLICATION: 11,
  TOO_MANY_CONNECTIONS: 12,
  AUTH_CANCELLED_BY_USER: 13,
  NO_MORE_AUTH_METHODS_AVAILABLE: 14,
  ILLEGAL_USER_NAME: 15,
} as const

export type SSHDisconnectReasonValue = (typeof SSHDisconnectReason)[keyof typeof SSHDisconnectReason]

/**
 * SSH channel open failure reason codes (RFC 4254).
 */
export const SSHChannelOpenFailure = {
  ADMINISTRATIVELY_PROHIBITED: 1,
  CONNECT_FAILED: 2,
  UNKNOWN_CHANNEL_TYPE: 3,
  RESOURCE_SHORTAGE: 4,
} as const

// ============================================================================
// Types and Interfaces
// ============================================================================

/**
 * Supported SSH key exchange algorithms.
 *
 * @description
 * Note: Full implementation requires crypto operations not available in WebCrypto.
 * - curve25519-sha256: Requires Curve25519 (not in WebCrypto)
 * - ecdh-sha2-nistp256/384/521: Supported via WebCrypto ECDH
 * - diffie-hellman-group*: Classic DH not fully supported in WebCrypto
 */
export type SSHKeyExchangeAlgorithm =
  | 'curve25519-sha256'
  | 'curve25519-sha256@libssh.org'
  | 'ecdh-sha2-nistp256'
  | 'ecdh-sha2-nistp384'
  | 'ecdh-sha2-nistp521'
  | 'diffie-hellman-group14-sha256'
  | 'diffie-hellman-group16-sha512'

/**
 * Supported SSH host key algorithms.
 */
export type SSHHostKeyAlgorithm =
  | 'ssh-ed25519'
  | 'ecdsa-sha2-nistp256'
  | 'ecdsa-sha2-nistp384'
  | 'ecdsa-sha2-nistp521'
  | 'rsa-sha2-256'
  | 'rsa-sha2-512'
  | 'ssh-rsa'

/**
 * Supported SSH encryption algorithms.
 *
 * @description
 * Note: chacha20-poly1305 is not available in WebCrypto.
 * AES-GCM modes are supported via WebCrypto.
 */
export type SSHEncryptionAlgorithm =
  | 'chacha20-poly1305@openssh.com'
  | 'aes256-gcm@openssh.com'
  | 'aes128-gcm@openssh.com'
  | 'aes256-ctr'
  | 'aes192-ctr'
  | 'aes128-ctr'

/**
 * Supported SSH MAC algorithms.
 */
export type SSHMACAlgorithm =
  | 'hmac-sha2-256-etm@openssh.com'
  | 'hmac-sha2-512-etm@openssh.com'
  | 'hmac-sha2-256'
  | 'hmac-sha2-512'

/**
 * Supported SSH compression algorithms.
 */
export type SSHCompressionAlgorithm = 'none' | 'zlib' | 'zlib@openssh.com'

/**
 * SSH key exchange initialization data.
 */
export interface SSHKexInit {
  /** Random cookie (16 bytes) for protection against replay attacks */
  cookie: Uint8Array
  /** Key exchange algorithms in preference order */
  kexAlgorithms: string[]
  /** Server host key algorithms */
  serverHostKeyAlgorithms: string[]
  /** Encryption algorithms client to server */
  encryptionAlgorithmsClientToServer: string[]
  /** Encryption algorithms server to client */
  encryptionAlgorithmsServerToClient: string[]
  /** MAC algorithms client to server */
  macAlgorithmsClientToServer: string[]
  /** MAC algorithms server to client */
  macAlgorithmsServerToClient: string[]
  /** Compression algorithms client to server */
  compressionAlgorithmsClientToServer: string[]
  /** Compression algorithms server to client */
  compressionAlgorithmsServerToClient: string[]
  /** Languages client to server (usually empty) */
  languagesClientToServer: string[]
  /** Languages server to client (usually empty) */
  languagesServerToClient: string[]
  /** First KEX packet follows flag */
  firstKexPacketFollows: boolean
  /** Reserved (0) */
  reserved: number
}

/**
 * Parsed SSH packet.
 */
export interface SSHPacket {
  /** Total packet length (excluding length field itself) */
  packetLength: number
  /** Padding length */
  paddingLength: number
  /** Message type */
  messageType: SSHMessageTypeValue
  /** Payload data (excluding message type) */
  payload: Uint8Array
  /** Padding bytes */
  padding: Uint8Array
  /** MAC (if encrypted, otherwise empty) */
  mac: Uint8Array
}

/**
 * SSH channel state.
 */
export interface SSHChannel {
  /** Local channel number */
  localId: number
  /** Remote channel number */
  remoteId: number
  /** Channel type (e.g., 'session') */
  type: string
  /** Initial window size */
  initialWindowSize: number
  /** Current window size */
  windowSize: number
  /** Maximum packet size */
  maxPacketSize: number
  /** Whether channel is open */
  isOpen: boolean
  /** Whether EOF has been sent */
  eofSent: boolean
  /** Whether EOF has been received */
  eofReceived: boolean
}

/**
 * SSH connection state.
 */
export type SSHConnectionState =
  | 'initial'
  | 'version_exchange'
  | 'kex_init'
  | 'kex_dh'
  | 'newkeys'
  | 'service_request'
  | 'userauth'
  | 'authenticated'
  | 'channel_open'
  | 'established'
  | 'closed'

/**
 * SSH authentication method.
 */
export type SSHAuthMethod = 'none' | 'publickey' | 'password' | 'keyboard-interactive'

/**
 * SSH public key for authentication.
 */
export interface SSHPublicKey {
  /** Key algorithm (e.g., 'ssh-ed25519', 'ssh-rsa') */
  algorithm: SSHHostKeyAlgorithm
  /** Raw key data */
  keyData: Uint8Array
  /** Optional comment/identifier */
  comment?: string
}

/**
 * SSH authentication request.
 */
export interface SSHAuthRequest {
  /** Username */
  username: string
  /** Service name (usually 'ssh-connection') */
  serviceName: string
  /** Authentication method */
  method: SSHAuthMethod
  /** For publickey auth: the public key */
  publicKey?: SSHPublicKey
  /** For publickey auth: signature (if not just probing) */
  signature?: Uint8Array
  /** For password auth: the password */
  password?: string
}

/**
 * Git SSH command request.
 */
export interface GitSSHCommand {
  /** Command: 'git-upload-pack' or 'git-receive-pack' */
  command: 'git-upload-pack' | 'git-receive-pack'
  /** Repository path */
  repository: string
}

/**
 * SSH connection handler callbacks.
 */
export interface SSHConnectionCallbacks {
  /** Called to verify host key */
  verifyHostKey?: (key: SSHPublicKey) => Promise<boolean>
  /** Called to authenticate user */
  authenticateUser?: (request: SSHAuthRequest) => Promise<boolean>
  /** Called when a git command is requested */
  handleGitCommand?: (
    command: GitSSHCommand,
    channel: SSHChannel
  ) => Promise<AsyncIterable<Uint8Array>>
  /** Called on connection close */
  onClose?: (reason: SSHDisconnectReasonValue, message: string) => void
  /** Called on error */
  onError?: (error: Error) => void
}

// ============================================================================
// Utility Functions
// ============================================================================

/**
 * Read a uint32 from a buffer in big-endian format.
 *
 * @param buffer - Source buffer
 * @param offset - Byte offset
 * @returns The uint32 value
 */
export function readUint32BE(buffer: Uint8Array, offset: number): number {
  return (
    ((buffer[offset] ?? 0) << 24) |
    ((buffer[offset + 1] ?? 0) << 16) |
    ((buffer[offset + 2] ?? 0) << 8) |
    (buffer[offset + 3] ?? 0)
  ) >>> 0
}

/**
 * Write a uint32 to a buffer in big-endian format.
 *
 * @param buffer - Target buffer
 * @param offset - Byte offset
 * @param value - Value to write
 */
export function writeUint32BE(buffer: Uint8Array, offset: number, value: number): void {
  buffer[offset] = (value >>> 24) & 0xff
  buffer[offset + 1] = (value >>> 16) & 0xff
  buffer[offset + 2] = (value >>> 8) & 0xff
  buffer[offset + 3] = value & 0xff
}

/**
 * Read an SSH string from a buffer.
 *
 * SSH strings are length-prefixed with a uint32 length.
 *
 * @param buffer - Source buffer
 * @param offset - Starting offset
 * @returns Tuple of [string value, bytes consumed]
 */
export function readSSHString(buffer: Uint8Array, offset: number): [Uint8Array, number] {
  if (offset + 4 > buffer.length) {
    throw new Error('Buffer too short for SSH string length')
  }

  const length = readUint32BE(buffer, offset)
  if (offset + 4 + length > buffer.length) {
    throw new Error('Buffer too short for SSH string data')
  }

  const data = buffer.slice(offset + 4, offset + 4 + length)
  return [data, 4 + length]
}

/**
 * Read an SSH string as UTF-8 text.
 *
 * @param buffer - Source buffer
 * @param offset - Starting offset
 * @returns Tuple of [string text, bytes consumed]
 */
export function readSSHStringAsText(buffer: Uint8Array, offset: number): [string, number] {
  const [data, consumed] = readSSHString(buffer, offset)
  return [decoder.decode(data), consumed]
}

/**
 * Write an SSH string to a buffer.
 *
 * @param data - String data as Uint8Array
 * @returns Formatted SSH string (length-prefixed)
 */
export function writeSSHString(data: Uint8Array): Uint8Array {
  const result = new Uint8Array(4 + data.length)
  writeUint32BE(result, 0, data.length)
  result.set(data, 4)
  return result
}

/**
 * Write a text string as SSH string format.
 *
 * @param text - Text to encode
 * @returns Formatted SSH string
 */
export function writeSSHTextString(text: string): Uint8Array {
  return writeSSHString(encoder.encode(text))
}

/**
 * Read an SSH name-list (comma-separated names).
 *
 * @param buffer - Source buffer
 * @param offset - Starting offset
 * @returns Tuple of [name array, bytes consumed]
 */
export function readSSHNameList(buffer: Uint8Array, offset: number): [string[], number] {
  const [text, consumed] = readSSHStringAsText(buffer, offset)
  if (text === '') {
    return [[], consumed]
  }
  return [text.split(','), consumed]
}

/**
 * Write an SSH name-list.
 *
 * @param names - Array of names
 * @returns Formatted SSH name-list string
 */
export function writeSSHNameList(names: string[]): Uint8Array {
  return writeSSHTextString(names.join(','))
}

/**
 * Concatenate multiple Uint8Arrays.
 *
 * @param arrays - Arrays to concatenate
 * @returns Combined array
 */
export function concatBytes(...arrays: Uint8Array[]): Uint8Array {
  const totalLength = arrays.reduce((sum, arr) => sum + arr.length, 0)
  const result = new Uint8Array(totalLength)
  let offset = 0
  for (const arr of arrays) {
    result.set(arr, offset)
    offset += arr.length
  }
  return result
}

/**
 * Generate random bytes using WebCrypto.
 *
 * @param length - Number of bytes
 * @returns Random bytes
 */
export function randomBytes(length: number): Uint8Array {
  const bytes = new Uint8Array(length)
  crypto.getRandomValues(bytes)
  return bytes
}

// ============================================================================
// Packet Parsing
// ============================================================================

/**
 * Parse SSH protocol version string.
 *
 * @description
 * Parses the initial SSH identification string in format:
 * SSH-protoversion-softwareversion[ comments]
 *
 * @param data - Raw data containing version string
 * @returns Parsed version info or null if incomplete
 *
 * @example
 * ```typescript
 * const result = parseSSHVersionString(encoder.encode('SSH-2.0-OpenSSH_8.9\r\n'))
 * // result = {
 * //   protocolVersion: '2.0',
 * //   softwareVersion: 'OpenSSH_8.9',
 * //   comments: undefined,
 * //   bytesConsumed: 22
 * // }
 * ```
 */
export function parseSSHVersionString(data: Uint8Array): {
  protocolVersion: string
  softwareVersion: string
  comments?: string
  bytesConsumed: number
} | null {
  // Find line ending (\r\n or \n)
  let lineEnd = -1
  for (let i = 0; i < data.length - 1; i++) {
    if (data[i] === 0x0d && data[i + 1] === 0x0a) {
      lineEnd = i
      break
    }
  }
  // Also check for just \n (some clients)
  if (lineEnd === -1) {
    for (let i = 0; i < data.length; i++) {
      if (data[i] === 0x0a) {
        lineEnd = i
        break
      }
    }
  }

  if (lineEnd === -1) {
    // Check for max line length
    if (data.length > SSH_MAX_VERSION_LINE_LENGTH) {
      throw new Error('SSH version string too long')
    }
    return null // Incomplete
  }

  const line = decoder.decode(data.slice(0, lineEnd))
  const bytesConsumed = lineEnd + (data[lineEnd] === 0x0d ? 2 : 1)

  // Parse SSH-protoversion-softwareversion[ comments]
  if (!line.startsWith('SSH-')) {
    throw new Error('Invalid SSH version string: must start with SSH-')
  }

  const parts = line.slice(4).split('-')
  if (parts.length < 2) {
    throw new Error('Invalid SSH version string format')
  }

  const protocolVersion = parts[0] ?? ''
  let rest = parts.slice(1).join('-')

  // Check for comments (space-separated)
  let softwareVersion: string
  let comments: string | undefined

  const spaceIndex = rest.indexOf(' ')
  if (spaceIndex !== -1) {
    softwareVersion = rest.slice(0, spaceIndex)
    comments = rest.slice(spaceIndex + 1)
  } else {
    softwareVersion = rest
  }

  // Validate protocol version
  if (!protocolVersion.startsWith('2.')) {
    throw new Error(`Unsupported SSH protocol version: ${protocolVersion}`)
  }

  const result: {
    protocolVersion: string
    softwareVersion: string
    comments?: string
    bytesConsumed: number
  } = {
    protocolVersion,
    softwareVersion,
    bytesConsumed,
  }

  if (comments !== undefined) {
    result.comments = comments
  }

  return result
}

/**
 * Format SSH version string for sending.
 *
 * @param softwareVersion - Software version identifier
 * @param comments - Optional comments
 * @returns Formatted version line with CRLF
 */
export function formatSSHVersionString(softwareVersion: string, comments?: string): Uint8Array {
  let line = `SSH-2.0-${softwareVersion}`
  if (comments) {
    line += ` ${comments}`
  }
  line += '\r\n'
  return encoder.encode(line)
}

/**
 * Parse an SSH binary packet.
 *
 * @description
 * SSH packets have the following format:
 * - uint32 packet_length
 * - byte padding_length
 * - byte[n1] payload (n1 = packet_length - padding_length - 1)
 * - byte[n2] random_padding (n2 = padding_length)
 * - byte[m] mac (if encryption, m depends on MAC algorithm)
 *
 * @param data - Raw packet data
 * @param macLength - MAC length (0 if unencrypted)
 * @returns Parsed packet or null if incomplete
 */
export function parseSSHPacket(data: Uint8Array, macLength: number = 0): SSHPacket | null {
  // Need at least 4 bytes for packet length
  if (data.length < 4) {
    return null
  }

  const packetLength = readUint32BE(data, 0)

  // Validate packet length
  if (packetLength < 8) {
    throw new Error(`Invalid SSH packet length: ${packetLength} (too small)`)
  }
  if (packetLength > SSH_MAX_PACKET_SIZE) {
    throw new Error(`Invalid SSH packet length: ${packetLength} (too large)`)
  }

  // Total bytes needed: 4 (length field) + packetLength + macLength
  const totalNeeded = 4 + packetLength + macLength
  if (data.length < totalNeeded) {
    return null // Incomplete
  }

  const paddingLength = data[4] ?? 0
  if (paddingLength < 4) {
    throw new Error(`Invalid padding length: ${paddingLength}`)
  }

  const payloadLength = packetLength - paddingLength - 1
  if (payloadLength < 1) {
    throw new Error('Payload too small (no message type)')
  }

  const messageType = data[5] as SSHMessageTypeValue
  const payload = data.slice(6, 6 + payloadLength - 1)
  const padding = data.slice(6 + payloadLength - 1, 6 + payloadLength - 1 + paddingLength)
  const mac = macLength > 0 ? data.slice(4 + packetLength, 4 + packetLength + macLength) : new Uint8Array(0)

  return {
    packetLength,
    paddingLength,
    messageType,
    payload,
    padding,
    mac,
  }
}

/**
 * Format an SSH packet for sending.
 *
 * @description
 * Creates a properly formatted SSH packet with correct padding.
 * Does NOT include MAC - that should be added by the encryption layer.
 *
 * @param messageType - SSH message type
 * @param payload - Message payload (without message type byte)
 * @param blockSize - Cipher block size for padding (default 8)
 * @returns Formatted packet
 */
export function formatSSHPacket(
  messageType: SSHMessageTypeValue,
  payload: Uint8Array,
  blockSize: number = 8
): Uint8Array {
  // Calculate padding: minimum 4, must align to block size
  const unpadded = 5 + 1 + payload.length // packet_length field (4) + padding_length (1) + message_type (1) + payload
  const paddingNeeded = blockSize - (unpadded % blockSize)
  const paddingLength = paddingNeeded < 4 ? paddingNeeded + blockSize : paddingNeeded

  const packetLength = 1 + 1 + payload.length + paddingLength // padding_length + message_type + payload + padding

  const packet = new Uint8Array(4 + packetLength)

  // Write packet length
  writeUint32BE(packet, 0, packetLength)

  // Write padding length
  packet[4] = paddingLength

  // Write message type
  packet[5] = messageType

  // Write payload
  packet.set(payload, 6)

  // Write random padding
  const padding = randomBytes(paddingLength)
  packet.set(padding, 6 + payload.length)

  return packet
}

/**
 * Get the total bytes consumed by an SSH packet.
 *
 * @param packet - Parsed packet
 * @param macLength - MAC length
 * @returns Total bytes
 */
export function getSSHPacketTotalLength(packet: SSHPacket, macLength: number = 0): number {
  return 4 + packet.packetLength + macLength
}

// ============================================================================
// Key Exchange
// ============================================================================

/**
 * Parse SSH_MSG_KEXINIT message.
 *
 * @param payload - KEXINIT payload (after message type)
 * @returns Parsed key exchange init data
 */
export function parseKexInit(payload: Uint8Array): SSHKexInit {
  let offset = 0

  // Cookie (16 bytes)
  if (payload.length < 16) {
    throw new Error('KEXINIT too short for cookie')
  }
  const cookie = payload.slice(0, 16)
  offset = 16

  // Name lists
  const [kexAlgorithms, kexLen] = readSSHNameList(payload, offset)
  offset += kexLen

  const [serverHostKeyAlgorithms, hostKeyLen] = readSSHNameList(payload, offset)
  offset += hostKeyLen

  const [encryptionAlgorithmsClientToServer, encClientLen] = readSSHNameList(payload, offset)
  offset += encClientLen

  const [encryptionAlgorithmsServerToClient, encServerLen] = readSSHNameList(payload, offset)
  offset += encServerLen

  const [macAlgorithmsClientToServer, macClientLen] = readSSHNameList(payload, offset)
  offset += macClientLen

  const [macAlgorithmsServerToClient, macServerLen] = readSSHNameList(payload, offset)
  offset += macServerLen

  const [compressionAlgorithmsClientToServer, compClientLen] = readSSHNameList(payload, offset)
  offset += compClientLen

  const [compressionAlgorithmsServerToClient, compServerLen] = readSSHNameList(payload, offset)
  offset += compServerLen

  const [languagesClientToServer, langClientLen] = readSSHNameList(payload, offset)
  offset += langClientLen

  const [languagesServerToClient, langServerLen] = readSSHNameList(payload, offset)
  offset += langServerLen

  // First KEX packet follows (boolean)
  if (offset >= payload.length) {
    throw new Error('KEXINIT too short for first_kex_packet_follows')
  }
  const firstKexPacketFollows = payload[offset] !== 0
  offset += 1

  // Reserved (uint32, should be 0)
  if (offset + 4 > payload.length) {
    throw new Error('KEXINIT too short for reserved')
  }
  const reserved = readUint32BE(payload, offset)

  return {
    cookie,
    kexAlgorithms,
    serverHostKeyAlgorithms,
    encryptionAlgorithmsClientToServer,
    encryptionAlgorithmsServerToClient,
    macAlgorithmsClientToServer,
    macAlgorithmsServerToClient,
    compressionAlgorithmsClientToServer,
    compressionAlgorithmsServerToClient,
    languagesClientToServer,
    languagesServerToClient,
    firstKexPacketFollows,
    reserved,
  }
}

/**
 * Format SSH_MSG_KEXINIT message payload.
 *
 * @param init - Key exchange init data
 * @returns Formatted payload (without message type)
 */
export function formatKexInit(init: SSHKexInit): Uint8Array {
  const parts: Uint8Array[] = []

  // Cookie (16 bytes)
  parts.push(init.cookie)

  // Name lists
  parts.push(writeSSHNameList(init.kexAlgorithms))
  parts.push(writeSSHNameList(init.serverHostKeyAlgorithms))
  parts.push(writeSSHNameList(init.encryptionAlgorithmsClientToServer))
  parts.push(writeSSHNameList(init.encryptionAlgorithmsServerToClient))
  parts.push(writeSSHNameList(init.macAlgorithmsClientToServer))
  parts.push(writeSSHNameList(init.macAlgorithmsServerToClient))
  parts.push(writeSSHNameList(init.compressionAlgorithmsClientToServer))
  parts.push(writeSSHNameList(init.compressionAlgorithmsServerToClient))
  parts.push(writeSSHNameList(init.languagesClientToServer))
  parts.push(writeSSHNameList(init.languagesServerToClient))

  // First KEX packet follows
  parts.push(new Uint8Array([init.firstKexPacketFollows ? 1 : 0]))

  // Reserved
  const reserved = new Uint8Array(4)
  writeUint32BE(reserved, 0, init.reserved)
  parts.push(reserved)

  return concatBytes(...parts)
}

/**
 * Create default server KEXINIT.
 *
 * @description
 * Creates a KEXINIT with algorithms that can be supported via WebCrypto.
 * Note that some algorithms (curve25519, chacha20-poly1305) would require
 * additional libraries.
 *
 * @returns Server KEXINIT configuration
 */
export function createServerKexInit(): SSHKexInit {
  return {
    cookie: randomBytes(16),
    // Prefer algorithms we can implement with WebCrypto
    kexAlgorithms: [
      'ecdh-sha2-nistp256',
      'ecdh-sha2-nistp384',
      'ecdh-sha2-nistp521',
      // 'curve25519-sha256', // Would need external lib
    ],
    serverHostKeyAlgorithms: [
      'ecdsa-sha2-nistp256',
      'ecdsa-sha2-nistp384',
      'rsa-sha2-256',
      'rsa-sha2-512',
      // 'ssh-ed25519', // WebCrypto supports Ed25519 for signing
    ],
    encryptionAlgorithmsClientToServer: [
      'aes256-gcm@openssh.com',
      'aes128-gcm@openssh.com',
      'aes256-ctr',
      'aes128-ctr',
    ],
    encryptionAlgorithmsServerToClient: [
      'aes256-gcm@openssh.com',
      'aes128-gcm@openssh.com',
      'aes256-ctr',
      'aes128-ctr',
    ],
    macAlgorithmsClientToServer: ['hmac-sha2-256', 'hmac-sha2-512'],
    macAlgorithmsServerToClient: ['hmac-sha2-256', 'hmac-sha2-512'],
    compressionAlgorithmsClientToServer: ['none'],
    compressionAlgorithmsServerToClient: ['none'],
    languagesClientToServer: [],
    languagesServerToClient: [],
    firstKexPacketFollows: false,
    reserved: 0,
  }
}

/**
 * Negotiate algorithms between client and server.
 *
 * @description
 * Per RFC 4253, the first algorithm in the server's list that is also
 * in the client's list is selected. Returns null if no common algorithm exists.
 *
 * @param serverList - Server's algorithm list (preference order)
 * @param clientList - Client's algorithm list
 * @returns Selected algorithm or null
 */
export function negotiateAlgorithm(serverList: string[], clientList: string[]): string | null {
  const clientSet = new Set(clientList)
  for (const algo of serverList) {
    if (clientSet.has(algo)) {
      return algo
    }
  }
  return null
}

/**
 * Result of algorithm negotiation.
 */
export interface NegotiatedAlgorithms {
  kexAlgorithm: string
  serverHostKeyAlgorithm: string
  encryptionClientToServer: string
  encryptionServerToClient: string
  macClientToServer: string
  macServerToClient: string
  compressionClientToServer: string
  compressionServerToClient: string
}

/**
 * Negotiate all algorithms between client and server KEXINIT.
 *
 * @param serverInit - Server KEXINIT
 * @param clientInit - Client KEXINIT
 * @returns Negotiated algorithms or throws on failure
 */
export function negotiateAllAlgorithms(
  serverInit: SSHKexInit,
  clientInit: SSHKexInit
): NegotiatedAlgorithms {
  const kexAlgorithm = negotiateAlgorithm(serverInit.kexAlgorithms, clientInit.kexAlgorithms)
  if (!kexAlgorithm) {
    throw new Error('No common key exchange algorithm')
  }

  const serverHostKeyAlgorithm = negotiateAlgorithm(
    serverInit.serverHostKeyAlgorithms,
    clientInit.serverHostKeyAlgorithms
  )
  if (!serverHostKeyAlgorithm) {
    throw new Error('No common server host key algorithm')
  }

  const encryptionClientToServer = negotiateAlgorithm(
    serverInit.encryptionAlgorithmsClientToServer,
    clientInit.encryptionAlgorithmsClientToServer
  )
  if (!encryptionClientToServer) {
    throw new Error('No common encryption algorithm (client to server)')
  }

  const encryptionServerToClient = negotiateAlgorithm(
    serverInit.encryptionAlgorithmsServerToClient,
    clientInit.encryptionAlgorithmsServerToClient
  )
  if (!encryptionServerToClient) {
    throw new Error('No common encryption algorithm (server to client)')
  }

  const macClientToServer = negotiateAlgorithm(
    serverInit.macAlgorithmsClientToServer,
    clientInit.macAlgorithmsClientToServer
  )
  if (!macClientToServer) {
    throw new Error('No common MAC algorithm (client to server)')
  }

  const macServerToClient = negotiateAlgorithm(
    serverInit.macAlgorithmsServerToClient,
    clientInit.macAlgorithmsServerToClient
  )
  if (!macServerToClient) {
    throw new Error('No common MAC algorithm (server to client)')
  }

  const compressionClientToServer = negotiateAlgorithm(
    serverInit.compressionAlgorithmsClientToServer,
    clientInit.compressionAlgorithmsClientToServer
  )
  if (!compressionClientToServer) {
    throw new Error('No common compression algorithm (client to server)')
  }

  const compressionServerToClient = negotiateAlgorithm(
    serverInit.compressionAlgorithmsServerToClient,
    clientInit.compressionAlgorithmsServerToClient
  )
  if (!compressionServerToClient) {
    throw new Error('No common compression algorithm (server to client)')
  }

  return {
    kexAlgorithm,
    serverHostKeyAlgorithm,
    encryptionClientToServer,
    encryptionServerToClient,
    macClientToServer,
    macServerToClient,
    compressionClientToServer,
    compressionServerToClient,
  }
}

// ============================================================================
// Channel Operations
// ============================================================================

/**
 * Parse SSH_MSG_CHANNEL_OPEN message.
 *
 * @param payload - Message payload (after message type)
 * @returns Channel open request info
 */
export function parseChannelOpen(payload: Uint8Array): {
  channelType: string
  senderChannel: number
  initialWindowSize: number
  maxPacketSize: number
  extraData: Uint8Array
} {
  let offset = 0

  const [channelType, typeLen] = readSSHStringAsText(payload, offset)
  offset += typeLen

  if (offset + 12 > payload.length) {
    throw new Error('CHANNEL_OPEN too short')
  }

  const senderChannel = readUint32BE(payload, offset)
  offset += 4

  const initialWindowSize = readUint32BE(payload, offset)
  offset += 4

  const maxPacketSize = readUint32BE(payload, offset)
  offset += 4

  const extraData = payload.slice(offset)

  return {
    channelType,
    senderChannel,
    initialWindowSize,
    maxPacketSize,
    extraData,
  }
}

/**
 * Format SSH_MSG_CHANNEL_OPEN_CONFIRMATION message.
 *
 * @param recipientChannel - Recipient's channel number
 * @param senderChannel - Sender's (our) channel number
 * @param initialWindowSize - Initial window size
 * @param maxPacketSize - Maximum packet size
 * @returns Formatted payload
 */
export function formatChannelOpenConfirmation(
  recipientChannel: number,
  senderChannel: number,
  initialWindowSize: number,
  maxPacketSize: number
): Uint8Array {
  const payload = new Uint8Array(16)
  writeUint32BE(payload, 0, recipientChannel)
  writeUint32BE(payload, 4, senderChannel)
  writeUint32BE(payload, 8, initialWindowSize)
  writeUint32BE(payload, 12, maxPacketSize)
  return payload
}

/**
 * Format SSH_MSG_CHANNEL_OPEN_FAILURE message.
 *
 * @param recipientChannel - Recipient's channel number
 * @param reasonCode - Failure reason code
 * @param description - Human-readable description
 * @param language - Language tag (usually empty or 'en')
 * @returns Formatted payload
 */
export function formatChannelOpenFailure(
  recipientChannel: number,
  reasonCode: number,
  description: string,
  language: string = ''
): Uint8Array {
  const descBytes = writeSSHTextString(description)
  const langBytes = writeSSHTextString(language)

  const payload = new Uint8Array(8 + descBytes.length + langBytes.length)
  writeUint32BE(payload, 0, recipientChannel)
  writeUint32BE(payload, 4, reasonCode)
  payload.set(descBytes, 8)
  payload.set(langBytes, 8 + descBytes.length)

  return payload
}

/**
 * Parse SSH_MSG_CHANNEL_REQUEST message.
 *
 * @param payload - Message payload
 * @returns Channel request info
 */
export function parseChannelRequest(payload: Uint8Array): {
  recipientChannel: number
  requestType: string
  wantReply: boolean
  requestData: Uint8Array
} {
  let offset = 0

  if (payload.length < 4) {
    throw new Error('CHANNEL_REQUEST too short')
  }

  const recipientChannel = readUint32BE(payload, offset)
  offset += 4

  const [requestType, typeLen] = readSSHStringAsText(payload, offset)
  offset += typeLen

  if (offset >= payload.length) {
    throw new Error('CHANNEL_REQUEST too short for want_reply')
  }

  const wantReply = payload[offset] !== 0
  offset += 1

  const requestData = payload.slice(offset)

  return {
    recipientChannel,
    requestType,
    wantReply,
    requestData,
  }
}

/**
 * Parse SSH exec request data (from channel request).
 *
 * @param requestData - Request-specific data
 * @returns Command string
 */
export function parseExecRequest(requestData: Uint8Array): string {
  const [command] = readSSHStringAsText(requestData, 0)
  return command
}

/**
 * Parse Git SSH command from exec request.
 *
 * @description
 * Git SSH commands are typically in the format:
 * - git-upload-pack 'path/to/repo.git'
 * - git-receive-pack 'path/to/repo.git'
 *
 * @param command - Raw command string
 * @returns Parsed Git command or null if not a git command
 */
export function parseGitSSHCommand(command: string): GitSSHCommand | null {
  // Match: git-upload-pack 'repo' or git-receive-pack 'repo'
  // Also handle without quotes
  const uploadPackMatch = command.match(/^git-upload-pack\s+['"]?([^'"]+)['"]?$/)
  if (uploadPackMatch && uploadPackMatch[1]) {
    return {
      command: 'git-upload-pack',
      repository: uploadPackMatch[1],
    }
  }

  const receivePackMatch = command.match(/^git-receive-pack\s+['"]?([^'"]+)['"]?$/)
  if (receivePackMatch && receivePackMatch[1]) {
    return {
      command: 'git-receive-pack',
      repository: receivePackMatch[1],
    }
  }

  return null
}

/**
 * Format SSH_MSG_CHANNEL_DATA message.
 *
 * @param recipientChannel - Recipient's channel number
 * @param data - Data to send
 * @returns Formatted payload
 */
export function formatChannelData(recipientChannel: number, data: Uint8Array): Uint8Array {
  const payload = new Uint8Array(4 + 4 + data.length)
  writeUint32BE(payload, 0, recipientChannel)
  writeUint32BE(payload, 4, data.length)
  payload.set(data, 8)
  return payload
}

/**
 * Parse SSH_MSG_CHANNEL_DATA message.
 *
 * @param payload - Message payload
 * @returns Channel number and data
 */
export function parseChannelData(payload: Uint8Array): {
  recipientChannel: number
  data: Uint8Array
} {
  if (payload.length < 8) {
    throw new Error('CHANNEL_DATA too short')
  }

  const recipientChannel = readUint32BE(payload, 0)
  const [data] = readSSHString(payload, 4)

  return { recipientChannel, data }
}

/**
 * Format SSH_MSG_CHANNEL_EOF message.
 *
 * @param recipientChannel - Recipient's channel number
 * @returns Formatted payload
 */
export function formatChannelEOF(recipientChannel: number): Uint8Array {
  const payload = new Uint8Array(4)
  writeUint32BE(payload, 0, recipientChannel)
  return payload
}

/**
 * Format SSH_MSG_CHANNEL_CLOSE message.
 *
 * @param recipientChannel - Recipient's channel number
 * @returns Formatted payload
 */
export function formatChannelClose(recipientChannel: number): Uint8Array {
  const payload = new Uint8Array(4)
  writeUint32BE(payload, 0, recipientChannel)
  return payload
}

/**
 * Format SSH_MSG_CHANNEL_WINDOW_ADJUST message.
 *
 * @param recipientChannel - Recipient's channel number
 * @param bytesToAdd - Number of bytes to add to window
 * @returns Formatted payload
 */
export function formatChannelWindowAdjust(recipientChannel: number, bytesToAdd: number): Uint8Array {
  const payload = new Uint8Array(8)
  writeUint32BE(payload, 0, recipientChannel)
  writeUint32BE(payload, 4, bytesToAdd)
  return payload
}

// ============================================================================
// Authentication
// ============================================================================

/**
 * Parse SSH_MSG_USERAUTH_REQUEST message.
 *
 * @param payload - Message payload
 * @returns Parsed authentication request
 */
export function parseUserAuthRequest(payload: Uint8Array): SSHAuthRequest {
  let offset = 0

  const [username, usernameLen] = readSSHStringAsText(payload, offset)
  offset += usernameLen

  const [serviceName, serviceLen] = readSSHStringAsText(payload, offset)
  offset += serviceLen

  const [method, methodLen] = readSSHStringAsText(payload, offset)
  offset += methodLen

  const result: SSHAuthRequest = {
    username,
    serviceName,
    method: method as SSHAuthMethod,
  }

  // Parse method-specific data
  if (method === 'publickey') {
    if (offset >= payload.length) {
      throw new Error('USERAUTH_REQUEST publickey: missing signature flag')
    }
    const hasSignature = payload[offset] !== 0
    offset += 1

    const [algorithm, algoLen] = readSSHStringAsText(payload, offset)
    offset += algoLen

    const [keyBlob, keyLen] = readSSHString(payload, offset)
    offset += keyLen

    result.publicKey = {
      algorithm: algorithm as SSHHostKeyAlgorithm,
      keyData: keyBlob,
    }

    if (hasSignature && offset < payload.length) {
      const [signature] = readSSHString(payload, offset)
      result.signature = signature
    }
  } else if (method === 'password') {
    if (offset >= payload.length) {
      throw new Error('USERAUTH_REQUEST password: missing change flag')
    }
    const changePassword = payload[offset] !== 0
    offset += 1

    if (changePassword) {
      // We don't support password change
      throw new Error('Password change not supported')
    }

    const [password] = readSSHStringAsText(payload, offset)
    result.password = password
  }

  return result
}

/**
 * Format SSH_MSG_USERAUTH_FAILURE message.
 *
 * @param availableMethods - Available authentication methods
 * @param partialSuccess - Whether partial success
 * @returns Formatted payload
 */
export function formatUserAuthFailure(availableMethods: string[], partialSuccess: boolean): Uint8Array {
  const methodList = writeSSHNameList(availableMethods)
  const payload = new Uint8Array(methodList.length + 1)
  payload.set(methodList, 0)
  payload[methodList.length] = partialSuccess ? 1 : 0
  return payload
}

/**
 * Format SSH_MSG_USERAUTH_SUCCESS message.
 *
 * @returns Empty payload (message is just the type byte)
 */
export function formatUserAuthSuccess(): Uint8Array {
  return new Uint8Array(0)
}

/**
 * Format SSH_MSG_USERAUTH_PK_OK message.
 *
 * @param algorithm - Public key algorithm
 * @param keyBlob - Public key blob
 * @returns Formatted payload
 */
export function formatUserAuthPkOk(algorithm: string, keyBlob: Uint8Array): Uint8Array {
  const algoString = writeSSHTextString(algorithm)
  const keyString = writeSSHString(keyBlob)
  return concatBytes(algoString, keyString)
}

// ============================================================================
// Disconnect
// ============================================================================

/**
 * Format SSH_MSG_DISCONNECT message.
 *
 * @param reason - Disconnect reason code
 * @param description - Human-readable description
 * @param language - Language tag (usually empty or 'en')
 * @returns Formatted payload
 */
export function formatDisconnect(
  reason: SSHDisconnectReasonValue,
  description: string,
  language: string = ''
): Uint8Array {
  const descBytes = writeSSHTextString(description)
  const langBytes = writeSSHTextString(language)

  const payload = new Uint8Array(4 + descBytes.length + langBytes.length)
  writeUint32BE(payload, 0, reason)
  payload.set(descBytes, 4)
  payload.set(langBytes, 4 + descBytes.length)

  return payload
}

/**
 * Parse SSH_MSG_DISCONNECT message.
 *
 * @param payload - Message payload
 * @returns Disconnect info
 */
export function parseDisconnect(payload: Uint8Array): {
  reason: SSHDisconnectReasonValue
  description: string
  language: string
} {
  if (payload.length < 4) {
    throw new Error('DISCONNECT too short')
  }

  const reason = readUint32BE(payload, 0) as SSHDisconnectReasonValue

  let offset = 4
  const [description, descLen] = readSSHStringAsText(payload, offset)
  offset += descLen

  const [language] = offset < payload.length
    ? readSSHStringAsText(payload, offset)
    : ['', 0]

  return { reason, description, language }
}

// ============================================================================
// Service Request
// ============================================================================

/**
 * Parse SSH_MSG_SERVICE_REQUEST message.
 *
 * @param payload - Message payload
 * @returns Service name
 */
export function parseServiceRequest(payload: Uint8Array): string {
  const [serviceName] = readSSHStringAsText(payload, 0)
  return serviceName
}

/**
 * Format SSH_MSG_SERVICE_ACCEPT message.
 *
 * @param serviceName - Accepted service name
 * @returns Formatted payload
 */
export function formatServiceAccept(serviceName: string): Uint8Array {
  return writeSSHTextString(serviceName)
}

// ============================================================================
// SSH Connection Class
// ============================================================================

/**
 * SSH Connection handler.
 *
 * @description
 * Manages an SSH connection state machine. This is a partial implementation
 * suitable for handling the protocol framing and state transitions, but
 * actual cryptographic operations would need WebCrypto extensions or
 * external libraries.
 *
 * ## Limitations
 *
 * This implementation can:
 * - Parse and format SSH packets
 * - Handle version exchange
 * - Parse and format KEXINIT messages
 * - Negotiate algorithms
 * - Handle channel operations
 * - Parse authentication requests
 *
 * This implementation CANNOT (without external crypto):
 * - Perform actual key exchange (DH/ECDH key agreement)
 * - Encrypt/decrypt packet data
 * - Generate/verify MACs
 *
 * @example
 * ```typescript
 * const connection = new SSHConnection({
 *   authenticateUser: async (request) => {
 *     // Verify public key or password
 *     return true
 *   },
 *   handleGitCommand: async (command, channel) => {
 *     // Handle git-upload-pack or git-receive-pack
 *     return asyncIterableOfPackfileData()
 *   }
 * })
 *
 * // Process incoming data
 * const responses = await connection.processData(incomingData)
 * for (const response of responses) {
 *   sendToClient(response)
 * }
 * ```
 */
export class SSHConnection {
  /** Current connection state */
  private state: SSHConnectionState = 'initial'

  /** Client's version string (accessed via getClientVersion()) */
  private clientVersionString: string | null = null

  /** Client's KEXINIT */
  private clientKexInit: SSHKexInit | null = null

  /** Server's KEXINIT */
  private serverKexInit: SSHKexInit | null = null

  /** Negotiated algorithms */
  private negotiatedAlgorithms: NegotiatedAlgorithms | null = null

  /** Active channels */
  private channels: Map<number, SSHChannel> = new Map()

  /** Next channel ID */
  private nextChannelId: number = 0

  /** Input buffer for partial packets */
  private inputBuffer: Uint8Array = new Uint8Array(0)

  /** Whether we've sent our version string */
  private versionSent: boolean = false

  /** Callbacks for handling events */
  private callbacks: SSHConnectionCallbacks

  /**
   * Create a new SSH connection handler.
   *
   * @param callbacks - Event callbacks
   */
  constructor(callbacks: SSHConnectionCallbacks = {}) {
    this.callbacks = callbacks
  }

  /**
   * Get current connection state.
   */
  getState(): SSHConnectionState {
    return this.state
  }

  /**
   * Get the client's software version string (after version exchange).
   */
  getClientVersion(): string | null {
    return this.clientVersionString
  }

  /**
   * Get negotiated algorithms (after key exchange).
   */
  getNegotiatedAlgorithms(): NegotiatedAlgorithms | null {
    return this.negotiatedAlgorithms
  }

  /**
   * Start the connection (send version string and KEXINIT).
   *
   * @returns Initial packets to send
   */
  start(): Uint8Array[] {
    const packets: Uint8Array[] = []

    // Send version string
    packets.push(formatSSHVersionString('GitX_1.0'))
    this.versionSent = true
    this.state = 'version_exchange'

    return packets
  }

  /**
   * Process incoming data.
   *
   * @param data - Incoming data
   * @returns Packets to send in response
   */
  async processData(data: Uint8Array): Promise<Uint8Array[]> {
    // Append to input buffer
    this.inputBuffer = concatBytes(this.inputBuffer, data)

    const responses: Uint8Array[] = []

    try {
      // Process based on state
      if (this.state === 'initial' || this.state === 'version_exchange') {
        const versionResult = await this.processVersionExchange()
        responses.push(...versionResult)
      }

      // Process binary packets
      while (this.inputBuffer.length >= SSH_MIN_PACKET_SIZE) {
        const packetResult = await this.processNextPacket()
        if (!packetResult) break // Incomplete packet
        responses.push(...packetResult)
      }
    } catch (error) {
      // Send disconnect on error
      const errMsg = error instanceof Error ? error.message : 'Unknown error'
      responses.push(
        formatSSHPacket(
          SSHMessageType.DISCONNECT,
          formatDisconnect(SSHDisconnectReason.PROTOCOL_ERROR, errMsg)
        )
      )
      this.state = 'closed'
      this.callbacks.onError?.(error instanceof Error ? error : new Error(errMsg))
    }

    return responses
  }

  /**
   * Process version exchange phase.
   */
  private async processVersionExchange(): Promise<Uint8Array[]> {
    const responses: Uint8Array[] = []

    // Parse client version if present
    const versionResult = parseSSHVersionString(this.inputBuffer)
    if (!versionResult) {
      return responses // Need more data
    }

    // Consume version line from buffer
    this.inputBuffer = this.inputBuffer.slice(versionResult.bytesConsumed)
    this.clientVersionString = versionResult.softwareVersion

    // If we haven't sent our version, do it now
    if (!this.versionSent) {
      responses.push(formatSSHVersionString('GitX_1.0'))
      this.versionSent = true
    }

    // Send KEXINIT
    this.serverKexInit = createServerKexInit()
    const kexInitPayload = formatKexInit(this.serverKexInit)
    responses.push(formatSSHPacket(SSHMessageType.KEXINIT, kexInitPayload))

    this.state = 'kex_init'

    return responses
  }

  /**
   * Process the next binary packet.
   */
  private async processNextPacket(): Promise<Uint8Array[] | null> {
    // Try to parse packet (unencrypted for now)
    const packet = parseSSHPacket(this.inputBuffer, 0)
    if (!packet) {
      return null // Need more data
    }

    // Consume packet from buffer
    const packetLen = getSSHPacketTotalLength(packet, 0)
    this.inputBuffer = this.inputBuffer.slice(packetLen)

    return this.handlePacket(packet)
  }

  /**
   * Handle a parsed packet.
   */
  private async handlePacket(packet: SSHPacket): Promise<Uint8Array[]> {
    const responses: Uint8Array[] = []

    switch (packet.messageType) {
      case SSHMessageType.DISCONNECT:
        this.handleDisconnect(packet.payload)
        break

      case SSHMessageType.IGNORE:
        // Ignore message - do nothing
        break

      case SSHMessageType.KEXINIT:
        responses.push(...this.handleKexInit(packet.payload))
        break

      case SSHMessageType.SERVICE_REQUEST:
        responses.push(...this.handleServiceRequest(packet.payload))
        break

      case SSHMessageType.USERAUTH_REQUEST:
        responses.push(...(await this.handleUserAuthRequest(packet.payload)))
        break

      case SSHMessageType.CHANNEL_OPEN:
        responses.push(...this.handleChannelOpen(packet.payload))
        break

      case SSHMessageType.CHANNEL_REQUEST:
        responses.push(...(await this.handleChannelRequest(packet.payload)))
        break

      case SSHMessageType.CHANNEL_DATA:
        responses.push(...(await this.handleChannelData(packet.payload)))
        break

      case SSHMessageType.CHANNEL_WINDOW_ADJUST:
        this.handleChannelWindowAdjust(packet.payload)
        break

      case SSHMessageType.CHANNEL_EOF:
        responses.push(...this.handleChannelEOF(packet.payload))
        break

      case SSHMessageType.CHANNEL_CLOSE:
        responses.push(...this.handleChannelClose(packet.payload))
        break

      default:
        // Send unimplemented for unknown messages
        const unimplPayload = new Uint8Array(4)
        writeUint32BE(unimplPayload, 0, packet.messageType)
        responses.push(formatSSHPacket(SSHMessageType.UNIMPLEMENTED, unimplPayload))
    }

    return responses
  }

  /**
   * Handle DISCONNECT message.
   */
  private handleDisconnect(payload: Uint8Array): void {
    const { reason, description } = parseDisconnect(payload)
    this.state = 'closed'
    this.callbacks.onClose?.(reason, description)
  }

  /**
   * Handle KEXINIT message.
   */
  private handleKexInit(payload: Uint8Array): Uint8Array[] {
    const responses: Uint8Array[] = []

    this.clientKexInit = parseKexInit(payload)

    // If we haven't sent our KEXINIT yet, do it now
    if (!this.serverKexInit) {
      this.serverKexInit = createServerKexInit()
      responses.push(formatSSHPacket(SSHMessageType.KEXINIT, formatKexInit(this.serverKexInit)))
    }

    // Negotiate algorithms
    this.negotiatedAlgorithms = negotiateAllAlgorithms(this.serverKexInit, this.clientKexInit)

    this.state = 'kex_dh'

    // NOTE: At this point, actual implementation would need to perform
    // key exchange (ECDH/DH) which requires crypto operations beyond WebCrypto.
    // For demonstration, we'll note this limitation.
    //
    // A full implementation would:
    // 1. Wait for KEX_ECDH_INIT or similar from client
    // 2. Generate ephemeral key pair
    // 3. Compute shared secret
    // 4. Derive session keys
    // 5. Send KEX_ECDH_REPLY with host key, ephemeral public key, signature
    // 6. Send NEWKEYS
    // 7. Switch to encrypted mode

    return responses
  }

  /**
   * Handle SERVICE_REQUEST message.
   */
  private handleServiceRequest(payload: Uint8Array): Uint8Array[] {
    const serviceName = parseServiceRequest(payload)

    if (serviceName === 'ssh-userauth') {
      this.state = 'userauth'
      return [formatSSHPacket(SSHMessageType.SERVICE_ACCEPT, formatServiceAccept(serviceName))]
    }

    if (serviceName === 'ssh-connection') {
      this.state = 'channel_open'
      return [formatSSHPacket(SSHMessageType.SERVICE_ACCEPT, formatServiceAccept(serviceName))]
    }

    // Unknown service
    return [
      formatSSHPacket(
        SSHMessageType.DISCONNECT,
        formatDisconnect(SSHDisconnectReason.SERVICE_NOT_AVAILABLE, `Unknown service: ${serviceName}`)
      ),
    ]
  }

  /**
   * Handle USERAUTH_REQUEST message.
   */
  private async handleUserAuthRequest(payload: Uint8Array): Promise<Uint8Array[]> {
    const request = parseUserAuthRequest(payload)

    // Check if we have an authenticator
    if (!this.callbacks.authenticateUser) {
      // No authenticator - accept all
      this.state = 'authenticated'
      return [formatSSHPacket(SSHMessageType.USERAUTH_SUCCESS, formatUserAuthSuccess())]
    }

    // Handle 'none' method - always fail to get available methods
    if (request.method === 'none') {
      return [
        formatSSHPacket(
          SSHMessageType.USERAUTH_FAILURE,
          formatUserAuthFailure(['publickey', 'password'], false)
        ),
      ]
    }

    // For publickey without signature, respond with PK_OK to request signature
    if (request.method === 'publickey' && request.publicKey && !request.signature) {
      return [
        formatSSHPacket(
          SSHMessageType.USERAUTH_PK_OK,
          formatUserAuthPkOk(request.publicKey.algorithm, request.publicKey.keyData)
        ),
      ]
    }

    // Validate credentials
    const isValid = await this.callbacks.authenticateUser(request)

    if (isValid) {
      this.state = 'authenticated'
      return [formatSSHPacket(SSHMessageType.USERAUTH_SUCCESS, formatUserAuthSuccess())]
    }

    return [
      formatSSHPacket(
        SSHMessageType.USERAUTH_FAILURE,
        formatUserAuthFailure(['publickey', 'password'], false)
      ),
    ]
  }

  /**
   * Handle CHANNEL_OPEN message.
   */
  private handleChannelOpen(payload: Uint8Array): Uint8Array[] {
    const { channelType, senderChannel, initialWindowSize, maxPacketSize } = parseChannelOpen(payload)

    // Only accept 'session' channels
    if (channelType !== 'session') {
      return [
        formatSSHPacket(
          SSHMessageType.CHANNEL_OPEN_FAILURE,
          formatChannelOpenFailure(
            senderChannel,
            SSHChannelOpenFailure.UNKNOWN_CHANNEL_TYPE,
            `Unknown channel type: ${channelType}`
          )
        ),
      ]
    }

    // Create channel
    const localId = this.nextChannelId++
    const channel: SSHChannel = {
      localId,
      remoteId: senderChannel,
      type: channelType,
      initialWindowSize,
      windowSize: initialWindowSize,
      maxPacketSize,
      isOpen: true,
      eofSent: false,
      eofReceived: false,
    }
    this.channels.set(localId, channel)

    this.state = 'established'

    // Confirm channel open
    return [
      formatSSHPacket(
        SSHMessageType.CHANNEL_OPEN_CONFIRMATION,
        formatChannelOpenConfirmation(
          senderChannel,
          localId,
          1024 * 1024, // 1MB initial window
          32768 // 32KB max packet
        )
      ),
    ]
  }

  /**
   * Handle CHANNEL_REQUEST message.
   */
  private async handleChannelRequest(payload: Uint8Array): Promise<Uint8Array[]> {
    const { recipientChannel, requestType, wantReply, requestData } = parseChannelRequest(payload)
    const responses: Uint8Array[] = []

    const channel = this.channels.get(recipientChannel)
    if (!channel) {
      if (wantReply) {
        responses.push(formatSSHPacket(SSHMessageType.CHANNEL_FAILURE, formatChannelClose(recipientChannel)))
      }
      return responses
    }

    // Handle exec request (git commands)
    if (requestType === 'exec') {
      const command = parseExecRequest(requestData)
      const gitCommand = parseGitSSHCommand(command)

      if (gitCommand && this.callbacks.handleGitCommand) {
        if (wantReply) {
          responses.push(
            formatSSHPacket(SSHMessageType.CHANNEL_SUCCESS, formatChannelClose(channel.remoteId))
          )
        }

        // Execute git command and stream response
        try {
          const dataStream = await this.callbacks.handleGitCommand(gitCommand, channel)
          for await (const chunk of dataStream) {
            responses.push(
              formatSSHPacket(SSHMessageType.CHANNEL_DATA, formatChannelData(channel.remoteId, chunk))
            )
          }
        } catch (error) {
          // Send error message on extended data channel (stderr)
          const errMsg = error instanceof Error ? error.message : 'Unknown error'
          const extendedData = new Uint8Array(8 + errMsg.length)
          writeUint32BE(extendedData, 0, channel.remoteId)
          writeUint32BE(extendedData, 4, 1) // SSH_EXTENDED_DATA_STDERR
          // Note: actual extended data format is more complex
        }

        // Send EOF and close
        responses.push(formatSSHPacket(SSHMessageType.CHANNEL_EOF, formatChannelEOF(channel.remoteId)))
        responses.push(formatSSHPacket(SSHMessageType.CHANNEL_CLOSE, formatChannelClose(channel.remoteId)))
        channel.eofSent = true
        channel.isOpen = false
      } else {
        if (wantReply) {
          responses.push(
            formatSSHPacket(SSHMessageType.CHANNEL_FAILURE, formatChannelClose(channel.remoteId))
          )
        }
      }
      return responses
    }

    // Handle shell request (reject)
    if (requestType === 'shell') {
      if (wantReply) {
        responses.push(
          formatSSHPacket(SSHMessageType.CHANNEL_FAILURE, formatChannelClose(channel.remoteId))
        )
      }
      return responses
    }

    // Unknown request type
    if (wantReply) {
      responses.push(
        formatSSHPacket(SSHMessageType.CHANNEL_FAILURE, formatChannelClose(channel.remoteId))
      )
    }

    return responses
  }

  /**
   * Handle CHANNEL_DATA message.
   */
  private async handleChannelData(payload: Uint8Array): Promise<Uint8Array[]> {
    const { recipientChannel, data } = parseChannelData(payload)
    const _channel = this.channels.get(recipientChannel)

    // In a full implementation, this data would be passed to the git process
    // For now, we just acknowledge by adjusting the window
    const responses: Uint8Array[] = []

    if (_channel) {
      responses.push(
        formatSSHPacket(
          SSHMessageType.CHANNEL_WINDOW_ADJUST,
          formatChannelWindowAdjust(_channel.remoteId, data.length)
        )
      )
    }

    return responses
  }

  /**
   * Handle CHANNEL_WINDOW_ADJUST message.
   */
  private handleChannelWindowAdjust(payload: Uint8Array): void {
    if (payload.length < 8) return

    const recipientChannel = readUint32BE(payload, 0)
    const bytesToAdd = readUint32BE(payload, 4)

    const channel = this.channels.get(recipientChannel)
    if (channel) {
      channel.windowSize += bytesToAdd
    }
  }

  /**
   * Handle CHANNEL_EOF message.
   */
  private handleChannelEOF(payload: Uint8Array): Uint8Array[] {
    if (payload.length < 4) return []

    const recipientChannel = readUint32BE(payload, 0)
    const channel = this.channels.get(recipientChannel)

    if (channel) {
      channel.eofReceived = true
    }

    return []
  }

  /**
   * Handle CHANNEL_CLOSE message.
   */
  private handleChannelClose(payload: Uint8Array): Uint8Array[] {
    if (payload.length < 4) return []

    const recipientChannel = readUint32BE(payload, 0)
    const channel = this.channels.get(recipientChannel)
    const responses: Uint8Array[] = []

    if (channel) {
      // Send close response if we haven't already
      if (channel.isOpen) {
        responses.push(
          formatSSHPacket(SSHMessageType.CHANNEL_CLOSE, formatChannelClose(channel.remoteId))
        )
      }
      this.channels.delete(recipientChannel)
    }

    return responses
  }

  /**
   * Close the connection.
   *
   * @param reason - Disconnect reason
   * @param description - Disconnect message
   * @returns Disconnect packet to send
   */
  close(
    reason: SSHDisconnectReasonValue = SSHDisconnectReason.BY_APPLICATION,
    description: string = 'Connection closed'
  ): Uint8Array {
    this.state = 'closed'
    return formatSSHPacket(SSHMessageType.DISCONNECT, formatDisconnect(reason, description))
  }
}

// Types are already exported inline with their interface definitions
