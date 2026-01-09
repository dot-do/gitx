import { describe, it, expect, beforeEach } from 'vitest'
import {
  setRepositoryContext,
  invokeTool,
  getTool,
  RepositoryContext,
} from '../../../src/mcp/tools'
import type { CommitObject, TagObject } from '../../../src/types/objects'

describe('git_for_each_ref MCP Tool', () => {
  let mockContext: RepositoryContext

  // Test fixtures - commit SHAs (must be valid hex: 0-9, a-f only)
  const testCommitSha1 = 'aaa1234567890123456789012345678901234567' // oldest
  const testCommitSha2 = 'bbb2345678901234567890123456789012345678' // middle
  const testCommitSha3 = 'ccc3456789012345678901234567890123456789' // newest/HEAD
  const testTreeSha = 'eee5678901234567890123456789012345678901'
  const testTagObjSha = 'fff6789012345678901234567890123456789012' // annotated tag object

  // Mock commits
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

  // Mock annotated tag object
  const mockTagObj: TagObject = {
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
    message: 'Version 1.0.0 release',
  }

  beforeEach(() => {
    // Create a mock repository context for testing
    mockContext = {
      objectStore: {
        getObject: async (sha: string) => {
          if (sha === testTagObjSha) {
            return { type: 'tag', data: new Uint8Array() }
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
              entries: [],
            }
          }
          return null
        },
        getBlob: async () => null,
        storeObject: async () => 'newsha1234567890123456789012345678901234',
        hasObject: async (sha: string) => {
          return [testCommitSha1, testCommitSha2, testCommitSha3, testTreeSha, testTagObjSha].includes(sha)
        },
        getTag: async (sha: string) => {
          if (sha === testTagObjSha) return mockTagObj
          return null
        },
      },
      refStore: {
        getRef: async (name: string) => {
          if (name === 'refs/heads/main') return testCommitSha3
          if (name === 'refs/heads/feature') return testCommitSha2
          if (name === 'refs/heads/develop') return testCommitSha2
          if (name === 'refs/tags/v1.0.0') return testCommitSha1
          if (name === 'refs/tags/v2.0.0') return testTagObjSha // annotated tag
          if (name === 'refs/remotes/origin/main') return testCommitSha3
          if (name === 'refs/remotes/origin/feature') return testCommitSha2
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
            { name: 'refs/tags/v2.0.0', sha: testTagObjSha },
            { name: 'refs/remotes/origin/main', sha: testCommitSha3 },
            { name: 'refs/remotes/origin/feature', sha: testCommitSha2 },
          ]
          if (prefix) {
            return allRefs.filter(r => r.name.startsWith(prefix))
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
    it('should have git_for_each_ref tool registered', () => {
      const tool = getTool('git_for_each_ref')
      expect(tool).toBeDefined()
    })

    it('should have correct tool name', () => {
      const tool = getTool('git_for_each_ref')
      expect(tool?.name).toBe('git_for_each_ref')
    })

    it('should have descriptive description', () => {
      const tool = getTool('git_for_each_ref')
      expect(tool?.description).toBeDefined()
      expect(tool?.description.toLowerCase()).toMatch(/ref|reference|list|iterate/)
      expect(tool?.description.length).toBeGreaterThan(20)
    })

    it('should have proper input schema', () => {
      const tool = getTool('git_for_each_ref')
      expect(tool?.inputSchema).toBeDefined()
      expect(tool?.inputSchema.type).toBe('object')
      expect(tool?.inputSchema.properties).toBeDefined()
    })

    it('should have optional pattern parameter', () => {
      const tool = getTool('git_for_each_ref')
      expect(tool?.inputSchema.properties).toHaveProperty('pattern')
      expect(tool?.inputSchema.properties?.pattern?.type).toBe('string')
      expect(tool?.inputSchema.required).not.toContain('pattern')
    })

    it('should have optional sort parameter', () => {
      const tool = getTool('git_for_each_ref')
      expect(tool?.inputSchema.properties).toHaveProperty('sort')
      expect(tool?.inputSchema.properties?.sort?.type).toBe('string')
      expect(tool?.inputSchema.required).not.toContain('sort')
    })

    it('should have optional format parameter', () => {
      const tool = getTool('git_for_each_ref')
      expect(tool?.inputSchema.properties).toHaveProperty('format')
      expect(tool?.inputSchema.properties?.format?.type).toBe('string')
      expect(tool?.inputSchema.required).not.toContain('format')
    })

    it('should have optional count parameter', () => {
      const tool = getTool('git_for_each_ref')
      expect(tool?.inputSchema.properties).toHaveProperty('count')
      expect(tool?.inputSchema.properties?.count?.type).toBe('number')
      expect(tool?.inputSchema.required).not.toContain('count')
    })

    it('should have optional contains parameter', () => {
      const tool = getTool('git_for_each_ref')
      expect(tool?.inputSchema.properties).toHaveProperty('contains')
      expect(tool?.inputSchema.properties?.contains?.type).toBe('string')
      expect(tool?.inputSchema.required).not.toContain('contains')
    })

    it('should have optional merged parameter', () => {
      const tool = getTool('git_for_each_ref')
      expect(tool?.inputSchema.properties).toHaveProperty('merged')
      expect(tool?.inputSchema.properties?.merged?.type).toBe('string')
      expect(tool?.inputSchema.required).not.toContain('merged')
    })

    it('should have optional no_merged parameter', () => {
      const tool = getTool('git_for_each_ref')
      expect(tool?.inputSchema.properties).toHaveProperty('no_merged')
      expect(tool?.inputSchema.properties?.no_merged?.type).toBe('string')
      expect(tool?.inputSchema.required).not.toContain('no_merged')
    })
  })

  describe('Basic Ref Listing', () => {
    it('should list all refs when no pattern provided', async () => {
      const result = await invokeTool('git_for_each_ref', {})

      expect(result.isError).toBe(false)
      expect(result.content[0].type).toBe('text')
      const text = result.content[0].text || ''
      // Should contain all ref types
      expect(text).toContain('refs/heads/')
      expect(text).toContain('refs/tags/')
      expect(text).toContain('refs/remotes/')
    })

    it('should list branches with refs/heads pattern', async () => {
      const result = await invokeTool('git_for_each_ref', {
        pattern: 'refs/heads',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toContain('refs/heads/main')
      expect(text).toContain('refs/heads/feature')
      expect(text).toContain('refs/heads/develop')
      // Should not contain tags or remotes
      expect(text).not.toContain('refs/tags/')
      expect(text).not.toContain('refs/remotes/')
    })

    it('should list tags with refs/tags pattern', async () => {
      const result = await invokeTool('git_for_each_ref', {
        pattern: 'refs/tags',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toContain('refs/tags/v1.0.0')
      expect(text).toContain('refs/tags/v2.0.0')
      // Should not contain branches or remotes
      expect(text).not.toContain('refs/heads/')
      expect(text).not.toContain('refs/remotes/')
    })

    it('should list remotes with refs/remotes pattern', async () => {
      const result = await invokeTool('git_for_each_ref', {
        pattern: 'refs/remotes',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toContain('refs/remotes/origin/main')
      expect(text).toContain('refs/remotes/origin/feature')
      // Should not contain branches or tags
      expect(text).not.toContain('refs/heads/')
      expect(text).not.toContain('refs/tags/')
    })

    it('should support glob pattern with asterisk', async () => {
      const result = await invokeTool('git_for_each_ref', {
        pattern: 'refs/heads/f*',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should match feature branch
      expect(text).toContain('refs/heads/feature')
      // Should not match main or develop
      expect(text).not.toContain('refs/heads/main')
      expect(text).not.toContain('refs/heads/develop')
    })

    it('should support multiple patterns', async () => {
      const result = await invokeTool('git_for_each_ref', {
        pattern: 'refs/heads/main refs/tags/v1.0.0',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toContain('refs/heads/main')
      expect(text).toContain('refs/tags/v1.0.0')
    })

    it('should show commit SHA for each ref', async () => {
      const result = await invokeTool('git_for_each_ref', {
        pattern: 'refs/heads/main',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should contain the commit SHA
      expect(text).toContain(testCommitSha3)
    })

    it('should show ref name for each ref', async () => {
      const result = await invokeTool('git_for_each_ref', {
        pattern: 'refs/heads',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toContain('refs/heads/main')
      expect(text).toContain('refs/heads/feature')
    })

    it('should show object type for each ref', async () => {
      const result = await invokeTool('git_for_each_ref', {})

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Default output should include object type
      expect(text).toMatch(/commit|tag/)
    })
  })

  describe('Sort Options', () => {
    it('should sort by refname by default', async () => {
      const result = await invokeTool('git_for_each_ref', {
        pattern: 'refs/heads',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      const lines = text.trim().split('\n')
      // Refs should be in alphabetical order: develop, feature, main
      const refNames = lines.map(l => {
        const match = l.match(/refs\/heads\/\w+/)
        return match ? match[0] : ''
      }).filter(Boolean)
      expect(refNames).toEqual([...refNames].sort())
    })

    it('should sort by committerdate', async () => {
      const result = await invokeTool('git_for_each_ref', {
        pattern: 'refs/heads',
        sort: 'committerdate',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // main should be last (most recent commit)
      const lines = text.trim().split('\n')
      expect(lines[lines.length - 1]).toContain('main')
    })

    it('should sort by -committerdate (reverse)', async () => {
      const result = await invokeTool('git_for_each_ref', {
        pattern: 'refs/heads',
        sort: '-committerdate',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // main should be first (most recent commit, reversed)
      const lines = text.trim().split('\n')
      expect(lines[0]).toContain('main')
    })

    it('should sort by authordate', async () => {
      const result = await invokeTool('git_for_each_ref', {
        pattern: 'refs/heads',
        sort: 'authordate',
      })

      expect(result.isError).toBe(false)
      expect(result.content[0].text).toBeDefined()
    })

    it('should sort by creatordate', async () => {
      const result = await invokeTool('git_for_each_ref', {
        pattern: 'refs/tags',
        sort: 'creatordate',
      })

      expect(result.isError).toBe(false)
      expect(result.content[0].text).toBeDefined()
    })

    it('should sort by version:refname', async () => {
      const result = await invokeTool('git_for_each_ref', {
        pattern: 'refs/tags',
        sort: 'version:refname',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // v1.0.0 should come before v2.0.0
      const lines = text.trim().split('\n')
      const v1Index = lines.findIndex(l => l.includes('v1.0.0'))
      const v2Index = lines.findIndex(l => l.includes('v2.0.0'))
      expect(v1Index).toBeLessThan(v2Index)
    })

    it('should sort by objectsize', async () => {
      const result = await invokeTool('git_for_each_ref', {
        sort: 'objectsize',
      })

      expect(result.isError).toBe(false)
      expect(result.content[0].text).toBeDefined()
    })

    it('should sort by objectname', async () => {
      const result = await invokeTool('git_for_each_ref', {
        sort: 'objectname',
      })

      expect(result.isError).toBe(false)
      expect(result.content[0].text).toBeDefined()
    })
  })

  describe('Format Options', () => {
    it('should use default format when not specified', async () => {
      const result = await invokeTool('git_for_each_ref', {
        pattern: 'refs/heads/main',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Default format should include SHA, type, and refname
      expect(text).toContain(testCommitSha3)
      expect(text).toContain('refs/heads/main')
    })

    it('should support custom format with %(refname)', async () => {
      const result = await invokeTool('git_for_each_ref', {
        pattern: 'refs/heads',
        format: '%(refname)',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toContain('refs/heads/main')
      expect(text).toContain('refs/heads/feature')
    })

    it('should support %(refname:short)', async () => {
      const result = await invokeTool('git_for_each_ref', {
        pattern: 'refs/heads',
        format: '%(refname:short)',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toContain('main')
      expect(text).toContain('feature')
      // Should not have full path
      expect(text).not.toContain('refs/heads/main')
    })

    it('should support %(objectname)', async () => {
      const result = await invokeTool('git_for_each_ref', {
        pattern: 'refs/heads/main',
        format: '%(objectname)',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toContain(testCommitSha3)
    })

    it('should support %(objectname:short)', async () => {
      const result = await invokeTool('git_for_each_ref', {
        pattern: 'refs/heads/main',
        format: '%(objectname:short)',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should be 7 chars
      expect(text).toContain(testCommitSha3.substring(0, 7))
      // Should not be full SHA
      expect(text).not.toContain(testCommitSha3)
    })

    it('should support %(objecttype)', async () => {
      const result = await invokeTool('git_for_each_ref', {
        pattern: 'refs/heads/main',
        format: '%(objecttype)',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toContain('commit')
    })

    it('should support %(authorname)', async () => {
      const result = await invokeTool('git_for_each_ref', {
        pattern: 'refs/heads/main',
        format: '%(authorname)',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toContain('Carol Coder')
    })

    it('should support %(authoremail)', async () => {
      const result = await invokeTool('git_for_each_ref', {
        pattern: 'refs/heads/main',
        format: '%(authoremail)',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toContain('carol@example.com')
    })

    it('should support %(authordate)', async () => {
      const result = await invokeTool('git_for_each_ref', {
        pattern: 'refs/heads/main',
        format: '%(authordate)',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should contain date info
      expect(text).toMatch(/2023|Jan/)
    })

    it('should support %(authordate:iso)', async () => {
      const result = await invokeTool('git_for_each_ref', {
        pattern: 'refs/heads/main',
        format: '%(authordate:iso)',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // ISO format: YYYY-MM-DD
      expect(text).toMatch(/\d{4}-\d{2}-\d{2}/)
    })

    it('should support %(authordate:relative)', async () => {
      const result = await invokeTool('git_for_each_ref', {
        pattern: 'refs/heads/main',
        format: '%(authordate:relative)',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should be relative like "2 years ago"
      expect(text).toMatch(/ago|seconds?|minutes?|hours?|days?|weeks?|months?|years?/)
    })

    it('should support %(committerdate)', async () => {
      const result = await invokeTool('git_for_each_ref', {
        pattern: 'refs/heads/main',
        format: '%(committerdate)',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toMatch(/2023|Jan/)
    })

    it('should support %(subject)', async () => {
      const result = await invokeTool('git_for_each_ref', {
        pattern: 'refs/heads/main',
        format: '%(subject)',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toContain('Fix bug in feature X')
    })

    it('should support %(body)', async () => {
      const result = await invokeTool('git_for_each_ref', {
        pattern: 'refs/heads/main',
        format: '%(body)',
      })

      expect(result.isError).toBe(false)
      expect(result.content[0].text).toBeDefined()
    })

    it('should support %(upstream)', async () => {
      const result = await invokeTool('git_for_each_ref', {
        pattern: 'refs/heads/main',
        format: '%(upstream)',
      })

      expect(result.isError).toBe(false)
      expect(result.content[0].text).toBeDefined()
    })

    it('should support %(upstream:track)', async () => {
      const result = await invokeTool('git_for_each_ref', {
        pattern: 'refs/heads/main',
        format: '%(upstream:track)',
      })

      expect(result.isError).toBe(false)
      expect(result.content[0].text).toBeDefined()
    })

    it('should support combined format string', async () => {
      const result = await invokeTool('git_for_each_ref', {
        pattern: 'refs/heads/main',
        format: '%(objectname:short) %(refname:short) %(authorname)',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toContain(testCommitSha3.substring(0, 7))
      expect(text).toContain('main')
      expect(text).toContain('Carol Coder')
    })

    it('should support format with literal text', async () => {
      const result = await invokeTool('git_for_each_ref', {
        pattern: 'refs/heads/main',
        format: 'Branch: %(refname:short) -> %(objectname:short)',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toContain('Branch:')
      expect(text).toContain('->')
    })

    it('should support %(HEAD) marker', async () => {
      const result = await invokeTool('git_for_each_ref', {
        pattern: 'refs/heads',
        format: '%(HEAD) %(refname:short)',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // main should be marked with * as HEAD
      expect(text).toMatch(/\*.*main/)
    })

    it('should support tag-specific format fields', async () => {
      const result = await invokeTool('git_for_each_ref', {
        pattern: 'refs/tags/v2.0.0',
        format: '%(taggername) %(taggeremail)',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Annotated tag should show tagger info
      expect(text).toContain('Alice')
    })

    it('should support %(contents)', async () => {
      const result = await invokeTool('git_for_each_ref', {
        pattern: 'refs/heads/main',
        format: '%(contents)',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toBeDefined()
    })

    it('should support %(contents:subject)', async () => {
      const result = await invokeTool('git_for_each_ref', {
        pattern: 'refs/heads/main',
        format: '%(contents:subject)',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toContain('Fix bug in feature X')
    })
  })

  describe('Count Option', () => {
    it('should limit results with count', async () => {
      const result = await invokeTool('git_for_each_ref', {
        pattern: 'refs/heads',
        count: 2,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      const lines = text.trim().split('\n').filter(l => l.length > 0)
      expect(lines.length).toBe(2)
    })

    it('should respect count of 1', async () => {
      const result = await invokeTool('git_for_each_ref', {
        pattern: 'refs/heads',
        count: 1,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      const lines = text.trim().split('\n').filter(l => l.length > 0)
      expect(lines.length).toBe(1)
    })

    it('should handle count larger than ref count', async () => {
      const result = await invokeTool('git_for_each_ref', {
        pattern: 'refs/heads',
        count: 100,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      const lines = text.trim().split('\n').filter(l => l.length > 0)
      // Should return all branches (3)
      expect(lines.length).toBe(3)
    })

    it('should combine count with sort', async () => {
      const result = await invokeTool('git_for_each_ref', {
        pattern: 'refs/heads',
        sort: '-committerdate',
        count: 1,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should return only the most recently committed branch (main)
      expect(text).toContain('main')
      const lines = text.trim().split('\n').filter(l => l.length > 0)
      expect(lines.length).toBe(1)
    })
  })

  describe('Contains Filter', () => {
    it('should filter refs containing a commit', async () => {
      const result = await invokeTool('git_for_each_ref', {
        pattern: 'refs/heads',
        contains: testCommitSha1,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // All branches contain the initial commit
      expect(text).toContain('refs/heads/main')
      expect(text).toContain('refs/heads/feature')
      expect(text).toContain('refs/heads/develop')
    })

    it('should filter refs containing commit by branch name', async () => {
      const result = await invokeTool('git_for_each_ref', {
        pattern: 'refs/heads',
        contains: 'main',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Only main contains its own HEAD
      expect(text).toContain('main')
    })

    it('should filter refs not containing newer commits', async () => {
      const result = await invokeTool('git_for_each_ref', {
        pattern: 'refs/heads',
        contains: testCommitSha3,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Only main contains SHA3
      expect(text).toContain('refs/heads/main')
      // feature and develop are at SHA2, don't contain SHA3
      expect(text).not.toContain('refs/heads/feature')
      expect(text).not.toContain('refs/heads/develop')
    })

    it('should handle non-existent commit in contains', async () => {
      const result = await invokeTool('git_for_each_ref', {
        pattern: 'refs/heads',
        contains: 'nonexistent123',
      })

      expect(result.isError).toBe(true)
      expect(result.content[0].text).toMatch(/not found|invalid|bad revision/i)
    })
  })

  describe('Merged Filter', () => {
    it('should show refs merged into HEAD', async () => {
      const result = await invokeTool('git_for_each_ref', {
        pattern: 'refs/heads',
        merged: 'HEAD',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // feature and develop are ancestors of main, so they're merged into HEAD
      expect(text).toContain('refs/heads/main')
      expect(text).toContain('refs/heads/feature')
      expect(text).toContain('refs/heads/develop')
    })

    it('should show refs merged into specific commit', async () => {
      const result = await invokeTool('git_for_each_ref', {
        pattern: 'refs/heads',
        merged: testCommitSha2,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Only develop/feature (at SHA2) and refs at or before SHA2 are merged
      expect(text).toContain('refs/heads/feature')
      expect(text).toContain('refs/heads/develop')
      // main is at SHA3, not merged into SHA2
      expect(text).not.toContain('refs/heads/main')
    })

    it('should show refs merged into branch', async () => {
      const result = await invokeTool('git_for_each_ref', {
        pattern: 'refs/heads',
        merged: 'main',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // All branches should be merged into main since main is the newest
      expect(text).toBeDefined()
    })
  })

  describe('No-Merged Filter', () => {
    it('should show refs not merged into HEAD', async () => {
      const result = await invokeTool('git_for_each_ref', {
        pattern: 'refs/heads',
        no_merged: 'HEAD',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // All branches are merged into HEAD (main), so result should be empty
      expect(text.trim()).toBe('')
    })

    it('should show refs not merged into older commit', async () => {
      const result = await invokeTool('git_for_each_ref', {
        pattern: 'refs/heads',
        no_merged: testCommitSha1,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // main, feature, develop are all ahead of SHA1
      expect(text).toContain('refs/heads/main')
      expect(text).toContain('refs/heads/feature')
      expect(text).toContain('refs/heads/develop')
    })

    it('should show refs not merged into branch', async () => {
      const result = await invokeTool('git_for_each_ref', {
        pattern: 'refs/heads',
        no_merged: 'feature',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // main has commits not in feature
      expect(text).toContain('refs/heads/main')
      // feature is merged into itself
      expect(text).not.toContain('refs/heads/feature')
    })
  })

  describe('Combined Filters', () => {
    it('should combine pattern and sort', async () => {
      const result = await invokeTool('git_for_each_ref', {
        pattern: 'refs/heads',
        sort: '-committerdate',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      const lines = text.trim().split('\n')
      // Most recent should be first
      expect(lines[0]).toContain('main')
    })

    it('should combine pattern, sort, and count', async () => {
      const result = await invokeTool('git_for_each_ref', {
        pattern: 'refs/heads',
        sort: '-committerdate',
        count: 1,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toContain('main')
      const lines = text.trim().split('\n').filter(l => l.length > 0)
      expect(lines.length).toBe(1)
    })

    it('should combine pattern, sort, and format', async () => {
      const result = await invokeTool('git_for_each_ref', {
        pattern: 'refs/heads',
        sort: 'refname',
        format: '%(refname:short)',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toContain('develop')
      expect(text).toContain('feature')
      expect(text).toContain('main')
    })

    it('should combine contains and count', async () => {
      const result = await invokeTool('git_for_each_ref', {
        pattern: 'refs/heads',
        contains: testCommitSha1,
        count: 2,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      const lines = text.trim().split('\n').filter(l => l.length > 0)
      expect(lines.length).toBe(2)
    })

    it('should combine merged and sort', async () => {
      const result = await invokeTool('git_for_each_ref', {
        pattern: 'refs/heads',
        merged: 'main',
        sort: '-committerdate',
      })

      expect(result.isError).toBe(false)
      expect(result.content[0].text).toBeDefined()
    })
  })

  describe('Error Handling', () => {
    it('should return error for invalid pattern characters', async () => {
      const result = await invokeTool('git_for_each_ref', {
        pattern: 'refs/heads; rm -rf /',
      })

      expect(result.isError).toBe(true)
      expect(result.content[0].text).toMatch(/invalid|forbidden/i)
    })

    it('should return error for invalid sort field', async () => {
      const result = await invokeTool('git_for_each_ref', {
        sort: 'invalidfield',
      })

      expect(result.isError).toBe(true)
      expect(result.content[0].text).toMatch(/invalid|unknown.*sort/i)
    })

    it('should return error for invalid format field', async () => {
      const result = await invokeTool('git_for_each_ref', {
        format: '%(invalidfield)',
      })

      expect(result.isError).toBe(true)
      expect(result.content[0].text).toMatch(/invalid|unknown.*format/i)
    })

    it('should return error for negative count', async () => {
      const result = await invokeTool('git_for_each_ref', {
        count: -1,
      })

      expect(result.isError).toBe(true)
      expect(result.content[0].text).toMatch(/invalid|must be at least|positive/i)
    })

    it('should return error when repository context not set', async () => {
      setRepositoryContext(null)

      const result = await invokeTool('git_for_each_ref', {})

      expect(result.isError).toBe(true)
      expect(result.content[0].text).toMatch(/repository context|not available/i)

      // Restore context for other tests
      setRepositoryContext(mockContext)
    })

    it('should return error for invalid contains reference', async () => {
      const result = await invokeTool('git_for_each_ref', {
        contains: 'nonexistent-ref-abc123',
      })

      expect(result.isError).toBe(true)
      expect(result.content[0].text).toMatch(/not found|invalid|bad revision/i)
    })

    it('should return error for invalid merged reference', async () => {
      const result = await invokeTool('git_for_each_ref', {
        merged: 'nonexistent-ref-xyz',
      })

      expect(result.isError).toBe(true)
      expect(result.content[0].text).toMatch(/not found|invalid|bad revision/i)
    })

    it('should return error for invalid no_merged reference', async () => {
      const result = await invokeTool('git_for_each_ref', {
        no_merged: 'nonexistent-ref-xyz',
      })

      expect(result.isError).toBe(true)
      expect(result.content[0].text).toMatch(/not found|invalid|bad revision/i)
    })

    it('should reject shell injection in pattern', async () => {
      const result = await invokeTool('git_for_each_ref', {
        pattern: '$(echo bad)',
      })

      expect(result.isError).toBe(true)
      expect(result.content[0].text).toMatch(/invalid|forbidden/i)
    })

    it('should reject shell injection in format', async () => {
      const result = await invokeTool('git_for_each_ref', {
        format: '$(whoami)',
      })

      expect(result.isError).toBe(true)
      expect(result.content[0].text).toMatch(/invalid|forbidden/i)
    })
  })

  describe('Edge Cases', () => {
    it('should handle empty ref list', async () => {
      const result = await invokeTool('git_for_each_ref', {
        pattern: 'refs/nonexistent',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text.trim()).toBe('')
    })

    it('should handle count of 0', async () => {
      const result = await invokeTool('git_for_each_ref', {
        count: 0,
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text.trim()).toBe('')
    })

    it('should handle annotated tag objects', async () => {
      const result = await invokeTool('git_for_each_ref', {
        pattern: 'refs/tags/v2.0.0',
        format: '%(objecttype)',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // v2.0.0 points to a tag object
      expect(text).toContain('tag')
    })

    it('should handle lightweight tags', async () => {
      const result = await invokeTool('git_for_each_ref', {
        pattern: 'refs/tags/v1.0.0',
        format: '%(objecttype)',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // v1.0.0 points directly to a commit
      expect(text).toContain('commit')
    })

    it('should handle dereferencing with *', async () => {
      const result = await invokeTool('git_for_each_ref', {
        pattern: 'refs/tags/v2.0.0',
        format: '%(*objectname)',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      // Should show the dereferenced commit
      expect(text).toContain(testCommitSha1)
    })

    it('should handle %(if) conditionals in format', async () => {
      const result = await invokeTool('git_for_each_ref', {
        pattern: 'refs/heads',
        format: '%(if)%(HEAD)%(then)* %(end)%(refname:short)',
      })

      // Conditional format support
      expect(result.isError).toBe(false)
      expect(result.content[0].text).toBeDefined()
    })

    it('should handle remote tracking branches', async () => {
      const result = await invokeTool('git_for_each_ref', {
        pattern: 'refs/remotes/origin',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toContain('refs/remotes/origin/main')
      expect(text).toContain('refs/remotes/origin/feature')
    })

    it('should handle very long ref names', async () => {
      // Update mock for this test
      const originalListRefs = mockContext.refStore.listRefs
      mockContext.refStore.listRefs = async () => {
        const refs = await originalListRefs()
        refs.push({
          name: 'refs/heads/feature/very/long/nested/branch/name/here',
          sha: testCommitSha1,
        })
        return refs
      }

      const result = await invokeTool('git_for_each_ref', {
        pattern: 'refs/heads/feature/very',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toContain('feature/very/long/nested/branch/name/here')
    })
  })

  describe('Output Formatting', () => {
    it('should output one ref per line by default', async () => {
      const result = await invokeTool('git_for_each_ref', {
        pattern: 'refs/heads',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      const lines = text.trim().split('\n')
      expect(lines.length).toBe(3) // main, feature, develop
    })

    it('should handle newlines in format string', async () => {
      const result = await invokeTool('git_for_each_ref', {
        pattern: 'refs/heads/main',
        format: '%(refname)%0a%(objectname)',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toContain('\n')
    })

    it('should handle tab characters in format', async () => {
      const result = await invokeTool('git_for_each_ref', {
        pattern: 'refs/heads/main',
        format: '%(refname:short)%09%(objectname:short)',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      expect(text).toContain('\t')
    })

    it('should format multiple refs correctly', async () => {
      const result = await invokeTool('git_for_each_ref', {
        pattern: 'refs/heads',
        format: '%(refname:short): %(objectname:short)',
      })

      expect(result.isError).toBe(false)
      const text = result.content[0].text || ''
      const lines = text.trim().split('\n')
      for (const line of lines) {
        expect(line).toMatch(/^\w+: [a-f0-9]{7}$/)
      }
    })
  })

  describe('Performance', () => {
    it('should handle request efficiently', async () => {
      const startTime = Date.now()

      const result = await invokeTool('git_for_each_ref', {})

      const elapsed = Date.now() - startTime

      expect(result.isError).toBe(false)
      // Should complete within reasonable time
      expect(elapsed).toBeLessThan(5000)
    })

    it('should handle limited request efficiently', async () => {
      const startTime = Date.now()

      const result = await invokeTool('git_for_each_ref', {
        count: 1,
      })

      const elapsed = Date.now() - startTime

      expect(result.isError).toBe(false)
      expect(elapsed).toBeLessThan(1000)
    })
  })
})
