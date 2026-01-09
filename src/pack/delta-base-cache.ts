/**
 * @fileoverview Delta Base Cache for Pack File Operations
 *
 * This module implements delta base caching for efficient pack file unpacking.
 * When processing packfiles containing OFS_DELTA or REF_DELTA objects, the
 * delta base cache stores resolved base objects to avoid repeated decompression
 * and resolution during delta chain processing.
 *
 * ## Features
 *
 * - **LRU Eviction**: Automatically evicts least recently used bases when limits are exceeded
 * - **Size-based Limits**: Configurable byte limit to control memory usage
 * - **Count-based Limits**: Configurable maximum number of cached objects
 * - **Hit/Miss Statistics**: Track cache effectiveness for tuning
 * - **Thin Pack Support**: Cache external bases for thin pack resolution
 *
 * ## Performance Benefits
 *
 * Delta base caching significantly improves pack unpacking performance by:
 * 1. Avoiding repeated decompression of frequently used base objects
 * 2. Reducing I/O when base objects would need to be re-read
 * 3. Enabling efficient processing of deep delta chains
 * 4. Supporting thin pack fixup by caching client-side bases
 *
 * ## Usage in Pack Processing
 *
 * ```typescript
 * const cache = new DeltaBaseCache({ maxBytes: 96 * 1024 * 1024 }); // 96MB
 *
 * // When resolving a delta object:
 * const baseData = cache.get(baseOffset);
 * if (!baseData) {
 *   baseData = await resolveObject(baseOffset);
 *   cache.set(baseOffset, baseData);
 * }
 *
 * // Apply delta to get target object
 * const target = applyDelta(baseData, deltaData);
 * ```
 *
 * @module pack/delta-base-cache
 * @see {@link ./delta} Delta encoding/decoding
 * @see {@link ./format} Pack format definitions
 */

import { LRUCache, CacheOptions, CacheStats } from '../storage/lru-cache'
import { PackObjectType } from './format'

/**
 * Cached delta base entry containing resolved object data.
 *
 * @description
 * Stores the fully decompressed/resolved object data along with its type.
 * This allows delta application without re-resolving the base object.
 *
 * @example
 * ```typescript
 * const entry: DeltaBaseCacheEntry = {
 *   type: PackObjectType.OBJ_BLOB,
 *   data: new Uint8Array([...]), // Decompressed object content
 *   size: 1024
 * };
 * ```
 */
export interface DeltaBaseCacheEntry {
  /** The Git object type of the cached base */
  type: PackObjectType
  /** The fully resolved/decompressed object data */
  data: Uint8Array
  /** Size of the data in bytes (for quick access without .length) */
  size: number
}

/**
 * Configuration options for the DeltaBaseCache.
 *
 * @description
 * Controls cache behavior including size limits, eviction policies,
 * and optional callbacks for monitoring cache activity.
 *
 * @example
 * ```typescript
 * const options: DeltaBaseCacheOptions = {
 *   maxBytes: 96 * 1024 * 1024, // 96MB (Git's default)
 *   maxCount: 10000,            // Max 10k objects
 *   defaultTTL: 300000,         // 5 minute TTL
 *   onEvict: (key, entry) => {
 *     console.log(`Evicted base at offset ${key}`);
 *   }
 * };
 * ```
 */
export interface DeltaBaseCacheOptions {
  /**
   * Maximum total size in bytes for cached bases.
   * When exceeded, LRU entries are evicted.
   * @default 96 * 1024 * 1024 (96MB, Git's default)
   */
  maxBytes?: number

  /**
   * Maximum number of cached base objects.
   * When exceeded, LRU entries are evicted.
   * @default Infinity
   */
  maxCount?: number

  /**
   * Default TTL in milliseconds for cache entries.
   * Entries expire after this duration.
   * @default undefined (no expiration)
   */
  defaultTTL?: number

  /**
   * Callback when an entry is evicted from the cache.
   * Useful for logging, metrics, or cleanup.
   */
  onEvict?: (key: string, entry: DeltaBaseCacheEntry, reason: string) => void
}

/**
 * Statistics about delta base cache performance.
 *
 * @description
 * Provides metrics for monitoring cache effectiveness and tuning
 * cache size parameters.
 */
export interface DeltaBaseCacheStats extends CacheStats {
  /** Number of unique base objects cached */
  baseCount: number
  /** Total bytes of cached base data */
  totalBaseBytes: number
  /** Average size of cached bases in bytes */
  avgBaseSize: number
}

/**
 * Cache type for distinguishing offset-based vs SHA-based lookups.
 *
 * @description
 * - `offset`: For OFS_DELTA - key is byte offset within pack
 * - `sha`: For REF_DELTA - key is SHA-1 of base object
 */
export type CacheKeyType = 'offset' | 'sha'

/**
 * Delta Base Cache for efficient pack file unpacking.
 *
 * @description
 * Implements an LRU cache for delta base objects to accelerate pack
 * unpacking. When processing packs with delta chains, base objects are
 * often referenced multiple times. This cache prevents repeated
 * decompression of the same base objects.
 *
 * ## Memory Management
 *
 * The cache uses both count and byte-size limits to prevent unbounded
 * memory growth. Git's default delta base cache limit is 96MB.
 *
 * ## Cache Keys
 *
 * The cache supports two key formats:
 * - **Offset keys** (`offset:<n>`): For OFS_DELTA base lookups
 * - **SHA keys** (`sha:<hex>`): For REF_DELTA and external base lookups
 *
 * ## Thread Safety
 *
 * This implementation is NOT thread-safe. In multi-threaded environments,
 * use one cache per thread or add external synchronization.
 *
 * @example
 * ```typescript
 * // Create cache with 64MB limit
 * const cache = new DeltaBaseCache({ maxBytes: 64 * 1024 * 1024 });
 *
 * // Cache a resolved base object by offset
 * cache.setByOffset(1024, {
 *   type: PackObjectType.OBJ_BLOB,
 *   data: blobData,
 *   size: blobData.length
 * });
 *
 * // Later, retrieve the cached base
 * const base = cache.getByOffset(1024);
 * if (base) {
 *   const target = applyDelta(base.data, deltaData);
 * }
 *
 * // Check cache statistics
 * const stats = cache.getStats();
 * console.log(`Hit rate: ${stats.hitRate}%`);
 * ```
 *
 * @example Thin pack support
 * ```typescript
 * // Pre-populate cache with client-side objects for thin pack resolution
 * for (const [sha, data] of clientObjects) {
 *   cache.setBySha(sha, {
 *     type: getObjectType(sha),
 *     data: data,
 *     size: data.length
 *   });
 * }
 *
 * // Now thin pack deltas referencing these bases can be resolved
 * const base = cache.getBySha(deltaBaseSha);
 * ```
 */
export class DeltaBaseCache {
  private cache: LRUCache<string, DeltaBaseCacheEntry>

  /**
   * Creates a new DeltaBaseCache instance.
   *
   * @param options - Configuration options for the cache
   *
   * @example
   * ```typescript
   * // Create with default settings (96MB limit)
   * const cache = new DeltaBaseCache();
   *
   * // Create with custom limits
   * const customCache = new DeltaBaseCache({
   *   maxBytes: 128 * 1024 * 1024, // 128MB
   *   maxCount: 5000,
   *   onEvict: (key, entry) => console.log(`Evicted ${key}`)
   * });
   * ```
   */
  constructor(options: DeltaBaseCacheOptions = {}) {
    const maxBytes = options.maxBytes ?? 96 * 1024 * 1024 // Git's default: 96MB
    const maxCount = options.maxCount ?? Infinity
    const defaultTTL = options.defaultTTL
    const onEvict = options.onEvict

    // Build cache options, only including defined properties
    const cacheOptions: CacheOptions = {
      sizeCalculator: <T>(value: T): number => {
        const entry = value as unknown as DeltaBaseCacheEntry
        return entry.size
      }
    }

    // Set properties conditionally to satisfy exactOptionalPropertyTypes
    if (maxBytes !== undefined) {
      cacheOptions.maxBytes = maxBytes
    }
    if (maxCount !== undefined) {
      cacheOptions.maxCount = maxCount
    }
    if (defaultTTL !== undefined) {
      cacheOptions.defaultTTL = defaultTTL
    }
    if (onEvict !== undefined) {
      cacheOptions.onEvict = <K, V>(key: K, value: V, reason: string) => {
        onEvict(key as string, value as DeltaBaseCacheEntry, reason)
      }
    }

    this.cache = new LRUCache<string, DeltaBaseCacheEntry>(cacheOptions)
  }

  /**
   * Creates a cache key for an offset-based lookup.
   *
   * @param offset - Byte offset within the pack file
   * @returns Formatted cache key
   * @internal
   */
  private offsetKey(offset: number): string {
    return `offset:${offset}`
  }

  /**
   * Creates a cache key for a SHA-based lookup.
   *
   * @param sha - 40-character hex SHA-1
   * @returns Formatted cache key
   * @internal
   */
  private shaKey(sha: string): string {
    return `sha:${sha.toLowerCase()}`
  }

  /**
   * Gets a cached base object by pack offset.
   *
   * @description
   * Used for OFS_DELTA objects where the base is referenced by
   * its byte offset within the same pack file.
   *
   * @param offset - Byte offset of the base object in the pack
   * @returns The cached entry or undefined if not found
   *
   * @example
   * ```typescript
   * const baseOffset = currentOffset - deltaOffset;
   * let base = cache.getByOffset(baseOffset);
   * if (!base) {
   *   base = await resolvePackObject(packData, baseOffset);
   *   cache.setByOffset(baseOffset, base);
   * }
   * ```
   */
  getByOffset(offset: number): DeltaBaseCacheEntry | undefined {
    return this.cache.get(this.offsetKey(offset))
  }

  /**
   * Caches a base object by pack offset.
   *
   * @description
   * Stores a resolved base object keyed by its pack file offset.
   * Used when processing OFS_DELTA objects.
   *
   * @param offset - Byte offset of the base object in the pack
   * @param entry - The resolved base object to cache
   * @returns true if successfully cached, false if entry too large
   *
   * @example
   * ```typescript
   * const base = await resolvePackObject(packData, baseOffset);
   * cache.setByOffset(baseOffset, {
   *   type: base.type,
   *   data: base.data,
   *   size: base.data.length
   * });
   * ```
   */
  setByOffset(offset: number, entry: DeltaBaseCacheEntry): boolean {
    return this.cache.set(this.offsetKey(offset), entry)
  }

  /**
   * Gets a cached base object by SHA-1.
   *
   * @description
   * Used for REF_DELTA objects where the base is referenced by
   * its SHA-1 hash, or for thin pack resolution where external
   * bases are pre-populated.
   *
   * @param sha - 40-character hex SHA-1 of the base object
   * @returns The cached entry or undefined if not found
   *
   * @example
   * ```typescript
   * const base = cache.getBySha(deltaBaseSha);
   * if (base) {
   *   const target = applyDelta(base.data, deltaData);
   * }
   * ```
   */
  getBySha(sha: string): DeltaBaseCacheEntry | undefined {
    return this.cache.get(this.shaKey(sha))
  }

  /**
   * Caches a base object by SHA-1.
   *
   * @description
   * Stores a resolved base object keyed by its SHA-1 hash.
   * Used for REF_DELTA resolution and thin pack support.
   *
   * @param sha - 40-character hex SHA-1 of the base object
   * @param entry - The resolved base object to cache
   * @returns true if successfully cached, false if entry too large
   *
   * @example
   * ```typescript
   * // Pre-populate for thin pack resolution
   * cache.setBySha(objectSha, {
   *   type: PackObjectType.OBJ_BLOB,
   *   data: objectData,
   *   size: objectData.length
   * });
   * ```
   */
  setBySha(sha: string, entry: DeltaBaseCacheEntry): boolean {
    return this.cache.set(this.shaKey(sha), entry)
  }

  /**
   * Checks if a base object is cached by offset.
   *
   * @param offset - Byte offset to check
   * @returns true if the offset is cached
   */
  hasByOffset(offset: number): boolean {
    return this.cache.has(this.offsetKey(offset))
  }

  /**
   * Checks if a base object is cached by SHA.
   *
   * @param sha - SHA-1 to check
   * @returns true if the SHA is cached
   */
  hasBySha(sha: string): boolean {
    return this.cache.has(this.shaKey(sha))
  }

  /**
   * Gets or computes a base object by offset.
   *
   * @description
   * Convenience method that checks the cache first and only calls
   * the resolver if the base is not cached. The resolved base is
   * automatically cached for future lookups.
   *
   * @param offset - Byte offset of the base object
   * @param resolver - Function to resolve the base if not cached
   * @returns The cached or newly resolved base entry
   *
   * @example
   * ```typescript
   * const base = await cache.getOrResolveByOffset(baseOffset, async () => {
   *   const resolved = await resolvePackObject(packData, baseOffset);
   *   return {
   *     type: resolved.type,
   *     data: resolved.data,
   *     size: resolved.data.length
   *   };
   * });
   * ```
   */
  async getOrResolveByOffset(
    offset: number,
    resolver: () => Promise<DeltaBaseCacheEntry>
  ): Promise<DeltaBaseCacheEntry> {
    const cached = this.getByOffset(offset)
    if (cached) {
      return cached
    }

    const resolved = await resolver()
    this.setByOffset(offset, resolved)
    return resolved
  }

  /**
   * Gets or computes a base object by SHA.
   *
   * @description
   * Convenience method that checks the cache first and only calls
   * the resolver if the base is not cached. The resolved base is
   * automatically cached for future lookups.
   *
   * @param sha - SHA-1 of the base object
   * @param resolver - Function to resolve the base if not cached
   * @returns The cached or newly resolved base entry
   *
   * @example
   * ```typescript
   * const base = await cache.getOrResolveBySha(baseSha, async () => {
   *   const obj = await objectStore.read(baseSha);
   *   return {
   *     type: obj.type,
   *     data: obj.data,
   *     size: obj.data.length
   *   };
   * });
   * ```
   */
  async getOrResolveBySha(
    sha: string,
    resolver: () => Promise<DeltaBaseCacheEntry>
  ): Promise<DeltaBaseCacheEntry> {
    const cached = this.getBySha(sha)
    if (cached) {
      return cached
    }

    const resolved = await resolver()
    this.setBySha(sha, resolved)
    return resolved
  }

  /**
   * Pre-populates the cache with external bases for thin pack resolution.
   *
   * @description
   * When receiving a thin pack, the server sends deltas that reference
   * objects the client already has. This method pre-populates the cache
   * with those client-side objects so the thin pack can be resolved.
   *
   * @param bases - Map of SHA-1 to object data and type
   *
   * @example
   * ```typescript
   * // Client advertises 'have' objects during negotiation
   * const clientBases = new Map();
   * for (const sha of haveObjects) {
   *   const obj = await localStore.read(sha);
   *   clientBases.set(sha, { type: obj.type, data: obj.data });
   * }
   *
   * cache.preloadExternalBases(clientBases);
   *
   * // Now thin pack deltas can be resolved
   * ```
   */
  preloadExternalBases(
    bases: Map<string, { type: PackObjectType; data: Uint8Array }>
  ): void {
    bases.forEach((obj, sha) => {
      this.setBySha(sha, {
        type: obj.type,
        data: obj.data,
        size: obj.data.length
      })
    })
  }

  /**
   * Clears all cached entries.
   *
   * @description
   * Removes all entries from the cache. Use this when starting
   * to process a new pack file or to free memory.
   */
  clear(): void {
    this.cache.clear()
  }

  /**
   * Removes expired entries from the cache.
   *
   * @description
   * If TTL is configured, this removes entries that have expired.
   * Call periodically for long-running processes.
   *
   * @returns Number of entries removed
   */
  prune(): number {
    return this.cache.prune()
  }

  /**
   * Gets cache statistics.
   *
   * @description
   * Returns metrics about cache performance including hit rate,
   * entry count, byte usage, and eviction count.
   *
   * @returns Cache statistics
   *
   * @example
   * ```typescript
   * const stats = cache.getStats();
   * console.log(`Hit rate: ${stats.hitRate}%`);
   * console.log(`Cached: ${stats.baseCount} bases, ${stats.totalBaseBytes} bytes`);
   * console.log(`Evictions: ${stats.evictions}`);
   * ```
   */
  getStats(): DeltaBaseCacheStats {
    const baseStats = this.cache.getStats()
    return {
      ...baseStats,
      baseCount: baseStats.count,
      totalBaseBytes: baseStats.bytes,
      avgBaseSize: baseStats.count > 0 ? Math.round(baseStats.bytes / baseStats.count) : 0
    }
  }

  /**
   * Resets cache statistics.
   *
   * @description
   * Resets hit, miss, and eviction counters without clearing the cache.
   * Useful for measuring performance over specific time periods.
   */
  resetStats(): void {
    this.cache.resetStats()
  }

  /**
   * Gets the current number of cached entries.
   */
  get size(): number {
    return this.cache.size
  }

  /**
   * Gets the current byte size of cached data.
   */
  get bytes(): number {
    return this.cache.bytes
  }

  /**
   * Resizes the cache limits.
   *
   * @description
   * Adjusts the cache size limits. If the current cache exceeds
   * the new limits, LRU entries are evicted.
   *
   * @param options - New size limits
   *
   * @example
   * ```typescript
   * // Reduce cache size under memory pressure
   * cache.resize({ maxBytes: 32 * 1024 * 1024 }); // 32MB
   *
   * // Increase limit when more memory is available
   * cache.resize({ maxBytes: 128 * 1024 * 1024 }); // 128MB
   * ```
   */
  resize(options: Pick<DeltaBaseCacheOptions, 'maxBytes' | 'maxCount'>): void {
    const resizeOptions: Pick<CacheOptions, 'maxBytes' | 'maxCount'> = {}
    if (options.maxBytes !== undefined) {
      resizeOptions.maxBytes = options.maxBytes
    }
    if (options.maxCount !== undefined) {
      resizeOptions.maxCount = options.maxCount
    }
    this.cache.resize(resizeOptions)
  }
}

/**
 * Creates a DeltaBaseCache with Git's default settings.
 *
 * @description
 * Convenience function to create a cache with Git's default
 * delta base cache limit of 96MB.
 *
 * @returns A new DeltaBaseCache with default settings
 *
 * @example
 * ```typescript
 * const cache = createDefaultDeltaBaseCache();
 * ```
 */
export function createDefaultDeltaBaseCache(): DeltaBaseCache {
  return new DeltaBaseCache({
    maxBytes: 96 * 1024 * 1024 // Git's default
  })
}

/**
 * Creates a DeltaBaseCache optimized for memory-constrained environments.
 *
 * @description
 * Creates a smaller cache suitable for environments with limited
 * memory, such as serverless functions or edge workers.
 *
 * @param maxMB - Maximum cache size in megabytes (default: 16MB)
 * @returns A new DeltaBaseCache with constrained settings
 *
 * @example
 * ```typescript
 * // For serverless with limited memory
 * const cache = createSmallDeltaBaseCache(8); // 8MB limit
 * ```
 */
export function createSmallDeltaBaseCache(maxMB: number = 16): DeltaBaseCache {
  return new DeltaBaseCache({
    maxBytes: maxMB * 1024 * 1024,
    maxCount: 1000 // Also limit count for predictable memory
  })
}

/**
 * Creates a DeltaBaseCache optimized for large repository operations.
 *
 * @description
 * Creates a larger cache suitable for processing large repositories
 * or deep delta chains.
 *
 * @param maxMB - Maximum cache size in megabytes (default: 256MB)
 * @returns A new DeltaBaseCache with larger limits
 *
 * @example
 * ```typescript
 * // For large repository clones
 * const cache = createLargeDeltaBaseCache(512); // 512MB limit
 * ```
 */
export function createLargeDeltaBaseCache(maxMB: number = 256): DeltaBaseCache {
  return new DeltaBaseCache({
    maxBytes: maxMB * 1024 * 1024
  })
}
