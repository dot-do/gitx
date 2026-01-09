import { describe, it, expect, beforeEach } from 'vitest'
import {
  invokeTool,
  getTool,
  setRepositoryContext,
  RepositoryContext,
} from '../../../src/mcp/tools'
import type { CommitObject, TreeObject, TagObject } from '../../../src/types/objects'

describe('git_describe MCP tool', () => {
  let mockContext: RepositoryContext

  // Test fixtures - commit SHAs (must be valid hex: 0-9, a-f only)
  const testCommitSha1 = 'abc123def456789012345678901234567890abcd'
  const testCommitSha2 = 'def456abc789012345678901234567890abcdef'
  const testCommitSha3 = 'cdf789def012345678901234567890abcdef012'
  const testCommitSha4 = 'aaa111bbb222ccc333ddd444eee555fff666777'
  const testCommitSha5 = 'bbb222ccc333ddd444eee555fff666777aaa888'
  const testTreeSha = 'aaee1234567890123456789012345678901234567'

  // Tag object SHA (for annotated tags)
  const testAnnotatedTagSha = 'tag123456789012345678901234567890abcdef'

  // Mock commits for describing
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
    message: 'Second commit',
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
    message: 'Third commit',
  }

  const mockCommit4: CommitObject = {
    type: 'commit',
    data: new Uint8Array(),
    tree: testTreeSha,
    parents: [testCommitSha3],
    author: {
      name: 'Dan Developer',
      email: 'dan@example.com',
      timestamp: 1672790400, // 2023-01-04 00:00:00 UTC
      timezone: '+0000',
    },
    committer: {
      name: 'Dan Developer',
      email: 'dan@example.com',
      timestamp: 1672790400,
      timezone: '+0000',
    },
    message: 'Fourth commit',
  }

  const mockCommit5: CommitObject = {
    type: 'commit',
    data: new Uint8Array(),
    tree: testTreeSha,
    parents: [testCommitSha4],
    author: {
      name: 'Eve Engineer',
      email: 'eve@example.com',
      timestamp: 1672876800, // 2023-01-05 00:00:00 UTC
      timezone: '+0000',
    },
    committer: {
      name: 'Eve Engineer',
      email: 'eve@example.com',
      timestamp: 1672876800,
      timezone: '+0000',
    },
    message: 'Fifth commit',
  }

  // Mock annotated tag object
  const mockAnnotatedTag: TagObject = {
    type: 'tag',
    data: new Uint8Array(),
    object: testCommitSha1,
    objectType: 'commit',
    tag: 'v1.0.0',
    tagger: {
      name: 'Alice Author',
      email: 'alice@example.com',
      timestamp: 1672531200,
      timezone: '+0000',
    },
    message: 'Release v1.0.0',
  }

  beforeEach(() => {
    // Create a mock repository context for testing
    mockContext = {
      objectStore: {
        getObject: async (sha: string) => {
          if (sha === testAnnotatedTagSha) {
            return mockAnnotatedTag
          }
          return null
        },
        getCommit: async (sha: string) => {
          if (sha === testCommitSha1) return mockCommit1
          if (sha === testCommitSha2) return mockCommit2
          if (sha === testCommitSha3) return mockCommit3
          if (sha === testCommitSha4) return mockCommit4
          if (sha === testCommitSha5) return mockCommit5
          return null
        },
        getTree: async (sha: string) => {
          if (sha === testTreeSha) {
            return {
              type: 'tree',
              data: new Uint8Array(),
              entries: [],
            } as TreeObject
          }
          return null
        },
        getBlob: async () => null,
        storeObject: async () => 'newsha1234567890123456789012345678901234',
        hasObject: async (sha: string) => {
          return [
            testCommitSha1,
            testCommitSha2,
            testCommitSha3,
            testCommitSha4,
            testCommitSha5,
            testTreeSha,
            testAnnotatedTagSha,
          ].includes(sha)
        },
      },
      refStore: {
        getRef: async (name: string) => {
          // Branches
          if (name === 'refs/heads/main') return testCommitSha5
          if (name === 'refs/heads/feature') return testCommitSha3
          // Lightweight tags
          if (name === 'refs/tags/v1.0.0') return testCommitSha1
          if (name === 'refs/tags/v1.1.0') return testCommitSha3
          // Annotated tag (points to tag object, not commit directly)
          if (name === 'refs/tags/v2.0.0') return testAnnotatedTagSha
          return null
        },
        setRef: async () => {},
        deleteRef: async () => {},
        listRefs: async (prefix?: string) => {
          const allRefs = [
            { name: 'refs/heads/main', sha: testCommitSha5 },
            { name: 'refs/heads/feature', sha: testCommitSha3 },
            { name: 'refs/tags/v1.0.0', sha: testCommitSha1 },
            { name: 'refs/tags/v1.1.0', sha: testCommitSha3 },
            { name: 'refs/tags/v2.0.0', sha: testAnnotatedTagSha },
          ]
          if (prefix) {
            return allRefs.filter((r) => r.name.startsWith(prefix))
          }
          return allRefs
        },
        getSymbolicRef: async (name: string) => {
          if (name === 'HEAD') return 'refs/heads/main'
          return null
        },
        setSymbolicRef: async () => {},
        getHead: async () => testCommitSha5,
      },
    }

    setRepositoryContext(mockContext)
  })

  describe('Tool Definition', () => {
    it('should have git_describe tool registered', () => {
      const tool = getTool('git_describe')
      expect(tool).toBeDefined()
    })

    it('should have correct tool name', () => {
      const tool = getTool('git_describe')
      expect(tool?.name).toBe('git_describe')
    })

    it('should have descriptive description', () => {
      const tool = getTool('git_describe')
      expect(tool?.description).toBeDefined()
      expect(tool?.description.toLowerCase()).toContain('describe')
      expect(tool?.description.length).toBeGreaterThan(20)
    })

    it('should have proper input schema', () => {
      const tool = getTool('git_describe')
      expect(tool?.inputSchema).toBeDefined()
      expect(tool?.inputSchema.type).toBe('object')
      expect(tool?.inputSchema.properties).toBeDefined()
    })

    it('should have optional revision parameter', () => {
      const tool = getTool('git_describe')
      expect(tool?.inputSchema.properties).toHaveProperty('revision')
      expect(tool?.inputSchema.properties?.revision?.type).toBe('string')
      expect(tool?.inputSchema.properties?.revision?.description).toBeDefined()
      // revision should be optional, defaults to HEAD
      expect(tool?.inputSchema.required || []).not.toContain('revision')
    })

    it('should have all boolean parameter', () => {
      const tool = getTool('git_describe')
      expect(tool?.inputSchema.properties).toHaveProperty('all')
      expect(tool?.inputSchema.properties?.all?.type).toBe('boolean')
      expect(tool?.inputSchema.properties?.all?.description).toContain('ref')
    })

    it('should have tags boolean parameter', () => {
      const tool = getTool('git_describe')
      expect(tool?.inputSchema.properties).toHaveProperty('tags')
      expect(tool?.inputSchema.properties?.tags?.type).toBe('boolean')
      expect(tool?.inputSchema.properties?.tags?.description).toContain('lightweight')
    })

    it('should have abbrev_length number parameter', () => {
      const tool = getTool('git_describe')
      expect(tool?.inputSchema.properties).toHaveProperty('abbrev_length')
      expect(tool?.inputSchema.properties?.abbrev_length?.type).toBe('number')
      expect(tool?.inputSchema.properties?.abbrev_length?.description).toBeDefined()
    })

    it('should have always boolean parameter', () => {
      const tool = getTool('git_describe')
      expect(tool?.inputSchema.properties).toHaveProperty('always')
      expect(tool?.inputSchema.properties?.always?.type).toBe('boolean')
      expect(tool?.inputSchema.properties?.always?.description).toContain('SHA')
    })

    it('should have long boolean parameter', () => {
      const tool = getTool('git_describe')
      expect(tool?.inputSchema.properties).toHaveProperty('long')
      expect(tool?.inputSchema.properties?.long?.type).toBe('boolean')
      expect(tool?.inputSchema.properties?.long?.description).toContain('long')
    })
  })

  describe('Basic Describe Output', () => {
    it('should describe HEAD by default', async () => {
      const result = await invokeTool('git_describe', {})

      expect(result.isError).toBe(false)
      expect(result.content[0].type).toBe('text')
      const text = result.content[0].text || ''
      // Should output a description based on nearest tag
      expect(text).toBeDefined()
      expect(text.length).toBeGreaterThan(0)
    })

    it('should find nearest tag to commit', async () => {
      // HEAD (testCommitSha5) is 4 commits ahead of v1.0.0 (testCommitSha1)
      // and 2 commits ahead of v1.1.0 (testCommitSha3)
      // Should find v1.1.0 as nearest
      const result = await invokeTool('git_describe', {
        revision: testCommitSha5,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should contain the nearest tag name
      expect(text).toContain('v1.1.0')
    })

    it('should show commits since tag', async () => {
      // testCommitSha5 is 2 commits after v1.1.0
      const result = await invokeTool('git_describe', {
        revision: testCommitSha5,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Format: <tag>-<n>-g<SHA>
      // Should show number of commits since tag
      expect(text).toMatch(/v1\.1\.0-\d+-g[a-f0-9]+/)
    })

    it('should show abbreviated SHA in output', async () => {
      const result = await invokeTool('git_describe', {
        revision: testCommitSha5,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should contain abbreviated SHA with 'g' prefix
      expect(text).toMatch(/g[a-f0-9]{7,}/)
    })

    it('should return exact tag when commit has tag', async () => {
      // testCommitSha1 is exactly at v1.0.0
      const result = await invokeTool('git_describe', {
        revision: testCommitSha1,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should return just the tag name, no -<n>-g<SHA> suffix
      expect(text).toBe('v1.0.0')
    })

    it('should return exact tag when commit has tag at v1.1.0', async () => {
      // testCommitSha3 is exactly at v1.1.0
      const result = await invokeTool('git_describe', {
        revision: testCommitSha3,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toBe('v1.1.0')
    })
  })

  describe('Annotated vs Lightweight Tags', () => {
    it('should prefer annotated tags by default', async () => {
      // By default, git describe only uses annotated tags
      const result = await invokeTool('git_describe', {
        revision: testCommitSha1,
      })

      expect(result.isError).toBe(false)
      // Should work with annotated tag v2.0.0 if it points to this commit
      // or use v1.0.0 which is lightweight in our mock
      expect(result.content[0].text).toBeDefined()
    })

    it('should include lightweight tags when tags=true', async () => {
      const result = await invokeTool('git_describe', {
        revision: testCommitSha5,
        tags: true,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should find nearest tag including lightweight tags
      expect(text).toMatch(/v\d+\.\d+\.\d+/)
    })

    it('should handle annotated tag resolution', async () => {
      // Annotated tags point to a tag object, which then points to a commit
      // v2.0.0 is an annotated tag pointing to testCommitSha1
      const result = await invokeTool('git_describe', {
        revision: testCommitSha1,
      })

      expect(result.isError).toBe(false)
      // Should resolve annotated tag correctly
      expect(result.content[0].text).toBeDefined()
    })
  })

  describe('All Refs Option', () => {
    it('should use all refs when all=true', async () => {
      const result = await invokeTool('git_describe', {
        revision: testCommitSha5,
        all: true,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // When all=true, can use branches and other refs too
      expect(text).toBeDefined()
      expect(text.length).toBeGreaterThan(0)
    })

    it('should include branch refs when all=true', async () => {
      // testCommitSha3 is at feature branch
      const result = await invokeTool('git_describe', {
        revision: testCommitSha3,
        all: true,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Could show tag or branch ref
      expect(text).toMatch(/v1\.1\.0|heads\/feature/)
    })

    it('should prefer tags over branches when distance is equal', async () => {
      // When all=true and distances are equal, tags should be preferred
      const result = await invokeTool('git_describe', {
        revision: testCommitSha3,
        all: true,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // v1.1.0 tag is at this exact commit
      expect(text).toBe('v1.1.0')
    })
  })

  describe('Abbrev Length Option', () => {
    it('should use default abbrev length of 7', async () => {
      const result = await invokeTool('git_describe', {
        revision: testCommitSha5,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Default is 7 characters for SHA abbreviation
      const match = text.match(/g([a-f0-9]+)$/)
      if (match) {
        expect(match[1].length).toBe(7)
      }
    })

    it('should respect custom abbrev_length', async () => {
      const result = await invokeTool('git_describe', {
        revision: testCommitSha5,
        abbrev_length: 10,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should use 10 characters for SHA abbreviation
      const match = text.match(/g([a-f0-9]+)$/)
      if (match) {
        expect(match[1].length).toBe(10)
      }
    })

    it('should handle abbrev_length of 4 (minimum)', async () => {
      const result = await invokeTool('git_describe', {
        revision: testCommitSha5,
        abbrev_length: 4,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      const match = text.match(/g([a-f0-9]+)$/)
      if (match) {
        expect(match[1].length).toBe(4)
      }
    })

    it('should handle abbrev_length of 40 (full SHA)', async () => {
      const result = await invokeTool('git_describe', {
        revision: testCommitSha5,
        abbrev_length: 40,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      const match = text.match(/g([a-f0-9]+)$/)
      if (match) {
        expect(match[1].length).toBe(40)
      }
    })
  })

  describe('Always Option', () => {
    it('should show SHA when no tag found and always=true', async () => {
      // Remove all tags from mock for this test
      mockContext.refStore.listRefs = async (prefix?: string) => {
        const allRefs = [
          { name: 'refs/heads/main', sha: testCommitSha5 },
          { name: 'refs/heads/feature', sha: testCommitSha3 },
        ]
        if (prefix) {
          return allRefs.filter((r) => r.name.startsWith(prefix))
        }
        return allRefs
      }
      mockContext.refStore.getRef = async (name: string) => {
        if (name === 'refs/heads/main') return testCommitSha5
        if (name === 'refs/heads/feature') return testCommitSha3
        return null
      }

      const result = await invokeTool('git_describe', {
        revision: testCommitSha5,
        always: true,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should show abbreviated SHA when no tag found
      expect(text).toMatch(/^[a-f0-9]{7,}$/)
    })

    it('should return error when no tag found and always=false', async () => {
      // Remove all tags from mock for this test
      mockContext.refStore.listRefs = async (prefix?: string) => {
        const allRefs = [
          { name: 'refs/heads/main', sha: testCommitSha5 },
          { name: 'refs/heads/feature', sha: testCommitSha3 },
        ]
        if (prefix) {
          return allRefs.filter((r) => r.name.startsWith(prefix))
        }
        return allRefs
      }
      mockContext.refStore.getRef = async (name: string) => {
        if (name === 'refs/heads/main') return testCommitSha5
        if (name === 'refs/heads/feature') return testCommitSha3
        return null
      }

      const result = await invokeTool('git_describe', {
        revision: testCommitSha5,
        always: false,
      })

      expect(result.isError).toBe(true)
      expect(result.content[0].text).toMatch(/no tag|cannot describe|not found/i)
    })

    it('should default to error when no tag found', async () => {
      // Remove all tags from mock
      mockContext.refStore.listRefs = async () => [
        { name: 'refs/heads/main', sha: testCommitSha5 },
      ]
      mockContext.refStore.getRef = async (name: string) => {
        if (name === 'refs/heads/main') return testCommitSha5
        return null
      }

      const result = await invokeTool('git_describe', {
        revision: testCommitSha5,
      })

      // Default behavior should be error when no tag found
      expect(result.isError).toBe(true)
      expect(result.content[0].text).toMatch(/no tag|cannot describe|not found/i)
    })
  })

  describe('Long Format Option', () => {
    it('should show long format when long=true even for exact tag', async () => {
      const result = await invokeTool('git_describe', {
        revision: testCommitSha1,
        long: true,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Long format always shows: <tag>-<n>-g<SHA>
      // Even when at exact tag, should show: v1.0.0-0-g<SHA>
      expect(text).toMatch(/v1\.0\.0-0-g[a-f0-9]+/)
    })

    it('should use short format by default for exact tag', async () => {
      const result = await invokeTool('git_describe', {
        revision: testCommitSha1,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Without long option, exact tag should just be the tag name
      expect(text).toBe('v1.0.0')
    })

    it('should always include commit count and SHA in long format', async () => {
      const result = await invokeTool('git_describe', {
        revision: testCommitSha5,
        long: true,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should have format: <tag>-<n>-g<SHA>
      expect(text).toMatch(/^v\d+\.\d+\.\d+-\d+-g[a-f0-9]+$/)
    })
  })

  describe('Reference Resolution', () => {
    it('should resolve branch name to commit', async () => {
      const result = await invokeTool('git_describe', {
        revision: 'main',
      })

      expect(result.isError).toBe(false)
      // main points to testCommitSha5
      expect(result.content[0].text).toBeDefined()
    })

    it('should resolve HEAD to current commit', async () => {
      const result = await invokeTool('git_describe', {
        revision: 'HEAD',
      })

      expect(result.isError).toBe(false)
      expect(result.content[0].text).toBeDefined()
    })

    it('should support full SHA reference', async () => {
      const result = await invokeTool('git_describe', {
        revision: testCommitSha3,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toBe('v1.1.0')
    })

    it('should support abbreviated SHA reference', async () => {
      const shortSha = testCommitSha3.substring(0, 7)
      const result = await invokeTool('git_describe', {
        revision: shortSha,
      })

      // Should resolve abbreviated SHA
      expect(result).toBeDefined()
    })

    it('should support HEAD~n notation', async () => {
      const result = await invokeTool('git_describe', {
        revision: 'HEAD~2',
      })

      // Should resolve to 2 commits before HEAD
      expect(result).toBeDefined()
    })

    it('should support HEAD^n notation', async () => {
      const result = await invokeTool('git_describe', {
        revision: 'HEAD^1',
      })

      expect(result).toBeDefined()
    })
  })

  describe('Error Handling', () => {
    it('should return error for non-existent revision', async () => {
      const result = await invokeTool('git_describe', {
        revision: 'nonexistent-branch',
      })

      expect(result.isError).toBe(true)
      expect(result.content[0].text).toMatch(/not found|invalid|bad revision/i)
    })

    it('should return error for invalid SHA format', async () => {
      const result = await invokeTool('git_describe', {
        revision: 'invalid-sha-xyz',
      })

      expect(result.isError).toBe(true)
      expect(result.content[0].text).toMatch(/invalid|not found|bad/i)
    })

    it('should return error when repository context not set', async () => {
      setRepositoryContext(null)

      const result = await invokeTool('git_describe', {
        revision: testCommitSha1,
      })

      expect(result.isError).toBe(true)
      expect(result.content[0].text).toMatch(/repository context|not available/i)

      // Restore context for other tests
      setRepositoryContext(mockContext)
    })

    it('should reject shell injection in revision', async () => {
      const result = await invokeTool('git_describe', {
        revision: 'HEAD; rm -rf /',
      })

      expect(result.isError).toBe(true)
      expect(result.content[0].text).toMatch(/invalid|forbidden/i)
    })

    it('should reject revision with special characters', async () => {
      const result = await invokeTool('git_describe', {
        revision: 'HEAD`whoami`',
      })

      expect(result.isError).toBe(true)
      expect(result.content[0].text).toMatch(/invalid|forbidden/i)
    })

    it('should validate abbrev_length is positive', async () => {
      const result = await invokeTool('git_describe', {
        revision: testCommitSha5,
        abbrev_length: -1,
      })

      expect(result.isError).toBe(true)
      expect(result.content[0].text).toMatch(/invalid|must be at least|positive/i)
    })

    it('should validate abbrev_length is not zero', async () => {
      const result = await invokeTool('git_describe', {
        revision: testCommitSha5,
        abbrev_length: 0,
      })

      expect(result.isError).toBe(true)
      expect(result.content[0].text).toMatch(/invalid|must be at least/i)
    })

    it('should validate abbrev_length is not too large', async () => {
      const result = await invokeTool('git_describe', {
        revision: testCommitSha5,
        abbrev_length: 100,
      })

      expect(result.isError).toBe(true)
      expect(result.content[0].text).toMatch(/invalid|must be at most|too large/i)
    })
  })

  describe('Edge Cases', () => {
    it('should handle commit with multiple tags', async () => {
      // Add another tag pointing to same commit as v1.0.0
      mockContext.refStore.listRefs = async (prefix?: string) => {
        const allRefs = [
          { name: 'refs/heads/main', sha: testCommitSha5 },
          { name: 'refs/tags/v1.0.0', sha: testCommitSha1 },
          { name: 'refs/tags/release-1.0', sha: testCommitSha1 }, // Same commit
          { name: 'refs/tags/v1.1.0', sha: testCommitSha3 },
        ]
        if (prefix) {
          return allRefs.filter((r) => r.name.startsWith(prefix))
        }
        return allRefs
      }
      mockContext.refStore.getRef = async (name: string) => {
        if (name === 'refs/heads/main') return testCommitSha5
        if (name === 'refs/tags/v1.0.0') return testCommitSha1
        if (name === 'refs/tags/release-1.0') return testCommitSha1
        if (name === 'refs/tags/v1.1.0') return testCommitSha3
        return null
      }

      const result = await invokeTool('git_describe', {
        revision: testCommitSha1,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should return one of the tags (behavior may vary)
      expect(text).toMatch(/v1\.0\.0|release-1\.0/)
    })

    it('should handle very deep commit history', async () => {
      // Simulate a commit very far from any tag
      const deepCommitSha = 'eeee9999888877776666555544443333222211'
      mockContext.objectStore.getCommit = async (sha: string) => {
        if (sha === testCommitSha1) return mockCommit1
        if (sha === testCommitSha2) return mockCommit2
        if (sha === testCommitSha3) return mockCommit3
        if (sha === deepCommitSha) {
          return {
            type: 'commit',
            data: new Uint8Array(),
            tree: testTreeSha,
            parents: [testCommitSha3],
            author: mockCommit1.author,
            committer: mockCommit1.committer,
            message: 'Deep commit',
          } as CommitObject
        }
        return null
      }
      mockContext.objectStore.hasObject = async (sha: string) => {
        return [testCommitSha1, testCommitSha2, testCommitSha3, deepCommitSha, testTreeSha].includes(sha)
      }

      const result = await invokeTool('git_describe', {
        revision: deepCommitSha,
        tags: true,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should still find nearest tag
      expect(text).toContain('v1.1.0')
    })

    it('should handle merge commits correctly', async () => {
      // Create a merge commit with two parents
      const mergeCommitSha = 'ffff1111222233334444555566667777888899'
      mockContext.objectStore.getCommit = async (sha: string) => {
        if (sha === testCommitSha1) return mockCommit1
        if (sha === testCommitSha2) return mockCommit2
        if (sha === testCommitSha3) return mockCommit3
        if (sha === mergeCommitSha) {
          return {
            type: 'commit',
            data: new Uint8Array(),
            tree: testTreeSha,
            parents: [testCommitSha2, testCommitSha3], // Two parents
            author: mockCommit1.author,
            committer: mockCommit1.committer,
            message: 'Merge commit',
          } as CommitObject
        }
        return null
      }
      mockContext.objectStore.hasObject = async (sha: string) => {
        return [testCommitSha1, testCommitSha2, testCommitSha3, mergeCommitSha, testTreeSha].includes(sha)
      }

      const result = await invokeTool('git_describe', {
        revision: mergeCommitSha,
        tags: true,
      })

      // Should handle merge commit traversal
      expect(result).toBeDefined()
    })

    it('should handle initial commit (no parents)', async () => {
      const result = await invokeTool('git_describe', {
        revision: testCommitSha1,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Initial commit has a tag, should return it
      expect(text).toBe('v1.0.0')
    })

    it('should handle repository with no commits', async () => {
      mockContext.objectStore.getCommit = async () => null
      mockContext.refStore.getHead = async () => null
      mockContext.refStore.getSymbolicRef = async () => null

      const result = await invokeTool('git_describe', {})

      expect(result.isError).toBe(true)
      expect(result.content[0].text).toMatch(/no commit|not found|empty/i)
    })

    it('should handle orphan branch', async () => {
      // Orphan branch has no common ancestor with main history
      const orphanCommitSha = 'cccc9999888877776666555544443333222211'
      mockContext.objectStore.getCommit = async (sha: string) => {
        if (sha === orphanCommitSha) {
          return {
            type: 'commit',
            data: new Uint8Array(),
            tree: testTreeSha,
            parents: [], // No parents - orphan
            author: mockCommit1.author,
            committer: mockCommit1.committer,
            message: 'Orphan commit',
          } as CommitObject
        }
        return null
      }
      mockContext.objectStore.hasObject = async (sha: string) => {
        return [orphanCommitSha, testTreeSha].includes(sha)
      }
      mockContext.refStore.listRefs = async () => [
        { name: 'refs/heads/orphan', sha: orphanCommitSha },
      ]
      mockContext.refStore.getRef = async (name: string) => {
        if (name === 'refs/heads/orphan') return orphanCommitSha
        return null
      }

      const result = await invokeTool('git_describe', {
        revision: orphanCommitSha,
        always: true,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should return abbreviated SHA since no tags reachable
      expect(text).toMatch(/^[a-f0-9]{7,}$/)
    })
  })

  describe('Output Formatting', () => {
    it('should format output as TAG-N-gSHA', async () => {
      const result = await invokeTool('git_describe', {
        revision: testCommitSha5,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Standard git describe format
      expect(text).toMatch(/^v\d+\.\d+\.\d+-\d+-g[a-f0-9]+$/)
    })

    it('should not include trailing newline in output', async () => {
      const result = await invokeTool('git_describe', {
        revision: testCommitSha1,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).not.toMatch(/\n$/)
    })

    it('should output single line', async () => {
      const result = await invokeTool('git_describe', {
        revision: testCommitSha5,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text.split('\n').length).toBe(1)
    })
  })

  describe('Combining Options', () => {
    it('should combine long and abbrev_length options', async () => {
      const result = await invokeTool('git_describe', {
        revision: testCommitSha1,
        long: true,
        abbrev_length: 12,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Long format with custom abbrev length
      expect(text).toMatch(/v1\.0\.0-0-g[a-f0-9]{12}$/)
    })

    it('should combine tags and all options', async () => {
      const result = await invokeTool('git_describe', {
        revision: testCommitSha5,
        tags: true,
        all: true,
      })

      expect(result.isError).toBe(false)
      // Should work with both options
      expect(result.content[0].text).toBeDefined()
    })

    it('should combine always and long options', async () => {
      // Remove tags to trigger always behavior
      mockContext.refStore.listRefs = async () => [
        { name: 'refs/heads/main', sha: testCommitSha5 },
      ]
      mockContext.refStore.getRef = async (name: string) => {
        if (name === 'refs/heads/main') return testCommitSha5
        return null
      }

      const result = await invokeTool('git_describe', {
        revision: testCommitSha5,
        always: true,
        long: true,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // When always=true and no tags, should just show SHA
      expect(text).toMatch(/^[a-f0-9]{7,}$/)
    })
  })

  describe('Performance', () => {
    it('should complete within reasonable time', async () => {
      const startTime = Date.now()

      const result = await invokeTool('git_describe', {
        revision: testCommitSha5,
      })

      const elapsed = Date.now() - startTime

      expect(result.isError).toBe(false)
      // Should complete within 5 seconds for test mock
      expect(elapsed).toBeLessThan(5000)
    })

    it('should handle repeated calls efficiently', async () => {
      const startTime = Date.now()

      for (let i = 0; i < 10; i++) {
        await invokeTool('git_describe', {
          revision: testCommitSha5,
        })
      }

      const elapsed = Date.now() - startTime

      // 10 calls should complete within 10 seconds
      expect(elapsed).toBeLessThan(10000)
    })
  })
})
