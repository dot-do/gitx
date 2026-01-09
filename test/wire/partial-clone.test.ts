/**
 * Partial Clone Implementation Tests
 *
 * Comprehensive tests for partial clone functionality including:
 * - Filter specification parsing (blob:none, blob:limit, tree:depth, etc.)
 * - Filter validation and error handling
 * - Object filtering based on type and size
 * - Combined filter handling
 * - Protocol line generation and parsing
 * - Promisor remote management
 * - Lazy object fetching
 */

import { describe, it, expect, beforeEach } from 'vitest'
import {
  parseFilterSpec,
  validateFilterSpec,
  parseSize,
  formatSize,
  shouldFilterObject,
  applyFilter,
  generateFilterLine,
  parseFilterLine,
  createPromisorRemote,
  generatePromisorConfig,
  createLazyFetchRequest,
  batchLazyFetchRequests,
  getFilterSummary,
  isFilterSupported,
  FilterSpec,
  BlobNoneFilter,
  BlobLimitFilter,
  TreeDepthFilter,
  SparseOidFilter,
  CombineFilter,
  FilterStats,
} from '../../src/wire/partial-clone'
import type { ObjectStore } from '../../src/wire/upload-pack'

// ============================================================================
// Test Helpers
// ============================================================================

const encoder = new TextEncoder()

// Sample SHA-1 hashes
const SHA1_BLOB_SMALL = 'a'.repeat(40)
const SHA1_BLOB_LARGE = 'b'.repeat(40)
const SHA1_TREE_ROOT = 'c'.repeat(40)
const SHA1_TREE_DEEP = 'd'.repeat(40)
const SHA1_COMMIT = 'e'.repeat(40)
const SHA1_TAG = 'f'.repeat(40)
const SHA1_SPARSE = '1'.repeat(40)

/**
 * Create a mock object store for testing
 */
function createMockStore(): ObjectStore {
  const objects = new Map<string, { type: 'blob' | 'tree' | 'commit' | 'tag'; data: Uint8Array }>([
    // Small blob (100 bytes)
    [SHA1_BLOB_SMALL, { type: 'blob', data: new Uint8Array(100) }],
    // Large blob (2MB)
    [SHA1_BLOB_LARGE, { type: 'blob', data: new Uint8Array(2 * 1024 * 1024) }],
    // Trees
    [SHA1_TREE_ROOT, { type: 'tree', data: new Uint8Array(50) }],
    [SHA1_TREE_DEEP, { type: 'tree', data: new Uint8Array(50) }],
    // Commit
    [SHA1_COMMIT, { type: 'commit', data: encoder.encode('tree abc\n\nTest commit') }],
    // Tag
    [SHA1_TAG, { type: 'tag', data: encoder.encode('object abc\ntype commit\n\nv1.0') }],
  ])

  return {
    async getObject(sha: string) {
      return objects.get(sha) || null
    },
    async hasObject(sha: string) {
      return objects.has(sha)
    },
    async getCommitParents(_sha: string) {
      return []
    },
    async getRefs() {
      return [{ name: 'refs/heads/main', sha: SHA1_COMMIT }]
    },
    async getReachableObjects(_sha: string) {
      return Array.from(objects.keys())
    },
  }
}

// ============================================================================
// Filter Parsing Tests
// ============================================================================

describe('Filter Specification Parsing', () => {
  describe('blob:none filter', () => {
    it('should parse blob:none filter', () => {
      const filter = parseFilterSpec('blob:none')

      expect(filter.type).toBe('blob:none')
      expect(filter.raw).toBe('blob:none')
    })

    it('should handle whitespace around blob:none', () => {
      const filter = parseFilterSpec('  blob:none  ')

      expect(filter.type).toBe('blob:none')
    })
  })

  describe('blob:limit filter', () => {
    it('should parse blob:limit with bytes', () => {
      const filter = parseFilterSpec('blob:limit=1024') as BlobLimitFilter

      expect(filter.type).toBe('blob:limit')
      expect(filter.limit).toBe(1024)
    })

    it('should parse blob:limit with k suffix', () => {
      const filter = parseFilterSpec('blob:limit=1k') as BlobLimitFilter

      expect(filter.type).toBe('blob:limit')
      expect(filter.limit).toBe(1024)
    })

    it('should parse blob:limit with m suffix', () => {
      const filter = parseFilterSpec('blob:limit=5m') as BlobLimitFilter

      expect(filter.type).toBe('blob:limit')
      expect(filter.limit).toBe(5 * 1024 * 1024)
    })

    it('should parse blob:limit with g suffix', () => {
      const filter = parseFilterSpec('blob:limit=2g') as BlobLimitFilter

      expect(filter.type).toBe('blob:limit')
      expect(filter.limit).toBe(2 * 1024 * 1024 * 1024)
    })

    it('should handle uppercase size suffix', () => {
      const filter = parseFilterSpec('blob:limit=1M') as BlobLimitFilter

      expect(filter.limit).toBe(1024 * 1024)
    })

    it('should throw for invalid size format', () => {
      expect(() => parseFilterSpec('blob:limit=abc')).toThrow('Invalid blob limit')
    })

    it('should throw for negative size', () => {
      expect(() => parseFilterSpec('blob:limit=-100')).toThrow('Invalid blob limit')
    })
  })

  describe('tree:depth filter', () => {
    it('should parse tree:0 filter', () => {
      const filter = parseFilterSpec('tree:0') as TreeDepthFilter

      expect(filter.type).toBe('tree:depth')
      expect(filter.depth).toBe(0)
    })

    it('should parse tree:1 filter', () => {
      const filter = parseFilterSpec('tree:1') as TreeDepthFilter

      expect(filter.type).toBe('tree:depth')
      expect(filter.depth).toBe(1)
    })

    it('should parse tree:none as tree:0', () => {
      const filter = parseFilterSpec('tree:none') as TreeDepthFilter

      expect(filter.type).toBe('tree:depth')
      expect(filter.depth).toBe(0)
    })

    it('should throw for invalid depth', () => {
      expect(() => parseFilterSpec('tree:abc')).toThrow('Invalid tree depth')
    })

    it('should throw for negative depth', () => {
      expect(() => parseFilterSpec('tree:-1')).toThrow('Invalid tree depth')
    })
  })

  describe('sparse:oid filter', () => {
    it('should parse sparse:oid filter', () => {
      const oid = SHA1_SPARSE
      const filter = parseFilterSpec(`sparse:oid=${oid}`) as SparseOidFilter

      expect(filter.type).toBe('sparse:oid')
      expect(filter.oid).toBe(oid.toLowerCase())
    })

    it('should normalize oid to lowercase', () => {
      const oid = 'A'.repeat(40)
      const filter = parseFilterSpec(`sparse:oid=${oid}`) as SparseOidFilter

      expect(filter.oid).toBe('a'.repeat(40))
    })

    it('should throw for invalid oid', () => {
      expect(() => parseFilterSpec('sparse:oid=invalid')).toThrow('Invalid OID')
    })

    it('should throw for short oid', () => {
      expect(() => parseFilterSpec('sparse:oid=abc123')).toThrow('Invalid OID')
    })
  })

  describe('combine filter', () => {
    it('should parse combined blob:none+tree:0', () => {
      const filter = parseFilterSpec('combine:blob:none+tree:0') as CombineFilter

      expect(filter.type).toBe('combine')
      expect(filter.filters).toHaveLength(2)
      expect(filter.filters[0].type).toBe('blob:none')
      expect(filter.filters[1].type).toBe('tree:depth')
      expect((filter.filters[1] as TreeDepthFilter).depth).toBe(0)
    })

    it('should parse combined blob:limit+tree:1', () => {
      const filter = parseFilterSpec('combine:blob:limit=1m+tree:1') as CombineFilter

      expect(filter.type).toBe('combine')
      expect(filter.filters).toHaveLength(2)
      expect((filter.filters[0] as BlobLimitFilter).limit).toBe(1024 * 1024)
      expect((filter.filters[1] as TreeDepthFilter).depth).toBe(1)
    })

    it('should throw for combine with single filter', () => {
      expect(() => parseFilterSpec('combine:blob:none')).toThrow('at least two filters')
    })

    it('should throw for empty combine', () => {
      expect(() => parseFilterSpec('combine:')).toThrow('Empty combine filter')
    })
  })

  describe('error handling', () => {
    it('should throw for empty filter', () => {
      expect(() => parseFilterSpec('')).toThrow('Empty filter specification')
    })

    it('should throw for unknown filter', () => {
      expect(() => parseFilterSpec('unknown:filter')).toThrow('Unknown filter specification')
    })

    it('should throw for incomplete blob: prefix', () => {
      expect(() => parseFilterSpec('blob:')).toThrow('Unknown filter specification')
    })
  })
})

// ============================================================================
// Size Parsing Tests
// ============================================================================

describe('Size Parsing and Formatting', () => {
  describe('parseSize', () => {
    it('should parse plain bytes', () => {
      expect(parseSize('1024')).toBe(1024)
      expect(parseSize('0')).toBe(0)
      expect(parseSize('999999')).toBe(999999)
    })

    it('should parse k suffix', () => {
      expect(parseSize('1k')).toBe(1024)
      expect(parseSize('5k')).toBe(5120)
      expect(parseSize('1K')).toBe(1024)
    })

    it('should parse m suffix', () => {
      expect(parseSize('1m')).toBe(1048576)
      expect(parseSize('10m')).toBe(10485760)
      expect(parseSize('1M')).toBe(1048576)
    })

    it('should parse g suffix', () => {
      expect(parseSize('1g')).toBe(1073741824)
      expect(parseSize('2g')).toBe(2147483648)
      expect(parseSize('1G')).toBe(1073741824)
    })

    it('should return -1 for invalid input', () => {
      expect(parseSize('abc')).toBe(-1)
      expect(parseSize('-1')).toBe(-1)
      expect(parseSize('1.5m')).toBe(-1)
      expect(parseSize('')).toBe(-1)
    })
  })

  describe('formatSize', () => {
    it('should format bytes without suffix', () => {
      expect(formatSize(100)).toBe('100')
      expect(formatSize(500)).toBe('500')
    })

    it('should format k suffix', () => {
      expect(formatSize(1024)).toBe('1k')
      expect(formatSize(5120)).toBe('5k')
    })

    it('should format m suffix', () => {
      expect(formatSize(1048576)).toBe('1m')
      expect(formatSize(10485760)).toBe('10m')
    })

    it('should format g suffix', () => {
      expect(formatSize(1073741824)).toBe('1g')
      expect(formatSize(2147483648)).toBe('2g')
    })

    it('should prefer smaller suffix when exact', () => {
      // 1024 bytes = 1k, not 0.001m
      expect(formatSize(1024)).toBe('1k')
    })
  })
})

// ============================================================================
// Filter Validation Tests
// ============================================================================

describe('Filter Validation', () => {
  it('should validate correct filters', () => {
    expect(validateFilterSpec('blob:none').valid).toBe(true)
    expect(validateFilterSpec('blob:limit=1m').valid).toBe(true)
    expect(validateFilterSpec('tree:0').valid).toBe(true)
    expect(validateFilterSpec('combine:blob:none+tree:0').valid).toBe(true)
  })

  it('should reject invalid filters', () => {
    expect(validateFilterSpec('invalid').valid).toBe(false)
    expect(validateFilterSpec('invalid').error).toContain('Unknown filter')
  })

  it('should return error message for invalid filters', () => {
    const result = validateFilterSpec('blob:limit=abc')
    expect(result.valid).toBe(false)
    expect(result.error).toContain('Invalid blob limit')
  })

  it('should check if filter is supported', () => {
    expect(isFilterSupported(parseFilterSpec('blob:none'))).toBe(true)
    expect(isFilterSupported(parseFilterSpec('blob:limit=1m'))).toBe(true)
    expect(isFilterSupported(parseFilterSpec('tree:0'))).toBe(true)
    expect(isFilterSupported(parseFilterSpec('combine:blob:none+tree:0'))).toBe(true)
  })
})

// ============================================================================
// Object Filtering Tests
// ============================================================================

describe('Object Filtering', () => {
  describe('shouldFilterObject', () => {
    it('should never filter commits', () => {
      const filter = parseFilterSpec('blob:none')
      expect(shouldFilterObject(filter, 'commit', 1000)).toBe(false)
    })

    it('should never filter tags', () => {
      const filter = parseFilterSpec('blob:none')
      expect(shouldFilterObject(filter, 'tag', 1000)).toBe(false)
    })

    describe('blob:none filter', () => {
      const filter = parseFilterSpec('blob:none')

      it('should filter all blobs', () => {
        expect(shouldFilterObject(filter, 'blob', 100)).toBe(true)
        expect(shouldFilterObject(filter, 'blob', 0)).toBe(true)
      })

      it('should not filter trees', () => {
        expect(shouldFilterObject(filter, 'tree', 100)).toBe(false)
      })
    })

    describe('blob:limit filter', () => {
      const filter = parseFilterSpec('blob:limit=1m')

      it('should filter blobs above limit', () => {
        expect(shouldFilterObject(filter, 'blob', 2 * 1024 * 1024)).toBe(true)
      })

      it('should not filter blobs below limit', () => {
        expect(shouldFilterObject(filter, 'blob', 100)).toBe(false)
        expect(shouldFilterObject(filter, 'blob', 1024 * 1024)).toBe(false)
      })

      it('should not filter if size is undefined', () => {
        expect(shouldFilterObject(filter, 'blob', undefined)).toBe(false)
      })
    })

    describe('tree:depth filter', () => {
      const filter = parseFilterSpec('tree:0')

      it('should filter trees beyond depth', () => {
        expect(shouldFilterObject(filter, 'tree', undefined, undefined, 1)).toBe(true)
        expect(shouldFilterObject(filter, 'tree', undefined, undefined, 5)).toBe(true)
      })

      it('should not filter trees at or below depth', () => {
        expect(shouldFilterObject(filter, 'tree', undefined, undefined, 0)).toBe(false)
      })

      it('should not filter if depth is undefined', () => {
        expect(shouldFilterObject(filter, 'tree', undefined, undefined, undefined)).toBe(false)
      })
    })

    describe('combine filter', () => {
      const filter = parseFilterSpec('combine:blob:none+tree:0')

      it('should filter if any sub-filter matches', () => {
        // blob:none matches
        expect(shouldFilterObject(filter, 'blob', 100)).toBe(true)
        // tree:0 matches
        expect(shouldFilterObject(filter, 'tree', undefined, undefined, 1)).toBe(true)
      })

      it('should not filter if no sub-filter matches', () => {
        expect(shouldFilterObject(filter, 'commit', 1000)).toBe(false)
        expect(shouldFilterObject(filter, 'tree', undefined, undefined, 0)).toBe(false)
      })
    })
  })

  describe('applyFilter', () => {
    it('should separate included and filtered objects', async () => {
      const store = createMockStore()
      const filter = parseFilterSpec('blob:none')
      const objects = [SHA1_BLOB_SMALL, SHA1_BLOB_LARGE, SHA1_TREE_ROOT, SHA1_COMMIT]

      const result = await applyFilter(filter, objects, store)

      expect(result.included).toContain(SHA1_TREE_ROOT)
      expect(result.included).toContain(SHA1_COMMIT)
      expect(result.filtered).toContain(SHA1_BLOB_SMALL)
      expect(result.filtered).toContain(SHA1_BLOB_LARGE)
    })

    it('should apply blob:limit filter correctly', async () => {
      const store = createMockStore()
      const filter = parseFilterSpec('blob:limit=1m')
      const objects = [SHA1_BLOB_SMALL, SHA1_BLOB_LARGE]

      const result = await applyFilter(filter, objects, store)

      expect(result.included).toContain(SHA1_BLOB_SMALL)
      expect(result.filtered).toContain(SHA1_BLOB_LARGE)
    })

    it('should calculate correct statistics', async () => {
      const store = createMockStore()
      const filter = parseFilterSpec('blob:none')
      const objects = [SHA1_BLOB_SMALL, SHA1_BLOB_LARGE, SHA1_COMMIT]

      const result = await applyFilter(filter, objects, store)

      expect(result.stats.totalObjects).toBe(3)
      expect(result.stats.filteredCount).toBe(2)
      expect(result.stats.includedCount).toBe(1)
      expect(result.stats.bytesSaved).toBeGreaterThan(0)
    })

    it('should include objects not found in store', async () => {
      const store = createMockStore()
      const filter = parseFilterSpec('blob:none')
      const missingOid = 'x'.repeat(40)
      const objects = [missingOid]

      const result = await applyFilter(filter, objects, store)

      expect(result.included).toContain(missingOid)
    })
  })
})

// ============================================================================
// Protocol Integration Tests
// ============================================================================

describe('Protocol Integration', () => {
  describe('generateFilterLine', () => {
    it('should generate correct filter line', () => {
      const filter = parseFilterSpec('blob:none')
      const line = generateFilterLine(filter)

      expect(line).toBe('filter blob:none')
    })

    it('should preserve original filter format', () => {
      const filter = parseFilterSpec('blob:limit=5m')
      const line = generateFilterLine(filter)

      expect(line).toBe('filter blob:limit=5m')
    })
  })

  describe('parseFilterLine', () => {
    it('should parse filter line', () => {
      const filter = parseFilterLine('filter blob:none')

      expect(filter).not.toBeNull()
      expect(filter!.type).toBe('blob:none')
    })

    it('should return null for non-filter lines', () => {
      expect(parseFilterLine('want abc123')).toBeNull()
      expect(parseFilterLine('have def456')).toBeNull()
      expect(parseFilterLine('done')).toBeNull()
    })

    it('should handle whitespace', () => {
      const filter = parseFilterLine('  filter blob:limit=1m  ')

      expect(filter).not.toBeNull()
      expect(filter!.type).toBe('blob:limit')
    })
  })
})

// ============================================================================
// Promisor Remote Tests
// ============================================================================

describe('Promisor Remote Management', () => {
  describe('createPromisorRemote', () => {
    it('should create promisor remote with filter', () => {
      const promisor = createPromisorRemote('origin', 'https://github.com/user/repo', 'blob:none')

      expect(promisor.name).toBe('origin')
      expect(promisor.url).toBe('https://github.com/user/repo')
      expect(promisor.filter).toBe('blob:none')
      expect(promisor.isPromisor).toBe(true)
    })

    it('should create promisor remote without filter', () => {
      const promisor = createPromisorRemote('origin', 'https://github.com/user/repo')

      expect(promisor.filter).toBeUndefined()
      expect(promisor.isPromisor).toBe(true)
    })
  })

  describe('generatePromisorConfig', () => {
    it('should generate config with filter', () => {
      const promisor = createPromisorRemote('origin', 'https://example.com', 'blob:none')
      const config = generatePromisorConfig(promisor)

      expect(config).toContainEqual(['remote.origin.promisor', 'true'])
      expect(config).toContainEqual(['remote.origin.partialCloneFilter', 'blob:none'])
    })

    it('should generate config without filter', () => {
      const promisor = createPromisorRemote('upstream', 'https://example.com')
      const config = generatePromisorConfig(promisor)

      expect(config).toContainEqual(['remote.upstream.promisor', 'true'])
      expect(config.find(c => c[0].includes('partialCloneFilter'))).toBeUndefined()
    })
  })
})

// ============================================================================
// Lazy Fetch Tests
// ============================================================================

describe('Lazy Object Fetching', () => {
  describe('createLazyFetchRequest', () => {
    it('should create basic fetch request', () => {
      const request = createLazyFetchRequest(SHA1_BLOB_SMALL)

      expect(request.oid).toBe(SHA1_BLOB_SMALL.toLowerCase())
      expect(request.type).toBeUndefined()
      expect(request.path).toBeUndefined()
    })

    it('should include type and path when provided', () => {
      const request = createLazyFetchRequest(SHA1_BLOB_SMALL, 'blob', 'src/index.ts')

      expect(request.type).toBe('blob')
      expect(request.path).toBe('src/index.ts')
    })

    it('should normalize oid to lowercase', () => {
      const request = createLazyFetchRequest('A'.repeat(40))

      expect(request.oid).toBe('a'.repeat(40))
    })
  })

  describe('batchLazyFetchRequests', () => {
    it('should deduplicate requests', () => {
      const requests = [
        createLazyFetchRequest(SHA1_BLOB_SMALL),
        createLazyFetchRequest(SHA1_BLOB_SMALL),
        createLazyFetchRequest(SHA1_BLOB_LARGE),
      ]

      const batched = batchLazyFetchRequests(requests)

      expect(batched).toHaveLength(2)
      expect(batched).toContain(SHA1_BLOB_SMALL.toLowerCase())
      expect(batched).toContain(SHA1_BLOB_LARGE.toLowerCase())
    })

    it('should return empty array for no requests', () => {
      const batched = batchLazyFetchRequests([])

      expect(batched).toHaveLength(0)
    })
  })
})

// ============================================================================
// Statistics and Summary Tests
// ============================================================================

describe('Filter Statistics', () => {
  describe('getFilterSummary', () => {
    it('should generate human-readable summary', () => {
      const stats: FilterStats = {
        totalObjects: 100,
        includedCount: 50,
        filteredCount: 50,
        bytesSaved: 5 * 1024 * 1024, // 5MB
      }

      const summary = getFilterSummary(stats)

      expect(summary).toContain('50')
      expect(summary).toContain('100')
      expect(summary).toContain('50%')
      expect(summary).toContain('MB')
    })

    it('should handle KB for smaller savings', () => {
      const stats: FilterStats = {
        totalObjects: 10,
        includedCount: 5,
        filteredCount: 5,
        bytesSaved: 512 * 1024, // 512KB
      }

      const summary = getFilterSummary(stats)

      expect(summary).toContain('KB')
    })

    it('should handle zero objects', () => {
      const stats: FilterStats = {
        totalObjects: 0,
        includedCount: 0,
        filteredCount: 0,
        bytesSaved: 0,
      }

      const summary = getFilterSummary(stats)

      expect(summary).toContain('0%')
    })
  })
})

// ============================================================================
// Integration Tests
// ============================================================================

describe('Integration Tests', () => {
  it('should handle complete partial clone workflow', async () => {
    const store = createMockStore()

    // 1. Parse filter from user input
    const filter = parseFilterSpec('blob:limit=1m')

    // 2. Validate the filter
    const validation = validateFilterSpec('blob:limit=1m')
    expect(validation.valid).toBe(true)

    // 3. Apply filter to objects
    const objects = [SHA1_BLOB_SMALL, SHA1_BLOB_LARGE, SHA1_COMMIT, SHA1_TREE_ROOT]
    const result = await applyFilter(filter, objects, store)

    // 4. Small blob and non-blob objects included
    expect(result.included).toContain(SHA1_BLOB_SMALL)
    expect(result.included).toContain(SHA1_COMMIT)
    expect(result.included).toContain(SHA1_TREE_ROOT)

    // 5. Large blob filtered out
    expect(result.filtered).toContain(SHA1_BLOB_LARGE)

    // 6. Set up promisor remote for lazy fetching
    const promisor = createPromisorRemote('origin', 'https://github.com/user/repo', 'blob:limit=1m')
    const config = generatePromisorConfig(promisor)
    expect(config.length).toBeGreaterThan(0)

    // 7. Create lazy fetch request for filtered object
    const lazyRequest = createLazyFetchRequest(SHA1_BLOB_LARGE, 'blob')
    expect(lazyRequest.oid).toBe(SHA1_BLOB_LARGE)
  })

  it('should handle combined filters correctly', async () => {
    const store = createMockStore()
    const filter = parseFilterSpec('combine:blob:limit=1m+tree:0')
    const objects = [SHA1_BLOB_SMALL, SHA1_BLOB_LARGE, SHA1_TREE_ROOT, SHA1_TREE_DEEP]

    // Need to add tree depth context for proper filtering
    // Since applyFilter doesn't track tree depth, we test shouldFilterObject directly
    expect(shouldFilterObject(filter, 'blob', 2 * 1024 * 1024)).toBe(true) // Large blob filtered
    expect(shouldFilterObject(filter, 'blob', 100)).toBe(false) // Small blob ok
    expect(shouldFilterObject(filter, 'tree', undefined, undefined, 1)).toBe(true) // Deep tree filtered
    expect(shouldFilterObject(filter, 'tree', undefined, undefined, 0)).toBe(false) // Root tree ok
  })

  it('should generate correct protocol lines for negotiation', () => {
    const filter = parseFilterSpec('blob:none')
    const line = generateFilterLine(filter)

    // Should be valid for sending in want request
    expect(line).toBe('filter blob:none')

    // Should be parseable from response
    const parsed = parseFilterLine(line)
    expect(parsed).not.toBeNull()
    expect(parsed!.type).toBe('blob:none')
  })
})
