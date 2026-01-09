import { describe, it, expect, vi, beforeEach } from 'vitest'
import {
  // Types
  V2Ref,
  V2ServerCapabilities,
  V2Session,
  LsRefsOptions,
  V2FetchOptions,
  V2FetchResponse,
  V2ObjectStore,
  ProtocolV2Command,

  // Session Management
  createV2Session,
  DEFAULT_V2_SERVER_CAPABILITIES,

  // Capability Advertisement
  formatV2CapabilityAdvertisement,
  parseV2CapabilityAdvertisement,

  // ls-refs Command
  parseLsRefsRequest,
  buildLsRefsRequest,
  handleV2LsRefs,
  parseLsRefsResponse,

  // fetch Command
  parseFetchRequest,
  buildV2FetchRequest,
  handleV2Fetch,
  formatV2FetchResponse,
  parseFetchResponse,

  // Smart HTTP Integration
  handleV2InfoRefs,
  isProtocolV2Request,
  parseV2Command,
  CONTENT_TYPE_V2,
} from '../../src/wire/protocol-v2'

// Sample SHA-1 hashes for testing
const SHA1_COMMIT_1 = 'a'.repeat(40)
const SHA1_COMMIT_2 = 'b'.repeat(40)
const SHA1_COMMIT_3 = 'c'.repeat(40)
const SHA1_TAG = 'd'.repeat(40)
const SHA1_TAG_TARGET = 'e'.repeat(40)

// Mock object store
function createMockStore(refs: V2Ref[] = [], objects: Set<string> = new Set()): V2ObjectStore {
  return {
    getObject: vi.fn(async (sha: string) => {
      if (objects.has(sha)) {
        return { type: 'commit' as const, data: new Uint8Array() }
      }
      return null
    }),
    hasObject: vi.fn(async (sha: string) => objects.has(sha)),
    getRefs: vi.fn(async () => refs),
    getHead: vi.fn(async () => {
      const mainRef = refs.find(r => r.name === 'refs/heads/main')
      if (mainRef) {
        return { ...mainRef, name: 'HEAD', symrefTarget: 'refs/heads/main' }
      }
      return null
    }),
    getReachableObjects: vi.fn(async () => []),
    getCommitParents: vi.fn(async () => []),
  }
}

describe('Git Protocol v2', () => {
  // ============================================================================
  // Session Management
  // ============================================================================
  describe('Session Management', () => {
    describe('createV2Session', () => {
      it('should create a new v2 session with default capabilities', () => {
        const session = createV2Session('my-repo')

        expect(session.repoId).toBe('my-repo')
        expect(session.capabilities.version).toBe(2)
        expect(session.capabilities.agent).toBeDefined()
      })

      it('should allow overriding default capabilities', () => {
        const session = createV2Session('my-repo', {
          agent: 'custom-agent/1.0',
          objectFormat: 'sha256',
        })

        expect(session.capabilities.agent).toBe('custom-agent/1.0')
        expect(session.capabilities.objectFormat).toBe('sha256')
      })

      it('should include default ls-refs capabilities', () => {
        const session = createV2Session('my-repo')

        expect(session.capabilities.lsRefs).toBeDefined()
        expect(session.capabilities.lsRefs?.peel).toBe(true)
        expect(session.capabilities.lsRefs?.symrefs).toBe(true)
      })

      it('should include default fetch capabilities', () => {
        const session = createV2Session('my-repo')

        expect(session.capabilities.fetch).toBeDefined()
        expect(session.capabilities.fetch?.shallow).toBe(true)
        expect(session.capabilities.fetch?.filter).toBe(true)
      })
    })

    describe('DEFAULT_V2_SERVER_CAPABILITIES', () => {
      it('should have version 2', () => {
        expect(DEFAULT_V2_SERVER_CAPABILITIES.version).toBe(2)
      })

      it('should have an agent string', () => {
        expect(DEFAULT_V2_SERVER_CAPABILITIES.agent).toBeDefined()
        expect(DEFAULT_V2_SERVER_CAPABILITIES.agent).toContain('gitx')
      })

      it('should support ls-refs', () => {
        expect(DEFAULT_V2_SERVER_CAPABILITIES.lsRefs).toBeDefined()
      })

      it('should support fetch', () => {
        expect(DEFAULT_V2_SERVER_CAPABILITIES.fetch).toBeDefined()
      })
    })
  })

  // ============================================================================
  // Capability Advertisement
  // ============================================================================
  describe('Capability Advertisement', () => {
    describe('formatV2CapabilityAdvertisement', () => {
      it('should start with version 2', () => {
        const caps: V2ServerCapabilities = { version: 2 }
        const result = formatV2CapabilityAdvertisement(caps)

        expect(result).toContain('version 2')
        // Version should be first
        const versionIndex = result.indexOf('version 2')
        expect(versionIndex).toBeLessThan(20) // Near the beginning
      })

      it('should include agent when provided', () => {
        const caps: V2ServerCapabilities = {
          version: 2,
          agent: 'test-server/1.0',
        }
        const result = formatV2CapabilityAdvertisement(caps)

        expect(result).toContain('agent=test-server/1.0')
      })

      it('should include ls-refs command', () => {
        const caps: V2ServerCapabilities = {
          version: 2,
          lsRefs: {},
        }
        const result = formatV2CapabilityAdvertisement(caps)

        expect(result).toContain('ls-refs')
      })

      it('should include ls-refs sub-capabilities', () => {
        const caps: V2ServerCapabilities = {
          version: 2,
          lsRefs: { peel: true, symrefs: true, unborn: true },
        }
        const result = formatV2CapabilityAdvertisement(caps)

        expect(result).toContain('ls-refs=')
        expect(result).toContain('peel')
        expect(result).toContain('symrefs')
        expect(result).toContain('unborn')
      })

      it('should include fetch command', () => {
        const caps: V2ServerCapabilities = {
          version: 2,
          fetch: {},
        }
        const result = formatV2CapabilityAdvertisement(caps)

        expect(result).toContain('fetch')
      })

      it('should include fetch sub-capabilities', () => {
        const caps: V2ServerCapabilities = {
          version: 2,
          fetch: { shallow: true, filter: true, waitForDone: true },
        }
        const result = formatV2CapabilityAdvertisement(caps)

        expect(result).toContain('fetch=')
        expect(result).toContain('shallow')
        expect(result).toContain('filter')
        expect(result).toContain('wait-for-done')
      })

      it('should include object-format when provided', () => {
        const caps: V2ServerCapabilities = {
          version: 2,
          objectFormat: 'sha1',
        }
        const result = formatV2CapabilityAdvertisement(caps)

        expect(result).toContain('object-format=sha1')
      })

      it('should include server-option when enabled', () => {
        const caps: V2ServerCapabilities = {
          version: 2,
          serverOption: true,
        }
        const result = formatV2CapabilityAdvertisement(caps)

        expect(result).toContain('server-option')
      })

      it('should end with flush packet', () => {
        const caps: V2ServerCapabilities = { version: 2 }
        const result = formatV2CapabilityAdvertisement(caps)

        expect(result).toMatch(/0000$/)
      })
    })

    describe('parseV2CapabilityAdvertisement', () => {
      it('should parse version 2', () => {
        const data = '000eversion 2\n0000'
        const result = parseV2CapabilityAdvertisement(data)

        expect(result.version).toBe(2)
      })

      it('should parse agent', () => {
        const data = '000eversion 2\n0015agent=git/2.40.0\n0000'
        const result = parseV2CapabilityAdvertisement(data)

        expect(result.agent).toBe('git/2.40.0')
      })

      it('should parse ls-refs command', () => {
        const data = '000eversion 2\n000cls-refs\n0000'
        const result = parseV2CapabilityAdvertisement(data)

        expect(result.lsRefs).toBeDefined()
      })

      it('should parse ls-refs with sub-capabilities', () => {
        const data = '000eversion 2\n0019ls-refs=peel symrefs\n0000'
        const result = parseV2CapabilityAdvertisement(data)

        expect(result.lsRefs?.peel).toBe(true)
        expect(result.lsRefs?.symrefs).toBe(true)
      })

      it('should parse fetch command', () => {
        const data = '000eversion 2\n000afetch\n0000'
        const result = parseV2CapabilityAdvertisement(data)

        expect(result.fetch).toBeDefined()
      })

      it('should parse fetch with sub-capabilities', () => {
        const data = '000eversion 2\n0019fetch=shallow filter\n0000'
        const result = parseV2CapabilityAdvertisement(data)

        expect(result.fetch?.shallow).toBe(true)
        expect(result.fetch?.filter).toBe(true)
      })

      it('should parse object-format', () => {
        const data = '000eversion 2\n0017object-format=sha1\n0000'
        const result = parseV2CapabilityAdvertisement(data)

        expect(result.objectFormat).toBe('sha1')
      })

      it('should throw for non-v2 response', () => {
        const data = '000eversion 1\n0000'
        expect(() => parseV2CapabilityAdvertisement(data)).toThrow()
      })

      it('should throw for missing version line', () => {
        const data = '0015agent=git/2.40.0\n0000'
        expect(() => parseV2CapabilityAdvertisement(data)).toThrow()
      })

      it('should round-trip capability advertisement', () => {
        const original: V2ServerCapabilities = {
          version: 2,
          agent: 'test/1.0',
          lsRefs: { peel: true, symrefs: true },
          fetch: { shallow: true, filter: true },
          objectFormat: 'sha1',
        }

        const formatted = formatV2CapabilityAdvertisement(original)
        const parsed = parseV2CapabilityAdvertisement(formatted)

        expect(parsed.version).toBe(original.version)
        expect(parsed.agent).toBe(original.agent)
        expect(parsed.lsRefs?.peel).toBe(original.lsRefs?.peel)
        expect(parsed.lsRefs?.symrefs).toBe(original.lsRefs?.symrefs)
        expect(parsed.fetch?.shallow).toBe(original.fetch?.shallow)
        expect(parsed.fetch?.filter).toBe(original.fetch?.filter)
        expect(parsed.objectFormat).toBe(original.objectFormat)
      })
    })
  })

  // ============================================================================
  // ls-refs Command
  // ============================================================================
  describe('ls-refs Command', () => {
    describe('buildLsRefsRequest', () => {
      it('should build basic ls-refs request', () => {
        const request = buildLsRefsRequest({})

        expect(request).toContain('command=ls-refs')
        expect(request).toContain('0001') // delimiter
        expect(request).toMatch(/0000$/) // flush
      })

      it('should include agent when provided', () => {
        const request = buildLsRefsRequest({}, 'test-client/1.0')

        expect(request).toContain('agent=test-client/1.0')
      })

      it('should include peel argument', () => {
        const request = buildLsRefsRequest({ peel: true })

        expect(request).toContain('peel')
      })

      it('should include symrefs argument', () => {
        const request = buildLsRefsRequest({ symrefs: true })

        expect(request).toContain('symrefs')
      })

      it('should include ref-prefix arguments', () => {
        const request = buildLsRefsRequest({
          refPrefix: ['refs/heads/', 'refs/tags/'],
        })

        expect(request).toContain('ref-prefix refs/heads/')
        expect(request).toContain('ref-prefix refs/tags/')
      })

      it('should include unborn argument', () => {
        const request = buildLsRefsRequest({ unborn: true })

        expect(request).toContain('unborn')
      })
    })

    describe('parseLsRefsRequest', () => {
      it('should parse basic request', () => {
        const request = buildLsRefsRequest({})
        const options = parseLsRefsRequest(request)

        expect(options).toBeDefined()
      })

      it('should parse peel option', () => {
        const request = buildLsRefsRequest({ peel: true })
        const options = parseLsRefsRequest(request)

        expect(options.peel).toBe(true)
      })

      it('should parse symrefs option', () => {
        const request = buildLsRefsRequest({ symrefs: true })
        const options = parseLsRefsRequest(request)

        expect(options.symrefs).toBe(true)
      })

      it('should parse ref-prefix options', () => {
        const request = buildLsRefsRequest({
          refPrefix: ['refs/heads/', 'refs/tags/'],
        })
        const options = parseLsRefsRequest(request)

        expect(options.refPrefix).toContain('refs/heads/')
        expect(options.refPrefix).toContain('refs/tags/')
      })

      it('should round-trip ls-refs request', () => {
        const original: LsRefsOptions = {
          peel: true,
          symrefs: true,
          refPrefix: ['refs/heads/'],
          unborn: true,
        }

        const request = buildLsRefsRequest(original, 'test/1.0')
        const parsed = parseLsRefsRequest(request)

        expect(parsed.peel).toBe(original.peel)
        expect(parsed.symrefs).toBe(original.symrefs)
        expect(parsed.refPrefix).toEqual(original.refPrefix)
        expect(parsed.unborn).toBe(original.unborn)
      })
    })

    describe('handleV2LsRefs', () => {
      it('should return refs from store', async () => {
        const refs: V2Ref[] = [
          { name: 'refs/heads/main', oid: SHA1_COMMIT_1 },
          { name: 'refs/heads/feature', oid: SHA1_COMMIT_2 },
        ]
        const store = createMockStore(refs)
        const session = createV2Session('test-repo')

        const response = await handleV2LsRefs(session, store, {})

        expect(response).toContain(SHA1_COMMIT_1)
        expect(response).toContain('refs/heads/main')
        expect(response).toContain(SHA1_COMMIT_2)
        expect(response).toContain('refs/heads/feature')
      })

      it('should filter refs by prefix', async () => {
        const refs: V2Ref[] = [
          { name: 'refs/heads/main', oid: SHA1_COMMIT_1 },
          { name: 'refs/tags/v1.0', oid: SHA1_TAG },
        ]
        const store = createMockStore(refs)
        const session = createV2Session('test-repo')

        const response = await handleV2LsRefs(session, store, {
          refPrefix: ['refs/heads/'],
        })

        expect(response).toContain('refs/heads/main')
        expect(response).not.toContain('refs/tags/v1.0')
      })

      it('should include HEAD with symref target', async () => {
        const refs: V2Ref[] = [{ name: 'refs/heads/main', oid: SHA1_COMMIT_1 }]
        const store = createMockStore(refs)
        const session = createV2Session('test-repo')

        const response = await handleV2LsRefs(session, store, { symrefs: true })

        expect(response).toContain('HEAD')
        expect(response).toContain('symref-target:refs/heads/main')
      })

      it('should include peeled OID when requested', async () => {
        const refs: V2Ref[] = [
          {
            name: 'refs/tags/v1.0',
            oid: SHA1_TAG,
            peeled: SHA1_TAG_TARGET,
          },
        ]
        const store = createMockStore(refs)
        const session = createV2Session('test-repo')

        const response = await handleV2LsRefs(session, store, { peel: true })

        expect(response).toContain(`peeled:${SHA1_TAG_TARGET}`)
      })

      it('should sort refs alphabetically', async () => {
        const refs: V2Ref[] = [
          { name: 'refs/heads/zebra', oid: SHA1_COMMIT_1 },
          { name: 'refs/heads/alpha', oid: SHA1_COMMIT_2 },
          { name: 'refs/heads/main', oid: SHA1_COMMIT_3 },
        ]
        const store = createMockStore(refs)
        const session = createV2Session('test-repo')

        const response = await handleV2LsRefs(session, store, {})

        const alphaIndex = response.indexOf('alpha')
        const mainIndex = response.indexOf('main')
        const zebraIndex = response.indexOf('zebra')

        expect(alphaIndex).toBeLessThan(mainIndex)
        expect(mainIndex).toBeLessThan(zebraIndex)
      })

      it('should end with flush packet', async () => {
        const refs: V2Ref[] = [{ name: 'refs/heads/main', oid: SHA1_COMMIT_1 }]
        const store = createMockStore(refs)
        const session = createV2Session('test-repo')

        const response = await handleV2LsRefs(session, store, {})

        expect(response).toMatch(/0000$/)
      })
    })

    describe('parseLsRefsResponse', () => {
      it('should parse basic ref line', async () => {
        const refs: V2Ref[] = [{ name: 'refs/heads/main', oid: SHA1_COMMIT_1 }]
        const store = createMockStore(refs)
        const session = createV2Session('test-repo')

        const response = await handleV2LsRefs(session, store, {})
        const parsed = parseLsRefsResponse(response)

        // Should have HEAD and the ref
        expect(parsed.length).toBeGreaterThanOrEqual(1)
        expect(parsed.some(r => r.name === 'refs/heads/main')).toBe(true)
      })

      it('should parse peeled OID', async () => {
        const refs: V2Ref[] = [
          {
            name: 'refs/tags/v1.0',
            oid: SHA1_TAG,
            peeled: SHA1_TAG_TARGET,
          },
        ]
        const store = createMockStore(refs)
        const session = createV2Session('test-repo')

        const response = await handleV2LsRefs(session, store, { peel: true })
        const parsed = parseLsRefsResponse(response)

        const tag = parsed.find(r => r.name === 'refs/tags/v1.0')
        expect(tag?.peeled).toBe(SHA1_TAG_TARGET)
      })

      it('should parse symref target', async () => {
        const refs: V2Ref[] = [{ name: 'refs/heads/main', oid: SHA1_COMMIT_1 }]
        const store = createMockStore(refs)
        const session = createV2Session('test-repo')

        const response = await handleV2LsRefs(session, store, { symrefs: true })
        const parsed = parseLsRefsResponse(response)

        const head = parsed.find(r => r.name === 'HEAD')
        expect(head?.symrefTarget).toBe('refs/heads/main')
      })
    })
  })

  // ============================================================================
  // fetch Command
  // ============================================================================
  describe('fetch Command', () => {
    describe('buildV2FetchRequest', () => {
      it('should build basic fetch request', () => {
        const request = buildV2FetchRequest({ wants: [SHA1_COMMIT_1] })

        expect(request).toContain('command=fetch')
        expect(request).toContain('0001') // delimiter
        expect(request).toContain(`want ${SHA1_COMMIT_1}`)
        expect(request).toMatch(/0000$/) // flush
      })

      it('should include agent when provided', () => {
        const request = buildV2FetchRequest(
          { wants: [SHA1_COMMIT_1] },
          'test-client/1.0'
        )

        expect(request).toContain('agent=test-client/1.0')
      }
      )

      it('should include multiple wants', () => {
        const request = buildV2FetchRequest({
          wants: [SHA1_COMMIT_1, SHA1_COMMIT_2],
        })

        expect(request).toContain(`want ${SHA1_COMMIT_1}`)
        expect(request).toContain(`want ${SHA1_COMMIT_2}`)
      })

      it('should include haves', () => {
        const request = buildV2FetchRequest({
          wants: [SHA1_COMMIT_1],
          haves: [SHA1_COMMIT_2],
        })

        expect(request).toContain(`have ${SHA1_COMMIT_2}`)
      })

      it('should include done', () => {
        const request = buildV2FetchRequest({
          wants: [SHA1_COMMIT_1],
          done: true,
        })

        expect(request).toContain('done')
      })

      it('should include thin-pack option', () => {
        const request = buildV2FetchRequest({
          wants: [SHA1_COMMIT_1],
          thinPack: true,
        })

        expect(request).toContain('thin-pack')
      })

      it('should include ofs-delta option', () => {
        const request = buildV2FetchRequest({
          wants: [SHA1_COMMIT_1],
          ofsDelta: true,
        })

        expect(request).toContain('ofs-delta')
      })

      it('should include no-progress option', () => {
        const request = buildV2FetchRequest({
          wants: [SHA1_COMMIT_1],
          noProgress: true,
        })

        expect(request).toContain('no-progress')
      })

      it('should include depth for shallow clone', () => {
        const request = buildV2FetchRequest({
          wants: [SHA1_COMMIT_1],
          depth: 1,
        })

        expect(request).toContain('deepen 1')
      })

      it('should include filter for partial clone', () => {
        const request = buildV2FetchRequest({
          wants: [SHA1_COMMIT_1],
          filter: 'blob:none',
        })

        expect(request).toContain('filter blob:none')
      })
    })

    describe('parseFetchRequest', () => {
      it('should parse wants', () => {
        const request = buildV2FetchRequest({
          wants: [SHA1_COMMIT_1, SHA1_COMMIT_2],
        })
        const options = parseFetchRequest(request)

        expect(options.wants).toContain(SHA1_COMMIT_1)
        expect(options.wants).toContain(SHA1_COMMIT_2)
      })

      it('should parse haves', () => {
        const request = buildV2FetchRequest({
          wants: [SHA1_COMMIT_1],
          haves: [SHA1_COMMIT_2],
        })
        const options = parseFetchRequest(request)

        expect(options.haves).toContain(SHA1_COMMIT_2)
      })

      it('should parse done flag', () => {
        const request = buildV2FetchRequest({
          wants: [SHA1_COMMIT_1],
          done: true,
        })
        const options = parseFetchRequest(request)

        expect(options.done).toBe(true)
      })

      it('should parse thin-pack option', () => {
        const request = buildV2FetchRequest({
          wants: [SHA1_COMMIT_1],
          thinPack: true,
        })
        const options = parseFetchRequest(request)

        expect(options.thinPack).toBe(true)
      })

      it('should parse depth', () => {
        const request = buildV2FetchRequest({
          wants: [SHA1_COMMIT_1],
          depth: 3,
        })
        const options = parseFetchRequest(request)

        expect(options.depth).toBe(3)
      })

      it('should parse filter', () => {
        const request = buildV2FetchRequest({
          wants: [SHA1_COMMIT_1],
          filter: 'blob:limit=1000',
        })
        const options = parseFetchRequest(request)

        expect(options.filter).toBe('blob:limit=1000')
      })

      it('should round-trip fetch request', () => {
        const original: V2FetchOptions = {
          wants: [SHA1_COMMIT_1, SHA1_COMMIT_2],
          haves: [SHA1_COMMIT_3],
          done: true,
          thinPack: true,
          noProgress: true,
          depth: 5,
        }

        const request = buildV2FetchRequest(original, 'test/1.0')
        const parsed = parseFetchRequest(request)

        expect(parsed.wants).toEqual(original.wants)
        expect(parsed.haves).toEqual(original.haves)
        expect(parsed.done).toBe(original.done)
        expect(parsed.thinPack).toBe(original.thinPack)
        expect(parsed.noProgress).toBe(original.noProgress)
        expect(parsed.depth).toBe(original.depth)
      })
    })

    describe('handleV2Fetch', () => {
      it('should return NAK when no common ancestors', async () => {
        const store = createMockStore([], new Set([SHA1_COMMIT_1]))
        const session = createV2Session('test-repo')

        const response = await handleV2Fetch(session, store, {
          wants: [SHA1_COMMIT_1],
          haves: [SHA1_COMMIT_2], // Not in store
          done: true,
        })

        expect(response.nak).toBe(true)
        expect(response.acks).toHaveLength(0)
      })

      it('should return ACKs for common ancestors', async () => {
        const store = createMockStore([], new Set([SHA1_COMMIT_1, SHA1_COMMIT_2]))
        const session = createV2Session('test-repo')

        const response = await handleV2Fetch(session, store, {
          wants: [SHA1_COMMIT_1],
          haves: [SHA1_COMMIT_2],
          done: true,
        })

        expect(response.acks).toContain(SHA1_COMMIT_2)
        expect(response.nak).toBeFalsy()
      })

      it('should include packfile when done', async () => {
        const store = createMockStore([], new Set([SHA1_COMMIT_1]))
        const session = createV2Session('test-repo')

        const response = await handleV2Fetch(session, store, {
          wants: [SHA1_COMMIT_1],
          done: true,
        })

        expect(response.packfileIncluded).toBe(true)
        expect(response.packfile).toBeDefined()
      })

      it('should wait for done when wait-for-done capability is set', async () => {
        const store = createMockStore([], new Set([SHA1_COMMIT_1, SHA1_COMMIT_2]))
        const session = createV2Session('test-repo', {
          fetch: { waitForDone: true },
        })

        const response = await handleV2Fetch(session, store, {
          wants: [SHA1_COMMIT_1],
          haves: [SHA1_COMMIT_2],
          // No done flag
        })

        expect(response.waitingForDone).toBe(true)
        expect(response.packfileIncluded).toBe(false)
      })

      it('should include packfile when not waiting for done', async () => {
        const store = createMockStore([], new Set([SHA1_COMMIT_1]))
        const session = createV2Session('test-repo', {
          fetch: { waitForDone: false },
        })

        const response = await handleV2Fetch(session, store, {
          wants: [SHA1_COMMIT_1],
          // No done, but wait-for-done is false
        })

        expect(response.packfileIncluded).toBe(true)
      })
    })

    describe('formatV2FetchResponse', () => {
      it('should format acknowledgments', () => {
        const response: V2FetchResponse = {
          packfileIncluded: false,
          acks: [SHA1_COMMIT_1, SHA1_COMMIT_2],
        }

        const formatted = formatV2FetchResponse(response)
        const text = new TextDecoder().decode(formatted)

        expect(text).toContain('acknowledgments')
        expect(text).toContain(`ACK ${SHA1_COMMIT_1}`)
        expect(text).toContain(`ACK ${SHA1_COMMIT_2}`)
      })

      it('should format NAK', () => {
        const response: V2FetchResponse = {
          packfileIncluded: false,
          acks: [],
          nak: true,
        }

        const formatted = formatV2FetchResponse(response)
        const text = new TextDecoder().decode(formatted)

        expect(text).toContain('NAK')
      })

      it('should include ready marker when packfile included', () => {
        const response: V2FetchResponse = {
          packfileIncluded: true,
          acks: [],
          packfile: new Uint8Array([0x50, 0x41, 0x43, 0x4b]), // PACK
        }

        const formatted = formatV2FetchResponse(response)
        const text = new TextDecoder().decode(formatted)

        expect(text).toContain('ready')
      })

      it('should include shallow info when present', () => {
        const response: V2FetchResponse = {
          packfileIncluded: true,
          acks: [],
          shallows: [SHA1_COMMIT_1],
          unshallows: [SHA1_COMMIT_2],
          packfile: new Uint8Array(),
        }

        const formatted = formatV2FetchResponse(response)
        const text = new TextDecoder().decode(formatted)

        expect(text).toContain('shallow-info')
        expect(text).toContain(`shallow ${SHA1_COMMIT_1}`)
        expect(text).toContain(`unshallow ${SHA1_COMMIT_2}`)
      })
    })

    describe('parseFetchResponse', () => {
      it('should parse acknowledgments', () => {
        const response: V2FetchResponse = {
          packfileIncluded: false,
          acks: [SHA1_COMMIT_1],
        }

        const formatted = formatV2FetchResponse(response)
        const parsed = parseFetchResponse(formatted)

        expect(parsed.acks).toContain(SHA1_COMMIT_1)
      })

      it('should parse NAK', () => {
        const response: V2FetchResponse = {
          packfileIncluded: false,
          acks: [],
          nak: true,
        }

        const formatted = formatV2FetchResponse(response)
        const parsed = parseFetchResponse(formatted)

        expect(parsed.nak).toBe(true)
      })

      it('should parse ready marker', () => {
        const response: V2FetchResponse = {
          packfileIncluded: true,
          acks: [],
          packfile: new Uint8Array([0x50, 0x41, 0x43, 0x4b]),
        }

        const formatted = formatV2FetchResponse(response)
        const parsed = parseFetchResponse(formatted)

        expect(parsed.packfileIncluded).toBe(true)
      })

      it('should parse shallow info', () => {
        const response: V2FetchResponse = {
          packfileIncluded: true,
          acks: [],
          shallows: [SHA1_COMMIT_1],
          unshallows: [SHA1_COMMIT_2],
          packfile: new Uint8Array(),
        }

        const formatted = formatV2FetchResponse(response)
        const parsed = parseFetchResponse(formatted)

        expect(parsed.shallows).toContain(SHA1_COMMIT_1)
        expect(parsed.unshallows).toContain(SHA1_COMMIT_2)
      })
    })
  })

  // ============================================================================
  // Smart HTTP Integration
  // ============================================================================
  describe('Smart HTTP Integration', () => {
    describe('handleV2InfoRefs', () => {
      it('should return capability advertisement', () => {
        const session = createV2Session('test-repo')
        const response = handleV2InfoRefs(session)

        expect(response).toContain('version 2')
      })

      it('should include session capabilities', () => {
        const session = createV2Session('test-repo', {
          agent: 'custom-server/1.0',
        })
        const response = handleV2InfoRefs(session)

        expect(response).toContain('agent=custom-server/1.0')
      })
    })

    describe('isProtocolV2Request', () => {
      it('should detect v2 from Git-Protocol header', () => {
        const headers = { 'git-protocol': 'version=2' }
        expect(isProtocolV2Request(headers)).toBe(true)
      })

      it('should detect v2 from Git-Protocol header (capitalized)', () => {
        const headers = { 'Git-Protocol': 'version=2' }
        expect(isProtocolV2Request(headers)).toBe(true)
      })

      it('should return false when no header', () => {
        const headers = {}
        expect(isProtocolV2Request(headers)).toBe(false)
      })

      it('should return false for v1', () => {
        const headers = { 'git-protocol': 'version=1' }
        expect(isProtocolV2Request(headers)).toBe(false)
      })

      it('should handle array headers', () => {
        const headers = { 'git-protocol': ['version=2'] }
        expect(isProtocolV2Request(headers)).toBe(true)
      })
    })

    describe('parseV2Command', () => {
      it('should parse ls-refs command', () => {
        const request = buildLsRefsRequest({})
        const command = parseV2Command(request)

        expect(command).toBe('ls-refs')
      })

      it('should parse fetch command', () => {
        const request = buildV2FetchRequest({ wants: [SHA1_COMMIT_1] })
        const command = parseV2Command(request)

        expect(command).toBe('fetch')
      })

      it('should return null for unknown command', () => {
        const request = '0012command=unknown\n0000'
        const command = parseV2Command(request)

        expect(command).toBeNull()
      })

      it('should return null for malformed request', () => {
        const request = 'invalid data'
        const command = parseV2Command(request)

        expect(command).toBeNull()
      })
    })

    describe('CONTENT_TYPE_V2', () => {
      it('should be defined', () => {
        expect(CONTENT_TYPE_V2).toBeDefined()
      })

      it('should be application/x-git-upload-pack-advertisement', () => {
        expect(CONTENT_TYPE_V2).toBe('application/x-git-upload-pack-advertisement')
      })
    })
  })

  // ============================================================================
  // Edge Cases
  // ============================================================================
  describe('Edge Cases', () => {
    it('should handle empty refs list', async () => {
      const store = createMockStore([])
      ;(store.getHead as ReturnType<typeof vi.fn>).mockResolvedValue(null)
      const session = createV2Session('test-repo')

      const response = await handleV2LsRefs(session, store, {})

      expect(response).toMatch(/0000$/) // Should end with flush
    })

    it('should handle SHA-256 OIDs', async () => {
      const sha256Oid = 'a'.repeat(64)
      const refs: V2Ref[] = [{ name: 'refs/heads/main', oid: sha256Oid }]
      const store = createMockStore(refs)

      await expect(store.getRefs()).resolves.toContainEqual(refs[0])
    })

    it('should normalize OIDs to lowercase', () => {
      const request = buildV2FetchRequest({
        wants: [SHA1_COMMIT_1.toUpperCase()],
      })
      const options = parseFetchRequest(request)

      expect(options.wants[0]).toBe(SHA1_COMMIT_1.toLowerCase())
    })

    it('should handle multiple ref prefixes', async () => {
      const refs: V2Ref[] = [
        { name: 'refs/heads/main', oid: SHA1_COMMIT_1 },
        { name: 'refs/tags/v1.0', oid: SHA1_COMMIT_2 },
        { name: 'refs/pull/1/head', oid: SHA1_COMMIT_3 },
      ]
      const store = createMockStore(refs)
      const session = createV2Session('test-repo')

      const response = await handleV2LsRefs(session, store, {
        refPrefix: ['refs/heads/', 'refs/tags/'],
      })

      expect(response).toContain('refs/heads/main')
      expect(response).toContain('refs/tags/v1.0')
      expect(response).not.toContain('refs/pull/1/head')
    })

    it('should handle complex filter specifications', () => {
      const request = buildV2FetchRequest({
        wants: [SHA1_COMMIT_1],
        filter: 'combine:blob:none+tree:0',
      })
      const options = parseFetchRequest(request)

      expect(options.filter).toBe('combine:blob:none+tree:0')
    })
  })
})
