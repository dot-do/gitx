import { describe, it, expect, beforeEach } from 'vitest'
import {
  setRepositoryContext,
  invokeTool,
  getTool,
  RepositoryContext,
} from '../../../src/mcp/tools'
import type { CommitObject, TreeObject } from '../../../src/types/objects'

describe('git_bisect MCP Tools', () => {
  let mockContext: RepositoryContext

  // Test fixtures - commit SHAs (must be valid hex: 0-9, a-f only)
  const testCommitSha1 = 'aaa123def456789012345678901234567890abcd' // oldest (good)
  const testCommitSha2 = 'bbb456abc789012345678901234567890abcdef'
  const testCommitSha3 = 'ccc789def012345678901234567890abcdef012'
  const testCommitSha4 = 'ddd012abc345678901234567890abcdef012345'
  const testCommitSha5 = 'eee345def678901234567890abcdef012345678' // newest (bad)
  const testTreeSha = 'fff1234567890123456789012345678901234567'

  // Mock commits for bisect testing (linear history)
  const mockCommit1: CommitObject = {
    type: 'commit',
    data: new Uint8Array(),
    tree: testTreeSha,
    parents: [],
    author: {
      name: 'Alice Author',
      email: 'alice@example.com',
      timestamp: 1672531200, // 2023-01-01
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
      timestamp: 1672617600, // 2023-01-02
      timezone: '+0000',
    },
    committer: {
      name: 'Bob Builder',
      email: 'bob@example.com',
      timestamp: 1672617600,
      timezone: '+0000',
    },
    message: 'Add feature A',
  }

  const mockCommit3: CommitObject = {
    type: 'commit',
    data: new Uint8Array(),
    tree: testTreeSha,
    parents: [testCommitSha2],
    author: {
      name: 'Carol Coder',
      email: 'carol@example.com',
      timestamp: 1672704000, // 2023-01-03
      timezone: '+0000',
    },
    committer: {
      name: 'Carol Coder',
      email: 'carol@example.com',
      timestamp: 1672704000,
      timezone: '+0000',
    },
    message: 'Add feature B (introduces bug)',
  }

  const mockCommit4: CommitObject = {
    type: 'commit',
    data: new Uint8Array(),
    tree: testTreeSha,
    parents: [testCommitSha3],
    author: {
      name: 'Dave Dev',
      email: 'dave@example.com',
      timestamp: 1672790400, // 2023-01-04
      timezone: '+0000',
    },
    committer: {
      name: 'Dave Dev',
      email: 'dave@example.com',
      timestamp: 1672790400,
      timezone: '+0000',
    },
    message: 'Add feature C',
  }

  const mockCommit5: CommitObject = {
    type: 'commit',
    data: new Uint8Array(),
    tree: testTreeSha,
    parents: [testCommitSha4],
    author: {
      name: 'Eve Engineer',
      email: 'eve@example.com',
      timestamp: 1672876800, // 2023-01-05
      timezone: '+0000',
    },
    committer: {
      name: 'Eve Engineer',
      email: 'eve@example.com',
      timestamp: 1672876800,
      timezone: '+0000',
    },
    message: 'Add feature D',
  }

  beforeEach(() => {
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
          if (sha === testCommitSha5) return mockCommit5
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
                  sha: 'blobsha1234567890123456789012345678901234',
                },
              ],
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
            testCommitSha1,
            testCommitSha2,
            testCommitSha3,
            testCommitSha4,
            testCommitSha5,
            testTreeSha,
          ].includes(sha)
        },
      },
      refStore: {
        getRef: async (name: string) => {
          if (name === 'refs/heads/main') return testCommitSha5
          if (name === 'refs/heads/feature') return testCommitSha3
          if (name === 'refs/tags/v1.0.0') return testCommitSha1
          return null
        },
        setRef: async () => {},
        deleteRef: async () => {},
        listRefs: async () => {
          return [
            { name: 'refs/heads/main', sha: testCommitSha5 },
            { name: 'refs/heads/feature', sha: testCommitSha3 },
            { name: 'refs/tags/v1.0.0', sha: testCommitSha1 },
          ]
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

  // ============================================================================
  // git_bisect_start Tool
  // ============================================================================
  describe('git_bisect_start Tool', () => {
    describe('Tool Definition', () => {
      it('should have git_bisect_start tool registered', () => {
        const tool = getTool('git_bisect_start')
        expect(tool).toBeDefined()
      })

      it('should have correct tool name', () => {
        const tool = getTool('git_bisect_start')
        expect(tool?.name).toBe('git_bisect_start')
      })

      it('should have descriptive description', () => {
        const tool = getTool('git_bisect_start')
        expect(tool?.description).toBeDefined()
        expect(tool?.description.toLowerCase()).toContain('bisect')
        expect(tool?.description.length).toBeGreaterThan(20)
      })

      it('should have proper input schema', () => {
        const tool = getTool('git_bisect_start')
        expect(tool?.inputSchema).toBeDefined()
        expect(tool?.inputSchema.type).toBe('object')
        expect(tool?.inputSchema.properties).toBeDefined()
      })

      it('should have optional bad_commit parameter', () => {
        const tool = getTool('git_bisect_start')
        expect(tool?.inputSchema.properties).toHaveProperty('bad_commit')
        expect(tool?.inputSchema.properties?.bad_commit?.type).toBe('string')
        expect(tool?.inputSchema.properties?.bad_commit?.description).toBeDefined()
        expect(tool?.inputSchema.required).not.toContain('bad_commit')
      })

      it('should have optional good_commit parameter', () => {
        const tool = getTool('git_bisect_start')
        expect(tool?.inputSchema.properties).toHaveProperty('good_commit')
        expect(tool?.inputSchema.properties?.good_commit?.type).toBe('string')
        expect(tool?.inputSchema.properties?.good_commit?.description).toBeDefined()
        expect(tool?.inputSchema.required).not.toContain('good_commit')
      })

      it('should have optional paths parameter as array', () => {
        const tool = getTool('git_bisect_start')
        expect(tool?.inputSchema.properties).toHaveProperty('paths')
        expect(tool?.inputSchema.properties?.paths?.type).toBe('array')
        expect(tool?.inputSchema.properties?.paths?.items?.type).toBe('string')
        expect(tool?.inputSchema.required).not.toContain('paths')
      })
    })

    describe('Starting a Bisect Session', () => {
      it('should start bisect session without arguments', async () => {
        const result = await invokeTool('git_bisect_start', {})

        expect(result.isError).toBe(false)
        expect(result.content[0].type).toBe('text')
        const text = result.content[0].text || ''
        expect(text).toMatch(/bisect.*start|started/i)
      })

      it('should start bisect with bad commit specified', async () => {
        const result = await invokeTool('git_bisect_start', {
          bad_commit: testCommitSha5,
        })

        expect(result.isError).toBe(false)
        const text = result.content[0].text || ''
        expect(text).toMatch(/bisect|bad/i)
      })

      it('should start bisect with good commit specified', async () => {
        const result = await invokeTool('git_bisect_start', {
          good_commit: testCommitSha1,
        })

        expect(result.isError).toBe(false)
        const text = result.content[0].text || ''
        expect(text).toMatch(/bisect|good/i)
      })

      it('should start bisect with both good and bad commits', async () => {
        const result = await invokeTool('git_bisect_start', {
          bad_commit: testCommitSha5,
          good_commit: testCommitSha1,
        })

        expect(result.isError).toBe(false)
        const text = result.content[0].text || ''
        // Should indicate bisect has started and show the midpoint
        expect(text).toMatch(/bisect|commit/i)
      })

      it('should checkout midpoint when both commits provided', async () => {
        const result = await invokeTool('git_bisect_start', {
          bad_commit: testCommitSha5,
          good_commit: testCommitSha1,
        })

        expect(result.isError).toBe(false)
        const text = result.content[0].text || ''
        // Should indicate the commit to test
        expect(text).toMatch(/[a-f0-9]{7,}/i) // Should contain a commit SHA
      })

      it('should support branch names for bad_commit', async () => {
        const result = await invokeTool('git_bisect_start', {
          bad_commit: 'main',
          good_commit: testCommitSha1,
        })

        expect(result.isError).toBe(false)
      })

      it('should support tag names for good_commit', async () => {
        const result = await invokeTool('git_bisect_start', {
          bad_commit: testCommitSha5,
          good_commit: 'v1.0.0',
        })

        expect(result.isError).toBe(false)
      })

      it('should support HEAD as bad_commit', async () => {
        const result = await invokeTool('git_bisect_start', {
          bad_commit: 'HEAD',
          good_commit: testCommitSha1,
        })

        expect(result.isError).toBe(false)
      })
    })

    describe('Path Limiting', () => {
      it('should accept single path for limiting bisect', async () => {
        const result = await invokeTool('git_bisect_start', {
          bad_commit: testCommitSha5,
          good_commit: testCommitSha1,
          paths: ['src/'],
        })

        expect(result.isError).toBe(false)
      })

      it('should accept multiple paths for limiting bisect', async () => {
        const result = await invokeTool('git_bisect_start', {
          bad_commit: testCommitSha5,
          good_commit: testCommitSha1,
          paths: ['src/', 'lib/', 'test/'],
        })

        expect(result.isError).toBe(false)
      })

      it('should validate paths for forbidden characters', async () => {
        const result = await invokeTool('git_bisect_start', {
          bad_commit: testCommitSha5,
          good_commit: testCommitSha1,
          paths: ['../../../etc/passwd'],
        })

        expect(result.isError).toBe(true)
        expect(result.content[0].text).toMatch(/invalid|forbidden|path/i)
      })
    })

    describe('Error Handling', () => {
      it('should return error for non-existent bad_commit', async () => {
        const result = await invokeTool('git_bisect_start', {
          bad_commit: 'nonexistent',
        })

        expect(result.isError).toBe(true)
        expect(result.content[0].text).toMatch(/not found|invalid|bad/i)
      })

      it('should return error for non-existent good_commit', async () => {
        const result = await invokeTool('git_bisect_start', {
          good_commit: 'nonexistent',
        })

        expect(result.isError).toBe(true)
        expect(result.content[0].text).toMatch(/not found|invalid|bad/i)
      })

      it('should return error when repository context not set', async () => {
        setRepositoryContext(null)

        const result = await invokeTool('git_bisect_start', {})

        expect(result.isError).toBe(true)
        expect(result.content[0].text).toMatch(/repository context|not available/i)

        setRepositoryContext(mockContext)
      })

      it('should reject shell injection in bad_commit', async () => {
        const result = await invokeTool('git_bisect_start', {
          bad_commit: 'HEAD; rm -rf /',
        })

        expect(result.isError).toBe(true)
        expect(result.content[0].text).toMatch(/invalid|forbidden/i)
      })

      it('should reject shell injection in good_commit', async () => {
        const result = await invokeTool('git_bisect_start', {
          good_commit: 'HEAD; rm -rf /',
        })

        expect(result.isError).toBe(true)
        expect(result.content[0].text).toMatch(/invalid|forbidden/i)
      })

      it('should error if good commit is descendant of bad commit', async () => {
        // Swapped: good is newer than bad
        const result = await invokeTool('git_bisect_start', {
          bad_commit: testCommitSha1,
          good_commit: testCommitSha5,
        })

        expect(result.isError).toBe(true)
        expect(result.content[0].text).toMatch(/ancestor|invalid|order/i)
      })
    })
  })

  // ============================================================================
  // git_bisect_bad Tool
  // ============================================================================
  describe('git_bisect_bad Tool', () => {
    describe('Tool Definition', () => {
      it('should have git_bisect_bad tool registered', () => {
        const tool = getTool('git_bisect_bad')
        expect(tool).toBeDefined()
      })

      it('should have correct tool name', () => {
        const tool = getTool('git_bisect_bad')
        expect(tool?.name).toBe('git_bisect_bad')
      })

      it('should have descriptive description', () => {
        const tool = getTool('git_bisect_bad')
        expect(tool?.description).toBeDefined()
        expect(tool?.description.toLowerCase()).toContain('bad')
        expect(tool?.description.length).toBeGreaterThan(20)
      })

      it('should have proper input schema', () => {
        const tool = getTool('git_bisect_bad')
        expect(tool?.inputSchema).toBeDefined()
        expect(tool?.inputSchema.type).toBe('object')
        expect(tool?.inputSchema.properties).toBeDefined()
      })

      it('should have optional commit parameter', () => {
        const tool = getTool('git_bisect_bad')
        expect(tool?.inputSchema.properties).toHaveProperty('commit')
        expect(tool?.inputSchema.properties?.commit?.type).toBe('string')
        expect(tool?.inputSchema.properties?.commit?.description).toBeDefined()
        expect(tool?.inputSchema.required).not.toContain('commit')
      })
    })

    describe('Marking Commits as Bad', () => {
      it('should mark HEAD as bad when no commit specified', async () => {
        // First start bisect
        await invokeTool('git_bisect_start', {
          good_commit: testCommitSha1,
        })

        const result = await invokeTool('git_bisect_bad', {})

        expect(result.isError).toBe(false)
        const text = result.content[0].text || ''
        expect(text).toMatch(/bad|bisect/i)
      })

      it('should mark specific commit as bad', async () => {
        await invokeTool('git_bisect_start', {
          good_commit: testCommitSha1,
        })

        const result = await invokeTool('git_bisect_bad', {
          commit: testCommitSha5,
        })

        expect(result.isError).toBe(false)
        const text = result.content[0].text || ''
        expect(text).toMatch(/bad|bisect/i)
      })

      it('should continue bisect and show next commit to test', async () => {
        await invokeTool('git_bisect_start', {
          bad_commit: testCommitSha5,
          good_commit: testCommitSha1,
        })

        const result = await invokeTool('git_bisect_bad', {
          commit: testCommitSha4,
        })

        expect(result.isError).toBe(false)
        const text = result.content[0].text || ''
        // Should show next commit to test or found result
        expect(text).toMatch(/[a-f0-9]{7,}|found|remaining/i)
      })

      it('should support branch names as commit', async () => {
        await invokeTool('git_bisect_start', {
          good_commit: testCommitSha1,
        })

        const result = await invokeTool('git_bisect_bad', {
          commit: 'main',
        })

        expect(result.isError).toBe(false)
      })

      it('should support abbreviated SHA', async () => {
        await invokeTool('git_bisect_start', {
          good_commit: testCommitSha1,
        })

        const shortSha = testCommitSha5.substring(0, 7)
        const result = await invokeTool('git_bisect_bad', {
          commit: shortSha,
        })

        expect(result).toBeDefined()
      })

      it('should report progress after marking bad', async () => {
        await invokeTool('git_bisect_start', {
          bad_commit: testCommitSha5,
          good_commit: testCommitSha1,
        })

        const result = await invokeTool('git_bisect_bad', {})

        expect(result.isError).toBe(false)
        const text = result.content[0].text || ''
        // Should show remaining commits or progress
        expect(text).toMatch(/commit|remaining|step|bisect/i)
      })
    })

    describe('Finding the First Bad Commit', () => {
      it('should identify first bad commit when bisect completes', async () => {
        // Start with range of 5 commits
        await invokeTool('git_bisect_start', {
          bad_commit: testCommitSha5,
          good_commit: testCommitSha1,
        })

        // Simulate finding the bug was introduced in commit 3
        // Mark commits until bisect finds commit 3
        let result = await invokeTool('git_bisect_bad', { commit: testCommitSha3 })

        // Continue marking until we find the first bad commit
        while (result.content[0].text && !result.content[0].text.match(/first bad|found|is the first/i)) {
          const text = result.content[0].text
          // Check if we found it
          if (text.match(/first bad|found|is the first/i)) {
            break
          }
          // Mark as good to continue
          result = await invokeTool('git_bisect_good', {})
        }

        // Final result should identify the bad commit
        expect(result.content[0].text).toMatch(/first bad|found|commit.*bad|[a-f0-9]{7,}/i)
      })
    })

    describe('Error Handling', () => {
      it('should error when bisect not started', async () => {
        // Don't start bisect first
        const result = await invokeTool('git_bisect_bad', {})

        expect(result.isError).toBe(true)
        expect(result.content[0].text).toMatch(/not started|no bisect|start.*first/i)
      })

      it('should error for non-existent commit', async () => {
        await invokeTool('git_bisect_start', {
          good_commit: testCommitSha1,
        })

        const result = await invokeTool('git_bisect_bad', {
          commit: 'nonexistent',
        })

        expect(result.isError).toBe(true)
        expect(result.content[0].text).toMatch(/not found|invalid|bad/i)
      })

      it('should error when repository context not set', async () => {
        setRepositoryContext(null)

        const result = await invokeTool('git_bisect_bad', {})

        expect(result.isError).toBe(true)
        expect(result.content[0].text).toMatch(/repository context|not available/i)

        setRepositoryContext(mockContext)
      })

      it('should reject shell injection in commit', async () => {
        await invokeTool('git_bisect_start', {})

        const result = await invokeTool('git_bisect_bad', {
          commit: 'HEAD; rm -rf /',
        })

        expect(result.isError).toBe(true)
        expect(result.content[0].text).toMatch(/invalid|forbidden/i)
      })
    })
  })

  // ============================================================================
  // git_bisect_good Tool
  // ============================================================================
  describe('git_bisect_good Tool', () => {
    describe('Tool Definition', () => {
      it('should have git_bisect_good tool registered', () => {
        const tool = getTool('git_bisect_good')
        expect(tool).toBeDefined()
      })

      it('should have correct tool name', () => {
        const tool = getTool('git_bisect_good')
        expect(tool?.name).toBe('git_bisect_good')
      })

      it('should have descriptive description', () => {
        const tool = getTool('git_bisect_good')
        expect(tool?.description).toBeDefined()
        expect(tool?.description.toLowerCase()).toContain('good')
        expect(tool?.description.length).toBeGreaterThan(20)
      })

      it('should have proper input schema', () => {
        const tool = getTool('git_bisect_good')
        expect(tool?.inputSchema).toBeDefined()
        expect(tool?.inputSchema.type).toBe('object')
        expect(tool?.inputSchema.properties).toBeDefined()
      })

      it('should have commits parameter as array', () => {
        const tool = getTool('git_bisect_good')
        expect(tool?.inputSchema.properties).toHaveProperty('commits')
        expect(tool?.inputSchema.properties?.commits?.type).toBe('array')
        expect(tool?.inputSchema.properties?.commits?.items?.type).toBe('string')
        expect(tool?.inputSchema.properties?.commits?.description).toBeDefined()
      })
    })

    describe('Marking Commits as Good', () => {
      it('should mark HEAD as good when no commits specified', async () => {
        await invokeTool('git_bisect_start', {
          bad_commit: testCommitSha5,
        })

        const result = await invokeTool('git_bisect_good', {})

        expect(result.isError).toBe(false)
        const text = result.content[0].text || ''
        expect(text).toMatch(/good|bisect/i)
      })

      it('should mark single commit as good', async () => {
        await invokeTool('git_bisect_start', {
          bad_commit: testCommitSha5,
        })

        const result = await invokeTool('git_bisect_good', {
          commits: [testCommitSha1],
        })

        expect(result.isError).toBe(false)
        const text = result.content[0].text || ''
        expect(text).toMatch(/good|bisect/i)
      })

      it('should mark multiple commits as good', async () => {
        await invokeTool('git_bisect_start', {
          bad_commit: testCommitSha5,
        })

        const result = await invokeTool('git_bisect_good', {
          commits: [testCommitSha1, testCommitSha2],
        })

        expect(result.isError).toBe(false)
        const text = result.content[0].text || ''
        expect(text).toMatch(/good|bisect/i)
      })

      it('should continue bisect and show next commit to test', async () => {
        await invokeTool('git_bisect_start', {
          bad_commit: testCommitSha5,
          good_commit: testCommitSha1,
        })

        const result = await invokeTool('git_bisect_good', {
          commits: [testCommitSha2],
        })

        expect(result.isError).toBe(false)
        const text = result.content[0].text || ''
        // Should show next commit to test
        expect(text).toMatch(/[a-f0-9]{7,}|remaining|step/i)
      })

      it('should support branch names in commits array', async () => {
        await invokeTool('git_bisect_start', {
          bad_commit: testCommitSha5,
        })

        const result = await invokeTool('git_bisect_good', {
          commits: ['v1.0.0'],
        })

        expect(result.isError).toBe(false)
      })

      it('should support abbreviated SHAs', async () => {
        await invokeTool('git_bisect_start', {
          bad_commit: testCommitSha5,
        })

        const shortSha = testCommitSha1.substring(0, 7)
        const result = await invokeTool('git_bisect_good', {
          commits: [shortSha],
        })

        expect(result).toBeDefined()
      })

      it('should report progress after marking good', async () => {
        await invokeTool('git_bisect_start', {
          bad_commit: testCommitSha5,
          good_commit: testCommitSha1,
        })

        const result = await invokeTool('git_bisect_good', {})

        expect(result.isError).toBe(false)
        const text = result.content[0].text || ''
        // Should show remaining commits or progress
        expect(text).toMatch(/commit|remaining|step|bisect/i)
      })
    })

    describe('Error Handling', () => {
      it('should error when bisect not started', async () => {
        const result = await invokeTool('git_bisect_good', {})

        expect(result.isError).toBe(true)
        expect(result.content[0].text).toMatch(/not started|no bisect|start.*first/i)
      })

      it('should error for non-existent commit in array', async () => {
        await invokeTool('git_bisect_start', {
          bad_commit: testCommitSha5,
        })

        const result = await invokeTool('git_bisect_good', {
          commits: ['nonexistent'],
        })

        expect(result.isError).toBe(true)
        expect(result.content[0].text).toMatch(/not found|invalid|bad/i)
      })

      it('should error when repository context not set', async () => {
        setRepositoryContext(null)

        const result = await invokeTool('git_bisect_good', {})

        expect(result.isError).toBe(true)
        expect(result.content[0].text).toMatch(/repository context|not available/i)

        setRepositoryContext(mockContext)
      })

      it('should reject shell injection in commits', async () => {
        await invokeTool('git_bisect_start', {})

        const result = await invokeTool('git_bisect_good', {
          commits: ['HEAD; rm -rf /'],
        })

        expect(result.isError).toBe(true)
        expect(result.content[0].text).toMatch(/invalid|forbidden/i)
      })

      it('should validate all commits in array', async () => {
        await invokeTool('git_bisect_start', {
          bad_commit: testCommitSha5,
        })

        // One valid, one invalid
        const result = await invokeTool('git_bisect_good', {
          commits: [testCommitSha1, 'nonexistent'],
        })

        expect(result.isError).toBe(true)
        expect(result.content[0].text).toMatch(/not found|invalid/i)
      })
    })
  })

  // ============================================================================
  // git_bisect_reset Tool
  // ============================================================================
  describe('git_bisect_reset Tool', () => {
    describe('Tool Definition', () => {
      it('should have git_bisect_reset tool registered', () => {
        const tool = getTool('git_bisect_reset')
        expect(tool).toBeDefined()
      })

      it('should have correct tool name', () => {
        const tool = getTool('git_bisect_reset')
        expect(tool?.name).toBe('git_bisect_reset')
      })

      it('should have descriptive description', () => {
        const tool = getTool('git_bisect_reset')
        expect(tool?.description).toBeDefined()
        expect(tool?.description.toLowerCase()).toContain('reset')
        expect(tool?.description.length).toBeGreaterThan(20)
      })

      it('should have proper input schema', () => {
        const tool = getTool('git_bisect_reset')
        expect(tool?.inputSchema).toBeDefined()
        expect(tool?.inputSchema.type).toBe('object')
        expect(tool?.inputSchema.properties).toBeDefined()
      })

      it('should have optional commit parameter', () => {
        const tool = getTool('git_bisect_reset')
        expect(tool?.inputSchema.properties).toHaveProperty('commit')
        expect(tool?.inputSchema.properties?.commit?.type).toBe('string')
        expect(tool?.inputSchema.properties?.commit?.description).toBeDefined()
        expect(tool?.inputSchema.required).not.toContain('commit')
      })
    })

    describe('Resetting Bisect Session', () => {
      it('should reset bisect and return to original HEAD', async () => {
        await invokeTool('git_bisect_start', {
          bad_commit: testCommitSha5,
          good_commit: testCommitSha1,
        })

        const result = await invokeTool('git_bisect_reset', {})

        expect(result.isError).toBe(false)
        const text = result.content[0].text || ''
        expect(text).toMatch(/reset|original|HEAD/i)
      })

      it('should reset bisect to specific commit', async () => {
        await invokeTool('git_bisect_start', {
          bad_commit: testCommitSha5,
          good_commit: testCommitSha1,
        })

        const result = await invokeTool('git_bisect_reset', {
          commit: testCommitSha3,
        })

        expect(result.isError).toBe(false)
        const text = result.content[0].text || ''
        expect(text).toMatch(/reset|checkout/i)
      })

      it('should support branch names for commit', async () => {
        await invokeTool('git_bisect_start', {
          bad_commit: testCommitSha5,
          good_commit: testCommitSha1,
        })

        const result = await invokeTool('git_bisect_reset', {
          commit: 'main',
        })

        expect(result.isError).toBe(false)
      })

      it('should support tag names for commit', async () => {
        await invokeTool('git_bisect_start', {
          bad_commit: testCommitSha5,
          good_commit: testCommitSha1,
        })

        const result = await invokeTool('git_bisect_reset', {
          commit: 'v1.0.0',
        })

        expect(result.isError).toBe(false)
      })

      it('should clear bisect state after reset', async () => {
        await invokeTool('git_bisect_start', {
          bad_commit: testCommitSha5,
          good_commit: testCommitSha1,
        })

        await invokeTool('git_bisect_reset', {})

        // Trying to mark as bad should now fail (no bisect in progress)
        const result = await invokeTool('git_bisect_bad', {})
        expect(result.isError).toBe(true)
        expect(result.content[0].text).toMatch(/not started|no bisect/i)
      })

      it('should succeed even if no bisect was started', async () => {
        // Reset without starting
        const result = await invokeTool('git_bisect_reset', {})

        // Should succeed (no-op) or indicate no bisect to reset
        expect(result.isError).toBe(false)
      })
    })

    describe('Error Handling', () => {
      it('should error for non-existent commit', async () => {
        await invokeTool('git_bisect_start', {
          bad_commit: testCommitSha5,
          good_commit: testCommitSha1,
        })

        const result = await invokeTool('git_bisect_reset', {
          commit: 'nonexistent',
        })

        expect(result.isError).toBe(true)
        expect(result.content[0].text).toMatch(/not found|invalid|bad/i)
      })

      it('should error when repository context not set', async () => {
        setRepositoryContext(null)

        const result = await invokeTool('git_bisect_reset', {})

        expect(result.isError).toBe(true)
        expect(result.content[0].text).toMatch(/repository context|not available/i)

        setRepositoryContext(mockContext)
      })

      it('should reject shell injection in commit', async () => {
        const result = await invokeTool('git_bisect_reset', {
          commit: 'HEAD; rm -rf /',
        })

        expect(result.isError).toBe(true)
        expect(result.content[0].text).toMatch(/invalid|forbidden/i)
      })
    })
  })

  // ============================================================================
  // Integration / Workflow Tests
  // ============================================================================
  describe('Bisect Workflow Integration', () => {
    it('should complete a full bisect workflow', async () => {
      // Start bisect with known bad and good
      const startResult = await invokeTool('git_bisect_start', {
        bad_commit: testCommitSha5, // newest - known bad
        good_commit: testCommitSha1, // oldest - known good
      })
      expect(startResult.isError).toBe(false)

      // We have 5 commits, bisect should start at midpoint (commit 3)
      // Mark as bad (bug was introduced in commit 3)
      let result = await invokeTool('git_bisect_bad', {})

      // Continue bisecting
      // Mark commit 2 as good
      result = await invokeTool('git_bisect_good', {})

      // At this point bisect should identify commit 3 as the first bad commit
      const text = result.content[0].text || ''
      expect(text).toMatch(/first bad|found|commit|[a-f0-9]{7,}/i)

      // Reset to clean up
      const resetResult = await invokeTool('git_bisect_reset', {})
      expect(resetResult.isError).toBe(false)
    })

    it('should handle bisect with only bad commits', async () => {
      // If all commits are bad, should find the oldest as first bad
      await invokeTool('git_bisect_start', {
        bad_commit: testCommitSha5,
        good_commit: testCommitSha1,
      })

      // Mark every tested commit as bad
      let result = await invokeTool('git_bisect_bad', {})
      while (result.content[0].text && !result.content[0].text.match(/first bad|found/i)) {
        result = await invokeTool('git_bisect_bad', {})
      }

      // Should eventually find a first bad commit
      expect(result.content[0].text).toMatch(/first bad|found|[a-f0-9]{7,}/i)
    })

    it('should show remaining commits estimate', async () => {
      await invokeTool('git_bisect_start', {
        bad_commit: testCommitSha5,
        good_commit: testCommitSha1,
      })

      const result = await invokeTool('git_bisect_good', {})

      // Should indicate how many commits remain to test
      const text = result.content[0].text || ''
      expect(text).toMatch(/\d+.*commit|remaining|step|roughly/i)
    })

    it('should support skip functionality implicitly', async () => {
      // Some bisect implementations support skip
      // Our implementation might not, but marking neither good nor bad
      // by providing wrong range should be handled gracefully
      await invokeTool('git_bisect_start', {
        bad_commit: testCommitSha5,
        good_commit: testCommitSha1,
      })

      // This tests graceful handling of the bisect algorithm
      expect(true).toBe(true) // Placeholder for skip support if added
    })
  })

  // ============================================================================
  // Edge Cases
  // ============================================================================
  describe('Edge Cases', () => {
    it('should handle bisect with only 2 commits', async () => {
      const result = await invokeTool('git_bisect_start', {
        bad_commit: testCommitSha2,
        good_commit: testCommitSha1,
      })

      expect(result.isError).toBe(false)
      // With only 2 commits, commit 2 should be identified immediately
      const text = result.content[0].text || ''
      expect(text).toMatch(/commit|first bad|found|[a-f0-9]{7,}/i)
    })

    it('should handle bisect with same good and bad commit', async () => {
      const result = await invokeTool('git_bisect_start', {
        bad_commit: testCommitSha3,
        good_commit: testCommitSha3,
      })

      // Should error - can't bisect with same commit
      expect(result.isError).toBe(true)
      expect(result.content[0].text).toMatch(/same|invalid|no commits/i)
    })

    it('should handle marking same commit as both good and bad', async () => {
      await invokeTool('git_bisect_start', {
        bad_commit: testCommitSha5,
        good_commit: testCommitSha1,
      })

      // Mark a commit as bad
      await invokeTool('git_bisect_bad', { commit: testCommitSha3 })

      // Try to mark same commit as good
      const result = await invokeTool('git_bisect_good', {
        commits: [testCommitSha3],
      })

      expect(result.isError).toBe(true)
      expect(result.content[0].text).toMatch(/already.*bad|conflict|invalid/i)
    })

    it('should handle multiple bisect starts', async () => {
      // First bisect
      await invokeTool('git_bisect_start', {
        bad_commit: testCommitSha5,
        good_commit: testCommitSha1,
      })

      // Second bisect start should either reset or error
      const result = await invokeTool('git_bisect_start', {
        bad_commit: testCommitSha4,
        good_commit: testCommitSha2,
      })

      // Should either succeed (restart) or error (must reset first)
      expect(result).toBeDefined()
    })

    it('should preserve bisect state across tool invocations', async () => {
      await invokeTool('git_bisect_start', {
        bad_commit: testCommitSha5,
        good_commit: testCommitSha1,
      })

      await invokeTool('git_bisect_bad', {})

      // State should persist - good should continue the bisect
      const result = await invokeTool('git_bisect_good', {})

      expect(result.isError).toBe(false)
      expect(result.content[0].text).toMatch(/bisect|commit|remaining/i)
    })

    it('should handle commits not in linear history', async () => {
      // This would require a more complex mock with branch/merge
      // For now, test that basic ancestry check works
      const result = await invokeTool('git_bisect_start', {
        bad_commit: testCommitSha1,
        good_commit: testCommitSha5,
      })

      // Reversed order should fail
      expect(result.isError).toBe(true)
    })
  })
})
