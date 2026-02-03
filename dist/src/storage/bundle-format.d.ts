/**
 * R2 Bundle Format - Storage for multiple git objects in a single R2 object
 *
 * Bundle Format:
 * +----------------+
 * | Header (64B)   |  - Magic, version, entry count, index offset
 * +----------------+
 * | Entry 1        |  - Object data (variable size)
 * +----------------+
 * | Entry 2        |
 * +----------------+
 * | ...            |
 * +----------------+
 * | Index          |  - Array of {sha, offset, size, type}
 * +----------------+
 */
import { GitXError } from '../errors';
export declare const BUNDLE_MAGIC = "BNDL";
export declare const BUNDLE_VERSION = 1;
export declare const BUNDLE_HEADER_SIZE = 64;
export declare const BUNDLE_INDEX_ENTRY_SIZE = 33;
export declare enum BundleObjectType {
    BLOB = 1,
    TREE = 2,
    COMMIT = 3,
    TAG = 4
}
export interface BundleHeader {
    magic: string;
    version: number;
    entryCount: number;
    indexOffset: number;
    totalSize: number;
    checksum: Uint8Array;
}
export interface BundleIndexEntry {
    /** 40-character hex SHA-1 identifier */
    sha: string;
    offset: number;
    size: number;
    type: BundleObjectType;
}
export interface Bundle {
    header: BundleHeader;
    entries: BundleIndexEntry[];
    data: Uint8Array;
}
export interface BundleObject {
    /** 40-character hex SHA-1 identifier */
    sha: string;
    type: BundleObjectType;
    data: Uint8Array;
}
export declare class BundleFormatError extends GitXError {
    constructor(message: string);
}
export declare class BundleCorruptedError extends GitXError {
    constructor(message: string);
}
export declare class BundleIndexError extends GitXError {
    constructor(message: string);
}
/** Parses and validates a bundle header from raw bytes, optionally verifying the checksum. */
export declare function parseBundleHeader(data: Uint8Array, options?: {
    verifyChecksum?: boolean;
}): BundleHeader;
/** Serializes a bundle header with magic bytes, version, entry count, and checksum. */
export declare function createBundleHeader(options: {
    entryCount: number;
    indexOffset: number;
    totalSize: number;
}): Uint8Array;
/** Deserializes the bundle index section into an array of index entries. */
export declare function parseBundleIndex(data: Uint8Array, entryCount: number): BundleIndexEntry[];
/** Serializes an array of bundle index entries into raw bytes. */
export declare function createBundleIndex(entries: BundleIndexEntry[]): Uint8Array;
/** Performs a binary search for an entry by SHA in a sorted index. */
export declare function lookupEntryBySha(entries: BundleIndexEntry[], sha: string): BundleIndexEntry | null;
/** Creates a complete bundle from an array of git objects, sorted by SHA. */
export declare function createBundle(objects: Array<{
    sha: string;
    type: BundleObjectType;
    data: Uint8Array;
}>): Uint8Array;
/** Parses a complete bundle from raw bytes, returning the header, index, and object data. */
export declare function parseBundle(data: Uint8Array, options?: {
    verify?: boolean;
}): Bundle;
export declare class BundleReader implements Iterable<BundleObject> {
    private bundle;
    constructor(data: Uint8Array);
    get entryCount(): number;
    readObject(sha: string): BundleObject | null;
    hasObject(sha: string): boolean;
    listShas(): string[];
    getEntry(sha: string): BundleIndexEntry | null;
    [Symbol.iterator](): Iterator<BundleObject>;
}
export declare class BundleWriter {
    private objects;
    private maxSize;
    private currentSize;
    constructor(options?: {
        maxSize?: number;
    });
    get objectCount(): number;
    get estimatedSize(): number;
    addObject(sha: string, type: BundleObjectType, data: Uint8Array): void;
    isFull(additionalBytes: number): boolean;
    build(): Uint8Array;
}
//# sourceMappingURL=bundle-format.d.ts.map