import { describe, it, expect, vi, beforeEach } from 'vitest'
import {
  // Types
  BundleList,
  BundleEntry,
  BundleListMode,
  BundleDownloadResult,
  BundleVerificationResult,
  BundleApplicationState,
  BundleFetchOptions,

  // Constants
  BUNDLE_SIGNATURE,
  BUNDLE_SIGNATURE_BYTES,
  BUNDLE_V3_SIGNATURE,
  BUNDLE_CONTENT_TYPE,
  DEFAULT_BUNDLE_TIMEOUT,
  MAX_BUNDLE_SIZE,

  // Bundle List Parsing
  parseBundleList,
  formatBundleList,

  // Protocol v2 Command
  buildBundleUriRequest,
  parseBundleUriResponse,

  // Bundle Download and Verification
  downloadBundle,
  verifyBundle,

  // Bundle Selection
  selectBundles,
  resolveBundleDependencies,

  // Capability Negotiation
  supportsBundleUri,
  addBundleUriCapability,

  // State Management
  createBundleApplicationState,
  updateBundleApplicationState,

  // Header Parsing
  parseBundleHeader,
  checkPrerequisites,

  // JSON Format
  parseBundleListJson,
  formatBundleListJson,
} from '../../src/wire/bundle-uri'

// Sample SHA-1 hashes for testing
const SHA1_1 = 'a'.repeat(40)
const SHA1_2 = 'b'.repeat(40)
const SHA1_3 = 'c'.repeat(40)
const SHA1_4 = 'd'.repeat(40)

// Sample bundle list in INI format
const SAMPLE_BUNDLE_LIST_INI = `[bundle]
\tversion = 1
\tmode = all
\theuristic = creationToken

[bundle "base-bundle"]
\turi = https://cdn.example.com/base.bundle
\tcreationToken = 1000

[bundle "incremental-1"]
\turi = https://cdn.example.com/incr1.bundle
\tcreationToken = 2000
\trequiresBundle = base-bundle
`

// Sample bundle header
function createSampleBundleData(refs: Array<{ name: string; oid: string }>, prerequisites: string[] = []): Uint8Array {
  const lines: string[] = [BUNDLE_SIGNATURE.slice(0, -1)] // Remove trailing newline, it's added in header

  for (const prereq of prerequisites) {
    lines.push(`-${prereq}`)
  }

  for (const ref of refs) {
    lines.push(`${ref.oid} ${ref.name}`)
  }

  // Add header terminator and minimal pack data
  const header = lines.join('\n') + '\n\nPACK'
  return new TextEncoder().encode(header)
}

describe('Git Bundle URI Support', () => {
  // ============================================================================
  // Constants
  // ============================================================================
  describe('Constants', () => {
    it('should define bundle signature', () => {
      expect(BUNDLE_SIGNATURE).toBe('# v2 git bundle\n')
    })

    it('should define bundle signature bytes', () => {
      expect(BUNDLE_SIGNATURE_BYTES).toBeInstanceOf(Uint8Array)
      expect(new TextDecoder().decode(BUNDLE_SIGNATURE_BYTES)).toBe(BUNDLE_SIGNATURE)
    })

    it('should define v3 bundle signature', () => {
      expect(BUNDLE_V3_SIGNATURE).toBe('# v3 git bundle\n')
    })

    it('should define bundle content type', () => {
      expect(BUNDLE_CONTENT_TYPE).toBe('application/x-git-bundle')
    })

    it('should define default timeout', () => {
      expect(DEFAULT_BUNDLE_TIMEOUT).toBe(30000)
    })

    it('should define max bundle size', () => {
      expect(MAX_BUNDLE_SIZE).toBe(1024 * 1024 * 1024) // 1GB
    })
  })

  // ============================================================================
  // Bundle List Parsing
  // ============================================================================
  describe('Bundle List Parsing', () => {
    describe('parseBundleList', () => {
      it('should parse basic bundle list', () => {
        const list = parseBundleList(SAMPLE_BUNDLE_LIST_INI)

        expect(list.version).toBe(1)
        expect(list.mode).toBe('all')
        expect(list.heuristic).toBe('creationToken')
        expect(list.bundles).toHaveLength(2)
      })

      it('should parse bundle entries', () => {
        const list = parseBundleList(SAMPLE_BUNDLE_LIST_INI)

        const baseBundle = list.bundles.find(b => b.id === 'base-bundle')
        expect(baseBundle).toBeDefined()
        expect(baseBundle?.uri).toBe('https://cdn.example.com/base.bundle')
        expect(baseBundle?.creationToken).toBe(1000)

        const incrBundle = list.bundles.find(b => b.id === 'incremental-1')
        expect(incrBundle).toBeDefined()
        expect(incrBundle?.uri).toBe('https://cdn.example.com/incr1.bundle')
        expect(incrBundle?.creationToken).toBe(2000)
        expect(incrBundle?.requiresBundle).toBe('base-bundle')
      })

      it('should parse mode = any', () => {
        const ini = `[bundle]
\tversion = 1
\tmode = any

[bundle "cdn1"]
\turi = https://cdn1.example.com/repo.bundle

[bundle "cdn2"]
\turi = https://cdn2.example.com/repo.bundle
`
        const list = parseBundleList(ini)

        expect(list.mode).toBe('any')
        expect(list.bundles).toHaveLength(2)
      })

      it('should parse bundle with filter', () => {
        const ini = `[bundle]
\tversion = 1
\tmode = all

[bundle "partial"]
\turi = https://cdn.example.com/partial.bundle
\tfilter = blob:none
`
        const list = parseBundleList(ini)

        expect(list.bundles[0].filter).toBe('blob:none')
      })

      it('should parse bundle with hash algorithm', () => {
        const ini = `[bundle]
\tversion = 1
\tmode = all

[bundle "sha256-bundle"]
\turi = https://cdn.example.com/sha256.bundle
\thashAlgorithm = sha256
`
        const list = parseBundleList(ini)

        expect(list.bundles[0].hashAlgorithm).toBe('sha256')
      })

      it('should throw for missing version', () => {
        const ini = `[bundle]
\tmode = all

[bundle "test"]
\turi = https://example.com/test.bundle
`
        expect(() => parseBundleList(ini)).toThrow('missing required version')
      })

      it('should ignore comments', () => {
        const ini = `# This is a comment
[bundle]
\tversion = 1
\tmode = all
# Another comment

[bundle "test"]
\turi = https://example.com/test.bundle
`
        const list = parseBundleList(ini)

        expect(list.version).toBe(1)
        expect(list.bundles).toHaveLength(1)
      })

      it('should handle pkt-line encoded input', () => {
        // Proper pkt-line format: length (4 hex chars including the 4 chars themselves) + content
        // "[bundle]\n" = 9 chars + 4 = 13 = 000d
        // "version = 1\n" = 12 chars + 4 = 16 = 0010
        // "mode = all\n" = 11 chars + 4 = 15 = 000f
        const pktLine = '000d[bundle]\n0010version = 1\n000fmode = all\n0000'
        const list = parseBundleList(pktLine)

        expect(list.version).toBe(1)
        expect(list.mode).toBe('all')
      })
    })

    describe('formatBundleList', () => {
      it('should format basic bundle list', () => {
        const list: BundleList = {
          version: 1,
          mode: 'all',
          bundles: [
            { id: 'main', uri: 'https://example.com/main.bundle' },
          ],
        }

        const formatted = formatBundleList(list)

        expect(formatted).toContain('[bundle]')
        expect(formatted).toContain('version = 1')
        expect(formatted).toContain('mode = all')
        expect(formatted).toContain('[bundle "main"]')
        expect(formatted).toContain('uri = https://example.com/main.bundle')
      })

      it('should include heuristic when set', () => {
        const list: BundleList = {
          version: 1,
          mode: 'all',
          heuristic: 'creationToken',
          bundles: [],
        }

        const formatted = formatBundleList(list)

        expect(formatted).toContain('heuristic = creationToken')
      })

      it('should include optional bundle properties', () => {
        const list: BundleList = {
          version: 1,
          mode: 'all',
          bundles: [
            {
              id: 'test',
              uri: 'https://example.com/test.bundle',
              creationToken: 12345,
              filter: 'blob:none',
              requiresBundle: 'base',
              hashAlgorithm: 'sha256',
            },
          ],
        }

        const formatted = formatBundleList(list)

        expect(formatted).toContain('creationToken = 12345')
        expect(formatted).toContain('filter = blob:none')
        expect(formatted).toContain('requiresBundle = base')
        expect(formatted).toContain('hashAlgorithm = sha256')
      })

      it('should format as pkt-line when requested', () => {
        const list: BundleList = {
          version: 1,
          mode: 'all',
          bundles: [],
        }

        const formatted = formatBundleList(list, true)

        // Should start with pkt-line length prefix
        expect(formatted).toMatch(/^[0-9a-f]{4}/)
        // Should end with flush packet
        expect(formatted).toMatch(/0000$/)
      })

      it('should round-trip bundle list', () => {
        const original: BundleList = {
          version: 1,
          mode: 'all',
          heuristic: 'creationToken',
          bundles: [
            {
              id: 'base',
              uri: 'https://cdn.example.com/base.bundle',
              creationToken: 1000,
            },
            {
              id: 'incr',
              uri: 'https://cdn.example.com/incr.bundle',
              creationToken: 2000,
              requiresBundle: 'base',
            },
          ],
        }

        const formatted = formatBundleList(original)
        const parsed = parseBundleList(formatted)

        expect(parsed.version).toBe(original.version)
        expect(parsed.mode).toBe(original.mode)
        expect(parsed.heuristic).toBe(original.heuristic)
        expect(parsed.bundles).toHaveLength(original.bundles.length)
        expect(parsed.bundles[0].id).toBe(original.bundles[0].id)
        expect(parsed.bundles[0].creationToken).toBe(original.bundles[0].creationToken)
      })
    })
  })

  // ============================================================================
  // Protocol v2 Command
  // ============================================================================
  describe('Protocol v2 Command', () => {
    describe('buildBundleUriRequest', () => {
      it('should build basic request', () => {
        const request = buildBundleUriRequest()

        expect(request).toContain('command=bundle-uri')
        expect(request).toContain('0001') // delimiter
        expect(request).toMatch(/0000$/) // flush
      })

      it('should include agent when provided', () => {
        const request = buildBundleUriRequest({ clientAgent: 'gitx.do/1.0' })

        expect(request).toContain('agent=gitx.do/1.0')
      })
    })

    describe('parseBundleUriResponse', () => {
      it('should parse pkt-line response', () => {
        const list = parseBundleUriResponse(SAMPLE_BUNDLE_LIST_INI)

        expect(list.version).toBe(1)
        expect(list.bundles.length).toBeGreaterThan(0)
      })
    })
  })

  // ============================================================================
  // Bundle Download
  // ============================================================================
  describe('Bundle Download', () => {
    describe('downloadBundle', () => {
      it('should download bundle successfully', async () => {
        const mockData = createSampleBundleData([
          { name: 'refs/heads/main', oid: SHA1_1 },
        ])

        const mockFetcher = vi.fn().mockResolvedValue({
          ok: true,
          status: 200,
          headers: new Map([['content-type', BUNDLE_CONTENT_TYPE]]),
          arrayBuffer: () => Promise.resolve(mockData.buffer),
        })

        const result = await downloadBundle('https://example.com/test.bundle', {
          fetcher: mockFetcher as unknown as typeof fetch,
        })

        expect(result.success).toBe(true)
        expect(result.data).toBeDefined()
        expect(result.statusCode).toBe(200)
      })

      it('should handle HTTP errors', async () => {
        const mockFetcher = vi.fn().mockResolvedValue({
          ok: false,
          status: 404,
          statusText: 'Not Found',
        })

        const result = await downloadBundle('https://example.com/test.bundle', {
          fetcher: mockFetcher as unknown as typeof fetch,
        })

        expect(result.success).toBe(false)
        expect(result.error).toContain('404')
        expect(result.statusCode).toBe(404)
      })

      it('should handle timeout', async () => {
        const mockFetcher = vi.fn().mockImplementation(() => {
          return new Promise((_, reject) => {
            setTimeout(() => reject(new Error('abort')), 100)
          })
        })

        const result = await downloadBundle('https://example.com/test.bundle', {
          timeout: 50,
          fetcher: mockFetcher as unknown as typeof fetch,
        })

        expect(result.success).toBe(false)
        expect(result.error).toContain('timeout')
      })

      it('should reject oversized bundles', async () => {
        const mockFetcher = vi.fn().mockResolvedValue({
          ok: true,
          status: 200,
          headers: new Map([['content-length', String(MAX_BUNDLE_SIZE + 1)]]),
        })

        const result = await downloadBundle('https://example.com/test.bundle', {
          fetcher: mockFetcher as unknown as typeof fetch,
        })

        expect(result.success).toBe(false)
        expect(result.error).toContain('too large')
      })
    })
  })

  // ============================================================================
  // Bundle Verification
  // ============================================================================
  describe('Bundle Verification', () => {
    describe('verifyBundle', () => {
      it('should verify valid v2 bundle', () => {
        const data = createSampleBundleData([
          { name: 'refs/heads/main', oid: SHA1_1 },
        ])

        const result = verifyBundle(data)

        expect(result.valid).toBe(true)
        expect(result.refs).toHaveLength(1)
        expect(result.refs?.[0].name).toBe('refs/heads/main')
        expect(result.refs?.[0].oid).toBe(SHA1_1)
      })

      it('should parse prerequisites', () => {
        const data = createSampleBundleData(
          [{ name: 'refs/heads/main', oid: SHA1_1 }],
          [SHA1_2, SHA1_3]
        )

        const result = verifyBundle(data)

        expect(result.valid).toBe(true)
        expect(result.prerequisites).toHaveLength(2)
        expect(result.prerequisites).toContain(SHA1_2)
        expect(result.prerequisites).toContain(SHA1_3)
      })

      it('should reject bundle with invalid signature', () => {
        const data = new TextEncoder().encode('invalid bundle data')

        const result = verifyBundle(data)

        expect(result.valid).toBe(false)
        expect(result.error).toContain('Invalid bundle signature')
      })

      it('should reject bundle that is too small', () => {
        const data = new Uint8Array([0x00, 0x01, 0x02])

        const result = verifyBundle(data)

        expect(result.valid).toBe(false)
        expect(result.error).toContain('too small')
      })

      it('should reject bundle with no refs', () => {
        const header = BUNDLE_SIGNATURE + '\nPACK'
        const data = new TextEncoder().encode(header)

        const result = verifyBundle(data)

        expect(result.valid).toBe(false)
        expect(result.error).toContain('no refs')
      })

      it('should reject bundle with missing header terminator', () => {
        const header = BUNDLE_SIGNATURE + `${SHA1_1} refs/heads/main`
        const data = new TextEncoder().encode(header)

        const result = verifyBundle(data)

        expect(result.valid).toBe(false)
        expect(result.error).toContain('header terminator')
      })
    })

    describe('parseBundleHeader', () => {
      it('should parse valid bundle header', () => {
        const data = createSampleBundleData(
          [
            { name: 'refs/heads/main', oid: SHA1_1 },
            { name: 'refs/heads/feature', oid: SHA1_2 },
          ],
          [SHA1_3]
        )

        const header = parseBundleHeader(data)

        expect(header).not.toBeNull()
        expect(header?.refs).toHaveLength(2)
        expect(header?.prerequisites).toContain(SHA1_3)
      })

      it('should return null for invalid bundle', () => {
        const data = new TextEncoder().encode('invalid data')

        const header = parseBundleHeader(data)

        expect(header).toBeNull()
      })
    })

    describe('checkPrerequisites', () => {
      it('should return empty array when all present', async () => {
        const hasObject = vi.fn().mockResolvedValue(true)

        const missing = await checkPrerequisites([SHA1_1, SHA1_2], hasObject)

        expect(missing).toHaveLength(0)
        expect(hasObject).toHaveBeenCalledTimes(2)
      })

      it('should return missing prerequisites', async () => {
        const hasObject = vi.fn()
          .mockResolvedValueOnce(true)
          .mockResolvedValueOnce(false)
          .mockResolvedValueOnce(false)

        const missing = await checkPrerequisites([SHA1_1, SHA1_2, SHA1_3], hasObject)

        expect(missing).toHaveLength(2)
        expect(missing).toContain(SHA1_2)
        expect(missing).toContain(SHA1_3)
      })
    })
  })

  // ============================================================================
  // Bundle Selection
  // ============================================================================
  describe('Bundle Selection', () => {
    describe('selectBundles', () => {
      it('should return all bundles for mode=all', () => {
        const list: BundleList = {
          version: 1,
          mode: 'all',
          bundles: [
            { id: 'a', uri: 'https://example.com/a.bundle' },
            { id: 'b', uri: 'https://example.com/b.bundle' },
          ],
        }

        const selected = selectBundles(list)

        expect(selected).toHaveLength(2)
      })

      it('should return single bundle for mode=any', () => {
        const list: BundleList = {
          version: 1,
          mode: 'any',
          bundles: [
            { id: 'a', uri: 'https://example.com/a.bundle' },
            { id: 'b', uri: 'https://example.com/b.bundle' },
          ],
        }

        const selected = selectBundles(list)

        expect(selected).toHaveLength(1)
      })

      it('should filter by creation token', () => {
        const list: BundleList = {
          version: 1,
          mode: 'all',
          heuristic: 'creationToken',
          bundles: [
            { id: 'old', uri: 'https://example.com/old.bundle', creationToken: 1000 },
            { id: 'new', uri: 'https://example.com/new.bundle', creationToken: 2000 },
          ],
        }

        const selected = selectBundles(list, { lastCreationToken: 1000 })

        expect(selected).toHaveLength(1)
        expect(selected[0].id).toBe('new')
      })

      it('should sort by creation token', () => {
        const list: BundleList = {
          version: 1,
          mode: 'all',
          heuristic: 'creationToken',
          bundles: [
            { id: 'c', uri: 'https://example.com/c.bundle', creationToken: 3000 },
            { id: 'a', uri: 'https://example.com/a.bundle', creationToken: 1000 },
            { id: 'b', uri: 'https://example.com/b.bundle', creationToken: 2000 },
          ],
        }

        const selected = selectBundles(list)

        expect(selected[0].id).toBe('a')
        expect(selected[1].id).toBe('b')
        expect(selected[2].id).toBe('c')
      })

      it('should limit number of bundles', () => {
        const list: BundleList = {
          version: 1,
          mode: 'all',
          bundles: [
            { id: 'a', uri: 'https://example.com/a.bundle' },
            { id: 'b', uri: 'https://example.com/b.bundle' },
            { id: 'c', uri: 'https://example.com/c.bundle' },
          ],
        }

        const selected = selectBundles(list, { maxBundles: 2 })

        expect(selected).toHaveLength(2)
      })
    })

    describe('resolveBundleDependencies', () => {
      it('should order bundles by dependencies', () => {
        const bundles: BundleEntry[] = [
          { id: 'c', uri: 'https://example.com/c.bundle', requiresBundle: 'b' },
          { id: 'a', uri: 'https://example.com/a.bundle' },
          { id: 'b', uri: 'https://example.com/b.bundle', requiresBundle: 'a' },
        ]

        const resolved = resolveBundleDependencies(bundles)

        const indexA = resolved.findIndex(b => b.id === 'a')
        const indexB = resolved.findIndex(b => b.id === 'b')
        const indexC = resolved.findIndex(b => b.id === 'c')

        expect(indexA).toBeLessThan(indexB)
        expect(indexB).toBeLessThan(indexC)
      })

      it('should handle circular dependencies gracefully', () => {
        const bundles: BundleEntry[] = [
          { id: 'a', uri: 'https://example.com/a.bundle', requiresBundle: 'b' },
          { id: 'b', uri: 'https://example.com/b.bundle', requiresBundle: 'a' },
        ]

        // Should not throw, just skip circular references
        const resolved = resolveBundleDependencies(bundles)

        expect(resolved.length).toBeLessThanOrEqual(2)
      })

      it('should handle missing required bundles', () => {
        const bundles: BundleEntry[] = [
          { id: 'a', uri: 'https://example.com/a.bundle', requiresBundle: 'missing' },
        ]

        const resolved = resolveBundleDependencies(bundles)

        expect(resolved).toHaveLength(1)
        expect(resolved[0].id).toBe('a')
      })
    })
  })

  // ============================================================================
  // Capability Negotiation
  // ============================================================================
  describe('Capability Negotiation', () => {
    describe('supportsBundleUri', () => {
      it('should detect bundle-uri in string', () => {
        expect(supportsBundleUri('ls-refs fetch bundle-uri')).toBe(true)
      })

      it('should detect bundle-uri in array', () => {
        expect(supportsBundleUri(['ls-refs', 'fetch', 'bundle-uri'])).toBe(true)
      })

      it('should detect bundle-uri in Map', () => {
        const caps = new Map([['ls-refs', undefined], ['bundle-uri', undefined]])
        expect(supportsBundleUri(caps)).toBe(true)
      })

      it('should return false when not present', () => {
        expect(supportsBundleUri('ls-refs fetch')).toBe(false)
        expect(supportsBundleUri(['ls-refs', 'fetch'])).toBe(false)
        expect(supportsBundleUri(new Map([['ls-refs', undefined]]))).toBe(false)
      })
    })

    describe('addBundleUriCapability', () => {
      it('should add bundle-uri capability', () => {
        const caps = ['ls-refs', 'fetch']
        const result = addBundleUriCapability(caps)

        expect(result).toContain('bundle-uri')
        expect(result).toHaveLength(3)
      })

      it('should not duplicate existing capability', () => {
        const caps = ['ls-refs', 'bundle-uri', 'fetch']
        const result = addBundleUriCapability(caps)

        expect(result.filter(c => c === 'bundle-uri')).toHaveLength(1)
      })
    })
  })

  // ============================================================================
  // State Management
  // ============================================================================
  describe('State Management', () => {
    describe('createBundleApplicationState', () => {
      it('should create initial state', () => {
        const state = createBundleApplicationState()

        expect(state.appliedBundles).toHaveLength(0)
        expect(state.bytesDownloaded).toBe(0)
        expect(state.objectsUnpacked).toBe(0)
        expect(state.lastCreationToken).toBeUndefined()
      })
    })

    describe('updateBundleApplicationState', () => {
      it('should update state after applying bundle', () => {
        const initial = createBundleApplicationState()
        const bundle: BundleEntry = {
          id: 'test',
          uri: 'https://example.com/test.bundle',
          creationToken: 5000,
        }

        const updated = updateBundleApplicationState(initial, bundle, 1000, 50)

        expect(updated.appliedBundles).toContain('test')
        expect(updated.bytesDownloaded).toBe(1000)
        expect(updated.objectsUnpacked).toBe(50)
        expect(updated.lastCreationToken).toBe(5000)
      })

      it('should accumulate values across updates', () => {
        let state = createBundleApplicationState()

        state = updateBundleApplicationState(
          state,
          { id: 'a', uri: 'https://example.com/a.bundle', creationToken: 1000 },
          500,
          25
        )

        state = updateBundleApplicationState(
          state,
          { id: 'b', uri: 'https://example.com/b.bundle', creationToken: 2000 },
          500,
          25
        )

        expect(state.appliedBundles).toEqual(['a', 'b'])
        expect(state.bytesDownloaded).toBe(1000)
        expect(state.objectsUnpacked).toBe(50)
        expect(state.lastCreationToken).toBe(2000)
      })

      it('should track highest creation token', () => {
        let state = createBundleApplicationState()

        // Apply bundle with higher token first
        state = updateBundleApplicationState(
          state,
          { id: 'a', uri: 'https://example.com/a.bundle', creationToken: 5000 },
          100,
          10
        )

        // Apply bundle with lower token
        state = updateBundleApplicationState(
          state,
          { id: 'b', uri: 'https://example.com/b.bundle', creationToken: 3000 },
          100,
          10
        )

        expect(state.lastCreationToken).toBe(5000)
      })
    })
  })

  // ============================================================================
  // JSON Format
  // ============================================================================
  describe('JSON Format', () => {
    describe('parseBundleListJson', () => {
      it('should parse JSON string', () => {
        const json = JSON.stringify({
          version: 1,
          mode: 'all',
          bundles: [
            { id: 'main', uri: 'https://example.com/main.bundle' },
          ],
        })

        const list = parseBundleListJson(json)

        expect(list.version).toBe(1)
        expect(list.mode).toBe('all')
        expect(list.bundles).toHaveLength(1)
      })

      it('should parse JSON object', () => {
        const obj = {
          version: 1,
          mode: 'any' as const,
          heuristic: 'creationToken' as const,
          bundles: [
            {
              id: 'test',
              uri: 'https://example.com/test.bundle',
              creationToken: 12345,
            },
          ],
        }

        const list = parseBundleListJson(obj)

        expect(list.heuristic).toBe('creationToken')
        expect(list.bundles[0].creationToken).toBe(12345)
      })
    })

    describe('formatBundleListJson', () => {
      it('should format as JSON', () => {
        const list: BundleList = {
          version: 1,
          mode: 'all',
          bundles: [
            { id: 'main', uri: 'https://example.com/main.bundle' },
          ],
        }

        const json = formatBundleListJson(list)
        const parsed = JSON.parse(json)

        expect(parsed.version).toBe(1)
        expect(parsed.mode).toBe('all')
      })

      it('should round-trip via JSON', () => {
        const original: BundleList = {
          version: 1,
          mode: 'all',
          heuristic: 'creationToken',
          bundles: [
            {
              id: 'test',
              uri: 'https://example.com/test.bundle',
              creationToken: 12345,
              filter: 'blob:none',
              requiresBundle: 'base',
              hashAlgorithm: 'sha256',
            },
          ],
        }

        const json = formatBundleListJson(original)
        const parsed = parseBundleListJson(json)

        expect(parsed.version).toBe(original.version)
        expect(parsed.mode).toBe(original.mode)
        expect(parsed.heuristic).toBe(original.heuristic)
        expect(parsed.bundles[0]).toEqual(original.bundles[0])
      })
    })
  })

  // ============================================================================
  // Edge Cases
  // ============================================================================
  describe('Edge Cases', () => {
    it('should handle empty bundle list', () => {
      const list: BundleList = {
        version: 1,
        mode: 'all',
        bundles: [],
      }

      const formatted = formatBundleList(list)
      const parsed = parseBundleList(formatted)

      expect(parsed.bundles).toHaveLength(0)
    })

    it('should handle bundle with no creation token', () => {
      const list: BundleList = {
        version: 1,
        mode: 'all',
        heuristic: 'creationToken',
        bundles: [
          { id: 'no-token', uri: 'https://example.com/no-token.bundle' },
          { id: 'with-token', uri: 'https://example.com/with-token.bundle', creationToken: 1000 },
        ],
      }

      const selected = selectBundles(list)

      // Bundles without tokens should be included (treated as token 0)
      expect(selected).toHaveLength(2)
    })

    it('should handle special characters in bundle URIs', () => {
      const list: BundleList = {
        version: 1,
        mode: 'all',
        bundles: [
          { id: 'special', uri: 'https://example.com/path%20with%20spaces/bundle.bundle?foo=bar&baz=qux' },
        ],
      }

      const formatted = formatBundleList(list)
      const parsed = parseBundleList(formatted)

      expect(parsed.bundles[0].uri).toBe(list.bundles[0].uri)
    })

    it('should handle SHA-256 in bundle header', () => {
      const sha256 = 'a'.repeat(64)
      const header = '# v3 git bundle\n' + `${sha256} refs/heads/main\n\nPACK`
      const data = new TextEncoder().encode(header)

      const result = verifyBundle(data)

      expect(result.valid).toBe(true)
      expect(result.refs?.[0].oid).toBe(sha256)
    })
  })
})
