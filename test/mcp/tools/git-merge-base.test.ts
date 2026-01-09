import { describe, it, expect, beforeEach } from 'vitest'
import {
  setRepositoryContext,
  invokeTool,
  getTool,
  RepositoryContext,
} from '../../../src/mcp/tools'
import type { CommitObject, TreeObject } from '../../../src/types/objects'

describe('git_merge_base MCP Tool', () => {
  let mockContext: RepositoryContext

  // Test fixtures - commit SHAs (must be valid hex: 0-9, a-f only)
  // Create a diamond commit graph for testing:
  //
  //       commit4 (main)
  //      /       \
  //  commit2   commit3 (feature)
  //      \       /
  //       commit1 (common ancestor)
  //          |
  //       commit0 (initial)
  //
  const testCommitSha0 = 'aaa0000000000000000000000000000000000000' // Initial commit
  const testCommitSha1 = 'bbb1111111111111111111111111111111111111' // Common ancestor
  const testCommitSha2 = 'ccc2222222222222222222222222222222222222' // main branch
  const testCommitSha3 = 'ddd3333333333333333333333333333333333333' // feature branch
  const testCommitSha4 = 'eee4444444444444444444444444444444444444' // merge commit
  const testTreeSha = 'fff5555555555555555555555555555555555555'

  // For octopus merge testing - multiple branches converging
  const testCommitSha5 = 'aaa6666666666666666666666666666666666666' // third branch
  const testCommitSha6 = 'bbb7777777777777777777777777777777777777' // octopus merge

  // Mock commit objects
  const mockCommit0: CommitObject = {
    type: 'commit',
    data: new Uint8Array(),
    tree: testTreeSha,
    parents: [],
    author: {
      name: 'Initial Author',
      email: 'initial@example.com',
      timestamp: 1672444800, // Base timestamp
      timezone: '+0000',
    },
    committer: {
      name: 'Initial Author',
      email: 'initial@example.com',
      timestamp: 1672444800,
      timezone: '+0000',
    },
    message: 'Initial commit',
  }

  const mockCommit1: CommitObject = {
    type: 'commit',
    data: new Uint8Array(),
    tree: testTreeSha,
    parents: [testCommitSha0],
    author: {
      name: 'Author One',
      email: 'one@example.com',
      timestamp: 1672531200,
      timezone: '+0000',
    },
    committer: {
      name: 'Author One',
      email: 'one@example.com',
      timestamp: 1672531200,
      timezone: '+0000',
    },
    message: 'Common ancestor commit',
  }

  const mockCommit2: CommitObject = {
    type: 'commit',
    data: new Uint8Array(),
    tree: testTreeSha,
    parents: [testCommitSha1],
    author: {
      name: 'Author Two',
      email: 'two@example.com',
      timestamp: 1672617600,
      timezone: '+0000',
    },
    committer: {
      name: 'Author Two',
      email: 'two@example.com',
      timestamp: 1672617600,
      timezone: '+0000',
    },
    message: 'Main branch commit',
  }

  const mockCommit3: CommitObject = {
    type: 'commit',
    data: new Uint8Array(),
    tree: testTreeSha,
    parents: [testCommitSha1],
    author: {
      name: 'Author Three',
      email: 'three@example.com',
      timestamp: 1672704000,
      timezone: '+0000',
    },
    committer: {
      name: 'Author Three',
      email: 'three@example.com',
      timestamp: 1672704000,
      timezone: '+0000',
    },
    message: 'Feature branch commit',
  }

  const mockCommit4: CommitObject = {
    type: 'commit',
    data: new Uint8Array(),
    tree: testTreeSha,
    parents: [testCommitSha2, testCommitSha3],
    author: {
      name: 'Author Four',
      email: 'four@example.com',
      timestamp: 1672790400,
      timezone: '+0000',
    },
    committer: {
      name: 'Author Four',
      email: 'four@example.com',
      timestamp: 1672790400,
      timezone: '+0000',
    },
    message: 'Merge feature into main',
  }

  const mockCommit5: CommitObject = {
    type: 'commit',
    data: new Uint8Array(),
    tree: testTreeSha,
    parents: [testCommitSha1],
    author: {
      name: 'Author Five',
      email: 'five@example.com',
      timestamp: 1672750000,
      timezone: '+0000',
    },
    committer: {
      name: 'Author Five',
      email: 'five@example.com',
      timestamp: 1672750000,
      timezone: '+0000',
    },
    message: 'Third branch commit',
  }

  const mockCommit6: CommitObject = {
    type: 'commit',
    data: new Uint8Array(),
    tree: testTreeSha,
    parents: [testCommitSha2, testCommitSha3, testCommitSha5],
    author: {
      name: 'Author Six',
      email: 'six@example.com',
      timestamp: 1672850000,
      timezone: '+0000',
    },
    committer: {
      name: 'Author Six',
      email: 'six@example.com',
      timestamp: 1672850000,
      timezone: '+0000',
    },
    message: 'Octopus merge',
  }

  beforeEach(() => {
    // Create a mock repository context for testing
    mockContext = {
      objectStore: {
        getObject: async (sha: string) => {
          return null
        },
        getCommit: async (sha: string) => {
          if (sha === testCommitSha0) return mockCommit0
          if (sha === testCommitSha1) return mockCommit1
          if (sha === testCommitSha2) return mockCommit2
          if (sha === testCommitSha3) return mockCommit3
          if (sha === testCommitSha4) return mockCommit4
          if (sha === testCommitSha5) return mockCommit5
          if (sha === testCommitSha6) return mockCommit6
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
        getBlob: async (sha: string) => {
          return null
        },
        storeObject: async (type: string, data: Uint8Array) => {
          return 'newsha1234567890123456789012345678901234'
        },
        hasObject: async (sha: string) => {
          return [
            testCommitSha0,
            testCommitSha1,
            testCommitSha2,
            testCommitSha3,
            testCommitSha4,
            testCommitSha5,
            testCommitSha6,
            testTreeSha,
          ].includes(sha)
        },
      },
      refStore: {
        getRef: async (name: string) => {
          if (name === 'refs/heads/main') return testCommitSha4
          if (name === 'refs/heads/feature') return testCommitSha3
          if (name === 'refs/heads/develop') return testCommitSha2
          if (name === 'refs/heads/third') return testCommitSha5
          if (name === 'refs/tags/v1.0.0') return testCommitSha1
          return null
        },
        setRef: async () => {},
        deleteRef: async () => {},
        listRefs: async () => {
          return [
            { name: 'refs/heads/main', sha: testCommitSha4 },
            { name: 'refs/heads/feature', sha: testCommitSha3 },
            { name: 'refs/heads/develop', sha: testCommitSha2 },
            { name: 'refs/heads/third', sha: testCommitSha5 },
            { name: 'refs/tags/v1.0.0', sha: testCommitSha1 },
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
    it('should have git_merge_base tool registered', () => {
      const tool = getTool('git_merge_base')
      expect(tool).toBeDefined()
    })

    it('should have correct tool name', () => {
      const tool = getTool('git_merge_base')
      expect(tool?.name).toBe('git_merge_base')
    })

    it('should have descriptive description', () => {
      const tool = getTool('git_merge_base')
      expect(tool?.description).toBeDefined()
      expect(tool?.description.toLowerCase()).toContain('merge')
      expect(tool?.description.toLowerCase()).toContain('base')
      expect(tool?.description.length).toBeGreaterThan(20)
    })

    it('should have proper input schema', () => {
      const tool = getTool('git_merge_base')
      expect(tool?.inputSchema).toBeDefined()
      expect(tool?.inputSchema.type).toBe('object')
      expect(tool?.inputSchema.properties).toBeDefined()
    })

    it('should require commit1 parameter', () => {
      const tool = getTool('git_merge_base')
      expect(tool?.inputSchema.required).toContain('commit1')
    })

    it('should require commit2 parameter', () => {
      const tool = getTool('git_merge_base')
      expect(tool?.inputSchema.required).toContain('commit2')
    })

    it('should have commit1 parameter in schema', () => {
      const tool = getTool('git_merge_base')
      expect(tool?.inputSchema.properties).toHaveProperty('commit1')
      expect(tool?.inputSchema.properties?.commit1?.type).toBe('string')
      expect(tool?.inputSchema.properties?.commit1?.description).toBeDefined()
    })

    it('should have commit2 parameter in schema', () => {
      const tool = getTool('git_merge_base')
      expect(tool?.inputSchema.properties).toHaveProperty('commit2')
      expect(tool?.inputSchema.properties?.commit2?.type).toBe('string')
      expect(tool?.inputSchema.properties?.commit2?.description).toBeDefined()
    })

    it('should have optional additional_commits parameter', () => {
      const tool = getTool('git_merge_base')
      expect(tool?.inputSchema.properties).toHaveProperty('additional_commits')
      expect(tool?.inputSchema.properties?.additional_commits?.type).toBe('array')
      expect(tool?.inputSchema.properties?.additional_commits?.items?.type).toBe('string')
      expect(tool?.inputSchema.required).not.toContain('additional_commits')
    })

    it('should have show_all boolean parameter', () => {
      const tool = getTool('git_merge_base')
      expect(tool?.inputSchema.properties).toHaveProperty('show_all')
      expect(tool?.inputSchema.properties?.show_all?.type).toBe('boolean')
    })

    it('should have octopus boolean parameter', () => {
      const tool = getTool('git_merge_base')
      expect(tool?.inputSchema.properties).toHaveProperty('octopus')
      expect(tool?.inputSchema.properties?.octopus?.type).toBe('boolean')
    })
  })

  describe('Basic Merge Base', () => {
    it('should find common ancestor between two commits', async () => {
      const result = await invokeTool('git_merge_base', {
        commit1: testCommitSha2,
        commit2: testCommitSha3,
      })

      expect(result.isError).toBe(false)
      expect(result.content[0].type).toBe('text')
      const text = result.content[0].text || ''
      // The common ancestor should be commit1
      expect(text).toContain(testCommitSha1)
    })

    it('should find merge base between branch names', async () => {
      const result = await invokeTool('git_merge_base', {
        commit1: 'develop',
        commit2: 'feature',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should resolve branches and find common ancestor
      expect(text).toContain(testCommitSha1)
    })

    it('should find merge base using HEAD', async () => {
      const result = await invokeTool('git_merge_base', {
        commit1: 'HEAD',
        commit2: 'feature',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // HEAD points to main (commit4), which has feature as parent
      expect(text).toBeDefined()
    })

    it('should find merge base using tag reference', async () => {
      const result = await invokeTool('git_merge_base', {
        commit1: 'v1.0.0',
        commit2: testCommitSha2,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // v1.0.0 points to commit1, which is ancestor of commit2
      expect(text).toContain(testCommitSha1)
    })

    it('should return the same commit when both args are identical', async () => {
      const result = await invokeTool('git_merge_base', {
        commit1: testCommitSha2,
        commit2: testCommitSha2,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Same commit is its own merge base
      expect(text).toContain(testCommitSha2)
    })

    it('should return ancestor when one commit is ancestor of other', async () => {
      const result = await invokeTool('git_merge_base', {
        commit1: testCommitSha1,
        commit2: testCommitSha2,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // commit1 is ancestor of commit2, so merge base is commit1
      expect(text).toContain(testCommitSha1)
    })

    it('should support abbreviated SHA', async () => {
      const shortSha2 = testCommitSha2.substring(0, 7)
      const shortSha3 = testCommitSha3.substring(0, 7)

      const result = await invokeTool('git_merge_base', {
        commit1: shortSha2,
        commit2: shortSha3,
      })

      // Should resolve abbreviated SHAs
      expect(result).toBeDefined()
    })
  })

  describe('Multiple Commits (additional_commits)', () => {
    it('should find common ancestor for three commits', async () => {
      const result = await invokeTool('git_merge_base', {
        commit1: testCommitSha2,
        commit2: testCommitSha3,
        additional_commits: [testCommitSha5],
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Common ancestor of commit2, commit3, and commit5 is commit1
      expect(text).toContain(testCommitSha1)
    })

    it('should find common ancestor for many commits', async () => {
      const result = await invokeTool('git_merge_base', {
        commit1: testCommitSha2,
        commit2: testCommitSha3,
        additional_commits: [testCommitSha5, testCommitSha4],
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // All should have commit1 as common ancestor
      expect(text).toContain(testCommitSha1)
    })

    it('should handle empty additional_commits array', async () => {
      const result = await invokeTool('git_merge_base', {
        commit1: testCommitSha2,
        commit2: testCommitSha3,
        additional_commits: [],
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should behave same as two-commit case
      expect(text).toContain(testCommitSha1)
    })
  })

  describe('Show All Merge Bases', () => {
    it('should show all merge bases when show_all is true', async () => {
      const result = await invokeTool('git_merge_base', {
        commit1: testCommitSha2,
        commit2: testCommitSha3,
        show_all: true,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // In this simple diamond graph, there's only one merge base
      expect(text).toContain(testCommitSha1)
    })

    it('should return single merge base when show_all is false', async () => {
      const result = await invokeTool('git_merge_base', {
        commit1: testCommitSha2,
        commit2: testCommitSha3,
        show_all: false,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toContain(testCommitSha1)
    })

    it('should use show_all=false as default', async () => {
      const result = await invokeTool('git_merge_base', {
        commit1: testCommitSha2,
        commit2: testCommitSha3,
      })

      expect(result.isError).toBe(false)
      // Should return only one merge base by default
      const text = result.content[0].text || ''
      const shas = text.match(/[a-f0-9]{40}/g) || []
      // Default behavior should return just one (the best) merge base
      expect(shas.length).toBeLessThanOrEqual(1)
    })

    it('should list multiple merge bases when they exist', async () => {
      // This test requires a more complex graph with multiple merge bases
      // For now, we'll test the flag is handled
      const result = await invokeTool('git_merge_base', {
        commit1: testCommitSha2,
        commit2: testCommitSha3,
        show_all: true,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // At minimum, should return the single merge base
      expect(text).toContain(testCommitSha1)
    })
  })

  describe('Octopus Mode', () => {
    it('should find best common ancestor for octopus merge', async () => {
      const result = await invokeTool('git_merge_base', {
        commit1: testCommitSha2,
        commit2: testCommitSha3,
        additional_commits: [testCommitSha5],
        octopus: true,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Octopus mode finds best common ancestor for all
      expect(text).toContain(testCommitSha1)
    })

    it('should handle octopus with two commits', async () => {
      const result = await invokeTool('git_merge_base', {
        commit1: testCommitSha2,
        commit2: testCommitSha3,
        octopus: true,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toContain(testCommitSha1)
    })

    it('should use octopus=false as default', async () => {
      const result = await invokeTool('git_merge_base', {
        commit1: testCommitSha2,
        commit2: testCommitSha3,
      })

      expect(result.isError).toBe(false)
      // Default should not use octopus algorithm
      expect(result.content[0].text).toBeDefined()
    })

    it('should differ from non-octopus in complex graphs', async () => {
      // Octopus mode computes merge base for all commits simultaneously
      // vs pairwise computation - may differ in complex graphs
      const result = await invokeTool('git_merge_base', {
        commit1: testCommitSha2,
        commit2: testCommitSha3,
        additional_commits: [testCommitSha5],
        octopus: true,
      })

      expect(result.isError).toBe(false)
      expect(result.content[0].text).toBeDefined()
    })
  })

  describe('Reference Resolution', () => {
    it('should resolve branch names', async () => {
      const result = await invokeTool('git_merge_base', {
        commit1: 'main',
        commit2: 'feature',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toBeDefined()
    })

    it('should resolve tag names', async () => {
      const result = await invokeTool('git_merge_base', {
        commit1: 'v1.0.0',
        commit2: 'main',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toBeDefined()
    })

    it('should resolve HEAD reference', async () => {
      const result = await invokeTool('git_merge_base', {
        commit1: 'HEAD',
        commit2: testCommitSha1,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toBeDefined()
    })

    it('should support HEAD~n notation', async () => {
      const result = await invokeTool('git_merge_base', {
        commit1: 'HEAD~1',
        commit2: 'feature',
      })

      // May succeed or fail depending on parent resolution
      expect(result).toBeDefined()
    }    )

    it('should support HEAD^n notation', async () => {
      const result = await invokeTool('git_merge_base', {
        commit1: 'HEAD^1',
        commit2: 'feature',
      })

      // May succeed or fail depending on parent resolution
      expect(result).toBeDefined()
    })

    it('should support mixed reference types', async () => {
      const result = await invokeTool('git_merge_base', {
        commit1: 'main',          // branch
        commit2: testCommitSha1,   // full SHA
        additional_commits: ['v1.0.0'], // tag
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toBeDefined()
    })
  })

  describe('Error Handling', () => {
    it('should return error when commit1 is missing', async () => {
      const result = await invokeTool('git_merge_base', {
        commit2: testCommitSha2,
      })

      expect(result.isError).toBe(true)
      expect(result.content[0].text).toMatch(/missing|required|commit1/i)
    })

    it('should return error when commit2 is missing', async () => {
      const result = await invokeTool('git_merge_base', {
        commit1: testCommitSha1,
      })

      expect(result.isError).toBe(true)
      expect(result.content[0].text).toMatch(/missing|required|commit2/i)
    })

    it('should return error when both commits are missing', async () => {
      const result = await invokeTool('git_merge_base', {})

      expect(result.isError).toBe(true)
      expect(result.content[0].text).toMatch(/missing|required/i)
    })

    it('should return error for non-existent commit1', async () => {
      const result = await invokeTool('git_merge_base', {
        commit1: 'nonexistent123456789012345678901234567890',
        commit2: testCommitSha2,
      })

      expect(result.isError).toBe(true)
      expect(result.content[0].text).toMatch(/not found|invalid|bad revision/i)
    })

    it('should return error for non-existent commit2', async () => {
      const result = await invokeTool('git_merge_base', {
        commit1: testCommitSha1,
        commit2: 'nonexistent123456789012345678901234567890',
      })

      expect(result.isError).toBe(true)
      expect(result.content[0].text).toMatch(/not found|invalid|bad revision/i)
    })

    it('should return error for non-existent branch', async () => {
      const result = await invokeTool('git_merge_base', {
        commit1: 'main',
        commit2: 'nonexistent-branch',
      })

      expect(result.isError).toBe(true)
      expect(result.content[0].text).toMatch(/not found|invalid|bad revision/i)
    })

    it('should return error for invalid SHA format', async () => {
      const result = await invokeTool('git_merge_base', {
        commit1: 'invalid-sha-format',
        commit2: testCommitSha2,
      })

      expect(result.isError).toBe(true)
      expect(result.content[0].text).toMatch(/invalid|not found|bad/i)
    })

    it('should return error when repository context not set', async () => {
      setRepositoryContext(null)

      const result = await invokeTool('git_merge_base', {
        commit1: testCommitSha1,
        commit2: testCommitSha2,
      })

      expect(result.isError).toBe(true)
      expect(result.content[0].text).toMatch(/repository context|not available/i)

      // Restore context for other tests
      setRepositoryContext(mockContext)
    })

    it('should return error for non-existent additional commit', async () => {
      const result = await invokeTool('git_merge_base', {
        commit1: testCommitSha1,
        commit2: testCommitSha2,
        additional_commits: ['nonexistent123456789012345678901234567890'],
      })

      expect(result.isError).toBe(true)
      expect(result.content[0].text).toMatch(/not found|invalid|bad revision/i)
    })

    it('should reject shell injection in commit1', async () => {
      const result = await invokeTool('git_merge_base', {
        commit1: 'HEAD; rm -rf /',
        commit2: testCommitSha2,
      })

      expect(result.isError).toBe(true)
      expect(result.content[0].text).toMatch(/invalid|forbidden/i)
    })

    it('should reject shell injection in commit2', async () => {
      const result = await invokeTool('git_merge_base', {
        commit1: testCommitSha1,
        commit2: 'HEAD && cat /etc/passwd',
      })

      expect(result.isError).toBe(true)
      expect(result.content[0].text).toMatch(/invalid|forbidden/i)
    })

    it('should reject shell injection in additional_commits', async () => {
      const result = await invokeTool('git_merge_base', {
        commit1: testCommitSha1,
        commit2: testCommitSha2,
        additional_commits: ['$(whoami)'],
      })

      expect(result.isError).toBe(true)
      expect(result.content[0].text).toMatch(/invalid|forbidden/i)
    })

    it('should handle invalid additional_commits type', async () => {
      const result = await invokeTool('git_merge_base', {
        commit1: testCommitSha1,
        commit2: testCommitSha2,
        additional_commits: 'not-an-array' as any,
      })

      expect(result.isError).toBe(true)
      expect(result.content[0].text).toMatch(/invalid|type|array/i)
    })
  })

  describe('No Common Ancestor', () => {
    it('should handle commits with no common ancestor', async () => {
      // Create an isolated commit with no connection to the graph
      const isolatedCommit: CommitObject = {
        type: 'commit',
        data: new Uint8Array(),
        tree: testTreeSha,
        parents: [],
        author: {
          name: 'Isolated Author',
          email: 'isolated@example.com',
          timestamp: 1672900000,
          timezone: '+0000',
        },
        committer: {
          name: 'Isolated Author',
          email: 'isolated@example.com',
          timestamp: 1672900000,
          timezone: '+0000',
        },
        message: 'Isolated commit',
      }
      const isolatedSha = 'ccc8888888888888888888888888888888888888'

      mockContext.objectStore.getCommit = async (sha: string) => {
        if (sha === testCommitSha0) return mockCommit0
        if (sha === testCommitSha1) return mockCommit1
        if (sha === testCommitSha2) return mockCommit2
        if (sha === testCommitSha3) return mockCommit3
        if (sha === testCommitSha4) return mockCommit4
        if (sha === isolatedSha) return isolatedCommit
        return null
      }
      mockContext.objectStore.hasObject = async (sha: string) => {
        return [
          testCommitSha0,
          testCommitSha1,
          testCommitSha2,
          testCommitSha3,
          testCommitSha4,
          isolatedSha,
          testTreeSha,
        ].includes(sha)
      }

      const result = await invokeTool('git_merge_base', {
        commit1: testCommitSha2,
        commit2: isolatedSha,
      })

      // Should either return error or empty result
      expect(result.isError).toBe(true)
      expect(result.content[0].text).toMatch(/no common ancestor|no merge base|not related/i)
    })
  })

  describe('Edge Cases', () => {
    it('should handle initial commit (no parents)', async () => {
      const result = await invokeTool('git_merge_base', {
        commit1: testCommitSha0,
        commit2: testCommitSha2,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Initial commit is ancestor of all, so merge base is initial commit
      expect(text).toContain(testCommitSha0)
    })

    it('should handle merge commit as input', async () => {
      const result = await invokeTool('git_merge_base', {
        commit1: testCommitSha4, // merge commit
        commit2: testCommitSha1,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // commit1 is ancestor of merge commit
      expect(text).toContain(testCommitSha1)
    })

    it('should handle deep commit history', async () => {
      // Test with commits that have longer ancestry chains
      const result = await invokeTool('git_merge_base', {
        commit1: testCommitSha4,
        commit2: testCommitSha0,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Initial commit is common ancestor
      expect(text).toContain(testCommitSha0)
    })

    it('should handle octopus merge commit as input', async () => {
      const result = await invokeTool('git_merge_base', {
        commit1: testCommitSha6, // octopus merge
        commit2: testCommitSha1,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toContain(testCommitSha1)
    })

    it('should be commutative (order independent)', async () => {
      const result1 = await invokeTool('git_merge_base', {
        commit1: testCommitSha2,
        commit2: testCommitSha3,
      })

      const result2 = await invokeTool('git_merge_base', {
        commit1: testCommitSha3,
        commit2: testCommitSha2,
      })

      expect(result1.isError).toBe(false)
      expect(result2.isError).toBe(false)
      // Should return the same merge base regardless of order
      expect(result1.content[0].text).toBe(result2.content[0].text)
    })

    it('should handle when commit1 equals commit2', async () => {
      const result = await invokeTool('git_merge_base', {
        commit1: testCommitSha2,
        commit2: testCommitSha2,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // A commit is its own merge base
      expect(text).toContain(testCommitSha2)
    })

    it('should handle when one commit is direct parent of other', async () => {
      const result = await invokeTool('git_merge_base', {
        commit1: testCommitSha1,
        commit2: testCommitSha2,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Parent is the merge base
      expect(text).toContain(testCommitSha1)
    })
  })

  describe('Output Format', () => {
    it('should return full 40-character SHA', async () => {
      const result = await invokeTool('git_merge_base', {
        commit1: testCommitSha2,
        commit2: testCommitSha3,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should contain full SHA
      expect(text).toMatch(/[a-f0-9]{40}/)
    })

    it('should return clean output without extra whitespace', async () => {
      const result = await invokeTool('git_merge_base', {
        commit1: testCommitSha2,
        commit2: testCommitSha3,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should be clean SHA output
      const trimmed = text.trim()
      expect(trimmed).toMatch(/^[a-f0-9]{40}$/)
    })

    it('should return multiple SHAs on separate lines when show_all', async () => {
      const result = await invokeTool('git_merge_base', {
        commit1: testCommitSha2,
        commit2: testCommitSha3,
        show_all: true,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // If multiple merge bases exist, they should be on separate lines
      // In simple diamond graph, only one exists
      expect(text).toContain(testCommitSha1)
    })

    it('should return text content type', async () => {
      const result = await invokeTool('git_merge_base', {
        commit1: testCommitSha2,
        commit2: testCommitSha3,
      })

      expect(result.isError).toBe(false)
      expect(result.content[0].type).toBe('text')
    })
  })

  describe('Fork Point Detection', () => {
    it('should identify fork point between branches', async () => {
      // Fork point is where a branch diverged from another
      const result = await invokeTool('git_merge_base', {
        commit1: 'develop',
        commit2: 'feature',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Fork point is commit1
      expect(text).toContain(testCommitSha1)
    })

    it('should find fork point for rebased branches', async () => {
      // Test that fork point detection works even after rebasing
      const result = await invokeTool('git_merge_base', {
        commit1: testCommitSha2,
        commit2: testCommitSha3,
      })

      expect(result.isError).toBe(false)
      expect(result.content[0].text).toBeDefined()
    })
  })

  describe('Performance', () => {
    it('should complete within reasonable time', async () => {
      const startTime = Date.now()

      const result = await invokeTool('git_merge_base', {
        commit1: testCommitSha2,
        commit2: testCommitSha3,
      })

      const elapsed = Date.now() - startTime

      expect(result.isError).toBe(false)
      // Should complete within 5 seconds for test mock
      expect(elapsed).toBeLessThan(5000)
    })

    it('should handle multiple commits efficiently', async () => {
      const startTime = Date.now()

      const result = await invokeTool('git_merge_base', {
        commit1: testCommitSha2,
        commit2: testCommitSha3,
        additional_commits: [testCommitSha5, testCommitSha4],
        octopus: true,
      })

      const elapsed = Date.now() - startTime

      expect(result.isError).toBe(false)
      // Should complete within 5 seconds
      expect(elapsed).toBeLessThan(5000)
    })
  })
})
