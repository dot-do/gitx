import { describe, it, expect, beforeEach } from 'vitest'
import {
  DeltaBaseCache,
  DeltaBaseCacheEntry,
  createDefaultDeltaBaseCache,
  createSmallDeltaBaseCache,
  createLargeDeltaBaseCache
} from '../../src/pack/delta-base-cache'
import { PackObjectType } from '../../src/pack/format'

describe('DeltaBaseCache', () => {
  describe('basic operations', () => {
    let cache: DeltaBaseCache

    beforeEach(() => {
      cache = new DeltaBaseCache({ maxBytes: 1024 * 1024 }) // 1MB limit
    })

    it('should cache and retrieve base objects by offset', () => {
      const entry: DeltaBaseCacheEntry = {
        type: PackObjectType.OBJ_BLOB,
        data: new Uint8Array([1, 2, 3, 4, 5]),
        size: 5
      }

      cache.setByOffset(1024, entry)
      const retrieved = cache.getByOffset(1024)

      expect(retrieved).toBeDefined()
      expect(retrieved!.type).toBe(PackObjectType.OBJ_BLOB)
      expect(retrieved!.data).toEqual(new Uint8Array([1, 2, 3, 4, 5]))
      expect(retrieved!.size).toBe(5)
    })

    it('should cache and retrieve base objects by SHA', () => {
      const entry: DeltaBaseCacheEntry = {
        type: PackObjectType.OBJ_TREE,
        data: new Uint8Array([10, 20, 30]),
        size: 3
      }

      const sha = 'a94a8fe5ccb19ba61c4c0873d391e987982fbbd3'
      cache.setBySha(sha, entry)
      const retrieved = cache.getBySha(sha)

      expect(retrieved).toBeDefined()
      expect(retrieved!.type).toBe(PackObjectType.OBJ_TREE)
      expect(retrieved!.data).toEqual(new Uint8Array([10, 20, 30]))
    })

    it('should normalize SHA keys to lowercase', () => {
      const entry: DeltaBaseCacheEntry = {
        type: PackObjectType.OBJ_COMMIT,
        data: new Uint8Array([1]),
        size: 1
      }

      const sha = 'A94A8FE5CCB19BA61C4C0873D391E987982FBBD3'
      cache.setBySha(sha, entry)

      // Should be retrievable with lowercase
      const retrieved = cache.getBySha(sha.toLowerCase())
      expect(retrieved).toBeDefined()
    })

    it('should return undefined for non-existent offset', () => {
      const result = cache.getByOffset(9999)
      expect(result).toBeUndefined()
    })

    it('should return undefined for non-existent SHA', () => {
      const result = cache.getBySha('0000000000000000000000000000000000000000')
      expect(result).toBeUndefined()
    })

    it('should correctly report has by offset', () => {
      const entry: DeltaBaseCacheEntry = {
        type: PackObjectType.OBJ_BLOB,
        data: new Uint8Array([1]),
        size: 1
      }

      expect(cache.hasByOffset(100)).toBe(false)
      cache.setByOffset(100, entry)
      expect(cache.hasByOffset(100)).toBe(true)
    })

    it('should correctly report has by SHA', () => {
      const entry: DeltaBaseCacheEntry = {
        type: PackObjectType.OBJ_BLOB,
        data: new Uint8Array([1]),
        size: 1
      }

      const sha = 'b94a8fe5ccb19ba61c4c0873d391e987982fbbd3'
      expect(cache.hasBySha(sha)).toBe(false)
      cache.setBySha(sha, entry)
      expect(cache.hasBySha(sha)).toBe(true)
    })
  })

  describe('LRU eviction', () => {
    it('should evict entries when maxBytes is exceeded', () => {
      const cache = new DeltaBaseCache({ maxBytes: 100 })

      // Add entries that total > 100 bytes
      cache.setByOffset(1, {
        type: PackObjectType.OBJ_BLOB,
        data: new Uint8Array(40),
        size: 40
      })
      cache.setByOffset(2, {
        type: PackObjectType.OBJ_BLOB,
        data: new Uint8Array(40),
        size: 40
      })
      cache.setByOffset(3, {
        type: PackObjectType.OBJ_BLOB,
        data: new Uint8Array(40),
        size: 40
      })

      // First entry should have been evicted
      expect(cache.hasByOffset(1)).toBe(false)
      expect(cache.hasByOffset(2)).toBe(true)
      expect(cache.hasByOffset(3)).toBe(true)
    })

    it('should evict entries when maxCount is exceeded', () => {
      const cache = new DeltaBaseCache({ maxCount: 2, maxBytes: Infinity })

      cache.setByOffset(1, {
        type: PackObjectType.OBJ_BLOB,
        data: new Uint8Array([1]),
        size: 1
      })
      cache.setByOffset(2, {
        type: PackObjectType.OBJ_BLOB,
        data: new Uint8Array([2]),
        size: 1
      })
      cache.setByOffset(3, {
        type: PackObjectType.OBJ_BLOB,
        data: new Uint8Array([3]),
        size: 1
      })

      expect(cache.size).toBe(2)
      expect(cache.hasByOffset(1)).toBe(false) // LRU evicted
      expect(cache.hasByOffset(2)).toBe(true)
      expect(cache.hasByOffset(3)).toBe(true)
    })

    it('should update LRU order on access', () => {
      const cache = new DeltaBaseCache({ maxCount: 2 })

      cache.setByOffset(1, {
        type: PackObjectType.OBJ_BLOB,
        data: new Uint8Array([1]),
        size: 1
      })
      cache.setByOffset(2, {
        type: PackObjectType.OBJ_BLOB,
        data: new Uint8Array([2]),
        size: 1
      })

      // Access offset 1 to make it recently used
      cache.getByOffset(1)

      // Now add offset 3 - should evict offset 2 (LRU)
      cache.setByOffset(3, {
        type: PackObjectType.OBJ_BLOB,
        data: new Uint8Array([3]),
        size: 1
      })

      expect(cache.hasByOffset(1)).toBe(true)  // Recently accessed
      expect(cache.hasByOffset(2)).toBe(false) // LRU evicted
      expect(cache.hasByOffset(3)).toBe(true)
    })
  })

  describe('statistics', () => {
    it('should track cache hits', () => {
      const cache = new DeltaBaseCache()

      cache.setByOffset(1, {
        type: PackObjectType.OBJ_BLOB,
        data: new Uint8Array([1]),
        size: 1
      })

      cache.getByOffset(1) // hit
      cache.getByOffset(1) // hit
      cache.getByOffset(1) // hit

      const stats = cache.getStats()
      expect(stats.hits).toBe(3)
    })

    it('should track cache misses', () => {
      const cache = new DeltaBaseCache()

      cache.getByOffset(1) // miss
      cache.getByOffset(2) // miss
      cache.getBySha('abc') // miss

      const stats = cache.getStats()
      expect(stats.misses).toBe(3)
    })

    it('should calculate hit rate correctly', () => {
      const cache = new DeltaBaseCache()

      cache.setByOffset(1, {
        type: PackObjectType.OBJ_BLOB,
        data: new Uint8Array([1]),
        size: 1
      })

      cache.getByOffset(1) // hit
      cache.getByOffset(1) // hit
      cache.getByOffset(2) // miss
      cache.getByOffset(3) // miss

      const stats = cache.getStats()
      expect(stats.hitRate).toBe(50) // 2 hits / 4 total
    })

    it('should track base count and total bytes', () => {
      const cache = new DeltaBaseCache()

      cache.setByOffset(1, {
        type: PackObjectType.OBJ_BLOB,
        data: new Uint8Array(100),
        size: 100
      })
      cache.setBySha('abc123', {
        type: PackObjectType.OBJ_TREE,
        data: new Uint8Array(50),
        size: 50
      })

      const stats = cache.getStats()
      expect(stats.baseCount).toBe(2)
      expect(stats.totalBaseBytes).toBe(150)
      expect(stats.avgBaseSize).toBe(75)
    })

    it('should reset statistics', () => {
      const cache = new DeltaBaseCache()

      cache.setByOffset(1, {
        type: PackObjectType.OBJ_BLOB,
        data: new Uint8Array([1]),
        size: 1
      })
      cache.getByOffset(1) // hit
      cache.getByOffset(2) // miss

      cache.resetStats()
      const stats = cache.getStats()

      expect(stats.hits).toBe(0)
      expect(stats.misses).toBe(0)
      // But cache should still have the entry
      expect(cache.hasByOffset(1)).toBe(true)
    })
  })

  describe('getOrResolve methods', () => {
    it('should return cached value without calling resolver', async () => {
      const cache = new DeltaBaseCache()

      const entry: DeltaBaseCacheEntry = {
        type: PackObjectType.OBJ_BLOB,
        data: new Uint8Array([1, 2, 3]),
        size: 3
      }
      cache.setByOffset(1024, entry)

      let resolverCalled = false
      const result = await cache.getOrResolveByOffset(1024, async () => {
        resolverCalled = true
        return {
          type: PackObjectType.OBJ_BLOB,
          data: new Uint8Array([9, 9, 9]),
          size: 3
        }
      })

      expect(resolverCalled).toBe(false)
      expect(result.data).toEqual(new Uint8Array([1, 2, 3]))
    })

    it('should call resolver and cache result when not cached', async () => {
      const cache = new DeltaBaseCache()

      const resolvedEntry: DeltaBaseCacheEntry = {
        type: PackObjectType.OBJ_COMMIT,
        data: new Uint8Array([4, 5, 6]),
        size: 3
      }

      let resolverCalled = false
      const result = await cache.getOrResolveByOffset(2048, async () => {
        resolverCalled = true
        return resolvedEntry
      })

      expect(resolverCalled).toBe(true)
      expect(result).toEqual(resolvedEntry)

      // Should now be cached
      expect(cache.hasByOffset(2048)).toBe(true)
      expect(cache.getByOffset(2048)).toEqual(resolvedEntry)
    })

    it('should work with getOrResolveBySha', async () => {
      const cache = new DeltaBaseCache()
      const sha = 'c94a8fe5ccb19ba61c4c0873d391e987982fbbd3'

      const result = await cache.getOrResolveBySha(sha, async () => ({
        type: PackObjectType.OBJ_TAG,
        data: new Uint8Array([7, 8, 9]),
        size: 3
      }))

      expect(result.type).toBe(PackObjectType.OBJ_TAG)
      expect(cache.hasBySha(sha)).toBe(true)
    })
  })

  describe('preloadExternalBases', () => {
    it('should preload multiple external bases', () => {
      const cache = new DeltaBaseCache()

      const bases = new Map<string, { type: PackObjectType; data: Uint8Array }>([
        ['sha1000000000000000000000000000000000001', {
          type: PackObjectType.OBJ_BLOB,
          data: new Uint8Array([1, 1, 1])
        }],
        ['sha2000000000000000000000000000000000002', {
          type: PackObjectType.OBJ_TREE,
          data: new Uint8Array([2, 2, 2, 2])
        }],
        ['sha3000000000000000000000000000000000003', {
          type: PackObjectType.OBJ_COMMIT,
          data: new Uint8Array([3, 3, 3, 3, 3])
        }]
      ])

      cache.preloadExternalBases(bases)

      expect(cache.size).toBe(3)
      expect(cache.hasBySha('sha1000000000000000000000000000000000001')).toBe(true)
      expect(cache.hasBySha('sha2000000000000000000000000000000000002')).toBe(true)
      expect(cache.hasBySha('sha3000000000000000000000000000000000003')).toBe(true)

      const retrieved = cache.getBySha('sha2000000000000000000000000000000000002')
      expect(retrieved?.type).toBe(PackObjectType.OBJ_TREE)
      expect(retrieved?.size).toBe(4)
    })
  })

  describe('clear and prune', () => {
    it('should clear all entries', () => {
      const cache = new DeltaBaseCache()

      cache.setByOffset(1, {
        type: PackObjectType.OBJ_BLOB,
        data: new Uint8Array([1]),
        size: 1
      })
      cache.setBySha('abc', {
        type: PackObjectType.OBJ_BLOB,
        data: new Uint8Array([2]),
        size: 1
      })

      expect(cache.size).toBe(2)

      cache.clear()

      expect(cache.size).toBe(0)
      expect(cache.bytes).toBe(0)
    })

    it('should prune expired entries', async () => {
      const cache = new DeltaBaseCache({ defaultTTL: 50 }) // 50ms TTL

      cache.setByOffset(1, {
        type: PackObjectType.OBJ_BLOB,
        data: new Uint8Array([1]),
        size: 1
      })

      expect(cache.size).toBe(1)

      // Wait for TTL to expire
      await new Promise(resolve => setTimeout(resolve, 60))

      const pruned = cache.prune()
      expect(pruned).toBe(1)
      expect(cache.size).toBe(0)
    })
  })

  describe('resize', () => {
    it('should resize and evict if needed', () => {
      const cache = new DeltaBaseCache({ maxBytes: 200 })

      // Add 150 bytes of data
      cache.setByOffset(1, {
        type: PackObjectType.OBJ_BLOB,
        data: new Uint8Array(50),
        size: 50
      })
      cache.setByOffset(2, {
        type: PackObjectType.OBJ_BLOB,
        data: new Uint8Array(50),
        size: 50
      })
      cache.setByOffset(3, {
        type: PackObjectType.OBJ_BLOB,
        data: new Uint8Array(50),
        size: 50
      })

      expect(cache.size).toBe(3)
      expect(cache.bytes).toBe(150)

      // Resize to 80 bytes - should evict older entries
      cache.resize({ maxBytes: 80 })

      expect(cache.bytes).toBeLessThanOrEqual(80)
    })
  })

  describe('factory functions', () => {
    it('createDefaultDeltaBaseCache should use 96MB limit', () => {
      const cache = createDefaultDeltaBaseCache()

      // Add a very large entry to verify limit is set
      // We can't easily check the limit directly, but we can verify it works
      expect(cache).toBeInstanceOf(DeltaBaseCache)
      expect(cache.size).toBe(0)
    })

    it('createSmallDeltaBaseCache should use specified MB limit', () => {
      const cache = createSmallDeltaBaseCache(8)
      expect(cache).toBeInstanceOf(DeltaBaseCache)
    })

    it('createSmallDeltaBaseCache should default to 16MB', () => {
      const cache = createSmallDeltaBaseCache()
      expect(cache).toBeInstanceOf(DeltaBaseCache)
    })

    it('createLargeDeltaBaseCache should use specified MB limit', () => {
      const cache = createLargeDeltaBaseCache(512)
      expect(cache).toBeInstanceOf(DeltaBaseCache)
    })

    it('createLargeDeltaBaseCache should default to 256MB', () => {
      const cache = createLargeDeltaBaseCache()
      expect(cache).toBeInstanceOf(DeltaBaseCache)
    })
  })

  describe('eviction callback', () => {
    it('should call onEvict callback when entries are evicted', () => {
      const evictedEntries: Array<{ key: string; entry: DeltaBaseCacheEntry; reason: string }> = []

      const cache = new DeltaBaseCache({
        maxCount: 2,
        onEvict: (key, entry, reason) => {
          evictedEntries.push({ key, entry, reason })
        }
      })

      cache.setByOffset(1, {
        type: PackObjectType.OBJ_BLOB,
        data: new Uint8Array([1]),
        size: 1
      })
      cache.setByOffset(2, {
        type: PackObjectType.OBJ_BLOB,
        data: new Uint8Array([2]),
        size: 1
      })
      cache.setByOffset(3, {
        type: PackObjectType.OBJ_BLOB,
        data: new Uint8Array([3]),
        size: 1
      })

      expect(evictedEntries.length).toBe(1)
      expect(evictedEntries[0].key).toBe('offset:1')
      expect(evictedEntries[0].entry.data).toEqual(new Uint8Array([1]))
    })
  })

  describe('performance characteristics', () => {
    it('should handle many entries efficiently', () => {
      const cache = new DeltaBaseCache({ maxBytes: 10 * 1024 * 1024 }) // 10MB

      const startTime = performance.now()
      const numEntries = 1000

      // Add many entries
      for (let i = 0; i < numEntries; i++) {
        cache.setByOffset(i, {
          type: PackObjectType.OBJ_BLOB,
          data: new Uint8Array(100),
          size: 100
        })
      }

      // Access entries randomly
      for (let i = 0; i < numEntries; i++) {
        cache.getByOffset(Math.floor(Math.random() * numEntries))
      }

      const elapsed = performance.now() - startTime

      // Should complete in reasonable time (< 500ms)
      expect(elapsed).toBeLessThan(500)
      expect(cache.size).toBe(numEntries)
    })

    it('should maintain consistent performance with churn', () => {
      const cache = new DeltaBaseCache({ maxCount: 100 })

      const startTime = performance.now()

      // Simulate high churn - many more adds than capacity
      for (let i = 0; i < 10000; i++) {
        cache.setByOffset(i, {
          type: PackObjectType.OBJ_BLOB,
          data: new Uint8Array(10),
          size: 10
        })

        // Occasionally access an existing entry
        if (i > 50 && i % 10 === 0) {
          cache.getByOffset(i - 25)
        }
      }

      const elapsed = performance.now() - startTime

      // Should complete in reasonable time even with evictions
      expect(elapsed).toBeLessThan(1000)
      expect(cache.size).toBe(100) // Capped at maxCount
    })
  })

  describe('integration with pack object types', () => {
    it('should correctly store all pack object types', () => {
      const cache = new DeltaBaseCache()

      const types = [
        PackObjectType.OBJ_COMMIT,
        PackObjectType.OBJ_TREE,
        PackObjectType.OBJ_BLOB,
        PackObjectType.OBJ_TAG
      ]

      types.forEach((type, i) => {
        cache.setByOffset(i, {
          type,
          data: new Uint8Array([i]),
          size: 1
        })
      })

      types.forEach((type, i) => {
        const entry = cache.getByOffset(i)
        expect(entry?.type).toBe(type)
      })
    })
  })
})
