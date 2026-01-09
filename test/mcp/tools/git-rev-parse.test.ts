import { describe, it, expect, beforeEach } from 'vitest'
import {
  invokeTool,
  getTool,
  setRepositoryContext,
  RepositoryContext,
} from '../../../src/mcp/tools'
import type { CommitObject, TreeObject } from '../../../src/types/objects'

describe('git_rev_parse MCP tool', () => {
  let mockContext: RepositoryContext

  // Test fixtures - commit SHAs (must be valid hex: 0-9, a-f only)
  const testCommitSha1 = 'abc123def456789012345678901234567890abcd'
  const testCommitSha2 = 'def456abc789012345678901234567890abcdef'
  const testCommitSha3 = 'cdf789def012345678901234567890abcdef012'
  const testTreeSha = 'aaee1234567890123456789012345678901234567'
  const testBlobSha = 'bbcc1234567890123456789012345678901234567'

  // Mock commits for rev-parse operations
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
          return [testCommitSha1, testCommitSha2, testCommitSha3, testTreeSha, testBlobSha].includes(sha)
        },
      },
      refStore: {
        getRef: async (name: string) => {
          if (name === 'refs/heads/main') return testCommitSha3
          if (name === 'refs/heads/feature') return testCommitSha2
          if (name === 'refs/heads/develop') return testCommitSha2
          if (name === 'refs/tags/v1.0.0') return testCommitSha1
          if (name === 'refs/tags/v2.0.0') return testCommitSha2
          if (name === 'refs/remotes/origin/main') return testCommitSha3
          return null
        },
        setRef: async () => {},
        deleteRef: async () => {},
        listRefs: async (prefix?: string) => {
          const allRefs = [
            { name: 'refs/heads/main', sha: testCommitSha3 },
            { name: 'refs/heads/feature', sha: testCommitSha2 },
            { name: 'refs/heads/develop', sha: testCommitSha2 },
            { name: 'refs/tags/v1.0.0', sha: testCommitSha1 },
            { name: 'refs/tags/v2.0.0', sha: testCommitSha2 },
            { name: 'refs/remotes/origin/main', sha: testCommitSha3 },
          ]
          if (prefix) {
            return allRefs.filter((ref) => ref.name.startsWith(prefix))
          }
          return allRefs
        },
        getSymbolicRef: async (name: string) => {
          if (name === 'HEAD') return 'refs/heads/main'
          return null
        },
        setSymbolicRef: async () => {},
        getHead: async () => testCommitSha3,
      },
    }

    setRepositoryContext(mockContext)
  })

  describe('Tool Definition', () => {
    it('should have git_rev_parse tool registered', () => {
      const tool = getTool('git_rev_parse')
      expect(tool).toBeDefined()
    })

    it('should have correct tool name', () => {
      const tool = getTool('git_rev_parse')
      expect(tool?.name).toBe('git_rev_parse')
    })

    it('should have descriptive description', () => {
      const tool = getTool('git_rev_parse')
      expect(tool?.description).toBeDefined()
      expect(tool?.description.toLowerCase()).toMatch(/parse|rev|revision|ref/)
      expect(tool?.description.length).toBeGreaterThan(20)
    })

    it('should have proper input schema', () => {
      const tool = getTool('git_rev_parse')
      expect(tool?.inputSchema).toBeDefined()
      expect(tool?.inputSchema.type).toBe('object')
      expect(tool?.inputSchema.properties).toBeDefined()
    })

    it('should require revision parameter', () => {
      const tool = getTool('git_rev_parse')
      expect(tool?.inputSchema.required).toContain('revision')
    })

    it('should have revision parameter in schema', () => {
      const tool = getTool('git_rev_parse')
      expect(tool?.inputSchema.properties).toHaveProperty('revision')
      expect(tool?.inputSchema.properties?.revision?.type).toBe('string')
      expect(tool?.inputSchema.properties?.revision?.description).toBeDefined()
    })

    it('should have optional verify boolean parameter', () => {
      const tool = getTool('git_rev_parse')
      expect(tool?.inputSchema.properties).toHaveProperty('verify')
      expect(tool?.inputSchema.properties?.verify?.type).toBe('boolean')
      expect(tool?.inputSchema.required).not.toContain('verify')
    })

    it('should have optional symbolic boolean parameter', () => {
      const tool = getTool('git_rev_parse')
      expect(tool?.inputSchema.properties).toHaveProperty('symbolic')
      expect(tool?.inputSchema.properties?.symbolic?.type).toBe('boolean')
      expect(tool?.inputSchema.required).not.toContain('symbolic')
    })

    it('should have optional short boolean parameter', () => {
      const tool = getTool('git_rev_parse')
      expect(tool?.inputSchema.properties).toHaveProperty('short')
      expect(tool?.inputSchema.properties?.short?.type).toBe('boolean')
      expect(tool?.inputSchema.required).not.toContain('short')
    })

    it('should have optional abbrev_length number parameter', () => {
      const tool = getTool('git_rev_parse')
      expect(tool?.inputSchema.properties).toHaveProperty('abbrev_length')
      expect(tool?.inputSchema.properties?.abbrev_length?.type).toBe('number')
      expect(tool?.inputSchema.required).not.toContain('abbrev_length')
    })
  })

  describe('Resolve Refs to Full SHA', () => {
    it('should resolve HEAD to full SHA', async () => {
      const result = await invokeTool('git_rev_parse', {
        revision: 'HEAD',
      })

      expect(result.isError).toBe(false)
      expect(result.content[0].type).toBe('text')
      const text = result.content[0].text || ''
      expect(text).toBe(testCommitSha3)
    })

    it('should resolve branch name to full SHA', async () => {
      const result = await invokeTool('git_rev_parse', {
        revision: 'main',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toBe(testCommitSha3)
    })

    it('should resolve feature branch to full SHA', async () => {
      const result = await invokeTool('git_rev_parse', {
        revision: 'feature',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toBe(testCommitSha2)
    })

    it('should resolve tag name to full SHA', async () => {
      const result = await invokeTool('git_rev_parse', {
        revision: 'v1.0.0',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toBe(testCommitSha1)
    })

    it('should resolve full ref path (refs/heads/main)', async () => {
      const result = await invokeTool('git_rev_parse', {
        revision: 'refs/heads/main',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toBe(testCommitSha3)
    })

    it('should resolve full tag ref path (refs/tags/v1.0.0)', async () => {
      const result = await invokeTool('git_rev_parse', {
        revision: 'refs/tags/v1.0.0',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toBe(testCommitSha1)
    })

    it('should resolve remote tracking branch', async () => {
      const result = await invokeTool('git_rev_parse', {
        revision: 'origin/main',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toBe(testCommitSha3)
    })

    it('should return full SHA when given full SHA', async () => {
      const result = await invokeTool('git_rev_parse', {
        revision: testCommitSha1,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toBe(testCommitSha1)
    })
  })

  describe('Parse Rev Specs', () => {
    it('should parse HEAD^ (parent notation)', async () => {
      const result = await invokeTool('git_rev_parse', {
        revision: 'HEAD^',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // HEAD is testCommitSha3, its parent is testCommitSha2
      expect(text).toBe(testCommitSha2)
    })

    it('should parse HEAD^1 (first parent)', async () => {
      const result = await invokeTool('git_rev_parse', {
        revision: 'HEAD^1',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toBe(testCommitSha2)
    })

    it('should parse HEAD~1 (tilde notation)', async () => {
      const result = await invokeTool('git_rev_parse', {
        revision: 'HEAD~1',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toBe(testCommitSha2)
    })

    it('should parse HEAD~2 (two commits back)', async () => {
      const result = await invokeTool('git_rev_parse', {
        revision: 'HEAD~2',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // HEAD -> testCommitSha3 -> testCommitSha2 -> testCommitSha1
      expect(text).toBe(testCommitSha1)
    })

    it('should parse main~1', async () => {
      const result = await invokeTool('git_rev_parse', {
        revision: 'main~1',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toBe(testCommitSha2)
    })

    it('should parse main^^ (two parents back)', async () => {
      const result = await invokeTool('git_rev_parse', {
        revision: 'main^^',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toBe(testCommitSha1)
    })

    it('should parse HEAD^^^ (three parents back - error for initial commit)', async () => {
      const result = await invokeTool('git_rev_parse', {
        revision: 'HEAD^^^',
      })

      // Should fail because testCommitSha1 has no parent
      expect(result.isError).toBe(true)
      expect(result.content[0].text).toMatch(/parent|not found|invalid/i)
    })

    it('should parse abbreviated SHA', async () => {
      const shortSha = testCommitSha1.substring(0, 7)
      const result = await invokeTool('git_rev_parse', {
        revision: shortSha,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toBe(testCommitSha1)
    })

    it('should parse abbreviated SHA with suffix (e.g., abc123^)', async () => {
      const shortSha = testCommitSha2.substring(0, 7)
      const result = await invokeTool('git_rev_parse', {
        revision: `${shortSha}^`,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toBe(testCommitSha1)
    })
  })

  describe('Validate and Normalize Refs (verify option)', () => {
    it('should verify and return SHA when ref exists', async () => {
      const result = await invokeTool('git_rev_parse', {
        revision: 'main',
        verify: true,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toBe(testCommitSha3)
    })

    it('should return error when verify is true and ref does not exist', async () => {
      const result = await invokeTool('git_rev_parse', {
        revision: 'nonexistent-branch',
        verify: true,
      })

      expect(result.isError).toBe(true)
      expect(result.content[0].text).toMatch(/not found|invalid|bad revision/i)
    })

    it('should verify full SHA exists', async () => {
      const result = await invokeTool('git_rev_parse', {
        revision: testCommitSha1,
        verify: true,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toBe(testCommitSha1)
    })

    it('should error when verify is true and SHA does not exist', async () => {
      const result = await invokeTool('git_rev_parse', {
        revision: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
        verify: true,
      })

      expect(result.isError).toBe(true)
      expect(result.content[0].text).toMatch(/not found|invalid|does not exist/i)
    })

    it('should verify tag exists', async () => {
      const result = await invokeTool('git_rev_parse', {
        revision: 'v1.0.0',
        verify: true,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toBe(testCommitSha1)
    })

    it('should error when verify is true and tag does not exist', async () => {
      const result = await invokeTool('git_rev_parse', {
        revision: 'v99.99.99',
        verify: true,
      })

      expect(result.isError).toBe(true)
      expect(result.content[0].text).toMatch(/not found|invalid/i)
    })
  })

  describe('Symbolic Refs (symbolic option)', () => {
    it('should show symbolic name for HEAD', async () => {
      const result = await invokeTool('git_rev_parse', {
        revision: 'HEAD',
        symbolic: true,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // HEAD points to refs/heads/main
      expect(text).toMatch(/refs\/heads\/main|main/)
    })

    it('should show symbolic name (--symbolic-full-name equivalent)', async () => {
      const result = await invokeTool('git_rev_parse', {
        revision: 'HEAD',
        symbolic: true,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toContain('refs/heads/main')
    })

    it('should return SHA when symbolic is false', async () => {
      const result = await invokeTool('git_rev_parse', {
        revision: 'HEAD',
        symbolic: false,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toBe(testCommitSha3)
    })

    it('should handle detached HEAD when symbolic is true', async () => {
      // Modify mock to simulate detached HEAD
      mockContext.refStore.getSymbolicRef = async (name: string) => {
        return null // Detached HEAD
      }

      const result = await invokeTool('git_rev_parse', {
        revision: 'HEAD',
        symbolic: true,
      })

      // Should return SHA or indicate detached HEAD
      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Either returns SHA or special indicator
      expect(text).toMatch(/HEAD|[a-f0-9]{40}/)
    })

    it('should return full ref path for branch with symbolic option', async () => {
      const result = await invokeTool('git_rev_parse', {
        revision: 'main',
        symbolic: true,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toBe('refs/heads/main')
    })

    it('should return full ref path for tag with symbolic option', async () => {
      const result = await invokeTool('git_rev_parse', {
        revision: 'v1.0.0',
        symbolic: true,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toBe('refs/tags/v1.0.0')
    })
  })

  describe('Abbreviated SHA (short option)', () => {
    it('should return abbreviated SHA when short is true', async () => {
      const result = await invokeTool('git_rev_parse', {
        revision: 'HEAD',
        short: true,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Default short is typically 7 characters
      expect(text.length).toBe(7)
      expect(text).toBe(testCommitSha3.substring(0, 7))
    })

    it('should return full SHA when short is false', async () => {
      const result = await invokeTool('git_rev_parse', {
        revision: 'HEAD',
        short: false,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text.length).toBe(40)
      expect(text).toBe(testCommitSha3)
    })

    it('should return abbreviated SHA for branch name', async () => {
      const result = await invokeTool('git_rev_parse', {
        revision: 'main',
        short: true,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text.length).toBe(7)
      expect(text).toBe(testCommitSha3.substring(0, 7))
    })

    it('should return abbreviated SHA for tag name', async () => {
      const result = await invokeTool('git_rev_parse', {
        revision: 'v1.0.0',
        short: true,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text.length).toBe(7)
      expect(text).toBe(testCommitSha1.substring(0, 7))
    })
  })

  describe('Custom Abbrev Length (abbrev_length option)', () => {
    it('should return SHA with custom abbrev_length of 4', async () => {
      const result = await invokeTool('git_rev_parse', {
        revision: 'HEAD',
        short: true,
        abbrev_length: 4,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text.length).toBe(4)
      expect(text).toBe(testCommitSha3.substring(0, 4))
    })

    it('should return SHA with custom abbrev_length of 12', async () => {
      const result = await invokeTool('git_rev_parse', {
        revision: 'HEAD',
        short: true,
        abbrev_length: 12,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text.length).toBe(12)
      expect(text).toBe(testCommitSha3.substring(0, 12))
    })

    it('should ignore abbrev_length when short is false', async () => {
      const result = await invokeTool('git_rev_parse', {
        revision: 'HEAD',
        short: false,
        abbrev_length: 8,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should return full SHA since short is false
      expect(text.length).toBe(40)
      expect(text).toBe(testCommitSha3)
    })

    it('should use abbrev_length even without short flag', async () => {
      const result = await invokeTool('git_rev_parse', {
        revision: 'HEAD',
        abbrev_length: 10,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // abbrev_length implies short
      expect(text.length).toBe(10)
    })

    it('should handle abbrev_length of 40 (full SHA)', async () => {
      const result = await invokeTool('git_rev_parse', {
        revision: 'HEAD',
        short: true,
        abbrev_length: 40,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text.length).toBe(40)
      expect(text).toBe(testCommitSha3)
    })
  })

  describe('Handle Ambiguous Refs', () => {
    it('should prefer branch over tag when names conflict', async () => {
      // Mock scenario where 'develop' exists as both branch and tag
      mockContext.refStore.getRef = async (name: string) => {
        if (name === 'refs/heads/develop') return testCommitSha2
        if (name === 'refs/tags/develop') return testCommitSha1
        if (name === 'refs/heads/main') return testCommitSha3
        return null
      }

      const result = await invokeTool('git_rev_parse', {
        revision: 'develop',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Git's default behavior: branches take precedence
      expect(text).toBe(testCommitSha2)
    })

    it('should disambiguate with heads/ prefix', async () => {
      mockContext.refStore.getRef = async (name: string) => {
        if (name === 'refs/heads/test') return testCommitSha2
        if (name === 'refs/tags/test') return testCommitSha1
        return null
      }

      const result = await invokeTool('git_rev_parse', {
        revision: 'heads/test',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toBe(testCommitSha2)
    })

    it('should disambiguate with tags/ prefix', async () => {
      mockContext.refStore.getRef = async (name: string) => {
        if (name === 'refs/heads/test') return testCommitSha2
        if (name === 'refs/tags/test') return testCommitSha1
        return null
      }

      const result = await invokeTool('git_rev_parse', {
        revision: 'tags/test',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toBe(testCommitSha1)
    })

    it('should handle SHA that looks like a ref name', async () => {
      // SHA starting with 'dead' could be confused with a branch name
      const sha = 'deadbeef12345678901234567890123456789012'
      mockContext.objectStore.hasObject = async (s: string) => {
        return s === sha || [testCommitSha1, testCommitSha2, testCommitSha3].includes(s)
      }
      mockContext.objectStore.getCommit = async (s: string) => {
        if (s === sha) return mockCommit1
        if (s === testCommitSha1) return mockCommit1
        if (s === testCommitSha2) return mockCommit2
        if (s === testCommitSha3) return mockCommit3
        return null
      }

      const result = await invokeTool('git_rev_parse', {
        revision: sha,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toBe(sha)
    })
  })

  describe('Error Handling', () => {
    it('should return error when revision parameter is missing', async () => {
      const result = await invokeTool('git_rev_parse', {})

      expect(result.isError).toBe(true)
      expect(result.content[0].text).toMatch(/missing|required|revision/i)
    })

    it('should return error when revision does not exist', async () => {
      const result = await invokeTool('git_rev_parse', {
        revision: 'nonexistent-ref',
      })

      expect(result.isError).toBe(true)
      expect(result.content[0].text).toMatch(/not found|invalid|bad revision/i)
    })

    it('should return error when repository context not set', async () => {
      setRepositoryContext(null)

      const result = await invokeTool('git_rev_parse', {
        revision: 'HEAD',
      })

      expect(result.isError).toBe(true)
      expect(result.content[0].text).toMatch(/repository context|not available/i)

      // Restore context for other tests
      setRepositoryContext(mockContext)
    })

    it('should return error for invalid SHA format', async () => {
      const result = await invokeTool('git_rev_parse', {
        revision: 'not-a-valid-sha-format!!!',
      })

      expect(result.isError).toBe(true)
      expect(result.content[0].text).toMatch(/invalid|not found|bad/i)
    })

    it('should return error for invalid abbrev_length (negative)', async () => {
      const result = await invokeTool('git_rev_parse', {
        revision: 'HEAD',
        abbrev_length: -5,
      })

      expect(result.isError).toBe(true)
      expect(result.content[0].text).toMatch(/invalid|must be at least|positive/i)
    })

    it('should return error for abbrev_length of 0', async () => {
      const result = await invokeTool('git_rev_parse', {
        revision: 'HEAD',
        abbrev_length: 0,
      })

      expect(result.isError).toBe(true)
      expect(result.content[0].text).toMatch(/invalid|must be at least/i)
    })

    it('should return error for abbrev_length greater than 40', async () => {
      const result = await invokeTool('git_rev_parse', {
        revision: 'HEAD',
        abbrev_length: 50,
      })

      expect(result.isError).toBe(true)
      expect(result.content[0].text).toMatch(/invalid|cannot exceed|must be at most/i)
    })

    it('should return error for abbrev_length less than 4', async () => {
      const result = await invokeTool('git_rev_parse', {
        revision: 'HEAD',
        abbrev_length: 2,
      })

      expect(result.isError).toBe(true)
      expect(result.content[0].text).toMatch(/invalid|must be at least|too short/i)
    })

    it('should reject shell injection in revision', async () => {
      const result = await invokeTool('git_rev_parse', {
        revision: 'HEAD; rm -rf /',
      })

      expect(result.isError).toBe(true)
      expect(result.content[0].text).toMatch(/invalid|forbidden/i)
    })

    it('should reject newlines in revision', async () => {
      const result = await invokeTool('git_rev_parse', {
        revision: 'HEAD\nrm -rf /',
      })

      expect(result.isError).toBe(true)
      expect(result.content[0].text).toMatch(/invalid|forbidden/i)
    })
  })

  describe('Edge Cases', () => {
    it('should handle empty string revision', async () => {
      const result = await invokeTool('git_rev_parse', {
        revision: '',
      })

      expect(result.isError).toBe(true)
      expect(result.content[0].text).toMatch(/invalid|empty|required/i)
    })

    it('should handle whitespace-only revision', async () => {
      const result = await invokeTool('git_rev_parse', {
        revision: '   ',
      })

      expect(result.isError).toBe(true)
      expect(result.content[0].text).toMatch(/invalid|empty|required/i)
    })

    it('should handle revision with leading/trailing whitespace', async () => {
      const result = await invokeTool('git_rev_parse', {
        revision: '  main  ',
      })

      // Should either trim and succeed, or reject invalid chars
      expect(result).toBeDefined()
    })

    it('should handle HEAD when no commits exist', async () => {
      mockContext.refStore.getHead = async () => null
      mockContext.refStore.getSymbolicRef = async () => 'refs/heads/main'
      mockContext.refStore.getRef = async () => null

      const result = await invokeTool('git_rev_parse', {
        revision: 'HEAD',
      })

      expect(result.isError).toBe(true)
      expect(result.content[0].text).toMatch(/not found|no commits|invalid/i)
    })

    it('should handle ^0 suffix (dereference to commit)', async () => {
      const result = await invokeTool('git_rev_parse', {
        revision: 'v1.0.0^0',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // ^0 dereferences tag to commit
      expect(text).toBe(testCommitSha1)
    })

    it('should handle ^{commit} suffix', async () => {
      const result = await invokeTool('git_rev_parse', {
        revision: 'v1.0.0^{commit}',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toBe(testCommitSha1)
    })

    it('should handle ^{tree} suffix', async () => {
      const result = await invokeTool('git_rev_parse', {
        revision: 'HEAD^{tree}',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should return tree SHA
      expect(text).toBe(testTreeSha)
    })

    it('should handle @ as alias for HEAD', async () => {
      const result = await invokeTool('git_rev_parse', {
        revision: '@',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toBe(testCommitSha3)
    })

    it('should handle @^ (HEAD^)', async () => {
      const result = await invokeTool('git_rev_parse', {
        revision: '@^',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toBe(testCommitSha2)
    })

    it('should handle @~2 (HEAD~2)', async () => {
      const result = await invokeTool('git_rev_parse', {
        revision: '@~2',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toBe(testCommitSha1)
    })
  })

  describe('Combined Options', () => {
    it('should combine verify and short options', async () => {
      const result = await invokeTool('git_rev_parse', {
        revision: 'main',
        verify: true,
        short: true,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text.length).toBe(7)
      expect(text).toBe(testCommitSha3.substring(0, 7))
    })

    it('should combine verify and abbrev_length options', async () => {
      const result = await invokeTool('git_rev_parse', {
        revision: 'main',
        verify: true,
        abbrev_length: 10,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text.length).toBe(10)
    })

    it('should handle symbolic with verify', async () => {
      const result = await invokeTool('git_rev_parse', {
        revision: 'HEAD',
        symbolic: true,
        verify: true,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toContain('refs/heads/main')
    })

    it('should return error with verify when ref not found', async () => {
      const result = await invokeTool('git_rev_parse', {
        revision: 'nonexistent',
        verify: true,
        short: true,
      })

      expect(result.isError).toBe(true)
      expect(result.content[0].text).toMatch(/not found|invalid/i)
    })
  })

  describe('Performance', () => {
    it('should resolve refs quickly', async () => {
      const startTime = Date.now()

      const result = await invokeTool('git_rev_parse', {
        revision: 'HEAD',
      })

      const elapsed = Date.now() - startTime

      expect(result.isError).toBe(false)
      expect(elapsed).toBeLessThan(1000) // Should complete within 1 second
    })

    it('should resolve complex rev specs reasonably fast', async () => {
      const startTime = Date.now()

      const result = await invokeTool('git_rev_parse', {
        revision: 'HEAD~2',
      })

      const elapsed = Date.now() - startTime

      expect(result.isError).toBe(false)
      expect(elapsed).toBeLessThan(2000)
    })
  })
})
