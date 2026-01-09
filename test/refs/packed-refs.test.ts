import { describe, it, expect, beforeEach, vi } from 'vitest'
import {
  PackedRefsManager,
  PackedRefsBackend,
  PackRefsOptions,
  PeeledRef,
  PackedRefsError,
  parsePackedRefsWithPeeled,
  serializePackedRefsWithPeeled,
  hasPackedRefsTrait,
  getPackedRefsTraits
} from '../../src/refs/packed-refs'
import { parsePackedRefs, serializePackedRefs } from '../../src/refs/storage'

// Sample SHA-1 hashes for testing
const sampleSha = 'a'.repeat(40)
const sampleSha2 = 'b'.repeat(40)
const sampleSha3 = 'c'.repeat(40)
const sampleSha4 = 'd'.repeat(40)
const peeledSha = 'e'.repeat(40)

// Mock backend for testing
function createMockBackend(
  initialPackedRefs?: Map<string, string>,
  initialLooseRefs?: Array<{ name: string; sha: string }>
): PackedRefsBackend {
  let packedContent: string | null = initialPackedRefs
    ? serializePackedRefs(initialPackedRefs)
    : null

  const looseRefs = new Map<string, string>()
  if (initialLooseRefs) {
    for (const ref of initialLooseRefs) {
      looseRefs.set(ref.name, ref.sha)
    }
  }

  return {
    async readPackedRefsFile(): Promise<string | null> {
      return packedContent
    },

    async writePackedRefsFile(content: string): Promise<void> {
      packedContent = content
    },

    async listLooseRefs(): Promise<Array<{ name: string; sha: string }>> {
      return Array.from(looseRefs.entries()).map(([name, sha]) => ({ name, sha }))
    },

    async deleteLooseRef(name: string): Promise<boolean> {
      return looseRefs.delete(name)
    },

    async looseRefExists(name: string): Promise<boolean> {
      return looseRefs.has(name)
    },

    async readLooseRef(name: string): Promise<string | null> {
      return looseRefs.get(name) ?? null
    }
  }
}

describe('PackedRefsManager', () => {
  describe('getPackedRefs', () => {
    it('should return empty map when no packed-refs file exists', async () => {
      const backend = createMockBackend()
      const manager = new PackedRefsManager(backend)

      const refs = await manager.getPackedRefs()
      expect(refs.size).toBe(0)
    })

    it('should return parsed refs from packed-refs file', async () => {
      const initialRefs = new Map([
        ['refs/heads/main', sampleSha],
        ['refs/tags/v1.0.0', sampleSha2]
      ])
      const backend = createMockBackend(initialRefs)
      const manager = new PackedRefsManager(backend)

      const refs = await manager.getPackedRefs()
      expect(refs.get('refs/heads/main')).toBe(sampleSha)
      expect(refs.get('refs/tags/v1.0.0')).toBe(sampleSha2)
    })
  })

  describe('getRef', () => {
    it('should prefer loose ref over packed ref', async () => {
      const packedRefs = new Map([['refs/heads/main', sampleSha]])
      const looseRefs = [{ name: 'refs/heads/main', sha: sampleSha2 }]
      const backend = createMockBackend(packedRefs, looseRefs)
      const manager = new PackedRefsManager(backend)

      const sha = await manager.getRef('refs/heads/main')
      expect(sha).toBe(sampleSha2) // Loose takes precedence
    })

    it('should fall back to packed ref when no loose ref exists', async () => {
      const packedRefs = new Map([['refs/heads/main', sampleSha]])
      const backend = createMockBackend(packedRefs)
      const manager = new PackedRefsManager(backend)

      const sha = await manager.getRef('refs/heads/main')
      expect(sha).toBe(sampleSha)
    })

    it('should return null when ref does not exist', async () => {
      const backend = createMockBackend()
      const manager = new PackedRefsManager(backend)

      const sha = await manager.getRef('refs/heads/nonexistent')
      expect(sha).toBeNull()
    })
  })

  describe('refExists', () => {
    it('should return true for existing loose ref', async () => {
      const looseRefs = [{ name: 'refs/heads/main', sha: sampleSha }]
      const backend = createMockBackend(undefined, looseRefs)
      const manager = new PackedRefsManager(backend)

      const exists = await manager.refExists('refs/heads/main')
      expect(exists).toBe(true)
    })

    it('should return true for existing packed ref', async () => {
      const packedRefs = new Map([['refs/heads/main', sampleSha]])
      const backend = createMockBackend(packedRefs)
      const manager = new PackedRefsManager(backend)

      const exists = await manager.refExists('refs/heads/main')
      expect(exists).toBe(true)
    })

    it('should return false for non-existing ref', async () => {
      const backend = createMockBackend()
      const manager = new PackedRefsManager(backend)

      const exists = await manager.refExists('refs/heads/nonexistent')
      expect(exists).toBe(false)
    })
  })

  describe('packRefs', () => {
    it('should pack loose refs into packed-refs file', async () => {
      const looseRefs = [
        { name: 'refs/heads/main', sha: sampleSha },
        { name: 'refs/heads/develop', sha: sampleSha2 }
      ]
      const backend = createMockBackend(undefined, looseRefs)
      const manager = new PackedRefsManager(backend)

      const result = await manager.packRefs()

      expect(result.packed).toBe(2)
      expect(result.packedRefs).toContain('refs/heads/main')
      expect(result.packedRefs).toContain('refs/heads/develop')

      const packed = await manager.getPackedRefs()
      expect(packed.get('refs/heads/main')).toBe(sampleSha)
      expect(packed.get('refs/heads/develop')).toBe(sampleSha2)
    })

    it('should not pack HEAD', async () => {
      const looseRefs = [
        { name: 'HEAD', sha: sampleSha },
        { name: 'refs/heads/main', sha: sampleSha2 }
      ]
      const backend = createMockBackend(undefined, looseRefs)
      const manager = new PackedRefsManager(backend)

      const result = await manager.packRefs()

      expect(result.packed).toBe(1)
      expect(result.packedRefs).not.toContain('HEAD')

      const packed = await manager.getPackedRefs()
      expect(packed.has('HEAD')).toBe(false)
    })

    it('should skip already packed refs without --all', async () => {
      const packedRefs = new Map([['refs/heads/main', sampleSha]])
      const looseRefs = [
        { name: 'refs/heads/main', sha: sampleSha },
        { name: 'refs/heads/develop', sha: sampleSha2 }
      ]
      const backend = createMockBackend(packedRefs, looseRefs)
      const manager = new PackedRefsManager(backend)

      const result = await manager.packRefs()

      expect(result.packed).toBe(1) // Only develop, not main
      expect(result.packedRefs).toContain('refs/heads/develop')
      expect(result.packedRefs).not.toContain('refs/heads/main')
    })

    it('should repack all refs with --all option', async () => {
      const packedRefs = new Map([['refs/heads/main', sampleSha]])
      const looseRefs = [
        { name: 'refs/heads/main', sha: sampleSha2 }, // Updated SHA
        { name: 'refs/heads/develop', sha: sampleSha3 }
      ]
      const backend = createMockBackend(packedRefs, looseRefs)
      const manager = new PackedRefsManager(backend)

      const result = await manager.packRefs({ all: true })

      expect(result.packed).toBe(2)
      expect(result.packedRefs).toContain('refs/heads/main')
      expect(result.packedRefs).toContain('refs/heads/develop')

      const packed = await manager.getPackedRefs()
      expect(packed.get('refs/heads/main')).toBe(sampleSha2) // Updated value
    })

    it('should prune stale packed refs with --prune option', async () => {
      const packedRefs = new Map([
        ['refs/heads/main', sampleSha],
        ['refs/heads/stale', sampleSha2] // This ref has different value in loose
      ])
      const looseRefs = [
        { name: 'refs/heads/main', sha: sampleSha },
        { name: 'refs/heads/stale', sha: sampleSha3 } // Different value
      ]
      const backend = createMockBackend(packedRefs, looseRefs)
      const manager = new PackedRefsManager(backend)

      const result = await manager.packRefs({ prune: true })

      expect(result.pruned).toBe(1)
      expect(result.prunedRefs).toContain('refs/heads/stale')
    })

    it('should not modify anything in dry-run mode', async () => {
      const looseRefs = [{ name: 'refs/heads/main', sha: sampleSha }]
      const backend = createMockBackend(undefined, looseRefs)
      const manager = new PackedRefsManager(backend)

      const result = await manager.packRefs({ dryRun: true })

      expect(result.packed).toBe(1)

      // Verify nothing was actually written
      const packed = await manager.getPackedRefs()
      expect(packed.size).toBe(0)
    })

    it('should filter branches when includeBranches is false', async () => {
      const looseRefs = [
        { name: 'refs/heads/main', sha: sampleSha },
        { name: 'refs/tags/v1.0.0', sha: sampleSha2 }
      ]
      const backend = createMockBackend(undefined, looseRefs)
      const manager = new PackedRefsManager(backend)

      const result = await manager.packRefs({ includeBranches: false })

      expect(result.packed).toBe(1)
      expect(result.packedRefs).toContain('refs/tags/v1.0.0')
      expect(result.packedRefs).not.toContain('refs/heads/main')
    })

    it('should filter tags when includeTags is false', async () => {
      const looseRefs = [
        { name: 'refs/heads/main', sha: sampleSha },
        { name: 'refs/tags/v1.0.0', sha: sampleSha2 }
      ]
      const backend = createMockBackend(undefined, looseRefs)
      const manager = new PackedRefsManager(backend)

      const result = await manager.packRefs({ includeTags: false })

      expect(result.packed).toBe(1)
      expect(result.packedRefs).toContain('refs/heads/main')
      expect(result.packedRefs).not.toContain('refs/tags/v1.0.0')
    })
  })

  describe('removePackedRef', () => {
    it('should remove a ref from packed-refs', async () => {
      const packedRefs = new Map([
        ['refs/heads/main', sampleSha],
        ['refs/heads/develop', sampleSha2]
      ])
      const backend = createMockBackend(packedRefs)
      const manager = new PackedRefsManager(backend)

      const removed = await manager.removePackedRef('refs/heads/develop')

      expect(removed).toBe(true)

      const packed = await manager.getPackedRefs()
      expect(packed.has('refs/heads/develop')).toBe(false)
      expect(packed.has('refs/heads/main')).toBe(true)
    })

    it('should return false when ref does not exist', async () => {
      const backend = createMockBackend()
      const manager = new PackedRefsManager(backend)

      const removed = await manager.removePackedRef('refs/heads/nonexistent')

      expect(removed).toBe(false)
    })
  })

  describe('updatePackedRef', () => {
    it('should add a new ref to packed-refs', async () => {
      const backend = createMockBackend()
      const manager = new PackedRefsManager(backend)

      await manager.updatePackedRef('refs/heads/main', sampleSha)

      const packed = await manager.getPackedRefs()
      expect(packed.get('refs/heads/main')).toBe(sampleSha)
    })

    it('should update an existing ref in packed-refs', async () => {
      const packedRefs = new Map([['refs/heads/main', sampleSha]])
      const backend = createMockBackend(packedRefs)
      const manager = new PackedRefsManager(backend)

      await manager.updatePackedRef('refs/heads/main', sampleSha2)

      const packed = await manager.getPackedRefs()
      expect(packed.get('refs/heads/main')).toBe(sampleSha2)
    })

    it('should throw error for invalid SHA', async () => {
      const backend = createMockBackend()
      const manager = new PackedRefsManager(backend)

      await expect(
        manager.updatePackedRef('refs/heads/main', 'invalid-sha')
      ).rejects.toThrow(PackedRefsError)
    })
  })
})

describe('parsePackedRefsWithPeeled', () => {
  it('should parse refs with peeled entries', () => {
    const content = [
      '# pack-refs with: peeled fully-peeled sorted',
      `${sampleSha} refs/tags/v1.0.0`,
      `^${peeledSha}`,
      `${sampleSha2} refs/heads/main`
    ].join('\n')

    const refs = parsePackedRefsWithPeeled(content)

    expect(refs.size).toBe(2)

    const tag = refs.get('refs/tags/v1.0.0')
    expect(tag?.sha).toBe(sampleSha)
    expect(tag?.peeledSha).toBe(peeledSha)

    const branch = refs.get('refs/heads/main')
    expect(branch?.sha).toBe(sampleSha2)
    expect(branch?.peeledSha).toBeUndefined()
  })

  it('should handle empty content', () => {
    const refs = parsePackedRefsWithPeeled('')
    expect(refs.size).toBe(0)
  })

  it('should skip comment lines', () => {
    const content = [
      '# Comment 1',
      `${sampleSha} refs/heads/main`,
      '# Comment 2'
    ].join('\n')

    const refs = parsePackedRefsWithPeeled(content)
    expect(refs.size).toBe(1)
  })
})

describe('serializePackedRefsWithPeeled', () => {
  it('should serialize refs with peeled entries', () => {
    const refs = new Map<string, PeeledRef>([
      ['refs/tags/v1.0.0', { sha: sampleSha, peeledSha }],
      ['refs/heads/main', { sha: sampleSha2 }]
    ])

    const content = serializePackedRefsWithPeeled(refs)

    expect(content).toContain('# pack-refs with:')
    expect(content).toContain(`${sampleSha} refs/tags/v1.0.0`)
    expect(content).toContain(`^${peeledSha}`)
    expect(content).toContain(`${sampleSha2} refs/heads/main`)
  })

  it('should sort refs alphabetically', () => {
    const refs = new Map<string, PeeledRef>([
      ['refs/heads/zebra', { sha: sampleSha }],
      ['refs/heads/alpha', { sha: sampleSha2 }]
    ])

    const content = serializePackedRefsWithPeeled(refs)
    const lines = content.split('\n')

    const alphaIndex = lines.findIndex(l => l.includes('alpha'))
    const zebraIndex = lines.findIndex(l => l.includes('zebra'))
    expect(alphaIndex).toBeLessThan(zebraIndex)
  })
})

describe('hasPackedRefsTrait', () => {
  it('should detect trait in header', () => {
    const content = '# pack-refs with: peeled fully-peeled sorted\n...'

    expect(hasPackedRefsTrait(content, 'peeled')).toBe(true)
    expect(hasPackedRefsTrait(content, 'sorted')).toBe(true)
    expect(hasPackedRefsTrait(content, 'fully-peeled')).toBe(true)
  })

  it('should return false for missing trait', () => {
    const content = '# pack-refs with: peeled sorted\n...'

    expect(hasPackedRefsTrait(content, 'fully-peeled')).toBe(false)
  })

  it('should return false for invalid header', () => {
    const content = '# not a valid header\n...'

    expect(hasPackedRefsTrait(content, 'peeled')).toBe(false)
  })
})

describe('getPackedRefsTraits', () => {
  it('should extract traits from header', () => {
    const content = '# pack-refs with: peeled fully-peeled sorted\n...'

    const traits = getPackedRefsTraits(content)

    expect(traits).toContain('peeled')
    expect(traits).toContain('fully-peeled')
    expect(traits).toContain('sorted')
  })

  it('should return empty array for invalid header', () => {
    const content = '# not a valid header\n...'

    const traits = getPackedRefsTraits(content)
    expect(traits).toEqual([])
  })
})

describe('Loose vs Packed Ref Precedence', () => {
  it('should always prefer loose ref over packed ref with same name', async () => {
    const packedRefs = new Map([
      ['refs/heads/main', sampleSha],
      ['refs/heads/feature', sampleSha2]
    ])
    const looseRefs = [
      { name: 'refs/heads/main', sha: sampleSha3 } // Different SHA
    ]
    const backend = createMockBackend(packedRefs, looseRefs)
    const manager = new PackedRefsManager(backend)

    // main should return loose value
    expect(await manager.getRef('refs/heads/main')).toBe(sampleSha3)

    // feature should return packed value (no loose version)
    expect(await manager.getRef('refs/heads/feature')).toBe(sampleSha2)
  })

  it('should handle case where loose ref shadows packed ref', async () => {
    const packedRefs = new Map([
      ['refs/heads/branch', sampleSha]
    ])
    const looseRefs = [
      { name: 'refs/heads/branch', sha: sampleSha2 }
    ]
    const backend = createMockBackend(packedRefs, looseRefs)
    const manager = new PackedRefsManager(backend)

    // The ref exists
    expect(await manager.refExists('refs/heads/branch')).toBe(true)

    // But it returns the loose value
    expect(await manager.getRef('refs/heads/branch')).toBe(sampleSha2)
  })
})

describe('Edge Cases', () => {
  it('should handle refs with slashes in name', async () => {
    const looseRefs = [
      { name: 'refs/heads/feature/deep/nested', sha: sampleSha }
    ]
    const backend = createMockBackend(undefined, looseRefs)
    const manager = new PackedRefsManager(backend)

    const result = await manager.packRefs()

    expect(result.packed).toBe(1)
    expect(result.packedRefs).toContain('refs/heads/feature/deep/nested')
  })

  it('should handle empty packed-refs file', async () => {
    const backend = createMockBackend(new Map())
    const manager = new PackedRefsManager(backend)

    const refs = await manager.getPackedRefs()
    expect(refs.size).toBe(0)
  })

  it('should handle concurrent pack operations', async () => {
    const looseRefs = [
      { name: 'refs/heads/main', sha: sampleSha },
      { name: 'refs/heads/develop', sha: sampleSha2 }
    ]
    const backend = createMockBackend(undefined, looseRefs)
    const manager = new PackedRefsManager(backend)

    // Run two pack operations concurrently
    const results = await Promise.all([
      manager.packRefs(),
      manager.packRefs()
    ])

    // Both should complete without error
    expect(results[0].packed + results[1].packed).toBeGreaterThanOrEqual(2)
  })
})
