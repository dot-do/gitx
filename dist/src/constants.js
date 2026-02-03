/**
 * Shared constants used across the GitX codebase.
 *
 * Centralizes magic numbers to improve readability and maintainability.
 */
// ============================================================================
// Binary Detection
// ============================================================================
/**
 * Number of bytes to check when detecting binary content.
 * Matches Git's heuristic of checking the first 8000 bytes for null bytes.
 */
export const BINARY_CHECK_BYTES = 8000;
// ============================================================================
// Parquet / Row Groups
// ============================================================================
/** Default row group size for Parquet exports */
export const DEFAULT_ROW_GROUP_SIZE = 10000;
// ============================================================================
// Caching
// ============================================================================
/** Default maximum number of entries in the SHA hash cache */
export const DEFAULT_HASH_CACHE_SIZE = 10000;
// ============================================================================
// Branch Protection
// ============================================================================
/** Specificity score for an exact ref match in branch protection rules */
export const EXACT_MATCH_SPECIFICITY = 1_000_000;
// ============================================================================
// Storage Thresholds
// ============================================================================
/** Inline storage threshold: objects smaller than this go into VARIANT in Parquet (1 MB) */
export const INLINE_STORAGE_THRESHOLD = 1024 * 1024;
// ============================================================================
// Git Pack / Wire Protocol Constants
// ============================================================================
/** Size of the Git pack header (PACK + version + object count) */
export const PACK_HEADER_SIZE = 12;
/** Size of SHA-1 hash in bytes */
export const SHA1_BYTES = 20;
/** Progress report interval for object unpacking */
export const UNPACK_PROGRESS_INTERVAL = 100;
// ============================================================================
// Variable-Length Integer Encoding
// ============================================================================
/** Bit mask for extracting 7-bit value from varint byte */
export const VARINT_VALUE_MASK = 0x7f;
/** Bit mask for continuation flag in varint byte */
export const VARINT_CONTINUE_FLAG = 0x80;
/** Number of bits per varint byte (excluding continuation flag) */
export const VARINT_BITS_PER_BYTE = 7;
// ============================================================================
// Zlib Compression Constants
// ============================================================================
/** Size of zlib header (CMF + FLG bytes) */
export const ZLIB_HEADER_SIZE = 2;
/** Size of Adler-32 checksum at end of zlib stream */
export const ZLIB_ADLER32_SIZE = 4;
/** Divisor for zlib header validation ((CMF * 256 + FLG) % 31 === 0) */
export const ZLIB_HEADER_CHECK_DIVISOR = 31;
/** CMF multiplier for zlib header validation */
export const ZLIB_CMF_MULTIPLIER = 256;
/** Multiplier for estimating max compressed data size */
export const COMPRESSED_SIZE_MULTIPLIER = 10;
/** Base padding for compressed size estimation */
export const COMPRESSED_SIZE_PADDING = 1000;
/** Estimated compression ratio for fallback size estimation */
export const ESTIMATED_COMPRESSION_RATIO = 0.5;
// ============================================================================
// Pkt-Line Protocol Constants
// ============================================================================
/** Size of pkt-line length header (4 hex digits) */
export const PKT_LINE_LENGTH_SIZE = 4;
/** Minimum pkt-line length (just the length header) */
export const PKT_LINE_MIN_LENGTH = 4;
/** Minimum side-band packet size (length + channel byte) */
export const SIDEBAND_MIN_LENGTH = 5;
/** Minimum bytes needed to check for PACK signature in side-band (length + channel + PACK) */
export const SIDEBAND_PACK_CHECK_SIZE = 9;
/** Size of PACK signature */
export const PACK_SIGNATURE_SIZE = 4;
/** Hex radix for parsing pkt-line length */
export const HEX_RADIX = 16;
// ============================================================================
// Side-Band Channel Numbers
// ============================================================================
/** Side-band channel for pack data */
export const SIDEBAND_CHANNEL_PACK = 1;
/** Side-band channel for progress messages */
export const SIDEBAND_CHANNEL_PROGRESS = 2;
/** Side-band channel for error messages */
export const SIDEBAND_CHANNEL_ERROR = 3;
// ============================================================================
// Debug / Formatting Constants
// ============================================================================
/** Number of bytes to show in debug hex dumps */
export const DEBUG_HEX_BYTES = 16;
/** Padding width for hex byte display */
export const HEX_BYTE_PAD_WIDTH = 2;
//# sourceMappingURL=constants.js.map