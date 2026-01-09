import { describe, it, expect, beforeEach } from 'vitest'
import {
  ReflogManager,
  ReflogEntry,
  ReflogError,
  ReflogStorageBackend,
  parseReflogEntry,
  formatReflogEntry,
  isValidReflogEntry,
  createReflogMessage,
  parseReflogReference,
  parseReflogSpecifier,
  NULL_SHA
} from '../../src/refs/reflog'
import { Author } from '../../src/types/objects'

// ============================================================================
// Test Helpers
// ============================================================================

const sampleSha = 'a'.repeat(40)
const sampleSha2 = 'b'.repeat(40)
const sampleSha3 = 'c'.repeat(40)

const sampleAuthor: Author = {
  name: 'Alice',
  email: 'alice@example.com',
  timestamp: 1704067200,
  timezone: '+0000'
}

const sampleAuthor2: Author = {
  name: 'Bob',
  email: 'bob@example.com',
  timestamp: 1704153600,
  timezone: '-0500'
}

/**
 * Create a mock reflog storage backend for testing.
 */
function createMockBackend(): ReflogStorageBackend {
  const reflogs = new Map<string, string[]>()

  return {
    async readReflog(refName: string): Promise<string[]> {
      return reflogs.get(refName) ?? []
    },

    async writeReflog(refName: string, lines: string[]): Promise<void> {
      reflogs.set(refName, [...lines])
    },

    async appendReflog(refName: string, line: string): Promise<void> {
      const existing = reflogs.get(refName) ?? []
      reflogs.set(refName, [...existing, line])
    },

    async deleteReflog(refName: string): Promise<boolean> {
      return reflogs.delete(refName)
    },

    async reflogExists(refName: string): Promise<boolean> {
      return reflogs.has(refName)
    },

    async listReflogs(): Promise<string[]> {
      return Array.from(reflogs.keys())
    }
  }
}

/**
 * Create a sample reflog entry.
 */
function createSampleEntry(
  oldSha: string = sampleSha,
  newSha: string = sampleSha2,
  author: Author = sampleAuthor,
  message: string = 'commit: Test commit'
): ReflogEntry {
  return { oldSha, newSha, author, message }
}

// ============================================================================
// Parsing and Formatting Tests
// ============================================================================

describe('Reflog Parsing and Formatting', () => {
  describe('parseReflogEntry', () => {
    it('should parse a valid reflog entry', () => {
      const line = `${sampleSha} ${sampleSha2} Alice <alice@example.com> 1704067200 +0000\tcommit: Test commit`

      const entry = parseReflogEntry(line)

      expect(entry.oldSha).toBe(sampleSha)
      expect(entry.newSha).toBe(sampleSha2)
      expect(entry.author.name).toBe('Alice')
      expect(entry.author.email).toBe('alice@example.com')
      expect(entry.author.timestamp).toBe(1704067200)
      expect(entry.author.timezone).toBe('+0000')
      expect(entry.message).toBe('commit: Test commit')
    })

    it('should parse entry with negative timezone', () => {
      const line = `${sampleSha} ${sampleSha2} Bob <bob@example.com> 1704153600 -0500\tcheckout: moving from main to feature`

      const entry = parseReflogEntry(line)

      expect(entry.author.timezone).toBe('-0500')
      expect(entry.message).toBe('checkout: moving from main to feature')
    })

    it('should parse entry with null SHA (new ref)', () => {
      const line = `${NULL_SHA} ${sampleSha} Alice <alice@example.com> 1704067200 +0000\tbranch: Created from HEAD`

      const entry = parseReflogEntry(line)

      expect(entry.oldSha).toBe(NULL_SHA)
      expect(entry.newSha).toBe(sampleSha)
    })

    it('should parse entry with multi-word author name', () => {
      const line = `${sampleSha} ${sampleSha2} Alice Smith Jones <alice@example.com> 1704067200 +0000\tcommit: Test`

      const entry = parseReflogEntry(line)

      expect(entry.author.name).toBe('Alice Smith Jones')
    })

    it('should throw on missing tab separator', () => {
      const line = `${sampleSha} ${sampleSha2} Alice <alice@example.com> 1704067200 +0000 commit: Test`

      expect(() => parseReflogEntry(line)).toThrow(ReflogError)
    })

    it('should throw on missing email', () => {
      const line = `${sampleSha} ${sampleSha2} Alice 1704067200 +0000\tcommit: Test`

      expect(() => parseReflogEntry(line)).toThrow(ReflogError)
    })

    it('should throw on invalid timestamp', () => {
      const line = `${sampleSha} ${sampleSha2} Alice <alice@example.com> invalid +0000\tcommit: Test`

      expect(() => parseReflogEntry(line)).toThrow(ReflogError)
    })
  })

  describe('formatReflogEntry', () => {
    it('should format a reflog entry correctly', () => {
      const entry = createSampleEntry()

      const line = formatReflogEntry(entry)

      expect(line).toBe(`${sampleSha} ${sampleSha2} Alice <alice@example.com> 1704067200 +0000\tcommit: Test commit`)
    })

    it('should format entry with different timezone', () => {
      const entry = createSampleEntry(sampleSha, sampleSha2, sampleAuthor2, 'checkout: moving from main to feature')

      const line = formatReflogEntry(entry)

      expect(line).toContain('-0500')
      expect(line).toContain('checkout: moving from main to feature')
    })

    it('should round-trip through parse and format', () => {
      const original = createSampleEntry()
      const line = formatReflogEntry(original)
      const parsed = parseReflogEntry(line)

      expect(parsed.oldSha).toBe(original.oldSha)
      expect(parsed.newSha).toBe(original.newSha)
      expect(parsed.author.name).toBe(original.author.name)
      expect(parsed.author.email).toBe(original.author.email)
      expect(parsed.author.timestamp).toBe(original.author.timestamp)
      expect(parsed.author.timezone).toBe(original.author.timezone)
      expect(parsed.message).toBe(original.message)
    })
  })

  describe('isValidReflogEntry', () => {
    it('should return true for valid entry', () => {
      const entry = createSampleEntry()

      expect(isValidReflogEntry(entry)).toBe(true)
    })

    it('should return true for entry with null SHA', () => {
      const entry = createSampleEntry(NULL_SHA, sampleSha)

      expect(isValidReflogEntry(entry)).toBe(true)
    })

    it('should return false for invalid oldSha', () => {
      const entry = createSampleEntry('invalid', sampleSha2)

      expect(isValidReflogEntry(entry)).toBe(false)
    })

    it('should return false for invalid newSha', () => {
      const entry = createSampleEntry(sampleSha, 'invalid')

      expect(isValidReflogEntry(entry)).toBe(false)
    })

    it('should return false for short SHA', () => {
      const entry = createSampleEntry('a'.repeat(39), sampleSha2)

      expect(isValidReflogEntry(entry)).toBe(false)
    })

    it('should return false for empty author name', () => {
      const entry = createSampleEntry(sampleSha, sampleSha2, {
        ...sampleAuthor,
        name: ''
      })

      expect(isValidReflogEntry(entry)).toBe(false)
    })

    it('should return false for empty author email', () => {
      const entry = createSampleEntry(sampleSha, sampleSha2, {
        ...sampleAuthor,
        email: ''
      })

      expect(isValidReflogEntry(entry)).toBe(false)
    })

    it('should return false for NaN timestamp', () => {
      const entry = createSampleEntry(sampleSha, sampleSha2, {
        ...sampleAuthor,
        timestamp: NaN
      })

      expect(isValidReflogEntry(entry)).toBe(false)
    })
  })
})

// ============================================================================
// ReflogManager Tests
// ============================================================================

describe('ReflogManager', () => {
  let backend: ReflogStorageBackend
  let manager: ReflogManager

  beforeEach(() => {
    backend = createMockBackend()
    manager = new ReflogManager(backend)
  })

  describe('appendEntry', () => {
    it('should append an entry to a new reflog', async () => {
      const entry = createSampleEntry()

      await manager.appendEntry('refs/heads/main', entry)

      const entries = await manager.getEntries('refs/heads/main')
      expect(entries.length).toBe(1)
      expect(entries[0].message).toBe('commit: Test commit')
    })

    it('should append multiple entries in order', async () => {
      const entry1 = createSampleEntry(NULL_SHA, sampleSha, sampleAuthor, 'branch: Created from HEAD')
      const entry2 = createSampleEntry(sampleSha, sampleSha2, sampleAuthor2, 'commit: First commit')
      const entry3 = createSampleEntry(sampleSha2, sampleSha3, sampleAuthor, 'commit: Second commit')

      await manager.appendEntry('refs/heads/feature', entry1)
      await manager.appendEntry('refs/heads/feature', entry2)
      await manager.appendEntry('refs/heads/feature', entry3)

      const entries = await manager.getEntries('refs/heads/feature')
      expect(entries.length).toBe(3)
      // Entries are returned newest first
      expect(entries[0].message).toBe('commit: Second commit')
      expect(entries[1].message).toBe('commit: First commit')
      expect(entries[2].message).toBe('branch: Created from HEAD')
    })

    it('should reject invalid entries', async () => {
      const entry = createSampleEntry('invalid-sha', sampleSha2)

      await expect(
        manager.appendEntry('refs/heads/main', entry)
      ).rejects.toThrow(ReflogError)
    })

    it('should append to HEAD reflog', async () => {
      const entry = createSampleEntry()

      await manager.appendEntry('HEAD', entry)

      const entries = await manager.getEntries('HEAD')
      expect(entries.length).toBe(1)
    })
  })

  describe('getEntries', () => {
    beforeEach(async () => {
      // Set up test data
      const entries = [
        createSampleEntry(NULL_SHA, sampleSha, { ...sampleAuthor, timestamp: 1704067200 }, 'branch: Created'),
        createSampleEntry(sampleSha, sampleSha2, { ...sampleAuthor, timestamp: 1704153600 }, 'commit: First'),
        createSampleEntry(sampleSha2, sampleSha3, { ...sampleAuthor, timestamp: 1704240000 }, 'commit: Second'),
      ]

      for (const entry of entries) {
        await manager.appendEntry('refs/heads/main', entry)
      }
    })

    it('should return entries in reverse chronological order', async () => {
      const entries = await manager.getEntries('refs/heads/main')

      expect(entries.length).toBe(3)
      expect(entries[0].message).toBe('commit: Second')
      expect(entries[1].message).toBe('commit: First')
      expect(entries[2].message).toBe('branch: Created')
    })

    it('should respect limit option', async () => {
      const entries = await manager.getEntries('refs/heads/main', { limit: 2 })

      expect(entries.length).toBe(2)
      expect(entries[0].message).toBe('commit: Second')
      expect(entries[1].message).toBe('commit: First')
    })

    it('should respect offset option', async () => {
      const entries = await manager.getEntries('refs/heads/main', { offset: 1 })

      expect(entries.length).toBe(2)
      expect(entries[0].message).toBe('commit: First')
      expect(entries[1].message).toBe('branch: Created')
    })

    it('should respect both offset and limit', async () => {
      const entries = await manager.getEntries('refs/heads/main', { offset: 1, limit: 1 })

      expect(entries.length).toBe(1)
      expect(entries[0].message).toBe('commit: First')
    })

    it('should filter by pattern', async () => {
      const entries = await manager.getEntries('refs/heads/main', { pattern: 'commit*' })

      expect(entries.length).toBe(2)
      expect(entries[0].message).toBe('commit: Second')
      expect(entries[1].message).toBe('commit: First')
    })

    it('should throw for non-existent reflog', async () => {
      await expect(
        manager.getEntries('refs/heads/nonexistent')
      ).rejects.toThrow(ReflogError)

      await expect(
        manager.getEntries('refs/heads/nonexistent')
      ).rejects.toMatchObject({ code: 'NOT_FOUND' })
    })
  })

  describe('resolveRefAtIndex', () => {
    beforeEach(async () => {
      const entries = [
        createSampleEntry(NULL_SHA, sampleSha, sampleAuthor, 'branch: Created'),
        createSampleEntry(sampleSha, sampleSha2, sampleAuthor, 'commit: First'),
        createSampleEntry(sampleSha2, sampleSha3, sampleAuthor, 'commit: Second'),
      ]

      for (const entry of entries) {
        await manager.appendEntry('refs/heads/main', entry)
      }
    })

    it('should resolve index 0 to most recent SHA', async () => {
      const sha = await manager.resolveRefAtIndex('refs/heads/main', 0)

      expect(sha).toBe(sampleSha3)
    })

    it('should resolve index 1 to previous SHA', async () => {
      const sha = await manager.resolveRefAtIndex('refs/heads/main', 1)

      expect(sha).toBe(sampleSha2)
    })

    it('should resolve index 2 to SHA before that', async () => {
      const sha = await manager.resolveRefAtIndex('refs/heads/main', 2)

      expect(sha).toBe(sampleSha)
    })

    it('should throw for negative index', async () => {
      await expect(
        manager.resolveRefAtIndex('refs/heads/main', -1)
      ).rejects.toThrow(ReflogError)

      await expect(
        manager.resolveRefAtIndex('refs/heads/main', -1)
      ).rejects.toMatchObject({ code: 'INVALID_INDEX' })
    })

    it('should throw for out of bounds index', async () => {
      await expect(
        manager.resolveRefAtIndex('refs/heads/main', 10)
      ).rejects.toThrow(ReflogError)

      await expect(
        manager.resolveRefAtIndex('refs/heads/main', 10)
      ).rejects.toMatchObject({ code: 'INVALID_INDEX' })
    })

    it('should throw for non-existent reflog', async () => {
      await expect(
        manager.resolveRefAtIndex('refs/heads/nonexistent', 0)
      ).rejects.toThrow(ReflogError)
    })
  })

  describe('resolveRefAtTime', () => {
    beforeEach(async () => {
      const entries = [
        createSampleEntry(NULL_SHA, sampleSha, { ...sampleAuthor, timestamp: 1704067200 }, 'branch: Created'),
        createSampleEntry(sampleSha, sampleSha2, { ...sampleAuthor, timestamp: 1704153600 }, 'commit: First'),
        createSampleEntry(sampleSha2, sampleSha3, { ...sampleAuthor, timestamp: 1704240000 }, 'commit: Second'),
      ]

      for (const entry of entries) {
        await manager.appendEntry('refs/heads/main', entry)
      }
    })

    it('should resolve to most recent SHA when time is after all entries', async () => {
      const sha = await manager.resolveRefAtTime('refs/heads/main', 1704500000)

      expect(sha).toBe(sampleSha3)
    })

    it('should resolve to SHA at exact timestamp', async () => {
      const sha = await manager.resolveRefAtTime('refs/heads/main', 1704153600)

      expect(sha).toBe(sampleSha2)
    })

    it('should resolve to SHA at or before timestamp', async () => {
      const sha = await manager.resolveRefAtTime('refs/heads/main', 1704200000)

      expect(sha).toBe(sampleSha2)
    })

    it('should return null when time is before all entries', async () => {
      const sha = await manager.resolveRefAtTime('refs/heads/main', 1704000000)

      expect(sha).toBeNull()
    })

    it('should return null for non-existent reflog', async () => {
      const sha = await manager.resolveRefAtTime('refs/heads/nonexistent', 1704153600)

      expect(sha).toBeNull()
    })
  })

  describe('deleteReflog', () => {
    it('should delete an existing reflog', async () => {
      await manager.appendEntry('refs/heads/to-delete', createSampleEntry())

      const deleted = await manager.deleteReflog('refs/heads/to-delete')

      expect(deleted).toBe(true)
      expect(await manager.exists('refs/heads/to-delete')).toBe(false)
    })

    it('should return false for non-existent reflog', async () => {
      const deleted = await manager.deleteReflog('refs/heads/nonexistent')

      expect(deleted).toBe(false)
    })
  })

  describe('exists', () => {
    it('should return true for existing reflog', async () => {
      await manager.appendEntry('refs/heads/main', createSampleEntry())

      expect(await manager.exists('refs/heads/main')).toBe(true)
    })

    it('should return false for non-existent reflog', async () => {
      expect(await manager.exists('refs/heads/nonexistent')).toBe(false)
    })
  })

  describe('listReflogs', () => {
    it('should list all reflogs', async () => {
      await manager.appendEntry('HEAD', createSampleEntry())
      await manager.appendEntry('refs/heads/main', createSampleEntry())
      await manager.appendEntry('refs/heads/develop', createSampleEntry())

      const reflogs = await manager.listReflogs()

      expect(reflogs).toContain('HEAD')
      expect(reflogs).toContain('refs/heads/main')
      expect(reflogs).toContain('refs/heads/develop')
      expect(reflogs.length).toBe(3)
    })

    it('should return empty array when no reflogs exist', async () => {
      const reflogs = await manager.listReflogs()

      expect(reflogs).toEqual([])
    })
  })

  describe('expire', () => {
    it('should remove entries older than specified age', async () => {
      const now = Math.floor(Date.now() / 1000)
      const oldTimestamp = now - 100 * 24 * 60 * 60 // 100 days ago
      const recentTimestamp = now - 10 * 24 * 60 * 60 // 10 days ago

      await manager.appendEntry('refs/heads/main', createSampleEntry(
        NULL_SHA, sampleSha,
        { ...sampleAuthor, timestamp: oldTimestamp },
        'old: should be removed'
      ))
      await manager.appendEntry('refs/heads/main', createSampleEntry(
        sampleSha, sampleSha2,
        { ...sampleAuthor, timestamp: recentTimestamp },
        'recent: should remain'
      ))

      const result = await manager.expire('refs/heads/main', {
        expireOlderThan: 90 * 24 * 60 * 60 // 90 days
      })

      expect(result.entriesRemoved).toBe(1)
      expect(result.entriesRemaining).toBe(1)

      const entries = await manager.getEntries('refs/heads/main')
      expect(entries.length).toBe(1)
      expect(entries[0].message).toBe('recent: should remain')
    })

    it('should not modify reflog in dry run mode', async () => {
      const now = Math.floor(Date.now() / 1000)
      const oldTimestamp = now - 100 * 24 * 60 * 60 // 100 days ago

      await manager.appendEntry('refs/heads/main', createSampleEntry(
        NULL_SHA, sampleSha,
        { ...sampleAuthor, timestamp: oldTimestamp },
        'old entry'
      ))

      const result = await manager.expire('refs/heads/main', {
        expireOlderThan: 90 * 24 * 60 * 60,
        dryRun: true
      })

      expect(result.entriesRemoved).toBe(1)

      // Entry should still exist
      const entries = await manager.getEntries('refs/heads/main')
      expect(entries.length).toBe(1)
    })

    it('should return zeros for non-existent reflog', async () => {
      const result = await manager.expire('refs/heads/nonexistent')

      expect(result.entriesRemoved).toBe(0)
      expect(result.entriesRemaining).toBe(0)
    })
  })

  describe('getEntryCount', () => {
    it('should return correct count', async () => {
      await manager.appendEntry('refs/heads/main', createSampleEntry())
      await manager.appendEntry('refs/heads/main', createSampleEntry())
      await manager.appendEntry('refs/heads/main', createSampleEntry())

      const count = await manager.getEntryCount('refs/heads/main')

      expect(count).toBe(3)
    })

    it('should return 0 for non-existent reflog', async () => {
      const count = await manager.getEntryCount('refs/heads/nonexistent')

      expect(count).toBe(0)
    })
  })
})

// ============================================================================
// Convenience Function Tests
// ============================================================================

describe('Convenience Functions', () => {
  describe('createReflogMessage', () => {
    it('should create commit message', () => {
      const msg = createReflogMessage('commit', 'Add new feature')

      expect(msg).toBe('commit: Add new feature')
    })

    it('should create checkout message', () => {
      const msg = createReflogMessage('checkout', 'moving from main to feature')

      expect(msg).toBe('checkout: moving from main to feature')
    })

    it('should create branch message', () => {
      const msg = createReflogMessage('branch', 'Created from HEAD')

      expect(msg).toBe('branch: Created from HEAD')
    })

    it('should handle operation without details', () => {
      const msg = createReflogMessage('reset')

      expect(msg).toBe('reset')
    })
  })

  describe('parseReflogReference', () => {
    it('should parse HEAD@{0}', () => {
      const result = parseReflogReference('HEAD@{0}')

      expect(result).toEqual({ refName: 'HEAD', specifier: '0' })
    })

    it('should parse HEAD@{5}', () => {
      const result = parseReflogReference('HEAD@{5}')

      expect(result).toEqual({ refName: 'HEAD', specifier: '5' })
    })

    it('should parse main@{yesterday}', () => {
      const result = parseReflogReference('main@{yesterday}')

      expect(result).toEqual({ refName: 'main', specifier: 'yesterday' })
    })

    it('should parse refs/heads/feature@{2.days.ago}', () => {
      const result = parseReflogReference('refs/heads/feature@{2.days.ago}')

      expect(result).toEqual({ refName: 'refs/heads/feature', specifier: '2.days.ago' })
    })

    it('should return null for regular ref', () => {
      const result = parseReflogReference('main')

      expect(result).toBeNull()
    })

    it('should return null for invalid format', () => {
      const result = parseReflogReference('HEAD@5')

      expect(result).toBeNull()
    })
  })

  describe('parseReflogSpecifier', () => {
    it('should parse small number as index', () => {
      const result = parseReflogSpecifier('5')

      expect(result).toEqual({ type: 'index', value: 5 })
    })

    it('should parse 0 as index', () => {
      const result = parseReflogSpecifier('0')

      expect(result).toEqual({ type: 'index', value: 0 })
    })

    it('should parse large number as timestamp', () => {
      const result = parseReflogSpecifier('1704067200')

      expect(result).toEqual({ type: 'time', value: 1704067200 })
    })

    it('should return null for non-numeric specifier', () => {
      const result = parseReflogSpecifier('yesterday')

      expect(result).toBeNull()
    })
  })
})

// ============================================================================
// Integration Tests
// ============================================================================

describe('Reflog Integration', () => {
  let backend: ReflogStorageBackend
  let manager: ReflogManager

  beforeEach(() => {
    backend = createMockBackend()
    manager = new ReflogManager(backend)
  })

  it('should track branch creation and commits', async () => {
    // Simulate branch creation
    await manager.appendEntry('refs/heads/feature', {
      oldSha: NULL_SHA,
      newSha: sampleSha,
      author: sampleAuthor,
      message: createReflogMessage('branch', 'Created from main')
    })

    // Simulate first commit
    await manager.appendEntry('refs/heads/feature', {
      oldSha: sampleSha,
      newSha: sampleSha2,
      author: sampleAuthor,
      message: createReflogMessage('commit', 'Add login form')
    })

    // Simulate second commit
    await manager.appendEntry('refs/heads/feature', {
      oldSha: sampleSha2,
      newSha: sampleSha3,
      author: sampleAuthor,
      message: createReflogMessage('commit', 'Add validation')
    })

    // Verify we can resolve refs at different points
    expect(await manager.resolveRefAtIndex('refs/heads/feature', 0)).toBe(sampleSha3)
    expect(await manager.resolveRefAtIndex('refs/heads/feature', 1)).toBe(sampleSha2)
    expect(await manager.resolveRefAtIndex('refs/heads/feature', 2)).toBe(sampleSha)

    // Verify entry count
    expect(await manager.getEntryCount('refs/heads/feature')).toBe(3)

    // Verify listing
    const entries = await manager.getEntries('refs/heads/feature')
    expect(entries[0].message).toBe('commit: Add validation')
    expect(entries[2].message).toBe('branch: Created from main')
  })

  it('should track HEAD movements separately', async () => {
    // Set up HEAD reflog
    await manager.appendEntry('HEAD', {
      oldSha: sampleSha,
      newSha: sampleSha2,
      author: sampleAuthor,
      message: createReflogMessage('checkout', 'moving from main to feature')
    })

    await manager.appendEntry('HEAD', {
      oldSha: sampleSha2,
      newSha: sampleSha3,
      author: sampleAuthor,
      message: createReflogMessage('commit', 'Add feature')
    })

    // Set up branch reflog separately
    await manager.appendEntry('refs/heads/feature', {
      oldSha: sampleSha2,
      newSha: sampleSha3,
      author: sampleAuthor,
      message: createReflogMessage('commit', 'Add feature')
    })

    // Both should exist independently
    expect(await manager.getEntryCount('HEAD')).toBe(2)
    expect(await manager.getEntryCount('refs/heads/feature')).toBe(1)

    // List should show both
    const reflogs = await manager.listReflogs()
    expect(reflogs).toContain('HEAD')
    expect(reflogs).toContain('refs/heads/feature')
  })
})
