import { describe, it, expect, beforeEach } from 'vitest'
import {
  setRepositoryContext,
  invokeTool,
  getTool,
  RepositoryContext,
} from '../../../src/mcp/tools'
import type { CommitObject, TreeObject } from '../../../src/types/objects'

describe('git_reflog MCP Tool', () => {
  let mockContext: RepositoryContext

  // Test fixtures - commit SHAs (must be valid hex: 0-9, a-f only)
  const testCommitSha1 = 'abc123def456789012345678901234567890abcd'
  const testCommitSha2 = 'def456abc789012345678901234567890abcdef'
  const testCommitSha3 = 'cdf789def012345678901234567890abcdef012'
  const testCommitSha4 = 'aaa111bbb222ccc333ddd444eee555fff666777'
  const testTreeSha = 'aaee1234567890123456789012345678901234567'
  const testBlobSha = 'bbcc1234567890123456789012345678901234567'

  // Mock commits for reflog entries
  const mockCommit1: CommitObject = {
    type: 'commit',
    data: new Uint8Array(),
    tree: testTreeSha,
    parents: [],
    author: {
      name: 'Alice Author',
      email: 'alice@example.com',
      timestamp: 1672531200, // 2023-01-01 00:00:00 UTC
      timezone: '+0000',
    },
    committer: {
      name: 'Alice Author',
      email: 'alice@example.com',
      timestamp: 1672531200,
      timezone: '+0000',
    },
    message: 'Initial commit',
  }

  const mockCommit2: CommitObject = {
    type: 'commit',
    data: new Uint8Array(),
    tree: testTreeSha,
    parents: [testCommitSha1],
    author: {
      name: 'Bob Builder',
      email: 'bob@example.com',
      timestamp: 1672617600, // 2023-01-02 00:00:00 UTC
      timezone: '-0500',
    },
    committer: {
      name: 'Bob Builder',
      email: 'bob@example.com',
      timestamp: 1672617600,
      timezone: '-0500',
    },
    message: 'Add feature X',
  }

  const mockCommit3: CommitObject = {
    type: 'commit',
    data: new Uint8Array(),
    tree: testTreeSha,
    parents: [testCommitSha2],
    author: {
      name: 'Carol Coder',
      email: 'carol@example.com',
      timestamp: 1672704000, // 2023-01-03 00:00:00 UTC
      timezone: '+0530',
    },
    committer: {
      name: 'Carol Coder',
      email: 'carol@example.com',
      timestamp: 1672704000,
      timezone: '+0530',
    },
    message: 'Fix bug in feature X',
  }

  const mockCommit4: CommitObject = {
    type: 'commit',
    data: new Uint8Array(),
    tree: testTreeSha,
    parents: [testCommitSha3],
    author: {
      name: 'Dave Developer',
      email: 'dave@example.com',
      timestamp: 1672790400, // 2023-01-04 00:00:00 UTC
      timezone: '+0000',
    },
    committer: {
      name: 'Dave Developer',
      email: 'dave@example.com',
      timestamp: 1672790400,
      timezone: '+0000',
    },
    message: 'Merge branch feature into main',
  }

  // Mock reflog entries
  const mockReflogEntries = [
    {
      sha: testCommitSha4,
      previousSha: testCommitSha3,
      author: { name: 'Dave Developer', email: 'dave@example.com', timestamp: 1672790400, timezone: '+0000' },
      message: 'commit (merge): Merge branch feature into main',
    },
    {
      sha: testCommitSha3,
      previousSha: testCommitSha2,
      author: { name: 'Carol Coder', email: 'carol@example.com', timestamp: 1672704000, timezone: '+0530' },
      message: 'commit: Fix bug in feature X',
    },
    {
      sha: testCommitSha2,
      previousSha: testCommitSha1,
      author: { name: 'Bob Builder', email: 'bob@example.com', timestamp: 1672617600, timezone: '-0500' },
      message: 'commit: Add feature X',
    },
    {
      sha: testCommitSha1,
      previousSha: '0000000000000000000000000000000000000000',
      author: { name: 'Alice Author', email: 'alice@example.com', timestamp: 1672531200, timezone: '+0000' },
      message: 'commit (initial): Initial commit',
    },
  ]

  beforeEach(() => {
    // Create a mock repository context for testing
    mockContext = {
      objectStore: {
        getObject: async (sha: string) => {
          if (sha === testBlobSha) {
            const content = new TextEncoder().encode('Hello, World!')
            return { type: 'blob', data: content }
          }
          return null
        },
        getCommit: async (sha: string) => {
          if (sha === testCommitSha1) return mockCommit1
          if (sha === testCommitSha2) return mockCommit2
          if (sha === testCommitSha3) return mockCommit3
          if (sha === testCommitSha4) return mockCommit4
          return null
        },
        getTree: async (sha: string) => {
          if (sha === testTreeSha) {
            return {
              type: 'tree',
              data: new Uint8Array(),
              entries: [
                {
                  mode: '100644',
                  name: 'README.md',
                  sha: testBlobSha,
                },
              ],
            } as TreeObject
          }
          return null
        },
        getBlob: async (sha: string) => {
          if (sha === testBlobSha) {
            return new TextEncoder().encode('Hello, World!')
          }
          return null
        },
        storeObject: async (type: string, data: Uint8Array) => {
          return 'newsha1234567890123456789012345678901234'
        },
        hasObject: async (sha: string) => {
          return [testCommitSha1, testCommitSha2, testCommitSha3, testCommitSha4, testTreeSha, testBlobSha].includes(sha)
        },
      },
      refStore: {
        getRef: async (name: string) => {
          if (name === 'refs/heads/main') return testCommitSha4
          if (name === 'refs/heads/feature') return testCommitSha2
          if (name === 'refs/tags/v1.0.0') return testCommitSha1
          return null
        },
        setRef: async () => {},
        deleteRef: async () => {},
        listRefs: async () => {
          return [
            { name: 'refs/heads/main', sha: testCommitSha4 },
            { name: 'refs/heads/feature', sha: testCommitSha2 },
            { name: 'refs/tags/v1.0.0', sha: testCommitSha1 },
          ]
        },
        getSymbolicRef: async (name: string) => {
          if (name === 'HEAD') return 'refs/heads/main'
          return null
        },
        setSymbolicRef: async () => {},
        getHead: async () => testCommitSha4,
        // Reflog-specific methods
        getReflog: async (ref: string) => {
          if (ref === 'HEAD' || ref === 'refs/heads/main') {
            return mockReflogEntries
          }
          if (ref === 'refs/heads/feature') {
            return mockReflogEntries.slice(2) // Only entries for feature branch
          }
          return []
        },
      },
    }

    setRepositoryContext(mockContext)
  })

  describe('Tool Definition', () => {
    it('should have git_reflog tool registered', () => {
      const tool = getTool('git_reflog')
      expect(tool).toBeDefined()
    })

    it('should have correct tool name', () => {
      const tool = getTool('git_reflog')
      expect(tool?.name).toBe('git_reflog')
    })

    it('should have descriptive description', () => {
      const tool = getTool('git_reflog')
      expect(tool?.description).toBeDefined()
      expect(tool?.description.toLowerCase()).toContain('reflog')
      expect(tool?.description.length).toBeGreaterThan(20)
    })

    it('should have proper input schema', () => {
      const tool = getTool('git_reflog')
      expect(tool?.inputSchema).toBeDefined()
      expect(tool?.inputSchema.type).toBe('object')
      expect(tool?.inputSchema.properties).toBeDefined()
    })

    it('should have optional ref parameter', () => {
      const tool = getTool('git_reflog')
      expect(tool?.inputSchema.properties).toHaveProperty('ref')
      expect(tool?.inputSchema.properties?.ref?.type).toBe('string')
      expect(tool?.inputSchema.required).not.toContain('ref')
    })

    it('should have optional max_count parameter', () => {
      const tool = getTool('git_reflog')
      expect(tool?.inputSchema.properties).toHaveProperty('max_count')
      expect(tool?.inputSchema.properties?.max_count?.type).toBe('number')
      expect(tool?.inputSchema.required).not.toContain('max_count')
    })

    it('should have optional skip parameter', () => {
      const tool = getTool('git_reflog')
      expect(tool?.inputSchema.properties).toHaveProperty('skip')
      expect(tool?.inputSchema.properties?.skip?.type).toBe('number')
      expect(tool?.inputSchema.required).not.toContain('skip')
    })

    it('should have optional date parameter with enum', () => {
      const tool = getTool('git_reflog')
      expect(tool?.inputSchema.properties).toHaveProperty('date')
      expect(tool?.inputSchema.properties?.date?.type).toBe('string')
      expect(tool?.inputSchema.properties?.date?.enum).toBeDefined()
      expect(tool?.inputSchema.properties?.date?.enum).toContain('relative')
      expect(tool?.inputSchema.properties?.date?.enum).toContain('iso')
      expect(tool?.inputSchema.properties?.date?.enum).toContain('short')
    })

    it('should have optional all parameter', () => {
      const tool = getTool('git_reflog')
      expect(tool?.inputSchema.properties).toHaveProperty('all')
      expect(tool?.inputSchema.properties?.all?.type).toBe('boolean')
      expect(tool?.inputSchema.required).not.toContain('all')
    })
  })

  describe('Show Reflog Entries', () => {
    it('should show reflog entries for HEAD by default', async () => {
      const result = await invokeTool('git_reflog', {})

      expect(result.isError).toBe(false)
      expect(result.content[0].type).toBe('text')
      const text = result.content[0].text || ''
      // Should contain reflog entries
      expect(text).toMatch(/[a-f0-9]{7,}/)
    })

    it('should show HEAD@{n} notation', async () => {
      const result = await invokeTool('git_reflog', {})

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should show HEAD@{0}, HEAD@{1}, etc.
      expect(text).toMatch(/HEAD@\{0\}/)
    })

    it('should show commit SHA for each entry', async () => {
      const result = await invokeTool('git_reflog', {})

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should contain abbreviated SHA
      expect(text).toMatch(/^[a-f0-9]{7,}/m)
    })

    it('should show operation descriptions', async () => {
      const result = await invokeTool('git_reflog', {})

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should contain operation type like commit, checkout, merge
      expect(text).toMatch(/commit|checkout|merge|rebase|reset/i)
    })

    it('should show commit messages', async () => {
      const result = await invokeTool('git_reflog', {})

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should contain commit messages from our mock data
      expect(text).toMatch(/Initial commit|Add feature X|Fix bug|Merge branch/i)
    })

    it('should show entries in reverse chronological order', async () => {
      const result = await invokeTool('git_reflog', {})

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Most recent entry (HEAD@{0}) should appear before older entries
      const lines = text.split('\n').filter(l => l.trim())
      // First non-empty line should reference HEAD@{0}
      expect(lines[0]).toMatch(/HEAD@\{0\}/)
    })

    it('should show previous ref positions', async () => {
      const result = await invokeTool('git_reflog', {})

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should have multiple entries showing ref history
      expect(text).toMatch(/HEAD@\{1\}|HEAD@\{2\}|HEAD@\{3\}/)
    })
  })

  describe('Ref Filtering', () => {
    it('should show reflog for specific branch', async () => {
      const result = await invokeTool('git_reflog', {
        ref: 'main',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toBeDefined()
    })

    it('should show reflog for HEAD explicitly', async () => {
      const result = await invokeTool('git_reflog', {
        ref: 'HEAD',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toMatch(/HEAD@\{/)
    })

    it('should show reflog for feature branch', async () => {
      const result = await invokeTool('git_reflog', {
        ref: 'feature',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toBeDefined()
    })

    it('should show reflog with refs/heads/ prefix', async () => {
      const result = await invokeTool('git_reflog', {
        ref: 'refs/heads/main',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toBeDefined()
    })

    it('should handle abbreviated ref names', async () => {
      const result = await invokeTool('git_reflog', {
        ref: 'main',
      })

      // Should resolve main to refs/heads/main
      expect(result.isError).toBe(false)
    })
  })

  describe('Entry Count Limiting', () => {
    it('should limit entries with max_count', async () => {
      const result = await invokeTool('git_reflog', {
        max_count: 2,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      const lines = text.split('\n').filter(l => l.includes('HEAD@{'))
      // Should have at most 2 entries
      expect(lines.length).toBeLessThanOrEqual(2)
    })

    it('should show only one entry with max_count=1', async () => {
      const result = await invokeTool('git_reflog', {
        max_count: 1,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should only have HEAD@{0}
      expect(text).toMatch(/HEAD@\{0\}/)
      expect(text).not.toMatch(/HEAD@\{1\}/)
    })

    it('should show all entries when max_count exceeds total', async () => {
      const result = await invokeTool('git_reflog', {
        max_count: 100,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should show all available entries
      expect(text).toBeDefined()
    })

    it('should skip entries with skip parameter', async () => {
      const result = await invokeTool('git_reflog', {
        skip: 1,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should not have HEAD@{0} (skipped)
      expect(text).not.toMatch(/HEAD@\{0\}/)
      // Should have HEAD@{1} as first entry
      expect(text).toMatch(/HEAD@\{1\}/)
    })

    it('should combine skip and max_count', async () => {
      const result = await invokeTool('git_reflog', {
        skip: 1,
        max_count: 2,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should skip first entry and show 2 entries
      expect(text).not.toMatch(/HEAD@\{0\}/)
      expect(text).toMatch(/HEAD@\{1\}/)
      expect(text).toMatch(/HEAD@\{2\}/)
    })

    it('should handle skip beyond available entries', async () => {
      const result = await invokeTool('git_reflog', {
        skip: 100,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should return empty or message indicating no entries
      expect(text).toBeDefined()
    })
  })

  describe('Date Formatting', () => {
    it('should format dates as relative by default or when specified', async () => {
      const result = await invokeTool('git_reflog', {
        date: 'relative',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Relative dates like "2 days ago", "3 weeks ago"
      expect(text).toMatch(/ago|seconds?|minutes?|hours?|days?|weeks?|months?|years?/i)
    })

    it('should format dates as ISO when specified', async () => {
      const result = await invokeTool('git_reflog', {
        date: 'iso',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // ISO format like 2023-01-01T00:00:00+0000
      expect(text).toMatch(/\d{4}-\d{2}-\d{2}/)
    })

    it('should format dates as short when specified', async () => {
      const result = await invokeTool('git_reflog', {
        date: 'short',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Short format like 2023-01-01
      expect(text).toMatch(/\d{4}-\d{2}-\d{2}/)
    })
  })

  describe('All Refs Option', () => {
    it('should show reflog for all refs when all=true', async () => {
      const result = await invokeTool('git_reflog', {
        all: true,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should show entries from multiple refs
      expect(text).toBeDefined()
    })

    it('should show only HEAD reflog when all=false', async () => {
      const result = await invokeTool('git_reflog', {
        all: false,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should show only HEAD entries
      expect(text).toMatch(/HEAD@\{/)
    })

    it('should include entries from all branches when all=true', async () => {
      const result = await invokeTool('git_reflog', {
        all: true,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // May include refs like main, feature, etc.
      expect(text).toBeDefined()
    })
  })

  describe('Error Handling', () => {
    it('should return error when repository context not set', async () => {
      setRepositoryContext(null)

      const result = await invokeTool('git_reflog', {})

      expect(result.isError).toBe(true)
      expect(result.content[0].text).toMatch(/repository context|not available/i)

      // Restore context for other tests
      setRepositoryContext(mockContext)
    })

    it('should return error for non-existent ref', async () => {
      const result = await invokeTool('git_reflog', {
        ref: 'nonexistent-branch',
      })

      expect(result.isError).toBe(true)
      expect(result.content[0].text).toMatch(/not found|does not exist|invalid ref/i)
    })

    it('should return error for invalid max_count (negative)', async () => {
      const result = await invokeTool('git_reflog', {
        max_count: -5,
      })

      expect(result.isError).toBe(true)
      expect(result.content[0].text).toMatch(/invalid|must be at least|positive|max_count/i)
    })

    it('should return error for invalid skip (negative)', async () => {
      const result = await invokeTool('git_reflog', {
        skip: -1,
      })

      expect(result.isError).toBe(true)
      expect(result.content[0].text).toMatch(/invalid|must be at least|positive|skip/i)
    })

    it('should return error for invalid date format', async () => {
      const result = await invokeTool('git_reflog', {
        date: 'invalid-format',
      })

      expect(result.isError).toBe(true)
      expect(result.content[0].text).toMatch(/invalid|must be one of/i)
    })

    it('should reject shell injection in ref parameter', async () => {
      const result = await invokeTool('git_reflog', {
        ref: 'HEAD; rm -rf /',
      })

      expect(result.isError).toBe(true)
      expect(result.content[0].text).toMatch(/invalid|forbidden/i)
    })

    it('should reject path traversal in ref parameter', async () => {
      const result = await invokeTool('git_reflog', {
        ref: '../../../etc/passwd',
      })

      expect(result.isError).toBe(true)
      expect(result.content[0].text).toMatch(/invalid|forbidden/i)
    })
  })

  describe('Edge Cases', () => {
    it('should handle empty reflog', async () => {
      // Mock empty reflog
      mockContext.refStore.getReflog = async () => []

      const result = await invokeTool('git_reflog', {})

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should return empty result or message
      expect(text).toBeDefined()
    })

    it('should handle reflog with single entry', async () => {
      mockContext.refStore.getReflog = async () => [mockReflogEntries[0]]

      const result = await invokeTool('git_reflog', {})

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toMatch(/HEAD@\{0\}/)
    })

    it('should handle very long reflog', async () => {
      // Create many reflog entries
      const manyEntries = Array.from({ length: 1000 }, (_, i) => ({
        sha: `abc${String(i).padStart(37, '0')}`,
        previousSha: `abc${String(i + 1).padStart(37, '0')}`,
        author: { name: 'Test', email: 'test@example.com', timestamp: 1672531200 + i * 3600, timezone: '+0000' },
        message: `commit: Test commit ${i}`,
      }))
      mockContext.refStore.getReflog = async () => manyEntries

      const result = await invokeTool('git_reflog', {
        max_count: 10,
      })

      expect(result.isError).toBe(false)
      // Should handle without crashing
      expect(result.content[0].text).toBeDefined()
    })

    it('should handle reflog entry with special characters in message', async () => {
      mockContext.refStore.getReflog = async () => [
        {
          sha: testCommitSha1,
          previousSha: '0000000000000000000000000000000000000000',
          author: { name: 'Test', email: 'test@example.com', timestamp: 1672531200, timezone: '+0000' },
          message: 'commit: Message with "quotes" and <brackets>',
        },
      ]

      const result = await invokeTool('git_reflog', {})

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toContain('quotes')
    })

    it('should handle reflog entry with unicode in message', async () => {
      mockContext.refStore.getReflog = async () => [
        {
          sha: testCommitSha1,
          previousSha: '0000000000000000000000000000000000000000',
          author: { name: 'Test', email: 'test@example.com', timestamp: 1672531200, timezone: '+0000' },
          message: 'commit: Message with unicode: Hola mundo',
        },
      ]

      const result = await invokeTool('git_reflog', {})

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toContain('Hola mundo')
    })

    it('should handle checkout operation entries', async () => {
      mockContext.refStore.getReflog = async () => [
        {
          sha: testCommitSha2,
          previousSha: testCommitSha1,
          author: { name: 'Test', email: 'test@example.com', timestamp: 1672617600, timezone: '+0000' },
          message: 'checkout: moving from main to feature',
        },
      ]

      const result = await invokeTool('git_reflog', {})

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toMatch(/checkout/i)
    })

    it('should handle reset operation entries', async () => {
      mockContext.refStore.getReflog = async () => [
        {
          sha: testCommitSha1,
          previousSha: testCommitSha3,
          author: { name: 'Test', email: 'test@example.com', timestamp: 1672704000, timezone: '+0000' },
          message: 'reset: moving to HEAD~2',
        },
      ]

      const result = await invokeTool('git_reflog', {})

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toMatch(/reset/i)
    })

    it('should handle rebase operation entries', async () => {
      mockContext.refStore.getReflog = async () => [
        {
          sha: testCommitSha3,
          previousSha: testCommitSha2,
          author: { name: 'Test', email: 'test@example.com', timestamp: 1672704000, timezone: '+0000' },
          message: 'rebase (finish): refs/heads/feature onto abc123',
        },
      ]

      const result = await invokeTool('git_reflog', {})

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toMatch(/rebase/i)
    })

    it('should handle pull operation entries', async () => {
      mockContext.refStore.getReflog = async () => [
        {
          sha: testCommitSha4,
          previousSha: testCommitSha3,
          author: { name: 'Test', email: 'test@example.com', timestamp: 1672790400, timezone: '+0000' },
          message: 'pull: Fast-forward',
        },
      ]

      const result = await invokeTool('git_reflog', {})

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toMatch(/pull/i)
    })

    it('should handle stash operation entries', async () => {
      mockContext.refStore.getReflog = async () => [
        {
          sha: testCommitSha1,
          previousSha: '0000000000000000000000000000000000000000',
          author: { name: 'Test', email: 'test@example.com', timestamp: 1672531200, timezone: '+0000' },
          message: 'WIP on main: abc1234 Initial commit',
        },
      ]

      const result = await invokeTool('git_reflog', {
        ref: 'stash',
      })

      // stash reflog may or may not exist
      expect(result).toBeDefined()
    })
  })

  describe('Output Formatting', () => {
    it('should format reflog entries consistently', async () => {
      const result = await invokeTool('git_reflog', {})

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      const lines = text.trim().split('\n').filter(l => l.trim())
      // Each line should have consistent format
      for (const line of lines) {
        expect(line.length).toBeGreaterThan(0)
      }
    })

    it('should use abbreviated SHA in output', async () => {
      const result = await invokeTool('git_reflog', {})

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should use 7-8 character abbreviated SHA, not full 40 char
      expect(text).toMatch(/^[a-f0-9]{7,8}/m)
    })

    it('should format ref selector correctly', async () => {
      const result = await invokeTool('git_reflog', {})

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should show ref@{n} format
      expect(text).toMatch(/@\{\d+\}/)
    })

    it('should separate entries clearly', async () => {
      const result = await invokeTool('git_reflog', {})

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Each entry should be on its own line
      const lines = text.split('\n').filter(l => l.includes('@{'))
      expect(lines.length).toBeGreaterThan(0)
    })
  })

  describe('Performance', () => {
    it('should handle reflog request efficiently', async () => {
      const startTime = Date.now()

      const result = await invokeTool('git_reflog', {})

      const elapsed = Date.now() - startTime

      expect(result.isError).toBe(false)
      // Should complete within reasonable time
      expect(elapsed).toBeLessThan(5000)
    })

    it('should handle large reflog with limit efficiently', async () => {
      // Create many reflog entries
      const manyEntries = Array.from({ length: 10000 }, (_, i) => ({
        sha: `abc${String(i).padStart(37, '0')}`,
        previousSha: `abc${String(i + 1).padStart(37, '0')}`,
        author: { name: 'Test', email: 'test@example.com', timestamp: 1672531200 + i, timezone: '+0000' },
        message: `commit: Test commit ${i}`,
      }))
      mockContext.refStore.getReflog = async () => manyEntries

      const startTime = Date.now()

      const result = await invokeTool('git_reflog', {
        max_count: 10,
      })

      const elapsed = Date.now() - startTime

      expect(result.isError).toBe(false)
      // Should be fast due to limit
      expect(elapsed).toBeLessThan(1000)
    })
  })
})
