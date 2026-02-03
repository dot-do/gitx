/**
 * Shared constants used across the GitX codebase.
 *
 * Centralizes magic numbers to improve readability and maintainability.
 */
/**
 * Number of bytes to check when detecting binary content.
 * Matches Git's heuristic of checking the first 8000 bytes for null bytes.
 */
export declare const BINARY_CHECK_BYTES = 8000;
/** Default row group size for Parquet exports */
export declare const DEFAULT_ROW_GROUP_SIZE = 10000;
/** Default maximum number of entries in the SHA hash cache */
export declare const DEFAULT_HASH_CACHE_SIZE = 10000;
/** Specificity score for an exact ref match in branch protection rules */
export declare const EXACT_MATCH_SPECIFICITY = 1000000;
/** Inline storage threshold: objects smaller than this go into VARIANT in Parquet (1 MB) */
export declare const INLINE_STORAGE_THRESHOLD: number;
/** Size of the Git pack header (PACK + version + object count) */
export declare const PACK_HEADER_SIZE = 12;
/** Size of SHA-1 hash in bytes */
export declare const SHA1_BYTES = 20;
/** Progress report interval for object unpacking */
export declare const UNPACK_PROGRESS_INTERVAL = 100;
/** Bit mask for extracting 7-bit value from varint byte */
export declare const VARINT_VALUE_MASK = 127;
/** Bit mask for continuation flag in varint byte */
export declare const VARINT_CONTINUE_FLAG = 128;
/** Number of bits per varint byte (excluding continuation flag) */
export declare const VARINT_BITS_PER_BYTE = 7;
/** Size of zlib header (CMF + FLG bytes) */
export declare const ZLIB_HEADER_SIZE = 2;
/** Size of Adler-32 checksum at end of zlib stream */
export declare const ZLIB_ADLER32_SIZE = 4;
/** Divisor for zlib header validation ((CMF * 256 + FLG) % 31 === 0) */
export declare const ZLIB_HEADER_CHECK_DIVISOR = 31;
/** CMF multiplier for zlib header validation */
export declare const ZLIB_CMF_MULTIPLIER = 256;
/** Multiplier for estimating max compressed data size */
export declare const COMPRESSED_SIZE_MULTIPLIER = 10;
/** Base padding for compressed size estimation */
export declare const COMPRESSED_SIZE_PADDING = 1000;
/** Estimated compression ratio for fallback size estimation */
export declare const ESTIMATED_COMPRESSION_RATIO = 0.5;
/** Size of pkt-line length header (4 hex digits) */
export declare const PKT_LINE_LENGTH_SIZE = 4;
/** Minimum pkt-line length (just the length header) */
export declare const PKT_LINE_MIN_LENGTH = 4;
/** Minimum side-band packet size (length + channel byte) */
export declare const SIDEBAND_MIN_LENGTH = 5;
/** Minimum bytes needed to check for PACK signature in side-band (length + channel + PACK) */
export declare const SIDEBAND_PACK_CHECK_SIZE = 9;
/** Size of PACK signature */
export declare const PACK_SIGNATURE_SIZE = 4;
/** Hex radix for parsing pkt-line length */
export declare const HEX_RADIX = 16;
/** Side-band channel for pack data */
export declare const SIDEBAND_CHANNEL_PACK = 1;
/** Side-band channel for progress messages */
export declare const SIDEBAND_CHANNEL_PROGRESS = 2;
/** Side-band channel for error messages */
export declare const SIDEBAND_CHANNEL_ERROR = 3;
/** Number of bytes to show in debug hex dumps */
export declare const DEBUG_HEX_BYTES = 16;
/** Padding width for hex byte display */
export declare const HEX_BYTE_PAD_WIDTH = 2;
//# sourceMappingURL=constants.d.ts.map