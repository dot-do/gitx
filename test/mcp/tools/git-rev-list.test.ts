import { describe, it, expect, beforeEach } from 'vitest'
import {
  setRepositoryContext,
  invokeTool,
  getTool,
  RepositoryContext,
} from '../../../src/mcp/tools'
import type { CommitObject } from '../../../src/types/objects'

describe('git_rev_list MCP Tool', () => {
  let mockContext: RepositoryContext

  // Test fixtures - commit SHAs (must be valid hex: 0-9, a-f only)
  const testCommitSha1 = 'aaa1234567890123456789012345678901234567' // oldest
  const testCommitSha2 = 'bbb2345678901234567890123456789012345678' // middle
  const testCommitSha3 = 'ccc3456789012345678901234567890123456789' // middle
  const testCommitSha4 = 'ddd4567890123456789012345678901234567890' // HEAD/newest
  const testTreeSha = 'eee5678901234567890123456789012345678901'

  // Mock commits for commit traversal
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
    message: 'Add feature X\n\nDetailed description here.',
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
      name: 'Alice Author',
      email: 'alice@example.com',
      timestamp: 1672790400, // 2023-01-04 00:00:00 UTC
      timezone: '+0000',
    },
    committer: {
      name: 'Alice Author',
      email: 'alice@example.com',
      timestamp: 1672790400,
      timezone: '+0000',
    },
    message: 'Update documentation',
  }

  beforeEach(() => {
    // Create a mock repository context for testing
    mockContext = {
      objectStore: {
        getObject: async (sha: string) => {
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
                  sha: 'blobsha123456789012345678901234567890abc',
                },
                {
                  mode: '100644',
                  name: 'src/index.ts',
                  sha: 'blobsha234567890123456789012345678901abc',
                },
              ],
            }
          }
          return null
        },
        getBlob: async (sha: string) => {
          return null
        },
        storeObject: async (type: string, data: Uint8Array) => {
          return 'newsha1234567890123456789012345678901234'
        },
        hasObject: async (sha: string) => {
          return [testCommitSha1, testCommitSha2, testCommitSha3, testCommitSha4, testTreeSha].includes(sha)
        },
      },
      refStore: {
        getRef: async (name: string) => {
          if (name === 'refs/heads/main') return testCommitSha4
          if (name === 'refs/heads/feature') return testCommitSha3
          if (name === 'refs/heads/develop') return testCommitSha2
          if (name === 'refs/tags/v1.0.0') return testCommitSha1
          if (name === 'refs/tags/v2.0.0') return testCommitSha3
          return null
        },
        setRef: async () => {},
        deleteRef: async () => {},
        listRefs: async () => {
          return [
            { name: 'refs/heads/main', sha: testCommitSha4 },
            { name: 'refs/heads/feature', sha: testCommitSha3 },
            { name: 'refs/heads/develop', sha: testCommitSha2 },
            { name: 'refs/tags/v1.0.0', sha: testCommitSha1 },
            { name: 'refs/tags/v2.0.0', sha: testCommitSha3 },
          ]
        },
        getSymbolicRef: async (name: string) => {
          if (name === 'HEAD') return 'refs/heads/main'
          return null
        },
        setSymbolicRef: async () => {},
        getHead: async () => testCommitSha4,
      },
    }

    setRepositoryContext(mockContext)
  })

  describe('Tool Definition', () => {
    it('should have git_rev_list tool registered', () => {
      const tool = getTool('git_rev_list')
      expect(tool).toBeDefined()
    })

    it('should have correct tool name', () => {
      const tool = getTool('git_rev_list')
      expect(tool?.name).toBe('git_rev_list')
    })

    it('should have descriptive description', () => {
      const tool = getTool('git_rev_list')
      expect(tool?.description).toBeDefined()
      expect(tool?.description.toLowerCase()).toMatch(/commit|list|revision/)
      expect(tool?.description.length).toBeGreaterThan(20)
    })

    it('should have proper input schema', () => {
      const tool = getTool('git_rev_list')
      expect(tool?.inputSchema).toBeDefined()
      expect(tool?.inputSchema.type).toBe('object')
      expect(tool?.inputSchema.properties).toBeDefined()
    })

    it('should require revision_range parameter', () => {
      const tool = getTool('git_rev_list')
      expect(tool?.inputSchema.required).toContain('revision_range')
    })

    it('should have revision_range parameter in schema', () => {
      const tool = getTool('git_rev_list')
      expect(tool?.inputSchema.properties).toHaveProperty('revision_range')
      expect(tool?.inputSchema.properties?.revision_range?.type).toBe('string')
      expect(tool?.inputSchema.properties?.revision_range?.description).toBeDefined()
    })

    it('should have optional max_count parameter', () => {
      const tool = getTool('git_rev_list')
      expect(tool?.inputSchema.properties).toHaveProperty('max_count')
      expect(tool?.inputSchema.properties?.max_count?.type).toBe('number')
      expect(tool?.inputSchema.required).not.toContain('max_count')
    })

    it('should have optional skip parameter', () => {
      const tool = getTool('git_rev_list')
      expect(tool?.inputSchema.properties).toHaveProperty('skip')
      expect(tool?.inputSchema.properties?.skip?.type).toBe('number')
      expect(tool?.inputSchema.required).not.toContain('skip')
    })

    it('should have optional since parameter', () => {
      const tool = getTool('git_rev_list')
      expect(tool?.inputSchema.properties).toHaveProperty('since')
      expect(tool?.inputSchema.properties?.since?.type).toBe('string')
      expect(tool?.inputSchema.required).not.toContain('since')
    })

    it('should have optional until parameter', () => {
      const tool = getTool('git_rev_list')
      expect(tool?.inputSchema.properties).toHaveProperty('until')
      expect(tool?.inputSchema.properties?.until?.type).toBe('string')
      expect(tool?.inputSchema.required).not.toContain('until')
    })

    it('should have optional author parameter', () => {
      const tool = getTool('git_rev_list')
      expect(tool?.inputSchema.properties).toHaveProperty('author')
      expect(tool?.inputSchema.properties?.author?.type).toBe('string')
      expect(tool?.inputSchema.required).not.toContain('author')
    })

    it('should have optional grep parameter', () => {
      const tool = getTool('git_rev_list')
      expect(tool?.inputSchema.properties).toHaveProperty('grep')
      expect(tool?.inputSchema.properties?.grep?.type).toBe('string')
      expect(tool?.inputSchema.required).not.toContain('grep')
    })

    it('should have optional paths parameter as array', () => {
      const tool = getTool('git_rev_list')
      expect(tool?.inputSchema.properties).toHaveProperty('paths')
      expect(tool?.inputSchema.properties?.paths?.type).toBe('array')
      expect(tool?.inputSchema.properties?.paths?.items?.type).toBe('string')
      expect(tool?.inputSchema.required).not.toContain('paths')
    })
  })

  describe('Basic Commit Listing', () => {
    it('should list commits from HEAD', async () => {
      const result = await invokeTool('git_rev_list', {
        revision_range: 'HEAD',
      })

      expect(result.isError).toBe(false)
      expect(result.content[0].type).toBe('text')
      const text = result.content[0].text || ''
      // Should list commits in reverse chronological order
      expect(text).toContain(testCommitSha4)
    })

    it('should list all commits reachable from HEAD', async () => {
      const result = await invokeTool('git_rev_list', {
        revision_range: 'HEAD',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should contain all commits from HEAD back to initial
      expect(text).toContain(testCommitSha4)
      expect(text).toContain(testCommitSha3)
      expect(text).toContain(testCommitSha2)
      expect(text).toContain(testCommitSha1)
    })

    it('should list commits in reverse chronological order', async () => {
      const result = await invokeTool('git_rev_list', {
        revision_range: 'HEAD',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      const lines = text.trim().split('\n')
      // First commit should be newest (SHA4), last should be oldest (SHA1)
      expect(lines[0]).toContain(testCommitSha4.substring(0, 7))
      expect(lines[lines.length - 1]).toContain(testCommitSha1.substring(0, 7))
    })

    it('should list commits from specific branch', async () => {
      const result = await invokeTool('git_rev_list', {
        revision_range: 'feature',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // feature branch points to commit 3
      expect(text).toContain(testCommitSha3)
      expect(text).toContain(testCommitSha2)
      expect(text).toContain(testCommitSha1)
      // Should not contain commit 4 (only on main)
      expect(text).not.toContain(testCommitSha4)
    })

    it('should list commits from specific tag', async () => {
      const result = await invokeTool('git_rev_list', {
        revision_range: 'v1.0.0',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // v1.0.0 tag points to commit 1 (initial)
      expect(text).toContain(testCommitSha1)
      // Should only contain the initial commit
      expect(text).not.toContain(testCommitSha2)
      expect(text).not.toContain(testCommitSha3)
    })

    it('should list commits from specific SHA', async () => {
      const result = await invokeTool('git_rev_list', {
        revision_range: testCommitSha2,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should contain commit 2 and its ancestors
      expect(text).toContain(testCommitSha2)
      expect(text).toContain(testCommitSha1)
      // Should not contain commits 3 and 4
      expect(text).not.toContain(testCommitSha3)
      expect(text).not.toContain(testCommitSha4)
    })

    it('should output one SHA per line', async () => {
      const result = await invokeTool('git_rev_list', {
        revision_range: 'HEAD',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      const lines = text.trim().split('\n')
      // Each line should contain a valid SHA
      for (const line of lines) {
        expect(line).toMatch(/^[a-f0-9]{40}$/)
      }
    })
  })

  describe('Commit Range Filtering', () => {
    it('should support double-dot range notation (A..B)', async () => {
      const result = await invokeTool('git_rev_list', {
        revision_range: `${testCommitSha1}..${testCommitSha3}`,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should include commits reachable from SHA3 but not from SHA1
      expect(text).toContain(testCommitSha3)
      expect(text).toContain(testCommitSha2)
      // Should NOT include SHA1 (it's excluded)
      expect(text).not.toContain(testCommitSha1)
    })

    it('should support branch range notation', async () => {
      const result = await invokeTool('git_rev_list', {
        revision_range: 'develop..main',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // main is at SHA4, develop is at SHA2
      // Should include commits on main not on develop
      expect(text).toContain(testCommitSha4)
      expect(text).toContain(testCommitSha3)
      // Should not include SHA2 or SHA1
      expect(text).not.toContain(testCommitSha2)
      expect(text).not.toContain(testCommitSha1)
    })

    it('should support triple-dot range notation (A...B)', async () => {
      const result = await invokeTool('git_rev_list', {
        revision_range: `${testCommitSha2}...${testCommitSha4}`,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Triple-dot shows commits reachable from either but not both
      // This is symmetric difference
      expect(text).toBeDefined()
    })

    it('should support caret exclusion (^A B)', async () => {
      const result = await invokeTool('git_rev_list', {
        revision_range: `^${testCommitSha1} ${testCommitSha3}`,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should include commits reachable from SHA3 excluding SHA1
      expect(text).toContain(testCommitSha3)
      expect(text).toContain(testCommitSha2)
      expect(text).not.toContain(testCommitSha1)
    })

    it('should support HEAD~n notation', async () => {
      const result = await invokeTool('git_rev_list', {
        revision_range: 'HEAD~2',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // HEAD~2 should resolve to commit 2
      expect(text).toContain(testCommitSha2)
      expect(text).toContain(testCommitSha1)
      expect(text).not.toContain(testCommitSha3)
      expect(text).not.toContain(testCommitSha4)
    })

    it('should support HEAD^n notation', async () => {
      const result = await invokeTool('git_rev_list', {
        revision_range: 'HEAD^',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // HEAD^ should be parent of HEAD (commit 3)
      expect(text).toContain(testCommitSha3)
      expect(text).not.toContain(testCommitSha4)
    })

    it('should handle empty range (no commits)', async () => {
      const result = await invokeTool('git_rev_list', {
        revision_range: `${testCommitSha4}..${testCommitSha1}`,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // SHA1 is ancestor of SHA4, so range is empty
      expect(text.trim()).toBe('')
    })
  })

  describe('max_count Option', () => {
    it('should limit results with max_count', async () => {
      const result = await invokeTool('git_rev_list', {
        revision_range: 'HEAD',
        max_count: 2,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      const lines = text.trim().split('\n').filter(l => l.length > 0)
      expect(lines.length).toBe(2)
    })

    it('should return most recent commits when limited', async () => {
      const result = await invokeTool('git_rev_list', {
        revision_range: 'HEAD',
        max_count: 2,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should return the 2 most recent commits
      expect(text).toContain(testCommitSha4)
      expect(text).toContain(testCommitSha3)
      expect(text).not.toContain(testCommitSha2)
      expect(text).not.toContain(testCommitSha1)
    })

    it('should handle max_count of 1', async () => {
      const result = await invokeTool('git_rev_list', {
        revision_range: 'HEAD',
        max_count: 1,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      const lines = text.trim().split('\n').filter(l => l.length > 0)
      expect(lines.length).toBe(1)
      expect(lines[0]).toContain(testCommitSha4)
    })

    it('should handle max_count larger than commit count', async () => {
      const result = await invokeTool('git_rev_list', {
        revision_range: 'HEAD',
        max_count: 100,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      const lines = text.trim().split('\n').filter(l => l.length > 0)
      // Should return all 4 commits
      expect(lines.length).toBe(4)
    })
  })

  describe('skip Option', () => {
    it('should skip commits with skip option', async () => {
      const result = await invokeTool('git_rev_list', {
        revision_range: 'HEAD',
        skip: 1,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should skip the first (newest) commit
      expect(text).not.toContain(testCommitSha4)
      expect(text).toContain(testCommitSha3)
      expect(text).toContain(testCommitSha2)
      expect(text).toContain(testCommitSha1)
    })

    it('should combine skip and max_count', async () => {
      const result = await invokeTool('git_rev_list', {
        revision_range: 'HEAD',
        skip: 1,
        max_count: 2,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      const lines = text.trim().split('\n').filter(l => l.length > 0)
      expect(lines.length).toBe(2)
      // Skip first, take next 2
      expect(text).not.toContain(testCommitSha4)
      expect(text).toContain(testCommitSha3)
      expect(text).toContain(testCommitSha2)
      expect(text).not.toContain(testCommitSha1)
    })

    it('should return empty when skip exceeds commit count', async () => {
      const result = await invokeTool('git_rev_list', {
        revision_range: 'HEAD',
        skip: 100,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text.trim()).toBe('')
    })
  })

  describe('Date Filtering', () => {
    it('should filter by since date', async () => {
      const result = await invokeTool('git_rev_list', {
        revision_range: 'HEAD',
        since: '2023-01-03',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should include commits from 2023-01-03 onwards
      expect(text).toContain(testCommitSha4) // 2023-01-04
      expect(text).toContain(testCommitSha3) // 2023-01-03
      // Should not include earlier commits
      expect(text).not.toContain(testCommitSha2) // 2023-01-02
      expect(text).not.toContain(testCommitSha1) // 2023-01-01
    })

    it('should filter by until date', async () => {
      const result = await invokeTool('git_rev_list', {
        revision_range: 'HEAD',
        until: '2023-01-02',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should include commits up to 2023-01-02
      expect(text).toContain(testCommitSha2) // 2023-01-02
      expect(text).toContain(testCommitSha1) // 2023-01-01
      // Should not include later commits
      expect(text).not.toContain(testCommitSha3) // 2023-01-03
      expect(text).not.toContain(testCommitSha4) // 2023-01-04
    })

    it('should combine since and until dates', async () => {
      const result = await invokeTool('git_rev_list', {
        revision_range: 'HEAD',
        since: '2023-01-02',
        until: '2023-01-03',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should only include commits in the date range
      expect(text).toContain(testCommitSha2) // 2023-01-02
      expect(text).toContain(testCommitSha3) // 2023-01-03
      expect(text).not.toContain(testCommitSha1) // 2023-01-01
      expect(text).not.toContain(testCommitSha4) // 2023-01-04
    })

    it('should support ISO 8601 date format', async () => {
      const result = await invokeTool('git_rev_list', {
        revision_range: 'HEAD',
        since: '2023-01-03T00:00:00Z',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toContain(testCommitSha3)
      expect(text).toContain(testCommitSha4)
    })

    it('should support relative dates', async () => {
      // This is harder to test with fixed timestamps
      // but the tool should accept relative date strings
      const result = await invokeTool('git_rev_list', {
        revision_range: 'HEAD',
        since: '1 week ago',
      })

      // Should not error on relative date format
      expect(result.isError).toBe(false)
    })
  })

  describe('Author Filtering', () => {
    it('should filter by author name', async () => {
      const result = await invokeTool('git_rev_list', {
        revision_range: 'HEAD',
        author: 'Alice',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Alice authored commits 1 and 4
      expect(text).toContain(testCommitSha1)
      expect(text).toContain(testCommitSha4)
      // Bob and Carol authored commits 2 and 3
      expect(text).not.toContain(testCommitSha2)
      expect(text).not.toContain(testCommitSha3)
    })

    it('should filter by author email', async () => {
      const result = await invokeTool('git_rev_list', {
        revision_range: 'HEAD',
        author: 'bob@example.com',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Only Bob authored commit 2
      expect(text).toContain(testCommitSha2)
      expect(text).not.toContain(testCommitSha1)
      expect(text).not.toContain(testCommitSha3)
      expect(text).not.toContain(testCommitSha4)
    })

    it('should support author pattern matching', async () => {
      const result = await invokeTool('git_rev_list', {
        revision_range: 'HEAD',
        author: 'Alice Author',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toContain(testCommitSha1)
      expect(text).toContain(testCommitSha4)
    })

    it('should be case-insensitive for author', async () => {
      const result = await invokeTool('git_rev_list', {
        revision_range: 'HEAD',
        author: 'alice',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toContain(testCommitSha1)
      expect(text).toContain(testCommitSha4)
    })

    it('should return empty for non-matching author', async () => {
      const result = await invokeTool('git_rev_list', {
        revision_range: 'HEAD',
        author: 'NonexistentAuthor',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text.trim()).toBe('')
    })
  })

  describe('Message Grep Filtering', () => {
    it('should filter by commit message pattern', async () => {
      const result = await invokeTool('git_rev_list', {
        revision_range: 'HEAD',
        grep: 'feature X',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Commits 2 and 3 mention "feature X"
      expect(text).toContain(testCommitSha2) // "Add feature X"
      expect(text).toContain(testCommitSha3) // "Fix bug in feature X"
      expect(text).not.toContain(testCommitSha1) // "Initial commit"
      expect(text).not.toContain(testCommitSha4) // "Update documentation"
    })

    it('should filter by single word in message', async () => {
      const result = await invokeTool('git_rev_list', {
        revision_range: 'HEAD',
        grep: 'Initial',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toContain(testCommitSha1)
      expect(text).not.toContain(testCommitSha2)
      expect(text).not.toContain(testCommitSha3)
      expect(text).not.toContain(testCommitSha4)
    })

    it('should support regex pattern in grep', async () => {
      const result = await invokeTool('git_rev_list', {
        revision_range: 'HEAD',
        grep: '^Fix',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Only commit 3 starts with "Fix"
      expect(text).toContain(testCommitSha3)
      expect(text).not.toContain(testCommitSha1)
      expect(text).not.toContain(testCommitSha2)
      expect(text).not.toContain(testCommitSha4)
    })

    it('should be case-insensitive for grep', async () => {
      const result = await invokeTool('git_rev_list', {
        revision_range: 'HEAD',
        grep: 'FEATURE',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toContain(testCommitSha2)
      expect(text).toContain(testCommitSha3)
    })

    it('should return empty for non-matching grep', async () => {
      const result = await invokeTool('git_rev_list', {
        revision_range: 'HEAD',
        grep: 'NonexistentPattern',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text.trim()).toBe('')
    })
  })

  describe('Path Filtering', () => {
    it('should filter by single path', async () => {
      // For path filtering, we need to mock tree changes
      const result = await invokeTool('git_rev_list', {
        revision_range: 'HEAD',
        paths: ['README.md'],
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should only include commits that modified README.md
      expect(text).toBeDefined()
    })

    it('should filter by multiple paths', async () => {
      const result = await invokeTool('git_rev_list', {
        revision_range: 'HEAD',
        paths: ['README.md', 'src/index.ts'],
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toBeDefined()
    })

    it('should filter by directory path', async () => {
      const result = await invokeTool('git_rev_list', {
        revision_range: 'HEAD',
        paths: ['src/'],
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toBeDefined()
    })

    it('should handle wildcard patterns in paths', async () => {
      const result = await invokeTool('git_rev_list', {
        revision_range: 'HEAD',
        paths: ['*.md'],
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toBeDefined()
    })

    it('should return empty for non-matching paths', async () => {
      const result = await invokeTool('git_rev_list', {
        revision_range: 'HEAD',
        paths: ['nonexistent/path/file.txt'],
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // If no commits modified this path, should be empty
      expect(text.trim()).toBe('')
    })
  })

  describe('Combined Filtering', () => {
    it('should combine author and max_count', async () => {
      const result = await invokeTool('git_rev_list', {
        revision_range: 'HEAD',
        author: 'Alice',
        max_count: 1,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      const lines = text.trim().split('\n').filter(l => l.length > 0)
      expect(lines.length).toBe(1)
      // Most recent Alice commit is SHA4
      expect(text).toContain(testCommitSha4)
    })

    it('should combine grep and author', async () => {
      const result = await invokeTool('git_rev_list', {
        revision_range: 'HEAD',
        author: 'Bob',
        grep: 'feature',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Only Bob's commit about feature is SHA2
      expect(text).toContain(testCommitSha2)
      expect(text).not.toContain(testCommitSha3) // Carol's fix
    })

    it('should combine date and author filters', async () => {
      const result = await invokeTool('git_rev_list', {
        revision_range: 'HEAD',
        author: 'Alice',
        since: '2023-01-03',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Only Alice's commit from 2023-01-04 (SHA4)
      expect(text).toContain(testCommitSha4)
      expect(text).not.toContain(testCommitSha1) // Too old
    })

    it('should combine all filters', async () => {
      const result = await invokeTool('git_rev_list', {
        revision_range: 'HEAD',
        max_count: 10,
        skip: 0,
        since: '2023-01-01',
        until: '2023-01-05',
        author: 'Alice',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should only include Alice's commits in the date range
      expect(text).toContain(testCommitSha1)
      expect(text).toContain(testCommitSha4)
    })
  })

  describe('Error Handling', () => {
    it('should return error when revision_range is missing', async () => {
      const result = await invokeTool('git_rev_list', {})

      expect(result.isError).toBe(true)
      expect(result.content[0].text).toMatch(/missing|required|revision_range/i)
    })

    it('should return error for invalid revision', async () => {
      const result = await invokeTool('git_rev_list', {
        revision_range: 'nonexistent-branch',
      })

      expect(result.isError).toBe(true)
      expect(result.content[0].text).toMatch(/not found|invalid|bad revision/i)
    })

    it('should return error for invalid SHA', async () => {
      const result = await invokeTool('git_rev_list', {
        revision_range: 'zzz-invalid-sha',
      })

      expect(result.isError).toBe(true)
      expect(result.content[0].text).toMatch(/invalid|not found|bad/i)
    })

    it('should return error when repository context not set', async () => {
      setRepositoryContext(null)

      const result = await invokeTool('git_rev_list', {
        revision_range: 'HEAD',
      })

      expect(result.isError).toBe(true)
      expect(result.content[0].text).toMatch(/repository context|not available/i)

      // Restore context for other tests
      setRepositoryContext(mockContext)
    })

    it('should return error for negative max_count', async () => {
      const result = await invokeTool('git_rev_list', {
        revision_range: 'HEAD',
        max_count: -1,
      })

      expect(result.isError).toBe(true)
      expect(result.content[0].text).toMatch(/invalid|must be at least|positive/i)
    })

    it('should return error for negative skip', async () => {
      const result = await invokeTool('git_rev_list', {
        revision_range: 'HEAD',
        skip: -5,
      })

      expect(result.isError).toBe(true)
      expect(result.content[0].text).toMatch(/invalid|must be at least|positive/i)
    })

    it('should return error for invalid date format', async () => {
      const result = await invokeTool('git_rev_list', {
        revision_range: 'HEAD',
        since: 'not-a-date',
      })

      expect(result.isError).toBe(true)
      expect(result.content[0].text).toMatch(/invalid|date|format/i)
    })

    it('should reject shell injection in revision_range', async () => {
      const result = await invokeTool('git_rev_list', {
        revision_range: 'HEAD; rm -rf /',
      })

      expect(result.isError).toBe(true)
      expect(result.content[0].text).toMatch(/invalid|forbidden/i)
    })

    it('should reject path traversal in paths', async () => {
      const result = await invokeTool('git_rev_list', {
        revision_range: 'HEAD',
        paths: ['../../../etc/passwd'],
      })

      expect(result.isError).toBe(true)
      expect(result.content[0].text).toMatch(/invalid|forbidden|path/i)
    })
  })

  describe('Edge Cases', () => {
    it('should handle initial commit with no parents', async () => {
      const result = await invokeTool('git_rev_list', {
        revision_range: testCommitSha1,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toContain(testCommitSha1)
      const lines = text.trim().split('\n').filter(l => l.length > 0)
      expect(lines.length).toBe(1)
    })

    it('should handle abbreviated SHA', async () => {
      const shortSha = testCommitSha3.substring(0, 7)
      const result = await invokeTool('git_rev_list', {
        revision_range: shortSha,
      })

      // Should resolve short SHA
      expect(result).toBeDefined()
    })

    it('should handle range where both ends are same commit', async () => {
      const result = await invokeTool('git_rev_list', {
        revision_range: `${testCommitSha2}..${testCommitSha2}`,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Same commit on both ends means empty range
      expect(text.trim()).toBe('')
    })

    it('should handle max_count of 0', async () => {
      const result = await invokeTool('git_rev_list', {
        revision_range: 'HEAD',
        max_count: 0,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // max_count of 0 should return no results
      expect(text.trim()).toBe('')
    })

    it('should handle skip of 0', async () => {
      const result = await invokeTool('git_rev_list', {
        revision_range: 'HEAD',
        skip: 0,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // skip 0 is the same as no skip
      const lines = text.trim().split('\n').filter(l => l.length > 0)
      expect(lines.length).toBe(4)
    })

    it('should handle empty paths array', async () => {
      const result = await invokeTool('git_rev_list', {
        revision_range: 'HEAD',
        paths: [],
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Empty paths should be same as no path filter
      const lines = text.trim().split('\n').filter(l => l.length > 0)
      expect(lines.length).toBe(4)
    })

    it('should handle author pattern that matches no commits', async () => {
      const result = await invokeTool('git_rev_list', {
        revision_range: 'HEAD',
        author: 'XYZ123NotAnAuthor',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text.trim()).toBe('')
    })
  })

  describe('Output Formatting', () => {
    it('should output full 40-character SHAs', async () => {
      const result = await invokeTool('git_rev_list', {
        revision_range: 'HEAD',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      const lines = text.trim().split('\n')
      for (const line of lines) {
        // Each line should be exactly a 40-char SHA
        expect(line).toMatch(/^[a-f0-9]{40}$/)
      }
    })

    it('should not include any extra output besides SHAs', async () => {
      const result = await invokeTool('git_rev_list', {
        revision_range: 'HEAD',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should not contain any commit metadata
      expect(text).not.toContain('Author')
      expect(text).not.toContain('Date')
      expect(text).not.toContain('commit')
    })

    it('should have one SHA per line with newline separator', async () => {
      const result = await invokeTool('git_rev_list', {
        revision_range: 'HEAD',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should be newline separated
      expect(text).toContain('\n')
      const lines = text.trim().split('\n')
      expect(lines.length).toBe(4)
    })
  })

  describe('Performance', () => {
    it('should handle request efficiently', async () => {
      const startTime = Date.now()

      const result = await invokeTool('git_rev_list', {
        revision_range: 'HEAD',
      })

      const elapsed = Date.now() - startTime

      expect(result.isError).toBe(false)
      // Should complete within reasonable time
      expect(elapsed).toBeLessThan(5000)
    })

    it('should handle limited request efficiently', async () => {
      const startTime = Date.now()

      const result = await invokeTool('git_rev_list', {
        revision_range: 'HEAD',
        max_count: 1,
      })

      const elapsed = Date.now() - startTime

      expect(result.isError).toBe(false)
      // Limited request should be even faster
      expect(elapsed).toBeLessThan(1000)
    })
  })
})
